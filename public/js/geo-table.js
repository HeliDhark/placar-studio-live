(function () {
  'use strict';

  // Tabela de Classificação do Modelo Geométrico:
  // Completa (Full Screen) com CSS Grid cravado em pixels e pilar de cor de 7px na esquerda;
  // Mini (320px lateral) com contorno branco e pilares verticais.

  // ---- Regras puras ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const text = value => String(value || '').trim();
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  const signed = value => {
    const num = Math.round(Number(value) || 0);
    return num > 0 ? `+${num}` : String(num);
  };

  function liftBlack(color) {
    if (window.PlacarGeometricoRules && window.PlacarGeometricoRules.liftBlack) {
      return window.PlacarGeometricoRules.liftBlack(color);
    }
    const clean = hex(color);
    return clean === '#000000' ? '#363636' : (clean || '#c3281e');
  }

  function resolveZoneType(pos, zones = []) {
    for (const z of zones) {
      const from = Number(z.from) || 1;
      const to = Number(z.to) || 99;
      if (pos >= from && pos <= to) {
        const name = upper(z.name);
        if (name.includes('LIBERTADORES') || name.includes('G4') || name.includes('OITAVAS')) return 'g4';
        if (name.includes('REBAIXAMENTO') || name.includes('Z4') || name.includes('ELIMINADOS')) return 'z4';
        return 'zone';
      }
    }
    return '';
  }

  function geoTableSnapshot(snapshot, game) {
    if (!snapshot || !Array.isArray(snapshot.pages)) return null;
    const teams = (game && game.teams) || {};
    const playing = new Set([
      teams.home && (teams.home.catalogTeamId || teams.home.id),
      teams.away && (teams.away.catalogTeamId || teams.away.id)
    ].filter(Boolean));

    const zones = Array.isArray(snapshot.zones) ? snapshot.zones : [];

    const mapRow = item => {
      const pos = Number(item.position) || 1;
      return {
        position: pos,
        zoneType: resolveZoneType(pos, zones),
        abbr: upper(item.abbr || item.name || 'TIM'),
        name: upper(item.name || item.abbr || 'TIME'),
        crest: item.crest || '',
        primary: liftBlack(item.primary),
        p: Number(item.p) || 0,
        j: Number(item.j) || 0,
        w: Number(item.w) || 0,
        d: Number(item.d) || 0,
        l: Number(item.l) || 0,
        sg: signed(item.sg),
        live: playing.has(item.teamId)
      };
    };

    return {
      kind: snapshot.kind === 'full' ? 'full' : 'mini',
      group: snapshot.group ? upper(snapshot.group) : '',
      competition: snapshot.competition ? upper(snapshot.competition) : 'CLASSIFICAÇÃO GERAL',
      pages: snapshot.pages.map(list => list.map(mapRow)),
      zones: zones.map(z => ({ name: upper(z.name), color: hex(z.color) || '#fff' }))
    };
  }

  window.PlacarGeoTableRules = { geoTableSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Renderizador DOM ----
  let stage = null;
  let done = null;
  let timer = null;
  let pageTimer = null;
  let running = false;
  let lastRequestId = 0;
  let seeded = false;
  let currentPageIndex = 0;
  let currentKind = null;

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

  function renderFullTable(snap, pageIndex, container) {
    container.innerHTML = '';
    const tableWrap = make('geo-table-full-wrap', container);

    // Topo: Competição e Grupo
    const head = make('geo-table-head-comp', tableWrap);
    const title = make('span', head);
    title.textContent = snap.competition;
    if (snap.group) {
      const grp = make('span', head);
      grp.className = 'geo-table-badge';
      grp.textContent = snap.group;
    }

    // Colunas do Cabeçalho
    const colsHead = make('geo-table-cols-head', tableWrap);
    colsHead.innerHTML = `
      <div class="col-h">#</div>
      <div class="col-h team">CLUBE</div>
      <div class="col-h">J</div>
      <div class="col-h">V</div>
      <div class="col-h">E</div>
      <div class="col-h">D</div>
      <div class="col-h">SG</div>
      <div class="col-h pts">PTS</div>
    `;

    const rows = (snap.pages && snap.pages[pageIndex]) || [];
    rows.forEach(r => {
      const rowEl = make(`geo-table-row ${r.live ? 'match-active' : ''}`, tableWrap);

      // Pilar vertical C de cor
      const pillar = make('div', rowEl);
      pillar.className = 'geo-table-pillar';
      pillar.style.background = r.primary;

      // Posição
      const posEl = make(`geo-table-pos ${r.zoneType || ''}`, rowEl);
      posEl.textContent = r.position;

      // Clube (Escudo + Nome)
      const teamEl = make('geo-table-team', rowEl);
      const crestWrap = make('geo-table-crest', teamEl);
      if (r.crest) {
        image(r.crest, 'geo-table-crest-img', crestWrap);
      } else {
        crestWrap.textContent = r.abbr.slice(0, 3);
      }
      const nameEl = make('span', teamEl);
      nameEl.className = 'geo-table-name';
      nameEl.textContent = r.name;

      // Estatísticas
      const makeStat = val => {
        const s = make('div', rowEl);
        s.className = 'geo-table-stat';
        s.textContent = val;
      };
      makeStat(r.j);
      makeStat(r.w);
      makeStat(r.d);
      makeStat(r.l);
      makeStat(r.sg);

      // Pontos
      const ptsEl = make('div', rowEl);
      ptsEl.className = 'geo-table-pts';
      ptsEl.textContent = r.p;
    });

    // Legenda no rodapé
    if (snap.zones && snap.zones.length) {
      const foot = make('geo-table-legend', tableWrap);
      const items = make('div', foot);
      items.className = 'geo-legend-items';
      snap.zones.slice(0, 3).forEach(z => {
        const item = make('div', items);
        item.className = 'geo-legend-item';
        const box = make('div', item);
        box.className = 'geo-legend-box';
        box.style.background = z.color;
        const txt = make('span', item);
        txt.textContent = z.name;
      });
      if (snap.pages.length > 1) {
        const pageInd = make('div', foot);
        pageInd.textContent = `PÁGINA ${pageIndex + 1} DE ${snap.pages.length}`;
      }
    }
  }

  function renderMiniTable(snap, pageIndex, container) {
    container.innerHTML = '';
    const mini = make('geo-mini-table', container);

    const top = make('div', mini);
    top.className = 'geo-mini-top';
    const topTitle = make('span', top);
    topTitle.textContent = snap.competition;
    if (snap.group) {
      const topGrp = make('span', top);
      topGrp.className = 'geo-mini-tag';
      topGrp.textContent = snap.group;
    }

    const rows = (snap.pages && snap.pages[pageIndex]) || [];
    rows.slice(0, 6).forEach(r => {
      const rowEl = make(`geo-mini-row ${r.live ? 'active' : ''}`, mini);

      const pillar = make('div', rowEl);
      pillar.className = 'geo-mini-pillar';
      pillar.style.background = r.primary;

      const posEl = make(`geo-mini-pos ${r.zoneType || ''}`, rowEl);
      posEl.textContent = r.position;

      const teamEl = make('geo-mini-team', rowEl);
      const crestWrap = make('geo-mini-crest', teamEl);
      if (r.crest) image(r.crest, 'geo-mini-crest-img', crestWrap);
      else crestWrap.textContent = r.abbr.slice(0, 3);

      const nameEl = make('span', teamEl);
      nameEl.className = 'geo-mini-name';
      nameEl.textContent = r.name;

      const ptsEl = make('div', rowEl);
      ptsEl.className = 'geo-mini-pts';
      ptsEl.textContent = r.p;
    });
  }

  function start(snap, options = {}, onDone) {
    stop(false);
    running = true;
    currentKind = snap.kind || 'full';
    // Tabela cheia tira a escalação (uma tela cheia por vez).
    if (currentKind === 'full' && window.PlacarGeoLineup && window.PlacarGeoLineup.busy()) window.PlacarGeoLineup.stop(false);
    done = onDone || null;
    currentPageIndex = 0;

    const root = document.getElementById('overlayRoot') || document.body;
    stage = make(`geo-table-stage ${snap.kind === 'full' ? 'is-full' : 'is-mini'}`, root);

    function showCurrent() {
      if (!stage || !running) return;
      if (snap.kind === 'full') renderFullTable(snap, currentPageIndex, stage);
      else renderMiniTable(snap, currentPageIndex, stage);
    }

    showCurrent();

    // Paginação automática se houver mais de uma página
    if (snap.pages && snap.pages.length > 1 && !options.fixed) {
      const pageSec = 6;
      pageTimer = setInterval(() => {
        if (!running) return;
        currentPageIndex = (currentPageIndex + 1) % snap.pages.length;
        showCurrent();
      }, pageSec * 1000);
    }

    if (!options.fixed) {
      const totalSec = Number(options.seconds) || (snap.pages.length > 1 ? snap.pages.length * 6 : 8);
      timer = setTimeout(() => stop(true), Math.max(1000, totalSec * 1000));
    }
  }

  function stop(animated = true) {
    clearTimeout(timer);
    clearInterval(pageTimer);
    timer = null;
    pageTimer = null;
    const oldStage = stage;
    stage = null;
    running = false;
    currentKind = null;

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
      { opacity: 1 },
      { opacity: 0 }
    ], {
      duration: 300,
      easing: 'ease-in',
      fill: 'forwards'
    });
    anim.onfinish = () => {
      if (oldStage.parentNode) oldStage.parentNode.removeChild(oldStage);
      if (done) { const fn = done; done = null; fn(); }
    };
  }

  function update(request = {}, game = null, context = {}, isGeometric = false, onDone = null) {
    if (!isGeometric || !game) {
      if (running) stop(false);
      lastRequestId = request.id || lastRequestId;
      return;
    }

    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id) {
        if (window.PlacarStandings) {
          const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {});
          if (raw) start(geoTableSnapshot(raw, game), { seconds: request.seconds, fixed: true, instant: true }, onDone);
        }
      }
      return;
    }

    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;

    if (request.action !== 'show') {
      if (running) stop(true);
      return;
    }

    if (window.PlacarStandings) {
      const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {});
      if (raw) {
        start(geoTableSnapshot(raw, game), { seconds: request.seconds, fixed: Boolean(request.fixed), instant: false }, onDone);
      }
    }
  }

  window.PlacarGeoTable = {
    start,
    stop,
    busy: () => running,
    kind: () => currentKind,
    update
  };
})();
