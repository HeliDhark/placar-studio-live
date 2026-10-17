# Estatísticas do Modelo 3 (etapa 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faixa de estatística do pacote ("Informações") embaixo do placar fechado do Modelo 3, com números ajustados no painel.

**Architecture:** Converte os projetos `informacoes` e `informacoesPct`. Os números ficam no jogo (`stats`) e o pedido de exibição em `state.visual.statShow`, no mesmo caminho do "Mostrar autor". O controlador do placar Modelo 3 desenha a faixa por cima do placar fechado parado, num ciclo entrada → parada → saída.

**Tech Stack:** JavaScript sem dependências, Node 22 (`./runtime/node.exe`), `node:test` + `vm`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-estatisticas-design.md`

## Global Constraints

- Branch `modelo-3-estatisticas`; merge no main só com OK do usuário. Versão final `1.0.31` (package.json, server.js, INICIAR-PLACAR.bat, LEIA-ME.txt, todas as `?v=` de control.html e overlay.html).
- Nenhum arquivo do pacote no repositório. Commits com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Interface em PT-BR.
- Estatísticas (chave → nome): corners → ESCANTEIOS; shots → FINALIZAÇÕES; shotsOnTarget → FINALIZAÇÕES NO GOL; possession → POSSE DE BOLA; fouls → FALTAS; offsides → IMPEDIMENTOS; yellowCards → CARTÕES AMARELOS; saves → DEFESAS; custom → nome digitado (até 24).
- Números inteiros 0–999 (posse 0–100, com "%", lados somando 100). Tempo 1–120 s, vazio/0 → 7. Fixa ignora o tempo.
- Ciclo do projeto: entrada 0–1716 ms; parada em 1716; saída 8616–8999.

## Review Focus

1. Gol com a faixa fixa no ar — a faixa some na hora, o gol toca sem atraso e a faixa volta com a entrada depois (Task 3).
2. Retirar durante a entrada (antes de 1716 ms) — sai sem pular para o fim nem ficar presa (Task 3).
3. Personalizada apagada com ela no ar — a faixa sai (Task 3).
4. Recarregar o overlay com `statShow.active` verdadeiro — não aparece sozinha (Task 4).
5. Posse digitada 120 ou −5 — vira 100/0 e o outro lado 0/100 (Task 2).

---

### Task 1: Converter os projetos

**Files:** Modify `scripts/alight-para-timeline.js` (`projects`), regenerate `public/js/model3-timelines.js`; Test `test/model3-timeline.test.js`.

- [ ] **Step 1: Failing test** `conversor inclui as informações` — `projects.informacoes === 'Informações - Pacote Gráfico Globo 2025.xml'` e `projects.informacoesPct === 'Informações (Porcentagem) - Pacote Gráfico Globo 2025.xml'`.
- [ ] **Step 2: Run** `./runtime/node.exe --test test/model3-timeline.test.js` — FAIL.
- [ ] **Step 3: Implement** e regenerar (`./runtime/node.exe scripts/alight-para-timeline.js "<pasta do pacote>"`); conferir que só esses dois projetos foram acrescentados (os outros 17 idênticos).
- [ ] **Step 4: Run** — PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): conversor inclui a faixa de informações`.

### Task 2: Dados das estatísticas

**Files:** Modify `server.js` (normalização do jogo: `stats`; `visual.statShow`; mapeamento legado ao lado de `lineups`), `public/js/control-core.js` (listas de chaves do jogo nas linhas com `['match', 'teams', 'penalties', 'lineups', 'flashscore']` ganham `'stats'`), `public/js/common.js` (`gameItems` legado leva `stats`; novas funções); Tests `test/server.test.js`, `test/model3-snapshot.test.js`.

**Interfaces:**
- Produces `window.Placar.STAT_KEYS` (ordem do painel) e `STAT_LABELS` (Global Constraints).
- Produces `possessionPair(value) -> { home, away }` — `home = clamp(round(value), 0, 100)`, `away = 100 − home`.
- Produces `model3StatSnapshot(game, statShow) -> { key, label, home, away, percent } | null` — `label` em maiúsculas pt-BR; `home`/`away` como texto (`"58%"` na posse); `null` se chave inválida ou personalizada sem nome.
- Servidor: `game.stats` sempre completo (`{ home: 0, away: 0 }` por chave; `custom: { name: '', home: 0, away: 0 }`); `visual.statShow = { key, id, seconds, fixed, active }` (`key` válida ou `'corners'`).

- [ ] **Step 1: Failing tests**:
  - `model3-snapshot`: `estatística: nome, porcentagem e personalizada` — corners 8×0 → `{label:'ESCANTEIOS', home:'8', away:'0', percent:false}`; possession 58/42 → `home:'58%'`; custom sem nome → `null`; custom `'Chutes de longe'` → label `'CHUTES DE LONGE'`.
  - `model3-snapshot`: `posse completa 100` — `possessionPair(58)` → 58/42; `possessionPair(120)` → 100/0; `possessionPair(-5)` → 0/100.
  - `server`: `estatísticas do jogo e pedido de exibição são normalizados` — patch com `corners.home: 1200`, `possession.home: 140`, `custom.name` de 40 letras e `statShow.seconds: 0` → 999, 100, nome com 24, seconds 7; jogo sem `stats` volta com todas as chaves zeradas.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS + suíte + `npm run check`.
- [ ] **Step 5: Commit** `feat(tv): dados das estatísticas do jogo`.

### Task 3: Faixa no controlador do Modelo 3

**Files:** Modify `public/js/overlay-model3.js`; Test `test/model3-controller.test.js` (acrescentar `informacoes` e `informacoesPct` curtos ao `loadController`).

**Interfaces:**
- Consumes o retrato da Task 2 (`stat` = saída de `model3StatSnapshot`).
- Produces na API `window.PlacarModel3`: `showStat(stat, seconds, fixed)`, `hideStat()`, `updateStat(stat)`; `debug().stat = { key, phase: 'in'|'hold'|'out'|'parked'|null, fixed }`.

Comportamento (o implementador não deduz):
- Projeto `informacoesPct` se `stat.percent`, senão `informacoes`. Fases: `in` toca 0→1716; `hold` desenha em 1716 por `seconds` (fixa: sem fim); `out` toca 8616→8999 e some.
- Desenho: em `draw()`, depois do placar, se há faixa e o placar está fechado parado (`phase === 'closed'`, sem `playing`, `!penaltyMode`, visível, não suspenso), `drawScene` do projeto da faixa no tempo dela, com ligação própria: `"0"` → `stat.home`, `"3"` → `stat.away`, `"ESCANTEIOS"` → `stat.label` (`fitWidth` = largura da caixa do meio), camadas `ncf.mp4` e a imagem `GC de Gol…` ocultas; mesmas fontes do placar.
- `showStat` com faixa no ar: troca o conteúdo; mesma chave → só reinicia o tempo; outra chave → troca sem reanimar. `hideStat` em `in`/`hold` → `out` a partir de 8616. `updateStat` troca números sem mexer no tempo; `null` → `hideStat`.
- Placar saindo do fechado parado (gol, aberto, pênaltis, escalação, retirado): a faixa some na hora; se `fixed`, fica `parked` e volta com `in` quando o placar fechado parado reaparece; senão é descartada.
- Ciclo por `setTimeout` (mesmo fallback do placar quando os quadros param).

- [ ] **Step 1: Failing tests**:
  - `faixa: entra, segura pelo tempo e sai` (tempo acelerado: projeto curto e `seconds` pequeno).
  - `faixa fixa não sai sozinha; Retirar sai, também durante a entrada`.
  - `faixa: trocar estatística no ar não reanima; mesma estatística reinicia o tempo`.
  - `faixa some no gol; fixa volta depois, com tempo não volta`.
  - `faixa: personalizada apagada no ar (updateStat(null)) sai`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): faixa de estatísticas no modelo 3`.

### Task 4: Overlay e painel

**Files:** Modify `public/js/overlay.js` (ramo `tv`: lê `visual.statShow`; primeira leitura só anota o `id`; `id` novo + `active` → `showStat(model3StatSnapshot(game, statShow), seconds, fixed)`; `active` false → `hideStat`; a cada atualização com faixa no ar → `updateStat`), `public/control.html` (cartão `live-stats-card` no Ao vivo: linhas com `data-stat-key`, botões `data-stat-step="home|away"` ±1, `data-stat-show`, campo `#statCustomName`, `#statSeconds` (padrão 7), chave `#statFixed`, `#statHide`), `public/js/live.js` (números via `control.queuePatch({ stats: … })`; posse com `possessionPair`; Mostrar/Retirar via `visual.statShow`); Test `test/server.test.js` (marcação do painel).

- [ ] **Step 1: Failing test** `painel tem o cartão de estatísticas` — o HTML tem `data-stat-key="corners"`, `data-stat-key="custom"`, `id="statSeconds"`, `id="statFixed"`, `id="statHide"`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Browser check** (servidor isolado 4599, navegador do usuário): Mostrar escanteios 8×0 com tempo 3 s → entra, segura, sai; Fixa → fica; Retirar → sai; trocar para posse 58% no ar; gol com fixa no ar → some e volta; recarregar o overlay com faixa ativa → não aparece.
- [ ] **Step 6: Commit** `feat(tv): estatísticas no overlay e no painel`.

### Task 5: Acréscimo livre (pedido do usuário)

**Files:** Modify `public/js/control-rules.js` (`addedTimeValue(value) -> number`: inteiro 0–99; vazio/inválido → 0), `public/control.html` (o número do acréscimo vira `<input id="liveAddedInput" type="number" min="0" max="99">`, mantendo − / + e atalhos +1…+7), `public/js/live.js` (`setAdditionalTime` usa `addedTimeValue`; o campo grava ao confirmar/sair; a renderização não sobrescreve enquanto você digita), `server.js` (`match.additionalTime` inteiro 0–99 na normalização do jogo); Tests `test/control-rules.test.js`, `test/server.test.js`.

- [ ] **Step 1: Failing tests** — `addedTimeValue`: 12 → 12, 150 → 99, -3 → 0, 'x' → 0, 7.6 → 7; servidor: patch `additionalTime: 150` → 99; painel tem `id="liveAddedInput"`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Browser check** — digitar 12 no Ao vivo → Modelo 3 mostra "+12" na caixa branca sem vazar.
- [ ] **Step 6: Commit** `feat(painel): acréscimo livre de 0 a 99`.

### Task 6: Conferência e fechamento

**Files:** `LEIA-ME.txt` (item "Estatísticas" na seção MODELO 3), versão `1.0.31` (Global Constraints).

- [ ] **Step 1: Browser check** quadro a quadro com o projeto (entrada 0–1716, saída 8616–8999) e com o quadro "8 ESCANTEIOS 0" do Fla x Corinthians 2026 (https://www.youtube.com/watch?v=oxXjXSwQ40w, ~70 s): posição embaixo do placar, cores, tamanhos. Ajustar só constantes; registrar no ledger.
- [ ] **Step 2: Run** suíte, `npm run check`, `git ls-files | grep -iE "\.(ttf|otf|mp4|mp3|webp)$|globo"` vazio.
- [ ] **Step 3: Commit** `docs(tv): estatísticas no LEIA-ME e versão 1.0.31`; merge no main após OK do usuário.
