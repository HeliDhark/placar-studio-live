'use strict';

// Gerador de ícones PNG (144x144) no tema atual do SporTV (sem dependências nativas).
// Usado tanto nos ícones prontos da Fifine Ampligame D6 quanto nas teclas dinâmicas do plugin Elgato Stream Deck.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SPORTV_PALETTE = {
  navy: '#0a0430',
  surface: '#130b4a',
  surface2: '#1e1270',
  indigo: '#3110bd',
  purple: '#5a17d6',
  purpleMid: '#5a10be',
  cyan: '#4fe3ec',
  red: '#e6233f',
  green: '#16a34a',
  amber: '#d97706',
  white: '#ffffff',
  muted: '#cfc9ff'
};

// Fonte bitmap 5x7 para texto nítido em 144x144 (maiúsculas, números e símbolos).
const FONT_5X7 = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10001', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100']
};

function cleanAscii(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 +:\-./!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseHex(hex, fallback = '#0a0430') {
  const raw = String(hex || fallback).trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return parseHex(fallback, '#0a0430');
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = crcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tag, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function createCanvas(width, height, bgHex = SPORTV_PALETTE.navy) {
  const buf = Buffer.alloc(width * height * 4);
  const [br, bg, bb] = parseHex(bgHex);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = br;
    buf[i * 4 + 1] = bg;
    buf[i * 4 + 2] = bb;
    buf[i * 4 + 3] = 255;
  }
  const setPixel = (x, y, rgb, alpha = 1) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
    const idx = (iy * width + ix) * 4;
    if (alpha >= 1) {
      buf[idx] = rgb[0];
      buf[idx + 1] = rgb[1];
      buf[idx + 2] = rgb[2];
      buf[idx + 3] = 255;
    } else if (alpha > 0) {
      const inv = 1 - alpha;
      buf[idx] = Math.round(rgb[0] * alpha + buf[idx] * inv);
      buf[idx + 1] = Math.round(rgb[1] * alpha + buf[idx + 1] * inv);
      buf[idx + 2] = Math.round(rgb[2] * alpha + buf[idx + 2] * inv);
      buf[idx + 3] = 255;
    }
  };
  const rect = (x, y, w, h, hex, alpha = 1) => {
    const rgb = parseHex(hex);
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(width, Math.ceil(x + w));
    const y1 = Math.min(height, Math.ceil(y + h));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) setPixel(px, py, rgb, alpha);
    }
  };
  // Paralelogramo inclinado (assinatura visual do tema SporTV).
  const slash = (x, y, w, h, skew, hex, alpha = 1) => {
    const rgb = parseHex(hex);
    const y0 = Math.max(0, Math.floor(y));
    const y1 = Math.min(height, Math.ceil(y + h));
    for (let py = y0; py < y1; py += 1) {
      const t = h > 0 ? (py - y) / h : 0;
      const sx = x + skew * (1 - t);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(width, Math.ceil(sx + w));
      for (let px = x0; px < x1; px += 1) setPixel(px, py, rgb, alpha);
    }
  };
  const circle = (cx, cy, r, hex, thickness = 0, alpha = 1) => {
    const rgb = parseHex(hex);
    const r2 = r * r;
    const inner = thickness > 0 ? Math.max(0, r - thickness) : 0;
    const i2 = inner * inner;
    for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py += 1) {
      for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px += 1) {
        const d2 = (px - cx) * (px - cx) + (py - cy) * (py - cy);
        if (d2 <= r2 && (thickness <= 0 || d2 >= i2)) setPixel(px, py, rgb, alpha);
      }
    }
  };
  const triangle = (x0, y0, x1, y1, x2, y2, hex, alpha = 1) => {
    const rgb = parseHex(hex);
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    const edge = (ax, ay, bx, by, px, py) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);
    for (let py = minY; py <= maxY; py += 1) {
      for (let px = minX; px <= maxX; px += 1) {
        const w0 = edge(x1, y1, x2, y2, px, py);
        const w1 = edge(x2, y2, x0, y0, px, py);
        const w2 = edge(x0, y0, x1, y1, px, py);
        if ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0)) setPixel(px, py, rgb, alpha);
      }
    }
  };
  const text = (str, cx, y, scale, hex, align = 'center') => {
    const clean = cleanAscii(str);
    if (!clean) return;
    const rgb = parseHex(hex);
    const charW = 5 * scale;
    const gap = scale;
    const totalW = clean.length * charW + Math.max(0, clean.length - 1) * gap;
    let startX = align === 'left' ? cx : align === 'right' ? cx - totalW : Math.round(cx - totalW / 2);
    for (let i = 0; i < clean.length; i += 1) {
      const glyph = FONT_5X7[clean[i]] || FONT_5X7[' '];
      for (let row = 0; row < 7; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          if (glyph[row][col] === '1') {
            for (let sy = 0; sy < scale; sy += 1) {
              for (let sx = 0; sx < scale; sx += 1) setPixel(startX + col * scale + sx, y + row * scale + sy, rgb, 1);
            }
          }
        }
      }
      startX += charW + gap;
    }
  };
  return { buf, rect, slash, circle, triangle, text, toPng: () => encodePng(width, height, buf) };
}

function drawGlyph(canvas, glyph, cx, cy, color) {
  switch (glyph) {
    case 'goal':
      canvas.circle(cx, cy, 18, color, 4);
      canvas.circle(cx, cy, 6, color, 0);
      canvas.rect(cx - 24, cy - 2, 10, 4, color);
      canvas.rect(cx + 14, cy - 2, 10, 4, color);
      break;
    case 'clock':
      canvas.circle(cx, cy, 19, color, 4);
      canvas.rect(cx - 2, cy - 12, 4, 13, color);
      canvas.rect(cx - 2, cy - 2, 12, 4, color);
      canvas.rect(cx - 6, cy - 25, 12, 4, color);
      break;
    case 'board':
      canvas.rect(cx - 26, cy - 13, 52, 26, color, 0.22);
      canvas.rect(cx - 26, cy - 13, 52, 4, color);
      canvas.rect(cx - 26, cy + 9, 52, 4, color);
      canvas.rect(cx - 26, cy - 13, 4, 26, color);
      canvas.rect(cx + 22, cy - 13, 4, 26, color);
      canvas.rect(cx - 2, cy - 9, 4, 18, color);
      break;
    case 'play':
      canvas.triangle(cx - 14, cy - 18, cx - 14, cy + 18, cx + 20, cy, color);
      break;
    case 'vinheta':
      canvas.slash(cx - 22, cy - 16, 12, 32, 8, SPORTV_PALETTE.cyan);
      canvas.slash(cx - 6, cy - 16, 12, 32, 8, SPORTV_PALETTE.purple);
      canvas.slash(cx + 10, cy - 16, 12, 32, 8, color);
      break;
    case 'replay':
      canvas.circle(cx, cy, 18, color, 4);
      canvas.rect(cx - 22, cy - 4, 14, 14, SPORTV_PALETTE.surface);
      canvas.triangle(cx - 22, cy - 4, cx - 8, cy - 14, cx - 8, cy + 4, color);
      break;
    case 'audio':
      canvas.rect(cx - 20, cy - 8, 10, 16, color);
      canvas.triangle(cx - 10, cy - 8, cx + 6, cy - 19, cx + 6, cy + 19, color);
      canvas.rect(cx + 12, cy - 10, 4, 20, color);
      canvas.rect(cx + 19, cy - 15, 4, 30, color);
      break;
    case 'art':
      canvas.rect(cx - 22, cy - 16, 44, 7, color);
      canvas.rect(cx - 22, cy - 4, 44, 6, color, 0.8);
      canvas.rect(cx - 22, cy + 7, 30, 6, color, 0.6);
      break;
    case 'scene':
      canvas.rect(cx - 24, cy - 16, 48, 32, color, 0.2);
      canvas.rect(cx - 24, cy - 16, 48, 4, color);
      canvas.rect(cx - 24, cy + 12, 48, 4, color);
      canvas.rect(cx - 24, cy - 16, 4, 32, color);
      canvas.rect(cx + 20, cy - 16, 4, 32, color);
      break;
    case 'clear':
      for (let i = -14; i <= 14; i += 1) {
        canvas.rect(cx + i - 2, cy + i - 2, 5, 5, color);
        canvas.rect(cx + i - 2, cy - i - 2, 5, 5, color);
      }
      break;
    default:
      canvas.slash(cx - 12, cy - 14, 24, 28, 8, color);
  }
}

function renderKeyPng({
  width = 144,
  height = 144,
  bg = SPORTV_PALETTE.navy,
  accent = SPORTV_PALETTE.cyan,
  badge = '',
  value = '',
  label = '',
  glyph = '',
  active = false
} = {}) {
  const c = createCanvas(width, height, active ? accent : bg);
  // Faixas diagonais de assinatura do tema SporTV.
  if (!active) {
    c.slash(0, 0, Math.round(width * 0.45), height, 22, SPORTV_PALETTE.surface, 0.9);
    c.slash(Math.round(width * 0.72), 0, Math.round(width * 0.36), height, 22, SPORTV_PALETTE.surface2, 0.55);
  } else {
    c.slash(Math.round(width * 0.58), 0, Math.round(width * 0.5), height, 22, SPORTV_PALETTE.navy, 0.25);
  }
  // Barra superior no estilo SporTV (ciano + roxo + destaque).
  c.rect(0, 0, width, 10, accent);
  c.slash(Math.round(width * 0.62), 0, Math.round(width * 0.22), 10, 6, SPORTV_PALETTE.purpleMid);
  c.slash(Math.round(width * 0.84), 0, Math.round(width * 0.22), 10, 6, SPORTV_PALETTE.indigo);
  // Borda interna limpa.
  const border = active ? SPORTV_PALETTE.white : accent;
  c.rect(0, height - 4, width, 4, border);
  c.rect(0, 0, 3, height, border, 0.75);
  c.rect(width - 3, 0, 3, height, border, 0.75);

  // Selo superior (ex.: NO AR, JOGO, OBS, MESA).
  if (badge) {
    const cleanBadge = cleanAscii(badge).slice(0, 9);
    const badgeW = Math.min(width - 20, cleanBadge.length * 12 + 16);
    const badgeBg = active ? SPORTV_PALETTE.navy : accent;
    const [r, g, b] = parseHex(badgeBg);
    const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const badgeInk = luma > 0.58 ? SPORTV_PALETTE.navy : SPORTV_PALETTE.white;
    c.slash(12, 18, badgeW, 20, 6, badgeBg, active ? 0.92 : 0.96);
    c.text(cleanBadge, 12 + Math.round(badgeW / 2), 21, 2, badgeInk);
  }

  // Valor grande (placar/relógio/número) ou ícone vetorial.
  if (value) {
    const cleanVal = cleanAscii(value).slice(0, 7);
    const scale = cleanVal.length <= 4 ? 4 : cleanVal.length <= 5 ? 3 : 2;
    const y = scale === 4 ? 54 : scale === 3 ? 58 : 62;
    c.text(cleanVal, Math.round(width / 2), y, scale, SPORTV_PALETTE.white);
  } else if (glyph) {
    drawGlyph(c, glyph, Math.round(width / 2), 68, active ? SPORTV_PALETTE.white : accent);
  }

  // Rótulo inferior (1 ou 2 linhas curtas).
  if (label) {
    const words = cleanAscii(label).split(' ').filter(Boolean);
    const lines = [];
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (next.length <= 10) current = next;
      else {
        if (current) lines.push(current);
        current = word.slice(0, 10);
      }
      if (lines.length === 2) break;
    }
    if (current && lines.length < 2) lines.push(current);
    const startY = lines.length === 2 ? 104 : 112;
    lines.forEach((line, idx) => c.text(line, Math.round(width / 2), startY + idx * 16, 2, SPORTV_PALETTE.white));
  }

  return c.toPng();
}

function specForCommand(command, liveState = null) {
  const id = String(command && command.id || '');
  const label = String(command && command.label || id);
  const game = liveState && liveState.game ? liveState.game : null;
  const onAir = Array.isArray(liveState && liveState.onAir) ? liveState.onAir : [];

  if (id === 'gol-casa') {
    return {
      accent: (game && game.homeColor) || SPORTV_PALETTE.red,
      badge: 'GOL +1',
      value: game ? `${game.homeAbbr} ${game.scoreHome}` : 'CASA',
      label: game ? game.homeName : 'GOL CASA',
      glyph: 'goal',
      active: false
    };
  }
  if (id === 'gol-fora') {
    return {
      accent: (game && game.awayColor) || SPORTV_PALETTE.green,
      badge: 'GOL +1',
      value: game ? `${game.awayAbbr} ${game.scoreAway}` : 'FORA',
      label: game ? game.awayName : 'GOL FORA',
      glyph: 'goal',
      active: false
    };
  }
  if (id === 'tirar-gol-casa' || id === 'tirar-gol-fora') {
    return { accent: SPORTV_PALETTE.amber, badge: 'AJUSTE', value: '-1', label: id.endsWith('casa') ? 'TIRAR CASA' : 'TIRAR FORA' };
  }
  if (id === 'relogio') {
    const running = Boolean(game && game.running);
    return {
      accent: running ? SPORTV_PALETTE.green : SPORTV_PALETTE.cyan,
      badge: running ? 'RODANDO' : 'RELOGIO',
      value: game ? game.clock : '',
      glyph: 'clock',
      label: running ? 'PAUSAR' : 'RELOGIO',
      active: running
    };
  }
  if (id === 'placar') {
    const visible = liveState ? liveState.scoreboardVisible !== false : true;
    return {
      accent: visible ? SPORTV_PALETTE.cyan : SPORTV_PALETTE.purple,
      badge: visible ? 'NO AR' : 'OCULTO',
      glyph: 'board',
      label: 'PLACAR',
      active: false
    };
  }
  if (id === 'nomes') return { accent: SPORTV_PALETTE.cyan, badge: 'PLACAR', glyph: 'board', label: 'NOMES' };
  if (id.startsWith('trilha-')) {
    return {
      accent: id === 'trilha-parar' ? SPORTV_PALETTE.red : SPORTV_PALETTE.purple,
      badge: 'SOM',
      glyph: id === 'trilha-parar' ? 'clear' : 'audio',
      label: id === 'trilha-casa' ? 'TRILHA CAS' : id === 'trilha-fora' ? 'TRILHA FOR' : 'PARAR SOM'
    };
  }
  if (id.startsWith('vinheta-')) {
    const short = id === 'vinheta-melhores' ? 'MELHORES' : id === 'vinheta-intervalo' ? 'INTERVALO' : id === 'vinheta-premiere' ? 'PREMIERE' : 'INSTITUC.';
    return { accent: SPORTV_PALETTE.purple, badge: 'VINHETA', glyph: 'vinheta', label: short };
  }
  if (id.startsWith('escalacao-')) {
    const short = { 'escalacao-casa': 'CASA', 'escalacao-fora': 'VISITANTE', 'escalacao-dois': 'DOIS TIMES', 'escalacao-retirar': 'RETIRAR' }[id];
    return { accent: id === 'escalacao-retirar' ? SPORTV_PALETTE.red : SPORTV_PALETTE.cyan, badge: 'ESCALACAO', glyph: id === 'escalacao-retirar' ? 'clear' : 'board', label: short };
  }
  if (id === 'limpar-artes') return { accent: SPORTV_PALETTE.red, badge: 'ARTES', glyph: 'clear', label: 'LIMPAR' };
  if (id.startsWith('arte-')) {
    const active = Boolean(command && command.key && onAir.includes(command.key));
    return {
      accent: active ? SPORTV_PALETTE.red : SPORTV_PALETTE.cyan,
      badge: active ? 'NO AR' : 'ARTE',
      glyph: 'art',
      label: label.replace(/^Arte\s+/i, ''),
      active
    };
  }
  if (id === 'ar') return { accent: SPORTV_PALETTE.red, badge: 'MESA', glyph: 'play', label: 'LEVAR AR', active: true };
  if (['corte', 'fade', 'faixa-ciano', 'faixa-roxa'].includes(id)) {
    const color = id === 'faixa-roxa' ? SPORTV_PALETTE.purple : SPORTV_PALETTE.cyan;
    return { accent: color, badge: 'TRANSICAO', glyph: 'vinheta', label: label.replace(/^Mesa\s+/i, '') };
  }
  if (id === 'replay') return { accent: SPORTV_PALETTE.amber, badge: 'REPLAY', glyph: 'replay', label: 'SALVAR' };
  if (id.startsWith('cena-')) {
    const num = id.slice(5);
    return { accent: SPORTV_PALETTE.cyan, badge: 'OBS', value: `0${num}`.slice(-2), label: `CENA ${num}` };
  }
  if (id.startsWith('mudo-')) {
    const num = id.slice(5);
    return { accent: SPORTV_PALETTE.purple, badge: 'AUDIO', glyph: 'audio', label: `MUDO ${num}` };
  }
  return { accent: SPORTV_PALETTE.cyan, badge: 'PLACAR', glyph: 'board', label };
}

function renderIconForCommand(command, liveState = null) {
  return renderKeyPng(specForCommand(command, liveState));
}

const AMPLIGAME_SIX = [
  ['01-Gol-Casa.png', 'gol-casa'],
  ['02-Gol-Visitante.png', 'gol-fora'],
  ['03-Relogio.png', 'relogio'],
  ['04-Placar.png', 'placar'],
  ['05-Vinheta-Melhores.png', 'vinheta-melhores'],
  ['06-Salvar-Replay.png', 'replay']
];

function writeAmpligameIcons(folder, commands) {
  const out = path.join(folder, 'Icones-SporTV');
  const six = path.join(out, 'Ampligame-D6-6-Teclas');
  fs.mkdirSync(six, { recursive: true });
  let count = 0;
  for (const command of commands) {
    const place = path.join(out, command.group);
    fs.mkdirSync(place, { recursive: true });
    fs.writeFileSync(path.join(place, `${command.label}.png`), renderIconForCommand(command));
    count += 1;
  }
  for (const [fileName, id] of AMPLIGAME_SIX) {
    const command = commands.find(item => item.id === id);
    if (command) fs.writeFileSync(path.join(six, fileName), renderIconForCommand(command));
  }
  return { folder: out, count, quickFolder: six };
}

module.exports = {
  SPORTV_PALETTE,
  renderKeyPng,
  specForCommand,
  renderIconForCommand,
  writeAmpligameIcons,
  encodePng,
  cleanAscii
};
