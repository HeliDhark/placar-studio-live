(function () {
  'use strict';

  // Jogos da rodada do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-novos-1-jogos.png): um
  // jogo por vez no meio, o anterior e o próximo apagados dos lados. Movimentos medidos quadro a quadro no ar
  // (D:\2026-11-30 13-38-01.mp4: entrada 2,167, troca 10,867; 13-39-48.mp4: saída 25,167). Na troca toca o som.

  // ---- Regras puras (testadas) ----
  const DAYS = ['DOMINGO', 'SEGUNDA-FEIRA', 'TERÇA-FEIRA', 'QUARTA-FEIRA', 'QUINTA-FEIRA', 'SEXTA-FEIRA', 'SÁBADO'];
  const upper = value => String(value === undefined || value === null ? '' : value).trim().toLocaleUpperCase('pt-BR');
  const two = n => String(n).padStart(2, '0');
  // Dia do jogo visto de hoje: ONTEM, HOJE, AMANHÃ, o dia da semana (até 6 dias) ou a data.
  function dayLabel(startAt, nowMs) {
    if (!(Number(startAt) > 0)) return '';
    const start = new Date(Number(startAt) * 1000);
    const today = new Date(nowMs);
    const days = Math.round((Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    if (days === 0) return 'HOJE';
    if (days === 1) return 'AMANHÃ';
    if (days === -1) return 'ONTEM';
    return Math.abs(days) <= 6 ? DAYS[start.getDay()] : `${two(start.getDate())}/${two(start.getMonth() + 1)}`;
  }
  function sportvRoundView(catalog, liveRounds, competitionId, game, nowMs, logos = [], selection) {
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === competitionId);
    const live = (liveRounds || {})[competitionId] || {};
    const feed = selection ? window.PlacarRealGames.selectedRound(catalog, competition, live, selection)
      : live.feed && live.feed.enabled !== false && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
    const manual = !feed && window.Placar && window.Placar.resolveManualRound ? window.Placar.resolveManualRound(competition, live) : null;
    const list = feed ? feed.games : (manual ? manual.games : (Array.isArray(live.games) ? live.games : []));
    if (!competition || !list.length) return null;
    const teams = (catalog && catalog.teams) || [];
    const teamOf = (id, name, abbr) => { const found = id && teams.find(team => team.id === id); return { name: upper((found && found.name) || name || abbr), crest: (found && found.crest) || '', city: upper(found && found.city), stadium: upper(found && found.stadium) }; };
    const side = key => (game && game.teams && game.teams[key] && game.teams[key].catalogTeamId) || '';
    const match = (game && game.match) || {};
    const splitWhen = raw => {
      const text = upper(raw);
      if (!text) return { day: '', hour: '' };
      const m = text.match(/^(.*?)(?:\s*[·,\-–]\s*|\s+)(\d{1,2}[:H]\d{2})$/);
      if (m) return { day: m[1].trim(), hour: m[2].replace('H', ':') };
      return { day: text, hour: '' };
    };
    const cards = list.map((item, order) => {
      const home = teamOf(item.homeId, item.homeName, item.homeAbbr);
      const away = teamOf(item.awayId, item.awayName, item.awayAbbr);
      const mine = Boolean(item.homeId && item.homeId === side('home') && item.awayId === side('away') && (!selection || window.PlacarRealGames.broadcastEvent(game, item.eventId)));
      const status = item.status || 'pending';
      const start = Number(item.startAt) > 0 ? new Date(Number(item.startAt) * 1000) : null;
      const manualWhen = splitWhen(item.whenLabel);
      const day = dayLabel(item.startAt, nowMs) || manualWhen.day;
      const stadium = upper(item.stadium) || (mine ? upper(match.stadium) : '') || home.stadium;
      const city = upper(item.city) || (mine ? upper(match.city) : '') || home.city;
      return {
        order, startAt: Number(item.startAt) || 0, home, away,
        score: (status === 'live' || status === 'finished') && (!selection || (item.homeScore != null && item.awayScore != null)) ? [Number(item.homeScore) || 0, Number(item.awayScore) || 0] : null,
        when: status === 'postponed' ? 'ADIADO' : status === 'cancelled' ? 'CANCELADO' : status === 'live' ? 'AGORA' : status === 'finished' ? (day || 'ENCERRADO') : day,
        hour: status === 'pending' ? (start ? `${two(start.getHours())}:${two(start.getMinutes())}` : manualWhen.hour) : '',
        logos: mine && status !== 'finished' ? logos.slice(0, 2) : [],
        place: [stadium, city].filter(Boolean)
      };
    });
    // Ordem do dia e hora; sem horário fica no fim, na ordem em que veio.
    cards.sort((a, b) => (a.startAt || Infinity) - (b.startAt || Infinity) || a.order - b.order);
    const roundNum = (feed && feed.round) || (manual && manual.round) || 0;
    return { title: upper(competition.name).replace(/^CAMPEONATO BRASILEIRO/, 'BRASILEIRÃO'), round: [roundNum ? `${roundNum}ª RODADA` : '', upper(window.PlacarRoundNames ? window.PlacarRoundNames.roundNamePt(feed && feed.stage) : feed && feed.stage)].filter(Boolean).join(' · '), cards };
  }

  // ---- Movimentos (ms; medidos) ----
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [t1, v1] = points[i];
      if (t <= t1) { const [t0, v0] = points[i - 1]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
    }
    return points[points.length - 1][1];
  }
  const M = {
    scale: [[0, 0.3], [33, 0.387], [66, 0.49], [100, 0.59], [133, 0.667], [166, 0.72], [200, 0.764], [233, 0.808], [266, 0.83], [300, 0.862], [333, 0.893], [366, 0.906], [400, 0.925], [433, 0.937], [466, 0.95], [500, 0.962], [533, 0.975], [600, 0.987], [666, 0.996], [733, 1]],
    rows: [[0, 0.05], [33, 0.24], [66, 0.45], [100, 0.5], [133, 0.6], [166, 0.74], [200, 0.83], [233, 0.86], [266, 0.9], [300, 0.93], [333, 0.935], [366, 0.965], [433, 1]],
    alpha: [[0, 0], [33, 0.5], [66, 0.85], [100, 1]],
    text: [[85, 0], [100, 0.3], [133, 0.7], [160, 1]],
    band: [[250, 0], [266, 0.2], [300, 0.53], [333, 0.87], [366, 0.96], [400, 1]],
    bandText: [[285, 0], [333, 0.7], [380, 1]],
    score: [[290, 0], [333, 0.3], [366, 0.5], [433, 1]],
    place: [[510, 0], [533, 0.3], [566, 0.6], [600, 0.8], [633, 0.9], [666, 1]],
    head: [[225, 0], [233, 0.12], [266, 0.35], [300, 0.45], [333, 0.6], [366, 1]],
    headText: [[385, 0], [433, 1]],
    change: [[0, 0], [16, 0.007], [50, 0.022], [83, 0.074], [116, 0.156], [150, 0.289], [183, 0.422], [216, 0.526], [250, 0.615], [283, 0.685], [316, 0.738], [350, 0.783], [383, 0.813], [416, 0.843], [450, 0.873], [483, 0.895], [516, 0.914], [550, 0.933], [583, 0.948], [616, 0.96], [650, 0.97], [683, 0.978], [716, 0.985], [750, 0.989], [800, 0.994], [850, 1]],
    gone: [[90, 1], [120, 0.93], [150, 0.85], [183, 0.72], [216, 0.55], [250, 0.3], [270, 0]],
    outSide: [[66, 1], [100, 0.93], [133, 0.89], [167, 0.8], [200, 0.66], [233, 0.53], [267, 0.43], [300, 0.35], [333, 0.26], [367, 0.15], [400, 0]],
    outMain: [[133, 1], [167, 0.99], [233, 0.98], [300, 0.95], [333, 0.94], [367, 0.925], [400, 0.906], [433, 0.887], [467, 0.862], [500, 0.83], [533, 0.805], [567, 0.76], [600, 0.717], [667, 0.654], [700, 0.585], [733, 0.478], [767, 0.33], [800, 0.2], [833, 0.07], [850, 0]],
    outHead: [[10, 1], [45, 0]]
  };
  const ENTER_MS = 760;
  const CHANGE_MS = 850;
  const OUT_MS = 850;
  const SIDE = 0.845;
  // Próximo cartão: na primeira troca nasce logo; com um cartão saindo pela esquerda, espera ele sumir.
  const nextDelay = from => (from === 0 ? 160 : 560);
  // Cartões no ar no meio da troca de `from` para `to`: lugar (-1, 0, 1, com frações), escala própria e idade da abertura.
  function changeAt(t, from, to, count) {
    const k = track(M.change, t);
    const dir = to > from ? 1 : -1;
    const list = [];
    const add = (index, slot, extra = {}) => { if (index >= 0 && index < count) list.push({ index, slot, scale: 1, age: 99999, ...extra }); };
    const gone = track(M.gone, t);
    if (gone > 0) add(from - dir, -dir, { scale: gone });
    const born = t - nextDelay(dir > 0 ? from : count - 1 - from);
    if (born > 0) add(to + dir, dir, { age: born });
    add(from, -dir * k);
    add(to, dir * (1 - k));
    return list;
  }
  const restAt = (index, count) => [-1, 1, 0].map(slot => ({ index: index + slot, slot, scale: 1, age: 99999 })).filter(card => card.index >= 0 && card.index < count);

  window.PlacarSportvRoundRules = { sportvRoundView, dayLabel, changeAt, restAt, track, M, nextDelay, ENTER_MS, CHANGE_MS, OUT_MS };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const CENTER_X = 948;
  const SLOT = 440;
  const ANCHOR_Y = 586; // altura que não muda quando o cartão cresce ou encolhe
  const TOP = 306;
  const W = 476;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return node; };
  const now = () => performance.now();
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let el = null;
  let view = null;
  let index = 0;
  let from = 0;
  let start = 0;
  let changeStart = 0;
  let leaveStart = 0;
  let timer = 0;
  let raf = 0;
  let next = 0;
  let request = {};
  let context = null;
  let gameId = null;
  let memory = null;
  let frozen = null;
  let onChange = null;

  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; if (inner.scrollWidth > w) inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return node;
  }
  // Nome em uma linha; se passar muito, quebra em duas (como "RB / BRAGANTINO" no ar).
  function nameLabel(parent, name, x) {
    const width = W - x - 10;
    const words = name.split(' ');
    if (name.length > 13 && words.length > 1) {
      const cut = Math.max(1, words.length - 1);
      return [label(parent, 'sptv-rd-name', words.slice(0, cut).join(' '), x, 22, width, 36, 33), label(parent, 'sptv-rd-name', words.slice(cut).join(' '), x, 57, width, 36, 33)];
    }
    return [label(parent, 'sptv-rd-name', name, x, 0, width, 116, 33)];
  }
  function buildCard(data) {
    const card = { node: make('sptv-rd-card', el.node), data };
    card.rows = ['home', 'away'].map((key, i) => {
      const row = box(make('sptv-rd-row', card.node), 0, i * 118, W, 116);
      row.style.zIndex = String(2 - i);
      const crest = box(make('sptv-rd-crest', row), 0, 0, 104, 116);
      if (data[key].crest) {
        const img = make('', crest, 'img');
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => { if (/^https?:\/\//i.test(data[key].crest) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(data[key].crest); } else img.style.display = 'none'; };
        img.src = data[key].crest;
      }
      if (data.score) box(make('sptv-rd-scorebox', row), 104, 0, 66, 116);
      const score = data.score ? label(row, 'sptv-rd-score', String(data.score[i]), 116, 0, 48, 116, 46) : null;
      return { row, crest, score, names: nameLabel(row, data[key].name, data.score ? 182 : 126) };
    });
    card.bandHeight = data.logos.length ? 156 : 76;
    card.band = make('sptv-rd-band', card.node);
    const when = label(card.band, 'sptv-rd-when', '', 20, 6, 440, 64, 41);
    const span = when.firstChild;
    span.textContent = data.when ? `${data.when} ` : '';
    if (data.hour) make('', span, 'b').textContent = data.hour;
    data.logos.forEach((src, i) => { const img = make(`sptv-rd-logo${/premiere/.test(src) ? ' is-premiere' : ''}`, card.band, 'img'); img.src = src; img.style.left = `${20 + i * 160}px`; });
    card.placeHeight = data.place.length ? (data.place.length > 1 ? 111 : 66) : 0;
    card.place = make('sptv-rd-place', card.node);
    card.placeIn = box(make('sptv-rd-placein', card.place), 0, 5, W, 106);
    data.place.forEach((line, i) => label(card.placeIn, i === 0 && data.place.length > 1 ? 'sptv-rd-stadium' : 'sptv-rd-city', line, 20, data.place.length > 1 ? (i ? 50 : 8) : 8, 440, 46, i === 0 && data.place.length > 1 ? 34 : 33));
    card.shade = make('sptv-rd-shade', card.node);
    return card;
  }
  // Um cartão num instante: lugar (slot), escala própria e idade da abertura.
  function paintCard(card, { slot, scale, age, dim }) {
    const s = (1 - Math.min(1, Math.abs(slot)) * (1 - SIDE)) * scale * track(M.scale, age);
    const open = track(M.rows, age);
    const rowsTop = ((1 - open) * 232); // as linhas abrem de baixo para cima
    card.node.style.display = s > 0.01 ? '' : 'none';
    card.node.style.transform = `translate(${(CENTER_X + slot * SLOT - (W / 2) * s).toFixed(2)}px,${(ANCHOR_Y - (ANCHOR_Y - TOP) * s).toFixed(2)}px) scale(${s.toFixed(4)})`;
    card.node.style.opacity = track(M.alpha, age).toFixed(3);
    const text = track(M.text, age);
    card.rows.forEach((item, i) => {
      const y = rowsTop + i * 118;
      box(item.row, 0, y, W, Math.max(0, Math.min(116, 234 - y)));
      [...item.names, item.crest].forEach(node => { node.style.opacity = text.toFixed(3); });
      if (item.score) item.score.style.opacity = track(M.score, age).toFixed(3);
    });
    const band = card.bandHeight * track(M.band, age);
    box(card.band, 0, 236, W, band);
    card.band.style.setProperty('--t', track(M.bandText, age).toFixed(3));
    const place = card.placeHeight * track(M.place, age);
    box(card.place, 0, 236 + band, W, place);
    card.placeIn.style.transform = `translateY(${(place - card.placeHeight).toFixed(1)}px)`;
    const bottom = 236 + band + place;
    box(card.shade, 0, rowsTop, W, bottom - rowsTop);
    card.shade.style.opacity = Math.min(1, Math.abs(dim === undefined ? slot : dim)).toFixed(3);
    card.node.style.zIndex = String(Math.round(20 - Math.abs(slot) * 10));
  }
  function cardOf(i) { if (!el.cards.has(i)) el.cards.set(i, buildCard(view.cards[i])); return el.cards.get(i); }
  function frame() {
    if (!el) return;
    const at = now();
    const t = frozen ? frozen.t : at - start;
    const out = frozen ? frozen.out : leaveStart ? at - leaveStart : -1;
    const passed = frozen ? frozen.change : changeStart ? at - changeStart : -1;
    if (!frozen && out >= OUT_MS) { end(); return; }
    let list = restAt(index, view.cards.length);
    if (passed >= 0 && passed < CHANGE_MS + 1300) list = changeAt(passed, from, index, view.cards.length);
    else if (passed >= 0 && !frozen) { changeStart = 0; for (const key of [...el.cards.keys()]) if (!list.some(card => card.index === key)) { el.cards.get(key).node.remove(); el.cards.delete(key); } }
    for (const [key, card] of el.cards) if (!list.some(entry => entry.index === key)) card.node.style.display = 'none';
    list.forEach(entry => {
      const leave = out >= 0 ? track(Math.abs(entry.slot) > 0.5 ? M.outSide : M.outMain, out) : 1;
      paintCard(cardOf(entry.index), { ...entry, scale: entry.scale * leave, age: Math.min(entry.age, t) });
    });
    const head = track(M.head, t) * (out >= 0 ? (track(M.outHead, out) > 0 ? 1 : 0) : 1);
    box(el.head, 286, 94 + 55 * (1 - head), 1336, 110 * head);
    el.head.style.opacity = out >= 0 ? track(M.outHead, out).toFixed(3) : '1';
    el.headIn.style.opacity = track(M.headText, t).toFixed(3);
    el.node.style.visibility = t < 0 ? 'hidden' : '';
  }
  // O tempo manda (o navegador pode parar de pedir quadros).
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const moving = () => leaveStart || changeStart || now() - start < ENTER_MS + 100;
    const step = () => { if (!el) return; frame(); if (el && moving()) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el) clearInterval(timer); else if (moving()) frame(); }, 100);
  }
  function schedule(wait) {
    clearTimeout(next);
    const last = index >= view.cards.length - 1;
    if (last && request.fixed) return;
    next = setTimeout(() => { if (last) hide(true); else go(index + 1); }, wait + Math.max(1, Number(request.seconds) || 8) * 1000);
  }
  function go(target) {
    if (!el || leaveStart || target < 0 || target >= view.cards.length || target === index) return;
    from = index;
    index = target;
    changeStart = now();
    if (window.PlacarSportvSound) window.PlacarSportvSound.play();
    schedule(CHANGE_MS);
    loop();
  }
  function end() {
    clearTimeout(next);
    clearInterval(timer);
    cancelAnimationFrame(raf);
    const was = Boolean(el);
    if (el) el.node.remove();
    el = null;
    view = null;
    frozen = null;
    leaveStart = 0;
    changeStart = 0;
    if (was && onChange) onChange();
  }
  function hide(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    if (leaveStart) return;
    clearTimeout(next);
    leaveStart = now();
    // Saída com o mesmo som da troca, no volume cheio (pedido do operador).
    if (window.PlacarSportvSound) window.PlacarSportvSound.play();
    loop();
  }
  const read = (game, state) => sportvRoundView(state.catalog, state.liveRounds, request.competitionId || (game.match && game.match.catalogCompetitionId) || '', game, Date.now(), state.logos || [], request.upcoming || request.calendarRound);
  function build() {
    const root = document.getElementById('sportvRoundRoot');
    if (!root) return false;
    if (el) el.node.remove();
    el = { node: make('sptv-rd', root), cards: new Map() };
    el.head = make('sptv-rd-head', el.node);
    el.headIn = box(make('sptv-rd-headin', el.head), 0, 0, 1336, 110);
    label(el.headIn, 'sptv-rd-title', view.title, 20, view.round ? 16 : 32, 1290, 46, 42);
    if (view.round) label(el.headIn, 'sptv-rd-round', view.round, 20, 58, 1290, 40, 34);
    return true;
  }
  function show(game, state, still) {
    const fresh = read(game, state);
    if (!fresh) return;
    view = fresh;
    index = 0;
    from = 0;
    changeStart = 0;
    leaveStart = 0;
    gameId = game.id;
    if (!build()) { view = null; return; }
    const wait = still || !state.covered ? 0 : 450;
    start = still ? now() - ENTER_MS - 200 : now() + wait;
    schedule(still ? 0 : ENTER_MS + wait);
    frame();
    loop();
    if (onChange) onChange();
  }

  // Cada atualização do overlay. state: { active, blocked, covered, catalog, liveRounds, logos, onChange }
  function update(nextRequest, game, state) {
    onChange = state.onChange || onChange;
    if (!state.active || !game) { memory = Number((nextRequest || {}).id) || 0; if (el) end(); return; }
    if (el && (game.id !== gameId || state.blocked)) end();
    if (state.defer && !el) return;
    const step = window.PlacarSportvTableRules.tableStep(memory, nextRequest, state.blocked);
    memory = step.memory;
    if (step.action === 'hide') hide(true);
    else if (step.action) { request = nextRequest; show(game, state, step.action === 'still'); }
    else if (el && !leaveStart && !changeStart) {
      // Placar novo com a tela no ar: troca os dados parada, no mesmo jogo.
      const fresh = read(game, state);
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(view)) {
        view = fresh;
        index = Math.min(index, view.cards.length - 1);
        for (const card of el.cards.values()) card.node.remove();
        el.cards.clear();
        frame();
      }
    }
  }

  window.PlacarSportvRound = {
    update, hide,
    busy: () => Boolean(el),
    page: step => go(index + (Number(step) < 0 ? -1 : 1)),
    freeze: (t, change = -1, out = -1) => { frozen = t === null ? null : { t, change, out }; if (frozen && change >= 0) { from = 0; index = 1; } frame(); if (t === null) loop(); },
    debug: () => ({ on: Boolean(el), index, total: view ? view.cards.length : 0, leaving: Boolean(leaveStart) })
  };
})();
