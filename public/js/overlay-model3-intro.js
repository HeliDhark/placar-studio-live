(function () {
  'use strict';

  // Apresentação dos times do Modelo 3: toca, no canvas do Modelo 3, o projeto "Apresentação dos times" do pacote.
  // Entra, fica parada (pelo tempo pedido ou até Retirar, se fixa) e sai.
  const { drawScene } = window.PlacarModel3Render;
  const timelines = window.PlacarModel3Timelines || {};
  const PROJECT = 'apresentacao';
  const IN_END = 2550;
  const OUT_FROM = 7250;
  // Medida em pixels de tela: nomes no painel do meio.
  const NAME_WIDTH = 520;

  let scale = 1;
  let run = null;
  let frame = 0;
  let timer = 0;
  const images = new Map();
  const crests = new Map();

  const canvas = () => window.PlacarModel3 && window.PlacarModel3.canvas();
  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;
  const scene = () => timelines[PROJECT];

  function imageFor(src) {
    if (!src) return null;
    if (!images.has(src)) {
      const image = new Image();
      const entry = { image, ok: false };
      image.onload = () => { entry.ok = true; draw(); };
      image.onerror = () => { entry.ok = false; };
      image.src = src;
      images.set(src, entry);
    }
    const entry = images.get(src);
    return entry.ok ? entry.image : null;
  }

  // Sem escudo (ou carregando): a sigla do time no lugar, como na escalação.
  function crestFallback(abbr) {
    if (crests.has(abbr)) return crests.get(abbr);
    const element = document.createElement('canvas');
    element.width = 480;
    element.height = 480;
    const g = element.getContext('2d');
    g.scale(2, 2);
    g.fillStyle = '#ffffff';
    g.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(abbr, 120, 124);
    crests.set(abbr, element);
    return element;
  }

  function makeBind(data) {
    const fonts = (window.PlacarModel3 && window.PlacarModel3.fontHooks) || {};
    const upper = value => String(value || '').toLocaleUpperCase('pt-BR');
    const values = { 'ESTÁDIO': data.stadium, CIDADE: data.city, 'RODADA/FASE ELIMINAR': data.round };
    const crestOf = team => imageFor(team.crest) || crestFallback(team.abbr);
    return {
      text(layer, original) {
        const content = String(original || '').trim();
        if (content === 'CASA') return data.home.name;
        if (content === 'FORA') return data.away.name;
        if (Object.prototype.hasOwnProperty.call(values, content)) return upper(values[content]);
        return original;
      },
      hidden(layer) {
        const content = layer.text ? String(layer.text.content || '').trim() : '';
        if (Object.prototype.hasOwnProperty.call(values, content)) return !String(values[content] || '').trim();
        if (/^campeonato_/i.test(layer.label || '')) return !data.competitionLogo;
        return false;
      },
      image(layer) {
        if (layer.label === 'Escudo Casa') return crestOf(data.home);
        if (layer.label === 'Escudo Fora') return crestOf(data.away);
        if (/^campeonato_/i.test(layer.label || '')) return imageFor(data.competitionLogo);
        return null;
      },
      // Faixas atrás dos escudos na entrada (degradês do pacote): casa à esquerda do escuro para o claro; visitante à
      // direita do claro para o escuro.
      gradient(layer, from, to) {
        const start = String(from || '').toLowerCase();
        if (start === '#ff11113b') return [hex(data.home.colors.dark), hex(data.home.colors.light)];
        if (start === '#ff1d2964') return [hex(data.away.colors.light), hex(data.away.colors.dark)];
        return [from, to];
      },
      fitWidth(layer, content, context) {
        const original = layer.text ? String(layer.text.content || '').trim() : '';
        if (original !== 'CASA' && original !== 'FORA') return 0;
        return NAME_WIDTH / (Math.abs(context.getTransform().a) || 1);
      },
      font: fonts.font,
      weight: fonts.weight
    };
  }

  function currentMs() {
    if (!run) return 0;
    const segment = run.segment;
    if (!segment) return run.ms;
    return Math.min(segment.to, segment.from + (performance.now() - segment.startedAt) / scale);
  }

  function draw() {
    const element = canvas();
    if (!element || !run || !scene()) return;
    const ctx = element.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
    drawScene(ctx, scene(), currentMs(), makeBind(run.snapshot));
  }

  function loop() {
    frame = 0;
    if (!run) return;
    draw();
    tick();
    if (run && run.segment) frame = requestAnimationFrame(loop);
  }

  function tick() {
    if (!run || !run.segment || currentMs() < run.segment.to) return;
    const segment = run.segment;
    run.ms = segment.to;
    run.segment = null;
    if (segment.then) segment.then();
    draw();
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (run) { tick(); if (run && run.segment && !frame) frame = requestAnimationFrame(loop); } }, delay);
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function play(from, to, phase, then) {
    run.phase = phase;
    run.ms = from;
    run.segment = { from, to, startedAt: performance.now(), then };
    schedule((to - from) * scale + 20);
    draw();
  }

  function finish() {
    const done = run && run.onDone;
    run = null;
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const element = canvas();
    if (element) element.getContext('2d').clearRect(0, 0, element.width || 1920, element.height || 1080);
    if (done) done();
  }

  function leave() {
    if (!run) return;
    play(OUT_FROM, scene().duration, 'out', finish);
  }

  // Parada: pelo tempo pedido (o que sobra depois da entrada e da saída) ou até Retirar.
  function atHold() {
    if (!run) return;
    run.phase = 'hold';
    run.ms = IN_END;
    if (run.leaving) return leave();
    draw();
    if (run.fixed) return;
    const rest = Math.max(0, run.seconds * 1000 - IN_END - (scene().duration - OUT_FROM));
    clearTimeout(timer);
    timer = setTimeout(() => { if (run && run.phase === 'hold') leave(); }, rest * scale);
  }

  function start(snapshot, options = {}, onDone) {
    if (run) finish();
    if (!scene() || !snapshot) { if (onDone) onDone(); return; }
    run = { snapshot, seconds: Number(options.seconds) || 8, fixed: Boolean(options.fixed), onDone, ms: 0, segment: null, phase: null, leaving: false };
    if (options.instant) return atHold();
    play(0, IN_END, 'in', atHold);
  }

  // Retirar: entrando, sai logo depois da entrada; parada, toca a saída. animated = false some na hora.
  function stop(animated = true) {
    if (!run) return;
    if (!animated) return finish();
    if (run.phase === 'in') { run.leaving = true; return; }
    if (run.phase === 'hold') leave();
  }

  window.PlacarModel3Intro = {
    start, stop,
    redraw() { if (run) draw(); },
    active: () => Boolean(run),
    setTimeScale(value) { scale = Number(value) > 0 ? Number(value) : 1; },
    // Conferência com o pacote: desenha um instante fixo (não altera o estado).
    drawAt(snapshot, ms) {
      const element = canvas();
      if (!element || !scene()) return false;
      const ctx = element.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
      drawScene(ctx, scene(), ms, makeBind(snapshot));
      return true;
    },
    debug: () => ({ active: Boolean(run), phase: run ? run.phase : null })
  };
})();
