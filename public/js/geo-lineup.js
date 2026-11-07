(function () {
  'use strict';

  // Escalação do Modelo Geométrico em tela cheia (conceitos aprovados): por time, uma tela por linha do esquema
  // (painéis pretos em degrau com número ou foto, posição, capitão e cartões) e depois a tela do campo
  // (painel do time, campo com os jogadores, lista, técnico e reservas).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const POSITIONS = { GK: ['GOLEIRO', 'GOL'], DF: ['DEFENSOR', 'DEF'], MF: ['MEIO-CAMPO', 'MEI'], FW: ['ATACANTE', 'ATA'] };
  const MARKS = { GOLEIRO: 'GOL', DEFESA: 'DEF', 'MEIO-CAMPO': 'MEI', ATAQUE: 'ATA' };
  // Rótulo da tela de cada linha (regra do Linha): 1ª goleiro, 2ª defesa, a última ataque, as outras meio-campo.
  const stepLabel = (index, count) => (index === 0 ? 'GOLEIRO' : index === 1 ? 'DEFESA' : index === count - 1 ? 'ATAQUE' : 'MEIO-CAMPO');

  function liftBlack(color) {
    if (window.PlacarGeometricoRules && window.PlacarGeometricoRules.liftBlack) return window.PlacarGeometricoRules.liftBlack(color);
    const clean = /^#[0-9a-f]{6}$/i.test(text(color)) ? text(color).toLowerCase() : '';
    return !clean || clean === '#000000' ? '#111111' : clean;
  }

  // Texto sobre a cor do time (número da lista, marcador aceso): escuro em cor clara, branco em cor escura.
  function inkFor(color) {
    const value = parseInt(color.slice(1), 16);
    const light = (0.299 * (value >> 16) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255)) / 255;
    return light > 0.5 ? '#111111' : '#ffffff';
  }

  // Nome dividido: o nome curto da TV em destaque e o resto (primeiros nomes) pequeno em cima.
  function splitName(name) {
    const full = upper(name);
    const last = upper(window.Placar.shortPlayerName(full)) || full;
    const first = full.endsWith(last) ? full.slice(0, full.length - last.length).trim() : '';
    return { first, last };
  }

  function geoLineupSnapshot(game, side, events = [], module = {}) {
    const P = window.Placar;
    const rules = window.PlacarLinhaLineupRules || {};
    const lineup = (game && game.lineups && game.lineups[side]) || {};
    const lines = P.lineupLines(lineup);
    if (!lines.length) return null;
    const base = P.model3LineupSnapshot(game, side, module);
    const raw = (game && game.teams && game.teams[side]) || {};
    const gameId = game && game.id;
    const since = rules.matchStart ? rules.matchStart(events, gameId) : 0;
    const person = item => {
      const [position, short] = POSITIONS[item.position] || ['', ''];
      const { first, last } = splitName(item.name);
      const cards = rules.cardsFor ? rules.cardsFor(item, side, events, gameId, since) : [];
      return { number: text(item.number), first, last, position, short, photo: text(item.photo), captain: Boolean(item.captain), cards };
    };
    const steps = lines.map((line, index) => {
      const label = stepLabel(index, lines.length);
      return { label, mark: MARKS[label], players: line.map(person) };
    });
    // Campo de 640 × 818: goleiro em y 735, as outras linhas por igual de 560 a 165; jogadores espalhados a até 170 px.
    const outfield = lines.length - 1;
    const pitch = lines.flatMap((line, index) => {
      const y = index === 0 ? 735 : Math.round(outfield > 1 ? 560 - (index - 1) * (395 / (outfield - 1)) : 363);
      const step = line.length > 1 ? Math.min(170, 540 / (line.length - 1)) : 0;
      return line.map((item, position) => {
        const who = person(item);
        return { number: who.number, last: who.last, captain: who.captain, cards: who.cards, line: index, x: Math.round(320 + (position - (line.length - 1) / 2) * step), y };
      });
    });
    const list = lines.flat().map(item => ({ number: text(item.number), name: upper(item.name), short: (POSITIONS[item.position] || ['', ''])[1], captain: Boolean(item.captain) }));
    const primary = liftBlack(raw.primary || (side === 'home' ? '#c3281e' : '#006437'));
    return {
      side,
      team: { name: base.name, abbr: upper(base.abbr), crest: text(base.crest), primary, ink: inkFor(primary) },
      formation: base.formation,
      competition: upper(game && game.match && game.match.competition),
      steps,
      pitch,
      list,
      coach: base.coach ? { name: upper(base.coach.name) } : null,
      bench: base.bench.map(item => upper(item.name))
    };
  }

  // Fila de telas: por time, as linhas e depois o campo.
  function lineupQueue(snapshots) {
    return (snapshots || []).filter(Boolean).flatMap(snap => [
      ...snap.steps.map(step => ({ snap, kind: 'step', step })),
      { snap, kind: 'field' }
    ]);
  }

  window.PlacarGeoLineupRules = { geoLineupSnapshot, lineupQueue };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const STEP_ENTRY_MS = 1800;
  const FIELD_ENTRY_MS = 2200;
  const STEP_HOLD_MS = 4000;
  const FIELD_HOLD_MS = 8000;
  const SWAP_MS = 300;
  const EXIT_MS = 380;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1), a mesma da apresentação.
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

  // Desliza saindo de trás de uma borda (recortado na linha de chegada); no fim não sobra transform nem recorte.
  function slide(node, p, axis, sign) {
    const off = ((1 - p) * 100).toFixed(2);
    node.style.opacity = p > 0 ? '1' : '0';
    node.style.transform = p >= 1 ? '' : `translate${axis}(${sign < 0 ? '-' : ''}${off}%)`;
    const clip = { Y: sign < 0 ? `inset(${off}% 0 0 0)` : `inset(0 0 ${off}% 0)`, X: sign < 0 ? `inset(0 0 0 ${off}%)` : `inset(0 ${off}% 0 0)` };
    node.style.clipPath = p >= 1 ? '' : clip[axis];
  }

  // Painel que entra com a faixa na cor do time passando direto (como a apresentação).
  function wipe(panel, curtain, ms, from, fromTop) {
    const lead = span(ms, from, from + 550);
    const trail = span(ms, from + 220, from + 770);
    const hidden = ((1 - lead) * 100).toFixed(2);
    panel.style.opacity = lead > 0 ? '1' : '0';
    panel.style.clipPath = lead >= 1 ? '' : (fromTop ? `inset(0 0 ${hidden}% 0)` : `inset(${hidden}% 0 0 0)`);
    curtain.style.top = fromTop ? `${(trail * 100).toFixed(2)}%` : 'auto';
    curtain.style.bottom = fromTop ? 'auto' : `${(trail * 100).toFixed(2)}%`;
    curtain.style.height = `${(Math.max(0, lead - trail) * 100).toFixed(2)}%`;
  }

  function imageInto(parent, className, src, alt, onFail) {
    const img = make(className, parent, 'img');
    img.alt = alt || '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`;
        return;
      }
      img.remove();
      if (onFail) onFail();
    };
    img.src = src;
    return img;
  }

  function headBox(parent, parts) {
    const box = make('geo-lineup-head', parent);
    parts.filter(Boolean).forEach((part, index) => {
      if (index) make('geo-lineup-dot', box, 'em').textContent = '·';
      make('', box, 'span').textContent = part;
    });
    return box;
  }

  // Texto que encolhe até caber; no mínimo, comprime na largura.
  function fit(node, label, max, min, room) {
    let size = max;
    label.style.transform = '';
    node.style.fontSize = `${size}px`;
    while (size > min && label.scrollWidth > room) {
      size -= 2;
      node.style.fontSize = `${size}px`;
    }
    if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(4)})`;
  }

  const stripe = (color, outsideLeft) => (outsideLeft ? `linear-gradient(90deg, ${color} 50%, #000 50%)` : `linear-gradient(90deg, #000 50%, ${color} 50%)`);

  function cardMarks(parent, cards, className) {
    if (!cards.length) return [];
    const box = make(className, parent);
    return cards.map(kind => make(`is-${kind}`, box, 'i'));
  }

  // Tela de uma linha: título, marcador GOL/DEF/MEI/ATA, escudo e os jogadores em degrau.
  // carry (troca de linha do mesmo time): cabeçalho, marcas e escudo já prontos; o título também, se a zona é a mesma.
  function stepScreen(snap, step, parent, carry = {}) {
    const node = make('geo-lineup-screen is-step', parent);
    node.style.setProperty('--geo-lineup-color', snap.team.primary);
    node.style.setProperty('--geo-lineup-ink', snap.team.ink);
    const head = headBox(node, ['ESCALAÇÃO', snap.team.name, snap.formation]);
    const title = make('geo-lineup-title', node);
    title.textContent = step.label;
    const marks = make('geo-lineup-marks', node);
    ['GOL', 'DEF', 'MEI', 'ATA'].forEach(mark => { make(`geo-lineup-mark${mark === step.mark ? ' is-on' : ''}`, marks).textContent = mark; });
    if (snap.team.crest) imageInto(node, 'geo-lineup-crest', snap.team.crest, snap.team.name);
    const count = step.players.length;
    const width = count > 5 ? (1680 - 4 * (count - 1)) / count : 300;
    const left = 960 - (count * width + (count - 1) * 4) / 2;
    const names = [];
    const cards = step.players.map((who, index) => {
      const up = index % 2 === 0;
      const card = make('geo-lineup-card', node);
      card.style.left = `${(left + index * (width + 4)).toFixed(1)}px`;
      card.style.top = `${up ? 250 : 310}px`;
      card.style.width = `${width.toFixed(1)}px`;
      const panel = make('geo-lineup-panel', card);
      // Com foto: número pequeno em cima e a foto num quadrado embaixo; sem foto (ou foto que não carrega), número grande.
      const num = make('geo-lineup-number', panel);
      num.textContent = who.number || String(who.last || '').charAt(0);
      const big = () => { num.classList.remove('is-small'); num.style.fontSize = `${Math.round(230 * width / 300)}px`; };
      if (who.photo) {
        num.classList.add('is-small');
        num.style.fontSize = `${Math.round(150 * width / 300)}px`;
        imageInto(panel, 'geo-lineup-photo', who.photo, who.last, big);
      } else big();
      const marksIn = [];
      if (who.captain) { const cap = make('geo-lineup-cap', panel); cap.textContent = 'C'; marksIn.push(cap); }
      marksIn.push(...cardMarks(panel, who.cards, 'geo-lineup-cards'));
      const pos = who.position ? make('geo-lineup-pos', panel) : null;
      if (pos) pos.textContent = who.position;
      const curtain = make('geo-lineup-curtain', panel);
      curtain.style.background = snap.team.primary;
      const base = make('geo-lineup-base', card);
      make('geo-lineup-base-line', base);
      make('geo-lineup-base-stripe', base).style.background = stripe(snap.team.primary, up);
      const name = make('geo-lineup-name', card);
      if (who.first) make('geo-lineup-first', name, 'small').textContent = who.first;
      const lastBox = make('geo-lineup-last', name);
      make('', lastBox, 'span').textContent = who.last;
      names.push([lastBox, width - 36]);
      return { panel, curtain, up, base, name, pos, marks: marksIn };
    });
    const refit = () => names.forEach(([box, room]) => fit(box, box.firstChild, 50, 32, room));
    refit();
    const progress = ms => {
      slide(title, carry.sameTitle ? 1 : span(ms, 100, 600), 'X', -1);
      cards.forEach((card, index) => {
        const d = 250 + index * 120;
        wipe(card.panel, card.curtain, ms, d, card.up);
        slide(card.base, span(ms, d + 650, d + 1100), 'Y', -1);
        slide(card.name, span(ms, d + 720, d + 1170), 'Y', -1);
        if (card.pos) slide(card.pos, span(ms, d + 850, d + 1300), 'X', -1);
        card.marks.forEach((mark, k) => {
          const p = span(ms, d + 950 + k * 80, d + 1250 + k * 80);
          mark.style.transform = p >= 1 ? '' : `scale(${p.toFixed(3)})`;
        });
      });
      slide(head, carry.keepHead ? 1 : span(ms, 1200, 1700), 'X', -1);
      slide(marks, carry.keepHead ? 1 : span(ms, 1300, 1800), 'X', 1);
    };
    // A entrada só acaba depois do último jogador (posição, C e cartões dele).
    return { node, title, progress, refit, cards: cards.map(card => card.panel.parentNode), duration: Math.max(STEP_ENTRY_MS, 250 + (count - 1) * 120 + 1410), hold: STEP_HOLD_MS };
  }

  const FIELD_SVG = '<svg width="640" height="818" viewBox="0 0 640 818" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3"><rect x="20" y="20" width="600" height="778"/><line x1="20" y1="409" x2="620" y2="409"/><circle cx="320" cy="409" r="80"/><rect x="150" y="20" width="340" height="130"/><rect x="230" y="20" width="180" height="50"/><rect x="150" y="668" width="340" height="130"/><rect x="230" y="748" width="180" height="50"/></svg>';

  // Tela do campo: painel do time com o esquema, campo com os jogadores, lista, técnico e reservas.
  function fieldScreen(snap, parent) {
    const node = make('geo-lineup-screen is-field', parent);
    node.style.setProperty('--geo-lineup-color', snap.team.primary);
    node.style.setProperty('--geo-lineup-ink', snap.team.ink);
    const head = headBox(node, ['ESCALAÇÃO', snap.competition]);
    const team = make('geo-lineup-team', node);
    if (snap.team.crest) imageInto(team, 'geo-lineup-team-crest', snap.team.crest, snap.team.name);
    const teamName = make('geo-lineup-team-name', team);
    teamName.textContent = snap.team.name;
    make('geo-lineup-team-label', team).textContent = 'ESQUEMA';
    make('geo-lineup-team-formation', team).textContent = snap.formation;
    const curtain = make('geo-lineup-curtain', team);
    curtain.style.background = snap.team.primary;
    const base = make('geo-lineup-team-base', node);
    make('geo-lineup-base-line', base);
    make('geo-lineup-base-stripe', base).style.background = stripe(snap.team.primary, true);
    let coach = null;
    if (snap.coach) {
      coach = make('geo-lineup-coach', node);
      make('', coach, 'small').textContent = 'TÉCNICO';
      make('', coach, 'span').textContent = snap.coach.name;
    }
    const field = make('geo-lineup-field', node);
    field.innerHTML = FIELD_SVG;
    const tokens = snap.pitch.map(spot => {
      const token = make('geo-lineup-token', field);
      token.style.left = `${spot.x}px`;
      token.style.top = `${spot.y - 40}px`;
      const square = make('geo-lineup-token-square', token);
      square.textContent = spot.number || String(spot.last || '').charAt(0); // sem número: a inicial (não fica o quadrado vazio)
      if (spot.captain) make('geo-lineup-token-cap', square, 'span').textContent = 'C';
      cardMarks(square, spot.cards, 'geo-lineup-token-cards');
      make('geo-lineup-token-name', token).textContent = spot.last;
      return { token, line: spot.line };
    });
    const list = make('geo-lineup-list', node);
    const rows = snap.list.map(item => {
      const row = make('geo-lineup-row', list);
      make('geo-lineup-row-number', row).textContent = item.number;
      make('geo-lineup-row-name', row).textContent = item.captain ? `${item.name} (C)` : item.name;
      make('geo-lineup-row-pos', row).textContent = item.short;
      return row;
    });
    let bench = null;
    if (snap.bench.length) {
      bench = make('geo-lineup-bench', node);
      make('', bench, 'small').textContent = 'RESERVAS';
      make('', bench, 'span').textContent = snap.bench.join(' · ');
    }
    // Nome do time: até 2 linhas, a fonte desce até caber.
    const refit = () => {
      let size = 64;
      teamName.style.fontSize = `${size}px`;
      while (size > 36 && teamName.scrollHeight > size * 1.02 * 2 + 2) {
        size -= 2;
        teamName.style.fontSize = `${size}px`;
      }
    };
    refit();
    const progress = ms => {
      wipe(team, curtain, ms, 100, true);
      slide(base, span(ms, 750, 1150), 'Y', -1);
      const drawn = span(ms, 300, 900);
      field.style.opacity = drawn > 0 ? '1' : '0';
      field.style.clipPath = drawn >= 1 ? '' : `inset(${((1 - drawn) * 100).toFixed(2)}% 0 0 0)`;
      tokens.forEach((item, index) => {
        const from = 800 + item.line * 160 + index * 20;
        const p = span(ms, from, from + 450);
        item.token.style.opacity = p > 0 ? '1' : '0';
        item.token.style.transform = p >= 1 ? '' : `translateY(${((1 - p) * 30).toFixed(1)}px) scale(${(0.7 + 0.3 * p).toFixed(3)})`;
      });
      rows.forEach((row, index) => slide(row, span(ms, 700 + index * 55, 1150 + index * 55), 'X', -1));
      if (coach) slide(coach, span(ms, 1400, 1850), 'Y', -1);
      if (bench) slide(bench, span(ms, 1550, 2000), 'Y', -1);
      slide(head, span(ms, 1700, 2200), 'X', -1);
    };
    return { node, progress, refit, duration: FIELD_ENTRY_MS, hold: FIELD_HOLD_MS };
  }

  let stage = null;
  let veil = null;
  let queue = [];
  let index = -1;
  let screen = null;
  let auto = true;
  let done = null;
  let timer = null;
  let entryTimer = null;
  let rafId = 0;
  let run = 0;
  let leavingUntil = 0;

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(timer);
    clearTimeout(entryTimer);
    timer = null;
    entryTimer = null;
  }

  // Mostra a tela da posição: entrada pela curva; o estado final fica no estilo (OBS pode não redesenhar o último
  // quadro); aba oculta sem requestAnimationFrame: o temporizador aplica o fim.
  function show(position, instant = false, carry = {}) {
    index = position;
    const item = queue[position];
    screen = item.kind === 'field' ? fieldScreen(item.snap, stage) : stepScreen(item.snap, item.step, stage, carry);
    screen.label = item.kind === 'field' ? 'CAMPO' : item.step.label;
    if (document.fonts && document.fonts.ready) {
      const mine = screen;
      document.fonts.ready.then(() => { if (screen === mine) mine.refit(); });
    }
    const current = screen;
    const finishEntry = () => {
      if (screen !== current) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      current.progress(current.duration);
      if (auto) timer = setTimeout(advance, current.hold);
    };
    if (instant) { finishEntry(); return; }
    current.progress(0);
    const t0 = now();
    const tick = ts => {
      if (screen !== current) return;
      const ms = (ts || now()) - t0;
      if (ms >= current.duration) { clearTimeout(entryTimer); finishEntry(); return; }
      current.progress(ms);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finishEntry, current.duration + 80);
  }

  // Próxima tela (o Avançar do painel no manual): a atual apaga e a seguinte entra; depois da última, sai.
  function advance() {
    if (!stage || !screen) return;
    clearHandles();
    if (index >= queue.length - 1) { stop(true); return; }
    const leavingScreen = screen;
    const leaving = screen.node;
    screen = null;
    const from = queue[index];
    const to = queue[index + 1];
    // Outra linha do mesmo time: só os jogadores (e o título, se a zona muda) apagam; o resto fica e não refaz a entrada.
    const sameTeam = from.kind === 'step' && to.kind === 'step' && from.snap === to.snap;
    const carry = sameTeam ? { keepHead: true, sameTitle: from.step.label === to.step.label } : {};
    const fading = sameTeam ? [...leavingScreen.cards, ...(carry.sameTitle ? [] : [leavingScreen.title])] : [leaving];
    fading.forEach(node => { node.style.transition = `opacity ${SWAP_MS}ms ease-in`; node.style.opacity = '0'; });
    const mine = run;
    timer = setTimeout(() => { leaving.remove(); if (stage && mine === run) show(index + 1, false, carry); }, SWAP_MS);
  }

  function start(snapshots, options = {}, onDone) {
    stop(false);
    queue = lineupQueue(snapshots);
    if (!queue.length) { if (onDone) onDone(); return; }
    // Uma tela cheia por vez no Geométrico: a apresentação e a tabela cheia saem.
    if (window.PlacarGeoIntro && window.PlacarGeoIntro.busy()) window.PlacarGeoIntro.stop(false);
    if (window.PlacarGeoTable && window.PlacarGeoTable.busy() && (!window.PlacarGeoTable.kind || window.PlacarGeoTable.kind() === 'full')) window.PlacarGeoTable.stop(false);
    auto = options.auto !== false;
    done = onDone || null;
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-lineup-stage', root);
    veil = make('geo-lineup-veil', stage);
    if (!options.instant) {
      veil.style.opacity = '0';
      veil.getBoundingClientRect();
      veil.style.transition = 'opacity 300ms linear';
      veil.style.opacity = '1';
    }
    show(0, Boolean(options.instant));
  }

  function stop(animated) {
    clearHandles();
    run += 1;
    const leaving = stage;
    const finish = done;
    stage = null;
    veil = null;
    screen = null;
    queue = [];
    done = null;
    if (!leaving) return;
    if (animated) {
      leaving.style.transition = `opacity ${EXIT_MS}ms ease-in`;
      leaving.style.opacity = '0';
      leavingUntil = now() + EXIT_MS;
      // O fim só vem quando a tela já saiu da página (senão o placar volta escondido no meio da entrada).
      setTimeout(() => { leaving.remove(); if (finish) finish(); }, EXIT_MS);
      return;
    }
    leaving.remove();
    if (finish) finish();
  }

  const busy = () => Boolean(stage);

  // ---- Módulo de escalação da cena (o mesmo do Modelo Linha) ----
  let seeded = false;
  let playId = null;
  let advanceId = 0;
  let gameId = null;
  const sidesFor = mode => (mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home']);

  function update(module = {}, game = null, state = {}, active = false, onDone = null) {
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    // Primeira leitura ou cena em outro modelo: só anota (não toca depois).
    if (!active || !seeded) {
      seeded = true;
      playId = module.playId;
      advanceId = module.advanceId || 0;
      return;
    }
    if (module.enabled !== true || !game) { if (stage) stop(false); return; }
    if (module.playId !== playId) {
      playId = module.playId;
      advanceId = module.advanceId || 0;
      const snapshots = sidesFor(module.mode).map(side => geoLineupSnapshot(game, side, state.events || [], module)).filter(Boolean);
      if (!snapshots.length) { if (stage) stop(false); return; }
      gameId = game.id;
      start(snapshots, { auto: module.auto !== false }, onDone);
      return;
    }
    if ((module.advanceId || 0) !== advanceId) {
      advanceId = module.advanceId || 0;
      if (stage && !auto) advance();
    }
  }

  window.PlacarGeoLineup = {
    start,
    advance,
    stop,
    busy,
    leaving: () => now() < leavingUntil,
    update,
    // Quadro fixo da entrada (testes e fotos): a animação em curso para de redesenhar.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; if (screen) screen.progress(ms); },
    debug: () => ({ running: Boolean(stage), index, screen: screen ? screen.label : null, team: queue[index] ? queue[index].snap.team.abbr : null, total: queue.length, duration: screen ? screen.duration : 0 })
  };
})();
