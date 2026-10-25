# Modelo Linha — Parte 3 (apresentação e escalação) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No Modelo Linha, tocar a apresentação dos times e a escalação (linha por linha com fotos, depois lista + campo) em tela cheia, pelos mesmos comandos do painel que o Modelo 3 usa.

**Architecture:** Um coordenador de tela cheia (`linha-stage.js`) concentra o que hoje está só na tabela: "tela cheia ocupada" (a barra sai, as faixas param), gols guardados com as faixas deles e a limpeza na troca de cena. Tabela completa, apresentação e escalação se registram nele. Cada tela tem regras puras (retrato) e desenho próprio; `overlay.js` só repassa o pedido e o módulo da cena.

**Tech Stack:** JS puro (IIFE + `window.*`), WAAPI, `node:test` (regras no Node via `vm`, desenho no Chrome/Edge headless via CDP).

**Spec:** `docs/superpowers/specs/2026-10-24-modelo-linha-telas-design.md` (Parte 3). Conceitos: `modelo-linha-telas/conceito-apresentacao.png`, `conceito-escalacao-fotos.png`, metade de baixo de `conceito-lote3a.png`. **Medidas exatas:** `modelo-linha-telas/ref-apresentacao.html`, `ref-escalacao-linhas.html`, `ref-escalacao-lista-campo.html` (frame `lineup`) — copiar posições, tamanhos, raios e fontes desses arquivos.

## Global Constraints

- Identidade: pílulas encadeadas (cada uma por baixo da vizinha da esquerda), preto `#0b0b0b`, cinza `#545454`, cinza claro `#a6a6a6`, cor do time chapada (`liftBlack`, `teamTextColor`); Anton para números e "X"; League Spartan 700 para nomes e textos.
- Estado final das animações no estilo (OBS). Entrada e saída das pílulas por `PlacarLinhaStrips.enterPills/leavePills`.
- Tela cheia ocupada: a barra sai (~900 ms) antes de a tela entrar; ao terminar, a barra volta e os gols guardados tocam com as faixas deles. Uma tela cheia não começa enquanto outra está no ar (pedido ignorado, como o `blocked` do Modelo 3).
- Pedido consumido mesmo com a cena em outro modelo (não toca depois ao voltar).
- Arquivos < 500 linhas; testes nunca na porta 4567; arquivo de teste chrome < 60 s; sem Co-Authored-By.
- Suite: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Escalação manual (Avançar) com a cena trocada no meio: some e não volta sozinha.
- Escalação "os dois times": casa inteira, depois visitante; gol no meio fica guardado e toca no fim.
- Jogador sem foto, sem número ou sem posição; time com menos de 11: nada quebra (silhueta, pílula sem número, linha menor).
- Apresentação sem estádio/cidade/data/hora/cidade do time: as pílulas vazias não aparecem.
- Cartão marcado no jogo para um jogador da escalação: aparece; cartão de outro jogo não.

---

### Task 1: Dados novos — data, hora e cidade do time

**Files:**
- Modify: `server.js` (`normalizeMatchTimes`: `match.date`, `match.time` com `cleanText(…, 30)`; time do jogo: `teams[side].city` com `cleanText(…, 60)`; Banco: `catalog.teams[].city`), `public/control.html` (Preparar jogo: inputs `match.date` "Data" e `match.time` "Hora" na grade da apresentação; `teams.home.city`/`teams.away.city` "Cidade" na grade de cada time), `public/js/catalog.js` (campo `#catalogTeamCity` no editor do time, lido e salvo como `city`), `public/js/catalog-apply.js` (aplicar o time do Banco copia `city`)
- Test: `test/server.test.js`, `test/catalog-apply.test.js`

- [ ] **Step 1: Write the failing tests:** patch com `match.date: ' SÁB 26 ABR 2025 '`, `match.time: '16:00'`, `teams.home.city: 'Rio de Janeiro - RJ'` → estado devolve os valores limpos (`'SÁB 26 ABR 2025'`, `'16:00'`, `'Rio de Janeiro - RJ'`); catálogo com time `city: 'São Paulo - SP'` normalizado mantém; aplicar esse time ao jogo leva `city`.
- [ ] **Step 2:** Run os dois arquivos — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat(dados): data, hora e cidade do time para a apresentação`.

### Task 2: Coordenador de tela cheia (`linha-stage.js`) e tabela usando ele

**Files:**
- Create: `public/js/linha-stage.js`
- Modify: `public/js/linha-table.js` (tirar `hold/dropHeld/takeHeld` próprios), `public/js/overlay.js` (usar o coordenador), `public/overlay.html`
- Test: `test/linha-stage.test.js` (vm), `test/linha-table-gols-chrome.test.js` (continua passando)

**Interfaces:**
- Produces: `window.PlacarLinhaStage = { register(name, screen: { busy() -> boolean, stop(animated) }), busy() -> boolean, owner() -> string|null, hold(side, strips) -> boolean, dropHeld(side), takeHeld() -> { side, strips }[], reset() }`:
  - `busy()` = alguma tela registrada ocupada; `owner()` = o nome dela;
  - `hold` guarda só com tela ocupada; `dropHeld(side)` tira o último daquele lado; `reset()` para todas (`stop(false)`) e esquece os guardados (troca de cena/jogo).
- `PlacarLinhaTable` registra-se como `'table'` (`busy` = completa no ar ou saindo); `overlay.js` troca `PlacarLinhaTable.hold/dropHeld/takeHeld/busy` por `PlacarLinhaStage.*`; ao sair do ramo Linha chama `PlacarLinhaStage.reset()`.

- [ ] **Step 1: Write the failing test** (`linha-stage.test.js`): duas telas falsas; `busy()` falso; uma ocupada → `busy()` verdadeiro e `owner() === 'a'`; `hold('home', [x])` → true; `dropHeld('home')` → `takeHeld()` vazio; `hold` com nada ocupado → false; `reset()` chama `stop(false)` das duas e esvazia os guardados.
- [ ] **Step 2:** Run `./runtime/node.exe --test test/linha-stage.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar e trocar os usos.
- [ ] **Step 4:** Run `linha-stage.test.js`, `linha-table-chrome.test.js`, `linha-table-link-chrome.test.js`, `linha-table-gols-chrome.test.js` — Expected: PASS.
- [ ] **Step 5:** Commit `refactor(linha): coordenador de tela cheia (gols guardados, barra fora)`.

### Task 3: Apresentação dos times (`linha-intro.js`)

**Files:**
- Create: `public/js/linha-intro.js`
- Modify: `public/css/overlay-linha.css` (ou `public/css/overlay-linha-telas.css` se passar de 500 linhas), `public/overlay.html`, `public/js/overlay.js`
- Test: `test/linha-intro.test.js` (regras), `test/linha-intro-chrome.test.js` (desenho + pedido)

**Interfaces:**
- Produces:
  - `PlacarLinhaIntroRules.linhaIntroSnapshot(game) -> { competition, logo, round, date, time, stadium, city, home: Side, away: Side }`, `Side = { name, crest, band, city }` — textos em maiúsculas pt-BR exceto `time`; `band = liftBlack(primary)`; `competition = match.competition`; `logo = match.competitionLogo`; `round = match.round`.
  - `PlacarLinhaIntro = { start(snap, { seconds, fixed, instant, wait }, onDone), stop(animated), busy(), update(request, game, state, active), debug() -> { shown, pills } }`; registra-se no coordenador como `'intro'`.
- Desenho (ref-apresentacao.html): cabeçalho `[logo + competição][rodada]`; por time faixa chapada `band` atrás do escudo grande, nome na pílula preta, cidade na pílula cinza por baixo (só se houver); "X" no quadro preto; rodapé `[data][hora][estádio][cidade]` — cada pílula só se tiver texto; sem nenhuma, sem rodapé. Escudo sem imagem: círculo branco (como no conceito).
- Pedido `visual.introShow` (`{ id, action, seconds, fixed }`), regras de 1ª leitura/fixa/consumo como a tabela.

- [ ] **Step 1: Write the failing tests:** regras — textos em maiúsculas, `band '#363636'` para time preto, campos vazios → `''`; chrome — `introShow` → `PlacarLinha.debug().shown === false` e `PlacarLinhaIntro.debug().shown === true`; rodapé sem data/hora tem só as pílulas de estádio/cidade; no fim a barra volta; gol no meio guardado e tocado depois; cena para tv no meio → some.
- [ ] **Step 2:** Run os dois — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): apresentação dos times`.

### Task 4: Regras da escalação (`linha-lineup.js`, parte pura)

**Files:**
- Create: `public/js/linha-lineup.js`
- Test: `test/linha-lineup.test.js`

**Interfaces:**
- Consumes: `Placar.lineupLines(lineup)`, `Placar.lineupPitch(lines)`, `Placar.shortPlayerName`, `liftBlack`, `teamTextColor`.
- Produces: `PlacarLinhaLineupRules.linhaLineupSnapshot(game, side, events, module) -> null | { team: { name, abbr, crest, bg, color }, formation, steps: Step[], coach: { name, photo } | null, pitch: Spot[] }`:
  - `Step = { label, players: Player[] }` — uma por linha de `lineupLines`: 1ª `GOLEIRO`, última `ATAQUE`, 2ª `DEFESA`, as do meio `MEIO-CAMPO`; jogadores na ordem do campo;
  - `Player = { number, name (maiúsculas), role, short, photo, keeper, cards: ('yellow'|'red')[] }` — `role` por posição: GK `GOLEIRO`, DF `DEFENSOR`, MF `MEIO-CAMPO`, FW `ATACANTE`, outro/vazio `''`; `short` (lista): `GOL`/`DEF`/`MEI`/`ATA`/`''`; `keeper` = 1ª linha; `cards` dos acontecimentos `card` deste jogo casados por `catalogPlayerId` (senão número + nome): `secondYellow` vira `['yellow', 'red']`;
  - `Spot = { number, name, keeper, cards, x, y }` com `x = 465 + (pitch.x + 16) * 0.85`, `y = 800 + pitch.y * 1.25` (px no campo de 930 × 900 do conceito);
  - `coach` só se `module.showCoach !== false` e houver nome; sem titulares → `null`.

- [ ] **Step 1: Write the failing tests:** 4-3-3 → passos `['GOLEIRO', 'DEFESA', 'MEIO-CAMPO', 'ATAQUE']` com 1/4/3/3; 4-2-3-1 → `['GOLEIRO', 'DEFESA', 'MEIO-CAMPO', 'MEIO-CAMPO', 'ATAQUE']`; goleiro `keeper: true`, `role 'GOLEIRO'`, `short 'GOL'`; cartão amarelo do jogo para o nº 3 → `cards ['yellow']`; segundo amarelo → `['yellow', 'red']`; cartão com `gameId` de outro jogo → ignorado; jogador sem posição → `role ''`; `showCoach: false` → `coach null`; sem titulares → `null`; `pitch[0]` (goleiro) em `x 478.6, y 800`.
- [ ] **Step 2:** Run `./runtime/node.exe --test test/linha-lineup.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): regras da escalação (linhas, funções, cartões, campo)`.

### Task 5: Desenho e fluxo da escalação

**Files:**
- Modify: `public/js/linha-lineup.js` (desenho + `update`), CSS, `public/overlay.html`, `public/js/overlay.js`
- Test: `test/linha-lineup-chrome.test.js` (e, se passar de 60 s, `test/linha-lineup-manual-chrome.test.js`)

**Interfaces:**
- Produces: `PlacarLinhaLineup = { start(snapshots: Snapshot[], { auto }, onDone), advance(), stop(animated), busy(), update(module, game, state, active), debug() -> { team: string|null, step: string|null } }` (`step` = rótulo da tela no ar: `'GOLEIRO'`…, `'TÉCNICO'`, `'LISTA'`); registra-se como `'lineup'`.
- Telas por time (ref-escalacao-linhas.html e ref-escalacao-lista-campo.html): uma por passo (fotos sobre a faixa na cor do time, `[número preto][nome]`, função em pílula clara com luva no goleiro, cartões depois do nome; topo `[time][esquema][rótulo]`; progresso GOLEIRO · DEFESA · MEIO-CAMPO · ATAQUE · TÉCNICO — com mais de uma linha de meio, uma etapa só "MEIO-CAMPO" acesa nas duas), depois `TÉCNICO` (se houver), depois `LISTA` (lista + campo). Foto ausente: silhueta. Foto com `http`: proxy de imagem como no gol.
- Ritmo: automático 4 s por passo e 8 s na lista; manual: cada passo espera `advance()`. "Os dois times": casa inteira e depois o visitante.
- `update`: espelha `model3-lineup-link.js` (módulo `enabled`, `playId` novo começa, `advanceId` novo avança, desligado para) e consome `playId`/`advanceId` com a cena em outro modelo.

- [ ] **Step 1: Write the failing test:** cena Linha com escalação do jogo (4-3-3, foto num jogador, um cartão no jogo) → ligar o módulo (`enabled`, `playId` novo, `auto: true`) → barra sai, `debug().step` passa por `GOLEIRO`, `DEFESA`, … `LISTA` e a barra volta; `.ll-glove` no goleiro, `.ll-card` no jogador com cartão; manual (`auto: false`) fica em `GOLEIRO` até `advanceId` novo; troca para tv no meio → `step null`.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run o teste e a suite completa — Expected: PASS.
- [ ] **Step 5:** Commit `feat(linha): escalação linha por linha e lista com campo`.

### Task 6: Imagens, versão 1.0.60 e notas

- [ ] **Step 1:** Fotos no servidor de teste (porta própria): apresentação com e sem rodapé completo, escalação em cada passo (goleiro com luva, defesa com cartão, técnico, lista+campo); comparar com os conceitos e corrigir diferenças.
- [ ] **Step 2:** Versão 1.0.60 (`package.json`, `?v=` nos HTML, `test/server.test.js`); LEIA-ME: apresentação e escalação no Modelo Linha; campos novos Data, Hora e Cidade do time.
- [ ] **Step 3:** Suite completa — Expected: todos passam.
- [ ] **Step 4:** Commit `chore: versão 1.0.60 (Modelo Linha — apresentação e escalação)`.
- [ ] **Step 5:** Mandar as imagens ao usuário; junção só com o OK dele e o programa fechado.

## Fora do escopo

- Reservas na escalação do Linha (o conceito não tem).
- Funções detalhadas (lateral, zagueiro, volante…): o cadastro só tem GK/DF/MF/FW.
