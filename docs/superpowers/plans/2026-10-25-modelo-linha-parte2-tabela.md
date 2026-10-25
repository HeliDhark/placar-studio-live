# Modelo Linha — Parte 2 (tabela de classificação) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No Modelo Linha, mostrar a tabela de classificação em dois formatos — mini embaixo da barra e completa em tela cheia — a partir do mesmo pedido de tela `table` do painel.

**Architecture:** O retrato da tabela continua saindo de `PlacarStandings.tableSnapshot` (mesmos recortes, rodada ao vivo e páginas do Modelo 3), com um modo novo "Ao redor do jogo" e uma opção de detalhe (cores, escudo, E/D, zonas). Regras puras do Linha formatam as linhas (zona escurecida, preto do time em cinza, saldo com sinal, times em campo); um desenhista toca a mini numa camada embaixo da barra e a completa em tela cheia (a barra sai e volta; gols do meio tocam depois).

**Tech Stack:** JS puro no navegador (IIFE + `window.*`), WAAPI, `node:test` (regras no Node via `vm`, desenho no Chrome/Edge headless via CDP).

**Spec:** `docs/superpowers/specs/2026-10-24-modelo-linha-telas-design.md` (Parte 2 e "Identidade comum"); conceito `docs/superpowers/specs/modelo-linha-telas/conceito-tabela-3.png` (HTML de referência das medidas: o conceito usa as medidas abaixo).

## Global Constraints

- Cores: preto `#0b0b0b`, cinza `#545454`, cinza claro `#a6a6a6` (texto `#151515`), linhas preto → `#262626`; cor do time chapada.
- Time preto → `#363636` (`liftBlack`); texto sobre a cor do time por `teamTextColor`; cor da zona × 0,55 no quadro da posição (sem zona: transparente sobre o preto da linha).
- Nomes e siglas em League Spartan 700; números e título "CLASSIFICAÇÃO" em Anton.
- Medidas do conceito (px de tela) — **completa:** caixa `left 395, top 26, largura 1130`; cabeçalho 66 px (título 46 px; colunas P J V E D SG a partir de x 500, células de 100 px, SG 112 px); linhas 40 px com 5 px de intervalo; posição 92 px; time 372 px (escudo 34 px, nome 29 px). **mini:** `left 58, top 132, largura 520`; cabeçalho 44 px (título 28 px; colunas P J SG a partir de x 252, células 66 px, SG 80 px); linhas 36 px com 4 px; posição 52 px; time 180 px (escudo 26 px, sigla 26 px); pílula ▲/▼ 36 px em `left 530`.
- Estado final das animações no estilo (OBS). Arquivos < 500 linhas. Testes nunca na porta 4567; matar processos ao fim. Sem Co-Authored-By.
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Tabela completa no ar e sai gol: a barra volta no fim e o GOOOOL toca depois (nada se perde).
- Mini no ar e chega um cartão: a faixa do cartão espera a mini sair (mesmo lugar).
- Mini "Ao redor do jogo" com um dos times fora da tabela (time sem cadastro): mostra a janela do outro, sem erro.
- Pedido "Retirar" com a tabela fixa no ar: sai na hora; reabrir o OBS com tabela fixa no ar: volta parada.
- Cena trocada para o Modelo 3 com a tabela do Linha no ar: some e a barra do Modelo 3 segue normal.

---

### Task 1: Recorte "Ao redor do jogo" e detalhe no retrato da tabela

**Files:**
- Modify: `public/js/standings.js` (`tableSlice`, `tableSnapshot`), `public/control.html:172` (opção nova, padrão)
- Test: `test/standings.test.js`

**Interfaces:**
- Produces:
  - `PlacarStandings.aroundSlice(rows, teamIds) -> Row[]` (rows de `standingsTable`): posições dos times de `teamIds` encontrados (índices `a <= b`):
    - nenhum → os 5 primeiros;
    - um, ou `b - a <= 4` → janela de 5 linhas contínuas que contém os dois, centrada no meio deles e presa às pontas da tabela;
    - `b - a > 4` → dois blocos de 3 (cada time no meio, presos às pontas), a 1ª linha do 2º bloco com `gap: true`.
    Linhas copiadas (`{ ...row, gap }`), sem mexer na entrada.
  - `tableSnapshot(catalog, request, game, liveRounds, options = {})`: `request.mode === 'around'` usa `aroundSlice` com os dois times do jogo. Com `options.detail === true`, cada linha ganha `teamId, d, l, crest, primary, secondary, textColor, gap` (cores do time do catálogo; ausentes → `#e33b2f`/`#111111`/`#ffffff`) e o retrato ganha `zones: [{ name, color }]` (da competição) e `group: string` (nome do grupo ou `''`). Sem `detail`, a saída fica exatamente como hoje.
- Painel: `<option value="around" selected>Ao redor do jogo</option>` como primeira opção de `#tableMode` (o Modelo 3 também passa a ter esse recorte).

- [ ] **Step 1: Write the failing tests** em `test/standings.test.js` (fixture de 24 times do teste "retrato da tabela" existente):
  - `aroundSlice` com os times em 14º e 1º → posições `[1, 2, 3, 13, 14, 15]`, `gap` só na linha 13;
  - em 10º e 12º → `[9, 10, 11, 12, 13]`, sem `gap`;
  - em 1º e 3º → `[1, 2, 3, 4, 5]`; em 23º e 24º → `[20, 21, 22, 23, 24]`;
  - um time fora da tabela e o outro em 7º → `[5, 6, 7, 8, 9]`; nenhum → `[1, 2, 3, 4, 5]`;
  - `tableSnapshot(catalog, { kind: 'mini', mode: 'around' }, game)` (jogo t14 × t01) → posições `[1, 2, 3, 13, 14, 15]`;
  - com `{ detail: true }`: a linha de t01 tem `teamId: 't01'`, `d`, `l`, `crest`, `primary`; `zones` = `[{ name: 'G4', color: '#17bc4b' }]`; sem `detail`, as chaves da linha continuam as de hoje (comparar com a lista atual: `position, abbr, name, p, j, w, sg, gf, color, guaranteed, delta`).
- [ ] **Step 2:** Run `./runtime/node.exe --test test/standings.test.js` — Expected: FAIL (`aroundSlice` indefinido).
- [ ] **Step 3:** Implementar em `standings.js` (exportar `aroundSlice`) e a opção no `control.html`.
- [ ] **Step 4:** Run `test/standings.test.js` e `test/model3-table.test.js` — Expected: PASS.
- [ ] **Step 5:** Commit `feat(tabela): recorte "Ao redor do jogo" e retrato detalhado`.

### Task 2: Regras da tabela do Linha (`linha-table.js`, parte pura)

**Files:**
- Create: `public/js/linha-table.js`
- Test: `test/linha-table.test.js` (vm com `common.js`, `standings.js`, `overlay-linha.js`, `linha-table.js`)

**Interfaces:**
- Consumes: retrato detalhado da Task 1; `PlacarLinhaRules.liftBlack`, `teamTextColor`.
- Produces: `window.PlacarLinhaTableRules.linhaTableSnapshot(snapshot, game) -> null | { kind: 'mini'|'full', group: string, pages: LRow[][], zones: { name, bg }[] }`, com
  `LRow = { position, zoneBg: string, abbr, name, crest, bg, color, p, j, w, d, l, sg: string, live: boolean, delta: number, gap: boolean }`:
  - `zoneBg` = cor da zona × 0,55 (`''` sem zona); `zones[].bg` idem (para a legenda);
  - `bg = liftBlack(primary)`, `color = teamTextColor(bg, textColor, secondary)`;
  - `sg` com sinal (`'+3'`, `'0'`, `'-2'`); `name` em maiúsculas pt-BR;
  - `live` = `teamId` é um dos dois times do jogo (`teams.home/away.catalogTeamId`).

- [ ] **Step 1: Write the failing tests:** zona `#2f80ff` → `zoneBg '#1a468c'`; time `#000000` → `bg '#363636'`; texto branco sobre `#ffd400` → `color '#111111'`; `sg` 3/0/-2 → `'+3'/'0'/'-2'`; linhas do jogo com `live: true`; `null` de entrada → `null`.
- [ ] **Step 2:** Run `./runtime/node.exe --test test/linha-table.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar a parte pura em `public/js/linha-table.js`.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): regras da tabela (zonas, cores, saldo, times em campo)`.

### Task 3: Desenho da mini e da completa

**Files:**
- Modify: `public/js/linha-table.js` (desenho), `public/js/overlay-linha.js` (camada `table` em `layer()`), `public/js/linha-strips.js` (`enterPills(rows, tuck, wait, lineStep = 150)`; a fila espera também `PlacarLinhaTable.covering()`), `public/css/overlay-linha.css`, `public/overlay.html`
- Test: `test/linha-table-chrome.test.js`

**Interfaces:**
- Consumes: `LRow`/retrato da Task 2; `PlacarLinhaStrips.enterPills/leavePills`; `PlacarLinha.layer('table')`.
- Produces: `window.PlacarLinhaTable = { start(snap, { seconds, fixed }, onDone), stop(animated), covering() -> boolean (mini ou completa no ar), busy() -> boolean (completa tocando), debug() -> { kind: string|null, page: number, rows: number } }`.

Desenho (medidas nas Global Constraints; tudo dentro da camada `table`, que acompanha posição/escala):
- **Mini:** cabeçalho `[CLASSIFICAÇÃO preto][P | J | SG em #262626]`; linha `[posição com zoneBg][time: escudo + sigla][P | J][SG em #3a3a3a]`, fundo da linha preto → `#262626`; `live`: traço amarelo `inset 0 -3px 0 #ffd400` no P e, com `delta ≠ 0`, pílula `#a6a6a6` com ▲ (`#0c7a3a`, delta > 0) ou ▼ (`#b3121a`); `gap`: 10 px de espaço e um tracinho cinza de 40 px antes da linha.
- **Completa:** cabeçalho `[CLASSIFICAÇÃO{ · GRUPO}][P | J | V | E | D | SG]`, 1 coluna de linhas `[posição com zoneBg][time: escudo + NOME][P|J|V|E|D][SG]`, legenda das zonas embaixo (`zones[].bg`, nomes em maiúsculas).
- Entrada: cabeçalho e linhas com `enterPills` (linhas a cada 40 ms); cada página fica `seconds`; várias páginas: troca sem sair; depois da última, sai (`leavePills`) e chama `onDone` — exceto `fixed`, que fica até `stop`.
- `stop(true)` sai animado; `stop(false)` some na hora; ambos chamam `onDone`.
- Faixas: `PlacarLinhaStrips.next` também espera enquanto `PlacarLinhaTable.covering()`.

- [ ] **Step 1: Write the failing test** — página com a barra no ar; no navegador montar um retrato de 20 linhas pelas regras e `start` mini (`seconds: 2`) → em 1 s `debug()` = `{ kind: 'mini', page: 1, rows: n }`, `.linha-table .lt-row` = n, traço amarelo nos `live`; `play` de um cartão enquanto a mini está no ar → `PlacarLinhaStrips.debug().showing === null` até a mini sair, depois `'card'`; completa com 2 páginas (`seconds: 1.5`) → página 2 em ~2 s, `kind` nulo e `onDone` chamado no fim; `fixed` fica até `stop(true)`.
- [ ] **Step 2:** Run `./runtime/node.exe --test --test-timeout=90000 test/linha-table-chrome.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run o teste e `test/linha-strips-chrome.test.js` — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): tabela mini embaixo da barra e completa em tela cheia`.

### Task 4: Ligar ao overlay (pedido `table`)

**Files:**
- Modify: `public/js/linha-table.js` (`update`), `public/js/overlay.js` (ramo Linha e `linhaBarShown`)
- Test: `test/linha-table-link-chrome.test.js`

**Interfaces:**
- Produces: `PlacarLinhaTable.update(request, game, state, active: boolean)`; `PlacarLinhaTable.hold(side) -> boolean` (guarda o gol enquanto a completa toca).

Regras (espelham `model3-table-link.js`):
- 1ª leitura só anota o `id`; se o pedido for `show` + `fixed`, volta parado (sem animação).
- `id` novo `show`: `tableSnapshot(state.catalog, request, game, state.liveRounds, { detail: true })` → `linhaTableSnapshot` → `start` (completa: espera a barra sair, ~900 ms); `hide`: `stop(true)`.
- `active === false` (cena no Modelo 3) ou jogo trocado: `stop(false)`.
- Completa tocando: `linhaBarShown` fica falso (a barra sai; as faixas param); gol nesse tempo → `hold(side)`; no fim, os gols guardados vão para `PlacarLinha.goal` na ordem.
- overlay.js: no ramo Linha chamar `update(visual.tableShow || {}, game, { catalog, liveRounds: visual.liveRounds || {} }, true)`; no ramo tv, `update({}, game, {}, false)`; no gol do Linha, `if (!PlacarLinhaTable.hold(side)) linha.goal(side)`.

- [ ] **Step 1: Write the failing test** — servidor de teste com catálogo (competição de 20 times com zonas e cores, jogo ligado a ela): patch `visual.tableShow` mini `around` → mini no ar com a janela certa; completa → `PlacarLinha.debug().shown === false` durante e `true` depois; gol durante a completa → `PlacarLinha.debug().playing` só depois da volta da barra; tabela fixa + reload → volta parada; `action: 'hide'` → sai; cena para `tv` → `debug().kind === null`.
- [ ] **Step 2:** Run `./runtime/node.exe --test --test-timeout=120000 test/linha-table-link-chrome.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run o teste, depois a suite completa — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): tabela ligada ao pedido do painel`.

### Task 5: Imagens, versão 1.0.59 e notas

**Files:**
- Modify: `package.json`, `public/*.html` (`?v=1.0.58` → `?v=1.0.59`), `test/server.test.js` (versão nas asserções), `LEIA-ME.txt`
- Scripts de imagem: scratchpad (`shots-tabela.cjs`), saída `../imagens-linha/tabela-real.png`

- [ ] **Step 1:** Capturar no servidor de teste (porta própria) a mini (ao redor do jogo com dois blocos, topo, com ▲/▼) e a completa (20 times, zonas, time preto, time amarelo); comparar com `conceito-tabela-3.png` (alturas, fontes, cores) e corrigir diferenças.
- [ ] **Step 2:** Versão 1.0.59; LEIA-ME: "Modelo Linha: tabela de classificação — mini embaixo do placar (Ao redor do jogo ou Primeiros) e completa em tela cheia, com as zonas."
- [ ] **Step 3:** Suite completa — Expected: todos passam.
- [ ] **Step 4:** Commit `chore: versão 1.0.59 (Modelo Linha — tabela)`.
- [ ] **Step 5:** Mandar as imagens ao usuário. Junção só com o OK dele e o programa fechado.

## Fora do escopo

- Aviso automático de mudança de posição (`tableAuto`) no Linha.
- Mudar o desenho da tabela do Modelo 3 (só ganha o recorte novo).
