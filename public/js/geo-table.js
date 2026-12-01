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

  // Cor da zona da posição (quadrado da posição na tabela completa); fora de zona, vazio (o quadrado fica branco).
  function zoneColorOf(pos, zones = []) {
    const zone = zones.find(z => z.from !== undefined && z.to !== undefined && pos >= Number(z.from) && pos <= Number(z.to));
    return zone ? hex(zone.color) : '';
  }

  function geoTableSnapshot(snapshot, game) {
    if (!snapshot || !Array.isArray(snapshot.pages)) return null;
    const teams = (game && game.teams) || {};
    const playing = snapshot.highlightTeams === false ? new Set() : new Set([
      teams.home && (teams.home.catalogTeamId || teams.home.id),
      teams.away && (teams.away.catalogTeamId || teams.away.id)
    ].filter(Boolean));

    const zones = Array.isArray(snapshot.zones) ? snapshot.zones : [];

    const mapRow = item => {
      const pos = Number(item.position) || 1;
      return {
        position: pos,
        zoneType: resolveZoneType(pos, zones),
        zoneColor: zoneColorOf(pos, zones) || hex(item.color),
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
      competition: snapshot.competition ? upper(snapshot.competition) : (snapshot.title ? upper(snapshot.title) : 'CLASSIFICAÇÃO GERAL'),
      pages: snapshot.pages.map(list => list.map(mapRow)),
      // Título de cada página ("LIBERTADORES · GRUPO A"; em todos os grupos, um por página).
      pageTitles: (Array.isArray(snapshot.pageTitles) ? snapshot.pageTitles : []).map(upper),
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

  // onFail: o escudo não carregou nem pelo proxy (link quebrado) — quem chamou põe a sigla no lugar.
  function image(src, className, parent, onFail) {
    const img = make(className, parent, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`;
        return;
      }
      if (onFail) { img.remove(); onFail(); }
    };
    return img;
  }

  // Tabela completa (mockup aprovado em 2026-11-06): tela cheia como a escalação — caixa branca com a competição,
  // título em Anton e as linhas em blocos pretos: posição num quadrado na cor da zona (branco sem zona), escudo, nome,
  // J V E D SG e os pontos na caixa branca. Até 10 times: uma coluna, linhas maiores; mais: duas colunas de 10, a da
  // direita um degrau abaixo. Os dois times do jogo ganham a faixa branca + cor do time embaixo.
  const FULL_COLUMNS = [['J', 'j', 50], ['V', 'w', 50], ['E', 'd', 50], ['D', 'l', 50], ['SG', 'sg', 66]];
  function renderFullTable(snap, pageIndex, container) {
    container.innerHTML = '';
    const rows = (snap.pages && snap.pages[pageIndex]) || [];
    const two = rows.length > 10;
    const geometry = two
      ? { width: 820, height: 62, gap: 8, top: 270, step: 30, font: 32, pos: 34, crest: 40 }
      : { width: 1180, height: 82, gap: 10, top: 290, step: 0, font: 42, pos: 44, crest: 54 };
    make('gtb-dim', container);
    // Caixa branca: a competição; título grande: o grupo da página (sem grupo, TABELA).
    const pageTitle = (snap.pageTitles && snap.pageTitles[pageIndex]) || snap.competition;
    const [competitionName, ...rest] = pageTitle.split(' · ');
    const head = make('gtb-head', container);
    make('', head, 'span').textContent = competitionName;
    if (rest.length > 1) { make('', head, 'em').textContent = '·'; make('', head, 'span').textContent = rest.slice(1).join(' · '); }
    make('gtb-title', container).textContent = rest[0] || snap.group || 'TABELA';
    // Duas colunas divididas ao meio (18 = 9 + 9; 20 = 10 + 10).
    const half = Math.ceil(rows.length / 2);
    const columns = two ? [rows.slice(0, half), rows.slice(half)] : [rows];
    let order = 0;
    columns.forEach((list, column) => {
      const x = 120 + column * (geometry.width + 40);
      const y0 = geometry.top + column * geometry.step;
      const labels = make('gtb-labels', container);
      Object.assign(labels.style, { left: `${x}px`, top: `${y0 - 26}px`, width: `${geometry.width}px` });
      FULL_COLUMNS.forEach(([label, , width]) => { const cell = make('gtb-label', labels, 'span'); cell.textContent = label; cell.style.width = `${width}px`; });
      const pts = make('gtb-label is-pts', labels, 'span');
      pts.textContent = 'PTS';
      pts.style.width = `${geometry.height + 16}px`;
      list.forEach((r, index) => {
        const row = make('gtb-row', container);
        Object.assign(row.style, { left: `${x}px`, top: `${y0 + index * (geometry.height + geometry.gap)}px`, width: `${geometry.width}px`, height: `${geometry.height}px` });
        const pos = make('gtb-pos', row);
        pos.textContent = r.position;
        Object.assign(pos.style, { width: `${geometry.height}px`, background: r.zoneColor || '#fff', fontSize: `${geometry.pos}px` });
        const crest = make('gtb-crest', row);
        Object.assign(crest.style, { width: `${geometry.crest}px`, height: `${geometry.crest}px` });
        if (r.crest) image(r.crest, 'gtb-crest-img', crest, () => { crest.textContent = r.abbr.slice(0, 3); });
        else crest.textContent = r.abbr.slice(0, 3);
        const name = make('gtb-name', row);
        name.textContent = r.name;
        name.style.fontSize = `${geometry.font}px`;
        FULL_COLUMNS.forEach(([, key, width], k) => {
          const cell = make(`gtb-stat${k === FULL_COLUMNS.length - 1 ? ' is-sg' : ''}`, row);
          cell.textContent = r[key];
          cell.style.width = `${width}px`;
        });
        const points = make('gtb-pts', row);
        points.textContent = r.p;
        Object.assign(points.style, { width: `${geometry.height + 16}px`, fontSize: `${geometry.pos + 2}px` });
        if (r.live) {
          const strip = make('gtb-strip', row);
          make('', strip, 'i');
          make('', strip, 'b').style.background = `linear-gradient(90deg, ${r.primary} 50%, #000 50%)`;
        }
        // Entrada em cascata, linha a linha, saindo da esquerda (estado final fica no estilo: fill both).
        row.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 450, delay: 150 + order * 45, easing: 'cubic-bezier(.42,0,0,1)', fill: 'both' });
        order += 1;
      });
    });
    const foot = make('gtb-legend', container);
    (snap.zones || []).forEach(zone => {
      const item = make('gtb-legend-item', foot, 'span');
      make('gtb-legend-box', item, 'i').style.background = zone.color;
      item.appendChild(document.createTextNode(zone.name));
    });
    if (snap.pages.length > 1) make('gtb-legend-page', foot, 'span').textContent = `PÁGINA ${pageIndex + 1} DE ${snap.pages.length}`;
  }

  // Tabela mini (mockup aprovado em 2026-11-06): presa embaixo do placar, da largura dele. Cabeçalho na caixa branca
  // (campeonato · grupo, "● AO VIVO" com a rodada rolando); cada linha: posição no quadrado na cor da zona (branco sem
  // zona), escudo, nome inteiro (apertado se não couber), saldo em cinza e pontos na caixa branca; os dois times do
  // jogo com a faixa branca + cor embaixo. Entrada: o cabeçalho desce de trás do relógio, as linhas abrem da esquerda
  // uma após a outra e as faixas aparecem por último; a saída faz o contrário.
  const MINI = { left: 54.13, top: 182, width: 336.74, head: 34, row: 44, step: 58, max: 6 };
  function miniTitle(snap, pageIndex) {
    const full = (snap.pageTitles && snap.pageTitles[pageIndex]) || snap.competition || '';
    const live = / · AO VIVO$/.test(full);
    return { title: full.replace(/ · AO VIVO$/, ''), live };
  }
  function renderMiniTable(snap, pageIndex, container, instant) {
    container.innerHTML = '';
    const mini = make('geo-mini-table', container);
    Object.assign(mini.style, { left: `${MINI.left}px`, top: `${MINI.top}px`, width: `${MINI.width}px` });
    const { title, live } = miniTitle(snap, pageIndex);
    const head = make('geo-mini-head', mini);
    make('geo-mini-title', head, 'span').textContent = title;
    if (live) make('geo-mini-live', head, 'span').textContent = '● AO VIVO';
    const rows = ((snap.pages && snap.pages[pageIndex]) || []).slice(0, MINI.max);
    const parts = rows.map((r, index) => {
      const row = make(`geo-mini-row${r.live ? ' is-live' : ''}`, mini);
      row.style.top = `${MINI.head + 6 + index * MINI.step}px`;
      const pos = make('geo-mini-pos', row);
      pos.textContent = r.position;
      pos.style.background = r.zoneColor || '#fff';
      const crest = make('geo-mini-crest', row);
      if (r.crest) image(r.crest, 'geo-mini-crest-img', crest, () => { crest.textContent = r.abbr.slice(0, 3); });
      else crest.textContent = r.abbr.slice(0, 3);
      const nameBox = make('geo-mini-name', row);
      const name = make('geo-mini-label', nameBox, 'span');
      name.textContent = r.name;
      make('geo-mini-sg', row).textContent = r.sg;
      make('geo-mini-pts', row).textContent = r.p;
      let strip = null;
      if (r.live) {
        strip = make('geo-mini-strip', mini);
        strip.style.top = `${MINI.head + 6 + index * MINI.step + MINI.row}px`;
        make('', strip, 'i');
        make('', strip, 'b').style.background = `linear-gradient(90deg, ${r.primary} 50%, #000 50%)`;
      }
      return { row, name, nameBox, strip };
    });
    // Nome comprido: aperta na horizontal (não corta com "...").
    const fit = () => parts.forEach(({ name, nameBox }) => {
      name.style.transform = '';
      const room = nameBox.clientWidth;
      if (name.scrollWidth > room && room > 0) name.style.transform = `scaleX(${(room / name.scrollWidth).toFixed(4)})`;
    });
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    if (instant) return;
    const curve = 'cubic-bezier(.42,0,0,1)';
    head.animate([{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(-34px)' }, { clipPath: 'inset(0 0 0 0)', transform: 'translateY(0)' }], { duration: 350, easing: curve, fill: 'both' });
    parts.forEach(({ row }, index) => row.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 400, delay: 250 + index * 90, easing: curve, fill: 'both' }));
    const stripsAt = 250 + parts.length * 90 + 250;
    parts.forEach(({ strip }) => { if (strip) strip.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 350, delay: stripsAt, easing: curve, fill: 'both' }); });
  }

  // Saída da mini: faixas, linhas de baixo para cima e o cabeçalho sobe para trás do relógio.
  function leaveMini(oldStage, onEnd) {
    const curve = 'cubic-bezier(.42,0,0,1)';
    const strips = [...oldStage.querySelectorAll('.geo-mini-strip')];
    const rows = [...oldStage.querySelectorAll('.geo-mini-row')].reverse();
    const head = oldStage.querySelector('.geo-mini-head');
    strips.forEach(node => node.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], { duration: 200, easing: curve, fill: 'forwards' }));
    rows.forEach((node, index) => node.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], { duration: 300, delay: 100 + index * 60, easing: curve, fill: 'forwards' }));
    const headAt = 100 + rows.length * 60 + 150;
    if (head) head.animate([{ clipPath: 'inset(0 0 0 0)', transform: 'translateY(0)' }, { clipPath: 'inset(0 0 100% 0)', transform: 'translateY(-34px)' }], { duration: 250, delay: headAt, easing: curve, fill: 'forwards' });
    setTimeout(onEnd, headAt + 260);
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

    currentSnap = snap;
    miniSig = signatureOf(snap);
    function showCurrent() {
      if (!stage || !running) return;
      if (snap.kind === 'full') renderFullTable(currentSnap, currentPageIndex, stage);
      else renderMiniTable(currentSnap, currentPageIndex, stage, Boolean(options.instant));
    }

    showCurrent();

    // Páginas: cada uma fica o tempo pedido; fixa para na última (não sai); o painel também troca (page).
    const perPage = Math.max(1, Number(options.seconds) || 8) * 1000;
    schedulePage = () => {
      clearTimeout(pageTimer);
      clearTimeout(timer);
      if (snap.pages && currentPageIndex < snap.pages.length - 1) pageTimer = setTimeout(() => { if (!running) return; currentPageIndex += 1; showCurrent(); schedulePage(); }, perPage);
      else if (!options.fixed) timer = setTimeout(() => stop(true), perPage);
    };
    showPage = showCurrent;
    pageCount = snap.pages ? snap.pages.length : 1;
    schedulePage();
  }

  // Mini no ar e a classificação muda (gol na rodada ao vivo): redesenha sem a entrada e as linhas que mudaram de
  // posição deslizam do lugar antigo para o novo.
  let currentSnap = null;
  let miniSig = '';
  const signatureOf = snap => JSON.stringify(((snap && snap.pages) || []).map(list => list.map(r => [r.position, r.name, r.p, r.sg, r.live])));
  function refreshMini(snap) {
    const sig = signatureOf(snap);
    if (!stage || sig === miniSig) return;
    miniSig = sig;
    const before = new Map([...stage.querySelectorAll('.geo-mini-row')].map(row => [row.querySelector('.geo-mini-label').textContent, row.offsetTop]));
    currentSnap = snap;
    currentPageIndex = Math.min(currentPageIndex, Math.max(0, snap.pages.length - 1));
    renderMiniTable(snap, currentPageIndex, stage, true);
    stage.querySelectorAll('.geo-mini-row').forEach(row => {
      const old = before.get(row.querySelector('.geo-mini-label').textContent);
      if (old === undefined || old === row.offsetTop) return;
      row.animate([{ transform: `translateY(${old - row.offsetTop}px)` }, { transform: 'translateY(0)' }], { duration: 600, easing: 'cubic-bezier(.42,0,0,1)' });
    });
  }

  let schedulePage = () => {};
  let showPage = () => {};
  let pageCount = 0;
  function page(step) {
    if (!running || pageCount < 2) return;
    const next = Math.max(0, Math.min(pageCount - 1, currentPageIndex + step));
    if (next === currentPageIndex) return;
    currentPageIndex = next;
    showPage();
    schedulePage();
  }

  function stop(animated = true) {
    clearTimeout(timer);
    clearTimeout(pageTimer);
    timer = null;
    pageTimer = null;
    const oldStage = stage;
    const wasMini = currentKind === 'mini';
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

    if (wasMini && oldStage.querySelector('.geo-mini-head')) {
      leaveMini(oldStage, () => {
        if (oldStage.parentNode) oldStage.parentNode.removeChild(oldStage);
        if (done) { const fn = done; done = null; fn(); }
      });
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
    if (request.groupId === 'grid') request = { ...request, action: 'hide' };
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
          const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {}, { detail: true });
          if (raw) start(geoTableSnapshot(raw, game), { seconds: request.seconds, fixed: true, instant: true }, onDone);
        }
      }
      return;
    }

    if (!request.id || request.id === lastRequestId) {
      if (running && currentKind === 'mini' && request.action === 'show' && window.PlacarStandings) {
        const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {}, { detail: true });
        if (raw) refreshMini(geoTableSnapshot(raw, game));
      }
      return;
    }
    lastRequestId = request.id;

    if (request.action !== 'show') {
      if (running) stop(true);
      return;
    }

    if (window.PlacarStandings) {
      const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {}, { detail: true });
      if (raw) {
        start(geoTableSnapshot(raw, game), { seconds: request.seconds, fixed: Boolean(request.fixed), instant: false }, onDone);
      }
    }
  }

  // Aviso automático (time do jogo mudou de posição): abre a mini sem pedido do painel; não atropela uma tabela no ar.
  function show(request, game, context = {}, onDone = null) {
    if (running || !window.PlacarStandings || !game) return false;
    const raw = window.PlacarStandings.tableSnapshot(context.catalog, request, game, context.liveRounds || {}, { detail: true });
    if (!raw) return false;
    start(geoTableSnapshot(raw, game), { seconds: request.seconds, fixed: false, instant: false }, onDone);
    return true;
  }

  window.PlacarGeoTable = {
    show,
    page,
    refresh: refreshMini,
    start,
    stop,
    busy: () => running,
    kind: () => currentKind,
    update
  };
})();
