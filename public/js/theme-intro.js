(function () {
  'use strict';

  // Abertura do tema SporTV no painel (o desenho está em sportv-institucional.js) e "Ver no painel" da vinheta
  // Institucional. Clique ou Esc pula.
  if (typeof document === 'undefined') return;
  const R = window.PlacarInstitucionalRules;
  const FONTS = { italic: "'PS Galeana Forte'", plain: "'PS Pop'" };
  let running = null;

  // ---- Tocar ----
  function stop() {
    if (!running) return;
    const own = running;
    running = null;
    cancelAnimationFrame(own.raf);
    clearInterval(own.timer);
    window.removeEventListener('resize', own.resize);
    document.removeEventListener('keydown', own.key, true);
    if (own.audio) own.audio.pause();
    own.canvas.remove();
    document.documentElement.classList.remove('has-theme-intro');
  }
  // covered: avisa quando a tela já está toda coberta (hora de trocar o tema por baixo).
  async function play({ covered, volume = 0.8, frozen = null, config = null } = {}) {
    stop();
    const canvas = document.createElement('canvas');
    canvas.id = 'themeIntro';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.title = 'Clique para pular';
    const own = { canvas };
    running = own;
    let ready = { ...R.options(config), pictures: {} };
    const loaded = window.PlacarInstitucional.prepare(config, FONTS).then(value => { ready = value; });
    if (volume > 0) { own.audio = new Audio('assets/sportv-abertura.wav'); own.audio.volume = volume; own.audio.preload = 'auto'; }
    await Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 1500))]);
    if (running !== own) return;
    document.documentElement.classList.add('has-theme-intro');
    document.body.append(canvas);
    const paint = window.PlacarInstitucional.painter(canvas, { config: ready, fonts: FONTS });
    own.resize = () => paint.fit();
    own.key = event => { event.preventDefault(); event.stopPropagation(); if (event.key === 'Escape') stop(); };
    window.addEventListener('resize', own.resize);
    document.addEventListener('keydown', own.key, true);
    canvas.addEventListener('click', stop);
    paint.paint(frozen === null ? 0 : frozen);
    if (covered) covered();
    if (frozen !== null) { own.freeze = f => paint.paint(f); return; }
    if (own.audio) await Promise.race([own.audio.play().catch(() => {}), new Promise(resolve => setTimeout(resolve, 300))]);
    if (running !== own) return;
    const start = performance.now();
    const frame = () => {
      if (running !== own) return;
      const f = ((performance.now() - start) / 1000) * R.FPS;
      if (f >= R.TOTAL) { stop(); return; }
      paint.paint(f);
    };
    const loop = () => { frame(); if (running === own) own.raf = requestAnimationFrame(loop); };
    loop();
    own.timer = setInterval(frame, 250); // aba escondida não para no meio
  }
  window.PlacarThemeIntro = { play, stop, busy: () => Boolean(running), freeze: f => running && running.freeze && running.freeze(f) };
})();
