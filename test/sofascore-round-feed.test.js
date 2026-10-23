'use strict';

// Leitor do SofaScore: jogos da rodada da competição do jogo da transmissão (exemplo real: LaLiga 26/27, rodada 10).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sofascore-round-laliga.json'), 'utf8'));
const { extractRoundFeed } = require('../windows-feeder/sofascore-reader');
const plain = value => JSON.parse(JSON.stringify(value));

test('rodada: competição, temporada, número e os 10 jogos com placar e situação', () => {
  const feed = plain(extractRoundFeed(fixture.event, fixture.roundEvents));
  assert.deepEqual([feed.tournamentId, feed.seasonId, feed.round, feed.games.length], ['8', '97268', 10, 10]);
  const alaves = feed.games.find(game => game.homeName === 'Deportivo Alavés');
  assert.deepEqual([alaves.eventId, alaves.status, alaves.homeScore, alaves.awayScore, alaves.homeAbbr, alaves.awayAbbr], ['16421077', 'finished', 1, 1, 'ALA', 'MCF']);
  assert.equal(alaves.homeExternalId, String(fixture.roundEvents.events[0].homeTeam.id));
  assert.ok(alaves.homeColors && alaves.homeColors.primary, 'cores do time');
  const classico = feed.games.find(game => game.homeAbbr === 'BAR');
  assert.deepEqual([classico.status, classico.homeScore, classico.awayScore], ['pending', 0, 0]);
});

test('rodada: jogo ao vivo com minuto; adiado fica de fora; sem número de rodada não há leitura', () => {
  const events = JSON.parse(JSON.stringify(fixture.roundEvents.events));
  const now = 1_800_000_000_000;
  events[1].status = { code: 7, description: '2nd half', type: 'inprogress' };
  events[1].homeScore = { current: 2 };
  events[1].awayScore = { current: 1 };
  events[1].time = { initial: 2700, currentPeriodStartTimestamp: now / 1000 - 600 };
  events[2].status = { code: 60, description: 'Postponed', type: 'postponed' };
  const feed = plain(extractRoundFeed(fixture.event, { events }, now));
  assert.equal(feed.games.length, 9, 'adiado sai');
  const live = feed.games.find(game => game.eventId === String(events[1].id));
  assert.deepEqual([live.status, live.homeScore, live.awayScore, live.minute], ['live', 2, 1, 55]);
  const friendly = { ...fixture.event, roundInfo: null };
  assert.equal(extractRoundFeed(friendly, fixture.roundEvents), null);
});

test('rodada no navegador: o pacote traz roundFeed e a rodada é buscada no máximo a cada 30 s', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'windows-feeder', 'sofascore-reader.js'), 'utf8');
  let now = 1_000_000;
  const FakeDate = class extends Date { static now() { return now; } };
  let roundCalls = 0;
  const json = body => ({ ok: true, json: async () => body });
  const win = {
    location: { href: 'https://www.sofascore.com/pt/football/match/deportivo-alaves-malaga-cf/FgbsKhb#id:16421077', hash: '#id:16421077' },
    fetch: async request => {
      if (request.includes('/events/round/')) { roundCalls += 1; return json(fixture.roundEvents); }
      if (request.endsWith('/incidents')) return json({ incidents: [] });
      if (request.endsWith('/statistics')) return json({ statistics: [] });
      if (request.endsWith('/lineups')) return json({ confirmed: true, home: { players: [] }, away: { players: [] } });
      return json({ event: fixture.event });
    }
  };
  const context = { window: win, document: { title: '', getElementById: () => null, querySelector: () => null }, Date: FakeDate };
  win.window = win;
  win.document = context.document;
  vm.runInNewContext(source, context);
  const flush = () => new Promise(resolve => setTimeout(resolve, 10));
  win.PlacarStudioSofaScoreReader();
  await flush();
  // A rodada depende do evento (torneio/temporada/rodada): na leitura seguinte ela já foi buscada.
  now += 6_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  now += 6_000;
  const payload = win.PlacarStudioSofaScoreReader();
  await flush();
  assert.ok(payload.roundFeed && payload.roundFeed.games.length === 10, 'pacote com os jogos da rodada');
  const calls = roundCalls;
  now += 6_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(roundCalls, calls, 'não busca de novo antes de 30 s');
  now += 31_000;
  win.PlacarStudioSofaScoreReader();
  await flush();
  assert.equal(roundCalls, calls + 1, 'busca de novo depois de 30 s');
});
