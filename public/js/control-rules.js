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
  const sofascoreMatchUrl = /sofascore\.com/i;

  function stepPeriod(period, direction) {
    if (typeof direction === 'string' && PERIOD_ORDER.includes(direction)) return direction;
    const index = Math.max(0, PERIOD_ORDER.indexOf(period));
    const next = Math.min(PERIOD_ORDER.length - 1, Math.max(0, index + (direction < 0 ? -1 : 1)));
    return PERIOD_ORDER[next];
  }

  // Substituição: quem entra fica com a vaga (e a posição) de quem sai; quem sai vai para "Saíram".
  // Cada leva fica em subLog (até 10) para o Desfazer. Par: { slot, benchIndex (-1 = elenco do Banco), player }.
  const SUB_MAX_PAIRS = 5;
  const SUB_MAX_LOG = 10;
  const SUB_MAX_OFF = 24;
  const subPlayer = value => ({ catalogPlayerId: String(value && value.catalogPlayerId || ''), number: String(value && value.number || ''), name: String(value && value.name || '').trim(), position: String(value && value.position || ''), photo: String(value && value.photo || '') });
  const subIdentity = player => player.catalogPlayerId ? `id:${player.catalogPlayerId}` : `nn:${player.number}|${player.name}`;
  const samePlayer = (a, b) => Boolean(a && b) && subIdentity(subPlayer(a)) === subIdentity(subPlayer(b));

  function applySubstitutions(lineup, pairs) {
    if (!lineup || !Array.isArray(pairs) || !pairs.length || pairs.length > SUB_MAX_PAIRS) return null;
    const starters = (lineup.starters || []).map(subPlayer);
    const bench = (lineup.bench || []).map(subPlayer);
    const slots = new Set();
    const benchUsed = new Set();
    const entering = new Set();
    for (const pair of pairs) {
      const slot = Number(pair && pair.slot);
      const benchIndex = Number(pair && pair.benchIndex);
      const player = subPlayer(pair && pair.player);
      if (!Number.isInteger(slot) || !starters[slot] || !starters[slot].name || slots.has(slot)) return null;
      if (!Number.isInteger(benchIndex) || benchIndex < -1 || benchIndex >= bench.length || (benchIndex >= 0 && benchUsed.has(benchIndex))) return null;
      if (!player.name || entering.has(subIdentity(player))) return null;
      slots.add(slot);
      if (benchIndex >= 0) benchUsed.add(benchIndex);
      entering.add(subIdentity(player));
    }
    const record = pairs.map(pair => {
      const slot = Number(pair.slot);
      const out = starters[slot];
      const incoming = { ...subPlayer(pair.player), position: out.position };
      starters[slot] = incoming;
      return { slot, benchIndex: Number(pair.benchIndex), out, in: incoming };
    });
    return {
      ...lineup,
      starters,
      bench: bench.filter((player, index) => !benchUsed.has(index)),
      subbedOff: [...(lineup.subbedOff || []).map(subPlayer), ...record.map(item => item.out)].slice(-SUB_MAX_OFF),
      subLog: [...(lineup.subLog || []), { pairs: record }].slice(-SUB_MAX_LOG)
    };
  }

  function undoSubstitutions(lineup) {
    const log = lineup && lineup.subLog || [];
    const last = log[log.length - 1];
    if (!last || !Array.isArray(last.pairs)) return null;
    const starters = (lineup.starters || []).map(subPlayer);
    if (last.pairs.some(pair => !samePlayer(starters[pair.slot], pair.in))) return null;
    const subbedOff = (lineup.subbedOff || []).map(subPlayer);
    const bench = (lineup.bench || []).map(subPlayer);
    last.pairs.forEach(pair => {
      starters[pair.slot] = subPlayer(pair.out);
      for (let index = subbedOff.length - 1; index >= 0; index -= 1) {
        if (samePlayer(subbedOff[index], pair.out)) { subbedOff.splice(index, 1); break; }
      }
    });
    last.pairs.filter(pair => pair.benchIndex >= 0).sort((a, b) => a.benchIndex - b.benchIndex)
      .forEach(pair => bench.splice(pair.benchIndex, 0, { ...subPlayer(pair.in), position: '' }));
    return { ...lineup, starters, bench, subbedOff, subLog: log.slice(0, -1) };
  }

  // VAR: efeito da decisão no placar (grupo de sincronização + patch) e GC de cartão encadeado.
  function varDecisionEffect(game, request) {
    const { decision, side, cardType } = request || {};
    if (side !== 'home' && side !== 'away') return null;
    const teams = game && game.teams || {};
    const reds = Number(teams[side] && teams[side].redCards) || 0;
    if (decision === 'goalCancelled') {
      const key = side === 'home' ? 'scoreHome' : 'scoreAway';
      return { group: 'score', patch: { match: { [key]: Math.max(0, (Number(game && game.match && game.match[key]) || 0) - 1) } } };
    }
    if (decision === 'redCard') return { group: 'redCards', patch: { teams: { [side]: { redCards: Math.min(9, reds + 1) } } } };
    if (decision === 'cardCancelled' && (cardType === 'red' || cardType === 'secondYellow')) {
      return { group: 'redCards', patch: { teams: { [side]: { redCards: Math.max(0, reds - 1) } } } };
    }
    return null;
  }

  function varChainedCard(request) {
    const { decision, cardType } = request || {};
    if (decision === 'redCard') return 'red';
    if (decision === 'identity') return ['yellow', 'red', 'secondYellow'].includes(cardType) ? cardType : 'yellow';
    return null;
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
  function periodStepPatch(match, direction, now = Date.now()) {
    const currentPeriod = match && match.period;
    const period = stepPeriod(currentPeriod, direction);
    if (period === currentPeriod) return { period };
    const patch = { period, additionalTime: 0 };
    const clock = match && match.clock;
    const nonTimed = !['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(period);
    if (nonTimed && clock && clock.running) {
      const currentElapsed = clock.startedAt && clock.mode === 'countup'
        ? Math.max(0, Math.floor((now - Number(clock.startedAt)) / 1000))
        : 0;
      let totalSeconds = (Number(clock.seconds) || 0) + currentElapsed;
      if (period === 'HALF_TIME') totalSeconds = Math.max(totalSeconds, 45 * 60);
      else if (period === 'EXTRA_INTERVAL') totalSeconds = Math.max(totalSeconds, 105 * 60);
      else if (period === 'FINISHED') {
        const extraTime = currentPeriod === 'EXTRA_SECOND' || totalSeconds >= 105 * 60;
        totalSeconds = Math.max(totalSeconds, extraTime ? 120 * 60 : 90 * 60);
      }
      patch.clock = {
        ...clock,
        seconds: totalSeconds,
        running: false,
        startedAt: null,
        mode: 'manual'
      };
    }
    return patch;
  }

  function syncPatch(group, automatic) {
    if (!SYNC_GROUPS.includes(group)) throw new Error(`Grupo de sincronização desconhecido: ${group}`);
    const patch = {
      flashscore: { sync: { [group]: automatic } },
      sofascore: { sync: { [group]: automatic } }
    };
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
    if (!game) return 'none';
    const config = game.flashscore || {};
    const sofaConfig = game.sofascore || {};
    const hasFs = flashscoreMatchUrl.test(String(config.url || '')) && config.feederMode !== 'off' && config.enabled !== false;
    const hasSs = sofascoreMatchUrl.test(String(sofaConfig.url || '')) && sofaConfig.feederMode !== 'off' && sofaConfig.enabled !== false;
    if (!hasFs && !hasSs) return 'none';
    const fsManual = hasFs && config.sync && config.sync[group] === false;
    const ssManual = hasSs && sofaConfig.sync && sofaConfig.sync[group] === false;
    return (fsManual || ssManual) ? 'manual' : 'auto';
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

  // "Definir" tempo: no formato de 45 minutos o valor digitado vale dentro do tempo atual (2º tempo soma 45:00,
  // prorrogação soma 90:00/105:00); no de 90 minutos e na contagem regressiva, é o tempo total como sempre.
  const CLOCK_INPUT_OFFSETS = {
    SECOND_HALF: 45 * 60, FINISHED: 45 * 60,
    EXTRA_FIRST: 90 * 60, EXTRA_INTERVAL: 90 * 60,
    EXTRA_SECOND: 105 * 60, PENALTY_WAIT: 105 * 60, PENALTIES: 105 * 60
  };
  function clockInputSeconds(period, clock, typedSeconds) {
    const seconds = Math.max(0, Math.floor(Number(typedSeconds) || 0));
    if (!clock || clock.mode === 'countdown' || clock.displayMode !== 'period') return seconds;
    return seconds + (CLOCK_INPUT_OFFSETS[period] || 0);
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
    PERIOD_ORDER, SYNC_GROUPS, stepPeriod, periodStepPatch, addedTimeValue, cardRedCards, applySubstitutions, undoSubstitutions, varDecisionEffect, varChainedCard, manualOverride, restoreAuto, syncBadge,
    mainVisual, onAirScenes, clockStartPatch, clockAdjustPatch, clockInputSeconds, normalizeName
  };
})();
