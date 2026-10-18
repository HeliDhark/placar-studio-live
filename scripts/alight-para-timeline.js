'use strict';

// Converte projetos do Alight Motion (XML exportado) em linhas do tempo para o modelo 3 do overlay.
// Uso: node scripts/alight-para-timeline.js "<pasta do pacote>"  →  grava public/js/model3-timelines.js
const fs = require('fs');
const path = require('path');

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(value) {
  return String(value).replace(/&(#\d+|amp|lt|gt|quot|apos);/g, (_, code) => code[0] === '#' ? String.fromCharCode(Number(code.slice(1))) : entities[code]);
}

function parseTree(xml) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const pattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let match;
  while ((match = pattern.exec(xml))) {
    const [, closing, tag, rawAttrs, selfClosing, text] = match;
    const parent = stack[stack.length - 1];
    if (text !== undefined) { parent.text += decode(text); continue; }
    if (!tag) continue;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const attr of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[attr[1]] = decode(attr[2] ?? attr[3]);
    const node = { tag, attrs, children: [], text: '' };
    parent.children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

const child = (node, tag) => node && node.children.find(item => item.tag === tag);
const numbers = value => String(value).split(',').map(Number);
const parseValue = value => /^#/.test(value) ? value : numbers(value);
function parseEase(value) {
  const match = /^cubicBezier\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/.exec(value || '');
  return match ? match.slice(1, 5).map(Number) : null;
}

function track(node, start, end) {
  if (!node) return undefined;
  if (node.attrs.value !== undefined) return [{ t: start, v: parseValue(node.attrs.value), e: null }];
  const keys = node.children.filter(item => item.tag === 'kf').map(kf => ({
    t: start + Number(kf.attrs.t) * (end - start),
    v: parseValue(kf.attrs.v),
    e: parseEase(kf.attrs.e)
  }));
  return keys.length ? keys.sort((a, b) => a.t - b.t) : undefined;
}

function parseLayer(node) {
  const start = Number(node.attrs.startTime) || 0;
  const end = Number(node.attrs.endTime) || 0;
  const transform = child(node, 'transform');
  const tracks = {};
  for (const name of ['location', 'scale', 'rotation', 'opacity']) {
    const value = track(child(transform, name) || child(node, name), start, end);
    if (value) tracks[name] = value;
  }
  const fillColor = track(child(node, 'fillColor'), start, end);
  if (fillColor) tracks.fillColor = fillColor;
  const pivot = child(transform, 'pivot');
  const sizeNode = node.children.find(item => item.tag === 'property' && item.attrs.name === 'size');
  const gradient = child(node, 'gradient');
  const fillType = node.attrs.fillType;
  let fill;
  if (node.attrs.fillImage) fill = { type: 'image' };
  else if (fillType === 'gradient' && gradient) {
    fill = { type: 'gradient', from: gradient.attrs.startColor, to: gradient.attrs.endColor, start: numbers(gradient.attrs.start || '0,0'), end: numbers(gradient.attrs.end || '1,0') };
  } else if (fillType === 'none') fill = { type: 'none' };
  else fill = { type: 'color', color: (child(node, 'fillColor') || { attrs: {} }).attrs.value || '#ffffffff' };
  const lift = node.children.find(item => item.tag === 'effect' && item.attrs.id === 'com.alightcreative.effects.lift');
  const liftFill = lift && lift.children.find(item => item.tag === 'property' && item.attrs.name === 'fill');
  const kind = node.tag === 'embedScene' ? 'group' : node.tag;
  const layer = {
    id: node.attrs.id || '', label: node.attrs.label || '', kind, start, end,
    clip: node.attrs.clippingMask === 'true',
    matte: Boolean(liftFill && Number(liftFill.attrs.value) === 0),
    // Pivô fixo (value) ou gravado como quadro-chave (usa o primeiro).
    pivot: pivot ? numbers(pivot.attrs.value !== undefined ? pivot.attrs.value : ((pivot.children.find(item => item.tag === 'kf') || { attrs: {} }).attrs.v || '0,0')) : [0, 0],
    size: sizeNode ? numbers(sizeNode.attrs.value) : [100, 100],
    fill, tracks
  };
  // Forma (retângulo, círculo ou triângulo pelos pontos p1..p3) e contorno ("path-stroke": cor e espessura).
  if (kind === 'shape') {
    layer.shape = node.attrs.s === '.circle' ? 'circle' : node.attrs.s === '.triangle' ? 'polygon' : 'rect';
    if (layer.shape === 'polygon') {
      layer.points = ['p1', 'p2', 'p3'].map(name => node.children.find(item => item.tag === 'property' && item.attrs.name === name))
        .filter(Boolean).map(item => numbers(item.attrs.value));
    }
    const stroke = child(node, 'path-stroke');
    if (stroke && stroke.attrs.enabled !== 'false') {
      layer.stroke = {
        color: (child(stroke, 'color') || { attrs: {} }).attrs.value || '#ffffffff',
        size: Number((child(stroke, 'size') || { attrs: {} }).attrs.value) || 1
      };
    }
  }
  // Camada presa a outra (ex.: número de cartões no cartão): herda o transform do pai.
  if (node.attrs.parent) layer.parent = node.attrs.parent;
  // Modo "exclude" do Alight recorta o que está embaixo (ex.: a caixa do acréscimo some atrás do relógio).
  if (node.attrs.blending === 'exclude') layer.cut = true;
  // Máscara: a camada recorta as de baixo (no mesmo grupo) e não aparece.
  if (node.attrs.blending === 'mask') layer.mask = true;
  if (kind === 'text') {
    let content = (child(node, 'content') || { text: '' }).text;
    if (content === '10 LUIS FELIPE') content = '00 NOME';
    layer.text = {
      content,
      font: String(node.attrs.font || '').replace(/^imported\?name=/, ''),
      size: Number(node.attrs.size) || 0,
      wrap: Number(node.attrs.wrapWidth) || 0,
      align: node.attrs.align || 'center'
    };
  }
  if (kind === 'group') {
    // inTime: o grupo começa a própria cena a partir desse instante (ms), não do zero.
    layer.offset = Number(node.attrs.inTime) || 0;
    const inner = child(node, 'scene');
    if (inner) layer.scene = sceneFromNode(inner);
  }
  return layer;
}

function sceneFromNode(node) {
  return {
    width: Number(node.attrs.width) || 1920,
    height: Number(node.attrs.height) || 1080,
    duration: Number(node.attrs.totalTime) || 0,
    layers: node.children.filter(item => ['shape', 'text', 'embedScene'].includes(item.tag)).map(parseLayer)
  };
}

function parseScene(xmlText) {
  const scene = child(parseTree(xmlText), 'scene');
  if (!scene) throw new Error('Arquivo sem <scene>.');
  return sceneFromNode(scene);
}

const projects = {
  placar: 'Placar (PNG) - Pacote Gráfico Globo 2025.xml',
  entrando: 'GC do Placar (Entrando).xml',
  fechando: 'Gc do Placar (Fechando).xml',
  aberto: 'Placar (Aberto) - Pacote Gráfico Globo 2025.xml',
  golCasa: 'GC de Gol (CAS) - Pacote Gráfico da Globo 2025.xml',
  golFora: 'GC de Gol (FOR) - Pacote Gráfico da Globo 2025.xml',
  rcEntrando: 'Placar (RC estrando) - Pacote Gráfico Globo 2025.xml',
  rcSaindo: 'Placar (RC saindo) - Pacote Gráfico Globo 2025.xml',
  acrescimoEntrando: 'Acréscimo (Entrando) - Pacote Gráfico Globo 2025.xml',
  acrescimoSaindo: 'Acréscimo (Saindo) - Pacote Gráfico Globo 2025.xml',
  acrescimoRcEntrando: 'Acréscimo (RC entrando) - Pacote Gráfico Globo 2025.xml',
  acrescimoRcSaindo: 'Acréscimo (Saindo + RC Saindo) - Pacote Gráfico Globo 2025.xml',
  acrescimo: 'Acréscimo (PNG) - Pacote Gráfico Globo 2025.xml',
  penaltis: 'Pênaltis (PNG) - Pacote Gráfico Globo 2025.xml',
  golJogadorCasa: 'GC de Gol (JC + CAS) - Pacote Gráfico Globo 2025.xml',
  golJogadorFora: 'GC de Gol (JG + FOR) - Pacote Gráfico Globo 2025.xml',
  escalacao: 'Escalação - Pacote Gráfico Globo 2025.xml',
  informacoes: 'Informações - Pacote Gráfico Globo 2025.xml',
  informacoesPct: 'Informações (Porcentagem) - Pacote Gráfico Globo 2025.xml',
  cartaoAmarelo: 'Cartão Amarelo - Pacote Gráfico Globo 2025.xml',
  cartaoVermelho: 'Cartão Vermelho - Pacote Gráfico Globo 2025.xml',
  substituicao: 'Substituição - Pacote Gráfico Globo 2025.xml',
  apresentacao: 'Apresentação dos times - Pacote Gráfico Globo 2025.xml',
  soma: 'Soma dos Placares - Pacote Gráfico Globo 2025.xml',
  miniTabela: 'Mini tabela de classificação (de 1 a 10) - Pacote Gráfico Globo 2025.xml',
  tabela: 'Tabela (Campeonato + PNG) - Pacote Gráfico Globo 2025.xml',
  mataMata: 'Tabela do mata mata (Quartas + PNG) - Pacote Gráfico Globo 2025.xml'
};

function main(packageDir) {
  const folder = path.join(packageDir, 'Pacote gráfico');
  const timelines = {};
  for (const [key, file] of Object.entries(projects)) timelines[key] = parseScene(fs.readFileSync(path.join(folder, file), 'utf8'));
  const target = path.join(__dirname, '..', 'public', 'js', 'model3-timelines.js');
  const header = '// Gerado por scripts/alight-para-timeline.js a partir do pacote de referência. Não editar à mão.\n';
  fs.writeFileSync(target, `${header}window.PlacarModel3Timelines = ${JSON.stringify(timelines)};\n`);
  console.log(`${Object.keys(timelines).length} projetos → ${path.relative(process.cwd(), target)}`);
}

if (require.main === module) {
  if (!process.argv[2]) {
    console.error('Uso: node scripts/alight-para-timeline.js "<pasta do pacote>"');
    process.exit(1);
  }
  main(process.argv[2]);
}

module.exports = { parseScene, projects };
