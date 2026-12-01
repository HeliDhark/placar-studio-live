'use strict';

// Relatório do painel (2026-11-30): um jogo não apaga o outro, a fonte vai para o jogo certo e o pedido novo vence o que falhou.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
function load() {
  const window = {};
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/patch-queue.js'), 'utf8'), vm.createContext({ window, JSON, Object, Array, Map, Set, Boolean }));
  return window.PlacarPatchQueue;
}
const Q = load();
const game = (id, extra = {}) => ({ id, name: id, match: { scoreHome: 0, clock: { running: false } }, lineups: { home: { starters: [1], subbedOff: [9] } }, feedSources: { stats: 'sofascore', score: 'sofascore' }, stats: {}, ...extra });

test('o pedido leva só o que mudou, com o id do jogo', () => {
  const games = [game('a'), game('b')];
  assert.deepEqual(plain(Q.routeGames({ match: { scoreHome: 1 }, visual: { x: 1 } }, games, 'b')), { visual: { x: 1 }, gamePatches: { b: { match: { scoreHome: 1 } } } });
  assert.deepEqual(plain(Q.routeGames({ feedSources: { stats: 'manual' } }, games, 'b')).gamePatches, { b: { feedSources: { stats: 'manual' } } });
  const items = plain(games);
  items[1].match.scoreHome = 3;
  items[1].lineups.home = { starters: [2] };
  const routed = plain(Q.routeGames({ games: { activeId: 'b', items } }, games, 'a'));
  assert.deepEqual(routed, { games: { activeId: 'b' }, gamePatches: { b: { match: { scoreHome: 3 }, lineups: { home: { starters: [2] } } } }, gameUnset: { b: { 'lineups.home.subbedOff': true } } });
  assert.deepEqual(plain(Q.routeGames({ games: { items: [games[0], game('c')] } }, games, 'a')), { gamesAdd: { c: game('c') }, gamesRemove: { b: true } });
  const untouched = { visual: { statShow: { id: 1 } } };
  assert.equal(Q.routeGames(untouched, games, 'a'), untouched);
});

test('a tela do painel aplica o pedido e repetir não duplica', () => {
  const state = { games: { items: [game('a'), game('b')] } };
  const patch = { gamesAdd: { c: game('c') }, gamePatches: { b: { match: { scoreHome: 2 } } }, gameUnset: { b: { 'lineups.home.subbedOff': true } }, gamesRemove: { a: true } };
  Q.apply(state, patch);
  Q.apply(state, patch);
  assert.deepEqual(state.games.items.map(item => item.id), ['b', 'c']);
  assert.equal(state.games.items[0].match.scoreHome, 2);
  assert.equal('subbedOff' in state.games.items[0].lineups.home, false);
});

test('pedido que falhou volta por baixo do mais novo', () => {
  const merged = plain(Q.combine({ visual: { vinhetaShow: { id: 1, action: 'show' } }, gamePatches: { a: { match: { scoreHome: 1, scoreAway: 1 } } } }, { visual: { vinhetaShow: { id: 2, action: 'hide' } }, gamePatches: { a: { match: { scoreHome: 2 } } } }));
  assert.deepEqual(merged.visual.vinhetaShow, { id: 2, action: 'hide' });
  assert.deepEqual(merged.gamePatches.a.match, { scoreHome: 2, scoreAway: 1 });
  const gone = plain(Q.combine({ gamePatches: { a: { lineups: { home: { subbedOff: [1] } } } } }, { gameUnset: { a: { 'lineups.home.subbedOff': true } } }));
  assert.equal('subbedOff' in gone.gamePatches.a.lineups.home, false);
});

test('servidor: dois painéis em jogos diferentes não se apagam; a fonte muda só no jogo pedido', async () => {
  const port = 63700 + Math.floor(Math.random() * 200);
  const origin = `http://127.0.0.1:${port}`;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-pedidos-'));
  const server = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  try {
    const read = async () => (await fetch(`${origin}/api/state`)).json();
    for (let i = 0; i < 80; i += 1) { try { await read(); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    const send = async (patch, seen, activeId) => (await fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Q.routeGames(patch, seen.games.items, activeId)) })).json();
    const first = await read();
    const [a] = first.games.items;
    const b = { ...plain(a), id: 'jogo_b', name: 'B' };
    const seen = await send({ games: { items: [...first.games.items.filter(item => item.id === a.id), b] } }, first, a.id);
    assert.deepEqual(seen.games.items.map(item => item.id), [a.id, 'jogo_b']);
    // Os dois painéis partiram da mesma leitura.
    await send({ match: { scoreHome: 1 }, stats: { corners: { home: 4, away: 1 } } }, seen, a.id);
    const items = plain(seen.games.items);
    items[1].match.scoreAway = 2;
    let now = await send({ games: { items } }, seen, 'jogo_b');
    const find = id => now.games.items.find(item => item.id === id);
    assert.equal(find(a.id).match.scoreHome, 1, 'o gol do jogo A continua');
    assert.equal(find('jogo_b').match.scoreAway, 2);
    assert.equal(find(a.id).stats.corners.home, 4);
    assert.equal(find(a.id).statsLocks.corners, true);
    assert.ok(!(find('jogo_b').statsLocks || {}).corners);
    now = await send({ feedSources: { stats: 'manual' } }, now, 'jogo_b');
    assert.deepEqual([find(a.id).feedSources.stats, find('jogo_b').feedSources.stats], ['sofascore', 'manual']);
    now = await send({ sofascore: { url: 'https://www.sofascore.com/pt/football/match/x/y#id:123456' } }, now, 'jogo_b');
    assert.equal(find('jogo_b').sofascore.urlUpdatedBy, 'panel');
    assert.equal(find(a.id).sofascore.url, a.sofascore.url);
    now = await send({ games: { items: now.games.items.filter(item => item.id === 'jogo_b') } }, now, 'jogo_b');
    assert.deepEqual(now.games.items.map(item => item.id), ['jogo_b']);
    now = await (await fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gamesRemove: { jogo_b: true }, gamePatches: { nada: { match: { scoreHome: 9 } } }, gameUnset: { jogo_b: { '__proto__.x': true, id: true } } }) })).json();
    assert.deepEqual(now.games.items.map(item => item.id), ['jogo_b'], 'o último jogo não some');
  } finally { server.kill(); }
});

test('selo do Ao vivo e aviso de arte sem saída', () => {
  const window = {};
  const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity });
  for (const file of ['common', 'control-rules']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
  const R = window.PlacarRules;
  const state = (templates, visible = true) => ({ visual: { scoreboardVisible: visible }, visuals: { items: templates.map((template, i) => ({ id: `v${i}`, name: `Cena ${i}`, modules: { scoreboard: { enabled: true, template, gameId: 'a' } } })) } });
  const text = (...args) => R.airStatus(...args).text;
  assert.equal(text(state(['tv']), 'b'), 'SEM CENA');
  assert.equal(text(state(['tv']), 'a'), 'LIGADO · Cena 0');
  assert.equal(text(state(['tv'], false), 'a', ['v0']), 'PLACAR RETIRADO · Cena 0');
  assert.equal(text(state(['tv', 'soma']), 'a', ['v1']), 'NO AR · Cena 1');
  assert.deepEqual(plain(R.airStatus(state(['tv']), 'a', [])).text, 'FORA DO AR NO OBS');
  const ask = key => ({ visual: { [key]: { id: 1, action: 'show' } } });
  // Desde os lotes 2 e 3 (2026-12-01) o Soma tem todas essas artes.
  assert.equal(R.missingOutput(state(['soma']), ask('lowScoreShow')), '');
  assert.equal(R.missingOutput(state(['soma', 'tv']), ask('lowScoreShow')), '');
  assert.match(R.missingOutput(state(['tv']), ask('vinhetaShow')), /SporTV/);
  assert.equal(R.missingOutput(state(['soma']), { visual: { lowScoreShow: { id: 1, action: 'hide' }, varShow: { id: 1, action: 'show' } } }), '');
  assert.equal(R.missingOutput(state(['soma']), { match: {} }), '');
});
