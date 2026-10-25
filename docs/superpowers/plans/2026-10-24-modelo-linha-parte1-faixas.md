# Modelo Linha — Parte 1 (faixas do jogo) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No Modelo Linha, tocar embaixo da barra as faixas de autor do gol, cartão, substituição, VAR e copa, e trocar a barra pela disputa de pênaltis.

**Architecture:** Regras puras montam cada faixa como uma lista de linhas de pílulas (`Strip`); um desenhista genérico toca uma faixa por vez, em fila, numa camada dentro do palco da barra (herda posição e escala). A disputa de pênaltis é outra camada do palco: entra quando o período é de pênaltis e a barra sai. `overlay.js` só repassa os acontecimentos da central ao Linha.

**Tech Stack:** JS puro no navegador (IIFE + `window.*`), WAAPI, `node:test` (regras no Node via `vm`, desenho no Chrome/Edge headless via CDP).

**Spec:** `docs/superpowers/specs/2026-10-24-modelo-linha-telas-design.md` (Parte 1 e "Identidade comum"); conceitos `docs/superpowers/specs/modelo-linha-telas/conceito-lote1.png` e `conceito-lote2.png`.

## Global Constraints

- Cores: preto `#0b0b0b`, cinza `#545454`, cinza claro `#a6a6a6` (texto `#151515`), escuro `#363636`; cor do time chapada.
- Time preto (luminância < 0,02) vira `#363636`; texto sobre a cor do time por `teamTextColor`.
- Números em Anton; textos em League Spartan 700. Faixas: y = 132 (palco), pílulas de 44 px, raio 15, dobra 15.
- Curva `cubic-bezier(.42,0,0,1)`; estado final sempre no estilo (nada preso no último quadro da animação — OBS).
- Arquivos com menos de 500 linhas. Comentários em PT-BR no estilo do código vizinho.
- Testes nunca na porta 4567; servidor de teste em porta própria; matar processos (taskkill /t /f) ao fim.
- Commits sem trailer Co-Authored-By.
- Suite completa: `./runtime/node.exe --test --test-concurrency=1 --test-timeout=60000 test/*.test.js`.

## Review Focus

- Faixa chegando durante o GOOOOL: espera o gol acabar (não toca por cima das faixas do gol).
- Vários acontecimentos de uma vez (cartão + substituição + autor): tocam um depois do outro, nenhum some.
- VAR checagem parada e chega um cartão: o cartão espera; a decisão do VAR troca a checagem na hora.
- Abrir o OBS com a checagem do VAR em andamento: ela aparece parada (como no Modelo 3).
- Pênaltis com a cena trocando para o Modelo 3 no meio: a disputa do Linha sai junto com a barra.

---

### Task 1: Regras das faixas (`linha-strips.js`, parte pura)

**Files:**
- Create: `public/js/linha-strips.js`
- Modify: `public/js/overlay-linha.js` (exportar `liftBlack` em `PlacarLinhaRules`)
- Test: `test/linha-strips.test.js` (carrega `common.js`, `control-rules.js`, `knockout.js`, `overlay-linha.js`, `linha-strips.js` num `vm`, como `test/modelo-linha.test.js`)

**Interfaces:**
- Consumes: `PlacarLinhaRules.linhaSnapshot(game)` (time: `{abbr, primary, secondary, text, crest}`), `PlacarLinhaRules.teamTextColor(bg, text, secondary)`, `Placar.VAR_KINDS`, `Placar.VAR_DECISIONS`, `PlacarRules.varChainedCard({decision, cardType})`, `PlacarKnockout.tieStripRows(competition, game)`.
- Produces (`window.PlacarLinhaStripRules`):
  - `liftBlack(hex) -> hex` (também em `PlacarLinhaRules`): luminância < 0,02 → `'#363636'`, senão o próprio.
  - `teamPill(team, extra) -> Pill` com `bg = liftBlack(team.primary)`, `color = teamTextColor(bg, team.text, team.secondary)`, `crest = team.crest`.
  - `goalOrder(events, gameId, scorer, uptoId) -> number`: quantos acontecimentos `goal` (com `data.scorer`) e `scorer` desse jogo, com id ≤ `uptoId`, são do mesmo jogador (mesmo `catalogPlayerId`; sem id, mesmo número e nome).
  - `fromEvent(event, game, context) -> Strip[]` com `context = { events, catalog }`.
  - `cupStrip(game, catalog) -> Strip | null`.
  - Tipos: `Strip = { key: string, lines: Pill[][], hold: number, sticky?: boolean, clear?: boolean }`;
    `Pill = { tone: 'black'|'grey'|'light'|'dark'|'team'|'verdict'|'red', text?: string, num?: boolean, icon?: 'ball'|'yellow'|'red'|'secondYellow'|'up'|'down'|'var'|'dot'|'check'|'cross', crest?: string, bg?: string, color?: string }`.

Regras de `fromEvent` (minuto = `event.minute`; time = `linhaSnapshot(game)[side]`):

| event.type | Strip |
|---|---|
| `scorer`, ou `goal` com `data.scorer` | key `scorer`, hold 5000: `[ball][team: nome][grey num: minuto][light: "Nº GOL NO JOGO" só se goalOrder ≥ 2]` |
| `card` (`type` yellow/red/secondYellow) | key `card`, hold 5000: `[black icon tipo][team: nome][grey num: minuto]` + `[red: "EXPULSO"]` só no secondYellow |
| `sub` | uma Strip por item (key `sub`, hold 6000): linha 1 `[team: "SUBSTITUIÇÃO"]`; por par `[black icon up][team: inName]` e `[black icon down][dark: outName]` |
| `var` phase `check` | key `varCheck`, sticky: `[black icon var][grey icon dot: VAR_KINDS[kind]][light: motive]` (motive vazio = sem a pílula) |
| `var` phase `decision` | key `varDecision`, hold 5000: `[black icon var][team só escudo, se houver lado][verdict icon check/cross: decisionText ‖ VAR_DECISIONS[decision]]` — cross para `goalCancelled`, `penaltyCancelled`, `cardCancelled`; `custom` sem ícone; check para o resto. Se `varChainedCard` devolver tipo e houver nome: + Strip de cartão |
| `var` phase `clear` | `{ key: 'varClear', lines: [], hold: 0, clear: true }` |
| outros | `[]` |

Nome do jogador: `name`; sem nome, `Nº {number}`; sem os dois, o nome do time. Tudo em maiúsculas pt-BR.

`cupStrip`: competição = `catalog.competitions` com `id === game.match.catalogCompetitionId`; `rows = tieStripRows(...)`; nulo → null. Com linha `AGREGADO`: `[black: title + " · VOLTA"][grey: "AGREGADO"][light num: "h – a"]`; com `IDA` e sem `VOLTA`: `[black: title][grey: "1º JOGO"]`; senão `[black: title]`. key `cup`, hold 8000.

- [ ] **Step 1: Write the failing tests** — em `test/linha-strips.test.js`:
  - `liftBlack('#000000') === '#363636'`, `liftBlack('#111111') === '#363636'`, `liftBlack('#c3281e') === '#c3281e'`.
  - autor: `fromEvent({type:'goal', minute:"78'", id:9, gameId:'g', data:{side:'home', scorer:{name:'Pedro', number:'9'}}}, game, {events})` → 1 Strip `key:'scorer'`, textos `['', 'PEDRO', "78'"]` (ícone ball na 1ª); com dois gols anteriores do Pedro na lista → última pílula `"3º GOL NO JOGO"`.
  - cartão segundo amarelo do visitante: tons `['black','team','grey','red']`, ícone `secondYellow`, texto final `'EXPULSO'`; amarelo: 3 pílulas.
  - substituição com 2 pares → 5 linhas; 2ª linha `[up, 'BRUNO HENRIQUE']`, 3ª `[down, 'GERSON']` com tom `dark`.
  - VAR check sem motivo → `sticky: true`, 2 pílulas; decision `goalCancelled` → verdict com `icon:'cross'` e texto `'GOL ANULADO'`; decision `redCard` com nome → 2 Strips (`varDecision`, `card`); `clear` → `clear: true`.
  - time preto (`primary:'#000000'`) → pílula `team` com `bg:'#363636'`.
  - `cupStrip` com competição de ida e volta no jogo de volta → textos `['COPA … · VOLTA', 'AGREGADO', '3 – 2']`; ida → `[…, '1º JOGO']`; sem competição → `null`.
- [ ] **Step 2:** Run `./runtime/node.exe --test test/linha-strips.test.js` — Expected: FAIL (`PlacarLinhaStripRules` indefinido).
- [ ] **Step 3:** Implementar as regras acima em `public/js/linha-strips.js` (IIFE; parte pura antes de `if (typeof document === 'undefined') return;`) e `liftBlack` em `overlay-linha.js`.
- [ ] **Step 4:** Run o mesmo comando — Expected: PASS; rodar também `test/modelo-linha.test.js` — PASS.
- [ ] **Step 5:** Commit `feat(linha): regras das faixas do jogo (autor, cartão, substituição, VAR, copa)`.

### Task 2: Desenho e fila das faixas

**Files:**
- Modify: `public/js/linha-strips.js` (parte de desenho), `public/js/overlay-linha.js` (camadas e `isBusy`), `public/css/overlay-linha.css`, `public/overlay.html` (link do script antes de `overlay.js`)
- Test: `test/linha-strips-chrome.test.js` (mesma montagem do `modelo-linha-chrome.test.js`: servidor em porta própria, Edge/Chrome headless)

**Interfaces:**
- Consumes: `Strip`/`Pill` da Task 1.
- Produces:
  - `PlacarLinha.layer(name: 'strips'|'shootout') -> HTMLElement` (criadas no `mount`, dentro do palco; `strips` em `left:58px; top:132px`).
  - `PlacarLinha.isBusy() -> boolean` (gol tocando).
  - `window.PlacarLinhaStrips = { attach(layer), play(strip), clear(), debug() -> { showing: string|null, queue: number, lines: number } }`.

Comportamento de `play`:
- Fila FIFO, uma faixa por vez; antes de começar, espera `!PlacarLinha.isBusy()` (checa a cada 150 ms).
- Entrada: cada pílula sai de trás da vizinha da esquerda (450 ms, +120 ms por pílula, +150 ms por linha); fica `hold`; sai apagando e entrando por baixo da vizinha (350 ms). Estado final no estilo (`once`/`settle` como na barra).
- `sticky`: fica até chegar `varDecision` (troca na hora, na frente da fila) ou `clear` (sai na hora); faixas comuns esperam atrás dela.
- `clear()` esvazia a fila e tira a faixa no ar (troca de cena/modelo).
- Pílula `team`: fundo `bg`, texto `color`, escudo 30 px (img com o mesmo proxy de imagem do gol). `num`: Anton 30 px. Ícones desenhados em SVG/CSS como no conceito (bola, cartõezinhos inclinados, ▲ `#14c46b`, ▼ `#ff2d2d`, selo VAR com borda branca, ponto vermelho, ✓ `#0e9a4c`/✕ `#d11a1a` em círculo). `verdict`: fundo `#e9e9e9`, texto `#151515`. `red`: `#801717`.

- [ ] **Step 1: Write the failing test** — `linha-strips-chrome.test.js`: cena 1 em `template:'linha'` com a barra no ar; no navegador chamar `PlacarLinhaStrips.play(card)` e `play(sub)` com Strips feitas por `PlacarLinhaStripRules.fromEvent`; esperar 900 ms → `debug().showing === 'card'`, `queue === 1`, e `document.querySelectorAll('.ls-pill').length === 3`; depois do hold + saída → `showing === 'sub'`. `play(varCheck)` depois `play(card)` → após 6 s ainda `showing === 'varCheck'`; `play(varDecision)` → `showing === 'varDecision'` em ≤ 900 ms e o cartão vem depois.
- [ ] **Step 2:** Run `./runtime/node.exe --test --test-timeout=60000 test/linha-strips-chrome.test.js` — Expected: FAIL (`PlacarLinhaStrips` indefinido).
- [ ] **Step 3:** Implementar camadas/`isBusy` em `overlay-linha.js`, o desenhista em `linha-strips.js`, CSS (`.linha-strips`, `.ls-line`, `.ls-pill`, tons) em `overlay-linha.css`, script em `overlay.html`.
- [ ] **Step 4:** Run o teste — Expected: PASS. Run `test/modelo-linha-chrome.test.js` — PASS.
- [ ] **Step 5:** Commit `feat(linha): faixas embaixo da barra, uma por vez`.

### Task 3: Disputa de pênaltis no lugar da barra (`linha-shootout.js`)

**Files:**
- Create: `public/js/linha-shootout.js`
- Modify: `public/css/overlay-linha.css`, `public/overlay.html`
- Test: `test/linha-shootout.test.js` (regras), caso novo em `test/linha-strips-chrome.test.js` (desenho)

**Interfaces:**
- Consumes: `Placar.model3Snapshot(game).penalties` (`{slots, home: marks[5], away: marks[5], homeTotal, awayTotal}`, marks `'hit'|'miss'|null`), `game.penalties.rounds/activeRoundId`, `liftBlack`, `teamTextColor`, `PlacarLinha.layer('shootout')`.
- Produces:
  - `window.PlacarLinhaShootoutRules.shootoutSnapshot(game) -> null | { home: Side, away: Side, slots: number, next: {side: 'home'|'away', index: number} | null, winner: 'home'|'away'|null }`, `Side = { abbr, bg, color, total, marks }`. Null fora de `PENALTY_WAIT`/`PENALTIES`.
  - `window.PlacarLinhaShootout = { render(snap, shown), debug() -> { shown: boolean, winner: string|null } }`.

Regras: `next` = lado com menos cobranças na rodada ativa (empate → mandante), índice = cobranças dele; nulo se houver vencedor. `winner`: rodada 1 (série de 5) — um lado vence quando os gols dele passam os do outro + cobranças que faltam ao outro; alternadas — a última dupla completa com resultados diferentes decide.
Desenho: duas linhas de 52 px na posição da barra (`left:58px; top:64px`): `[sigla 44 px na cor do time][placar Anton 46 px preto][bolinhas 30 px em #262626]` e `[light: "PÊNALTIS"]` na ponta da 1ª linha; bolinha `hit` `#14c46b`, `miss` `#e3121b` com ✕, `next` anel branco, vazia anel `#8a8a8a`; vencedor: traço amarelo `inset 0 -4px 0 #ffd400` no placar dele. Entra/sai como as faixas.

- [ ] **Step 1: Write the failing tests** — `shootoutSnapshot` com período `SECOND_HALF` → `null`; PENALTIES com casa `[hit,hit,miss,hit]` e fora `[hit,hit,hit]` → `next = {side:'away', index:3}`, `winner = null`; casa 4/5 e fora 3 de 4 com a 4ª perdida → `winner = 'home'`, `next = null`; alternadas com a dupla `[hit]`×`[miss]` → `winner = 'home'`; time preto → `bg:'#363636'`. Chrome: patch do jogo para `PENALTIES` com cobranças → `PlacarLinha.debug().shown === false` e `PlacarLinhaShootout.debug().shown === true`; volta para `FINISHED` → barra volta e disputa sai.
- [ ] **Step 2:** Run `./runtime/node.exe --test test/linha-shootout.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implementar em `public/js/linha-shootout.js` (+ CSS, script no `overlay.html`).
- [ ] **Step 4:** Run os dois testes — Expected: PASS (o caso chrome passa depois da Task 4, que liga o overlay; marcar o caso como dependente e rodá-lo de novo lá).
- [ ] **Step 5:** Commit `feat(linha): disputa de pênaltis no lugar da barra`.

### Task 4: Ligar ao overlay (central de acontecimentos)

**Files:**
- Modify: `public/js/overlay.js` (ramo `template === 'linha'` em `renderScoreboard`, ~linhas 236-249; ramo do poll ~330)
- Test: `test/linha-strips-chrome.test.js` (ponta a ponta pelo servidor)

**Interfaces:**
- Consumes: `PlacarLinhaStripRules.fromEvent`, `cupStrip`; `PlacarLinhaStrips.attach/play/clear`; `PlacarLinhaShootout.render`; `PlacarLinhaShootoutRules.shootoutSnapshot`; `PlacarLinha.layer`.
- Produces: nada novo (comportamento).

Regras do ramo Linha:
- Depois do `mount`: `attach(linha.layer('strips'))`.
- Para cada acontecimento novo: os de faixa → `fromEvent(event, game, { events: state.events.items, catalog: state.catalog }).forEach(play)`; gol continua indo para `linha.goal` (só com a barra no ar) e, se tiver `data.scorer`, a faixa do autor entra na fila (espera o gol pelo `isBusy`).
- Primeira leitura com `visual.varShow.phase === 'check'` → `play` da checagem (parada), como o Modelo 3.
- Pênaltis: `snap = shootoutSnapshot(game)`; com `snap`, `linha.render(..., false)` (barra sai) e `PlacarLinhaShootout.render(snap, shown)`; sem `snap`, `PlacarLinhaShootout.render(null, false)` e a barra segue `shown`. O poll sem estado novo faz o mesmo.
- Copa: quando a barra passa de fora para dentro (guardar o último `shown` do Linha), `cupStrip(game, state.catalog)` → `play` se não for nulo.
- Ao sair do ramo Linha (cena trocou para tv): `PlacarLinhaStrips.clear()` e `PlacarLinhaShootout.render(null, false)` junto com o `linha.hide()` que já existe.

- [ ] **Step 1: Write the failing test** — no `linha-strips-chrome.test.js`: patch `visual.cardShow = { id: Date.now(), side: 'away', type: 'secondYellow', number: '15', name: 'Gustavo Gómez' }` → em ≤ 1,5 s `PlacarLinhaStrips.debug().showing === 'card'` e o texto `GUSTAVO GÓMEZ` na camada; patch `visual.varShow = { id, phase: 'check', kind: 'check', motive: 'POSSÍVEL PÊNALTI' }` → `showing === 'varCheck'`; recarregar a página → a checagem aparece parada; `phase:'clear'` → some. Jogo de copa no jogo de volta (competição com mata-mata no catálogo de teste) → ao ligar a barra, `showing === 'cup'`. Cena trocada para `tv` → `showing === null`. Rodar de novo o caso dos pênaltis da Task 3.
- [ ] **Step 2:** Run `./runtime/node.exe --test --test-timeout=60000 test/linha-strips-chrome.test.js` — Expected: FAIL nos casos novos.
- [ ] **Step 3:** Implementar as regras acima em `overlay.js` (manter abaixo de 500 linhas; se passar, mover a cola do Linha para uma função `renderLinha(...)` num arquivo `public/js/linha-link.js`).
- [ ] **Step 4:** Run o teste — PASS; depois a suite completa — PASS.
- [ ] **Step 5:** Commit `feat(linha): faixas e pênaltis ligados à central de acontecimentos`.

### Task 5: Imagens, versão 1.0.58 e notas

**Files:**
- Modify: `package.json` (`version`), `public/*.html` (`?v=1.0.57` → `?v=1.0.58`), `LEIA-ME.txt` (entrada 1.0.58)
- Scripts de imagem: scratchpad (`shots-linha.cjs` / novo `shots-faixas.cjs`), saída em `../imagens-linha/faixas-*.png`

- [ ] **Step 1:** Capturar no servidor de teste (porta própria) cada faixa no ar (autor, amarelo, 2º amarelo, substituição 2 pares, VAR checagem, VAR decisão ✓ e ✕, copa ida/volta, pênaltis em andamento e decididos) e montar uma folha lado a lado com os conceitos `conceito-lote1.png`/`conceito-lote2.png`. Conferir alturas, fontes e cores contra o conceito; corrigir diferenças.
- [ ] **Step 2:** Versão 1.0.58 nos arquivos acima; LEIA-ME: "Modelo Linha: faixas de autor do gol, cartões, substituição, VAR e copa embaixo da barra; disputa de pênaltis no lugar da barra."
- [ ] **Step 3:** Suite completa — Expected: todos passam (anotar a contagem).
- [ ] **Step 4:** Commit `chore: versão 1.0.58 (Modelo Linha — faixas do jogo)`.
- [ ] **Step 5:** Mandar as imagens ao usuário. Junção no main só com o OK dele e o programa fechado.
