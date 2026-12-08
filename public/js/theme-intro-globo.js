(function () {
  'use strict';

  // Abertura do tema TV Globo do painel (pedido de 08/12): ao escolher o tema, o próprio painel monta com os movimentos
  // da entrada do placar TV Globo, medidos quadro a quadro no nosso overlay (Cena com o Modelo TV, 08/12):
  //   1. faixas azul-claras em degrau passam por cima dos blocos e revelam o degradê (≈ 300 ms);
  //   2. os números sobem de baixo e as siglas crescem de pequenas para o tamanho certo (≈ 300 ms);
  //   3. a aba cinza do relógio nasce de um quadradinho no meio, abre um pouco além e volta; o texto aparece depois.
  // Sem os escudos (o usuário não quis essa parte). Toca a cada vez que o tema é escolhido (não ao recarregar a página).
  // Antes, a vinheta "Boletim Futebol Globo" (pedido de 08/12, vídeo do YouTube NxIF1T9lOKE) em tela cheia, com som, e
  // só "FUTEBOL": o ano embaixo do BOL é apagado quadro a quadro, pintando o pedaço com as cores das bordas (o fundo ali
  // é um degradê liso). Clique ou Esc pula.

  const EASE = 'cubic-bezier(.42,0,0,1)';
  const STRIP = '#3a50f5';
  // ---- Regras puras (testadas) ----
  // Degrau: cada uma das 3 faixas entra (da esquerda) e sai (para a direita) um pouco depois da de cima.
  function stairTimes(start, row) {
    const enter = start + row * 45;
    return { enter, enterEnd: enter + 170, leave: enter + 230, leaveEnd: enter + 430 };
  }
  // Aba que nasce de um quadradinho: escala horizontal no tempo (quadrado → passa do tamanho → assenta).
  function tabFrames(width, height) {
    const square = Math.min(1, Math.max(0.05, height / Math.max(1, width)));
    return [
      { transform: `scaleX(${square.toFixed(3)}) scaleY(0)`, offset: 0 },
      { transform: `scaleX(${square.toFixed(3)}) scaleY(1)`, offset: 0.25 },
      { transform: 'scaleX(1.12) scaleY(1)', offset: 0.7 },
      { transform: 'scaleX(1) scaleY(1)', offset: 1 }
    ];
  }
  const TOTAL = 1900;
  // Caixa do ano (px do vídeo 1280×720), medida quadro a quadro: entra deslizando entre 1,35 s e 2 s e fica parada.
  const YEAR_KEYS = [[1.35, 788, 1153], [1.5, 700, 1066], [1.6, 662, 1020], [1.7, 646, 998], [1.8, 639, 986], [1.9, 638, 980], [2, 638, 977]];
  const YEAR_TOP = 545;
  const YEAR_BOTTOM = 636;
  function yearBox(t) {
    if (t < YEAR_KEYS[0][0] - 0.1) return null;
    const pad = 12;
    let x0 = YEAR_KEYS[0][1];
    let x1 = YEAR_KEYS[0][2];
    for (let i = 0; i < YEAR_KEYS.length; i += 1) {
      const [time, a, b] = YEAR_KEYS[i];
      const next = YEAR_KEYS[i + 1];
      if (t >= time && next && t < next[0]) {
        const k = (t - time) / (next[0] - time);
        x0 = a + (next[1] - a) * k;
        x1 = b + (next[2] - b) * k;
        break;
      }
      if (t >= time) { x0 = a; x1 = b; }
    }
    return { x0: Math.max(0, Math.floor(x0 - pad)), x1: Math.min(1279, Math.ceil(x1 + pad)), y0: YEAR_TOP, y1: YEAR_BOTTOM };
  }

  window.PlacarThemeIntroGloboRules = { stairTimes, tabFrames, TOTAL, yearBox };
  if (typeof document === 'undefined') return;

  let running = null;
  let film = null;
  const VIDEO = 'assets/globo-futebol-abertura.mp4';

  function stopFilm() {
    if (!film) return;
    const own = film;
    film = null;
    cancelAnimationFrame(own.raf);
    own.timers.forEach(clearTimeout);
    try { own.video.pause(); } catch {}
    own.layer.remove();
    document.removeEventListener('keydown', own.key, true);
    document.removeEventListener('pointerdown', own.skip, true);
  }

  function stop() {
    stopFilm();
    if (!running) return;
    const own = running;
    running = null;
    own.timers.forEach(clearTimeout);
    own.animations.forEach(animation => { try { animation.finish(); } catch {} });
    own.layer.remove();
    document.removeEventListener('keydown', own.key, true);
    document.removeEventListener('pointerdown', own.skip, true);
  }

  const visible = node => {
    if (!node || !node.getClientRects().length) return null;
    const rect = node.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4 || rect.bottom < 0 || rect.top > window.innerHeight) return null;
    return rect;
  };
  const all = (selector, limit = 60) => [...document.querySelectorAll(selector)].map(node => ({ node, rect: visible(node) })).filter(item => item.rect).slice(0, limit);

  // Vinheta em tela cheia; no fim (ou ao pular) o painel monta.
  function play({ covered, volume = 0.8 } = {}) {
    stop();
    const layer = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483001;background:#118a1f;cursor:pointer';
    layer.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
    layer.appendChild(canvas);
    const video = document.createElement('video');
    video.src = VIDEO;
    video.playsInline = true;
    video.preload = 'auto';
    video.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    video.muted = video.volume === 0;
    document.body.appendChild(layer);
    const own = { layer, video, raf: 0, timers: [], key: null, skip: null, done: false };
    film = own;
    // A tela já está coberta: o tema troca por baixo.
    if (covered) covered();
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const draw = () => {
      if (film !== own) return;
      if (video.readyState >= 2) {
        g.drawImage(video, 0, 0, 1280, 720);
        const box = yearBox(video.currentTime);
        if (box) {
          // Cada linha do pedaço vira um degradê entre a cor da borda esquerda e a da direita.
          const rows = box.y1 - box.y0;
          const left = g.getImageData(Math.max(0, box.x0 - 2), box.y0, 1, rows).data;
          const right = g.getImageData(Math.min(1279, box.x1 + 2), box.y0, 1, rows).data;
          for (let row = 0; row < rows; row += 1) {
            const i = row * 4;
            const fill = g.createLinearGradient(box.x0, 0, box.x1, 0);
            fill.addColorStop(0, `rgb(${left[i]},${left[i + 1]},${left[i + 2]})`);
            fill.addColorStop(1, `rgb(${right[i]},${right[i + 1]},${right[i + 2]})`);
            g.fillStyle = fill;
            g.fillRect(box.x0, box.y0 + row, box.x1 - box.x0, 1);
          }
        }
      }
      own.raf = requestAnimationFrame(draw);
    };
    const finish = () => {
      if (film !== own || own.done) return;
      own.done = true;
      // O painel começa a montar por baixo e a vinheta some num instante.
      assemble();
      own.timers.push(setTimeout(() => {
        if (film !== own) return;
        const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: EASE, fill: 'forwards' });
        fade.onfinish = () => { if (film === own) stopFilm(); };
      }, 60));
    };
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);
    own.timers.push(setTimeout(finish, 9000));
    video.play().catch(() => { video.muted = true; video.play().catch(finish); });
    own.raf = requestAnimationFrame(draw);
    own.key = event => { if (event.key === 'Escape' && film === own) { event.stopPropagation(); finish(); } };
    own.skip = () => { if (film === own) finish(); };
    document.addEventListener('keydown', own.key, true);
    document.addEventListener('pointerdown', own.skip, true);
  }

  // O painel monta com os movimentos do placar TV Globo.
  function assemble() {
    if (running) { const old = film; film = null; stop(); film = old; }
    const layer = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;overflow:hidden';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    const own = { layer, timers: [], animations: [], key: null, skip: null };
    running = own;
    const run = (node, frames, options) => { const animation = node.animate(frames, { easing: EASE, fill: 'backwards', ...options }); own.animations.push(animation); return animation; };

    // Faixas em degrau por cima de uma peça (e a peça só aparece quando a primeira faixa a cobre).
    function stair(item, start, color = STRIP) {
      const { node, rect } = item;
      const box = document.createElement('div');
      box.style.cssText = `position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;overflow:hidden`;
      layer.appendChild(box);
      for (let row = 0; row < 3; row += 1) {
        const strip = document.createElement('div');
        strip.style.cssText = `position:absolute;left:0;top:${(row * 100) / 3}%;width:100%;height:${100 / 3 + 0.5}%;background:${color};transform:translateX(-101%)`;
        box.appendChild(strip);
        const t = stairTimes(start, row);
        run(strip, [
          { transform: 'translateX(-101%)', offset: 0 },
          { transform: 'translateX(0)', offset: (t.enterEnd - t.enter) / (t.leaveEnd - t.enter) },
          { transform: 'translateX(0)', offset: (t.leave - t.enter) / (t.leaveEnd - t.enter) },
          { transform: 'translateX(101%)', offset: 1 }
        ], { delay: t.enter, duration: t.leaveEnd - t.enter, fill: 'both' });
      }
      run(node, [{ visibility: 'hidden' }, { visibility: 'visible' }], { delay: 0, duration: start + 170, easing: 'steps(1,end)' });
    }
    // Números sobem de baixo (com a peça cortando por baixo).
    function rise(item, start) {
      run(item.node, [{ transform: 'translateY(70%)', clipPath: 'inset(0 0 70% 0)', opacity: 0 }, { transform: 'none', clipPath: 'inset(0 0 0 0)', opacity: 1 }], { delay: start, duration: 300 });
    }
    // Siglas crescem de pequenas.
    function grow(item, start) {
      run(item.node, [{ transform: 'scale(.35)', opacity: 0 }, { transform: 'none', opacity: 1 }], { delay: start, duration: 300 });
    }
    // Aba: nasce de um quadradinho no meio, passa do tamanho e assenta; o texto aparece no fim.
    function tab(item, start) {
      const { node, rect } = item;
      run(node, tabFrames(rect.width, rect.height), { delay: start, duration: 420 });
      run(node, [{ color: 'transparent' }, { color: 'transparent', offset: 0.6 }, {}], { delay: start, duration: 560, easing: 'linear' });
    }

    // Espera o tema novo assentar (o layout muda com ele) para medir as peças.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (running !== own) return;
      // Menu (mini tabela) e faixa de cima.
      all('.sidebar nav .nav-item', 12).forEach((item, index) => stair(item, index * 55));
      all('.main>.topbar', 1).forEach(item => stair(item, 0, '#24357f'));
      // Mini placar do seletor de jogo: a entrada inteira do placar.
      all('.vgame div', 2).forEach(item => stair(item, 120));
      all('.vgame div i', 2).forEach(item => rise(item, 420));
      all('.vgame div b', 2).forEach(item => grow(item, 480));
      all('.vgame em', 1).forEach(item => tab(item, 720));
      // Ao vivo: blocos dos times, números, relógio e acréscimo.
      all('.page.active .live-team .team-bar', 2).forEach(item => stair(item, 160));
      all('.page.active .live-team .score-row b', 2).forEach(item => { stair(item, 200); rise(item, 470); });
      all('.page.active .live-team .team-name', 2).forEach(item => grow(item, 520));
      all('.page.active .period-row', 1).forEach(item => tab(item, 700));
      all('.page.active #liveClock', 1).forEach(item => tab(item, 760));
      all('.page.active .live-side-card .added-value', 1).forEach(item => tab(item, 860));
      // Faixas dos títulos (cabeçalho da tabela e GCs) em degrau, uma depois da outra.
      all('.page.active .live-board-head, .page.active .added-row>b, .page.active .card>h2, .page.active .card-head', 40).forEach((item, index) => stair(item, 240 + index * 35, '#24357f'));
      // O resto das caixas aparece junto, sem pular.
      all('.page.active .card', 40).forEach((item, index) => run(item.node, [{ opacity: 0 }, { opacity: 1 }], { delay: 60 + index * 20, duration: 260 }));
    }));

    own.timers.push(setTimeout(() => { if (running === own) stop(); }, TOTAL));
    own.key = event => { if (event.key === 'Escape' && running === own) { event.stopPropagation(); stop(); } };
    own.skip = () => { if (running === own) stop(); };
    document.addEventListener('keydown', own.key, true);
    document.addEventListener('pointerdown', own.skip, true);
  }

  window.PlacarThemeIntroGlobo = { play, stop, assemble, busy: () => Boolean(running || film) };
})();
