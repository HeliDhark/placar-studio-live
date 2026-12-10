(function () {
  'use strict';

  // Regras puras do painel, sem DOM, para poderem ser testadas no Node.
  const { clockSeconds, visualItems, resolveVisual, matchDurations, periodBounds } = window.Placar;

  const PERIOD_ORDER = [
    'PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'EXTRA_FIRST',
    'EXTRA_INTERVAL', 'EXTRA_SECOND', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'
  ];
  const PERIOD_FLOWS = {
    none: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'FINISHED'],
    penalties: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'REG_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'],
    extra: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'REG_END', 'EXTRA_FIRST', 'EXTRA_INTERVAL', 'EXTRA_SECOND', 'FINISHED'],
    extra_penalties: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'REG_END', 'EXTRA_FIRST', 'EXTRA_INTERVAL', 'EXTRA_SECOND', 'EXTRA_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED']
  };
  const PERIOD_FLOWS_SINGLE = {
    '': ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'EXTRA_FIRST', 'EXTRA_INTERVAL', 'EXTRA_SECOND', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'],
    none: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'FINISHED'],
    penalties: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'REG_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'],
    extra: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'REG_END', 'EXTRA_FIRST', 'EXTRA_INTERVAL', 'EXTRA_SECOND', 'FINISHED'],
    extra_penalties: ['PRE_GAME', 'WARMUP', 'FIRST_HALF', 'REG_END', 'EXTRA_FIRST', 'EXTRA_INTERVAL', 'EXTRA_SECOND', 'EXTRA_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED']
  };
  const ALL_PERIODS = [...new Set([...PERIOD_ORDER, 'REG_END', 'EXTRA_END'])];
  function periodOrderFor(match) {
    const mode = (match && match.tiebreakMode) || '';
    if (Number(match && match.halves) === 1) return PERIOD_FLOWS_SINGLE[mode] || PERIOD_FLOWS_SINGLE[''];
    return PERIOD_FLOWS[mode] || PERIOD_ORDER;
  }
  const SYNC_GROUPS = ['score', 'redCards', 'clock', 'period', 'additionalTime', 'homeTeam', 'awayTeam', 'competition'];
  const sofascoreMatchUrl = /sofascore\.com/i;

  function stepPeriod(period, direction, order = PERIOD_ORDER) {
    if (typeof direction === 'string' && ALL_PERIODS.includes(direction)) return direction;
    const list = Array.isArray(order) && order.length ? order : PERIOD_ORDER;
    const index = Math.max(0, list.indexOf(period));
    const next = Math.min(list.length - 1, Math.max(0, index + (direction < 0 ? -1 : 1)));
    return list[next];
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
      const incoming = { ...subPlayer(pair.player), position: subPlayer(pair.player).position === 'GK' ? 'GK' : out.position };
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

  // Voltar a escalação para "SofaScore automático": as trocas já feitas (com quem saiu e quem entrou) ficam pendentes,
  // para a próxima leitura trazer o time de novo e refazê-las por cima (sem isso, a troca trava a leitura).
  function rearmFeedSubs(lineup) {
    if (!lineup || !Array.isArray(lineup.subLog)) return lineup;
    const subLog = lineup.subLog.map(entry => ({
      ...entry,
      pairs: (entry && Array.isArray(entry.pairs) ? entry.pairs : []).map(pair => (pair && pair.out && pair.out.name && pair.in ? { ...pair, slot: -1 } : pair))
    }));
    return { ...lineup, subLog };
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
    const period = stepPeriod(currentPeriod, direction, periodOrderFor(match));
    if (period === currentPeriod) return { period };
    const patch = { period, additionalTime: 0 };
    const clock = match && match.clock;
    const nonTimed = !['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(period);
    if (nonTimed && clock && clock.running) {
      const currentElapsed = clock.startedAt && clock.mode === 'countup'
        ? Math.max(0, Math.floor((now - Number(clock.startedAt)) / 1000))
        : 0;
      let totalSeconds = (Number(clock.seconds) || 0) + currentElapsed;
      // Mínimos pela duração do jogo (45/15 por padrão): fim do 1º tempo, regulamentar, 1ª prorrogação, prorrogação e jogo.
      const { ends } = periodBounds(matchDurations(match));
      if (period === 'HALF_TIME') totalSeconds = Math.max(totalSeconds, ends.FIRST_HALF);
      else if (period === 'REG_END') totalSeconds = Math.max(totalSeconds, ends.SECOND_HALF);
      else if (period === 'EXTRA_INTERVAL') totalSeconds = Math.max(totalSeconds, ends.EXTRA_FIRST);
      else if (period === 'EXTRA_END') totalSeconds = Math.max(totalSeconds, ends.EXTRA_SECOND);
      else if (period === 'FINISHED') {
        const extraTime = currentPeriod === 'EXTRA_SECOND' || currentPeriod === 'EXTRA_END' || totalSeconds >= ends.EXTRA_FIRST;
        totalSeconds = Math.max(totalSeconds, extraTime ? ends.EXTRA_SECOND : ends.SECOND_HALF);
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
    const patch = { sofascore: { sync: { [group]: automatic } } };
    const source = automatic ? 'sofascore' : 'manual';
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
    const sofaConfig = game.sofascore || {};
    const hasSs = sofascoreMatchUrl.test(String(sofaConfig.url || '')) && sofaConfig.feederMode !== 'off' && sofaConfig.enabled !== false;
    if (!hasSs) return 'none';
    return sofaConfig.sync && sofaConfig.sync[group] === false ? 'manual' : 'auto';
  }

  function mainVisual(state) {
    return resolveVisual(state, state && state.visuals && state.visuals.mainId);
  }

  function onAirScenes(state, gameId) {
    // Cena com o placar desligado em "O que esta cena mostra" só conta se um link de placar a usa.
    const arts = window.PlacarArts;
    return (arts ? arts.boardScenes({ ...state, visuals: { ...(state || {}).visuals, items: visualItems(state) } }) : visualItems(state)).filter(visual => {
      const scoreboard = visual && visual.modules && visual.modules.scoreboard;
      return scoreboard && scoreboard.enabled !== false && scoreboard.gameId === gameId;
    });
  }

  // Selo do Ao vivo. program: cenas do placar que o OBS está mostrando agora (null = OBS não conectado, não dá para saber).
  function airStatus(state, gameId, program = null) {
    const scenes = onAirScenes(state, gameId);
    const names = list => list.map(visual => visual.name).join(', ');
    if (!scenes.length) return { on: false, text: 'SEM CENA', title: 'Nenhuma cena do placar mostra este jogo.' };
    if (state.visual && state.visual.scoreboardVisible === false) return { on: false, text: `PLACAR RETIRADO · ${names(scenes)}`, title: 'O placar está retirado pelo botão (ou F12).' };
    if (!program) return { on: true, text: `LIGADO · ${names(scenes)}`, title: 'Placar ligado na cena. Conecte o OBS (página OBS) para saber se ela está no ar.' };
    const live = scenes.filter(visual => program.includes(visual.id));
    if (!live.length) return { on: false, text: 'FORA DO AR NO OBS', title: `A cena no ar no OBS não mostra: ${names(scenes)}.` };
    return { on: true, text: `NO AR · ${names(live)}`, title: 'Confirmado pela cena no ar no OBS.' };
  }

  // Artes que nem todo modelo tem: um pedido sem nenhuma cena ligada com um modelo dela não aparece em lugar nenhum.
  const SPORTV_ONLY = ['rankingShow', 'splitShow', 'vinhetaShow'];
  const templatesOn = state => (window.PlacarBoardModel ? visualItems(window.PlacarBoardModel.withBoardModel(state)) : visualItems(state)).map(visual => visual && visual.modules && visual.modules.scoreboard).filter(board => board && board.enabled !== false).map(board => board.template || 'tv');
  function missingOutput(state, patch) {
    const asked = Object.entries((patch && patch.visual) || {}).filter(([, value]) => value && value.action === 'show').map(([key]) => key);
    if (!asked.length) return '';
    const templates = templatesOn(state);
    if (window.PlacarArts && window.PlacarArts.blockedEverywhere(state, asked)) return 'Essa arte está desligada em todas as cenas (Cenas do OBS › O que esta cena mostra).';
    // Vinheta pela fonte própria do OBS não depende do modelo das cenas.
    if (asked.length === 1 && asked[0] === 'vinhetaShow' && patch.visual.vinhetaShow.via === 'fonte') return '';
    // Modelo único: a arte vem do modelo no ar ou do plano B; nenhum tem → avisa.
    const B = window.PlacarBoardModel;
    if (B) {
      const viaSource = asked.length === 1 && asked[0] === 'vinhetaShow' && patch.visual.vinhetaShow.via === 'fonte';
      const lacking = viaSource ? null : asked.find(key => !B.resolveArt(state, key, key === 'vinhetaShow' ? patch.visual.vinhetaShow.kind : undefined));
      return lacking ? 'Essa arte não existe no placar ' + B.labelOf(B.boardModel(state)) + ' e nenhum modelo do plano B tem.' : '';
    }
    // Institucional da Globo: só no placar da Globo (Modelo TV).
    const globo = patch.visual.vinhetaShow && ['globoOne', 'globoTwo'].includes(patch.visual.vinhetaShow.kind);
    if (globo) return templates.includes('tv') ? '' : 'A Institucional da Globo só toca no Modelo TV Globo, e nenhuma cena ligada usa ele.';
    // Link de uma arte só no tema do SporTV (a moldura da tela dividida) também conta.
    const arts = window.PlacarArts;
    const byLink = key => Boolean(arts) && (state.artLinks || []).some(link => arts.templateOf(state, link) === 'sportv' && link.so.includes(arts.groupOf(key, 'sportv')));
    if (asked.some(key => SPORTV_ONLY.includes(key) && !byLink(key)) && !templates.includes('sportv')) return 'Essa arte só existe no Modelo SporTV, e nenhuma cena ligada usa ele.';
    return '';
  }

  // Vinheta com troca de cena: quando cortar e quando soltar o vídeo da próxima cena (ms depois de o painel saber que ela
  // começou). startedAt: hora do aviso (só vale se o relógio for o deste computador). hold: vídeo parado até o fim.
  const VINHETA = { EARLY: 1300, FADE: 4950, TOTAL: 5200, HOLD: { halftime: 1913 } };
  // Institucional: cobre até a faixa final (7,73 s) e acaba em 8,07 s.
  const INSTITUTIONAL = { EARLY: 700, COVER: 7500, TOTAL: 8067 };
  function vinhetaTimes(kind, startedAt, now, hold) {
    const lag = now - Number(startedAt || 0);
    const late = lag >= 0 && lag < 2500 ? lag : 400;
    // Institucional da Globo: cobre a tela do começo ao fim; a cena troca escondida no corte da bola (1,34 s / 1,42 s).
    if (kind === 'globoOne' || kind === 'globoTwo') { const end = kind === 'globoOne' ? 5400 : 4521; const cut = kind === 'globoOne' ? 1335 : 1420; return hold ? { cut: Math.max(0, cut - late), release: Math.max(0, end - late) } : { cut: Math.max(0, 600 - Math.min(late, 600)), release: 0 }; }
    if (kind === 'institutional') return hold ? { cut: Math.max(0, INSTITUTIONAL.COVER - late), release: Math.max(0, INSTITUTIONAL.TOTAL - late) } : { cut: INSTITUTIONAL.EARLY, release: 0 };
    // Institucional Premiere 2026: cobre a tela toda do começo ao fim (3,75 s); a cena troca escondida no cartão final.
    if (kind === 'premiere') return hold ? { cut: Math.max(0, 3000 - late), release: Math.max(0, 3750 - late) } : { cut: 300, release: 0 };
    const extra = VINHETA.HOLD[kind] || 0;
    if (!hold) return { cut: VINHETA.EARLY, release: 0 };
    return { cut: Math.max(0, VINHETA.FADE - 550 + extra - late), release: Math.max(0, VINHETA.TOTAL + extra - late) };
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

  // "Definir" tempo: no formato por tempo o valor digitado vale dentro do tempo atual (2º tempo soma a duração do
  // tempo, prorrogação soma o começo dela); no contínuo e na contagem regressiva, é o tempo total como sempre.
  function clockInputSeconds(period, clock, typedSeconds, durations) {
    const seconds = Math.max(0, Math.floor(Number(typedSeconds) || 0));
    if (!clock || clock.mode === 'countdown' || clock.displayMode !== 'period') return seconds;
    const { starts } = periodBounds(durations || matchDurations(null));
    const offsets = {
      SECOND_HALF: starts.SECOND_HALF, FINISHED: starts.SECOND_HALF,
      EXTRA_FIRST: starts.EXTRA_FIRST, EXTRA_INTERVAL: starts.EXTRA_FIRST,
      EXTRA_SECOND: starts.EXTRA_SECOND, PENALTY_WAIT: starts.EXTRA_SECOND, PENALTIES: starts.EXTRA_SECOND
    };
    return seconds + (offsets[period] || 0);
  }

  // Zerar: para o relógio no começo do tempo atual (1º tempo 00:00, 2º tempo no fim do 1º, pela duração do jogo);
  // fora dos tempos, zero.
  function clockResetPatch(match, now = Date.now()) {
    const clock = (match && match.clock) || {};
    const { starts } = periodBounds(matchDurations(match));
    const seconds = Object.prototype.hasOwnProperty.call(starts, match && match.period) ? starts[match.period] : 0;
    return { ...clock, seconds, running: false, startedAt: null };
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
    PERIOD_ORDER, PERIOD_FLOWS, periodOrderFor, SYNC_GROUPS, stepPeriod, periodStepPatch, addedTimeValue, cardRedCards, applySubstitutions, undoSubstitutions, rearmFeedSubs, varDecisionEffect, varChainedCard, manualOverride, restoreAuto, syncBadge,
    mainVisual, onAirScenes, airStatus, missingOutput, templatesOn, vinhetaTimes, VINHETA, clockStartPatch, clockAdjustPatch, clockResetPatch, clockInputSeconds, normalizeName
  };
})();
