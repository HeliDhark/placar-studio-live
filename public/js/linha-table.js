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
    const entry = strips().enterPills(lines, shape().tuck, index === 0 ? 300 : 0, 40);
    clearTimeout(timer);
    const last = index === snap.pages.length - 1;
    if (last && options.fixed) return;
    timer = setTimeout(() => (last ? stop(true) : showPage(index + 1)), entry + Math.max(1, Number(options.seconds) || 8) * 1000);
  }

  function start(next, opts = {}, onDone) {
    const layer = window.PlacarLinha && window.PlacarLinha.layer && window.PlacarLinha.layer('table');
    if (!layer || !next || !next.pages.length || !strips()) { if (onDone) onDone(); return; }
    stop(false);
    snap = next;
    options = opts;
    done = onDone || null;
    box = make(`lt-box lt-${snap.kind}`, layer);
    strips().enterPills([header()], shape().tuck, 0, 0);
    make('lt-body', box);
    if (snap.kind === 'full' && snap.zones.length) {
      const legend = make('lt-legend', box);
      snap.zones.forEach(zone => { const item = make('', legend, 'span'); make('', item, 'i').style.background = zone.bg; item.append(zone.name); });
    }
    showPage(0);
  }

  // Retirar: animado (sai de trás para a frente) ou na hora; avisa uma vez quem pediu.
  function stop(animated) {
    clearTimeout(timer);
    if (!box) return;
    const leaving = box;
    const finish = done;
    box = null;
    snap = null;
    done = null;
    if (animated && strips()) setTimeout(() => leaving.remove(), strips().leavePills(leaving, 4));
    else leaving.remove();
    if (finish) finish();
  }

  window.PlacarLinhaTable = {
    start, stop,
    covering: () => Boolean(box),
    busy: () => Boolean(box && snap && snap.kind === 'full'),
    debug: () => ({ kind: snap ? snap.kind : null, page: snap ? page + 1 : 0, rows: snap ? snap.pages[page].length : 0 })
  };
})();
