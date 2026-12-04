'use strict';

// Competição didática: campos novos do Formato, terceiros e datas de cada jogo da chave.
// Uma competição antiga (sem os campos) sai igual.
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCatalog } = require('../server.js');

const teams = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase(), type: 'club' }));
const base = extra => normalizeCatalog({ teams, competitions: [{ id: 'copa', name: 'Copa', participantIds: ['a', 'b', 'c', 'd'], ...extra }] }).competitions[0];

test('competição antiga sai sem os campos novos', () => {
  const comp = base({ format: { groups: [{ id: 'A', name: 'Grupo A' }] }, knockout: { enabled: true, startPhase: 'sf', ties: { sf: [{ homeId: 'a', awayId: 'b', startAt: 1800000000, nextLeg: 1 }] } } });
  assert.equal(comp.format.plan, undefined);
  assert.equal(comp.knockout.thirdPlaceMode, undefined);
  const tie = comp.knockout.ties.sf[0];
  assert.equal(tie.startAt, 1800000000);
  assert.equal(tie.nextLeg, 1);
  assert.equal(tie.leg1At, undefined);
});

test('formato didático é guardado com limites', () => {
  const comp = base({ format: { plan: { kind: 'groups', teamsPerGroup: 4, direct: 2, thirds: 8, thirdsMode: 'playoff', groupLegs: 2 } } });
  assert.deepEqual(comp.format.plan, { kind: 'groups', teamsPerGroup: 4, direct: 2, thirds: 8, thirdsMode: 'playoff', groupLegs: 2 });
  const odd = base({ format: { plan: { kind: 'x', teamsPerGroup: 99, thirds: -3, thirdsMode: 'y' } } });
  assert.deepEqual(odd.format.plan, { kind: 'groups', teamsPerGroup: 40, direct: 2, thirds: 0, thirdsMode: 'direct', groupLegs: 1 });
});

test('vagas de terceiros: até o 32º melhor e "3º de A, B ou C"', () => {
  const comp = base({ format: { groups: [{ id: 'A' }, { id: 'B' }] }, knockout: { seeding: 'groups', slots: { r16: [
    { home: { group: 'A', position: 1 }, away: { thirdRank: 8 } },
    { home: { group: 'B', position: 1 }, away: { thirdFrom: ['A', 'B', 'A', ''] } },
    { home: { thirdRank: 40 }, away: { thirdFrom: [] } }
  ] } } });
  const slots = comp.knockout.slots.r16;
  assert.deepEqual(slots[0].away, { thirdRank: 8 });
  assert.deepEqual(slots[1].away, { thirdFrom: ['a', 'b'] });
  assert.equal(slots[2].home, null);
  assert.equal(slots[2].away, null);
});

test('dois terceiros sem jogo é guardado; jogo do 3º continua no thirdPlace', () => {
  assert.equal(base({ knockout: { thirdPlaceMode: 'shared' } }).knockout.thirdPlaceMode, 'shared');
  const match = base({ knockout: { thirdPlace: true, thirdPlaceMode: 'shared' } }).knockout;
  assert.equal(match.thirdPlace, true);
  assert.equal(match.thirdPlaceMode, undefined);
});

test('data e local de ida e volta; startAt segue o próximo jogo sem placar', () => {
  const tie = extra => base({ knockout: { enabled: true, startPhase: 'sf', legs: { sf: 2 }, ties: { sf: [{ homeId: 'a', awayId: 'b', ...extra }] } } }).knockout.ties.sf[0];
  const before = tie({ leg1At: 1800000000, leg2At: 1800600000, leg1Venue: 'Maracanã', leg2Venue: 'Morumbi' });
  assert.equal(before.leg1Venue, 'Maracanã');
  assert.equal(before.startAt, 1800000000);
  assert.equal(before.nextLeg, 1);
  const after = tie({ leg1At: 1800000000, leg2At: 1800600000, leg1: { home: 2, away: 0 } });
  assert.equal(after.startAt, 1800600000);
  assert.equal(after.nextLeg, 2);
  const done = tie({ leg1At: 1800000000, leg2At: 1800600000, leg1: { home: 2, away: 0 }, leg2: { home: 1, away: 1 } });
  assert.equal(done.startAt, 0);
  assert.equal(done.nextLeg, 0);
  const single = base({ knockout: { enabled: true, startPhase: 'sf', legs: { sf: 1 }, ties: { sf: [{ homeId: 'a', awayId: 'b', leg1At: 1800000000, leg2At: 1800600000 }] } } }).knockout.ties.sf[0];
  assert.equal(single.leg2At, undefined);
});

// Regras puras (painel e telas): selos do grupo, vagas pelo Formato, terceiros e "Como está agora".
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const window = {};
const box = { window, Math, Number, String, Object, Array, Map, Set, JSON, Infinity };
vm.createContext(box);
for (const file of ['standings.js', 'knockout.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js', file), 'utf8'), box, { filename: file });
const S = window.PlacarStandings, K = window.PlacarKnockout;
const plain = value => JSON.parse(JSON.stringify(value));

// Grupo de 4 por jogos, turno único: rodadas 1 e 2 jogadas, falta a 3ª.
function groupComp(extra = {}) {
  const ids = ['a', 'b', 'c', 'd'];
  const game = (round, homeId, awayId, h, a) => ({ id: homeId + awayId, round, groupId: 'g', homeId, awayId, status: h === null ? 'pending' : 'finished', homeScore: h, awayScore: a });
  return {
    tableMode: 'matches', format: { points: { win: 3, draw: 1 }, tiebreakers: ['goalDiff'], groups: [{ id: 'g', name: 'Grupo A' }], plan: { direct: 2, thirds: 0 } },
    standings: { g: ids.map(teamId => ({ teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 })) },
    matches: [game(1, 'a', 'b', 2, 0), game(1, 'c', 'd', 1, 0), game(2, 'a', 'c', 1, 0), game(2, 'b', 'd', 0, 0), game(3, 'a', 'd', null), game(3, 'b', 'c', null)],
    ...extra
  };
}
const catalog = { teams: ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() })) };

test('selos do grupo com todos os resultados possíveis', () => {
  const comp = groupComp();
  const info = S.groupStatus(comp, catalog, 'g');
  assert.equal(info.done, false);
  // a: 6 pts; c: 3; b: 1; d: 1. Falta a×d e b×c.
  const badge = id => S.groupBadge(info.teams.get(id), 2, 0);
  assert.equal(badge('a'), 'in'); // b ou c podem chegar a 6 (empate conta contra) → classificado, não 1º garantido
  assert.equal(badge('d'), 'open'); // d chega a 4 e pode empatar com b em 2º: ainda vivo
  assert.equal(badge('c'), 'open');
  const done = groupComp();
  done.matches.forEach(m => { if (m.status === 'pending') Object.assign(m, { status: 'finished', homeScore: 1, awayScore: 0 }); });
  const final = S.groupStatus(done, catalog, 'g');
  assert.equal(final.done, true);
  assert.equal(S.groupBadge(final.teams.get('a'), 2, 0), 'first');
});

test('selos: tabela digitada antiga sem Formato não calcula nada', () => {
  const comp = { format: { groups: [{ id: 'g' }] }, standings: { g: [{ teamId: 'a', w: 3, d: 0, l: 0, gf: 3, ga: 0 }, { teamId: 'b', w: 0, d: 0, l: 3, gf: 0, ga: 3 }] } };
  assert.equal(S.groupStatus(comp, catalog, 'g').teams.size, 0);
  assert.equal(S.groupBadge(undefined, 2, 0), 'open');
});

test('vagas pelo Formato: Copa 2026 (12 × 2 + 8 terceiros = 32) e aviso quando não fecha', () => {
  const groups = Array.from({ length: 12 }, (_, i) => ({ id: 'g' + i }));
  const plan = K.planSlots({ direct: 2, thirds: 8, thirdsMode: 'direct' }, groups);
  assert.equal(plan.phase, 'r32');
  assert.equal(plan.slots.length, 16);
  const all = plan.slots.flatMap(pair => [pair.home, pair.away]);
  assert.equal(all.filter(slot => slot.thirdRank).length, 8);
  assert.ok(plan.slots.every(pair => !pair.home.group || pair.home.group !== pair.away.group));
  const byGroup = K.planSlots({ direct: 2, thirds: 8, thirdsMode: 'direct' }, groups, 'group');
  const third = byGroup.slots.find(pair => pair.away.thirdFrom);
  assert.ok(!third.away.thirdFrom.includes(third.home.group));
  assert.match(K.planSlots({ direct: 2, thirds: 4, thirdsMode: 'direct' }, groups.slice(0, 8)).warning, /20 times/);
  const eight = K.planSlots({ direct: 2, thirds: 0 }, groups.slice(0, 8));
  assert.equal(eight.phase, 'r16');
  // 1º A e 1º B ficam em metades diferentes da chave.
  const half = eight.slots.slice(0, 4).flatMap(pair => [pair.home, pair.away]);
  assert.ok(half.some(slot => slot.group === 'g0' && slot.position === 1));
  assert.ok(!half.some(slot => slot.group === 'g1' && slot.position === 1));
});

test('"3º de A, B ou C": distribui na ordem do ranking; sem saída devolve null', () => {
  const thirds = [{ teamId: 'x', groupId: 'A' }, { teamId: 'y', groupId: 'B' }, { teamId: 'z', groupId: 'C' }];
  assert.deepEqual(plain(K.assignThirds([['A', 'B'], ['A']], thirds)), ['y', 'x']);
  assert.equal(K.assignThirds([['A'], ['A']], thirds), null);
});

test('"Como está agora": quem vai passando aparece provisório; a chave do ar não muda', () => {
  const comp = { format: { groups: [] }, knockout: { enabled: true, startPhase: 'sf', legs: { sf: 2, final: 1 }, ties: { sf: [
    { homeId: 'a', awayId: 'b', leg1: { home: 3, away: 1 } }, { homeId: 'c', awayId: 'd', leg1: { home: 1, away: 0 }, leg2: { home: 0, away: 2 } }
  ] } } };
  const air = K.resolveKnockout(comp, catalog).phases.find(p => p.key === 'final').ties[0];
  assert.equal(air.homeId, '');
  assert.equal(air.awayId, 'd');
  const now = K.provisionalKnockout(comp, catalog).phases.find(p => p.key === 'final').ties[0];
  assert.equal(now.homeId, 'a');
  assert.equal(now.provisionalHome, true);
  assert.equal(now.awayId, 'd');
  assert.equal(now.provisionalAway, false);
});

test('vagas dos grupos entram sozinhas quando a posição é certa', () => {
  const comp = groupComp({ format: { ...groupComp().format, groups: [{ id: 'g', name: 'A' }, { id: 'h', name: 'B' }] } });
  comp.matches.forEach(m => { if (m.status === 'pending') Object.assign(m, { status: 'finished', homeScore: 1, awayScore: 0 }); });
  comp.knockout = { enabled: true, startPhase: 'sf', seeding: 'groups', slots: { sf: [{ home: { group: 'g', position: 1 }, away: { group: 'h', position: 2 } }] }, ties: {} };
  const tie = K.resolveKnockout(comp, catalog).phases[0].ties[0];
  assert.equal(tie.homeId, 'a'); // grupo g terminou: entra sem marcar "fase de grupos terminou"
  assert.equal(tie.awayId, ''); // grupo h não tem times
});

test('tabela digitada: ninguém entra sozinho na chave no meio dos grupos (Formato com 1 turno errado)', () => {
  const rows = ['a', 'b', 'c', 'd'].map((teamId, i) => ({ teamId, w: 3 - i, d: 0, l: i, gf: 3, ga: i }));
  const comp = { format: { groups: [{ id: 'g', name: 'A' }], plan: { direct: 2, thirds: 0, groupLegs: 1 } }, standings: { g: rows },
    knockout: { enabled: true, startPhase: 'sf', seeding: 'groups', slots: { sf: [{ home: { group: 'g', position: 1 }, away: { group: 'g', position: 2 } }] }, ties: {} } };
  assert.equal(K.resolveKnockout(comp, catalog).phases[0].ties[0].homeId, '');
  // Com 6 jogos digitados e o Formato dizendo 3, os selos não calculam.
  rows.forEach(row => { row.w += 3; });
  assert.equal(S.groupStatus(comp, catalog, 'g').teams.size, 0);
  // A confirmação manual continua valendo.
  comp.knockout.groupsFinished = true;
  assert.equal(K.resolveKnockout(comp, catalog).phases[0].ties[0].homeId, 'a');
});

test('liga + mata-mata: vagas lidas da tabela única, sem criar grupo', () => {
  const plan = K.planSlots({ direct: 4, thirds: 0 }, []);
  assert.equal(plan.phase, 'sf');
  assert.deepEqual(plain(plan.slots[0]), { home: { group: 'main', position: 1 }, away: { group: 'main', position: 4 } });
  const game = (id, homeId, awayId) => ({ id, round: 1, groupId: 'main', homeId, awayId, status: 'finished', homeScore: 1, awayScore: 0 });
  const comp = { tableMode: 'matches', format: { groups: [], points: { win: 3, draw: 1 } }, standings: { main: ['a', 'b', 'c', 'd'].map(teamId => ({ teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 })) },
    matches: [game('1', 'a', 'b'), game('2', 'c', 'd'), { ...game('3', 'a', 'c'), round: 2 }, { ...game('4', 'b', 'd'), round: 2 }, { ...game('5', 'a', 'd'), round: 3 }, { ...game('6', 'b', 'c'), round: 3 }],
    knockout: { enabled: true, startPhase: 'sf', seeding: 'groups', slots: { sf: plan.slots }, ties: {} } };
  const ties = K.resolveKnockout(comp, catalog).phases[0].ties;
  assert.equal(ties[0].homeId, 'a');
  assert.equal(ties[0].awayId, 'd');
});
