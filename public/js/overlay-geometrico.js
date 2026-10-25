(function () {
  'use strict';

  // Modelo Geométrico (arte do usuário): quadro preto com os números e a linha branca no meio, blocos pretos com a
  // sigla e a faixa metade cor do time, caixa branca do relógio embaixo. Entrada com os escudos (contornos nas cores do
  // time), placar aberto pelo botão (nomes completos, escudos nas pontas e o campeonato).

  // ---- Regras puras (testadas) ----
  const PERIODS = { FIRST_HALF: '1T', SECOND_HALF: '2T', EXTRA_FIRST: '1P', EXTRA_SECOND: '2P' };
  const CONTEXT = { PRE_GAME: 'PRÉ-JOGO', WARMUP: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');

  // Contornos do escudo: principal e secundária (secundária ausente ou parecida → principal escurecida).
  const ringColors = (primary, secondary) => window.PlacarLinhaRules.goalColors(primary, secondary);

  // Placar de dois ou três dígitos: o número diminui para caber na metade do quadro (a forma nunca muda).
  const digitScale = score => (String(Math.max(0, Math.floor(Number(score) || 0))).length >= 3 ? 0.45 : String(Math.max(0, Math.floor(Number(score) || 0))).length === 2 ? 0.62 : 1);

  function clockLabel(match, now) {
    const P = window.Placar;
    if (!PERIODS[match.period]) return { text: CONTEXT[match.period] || 'PRÉ-JOGO', added: '' };
    const clock = match.clock || {};
    const added = Math.max(0, Math.floor(Number(match.additionalTime) || 0));
    return { text: `${PERIODS[match.period]} ${P.formatClock(P.displayClockSeconds(match.period, clock, now), clock)}`, added: added ? `+${added}` : '' };
  }

  function geoSnapshot(game, now = Date.now()) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const L = window.PlacarLinhaRules;
    const team = side => {
      const value = teams[side] || {};
      const abbr = upper(value.abbr) || (side === 'home' ? 'CAS' : 'FOR');
      const primary = hex(value.primary) || (side === 'home' ? '#e33b2f' : '#1769d2');
      return { abbr, name: upper(value.name) || abbr, crest: value.crest || '', strip: L.liftBlack(primary), ring: ringColors(primary, hex(value.secondary)) };
    };
    const score = value => Math.max(0, Math.floor(Number(value) || 0));
    return { home: team('home'), away: team('away'), homeScore: score(match.scoreHome), awayScore: score(match.scoreAway), clock: clockLabel(match, now), competition: upper(match.competition) };
  }

  window.PlacarGeometricoRules = { geoSnapshot, digitScale, ringColors, clockLabel };
  if (typeof document === 'undefined') return;

  // ---- Desenho (px da arte × 4/3; origem no canto do bloco da casa, a 53,25 × 42,65 da tela) ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const SVG = 'http://www.w3.org/2000/svg';
  const CREST = 116;
  const CREST_TOP = 22;
  const CREST_HOME = 2;
  const CREST_AWAY = 281.6;
  const CREST_CENTER = 141.7;
  let root = null;
  let el = {};
  let shown = false;
  let phase = 'idle';
  let current = null;
  let displayed = { home: null, away: null };
  let timers = [];
  let run = 0;
  let filterSeq = 0;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const later = (ms, fn) => { const mine = run; timers.push(setTimeout(() => { if (mine === run) fn(); }, ms)); };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; run += 1; };
  // O fim fica no estilo (a animação só cobre o caminho): o navegador do OBS redesenha bem.
  function once(node, frames, duration, delay, end) {
    node.getAnimations().forEach(animation => animation.cancel());
    const animation = node.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
    Object.assign(node.style, end);
    animation.finished.then(() => { Object.assign(node.style, end); animation.cancel(); }).catch(() => {});
    return animation;
  }
  function settle(node, end) {
    node.getAnimations().forEach(animation => animation.cancel());
    Object.assign(node.style, end);
  }
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  function mount(container) {
    if (root || !container) return;
    root = container;
    root.textContent = '';
    const scene = make('geo-scene', root);
    const placar = make('geo-placar', scene);
    el = { scene, placar };
    ['home', 'away'].forEach(side => {
      el[`${side}Crest`] = make(`geo-crest-wrap ${side}`, placar);
      const block = make(`geo-block ${side}`, placar);
      el[`${side}Block`] = block;
      el[`${side}Abbr`] = make('geo-abbr', block, 'span');
      make('geo-wline', block);
      el[`${side}Strip`] = make('geo-strip', block);
    });
    el.square = make('geo-square', placar);
    el.vline = make('geo-vline', el.square);
    el.homeDig = make('geo-dig home', el.square);
    el.awayDig = make('geo-dig away', el.square);
    el.clock = make('geo-clock', placar);
    el.clockText = make('geo-clock-text', el.clock, 'span');
    el.clockAdded = make('geo-clock-added', el.clock, 'small');
    scene.style.visibility = 'hidden';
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
      ? `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feMorphology in="SourceAlpha" operator="dilate" radius="2.5" result="d"/><feComposite in="d" in2="SourceAlpha" operator="out" result="r"/><feFlood flood-color="${color}"/><feComposite in2="r" operator="in"/></filter>`
      : `<filter id="${id}"><feFlood flood-color="${color}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`;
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

  function paint(snap) {
    ['home', 'away'].forEach(side => {
      el[`${side}Abbr`].textContent = snap[side].abbr;
      el[`${side}Strip`].style.background = snap[side].strip;
    });
    el.clockText.textContent = snap.clock.text;
    el.clockAdded.textContent = snap.clock.added;
    el.clock.style.minWidth = `${Math.max(159.8, clockSlotWidth(snap.clock) + 24)}px`;
  }

  // Caixa do relógio: mede com o dígito mais largo, para não mudar de largura enquanto o tempo corre.
  let widest = '';
  function clockSlotWidth(clock) {
    const probe = el.clockText;
    const measure = text => { probe.textContent = text; return probe.getBoundingClientRect().width; };
    if (!widest || document.fonts.status !== 'loaded') widest = '0123456789'.split('').reduce((best, digit) => (measure(digit) > measure(best) ? digit : best), '0');
    const text = measure(clock.text.replace(/\d/g, widest));
    probe.textContent = clock.text;
    const scale = (el.scene.getBoundingClientRect().width / (el.scene.offsetWidth || 1)) || 1;
    return text / scale + (clock.added ? el.clockAdded.getBoundingClientRect().width / scale + 10 : 0);
  }

  // Número: o antigo sai para cima, o novo entra de baixo; dois dígitos diminuem para caber.
  function setDigit(side, value, animate) {
    if (displayed[side] === value) return;
    const box = side === 'home' ? el.homeDig : el.awayDig;
    const spans = [...box.querySelectorAll('span')];
    const previous = spans.pop() || null;
    spans.forEach(span => span.remove());
    const next = make('', box, 'span');
    next.textContent = String(value);
    next.style.fontSize = `${124 * digitScale(value)}px`;
    next.style.top = `${22 + (1 - digitScale(value)) * 52}px`;
    displayed[side] = value;
    if (!animate || !previous) { if (previous) previous.remove(); return; }
    previous.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], { duration: 400, easing: EASE, fill: 'forwards' }).finished.then(() => previous.remove()).catch(() => previous.remove());
    next.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 400, easing: EASE });
  }

  // Entrada (~2,9 s): contornos e escudos → quadro abre → linha abre → escudos entram por trás do quadro →
  // blocos saem do quadro junto com os números saindo da linha → relógio desce.
  function enter() {
    clearTimers();
    shown = true;
    phase = 'in';
    el.scene.style.visibility = 'visible';
    const crests = ['home', 'away'].map(side => ({ side, parts: buildCrest(side, current[side]) }));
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
      settle(el[`${side}Block`], { transform: `translateX(${120 * sign}px)`, opacity: '0' });
      once(el[`${side}Block`], [{ transform: `translateX(${120 * sign}px)`, opacity: 1, offset: 0 }, { transform: 'translateX(0)', opacity: 1 }], 600, 1900, { transform: 'translateX(0)', opacity: '1' });
      const dig = side === 'home' ? el.homeDig : el.awayDig;
      settle(dig, { transform: `translateX(${80 * sign}px)` });
      once(dig, [{ transform: `translateX(${80 * sign}px)` }, { transform: 'translateX(0)' }], 600, 1900, { transform: 'translateX(0)' });
    });
    settle(el.clock, { transform: 'translate(-50%, -41px)' });
    once(el.clock, [{ transform: 'translate(-50%, -41px)' }, { transform: 'translate(-50%, 0)' }], 400, 2500, { transform: 'translate(-50%, 0)' });
    later(2950, () => { phase = 'idle'; });
  }

  // Saída (~900 ms), sem os escudos: relógio sobe, blocos e números voltam, linha fecha, quadro fecha.
  function leave() {
    clearTimers();
    shown = false;
    phase = 'out';
    ['home', 'away'].forEach(side => { el[`${side}Crest`].hidden = true; });
    once(el.clock, [{ transform: 'translate(-50%, 0)' }, { transform: 'translate(-50%, -41px)' }], 250, 0, { transform: 'translate(-50%, -41px)' });
    ['home', 'away'].forEach(side => {
      const sign = side === 'home' ? 1 : -1;
      once(el[`${side}Block`], [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${120 * sign}px)`, opacity: 1, offset: 0.99 }, { transform: `translateX(${120 * sign}px)`, opacity: 0 }], 350, 200, { transform: `translateX(${120 * sign}px)`, opacity: '0' });
      once(side === 'home' ? el.homeDig : el.awayDig, [{ transform: 'translateX(0)' }, { transform: `translateX(${80 * sign}px)` }], 350, 200, { transform: `translateX(${80 * sign}px)` });
    });
    once(el.vline, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }], 200, 500, { transform: 'scaleY(0)' });
    once(el.square, [{ clipPath: 'inset(0 0% 0 0%)' }, { clipPath: 'inset(0 50% 0 50%)' }], 250, 650, { clipPath: 'inset(0 50% 0 50%)' });
    later(920, () => { el.scene.style.visibility = 'hidden'; phase = 'idle'; });
  }

  function render(snap, module = {}, wantShown = true) {
    if (!root || !snap) return;
    current = snap;
    const scale = Math.min(4, Math.max(0.1, Number(module.scale) || 1));
    el.scene.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${scale})`;
    paint(snap);
    ['home', 'away'].forEach(side => setDigit(side, snap[`${side}Score`], shown && phase === 'idle' && displayed[side] !== null));
    if (wantShown && !shown) enter();
    else if (!wantShown && shown) leave();
  }

  function hide() { if (shown) leave(); }

  window.PlacarGeometrico = { mount, render, hide, debug: () => ({ shown, open: false, phase, home: displayed.home, away: displayed.away }) };
})();
