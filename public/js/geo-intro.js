(function () {
  'use strict';

  // Apresentação do Modelo Geométrico "em degrau": dois painéis pretos com o escudo (casa mais acima, visitante
  // mais abaixo), cortina na cor do time que cobre e revela, nomes na diagonal e caixas brancas de informação.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const hex = value => {
    const clean = text(value).replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(clean)) return `#${clean.split('').map(ch => ch + ch).join('').toLowerCase()}`;
    return /^[0-9a-f]{6}$/i.test(clean) ? `#${clean.toLowerCase()}` : '';
  };

  function liftBlack(color) {
    if (window.PlacarGeometricoRules && window.PlacarGeometricoRules.liftBlack) {
      return window.PlacarGeometricoRules.liftBlack(color);
    }
    const clean = hex(color);
    if (!clean) return '#111111';
    return clean === '#000000' ? '#111111' : clean;
  }

  function geoIntroSnapshot(game) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const side = key => {
      const val = teams[key] || {};
      const isHome = key === 'home';
      const abbr = upper(val.abbr) || (isHome ? 'CAS' : 'FOR');
      return {
        name: upper(val.name) || abbr,
        abbr,
        crest: text(val.crest),
        city: upper(val.city),
        primary: liftBlack(val.primary || (isHome ? '#c3281e' : '#006437'))
      };
    };
    const competition = upper(match.competition);
    const round = upper(match.round);
    const date = upper(match.date);
    const time = text(match.time);
    const stadium = upper(match.stadium);
    return {
      competition,
      round,
      date,
      time,
      stadium,
      // Linhas das caixas brancas: só o que existe, sem separador sobrando.
      head: [competition, round].filter(Boolean),
      info: [date, time, stadium].filter(Boolean),
      home: side('home'),
      away: side('away')
    };
  }

  window.PlacarGeoIntroRules = { geoIntroSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ENTRY_DURATION_MS = 3400;
  const EXIT_DURATION_MS = 380;
  const NAME_MAX = 64;
  const NAME_MIN = 36;
  const NAME_ROOM = 486 - 48;

  let stage = null;
  let sceneRefs = null;
  let done = null;
  let timer = null;
  let entryTimer = null;
  let exitTimer = null;
  let rafId = 0;
  let running = false;
  let lastRequestId = 0;
  let seeded = false;
  let currentProgress = 0;

  const clamp01 = v => Math.max(0, Math.min(1, v));
  const ease = t => {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  // Trecho [from, to] da entrada (em ms) virado em 0..1 com suavização.
  const span = (ms, from, to) => ease((ms - from) / (to - from));

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function crestInto(sideSnap, panel) {
    const fallback = () => {
      const fb = make('geo-intro-fallback', null, 'span');
      fb.textContent = sideSnap.abbr.slice(0, 4);
      return fb;
    };
    if (!sideSnap.crest) return panel.appendChild(fallback());
    const img = make('geo-intro-crest', panel, 'img');
    img.alt = sideSnap.name;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(sideSnap.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(sideSnap.crest)}`;
        return;
      }
      if (img.parentNode) img.parentNode.replaceChild(fallback(), img);
    };
    img.src = sideSnap.crest;
    return img;
  }

  // O nome encolhe até caber nos 486 px do painel (24 px de folga de cada lado).
  // Se nem no mínimo couber, o nome se comprime na largura em vez de ser cortado.
  function fitName(node) {
    const label = node.firstChild;
    let size = NAME_MAX;
    label.style.transform = '';
    node.style.fontSize = `${size}px`;
    while (size > NAME_MIN && label.scrollWidth > NAME_ROOM) {
      size -= 2;
      node.style.fontSize = `${size}px`;
    }
    if (label.scrollWidth > NAME_ROOM) label.style.transform = `scaleX(${(NAME_ROOM / label.scrollWidth).toFixed(4)})`;
  }

  function infoBox(parent, className, parts) {
    if (!parts.length) return null;
    const box = make(`geo-intro-info ${className}`, parent);
    parts.forEach((part, index) => {
      if (index) make('geo-intro-dot', box, 'em').textContent = '·';
      make('', box, 'span').textContent = part;
    });
    return box;
  }

  function buildScene(snap, container) {
    const refs = { container };
    ['home', 'away'].forEach(key => {
      const team = snap[key];
      const panel = make(`geo-intro-panel is-${key}`, container);
      crestInto(team, panel);
      const curtain = make('geo-intro-curtain', panel);
      curtain.style.background = team.primary;
      const base = make(`geo-intro-base is-${key}`, container);
      make('geo-intro-base-line', base);
      const stripe = make('geo-intro-base-stripe', base);
      stripe.style.background = key === 'home'
        ? `linear-gradient(90deg, ${team.primary} 50%, #000 50%)`
        : `linear-gradient(90deg, #000 50%, ${team.primary} 50%)`;
      const name = make(`geo-intro-name is-${key}`, container);
      make('', name, 'span').textContent = team.name;
      fitName(name);
      const city = team.city ? make(`geo-intro-city is-${key}`, container) : null;
      if (city) city.textContent = team.city;
      refs[key] = { panel, curtain, extras: [base, name, city].filter(Boolean), names: [name] };
    });
    refs.seam = make('geo-intro-seam', container);
    refs.vs = make('geo-intro-vs', container);
    refs.vs.textContent = 'X';
    refs.boxes = [infoBox(container, 'is-head', snap.head), infoBox(container, 'is-foot', snap.info)].filter(Boolean);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (sceneRefs === refs) [refs.home, refs.away].forEach(side => side.names.forEach(fitName)); });
    return refs;
  }

  // Estado de cada peça num instante da entrada (0..1). O fim fica no estilo, não preso numa animação.
  function applyProgress(progress) {
    currentProgress = clamp01(progress);
    if (!sceneRefs) return;
    const ms = currentProgress * ENTRY_DURATION_MS;
    const { home, away, seam, vs, boxes } = sceneRefs;
    // Painel cresce (casa a partir de cima, visitante a partir de baixo); cortina cobre e volta.
    const panelStep = (side, grow, cover, back, fromTop) => {
      const shown = span(ms, grow, grow + 500);
      const hidden = ((1 - shown) * 100).toFixed(2);
      side.panel.style.clipPath = fromTop ? `inset(0 0 ${hidden}% 0)` : `inset(${hidden}% 0 0 0)`;
      side.panel.style.opacity = shown > 0 ? '1' : '0';
      const covered = ms < back ? span(ms, cover, cover + 400) : 1 - span(ms, back, back + 400);
      side.curtain.style.height = `${(covered * 100).toFixed(2)}%`;
    };
    panelStep(home, 0, 500, 900, true);
    panelStep(away, 1000, 1500, 1900, false);
    const extras = span(ms, 2300, 2900);
    seam.style.opacity = String(extras);
    vs.style.opacity = String(extras);
    vs.style.transform = `scale(${(0.6 + 0.4 * extras).toFixed(3)})`;
    // Peças dos nomes saem de trás do painel: as da casa descem, as do visitante sobem.
    home.extras.forEach(node => { node.style.opacity = String(extras); node.style.transform = extras >= 1 ? 'none' : `translateY(${(-24 * (1 - extras)).toFixed(1)}px)`; });
    away.extras.forEach(node => { node.style.opacity = String(extras); node.style.transform = extras >= 1 ? 'none' : `translateY(${(24 * (1 - extras)).toFixed(1)}px)`; });
    const info = span(ms, 2900, 3400);
    boxes.forEach(node => { node.style.opacity = String(info); node.style.transform = info >= 1 ? 'none' : `translateY(${(16 * (1 - info)).toFixed(1)}px)`; });
  }

  function clearHandles() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    clearTimeout(entryTimer);
    clearTimeout(timer);
    clearTimeout(exitTimer);
    entryTimer = null;
    timer = null;
    exitTimer = null;
  }

  function start(snap, options = {}, onDone) {
    stop(false);
    running = true;
    done = onDone || null;

    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-intro-stage', root);
    sceneRefs = buildScene(snap, stage);

    if (options.instant) {
      applyProgress(1);
    } else {
      applyProgress(0);
      const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const tick = now => {
        if (!running || !sceneRefs) return;
        const ts = now || ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
        const p = Math.min(1, (ts - t0) / ENTRY_DURATION_MS);
        applyProgress(p);
        if (p < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          rafId = 0;
        }
      };
      rafId = requestAnimationFrame(tick);
      // Fallback para abas ocultas no OBS onde requestAnimationFrame é pausado pelo Chromium
      entryTimer = setTimeout(() => {
        if (!running || !sceneRefs) return;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        applyProgress(1);
      }, ENTRY_DURATION_MS + 80);
    }

    if (!options.fixed) {
      const sec = Math.max(4, Number(options.seconds) || 8);
      timer = setTimeout(() => stop(true), sec * 1000);
    }
  }

  function stop(animated = true) {
    clearHandles();
    const oldStage = stage;
    stage = null;
    sceneRefs = null;
    running = false;
    currentProgress = 0;

    const finish = () => {
      if (oldStage && oldStage.parentNode) oldStage.parentNode.removeChild(oldStage);
      if (done) {
        const fn = done;
        done = null;
        fn();
      }
    };

    if (!oldStage || !animated || typeof oldStage.animate !== 'function') {
      finish();
      return;
    }

    let finished = false;
    const safeFinish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(exitTimer);
      exitTimer = null;
      finish();
    };

    const anim = oldStage.animate([
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'scale(0.97)' }
    ], {
      duration: EXIT_DURATION_MS,
      easing: 'ease-in',
      fill: 'forwards'
    });
    anim.onfinish = safeFinish;
    exitTimer = setTimeout(safeFinish, EXIT_DURATION_MS + 60);
  }

  function update(request = {}, game = null, isGeometric = false, onDone = null) {
    if (!isGeometric || !game) {
      if (running) stop(false);
      lastRequestId = request.id || lastRequestId;
      return;
    }

    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id) {
        start(geoIntroSnapshot(game), { seconds: request.seconds, fixed: true, instant: true }, onDone);
      }
      return;
    }

    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;

    if (request.action !== 'show') {
      if (running) stop(true);
      return;
    }

    start(geoIntroSnapshot(game), { seconds: request.seconds, fixed: Boolean(request.fixed), instant: false }, onDone);
  }

  window.PlacarGeoIntro = {
    start,
    stop,
    busy: () => running,
    setProgress: p => applyProgress(p),
    debug: () => ({ running, progress: currentProgress }),
    update
  };
})();
