(function () {
  'use strict';

  // Promo de evento do Modelo TV (inspirada na transmissão): canto superior direito, o logo do evento (imagem
  // enviada pelo painel, sem caixa) e embaixo uma linha grande e uma pequena, brancas com sombra.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const promoSnapshot = request => ({ logo: text(request && request.logo), title: upper(request && request.title), line: upper(request && request.line) });

  window.PlacarTvPromoRules = { promoSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ENTRY_MS = 1000;
  const EXIT_MS = 300;
  const TEXT_ROOM = 360;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1).
  const ease = t => {
    t = clamp01(t);
    if (t === 0 || t === 1) return t;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 30; i += 1) {
      u = (lo + hi) / 2;
      const x = 3 * (1 - u) * (1 - u) * u * 0.42 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  };
  const span = (ms, from, to) => ease((ms - from) / (to - from));

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  function squeeze(label) {
    label.style.transform = '';
    if (label.scrollWidth > TEXT_ROOM) label.style.transform = `scaleX(${(TEXT_ROOM / label.scrollWidth).toFixed(4)})`;
  }

  let box = null;
  let refs = null;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let lastRequestId = 0;
  let seeded = false;

  function build(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvp-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    let logo = null;
    if (snap.logo) {
      logo = make('tvp-logo', box, 'img');
      logo.alt = '';
      logo.onerror = () => { logo.style.visibility = 'hidden'; };
      logo.src = snap.logo;
    }
    const lines = [];
    if (snap.title) lines.push(make('tvp-title', box));
    if (snap.line) lines.push(make('tvp-line', box));
    if (snap.title) make('tvp-label', lines[0], 'span').textContent = snap.title;
    if (snap.line) make('tvp-label', lines[lines.length - 1], 'span').textContent = snap.line;
    // Sem logo, o texto sobe para o lugar dele.
    if (!logo) lines.forEach(node => { node.style.top = `${parseFloat(getComputedStyle(node).top) - 120}px`; });
    lines.forEach(node => squeeze(node.firstChild));
    refs = { logo, lines };
  }

  // Entrada: o logo chega da direita acendendo; a linha grande desliza da direita; a pequena sobe por último.
  function applyEntry(ms) {
    if (!refs) return;
    if (refs.logo) {
      const p = span(ms, 0, 450);
      refs.logo.style.opacity = String(p);
      refs.logo.style.transform = p >= 1 ? '' : `translateX(${(60 * (1 - p)).toFixed(1)}px)`;
    }
    refs.lines.forEach((node, index) => {
      const from = 300 + index * 250;
      const p = span(ms, from, from + 450);
      node.style.opacity = String(p);
      node.style.transform = p >= 1 ? '' : (index === 0 ? `translateX(${(50 * (1 - p)).toFixed(1)}px)` : `translateY(${(14 * (1 - p)).toFixed(1)}px)`);
    });
  }

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    clearTimeout(exitTimer);
    entryTimer = holdTimer = exitTimer = null;
  }

  function start(request, options = {}) {
    const snap = promoSnapshot(request);
    if (!snap.logo && !snap.title && !snap.line) return false;
    stop(false);
    build(snap);
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { applyEntry(ENTRY_MS); hold(); return true; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      applyEntry(ENTRY_MS);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= ENTRY_MS) { finish(); return; }
      applyEntry(ms);
      rafId = requestAnimationFrame(tick);
    };
    applyEntry(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, ENTRY_MS + 80);
    return true;
  }

  function stop(animated = true) {
    if (!box) return;
    clearHandles();
    const old = box;
    box = null;
    refs = null;
    if (!animated) { old.remove(); return; }
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(() => old.remove(), EXIT_MS);
  }

  // Pedido do painel (visual.promoShow). blocked: uma tela cheia do Modelo 3 está no ar.
  // O canto é o mesmo dos próximos jogos: quem entra por último fica (onEnter avisa o outro).
  function update(request = {}, active = false, options = {}) {
    if (box && (!active || options.blocked)) stop(false);
    if (!active || !seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (active && !options.blocked && request.action === 'show' && request.fixed && request.id) start(request, { fixed: true, instant: true });
      return;
    }
    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;
    if (request.action !== 'show') { if (box) stop(true); return; }
    if (!options.blocked && start(request, { seconds: request.seconds, fixed: Boolean(request.fixed) }) && options.onEnter) options.onEnter();
  }

  window.PlacarTvPromo = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; applyEntry(ms); }
  };
})();
