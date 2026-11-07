'use strict';

/**
 * Extrator em segundo plano para páginas do SofaScore no Placar Studio Live.
 * Lê dados estruturados de __NEXT_DATA__ e fallbacks da página no Edge.
 */
(() => {
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();

  function safeJsonParse(text) {
    if (!text || typeof text !== 'string') return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function extractNextData(doc, win) {
    if (win && win.__NEXT_DATA__ && typeof win.__NEXT_DATA__ === 'object') {
      return win.__NEXT_DATA__;
    }
    if (doc) {
      const script = (doc.getElementById && doc.getElementById('__NEXT_DATA__'))
        || (doc.querySelector && doc.querySelector('script#__NEXT_DATA__, script[id="__NEXT_DATA__"]'));
      if (script && script.textContent) {
        return safeJsonParse(script.textContent);
      }
    }
    return null;
  }

  function normalizePeriod(description, statusCode) {
    const raw = clean(description).toLowerCase();
    // Códigos do SofaScore: 32 = aguardando prorrogação (pausa depois dos 90), 33 = intervalo da prorrogação.
    if (statusCode === 33 || /extra.?time.?half.?time|intervalo da prorroga/.test(raw)) return 'Intervalo da prorrogação';
    if (statusCode === 32 || raw.includes('awaiting extra time') || raw.includes('aguardando prorroga')) return 'Intervalo';
    if (statusCode === 50 && !raw) return 'Pênaltis';
    if (!raw) {
      if (statusCode === 6) return '1º tempo';
      if (statusCode === 7) return '2º tempo';
      if (statusCode === 31) return 'Intervalo';
      if (statusCode === 100) return 'Encerrado';
      if (statusCode === 0) return 'Não iniciado';
      return '';
    }
    // Jogo fora do comum (antes de "ended": "susp-ended" contém a palavra). Abandonado conta como suspenso.
    if (raw.includes('interrupted') || raw.includes('interrompido') || raw.includes('paralisad')) return 'Interrompido';
    if (raw.includes('suspend') || raw.includes('suspens') || raw.includes('abandon')) return 'Suspenso';
    if (raw.includes('postponed') || raw.includes('adiado')) return 'Adiado';
    if (raw.includes('cancel')) return 'Cancelado';
    if (raw.includes('awarded') || raw.includes('decretad')) return 'W.O.';
    if (raw.includes('1st half') || raw.includes('1º tempo') || raw === '1t') return '1º tempo';
    if (raw.includes('2nd half') || raw.includes('2º tempo') || raw === '2t') return '2º tempo';
    if (raw.includes('halftime') || raw.includes('half-time') || raw.includes('intervalo')) return 'Intervalo';
    if (raw.includes('ended') || raw.includes('finished') || raw.includes('encerrado') || raw.includes('ft') || raw.includes('fim') || raw.includes('final') || raw.includes('terminado')) return 'Encerrado';
    if (raw.includes('extra time') || raw.includes('prorrogação') || raw === 'ot') return 'Prorrogação';
    if (raw.includes('penalties') || raw.includes('pênaltis') || raw.includes('penal')) return 'Pênaltis';
    if (raw.includes('not started') || raw.includes('não iniciado')) return 'Não iniciado';
    return clean(description);
  }

  function calculateClock(event, doc) {
    const statusType = clean(event && event.status && event.status.type).toLowerCase();
    const description = clean(event && event.status && event.status.description);
    const normalizedPeriod = normalizePeriod(description, event && event.status && event.status.code);

    if (normalizedPeriod === 'Intervalo da prorrogação') return { clock: '105:00', precision: 'seconds' };
    if (normalizedPeriod === 'Intervalo') return { clock: event && event.status && event.status.code === 32 ? '90:00' : '45:00', precision: 'seconds' };
    if (normalizedPeriod === 'Encerrado') return { clock: '90:00', precision: 'seconds' };
    if (normalizedPeriod === 'Não iniciado') return { clock: '00:00', precision: 'seconds' };

    // Tenta ler elemento visual no DOM se existir
    if (doc && doc.querySelector) {
      const clockEl = doc.querySelector('[data-testid*="timer" i], [class*="matchHeader"] [class*="time" i], [class*="Clock_"]');
      const text = clean(clockEl && clockEl.textContent);
      if (text && (/\d{1,3}:\d{2}/.test(text) || /\d{1,3}['’]/.test(text))) {
        return { clock: text, precision: /:\d{2}/.test(text) ? 'seconds' : 'minutes' };
      }
    }

    const time = (event && event.time) || {};
    if (statusType === 'inprogress' && time.currentPeriodStartTimestamp) {
      const nowSeconds = Math.floor(Date.now() / 1000);
      const elapsed = Math.max(0, nowSeconds - time.currentPeriodStartTimestamp + (Number(time.initial) || 0));
      const mins = Math.floor(elapsed / 60);
      const secs = elapsed % 60;
      const formatted = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
      return { clock: formatted, precision: 'seconds' };
    }

    if (time.initial) {
      const mins = Math.floor(Number(time.initial) / 60);
      return { clock: `${mins}'`, precision: 'minutes' };
    }

    return { clock: '', precision: '' };
  }

  function extractGoals(incidents) {
    if (!Array.isArray(incidents)) return [];
    return incidents
      .filter(inc => inc && inc.incidentType === 'goal')
      .map(inc => {
        const player = inc.player || {};
        const side = inc.isHome ? 'home' : 'away';
        const minute = Number(inc.time || 0);
        const playerName = clean(player.name || inc.playerName);
        const id = String(inc.id || `${minute}_${player.id || 'goal'}`);
        const key = `sofa_goal_${id}_${side}_${minute}`;
        const playerId = player.id ? String(player.id) : '';
        return {
          id,
          key,
          side,
          isHome: Boolean(inc.isHome),
          minute,
          extraMinute: Number(inc.addedTime || 0),
          period: minute > 45 ? 2 : 1,
          homeScore: inc.homeScore !== undefined ? Number(inc.homeScore) : null,
          awayScore: inc.awayScore !== undefined ? Number(inc.awayScore) : null,
          playerName,
          name: playerName,
          playerShortName: clean(player.shortName),
          playerId,
          externalId: playerId,
          playerExternalId: playerId,
          number: clean(player.jerseyNumber),
          jerseyNumber: clean(player.jerseyNumber),
          type: clean(inc.incidentClass || 'regular'),
          assist: inc.assist1 ? {
            name: clean(inc.assist1.name),
            id: inc.assist1.id ? String(inc.assist1.id) : ''
          } : null
        };
      });
  }

  function extractCards(incidents) {
    if (!Array.isArray(incidents)) return [];
    return incidents
      .filter(inc => inc && inc.incidentType === 'card')
      .map(inc => {
        const player = inc.player || {};
        const side = inc.isHome ? 'home' : 'away';
        const minute = Number(inc.time || 0);
        const playerName = clean(player.name || inc.playerName);
        const id = String(inc.id || `${minute}_${player.id || 'card'}`);
        const key = `sofa_card_${id}_${side}_${minute}`;
        const rawClass = clean(inc.incidentClass || 'yellow');
        const cardType = (rawClass === 'yellowRed' || rawClass === 'secondYellow') ? 'secondYellow' : (rawClass === 'red' ? 'red' : 'yellow');
        const playerId = player.id ? String(player.id) : '';
        return {
          id,
          key,
          side,
          isHome: Boolean(inc.isHome),
          minute,
          extraMinute: Number(inc.addedTime || 0),
          period: minute > 45 ? 2 : 1,
          playerName,
          name: playerName,
          playerShortName: clean(player.shortName),
          playerId,
          externalId: playerId,
          playerExternalId: playerId,
          number: clean(player.jerseyNumber),
          jerseyNumber: clean(player.jerseyNumber),
          cardType,
          // Cartão para técnico/comissão vem sem "player": não conta como expulsão no placar.
          hasPlayer: Boolean(inc.player),
          reason: clean(inc.reason)
        };
      });
  }

  // Expulsão no placar só de quem estava em campo: titular ou reserva que já tinha entrado. Quem é expulso no banco
  // (sem ter entrado) não deixa o time com um a menos. Sem escalação ou jogador fora dela: conta como antes.
  function onPitchAtCard(card, lineups, substitutions) {
    const id = String((card && card.playerId) || '');
    const side = card && card.isHome ? 'home' : 'away';
    const team = lineups && lineups[side];
    if (!id || !team) return true;
    const ids = list => (Array.isArray(list) ? list : []).map(player => String((player && player.externalId) || '')).filter(Boolean);
    if (ids(team.starters).includes(id)) return true;
    if (!ids(team.bench).includes(id)) return true;
    return (Array.isArray(substitutions) ? substitutions : []).some(sub => sub && sub.side === side
      && String(sub.inExternalId || '') === id && Number(sub.minute || 0) <= Number((card && card.minute) || 0));
  }

  function extractSubstitutions(incidents) {
    if (!Array.isArray(incidents)) return [];
    return incidents
      .filter(inc => inc && inc.incidentType === 'substitution')
      .map(inc => {
        const playerIn = inc.playerIn || {};
        const playerOut = inc.playerOut || {};
        const side = inc.isHome ? 'home' : 'away';
        const minute = Number(inc.time || 0);
        const inName = clean(playerIn.name);
        const outName = clean(playerOut.name);
        const id = String(inc.id || `${minute}_${playerIn.id || 'sub'}`);
        const key = `sofa_sub_${id}_${side}_${minute}`;
        return {
          id,
          key,
          side,
          isHome: Boolean(inc.isHome),
          minute,
          extraMinute: Number(inc.addedTime || 0),
          period: minute > 45 ? 2 : 1,
          inName,
          outName,
          inNumber: clean(playerIn.jerseyNumber),
          outNumber: clean(playerOut.jerseyNumber),
          inExternalId: playerIn.id ? String(playerIn.id) : '',
          outExternalId: playerOut.id ? String(playerOut.id) : '',
          playerIn: {
            name: inName,
            shortName: clean(playerIn.shortName),
            id: playerIn.id ? String(playerIn.id) : '',
            jerseyNumber: clean(playerIn.jerseyNumber)
          },
          playerOut: {
            name: outName,
            shortName: clean(playerOut.shortName),
            id: playerOut.id ? String(playerOut.id) : '',
            jerseyNumber: clean(playerOut.jerseyNumber)
          },
          injury: Boolean(inc.injury)
        };
      });
  }

  function extractPenaltyShootout(nextData, event, incidents, doc) {
    const pageProps = (nextData && nextData.props && nextData.props.pageProps) || {};
    const ev = event || pageProps.event || (nextData && nextData.event) || null;
    const incs = Array.isArray(incidents) ? incidents : (pageProps.incidents || (nextData && nextData.incidents) || []);

    const homeScore = ev && ev.homeScore;
    const awayScore = ev && ev.awayScore;
    const status = (ev && ev.status) || {};
    const statusCode = status.code;
    const statusDesc = clean(status.description).toLowerCase();
    const statusType = clean(status.type).toLowerCase();

    // 1. Processa incidentes de disputa de pênaltis
    const shootoutIncidents = incs.filter(inc => inc && (inc.incidentType === 'penaltyShootout' || inc.incidentClass === 'penaltyShootout'));
    shootoutIncidents.sort((a, b) => (Number(a.sequence || a.order || a.id) || 0) - (Number(b.sequence || b.order || b.id) || 0));

    const homeKicks = [];
    const awayKicks = [];
    let lastIncidentHomeScore = null;
    let lastIncidentAwayScore = null;

    for (const inc of shootoutIncidents) {
      const ic = clean(inc.incidentClass).toLowerCase();
      const scored = ic === 'scored' || ic === 'goal' || ic === 'regular';
      if (inc.isHome) {
        homeKicks.push(scored);
      } else {
        awayKicks.push(scored);
      }
      if (typeof inc.homeScore === 'number') lastIncidentHomeScore = inc.homeScore;
      if (typeof inc.awayScore === 'number') lastIncidentAwayScore = inc.awayScore;
    }

    // 2. Pontuação dos pênaltis
    let penaltyScoreHome = null;
    let penaltyScoreAway = null;

    if (homeScore && typeof homeScore.penalties === 'number') {
      penaltyScoreHome = homeScore.penalties;
    } else if (lastIncidentHomeScore !== null) {
      penaltyScoreHome = lastIncidentHomeScore;
    } else if (homeKicks.length > 0) {
      penaltyScoreHome = homeKicks.filter(Boolean).length;
    }

    if (awayScore && typeof awayScore.penalties === 'number') {
      penaltyScoreAway = awayScore.penalties;
    } else if (lastIncidentAwayScore !== null) {
      penaltyScoreAway = lastIncidentAwayScore;
    } else if (awayKicks.length > 0) {
      penaltyScoreAway = awayKicks.filter(Boolean).length;
    }

    // 3. Fallback no DOM se doc estiver presente
    if (doc) {
      const sources = [
        doc.title || '',
        doc.body ? clean(doc.body.innerText || doc.body.textContent || '') : ''
      ];
      for (const src of sources) {
        const m = String(src).match(/(?:^|[\s([])(?:P[ÊE]N(?:ALTIS)?|PENALTIES)\s*[:.]?\s*(\d+)\s*[-–—:]\s*(\d+)/i);
        if (m) {
          if (penaltyScoreHome === null) penaltyScoreHome = Number(m[1]);
          if (penaltyScoreAway === null) penaltyScoreAway = Number(m[2]);
          break;
        }
      }
    }

    const hasPenaltiesScore = (penaltyScoreHome !== null && penaltyScoreHome >= 0) || (penaltyScoreAway !== null && penaltyScoreAway >= 0);
    const hasShootoutIncidents = shootoutIncidents.length > 0;
    const isPenaltiesStatus = statusDesc.includes('penal') || statusCode === 34 || statusCode === 50 || statusCode === 120;

    const penaltyShootoutDetected = hasPenaltiesScore || hasShootoutIncidents || isPenaltiesStatus;
    if (!penaltyShootoutDetected) {
      return {
        penaltyShootoutDetected: false,
        penaltyShootoutActive: false,
        penaltyShootoutFinished: false,
        penaltyScoreHome: null,
        penaltyScoreAway: null,
        penaltyKicks: null
      };
    }

    const isFinished = statusType === 'finished' || statusCode === 100 || statusCode === 120 ||
      statusDesc.includes('ended') || statusDesc.includes('finished') || statusDesc.includes('encerrado') || statusDesc.includes('terminado');

    const penaltyShootoutFinished = isFinished;
    const penaltyShootoutActive = !isFinished && (isPenaltiesStatus || hasShootoutIncidents || ((penaltyScoreHome || 0) + (penaltyScoreAway || 0) > 0));

    return {
      penaltyShootoutDetected: true,
      penaltyShootoutActive,
      penaltyShootoutFinished,
      penaltyScoreHome: penaltyScoreHome !== null ? penaltyScoreHome : 0,
      penaltyScoreAway: penaltyScoreAway !== null ? penaltyScoreAway : 0,
      penaltyKicks: (homeKicks.length > 0 || awayKicks.length > 0) ? { home: homeKicks, away: awayKicks } : null
    };
  }

  function normalizePlayerPosition(value, fallback = '') {
    const raw = clean(value).toUpperCase();
    if (/^(G|GK|GOL|GOALKEEPER)$/.test(raw)) return 'GK';
    if (/^(D|DF|DEF|DEFENDER|CB|LB|RB|RWB|LWB)$/.test(raw)) return 'DF';
    if (/^(M|MF|MID|MIDFIELDER|DM|CM|AM|LM|RM)$/.test(raw)) return 'MF';
    if (/^(F|FW|FWD|FORWARD|ST|CF|RW|LW)$/.test(raw)) return 'FW';
    return ['GK', 'DF', 'MF', 'FW'].includes(fallback) ? fallback : '';
  }

  const SOFASCORE_STAT_KEY_MAP = {
    ballPossession: 'possession',
    possession: 'possession',
    expectedGoals: 'expectedGoals',
    bigChanceCreated: 'bigChances',
    bigChances: 'bigChances',
    bigChanceScored: 'bigChancesScored',
    bigChancesScored: 'bigChancesScored',
    bigChanceMissed: 'bigChancesMissed',
    bigChancesMissed: 'bigChancesMissed',
    totalShotsOnGoal: 'shots',
    totalShots: 'shots',
    shots: 'shots',
    shotsOnGoal: 'shotsOnTarget',
    shotsOnTarget: 'shotsOnTarget',
    shotsOffGoal: 'shotsOffTarget',
    shotsOffTarget: 'shotsOffTarget',
    blockedScoringAttempt: 'blockedShots',
    blockedShots: 'blockedShots',
    totalShotsInsideBox: 'shotsInsideBox',
    shotsInsideBox: 'shotsInsideBox',
    totalShotsOutsideBox: 'shotsOutsideBox',
    shotsOutsideBox: 'shotsOutsideBox',
    hitWoodwork: 'hitWoodwork',
    touchesInOppBox: 'touchesInBox',
    touchesInBox: 'touchesInBox',
    fouledFinalThird: 'fouledFinalThird',
    cornerKicks: 'corners',
    corners: 'corners',
    offsides: 'offsides',
    fouls: 'fouls',
    yellowCards: 'yellowCards',
    redCards: 'redCards',
    freeKicks: 'freeKicks',
    throwIns: 'throwIns',
    goalKicks: 'goalKicks',
    passes: 'passes',
    accuratePasses: 'accuratePasses',
    accurateLongBalls: 'longBalls',
    longBalls: 'longBalls',
    accurateCross: 'crosses',
    crosses: 'crosses',
    accurateThroughBall: 'throughBalls',
    throughBalls: 'throughBalls',
    finalThirdEntries: 'finalThirdEntries',
    finalThirdPhaseStatistic: 'finalThirdPasses',
    accurateFinalThirdPasses: 'finalThirdPasses',
    finalThirdPasses: 'finalThirdPasses',
    duelWonPercent: 'duelsWonPercent',
    duelsWonPercent: 'duelsWonPercent',
    groundDuelsPercentage: 'groundDuels',
    groundDuels: 'groundDuels',
    aerialDuelsPercentage: 'aerialDuels',
    aerialDuels: 'aerialDuels',
    dribblesPercentage: 'dribbles',
    dribbles: 'dribbles',
    dispossessed: 'dispossessed',
    totalTackle: 'tackles',
    tackles: 'tackles',
    wonTacklePercent: 'tacklesWonPercent',
    tacklesWonPercent: 'tacklesWonPercent',
    interceptionWon: 'interceptions',
    interceptions: 'interceptions',
    ballRecovery: 'recoveries',
    recoveries: 'recoveries',
    totalClearance: 'clearances',
    clearances: 'clearances',
    errorsLeadToShot: 'errorsLeadToShot',
    errorsLeadToGoal: 'errorsLeadToGoal',
    goalkeeperSaves: 'saves',
    saves: 'saves',
    bigSaves: 'bigSaves',
    diveSaves: 'diveSaves',
    highClaims: 'highClaims',
    punches: 'punches',
    penaltySaves: 'penaltySaves',
    goalsPrevented: 'goalsPrevented',
    counterAttacks: 'counterAttacks',
    counterAttackShots: 'counterAttackShots',
    counterAttackGoals: 'counterAttackGoals'
  };

  const DECIMAL_STAT_KEYS = new Set(['expectedGoals', 'goalsPrevented']);
  const PERCENT_STAT_KEYS = new Set(['possession', 'duelsWonPercent', 'tacklesWonPercent']);

  function parseStatNumber(value) {
    if (value === null || value === undefined) return 0;
    const cleanNum = String(value).replace(/%/g, '').replace(/,/g, '.').trim();
    const direct = Number(cleanNum);
    if (Number.isFinite(direct)) return Math.max(0, Math.round(direct));
    const first = cleanNum.match(/\d+(?:\.\d+)?/);
    return first ? Math.max(0, Math.round(Number(first[0]))) : 0;
  }

  function parseStatItemValue(statKey, rawText, rawValue, rawTotal) {
    const str = rawText === null || rawText === undefined ? '' : String(rawText).replace(/,/g, '.').trim();
    if (DECIMAL_STAT_KEYS.has(statKey)) {
      const candidate = rawValue !== undefined && rawValue !== null && Number.isFinite(Number(rawValue))
        ? Number(rawValue)
        : (str.match(/-?\d+(?:\.\d+)?/) ? Number(str.match(/-?\d+(?:\.\d+)?/)[0]) : 0);
      return Number.isFinite(candidate) ? Math.max(0, Math.round(candidate * 100) / 100) : 0;
    }
    if (PERCENT_STAT_KEYS.has(statKey)) {
      const pctMatch = str.match(/(\d+(?:\.\d+)?)\s*%/);
      if (pctMatch) return Math.max(0, Math.min(100, Math.round(Number(pctMatch[1]))));
      if (rawTotal !== undefined && Number(rawTotal) > 0 && rawValue !== undefined && Number.isFinite(Number(rawValue))) {
        return Math.max(0, Math.min(100, Math.round((Number(rawValue) / Number(rawTotal)) * 100)));
      }
      if (rawValue !== undefined && rawValue !== null && Number.isFinite(Number(rawValue))) {
        return Math.max(0, Math.min(100, Math.round(Number(rawValue))));
      }
      return Math.min(100, parseStatNumber(rawText));
    }
    if (rawValue !== undefined && rawValue !== null && Number.isFinite(Number(rawValue))) {
      return Math.max(0, Math.round(Number(rawValue)));
    }
    const ratioMatch = str.match(/(\d+)\s*\/\s*\d+/);
    if (ratioMatch) return Math.max(0, parseInt(ratioMatch[1], 10) || 0);
    return parseStatNumber(rawText);
  }

  function normalizeStatCategory(label, apiKey = '') {
    const cleanKey = clean(apiKey);
    if (cleanKey && SOFASCORE_STAT_KEY_MAP[cleanKey]) return SOFASCORE_STAT_KEY_MAP[cleanKey];
    const rawLabel = clean(label);
    if (rawLabel && SOFASCORE_STAT_KEY_MAP[rawLabel]) return SOFASCORE_STAT_KEY_MAP[rawLabel];
    const norm = rawLabel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!norm) return null;
    if ((norm.includes('perda') && norm.includes('posse')) || norm.includes('dispossessed')) return 'dispossessed';
    if (norm.includes('posse') || norm.includes('possession')) return 'possession';
    if (norm.includes('gols esperados') || norm.includes('expected goal') || norm === 'xg') return 'expectedGoals';
    if ((norm.includes('grande') && norm.includes('chance')) || norm.includes('big chance')) {
      if (norm.includes('convertid') || norm.includes('scored')) return 'bigChancesScored';
      if (norm.includes('perdid') || norm.includes('missed')) return 'bigChancesMissed';
      return 'bigChances';
    }
    if (norm.includes('contra-ataque') || norm.includes('contra ataque') || norm.includes('counter attack') || norm.includes('counter-attack')) {
      if (norm.includes('finaliz') || norm.includes('chute') || norm.includes('shot')) return 'counterAttackShots';
      if (norm.includes('gol') || norm.includes('goal')) return 'counterAttackGoals';
      return 'counterAttacks';
    }
    if (norm.includes('erro') || norm.includes('error')) {
      if (norm.includes('gol') || norm.includes('goal')) return 'errorsLeadToGoal';
      if (norm.includes('finaliz') || norm.includes('chute') || norm.includes('shot')) return 'errorsLeadToShot';
    }
    if (norm.includes('trave') || norm.includes('woodwork')) return 'hitWoodwork';
    if ((norm.includes('toque') && norm.includes('area')) || (norm.includes('touch') && (norm.includes('box') || norm.includes('penalty area')))) return 'touchesInBox';
    if ((norm.includes('finalizac') || norm.includes('chute') || norm.includes('shot')) && (norm.includes('bloquead') || norm.includes('blocked'))) return 'blockedShots';
    if ((norm.includes('finalizac') || norm.includes('chute') || norm.includes('shot')) && (norm.includes('dentro da area') || norm.includes('na area') || norm.includes('inside box'))) return 'shotsInsideBox';
    if ((norm.includes('finalizac') || norm.includes('chute') || norm.includes('shot')) && (norm.includes('fora da area') || norm.includes('outside box'))) return 'shotsOutsideBox';
    if ((norm.includes('finalizac') || norm.includes('chute') || norm.includes('shot')) && (norm.includes('para fora') || norm.includes('off target') || norm.includes('off goal'))) return 'shotsOffTarget';
    if ((norm.includes('finalizac') && (norm.includes('alvo') || norm.includes('certa') || norm.includes('no gol'))) || (norm.includes('shot') && (norm.includes('on goal') || norm.includes('on target')))) return 'shotsOnTarget';
    if (norm.includes('total de finaliz') || norm.includes('goal attempt') || norm.includes('total shot') || norm === 'finalizacoes' || norm === 'shots') return 'shots';
    if (norm.includes('escanteio') || norm.includes('corner')) return 'corners';
    if (norm.includes('impedimento') || norm.includes('offside')) return 'offsides';
    if ((norm.includes('falta') || norm.includes('foul')) && (norm.includes('terco final') || norm.includes('final third'))) return 'fouledFinalThird';
    if (norm.includes('cobranca') && norm.includes('falta') || norm.includes('tiro livre') || norm.includes('tiros livres') || norm.includes('free kick')) return 'freeKicks';
    if (norm.includes('falta') || norm.includes('foul')) return 'fouls';
    if ((norm.includes('cart') && norm.includes('amarel')) || norm.includes('yellow card')) return 'yellowCards';
    if ((norm.includes('cart') && norm.includes('vermelh')) || norm.includes('red card')) return 'redCards';
    if (norm.includes('lateral') || norm.includes('laterais') || norm.includes('throw-in') || norm.includes('throw in')) return 'throwIns';
    if (norm.includes('tiro de meta') || norm.includes('tiros de meta') || norm.includes('goal kick')) return 'goalKicks';
    if (norm.includes('entrada') && norm.includes('terco final') || norm.includes('final third entr')) return 'finalThirdEntries';
    if ((norm.includes('fase') || norm.includes('passe')) && norm.includes('terco final') || norm.includes('final third phase') || norm.includes('final third pass')) return 'finalThirdPasses';
    if (norm.includes('profundidade') || norm.includes('through ball')) return 'throughBalls';
    if (norm.includes('bola longa') || norm.includes('bolas longas') || norm.includes('passe longo') || norm.includes('passes longos') || norm.includes('long ball')) return 'longBalls';
    if (norm.includes('cruzamento') || norm.includes('cross')) return 'crosses';
    if ((norm.includes('passe') && norm.includes('certo')) || norm.includes('accurate pass')) return 'accuratePasses';
    if (norm === 'passes' || norm === 'total de passes' || norm === 'total passes') return 'passes';
    if ((norm.includes('duelo') && (norm.includes('chao') || norm.includes('terrestre'))) || norm.includes('ground duel')) return 'groundDuels';
    if ((norm.includes('duelo') && norm.includes('aereo')) || norm.includes('aerial duel')) return 'aerialDuels';
    if (norm.includes('duelo') || norm.includes('duel')) return 'duelsWonPercent';
    if (norm.includes('drible') || norm.includes('dribble')) return 'dribbles';
    if (norm.includes('perda') && norm.includes('posse') || norm.includes('dispossessed')) return 'dispossessed';
    if ((norm.includes('desarme') && norm.includes('ganho')) || norm.includes('tackles won') || norm.includes('won tackle')) return 'tacklesWonPercent';
    if (norm.includes('desarme') || norm.includes('tackle')) return 'tackles';
    if (norm.includes('interceptac') || norm.includes('interception')) return 'interceptions';
    if (norm.includes('recuperac') || norm.includes('recover')) return 'recoveries';
    if (norm.includes('corte') || norm.includes('afastamento') || norm.includes('clearance')) return 'clearances';
    if ((norm.includes('grande') && norm.includes('defesa')) || norm.includes('big save')) return 'bigSaves';
    if ((norm.includes('defesa') && (norm.includes('salto') || norm.includes('ponte'))) || norm.includes('diving save') || norm.includes('dive save')) return 'diveSaves';
    if ((norm.includes('penalti') && norm.includes('defendid')) || norm.includes('penalty save')) return 'penaltySaves';
    if (norm.includes('saida') && norm.includes('gol') || norm.includes('high claim')) return 'highClaims';
    if (norm.includes('soco') || norm.includes('punch')) return 'punches';
    if ((norm.includes('gol') && norm.includes('evitad')) || norm.includes('goals prevented')) return 'goalsPrevented';
    if (norm.includes('defesa') || norm.includes('save')) return 'saves';
    return null;
  }

  function extractStats(nextData, doc) {
    const stats = {};
    const pageProps = (nextData && nextData.props && nextData.props.pageProps) || {};
    const statsData = pageProps.statistics || (nextData && nextData.statistics) || [];

    if (Array.isArray(statsData)) {
      const allPeriod = statsData.find(s => s && s.period === 'ALL') || statsData[0];
      const groups = (allPeriod && allPeriod.groups) || [];
      groups.forEach(group => {
        const items = group.statisticsItems || group.items || [];
        items.forEach(item => {
          const key = normalizeStatCategory(item.name || item.title, item.key);
          if (key && !stats[key]) {
            stats[key] = {
              home: parseStatItemValue(key, item.home, item.homeValue, item.homeTotal),
              away: parseStatItemValue(key, item.away, item.awayValue, item.awayTotal)
            };
          }
        });
      });
    }

    if (Object.keys(stats).length === 0 && doc && doc.querySelectorAll) {
      const rows = [...doc.querySelectorAll('[data-testid*="statistic" i], [class*="statItem"], [class*="statisticsRow"]')];
      rows.forEach(row => {
        const texts = [...row.children].map(c => clean(c.textContent)).filter(Boolean);
        if (texts.length >= 3) {
          const key = normalizeStatCategory(texts[1]);
          if (key && !stats[key]) {
            stats[key] = {
              home: parseStatItemValue(key, texts[0]),
              away: parseStatItemValue(key, texts[2])
            };
          }
        }
      });
    }

    return Object.keys(stats).length > 0 ? stats : null;
  }

  // O link do jogador que já entrou traz a nota colada no nome ("Mauricio6.5"): tira a nota do fim.
  function cleanPlayerName(name) {
    // Quem entrou traz ainda o minuto e quem saiu ("Arthur Gabriel71'Saiu: A. Barboza7.1"): corta no minuto.
    // Ícones do lance com texto escondido colados no fim ("Stefan GolubovicGol"): saem, sem mexer em "Golubovic".
    const ICON_TEXT = /(?:\s+|(?<=[a-zà-öø-ÿ.\d]))(?:Gol contra|Gol|Assistência|Cartão amarelo|Cartão vermelho|Own goal|Goal)$/;
    let value = String(name || '').replace(/\s*\d{1,3}(?:\+\d{1,2})?['’].*$/, '');
    for (let pass = 0; pass < 3; pass += 1) value = value.replace(ICON_TEXT, '').replace(/\s*\d{1,2}(?:[.,]\d)?\s*$/, '');
    return value.trim();
  }

  function extractLineupsFromDoc(doc, homeCoach = '', awayCoach = '') {
    if (!doc || !doc.body) return null;
    const text = doc.body.innerText || '';
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

    function parsePlayerLine(line) {
      const isCaptain = /\(c\)/i.test(line);
      const cleanLine = line.replace(/\(c\)/ig, '').trim();
      const m = cleanLine.match(/^(\d{1,2})\s*([A-Za-zÀ-ÖØ-öø-ÿ\s.'-]+)$/);
      if (!m) return null;
      if (/^[\d\s:-]+$/.test(cleanLine) || cleanLine.includes('/')) return null;
      return {
        number: m[1],
        name: m[2].trim(),
        captain: isCaptain,
        position: '',
        yellowCards: 0
      };
    }

    const formIdx = lines.findIndex(l => /^\d-\d-\d(?:-\d)?$/.test(l));
    const subIdx = lines.findIndex(l => l === 'Substituições' || l === 'Substitutes');
    if (formIdx === -1 && subIdx === -1) return null;

    const starterLines = (formIdx !== -1 && subIdx !== -1)
      ? lines.slice(formIdx + 1, subIdx)
      : [];
    const starters = starterLines.map(parsePlayerLine).filter(Boolean);

    const homeFormation = (formIdx !== -1 && lines[formIdx]) || '4-3-3';
    const awayFormMatch = lines.slice(formIdx + 1, subIdx).find(l => /^\d-\d-\d(?:-\d)?$/.test(l));
    const awayFormation = awayFormMatch || '4-2-3-1';

    const assignPositions = (players, formation) => {
      const parts = formation.split('-').map(Number);
      return players.map((p, idx) => {
        let pos = 'MF';
        if (idx === 0) pos = 'GK';
        else if (idx <= (parts[0] || 4)) pos = 'DF';
        else if (idx >= 11 - (parts[parts.length - 1] || 2)) pos = 'FW';
        return { ...p, position: pos };
      });
    };

    const homeStarters = assignPositions(starters.slice(0, 11), homeFormation);
    const awayStarters = assignPositions(starters.slice(11, 22), awayFormation);

    let allBench = [];
    const subTitle = Array.from(doc.querySelectorAll ? doc.querySelectorAll('*') : []).find(e => e.children && e.children.length === 0 && (e.textContent.trim() === 'Substituições' || e.textContent.trim() === 'Substitutes'));
    if (subTitle) {
      let cur = subTitle;
      while (cur && cur !== doc.body) {
        const parent = cur.parentElement;
        if (parent && parent.querySelectorAll) {
          const links = Array.from(parent.querySelectorAll('a[href*="/player/"], a[href*="/jogador/"]'));
          const valid = links.map(a => {
            const t = a.textContent.trim();
            const m = t.match(/^(\d+)\s*(.+)$/);
            if (!m) return null;
            const id = a.href.split('/').filter(Boolean).pop();
            return {
              number: m[1],
              name: cleanPlayerName(m[2]),
              externalId: id || '',
              position: 'BENCH',
              captain: /\(c\)/i.test(t),
              yellowCards: 0
            };
          }).filter(Boolean);
          if (valid.length >= 10) {
            allBench = valid;
            break;
          }
        }
        cur = cur.parentElement;
      }
    }

    if (!allBench.length && subIdx !== -1) {
      const benchLines = lines.slice(subIdx + 1, subIdx + 35);
      const parsed = benchLines.map(parsePlayerLine).filter(Boolean);
      allBench = parsed.map(p => ({ ...p, position: 'BENCH' }));
    }

    const half = Math.floor(allBench.length / 2);
    const homeBench = allBench.slice(0, half);
    const awayBench = allBench.slice(half);

    if (homeStarters.length < 7 && awayStarters.length < 7 && !homeBench.length && !awayBench.length) {
      return null;
    }

    return {
      source: 'sofascore',
      home: {
        source: 'sofascore',
        formation: homeFormation,
        coach: homeCoach,
        coachId: '',
        coachPhoto: '',
        starters: homeStarters,
        bench: homeBench
      },
      away: {
        source: 'sofascore',
        formation: awayFormation,
        coach: awayCoach,
        coachId: '',
        coachPhoto: '',
        starters: awayStarters,
        bench: awayBench
      }
    };
  }

  // Notas dos jogadores (SofaScore), com os números do jogo: para o "melhor em campo".
  function extractRatings(nextData) {
    const lineupsData = ((nextData && nextData.props && nextData.props.pageProps) || {}).lineups || (nextData && nextData.lineups) || null;
    if (!lineupsData) return null;
    const count = value => Math.max(0, Math.floor(Number(value) || 0));
    const list = [];
    ['home', 'away'].forEach(side => {
      const players = lineupsData[side] && Array.isArray(lineupsData[side].players) ? lineupsData[side].players : [];
      players.forEach(p => {
        const stats = (p && p.statistics) || {};
        const rating = Number(stats.rating);
        if (!Number.isFinite(rating) || rating <= 0) return;
        const pl = (p && p.player) || {};
        list.push({
          side, externalId: pl.id ? String(pl.id) : '', name: clean(pl.name || pl.shortName || ''),
          number: clean(pl.jerseyNumber || pl.shirtNumber || p.jerseyNumber || p.shirtNumber || ''),
          position: normalizePlayerPosition(p.position || pl.position),
          rating: Math.round(rating * 10) / 10,
          goals: count(stats.goals), assists: count(stats.goalAssist),
          shots: count(stats.onTargetScoringAttempt) + count(stats.shotOffTarget) + count(stats.blockedScoringAttempt),
          passes: count(stats.totalPass), accuratePasses: count(stats.accuratePass),
          photo: pl.id ? `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/player/${pl.id}/image`)}` : ''
        });
      });
    });
    return list.length ? list : null;
  }

  function extractLineups(nextData, doc, event) {
    const pageProps = (nextData && nextData.props && nextData.props.pageProps) || {};
    const lineupsData = pageProps.lineups || (nextData && nextData.lineups) || null;

    const defaultStarters = () => ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW']
      .map(position => ({ number: '', name: '', position, captain: false, yellowCards: 0 }));

    const homeCoach = clean((event && event.homeTeam && event.homeTeam.manager && event.homeTeam.manager.name) ||
      (lineupsData && lineupsData.home && lineupsData.home.manager && lineupsData.home.manager.name) || '');
    const awayCoach = clean((event && event.awayTeam && event.awayTeam.manager && event.awayTeam.manager.name) ||
      (lineupsData && lineupsData.away && lineupsData.away.manager && lineupsData.away.manager.name) || '');
    // Fotos pelo proxy de imagens do placar (como os escudos), a partir do ID do SofaScore.
    const sofaPhoto = (kind, id) => (id ? `/api/image-proxy?url=${encodeURIComponent(`https://img.sofascore.com/api/v1/${kind}/${id}/image`)}` : '');
    const managerId = side => String((event && event[`${side}Team`] && event[`${side}Team`].manager && event[`${side}Team`].manager.id) ||
      (lineupsData && lineupsData[side] && lineupsData[side].manager && lineupsData[side].manager.id) || '');
    const homeCoachPhoto = sofaPhoto('manager', managerId('home'));
    const awayCoachPhoto = sofaPhoto('manager', managerId('away'));

    if (!lineupsData || (!lineupsData.home && !lineupsData.away)) {
      const domLineups = extractLineupsFromDoc(doc, homeCoach, awayCoach);
      if (domLineups) return domLineups;

      if (homeCoach || awayCoach) {
        return {
          source: 'sofascore',
          home: { source: 'sofascore', formation: '', coach: homeCoach, coachId: '', coachPhoto: homeCoachPhoto, starters: defaultStarters(), bench: [] },
          away: { source: 'sofascore', formation: '', coach: awayCoach, coachId: '', coachPhoto: awayCoachPhoto, starters: defaultStarters(), bench: [] }
        };
      }
      return null;
    }

    const parsePlayers = (list, substitute = false) => {
      if (!Array.isArray(list)) return [];
      return list
        .filter(p => p && Boolean(p.substitute) === substitute)
        .map(p => {
          const pl = p.player || p;
          return {
            number: clean(pl.jerseyNumber || pl.shirtNumber || p.jerseyNumber || ''),
            name: clean(pl.name || pl.shortName || ''),
            position: normalizePlayerPosition(p.position || pl.position),
            captain: Boolean(p.captain || pl.captain),
            yellowCards: 0,
            externalId: pl.id ? String(pl.id) : '',
            photo: sofaPhoto('player', pl.id)
          };
        });
    };

    const homeStarters = parsePlayers(lineupsData.home && lineupsData.home.players, false);
    const homeBench = parsePlayers(lineupsData.home && lineupsData.home.players, true);
    const awayStarters = parsePlayers(lineupsData.away && lineupsData.away.players, false);
    const awayBench = parsePlayers(lineupsData.away && lineupsData.away.players, true);

    return {
      source: 'sofascore',
      home: {
        source: 'sofascore',
        formation: clean(lineupsData.home && lineupsData.home.formation),
        coach: homeCoach,
        coachId: '',
        coachPhoto: homeCoachPhoto,
        starters: homeStarters.length >= 11 ? homeStarters.slice(0, 11) : (homeStarters.concat(defaultStarters().slice(homeStarters.length))),
        bench: homeBench
      },
      away: {
        source: 'sofascore',
        formation: clean(lineupsData.away && lineupsData.away.formation),
        coach: awayCoach,
        coachId: '',
        coachPhoto: awayCoachPhoto,
        starters: awayStarters.length >= 11 ? awayStarters.slice(0, 11) : (awayStarters.concat(defaultStarters().slice(awayStarters.length))),
        bench: awayBench
      }
    };
  }

  // Gols do jogo: o SofaScore soma as cobranças de pênalti em "current" depois de uma disputa (0 × 1 vira 5 × 4);
  // o placar é current − penalties (ou display, sem current).
  function matchGoals(score) {
    if (!score) return null;
    if (typeof score.current === 'number') return Math.max(0, score.current - (typeof score.penalties === 'number' ? score.penalties : 0));
    return typeof score.display === 'number' ? score.display : null;
  }

  function extractAggregate(event, doc) {
    const homeScore = (event && event.homeScore) || {};
    const awayScore = (event && event.awayScore) || {};

    if (typeof homeScore.aggregated === 'number' && typeof awayScore.aggregated === 'number') {
      const currentHome = matchGoals(homeScore) || 0;
      const currentAway = matchGoals(awayScore) || 0;
      const aggregateHomeBase = Math.max(0, homeScore.aggregated - currentHome);
      const aggregateAwayBase = Math.max(0, awayScore.aggregated - currentAway);
      const hasPreviousLeg = Boolean(event && event.previousLegEventId);
      if (hasPreviousLeg || aggregateHomeBase > 0 || aggregateAwayBase > 0) {
        return {
          aggregateEnabled: true,
          aggregateHomeBase,
          aggregateAwayBase,
          aggregateSourceText: `Agregado: ${homeScore.aggregated} - ${awayScore.aggregated}`
        };
      }
    }

    if (doc) {
      const text = clean((doc.body && doc.body.innerText) || doc.textContent || '');
      const mAgg = text.match(/(?:agregado|aggregate|agg)\s*:?\s*(\d+)\s*[-–—:]\s*(\d+)/i);
      if (mAgg) {
        const currentHome = matchGoals(homeScore) || 0;
        const currentAway = matchGoals(awayScore) || 0;
        const aggHomeTotal = Number(mAgg[1]);
        const aggAwayTotal = Number(mAgg[2]);
        return {
          aggregateEnabled: true,
          aggregateHomeBase: Math.max(0, aggHomeTotal - currentHome),
          aggregateAwayBase: Math.max(0, aggAwayTotal - currentAway),
          aggregateSourceText: clean(mAgg[0])
        };
      }
    }

    return {
      aggregateEnabled: false,
      aggregateHomeBase: null,
      aggregateAwayBase: null,
      aggregateSourceText: ''
    };
  }

  // Jogos da rodada da competição do jogo (para a classificação ao vivo). Adiados/cancelados ficam de fora.
  const ROUND_STATUS = { notstarted: 'pending', inprogress: 'live', finished: 'finished' };
  function extractRoundFeed(event, roundEvents, now = Date.now()) {
    const tournamentId = event && event.tournament && event.tournament.uniqueTournament && event.tournament.uniqueTournament.id;
    const seasonId = event && event.season && event.season.id;
    const round = Number(event && event.roundInfo && event.roundInfo.round);
    if (!tournamentId || !seasonId || !round || !roundEvents || !Array.isArray(roundEvents.events)) return null;
    const colors = team => (team && team.teamColors ? { primary: clean(team.teamColors.primary), secondary: clean(team.teamColors.secondary), text: clean(team.teamColors.text) } : null);
    const score = value => Math.max(0, Math.min(99, Math.floor(Number(value && (value.current ?? value.display)) || 0)));
    const pens = value => Math.max(0, Math.floor(Number(value && value.penalties) || 0));
    const hasPens = item => Number.isFinite(Number(item.homeScore && item.homeScore.penalties)) && item.homeScore.penalties !== undefined && item.homeScore.penalties !== null;
    const hasAgg = item => item.homeScore && item.awayScore && item.homeScore.aggregated !== undefined && item.homeScore.aggregated !== null && Number.isFinite(Number(item.homeScore.aggregated));
    const games = roundEvents.events.map(item => {
      const status = ROUND_STATUS[clean(item && item.status && item.status.type).toLowerCase()];
      if (!status) return null;
      const home = item.homeTeam || {};
      const away = item.awayTeam || {};
      const time = item.time || {};
      const minute = status === 'live' && time.currentPeriodStartTimestamp
        ? Math.max(0, Math.floor((now / 1000 - Number(time.currentPeriodStartTimestamp) + (Number(time.initial) || 0)) / 60))
        : null;
      return {
        eventId: String(item.id || ''),
        status,
        homeExternalId: home.id ? String(home.id) : '',
        awayExternalId: away.id ? String(away.id) : '',
        homeName: clean(home.name), awayName: clean(away.name),
        homeAbbr: clean(home.nameCode || home.shortName || home.name).toUpperCase().slice(0, 8),
        awayAbbr: clean(away.nameCode || away.shortName || away.name).toUpperCase().slice(0, 8),
        homeColors: colors(home), awayColors: colors(away),
        homeScore: status === 'pending' ? 0 : Math.max(0, score(item.homeScore) - pens(item.homeScore)),
        awayScore: status === 'pending' ? 0 : Math.max(0, score(item.awayScore) - pens(item.awayScore)),
        // Copa: pênaltis e agregado (só quando o SofaScore traz) e quem passou (1 = casa, 2 = visitante).
        homePen: hasPens(item) ? pens(item.homeScore) : null,
        awayPen: hasPens(item) ? pens(item.awayScore) : null,
        homeAgg: hasAgg(item) ? Math.floor(Number(item.homeScore.aggregated)) : null,
        awayAgg: hasAgg(item) ? Math.floor(Number(item.awayScore.aggregated)) : null,
        winner: ({ 1: 'home', 2: 'away' })[Number(item.aggregatedWinnerCode || item.winnerCode)] || '',
        minute,
        // Hora de início (segundos desde 1970), para a tela de jogos da rodada mostrar o horário dos que não começaram.
        startAt: Number(item.startTimestamp) || 0
      };
    }).filter(Boolean);
    return { tournamentId: String(tournamentId), seasonId: String(seasonId), round, games };
  }

  // Classificação oficial da competição do jogo (tabela única: a primeira; `tables` diz quantas vieram).
  // Árbitro do jogo: nome, país (código), jogos apitados e cartões na carreira (vermelho direto + segundo amarelo).
  function extractReferee(event) {
    const referee = event && event.referee;
    if (!referee || !referee.name) return null;
    const count = value => Math.max(0, Math.floor(Number(value) || 0));
    return {
      name: clean(referee.name), country: clean(referee.country && referee.country.alpha2).toUpperCase().slice(0, 2),
      games: count(referee.games), yellowCards: count(referee.yellowCards), redCards: count(referee.redCards) + count(referee.yellowRedCards)
    };
  }

  function extractStandingsFeed(event, standingsJson) {
    const tournamentId = event && event.tournament && event.tournament.uniqueTournament && event.tournament.uniqueTournament.id;
    const seasonId = event && event.season && event.season.id;
    const tables = standingsJson && Array.isArray(standingsJson.standings) ? standingsJson.standings : [];
    if (!tournamentId || !seasonId || !tables.length || !Array.isArray(tables[0].rows)) return null;
    const count = value => Math.max(0, Math.floor(Number(value) || 0));
    // Uma tabela por grupo (Libertadores: "Group A"…"Group H"); rows = a primeira (tabela única).
    const readRows = list => (Array.isArray(list) ? list : []).map(row => {
      const team = (row && row.team) || {};
      if (!team.id || !team.name) return null;
      const colors = team.teamColors ? { primary: clean(team.teamColors.primary), secondary: clean(team.teamColors.secondary), text: clean(team.teamColors.text) } : null;
      return {
        position: count(row.position), externalId: String(team.id), name: clean(team.name),
        abbr: clean(team.nameCode || team.shortName || team.name).toUpperCase().slice(0, 8), colors,
        matches: count(row.matches), wins: count(row.wins), draws: count(row.draws), losses: count(row.losses),
        scoresFor: count(row.scoresFor), scoresAgainst: count(row.scoresAgainst)
      };
    }).filter(Boolean);
    const groups = tables.map(table => ({ name: clean((table && table.tournament && table.tournament.groupName) || (table && table.name)), rows: readRows(table && table.rows) }));
    const rows = groups[0].rows;
    return rows.length ? { tournamentId: String(tournamentId), seasonId: String(seasonId), tables: tables.length, rows, groups } : null;
  }

  function readSofaScoreData(doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null), explicitNextData = null) {
    const nextData = explicitNextData || extractNextData(doc, win);
    const pageProps = (nextData && nextData.props && nextData.props.pageProps) || {};
    const event = pageProps.event || (nextData && nextData.event) || null;
    const incidents = pageProps.incidents || (nextData && nextData.incidents) || [];

    if (!event) return null;

    const homeTeam = event.homeTeam || {};
    const awayTeam = event.awayTeam || {};
    const homeScore = event.homeScore || {};
    const awayScore = event.awayScore || {};
    const status = event.status || {};
    const time = event.time || {};
    const venue = event.venue || {};
    const stadium = (venue.stadium && venue.stadium.name) || venue.name || '';
    const city = (venue.city && venue.city.name) || '';
    const refereeInfo = extractReferee(event);
    const referee = refereeInfo ? refereeInfo.name : '';
    const round = (event.roundInfo && event.roundInfo.round) || null;
    const roundName = (event.roundInfo && event.roundInfo.name) || (round ? `${round}ª rodada` : '');
    const tournament = event.tournament || {};
    const competition = (tournament.uniqueTournament && tournament.uniqueTournament.name) || tournament.name || '';
    const tournamentId = tournament.uniqueTournament && tournament.uniqueTournament.id ? String(tournament.uniqueTournament.id) : '';

    const homeName = clean(homeTeam.name);
    const awayName = clean(awayTeam.name);
    if (!homeName && !awayName) return null;

    const homeAbbr = clean(homeTeam.nameCode || homeTeam.shortName || homeName.slice(0, 3)).toUpperCase();
    const awayAbbr = clean(awayTeam.nameCode || awayTeam.shortName || awayName.slice(0, 3)).toUpperCase();

    const homeExternalId = homeTeam.id ? String(homeTeam.id) : '';
    const awayExternalId = awayTeam.id ? String(awayTeam.id) : '';

    const homeCrest = homeExternalId ? `https://img.sofascore.com/api/v1/team/${homeExternalId}/image` : '';
    const awayCrest = awayExternalId ? `https://img.sofascore.com/api/v1/team/${awayExternalId}/image` : '';

    const homeColors = homeTeam.teamColors ? {
      primary: clean(homeTeam.teamColors.primary),
      secondary: clean(homeTeam.teamColors.secondary),
      text: clean(homeTeam.teamColors.text)
    } : null;

    const awayColors = awayTeam.teamColors ? {
      primary: clean(awayTeam.teamColors.primary),
      secondary: clean(awayTeam.teamColors.secondary),
      text: clean(awayTeam.teamColors.text)
    } : null;

    const scoreHome = matchGoals(homeScore);
    const scoreAway = matchGoals(awayScore);

    const period = normalizePeriod(status.description, status.code);
    const { clock, precision: clockPrecision } = calculateClock(event, doc);

    // Acréscimos
    let additionalTime = 0;
    if (period === '1º tempo') additionalTime = Number(time.injuryTime1) || 0;
    else if (period === '2º tempo') additionalTime = Number(time.injuryTime2) || 0;
    else additionalTime = 0;

    const goals = extractGoals(incidents);
    const cards = extractCards(incidents);
    const substitutions = extractSubstitutions(incidents);
    const lineups = extractLineups(nextData, doc, event);
    const ratings = extractRatings(nextData);
    const stats = extractStats(nextData, doc);
    const aggregate = extractAggregate(event, doc);
    const shootout = extractPenaltyShootout(nextData, event, incidents, doc);
    const roundFeed = pageProps.roundEvents ? extractRoundFeed(event, pageProps.roundEvents) : null;
    const standingsFeed = pageProps.standingsTotal ? extractStandingsFeed(event, pageProps.standingsTotal) : null;

    const sentOff = c => c.hasPlayer !== false && (c.cardType === 'red' || c.cardType === 'secondYellow' || c.cardType === 'yellowRed') && onPitchAtCard(c, lineups, substitutions);
    const redCardsHome = cards.filter(c => c.isHome && sentOff(c)).length;
    const redCardsAway = cards.filter(c => !c.isHome && sentOff(c)).length;

    let currentUrl = (win && win.location && win.location.href) || '';
    if (event.id && currentUrl && !currentUrl.includes('#id:')) {
      currentUrl = `${currentUrl}#id:${event.id}`;
    }
    const currentTitle = (doc && doc.title) || '';

    return {
      source: 'windows-background-feeder',
      provider: 'sofascore',
      url: currentUrl,
      title: currentTitle,
      eventId: event.id ? String(event.id) : '',
      homeName,
      awayName,
      homeAbbr,
      awayAbbr,
      homeCrest,
      awayCrest,
      homeExternalId,
      awayExternalId,
      homeColors,
      awayColors,
      scoreHome,
      scoreAway,
      scoreHomeP1: typeof homeScore.period1 === 'number' ? homeScore.period1 : null,
      scoreAwayP1: typeof awayScore.period1 === 'number' ? awayScore.period1 : null,
      scoreHomeP2: typeof homeScore.period2 === 'number' ? homeScore.period2 : null,
      scoreAwayP2: typeof awayScore.period2 === 'number' ? awayScore.period2 : null,
      period,
      periodLabel: period,
      status: period || clean(status.description),
      statusCode: status.code ?? null,
      statusType: clean(status.type),
      startTimestamp: Number(event && event.startTimestamp) || 0,
      clock,
      clockPrecision,
      additionalTime,
      aggregateEnabled: aggregate.aggregateEnabled,
      aggregateHomeBase: aggregate.aggregateHomeBase,
      aggregateAwayBase: aggregate.aggregateAwayBase,
      aggregateSourceText: aggregate.aggregateSourceText,
      penaltyShootoutDetected: shootout.penaltyShootoutDetected,
      penaltyShootoutActive: shootout.penaltyShootoutActive,
      penaltyShootoutFinished: shootout.penaltyShootoutFinished,
      penaltyScoreHome: shootout.penaltyScoreHome,
      penaltyScoreAway: shootout.penaltyScoreAway,
      penaltyKicks: shootout.penaltyKicks,
      stadium,
      city,
      venue: { stadium, city },
      referee,
      refereeInfo,
      round,
      roundName,
      competition,
      tournamentId,
      redCardsHome,
      redCardsAway,
      goals,
      cards,
      substitutions,
      lineups,
      ratings,
      stats,
      roundFeed,
      standingsFeed,
      provider: 'sofascore',
      readAt: Date.now()
    };
  }

  // Cache e sincronização de dados ao vivo do SofaScore dentro do Edge
  let liveDataCache = {
    eventId: '',
    event: null,
    incidents: null,
    lineups: null,
    stats: null,
    lastFetchedAt: 0,
    lastLineupsAt: 0,
    lastStatsAt: 0,
    roundEvents: null,
    lastRoundAt: 0,
    standings: null,
    lastStandingsAt: 0
  };

  async function fetchLiveSofaScore(eventId, win) {
    if (!eventId || !win || typeof win.fetch !== 'function') return null;
    const now = Date.now();
    // Limite de 5 segundos para respeitar taxa do Cloudflare
    if (liveDataCache.eventId === eventId && now - liveDataCache.lastFetchedAt < 5000) {
      return liveDataCache;
    }
    try {
      // Provável: a cada minuto até a oficial. Confirmada: só durante o jogo (as notas mudam), a cada minuto, e uma
      // última vez depois do fim (notas finais).
      const statusType = String((liveDataCache.event && liveDataCache.event.status && liveDataCache.event.status.type) || '').toLowerCase();
      const lineupsStale = now - liveDataCache.lastLineupsAt > 60000;
      const finalPending = statusType === 'finished' && !liveDataCache.lineupsFinal;
      const shouldFetchLineups = !liveDataCache.lineups
        || (liveDataCache.lineups.confirmed !== true && lineupsStale)
        || (statusType === 'inprogress' && lineupsStale)
        || finalPending;
      if (finalPending) liveDataCache.lineupsFinal = true;
      const shouldFetchStats = !liveDataCache.stats || now - liveDataCache.lastStatsAt > 10000;

      const fetchEndpoint = async path => {
        try {
          const direct = await win.fetch(path);
          if (direct && direct.ok) return direct;
        } catch {}
        try {
          const apiHost = await win.fetch(`https://api.sofascore.com${path}`);
          if (apiHost && apiHost.ok) return apiHost;
        } catch {}
        return null;
      };

      const evPromise = fetchEndpoint(`/api/v1/event/${eventId}`);
      const incPromise = fetchEndpoint(`/api/v1/event/${eventId}/incidents`);
      const statPromise = shouldFetchStats ? fetchEndpoint(`/api/v1/event/${eventId}/statistics`) : null;
      const linPromise = shouldFetchLineups ? fetchEndpoint(`/api/v1/event/${eventId}/lineups`) : null;

      // Jogos da rodada (a cada 30 s), com a competição/temporada/rodada do evento já conhecido.
      const known = liveDataCache.event;
      const ut = known && known.tournament && known.tournament.uniqueTournament && known.tournament.uniqueTournament.id;
      const season = known && known.season && known.season.id;
      const roundNumber = known && known.roundInfo && known.roundInfo.round;
      const shouldFetchRound = Boolean(ut && season && roundNumber) && now - liveDataCache.lastRoundAt > 30000;
      const roundPromise = shouldFetchRound ? fetchEndpoint(`/api/v1/unique-tournament/${ut}/season/${season}/events/round/${roundNumber}`) : null;
      // Classificação oficial (a cada 2 min).
      const shouldFetchStandings = Boolean(ut && season) && now - liveDataCache.lastStandingsAt > 120000;
      const standingsPromise = shouldFetchStandings ? fetchEndpoint(`/api/v1/unique-tournament/${ut}/season/${season}/standings/total`) : null;

      const [evRes, incRes, statRes, linRes, roundRes, standingsRes] = await Promise.all([evPromise, incPromise, statPromise, linPromise, roundPromise, standingsPromise]);
      const standingsJson = standingsRes && standingsRes.ok ? await standingsRes.json().catch(() => null) : null;
      if (standingsJson && Array.isArray(standingsJson.standings)) {
        liveDataCache.standings = standingsJson;
        liveDataCache.lastStandingsAt = now;
      }
      const roundJson = roundRes && roundRes.ok ? await roundRes.json().catch(() => null) : null;
      if (roundJson && Array.isArray(roundJson.events)) {
        liveDataCache.roundEvents = roundJson;
        liveDataCache.lastRoundAt = now;
      }

      const eventJson = evRes && evRes.ok ? await evRes.json().catch(() => null) : null;
      const incJson = incRes && incRes.ok ? await incRes.json().catch(() => null) : null;
      const statJson = statRes && statRes.ok ? await statRes.json().catch(() => null) : null;
      const linJson = linRes && linRes.ok ? await linRes.json().catch(() => null) : null;

      liveDataCache.eventId = eventId;
      if (eventJson && eventJson.event) liveDataCache.event = eventJson.event;
      if (incJson && Array.isArray(incJson.incidents)) liveDataCache.incidents = incJson.incidents;
      if (statJson && Array.isArray(statJson.statistics)) {
        liveDataCache.stats = statJson.statistics;
        liveDataCache.lastStatsAt = now;
      }
      if (linJson) {
        liveDataCache.lineups = linJson;
        liveDataCache.lastLineupsAt = now;
      }
      liveDataCache.lastFetchedAt = now;
      return liveDataCache;
    } catch {
      return liveDataCache.event ? liveDataCache : null;
    }
  }

  // Registra no objeto window para execução dentro do Edge via CDP
  if (typeof window !== 'undefined') {
    window.PlacarStudioSofaScoreReader = (doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null)) => {
      const currentDoc = doc || (typeof document !== 'undefined' ? document : null);
      const currentWin = win || (typeof window !== 'undefined' ? window : null);
      const nextData = extractNextData(currentDoc, currentWin);
      const pageProps = (nextData && nextData.props && nextData.props.pageProps) || {};
      const baseEvent = pageProps.event || (nextData && nextData.event) || null;

      let eventId = (baseEvent && baseEvent.id ? String(baseEvent.id) : '');
      if (!eventId && currentWin && currentWin.location && currentWin.location.hash) {
        const m = currentWin.location.hash.match(/#id:(\d+)/);
        if (m) eventId = m[1];
      }

      if (eventId && currentWin && typeof currentWin.fetch === 'function') {
        fetchLiveSofaScore(eventId, currentWin);
      }

      let syntheticNextData = null;
      if (liveDataCache && (liveDataCache.event || liveDataCache.incidents || liveDataCache.lineups || liveDataCache.stats)) {
        syntheticNextData = {
          props: {
            pageProps: {
              ...(pageProps || {}),
              event: liveDataCache.event || pageProps.event || (nextData && nextData.event),
              incidents: liveDataCache.incidents || pageProps.incidents || (nextData && nextData.incidents) || [],
              lineups: liveDataCache.lineups || pageProps.lineups || (nextData && nextData.lineups),
              statistics: liveDataCache.stats || pageProps.statistics || (nextData && nextData.statistics) || [],
              roundEvents: liveDataCache.roundEvents || null,
              standingsTotal: liveDataCache.standings || null
            }
          }
        };
      }

      return readSofaScoreData(currentDoc, currentWin, syntheticNextData || nextData);
    };
  }

  // Exporta para uso em testes unitários em Node
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      readSofaScoreData,
      extractNextData,
      normalizePeriod,
      calculateClock,
      extractGoals,
      extractCards,
      extractSubstitutions,
      onPitchAtCard,
      extractLineups,
      cleanPlayerName,
      normalizePlayerPosition,
      normalizeStatCategory,
      parseStatNumber,
      extractStats,
      extractLineups,
      extractAggregate,
      extractPenaltyShootout,
      extractRoundFeed,
      extractRatings,
      extractStandingsFeed,
      extractReferee
    };
  }
})();
