'use strict';

// Central de acontecimentos no servidor: o que o painel e o SofaScore mudam vira acontecimento numerado, com o jogo e a
// origem; a primeira leitura do link não vira gol; o painel não escreve a lista; o número continua depois de reiniciar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { migrateState } = require('../server');

const port = 48100 + Math.floor(Math.random() * 700);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-acontecimentos-'));
let child;
const startServer = async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${origin}/api/state`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Servidor de teste não iniciou.');
};
const stopServer = () => new Promise(resolve => { if (!child) return resolve(); child.once('exit', resolve); child.kill(); });
const call = async (pathname, body) => (await fetch(`${origin}${pathname}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const events = state => state.events.items;

test.before(startServer);
test.after(stopServer);

test('gol apertado no painel vira acontecimento do jogo, com número e origem', async () => {
  const state = await call('/api/state');
  assert.deepEqual(state.events, { seq: 0, items: [] }, 'nada ao abrir');
  const items = state.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreHome: 1 } } : game);
  const saved = await call('/api/patch', { games: { ...state.games, items } });
  const last = events(saved).at(-1);
  assert.deepEqual([last.id, last.type, last.gameId, last.origin, last.data], [saved.events.seq, 'goal', 'game_1', 'painel', { side: 'home', from: 0, to: 1 }]);
  assert.ok(last.at > 0);
});

test('pedido de cartão vai para o jogo em edição; o painel não escreve a lista', async () => {
  const before = await call('/api/state');
  const saved = await call('/api/patch', { visual: { cardShow: { id: Date.now(), side: 'away', type: 'red', number: '5', name: 'Gómez' } }, events: { seq: 999, items: [{ id: 999, type: 'goal' }] } });
  const last = events(saved).at(-1);
  assert.deepEqual([last.type, last.gameId, last.data.type, last.data.name], ['card', before.games.activeId, 'red', 'Gómez']);
  assert.equal(saved.events.seq, before.events.seq + 1);
});

test('SofaScore: a primeira leitura do link não vira gol; o gol seguinte (com autor) sim', async () => {
  const url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abc#id:123456';
  const state = await call('/api/state');
  const items = state.games.items.map(game => game.id === 'game_2' ? { ...game, sofascore: { ...game.sofascore, url } } : game);
  await call('/api/patch', { games: { ...state.games, items } });
  const before = (await call('/api/state')).events.seq;
  const goal = (key, name) => ({ side: 'home', key, playerName: name, minute: "10'" });
  await call('/api/sofascore', { url, provider: 'sofascore', homeName: 'Time A', awayName: 'Time B', scoreHome: 2, scoreAway: 0, goals: [goal('g1', 'Ana'), goal('g2', 'Bia')] });
  let after = await call('/api/state');
  assert.deepEqual(events(after).filter(event => event.id > before && event.type === 'goal'), [], 'primeira leitura só acerta o placar');
  await call('/api/sofascore', { url, provider: 'sofascore', homeName: 'Time A', awayName: 'Time B', scoreHome: 3, scoreAway: 0, goals: [goal('g1', 'Ana'), goal('g2', 'Bia'), goal('g3', 'Carla')] });
  after = await call('/api/state');
  const goals = events(after).filter(event => event.id > before && event.type === 'goal');
  assert.deepEqual(goals.map(event => [event.gameId, event.origin, event.data.from, event.data.to, event.data.scorer && event.data.scorer.name]), [['game_2', 'sofascore', 2, 3, 'Carla']]);
});

test('o número continua depois de reiniciar o servidor e reabrir não gera acontecimento', async () => {
  const before = await call('/api/state');
  await stopServer();
  await startServer();
  const after = await call('/api/state');
  assert.equal(after.events.seq, before.events.seq);
  const items = after.games.items.map(game => game.id === 'game_1' ? { ...game, match: { ...game.match, scoreAway: 1 } } : game);
  const saved = await call('/api/patch', { games: { ...after.games, items } });
  assert.equal(events(saved).at(-1).id, before.events.seq + 1);
});

test('a lista guarda os últimos 200 e descarta o que não é acontecimento', () => {
  const value = { events: { seq: 260, items: [...Array.from({ length: 260 }, (_, index) => ({ id: index + 1, type: 'goal' })), { id: 300, type: 'goal' }, 'lixo'] } };
  migrateState(value);
  assert.equal(value.events.items.length, 200);
  assert.deepEqual([value.events.items[0].id, value.events.items.at(-1).id], [61, 260]);
});

test('painel: cartão Acontecimentos no Ao vivo com a lista e os filtros', async () => {
  const html = await (await fetch(`${origin}/control.html`)).text();
  assert.match(html, /class="card live-events-card"/);
  assert.match(html, /id="eventsList"/);
  for (const filter of ['goals', 'cards', 'subs', 'var', 'screens', 'other']) assert.match(html, new RegExp(`data-event-filter="${filter}"`), filter);
});

test('SofaScore: placar sobe antes do nome (gol pendente de 5 s) = um gol; o nome depois vira só o autor', async () => {
  const url = 'https://www.sofascore.com/pt/football/match/time-c-time-d/xyz#id:654321';
  const state = await call('/api/state');
  const items = state.games.items.map(game => game.id === 'game_3' ? { ...game, sofascore: { ...game.sofascore, url } } : game);
  await call('/api/patch', { games: { ...state.games, items } });
  const reading = (scoreHome, goals) => call('/api/sofascore', { url, provider: 'sofascore', homeName: 'Time C', awayName: 'Time D', scoreHome, scoreAway: 0, goals });
  await reading(0, []);
  const before = (await call('/api/state')).events.seq;
  await reading(1, []);
  assert.equal((await call('/api/state')).events.seq, before, 'esperando o nome do autor');
  await new Promise(resolve => setTimeout(resolve, 6000));
  let list = events(await call('/api/state')).filter(event => event.id > before);
  assert.deepEqual(list.map(event => [event.type, event.gameId, event.origin, event.data.to]), [['goal', 'game_3', 'sofascore', 1]]);
  await reading(1, [{ side: 'home', key: 'c1', playerName: 'Duda', minute: "30'" }]);
  list = events(await call('/api/state')).filter(event => event.id > before);
  assert.deepEqual(list.map(event => [event.type, event.data.name || '']), [['goal', ''], ['scorer', 'Duda']]);
});
