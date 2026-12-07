const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../public/js/suspension-rules');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Suspensão: padrão 3 amarelos, pendurado com 2, 2º amarelo tira do próximo jogo, vermelho direto não leva o aviso', () => {
  const rule = S.normalizeSuspension();
  assert.deepEqual(rule, { preset: 'padrao3', limit: 3, red: true, reset: 'never' });
  assert.equal(S.isHanging(2, rule), true);
  assert.equal(S.isHanging(1, rule), false);
  assert.equal(S.outNextGame('yellow', 2, rule), true);
  assert.equal(S.outNextGame('yellow', 1, rule), false);
  assert.equal(S.outNextGame('secondYellow', 0, rule), true);
  assert.equal(S.outNextGame('red', 2, rule), false);
});

test('Suspensão: regras prontas, do meu jeito e desligada', () => {
  const copa = S.normalizeSuspension({ preset: 'copa2q' });
  assert.equal(copa.limit, 2);
  assert.equal(copa.reset, 'quarter');
  assert.equal(S.isHanging(1, copa), true);
  assert.equal(S.outNextGame('yellow', 1, copa), true);
  const mine = S.normalizeSuspension({ preset: 'custom', limit: 4, red: false, reset: 'phase' });
  assert.deepEqual(mine, { preset: 'custom', limit: 4, red: false, reset: 'phase' });
  assert.equal(S.outNextGame('secondYellow', 0, mine), false);
  assert.equal(S.outNextGame('yellow', 2, mine), false);
  assert.equal(S.outNextGame('yellow', 3, mine), true);
  const off = S.normalizeSuspension({ preset: 'off' });
  assert.equal(S.outNextGame('yellow', 5, off), false);
  assert.equal(S.outNextGame('secondYellow', 0, off), false);
  assert.equal(S.isHanging(2, off), false);
  assert.equal(S.normalizeSuspension({ preset: 'xx', limit: 50 }).limit, 3);
  assert.match(S.explain(S.normalizeSuspension()), /pendurado/);
  assert.match(S.explain(off), /nunca marca/);
});

test('Suspensão: regra vem da competição do jogo; sem competição, o padrão', () => {
  const catalog = { competitions: [{ id: 'c1', suspension: { preset: 'copa2m' } }] };
  assert.equal(S.ruleForGame({ match: { catalogCompetitionId: 'c1' } }, catalog).limit, 2);
  assert.equal(S.ruleForGame({ match: { catalogCompetitionId: 'zz' } }, catalog).limit, 3);
  assert.equal(S.ruleForGame(null, null).preset, 'padrao3');
});

test('Suspensão: ligada no servidor (competição e cartão automático), no cartão do painel e no Banco', () => {
  const server = read('server.js');
  assert.match(server, /suspension: Suspension\.normalizeSuspension\(item\.suspension\)/);
  assert.match(server, /Suspension\.outNextGame\(cardType, yellowsBefore, Suspension\.ruleForGame\(game, catalog\)\)/);
  const live = read('public/js/live.js');
  assert.match(live, /PlacarSuspension\.isHanging\(choice\.yellowCards, rule\)/);
  const html = read('public/control.html');
  assert.match(html, /js\/suspension-rules\.js/);
  for (const id of ['catalogSuspensionPreset', 'catalogSuspensionLimit', 'catalogSuspensionReset', 'catalogSuspensionRed', 'catalogSuspensionExplain', 'cardHanging']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(read('public/js/catalog.js'), /suspension: suspensionValue\(\)/);
});

test('Amarelos do SofaScore: total da competição vira amarelos desde a última suspensão e marca os pendurados', () => {
  assert.equal(S.cycleYellows(2, {}), 2);
  assert.equal(S.cycleYellows(3, {}), 0);
  assert.equal(S.cycleYellows(5, {}), 2);
  assert.equal(S.cycleYellows(3, { preset: 'copa2q' }), 1);
  assert.equal(S.cycleYellows(5, { preset: 'off' }), 0);
  const catalog = { players: [{ id: 'p2', externalId: '222' }] };
  assert.equal(S.playerSofaId({ externalId: '111' }, catalog), '111');
  assert.equal(S.playerSofaId({ catalogPlayerId: 'p2' }, catalog), '222');
  assert.equal(S.playerSofaId({ photo: '/api/image-proxy?url=https%3A%2F%2Fimg.sofascore.com%2Fapi%2Fv1%2Fplayer%2F333%2Fimage' }, catalog), '333');
  assert.equal(S.playerSofaId({ name: 'Sem id' }, catalog), '');
  const lineups = {
    home: { starters: [{ name: 'A', externalId: '111', yellowCards: 0 }, { name: 'B', catalogPlayerId: 'p2', yellowCards: 1 }], bench: [{ name: 'C', yellowCards: 1 }] },
    away: { starters: [{ name: 'D', externalId: '444', yellowCards: 0 }], bench: [] }
  };
  const report = S.applyYellows(lineups, [{ id: '111', yellow: 5 }, { id: '222', yellow: 3 }, { id: '444', yellow: 1 }], {}, catalog);
  assert.deepEqual([lineups.home.starters[0].yellowCards, lineups.home.starters[1].yellowCards, lineups.home.bench[0].yellowCards, lineups.away.starters[0].yellowCards], [2, 0, 1, 1]);
  assert.deepEqual(report, { updated: 3, hanging: ['A'], missing: 1 });
});

test('Amarelos do SofaScore: tarefa do alimentador, pedido no servidor e botão no Preparar', () => {
  const manager = read('windows-feeder/manager.js');
  assert.match(manager, /job\.kind === 'yellows'/);
  assert.match(manager, /\/statistics\/overall/);
  assert.match(read('server.js'), /'venues', 'yellows'\]/);
  assert.match(read('public/control.html'), /id="pullLineupYellows"/);
  assert.match(read('public/js/prepare.js'), /kind: 'yellows'/);
});
