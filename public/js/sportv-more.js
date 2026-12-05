(function () {
  'use strict';

  // Peças do Modelo SporTV sem referência no ar (mockups imagens-sportv/mockups/sportv-resto-1-gcs.png e -2-telas.png): melhor em
  // campo, público, enquete, promo, próximos jogos, artilharia no canto e contagem regressiva, uma de cada vez; e, por conta
  // própria, os pênaltis (desenho do pacote), o letreiro dos outros jogos e o aviso de mudança de posição. A entrada usa a curva
  // da lista de reservas da escalação; a saída é a das faixas (desce e some).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const teamOf = (game, side) => (game && game.teams && game.teams[side]) || {};
  const kicked = value => value === true || value === false;
  // Vencedor de uma série: na de 5, quando o outro não alcança mais; nas alternadas, a dupla completa com resultados diferentes.
  function roundWinner(round, sudden) {
    const home = (round && round.home) || [];
    const away = (round && round.away) || [];
    if (sudden) {
      for (let i = 0; i < Math.max(home.length, away.length); i += 1) if (kicked(home[i]) && kicked(away[i]) && home[i] !== away[i]) return home[i] ? 'home' : 'away';
      return '';
    }
    const hits = list => list.filter(value => value === true).length;
    const left = list => Math.max(0, 5 - list.filter(kicked).length);
    if (hits(home) > hits(away) + left(away)) return 'home';
    if (hits(away) > hits(home) + left(home)) return 'away';
    return '';
  }
  // Disputa de pênaltis: bolinhas da série no ar, total de cada lado e o vencedor (se já decidiu).
  function penaltiesView(game) {
    const match = (game && game.match) || {};
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [{ id: '', home: [], away: [] }];
    const index = Math.max(0, rounds.findIndex(round => round.id === penalties.activeRoundId));
    const active = rounds[index];
    const total = side => rounds.reduce((sum, round) => sum + ((round && round[side]) || []).filter(value => value === true).length, 0);
    const slots = index > 0 ? 1 : Math.max(5, (active.home || []).length, (active.away || []).length);
    const marks = side => Array.from({ length: Math.min(slots, 8) }, (_, i) => { const list = (active[side] || []).slice(Math.max(0, (active[side] || []).length - 8)); return kicked(list[i]) ? list[i] : null; });
    const side = key => ({ name: upper(teamOf(game, key).name) || upper(teamOf(game, key).abbr), crest: text(teamOf(game, key).crest), score: Math.max(0, Math.floor(Number(match[key === 'home' ? 'scoreHome' : 'scoreAway']) || 0)), total: total(key), marks: marks(key) });
    const winner = roundWinner(active, index > 0);
    const started = total('home') + total('away') > 0 || rounds.some(round => ['home', 'away'].some(key => ((round && round[key]) || []).some(kicked)));
    // Só na fase de pênaltis: "fim de jogo" nunca se mistura com a disputa.
    return { on: match.period === 'PENALTY_WAIT' || match.period === 'PENALTIES', home: side('home'), away: side('away'), winner, started };
  }
  function motmPiece(game, request) {
    const view = window.PlacarGeoMotmVenueRules.motmView(game, request);
    return view ? { kind: 'motm', name: view.name, team: [view.team, view.position].filter(Boolean).join(' - '), stats: view.stats, rating: view.rating, crest: view.crest, photo: view.photo } : null;
  }
  function crowdPiece(request, game) {
    const snap = window.PlacarTvTextsRules.crowdSnapshot(request);
    return snap ? { kind: 'crowd', title: snap.title, number: window.PlacarTvTextsRules.thousands(snap.total), line: snap.line || upper(game && game.match && game.match.stadium) } : null;
  }
  const pollPiece = request => { const snap = window.PlacarTvTextsRules.pollSnapshot(request); return snap ? { kind: 'poll', ...snap } : null; };
  const promoPiece = request => { const snap = window.PlacarTvPromoRules.promoSnapshot(request); return snap.title || snap.logo ? { kind: 'promo', ...snap } : null; };
  function nextPiece(request, catalog, page = 0) {
    const snap = window.PlacarTvNextRules.nextSnapshot(request, catalog, 16);
    const allGames = snap.games.map(item => ({ home: item.home, away: item.away, when: item.when || snap.when, ...(item.place ? { place: item.place } : {}) }));
    if (!allGames.length) return null;
    const perPage = Number(request && request.perPage) === 3 ? 3 : Number(request && request.perPage) === 4 ? 4 : (allGames.length > 4 ? 3 : 4);
    const pages = Math.max(1, Math.ceil(allGames.length / perPage));
    const safePage = ((Math.floor(Number(page) || 0) % pages) + pages) % pages;
    const games = allGames.slice(safePage * perPage, safePage * perPage + perPage);
    return { kind: 'next', title: snap.title, games, allGames, perPage, page: safePage, pages };
  }
  function scorersPiece(request, game, catalog) {
    if (request.kind !== 'corner') return null;
    const view = window.PlacarGeoScorersRules.scorersView(game, catalog, request);
    return view ? { kind: 'corner', title: view.title.replace('ARTILHARIA · CAMPEONATO BRASILEIRO', 'ARTILHARIA · BRASILEIRÃO'), players: view.players.map(item => ({ position: item.position, name: item.name, crest: item.crest, goals: item.goals })) } : null;
  }
  function countdownPiece(request, game, now) {
    const C = window.PlacarGeoCountdownRules;
    const endsAt = Number(request.endsAt) || C.kickoffAt((game && game.match) || {}, now);
    return endsAt > now ? { kind: 'countdown', endsAt, full: !request.pos || request.pos === 'center', pos: request.pos || 'center', size: request.size || 'large', ...C.countdownView(game) } : null;
  }
  function positionPiece(snapshot) {
    const rows = snapshot && snapshot.pages && snapshot.pages[0] ? snapshot.pages[0].slice(0, 4) : [];
    return rows.length ? { kind: 'position', rows: rows.map(row => ({ position: row.position, name: text(row.name) || text(row.abbr), p: row.p, delta: Math.sign(Number(row.delta) || 0), color: window.PlacarSportvTableRules.zoneColor(row.color, snapshot.zones) })) } : null;
  }
  const glide = t => (t <= 0 ? 0 : t >= 900 ? 1 : (1 - Math.exp(-t / 135)) / (1 - Math.exp(-900 / 135)));

  window.PlacarSportvMoreRules = { penaltiesView, roundWinner, motmPiece, crowdPiece, pollPiece, promoPiece, nextPiece, scorersPiece, countdownPiece, positionPiece, glide };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const OUT_MS = 290;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return node; };
  const now = () => performance.now();
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; inner.style.transformOrigin = ''; if (inner.scrollWidth > w) { inner.style.transformOrigin = '0 50%'; inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; } };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    return node;
  }
  function picture(parent, src, x, y, w, h, className = 'sptv-mo-img') {
    const img = box(make(className, parent, 'img'), x, y, w, h);
    img.referrerPolicy = 'no-referrer';
    if (!src) { img.style.display = 'none'; return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.display = 'none'; };
    img.src = src;
    return img;
  }
  const root = () => document.getElementById('sportvMoreRoot');
  // Bloco que abre da esquerda (ou de baixo) no instante `at`.
  const block = (el, className, x, y, w, h, at = 0, from = 'left') => { const node = box(make(className, el.node), x, y, w, h); el.blocks.push({ node, at, from }); return node; };

  const BUILD = {
    motm(el, v) {
      const photo = Boolean(v.photo);
      label(block(el, 'sptv-mo-cyan', 90, 760, 620, 60), 'sptv-mo-it is-ink', 'MELHOR EM CAMPO', 24, 0, 440, 60, 42);
      if (v.rating) label(block(el, 'sptv-mo-navy', 620, 760, 90, 60, 240), 'sptv-mo-pop is-cyan is-center', v.rating.replace('.', ','), 0, 0, 90, 60, 36);
      const main = block(el, 'sptv-mo-navy', 90, 820, 620, 190, 90);
      const tile = box(make('sptv-mo-tile', main), 0, 0, 190, 190);
      picture(tile, photo ? v.photo : v.crest, photo ? 0 : 20, photo ? 0 : 20, photo ? 190 : 150, photo ? 190 : 150, photo ? 'sptv-mo-photo' : 'sptv-mo-img');
      label(main, 'sptv-mo-black', v.name, 214, 18, 390, 70, 60);
      label(main, 'sptv-mo-fine is-cyan', v.team, 214, 86, 390, 46, 36);
      label(main, 'sptv-mo-medium', v.stats, 214, 134, 390, 44, 25);
    },
    crowd(el, v) {
      label(block(el, 'sptv-mo-deep', 765, 830, 391, 56, 150, 'bottom'), 'sptv-mo-medium is-center', v.title, 10, 0, 371, 56, 30);
      const main = block(el, 'sptv-mo-bright', 712, 886, 497, 120);
      label(main, 'sptv-mo-it is-ink is-center', v.number, 10, 0, 477, 84, 76);
      label(main, 'sptv-mo-fine is-ink is-center', v.line, 10, 78, 477, 36, 30);
    },
    poll(el, v) {
      const rows = v.options.length;
      const top = 1026 - (84 + rows * 70);
      label(block(el, 'sptv-mo-cyan', 90, top - 66, 640, 66), 'sptv-mo-it is-ink', 'ENQUETE', 24, 0, 590, 66, 44);
      const main = block(el, 'sptv-mo-navy', 90, top, 640, 84 + rows * 70, 90);
      label(main, 'sptv-mo-pop', v.question, 24, 10, 590, 60, 34);
      v.options.forEach((option, i) => {
        const line = box(make('sptv-mo-option', main), 24, 80 + i * 70, 592, 58);
        const bar = box(make(`sptv-mo-bar${option.win ? ' is-win' : ''}`, line), 0, 0, 0, 58);
        el.bars.push({ node: bar, width: 592 * Math.max(0, Math.min(100, option.value)) / 100, at: 250 + i * 90 });
        label(line, 'sptv-mo-it', option.label, 18, 0, 420, 58, 38);
        label(line, 'sptv-mo-pop is-cyan is-right', option.text, 440, 0, 136, 58, 34);
      });
      if (v.qr) {
        const qr = block(el, 'sptv-mo-tile', 744, top - 66, 240, 290, 200);
        picture(qr, v.qr, 15, 15, 210, 210);
        label(qr, 'sptv-mo-it is-ink is-center', v.qrText, 8, 232, 224, 50, 32);
      }
    },
    promo(el, v) {
      const hasLogo = Boolean(v.logo);
      if (hasLogo) picture(block(el, 'sptv-mo-tile', 1290, 600, 560, 190), v.logo, 20, 15, 520, 160);
      label(block(el, 'sptv-mo-cyan', 1290, 800, 560, 60, 60), 'sptv-mo-it is-ink', 'NÃO PERCA', 24, 0, 510, 60, 42);
      const main = block(el, 'sptv-mo-navy', 1290, 860, 560, 130, 120);
      label(main, 'sptv-mo-black', v.title, 24, 12, 510, 60, 50);
      label(main, 'sptv-mo-fine is-cyan', v.line, 24, 70, 510, 46, 40);
    },
    next(el, v) {
      const hasPlace = v.games.some(item => item.place);
      const cardTop = hasPlace ? 889 : 903;
      const cardH = hasPlace ? 146 : 118;
      box(make('sptv-mo-foot', block(el, '', 0, 822, 1920, 258, 0, 'bottom')), 0, 0, 1920, 258);
      const head = block(el, 'sptv-mo-white is-round', 120, cardTop, 308, cardH, 160);
      label(box(make('sptv-mo-blue', head), 0, 0, 308, 50), 'sptv-mo-it is-center', v.pages > 1 ? `PRÓXIMOS JOGOS · ${v.page + 1}/${v.pages}` : 'PRÓXIMOS JOGOS', 6, 0, 296, 50, 34);
      label(head, 'sptv-mo-pop is-ink is-center', v.title, 10, 50, 288, cardH - 54, 28);
      const width = Math.min(418, (1800 - 324 - 14 * (v.games.length - 1)) / v.games.length);
      v.games.forEach((item, i) => {
        const card = block(el, 'sptv-mo-white is-round', 444 + i * (width + 14), cardTop, width, cardH, 230 + i * 70);
        picture(card, item.home.crest, 14, 6, 50, 50);
        label(card, 'sptv-mo-pop is-ink', item.home.name, 76, 4, width - 86, 56, 26);
        const tag = item.when ? 138 : 0;
        if (tag) label(box(make('sptv-mo-blue is-round', card), 8, 66, 138, 46), 'sptv-mo-it is-center', item.when, 4, 0, 130, 46, 28);
        picture(card, item.away.crest, tag + 20, 62, 48, 48);
        label(card, 'sptv-mo-pop is-ink', item.away.name, tag + 78, 58, width - tag - 86, 56, 24);
        if (hasPlace) label(box(make('sptv-mo-light', card), 0, 118, width, 28), 'sptv-mo-it is-ink is-center', item.place || '', 10, 0, width - 20, 28, 20);
      });
    },
    corner(el, v) {
      const top = 1020 - v.players.length * 60;
      label(block(el, 'sptv-mo-cyan', 90, top - 58, 560, 58), 'sptv-mo-it is-ink', v.title, 20, 0, 520, 58, 36);
      v.players.forEach((player, i) => {
        const line = block(el, i % 2 ? 'sptv-mo-row' : 'sptv-mo-row is-alt', 90, top + i * 60, 560, 60, 80 + i * 50);
        label(line, 'sptv-mo-reg is-cyan is-center', `${player.position}º`, 10, 0, 60, 60, 32);
        picture(line, player.crest, 78, 7, 46, 46);
        label(line, 'sptv-mo-it', player.name, 138, 0, 330, 60, 34);
        label(line, 'sptv-mo-pop is-right', String(player.goals), 470, 0, 70, 60, 34);
      });
    },
    position(el, v) {
      label(block(el, 'sptv-mo-navy', 89, 138, 420, 46), 'sptv-mo-it is-cyan', 'CLASSIFICAÇÃO AO VIVO', 16, 0, 390, 46, 32);
      v.rows.forEach((row, i) => {
        const line = block(el, 'sptv-mo-white', 89, 188 + i * 48, 420, 44, 80 + i * 60);
        label(box(make('sptv-mo-navy', line), 0, 0, 56, 44), 'sptv-mo-pop is-center', String(row.position), 0, 0, 56, 44, 28).style.color = row.color;
        label(line, 'sptv-mo-pop is-ink', row.name, 74, 0, 220, 44, 27);
        if (row.delta) box(make(`sptv-tb-delta ${row.delta > 0 ? 'is-up' : 'is-down'}`, line), 300, 14, 20, 16);
        label(box(make('sptv-mo-bright', line), 340, 0, 80, 44), 'sptv-mo-pop is-ink is-center', String(row.p), 0, 0, 80, 44, 28);
      });
    },
    countdown(el, v) {
      if (v.full) {
        const scene = block(el, 'sptv-mo-scene', 0, 0, 1920, 1080, 0, 'fade');
        [['', 0, 0, 960, 1080, '#0a0548'], ['', 960, 820, 960, 260, '#0a0548'], ['', 0, 820, 960, 260, '#5a10c0']].forEach(([c, x, y, w, h, color]) => { box(make(c, scene), x, y, w, h).style.background = color; });
        picture(scene, v.home.crest, 190, 190, 440, 440);
        picture(scene, v.away.crest, 1290, 190, 440, 440);
        label(scene, 'sptv-mo-pop is-cyan is-center', 'x', 860, 320, 200, 180, 150);
        label(scene, 'sptv-mo-big is-center', `${v.home.name}  x  ${v.away.name}`, 80, 660, 1760, 120, 96);
        el.clock = label(scene, 'sptv-mo-big is-cyan is-center', '', 40, 830, 880, 240, 220);
        label(scene, 'sptv-mo-it is-center', 'A BOLA ROLA EM INSTANTES', 1000, 866, 880, 80, 60);
        label(scene, 'sptv-mo-fine is-cyan is-center', v.foot, 1000, 950, 880, 60, 38);
        return;
      }
      const scale = { large: 1, medium: 0.8, small: 0.62 }[v.size] || 1;
      const [x, y, origin] = { top: [960 - 260 * scale, 40, '0 0'], topLeft: [89, 60, '0 0'], bottomLeft: [89, 1020 - 150 * scale, '0 0'] }[v.pos] || [700, 460, '0 0'];
      const card = block(el, '', x, y, 520, 150);
      Object.assign(card.style, { transform: `scale(${scale})`, transformOrigin: origin });
      label(box(make('sptv-mo-cyan', card), 0, 0, 520, 46), 'sptv-mo-it is-ink is-center', 'COMEÇA EM', 10, 0, 500, 46, 34);
      const main = box(make('sptv-mo-navy', card), 0, 46, 520, 104);
      picture(main, v.home.crest, 18, 12, 80, 80);
      picture(main, v.away.crest, 422, 12, 80, 80);
      el.clock = label(main, 'sptv-mo-big is-cyan is-center', '', 110, 0, 300, 104, 96);
    }
  };

  let current = null; // { view, el, start, leaveAt, until }
  let pendingPiece = null;
  let raf = 0;
  let timer = 0;
  let gameId = null;
  let onChange = null;

  function paint(piece, t, out) {
    piece.el.blocks.forEach(({ node, at, from }) => {
      const k = glide(t - at);
      if (from === 'fade') { node.style.opacity = k.toFixed(3); return; }
      node.style.clipPath = k >= 1 ? '' : from === 'bottom' ? `inset(${((1 - k) * 100).toFixed(2)}% 0 0 0)` : `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`;
    });
    piece.el.bars.forEach(({ node, width, at }) => { node.style.width = `${(width * glide(t - at)).toFixed(1)}px`; });
    const k = out < 0 ? 0 : Math.min(1, out / OUT_MS);
    piece.el.node.style.transform = k ? `translateY(${(240 * k * k * k).toFixed(1)}px)` : '';
    piece.el.node.style.opacity = k > 0.6 ? (1 - (k - 0.6) / 0.4).toFixed(3) : '1';
    if (piece.el.clock) {
      const left = piece.view.endsAt - Date.now();
      piece.el.clock.firstChild.textContent = window.PlacarGeoCountdownRules.formatCountdown(left);
      if (left <= 0 && piece.leaveAt === null) leave(null);
    }
  }
  function frame() {
    if (!current) return;
    const at = now();
    const out = current.leaveAt === null ? -1 : at - current.leaveAt;
    if (out >= OUT_MS) { const then = pendingPiece; end(); pendingPiece = null; if (then) then(); return; }
    if (current.until && at >= current.until && current.leaveAt === null) leave(null);
    paint(current, at - current.start, out);
  }
  const moving = () => current && (current.leaveAt !== null || now() - current.start < 1700);
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!current) return; frame(); if (moving()) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!current) clearInterval(timer); else frame(); }, 120);
  }
  function end() {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    const full = Boolean(current && current.view.kind === 'countdown');
    if (current) current.el.node.remove();
    current = null;
    if (full && onChange) onChange();
  }
  function leave(then) {
    if (!current) { if (then) then(); return; }
    pendingPiece = then || pendingPiece;
    if (current.leaveAt === null) { current.leaveAt = now(); loop(); }
  }
  function show(view, request, source, game, still) {
    const begin = () => {
      const parent = root();
      if (!parent) return;
      if (window.PlacarSportvTexts && window.PlacarSportvTexts.dismiss && !['position', 'promo'].includes(view.kind)) window.PlacarSportvTexts.dismiss();
      const el = { node: make(`sptv-mo is-${view.kind}`, parent), blocks: [], bars: [], clock: null };
      BUILD[view.kind](el, view);
      gameId = game.id;
      const start = now() - (still ? 3000 : 0);
      current = { view, el, start, leaveAt: null, until: request.fixed || view.kind === 'countdown' ? 0 : now() + 900 + Math.max(1, Number(request.seconds) || 10) * 1000, source };
      frame();
      loop();
      if (view.kind === 'countdown' && onChange) onChange();
    };
    if (current) leave(begin); else begin();
  }

  // ---- Pênaltis (pacote: 390–1528, 769–986) ----
  let pen = null; // { node, start, leaveAt, key, dots }
  let penTimer = 0;
  function buildPenalties(view) {
    const node = make('sptv-pen', root());
    label(box(make('sptv-mo-cyan', node), 896, 769, 124, 56), 'sptv-mo-it is-ink is-center', 'PÊNALTIS', 4, 0, 116, 56, 36);
    const top = box(make('sptv-mo-light', node), 390, 825, 1138, 78);
    const clip = [box(make('sptv-mo-clip', top), 0, 0, 74, 78), box(make('sptv-mo-clip', top), 1064, 0, 74, 78)];
    picture(clip[0], view.home.crest, -18, -6, 90, 90);
    picture(clip[1], view.away.crest, 2, -6, 90, 90);
    label(top, 'sptv-mo-pop is-ink is-right', view.home.name, 92, 0, 410, 78, 36);
    label(top, 'sptv-mo-pop is-ink', view.away.name, 640, 0, 400, 78, 36);
    const low = box(make('sptv-mo-navy', node), 390, 909, 1138, 78);
    [[top, view.home.score, view.away.score], [low, view.home.total, view.away.total]].forEach(([parent, a, b]) => {
      label(box(make('sptv-mo-white', parent), 516, 0, 36, 78), 'sptv-mo-pop is-ink is-center', String(a), 0, 0, 36, 78, 36);
      label(box(make('sptv-mo-navy', parent), 552, 0, 34, 78), 'sptv-mo-pop is-cyan is-center', 'x', 0, 0, 34, 76, 34);
      label(box(make('sptv-mo-white', parent), 586, 0, 36, 78), 'sptv-mo-pop is-ink is-center', String(b), 0, 0, 36, 78, 36);
    });
    ['home', 'away'].forEach(side => {
      const marks = view[side].marks;
      const step = Math.min(97, 485 / marks.length);
      // Visitante espelha o mandante: as bolinhas terminam na borda direita (com 1 só, nas alternadas, ela fica na
      // direita; antes ia para o começo da metade, colada no placar). Com 5, dá o mesmo lugar de antes.
      const at = i => (side === 'home' ? 33 + i * step : 1060 - (marks.length - 1 - i) * step);
      marks.forEach((mark, i) => { box(make(`sptv-pen-dot${mark === true ? ' is-in' : mark === false ? ' is-out' : ''}`, low), at(i), 17, 45, 45).textContent = mark === false ? '×' : ''; });
      if (view.winner === side) box(make('sptv-mo-bright', low), side === 'home' ? 0 : 622, 72, 516, 6);
    });
    return node;
  }
  function paintPenalties() {
    if (!pen) return;
    const at = now();
    const k = glide(at - pen.start);
    const out = pen.leaveAt === null ? 0 : Math.min(1, (at - pen.leaveAt) / 320);
    const side = (1 - Math.min(k, 1 - out * out)) * 50;
    pen.node.style.clipPath = side > 0.05 ? `inset(0 ${side.toFixed(2)}%)` : '';
    if (out >= 1) { pen.node.remove(); pen = null; clearInterval(penTimer); if (onChange) onChange(); return; }
    if (pen.leaveAt !== null || at - pen.start < 1000) requestAnimationFrame(paintPenalties);
  }
  function penalties(game, active) {
    const view = active && game ? penaltiesView(game) : null;
    if (!view || !view.on) {
      if (pen && !active) { pen.node.remove(); pen = null; }
      else if (pen && pen.leaveAt === null) { pen.leaveAt = now(); clearInterval(penTimer); penTimer = setInterval(paintPenalties, 100); paintPenalties(); }
      return;
    }
    const key = JSON.stringify([game.id, view]);
    if (pen && pen.key === key && pen.leaveAt === null) return;
    const fresh = !pen || pen.leaveAt !== null;
    if (pen) pen.node.remove();
    if (!root()) return;
    pen = { node: buildPenalties(view), start: fresh ? now() : now() - 2000, leaveAt: null, key };
    clearInterval(penTimer);
    if (fresh) { penTimer = setInterval(() => { if (!pen || now() - pen.start > 1100) clearInterval(penTimer); paintPenalties(); }, 100); if (onChange) setTimeout(onChange, 0); }
    paintPenalties();
  }

  // ---- Letreiro dos outros jogos (pé da tela) ----
  let ticker = null; // { node, strip, key, x, width, last, scores }
  function tickerStep() {
    if (!ticker) return;
    const at = now();
    ticker.x -= (Math.min(200, at - ticker.last) / 1000) * 90;
    ticker.last = at;
    if (ticker.x < -ticker.width) ticker.x += ticker.width;
    ticker.strip.style.transform = `translate3d(${ticker.x.toFixed(2)}px,0,0)`;
    ticker.raf = requestAnimationFrame(tickerStep);
  }
  function fillTicker(view) {
    ticker.strip.textContent = '';
    const copy = () => view.games.forEach(item => {
      const part = make('sptv-tk-game', ticker.strip, 'span');
      const score = make(item.goal ? 'is-goal' : '', part, 'b');
      score.textContent = item.status === 'live' || item.status === 'finished' ? `${item.home.abbr} ${item.homeScore} x ${item.awayScore} ${item.away.abbr}` : `${item.home.abbr} x ${item.away.abbr}`;
      part.append(` ${item.goal ? 'GOL!' : item.tag}`);
      make('sptv-tk-sep', ticker.strip, 'i').textContent = '/';
    });
    copy();
    ticker.width = Math.max(1, ticker.strip.scrollWidth);
    for (let i = 0; i < Math.ceil(1800 / ticker.width); i += 1) copy();
  }
  function tickerUpdate(request, game, active, state) {
    const R = window.PlacarGeoTickerRules;
    const id = (request && request.competitionId) || (game && game.match && game.match.catalogCompetitionId) || '';
    const view = active && request && request.enabled && R ? R.tickerView(state.catalog, state.liveRounds, id, game) : null;
    if (!view || state.blocked) { if (ticker) { cancelAnimationFrame(ticker.raf); ticker.node.remove(); ticker = null; } return; }
    const scores = new Map(view.games.map(item => [item.eventId, item.homeScore + item.awayScore]));
    if (!ticker) {
      const node = make('sptv-tk', root());
      const tag = make('sptv-tk-tag', node);
      tag.textContent = view.head.split(' · ')[0].replace(/^CAMPEONATO BRASILEIRO/, 'BRASILEIRÃO');
      const windowNode = make('sptv-tk-window', node);
      ticker = { node, strip: make('sptv-tk-strip', windowNode), key: '', x: 1500, width: 1, last: now(), scores: null, goals: new Map(), raf: 0 };
      ticker.raf = requestAnimationFrame(tickerStep);
    }
    R.newGoals(ticker.scores, view.games).forEach(eventId => ticker.goals.set(eventId, Date.now() + 12000));
    ticker.scores = scores;
    view.games.forEach(item => { item.goal = (ticker.goals.get(item.eventId) || 0) > Date.now(); });
    const key = JSON.stringify(view);
    if (key !== ticker.key) { ticker.key = key; fillTicker(view); }
  }

  // ---- Pedidos do painel ----
  const READ = {
    motm: (request, game) => motmPiece(game, request),
    crowd: (request, game) => crowdPiece(request, game),
    poll: request => pollPiece(request),
    promo: request => promoPiece(request),
    next: (request, game, state) => nextPiece(request, state.catalog),
    scorers: (request, game, state) => scorersPiece(request, game, state.catalog),
    countdown: (request, game) => countdownPiece(request, game, Date.now())
  };
  // As fontes do SporTV ficam carregadas desde o começo (no primeiro uso o texto demorava a aparecer).
  let fontsReady = false;
  function loadFonts() {
    if (fontsReady || !document.fonts) return;
    fontsReady = true;
    document.fonts.forEach(face => { if (/SporTV/.test(face.family)) face.load().catch(() => {}); });
  }
  let memory = null;
  function update(requests, game, state) {
    if (state.active) loadFonts();
    onChange = state.onChange || onChange;
    penalties(game, Boolean(state.active) && !state.covered && state.shown !== false);
    tickerUpdate(requests.ticker, game, Boolean(state.active), { catalog: state.catalog, liveRounds: state.liveRounds, blocked: Boolean(state.covered) || Boolean(pen) || Boolean(current) || Boolean(state.textsBusy) });
    const ids = Object.fromEntries(Object.keys(READ).map(key => [key, Number((requests[key] || {}).id) || 0]));
    if (!state.active || !game) { memory = ids; if (current) end(); return; }
    if (current && (game.id !== gameId || state.covered)) end();
    const first = memory === null;
    const previous = memory || {};
    memory = ids;
    Object.keys(READ).forEach(key => {
      const request = requests[key] || {};
      const keep = request.fixed || key === 'countdown';
      const changed = first ? request.action === 'show' && keep && ids[key] : ids[key] && ids[key] !== previous[key];
      if (!changed) return;
      if (request.action !== 'show') { if (current && current.source === key) leave(null); return; }
      if (state.covered) return;
      const view = READ[key](request, game, state);
      if (view) show(view, request, key, game, first);
    });
  }

  function stepPage(delta) {
    if (!current || current.view.kind !== 'next' || !(current.view.pages > 1)) return;
    const { allGames, perPage, page, pages, title } = current.view;
    const nextPage = ((page + (Number(delta) < 0 ? -1 : 1)) % pages + pages) % pages;
    const games = allGames.slice(nextPage * perPage, nextPage * perPage + perPage);
    const nextView = { kind: 'next', title, games, allGames, perPage, page: nextPage, pages };
    show(nextView, { fixed: current.hold === Infinity, seconds: current.hold === Infinity ? 10 : Math.round(current.hold / 1000) }, 'next', { id: gameId }, false);
  }

  window.PlacarSportvMore = {
    update,
    page: stepPage,
    position: (snapshot, game, seconds) => { const view = positionPiece(snapshot); if (view && game) show(view, { seconds }, 'position', game, false); },
    dismiss: () => leave(null),
    busy: () => Boolean(current && !['promo', 'position'].includes(current.view.kind)),
    coversScoreboard: () => Boolean(current && ((current.view.kind === 'countdown' && (current.view.full || current.view.pos === 'topLeft')) || current.view.kind === 'position')),
    penalties: () => Boolean(pen),
    debug: () => ({ kind: current ? current.view.kind : null, leaving: Boolean(current && current.leaveAt !== null), penalties: pen ? (pen.leaveAt === null ? 'on' : 'leaving') : '', ticker: Boolean(ticker) })
  };
})();
