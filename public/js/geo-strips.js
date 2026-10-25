(function () {
  'use strict';

  // Faixas do Modelo Geométrico no canto de baixo (arte do usuário "GOL PARTE 1/2"): barras do time sobem, a primeira
  // (preta) sobe mais e estica para a direita com o texto de cima, entram a foto e o texto grande. Gol, cartão,
  // substituição e VAR, pela central de acontecimentos; uma por vez, em fila.

  // ---- Regras puras (testadas) ----
  // Strip = { key, kind: goal|card|sub|var, colors: [preto, cor], top, line, lines: [{ dir: in|out, text }], card, photo,
  //           hold (ms), sticky?, clear? }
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
  const teamName = (game, side) => upper(teamOf(game, side).name) || upper(teamOf(game, side).abbr) || (sideOf(side) === 'home' ? 'CASA' : 'VISITANTE');
  const playerName = (player, game, side) => upper(player && player.name) || (player && player.number ? `Nº ${player.number}` : teamName(game, side));
  const photoOf = (game, context, side, player) => (window.Placar && window.Placar.scorerPhoto ? window.Placar.scorerPhoto(game, context.catalog, sideOf(side), player || {}) : '') || '';
  const withMinute = (text, minute) => `${text} ${minute || ''}`.trim();

  function base(kind, game, side, extra) {
    return { key: kind, kind, colors: teamColors(teamOf(game, side)), top: teamName(game, side), line: '', lines: [], card: '', photo: '', hold: 6000, ...extra };
  }

  function goalStrip(game, side, scorer, minute, context) {
    return base('goal', game, side, { line: withMinute(playerName(scorer, game, side), minute), photo: photoOf(game, context, side, scorer) });
  }

  function cardStrip(game, side, card, minute, context) {
    return base('card', game, side, { line: withMinute(playerName(card, game, side), minute), card: card.type === 'yellow' ? 'yellow' : 'red', photo: photoOf(game, context, side, card) });
  }

  function subStrips(game, item, minute, context) {
    return (item.pairs || []).map(pair => base('sub', game, item.side, {
      top: withMinute(`${teamName(game, item.side)} · SUBSTITUIÇÃO`, minute),
      lines: [{ dir: 'in', text: playerName({ name: pair.inName, number: pair.inNumber }, game, item.side) }, { dir: 'out', text: playerName({ name: pair.outName, number: pair.outNumber }, game, item.side) }],
      hold: 7000 // sem foto (pedido do usuário): as duas linhas usam a faixa toda
    }));
  }

  function varStrips(game, data, minute, context) {
    if (data.phase === 'clear') return [{ key: 'varClear', clear: true, hold: 0 }];
    const side = data.side === 'home' || data.side === 'away' ? data.side : '';
    const top = side ? `VAR · ${teamName(game, side)}` : 'VAR';
    const P = window.Placar || {};
    if (data.phase === 'check') {
      const kinds = P.VAR_KINDS || { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
      const line = upper(data.motive) ? `CHECANDO ${upper(data.motive)}` : kinds[data.kind] || kinds.check;
      return [{ ...base('var', game, side, { top, line, hold: 0, sticky: true }), key: 'varCheck', colors: ['#000000', VAR_GREY] }];
    }
    const decisions = P.VAR_DECISIONS || {};
    const strips = [{ ...base('var', game, side, { top, line: upper(data.decisionText) || decisions[data.decision] || 'DECISÃO DO VAR', hold: 5000 }), key: 'varDecision', colors: ['#000000', VAR_GREY] }];
    const chained = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && side && data.name) strips.push(cardStrip(game, side, { type: chained, number: data.number, name: data.name }, minute, context));
    return strips;
  }

  function fromEvent(event, game, context = {}) {
    const data = (event && event.data) || {};
    const minute = (event && event.minute) || '';
    switch (event && event.type) {
      case 'goal': return data.scorer ? [goalStrip(game, data.side, data.scorer, minute, context)] : [];
      case 'scorer': return [goalStrip(game, data.side, data, minute, context)];
      case 'card': return [cardStrip(game, data.side, data, minute, context)];
      case 'sub': return (data.events || []).flatMap(item => subStrips(game, item, minute, context));
      case 'var': return varStrips(game, data, minute, context);
      default: return [];
    }
  }

  window.PlacarGeoStripRules = { fromEvent, teamColors };
  if (typeof document === 'undefined') return;

  // ---- Desenho (px de tela, como no SVG do gol) ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const X = 60.3;
  const W = 47.75;
  const COUNT = 16;
  const TOP = 940.6;
  const H = 139.4;
  const BAR = 895.8;
  const LONG = 764.5; // até o fim da última barra (x 824,8)
  const PHOTO = { left: 630.2, top: 667, width: 287, height: 413 };
  const IN = 2000;
  const OUT = 700;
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
    node.getAnimations().forEach(animation => animation.cancel());
    const animation = node.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
    Object.assign(node.style, end);
    animation.finished.then(() => { Object.assign(node.style, end); animation.cancel(); }).catch(() => {});
  }
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  // Texto que diminui para caber (a letra continua centrada na mesma altura).
  function fit(node, size, top, width) {
    node.style.fontSize = `${size}px`;
    const real = Math.min(size, size * width / (node.offsetWidth || 1));
    node.style.fontSize = `${real}px`;
    node.style.top = `${top + (size - real) / 2}px`;
  }

  function build(strip) {
    // Cor do time clara (ex.: branco): barras preto/branco; o texto por cima ganha contorno preto para aparecer.
    const box = make(`gs-strip is-${strip.kind}${light(strip.colors[1]) > 0.6 ? ' is-light' : ''}`, stage);
    const lead = make('gs-lead', box);
    const bars = [];
    for (let index = 1; index < COUNT; index += 1) {
      const bar = make('gs-bar', box);
      bar.style.left = `${X + index * W}px`;
      bar.style.background = strip.colors[index % 2];
      bars.push(bar);
    }
    const top = make('gs-top', box);
    const topText = make('gs-top-text', top, 'span');
    topText.textContent = strip.top;
    let photo = null;
    if (strip.photo) {
      photo = make('gs-photo', box, 'img');
      photo.src = imageUrl(strip.photo);
      photo.onerror = () => { photo.style.display = 'none'; };
    }
    const body = make('gs-body', box);
    const room = (strip.photo ? PHOTO.left + 20 : X + LONG) - X;
    body.style.width = `${room}px`;
    if (strip.lines.length) {
      strip.lines.forEach((item, index) => {
        const arrow = make(`gs-arrow is-${item.dir}`, body, 'span');
        arrow.textContent = item.dir === 'in' ? '▲' : '▼';
        arrow.style.top = `${17 + index * 58}px`;
        const text = make('gs-text is-small', body, 'span');
        text.textContent = item.text;
        fit(text, 54.55, 17.64 + index * 58, room - 104 - 16);
      });
    } else {
      let left = 53.1;
      if (strip.card) { make(`gs-card is-${strip.card}`, body); left += 70; }
      const text = make('gs-text', body, 'span');
      text.style.left = `${left}px`;
      text.textContent = strip.line;
      fit(text, 112.58, 20.89, room - left - 16);
    }
    fit(topText, 48.79, 4.4, LONG - 7.1 - 20 - (strip.photo ? X + LONG - PHOTO.left : 0));
    return { box, lead, bars, top, photo, body };
  }

  // Entrada (~2 s): barras sobem → a primeira sobe mais → estica com o texto de cima → foto e texto grande.
  function enter(parts) {
    once(parts.lead, [{ transform: `translateY(${H}px)` }, { transform: 'translateY(0)' }], 350, 0, { transform: 'translateY(0)' });
    parts.bars.forEach((bar, index) => once(bar, [{ transform: `translateY(${H}px)` }, { transform: 'translateY(0)' }], 350, (index + 1) * 30, { transform: 'translateY(0)' }));
    once(parts.lead, [{ top: `${TOP}px`, width: `${W}px` }, { top: `${BAR}px`, width: `${W}px`, offset: 0.375 }, { top: `${BAR}px`, width: `${LONG}px` }], 800, 800, { top: `${BAR}px`, width: `${LONG}px` });
    once(parts.top, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }], 500, 1100, { clipPath: 'inset(0 0% 0 0)' });
    if (parts.photo) once(parts.photo, [{ transform: 'translateY(60px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], 400, 1500, { transform: 'translateY(0)', opacity: '1' });
    once(parts.body, [{ transform: 'translateX(-30px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], 400, 1600, { transform: 'translateX(0)', opacity: '1' });
  }

  // Saída (~700 ms): o inverso.
  function leave(parts) {
    once(parts.body, [{ opacity: 1 }, { opacity: 0 }], 200, 0, { opacity: '0' });
    if (parts.photo) once(parts.photo, [{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(60px)', opacity: 0 }], 250, 0, { transform: 'translateY(60px)', opacity: '0' });
    once(parts.top, [{ clipPath: 'inset(0 0% 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], 250, 150, { clipPath: 'inset(0 100% 0 0)' });
    once(parts.lead, [{ top: `${BAR}px`, width: `${LONG}px` }, { top: `${BAR}px`, width: `${W}px`, offset: 0.6 }, { top: `${TOP + H}px`, width: `${W}px` }], 500, 150, { top: `${TOP + H}px`, width: `${W}px` });
    parts.bars.forEach((bar, index) => once(bar, [{ transform: 'translateY(0)' }, { transform: `translateY(${H}px)` }], 250, 400 + (COUNT - index) * 8, { transform: `translateY(${H}px)` }));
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
    // A animação do gol do placar toca primeiro; a faixa espera.
    const placar = window.PlacarGeometrico;
    if (placar && placar.isBusy && placar.isBusy()) { clearTimeout(waitTimer); waitTimer = setTimeout(next, 250); return; }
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
    live = Boolean(value);
    if (live) next();
    else if (current) dismiss();
  }

  function setPosition(x, y) {
    if (stage) stage.style.transform = `translate(${Number(x) || 0}px, ${Number(y) || 0}px)`;
  }

  function clear() {
    clearTimeout(timer);
    queue = [];
    if (current) current.parts.box.remove();
    current = null;
  }

  function attach(node) {
    if (root || !node) return;
    root = node;
    stage = make('gs-stage', root);
  }

  window.PlacarGeoStrips = { attach, play, setLive, setPosition, clear, debug: () => ({ showing: current ? current.strip.key : null, leaving: Boolean(current && current.leaving), queue: queue.length, live }) };
})();
