(function () {
  'use strict';

  // Todos os grupos numa tela só, no Modelo Geométrico (mockup aprovado: imagens-geometrico/mockups/grupos-juntos.png).
  // Pedido: o mesmo da tabela (visual.tableShow) com groupId 'grid'. Cada grupo é um bloco com "GRUPO A" na faixa
  // branca e as linhas: posição na cor da zona, escudo, sigla (ou o nome, com 2 colunas), J, SG e PTS em colunas fixas.
  // Os times do jogo ficam com contorno branco. O tamanho se ajusta à quantidade de grupos.

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const LEFT = 120;
  const WIDTH = 1680;
  const GAP = 24;

  // ---- Regras puras (testadas) ----
  function groupsView(catalog, request, game, liveRounds) {
    const S = window.PlacarStandings;
    if (!S) return null;
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === (request.competitionId || (game && game.match && game.match.catalogCompetitionId)));
    if (!competition || !(((competition.format || {}).groups) || []).length) return null;
    const snapshot = S.tableSnapshot(catalog, { ...request, groupId: 'all', kind: 'full', mode: 'all', live: true }, game, liveRounds || {}, { detail: true });
    if (!snapshot) return null;
    const teams = (game && game.teams) || {};
    const playing = request && request.highlightTeams === false ? new Set() : new Set([teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean));
    // Uma página por grupo (grupos com mais de 20 times viriam em várias páginas: juntam de novo).
    const groups = [];
    snapshot.pages.forEach((rows, index) => {
      const title = snapshot.pageTitles[index] || '';
      const name = upper(title.split(' · ')[1] || `GRUPO ${index + 1}`);
      const last = groups[groups.length - 1];
      const list = rows.map(row => ({ position: row.position, abbr: upper(row.abbr), name: upper(row.name), crest: row.crest || '', primary: row.primary,
        zone: row.color || '', j: row.j, sg: (row.sg > 0 ? '+' : '') + row.sg, p: row.p, live: playing.has(row.teamId) }));
      if (last && last.name === name) last.rows.push(...list);
      else groups.push({ name, rows: list });
    });
    if (!groups.length) return null;
    return {
      title: `${upper(competition.name)} · FASE DE GRUPOS`,
      groups,
      zones: (snapshot.zones || []).filter(zone => zone && zone.name && zone.color).map(zone => ({ name: upper(zone.name), color: zone.color }))
    };
  }

  // Grade: 2 colunas até 4 grupos, 4 colunas acima; altura das linhas para caber tudo (de 96 a 26 px).
  function gridLayout(groupCount, teamsPerGroup) {
    const cols = groupCount <= 4 ? 2 : 4;
    const rows = Math.ceil(groupCount / cols);
    const top = groupCount <= 2 ? 300 : groupCount <= 8 ? 230 : 200;
    const vgap = groupCount <= 8 ? 46 : 24;
    const room = 1080 - top - 44 - 90;
    const per = (room - (rows - 1) * vgap) / rows - 44;
    const rowH = Math.max(26, Math.min(96, Math.floor(per / Math.max(1, teamsPerGroup) - 6)));
    return { cols, rows, top, vgap, rowH, colW: (WIDTH - GAP * (cols - 1)) / cols, blockH: 44 + teamsPerGroup * (rowH + 6), fullNames: cols === 2 };
  }

  window.PlacarGeoGroupsRules = { groupsView, gridLayout };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text !== '') node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const at = (node, x, y, w, h) => { Object.assign(node.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, ...(w != null ? { width: `${Math.round(w)}px` } : {}), ...(h != null ? { height: `${Math.round(h)}px` } : {}) }); return node; };
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });

  let stage = null;
  let timer = null;
  let lastId = 0;
  let seeded = false;
  let gameId = null;
  let done = null;

  function stop(animated = true) {
    clearTimeout(timer);
    if (!stage) return;
    const leaving = stage;
    stage = null;
    if (animated) { leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }); setTimeout(() => leaving.remove(), 320); } else leaving.remove();
    if (done) done();
  }

  function build(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-cup-stage geo-groups-stage', root);
    const teamsPerGroup = Math.max(...view.groups.map(group => group.rows.length));
    const L = gridLayout(view.groups.length, teamsPerGroup);
    const head = at(make('ggr-head', stage, 'div', view.title), LEFT, L.top - 104);
    const title = at(make('ggr-title', stage, 'div', 'TODOS OS GRUPOS'), LEFT, L.top - 60);
    title.style.fontSize = `${view.groups.length > 8 ? 60 : 80}px`;
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 0);
    play(title, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 450, 100);
    const rowH = L.rowH;
    const ptsW = rowH * 1.1;
    const colN = Math.max(44, rowH * 0.9);
    const headSize = Math.max(16, Math.round(rowH * 0.32));
    view.groups.forEach((group, index) => {
      const x = LEFT + (index % L.cols) * (L.colW + GAP);
      const y = L.top + 44 + Math.floor(index / L.cols) * (L.blockH + L.vgap);
      const block = at(make('ggr-block', stage), x, y, L.colW, 44 + group.rows.length * (rowH + 6));
      const bar = at(make('ggr-bar', block), 0, 0, L.colW, 40);
      make('ggr-name', bar, 'span', group.name);
      const ptsX = L.colW - ptsW;
      const sgX = ptsX - colN - 6;
      const jX = sgX - colN;
      [[jX, colN, 'J'], [sgX, colN, 'SG'], [ptsX, ptsW, 'PTS']].forEach(([left, width, text]) => { const label = at(make('ggr-col', bar, 'span', text), left, 20 - headSize / 2, width); label.style.fontSize = `${headSize}px`; });
      group.rows.forEach((row, r) => {
        const line = at(make(`ggr-row${row.live ? ' is-live' : ''}`, block), 0, 44 + r * (rowH + 6), L.colW, rowH);
        const pos = at(make('ggr-pos', line, 'span', String(row.position)), 0, 0, rowH, rowH);
        pos.style.background = row.zone || '#3a3a3a';
        pos.style.fontSize = `${Math.round(rowH * 0.62)}px`;
        const crestSize = Math.round(rowH * 0.7);
        const crest = at(make('ggr-crest', line), rowH + 10, (rowH - crestSize) / 2, crestSize, crestSize);
        const initials = () => { crest.classList.add('is-text'); crest.style.background = row.primary || '#363636'; crest.style.fontSize = `${Math.round(crestSize * 0.34)}px`; crest.textContent = row.abbr; };
        if (row.crest) { const img = make('', crest, 'img'); img.alt = ''; img.src = imageUrl(row.crest); img.onerror = () => { img.remove(); initials(); }; } else initials();
        const nameLeft = rowH + 20 + crestSize;
        const name = at(make('ggr-team', line, 'span', L.fullNames ? row.name || row.abbr : row.abbr), nameLeft, 0, jX - nameLeft - 8, rowH);
        name.style.fontSize = `${Math.round(rowH * 0.58)}px`;
        name.style.lineHeight = `${rowH + 4}px`;
        [[jX, colN, String(row.j)], [sgX, colN, row.sg]].forEach(([left, width, text]) => {
          const cell = at(make('ggr-num', line, 'span', text), left, 0, width, rowH);
          cell.style.fontSize = `${Math.round(rowH * 0.5)}px`;
          cell.style.lineHeight = `${rowH + 4}px`;
        });
        const pts = at(make('ggr-pts', line, 'span', String(row.p)), ptsX, 0, ptsW, rowH);
        pts.style.fontSize = `${Math.round(rowH * 0.62)}px`;
        pts.style.lineHeight = `${rowH + 4}px`;
      });
      [...block.querySelectorAll('.ggr-team')].forEach(node => { if (node.scrollWidth > node.clientWidth) node.style.fontSize = `${Math.floor(parseFloat(node.style.fontSize) * node.clientWidth / node.scrollWidth)}px`; });
      play(block, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, 200 + index * 60);
    });
    if (view.zones.length) {
      const legendY = L.top + 44 + (L.rows - 1) * (L.blockH + L.vgap) + L.blockH + 22;
      const legend = at(make('ggr-legend', stage), LEFT, legendY);
      view.zones.forEach(zone => { const item = make('', legend, 'span'); make('', item, 'i').style.background = zone.color; item.append(zone.name); });
    }
  }

  function update(request = {}, game = null, active = false, context = {}, onDone = null) {
    done = onDone;
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
    const isGrid = request.groupId === 'grid';
    const go = instant => {
      stop(false);
      const view = groupsView(context.catalog, request, game, context.liveRounds);
      if (!view) return;
      build(view);
      gameId = game.id;
      if (instant) stage.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      if (!request.fixed) timer = setTimeout(() => stop(true), Math.max(3, Number(request.seconds) || 10) * 1000);
    };
    if (!seeded) { seeded = true; lastId = request.id || 0; if (isGrid && request.action === 'show' && request.fixed && request.id) go(true); return; }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    // Outro pedido de tabela (grupo, mini, completa) ou retirar: esta sai.
    if (request.action !== 'show' || !isGrid) return stop(true);
    go(false);
  }

  window.PlacarGeoGroups = { update, stop, busy: () => Boolean(stage) };
})();
