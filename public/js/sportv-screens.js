(function () {
  'use strict';

  // Telas cheias do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-novos-4-estatisticas.png):
  // estatísticas do jogo, ranking de uma estatística (digitado), classificação em duas colunas e tela dividida (janelas
  // transparentes para as câmeras do OBS). Movimentos medidos em D:\2026-11-30 13-42-02.mp4 (ranking 1,97–3,8 e saída 21,38;
  // duas colunas 132,5–134,7) e 13-55-19.mp4 (estatísticas 22,80). Uma de cada vez; o placar sai e volta.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const seasonName = (name, year) => [text(name).replace(/^campeonato brasileiro/i, 'Brasileirão'), year].filter(Boolean).join(' ');
  const teamOf = (game, side) => (game && game.teams && game.teams[side]) || {};
  function statsView(game, keys) {
    const P = window.Placar;
    const rows = (keys || []).slice(0, 6).map(key => P.model3StatSnapshot(game, { key })).filter(Boolean).map(stat => ({ label: upper(stat.label), home: text(stat.home), away: text(stat.away) }));
    if (!rows.length) return null;
    const match = game.match || {};
    const side = key => ({ name: upper(teamOf(game, key).name) || upper(teamOf(game, key).abbr), crest: text(teamOf(game, key).crest) });
    return { kind: 'stats', title: upper(seasonName(match.competition)), home: side('home'), away: side('away'), score: [Math.max(0, Math.floor(Number(match.scoreHome) || 0)), Math.max(0, Math.floor(Number(match.scoreAway) || 0))], rows };
  }
  // Ranking: título, nome da coluna, fonte e até 6 linhas (time do Banco ou nome livre + valor).
  function rankingView(request, game, catalog, year) {
    const teams = (catalog && catalog.teams) || [];
    const rows = (Array.isArray(request.rows) ? request.rows : []).slice(0, 6).filter(row => row && (text(row.teamId) || text(row.name))).map(row => {
      const team = teams.find(item => item.id === row.teamId) || teams.find(item => text(row.name) && upper(item.name) === upper(row.name)) || {};
      return { name: text(team.name) || text(row.name), crest: text(team.crest), value: text(row.value) };
    });
    if (!rows.length || !text(request.title)) return null;
    return { kind: 'ranking', season: seasonName((game && game.match && game.match.competition) || '', year) || text(request.title), title: upper(request.title), column: upper(request.column) || 'MÉDIA', source: upper(request.source), rows, crests: [text(teamOf(game, 'home').crest), text(teamOf(game, 'away').crest)] };
  }
  // Classificação em duas colunas: até 20 times (10 + 10); os do jogo em ciano.
  function columnsView(snapshot, game, competition, year) {
    if (!snapshot || !snapshot.pages || !snapshot.pages.length) return null;
    const playing = new Set(['home', 'away'].map(side => teamOf(game, side).catalogTeamId).filter(Boolean));
    const all = snapshot.pages.flat().slice(0, 20).map(row => ({ position: row.position, name: text(row.name) || text(row.abbr), crest: text(row.crest), stats: [row.p, row.j, row.w, row.d, row.l].map(value => Math.round(Number(value) || 0)), playing: playing.has(row.teamId) }));
    const half = Math.min(10, Math.ceil(all.length / 2));
    const group = text((snapshot.pageTitles || [])[0]).split(' · ').filter(part => part !== 'AO VIVO').slice(1).join(' ');
    return { kind: 'columns', season: seasonName(competition, year), title: group || (/AO VIVO/.test((snapshot.pageTitles || [])[0] || '') ? 'Ao vivo' : 'Classificação'), columns: [all.slice(0, half), all.slice(half)].filter(list => list.length) };
  }
  function splitView(request) {
    const side = key => ({ place: upper(request[`${key}Place`]), name: upper(request[`${key}Name`]) });
    return { kind: 'split', left: side('left'), right: side('right') };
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
    // Vinheta de abertura (ranking e duas colunas): fundo ciano, caixa azul e o campeonato, que encolhe até caber.
    cyan: [[30, 0], [80, 0.3], [180, 0.5], [280, 0.7], [330, 0.85], [380, 0.95], [430, 1]],
    boxIn: [[0, 0.78], [80, 0.82], [180, 0.88], [280, 0.92], [380, 0.95], [480, 0.98], [630, 1]],
    boxAlpha: [[0, 0], [30, 0.4], [80, 0.75], [230, 0.85], [430, 1]],
    word: [[60, 3.6], [100, 3.4], [180, 3.1], [230, 1.55], [280, 1.5], [330, 1.43], [380, 1.33], [430, 1.2], [480, 1.14], [530, 1.08], [630, 1.03], [780, 1]],
    wordAlpha: [[50, 0], [80, 0.35], [180, 0.55], [230, 0.6], [380, 0.85], [430, 1]],
    sweep: [[880, 1920], [930, 1896], [980, 1864], [1030, 1808], [1080, 1624], [1130, 1232], [1180, 832], [1230, 16], [1260, 0]],
    boxX: [[880, 416], [930, 408], [980, 400], [1030, 380], [1080, 304], [1130, 160], [1180, 40], [1230, -448], [1260, -960], [1290, -1100]],
    wordX: [[930, 0], [1030, 60], [1080, 150], [1130, 260], [1180, 380], [1230, 420]],
    slash: [[1170, 1480], [1230, 1300], [1280, 1170], [1330, 980], [1380, 820], [1430, 730], [1480, 690], [1530, 664], [1630, 636], [1750, 624]],
    season: [[1300, 0], [1330, 0.4], [1480, 0.75], [1580, 1]],
    crest: [[1230, 0], [1280, 0.45], [1330, 0.68], [1380, 0.8], [1430, 0.88], [1530, 0.95], [1700, 1]],
    row: [[0, 0.02], [30, 0.2], [80, 0.36], [130, 0.55], [180, 0.68], [230, 0.8], [280, 0.88], [330, 0.94], [430, 1]],
    rowText: [[180, 0], [230, 0.35], [280, 0.6], [330, 0.8], [430, 1]],
    columnRow: [[0, 0.1], [50, 0.3], [100, 0.55], [150, 0.7], [200, 0.8], [250, 0.87], [300, 0.92], [400, 0.97], [550, 1]],
    out: [[0, 1], [60, 0.85], [100, 0.6], [150, 0.4], [200, 0.25], [270, 0]],
    // Estatísticas: o azul varre da esquerda, depois a coluna do meio, os escudos e os nomes.
    sweepIn: [[0, 0], [17, 40], [50, 632], [83, 1288], [117, 1592], [150, 1760], [183, 1816], [217, 1904], [250, 1920]],
    barIn: [[0, 0], [33, 160], [50, 312], [83, 568], [117, 872], [150, 1240], [183, 1472], [217, 1920]],
    mid: [[110, 0.01], [150, 0.03], [217, 0.13], [250, 0.24], [283, 0.58], [317, 0.82], [350, 0.91], [383, 1]],
    side: [[340, 0], [383, 0.5], [417, 0.75], [450, 0.85], [500, 0.92], [600, 1]],
    head: [[400, 0], [450, 0.25], [517, 0.45], [583, 0.62], [650, 0.8], [750, 1]]
  };
  const OUT_MS = 270;
  const enterMs = view => ({ stats: 800, ranking: 2100, columns: 2600, split: 500 }[view.kind] || 600);
  const rowStart = i => 1300 + i * 35;
  const columnStart = (column, i) => 1730 - 530 + column * 340 + i * 45;

  window.PlacarSportvScreenRules = { statsView, rankingView, columnsView, splitView, seasonName, track, M, OUT_MS, enterMs };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` }); return node; };
  const now = () => performance.now();
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let el = null;
  let view = null;
  let start = 0;
  let leaveAt = 0;
  let timer = 0;
  let raf = 0;
  let next = 0;
  let frozen = null;
  let gameId = null;
  let source = '';
  let memory = null;
  let request = {};
  let onChange = null;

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
  function crest(parent, src, x, y, w, h) {
    const img = make('sptv-sc-crest', parent, 'img');
    img.referrerPolicy = 'no-referrer';
    box(img, x, y, w, h);
    if (!src) { img.style.display = 'none'; return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.display = 'none'; };
    img.src = src;
    return img;
  }
  // Vinheta de abertura e fundo: comuns ao ranking e às duas colunas.
  function buildIntro() {
    el.bg = make('sptv-sc-bg', el.node);
    el.body = box(make('', el.node), 0, 0, 1920, 1080);
    el.cyan = make('sptv-sc-cyan', el.node);
    el.box = box(make('sptv-sc-box', el.node), 416, 248, 1080, 600);
    el.word = label(el.box, 'sptv-sc-word', view.season, 36, 200, 1008, 200, 232);
    el.slash = box(make('sptv-sc-slash', el.body), 0, view.kind === 'ranking' ? 82 : 82, 70, 92);
    el.season = label(el.body, 'sptv-sc-season', view.season, 744, view.kind === 'ranking' ? 74 : 68, 900, 108, 88);
  }
  function paintIntro(t) {
    const sweep = t < 880 ? 1920 : track(M.sweep, t);
    const cyan = track(M.cyan, t);
    box(el.cyan, 0, 0, sweep, 1080);
    el.cyan.style.opacity = cyan.toFixed(3);
    el.bg.style.opacity = t >= 860 ? '1' : '0';
    box(el.box, track(M.boxX, t), 248, 1080, 600);
    el.box.style.opacity = t < 1290 ? track(M.boxAlpha, t).toFixed(3) : '0';
    el.box.style.transform = t < 640 ? `scale(${track(M.boxIn, t).toFixed(3)})` : '';
    el.word.style.transform = `translateX(${track(M.wordX, t).toFixed(1)}px) scale(${track(M.word, t).toFixed(3)})`;
    el.word.style.opacity = track(M.wordAlpha, t).toFixed(3);
    // Depois da varredura, a caixa só aparece dentro do que ainda está ciano.
    el.box.style.clipPath = t > 1000 ? `inset(0 ${Math.max(0, track(M.boxX, t) + 1080 - sweep).toFixed(0)}px 0 0)` : '';
    el.body.style.clipPath = t < 1260 ? `inset(0 0 0 ${sweep.toFixed(0)}px)` : '';
    el.body.style.opacity = t >= 1150 ? '1' : '0';
    el.slash.style.left = `${track(M.slash, t).toFixed(1)}px`;
    const season = track(M.season, t);
    el.season.style.opacity = season > 0 ? '1' : '0';
    el.season.style.clipPath = `inset(0 0 0 ${((1 - season) * 30).toFixed(1)}%)`;
  }
  const BUILD = {
    stats() {
      el.bg = make('sptv-sc-blue', el.node);
      el.bar = make('sptv-sc-bar', el.node);
      el.mid = make('sptv-sc-mid', el.node);
      el.midIn = box(make('', el.mid), 0, 0, 764, 1080);
      el.headIn = box(make('', el.midIn), 0, 0, 764, 260);
      label(el.headIn, 'sptv-sc-medium is-center', view.title, 20, 108, 724, 50, 33).style.letterSpacing = '3px';
      const score = label(el.headIn, 'sptv-sc-medium is-center', '', 0, 160, 764, 90, 70).firstChild;
      score.append(`${view.score[0]} `);
      make('sptv-sc-x', score, 'b').textContent = 'x';
      score.append(` ${view.score[1]}`);
      const step = Math.min(97, 620 / view.rows.length);
      view.rows.forEach((row, i) => {
        const node = box(make(`sptv-sc-stat${i % 2 ? '' : ' is-alt'}`, el.midIn), 16, 386 + i * step, 732, step - 9);
        label(node, 'sptv-sc-bold', row.home, 18, 0, 130, step - 9, 46);
        label(node, 'sptv-sc-italic is-center is-green', row.label, 150, 0, 432, step - 9, 39);
        label(node, 'sptv-sc-bold is-right', row.away, 584, 0, 130, step - 9, 46);
      });
      el.names = [label(el.node, 'sptv-sc-italic is-cyan is-right', view.home.name, 40, 158, 526, 90, 74), label(el.node, 'sptv-sc-italic is-cyan', view.away.name, 1360, 158, 520, 90, 74)];
      el.crests = [crest(el.node, view.home.crest, 68, 350, 440, 560), crest(el.node, view.away.crest, 1410, 350, 440, 560)];
    },
    ranking() {
      buildIntro();
      el.crests = [crest(el.body, view.crests[0], -130, 300, 640, 640), crest(el.body, view.crests[1], 1410, 300, 640, 640)];
      el.rows = [];
      const add = (className, y, h, fill) => { const node = box(make(`sptv-sc-rank ${className}`, el.body), 572, y, 764, h); const inner = box(make('', node), 0, 0, 764, h); fill(inner, h); el.rows.push({ node, inner, y, h }); };
      add('is-title', 222, 68, (node, h) => label(node, 'sptv-sc-pop is-ink is-center', view.title, 20, 0, 724, h, 43));
      add('is-head', 290, 66, (node, h) => { label(node, 'sptv-sc-pop', 'TIME', 34, 0, 300, h, 42); label(node, 'sptv-sc-pop is-right', view.column, 400, 0, 330, h, 42); });
      view.rows.forEach((row, i) => add(i % 2 ? 'is-alt' : '', 358 + i * 93, 93, (node, h) => { crest(node, row.crest, 14, 14, 64, 64); label(node, 'sptv-sc-black', row.name, 114, 0, 400, h, 44); label(node, 'sptv-sc-pop is-right', row.value, 480, 0, 250, h, 50); }));
      if (view.source) el.source = label(el.body, 'sptv-sc-medium is-center', `FONTE: ${view.source}`, 560, 358 + view.rows.length * 93 + 34, 790, 60, 28);
    },
    columns() {
      buildIntro();
      el.sub = label(el.body, 'sptv-sc-medium is-center', view.title, 560, 166, 800, 76, 50);
      el.rows = [];
      const heads = [['POS', 18, 110], ['TIME', 168, 120], ['PTS', 396, 70], ['J', 480, 46], ['V', 552, 50], ['E', 626, 46], ['D', 700, 50]];
      view.columns.forEach((list, column) => {
        const x = view.columns.length > 1 ? [150, 972][column] : 568;
        const head = box(make('sptv-sc-col', el.body), x, 286, 784, 60);
        heads.forEach(([name, a, b]) => label(head, `sptv-sc-medium${name === 'TIME' ? '' : ' is-center'}`, name, a, 0, b, 60, 24));
        el.rows.push({ node: head, at: columnStart(column, 0) });
        list.forEach((row, i) => {
          const node = box(make(`sptv-sc-col${row.playing ? ' is-playing' : i % 2 ? '' : ' is-alt'}`, el.body), x, 346 + i * 61.6, 784, 61.8);
          label(node, 'sptv-sc-reg is-center', `${row.position}º`, 18, 0, 70, 61, 30);
          crest(node, row.crest, 98, 5, 52, 52);
          label(node, 'sptv-sc-italic sptv-sc-team', row.name, 168, 0, 220, 61, 34);
          row.stats.forEach((value, k) => label(node, k ? 'sptv-sc-medium is-center' : 'sptv-sc-pop sptv-sc-team is-center', String(value), k ? [0, 480, 552, 626, 700][k] : 396, 0, k ? 48 : 70, 61, k ? 26 : 29));
          el.rows.push({ node, at: columnStart(column, i + 1) });
        });
      });
    },
    split() {
      // Quatro faixas em volta das duas janelas (46 e 976, 900 × 504): o que está atrás no OBS aparece nelas.
      el.parts = [[0, 0, 1920, 288], [0, 792, 1920, 288], [0, 288, 46, 504], [946, 288, 30, 504], [1876, 288, 44, 504]].map(r => box(make('sptv-sc-mid', el.node), ...r));
      [['left', 46], ['right', 976]].forEach(([key, x]) => {
        label(el.node, 'sptv-sc-italic is-cyan is-center', view[key].place, x, 238, 900, 48, 30).style.letterSpacing = '3px';
        if (view[key].name) { const bar = box(make('sptv-sc-cyan', el.node), x, 792, 520, 50); label(bar, 'sptv-sc-italic is-ink', view[key].name, 42, 0, 450, 50, 36); }
      });
    }
  };
  const PAINT = {
    stats(t) {
      box(el.bg, 0, 0, track(M.sweepIn, t), 1080);
      box(el.bar, 0, 0, track(M.barIn, t), 30);
      box(el.mid, 576, 0, t > 110 ? 764 * track(M.mid, t) : 0, 1080);
      const side = track(M.side, t);
      el.crests.forEach((img, i) => { img.style.transform = `translateX(${((1 - side) * (i ? 520 : -520)).toFixed(1)}px)`; img.style.opacity = side > 0 ? '1' : '0'; });
      const head = track(M.head, t);
      el.names.forEach(node => { node.style.transform = `translateY(${((head - 1) * 120).toFixed(1)}px)`; node.style.opacity = head > 0 ? '1' : '0'; });
      el.headIn.style.transform = `translateY(${((head - 1) * 100).toFixed(1)}px)`;
      el.headIn.style.opacity = head.toFixed(3);
    },
    ranking(t) {
      paintIntro(t);
      const crests = track(M.crest, t);
      el.crests.forEach((img, i) => { img.style.transform = `translateX(${((1 - crests) * (i ? -190 : 190)).toFixed(1)}px)`; img.style.opacity = crests > 0 ? '1' : '0'; });
      el.rows.forEach((row, i) => {
        const age = t - rowStart(i);
        const k = age > 0 ? track(M.row, age) : 0;
        box(row.node, 572 + 382 * (1 - k), row.y, 764 * k, row.h);
        row.inner.style.left = `${(-382 * (1 - k)).toFixed(1)}px`;
        const shown = track(M.rowText, age);
        row.inner.style.transform = `translateY(${((shown - 1) * row.h).toFixed(1)}px)`;
      });
      if (el.source) el.source.style.opacity = track([[1900, 0], [2100, 1]], t).toFixed(3);
    },
    columns(t) {
      paintIntro(t);
      el.sub.style.opacity = track([[1300, 0], [1450, 1]], t).toFixed(3);
      el.rows.forEach(row => { const age = t - row.at; row.node.style.visibility = age > 0 ? '' : 'hidden'; row.node.style.clipPath = `inset(0 ${((1 - track(M.columnRow, age)) * 100).toFixed(1)}% 0 0)`; });
    },
    split(t) { el.node.style.opacity = Math.min(1, t / 300).toFixed(3); }
  };
  function frame() {
    if (!el) return;
    const t = frozen ? frozen.t : now() - start;
    el.node.style.visibility = t < 0 ? 'hidden' : '';
    if (t >= 0) PAINT[view.kind](t);
    const out = frozen ? frozen.out : leaveAt ? now() - leaveAt : -1;
    if (!frozen && out >= OUT_MS) { end(); return; }
    if (out >= 0) el.node.style.opacity = track(M.out, out).toFixed(3);
    else if (view.kind !== 'split') el.node.style.opacity = '1';
  }
  const moving = () => leaveAt || now() - start < enterMs(view) + 100;
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!el) return; frame(); if (el && moving()) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el) clearInterval(timer); else if (moving()) frame(); }, 100);
  }
  function end() {
    clearTimeout(next);
    clearInterval(timer);
    cancelAnimationFrame(raf);
    const was = Boolean(el);
    if (el) el.node.remove();
    el = null;
    view = null;
    leaveAt = 0;
    frozen = null;
    source = '';
    if (was && onChange) onChange();
  }
  function hide(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    if (leaveAt) return;
    clearTimeout(next);
    leaveAt = now();
    loop();
  }
  function build() {
    const root = document.getElementById('sportvScreenRoot');
    if (!root) return false;
    if (el) el.node.remove();
    el = { node: make(`sptv-sc is-${view.kind}`, root) };
    BUILD[view.kind]();
    return true;
  }
  const READ = {
    stats: (req, game) => statsView(game, req.keys),
    ranking: (req, game, state) => rankingView(req, game, state.catalog, new Date().getFullYear()),
    columns: (req, game, state) => {
      const S = window.PlacarStandings;
      const id = req.competitionId || (game.match && game.match.catalogCompetitionId) || '';
      const competition = ((state.catalog && state.catalog.competitions) || []).find(item => item.id === id);
      return columnsView(S ? S.tableSnapshot(state.catalog, { ...req, kind: 'full', mode: 'all', groupId: req.groupId === 'grid' ? '' : req.groupId }, game, state.liveRounds || {}, { detail: true }) : null, game, competition && competition.name, new Date().getFullYear());
    },
    split: req => splitView(req)
  };

  // requests: { stats, ranking, columns, split }. Os números mudando no ar, a tela redesenha parada.
  function update(requests, game, state) {
    onChange = state.onChange || onChange;
    const ids = Object.fromEntries(Object.keys(READ).map(key => [key, Number((requests[key] || {}).id) || 0]));
    if (!state.active || !game) { memory = ids; if (el) end(); return; }
    if (el && (game.id !== gameId || state.blocked)) end();
    const first = memory === null;
    const previous = memory || {};
    memory = ids;
    let shown = false;
    Object.keys(READ).forEach(key => {
      const req = requests[key] || {};
      const changed = first ? req.action === 'show' && req.fixed && ids[key] : ids[key] && ids[key] !== previous[key];
      if (!changed) return;
      if (req.action !== 'show') { if (source === key) hide(true); return; }
      if (state.blocked) return;
      const fresh = READ[key](req, game, state);
      if (!fresh) return;
      view = fresh;
      request = req;
      source = key;
      gameId = game.id;
      leaveAt = 0;
      if (!build()) { view = null; return; }
      start = now() + (first ? -enterMs(view) - 200 : state.covered ? 450 : 0);
      clearTimeout(next);
      if (!req.fixed) next = setTimeout(() => hide(true), enterMs(view) + Math.max(1, Number(req.seconds) || 10) * 1000);
      frame();
      loop();
      shown = true;
    });
    if (shown) { if (onChange) onChange(); return; }
    if (el && !leaveAt && !moving()) {
      const fresh = READ[source](request, game, state);
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(view)) { view = fresh; build(); frame(); }
    }
  }

  window.PlacarSportvScreens = {
    update, hide,
    busy: () => Boolean(el),
    freeze: (t, out = -1) => { frozen = t === null ? null : { t, out }; frame(); if (t === null) loop(); },
    debug: () => ({ kind: view ? view.kind : null, source, leaving: Boolean(leaveAt) })
  };
})();
