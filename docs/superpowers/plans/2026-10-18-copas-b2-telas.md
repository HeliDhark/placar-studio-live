# Copas B2 — chave e confrontos na tela — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Modelo 3 mostra a chave (quartas → final) e a lista de confrontos de uma fase, com entrada confronto por confronto, pedidas pelo cartão "Copa" do Ao vivo.

**Architecture:** `knockout.js` ganha os retratos de tela (puros). Controlador novo `overlay-model3-cup.js` com canvas próprio desenha o projeto `mataMata` do pacote (chave) ou uma cena montada com as peças dele (lista); a entrada é uma "cortina" por confronto (recorte que cresce), no espírito das linhas da tabela (o projeto do pacote é parado). Ligação `model3-cup-link.js` no molde da tabela completa (placar sai e volta, gols guardados).

**Tech Stack:** canvas 2D, `model3-render.js` (drawScene e hooks), `node:test` + `vm` com canvas falso.

**Spec:** `docs/superpowers/specs/2026-10-18-copas-mata-mata-design.md` (seções 3 e 5, entrega B2).

## Global Constraints

- Bloco do time: número branco = gols do time no último jogo (volta; ou ida se a volta não foi jogada; ou jogo único); verde 1 = agregado (só ida e volta, com a volta digitada); verde 2 = pênaltis (só se houver). Sem time: caixas ficam, sem sigla, escudo e números.
- Chave: título = nome da competição em maiúsculas; ao lado, "FINAL" se a final tem algum time, senão "SEMIFINAL" se alguma semi tem time, senão "QUARTAS DE FINAL". Quartas 1–2 e semi 1 à esquerda; quartas 3–4 e semi 2 à direita; final no meio.
- Lista: até 8 confrontos por coluna e 2 colunas (16 por tela); até 8, uma coluna centralizada; mais de 16, páginas que se alternam no tempo pedido. Recorte: todos da fase ou só os marcados.
- Tempos da entrada: fundo 0–500 ms; confrontos começam em 300 ms, um a cada 90 ms, cada cortina dura 450 ms; saída = esmaecer 400 ms (como a tabela completa).
- Placar sai quando a copa entra e volta quando ela sai; gols nesse meio ficam guardados e tocam na volta.
- Pedido: `visual.cupShow = { id, action: 'show'|'hide', competitionId, kind: 'bracket'|'phase', phase, tieIds, seconds, fixed }`; primeira leitura só anota o id.
- Versão desta entrega: **1.0.42** (package.json, todos os `?v=`, LEIA-ME).

## Review Focus

- Copa sem quartas preenchidas (fase de início r16 ainda em andamento): a chave aparece com blocos vazios, sem quebrar (teste em `bracketSnapshot`, Task 1).
- Competição com mata-mata desligado ou fase que não existe: `Mostrar` avisa no painel e nada entra (teste: snapshot `null`, Task 1; painel usa o mesmo snapshot, Task 3).
- Escudo que não carrega: a sigla no lugar (como a apresentação), sem buraco (Task 2, mesmo `crestFallback`).
- Tabela completa, escalação ou apresentação no ar: a copa espera (bloqueada) e vice-versa (teste na ligação, Task 3).
- Overlay recarregado com a copa "Fixa" no ar: volta parada, sem tocar a entrada (teste na ligação, Task 3).

---

### Task 1: Projeto do pacote e retratos de tela

**Files:**
- Modify: `scripts/alight-para-timeline.js` (em `projects`: `mataMata: 'Tabela do mata mata (Quartas + PNG) - Pacote Gráfico Globo 2025.xml'`) e regenerar `public/js/model3-timelines.js` com `./runtime/node.exe scripts/alight-para-timeline.js "C:/Users/Hugo/Downloads/Pacote Gráfico de Futebol da Globo 2025 Completo_ - MFB-20261016T224756Z-1-001/Pacote Gráfico de Futebol da Globo 2025 Completo_ - MFB"`
- Modify: `public/js/knockout.js`
- Test: `test/knockout.test.js`, `test/model3-timeline.test.js`

**Interfaces:**
- Consumes: `resolveKnockout`, `tieResult`, `phaseList` (B1).
- Produces (`window.PlacarKnockout`):
  - `PAGE_SIZE = 16`.
  - `slotView(tie, side, legs, catalog) -> null | { teamId, abbr, crest, primary, score, aggregate, penalties }` (`side` = 'home'|'away'; números como texto, `''` quando não aparecem; `tie` é um ResolvedTie).
  - `bracketSnapshot(competition, catalog) -> null | { kind: 'bracket', title, phaseTitle, ties: { qf: Pair[4], sf: Pair[2], final: Pair[1] } }`, `Pair = { id, home: SlotView|null, away: SlotView|null }`.
  - `phaseSnapshot(competition, catalog, phaseKey, tieIds = []) -> null | { kind: 'phase', title, phaseTitle, pages: Pair[][] }` (ordem da fase; `tieIds` vazio = todos; páginas de `PAGE_SIZE`).

- [ ] **Step 1: Testes que falham** em `test/knockout.test.js`:

```js
const cat = { teams: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => ({ id, abbr: id.toUpperCase() + 'X', name: id, crest: 'data:' + id, primary: '#112233' })) };
const cup = (ties, extra = {}) => ({ name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 2, final: 1 }, ties, ...extra } });
const qfTie = (i, homeId, awayId, extra = {}) => ({ ...K.emptyTie('qf', i), homeId, awayId, ...extra });

test('slotView: número do último jogo, agregado só com a volta, pênaltis só se houver', () => {
  const r = K.resolveKnockout(cup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } }), qfTie(1, 'c', 'd', { leg1: { home: 1, away: 2 }, leg2: { home: 2, away: 1 }, penalties: { home: 4, away: 3 } })] }));
  const [t0, t1] = r.phases[0].ties;
  assert.deepEqual(plain(K.slotView(t0, 'away', 2, cat)), { teamId: 'b', abbr: 'BX', crest: 'data:b', primary: '#112233', score: '2', aggregate: '', penalties: '' });
  assert.deepEqual(plain(K.slotView(t1, 'home', 2, cat)), { teamId: 'c', abbr: 'CX', crest: 'data:c', primary: '#112233', score: '2', aggregate: '3', penalties: '4' });
  assert.equal(K.slotView(r.phases[0].ties[2], 'home', 2, cat), null, 'sem time');
});

test('bracketSnapshot: título, fase mais adiantada, vencedores na semi e copa desligada', () => {
  const qf = [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 0 }, leg2: { home: 0, away: 0 } }), qfTie(1, 'c', 'd'), qfTie(2, 'e', 'f'), qfTie(3, 'g', 'h')];
  const snap = plain(K.bracketSnapshot(cup({ qf }), cat));
  assert.equal(snap.title, 'COPA DO BRASIL');
  assert.equal(snap.phaseTitle, 'SEMIFINAL', 'a semi já tem time');
  assert.equal(snap.ties.sf[0].home.abbr, 'AX');
  assert.equal(snap.ties.sf[0].away, null);
  assert.equal(snap.ties.final[0].home, null);
  assert.equal(plain(K.bracketSnapshot(cup({ qf: [] }), cat)).phaseTitle, 'QUARTAS DE FINAL');
  assert.equal(K.bracketSnapshot({ name: 'X', knockout: { enabled: false } }, cat), null);
  const early = plain(K.bracketSnapshot(cup({}, { startPhase: 'r16' }), cat));
  assert.equal(early.ties.qf.length, 4, 'oitavas em andamento: quartas vazias');
});

test('phaseSnapshot: ordem, recorte por confronto e páginas de 16', () => {
  const snap = plain(K.phaseSnapshot(cup({ qf: [qfTie(0, 'a', 'b'), qfTie(1, 'c', 'd')] }), cat, 'qf', ['qf_2']));
  assert.equal(snap.phaseTitle, 'QUARTAS DE FINAL');
  assert.deepEqual(snap.pages.map(page => page.map(pair => pair.id)), [['qf_2']]);
  const big = plain(K.phaseSnapshot(cup({}, { startPhase: 'r64' }), cat, 'r64'));
  assert.deepEqual(big.pages.map(page => page.length), [16, 16]);
  assert.equal(K.phaseSnapshot(cup({}), cat, 'r16'), null, 'fase fora da copa');
});
```

e em `test/model3-timeline.test.js`: `assert.ok(timelines.mataMata && timelines.mataMata.layers.length === 21)` num teste 'projeto do mata-mata convertido' (use o mesmo carregamento de `model3-timelines.js` que o arquivo já faz; se o arquivo só testa o conversor, carregue `public/js/model3-timelines.js` com `vm` como em `test/model3-table.test.js`).

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/knockout.test.js test/model3-timeline.test.js`
Expected: FAIL (`slotView` não existe; `mataMata` ausente).

- [ ] **Step 3: Implementar** os três retratos em `knockout.js` (usando `resolveKnockout`; `slotView` lê o time no `catalog.teams`; título com `toLocaleUpperCase('pt-BR')`) e regenerar as linhas do tempo.

- [ ] **Step 4: Rodar e ver passar**

Run: `./runtime/node.exe --test test/knockout.test.js test/model3-timeline.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/alight-para-timeline.js public/js/model3-timelines.js public/js/knockout.js test/knockout.test.js test/model3-timeline.test.js
git commit -m "feat(copas): projeto do mata-mata e retratos da chave e da lista"
```

### Task 2: Controlador das telas da copa

**Files:**
- Create: `public/js/overlay-model3-cup.js`
- Create: `test/model3-cup.test.js` (harness igual ao de `test/model3-table.test.js`, carregando também `common.js` para `window.Placar.model3TeamColors`)
- Modify: `package.json` (`node --check public/js/overlay-model3-cup.js`)

**Interfaces:**
- Consumes: snapshots da Task 1; `timelines.mataMata`; `drawScene` e hooks (`text`, `hidden`, `image`, `gradient`, `fitWidth`, `font`, `weight`).
- Produces (`window.PlacarModel3Cup`): `mount(root)`, `start(snapshot, { seconds, fixed, instant }, onDone)`, `stop(animated = true)`, `active()`, `setTimeScale(value)`, `drawAt(snapshot, ms, pageIndex = 0)`, `debug() -> { active, phase, page, kind }`, e para teste `timing(snapshot, pageIndex = 0) -> { inEnd }` e `layoutFor(snapshot, pageIndex = 0) -> { elements: [{ key, start, rects: [{ x0, y0, x1, y1, dir }] }] }`.

Decisões de desenho:
- **Elementos** (cada um entra com sua cortina): `background` (fundo, barra do título, linha verde, títulos e, na chave, os rótulos QUARTAS/SEMIFINAL/FINAL); um por confronto. Na chave a ordem é quartas 1–4, semis 1–2 e final; as linhas da chave (`Grupo 2`, `Grupo 2 Copy` → com a semi 1 e a semi 2; `Grupo 1`, `Grupo 1 Copy` → com a final) entram junto do confronto para onde levam.
- **Cortina**: recorte que cresce em 450 ms (`easeOutCubic`) do lado de fora para o de dentro: retângulo com centro à esquerda de 960 cresce da esquerda para a direita (`dir: 'ltr'`), à direita cresce da direita para a esquerda (`'rtl'`); o fundo é `'ltr'` na tela toda; linhas da chave usam a metade da tela do lado delas. Cada confronto pode ter dois retângulos (um por bloco), recortados juntos.
- **Retângulo do bloco**: retângulo local `SLOT_RECT = { x0: 117, y0: 832, x1: 316, y1: 870 }` (coordenadas da cena do bloco no pacote) levado à tela pela cadeia de grupos com a mesma conta do desenho: para cada grupo, `p' = location + pivot + scale × (p − [W/2, H/2] − pivot)` (W, H da cena do grupo; `location` padrão = centro). Conferir no navegador e ajustar `SLOT_RECT` se a cortina cortar o escudo ou os pênaltis.
- **Chave**: a cena do pacote; cada camada de texto/escudo/bloco dentro de `Jogo N (Quartas)` → `qf[N-1]`, `Jogo N (Semi)` → `sf[N-1]`, `Jogo final` → `final[0]`; `Time Casa` → `home`, `Time Fora` → `away`. Textos: `NOME DA COPA` → `title`; `QUARTAS DE FINAL` → `phaseTitle`; `CAS`/`FOR` → sigla; `0` sem rótulo → `score`; `Placar Agregado` → `aggregate`; `Pênaltis` → `penalties`; texto vazio ou bloco sem time → `hidden`. `Escudo` → escudo (imagem com sigla de reserva, como `overlay-model3-intro.js`). Degradê do bloco (`#ff1d2964`) → `[light, dark]` de `window.Placar.model3TeamColors(primary)`.
- **Lista**: cena montada com as camadas de fundo do pacote (sem rótulos de coluna, linhas e jogos); por confronto, um clone de `Jogo 1 (Quartas)` só com `Time Casa` (mandante) e um clone de `Jogo 3 (Quartas)` só com `Time Casa` (visitante espelhado), com `location` calculada para: blocos lado a lado com 14 px entre eles, escala 1,25, linhas a cada 84 px a partir de y = 262 (centro da primeira linha); 2 colunas com o centro de cada par em x = 520 e x = 1400; 1 coluna centrada em x = 960. O título da direita é o `phaseTitle` da fase.
- **Ciclo**: como a tabela completa — entrar (0 → `inEnd`), parar `seconds` (ou fixa na última página), esmaecer 400 ms, próxima página ou fim (`onDone`). `instant` = última página já parada.

- [ ] **Step 1: Testes que falham** em `test/model3-cup.test.js`:

```js
const slot = (abbr, score, extra = {}) => ({ teamId: abbr.toLowerCase(), abbr, crest: '', primary: '#c8102e', score, aggregate: '', penalties: '', ...extra });
const pair = (id, home, away) => ({ id, home, away });
const bracket = () => ({ kind: 'bracket', title: 'COPA DO BRASIL', phaseTitle: 'SEMIFINAL',
  ties: { qf: [pair('qf_1', slot('FLA', '2', { aggregate: '3' }), slot('GRE', '1', { aggregate: '1' })), pair('qf_2', null, null), pair('qf_3', null, null), pair('qf_4', null, null)],
    sf: [pair('sf_1', slot('FLA', ''), null), pair('sf_2', null, null)], final: [pair('final_1', null, null)] } });

test('chave: título, fase, siglas e números do confronto; blocos vazios sem texto', () => {
  const { cup, texts } = loadCup();
  cup.drawAt(bracket(), cup.timing(bracket()).inEnd);
  ['COPA DO BRASIL', 'SEMIFINAL', 'FLA', 'GRE', '2', '3', '1'].forEach(text => assert.ok(texts.includes(text), text));
  assert.ok(!texts.includes('CAS') && !texts.includes('FOR'), 'sem sigla de exemplo');
  assert.ok(!texts.includes('QUARTAS DE FINAL'));
});

test('chave: ordem de entrada e tempo final', () => {
  const { cup } = loadCup();
  const { elements } = cup.layoutFor(bracket());
  assert.deepEqual(elements.map(item => item.key), ['background', 'qf_1', 'qf_2', 'qf_3', 'qf_4', 'sf_1', 'sf_2', 'final_1']);
  assert.deepEqual(elements.map(item => item.start), [0, 300, 390, 480, 570, 660, 750, 840]);
  assert.equal(cup.timing(bracket()).inEnd, 1290);
  assert.equal(elements[1].rects[0].dir, 'ltr');
  assert.equal(elements[3].rects[0].dir, 'rtl', 'quartas 3 do lado direito');
});

test('lista: uma coluna centrada até 8; duas colunas acima disso', () => {
  const { cup } = loadCup();
  const list = count => ({ kind: 'phase', title: 'COPA', phaseTitle: 'OITAVAS DE FINAL', pages: [Array.from({ length: count }, (_, i) => pair('r16_' + (i + 1), slot('AAA', '1'), slot('BBB', '0')))] });
  const centers = count => cup.layoutFor(list(count)).elements.slice(1).map(item => Math.round((Math.min(...item.rects.map(r => r.x0)) + Math.max(...item.rects.map(r => r.x1))) / 2));
  assert.ok(centers(4).every(x => Math.abs(x - 960) <= 2), String(centers(4)));
  const ten = centers(10);
  assert.ok(ten.slice(0, 8).every(x => Math.abs(x - 520) <= 2) && ten.slice(8).every(x => Math.abs(x - 1400) <= 2), String(ten));
  const { elements } = cup.layoutFor(list(2));
  assert.deepEqual(elements[1].rects.map(r => r.dir), ['ltr', 'rtl'], 'mandante cresce para a direita, visitante para a esquerda');
});

test('ciclo: entra, para, esmaece e chama onDone; Fixa fica parada', async () => {
  const { cup } = loadCup();
  let done = false;
  cup.start(bracket(), { seconds: 4 }, () => { done = true; });
  assert.equal(cup.debug().phase, 'in');
  const started = Date.now();
  while (!done && Date.now() - started < 3000) await wait(5);
  assert.equal(done, true);
  cup.start(bracket(), { seconds: 4, fixed: true }, () => {});
  while (cup.debug().phase !== 'hold' && Date.now() - started < 6000) await wait(5);
  await wait(80);
  assert.equal(cup.debug().phase, 'hold');
  cup.stop(false);
  assert.equal(cup.active(), false);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/model3-cup.test.js`
Expected: FAIL (arquivo do controlador não existe).

- [ ] **Step 3: Implementar `public/js/overlay-model3-cup.js`** com as decisões acima (canvas próprio como `overlay-model3-table.js`; laço `play/tick/wake/fadeOut/finish` no mesmo molde; desenho por elemento: `save`, recorte pela união dos retângulos revelados, `drawScene` só com as camadas do elemento, `restore`).

- [ ] **Step 4: Rodar e ver passar**

Run: `./runtime/node.exe --test test/model3-cup.test.js`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add public/js/overlay-model3-cup.js test/model3-cup.test.js package.json
git commit -m "feat(copas): controlador da chave e da lista de confrontos"
```

### Task 3: Ligação, servidor, cartão Copa e versão 1.0.42

**Files:**
- Create: `public/js/model3-cup-link.js`
- Modify: `public/overlay.html` (div `#model3CupRoot` depois de `#model3TableRoot`, classe `model3-table-root`; scripts `knockout.js`, `overlay-model3-cup.js`, `model3-cup-link.js` depois de `model3-table-link.js`)
- Modify: `public/js/overlay.js` (criar a ligação e montar o canvas junto da tabela ~linha 632; `update` logo depois do da tabela ~linha 670; gol guardado na cadeia ~linha 747; `blocked` cruzado: a copa espera escalação, apresentação e tabela completa; a tabela espera a copa)
- Modify: `server.js` (normalizar `visual.cupShow` junto de `tableShow` ~linha 737)
- Modify: `public/control.html` (cartão "Copa" no Ao vivo depois do cartão Tabelas), `public/js/live.js` (render e Mostrar/Retirar), `public/css/live.css` (só se precisar)
- Modify: `package.json` (1.0.42 e `node --check public/js/model3-cup-link.js`), todos os `?v=` de `control.html` e `overlay.html`, `LEIA-ME.txt` (copa na tela)
- Test: `test/server.test.js`, `test/model3-cup.test.js`

**Interfaces:**
- Consumes: `PlacarModel3Cup` (Task 2), `bracketSnapshot`/`phaseSnapshot` (Task 1).
- Produces: `window.PlacarModel3CupLink.create({ onDone }) -> { update(request, game, template, state), goal(side, before, after) -> boolean, busy() -> boolean }` — `state = { catalog, blocked }`; enquanto roda, `busy()` é verdadeiro.
- IDs do cartão: `cupCompetition`, `cupKind` (Chave / Confrontos da fase), `cupPhase`, `cupTies` (lista de checkboxes "Jogo 1: FLA × GRE"; nenhum marcado = todos), `cupSeconds`, `cupFixed`, `cupShowButton`, `cupHideButton`.

- [ ] **Step 1: Testes que falham**

Em `test/server.test.js`:

```js
test('copas: pedido da tela da copa normalizado e versão 1.0.42', async () => {
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visual: { cupShow: { id: 5, action: 'show', competitionId: 'copa', kind: 'xx', phase: 'r16', tieIds: ['r16_1', 'r16_1', 'r16_2'], seconds: 999, fixed: 1 } } }) });
  assert.deepEqual(saved.visual.cupShow, { id: 5, action: 'show', competitionId: 'copa', kind: 'bracket', phase: 'r16', tieIds: ['r16_1', 'r16_2'], seconds: 120, fixed: true });
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['cupCompetition', 'cupKind', 'cupPhase', 'cupTies', 'cupSeconds', 'cupFixed', 'cupShowButton', 'cupHideButton']) assert.match(html, new RegExp('id="' + id + '"'), id);
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(overlay.includes('js/model3-cup-link.js?v=1.0.42') && overlay.includes('id="model3CupRoot"'));
  assert.ok(!html.includes('?v=1.0.41') && !overlay.includes('?v=1.0.41'));
});
```

Em `test/model3-cup.test.js` (carregando também `public/js/knockout.js` e `public/js/model3-cup-link.js`, com `window.PlacarModel3 = { hide: done => done(), suspend() {}, playGoal() {} , fontHooks }` registrando chamadas):

```js
test('ligação: primeira leitura só anota; Fixa volta parada; bloqueio e gol guardado', () => {
  const { link, calls, catalog, game } = loadCupLink();
  const req = extra => ({ id: 7, action: 'show', competitionId: 'copa', kind: 'bracket', phase: '', tieIds: [], seconds: 8, fixed: false, ...extra });
  link.update(req(), game, 'tv', { catalog });
  assert.deepEqual(calls, [], 'primeira leitura');
  link.update(req({ id: 8 }), game, 'tv', { catalog, blocked: true });
  assert.deepEqual(calls, [], 'bloqueada');
  link.update(req({ id: 9 }), game, 'tv', { catalog });
  assert.deepEqual(calls, ['hide', 'suspend:true', 'start:bracket:false']);
  assert.equal(link.goal('home', 0, 1), true, 'gol guardado com a copa no ar');
  const fresh = loadCupLink();
  fresh.link.update(req({ id: 3, fixed: true }), fresh.game, 'tv', { catalog: fresh.catalog });
  assert.deepEqual(fresh.calls, ['suspend:true', 'start:bracket:true'], 'Fixa volta parada, sem tocar a saída do placar');
});
```

(`loadCupLink` substitui `PlacarModel3Cup.start` por um registrador `start:<kind>:<instant>` e monta um catálogo com uma copa `copa` ligada.)

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/server.test.js test/model3-cup.test.js`
Expected: FAIL nos dois testes novos.

- [ ] **Step 3: Implementar** a ligação (molde de `model3-table-link.js`, sempre com placar fora: `hide` → `suspend(true)` → `start`; no fim `suspend(false)` e gols guardados), o servidor (`kind` 'bracket'|'phase', padrão 'bracket'; `phase` só r64/r32/r16/qf/sf/final/third ou ''; `tieIds` únicos até 32; `seconds` 1–120, padrão 10), o overlay, o cartão (competições com `knockout.enabled`; fase e confrontos só em "Confrontos da fase"; Mostrar valida com o snapshot e avisa "Essa copa não tem o que mostrar." quando `null`), a versão e o LEIA-ME (seção "Copa na tela" dentro de MODELO 3).

- [ ] **Step 4: Rodar tudo**

Run: `./runtime/node.exe --test` e `npm run check`
Expected: todos passam; `check` sem erro.

- [ ] **Step 5: Conferir no navegador** (4599, Modelo 3): Chave e Confrontos (4 e 10 confrontos) pelo cartão; olhar a entrada quadro a quadro (`drawAt` em 0, 400, 700, 1000, `inEnd`), escudos, cores dos blocos, pênaltis e agregado; placar sai e volta; gol durante a copa toca na volta. Ajustar `SLOT_RECT` e espaçamentos se preciso. Imagens para o usuário.

- [ ] **Step 6: Commit**

```bash
git add public/js/model3-cup-link.js public/overlay.html public/js/overlay.js server.js public/control.html public/js/live.js public/css/live.css package.json LEIA-ME.txt test/server.test.js test/model3-cup.test.js
git commit -m "feat(copas): chave e confrontos no Modelo 3 pelo cartão Copa (v1.0.42)"
```
