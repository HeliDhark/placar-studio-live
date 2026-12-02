(function () {
  'use strict';

  // Próximos jogos do Modelo TV (conceito aprovado): canto superior direito, um ou dois jogos (escudo · faixa da casa ·
  // faixa do visitante · escudo) e embaixo o campeonato e o dia/hora. Times escolhidos do Banco.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const validHex = value => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : '');

  // max: 2 no Modelo TV, 4 no Geométrico (escadinha). Cada jogo pode ter o seu dia e hora (when); vazio usa o geral.
  function nextSnapshot(request, catalog, max = 2) {
    const teams = (catalog && catalog.teams) || [];
    const team = (id, name, fallback) => {
      const found = teams.find(item => item.id === id) || (!id && text(name) ? { name } : null);
      if (!found) return null;
      const abbr = upper(found.abbr) || upper(found.name).slice(0, 3) || fallback;
      return { abbr, name: upper(found.name) || abbr, crest: text(found.crest), color: validHex(found.primary) || '#333333' };
    };
    const games = ((request && request.games) || []).slice(0, max)
      .map(game => {
        const place = upper(game && game.place);
        return { home: team(game && game.homeId, game && game.homeName, 'CAS'), away: team(game && game.awayId, game && game.awayName, 'FOR'), when: upper(game && game.when), ...(place ? { place } : {}) };
      })
      .filter(game => game.home && game.away);
    return { games, title: upper(request && request.title), when: upper(request && request.when) };
  }

  // Dia e hora de um jogo separados: a hora vai grande na caixa branca, o dia embaixo. "21H30", "21:30", "19H".
  function whenParts(value) {
    const full = upper(value);
    const match = full.match(/(^|[^\d])(\d{1,2})\s*(?:[:H]\s*(\d{2})?)(?!\d)/);
    if (!match || Number(match[2]) > 23 || (match[3] && Number(match[3]) > 59)) {
      return /\d/.test(full) ? { time: '', day: full } : { time: full, day: '' };
    }
    const time = `${match[2].padStart(2, '0')}:${match[3] || '00'}`;
    const day = (full.slice(0, match.index + match[1].length) + ' ' + full.slice(match.index + match[0].length))
      .replace(/\s+/g, ' ').replace(/^[\s·\-,|]+|[\s·\-,|]+$/g, '').trim();
    return { time, day };
  }

  window.PlacarTvNextRules = { nextSnapshot, whenParts };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  // Medidas da transmissão da Globo (Palmeiras×Vasco, 01/11): escudos grandes nas pontas, duas faixas curtas na cor
  // de cada time entre eles (com uma fresta no meio), sem sigla; embaixo o campeonato e o dia/hora em verde-limão.
  const RIGHT = 1836;
  const CREST = 104;
  const BAND_GAP = 8;
  const BAND_H = 80;
  const WIDTH = CREST * 2 + 120;
  const LEFT = RIGHT - WIDTH;
  const TOP = 84;
  const ROW = 142;
  const SINGLE_SCALE = 1.35;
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

  // Sem escudo (ou link quebrado): espaço vazio do tamanho do escudo; a sigla já está ao lado.
  function geoCrestInto(parent, team) {
    if (!team.crest) return make('tvn-crest is-fallback', parent);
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
      if (img.parentNode) img.parentNode.replaceChild(fallback, img);
    };
    img.src = team.crest;
    return img;
  }

  // Próximos jogos do Geométrico em escadinha (mockup aprovado em 2026-11-06, opção C): o título no bloco preto no
  // canto; cada jogo uma linha que desce e anda um degrau (40 px) para a esquerda; os times no bloco preto separados
  // pela linha branca (sem X), a faixa de cada time embaixo do seu lado, e na ponta o bloco branco com a hora grande e o
  // dia embaixo. Até 4 jogos; cada um com o seu dia e hora (vazio: o dia e hora geral).
  const GEO_RIGHT = 1866;
  const GEO_TOP = 39;
  const GEO_TITLE_H = 36;
  const GEO_ROW_STEP = 96;
  const GEO_STEP_X = 40;
  const GEO_BAND_W = 330;
  const GEO_TIME_W = 150;
  function buildGeo(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvn-box is-geo', root);
    info = make('tvn-geo-title', box);
    info.textContent = ['PRÓXIMOS JOGOS', snap.title].filter((item, index, list) => item && list.indexOf(item) === index && !(index && /^PR[OÓ]XIMOS JOGOS$/i.test(item))).join(' · ');
    info.style.right = `${1920 - GEO_RIGHT}px`;
    info.style.top = `${GEO_TOP}px`;
    const parts = window.PlacarTvNextRules.whenParts;
    rows = snap.games.map((game, index) => {
      const top = GEO_TOP + GEO_TITLE_H + index * GEO_ROW_STEP;
      const bandLeft = GEO_RIGHT - index * GEO_STEP_X - GEO_BAND_W;
      const time = make('tvn-geo-time', box);
      Object.assign(time.style, { left: `${bandLeft - GEO_TIME_W}px`, top: `${top}px` });
      const when = parts(game.when || snap.when);
      const hour = make('tvn-geo-hour', time);
      hour.textContent = when.time;
      const dayLine = [when.day, game.place].filter(Boolean).join(' · ');
      if (dayLine) make('tvn-geo-day', time).textContent = dayLine;
      else time.classList.add('is-single');
      const band = make('tvn-geo-band', box);
      Object.assign(band.style, { left: `${bandLeft}px`, top: `${top}px` });
      const half = (team, side) => {
        const node = make(`tvn-geo-half is-${side}`, band);
        const crest = geoCrestInto(node, team);
        make('tvn-geo-abbr', node, 'span').textContent = team.abbr;
        return crest;
      };
      const cHome = half(game.home, 'home');
      make('tvn-geo-line', band, 'i');
      const cAway = half(game.away, 'away');
      const foot = (team, side) => {
        const node = make(`tvn-geo-foot is-${side}`, band);
        make('tvn-geo-wline', node, 'i');
        const bar = make('tvn-geo-bar', node, 'b');
        const color = liftColor(team.color);
        bar.style.background = side === 'home' ? `linear-gradient(90deg, ${color} 50%, #000 50%)` : `linear-gradient(90deg, #000 50%, ${color} 50%)`;
      };
      foot(game.home, 'home');
      foot(game.away, 'away');
      return { band, time, hour, crests: [cHome, cAway] };
    });
    entryMs = 700 + rows.length * STAGGER;
  }

  function build(snap, geo = false) {
    if (geo) { buildGeo(snap); return; }
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvn-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    rows = snap.games.map((game, index) => {
      const y = TOP + index * ROW;
      // Cada faixa sai do meio do escudo e vai até a fresta central; preto vira cinza escuro (como o Corinthians na Globo).
      const bandW = (WIDTH - CREST - BAND_GAP) / 2;
      const top = y + (CREST - BAND_H) / 2;
      const homeColor = liftColor(game.home.color);
      const awayColor = liftColor(game.away.color);
      const home = make('tvn-band is-home', box);
      home.style.cssText = `left:${LEFT + CREST / 2}px;top:${top}px;width:${bandW}px;height:${BAND_H}px;background:linear-gradient(90deg, ${homeColor}, ${homeColor}d9)`;
      const away = make('tvn-band is-away', box);
      away.style.cssText = `left:${LEFT + CREST / 2 + bandW + BAND_GAP}px;top:${top}px;width:${bandW}px;height:${BAND_H}px;background:linear-gradient(90deg, ${awayColor}d9, ${awayColor})`;
      const crests = [crestInto(box, game.home, LEFT, y), crestInto(box, game.away, RIGHT - CREST, y)];
      return { home, away, crests };
    });
    info = null;
    const singlePlace = snap.games.length === 1 ? snap.games[0].place : '';
    const tvWhen = [snap.when, singlePlace].filter(Boolean).join(' · ');
    if (snap.title || tvWhen) {
      info = make('tvn-info', box);
      info.style.cssText = `left:${LEFT}px;top:${TOP + (snap.games.length - 1) * ROW + CREST + 28}px;width:${WIDTH}px`;
      // "LIBERTADORES (SEMIFINAL)": a fase vai numa linha própria, mais leve (como na Globo).
      const phase = snap.title.match(/^(.*\S)\s*(\([^()]+\))$/);
      if (snap.title) make('tvn-title', info).textContent = phase ? phase[1] : snap.title;
      if (phase) make('tvn-phase', info).textContent = phase[2];
      if (tvWhen) make('tvn-when', info).textContent = tvWhen;
    }
    // Um jogo só: tudo maior, preso no canto (escudos de ~140 como na Globo).
    if (snap.games.length === 1) {
      box.classList.add('is-single');
      box.style.transformOrigin = `${RIGHT}px ${TOP}px`;
      box.style.transform = `scale(${SINGLE_SCALE})`;
    }
    entryMs = 900 + rows.length * STAGGER;
  }

  // Entrada: escudos surgem (um jogo depois do outro); as faixas saem de trás deles rumo ao meio; o texto por último.
  function applyEntry(ms) {
    if (isGeo) {
      // O título desce; cada degrau: o bloco dos times abre da direita para a esquerda e o bloco branco sai de trás
      // dele; a hora sobe por último.
      const t = span(ms, 0, 350);
      info.style.clipPath = t >= 1 ? '' : `inset(${((1 - t) * 100).toFixed(2)}% 0 0 0)`;
      info.style.transform = t >= 1 ? '' : `translateY(${(-(1 - t) * 20).toFixed(1)}px)`;
      rows.forEach((row, index) => {
        const d = 200 + index * STAGGER;
        const open = span(ms, d, d + 420);
        row.band.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
        const slide = span(ms, d + 250, d + 600);
        row.time.style.clipPath = slide >= 1 ? '' : `inset(0 0 0 ${((1 - slide) * 100).toFixed(2)}%)`;
        row.time.style.transform = slide >= 1 ? '' : `translateX(${((1 - slide) * 60).toFixed(1)}px)`;
        const up = span(ms, d + 400, d + 650);
        row.hour.style.opacity = String(up);
      });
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
    const snap = nextSnapshot(request, catalog, options.geo ? 4 : 2);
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
