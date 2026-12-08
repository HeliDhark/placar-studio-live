(function () {
  'use strict';

  // Escalação do Modelo SporTV (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-escalacao-1/-2.png), copiada da
  // transmissão (D:\2026-11-01 18-10-29.mp4, 16:42–17:16): uma linha por vez com as fotos, o campo inteiro com o técnico e
  // os titulares ao lado, depois titulares e reservas; no fim as duas listas abrem para os lados. "Quadro tático" começa
  // direto no campo. Movimentos medidos nos 60 quadros/s do vídeo (tabelas em M, em ms desde o começo de cada tela).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const CARD_NAME = 17;
  const LIST_NAME = 24;
  const shortName = name => { const P = window.Placar || {}; return P.shortPlayerName ? P.shortPlayerName(name) : name; };
  // Nome inteiro quando cabe; senão o curto.
  const fitName = (name, limit) => upper(text(name).length <= limit ? name : shortName(name));
  const person = player => ({ number: text(player.number), card: fitName(player.name, CARD_NAME), list: fitName(player.name, LIST_NAME), photo: text(player.photo), captain: Boolean(player.captain), cards: Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0)) });

  function sportvLineupSnapshot(game, side, module = {}) {
    const base = window.Placar.model3LineupSnapshot(game, side, module);
    if (!base.lines.length) return null;
    return {
      name: base.name, crest: base.crest, formation: base.formation,
      lines: base.lines.map(line => line.map(person)),
      bench: base.bench.map(person),
      coach: base.coach ? upper(base.coach.name) : ''
    };
  }
  // Telas de cada time, na ordem: as linhas (só na sequência), o campo com os titulares e as reservas (se houver).
  function lineupSteps(snapshots, presentation) {
    return snapshots.flatMap((snap, team) => [
      ...(presentation === 'sequence' ? snap.lines.map((_, line) => ({ team, kind: 'line', line })) : []),
      { team, kind: 'field' },
      ...(snap.bench.length ? [{ team, kind: 'lists' }] : [])
    ]);
  }
  // Cartões de uma linha: escala e centro x de cada um (linha de 5 encolhe um pouco; seis ou mais, o que couber).
  function cardRow(count, attack = false) {
    const step = attack && count === 3 ? 490 : ({ 1: 0, 2: 480, 3: 431, 4: 399, 5: 316 }[count] || 1560 / count);
    const scale = count <= 4 ? 1 : Math.min(0.88, (step - 14) / 308);
    return { scale, xs: Array.from({ length: count }, (_, i) => 960 + (i - (count - 1) / 2) * step) };
  }
  // Lugar de cada jogador no campo de 643 × 886 (canto do quadrado de 118 × 130).
  function fieldSpots(lines) {
    const n = lines.length;
    const four = [721, 495, 270, 28];
    return lines.map((line, index) => {
      const y = n === 4 ? four[index] : n === 1 ? 721 : 721 - (index * 693) / (n - 1);
      const step = { 1: 0, 2: 230, 3: 182, 4: 160 }[line.length] || 124;
      return line.map((_, i) => ({ x: Math.round(321.5 + (i - (line.length - 1) / 2) * step - 61), y: Math.round(y) }));
    });
  }
  // Linhas das listas: 64 px com passo 69 (no ar); se passar do pé da tela, encolhem por igual.
  function listRow(count, top) {
    const step = Math.min(69, (1011 - top + 5) / Math.max(1, count));
    return { step, height: Math.max(20, step - 5) };
  }

  // ---- Movimentos (puros, testados) ----
  // Valor de uma tabela [[ms, valor], …] no instante t (reta entre os pontos).
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      const [t1, v1] = points[i];
      if (t <= t1) { const [t0, v0] = points[i - 1]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
    }
    return points[points.length - 1][1];
  }
  const M = {
    // Entrada (16:41,57): barra clara cresce do meio, vira o painel azul, que abre; o cabeçalho nasce em cima dele.
    bar: [[0, 0], [8, 38], [25, 90], [42, 135], [58, 185], [75, 262], [92, 345], [108, 436], [125, 542], [142, 607], [158, 653], [175, 685], [208, 729], [225, 744], [258, 767], [308, 782], [375, 794]],
    barAlpha: [[408, 1], [425, 0.6], [442, 0.3], [458, 0]],
    open: [[415, 0], [425, 0.01], [442, 0.04], [458, 0.09], [475, 0.155], [492, 0.25], [508, 0.345], [525, 0.44], [542, 0.51], [558, 0.576], [592, 0.675], [625, 0.746], [660, 0.8], [692, 0.84], [742, 0.89], [792, 0.925], [842, 0.955], [875, 0.973], [908, 0.985], [942, 0.992], [1015, 1]],
    head: [[495, 0], [525, 4], [558, 12], [592, 30], [625, 46], [660, 60], [692, 69], [742, 78], [808, 84], [842, 89], [875, 93], [908, 96], [942, 99], [975, 102], [1008, 105], [1060, 107]],
    headAlpha: [[495, 0], [540, 0.6], [570, 1]],
    headName: [[640, 0], [692, 0.12], [742, 0.4], [808, 0.5], [842, 0.7], [875, 0.8], [940, 1]],
    headFormation: [[575, 0], [625, 0.35], [692, 0.55], [742, 0.65], [825, 0.85], [908, 1]],
    firstCard: [[500, 0.4], [525, 0.58], [542, 0.64], [558, 0.69], [592, 0.755], [625, 0.8], [692, 0.896], [725, 0.92], [742, 0.935], [808, 0.957], [842, 0.975], [875, 0.988], [942, 1]],
    // Troca de linha: o campo inteiro rola numa curva só; as cartas crescem e encolhem presas pela base.
    pan: [[0, 0], [17, 0.003], [33, 0.01], [50, 0.024], [67, 0.041], [83, 0.065], [100, 0.097], [117, 0.143], [133, 0.196], [150, 0.262], [167, 0.33], [183, 0.395], [200, 0.45], [217, 0.5], [233, 0.545], [250, 0.591], [267, 0.626], [283, 0.658], [300, 0.688], [317, 0.712], [333, 0.734], [350, 0.756], [367, 0.777], [400, 0.811], [433, 0.84], [467, 0.865], [500, 0.888], [533, 0.908], [567, 0.925], [600, 0.939], [633, 0.951], [667, 0.962], [717, 0.974], [750, 0.982], [800, 0.99], [850, 0.995], [900, 1]],
    cardOut: [[-30, 1], [-17, 0.987], [0, 0.974], [17, 0.922], [33, 0.87], [50, 0.753], [67, 0.532], [83, 0.3], [100, 0.1]],
    cardOutAlpha: [[-30, 1], [0, 0.85], [17, 0.65], [33, 0.5], [50, 0.33], [67, 0.16], [83, 0.06], [100, 0]],
    cardIn: [[170, 0.05], [183, 0.15], [200, 0.21], [217, 0.286], [233, 0.377], [250, 0.48], [267, 0.558], [283, 0.623], [300, 0.675], [317, 0.724], [333, 0.757], [350, 0.79], [367, 0.817], [383, 0.836], [400, 0.856], [433, 0.885], [467, 0.91], [500, 0.933], [533, 0.95], [567, 0.963], [600, 0.974], [633, 0.984], [700, 0.993], [750, 1]],
    cardInAlpha: [[170, 0], [183, 0.2], [200, 0.35], [217, 0.55], [233, 0.7], [250, 0.85], [267, 0.95], [283, 1]],
    // Das linhas para o campo (17:05,96): o painel é o próprio campo, que encolhe enquanto abre para baixo.
    fieldW: [[0, 1588], [12, 1510], [28, 1404], [45, 1320], [62, 1254], [78, 1200], [95, 1152], [112, 1110], [128, 1074], [145, 1044], [162, 1016], [178, 988], [195, 964], [212, 940], [228, 917], [245, 896], [262, 876], [278, 857], [312, 824], [345, 796], [378, 771], [412, 746], [445, 720], [462, 708], [478, 697], [512, 685], [545, 675], [578, 667], [612, 660], [662, 652], [712, 646], [762, 643]],
    fieldRight: [[478, 1308], [512, 1292], [545, 1283], [578, 1274], [612, 1258], [628, 1248], [645, 1238], [662, 1228], [678, 1217], [695, 1204], [712, 1191], [728, 1177], [745, 1164], [762, 1150], [778, 1138], [795, 1126], [812, 1116], [828, 1108], [845, 1100], [862, 1092], [878, 1086], [895, 1080], [928, 1070], [962, 1062], [995, 1056], [1028, 1050], [1062, 1046], [1112, 1042], [1160, 1038], [1228, 1034], [1320, 1033]],
    pitchTop: [[0, 258], [20, 269], [78, 272], [112, 270], [145, 265], [162, 257], [178, 247], [195, 235], [212, 224], [228, 213], [245, 203], [262, 193], [278, 186], [312, 176], [345, 167], [412, 156], [445, 152], [478, 148], [545, 141], [612, 137], [745, 131], [845, 129], [1112, 126], [1180, 125]],
    pitchBottom: [[0, 757], [15, 730], [28, 714], [45, 720], [78, 744], [95, 756], [112, 768], [128, 780], [145, 792], [162, 806], [178, 822], [195, 840], [212, 858], [228, 878], [245, 900], [262, 924], [278, 947], [295, 965], [312, 980], [328, 992], [350, 1003], [400, 1011]],
    stripTop: [[62, 250], [78, 245], [112, 236], [145, 222], [162, 212], [178, 201], [195, 189], [212, 177], [228, 166], [245, 156], [262, 148], [278, 141], [312, 130], [345, 122], [395, 113], [445, 106], [478, 102], [528, 98], [578, 95], [628, 91], [662, 88], [712, 86], [795, 84], [912, 80], [1112, 78], [1180, 77]],
    stripHeight: [[62, 20], [112, 24], [145, 26], [212, 26], [262, 28], [312, 30], [345, 30.5], [445, 34], [528, 36], [620, 37], [920, 39]],
    stripAlpha: [[50, 0], [62, 0.1], [78, 0.35], [112, 0.65], [145, 1]],
    scheme: [[570, 0], [670, 1]],
    leaveHead: [[78, 1], [95, 0.75], [112, 0.55], [145, 0.4], [178, 0.25], [205, 0]],
    leaveName: [[78, 1], [112, 0.8], [145, 0.35], [170, 0]],
    leaveFormation: [[28, 1], [78, 0.5], [112, 0.3], [145, 0]],
    leaveSlide: [[45, 0], [78, 5], [112, 13], [205, 14]],
    tokenBar: [[300, 0], [410, 0.5], [520, 1]],
    tokenName: [[290, 1], [345, 0.7], [520, 0.25], [640, 0]],
    listHead: [[512, 0], [528, 0.5], [545, 1]],
    // Lista descendo de trás do título: cada linha sai uns 12 ms depois da de cima.
    row: [[0, 0], [20, 0.2], [35, 0.32], [52, 0.415], [85, 0.553], [118, 0.64], [152, 0.728], [185, 0.777], [204, 0.811], [221, 0.835], [238, 0.853], [310, 0.913], [338, 0.932], [371, 0.951], [405, 0.964], [455, 0.98], [520, 0.99], [660, 1]],
    rowAlpha: [[0, 0], [20, 0.4], [45, 1]],
    crestName: [[100, 0], [118, 0.05], [152, 0.25], [185, 0.45], [218, 0.7], [268, 1]],
    // Titulares + reservas (17:10,65): o campo sai mais depressa que a lista; as reservas vêm da direita.
    startersX: [[0, 0], [8, -2], [25, -4], [42, -6], [58, -10], [75, -14], [92, -22], [108, -30], [125, -40], [142, -52], [158, -68], [175, -86], [192, -110], [208, -140], [225, -178], [242, -222], [258, -270], [275, -316], [292, -358], [308, -394], [325, -422], [342, -447], [358, -468], [375, -486], [392, -501], [408, -514], [425, -525], [442, -534], [458, -542], [475, -550], [492, -556], [508, -562], [525, -566], [575, -573], [642, -579], [720, -582]],
    fieldX: [[0, 0], [8, -2], [25, -6], [42, -10], [58, -18], [75, -26], [92, -38], [108, -50], [125, -68], [142, -88], [158, -112], [175, -142], [192, -178], [208, -222], [225, -276], [242, -338], [258, -406], [275, -478], [292, -546], [308, -612], [325, -678], [342, -742], [358, -802], [375, -860], [392, -912], [408, -955], [425, -990], [442, -1015], [458, -1040]],
    benchX: [[208, 1925], [225, 1815], [242, 1705], [258, 1606], [275, 1518], [292, 1444], [308, 1382], [325, 1328], [342, 1282], [358, 1243], [375, 1209], [392, 1180], [408, 1154], [425, 1132], [442, 1113], [458, 1096], [475, 1080], [492, 1066], [508, 1054], [525, 1044], [542, 1034], [575, 1018], [610, 1006], [658, 994], [692, 988], [725, 983], [758, 980], [792, 977], [842, 973], [892, 970], [958, 967], [1010, 966]],
    listCaptain: [[300, 0], [308, 0.1], [325, 0.3], [358, 0.55], [375, 0.7], [408, 0.87], [442, 1]],
    // Saída (17:15,58): as duas listas abrem para os lados.
    out: [[0, 0], [8, 2], [25, 6], [41, 10], [58, 16], [75, 24], [91, 32], [108, 44], [125, 56], [141, 72], [158, 90], [175, 111], [191, 134], [208, 162], [225, 193], [241, 228], [258, 270], [275, 316], [291, 368], [308, 428], [325, 496], [341, 572], [358, 654], [375, 738], [391, 815], [425, 894], [440, 960], [460, 1100]]
  };
  const OUT_MS = 460;
  const PAN_OFFSET = 30; // as cartas da linha que sai começam a encolher 30 ms antes de o campo andar
  const FIRST_LEAD = 100; // depois do goleiro, a linha nova nasce 100 ms mais cedo (e o goleiro não encolhe)
  // Quanto o campo rola em cada troca (a primeira, as do meio e a última) e a altura das cartas paradas em cada linha.
  const panTo = (line, total) => (line === 1 ? 587 : line === total - 1 ? 575 : 552);
  const worldAt = (line, total) => { let y = 0; for (let i = 1; i <= line; i += 1) y += panTo(i, total); return y; };
  const cardTop = (line, total) => (line === 0 ? 332 : line === total - 1 ? 308 : 346);
  // Troca de linha no instante t: quanto o campo andou e a escala/transparência da linha que sai e da que entra.
  function changeAt(t, line, total) {
    const u = t - PAN_OFFSET;
    const first = line === 1;
    const v = first ? u + FIRST_LEAD : u;
    return {
      y: worldAt(line - 1, total) + panTo(line, total) * track(M.pan, u),
      out: first ? { scale: 1, alpha: 1 } : { scale: track(M.cardOut, u), alpha: track(M.cardOutAlpha, u) },
      in: { scale: track(M.cardIn, v), alpha: track(M.cardInAlpha, v) }
    };
  }
  function entryAt(t) {
    const k = track(M.open, t);
    const height = track(M.head, t);
    const top = 458 - 200 * k;
    return {
      bar: { half: track(M.bar, t), alpha: track(M.barAlpha, t) },
      panel: { on: t >= 415, top, height: 462 + 295 * k - top },
      header: { top: top - 34 - height, height, alpha: track(M.headAlpha, t), name: track(M.headName, t), formation: track(M.headFormation, t) },
      world: (1 - k) * 197 - (top - 258),
      card: track(M.firstCard, t)
    };
  }
  function fieldAt(t) {
    const w = track(M.fieldW, t);
    const right = t <= 478 ? 960 + w / 2 : track(M.fieldRight, t);
    return { w, x: right - w, right, top: track(M.pitchTop, t), bottom: track(M.pitchBottom, t), scale: w / 643, stripTop: track(M.stripTop, t), stripHeight: track(M.stripHeight, t), stripAlpha: track(M.stripAlpha, t) };
  }
  // Linha da lista: deslocamento enquanto sai de trás do título. center = centro da linha, contado do começo da lista.
  const rowShift = (t, order, delay, center) => (track(M.row, t - delay.step * Math.max(0, order + 1 - delay.skip)) - 1) * (center + 60);

  window.PlacarSportvLineupRules = { sportvLineupSnapshot, lineupSteps, cardRow, fieldSpots, listRow, fitName, track, changeAt, entryAt, fieldAt, rowShift, worldAt, cardTop };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const span = (t, a, b) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return 1 - Math.pow(1 - k, 3); };
  const mix = (a, b, k) => a + (b - a) * k;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const HEADER = { x: 166, y: 117, w: 1588, h: 107 };
  const PANEL = { x: 166, y: 258, w: 1588, h: 499 };
  const LIST_X = 1048;
  const BENCH_X = 966;
  const LIST_W = 484;
  const HOLD = { line: 4500, field: 4700, lists: 4900 };
  const FADE_MS = 260;
  const LIST_START = 660; // a lista dos titulares começa a descer
  const BENCH_START = 368;
  const BOARD_FROM = 262; // "Quadro tático": entra com o campo já encolhendo
  const STILL = 99999;

  function image(parent, src, onFail) {
    const img = make('', parent, 'img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    const fail = () => { img.style.display = 'none'; if (onFail) onFail(); };
    if (!src) { fail(); return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else fail(); };
    img.src = src;
    return img;
  }
  // Texto numa linha; o que não cabe aperta na largura.
  function label(parent, className, value, x, y, w, h, size) {
    const node = box(make(className, parent), x, y, w, h);
    Object.assign(node.style, { lineHeight: `${h}px`, fontSize: `${size}px` });
    const inner = make('', node, 'span');
    inner.textContent = value;
    const squeeze = () => { inner.style.transform = ''; inner.style.transformOrigin = ''; if (inner.scrollWidth > w) { inner.style.transformOrigin = '0 50%'; inner.style.transform = `scaleX(${(w / inner.scrollWidth).toFixed(3)})`; } };
    squeeze();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(squeeze);
    // Montado escondido (o campinho só aparece depois), a largura medida era 0 e o nome comprido vazava:
    // mede de novo quando a faixa ganha tamanho na tela.
    if (window.ResizeObserver) new ResizeObserver(squeeze).observe(node);
    return node;
  }
  function captain(parent, x, y, size, dark) {
    const node = box(make(`sptv-lu-cap${dark ? ' is-dark' : ''}`, parent), x, y, size, size);
    Object.assign(node.style, { lineHeight: `${size}px`, fontSize: `${Math.round(size * 0.72)}px` });
    node.textContent = 'C';
    return node;
  }

  // Amarelos da ficha do jogador (até 3), um ao lado do outro, a partir da direita.
  function yellows(parent, count, right, y, height) {
    if (!count) return null;
    const width = Math.round(height * 0.68);
    const node = box(make('sptv-lu-yellows', parent), right - count * (width + 4) + 4, y, count * (width + 4) - 4, height);
    for (let i = 0; i < count; i += 1) box(make('', node), i * (width + 4), 0, width, height);
    return node;
  }

  let root = null;
  let el = null;
  let snaps = [];
  let steps = [];
  let index = 0;
  let stepStart = 0;
  let leaveAt = 0; // saída de um time (para o próximo ou para o fim)
  let closing = ''; // '' | 'sides' | 'fade'
  let auto = true;
  let done = null;
  let raf = 0;
  let timer = 0;
  let frozen = null; // { t, out }: só para comparar quadro a quadro com o vídeo
  const now = () => performance.now();

  function buildCard(parent, player, x, y) {
    const card = box(make('sptv-lu-card', parent), x - 154, y, 308, 344);
    const photo = box(make('sptv-lu-photo', card), 0, 0, 308, 294);
    const big = label(card, 'sptv-lu-big', player.number, 10, 60, 288, 180, 150);
    const number = label(card, 'sptv-lu-number', player.number, 0, 222, 308, 64, 56);
    const noPhoto = () => { big.style.display = ''; number.style.display = 'none'; };
    big.style.display = 'none';
    image(photo, player.photo, noPhoto);
    const bar = box(make('sptv-lu-bar', card), 0, 294, 308, 50);
    // Amarelos dentro da faixa do nome, à direita (como no ar em 01/12, 30:46). O nome continua centrado na faixa:
    // a folga dos cartões é tirada dos dois lados, e só nome comprido aperta.
    const room = player.cards ? player.cards * 20 + 8 : 0;
    label(bar, 'sptv-lu-name', player.card, (player.captain ? 46 : 8) + room, 0, (player.captain ? 216 : 292) - 2 * room, 50, 32);
    if (player.captain) captain(card, 264 - room, 302, 34, false);
    yellows(bar, player.cards, 298, 13, 24);
    return card;
  }

  // O "mundo" das linhas: o campo é contínuo (área embaixo, círculo no meio, área em cima) e rola atrás da janela do painel.
  function buildLines(snap) {
    el.lines = make('sptv-lu-lines', el.stage);
    el.bar = make('sptv-lu-entry', el.lines);
    el.header = make('sptv-lu-header', el.lines);
    el.headIn = box(make('sptv-lu-headin', el.header), 0, 0, HEADER.w, HEADER.h);
    const crest = box(make('sptv-lu-crest', el.headIn), 0, 0, 145, 107);
    image(crest, snap.crest);
    el.headName = label(el.headIn, 'sptv-lu-team', snap.name, 164, 0, 1000, 107, 64);
    el.headFormation = label(el.headIn, 'sptv-lu-formation', snap.formation, 1164, 0, 350, 107, 43);
    el.panel = make('sptv-lu-panel', el.lines);
    el.world = make('sptv-lu-world', el.panel);
    const n = snap.lines.length;
    const top = line => -worldAt(line, n) - PANEL.y; // y da tela com a linha parada → y no mundo
    const art = (x, y, w, h, round) => { const node = box(make('sptv-lu-art', el.world), x, y, w, h); if (round) node.style.borderRadius = '50%'; };
    art(448, top(0) + 412, 691, 346, false);
    box(make('sptv-lu-artline', el.world), 0, top(0) + 748, 1588, 10);
    if (n > 2) {
      const center = top(Math.floor((n - 1) / 2)) + 264;
      art(542, center - 252, 504, 504, true);
      box(make('sptv-lu-artline', el.world), 0, center - 5, 1588, 10);
    }
    if (n > 1) {
      art(448, top(n - 1) + 258, 691, 357, false);
      box(make('sptv-lu-artline', el.world), 0, top(n - 1) + 258, 1588, 10);
    }
    el.rows = snap.lines.map((line, i) => {
      const row = box(make('sptv-lu-row', el.world), 0, top(i), 1588, 499);
      const place = cardRow(line.length, i > 0 && i === n - 1);
      return { scale: place.scale, row, cards: line.map((player, at) => buildCard(row, player, place.xs[at] - PANEL.x, cardTop(i, n))) };
    });
  }
  // Escala e transparência das cartas de uma linha, presas pela base.
  function paintRow(line, on, scale, alpha) {
    const { row, cards, scale: base } = el.rows[line];
    row.style.display = on ? '' : 'none';
    if (!on) return;
    cards.forEach(card => {
      card.style.opacity = alpha.toFixed(3);
      card.style.transform = scale * base === 1 ? '' : `scale(${(scale * base).toFixed(4)})`;
    });
  }

  function buildField(snap) {
    el.field = box(make('sptv-lu-field', el.stage), 0, 0, 0, 0);
    el.strip = make('sptv-lu-strip', el.field);
    el.scheme = make('sptv-lu-scheme', el.strip);
    el.schemeText = label(el.scheme, 'sptv-lu-schemetext', snap.formation, 0, 0, 136, 39, 24);
    el.coach = make('sptv-lu-dark', el.strip);
    el.coachText = label(el.coach, 'sptv-lu-coach', snap.coach ? `TÉCNICO:  ${snap.coach}` : '', 14, 0, 479, 39, 20);
    el.pitch = box(make('sptv-lu-pitch', el.field), 0, 0, 643, 886);
    const art = (x, y, w, h, round) => { const node = box(make('sptv-lu-art is-thin', el.pitch), x, y, w, h); if (round) node.style.borderRadius = '50%'; };
    art(0, 0, 643, 886);
    box(make('sptv-lu-artline', el.pitch), 0, 440, 643, 5);
    art(218, 340, 206, 206, true);
    art(184, 745, 276, 141);
    art(184, 0, 276, 137);
    const spots = fieldSpots(snap.lines);
    const last = snap.lines.length - 1;
    el.tokens = [];
    snap.lines.forEach((line, i) => line.forEach((player, at) => {
      const spot = spots[i][at];
      const token = box(make('sptv-lu-token', el.pitch), spot.x, spot.y, 122, 130);
      const photo = box(make('sptv-lu-photo', token), 2, 0, 118, 98);
      const bar = box(make('sptv-lu-bar', token), 0, 98, 122, 32);
      const name = label(bar, 'sptv-lu-name', upper(player.card), 4, 0, 114, 32, 20);
      const number = label(token, 'sptv-lu-number', player.number, 0, 98, 122, 32, 28);
      const big = label(token, 'sptv-lu-big', player.number, 6, 4, 110, 88, 52);
      big.style.display = 'none';
      const part = { token, photoBox: photo, bar, number, name, photo: true, dx: 0, dy: 0, k: 1 };
      image(photo, player.photo, () => { part.photo = false; big.style.display = ''; name.style.opacity = '1'; number.style.display = 'none'; });
      if (player.captain) captain(token, 108, 84, 24, false);
      yellows(token, player.cards, 118, 6, 22);
      // A última linha começa exatamente em cima das cartas da tela anterior.
      if (i === last) {
        const place = cardRow(line.length, i > 0);
        const s = PANEL.w / 643;
        part.k = (308 * place.scale) / (122 * s);
        part.dx = (place.xs[at] - PANEL.x) / s - (spot.x + 61);
        part.dy = (cardTop(last, snap.lines.length) + 344 - PANEL.y) / s - (spot.y + 130);
      }
      el.tokens.push(part);
    }));
  }

  function buildList(title, x, players, snap) {
    const list = box(make('sptv-lu-list', el.stage), x, 77, LIST_W, 934);
    const head = box(make('sptv-lu-dark', list), 0, 0, LIST_W, 39);
    label(head, 'sptv-lu-title', title, 20, 0, 440, 39, 22);
    const start = 48;
    const body = box(make('sptv-lu-body', list), 0, start, LIST_W, 886);
    // Fundos embaixo e textos em cima: enquanto a lista sai de trás do título as linhas passam umas por cima das outras.
    const backs = make('sptv-lu-layer', body);
    const texts = make('sptv-lu-layer', body);
    let top = 3;
    const parts = [];
    let team = null;
    if (snap) {
      top = 131;
      const back = box(make('sptv-lu-cell', backs), 0, 0, LIST_W, 125);
      const crest = box(make('sptv-lu-crest', back), 0, 0, 115, 125);
      image(crest, snap.crest);
      team = { back, name: label(back, 'sptv-lu-team', snap.name, 138, 0, 330, 125, 36) };
    }
    const size = listRow(players.length, 77 + start + top);
    const k = Math.min(1, size.height / 64);
    const captains = [];
    players.forEach((player, i) => {
      const y = top + i * size.step;
      const back = box(make('sptv-lu-cell', backs), 0, y, LIST_W, size.height);
      box(make('sptv-lu-cellnum', back), 0, 0, 64, size.height);
      const line = box(make('sptv-lu-linetext', texts), 0, y, LIST_W, size.height);
      label(line, 'sptv-lu-number', player.number, 2, 0, 60, size.height, Math.round(35 * k));
      label(line, 'sptv-lu-rowname', player.list, 82, 0, 390 - (player.captain ? 120 : 0) - (player.cards ? player.cards * Math.round(27 * k) + 8 : 0), size.height, Math.round(34 * k));
      if (player.captain) captains.push(captain(line, LIST_W - 116, (size.height - 38 * k) / 2, Math.round(38 * k), true));
      yellows(line, player.cards, LIST_W - (player.captain ? 126 : 16), (size.height - 34 * k) / 2, Math.round(34 * k));
      parts.push({ back, line, y, center: y + size.height / 2, height: size.height });
    });
    return { list, head, body, parts, team, captains, delay: snap ? { skip: 3, step: 13 } : { skip: 5, step: 12 }, fade: Boolean(snap) };
  }

  function buildTeam(team) {
    if (el && el.stage) el.stage.remove();
    const snap = snaps[team];
    el = { stage: make('sptv-lu', root), team };
    if (steps.some(step => step.team === team && step.kind === 'line')) buildLines(snap);
    buildField(snap);
    el.starters = buildList('TITULARES', LIST_X, snap.lines.flat(), snap);
    el.bench = snap.bench.length ? buildList('RESERVAS', BENCH_X, snap.bench, null) : null;
  }

  // Lista descendo de trás do título: cada linha anda um pouco depois da de cima; o fundo vai até a mais baixa.
  function unfold(list, t) {
    list.body.style.opacity = list.fade ? track(M.rowAlpha, t).toFixed(3) : t > 0 ? '1' : '0';
    const still = t >= 2000;
    let bottom = 0;
    list.parts.forEach((part, i) => {
      const shift = still ? 0 : rowShift(t, i, list.delay, part.center);
      bottom = Math.max(bottom, part.y + shift + part.height);
      const move = shift ? `translateY(${shift.toFixed(1)}px)` : '';
      part.back.style.transform = move;
      part.line.style.transform = move;
    });
    if (list.team) {
      const shift = still ? 0 : rowShift(t, 0, list.delay, list.parts[0].center);
      list.team.back.style.transform = shift ? `translateY(${shift.toFixed(1)}px)` : '';
      list.team.name.style.opacity = track(M.crestName, t).toFixed(3);
    }
    list.body.style.clipPath = still ? '' : `inset(0 0 ${Math.max(0, 886 - bottom).toFixed(1)}px 0)`;
  }

  // Cabeçalho do time: na entrada cresce em altura; na virada para o campo encolhe com o painel e some atrás da tarja.
  function paintHeader(x, y, scale, alpha, name, formation, height = HEADER.h) {
    box(el.header, x, y, HEADER.w * scale, height * scale);
    el.header.style.opacity = alpha.toFixed(3);
    const shift = ((height - HEADER.h) * scale) / 2;
    el.headIn.style.transform = scale === 1 && !shift ? '' : `translateY(${shift.toFixed(1)}px) scale(${scale.toFixed(4)})`;
    el.headName.style.opacity = name.toFixed(3);
    el.headFormation.style.opacity = formation.toFixed(3);
  }

  function paintLines(step, prev, t) {
    const n = snaps[step.team].lines.length;
    if (prev) {
      const c = changeAt(t, step.line, n);
      el.bar.style.display = 'none';
      el.panel.style.display = '';
      paintHeader(HEADER.x, HEADER.y, 1, 1, 1, 1);
      box(el.panel, PANEL.x, PANEL.y, PANEL.w, PANEL.h);
      el.world.style.transform = `translateY(${c.y.toFixed(1)}px)`;
      el.rows.forEach((_, line) => {
        if (line === step.line) paintRow(line, c.in.alpha > 0, c.in.scale, c.in.alpha);
        else if (line === step.line - 1) paintRow(line, c.out.alpha > 0, c.out.scale, c.out.alpha);
        else paintRow(line, false, 1, 1);
      });
      return;
    }
    const e = entryAt(t);
    el.bar.style.display = e.bar.alpha > 0 && e.bar.half > 0 ? '' : 'none';
    box(el.bar, 960 - e.bar.half, 433, e.bar.half * 2, 26);
    el.bar.style.opacity = e.bar.alpha.toFixed(3);
    el.panel.style.display = e.panel.on ? '' : 'none';
    box(el.panel, PANEL.x, e.panel.top, PANEL.w, e.panel.height);
    paintHeader(HEADER.x, e.header.top, 1, e.header.alpha, e.header.name, e.header.formation, e.header.height);
    el.world.style.transform = `translateY(${(worldAt(step.line, n) + e.world).toFixed(1)}px)`;
    el.rows.forEach((_, line) => paintRow(line, line === step.line, e.card, 1));
  }

  // Campo num instante da virada (STILL = parado).
  function paintField(t, fromLines, shiftX) {
    const f = fieldAt(t);
    const x = f.x + shiftX;
    box(el.strip, x, f.stripTop, f.w, f.stripHeight);
    el.strip.style.opacity = f.stripAlpha.toFixed(3);
    const k = f.stripHeight / 39;
    const split = (f.w * 136) / 643;
    box(el.scheme, 0, 0, split, f.stripHeight);
    box(el.coach, split, 0, f.w - split, f.stripHeight);
    const center = (node, width, natural, left) => { node.style.transform = `translateX(${((width - natural * k) / 2 - left).toFixed(1)}px) scale(${k.toFixed(4)})`; };
    center(el.schemeText, split, 136, 0);
    center(el.coachText, f.w - split, 479, 14);
    el.schemeText.style.opacity = track(M.scheme, t).toFixed(3);
    el.pitch.style.transform = `translate(${x.toFixed(1)}px,${f.top.toFixed(1)}px) scale(${f.scale.toFixed(4)})`;
    const hidden = 886 - (f.bottom - f.top) / f.scale;
    el.pitch.style.clipPath = hidden > 0.5 ? `inset(0 0 ${hidden.toFixed(1)}px 0)` : '';
    const rest = fromLines ? Math.max(0, (f.w - 643) / 945) : 0;
    // A faixa do nome engrossa (da carta para o campo) e o número desce da foto para ela, por cima do nome que apaga.
    const q = track(M.tokenBar, t);
    const height = mix(19, 32, q);
    const name = track(M.tokenName, t);
    el.tokens.forEach(part => {
      part.token.style.transform = rest && part.k !== 1 ? `translate(${(part.dx * rest).toFixed(2)}px,${(part.dy * rest).toFixed(2)}px) scale(${mix(1, part.k, rest).toFixed(4)})` : '';
      part.photoBox.style.height = `${(130 - height).toFixed(1)}px`;
      part.bar.style.top = `${(130 - height).toFixed(1)}px`;
      part.bar.style.height = `${height.toFixed(1)}px`;
      const size = part.photo ? 0.64 : mix(0.64, 1, q);
      part.name.style.transform = size === 1 ? '' : `translateY(${((height - 32) / 2).toFixed(1)}px) scale(${size.toFixed(3)})`;
      if (!part.photo) return;
      part.number.style.transform = q >= 1 ? '' : `translateY(${((q - 1) * 18).toFixed(1)}px) scale(${mix(0.79, 1, q).toFixed(3)})`;
      part.name.style.opacity = name.toFixed(3);
    });
    return f;
  }

  function paintList(list, x, y, scale) {
    Object.assign(list.list.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px` });
    list.list.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`;
  }

  function frame(at) {
    if (!el || !steps[index]) return;
    const step = steps[index];
    const prev = index > 0 && steps[index - 1].team === step.team ? steps[index - 1] : null;
    const t = frozen ? frozen.t : at - stepStart;
    const fromLines = Boolean(step.kind === 'field' && prev && prev.kind === 'line');
    el.stage.style.visibility = t < 0 ? 'hidden' : '';
    if (el.lines) {
      const headLeaving = fromLines && t < 205;
      el.lines.style.display = step.kind === 'line' || headLeaving ? '' : 'none';
      if (step.kind === 'line') paintLines(step, prev && prev.kind === 'line' ? prev : null, t);
      else if (headLeaving) {
        const f = fieldAt(t);
        const k = f.w / PANEL.w;
        el.panel.style.display = 'none';
        el.bar.style.display = 'none';
        paintHeader(f.x, f.top - 141 * k + track(M.leaveSlide, t), k, track(M.leaveHead, t), track(M.leaveName, t), track(M.leaveFormation, t));
      }
    }
    // Saída: as listas (ou o campo e a lista) abrem para os lados; no meio das linhas, apaga.
    let out = 0;
    if (closing) {
      const passed = frozen ? frozen.out : at - leaveAt;
      if (!frozen && passed >= (closing === 'sides' ? OUT_MS : FADE_MS)) { finishLeave(); return; }
      if (closing === 'sides') out = track(M.out, passed);
      else el.stage.style.opacity = String(Math.max(0, 1 - passed / FADE_MS));
    }
    const lists = step.kind === 'lists';
    const u = fromLines ? t : t + BOARD_FROM;
    el.field.style.display = step.kind === 'field' || (lists && t < 460) ? '' : 'none';
    el.starters.list.style.display = lists || (step.kind === 'field' && u >= 512) ? '' : 'none';
    if (el.bench) el.bench.list.style.display = lists && t >= 208 ? '' : 'none';
    if (step.kind === 'field') {
      const f = paintField(u, fromLines, -out * 1.15);
      el.field.style.opacity = fromLines ? '1' : String(span(t, 0, 160));
      el.starters.head.style.opacity = track(M.listHead, u).toFixed(3);
      paintList(el.starters, f.right + 15 * f.scale + out, f.stripTop, f.scale);
      unfold(el.starters, u - LIST_START);
      el.starters.captains.forEach(node => { node.style.transform = 'scale(0)'; });
    } else if (lists) {
      if (t < 460) paintField(STILL, false, track(M.fieldX, t));
      el.field.style.opacity = '1';
      el.starters.head.style.opacity = '1';
      paintList(el.starters, LIST_X + track(M.startersX, t) - out, 77, 1);
      unfold(el.starters, STILL);
      const size = track(M.listCaptain, t);
      el.starters.captains.forEach(node => { node.style.transform = size >= 1 ? '' : `scale(${size.toFixed(3)})`; });
      paintList(el.bench, track(M.benchX, t) + out, 77, 1);
      unfold(el.bench, t - BENCH_START);
    }
    if (!frozen && !closing && auto && t >= HOLD[step.kind]) advance();
  }

  function leave(kind) {
    if (closing) return;
    closing = kind;
    leaveAt = now();
    // O som da troca também na saída (para o outro time e no fim), como no ar.
    if (window.PlacarSportvSound) window.PlacarSportvSound.play();
  }
  let afterLeave = null;
  function finishLeave() {
    closing = '';
    const next = afterLeave;
    afterLeave = null;
    if (next) { next(); return; }
    end();
  }
  function end() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    if (el && el.stage) el.stage.remove();
    const finish = done;
    el = null;
    frozen = null;
    steps = [];
    snaps = [];
    done = null;
    closing = '';
    if (finish) finish();
  }

  // Próxima tela (Avançar do painel, ou o tempo da tela): no fim do time, sai para o próximo ou termina.
  function advance() {
    if (!el || closing) return;
    const next = steps[index + 1];
    if (next && next.team === steps[index].team) { index += 1; stepStart = now(); if (window.PlacarSportvSound) window.PlacarSportvSound.play(); return; }
    if (next) afterLeave = () => { index += 1; buildTeam(next.team); stepStart = now() + 250; };
    leave(steps[index].kind === 'line' ? 'fade' : 'sides');
  }

  function loop() {
    cancelAnimationFrame(raf);
    const tick = at => { frame(at); if (el) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    // As telas passam pelo tempo, mesmo se o navegador parar de pedir quadros.
    clearInterval(timer);
    timer = setInterval(() => frame(now()), 150);
  }

  function start(snapshots, options, onDone) {
    if (el) { const keep = done; done = null; end(); done = keep; }
    root = document.getElementById('sportvLineupRoot');
    if (!root || !snapshots.length) { if (onDone) onDone(); return; }
    snaps = snapshots;
    steps = lineupSteps(snapshots, options.presentation);
    index = 0;
    auto = options.auto !== false;
    done = onDone || null;
    afterLeave = null;
    closing = '';
    buildTeam(0);
    stepStart = now();
    frame(stepStart);
    loop();
  }
  function stop(animated) {
    if (!el) return;
    if (!animated) { end(); return; }
    afterLeave = null;
    leave(steps[index].kind === 'line' ? 'fade' : 'sides');
  }

  // ---- Módulo de escalação da cena (o mesmo dos outros modelos) ----
  let seeded = false;
  let playId = null;
  let advanceId = 0;
  let gameId = null;
  const sidesFor = mode => (mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home']);

  function update(module = {}, game = null, active = false, onChange = null) {
    if (el && (!active || !game || game.id !== gameId)) stop(false);
    // Primeira leitura ou cena em outro modelo: só anota (não toca depois).
    if (!active || !seeded) {
      seeded = true;
      playId = module.playId;
      advanceId = module.advanceId || 0;
      return;
    }
    if (module.enabled !== true || !game) { if (el) stop(true); return; }
    if (module.playId !== playId) {
      playId = module.playId;
      advanceId = module.advanceId || 0;
      const snapshots = sidesFor(module.mode).map(side => sportvLineupSnapshot(game, side, module)).filter(Boolean);
      if (!snapshots.length) { if (el) stop(false); return; }
      gameId = game.id;
      start(snapshots, { presentation: module.presentation === 'sequence' ? 'sequence' : 'board', auto: module.auto !== false }, onChange);
      if (onChange) onChange();
      return;
    }
    if (!el) return;
    if ((module.auto !== false) !== auto) { auto = module.auto !== false; if (auto && !closing) stepStart = Math.max(stepStart, now() - HOLD[steps[index].kind] + 1500); }
    if ((module.advanceId || 0) !== advanceId) {
      advanceId = module.advanceId || 0;
      advance();
    }
  }

  window.PlacarSportvLineup = {
    update, stop, advance,
    busy: () => Boolean(el),
    freeze: (at, t, out) => {
      if (!el) return;
      if (at === null) { frozen = null; closing = ''; stepStart = now(); return; }
      index = Math.max(0, Math.min(steps.length - 1, at));
      frozen = { t, out: out || 0 };
      closing = out ? 'sides' : '';
      frame(now());
    },
    debug: () => ({ running: Boolean(el), index, total: steps.length, step: steps[index] ? { ...steps[index] } : null, closing, auto })
  };
})();
