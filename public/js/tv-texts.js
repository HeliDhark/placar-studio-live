(function () {
  'use strict';

  // Textos do Modelo TV (conceito aprovado): GC de nome (caixa azul com o nome e a faixa escura da segunda linha) e
  // lower third de uso geral (caixa azul do assunto e a faixa escura do texto em até duas linhas). Um de cada vez.

  // ---- Regras puras ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const nameSnapshot = request => ({ name: upper(request && request.name), line: upper(request && request.line) });
  const textSnapshot = request => ({ topic: upper(request && request.topic), body: upper(request && request.body) });

  window.PlacarTvTextsRules = { nameSnapshot, textSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const LEFT = 160;
  const NAME_MIN = 420;
  const NAME_MAX = 1200;
  const TOPIC_WIDTH = 340;
  const TEXT_RIGHT = 1760;
  const EXIT_MS = 300;
  const DURATION = { name: 800, text: 1100 };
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
  const wipe = (node, p) => { node.style.clipPath = p >= 1 ? '' : `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)`; };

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

  // Texto que não cabe na largura: comprime na horizontal.
  function squeeze(label, room) {
    label.style.transform = '';
    if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(4)})`;
  }

  function buildName(snap, root) {
    const nameBox = make('tvt-name', root);
    const nameLabel = make('tvt-label', nameBox, 'span');
    nameLabel.textContent = snap.name;
    const lineBox = snap.line ? make('tvt-line', root) : null;
    const lineLabel = lineBox ? make('tvt-label', lineBox, 'span') : null;
    if (lineLabel) lineLabel.textContent = snap.line;
    // As duas caixas com a mesma largura: a do texto mais comprido, entre 420 e 1200 px.
    const natural = Math.max(nameLabel.scrollWidth + 65, lineLabel ? lineLabel.scrollWidth + 60 : 0);
    const width = Math.max(NAME_MIN, Math.min(NAME_MAX, natural));
    [nameBox, lineBox].filter(Boolean).forEach(box => { box.style.width = `${width}px`; });
    squeeze(nameLabel, width - 65);
    if (lineLabel) squeeze(lineLabel, width - 60);
    return ms => {
      if (lineBox) wipe(lineBox, span(ms, 0, 350));
      wipe(nameBox, span(ms, 200, 600));
      const enter = span(ms, 350, 750);
      nameLabel.style.opacity = String(span(ms, 350, 650));
      nameLabel.style.marginLeft = enter >= 1 ? '' : `${(40 * (1 - enter)).toFixed(1)}px`;
    };
  }

  function buildText(snap, root) {
    const topicBox = snap.topic ? make('tvt-topic', root) : null;
    if (topicBox) make('tvt-label', topicBox, 'span').textContent = snap.topic;
    const bodyLeft = topicBox ? LEFT + TOPIC_WIDTH : LEFT;
    const bodyBox = snap.body ? make('tvt-body', root) : null;
    const bodyLabel = bodyBox ? make('tvt-label', bodyBox, 'span') : null;
    if (bodyBox) {
      bodyBox.style.left = `${bodyLeft}px`;
      bodyBox.style.width = `${TEXT_RIGHT - bodyLeft}px`;
      bodyLabel.textContent = snap.body;
      // Até duas linhas: a fonte desce até caber (mínimo 18 px).
      let size = 24;
      bodyLabel.style.fontSize = `${size}px`;
      while (size > 18 && bodyLabel.scrollHeight > size * 1.2 * 2 + 2) {
        size -= 1;
        bodyLabel.style.fontSize = `${size}px`;
      }
    }
    const block = bodyBox ? make('tvt-block', root) : null;
    const bodyWidth = TEXT_RIGHT - bodyLeft;
    return ms => {
      if (topicBox) wipe(topicBox, span(ms, 0, 400));
      if (!bodyBox) return;
      const lead = span(ms, 300, 800);
      const trail = span(ms, 480, 980);
      wipe(bodyBox, trail);
      block.style.left = `${(bodyLeft + trail * bodyWidth).toFixed(1)}px`;
      block.style.width = `${Math.max(0, (lead - trail) * bodyWidth).toFixed(1)}px`;
      block.style.display = lead > 0 && trail < 1 ? 'block' : 'none';
      bodyLabel.style.opacity = String(span(ms, 800, 1100));
    };
  }

  let box = null;
  let current = null;
  let progress = null;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let seeded = false;
  const lastIds = { name: 0, text: 0 };

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    clearTimeout(exitTimer);
    entryTimer = holdTimer = exitTimer = null;
  }

  // kind: 'name' (GC de nome) ou 'text' (lower third). Um de cada vez: o que estava no ar sai.
  function start(kind, request, options = {}) {
    const snap = kind === 'name' ? nameSnapshot(request) : textSnapshot(request);
    if (kind === 'name' ? !snap.name : !snap.topic && !snap.body) return false;
    stop(false);
    const root = document.getElementById('overlayRoot') || document.body;
    box = make(`tvt-box is-${kind}`, root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    current = kind;
    progress = kind === 'name' ? buildName(snap, box) : buildText(snap, box);
    const duration = DURATION[kind];
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { progress(duration); hold(); return true; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      progress(duration);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= duration) { finish(); return; }
      progress(ms);
      rafId = requestAnimationFrame(tick);
    };
    progress(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, duration + 80);
    return true;
  }

  function stop(animated = true) {
    if (!box) return;
    clearHandles();
    const old = box;
    box = null;
    current = null;
    progress = null;
    if (!animated) { old.remove(); return; }
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(() => old.remove(), EXIT_MS);
  }

  // Pedidos do painel (visual.nameShow e visual.textShow). blocked: uma tela cheia do Modelo 3 está no ar.
  function update(requests = {}, active = false, options = {}) {
    const name = requests.name || {};
    const textReq = requests.text || {};
    if (box && (!active || options.blocked)) stop(false);
    if (!active || !seeded) {
      seeded = true;
      lastIds.name = name.id || 0;
      lastIds.text = textReq.id || 0;
      // Abrir o overlay com um texto fixo já no ar: aparece sem animar.
      if (active && !options.blocked) {
        const open = [['name', name], ['text', textReq]].filter(([, req]) => req.action === 'show' && req.fixed && req.id).sort((a, b) => b[1].id - a[1].id)[0];
        if (open) start(open[0], open[1], { fixed: true, instant: true });
      }
      return;
    }
    // O pedido mais recente vale (um de cada vez).
    [['name', name], ['text', textReq]].sort((a, b) => (a[1].id || 0) - (b[1].id || 0)).forEach(([kind, req]) => {
      if (!req.id || req.id === lastIds[kind]) return;
      lastIds[kind] = req.id;
      if (req.action !== 'show') { if (current === kind) stop(true); return; }
      if (!options.blocked) start(kind, req, { seconds: req.seconds, fixed: Boolean(req.fixed) });
    });
  }

  window.PlacarTvTexts = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    current: () => current,
    // Quadro fixo da entrada (testes e fotos): a animação em curso para de redesenhar.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; if (progress) progress(ms); }
  };
})();
