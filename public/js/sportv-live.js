(function () {
  'use strict';

  // Cena live do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-cena-live-v3.png). Montagens
  // C (câmera e campo lado a lado), B (câmera grande) e D (captura do jogo): fundo azul com as janelas da câmera e da
  // captura vazadas (as fontes do OBS ficam embaixo do placar), escalações dos lados, campo do SofaScore em 16:9, QR, chat
  // e estatísticas. Sem montagem, cada peça usa a posição da cena. O alerta de doação (API) sai no mesmo desenho.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const BAR = 36;
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const fieldRect = (x, y, w) => rect(x, y, w, BAR + Math.round(w * 9 / 16) + 5);
  const PANEL_W = 340;
  const LAYOUTS = {
    C: { camera: rect(376, 130, 577, 361), field: fieldRect(967, 130, 577), qr: rect(376, 514, 330, 402), chat: rect(720, 514, 824, 402), stats: rect(376, 930, 1168, 126), bottom: 1056, alert: [550, 300] },
    B: { camera: rect(390, 122, 1140, 641), field: fieldRect(376, 782, 416), qr: rect(806, 782, 216, 274), chat: rect(1036, 782, 508, 274), bottom: 1056, alert: [550, 420] },
    D: { capture: rect(470, 122, 980, 551), camera: rect(376, 690, 449, 254), field: fieldRect(839, 690, 396), qr: rect(1249, 690, 295, 259), chat: rect(20, 966, 1880, 94), chatStrip: true, bottom: 950, alert: [550, 400] }
  };
  const layoutOf = live => (live && Object.prototype.hasOwnProperty.call(LAYOUTS, live.layout) ? live.layout : '');
  // Lugar de cada peça: o da montagem ou, sem ela, o da cena.
  function places(live = {}) {
    const name = layoutOf(live);
    if (name) return { name, ...LAYOUTS[name] };
    const n = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
    const part = key => live[key] || {};
    const size = n(part('qr').size, 216);
    return {
      name: '', field: fieldRect(n(part('field').x, 594), n(part('field').y, 548), n(part('field').width, 500)),
      qr: rect(n(part('qr').x, 1110), n(part('qr').y, 548), size, size + 60),
      chat: rect(n(part('chat').x, 36), n(part('chat').y, 880), n(part('chat').width, 1848), n(part('chat').height, 180)),
      alert: [n(part('alert').x, 960) - 410, n(part('alert').y, 300)], bottom: 1056
    };
  }
  // Fundo inteiro com as janelas vazadas (regra evenodd).
  const backdropPath = layout => `M0 0H1920V1080H0Z${[layout.camera, layout.capture].filter(Boolean).map(r => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}Z`).join('')}`;
  // Placar no meio, em cima: 155 × 128 no desenho dele (x 87, y 54).
  const BOARD_SCALE = 0.86;
  const boardPlacement = () => ({ x: 960 - BOARD_SCALE * (87 + 77.5), y: 8 - BOARD_SCALE * 54, scale: BOARD_SCALE });
  // Reservas: passo e letra para caber até o pé do painel.
  function benchRows(count, height) {
    const step = Math.min(44, height / Math.max(1, count));
    return { step, font: Math.max(12, Math.min(26, step * 0.92)) };
  }
  const STAT_KEYS = ['possession', 'shots', 'corners'];
  function statRows(game) {
    const P = (typeof window !== 'undefined' && window.Placar) || {};
    if (!P.model3StatSnapshot) return [];
    return STAT_KEYS.map(key => P.model3StatSnapshot(game, { key })).filter(Boolean).map(stat => ({ label: upper(stat.label).replace(' DE BOLA', ''), home: text(stat.home), away: text(stat.away) }));
  }
  const coachLine = coach => (text(coach) ? `TÉC. ${upper(coach)}` : '');

  window.PlacarSportvLiveRules = { LAYOUTS, layoutOf, places, backdropPath, boardPlacement, benchRows, statRows, coachLine, fieldRect, BAR };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ALERT_MS = 9000;
  const ALERT_OUT_MS = 500;
  const TRACKER_W = 620;
  const keys = {};
  const nodes = {};
  let root = null;
  let alertSeen = null;
  let alertTimers = [];

  const make = (className, parent, content) => {
    const node = document.createElement('div');
    node.className = className;
    if (content !== undefined) node.textContent = content;
    if (parent) parent.appendChild(node);
    return node;
  };
  const place = (node, r) => Object.assign(node.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  function squeeze(label, room) {
    label.style.transform = '';
    const width = label.scrollWidth;
    if (room > 0 && width > room) label.style.transform = `scaleX(${(room / width).toFixed(4)})`;
  }
  // Mede de novo quando a fonte do pacote chegar.
  function refit(node, fit) {
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (node.isConnected) fit(); });
    setTimeout(() => { if (node.isConnected) fit(); }, 500);
  }
  function teamStrip(game) {
    const teams = (game && game.teams) || {};
    const color = (side, fallback) => (/^#[0-9a-f]{6}$/i.test(text(teams[side] && teams[side].primary)) ? teams[side].primary : fallback);
    return `linear-gradient(90deg,${color('home', '#2dfcff')} 50%,${color('away', '#3c32e6')} 50%)`;
  }
  function drop(name) {
    if (nodes[name]) nodes[name].remove();
    delete nodes[name];
    delete keys[name];
  }
  // Peça refeita só quando a chave muda (campo e chat não recarregam a cada atualização).
  function piece(name, key, build) {
    if (keys[name] === key && nodes[name]) return nodes[name];
    drop(name);
    nodes[name] = build();
    keys[name] = key;
    return nodes[name];
  }
  function crestImage(parent, className, src) {
    if (!text(src)) return;
    const img = document.createElement('img');
    img.className = className;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; } else img.style.visibility = 'hidden';
    };
    img.src = src;
    parent.appendChild(img);
  }

  function backdrop(spot) {
    if (!spot.name) { drop('back'); return; }
    piece('back', spot.name, () => {
      const node = document.createElement('div');
      node.className = 'sptv-lv-back';
      node.style.clipPath = `path(evenodd,"${backdropPath(spot)}")`;
      root.prepend(node);
      ['camera', 'capture'].forEach(key => { const r = spot[key]; if (r) place(make('sptv-lv-under', node), rect(r.x, r.y + r.h, r.w, 5)); });
      return node;
    });
  }

  function marks(row, player, starter) {
    const box = make('sptv-lv-marks', row);
    if (starter && player.position === 'GK') make('is-gk', box, 'GOL');
    if (player.captain) make('is-cap', box, 'C');
    for (let i = 0; i < player.yellow; i += 1) make('is-yellow', box);
    if (player.red) make('is-red', box);
    if (player.inMinute) make('is-in', box, `▲ ${player.inMinute}`);
    if (player.outMinute) make('is-out', box, `▼ ${player.outMinute}`);
    if (player.ownGoals) make('is-own', box, player.ownGoals > 1 ? `GC ${player.ownGoals}` : 'GC');
    if (player.goals) make('is-goal', box, player.goals > 1 ? `GOL ${player.goals}` : 'GOL');
  }
  function playerRow(parent, className, player, starter) {
    const row = make(className, parent);
    make('sptv-lv-num', row, player.number);
    make('sptv-lv-text', make('sptv-lv-name', row), player.name);
    marks(row, player, starter);
    return row;
  }
  function panel(team, formation, bottom, still) {
    const left = team.side === 'home';
    const node = make(`sptv-lv-panel ${left ? 'is-left' : 'is-right'}${still ? ' is-still' : ''}`, root);
    const height = bottom - 24;
    Object.assign(node.style, { left: `${left ? 20 : 1900 - PANEL_W}px`, height: `${height}px` });
    const head = make('sptv-lv-head', node);
    crestImage(make('sptv-lv-crest', head), '', team.crest);
    const name = make('sptv-lv-text', make('sptv-lv-team', head), team.name || team.abbr);
    make('sptv-lv-cyan', node);
    const info = make('sptv-lv-info', node);
    const scheme = text(formation) ? make('sptv-lv-text', make('sptv-lv-form', info), formation) : null;
    const coach = make('sptv-lv-text', make('sptv-lv-coach', info), coachLine(team.coach));
    const rows = make('sptv-lv-rows', node);
    team.starters.slice(0, 11).forEach(player => playerRow(rows, `sptv-lv-row${player.red ? ' is-sent' : ''}`, player, true));
    const benchTop = 112 + 11 * 40 + 4;
    make('sptv-lv-bar is-bench', node, 'RESERVAS').style.top = `${benchTop}px`;
    const bench = make('sptv-lv-bench', node);
    const room = height - benchTop - 32;
    Object.assign(bench.style, { top: `${benchTop + 32}px`, height: `${room}px` });
    const size = benchRows(team.bench.length, room);
    team.bench.forEach(player => Object.assign(playerRow(bench, 'sptv-lv-sub', player, false).style, { height: `${size.step}px`, lineHeight: `${size.step}px`, fontSize: `${size.font}px` }));
    refit(node, () => {
      squeeze(name, PANEL_W - 100);
      if (scheme) squeeze(scheme, 74);
      squeeze(coach, PANEL_W - (text(formation) ? 104 : 20));
      node.querySelectorAll('.sptv-lv-name').forEach(box => squeeze(box.firstChild, box.clientWidth));
    });
    return node;
  }
  function panels(fixed, game, events, spot) {
    const R = window.PlacarFixedLineupRules;
    const on = Boolean(fixed.enabled && game && R);
    const view = on ? R.fixedLineupView(game, events) : null;
    ['home', 'away'].forEach(side => {
      const name = `panel-${side}`;
      if (!on || (['home', 'away'].includes(fixed.sides) && fixed.sides !== side)) { drop(name); return; }
      const { formation } = (game.lineups && game.lineups[side]) || {};
      const still = Boolean(nodes[name]);
      piece(name, JSON.stringify([view[side], formation, spot.bottom]), () => panel(view[side], formation, spot.bottom, still));
    });
  }

  function box(name, title, r) {
    const node = make(`sptv-lv-box is-${name}`, root);
    make('sptv-lv-bar', node, title);
    place(node, r);
    return node;
  }
  function field(module, game, spot) {
    if (!module.enabled) { drop('field'); return; }
    const W = window.PlacarLiveWidgetsRules;
    const id = W.trackerEventId(game && game.sofascore && game.sofascore.url);
    const ready = W.fieldReady(game);
    const r = spot.field;
    const node = piece('field', JSON.stringify([id, ready, r]), () => {
      const out = box('field', 'CAMPO AO VIVO', r);
      if (id && ready) make('sptv-lv-live', out, 'AO VIVO');
      const body = make('sptv-lv-body', out);
      body.style.height = `${r.h - BAR - 5}px`;
      if (id && ready) {
        // O campo da Sportradar é 620 × 349 (16:9): a escala leva ao quadro sem cortar nem achatar.
        const frame = document.createElement('iframe');
        frame.src = W.trackerUrl(id);
        frame.setAttribute('scrolling', 'no');
        Object.assign(frame.style, { width: `${TRACKER_W}px`, height: `${Math.round(TRACKER_W * 9 / 16)}px`, transform: `scale(${(r.w / TRACKER_W).toFixed(4)})` });
        body.appendChild(frame);
      } else make('sptv-lv-empty', body, id ? 'O campo entra quando o jogo começar' : 'Cole o link do jogo no SofaScore');
      make('sptv-lv-teams', out);
      return out;
    });
    node.querySelector('.sptv-lv-teams').style.background = teamStrip(game);
  }
  function qr(module, game, spot) {
    if (!module.enabled) { drop('qr'); return; }
    const r = spot.qr;
    const team = module.logo === 'home' || module.logo === 'away' ? (game && game.teams && game.teams[module.logo]) || {} : {};
    const caption = text(module.caption) || text(module.link).replace(/^https?:\/\/(www\.)?/i, '');
    piece('qr', JSON.stringify([r, module.link, module.title, module.accent, caption, team.crest || '']), () => {
      const out = box('qr', '', r);
      const title = make('sptv-lv-text', out.firstChild, upper(`${text(module.title) || 'APOIE NO'} ${text(module.accent) || 'PIX'}`));
      const body = make('sptv-lv-body', out);
      body.style.height = `${r.h - BAR}px`;
      const size = Math.min(r.w - 34, r.h - BAR - 62);
      const code = make('sptv-lv-code', body);
      Object.assign(code.style, { width: `${size}px`, height: `${size}px`, left: `${(r.w - size) / 2}px` });
      const matrix = window.PlacarLiveWidgetsRules.qrMatrix(module.link, Boolean(text(team.crest)));
      if (matrix) {
        const n = matrix.length + 4;
        code.innerHTML = `<svg viewBox="0 0 ${n} ${n}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path fill="#100c34" d="${matrix.flatMap((line, y) => line.map((dark, x) => (dark ? `M${x + 2} ${y + 2}h1v1h-1z` : ''))).join('')}"/></svg>`;
        crestImage(code, 'sptv-lv-logo', team.crest);
      } else make('sptv-lv-empty', code, 'Coloque o link da doação');
      const line = make('sptv-lv-caption', body);
      line.style.top = `${size + 14}px`;
      const label = make('sptv-lv-text', line, caption);
      refit(out, () => [title, label].forEach(node => squeeze(node, r.w - 20)));
      return out;
    });
  }
  function chat(module, fallbackUrl, spot) {
    if (!module.enabled) { drop('chat'); return; }
    const r = spot.chat;
    const url = [module.url, fallbackUrl].map(text).find(value => /^https?:\/\/[^\s]+$/i.test(value)) || '';
    piece('chat', JSON.stringify([r, url, Boolean(spot.chatStrip)]), () => {
      const out = box('chat', 'CHAT', r);
      out.classList.toggle('is-strip', Boolean(spot.chatStrip));
      const body = make('sptv-lv-body', out);
      if (!spot.chatStrip) body.style.height = `${r.h - BAR}px`;
      if (url) {
        const frame = document.createElement('iframe');
        frame.title = 'Chat da transmissão';
        frame.setAttribute('scrolling', 'no');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        frame.src = url;
        body.appendChild(frame);
      } else make('sptv-lv-empty', body, 'Coloque o link do chat');
      return out;
    });
  }
  function stats(module, game, spot) {
    const rows = module.enabled !== false && spot.stats ? statRows(game) : [];
    if (!rows.length) { drop('stats'); return; }
    const still = Boolean(nodes.stats);
    piece('stats', JSON.stringify([spot.stats, rows]), () => {
      const out = box('stats', 'ESTATÍSTICAS', spot.stats);
      out.classList.toggle('is-still', still);
      const body = make('sptv-lv-body', out);
      body.style.height = `${spot.stats.h - BAR}px`;
      rows.forEach(row => {
        const cell = make('sptv-lv-stat', body);
        make('is-value', cell, row.home);
        make('is-label', cell, row.label);
        make('is-value', cell, row.away);
      });
      return out;
    });
  }

  // Alerta da API do LivePix (ou do teste): só pedidos novos; a última vence.
  function alert(module, request, game, spot) {
    const id = Number(request && request.id) || 0;
    if (alertSeen === null) { alertSeen = id; return; }
    if (!id || id === alertSeen) return;
    alertSeen = id;
    if (!module.enabled || request.action !== 'show') return;
    alertTimers.forEach(clearTimeout);
    drop('alert');
    const node = make('sptv-lv-alert', root);
    nodes.alert = node;
    Object.assign(node.style, { left: `${spot.alert[0]}px`, top: `${spot.alert[1]}px` });
    make('sptv-lv-pix', node, 'PIX');
    const bar = make('sptv-lv-donation', node);
    make('is-title', bar, 'NOVA DOAÇÃO');
    make('is-amount', bar, window.PlacarLiveWidgetsRules.formatAmount(request.amount, request.currency));
    const body = make('sptv-lv-donor', node);
    const name = make('sptv-lv-text is-name', body, upper(request.name) || 'ANÔNIMO');
    make('is-message', body, text(request.message));
    make('sptv-lv-teams', node).style.background = teamStrip(game);
    refit(node, () => squeeze(name, 582));
    alertTimers = [setTimeout(() => node.classList.add('is-out'), ALERT_MS), setTimeout(() => { if (nodes.alert === node) drop('alert'); }, ALERT_MS + ALERT_OUT_MS)];
  }

  // live: modules.liveScene; fixed: modules.fixedLineup; game: o da escalação; liveGame: o do placar da cena.
  function update({ on = false, live = {}, fixed = {}, game = null, liveGame = null, events = [], donation = {}, chatUrl = '' } = {}) {
    root = document.getElementById('sportvLiveRoot');
    if (!root) return;
    if (!on) { Object.keys(nodes).forEach(drop); alertSeen = Number(donation.id) || 0; return; }
    const spot = places(live);
    backdrop(spot);
    panels(fixed, game, events, spot);
    field(live.field || {}, liveGame, spot);
    qr(live.qr || {}, liveGame, spot);
    chat(live.chat || {}, chatUrl, spot);
    stats(live.stats || {}, liveGame, spot);
    alert(live.alert || {}, donation, liveGame, spot);
  }
  // Escalação, tabela e rodada passam por cima da imagem: as peças saem da frente enquanto elas estão no ar.
  setInterval(() => {
    const busy = [window.PlacarSportvLineup, window.PlacarSportvTable, window.PlacarSportvRound].some(item => item && item.busy && item.busy());
    if (root) root.classList.toggle('is-away', busy);
  }, 200);

  window.PlacarSportvLive = { update };
})();
