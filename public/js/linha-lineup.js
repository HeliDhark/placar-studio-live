(function () {
  'use strict';

  // Escalação do Modelo Linha (tela cheia, conceitos aprovados): uma tela por linha do esquema (goleiro, defesa, meio,
  // ataque) com as fotos, depois o técnico, depois a lista com o campo. Cartões deste jogo e a luva do goleiro.

  // ---- Regras puras (testadas) ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const ROLES = { GK: ['GOLEIRO', 'GOL'], DF: ['DEFENSOR', 'DEF'], MF: ['MEIO-CAMPO', 'MEI'], FW: ['ATACANTE', 'ATA'] };

  // Rótulo da tela de cada linha: 1ª goleiro, 2ª defesa, a última (da 3ª em diante) ataque, as outras meio-campo.
  const stepLabel = (index, count) => (index === 0 ? 'GOLEIRO' : index === 1 ? 'DEFESA' : index === count - 1 ? 'ATAQUE' : 'MEIO-CAMPO');

  // Cartões do jogo para um jogador: pelo id do Banco; sem ele, pelo número (e pelo nome, quando o cartão tem nome).
  // Começo da partida atual no mesmo jogo do painel: a última troca de período que abre partida (sai do pré-jogo,
  // aquecimento ou fim de jogo, ou volta ao pré-jogo/aquecimento). Cartões de antes são de outra partida.
  const OPENING = ['PRE_GAME', 'WARMUP', 'FINISHED'];
  function matchStart(events, gameId) {
    return (events || []).filter(event => event.type === 'period' && event.gameId === gameId && (OPENING.includes((event.data || {}).from) || ['PRE_GAME', 'WARMUP'].includes((event.data || {}).to)))
      .reduce((last, event) => Math.max(last, Number(event.id) || 0), 0);
  }

  function cardsFor(player, side, events, gameId, since = 0) {
    const mine = (events || []).filter(event => event.type === 'card' && event.gameId === gameId && Number(event.id) > since && (event.data || {}).side === side).map(event => event.data).filter(data => {
      if (data.catalogPlayerId && player.catalogPlayerId) return data.catalogPlayerId === player.catalogPlayerId;
      return Boolean(data.number) && String(data.number) === String(player.number || '') && (!upper(data.name) || upper(data.name) === upper(player.name));
    });
    const yellow = mine.some(data => data.type === 'yellow' || data.type === 'secondYellow');
    const red = mine.some(data => data.type === 'red' || data.type === 'secondYellow');
    return [yellow && 'yellow', red && 'red'].filter(Boolean);
  }

  function linhaLineupSnapshot(game, side, events = [], module = {}) {
    const P = window.Placar;
    const L = window.PlacarLinhaRules;
    const lineup = (game && game.lineups && game.lineups[side]) || {};
    const lines = P.lineupLines(lineup);
    if (!lines.length) return null;
    const base = P.model3LineupSnapshot(game, side, module);
    const raw = (game && game.teams && game.teams[side]) || {};
    const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
    const bg = L.liftBlack(hex(raw.primary) || (side === 'away' ? '#1769d2' : '#e33b2f'));
    const gameId = game && game.id;
    const since = matchStart(events, gameId);
    const person = (item, keeper) => {
      const [role, short] = ROLES[item.position] || ['', ''];
      return { number: String(item.number || ''), name: upper(item.name), role, short, photo: item.photo || '', keeper, cards: cardsFor(item, side, events, gameId, since) };
    };
    const steps = lines.map((line, index) => ({ label: stepLabel(index, lines.length), players: line.map(item => person(item, index === 0)) }));
    // Campo de 930 × 900 do conceito: goleiro a 88% da altura, as outras linhas por igual de 70% a 15%; em cada linha os
    // jogadores espalhados a até 17% um do outro (16% a 84% com cinco).
    const outfield = lines.length - 1;
    const spots = lines.flatMap((line, index) => {
      const y = index === 0 ? 88 : outfield > 1 ? 70 - (index - 1) * (55 / (outfield - 1)) : 42;
      const step = line.length > 1 ? Math.min(17, 68 / (line.length - 1)) : 0;
      return line.map((item, position) => ({ x: Math.round((50 + (position - (line.length - 1) / 2) * step) * 9.3), y: Math.round(y * 9) }));
    });
    const flat = steps.flatMap(step => step.players);
    return {
      team: { name: base.name, abbr: upper(base.abbr), crest: base.crest, bg, color: L.teamTextColor(bg, hex(raw.textColor) || '#ffffff', hex(raw.secondary)) },
      formation: base.formation,
      steps,
      coach: base.coach ? { name: upper(base.coach.name), photo: base.coach.photo || '' } : null,
      pitch: flat.map((item, index) => ({ number: item.number, name: item.name, keeper: item.keeper, cards: item.cards, x: spots[index].x, y: spots[index].y }))
    };
  }

  window.PlacarLinhaLineupRules = { linhaLineupSnapshot, cardsFor, matchStart };
  if (typeof document === 'undefined') return;

  // ---- Desenho: uma tela por vez (linhas, técnico, lista com campo); automático ou com Avançar ----
  const PROGRESS = ['GOLEIRO', 'DEFESA', 'MEIO-CAMPO', 'ATAQUE'];
  const SILHOUETTE = '<svg class="ll-silhouette" viewBox="0 0 300 360" width="300" height="360"><circle cx="150" cy="110" r="78" fill="#d4d4d4"/><path d="M10 360 C16 250 74 205 150 205 C226 205 284 250 290 360 Z" fill="#c4c4c4"/></svg>';
  const GLOVE = '<svg class="ll-glove" width="22" height="26" viewBox="0 0 24 28" fill="#151515"><rect x="5" y="2" width="3.4" height="13" rx="1.7"/><rect x="9" y="0.5" width="3.4" height="14" rx="1.7"/><rect x="13" y="1" width="3.4" height="14" rx="1.7"/><rect x="17" y="3" width="3.4" height="12" rx="1.7"/><rect x="5" y="10" width="15.4" height="12" rx="3"/><rect x="0.5" y="10" width="3.4" height="9" rx="1.7" transform="rotate(-25 2 14)"/><rect x="6" y="22.5" width="13.5" height="5" rx="1.5"/></svg>';
  const FIELD = '<svg width="930" height="900" viewBox="0 0 930 900" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="4"><rect x="40" y="30" width="850" height="840" rx="6"/><circle cx="465" cy="30" r="110"/><rect x="250" y="700" width="430" height="170"/><rect x="365" y="810" width="200" height="60"/><path d="M380 700 A110 110 0 0 1 550 700"/></svg>';
  let box = null;
  let screen = null;
  let queue = [];
  let index = -1;
  let auto = true;
  let done = null;
  let timer = null;
  let leavingUntil = 0;
  // Número da rodada de telas: uma troca pendente de uma rodada antiga (parada ou recomeçada) não mexe na nova.
  let run = 0;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const strips = () => window.PlacarLinhaStrips;

  function image(src, className, parent) {
    const img = make(className, parent, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; } };
    return img;
  }
  const cardIcons = (cards, parent) => cards.forEach(kind => make(`ll-card ll-card-${kind}`, parent, 'span'));

  function head(snap, label, parent) {
    const chain = make('ll-chain ll-head', parent);
    const team = make('ll-pill ll-team', chain);
    team.style.background = snap.team.bg;
    team.style.color = snap.team.color;
    if (snap.team.crest) image(snap.team.crest, 'll-crest', team);
    team.append(snap.team.name);
    make('ll-pill ll-black ll-formation', chain).textContent = snap.formation;
    make('ll-pill ll-grey', chain).textContent = label;
    return chain;
  }

  // Progresso embaixo: o que já passou em preto, a etapa da vez na cor do time, o que falta em cinza.
  function progress(snap, label, parent) {
    const names = [...PROGRESS.filter(name => snap.steps.some(step => step.label === name)), ...(snap.coach ? ['TÉCNICO'] : [])];
    const now = names.indexOf(label);
    const chain = make('ll-chain ll-steps', parent);
    names.forEach((name, position) => {
      const node = make(`ll-pill ${position < now ? 'is-done' : position === now ? 'is-now' : 'is-wait'}`, chain);
      if (position === now) node.style.background = snap.team.bg;
      node.textContent = name;
    });
    return chain;
  }

  function personCard(snap, item, parent, coach) {
    const card = make('ll-photo-card', parent);
    const photo = make('ll-photo', card);
    make('ll-band', photo).style.background = snap.team.bg;
    if (item.photo) image(item.photo, 'll-photo-img', photo);
    else photo.insertAdjacentHTML('beforeend', SILHOUETTE);
    const who = make('ll-chain ll-who', card);
    if (!coach && item.number) make('ll-pill ll-black ll-num', who).textContent = item.number;
    make(`ll-pill ${coach ? 'll-black' : 'll-dark'} ll-name`, who).textContent = item.name;
    if (item.cards && item.cards.length) cardIcons(item.cards, make('ll-pill ll-black ll-cards', who));
    const role = make('ll-role', card);
    if (item.keeper) role.insertAdjacentHTML('beforeend', GLOVE);
    role.append(coach ? 'TÉCNICO' : item.role);
    if (!coach && !item.role) role.remove();
    return card;
  }

  function stepScreen(snap, label, people, coach) {
    const node = make('ll-screen', box);
    const chains = [head(snap, label, node)];
    const row = make(`ll-people${people.length >= 5 ? ' is-5' : ''}`, node);
    const cards = people.map(item => personCard(snap, item, row, coach));
    chains.push(progress(snap, label, node));
    return { node, chains, pieces: cards };
  }

  function listScreen(snap) {
    const node = make('ll-screen', box);
    const list = make('ll-list', node);
    const top = head(snap, 'ESCALAÇÃO', list);
    const rows = snap.steps.flatMap(step => step.players).map(item => {
      const row = make('ll-chain ll-row', list);
      make('ll-pill ll-black ll-num', row).textContent = item.number || '–';
      const name = make('ll-pill ll-pname', row);
      make('', name, 'span').textContent = item.name;
      if (item.cards.length) cardIcons(item.cards, make('ll-row-cards', name, 'span'));
      const role = make('ll-pill ll-light ll-short', row);
      if (item.keeper) role.insertAdjacentHTML('beforeend', GLOVE);
      role.append(item.short);
      return row;
    });
    const chains = [top, ...rows];
    if (snap.coach) {
      const coach = make('ll-chain ll-row ll-coach', list);
      make('ll-pill ll-grey', coach).textContent = 'TÉCNICO';
      make('ll-pill ll-pname', coach).textContent = snap.coach.name;
      chains.push(coach);
    }
    const field = make('ll-field', node);
    field.insertAdjacentHTML('beforeend', FIELD);
    const dots = snap.pitch.map(spot => {
      const player = make('ll-player', field);
      player.style.left = `${spot.x}px`;
      player.style.top = `${spot.y}px`;
      const dot = make('ll-dot', player);
      dot.style.background = snap.team.bg;
      dot.style.color = snap.team.color;
      dot.textContent = spot.number;
      if (spot.keeper) make('ll-glove-badge', dot).insertAdjacentHTML('beforeend', GLOVE);
      if (spot.cards.length) cardIcons(spot.cards, make('ll-dot-cards', dot, 'span'));
      make('ll-label', player).textContent = spot.name;
      return player;
    });
    return { node, chains, pieces: [field, ...dots] };
  }

  // Monta a fila de telas: por time, as linhas, o técnico (se houver) e a lista.
  function buildQueue(snapshots) {
    return snapshots.flatMap(snap => [
      ...snap.steps.map(step => ({ snap, label: step.label, people: step.players })),
      ...(snap.coach ? [{ snap, label: 'TÉCNICO', people: [snap.coach], coach: true }] : []),
      { snap, label: 'LISTA' }
    ]);
  }

  function show(position, wait = 0) {
    index = position;
    const item = queue[position];
    screen = item.label === 'LISTA' ? listScreen(item.snap) : stepScreen(item.snap, item.label, item.people, item.coach);
    screen.label = item.label;
    const entry = Math.max(strips().enterPills(screen.chains, 22, wait, item.label === 'LISTA' ? 40 : 150), strips().revealPills(screen.pieces, wait + 150, item.label === 'LISTA' ? 30 : 90));
    clearTimeout(timer);
    if (auto) timer = setTimeout(advance, entry + (item.label === 'LISTA' ? 8000 : 4000));
  }

  // Próxima tela (o Avançar do painel no manual): a atual apaga e a seguinte entra; depois da última, acaba.
  function advance() {
    if (!box || !screen) return;
    clearTimeout(timer);
    if (index >= queue.length - 1) { stop(true); return; }
    const leaving = screen.node;
    screen = null;
    const time = strips().leavePills(leaving, 6);
    const mine = run;
    setTimeout(() => { leaving.remove(); if (box && mine === run) show(index + 1); }, time);
  }

  function start(snapshots, options = {}, onDone) {
    const layer = window.PlacarLinha && window.PlacarLinha.layer && window.PlacarLinha.layer('screen');
    const list = (snapshots || []).filter(Boolean);
    if (!layer || !list.length || !strips()) { if (onDone) onDone(); return; }
    stop(false);
    auto = options.auto !== false;
    done = onDone || null;
    queue = buildQueue(list);
    box = make('ll-box', layer);
    show(0, Number(options.wait) || 0);
  }

  function stop(animated) {
    clearTimeout(timer);
    run += 1;
    if (!box) return;
    const leaving = box;
    const finish = done;
    box = null;
    screen = null;
    done = null;
    if (animated && strips()) {
      const time = strips().leavePills(leaving, 6);
      leavingUntil = performance.now() + time;
      setTimeout(() => leaving.remove(), time);
    } else leaving.remove();
    if (finish) finish();
  }
  const busy = () => Boolean(box) || performance.now() < leavingUntil;
  if (window.PlacarLinhaStage) window.PlacarLinhaStage.register('lineup', { busy, stop });

  // ---- Módulo de escalação da cena (como o link da escalação do Modelo 3) ----
  let seeded = false;
  let playId = null;
  let advanceId = 0;
  let gameId = null;
  const sidesFor = mode => (mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home']);

  function begin(module, game, state) {
    const stage = window.PlacarLinhaStage;
    if (stage && stage.busy() && stage.owner() !== 'lineup') return;
    const snapshots = sidesFor(module.mode).map(side => linhaLineupSnapshot(game, side, state.events || [], module)).filter(Boolean);
    if (!snapshots.length) return;
    gameId = game.id;
    const barUp = Boolean(window.PlacarLinha && window.PlacarLinha.debug().shown);
    start(snapshots, { auto: module.auto !== false, wait: barUp ? 900 : 0 }, null);
  }

  function update(module = {}, game = null, state = {}, active = false) {
    if (box && (!active || !game || game.id !== gameId)) stop(false);
    // Primeira leitura ou cena em outro modelo: só anota (não toca depois).
    if (!active || !seeded) {
      seeded = true;
      playId = module.playId;
      advanceId = module.advanceId || 0;
      return;
    }
    if (module.enabled !== true || !game) { if (box) stop(false); return; }
    if (module.playId !== playId) {
      playId = module.playId;
      advanceId = module.advanceId || 0;
      if (box) stop(false);
      begin(module, game, state);
      return;
    }
    if ((module.advanceId || 0) !== advanceId) {
      advanceId = module.advanceId || 0;
      if (box && !auto) advance();
    }
  }

  window.PlacarLinhaLineup = { start, advance, stop, busy, update, debug: () => ({ team: box && queue[index] ? queue[index].snap.team.abbr : null, step: box && queue[index] ? queue[index].label : null }) };
})();
