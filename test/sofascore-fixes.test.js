'use strict';

// Correções da verificação do alimentador do SofaScore (23/10/2026):
// intervalo da prorrogação, aguardando prorrogação, vermelho do técnico, relógio real no fim e escalação atualizada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { applySofaScore, newGame, normalizeLineups } = require('../server');
const { readSofaScoreData } = require('../windows-feeder/sofascore-reader');

const url = 'https://www.sofascore.com/pt/football/match/time-a-time-b/abcDef#id:123456';
const event = (status, extra = {}) => ({
  id: 123456,
  homeTeam: { id: 1, name: 'Time A', nameCode: 'TMA' },
  awayTeam: { id: 2, name: 'Time B', nameCode: 'TMB' },
  homeScore: { current: 1, display: 1 },
  awayScore: { current: 1, display: 1 },
  status,
  tournament: { name: 'Copa' },
  time: {},
  ...extra
});
const read = (ev, incidents = []) => readSofaScoreData(null, { location: { href: url } }, { props: { pageProps: { event: ev, incidents } } });

function game(period, clockMinutes) {
  const item = newGame('game_fix', 'Teste');
  item.sofascore.url = url;
  item.sofascore.enabled = true;
  item.sofascore.lastPage = url;
  item.match.period = period;
  item.match.clock = { seconds: clockMinutes * 60, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode: 'continuous' };
  return item;
}

test('intervalo da prorrogação (código 33): não abre os pênaltis e vira INT PRORROGAÇÃO', () => {
  const payload = read(event({ code: 33, description: 'Extra time halftime', type: 'inprogress' }));
  assert.equal(payload.penaltyShootoutDetected, false, 'intervalo da prorrogação não é disputa de pênaltis');
  assert.equal(payload.period, 'Intervalo da prorrogação');
  assert.equal(payload.clock, '105:00');
  const item = game('EXTRA_FIRST', 105);
  applySofaScore({ ...payload, targetGameId: item.id }, item);
  assert.equal(item.match.period, 'EXTRA_INTERVAL');
});

test('disputa de pênaltis continua reconhecida pelos códigos 34 e 50', () => {
  assert.equal(read(event({ code: 34, description: 'Awaiting penalties', type: 'inprogress' })).penaltyShootoutDetected, true);
  assert.equal(read(event({ code: 50, description: '', type: 'inprogress' })).penaltyShootoutDetected, true);
});

test('aguardando prorrogação (código 32): pausa como intervalo, não como prorrogação rolando', () => {
  const payload = read(event({ code: 32, description: 'Awaiting extra time', type: 'inprogress' }));
  assert.equal(payload.period, 'Intervalo');
  assert.equal(payload.clock, '90:00');
  const item = game('SECOND_HALF', 94);
  applySofaScore({ ...payload, targetGameId: item.id }, item);
  assert.equal(item.match.period, 'HALF_TIME');
  assert.equal(item.match.clock.running, false);
});

test('vermelho para o técnico não conta como expulsão no placar', () => {
  const payload = read(event({ code: 7, description: '2nd half', type: 'inprogress' }), [
    { incidentType: 'card', incidentClass: 'red', isHome: true, time: 70, manager: { name: 'Técnico X' }, id: 9 },
    { incidentType: 'card', incidentClass: 'red', isHome: false, time: 75, player: { id: 5, name: 'Jogador Y' }, id: 10 }
  ]);
  assert.equal(payload.redCardsHome, 0);
  assert.equal(payload.redCardsAway, 1);
});

test('fim de jogo guarda o tempo real (mínimo 90:00, ou 120:00 depois da prorrogação)', () => {
  const ended = read(event({ code: 100, description: 'Ended', type: 'finished' }));
  const late = game('SECOND_HALF', 97);
  applySofaScore({ ...ended, targetGameId: late.id }, late);
  assert.equal(late.match.period, 'FINISHED');
  assert.equal(late.match.clock.seconds, 97 * 60, 'jogo que acabou aos 97 fica com 97:00');

  const early = game('SECOND_HALF', 88);
  applySofaScore({ ...ended, targetGameId: early.id }, early);
  assert.equal(early.match.clock.seconds, 90 * 60, 'nunca abaixo de 90:00');

  const aet = read(event({ code: 110, description: 'AET', type: 'finished' }));
  const opened = game('PRE_GAME', 0);
  applySofaScore({ ...aet, targetGameId: opened.id }, opened);
  assert.equal(opened.match.clock.seconds, 120 * 60, 'aberto depois da prorrogação: 120:00');
});

test('escalação provável é buscada de novo até a oficial ser confirmada', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'windows-feeder', 'sofascore-reader.js'), 'utf8');
  let now = 1_000_000;
  const FakeDate = class extends Date { static now() { return now; } };
  let lineupCalls = 0;
  let confirmed = false;
  let status = { code: 0, description: 'Not started', type: 'notstarted' };
  const json = body => ({ ok: true, json: async () => body });
  const win = {
    location: { href: url, hash: '#id:123456' },
    fetch: async request => {
      if (request.endsWith('/lineups')) { lineupCalls += 1; return json({ confirmed, home: { players: [] }, away: { players: [] } }); }
      if (request.endsWith('/incidents')) return json({ incidents: [] });
      if (request.endsWith('/statistics')) return json({ statistics: [] });
      return json({ event: event(status) });
    }
  };
  const context = { window: win, document: { title: '', getElementById: () => null, querySelector: () => null }, Date: FakeDate };
  win.window = win;
  win.document = context.document;
  vm.runInNewContext(source, context);
  const flush = () => new Promise(resolve => setTimeout(resolve, 10));

  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(lineupCalls, 1);
  now += 61_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(lineupCalls, 2, 'provável: busca de novo depois de 1 minuto');
  confirmed = true;
  now += 61_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(lineupCalls, 3);
  now += 61_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(lineupCalls, 3, 'oficial confirmada: não busca mais');
  // Jogo em andamento: as notas dos jogadores mudam — busca a cada minuto; no fim, uma última vez e para.
  status = { code: 7, description: '2nd half', type: 'inprogress' };
  now += 61_000; win.PlacarStudioSofaScoreReader(); await flush();
  now += 61_000; win.PlacarStudioSofaScoreReader(); await flush();
  assert.equal(lineupCalls, 4, 'em andamento: busca de novo depois de 1 minuto');
  now += 61_000; win.PlacarStudioSofaScoreReader(); await flush();
  assert.equal(lineupCalls, 5);
  status = { code: 100, description: 'Ended', type: 'finished' };
  now += 6_000; win.PlacarStudioSofaScoreReader(); await flush();
  now += 6_000; win.PlacarStudioSofaScoreReader(); await flush();
  const afterEnd = lineupCalls;
  assert.ok(afterEnd >= 6, 'depois do fim: uma última busca (notas finais)');
  now += 120_000; win.PlacarStudioSofaScoreReader(); await flush();
  assert.equal(lineupCalls, afterEnd, 'encerrado: não busca mais');
});

test('escalação chega depois de uma substituição: preenche o time e reaplica a troca (Aleñá → Hugo Novoa)', () => {
  const item = game('SECOND_HALF', 60);
  item.lineups.home.source = 'sofascore';
  item.lineups.home.subLog = [{ pairs: [{ slot: -1, benchIndex: -1,
    out: { catalogPlayerId: '', externalId: '794937', number: '10', name: 'Carles Aleñá', position: '', photo: '', captain: false, yellowCards: 0 },
    in: { catalogPlayerId: '', externalId: '1001967', number: '12', name: 'Hugo Novoa', position: '', photo: '', captain: false, yellowCards: 0 } }] }];
  item.lineups.home.subbedOff = [item.lineups.home.subLog[0].pairs[0].out];
  // Como no programa: o estado passa pela limpeza a cada salvamento (a troca pendente não pode sumir).
  item.lineups = normalizeLineups(item.lineups);
  assert.equal(item.lineups.home.subLog[0].pairs[0].slot, -1, 'troca pendente continua registrada');
  const names = ['Antonio Sivera', 'Ángel Pérez', 'Nahuel Tenaglia', 'Ville Koski', 'Nicolás Valentini', 'Abderrahman Rebbach', 'Pablo Ibáñez', 'Antonio Blanco', 'Carles Aleñá', 'Lucas Boyé', 'Mariano Díaz'];
  const numbers = ['1', '7', '14', '16', '2', '21', '19', '8', '10', '15', '9'];
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW'];
  const starters = names.map((name, i) => ({ number: numbers[i], name, position: positions[i], captain: false, yellowCards: 0, externalId: i === 8 ? '794937' : `h${i}` }));
  const bench = [{ number: '12', name: 'Hugo Novoa', position: 'BENCH', externalId: '1001967' }, { number: '13', name: 'Goleiro Reserva', position: 'BENCH', externalId: 'b2' }];
  const payload = { ...read(event({ code: 7, description: '2nd half', type: 'inprogress' })), targetGameId: item.id,
    lineups: { source: 'sofascore', home: { source: 'sofascore', formation: '5-3-2', coach: 'Quique Sánchez Flores', starters, bench }, away: null } };
  applySofaScore(payload, item);
  const lineup = item.lineups.home;
  assert.equal(lineup.starters.filter(player => player.name).length, 11, 'o time do mandante é preenchido');
  assert.equal(lineup.starters[8].name, 'Hugo Novoa', 'quem entrou ocupa o lugar de quem saiu');
  assert.ok(!lineup.starters.some(player => player.name === 'Carles Aleñá'));
  assert.ok(!lineup.bench.some(player => player.name === 'Hugo Novoa'), 'quem entrou sai do banco');
  assert.equal(lineup.subLog[0].pairs[0].slot, 8, 'a troca fica registrada como aplicada');
});
