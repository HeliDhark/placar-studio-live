(function () {
  'use strict';

  // Lote 2 do Modelo TV (aprovado em 2026-11-08), com as peças do próprio TV:
  // - Melhor em campo (canto de baixo, à esquerda): foto do jogador, etiqueta verde-limão "MELHOR EM CAMPO", nome na
  //   barra azul-marinho, "POSIÇÃO · TIME" na faixa escura com a nota na caixa verde-limão e a linha dos números.
  // - Estádio e clima: o desenho do GC de público (nome do estádio + ícone; cidade e público; clima na caixa verde-limão).
  // - Contagem regressiva: a barra de próximo jogo da Globo ("próximo jogo no centro" do TV) com "COMEÇA EM 12:34" na
  //   caixa verde-limão de baixo; tamanho e posição como no Geométrico. Em cima à esquerda, o placar sai.
  // Dados e pedidos: os mesmos do Geométrico (motmShow, venueShow, countdownShow).

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');

  // ---- Regras puras (testadas) ----
  // Estádio: nome; embaixo cidade e público; o clima à parte (caixa verde-limão).
  function tvVenueView(game) {
    const match = (game && game.match) || {};
    const stadium = upper(match.stadium);
    if (!stadium) return null;
    const attendance = String(match.attendance || '').replace(/\D/g, '');
    const line = [upper(match.city), attendance ? `PÚBLICO ${Number(attendance).toLocaleString('pt-BR')}` : ''].filter(Boolean).join(' · ');
    return { stadium, line, weather: upper(match.weather) };
  }

  window.PlacarTvLote2Rules = { tvVenueView };
  if (typeof document === 'undefined') return;

  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const play = (node, frames, duration, delay) => (node.animate ? node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' }) : null);
  const wipe = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }];
  const STADIUM_ICON = '<svg width="40" height="32" viewBox="0 0 40 32" fill="none" stroke="#cdf79d" stroke-width="2.4"><ellipse cx="20" cy="10" rx="17" ry="6"/><path d="M3 10v12c0 3.3 7.6 6 17 6s17-2.7 17-6V10"/><path d="M3 16c0 3.3 7.6 6 17 6s17-2.7 17-6"/></svg>';
  // Texto que não cabe encolhe na largura (como os GCs do TV).
  const squeeze = (node, room) => { node.style.display = 'inline-block'; node.style.transformOrigin = 'left center'; node.style.transform = ''; if (node.scrollWidth > room) node.style.transform = `scaleX(${(room / node.scrollWidth).toFixed(4)})`; };
  const img = (parent, className, src) => {
    const node = make(className, parent, 'img');
    node.alt = '';
    node.referrerPolicy = 'no-referrer';
    if (!src) { node.style.visibility = 'hidden'; return node; }
    node.onerror = () => { if (/^https?:\/\//i.test(src) && !node.dataset.proxy) { node.dataset.proxy = '1'; node.src = imageUrl(src); return; } node.style.visibility = 'hidden'; };
    node.src = src;
    return node;
  };

  function buildMotm(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('tv2-box tv2-motm', root);
    const photo = make('tv2-photo', box);
    // Sem foto: o escudo do time grande no lugar dela (e sem o escudinho do canto).
    if (view.photo) { img(photo, '', view.photo); if (view.crest) img(box, 'tv2-motm-crest', view.crest); } else if (view.crest) img(photo, 'is-crest', view.crest);
    make('tv2-tag', box, 'div', 'MELHOR EM CAMPO');
    const name = make('tv2-head', box);
    const nameText = make('', name, 'span', view.name);
    const band = make('tv2-band', box);
    const bandText = make('', band, 'span', [view.position, view.team].filter(Boolean).join(' · '));
    const rate = make('tv2-num', box, 'div', `NOTA ${view.rating}`);
    const stats = view.stats ? make('tv2-stats', box) : null;
    if (stats) make('', stats, 'span', view.stats);
    squeeze(nameText, 470 - 36);
    squeeze(bandText, 470 - 36 - 124 - 12);
    if (stats) squeeze(stats.firstChild, 470 - 36);
    play(photo, [{ opacity: 0 }, { opacity: 1 }], 400, 0);
    play(name, wipe, 450, 100);
    play(band, wipe, 450, 250);
    play(rate, wipe, 350, 500);
    if (stats) play(stats, wipe, 400, 450);
    play(box.querySelector('.tv2-tag'), [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 300, 600);
    return box;
  }

  function buildVenue(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('tv2-box tv2-venue', root);
    const head = make('tv2-vhead', box);
    const name = make('', head, 'span', view.stadium);
    head.insertAdjacentHTML('beforeend', STADIUM_ICON);
    const band = make('tv2-vband', box);
    const line = make('', band, 'span', view.line || ' ');
    const weather = view.weather ? make('tv2-vnum', box, 'div', view.weather) : null;
    // Caixa do clima do tamanho do texto (até 260 px); a faixa termina antes dela.
    const weatherWidth = weather ? Math.min(260, Math.max(124, weather.scrollWidth + 28)) : 0;
    if (weather) weather.style.width = `${weatherWidth}px`;
    squeeze(name, 600 - 18 - 64);
    squeeze(line, 600 - 18 - weatherWidth - 12);
    play(head, wipe, 400, 0);
    play(band, wipe, 400, 200);
    if (weather) play(weather, wipe, 300, 450);
    return box;
  }

  // Uma tela de canto por pedido, com tempo ou fixa; troca de jogo tira (como no Geométrico).
  function corner(build, viewOf) {
    let node = null;
    let timer = null;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    const stop = () => {
      clearTimeout(timer);
      if (!node) return;
      const leaving = node;
      node = null;
      if (leaving.animate) leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      setTimeout(() => leaving.remove(), 320);
    };
    const start = (request, game, instant) => {
      stop();
      const view = viewOf(game, request);
      if (!view) return;
      node = build(view);
      gameId = game.id;
      if (instant && node.getAnimations) node.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      if (!request.fixed) timer = setTimeout(stop, Math.max(3, Number(request.seconds) || 10) * 1000);
    };
    const update = (request = {}, game = null, active = false) => {
      if (node && (!active || !game || game.id !== gameId)) stop();
      if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
      if (!seeded) {
        seeded = true;
        lastId = request.id || 0;
        if (request.action === 'show' && request.fixed && request.id) start(request, game, true);
        return;
      }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') return stop();
      start(request, game, false);
    };
    return { update, stop, busy: () => Boolean(node) };
  }

  const motmOf = (game, request) => (window.PlacarGeoMotmVenueRules ? window.PlacarGeoMotmVenueRules.motmView(game, request) : null);
  window.PlacarTvMotm = corner(buildMotm, motmOf);
  window.PlacarTvVenue = corner(buildVenue, game => tvVenueView(game));

  // ---- Contagem regressiva ----
  const SIZES = { large: 1.25, medium: 0.9, small: 0.6 };
  const CD_W = 869;
  const CD_H = 145;
  let shown = null;
  let ticker = null;
  let cdSeeded = false;
  let cdLastId = 0;
  let cdGameId = null;
  let cdChanged = null;

  function buildCountdown(view, request) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('tv2-cd', root);
    const head = view.foot ? make('tv2-cd-top', box, 'div', view.foot) : null;
    const lift = color => (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack(color || '#363636') : (color || '#363636'));
    const bar = (side, team) => {
      const node = make(`tv2-cd-band is-${side}`, box);
      const color = lift(team.primary);
      node.style.background = side === 'home' ? `linear-gradient(90deg, ${color}cc, ${color})` : `linear-gradient(90deg, ${color}, ${color}cc)`;
      const label = make('', node, 'span', team.name);
      squeeze(label, 400 - 2 * 46);
      label.style.transformOrigin = 'center';
      return node;
    };
    const home = bar('home', view.home);
    const away = bar('away', view.away);
    img(box, 'tv2-cd-crest is-home', view.home.crest);
    img(box, 'tv2-cd-crest is-away', view.away.crest);
    const foot = make('tv2-cd-foot', box);
    make('tv2-cd-label', foot, 'span', 'COMEÇA EM');
    const clock = make('tv2-cd-clock', foot, 'b', '');
    play(home, wipe, 450, 0);
    play(away, [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }], 450, 0);
    if (head) play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 300);
    play(foot, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 400);
    return { box, clock, request };
  }

  // Posições como no Geométrico: centro, em cima (centro), em cima à esquerda (no lugar do placar) e embaixo à esquerda.
  function placeCountdown(box, request) {
    const scale = SIZES[request.size] || SIZES.large;
    const pos = request.pos || 'center';
    const left = pos === 'topLeft' ? 54 : pos === 'bottomLeft' ? 120 : (1920 - CD_W * scale) / 2;
    const top = pos === 'center' ? (1080 - CD_H * scale) / 2 : pos === 'bottomLeft' ? 1080 - CD_H * scale - 50 : 40;
    Object.assign(box.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, transform: `scale(${scale})` });
  }

  function stopCountdown(animated = true) {
    clearInterval(ticker);
    ticker = null;
    if (!shown) return;
    const leaving = shown.box;
    shown = null;
    if (animated && leaving.animate) {
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      setTimeout(() => leaving.remove(), 320);
    } else leaving.remove();
    if (cdChanged) cdChanged();
  }

  function startCountdown(request, game, instant) {
    stopCountdown(false);
    const rules = window.PlacarGeoCountdownRules;
    const endsAt = Number(request.endsAt) || 0;
    if (!rules || endsAt <= Date.now()) return;
    shown = buildCountdown(rules.countdownView(game), request);
    shown.endsAt = endsAt;
    placeCountdown(shown.box, request);
    cdGameId = game.id;
    if (instant && shown.box.getAnimations) shown.box.getAnimations({ subtree: true }).forEach(animation => animation.finish());
    const tick = () => {
      if (!shown) return;
      const left = shown.endsAt - Date.now();
      if (left <= 0) return stopCountdown(true);
      shown.clock.textContent = rules.formatCountdown(left);
    };
    tick();
    ticker = setInterval(tick, 250);
    if (cdChanged) cdChanged();
  }

  function updateCountdown(request = {}, game = null, active = false, onChange = null) {
    cdChanged = onChange;
    if (shown && (!active || !game || game.id !== cdGameId)) stopCountdown(false);
    if (!active || !game) { cdLastId = request.id || cdLastId; cdSeeded = true; return; }
    if (!cdSeeded) {
      cdSeeded = true;
      cdLastId = request.id || 0;
      if (request.action === 'show' && request.id) startCountdown(request, game, true);
      return;
    }
    if (!request.id || request.id === cdLastId) return;
    cdLastId = request.id;
    if (request.action !== 'show') return stopCountdown(true);
    startCountdown(request, game, false);
  }

  // coversScoreboard: em cima à esquerda, no lugar do placar (só aí o placar sai).
  window.PlacarTvCountdown = { update: updateCountdown, stop: stopCountdown, busy: () => Boolean(shown), coversScoreboard: () => Boolean(shown && shown.request.pos === 'topLeft') };
})();
