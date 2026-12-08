'use strict';

// Mesa ao vivo: transições, fader, fila de artes, artes no ar e replays (regras e servidor).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
function load(file, name) {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), vm.createContext({ window, Math, JSON, Number, String, Object, Array, Map, Set, Boolean }));
  return window[name];
}
const R = load('mesa', 'PlacarMesaRules');

test('transições pelo tipo (nome muda com o idioma) e pelo nome; fader e medidor do OBS', () => {
  const list = [{ transitionName: 'Corte', transitionKind: 'cut_transition' }, { transitionName: 'SporTV ida', transitionKind: 'obs_stinger_transition' }];
  assert.deepEqual(['cut', 'fade', 'cyan', 'purple', 'x'].map(take => R.transitionFor(take, list)), ['Corte', '', 'SporTV ida', '', '']);
  assert.deepEqual([0, 50, 100, 130].map(R.faderToMul), [0, 0.125, 1, 1]);
  assert.deepEqual([0, 0.125, 1].map(R.mulToFader), [0, 50, 100]);
  assert.deepEqual([0, 1, 0.001].map(R.meterLevel), [0, 100, 0]);
  assert.equal(R.duration(4360000), '01:12:40');
});

test('fila e retirada: arte guardada entra com id novo; cada uma se retira pelo pedido dela', () => {
  assert.deepEqual(plain(R.freshPatch({ visual: { interviewShow: { id: 1, action: 'show', name: 'A' } } }, 9)), { visual: { interviewShow: { id: 9, action: 'show', name: 'A' } } });
  assert.deepEqual(plain(R.hidePatch('tableShow', 5)), { visual: { tableShow: { id: 5, action: 'hide' } } });
  assert.deepEqual(plain(R.hidePatch('statShow', 5)), { visual: { statShow: { id: 5, active: false } } });
  assert.deepEqual(plain(R.hidePatch('scoreboard', 5)), { visual: { scoreboardVisible: false } });
  assert.equal(R.hidePatch('', 5), null);
  const merged = plain(R.mergeOnAir([{ hidden: true, items: [{ label: 'Tabela', key: 'tableShow' }] }, { items: [{ label: 'Nome', key: 'nameShow' }, { label: 'Placar', key: 'scoreboard' }] }, { items: [{ label: 'Placar', key: 'scoreboard' }] }]));
  assert.deepEqual(merged.map(item => item.label), ['Placar', 'Nome']);
});

test('replay: só lances do jogo, o mais novo em cima; gol e vermelho salvam sozinhos', () => {
  const events = [{ id: 1, gameId: 'a', type: 'goal' }, { id: 2, gameId: 'b', type: 'goal' }, { id: 3, gameId: 'a', type: 'screen' }, { id: 4, gameId: 'a', type: 'card', data: { type: 'yellow' } }];
  assert.deepEqual(plain(R.replayEvents(events, 'a')).map(event => event.id), [4, 1]);
  assert.deepEqual([events[0], events[3], { type: 'card', data: { type: 'red' } }].map(R.wantsReplay), [true, false, true]);
});

test('tela do placar conta o que desenha', () => {
  const O = load('overlay-report', 'PlacarOverlayReport');
  const items = plain(O.onAir({
    PlacarSportv: { debug: () => ({ shown: true }) }, PlacarSportvTexts: { debug: () => ({ kind: 'name', source: 'interview' }) }, PlacarSportvScreens: { debug: () => ({ kind: null, source: 'stats' }) },
    PlacarSportvGcs: { debug: () => ({ showing: 'stat' }) }, PlacarSportvVinheta: { busy: () => true }, PlacarTvRound: { busy: () => { throw new Error('x'); } }, PlacarModel3Intro: { debug: () => ({ active: true }) }
  }));
  assert.deepEqual(items, [{ label: 'Placar', key: 'scoreboard' }, { label: 'Entrevista', key: 'interviewShow' }, { label: 'Estatística', key: 'statShow' }, { label: 'Vinheta', key: 'vinhetaShow' }, { label: 'Apresentação', key: 'introShow' }]);
});

test('servidor guarda a fila e os replays limpos e junta as telas', async () => {
  const port = 63550 + Math.floor(Math.random() * 100);
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: fs.mkdtempSync(path.join(os.tmpdir(), 'placar-mesa-')), PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  const post = async (url, body) => (await fetch(`${origin}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i += 1) { try { await fetch(`${origin}/api/state`); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    const state = await post('/api/patch', { mesa: { queue: [{ id: 'a1', label: 'Entrevista', ready: true, patch: { visual: { interviewShow: { id: 1, action: 'show' }, scoreboardVisible: false }, match: { scoreHome: 9 } } }, { id: 'a2', label: 'Vazia', patch: {} }], replays: [{ eventId: 3, path: 'D:/r.mkv', at: 5 }, { path: '' }] } });
    assert.deepEqual(state.mesa, { queue: [{ id: 'a1', label: 'Entrevista', ready: true, patch: { visual: { interviewShow: { id: 1, action: 'show' } } } }], replays: [{ eventId: 3, path: 'D:/r.mkv', at: 5 }] });
    await post('/api/overlay/on', { client: 'c1', visual: 'visual_1', items: [{ label: 'Placar', key: 'scoreboard' }] });
    await post('/api/overlay/on', { client: 'c2', hidden: true, items: [] });
    const { clients } = await (await fetch(`${origin}/api/overlay/on`)).json();
    assert.deepEqual(clients.map(entry => [entry.hidden, entry.items.length]), [[false, 1], [true, 0]]);
  } finally { server.kill(); }
});

test('Mesa em 3 abas: direção compacta, controles do Ao vivo embaixo e sem cópia', () => {
  assert.deepEqual([R.directorOpen(undefined, false), R.directorOpen(undefined, true), R.directorOpen(true, true), R.directorOpen(false, false)], [true, false, true, false]);
  assert.deepEqual(['direction', 'board', 'arts', 'x', undefined].map(R.cleanTab), ['direction', 'board', 'arts', 'direction', 'direction']);
  const html = fs.readFileSync(path.join(root, 'public/control.html'), 'utf8');
  ['mesaDirector', 'mesaTake', 'mesaScenes', 'mesaTabs', 'dirTakeNow', 'liveTabbar'].forEach(id => assert.equal(html.split(`id="${id}"`).length, 2, id));
  assert.equal(html.split('data-mesa-vinheta=').length, 6, 'Melhores Momentos, Intervalo, Institucional uma cor, duas cores e Premiere');
  assert.ok(html.indexOf('id="mesaPage"') < html.indexOf('data-page="live"'));
  assert.doesNotMatch(html.slice(html.indexOf('data-page="live"'), html.indexOf('data-page="prepare"')), /director-box|data-mesa-take/);
});
