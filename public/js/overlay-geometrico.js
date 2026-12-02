(function () {
  'use strict';

  // Modelo Geométrico (arte do usuário): quadro preto com os números e a linha branca no meio, blocos pretos com a
  // sigla e a faixa metade cor do time, caixa branca do relógio embaixo. Entrada com os escudos (contornos nas cores do
  // time), placar aberto pelo botão (nomes completos, escudos nas pontas e o campeonato).

  // ---- Regras puras (testadas) ----
  const PERIODS = { FIRST_HALF: '1T', SECOND_HALF: '2T', EXTRA_FIRST: '1P', EXTRA_SECOND: '2P' };
  const CONTEXT = { PRE_GAME: 'PRÉ-JOGO', WARMUP: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', REG_END: 'FIM 2T', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', EXTRA_END: 'FIM PR', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');

  // Contornos do escudo: principal e secundária (secundária ausente ou parecida → principal escurecida).
  const ringColors = (primary, secondary) => window.PlacarLinhaRules.goalColors(primary, secondary);

  // Placar de dois ou três dígitos: o número diminui para caber na metade do quadro (a forma nunca muda).
  const digitScale = score => (String(Math.max(0, Math.floor(Number(score) || 0))).length >= 3 ? 0.45 : String(Math.max(0, Math.floor(Number(score) || 0))).length === 2 ? 0.62 : 1);

  // Relógio "Corrido — 90 minutos": só o tempo; "Por tempo — 45 minutos": o período antes ("1T 21:09").
  function clockLabel(match, now) {
    const P = window.Placar;
    const clock = match.clock || {};
    const continuous = P.clockDisplayMode(clock) !== 'period';
    // Jogo paralisado/suspenso/adiado/cancelado: a palavra na caixa do relógio, sem acréscimo.
    if (match.halt) return { text: match.halt, added: '', continuous };
    const singleHalf = Number(match.halves) === 1;
    if (!PERIODS[match.period]) return { text: (singleHalf && match.period === 'REG_END') ? 'FIM TEMPO' : (CONTEXT[match.period] || 'PRÉ-JOGO'), added: '', continuous };
    const added = Math.max(0, Math.floor(Number(match.additionalTime) || 0));
    const time = P.formatClock(P.displayClockSeconds(match.period, clock, now, P.matchDurations(match)), clock);
    return { text: (continuous || (singleHalf && match.period === 'FIRST_HALF')) ? time : `${PERIODS[match.period]} ${time}`, added: added ? `+${added}` : '', continuous: continuous || (singleHalf && match.period === 'FIRST_HALF') };
  }

  function geoSnapshot(game, now = Date.now()) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const L = window.PlacarLinhaRules;
    const team = side => {
      const value = teams[side] || {};
      const abbr = upper(value.abbr) || (side === 'home' ? 'CAS' : 'FOR');
      const primary = hex(value.primary) || (side === 'home' ? '#e33b2f' : '#1769d2');
      const P = window.Placar;
      const stripColors = P.geoStripColors ? P.geoStripColors({ ...value, primary }) : [L.liftBlack(primary)];
      const paint = P.geoStripPaint ? P.geoStripPaint(stripColors, 0, 100, side === 'away') : L.liftBlack(primary);
      return { abbr, name: upper(value.name) || abbr, crest: value.crest || '', strip: L.liftBlack(primary), stripPaint: paint.includes('%') ? `linear-gradient(90deg, ${paint})` : paint, ring: ringColors(primary, hex(value.secondary)), reds: Math.max(0, Math.min(5, Math.floor(Number(value.redCards) || 0))) };
    };
    const score = value => Math.max(0, Math.floor(Number(value) || 0));
    // Decidido nos pênaltis (aprovado: opção A): "PÊN. 4 × 3" na caixa do relógio e quem caiu apagado.
    const shootout = window.Placar.shootoutOutcome ? window.Placar.shootoutOutcome(game) : null;
    const clock = shootout && !match.halt ? { text: `PÊN. ${shootout.home} × ${shootout.away}`, added: '', continuous: true } : clockLabel(match, now);
    return { gameId: (game && game.id) || null, home: team('home'), away: team('away'), homeScore: score(match.scoreHome), awayScore: score(match.scoreAway), clock, competition: upper(match.competition), lose: shootout ? shootout.lose : '' };
  }

  window.PlacarGeometricoRules = { geoSnapshot, digitScale, ringColors, clockLabel };
  if (typeof document === 'undefined') return;

  // ---- Desenho (tamanho novo; px da arte × 4/3; origem: canto do bloco da casa em x, topo do quadro em y) ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const SVG = 'http://www.w3.org/2000/svg';
  const BLOCK = 84.57;
  const SQUARE = 167.6;
  const HALF = SQUARE / 2;
  const CLOCK_H = 31.76;
  const OPEN_BLOCK = 309.2;
  const CREST = 81.9;
  const CREST_HOME = BLOCK / 2 - CREST / 2;
  const CREST_AWAY = BLOCK + SQUARE + BLOCK / 2 - CREST / 2;
  const CREST_CENTER = BLOCK + HALF - CREST / 2;
  const CREST_FAR = BLOCK + SQUARE + OPEN_BLOCK + 63.9 - CREST / 2 - CREST_CENTER;
  const ABBR = 50.17;
  const DIGIT = 90.11;
  const CLOCK_FONT = 35;
  const GREY = { period: 44.35, continuous: 61.53 };
  let root = null;
  let el = {};
  let shown = false;
  let phase = 'idle';
  let current = null;
  let displayed = { gameId: null, home: null, away: null };
  let goalQueue = [];
  let timers = [];
  let run = 0;
  let filterSeq = 0;
  let wantOpen = false;
  let opened = false;
  let centered = false;
  let openTimers = [];
  let goalAnim = null;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const later = (ms, fn) => { const mine = run; timers.push(setTimeout(() => { if (mine === run) fn(); }, ms)); };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; run += 1; };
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
  function settle(node, end) {
    node.getAnimations().forEach(animation => animation.cancel());
    Object.assign(node.style, end);
  }
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  // Escudo que não carrega (link quebrado, bloqueio no proxy) vale como sem escudo: contornos redondos e a sigla.
  const crestState = new Map();
  function usable(team) {
    if (!team.crest) return team;
    const url = imageUrl(team.crest);
    if (!crestState.has(url)) {
      crestState.set(url, 'loading');
      const image = new Image();
      image.onload = () => crestState.set(url, 'ok');
      image.onerror = () => { crestState.set(url, 'bad'); if (current) paint(current); };
      image.src = url;
    }
    return crestState.get(url) === 'bad' ? { ...team, crest: '' } : team;
  }

  function mount(container) {
    if (root || !container) return;
    root = container;
    root.textContent = '';
    const scene = make('geo-scene', root);
    const placar = make('geo-placar', scene);
    el = { scene, placar };
    ['home', 'away'].forEach(side => { el[`${side}OpenCrest`] = make(`geo-open-crest ${side}`, placar); });
    ['home', 'away'].forEach(side => {
      el[`${side}Crest`] = make(`geo-crest-wrap ${side}`, placar);
      const block = make(`geo-block ${side}`, placar);
      el[`${side}Block`] = block;
      el[`${side}Abbr`] = make('geo-abbr', block, 'span');
      el[`${side}Name`] = make('geo-name', block, 'span');
      make('geo-wline', block);
      el[`${side}Strip`] = make('geo-strip', block);
    });
    el.square = make('geo-square', placar);
    // Expulsões (opção A, vermelho-opcoes.png): cartõezinhos acima do bloco do time, colados no quadrado do placar.
    ['home', 'away'].forEach(side => { el[`${side}Reds`] = make(`geo-reds ${side}`, placar); });
    el.vline = make('geo-vline', el.square);
    el.homeDig = make('geo-dig-track', make('geo-dig home', el.square));
    el.awayDig = make('geo-dig-track', make('geo-dig away', el.square));
    el.clock = make('geo-clock', placar);
    el.clockText = make('geo-clock-text', el.clock, 'span');
    el.clockAdded = make('geo-clock-added', el.clock, 'small');
    el.comp = make('geo-comp', placar);
    el.compText = make('', el.comp, 'span');
    scene.style.visibility = 'hidden';
    // Animação do gol (geo-goal.js): escudo do time, barra que cobre o placar, GOL frenético.
    if (window.PlacarGeoGoal) goalAnim = window.PlacarGeoGoal.create({
      placar, square: el.square, once, settle,
      crestNode: team => {
        const usableTeam = usable(team);
        if (usableTeam.crest) return svgImage(usableTeam.crest, '');
        const round = make('geo-goal-round');
        round.textContent = team.abbr;
        return round;
      },
      onEnd: () => {
        phase = 'idle';
        if (goalQueue.length) {
          processGoalQueue();
        } else if (wantOpen !== opened) {
          applyOpen(wantOpen, true);
        }
      }
    });
  }

  // Escudo com os três contornos (filtro SVG: silhueta dilatada menos a silhueta, pintada na cor) e a silhueta branca.
  function svgImage(src, filterId) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', CREST);
    svg.setAttribute('height', CREST);
    svg.setAttribute('viewBox', `0 0 ${CREST} ${CREST}`);
    svg.setAttribute('overflow', 'visible');
    const image = document.createElementNS(SVG, 'image');
    image.setAttribute('href', imageUrl(src));
    image.setAttribute('width', CREST);
    image.setAttribute('height', CREST);
    image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    if (filterId) image.setAttribute('filter', `url(#${filterId})`);
    svg.appendChild(image);
    return svg;
  }
  function filterDef(id, color, ring) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', 0);
    svg.setAttribute('height', 0);
    svg.style.position = 'absolute';
    svg.innerHTML = ring
      ? `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="1.8" result="d"/><feComposite in="d" in2="SourceAlpha" operator="out" result="r"/><feGaussianBlur in="r" stdDeviation="0.25" result="b"/><feComponentTransfer in="b" result="r2"><feFuncA type="linear" slope="2" intercept="-0.15"/></feComponentTransfer><feFlood flood-color="${color}"/><feComposite in2="r2" operator="in"/></filter>`
      : `<filter id="${id}" color-interpolation-filters="sRGB"><feFlood flood-color="${color}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`;
    return svg;
  }

  function buildCrest(side, team) {
    const wrap = el[`${side}Crest`];
    wrap.textContent = '';
    wrap.hidden = false;
    const rings = [0, 1, 2].map(index => {
      const ring = make('geo-ring', wrap);
      const color = team.ring[index % 2];
      if (team.crest) {
        filterSeq += 1;
        const id = `geo-f-${filterSeq}`;
        ring.appendChild(filterDef(id, color, true));
        ring.appendChild(svgImage(team.crest, id));
      } else {
        ring.classList.add('is-round');
        ring.style.borderColor = color;
      }
      return ring;
    });
    const silhouette = make('geo-silhouette', wrap);
    if (team.crest) {
      filterSeq += 1;
      const id = `geo-f-${filterSeq}`;
      silhouette.appendChild(filterDef(id, '#ffffff', false));
      silhouette.appendChild(svgImage(team.crest, id));
    } else silhouette.classList.add('is-round');
    const crest = make('geo-crest', wrap);
    if (team.crest) crest.appendChild(svgImage(team.crest, ''));
    else { crest.classList.add('is-round'); crest.textContent = team.abbr; }
    return { rings, silhouette, crest };
  }

  // Escudo do placar aberto (fora dos blocos); sem escudo, a sigla num círculo.
  function fillOpenCrest(side, team) {
    const wrap = el[`${side}OpenCrest`];
    const key = `${team.crest}|${team.abbr}`;
    if (wrap.dataset.key === key) return;
    wrap.dataset.key = key;
    wrap.textContent = '';
    wrap.classList.toggle('is-round', !team.crest);
    if (team.crest) wrap.appendChild(svgImage(team.crest, ''));
    else wrap.textContent = team.abbr;
  }

  // Nome completo do aberto: Anton da sigla, diminui para caber no bloco aberto (− 28) e fica centrado na altura dela.
  function fitName(node, text) {
    node.textContent = text;
    node.style.fontSize = `${ABBR}px`;
    const size = Math.min(ABBR, ABBR * (OPEN_BLOCK - 28) / (node.offsetWidth || 1));
    node.style.fontSize = `${size}px`;
    node.style.top = `${10.61 + ABBR / 2 - size / 2}px`;
  }
  // Sigla: Anton 50,17 px, diminui para caber no bloco (siglas largas como RMA) e continua centrada na altura.
  function fitAbbr(node, text) {
    node.textContent = text;
    node.style.fontSize = `${ABBR}px`;
    const size = Math.min(ABBR, ABBR * (BLOCK - 10) / (node.offsetWidth || 1));
    node.style.fontSize = `${size}px`;
    node.style.top = `${10.61 + (ABBR - size) / 2}px`;
  }
  // Texto que diminui só o necessário para caber na largura (medido com o dígito mais largo: não pulsa com o tempo).
  let widest = '';
  function fitText(node, text, width, max) {
    const keep = node.style.width;
    node.style.width = 'max-content';
    node.style.fontSize = `${max}px`;
    const measure = value => { node.textContent = value; return node.offsetWidth; };
    if (!widest || document.fonts.status !== 'loaded') widest = '0123456789'.split('').reduce((best, digit) => (measure(digit) > measure(best) ? digit : best), '0');
    const need = measure(text.replace(/\d/g, widest));
    node.textContent = text;
    node.style.width = keep;
    node.style.fontSize = `${Math.min(max, max * width / (need || 1))}px`;
  }

  function paint(snap) {
    ['home', 'away'].forEach(side => {
      fitAbbr(el[`${side}Abbr`], snap[side].abbr);
      el[`${side}Abbr`].classList.toggle('is-lose', snap.lose === side);
      fitName(el[`${side}Name`], snap[side].name);
      el[`${side}Strip`].style.background = snap[side].stripPaint || snap[side].strip;
      fillOpenCrest(side, usable(snap[side]));
      const reds = el[`${side}Reds`];
      if (reds.childElementCount !== snap[side].reds) {
        reds.textContent = '';
        for (let index = 0; index < snap[side].reds; index += 1) make('geo-red', reds, 'i');
      }
    });
    // Ancorados no quadrado do placar (que não sai do lugar quando os nomes abrem).
    el.homeReds.style.left = `${el.square.offsetLeft - 3}px`;
    el.awayReds.style.left = `${el.square.offsetLeft + el.square.offsetWidth + 3}px`;
    // Competição: League Spartan, diminui para caber na faixa.
    el.compText.textContent = snap.competition;
    el.compText.style.fontSize = '29.75px';
    el.compText.style.fontSize = `${Math.min(29.75, 29.75 * 494 / (el.compText.offsetWidth || 1))}px`;
    el.comp.hidden = !snap.competition;
    // Relógio do tamanho do quadro: acréscimo no pedaço cinza da direita; tempo e "+N" diminuem para caber.
    const grey = snap.clock.added ? GREY[snap.clock.continuous ? 'continuous' : 'period'] : 0;
    const before = el.lastAdded || { text: '', grey: 0 };
    el.lastAdded = { text: snap.clock.added || '', grey };
    el.clockText.style.width = `${SQUARE - grey}px`;
    el.clockAdded.style.width = `${grey}px`;
    el.clockAdded.hidden = !grey;
    fitText(el.clockText, snap.clock.text, SQUARE - grey - 8, CLOCK_FONT);
    if (grey) fitText(el.clockAdded, snap.clock.added, grey - 16, CLOCK_FONT);
    // Acréscimo (aprovado B1): entra com o cinza abrindo da esquerda e o "+N" subindo; troca subindo; sai fechando.
    if (shown && before.text !== el.lastAdded.text && typeof el.clockAdded.animate === 'function') {
      const rise = delay => el.clockAdded.animate([{ paddingTop: '40px' }, { paddingTop: '6.66px' }], { duration: 300, delay, easing: EASE, fill: 'backwards' });
      if (!before.text && grey) {
        el.clockAdded.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 300, easing: EASE });
        rise(150);
      } else if (before.text && grey) {
        rise(0);
      } else if (before.text && !grey) {
        el.clockAdded.hidden = false;
        el.clockAdded.style.width = `${before.grey}px`;
        // O tempo já ocupa a caixa inteira (cabe nela); o cinza fecha por cima dele.
        const close = el.clockAdded.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], { duration: 300, easing: EASE, fill: 'forwards' });
        // Esconde pelo relógio (não pelo fim da animação, que pode ser cancelada no meio).
        setTimeout(() => { if (!(el.lastAdded && el.lastAdded.grey)) el.clockAdded.hidden = true; close.cancel(); }, 320);
      }
    }
  }

  // Número: o antigo sai para cima, o novo entra de baixo; dois dígitos diminuem para caber.
  function setDigit(side, value, animate) {
    const box = side === 'home' ? el.homeDig : el.awayDig;
    if (!box) return;
    const existing = box.querySelector('span');
    if (displayed[side] === value && existing) return;
    const spans = [...box.querySelectorAll('span')];
    const previous = spans.pop() || null;
    spans.forEach(span => span.remove());
    const next = make('', box, 'span');
    next.textContent = String(value);
    next.style.fontSize = `${DIGIT * digitScale(value)}px`;
    next.style.top = `${6.04 + (1 - digitScale(value)) * DIGIT * 0.42}px`;
    displayed[side] = value;
    if (!animate || !previous) { if (previous) previous.remove(); return; }
    previous.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], { duration: 400, easing: EASE, fill: 'forwards' }).finished.then(() => previous.remove()).catch(() => previous.remove());
    next.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 400, easing: EASE });
  }

  // Entrada (~2,9 s): contornos e escudos → quadro abre → linha abre → escudos entram por trás do quadro →
  // blocos saem do quadro junto com os números saindo da linha → relógio desce.
  function enter() {
    if (goalAnim) goalAnim.stop(false);
    clearTimers();
    applyOpen(false, false);
    settle(el.scene, { opacity: '1' }); // uma saída do aberto interrompida deixa o placar apagado
    shown = true;
    phase = 'in';
    el.scene.style.visibility = 'visible';
    const crests = ['home', 'away'].map(side => ({ side, parts: buildCrest(side, usable(current[side])) }));
    crests.forEach(({ side, parts }) => {
      const wrap = el[`${side}Crest`];
      settle(wrap, { transform: 'translateX(0)', opacity: '1' });
      wrap.style.left = `${side === 'home' ? CREST_HOME : CREST_AWAY}px`;
      parts.rings.forEach((ring, index) => once(ring, [{ transform: `scale(${2.6 - index * 0.4})`, opacity: 0 }, { transform: `scale(${2.2 - index * 0.35})`, opacity: 1, offset: 0.2 }, { transform: 'scale(1)', opacity: 0 }], 460, index * 70, { transform: 'scale(1)', opacity: '0' }));
      once(parts.silhouette, [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], 300, 420, { opacity: '0' });
      once(parts.crest, [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 220, 560, { transform: 'scale(1)', opacity: '1' });
    });
    settle(el.square, { clipPath: 'inset(0 50% 0 50%)' });
    once(el.square, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }], 400, 900, { clipPath: 'inset(0 0% 0 0%)' });
    settle(el.vline, { transform: 'scaleY(0)' });
    once(el.vline, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 300, 1300, { transform: 'scaleY(1)' });
    crests.forEach(({ side }) => {
      const wrap = el[`${side}Crest`];
      const dx = CREST_CENTER - (side === 'home' ? CREST_HOME : CREST_AWAY);
      once(wrap, [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${dx}px)`, opacity: 1, offset: 0.9 }, { transform: `translateX(${dx}px)`, opacity: 0 }], 400, 1600, { transform: `translateX(${dx}px)`, opacity: '0' });
      later(2000, () => { wrap.hidden = true; });
    });
    ['home', 'away'].forEach(side => {
      const sign = side === 'home' ? 1 : -1;
      settle(el[`${side}Block`], { transform: `translateX(${BLOCK * sign}px)`, opacity: '0' });
      once(el[`${side}Block`], [{ transform: `translateX(${BLOCK * sign}px)`, opacity: 0 }, { transform: `translateX(${BLOCK * sign}px)`, opacity: 1, offset: 0.01 }, { transform: 'translateX(0)', opacity: 1 }], 600, 1900, { transform: 'translateX(0)', opacity: '1' });
      const dig = side === 'home' ? el.homeDig : el.awayDig;
      settle(dig, { transform: `translateX(${HALF * sign}px)` });
      once(dig, [{ transform: `translateX(${HALF * sign}px)` }, { transform: 'translateX(0)' }], 600, 1900, { transform: 'translateX(0)' });
    });
    settle(el.clock, { transform: 'translate(-50%, -31.76px)', opacity: '0' });
    once(el.clock, [{ transform: 'translate(-50%, -31.76px)', opacity: 0 }, { transform: 'translate(-50%, -31.76px)', opacity: 1, offset: 0.01 }, { transform: 'translate(-50%, 0)', opacity: 1 }], 400, 2500, { transform: 'translate(-50%, 0)', opacity: '1' });
    later(2950, () => { phase = 'idle'; if (wantOpen) applyOpen(true, true); });
  }

  // Aberto (~1,2 s): o placar desliza para o centro em 92,8% enquanto os blocos alargam (sigla → nome), os escudos
  // saem de trás do quadro até as pontas e a faixa do campeonato desce de trás do relógio. Fechar: o inverso.
  const LOOK = {
    open: { placar: 'translate(320.4px, -4px) scale(0.928)', home: { left: `${BLOCK - OPEN_BLOCK}px`, width: `${OPEN_BLOCK}px` }, away: { left: `${BLOCK + SQUARE}px`, width: `${OPEN_BLOCK}px` }, crest: { home: `translateX(${-CREST_FAR}px)`, away: `translateX(${CREST_FAR}px)` }, comp: 'inset(0px 0px 0% 0px)' },
    shut: { placar: 'translate(0px, 0px) scale(1)', home: { left: '0px', width: `${BLOCK}px` }, away: { left: `${BLOCK + SQUARE}px`, width: `${BLOCK}px` }, crest: { home: 'translateX(0px)', away: 'translateX(0px)' }, comp: 'inset(0px 0px 100% 0px)' }
  };
  const styleNow = (node, end) => { const style = getComputedStyle(node); return Object.fromEntries(Object.keys(end).map(key => [key, style[key]])); };
  function applyOpen(open, animate) {
    openTimers.forEach(clearTimeout);
    openTimers = [];
    opened = open;
    const look = LOOK[open ? 'open' : 'shut'];
    const placarTransform = open && centered ? 'translate(12.12px, -4px) scale(0.928)' : look.placar;
    const at = open ? { slide: 0, crest: 250, swap: 250, comp: 900 } : { slide: 400, crest: 100, swap: 650, comp: 0 };
    // Sai do valor de agora (abrir no meio do fechar não pula).
    const step = (node, end, duration, delay) => (animate ? once(node, [styleNow(node, end), end], duration, delay, end) : settle(node, end));
    step(el.placar, { transform: placarTransform }, 800, at.slide);
    ['home', 'away'].forEach(side => {
      step(el[`${side}Block`], look[side], 800, at.slide);
      step(el[`${side}Abbr`], { opacity: open ? '0' : '1' }, 250, at.swap);
      step(el[`${side}Name`], { opacity: open ? '1' : '0' }, 250, at.swap);
      const crest = el[`${side}OpenCrest`];
      if (open) crest.style.visibility = 'visible';
      const crestEnd = { transform: look.crest[side], opacity: open ? '1' : '0' };
      if (animate) once(crest, [{ ...styleNow(crest, crestEnd), opacity: open ? 0 : 1 }, { opacity: open ? 0 : 1, offset: open ? 0.45 : 0.1 }, { opacity: open ? 1 : 0, offset: open ? 0.75 : 0.4 }, crestEnd], 700, at.crest, crestEnd);
      else settle(crest, crestEnd);
    });
    step(el.comp, { clipPath: look.comp }, 300, at.comp);
    const hideCrests = () => ['home', 'away'].forEach(side => { el[`${side}OpenCrest`].style.visibility = 'hidden'; });
    if (!animate) { if (!open) hideCrests(); return; }
    phase = open ? 'opening' : 'closing';
    openTimers.push(setTimeout(() => { if (!open) hideCrests(); if (shown) phase = 'idle'; }, 1250));
  }

  function setOpen(open, instant = false) {
    wantOpen = Boolean(open);
    if (!root || !shown || phase === 'in' || phase === 'out' || phase === 'goal') return; // a entrada/o gol abrem no fim; fora do ar só guarda
    if (wantOpen !== opened || instant) applyOpen(wantOpen, !instant);
  }

  // Saída (~900 ms), sem os escudos: relógio sobe, blocos e números voltam, linha fecha, quadro fecha.
  function leave() {
    if (goalAnim) goalAnim.stop(false);
    clearTimers();
    shown = false;
    phase = 'out';
    ['home', 'away'].forEach(side => { el[`${side}Crest`].hidden = true; });
    if (opened) {
      // Aberto: some inteiro e volta ao compacto, guardado para a próxima entrada.
      once(el.scene, [{ opacity: 1 }, { opacity: 0 }], 400, 0, { opacity: '0' });
      later(420, () => { el.scene.style.visibility = 'hidden'; applyOpen(false, false); settle(el.scene, { opacity: '1' }); phase = 'idle'; });
      return;
    }
    once(el.clock, [{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, -31.76px)', opacity: 1, offset: 0.99 }, { transform: 'translate(-50%, -31.76px)', opacity: 0 }], 250, 0, { transform: 'translate(-50%, -31.76px)', opacity: '0' });
    ['home', 'away'].forEach(side => {
      const sign = side === 'home' ? 1 : -1;
      once(el[`${side}Block`], [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${BLOCK * sign}px)`, opacity: 1, offset: 0.99 }, { transform: `translateX(${BLOCK * sign}px)`, opacity: 0 }], 350, 200, { transform: `translateX(${BLOCK * sign}px)`, opacity: '0' });
      once(side === 'home' ? el.homeDig : el.awayDig, [{ transform: 'translateX(0)' }, { transform: `translateX(${HALF * sign}px)` }], 350, 200, { transform: `translateX(${HALF * sign}px)` });
    });
    once(el.vline, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }], 200, 500, { transform: 'scaleY(0)' });
    once(el.square, [{ clipPath: 'inset(0 0% 0 0%)' }, { clipPath: 'inset(0 50% 0 50%)' }], 250, 650, { clipPath: 'inset(0 50% 0 50%)' });
    later(920, () => { el.scene.style.visibility = 'hidden'; phase = 'idle'; });
  }

  // Direto no estado final, sem a entrada (OBS reaberto com o placar aberto).
  function showStill() {
    if (goalAnim) goalAnim.stop(false);
    clearTimers();
    shown = true;
    phase = 'idle';
    ['home', 'away'].forEach(side => {
      el[`${side}Crest`].hidden = true;
      settle(el[`${side}Block`], { transform: 'translateX(0)', opacity: '1' });
      settle(side === 'home' ? el.homeDig : el.awayDig, { transform: 'translateX(0)' });
    });
    settle(el.square, { clipPath: 'inset(0 0% 0 0%)' });
    settle(el.vline, { transform: 'scaleY(1)' });
    settle(el.clock, { transform: 'translate(-50%, 0)', opacity: '1' });
    settle(el.scene, { opacity: '1' });
    el.scene.style.visibility = 'visible';
    applyOpen(wantOpen, false);
  }

  function render(snap, module = {}, wantShown = true, options = {}) {
    if (!root || !snap) return;
    if (displayed.gameId !== (snap.gameId || null)) {
      displayed = { gameId: snap.gameId || null, home: null, away: null };
    }
    current = snap;
    const nextCentered = Boolean(module.centered);
    if (nextCentered !== centered) {
      centered = nextCentered;
      if (opened && phase === 'idle') applyOpen(true, false);
    }
    const scale = Math.min(4, Math.max(0.1, Number(module.scale) || 1));
    el.scene.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${scale})`;
    paint(snap);
    ['home', 'away'].forEach(side => setDigit(side, snap[`${side}Score`], shown && phase === 'idle' && displayed[side] !== null));
    if (wantShown && !shown) (options.still ? showStill : enter)();
    else if (!wantShown && shown) leave();
  }

  function hideImmediate() {
    if (goalAnim) goalAnim.stop(false);
    clearTimers();
    goalQueue = [];
    shown = false;
    phase = 'idle';
    applyOpen(false, false);
    if (el.scene) el.scene.style.visibility = 'hidden';
  }

  function hide(immediate = false) {
    if (immediate) return hideImmediate();
    if (shown) leave();
  }

  function processGoalQueue() {
    if (!goalQueue.length || !goalAnim || !current || !shown || phase !== 'idle' || opened) return;
    const targetSide = goalQueue.shift();
    phase = 'goal';
    goalAnim.play(current[targetSide], targetSide);
  }

  // Gol: só com o placar compacto parado no ar (aberto: só troca o número).
  function goal(side) {
    if (!goalAnim || !current || !shown || opened) return;
    const targetSide = side === 'away' ? 'away' : 'home';
    if (phase !== 'idle') {
      goalQueue.push(targetSide);
      return;
    }
    phase = 'goal';
    goalAnim.play(current[targetSide], targetSide);
  }

  function cancelGoal() {
    goalQueue = [];
    if (goalAnim && phase === 'goal') goalAnim.stop(true);
  }

  window.PlacarGeometrico = { mount, render, setOpen, hide, hideImmediate, goal, cancelGoal, isBusy: () => phase === 'goal', debug: () => ({ shown, open: wantOpen, opened, phase, home: displayed.home, away: displayed.away }) };
})();
