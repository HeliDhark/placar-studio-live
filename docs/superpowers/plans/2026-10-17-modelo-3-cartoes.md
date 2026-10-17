# GC de cartão do Modelo 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GC de cartão do pacote (amarelo, vermelho, segundo amarelo) por cima do placar fechado do Modelo 3, acionado no Ao vivo.

**Architecture:** Converte `cartaoAmarelo` e `cartaoVermelho`. O pedido fica em `visual.cardShow`, como `scorerShow`. O controlador do placar põe o cartão na fila do gol e do autor e o toca desenhando antes o placar fechado parado. O vermelho e o 2º amarelo somam o cartão vermelho do time pelo mesmo caminho do botão + do placar.

**Tech Stack:** JavaScript sem dependências, Node 22 (`./runtime/node.exe`), `node:test` + `vm`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-cartoes-design.md`

## Global Constraints

- Branch `modelo-3-cartoes`; merge só com OK do usuário. Versão final `1.0.32` (package.json, server.js, INICIAR-PLACAR.bat, LEIA-ME.txt, todas as `?v=` de control.html e overlay.html).
- Nenhum arquivo do pacote no repositório. Commits com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Interface em PT-BR.
- Tipos: `yellow` → projeto `cartaoAmarelo`, texto "CARTÃO AMARELO"; `red` → `cartaoVermelho`, "CARTÃO VERMELHO"; `secondYellow` → `cartaoVermelho`, "SEGUNDO AMARELO", cartãozinho metade amarelo (a cor do cartão do projeto amarelo) / metade vermelho com separação de 2 px de tela.
- Vermelho/2º amarelo: cartões vermelhos do time +1 (máx. 9), gravados com `manualPatch('redCards', …)` como o botão + existente.

## Review Focus

1. Cartão pedido durante um gol — toca depois do gol, sem perder o cartão vermelho do placar (Task 2).
2. Faixa de estatística fixa no ar quando o cartão toca — some e volta (Task 2).
3. 2º amarelo com o placar retirado — o GC não toca, mas o cartão vermelho do placar é somado (Task 3).
4. Recarregar o overlay com `cardShow` antigo — não toca (Task 3).
5. Jogador sem número ou com nome muito longo — só nome / encolhe sem vazar (Task 2, conferência na Task 4).

---

### Task 1: Projetos e dados

**Files:** Modify `scripts/alight-para-timeline.js` (`projects`: `cartaoAmarelo`, `cartaoVermelho`) e regenerar `public/js/model3-timelines.js`; `server.js` (`visual.cardShow` ao lado de `scorerShow`); `public/js/control-rules.js` (`cardRedCards(team, type) -> number|null`); `public/js/common.js` (`CARD_LABELS`, `CARD_PROJECTS`); Tests `test/model3-timeline.test.js`, `test/control-rules.test.js`, `test/server.test.js`, `test/model3-snapshot.test.js`.

**Interfaces:**
- Produces `window.PlacarRules.cardRedCards(team, type)` — `null` para `yellow`; para `red`/`secondYellow`: `min(9, (team.redCards||0)+1)`.
- Produces `window.Placar.CARD_LABELS` (Global Constraints) e `CARD_PROJECTS = { yellow: 'cartaoAmarelo', red: 'cartaoVermelho', secondYellow: 'cartaoVermelho' }`.
- Servidor: `visual.cardShow = { id, side, type, catalogPlayerId, number, name }` (tipo inválido → `yellow`; lado → `home`/`away`; número até 4, nome até 80).

- [ ] **Step 1: Failing tests** — conversor tem `cartaoAmarelo`/`cartaoVermelho`; `cardRedCards({redCards:0},'yellow') === null`, `({redCards:1},'red') === 2`, `({redCards:9},'secondYellow') === 9`; servidor normaliza `cardShow` (`type:'xx'` → `yellow`, `side:'x'` → `home`); `CARD_LABELS.secondYellow === 'SEGUNDO AMARELO'`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (regenerar e conferir que só os 2 projetos novos foram acrescentados). **Step 4: Run** — PASS + suíte + `npm run check`.
- [ ] **Step 5: Commit** `feat(tv): projetos e dados do GC de cartão`.

### Task 2: GC de cartão no controlador

**Files:** Modify `public/js/overlay-model3.js`; Test `test/model3-controller.test.js` (acrescentar `cartaoAmarelo`/`cartaoVermelho` curtos ao `loadController`; um teste com as linhas do tempo reais para os textos).

**Interfaces:**
- Consumes `CARD_LABELS`, `CARD_PROJECTS` (Task 1).
- Produces `window.PlacarModel3.playCard(side, card)` com `card = { type, number, name, photo }`; `debug().playing` = chave do projeto durante o cartão; `debug().card` = `{ side, type }` ou `null`.

Comportamento (o implementador não deduz):
- `playCard` ignora se o placar não está visível ou o lado é inválido; senão entra em `goalQueue` como `{ side, card }`; `startGoal` toca `CARD_PROJECTS[type]` inteiro; no fim, `steady = closedSteady()` e `settle()` (que toca `rcEntrando` se os cartões vermelhos mudaram).
- `draw()` com cartão tocando: desenha primeiro o placar fechado parado (`closedSteady()` no último quadro, mesma ligação do placar) e depois o projeto do cartão no tempo dele.
- Ligação do cartão: texto `"00 NOME"` → `[number, name]` juntos em maiúsculas pt-BR (sem número: só nome), `fitWidth` 300 px de tela; textos `"CARTÃO AMARELO"`/`"CARTÃO VERMELHO"` → `CARD_LABELS[type]`; imagem `Escudo` → escudo do time (sem escudo: sigla, como a escalação); `Foto do jogador` → foto ou silhueta (`window.PlacarModel3Lineup.imageFor`); fill `#ff11113b` → `colors.dark` do time; `Retângulo 2` no `secondYellow` → degradê duro metade amarelo (a cor do projeto amarelo) / metade vermelho com 2 px de tela escuros no meio.
- Faixa de estatística: cartão tocando conta como "placar não parado" (some; se fixa, volta).
- `cancelGoals`/`deactivate` descartam cartões na fila.

- [ ] **Step 1: Failing tests**:
  - `cartão espera o gol e toca o projeto do tipo` (amarelo → `cartaoAmarelo`; 2º amarelo → `cartaoVermelho`).
  - `cartão com o placar retirado não toca`.
  - `faixa de estatística fixa some durante o cartão e volta`.
  - `textos do GC de cartão` (linhas do tempo reais, `fillText` capturado via `drawAt('cartaoVermelho', 3000, null, null, null, { card: { side:'home', type:'secondYellow', number:'10', name:'Arrascaeta' } })`): contém `'10 ARRASCAETA'` e `'SEGUNDO AMARELO'`; sem número → `'ARRASCAETA'`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): GC de cartão no modelo 3`.

### Task 3: Overlay e painel

**Files:** Modify `public/js/overlay.js` (ramo `tv`: `visual.cardShow`, primeira leitura só anota; `id` novo → `model3.playCard(side, { type, number, name, photo: scorerPhoto(game, state.catalog, side, cardShow) })`), `public/control.html` (linha `#cardRow` abaixo de `#scorerRow`: `data-card-side="home|away"`, `<select id="cardPlayer">`, botões `data-card-type="yellow|red|secondYellow"` "Amarelo", "Vermelho", "2º amarelo"), `public/js/live.js` (lista = `scorerOptions`; clicar no tipo grava `visual.cardShow` e, se `cardRedCards` não for `null`, também `manualPatch('redCards', { teams: { [side]: { redCards } } })` no mesmo `queuePatch`); Test `test/server.test.js` (marcação).

- [ ] **Step 1: Failing test** `painel tem a linha de cartão` — `id="cardPlayer"`, `data-card-type="yellow"`, `data-card-type="red"`, `data-card-type="secondYellow"`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Browser check** (servidor isolado 4599, navegador do usuário): amarelo do Arrascaeta (com foto) → GC por cima do placar, relógio visível, placar intacto no fim; vermelho → no fim o placar ganha o cartão (animação de cartão); 2º amarelo com o placar retirado → sem GC, cartão vermelho somado; recarregar o overlay → nada toca.
- [ ] **Step 6: Commit** `feat(tv): cartões no overlay e no painel`.

### Task 4: Conferência e fechamento

- [ ] **Step 1: Browser check** quadro a quadro com o projeto (três tipos; com foto e silhueta; nome longo; sem número; sem escudo). Ajustar só constantes; registrar no ledger.
- [ ] **Step 2:** LEIA-ME (item "Cartões" na seção MODELO 3) e versão 1.0.32; suíte, `npm run check`, varredura de arquivos do pacote vazia.
- [ ] **Step 3: Commit** `docs(tv): cartões no LEIA-ME e versão 1.0.32`; merge após OK do usuário.
