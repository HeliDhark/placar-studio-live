# Escalação do Modelo 3 (TV) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Em cena com placar Modelo 3, a escalação sai no visual do projeto "Escalação" do pacote, com modos automático e manual.

**Architecture:** O projeto do pacote é convertido como os outros (`escalacao`). Para cada time, uma função pura monta uma cena própria a partir dele: escolhe a versão de cada linha pelo número de jogadores, desloca no tempo o que precisa, encaixa o quadro final depois da última linha e marca cada camada com o dado que ela mostra. Um controlador novo toca essa cena no mesmo canvas e renderizador do Modelo 3. O overlay alterna placar ↔ escalação.

**Tech Stack:** JavaScript sem dependências (navegador + Node 22 em `./runtime/node.exe`), `node:test` + `vm`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-escalacao-design.md`

## Global Constraints

- Nenhum arquivo do pacote (imagens, fontes, vídeos) entra no repositório; campo e silhueta desenhados por código.
- Branch `modelo-3-escalacao`; merge no main só com OK do usuário.
- Versão final `1.0.30` (package.json, server.js, INICIAR-PLACAR.bat, LEIA-ME.txt, `?v=` do control.html).
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos de interface em PT-BR. Testes: `./runtime/node.exe --test`; verificação: `npm run check`.
- Silhueta quando falta foto (jogador e técnico); reservas: 1 coluna até 12, 2 colunas de 13 a 24 (letra diminui só o
  necessário), páginas de 24 trocando a cada 5 s (ou no Avançar no manual) acima de 24.
- Automático padrão ligado. Dois times: casa inteira, depois visitante. Apresentações no Modelo 3: `sequence` e `board`
  (`starters` → `sequence`, `bench` → `board`).
- Placar Modelo 3 sai (animação de saída) ao começar a escalação e volta (entrada) ao terminar/retirar; gol durante a
  escalação toca depois que o placar volta.

## Review Focus

1. Esquema com 5 linhas (ex.: 4-1-2-1-2) — o quadro final deve vir depois da 5ª linha, sem cortar nada (Task 2).
2. Foto com URL quebrada ou lenta — silhueta até carregar; nunca espaço vazio (Task 4).
3. "Ocultar" no meio de uma linha (fora do quadro final) — sai com fade de 300 ms e o placar volta (Task 4).
4. Trocar o jogo da cena ou o modelo durante a escalação — encerra sem animação e sem placar duplicado (Task 5).
5. Reservas com 25 nomes — páginas trocam e a última página não repete nomes (Task 3).

---

## File Structure

- `scripts/alight-para-timeline.js` — adiciona o projeto `escalacao`.
- `public/js/model3-timelines.js` — regenerado.
- `public/js/common.js` — `lineupLines`, `lineupPitch`, `benchLayout`, `model3LineupSnapshot` (puros).
- `public/js/model3-lineup-scene.js` (novo) — `buildLineupScene(base, lineup)` (pura, sobre os dados da linha do tempo).
- `public/js/overlay-model3-lineup.js` (novo) — controlador `window.PlacarModel3Lineup`.
- `public/js/overlay.js`, `public/overlay.html` — integração.
- `public/js/live.js`, `public/control.html`, `server.js` — Automático, Avançar, campos novos do módulo.
- Testes: `test/model3-lineup.test.js` (novo), `test/model3-timeline.test.js`, `test/server.test.js`.

### Task 1: Converter o projeto Escalação

**Files:** Modify `scripts/alight-para-timeline.js` (objeto `projects`), regenerate `public/js/model3-timelines.js`; Test `test/model3-timeline.test.js`.

**Interfaces:** Produces `window.PlacarModel3Timelines.escalacao` (duração 34 632 ms).

- [ ] **Step 1: Write the failing test** `conversor inclui a escalação` — `assert.equal(projects.escalacao, 'Escalação - Pacote Gráfico Globo 2025.xml')`.
- [ ] **Step 2: Run** `./runtime/node.exe --test test/model3-timeline.test.js` — Expected: FAIL (undefined).
- [ ] **Step 3: Implement** — adicionar `escalacao` em `projects`; rodar `./runtime/node.exe scripts/alight-para-timeline.js "<pasta do pacote>"`.
- [ ] **Step 4: Run** the test — PASS; e `grep -c '"escalacao"' public/js/model3-timelines.js` = 1.
- [ ] **Step 5: Commit** `feat(tv): conversor inclui a escalação do pacote`.

### Task 2: Linhas, campo e cena por time (lógica pura)

**Files:** Modify `public/js/common.js`; Create `public/js/model3-lineup-scene.js`; Test `test/model3-lineup.test.js` (carrega `common.js` e `model3-lineup-scene.js` via `vm`).

**Interfaces:**
- Produces `lineupLines(team) -> Array<Array<Player>>` — índice 0 = goleiro (1 jogador); depois as linhas do gol ao ataque. `Player = { number, name, position, photo }`. Formação `/^\d(-\d){1,4}$/` somando 10 → contagens; senão agrupa por `position` (DF, MF, FW, na ordem da lista); se faltar, 4-4-2. Linha com mais de 5 → duas linhas (metade arredondada para cima primeiro). Jogadores sem nome são descartados antes.
- Produces `lineupPitch(lines) -> Array<{ x, y }>` (deslocamento relativo ao goleiro, na ordem de `lines.flat()`). 4-2-3-1 exatamente: GK (0,0); DF (-220,-91),(-99,-85),(72,-85),(189,-91); MF (-99,-266),(72,-266); MF (-208,-442),(-17,-411),(179,-442); FW (-17,-555). Outros: linhas externas em y igualmente espaçados de -88 a -555; x = -16 + (j-(n-1)/2)·passo, passo por n = {1:0, 2:171, 3:193, 4:136, 5:102}.
- Produces `buildLineupScene(base, lineup) -> { scene, parts }` em `model3-lineup-scene.js`, exportado como `window.PlacarModel3LineupScene`. `lineup` = saída da Task 3 (`model3LineupSnapshot`). `parts = Array<{ kind: 'gk'|'line'|'board', from, hold, to }>` em ms da nova cena.

Algoritmo de `buildLineupScene` (o implementador não deduz sozinho):
- Clonar `base` (JSON). Janelas originais das linhas: começos `S = [6633, 11866, 17100, 22366]`; `LINE_STEP = 5233`; grupos de linha são as camadas de topo cujo rótulo casa `/^(\d) Jogador(es)?/` (o número = quantidade).
- Para a linha i (1..L) com n jogadores: pega o grupo de n da janela `min(i-1, 3)`; se não houver, o grupo de n de qualquer janela; desloca `start`, `end` e os `t` das trilhas de topo dele por `6633 + (i-1)·LINE_STEP − começoOriginalDaJanelaDele`. Remove todos os outros grupos de linha.
- `delta = (L − 4)·LINE_STEP`. Camadas de topo com `start ≥ 27000` (quadro final): desloca `start`, `end` e todos os `t` das trilhas por `delta`. Camadas que atravessam (início < 27000 e fim > 27000: fundo, cabeçalho, escudo): `end += delta` e `t > 27000` nas trilhas `+= delta`. `scene.duration = 34632 + delta`.
- Marcar camadas com `lineupRole` e `player`: no grupo "Goleiro" e em cada filho `Grupo 2 Copy*` dos grupos de linha (filhos ordenados por x da trilha `location`), imagem → `photo`, texto `"1"` (ou só dígitos) → `number`, texto `"NOME"` → `name`. Topo: texto `NOME DO TIME` → `teamName`; texto `4-2-3-1` → `formation`; imagem com `logo` no rótulo → `crest`; imagem `Foto do Técnico` → `coachPhoto`; grupo `Técnico`: texto `NOME` → `coachName`; imagem cujo rótulo começa com `301` → `pitch`; grupo `Escalação`: filhos `Grupo 3*` recebem `player` (ordem: `Grupo 3` = goleiro, depois na ordem da tabela 4-2-3-1 acima) e `pitchSlot` (índice), e seus textos `number`/`name` como acima; texto `RESERVAS` → `benchTitle`; retângulo `#ff161616` do quadro com x ≈ 1477 → `benchPanel`.
- `parts`: `gk` {from: 0, hold: 6633−700, to: 6633}; linha i {from: 6633+(i−1)·LINE_STEP, hold: from+LINE_STEP−700, to: from+LINE_STEP}; `board` {from: 27600+delta, hold: 33800+delta, to: 34632+delta}.

- [ ] **Step 1: Write the failing tests** em `test/model3-lineup.test.js`:
  - `lineupLines: 4-2-3-1, 4-3-3, 3-5-2, vazio por posições, 6 numa linha divide` — contagens `[1,4,2,3,1]`, `[1,4,3,3]`, `[1,3,5,2]`; formação `''` com posições GK,DF×4,MF×4,FW×2 → `[1,4,4,2]`; `'3-6-1'` → `[1,3,3,3,1]`; nome vazio descartado.
  - `lineupPitch: 4-2-3-1 igual ao pacote; 4-3-3 dentro do campo sem sobreposição` — igualdade com a tabela; todos `|x| ≤ 278`, `-555 ≤ y ≤ 0`, distância mínima entre dois > 60.
  - `buildLineupScene: 4-2-3-1 mantém o tempo; 4-3-3 encurta uma linha; 5 linhas alongam` — `scene.duration` 34632 / 29399 / 39865; `parts.map(p => p.kind)` = `['gk','line','line','line','line','board']` para 4-2-3-1; o quadro de 4-3-3 começa em 27600−5233.
  - `buildLineupScene: versão de 5 na 2ª linha vem deslocada de outra janela` — para 3-5-2, existe um grupo `5 Jogadores` com `start` = 11866 (± 1) e nenhum outro grupo de linha na janela 2.
  - `buildLineupScene: marca cada camada com o dado` — para 4-2-3-1 com nomes `J1..J11`, as camadas `name` em ordem de linha/x leem `J1..J11`; existe exatamente uma camada de cada papel de topo.
- [ ] **Step 2: Run** `./runtime/node.exe --test test/model3-lineup.test.js` — Expected: FAIL (funções inexistentes).
- [ ] **Step 3: Implement** `lineupLines`, `lineupPitch` em `common.js` (exportar em `window.Placar`) e `buildLineupScene` em `model3-lineup-scene.js`.
- [ ] **Step 4: Run** the tests — PASS; e a suíte inteira.
- [ ] **Step 5: Commit** `feat(tv): linhas, campo e cena da escalação do modelo 3`.

### Task 3: Retrato da escalação e reservas

**Files:** Modify `public/js/common.js`; Test `test/model3-lineup.test.js`.

**Interfaces:**
- Produces `benchLayout(count) -> { columns: 1|2, pages: Array<[start, end]> }` — até 12: 1 coluna; 13–24: 2 colunas (12 linhas por coluna cabem no painel sem encolher; a letra só diminui se o nome não couber na largura da coluna, via `fitWidth`); acima de 24: páginas de 24 (`[0,24],[24,48],…`), 2 colunas.
- Produces `model3LineupSnapshot(game, side, module) -> { side, name, abbr, crest, colors, formation, lines, bench, benchLayout: benchLayout(bench.length), coach: { name, photo } | null }` — `lines` de `lineupLines`; `bench` = reservas com nome; `coach` null se `module.showCoach === false` ou nome vazio; `bench` vazio se `module.showBench === false`; `colors` = `model3TeamColors(primary, side)`; `formation` = texto da formação ou as contagens unidas por "-".

- [ ] **Step 1: Write the failing tests**:
  - `benchLayout: 1 coluna até 12, 2 colunas até 24, páginas acima` — `benchLayout(12)` → `{columns:1, pages:[[0,12]]}`; `benchLayout(13).columns` = 2; `benchLayout(25).pages` = `[[0,24],[24,25]]`.
  - `retrato da escalação: técnico e reservas obedecem às opções da cena` — showCoach false → `coach` null; showBench false → `bench` = []; formação vazia com posições → `formation` "4-4-2".
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(tv): retrato da escalação e reservas do modelo 3`.

### Task 4: Controlador da escalação

**Files:** Create `public/js/overlay-model3-lineup.js`; Modify `public/overlay.html` (scripts depois de `overlay-model3.js`: `model3-lineup-scene.js`, `overlay-model3-lineup.js`, `?v=1.0.30`); Test `test/model3-lineup.test.js` (controlador em `vm` com canvas falso e cena curta, como `test/model3-controller.test.js`).

**Interfaces:**
- Consumes `buildLineupScene`, `model3LineupSnapshot`, `window.PlacarModel3Render`, `window.PlacarModel3.canvas()` (mesmo canvas; o placar não desenha enquanto a escalação toca).
- Produces `window.PlacarModel3Lineup = { start(snapshots, presentation, auto, onEnd), advance(), stop(), setAuto(auto), active(), debug() }` — `snapshots` = 1 ou 2 retratos (casa, visitante); `presentation` `'sequence'|'board'`; `debug()` → `{ active, team: index, part: index, kind, paused, auto, benchPage }`.

Comportamento (o implementador não deduz):
- `sequence` toca as partes do time em ordem; `board` toca só a parte `board`. Auto: segue até o `to` da última parte e passa ao próximo time; no fim chama `onEnd`. Manual: para no `hold` de cada parte; `advance()` continua até o próximo `hold` (ou próximo time/fim). `advance()` no auto pula para o `from` da próxima parte.
- `stop()`: se a parte atual é `board`, toca de `hold` até `to` e encerra; senão fade de 300 ms (globalAlpha) e encerra; chama `onEnd`.
- Ligação (`bind`): `text` por `lineupRole` (`number`, `name` em maiúsculas pt-BR, `teamName`, `formation`, `coachName`); `image`: `photo`/`coachPhoto` → imagem carregada ou silhueta; `crest` → escudo ou nada (sigla desenhada no lugar do escudo pelo controlador); `pitch` → canvas 1920×1080 com o campo (linhas brancas 2 px: retângulo 682–1238 × 264–950, meio, círculo r 56 no centro, grandes áreas 250×100 nas duas pontas, medidas do PNG); `fitWidth` dos nomes = 150 px de tela (linhas) e 110 (campo); `fill` `#ff11113b` → `colors.light` do time; `hidden` para `benchTitle`/`coach*` quando ausentes. Grupos `Grupo 3*` do campo são posicionados por `lineupPitch` somando o deslocamento à trilha `location` original do `Grupo 3`.
- Silhueta: canvas cinza translúcido (cabeça círculo + ombros), mesmo tamanho da foto; cache por URL; foto que falha ao carregar fica silhueta.
- Reservas: desenhadas depois de `drawScene`, dentro do retângulo do `benchPanel` capturado no `fill` daquele quadro: linhas de 44 px, número em negrito à esquerda, nome à direita, conforme `benchLayout`; páginas trocam a cada 5 s no auto e no `advance()` no manual enquanto no `board`.
- Quadro sem `rAF` (OBS oculto): mesmo fallback por `setTimeout` do placar.

- [ ] **Step 1: Write the failing tests**:
  - `auto: toca gk, linhas e quadro e termina chamando onEnd`.
  - `manual: para em cada parte; advance passa; no fim chama onEnd`.
  - `dois times: casa depois visitante`.
  - `board: só o quadro`.
  - `stop no meio de uma linha: fade e onEnd; no quadro: toca a saída`.
  - `foto quebrada vira silhueta` (Image falso com `onerror`; a ligação devolve o canvas da silhueta).
  - `reservas com 25 nomes: duas páginas, a segunda só com o 25º`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): controlador da escalação do modelo 3`.

### Task 5: Integração no overlay

**Files:** Modify `public/js/overlay.js` (função `renderLineupModule` e ramo `tv`), `public/js/overlay-model3.js` (expor `yieldTo(callback)` se preciso); Test `test/model3-lineup.test.js` (controlador do placar + escalação no mesmo `vm`).

**Interfaces:**
- Consumes `window.PlacarModel3` (`hide`, `show`, `playGoal`) e `window.PlacarModel3Lineup`.
- Comportamento: em cena com `scoreboard.template === 'tv'`, o módulo de escalação usa o controlador novo (a escalação HTML fica escondida). Novo `playId` com `enabled` → `model3.hide()`, espera a saída (`fechando`), `lineup.start(...)`; `onEnd` → se o placar deve aparecer, `model3.show()` e toca os gols guardados. `enabled` false → `lineup.stop()`. Mudança de `template` ou `gameId` da cena → `stop` sem animação (novo método `stop(true)`), placar normal. Gols detectados com a escalação ativa vão para `pendingGoals` em vez de `playGoal`. `advanceId` novo → `lineup.advance()`; `auto` mudou → `setAuto`.

- [ ] **Step 1: Write the failing tests**:
  - `escalação tira o placar e devolve no fim`.
  - `gol durante a escalação toca depois que o placar volta`.
  - `trocar o modelo no meio encerra sem animação` (`stop(true)` não toca saída).
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): escalação do modelo 3 no overlay`.

### Task 6: Painel — Automático e Avançar

**Files:** Modify `public/control.html` (cartão `live-lineup-card`: botão `#advanceLineup` "Avançar" e chave `#lineupAuto` "Automático"), `public/js/live.js` (`showLineup` grava `auto`; Avançar grava `advanceId: Date.now()`; chave grava `auto`), `public/js/scenes.js` (com placar tv, o seletor de apresentação mostra só Completa e Quadro), `server.js` (normalização do módulo `lineup`: `auto` boolean padrão true, `advanceId` número ≥ 0); Test `test/server.test.js`.

- [ ] **Step 1: Write the failing test** `módulo de escalação guarda automático e avançar` — patch com `auto: false, advanceId: 123` volta igual; sem os campos → `auto: true, advanceId: 0`; e o HTML do painel tem `id="advanceLineup"` e `id="lineupAuto"`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte; `npm run check`.
- [ ] **Step 5: Commit** `feat(painel): avançar e automático na escalação`.

### Task 7: Conferência visual e fechamento

**Files:** Modify `LEIA-ME.txt` (seção "MODELO 3 (TV)": parágrafo da escalação), versão `1.0.30` nos arquivos dos Global Constraints.

- [ ] **Step 1: Browser check** (servidor isolado na porta 4599; captura do vídeo pela extensão do navegador do usuário): Flamengo 4-2-3-1 com fotos — comparar quadro a quadro com o vídeo em 120, 126, 132, 135, 141, 147, 150 s (cabeçalho, fotos, números, nomes, quadro final). Ajustar só constantes (`hold`, `fitWidth`, cores das barras) se divergir; registrar no ledger.
- [ ] **Step 2: Browser check** 4-3-3 e 3-5-2 (sem fotos → silhuetas), 25 reservas, modo manual com Avançar, dois times, Ocultar no meio de uma linha, gol durante a escalação.
- [ ] **Step 3: Run** suíte completa e `npm run check` — PASS; `git ls-files | grep -iE "\.(ttf|otf|mp4|mp3|webp)$|globo"` sem arquivos do pacote.
- [ ] **Step 4: Commit** `docs(tv): escalação do modelo 3 no LEIA-ME e versão 1.0.30`; merge no main após OK do usuário.
