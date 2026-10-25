(function () {
  'use strict';

  // Animação do gol do Modelo Geométrico (vídeo de referência do usuário): o quadro dos números gira e vira o escudo
  // do time, o escudo vai para a ponta esquerda e a barra do time cobre o placar, "GOL" frenético, o nome do time no
  // mesmo estilo e fecha com o número novo. Desenho dentro do placar do PlacarGeometrico (px locais do compacto).
  if (typeof document === 'undefined') return;

  const WIDTH = 336.74;
  const BLOCK = 84.57;
  const SQUARE_LEFT = 84.57;
  const SQUARE = 167.6;
  const CREST = 100.8;
  const CREST_MID = SQUARE_LEFT + SQUARE / 2 - CREST / 2;
  // Texto centrado entre o escudo e o fim da barra, com a mesma folga dos dois lados (pedido do usuário).
  const TEXT_LEFT = CREST + 14;
  const TEXT_WIDTH = WIDTH - TEXT_LEFT - 14;
  const FONT = 56;
  const GOL_STEP = 120;
  const NAME_STEP = 200;
  const AT = { flip: 0, crest: 350, open: 700, gol: 1100, name: 3600, close: 5000, back: 5350, square: 5550, end: 5900 };

  const light = color => { const n = parseInt(String(color || '#000000').slice(1), 16) || 0; return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };

  function create(ctx) {
    // Barra preta atrás do quadro (na altura dos blocos): o giro não deixa vazio no meio.
    const back = make('geo-goal-back', ctx.placar);
    const layer = make('geo-goal', ctx.placar);
    const bar = make('geo-goal-bar', layer);
    const words = make('geo-goal-words', bar);
    make('geo-wline', bar);
    const strip = make('geo-strip geo-goal-strip', bar);
    const crest = make('geo-goal-crest', layer);
    let timers = [];
    let ticker = 0;
    let running = false;
    let team = null;
    let side = 'home';

    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    const barFrom = () => (side === 'home' ? { left: '0px', width: `${BLOCK}px` } : { left: `${WIDTH - BLOCK}px`, width: `${BLOCK}px` });
    const barFull = { left: '0px', width: `${WIDTH}px` };

    // Palavras de um quadro: [{ text, color?, outline?, dy? }]; o nome diminui para caber.
    function paintWords(list, background, shake) {
      words.textContent = '';
      bar.style.background = background;
      strip.style.background = background === '#000' ? team.strip : '#000';
      words.style.transform = `translate(${shake[0]}px, ${shake[1]}px)`;
      // Fundo na cor do time clara (ex.: branco): letras escuras para aparecer.
      const dark = background !== '#000' && light(background) > 0.6;
      list.forEach(item => {
        const word = make(`geo-goal-word${item.outline ? ' is-outline' : ''}${dark ? ' is-dark' : ''}`, words, 'span');
        word.textContent = item.text;
        if (!item.outline) word.style.color = dark ? '#111' : item.color || '#fff';
        if (item.dy) word.style.transform = `translateY(${item.dy}px)`;
      });
      words.style.fontSize = `${FONT}px`;
      const need = [...words.children].reduce((sum, node) => sum + node.offsetWidth, 0) + 8 * Math.max(0, words.children.length - 1);
      const room = TEXT_WIDTH - 6; // sobra para a tremida
      words.style.fontSize = `${need > room ? FONT * room / need : FONT}px`;
    }

    // Quadros frenéticos: fundo preto/cor do time, palavras brancas, na cor e vazadas, tremida.
    function golFrame(step) {
      const c = team.strip;
      const frames = [
        [[{ text: 'GOL' }, { text: 'GOL', outline: true }, { text: 'GOL', outline: true }], '#000', [0, 0]],
        [[{ text: 'GOL', color: c }, { text: 'GOL', color: c }, { text: 'GOL', outline: true }], '#000', [3, 0]],
        [[{ text: 'GOOOL' }, { text: 'GOL', outline: true }], c, [-2, -1]],
        [[{ text: 'GOOOL', color: c }, { text: 'GOL', outline: true, dy: -3 }], '#000', [2, 1]],
        [[{ text: 'GOL', outline: true }, { text: 'GOL' }, { text: 'GOL', outline: true }], c, [-3, 0]],
        [[{ text: 'GOOOL' }, { text: 'GOL', color: c }], '#000', [1, -2]]
      ];
      const [list, background, shake] = frames[step % frames.length];
      paintWords(list, background, shake);
    }
    function nameFrame(step) {
      const c = team.strip;
      const name = team.name || team.abbr;
      const frames = [
        [[{ text: name }], c, [0, 0]],
        [[{ text: name }], '#000', [2, 0]],
        [[{ text: name, outline: true }], '#000', [-2, -1]],
        [[{ text: name, color: c }], '#000', [0, 1]]
      ];
      const [list, background, shake] = frames[step % frames.length];
      paintWords(list, background, shake);
    }
    function tick(frame, every) {
      clearInterval(ticker);
      let step = 0;
      frame(step);
      ticker = setInterval(() => { step += 1; frame(step); }, every);
    }

    function play(scorer, which) {
      stop(false);
      running = true;
      team = scorer;
      side = which === 'away' ? 'away' : 'home';
      crest.textContent = '';
      crest.appendChild(ctx.crestNode(team));
      words.textContent = '';
      layer.style.visibility = 'visible';
      back.style.visibility = 'visible';
      ctx.settle(bar, { ...barFrom(), opacity: '0' });
      ctx.settle(crest, { left: `${CREST_MID}px`, transform: 'perspective(600px) rotateY(-90deg)' });
      // Quadro gira → escudo gira para a frente.
      ctx.once(ctx.square, [{ transform: 'perspective(600px) rotateY(0deg)' }, { transform: 'perspective(600px) rotateY(90deg)' }], 350, AT.flip, { transform: 'perspective(600px) rotateY(90deg)' });
      ctx.once(crest, [{ transform: 'perspective(600px) rotateY(-90deg)' }, { transform: 'perspective(600px) rotateY(0deg)' }], 300, AT.crest, { transform: 'perspective(600px) rotateY(0deg)' });
      // Escudo para a ponta esquerda; a barra do time cobre o placar.
      later(AT.open, () => {
        ctx.once(crest, [{ left: `${CREST_MID}px` }, { left: '0px' }], 400, 0, { left: '0px' });
        ctx.once(bar, [{ ...barFrom(), opacity: 1 }, { ...barFull, opacity: 1 }], 400, 0, { ...barFull, opacity: '1' });
      });
      later(AT.gol, () => tick(golFrame, GOL_STEP));
      later(AT.name, () => tick(nameFrame, NAME_STEP));
      // Fecha: a barra volta, o escudo vai ao meio e gira; o quadro volta com o número novo.
      later(AT.close, () => {
        clearInterval(ticker);
        words.textContent = '';
        bar.style.background = '#000';
        strip.style.background = team.strip;
        ctx.once(bar, [{ ...barFull, opacity: 1 }, { ...barFrom(), opacity: 1, offset: 0.9 }, { ...barFrom(), opacity: 0 }], 350, 0, { ...barFrom(), opacity: '0' });
        ctx.once(crest, [{ left: '0px' }, { left: `${CREST_MID}px` }], 350, 0, { left: `${CREST_MID}px` });
      });
      later(AT.back, () => ctx.once(crest, [{ transform: 'perspective(600px) rotateY(0deg)' }, { transform: 'perspective(600px) rotateY(-90deg)' }], 200, 0, { transform: 'perspective(600px) rotateY(-90deg)' }));
      later(AT.square, () => ctx.once(ctx.square, [{ transform: 'perspective(600px) rotateY(-90deg)' }, { transform: 'perspective(600px) rotateY(0deg)' }], 300, 0, { transform: 'none' }));
      later(AT.end, () => stop(true));
    }

    // Para (fim, gol desfeito, saída do placar): tudo volta ao compacto.
    function stop(notify) {
      timers.forEach(clearTimeout);
      timers = [];
      clearInterval(ticker);
      const was = running;
      running = false;
      layer.style.visibility = 'hidden';
      back.style.visibility = 'hidden';
      words.textContent = '';
      ctx.settle(ctx.square, { transform: 'none' });
      if (was && notify) ctx.onEnd();
    }

    return { play, stop, running: () => running };
  }

  window.PlacarGeoGoal = { create };
})();
