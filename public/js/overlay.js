(function () {
  'use strict';

  // Saída do OBS: fundo/chat da cena e o Modelo 3 (TV), desenhado pelo overlay-model3.js e suas telas.
  const { api, visualItems, resolveGame, goalEvents, nameRevealStep, model3Snapshot, scorerPhoto, model3StatSnapshot } = window.Placar;
  const $ = selector => document.querySelector(selector);
  const requestedVisualId = new URLSearchParams(location.search).get('visual') || '';
  let state;
  let lastRevision = -1;
  let lastScoreToken = '';
  let polling = false;
  let lastBackgroundToken = '';
  let lastScoreSnapshot = null;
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

  // Modelo 3 (TV): o overlay-model3.js desenha o pacote; escalação, apresentação, tabela e copa têm canvas/ligação própria.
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
    if (!selectedVisual || !game) return;
    const { match } = game;
    const visual = state.visual;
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
  }

  // Escalação do Modelo 3: sai no visual do pacote (overlay-model3-lineup.js).
  function renderLineupModule() {
    if (!state) return;
    const { lineupModule: module, lineupGame: game } = selectedOutput();
    if (model3LineupLink) model3LineupLink.update(module || {}, game, 'tv');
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
        if (game && window.PlacarModel3) {
          if (window.PlacarModel3.setSupersampling) {
            window.PlacarModel3.setSupersampling(Boolean(state && state.settings && state.settings.supersampling));
          }
          window.PlacarModel3.render(model3Snapshot(game), module);
        }
      }
    } catch (err) {
      console.error('[OVERLAY POLL ERROR]', err && (err.stack || err.message || String(err)));
    } finally { polling = false; }
  }

  poll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderScoreboard);
  setInterval(poll, 250);
})();
