(function () {
  'use strict';

  // Faixas do Modelo Geométrico coladas embaixo do placar (arte do usuário "MODELO NOVO INFORMAÇÕES"):
  // 1) Bloco branco desce de trás do placar (84,57 × 84,53 px);
  // 2) Escudo (ou bola no gol / "VAR" no VAR) aparece dentro do bloco branco;
  // 3) As 10 barrinhas nas cores do time sobem à direita (252,17 × 84,53 px);
  // 4) A barra preta desliza da esquerda por cima das barrinhas trazendo os textos.
  // Saída: movimento exatamente reverso. Uma por vez, em fila.

  // ---- Regras puras (testadas) ----
  // Strip = { key, kind: goal|card|sub|var, badge: crest|ball|var, crest, abbr, colors: [preto, cor],
  //           top, line, lines: [{ dir: in|out, text }], card: ''|yellow|red|secondYellow, hold (ms), sticky?, clear? }
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  const VAR_GREY = '#737373';
  const light = color => { const n = parseInt(color.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };

  // Barras: preto e a cor do time; cor muito escura → secundária; as duas escuras → cinza escuro.
  function teamColors(team) {
    const primary = hex(team && team.primary) || '#e33b2f';
    const secondary = hex(team && team.secondary);
    if (light(primary) >= 0.12) return ['#000000', primary];
    if (secondary && light(secondary) >= 0.12) return ['#000000', secondary];
    return ['#000000', '#363636'];
  }

  const sideOf = side => (side === 'away' ? 'away' : 'home');
  const teamOf = (game, side) => ((game && game.teams) || {})[sideOf(side)] || {};
  const teamAbbr = (game, side) => upper(teamOf(game, side).abbr) || (sideOf(side) === 'home' ? 'CAS' : 'FOR');
  const teamName = (game, side) => upper(teamOf(game, side).name) || teamAbbr(game, side);
  const playerName = (player, game, side) => upper(player && player.name) || (player && player.number ? `Nº ${player.number}` : teamName(game, side));
  const playerWithNumber = (player, game, side) => {
    const name = upper(player && player.name);
    const num = String((player && player.number) || '').trim();
    if (name && num) return `${name} - ${num}`;
    if (name) return name;
    return num ? `Nº ${num}` : teamName(game, side);
  };

  function base(kind, game, side, extra) {
    const team = teamOf(game, side);
    return {
      key: kind, kind, badge: 'crest', crest: String(team.crest || '').trim(), abbr: teamAbbr(game, side),
      colors: teamColors(team), top: '', line: '', lines: [], card: '', hold: 6000, ...extra
    };
  }

  function goalStrip(game, side, scorer) {
    return base('goal', game, side, { badge: 'ball', top: scorer && scorer.ownGoal ? 'GOL CONTRA' : 'AUTOR', line: playerWithNumber(scorer, game, side) });
  }

  const CARD_TITLES = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  function cardStrip(game, side, card) {
    const type = ['yellow', 'red', 'secondYellow'].includes(card && card.type) ? card.type : 'yellow';
    if (card && card.role === 'coach') return base('card', game, side, { top: type === 'yellow' ? 'TÉCNICO ADVERTIDO' : 'TÉCNICO EXPULSO', card: type, line: upper(card.name) || 'TÉCNICO' });
    return base('card', game, side, { top: CARD_TITLES[type], card: type, line: playerWithNumber(card, game, side) });
  }

  function subStrips(game, item) {
    return (item.pairs || []).map(pair => base('sub', game, item.side, {
      top: 'SUBSTITUIÇÃO',
      lines: [
        { dir: 'in', text: playerName({ name: pair.inName, number: pair.inNumber }, game, item.side) },
        { dir: 'out', text: playerName({ name: pair.outName, number: pair.outNumber }, game, item.side) }
      ],
      hold: 7000
    }));
  }

  function varStrips(game, data) {
    if (data.phase === 'clear') return [{ key: 'varClear', clear: true, hold: 0 }];
    const side = data.side === 'home' || data.side === 'away' ? data.side : '';
    const colors = side ? teamColors(teamOf(game, side)) : ['#000000', VAR_GREY];
    const P = window.Placar || {};
    if (data.phase === 'check') {
      const kinds = P.VAR_KINDS || { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
      const top = data.kind === 'monitor' ? 'REVISÃO NO MONITOR' : 'CHECAGEM';
      const line = upper(data.motive) || kinds[data.kind] || kinds.check;
      return [{ ...base('var', game, side || 'home', { badge: 'var', top, line, hold: 0, sticky: true }), key: 'varCheck', colors }];
    }
    const decisions = P.VAR_DECISIONS || {};
    const strips = [{
      ...base('var', game, side || 'home', { badge: 'var', top: 'DECISÃO DO VAR', line: upper(data.decisionText) || decisions[data.decision] || 'DECISÃO DO VAR', hold: 5000 }),
      key: 'varDecision', colors
    }];
    const chained = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && side && data.name) strips.push(cardStrip(game, side, { type: chained, number: data.number, name: data.name }));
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

  window.PlacarGeoStripRules = { fromEvent, teamColors };
  if (typeof document === 'undefined') return;

  // ---- Desenho (px locais dentro do placar / palco; origem da faixa: x 54,13, y 171,9 na tela) ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const LEFT_W = 84.57;
  const RIGHT_W = 252.17;
  const H = 84.53;
  const BAR_COUNT = 10;
  const BAR_W = RIGHT_W / BAR_COUNT;
  const IN = 1350;
  const OUT = 850;
  const BALL_SVG = '<svg viewBox="0 0 44 44" width="46" height="46"><circle cx="22" cy="22" r="20" fill="#fff" stroke="#111" stroke-width="2.5"/><polygon points="22,12 31,18.5 27.6,29 16.4,29 13,18.5" fill="#111"/><path d="M22 12V2M31 18.5l9-3M27.6 29l5.4 8M16.4 29L11 37M13 18.5l-9-3" stroke="#111" stroke-width="2.5"/></svg>';
  const UP_SVG = '<svg viewBox="0 0 20.8 18.2" width="20.8" height="18.2"><polygon points="10.4,0 20.8,18.2 0,18.2" fill="#7ed957"/></svg>';
  const DOWN_SVG = '<svg viewBox="0 0 20.8 18.2" width="20.8" height="18.2"><polygon points="0,0 20.8,0 10.4,18.2" fill="#c42613"/></svg>';
  let root = null;
  let stage = null;
  let live = false;
  let current = null;
  let queue = [];
  let timer = 0;
  let waitTimer = 0;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  // O fim fica no estilo (a animação só cobre o caminho): o navegador do OBS redesenha bem.
  function once(node, frames, duration, delay, end) {
    clearTimeout(node._onceTimer);
    const applyEnd = () => {
      Object.assign(node.style, end);
    };
    node.getAnimations().forEach(animation => animation.cancel());
    const animation = node.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(node._onceTimer);
      applyEnd();
      try { animation.cancel(); } catch {}
    };
    animation.finished.then(done).catch(() => { finished = true; clearTimeout(node._onceTimer); });
    node._onceTimer = setTimeout(done, delay + duration + 50);
    applyEnd();
    return animation;
  }
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  // Texto que diminui para caber na largura disponível (mantendo o centro vertical da altura original).
  function fit(node, size, top, width) {
    node.style.fontSize = `${size}px`;
    const real = Math.min(size, size * width / (node.offsetWidth || 1));
    node.style.fontSize = `${real}px`;
    node.style.top = `${top + (size - real) / 2}px`;
  }

  // Sincroniza a transformação da cena (.geo-scene) para que a faixa acompanhe x/y/escala do placar nas Cenas.
  function syncSceneTransform() {
    if (!root) return;
    const geoScene = document.querySelector('.geo-scene');
    root.style.transform = geoScene && geoScene.style.transform ? geoScene.style.transform : '';
  }

  function build(strip) {
    syncSceneTransform();
    const box = make(`gs-strip is-${strip.kind}`, stage);
    // 1. Bloco branco à esquerda
    const whiteClip = make('gs-white-clip', box);
    const white = make('gs-white', whiteClip);
    const badge = make('gs-badge', white);
    if (strip.badge === 'var') {
      const varLabel = make('gs-var-label', badge, 'span');
      varLabel.textContent = 'VAR';
    } else if (strip.badge === 'ball') {
      const ball = make('gs-ball', badge);
      ball.innerHTML = BALL_SVG;
    } else if (strip.crest) {
      const img = make('gs-crest', badge, 'img');
      img.src = imageUrl(strip.crest);
      img.onerror = () => {
        badge.textContent = '';
        const fallback = make('gs-abbr-fallback', badge, 'span');
        fallback.textContent = strip.abbr || '';
      };
    } else {
      const fallback = make('gs-abbr-fallback', badge, 'span');
      fallback.textContent = strip.abbr || '';
    }

    // 2. Corpo à direita: 10 barrinhas nas cores do time + barra preta por cima
    const right = make('gs-right', box);
    const bars = [];
    for (let index = 0; index < BAR_COUNT; index += 1) {
      const bar = make('gs-bar', right);
      bar.style.left = `${index * BAR_W}px`;
      bar.style.width = `${BAR_W + 0.6}px`;
      bar.style.background = strip.colors[index % 2];
      bars.push(bar);
    }

    const black = make('gs-black', right);
    const topText = make('gs-top-text', black, 'span');
    topText.textContent = strip.top;
    fit(topText, 18.4, 8.2, RIGHT_W - 14);

    if (strip.lines.length) {
      strip.lines.forEach((item, index) => {
        const arrow = make(`gs-arrow is-${item.dir}`, black);
        arrow.style.top = `${31.7 + index * 27}px`;
        arrow.innerHTML = item.dir === 'in' ? UP_SVG : DOWN_SVG;
        const text = make('gs-text is-sub', black, 'span');
        text.style.left = '33.5px';
        text.textContent = item.text;
        fit(text, 18.4, 32.5 + index * 26.5, RIGHT_W - 33.5 - 8);
      });
    } else if (strip.card) {
      let left = 31.8;
      if (strip.card === 'secondYellow') {
        make('gs-card is-yellow is-double-back', black);
        make('gs-card is-red is-double-front', black);
        left = 35.3;
      } else {
        make(`gs-card is-${strip.card}`, black);
      }
      const text = make('gs-text is-card', black, 'span');
      text.style.left = `${left}px`;
      text.textContent = strip.line;
      fit(text, 21.3, 39.2, RIGHT_W - left - 8);
    } else {
      const text = make('gs-text is-main', black, 'span');
      text.style.left = '6px';
      text.textContent = strip.line;
      fit(text, 28.5, 34.5, RIGHT_W - 14);
    }

    return { box, white, badge, bars, black };
  }

  // Entrada (~1,35 s):
  // 1) Bloco branco desce de trás do placar (0..300 ms);
  // 2) Escudo / bola / VAR aparece no bloco branco (250..450 ms);
  // 3) Barrinhas nas cores do time sobem à direita (400..850 ms);
  // 4) Barra preta desliza da esquerda por cima das barrinhas (800..1300 ms).
  function enter(parts) {
    once(parts.white, [{ transform: `translateY(${-H}px)` }, { transform: 'translateY(0)' }], 300, 0, { transform: 'translateY(0)' });
    once(parts.badge, [{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'scale(1)' }], 220, 250, { opacity: '1', transform: 'scale(1)' });
    parts.bars.forEach((bar, index) => once(bar, [{ transform: `translateY(${H}px)` }, { transform: 'translateY(0)' }], 320, 400 + index * 22, { transform: 'translateY(0)' }));
    once(parts.black, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 -2px 0 0)' }], 480, 820, { clipPath: 'inset(0 -2px 0 0)' });
  }

  // Saída (~850 ms): movimento inverso (barra preta recolhe → barrinhas descem → escudo some → bloco branco sobe).
  function leave(parts) {
    once(parts.black, [{ clipPath: 'inset(0 0% 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], 320, 0, { clipPath: 'inset(0 100% 0 0)' });
    parts.bars.forEach((bar, index) => once(bar, [{ transform: 'translateY(0)' }, { transform: `translateY(${H}px)` }], 240, 220 + (BAR_COUNT - 1 - index) * 16, { transform: `translateY(${H}px)` }));
    once(parts.badge, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.86)' }], 180, 480, { opacity: '0', transform: 'scale(0.86)' });
    once(parts.white, [{ transform: 'translateY(0)' }, { transform: `translateY(${-H}px)` }], 260, 560, { transform: `translateY(${-H}px)` });
  }

  function show(strip) {
    const parts = build(strip);
    current = { strip, parts, leaving: false };
    enter(parts);
    if (!strip.sticky) timer = setTimeout(dismiss, IN + strip.hold);
  }

  function dismiss() {
    clearTimeout(timer);
    if (!current || current.leaving) return;
    const done = current;
    done.leaving = true;
    leave(done.parts);
    timer = setTimeout(() => { done.parts.box.remove(); if (current === done) current = null; next(); }, OUT + 50);
  }

  function next() {
    if (current || !live || !queue.length) return;
    // A animação do gol do placar ou placar aberto têm prioridade; a faixa espera o compacto ficar livre.
    const placar = window.PlacarGeometrico;
    const dbg = placar && placar.debug ? placar.debug() : null;
    if ((placar && placar.isBusy && placar.isBusy()) || (dbg && (dbg.open || dbg.phase !== 'idle'))) {
      clearTimeout(waitTimer);
      waitTimer = setTimeout(next, 250);
      return;
    }
    show(queue.shift());
  }

  function play(strip) {
    if (!strip) return;
    if (strip.clear) {
      queue = queue.filter(item => item.key !== 'varCheck');
      if (current && current.strip.key === 'varCheck') dismiss();
      return;
    }
    // Decisão do VAR tira a checagem que estava no ar.
    if (strip.key === 'varDecision' && current && current.strip.key === 'varCheck') dismiss();
    queue.push(strip);
    next();
  }

  function setLive(value) {
    syncSceneTransform();
    live = Boolean(value);
    if (live) next();
    else if (current) dismiss();
  }

  function setPosition(x, y) {
    syncSceneTransform();
    if (stage) stage.style.transform = `translate(${Number(x) || 0}px, ${Number(y) || 0}px)`;
  }

  function clear() {
    clearTimeout(timer);
    clearTimeout(waitTimer);
    queue = [];
    if (current) current.parts.box.remove();
    current = null;
    live = false;
  }

  function attach(node) {
    if (root || !node) return;
    root = node;
    stage = make('gs-stage', root);
  }

  window.PlacarGeoStrips = {
    attach, play, setLive, setPosition, clear,
    debug: () => ({ showing: current ? current.strip.key : null, leaving: Boolean(current && current.leaving), queue: queue.length, live, width: LEFT_W + RIGHT_W, height: H })
  };
})();
