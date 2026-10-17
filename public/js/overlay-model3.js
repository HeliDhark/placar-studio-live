(function () {
  'use strict';

  // Modelo 3 (TV): escolhe qual projeto do pacote desenhar e liga os dados do jogo a cada camada.
  const { drawScene } = window.PlacarModel3Render;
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
  const CLOSE_FROM = 10000;
  let phase = 'closed';
  let wantOpen = false;
  const images = new Map();
  const fonts = { text: FALLBACK_FONT, number: FALLBACK_FONT };
  const fontFiles = { text: '', number: '' };
  let fontSerial = 0;

  // Fontes de data/fonts escolhidas na cena; se falhar, fica a reserva.
  function applyFont(kind, file) {
    const name = file || '';
    if (fontFiles[kind] === name) return;
    fontFiles[kind] = name;
    if (!name || typeof FontFace === 'undefined') { fonts[kind] = FALLBACK_FONT; draw(); return; }
    const family = `Model3${kind === 'text' ? 'Text' : 'Number'}${++fontSerial}`;
    new FontFace(family, `url("/user-fonts/${encodeURIComponent(name)}")`).load().then(face => {
      if (fontFiles[kind] !== name) return;
      document.fonts.add(face);
      fonts[kind] = `"${family}", ${FALLBACK_FONT}`;
      draw();
    }).catch(() => { if (fontFiles[kind] === name) { fonts[kind] = FALLBACK_FONT; draw(); } });
  }

  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;
  const isNumberFont = name => !/texto|tx-/i.test(name || '');

  function crestImage(src) {
    if (!src) return null;
    if (!images.has(src)) {
      const image = new Image();
      image.onload = () => draw();
      image.src = src;
      images.set(src, image);
    }
    const image = images.get(src);
    return image.complete && image.naturalWidth ? image : null;
  }

  // Liga os dados do jogo às camadas pelo conteúdo original de cada uma (iguais em todos os projetos).
  function makeBind(key, goal) {
    const data = snapshot;
    const centers = { home: 239, away: 399 };
    const sideByX = context => {
      const x = context.getTransform().e;
      return Math.abs(x - centers.home) <= Math.abs(x - centers.away) ? 'home' : 'away';
    };
    const sideByAlign = layer => layer.text.align === 'left' ? 'away' : 'home';
    return {
      text(layer, original, context) {
        const content = String(original || '').trim();
        if (content === 'CAS') return data.home.abbr;
        if (content === 'FOR') return data.away.abbr;
        if (content === 'CASA') return data.home.name;
        if (content === 'FORA') return data.away.name;
        if (content === '1T') return data.period;
        if (content === 'TEMPO') return data.clock;
        if (content === 'NOME DO CAMPEONATO') return data.competition;
        if (content === 'AGG') return String(data.added);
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
        if (f === '#ff012d93') { centers.home = context.getTransform().e; return [hex(data.home.colors.light), hex(data.home.colors.dark)]; }
        if (f === '#ff021543') { centers.away = context.getTransform().e; return [hex(data.away.colors.dark), hex(data.away.colors.light)]; }
        if (f === '#ff11113b' && t === '#ff1d2964' && goal) return [hex(data[goal.side].colors.dark), hex(data[goal.side].colors.light)];
        if (f === '#ff1d2964' && t === '#ff11113b') {
          const side = context.getTransform().f < 138 ? 'home' : 'away';
          return [hex(data[side].colors.light), hex(data[side].colors.dark)];
        }
        return [from, to];
      },
      fill(layer, original, context) {
        const color = String(original || '').toLowerCase();
        if (color === '#ff6a8cd2') return hex(data[sideByX(context)].colors.strip);
        // Brilho das faixinhas (#5DBBEC no pacote, quase o mesmo tom da faixinha): segue o time.
        if (color === '#ff5dbbec') return hex(data[sideByX(context)].colors.shine);
        if (color === '#fffa1600' && !data[sideByX(context)].redCards) return '#00000000';
        return original;
      },
      tint(layer, own) {
        const color = String(own).toLowerCase();
        const side = goal ? goal.side : 'home';
        if (color === '#ff11113b') return hex(data[side].colors.dark);
        if (color === '#ff9fa6be') return hex(data[side].colors.strip);
        return own;
      },
      image(layer) {
        if (/casa/i.test(layer.label)) return crestImage(data.home.crest);
        if (/fora/i.test(layer.label)) return crestImage(data.away.crest);
        return goal ? crestImage(data[goal.side].crest) : null;
      },
      font(layer) {
        return isNumberFont(layer.text && layer.text.font) ? fonts.number : fonts.text;
      },
      fitWidth(layer, content, context) {
        const original = String(layer.text.content || '').trim();
        const scale = Math.abs(context.getTransform().a) || 1;
        // Nome centralizado no bloco aberto (365 px), sem encostar no placar: até 230 px.
        if (original === 'CASA' || original === 'FORA') return 230 / scale;
        if (original === 'CAS' || original === 'FOR') return 120 / scale;
        if (original === 'NOME DO CAMPEONATO') return 480 / scale;
        return 0;
      }
    };
  }

  function draw() {
    if (!ctx || !snapshot) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!visible && !playing) return;
    const current = playing || steady;
    const scene = timelines[current.key];
    if (!scene) return;
    const ms = playing ? Math.min(playing.to, playing.from + (performance.now() - playing.startedAt)) : Math.min(current.ms, scene.duration);
    drawScene(ctx, scene, ms, makeBind(current.key, current.goal));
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
    const entry = { key, from: options.from || 0, to: options.to === undefined ? scene.duration : options.to, startedAt: performance.now(), goal: options.goal, onEnd: options.onEnd };
    playing = entry;
    clearTimeout(playTimer);
    playTimer = setTimeout(() => { if (playing === entry) finish(); }, entry.to - entry.from + 80);
    draw();
    if (!frame) frame = requestAnimationFrame(loop);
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
  }

  function render(nextSnapshot, nextModule = {}) {
    active = true;
    snapshot = nextSnapshot;
    module = nextModule;
    root.hidden = false;
    applyFont('text', module.textFont);
    applyFont('number', module.numberFont);
    root.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${Number(module.scale) || 1})`;
    if (!playing) draw();
  }

  const busy = () => Boolean(playing);

  function settle() {
    if (!visible || busy()) return;
    if (wantOpen && phase === 'closed') openNow();
    else if (!wantOpen && phase === 'open') closeNow();
  }

  function openNow() {
    phase = 'opening';
    play('aberto', { from: 0, to: OPEN_HOLD, onEnd: () => { phase = 'open'; steady = { key: 'aberto', ms: OPEN_HOLD }; settle(); } });
  }

  function closeNow(then) {
    phase = 'closing';
    play('aberto', { from: CLOSE_FROM, onEnd: () => { phase = 'closed'; steady = { key: 'placar', ms: Infinity }; if (then) then(); else settle(); } });
  }

  // Entrada e saída tocam os projetos do pacote; depois fica o último quadro do placar fechado.
  function show() {
    if (visible) return;
    visible = true;
    phase = 'closed';
    steady = { key: 'placar', ms: Infinity };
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

  function hide() {
    if (!visible) return;
    visible = false;
    const leave = () => play('fechando', { onEnd: () => draw() });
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
    phase = 'closed';
    playing = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(playTimer);
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (root) root.hidden = true;
  }

  window.PlacarModel3 = {
    mount, render, show, hide, deactivate, play, setOpen,
    debug: () => ({ active, visible, phase, wantOpen, playing: playing && playing.key, steady: steady.key, frame: Boolean(frame) }),
    // Depuração/comparação com o pacote: desenha um projeto num instante fixo.
    drawAt(key, ms, goal) {
      if (!ctx || !snapshot || !timelines[key]) return false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawScene(ctx, timelines[key], ms, makeBind(key, goal));
      return true;
    },
    canvas: () => canvas
  };
})();
