(function () {
  'use strict';

  const { api, clockSeconds, formatClock, isTimedPeriod, displayClockSeconds, showPeriodLabel, periods, visualItems, resolveGame, redCardSlots, goalEvents, nameRevealStep, clockWidthTemplate, model3Snapshot, scorerPhoto, model3StatSnapshot } = window.Placar;
  const $ = selector => document.querySelector(selector);
  const requestedVisualId = new URLSearchParams(location.search).get('visual') || '';
  const measureContext = document.createElement('canvas').getContext('2d');
  let state;
  let lastRevision = -1;
  let lastClockLayoutToken = '';
  let lastScoreToken = '';
  let lastIdentityToken = '';
  let polling = false;
  let pendingTextFit = true;
  let lastRedCardToken = '';
  let lastLineupToken = '';
  let lastBackgroundToken = '';
  let lineupTimers = [];
  // Durações-base (em ms) das animações do placar padrão; multiplicadas pela velocidade configurada.
  const ENTER_MS = 1100;
  const LEAVE_MS = 700;
  const GOAL_MS = 3200;
  let lastScoreSnapshot = null;
  let stageShown = null;
  let stageTimer = 0;
  const goalQueue = [];
  let goalPlaying = false;
  let goalTimer = 0;
  let lastGoalTestId = null;
  let lastScorerId = null;
  let lastStatShowId = null;
  let lastCardShowId = null;
  let lastSubShowId = null;
  let lastVarShowId = null;
  // Faixa "Confronto do jogo": troca de linha a cada 3 s (entrada da faixa: 1716 ms).
  const TIE_STRIP_IN = 1716;
  const TIE_STRIP_STEP = 3000;
  let tieStripId = 0;
  let tieStripStart = 0;
  let tieStripRow = null;
  setInterval(() => {
    if (tieStripRow === null) return;
    const row = Math.max(0, Math.floor((performance.now() - tieStripStart - TIE_STRIP_IN) / TIE_STRIP_STEP));
    if (row !== tieStripRow) renderScoreboard();
  }, 500);
  // Aviso automático da classificação ao vivo: últimas posições dos times do jogo.
  let autoTableKey = null;
  let autoTablePositions = null;
  // Nome no placar: a sigla sai por cima e o nome entra por baixo (e o contrário na volta).
  const NAME_OUT_MS = 240;
  const NAME_IN_MS = 420;
  let nameRevealMemory = null;
  let nameRevealTimer = 0;
  const nameShown = { home: false, away: false };
  const NAME_MAX_EXTRA = 520;
  const nameOpen = { home: false, away: false };
  let barExtra = 0;
  let barShrinkTimer = 0;
  const nameSwapTimers = { home: [], away: [] };

  function selectedOutput() {
    const availableVisuals = visualItems(state);
    const visual = requestedVisualId
      ? availableVisuals.find(item => item && item.id === requestedVisualId)
      : availableVisuals[0];
    const module = visual && visual.modules && visual.modules.scoreboard ? visual.modules.scoreboard : {};
    const lineupModule = visual && visual.modules && visual.modules.lineup ? visual.modules.lineup : {};
    const backgroundModule = visual && visual.modules && visual.modules.background ? visual.modules.background : {};
    const backgroundGameId = backgroundModule.followScoreboardGame !== false
      ? module.gameId || backgroundModule.gameId
      : backgroundModule.gameId;
    return {
      visual,
      module,
      game: visual ? resolveGame(state, module.gameId) : null,
      lineupModule,
      lineupGame: visual ? resolveGame(state, lineupModule.gameId) : null,
      backgroundModule,
      backgroundGame: visual ? resolveGame(state, backgroundGameId) : null
    };
  }

  function currentGame() {
    return selectedOutput().game;
  }

  function bounded(value, minimum, maximum, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
  }

  function finiteValue(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function text(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value == null ? '' : String(value);
  }

  function motionFactor() {
    return 1 / bounded(state && state.visual && state.visual.animationSpeed, .25, 2.5, 1);
  }

  function measuredTextWidth(element) {
    if (!element || !measureContext) return 0;
    const style = getComputedStyle(element);
    const size = Number.parseFloat(style.fontSize) || 16;
    measureContext.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const content = element.textContent || '';
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    return measureContext.measureText(content).width + Math.max(0, content.length - 1) * spacing;
  }

  // Largura do relógio medida no molde com o dígito mais largo: a cápsula não muda a cada segundo.
  function measuredClockWidth(element) {
    if (!element || !measureContext) return 0;
    const style = getComputedStyle(element);
    const size = Number.parseFloat(style.fontSize) || 16;
    measureContext.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const widest = [...'0123456789'].reduce((best, digit) => measureContext.measureText(digit).width > measureContext.measureText(best).width ? digit : best, '0');
    const content = clockWidthTemplate(element.textContent, widest);
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    return measureContext.measureText(content).width + Math.max(0, content.length - 1) * spacing;
  }

  function measuredAtSize(element, size) {
    if (!element || !measureContext) return 0;
    const maximum = Math.max(10, Number(size) || 10);
    element.style.fontSize = `${maximum}px`;
    return measuredTextWidth(element);
  }

  function fitText(selector, maximum, padding = 8, containerSelector = '', fixedWidth = 0) {
    const element = $(selector);
    const container = containerSelector ? $(containerSelector) : element;
    if (!element || !container || !measureContext) return false;
    const containerWidth = fixedWidth || container.clientWidth;
    if (!Number.isFinite(containerWidth) || containerWidth <= padding) return false;
    const maxSize = Math.max(12, Number(maximum) || 12);
    element.style.fontSize = `${maxSize}px`;
    const available = Math.max(12, containerWidth - padding);
    const style = getComputedStyle(element);
    measureContext.font = `${style.fontStyle} ${style.fontWeight} ${maxSize}px ${style.fontFamily}`;
    const content = element.textContent || '';
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    const required = measureContext.measureText(content).width + Math.max(0, content.length - 1) * spacing;
    if (required > available) element.style.fontSize = `${Math.max(12, Math.floor(maxSize * available / required * 10) / 10)}px`;
    return true;
  }

  function fitScoreText(visual) {
    if (!visual) return;
    const fitted = [
      fitText('#competitionText', visual.competitionFontSize, 70, '#competitionStrip'),
      fitText('#homeAbbr', visual.teamFontSize, 8, '', teamCodeWidth('home')),
      fitText('#awayAbbr', visual.teamFontSize, 8, '', teamCodeWidth('away')),
      fitText('#homeScore', visual.scoreFontSize),
      fitText('#awayScore', visual.scoreFontSize),
      fitText('#penaltyHomeAbbr', 82, 12),
      fitText('#penaltyAwayAbbr', 82, 12),
      fitText('#simpleCompetitionText', 26, 48, '#simpleCompetitionStrip'),
      fitText('#simpleHomeAbbr', 78, 28, '.simple-team.home .simple-team-code'),
      fitText('#simpleAwayAbbr', 78, 28, '.simple-team.away .simple-team-code')
    ];
    pendingTextFit = fitted.some(result => !result);
  }

  function renderCompetitionLayout(visual, boardWidth, aggregateEnabled) {
    const strips = $('.top-strips');
    const competition = $('#competitionText');
    const aggregateLabel = $('#aggregateStrip span');
    const aggregateScore = $('#aggregateText');
    if (!strips || !competition) return;
    const maximumFont = Math.max(14, Number(visual.competitionFontSize) || 40);
    const maximumAvailable = Math.max(500, boardWidth - 40);
    const requiredCompetition = Math.ceil(measuredAtSize(competition, maximumFont) + 70);
    let competitionWidth = bounded(requiredCompetition, 849, maximumAvailable, 849);
    let aggregateWidth = 520;
    if (aggregateEnabled) {
      const aggregateRequired = measuredTextWidth(aggregateLabel) + measuredTextWidth(aggregateScore) + 130;
      aggregateWidth = bounded(Math.ceil(aggregateRequired), 370, Math.min(560, maximumAvailable * .46), 500);
      competitionWidth = Math.max(390, maximumAvailable - 20 - aggregateWidth);
      if (competitionWidth + aggregateWidth + 20 > maximumAvailable) {
        aggregateWidth = Math.max(330, maximumAvailable - competitionWidth - 20);
      }
    }
    strips.style.setProperty('--competition-strip-width', `${Math.round(competitionWidth)}px`);
    strips.style.setProperty('--aggregate-strip-width', `${Math.round(aggregateWidth)}px`);
  }

  function setImage(selector, source) {
    const image = $(selector);
    if (!image) return;
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => {
      if (source && !image.dataset.proxyRetried && /^https?:\/\//i.test(source)) {
        image.dataset.proxyRetried = 'true';
        image.src = `/api/image-proxy?url=${encodeURIComponent(source)}`;
        return;
      }
      image.style.display = 'none';
    };
    if (source) {
      delete image.dataset.proxyRetried;
      if (image.src !== source) image.src = source;
      image.style.display = 'block';
    } else {
      image.removeAttribute('src');
      image.style.display = 'none';
    }
  }

  function pulse(selector, className) {
    const element = $(selector);
    if (!element) return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
  }

  function safeBackgroundImage(value) {
    const source = String(value || '').trim();
    if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(source)) return source;
    if (/^(https?:\/\/|\/|assets\/)[^\s]{1,12000000}$/i.test(source)) return source;
    return 'assets/background-default.png';
  }

  function safeChatUrl(value) {
    try {
      const url = new URL(String(value || ''));
      const host = url.hostname.toLowerCase();
      if (url.protocol !== 'https:' || (host !== 'botrix.live' && !host.endsWith('.botrix.live'))) return '';
      if (!url.pathname.startsWith('/widgets/chat/')) return '';
      return url.href;
    } catch { return ''; }
  }

  function renderBackgroundTrack(selector, name) {
    const track = $(selector);
    const label = String(name || '').trim().toLocaleUpperCase('pt-BR') || 'TIME';
    if (track.dataset.label === label && track.children.length) return;
    track.dataset.label = label;
    track.textContent = '';
    for (let index = 0; index < 18; index += 1) {
      const item = document.createElement('span');
      item.textContent = label;
      track.appendChild(item);
    }
  }

  function renderBackgroundModule() {
    if (!state) return;
    const { visual, backgroundModule: module, backgroundGame: game } = selectedOutput();
    const stage = $('#backgroundStage');
    const enabled = Boolean(visual && module && module.enabled === true && game);
    stage.classList.toggle('is-hidden', !enabled);
    if (!enabled) {
      lastBackgroundToken = '';
      return;
    }
    const teams = game.teams || {};
    const home = teams.home || {};
    const away = teams.away || {};
    const token = JSON.stringify([game.id, teams, module]);
    if (token === lastBackgroundToken) return;
    lastBackgroundToken = token;

    const root = document.documentElement.style;
    const homeColor = module.useTeamColors !== false ? home.primary : module.homeColor;
    const awayColor = module.useTeamColors !== false ? away.primary : module.awayColor;
    root.setProperty('--background-home', homeColor || '#ef0800');
    root.setProperty('--background-away', awayColor || '#2000c7');
    root.setProperty('--background-bar-text', module.barTextColor || '#ffffff');
    root.setProperty('--background-bar-height', `${bounded(module.barHeight, 32, 180, 60)}px`);
    root.setProperty('--background-bar-text-size', `${bounded(module.barTextSize, 18, 96, 46)}px`);
    root.setProperty('--background-bar-gap', `${bounded(module.barGap, 10, 180, 58)}px`);
    root.setProperty('--background-brightness', bounded(module.brightness, .25, 2, 1));
    root.setProperty('--background-chat-scale', bounded(module.chatScale, .5, 2, 1));
    root.setProperty('--background-chat-opacity', bounded(module.chatOpacity, .1, 1, 1));
    root.setProperty('--background-chat-frame', module.chatFrameColor || '#000000');
    root.setProperty('--background-chat-surface', module.chatSurfaceColor || '#ffffff');
    root.setProperty('--background-chat-text', module.chatTextColor || '#ffffff');
    root.setProperty('--background-chat-radius', `${bounded(module.chatRadius, 0, 80, 17)}px`);
    root.setProperty('--background-chat-padding', `${bounded(module.chatPadding, 0, 50, 18)}px`);

    const image = $('#backgroundImage');
    const imageSource = safeBackgroundImage(module.image);
    image.style.backgroundImage = `url(${JSON.stringify(imageSource)})`;
    image.style.backgroundSize = module.imageFit === 'contain' ? 'contain' : module.imageFit === 'stretch' ? '100% 100%' : 'cover';
    $('#backgroundHomeBar').hidden = module.showBars === false;
    $('#backgroundAwayBar').hidden = module.showBars === false;
    renderBackgroundTrack('#backgroundHomeTrack', home.name || home.abbr || 'MANDANTE');
    renderBackgroundTrack('#backgroundAwayTrack', away.name || away.abbr || 'VISITANTE');

    const chat = $('#backgroundChat');
    chat.hidden = module.showChat === false;
    chat.style.left = `${finiteValue(module.chatX, 1146)}px`;
    chat.style.top = `${finiteValue(module.chatY, 504)}px`;
    chat.style.width = `${bounded(module.chatWidth, 240, 1920, 746)}px`;
    chat.style.height = `${bounded(module.chatHeight, 160, 1080, 480)}px`;
    chat.classList.toggle('no-title', module.showChatTitle === false);
    text('#backgroundChatTitle', module.chatTitle || 'CHAT');
    const frame = $('#backgroundChatFrame');
    const chatUrl = safeChatUrl(module.chatUrl);
    chat.classList.toggle('invalid', !chatUrl);
    if (chatUrl && frame.dataset.url !== chatUrl) {
      frame.dataset.url = chatUrl;
      frame.src = chatUrl;
    } else if (!chatUrl && frame.dataset.url) {
      frame.dataset.url = '';
      frame.src = 'about:blank';
    }
  }

  function penaltyScore(kicks) {
    return (kicks || []).filter(value => value === true).length;
  }

  function penaltyRounds() {
    const game = currentGame();
    return Array.isArray(game && game.penalties && game.penalties.rounds) && game.penalties.rounds.length
      ? game.penalties.rounds
      : [{ id: 'round_1', name: 'Rodada 1', home: [null, null, null, null, null], away: [null, null, null, null, null] }];
  }

  function activePenaltyRound() {
    const rounds = penaltyRounds();
    const game = currentGame();
    return rounds.find(round => round.id === game.penalties.activeRoundId) || rounds[0];
  }

  function totalPenaltyScore(side) {
    return penaltyRounds().reduce((total, round) => total + penaltyScore(round[side]), 0);
  }

  function renderClock(match) {
    const shortPeriods = {
      PRE_GAME: 'PRÉ-JOGO', WARMUP: 'AQUECIMENTO', FIRST_HALF: '1º T', HALF_TIME: 'INTERVALO',
      SECOND_HALF: '2º T', EXTRA_FIRST: '1º T PRO', EXTRA_INTERVAL: 'INT PRORROGAÇÃO', EXTRA_SECOND: '2º T PRO',
      PENALTY_WAIT: 'PENALIDADES', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL'
    };
    const timedPeriod = isTimedPeriod(match.period);
    const contextOnly = ['PRE_GAME', 'WARMUP', 'HALF_TIME', 'EXTRA_INTERVAL', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'].includes(match.period);
    const showPeriod = showPeriodLabel(match.period, match.clock);
    const additional = timedPeriod ? Math.max(0, Number(match.additionalTime) || 0) : 0;
    const totalClockSec = clockSeconds(match.clock);
    const isStoppage = timedPeriod && (
      match.period === 'FIRST_HALF' ? totalClockSec >= 45 * 60 :
      match.period === 'SECOND_HALF' ? totalClockSec >= 90 * 60 :
      match.period === 'EXTRA_FIRST' ? totalClockSec >= 105 * 60 :
      match.period === 'EXTRA_SECOND' ? totalClockSec >= 120 * 60 : false
    );
    const hasAddedBar = timedPeriod && (additional > 0 || isStoppage);
    const addedTextValue = additional > 0 ? `+${additional}` : (isStoppage ? '+' : '');
    const capsule = $('#clockCapsule');
    const periodLabel = $('#periodLabel');
    const clock = $('#clockText');
    const simplePeriodLabel = $('#simplePeriodLabel');
    const simpleClock = $('#simpleClockText');
    const displayedSeconds = displayClockSeconds(match.period, match.clock);
    const clockValue = formatClock(displayedSeconds, match.clock);
    text('#periodLabel', shortPeriods[match.period] || periods[match.period] || match.period);
    text('#clockText', clockValue);
    text('#additionalText', addedTextValue);
    text('#simplePeriodLabel', shortPeriods[match.period] || periods[match.period] || match.period);
    text('#simpleClockText', clockValue);
    text('#simpleAdditionalText', addedTextValue);
    const minutesOnly = match.clock && match.clock.precision === 'minutes';
    const threeDigitMinutes = Math.floor(displayedSeconds / 60) >= 100;
    periodLabel.hidden = !showPeriod;
    periodLabel.setAttribute('aria-hidden', String(!showPeriod));
    simplePeriodLabel.hidden = !showPeriod;
    simplePeriodLabel.setAttribute('aria-hidden', String(!showPeriod));
    capsule.style.setProperty('--clock-text-width', minutesOnly ? 'auto' : threeDigitMinutes ? '6.25ch' : '5.25ch');
    clock.hidden = contextOnly;
    clock.setAttribute('aria-hidden', String(contextOnly));
    capsule.classList.toggle('context-only', contextOnly);
    capsule.classList.toggle('has-added', hasAddedBar);
    const simpleCapsule = $('#simpleClockCapsule');
    simpleCapsule.style.setProperty('--simple-clock-text-width', minutesOnly ? 'auto' : threeDigitMinutes ? '6.2ch' : '5.2ch');
    simpleClock.hidden = contextOnly;
    simpleClock.setAttribute('aria-hidden', String(contextOnly));
    simpleCapsule.classList.toggle('context-only', contextOnly);
    simpleCapsule.classList.toggle('has-added', hasAddedBar);

    const labelWidth = showPeriod ? measuredTextWidth(periodLabel) : 0;
    const clockWidth = contextOnly ? 0 : measuredClockWidth(clock);
    const addedWidth = hasAddedBar ? measuredTextWidth($('#additionalText')) : 0;
    const mainWidth = contextOnly
      ? bounded(Math.ceil(labelWidth + 105), 300, 650, 430)
      : showPeriod
        ? bounded(Math.ceil(labelWidth + clockWidth + 130), 365, 760, 416)
        : bounded(Math.ceil(clockWidth + 110), 300, 620, 340);
    const extraWidth = bounded(Math.ceil(addedWidth + 86), 132, 210, 164);
    capsule.style.setProperty('--clock-main-width', `${mainWidth}px`);
    capsule.style.setProperty('--clock-added-width', `${extraWidth}px`);

    const simpleLabelWidth = showPeriod ? measuredTextWidth(simplePeriodLabel) : 0;
    const simpleClockWidth = contextOnly ? 0 : measuredClockWidth(simpleClock);
    const simpleAddedWidth = hasAddedBar ? measuredTextWidth($('#simpleAdditionalText')) : 0;
    const simpleMainWidth = contextOnly
      ? bounded(Math.ceil(simpleLabelWidth + 64), 250, 390, 250)
      : showPeriod
        ? bounded(Math.ceil(simpleLabelWidth + simpleClockWidth + 66), 250, 390, 250)
        : bounded(Math.ceil(simpleClockWidth + 58), 250, 390, 250);
    const simpleExtraWidth = bounded(Math.ceil(simpleAddedWidth + 62), 116, 170, 116);
    simpleCapsule.style.setProperty('--simple-main-width', `${simpleMainWidth}px`);
    simpleCapsule.style.setProperty('--simple-added-width', `${simpleExtraWidth}px`);

    const token = `${contextOnly}:${showPeriod}:${hasAddedBar}:${Math.round(mainWidth)}:${Math.round(extraWidth)}:${Math.round(simpleMainWidth)}:${Math.round(simpleExtraWidth)}:${match.period}:${minutesOnly}:${threeDigitMinutes}`;
    if (lastClockLayoutToken && token !== lastClockLayoutToken) {
      capsule.classList.remove('layout-pulse');
      void capsule.offsetWidth;
      capsule.classList.add('layout-pulse');
    }
    lastClockLayoutToken = token;
  }

  function renderRedCardPoints(side, count) {
    const container = $(`#simple${side === 'home' ? 'Home' : 'Away'}RedCards`);
    const slots = redCardSlots(side, count, 5);
    [...container.children].forEach((dot, index) => {
      const wasActive = dot.classList.contains('active');
      dot.classList.toggle('active', slots[index]);
      if (!wasActive && slots[index]) {
        dot.classList.remove('card-change');
        void dot.offsetWidth;
        dot.classList.add('card-change');
      }
    });
    container.setAttribute('aria-label', `${Math.max(0, Number(count) || 0)} cartão(ões) vermelho(s) ${side === 'home' ? 'da casa' : 'do visitante'}`);
  }

  function renderDots(selector, kicks, success, miss) {
    const container = $(selector);
    const values = Array.isArray(kicks) ? kicks : [null, null, null, null, null];
    const token = JSON.stringify(values);
    if (container.dataset.token === token) return;
    container.dataset.token = token;
    container.textContent = '';
    container.classList.toggle('many', values.length > 5);
    values.forEach(value => {
      const dot = document.createElement('i');
      dot.className = `penalty-dot${value === true ? ' success' : value === false ? ' miss' : ''}`;
      if (value === true) dot.style.background = success || '#27ff00';
      if (value === false) dot.style.background = miss || '#ff2d2d';
      container.appendChild(dot);
    });
  }

  // Entrada e saída em etapas do placar padrão; o simplificado e os pênaltis mantêm a transição antiga.
  function setStageVisible(stage, show, animated) {
    if (show === stageShown) return;
    stageShown = show;
    clearTimeout(stageTimer);
    stage.classList.remove('is-entering', 'is-leaving');
    if (!animated) {
      stage.classList.toggle('is-hidden', !show);
      return;
    }
    if (show) {
      stage.classList.remove('is-hidden');
      void stage.offsetWidth;
      stage.classList.add('is-entering');
      stageTimer = setTimeout(() => stage.classList.remove('is-entering'), ENTER_MS * motionFactor());
    } else {
      cancelGoals(stage);
      stage.classList.add('is-leaving');
      stageTimer = setTimeout(() => {
        stage.classList.remove('is-leaving');
        stage.classList.add('is-hidden');
      }, LEAVE_MS * motionFactor());
    }
  }

  // Gols entram em fila: cada faixa toca inteira antes da próxima.
  function queueGoal(stage, side, team) {
    goalQueue.push({
      side,
      color: team.primary || (side === 'home' ? '#e33b2f' : '#1769d2'),
      textColor: team.textColor || '#ffffff'
    });
    if (!goalPlaying) playNextGoal(stage);
  }

  function playNextGoal(stage) {
    const goal = goalQueue.shift();
    if (!goal) {
      goalPlaying = false;
      return;
    }
    goalPlaying = true;
    const banner = $('#goalBanner');
    banner.dataset.side = goal.side;
    banner.style.setProperty('--goal-color', goal.color);
    banner.style.setProperty('--goal-text', goal.textColor);
    stage.dataset.goalSide = goal.side;
    stage.classList.remove('goal-active');
    void stage.offsetWidth;
    stage.classList.add('goal-active');
    goalTimer = setTimeout(() => {
      stage.classList.remove('goal-active');
      pulse(`#${goal.side}Score`, 'score-change');
      playNextGoal(stage);
    }, GOAL_MS * motionFactor());
  }

  function cancelGoals(stage) {
    goalQueue.length = 0;
    clearTimeout(goalTimer);
    goalPlaying = false;
    stage.classList.remove('goal-active');
  }

  function teamCodeText(team, side, revealed) {
    const abbr = team.abbr || (side === 'home' ? 'CAS' : 'FOR');
    const name = String(team.name || '').trim().toLocaleUpperCase('pt-BR');
    return revealed && name ? name : abbr;
  }

  function codeSelectors(side) {
    return side === 'home' ? ['#homeAbbr', '#simpleHomeAbbr'] : ['#awayAbbr', '#simpleAwayAbbr'];
  }

  // Com o nome aberto, o texto fica só dentro da faixa colorida, antes da ponta arredondada.
  // As duas faixas crescem juntas, sempre do tamanho da que precisa de mais espaço.
  function layoutNumber(name, fallback) {
    const stage = $('#scoreStage');
    return stage ? Number.parseFloat(getComputedStyle(stage).getPropertyValue(name)) || fallback : fallback;
  }

  function teamCodeBaseWidth(open = false) {
    const stage = $('#scoreStage');
    if (!stage || !stage.clientWidth) return 0;
    const outer = layoutNumber('--score-code-outer', 245);
    const inner = open ? layoutNumber('--score-bar-gap', 332) + layoutNumber('--score-name-margin', 40) : layoutNumber('--score-code-inner', 258);
    return Math.max(0, stage.clientWidth / 2 - outer - inner);
  }

  function teamCodeWidth(side) {
    const base = teamCodeBaseWidth(nameOpen[side]);
    return base ? base + barExtra : 0;
  }

  function textWidthAt(element, content, size) {
    const style = getComputedStyle(element);
    measureContext.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    const spacing = Number.parseFloat(style.letterSpacing) || 0;
    return measureContext.measureText(content).width + Math.max(0, content.length - 1) * spacing;
  }

  // Quanto as faixas crescem para o nome caber, dentro da faixa, no tamanho que a sigla tinha.
  function nameExtraFor(side, team, visual) {
    const element = $(side === 'home' ? '#homeAbbr' : '#awayAbbr');
    const closed = teamCodeBaseWidth(false);
    const open = teamCodeBaseWidth(true);
    if (!element || !closed || !measureContext) return 0;
    const maximum = Math.max(12, Number(visual.teamFontSize) || 174);
    const abbrWidth = textWidthAt(element, teamCodeText(team, side, false), maximum);
    const size = abbrWidth > closed - 8 ? maximum * (closed - 8) / abbrWidth : maximum;
    const needed = textWidthAt(element, teamCodeText(team, side, true), size) + 8 + 24;
    return Math.round(Math.min(NAME_MAX_EXTRA, Math.max(0, needed - open)));
  }

  function refitTeamCode(side) {
    const visual = state && state.visual || {};
    fitText(side === 'home' ? '#homeAbbr' : '#awayAbbr', visual.teamFontSize, 8, '', teamCodeWidth(side));
    fitText(side === 'home' ? '#simpleHomeAbbr' : '#simpleAwayAbbr', 78, 28, `.simple-team.${side} .simple-team-code`);
  }

  function applyBarExtra(value) {
    clearTimeout(barShrinkTimer);
    barExtra = value;
    const board = $('.score-board');
    if (board) {
      board.style.setProperty('--home-extra', `${value}px`);
      board.style.setProperty('--away-extra', `${value}px`);
    }
    refitTeamCode('home');
    refitTeamCode('away');
  }

  // Crescer é imediato; recolher espera o nome sair, para ele nunca passar da faixa.
  function updateBarExtra(target, closing) {
    if (target === barExtra) {
      clearTimeout(barShrinkTimer);
      return;
    }
    if (target > barExtra || !closing) {
      applyBarExtra(target);
      return;
    }
    clearTimeout(barShrinkTimer);
    barShrinkTimer = setTimeout(() => applyBarExtra(target), NAME_OUT_MS * motionFactor());
  }

  function setNameOpen(side, open) {
    nameOpen[side] = open;
    const element = $(side === 'home' ? '#homeAbbr' : '#awayAbbr');
    if (element) element.classList.toggle('name-open', open);
  }

  function swapTeamCode(side, value, open) {
    nameSwapTimers[side].forEach(clearTimeout);
    const elements = codeSelectors(side).map(selector => $(selector)).filter(Boolean);
    const factor = motionFactor();
    elements.forEach(element => {
      element.classList.remove('name-swap-in', 'identity-change');
      element.classList.add('name-swap-out');
    });
    nameSwapTimers[side] = [
      setTimeout(() => {
        setNameOpen(side, open);
        elements.forEach(element => {
          element.textContent = value;
          element.classList.remove('name-swap-out');
          void element.offsetWidth;
          element.classList.add('name-swap-in');
        });
        refitTeamCode(side);
      }, NAME_OUT_MS * factor),
      setTimeout(() => {
        elements.forEach(element => element.classList.remove('name-swap-in'));
        nameSwapTimers[side] = [];
      }, (NAME_OUT_MS + NAME_IN_MS) * factor)
    ];
  }

  function renderTeamCodes(teams, visual, canReveal, canGrow) {
    const step = nameRevealStep(nameRevealMemory, visual.nameReveal, Date.now(), visual.nameRevealSeconds);
    nameRevealMemory = step.memory;
    clearTimeout(nameRevealTimer);
    if (step.endsAt) nameRevealTimer = setTimeout(renderScoreboard, step.endsAt - Date.now() + 30);
    let target = 0;
    let closing = false;
    for (const side of ['home', 'away']) {
      const revealed = canReveal && step.sides.includes(side) && Boolean(String(teams[side].name || '').trim());
      const value = teamCodeText(teams[side], side, revealed);
      if (revealed && canGrow) target = Math.max(target, nameExtraFor(side, teams[side], visual));
      const [boardSelector] = codeSelectors(side);
      if (revealed !== nameShown[side]) {
        nameShown[side] = revealed;
        if (!revealed) closing = true;
        if (($(boardSelector) || {}).textContent !== value) swapTeamCode(side, value, revealed);
        else setNameOpen(side, revealed);
        continue;
      }
      if (nameSwapTimers[side].length) continue;
      codeSelectors(side).forEach(selector => text(selector, value));
    }
    updateBarExtra(target, closing);
  }

  // Modelo 3 (TV): o placar padrão fica escondido e o overlay-model3.js desenha o pacote.
  let model3RevealMemory = null;
  // Escalação do Modelo 3: tira o placar, toca no mesmo canvas e devolve o placar no fim (com os gols guardados).
  const model3LineupLink = window.PlacarModel3LineupLink ? window.PlacarModel3LineupLink.create({ onDone: () => renderScoreboard() }) : null;
  const model3IntroLink = window.PlacarModel3IntroLink ? window.PlacarModel3IntroLink.create({ onDone: () => renderScoreboard() }) : null;
  const model3TableLink = window.PlacarModel3TableLink ? window.PlacarModel3TableLink.create({ onDone: () => renderScoreboard() }) : null;
  if (window.PlacarModel3Table && $('#model3TableRoot')) window.PlacarModel3Table.mount($('#model3TableRoot'));
  // Copa (chave ou confrontos da fase): canvas próprio; o placar sai e volta.
  const model3CupLink = window.PlacarModel3CupLink ? window.PlacarModel3CupLink.create({ onDone: () => renderScoreboard() }) : null;
  if (window.PlacarModel3Cup && $('#model3CupRoot')) window.PlacarModel3Cup.mount($('#model3CupRoot'));
  // Escalação, apresentação dos times, tabela completa ou copa no ar: o placar espera.
  const model3LineupBusy = () => Boolean(model3LineupLink && model3LineupLink.busy()) || Boolean(model3IntroLink && model3IntroLink.busy())
    || Boolean(model3TableLink && model3TableLink.busy()) || Boolean(model3CupLink && model3CupLink.busy());
  let model3RevealTimer = 0;
  function renderModel3(game, module, shouldShow) {
    const model3 = window.PlacarModel3;
    if (!model3) return;
    model3.mount($('#model3Root'));
    if (model3.setSupersampling) {
      model3.setSupersampling(Boolean(state && state.settings && state.settings.supersampling));
    }
    model3.render(model3Snapshot(game), module);
    // Durante a escalação quem manda no canvas é ela; o placar volta quando ela termina.
    if (model3LineupBusy()) return;
    if (shouldShow) model3.show();
    else model3.hide();
    const visual = state.visual || {};
    const step = nameRevealStep(model3RevealMemory, visual.nameReveal, Date.now(), visual.nameRevealSeconds);
    model3RevealMemory = step.memory;
    clearTimeout(model3RevealTimer);
    if (step.endsAt) model3RevealTimer = setTimeout(renderScoreboard, step.endsAt - Date.now() + 30);
    model3.setOpen(step.sides.length > 0);
  }

  function renderScoreboard() {
    if (!state) return;
    const { visual: selectedVisual, module: scoreboardModule, game } = selectedOutput();
    const stage = $('#scoreStage');
    if (!selectedVisual || !game) {
      setStageVisible(stage, false, false);
      return;
    }
    const { match, teams, penalties } = game;
    const visual = state.visual;
    const simplified = scoreboardModule.template === 'simplified';
    // Apresentação dos times (Modelo 3): pedido do painel; a escalação tocando tem a vez.
    if (model3IntroLink) model3IntroLink.update(visual.introShow || {}, game, scoreboardModule.template, { blocked: Boolean(model3LineupLink && model3LineupLink.busy()) });
    // Tabelas (Modelo 3): mini com o placar no ar; completa tira o placar.
    const tableState = { catalog: state.catalog, liveRounds: visual.liveRounds || {}, blocked: Boolean(model3LineupLink && model3LineupLink.busy()) || Boolean(model3IntroLink && model3IntroLink.busy()) || Boolean(model3CupLink && model3CupLink.busy()) };
    if (model3TableLink) model3TableLink.update(visual.tableShow || {}, game, scoreboardModule.template, tableState);
    // Copa (Modelo 3): espera escalação, apresentação e tabela completa.
    if (model3CupLink) model3CupLink.update(visual.cupShow || {}, game, scoreboardModule.template, { catalog: state.catalog, blocked: Boolean(model3LineupLink && model3LineupLink.busy()) || Boolean(model3IntroLink && model3IntroLink.busy()) || Boolean(model3TableLink && model3TableLink.busy()) });
    // Aviso automático: um time do jogo mudou de posição na classificação ao vivo → mini "Times do jogo" ao vivo.
    const auto = visual.tableAuto || {};
    if (model3TableLink && scoreboardModule.template === 'tv' && auto.enabled && window.PlacarStandings) {
      const request = { id: 0, action: 'show', competitionId: auto.competitionId, groupId: auto.groupId, kind: 'mini', mode: 'match', page: 1, top: 4, teamIds: [], seconds: auto.seconds || 6, fixed: false, live: true };
      const snapshot = window.PlacarStandings.tableSnapshot(state.catalog, request, game, visual.liveRounds || {});
      const positions = snapshot ? Object.fromEntries(snapshot.pages[0].map(row => [row.abbr, row.position])) : null;
      const key = `${game.id}|${auto.competitionId}|${auto.groupId}`;
      if (positions && autoTableKey === key && window.PlacarStandings.positionsChanged(autoTablePositions, positions)) model3TableLink.show(request, game, tableState);
      autoTableKey = key;
      autoTablePositions = positions;
    } else {
      autoTableKey = null;
      autoTablePositions = null;
    }
    if (scoreboardModule.template === 'tv') {
      setStageVisible(stage, false, false);
      const shown = Boolean(visual.scoreboardVisible) && scoreboardModule.enabled !== false;
      // Mesma referência de placar do modelo padrão: gol só com o placar exibido; correção para menos cancela.
      const scoreSnapshot = { gameId: game.id, home: Number(match.scoreHome) || 0, away: Number(match.scoreAway) || 0, period: match.period };
      const previous = lastScoreSnapshot;
      const goals = shown ? goalEvents(previous, scoreSnapshot) : [];
      const corrected = previous && previous.gameId === scoreSnapshot.gameId && (scoreSnapshot.home < previous.home || scoreSnapshot.away < previous.away);
      lastScoreSnapshot = scoreSnapshot;
      lastScoreToken = `${match.scoreHome}:${match.scoreAway}`;
      // Cartão antes do placar: o GC entra na fila antes de o cartão vermelho somado tocar a animação do placar
      // (assim ela vem depois do GC). A primeira leitura só marca a referência.
      const cardShow = visual.cardShow || {};
      if (lastCardShowId === null) lastCardShowId = cardShow.id || 0;
      else if (cardShow.id && cardShow.id !== lastCardShowId && window.PlacarModel3) {
        lastCardShowId = cardShow.id;
        const cardSide = cardShow.side === 'away' ? 'away' : 'home';
        window.PlacarModel3.playCard(cardSide, { type: cardShow.type, number: cardShow.number, name: cardShow.name, photo: scorerPhoto(game, state.catalog, cardSide, cardShow) });
      }
      // VAR: pedido novo (checagem, decisão ou retirar) antes do placar — o cartão vermelho somado pela decisão toca
      // a animação do placar depois do GC. Na primeira leitura, checagem ainda aberta volta parada (depois do placar).
      const varShow = visual.varShow || {};
      const varSide = varShow.side === 'home' || varShow.side === 'away' ? varShow.side : '';
      let varResume = false;
      if (lastVarShowId === null) {
        lastVarShowId = varShow.id || 0;
        varResume = varShow.phase === 'check' && Boolean(varShow.id);
      } else if (varShow.id && varShow.id !== lastVarShowId && window.PlacarModel3) {
        lastVarShowId = varShow.id;
        const model3Var = window.PlacarModel3;
        if (varShow.phase === 'check') model3Var.varCheck({ side: varSide, kind: varShow.kind, motive: varShow.motive });
        else if (varShow.phase === 'clear') model3Var.varClear();
        else {
          const cardType = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: varShow.decision, cardType: varShow.cardType }) : null;
          const card = cardType && varSide && varShow.name ? { type: cardType, number: varShow.number, name: varShow.name, photo: scorerPhoto(game, state.catalog, varSide, varShow) } : null;
          model3Var.varDecision({ side: varSide, decision: varShow.decision, decisionText: varShow.decisionText, number: varShow.number, name: varShow.name, card });
        }
      }
      // Substituição: pedido novo põe um GC por par na fila (a primeira leitura só marca a referência).
      const subShow = visual.subShow || {};
      if (lastSubShowId === null) lastSubShowId = subShow.id || 0;
      else if (subShow.id && subShow.id !== lastSubShowId && window.PlacarModel3) {
        lastSubShowId = subShow.id;
        const events = Array.isArray(subShow.events) && subShow.events.length
          ? subShow.events
          : (subShow.pairs && subShow.pairs.length ? [{ side: subShow.side, pairs: subShow.pairs }] : []);
        events.forEach(ev => {
          window.PlacarModel3.playSubstitution(ev.side === 'away' ? 'away' : 'home', ev.pairs || []);
        });
      }
      renderModel3(game, scoreboardModule, shown);
      if (varResume && window.PlacarModel3) window.PlacarModel3.varCheck({ side: varSide, kind: varShow.kind, motive: varShow.motive }, { instant: true });
      const model3 = window.PlacarModel3;
      if (model3) {
        if (corrected) model3.cancelGoals();
        // Gol com autor (pedido do painel junto com o gol): o gol daquele lado toca já com o jogador.
        const scorerRequest = visual.scorerShow || {};
        const combo = lastScorerId !== null && scorerRequest.id && scorerRequest.id !== lastScorerId && scorerRequest.withGoal
          ? { side: scorerRequest.side === 'away' ? 'away' : 'home', scorer: { number: scorerRequest.number, name: scorerRequest.name, photo: scorerPhoto(game, state.catalog, scorerRequest.side === 'away' ? 'away' : 'home', scorerRequest) } }
          : null;
        let comboPlayed = false;
        goals.forEach(side => {
          if (combo && combo.side === side && !comboPlayed && !model3LineupBusy()) {
            comboPlayed = true;
            model3.playGoalWithScorer(side, previous[side], scoreSnapshot[side], combo.scorer);
            return;
          }
          const held = (model3LineupLink && model3LineupLink.goal(side, previous[side], scoreSnapshot[side]))
            || (model3IntroLink && model3IntroLink.goal(side, previous[side], scoreSnapshot[side]))
            || (model3TableLink && model3TableLink.goal(side, previous[side], scoreSnapshot[side]))
            || (model3CupLink && model3CupLink.goal(side, previous[side], scoreSnapshot[side]));
          if (!held) model3.playGoal(side, previous[side], scoreSnapshot[side]);
        });
        const goalTest = scoreboardModule.goalTest || {};
        if (lastGoalTestId === null) lastGoalTestId = goalTest.id || 0;
        else if (goalTest.id && goalTest.id !== lastGoalTestId) {
          lastGoalTestId = goalTest.id;
          if (['home', 'away'].includes(goalTest.side)) model3.testGoal(goalTest.side);
        }
        // Estatística: pedido novo mostra/retira; com a faixa no ar, números e jogo atualizam a cada estado.
        const statShow = visual.statShow || {};
        // Confronto do jogo: a linha troca a cada 3 s depois da entrada (contando do pedido lido).
        if (statShow.id && statShow.id !== tieStripId) { tieStripId = statShow.id; tieStripStart = performance.now(); }
        const tieRow = Math.max(0, Math.floor((performance.now() - tieStripStart - TIE_STRIP_IN) / TIE_STRIP_STEP));
        const statData = statShow.active ? model3StatSnapshot(game, statShow, state.catalog, tieRow) : null;
        tieStripRow = statShow.active && statShow.key === 'tie' ? tieRow : null;
        if (lastStatShowId === null) lastStatShowId = statShow.id || 0;
        else if (statShow.id && statShow.id !== lastStatShowId) {
          lastStatShowId = statShow.id;
          if (statShow.active) model3.showStat(statData, statShow.seconds, statShow.fixed);
          else model3.hideStat();
        } else if (statShow.active) model3.updateStat(statData);
        // Autor do gol: pedido novo do painel toca a faixa do jogador (o primeiro lido só marca a referência).
        const scorerShow = visual.scorerShow || {};
        if (lastScorerId === null) lastScorerId = scorerShow.id || 0;
        else if (scorerShow.id && scorerShow.id !== lastScorerId) {
          lastScorerId = scorerShow.id;
          const side = scorerShow.side === 'away' ? 'away' : 'home';
          // Gol com autor já tocou junto com o gol; sem gol detectado (placar fora do ar etc.), mostra só a faixa.
          if (!(scorerShow.withGoal && comboPlayed)) model3.playScorer(side, { number: scorerShow.number, name: scorerShow.name, photo: scorerPhoto(game, state.catalog, side, scorerShow) });
        }
      }
      return;
    }
    if (window.PlacarModel3) window.PlacarModel3.deactivate();
    const fontSharpness = ['normal', 'smooth', 'strong'].includes(visual.fontSharpness) ? visual.fontSharpness : 'smooth';
    document.documentElement.dataset.fontSharpness = fontSharpness;
    const root = document.documentElement.style;
    root.setProperty('--home', teams.home.primary || '#e33b2f');
    root.setProperty('--home-secondary', teams.home.secondary || '#111111');
    root.setProperty('--home-text', teams.home.textColor || '#ffffff');
    root.setProperty('--away', teams.away.primary || '#1769d2');
    root.setProperty('--away-secondary', teams.away.secondary || '#ffffff');
    root.setProperty('--away-text', teams.away.textColor || '#ffffff');
    root.setProperty('--penalty-home-bar', penalties.syncBarColors ? teams.home.primary : penalties.homeBarColor || '#ffffff');
    root.setProperty('--penalty-away-bar', penalties.syncBarColors ? teams.away.primary : penalties.awayBarColor || '#ffffff');
    const boardWidth = simplified ? 1040 : bounded(scoreboardModule.width, 1200, 1660, 1460);
    root.setProperty('--board-width', `${boardWidth}px`);
    root.setProperty('--score-brightness', bounded(visual.brightness, .5, 2, 1.15));
    root.setProperty('--score-contrast', bounded(visual.contrast, .5, 2, 1.05));
    root.setProperty('--score-saturation', bounded(visual.saturation, 0, 2.5, 1.05));
    root.setProperty('--motion-factor', motionFactor());
    root.setProperty('--overlay-font', `${visual.fontFamily || 'Anton'},Anton,Impact,sans-serif`);
    root.setProperty('--competition-font', `${Number(visual.competitionFontSize) || 40}px`);
    root.setProperty('--team-font', `${Number(visual.teamFontSize) || 174}px`);
    root.setProperty('--score-font', `${Number(visual.scoreFontSize) || 174}px`);
    root.setProperty('--clock-font', `${Number(visual.clockFontSize) || 86}px`);

    const isPenalties = match.period === 'PENALTIES' && !simplified;
    stage.style.width = `${boardWidth}px`;
    stage.style.left = `${isPenalties ? finiteValue(scoreboardModule.penaltyX ?? scoreboardModule.x, 960) : finiteValue(scoreboardModule.x, 960)}px`;
    stage.style.top = `${isPenalties ? finiteValue(scoreboardModule.penaltyY, 262) : finiteValue(scoreboardModule.y, 36)}px`;
    const stageScale = isPenalties
      ? bounded(scoreboardModule.penaltyScale, .1, 2, 1)
      : bounded(scoreboardModule.scale, .1, 2, simplified ? 1 : .55);
    stage.style.setProperty('--stage-scale', stageScale);
    stage.style.setProperty('--stage-hidden-scale', stageScale * .84);
    stage.classList.toggle('penalties', isPenalties);
    stage.classList.toggle('template-simplified', simplified);
    const staged = !simplified && !isPenalties;
    stage.classList.toggle('staged', staged);
    setStageVisible(stage, Boolean(visual.scoreboardVisible) && scoreboardModule.enabled !== false, staged);
    stage.dataset.visualId = selectedVisual && selectedVisual.id || '';

    const competitionName = String(match.competition || 'CAMPEONATO').toLocaleUpperCase('pt-BR');
    text('#competitionText', competitionName);
    text('#simpleCompetitionText', competitionName);
    $('.top-strips').classList.toggle('has-aggregate', Boolean(match.aggregateEnabled));
    text('#aggregateText', `${Number(match.aggregateHomeBase) + Number(match.scoreHome)} × ${Number(match.aggregateAwayBase) + Number(match.scoreAway)}`);
    renderCompetitionLayout(visual, boardWidth, Boolean(match.aggregateEnabled));
    renderTeamCodes(teams, visual, !isPenalties, !simplified);
    text('#homeScore', Number(match.scoreHome) || 0);
    text('#awayScore', Number(match.scoreAway) || 0);
    text('#simpleHomeScore', Number(match.scoreHome) || 0);
    text('#simpleAwayScore', Number(match.scoreAway) || 0);

    setImage('#homeCrest', teams.home.crest);
    setImage('#awayCrest', teams.away.crest);
    setImage('#competitionLogo', match.competitionLogo);
    $('#homeCrest').alt = teams.home.name || teams.home.abbr || 'Time da casa';
    $('#awayCrest').alt = teams.away.name || teams.away.abbr || 'Time visitante';
    $('#competitionLogo').alt = match.competition || 'Competição';

    for (const side of ['home', 'away']) {
      const counter = $(`#${side}RedCards`);
      const cards = Math.max(0, Number(teams[side].redCards) || 0);
      counter.textContent = cards ? `+${cards}` : '';
      counter.classList.toggle('visible', cards > 0);
    }
    const redCardToken = `${Number(teams.home.redCards) || 0}:${Number(teams.away.redCards) || 0}`;
    if (redCardToken !== lastRedCardToken) {
      renderRedCardPoints('home', teams.home.redCards);
      renderRedCardPoints('away', teams.away.redCards);
      lastRedCardToken = redCardToken;
    }

    // Gol: só no placar padrão exibido; o número novo "pula" quando a faixa sai.
    const scoreSnapshot = { gameId: game.id, home: Number(match.scoreHome) || 0, away: Number(match.scoreAway) || 0, period: match.period };
    const canCelebrate = !simplified && stageShown && !stage.classList.contains('is-leaving');
    const goals = canCelebrate ? goalEvents(lastScoreSnapshot, scoreSnapshot) : [];
    const corrected = lastScoreSnapshot && lastScoreSnapshot.gameId === scoreSnapshot.gameId
      && (scoreSnapshot.home < lastScoreSnapshot.home || scoreSnapshot.away < lastScoreSnapshot.away);
    if (corrected) cancelGoals(stage);
    lastScoreSnapshot = scoreSnapshot;
    const scoreToken = `${match.scoreHome}:${match.scoreAway}`;
    if (lastScoreToken && scoreToken !== lastScoreToken) {
      const [oldHome, oldAway] = lastScoreToken.split(':').map(Number);
      if (oldHome !== Number(match.scoreHome) && !goals.includes('home')) pulse('#homeScore', 'score-change');
      if (oldAway !== Number(match.scoreAway) && !goals.includes('away')) pulse('#awayScore', 'score-change');
      if (oldHome !== Number(match.scoreHome)) pulse('#simpleHomeScore', 'score-change');
      if (oldAway !== Number(match.scoreAway)) pulse('#simpleAwayScore', 'score-change');
    }
    lastScoreToken = scoreToken;
    goals.forEach(side => queueGoal(stage, side, teams[side]));
    // "Testar gol" no painel toca a faixa sem mudar o placar.
    const goalTest = scoreboardModule.goalTest || {};
    if (lastGoalTestId === null) lastGoalTestId = goalTest.id || 0;
    else if (goalTest.id && goalTest.id !== lastGoalTestId) {
      lastGoalTestId = goalTest.id;
      if (canCelebrate && ['home', 'away'].includes(goalTest.side)) queueGoal(stage, goalTest.side, teams[goalTest.side]);
    }

    const identityToken = `${teams.home.abbr}:${teams.away.abbr}`;
    if (lastIdentityToken && identityToken !== lastIdentityToken) {
      pulse('#homeAbbr', 'identity-change');
      pulse('#awayAbbr', 'identity-change');
      pulse('#simpleHomeAbbr', 'identity-change');
      pulse('#simpleAwayAbbr', 'identity-change');
    }
    lastIdentityToken = identityToken;

    renderClock(match);

    const round = activePenaltyRound();
    const rounds = penaltyRounds();
    text('#penaltyHomeAbbr', teams.home.abbr || 'CAS');
    text('#penaltyAwayAbbr', teams.away.abbr || 'FOR');
    setImage('#penaltyHomeCrest', teams.home.crest);
    setImage('#penaltyAwayCrest', teams.away.crest);
    renderDots('#penaltyHomeDots', round.home, penalties.homeSuccess, penalties.homeMiss);
    renderDots('#penaltyAwayDots', round.away, penalties.awaySuccess, penalties.awayMiss);
    fitScoreText(visual);
    $('#alternatesStrip').classList.toggle('visible', rounds.indexOf(round) > 0);
    $('#penaltyScore').dataset.total = `${totalPenaltyScore('home')} × ${totalPenaltyScore('away')}`;
  }

  function lineupElement(tag, className = '', content = '') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== '') element.textContent = content;
    return element;
  }

  function positionedStarters(team) {
    const defaults = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
    const players = (Array.isArray(team && team.starters) ? team.starters : []).slice(0, 11)
      .map((player, index) => ({ ...player, position: ['GK', 'DF', 'MF', 'FW'].includes(player && player.position) ? player.position : defaults[index] || 'MF', index }))
      .filter(player => String(player.name || '').trim());
    const rows = { GK: 88, DF: 68, MF: 43, FW: 18 };
    const result = [];
    for (const position of ['GK', 'DF', 'MF', 'FW']) {
      const group = players.filter(player => player.position === position);
      group.forEach((player, index) => result.push({
        player,
        x: (index + 1) * 100 / (group.length + 1),
        y: rows[position],
        rowSize: group.length
      }));
    }
    return result;
  }

  function lineupTeam(side, game) {
    return game.lineups && game.lineups[side] || { formation: '', coach: '', starters: [], bench: [] };
  }

  function lineupHeader(side, game, caption = '') {
    const teamIdentity = game.teams[side];
    const teamName = teamIdentity.name || (side === 'home' ? 'TIME DA CASA' : 'TIME VISITANTE');
    const header = lineupElement('header', 'lineup-panel-header');
    const crest = lineupElement('div', 'lineup-panel-crest');
    if (teamIdentity.crest) {
      const image = document.createElement('img');
      image.src = teamIdentity.crest;
      image.alt = teamName;
      crest.appendChild(image);
    } else {
      crest.appendChild(lineupElement('b', '', teamIdentity.abbr || (side === 'home' ? 'CAS' : 'FOR')));
    }
    const title = lineupElement('div', 'lineup-panel-title');
    title.append(lineupElement('small', '', caption || 'ESCALAÇÃO'));
    title.append(lineupElement('strong', '', teamName));
    const formation = lineupElement('div', 'lineup-formation');
    formation.append(lineupElement('span', '', 'FORMAÇÃO'), lineupElement('b', '', lineupTeam(side, game).formation || '—'));
    header.append(crest, title, formation);
    header.style.setProperty('--lineup-name-size', `${teamName.length > 24 ? 30 : teamName.length > 17 ? 35 : teamName.length > 12 ? 40 : 46}px`);
    return header;
  }

  function lineupBackdrop(side, game) {
    const identity = game.teams[side];
    const backdrop = lineupElement('div', 'lineup-identity-backdrop');
    if (identity.crest) {
      const image = document.createElement('img');
      image.src = identity.crest;
      image.alt = '';
      backdrop.appendChild(image);
    } else {
      backdrop.appendChild(lineupElement('b', '', identity.abbr || (side === 'home' ? 'CAS' : 'FOR')));
    }
    return backdrop;
  }

  function prepareLineupPanel(panel, side, game, module) {
    const teamIdentity = game.teams[side];
    panel.dataset.side = side;
    panel.style.setProperty('--lineup-color', teamIdentity.primary || (side === 'home' ? '#e33b2f' : '#1769d2'));
    panel.style.setProperty('--lineup-secondary', teamIdentity.secondary || '#111111');
    panel.classList.toggle('no-bench', module.showBench === false);
    panel.classList.toggle('no-coach', module.showCoach === false);
    return panel;
  }

  function lineupPitch(team, compact = false) {
    const pitch = lineupElement('div', compact ? 'lineup-pitch lineup-pitch-compact' : 'lineup-pitch');
    pitch.append(
      lineupElement('i', 'lineup-goal top'),
      lineupElement('i', 'lineup-box top'),
      lineupElement('i', 'lineup-box bottom'),
      lineupElement('i', 'lineup-goal bottom')
    );
    positionedStarters(team).forEach(({ player, x, y, rowSize }) => {
      const marker = lineupElement('div', 'lineup-player');
      marker.style.left = `${x}%`;
      marker.style.top = `${y}%`;
      marker.style.setProperty('--lineup-label-width', `${Math.min(39, 80 / (rowSize + .5))}%`);
      marker.dataset.rowSize = String(rowSize);
      marker.title = player.name;
      const badge = lineupElement('i', player.photo ? 'has-photo' : '');
      if (player.photo) {
        const image = document.createElement('img');
        image.src = player.photo;
        image.alt = '';
        badge.appendChild(image);
      }
      badge.append(lineupElement('b', '', player.number || String(player.index + 1)));
      const name = lineupElement('span', '', player.name);
      name.title = player.name;
      marker.append(badge, name);
      pitch.appendChild(marker);
    });
    return pitch;
  }

  function lineupCompactPlayers(players, listName) {
    const list = lineupElement('div', `lineup-compact-list ${listName}`);
    const cleanPlayers = (Array.isArray(players) ? players : []).filter(player => String(player && player.name || '').trim());
    const visible = cleanPlayers.slice(0, listName === 'bench' ? 8 : 11);
    visible.forEach((player, index) => {
      const row = lineupElement('div', 'lineup-compact-player');
      row.append(
        lineupElement('b', '', player.number || String(index + (listName === 'bench' ? 12 : 1))),
        lineupElement('span', '', player.name)
      );
      list.appendChild(row);
    });
    if (!visible.length) list.appendChild(lineupElement('p', 'lineup-compact-empty', 'SEM DADOS'));
    if (cleanPlayers.length > visible.length) list.appendChild(lineupElement('p', 'lineup-compact-more', `+ ${cleanPlayers.length - visible.length} reservas`));
    return list;
  }

  function lineupRosterColumn(team, module) {
    const roster = lineupElement('section', 'lineup-roster-column');
    const startersTitle = lineupElement('h3', '', 'TITULARES');
    roster.append(startersTitle, lineupCompactPlayers(team.starters, 'starters'));
    if (module.showBench !== false) {
      roster.append(lineupElement('h3', 'bench-title', 'RESERVAS'), lineupCompactPlayers(team.bench, 'bench'));
    }
    return roster;
  }

  function lineupCoachCard(team, module) {
    const coach = lineupElement('section', 'lineup-coach-card');
    if (team.coachPhoto) {
      coach.classList.add('has-photo');
      const image = document.createElement('img');
      image.src = team.coachPhoto;
      image.alt = team.coach || '';
      coach.appendChild(image);
    }
    const label = lineupElement('footer', 'lineup-coach-name');
    label.append(lineupElement('span', '', 'TÉCNICO'), lineupElement('b', '', team.coach || '—'));
    coach.appendChild(label);
    if (module.showCoach === false) coach.classList.add('is-suppressed');
    return coach;
  }

  function lineupBoardBody(team, module, extraClass = '') {
    const shell = lineupElement('section', `lineup-card-shell${extraClass ? ` ${extraClass}` : ''}`);
    shell.append(lineupPitch(team), lineupRosterColumn(team, module), lineupCoachCard(team, module));
    return shell;
  }

  function lineupBoardPanel(side, game, module) {
    const team = lineupTeam(side, game);
    const panel = prepareLineupPanel(lineupElement('article', 'lineup-panel lineup-board-panel'), side, game, module);
    panel.append(lineupBackdrop(side, game), lineupHeader(side, game), lineupBoardBody(team, module));
    return panel;
  }

  function lineupListPanel(side, game, module, listName) {
    const team = lineupTeam(side, game);
    const starters = (Array.isArray(team.starters) ? team.starters : []).filter(player => String(player && player.name || '').trim());
    const bench = (Array.isArray(team.bench) ? team.bench : []).filter(player => String(player && player.name || '').trim());
    const players = listName === 'bench' ? bench : starters;
    const label = listName === 'bench' ? 'BANCO DE RESERVAS' : 'JOGADORES TITULARES';
    const panel = prepareLineupPanel(lineupElement('article', 'lineup-panel lineup-list-panel'), side, game, module);
    panel.append(lineupBackdrop(side, game), lineupHeader(side, game, label));
    const shell = lineupElement('section', 'lineup-card-shell lineup-list-shell');
    const list = lineupElement('section', 'lineup-static-list');
    const heading = lineupElement('div', 'lineup-static-title');
    heading.append(lineupElement('span', '', label), lineupElement('b', '', String(players.length).padStart(2, '0')));
    list.appendChild(heading);
    const grid = lineupElement('div', 'lineup-static-grid');
    players.forEach((player, index) => {
      const row = lineupElement('div', 'lineup-static-player');
      row.style.setProperty('--lineup-index', index);
      row.append(
        lineupElement('b', '', player.number || String(index + (listName === 'bench' ? 12 : 1))),
        lineupElement('span', '', player.name),
        lineupElement('small', '', listName === 'bench' ? 'RESERVA' : ({ GK: 'GOLEIRO', DF: 'DEFESA', MF: 'MEIO', FW: 'ATAQUE' }[player.position] || 'TITULAR'))
      );
      grid.appendChild(row);
    });
    if (!players.length) grid.appendChild(lineupElement('p', 'lineup-empty-list', 'Nenhum jogador cadastrado.'));
    list.appendChild(grid);
    shell.appendChild(list);
    panel.appendChild(shell);
    return panel;
  }

  function lineupMiniPitch(team) {
    const pitch = lineupElement('div', 'lineup-mini-pitch');
    pitch.append(lineupElement('i', 'lineup-mini-half'));
    positionedStarters(team).forEach(({ player, x, y }) => {
      const marker = lineupElement('div', 'lineup-mini-player');
      marker.style.left = `${x}%`;
      marker.style.top = `${y}%`;
      marker.append(lineupElement('b', '', player.number || String(player.index + 1)), lineupElement('span', '', player.name));
      pitch.appendChild(marker);
    });
    return pitch;
  }

  function lineupSequencePanel(side, game, module) {
    const team = lineupTeam(side, game);
    const panel = prepareLineupPanel(lineupElement('article', 'lineup-panel lineup-sequence-panel'), side, game, module);
    panel.append(lineupBackdrop(side, game), lineupHeader(side, game, 'ESCALAÇÃO'));
    const body = lineupElement('div', 'lineup-sequence-body');
    const names = { GK: 'GOLEIRO', DF: 'LINHA DEFENSIVA', MF: 'MEIO-CAMPO', FW: 'ATAQUE' };
    const defaults = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
    const players = (Array.isArray(team.starters) ? team.starters : []).slice(0, 11)
      .map((player, index) => ({ ...player, position: ['GK', 'DF', 'MF', 'FW'].includes(player && player.position) ? player.position : defaults[index], index }))
      .filter(player => String(player.name || '').trim());

    const intro = lineupElement('section', 'lineup-sequence-intro');
    intro.dataset.phase = 'INTRO';
    const introCrest = lineupBackdrop(side, game);
    introCrest.classList.add('lineup-intro-crest');
    intro.append(
      introCrest,
      lineupElement('small', '', 'ESCALAÇÃO'),
      lineupElement('strong', '', game.teams[side].name || (side === 'home' ? 'TIME DA CASA' : 'TIME VISITANTE')),
      lineupElement('b', '', team.formation || '—')
    );
    body.appendChild(intro);

    ['GK', 'DF', 'MF', 'FW'].forEach(position => {
      const group = lineupElement('section', 'lineup-sequence-group');
      group.dataset.phase = position;
      group.append(lineupElement('div', 'lineup-sequence-label', names[position]));
      const row = lineupElement('div', 'lineup-sequence-players');
      const positionPlayers = players.filter(player => player.position === position);
      positionPlayers.forEach((player, index) => {
        const card = lineupElement('div', 'lineup-sequence-player');
        card.style.setProperty('--player-index', index);
        card.append(
          lineupElement('b', '', player.number || String(player.index + 1)),
          lineupElement('strong', '', player.name),
          lineupElement('small', '', names[position])
        );
        row.appendChild(card);
      });
      row.dataset.count = String(positionPlayers.length);
      if (!row.children.length) row.appendChild(lineupElement('p', 'lineup-empty-list', 'Nenhum jogador cadastrado nesta linha.'));
      group.appendChild(row);
      body.appendChild(group);
    });
    const final = lineupBoardBody(team, module, 'lineup-sequence-final');
    final.dataset.phase = 'FINAL';
    body.appendChild(final);
    panel.appendChild(body);
    return panel;
  }

  function clearLineupTimers() {
    lineupTimers.forEach(timer => clearTimeout(timer));
    lineupTimers = [];
  }

  function startLineupSequence(panels) {
    clearLineupTimers();
    const factor = motionFactor();
    const phases = [['INTRO', 0], ['GK', 1500], ['DF', 4100], ['MF', 6800], ['FW', 9500], ['FINAL', 12400]];
    const segment = 19000;
    const showPhase = (panel, phase) => {
      panel.querySelectorAll('[data-phase]').forEach(element => element.classList.toggle('is-active', element.dataset.phase === phase));
    };
    panels.forEach((panel, sideIndex) => {
      const offset = sideIndex * segment;
      const activate = () => {
        panels.forEach(item => item.classList.toggle('is-playing', item === panel));
        showPhase(panel, 'INTRO');
      };
      if (offset === 0) activate();
      else lineupTimers.push(setTimeout(activate, offset * factor));
      phases.forEach(([phase, delay]) => lineupTimers.push(setTimeout(() => showPhase(panel, phase), (offset + delay) * factor)));
    });
  }

  function hasLineupContent(game) {
    if (!game || !game.lineups) return false;
    return ['home', 'away'].some(side => {
      const team = game.lineups[side] || {};
      return Boolean(team.coach || (team.starters || []).some(player => player && player.name) || (team.bench || []).some(player => player && player.name));
    });
  }

  function renderLineupModule() {
    if (!state) return;
    const { lineupModule: module, lineupGame: game, module: scoreboardModule } = selectedOutput();
    const stage = $('#lineupStage');
    const template = scoreboardModule && scoreboardModule.template;
    if (model3LineupLink) model3LineupLink.update(module || {}, game, template);
    // Modelo 3: a escalação sai no visual do pacote (overlay-model3-lineup.js); a HTML fica escondida.
    if (template === 'tv') {
      stage.classList.add('is-hidden');
      clearLineupTimers();
      lastLineupToken = '';
      return;
    }
    const enabled = Boolean(module && module.enabled === true && game && hasLineupContent(game));
    stage.classList.toggle('is-hidden', !enabled);
    if (!enabled) {
      clearLineupTimers();
      lastLineupToken = '';
      return;
    }
    const mode = ['home', 'away', 'both'].includes(module.mode) ? module.mode : 'home';
    const presentation = ['sequence', 'board', 'starters', 'bench'].includes(module.presentation) ? module.presentation : 'board';
    stage.dataset.mode = mode;
    stage.dataset.presentation = presentation;
    stage.style.left = `${finiteValue(module.x, 960)}px`;
    stage.style.top = `${finiteValue(module.y, 58)}px`;
    stage.style.setProperty('--lineup-scale', bounded(module.scale, .2, 1.5, .9));
    const token = JSON.stringify([game.id, game.teams, game.lineups, module]);
    if (token === lastLineupToken) return;
    lastLineupToken = token;
    const panels = $('#lineupPanels');
    panels.textContent = '';
    const sides = mode === 'both' ? ['home', 'away'] : [mode];
    const panelNodes = sides.map(side => {
      if (presentation === 'sequence') return lineupSequencePanel(side, game, module);
      if (presentation === 'starters' || presentation === 'bench') return lineupListPanel(side, game, module, presentation);
      return lineupBoardPanel(side, game, module);
    });
    panelNodes.forEach(panel => panels.appendChild(panel));
    clearLineupTimers();
    if (presentation === 'sequence') startLineupSequence(panelNodes);
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const next = await api.state();
      if (!state || Number(next.revision) !== lastRevision) {
        state = next;
        lastRevision = Number(next.revision) || 0;
        renderBackgroundModule();
        renderScoreboard();
        renderLineupModule();
      } else {
        const { game, module } = selectedOutput();
        if (game) renderClock(game.match);
        if (game && module.template === 'tv' && window.PlacarModel3) {
          if (window.PlacarModel3.setSupersampling) {
            window.PlacarModel3.setSupersampling(Boolean(state && state.settings && state.settings.supersampling));
          }
          window.PlacarModel3.render(model3Snapshot(game), module);
        }
        if (pendingTextFit) fitScoreText(state.visual);
      }
    } catch (err) {
      console.error('[OVERLAY POLL ERROR]', err && (err.stack || err.message || String(err)));
    } finally { polling = false; }
  }

  poll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderScoreboard);
  window.addEventListener('resize', () => {
    pendingTextFit = true;
    if (state) fitScoreText(state.visual);
  });
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(() => {
      pendingTextFit = true;
      if (state) fitScoreText(state.visual);
    });
    observer.observe($('#scoreStage'));
  }
  setInterval(poll, 250);
})();
