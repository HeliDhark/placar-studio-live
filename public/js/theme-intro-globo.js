(function () {
  'use strict';

  // Abertura do tema TV Globo do painel (pedido de 08/12): ao escolher o tema, o próprio painel monta com os movimentos
  // da entrada do placar TV Globo, medidos quadro a quadro no nosso overlay (Cena com o Modelo TV, 08/12):
  //   1. faixas azul-claras em degrau passam por cima dos blocos e revelam o degradê (≈ 300 ms);
  //   2. os números sobem de baixo e as siglas crescem de pequenas para o tamanho certo (≈ 300 ms);
  //   3. a aba cinza do relógio nasce de um quadradinho no meio, abre um pouco além e volta; o texto aparece depois.
  // Sem os escudos (o usuário não quis essa parte). Toca a cada vez que o tema é escolhido (não ao recarregar a página).
  // Clique ou Esc pula.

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

  window.PlacarThemeIntroGloboRules = { stairTimes, tabFrames, TOTAL };
  if (typeof document === 'undefined') return;

  let running = null;

  function stop() {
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

  function play({ covered } = {}) {
    stop();
    // O tema entra já (o painel monta por cima dele); as animações começam escondendo cada peça.
    if (covered) covered();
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

  window.PlacarThemeIntroGlobo = { play, stop, busy: () => Boolean(running) };
})();
