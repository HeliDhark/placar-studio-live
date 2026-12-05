'use strict';

// Confronto direto e artilharia do Geométrico: números do recorte, quem é quem, últimas partidas, artilharia com
// empates e o servidor guardando os dados e os pedidos. Servidor de teste em porta aleatória (nunca a 4567).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/geo-h2h.js', 'public/js/geo-scorers.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
const H = window.PlacarGeoH2hRules;
const S = window.PlacarGeoScorersRules;
const plain = value => JSON.parse(JSON.stringify(value));

test('artilharia manual sem competição vinculada nem importação: vale a ordem montada no painel', () => {
  const view = S.scorersView({ match: {} }, {}, { manual: true, rows: [{ name: 'Bia', goals: 2 }, { name: 'Lia', goals: 7 }] });
  assert.deepEqual(plain(view.players.map(p => [p.name, p.goals])), [['BIA', 2], ['LIA', 7]]);
});

const VIT = { id: '1962', name: 'Vitória', code: 'VIT' };
const FLU = { id: '1961', name: 'Fluminense', code: 'FLU' };
const ts = (y, m = 6, d = 1) => Math.floor(new Date(y, m - 1, d, 16).getTime() / 1000);
const games = [
  { ts: ts(2026, 11, 7), home: VIT, away: FLU, hs: 0, as: 3, comp: 'Brasileirão' },
  { ts: ts(2026, 5, 9), home: FLU, away: VIT, hs: 2, as: 2, comp: 'Brasileirão' },
  { ts: ts(2025, 9, 14), home: VIT, away: FLU, hs: 1, as: 0, comp: 'Brasileirão' },
  { ts: ts(2025, 4, 20), home: FLU, away: VIT, hs: 0, as: 0, comp: 'Brasileirão' },
  { ts: ts(2023, 3, 2), home: FLU, away: VIT, hs: 5, as: 0, comp: 'Copa do Brasil' },
  { ts: ts(2019, 11, 30), home: VIT, away: FLU, hs: 4, as: 1, comp: 'Brasileirão' },
  { ts: ts(2018, 8, 1), home: VIT, away: FLU, hs: 2, as: 1, comp: 'Brasileirão' }
];
const game = (h2h = {}) => ({ id: 'g', teams: { home: { name: 'Vitória', abbr: 'VIT', primary: '#d6262c' }, away: { name: 'Fluminense', abbr: 'FLU', primary: '#7a0026' } }, match: { h2h: { games, ...h2h } } });

test('números do histórico todo: vitórias, empates, gols, maior goleada e vitórias em casa', () => {
  const view = plain(H.h2hView(game({ homeId: '1962', awayId: '1961' }), { cut: 'all' }));
  assert.equal(view.label, 'HISTÓRICO · 7 JOGOS');
  assert.equal(view.draws, 2);
  assert.deepEqual(view.rows[0], ['VITÓRIAS', '3', '2']);
  assert.deepEqual(view.rows[1], ['GOLS MARCADOS', '9', '12']);
  assert.deepEqual(view.rows[2], ['MAIOR GOLEADA', '4 × 1 (2019)', '5 × 0 (2023)']);
  assert.deepEqual(view.rows[3], ['VITÓRIAS EM CASA', '3 de 4', '1 de 3']);
  assert.equal(view.games.length, 6);
  assert.deepEqual([view.games[0].a, view.games[0].hs, view.games[0].as, view.games[0].b, view.games[0].winner, view.games[0].homeLoses], ['VIT', 0, 3, 'FLU', 'away', true]);
  assert.equal(view.games[1].winner, '');
  assert.equal(H.shortComp('Campeonato Brasileiro Série A'), 'BRASILEIRÃO');
  assert.equal(H.shortComp('Recopa Sudamericana'), 'RECOPA');
});

test('recortes: últimos 5, últimos 10 e desde um ano; recorte vazio não mostra', () => {
  const g = game({ homeId: '1962', awayId: '1961' });
  assert.equal(plain(H.h2hView(g, { cut: '5' })).label, 'ÚLTIMOS 5 JOGOS');
  assert.deepEqual(plain(H.h2hView(g, { cut: '5' })).rows[0], ['VITÓRIAS', '1', '2']);
  assert.equal(plain(H.h2hView(g, { cut: '10' })).label, 'ÚLTIMOS 7 JOGOS');
  const since = plain(H.h2hView(g, { cut: 'year', year: 2025 }));
  assert.equal(since.label, 'DESDE 2025 · 4 JOGOS');
  assert.equal(H.h2hView(g, { cut: 'year', year: 2030 }), null);
  assert.equal(H.h2hView({ id: 'g', teams: {}, match: {} }, {}), null);
});

test('quem é quem sem os ids do jogo: pelo nome do time', () => {
  const swapped = game();
  swapped.teams = { home: { name: 'Fluminense', abbr: 'FLU' }, away: { name: 'Vitória', abbr: 'VIT' } };
  const view = plain(H.h2hView(swapped, { cut: 'all' }));
  assert.deepEqual(view.rows[0], ['VITÓRIAS', '2', '3'], 'o mandante agora é o Fluminense');
  assert.deepEqual(plain(H.sideIds(swapped)), { home: '1961', away: '1962' });
});

test('artilharia: top 10 / top 5, empatados dividem a posição, time do Banco dá escudo e cor', () => {
  const catalog = {
    teams: [{ id: 'cap', name: 'Athletico', abbr: 'CAP', crest: '/cap.png', primary: '#c3281e' }],
    competitions: [{ id: 'br', name: 'Brasileirão', scorers: [
      { name: 'Pedro', team: 'Flamengo', goals: 20 }, { name: 'Kevin Viveros', team: 'Athletico', teamId: 'cap', goals: 21 },
      { name: 'Hulk', team: 'Atlético-MG', goals: 15 }, { name: 'Gabigol', team: 'Santos', goals: 15 }, { name: 'Vegetti', team: 'Vasco', goals: 13 },
      { name: 'A', goals: 9 }, { name: 'B', goals: 8 }, { name: 'C', goals: 7 }, { name: 'D', goals: 6 }, { name: 'E', goals: 5 }, { name: 'F', goals: 4 }
    ] }]
  };
  const full = plain(S.scorersView({ match: { catalogCompetitionId: 'br' } }, catalog, { kind: 'full' }));
  assert.equal(full.title, 'ARTILHARIA · BRASILEIRÃO');
  assert.equal(full.players.length, 10);
  assert.deepEqual([full.players[0].name, full.players[0].crest, full.players[0].abbr, full.players[0].goals], ['KEVIN VIVEROS', '/cap.png', 'CAP', 21]);
  assert.deepEqual(full.players.slice(2, 4).map(item => item.position), [3, 3]);
  assert.equal(full.players[4].position, 5);
  assert.equal(plain(S.scorersView({ match: {} }, catalog, { kind: 'corner', competitionId: 'br' })).players.length, 5);
  assert.equal(S.scorersView({ match: { catalogCompetitionId: 'x' } }, catalog, {}), null);
});

test('servidor: guarda o confronto, a artilharia da competição e os pedidos; pedido ao alimentador valida o código', async () => {
  const port = 46900 + Math.floor(Math.random() * 800);
  const origin = `http://127.0.0.1:${port}`;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-h2h-test-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  try {
    for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(origin + '/api/state')).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve, 80)); }
    const post = (url, body) => fetch(origin + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const state = () => fetch(origin + '/api/state').then(response => response.json());
    await post('/api/patch', { match: { h2h: { updatedAt: 5, homeId: '1962', awayId: '1961', games: [...games, { ts: 0, home: VIT, away: FLU }] } } });
    let s = await state();
    assert.equal(s.match.h2h.games.length, games.length, 'jogo sem data é descartado');
    assert.equal(s.match.h2h.homeId, '1962');
    const catalog = s.catalog;
    catalog.competitions = [...(catalog.competitions || []), { id: 'br', name: 'Brasileirão', placeId: 'brazil', scorers: [{ name: 'Pedro', team: 'Flamengo', goals: '20' }, { name: '', goals: 3 }] }];
    await post('/api/patch', { catalog });
    s = await state();
    assert.deepEqual(s.catalog.competitions.find(item => item.id === 'br').scorers, [{ name: 'Pedro', team: 'Flamengo', teamId: '', crest: '', photo: '', goals: 20 }]);
    await post('/api/patch', { visual: { h2hShow: { id: 3, action: 'show', cut: '5', seconds: 20 }, scorersShow: { id: 4, action: 'show', kind: 'corner', competitionId: 'br', fixed: true } } });
    s = await state();
    assert.deepEqual(s.visual.h2hShow, { id: 3, action: 'show', cut: '5', year: 0, seconds: 20, fixed: false });
    assert.deepEqual(s.visual.scorersShow, { id: 4, action: 'show', kind: 'corner', competitionId: 'br', seconds: 12, fixed: true });
    // Sem o alimentador ligado o pedido é recusado com 409; código inválido, 400.
    assert.equal((await post('/api/catalog/import', { kind: 'h2h', query: 'a b' })).status, 400);
    assert.equal((await post('/api/catalog/import', { kind: 'h2h', query: 'lOsmO', id: '15238237' })).status, 409);
    assert.equal((await post('/api/catalog/import', { kind: 'scorers', id: '325' })).status, 409);
  } finally {
    child.kill('SIGTERM');
    try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
  }
});
