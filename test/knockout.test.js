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
  assert.deepEqual(plain(K.slotView(t0, 'away', 2, cat)), { teamId: 'b', abbr: 'BX', crest: 'data:b', primary: '#112233', score: '2', aggregate: '', penalties: '' });
  assert.deepEqual(plain(K.slotView(t1, 'home', 2, cat)), { teamId: 'c', abbr: 'CX', crest: 'data:c', primary: '#112233', score: '2', aggregate: '3', penalties: '4' });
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
