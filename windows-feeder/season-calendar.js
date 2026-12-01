'use strict';

const STATUS = new Map(Object.entries({
  notstarted: 'pending', inprogress: 'live', finished: 'finished', awarded: 'finished',
  postponed: 'postponed', interrupted: 'postponed', suspended: 'postponed',
  canceled: 'cancelled', cancelled: 'cancelled', abandoned: 'cancelled'
}));
const MAX_GAMES = 10000;
const MAX_PAGES = 500;
const positiveId = value => /^(?:[1-9]\d{0,11})$/.test(String(value ?? ''));
const clean = value => typeof value === 'string' ? value.trim() : '';
const belongsToSeason = (event, tournamentId, seasonId) =>
  String(event?.tournament?.uniqueTournament?.id) === String(tournamentId) && String(event?.season?.id) === String(seasonId);

function calendarScore(score, status) {
  if (status !== 'live' && status !== 'finished') return null;
  const goals = score?.current ?? score?.display;
  const penalties = score?.current == null ? 0 : (score.penalties ?? 0);
  if (!Number.isSafeInteger(goals) || !Number.isSafeInteger(penalties) || penalties < 0 || goals < penalties)
    throw new Error('O SofaScore devolveu um jogo com placar incompleto.');
  return goals - penalties;
}

function calendarGame(event, tournamentId, seasonId) {
  if (!belongsToSeason(event, tournamentId, seasonId))
    throw new Error('O SofaScore devolveu um jogo sem confirmação do torneio e da edição escolhidos.');
  const status = STATUS.get(event.status?.type);
  const home = event.homeTeam, away = event.awayTeam;
  const round = event.roundInfo?.round ?? 0;
  const startAt = event.startTimestamp ?? 0;
  const needsDate = status === 'live' || status === 'finished';
  if (!positiveId(event.id) || !positiveId(home?.id) || !positiveId(away?.id) || String(home.id) === String(away.id) ||
      !clean(home.name) || !clean(away.name) || !status || !Number.isSafeInteger(round) || round < 0 ||
      !Number.isSafeInteger(startAt) || startAt < 0 || (needsDate && !startAt))
    throw new Error('O SofaScore devolveu um jogo incompleto no calendário da edição.');
  return {
    eventId: String(event.id), round, stage: clean(event.roundInfo?.name) || clean(event.tournament?.groupName),
    ...(/^[a-z0-9-]+$/i.test(event.slug || '') && /^[a-z0-9]+$/i.test(event.customId || '')
      ? { eventPath: `${event.slug}/${event.customId}` } : {}),
    homeName: clean(home.name), awayName: clean(away.name), homeExternalId: String(home.id), awayExternalId: String(away.id),
    homeScore: calendarScore(event.homeScore, status), awayScore: calendarScore(event.awayScore, status),
    status, startAt
  };
}

async function readSeasonCalendar(fetchPage, tournamentId, seasonId) {
  const games = new Map();
  for (const direction of ['last', 'next']) {
    const seen = new Set();
    for (let index = 0; ; index++) {
      const page = await fetchPage(`/api/v1/unique-tournament/${tournamentId}/season/${seasonId}/events/${direction}/${index}`);
      if (!Array.isArray(page?.events) || typeof page.hasNextPage !== 'boolean' || (index > 0 && !page.events.length))
        throw new Error('O SofaScore não devolveu uma página completa do calendário. Tente atualizar novamente.');
      const previousSize = seen.size;
      for (const event of page.events) {
        const game = calendarGame(event, tournamentId, seasonId);
        seen.add(game.eventId);
        if (!games.has(game.eventId)) games.set(game.eventId, game);
        if (games.size > MAX_GAMES) throw new Error('Esta edição ultrapassou o limite de 10.000 jogos do calendário.');
      }
      if (!page.hasNextPage) break;
      if (seen.size === previousSize || index + 1 >= MAX_PAGES)
        throw new Error('O SofaScore não concluiu a paginação do calendário desta edição.');
    }
  }
  return { tournamentId: String(tournamentId), seasonId: String(seasonId),
    games: [...games.values()].sort((a, b) => a.startAt - b.startAt || Number(a.eventId) - Number(b.eventId)) };
}

module.exports = { belongsToSeason, positiveId, readSeasonCalendar };
