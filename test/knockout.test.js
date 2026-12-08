'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const box = { window, Math, Number, String, Object, Array, Map, Set, JSON };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/knockout.js'), 'utf8'), box, { filename: 'knockout.js' });
const K = window.PlacarKnockout;
const plain = value => JSON.parse(JSON.stringify(value));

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

const cat = { teams: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => ({ id, abbr: id.toUpperCase() + 'X', name: id, crest: 'data:' + id, primary: '#112233' })) };
const cup = (ties, extra = {}) => ({ name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 2, final: 1 }, ties, ...extra } });
const qfTie = (i, homeId, awayId, extra = {}) => ({ ...K.emptyTie('qf', i), homeId, awayId, ...extra });

test('slotView: número do último jogo, agregado só com a volta, pênaltis só se houver', () => {
  const r = K.resolveKnockout(cup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } }), qfTie(1, 'c', 'd', { leg1: { home: 1, away: 2 }, leg2: { home: 2, away: 1 }, penalties: { home: 4, away: 3 } })] }));
  const [t0, t1] = r.phases[0].ties;
  assert.deepEqual(plain(K.slotView(t0, 'away', 2, cat)), { teamId: 'b', abbr: 'BX', name: 'b', crest: 'data:b', primary: '#112233', score: '2', aggregate: '', penalties: '' });
  assert.deepEqual(plain(K.slotView(t1, 'home', 2, cat)), { teamId: 'c', abbr: 'CX', name: 'c', crest: 'data:c', primary: '#112233', score: '2', aggregate: '3', penalties: '4' });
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

const liveGame = (homeId, awayId, scoreHome, scoreAway, period = 'SECOND_HALF', penalties = null) => ({
  id: 'g1', match: { catalogCompetitionId: 'copa', period, scoreHome, scoreAway },
  teams: { home: { catalogTeamId: homeId }, away: { catalogTeamId: awayId } },
  penalties: penalties || { rounds: [{ id: 'round_1', home: [null], away: [null] }] }
});
const liveCup = (ties, legs = { qf: 2, sf: 2, final: 1 }) => ({ id: 'copa', name: 'Copa do Brasil', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs, ties } });

test('broadcastTie: ida, volta invertida, jogo único invertido, pendente e fora da copa', () => {
  const cupData = liveCup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } })] });
  const ida = plain(K.broadcastTie(cupData, liveGame('a', 'b', 3, 0)));
  assert.deepEqual([ida.tieId, ida.leg, ida.flipped, ida.score, ida.status], ['qf_1', 'leg1', false, { home: 3, away: 0 }, 'live']);
  const volta = plain(K.broadcastTie(cupData, liveGame('b', 'a', 2, 1, 'FINISHED')));
  assert.deepEqual([volta.leg, volta.flipped, volta.score, volta.status], ['leg2', true, { home: 1, away: 2 }, 'finished']);
  const single = plain(K.broadcastTie(liveCup({ qf: [qfTie(0, 'a', 'b')] }, { qf: 1, sf: 1, final: 1 }), liveGame('b', 'a', 2, 0)));
  assert.deepEqual([single.leg, single.flipped, single.score], ['leg1', true, { home: 0, away: 2 }]);
  assert.equal(K.broadcastTie(cupData, liveGame('a', 'b', 0, 0, 'PRE_GAME')).status, 'pending');
  assert.equal(K.broadcastTie(cupData, liveGame('a', 'z', 0, 0)), null);
  assert.equal(K.broadcastTie({ ...cupData, id: 'outra' }, liveGame('a', 'b', 0, 0)), null);
});

test('broadcastTie: fase mais adiantada; pênaltis só na perna que decide', () => {
  const qf = [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 0 }, leg2: { home: 0, away: 0 } }), qfTie(1, 'c', 'd', { leg1: { home: 0, away: 1 }, leg2: { home: 0, away: 0 } })];
  const shootout = { rounds: [{ id: 'round_1', home: [true, true, false], away: [true, false, false] }] };
  const found = plain(K.broadcastTie(liveCup({ qf, sf: [{ ...K.emptyTie('sf', 0), homeId: 'd', awayId: 'a' }] }), liveGame('a', 'd', 1, 1, 'PENALTIES', shootout)));
  assert.equal(found.phaseKey, 'sf');
  assert.deepEqual(found.penalties, { home: 1, away: 2 }, 'orientação do confronto (d é o mandante)');
  const ida = plain(K.broadcastTie(liveCup({ qf: [qfTie(0, 'a', 'b')] }), liveGame('a', 'b', 1, 1, 'PENALTIES', shootout)));
  assert.equal(ida.penalties, null, 'na ida não há disputa');
  const early = plain(K.broadcastTie(liveCup({ qf, sf: [{ ...K.emptyTie('sf', 0), homeId: 'd', awayId: 'a' }] }), liveGame('a', 'd', 1, 1, 'SECOND_HALF', shootout)));
  assert.equal(early.penalties, null, 'cobranças antigas não contam antes das penalidades');
});

test('liveKnockout, tieStripRows, recordBroadcast e aggregateBase', () => {
  const cupData = liveCup({ qf: [qfTie(0, 'a', 'b', { leg1: { home: 1, away: 2 } })] });
  const game = liveGame('b', 'a', 2, 0);
  const live = K.liveKnockout(cupData, game);
  assert.deepEqual(plain(live.knockout.ties.qf[0].leg2), { home: 0, away: 2 });
  assert.equal(cupData.knockout.ties.qf[0].leg2, null, 'não mexe no original');
  const strip = plain(K.tieStripRows(cupData, game));
  assert.equal(strip.title, 'COPA DO BRASIL · QUARTAS DE FINAL');
  assert.deepEqual(strip.rows, [{ label: 'IDA', home: '2', away: '1' }, { label: 'VOLTA', home: '2', away: '0' }, { label: 'AGREGADO', home: '4', away: '1' }], 'casa do placar (b) à esquerda');
  assert.deepEqual(plain(K.aggregateBase(cupData, game)), { tieId: 'qf_1', home: 2, away: 1 });
  assert.equal(K.aggregateBase(cupData, liveGame('a', 'b', 0, 0)), null, 'na ida não há base');
  assert.deepEqual(plain(K.recordBroadcast(cupData, game).knockout.ties.qf[0].leg2), { home: 0, away: 2 });
  assert.equal(K.recordBroadcast(cupData, liveGame('b', 'a', 0, 0, 'WARMUP')), null);
  const single = plain(K.tieStripRows(liveCup({ qf: [qfTie(0, 'a', 'b')] }, { qf: 1, sf: 1, final: 1 }), liveGame('a', 'b', 1, 0)));
  assert.deepEqual(single.rows, [{ label: 'PLACAR', home: '1', away: '0' }]);
});

test('fullBracketSnapshot: oitavas à final, ida e volta separadas, eliminados e copa sem oitavas', () => {
  const r16Tie = (i, homeId, awayId, extra = {}) => ({ ...K.emptyTie('r16', i), homeId, awayId, ...extra });
  const r16 = [
    r16Tie(0, 'a', 'b', { leg1: { home: 3, away: 0 }, leg2: { home: 2, away: 3 } }),
    r16Tie(1, 'c', 'd', { leg1: { home: 0, away: 1 } }),
    r16Tie(2, 'e', 'f', { leg1: { home: 1, away: 1 }, leg2: { home: 0, away: 0 }, penalties: { home: 3, away: 4 } })
  ];
  const snap = plain(K.fullBracketSnapshot(cup({ r16 }, { startPhase: 'r16', legs: { r16: 2, qf: 2, sf: 2, final: 1 } }), cat));
  assert.equal(snap.kind, 'full');
  assert.equal(snap.title, 'COPA DO BRASIL');
  assert.deepEqual(['r16', 'qf', 'sf', 'final'].map(key => snap.rounds[key].length), [8, 4, 2, 1]);
  assert.deepEqual(snap.rounds.r16[0].home, { teamId: 'a', abbr: 'AX', crest: 'data:a', leg1: '3', leg2: '2', penalties: '', lost: false });
  assert.deepEqual(snap.rounds.r16[0].away, { teamId: 'b', abbr: 'BX', crest: 'data:b', leg1: '0', leg2: '3', penalties: '', lost: true });
  assert.deepEqual([snap.rounds.r16[1].home.leg1, snap.rounds.r16[1].home.leg2, snap.rounds.r16[1].home.lost], ['0', '', false], 'só a ida: ninguém eliminado');
  assert.deepEqual([snap.rounds.r16[2].home.penalties, snap.rounds.r16[2].home.lost, snap.rounds.r16[2].away.lost], ['3', true, false], 'pênaltis');
  assert.equal(snap.rounds.qf[0].home.abbr, 'AX', 'vencedor sobe para as quartas');
  assert.deepEqual([snap.rounds.qf[0].home.leg1, snap.rounds.qf[0].away], ['', null]);
  assert.equal(snap.rounds.qf[1].home.abbr, 'FX');
  assert.equal(snap.rounds.r16[3].home, null, 'confronto sem times');
  assert.equal(snap.rounds.final[0].legs, 1);
  assert.equal(K.fullBracketSnapshot(cup({}), cat), null, 'copa que começa nas quartas');
  assert.equal(K.fullBracketSnapshot({ name: 'X', knockout: { enabled: false, startPhase: 'r16' } }, cat), null);
  assert.equal(plain(K.fullBracketSnapshot(cup({}, { startPhase: 'r32' }), cat)).rounds.r16.length, 8, 'começando antes, mostra das oitavas');
});

test('modelos de copa usam as vagas dos grupos, sem gravar os times derivados', () => {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/standings.js'), 'utf8'), box);
  for (const [size, start] of [[2,'sf'],[4,'qf'],[6,'r16'],[8,'r16']]) {
    const groups = Array.from({ length:size }, (_, i) => ({ id:'g' + i, name:'Grupo ' + i }));
    const standings = Object.fromEntries(groups.map((g,i) => [g.id, [30,20,1+i,0].map((w,j) => ({teamId:g.id+'t'+j,w,d:0,l:0,gf:0,ga:0}))]));
    const catalog = {teams:Object.values(standings).flat().map(row => ({id:row.teamId, name:row.teamId}))};
    const model = K.groupTemplate(groups, size === 6 ? 'thirds' : String(size));
    assert.equal(model.phase,start);
    const k = {enabled:true, startPhase:start, seeding:'groups', slots:{[start]:model.slots}, ties:{}};
    const comp = {format:{groups}, standings, knockout:k};
    const first = () => K.resolveKnockout(comp,catalog).phases[0].ties;
    assert.ok(first().every(tie => !tie.homeId && !tie.awayId));
    k.groupsFinished = true;
    const ids = first().flatMap(tie => [tie.homeId,tie.awayId]);
    assert.equal(new Set(ids).size, size === 6 ? 16 : size * 2);
    assert.equal(ids[0],'g0t0');
    if (size === 6) assert.deepEqual(plain(first().slice(0,4).map(t => t.awayId)), ['g5t2','g4t2','g3t2','g2t2']);
    else assert.equal(ids[1],'g1t1');
    assert.deepEqual(k.ties,{});
    comp.tableMode = 'matches';
    comp.matches = [{groupId:'g0',homeId:'g0t0',awayId:'g0t1',status:'pending'}];
    assert.equal(first()[0].homeId,'');
    if (size === 6) assert.equal(first()[0].awayId,'');
    comp.tableMode = 'manual';
    const snapshot = K.phaseSnapshot(comp,catalog,start);
    assert.equal(snapshot.pages[0][0].home.teamId,ids[0]);
    assert.ok(K.bracketSnapshot(comp,catalog));
    k.ties[start] = [{homeId:'manual'}];
    assert.equal(first()[0].homeId,'manual');
    comp.sofaCupEnabled = true;
    assert.equal(first()[0].awayId,'');
    assert.equal(first()[0].homeId,'manual');
  }
});

test('placar da chave: com um número só, espera o outro (não apaga o que foi digitado)', () => {
  assert.equal(K.scoreDraft('2', ''), undefined, 'mandante digitado, visitante ainda vazio: espera');
  assert.equal(K.scoreDraft('', '1'), undefined);
  assert.equal(K.scoreDraft('', ''), null, 'os dois vazios: tira o placar');
  assert.deepEqual(plain(K.scoreDraft('2', '1')), { home: 2, away: 1 });
  const source = fs.readFileSync(path.join(projectRoot, 'public/js/catalog-knockout.js'), 'utf8');
  assert.match(source, /K\(\)\.scoreDraft\(home\.value, away\.value\)/, 'o editor da chave usa a regra');
});

test('cruzamento dos grupos: pares prontos, vagas de cada par, vagas livres, soltar posição e avisos', () => {
  const groups = ['a', 'b', 'c', 'd'].map(id => ({ id, name: 'Grupo ' + id.toUpperCase() }));
  const options = plain(K.crossPairings(4));
  assert.deepEqual(options.map(item => item.label), ['A×B e C×D', 'A×C e B×D', 'A×D e B×C']);
  assert.deepEqual(plain(K.crossPairings(3)), [], 'número ímpar de grupos: sem cruzamento pronto');
  const model = plain(K.crossSlots(groups, 2, options[0].pairs));
  assert.equal(model.phase, 'qf');
  assert.deepEqual(model.slots[0], { home: { group: 'a', position: 1 }, away: { group: 'b', position: 2 } });
  assert.deepEqual(model.slots[1], { home: { group: 'c', position: 1 }, away: { group: 'd', position: 2 } });
  assert.deepEqual(model.slots[2], { home: { group: 'b', position: 1 }, away: { group: 'a', position: 2 } }, 'o 1º do outro grupo na outra metade');
  const third = plain(K.crossSlots(groups, 2, options[1].pairs));
  assert.deepEqual(third.slots[0], { home: { group: 'a', position: 1 }, away: { group: 'c', position: 2 } });
  assert.ok(K.crossSlots(groups.slice(0, 2), 1, [[0, 1]]).warning, '2 times não fecham chave');
  const free = plain(K.freeSlots(8));
  assert.equal(free.phase, 'qf');
  assert.deepEqual(free.slots, Array.from({ length: 4 }, () => ({ home: {}, away: {} })));
  // Soltar "3º do Grupo C" numa vaga: o time escolhido à mão sai; confronto com placar fica travado.
  const ko = { slots: { qf: plain(model.slots) }, ties: { qf: [{ homeId: 'x', awayId: '' }, { leg1: { home: 1, away: 0 } }, {}, {}] } };
  assert.equal(K.placeSeed(ko, 'qf', 0, 'away', { group: 'c', position: 3 }).ok, true);
  assert.deepEqual(plain(ko.slots.qf[0].away), { group: 'c', position: 3 });
  assert.equal(ko.ties.qf[0].awayId, '');
  const locked = K.placeSeed(ko, 'qf', 1, 'home', { group: 'a', position: 3 });
  assert.equal(locked.ok, false);
  assert.match(locked.reason, /placar/);
  assert.deepEqual(plain(ko.slots.qf[1].home), { group: 'c', position: 1 }, 'travado não muda');
  ko.slots.qf[2].home = { group: 'c', position: 3 }; ko.slots.qf[3].away = {};
  assert.deepEqual(plain(K.slotWarnings(ko.slots.qf)), { repeated: ['c:3'], empty: 1 });
});

test('telas: Formato escolhe o cruzamento e a Chave tem as posições para arrastar', () => {
  const format = fs.readFileSync(path.join(projectRoot, 'public/js/catalog-format.js'), 'utf8');
  for (const piece of ['catalogFormatCross', 'K().crossSlots(', 'K().freeSlots(', 'K().crossPairings(']) assert.ok(format.includes(piece), piece);
  assert.match(format, /já tem jogo com resultado/, 'competição em andamento: não refaz as vagas pelo Formato');
  const chave = fs.readFileSync(path.join(projectRoot, 'public/js/catalog-knockout.js'), 'utf8');
  for (const piece of ['catalogKnockoutPositions', 'K().placeSeed(', 'K().slotWarnings(']) assert.ok(chave.includes(piece), piece);
});
