# Apresentação dos times do Modelo 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quadro de pré-jogo do pacote em tela cheia (escudos, nomes, campeonato, rodada, estádio, cidade), com o placar saindo e voltando.

**Architecture:** Converte `apresentacao`. Um controlador próprio (`overlay-model3-intro.js`) desenha no canvas do placar enquanto ele está suspenso; uma ligação (`model3-intro-link.js`, no molde da da escalação) tira e devolve o placar e guarda os gols. Pedido em `visual.introShow`.

**Tech Stack:** JavaScript sem dependências, Node 22 (`./runtime/node.exe`), `node:test` + `vm`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-apresentacao-design.md`

## Global Constraints

- Branch `modelo-3-apresentacao`; merge só com OK do usuário. Versão final `1.0.36` (package.json, server.js, INICIAR-PLACAR.bat, LEIA-ME.txt, todas as `?v=` de control.html e overlay.html; scripts novos com `?v=`).
- Commits com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Interface em PT-BR. Nenhum arquivo do pacote no repositório.
- Tempos do projeto: entrada pronta `INTRO_IN_END = 2550`; saída `INTRO_OUT_FROM = 7250` até o fim (8 365). Tempo total pedido = `seconds` (1–120, padrão 8); se menor que a animação, toca só entrada + saída.
- Textos do pacote: `CASA`, `X`, `FORA`, `ESTÁDIO`, `CIDADE`, `RODADA/FASE ELIMINAR`; imagens `Escudo Casa`, `Escudo Fora`, logo (rótulo começando por `Campeonato_`); faixas `#ff11113b` (casa) e `#ff1d2964` (visitante).

## Review Focus

1. Gol durante a apresentação — toca quando o placar volta (Task 3).
2. Retirar com a apresentação "pelo tempo" ainda entrando — sai logo depois da entrada, sem travar (Task 2).
3. Recarregar com "Fixa" no ar — volta parada, sem a entrada; recarregar depois de Retirar — nada (Task 3).
4. Campos vazios (sem estádio, cidade, rodada, logo ou escudo) — somem / sigla (Task 2).
5. Nome muito longo — encolhe sem vazar do painel do meio (Task 2, conferência na Task 4).

---

### Task 1: Projeto e dados

**Files:** Modify `scripts/alight-para-timeline.js` (`apresentacao: 'Apresentação dos times - Pacote Gráfico Globo 2025.xml'`) e regenerar (só ele novo); `server.js` (`match.stadium`, `match.city`, `match.round` com `cleanText(…, 60)` no normalizador do jogo; `visual.introShow`); `public/js/common.js` (`model3IntroSnapshot`); `public/control.html` (três campos no passo Competição de Preparar jogo, `data-bind="match.round|match.stadium|match.city"`, maxlength 60); Tests `test/model3-timeline.test.js`, `test/server.test.js`, `test/model3-snapshot.test.js`.

**Interfaces (Produces):**
- `visual.introShow = { id, action: 'show'|'hide' (inválido → 'hide'), seconds (1–120, padrão 8), fixed: boolean }`.
- `Placar.model3IntroSnapshot(game) -> { home: { name, abbr, crest, colors }, away: {…}, competitionLogo, round, stadium, city }` — `name` em maiúsculas pt-BR (vazio → sigla); `colors` = `model3TeamColors` como no placar.

- [ ] **Step 1: Failing tests** — conversor tem `apresentacao`; servidor guarda `stadium/city/round` (cortados em 60) e normaliza `introShow` (`action:'x'` → `'hide'`, `seconds: 500` → 120, sem `seconds` → 8); `model3IntroSnapshot` com nomes, sigla quando o nome falta, logo e campos vazios; painel tem os três campos.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Commit** `feat(tv): projeto e dados da apresentação dos times`.

### Task 2: Controlador da apresentação

**Files:** Create `public/js/overlay-model3-intro.js`; Test `test/model3-intro.test.js` (novo; canvas falso; linha do tempo curta para tempo, real para textos).

**Interfaces (Produces):** `window.PlacarModel3Intro = { start(snapshot, { seconds, fixed, instant }, onDone), stop(animated), active(), setTimeScale(value), drawAt(snapshot, ms), debug() -> { active, phase: 'in'|'hold'|'out'|null } }`. Usa `window.PlacarModel3.canvas()` e `fontHooks` (como a escalação) e `window.PlacarModel3Render.drawScene`.

Comportamento:
- `start`: toca 0 → `INTRO_IN_END`, para (`hold`) por `seconds·1000 − INTRO_IN_END − (fim − INTRO_OUT_FROM)` ms (≥ 0) ou até `stop` se `fixed`; toca `INTRO_OUT_FROM` → fim; chama `onDone`. `instant`: começa já parado.
- `stop(true)`: se entrando, sai logo depois da entrada; se parado, toca a saída; `stop(false)`: some na hora e chama `onDone`.
- Ligação: `CASA`/`FORA` → nomes (maiúsculas, `fitWidth` 520 px de tela); `X` fica; `ESTÁDIO`/`CIDADE`/`RODADA/FASE ELIMINAR` → valores (maiúsculas; vazio → escondido); `Escudo Casa`/`Escudo Fora` → escudo ou sigla (como a escalação); logo → `competitionLogo` (vazio → escondido); faixa `#ff11113b` → cores da casa, `#ff1d2964` → do visitante (degradê escuro→claro).

- [ ] **Step 1: Failing tests**: `pelo tempo: entra, para e sai e chama onDone`; `fixa: fica parada até stop(true)`; `instant: começa parada`; `stop(true) durante a entrada sai depois dela`; `textos com as linhas do tempo reais` (nomes, estádio, cidade, rodada; com campos vazios os textos não aparecem).
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): controlador da apresentação dos times`.

### Task 3: Ligação, overlay e painel

**Files:** Create `public/js/model3-intro-link.js`; Modify `public/overlay.html` (scripts novos depois da escalação), `public/js/overlay.js` (cria a ligação; `busy()` da apresentação conta como o da escalação; gols guardados; lê `visual.introShow`), `public/control.html` + `public/js/live.js` (cartão "Apresentação dos times": `#introShow` Mostrar, `#introSeconds` 1–120 valor 8, `#introFixed`, `#introHide` Retirar); Tests `test/model3-intro.test.js` (ligação), `test/server.test.js` (marcação).

**Interfaces:** `PlacarModel3IntroLink.create({ onDone }) -> { update(request, game, template), busy(), goal(side, before, after) -> boolean }` — `update` com o `visual.introShow`: primeira leitura só anota (e, se `show` + `fixed`, começa `instant` com o placar já suspenso); `id` novo `show` → `hide(placar)` → `suspend(true)` → `start`; `hide` → `stop(true)`; no fim `suspend(false)`, `onDone`, gols guardados tocam. Trocar o jogo ou sair do Modelo 3 → `stop(false)`.

- [ ] **Step 1: Failing tests**: `ligação: tira o placar e devolve no fim`; `ligação: gol durante a apresentação toca depois`; `ligação: abrir o overlay com Fixa no ar volta parada; com hide não toca`; `painel tem o cartão da apresentação`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Browser check** (4599): Mostrar 8 s → placar sai, apresentação, placar volta; Fixa + Retirar; gol no meio toca depois; recarregar com Fixa → volta parada.
- [ ] **Step 6: Commit** `feat(tv): apresentação dos times no overlay e no painel`.

### Task 4: Conferência e fechamento

- [ ] **Step 1:** Conferência com imagens (com e sem logo/estádio; nome longo; sem escudo). Ajustar só constantes; ledger.
- [ ] **Step 2:** LEIA-ME (item "Apresentação dos times"; campos novos em Preparar jogo > Competição) e versão 1.0.36; suíte, `npm run check`, varredura vazia.
- [ ] **Step 3: Commit** `docs(tv): apresentação no LEIA-ME e versão 1.0.36`; merge após OK do usuário.
