(function () {
  'use strict';

  // GCs do pé da tela do Modelo SporTV (mockup aprovado em 2026-11-29: imagens-sportv/mockups/sportv-gcs.html).
  // Autor copiado da transmissão (D:\2026-11-01 18-10-29.mp4, 33:06): um quadrado é varrido com borda ciano e violeta, o
  // escudo aparece no meio e depois vai para a ponta enquanto a barra estica com o nome. Cartão, substituição (entra,
  // depois sai) e o placar do intervalo/fim têm forma e medida do pacote. Uma faixa por vez, em fila.

  // ---- Regras puras (testadas) ----
  // GC = { key, kind: author|card|sub|stat, side, name, label, card: ''|yellow|red|secondYellow, ins, outs, team, hold }
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const sideOf = side => (side === 'away' ? 'away' : 'home');
  const teamOf = (game, side) => ((game && game.teams) || {})[sideOf(side)] || {};
  const teamName = (game, side) => upper(teamOf(game, side).name) || upper(teamOf(game, side).abbr) || (sideOf(side) === 'home' ? 'CASA' : 'VISITANTE');
  // "95 CARLOS VINÍCIUS"; sem nome: "Nº 95"; sem nada: vazio.
  function playerLine(player) {
    const name = upper(player && player.name);
    const num = text(player && player.number);
    return name ? [num, name].filter(Boolean).join(' ') : num ? `Nº ${num}` : '';
  }
  const gc = (kind, side, extra) => ({ key: kind, kind, side: sideOf(side), name: '', label: '', card: '', hold: 4000, ...extra });
  const author = (game, side, scorer) => (playerLine(scorer) ? [gc('author', side, { key: 'goal', name: playerLine(scorer), label: scorer.ownGoal ? 'GOL CONTRA' : '' })] : []);
  const CARD_LABELS = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  function card(game, side, data) {
    const type = CARD_LABELS[data && data.type] ? data.type : 'yellow';
    const coach = data && data.role === 'coach';
    return gc('card', side, { card: type, label: CARD_LABELS[type], name: coach ? upper(data.name) || 'TÉCNICO' : playerLine(data) || teamName(game, side), hold: 6000 });
  }
  // Até cinco trocas por GC (o pacote vai até cinco).
  function subs(game, item) {
    const pairs = (item && item.pairs) || [];
    const list = [];
    for (let i = 0; i < pairs.length; i += 5) {
      const part = pairs.slice(i, i + 5);
      const ins = part.map(pair => playerLine({ name: pair.inName, number: pair.inNumber })).filter(Boolean);
      const outs = part.map(pair => playerLine({ name: pair.outName, number: pair.outNumber })).filter(Boolean);
      if (ins.length || outs.length) list.push(gc('sub', item.side, { team: teamName(game, item.side), ins, outs, hold: (ins.length && outs.length ? 2 : 1) * 3600 }));
    }
    return list;
  }
  function fromEvent(event, game) {
    const data = (event && event.data) || {};
    switch (event && event.type) {
      case 'goal': return data.scorer ? author(game, data.side, data.scorer) : [];
      case 'scorer': return author(game, data.side, data);
      case 'card': return [card(game, data.side, data)];
      case 'sub': return (data.events || []).flatMap(item => subs(game, item));
      default: return [];
    }
  }

  // Gols com autor de cada lado: a lista do SofaScore manda; sem ela, os acontecimentos (gol anulado tira o último).
  const minuteText = value => { const clean = text(value); return /^\d+(\+\d+)?$/.test(clean) ? `${clean}'` : clean; };
  function scorerLists(game, events) {
    const sides = { home: [], away: [] };
    const feed = game && game.sofascore && Array.isArray(game.sofascore.goalList) ? game.sofascore.goalList : [];
    if (feed.length) feed.forEach(goal => sides[sideOf(goal.side)].push({ player: goal, minute: goal.minute }));
    else {
      (Array.isArray(events) ? events : []).filter(event => event && game && event.gameId === game.id).forEach(event => {
        const data = event.data || {};
        const list = sides[sideOf(data.side)];
        if (event.type === 'goal') list.push({ player: data.scorer || null, minute: event.minute });
        else if (event.type === 'goalCancel') list.pop();
        else if (event.type === 'scorer') { const open = [...list].reverse().find(goal => !goal.player); if (open) open.player = data; }
      });
    }
    const line = goal => (playerLine(goal.player) ? `${playerLine(goal.player)}${goal.player.ownGoal ? ' (CONTRA)' : ''}${minuteText(goal.minute) ? ` ${minuteText(goal.minute)}` : ''}` : '');
    return { home: sides.home.map(line).filter(Boolean), away: sides.away.map(line).filter(Boolean) };
  }
  const MOMENTS = { FIRST_HALF: '1º TEMPO', HALF_TIME: 'INTERVALO', SECOND_HALF: '2º TEMPO', EXTRA_FIRST: 'PRORROGAÇÃO', EXTRA_INTERVAL: 'INTERVALO DA PRORROGAÇÃO', EXTRA_SECOND: 'PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FIM DE JOGO' };
  function resultView(game, events) {
    const match = (game && game.match) || {};
    const P = (typeof window !== 'undefined' && window.Placar) || {};
    const shootout = P.shootoutOutcome ? P.shootoutOutcome(game) : null;
    const done = match.period === 'FINISHED';
    const moment = shootout && done ? `FIM DE JOGO - PÊNALTIS ${shootout.home} X ${shootout.away}` : MOMENTS[match.period] || '';
    const goals = done ? scorerLists(game, events) : { home: [], away: [] };
    const rows = Array.from({ length: Math.min(11, Math.max(goals.home.length, goals.away.length)) }, (_, i) => [goals.home[i] || '', goals.away[i] || '']);
    const score = value => Math.max(0, Math.floor(Number(value) || 0));
    const side = key => ({ name: teamName(game, key), crest: text(teamOf(game, key).crest) });
    return { title: done ? moment : [upper(match.competition), moment].filter(Boolean).join(' - '), rows, home: { ...side('home'), score: score(match.scoreHome) }, away: { ...side('away'), score: score(match.scoreAway) } };
  }
  // Pedido do "Placar embaixo": 'show' (com fixed/seconds), 'hide' ou '' — o primeiro pedido visto só marca a referência
  // (menos o fixo, que volta ao reabrir). Automático no intervalo e no fim.
  function resultStep(memory, request, autoPeriod) {
    const value = request || {};
    const id = Number(value.id) || 0;
    const seconds = Math.max(1, Math.min(120, Number(value.seconds) || 10));
    if (memory === null) return { memory: id, action: value.action === 'show' && value.fixed && id ? 'show' : '', fixed: true, seconds, still: true };
    if (id && id !== memory) return { memory: id, action: value.action === 'show' ? 'show' : 'hide', fixed: Boolean(value.fixed), seconds, still: false };
    if (autoPeriod === 'HALF_TIME' || autoPeriod === 'FINISHED') return { memory, action: 'show', fixed: false, seconds, still: false };
    return { memory, action: '', fixed: false, seconds, still: false };
  }

  window.PlacarSportvGcRules = { playerLine, fromEvent, scorerLists, resultView, resultStep };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const span = (t, a, b) => ease((t - a) / (b - a));
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const box = (node, x, y, w, h) => Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  const wipe = (node, amount) => { node.style.clipPath = amount >= 1 ? '' : `inset(0 ${((1 - Math.max(0, amount)) * 100).toFixed(2)}% 0 0)`; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  function crestImg(parent, src) {
    const img = make('', parent, 'img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    if (!src) { img.style.visibility = 'hidden'; return img; }
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); } else img.style.visibility = 'hidden'; };
    img.src = src;
    return img;
  }
  function squeeze(node, room) {
    node.style.transform = '';
    node.style.transformOrigin = '';
    // Texto maior que a caixa começa na esquerda dela: aperta a partir dali (senão escorre para o lado).
    if (node.scrollWidth > room) { node.style.transformOrigin = '0 50%'; node.style.transform = `scaleX(${(room / node.scrollWidth).toFixed(3)})`; }
  }
  function label(parent, className, value, x, y, w, h, size) {
    const node = make(className, parent);
    box(node, x, y, w, h);
    node.style.lineHeight = `${h}px`;
    if (size) node.style.fontSize = `${size}px`;
    const inner = make('', node, 'span');
    inner.textContent = value;
    squeeze(inner, w);
    // A fonte pode chegar depois: mede de novo.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => squeeze(inner, w));
    return node;
  }

  // Tempos da transmissão (ms): varre o quadrado, segura o escudo, estica a barra com o texto; some rápido.
  const SQ_IN = 360;
  const STRETCH = 900;
  const STRETCH_END = 1350;
  const OUT_MS = 260;
  const SQ = { x: 94, y: 887, w: 129, h: 119 };
  const SHAPES = { author: { x: 96, y: 915, w: 477, h: 88, text: 218 }, card: { x: 93, y: 943, w: 415, h: 83, text: 234 } };

  let root = null;
  let game = null;
  let live = false;
  let queue = [];
  let current = null; // { item, el, start, leaveAt }
  let raf = 0;
  let waitTimer = 0;
  let result = null; // { el, start, until, leaveAt, key }
  let resultMemory = null;
  let resultGame = null;
  let changed = null;
  const sportv = () => window.PlacarSportv;
  const now = () => performance.now();

  function build(item) {
    const node = make(`sptv-gc is-${item.kind}`, root);
    const team = teamOf(game, item.side);
    const shape = item.kind === 'sub'
      ? { x: 94, y: 978 - 90 - 58 * Math.max(item.ins.length, item.outs.length) + 2, w: 478, h: 88, text: 219 }
      : SHAPES[item.kind];
    const el = { node, shape };
    el.bar = make('sptv-gc-bar', node);
    el.flashCyan = make('sptv-gc-cyan', node);
    el.flashViolet = make('sptv-gc-violet', node);
    el.crest = make('sptv-gc-crest', node);
    el.img = crestImg(el.crest, text(team.crest));
    el.text = make('sptv-gc-layer', node);
    const right = shape.x + shape.w - 12;
    const room = right - shape.text;
    if (item.kind === 'author') {
      if (item.label) {
        label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y + 4, room, 52, 39);
        label(el.text, 'sptv-gc-label', item.label, shape.text, shape.y + 50, room, 32, 25);
      } else label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y, room, shape.h, 40);
    } else if (item.kind === 'card') {
      label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y + 2, room, 46, 38);
      const square = make('sptv-gc-card', el.text);
      box(square, 234, 993, item.card === 'secondYellow' ? 36 : 24, 33);
      square.style.background = item.card === 'secondYellow' ? 'linear-gradient(90deg,#f9ff09 50%,#f81414 50%)' : item.card === 'red' ? '#f81414' : '#f9ff09';
      const x = item.card === 'secondYellow' ? 283 : 271;
      label(el.text, 'sptv-gc-label', item.label, x, 989, right - x, 36, 26);
    } else {
      label(el.text, 'sptv-gc-team', item.team, shape.text, shape.y + 4, room, 48, 32);
      el.page = label(el.text, 'sptv-gc-label', '', shape.text, shape.y + 48, room, 32, 25);
      el.rows = Array.from({ length: Math.max(item.ins.length, item.outs.length) }, (_, i) => {
        const row = make('sptv-gc-row', node);
        box(row, shape.x, shape.y + 90 + i * 58, shape.w, 56);
        const name = make('sptv-gc-name', row);
        box(name, 26, 0, 380, 56);
        name.style.lineHeight = '56px';
        name.style.fontSize = '35px';
        const inner = make('', name, 'span');
        const arrow = make('sptv-gc-arrow', row);
        box(arrow, 423, 11, 40, 34);
        return { row, inner, arrow };
      });
      el.pageNow = '';
    }
    return el;
  }

  // Substituição: página "entra" e depois "sai" (as linhas varrem de novo na troca).
  function paintPage(el, item, t) {
    const both = item.ins.length && item.outs.length;
    const swapAt = STRETCH_END + item.hold / 2;
    const page = !item.ins.length || (both && t >= swapAt) ? 'out' : 'in';
    if (el.pageNow !== page) {
      el.pageNow = page;
      el.page.firstChild.textContent = page === 'in' ? 'ENTRA' : 'SAI';
      el.page.style.color = page === 'in' ? '#2dfcff' : '#ff4b57';
      const list = page === 'in' ? item.ins : item.outs;
      el.rows.forEach((row, i) => {
        row.row.style.display = list[i] ? '' : 'none';
        row.inner.textContent = list[i] || '';
        row.arrow.className = `sptv-gc-arrow is-${page}`;
        squeeze(row.inner, 380);
      });
    }
    const from = both && page === 'out' ? swapAt : STRETCH_END - 150;
    el.rows.forEach((row, i) => wipe(row.row, span(t, from + i * 90, from + 380 + i * 90)));
  }

  function frameGc(at) {
    if (!current || !current.el) return;
    const { item, el } = current;
    const s = el.shape;
    const t = at - current.start;
    const morph = span(t, STRETCH, STRETCH_END);
    const mix = (a, b) => a + (b - a) * morph;
    const geo = { x: mix(SQ.x, s.x), y: mix(s.y + s.h - SQ.h + 3, s.y), w: mix(SQ.w, s.w), h: mix(SQ.h, s.h) };
    box(el.bar, geo.x, geo.y, geo.w, geo.h);
    // Varredura do quadrado: a frente violeta, atrás o ciano, atrás o azul-marinho.
    const front = span(t, 0, 200);
    const body = span(t, 110, SQ_IN);
    wipe(el.bar, t < SQ_IN ? body : 1);
    [[el.flashCyan, body, front], [el.flashViolet, Math.max(body, front * 0.9), front]].forEach(([node, from, to]) => {
      const show = t < SQ_IN && to > from;
      node.style.display = show ? '' : 'none';
      if (show) box(node, geo.x + geo.w * from, geo.y, geo.w * (to - from), geo.h);
    });
    // Escudo: no meio do quadrado (inteiro); depois vai para a ponta, maior e cortado pela barra.
    const size = mix(86, s.h * 1.42);
    box(el.crest, geo.x, geo.y, geo.w, geo.h);
    const left = mix((SQ.w - 86) / 2, -s.h * 0.16);
    const top = mix((SQ.h - 86) / 2, (s.h - s.h * 1.42) / 2);
    Object.assign(el.img.style, { width: `${size}px`, height: `${size}px`, left: `${left}px`, top: `${top}px` });
    wipe(el.crest, t < SQ_IN + 120 ? span(t, 160, SQ_IN + 120) : 1);
    el.crest.style.setProperty('--x', '0');
    el.text.style.opacity = String(span(t, STRETCH + 180, STRETCH_END));
    el.text.style.transform = `translateX(${(-28 * (1 - span(t, STRETCH + 120, STRETCH_END + 60))).toFixed(1)}px)`;
    if (item.kind === 'sub') paintPage(el, item, t);
    // Fora: a peça escorre para baixo, rápido.
    if (current.leaveAt === undefined && t >= STRETCH_END + item.hold) current.leaveAt = at;
    if (current.leaveAt !== undefined) {
      const k = span(at - current.leaveAt, 0, OUT_MS);
      const height = 1006 - geo.y;
      el.node.style.clipPath = `inset(${(geo.y + height * k).toFixed(1)}px 0 0 0)`;
      if (k >= 1 || at - current.leaveAt >= OUT_MS) { el.node.remove(); current = null; next(); }
    }
  }

  // Placar do intervalo/fim (pacote: 390–1528): linha dos times, filete ciano, faixa navy; gols e título em cima.
  function buildResult(view) {
    const node = make('sptv-res', root);
    const n = view.rows.length;
    const titleTop = 830 - (n ? 1 + n * 51 : 0);
    const el = { node, title: label(node, 'sptv-res-title', view.title, 551, titleTop, 815, 57), rows: [] };
    view.rows.forEach((row, i) => {
      const line = make('sptv-res-row', node);
      box(line, 551, titleTop + 62 + i * 51, 815, 46);
      label(line, 'sptv-res-goal is-home', row[0], 12, 0, 360, 46);
      label(line, 'sptv-res-goal is-away', row[1], 443, 0, 360, 46);
      make('sptv-res-ball', line).innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="#2dfcff" stroke-width="2"/><path d="M12 7l4.6 3.4-1.8 5.4H9.2L7.4 10.4z" fill="#2dfcff"/></svg>';
      el.rows.push(line);
    });
    el.main = make('sptv-res-main', node);
    box(el.main, 390, 891, 1139, 100);
    ['home', 'away'].forEach(side => {
      const crest = make(`sptv-res-crest is-${side}`, el.main);
      crestImg(crest, view[side].crest);
      label(el.main, `sptv-res-name is-${side}`, view[side].name, side === 'home' ? 124 : 645, 0, 370, 80);
      el[side] = label(el.main, `sptv-res-score is-${side}`, String(view[side].score), side === 'home' ? 508 : 585, 0, side === 'home' ? 43 : 44, 78);
    });
    label(el.main, 'sptv-res-x', 'X', 551, 0, 34, 78);
    make('sptv-res-cyan', el.main);
    make('sptv-res-navy', el.main);
    return el;
  }
  function frameResult(at) {
    if (!result) return;
    const t = at - result.start;
    const { el } = result;
    if (result.until && at >= result.until && result.leaveAt === undefined) result.leaveAt = at;
    const out = result.leaveAt === undefined ? 0 : span(at - result.leaveAt, 0, 380);
    // Abre do meio para os lados; título e gols sobem depois. Sai fechando.
    const side = ((1 - Math.min(span(t, 0, 500), 1 - out)) * 50).toFixed(2);
    el.main.style.clipPath = `inset(0 ${side}% 0 ${side}%)`;
    const up = (node, a, b) => { node.style.clipPath = `inset(${((1 - Math.min(span(t, a, b), 1 - out)) * 100).toFixed(2)}% 0 0 0)`; };
    const count = el.rows.length;
    el.rows.forEach((row, i) => up(row, 420 + (count - 1 - i) * 90, 700 + (count - 1 - i) * 90));
    up(el.title, 450 + count * 90, 800 + count * 90);
    if (result.leaveAt !== undefined && at - result.leaveAt >= 380) { el.node.remove(); result = null; if (changed) changed(); next(); }
  }

  function loop() {
    cancelAnimationFrame(raf);
    const step = at => {
      frameGc(at);
      frameResult(at);
      if (current && current.item.kind === 'stat' && sportv() && !sportv().debug().stat) { current = null; next(); }
      if (current || result) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  // Uma por vez; espera a entrada, o gol e o placar do intervalo/fim.
  function next() {
    clearTimeout(waitTimer);
    if (current || !queue.length || !root) return;
    const dbg = sportv() ? sportv().debug() : null;
    if (!live || result || !dbg || dbg.phase !== 'shown' || dbg.goal) { if (live) waitTimer = setTimeout(next, 200); return; }
    const item = queue.shift();
    if (item.kind === 'stat') { current = { item, el: null, start: now() }; sportv().showStat(item.view, item.seconds, item.fixed); }
    else current = { item, el: build(item), start: now() };
    loop();
  }
  function dismiss() {
    if (!current) return;
    if (current.item.kind === 'stat') { if (sportv()) sportv().hideStat(); } else if (current.leaveAt === undefined) current.leaveAt = now();
    loop();
  }

  window.PlacarSportvGcs = {
    mount(target) { if (target && root !== target) { root = target; root.textContent = ''; } },
    setGame(value) { game = value; },
    setLive(value) {
      const was = live;
      live = Boolean(value);
      if (!live && was) dismiss();
      if (live) next();
    },
    play(item) {
      if (!item) return;
      // Um lance novo tira a estatística fixa do caminho.
      queue.push(item);
      if (current && current.item.kind === 'stat' && item.kind !== 'stat') dismiss();
      next();
    },
    stat(view, seconds, fixed) {
      queue = queue.filter(item => item.kind !== 'stat');
      if (current && current.item.kind === 'stat') dismiss();
      if (view) { queue.push({ key: 'stat', kind: 'stat', view, seconds, fixed }); next(); }
    },
    drop(key) {
      queue = queue.filter(item => item.key !== key);
      if (current && current.item.key === key) dismiss();
    },
    // Placar embaixo: pedido do painel e automático no intervalo e no fim de jogo.
    result(request, value, events, options = {}) {
      changed = options.onChange || changed;
      if (!value || !options.active) { if (result) { result.el.node.remove(); result = null; } resultMemory = Number((request || {}).id) || 0; return; }
      if (result && resultGame !== value.id) { result.el.node.remove(); result = null; }
      const step = resultStep(resultMemory, request, options.autoPeriod);
      resultMemory = step.memory;
      if (step.action === 'hide') { if (result && result.leaveAt === undefined) { result.leaveAt = now(); loop(); } return; }
      const view = resultView(value, events);
      const key = JSON.stringify(view);
      if (step.action === 'show') {
        if (result) result.el.node.remove();
        dismiss();
        resultGame = value.id;
        const start = now() - (step.still ? 5000 : 0);
        result = { el: buildResult(view), start, until: step.fixed ? 0 : start + step.seconds * 1000, key };
        loop();
      } else if (result && result.key !== key && result.leaveAt === undefined) {
        // Correção com ele no ar (placar, autor): redesenha parado.
        result.el.node.remove();
        result.el = buildResult(view);
        result.key = key;
        result.start = now() - 5000;
        loop();
      }
    },
    resultBusy: () => Boolean(result),
    clear() {
      clearTimeout(waitTimer);
      queue = [];
      live = false;
      if (current && current.el) current.el.node.remove();
      current = null;
      if (result) { result.el.node.remove(); result = null; }
    },
    debug: () => ({ showing: current ? current.item.key : null, queue: queue.length, live, result: Boolean(result) })
  };
})();
