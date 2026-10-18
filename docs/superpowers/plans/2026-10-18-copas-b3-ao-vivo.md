# Copas B3 — jogo ao vivo na copa e faixa do confronto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O jogo da transmissão entra sozinho no confronto da copa (telas ao vivo), "Gravar resultado" leva ao Banco, o agregado do placar pega a ida sozinho na volta e a faixa "Confronto do jogo" mostra IDA → VOLTA → AGREGADO → PÊNALTIS.

**Architecture:** Regras puras novas em `knockout.js` (reconhecer o confronto, aplicar o placar ao vivo, linhas da faixa, gravar, base do agregado). O overlay aplica o ao vivo antes de montar as telas; a faixa usa o `statShow` das estatísticas com a chave `tie` e troca a linha a cada 3 s com `updateStat` (sem reabrir). O painel ganha "Confronto do jogo", "Gravar resultado" e o aviso do confronto reconhecido.

**Tech Stack:** JS sem dependências, `node:test` + `vm`.

**Spec:** `docs/superpowers/specs/2026-10-18-copas-mata-mata-design.md` (seção 4, entrega B3).

## Global Constraints

- Reconhecimento: competição do jogo (`match.catalogCompetitionId`) com mata-mata ligado e os dois times do jogo (`teams.*.catalogTeamId`) formando um confronto (qualquer fase, inclusive 3º lugar; procura da última fase para a primeira).
- Perna: mandante do jogo = `homeId` → `leg1` (ida ou jogo único); mandante do jogo = `awayId` → `leg2` com ida e volta, ou `leg1` invertido em jogo único. Placares sempre guardados na orientação do confronto.
- Situação como na classificação ao vivo: `PRE_GAME`/`WARMUP` = não começou (nada entra); `FINISHED` = encerrado; o resto = ao vivo.
- Pênaltis do placar (soma das cobranças convertidas de todas as rodadas) entram só se houve disputa (alguma cobrança marcada) e só na perna que decide (volta, ou o jogo único).
- Ao vivo não grava no Banco; "Gravar resultado" grava a perna reconhecida (placar e pênaltis).
- Agregado: na volta com a ida gravada, o painel liga o agregado com a ida como base (na orientação do jogo) uma vez por confronto (`match.aggregateCupTie` guarda o confronto já aplicado); depois o operador muda à mão.
- Faixa: linhas IDA, VOLTA, AGREGADO, PÊNALTIS (ida e volta) ou PLACAR, PÊNALTIS (jogo único), cada uma só se existir; valores na orientação do placar (casa à esquerda); troca a cada 3 s depois da entrada, em ciclo.
- Versão: **1.0.43**.

## Review Focus

- Jogo da transmissão sem os dois times do Banco ou fora da copa: nada muda nas telas e o painel diz por quê (testes `broadcastTie` nulo, Task 1; aviso no painel, Task 3).
- Mesmo par em duas fases (ex.: grupo e final): vale a fase mais adiantada (teste, Task 1).
- Final em campo neutro com os times invertidos no placar: jogo único entra invertido, sem trocar quem é o mandante do confronto (teste, Task 1).
- Operador desliga o agregado depois do automático: não religa sozinho (teste com `aggregateCupTie`, Task 1 `aggregateBase` + Task 3 painel).
- "Gravar resultado" antes de o jogo começar: avisa e não grava (teste `recordBroadcast` nulo, Task 1).

---

### Task 1: Regras do ao vivo na copa

**Files:**
- Modify: `public/js/knockout.js`
- Test: `test/knockout.test.js`

**Interfaces:**
- Produces (`window.PlacarKnockout`):
  - `broadcastTie(competition, game) -> null | { phaseKey, index, tieId, leg: 'leg1'|'leg2', flipped, score: { home, away }, penalties: { home, away } | null, status: 'pending'|'live'|'finished' }` (`flipped` = mandante do jogo é o `awayId`; `score`/`penalties` na orientação do confronto).
  - `liveKnockout(competition, game) -> competition` (cópia com a perna ao vivo aplicada; sem reconhecimento ou `pending`, devolve a própria competição).
  - `tieStripRows(competition, game) -> null | { title, rows: [{ label, home, away }] }` (valores como texto, orientação do jogo; `title` = "NOME · FASE").
  - `recordBroadcast(competition, game) -> competition | null` (perna gravada; `null` se não reconhece ou `pending`).
  - `aggregateBase(competition, game) -> null | { tieId, home, away }` (só na volta, com a ida gravada; orientação do jogo).

- [ ] **Step 1: Testes que falham** em `test/knockout.test.js`:

```js
const liveGame = (homeId, awayId, scoreHome, scoreAway, period = 'SECOND_HALF', penalties = null) => ({
  id: 'g1', match: { catalogCompetitionId: 'copa', period, scoreHome, scoreAway },
  teams: { home: { catalogTeamId: homeId }, away: { catalogTeamId: awayId } },
  penalties: penalties || { rounds: [{ id: 'round_1', home: [null], away: [null] }] }
});
const liveCup = (ties, legs = { qf: 2, sf: 2, final: 1 }) => ({ id: 'copa', name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs, ties } });

test('broadcastTie: ida, volta invertida, jogo único invertido, pendente e fora da copa', () => {
  const cupData = liveCup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } })] });
  const ida = plain(K.broadcastTie(cupData, liveGame('a', 'b', 3, 0)));
  assert.deepEqual([ida.tieId, ida.leg, ida.flipped, ida.score, ida.status], ['qf_1', 'leg1', false, { home: 3, away: 0 }, 'live']);
  const volta = plain(K.broadcastTie(cupData, liveGame('b', 'a', 2, 1, 'FINISHED')));
  assert.deepEqual([volta.leg, volta.flipped, volta.score, volta.status], ['leg2', true, { home: 1, away: 2 }, 'finished']);
  const single = plain(K.broadcastTie(liveCup({ qf: [qfTie(0, 'a', 'b')] }, { qf: 1, sf: 1, final: 1 }), liveGame('b', 'a', 2, 0)));
  assert.deepEqual([single.leg, single.flipped, single.score], ['leg1', true, { home: 0, away: 2 }]);
  assert.equal(K.broadcastTie(cupData, liveGame('a', 'b', 0, 0, 'PRE_GAME')).status, 'pending');
  assert.equal(K.broadcastTie(cupData, liveGame('a', 'z', 0, 0)), null);
  assert.equal(K.broadcastTie({ ...cupData, id: 'outra' }, liveGame('a', 'b', 0, 0)), null);
});

test('broadcastTie: mesmo par em duas fases vale a mais adiantada; pênaltis só na perna que decide', () => {
  const qf = [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 0 }, leg2: { home: 0, away: 0 } }), qfTie(1, 'c', 'd', { leg1: { home: 0, away: 1 }, leg2: { home: 0, away: 0 } })];
  const shootout = { rounds: [{ id: 'round_1', home: [true, true, false], away: [true, false, false] }] };
  const found = plain(K.broadcastTie(liveCup({ qf, sf: [{ ...K.emptyTie('sf', 0), homeId: 'd', awayId: 'a' }] }), liveGame('a', 'd', 1, 1, 'PENALTIES', shootout)));
  assert.equal(found.phaseKey, 'sf');
  assert.deepEqual(found.penalties, { home: 1, away: 2 }, 'orientação do confronto (d é o mandante)');
  const ida = plain(K.broadcastTie(liveCup({ qf: [qfTie(0, 'a', 'b')] }), liveGame('a', 'b', 1, 1, 'PENALTIES', shootout)));
  assert.equal(ida.penalties, null, 'na ida não há disputa');
});

test('liveKnockout, tieStripRows, recordBroadcast e aggregateBase', () => {
  const cupData = liveCup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } })] });
  const game = liveGame('b', 'a', 2, 0);
  const live = K.liveKnockout(cupData, game);
  assert.deepEqual(plain(live.knockout.ties.qf[0].leg2), { home: 0, away: 2 });
  assert.equal(cupData.knockout.ties.qf[0].leg2, null, 'não mexe no original');
  const strip = plain(K.tieStripRows(cupData, game));
  assert.equal(strip.title, 'COPA DO BRASIL · QUARTAS DE FINAL');
  assert.deepEqual(strip.rows, [{ label: 'IDA', home: '2', away: '1' }, { label: 'VOLTA', home: '2', away: '0' }, { label: 'AGREGADO', home: '4', away: '1' }], 'casa do placar (b) à esquerda');
  assert.deepEqual(plain(K.aggregateBase(cupData, game)), { tieId: 'qf_1', home: 2, away: 1 });
  assert.equal(K.aggregateBase(cupData, liveGame('a', 'b', 0, 0)), null, 'na ida não há base');
  assert.deepEqual(plain(K.recordBroadcast(cupData, game).knockout.ties.qf[0].leg2), { home: 0, away: 2 });
  assert.equal(K.recordBroadcast(cupData, liveGame('b', 'a', 0, 0, 'WARMUP')), null);
  const single = plain(K.tieStripRows(liveCup({ qf: [qfTie(0, 'a', 'b')] }, { qf: 1, sf: 1, final: 1 }), liveGame('a', 'b', 1, 0)));
  assert.deepEqual(single.rows, [{ label: 'PLACAR', home: '1', away: '0' }]);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `./runtime/node.exe --test test/knockout.test.js` → FAIL (funções não existem).
- [ ] **Step 3: Implementar** as cinco funções (cópia com `JSON.parse(JSON.stringify(...))`; a perna ao vivo é gravada em `knockout.ties[phaseKey][index]`, criando os confrontos que faltarem com `emptyTie`).
- [ ] **Step 4: Rodar e ver passar** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(copas): regras do jogo ao vivo na copa"` (com `public/js/knockout.js test/knockout.test.js`).

### Task 2: Telas ao vivo e faixa do confronto no overlay

**Files:**
- Modify: `public/js/model3-cup-link.js` (`snapshotFor` aplica `liveKnockout(competition, game)`), `public/js/common.js` (`model3StatSnapshot(game, statShow, catalog, rowIndex = 0)` com a chave `tie`), `public/js/overlay.js` (passa o catálogo; troca da linha a cada 3 s)
- Test: `test/model3-cup.test.js`, `test/model3-snapshot.test.js`

**Interfaces:**
- Consumes: `liveKnockout`, `tieStripRows` (Task 1).
- Produces: `model3StatSnapshot(game, { key: 'tie' }, catalog, rowIndex) -> null | { key: 'tie', label, home, away, percent: false, rows: number }` (linha `rowIndex % rows`; `null` sem confronto reconhecido). No overlay: com `statShow.key === 'tie'` ativo, a linha = `floor((agora − início − 1716) / 3000)` (mínimo 0) a partir do momento em que o pedido novo foi lido; um intervalo de 500 ms chama `model3.updateStat` só quando a linha muda.

- [ ] **Step 1: Testes que falham**

Em `test/model3-snapshot.test.js` (o arquivo carrega só `common.js`; carregar também `public/js/knockout.js` no mesmo `window` antes do teste):

```js
test('faixa do confronto do jogo: linha escolhida, ciclo e sem confronto', () => {
  const catalog = { teams: [{ id: 'a', abbr: 'AAA' }, { id: 'b', abbr: 'BBB' }], competitions: [{ id: 'copa', name: 'Copa', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 2, final: 1 }, ties: { qf: [{ id: 'qf_1', homeId: 'a', awayId: 'b', leg1: { home: 1, away: 2 }, leg2: null, penalties: null, winnerId: '' }] } } }] };
  const game = { match: { catalogCompetitionId: 'copa', period: 'FIRST_HALF', scoreHome: 2, scoreAway: 0 }, teams: { home: { catalogTeamId: 'b' }, away: { catalogTeamId: 'a' } }, penalties: { rounds: [] } };
  const { model3StatSnapshot } = window.Placar;
  assert.deepEqual(plain(model3StatSnapshot(game, { key: 'tie' }, catalog, 0)), { key: 'tie', label: 'IDA', home: '2', away: '1', percent: false, rows: 3 });
  assert.equal(model3StatSnapshot(game, { key: 'tie' }, catalog, 4).label, 'VOLTA', 'ciclo');
  assert.equal(model3StatSnapshot({ ...game, match: { ...game.match, catalogCompetitionId: '' } }, { key: 'tie' }, catalog, 0), null);
});
```

Em `test/model3-cup.test.js`, um teste 'ligação: placar ao vivo entra no confronto' com `loadCupLink`, catálogo com `qf_1` (a × b, `startPhase: 'qf'`) e jogo `{ id: 'g1', match: { catalogCompetitionId: 'copa', period: 'FIRST_HALF', scoreHome: 2, scoreAway: 1 }, teams: { home: { catalogTeamId: 'a' }, away: { catalogTeamId: 'b' } }, penalties: { rounds: [] } }`; trocar o registrador de `start` para guardar o snapshot e conferir `snapshot.ties.qf[0].home.score === '2'` depois de um pedido novo de chave.

- [ ] **Step 2: Rodar e ver falhar** — `./runtime/node.exe --test test/model3-snapshot.test.js test/model3-cup.test.js` → FAIL nos dois testes novos.
- [ ] **Step 3: Implementar** (`common.js`: com `key === 'tie'`, usar `window.PlacarKnockout.tieStripRows` com a competição do jogo; `overlay.js`: `model3StatSnapshot(game, statShow, state.catalog, tieRow)` e o intervalo da troca; `model3-cup-link.js`: `snapshotFor(request, catalog, game)`).
- [ ] **Step 4: Rodar e ver passar** — mesmo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(copas): telas da copa ao vivo e faixa do confronto do jogo"`.

### Task 3: Servidor, painel (Confronto do jogo, Gravar resultado, agregado) e versão 1.0.43

**Files:**
- Modify: `server.js` (`statShow.key` aceita `tie`; `match.aggregateCupTie` padrão `''` junto de `aggregateEnabled` ~linha 74 e zerado junto das bases ~linha 1416)
- Modify: `public/control.html` (no cartão Copa: opção `tie` "Confronto do jogo" em `#cupKind`; `#cupBroadcastInfo` (texto) e `#cupRecordButton` "Gravar resultado"), `public/js/live.js` (Mostrar com `tie` manda `statShow { key: 'tie', id, seconds, fixed, active: true }`; aviso do confronto reconhecido: "Jogo da transmissão: VOLTA · QUARTAS DE FINAL · BBB × AAA (ida 1 × 2)" ou o motivo de não reconhecer — sem competição com mata-mata / times não vêm do Banco / os times não formam um confronto; Gravar resultado com `recordBroadcast` → patch do catálogo e aviso; agregado automático com `aggregateBase` quando `match.aggregateCupTie !== tieId`)
- Modify: `package.json` (1.0.43), `?v=` de `control.html` e `overlay.html`, `LEIA-ME.txt` (copa ao vivo, Gravar resultado, agregado automático, Confronto do jogo)
- Test: `test/server.test.js`

- [ ] **Step 1: Teste que falha** em `test/server.test.js`:

```js
test('copas: faixa do confronto, agregado da copa e versão 1.0.43', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { statShow: { key: 'tie', id: 9, active: true } }, match: { aggregateCupTie: 'qf_1' } }) });
  assert.equal(saved.visual.statShow.key, 'tie');
  assert.equal(saved.match.aggregateCupTie, 'qf_1');
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['cupBroadcastInfo', 'cupRecordButton']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('<option value="tie">Confronto do jogo</option>'));
  assert.ok(!html.includes('?v=1.0.42'));
});
```

- [ ] **Step 2: Rodar e ver falhar** — `./runtime/node.exe --test test/server.test.js` → FAIL no teste novo.
- [ ] **Step 3: Implementar** servidor, painel, versão e LEIA-ME.
- [ ] **Step 4: Rodar tudo** — `./runtime/node.exe --test` e `npm run check` → tudo passa.
- [ ] **Step 5: Conferir no navegador** (4599): jogo ligado à copa com times do Banco; placar ao vivo aparece na chave e nos confrontos; volta liga o agregado com a ida; faixa troca IDA → VOLTA → AGREGADO; Gravar resultado grava no Banco. Imagens para o usuário.
- [ ] **Step 6: Commit** — `git commit -m "feat(copas): confronto do jogo, gravar resultado e agregado da copa (v1.0.43)"`.
