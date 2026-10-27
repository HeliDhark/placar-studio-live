(function () {
  'use strict';

  // ---- Regras Puras da Apresentação (Modelo Geométrico — Sequência 01 a 04) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const hex = value => {
    const clean = text(value).replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(clean)) return `#${clean.split('').map(ch => ch + ch).join('').toLowerCase()}`;
    return /^[0-9a-f]{6}$/i.test(clean) ? `#${clean.toLowerCase()}` : '';
  };

  function rgbOf(color) {
    const h = hex(color) || '#111111';
    return [
      parseInt(h.slice(1, 3), 16),
      parseInt(h.slice(3, 5), 16),
      parseInt(h.slice(5, 7), 16)
    ];
  }

  function colorDistance(a, b) {
    const [r1, g1, b1] = rgbOf(a);
    const [r2, g2, b2] = rgbOf(b);
    return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
  }

  function liftBlack(color) {
    if (window.PlacarGeometricoRules && window.PlacarGeometricoRules.liftBlack) {
      return window.PlacarGeometricoRules.liftBlack(color);
    }
    const clean = hex(color);
    if (!clean) return '#111111';
    return clean === '#000000' ? '#111111' : clean;
  }

  function distinctSecondary(primary, rawSecondary, isHome) {
    const p = liftBlack(primary);
    const s = hex(rawSecondary) ? liftBlack(rawSecondary) : '';
    if (s && colorDistance(p, s) >= 45) return s;
    const [r, g, b] = rgbOf(p);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum > 65) return '#111111';
    return isHome ? '#d31411' : '#ffffff';
  }

  function geoIntroSnapshot(game) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const side = key => {
      const val = teams[key] || {};
      const isHome = key === 'home';
      const abbr = text(val.abbr) || (isHome ? 'CAS' : 'FOR');
      const primary = liftBlack(val.primary || (isHome ? '#c3281e' : '#006437'));
      const secondary = distinctSecondary(primary, val.secondary, isHome);
      return {
        name: upper(val.name) || upper(abbr),
        abbr: upper(abbr),
        crest: text(val.crest),
        primary,
        secondary
      };
    };
    return {
      competition: upper(match.competition) || 'PARTIDA OFICIAL',
      competitionLogo: text(match.competitionLogo),
      round: upper(match.round) || '',
      stadium: upper(match.stadium) || '',
      date: upper(match.date) || 'HOJE',
      time: text(match.time) || '',
      home: side('home'),
      away: side('away')
    };
  }

  window.PlacarGeoIntroRules = { geoIntroSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Renderizador DOM e Motor de Animação da Apresentação ----
  const STRIPE_COUNT = 15;
  const ENTRY_DURATION_MS = 2600;
  const EXIT_DURATION_MS = 380;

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
  const easeOutCubic = t => 1 - Math.pow(1 - clamp01(t), 3);
  const easeInOutCubic = t => {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const lerp = (a, b, t) => a + (b - a) * t;

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function createCrestElement(sideSnap, parent) {
    if (!sideSnap.crest) {
      const fb = make('geo-intro-fallback-crest', parent, 'span');
      fb.textContent = sideSnap.abbr.slice(0, 3);
      return fb;
    }
    const img = make('geo-intro-crest-img', parent, 'img');
    img.src = sideSnap.crest;
    img.alt = sideSnap.name;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(sideSnap.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(sideSnap.crest)}`;
        return;
      }
      if (img.parentNode) {
        const fb = make('geo-intro-fallback-crest', null, 'span');
        fb.textContent = sideSnap.abbr.slice(0, 3);
        img.parentNode.replaceChild(fb, img);
      }
    };
    return img;
  }

  function buildScene(snap, container) {
    // 1. Topo: Plaqueta Trapezoidal Invertida da Competição
    const compWrap = make('geo-intro-comp-wrap', container);
    const compBar = make('geo-intro-comp-bar', compWrap);
    compBar.textContent = snap.competition;
    if (snap.competition.length > 26) {
      const scale = Math.max(28, Math.round(46 * (26 / snap.competition.length)));
      compBar.style.fontSize = `${scale}px`;
    }

    // 2. Centro: Linha do Confronto
    const row = make('geo-intro-matchup', container);

    function buildTeamWing(sideSnap, isHome) {
      const card = make(`geo-intro-team-card ${isHome ? 'home' : 'away'}`, row);

      // Camada 1: Listras do Time
      const pillar = make('geo-intro-pillar', card);
      const pillarInner = make('geo-intro-pillar-inner', pillar);
      const stripes = [];
      for (let i = 0; i < STRIPE_COUNT; i++) {
        const stripe = make('geo-intro-pillar-stripe', pillarInner);
        stripe.style.background = (i % 2 === 0) ? sideSnap.primary : sideSnap.secondary;
        stripes.push(stripe);
      }

      // Camada 2: Base Preta (nasce reta na Fase 02 e se ajusta em trapézio na Fase 03.5/04)
      const slab = make('geo-intro-slab', card);
      const crestWrap = make('geo-intro-crest-wrap', slab);
      const crestMover = make('geo-intro-crest-mover', crestWrap);
      createCrestElement(sideSnap, crestMover);

      const nameMask = make('geo-intro-name-mask', slab);
      const nameEl = make('geo-intro-tname', nameMask);
      nameEl.textContent = sideSnap.name;
      if (sideSnap.name.length > 14) {
        const fontPx = Math.max(30, Math.round(54 * (14 / sideSnap.name.length)));
        nameEl.style.fontSize = `${fontPx}px`;
      }

      return { card, pillar, pillarInner, stripes, slab, crestMover, nameEl };
    }

    const homeWing = buildTeamWing(snap.home, true);

    // Losango Central ('X' ou Logo da Competição)
    const vsWrap = make('geo-intro-vs-wrap', row);
    const diamond = make('geo-intro-vs-diamond', vsWrap);
    const inner = make('geo-intro-vs-inner', diamond);

    if (snap.competitionLogo) {
      const logoImg = make('geo-intro-comp-logo', inner, 'img');
      logoImg.src = snap.competitionLogo;
      logoImg.alt = snap.competition;
      logoImg.referrerPolicy = 'no-referrer';
      logoImg.onerror = () => {
        if (/^https?:\/\//i.test(snap.competitionLogo) && !logoImg.dataset.proxy) {
          logoImg.dataset.proxy = '1';
          logoImg.src = `/api/image-proxy?url=${encodeURIComponent(snap.competitionLogo)}`;
          return;
        }
        if (logoImg.parentNode) {
          const xSpan = make('', null, 'span');
          xSpan.textContent = 'X';
          logoImg.parentNode.replaceChild(xSpan, logoImg);
        }
      };
    } else {
      const xSpan = make('', inner, 'span');
      xSpan.textContent = 'X';
    }

    const awayWing = buildTeamWing(snap.away, false);

    // 3. Rodapé Centralizado: Estádio com Ícone Arquitetônico e Linhas Horizontais
    const footerWrap = make('geo-intro-footer-wrap', container);
    const footer = make('geo-intro-footer', footerWrap);
    const lineLeft = make('geo-intro-footer-line left', footer);
    const center = make('geo-intro-stadium-center', footer);

    const svgIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgIcon.setAttribute('class', 'geo-intro-stadium-icon');
    svgIcon.setAttribute('viewBox', '0 0 120 46');
    svgIcon.setAttribute('fill', 'none');
    svgIcon.innerHTML =
      '<ellipse cx="60" cy="14" rx="52" ry="10" stroke="#ffffff" stroke-width="2.2"/>' +
      '<ellipse cx="60" cy="15" rx="37" ry="5.5" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="20" y1="7.5" x2="29" y2="11" stroke="#ffffff" stroke-width="1.4"/>' +
      '<line x1="38" y1="4.8" x2="43" y2="9.8" stroke="#ffffff" stroke-width="1.4"/>' +
      '<line x1="60" y1="4" x2="60" y2="9.5" stroke="#ffffff" stroke-width="1.4"/>' +
      '<line x1="82" y1="4.8" x2="77" y2="9.8" stroke="#ffffff" stroke-width="1.4"/>' +
      '<line x1="100" y1="7.5" x2="91" y2="11" stroke="#ffffff" stroke-width="1.4"/>' +
      '<path d="M8 14 L12 36 Q60 43 108 36 L112 14" stroke="#ffffff" stroke-width="2.2" fill="none"/>' +
      '<path d="M10 25 Q60 32 110 25" stroke="#ffffff" stroke-width="1.5" fill="none"/>' +
      '<line x1="22" y1="20" x2="23" y2="37.5" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="36" y1="22.5" x2="36.5" y2="39" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="51" y1="24" x2="51" y2="40" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="69" y1="24" x2="69" y2="40" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="84" y1="22.5" x2="83.5" y2="39" stroke="#ffffff" stroke-width="1.6"/>' +
      '<line x1="98" y1="20" x2="97" y2="37.5" stroke="#ffffff" stroke-width="1.6"/>';
    center.appendChild(svgIcon);

    const stadiumBox = make('geo-intro-stadium-name', center);
    stadiumBox.textContent = snap.stadium || 'ESTÁDIO OFICIAL';

    const lineRight = make('geo-intro-footer-line right', footer);

    return {
      compBar,
      homeWing,
      awayWing,
      diamond,
      lineLeft,
      lineRight,
      stadiumCenter: center
    };
  }

  function applyProgress(progress) {
    if (!sceneRefs) return;
    const p = clamp01(progress);
    currentProgress = p;
    const { compBar, homeWing, awayWing, diamond, lineLeft, lineRight, stadiumCenter } = sceneRefs;

    // 01 | CORES ENTRAM (0.00 -> 0.24):
    // Mandante: listras entram da esquerda em cascata de cima para baixo
    // Visitante: listras entram da direita em cascata de baixo para cima
    homeWing.stripes.forEach((el, idx) => {
      const delay = (idx / STRIPE_COUNT) * 0.10;
      const localT = easeOutCubic((p - delay) / 0.14);
      el.style.transform = `translateX(${lerp(-110, 0, localT).toFixed(1)}%)`;
      el.style.opacity = localT > 0.01 ? '1' : '0';
    });

    awayWing.stripes.forEach((el, idx) => {
      const revIdx = STRIPE_COUNT - 1 - idx;
      const delay = (revIdx / STRIPE_COUNT) * 0.10;
      const localT = easeOutCubic((p - delay) / 0.14);
      el.style.transform = `translateX(${lerp(110, 0, localT).toFixed(1)}%)`;
      el.style.opacity = localT > 0.01 ? '1' : '0';
    });

    // Transição de recorte das listras:
    // Fase 01 (chevron/seta) -> Fase 02/03 (retangular) -> Fase 03.5/04 (trapézio inclinado)
    const toRectT = easeInOutCubic((p - 0.22) / 0.12);
    const toTrapT = easeInOutCubic((p - 0.62) / 0.16);

    const hTopY = lerp(10, 0, toRectT);
    const hBotY = lerp(90, 100, toRectT);
    const hTopR = lerp(lerp(74, 84, toRectT), 78, toTrapT);
    const hMidR = lerp(lerp(96, 84, toRectT), 83, toTrapT);
    const hBotR = lerp(lerp(74, 84, toRectT), 88, toTrapT);
    homeWing.pillar.style.clipPath = `polygon(0% ${hTopY.toFixed(1)}%, ${hTopR.toFixed(1)}% ${hTopY.toFixed(1)}%, ${hMidR.toFixed(1)}% 50%, ${hBotR.toFixed(1)}% ${hBotY.toFixed(1)}%, 0% ${hBotY.toFixed(1)}%)`;

    const aTopY = lerp(10, 0, toRectT);
    const aBotY = lerp(90, 100, toRectT);
    const aTopL = lerp(lerp(26, 16, toRectT), 22, toTrapT);
    const aMidL = lerp(lerp(4, 16, toRectT), 17, toTrapT);
    const aBotL = lerp(lerp(26, 16, toRectT), 12, toTrapT);
    awayWing.pillar.style.clipPath = `polygon(${aTopL.toFixed(1)}% ${aTopY.toFixed(1)}%, 100% ${aTopY.toFixed(1)}%, 100% ${aBotY.toFixed(1)}%, ${aBotL.toFixed(1)}% ${aBotY.toFixed(1)}%, ${aMidL.toFixed(1)}% 50%)`;

    const homeSkewY = lerp(0, -8, toTrapT);
    homeWing.pillarInner.style.transform = `skewY(${homeSkewY.toFixed(2)}deg)`;

    // 02 | BASE PRETA (0.24 -> 0.40) + AJUSTE TRAPEZOIDAL DA BARRA (0.62 -> 0.78)
    const slabInT = easeOutCubic((p - 0.24) / 0.16);
    homeWing.slab.style.opacity = slabInT > 0.01 ? '1' : '0';
    awayWing.slab.style.opacity = slabInT > 0.01 ? '1' : '0';

    const hSlabTL = lerp(14, 11, toTrapT);
    const hSlabBL = lerp(14, 18, toTrapT);
    const hSlabTR = lerp(14, 84, slabInT);
    const hSlabBR = lerp(14, lerp(84, 96, toTrapT), slabInT);
    homeWing.slab.style.clipPath = `polygon(${hSlabTL.toFixed(1)}% 0%, ${hSlabTR.toFixed(1)}% 0%, ${hSlabBR.toFixed(1)}% 100%, ${hSlabBL.toFixed(1)}% 100%)`;

    const aSlabTR = lerp(86, 89, toTrapT);
    const aSlabBR = lerp(86, 82, toTrapT);
    const aSlabTL = lerp(86, 16, slabInT);
    const aSlabBL = lerp(86, lerp(16, 4, toTrapT), slabInT);
    awayWing.slab.style.clipPath = `polygon(${aSlabTL.toFixed(1)}% 0%, ${aSlabTR.toFixed(1)}% 0%, ${aSlabBR.toFixed(1)}% 100%, ${aSlabBL.toFixed(1)}% 100%)`;

    // 03 | ESCUDOS SOBEM DE BAIXO PARA CIMA + LOSANGO 'X' GIRA DO FUNDO (0.42 -> 0.62)
    const crestT = easeOutCubic((p - 0.42) / 0.18);
    const crestAdjustY = lerp(8, -2, toTrapT);
    homeWing.crestMover.style.opacity = String(crestT);
    homeWing.crestMover.style.transform = `translateY(${lerp(115, crestAdjustY, crestT).toFixed(1)}%)`;

    awayWing.crestMover.style.opacity = String(crestT);
    awayWing.crestMover.style.transform = `translateY(${lerp(115, crestAdjustY, crestT).toFixed(1)}%)`;

    const diamondT = easeOutCubic((p - 0.44) / 0.18);
    diamond.style.opacity = String(diamondT);
    diamond.style.transform = `scale(${lerp(0.1, 1.0, diamondT).toFixed(3)}) rotate(${lerp(-15, 45, diamondT).toFixed(1)}deg)`;

    // 04 | INFORMAÇÕES: Competição, Nomes dos Clubes e Estádio (0.72 -> 0.94)
    const infoT = easeOutCubic((p - 0.72) / 0.18);

    homeWing.nameEl.style.opacity = String(infoT);
    homeWing.nameEl.style.transform = `translateY(${lerp(100, 0, infoT).toFixed(1)}%)`;

    awayWing.nameEl.style.opacity = String(infoT);
    awayWing.nameEl.style.transform = `translateY(${lerp(100, 0, infoT).toFixed(1)}%)`;

    compBar.style.opacity = String(infoT);
    compBar.style.transform = `translateY(${lerp(-35, 0, infoT).toFixed(1)}px)`;

    stadiumCenter.style.opacity = String(infoT);
    stadiumCenter.style.transform = `translateY(${lerp(25, 0, infoT).toFixed(1)}px)`;

    lineLeft.style.opacity = String(infoT);
    lineLeft.style.transform = `scaleX(${infoT.toFixed(3)})`;
    lineRight.style.opacity = String(infoT);
    lineRight.style.transform = `scaleX(${infoT.toFixed(3)})`;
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
