'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'public/js/common.js'), 'utf8'), { window, Date, Math, JSON, Number, String, Object, Array });
vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'public/js/knockout.js'), 'utf8'), { window, Math, JSON, Number, String, Object, Array, Map, Set });
const { model3PeriodLabel, model3TeamColors, model3Snapshot, scorerOptions, scorerPhoto } = window.Placar;
const plain = value => JSON.parse(JSON.stringify(value));

const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

function game(overrides = {}) {
  return {
    id: 'game_1',
    match: {
      competition: 'Campeonato Brasileiro', period: 'SECOND_HALF', scoreHome: 2, scoreAway: 1, additionalTime: 4,
      clock: { seconds: 26 * 60 + 10, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode: 'continuous' },
      ...overrides.match
    },
    teams: {
      home: { name: 'Flamengo', abbr: 'FLA', primary: '#c8102e', secondary: '#111111', textColor: '#ffffff', crest: 'data:x', redCards: 1 },
      away: { name: 'Atlético Mineiro', abbr: 'CAM', primary: '#111111', secondary: '#ffffff', textColor: '#ffffff', crest: '', redCards: 0 }
    },
    penalties: {
      activeRoundId: 'round_2',
      rounds: [
        { id: 'round_1', home: [true, true, true, true, true], away: [true, true, true, true, true] },
        { id: 'round_2', home: [true, false, null, null, null], away: [false, null, null, null, null] }
      ]
    },
    ...overrides.root
  };
}

test('rótulos curtos de período do modelo 3', () => {
  const expected = {
    FIRST_HALF: '1T', SECOND_HALF: '2T', HALF_TIME: 'INT', EXTRA_FIRST: '1P', EXTRA_INTERVAL: 'INT', EXTRA_SECOND: '2P',
    PENALTY_WAIT: 'PEN', PENALTIES: 'PEN', FINISHED: 'FIM', PRE_GAME: 'PRÉ', WARMUP: 'PRÉ', QUALQUER: 'PRÉ'
  };
  for (const [period, label] of Object.entries(expected)) assert.equal(model3PeriodLabel(period), label, period);
});

test('cores do time: claro mais claro que escuro, hex válidos, cor inválida usa a padrão do lado', () => {
  const colors = model3TeamColors('#c8102e', 'home');
  for (const value of Object.values(colors)) assert.match(value, /^#[0-9a-f]{6}$/);
  assert.ok(luminance(colors.light) > luminance(colors.dark));
  assert.ok(luminance(colors.strip) > luminance('#c8102e'));
  assert.ok(luminance(colors.shine) > luminance(colors.strip));
  assert.deepEqual(plain(model3TeamColors('xx', 'away')), plain(model3TeamColors('#1769d2', 'away')));
  assert.deepEqual(plain(model3TeamColors('', 'home')), plain(model3TeamColors('#e33b2f', 'home')));
});

test('retrato do jogo: times, relógio, período e campeonato', () => {
  const snapshot = model3Snapshot(game());
  assert.equal(snapshot.home.abbr, 'FLA');
  assert.equal(snapshot.away.name, 'ATLÉTICO MINEIRO');
  assert.equal(snapshot.home.score, 2);
  assert.equal(snapshot.away.score, 1);
  assert.equal(snapshot.home.redCards, 1);
  assert.equal(snapshot.home.crest, 'data:x');
  assert.equal(snapshot.period, '2T');
  assert.equal(snapshot.clock, '26:10');
  assert.equal(snapshot.competition, 'CAMPEONATO BRASILEIRO');
  assert.deepEqual(plain(snapshot.home.colors), plain(model3TeamColors('#c8102e', 'home')));
});

test('acréscimo só em tempo corrido', () => {
  assert.equal(model3Snapshot(game()).added, 4);
  assert.equal(model3Snapshot(game({ match: { period: 'HALF_TIME' } })).added, 0);
});

test('pênaltis da rodada ativa (alternadas: a cobrança da vez) e totais de todas as rodadas', () => {
  const { penalties } = model3Snapshot(game());
  assert.equal(penalties.slots, 2);
  assert.deepEqual(plain(penalties.home), ['hit', 'miss', null, null, null]);
  assert.deepEqual(plain(penalties.away), ['miss', null, null, null, null]);
  assert.equal(penalties.homeTotal, 6);
  assert.equal(penalties.awayTotal, 5);
});

test('nome vazio usa a sigla', () => {
  const data = game();
  data.teams.home.name = '';
  assert.equal(model3Snapshot(data).home.name, 'FLA');
});

// Autor do gol: lista (escalação + elenco do Banco) e foto do jogador.
function scorerFixture() {
  const game = {
    teams: { home: { catalogTeamId: 'fla' }, away: { catalogTeamId: '' } },
    lineups: {
      home: {
        starters: [
          { catalogPlayerId: 'p10', number: '10', name: 'Arrascaeta', photo: '' },
          { catalogPlayerId: '', number: '9', name: 'Pedro', photo: 'data:pedro' },
          { catalogPlayerId: '', number: '', name: '', photo: '' }
        ],
        bench: [{ catalogPlayerId: 'p27', number: '27', name: 'Bruno Henrique', photo: '' }]
      },
      away: { starters: [{ catalogPlayerId: '', number: '1', name: 'Weverton', photo: '' }], bench: [] }
    }
  };
  const catalog = {
    teams: [{ id: 'fla', playerIds: ['p11'] }],
    players: [
      { id: 'p10', name: 'Arrascaeta', number: '14', photo: 'data:geral', memberships: [{ teamId: 'fla', number: '10', photo: 'data:fla10' }] },
      { id: 'p27', name: 'Bruno Henrique', photo: '', memberships: [{ teamId: 'fla', number: '27', photo: '' }] },
      { id: 'p8', name: 'Gerson', photo: 'data:gerson', memberships: [{ teamId: 'fla', number: '8', photo: '' }] },
      { id: 'p11', name: 'Everton', photo: '', memberships: [] },
      { id: 'pX', name: 'Outro Time', photo: '', memberships: [{ teamId: 'pal', number: '5' }] }
    ]
  };
  return { game, catalog };
}

test('lista de autores: titulares, reservas e elenco do Banco sem repetir', () => {
  const { game, catalog } = scorerFixture();
  const options = plain(scorerOptions(game, catalog, 'home'));
  assert.deepEqual(options.starters.map(item => [item.key, item.number, item.name]), [['l:starters:0', '10', 'Arrascaeta'], ['l:starters:1', '9', 'Pedro']]);
  assert.deepEqual(options.bench.map(item => item.key), ['l:bench:0']);
  assert.deepEqual(options.roster.map(item => [item.key, item.number, item.name]), [['c:p8', '8', 'Gerson'], ['c:p11', '', 'Everton']]);
  assert.deepEqual(plain(scorerOptions(game, catalog, 'away')).roster, []);
});

test('foto do autor: escalação, depois vínculo do Banco, depois jogador, senão vazio', () => {
  const { game, catalog } = scorerFixture();
  assert.equal(scorerPhoto(game, catalog, 'home', { catalogPlayerId: '', number: '9', name: 'Pedro' }), 'data:pedro');
  assert.equal(scorerPhoto(game, catalog, 'home', { catalogPlayerId: 'p10', number: '10', name: 'Arrascaeta' }), 'data:fla10');
  assert.equal(scorerPhoto(game, catalog, 'home', { catalogPlayerId: 'p8', number: '8', name: 'Gerson' }), 'data:gerson');
  assert.equal(scorerPhoto(game, catalog, 'home', { catalogPlayerId: 'p27', number: '27', name: 'Bruno Henrique' }), '');
  assert.equal(scorerPhoto(game, catalog, 'away', { catalogPlayerId: '', number: '1', name: 'Weverton' }), '');
});

test('retrato traz as cores principal e secundária de cada time (para a faixinha)', () => {
  const snapshot = model3Snapshot(game());
  assert.equal(snapshot.home.primary, '#c8102e');
  assert.equal(snapshot.home.secondary, '#111111');
  const data = game();
  data.teams.away.primary = 'x';
  data.teams.away.secondary = '';
  const other = model3Snapshot(data);
  assert.equal(other.away.primary, '#1769d2');
  assert.equal(other.away.secondary, '#ffffff');
});

test('faixinha: manual com 2 ou 3 cores, senão principal e secundária do time', () => {
  const data = game();
  assert.deepEqual(plain(model3Snapshot(data).home.strip), ['#c8102e', '#111111']);
  data.teams.home.stripColors = ['#FF0000', '#000000'];
  assert.deepEqual(plain(model3Snapshot(data).home.strip), ['#ff0000', '#000000']);
  data.teams.home.stripColors = ['#7a1037', '#00613c', '#ffffff', '#123456'];
  assert.deepEqual(plain(model3Snapshot(data).home.strip), ['#7a1037', '#00613c', '#ffffff']);
  data.teams.home.stripColors = ['#ff0000', 'roxo'];
  assert.deepEqual(plain(model3Snapshot(data).home.strip), ['#c8102e', '#111111']);
});

test('cores do bloco seguem a transmissão de 2026: vermelho vivo por fora, vermelho escuro por dentro', () => {
  const near = (hex, rgb) => [1, 3, 5].every((index, k) => Math.abs(parseInt(hex.slice(index, index + 2), 16) - rgb[k]) <= 18);
  const colors = model3TeamColors('#ff1e1e', 'home');
  assert.ok(near(colors.light, [254, 55, 52]), colors.light);
  assert.ok(near(colors.dark, [135, 0, 3]), colors.dark);
});

test('acréscimo como na transmissão: relógio para no fim do tempo e o tempo corrido vai para a caixa', () => {
  const clock = (seconds, displayMode) => ({ seconds, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode });
  const snap = (period, seconds, displayMode = 'period', additionalTime = 0) => {
    const value = model3Snapshot(game({ match: { period, additionalTime, clock: clock(seconds, displayMode) } }));
    return [value.clock, value.stoppage.active, value.stoppage.elapsed, value.added];
  };
  assert.deepEqual(snap('FIRST_HALF', 45 * 60 + 8), ['45:00', true, '00:08', 0]);
  assert.deepEqual(snap('FIRST_HALF', 44 * 60 + 59, 'period', 3), ['44:59', false, '00:00', 3]);
  assert.deepEqual(snap('SECOND_HALF', 90 * 60 + 43, 'period', 3), ['45:00', true, '00:43', 3]);
  assert.deepEqual(snap('SECOND_HALF', 90 * 60 + 43, 'continuous'), ['90:00', true, '00:43', 0]);
  assert.deepEqual(snap('EXTRA_FIRST', 105 * 60 + 5, 'period'), ['15:00', true, '00:05', 0]);
  assert.deepEqual(snap('HALF_TIME', 47 * 60), [model3Snapshot(game({ match: { period: 'HALF_TIME', clock: clock(47 * 60, 'period') } })).clock, false, '00:00', 0]);
});

test('pênaltis: modo ligado só no período PENALTIES; série normal com 5 marcadores', () => {
  const normal = model3Snapshot(game());
  assert.equal(normal.penaltyMode, false);
  const data = game({ match: { period: 'PENALTIES' } });
  data.penalties = { rounds: [{ id: 'r1', home: [true, true, false, null, null], away: [true, false, true, null, null] }], activeRoundId: 'r1' };
  const value = model3Snapshot(data);
  assert.equal(value.penaltyMode, true);
  assert.equal(value.penalties.slots, 5);
  assert.deepEqual(plain(value.penalties.home), ['hit', 'hit', 'miss', null, null]);
  assert.equal(value.penalties.homeTotal, 2);
});

test('pênaltis alternados: as marcas vão aparecendo conforme as cobranças, até 5 por rodada', () => {
  const at = (home, away) => {
    const data = game({ match: { period: 'PENALTIES' } });
    data.penalties = {
      rounds: [{ id: 'r1', home: [true, true, false, true, true], away: [true, false, true, true, true] }, { id: 'r2', home, away }],
      activeRoundId: 'r2'
    };
    const { penalties } = model3Snapshot(data);
    return [penalties.slots, penalties.home.join(','), penalties.away.join(','), penalties.homeTotal, penalties.awayTotal];
  };
  assert.deepEqual(at([null, null, null, null, null], [null, null, null, null, null]), [1, ',,,,', ',,,,', 4, 4]);
  // Visitante bateu primeiro: casa ainda vazia.
  assert.deepEqual(at([null, null, null, null, null], [true, null, null, null, null]), [1, ',,,,', 'hit,,,,', 4, 5]);
  // Dupla empatada: aparece mais uma marca, vazia.
  assert.deepEqual(at([true, null, null, null, null], [true, null, null, null, null]), [2, 'hit,,,,', 'hit,,,,', 5, 5]);
  // Decidiu na 2ª: as duas duplas ficam na tela.
  assert.deepEqual(at([true, false, null, null, null], [true, true, null, null, null]), [2, 'hit,miss,,,', 'hit,hit,,,', 5, 6]);
  // Quinta dupla empatada: rodada cheia (5); a próxima vai para uma nova rodada.
  assert.deepEqual(at([true, true, true, true, true], [true, true, true, true, true]), [5, 'hit,hit,hit,hit,hit', 'hit,hit,hit,hit,hit', 9, 9]);
});

test('estatística: nome, porcentagem e personalizada', () => {
  const { model3StatSnapshot } = window.Placar;
  const data = game();
  data.stats = { corners: { home: 8, away: 0 }, possession: { home: 58, away: 42 }, custom: { name: '', home: 2, away: 1 } };
  assert.deepEqual(plain(model3StatSnapshot(data, { key: 'corners' })), { key: 'corners', label: 'ESCANTEIOS', home: '8', away: '0', percent: false });
  assert.deepEqual(plain(model3StatSnapshot(data, { key: 'possession' })), { key: 'possession', label: 'POSSE DE BOLA', home: '58%', away: '42%', percent: true });
  assert.equal(model3StatSnapshot(data, { key: 'custom' }), null);
  assert.equal(model3StatSnapshot(data, { key: 'inexistente' }), null);
  data.stats.custom.name = 'Chutes de longe';
  assert.equal(model3StatSnapshot(data, { key: 'custom' }).label, 'CHUTES DE LONGE');
  // Estatística sem valores ainda: zeros.
  assert.deepEqual(plain(model3StatSnapshot(data, { key: 'fouls' })), { key: 'fouls', label: 'FALTAS', home: '0', away: '0', percent: false });
});

test('posse completa 100', () => {
  const { possessionPair } = window.Placar;
  assert.deepEqual(plain(possessionPair(58)), { home: 58, away: 42 });
  assert.deepEqual(plain(possessionPair(120)), { home: 100, away: 0 });
  assert.deepEqual(plain(possessionPair(-5)), { home: 0, away: 100 });
});

test('cartões: textos e projetos por tipo', () => {
  const { CARD_LABELS, CARD_PROJECTS } = window.Placar;
  assert.deepEqual(plain(CARD_LABELS), { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' });
  assert.deepEqual(plain(CARD_PROJECTS), { yellow: 'cartaoAmarelo', red: 'cartaoVermelho', secondYellow: 'cartaoVermelho' });
});

test('substituição: sai = titulares; entra = reservas + elenco do Banco', () => {
  const { game, catalog } = scorerFixture();
  const options = plain(window.Placar.substitutionOptions(game, catalog, 'home'));
  assert.deepEqual(options.out.map(item => [item.slot, item.number, item.name]), [[0, '10', 'Arrascaeta'], [1, '9', 'Pedro']]);
  assert.deepEqual(options.in.map(item => [item.benchIndex, item.name]), [[0, plain(scorerOptions(game, catalog, 'home')).bench[0].name], [-1, 'Gerson'], [-1, 'Everton']]);
  assert.equal(options.in[1].catalogPlayerId, 'p8');
});

test('substituição: elenco do Banco não repete quem está na escalação (mesmo nome) nem quem já saiu', () => {
  const { game, catalog } = scorerFixture();
  const lineup = game.lineups.home;
  lineup.starters[1] = { ...lineup.starters[1], catalogPlayerId: '', name: 'GERSON' };
  lineup.subbedOff = [{ catalogPlayerId: 'p11', number: '', name: 'Everton', position: '', photo: '' }];
  const names = window.Placar.substitutionOptions(game, catalog, 'home').in.map(item => item.name);
  assert.equal(names.includes('Gerson'), false);
  assert.equal(names.includes('Everton'), false);
});

test('VAR: textos do pacote de mensagens', () => {
  assert.equal(window.Placar.VAR_KINDS.monitor, 'REVISÃO NO MONITOR');
  assert.equal(window.Placar.VAR_DECISIONS.cornerCorrected, 'ESCANTEIO CORRIGIDO');
  assert.equal(window.Placar.VAR_MOTIVES.length, 7);
  assert.ok(window.Placar.VAR_MOTIVES.includes('ERRO DE IDENTIDADE'));
});

test('apresentação: retrato com nomes, siglas, logo, rodada, estádio e cidade', () => {
  const game = {
    match: { competitionLogo: 'data:logo', round: 'Rodada 12', stadium: 'Maracanã', city: 'Rio de Janeiro' },
    teams: { home: { name: 'Flamengo', abbr: 'FLA', crest: 'data:fla', primary: '#ff1e1e' }, away: { name: '', abbr: 'COR', crest: '', primary: '#3e3c40' } }
  };
  const intro = plain(window.Placar.model3IntroSnapshot(game));
  assert.equal(intro.home.name, 'FLAMENGO');
  assert.equal(intro.home.crest, 'data:fla');
  assert.equal(intro.away.name, 'COR');
  assert.equal(intro.away.abbr, 'COR');
  assert.equal(intro.competitionLogo, 'data:logo');
  assert.deepEqual([intro.round, intro.stadium, intro.city], ['Rodada 12', 'Maracanã', 'Rio de Janeiro']);
  assert.deepEqual(intro.home.colors, plain(window.Placar.model3TeamColors('#ff1e1e', 'home')));
  const empty = plain(window.Placar.model3IntroSnapshot({ match: {}, teams: {} }));
  assert.deepEqual([empty.round, empty.stadium, empty.city, empty.competitionLogo], ['', '', '', '']);
  assert.equal(empty.home.abbr, 'CAS');
});

test('soma dos placares: agregado anterior + placar atual, no projeto da soma', () => {
  const game = { match: { aggregateHomeBase: 1, aggregateAwayBase: 2, scoreHome: 2, scoreAway: 0 }, stats: {} };
  assert.deepEqual(plain(window.Placar.model3StatSnapshot(game, { key: 'aggregate' })), { key: 'aggregate', project: 'soma', label: 'SOMA DOS PLACARES', home: '3', away: '2', percent: false });
  assert.deepEqual(plain(window.Placar.model3Aggregate({ match: {} })), { home: 0, away: 0 });
});

test('faixa do confronto do jogo: linha escolhida, ciclo e sem confronto', () => {
  const catalog = { teams: [{ id: 'a', abbr: 'AAA' }, { id: 'b', abbr: 'BBB' }], competitions: [{ id: 'copa', name: 'Copa', knockout: { enabled: true, startPhase: 'qf', thirdPlace: false, legs: { qf: 2, sf: 2, final: 1 }, ties: { qf: [{ id: 'qf_1', homeId: 'a', awayId: 'b', leg1: { home: 1, away: 2 }, leg2: null, penalties: null, winnerId: '' }] } } }] };
  const game = { match: { catalogCompetitionId: 'copa', period: 'FIRST_HALF', scoreHome: 2, scoreAway: 0 }, teams: { home: { catalogTeamId: 'b' }, away: { catalogTeamId: 'a' } }, penalties: { rounds: [] } };
  const { model3StatSnapshot } = window.Placar;
  assert.deepEqual(plain(model3StatSnapshot(game, { key: 'tie' }, catalog, 0)), { key: 'tie', label: 'IDA', home: '2', away: '1', percent: false, rows: 3 });
  assert.equal(model3StatSnapshot(game, { key: 'tie' }, catalog, 4).label, 'VOLTA', 'ciclo');
  assert.equal(model3StatSnapshot({ ...game, match: { ...game.match, catalogCompetitionId: '' } }, { key: 'tie' }, catalog, 0), null);
});
