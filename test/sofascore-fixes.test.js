'use strict';

// Correções da verificação do alimentador do SofaScore (23/10/2026):
// intervalo da prorrogação, aguardando prorrogação, vermelho do técnico, relógio real no fim e escalação atualizada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { applySofaScore, newGame } = require('../server');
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
  const json = body => ({ ok: true, json: async () => body });
  const win = {
    location: { href: url, hash: '#id:123456' },
    fetch: async request => {
      if (request.endsWith('/lineups')) { lineupCalls += 1; return json({ confirmed, home: { players: [] }, away: { players: [] } }); }
      if (request.endsWith('/incidents')) return json({ incidents: [] });
      if (request.endsWith('/statistics')) return json({ statistics: [] });
      return json({ event: event({ code: 0, description: 'Not started', type: 'notstarted' }) });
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
});
