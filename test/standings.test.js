'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
vm.createContext({ window, Math, Number, String, Object, Array, Map, Set, JSON });
const box = { window, Math, Number, String, Object, Array, Map, Set, JSON };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/standings.js'), 'utf8'), box, { filename: 'standings.js' });
const S = window.PlacarStandings;
const plain = value => JSON.parse(JSON.stringify(value));

const catalogOf = ids => ({ teams: ids.map(id => ({ id, name: id.toUpperCase(), abbr: id.slice(0, 3).toUpperCase(), crest: '' })) });
function competition(rows, format = {}, extra = {}) {
  return { format: { template: 'blank', points: { win: 3, draw: 1 }, tiebreakers: [], zones: [], groups: [], ...format }, standings: { main: rows }, manualOrder: {}, round: { games: [] }, ...extra };
}
const row = (teamId, w, d, l, gf, ga) => ({ teamId, w, d, l, gf, ga });

test('geral: mini e completa usam ranking único e projetam jogos do outro grupo', () => {
  const catalog = catalogOf(['a','b','c','d']);
  const groups = [{id:'general',name:'Grupo A'}, {id:'B',name:'Grupo B'}];
  const c = { ...competition([], {groups}), id:'cup', name:'Copa', standings:{
    general:[row('a',1,0,0,1,0),row('b',0,0,1,0,1)], B:[row('c',0,1,0,0,0),row('d',0,1,0,0,0)] } };
  catalog.competitions = [c];
  const live = {cup:{games:[{groupId:'B',homeId:'d',awayId:'c',homeScore:1,awayScore:0,status:'live'}]}};
  for (const kind of ['mini','full']) {
    const snap = S.tableSnapshot(catalog,{competitionId:'cup',groupId:S.generalGroupId(groups),kind,mode:'all',live:true},null,live);
    assert.deepEqual(plain(snap.pages[0].map(r=>[r.name,r.position,r.p])), [['D',1,4],['A',2,3],['C',3,1],['B',4,0]]);
    assert.match(snap.title,/CLASSIFICAÇÃO GERAL/);
    assert.equal(snap.pages[0][0].delta,2);
  }
});

test('classificação: P, J e SG calculados; ordena por pontos', () => {
  const comp = competition([row('a', 1, 1, 1, 3, 3), row('b', 2, 0, 1, 4, 2)]);
  const table = plain(S.standingsTable(comp, catalogOf(['a', 'b'])));
  assert.deepEqual(table.map(item => [item.teamId, item.position, item.p, item.j, item.sg]), [['b', 1, 6, 3, 2], ['a', 2, 4, 3, 0]]);
  assert.equal(table[0].name, 'B');
  assert.equal(table[0].abbr, 'B');
});

test('classificação: critérios de desempate na ordem escolhida', () => {
  const rows = [row('a', 1, 2, 0, 2, 1), row('b', 1, 2, 0, 5, 3), row('c', 0, 5, 0, 1, 1)];
  const ids = ['a', 'b', 'c'];
  // Todos com 5 pontos. Vitórias: a e b (1) na frente de c (0); saldo: b (2) > a (1).
  assert.deepEqual(plain(S.standingsTable(competition(rows, { tiebreakers: ['wins', 'goalDiff'] }), catalogOf(ids))).map(item => item.teamId), ['b', 'a', 'c']);
  // Só gols marcados: b (5) > a (2) > c (1).
  assert.deepEqual(plain(S.standingsTable(competition(rows, { tiebreakers: ['goalsFor'] }), catalogOf(ids))).map(item => item.teamId), ['b', 'a', 'c']);
  // Menos gols sofridos: a e c (1) > b (3); empate a × c sem mais critérios → nome.
  assert.deepEqual(plain(S.standingsTable(competition(rows, { tiebreakers: ['fewerAgainst'] }), catalogOf(ids))).map(item => item.teamId), ['a', 'c', 'b']);
  const losses = [row('a', 1, 0, 2, 0, 0), row('b', 1, 0, 1, 0, 0)];
  assert.deepEqual(plain(S.standingsTable(competition(losses, { tiebreakers: ['fewerLosses'] }), catalogOf(['a', 'b']))).map(item => item.teamId), ['b', 'a']);
});

test('classificação: empate total usa a ordem manual; sem ela, o nome; marca os empatados', () => {
  const rows = [row('zeta', 1, 0, 0, 1, 0), row('alfa', 1, 0, 0, 1, 0), row('meio', 0, 0, 1, 0, 1)];
  const ids = ['zeta', 'alfa', 'meio'];
  const byName = plain(S.standingsTable(competition(rows, { tiebreakers: ['goalDiff'] }), catalogOf(ids)));
  assert.deepEqual(byName.map(item => item.teamId), ['alfa', 'zeta', 'meio']);
  assert.deepEqual(byName.map(item => item.tied), [true, true, false]);
  const manual = plain(S.standingsTable(competition(rows, { tiebreakers: ['goalDiff'] }, { manualOrder: { main: ['zeta', 'alfa'] } }), catalogOf(ids)));
  assert.deepEqual(manual.map(item => item.teamId), ['zeta', 'alfa', 'meio']);
});

test('classificação: faixa colorida pela posição; time fora do Banco some', () => {
  const comp = competition([row('a', 3, 0, 0, 3, 0), row('b', 2, 0, 1, 2, 1), row('fantasma', 9, 0, 0, 9, 0), row('c', 0, 0, 3, 0, 3)], { zones: [{ name: 'Libertadores', from: 1, to: 1, color: '#17bc4b' }, { name: 'Rebaixamento', from: 3, to: 3, color: '#b6001b' }] });
  const table = plain(S.standingsTable(comp, catalogOf(['a', 'b', 'c'])));
  assert.deepEqual(table.map(item => item.teamId), ['a', 'b', 'c']);
  assert.deepEqual(table.map(item => item.zone && item.zone.name), ['Libertadores', null, 'Rebaixamento']);
});

test('modelos: Brasileirão, Champions e Libertadores como na especificação', () => {
  const br = plain(S.applyTemplate({}, 'brasileirao'));
  assert.equal(br.template, 'brasileirao');
  assert.deepEqual(br.points, { win: 3, draw: 1 });
  assert.deepEqual(br.tiebreakers, ['wins', 'goalDiff', 'goalsFor']);
  assert.deepEqual(br.zones.map(zone => [zone.from, zone.to, zone.color]), [[1, 4, '#17bc4b'], [5, 6, '#1cbd8f'], [7, 12, '#0c70b3'], [17, 20, '#b6001b']]);
  assert.deepEqual(br.groups, []);
  const ucl = plain(S.applyTemplate({}, 'champions'));
  assert.deepEqual(ucl.zones.map(zone => [zone.from, zone.to]), [[1, 8], [9, 24], [25, 36]]);
  const lib = plain(S.applyTemplate({}, 'libertadores'));
  assert.equal(lib.groups.length, 8);
  assert.equal(lib.groups[0].name, 'Grupo A');
  assert.deepEqual(lib.zones.map(zone => [zone.from, zone.to]), [[1, 2], [3, 3]]);
  assert.deepEqual(plain(S.applyTemplate({}, 'blank')).tiebreakers, []);
});

test('recortes: página, primeiros, times escolhidos (36 clubes: página 4 de 10 tem 6)', () => {
  const ids = Array.from({ length: 36 }, (_, index) => `t${String(index + 1).padStart(2, '0')}`);
  const rows = ids.map((id, index) => row(id, 36 - index, 0, 0, 0, 0));
  const table = S.standingsTable(competition(rows), catalogOf(ids));
  assert.equal(S.tableSlice(table, { mode: 'page', page: 4, size: 10 }).length, 6);
  assert.equal(S.tableSlice(table, { mode: 'page', page: 2, size: 20 })[0].position, 21);
  assert.deepEqual(plain(S.tableSlice(table, { mode: 'top', top: 4 })).map(item => item.position), [1, 2, 3, 4]);
  assert.deepEqual(plain(S.tableSlice(table, { mode: 'teams', teamIds: ['t14', 't01'] })).map(item => item.position), [1, 14]);
  assert.deepEqual(plain(S.tableSlice(table, { mode: 'match', teamIds: ['t14', 't01'] })).map(item => item.position), [1, 14]);
});

test('rodada ao vivo: jogo em andamento muda posições e marca a diferença; fechar rodada soma e limpa', () => {
  const rows = [row('a', 1, 0, 0, 1, 0), row('b', 0, 1, 0, 0, 0), row('c', 0, 0, 0, 0, 0)];
  const games = [{ id: 'j1', groupId: 'main', homeId: 'c', awayId: 'a', homeScore: 2, awayScore: 0, status: 'live' }, { id: 'j2', groupId: 'main', homeId: 'b', awayId: 'a', homeScore: 0, awayScore: 0, status: 'pending' }];
  const comp = competition(rows, { tiebreakers: ['goalDiff'] }, { round: { games } });
  const live = plain(S.standingsTable(comp, catalogOf(['a', 'b', 'c']), 'main', comp.round));
  assert.deepEqual(live.map(item => [item.teamId, item.position, item.delta]), [['c', 1, 2], ['a', 2, -1], ['b', 3, -1]]);
  games[0].status = 'finished';
  const closed = plain(S.closeRound(comp, 'main'));
  assert.deepEqual(closed.standings.main.find(item => item.teamId === 'c'), row('c', 1, 0, 0, 2, 0));
  assert.deepEqual(closed.standings.main.find(item => item.teamId === 'a'), row('a', 1, 0, 1, 1, 2));
  assert.deepEqual(closed.round.games.map(game => game.id), ['j2']);
});

test('vaga garantida: a linha usa a cor da faixa escolhida em qualquer posição', () => {
  const comp = competition([row('a', 3, 0, 0, 3, 0), row('b', 0, 0, 3, 0, 3)], { zones: [{ name: 'Libertadores', from: 1, to: 1, color: '#17bc4b' }] });
  comp.standings.main[1].guaranteed = 'Libertadores';
  const table = plain(S.standingsTable(comp, catalogOf(['a', 'b'])));
  assert.deepEqual(table.map(item => [item.teamId, item.zone && item.zone.color, item.guaranteed]), [['a', '#17bc4b', false], ['b', '#17bc4b', true]]);
});

test('retrato da tabela para a tela: competição do jogo, grupo, recortes e páginas', () => {
  const ids = Array.from({ length: 24 }, (_, index) => `t${String(index + 1).padStart(2, '0')}`);
  const catalog = { ...catalogOf(ids), competitions: [
    { id: 'liga', name: 'Brasileirão', ...competition(ids.map((id, index) => row(id, 24 - index, 0, 0, 0, 0)), { zones: [{ name: 'G4', from: 1, to: 4, color: '#17bc4b' }] }) },
    { id: 'copa', name: 'Libertadores', ...competition([], { groups: [{ id: 'g1', name: 'Grupo A' }] }), standings: { g1: [row('t01', 1, 0, 0, 2, 0), row('t02', 0, 0, 1, 0, 2)] } }
  ] };
  const game = { match: { catalogCompetitionId: 'liga' }, teams: { home: { catalogTeamId: 't14' }, away: { catalogTeamId: 't01' } } };
  const page = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page', page: 1 }, game));
  assert.equal(page.title, 'BRASILEIRÃO');
  assert.equal(page.pages.length, 1);
  assert.equal(page.pages[0].length, 10);
  assert.deepEqual(page.pages[0][0], { position: 1, abbr: 'T01', name: 'T01', p: 72, j: 24, w: 24, sg: 0, gf: 0, color: '#17bc4b', guaranteed: false, delta: 0, inGame: true }, 't01 joga: inGame');
  assert.equal(page.pages[0][1].inGame, false);
  assert.equal(page.pages[0][5].color, '');
  assert.equal(plain(S.tableSnapshot(catalog, { kind: 'full', mode: 'page', page: 2 }, game)).pages[0].length, 12, 'completa com mais de 20: páginas iguais (24 = 12 + 12)');
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'all' }, game)).pages.map(list => list.length), [10, 10, 4]);
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'full', mode: 'all' }, game)).pages.map(list => list.length), [12, 12]);
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'top', top: 4 }, game)).pages[0].map(item => item.position), [1, 2, 3, 4]);
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'match' }, game)).pages[0].map(item => item.position), [1, 14]);
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'teams', teamIds: ['t03', 'nada'] }, game)).pages[0].map(item => item.position), [3]);
  const group = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page', competitionId: 'copa', groupId: 'g1' }, game));
  assert.equal(group.title, 'LIBERTADORES · GRUPO A');
  assert.equal(group.pages[0].length, 2);
  assert.equal(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page', competitionId: 'nada' }, game), null);
});

test('todos os grupos: uma página por grupo, cada uma com o seu título (grupo vazio fica de fora)', () => {
  const ids = ['a1', 'a2', 'b1', 'b2', 'c1'];
  const catalog = { ...catalogOf(ids), competitions: [
    { id: 'copa', name: 'Libertadores', ...competition([], { groups: [{ id: 'ga', name: 'Grupo A' }, { id: 'gb', name: 'Grupo B' }, { id: 'gc', name: 'Grupo C' }, { id: 'gd', name: 'Grupo D' }] }),
      standings: { ga: [row('a1', 2, 0, 0, 4, 0), row('a2', 0, 0, 2, 0, 4)], gb: [row('b2', 1, 1, 0, 3, 2), row('b1', 1, 0, 1, 2, 2)], gc: [row('c1', 0, 1, 0, 1, 1)], gd: [] } }
  ] };
  const all = plain(S.tableSnapshot(catalog, { kind: 'full', mode: 'page', competitionId: 'copa', groupId: 'all' }, null));
  assert.equal(all.pages.length, 3);
  assert.deepEqual(all.pageTitles, ['LIBERTADORES · GRUPO A', 'LIBERTADORES · GRUPO B', 'LIBERTADORES · GRUPO C']);
  assert.equal(all.title, 'LIBERTADORES · GRUPO A');
  assert.deepEqual(all.pages.map(list => list.map(item => item.name)), [['A1', 'A2'], ['B2', 'B1'], ['C1']]);
  const mini = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'top', top: 1, competitionId: 'copa', groupId: 'all' }, null));
  assert.deepEqual(mini.pages.map(list => list.length), [1, 1, 1], 'o recorte vale em cada grupo');
});

test('"Ao redor do jogo": janela de 5 com os dois times, ou dois blocos de 3 com tracinho; retrato detalhado', () => {
  const ids = Array.from({ length: 24 }, (_, index) => `t${String(index + 1).padStart(2, '0')}`);
  const catalog = { ...catalogOf(ids), competitions: [
    { id: 'liga', name: 'Brasileirão', ...competition(ids.map((id, index) => row(id, 24 - index, 1, 2, 5, 3)), { zones: [{ name: 'G4', from: 1, to: 4, color: '#17bc4b' }] }) }
  ] };
  catalog.teams[0] = { ...catalog.teams[0], primary: '#c3281e', secondary: '#000000', textColor: '#ffffff', crest: '/t01.png' };
  const rows = S.standingsTable(catalog.competitions[0], catalog);
  const around = (...teamIds) => plain(S.aroundSlice(rows, teamIds)).map(item => item.position);
  assert.deepEqual(around('t14', 't01'), [1, 2, 3, 13, 14, 15]);
  assert.deepEqual(plain(S.aroundSlice(rows, ['t14', 't01'])).map(item => Boolean(item.gap)), [false, false, false, true, false, false]);
  assert.deepEqual(around('t10', 't12'), [9, 10, 11, 12, 13]);
  assert.deepEqual(around('t01', 't03'), [1, 2, 3, 4, 5]);
  assert.deepEqual(around('t23', 't24'), [20, 21, 22, 23, 24]);
  assert.deepEqual(around('nada', 't07'), [5, 6, 7, 8, 9]);
  assert.deepEqual(around(), [1, 2, 3, 4, 5]);
  assert.equal(rows[0].gap, undefined, 'não mexe na tabela de entrada');
  const game = { match: { catalogCompetitionId: 'liga' }, teams: { home: { catalogTeamId: 't14' }, away: { catalogTeamId: 't01' } } };
  assert.deepEqual(plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'around' }, game)).pages[0].map(item => item.position), [1, 2, 3, 13, 14, 15]);
  assert.equal(plain(S.tableSnapshot(catalog, { kind: 'full', mode: 'around' }, game)).pages[0].length, 12, 'completa: ao redor vira a página inteira (24 times = páginas de 12)');
  const detail = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'around' }, game, {}, { detail: true }));
  const first = detail.pages[0][0];
  assert.deepEqual([first.teamId, first.d, first.l, first.crest, first.primary, first.secondary, first.textColor, first.gap], ['t01', 1, 2, '/t01.png', '#c3281e', '#000000', '#ffffff', false]);
  assert.equal(detail.pages[0][3].gap, true);
  assert.deepEqual(detail.zones, [{ name: 'G4', color: '#17bc4b' }]);
  assert.equal(detail.group, '');
  assert.equal(detail.pages[0][1].primary, '#e33b2f', 'time sem cor: a padrão');
  const plainRow = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'around' }, game)).pages[0][0];
  assert.deepEqual(Object.keys(plainRow), ['position', 'abbr', 'name', 'p', 'j', 'w', 'sg', 'gf', 'color', 'guaranteed', 'delta', 'inGame'], 'sem detalhe, como sempre');
});

// Classificação ao vivo.
function liveFixture() {
  const catalog = { ...catalogOf(['a', 'b', 'c', 'd']), competitions: [
    { id: 'liga', name: 'Liga', ...competition([row('a', 1, 0, 0, 1, 0), row('b', 0, 1, 0, 0, 0), row('c', 0, 1, 0, 0, 0), row('d', 0, 0, 1, 0, 1)], { tiebreakers: ['goalDiff'] }) },
    { id: 'copa', name: 'Copa', ...competition([], { groups: [{ id: 'g1', name: 'Grupo A' }] }), standings: { g1: [row('c', 0, 0, 0, 0, 0), row('d', 0, 0, 0, 0, 0)] } }
  ] };
  const game = period => ({ match: { catalogCompetitionId: 'liga', scoreHome: 2, scoreAway: 0, period }, teams: { home: { catalogTeamId: 'd' }, away: { catalogTeamId: 'a' } } });
  return { catalog, game };
}

test('jogo da transmissão entra na rodada pelo placar e pelo período', () => {
  const { catalog, game } = liveFixture();
  const liga = catalog.competitions[0];
  assert.deepEqual(plain(S.broadcastGame(liga, game('SECOND_HALF'))), { id: 'broadcast', groupId: 'main', homeId: 'd', awayId: 'a', homeScore: 2, awayScore: 0, status: 'live', fromBroadcast: true });
  assert.equal(S.broadcastGame(liga, game('PRE_GAME')).status, 'pending');
  assert.equal(S.broadcastGame(liga, game('FINISHED')).status, 'finished');
  assert.equal(S.broadcastGame(liga, { ...game('SECOND_HALF'), teams: { home: {}, away: { catalogTeamId: 'a' } } }), null);
  assert.equal(S.broadcastGame(liga, { ...game('SECOND_HALF'), match: { catalogCompetitionId: 'outra' } }), null);
  const copa = catalog.competitions[1];
  const inGroup = { match: { catalogCompetitionId: 'copa', scoreHome: 0, scoreAway: 0, period: 'FIRST_HALF' }, teams: { home: { catalogTeamId: 'c' }, away: { catalogTeamId: 'd' } } };
  assert.equal(S.broadcastGame(copa, inGroup).groupId, 'g1');
});

test('rodada ao vivo: jogo digitado igual ao da transmissão conta uma vez (vale o da transmissão)', () => {
  const { catalog, game } = liveFixture();
  const typed = [{ id: 'x', groupId: 'main', homeId: 'a', awayId: 'd', homeScore: 5, awayScore: 0, status: 'live' }, { id: 'y', groupId: 'main', homeId: 'b', awayId: 'c', homeScore: 1, awayScore: 0, status: 'finished' }];
  const round = plain(S.liveRound(catalog.competitions[0], typed, game('SECOND_HALF')));
  assert.deepEqual(round.games.map(item => item.id), ['y', 'broadcast']);
});

test('retrato ao vivo: título com AO VIVO, rodada aplicada e diferença de posição', () => {
  const { catalog, game } = liveFixture();
  const liveRounds = { liga: { games: [{ id: 'y', groupId: 'main', homeId: 'b', awayId: 'c', homeScore: 1, awayScore: 0, status: 'finished' }] } };
  const snap = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page', live: true }, game('SECOND_HALF'), liveRounds));
  assert.equal(snap.title, 'LIGA · AO VIVO');
  // Oficial: a(3) b(1) c(1) d(0). Ao vivo: d 2×0 a e b 1×0 c → b 4, d 3 (saldo +1), a 3 (saldo −1), c 1.
  assert.deepEqual(snap.pages[0].map(item => [item.abbr, item.position, item.delta]), [['B', 1, 1], ['D', 2, 2], ['A', 3, -2], ['C', 4, -1]]);
  const off = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page' }, game('SECOND_HALF'), liveRounds));
  assert.equal(off.title, 'LIGA');
  assert.deepEqual(off.pages[0].map(item => item.delta), [0, 0, 0, 0]);
});

test('mudança de posição dos times do jogo', () => {
  assert.equal(S.positionsChanged(null, { a: 1, b: 4 }), false, 'primeira leitura');
  assert.equal(S.positionsChanged({ a: 1, b: 4 }, { a: 1, b: 4 }), false);
  assert.equal(S.positionsChanged({ a: 1, b: 4 }, { a: 1, b: 3 }), true);
});

test('fechar rodada com o jogo da transmissão: depois ele não conta de novo', () => {
  const { catalog, game } = liveFixture();
  const finished = { ...game('FINISHED'), id: 'game_1' };
  const liga = catalog.competitions[0];
  assert.equal(S.liveRound(liga, [], finished).games.length, 1);
  assert.equal(S.liveRound(liga, [], finished, 'game_1').games.length, 0, 'jogo já fechado');
  assert.equal(S.liveRound(liga, [], finished, 'outro').games.length, 1);
  const snap = plain(S.tableSnapshot(catalog, { kind: 'mini', mode: 'page', live: true }, finished, { liga: { games: [], closedGameId: 'game_1' } }));
  assert.deepEqual(snap.pages[0].map(item => item.delta), [0, 0, 0, 0]);
});


test('confronto direto usa mini-tabela após critérios anteriores e marca empates remanescentes', () => {
  const ids = ['a','b','c','d'];
  const rows = ids.map(id => row(id, 1, 0, 0, id === 'd' ? 0 : 6, 0));
  const game = (homeId, awayId, homeScore, awayScore, extra = {}) => ({ homeId, awayId, homeScore, awayScore, status: 'finished', ...extra });
  const c = competition(rows, { tiebreakers: ['goalsFor','headToHead'] }, { matches: [
    game('a','b',1,0), game('b','c',3,0), game('c','a',2,0), game('d','a',0,9),
    game('a','b',10,0,{status:'notPlayed'}), game('a','b',10,0,{groupId:'outro'})
  ] });
  const table = () => plain(S.standingsTable(c, catalogOf(ids))).map(r => [r.teamId, r.tied]);
  assert.deepEqual(table(), [['b',false],['c',false],['a',false],['d',false]]);
  c.matches = [game('a','b',1,0), game('b','c',1,0), game('c','a',1,0)];
  assert.deepEqual(table(), [['a',true],['b',true],['c',true],['d',false]]);
  c.matches = [];
  c.format.tiebreakers.reverse();
  assert.deepEqual(table(), [['a',true],['b',true],['c',true],['d',false]]);
});

test('ajustes, pontos fixos e ordem por grupo valem na tabela calculada, geral e ao vivo', () => {
  const catalog = catalogOf(['a','b','c']);
  const groups = [{id:'g',name:'Grupo A'}];
  const game = {groupId:'g',homeId:'a',awayId:'b',status:'finished',homeScore:2,awayScore:0};
  const c = competition([], {groups, points:{win:5,draw:2}}, {tableMode:'matches', matches:[game], standings:{
    g:[{teamId:'a',pointsAdjust:-7},{teamId:'b',pointsAdjust:50,pointsFixed:0},{teamId:'c',pointsAdjust:4}]
  }, fixedOrder:{g:['a','c','b']}});
  const values = (group,round) => plain(S.standingsTable(c,catalog,group,round)).map(r=>[r.teamId,r.p]);
  assert.deepEqual(values('g'), [['a',-2],['c',4],['b',0]]);
  const live = {games:[{...game,homeId:'b',awayId:'a',status:'live'}]};
  assert.deepEqual(values('general',live), [['c',4],['b',0],['a',-2]]);
  delete c.fixedOrder.g;
  assert.deepEqual(values('g'), [['c',4],['b',0],['a',-2]]);
  c.tableMode = 'manual'; c.round = {games:[game]};
  const closed = S.closeRound(c,'g');
  assert.deepEqual([closed.standings.g[0].pointsAdjust,closed.standings.g[1].pointsFixed],[-7,0]);
});
