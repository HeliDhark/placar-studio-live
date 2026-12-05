'use strict';

// Categorias criadas no Banco, variantes de time (mesma identidade, outro elenco) e jogos com menos de 11 em campo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const plain = value => JSON.parse(JSON.stringify(value));
const window = {};
const context = vm.createContext({ window, Math, JSON, Number, String, Object, Array, Set, Map, Date, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity, Intl });
for (const file of ['common', 'control-rules', 'catalog-apply', 'standings', 'round-feed']) vm.runInContext(fs.readFileSync(path.join(root, `public/js/${file}.js`), 'utf8'), context);
const A = window.PlacarCatalogApply;
const bank = () => ({
  places: [{ id: 'br', kind: 'country', name: 'Brasil', parentId: 'world' }], categories: [{ id: 'cat_gols', name: 'Copa do Gols' }, { id: 'cat_9', name: 'Sub-9' }],
  teams: [
    { id: 'fla', name: 'Flamengo', abbr: 'FLA', type: 'club', category: 'principal', placeId: 'br', crest: 'x.png', primary: '#e30613', playerIds: ['p1', 'p2'], defaultStarterIds: ['p1'], coachIds: [], externalIds: { sofascore: '5981' } },
    { id: 'cru', name: 'Cruzeiro', abbr: 'CRU', type: 'club', category: 'principal', placeId: 'br', playerIds: [], defaultStarterIds: [], coachIds: [], externalIds: {} }
  ],
  players: [{ id: 'p1', name: 'Pedro', number: '9', position: 'FW', memberships: [{ teamId: 'fla', number: '9', position: 'FW' }] }, { id: 'p2', name: 'Rossi', number: '1', position: 'GK', memberships: [{ teamId: 'fla' }] }],
  coaches: [], competitions: []
});

test('variante: mesma identidade, elenco vazio ou copiado, sem tirar ninguém do time principal', () => {
  const c = bank();
  const v = A.createVariant(c, 'fla', 'cat_gols');
  assert.deepEqual([v.name, v.crest, v.baseTeamId, v.category, v.playerIds.length, v.externalIds.sofascore], ['Flamengo', 'x.png', 'fla', 'cat_gols', 0, '']);
  assert.equal(A.createVariant(c, 'fla', 'cat_gols'), v, 'não duplica');
  assert.equal(A.createVariant(c, v.id, 'cat_9').baseTeamId, 'fla', 'variante de variante liga na origem');
  assert.equal(A.createVariant(c, 'fla', 'nada'), null);
  assert.equal(A.teamLabel(c, v), 'Flamengo · Copa do Gols');
  assert.equal(A.teamFamily(c, v).length, 3);
  const copy = A.createVariant(c, 'fla', 'sub-20', { roster: true });
  assert.equal(A.rosterForTeam(c, copy).length, 2);
  assert.equal(A.rosterForTeam(c, c.teams[0]).length, 2, 'o principal continua com os dois');
  A.setPlayerLink(c, 'cru', 'p1', true);
  assert.equal(A.rosterForTeam(c, c.teams[0]).length, 1, 'na mesma categoria continua exclusivo');
  assert.equal(A.rosterForTeam(c, copy).length, 2);
  c.teams[0].primary = '#111111';
  assert.equal(A.refreshVariant(c, v.id).primary, '#111111');
  assert.equal(A.refreshVariant(c, 'cru'), null);
});

test('nome repetido: digitado, busca, SofaScore e alimentador ficam com o principal; a variante pelo rótulo', () => {
  const c = bank();
  const v = A.createVariant(c, 'cru', 'cat_gols');
  assert.equal(A.typedTeam(c, 'cruzeiro').id, 'cru');
  assert.equal(A.typedTeam(c, 'Cruzeiro · Copa do Gols').id, v.id);
  assert.equal(A.typedTeam(c, ''), null);
  assert.deepEqual(plain(A.searchTeams(c, 'cruzeiro')).map(team => team.id).sort(), ['cru', v.id].sort());
  assert.equal(A.searchTeams(c, 'gols').length, 1);
  assert.equal(A.findTeamMatch(c, { name: 'Cruzeiro' }).id, 'cru');
  assert.equal(window.PlacarRoundFeed ? window.PlacarRoundFeed.matchFeedTeam(c, { name: 'Cruzeiro' }).teamId : 'cru', 'cru');
});

test('competição da categoria: participantes, grupos e chave passam para as variantes', () => {
  const c = bank();
  const competition = { id: 'x', participantIds: ['fla', 'cru'], format: { groups: [{ id: 'g', teamIds: ['fla'] }] }, knockout: { ties: { sf: [{ homeId: 'fla', awayId: 'cru' }] } } };
  const r = A.useCategoryTeams(c, competition, 'cat_gols');
  assert.deepEqual([r.changed, r.created], [2, 2]);
  const [a, b] = r.competition.participantIds;
  assert.deepEqual(plain(r.competition.format.groups[0].teamIds), [a]);
  assert.deepEqual(plain(r.competition.knockout.ties.sf[0]), { homeId: a, awayId: b });
  assert.equal(A.useCategoryTeams(c, r.competition, 'cat_gols').changed, 0);
});

test('menos de 11 em campo: formação, titulares e linhas da escalação', () => {
  assert.deepEqual([5, 7, 11, 4, 3, 2, 12, 'x'].map(A.playersPerSide), [5, 7, 11, 4, 3, 11, 11, 11]);
  assert.deepEqual([A.sideFormation('4-3-3', 7), A.sideFormation('2-3-1', 7), A.sideFormation('', 5)], ['3-2-1', '2-3-1', '2-2']);
  const c = bank();
  c.players = Array.from({ length: 14 }, (_, i) => ({ id: `j${i}`, name: `Jogador ${i}`, position: i ? 'MF' : 'GK', memberships: [{ teamId: 'fla' }] }));
  c.teams[0].playerIds = c.players.map(player => player.id);
  const game = { match: { playersPerSide: 7 }, teams: { home: {}, away: {} }, lineups: { home: {}, away: {} } };
  A.applyTeamToGame(c, c.teams[0], 'home', game);
  assert.equal(game.lineups.home.starters.filter(player => player.name).length, 7);
  assert.equal(game.lineups.home.formation, '3-2-1');
  const snap = window.Placar.model3LineupSnapshot(game, 'home', {});
  assert.deepEqual(plain(snap.lines.map(line => line.length)), [1, 3, 2, 1]);
  assert.equal(snap.formation, '3-2-1');
  A.applyCompetitionToGame({ id: 'x', name: 'X', logo: '', playersPerSide: 5 }, game);
  assert.equal(game.match.playersPerSide, 5);
});

test('servidor guarda categorias, variantes e jogadores em campo', async () => {
  const port = 63950 + Math.floor(Math.random() * 100);
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: fs.mkdtempSync(path.join(os.tmpdir(), 'placar-cat-')), PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80; i += 1) { try { await fetch(`${origin}/api/state`); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    const c = bank();
    const v = A.createVariant(c, 'fla', 'cat_gols');
    c.teams.push({ ...c.teams[1], id: 'solta', baseTeamId: 'nao_existe', category: 'cat_x' });
    c.competitions = [{ id: 'copa', name: 'Copa do Gols', category: 'cat_gols', participantType: 'club', participantIds: [v.id], playersPerSide: 7 }];
    const state = await (await fetch(`${origin}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catalog: c, match: { playersPerSide: 7 } }) })).json();
    const team = id => state.catalog.teams.find(item => item.id === id);
    assert.deepEqual(state.catalog.categories, c.categories);
    assert.deepEqual([team(v.id).category, team(v.id).baseTeamId], ['cat_gols', 'fla']);
    assert.deepEqual([team('solta').category, team('solta').baseTeamId], ['principal', '']);
    assert.deepEqual([state.catalog.competitions[0].category, state.catalog.competitions[0].playersPerSide, state.match.playersPerSide], ['cat_gols', 7, 7]);
  } finally { server.kill(); }
});

test('escalação: nome digitado liga ao Banco, atualizar mantém a montada, trocar titular com reserva', () => {
  const c = bank();
  c.players[0].photo = 'pedro.png';
  const fla = c.teams[0];
  const slot = { catalogPlayerId: 'x', number: '', name: 'Alguém', position: 'FW', photo: 'outra.png', captain: true, yellowCards: 1 };
  const linked = A.linkLineupPlayer(c, fla, slot, 'pedro');
  assert.deepEqual([linked.catalogPlayerId, linked.name, linked.photo, linked.number, linked.captain], ['p1', 'Pedro', 'pedro.png', '9', true]);
  const loose = A.linkLineupPlayer(c, fla, linked, 'Fulano');
  assert.deepEqual([loose.catalogPlayerId, loose.photo, loose.name], ['', '', 'Fulano'], 'sem a foto do anterior');
  c.players.push({ id: 'p9', name: 'Novo', number: '30', position: 'MF', memberships: [{ teamId: 'fla' }] });
  const lineup = { starters: [{ catalogPlayerId: 'p1', name: 'Pedro', number: '', photo: '', position: 'FW' }, { catalogPlayerId: '', name: 'Convidado', position: 'MF' }], bench: [{ catalogPlayerId: 'p2', name: 'Rossi', position: 'GK' }], subbedOff: [], benchMax: 1, rosterIds: ['p1', 'p2'] };
  const r = A.refreshLineup(c, fla, lineup);
  assert.equal(r.added, 1);
  assert.deepEqual(plain(r.lineup.bench).map(player => player.name), ['Rossi', 'Novo']);
  assert.deepEqual([r.lineup.starters[0].photo, r.lineup.starters[1].name, r.lineup.benchMax], ['pedro.png', 'Convidado', 2]);
  const swapped = A.swapLineup(r.lineup, { list: 'bench', index: 1 }, { list: 'starters', index: 1 });
  assert.deepEqual(plain(swapped.starters).map(player => [player.name, player.position]), [['Pedro', 'FW'], ['Novo', 'MF']]);
  assert.deepEqual(plain(swapped.bench).map(player => player.name), ['Rossi', 'Convidado']);
  const toEmpty = A.swapLineup({ starters: [{ name: '', position: 'DF' }], bench: [{ name: 'A', position: '' }, { name: 'B', position: '' }] }, { list: 'bench', index: 0 }, { list: 'starters', index: 0 });
  assert.deepEqual([toEmpty.starters[0].name, toEmpty.starters[0].position, toEmpty.bench.length], ['A', 'DF', 1]);
  assert.equal(A.swapLineup(lineup, { list: 'bench', index: 9 }, { list: 'starters', index: 0 }), null);
});

test('competição feita à mão: a tabela nasce zerada com os participantes', () => {
  const S = window.PlacarStandings;
  const copa = { id: 'x', participantIds: ['fla', 'cru'], format: { groups: [] }, standings: {} };
  assert.deepEqual(plain(S.emptyTable(copa).standings.main).map(row => [row.teamId, row.w, row.ga]), [['fla', 0, 0], ['cru', 0, 0]]);
  assert.equal(S.emptyTable({ ...copa, standings: { main: [{ teamId: 'fla' }] } }), null);
  assert.equal(S.emptyTable({ ...copa, format: { groups: [{ id: 'a' }] } }), null);
  assert.equal(S.emptyTable({ ...copa, participantIds: [] }), null);
  assert.equal(S.emptyTable(null), null);
});
