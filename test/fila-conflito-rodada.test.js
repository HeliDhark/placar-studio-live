'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('a fila adota o estado do conflito uma vez e envia as ações seguintes da transmissão', async () => {
  const pendingTimers = new Map();
  let seq = 0;
  const setTimeout = (fn, delay) => { pendingTimers.set(++seq, { fn, delay }); return seq; };
  const clearTimeout = id => pendingTimers.delete(id);
  async function runSave() {
    const entry = [...pendingTimers].find(([, timer]) => timer.delay <= 60);
    assert.ok(entry, 'há uma gravação agendada');
    pendingTimers.delete(entry[0]);
    await entry[1].fn();
  }
  const requested = [];
  const elements = new Map();
  const document = {
    addEventListener() {}, querySelectorAll() { return []; }, createElement() { return {}; },
    querySelector(id) {
      if (!elements.has(id)) elements.set(id, { dataset: {}, replaceChildren() {}, appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } });
      return elements.get(id);
    }
  };
  const fresh = () => ({ revision: 1, games: { activeId: 'g', items: [{ id: 'g', name: 'Jogo' }] },
    catalog: { competitions: [{ id: 'liga', matches: [] }] }, visual: { liveRounds: { liga: { games: [] } } } });
  const server = fresh();
  server.catalog.competitions[0].matches.push({ id: 'outra-aba' });
  const window = { PlacarRules: { missingOutput() {}, onAirScenes: () => [] }, Placar: {
    visualItems: () => [], gameItems: state => state.games.items, resolveGame: state => state.games.items[0],
    api: { patch: async wire => {
      requested.push(wire);
      if (wire.competitionChanges) throw Object.assign(Error('Conflito'), { status: 409, currentState: structuredClone(server) });
      Object.assign(server.visual, wire.visual);
      return structuredClone(server);
    } }
  } };
  const env = vm.createContext({ window, document, Option: class {}, localStorage: { getItem: () => null }, location: new URL('http://localhost/'), setTimeout, clearTimeout });
  for (const name of ['patch-queue','control-core']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/' + name + '.js'), 'utf8'), env);
  const control = window.PlacarControl;
  control.replaceState(fresh());
  control.queuePatch({ catalog: { competitions: [{ id: 'liga', matches: [{ id: 'meu' }] }] },
    visual: { liveRounds: { liga: { games: [], closedGameId: 'meu' } } } });
  control.queuePatch({ visual: { scoreboardVisible: false } });
  await runSave();
  assert.equal(control.getState().catalog.competitions[0].matches[0].id, 'outra-aba');
  assert.equal(control.getState().visual.liveRounds.liga.closedGameId, undefined);
  assert.equal(control.getState().visual.scoreboardVisible, false);
  await runSave();
  assert.equal(requested.length, 2);
  assert.equal(requested[0].competitionChanges[0].id, 'liga');
  assert.equal(requested[1].competitionChanges, undefined);
  assert.equal([...pendingTimers.values()].some(timer => timer.delay !== 2600), false);
});
