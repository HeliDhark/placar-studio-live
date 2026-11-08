(function () {
  'use strict';

  // Modelo 3 (TV): escolhe qual projeto do pacote desenhar e liga os dados do jogo a cada camada.
  const { drawScene, segmentTime } = window.PlacarModel3Render;
  // Faixa do autor: recorte do projeto "com jogador" sem o GOOOOL (faixa aberta 0–1550 ms, jogador de 3800 ms ao fim).
  const SCORER_SEGMENTS = duration => [[0, 1550], [3800, duration]];
  // No vídeo de demonstração o nome começa com uma folga depois do escudo (x≈181; o escudo ocupa até x≈165)
  // e vai até antes da foto (x≈450).
  const SCORER_NAME_LEFT = 181;
  const SCORER_NAME_RIGHT = 450;
  const timelines = window.PlacarModel3Timelines || {};
  const FALLBACK_FONT = '"Segoe UI", Arial, sans-serif';

  let root = null;
  let canvas = null;
  let ctx = null;
  let snapshot = null;
  let module = {};
  let active = false;
  let visible = false;
  let steady = { key: 'placar', ms: Infinity };
  let playing = null;
  let frame = 0;
  let playTimer = 0;
  // Placar aberto (projeto "aberto"): abre até OPEN_HOLD e segura; fecha tocando de CLOSE_FROM até o fim.
  const OPEN_HOLD = 6000;
  // Larguras máximas (px de tela) dos textos da faixa de estatística.
  const STAT_LABEL_WIDTH = 210;
  const STAT_NUMBER_WIDTH = 56;
  const LAST_FRAME = 34;
  const CLOSE_FROM = 10000;
  let phase = 'closed';
  const goalQueue = [];
  let wantOpen = false;
  let suspended = false;
  // O que o placar fechado mostra agora além do básico: cartão vermelho e/ou acréscimo.
  let extras = { rc: false, added: false };
  const images = new Map();
  // Cronômetro como na transmissão de 2026: peso normal, maiúsculas da mesma altura do "1T" (25 px)
  // e sem passar da caixa (texto de 85 px numa caixa de 98). Caixas escuras translúcidas, medidas no vídeo.
  const CLOCK_FALLBACK_FONT = '"Segoe UI", Arial, sans-serif';
  const CLOCK_CAP = 25;
  const CLOCK_MAX_WIDTH = 88;
  // Caixa branca do acréscimo (44 px): "+3"/"+10" cabe com folga.
  const STOPPAGE_SIGN_WIDTH = 38;
  // Cor efetiva medida: caixa do período #3C3C3C a 56% e caixa do tempo preta a 58%
  // (a camada já tem opacidade 0,80 e 0,90 no pacote; aqui vai o que falta).
  const CLOCK_PERIOD_BOX = '#b23c3c3c';
  const CLOCK_TIME_BOX = '#a4000000';
  // Caixas da linha do relógio e o quanto encurtam (40 px na transmissão; 43 no pacote).
  const CLOCK_ROW_COLORS = ['#ff4c4c4c', '#ff161616', '#ffffffff', '#ffd5ff91'];
  const CLOCK_ROW_Y = [40, 80];
  // Projetos com a linha do relógio + acréscimo e o deslocamento medido no Palmeiras x Corinthians 2026
  // (pacote: 175–469; TV: 173–464 sobre blocos 162–476).
  const STOPPAGE_KEYS = ['acrescimoEntrando', 'acrescimoSaindo', 'acrescimoRcEntrando', 'acrescimoRcSaindo', 'acrescimo'];
  const STOPPAGE_ROW_SHIFT = -3;
  const CLOCK_TRIM_TOP = 1;
  const CLOCK_TRIM_BOTTOM = 2;
  const fonts = { text: FALLBACK_FONT, number: FALLBACK_FONT, clock: CLOCK_FALLBACK_FONT };
  const fontFiles = { text: '', number: '', clock: '' };
  let fontSerial = 0;

  // Fontes de data/fonts escolhidas na cena; se falhar, fica a reserva.
  function applyFont(kind, file) {
    const name = file || '';
    if (fontFiles[kind] === name) return;
    fontFiles[kind] = name;
    const fallback = kind === 'clock' ? CLOCK_FALLBACK_FONT : FALLBACK_FONT;
    if (!name || typeof FontFace === 'undefined') { fonts[kind] = fallback; draw(); return; }
    const family = `Model3${kind === 'text' ? 'Text' : kind === 'clock' ? 'Clock' : 'Number'}${++fontSerial}`;
    new FontFace(family, `url("/user-fonts/${encodeURIComponent(name)}")`).load().then(face => {
      if (fontFiles[kind] !== name) return;
      document.fonts.add(face);
      fonts[kind] = `"${family}", ${fallback}`;
      draw();
    }).catch(() => { if (fontFiles[kind] === name) { fonts[kind] = fallback; draw(); } });
  }

  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;
  const isNumberFont = name => !/texto|tx-/i.test(name || '');

  function crestImage(src) {
    if (!src) return null;
    if (!images.has(src)) {
      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      image.onload = () => draw();
      image.onerror = () => {
        if (/^https?:\/\//i.test(src) && !image.datasetProxyRetried && !src.includes('/api/image-proxy')) {
          image.datasetProxyRetried = true;
          image.src = `/api/image-proxy?url=${encodeURIComponent(src)}`;
        }
      };
      image.src = src;
      images.set(src, image);
    }
    const image = images.get(src);
    return image.complete && image.naturalWidth ? image : null;
  }

  const penaltyMarkers = (() => {
    const map = new Map();
    const scene = timelines.penaltis;
    const x = layer => ((layer.tracks.location || [])[0] || { v: [0] }).v[0];
    for (const sideGroup of scene ? scene.layers : []) {
      const side = /casa/i.test(sideGroup.label) ? 'home' : /fora/i.test(sideGroup.label) ? 'away' : null;
      if (!side || !sideGroup.scene) continue;
      for (const kindGroup of sideGroup.scene.layers) {
        if (!kindGroup.scene) continue;
        kindGroup.scene.layers.slice().sort((a, b) => x(a) - x(b)).forEach((layer, index) => map.set(layer, { side, kind: kindGroup.label, index }));
      }
    }
    return map;
  })();
  const MARK_GROW_MS = 300;
  // Centro das marcas (x na tela) e folga da caixa até a borda dela, medidos no Flu x Fla 2026.
  const PENALTY_MARK_X = [333, 382, 432, 482, 532];
  const PENALTY_BOX_PAD = 25;
  // Entrada do quadro de pênaltis (o pacote só tem a imagem parada), medida quadro a quadro no Flu x Fla 2026:
  // traço vermelho em x≈365 → caixas dos times crescem para a esquerda (0–260 ms) e a borda direita assenta
  // (130–300 ms) com a sigla junto; caixa escura abre para a direita e as marcas crescem (530–750 ms); total em 680 ms.
  const PENALTY_IN_MS = 800;
  const PENALTY_IN_START_X = 365;
  const markGrow = window.PlacarModel3Render.cubicBezier(0.42, 0, 0, 1);
  const markSince = {};
  let lastMarks = null;
  let growFrame = 0;
  let growTimer = 0;

  // Marca nova (gol ou erro) nasce em 30% e cresce até 100% em 300 ms.
  function trackPenaltyMarks() {
    const marks = snapshot.penalties ? JSON.stringify([snapshot.penalties.slots, snapshot.penalties.home, snapshot.penalties.away]) : '';
    if (lastMarks !== null && marks !== lastMarks) {
      const before = JSON.parse(lastMarks || '[0,[],[]]');
      const now = performance.now();
      ['home', 'away'].forEach((side, k) => ((snapshot.penalties && snapshot.penalties[side]) || []).forEach((value, index) => {
        if (value && value !== (before[k + 1] || [])[index]) markSince[`${side}${index}`] = now;
      }));
      if (!growFrame && active) {
        const tick = () => { growFrame = 0; if (!playing) draw(); if (performance.now() - now < MARK_GROW_MS + 20 && active) growFrame = requestAnimationFrame(tick); };
        growFrame = requestAnimationFrame(tick);
      }
      // Garante o quadro final mesmo com os quadros pausados (aba ou fonte do OBS oculta).
      clearTimeout(growTimer);
      growTimer = setTimeout(() => { if (active && !playing) draw(); }, MARK_GROW_MS + 30);
    }
    lastMarks = marks;
  }

  function penaltyVisible(marker, data) {
    const penalties = data.penalties || {};
    if (marker.index >= (penalties.slots || 5)) return false;
    const value = (penalties[marker.side] || [])[marker.index];
    if (marker.kind === 'Acertos') return value === 'hit';
    if (marker.kind === 'Erros') return value === 'miss';
    return value == null;
  }

  const isClockFont = layer => /variable/i.test(layer.text && layer.text.font || '');

  // Liga os dados do jogo às camadas pelo conteúdo original de cada uma (iguais em todos os projetos).
  // Gol com acréscimo na tela: as peças do relógio do projeto do gol (caixas, TEMPO e 1T) dão lugar à linha do
  // relógio do placar com acréscimo (relógio + "+N | tempo corrido"), igual a antes do gol — nada se desloca.
  const goalClockLayers = new Map();
  Object.entries(timelines).filter(([key]) => /^gol/.test(key)).forEach(([key, scene]) => {
    const found = new Set();
    const walk = layers => layers.forEach(layer => {
      if (layer.scene) walk(layer.scene.layers);
      if (!layers.some(item => item.kind === 'text' && String(item.text.content).trim() === 'TEMPO')) return;
      const isText = layer.kind === 'text' && ['TEMPO', '1T'].includes(String(layer.text.content).trim());
      const isBox = layer.kind === 'shape' && ['#ff161616', '#ff4c4c4c'].includes(String(layer.fill && layer.fill.color).toLowerCase());
      if (isText || isBox) found.add(layer);
    });
    walk(scene.layers);
    goalClockLayers.set(key, found);
  });
  // Rótulo do período (1T, INT, PRÉ…): a caixa cinza do pacote cabe "1T"; com 3 letras ela cresce para a esquerda
  // com a mesma folga e o texto fica no meio: cresce o que o rótulo tem a mais que "1T". Largura de cada rótulo nas
  // unidades do próprio texto (medida quando ele é desenhado) — a caixa pulsa nas animações do pacote, o texto não.
  const periodBoxes = new Map();
  Object.values(timelines).forEach(scene => {
    const walk = layers => {
      const text = layers.find(item => item.kind === 'text' && String(item.text.content).trim() === '1T');
      layers.forEach(layer => {
        if (layer.scene) walk(layer.scene.layers);
        if (text && layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff4c4c4c') periodBoxes.set(layer, text);
      });
    };
    walk(scene.layers);
  });
  const periodWidths = new Map();
  let periodTextScale = 0;
  const stoppageRows = {};
  function stoppageRowScene() {
    const key = extras.rc ? 'acrescimoRcEntrando' : 'acrescimo';
    const scene = timelines[key];
    if (!scene) return null;
    if (!stoppageRows[key]) stoppageRows[key] = { ...scene, layers: scene.layers.filter(layer => /^Grupo [12]$/.test(layer.label)) };
    return { key, scene: stoppageRows[key], ms: scene.duration - LAST_FRAME };
  }
  function drawStoppageRow() {
    const row = stoppageRowScene();
    if (row) drawScene(ctx, row.scene, row.ms, makeBind(row.key));
  }

  // Siglas do placar: largura disponível e necessária de cada lado (do último quadro), para as duas terem o mesmo tamanho.
  const abbrFit = { home: null, away: null };
  function makeBind(key, goal, scorer, entrance = null, stoppageRow = false, combined = false, periodTransition = null) {
    const data = snapshot;
    const isSingleBar = p => ['INTERVALO', 'FINAL', 'INT PRORROGAÇÃO'].includes(p) || /INT.*PRORROG/i.test(p);
    const isExtraInt = p => p === 'INT PRORROGAÇÃO' || /INT.*PRORROG/i.test(p);
    const singleBarHalfWidth = p => isExtraInt(p) ? 123 : 73.4;
    const penaltyBoxRight = {};
    // Progresso (0–1, com a curva do pacote) de um trecho da entrada dos pênaltis.
    const enter = (from, to) => entrance == null ? 1 : markGrow(Math.max(0, Math.min(1, (entrance - from) / (to - from))));
    const transProgress = () => {
      if (!periodTransition) return null;
      const elapsed = performance.now() - periodTransition.startedAt;
      const p = Math.min(1, Math.max(0, elapsed / periodTransition.duration));
      return { p, ease: markGrow(p), from: periodTransition.from, to: periodTransition.to };
    };
    const centers = { home: 239, away: 399 };
    const sideByX = context => {
      const x = context.getTransform().e;
      return Math.abs(x - centers.home) <= Math.abs(x - centers.away) ? 'home' : 'away';
    };
    const sideByAlign = layer => layer.text.align === 'left' ? 'away' : 'home';
    // Onde ficaram, neste quadro, o bloco e o número de cada lado (em pixels da tela).
    const boxes = { home: { block: null, score: null }, away: { block: null, score: null } };
    let periodGrow = 0;
    let periodMeasured = false;
    const textFamily = layer => isClockFont(layer) ? fonts.clock : isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text;
    const textWeight = (layer, family) => isClockFont(layer) ? '' : /Model3|Light/.test(family) ? '' : 'bold ';
    // Largura de um rótulo (unidades do texto): a medida guardada ou, pela proporção, a partir de outro já medido.
    const periodWidth = (label, textLayer, context) => {
      if (periodWidths.has(label)) return periodWidths.get(label);
      const known = [...periodWidths.entries()][0];
      if (!known) return null;
      const family = textFamily(textLayer);
      const saved = context.font;
      context.font = `${textWeight(textLayer, family)}100px ${family}`;
      const ratio = context.measureText(label).width / (context.measureText(known[0]).width || 1);
      context.font = saved;
      return known[1] * ratio;
    };
    const GAP = 10;
    // Sigla a 70 px do meio do placar dos dois lados (no pacote: 70 na casa e 73 no visitante).
    const ABBR_INSET = 70;
    const EDGE = 8;
    const deviceX = (context, x) => { const m = context.getTransform(); return m.e + m.a * x; };
    // Ponto de alinhamento do texto (x local): no fechado a sigla é alinhada à borda; no aberto, centralizada.
    const anchorX = layer => layer.text.align === 'right' ? layer.text.wrap / 2 : layer.text.align === 'left' ? -layer.text.wrap / 2 : 0;
    const nameSide = original => (original === 'CAS' || original === 'CASA') ? 'home' : (original === 'FOR' || original === 'FORA') ? 'away' : null;
    const recordBlock = (side, layer, context) => {
      const m = context.getTransform();
      const half = Math.abs(m.a) * (layer.size || [100])[0];
      boxes[side].block = { left: m.e - half, right: m.e + half };
    };
    // Faixinha em faixas duras ao longo do bloco do time (medido no vídeo): 2 cores = 47,7% de fora
    // na primeira; 3 cores = terços. A borda de fora é a esquerda na casa e a direita no visitante.
    const stripPaint = (side, context) => {
      const colors = (data[side].strip || []).slice();
      const block = boxes[side].block;
      if (!colors.length || !block) return hex(colors[0] || data[side].colors.strip);
      const m = context.getTransform();
      const local = x => (x - m.e) / (m.a || 1);
      const [outer, inner] = side === 'home' ? [block.left, block.right] : [block.right, block.left];
      const paint = context.createLinearGradient(local(outer), 0, local(inner), 0);
      const cuts = colors.length >= 3 ? [0.353, 0.647] : [0.477];
      if (colors.length === 1) colors.push(colors[0]);
      colors.forEach((value, index) => {
        if (index > 0) paint.addColorStop(cuts[index - 1], value);
        if (index < colors.length - 1) paint.addColorStop(cuts[index], value);
        if (index === 0) paint.addColorStop(0, value);
        if (index === colors.length - 1) paint.addColorStop(1, value);
      });
      // Na transmissão a faixinha é contínua: sela as emendas entre os pedaços do projeto.
      paint.seal = true;
      return paint;
    };
    return {
      text(layer, original, context) {
        const content = String(original || '').trim();
        if (content === 'CAS') return data.home.abbr;
        if (content === 'FOR') return data.away.abbr;
        if (content === 'CASA') return data.home.name;
        if (content === 'FORA') return data.away.name;
        if (content === '1T') {
          const trans = transProgress();
          if (trans) {
            if (isSingleBar(trans.to)) return trans.p < 0.35 ? trans.from : trans.to;
            if (isSingleBar(trans.from)) return trans.p < 0.35 ? trans.from : (data.period || trans.to);
          }
          return data.period;
        }
        if (content === 'TEMPO') return data.clock;
        if (content === 'NOME DO CAMPEONATO') return data.competition;
        // Acréscimo como na transmissão: "+3" e o tempo corrido na caixa verde.
        if (content === '+') return data.added > 0 ? `+${data.added}` : '+';
        if (content === 'AGG') return data.stoppage && data.stoppage.active ? data.stoppage.elapsed : (data.added > 0 ? '00:00' : '');
        if (content === '00 NOME' || content === '10 LUIS FELIPE') return scorer ? ([scorer.number, scorer.name].filter(Boolean).join(' ') + (scorer.ownGoal ? ' (CONTRA)' : '')).toLocaleUpperCase('pt-BR') : original;
        if (!/^\d+$/.test(content)) return original;
        if (key === 'penaltis') {
          const side = context.getTransform().f < 138 ? 'home' : 'away';
          return String(data.penalties[`${side}Total`]);
        }
        if (layer.text.align === 'center') {
          const cards = data[sideByX(context)].redCards;
          return cards >= 2 ? String(cards) : '';
        }
        const side = sideByAlign(layer);
        if (goal && goal.side === side) return String(content === '0' ? goal.before : goal.after);
        return String(data[side].score);
      },
      gradient(layer, from, to, context) {
        const f = String(from).toLowerCase();
        const t = String(to).toLowerCase();
        if (f === '#ff012d93') { centers.home = context.getTransform().e; recordBlock('home', layer, context); return [hex(data.home.colors.light), hex(data.home.colors.dark)]; }
        if (f === '#ff021543') { centers.away = context.getTransform().e; recordBlock('away', layer, context); return [hex(data.away.colors.dark), hex(data.away.colors.light)]; }
        if (f === '#ff11113b' && t === '#ff1d2964' && goal) return [hex(data[goal.side].colors.dark), hex(data[goal.side].colors.light)];
        // Tarja do nome do jogador (cinza no projeto): na cor do time, como no vídeo de demonstração.
        if (f === '#ff2c2e2e' && goal) return [hex(data[goal.side].colors.dark), hex(data[goal.side].colors.light)];
        if (f === '#ff1d2964' && t === '#ff11113b') {
          const side = context.getTransform().f < 138 ? 'home' : 'away';
          return [hex(data[side].colors.light), hex(data[side].colors.dark)];
        }
        return [from, to];
      },
      fill(layer, original, context) {
        if (layer.kind === 'text') {
          const content = String(layer.text && layer.text.content || '').trim();
          const side = nameSide(content);
          if (side && data[side] && data[side].textColor) {
            return data[side].textColor;
          }
        }
        const color = String(original || '').toLowerCase();
        // Faixinha e seu brilho (#5DBBEC, quase o mesmo tom): cores do uniforme, de fora para dentro.
        if (color === '#ff6a8cd2' || color === '#ff5dbbec') return stripPaint(sideByX(context), context);
        if (color === '#fffa1600' && !data[sideByX(context)].redCards) return '#00000000';
        if (color === '#ff4c4c4c') return CLOCK_PERIOD_BOX;
        if (color === '#ff161616') return isSingleBar(data.period) ? CLOCK_PERIOD_BOX : CLOCK_TIME_BOX;
        // Caixa verde do acréscimo e seu texto como na transmissão de 2026 (#D1F69D e preto).
        if (color === '#ffd5ff91') return '#ffd1f69d';
        // Marca de gol dos pênaltis no verde da transmissão.
        if (color === '#ff00b140') return '#ff24b801';
        if (color === '#ff304817') return '#ff000000';
        return original;
      },
      tint(layer, own) {
        const color = String(own).toLowerCase();
        // Grupo branco (tarja do jogador) não tinge nada.
        if (color === '#ffffffff') return null;
        const side = goal ? goal.side : 'home';
        if (color === '#ff11113b') return hex(data[side].colors.dark);
        if (color === '#ff9fa6be') return hex(data[side].colors.strip);
        return own;
      },
      clip(layer) {
        if (isSingleBar(data.period) && layer.kind === 'text' && String(layer.text && layer.text.content || '').trim() === '1T') return false;
        return layer.clip;
      },
      hidden(layer) {
        if (stoppageRow && goalClockLayers.has(key) && goalClockLayers.get(key).has(layer)) return true;
        const marker = key === 'penaltis' && penaltyMarkers.get(layer);
        if (marker) return !penaltyVisible(marker, data) || (entrance != null && entrance < 530);
        if (key === 'penaltis' && entrance != null && layer.text) {
          const content = String(layer.text.content || '').trim();
          if (content === 'CAS' || content === 'FOR') return entrance < 130;
          if (/^\d+$/.test(content)) return entrance < 680;
        }
        // Faixa do autor: as letras do GOOOOL ficam de fora (no gol com autor elas aparecem).
        if (Boolean(scorer) && !combined && layer.label === 'Grupo 1 Copy 2') return true;
        const trans = transProgress();
        if (trans && isSingleBar(trans.to)) {
          if (trans.p >= 0.4 && layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616' && /retângulo 3$/i.test(layer.label || '') && (layer.tracks?.location?.[0]?.v?.[1] < 100)) return true;
        } else if (isSingleBar(data.period) && !trans && layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616' && /retângulo 3$/i.test(layer.label || '') && (layer.tracks?.location?.[0]?.v?.[1] < 100)) {
          return true;
        }
        // No intervalo ou final, esconde a máscara estreita de 2 letras (47 px) para evitar recorte durante animações.
        if (isSingleBar(data.period) && layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff979b9d') return true;
        return false;
      },
      // Linha do relógio (período, tempo, "+N" e tempo corrido): caixas de 40 px como na transmissão de 2026
      // (o pacote tem 43): 1 px a menos em cima e 2 embaixo.
      extentY(layer, context) {
        if (key === 'penaltis' || !CLOCK_ROW_COLORS.includes(String(layer.fill && layer.fill.color || '').toLowerCase())) return null;
        const m = context.getTransform();
        const d = m.d || 1;
        const h = (layer.size || [100, 100])[1];
        const top = m.f - Math.abs(d) * h;
        const bottom = m.f + Math.abs(d) * h;
        if (m.f < CLOCK_ROW_Y[0] || m.f > CLOCK_ROW_Y[1] || bottom - top < 41) return null;
        const trimTop = CLOCK_TRIM_TOP;
        const trimBottom = CLOCK_TRIM_BOTTOM;
        return [(top + trimTop - m.f) / d, (bottom - trimBottom - m.f) / d];
      },
      // Alternadas: a caixa escura de cada linha vira um quadrado em volta da única marca (como na transmissão).
      extent(layer, context, ms) {
        if (key !== 'penaltis' && periodBoxes.has(layer)) {
          const a = Math.abs(context.getTransform().a) || 1;
          const w = (layer.size || [100])[0];
          const trans = transProgress();
          if (trans) {
            const m = context.getTransform();
            const center = (centers.home && centers.away) ? (centers.home + centers.away) / 2 : 319;
            if (isSingleBar(trans.to)) {
              const toHW = singleBarHalfWidth(trans.to);
              const toLeft = center - toHW;
              const toRight = center + toHW;
              const curLeft = 332.58 + (toLeft - 332.58) * trans.ease;
              const curRight = 379.56 + (toRight - 379.56) * trans.ease;
              return [(curLeft - m.e) / a, (curRight - m.e) / a];
            } else if (isSingleBar(trans.from)) {
              const fromHW = singleBarHalfWidth(trans.from);
              const fromLeft = center - fromHW;
              const fromRight = center + fromHW;
              const curLeft = fromLeft + (332.58 - fromLeft) * trans.ease;
              const curRight = fromRight + (379.56 - fromRight) * trans.ease;
              return [(curLeft - m.e) / a, (curRight - m.e) / a];
            }
          }
          if (isSingleBar(data.period)) {
            const m = context.getTransform();
            const center = (centers.home && centers.away) ? (centers.home + centers.away) / 2 : 319;
            const HALF_WIDTH = singleBarHalfWidth(data.period);
            let s = 1;
            if (key === 'entrando') {
              const trackScale = window.PlacarModel3Render?.valueAt?.(layer.tracks?.scale, ms)?.[0] ?? 0.2693;
              s = ms < 2483 ? 0 : Math.max(0, trackScale / 0.269301);
            } else if (key === 'fechando') {
              const trackScale = window.PlacarModel3Render?.valueAt?.(layer.tracks?.scale, ms)?.[0] ?? 0.2693;
              s = ms > 567 ? 0 : Math.max(0, trackScale / 0.269301);
            }
            const curHalfW = HALF_WIDTH * s;
            const devLeft = center - curHalfW;
            const devRight = center + curHalfW;
            const localLeft = (devLeft - m.e) / a;
            const localRight = (devRight - m.e) / a;
            return [localLeft, localRight];
          }
          const textLayer = periodBoxes.get(layer);
          const label = periodWidth(String(data.period || ''), textLayer, context);
          const design = periodWidth('1T', textLayer, context);
          if (label == null || design == null || !periodTextScale) return null;
          periodMeasured = true;
          periodGrow = Math.max(0, (label - design) * periodTextScale);
          return periodGrow ? [-w - periodGrow / a, w] : null;
        }
        if (key !== 'penaltis') return null;
        const m = context.getTransform();
        const a = m.a || 1;
        const w = (layer.size || [100])[0];
        const left = m.e - Math.abs(a) * w;
        const right = m.e + Math.abs(a) * w;
        const local = x => (x - m.e) / a;
        if (layer.fill && layer.fill.type === 'gradient') {
          // Caixa do time: cresce para a esquerda a partir do traço e a borda direita assenta.
          penaltyBoxRight[context.getTransform().f < 138 ? 'home' : 'away'] = right;
          if (entrance == null) return null;
          const x0 = PENALTY_IN_START_X + (left - PENALTY_IN_START_X) * enter(0, 260);
          const x1 = PENALTY_IN_START_X + (right - PENALTY_IN_START_X) * enter(130, 300);
          return [local(x0), local(Math.max(x0, x1))];
        }
        if (String(layer.fill && layer.fill.color || '').toLowerCase() !== '#ff161616') return null;
        // Caixa escura: nas alternadas vai até a última marca aberta; na entrada abre para a direita.
        const slots = data.penalties ? data.penalties.slots || 5 : 5;
        const end = slots >= 5 ? right : PENALTY_MARK_X[slots - 1] + PENALTY_BOX_PAD;
        const shown = entrance == null ? end : left + (end - left) * enter(530, 750);
        return [-w, local(shown)];
      },
      // Linha do relógio com acréscimo: no pacote fica ~3 px à direita; na transmissão, centralizada sobre o placar.
      offset(layer) {
        if (!STOPPAGE_KEYS.includes(key) || !/^Grupo (1|1 Copy|2)$/.test(layer.label || '')) return null;
        return [STOPPAGE_ROW_SHIFT, 0];
      },
      opacity(layer, at) {
        const trans = transProgress();
        const is1T = layer.kind === 'text' && String(layer.text && layer.text.content || '').trim() === '1T';
        const isTempo = layer.kind === 'text' && String(layer.text && layer.text.content || '').trim() === 'TEMPO';
        const isBlackBox = layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616';
        const isGreyBox = periodBoxes.has(layer);

        if (trans) {
          if (isSingleBar(trans.to)) {
            if (isTempo) return Math.max(0, 1 - trans.p / 0.35);
            if (isBlackBox) return Math.max(0, 1 - trans.p / 0.4);
            if (is1T) return trans.p < 0.35 ? Math.max(0, 1 - trans.p / 0.35) : markGrow((trans.p - 0.35) / 0.65);
          } else if (isSingleBar(trans.from)) {
            if (isTempo) return trans.p < 0.6 ? 0 : markGrow((trans.p - 0.6) / 0.4);
            if (isBlackBox) return trans.p < 0.6 ? 0 : markGrow((trans.p - 0.6) / 0.4);
            if (is1T) return trans.p < 0.35 ? Math.max(0, 1 - trans.p / 0.35) : markGrow((trans.p - 0.35) / 0.65);
          }
        }

        if (isSingleBar(data.period)) {
          if (is1T) {
            if (key === 'entrando') {
              if (at < 2520) return 0;
              return markGrow(Math.max(0, Math.min(1, (at - 2520) / 400)));
            }
            if (key === 'fechando') {
              if (at > 250) return 0;
              return Math.max(0, 1 - at / 250);
            }
          }
          if (isGreyBox) {
            if (key === 'entrando' && at < 2483) return 0;
            if (key === 'fechando' && at > 567) return 0;
          }
        }
        return null;
      },
      scale(layer, at) {
        const marker = key === 'penaltis' && penaltyMarkers.get(layer);
        if (marker) {
          const opening = entrance == null ? 1 : Math.max(0.05, enter(550, 750));
          if (marker.kind === 'Nulo') return opening;
          const elapsed = performance.now() - (markSince[`${marker.side}${marker.index}`] || -Infinity);
          return opening * (elapsed >= MARK_GROW_MS ? 1 : 0.3 + 0.7 * markGrow(elapsed / MARK_GROW_MS));
        }
        const trans = transProgress();
        const is1T = layer.kind === 'text' && String(layer.text && layer.text.content || '').trim() === '1T';
        if (is1T) {
          if (trans) {
            if (trans.p >= 0.35) {
              const p = (trans.p - 0.35) / 0.65;
              return 0.88 + 0.12 * markGrow(p);
            }
            return 1;
          }
          if (isSingleBar(data.period)) {
            if (key === 'entrando') {
              if (at < 2520) return 0.8;
              return 0.8 + 0.2 * markGrow(Math.max(0, Math.min(1, (at - 2520) / 400)));
            }
            if (key === 'fechando') {
              const p = Math.max(0, Math.min(1, at / 250));
              return 1 - 0.2 * p;
            }
          }
        }
        return 1;
      },
      image(layer) {
        if (/foto do jogador/i.test(layer.label)) return scorer ? crestImage(scorer.photo) : null;
        if (/casa/i.test(layer.label)) return crestImage(data.home.crest);
        if (/fora/i.test(layer.label)) return crestImage(data.away.crest);
        return goal ? crestImage(data[goal.side].crest) : null;
      },
      // Fonte do relógio (globotipo-variable no pacote) em peso normal; as outras seguem a regra do renderizador.
      weight(layer, family) {
        if (String(layer.text.content || '').trim() === '+') return 'bold ';
        if (isClockFont(layer)) return '';
        return /Model3|Light/.test(family) ? '' : 'bold ';
      },
      capHeight(layer, context) {
        if (!['TEMPO', 'AGG'].includes(String(layer.text.content || '').trim())) return 0;
        return CLOCK_CAP / (Math.abs(context.getTransform().a) || 1);
      },
      font(layer) {
        if (isClockFont(layer)) return fonts.clock;
        return isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text;
      },
      // Nomes e siglas nunca passam da borda do bloco nem encostam no número do placar (que pode ter dois dígitos).
      fitWidth(layer, content, context) {
        const original = String(layer.text.content || '').trim();
        const scale = Math.abs(context.getTransform().a) || 1;
        if (original === 'NOME DO CAMPEONATO') return 480 / scale;
        if (original === 'TEMPO' || original === 'AGG') return CLOCK_MAX_WIDTH / scale;
        if (original === '+') return STOPPAGE_SIGN_WIDTH / scale;
        if (original === '1T' && isSingleBar(content)) {
          const barW = singleBarHalfWidth(content) * 2;
          return (barW - (isExtraInt(content) ? 24 : 20.8)) / scale;
        }
        if (original === '00 NOME' || original === '10 LUIS FELIPE') return (SCORER_NAME_RIGHT - SCORER_NAME_LEFT) / scale;
        const side = nameSide(original);
        if (!side) return 0;
        const { block, score } = boxes[side];
        if (original === 'CASA' || original === 'FORA') {
          if (!block || !score) return 230 / scale;
          const center = deviceX(context, 0);
          const half = side === 'home'
            ? Math.min(center - (block.left + EDGE), (score.left - GAP) - center)
            : Math.min((block.right - EDGE) - center, center - (score.right + GAP));
          return Math.max(40, 2 * half) / scale;
        }
        if (!block || !score) return 72 / scale;
        const wrap = layer.text.wrap / 2;
        const align = layer.text.align;
        const available = side === 'home'
          ? Math.min(align === 'right' ? deviceX(context, wrap) : Infinity, score.left - GAP) - (block.left + EDGE)
          : (block.right - EDGE) - Math.max(align === 'left' ? deviceX(context, -wrap) : -Infinity, score.right + GAP);
        // Siglas do mesmo tamanho dos dois lados: as duas encolhem o quanto a mais apertada precisar (CAM com o "M" largo
        // não fica menor que GRE). A outra sigla é a do quadro anterior (o placar redesenha sem parar).
        if (original === 'CAS' || original === 'FOR') {
          const family = this.font(layer);
          context.save();
          context.font = `${this.weight(layer, family)}${layer.text.size * 3}px ${family}`;
          const need = context.measureText(content).width * scale;
          context.restore();
          abbrFit[side] = { available: Math.max(20, available), need };
          const other = abbrFit[side === 'home' ? 'away' : 'home'];
          const shrink = Math.min(1, abbrFit[side].available / (need || 1), other && other.need ? other.available / other.need : 1);
          return shrink >= 1 ? Math.max(20, available) / scale : Math.max(1, need * shrink - 0.5) / scale;
        }
        return Math.max(20, available) / scale;
      },
      shiftX(layer, content, context, width) {
        const original = String(layer.text.content || '').trim();
        // Rótulo do período: no meio da caixa que cresceu para a esquerda; no INTERVALO/FINAL, centralizado sobre toda a barra.
        if (original === '1T') {
          if (isSingleBar(content)) {
            const center = (centers.home + centers.away) / 2;
            const currentX = deviceX(context, 0);
            const scale = Math.abs(context.getTransform().a) || 1;
            return (center - currentX) / scale;
          }
          return periodGrow ? -periodGrow / 2 / (Math.abs(context.getTransform().a) || 1) : 0;
        }
        if (key === 'penaltis') {
          if (entrance == null || (original !== 'CAS' && original !== 'FOR')) return 0;
          const right = penaltyBoxRight[context.getTransform().f < 138 ? 'home' : 'away'];
          if (!right) return 0;
          return (PENALTY_IN_START_X - right) * (1 - enter(130, 300)) / (Math.abs(context.getTransform().a) || 1);
        }
        // Nome do autor começa logo depois do escudo e cresce para a direita, como no vídeo de demonstração.
        if (original === '00 NOME' || original === '10 LUIS FELIPE') {
          const scale = Math.abs(context.getTransform().a) || 1;
          return (SCORER_NAME_LEFT - (deviceX(context, layer.text.wrap / 2) - width * scale)) / scale;
        }
        // Placar espelhado: números e siglas são posicionados pelo desenho real (tinta), não pela caixa da fonte.
        const ink = context.measureText(content);
        const inkLeft = ink.actualBoundingBoxLeft || 0;
        const inkRight = ink.actualBoundingBoxRight || 0;
        const isScore = key !== 'penaltis' && layer.text.align !== 'center' && /^\d+$/.test(original);
        // Número: a borda do algarismo fica onde a caixa ficaria (mesma distância do meio dos dois lados).
        if (isScore) return layer.text.align === 'right' ? -inkRight : inkLeft;
        if (original !== 'CAS' && original !== 'FOR') return 0;
        const side = nameSide(original);
        const { block, score } = boxes[side];
        const scale = Math.abs(context.getTransform().a) || 1;
        const anchor = anchorX(layer);
        if (side === 'home') {
          const current = deviceX(context, anchor) + inkRight * scale;
          let target = block ? block.right - ABBR_INSET : current;
          if (score) target = Math.min(target, score.left - GAP);
          return (target - current) / scale;
        }
        const current = deviceX(context, anchor) - inkLeft * scale;
        let target = block ? block.left + ABBR_INSET : current;
        if (score) target = Math.max(target, score.right + GAP);
        return (target - current) / scale;
      },
      drawn(layer, content, context, x, width) {
        const original = String(layer.text.content || '').trim();
        if (original === '1T' && content) {
          const fresh = !periodWidths.has(String(content)) || !periodTextScale;
          periodWidths.set(String(content), width);
          periodTextScale = Math.abs(context.getTransform().a) || 1;
          // Primeiro rótulo medido nesta página: a caixa deste quadro ainda não sabia a largura — redesenha já.
          if (fresh && !periodMeasured && active) setTimeout(draw, 0);
        }
        if (key === 'penaltis' || layer.text.align === 'center' || !/^\d+$/.test(original)) return;
        const ink = context.measureText(content);
        const side = sideByAlign(layer);
        const box = { left: deviceX(context, x - (ink.actualBoundingBoxLeft || 0)), right: deviceX(context, x + (ink.actualBoundingBoxRight || 0)) };
        // No gol há dois números por lado (o antigo e o novo, que espera fora do bloco): só vale o que está dentro dele.
        const block = boxes[side].block;
        const center = (box.left + box.right) / 2;
        if (block && (center < block.left || center > block.right)) return;
        boxes[side].score = box;
      }
    };
  }

  // Placar fechado parado: último quadro do projeto que corresponde ao que está na tela.
  function closedSteady() {
    if (snapshot && snapshot.penaltyMode) return { key: 'penaltis', ms: Infinity };
    if (extras.added) return { key: extras.rc ? 'acrescimoRcEntrando' : 'acrescimo', ms: Infinity };
    return { key: extras.rc ? 'rcEntrando' : 'placar', ms: Infinity };
  }

  // Faixa de estatística (projeto "Informações"): entrada 0–1716 ms, parada em 1716, saída 8616–8999.
  // Só com o placar fechado parado (animações de cartão/acréscimo contam como parado); num gol, placar aberto,
  // pênaltis, escalação ou placar retirado ela some — se fixa, volta com a entrada depois.
  // Tempos de cada projeto de faixa: "Informações" (estatística) e "Soma dos Placares" (agregado: entra em ~760 ms
  // e sai esmaecendo de 10 616 a 10 899).
  const STRIP_TIMES = { informacoes: [1716, 8616, 8999], informacoesPct: [1716, 8616, 8999], soma: [760, 10616, 10899] };
  const stripProject = data => data.project || (data.percent ? 'informacoesPct' : 'informacoes');
  const stripTimes = () => STRIP_TIMES[stripProject(stat.data)] || STRIP_TIMES.informacoes;
  const CLOSED_PLAYS = ['rcEntrando', 'rcSaindo', 'acrescimoEntrando', 'acrescimoSaindo', 'acrescimoRcEntrando', 'acrescimoRcSaindo'];
  let stat = null;
  let statScale = 1;
  let statFrame = 0;
  let statTimer = 0;

  const boardSteady = () => visible && !suspended && phase === 'closed' && snapshot && !snapshot.penaltyMode && !varHold
    && (!playing || CLOSED_PLAYS.includes(playing.key));

  // Fase e instante (ms do projeto) da faixa agora; descarta a faixa quando a saída termina.
  function statState(now = performance.now()) {
    if (!stat) return null;
    if (stat.parked) return { phase: 'parked', ms: 0 };
    const k = statScale;
    const [inEnd, outFrom, end] = stripTimes();
    if (now >= stat.outStart) {
      const ms = outFrom + (now - stat.outStart) / k;
      if (ms >= end) { stat = null; return null; }
      return { phase: 'out', ms };
    }
    const elapsed = (now - stat.inStart) / k;
    return elapsed < inEnd ? { phase: 'in', ms: elapsed } : { phase: 'hold', ms: inEnd };
  }

  function holdEnd(inStart) {
    return stat.fixed ? Infinity : inStart + (stripTimes()[0] + stat.seconds * 1000) * statScale;
  }

  // Redesenha durante entrada/saída e acorda nas trocas de fase (também sem quadros, como no OBS oculto).
  function statLoop() {
    cancelAnimationFrame(statFrame);
    clearTimeout(statTimer);
    const state = statState();
    if (!playing) draw();
    if (!state || state.phase === 'parked') return;
    if (state.phase !== 'hold') statFrame = requestAnimationFrame(statLoop);
    const now = performance.now();
    const [inEnd, outFrom, end] = stripTimes();
    const next = state.phase === 'in' ? stat.inStart + inEnd * statScale
      : state.phase === 'hold' ? stat.outStart : stat.outStart + (end - outFrom) * statScale;
    if (Number.isFinite(next)) statTimer = setTimeout(statLoop, Math.max(0, next - now) + 5);
  }

  function enterStat() {
    const now = performance.now();
    stat.parked = false;
    stat.inStart = now;
    stat.outStart = holdEnd(now);
    statLoop();
  }

  // Placar saiu do fechado parado: fixa estaciona, com tempo é descartada; voltou: a estacionada entra de novo.
  function syncStat() {
    if (!stat) return;
    const steadyNow = boardSteady();
    if (!steadyNow && !stat.parked) {
      if (stat.fixed) stat.parked = true;
      else stat = null;
    } else if (steadyNow && stat.parked) enterStat();
  }

  function showStat(data, seconds = 7, fixed = false) {
    if (!data) return hideStat();
    const state = statState();
    const live = state && (state.phase === 'in' || state.phase === 'hold');
    const sameKey = live && stat.data.key === data.key;
    if (live) {
      stat.data = data;
      stat.fixed = Boolean(fixed);
      stat.seconds = Number(seconds) || 7;
      // Mesma estatística: reinicia o tempo; outra: troca o conteúdo sem reanimar (o tempo também recomeça).
      if (state.phase === 'hold') stat.outStart = stat.fixed ? Infinity : performance.now() + stat.seconds * 1000 * statScale;
      else stat.outStart = holdEnd(stat.inStart);
      if (!sameKey) draw();
      statLoop();
      return;
    }
    stat = { data, fixed: Boolean(fixed), seconds: Number(seconds) || 7, parked: false, inStart: 0, outStart: Infinity };
    if (boardSteady()) enterStat();
    else if (stat.fixed) stat.parked = true;
    else stat = null;
  }

  function hideStat() {
    const state = statState();
    if (!state) return;
    if (state.phase === 'parked') { stat = null; return; }
    if (state.phase === 'out') return;
    stat.outStart = performance.now();
    statLoop();
  }

  function updateStat(data) {
    if (!stat) return;
    if (!data) return hideStat();
    stat.data = data;
    if (!playing) draw();
  }

  // Soma dos placares: os dois "0" do projeto (o primeiro é o da casa, à esquerda) viram o agregado.
  function somaBind(data) {
    const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
    let zeros = 0;
    return {
      text(layer, original) {
        if (String(original || '').trim() !== '0') return original;
        zeros += 1;
        return zeros === 1 ? data.home : data.away;
      },
      font: hooks && hooks.font,
      weight: hooks && hooks.weight
    };
  }

  function statBind(data) {
    const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
    return {
      text(layer, original) {
        const content = String(original || '').trim();
        if (content === '0') return data.home;
        if (content === '3') return data.away;
        if (content === 'ESCANTEIOS') return data.label;
        return original;
      },
      // Referências do projeto (vídeo e imagem de exemplo) não aparecem.
      hidden: layer => /\.(mp4|png)/i.test(layer.label || ''),
      fitWidth(layer, content, context) {
        const scaleX = Math.abs(context.getTransform().a) || 1;
        return String(layer.text.content).trim() === 'ESCANTEIOS' ? STAT_LABEL_WIDTH / scaleX : STAT_NUMBER_WIDTH / scaleX;
      },
      font: hooks && hooks.font,
      weight: hooks && hooks.weight
    };
  }

  // GC de cartão (projetos "Cartão Amarelo"/"Cartão Vermelho"): passa por cima do placar fechado parado.
  const CARD_LABELS_FALLBACK = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  const CARD_PROJECTS_FALLBACK = { yellow: 'cartaoAmarelo', red: 'cartaoVermelho', secondYellow: 'cartaoVermelho' };
  const cardLabels = () => (window.Placar && window.Placar.CARD_LABELS) || CARD_LABELS_FALLBACK;
  const cardProjects = () => (window.Placar && window.Placar.CARD_PROJECTS) || CARD_PROJECTS_FALLBACK;
  const CARD_NAME_WIDTH = 300;
  const argb = value => window.PlacarModel3Render.argbToCss(value);
  // Amarelo do cartão = a cor final do cartão no projeto amarelo (o segundo amarelo pinta meio a meio com o vermelho).
  const cardYellow = (() => {
    const layer = ((timelines.cartaoAmarelo || {}).layers || []).find(item => item.label === 'Retângulo 2');
    const keys = layer && layer.tracks.fillColor;
    return keys && keys.length ? keys[keys.length - 1].v : '#ffffe600';
  })();
  const crestFallbacks = new Map();
  function crestFallback(abbr, color = '#ffffff') {
    const key = `${abbr}:${color}`;
    if (crestFallbacks.has(key)) return crestFallbacks.get(key);
    const element = document.createElement('canvas');
    element.width = 240;
    element.height = 240;
    const g = element.getContext('2d');
    g.fillStyle = color;
    g.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(abbr, 120, 124);
    crestFallbacks.set(key, element);
    return element;
  }

  function cardBind(item) {
    const team = snapshot[item.side] || {};
    const card = item.card || item;
    return {
      text(layer, original) {
        const content = String(original || '').trim();
        if (content === '00 NOME') return [card.number, card.name].filter(Boolean).join(' ').toLocaleUpperCase('pt-BR');
        if (content === 'CARTÃO AMARELO' || content === 'CARTÃO VERMELHO') return cardLabels()[card.type] || content;
        return original;
      },
      image(layer) {
        if (layer.label === 'Escudo') return (team.crest && crestImage(team.crest)) || crestFallback(team.abbr || '', team.textColor || '#ffffff');
        // Foto do jogador: sem foto (ou ainda carregando), nada no lugar — decisão do usuário.
        if (/foto do jogador/i.test(layer.label)) return (card.photo && crestImage(card.photo)) || null;
        return null;
      },
      fill(layer, original, context) {
        const color = String(original || '').toLowerCase();
        if (color === '#ff11113b') return hex(team.colors && team.colors.dark);
        // Segundo amarelo: cartãozinho metade amarelo, metade vermelho, do mesmo tamanho e sem barra no meio (pedido do usuário).
        if (layer.label === 'Retângulo 2' && card.type === 'secondYellow') {
          const w = (layer.size || [100])[0];
          const paint = context.createLinearGradient(-w, 0, w, 0);
          [[0, cardYellow], [0.5, cardYellow], [0.5, original], [1, original]]
            .forEach(([stop, value]) => paint.addColorStop(stop, argb(value)));
          return paint;
        }
        return original;
      },
      // Faixa do cartão (degradê #11113B no pacote): na cor do time, do escuro para o claro.
      gradient(layer, from, to) {
        if (String(from).toLowerCase() === '#ff11113b' && team.colors) return [hex(team.colors.dark), hex(team.colors.light)];
        return [from, to];
      },
      fitWidth(layer, content, context) {
        if (String(layer.text.content).trim() !== '00 NOME') return 0;
        return CARD_NAME_WIDTH / (Math.abs(context.getTransform().a) || 1);
      },
      font: layer => isClockFont(layer) ? fonts.clock : isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text,
      // Proporção da transmissão (Globo, cartão amarelo de 2026): o nome um pouco menor e a linha do cartão fina e
      // menor (na reserva saía tudo em negrito e grande).
      weight: (layer, family) => isClockFont(layer) || isCardLabel(layer) ? '' : /Model3|Light/.test(family) ? '' : 'bold ',
      capHeight(layer, ctx) {
        const scale = isCardLabel(layer) ? CARD_LABEL_SCALE : String(layer.text.content).trim() === '00 NOME' ? CARD_NAME_SCALE : 0;
        if (!scale) return 0;
        const family = this.font(layer);
        ctx.font = `${this.weight(layer, family)}${layer.text.size * 3}px ${family}`;
        return (ctx.measureText('H').actualBoundingBoxAscent || layer.text.size * 2.1) * scale;
      }
    };
  }
  const CARD_NAME_SCALE = 0.875;
  const CARD_LABEL_SCALE = 0.91;
  const isCardLabel = layer => ['CARTÃO AMARELO', 'CARTÃO VERMELHO'].includes(String(layer.text && layer.text.content || '').trim());

  // GC de substituição (projeto "Substituição"): o texto sem rótulo (triângulo vermelho) é quem sai e aparece
  // sozinho primeiro; o "3 LÉO ORTIZ Copy" (triângulo verde) é quem entra e fica sozinho no fim.
  // Correção do pacote: no "Placar (Aberto)" os pedaços da faixinha da casa (Grupo 2) terminam em 1,2 s, enquanto os do
  // visitante (Grupo 1) duram o projeto todo — a faixinha da casa sumia com o placar aberto.
  (() => {
    const scene = timelines.aberto;
    const home = scene && scene.layers.find(layer => layer.label === 'Grupo 2' && layer.scene);
    const away = scene && scene.layers.find(layer => layer.label === 'Grupo 1' && layer.scene);
    const end = away && away.scene.layers.length ? Math.max(...away.scene.layers.map(layer => layer.end)) : 0;
    if (home && end) home.scene.layers.forEach(layer => { layer.end = Math.max(layer.end, end); });
  })();

  // Correção do pacote (comparada com a transmissão): sozinho, o nome de quem sai ficava 2 px acima do meio da faixa
  // (124 contra 126 de quem entra e do centro da faixa); desce para o meio.
  (() => {
    const scene = timelines.substituicao;
    const out = scene && scene.layers.find(layer => layer.text && String(layer.text.content).trim() === '00 NOME' && layer.label !== '3 LÉO ORTIZ Copy');
    const keys = out && out.tracks.location;
    if (keys) keys.forEach(key => { if (key.t < 2700 && Math.round(key.v[1]) <= 167) key.v = [key.v[0], key.v[1] + 2, key.v[2]]; });
  })();

  const SUB_NAME_WIDTH = 250;
  const SUB_IN_LABEL = '3 LÉO ORTIZ Copy';
  // No pacote a faixa da substituição fica 3,3 px abaixo da do cartão (e do placar) e o escudo 5 px: o GC inteiro sobe
  // para a altura do cartão, com o escudo centrado na faixa (medido das próprias linhas do tempo).
  const restY = (key, label) => {
    const layer = ((timelines[key] || {}).layers || []).find(item => item.label === label);
    const keys = layer && layer.tracks.location;
    return keys && keys.length ? keys[Math.min(1, keys.length - 1)].v[1] : 0;
  };
  const subAlign = {
    body: restY('cartaoAmarelo', 'Retângulo 1') - restY('substituicao', 'Retângulo 1'),
    crest: restY('cartaoAmarelo', 'Escudo') - restY('substituicao', 'Escudo')
  };
  // Substituição com mais de um par (como na transmissão): até 3 barras, uma abaixo da outra; o escudo só na primeira.
  // Passo entre as barras na cena de 1920×1080: faixa de 74 px + vão de 8 px (medidos na transmissão); acompanha a
  // escala do placar porque é aplicado na própria cena.
  const SUB_STACK_MAX = 3;
  const SUB_STACK_STEP = 82;
  function drawSubStack(ctx, scene, ms, first) {
    subItems(first).forEach((item, index) => {
      ctx.save();
      ctx.translate(0, index * SUB_STACK_STEP);
      drawScene(ctx, scene, ms, subBind(item, index));
      ctx.restore();
    });
  }

  function subBind(item, index = 0) {
    const team = snapshot[item.side] || {};
    const sub = item.sub || item;
    const label = (number, name) => [number, name].filter(Boolean).join(' ').toLocaleUpperCase('pt-BR');
    return {
      text(layer, original) {
        if (String(original || '').trim() !== '00 NOME') return original;
        return layer.label === SUB_IN_LABEL ? label(sub.inNumber, sub.inName) : label(sub.outNumber, sub.outName);
      },
      image(layer) {
        if (layer.label === 'Escudo') return (team.crest && crestImage(team.crest)) || crestFallback(team.abbr || '', team.textColor || '#ffffff');
        return null;
      },
      gradient(layer, from, to) {
        if (String(from).toLowerCase() === '#ff11113b' && team.colors) return [hex(team.colors.dark), hex(team.colors.light)];
        return [from, to];
      },
      fitWidth(layer, content, context) {
        if (String(layer.text.content).trim() !== '00 NOME') return 0;
        return SUB_NAME_WIDTH / (Math.abs(context.getTransform().a) || 1);
      },
      offset: layer => [0, layer.label === 'Escudo' ? subAlign.crest : subAlign.body],
      hidden: layer => index > 0 && layer.label === 'Escudo',
      font: layer => isClockFont(layer) ? fonts.clock : isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text,
      // Como na transmissão (e no cartão): os nomes em peso normal, não negrito.
      weight: (layer, family) => isClockFont(layer) || String(layer.text && layer.text.content).trim() === '00 NOME' ? '' : /Model3|Light/.test(family) ? '' : 'bold '
    };
  }

  // VAR (o pacote não tem projeto de VAR): GC de cartão com a faixa neutra do pacote, sem cartãozinho nem foto e
  // "VAR" no lugar do escudo. A checagem para no quadro de repouso (entrada pronta, saída ainda não começou).
  const VAR_KINDS_FALLBACK = { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
  const VAR_DECISIONS_FALLBACK = { goalConfirmed: 'GOL CONFIRMADO', goalCancelled: 'GOL ANULADO', penaltyAwarded: 'PÊNALTI MARCADO', penaltyCancelled: 'PÊNALTI CANCELADO', redCard: 'CARTÃO VERMELHO', cardCancelled: 'CARTÃO CANCELADO', identity: 'ERRO DE IDENTIDADE', cornerCorrected: 'ESCANTEIO CORRIGIDO', decisionKept: 'DECISÃO MANTIDA', custom: '' };
  const varKinds = () => (window.Placar && window.Placar.VAR_KINDS) || VAR_KINDS_FALLBACK;
  const varDecisions = () => (window.Placar && window.Placar.VAR_DECISIONS) || VAR_DECISIONS_FALLBACK;
  const VAR_PROJECT = 'cartaoAmarelo';
  let varHoldMs = 3000;
  // Troca checagem → decisão sem tempo morto: a saída começa quando os textos começam a sair e a decisão começa
  // quando a faixa abre; o selo fica parado (antes de 1 100 ms ele ainda está entrando; depois de 4 300, saindo).
  let varExitFrom = 3950;
  let varContinueFrom = 640;
  const VAR_CREST_IN = 1100;
  // Na decisão emendada, o trecho parado do pacote entre a faixa aberta e a entrada dos textos é pulado.
  const VAR_IDLE = [1250, 1470];
  const VAR_CREST_OUT = 4300;
  const VAR_BADGE_WIDTH = 150;
  // Largura dos textos do VAR: deixa espaço para o escudo do time na ponta da faixa (e a mesma folga sem ele).
  const VAR_TEXT_WIDTH = 250;
  let varHold = null;
  let varPending = null;
  // Selo "VAR" no lugar do escudo: quadrado na cor da faixa (#11113B do pacote), borda branca e o texto no meio.
  let varBadgeCanvas = null;
  function varBadge() {
    if (varBadgeCanvas) return varBadgeCanvas;
    const element = document.createElement('canvas');
    element.width = 240;
    element.height = 240;
    const g = element.getContext('2d');
    const [x, y, side, radius] = [30, 34, 180, 26];
    g.beginPath();
    g.moveTo(x + radius, y);
    g.arcTo(x + side, y, x + side, y + side, radius);
    g.arcTo(x + side, y + side, x, y + side, radius);
    g.arcTo(x, y + side, x, y, radius);
    g.arcTo(x, y, x + side, y, radius);
    g.closePath();
    g.fillStyle = '#11113b';
    g.fill();
    g.lineWidth = 10;
    g.strokeStyle = '#ffffff';
    g.stroke();
    let size = 96;
    g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
    const width = g.measureText('VAR').width || 1;
    if (width > VAR_BADGE_WIDTH) size = Math.floor(size * VAR_BADGE_WIDTH / width);
    g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('VAR', 120, 124);
    varBadgeCanvas = element;
    return element;
  }
  function varBind(item, marks = {}) {
    const info = item.var || item;
    const team = item.side ? snapshot[item.side] : null;
    const upper = value => String(value || '').toLocaleUpperCase('pt-BR');
    const top = () => info.mode === 'check' ? (varKinds()[info.kind] || varKinds().check)
      : info.decision === 'custom' ? info.decisionText : varDecisions()[info.decision];
    const bottom = () => {
      if (info.mode === 'check') return info.motive;
      const player = [info.number, info.name].filter(Boolean).join(' ');
      return player || (team ? team.name : '');
    };
    return {
      text(layer, original) {
        const content = String(original || '').trim();
        if (content === '00 NOME') return upper(top());
        if (content === 'CARTÃO AMARELO' || content === 'CARTÃO VERMELHO') return upper(bottom());
        return original;
      },
      image(layer, context) {
        if (layer.label !== 'Escudo') return null;
        if (context) marks.crest = { matrix: context.getTransform(), size: layer.size || [540, 540] };
        return varBadge();
      },
      // Ponta direita da faixa (o escudo do time fica centrado nela).
      gradient(layer, from, to, context) {
        if (layer.label === 'Retângulo 1' && context) {
          const m = context.getTransform();
          marks.barRight = m.e + m.a * (layer.size || [100])[0];
        }
        return [from, to];
      },
      hidden: layer => layer.label === 'Retângulo 2' || /foto do jogador/i.test(layer.label || ''),
      layerTime(layer, ms) {
        if (layer.label !== 'Escudo' || !item.pin) return ms;
        return item.pin === 'in' ? Math.max(ms, VAR_CREST_IN) : Math.min(ms, VAR_CREST_OUT);
      },
      fitWidth(layer, content, context) {
        const original = String(layer.text.content).trim();
        if (original !== '00 NOME' && original !== 'CARTÃO AMARELO') return 0;
        // Mesma folga antes da ponta da faixa com ou sem o escudo do time (sem ele o texto encostava na ponta).
        return VAR_TEXT_WIDTH / (Math.abs(context.getTransform().a) || 1);
      },
      font: layer => isClockFont(layer) ? fonts.clock : isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text,
      weight: (layer, family) => isClockFont(layer) ? '' : /Model3|Light/.test(family) ? '' : 'bold '
    };
  }

  // GC do VAR: o projeto com a ligação e, se houver time, o escudo dele (mesmo tamanho do selo) na ponta da faixa.
  function drawVar(scene, ms, item) {
    const marks = {};
    drawScene(ctx, scene, ms, varBind(item, marks));
    const team = item.side ? snapshot[item.side] : null;
    if (!team || !marks.crest || marks.barRight == null) return;
    const image = (team.crest && crestImage(team.crest)) || crestFallback(team.abbr || '', team.textColor || '#ffffff');
    if (!image || !image.width || !image.height) return;
    const m = marks.crest.matrix;
    const [w, h] = marks.crest.size;
    const ratio = Math.min(2 * w / image.width, 2 * h / image.height);
    ctx.save();
    ctx.setTransform(m.a, m.b, m.c, m.d, marks.barRight, m.f);
    ctx.drawImage(image, -image.width * ratio / 2, -image.height * ratio / 2, image.width * ratio, image.height * ratio);
    ctx.restore();
  }

  // Placar fechado parado por baixo do cartão (último quadro do que está na tela).
  function drawClosedUnder() {
    const under = closedSteady();
    const scene = timelines[under.key];
    if (scene) drawScene(ctx, scene, Math.min(under.ms, scene.duration - LAST_FRAME), makeBind(under.key));
  }

  function drawStat() {
    syncStat();
    const state = statState();
    if (!state || state.phase === 'parked') return;
    const project = stripProject(stat.data);
    const scene = timelines[project];
    if (scene) drawScene(ctx, scene, state.ms, project === 'soma' ? somaBind(stat.data) : statBind(stat.data));
  }

  function draw() {
    // Escalação do Modelo 3 desenhando no mesmo canvas: o placar não desenha nem apaga.
    if (!ctx || !snapshot || suspended) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!visible && !playing) { syncStat(); return; }
    if (!playing && varHold && timelines[VAR_PROJECT]) {
      drawClosedUnder();
      drawVar(timelines[VAR_PROJECT], varHoldMs, varHold);
      drawStat();
      return;
    }
    const current = playing || steady;
    const scene = timelines[current.key];
    if (!scene) return;
    const elapsed = playing ? performance.now() - playing.startedAt : 0;
    // Último quadro = um quadro (30 fps) antes do fim: no instante final várias camadas do pacote já saíram de cena.
    const ms = current.periodTransition ? scene.duration - LAST_FRAME
      : !playing ? Math.min(current.ms, scene.duration - LAST_FRAME)
        : playing.segments ? segmentTime(playing.segments, elapsed)
          : Math.min(playing.to, playing.from + elapsed);
    const entrance = current.entrance ? (current.reverse ? PENALTY_IN_MS - ms : ms) : null;
    const stoppageRow = Boolean(playing && /^gol/.test(current.key) && extras.added);
    // Linha do relógio por baixo: as letras do GOOOOL passam por cima dela, como no pacote.
    if (stoppageRow) drawStoppageRow();
    if (playing && (playing.card || playing.sub || playing.var)) {
      drawClosedUnder();
      if (playing.var) drawVar(scene, ms, playing.var);
      else if (playing.card) drawScene(ctx, scene, ms, cardBind(playing.card));
      else drawSubStack(ctx, scene, ms, playing.sub);
    } else drawScene(ctx, scene, ms, makeBind(current.key, current.goal, current.scorer, entrance, stoppageRow, Boolean(current.combined), current.periodTransition));
    drawStat();
  }

  // Termina a animação atual (também chamado por timer, caso o navegador pause os quadros, como no OBS com a fonte oculta).
  function finish() {
    const done = playing;
    playing = null;
    clearTimeout(playTimer);
    if (done && done.onEnd) done.onEnd();
    draw();
    if (playing && !frame && active) frame = requestAnimationFrame(loop);
  }

  function loop() {
    frame = 0;
    if (!active) return;
    draw();
    if (playing && performance.now() - playing.startedAt >= playing.to - playing.from) finish();
    else if (playing && !frame) frame = requestAnimationFrame(loop);
  }

  // Toca um projeto de from a to (ms); ao terminar chama onEnd. Interrompe o que estiver tocando.
  function play(key, options = {}) {
    const scene = timelines[key];
    if (!scene) return;
    const segments = options.segments || null;
    const length = segments ? segments.reduce((sum, [start, end]) => sum + end - start, 0) : null;
    const entry = { key, from: segments ? 0 : options.from || 0, to: segments ? length : options.to === undefined ? scene.duration : options.to, segments, startedAt: performance.now(), goal: options.goal, scorer: options.scorer, card: options.card, sub: options.sub, var: options.var, combined: options.combined, entrance: options.entrance, reverse: options.reverse, periodTransition: options.periodTransition, onEnd: options.onEnd };
    playing = entry;
    clearTimeout(playTimer);
    playTimer = setTimeout(() => { if (playing === entry) finish(); }, entry.to - entry.from + 80);
    draw();
    if (!frame) frame = requestAnimationFrame(loop);
  }

  let supersamplingEnabled = false;
  let currentDpr = 1;
  let rawGetTransform = null;
  let rawSetTransform = null;

  function applySupersampling(enabled) {
    supersamplingEnabled = Boolean(enabled);
    if (!canvas || !ctx) return;
    const targetDpr = supersamplingEnabled ? 2 : 1;
    if (targetDpr === currentDpr) return;
    currentDpr = targetDpr;
    canvas._ssDpr = currentDpr;

    canvas.width = 1920 * currentDpr;
    canvas.height = 1080 * currentDpr;
    canvas.style.width = '1920px';
    canvas.style.height = '1080px';

    if (!rawGetTransform) {
      rawGetTransform = ctx.getTransform;
      rawSetTransform = ctx.setTransform;
    }

    if (currentDpr === 1) {
      ctx.getTransform = rawGetTransform;
      ctx.setTransform = rawSetTransform;
      delete ctx.resetTransform;
      rawSetTransform.call(ctx, 1, 0, 0, 1, 0, 0);
    } else {
      ctx.getTransform = function () {
        const m = rawGetTransform.call(this);
        return new DOMMatrix([
          m.a / currentDpr,
          m.b / currentDpr,
          m.c / currentDpr,
          m.d / currentDpr,
          m.e / currentDpr,
          m.f / currentDpr
        ]);
      };
      ctx.setTransform = function (a, b, c1, d, e, f) {
        if (arguments.length === 6) {
          return rawSetTransform.call(
            this,
            a * currentDpr,
            b * currentDpr,
            c1 * currentDpr,
            d * currentDpr,
            e * currentDpr,
            f * currentDpr
          );
        }
        if (arguments.length === 1 && arguments[0] && typeof arguments[0] === 'object') {
          const m = arguments[0];
          return rawSetTransform.call(
            this,
            (m.a != null ? m.a : 1) * currentDpr,
            (m.b != null ? m.b : 0) * currentDpr,
            (m.c != null ? m.c : 0) * currentDpr,
            (m.d != null ? m.d : 1) * currentDpr,
            (m.e != null ? m.e : 0) * currentDpr,
            (m.f != null ? m.f : 0) * currentDpr
          );
        }
        if (arguments.length === 0) {
          return rawSetTransform.call(this, currentDpr, 0, 0, currentDpr, 0, 0);
        }
        return rawSetTransform.apply(this, arguments);
      };
      ctx.resetTransform = function () {
        rawSetTransform.call(this, currentDpr, 0, 0, currentDpr, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (visible || playing) draw();
    if (window.PlacarModel3Lineup && window.PlacarModel3Lineup.redraw) window.PlacarModel3Lineup.redraw();
    if (window.PlacarModel3Intro && window.PlacarModel3Intro.redraw) window.PlacarModel3Intro.redraw();
  }

  function mount(element) {
    if (root) return;
    root = element;
    canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    canvas.className = 'model3-canvas';
    root.appendChild(canvas);
    ctx = canvas.getContext('2d');
    if (supersamplingEnabled) {
      currentDpr = 1;
      applySupersampling(true);
    }
  }

  let lastPeriod = null;
  let lastGameId = null;
  const PERIOD_TRANSITION_MS = 550;
  function playPeriodTransition(fromPeriod, toPeriod, onEnd) {
    const scene = timelines.placar;
    if (!scene) {
      if (onEnd) onEnd();
      return;
    }
    const transition = {
      from: fromPeriod,
      to: toPeriod,
      startedAt: performance.now(),
      duration: PERIOD_TRANSITION_MS
    };
    play('placar', {
      from: 0,
      to: PERIOD_TRANSITION_MS,
      periodTransition: transition,
      onEnd: () => {
        steady = closedSteady();
        if (onEnd) onEnd();
        else settle();
      }
    });
  }

  function render(nextSnapshot, nextModule = {}) {
    active = true;
    const gameChanged = Boolean(nextSnapshot.gameId && lastGameId && nextSnapshot.gameId !== lastGameId);
    lastGameId = nextSnapshot.gameId || null;
    if (gameChanged) {
      extras = { rc: false, added: false };
      if (playing && /^acrescimo/.test(playing.key)) {
        playing = null;
        clearTimeout(playTimer);
      }
      goalQueue.length = 0;
      steady = closedSteady();
    }
    const oldPeriod = lastPeriod || (snapshot && snapshot.period);
    lastPeriod = nextSnapshot.period;
    snapshot = nextSnapshot;
    module = nextModule;
    if (typeof module.supersampling === 'boolean') {
      applySupersampling(module.supersampling);
    }
    root.hidden = false;
    // Escudos já carregados antes de qualquer entrada ou gol precisar deles.
    crestImage(snapshot.home.crest);
    crestImage(snapshot.away.crest);
    applyFont('text', module.textFont);
    applyFont('number', module.numberFont);
    applyFont('clock', module.clockFont);
    applyPlacement();
    // No intervalo ou fim de jogo, cancela acréscimos imediatamente para evitar conflitos visuais
    if (['INTERVALO', 'FINAL', 'INT PRORROGAÇÃO'].includes(nextSnapshot.period)) {
      extras.added = false;
      if (playing && /^acrescimo/.test(playing.key)) {
        playing = null;
        clearTimeout(playTimer);
      }
    }
    const singlePeriods = ['INTERVALO', 'FINAL', 'INT PRORROGAÇÃO'];
    const periodChanged = oldPeriod && oldPeriod !== nextSnapshot.period;
    if (visible && phase === 'closed' && !playing && periodChanged && (singlePeriods.includes(oldPeriod) || singlePeriods.includes(nextSnapshot.period))) {
      playPeriodTransition(oldPeriod, nextSnapshot.period);
    }
    // Entrou nos pênaltis com o placar fechado parado: toca a entrada do quadro; ao sair, volta ao placar na hora.
    if (!playing && phase === 'closed' && (steady.key === 'penaltis') !== (closedSteady().key === 'penaltis')) {
      if (visible && closedSteady().key === 'penaltis') playPenaltiesIn();
      else steady = closedSteady();
    }
    trackPenaltyMarks();
    if (!playing) draw();
    settle();
  }

  // Posição e escala do placar na cena; a escalação (tela cheia) usa o canvas sem elas.
  function applyPlacement() {
    if (!root) return;
    // Com a escalação fixa centralizando, o placar aberto desliza para o centro dele e volta ao fechar.
    const shift = module.openX !== undefined && (phase === 'opening' || phase === 'open');
    root.style.transition = !suspended && module.openX !== undefined ? 'transform 600ms ease' : '';
    root.style.transform = suspended ? 'none' : `translate(${Number(shift ? module.openX : module.x) || 0}px, ${Number(module.y) || 0}px) scale(${Number(module.scale) || 1})`;
  }

  const busy = () => Boolean(playing) || Boolean(varHold);

  // Gols têm prioridade: com o placar aberto, fecha primeiro; depois volta a abrir se ainda pedido.
  function settle() {
    if (!visible || busy()) return;
    if (goalQueue.length) {
      if (phase === 'open') closeNow();
      else if (phase === 'closed') startGoal();
      return;
    }
    // Pênaltis: só o quadro de pênaltis (sem abrir o placar, sem cartão nem acréscimo).
    if (snapshot.penaltyMode) {
      if (phase === 'open') closeNow();
      return;
    }
    if (phase === 'closed' && !wantOpen && stepExtras()) return;
    if (wantOpen && phase === 'closed') openNow();
    else if (!wantOpen && phase === 'open') closeNow();
  }

  // Um passo por vez até o placar mostrar o que o jogo pede, só com projetos do pacote:
  // acréscimo chegando com cartão na tela → cartão sai, acréscimo entra, cartão volta (com o projeto "RC entrando").
  function stepExtras() {
    const want = {
      rc: Boolean(snapshot.home.redCards || snapshot.away.redCards),
      added: Boolean(Number(snapshot.added) > 0 || (snapshot.stoppage && snapshot.stoppage.active))
    };
    let key = null;
    let next = null;
    if (extras.added && (!want.added || (extras.rc && !want.rc))) { key = extras.rc ? 'acrescimoRcSaindo' : 'acrescimoSaindo'; next = { rc: false, added: false }; }
    else if (extras.added && want.rc && !extras.rc) { key = 'acrescimoRcEntrando'; next = { rc: true, added: true }; }
    else if (!extras.added && extras.rc && (!want.rc || want.added)) { key = 'rcSaindo'; next = { rc: false, added: false }; }
    else if (!extras.added && !extras.rc && want.added) { key = 'acrescimoEntrando'; next = { rc: false, added: true }; }
    else if (!extras.added && !extras.rc && want.rc) { key = 'rcEntrando'; next = { rc: true, added: false }; }
    if (!key || !timelines[key]) return false;
    play(key, { onEnd: () => { extras = next; steady = closedSteady(); settle(); } });
    return true;
  }

  function startGoal() {
    const item = goalQueue.shift();
    const onEnd = () => { steady = closedSteady(); settle(); };
    if (item.var) {
      if (!timelines[VAR_PROJECT]) { onEnd(); return; }
      if (item.var.mode !== 'check') {
        // Decisão emendada na checagem: começa com a faixa abrindo e o selo já parado.
        item.pin = item.var.continue ? 'in' : null;
        const duration = timelines[VAR_PROJECT].duration;
        if (item.var.continue && varContinueFrom > 0 && duration > VAR_IDLE[1]) {
          play(VAR_PROJECT, { var: item, segments: [[varContinueFrom, VAR_IDLE[0]], [VAR_IDLE[1], duration]], onEnd });
        } else play(VAR_PROJECT, { var: item, from: item.var.continue ? Math.min(varContinueFrom, duration) : 0, onEnd });
        return;
      }
      if (item.var.instant) { varHold = item; draw(); return; }
      play(VAR_PROJECT, { var: item, to: varHoldMs, onEnd: () => {
        varHold = item;
        const pending = varPending;
        varPending = null;
        if (pending) leaveCheck(pending);
        else draw();
      } });
      return;
    }
    if (item.sub) {
      if (!timelines.substituicao) { onEnd(); return; }
      play('substituicao', { sub: item, onEnd });
      return;
    }
    if (item.card) {
      const key = cardProjects()[item.card.type];
      if (!timelines[key]) { onEnd(); return; }
      play(key, { card: item, onEnd });
      return;
    }
    if (item.combined) {
      const key = item.side === 'away' ? 'golJogadorFora' : 'golJogadorCasa';
      if (!timelines[key]) { play(item.side === 'away' ? 'golFora' : 'golCasa', { goal: item, onEnd }); return; }
      play(key, { goal: { side: item.side, before: item.before, after: item.after }, scorer: item.scorer, combined: true, onEnd });
      return;
    }
    if (item.scorer) {
      const key = item.side === 'away' ? 'golJogadorFora' : 'golJogadorCasa';
      const scene = timelines[key];
      if (!scene) { onEnd(); return; }
      const score = snapshot[item.side].score;
      play(key, { segments: SCORER_SEGMENTS(scene.duration), goal: { side: item.side, before: score, after: score }, scorer: item.scorer, onEnd });
      return;
    }
    play(item.side === 'away' ? 'golFora' : 'golCasa', { goal: item, onEnd });
  }

  // VAR: checagem (para até a decisão), decisão (GC e, se houver, o GC de cartão do jogador) e retirar.
  const dropQueuedChecks = () => {
    for (let index = goalQueue.length - 1; index >= 0; index -= 1) {
      if (goalQueue[index].var && goalQueue[index].var.mode === 'check') goalQueue.splice(index, 1);
    }
  };
  const checkEntering = () => Boolean(playing && playing.var && playing.var.var.mode === 'check' && !varHold);
  // Saída da checagem parada; depois põe na frente da fila o que veio com a decisão.
  function leaveCheck(next) {
    const held = varHold;
    varHold = null;
    if (!held) { goalQueue.unshift(...next); settle(); return; }
    // Com decisão: o selo fica parado e a decisão emenda; sem decisão (retirar): saída inteira.
    const decision = next[0] && next[0].var && next[0].var.mode === 'decision';
    if (decision) next[0].var.continue = true;
    held.pin = decision ? 'out' : null;
    const from = Math.max(varHoldMs, Math.min(varExitFrom, timelines[VAR_PROJECT].duration));
    play(VAR_PROJECT, { var: held, from, onEnd: () => { goalQueue.unshift(...next); steady = closedSteady(); settle(); } });
  }

  function varCheck(data, options = {}) {
    if (!visible || !data) return;
    const side = ['home', 'away'].includes(data.side) ? data.side : '';
    const info = { mode: 'check', kind: data.kind === 'monitor' ? 'monitor' : 'check', motive: String(data.motive || '') };
    if (varHold) { Object.assign(varHold.var, info); varHold.side = side; draw(); return; }
    if (checkEntering()) { Object.assign(playing.var.var, info); playing.var.side = side; return; }
    dropQueuedChecks();
    goalQueue.push({ side, var: { ...info, instant: Boolean(options.instant) } });
    settle();
  }

  function varDecision(data) {
    if (!visible || !data) return;
    const side = ['home', 'away'].includes(data.side) ? data.side : '';
    const next = [{ side, var: { mode: 'decision', decision: String(data.decision || 'decisionKept'), decisionText: String(data.decisionText || ''), number: String(data.number || ''), name: String(data.name || '') } }];
    const card = data.card;
    if (card && side) next.push({ side, card: { type: ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow', number: String(card.number || ''), name: String(card.name || ''), photo: card.photo || '' } });
    dropQueuedChecks();
    if (checkEntering()) { varPending = next; return; }
    if (varHold) { leaveCheck(next); return; }
    goalQueue.push(...next);
    settle();
  }

  function varClear() {
    dropQueuedChecks();
    if (checkEntering()) { varPending = []; return; }
    if (varHold) leaveCheck([]);
  }

  // Pares de um GC de substituição (o primeiro e os empilhados abaixo dele).
  const subItems = item => [item, ...((item && item.more) || []).map(sub => ({ side: item.side, sub }))];

  // GC de cartão: mesma fila do gol e do autor; só com o placar exibido.
  // GC de substituição: até 3 pares num GC só (barras empilhadas); 4 ou 5 pares viram dois GCs; só com o placar exibido.
  function playSubstitution(side, pairs) {
    if (!visible || !['home', 'away'].includes(side) || !Array.isArray(pairs) || !pairs.length) return;
    const clean = pairs.slice(0, 5).map(pair => ({
      outNumber: String(pair && pair.outNumber || ''), outName: String(pair && pair.outName || ''),
      inNumber: String(pair && pair.inNumber || ''), inName: String(pair && pair.inName || '')
    }));
    for (let start = 0; start < clean.length; start += SUB_STACK_MAX) {
      const group = clean.slice(start, start + SUB_STACK_MAX);
      goalQueue.push({ side, sub: group[0], more: group.slice(1) });
    }
    settle();
  }

  function playCard(side, card) {
    if (!visible || !['home', 'away'].includes(side) || !card) return;
    const type = ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow';
    goalQueue.push({ side, card: { type, number: String(card.number || ''), name: String(card.name || ''), photo: card.photo || '' } });
    settle();
  }

  // Autor do gol: mesma fila e mesmas regras do gol; só com o placar exibido.
  function playScorer(side, scorer) {
    if (!visible || !['home', 'away'].includes(side)) return;
    goalQueue.push({ side, scorer: { number: String(scorer && scorer.number || ''), name: String(scorer && scorer.name || ''), ownGoal: Boolean(scorer && scorer.ownGoal), photo: scorer && scorer.photo || '' } });
    settle();
  }

  // Gol com autor: o projeto do gol com o jogador inteiro (GOOOOL e faixa do jogador) numa animação só.
  function playGoalWithScorer(side, before, after, scorer) {
    if (!visible || !['home', 'away'].includes(side)) return;
    goalQueue.push({ side, before: Number(before) || 0, after: Number(after) || 0, combined: true,
      scorer: { number: String(scorer && scorer.number || ''), name: String(scorer && scorer.name || ''), ownGoal: Boolean(scorer && scorer.ownGoal), photo: scorer && scorer.photo || '' } });
    settle();
  }

  // Gol do pacote: escudo e faixa na cor do time, GOOOOL com os ecos; o número troca dentro do bloco.
  function playGoal(side, before, after) {
    if (!visible || !['home', 'away'].includes(side)) return;
    goalQueue.push({ side, before: Number(before) || 0, after: Number(after) || 0 });
    settle();
  }

  function testGoal(side) {
    if (!snapshot || !snapshot[side]) return;
    playGoal(side, snapshot[side].score, snapshot[side].score);
  }

  // Correção do placar para menos: cancela gols, autor, cartões e substituições pedidos; o VAR fica (é a decisão
  // dele — GOL ANULADO — que baixa o placar).
  function cancelGoals() {
    for (let index = goalQueue.length - 1; index >= 0; index -= 1) {
      if (!goalQueue[index].var) goalQueue.splice(index, 1);
    }
    if (playing && (/^gol/.test(playing.key) || playing.card || playing.sub)) {
      playing = null;
      clearTimeout(playTimer);
      steady = closedSteady();
      draw();
      settle();
    }
  }

  function openNow() {
    phase = 'opening';
    applyPlacement();
    play('aberto', { from: 0, to: OPEN_HOLD, onEnd: () => { phase = 'open'; steady = { key: 'aberto', ms: OPEN_HOLD }; settle(); } });
  }

  function closeNow(then) {
    phase = 'closing';
    applyPlacement();
    play('aberto', { from: CLOSE_FROM, onEnd: () => { phase = 'closed'; steady = closedSteady(); if (then) then(); else settle(); } });
  }

  function playPenaltiesIn(reverse = false, onEnd) {
    play('penaltis', { from: 0, to: PENALTY_IN_MS, entrance: true, reverse, onEnd: onEnd || (() => { steady = closedSteady(); settle(); }) });
  }

  // Entrada e saída tocam os projetos do pacote; depois fica o último quadro do placar fechado.
  function show() {
    if (visible) return;
    visible = true;
    phase = 'closed';
    extras = { rc: false, added: false };
    steady = { key: 'placar', ms: Infinity };
    if (snapshot && snapshot.penaltyMode) return playPenaltiesIn();
    play('entrando', {
      onEnd: () => {
        steady = { key: 'placar', ms: Infinity };
        // "Entrar já aberto": abre o placar inteiro uma vez e fecha sozinho.
        if (module.openOnEnter && !wantOpen) {
          phase = 'closing';
          play('aberto', { onEnd: () => { phase = 'closed'; steady = { key: 'placar', ms: Infinity }; settle(); } });
          return;
        }
        settle();
      }
    });
  }

  // done: chamado quando a saída termina (ou na hora, se o placar já estava fora).
  function hide(done) {
    if (!visible) { if (done) done(); return; }
    visible = false;
    goalQueue.length = 0;
    const after = () => { draw(); if (done) done(); };
    const leave = () => snapshot && snapshot.penaltyMode
      ? playPenaltiesIn(true, after)
      : play('fechando', { onEnd: after });
    if (phase === 'open') closeNow(leave);
    else { phase = 'closed'; leave(); }
  }

  // Qualquer lado pedido em "Nome no placar" abre o placar inteiro, como no pacote.
  function setOpen(open) {
    wantOpen = Boolean(open);
    settle();
  }

  function deactivate() {
    if (!active) return;
    active = false;
    visible = false;
    extras = { rc: false, added: false };
    lastPeriod = null;
    lastGameId = null;
    // Gol ou autor pedido antes de sair do modelo não toca quando a cena voltar.
    goalQueue.length = 0;
    varHold = null;
    varPending = null;
    phase = 'closed';
    playing = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (statFrame) cancelAnimationFrame(statFrame);
    statFrame = 0;
    clearTimeout(statTimer);
    statTimer = 0;
    stat = null;
    if (growFrame) cancelAnimationFrame(growFrame);
    growFrame = 0;
    clearTimeout(growTimer);
    growTimer = 0;
    clearTimeout(playTimer);
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (root) root.hidden = true;
  }

  window.PlacarModel3 = {
    mount, render, show, hide, deactivate, play, setOpen,
    playGoal, testGoal, cancelGoals, playScorer, playGoalWithScorer,
    playCard, playSubstitution, subAlign, varCheck, varDecision, varClear,
    // Testes com linhas do tempo curtas: repouso no instante pedido, saída a partir dele e decisão desde o começo.
    setVarHold(ms) { varHoldMs = Number(ms) > 0 ? Number(ms) : 3000; varExitFrom = varHoldMs; varContinueFrom = 0; },
    debug: () => ({ active, visible, phase, wantOpen, playing: playing && playing.key,
      card: playing && playing.card ? { side: playing.card.side, type: playing.card.card.type } : null,
      varFrom: playing && playing.var ? (playing.segments ? playing.segments[0][0] : playing.from) : null,
      sub: playing && playing.sub ? { side: playing.sub.side, inName: playing.sub.sub.inName, outName: playing.sub.sub.outName, count: subItems(playing.sub).length } : null,
      var: (() => {
        const item = playing && playing.var ? playing.var : varHold;
        if (!item) return null;
        return { mode: item.var.mode, phase: playing && playing.var ? 'playing' : 'hold', ...(item.side ? { side: item.side } : {}) };
      })(), goal: playing && playing.goal, segments: playing && playing.segments, goals: goalQueue.length, steady: steady.key, frame: Boolean(frame), suspended, transform: root && root.style.transform,
      stat: (() => { const state = statState(); return state ? { key: stat.data.key, phase: state.phase, fixed: stat.fixed, project: stripProject(stat.data) } : null; })(),
      snapshot: snapshot ? { clock: snapshot.clock, period: snapshot.period } : null }),
    showStat, hideStat, updateStat,
    setStatTimeScale(value) { statScale = Number(value) > 0 ? Number(value) : 1; },
    // Desligado (cena em outro modelo): só guarda o estado; não redesenha o placar do TV por cima do outro modelo.
    suspend(on) { suspended = Boolean(on); if (!active) return; applyPlacement(); if (!suspended) draw(); },
    // Depuração/comparação com o pacote: desenha um projeto num instante fixo.
    drawAt(key, ms, goal, scorer, entrance = null, options = {}) {
      if (!ctx || !snapshot || !timelines[key]) return false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (options.var) {
        drawClosedUnder();
        drawVar(timelines[key], ms, { side: options.var.side || '', var: options.var });
        return true;
      }
      if (options.sub) {
        drawClosedUnder();
        const first = { side: options.sub.side, sub: options.sub, more: options.sub.more || [] };
        drawSubStack(ctx, timelines[key], ms, first);
        return true;
      }
      if (options.card) {
        drawClosedUnder();
        drawScene(ctx, timelines[key], ms, cardBind({ side: options.card.side, card: options.card }));
        return true;
      }
      const stoppageRow = Boolean(options.stoppage && /^gol/.test(key));
      if (stoppageRow) drawStoppageRow();
      drawScene(ctx, timelines[key], ms, makeBind(key, goal, scorer, entrance, stoppageRow, Boolean(options.combined)));
      return true;
    },
    canvas: () => canvas,
    setSupersampling: applySupersampling,
    supersampling: () => supersamplingEnabled,
    // Mesmas fontes (data/fonts) e pesos do placar, para a escalação do Modelo 3.
    fontHooks: {
      font: layer => isClockFont(layer) ? fonts.clock : isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text,
      weight: (layer, family) => isClockFont(layer) ? '' : /Model3|Light/.test(family) ? '' : 'bold '
    }
  };
})();
