'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const srv = require(path.join(root, 'server'));

function loadSportvRoundRules() {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'real-games.js'), 'utf8'), ctx, { filename: 'real-games.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'sportv-round.js'), 'utf8'), ctx, { filename: 'sportv-round.js' });
  return window.PlacarSportvRoundRules;
}

test('sportvRoundView mostra estádio, cidade e dia/hora manual em TODOS os jogos da rodada (não só o jogo atual)', () => {
  const { sportvRoundView } = loadSportvRoundRules();
  const catalog = {
    competitions: [{ id: 'c1', name: 'Copa Manual' }],
    teams: [
      { id: 't1', name: 'Flamengo', city: 'Rio de Janeiro', stadium: 'Maracanã' },
      { id: 't2', name: 'Palmeiras', city: 'São Paulo' },
      { id: 't3', name: 'São Paulo', city: 'São Paulo' },
      { id: 't4', name: 'Corinthians', city: 'São Paulo' }
    ]
  };
  const liveRounds = {
    c1: {
      games: [
        { id: 'g1', homeId: 't1', awayId: 't2', homeScore: 2, awayScore: 1, status: 'live' },
        { id: 'g2', homeId: 't3', awayId: 't4', homeScore: 0, awayScore: 0, status: 'pending', whenLabel: 'Hoje · 18:30', stadium: 'Morumbis', city: 'São Paulo' }
      ]
    }
  };
  const activeGame = {
    teams: { home: { catalogTeamId: 't1' }, away: { catalogTeamId: 't2' } },
    match: { stadium: 'Maracanã', city: 'Rio de Janeiro' }
  };

  const view = JSON.parse(JSON.stringify(sportvRoundView(catalog, liveRounds, 'c1', activeGame, Date.now(), ['assets/sportv-logo.png'])));
  assert.equal(view.cards.length, 2);
  // Jogo atual (mine)
  assert.deepEqual(view.cards[0].place, ['MARACANÃ', 'RIO DE JANEIRO']);
  assert.deepEqual(view.cards[0].logos, ['assets/sportv-logo.png']);
  // Outro jogo da rodada (não é o jogo atual) também exibe estádio, cidade e horário manual
  assert.deepEqual(view.cards[1].place, ['MORUMBIS', 'SÃO PAULO']);
  assert.equal(view.cards[1].when, 'HOJE');
  assert.equal(view.cards[1].hour, '18:30');
  assert.deepEqual(view.cards[1].logos, []);
});

test('server normaliza estádio/cidade/whenLabel na rodada e logos em roundShow', () => {
  const rounds = srv.normalizeLiveRounds({
    c1: {
      games: [
        { id: 'g1', homeId: 't1', awayId: 't2', status: 'pending', stadium: 'Mineirão', city: 'Belo Horizonte', whenLabel: 'Domingo · 16:00' }
      ]
    }
  });
  assert.equal(rounds.c1.games[0].stadium, 'Mineirão');
  assert.equal(rounds.c1.games[0].city, 'Belo Horizonte');
  assert.equal(rounds.c1.games[0].whenLabel, 'Domingo · 16:00');

  const st = { visual: { roundShow: { id: 10, action: 'show', competitionId: 'c1', logos: 'none', seconds: 12, fixed: false } } };
  srv.migrateState(st);
  assert.equal(st.visual.roundShow.logos, 'none');

  // Estado antigo sem logos herda 'inherit'
  const old = { visual: { roundShow: { id: 11, action: 'show', competitionId: 'c1' } } };
  srv.migrateState(old);
  assert.equal(old.visual.roundShow.logos, 'inherit');
});

test('PlacarGeoTickerRules.tickerView aceita jogos manuais da rodada (sem SofaScore) e whenLabel', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'geo-ticker.js'), 'utf8'), ctx, { filename: 'geo-ticker.js' });
  const catalog = {
    competitions: [{ id: 'c1', name: 'Copa Manual' }],
    teams: [
      { id: 't1', abbr: 'FLA', name: 'Flamengo' },
      { id: 't2', abbr: 'PAL', name: 'Palmeiras' },
      { id: 't3', abbr: 'SAO', name: 'São Paulo' },
      { id: 't4', abbr: 'COR', name: 'Corinthians' }
    ]
  };
  const liveRounds = {
    c1: {
      games: [
        { id: 'g1', homeId: 't1', awayId: 't2', homeScore: 2, awayScore: 1, status: 'live' },
        { id: 'g2', homeId: 't3', awayId: 't4', homeScore: 0, awayScore: 0, status: 'pending', whenLabel: 'Hoje · 18:30' }
      ]
    }
  };
  const activeGame = { teams: { home: { catalogTeamId: 't1' }, away: { catalogTeamId: 't2' } } };
  const view = JSON.parse(JSON.stringify(window.PlacarGeoTickerRules.tickerView(catalog, liveRounds, 'c1', activeGame)));
  assert.equal(view.head, 'COPA MANUAL');
  assert.equal(view.games.length, 1);
  assert.equal(view.games[0].home.abbr, 'SAO');
  assert.equal(view.games[0].away.abbr, 'COR');
  assert.equal(view.games[0].tag, 'HOJE · 18:30');
});

test('PlacarSportvMoreRules.nextPiece pagina Próximos jogos de 3 em 3 (até 16 jogos)', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'tv-texts.js'), 'utf8'), ctx, { filename: 'tv-texts.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'tv-promo.js'), 'utf8'), ctx, { filename: 'tv-promo.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'tv-next.js'), 'utf8'), ctx, { filename: 'tv-next.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'sportv-more.js'), 'utf8'), ctx, { filename: 'sportv-more.js' });

  const catalog = {
    teams: Array.from({ length: 14 }, (_, i) => ({ id: `t${i + 1}`, name: `Time ${i + 1}`, abbr: `T${i + 1}` }))
  };
  const games = Array.from({ length: 7 }, (_, i) => ({ homeId: `t${i * 2 + 1}`, awayId: `t${i * 2 + 2}`, when: `Qua 1${i}:00` }));
  const req = { title: 'Premier League', perPage: 3, games };

  const p0 = JSON.parse(JSON.stringify(window.PlacarSportvMoreRules.nextPiece(req, catalog, 0)));
  const p1 = JSON.parse(JSON.stringify(window.PlacarSportvMoreRules.nextPiece(req, catalog, 1)));
  const p2 = JSON.parse(JSON.stringify(window.PlacarSportvMoreRules.nextPiece(req, catalog, 2)));

  assert.equal(p0.pages, 3);
  assert.equal(p0.games.length, 3);
  assert.equal(p1.games.length, 3);
  assert.equal(p2.games.length, 1);
  assert.equal(p1.games[0].home.name, 'TIME 7');
  assert.equal(p2.games[0].home.name, 'TIME 13');
});

test('SporTV Fim de Jogo mantém um gol por linha (um em cima do outro) sem cortar goleadas com 8 gols', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'sportv-gcs.js'), 'utf8'), ctx, { filename: 'sportv-gcs.js' });

  const game = {
    id: 'g1',
    teams: { home: { name: 'Coventry City' }, away: { name: 'Ipswich Town' } },
    match: { period: 'FINISHED', scoreHome: 8, scoreAway: 0 },
    sofascore: {
      goalList: [
        { side: 'home', number: '23', name: 'Brandon Thomas-Asante', minute: '12' },
        { side: 'home', number: '23', name: 'Brandon Thomas-Asante', minute: '42' },
        { side: 'home', number: '9', name: 'Jogador 2', minute: '50' },
        { side: 'home', number: '10', name: 'Jogador 3', minute: '55' },
        { side: 'home', number: '11', name: 'Jogador 4', minute: '60' },
        { side: 'home', number: '7', name: 'Jogador 5', minute: '70' },
        { side: 'home', number: '8', name: 'Jogador 6', minute: '80' },
        { side: 'home', number: '14', name: 'Jogador 7', minute: '88' }
      ]
    }
  };
  const view = JSON.parse(JSON.stringify(window.PlacarSportvGcRules.resultView(game, [])));
  // Gols por tempo (1.0.182): um gol por linha, o mais recente em cima, minuto à parte.
  assert.equal(view.rows.length, 8);
  assert.deepEqual([view.rows[0].name, view.rows[0].minute], ['14 Jogador 7', "88'"]);
  assert.deepEqual([view.rows[6].name, view.rows[6].minute], ['23 Brandon Thomas-Asante', "42'"]);
  assert.deepEqual([view.rows[7].name, view.rows[7].minute], ['23 Brandon Thomas-Asante', "12'"]);
});

test('Tabelas: highlightTeams=false desliga o destaque dos times do jogo no snapshot e nas colunas SporTV', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'standings.js'), 'utf8'), ctx, { filename: 'standings.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'sportv-screens.js'), 'utf8'), ctx, { filename: 'sportv-screens.js' });

  const catalog = {
    teams: [
      { id: 't1', name: 'Flamengo', abbr: 'FLA' },
      { id: 't2', name: 'Palmeiras', abbr: 'PAL' }
    ],
    competitions: [{
      id: 'c1', name: 'Brasileirão', participantIds: ['t1', 't2'],
      standings: { main: [{ teamId: 't1', w: 2, d: 0, l: 0, gf: 4, ga: 1 }, { teamId: 't2', w: 1, d: 0, l: 1, gf: 2, ga: 2 }] }
    }]
  };
  const game = { match: { catalogCompetitionId: 'c1' }, teams: { home: { catalogTeamId: 't1' }, away: { catalogTeamId: 't2' } } };
  const on = window.PlacarStandings.tableSnapshot(catalog, { competitionId: 'c1', kind: 'full', mode: 'all', highlightTeams: true }, game, {}, { detail: true });
  const off = window.PlacarStandings.tableSnapshot(catalog, { competitionId: 'c1', kind: 'full', mode: 'all', highlightTeams: false }, game, {}, { detail: true });

  assert.equal(on.pages[0][0].inGame, true);
  assert.equal(off.pages[0][0].inGame, false);
  const colsOn = window.PlacarSportvScreenRules.columnsView(on, game, 'Brasileirão', 2026);
  const colsOff = window.PlacarSportvScreenRules.columnsView(off, game, 'Brasileirão', 2026);
  assert.equal(colsOn.columns[0][0].playing, true);
  assert.equal(colsOff.columns[0][0].playing, false);
});

test('Sequência de períodos respeita tiebreakMode (none, penalties, extra_penalties) e rótulos cabem no placar', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'common.js'), 'utf8'), ctx, { filename: 'common.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'control-rules.js'), 'utf8'), ctx, { filename: 'control-rules.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', 'overlay-sportv.js'), 'utf8'), ctx, { filename: 'overlay-sportv.js' });

  const R = window.PlacarRules;
  assert.equal(R.periodStepPatch({ period: 'SECOND_HALF', tiebreakMode: 'none' }, 1).period, 'FINISHED');
  assert.equal(R.periodStepPatch({ period: 'SECOND_HALF', tiebreakMode: 'penalties' }, 1).period, 'REG_END');
  assert.equal(R.periodStepPatch({ period: 'REG_END', tiebreakMode: 'penalties' }, 1).period, 'PENALTY_WAIT');
  assert.equal(R.periodStepPatch({ period: 'SECOND_HALF', tiebreakMode: 'extra_penalties' }, 1).period, 'REG_END');
  assert.equal(R.periodStepPatch({ period: 'REG_END', tiebreakMode: 'extra_penalties' }, 1).period, 'EXTRA_FIRST');
  assert.equal(R.periodStepPatch({ period: 'EXTRA_SECOND', tiebreakMode: 'extra_penalties' }, 1).period, 'EXTRA_END');
  assert.equal(R.periodStepPatch({ period: 'EXTRA_END', tiebreakMode: 'extra_penalties' }, 1).period, 'PENALTY_WAIT');

  const regClock = window.PlacarSportvRules.clockView({ text: 'FIM 2T' });
  const extClock = window.PlacarSportvRules.clockView({ text: 'FIM PR' });
  assert.equal(regClock.text, 'FIM 2ºT');
  assert.equal(extClock.text, 'FIM PRORR.');
});

test('Local da partida: Banco › Jogos, Próximo no centro e Próximos jogos propagam estádio e cidade até as artes', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON, parseInt, parseFloat, RegExp, encodeURIComponent, Infinity });
  for (const file of ['common', 'real-games', 'tv-texts', 'tv-next', 'sportv-texts', 'sportv-more', 'soma-views']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', `${file}.js`), 'utf8'), ctx, { filename: `${file}.js` });
  }
  window.PlacarSomaRules = { teamGradient: c => c };

  const catalog = {
    teams: [
      { id: 't1', name: 'São Paulo', abbr: 'SAO', stadium: 'Morumbis', city: 'São Paulo' },
      { id: 't2', name: 'Vasco da Gama', abbr: 'VAS', stadium: 'São Januário', city: 'Rio de Janeiro' },
      { id: 't3', name: 'Flamengo', abbr: 'FLA', stadium: 'Maracanã', city: 'Rio de Janeiro' }
    ],
    competitions: [{
      id: 'c1', name: 'Copa Doe Gols', participantIds: ['t1', 't2', 't3'],
      matches: [
        { id: 'm1', groupId: 'main', round: 1, homeId: 't1', awayId: 't2', status: 'pending', startAt: 1800000000, stadium: 'Brinco de Ouro', city: 'Campinas', source: 'manual', eventId: '' },
        { id: 'm2', groupId: 'main', round: 1, homeId: 't3', awayId: 't2', status: 'pending', startAt: 1800003600, source: 'manual', eventId: '' }
      ]
    }]
  };

  const entries = JSON.parse(JSON.stringify(window.PlacarRealGames.list({ catalog, visual: {} })));
  assert.equal(entries.length, 2);
  // Partida com estádio próprio mantém o estádio digitado; sem estádio puxa do mandante.
  assert.equal(entries[0].stadium, 'Brinco de Ouro');
  assert.equal(entries[0].city, 'Campinas');
  assert.equal(entries[1].stadium, 'Maracanã');
  assert.equal(entries[1].city, 'Rio de Janeiro');

  const muReq = { homeId: 't1', awayId: 't2', top: 'Copa Doe Gols - 1ª rodada', stadium: entries[0].stadium, city: entries[0].city, bottomMode: 'when', when: 'Domingo · 16:00' };
  const sptvMu = JSON.parse(JSON.stringify(window.PlacarSportvTextRules.matchupView(muReq, { match: {} }, catalog)));
  assert.deepEqual(sptvMu.title, ['COPA DOE GOLS - 1ª RODADA', 'BRINCO DE OURO, CAMPINAS']);
  assert.equal(sptvMu.bottom, 'DOMINGO · 16:00');
  const somaMu = JSON.parse(JSON.stringify(window.PlacarSomaViews.matchupView(muReq, catalog)));
  assert.match(somaMu.note, /BRINCO DE OURO, CAMPINAS/);

  const nextReq = {
    title: 'Copa Doe Gols',
    perPage: 3,
    games: [
      { homeId: 't1', awayId: 't2', when: 'Dom 16:00', place: 'Brinco de Ouro, Campinas' },
      { homeId: 't3', awayId: 't2', when: 'Dom 18:30', place: 'Maracanã, Rio de Janeiro' }
    ]
  };
  const nextPiece = JSON.parse(JSON.stringify(window.PlacarSportvMoreRules.nextPiece(nextReq, catalog, 0)));
  assert.equal(nextPiece.games[0].place, 'BRINCO DE OURO, CAMPINAS');
  assert.equal(nextPiece.games[1].place, 'MARACANÃ, RIO DE JANEIRO');
  const somaNext = JSON.parse(JSON.stringify(window.PlacarSomaViews.nextView(nextReq, catalog)));
  assert.match(somaNext.games[0].when, /BRINCO DE OURO, CAMPINAS/);
});

test('Rodada manual do Banco aparece sozinha nos overlays e aceita edição ao vivo sem fechar a rodada', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON });
  for (const file of ['common', 'real-games', 'sportv-round', 'geo-round', 'tv-round', 'geo-ticker']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', `${file}.js`), 'utf8'), ctx, { filename: `${file}.js` });
  }
  const catalog = {
    teams: [
      { id: 't1', name: 'São Paulo', abbr: 'SAO', stadium: 'Morumbis', city: 'São Paulo' },
      { id: 't2', name: 'Vasco', abbr: 'VAS', stadium: 'São Januário', city: 'Rio' },
      { id: 't3', name: 'Flamengo', abbr: 'FLA', stadium: 'Maracanã', city: 'Rio' },
      { id: 't4', name: 'Palmeiras', abbr: 'PAL', stadium: 'Allianz', city: 'São Paulo' }
    ],
    competitions: [{
      id: 'c_man',
      name: 'Copa Doe Gols',
      participantIds: ['t1', 't2', 't3', 't4'],
      tableMode: 'matches',
      matches: [
        { id: 'm1', groupId: 'main', round: 1, homeId: 't1', awayId: 't2', status: 'finished', homeScore: 2, awayScore: 1, startAt: 1800000000, source: 'manual', eventId: '' },
        { id: 'm2', groupId: 'main', round: 1, homeId: 't3', awayId: 't4', status: 'pending', homeScore: null, awayScore: null, startAt: 1800003600, source: 'manual', eventId: '' },
        { id: 'm3', groupId: 'main', round: 2, homeId: 't2', awayId: 't3', status: 'pending', homeScore: null, awayScore: null, startAt: 1800086400, source: 'manual', eventId: '' }
      ]
    }]
  };

  // Mesmo com liveRounds vazio, a 1ª rodada (que ainda tem jogo pendente) aparece inteira (encerrado + agendado)!
  const sptv1 = JSON.parse(JSON.stringify(window.PlacarSportvRoundRules.sportvRoundView(catalog, {}, 'c_man', {}, 1800000000 * 1000)));
  assert.equal(sptv1.round, '1ª RODADA');
  assert.equal(sptv1.cards.length, 2);
  assert.deepEqual(sptv1.cards[0].score, [2, 1]);
  assert.equal(sptv1.cards[1].score, null);

  // Selecionando a 2ª rodada em liveRounds[id].selectedRound, muda para a 2ª rodada:
  const geo2 = JSON.parse(JSON.stringify(window.PlacarGeoRoundRules.geoRoundView(catalog, { c_man: { games: [], selectedRound: 2 } }, 'c_man', {})));
  assert.match(geo2.head, /RODADA 2/);
  assert.equal(geo2.pages[0].length, 1);

  // Editando m2 ao vivo em live.games sem fechar a rodada: ambos m1 e m2 continuam visíveis com o placar atualizado!
  const tvLive = JSON.parse(JSON.stringify(window.PlacarTvRoundRules.tvRoundView(catalog, {
    c_man: { games: [{ id: 'm2', groupId: 'main', round: 1, homeId: 't3', awayId: 't4', homeScore: 3, awayScore: 2, status: 'live' }] }
  }, 'c_man', {}, 1800000000 * 1000)));
  assert.equal(tvLive.pages[0].length, 2);
  assert.equal(tvLive.pages[0][1].homeScore, 3);
  assert.equal(tvLive.pages[0][1].state, 'live');
});

test('Jogo de 1 tempo único, regras na competição/mata-mata e botão único Fixar/Retirar no Stream Deck', () => {
  const window = {};
  const ctx = vm.createContext({ window, Math, Date, Number, String, Object, Array, Set, Map, JSON, URL });
  for (const file of ['common', 'control-rules', 'catalog-apply', 'overlay-linha', 'overlay-geometrico', 'overlay-sportv']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', `${file}.js`), 'utf8'), ctx, { filename: `${file}.js` });
  }

  // 1) Jogo de 1 tempo único + desempate por pênaltis
  const comp = { id: 'c_fut7', name: 'Copa 1 Tempo', logo: '', playersPerSide: 7, halves: 1, halfMinutes: 25, extraMinutes: 10, tiebreakMode: 'penalties' };
  const game = { id: 'g1', match: { period: 'PRE_GAME', clock: { seconds: 754, running: false, mode: 'countup' } }, teams: { home: {}, away: {} }, lineups: { home: { starters: [], bench: [] }, away: { starters: [], bench: [] } } };
  window.PlacarCatalogApply.applyCompetitionToGame(comp, game);
  assert.equal(game.match.halves, 1);
  assert.equal(game.match.halfMinutes, 25);
  assert.equal(game.match.tiebreakMode, 'penalties');
  assert.deepEqual(JSON.parse(JSON.stringify(window.PlacarRules.periodOrderFor(game.match))), ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'REG_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED']);
  assert.equal(window.Placar.periodLabelFor('FIRST_HALF', game.match), 'TEMPO ÚNICO');

  game.match.period = 'FIRST_HALF';
  const snapPlay = JSON.parse(JSON.stringify(window.PlacarSportvRules.sportvSnapshot(game, 0)));
  assert.equal(snapPlay.clock.text, '12:34');
  game.match.period = 'REG_END';
  const snapEnd = JSON.parse(JSON.stringify(window.PlacarSportvRules.sportvSnapshot(game, 0)));
  assert.equal(snapEnd.clock.text, 'FIM TEMPO');

  // 2) Stream Deck: mesmo botão fixa no 1º toque e retira no 2º toque
  const botoes = require(path.join(root, 'botoes'));
  const loaded = botoes.panelRules(root);
  const cmd = botoes.COMMANDS.find(c => c.id === 'arte-table');
  const st = {
    games: { activeId: 'g1', items: [{ id: 'g1', match: { catalogCompetitionId: 'c_fut7', clock: {} } }] },
    visual: { scoreboardVisible: true, tableShow: { id: 0, action: 'hide' } }
  };
  const press1 = botoes.patchFor(cmd, st, { ...loaded, onAir: [], now: 1000, pinToggle: true });
  assert.equal(press1.patch.visual.tableShow.action, 'show');
  assert.equal(press1.patch.visual.tableShow.fixed, true);
  assert.equal(press1.patch.visual.tableShow.competitionId, 'c_fut7');

  st.visual.tableShow = press1.patch.visual.tableShow;
  const press2 = botoes.patchFor(cmd, st, { ...loaded, onAir: [], now: 2000, pinToggle: true });
  assert.deepEqual(press2.patch.visual.tableShow, { id: 2000, action: 'hide' });
});
