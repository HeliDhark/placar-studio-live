(function () {
  'use strict';

  // Tabela mini 2v do SporTV/Premiere: pendurada embaixo do relógio do placar (o placar fica no ar), todos os times em
  // siglas, posição na cor da zona, sigla em caixa clara, pontos em ciano; os dois times do jogo em roxo (dá para
  // desligar o destaque). Com grupos, o grupo do jogo. Medida no ar (D:\2026-12-01 23-12-17.mp4, 8:11 e 38:39):
  // entra esticando de cima para baixo (494,63 → 495,10) e sai espremendo para cima (525,10 → 525,60).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const MAX_ROWS = 20;
  const sigla = row => (upper(row.abbr) || upper(row.name).replace(/[^A-Z0-9À-Ú]/g, '').slice(0, 3)).slice(0, 4);
  // snapshots: as páginas de tableSnapshot (groupId 'all' quando há grupos). Escolhe a do jogo (ou a pedida).
  function mini2View(snapshot, game, request = {}) {
    if (!snapshot || !Array.isArray(snapshot.pages) || !snapshot.pages.length) return null;
    const teams = (game && game.teams) || {};
    const mine = [teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean);
    const titles = snapshot.pageTitles || [];
    let index = snapshot.pages.findIndex(rows => rows.some(row => mine.includes(row.teamId)));
    if (request.pickedGroup && titles.length > 1) {
      const picked = titles.findIndex(title => title === request.pickedGroup);
      if (picked >= 0) index = picked;
    }
    if (index < 0) index = 0;
    const rows = snapshot.pages[index].slice(0, MAX_ROWS);
    const zoneColor = window.PlacarSportvTableRules ? window.PlacarSportvTableRules.zoneColor : () => '#ffffff';
    const highlight = snapshot.highlightTeams !== false && request.highlightTeams !== false;
    const groupName = (titles[index] || '').split(' · ').slice(1).filter(part => part !== 'AO VIVO')[0] || '';
    const round = Math.max(0, ...rows.map(row => Number(row.j) || 0));
    const title = groupName ? upper(groupName) : round > 0 ? `${round}ª RODADA` : 'CLASSIFICAÇÃO';
    return {
      title,
      rows: rows.map(row => ({ position: row.position, abbr: sigla(row), p: row.p, color: zoneColor(row.color, snapshot.zones), playing: highlight && mine.includes(row.teamId) }))
    };
  }
  // Entrada e saída medidas (ms): estica/espreme a partir de cima.
  const ENTER_MS = 470;
  const LEAVE_MS = 500;
  const easeOut = t => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const easeIn = t => Math.pow(Math.max(0, Math.min(1, t)), 2);
  const openAt = (t, leaving) => (leaving ? 1 - easeIn(t / LEAVE_MS) : easeOut(t / ENTER_MS));

  window.PlacarSportvMini2Rules = { mini2View, openAt, ENTER_MS, LEAVE_MS, MAX_ROWS };
  if (typeof document === 'undefined') return;

  // ---- Desenho (1920×1080, no mesmo lugar e escala do placar) ----
  const LEFT = 87;
  const TOP = 186;
  const WIDTH = 198;
  const HEAD = 31;
  const ROW = 40.5;
  let layer = null;
  let el = null;
  let view = null;
  let memory = null;
  let startAt = 0;
  let leaveAt = 0;
  let timer = 0;
  let raf = 0;
  let gameId = '';
  let request = {};
  const now = () => performance.now();
  const make = (className, parent) => { const node = document.createElement('div'); node.className = className; parent.appendChild(node); return node; };

  function mount(after) {
    if (layer && layer.isConnected) return;
    layer = document.createElement('div');
    layer.className = 'sptv-mini2-layer';
    if (after && after.parentNode) after.parentNode.insertBefore(layer, after.nextSibling); else document.body.appendChild(layer);
  }
  function build() {
    if (el) el.node.remove();
    const node = make('sptv-mini2', layer);
    Object.assign(node.style, { left: `${LEFT}px`, top: `${TOP}px`, width: `${WIDTH}px`, height: `${HEAD + view.rows.length * ROW}px` });
    const head = make('sptv-mini2-head', node);
    make('sptv-mini2-title', head).textContent = view.title;
    make('sptv-mini2-p', head).textContent = 'P';
    view.rows.forEach(row => {
      const line = make(`sptv-mini2-row${row.playing ? ' is-playing' : ''}`, node);
      const pos = make('sptv-mini2-pos', line);
      pos.textContent = String(row.position);
      if (!row.playing) pos.style.color = row.color;
      make('sptv-mini2-abbr', line).textContent = row.abbr;
      make('sptv-mini2-pts', line).textContent = String(row.p);
    });
    el = { node };
  }
  function frame() {
    if (!el) return;
    const t = now();
    const leaving = Boolean(leaveAt);
    const k = openAt(leaving ? t - leaveAt : t - startAt, leaving);
    el.node.style.transform = `scaleY(${Math.max(0.001, k).toFixed(4)})`;
    el.node.style.visibility = k <= 0.002 ? 'hidden' : '';
    if (leaving && t - leaveAt >= LEAVE_MS) { el.node.remove(); el = null; view = null; return; }
    if (leaving || t - startAt < ENTER_MS) raf = requestAnimationFrame(frame);
  }
  function show(game, state) {
    const S = window.PlacarStandings;
    const competitionId = request.competitionId || (game.match && game.match.catalogCompetitionId) || '';
    const competition = ((state.catalog || {}).competitions || []).find(item => item.id === competitionId);
    const grouped = Boolean(competition && ((competition.format || {}).groups || []).length);
    const asked = { ...request, kind: 'full', mode: 'page', page: 1, groupId: grouped ? 'all' : request.groupId };
    const snapshot = S ? S.tableSnapshot(state.catalog, asked, game, state.liveRounds || {}, { detail: true }) : null;
    // Grupo escolhido no painel (quando o jogo não é de nenhum grupo).
    const pickedGroup = grouped && request.groupId && request.groupId !== 'all' && request.groupId !== 'grid'
      ? ((S.tableSnapshot(state.catalog, { ...request, kind: 'full', mode: 'page', page: 1 }, game, state.liveRounds || {}) || {}).title || '') : '';
    const next = mini2View(snapshot, game, { ...request, pickedGroup });
    if (!next) return;
    view = next;
    gameId = game.id;
    build();
    leaveAt = 0;
    startAt = now();
    clearTimeout(timer);
    if (!request.fixed) timer = setTimeout(hide, Math.max(1, Number(request.seconds) || 8) * 1000 + ENTER_MS);
    cancelAnimationFrame(raf);
    frame();
  }
  function hide() {
    clearTimeout(timer);
    if (!el || leaveAt) return;
    leaveAt = now();
    cancelAnimationFrame(raf);
    frame();
  }
  function place(module) {
    if (layer) layer.style.transform = `translate(${Number(module && module.x) || 0}px, ${Number(module && module.y) || 0}px) scale(${Number(module && module.scale) || 1})`;
  }

  // Cada atualização do overlay. state: { active, shown (placar no ar), catalog, liveRounds, module, after }
  function update(nextRequest, game, state) {
    mount(state.after);
    place(state.module);
    const wanted = Boolean(nextRequest && nextRequest.style === 'mini2');
    const id = Number((nextRequest || {}).id) || 0;
    if (!state.active || !game || !state.shown) { if (memory === null) memory = id; if (el) hide(); if (!state.active) memory = id; return; }
    if (el && game.id !== gameId) hide();
    if (memory === null) {
      memory = id;
      // Fixa ainda no ar ao abrir: volta parada.
      if (wanted && nextRequest.action === 'show' && nextRequest.fixed) { request = nextRequest; show(game, state); startAt = now() - ENTER_MS; frame(); }
      return;
    }
    if (id === memory) return;
    memory = id;
    if (wanted && nextRequest.action === 'show') { request = nextRequest; show(game, state); }
    else hide();
  }

  window.PlacarSportvMini2 = { update, hide, busy: () => Boolean(el), debug: () => ({ on: Boolean(el), rows: view ? view.rows.length : 0, title: view ? view.title : '', leaving: Boolean(leaveAt) }) };
})();
