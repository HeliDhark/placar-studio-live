(function () {
  'use strict';

  // Modelo SporTV (demanda oficial; mockup aprovado em 2026-11-28: imagens-sportv/mockups/sportv-vertical.html).
  // Placar vertical 2022 do pacote: uma linha por time (faixa de cor 12 px · sigla no branco · placar navy com o número
  // em ciano) e o relógio ciano embaixo ("1º 20:53"); acréscimo num quadrado navy ao lado do relógio; agregado num
  // quadrado ciano ao lado de cada linha; expulsões em cartões à esquerda. Entrada igual à transmissão: as siglas
  // entram, as linhas abrem com os nomes inteiros e o relógio por uns segundos e voltam à sigla. Gol (pacote "GC's gol
  // no placar"): a linha do time vira azul com o nome e a outra vira a faixa roxa com GOOOOOOOOOOOOL!.

  const X0 = 87;
  const Y0 = 54;
  const STRIP = 12;
  const SIG = 91;
  const SIG_OPEN = 303;
  const SIG_GOAL = 244;
  const NUM = 52;
  const ROW_H = 41;
  const GAP = 3;
  const ENTER_MS = 1600;
  const GOAL_MS = 2500;
  const STAT_IN = 420;

  // ---- Regras puras (testadas) ----
  const hex = value => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '');
  // Relógio: "1T 20:53" vira "1º 20:53" (prorrogação: "1ºP"); contexto em palavras (intervalo, fim, pênaltis…).
  const WORDS = { 'PRÉ-JOGO': 'PRÉ-JOGO', INTERVALO: 'INTERVALO', 'FIM 2T': 'FIM 2ºT', 'FIM TEMPO': 'FIM TEMPO', 'FIM REGULAMENTAR': 'FIM 2ºT', 'INT PRORROGAÇÃO': 'INTERVALO', 'INT. PRORROGAÇÃO': 'INTERVALO', 'FIM PR': 'FIM PRORR.', 'FIM DA PRORROGAÇÃO': 'FIM PRORR.', PENALIDADES: 'PÊNALTIS', PÊNALTIS: 'PÊNALTIS', FINAL: 'FIM DE JOGO' };
  // A fase aparece sempre, também no relógio corrido de 90 minutos ("2º 52:10"); prorrogação: "1ºP" e "2ºP". Em 1 tempo único, sem "1º".
  const PHASES = { FIRST_HALF: ['1º', ''], SECOND_HALF: ['2º', ''], EXTRA_FIRST: ['1º', 'P'], EXTRA_SECOND: ['2º', 'P'] };
  function clockView(clock, period = '', singleHalf = false) {
    const text = String((clock && clock.text) || '');
    const added = String((clock && clock.added) || '');
    const parts = /^([12])([TP]) (.+)$/.exec(text);
    const time = parts ? parts[3] : text;
    if (/^-?\d+:\d\d(\.\d+)?$/.test(time)) {
      const [phase, extra] = (singleHalf && period === 'FIRST_HALF') ? ['', ''] : (PHASES[period] || (parts ? [`${parts[1]}º`, parts[2] === 'P' ? 'P' : ''] : ['', '']));
      return { text: [phase + extra, time].filter(Boolean).join(' '), phase, extra, time, added, word: false };
    }
    const word = /^PÊN\./.test(text) ? text.replace(/^PÊN\./, 'PÊN') : WORDS[text] || text || 'PRÉ-JOGO';
    return { text: word, phase: '', extra: '', time: '', added: '', word: true };
  }
  // Faixa de cor: até três cores empilhadas (pacote: metades ou terços), de cima para baixo.
  function stripPaint(colors) {
    const list = (Array.isArray(colors) ? colors : []).map(hex).filter(Boolean).slice(0, 3);
    if (!list.length) return '#130b44';
    if (list.length === 1) return list[0];
    const step = 100 / list.length;
    return `linear-gradient(180deg,${list.map((color, i) => `${color} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`).join(',')})`;
  }
  // Pênaltis em andamento: total de cada lado na caixa do relógio.
  function shootText(game) {
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) ? penalties.rounds : [];
    const total = side => rounds.reduce((sum, round) => sum + (((round && round[side]) || []).filter(value => value === true).length), 0);
    return `PÊN ${total('home')} × ${total('away')}`;
  }
  // Cores da faixa: as escolhidas no Banco (2 ou 3), senão principal e secundária, senão só a principal.
  // Preto fica preto (como na transmissão), sem o clareamento dos outros modelos.
  function teamColors(team, side) {
    const value = team || {};
    const manual = (Array.isArray(value.stripColors) ? value.stripColors : []).map(hex).filter(Boolean).slice(0, 3);
    if (manual.length >= 2) return manual;
    const primary = hex(value.primary) || (side === 'away' ? '#1769d2' : '#e33b2f');
    const secondary = hex(value.secondary);
    return secondary && secondary !== primary ? [primary, secondary] : [primary];
  }
  function sportvSnapshot(game, now = Date.now()) {
    const base = window.PlacarGeometricoRules.geoSnapshot(game, now);
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const P = window.Placar;
    ['home', 'away'].forEach(side => { base[side] = { ...base[side], colors: teamColors(teams[side], side) }; });
    let clock = clockView(base.clock, match.period, Number(match.halves) === 1);
    if (match.period === 'PENALTY_WAIT' || match.period === 'PENALTIES') clock = { text: shootText(game), phase: '', extra: '', time: '', added: '', word: true };
    const aggregate = match.aggregateEnabled && P.model3Aggregate ? P.model3Aggregate(game) : null;
    const empty = match.period === 'PRE_GAME' || match.period === 'WARMUP';
    return { ...base, clock, aggregate, empty };
  }
  // Estatística do Ao vivo: rótulo em maiúsculas e os dois valores.
  function statView(stat) {
    if (!stat) return null;
    return { label: String(stat.label || '').toLocaleUpperCase('pt-BR'), home: String(stat.home == null ? '' : stat.home), away: String(stat.away == null ? '' : stat.away) };
  }

  // ---- Movimento medido na transmissão, quadro a quadro (60 por segundo): D:\\2026-11-01 18-10-29.mp4, 21:46 (entrada),
  // 21:52 (nomes) e 32:23 (saída). Tempo em ms desde o primeiro quadro; x a partir da faixa de cor, y a partir da emenda.
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      if (t <= points[i][0]) { const [a, va] = points[i - 1]; const [b, vb] = points[i]; return va + ((vb - va) * (t - a)) / (b - a); }
    }
    return points[points.length - 1][1];
  }
  const M = {
    lineL: [[0, 80], [8, 70], [25, 52], [42, 28], [58, 13], [75, 6], [92, 6], [108, 2], [150, 2], [225, 3], [260, 0]],
    lineR: [[0, 80], [8, 90], [25, 107], [42, 130], [58, 147], [75, 151], [92, 154], [108, 156], [225, 155]],
    cyanL: [[42, 78], [58, 75], [75, 73], [92, 69], [108, 65], [125, 57], [142, 45], [158, 34], [175, 33], [225, 32], [242, 34], [258, 40], [275, 51], [292, 60], [308, 68], [325, 73], [342, 77], [358, 80], [375, 83], [392, 85], [408, 86], [442, 90], [475, 91.5], [525, 92]],
    cyanR: [[42, 78], [58, 81], [75, 86], [92, 89], [108, 93], [125, 100], [142, 113], [158, 129], [175, 157], [200, 156], [400, 156], [500, 155]],
    cyanTop: [[0, 3], [300, 3], [342, 4], [375, 8], [392, 10], [408, 14], [425, 20], [442, 25], [458, 28], [475, 31], [492, 33], [508, 35.5], [525, 37.5], [558, 39.5], [592, 41.5], [640, 42.5], [780, 42.5], [792, 41], [808, 36], [825, 31], [842, 23], [858, 14], [875, 9], [892, 6.5], [908, 3.5], [925, 1.5]],
    cyanBottom: [[0, 10], [300, 10], [342, 9], [375, 8]],
    lineAlpha: [[0, 0.6], [225, 0.75]],
    digitScale: [[1225, 1.1], [1400, 1]],
    textX: [[1225, -2.5], [1450, 0]],
    cyanAlpha: [[0, 0.85], [200, 0.9], [235, 0.78], [290, 0.78], [325, 1], [1100, 1], [1240, 0]],
    blockL: [[217, 31], [225, 30], [242, 25], [258, 15], [275, 3], [292, -5], [308, -9], [342, -9], [358, -8], [375, -7], [392, -6], [408, -5], [425, -4], [442, -3], [458, -2], [475, -1.5], [492, -1], [510, 0]],
    blockR: [[217, 31], [242, 33], [258, 40], [275, 51], [292, 60], [308, 68], [325, 73], [342, 77], [358, 80], [375, 83], [392, 85], [408, 86], [442, 90], [475, 90.5], [520, 91], [675, 91], [692, 90.5], [708, 88], [725, 85], [742, 80], [758, 75], [775, 68], [792, 61], [808, 55], [825, 49], [842, 41], [858, 35], [875, 29], [892, 23], [908, 19], [925, 15], [942, 12.5], [960, 12]],
    half: [[217, 8], [375, 8], [392, 9.5], [408, 14.3], [425, 19.5], [442, 23.5], [458, 27], [475, 29.5], [492, 31.2], [508, 32.8], [525, 34.4], [542, 35.5], [558, 36.5], [575, 37.3], [592, 37.9], [608, 38.5], [642, 39.2], [675, 40], [708, 41], [742, 42], [780, 42.5]],
    textShift: [[684, 9], [730, 9], [742, 8], [775, 7.4], [792, 6.4], [808, 5.6], [825, 4.2], [842, 3.4], [875, 2.2], [908, 1.4], [992, 0.8], [1090, 0]],
    navy: [[792, 0.25], [842, 0.4], [858, 0.55], [875, 0.75], [892, 0.95], [908, 1]],
    digitShift: [[858, 14], [875, 11], [892, 9], [908, 7.5], [925, 6], [942, 5], [975, 3.8], [1020, 2.6], [1075, 1], [1130, 0]],
    stack: [[1060, 0], [1067, 0.07], [1083, 0.35], [1100, 0.6], [1117, 0.78], [1133, 0.88], [1160, 0.96], [1200, 1]],
    sig: [[1225, 79], [1242, 80], [1258, 81.5], [1275, 83], [1292, 84.5], [1308, 86], [1325, 87.5], [1342, 88.5], [1375, 89.7], [1408, 90.6], [1450, 91]],
    clockX: [[1142, -140], [1158, -115], [1175, -92], [1192, -67], [1208, -51], [1225, -41], [1242, -31], [1258, -26], [1275, -20], [1292, -16], [1308, -12], [1325, -10], [1342, -8], [1358, -7], [1408, -3], [1492, -1], [1560, 0]],
    clockAlpha: [[1142, 0], [1158, 0.45], [1175, 0.65], [1192, 1]],
    extras: [[1400, 0], [1580, 1]]
  };
  const ENTRY_END = 1600;
  function entryAt(t) {
    const at = key => track(M[key], t);
    return {
      line: t >= 0 && t < 330 ? [at('lineL'), at('lineR')] : null,
      cyan: t >= 42 && t < 1240 ? { x0: at('cyanL'), x1: at('cyanR'), top: -at('cyanTop'), bottom: t < 375 ? at('cyanBottom') : at('cyanTop'), alpha: at('cyanAlpha') } : null,
      block: t >= 217 ? { x0: at('blockL'), x1: at('blockR') } : null,
      half: t >= 217 ? at('half') : 0,
      base: t >= 650, text: t >= 684, textShift: at('textShift'),
      navy: t < 792 ? 0 : at('navy'), digit: t >= 842, digitShift: at('digitShift'),
      lineAlpha: at('lineAlpha'), digitScale: at('digitScale'), textX: at('textX'), stack: at('stack'), sig: at('sig'), clockX: at('clockX'), clockAlpha: at('clockAlpha'), extras: at('extras')
    };
  }
  // Nomes inteiros: quanto a linha já abriu (0 a 1). O visitante vem 50 ms atrás; fechar é o mesmo caminho de volta.
  const OPEN_TRACK = [[0, 0], [16, 0.03], [33, 0.04], [50, 0.06], [66, 0.1], [83, 0.155], [100, 0.24], [116, 0.345], [133, 0.44], [150, 0.52], [166, 0.587], [183, 0.64], [200, 0.687], [216, 0.725], [233, 0.763], [250, 0.796], [266, 0.82], [283, 0.843], [300, 0.863], [333, 0.896], [366, 0.924], [400, 0.94], [433, 0.962], [466, 0.976], [500, 0.984], [550, 0.993], [620, 1]];
  const OPEN_MS = 620;
  const OPEN_LAG = 50;
  // Nomes: largura, sigla sumindo e nome surgindo (fusão).
  function openAt(ms) { return { width: SIG + (SIG_OPEN - SIG) * track(OPEN_TRACK, ms), abbr: track([[85, 1], [149, 0.8], [216, 0.5], [242, 0]], ms), name: track([[200, 0], [249, 0.33], [283, 0.45], [366, 0.72], [480, 1]], ms) }; }
  // Saída: o relógio sobe para trás das linhas e tudo volta pelo caminho da entrada, um pouco mais depressa.
  const LEAVE_CLOCK = 300;
  const LEAVE_SPEED = 1.25;
  function leaveAt(t, from) {
    const start = Math.min(1235, from);
    return { clock: Math.min(1, t / 110), line: t < 230, entry: t < LEAVE_CLOCK ? start : start - (t - LEAVE_CLOCK) * LEAVE_SPEED, done: t >= LEAVE_CLOCK && start - (t - LEAVE_CLOCK) * LEAVE_SPEED <= 0 };
  }
  // Cor do bloco da entrada: a de baixo da faixa; as outras descem por cima dela no fim.
  const blockColor = colors => { const list = (Array.isArray(colors) ? colors : []).map(hex).filter(Boolean).slice(0, 3); return list[list.length - 1] || '#130b44'; };

  // Gol, medido quadro a quadro (32:20,27): o escudo entra por cima da outra linha, o roxo aparece e cresce, a linha do
  // time estica e o azul sobe da emenda com o nome; uma onda percorre o GOOOL; o número velho sai por cima e o novo
  // entra por baixo; no fim tudo recolhe. x a partir da faixa de cor (X0).
  const G = {
    sig: [[110, 91], [125, 94], [142, 103], [158, 115], [175, 136], [192, 158], [208, 174], [225, 186], [242, 196], [258, 204], [275, 211], [292, 216], [308, 224], [358, 229], [375, 234], [400, 238], [425, 240], [442, 242], [508, 244], [2095, 244], [2125, 226], [2142, 205], [2158, 177], [2175, 165], [2192, 154], [2208, 130], [2242, 115], [2308, 103], [2342, 96], [2400, 91]],
    purple: [[100, 103], [108, 103], [125, 106], [142, 116], [158, 135], [175, 162], [192, 183], [208, 210], [225, 227], [242, 241], [258, 253], [275, 261], [292, 268], [308, 279], [358, 287], [375, 293], [392, 297], [425, 300], [458, 304], [475, 306], [508, 308], [2085, 308], [2125, 273], [2142, 245], [2158, 200], [2175, 170], [2192, 141], [2208, 79], [2242, 49], [2300, 26], [2325, 12], [2340, 0]],
    crest: [[0, 0], [25, 3], [58, 6], [92, 12], [108, 15], [125, 20], [142, 24], [158, 27.5], [175, 30], [192, 32], [225, 34], [258, 36], [358, 38], [2192, 38], [2208, 36], [2242, 34], [2308, 24], [2325, 19], [2342, 13], [2375, 9], [2425, 5], [2475, 0]],
    blue: [[165, 0], [175, 4], [192, 12], [208, 17], [225, 23], [242, 27], [258, 29], [275, 31], [308, 33.5], [358, 35.5], [392, 37.5], [442, 39.5], [480, 41], [1960, 41], [2000, 40], [2042, 39], [2092, 37.5], [2142, 34], [2175, 31.5], [2192, 30], [2208, 25], [2242, 22], [2275, 17], [2308, 11], [2340, 0]],
    front: [[100, 0.3], [108, 0.8], [125, 1.6], [142, 2.4], [158, 3.4], [175, 4.2], [192, 5.2], [208, 6.8], [225, 8], [242, 9.3], [258, 10], [275, 11], [292, 12.6], [308, 14.2], [350, 15.5]],
    wave: [[100, -2.2], [108, -1.6], [125, -0.9], [142, -0.4], [158, 0], [192, 0.5], [208, 0.9], [225, 1.6], [242, 2.1], [258, 2.8], [275, 3.4], [292, 4], [308, 4.7], [358, 6], [375, 6.8], [392, 7.4], [425, 8.7], [442, 9.5], [458, 10.4], [475, 11.2], [508, 12.8], [525, 13.4], [558, 14.3], [592, 15.2], [650, 16.4], [680, 18]],
    spread: [[100, 0.6], [142, 0.62], [175, 0.68], [208, 0.75], [258, 0.79], [292, 0.85], [308, 0.875], [358, 0.91], [392, 0.93], [425, 0.945], [458, 0.965], [508, 0.985], [592, 1]],
    oldNum: [[460, 0], [475, -4], [492, -9], [505, -18], [520, -42]],
    newNum: [[770, 38], [800, 28], [820, 16], [842, 6], [875, 0]]
  };
  function goalAt(t) {
    const at = key => track(G[key], t);
    return { sig: at('sig'), purple: t < 100 ? 0 : at('purple'), crest: at('crest'), blue: at('blue'), front: at('front'), wave: at('wave'), spread: at('spread'), oldNum: t < 520 ? at('oldNum') : null, newNum: t >= 770 ? at('newNum') : null };
  }
  // Altura da letra i na onda (0 no chão, 1 na crista): uns cinco caracteres de largura.
  function waveAt(i, center) { const k = Math.max(0, Math.min(1, (2.8 - Math.abs(i - center)) / 1.9)); return k * k * (3 - 2 * k); }

  window.PlacarSportvRules = { goalAt, waveAt, GOAL_MS, entryAt, openAt, leaveAt, blockColor, ENTRY_END, OPEN_MS, OPEN_LAG, clockView, stripPaint, teamColors, shootText, sportvSnapshot, statView, SIZES: { X0, Y0, STRIP, SIG, SIG_OPEN, SIG_GOAL, NUM, ROW_H, GAP } };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  // Entrada, nomes e saída: medidas quadro a quadro lá em cima (entryAt, openAt, leaveAt).
  // Gol: a faixa azul com o nome entra da esquerda sobre a linha do time (número vazio, depois o novo), a faixa roxa
  // com o escudo e o GOOOOL (letras girando) entra sobre a outra; o relógio fica; as faixas recolhem para a esquerda.
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const span = (t, a, b) => ease((t - a) / (b - a));
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  // Varredura: amount 0..1 mostra da esquerda para a direita (fromRight: some para a esquerda ao voltar).
  const wipe = (node, amount) => { node.style.clipPath = amount >= 1 ? '' : `inset(0 ${((1 - Math.max(0, amount)) * 100).toFixed(2)}% 0 0)`; };
  // Desde o primeiro quadro da entrada: 21:46,92 → nomes 21:52,59 → de volta às siglas 22:02,4.
  const NAMES_AT = 5680;
  const NAMES_UNTIL = 15480;
  const GOL_LETTERS = 'GOOOOOOOOOOOOL!';

  let root = null;
  let el = null;
  let snap = null;
  let shown = false;
  let forcedOpen = false;
  let phase = 'hidden'; // hidden | entering | shown | leaving
  let phaseStart = 0;
  let goal = null; // { side, start, crest, name }
  const displayed = { home: null, away: null };
  let stat = null;
  let raf = 0;
  let enteredAt = 0; // início da entrada (o relógio dos nomes)
  let leaveFrom = 0;
  let lastTick = 0;
  const rowOpen = { home: 0, away: 0 }; // ms já abertos (0 a OPEN_MS)
  const rowLag = { home: 0, away: 0 };
  let wasOpen = false;
  let frozenGoal = null;
  let frozenOpen = null;
  let frozen = null; // quadro fixo da entrada (testes e comparação com o vídeo)

  function build() {
    root.textContent = '';
    const board = make('sptv-board', root);
    el = { board };
    el.rows = make('sptv-rows', board);
    ['home', 'away'].forEach(side => {
      const row = make(`sptv-row is-${side}`, el.rows);
      el[`${side}Row`] = row;
      el[`${side}Strip`] = make('sptv-strip', row);
      el[`${side}Sig`] = make('sptv-sig', row);
      el[`${side}Num`] = make('sptv-num', row);
      el[`${side}Reds`] = make('sptv-reds', board);
      el[`${side}Agg`] = make('sptv-agg', board);
      row.style.left = '0px';
      row.style.top = `${side === 'home' ? 0 : ROW_H + GAP}px`;
      // Bloco da cor do time (entrada) e, por cima dele, a sigla e o nome.
      el[`${side}Block`] = make('sptv-block', el.rows);
      el[`${side}Stack`] = make('sptv-block', el.rows);
      const text = make('sptv-text', el.rows);
      el[`${side}Text`] = text;
      el[`${side}Abbr`] = make('is-abbr', text, 'span');
      el[`${side}Name`] = make('is-name', text, 'span');
    });
    Object.assign(el.rows.style, { left: `${X0}px`, top: `${Y0}px`, height: `${2 * ROW_H + GAP}px` });
    // A linha fina que começa tudo e o ciano que nasce nela, cobre os números e fecha na emenda.
    el.line = make('sptv-line', el.rows);
    el.cyan = make('sptv-cyan', el.rows);
    el.clockClip = make('sptv-clockclip', board);
    Object.assign(el.clockClip.style, { left: '0px', top: `${Y0 + 2 * ROW_H + GAP}px` });
    el.clock = make('sptv-clock', el.clockClip);
    el.clockIn = make('sptv-clock-in', el.clock);
    el.clockPhase = make('sptv-clock-phase', el.clockIn, 'span');
    el.clockExtra = make('sptv-clock-extra', el.clockIn, 'span');
    el.clockTime = make('sptv-clock-time', el.clockIn, 'span');
    Object.assign(el.clock.style, { left: `${X0}px`, top: `${GAP}px` });
    el.added = make('sptv-added', board);
    Object.assign(el.added.style, { left: `${X0 + 160}px`, top: `${Y0 + 2 * (ROW_H + GAP)}px` });
    // Gol: o azul que sobe na linha do time (nome) e a faixa roxa na outra (escudo + GOOOL).
    el.goalRow = make('sptv-goal-row', board);
    el.goalName = make('sptv-goal-name', el.goalRow);
    el.goalNameText = make('', el.goalName, 'span');
    el.gol = make('sptv-gol', board);
    el.golPurple = make('sptv-gol-purple', el.gol);
    el.golText = make('sptv-gol-text', el.golPurple);
    el.golLetters = GOL_LETTERS.split('').map(letter => { const node = make('', el.golText, 'span'); node.textContent = letter; return node; });
    el.golCrest = make('sptv-gol-crest', el.gol);
    el.golImg = make('', el.golCrest, 'img');
    el.golImg.alt = '';
    el.golImg.referrerPolicy = 'no-referrer';
    [el.goalRow, el.gol].forEach(node => { node.style.left = `${X0}px`; node.style.display = 'none'; });
    el.stat = make('sptv-stat', root);
    el.stat.style.display = 'none';
    el.statHomeCrest = make('sptv-stat-crest is-home', el.stat);
    el.statHomeImg = make('', el.statHomeCrest, 'img');
    el.statHome = make('sptv-stat-pct', el.stat);
    el.statLabel = make('sptv-stat-label', el.stat);
    el.statLabelText = make('', el.statLabel, 'span');
    el.statAway = make('sptv-stat-pct', el.stat);
    el.statAwayCrest = make('sptv-stat-crest is-away', el.stat);
    el.statAwayImg = make('', el.statAwayCrest, 'img');
    [el.statHomeImg, el.statAwayImg].forEach(img => { img.alt = ''; img.referrerPolicy = 'no-referrer'; });
  }

  function setCrest(img, src) {
    if (!src) { img.style.visibility = 'hidden'; img.dataset.src = ''; return; }
    if (img.dataset.src === src) return;
    img.dataset.src = src;
    img.dataset.proxy = '';
    img.style.visibility = '';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); return; }
      img.style.visibility = 'hidden';
    };
    img.src = src;
  }

  // Nomes inteiros: uns segundos depois da entrada (como na transmissão) ou pelo "Nome no placar" / campo open.
  function isOpen(now) {
    if (goal) return false; // o gol ocupa as linhas; os nomes voltam depois
    if (forcedOpen) return true;
    if (phase !== 'shown') return false;
    const t = now - enteredAt;
    return t >= NAMES_AT && t < NAMES_UNTIL;
  }

  // Texto centralizado numa caixa de `box` px: aperta para caber em `room`. Maior que a caixa, ele começa na esquerda dela.
  function fit(label, box, room) {
    label.style.transform = '';
    label.style.transformOrigin = '';
    const width = label.scrollWidth;
    if (width <= room) return;
    const scale = `scaleX(${(room / width).toFixed(3)})`;
    if (width > box) { label.style.transformOrigin = '0 50%'; label.style.transform = `translateX(${((box - room) / 2).toFixed(1)}px) ${scale}`; } else label.style.transform = scale;
  }

  // Preso pelo meio (sigla e nome das linhas): aperta para os dois lados. A fonte pode chegar depois: mede de novo.
  function fitCenter(label, room) {
    const apply = () => { label.style.transform = ''; if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(3)})`; };
    apply();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(apply);
  }
  // Relógio: "2º 112:30" ou "FIM DE JOGO" apertam para caber na caixa.
  function fitClock() {
    el.clockIn.style.transform = '';
    const width = el.clockIn.offsetWidth;
    // Palavra centralizada: aperta pelo meio; maior que a caixa, ela começa na esquerda.
    const word = el.clock.classList.contains('is-word');
    // Só o tempo (jogo de tempo único, sem "1º"): centralizado na caixa, como a palavra.
    const centered = word || !el.clock.classList.contains('has-phase');
    el.clockIn.style.transformOrigin = centered && width <= 155 ? '50% 50%' : '0 50%';
    if (width > 139) el.clockIn.style.transform = `${word && width > 155 ? 'translateX(8px) ' : ''}scaleX(${(139 / width).toFixed(3)})`;
  }
  // Abre e fecha cada linha no ritmo da transmissão (o visitante um pouco atrás).
  function advanceOpen(now, open) {
    const dt = Math.max(0, Math.min(1000, now - lastTick));
    lastTick = now;
    if (open !== wasOpen) { wasOpen = open; rowLag.home = 0; rowLag.away = OPEN_LAG; }
    const speed = phase === 'leaving' ? 2.4 : 1;
    ['home', 'away'].forEach(side => {
      let step = dt;
      if (rowLag[side] > 0) { const wait = Math.min(rowLag[side], step); rowLag[side] -= wait; step -= wait; }
      rowOpen[side] = Math.max(0, Math.min(OPEN_MS, rowOpen[side] + (open ? step : -step * speed)));
    });
  }
  const rowsMoving = () => ['home', 'away'].some(side => (wasOpen ? rowOpen[side] < OPEN_MS : rowOpen[side] > 0));

  // entry: medidas do instante da entrada/saída (entryAt).
  function paint(now, entry) {
    if (!snap || !el) return;
    ['home', 'away'].forEach(side => {
      const team = snap[side];
      const open = openAt(rowOpen[side]);
      const goalWidth = goal && goal.side === side ? goalAt(goalTime(now)).sig : 0;
      const sig = Math.max(rowOpen[side] > 0 ? open.width : entry.sig, goalWidth > SIG ? goalWidth : 0);
      const num = rowOpen[side] > 0 || goalWidth > SIG ? NUM : STRIP + SIG + NUM - STRIP - entry.sig;
      const extra = sig - entry.sig; // nomes abertos: as peças da entrada/saída acompanham a largura
      el[`${side}Sig`].style.width = `${sig}px`;
      el[`${side}Num`].style.width = `${num}px`;
      const strip = el[`${side}Strip`];
      strip.style.background = stripPaint(team.colors);
      // Metade de cada linha, da emenda para fora.
      const row = el[`${side}Row`];
      const reach = Math.max(0, Math.min(ROW_H, entry.half - GAP / 2));
      const inset = ROW_H - reach;
      const clip = side === 'home' ? `inset(${inset.toFixed(2)}px 0 0 0)` : `inset(0 0 ${inset.toFixed(2)}px 0)`;
      row.style.clipPath = inset > 0.01 ? clip : '';
      row.style.visibility = entry.base ? '' : 'hidden';
      const top = side === 'home' ? ROW_H - reach : ROW_H + GAP;
      const block = el[`${side}Block`];
      const stack = el[`${side}Stack`];
      block.style.display = entry.block && entry.stack < 1 ? '' : 'none';
      stack.style.display = entry.block && entry.stack > 0 && entry.stack < 1 ? '' : 'none';
      if (entry.block) {
        const right = entry.block.x1 > 12.5 ? entry.block.x1 + extra * Math.min(1, (entry.block.x1 - 12) / 79) : entry.block.x1;
        Object.assign(block.style, { left: `${entry.block.x0.toFixed(2)}px`, width: `${Math.max(0, right - entry.block.x0).toFixed(2)}px`, top: `${top}px`, height: `${reach}px`, background: blockColor(team.colors) });
        Object.assign(stack.style, { left: '0px', width: `${STRIP}px`, top: `${side === 'home' ? 0 : ROW_H + GAP}px`, height: `${ROW_H}px`, background: stripPaint(team.colors), clipPath: `inset(0 0 ${((1 - entry.stack) * 100).toFixed(1)}% 0)` });
      }
      // Sigla e nome: por cima do bloco, saindo da emenda.
      const text = el[`${side}Text`];
      const shift = (side === 'home' ? 1 : -1) * entry.textShift;
      Object.assign(text.style, { left: `${STRIP}px`, width: `${goalWidth > SIG ? Math.max(SIG, rowOpen[side] > 0 ? open.width : SIG) : sig}px`, top: `${side === 'home' ? 0 : ROW_H + GAP}px`, visibility: entry.text ? '' : 'hidden' });
      const abbr = el[`${side}Abbr`];
      const name = el[`${side}Name`];
      if (abbr.textContent !== team.abbr) { abbr.textContent = team.abbr; fitCenter(abbr, SIG - 12); }
      if (name.textContent !== team.name) { name.textContent = team.name; fitCenter(name, SIG_OPEN - 16); }
      abbr.style.opacity = String(open.abbr);
      name.style.opacity = String(open.name);
      text.style.transform = shift || entry.textX ? `translate(${entry.textX.toFixed(2)}px, ${shift.toFixed(2)}px)` : '';
      const number = el[`${side}Num`];
      number.classList.toggle('is-empty', Boolean(snap.empty) || !entry.digit);
      // O fundo do número escurece do ciano fechado até o azul-marinho (opaco, como no ar).
      const tone = (a, b) => Math.round(a + (b - a) * entry.navy);
      number.style.background = entry.navy >= 1 ? '' : `rgb(${tone(8, 19)},${tone(150, 11)},${tone(165, 68)})`;
      number.style.setProperty('--scale', entry.digitScale.toFixed(3));
      number.style.setProperty('--shift', `${((side === 'home' ? 1 : -1) * entry.digitShift).toFixed(2)}px`);
      // Expulsões: cartões à esquerda da faixa (pacote: 16 px, passo 12).
      const reds = el[`${side}Reds`];
      const count = Math.max(0, Math.min(5, team.reds || 0));
      if (reds.childElementCount !== count) { reds.textContent = ''; for (let i = 0; i < count; i += 1) { const card = make('sptv-card', reds, 'i'); card.style.left = `${-25 - i * 12}px`; card.style.zIndex = String(10 - i); } }
      Object.assign(reds.style, { left: `${X0}px`, top: `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px`, opacity: String(entry.extras) });
      // Agregado: quadrado ciano colado à linha (anda junto quando a linha estica).
      const agg = el[`${side}Agg`];
      agg.style.display = snap.aggregate ? '' : 'none';
      if (snap.aggregate) {
        agg.textContent = String(snap.aggregate[side]);
        Object.assign(agg.style, { left: `${X0 + STRIP + sig + num + 5}px`, top: `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px`, opacity: String(entry.extras) });
      }
    });
    const clock = snap.clock || { text: '', added: '', word: true };
    el.clock.classList.toggle('is-word', Boolean(clock.word));
    if (el.clock.dataset.text !== clock.text) {
      el.clock.dataset.text = clock.text;
      el.clockPhase.textContent = clock.phase || '';
      el.clockExtra.textContent = clock.extra || '';
      el.clockTime.textContent = clock.word ? clock.text : clock.time;
      el.clock.classList.toggle('has-phase', Boolean(clock.phase));
      el.clock.classList.toggle('has-extra', Boolean(clock.extra));
      fitClock();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitClock);
    }
    // "+5" como no ar (01/12, 24:21): número branco grande, "+" menor.
    if (clock.added && el.added.dataset.value !== String(clock.added)) {
      el.added.dataset.value = String(clock.added);
      const raw = String(clock.added);
      const plus = document.createElement('small');
      plus.textContent = raw.startsWith('+') ? '+' : '';
      el.added.replaceChildren(plus, document.createTextNode(raw.replace(/^\+/, '')));
    }
    el.added.classList.toggle('is-shown', Boolean(clock.added && entry.extras > 0.05));
    el.added.style.opacity = clock.added ? String(entry.extras) : '0';
    const seam = ROW_H + GAP / 2;
    const extra = openAt(Math.max(rowOpen.home, rowOpen.away)).width - SIG;
    el.line.style.display = entry.line ? '' : 'none';
    if (entry.line) Object.assign(el.line.style, { left: `${entry.line[0].toFixed(2)}px`, width: `${(entry.line[1] - entry.line[0]).toFixed(2)}px`, top: `${seam - 1}px`, height: '9px', opacity: entry.lineAlpha.toFixed(2) });
    el.cyan.style.display = entry.cyan ? '' : 'none';
    if (entry.cyan) Object.assign(el.cyan.style, { left: `${(entry.cyan.x0 + extra).toFixed(2)}px`, width: `${(entry.cyan.x1 - entry.cyan.x0).toFixed(2)}px`, top: `${(seam + entry.cyan.top).toFixed(2)}px`, height: `${(entry.cyan.bottom - entry.cyan.top).toFixed(2)}px`, opacity: entry.cyan.alpha.toFixed(3) });
  }

  function setNumber(node, old, nu, k) {
    const key = `${old}|${nu}|${k >= 1 ? 1 : k.toFixed(2)}`;
    if (node.dataset.key === key) return;
    node.dataset.key = key;
    if (k >= 1 || old === nu) { node.innerHTML = `<b style="top:0">${nu}</b>`; return; }
    node.innerHTML = `<b style="top:${-ROW_H * k}px">${old}</b><b style="top:${ROW_H - ROW_H * k}px">${nu}</b>`;
  }

  function frame(now) {
    if (!el) return;
    // Fases pelo tempo, não pelos quadros: o navegador pode atrasar o desenho e o estado segue certo.
    if (phase === 'entering' && now - phaseStart >= ENTER_MS) { phase = 'shown'; phaseStart += ENTER_MS; }
    if (phase === 'leaving' && leaveAt(now - phaseStart, leaveFrom).done) { phase = 'hidden'; rowOpen.home = 0; rowOpen.away = 0; wasOpen = false; }
    let time = ENTRY_END;
    let leave = null;
    if (frozen !== null) time = frozen;
    else if (phase === 'hidden') time = -1;
    else if (phase === 'entering') time = now - phaseStart;
    else if (phase === 'leaving') { leave = leaveAt(now - phaseStart, leaveFrom); time = leave.entry; }
    advanceOpen(now, isOpen(now));
    if (frozen !== null && frozenOpen !== null) { rowOpen.home = Math.max(0, Math.min(OPEN_MS, frozenOpen)); rowOpen.away = Math.max(0, Math.min(OPEN_MS, frozenOpen - OPEN_LAG)); }
    const entry = entryAt(Math.max(-1, time));
    paint(now, entry);
    el.board.style.visibility = phase === 'hidden' && frozen === null ? 'hidden' : '';
    // Relógio: desliza da esquerda na entrada; na saída sobe para trás das linhas (sobra um fio ciano por um instante).
    if (leave) {
      const k = leave.clock;
      el.clock.style.transform = `translate(${(-14 * k).toFixed(2)}px, ${(-40 * k - (k >= 1 && !leave.line ? 6 : 0)).toFixed(2)}px)`;
      el.clock.style.opacity = entryAt(Math.min(leaveFrom, ENTRY_END)).clockAlpha > 0 ? '1' : '0';
      el.added.style.opacity = String(1 - k);
    } else {
      el.clock.style.transform = entry.clockX ? `translateX(${entry.clockX.toFixed(2)}px)` : '';
      el.clock.style.opacity = String(entry.clockAlpha);
    }
    // Números (fora do gol): trocam na hora.
    const target = { home: snap ? snap.homeScore : 0, away: snap ? snap.awayScore : 0 };
    frameGoal(now, target);
    ['home', 'away'].forEach(side => {
      if (goal && goal.side === side) return;
      if (displayed[side] === null || displayed[side] !== target[side]) displayed[side] = target[side];
      setNumber(el[`${side}Num`], displayed[side], displayed[side], 1);
    });
    frameStat(now);
  }

  const goalTime = now => (frozenGoal !== null ? frozenGoal : now - goal.start);
  function frameGoal(now, target) {
    if (goal && frozenGoal === null && now - goal.start >= GOAL_MS) { displayed[goal.side] = target[goal.side]; goal = null; }
    if (!goal) { el.goalRow.style.display = 'none'; el.gol.style.display = 'none'; return; }
    const g = goalAt(goalTime(now));
    const other = goal.side === 'home' ? 'away' : 'home';
    const home = goal.side === 'home';
    const topOf = side => `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px`;
    // Azul: sempre da emenda para fora (na linha de cima sobe, na de baixo desce), com o nome junto.
    const hiddenPart = ROW_H - g.blue;
    Object.assign(el.goalRow.style, { display: g.blue > 0 ? '' : 'none', top: topOf(goal.side), width: `${STRIP + g.sig}px`, clipPath: home ? `inset(${hiddenPart.toFixed(2)}px 0 0 0)` : `inset(0 0 ${hiddenPart.toFixed(2)}px 0)` });
    if (el.goalNameText.textContent !== goal.name) { el.goalNameText.textContent = goal.name; fitCenter(el.goalNameText, 238); }
    el.goalName.style.transform = `translateY(${((home ? 1 : -1) * hiddenPart).toFixed(2)}px)`;
    // Roxo: cresce para a direita; o escudo desliza por cima, vindo de trás da borda esquerda.
    Object.assign(el.gol.style, { display: '', top: topOf(other) });
    Object.assign(el.golPurple.style, { display: g.purple > 0 ? '' : 'none', width: `${g.purple.toFixed(2)}px` });
    el.golCrest.style.transform = `translateX(${(g.crest - 54).toFixed(2)}px)`;
    el.golLetters.forEach((node, i) => {
      node.style.opacity = Math.max(0, Math.min(1, g.front - i)).toFixed(3);
      const up = waveAt(i, g.wave);
      // Nascem apertadas e se espaçam enquanto a faixa cresce.
      const left = g.spread < 1 ? -(1 - g.spread) * node.offsetLeft : 0;
      node.style.transform = up > 0 || left ? `translate(${left.toFixed(2)}px, ${(-19 * up).toFixed(2)}px)` : '';
    });
    // Número: o velho sai por cima, um instante vazio, o novo entra por baixo.
    const node = el[`${goal.side}Num`];
    node.dataset.key = '';
    const old = displayed[goal.side] === null ? target[goal.side] : displayed[goal.side];
    node.innerHTML = g.oldNum !== null ? `<b style="top:${g.oldNum.toFixed(2)}px">${old}</b>` : g.newNum !== null ? `<b style="top:${g.newNum.toFixed(2)}px">${target[goal.side]}</b>` : '';
  }

  function frameStat(now) {
    if (!stat) { el.stat.style.display = 'none'; return; }
    el.stat.style.display = '';
    const st = now - stat.start;
    let k = span(st, 0, STAT_IN);
    if (stat.leaving !== undefined) k = Math.min(k, 1 - span(now - stat.leaving, 0, 380));
    wipe(el.stat, k);
    const text = span(st, 250, 550) * (stat.leaving !== undefined ? 1 - span(now - stat.leaving, 0, 200) : 1);
    [el.statHome, el.statLabel, el.statAway].forEach(node => { node.style.opacity = String(text); });
    if (stat.until && now >= stat.until && stat.leaving === undefined) stat.leaving = now;
    if (stat.leaving !== undefined && now - stat.leaving >= 380) { stat = null; el.stat.style.display = 'none'; }
  }

  const busy = now => phase === 'entering' || phase === 'leaving' || goal || stat
    || rowsMoving() || (phase === 'shown' && !forcedOpen && now - enteredAt < NAMES_UNTIL + 900);

  function loop() {
    cancelAnimationFrame(raf);
    const step = now => {
      frame(now);
      if (busy(now)) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function startLeave(now) {
    leaveFrom = phase === 'entering' ? now - phaseStart : ENTRY_END;
    shown = false;
    goal = null;
    phase = 'leaving';
    phaseStart = now;
  }

  const api = {
    mount(target) {
      if (!target || root === target) return;
      root = target;
      build();
    },
    // module: posição/escala do placar na cena (x, y, scale); visible: placar no ar.
    render(next, module = {}, visible = true, options = {}) {
      if (!root) return;
      snap = next;
      el.board.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${Number(module.scale) || 1})`;
      const now = performance.now();
      if (visible && !shown) { shown = true; phase = options.still ? 'shown' : 'entering'; phaseStart = now; enteredAt = options.still ? now - NAMES_UNTIL : now; rowOpen.home = 0; rowOpen.away = 0; wasOpen = false; }
      if (!visible && shown) startLeave(now);
      setCrest(el.statHomeImg, snap.home.crest);
      setCrest(el.statAwayImg, snap.away.crest);
      frame(now);
      loop();
    },
    setOpen(value) {
      const next = Boolean(value);
      if (next === forcedOpen) return;
      forcedOpen = next;
      frame(performance.now());
      loop();
    },
    goal(side) {
      if (!shown || !snap || (side !== 'home' && side !== 'away')) return;
      goal = { side, start: performance.now(), name: snap[side].name };
      setCrest(el.golImg, snap[side].crest);
      loop();
    },
    cancelGoal() { goal = null; displayed.home = null; displayed.away = null; frame(performance.now()); loop(); },
    // Faixa de estatística do Ao vivo (pé da tela): seconds no ar; fixed fica até retirar.
    showStat(view, seconds = 7, fixed = false) {
      if (!el || !view) return;
      el.statLabelText.textContent = view.label;
      el.statHome.textContent = view.home;
      el.statAway.textContent = view.away;
      const now = performance.now();
      stat = { start: now, until: fixed ? 0 : now + Math.max(2, Number(seconds) || 7) * 1000 };
      requestAnimationFrame(() => fit(el.statLabelText, el.statLabel.clientWidth, el.statLabel.clientWidth - 8));
      loop();
    },
    hideStat() { if (stat && stat.leaving === undefined) { stat.leaving = performance.now(); loop(); } },
    hide() {
      if (shown) startLeave(performance.now());
      if (stat && stat.leaving === undefined) stat.leaving = performance.now();
      loop();
    },
    // Quadro fixo da entrada, em ms, e dos nomes abrindo (null solta).
    freeze(ms, openMs = null, goalMs = null) { frozen = ms; frozenOpen = openMs; frozenGoal = goalMs; frame(performance.now()); },
    debug: () => ({ shown, phase, open: el ? isOpen(performance.now()) : false, goal: Boolean(goal), displayed: { ...displayed }, stat: Boolean(stat) })
  };
  window.PlacarSportv = api;
})();
