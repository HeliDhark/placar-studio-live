(function () {
  'use strict';

  // Tabela de classificação do Modelo Linha: mini embaixo da barra e completa em tela cheia. O retrato vem do
  // PlacarStandings.tableSnapshot (mesmos recortes e rodada ao vivo do Modelo 3, com o detalhe de cores e E/D).

  // ---- Regras puras (testadas) ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  // Cor da zona escurecida (× 0,55) no quadro da posição: não se confunde com a cor do time.
  const darken = value => (hex(value) ? '#' + [1, 3, 5].map(index => Math.round(parseInt(value.slice(index, index + 2), 16) * 0.55).toString(16).padStart(2, '0')).join('') : '');
  const signed = value => { const number = Math.round(Number(value) || 0); return number > 0 ? `+${number}` : String(number); };

  function linhaTableSnapshot(snapshot, game) {
    if (!snapshot || !Array.isArray(snapshot.pages)) return null;
    const L = window.PlacarLinhaRules;
    const teams = (game && game.teams) || {};
    const playing = new Set([teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean));
    const row = item => {
      const bg = L.liftBlack(hex(item.primary) || '#e33b2f');
      return {
        position: item.position, zoneBg: darken(item.color), abbr: upper(item.abbr), name: upper(item.name) || upper(item.abbr), crest: item.crest || '',
        bg, color: L.teamTextColor(bg, hex(item.textColor) || '#ffffff', hex(item.secondary)),
        p: item.p, j: item.j, w: item.w, d: item.d, l: item.l, sg: signed(item.sg),
        live: playing.has(item.teamId), delta: Math.round(Number(item.delta) || 0), gap: Boolean(item.gap)
      };
    };
    return {
      kind: snapshot.kind === 'full' ? 'full' : 'mini',
      group: snapshot.group || '',
      pages: snapshot.pages.map(list => list.map(row)),
      zones: (snapshot.zones || []).map(zone => ({ name: upper(zone.name), bg: darken(zone.color) })).filter(zone => zone.bg)
    };
  }

  window.PlacarLinhaTableRules = { linhaTableSnapshot, darken };
  if (typeof document === 'undefined') return;

  // ---- Desenho: mini (embaixo da barra) e completa (tela cheia); páginas; fixa até Retirar ----
  const MINI = { tuck: 12, cols: ['P', 'J'], stats: row => [row.p, row.j] };
  const FULL = { tuck: 14, cols: ['P', 'J', 'V', 'E', 'D'], stats: row => [row.p, row.j, row.w, row.d, row.l] };
  let box = null;
  let snap = null;
  let page = 0;
  let options = {};
  let done = null;
  let timer = null;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const strips = () => window.PlacarLinhaStrips;
  const shape = () => (snap && snap.kind === 'full' ? FULL : MINI);

  function crest(src, parent) {
    if (!src) return;
    const img = make('lt-crest', parent, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; } };
  }

  function cells(parent, values, sg, liveCell) {
    values.forEach((value, index) => { const cell = make(`lt-cell${index === 0 && liveCell ? ' is-live' : ''}`, parent, 'span'); cell.textContent = String(value); });
    make('lt-cell lt-sg', parent, 'span').textContent = sg;
  }

  function header() {
    const head = make('lt-line lt-head', box);
    const title = make('lt-pill lt-title', head);
    make('lt-title-text', title, 'span').textContent = `CLASSIFICAÇÃO${snap.kind === 'full' && snap.group ? ` · ${snap.group}` : ''}`;
    const cols = make('lt-pill lt-cols', head);
    cells(cols, shape().cols, 'SG', false);
    return head;
  }

  function rowNode(row, parent) {
    const line = make(`lt-line lt-row${row.live ? ' is-live' : ''}`, parent);
    const pos = make('lt-pill lt-pos', line);
    pos.textContent = String(row.position);
    if (row.zoneBg) pos.style.background = row.zoneBg;
    const team = make('lt-pill lt-team', line);
    team.style.background = row.bg;
    team.style.color = row.color;
    crest(row.crest, team);
    make('lt-name', team, 'span').textContent = snap.kind === 'full' ? row.name : row.abbr;
    const stats = make('lt-pill lt-stats', line);
    cells(stats, shape().stats(row), row.sg, snap.kind === 'mini' && row.live);
    if (snap.kind === 'mini' && row.live && row.delta) {
      const delta = make(`lt-pill lt-delta ${row.delta > 0 ? 'is-up' : 'is-down'}`, line);
      delta.textContent = row.delta > 0 ? '▲' : '▼';
    }
    return line;
  }

  // Página: as linhas entram de trás da vizinha, uma a cada 40 ms; cada página fica `seconds`.
  function showPage(index) {
    page = index;
    const body = box.querySelector('.lt-body');
    body.textContent = '';
    const lines = snap.pages[index].map(row => {
      if (row.gap) make('lt-sep', body);
      return rowNode(row, body);
    });
    // Reaberta com a tabela fixa no ar: volta parada, sem animação.
    const entry = options.instant ? 0 : strips().enterPills(lines, shape().tuck, index === 0 ? 300 + (Number(options.wait) || 0) : 0, 40);
    clearTimeout(timer);
    const last = index === snap.pages.length - 1;
    if (last && options.fixed) return;
    timer = setTimeout(() => (last ? stop(true) : showPage(index + 1)), entry + Math.max(1, Number(options.seconds) || 8) * 1000);
  }

  // A mini usa o lugar das faixas: espera a que está no ar sair (a checagem do VAR fica até a decisão).
  let waiting = null;
  function start(next, opts = {}, onDone) {
    const layer = window.PlacarLinha && window.PlacarLinha.layer && window.PlacarLinha.layer('table');
    if (!layer || !next || !next.pages.length || !strips()) { if (onDone) onDone(); return; }
    stop(false);
    if (next.kind === 'mini' && strips().debug().showing) {
      waiting = setTimeout(() => { waiting = null; start(next, opts, onDone); }, 150);
      return;
    }
    snap = next;
    options = opts;
    done = onDone || null;
    box = make(`lt-box lt-${snap.kind}`, layer);
    const head = header();
    if (!opts.instant) strips().enterPills([head], shape().tuck, Number(opts.wait) || 0, 0);
    make('lt-body', box);
    if (snap.kind === 'full' && snap.zones.length) {
      const legend = make('lt-legend', box);
      snap.zones.forEach(zone => { const item = make('', legend, 'span'); make('', item, 'i').style.background = zone.bg; item.append(zone.name); });
    }
    showPage(0);
  }

  // Retirar: animado (sai de trás para a frente) ou na hora; avisa uma vez quem pediu.
  // Enquanto sai, a tabela ainda ocupa o lugar (a barra e as faixas só entram depois).
  let leavingUntil = 0;
  let leavingKind = null;
  function stop(animated) {
    clearTimeout(timer);
    clearTimeout(waiting);
    waiting = null;
    if (!box) return;
    const leaving = box;
    const finish = done;
    leavingKind = snap ? snap.kind : null;
    box = null;
    snap = null;
    done = null;
    if (animated && strips()) {
      const time = strips().leavePills(leaving, 4);
      leavingUntil = performance.now() + time;
      setTimeout(() => leaving.remove(), time);
    } else leaving.remove();
    if (finish) finish();
  }
  const isLeaving = () => performance.now() < leavingUntil;

  // ---- Pedido do painel (visual.tableShow), como o link da tabela do Modelo 3 ----
  let seeded = false;
  let lastId = 0;
  let gameId = null;
  let held = [];

  function begin(request, game, state, instant) {
    const S = window.PlacarStandings;
    const next = linhaTableSnapshot(S ? S.tableSnapshot(state.catalog, request, game, state.liveRounds || {}, { detail: true }) : null, game);
    if (!next) return;
    gameId = game.id;
    // A completa espera a barra sair do mesmo lugar (~900 ms).
    const barUp = Boolean(window.PlacarLinha && window.PlacarLinha.debug().shown);
    start(next, { seconds: request.seconds, fixed: Boolean(request.fixed), instant, wait: next.kind === 'full' && barUp && !instant ? 900 : 0 }, null);
  }

  // A cada atualização: pedido, jogo da cena e se a cena está no Modelo Linha. Primeira leitura só anota (a fixa
  // ainda no ar volta parada).
  function update(request = {}, game = null, state = {}, active = false) {
    // Cena fora do Linha ou jogo trocado: some na hora e esquece os gols guardados.
    if ((box || waiting) && (!active || !game || game.id !== gameId)) { stop(false); held = []; }
    if (!active) {
      // O pedido é consumido mesmo assim: não volta a tocar quando a cena voltar ao Linha.
      seeded = true;
      lastId = request.id || lastId;
      held = [];
      return;
    }
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && game) begin(request, game, state, true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') { stop(true); return; }
    if (game) begin(request, game, state, false);
  }

  // Gol com a completa no ar: guardado, com as faixas dele (autor); toca quando a barra voltar. Gol anulado: sai.
  function hold(side, goalStrips = []) {
    if (!(box && snap && snap.kind === 'full')) return false;
    held.push({ side, strips: goalStrips });
    return true;
  }
  function dropHeld(side) {
    for (let index = held.length - 1; index >= 0; index -= 1) if (held[index].side === side) { held.splice(index, 1); return; }
  }
  function takeHeld() {
    const list = held;
    held = [];
    return list;
  }

  window.PlacarLinhaTable = {
    start, stop, update, hold, dropHeld, takeHeld,
    covering: () => Boolean(box) || isLeaving(),
    busy: () => Boolean(box && snap && snap.kind === 'full') || (leavingKind === 'full' && isLeaving()),
    debug: () => ({ kind: snap ? snap.kind : null, page: snap ? page + 1 : 0, rows: snap ? snap.pages[page].length : 0 })
  };
})();
