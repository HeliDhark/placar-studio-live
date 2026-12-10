(function () {
  'use strict';
  let globoVinhetaPlayer = null;

  // Saída do OBS: fundo/chat da cena e o Modelo 3 (TV), desenhado pelo overlay-model3.js e suas telas.
  const { api, visualItems, resolveGame, nameRevealStep, model3Snapshot, scorerPhoto, model3StatSnapshot } = window.Placar;
  const $ = selector => document.querySelector(selector);
  const urlParams = new URLSearchParams(location.search);
  let requestedVisualId = urlParams.get('visual') || '';
  const isPreviewFrame = urlParams.get('preview') === '1';
  // Artes por cena e link de uma arte (arts.js): o que esta tela mostra. draft: link ainda não salvo, só na prévia.
  const artLinkId = urlParams.get('link') || '';
  const artDraft = (() => { try { return isPreviewFrame && urlParams.get('draft') ? JSON.parse(urlParams.get('draft')) : null; } catch { return null; } })();
  const artMemory = new Map();
  const overlayClient = Math.random().toString(36).slice(2, 10);
  let artView = { partial: false, off: [], boardOff: false };
  let covered = false;
  // "Testar agora": a arte entra 1,5 s depois de abrir, só nesta prévia.
  let artTest = 0;
  if (artDraft && urlParams.get('test') === '1') setTimeout(() => { artTest = Date.now(); lastRevision = -1; }, 1500);
  // Modelo de placar único (10/12): toda cena desenha com o modelo da barra lateral. Plano B: molduras internas
  // (?fallback=<modelo>&only=<pedidos>) desenham, no modelo delas, só o que o modelo no ar não tem.
  const fallbackModel = urlParams.get('fallback') || '';
  const fallbackOnly = (urlParams.get('only') || '').split(',').filter(Boolean);
  const fallbackFrames = new Map();
  function syncFallbackFrames(boarded) {
    if (artLinkId || fallbackModel || !window.PlacarBoardModel) return;
    const wanted = new Map(window.PlacarBoardModel.fallbackPlan(boarded).map(item => {
      const src = 'overlay.html?' + new URLSearchParams({ visual: requestedVisualId || '', fallback: item.model, only: item.keys.join(',') }).toString();
      return [src, item];
    }));
    fallbackFrames.forEach((frame, src) => { if (!wanted.has(src)) { frame.remove(); fallbackFrames.delete(src); } });
    wanted.forEach((item, src) => {
      if (fallbackFrames.has(src)) return;
      const frame = document.createElement('iframe');
      frame.src = src;
      frame.title = 'Plano B: ' + item.model;
      frame.setAttribute('allowtransparency', 'true');
      frame.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:transparent;pointer-events:none;z-index:2147483600';
      document.body.appendChild(frame);
      fallbackFrames.set(src, frame);
    });
  }
  function applyArts(rawState) {
    const raw = window.PlacarBoardModel ? window.PlacarBoardModel.withBoardModel(rawState) : rawState;
    syncFallbackFrames(raw);
    const planB = fallbackModel && window.PlacarArts ? { id: 'plano-b', base: urlParams.get('visual') || '', theme: fallbackModel, sound: false,
      so: [...new Set(fallbackOnly.map(item => window.PlacarArts.groupOf(item.split(':')[0], fallbackModel)).filter(Boolean))] } : null;
    const link = artDraft || (artLinkId ? (raw.artLinks || []).find(item => item.id === artLinkId) : null) || planB;
    document.body.style.visibility = artLinkId && !link ? 'hidden' : '';
    if (artLinkId && !link) return raw;
    artView = window.PlacarArts.view(raw, { visualId: urlParams.get('visual') || '', link, covered, memory: artMemory, test: artTest, only: planB ? fallbackOnly : null });
    if (link) {
      requestedVisualId = artView.visualId;
      const place = window.PlacarArts.placement(link);
      document.body.style.background = link.background || 'transparent';
      const root = $('#overlayRoot');
      root.style.transformOrigin = '0 0';
      root.style.transform = place.scale === 1 ? '' : `translate(${place.x}px,${place.y}px) scale(${place.scale})`;
    }
    return artView.state;
  }
  let state;
  let lastRevision = -1;
  // Uma imagem de escudo de seleção ficou pronta: na próxima leitura tudo é desenhado de novo com ela.
  if (window.PlacarFlagShield) window.PlacarFlagShield.onReady(() => { lastRevision = -1; });
  let polling = false;
  let lastBackgroundToken = '';
  // Últimos acontecimentos vistos por jogo (central do servidor).
  const lastEventByGame = new Map();
  let lastEventSeq = null;
  let lastScoreboardTemplate = null;
  let lastStatShowId = null;
  let lastPageStepId = null;
  let lastLinhaStatId = null;
  let lastSomaStatId = null;
  let lastSportvStatId = null;
  // Faixa "Confronto do jogo": troca de linha a cada 3 s (entrada da faixa: 1716 ms).
  const TIE_STRIP_IN = 1716;
  const TIE_STRIP_STEP = 3000;
  let tieStripId = 0;
  let tieStripStart = 0;
  let tieStripRow = null;
  // Estatística na faixa do Linha, do Soma e do SporTV. Confronto da copa com várias linhas (ida, volta, agregado,
  // pênaltis): uma de cada vez, todas ao menos uma vez mesmo com o tempo curto.
  const TIE_CYCLE = 5000;
  let statCycle = 0;
  function playStat(stat, game, play, drop) {
    clearInterval(statCycle);
    if (!stat.active) { drop(); return; }
    const snapshot = row => window.Placar.model3StatSnapshot(game, stat, state.catalog, row);
    const first = snapshot(0);
    if (stat.key !== 'tie' || !first || !(first.rows > 1)) { play(first, stat.seconds, stat.fixed); return; }
    const template = lastScoreboardTemplate;
    const turns = stat.fixed ? Infinity : Math.max(first.rows, Math.ceil((Number(stat.seconds) || 7) * 1000 / TIE_CYCLE));
    let turn = 0;
    play(first, TIE_CYCLE / 1000, true);
    statCycle = setInterval(() => {
      turn += 1;
      const same = ((state.visual && state.visual.statShow) || {}).id === stat.id && lastScoreboardTemplate === template;
      if (!same || turn >= turns) { clearInterval(statCycle); if (same) drop(); return; }
      play(snapshot(turn), TIE_CYCLE / 1000, true);
    }, TIE_CYCLE);
  }
  // Letreiro do Modelo TV esperando o pé da tela liberar (GC, arbitragem, telas de canto): confere a cada 0,5 s.
  setInterval(() => { if (window.PlacarTvTicker && window.PlacarTvTicker.held()) renderScoreboard(); }, 500);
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

  // Super-Sampling 2× global: aplica em todos os canvas, DOM, SVG e textos presentes ou futuros no overlayRoot.
  function applyOverlaySupersampling() {
    const enabled = Boolean(state && state.settings && state.settings.supersampling);
    const root = $('#overlayRoot');
    if (root) {
      root.classList.toggle('is-supersampled', enabled);
      if (window.Placar && window.Placar.applyCanvasSupersampling) {
        root.querySelectorAll('canvas').forEach(canvas => window.Placar.applyCanvasSupersampling(canvas, enabled));
      }
    }
    if (window.PlacarModel3 && window.PlacarModel3.setSupersampling) window.PlacarModel3.setSupersampling(enabled);
    if (window.PlacarModel3Table && window.PlacarModel3Table.setSupersampling) window.PlacarModel3Table.setSupersampling(enabled);
    if (window.PlacarModel3Cup && window.PlacarModel3Cup.setSupersampling) window.PlacarModel3Cup.setSupersampling(enabled);
  }
  if (typeof MutationObserver !== 'undefined' && $('#overlayRoot')) {
    new MutationObserver(() => { if (state) applyOverlaySupersampling(); }).observe($('#overlayRoot'), { childList: true });
  }

  // Nome no placar unificado: funciona no Modelo 3, Modelo Linha e Modelo Geométrico.
  let revealMemory = null;
  let revealTimer = 0;
  function currentNameRevealOpen() {
    const visual = (state && state.visual) || {};
    const step = nameRevealStep(revealMemory, visual.nameReveal, Date.now(), visual.nameRevealSeconds);
    revealMemory = step.memory;
    clearTimeout(revealTimer);
    if (step.endsAt) revealTimer = setTimeout(renderScoreboard, Math.max(20, step.endsAt - Date.now() + 30));
    return step.sides.length > 0;
  }

  // Modelo 3 (TV): o overlay-model3.js desenha o pacote; escalação, apresentação, tabela e copa têm canvas/ligação própria.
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
    || Boolean(model3TableLink && model3TableLink.busy()) || Boolean(model3CupLink && model3CupLink.busy())
    || Boolean(window.PlacarTvRound && window.PlacarTvRound.busy()) || Boolean(window.PlacarTvHalfStats && window.PlacarTvHalfStats.busy())
    || [window.PlacarTvH2h, window.PlacarTvScorers, window.PlacarTvGroups].some(item => item && item.busy());
  function renderModel3(game, module, shouldShow) {
    const model3 = window.PlacarModel3;
    if (!model3) return;
    model3.mount($('#model3Root'));
    applyOverlaySupersampling();
    model3.render(model3Snapshot(game), module);
    // Durante a escalação quem manda no canvas é ela; o placar volta quando ela termina.
    if (model3LineupBusy()) return;
    // Placar embaixo no ar: o de cima sai e volta quando ele some.
    if (shouldShow && !(window.PlacarTvLowScore && window.PlacarTvLowScore.busy()) && !(window.PlacarTvCountdown && window.PlacarTvCountdown.coversScoreboard())) model3.show();
    else model3.hide();
    model3.setOpen(currentNameRevealOpen());
  }

  // A vinheta começou nesta tela (a prévia do painel não conta): o painel sabe e só então troca a cena do OBS.
  function vinhetaStarted(id) {
    if (isPreviewFrame) return;
    fetch('/api/vinheta/started', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
  }

  function renderScoreboard() {
    if (!state) return;
    applyOverlaySupersampling();
    const { visual: selectedVisual, module: scoreboardModule, game } = selectedOutput();
    if (!selectedVisual || !game) return;
    const { match } = game;
    const visual = state.visual;
    // Apresentação dos times (Modelo 3): pedido do painel; a escalação tocando tem a vez.
    if (model3IntroLink) model3IntroLink.update(visual.introShow || {}, game, scoreboardModule.template, { blocked: Boolean(model3LineupLink && model3LineupLink.busy()) });
    // Tabelas (Modelo 3): mini com o placar no ar; completa tira o placar.
    const tableState = { catalog: state.catalog, liveRounds: visual.liveRounds || {}, blocked: Boolean(model3LineupLink && model3LineupLink.busy()) || Boolean(model3IntroLink && model3IntroLink.busy()) || Boolean(model3CupLink && model3CupLink.busy()) };
    // Grade de todos os grupos (groupId 'grid'): é da tela de grupos; a tabela do TV não toca.
    const tvTableShow = (visual.tableShow || {}).groupId === 'grid' ? { ...visual.tableShow, action: 'hide' } : (visual.tableShow || {});
    if (model3TableLink) model3TableLink.update(tvTableShow, game, scoreboardModule.template, tableState);
    // Copa (Modelo 3): espera escalação, apresentação e tabela completa.
    if (model3CupLink) model3CupLink.update(visual.cupShow || {}, game, scoreboardModule.template, { catalog: state.catalog, blocked: Boolean(model3LineupLink && model3LineupLink.busy()) || Boolean(model3IntroLink && model3IntroLink.busy()) || Boolean(model3TableLink && model3TableLink.busy()) });
    if (window.PlacarGeoCup) window.PlacarGeoCup.update(visual.cupShow || {}, game, scoreboardModule.template === 'geometrico' || scoreboardModule.template === 'linha', { catalog: state.catalog }, () => renderScoreboard());
    // Arbitragem (Modelo TV): canto inferior esquerdo; as telas cheias do Modelo 3 têm a vez.
    if (window.PlacarTvOfficials) window.PlacarTvOfficials.update(visual.officialsShow || {}, game, scoreboardModule.template === 'tv' || scoreboardModule.template === 'linha', { blocked: model3LineupBusy() });
    if (window.PlacarGeoOfficials) window.PlacarGeoOfficials.update(visual.officialsShow || {}, game, scoreboardModule.template === 'geometrico');
    if (window.PlacarGeoRound) window.PlacarGeoRound.update(visual.roundShow || {}, game, scoreboardModule.template === 'geometrico', { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, () => renderScoreboard());
    if (window.PlacarGeoMotm) window.PlacarGeoMotm.update(visual.motmShow || {}, game, scoreboardModule.template === 'geometrico');
    if (window.PlacarGeoVenue) window.PlacarGeoVenue.update(visual.venueShow || {}, venueGame(game, visual.venueShow), scoreboardModule.template === 'geometrico');
    if (window.PlacarGeoH2h) window.PlacarGeoH2h.update(visual.h2hShow || {}, game, scoreboardModule.template === 'geometrico', () => renderScoreboard());
    if (window.PlacarGeoScorers) window.PlacarGeoScorers.update(visual.scorersShow || {}, game, scoreboardModule.template === 'geometrico', state.catalog, () => renderScoreboard());
    if (window.PlacarGeoTicker) window.PlacarGeoTicker.update(visual.tickerShow || {}, game, scoreboardModule.template === 'geometrico', { catalog: state.catalog, liveRounds: visual.liveRounds || {} });
    if (window.PlacarGeoHalfStats) window.PlacarGeoHalfStats.update(visual.halfStatsShow || {}, game, scoreboardModule.template === 'geometrico', () => renderScoreboard());
    // Modelo TV: jogos da rodada e estatísticas do intervalo (telas cheias, o placar sai e volta) e o letreiro (some com
    // as telas cheias, a escalação e o placar embaixo no ar). Mesmos pedidos do Geométrico.
    const overlayRootNode = document.getElementById('overlayRoot');
    if (overlayRootNode && overlayRootNode.dataset.template !== scoreboardModule.template) overlayRootNode.dataset.template = scoreboardModule.template || '';
    // Telas do Modelo TV que o Linha também usa (no desenho do Linha, pelo CSS [data-template="linha"]).
    const isTv = scoreboardModule.template === 'tv' || scoreboardModule.template === 'linha';
    if (window.PlacarTvRound) window.PlacarTvRound.update(visual.roundShow || {}, game, isTv, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, () => renderScoreboard());
    if (window.PlacarTvHalfStats) window.PlacarTvHalfStats.update(visual.halfStatsShow || {}, game, isTv, () => renderScoreboard());
    // Lote 3 (Modelo TV): confronto direto, artilharia (tela cheia ou canto) e todos os grupos numa tela.
    if (window.PlacarTvH2h) window.PlacarTvH2h.update(visual.h2hShow || {}, game, isTv, () => renderScoreboard());
    if (window.PlacarTvScorers) window.PlacarTvScorers.update(visual.scorersShow || {}, game, isTv, state.catalog, () => renderScoreboard());
    if (window.PlacarTvGroups) window.PlacarTvGroups.update(visual.tableShow || {}, game, isTv, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, () => renderScoreboard());
    // Lote 2 (Modelo TV): melhor em campo, estádio e clima (canto de baixo) e contagem regressiva.
    if (window.PlacarTvMotm) window.PlacarTvMotm.update(visual.motmShow || {}, game, isTv);
    if (window.PlacarTvVenue) window.PlacarTvVenue.update(visual.venueShow || {}, venueGame(game, visual.venueShow), isTv);
    if (window.PlacarTvCountdown) window.PlacarTvCountdown.update(visual.countdownShow || {}, game, isTv, () => renderScoreboard());
    // O letreiro divide o pé da tela com os GCs, a arbitragem e as telas de canto: sai enquanto eles estão no ar.
    const bottomBusy = [window.PlacarTvLowScore, window.PlacarTvLineupBar, window.PlacarTvTexts, window.PlacarTvOfficials, window.PlacarTvMotm, window.PlacarTvVenue, window.PlacarTvCountdown]
      .some(item => item && item.busy && item.busy());
    if (window.PlacarTvTicker) window.PlacarTvTicker.update(visual.tickerShow || {}, game, isTv, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, { blocked: model3LineupBusy() || bottomBusy });
    // Página anterior/seguinte pelo painel: vale para a tela cheia no ar (jogos da rodada, confrontos ou tabela).
    const pageStep = visual.pageStep || {};
    if (lastPageStepId === null) lastPageStepId = pageStep.id || 0;
    else if (pageStep.id && pageStep.id !== lastPageStepId) {
      lastPageStepId = pageStep.id;
      const screen = [window.PlacarGeoRound, window.PlacarTvRound, window.PlacarGeoCup, window.PlacarGeoTable, window.PlacarSportvMore, window.PlacarSportvTable, window.PlacarSportvRound, window.PlacarSportvScreens, window.PlacarSomaArt].find(item => item && item.busy && item.busy() && item.page);
      if (screen) screen.page(pageStep.step);
    }
    // Aviso automático: um time do jogo mudou de posição na classificação ao vivo → mini "Times do jogo" ao vivo.
    const auto = visual.tableAuto || {};
    const autoGeo = scoreboardModule.template === 'geometrico' && window.PlacarGeoTable && window.PlacarGeoTable.show;
    const autoSportv = scoreboardModule.template === 'sportv' && window.PlacarSportvMore;
    const autoSoma = scoreboardModule.template === 'soma' && window.PlacarSomaArt;
    if (((model3TableLink && scoreboardModule.template === 'tv') || autoGeo || autoSportv || autoSoma) && auto.enabled && window.PlacarStandings) {
      const request = { id: 0, action: 'show', competitionId: auto.competitionId, groupId: auto.groupId, kind: 'mini', mode: 'match', page: 1, top: 4, teamIds: [], seconds: auto.seconds || 6, fixed: false, live: true };
      const snapshot = window.PlacarStandings.tableSnapshot(state.catalog, request, game, visual.liveRounds || {});
      const positions = snapshot ? Object.fromEntries(snapshot.pages[0].map(row => [row.abbr, row.position])) : null;
      const key = `${game.id}|${auto.competitionId}|${auto.groupId}`;
      if (positions && autoTableKey === key && window.PlacarStandings.positionsChanged(autoTablePositions, positions)) {
        if (autoSportv) window.PlacarSportvMore.position(window.PlacarStandings.tableSnapshot(state.catalog, request, game, visual.liveRounds || {}, { detail: true }), game, request.seconds);
        else if (autoSoma) window.PlacarSomaArt.position(request);
        else if (autoGeo) window.PlacarGeoTable.show(request, game, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, () => renderScoreboard());
        else model3TableLink.show(request, game, tableState);
      }
      autoTableKey = key;
      autoTablePositions = positions;
    } else {
      autoTableKey = null;
      autoTablePositions = null;
    }
    const shown = Boolean(visual.scoreboardVisible) && scoreboardModule.enabled !== false;
    const model3 = window.PlacarModel3;
    const template = scoreboardModule.template || 'tv';
    const templateChanged = lastScoreboardTemplate !== null && lastScoreboardTemplate !== template;
    if (templateChanged) {
      if (lastScoreboardTemplate === 'geometrico') {
        if (window.PlacarGeometrico) window.PlacarGeometrico.hide(true);
        if (window.PlacarGeoStrips) window.PlacarGeoStrips.clear();
        if (window.PlacarGeoShootout) window.PlacarGeoShootout.clear();
        if (window.PlacarGeoStats) window.PlacarGeoStats.clear();
        if (window.PlacarGeoIntro) window.PlacarGeoIntro.stop(false);
        if (window.PlacarGeoTable) window.PlacarGeoTable.stop(false);
        if (window.PlacarGeoGroups) window.PlacarGeoGroups.stop(false);
      } else if (lastScoreboardTemplate === 'linha') {
        leaveLinha(visual, game, true);
      } else if (lastScoreboardTemplate === 'tv') {
        if (model3) model3.deactivate();
      }
    }
    lastScoreboardTemplate = template;
    // Acontecimentos novos da central (servidor): só os do jogo desta cena (teste de gol: desta cena), em ordem.
    // Ao abrir, só marca a referência: nada antigo toca de novo.
    const list = state.events && Array.isArray(state.events.items) ? state.events.items : [];
    const seq = Number(state.events && state.events.seq) || 0;
    if (lastEventSeq !== null && seq < lastEventSeq) lastEventByGame.clear();
    lastEventSeq = seq;
    const gameKey = game.id;
    const isNewGameForOverlay = !lastEventByGame.has(gameKey);
    const lastGameEventId = lastEventByGame.get(gameKey) || 0;
    const fresh = isNewGameForOverlay ? [] : list.filter(event => Number(event.id) > lastGameEventId && (event.type === 'goalTest' ? event.data.visualId === selectedVisual.id : event.gameId === game.id));
    const maxGameEventId = list.filter(e => e.gameId === game.id || (e.type === 'goalTest' && (e.data || {}).visualId === selectedVisual.id)).reduce((max, e) => Math.max(max, Number(e.id) || 0), lastGameEventId);
    lastEventByGame.set(gameKey, maxGameEventId);
    const firstRender = isNewGameForOverlay;
    const isTvOrGeo = scoreboardModule.template === 'tv' || scoreboardModule.template === 'geometrico' || scoreboardModule.template === 'linha';
    const isGeo = scoreboardModule.template === 'geometrico';
    const geoFullBusy = () => Boolean(window.PlacarGeoIntro && window.PlacarGeoIntro.busy())
      || Boolean(window.PlacarGeoCountdown && window.PlacarGeoCountdown.coversScoreboard())
      || Boolean(window.PlacarGeoTable && window.PlacarGeoTable.busy() && (!window.PlacarGeoTable.kind || window.PlacarGeoTable.kind() === 'full'))
      || Boolean(window.PlacarGeoLineup && window.PlacarGeoLineup.busy())
      || Boolean(window.PlacarGeoCup && window.PlacarGeoCup.busy && window.PlacarGeoCup.busy())
      || Boolean(window.PlacarGeoOfficials && window.PlacarGeoOfficials.busy && window.PlacarGeoOfficials.busy());
    const cornerBlocked = isGeo ? geoFullBusy() : model3LineupBusy();
    // Próximos jogos e Promo (Modelo TV e Modelo Geométrico): dividem o canto superior direito; quem entra por último fica.
    if (window.PlacarTvNext) window.PlacarTvNext.update(visual.nextShow || {}, state.catalog || {}, isTvOrGeo, { blocked: cornerBlocked, geo: isGeo, onEnter: () => { if (window.PlacarTvPromo) window.PlacarTvPromo.stop(true); } });
    if (window.PlacarTvPromo) window.PlacarTvPromo.update(visual.promoShow || {}, isTvOrGeo, { blocked: cornerBlocked, geo: isGeo, onEnter: () => { if (window.PlacarTvNext) window.PlacarTvNext.stop(true); } });
    // Faixa de escalação (TV, Geométrico e Linha, cada um no seu desenho): no pé da tela, a escalação do momento linha por linha.
    const lineupBarStyle = { tv: 'tv', geometrico: 'geo', linha: 'linha', soma: 'soma' }[scoreboardModule.template] || '';
    if (window.PlacarTvLineupBar) window.PlacarTvLineupBar.update(visual.lineupBarShow || {}, game, Boolean(lineupBarStyle), { style: lineupBarStyle || 'tv' });
    // Textos (Modelo TV e Modelo Geométrico): GC de nome, lower third e entrevista; as telas cheias têm a vez.
    if (window.PlacarTvTexts) window.PlacarTvTexts.update({ name: visual.nameShow, text: visual.textShow, interview: visual.interviewShow, result: visual.resultShow, crowd: visual.crowdShow, matchup: visual.matchupShow, poll: visual.pollShow }, isTvOrGeo, { blocked: cornerBlocked, geo: isGeo, game, catalog: state.catalog });
    // Placar embaixo (Modelo TV e Modelo Geométrico): pedido do painel e o automático no intervalo e no fim de jogo (chave ligada).
    if (window.PlacarTvLowScore) {
      const reached = fresh.filter(event => event.type === 'period' && event.gameId === game.id).map(event => (event.data || {}).to).pop();
      window.PlacarTvLowScore.update(visual.lowScoreShow || {}, game, isTvOrGeo, {
        blocked: cornerBlocked,
        geo: isGeo,
        autoPeriod: visual.lowScoreAuto !== false ? reached : '',
        onChange: () => renderScoreboard()
      });
    }
    // Trilhas de gol: só nas cenas com a chave; gol toca a do lado, gol anulado e ■ param, ▶ toca a do lado.
    // A prévia do painel (preview=1) não toca: quem toca no computador é o próprio painel.
    if (window.PlacarTracks && !isPreviewFrame) {
      window.PlacarTracks.setVolume((Number(visual.trackVolume) || 0) / 100);
      if (selectedVisual.playTracks === true) {
        fresh.forEach(event => {
          const data = event.data || {};
          const side = data.side === 'away' ? 'away' : 'home';
          if (event.type === 'goalCancel' || (event.type === 'track' && data.action === 'stop')) window.PlacarTracks.stop();
          else if ((event.type === 'goal' && visual.trackAuto !== false) || (event.type === 'track' && data.action === 'play')) {
            const track = window.Placar.resolveGoalTrack(game, side, state.catalog);
            if (track) window.PlacarTracks.play(track.url, (Number(visual.trackVolume) || 0) / 100);
          }
        });
      }
    }
    const photo = (side, player) => scorerPhoto(game, state.catalog, side, player || {});
    // Gol contra: o lado é o do time que ganhou o gol; a foto do jogador vem do time dele (o outro).
    const playerSide = (side, player) => (player && player.ownGoal ? (side === 'away' ? 'home' : 'away') : side);
    // Modelo Linha: o Modelo 3 sai de cena; gol (só com o placar exibido), correção e teste de gol vão para a barra.
    const linha = window.PlacarLinha;
    // Faixas (autor, cartão, substituição, VAR) entram na fila do Linha; a do autor espera o GOOOOL terminar.
    const strips = window.PlacarLinhaStrips;
    const stripRules = window.PlacarLinhaStripRules;
    // Modelo Geométrico: Modelo 3 e Linha saem; o gol só troca o número (a animação do gol vem depois).
    const geo = window.PlacarGeometrico;
    if (scoreboardModule.template !== 'soma' && window.PlacarSoma) window.PlacarSoma.hide();
    if (scoreboardModule.template !== 'soma' && window.PlacarSomaStrips) window.PlacarSomaStrips.clear();
    if (scoreboardModule.template !== 'soma' && window.PlacarSomaArt) window.PlacarSomaArt.update(visual, { active: false, game });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportv) window.PlacarSportv.hide();
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvIntro) window.PlacarSportvIntro.update(visual.introShow || {}, {}, game, { active: false });
    if (window.PlacarSportvSound) window.PlacarSportvSound.set(!isPreviewFrame && selectedVisual.playTracks === true, (Number(visual.trackVolume) || 0) / 100);
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvMore) window.PlacarSportvMore.update(sportvMoreRequests(visual), null, { active: false });
    // Vinheta em tela cheia por cima de tudo.
    // Institucional da Globo (uma cor / duas cores): só no placar da Globo (Modelo TV); a do SporTV não pega esses pedidos.
    const vinhetaAsked = visual.vinhetaShow || {};
    const globoAsked = vinhetaAsked.kind === 'globoOne' || vinhetaAsked.kind === 'globoTwo';
    if (window.PlacarGloboVinheta) {
      globoVinhetaPlayer = globoVinhetaPlayer || window.PlacarGloboVinheta.createPlayer();
      globoVinhetaPlayer.update(vinhetaAsked.via === 'fonte' ? { id: vinhetaAsked.id, action: 'hide' } : vinhetaAsked, { active: scoreboardModule.template === 'tv', config: visual.globoVinheta, volume: (Number(visual.trackVolume) || 0) / 100, onStart: vinhetaStarted });
    }
    if (window.PlacarSportvVinheta) window.PlacarSportvVinheta.update(vinhetaAsked.via === 'fonte' || globoAsked ? { id: vinhetaAsked.id, action: 'hide' } : vinhetaAsked, { institutional: visual.institutional, back: visual.vinhetaBack || '', active: scoreboardModule.template === 'sportv', onStart: vinhetaStarted });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvScreens) window.PlacarSportvScreens.update(sportvScreenRequests(visual), null, { active: false });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvTexts) window.PlacarSportvTexts.update(sportvTextRequests(visual), null, { active: false });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvMini2) window.PlacarSportvMini2.update(visual.tableShow || {}, null, { active: false });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvRound) window.PlacarSportvRound.update(visual.roundShow || {}, {}, { active: false });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvTable) window.PlacarSportvTable.update(visual.tableShow || {}, {}, { active: false });
    if (scoreboardModule.template !== 'sportv' && window.PlacarSportvGcs) {
      window.PlacarSportvGcs.clear();
      window.PlacarSportvGcs.result(visual.lowScoreShow, game, list, { active: false });
    }
    if (scoreboardModule.template === 'geometrico' && geo) {
      if (model3) model3.deactivate();
      leaveLinha(visual, game, templateChanged);
      if (window.PlacarGeoIntro) window.PlacarGeoIntro.update(visual.introShow || {}, game, true, () => renderScoreboard());
      if (window.PlacarGeoTable) window.PlacarGeoTable.update(visual.tableShow || {}, game, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, true, () => renderScoreboard());
      if (window.PlacarGeoGroups) window.PlacarGeoGroups.update(visual.tableShow || {}, game, true, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, () => renderScoreboard());
      if (window.PlacarGeoCountdown) window.PlacarGeoCountdown.update(visual.countdownShow || {}, game, true, () => renderScoreboard());
      const introBusy = Boolean(window.PlacarGeoIntro && window.PlacarGeoIntro.busy()) || Boolean(window.PlacarGeoCountdown && window.PlacarGeoCountdown.coversScoreboard());
      const tableBusy = Boolean(window.PlacarGeoTable && window.PlacarGeoTable.busy() && (!window.PlacarGeoTable.kind || window.PlacarGeoTable.kind() === 'full'))
        || Boolean(window.PlacarGeoLineup && window.PlacarGeoLineup.busy());
      const lowScoreBusy = Boolean(window.PlacarTvLowScore && window.PlacarTvLowScore.busy());
      const geoShown = shown && !introBusy && !tableBusy && !lowScoreBusy;
      // Gol (e teste de gol) com o placar no ar: animação antes do número novo; gol desfeito para.
      fresh.forEach(event => {
        const side = (event.data || {}).side;
        if (event.type === 'goalCancel') geo.cancelGoal();
        else if ((event.type === 'goal' || event.type === 'goalTest') && geoShown && (side === 'home' || side === 'away')) geo.goal(side);
      });
      renderGeo(game, scoreboardPlacement(scoreboardModule), geoShown, firstRender);
      // Pênaltis: o quadro da disputa fica preso embaixo do relógio.
      const geoShootout = linhaShootout(game);
      if (window.PlacarGeoShootout) window.PlacarGeoShootout.render(geoShootout, geoShown);
      // Faixas do Geométrico (gol com autor, cartão, substituição, VAR) pelos acontecimentos novos da central.
      const geoStrips = window.PlacarGeoStrips;
      const geoRules = window.PlacarGeoStripRules;
      if (geoStrips && geoRules) {
        geoStrips.attach($('#geoStripsRoot'));
        geoStrips.setPosition(scoreboardModule.stripX, scoreboardModule.stripY);
        geoStrips.setLive(geoShown);
        fresh.forEach(event => geoRules.fromEvent(event, game, { events: list, catalog: state.catalog }).forEach(geoStrips.play));
        // Ao abrir com uma checagem de VAR em andamento, ela volta.
        const varNow = visual.varShow || {};
        if (firstRender && varNow.phase === 'check' && varNow.id) geoRules.fromEvent({ type: 'var', data: varNow }, game, {}).forEach(geoStrips.play);
      }
      // Estatísticas no Geométrico (escadinha sob os blocos dos times e o relógio): 9 estatísticas, Soma dos placares e Confronto do jogo.
      if (window.PlacarGeoStats) {
        const statShow = visual.statShow || {};
        if (statShow.id && statShow.id !== tieStripId) { tieStripId = statShow.id; tieStripStart = performance.now(); }
        const tieRow = Math.max(0, Math.floor((performance.now() - tieStripStart - TIE_STRIP_IN) / TIE_STRIP_STEP));
        tieStripRow = statShow.active && statShow.key === 'tie' ? tieRow : null;
        const geoDbg = geo.debug ? geo.debug() : {};
        const stripsDbg = geoStrips && geoStrips.debug ? geoStrips.debug() : {};
        const canShowStat = geoShown && !geoShootout && !geoDbg.open && !geoDbg.opened && geoDbg.phase !== 'goal' && !stripsDbg.showing && !stripsDbg.queue;
        window.PlacarGeoStats.update(statShow, game, state.catalog, tieRow, canShowStat);
      }
      return;
    }
    if (geo) geo.hide();
    if (window.PlacarGeoCountdown) window.PlacarGeoCountdown.update(visual.countdownShow || {}, game, false);
    if (window.PlacarGeoStrips) window.PlacarGeoStrips.clear();
    if (window.PlacarGeoShootout) window.PlacarGeoShootout.render(null, false);
    if (window.PlacarGeoStats) window.PlacarGeoStats.clear();
    if (window.PlacarGeoIntro) window.PlacarGeoIntro.stop(false);
    if (window.PlacarGeoTable) window.PlacarGeoTable.stop(false);
    if (window.PlacarGeoGroups) window.PlacarGeoGroups.update(visual.tableShow || {}, game, false);
    if (scoreboardModule.template === 'linha' && linha) {
      if (model3) model3.deactivate();
      linha.mount($('#linhaRoot'));
      const linhaTableShow = (visual.tableShow || {}).groupId === 'grid' ? { ...visual.tableShow, action: 'hide' } : (visual.tableShow || {});
      if (window.PlacarLinhaTable) window.PlacarLinhaTable.update(linhaTableShow, game, { catalog: state.catalog, liveRounds: visual.liveRounds || {} }, true);
      if (window.PlacarLinhaIntro) window.PlacarLinhaIntro.update(visual.introShow || {}, game, {}, true);
      if (strips) {
        strips.attach(linha.layer('strips'));
        strips.setLive(linhaBarShown(game, shown));
      }
      fresh.forEach(event => {
        const data = event.data || {};
        const eventStrips = strips && stripRules ? stripRules.fromEvent(event, game, { events: list, catalog: state.catalog }) : [];
        if (event.type === 'goalCancel') {
          linha.cancelGoals();
          if (strips) strips.drop('scorer');
          if (window.PlacarLinhaStage) window.PlacarLinhaStage.dropHeld(data.side);
        } else if (event.type === 'goal' && shown) {
          // Tela cheia no ar: o gol e a faixa do autor ficam guardados para quando a barra voltar.
          if (window.PlacarLinhaStage && window.PlacarLinhaStage.hold(data.side, eventStrips, game.id)) return;
          linha.goal(data.side);
        } else if (event.type === 'goalTest' && shown) linha.testGoal(data.side);
        eventStrips.forEach(strips.play);
      });
      // Estatística do placar (statShow) no Linha: faixa de pílulas; desligar tira a faixa.
      const linhaStat = visual.statShow || {};
      if (lastLinhaStatId === null) lastLinhaStatId = linhaStat.id || 0;
      else if (linhaStat.id && linhaStat.id !== lastLinhaStatId && strips && stripRules && stripRules.statStrip) {
        lastLinhaStatId = linhaStat.id;
        strips.drop('stat');
        playStat(linhaStat, game, (data, seconds, fixed) => { strips.drop('stat'); strips.play(stripRules.statStrip(game, data, seconds, fixed)); }, () => strips.drop('stat'));
      }
      // Ao abrir com uma checagem de VAR em andamento, ela volta parada (como no Modelo 3).
      const varOpen = visual.varShow || {};
      if (firstRender && strips && stripRules && varOpen.phase === 'check' && varOpen.id) stripRules.fromEvent({ type: 'var', data: varOpen }, game, {}).forEach(strips.play);
      renderLinha(game, scoreboardModule, shown);
      return;
    }
    leaveLinha(visual, game, templateChanged);
    if (scoreboardModule.template === 'sportv' && window.PlacarSportv) {
      if (model3) model3.deactivate();
      const sportv = window.PlacarSportv;
      const sportvGcs = window.PlacarSportvGcs;
      const sportvGcRules = window.PlacarSportvGcRules;
      // Placar embaixo (intervalo e fim de jogo no desenho do pacote): o placar de cima sai enquanto ele está no ar.
      sportvGcs.mount($('#sportvGcRoot'));
      sportvGcs.setGame(game);
      const sportvReached = fresh.filter(event => event.type === 'period' && event.gameId === game.id).map(event => (event.data || {}).to).pop();
      sportvGcs.result(visual.lowScoreShow || {}, game, list, { active: true, autoPeriod: visual.lowScoreAuto !== false ? sportvReached : '', onChange: () => renderScoreboard() });
      // Pré-jogo (botão Apresentação): o placar e os GCs esperam; escalação e placar embaixo têm a vez.
      // Desenho "grande" (Premiere 2026): a Apresentação vai para as faixas (sportv-texts) e esta fica quieta.
      const introBig = (visual.sportvIntro || {}).style === 'big';
      if (window.PlacarSportvIntro) window.PlacarSportvIntro.update(introBig ? { ...(visual.introShow || {}), action: 'hide' } : visual.introShow || {}, visual.sportvIntro || {}, game, { active: true, blocked: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy(), onChange: () => renderScoreboard() });
      sportvFullTurn(visual);
      // Tabela: completa no meio ou mini no canto do placar; o placar sai e volta depois.
      if (window.PlacarSportvTable) window.PlacarSportvTable.update(((visual.tableShow || {}).style === 'columns' || (visual.tableShow || {}).style === 'mini2' || (visual.tableShow || {}).groupId === 'grid') && visual.tableShow.action === 'show' ? { ...visual.tableShow, action: 'hide' } : visual.tableShow || {}, game, { active: true, blocked: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy() || sportvIntroBusy(), defer: sportvRoundBusy() || sportvScreenBusy(), covered: shown, catalog: state.catalog, liveRounds: visual.liveRounds || {}, onChange: () => renderScoreboard() });
      // Jogos da rodada: um por vez, com o som na troca.
      const roundLogosMode = (visual.roundShow || {}).logos;
      const roundLogos = roundLogosMode && roundLogosMode !== 'inherit'
        ? sportvLogos({ ...(visual.sportvIntro || {}), logos: roundLogosMode })
        : sportvLogos(visual.sportvIntro);
      if (window.PlacarSportvRound) window.PlacarSportvRound.update(visual.roundShow || {}, game, { active: true, blocked: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy() || sportvIntroBusy(), defer: sportvTableBusy() || sportvScreenBusy(), covered: shown, catalog: state.catalog, liveRounds: visual.liveRounds || {}, logos: roundLogos, onChange: () => renderScoreboard() });
      // Telas cheias: estatísticas do jogo, ranking, duas colunas e tela dividida.
      if (window.PlacarSportvScreens) window.PlacarSportvScreens.update(sportvScreenRequests(visual), game, { active: true, blocked: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy() || sportvIntroBusy(), defer: sportvTableBusy() || sportvRoundBusy(), covered: shown, catalog: state.catalog || {}, liveRounds: visual.liveRounds || {}, onChange: () => renderScoreboard() });
      const sportvShown = shown && !sharedFullBusy() && !sportvGcs.resultBusy() && !sportvLineupBusy() && !sportvIntroBusy() && !sportvTableBusy() && !sportvRoundBusy() && !sportvScreenBusy() && !(window.PlacarSportvMore && window.PlacarSportvMore.coversScoreboard());
      sportv.mount($('#sportvRoot'));
      fresh.forEach(event => {
        const side = (event.data || {}).side;
        if (event.type === 'goalCancel') sportv.cancelGoal();
        else if ((event.type === 'goal' || event.type === 'goalTest') && sportvShown && (side === 'home' || side === 'away')) sportv.goal(side);
      });
      renderSportv(game, scoreboardPlacement(scoreboardModule), sportvShown);
      // Tabela mini 2v: pendurada embaixo do placar, que continua no ar.
      if (window.PlacarSportvMini2) window.PlacarSportvMini2.update(visual.tableShow || {}, game, { active: true, shown: sportvShown, catalog: state.catalog, liveRounds: visual.liveRounds || {}, module: scoreboardPlacement(scoreboardModule), after: $('#sportvRoot') });
      // GCs do pé: autor, cartão e substituição, em fila (esperam o gol do placar terminar).
      fresh.forEach(event => {
        if (event.type === 'goalCancel') { sportvGcs.drop('goal'); return; }
        if (event.type === 'var' && (event.data || {}).phase === 'clear') { sportvGcs.drop('varCheck'); return; }
        sportvGcRules.fromEvent(event, game, { events: list, catalog: state.catalog, count: visual.scorerCount || 'match', subStyle: visual.subStyle || 'auto' }).forEach(sportvGcs.play);
      });
      // Ao abrir com uma checagem de VAR em andamento, ela volta.
      const sportvVar = visual.varShow || {};
      if (firstRender && sportvVar.phase === 'check' && sportvVar.id) sportvGcRules.varItems(game, sportvVar).forEach(sportvGcs.play);
      // Faixas e nomes no pé: uma de cada vez; as telas cheias têm a vez.
      if (window.PlacarSportvTexts) window.PlacarSportvTexts.update(sportvTextRequests(visual), game, { active: true, blocked: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy() || sportvIntroBusy() || sportvRoundBusy() || sportvScreenBusy(), catalog: state.catalog || {} });
      // Melhor em campo, público, enquete, promo, próximos, artilharia no canto, contagem, pênaltis e letreiro.
      if (window.PlacarSportvMore) window.PlacarSportvMore.update(sportvMoreRequests(visual), game, { active: true, shown, covered: sportvLineupBusy() || sportvGcs.resultBusy() || sharedFullBusy() || sportvIntroBusy() || sportvTableBusy() || sportvRoundBusy() || sportvScreenBusy(), textsBusy: Boolean(window.PlacarSportvTexts && window.PlacarSportvTexts.busy()) || Boolean(sportvGcs.debug().showing), catalog: state.catalog || {}, liveRounds: visual.liveRounds || {}, onChange: () => renderScoreboard() });
      // Fonte só de artes (placar noutra fonte): as faixas do pé não esperam o placar, só as telas cheias.
      // Placar oculto pelo operador: autor, cartão e substituição entram sozinhos, sem esperar o placar voltar.
      const sportvAlone = artView.boardOff || !shown;
      sportvGcs.setLive(sportvShown || (sportvAlone && !covered && !fullBusy()), sportvAlone);
      // Estatística do Ao vivo: faixa no pé da tela (pacote: GC Estatísiticas v.2), na mesma fila.
      const sportvStat = visual.statShow || {};
      if (lastSportvStatId === null) lastSportvStatId = sportvStat.id || 0;
      else if (sportvStat.id && sportvStat.id !== lastSportvStatId) {
        lastSportvStatId = sportvStat.id;
        playStat(sportvStat, game, (data, seconds, fixed) => sportvGcs.stat(window.PlacarSportvRules.statView(data), seconds, fixed), () => sportvGcs.stat(null));
      }
      return;
    }
    if (scoreboardModule.template === 'soma' && window.PlacarSoma) {
      if (model3) model3.deactivate();
      // Telas grandes, pé, cantos e letreiro: o placar sai nas telas grandes e no placar embaixo.
      const somaArt = window.PlacarSomaArt;
      if (somaArt) {
        const reached = fresh.filter(event => event.type === 'period' && event.gameId === game.id).map(event => (event.data || {}).to).pop();
        somaArt.update(visual, { active: true, game, catalog: state.catalog, liveRounds: visual.liveRounds || {}, events: list, venueGame, shown, autoPeriod: visual.lowScoreAuto !== false ? reached : '', barBusy: Boolean(window.PlacarTvLineupBar && window.PlacarTvLineupBar.busy()), onChange: () => renderScoreboard() });
      }
      const somaShown = shown && !somaCovered();
      window.PlacarSoma.mount($('#somaRoot'));
      fresh.forEach(event => {
        const side = (event.data || {}).side;
        if (event.type === 'goalCancel') window.PlacarSoma.cancelGoal();
        else if ((event.type === 'goal' || event.type === 'goalTest') && somaShown && (side === 'home' || side === 'away')) window.PlacarSoma.goal(side);
      });
      renderSoma(game, scoreboardPlacement(scoreboardModule), somaShown, firstRender);
      // Faixas do Soma (gaveta embaixo da faixa azul): autor, cartão, substituição, VAR e a estatística do Ao vivo.
      const somaStrips = window.PlacarSomaStrips;
      const somaRules = window.PlacarSomaStripRules;
      if (somaStrips && somaRules) {
        somaStrips.setGame(game);
        somaStrips.setLive(somaShown);
        fresh.forEach(event => {
          if (event.type === 'goalCancel') { somaStrips.drop('goal'); return; }
          somaRules.fromEvent(event, game).forEach(somaStrips.play);
        });
        const somaStat = visual.statShow || {};
        if (lastSomaStatId === null) lastSomaStatId = somaStat.id || 0;
        else if (somaStat.id && somaStat.id !== lastSomaStatId) {
          lastSomaStatId = somaStat.id;
          playStat(somaStat, game, (data, seconds, fixed) => { somaStrips.drop('stat'); somaStrips.play(somaRules.statStrip(game, data, seconds, fixed)); }, () => somaStrips.drop('stat'));
        }
        const varSoma = visual.varShow || {};
        if (firstRender && varSoma.phase === 'check' && varSoma.id) somaRules.fromEvent({ type: 'var', data: varSoma }, game).forEach(somaStrips.play);
      }
      return;
    }
    // Antes do placar: VAR, cartão e substituição entram na fila antes de o placar tocar a animação do cartão
    // vermelho somado (assim ela vem depois do GC).
    if (model3) fresh.forEach(event => {
      const data = event.data || {};
      if (event.type === 'card') model3.playCard(data.side, { type: data.type, number: data.role === 'coach' ? '' : data.number, name: data.role === 'coach' ? `${data.name} · ${data.type === 'yellow' ? 'TÉCNICO' : 'TÉCNICO EXPULSO'}` : data.name, photo: data.role === 'coach' ? '' : photo(data.side, data) });
      else if (event.type === 'sub') (data.events || []).forEach(item => model3.playSubstitution(item.side, item.pairs || []));
      else if (event.type === 'var') {
        const side = data.side === 'home' || data.side === 'away' ? data.side : '';
        if (data.phase === 'check') model3.varCheck({ side, kind: data.kind, motive: data.motive });
        else if (data.phase === 'clear') model3.varClear();
        else {
          const cardType = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
          const card = cardType && side && data.name ? { type: cardType, number: data.number, name: data.name, photo: photo(side, data) } : null;
          model3.varDecision({ side, decision: data.decision, decisionText: data.decisionText, number: data.number, name: data.name, card });
        }
      }
    });
    renderModel3(game, scoreboardPlacement(scoreboardModule), shown);
    // Ao abrir com uma checagem de VAR em andamento, ela volta parada.
    const varShow = visual.varShow || {};
    if (firstRender && model3 && varShow.phase === 'check' && varShow.id) {
      model3.varCheck({ side: varShow.side === 'home' || varShow.side === 'away' ? varShow.side : '', kind: varShow.kind, motive: varShow.motive }, { instant: true });
    }
    if (!model3) return;
    // Depois do placar: correção cancela gols na fila; gol só com o placar exibido (com autor, já com o jogador);
    // autor sem gol (ou com o placar fora do ar) mostra só a faixa.
    fresh.forEach(event => {
      const data = event.data || {};
      if (event.type === 'goalCancel') model3.cancelGoals();
      else if (event.type === 'goal') {
        const scorer = data.scorer ? { number: data.scorer.number, name: data.scorer.name, ownGoal: Boolean(data.scorer.ownGoal), photo: photo(playerSide(data.side, data.scorer), data.scorer) } : null;
        if (!shown) { if (scorer) model3.playScorer(data.side, scorer); return; }
        if (scorer && !model3LineupBusy()) { model3.playGoalWithScorer(data.side, data.from, data.to, scorer); return; }
        const held = (model3LineupLink && model3LineupLink.goal(data.side, data.from, data.to))
          || (model3IntroLink && model3IntroLink.goal(data.side, data.from, data.to))
          || (model3TableLink && model3TableLink.goal(data.side, data.from, data.to))
          || (model3CupLink && model3CupLink.goal(data.side, data.from, data.to));
        if (!held) {
          model3.playGoal(data.side, data.from, data.to);
          if (scorer) model3.playScorer(data.side, scorer);
        }
      } else if (event.type === 'scorer') model3.playScorer(data.side, { number: data.number, name: data.name, ownGoal: Boolean(data.ownGoal), photo: photo(playerSide(data.side, data), data) });
      else if (event.type === 'goalTest') model3.testGoal(data.side);
    });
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
  }

  // Barra do Linha: nos pênaltis ela sai e a disputa entra no lugar; ao entrar num jogo de copa, a faixa da copa.
  // A barra e a disputa ocupam o mesmo lugar: uma só entra depois que a outra saiu.
  let linhaWasShown = false;
  const LINHA_BAR_LEAVE = 900;
  // Cena em outro modelo: o Linha sai com as telas e faixas dele.
  function leaveLinha(visual, game, immediate = false) {
    if (!window.PlacarLinha) return;
    window.PlacarLinha.hide(immediate);
    linhaWasShown = false;
    if (window.PlacarLinhaTable) window.PlacarLinhaTable.update(visual.tableShow || {}, game, {}, false);
    if (window.PlacarLinhaIntro) window.PlacarLinhaIntro.update(visual.introShow || {}, game, {}, false);
    if (window.PlacarLinhaStage) window.PlacarLinhaStage.reset();
    if (window.PlacarLinhaStrips) {
      window.PlacarLinhaStrips.clear();
      window.PlacarLinhaStrips.setLive(false);
    }
    if (window.PlacarLinhaShootout) window.PlacarLinhaShootout.render(null, false);
  }

  // Modelo Geométrico: abrir/fechar pelo Nome no placar (ou campo open da cena); ao reabrir o OBS com ele aberto, aparece aberto, parado.
  const sportvIntroBusy = () => Boolean(window.PlacarSportvIntro && window.PlacarSportvIntro.busy());
  // Estádio e clima: só o clima, só o público ou tudo; a temperatura com a unidade escolhida.
  const venueGame = (game, request) => {
    if (!game || !request) return game;
    const match = { ...game.match };
    if (request.mode === 'crowd') match.weather = '';
    else if (match.weather && window.PlacarSportvTextRules) match.weather = window.PlacarSportvTextRules.weatherText(match.weather, request.unit);
    if (request.mode === 'weather') match.attendance = '';
    return { ...game, match };
  };
  const sportvTextRequests = visual => ({ name: visual.nameShow, interview: visual.interviewShow, text: visual.textShow, matchup: visual.matchupShow, result: visual.resultShow, // Sempre o mesmo pedido (com o id): trocar o desenho não pode parecer um pedido novo e pôr a arte no ar.
    presentation: (visual.sportvIntro || {}).style === 'big' ? visual.introShow || {} : { ...(visual.introShow || {}), action: 'hide' }, venue: visual.venueShow, officials: visual.officialsShow, lineup: visual.lineupBarShow });
  const sportvMoreRequests = visual => ({ motm: visual.motmShow, crowd: visual.crowdShow, poll: visual.pollShow, promo: visual.promoShow, next: visual.nextShow, scorers: visual.scorersShow, countdown: visual.countdownShow, ticker: visual.tickerShow });
  // Tela cheia nova com outra no ar: a que está sai e a nova entra em seguida (o pedido não se perde).
  let sportvFullIds = null;
  function sportvFullTurn(visual) {
    const table = visual.tableShow || {};
    const screens = [visual.halfStatsShow, visual.rankingShow, visual.splitShow, visual.h2hShow, visual.cupShow, (visual.scorersShow || {}).kind === 'corner' ? null : visual.scorersShow];
    const owners = { round: [visual.roundShow], screens: [...screens, table.style === 'columns' || table.groupId === 'grid' ? table : null], table: [table.style === 'columns' || table.style === 'mini2' || table.groupId === 'grid' ? null : table] };
    const ids = Object.fromEntries(Object.entries(owners).map(([key, list]) => [key, Math.max(0, ...list.filter(request => request && request.action === 'show').map(request => Number(request.id) || 0))]));
    const before = sportvFullIds;
    sportvFullIds = ids;
    if (!before) return;
    const asked = Object.keys(ids).filter(key => ids[key] > before[key]).sort((a, b) => ids[b] - ids[a])[0];
    if (!asked) return;
    const modules = { round: window.PlacarSportvRound, screens: window.PlacarSportvScreens, table: window.PlacarSportvTable };
    Object.keys(modules).forEach(key => { if (key !== asked && modules[key] && modules[key].busy()) modules[key].hide(true); });
  }
  const sportvScreenBusy = () => Boolean(window.PlacarSportvScreens && window.PlacarSportvScreens.busy());
  const sportvScreenRequests = visual => ({ stats: visual.halfStatsShow, ranking: visual.rankingShow, columns: ((visual.tableShow || {}).style === 'columns' && (visual.tableShow || {}).groupId !== 'grid') || (visual.tableShow || {}).action !== 'show' ? visual.tableShow : { ...(visual.tableShow || {}), action: 'hide' }, split: visual.splitShow, h2h: visual.h2hShow, scorers: visual.scorersShow, groups: (visual.tableShow || {}).groupId === 'grid' || (visual.tableShow || {}).action !== 'show' ? visual.tableShow : { ...(visual.tableShow || {}), action: 'hide' }, cup: visual.cupShow });
  const sportvRoundBusy = () => Boolean(window.PlacarSportvRound && window.PlacarSportvRound.busy());
  // Logos da transmissão (as mesmas escolhidas no pré-jogo).
  const sportvLogos = intro => { const logos = (intro || {}).logos || 'both'; if (logos === 'custom') return (intro.custom || []).slice(0, 2); return [logos !== 'premiere' && logos !== 'none' ? 'assets/sportv-logo.png' : '', logos !== 'sportv' && logos !== 'none' ? 'assets/sportv-premiere.png' : ''].filter(Boolean); };
  const sportvTableBusy = () => Boolean(window.PlacarSportvTable && window.PlacarSportvTable.busy());
  const sportvLineupBusy = () => Boolean(window.PlacarSportvLineup && window.PlacarSportvLineup.busy());
  // Modelo SporTV: nomes inteiros pelo Nome no placar (ou campo open da cena).
  function renderSportv(game, module, shown) {
    const sportv = window.PlacarSportv;
    sportv.mount($('#sportvRoot'));
    sportv.render(window.PlacarSportvRules.sportvSnapshot(game), module, shown);
    sportv.setOpen(Boolean(module.open) || currentNameRevealOpen());
  }

  function renderSoma(game, module, shown, firstRender) {
    const soma = window.PlacarSoma;
    soma.mount($('#somaRoot'));
    soma.render(window.PlacarSomaRules.somaSnapshot(game), module, shown, { still: false });
    soma.setOpen(Boolean(module.open) || currentNameRevealOpen());
  }

  function renderGeo(game, module, shown, firstRender) {
    const geo = window.PlacarGeometrico;
    geo.mount($('#geoRoot'));
    const open = Boolean(module.open) || currentNameRevealOpen();
    if (firstRender) geo.setOpen(open, true);
    geo.render(window.PlacarGeometricoRules.geoSnapshot(game), module, shown, { still: firstRender && open });
    geo.setOpen(open);
  }

  const linhaShootout = game => (window.PlacarLinhaShootoutRules ? window.PlacarLinhaShootoutRules.shootoutSnapshot(game) : null);
  const somaCovered = () => sharedFullBusy() || Boolean(window.PlacarSomaArt && window.PlacarSomaArt.coversScoreboard());
  const sharedFullBusy = () => [window.PlacarTvRound, window.PlacarTvHalfStats, window.PlacarTvH2h, window.PlacarTvScorers, window.PlacarTvGroups, window.PlacarGeoCup, window.PlacarTvLowScore].some(item => item && item.busy && item.busy())
    || Boolean(window.PlacarTvCountdown && window.PlacarTvCountdown.coversScoreboard());
  const linhaBarShown = (game, shown) => shown && !sharedFullBusy() && !linhaShootout(game) && !(window.PlacarLinhaShootout && (window.PlacarLinhaShootout.debug().shown || window.PlacarLinhaShootout.busy())) && !(window.PlacarLinhaStage && window.PlacarLinhaStage.busy());
  function renderLinha(game, module, shown) {
    const shootout = linhaShootout(game);
    const barShown = linhaBarShown(game, shown);
    const barWasUp = window.PlacarLinha.debug().shown;
    const revealOpen = currentNameRevealOpen();
    window.PlacarLinha.render(window.PlacarLinhaRules.linhaSnapshot(game, Date.now(), revealOpen), module, barShown, revealOpen);
    if (window.PlacarLinhaStrips) window.PlacarLinhaStrips.setLive(barShown);
    // Gols guardados durante a tabela completa: tocam com a barra de volta.
    if (barShown && window.PlacarLinhaStage) {
      window.PlacarLinhaStage.takeHeld(game.id).forEach(item => {
        window.PlacarLinha.goal(item.side);
        if (window.PlacarLinhaStrips) item.strips.forEach(window.PlacarLinhaStrips.play);
      });
    }
    if (window.PlacarLinhaShootout) window.PlacarLinhaShootout.render(shootout, shown, shootout && barWasUp ? LINHA_BAR_LEAVE : 0);
    if (barShown && !linhaWasShown && window.PlacarLinhaStrips && window.PlacarLinhaStripRules) {
      const cup = window.PlacarLinhaStripRules.cupStrip(game, state.catalog);
      if (cup) window.PlacarLinhaStrips.play(cup);
    }
    linhaWasShown = barShown;
  }

  // Escalação fixa ligada (com a chave "centralizar o placar"): o placar do Modelo TV ou Geométrico vai para o meio da tela.
  function scoreboardPlacement(module) {
    const { visual } = selectedOutput();
    const fixed = visual && visual.modules && visual.modules.fixedLineup;
    if (module.template === 'sportv') {
      const R = window.PlacarSportvLiveRules;
      return R && R.layoutOf((visual && visual.modules && visual.modules.liveScene) || {}) ? { ...module, ...R.boardPlacement() } : module;
    }
    if (!fixed || !fixed.enabled || fixed.centerScoreboard === false || !window.PlacarFixedLineupRules) return module;
    if (module.template === 'geometrico' && window.PlacarFixedLineupRules.geoScoreboardCenterX) {
      return { ...module, x: window.PlacarFixedLineupRules.geoScoreboardCenterX(module), centered: true };
    }
    return { ...module, x: window.PlacarFixedLineupRules.scoreboardCenterX(module), openX: window.PlacarFixedLineupRules.scoreboardCenterX(module, true) };
  }

  // Escalação fixa (modo persistente): painéis laterais que acompanham os lances pela lista da central.
  function renderFixedLineup() {
    if (!state || !window.PlacarFixedLineup) return;
    const { visual, module } = selectedOutput();
    const template = (module && module.template) || 'tv';
    const fixed = (visual && visual.modules && visual.modules.fixedLineup) || {};
    const sportv = template === 'sportv';
    const live = (visual && visual.modules && visual.modules.liveScene) || {};
    const donation = (state.visual && state.visual.donationShow) || {};
    const chatUrl = ((visual && visual.modules && visual.modules.background) || {}).chatUrl || '';
    // Cena live do SporTV: escalação fixa, campo, QR, chat e alerta no desenho dele.
    if (window.PlacarSportvLive) window.PlacarSportvLive.update({ on: Boolean(sportv && visual), live, fixed, game: visual ? resolveGame(state, fixed.gameId || module.gameId) : null, liveGame: visual ? resolveGame(state, module.gameId) : null, events: (state.events && state.events.items) || [], donation, chatUrl });
    window.PlacarFixedLineup.update(sportv ? {} : fixed, visual ? resolveGame(state, fixed.gameId || module.gameId) : null, (state.events && state.events.items) || [], template);
    // Cena live: campo ao vivo, QR de doação e alerta (jogo do placar da cena).
    if (window.PlacarLiveWidgets) window.PlacarLiveWidgets.update(sportv ? {} : live, visual ? resolveGame(state, module.gameId) : null, donation, chatUrl, template);
  }

  // Escalação do Modelo 3: sai no visual do pacote (overlay-model3-lineup.js).
  function renderLineupModule() {
    renderFixedLineup();
    // Fotos da escalação já baixadas antes da animação (o jogo da escalação e o do placar).
    if (window.PlacarModel3Lineup && window.PlacarModel3Lineup.preload && state) {
      const { lineupGame, game } = selectedOutput();
      [lineupGame, game].filter(Boolean).forEach(item => window.PlacarModel3Lineup.preload(item));
    }
    if (!state) return;
    applyOverlaySupersampling();
    const { lineupModule: module, lineupGame: game } = selectedOutput();
    const { module: scoreboardModule } = selectedOutput();
    if (model3LineupLink) model3LineupLink.update(module || {}, game, (scoreboardModule && scoreboardModule.template) || 'tv');
    // Escalação do Modelo Linha: mesmo módulo da cena; cartões do jogo pela lista da central.
    if (window.PlacarLinhaLineup) window.PlacarLinhaLineup.update(module || {}, game, { events: (state.events && state.events.items) || [] }, Boolean(scoreboardModule && scoreboardModule.template === 'linha'));
    // Escalação do SporTV: o mesmo módulo; o placar e os GCs esperam ela sair.
    if (window.PlacarSportvLineup) window.PlacarSportvLineup.update(module || {}, game, Boolean(scoreboardModule && scoreboardModule.template === 'sportv'), () => renderScoreboard());
    // Escalação do Soma: o mesmo módulo; o placar sai e volta.
    if (window.PlacarSomaArt) window.PlacarSomaArt.lineup(module || {}, game, Boolean(scoreboardModule && scoreboardModule.template === 'soma'), () => renderScoreboard());
    // Escalação do Geométrico: o mesmo módulo; ao sair, o placar volta.
    if (window.PlacarGeoLineup) window.PlacarGeoLineup.update(module || {}, game, { events: (state.events && state.events.items) || [] }, Boolean(scoreboardModule && scoreboardModule.template === 'geometrico'), () => renderScoreboard());
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const next = await api.state();
      if (!state || Number(next.revision) !== lastRevision) {
        // Escudo de seleção: troca o escudo dos times com a chave ligada pela bandeira no escudo padrão.
        state = applyArts(window.PlacarFlagShield ? window.PlacarFlagShield.apply(next) : next);
        lastRevision = Number(next.revision) || 0;
        // Ajustes > Cores dos times: texto branco quando legível (vale para todos os modelos).
        if (window.Placar && window.Placar.setTeamTextRule) window.Placar.setTeamTextRule(!next.settings || next.settings.teamColorsBank !== false);
        applyOverlaySupersampling();
        renderBackgroundModule();
        renderScoreboard();
        renderLineupModule();
      } else {
        applyOverlaySupersampling();
        const { game, module } = selectedOutput();
        // Relógio andando sem estado novo: a barra do Linha também acompanha.
        if (game && module.template === 'linha' && window.PlacarLinha) {
          renderLinha(game, module, Boolean(state.visual && state.visual.scoreboardVisible) && module.enabled !== false);
        } else if (game && module.template === 'geometrico' && window.PlacarGeometrico) {
          const shown = Boolean(state.visual && state.visual.scoreboardVisible) && module.enabled !== false;
          const introBusy = Boolean(window.PlacarGeoIntro && window.PlacarGeoIntro.busy()) || Boolean(window.PlacarGeoCountdown && window.PlacarGeoCountdown.coversScoreboard());
          const tableBusy = Boolean(window.PlacarGeoTable && window.PlacarGeoTable.busy() && (!window.PlacarGeoTable.kind || window.PlacarGeoTable.kind() === 'full'))
            || Boolean(window.PlacarGeoLineup && window.PlacarGeoLineup.busy());
          const lowScoreBusy = Boolean(window.PlacarTvLowScore && window.PlacarTvLowScore.busy());
          renderGeo(game, scoreboardPlacement(module), shown && !introBusy && !tableBusy && !lowScoreBusy, false);
        } else if (game && module.template === 'sportv' && window.PlacarSportv) {
          renderSportv(game, scoreboardPlacement(module), Boolean(state.visual && state.visual.scoreboardVisible) && module.enabled !== false && !sharedFullBusy() && !(window.PlacarSportvGcs && window.PlacarSportvGcs.resultBusy()) && !sportvLineupBusy() && !sportvIntroBusy() && !sportvTableBusy() && !sportvRoundBusy() && !sportvScreenBusy() && !(window.PlacarSportvMore && window.PlacarSportvMore.coversScoreboard()));
        } else if (game && module.template === 'soma' && window.PlacarSoma) {
          renderSoma(game, scoreboardPlacement(module), Boolean(state.visual && state.visual.scoreboardVisible) && module.enabled !== false && !somaCovered(), false);
        } else if (game && window.PlacarModel3) {
          window.PlacarModel3.render(model3Snapshot(game), scoreboardPlacement(module));
        }
      }
    } catch (err) {
      console.error('[OVERLAY POLL ERROR]', err && (err.stack || err.message || String(err)));
    } finally { polling = false; }
  }

  // Tela cheia no ar nesta fonte (a outra fonte, do placar, sai enquanto ela estiver).
  const isBusy = name => Boolean(window[name] && window[name].busy && window[name].busy());
  function fullBusy() {
    return model3LineupBusy() || sharedFullBusy() || Boolean(window.PlacarSportvGcs && window.PlacarSportvGcs.resultBusy())
      || ['PlacarSportvLineup', 'PlacarSportvIntro', 'PlacarSportvTable', 'PlacarSportvRound', 'PlacarSportvScreens', 'PlacarSportvVinheta', 'PlacarGeoIntro', 'PlacarGeoLineup', 'PlacarGeoOfficials', 'PlacarGeoGroups', 'PlacarGeoRound', 'PlacarGeoHalfStats', 'PlacarGeoH2h', 'PlacarGeoScorers', 'PlacarLinhaStage', 'PlacarSomaArt'].some(isBusy)
      || (isBusy('PlacarGeoTable') && (!window.PlacarGeoTable.kind || window.PlacarGeoTable.kind() === 'full'))
      || [window.PlacarSportvMore, window.PlacarGeoCountdown].some(item => Boolean(item && item.coversScoreboard && item.coversScoreboard()));
  }
  // Para o servidor (overlay-report.js): quem é esta tela e se há tela cheia nela.
  window.PlacarOverlayInfo = () => {
    const { game } = state ? selectedOutput() : {};
    return { client: overlayClient, visual: artLinkId ? '' : urlParams.get('visual') || '', link: artLinkId, game: game ? game.id : '', partial: artView.partial, full: artView.partial && Boolean(state) && fullBusy() };
  };
  // Fonte do placar (ou do letreiro) separada: pergunta se outra fonte do mesmo jogo está com tela cheia.
  let askingCover = false;
  async function readCover() {
    const { game, visual } = state && artView.partial && !isPreviewFrame ? selectedOutput() : {};
    const wants = Boolean(game) && (!artView.off.includes('placar') || !artView.off.includes('letreiro')) && ((visual && visual.arts) || {}).cover !== false;
    if (!wants) { if (covered) { covered = false; lastRevision = -1; } return; }
    if (askingCover) return;
    askingCover = true;
    try {
      const reply = await (await fetch(`/api/overlay/cover?client=${overlayClient}&game=${encodeURIComponent(game.id)}`, { cache: 'no-store' })).json();
      if (reply.covered !== covered) { covered = reply.covered === true; lastRevision = -1; }
    } catch {} finally { askingCover = false; }
  }
  setInterval(readCover, 200);

  poll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderScoreboard);
  setInterval(poll, 250);
})();
