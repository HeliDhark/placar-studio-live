(function () {
  'use strict';

  // Próximos jogos do Modelo TV (conceito aprovado): canto superior direito, um ou dois jogos (escudo · faixa da casa ·
  // faixa do visitante · escudo) e embaixo o campeonato e o dia/hora. Times escolhidos do Banco.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const validHex = value => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : '');

  function nextSnapshot(request, catalog) {
    const teams = (catalog && catalog.teams) || [];
    const team = (id, fallback) => {
      const found = teams.find(item => item.id === id);
      if (!found) return null;
      const abbr = upper(found.abbr) || upper(found.name).slice(0, 3) || fallback;
      return { abbr, name: upper(found.name) || abbr, crest: text(found.crest), color: validHex(found.primary) || '#333333' };
    };
    const games = ((request && request.games) || []).slice(0, 2)
      .map(game => ({ home: team(game && game.homeId, 'CAS'), away: team(game && game.awayId, 'FOR') }))
      .filter(game => game.home && game.away);
    return { games, title: upper(request && request.title), when: upper(request && request.when) };
  }

  window.PlacarTvNextRules = { nextSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const RIGHT = 1840;
  const WIDTH = 340;
  const LEFT = RIGHT - WIDTH;
  const TOP = 52;
  const ROW = 104;
  const CREST = 92;
  const STAGGER = 180;
  const EXIT_MS = 300;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1).
  const ease = t => {
    t = clamp01(t);
    if (t === 0 || t === 1) return t;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 30; i += 1) {
      u = (lo + hi) / 2;
      const x = 3 * (1 - u) * (1 - u) * u * 0.42 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  };
  const span = (ms, from, to) => ease((ms - from) / (to - from));

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  function crestInto(parent, team, x, y) {
    const fallback = () => {
      const node = make('tvn-crest is-fallback', null);
      node.textContent = team.abbr;
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      return node;
    };
    if (!team.crest) return parent.appendChild(fallback());
    const img = make('tvn-crest', parent, 'img');
    img.alt = team.name;
    img.referrerPolicy = 'no-referrer';
    img.style.left = `${x}px`;
    img.style.top = `${y}px`;
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`;
        return;
      }
      const node = fallback();
      node.style.opacity = img.style.opacity;
      node.style.transform = img.style.transform;
      if (img.parentNode) img.parentNode.replaceChild(node, img);
      rows.forEach(row => { row.crests = row.crests.map(item => (item === img ? node : item)); });
    };
    img.src = team.crest;
    return img;
  }

  let box = null;
  let rows = [];
  let info = null;
  let isGeo = false;
  let entryMs = 0;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let lastRequestId = 0;
  let seeded = false;

  const liftColor = hex => {
    if (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack) return window.PlacarLinhaRules.liftBlack(hex || '#333333');
    const clean = validHex(hex);
    if (!clean) return '#363636';
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    return Math.max(r, g, b) < 28 ? '#363636' : clean;
  };

  function geoCrestInto(parent, team) {
    if (!team.crest) {
      const fallback = make('tvn-crest is-fallback', parent);
      fallback.textContent = team.abbr;
      return fallback;
    }
    const img = make('tvn-crest', parent, 'img');
    img.alt = team.name;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`;
        return;
      }
      const fallback = make('tvn-crest is-fallback', null);
      fallback.textContent = team.abbr;
      if (img.parentNode) img.parentNode.replaceChild(fallback, img);
    };
    img.src = team.crest;
    return img;
  }

  function buildGeo(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvn-box is-geo', root);
    info = null;
    if (snap.title || snap.when) {
      info = make('tvn-info', box);
      if (snap.title) make('tvn-title', info).textContent = snap.title;
      if (snap.when) make('tvn-when', info).textContent = snap.when;
    }
    const gamesWrap = make('tvn-geo-games', box);
    gamesWrap.style.height = `${snap.games.length * 66 + 2}px`;
    rows = snap.games.map((game, index) => {
      const row = make('tvn-geo-row', gamesWrap);
      row.style.top = `${index * 66}px`;
      const home = make('tvn-band is-home', row);
      const cHome = geoCrestInto(home, game.home);
      const abbrHome = make('tvn-geo-abbr', home, 'span');
      abbrHome.textContent = game.home.abbr;
      const homeFoot = make('tvn-geo-foot', home);
      make('tvn-geo-wline', homeFoot, 'i');
      const homeBar = make('tvn-geo-bar', homeFoot, 'b');
      homeBar.style.background = `linear-gradient(90deg, ${liftColor(game.home.color)} 50%, #000 50%)`;

      const vs = make('tvn-geo-vs', row);
      make('', vs, 'span').textContent = 'X';

      const away = make('tvn-band is-away', row);
      const abbrAway = make('tvn-geo-abbr', away, 'span');
      abbrAway.textContent = game.away.abbr;
      const cAway = geoCrestInto(away, game.away);
      const awayFoot = make('tvn-geo-foot', away);
      make('tvn-geo-wline', awayFoot, 'i');
      const awayBar = make('tvn-geo-bar', awayFoot, 'b');
      awayBar.style.background = `linear-gradient(90deg, #000 50%, ${liftColor(game.away.color)} 50%)`;

      return { home, away, vs, crests: [cHome, cAway] };
    });
    entryMs = 850 + rows.length * STAGGER;
  }

  function build(snap, geo = false) {
    if (geo) { buildGeo(snap); return; }
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvn-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    rows = snap.games.map((game, index) => {
      const y = TOP + index * ROW;
      const home = make('tvn-band is-home', box);
      home.style.cssText = `left:${LEFT + 46}px;top:${y + 14}px;background:linear-gradient(90deg, ${game.home.color}, ${game.home.color}cc)`;
      const away = make('tvn-band is-away', box);
      away.style.cssText = `left:${LEFT + 174}px;top:${y + 14}px;background:linear-gradient(90deg, ${game.away.color}cc, ${game.away.color})`;
      // Sigla na parte da faixa que o escudo não cobre (casa à direita do escudo, visitante à esquerda).
      make('tvn-abbr', home, 'span').textContent = game.home.abbr;
      make('tvn-abbr', away, 'span').textContent = game.away.abbr;
      const crests = [crestInto(box, game.home, LEFT, y), crestInto(box, game.away, RIGHT - CREST, y)];
      return { home, away, crests };
    });
    info = null;
    if (snap.title || snap.when) {
      info = make('tvn-info', box);
      info.style.cssText = `left:${LEFT}px;top:${TOP + snap.games.length * ROW - 4}px;width:${WIDTH}px`;
      if (snap.title) make('tvn-title', info).textContent = snap.title;
      if (snap.when) make('tvn-when', info).textContent = snap.when;
    }
    entryMs = 900 + rows.length * STAGGER;
  }

  // Entrada: escudos surgem (um jogo depois do outro); as faixas saem de trás deles rumo ao meio; o texto por último.
  function applyEntry(ms) {
    if (isGeo) {
      rows.forEach((row, index) => {
        const d = index * STAGGER;
        const pop = span(ms, d, d + 300);
        const open = span(ms, d + 180, d + 600);
        if (row.vs) {
          const side = ((1 - pop) * 50).toFixed(2);
          row.vs.style.clipPath = pop >= 1 ? '' : `inset(0 ${side}% 0 ${side}%)`;
        }
        row.home.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
        row.away.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
      });
      if (info) {
        const start = 450 + rows.length * STAGGER;
        const p = span(ms, start, start + 380);
        info.style.clipPath = p >= 1 ? '' : `inset(${((1 - p) * 100).toFixed(2)}% 0 0 0)`;
        info.style.transform = p >= 1 ? '' : `translateY(${((1 - p) * 24).toFixed(1)}px)`;
      }
      return;
    }
    rows.forEach((row, index) => {
      const d = index * STAGGER;
      const pop = span(ms, d, d + 300);
      const open = span(ms, d + 200, d + 600);
      row.crests.forEach(node => {
        node.style.opacity = pop > 0 ? '1' : '0';
        node.style.transform = pop >= 1 ? '' : `scale(${(0.4 + 0.6 * pop).toFixed(3)})`;
      });
      row.home.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
      row.away.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
    });
    if (info) {
      const start = 500 + rows.length * STAGGER;
      const p = span(ms, start, start + 400);
      info.style.opacity = String(p);
      info.style.transform = p >= 1 ? '' : `translateY(${(-10 * (1 - p)).toFixed(1)}px)`;
    }
  }

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    clearTimeout(exitTimer);
    entryTimer = holdTimer = exitTimer = null;
  }

  function start(request, catalog, options = {}) {
    const snap = nextSnapshot(request, catalog);
    if (!snap.games.length) return false;
    stop(false);
    isGeo = Boolean(options.geo);
    build(snap, isGeo);
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { applyEntry(entryMs); hold(); return true; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      applyEntry(entryMs);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= entryMs) { finish(); return; }
      applyEntry(ms);
      rafId = requestAnimationFrame(tick);
    };
    applyEntry(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, entryMs + 80);
    return true;
  }

  function stop(animated = true) {
    if (!box) return;
    clearHandles();
    const old = box;
    box = null;
    rows = [];
    info = null;
    if (!animated) { old.remove(); return; }
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(() => old.remove(), EXIT_MS);
  }

  // Pedido do painel (visual.nextShow). blocked: uma tela cheia está no ar (ela tem a vez).
  function update(request = {}, catalog = {}, active = false, options = {}) {
    const wantGeo = Boolean(options.geo);
    const modeChanged = Boolean(box && isGeo !== wantGeo);
    if (box && (!active || options.blocked || modeChanged)) stop(false);
    if (!active || !seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (active && !options.blocked && request.action === 'show' && request.fixed && request.id) start(request, catalog, { fixed: true, instant: true, geo: wantGeo });
      return;
    }
    if (!request.id || request.id === lastRequestId) {
      if (modeChanged && active && !options.blocked && request.action === 'show' && request.fixed && request.id) start(request, catalog, { fixed: true, instant: true, geo: wantGeo });
      return;
    }
    lastRequestId = request.id;
    if (request.action !== 'show') { if (box) stop(true); return; }
    if (!options.blocked && start(request, catalog, { seconds: request.seconds, fixed: Boolean(request.fixed), geo: wantGeo }) && options.onEnter) options.onEnter();
  }

  window.PlacarTvNext = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; applyEntry(ms); }
  };
})();
