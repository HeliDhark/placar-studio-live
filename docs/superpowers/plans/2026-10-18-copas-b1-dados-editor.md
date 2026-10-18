# Copas B1 — dados e editor do mata-mata — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A competição do Banco ganha o mata-mata (formato, confrontos, placares, avanço automático) com regras puras testadas e um editor na ficha da competição.

**Architecture:** Regras puras em `public/js/knockout.js` (`window.PlacarKnockout`, carregado no Node via `vm` nos testes). O servidor normaliza `competition.knockout` com constantes próprias (como já faz com a tabela). O editor `public/js/catalog-knockout.js` segue o molde de `catalog-standings.js` (rascunho próprio, `load/value/restore/render/bind`).

**Tech Stack:** Node (runtime embutido `./runtime/node.exe`), `node:test` + `vm`, HTML/JS sem dependências.

**Spec:** `docs/superpowers/specs/2026-10-18-copas-mata-mata-design.md` (seções 1, 2 e entrega B1).

## Global Constraints

- Fases: `r64` "32 avos de final" (32), `r32` "16 avos de final" (16), `r16` "Oitavas de final" (8), `qf` "Quartas de final" (4), `sf` "Semifinal" (2), `final` "Final" (1), `third` "Disputa de 3º lugar" (1, opcional).
- Fase de início: só `r64`, `r32`, `r16` ou `qf`; padrão `r16`.
- Pernas padrão: `{ r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 }`; valores só 1 ou 2.
- `leg2` guarda `{ home: gols do homeId, away: gols do awayId }` (não inverte).
- Chaveamento: confronto `i` → confronto `floor(i/2)` da fase seguinte; mandante se `i` par, visitante se ímpar. Perdedores das semis → `third`.
- Vencedor: soma das pernas; empate → pênaltis; sem pênaltis → sem vencedor. Sem gol fora. `winnerId` manual manda (se for um dos dois times).
- Placar 0–99 inteiro; perna sem os dois números = `null`.
- Versão desta entrega: **1.0.41** (package.json, todos os `?v=` de control.html e overlay.html, LEIA-ME).
- Textos da interface em PT-BR; comentários no código em PT-BR, na densidade dos arquivos vizinhos.

## Review Focus

- Trocar a fase de início depois de digitar: confrontos de fases que saíram somem ao salvar; os das fases que ficaram continuam (teste no servidor, Task 2).
- Time apagado do Banco: o lugar dele no confronto fica vazio, sem quebrar o resto (teste no servidor, Task 2).
- Vencedor manual que deixou de estar no confronto (resultado anterior mudou): é ignorado e volta o automático (teste em `tieResult`, Task 1).
- Ida e volta com só a ida digitada: mostra o agregado parcial e ainda não tem vencedor (teste, Task 1).
- Pênaltis empatados (4 × 4): sem vencedor (teste, Task 1).

---

### Task 1: Regras puras do mata-mata

**Files:**
- Create: `public/js/knockout.js`
- Create: `test/knockout.test.js`
- Modify: `package.json` (incluir `node --check public/js/knockout.js` no `check`, logo depois de `standings.js`)

**Interfaces:**
- Produces (`window.PlacarKnockout`):
  - `PHASES`: array `{ key, name, title, ties }` na ordem r64, r32, r16, qf, sf, final (`title` em maiúsculas para a tela: "32 AVOS DE FINAL", "16 AVOS DE FINAL", "OITAVAS DE FINAL", "QUARTAS DE FINAL", "SEMIFINAL", "FINAL"); `THIRD = { key: 'third', name: 'Disputa de 3º lugar', title: 'DISPUTA DE 3º LUGAR', ties: 1 }`.
  - `START_PHASES = ['r64', 'r32', 'r16', 'qf']`, `DEFAULT_LEGS` (valores do Global Constraints).
  - `defaultKnockout() -> { enabled: false, startPhase: 'r16', legs: {...DEFAULT_LEGS}, thirdPlace: false, ties: {} }`.
  - `phaseList(knockout) -> Phase[]` da fase de início até a final; com `thirdPlace`, `THIRD` entra antes de `final`.
  - `emptyTie(phaseKey, index) -> { id: \`${phaseKey}_${index + 1}\`, homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '' }`.
  - `parseScore(homeText, awayText) -> { home, away } | null` (inteiros 0–99; qualquer um vazio/inválido → `null`).
  - `tieResult(tie, legs, homeId = tie.homeId, awayId = tie.awayId) -> { aggregate: { home, away } | null, complete: boolean, winnerId: string, decidedBy: 'aggregate' | 'penalties' | 'manual' | '' }`.
  - `resolveKnockout(competition) -> { phases: [{ key, name, title, legs, ties: ResolvedTie[] }] }`, `ResolvedTie = { ...tie, homeId, awayId, autoHome: boolean, autoAway: boolean, result }` (times resolvidos; `autoHome` = veio do vencedor/perdedor, não da escolha manual). Fases sem confrontos guardados recebem `emptyTie`s.

- [ ] **Step 1: Escrever os testes que falham** em `test/knockout.test.js` (cabeçalho igual ao de `test/standings.test.js`, carregando `public/js/knockout.js`; `const K = window.PlacarKnockout`):

```js
test('fases: lista da fase de início até a final, com 3º lugar antes da final', () => {
  assert.deepEqual(plain(K.phaseList({ startPhase: 'r16' })).map(p => p.key), ['r16', 'qf', 'sf', 'final']);
  assert.deepEqual(plain(K.phaseList({ startPhase: 'qf', thirdPlace: true })).map(p => p.key), ['qf', 'sf', 'third', 'final']);
  assert.deepEqual(plain(K.phaseList({ startPhase: 'r64' })).map(p => p.ties), [32, 16, 8, 4, 2, 1]);
  assert.deepEqual(plain(K.phaseList({ startPhase: 'xx' })).map(p => p.key), ['r16', 'qf', 'sf', 'final'], 'inválida → oitavas');
});

test('parseScore: só com os dois números', () => {
  assert.deepEqual(plain(K.parseScore('2', '0')), { home: 2, away: 0 });
  assert.equal(K.parseScore('2', ''), null);
  assert.deepEqual(plain(K.parseScore('150', '1')), { home: 99, away: 1 });
});

test('tieResult: jogo único, ida e volta, pênaltis e vencedor manual', () => {
  const tie = (extra) => ({ ...K.emptyTie('qf', 0), homeId: 'a', awayId: 'b', ...extra });
  assert.equal(K.tieResult(tie({ leg1: { home: 2, away: 1 } }), 1).winnerId, 'a');
  const partial = plain(K.tieResult(tie({ leg1: { home: 2, away: 1 } }), 2));
  assert.deepEqual(partial, { aggregate: { home: 2, away: 1 }, complete: false, winnerId: '', decidedBy: '' }, 'só a ida: sem vencedor');
  assert.equal(K.tieResult(tie({ leg1: { home: 1, away: 2 }, leg2: { home: 2, away: 0 } }), 2).winnerId, 'a', 'agregado 3 × 2');
  const draw = tie({ leg1: { home: 1, away: 1 }, leg2: { home: 0, away: 0 } });
  assert.equal(K.tieResult(draw, 2).winnerId, '', 'empate sem pênaltis');
  assert.equal(K.tieResult({ ...draw, penalties: { home: 4, away: 4 } }, 2).winnerId, '', 'pênaltis empatados');
  const pens = K.tieResult({ ...draw, penalties: { home: 3, away: 4 } }, 2);
  assert.equal(pens.winnerId, 'b');
  assert.equal(pens.decidedBy, 'penalties');
  assert.equal(K.tieResult(tie({ winnerId: 'b' }), 2).winnerId, 'b', 'manual sem placar');
  assert.equal(K.tieResult(tie({ winnerId: 'z', leg1: { home: 1, away: 0 } }), 1).winnerId, 'a', 'manual de fora do confronto é ignorado');
  assert.equal(K.tieResult(tie({ leg1: { home: 1, away: 0 }, homeId: '' }), 1).winnerId, '', 'sem os dois times não há vencedor');
});

test('resolveKnockout: vencedores avançam, escolha manual manda, perdedores das semis no 3º lugar', () => {
  const qf = [['a', 'b', { home: 1, away: 0 }], ['c', 'd', { home: 0, away: 2 }], ['e', 'f', null], ['g', 'h', { home: 3, away: 3 }]]
    .map(([homeId, awayId, leg1], i) => ({ ...K.emptyTie('qf', i), homeId, awayId, leg1 }));
  const comp = { knockout: { enabled: true, startPhase: 'qf', thirdPlace: true, legs: { qf: 1, sf: 1, third: 1, final: 1 }, ties: { qf, sf: [{ ...K.emptyTie('sf', 0), leg1: { home: 2, away: 1 } }, { ...K.emptyTie('sf', 1), homeId: 'x' }] } } };
  const r = plain(K.resolveKnockout(comp));
  assert.deepEqual(r.phases.map(p => p.key), ['qf', 'sf', 'third', 'final']);
  assert.deepEqual([r.phases[1].ties[0].homeId, r.phases[1].ties[0].awayId, r.phases[1].ties[0].autoHome], ['a', 'd', true]);
  assert.deepEqual([r.phases[1].ties[1].homeId, r.phases[1].ties[1].awayId, r.phases[1].ties[1].autoHome], ['x', '', false], 'manual manda; sem vencedor fica vazio');
  assert.equal(r.phases[3].ties[0].homeId, 'a', 'vencedor da semi 1 na final');
  assert.equal(r.phases[2].ties[0].homeId, 'd', 'perdedor da semi 1 no 3º lugar');
  assert.equal(r.phases[3].ties.length, 1);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/knockout.test.js`
Expected: FAIL (arquivo `public/js/knockout.js` não existe).

- [ ] **Step 3: Implementar `public/js/knockout.js`** (IIFE `(function () { 'use strict'; ... window.PlacarKnockout = {...}; })();`, como `standings.js`). `resolveKnockout` percorre `phaseList` em ordem; para cada fase depois da inicial (exceto `third`), time automático = vencedor de `tieResult` do confronto `2i`/`2i+1` da fase anterior **já resolvida**; `third` usa o perdedor (o outro time quando há vencedor) das duas semis; `final` vem das semis mesmo com `third` na lista.

- [ ] **Step 4: Rodar e ver passar**

Run: `./runtime/node.exe --test test/knockout.test.js`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add public/js/knockout.js test/knockout.test.js package.json
git commit -m "feat(copas): regras do mata-mata (fases, vencedor, avanço)"
```

### Task 2: Servidor guarda o mata-mata

**Files:**
- Modify: `server.js` (junto de `normalizeStandingsFormat`/`normalizeRound`; competição em ~linha 293; passada de limpeza por times existentes em ~linha 384)
- Test: `test/server.test.js` (novo teste depois de 'tabelas: servidor normaliza formato, classificação e IDs nas plataformas')

**Interfaces:**
- Consumes: os valores do Global Constraints (o servidor tem constantes próprias `KNOCKOUT_PHASES`, não carrega `knockout.js`).
- Produces: `competition.knockout` sempre presente e normalizado: `{ enabled, startPhase, legs, thirdPlace, ties }`. Ligado: `ties[phaseKey]` de tamanho exato para cada fase de `phaseList` e nenhuma outra chave. Desligado: `ties: {}`.

- [ ] **Step 1: Escrever o teste que falha**

```js
test('copas: servidor normaliza o mata-mata da competição', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  const teams = ['a', 'b', 'c'].map(id => ({ id: 'time-' + id, type: 'club', name: 'Time ' + id, abbr: id + id + id, crest: logo }));
  const catalog = { version: 1, teams, competitions: [
    { id: 'velha', name: 'Velha', logo, participantType: 'club' },
    { id: 'copa', name: 'Copa', logo, participantType: 'club', knockout: {
      enabled: true, startPhase: 'qf', thirdPlace: true, legs: { qf: 2, sf: 7, final: 1 },
      ties: {
        r16: [{ homeId: 'time-a' }],
        qf: [{ id: 'x', homeId: 'time-a', awayId: 'fantasma', leg1: { home: 2, away: 150 }, leg2: { home: 1 }, penalties: { home: -1, away: 3 }, winnerId: 'time-a' }],
        sf: 'lixo'
      } } }
  ] };
  const saved = await json('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog }) });
  const [velha, copa] = saved.catalog.competitions;
  assert.deepEqual(velha.knockout, { enabled: false, startPhase: 'r16', legs: { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 }, thirdPlace: false, ties: {} });
  const k = copa.knockout;
  assert.equal(k.startPhase, 'qf');
  assert.equal(k.legs.sf, 2, 'pernas inválidas voltam ao padrão');
  assert.deepEqual(Object.keys(k.ties).sort(), ['final', 'qf', 'sf', 'third'], 'fase fora da lista sai');
  assert.deepEqual(Object.values(k.ties).map(list => list.length).sort(), [1, 1, 2, 4]);
  assert.deepEqual(k.ties.qf[0], { id: 'qf_1', homeId: 'time-a', awayId: '', leg1: { home: 2, away: 99 }, leg2: null, penalties: { home: 0, away: 3 }, winnerId: 'time-a' }, 'time inexistente fica vazio');
  assert.deepEqual(k.ties.sf[1], { id: 'sf_2', homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '' });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/server.test.js`
Expected: FAIL no teste 'copas: servidor normaliza o mata-mata da competição' (`knockout` indefinido).

- [ ] **Step 3: Implementar `normalizeKnockout(source)` em `server.js`** e chamar na montagem da competição (`knockout: normalizeKnockout(item.knockout)`); na passada que já limpa `manualOrder` por times existentes, esvaziar `homeId`/`awayId`/`winnerId` que não existem no catálogo. Placar: inteiros 0–99 (negativo → 0); perna sem um dos números → `null`. `id` sempre recalculado como `${fase}_${i + 1}`.

- [ ] **Step 4: Rodar e ver passar**

Run: `./runtime/node.exe --test test/server.test.js`
Expected: PASS (todos, inclusive os de tabela que já existiam).

- [ ] **Step 5: Commit**

```bash
git add server.js test/server.test.js
git commit -m "feat(copas): servidor guarda o mata-mata da competição"
```

### Task 3: Editor do mata-mata no Banco + versão 1.0.41

**Files:**
- Create: `public/js/catalog-knockout.js`
- Modify: `public/control.html` (seção nova depois de "Classificação (tabela oficial)", antes dos botões da competição; scripts `knockout.js` e `catalog-knockout.js` depois de `catalog-standings.js`; todos os `?v=` para 1.0.41)
- Modify: `public/js/catalog.js` (criar o editor junto de `standingsEditor` ~linha 656; `value()` no salvar ~linha 695; `snapshotForm`/`restoreForm` ~linhas 66–93; `load` ~linha 369; `bind` ~linha 751; excluir `#catalogKnockout` em `formFields` ~linha 62)
- Modify: `public/css/live.css` (estilos mínimos, reaproveitando `.catalog-standings`, `.standings-line`, `.standings-number`)
- Modify: `public/overlay.html` (todos os `?v=` para 1.0.41), `package.json` (versão 1.0.41 e `node --check public/js/catalog-knockout.js` no `check`), `LEIA-ME.txt` (seção "Mata-mata no Banco")
- Test: `test/server.test.js`

**Interfaces:**
- Consumes: `window.PlacarKnockout` (Task 1): `defaultKnockout`, `phaseList`, `emptyTie`, `parseScore`, `resolveKnockout`, `tieResult`; formato salvo pelo servidor (Task 2).
- Produces: `window.PlacarCatalogKnockout.create({ getCatalog, getParticipants }) -> { load(competition), value() -> { knockout }, restore(saved), render(), bind() }`.
- IDs no HTML: `catalogKnockout` (div que envolve a seção), `catalogKnockoutEnabled` (checkbox), `catalogKnockoutStart` (select r64/r32/r16/qf), `catalogKnockoutThird` (checkbox), `catalogKnockoutLegs` (uma linha por fase: "Ida e volta" / "Jogo único"), `catalogKnockoutTabs` (um botão por fase), `catalogKnockoutTies` (confrontos da fase escolhida).

- [ ] **Step 1: Escrever o teste que falha** em `test/server.test.js`:

```js
test('banco: editor do mata-mata na competição e versão 1.0.41', async () => {
  const html = await fetch(`${origin}/control.html`).then(response => response.text());
  for (const id of ['catalogKnockout', 'catalogKnockoutEnabled', 'catalogKnockoutStart', 'catalogKnockoutThird', 'catalogKnockoutLegs', 'catalogKnockoutTabs', 'catalogKnockoutTies']) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.ok(html.includes('js/knockout.js?v=1.0.41'));
  assert.ok(html.includes('js/catalog-knockout.js?v=1.0.41'));
  assert.ok(!/\?v=1\.0\.40/.test(html), 'control.html sem versão antiga');
  const overlay = await fetch(`${origin}/overlay.html`).then(response => response.text());
  assert.ok(!/\?v=1\.0\.40/.test(overlay), 'overlay.html sem versão antiga');
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `./runtime/node.exe --test test/server.test.js`
Expected: FAIL em 'banco: editor do mata-mata na competição e versão 1.0.41'.

- [ ] **Step 3: Implementar o editor e a integração.** Comportamento:
  - Rascunho = `knockout` da competição (ou `defaultKnockout()`); `value()` devolve `{ knockout }` com `ties` só das fases de `phaseList` (confrontos que faltam = `emptyTie`).
  - Desligado (`enabled` falso): só o checkbox aparece; o resto fica escondido.
  - Cada confronto (linha): mandante e visitante (select com os times de `getParticipants()`; na fase de início a primeira opção é "— escolher —", nas outras "Automático (TIM)" mostrando o time resolvido, ou "Automático (a definir)"); ida casa/fora; volta casa/fora só com 2 pernas (rótulo "Volta (mandante em casa: TIM)" lembra a inversão); pênaltis casa/fora; "Quem passa" (Automático / time da casa / time de fora); texto calculado "Agregado 3 × 2 · passa TIM" ou "a definir". Números vazios = perna não jogada (`parseScore`).
  - Qualquer mudança redesenha a partir do rascunho (o resultado de uma fase muda os automáticos das seguintes na hora).
  - `catalog.js`: salvar mescla `knockoutEditor.value()`; o rascunho entra no `snapshotForm`/`restoreForm` como o da tabela; `formFields` ignora o que estiver dentro de `#catalogKnockout`.
  - Versão: `package.json` 1.0.41; trocar todos os `?v=1.0.40` de `control.html` e `overlay.html`; LEIA-ME com a seção "Mata-mata no Banco" (ligar, fase de início, ida e volta, digitar placares, quem passa automático/manual).

- [ ] **Step 4: Rodar tudo**

Run: `./runtime/node.exe --test` e `npm run check`
Expected: todos os testes passam; `check` sem erro.

- [ ] **Step 5: Conferir no navegador** (servidor de teste 4599): criar uma copa a partir das quartas com 3º lugar, ida e volta nas quartas, digitar resultados, ver o vencedor entrar sozinho na semi, escolher um time à mão, salvar, recarregar a página e ver tudo de volta. Tirar imagens para o usuário.

- [ ] **Step 6: Commit**

```bash
git add public/js/catalog-knockout.js public/control.html public/js/catalog.js public/css/live.css public/overlay.html package.json LEIA-ME.txt test/server.test.js
git commit -m "feat(copas): editor do mata-mata no Banco e versão 1.0.41"
```
