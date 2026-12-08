(function () {
  'use strict';

  // Faixas e nomes do Modelo SporTV (mockups aprovados em 2026-11-30: imagens-sportv/mockups/sportv-novos-2-nomes e -3-faixas):
  // repórter, entrevistado, narrador, notícia (1 ou 2 linhas), agora, próximo jogo, resultado, clima, arbitragem e escalação no
  // pé. Movimentos medidos quadro a quadro em D:\2026-11-30 13-*.mp4 (repórter 13-33-33 9,02; entrevistado 13-36-46 50,58;
  // notícia 13-36-06 3,22; agora 13-34-06 2,68; próximo 13-36-46 14,68; resultado 13-54-07 8,57; clima 13-49-01 15,15;
  // arbitragem 13-42-02 199,85; escalação 13-42-02 96,6). Uma de cada vez; usa os pedidos que o painel já tem.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const shortName = name => upper(name).replace(/^CAMPEONATO BRASILEIRO/, 'BRASILEIRÃO');
  const teamOf = (game, side) => (game && game.teams && game.teams[side]) || {};
  // Lugar de cada pessoa (até 3): sozinha no meio; duas, dos lados; três, as três.
  function slots(positions) {
    const X = { left: -560, center: 0, right: 560 };
    const automatic = { 1: ['center'], 2: ['left', 'right'], 3: ['left', 'center', 'right'] }[positions.length] || [];
    const taken = new Set(positions.filter(position => X[position] !== undefined));
    return positions.map(position => {
      if (X[position] !== undefined) return X[position];
      const free = automatic.find(slot => !taken.has(slot)) || Object.keys(X).find(slot => !taken.has(slot)) || 'center';
      taken.add(free);
      return X[free];
    });
  }
  function nameView(request, game) {
    const R = window.PlacarTvTextsRules;
    const people = R.nameSnapshot(request).people;
    if (!people.length) return null;
    const xs = slots(people.map(person => person.position));
    if (request.style === 'narrator') return { kind: 'narrator', title: shortName(game && game.match && game.match.competition), people: people.map((person, i) => ({ name: person.name, line: person.line, x: xs[i] })) };
    return { kind: 'reporter', people: people.map((person, i) => ({ name: person.name, line: person.line, x: xs[i] })) };
  }
  function interviewView(request, game) {
    const people = window.PlacarTvTextsRules.interviewSnapshot(request, game).people;
    if (!people.length) return null;
    const list = Array.isArray(request.people) && request.people.length ? request.people : [request];
    const xs = slots(people.map((_, i) => (list[i] || {}).position || 'auto'));
    return { kind: 'interview', people: people.map((person, i) => ({ name: person.name, line: person.role, crest: person.crest, x: xs[i] })) };
  }
  // Notícia: assunto na caixa clara, texto na faixa; com a linha de cima vira duas. O lado escolhe o escudo.
  function newsView(request, game) {
    const body = upper(request.body);
    if (!body) return null;
    const side = request.side === 'home' || request.side === 'away' ? request.side : '';
    return { kind: 'news', topic: upper(request.topic), body, top: upper(request.top), crest: side ? text(teamOf(game, side).crest) : '' };
  }
  function matchupView(request, game, catalog) {
    const snap = window.PlacarTvTextsRules.matchupSnapshot(request, catalog);
    if (!snap) return null;
    const match = (game && game.match) || {};
    if (snap.mode === 'now') return { kind: 'now', home: { abbr: snap.home.abbr, crest: snap.home.crest }, away: { abbr: snap.away.abbr, crest: snap.away.crest }, top: [shortName(match.competition), upper(match.round)].filter(Boolean).join(' - '), body: [snap.top || `${snap.home.name} x ${snap.away.name}`, snap.place].filter(Boolean).join(' · ') };
    return { kind: 'duel', title: [snap.top, snap.place].filter(Boolean), home: { name: snap.home.name, crest: snap.home.crest }, away: { name: snap.away.name, crest: snap.away.crest }, score: null, bottom: [snap.tag, snap.bottom].filter(Boolean).join(' - ') };
  }
  function resultView(request, game, catalog) {
    const snap = window.PlacarTvTextsRules.resultSnapshot(request, game, catalog);
    if (!snap) return null;
    const names = ['home', 'away'].map(side => request.mode === 'other'
      ? ((catalog && catalog.teams) || []).find(team => team.id === request[side + 'Id']) || { name: request[side + 'Name'] }
      : teamOf(game, side));
    // Como no ar (Premiere, 01/12): o título como foi digitado ("Brasileirão - 35ª Rodada - Encerrado"), o texto em
    // maiúsculas ("ENCERRADO"); o autor do gol vem numa linha cinza com a bola embaixo do título.
    // Bola no centro (em cima do x): autor da casa à esquerda dela, do visitante à direita.
    const scorers = { home: text(request.scorerHome) || text(request.scorer), away: text(request.scorerAway) };
    const scorer = scorers.home || scorers.away ? scorers : null;
    // "Jogo encerrado" marcado: "Brasileirão - 35ª Rodada - Encerrado" (como no ar, 01/12 24:10).
    let title = text(request.title) || snap.title.replace(/ · ENCERRADO$/, '').replace(' · ', ' - ').replace(/^CAMPEONATO BRASILEIRO/, 'BRASILEIRÃO');
    if (request.finished === true && !/encerrad/i.test(title)) title = [title, 'Encerrado'].filter(Boolean).join(' - ');
    // No SporTV o título é separado por traço ("Brasileirão - 1ª rodada"), mesmo vindo da partida real com "·".
    title = title.replace(/\s+·\s+/g, ' - ');
    return { kind: 'duel', title: [title, scorer ? '' : snap.body].filter(Boolean).slice(0, 2), scorer, home: { name: upper(names[0].name) || snap.home.abbr, crest: snap.home.crest }, away: { name: upper(names[1].name) || snap.away.abbr, crest: snap.away.crest }, score: [snap.home.score, snap.away.score], bottom: '' };
  }
  // Apresentação grande (Premiere 2026, 01/12 29:56): "BRASILEIRÃO - 35ª RODADA", os dois times e o estádio/cidade.
  function presentationView(game, catalog) {
    const match = (game && game.match) || {};
    const teams = (catalog && catalog.teams) || [];
    const side = key => {
      const team = (game && game.teams && game.teams[key]) || {};
      const banco = teams.find(item => item.id === team.catalogTeamId) || {};
      return { name: upper(team.name) || upper(banco.name), crest: text(team.crest) || text(banco.crest), stadium: text(banco.stadium), city: text(team.city) || text(banco.city) };
    };
    const home = side('home');
    const away = side('away');
    if (!home.name || !away.name) return null;
    const title = [shortName(match.competition), upper(match.round)].filter(Boolean).join(' - ');
    // Cidade do SofaScore sem acento ("Sao Paulo"): se algum time do Banco é dessa cidade, vale a grafia do Banco.
    const bare = value => text(value).replace(/\s-\s[A-Z]{2}$/, '');
    const plain = value => bare(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const known = text(match.city) ? teams.map(item => item && item.city).find(value => value && plain(value) === plain(match.city)) : '';
    const city = known ? bare(known) : text(match.city) || home.city;
    const bottom = upper([text(match.stadium) || home.stadium, city].filter(Boolean).join(', '));
    return { kind: 'duel', big: true, title: [title].filter(Boolean), home: { name: home.name, crest: home.crest }, away: { name: away.name, crest: away.crest }, score: null, bottom };
  }
  // Temperatura: só o número ganha "°C" ou "°F"; com texto junto ("24 nublado"), o grau entra depois do número.
  function weatherText(value, unit = 'C') {
    const clean = upper(value).replace(/º/g, '°');
    const match = clean.match(/^(-?\d+(?:[.,]\d+)?)\s*°?\s*([CF])?(?=\s|$)\s*(.*)$/);
    return match ? [`${match[1]} °${match[2] || unit}`, match[3]].filter(Boolean).join(' ') : clean;
  }
  function weatherView(game, request = {}) {
    const match = { ...((game && game.match) || {}) };
    if (request.mode === 'crowd') match.weather = '';
    if (request.mode === 'weather') match.attendance = '';
    if (!text(match.stadium) && !text(match.city)) return null;
    const weather = match.weather ? weatherText(match.weather, request.unit) : '';
    const attendance = String(match.attendance || '').replace(/\D/g, '');
    const chosen = ['moon', 'sun', 'cloud', 'rain', 'none'].includes(request.icon) ? request.icon.replace('none', '') : null;
    const icon = !weather ? '' : chosen !== null ? chosen : /CHUV|GARO/.test(weather) ? 'rain' : /SOL|CALOR|ABERTO/.test(weather) ? 'sun' : /NUBL|NUVE|ENCOB/.test(weather) ? 'cloud' : 'moon';
    return { kind: 'weather', title: text(match.city) || text(match.stadium), weather: [weather, !weather && attendance ? `PÚBLICO ${Number(attendance).toLocaleString('pt-BR')}` : ''].filter(Boolean).join(''), icon, line: text(match.city) ? upper(match.stadium) : '' };
  }
  function officialsView(game) {
    const rows = window.PlacarTvOfficialsRules.officialsRows(game).slice(0, 6);
    return rows.length ? { kind: 'officials', rows: rows.map(row => ({ name: row.name + (row.suffix ? ` (${row.suffix})` : ''), icon: row.icon, strong: row.icon === 'whistle' || row.icon === 'var' })) } : null;
  }
  const lineName = (index, total) => (index === 0 ? 'GOL' : index === 1 ? 'DEFESA' : index === total - 1 ? 'ATAQUE' : 'MEIO');
  function lineupView(snapshots) {
    const plan = window.PlacarTvLineupBarRules.barPlan(snapshots);
    if (!plan.length) return null;
    return { kind: 'lineup', teams: plan.map((team, i) => ({ name: team.name, crest: team.crest, formation: team.formation, coach: upper(((snapshots[i] || {}).coach || {}).name), lines: team.lines.map((line, k) => ({ label: lineName(k, team.lines.length), players: line })) })) };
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
    // Repórter: a caixa nasce à esquerda, passa do lugar e volta.
    repW: [[0, 0], [16, 98], [50, 151], [83, 179], [116, 198], [150, 210], [183, 218], [216, 223], [283, 227], [383, 229]],
    repX: [[0, 0], [16, 9], [50, 28], [83, 45], [116, 55], [150, 55], [183, 38], [216, 22], [250, 12], [283, 6], [316, 2], [383, 0]],
    repText: [[83, 0], [116, 0.62], [150, 1]],
    // Caixa do escudo: ciano, roxo e o fundo, um atrás do outro; o escudo entra por último.
    cyan: [[0, 0], [16, 0.16], [50, 0.44], [83, 0.6], [116, 0.76], [150, 0.84], [183, 0.92], [216, 0.96], [280, 1]],
    violet: [[100, 0], [116, 0.12], [150, 0.48], [183, 0.64], [216, 0.76], [250, 0.84], [283, 0.92], [350, 0.97], [420, 1]],
    base: [[233, 0], [250, 0.1], [283, 0.24], [316, 0.44], [350, 0.6], [383, 0.7], [416, 0.78], [450, 0.83], [483, 0.88], [550, 0.96], [680, 1]],
    crest: [[370, 0], [383, 0.15], [416, 0.32], [450, 0.47], [483, 0.6], [516, 0.7], [550, 0.78], [600, 0.88], [683, 0.96], [783, 1]],
    // Da caixa para a faixa.
    bar: [[0, 0], [33, 0.05], [66, 0.22], [100, 0.34], [133, 0.67], [166, 0.81], [200, 0.89], [233, 0.946], [266, 0.975], [300, 0.99], [350, 1]],
    boxMove: [[50, 0], [66, 0.07], [100, 0.26], [133, 0.48], [166, 0.63], [200, 0.74], [233, 0.81], [266, 0.87], [333, 0.94], [450, 0.98], [600, 1]],
    plate: [[90, 0], [100, 0.06], [133, 0.4], [166, 0.75], [200, 1]],
    name: [[200, 0], [266, 0.2], [333, 0.4], [433, 0.7], [540, 1]],
    body: [[200, 0], [266, 0.25], [333, 0.5], [400, 0.8], [480, 1]],
    strip: [[150, 0], [200, 0.2], [233, 0.5], [266, 0.75], [300, 0.9], [350, 1]],
    squash: [[0, 0], [25, 0.06], [50, 0.5], [75, 1]],
    duelW: [[0, 0.5], [33, 0.55], [50, 0.86], [100, 0.88], [150, 0.95], [200, 0.97], [250, 0.985], [300, 1]],
    duelName: [[60, 0], [150, 0.15], [250, 0.45], [350, 0.75], [420, 1]],
    duelTop: [[250, 0], [283, 0.15], [300, 0.35], [350, 0.45], [383, 0.75], [433, 0.9], [500, 1]],
    duelBottom: [[230, 0], [283, 0.35], [333, 0.5], [383, 0.75], [433, 0.9], [500, 1]],
    score: [[350, 0], [366, 0.5], [416, 0.9], [480, 1]],
    // Entrevistado: a caixa achata para a faixa, que abre a partir do escudo.
    intBar: [[0, 0], [66, 0], [100, 0.2], [133, 0.5], [166, 0.78], [200, 0.86], [233, 0.93], [300, 1]],
    intText: [[150, 0], [183, 0.12], [216, 0.55], [250, 0.8], [316, 0.95], [370, 1]],
    // Narrador: caixa com o nome, depois a de baixo e a tarja de cima.
    narBox: [[0, 0], [33, 0.35], [66, 1]],
    narMove: [[0, 0.55], [33, 0.7], [66, 0.82], [100, 0.9], [133, 0.95], [200, 1]],
    narLow: [[100, 0], [133, 0.5], [166, 0.85], [200, 1]],
    narTop: [[100, 0], [133, 0.6], [166, 0.9], [200, 1]],
    wBox: [[0, 0.5], [17, 0.54], [50, 0.62], [83, 0.75], [117, 0.85], [150, 0.92], [183, 0.96], [217, 1]],
    wLow: [[67, 0], [83, 0.03], [117, 0.3], [150, 0.51], [183, 0.69], [217, 0.82], [250, 0.92], [283, 0.98], [317, 1]],
    wTop: [[183, 0], [217, 0.4], [250, 0.7], [283, 0.9], [350, 1]],
    wText: [[130, -0.9], [150, -0.72], [183, -0.55], [217, -0.36], [250, -0.21], [283, -0.1], [350, 0]],
    wLine: [[250, -0.7], [283, -0.42], [317, -0.24], [350, -0.12], [383, -0.03], [430, 0]],
    offX: [[0, -666], [16, -629], [50, -519], [83, -384], [116, -296], [150, -230], [183, -185], [216, -148], [250, -119], [283, -92], [316, -70], [350, -54], [383, -41], [416, -28], [450, -18], [550, -5], [650, 0]],
    offText: [[233, 0], [250, 0.26], [283, 0.4], [316, 0.5], [350, 0.58], [383, 0.64], [416, 0.7], [450, 0.75], [483, 0.8], [550, 0.87], [650, 0.95], [750, 1]],
    lineOut: [[0, 0], [33, 0.12], [66, 0.45], [90, 1]],
    lineIn: [[100, -1], [133, -0.65], [166, -0.5], [233, -0.28], [300, -0.12], [400, -0.04], [500, 0]],
    outY: [[0, 0], [33, 4], [67, 9], [100, 18], [133, 31], [167, 52], [200, 86], [233, 132], [267, 200], [290, 260]],
    outAlpha: [[190, 1], [260, 0.35], [290, 0]]
  };
  const OUT_MS = 290;
  const BAR_AT = 917;
  const enterMs = kind => ({ reporter: 400, narrator: 250, weather: 450, officials: 760, news: BAR_AT + 560, now: BAR_AT + 560, lineup: BAR_AT + 560, interview: 1050 + 380, duel: 960 + 520 }[kind] || 600);
  const LINE_MS = 3200;
  const LINE_SWAP = 500;

  window.PlacarSportvTextRules = { slots, nameView, interviewView, newsView, matchupView, resultView, presentationView, weatherView, weatherText, officialsView, lineupView, lineName, track, M, OUT_MS, enterMs };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${Math.max(0, w).toFixed(1)}px`, height: `${Math.max(0, h).toFixed(1)}px` }); return node; };
  const mix = (a, b, k) => a + (b - a) * k;
  const now = () => performance.now();
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  let root = null;
  let el = null;
  let view = null;
  let start = 0;
  let leaveAt = 0;
  let hold = null;
  let fixed = false;
  let timer = 0;
  let raf = 0;
  let next = 0;
  let line = null; // escalação no pé: { team, index, at }
  let frozen = null;
  let source = '';
  let currentGame = null;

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
  // Largura natural de um texto (a caixa do repórter e do entrevistado acompanha o nome).
  function measure(value, className, size) {
    const node = make(className, root);
    Object.assign(node.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', fontSize: `${size}px` });
    node.textContent = value;
    const width = node.getBoundingClientRect().width / (root.getBoundingClientRect().width / 1920 || 1);
    node.remove();
    return width;
  }
  function crest(parent, src) {
    const img = make('sptv-tx-crest', parent, 'img');
    img.referrerPolicy = 'no-referrer';
    if (!src) { img.style.display = 'none'; return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.display = 'none'; };
    img.src = src;
    return img;
  }
  // Caixa do escudo: ciano → roxo → fundo, crescendo da borda `from` ('right' ou 'left').
  function openBox(parent, tone) {
    const node = make(`sptv-tx-box is-${tone}`, parent);
    return { node, cyan: make('sptv-tx-cy', node), violet: make('sptv-tx-vi', node), base: make('sptv-tx-ba', node) };
  }
  function paintBox(b, x, y, w, h, t, from) {
    box(b.node, x, y, w, h);
    [['cyan', b.cyan], ['violet', b.violet], ['base', b.base]].forEach(([key, node]) => { const k = track(M[key], t); box(node, from === 'right' ? w * (1 - k) : 0, 0, w * k, h); });
  }
  const bottomTop = 946;

  const BUILD = {
    reporter() {
      el.parts = view.people.map(person => {
        const width = Math.max(229, Math.min(540, Math.max(measure(person.name, 'sptv-tx-it', 34), measure(person.line, 'sptv-tx-fine', 32)) + 64));
        const node = make('sptv-tx-rep', el.node);
        label(node, 'sptv-tx-it is-ink', person.name, 22, 8, width - 40, 42, 34);
        label(node, 'sptv-tx-fine is-ink', person.line, 22, 46, width - 40, 38, 32);
        return { node, width, x: 960 + person.x - width / 2 };
      });
    },
    interview() {
      el.parts = view.people.map(person => {
        const width = Math.max(404, Math.min(620, Math.max(measure(person.name, 'sptv-tx-black', 46), measure(person.line, 'sptv-tx-it', 28)) + 148));
        const bar = make('sptv-tx-navy', el.node);
        const clip = make('sptv-tx-clip', bar);
        const open = openBox(el.node, 'navy');
        const img = crest(make('sptv-tx-clip', el.node), person.crest);
        label(clip, 'sptv-tx-black is-light', person.name, 114, 4, width - 130, 56, 46);
        label(clip, 'sptv-tx-it is-light', person.line, 114, 52, width - 130, 34, 28);
        return { bar, clip, open, img, width, x: 960 + person.x - width / 2 };
      });
    },
    narrator() {
      el.parts = view.people.map(person => {
        const part = { x: person.x, line: person.line, box: make('sptv-tx-rep is-bright', el.node), low: make('sptv-tx-rep is-bright', el.node), top: make('sptv-tx-navy is-deep', el.node) };
        label(part.top, 'sptv-tx-medium is-white', view.title, 34, 0, 430, 56, 36);
        label(part.box, 'sptv-tx-it is-ink', person.name, 32, 24, 430, 54, 45);
        label(part.low, 'sptv-tx-fine is-ink', person.line, 32, 8, 430, 40, 35);
        return part;
      });
    },
    weather() {
      el.box = make('sptv-tx-rep is-bright', el.node);
      el.low = make('sptv-tx-rep is-bright', el.node);
      el.top = make('sptv-tx-navy is-deep', el.node);
      label(el.top, 'sptv-tx-medium is-white is-center', view.title, 10, 0, 371, 56, 35);
      const inner = box(make('sptv-tx-weather', el.box), 0, 0, 497, 80);
      if (view.icon) inner.innerHTML = { moon: '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#06103c" stroke-width="1.7"><path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z"/></svg>', sun: '<svg width="50" height="50" viewBox="0 0 24 24" fill="none" stroke="#06103c" stroke-width="1.700"><circle cx="12" cy="12" r="4.500"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4.200 4.200l2.100 2.100M17.700 17.700l2.100 2.100M4.200 19.800l2.100-2.100M17.700 6.300l2.100-2.100"/></svg>', cloud: '<svg width="54" height="48" viewBox="0 0 26 22" fill="none" stroke="#06103c" stroke-width="1.700"><path d="M7 18a5 5 0 1 1 1-9.900A6.500 6.500 0 0 1 20.500 10 4 4 0 0 1 20 18z"/></svg>', rain: '<svg width="54" height="52" viewBox="0 0 26 25" fill="none" stroke="#06103c" stroke-width="1.700"><path d="M7 15a5 5 0 1 1 1-9.900A6.500 6.500 0 0 1 20.500 7 4 4 0 0 1 20 15zM9 18l-1.500 4M14 18l-1.500 4M19 18l-1.500 4"/></svg>' }[view.icon];
      const word = make('sptv-tx-it is-ink', inner, 'span');
      word.textContent = view.weather;
      el.inner = inner;
      el.line = label(el.low, 'sptv-tx-fine is-ink is-center', view.line, 0, 8, 497, 44, 36);
    },
    news() {
      el.two = Boolean(view.top);
      el.bar = make('sptv-tx-navy', el.node);
      el.strip = make('sptv-tx-strip', el.node);
      el.stripText = label(el.strip, 'sptv-tx-fine is-light', view.top, 342, 0, 1420, 32, 27);
      el.body = label(el.bar, 'sptv-tx-fine is-light', view.body, 342, el.two ? 32 : 0, 1420, el.two ? 46 : 78, el.two ? 37 : 38);
      el.plate = make('sptv-tx-plate', el.node);
      el.name = label(el.plate, 'sptv-tx-pop is-ink is-center', view.topic, view.crest ? 90 : 14, 0, view.crest ? 224 : 296, 78, 33);
      el.open = openBox(el.node, 'light');
      el.imgClip = make('sptv-tx-clip', el.node);
      el.img = crest(el.imgClip, view.crest);
    },
    now() {
      el.two = true;
      el.bar = make('sptv-tx-navy', el.node);
      el.strip = make('sptv-tx-strip', el.node);
      el.stripText = label(el.strip, 'sptv-tx-fine is-light', view.top, 410, 0, 1360, 32, 27);
      el.body = label(el.bar, 'sptv-tx-fine is-light', view.body, 410, 32, 1360, 46, 37);
      el.tag = make('sptv-tx-tag', el.node);
      el.tagIn = box(make('sptv-tx-tagin', el.tag), 0, 0, 392, 42);
      el.tagIn.textContent = 'AGORA - ';
      const logo = make('', el.tagIn, 'img');
      logo.src = 'assets/sportv-logo.png';
      el.plate = make('sptv-tx-plate', el.node);
      el.names = [label(el.plate, 'sptv-tx-pop is-ink is-center', view.home.abbr, 66, 0, 112, 78, 30), label(el.plate, 'sptv-tx-pop is-ink', view.away.abbr, 230, 0, 110, 78, 30)];
      label(box(make('sptv-tx-x', el.plate), 186, 0, 26, 78), 'sptv-tx-pop is-cyan is-center', 'x', 0, 0, 26, 76, 28);
      el.open = [openBox(el.node, 'light'), openBox(el.node, 'light')];
      el.imgClip = make('sptv-tx-clip', el.node);
      el.img = [crest(el.imgClip, view.home.crest), crest(el.imgClip, view.away.crest)];
    },
    duel() {
      if (view.big) {
        // Apresentação Premiere 2026 (01/12, 29:56): faixa de 1378 × 190 no alto, título azul em cima, local em ciano embaixo.
        el.top = make('sptv-tx-navy', el.node);
        el.topH = 80;
        el.topIn = box(make('', el.top), 0, 0, 1378, 80);
        label(el.topIn, 'sptv-tx-it is-center is-white', view.title[0] || '', 12, 4, 1354, 72, 47);
        el.bottom = make('sptv-tx-navy', el.node);
        el.bottomIn = label(el.bottom, 'sptv-tx-it is-cyan is-center', view.bottom, 10, 0, 1358, 65, 38);
        el.plate = make('sptv-tx-plate', el.node);
        // Nomes entre os escudos (196 px nas pontas): nome comprido aperta em vez de entrar por baixo do escudo.
        el.names = [label(el.plate, 'sptv-tx-pop is-ink is-right', view.home.name, 196, 0, 413, 190, 52), label(el.plate, 'sptv-tx-pop is-ink', view.away.name, 759, 0, 425, 190, 52)];
        el.cross = box(make('sptv-tx-x', el.plate), 0, 0, 64, 190);
        label(el.cross, 'sptv-tx-pop is-cyan is-center', 'X', 0, 0, 64, 186, 62);
        el.edge = make('sptv-tx-edge', el.node);
        el.foot = make('sptv-tx-navy is-deep', el.node);
        el.open = [openBox(el.node, 'light'), openBox(el.node, 'light')];
        el.imgClip = make('sptv-tx-clip', el.node);
        el.img = [crest(el.imgClip, view.home.crest), crest(el.imgClip, view.away.crest)];
        return;
      }
      el.top = make('sptv-tx-navy', el.node);
      const count = view.title.length;
      el.topH = view.scorer ? 92 : count > 1 ? 88 : count ? 56 : 0;
      el.topIn = box(make('', el.top), 0, 0, 814, el.topH);
      if (view.scorer) {
        // Título na faixa azul e o autor do gol na linha cinza, com a bola (medido em 9:28).
        label(el.topIn, 'sptv-tx-it is-center is-white', view.title[0] || '', 12, 2, 790, 44, 30);
        const row = box(make('sptv-tx-scorer', el.topIn), 0, 46, 814, 46);
        // O centro da tela (960) cai em 408 dentro da faixa de 814 que começa em 552.
        box(make('sptv-tx-ball', row, 'i'), 408 - 21, 2, 42, 42);
        const home = box(make('sptv-tx-scorer-in is-right', row), 0, 0, 408 - 21 - 14, 46);
        home.textContent = view.scorer.home;
        const away = box(make('sptv-tx-scorer-in', row), 408 + 21 + 14, 0, 814 - (408 + 21 + 14), 46);
        away.textContent = view.scorer.away;
      } else view.title.forEach((value, i) => label(el.topIn, `sptv-tx-it is-center ${count > 1 && i === 0 ? 'is-cyan' : 'is-white'}`, value, 12, count > 1 ? 4 + i * 40 : 4, 790, count > 1 ? 40 : 48, 34));
      el.bottom = make('sptv-tx-tag is-flat', el.node);
      el.bottomIn = label(el.bottom, 'sptv-tx-it is-white is-center', view.bottom, 10, 0, 908, 51, 35);
      el.plate = make('sptv-tx-plate', el.node);
      const x = view.score ? [90, 406, 650, 400] : [100, 340, 496, 340];
      el.names = [label(el.plate, 'sptv-tx-pop is-ink is-right', view.home.name, x[0], 0, x[1], 80, 37), label(el.plate, 'sptv-tx-pop is-ink', view.away.name, x[2], 0, x[3], 80, 37)];
      // Placar em quadradinhos brancos dos dois lados do x (no ar: 42 px cada, a altura toda da faixa).
      if (view.score) el.scores = [label(el.plate, 'sptv-tx-pop is-ink is-center sptv-tx-score', view.score[0], 510, 0, 42, 80, 38), label(el.plate, 'sptv-tx-pop is-ink is-center sptv-tx-score', view.score[1], 586, 0, 42, 80, 38)];
      el.cross = box(make('sptv-tx-x', el.plate), 0, 0, 34, 80);
      label(el.cross, 'sptv-tx-pop is-cyan is-center', 'x', 0, 0, 34, 78, 35);
      el.edge = make('sptv-tx-edge', el.node);
      el.foot = make('sptv-tx-navy is-deep', el.node);
      el.open = [openBox(el.node, 'light'), openBox(el.node, 'light')];
      el.imgClip = make('sptv-tx-clip', el.node);
      el.img = [crest(el.imgClip, view.home.crest), crest(el.imgClip, view.away.crest)];
    },
    officials() {
      const tall = 72;
      const small = 58;
      let y = 0;
      el.rows = make('sptv-tx-off', el.node);
      el.textClip = make('sptv-tx-clip', el.rows);
      const ICON = { whistle: '<svg width="52" height="36" viewBox="0 0 26 18" fill="none" stroke="#4fe3ec" stroke-width="2"><circle cx="9" cy="10" r="6"/><path d="M9 4h15v4h-6l-3 3"/></svg>', flag: '<i class="sptv-tx-flag"></i>', board: '<b class="sptv-tx-var">4º</b>', var: '<b class="sptv-tx-var">VAR</b>', avar: '<b class="sptv-tx-var is-dim">AVAR</b>' };
      view.rows.forEach((row, i) => {
        const h = row.strong ? tall : small;
        const node = box(make(`sptv-tx-offrow${row.strong ? ' is-strong' : ''}`, el.rows), 0, y, 666, h);
        label(el.textClip, `${row.strong ? 'sptv-tx-bold' : 'sptv-tx-reg'} is-light`, row.name, 16, y + 2, 540, h, 38);
        box(make('sptv-tx-officon', node), 560, 0, 100, h).innerHTML = ICON[row.icon] || '';
        y += h;
      });
      el.height = y;
      el.rows.insertBefore(el.textClip, null);
    },
    lineup() {
      el.bar = make('sptv-tx-navy', el.node);
      el.linesClip = make('sptv-tx-clip', el.bar);
      el.formation = make('sptv-tx-navy', el.node);
      el.strip = make('sptv-tx-strip', el.node);
      el.stripClip = make('sptv-tx-clip', el.strip);
      el.coach = make('sptv-tx-coach', el.node);
      el.plate = make('sptv-tx-plate', el.node);
      el.open = openBox(el.node, 'light');
      el.imgClip = make('sptv-tx-clip', el.node);
      fillTeam(0);
    }
  };
  function fillTeam(index) {
    const team = view.teams[index];
    el.team = index;
    [el.formation, el.coach, el.plate, el.imgClip, el.linesClip, el.stripClip].forEach(node => { node.textContent = ''; });
    label(el.formation, 'sptv-tx-wide is-white is-center', team.formation, 0, 0, 168, 34, 25);
    if (team.coach) label(el.coach, 'sptv-tx-it is-white is-right', `TÉCNICO: ${team.coach}`, 10, 0, 300, 34, 29);
    el.name = label(el.plate, 'sptv-tx-pop is-ink is-center', team.name, 96, 0, 218, 78, 33);
    el.img = crest(el.imgClip, team.crest);
    line = { index: 0, at: 0 };
    el.current = fillLine(0);
    el.previous = null;
  }
  function fillLine(index) {
    const data = view.teams[el.team].lines[index];
    const row = box(make('sptv-tx-line', el.linesClip), 0, 0, 1466, 78);
    const step = 1466 / data.players.length;
    data.players.forEach((player, i) => {
      const node = label(row, 'sptv-tx-fine is-light is-center', '', step * i + 6, 0, step - 12, 78, 34);
      const inner = node.firstChild;
      const number = make('', inner, 'b');
      number.textContent = player.number;
      inner.append(` ${player.name}`);
      if (inner.scrollWidth > step - 12) inner.style.transform = `scaleX(${((step - 12) / inner.scrollWidth).toFixed(3)})`;
    });
    const tag = label(el.stripClip, 'sptv-tx-fine is-light', data.label, 18, 0, 300, 34, 30);
    return { row, tag };
  }

  // Caixa do escudo à esquerda que vira a faixa (notícia e escalação no pé).
  function paintLeftBar(t, hasCrest) {
    const u = t - BAR_AT;
    const move = track(M.boxMove, u);
    const squash = track(M.squash, u - 50);
    const size = mix(96, 78, squash);
    const boxX = mix(163, 64, move);
    const top = mix(932, bottomTop, squash);
    el.bar.style.display = u > 0 || !hasCrest ? '' : 'none';
    const w = u > 0 ? 1790 * track(M.bar, u) : 0;
    box(el.bar, 64, bottomTop, w, 78);
    el.open.node.style.display = hasCrest && u < 260 ? '' : 'none';
    paintBox(el.open, boxX, top, size, size, t, 'right');
    const plate = track(M.plate, u);
    box(el.plate, 64 + 324 * (1 - plate), bottomTop, 324 * plate, 78);
    el.plate.style.setProperty('--shift', `${(-324 * (1 - plate)).toFixed(1)}px`);
    el.name.style.opacity = track(M.name, u).toFixed(3);
    // Escudo: entra pela direita da caixa; na faixa fica na ponta, cortado.
    const enter = track(M.crest, t);
    box(el.imgClip, u > 0 ? 64 : boxX, u > 0 ? bottomTop - (1 - squash) * 14 : top, u > 0 ? 324 : size, u > 0 ? mix(96, 78, squash) : size);
    const s = mix(72, 92, squash);
    const restX = (size - 72) / 2;
    const x = u > 0 ? mix(boxX - 64 + restX, -12, move) : mix(size + 6, restX, enter);
    Object.assign(el.img.style, { left: `${x.toFixed(1)}px`, top: `${((u > 0 ? mix(96, 78, squash) : size) - s) / 2}px`, width: `${s.toFixed(1)}px`, height: `${s.toFixed(1)}px` });
    return u;
  }
  // Duas caixas que abrem do meio (agora, próximo jogo e resultado).
  function paintPair(t, cx, top, half, size) {
    el.open.forEach((b, i) => paintBox(b, i ? cx + 1 : cx - half - 1, top, half, size, t, i ? 'left' : 'right'));
  }
  const PAINT = {
    reporter(t) {
      el.parts.forEach(part => {
        const k = part.width / 229;
        const w = track(M.repW, t) * k;
        box(part.node, part.x + track(M.repX, t) * k, 944, w, 91);
        part.node.style.visibility = w > 0 ? '' : 'hidden';
        const shown = track(M.repText, t);
        part.node.style.setProperty('--clip', `${((1 - shown) * part.width).toFixed(0)}px`);
        part.node.style.setProperty('--alpha', shown.toFixed(3));
      });
    },
    interview(t) {
      el.parts.forEach(part => {
        const u = t - 1050;
        const k = track(M.squash, u);
        const size = 106;
        const cx = part.x + part.width / 2;
        const boxH = mix(size, 90, k);
        part.open.node.style.display = u < 110 ? '' : 'none';
        paintBox(part.open, mix(cx - 178, part.x, track(M.intBar, u)), mix(918, 934, k), size, boxH, t, 'right');
        const w = u > 60 ? Math.max(90, part.width * track(M.intBar, u)) : 0;
        box(part.bar, part.x, 934, w, 90);
        part.clip.style.cssText = `left:0;top:0;width:${part.width}px;height:90px;clip-path:inset(0 ${((1 - track(M.intText, u)) * (part.width - 100)).toFixed(0)}px 0 0)`;
        part.clip.style.opacity = u > 150 ? '1' : '0';
        const clip = part.img.parentNode;
        const boxX = mix(cx - 178, part.x, track(M.intBar, u));
        box(clip, boxX, mix(918, 934, k), u > 60 ? 90 : size, boxH);
        const enter = track(M.crest, t);
        const x = u > 0 ? mix(16, -27, track(M.intBar, u)) : mix(size + 4, 16, enter);
        Object.assign(part.img.style, { left: `${x.toFixed(1)}px`, top: `${((boxH - mix(74, 92, k)) / 2).toFixed(1)}px`, width: `${mix(74, 92, k).toFixed(1)}px`, height: `${mix(74, 92, k).toFixed(1)}px` });
      });
    },
    narrator(t) {
      const alpha = track(M.narBox, t);
      const move = track(M.narMove, t);
      const low = track(M.narLow, t);
      const top = view.title ? track(M.narTop, t) : 0;
      el.parts.forEach(part => {
        const x = 720 + part.x;
        box(part.box, x + (1 - move) * 60, 863, 480 - (1 - move) * 60, 98);
        part.box.style.opacity = alpha.toFixed(3);
        box(part.low, x, 961, 480 * mix(0.8, 1, low), part.line ? 52 : 14);
        part.low.style.opacity = low.toFixed(3);
        box(part.top, x - (1 - top) * 20, 807, 480, 56);
        part.top.style.opacity = top.toFixed(3);
      });
    },
    weather(t) {
      box(el.box, 712, 863, t >= 0 ? 497 * track(M.wBox, t) : 0, 80);
      box(el.low, 712, 942, 497 * track(M.wLow, t), view.line ? 58 : 8);
      const top = track(M.wTop, t);
      box(el.top, 765, 863 - 56 * top, 391, 56 * top);
      el.inner.style.transform = `translateX(${(track(M.wText, t) * 280).toFixed(1)}px)`;
      el.line.style.transform = `translateX(${(track(M.wLine, t) * 260).toFixed(1)}px)`;
    },
    news(t) {
      const tt = view.crest ? t : t + BAR_AT;
      const u = paintLeftBar(tt, Boolean(view.crest));
      const strip = el.two && u > 0 ? track(M.bar, u + 8) : 0;
      box(el.strip, 64, bottomTop, 1790 * strip, 32);
      [el.body, el.stripText].forEach(node => { node.style.opacity = track(M.body, u).toFixed(3); });
    },
    now(t) {
      const u = t - 950;
      const squash = track(M.squash, u);
      const half = mix(140, 199, squash);
      const size = mix(120, 78, squash);
      const top = mix(914, bottomTop, squash);
      const cx = mix(204, 263, squash);
      el.open.forEach(b => { b.node.style.display = u < 75 ? '' : 'none'; });
      paintPair(t, cx, top, half, size);
      el.plate.style.display = u >= 50 ? '' : 'none';
      box(el.plate, 64, bottomTop, 398, 78);
      el.names.forEach(node => { node.style.opacity = track(M.name, u + 100).toFixed(3); });
      const bar = u > 30 ? track(M.bar, u + 40) : 0;
      box(el.bar, 64, bottomTop, 398 * (bar > 0 ? 1 : 0) + 1392 * bar, 78);
      box(el.strip, 64, bottomTop, 398 * (bar > 0 ? 1 : 0) + 1392 * track(M.bar, u + 60), 32);
      el.strip.style.display = bar > 0 ? '' : 'none';
      [el.body, el.stripText].forEach(node => { node.style.opacity = track(M.body, u + 60).toFixed(3); });
      const tag = track(M.strip, u);
      box(el.tag, 64, bottomTop - 42 * tag, 392, 42 * tag);
      const enter = track(M.crest, t);
      box(el.imgClip, u > 50 ? 64 : cx - half, top, u > 50 ? 398 : half * 2, size);
      const s = mix(86, 82, squash);
      const from = half - s / 2;
      const rest = [half / 2 - s / 2, half * 1.5 - s / 2];
      const final = [-30, 350];
      el.img.forEach((img, i) => Object.assign(img.style, { left: `${(u > 0 ? mix(rest[i], final[i], track(M.boxMove, u + 50)) : mix(from, rest[i], enter)).toFixed(1)}px`, top: `${((size - s) / 2).toFixed(1)}px`, width: `${s.toFixed(1)}px`, height: `${s.toFixed(1)}px`, opacity: enter > 0 ? '1' : '0', clipPath: u > 0 || enter >= 1 ? '' : i ? `inset(0 0 0 ${Math.max(0, half - mix(from, rest[i], enter)).toFixed(0)}px)` : `inset(0 ${Math.max(0, mix(from, rest[i], enter) + s - half).toFixed(0)}px 0 0)` }));
    },
    duel(t) {
      const u = t - 960;
      const squash = track(M.squash, u);
      // Apresentação grande (Premiere 2026): mesmas etapas, caixas ~2,2× maiores e a faixa no alto (370–560).
      const big = Boolean(view.big);
      const wide = big ? 1378 : view.score ? 1138 : 928;
      const left = big ? 276 : view.score ? 390 : 496;
      const bandH = big ? 190 : view.score ? 84 : 78;
      const bandTop = big ? 370 : view.score ? 890 : 892;
      const openHalf = big ? 337 : 156;
      const half = mix(openHalf, wide / 2, track(M.duelW, u) * squash);
      const size = mix(big ? 352 : 156, bandH, squash);
      const top = mix(big ? 290 : 820, bandTop, squash);
      el.open.forEach(b => { b.node.style.display = u < 75 ? '' : 'none'; });
      paintPair(t, 960 - (view.score ? 1 : 0), top, half, size);
      const w = wide * (u >= 50 ? track(M.duelW, u) : 0);
      // Grande (01/12, 29:56): a faixa vai de 276 a 1654, igual à barra de cima (centro 965); o X fica no centro da tela.
      const plateX = big ? 965 - w / 2 : 959.5 - w / 2;
      box(el.plate, plateX, bandTop, w, bandH);
      el.plate.style.setProperty('--shift', `${((w - wide) / 2).toFixed(1)}px`);
      box(el.cross, big ? 960 - 32 - plateX - (w - wide) / 2 : wide / 2 - 17, 0, big ? 64 : 34, bandH);
      el.names.forEach(node => { node.style.opacity = track(M.duelName, u).toFixed(3); });
      if (el.scores) el.scores.forEach((node, i) => { const k = track(M.score, u); node.style.opacity = k.toFixed(3); node.style.transform = `translateX(${((1 - k) * (i ? -26 : 26)).toFixed(1)}px)`; });
      const topK = track(M.duelTop, u);
      const topBase = bandTop - (view.score ? 4 : big ? 5 : 0);
      box(el.top, big ? left : 959 - 407, topBase - el.topH * topK, big ? wide : 814, el.topH * topK);
      el.topIn.style.transform = `translateY(${((topK - 1) * 10).toFixed(1)}px)`;
      const low = track(M.duelBottom, u);
      box(el.edge, left, bandTop + bandH, u >= 230 ? wide : 0, view.score || big ? 8 : 5);
      box(el.bottom, left, bandTop + bandH + (big ? 8 : 5), view.bottom ? wide : 0, (big ? 65 : 51) * low);
      el.bottomIn.style.transform = `translateY(${((low - 1) * 20).toFixed(1)}px)`;
      box(el.foot, left, bandTop + bandH + 8, view.score && u >= 230 ? wide : 0, 12);
      const enter = track(M.crest, t);
      // Grande: ao achatar, os escudos acompanham a faixa (276–1654, centro 965).
      const clipLeft = (big ? 960 + 5 * squash : 960) - half;
      box(el.imgClip, clipLeft, top, half * 2, size);
      const s = mix(big ? 260 : 118, big ? 196 : view.score ? 94 : 96, squash);
      const from = half - s / 2;
      const rest = [half / 2 - s / 2, half * 1.5 - s / 2];
      const final = big ? [-26, half * 2 - s + 24] : view.score ? [-18, half * 2 - 74] : [-10, half * 2 - 80];
      el.img.forEach((img, i) => { const x = u > 0 ? mix(rest[i], final[i], squash) : mix(from, rest[i], enter); Object.assign(img.style, { left: `${x.toFixed(1)}px`, top: `${((size - s) / 2).toFixed(1)}px`, width: `${s.toFixed(1)}px`, height: `${s.toFixed(1)}px`, opacity: enter > 0 ? '1' : '0', clipPath: u > 0 || enter >= 1 ? '' : i ? `inset(0 0 0 ${Math.max(0, half - x).toFixed(0)}px)` : `inset(0 ${Math.max(0, x + s - half).toFixed(0)}px 0 0)` }); });
    },
    officials(t) {
      box(el.rows, 66 + track(M.offX, t), 1046 - el.height, 666, el.height);
      el.rows.style.visibility = t >= 0 ? '' : 'hidden';
      box(el.textClip, 0, 0, 556 * track(M.offText, t), el.height);
    },
    lineup(t) {
      const u = paintLeftBar(t, true);
      box(el.linesClip, 324, 0, 1466, 78);
      el.linesClip.style.opacity = track(M.body, u + 60).toFixed(3);
      const strip = track(M.strip, u - 60);
      box(el.formation, 220, bottomTop - 34 * strip, 168, 34 * strip);
      box(el.strip, 388, bottomTop - 34 * strip, 326, 34 * strip);
      box(el.stripClip, 0, 0, 326, 34);
      box(el.coach, 1530, bottomTop - 34 * strip, view.teams[el.team].coach ? 324 : 0, 34 * strip);
      const passed = line.at ? (frozen ? frozen.swap : now() - line.at) : 99999;
      const y = track(M.lineIn, passed);
      el.current.row.style.transform = `translateY(${(y * 78).toFixed(1)}px)`;
      el.current.tag.style.transform = `translateY(${(y * 34).toFixed(1)}px)`;
      if (el.previous) {
        const out = track(M.lineOut, passed);
        el.previous.row.style.transform = `translateY(${(out * 78).toFixed(1)}px)`;
        el.previous.tag.style.transform = `translateY(${(out * 34).toFixed(1)}px)`;
        if (passed > 100) { el.previous.row.remove(); el.previous.tag.remove(); el.previous = null; }
      }
    }
  };

  function frame() {
    if (!el) return;
    const t = frozen ? frozen.t : now() - start;
    PAINT[view.kind](t);
    const out = frozen ? frozen.out : leaveAt ? now() - leaveAt : -1;
    if (!frozen && out >= OUT_MS) { finishLeave(); return; }
    el.node.style.transform = out > 0 ? `translateY(${track(M.outY, out).toFixed(1)}px)` : '';
    el.node.style.opacity = out > 0 ? track(M.outAlpha, out).toFixed(3) : '1';
  }
  const moving = () => leaveAt || now() - start < enterMs(view.kind) + 80 || (line && line.at && now() - line.at < LINE_SWAP + 60);
  function loop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    const step = () => { if (!el) return; frame(); if (el && moving()) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    timer = setInterval(() => { if (!el) clearInterval(timer); else if (moving()) frame(); }, 100);
  }
  // Escalação no pé: linha por linha, depois o outro time, depois sai.
  function lineStep() {
    clearTimeout(next);
    if (!el || view.kind !== 'lineup' || leaveAt) return;
    const team = view.teams[el.team];
    if (line.index < team.lines.length - 1) {
      el.previous = el.current;
      line = { index: line.index + 1, at: now() };
      el.current = fillLine(line.index);
      loop();
      next = setTimeout(lineStep, LINE_MS + LINE_SWAP);
      return;
    }
    const following = el.team + 1;
    if (following < view.teams.length) { leave(() => { begin(view, { teamIndex: following }); }); return; }
    leave(null);
  }
  let afterLeave = null;
  function finishLeave() {
    const then = afterLeave;
    afterLeave = null;
    leaveAt = 0;
    if (then) { then(); return; }
    end();
  }
  function end() {
    clearTimeout(next);
    clearInterval(timer);
    cancelAnimationFrame(raf);
    if (el) el.node.remove();
    el = null;
    view = null;
    line = null;
    frozen = null;
    leaveAt = 0;
    source = '';
    afterLeave = null;
  }
  function leave(then) {
    if (!el || leaveAt) return;
    clearTimeout(next);
    afterLeave = then;
    leaveAt = now();
    loop();
  }
  function begin(fresh, options = {}) {
    root = document.getElementById('sportvTextRoot');
    if (!root) return false;
    clearTimeout(next);
    if (el) el.node.remove();
    view = fresh;
    leaveAt = 0;
    line = null;
    el = { node: make(`sptv-tx is-${view.kind}`, root) };
    BUILD[view.kind]();
    if (options.teamIndex) fillTeam(options.teamIndex);
    start = now() - (options.still ? enterMs(view.kind) + 200 : 0);
    if (view.kind === 'lineup') next = setTimeout(lineStep, enterMs('lineup') + LINE_MS);
    else if (!fixed) next = setTimeout(() => leave(null), (options.still ? 0 : enterMs(view.kind)) + hold);
    frame();
    loop();
    return true;
  }

  // ---- Pedidos do painel ----
  const READ = {
    name: (request, game) => nameView(request, game),
    interview: (request, game) => interviewView(request, game),
    text: (request, game) => newsView(request, game),
    matchup: (request, game, state) => matchupView(request, game, state.catalog),
    result: (request, game, state) => resultView(request, game, state.catalog),
    presentation: (request, game, state) => presentationView(game, state.catalog),
    venue: (request, game) => weatherView(game, request),
    officials: (request, game) => officialsView(game),
    lineup: (request, game) => lineupView((request.mode === 'both' ? ['home', 'away'] : [request.mode === 'away' ? 'away' : 'home']).map(side => window.Placar.model3LineupSnapshot(game, side)))
  };
  let memory = null;

  // requests: { name, interview, text, matchup, result, venue, officials, lineup } (os mesmos de sempre).
  function update(requests, game, state) {
    const ids = Object.fromEntries(Object.keys(READ).map(key => [key, Number((requests[key] || {}).id) || 0]));
    if (!state.active || !game) { memory = ids; if (el) end(); return; }
    if (el && currentGame !== game.id) end();
    if (el && state.blocked) end();
    const first = memory === null;
    const previous = memory || {};
    memory = ids;
    Object.keys(READ).forEach(key => {
      const request = requests[key] || {};
      const changed = first ? request.action === 'show' && request.fixed && ids[key] : ids[key] && ids[key] !== previous[key];
      if (!changed) return;
      if (request.action !== 'show') { if (source === key) leave(null); return; }
      if (state.blocked) return;
      const fresh = READ[key](request, game, state);
      if (!fresh) return;
      if (window.PlacarSportvMore && window.PlacarSportvMore.busy()) window.PlacarSportvMore.dismiss();
      const go = () => { source = key; currentGame = game.id; fixed = Boolean(request.fixed); hold = Math.max(1, Number(request.seconds) || 10) * 1000; begin(fresh, { still: first }); };
      if (el && !leaveAt) leave(go); else if (el) afterLeave = go; else go();
    });
  }

  // Abertura das duas caixas com os escudos (a mesma do Resultado com placar), para o placar do intervalo/fim
  // (01/12, 21-37-15, 1:01:05): as caixas abrem no meio, achatam na faixa e os escudos vão para as pontas.
  // paint(t) devolve u (t − 960): a faixa de quem chamou acompanha por ele.
  function opener(parent, crests) {
    const node = make('sptv-tx', parent);
    const o = { open: [openBox(node, 'light'), openBox(node, 'light')], clip: make('sptv-tx-clip', node) };
    o.img = crests.map(src => crest(o.clip, src));
    const wide = 1138; const bandH = 84; const bandTop = 890;
    return {
      node,
      paint(t) {
        const u = t - 960;
        const squash = track(M.squash, u);
        // Caixas medidas no ar: 240 × 240 cada, topo em 813; escudo de ~165 px.
        const half = mix(240, wide / 2, track(M.duelW, u) * squash);
        const size = mix(240, bandH, squash);
        const top = mix(813, bandTop, squash);
        o.open.forEach((b, i) => { b.node.style.display = u < 75 ? '' : 'none'; paintBox(b, i ? 960 : 959 - half - 1, top, half, size, t, i ? 'left' : 'right'); });
        const enter = track(M.crest, t);
        box(o.clip, 960 - half, top, half * 2, size);
        const s = mix(165, 94, squash);
        const from = half - s / 2;
        const rest = [half / 2 - s / 2, half * 1.5 - s / 2];
        const final = [-18, half * 2 - 74];
        o.img.forEach((img, i) => { const x = u > 0 ? mix(rest[i], final[i], squash) : mix(from, rest[i], enter); Object.assign(img.style, { left: `${x.toFixed(1)}px`, top: `${((size - s) / 2).toFixed(1)}px`, width: `${s.toFixed(1)}px`, height: `${s.toFixed(1)}px`, opacity: enter > 0 ? '1' : '0', clipPath: u > 0 || enter >= 1 ? '' : i ? `inset(0 0 0 ${Math.max(0, half - x).toFixed(0)}px)` : `inset(0 ${Math.max(0, x + s - half).toFixed(0)}px 0 0)` }); });
        return u;
      }
    };
  }

  window.PlacarSportvTexts = {
    update,
    opener,
    busy: () => Boolean(el),
    dismiss: () => leave(null),
    freeze: (t, out = -1, swap = 99999) => { frozen = t === null ? null : { t, out, swap }; frame(); if (t === null) loop(); },
    debug: () => ({ kind: view ? view.kind : null, source, leaving: Boolean(leaveAt), line: line ? line.index : null, team: el && el.team !== undefined ? el.team : null })
  };
})();
