(function () {
  'use strict';

  // Arbitragem do Modelo Geométrico (mockup aprovado): tela cheia como a escalação — árbitro em destaque (nome, país e
  // médias do SofaScore) e a equipe em painéis menores em degrau. Mesmo pedido do painel do Modelo TV (officialsShow).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const CREW = [['assistant1', 'ASSISTENTE 1'], ['assistant2', 'ASSISTENTE 2'], ['fourth', 'QUARTO ÁRBITRO'], ['var', 'VAR'], ['avar', 'AVAR']];
  // Nome em duas partes: o último nome grande, o resto pequeno em cima.
  const split = name => {
    const words = upper(name).split(/\s+/).filter(Boolean);
    return words.length > 1 ? { first: words.slice(0, -1).join(' '), last: words[words.length - 1] } : { first: '', last: words[0] || '' };
  };
  // País: o SofaScore manda a sigla (BR); vira o nome em português.
  const country = value => {
    const raw = text(value);
    if (/^[a-z]{2}$/i.test(raw) && typeof Intl !== 'undefined' && Intl.DisplayNames) {
      try { return upper(new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(raw.toUpperCase())); } catch {}
    }
    return upper(raw);
  };
  const decimal = (value, digits) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

  function geoOfficialsView(game) {
    const match = (game && game.match) || {};
    const officials = match.officials || {};
    const teams = (game && game.teams) || {};
    const games = Math.max(0, Math.floor(Number(match.refereeGames) || 0));
    const stats = games ? [
      { value: decimal((Number(match.refereeYellow) || 0) / games, 1), label: 'AMARELOS/JOGO' },
      { value: decimal((Number(match.refereeRed) || 0) / games, 2), label: 'VERMELHOS/JOGO' },
      { value: String(games), label: 'JOGOS' }
    ] : [];
    const main = text(officials.referee) ? { ...split(officials.referee), country: country(officials.refereeCountry), stats } : null;
    const crew = CREW.filter(([role]) => text(officials[role])).map(([role, label]) => ({ role, label, ...split(officials[role]) }));
    const name = side => upper((teams[side] || {}).name) || upper((teams[side] || {}).abbr);
    return { title: [name('home'), name('away')].filter(Boolean).join(' × '), main, crew };
  }

  window.PlacarGeoOfficialsRules = { geoOfficialsView };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const REFEREE = '#f5c400';
  const EXIT_MS = 450;
  let stage = null;
  let gameId = null;
  let lastRequestId = 0;
  let seeded = false;
  let hideTimer = null;
  let doneHandler = null;
  const make = (className, parent, tag = 'div', content = '') => { const node = document.createElement(tag); node.className = className; if (content) node.textContent = content; if (parent) parent.appendChild(node); return node; };
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: EASE, fill: 'both' });

  function person(panel, item, big) {
    const name = make('gof-name', panel);
    if (item.first) make('gof-first', name, 'small', item.first);
    make(big ? 'gof-last is-big' : 'gof-last', name, 'span', item.last);
    return name;
  }

  function build(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-officials-stage', root);
    const bg = make('gof-bg', stage);
    const head = make('gof-head', stage);
    make('', head, 'span', 'ARBITRAGEM');
    if (view.title) { make('', head, 'em', '·'); make('', head, 'span', view.title); }
    const title = make('gof-title', stage, 'div', 'ARBITRAGEM');
    const panels = [];
    if (view.main) {
      const main = make('gof-panel gof-main', stage);
      make('gof-role', main, 'div', 'ÁRBITRO');
      person(main, view.main, true);
      if (view.main.country) make('gof-country', main, 'div', view.main.country);
      if (view.main.stats.length) {
        const stats = make('gof-stats', main);
        view.main.stats.forEach(stat => { const box = make('gof-stat', stats); make('', box, 'b', stat.value); make('', box, 'span', stat.label); });
      }
      const strip = make('gof-strip', main);
      strip.style.background = `linear-gradient(90deg,${REFEREE} 50%,#000 50%)`;
      panels.push(main);
    }
    // Equipe: duas colunas, a da direita 40 px mais baixa (degrau); sem árbitro, a equipe começa onde ele estaria.
    const x0 = view.main ? 920 : 120;
    view.crew.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const panel = make('gof-panel gof-crew', stage);
      panel.style.left = `${x0 + col * 444}px`;
      panel.style.top = `${270 + row * 190 + (col ? 40 : 0)}px`;
      make('gof-role', panel, 'div', item.label);
      person(panel, item, false);
      panels.push(panel);
    });
    return { bg, head, title, panels };
  }

  function enter(parts) {
    play(parts.bg, [{ opacity: 0 }, { opacity: 1 }], 300, 0);
    play(parts.title, [{ transform: 'translateX(-100%)', clipPath: 'inset(0 0 0 100%)' }, { transform: 'none', clipPath: 'inset(0 0 0 0)' }], 500, 100);
    parts.panels.forEach((panel, index) => {
      const down = index % 2 === 1;
      play(panel, [{ clipPath: down ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 550, 250 + index * 110);
    });
    play(parts.head, [{ transform: 'translateX(-100%)', clipPath: 'inset(0 0 0 100%)' }, { transform: 'none', clipPath: 'inset(0 0 0 0)' }], 500, 300 + parts.panels.length * 110);
  }

  function start(game, options = {}) {
    stop(false);
    const view = geoOfficialsView(game);
    if (!view.main && !view.crew.length) return;
    gameId = game.id;
    const parts = build(view);
    if (!options.instant) enter(parts);
    if (!options.fixed) hideTimer = setTimeout(() => stop(true), Math.max(4, Number(options.seconds) || 10) * 1000);
  }

  function stop(animated = true) {
    clearTimeout(hideTimer);
    if (!stage) return;
    const leaving = stage;
    stage = null;
    const finish = () => { leaving.remove(); if (doneHandler) doneHandler(); };
    if (!animated) { leaving.remove(); return; }
    play(leaving, [{ opacity: 1 }, { opacity: 0 }], EXIT_MS, 0);
    setTimeout(finish, EXIT_MS + 30);
  }

  // Pedido do painel (visual.officialsShow); active: a cena está no Modelo Geométrico. onDone: o placar volta.
  function update(request = {}, game = null, active = false, onDone = null) {
    doneHandler = onDone;
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    if (!active || !game) { lastRequestId = request.id || lastRequestId; seeded = true; return; }
    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id) start(game, { fixed: true, instant: true });
      return;
    }
    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;
    if (request.action !== 'show') return stop(true);
    start(game, { seconds: request.seconds, fixed: Boolean(request.fixed) });
  }

  window.PlacarGeoOfficials = { update, stop, busy: () => Boolean(stage) };
})();
