# Substituição do Modelo 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GC de substituição do pacote por cima do placar fechado do Modelo 3, com até 5 pares por pedido e a escalação do jogo atualizada (com Desfazer).

**Architecture:** Converte o projeto `substituicao`. Regras puras de troca/desfazer em `control-rules.js`; o painel grava a escalação nova e o pedido `visual.subShow` num só patch. O controlador do placar põe um item por par na fila do gol/autor/cartão e toca o projeto desenhando antes o placar fechado parado (como o cartão).

**Tech Stack:** JavaScript sem dependências, Node 22 (`./runtime/node.exe`), `node:test` + `vm`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-10-17-modelo-3-substituicao-var-design.md` (Parte 1)

## Global Constraints

- Branch `modelo-3-substituicao-var`; merge só com OK do usuário. Versão final `1.0.33` (package.json, server.js, INICIAR-PLACAR.bat, LEIA-ME.txt, todas as `?v=` de control.html e overlay.html).
- Nenhum arquivo do pacote no repositório. Commits com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Interface em PT-BR.
- Até 5 pares por pedido; `subbedOff` até 24 jogadores; `subLog` até 10 levas (descarta a mais antiga).
- Projeto medido (`Substituição - Pacote Gráfico Globo 2025.xml`, 7 465 ms): texto sem rótulo + `Triângulo 1 Copy` (vermelho `#ffe20013`) = **quem sai** (aparece sozinho primeiro); texto `3 LÉO ORTIZ Copy` + `Triângulo 1` (verde `#ff68e52c`) = **quem entra** (fica sozinho no fim); `Escudo` (imagem); `Retângulo 1` degradê `#ff11113b`→`#ff1d2964`.

## Review Focus

1. Mesmo jogador escolhido duas vezes (duas saídas iguais ou duas entradas iguais) — nada é aplicado (Task 1).
2. Pedido com o placar retirado — a escalação muda, o GC não toca (Tasks 2 e 3).
3. Desfazer depois de a escalação mudar por fora (Flashscore, Preparar jogo) — não estraga a escalação; avisa que não dá (Task 1).
4. Jogador do Banco entrando e depois Desfazer — não vai para os reservas (Task 1).
5. Nome longo / sem número — encolhe sem vazar / só o nome (Task 2, conferência na Task 4).

---

### Task 1: Projeto, regras e dados

**Files:** Modify `scripts/alight-para-timeline.js` (`projects.substituicao = 'Substituição - Pacote Gráfico Globo 2025.xml'`) e regenerar `public/js/model3-timelines.js` (conferir que só esse projeto foi acrescentado); `public/js/control-rules.js`; `public/js/common.js`; `server.js`; Tests `test/model3-timeline.test.js`, `test/control-rules.test.js`, `test/server.test.js`, `test/model3-snapshot.test.js` (ou o arquivo onde já estão os testes de `scorerOptions`).

**Interfaces (Produces):**
- Par: `{ slot: 0..10, benchIndex: -1..23, player: { catalogPlayerId, number, name, photo } }` (`benchIndex -1` = veio do elenco do Banco).
- `PlacarRules.applySubstitutions(lineup, pairs) -> lineup | null` — devolve uma cópia nova com `starters`, `bench`, `subbedOff`, `subLog` atualizados; `null` se: 0 ou mais de 5 pares, `slot` sem titular com nome, `slot` repetido, `benchIndex` fora dos reservas, `benchIndex >= 0` repetido, jogador que entra repetido (mesmo `catalogPlayerId` não vazio, ou mesmo número+nome).
  - `starters[slot] = { ...player, position: starters[slot].position }`; quem sai vai para o fim de `subbedOff` (máx. 24); reservas usados saem de `bench`.
  - `subLog.push({ pairs: [{ slot, benchIndex, out, in }] })` com `out`/`in` jogadores completos; máx. 10.
- `PlacarRules.undoSubstitutions(lineup) -> lineup | null` — `null` se `subLog` vazio **ou** se algum `starters[slot]` não é mais o `in` da leva (compara `catalogPlayerId`, ou número+nome); senão: `starters[slot] = out`, remove de `subbedOff` a última ocorrência de cada `out`, reinsere em `bench` cada `in` com `benchIndex >= 0` na posição original (ordem crescente de `benchIndex`), tira a leva de `subLog`.
- `Placar.substitutionOptions(game, catalog, side) -> { out: [{ key, slot, catalogPlayerId, number, name }], in: [{ key, benchIndex, catalogPlayerId, number, name }] }` — `out` = titulares com nome (`slot` = índice); `in` = reservas (`benchIndex` = índice) + elenco do Banco fora da escalação (`benchIndex: -1`), reaproveitando `scorerOptions`.
- Servidor: `lineups[side].subbedOff` (lista de `normalizeLineupPlayer`, até 24) e `lineups[side].subLog` (até 10 levas; cada uma até 5 pares `{ slot: int 0..10, benchIndex: int -1..23, out, in }` com jogadores normalizados); `visual.subShow = { id, side, pairs: [{ outNumber(4), outName(80), inNumber(4), inName(80) }] }` (até 5 pares; lado inválido → `home`).

- [ ] **Step 1: Failing tests**:
  - conversor tem `substituicao`;
  - `applySubstitutions` troca 2 pares (vaga e `position` mantidas, reservas removidos, `subbedOff` com os 2, `subLog` com 1 leva), aceita jogador do Banco (`benchIndex -1`, `bench` intacto), devolve `null` para: entrada repetida, `slot` repetido, 6 pares, `slot` sem nome;
  - `undoSubstitutions` volta exatamente ao `lineup` anterior (`starters`, `bench`, `subbedOff` iguais aos de antes — `deepStrictEqual`), não põe o jogador do Banco nos reservas, devolve `null` sem leva e `null` se `starters[slot]` foi trocado por fora;
  - `subLog` com 11 levas guarda só as 10 últimas;
  - `substitutionOptions` lista titulares em `out` e reservas + Banco em `in`;
  - servidor normaliza `subbedOff`, `subLog` (`slot: 99` → descartado ou limitado — escolher descartar o par) e `subShow` (6 pares → 5).
- [ ] **Step 2: Run** `./runtime/node.exe --test` — FAIL nos novos. **Step 3: Implement.** **Step 4: Run** — PASS + suíte + `npm run check`.
- [ ] **Step 5: Commit** `feat(tv): projeto, regras e dados da substituição`.

### Task 2: GC de substituição no controlador

**Files:** Modify `public/js/overlay-model3.js`; Test `test/model3-controller.test.js` (acrescentar um `substituicao` curto ao `loadController`; um teste com as linhas do tempo reais para os textos).

**Interfaces:**
- Produces `window.PlacarModel3.playSubstitution(side, pairs)` com `pairs = [{ outNumber, outName, inNumber, inName }]` (até 5); `debug().playing === 'substituicao'` e `debug().sub = { side, inName, outName }` durante o GC, senão `null`.

Comportamento (o implementador não deduz):
- `playSubstitution` ignora se o placar não está visível, o lado é inválido ou `pairs` vazio; senão um item `{ side, sub: pair }` por par na `goalQueue`, na ordem; `startGoal` toca `substituicao` inteiro; no fim `steady = closedSteady()` e `settle()` — igual ao cartão.
- `draw()` com substituição tocando: `drawClosedUnder()` e depois o projeto com `subBind(item)`.
- `subBind`: texto do layer de rótulo `3 LÉO ORTIZ Copy` → entra; outro texto `"00 NOME"` → sai; cada um `[number, name]` juntos em maiúsculas pt-BR (sem número: só nome), `fitWidth` `SUB_NAME_WIDTH = 300` px de tela; imagem `Escudo` → escudo do time (sem escudo: `crestFallback(abbr)`); `gradient` `#ff11113b` → `[colors.dark, colors.light]` do time; fontes/peso como no `cardBind`.
- Faixa de estatística e `cancelGoals`/`deactivate`: substituição conta como o cartão (some/volta; descartada).
- `drawAt(key, ms, null, null, null, { sub: { side, outNumber, outName, inNumber, inName } })` desenha o quadro (conferência e testes).

- [ ] **Step 1: Failing tests**:
  - `substituição: um GC por par, depois do gol` — gol na fila, `playSubstitution('home', [p1, p2])` → toca o gol, depois `substituicao` com `p1`, depois com `p2` (`debug().sub.inName`);
  - `substituição com o placar retirado não toca`;
  - `textos do GC de substituição (linhas do tempo reais)` — `drawAt('substituicao', 4000, …, { sub: { side:'home', outNumber:'9', outName:'Pedro', inNumber:'', inName:'Bruno Henrique' } })` contém `'9 PEDRO'` e `'BRUNO HENRIQUE'`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte.
- [ ] **Step 5: Commit** `feat(tv): GC de substituição no modelo 3`.

### Task 3: Overlay e painel

**Files:** Modify `public/js/overlay.js` (ramo `tv`, junto do `cardShow` e **antes** de `renderModel3`: `visual.subShow`, primeira leitura só anota o `id`; `id` novo → `PlacarModel3.playSubstitution(side, pairs)`), `public/control.html` (linha `#subRow` abaixo de `#cardRow`: `data-sub-side="home|away"`, `#subPairs` com até 5 linhas `select.sub-out` + `select.sub-in` + `×`, botões `#subAddPair` "+ par", `#subShow` "Mostrar", `#subUndo` "Desfazer última"), `public/css/live.css`, `public/js/live.js`; Test `test/server.test.js` (marcação).

Comportamento:
- Listas de `substitutionOptions`; começa com 1 par; "+ par" até 5; "×" remove (mínimo 1).
- Mostrar: monta `pairs` (photo do Banco via `scorerPhoto(game, catalog, side, { catalogPlayerId })`), `next = applySubstitutions(lineup, pairs)`; `null` → toast "Confira os pares: jogador repetido ou vazio." e nada muda; senão um só `queuePatch` com `{ lineups: { [side]: { starters, bench, subbedOff, subLog } }, visual: { subShow: { id: Date.now(), side, pairs: [{ outNumber, outName, inNumber, inName }] } } }` (via `manualPatch('lineups', …)` se o lado estiver em modo automático) e volta a 1 par vazio.
- Desfazer: `undoSubstitutions(lineup)`; `null` → toast "Nada para desfazer (ou a escalação mudou)."; senão grava a escalação (sem GC).

- [ ] **Step 1: Failing test** `painel tem a linha de substituição` — `id="subRow"`, `data-sub-side="away"`, `id="subAddPair"`, `id="subShow"`, `id="subUndo"`.
- [ ] **Step 2–4:** FAIL → implement → PASS + suíte + `npm run check`.
- [ ] **Step 5: Browser check** (servidor isolado 4599): 2 pares da casa → dois GCs em sequência por cima do placar, relógio visível, escalação atualizada (Preparar jogo mostra quem entrou nos titulares); Desfazer → volta; pedido com o placar retirado → sem GC, escalação muda; recarregar o overlay → nada toca.
- [ ] **Step 6: Commit** `feat(tv): substituição no overlay e no painel`.

### Task 4: Conferência e fechamento

- [ ] **Step 1: Browser check** quadro a quadro com o projeto (quem sai sozinho, os dois, quem entra sozinho; nome longo; sem número; sem escudo). Ajustar só constantes; imagens para o usuário; registrar no ledger.
- [ ] **Step 2:** LEIA-ME (item "Substituição" na seção MODELO 3, com o aviso do Flashscore reescrever a escalação) e versão 1.0.33; suíte, `npm run check`, varredura de arquivos do pacote vazia.
- [ ] **Step 3: Commit** `docs(tv): substituição no LEIA-ME e versão 1.0.33`; merge após OK do usuário.
