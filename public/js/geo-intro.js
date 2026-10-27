(function () {
  'use strict';

  // Apresentação dos times do Modelo Geométrico (Full Screen / Tela Cheia):
  // Monólito central geométrico com escudos gigantes (130px), nomes em Anton (50px),
  // losango central 'VS', sem exibição de cidades/estados, com rodapé de dados esportivos.

  // ---- Regras puras ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const text = value => String(value || '').trim();
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');

  function liftBlack(color) {
    if (window.PlacarGeometricoRules && window.PlacarGeometricoRules.liftBlack) {
      return window.PlacarGeometricoRules.liftBlack(color);
    }
    const clean = hex(color);
    return clean === '#000000' ? '#363636' : (clean || '#c3281e');
  }

  function geoIntroSnapshot(game) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const side = key => {
      const val = teams[key] || {};
      const abbr = text(val.abbr) || (key === 'home' ? 'CAS' : 'FOR');
      return {
        name: upper(val.name) || upper(abbr),
        abbr: upper(abbr),
        crest: val.crest || '',
        primary: liftBlack(val.primary || (key === 'home' ? '#c3281e' : '#006437'))
      };
    };
    return {
      competition: upper(match.competition) || 'PARTIDA OFICIAL',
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

  // ---- Renderizador DOM da Apresentação ----
  let stage = null;
  let done = null;
  let timer = null;
  let running = false;
  let lastRequestId = 0;
  let seeded = false;

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function image(src, className, parent) {
    const img = make(className, parent, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`;
      }
    };
    return img;
  }

  function renderCard(snap, container) {
    const card = make('geo-intro-card', container);

    // 1. Cabeçalho
    const head = make('geo-intro-head', card);
    const compText = make('span', head);
    compText.textContent = snap.competition;
    const tag = make('span', head, 'span');
    tag.className = 'geo-intro-head-tag';
    tag.textContent = 'AO VIVO';

    // 2. Corpo do Confronto
    const body = make('geo-intro-body', card);

    function renderTeam(sideSnap, isHome) {
      const teamBox = make(`geo-intro-team ${isHome ? 'home' : 'away'}`, body);
      const crestWrap = make('geo-intro-crest-wrap', teamBox);
      if (sideSnap.crest) {
        image(sideSnap.crest, 'geo-intro-crest-img', crestWrap);
      } else {
        const fallback = make('span', crestWrap);
        fallback.textContent = sideSnap.abbr;
      }

      const name = make('span', teamBox);
      name.className = 'geo-intro-tname';
      name.textContent = sideSnap.name;

      const bar = make('div', teamBox);
      bar.className = 'geo-intro-color-bar';
      bar.style.background = sideSnap.primary;
    }

    // Mandante
    renderTeam(snap.home, true);

    // Losango central VS
    const diamond = make('div', body);
    diamond.className = 'geo-intro-vs-diamond';
    const vsSpan = make('span', diamond);
    vsSpan.textContent = 'VS';

    // Visitante
    renderTeam(snap.away, false);

    // 3. Rodapé integrado
    const footer = make('div', card);
    footer.className = 'geo-intro-footer';

    if (snap.stadium) {
      const item = make('div', footer);
      item.className = 'geo-intro-footer-item';
      item.innerHTML = `ESTÁDIO DO <b>${snap.stadium}</b>`;
    }
    if (snap.round) {
      const item = make('div', footer);
      item.className = 'geo-intro-footer-item';
      item.innerHTML = `RODADA <b>${snap.round}</b>`;
    }
    if (snap.time || snap.date) {
      const item = make('div', footer);
      item.className = 'geo-intro-footer-item';
      const timeStr = snap.time ? `<b>${snap.time}</b>` : '';
      const dateStr = snap.date ? snap.date : '';
      item.innerHTML = `${dateStr} ${timeStr}`.trim();
    }

    return card;
  }

  function start(snap, options = {}, onDone) {
    stop(false);
    running = true;
    done = onDone || null;

    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-intro-stage', root);

    const card = renderCard(snap, stage);

    // Animação de entrada (suave e geométrica)
    if (!options.instant) {
      card.animate([
        { opacity: 0, transform: 'scale(0.94) translateY(20px)' },
        { opacity: 1, transform: 'scale(1) translateY(0)' }
      ], {
        duration: 450,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'forwards'
      });
    }

    if (!options.fixed) {
      const seconds = Number(options.seconds) || 8;
      timer = setTimeout(() => stop(true), Math.max(1000, seconds * 1000));
    }
  }

  function stop(animated = true) {
    clearTimeout(timer);
    timer = null;
    const oldStage = stage;
    stage = null;
    running = false;

    if (!oldStage) {
      if (done) { const fn = done; done = null; fn(); }
      return;
    }

    if (!animated) {
      if (oldStage.parentNode) oldStage.parentNode.removeChild(oldStage);
      if (done) { const fn = done; done = null; fn(); }
      return;
    }

    const anim = oldStage.animate([
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'scale(0.96)' }
    ], {
      duration: 350,
      easing: 'ease-in',
      fill: 'forwards'
    });
    anim.onfinish = () => {
      if (oldStage.parentNode) oldStage.parentNode.removeChild(oldStage);
      if (done) { const fn = done; done = null; fn(); }
    };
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
    update
  };
})();
