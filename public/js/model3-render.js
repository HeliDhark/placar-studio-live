(function () {
  'use strict';

  // Desenha uma cena convertida do Alight Motion num canvas, em qualquer milissegundo.
  // Modelo de camada: posição = centro; escala/rotação em torno do pivô; retângulo com meia-largura = size;
  // camada com recorte usa a última camada sem recorte como máscara; camadas "lift" só servem de máscara.

  const TEXT_DENSITY = 3;
  // Abaixo de 85% do corpo, o texto troca pela forma curta oferecida pela ligação.
  const SHORT_TEXT_RATIO = 0.85;
  const EMPTY_CLIP = 'empty';

  function cubicBezier(x1, y1, x2, y2) {
    const curve = (a, b, t) => 3 * a * (1 - t) * (1 - t) * t + 3 * b * (1 - t) * t * t + t * t * t;
    return progress => {
      if (progress <= 0) return 0;
      if (progress >= 1) return 1;
      let low = 0;
      let high = 1;
      let t = progress;
      for (let index = 0; index < 30; index++) {
        const x = curve(x1, x2, t);
        if (Math.abs(x - progress) < 1e-5) break;
        if (x < progress) low = t; else high = t;
        t = (low + high) / 2;
      }
      return curve(y1, y2, t);
    };
  }

  const easeCache = new Map();
  function easing(points) {
    if (!points) return progress => progress;
    const key = points.join(',');
    if (!easeCache.has(key)) easeCache.set(key, cubicBezier(...points));
    return easeCache.get(key);
  }

  // A curva de cada trecho é a do passo onde ele termina (calibrado contra o vídeo do gol do pacote).
  function valueAt(track, ms) {
    if (!track || !track.length) return undefined;
    if (ms <= track[0].t) return track[0].v;
    for (let index = 1; index < track.length; index++) {
      const next = track[index];
      if (ms > next.t) continue;
      const previous = track[index - 1];
      if (typeof previous.v === 'string') return ms >= next.t ? next.v : previous.v;
      const span = next.t - previous.t;
      const progress = span > 0 ? easing(next.e)((ms - previous.t) / span) : 1;
      return next.v.map((value, axis) => previous.v[axis] + (value - previous.v[axis]) * progress);
    }
    return track[track.length - 1].v;
  }

  function argbToCss(value, fallback = '#ffffff') {
    const match = /^#([0-9a-f]{2})([0-9a-f]{6})$/i.exec(value || '');
    if (!match) return value || fallback;
    const rgb = match[2];
    return `rgba(${parseInt(rgb.slice(0, 2), 16)},${parseInt(rgb.slice(2, 4), 16)},${parseInt(rgb.slice(4, 6), 16)},${(parseInt(match[1], 16) / 255).toFixed(3)})`;
  }

  function fitFontSize(ctx, text, family, size, maxWidth, weight = '') {
    ctx.font = `${weight}${size}px ${family}`;
    let width = ctx.measureText(text).width;
    if (!maxWidth || width <= maxWidth) return size;
    let fitted = Math.max(1, Math.floor(size * maxWidth / width * 10) / 10);
    ctx.font = `${weight}${fitted}px ${family}`;
    width = ctx.measureText(text).width;
    while (width > maxWidth && fitted > 1) {
      fitted = Math.max(1, Math.round((fitted - 0.2) * 10) / 10);
      ctx.font = `${weight}${fitted}px ${family}`;
      width = ctx.measureText(text).width;
    }
    return fitted;
  }

  function applyTransform(ctx, layer, ms, scene) {
    // Camada com pai: primeiro o transform do pai (posição, giro e escala), depois o próprio.
    const parent = layer.parent && scene.layers.find(item => item.id === layer.parent);
    if (parent && parent !== layer) applyTransform(ctx, parent, ms, scene);
    const isGroup = layer.kind === 'group';
    const location = valueAt(layer.tracks.location, ms) || (isGroup ? [scene.width / 2, scene.height / 2] : [0, 0]);
    const scale = valueAt(layer.tracks.scale, ms) || [1, 1];
    const rotation = (valueAt(layer.tracks.rotation, ms) || [0])[0];
    const pivot = layer.pivot || [0, 0];
    ctx.translate(location[0], location[1]);
    ctx.translate(pivot[0], pivot[1]);
    if (rotation) ctx.rotate(rotation * Math.PI / 180);
    ctx.scale(scale[0], scale[1] === undefined ? scale[0] : scale[1]);
    ctx.translate(-pivot[0], -pivot[1]);
  }

  // Contorno do Alight: espessura medida na transmissão (≈2 px de tela para o traço 1,5 do pacote).
  const STROKE_PX = 4 / 3;

  function shapePath(ctx, layer, bind = {}, ms = 0) {
    const [w, h] = layer.size || [100, 100];
    ctx.beginPath();
    if (layer.shape === 'circle') return ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
    // Triângulo do pacote: polígono pelos pontos gravados (coordenadas locais da forma).
    if (layer.shape === 'polygon' && Array.isArray(layer.points)) {
      layer.points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      return ctx.closePath();
    }
    // A ligação pode pedir outra extensão horizontal (x local da esquerda e da direita).
    const [left, right] = (bind.extent && bind.extent(layer, ctx, ms)) || [-w, w];
    const [top, bottom] = (bind.extentY && bind.extentY(layer, ctx, ms)) || [-h, h];
    ctx.rect(left, top, right - left, bottom - top);
  }

  function strokeShape(ctx, layer) {
    if (!layer.stroke) return;
    ctx.strokeStyle = argbToCss(layer.stroke.color);
    ctx.lineWidth = layer.stroke.size * STROKE_PX / (Math.abs(ctx.getTransform().a) || 1);
    ctx.stroke();
  }

  function paintShape(ctx, layer, ms, bind, tint) {
    const [w, h] = layer.size || [100, 100];
    const fill = layer.fill || { type: 'color' };
    if (fill.type === 'image') {
      const image = bind.image ? bind.image(layer, ctx) : null;
      if (!image || !image.width || !image.height) return;
      // A ligação pode encolher a imagem (scale), apoiá-la embaixo da caixa (anchor: 'bottom') e recortá-la na caixa
      // (clip): fotos quadradas com fundo (SofaScore) no lugar dos recortes sem fundo do pacote.
      const fit = (bind.imageFit && bind.imageFit(layer, image)) || {};
      const ratio = Math.min(2 * w / image.width, 2 * h / image.height) * (fit.scale || 1);
      const iw = image.width * ratio;
      const ih = image.height * ratio;
      const top = fit.anchor === 'bottom' ? h - ih : -ih / 2;
      if (fit.clip) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(-w, -h, 2 * w, 2 * h);
        ctx.clip();
      }
      ctx.drawImage(image, -iw / 2, top, iw, ih);
      if (fit.clip) ctx.restore();
      return;
    }
    if (fill.type === 'none') {
      if (layer.stroke) { shapePath(ctx, layer, bind, ms); strokeShape(ctx, layer); }
      return;
    }
    shapePath(ctx, layer, bind, ms);
    if (fill.type === 'gradient') {
      const [from, to] = bind.gradient ? bind.gradient(layer, fill.from, fill.to, ctx) : [fill.from, fill.to];
      const gradient = ctx.createLinearGradient(-w + fill.start[0] * 2 * w, -h + fill.start[1] * 2 * h, -w + fill.end[0] * 2 * w, -h + fill.end[1] * 2 * h);
      gradient.addColorStop(0, argbToCss(from));
      gradient.addColorStop(1, argbToCss(to));
      ctx.fillStyle = gradient;
    } else {
      const original = valueAt(layer.tracks.fillColor, ms) || fill.color;
      ctx.fillStyle = argbToCss(tint || (bind.fill ? bind.fill(layer, original, ctx) : original));
    }
    if (tint && fill.type === 'gradient') ctx.fillStyle = argbToCss(tint);
    ctx.fill();
    // Pintura marcada "seal" (faixinha em pedaços): alarga meio pixel de tela só para os lados, fechando a emenda
    // entre retângulos vizinhos sem engrossar para baixo (senão a borda escapa por baixo da faixa do gol).
    if (ctx.fillStyle && ctx.fillStyle.seal && !['circle', 'polygon'].includes(layer.shape)) {
      const [w, h] = layer.size || [100, 100];
      const [left, right] = (bind.extent && bind.extent(layer, ctx, ms)) || [-w, w];
      const [top, bottom] = (bind.extentY && bind.extentY(layer, ctx, ms)) || [-h, h];
      const half = 0.5 / (Math.abs(ctx.getTransform().a) || 1);
      ctx.beginPath();
      ctx.rect(left - half, top, right - left + 2 * half, bottom - top);
      ctx.fill();
    }
    strokeShape(ctx, layer);
  }

  function paintText(ctx, layer, ms, bind, tint) {
    const text = layer.text;
    let content = bind.text ? bind.text(layer, text.content, ctx) : text.content;
    if (!content) return;
    const family = bind.font ? bind.font(layer) : '"Segoe UI", Arial, sans-serif';
    const maxWidth = bind.fitWidth ? bind.fitWidth(layer, content, ctx) : 0;
    // O Alight (Android) grava o corpo em dp; o pacote foi exportado com densidade 3.
    // A fonte do usuário já vem com o peso certo; só a reserva usa negrito (medida e desenho com o mesmo peso).
    const weight = bind.weight ? bind.weight(layer, family) : /Model3|Light/.test(family) ? '' : 'bold ';
    // A ligação pode pedir uma altura de maiúscula (px locais): o corpo é ajustado para chegar nela.
    let base = text.size * TEXT_DENSITY;
    const targetCap = bind.capHeight ? bind.capHeight(layer, ctx) : 0;
    if (targetCap) {
      ctx.font = `${weight}${base}px ${family}`;
      const measured = ctx.measureText('H').actualBoundingBoxAscent || base * 0.7;
      base = base * targetCap / measured;
    }
    let size = fitFontSize(ctx, content, family, base, maxWidth, weight);
    // Nome que só caberia encolhendo demais: a ligação pode oferecer uma forma curta (ex.: o sobrenome).
    if (bind.shortText && maxWidth && size < base * SHORT_TEXT_RATIO) {
      const short = bind.shortText(layer, content);
      if (short && short !== content) {
        content = short;
        size = fitFontSize(ctx, content, family, base, maxWidth, weight);
      }
    }
    ctx.font = `${weight}${size}px ${family}`;
    ctx.textAlign = text.align === 'left' || text.align === 'right' ? text.align : 'center';
    // Centraliza pela altura das maiúsculas (números e siglas não têm perna para baixo).
    ctx.textBaseline = 'alphabetic';
    const capHeight = ctx.measureText('H').actualBoundingBoxAscent || size * 0.7;
    const original = valueAt(layer.tracks.fillColor, ms) || '#ffffffff';
    ctx.fillStyle = argbToCss(tint || (bind.fill ? bind.fill(layer, original, ctx) : original));
    const lines = String(content).split('\n');
    const width = Math.max(...lines.map(line => ctx.measureText(line).width));
    // A ligação pode recuar o texto (ex.: sigla que encostaria num placar de dois dígitos) e saber onde ele ficou.
    const shift = bind.shiftX ? bind.shiftX(layer, content, ctx, width) || 0 : 0;
    const x = (ctx.textAlign === 'left' ? -text.wrap / 2 : ctx.textAlign === 'right' ? text.wrap / 2 : 0) + shift;
    lines.forEach((line, index) => ctx.fillText(line, x, (index - (lines.length - 1) / 2) * size * 1.1 + capHeight / 2));
    if (bind.drawn) bind.drawn(layer, content, ctx, x, width);
  }

  // Devolve os contornos desenhados, para uma camada com recorte acima de um grupo recortar pelo conteúdo dele.
  // Grupo com cor diferente de #ff000000 tinge o próprio conteúdo (as cópias "eco" das letras do gol).
  // Máscara em forma (blending "mask" no pacote): o contorno dela, no instante, em coordenadas da tela.
  function maskOutline(ctx, scene, ms) {
    const index = scene.layers.findIndex(layer => layer.mask && layer.kind === 'shape' && ms >= layer.start && ms <= layer.end);
    if (index < 0) return null;
    const layer = scene.layers[index];
    ctx.save();
    applyTransform(ctx, layer, ms, scene);
    const m = ctx.getTransform();
    ctx.restore();
    const [w, h] = layer.size || [100, 100];
    const corners = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    return { index, clip(target) {
      const base = target.getTransform();
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.beginPath();
      target.moveTo(...corners[0]);
      corners.slice(1).forEach(point => target.lineTo(...point));
      target.closePath();
      target.setTransform(base);
      target.clip();
    } };
  }

  function drawScene(ctx, scene, ms, bind = {}, tint = null) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    let clipBase = null;
    const outlines = [];
    const mask = maskOutline(ctx, scene, ms);
    for (const [position, layer] of scene.layers.entries()) {
      // Máscara: não aparece; as camadas de baixo dela só aparecem dentro do contorno.
      if (mask && position === mask.index) continue;
      // A ligação pode dar um tempo próprio à camada (ex.: selo do VAR parado enquanto a faixa fecha e reabre).
      const at = bind.layerTime ? bind.layerTime(layer, ms) : ms;
      // A ligação pode ignorar o recorte de uma camada (ex.: texto longo como INTERVALO que não cabe na máscara de 2 letras).
      const shouldClip = bind.clip ? bind.clip(layer) : layer.clip;
      if (at < layer.start || at > layer.end) {
        // Camada de baixo fora de cena: quem é recortado por ela não aparece.
        if (!layer.clip) clipBase = EMPTY_CLIP;
        continue;
      }
      if (shouldClip && clipBase === EMPTY_CLIP) continue;
      if (bind.hidden && bind.hidden(layer)) continue;
      ctx.save();
      if (mask && position < mask.index) mask.clip(ctx);
      if (layer.cut) ctx.globalCompositeOperation = 'destination-out';
      if (shouldClip && clipBase) {
        clipBase(ctx);
        ctx.clip();
      }
      const opacity = valueAt(layer.tracks.opacity, at);
      if (opacity) ctx.globalAlpha *= Math.max(0, Math.min(1, opacity[0]));
      if (bind.opacity) {
        const extraOpacity = bind.opacity(layer, at);
        if (extraOpacity != null) ctx.globalAlpha *= Math.max(0, Math.min(1, extraOpacity));
      }
      applyTransform(ctx, layer, at, scene);
      // A ligação pode deslocar a camada em pixels de tela (ex.: linha do relógio com acréscimo centralizada).
      const offset = bind.offset ? bind.offset(layer) : null;
      if (offset) { const t = ctx.getTransform(); ctx.translate(offset[0] / (t.a || 1), offset[1] / (t.d || 1)); }
      const extra = bind.scale ? bind.scale(layer, at) : 1;
      if (extra !== 1) ctx.scale(extra, extra);
      if (layer.kind === 'group') {
        // O grupo tem cena própria (pode ser mais larga que a tela): centraliza pelo tamanho dela.
        const groupScene = layer.scene || scene;
        ctx.translate(-groupScene.width / 2, -groupScene.height / 2);
        const own = valueAt(layer.tracks.fillColor, at) || (layer.fill && layer.fill.color);
        const groupTint = own && !/^#ff000000$/i.test(own) ? (bind.tint ? bind.tint(layer, own) : own) : tint;
        const inner = layer.scene ? drawScene(ctx, layer.scene, at - layer.start + (layer.offset || 0), bind, groupTint) : [];
        outlines.push(...inner);
        if (!layer.clip) clipBase = target => { target.beginPath(); inner.forEach(add => add(target)); };
      } else {
        if (!layer.matte) {
          if (layer.kind === 'text') paintText(ctx, layer, at, bind, tint);
          else paintShape(ctx, layer, at, bind, tint);
        }
        if (layer.kind === 'shape') {
          const matrix = ctx.getTransform();
          const [w, h] = layer.size || [100, 100];
          const add = target => {
            const corners = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f]);
            const base = target.getTransform();
            target.save();
            target.setTransform(1, 0, 0, 1, 0, 0);
            target.moveTo(...corners[0]);
            corners.slice(1).forEach(point => target.lineTo(...point));
            target.closePath();
            target.restore();
            return base;
          };
          if (!layer.matte) outlines.push(add);
          if (!layer.clip) clipBase = target => { target.beginPath(); add(target); };
        }
      }
      ctx.restore();
    }
    return outlines;
  }

  // Tempo da cena ao tocar trechos em sequência ([[início, fim], ...]); depois do último, para no fim dele.
  function segmentTime(segments, elapsed) {
    let rest = Math.max(0, elapsed);
    for (const [start, end] of segments) {
      if (rest < end - start) return start + rest;
      rest -= end - start;
    }
    const last = segments[segments.length - 1];
    return last ? last[1] : 0;
  }

  window.PlacarModel3Render = { cubicBezier, valueAt, fitFontSize, drawScene, argbToCss, segmentTime };
})();
