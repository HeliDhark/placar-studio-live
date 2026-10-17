(function () {
  'use strict';

  // Regras puras do painel, sem DOM, para poderem ser testadas no Node.
  const { clockSeconds, visualItems, resolveVisual } = window.Placar;

  const PERIOD_ORDER = [
    'PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'EXTRA_FIRST',
    'EXTRA_INTERVAL', 'EXTRA_SECOND', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'
  ];
  const SYNC_GROUPS = ['score', 'redCards', 'clock', 'period', 'additionalTime', 'homeTeam', 'awayTeam', 'competition'];
  const flashscoreMatchUrl = /flashscore\.com\.br\/jogo\//i;

  function stepPeriod(period, direction) {
    const index = Math.max(0, PERIOD_ORDER.indexOf(period));
    const next = Math.min(PERIOD_ORDER.length - 1, Math.max(0, index + (direction < 0 ? -1 : 1)));
    return PERIOD_ORDER[next];
  }

  // GC de cartão: vermelho e segundo amarelo somam 1 ao cartão vermelho do time (máx. 9); amarelo não mexe.
  function cardRedCards(team, type) {
    if (type !== 'red' && type !== 'secondYellow') return null;
    return Math.min(9, (Number(team && team.redCards) || 0) + 1);
  }

  // Acréscimo livre: minutos inteiros de 0 a 99 (vazio ou inválido = 0).
  function addedTimeValue(value) {
    return Math.max(0, Math.min(99, Math.floor(Number(value) || 0)));
  }

  // Troca de período pelo painel: o acréscimo do tempo anterior não passa para o próximo.
  function periodStepPatch(match, direction) {
    const period = stepPeriod(match && match.period, direction);
    return period === (match && match.period) ? { period } : { period, additionalTime: 0 };
  }

  function syncPatch(group, automatic) {
    if (!SYNC_GROUPS.includes(group)) throw new Error(`Grupo de sincronização desconhecido: ${group}`);
    const patch = { flashscore: { sync: { [group]: automatic } } };
    const source = automatic ? 'flashscore' : 'manual';
    if (group === 'homeTeam') patch.teams = { home: { source } };
    if (group === 'awayTeam') patch.teams = { away: { source } };
    if (group === 'competition') patch.match = { competitionSource: source };
    return patch;
  }

  function manualOverride(group) {
    return syncPatch(group, false);
  }

  function restoreAuto(group) {
    return syncPatch(group, true);
  }

  function syncBadge(game, group) {
    const config = game && game.flashscore || {};
    if (!flashscoreMatchUrl.test(String(config.url || '')) || config.feederMode === 'off' || config.enabled === false) return 'none';
    return config.sync && config.sync[group] === false ? 'manual' : 'auto';
  }

  function mainVisual(state) {
    return resolveVisual(state, state && state.visuals && state.visuals.mainId);
  }

  function onAirScenes(state, gameId) {
    return visualItems(state).filter(visual => {
      const scoreboard = visual && visual.modules && visual.modules.scoreboard;
      return scoreboard && scoreboard.enabled !== false && scoreboard.gameId === gameId;
    });
  }

  function clockStartPatch(clock, now) {
    return {
      ...clock,
      seconds: clockSeconds(clock, now),
      running: true,
      startedAt: now,
      precision: 'seconds',
      mode: clock.mode === 'manual' ? 'countup' : clock.mode
    };
  }

  function clockAdjustPatch(clock, deltaSeconds, now) {
    return {
      ...clock,
      seconds: Math.max(0, clockSeconds(clock, now) + Number(deltaSeconds)),
      running: false,
      startedAt: null,
      precision: 'seconds'
    };
  }

  function normalizeName(text) {
    return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  window.PlacarRules = {
    PERIOD_ORDER, SYNC_GROUPS, stepPeriod, periodStepPatch, addedTimeValue, cardRedCards, manualOverride, restoreAuto, syncBadge,
    mainVisual, onAirScenes, clockStartPatch, clockAdjustPatch, normalizeName
  };
})();
