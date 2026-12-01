(function () {
  'use strict';

  // Modelo Soma (identidade da Soma Esportiva; mockups aprovados em 2026-11-08: imagens-soma/mockups/soma-placar-v2.html e
  // soma-gol.html, G2 "Onda azul"). Uma peça só, no alto e no meio: escudo (quadro no degradê da cor do time) · sigla
  // (degradê preto/cinza) · número (preto) · "×" (azul sobre o fundo branco) · número · sigla · escudo; filete branco e
  // faixa azul embaixo; relógio numa aba azul. Entrada: o sinal de soma vazado aparece, gira e vira o "×", nasce o fundo
  // branco, saem os números, as siglas, os escudos e por fim o azul. Gol: a faixa azul sobe como onda cobrindo o placar
  // (com sinais de soma vazados passando), "GOL" estica em "GOOOOOL" com as letras subindo e descendo e encolhe de
  // volta; a onda desce e o número troca. Aberto: siglas → nomes inteiros e a competição numa faixa preta em cima.

  const AZUL = '#0a5bff';

  // ---- Regras puras (testadas) ----
  const hex = value => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '');
  const channels = color => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));
  const mix = (color, target, amount) => `#${channels(color).map(c => Math.round(c + (target - c) * amount).toString(16).padStart(2, '0')).join('')}`;
  // Quadro do escudo: degradê da cor do time (clara em cima, escura embaixo); time branco vira o degradê branco→cinza da arte.
  function teamGradient(primary, side) {
    const base = hex(primary) || (side === 'away' ? '#1769d2' : '#e33b2f');
    const light = Math.min(...channels(base)) > 200;
    if (light) return 'linear-gradient(180deg,#f2f2f2,#9a9a9a)';
    return `linear-gradient(180deg,${mix(base, 255, 0.12)},${mix(base, 0, 0.35)})`;
  }
  // Medidas: fechado (siglas) ou aberto (nomes); tudo encostado (uma peça só).
  function layout(open) {
    const sig = open ? 290 : 150;
    const half = 36 + 84 + sig + 92;
    return { tile: 72, num: 84, sig, crest: 92, width: half * 2, half };
  }
  // Letras do "GOL" esticado: GOL → GOOOOOOL (até 6 Os) e de volta.
  function goalLetters(stretch) {
    const os = 1 + Math.round(5 * Math.max(0, Math.min(1, stretch)));
    return ['G', ...Array(os).fill('O'), 'L'];
  }

  // Retrato do jogo: o do Geométrico (siglas, nomes, escudos, placar, relógio, competição, vermelhos) + a cor principal crua.
  function somaSnapshot(game, now = Date.now()) {
    const base = window.PlacarGeometricoRules.geoSnapshot(game, now);
    const teams = (game && game.teams) || {};
    ['home', 'away'].forEach(side => { base[side] = { ...base[side], primary: hex((teams[side] || {}).primary) || (side === 'away' ? '#1769d2' : '#e33b2f') }; });
    base.state = somaState(game, base.clock, now);
    return base;
  }

  // Estado da aba embaixo do placar (mockup aprovado: imagens-soma/mockups/soma-estados.html).
  // tone: blue (jogo), black (prorrogação, fim), white (intervalo), red (paralisado/VAR). empty: pré-jogo sem números.
  // shoot: disputa de pênaltis (bolinhas de cada lado e "PÊN. h × a" no meio), no lugar da aba.
  const two = value => String(value).padStart(2, '0');
  function kickoffText(match, now) {
    const rules = window.PlacarGeoCountdownRules;
    const at = rules && rules.kickoffAt ? rules.kickoffAt(match, now) : 0;
    if (!at) return 'PRÉ-JOGO';
    const date = new Date(at);
    const today = new Date(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    const day = same(date, today) ? 'HOJE' : same(date, tomorrow) ? 'AMANHÃ' : `${two(date.getDate())}/${two(date.getMonth() + 1)}`;
    return `${day} · ${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  function shootMarks(game) {
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [{ id: 'round_1', home: [], away: [] }];
    const active = rounds.find(round => round && round.id === penalties.activeRoundId) || rounds[0];
    const marks = kicks => Array.from({ length: 5 }, (_, index) => {
      const value = (kicks || [])[index];
      return value === true ? 'hit' : value === false ? 'miss' : null;
    });
    const total = side => rounds.reduce((sum, round) => sum + (((round && round[side]) || []).filter(value => value === true).length), 0);
    return { home: marks(active.home), away: marks(active.away), homeTotal: total('home'), awayTotal: total('away') };
  }
  function somaState(game, clock, now = Date.now()) {
    const match = (game && game.match) || {};
    const period = match.period || 'PRE_GAME';
    const view = clock || {};
    if (match.halt) return { tone: 'red', text: String(match.halt), added: '', empty: false, shoot: null };
    if (period === 'PENALTY_WAIT' || period === 'PENALTIES') {
      const shoot = shootMarks(game);
      return { tone: 'blue', text: '', added: '', empty: false, shoot: { ...shoot, text: `PÊN. ${shoot.homeTotal} × ${shoot.awayTotal}` } };
    }
    if (period === 'PRE_GAME' || period === 'WARMUP') return { tone: 'blue', text: kickoffText(match, now), added: '', empty: true, shoot: null };
    if (period === 'HALF_TIME' || period === 'EXTRA_INTERVAL') return { tone: 'white', text: view.text || 'INTERVALO', added: '', empty: false, shoot: null };
    if (period === 'FINISHED') {
      const outcome = /^PÊN\./.test(view.text || '') ? view.text : '';
      return { tone: 'black', text: outcome ? `FIM · ${outcome}` : 'FIM DE JOGO', added: '', empty: false, shoot: null };
    }
    const extra = period === 'EXTRA_FIRST' || period === 'EXTRA_SECOND';
    return { tone: extra ? 'black' : 'blue', text: view.text || '', added: view.added || '', empty: false, shoot: null };
  }

  window.PlacarSomaRules = { kickoffText, teamGradient, layout, goalLetters, somaSnapshot, somaState };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const C = 960;
  const Y = 40;
  const H = 72;
  const ENTER_MS = 2900;
  const GOAL_MS = 3300;
  const LEAVE_MS = 500;
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const inout = t => { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const span = (t, a, b) => ease((t - a) / (b - a));
  const PLUS_HOLLOW = size => `<svg viewBox="0 0 72 72" width="${size}" height="${size}"><path d="M27 8h18v19h19v18H45v19H27V45H8V27h19z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/></svg>`;
  const PLUS_FILL = '<svg viewBox="0 0 72 72" width="72" height="72"><path d="M28 12h16v16h16v16H44v16H28V44H12V28h16z" fill="currentColor"/></svg>';
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  let root = null;
  let el = null;
  let snap = null;
  let shown = false;
  let open = false;
  let phase = 'hidden'; // hidden | entering | shown | leaving
  let phaseStart = 0;
  let goal = null; // { side, start }
  const displayed = { home: null, away: null };
  let raf = 0;
  // Gaveta das faixas (js/soma-strips.js): altura aberta embaixo da faixa azul; o relógio desce junto.
  let drawerH = 0;

  function build() {
    root.textContent = '';
    const box = make('soma-box', root);
    el = { box };
    el.tile = make('soma-tile', box);
    el.sign = make('soma-sign', box);
    ['home', 'away'].forEach(side => {
      el[`${side}Num`] = make(`soma-num is-${side}`, box);
      el[`${side}NumText`] = make('soma-num-text', el[`${side}Num`], 'span');
      el[`${side}Sig`] = make(`soma-sig is-${side}`, box);
      el[`${side}SigText`] = make('soma-sig-text', el[`${side}Sig`], 'span');
      el[`${side}Crest`] = make(`soma-crest is-${side}`, box);
      el[`${side}Img`] = make('soma-crest-img', el[`${side}Crest`], 'img');
      el[`${side}Img`].alt = '';
      el[`${side}Img`].referrerPolicy = 'no-referrer';
      el[`${side}Reds`] = make(`soma-reds is-${side}`, box);
    });
    el.line = make('soma-line', box);
    el.blue = make('soma-blue', box);
    el.clock = make('soma-clock', box);
    el.clockText = make('soma-tab', el.clock, 'span');
    el.clockAdded = make('soma-added', el.clock, 'span');
    el.shoot = make('soma-shoot', box);
    el.comp = make('soma-comp', box);
    el.wave = make('soma-wave', box);
    el.waveSigns = make('soma-wave-signs', el.wave);
    el.waveText = make('soma-wave-text', el.wave);
  }

  // Posição de cada bloco (fechado ou aberto), em px de 1920.
  function place() {
    const g = layout(open);
    const set = (node, left, width) => Object.assign(node.style, { left: `${left}px`, width: `${width}px` });
    set(el.tile, C - 36, 72);
    set(el.sign, C - 36, 72);
    set(el.homeNum, C - 36 - g.num, g.num);
    set(el.awayNum, C + 36, g.num);
    set(el.homeSig, C - 36 - g.num - g.sig, g.sig);
    set(el.awaySig, C + 36 + g.num, g.sig);
    set(el.homeCrest, C - g.half, g.crest);
    set(el.awayCrest, C + g.half - g.crest, g.crest);
    el.homeReds.style.left = `${C - 36 - g.num - 14}px`;
    el.awayReds.style.left = `${C + 36 + g.num + 14}px`;
    return g;
  }

  function paintStatic() {
    if (!snap || !el) return;
    ['home', 'away'].forEach(side => {
      const team = snap[side];
      el[`${side}SigText`].textContent = open ? team.name : team.abbr;
      el[`${side}Crest`].style.background = teamGradient(team.primary, side);
      if (team.crest && el[`${side}Img`].dataset.src !== team.crest) {
        el[`${side}Img`].dataset.src = team.crest;
        el[`${side}Img`].dataset.proxy = '';
        el[`${side}Img`].style.visibility = '';
        el[`${side}Img`].onerror = () => {
          const img = el[`${side}Img`];
          if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(team.crest); return; }
          img.style.visibility = 'hidden';
        };
        el[`${side}Img`].src = team.crest;
      } else if (!team.crest) el[`${side}Img`].style.visibility = 'hidden';
      // Nome longo encolhe para caber no bloco.
      const label = el[`${side}SigText`];
      label.style.transform = '';
      const room = layout(open).sig - 20;
      if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(3)})`;
      // Expulsões: uma marquinha vermelha por cartão, só na faixa azul, do número para fora.
      const reds = el[`${side}Reds`];
      if (reds.childElementCount !== (team.reds || 0)) { reds.textContent = ''; for (let i = 0; i < (team.reds || 0); i += 1) make('soma-red', reds, 'i'); }
      el[`${side}Num`].classList.toggle('is-empty', Boolean(snap.state && snap.state.empty));
    });
    const state = snap.state || { tone: 'blue', text: (snap.clock || {}).text || '', added: (snap.clock || {}).added || '' };
    el.clock.dataset.tone = state.tone;
    el.clock.classList.toggle('has-added', Boolean(state.added));
    el.clock.style.visibility = state.shoot ? 'hidden' : '';
    el.clockText.textContent = state.text;
    el.clockAdded.textContent = state.added;
    paintShoot(state.shoot);
    el.comp.textContent = snap.competition || '';
    el.comp.style.display = open && snap.competition ? '' : 'none';
  }

  // Pênaltis: bolinhas (verde = gol, vermelha = perdeu, vazia = falta) de cada lado e o placar da disputa no meio.
  function paintShoot(shoot) {
    el.shoot.style.display = shoot ? '' : 'none';
    if (!shoot) { el.shoot.dataset.key = ''; return; }
    const key = JSON.stringify(shoot);
    if (el.shoot.dataset.key === key) return;
    el.shoot.dataset.key = key;
    const dot = (mark, x) => `<i class="soma-dot${mark ? ` is-${mark}` : ''}" style="left:${x}px"></i>`;
    const half = layout(open).half;
    let html = '';
    shoot.home.forEach((mark, i) => { html += dot(mark, half - 142 - i * 30); });
    shoot.away.forEach((mark, i) => { html += dot(mark, half + 120 + i * 30); });
    html += `<b class="soma-shoot-score" style="left:${half - 100}px">${shoot.text}</b>`;
    el.shoot.innerHTML = html;
  }

  // Um quadro da animação: entrada (t desde o começo), saída, gol e o número que troca.
  function frame(now) {
    if (!el) return;
    const g = place();
    const t = phase === 'entering' ? now - phaseStart : phase === 'hidden' ? -1 : 99999;
    const leave = phase === 'leaving' ? ease((now - phaseStart) / LEAVE_MS) : 0;
    el.box.style.opacity = phase === 'hidden' ? '0' : String(1 - leave);
    // Sinal: + vazado aparece e gira para × (entrada); no gol fica × azul (a onda cobre tudo).
    const appear = span(t, 0, 350);
    const turn = span(t, 350, 900);
    el.sign.innerHTML = t < 900 ? PLUS_HOLLOW(72) : PLUS_FILL;
    el.sign.style.color = t < 900 ? '#fff' : AZUL;
    el.sign.style.opacity = String(appear);
    el.sign.style.transform = `scale(${0.4 + 0.6 * appear}) rotate(${45 * turn}deg)`;
    el.tile.style.transform = `scale(${span(t, 750, 1100)})`;
    const clip = (node, amount, fromLeft) => { node.style.clipPath = amount >= 1 ? '' : fromLeft ? `inset(0 0 0 ${(1 - amount) * 100}%)` : `inset(0 ${(1 - amount) * 100}% 0 0)`; };
    const nums = span(t, 1050, 1450);
    clip(el.homeNum, nums, true); clip(el.awayNum, nums, false);
    const sigs = span(t, 1400, 1800);
    clip(el.homeSig, sigs, true); clip(el.awaySig, sigs, false);
    const crests = span(t, 1750, 2150);
    clip(el.homeCrest, crests, true); clip(el.awayCrest, crests, false);
    const pop = span(t, 1950, 2300);
    el.homeImg.style.transform = `scale(${pop})`;
    el.awayImg.style.transform = `scale(${pop})`;
    const line = span(t, 2150, 2600);
    const half = g.half * line;
    Object.assign(el.line.style, { left: `${C - half}px`, width: `${half * 2}px` });
    Object.assign(el.blue.style, { left: `${C - half}px`, width: `${half * 2}px` });
    clip(el.clock, 1, true);
    el.clock.style.clipPath = `inset(0 0 ${(1 - span(t, 2450, 2850)) * 100}% 0)`;
    el.clock.style.top = `${126 + drawerH}px`;
    el.shoot.style.top = `${126 + drawerH}px`;
    Object.assign(el.shoot.style, { left: `${C - g.half}px`, width: `${g.width}px`, clipPath: `inset(0 0 ${(1 - span(t, 2450, 2850)) * 100}% 0)` });
    el.comp.style.left = `${C - 230}px`;
    // Números: o mostrado só troca no fim da onda (gol) ou na hora (correção de placar).
    const target = { home: snap ? snap.homeScore : 0, away: snap ? snap.awayScore : 0 };
    let waveUp = 0;
    if (goal) {
      const gt = now - goal.start;
      waveUp = gt < 800 ? inout(gt / 800) : gt < 2300 ? 1 : 1 - inout((gt - 2300) / 600);
      // Sinais de soma vazados correndo e o GOL esticando em onda.
      const text = span(gt, 700, 950) * (gt < 2350 ? 1 : 1 - span(gt, 2350, 2550));
      const stretch = gt < 900 ? 0 : gt < 1500 ? (gt - 900) / 600 : gt < 2050 ? 1 : 1 - Math.min(1, (gt - 2050) / 300);
      const wave = gt > 1100 && gt < 2300 ? Math.min(1, (gt - 1100) / 200) * (gt < 2100 ? 1 : 1 - (gt - 2100) / 200) : 0;
      el.waveText.style.opacity = String(text);
      el.waveText.innerHTML = goalLetters(stretch).map((letter, i) => {
        const s = Math.sin(gt / 110 - i * 0.75);
        return `<span style="transform:translateY(${(-8 * wave * s).toFixed(1)}px) scale(${(1 + 0.08 * wave * Math.max(0, s)).toFixed(3)})">${letter}</span>`;
      }).join('');
      el.waveText.style.letterSpacing = `${2 + 4 * Math.max(0, Math.min(1, stretch))}px`;
      let signs = '';
      for (let i = 0; i < 9; i += 1) {
        const x = ((gt * 0.35 + i * 120) % (g.width + 160)) - 80;
        signs += `<i style="left:${x}px;top:${8 + (i % 3) * 22}px;transform:rotate(${(gt / 8 + i * 30) % 360}deg)">${PLUS_HOLLOW(34 + (i % 2) * 18)}</i>`;
      }
      el.waveSigns.innerHTML = signs;
      const flip = span(gt, 2550, 2950);
      if (flip >= 1) displayed[goal.side] = target[goal.side];
      setNumber(goal.side, displayed[goal.side], target[goal.side], flip);
      if (gt >= GOAL_MS) goal = null;
    }
    ['home', 'away'].forEach(side => {
      if (goal && goal.side === side) return;
      if (displayed[side] === null || displayed[side] !== target[side]) displayed[side] = target[side];
      setNumber(side, displayed[side], displayed[side], 1);
    });
    const height = (H + 14) * waveUp;
    Object.assign(el.wave.style, { left: `${C - g.half}px`, width: `${g.width}px`, top: `${Y + H + 14 - height}px`, height: `${height}px`, display: waveUp > 0 ? '' : 'none', borderRadius: `${18 * waveUp}px ${18 * waveUp}px 0 0` });
  }

  function setNumber(side, old, nu, k) {
    const node = el[`${side}NumText`];
    const key = `${old}|${nu}|${k >= 1 ? 1 : k.toFixed(2)}`;
    if (node.dataset.key === key) return;
    node.dataset.key = key;
    if (k >= 1 || old === nu) { node.innerHTML = `<b style="top:0">${nu}</b>`; return; }
    node.innerHTML = `<b style="top:${-72 * k}px">${old}</b><b style="top:${72 - 72 * k}px">${nu}</b>`;
  }

  function loop() {
    cancelAnimationFrame(raf);
    const step = now => {
      if (phase === 'entering' && now - phaseStart >= ENTER_MS) phase = 'shown';
      if (phase === 'leaving' && now - phaseStart >= LEAVE_MS) phase = 'hidden';
      frame(now);
      if (phase === 'entering' || phase === 'leaving' || goal) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  const api = {
    mount(target) {
      if (!target || root === target) return;
      root = target;
      build();
    },
    // module: posição/escala do placar na cena (x, y, scale); visible: placar no ar.
    render(next, module = {}, visible = true, options = {}) {
      if (!root) return;
      snap = next;
      root.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${Number(module.scale) || 1})`;
      paintStatic();
      if (visible && !shown) { shown = true; phase = options.still ? 'shown' : 'entering'; phaseStart = performance.now(); }
      if (!visible && shown) { shown = false; goal = null; phase = 'leaving'; phaseStart = performance.now(); }
      frame(performance.now());
      loop();
    },
    setOpen(value) {
      const next = Boolean(value);
      if (next === open) return;
      open = next;
      paintStatic();
      frame(performance.now());
    },
    goal(side) {
      if (!shown || (side !== 'home' && side !== 'away')) return;
      goal = { side, start: performance.now() };
      loop();
    },
    cancelGoal() { goal = null; frame(performance.now()); },
    // Gaveta: camada do placar (acompanha posição/escala da cena), medidas do momento e altura aberta.
    layer: () => (el ? el.box : null),
    geometry: () => { const g = layout(open); return { center: C, left: C - g.half, width: g.width, top: Y + H + 14, crest: g.crest, sig: g.sig, num: g.num, tile: g.tile }; },
    setDrawer(height) {
      drawerH = Math.max(0, Number(height) || 0);
      if (el) { el.clock.style.top = `${126 + drawerH}px`; el.shoot.style.top = `${126 + drawerH}px`; }
    },
    hide() { if (shown) { shown = false; goal = null; phase = 'leaving'; phaseStart = performance.now(); loop(); } },
    debug: () => ({ shown, phase, open, goal: Boolean(goal), displayed: { ...displayed }, drawer: drawerH })
  };
  window.PlacarSoma = api;
})();
