(function () {
  'use strict';

  // Estatísticas do intervalo do Modelo TV (aprovado em 2026-11-08: o conceito do Geométrico adaptado ao TV/Globo).
  // No alto, a barra de intervalo do TV (as mesmas peças do "placar embaixo": competição, escudos, nomes e placar);
  // embaixo, até 8 linhas escuras translúcidas alternadas: número de cada time nas pontas (quem lidera em verde-limão,
  // o outro em branco apagado), o nome no meio (encolhe para caber, nunca invade os números) e barras finas saindo do
  // centro nas cores dos times. Dados: PlacarGeoHalfStatsRules.halfStatsView (o mesmo do Geométrico).

  // ---- Regras puras (testadas) ----
  const number = text => { const value = parseFloat(String(text === undefined || text === null ? '' : text).replace(',', '.')); return Number.isFinite(value) ? Math.max(0, value) : 0; };
  // Quem lidera cada linha e o tamanho das barras (0–1 de cada lado).
  function rowShape(row) {
    const home = number(row.home);
    const away = number(row.away);
    const total = home + away;
    return { lead: home > away ? 'home' : away > home ? 'away' : '', homeShare: total > 0 ? home / total : 0, awayShare: total > 0 ? away / total : 0 };
  }

  window.PlacarTvHalfStatsRules = { rowShape };
  if (typeof document === 'undefined') return;

  // ---- Desenho (1920×1080) ----
  const BAR_SHIFT = -780; // a barra do placar embaixo (y 914–1030) sobe para y 134–250
  const LEFT = 560;
  const W = 800;
  const TOP = 286;
  const ROW = 62;
  const GAP = 6;
  const NUM = 110;
  const NAME_ROOM = 400 - 56 - 84;
  const CREST_HOME = 520;
  const CREST_AWAY = 1316;
  const EXIT_MS = 400;
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const play = (node, frames, duration, delay) => (node.animate ? node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'both' }) : null);

  let stage = null;
  let running = false;
  let holdTimer = null;
  let doneHandler = null;
  let seeded = false;
  let lastId = 0;
  let gameId = null;

  function crest(parent, className, team) {
    if (!team.crest) { const node = make(`${className} is-fallback`, parent); node.textContent = team.abbr; return node; }
    const img = make(className, parent, 'img');
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`; return; }
      img.style.visibility = 'hidden';
    };
    img.src = team.crest;
    return img;
  }

  // Barra dos times: mesmas classes do placar embaixo (tvl-*), dentro de uma caixa deslocada para o alto.
  function buildBar(parent, low, head) {
    const bar = make('tvl-box tvh-top', parent);
    bar.style.transform = `translateY(${BAR_SHIFT}px)`;
    if (head) make('tvl-comp', bar, 'div', head);
    const team = (side, snap) => {
      const node = make(`tvl-team is-${side}`, bar);
      node.style.background = `linear-gradient(90deg, ${snap.colors[0]}, ${snap.colors[1]})`;
      const label = make('tvl-name', node, 'span', snap.name);
      return label;
    };
    const labels = [team('home', low.home), team('away', low.away)];
    make('tvl-score is-home', bar, 'div', String(low.home.score));
    make('tvl-score is-away', bar, 'div', String(low.away.score));
    make('tvl-sep', bar);
    // Escudos nas pontas da barra, onde o placar embaixo os deixa no fim da entrada.
    crest(bar, 'tvl-crest is-home', low.home).style.left = CREST_HOME + 'px';
    crest(bar, 'tvl-crest is-away', low.away).style.left = CREST_AWAY + 'px';
    const fit = () => labels.forEach(label => { label.style.transform = ''; if (label.scrollWidth > NAME_ROOM) label.style.transform = `scaleX(${(NAME_ROOM / label.scrollWidth).toFixed(4)})`; });
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    return bar;
  }

  function build(view, low, head) {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('tvh-stage', root);
    const bar = buildBar(stage, low, head);
    play(bar, [{ opacity: 0 }, { opacity: 1 }], 400, 0);
    view.rows.forEach((row, i) => {
      const shape = rowShape(row);
      const top = TOP + i * (ROW + GAP);
      const line = make(`tvh-row${i % 2 ? ' is-alt' : ''}`, stage);
      Object.assign(line.style, { left: `${LEFT}px`, top: `${top}px`, width: `${W}px`, height: `${ROW}px` });
      make(`tvh-num is-home${shape.lead === 'away' ? ' is-behind' : ''}`, line, 'div', String(row.home));
      make(`tvh-num is-away${shape.lead === 'home' ? ' is-behind' : ''}`, line, 'div', String(row.away));
      const name = make('tvh-label', line, 'div', row.label);
      for (let size = 24; name.scrollWidth > name.clientWidth && size > 16; size -= 1) name.style.fontSize = `${size}px`;
      const room = (W - 2 * NUM) / 2 - 20;
      const homeBar = make('tvh-bar is-home', line);
      Object.assign(homeBar.style, { width: `${room * shape.homeShare}px`, left: `${W / 2 - room * shape.homeShare}px`, background: view.home.bar });
      const awayBar = make('tvh-bar is-away', line);
      Object.assign(awayBar.style, { width: `${room * shape.awayShare}px`, left: `${W / 2}px`, background: view.away.bar });
      make('tvh-mid', line);
      play(line, [{ opacity: 0, transform: 'translateY(-12px)' }, { opacity: 1, transform: 'none' }], 400, 250 + i * 70);
    });
  }

  function start(view, low, head, opts = {}, onDone) {
    stop(false);
    if (!view || !view.rows.length || !low) return false;
    running = true;
    doneHandler = onDone || null;
    const model3 = window.PlacarModel3;
    const go = () => {
      if (!running) return;
      if (model3) model3.suspend(true);
      build(view, low, head);
      if (!opts.fixed) holdTimer = setTimeout(() => stop(true), Math.max(4, Number(opts.seconds) || 15) * 1000);
    };
    if (model3 && !opts.instant) model3.hide(go);
    else go();
    return true;
  }

  function stop(animated = true) {
    clearTimeout(holdTimer);
    holdTimer = null;
    const wasRunning = running;
    running = false;
    const leaving = stage;
    stage = null;
    const done = doneHandler;
    doneHandler = null;
    const finish = () => {
      if (leaving) leaving.remove();
      if (wasRunning && window.PlacarModel3) window.PlacarModel3.suspend(false);
      if (wasRunning && done) done();
    };
    if (!animated || !leaving) { finish(); return; }
    play(leaving, [{ opacity: 1 }, { opacity: 0 }], EXIT_MS, 0);
    setTimeout(finish, EXIT_MS + 30);
  }

  // Pedido do painel (visual.halfStatsShow, o mesmo do Geométrico); active: a cena está no Modelo TV.
  function update(request = {}, game = null, active = false, onDone = null) {
    if (running && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      const rules = window.PlacarGeoHalfStatsRules;
      const lowRules = window.PlacarTvLowScoreRules;
      if (!game || !rules || !lowRules) return;
      const view = rules.halfStatsView(game, request.keys || [], '');
      const low = lowRules.lowScoreSnapshot(game);
      const head = String(request.title || '').trim().toLocaleUpperCase('pt-BR') || low.label.join(' · ');
      if (start(view, low, head, { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id;
    };
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id) go(true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    go(false);
  }

  window.PlacarTvHalfStats = { update, start, stop, busy: () => running };
})();
