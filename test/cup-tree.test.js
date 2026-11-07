'use strict';

// Copa pelo SofaScore (Entrega 3): a chave real da Copa do Brasil 2026 vira fases e confrontos (mandante da ida,
// pernas, pênaltis, vencedor), entra no mata-mata do Banco sem perder o que já estava certo e cria os times que faltam.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { cupPhaseRounds, normalizeCupTree } = require('../public/js/sofascore-import');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/control-rules.js', 'public/js/catalog-apply.js', 'public/js/knockout.js', 'public/js/cup-feed.js']) {
  vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
}
const K = window.PlacarKnockout;
const { mergeCupTree } = window.PlacarCupFeed;
const apply = window.PlacarCatalogApply;
const plain = value => JSON.parse(JSON.stringify(value));
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/sofascore-cuptree-copa-do-brasil.json'), 'utf8'));
const cup = () => normalizeCupTree(fixture.cuptrees, fixture.events);
const phase = (result, key) => result.phases.find(item => item.key === key);

test('fases contadas da final para trás: 16 avos, oitavas, quartas, semi e final; o Round 4 fica de fora', () => {
  assert.deepEqual(cupPhaseRounds(fixture.cuptrees).map(item => [item.key, item.round.description]),
    [['r32', 'Round 5'], ['r16', 'Round of 16'], ['qf', 'Quarterfinal'], ['sf', 'Semifinal'], ['final', 'Final']]);
  const result = cup();
  assert.equal(result.name, 'Copa do Brasil 2026');
  assert.deepEqual(result.phases.map(item => [item.key, item.legs, item.ties.length]), [['r32', 2, 16], ['r16', 2, 8], ['qf', 2, 4], ['sf', 2, 2], ['final', null, 1]]);
});

test('mandante do confronto = mandante da ida (não o participante 1), gols sem os pênaltis', () => {
  const r32 = phase(cup(), 'r32').ties;
  // Jacuipense é o participante 1, mas o Palmeiras mandou a ida (3×0) e venceu a volta (4×1).
  assert.deepEqual(plain({ home: r32[0].home.externalId, away: r32[0].away.externalId, leg1: r32[0].leg1, leg2: r32[0].leg2, winner: r32[0].winnerExternalId }),
    { home: '1963', away: '87166', leg1: { home: 3, away: 0 }, leg2: { home: 4, away: 1 }, winner: '1963' });
  // Athletico x Atlético-GO: 0×0 e 0×0 (o jogo marca 1×4 contando os pênaltis), pênaltis 4×1.
  assert.deepEqual(plain({ home: r32[6].home.externalId, leg1: r32[6].leg1, leg2: r32[6].leg2, penalties: r32[6].penalties, winner: r32[6].winnerExternalId }),
    { home: '1967', leg1: { home: 0, away: 0 }, leg2: { home: 0, away: 0 }, penalties: { home: 4, away: 1 }, winner: '1967' });
  // Atlético-MG x Ceará: 2×1 e 1×2 na volta (o jogo marca 4×5), pênaltis 4×2.
  assert.deepEqual(plain({ home: r32[14].home.externalId, leg1: r32[14].leg1, leg2: r32[14].leg2, penalties: r32[14].penalties }),
    { home: '1977', leg1: { home: 2, away: 1 }, leg2: { home: 1, away: 2 }, penalties: { home: 4, away: 2 } });
  assert.deepEqual(plain(r32[0].home), { externalId: '1963', name: 'Palmeiras', abbr: 'PAL', colors: { primary: '#339966', secondary: '#336633', text: '#336633' }, country: { code: '', name: '' } });
});

test('semi ainda por jogar: times certos, sem pernas nem vencedor; final sem times', () => {
  const result = cup();
  const sf = phase(result, 'sf').ties;
  assert.deepEqual(sf.map(tie => [tie.home.externalId, tie.away.externalId, tie.leg1, tie.leg2, tie.winnerExternalId]), [['1963', '1974', null, null, ''], ['5926', '1977', null, null, '']]);
  assert.deepEqual(plain(phase(result, 'final').ties), [{ home: null, away: null, leg1: null, leg2: null, penalties: null, winnerExternalId: '', startAt: 0, nextLeg: 0 }]);
});

// Conferência cruzada da fixture inteira: soma das pernas = resultado do bloco, pênaltis = "(n)", vencedor = winner.
test('conferência com os blocos do SofaScore em todos os confrontos encerrados', () => {
  const result = cup();
  let checked = 0;
  cupPhaseRounds(fixture.cuptrees).forEach(({ key, round }) => {
    [...round.blocks].sort((a, b) => a.order - b.order).forEach((block, index) => {
      if (!block.finished) return;
      const tie = phase(result, key).ties[index];
      const [p1, p2] = block.participants.map(item => String(item.team.id));
      const sum = side => [tie.leg1, tie.leg2].filter(Boolean).reduce((total, leg) => total + leg[side], 0);
      const goalsOf = id => (tie.home.externalId === id ? sum('home') : sum('away'));
      assert.equal(`${goalsOf(p1)}:${goalsOf(p2)}`, block.result, `${key} ${index + 1}`);
      const pens = text => (String(text).match(/\((\d+)\)/) || [])[1];
      if (pens(block.homeTeamScore)) {
        const of = id => String(tie.home.externalId === id ? tie.penalties.home : tie.penalties.away);
        assert.deepEqual([of(p1), of(p2)], [pens(block.homeTeamScore), pens(block.awayTeamScore)], `${key} ${index + 1} pênaltis`);
      }
      const winner = String(block.participants.find(item => item.winner).team.id);
      assert.equal(tie.winnerExternalId, winner);
      const calc = K.tieResult({ ...tie, winnerId: '' }, phase(result, key).legs, tie.home.externalId, tie.away.externalId);
      assert.equal(calc.winnerId, winner, `${key} ${index + 1} vencedor pelas pernas`);
      checked += 1;
    });
  });
  assert.equal(checked, 28);
});

test('árvore certa (a que tem Final), rodada de 3º lugar pulada, país vindo do jogo', () => {
  const trees = plain(fixture.cuptrees);
  const knockout = trees.cupTrees[0];
  const third = { order: 10, type: 3, description: 'Match for 3rd place', blocks: [{ order: 1, events: [], participants: [] }] };
  trees.cupTrees = [{ name: 'Qualification', rounds: [{ order: 1, type: 201, description: 'Qualification round 1', blocks: [{ order: 1, events: [], participants: [] }] }] },
    { ...knockout, rounds: [...knockout.rounds, third] }];
  assert.deepEqual(cupPhaseRounds(trees).map(item => item.key), ['r32', 'r16', 'qf', 'sf', 'final']);
  const events = plain(fixture.events);
  events['15908982'].event.awayTeam.country = { alpha2: 'AR', name: 'Argentina' };
  assert.deepEqual(plain(phase(normalizeCupTree(trees, events), 'r32').ties[0].away.country), { code: 'AR', name: 'Argentina' });
  assert.deepEqual(normalizeCupTree({ cupTrees: [trees.cupTrees[0]] }, {}).phases, []);
});

test('sem o detalhe dos jogos: times, vencedor e pênaltis pelo bloco; ida e volta vazias', () => {
  const r32 = phase(normalizeCupTree(fixture.cuptrees, {}), 'r32').ties;
  assert.deepEqual(plain({ home: r32[6].home.externalId, leg1: r32[6].leg1, leg2: r32[6].leg2, penalties: r32[6].penalties, winner: r32[6].winnerExternalId }),
    { home: '7314', leg1: null, leg2: null, penalties: { home: 1, away: 4 }, winner: '1967' });
});

// ---- Junção no mata-mata do Banco ----
const allIds = () => {
  const ids = new Set();
  cup().phases.forEach(item => item.ties.forEach(tie => [tie.home, tie.away].forEach(team => team && ids.add(team.externalId))));
  return [...ids];
};
const catalogWith = (skip = []) => ({
  teams: allIds().filter(id => !skip.includes(id)).map(id => ({ id: `t${id}`, name: `Time ${id}`, externalIds: { sofascore: id } })),
  competitions: [{ id: 'copa', name: 'Copa do Brasil', knockout: { enabled: false, startPhase: 'r16', legs: { final: 2 }, thirdPlace: false, ties: {} } }]
});

test('junção: liga o mata-mata, começa nos 16 avos, pernas do SofaScore, vencedores avançam até a semi', () => {
  const catalog = catalogWith();
  const { knockout, unknownTeams } = mergeCupTree(catalog, catalog.competitions[0], cup());
  assert.equal(knockout.enabled, true);
  assert.equal(knockout.startPhase, 'r32');
  assert.deepEqual(plain(knockout.legs), { final: 2, r32: 2, r16: 2, qf: 2, sf: 2 });
  assert.deepEqual(plain(knockout.ties.r32[6]), { id: 'r32_7', homeId: 't1967', awayId: 't7314', leg1: { home: 0, away: 0 }, leg2: { home: 0, away: 0 }, penalties: { home: 4, away: 1 }, winnerId: 't1967', startAt: 0, nextLeg: 0 });
  assert.deepEqual(plain(unknownTeams), []);
  const resolved = K.resolveKnockout({ knockout });
  const sf = resolved.phases.find(item => item.key === 'sf').ties;
  assert.deepEqual(sf.map(tie => [tie.homeId, tie.awayId]), [['t1963', 't1974'], ['t5926', 't1977']]);
  assert.deepEqual(resolved.phases.find(item => item.key === 'qf').ties.map(tie => tie.result.winnerId), ['t1963', 't1974', 't5926', 't1977']);
});

test('junção: time fora do Banco fica vazio e vai para a lista', () => {
  const catalog = catalogWith(['87166']);
  const { knockout, unknownTeams } = mergeCupTree(catalog, catalog.competitions[0], cup());
  assert.equal(knockout.ties.r32[0].awayId, '');
  assert.equal(knockout.ties.r32[0].homeId, 't1963');
  assert.deepEqual(plain(unknownTeams), [{ externalId: '87166', name: 'Jacuipense' }]);
});

test('junção: perna vazia no SofaScore mantém a do Banco; times invertidos invertem; times diferentes trocam', () => {
  const run = stored => {
    const catalog = catalogWith();
    catalog.competitions[0].knockout.ties = { sf: [stored] };
    return plain(mergeCupTree(catalog, catalog.competitions[0], cup()).knockout.ties.sf[0]);
  };
  const same = run({ id: 'sf_1', homeId: 't1963', awayId: 't1974', leg1: { home: 1, away: 1 }, leg2: null, penalties: null, winnerId: 't1974' });
  assert.deepEqual([same.leg1, same.winnerId], [{ home: 1, away: 1 }, 't1974']);
  const flipped = run({ id: 'sf_1', homeId: 't1974', awayId: 't1963', leg1: { home: 2, away: 0 }, leg2: null, penalties: { home: 3, away: 4 }, winnerId: '' });
  assert.deepEqual([flipped.homeId, flipped.awayId, flipped.leg1, flipped.penalties], ['t1963', 't1974', { home: 0, away: 2 }, { home: 4, away: 3 }]);
  const other = run({ id: 'sf_1', homeId: 'tx', awayId: 'ty', leg1: { home: 5, away: 5 }, leg2: null, penalties: null, winnerId: 'tx' });
  assert.deepEqual([other.homeId, other.awayId, other.leg1, other.winnerId], ['t1963', 't1974', null, '']);
});

// ---- Botão: times que faltam ----
test('botão: cria os times que faltam no país do jogo ou da competição, sem elenco, e põe todos nos participantes', () => {
  const catalog = {
    places: [{ id: 'continent_america_sul', kind: 'continent', name: 'América do Sul', parentId: 'world' }, { id: 'br', kind: 'country', name: 'Brasil', code: 'BR', parentId: 'continent_america_sul' }],
    teams: [{ id: 'pal', name: 'Palmeiras', abbr: 'PAL', placeId: 'br', crest: '/meu.png', playerIds: ['p1'], externalIds: { sofascore: '1963' } }],
    players: [], coaches: [],
    competitions: [{ id: 'copa', name: 'Copa do Brasil', placeId: 'br', participantIds: [], externalIds: { sofascore: '373' } }]
  };
  const events = plain(fixture.events);
  events['15908982'].event.awayTeam.country = { alpha2: 'AR', name: 'Argentina' };
  const result = apply.addCupTeams(catalog, 'copa', normalizeCupTree(fixture.cuptrees, events));
  assert.equal(result.created, 31);
  const teams = result.catalog.teams;
  assert.equal(teams.length, 32);
  const jac = teams.find(item => item.externalIds.sofascore === '87166');
  const argentina = result.catalog.places.find(item => item.code === 'AR');
  assert.deepEqual([jac.name, jac.abbr, jac.primary, jac.placeId, jac.playerIds.length, argentina.parentId], ['Jacuipense', 'JAC', '#890009', argentina.id, 0, 'continent_america_sul']);
  assert.ok(jac.crest.includes('team%2F87166%2Fimage'));
  const vasco = teams.find(item => item.externalIds.sofascore === '1974');
  assert.equal(vasco.placeId, 'br');
  assert.equal(teams.find(item => item.id === 'pal').crest, '/meu.png');
  assert.equal(result.catalog.competitions[0].participantIds.length, 32);
  assert.equal(catalog.teams.length, 1, 'não mexe no catálogo de entrada');
});

// ---- Servidor: chave "Chave pelo SofaScore" ----
const { applyCupFeed, cupTournamentForGame, normalizeLiveRounds } = require('../server');
const serverState = enabled => {
  const catalog = catalogWith();
  catalog.competitions[0].externalIds = { sofascore: '373' };
  return { catalog, visual: { liveRounds: enabled === undefined ? {} : { copa: { games: [], cup: { enabled } } } } };
};

test('servidor: chave desligada não mexe; ligada troca o mata-mata e guarda hora e times que faltam', () => {
  const off = serverState(false);
  assert.equal(applyCupFeed({ tournamentId: '373', cup: cup() }, off), false);
  assert.equal(off.catalog.competitions[0].knockout.enabled, false);
  assert.equal(applyCupFeed({ tournamentId: '373', cup: cup() }, serverState()), false);
  const on = serverState(true);
  on.catalog.teams = on.catalog.teams.filter(team => team.id !== 't87166');
  assert.equal(applyCupFeed({ tournamentId: '373', cup: cup() }, on), true);
  const knockout = on.catalog.competitions[0].knockout;
  assert.deepEqual([knockout.enabled, knockout.startPhase, knockout.ties.r32[6].winnerId, knockout.ties.sf[0].homeId], [true, 'r32', 't1967', 't1963']);
  assert.ok(on.visual.liveRounds.copa.cup.updatedAt > 0);
  assert.deepEqual(on.visual.liveRounds.copa.cup.unknownTeams.map(team => team.name), ['Jacuipense']);
  assert.equal(applyCupFeed({ tournamentId: '999', cup: cup() }, serverState(true)), false);
});

test('servidor: a chave sobrevive à gravação e o jogo da copa ligada pede a chave ao alimentador', () => {
  const rounds = normalizeLiveRounds({ copa: { games: [], cup: { enabled: true, updatedAt: 5, unknownTeams: [{ externalId: '1', name: 'X' }] } } });
  assert.deepEqual(plain(rounds.copa.cup), { enabled: true, updatedAt: 5, unknownTeams: [{ externalId: '1', name: 'X', abbr: '', colors: null }] });
  const game = { match: { catalogCompetitionId: 'copa' } };
  assert.equal(cupTournamentForGame(game, serverState(true)), '373');
  assert.equal(cupTournamentForGame(game, serverState(false)), '');
  assert.equal(cupTournamentForGame({ match: { catalogCompetitionId: '' } }, serverState(true)), '');
});
