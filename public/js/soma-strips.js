(function () {
  'use strict';

  // Faixas do Modelo Soma (mockup aprovado em 2026-11-08: imagens-soma/mockups/soma-faixas.html). Uma "gaveta" preta
  // abre embaixo da faixa azul, na largura do placar, e o relógio desce junto. Do lado do time: o quadro do escudo
  // (degradê da cor) e, no gol e no cartão, um quadro branco com a bola ou o cartão; o texto cresce para o meio (o
  // visitante espelha). VAR: quadro azul "VAR". Estatística: o número de cada time embaixo do seu lado, o nome no meio
  // e a barra nas cores dos times embaixo. Uma por vez, em fila; espera a entrada e o gol do placar.

  // ---- Regras puras (testadas) ----
  // Strip = { key, kind: goal|card|sub|var|stat, side, tile: crest|var, icon: ''|ball|yellow|red|secondYellow,
  //           label, line, lines: [{ dir: in|out, text }], stat?, hold (ms), sticky?, clear? }
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '');
  const sideOf = side => (side === 'away' ? 'away' : 'home');
  const teamOf = (game, side) => ((game && game.teams) || {})[sideOf(side)] || {};
  const teamName = (game, side) => upper(teamOf(game, side).name) || upper(teamOf(game, side).abbr) || (sideOf(side) === 'home' ? 'CASA' : 'VISITANTE');
  const withNumber = (player, game, side) => {
    const name = upper(player && player.name);
    const num = String((player && player.number) || '').trim();
    if (name && num) return `${name} - ${num}`;
    if (name) return name;
    return num ? `Nº ${num}` : teamName(game, side);
  };
  const plainName = (player, game, side) => upper(player && player.name) || (player && player.number ? `Nº ${player.number}` : teamName(game, side));

  function base(kind, side, extra) {
    return { key: kind, kind, side: sideOf(side), tile: 'crest', icon: '', label: '', line: '', lines: [], hold: 6000, ...extra };
  }
  const goalStrip = (game, side, scorer) => base('goal', side, { icon: 'ball', label: scorer && scorer.ownGoal ? 'GOL CONTRA' : 'AUTOR', line: withNumber(scorer, game, side) });
  const CARD_TITLES = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  function cardStrip(game, side, card) {
    const type = ['yellow', 'red', 'secondYellow'].includes(card && card.type) ? card.type : 'yellow';
    if (card && card.role === 'coach') return base('card', side, { icon: type, label: type === 'yellow' ? 'TÉCNICO ADVERTIDO' : 'TÉCNICO EXPULSO', line: upper(card.name) || 'TÉCNICO' });
    return base('card', side, { icon: type, label: CARD_TITLES[type], line: withNumber(card, game, side) });
  }
  const subStrips = (game, item) => (item.pairs || []).map(pair => base('sub', item.side, {
    lines: [
      { dir: 'in', text: plainName({ name: pair.inName, number: pair.inNumber }, game, item.side) },
      { dir: 'out', text: plainName({ name: pair.outName, number: pair.outNumber }, game, item.side) }
    ],
    hold: 7000
  }));
  function varStrips(game, data) {
    if (data.phase === 'clear') return [{ key: 'varClear', clear: true, hold: 0 }];
    const side = data.side === 'home' || data.side === 'away' ? data.side : 'home';
    const P = (typeof window !== 'undefined' && window.Placar) || {};
    if (data.phase === 'check') {
      const kinds = P.VAR_KINDS || { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
      return [{ ...base('var', side, { tile: 'var', label: data.kind === 'monitor' ? 'REVISÃO NO MONITOR' : 'CHECAGEM', line: upper(data.motive) || kinds[data.kind] || kinds.check, hold: 0, sticky: true }), key: 'varCheck' }];
    }
    const decisions = P.VAR_DECISIONS || {};
    const strips = [{ ...base('var', side, { tile: 'var', label: 'DECISÃO DO VAR', line: upper(data.decisionText) || decisions[data.decision] || 'DECISÃO DO VAR', hold: 5000 }), key: 'varDecision' }];
    const rules = typeof window !== 'undefined' && window.PlacarRules;
    const chained = rules && rules.varChainedCard ? rules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && (data.side === 'home' || data.side === 'away') && data.name) strips.push(cardStrip(game, data.side, { type: chained, number: data.number, name: data.name }));
    return strips;
  }
  function fromEvent(event, game) {
    const data = (event && event.data) || {};
    switch (event && event.type) {
      case 'goal': return data.scorer ? [goalStrip(game, data.side, data.scorer)] : [];
      case 'scorer': return [goalStrip(game, data.side, data)];
      case 'card': return [cardStrip(game, data.side, data)];
      case 'sub': return (data.events || []).flatMap(item => subStrips(game, item));
      case 'var': return varStrips(game, data);
      default: return [];
    }
  }

  // Parte da barra que é do time da casa (0..1): pelos números da estatística ("58%", "12", "1,5"); sem números, meio a meio.
  function statShare(home, away) {
    const num = value => { const n = parseFloat(String(value === undefined || value === null ? '' : value).replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
    const a = num(home);
    const b = num(away);
    return a + b > 0 ? a / (a + b) : 0.5;
  }
  // Cor da barra de cada time: a principal; muito escura (some no preto) → a secundária; as duas escuras → cinza.
  const light = color => { const n = parseInt(color.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  function barColor(team, side) {
    const primary = hex(team && team.primary) || (sideOf(side) === 'away' ? '#1769d2' : '#e33b2f');
    const secondary = hex(team && team.secondary);
    if (light(primary) >= 0.12) return primary;
    if (secondary && light(secondary) >= 0.12) return secondary;
    return '#8a8a8a';
  }
  function statStrip(game, stat, seconds = 7, fixed = false) {
    if (!stat) return null;
    return {
      key: 'stat', kind: 'stat', side: 'home', tile: '', icon: '', label: '', line: '', lines: [],
      stat: { label: upper(stat.label), home: String(stat.home === undefined ? '' : stat.home), away: String(stat.away === undefined ? '' : stat.away), share: statShare(stat.home, stat.away), colors: [barColor(teamOf(game, 'home'), 'home'), barColor(teamOf(game, 'away'), 'away')] },
      hold: Math.max(1, Number(seconds) || 7) * 1000, sticky: Boolean(fixed)
    };
  }

  window.PlacarSomaStripRules = { fromEvent, statStrip, statShare, barColor };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const DH = 64;
  const OPEN_MS = 380;
  const CLOSE_MS = 340;
  const ICON_W = 56;
  const BALL = '<svg viewBox="0 0 44 44" width="40" height="40"><circle cx="22" cy="22" r="20" fill="#fff" stroke="#111" stroke-width="2.5"/><polygon points="22,12 31,18.5 27.6,29 16.4,29 13,18.5" fill="#111"/><path d="M22 12V2M31 18.5l9-3M27.6 29l5.4 8M16.4 29L11 37M13 18.5l-9-3" stroke="#111" stroke-width="2.5"/></svg>';
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  let game = null;
  let live = false;
  let queue = [];
  let current = null; // { strip, node, content, start, leaving, leaveStart }
  let holdTimer = 0;
  let waitTimer = 0;
  let raf = 0;
  const soma = () => window.PlacarSoma;

  // Texto que não cabe: aperta na largura (como o nome no placar).
  function squeeze(node, room) {
    node.style.transform = '';
    const width = node.scrollWidth || node.offsetWidth || 0;
    if (width > room) node.style.transform = `scaleX(${(room / width).toFixed(3)})`;
  }

  function build(strip) {
    const layer = soma() && soma().layer();
    if (!layer) return null;
    const g = soma().geometry();
    const node = make('soma-drawer', layer);
    Object.assign(node.style, { left: `${g.left}px`, top: `${g.top}px`, width: `${g.width}px`, height: '0px' });
    make('soma-drawer-bg', node);
    const content = make('soma-drawer-content', node);
    Object.assign(content.style, { left: '0', top: '0', width: `${g.width}px`, height: `${DH}px` });
    const W = g.width;
    if (strip.kind === 'stat') {
      const s = strip.stat;
      const side = g.crest + g.sig;
      const num = (text, left) => { const n = make('soma-dr-num', content); Object.assign(n.style, { left: `${left}px`, width: `${side}px` }); n.textContent = text; };
      num(s.home, 0);
      num(s.away, W - side);
      const label = make('soma-dr-stat', content);
      Object.assign(label.style, { left: `${side}px`, width: `${W - 2 * side}px` });
      const text = make('', label, 'span');
      text.textContent = s.label;
      squeeze(text, W - 2 * side - 12);
      const bar = (left, width, color) => { const b = make('soma-dr-bar', content); Object.assign(b.style, { left: `${left}px`, width: `${width}px`, background: color }); };
      bar(0, W * s.share, s.colors[0]);
      bar(W * s.share, W * (1 - s.share), s.colors[1]);
      return { node, content };
    }
    const home = strip.side !== 'away';
    const team = (game && game.teams && game.teams[strip.side]) || {};
    const tile = make(`soma-dr-tile${strip.tile === 'var' ? ' is-var' : ''}`, content);
    Object.assign(tile.style, { left: `${home ? 0 : W - g.crest}px`, width: `${g.crest}px` });
    if (strip.tile === 'var') tile.textContent = 'VAR';
    else {
      const R = window.PlacarSomaRules;
      tile.style.background = R ? R.teamGradient(team.primary, strip.side) : '#333';
      const crest = String(team.crest || '').trim();
      if (crest) {
        const img = make('', tile, 'img');
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => { if (/^https?:\/\//i.test(crest) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(crest); } else img.style.visibility = 'hidden'; };
        img.src = crest;
      }
    }
    let used = g.crest;
    if (strip.icon) {
      const icon = make('soma-dr-icon', content);
      icon.style.left = `${home ? g.crest : W - g.crest - ICON_W}px`;
      if (strip.icon === 'ball') icon.innerHTML = BALL;
      else if (strip.icon === 'secondYellow') { make('soma-dr-card is-yellow', icon, 'i'); make('soma-dr-card is-red is-back', icon, 'i'); }
      else make(`soma-dr-card is-${strip.icon}`, icon, 'i');
      used += ICON_W;
    }
    const room = W - used - 44;
    const text = make(`soma-dr-text${home ? '' : ' is-away'}`, content);
    Object.assign(text.style, { left: `${home ? used + 22 : 22}px`, width: `${room}px` });
    if (strip.lines.length) {
      text.style.top = '8px';
      strip.lines.forEach(item => {
        const row = make('soma-dr-sub', text);
        const arrow = item.dir === 'in' ? '<b class="is-in">▲</b>' : '<b class="is-out">▼</b>';
        row.innerHTML = home ? `${arrow} <span></span>` : `<span></span> ${arrow}`;
        const label = row.querySelector('span');
        label.textContent = item.text;
        squeeze(label, room - 30);
      });
    } else {
      make('soma-dr-label', text).textContent = strip.label;
      const wrap = make('', text);
      const line = make('soma-dr-line', wrap, 'span');
      line.textContent = strip.line;
      squeeze(line, room);
    }
    return { node, content };
  }

  // Um quadro: a gaveta abre (altura 0 → 64, o relógio desce junto), o conteúdo aparece; na saída, o contrário.
  function frame(now) {
    cancelAnimationFrame(raf);
    if (!current) { if (soma()) soma().setDrawer(0); return; }
    let open;
    if (current.leaving) open = 1 - ease((now - current.leaveStart) / CLOSE_MS);
    else open = ease((now - current.start) / OPEN_MS);
    const height = DH * open;
    current.node.style.height = `${height.toFixed(2)}px`;
    const fade = current.leaving ? Math.max(0, 1 - (now - current.leaveStart) / (CLOSE_MS * 0.5)) : Math.max(0, Math.min(1, (now - current.start - OPEN_MS * 0.5) / 260));
    current.content.style.opacity = fade.toFixed(3);
    const dx = (1 - fade) * (current.strip.side === 'away' ? 24 : -24);
    current.content.style.transform = current.strip.kind === 'stat' ? '' : `translateX(${dx.toFixed(1)}px)`;
    soma().setDrawer(height);
    if (current.leaving && now - current.leaveStart >= CLOSE_MS) {
      current.node.remove();
      current = null;
      soma().setDrawer(0);
      next();
      return;
    }
    const moving = current.leaving || now - current.start < OPEN_MS + 300;
    if (moving) raf = requestAnimationFrame(frame);
  }

  function show(strip) {
    const parts = build(strip);
    if (!parts) return;
    current = { strip, ...parts, start: performance.now(), leaving: false, leaveStart: 0 };
    frame(performance.now());
    clearTimeout(holdTimer);
    if (!strip.sticky) holdTimer = setTimeout(dismiss, OPEN_MS + strip.hold);
  }

  function dismiss() {
    clearTimeout(holdTimer);
    if (!current || current.leaving) return;
    current.leaving = true;
    current.leaveStart = performance.now();
    frame(performance.now());
  }

  // O placar tem a vez: a gaveta espera a entrada e o gol (onda azul) terminarem.
  function next() {
    clearTimeout(waitTimer);
    if (current || !live || !queue.length || !soma()) return;
    const dbg = soma().debug();
    if (!dbg.shown || dbg.phase !== 'shown' || dbg.goal) { waitTimer = setTimeout(next, 250); return; }
    show(queue.shift());
  }

  function play(strip) {
    if (!strip) return;
    if (strip.clear) {
      queue = queue.filter(item => item.key !== 'varCheck');
      if (current && current.strip.key === 'varCheck') dismiss();
      return;
    }
    // Decisão do VAR tira a checagem; estatística nova troca a que está no ar.
    if (strip.key === 'varDecision' && current && current.strip.key === 'varCheck') dismiss();
    if (strip.key === 'stat') { queue = queue.filter(item => item.key !== 'stat'); if (current && current.strip.key === 'stat') dismiss(); }
    queue.push(strip);
    next();
  }

  // Tira da fila (e do ar) as faixas de um tipo: 'goal' na correção de placar, 'stat' no Retirar.
  function drop(key) {
    queue = queue.filter(item => item.key !== key);
    if (current && current.strip.key === key) dismiss();
  }

  function setLive(value) {
    live = Boolean(value);
    if (live) next();
    else if (current) dismiss();
  }

  function clear() {
    clearTimeout(holdTimer);
    clearTimeout(waitTimer);
    cancelAnimationFrame(raf);
    queue = [];
    if (current) current.node.remove();
    current = null;
    live = false;
    if (soma()) soma().setDrawer(0);
  }

  window.PlacarSomaStrips = {
    setGame: value => { game = value; },
    play, drop, setLive, clear,
    debug: () => ({ showing: current ? current.strip.key : null, leaving: Boolean(current && current.leaving), queue: queue.length, live })
  };
})();
