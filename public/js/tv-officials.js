(function () {
  'use strict';

  // Arbitragem do Modelo TV (conceito aprovado): canto inferior esquerdo, cabeçalho "ARBITRAGEM" e uma linha por
  // árbitro com o ícone da função; entra com blocos verde-limão em escada e sai recolhendo para a esquerda.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const ROLES = [['referee', 'whistle'], ['assistant1', 'flag'], ['assistant2', 'flag'], ['fourth', 'board'], ['var', 'var'], ['avar', 'avar']];

  // Linhas da tela: só quem está preenchido; o país vai só no árbitro (os outros aparecem como digitados).
  function officialsRows(game) {
    const officials = (game && game.match && game.match.officials) || {};
    return ROLES.filter(([role]) => text(officials[role])).map(([role, icon]) => ({
      role,
      name: upper(officials[role]),
      suffix: role === 'referee' ? upper(officials.refereeCountry) : '',
      icon
    }));
  }

  window.PlacarTvOfficialsRules = { officialsRows };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const WIDTH = 780;
  const BOTTOM = 990;
  const STAGGER_MS = 70;
  const EXIT_STAGGER_MS = 50;
  const EXIT_PIECE_MS = 450;
  const NAME_ROOM = WIDTH - 22 - 70;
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

  const ICONS = {
    whistle: '<svg width="40" height="30" viewBox="0 0 40 30" fill="none" stroke="#14254f" stroke-width="3"><path d="M4 9h18l10-4v8"/><circle cx="20" cy="17" r="9"/><circle cx="20" cy="17" r="3" fill="#14254f"/></svg>',
    flag: '<svg width="40" height="30" viewBox="0 0 40 30"><rect x="5" y="4" width="30" height="22" fill="none" stroke="#14254f" stroke-width="3"/><rect x="5" y="4" width="15" height="11" fill="#14254f"/><rect x="20" y="15" width="15" height="11" fill="#14254f"/></svg>',
    board: '<svg width="40" height="30" viewBox="0 0 40 30" fill="none" stroke="#14254f" stroke-width="3"><rect x="3" y="3" width="34" height="24"/><path d="M14 8v13M10 17l4 4 4-4M26 22V9M22 13l4-4 4 4"/></svg>',
    var: '<svg width="44" height="30" viewBox="0 0 44 30"><rect x="3" y="3" width="38" height="24" fill="none" stroke="#14254f" stroke-width="3"/><text x="22" y="20" text-anchor="middle" font-family="Segoe UI,Arial" font-weight="800" font-size="13" fill="#14254f">VAR</text></svg>',
    avar: '<svg width="44" height="30" viewBox="0 0 44 30"><rect x="3" y="3" width="38" height="24" fill="none" stroke="#14254f" stroke-width="3"/><text x="22" y="20" text-anchor="middle" font-family="Segoe UI,Arial" font-weight="800" font-size="11" fill="#14254f">AVAR</text></svg>'
  };

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  // Fonte do texto do Modelo 3 (a do pacote, quando carregada); "Segoe UI" de reserva.
  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  let box = null;
  let pieces = [];
  let running = false;
  let leaving = false;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let entryMs = 0;
  let lastRequestId = 0;
  let seeded = false;
  let gameId = null;

  function build(rows) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvo-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    box.style.top = `${BOTTOM - (48 + rows.length * 54)}px`;
    const head = make('tvo-head', box);
    head.textContent = 'ARBITRAGEM';
    const rowNodes = rows.map(row => {
      const node = make(`tvo-row is-${row.role}`, box);
      const label = make('tvo-name', node, 'span');
      label.textContent = row.name;
      if (row.suffix) make('tvo-suffix', label, 'span').textContent = ` - ${row.suffix}`;
      const icon = make(`tvo-icon is-${row.icon}`, node);
      icon.innerHTML = ICONS[row.icon];
      return node;
    });
    pieces = [head, ...rowNodes].map((node, index) => ({ node, block: make('tvo-block', box), icon: node.querySelector('.tvo-icon'), index }));
    fitNames();
    entryMs = (pieces.length - 1) * STAGGER_MS + 900;
  }

  // Nome longo encolhe na largura para não passar por baixo do ícone.
  function fitNames() {
    pieces.forEach(({ node }) => {
      const label = node.querySelector('.tvo-name');
      if (!label) return;
      label.style.transform = '';
      if (label.scrollWidth > NAME_ROOM) label.style.transform = `scaleX(${(NAME_ROOM / label.scrollWidth).toFixed(4)})`;
    });
  }

  // Entrada: um bloco verde-limão por peça varre da esquerda para a direita e revela a peça; o ícone acende depois.
  function applyEntry(ms) {
    pieces.forEach(({ node, block, icon, index }) => {
      const d = index * STAGGER_MS;
      const lead = span(ms, d, d + 500);
      const trail = span(ms, d + 180, d + 680);
      node.style.clipPath = trail >= 1 ? '' : `inset(0 ${((1 - trail) * 100).toFixed(2)}% 0 0)`;
      block.style.top = `${node.offsetTop + (index ? 5 : 4)}px`;
      block.style.left = `${(trail * WIDTH).toFixed(1)}px`;
      block.style.width = `${Math.max(0, (lead - trail) * WIDTH).toFixed(1)}px`;
      block.style.display = lead > 0 && trail < 1 ? 'block' : 'none';
      if (icon) {
        const p = span(ms, d + 600, d + 900);
        icon.style.opacity = String(p);
        icon.style.transform = p >= 1 ? '' : `scale(${(0.6 + 0.4 * p).toFixed(3)})`;
      }
    });
  }

  // Saída: as peças recolhem para a esquerda, de baixo para cima.
  function applyExit(ms) {
    const last = pieces.length - 1;
    pieces.forEach(({ node, block, icon, index }) => {
      const d = (last - index) * EXIT_STAGGER_MS;
      const p = span(ms, d, d + EXIT_PIECE_MS);
      block.style.display = 'none';
      node.style.clipPath = `inset(0 ${(p * 100).toFixed(2)}% 0 0)`;
      if (icon) icon.style.opacity = String(1 - span(ms, d, d + 200));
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

  // Anima uma fase (entrada ou saída) pelo relógio; aba oculta sem requestAnimationFrame: o temporizador fecha.
  function animate(apply, duration, onEnd) {
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      apply(duration);
      onEnd();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= duration) { finish(); return; }
      apply(ms);
      rafId = requestAnimationFrame(tick);
    };
    apply(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, duration + 80);
  }

  function start(game, options = {}) {
    const rows = officialsRows(game);
    stop(false);
    if (!rows.length) return false;
    gameId = game && game.id;
    running = true;
    build(rows);
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { applyEntry(entryMs); hold(); return true; }
    animate(applyEntry, entryMs, hold);
    return true;
  }

  function stop(animated = true) {
    if (!box) { running = false; return; }
    clearHandles();
    if (!animated || leaving) {
      box.remove();
      box = null;
      pieces = [];
      running = false;
      leaving = false;
      return;
    }
    leaving = true;
    running = false;
    const exitMs = (pieces.length - 1) * EXIT_STAGGER_MS + EXIT_PIECE_MS;
    animate(applyExit, exitMs, () => { if (box) box.remove(); box = null; pieces = []; leaving = false; });
  }

  // Pedido do painel (visual.officialsShow). blocked: uma tela cheia do Modelo 3 está no ar (ela tem a vez).
  function update(request = {}, game = null, active = false, options = {}) {
    if (box && (!active || !game || game.id !== gameId)) stop(false);
    if (box && running && options.blocked) stop(false);
    if (!active || !game) { lastRequestId = request.id || lastRequestId; seeded = true; return; }
    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && !options.blocked) start(game, { fixed: true, instant: true });
      return;
    }
    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;
    if (request.action !== 'show') { if (box) stop(true); return; }
    if (options.blocked) return;
    start(game, { seconds: request.seconds, fixed: Boolean(request.fixed) });
  }

  window.PlacarTvOfficials = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    // Quadro fixo da entrada (testes e fotos): a animação em curso para de redesenhar.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; if (box) applyEntry(ms); },
    debug: () => ({ running, leaving, rows: pieces.length - (pieces.length ? 1 : 0), entryMs })
  };
})();
