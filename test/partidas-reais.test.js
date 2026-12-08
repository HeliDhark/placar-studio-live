'use strict';

// Aba Jogos: partidas reais das competições (rodada do SofaScore, jogos digitados e copas) para preencher as artes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Infinity });
['common.js', 'standings.js', 'knockout.js', 'round-feed.js', 'real-games.js'].forEach(file => vm.runInContext(fs.readFileSync(path.join(root, 'public/js', file), 'utf8'), context, { filename: file }));
const R = window.PlacarRealGames;
const at = (day, hour) => new Date(2026, 11, day, hour).getTime() / 1000;
const team = (id, name) => ({ id, name, abbr: name.slice(0, 3).toUpperCase() });
const state = (extra = {}) => ({
  catalog: { teams: [team('fla', 'Flamengo'), team('pal', 'Palmeiras'), team('cru', 'Cruzeiro'), team('gre', 'Grêmio')], competitions: [{ id: 'br', name: 'Campeonato Brasileiro', format: {} }, ...(extra.competitions || [])] },
  visual: { liveRounds: { br: { games: [], feed: { round: 38, games: [
    { homeId: 'fla', awayId: 'pal', status: 'finished', homeScore: 2, awayScore: 1, startAt: at(1, 16) },
    { homeId: 'cru', awayId: 'gre', status: 'pending', startAt: at(3, 18) },
    { homeId: 'pal', awayId: 'cru', status: 'pending', startAt: at(2, 16) },
    { homeId: 'gre', awayId: 'fla', status: 'live', homeScore: 1, awayScore: 0, startAt: at(1, 20) },
    { homeId: '', awayId: 'fla', homeName: 'Fora do Banco', status: 'pending' }
  ] } }, ...(extra.rounds || {}) } }
});

test('lista: ao vivo, próximos por data e encerrados; time fora do Banco não entra', () => {
  const list = R.list(state());
  assert.deepEqual([...list].map(item => item.status), ['live', 'pending', 'pending', 'finished']);
  assert.equal(list[1].home.name, 'Palmeiras');
  assert.equal(list[1].stage, '38ª rodada');
  assert.match(R.label(list[0]), /^Grêmio x Flamengo · 1 x 0, ao vivo$/);
  assert.match(R.label(list[3]), /2 x 1, encerrado$/);
});

test('próximos: só os que ainda vão acontecer, no máximo quatro', () => {
  assert.deepEqual([...R.upcoming(state(), 'br')].map(item => item.home.name), ['Palmeiras', 'Cruzeiro']);
  assert.equal(R.upcoming(state(), 'br', 1).length, 1);
  assert.equal(R.upcoming(state(), 'outra').length, 0);
});

test('jogos digitados valem quando não há rodada do SofaScore', () => {
  const list = R.list(state({ competitions: [{ id: 'gols', name: 'Copa do Gols', format: {} }], rounds: { gols: { games: [{ homeId: 'fla', awayId: 'cru', status: 'pending' }] } } }));
  const typed = [...list].filter(item => item.competitionId === 'gols');
  assert.equal(typed.length, 1);
  assert.match(R.label(typed[0]), /sem horário/);
});

test('copa: o próximo jogo do confronto aberto; na volta o mando inverte', () => {
  const tie = (id, extra) => ({ id, homeId: 'gre', awayId: 'pal', leg1: null, leg2: null, penalties: null, winnerId: '', startAt: at(6, 16), nextLeg: 1, ...extra });
  const cup = (legs, value) => state({ competitions: [{ id: 'cb', name: 'Copa do Brasil', format: {}, participantIds: ['gre', 'pal'], knockout: { enabled: true, startPhase: 'final', legs: { final: legs }, thirdPlace: false, ties: { final: [value] } } }] });
  const pick = value => [...R.list(value)].filter(item => item.competitionId === 'cb');
  const single = pick(cup(1, tie('f')));
  assert.equal(single.length, 1);
  assert.equal(single[0].home.name, 'Grêmio');
  assert.equal(single[0].stage, 'Final');
  const back = pick(cup(2, tie('f', { leg1: { home: 1, away: 0 }, nextLeg: 2 })));
  assert.equal(back[0].home.name, 'Palmeiras');
  assert.equal(back[0].stage, 'Final · volta');
  const mixed = cup(1, tie('f'));
  mixed.catalog.competitions[1].matches = [{ id: 'liga', round: 1, homeId: 'gre', awayId: 'pal', startAt: at(1, 16), status: 'finished', homeScore: 0, awayScore: 0 }];
  assert.deepEqual(pick(mixed).map(row => row.stage), ['Final', '1ª rodada']);
});

test('copa no Preparar jogo: confronto já decidido continua na lista como encerrado; o aberto, como próximo', () => {
  const base = { leg1: null, leg2: null, penalties: null, winnerId: '' };
  const data = state({ competitions: [{ id: 'cb', name: 'Copa do Brasil', format: {}, participantIds: ['gre', 'pal', 'fla', 'cru'], knockout: { enabled: true, startPhase: 'sf', legs: { sf: 1, final: 2 }, thirdPlace: false, ties: { sf: [
    { ...base, id: 's1', homeId: 'gre', awayId: 'pal', winnerId: 'pal', leg1At: at(7, 18) },
    { ...base, id: 's2', homeId: 'fla', awayId: 'cru', leg1: { home: 2, away: 1 }, leg1At: at(7, 20) }
  ], final: [{ ...base, id: 'f1', leg1: { home: 1, away: 1 }, leg1At: at(9, 16), leg2At: at(12, 16) }] } } }] });
  const rows = [...R.prepareFixtures(data, data.catalog.competitions[1])];
  const row = (home, away) => rows.find(item => item.home.id === home && item.away.id === away);
  assert.equal(rows.length, 4, rows.map(item => item.stage + ' ' + item.home.id + 'x' + item.away.id).join(' | '));
  assert.deepEqual([row('gre', 'pal').status, row('gre', 'pal').startAt, row('gre', 'pal').stage], ['finished', at(7, 18), 'Semifinal'], 'vencedor escolhido à mão, sem placar');
  assert.deepEqual([row('fla', 'cru').status, [...row('fla', 'cru').score]], ['finished', [2, 1]]);
  // Final em ida e volta (Palmeiras × Flamengo): a ida jogada como encerrada, a volta (mando invertido) como próxima.
  assert.deepEqual([row('pal', 'fla').status, row('pal', 'fla').stage, [...row('pal', 'fla').score]], ['finished', 'Final · ida', [1, 1]]);
  assert.deepEqual([row('fla', 'pal').status, row('fla', 'pal').stage, row('fla', 'pal').startAt], ['pending', 'Final · volta', at(12, 16)]);
  assert.equal(new Set(rows.map(item => item.key)).size, 4);
  assert.deepEqual(JSON.parse(row('fla', 'pal').key), ['cb', 'final', 'final_1', 2], 'a chave do jogo aberto não muda');
  assert.deepEqual([...R.upcoming(data, 'cb')].map(item => item.home.id), ['fla'], 'próximos jogos: só o que falta');
});

test('data curta e comprida', () => {
  assert.match(R.whenShort(at(6, 16)), /^Dom 06\/12 · 16:00$/);
  assert.match(R.whenLong(at(6, 16)), /^Domingo, 06\/12 - 16:00$/);
  assert.equal(R.whenShort(0), '');
});

test('Preparar jogo também aceita rodadas de cadastros antigos do Banco e preserva o mando', () => {
  const s = state();
  const c = s.catalog.competitions[0];
  c.round = { games: [{ id: 'antigo', round: 7, homeId: 'pal', awayId: 'fla', status: 'pending' }] };
  const rows = R.prepareFixtures(s, c);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].home.id, rows[0].away.id, rows[0].stage], ['pal', 'fla', '7ª rodada']);
});

test('partidas do Banco aparecem por rodada e grupo mesmo com a tabela no modo manual', () => {
  const data = state({ rounds: { br: {} } });
  const competition = data.catalog.competitions[0];
  competition.format.groups = [{ id: 'g', name: 'Grupo A' }];
  const match = { id: 'ida', groupId: 'g', round: 1, homeId: 'fla', awayId: 'pal', status: 'finished', homeScore: 0, awayScore: 2 };
  competition.matches = [match, { ...match, id: 'volta', round: 2, homeId: 'pal', awayId: 'fla', status: 'pending', startAt: at(6, 16) },
    { ...match, id: 'cancelado', round: 3, status: 'notPlayed' }];
  const rows = R.list(data);
  assert.equal(rows.length, 3);
  assert.match(R.label(rows.find(row => row.status === 'finished')), /0 x 2, encerrado/);
  assert.match(R.label(rows.find(row => row.status === 'notPlayed')), /não realizado/i);
  assert.deepEqual([...R.upcoming(data, 'br')].map(row => [row.home.id, row.stage]), [['pal', '2ª rodada · Grupo A']]);
  assert.equal(new Set(rows.map(row => row.key)).size, 3);
});

test('Banco e edição coexistem sem repetir evento, ida ou volta, e preservam eventos distintos', () => {
  const data = state({ rounds: { br: {} } });
  const competition = data.catalog.competitions[0];
  competition.sofaSeason = { tournamentId: '123', id: '2026' };
  const calendarGame = (eventId, round, homeName, awayName) => ({ eventId, round, homeName, awayName, status: 'pending', startAt: at(round, 16) });
  data.visual.liveRounds.br.calendar = { tournamentId: '123', seasonId: '2026', games: [
    calendarGame('e1', 1, 'Flamengo', 'Palmeiras'), calendarGame('e2', 2, 'Palmeiras', 'Flamengo'),
    calendarGame('e3', 3, 'Flamengo', 'Palmeiras'), calendarGame('e4', 4, 'Cruzeiro', 'Grêmio')
  ] };
  const match = { round: 1, groupId: 'main', homeId: 'fla', awayId: 'pal', status: 'finished', homeScore: 2, awayScore: 0, source: 'manual' };
  competition.matches = [
    { ...match, id: 'vinculado', eventId: 'e1' },
    { ...match, id: 'volta', round: 2, homeId: 'pal', awayId: 'fla', status: 'notPlayed' },
    { ...match, id: 'outro', round: 3, eventId: 'e5' },
    { ...match, id: 'novo', round: 5, status: 'pending' }
  ];
  const rows = R.list(data);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map(row => row.key)).size, rows.length);
  assert.deepEqual([...R.upcoming(data, 'br')].map(row => row.stage), ['3ª rodada', '4ª rodada', '5ª rodada']);
  assert.equal(rows.filter(row => row.status === 'finished').length, 2);
});

test('o placar ao vivo continua disponível quando o jogo cadastrado ainda está por jogar', () => {
  const data = state();
  data.catalog.competitions[0].matches = [{ id: 'm', round: 38, homeId: 'gre', awayId: 'fla', status: 'pending' }];
  const rows = R.list(data);
  assert.equal(rows.length, 4);
  assert.match(R.label(rows.find(item => item.status === 'live')), /1 x 0, ao vivo/);
  assert.equal(R.upcoming(data, 'br').length, 2);
});

test('painel: rodada na aba Jogos, prévia com escolha, e "Outro jogo" abre os campos', () => {
  const html = fs.readFileSync(path.join(root, 'public/control.html'), 'utf8');
  const card = html.slice(html.indexOf('live-round-card'), html.indexOf('Próximo jogo no centro'));
  ['roundCompetition', 'tableRoundGames', 'roundShowButton', 'tableCloseRound', 'tableFeedToggle'].forEach(id => assert.ok(card.includes(`id="${id}"`), id));
  ['tableRoundGames', 'roundShowButton', 'tableAddGame'].forEach(id => assert.equal(html.split(`id="${id}"`).length, 2, id));
  assert.match(html, /id="livePreviewScene"/);
  assert.doesNotMatch(html, /<span class="eyebrow">MODELO 3<\/span>/);
  const live = fs.readFileSync(path.join(root, 'public/js/live.js'), 'utf8');
  assert.match(live, /\$\$\('\.result-other'\)\.forEach/);
});
