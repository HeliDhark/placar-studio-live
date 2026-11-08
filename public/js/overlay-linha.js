(function () {
  'use strict';

  // Modelo Linha: placar em barra única (arte do usuário, Canva 1920×1080). Pílulas que entram por baixo da vizinha
  // da esquerda: sigla do mandante, placar (preto, números saindo da barra), sigla do visitante, período (formato
  // "Por tempo"), relógio e acréscimo. Animações no ritmo do pacote do Modelo 3 (curva .42,0,0,1).

  // ---- Regras puras (testadas) ----
  const PERIODS = { FIRST_HALF: '1ºT', SECOND_HALF: '2ºT', EXTRA_FIRST: '1ºP', EXTRA_SECOND: '2ºP' };
  const CONTEXT = { PRE_GAME: 'PRÉ-JOGO', WARMUP: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  const luminance = value => {
    const [r, g, b] = [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  // Time preto (ou quase) em tabelas, listas e faixas: vira um cinza escuro, para o quadro não sumir no fundo preto.
  const liftBlack = value => (luminance(value) < 0.02 ? '#363636' : value);

  // Sigla sobre a cor do time: a cor escolhida se ela se lê no quadro; senão a secundária; senão branco ou escuro.
  function teamTextColor(primary, text, secondary) {
    // Mesma regra do resto do overlay (inclui a de Ajustes > Cores dos times).
    if (window.Placar && window.Placar.teamContrastColor) return window.Placar.teamContrastColor(primary, text, secondary);
    const READABLE = 3;
    if (text && contrast(text, primary) >= READABLE) return text;
    if (secondary && contrast(secondary, primary) >= READABLE) return secondary;
    return contrast('#ffffff', primary) >= contrast('#111111', primary) ? '#ffffff' : '#111111';
  }

  function linhaSnapshot(game, now = Date.now(), open = false) {
    const P = window.Placar;
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const team = side => {
      const value = teams[side] || {};
      const primary = hex(value.primary) || (side === 'home' ? '#e33b2f' : '#1769d2');
      const abbr = String(value.abbr || '').trim().toLocaleUpperCase('pt-BR') || (side === 'home' ? 'CAS' : 'FOR');
      const fullName = String(value.name || '').trim().toLocaleUpperCase('pt-BR') || abbr;
      return {
        abbr: open ? fullName : abbr,
        primary,
        secondary: hex(value.secondary),
        text: teamTextColor(primary, hex(value.textColor) || '#ffffff', hex(value.secondary)),
        score: Math.max(0, Math.floor(Number(side === 'home' ? match.scoreHome : match.scoreAway) || 0)),
        crest: value.crest || '',
        // Expulsões (cartões vermelhos) do time: cartõezinhos em cima da pílula, como no Geométrico.
        reds: Math.max(0, Math.min(5, Math.floor(Number(value.redCards) || 0)))
      };
    };
    const contextual = !PERIODS[match.period];
    const clock = match.clock || {};
    return {
      gameId: (game && game.id) || null,
      home: team('home'), away: team('away'), contextual,
      clockText: match.halt ? match.halt : contextual ? (CONTEXT[match.period] || 'PRÉ-JOGO') : P.formatClock(P.displayClockSeconds(match.period, clock, now, P.matchDurations(match)), clock),
      period: PERIODS[match.period] || '',
      showPeriod: !contextual && clock.displayMode === 'period',
      added: contextual ? 0 : Math.max(0, Math.floor(Number(match.additionalTime) || 0))
    };
  }

  // Faixas do gol: principal e secundária; secundária ausente ou parecida vira a principal escurecida.
  function goalColors(primary, secondary) {
    const main = hex(primary) || '#e33b2f';
    const channels = value => [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));
    const darker = '#' + channels(main).map(channel => Math.round(channel * 0.55).toString(16).padStart(2, '0')).join('');
    const second = hex(secondary);
    if (!second) return [main, darker];
    const distance = channels(main).reduce((sum, channel, index) => sum + Math.abs(channel - channels(second)[index]), 0);
    return [main, distance < 120 ? darker : second];
  }

  // Letra do GOOOOL: branca ou quase preta, a que tiver o pior contraste maior com as duas cores das faixas; o contorno
  // fino na cor oposta garante a leitura também sobre a faixa de pouco contraste.
  function goalTextColor(colors) {
    const worst = text => Math.min(...colors.map(color => contrast(text, hex(color) || '#000000')));
    return worst('#ffffff') >= worst('#111111') ? { fill: '#ffffff', stroke: '#111111' } : { fill: '#111111', stroke: '#ffffff' };
  }

  window.PlacarLinhaRules = { linhaSnapshot, goalColors, goalTextColor, teamTextColor, liftBlack };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const X0 = 58;
  const TEAM_W = 127;
  const SCORE_W = 153;
  const TUCK = 34;
  const SIDE_W = 69;
  let root = null;
  let el = {};
  let shown = false;
  let isOpen = false;
  let current = null;
  let displayed = { gameId: null, home: null, away: null };
  let queue = [];
  let playing = null;
  let layout = null;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const run = (node, frames, duration, delay = 0) => (node && node.animate ? node.animate(frames, { duration, delay, easing: EASE, fill: 'both' }) : { finished: Promise.resolve(), cancel() {} });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  function mount(container) {
    if (root || !container) return;
    root = container;
    root.textContent = '';
    const stage = make('linha-stage', root);
    const bar = make('linha-bar', stage);
    el = { stage, bar };
    // Ordem de baixo para cima: cada peça entra por baixo da vizinha da esquerda; o placar fica por cima de tudo.
    el.added = make('lp lp-added', bar);
    el.addedText = make('lp-text', el.added, 'span');
    el.clock = make('lp lp-clock', bar);
    el.clockText = make('lp-text', el.clock, 'span');
    el.period = make('lp lp-period', bar);
    el.periodText = make('lp-text', el.period, 'span');
    el.away = make('lp lp-team lp-away', bar);
    el.awayText = make('lp-abbr', el.away, 'span');
    el.home = make('lp lp-team lp-home', bar);
    el.homeText = make('lp-abbr', el.home, 'span');
    el.homeReds = make('lp-reds is-home', el.home);
    el.awayReds = make('lp-reds is-away', el.away);
    el.score = make('lp lp-score', bar);
    el.homeDigit = make('lp-digit lp-digit-home', el.score);
    el.awayDigit = make('lp-digit lp-digit-away', el.score);
    el.goal = make('linha-goal', stage);
    stage.style.visibility = 'hidden';
    // Camadas das faixas e da disputa de pênaltis: palco irmão, com a mesma posição e escala, visível mesmo com a
    // barra fora (nos pênaltis a barra sai e a disputa fica).
    el.layers = make('linha-layers', root);
    el.strips = make('linha-strips', el.layers);
    el.shootout = make('linha-shootout', el.layers);
    el.table = make('linha-table', el.layers);
    el.screen = make('linha-screen', el.layers);
    // Período e acréscimo começam escondidos atrás da vizinha.
    [el.period, el.added].forEach(node => { node.dataset.on = '0'; node.style.transform = 'translateX(-200px)'; node.style.opacity = '0'; });
  }

  const textWidth = node => { node.style.width = 'auto'; return Math.ceil(node.getBoundingClientRect().width / (layout && layout.scale || 1)); };

  // Relógio: na Anton cada número tem uma largura; mede com o número mais largo em todas as casas, para a pílula não
  // crescer e encolher enquanto o tempo corre.
  let widestDigit = '';
  function clockSlotWidth(text) {
    const measure = value => { el.clockText.textContent = value; return textWidth(el.clockText); };
    if (!widestDigit || document.fonts.status !== 'loaded') {
      widestDigit = '0123456789'.split('').reduce((best, digit) => (measure(digit) > measure(best) ? digit : best), '0');
    }
    const width = measure(text.replace(/\d/g, widestDigit));
    el.clockText.textContent = text;
    return width;
  }

  // Posições na tela (px): cada peça visível começa onde a anterior termina; a parte escondida fica por baixo.
  // Nome aberto enorme: diminui a letra até caber em NAME_MAX; se nem assim couber, corta com reticências (a barra
  // não pode empurrar o relógio para fora da tela).
  const NAME_MAX = 480;
  function fitOpenName(node) {
    Object.assign(node.style, { fontSize: '', maxWidth: '', overflow: '', textOverflow: '' });
    if (!isOpen) return;
    const width = textWidth(node);
    if (width <= NAME_MAX) return;
    node.style.fontSize = `${Math.max(24, Math.floor(36 * NAME_MAX / width))}px`;
    if (textWidth(node) > NAME_MAX) Object.assign(node.style, { maxWidth: `${NAME_MAX}px`, overflow: 'hidden', textOverflow: 'ellipsis' });
  }

  function place(snap) {
    fitOpenName(el.homeText);
    fitOpenName(el.awayText);
    const homeW = isOpen ? Math.max(TEAM_W, textWidth(el.homeText) + 44) : TEAM_W;
    const awayW = isOpen ? Math.max(TEAM_W, textWidth(el.awayText) + 44) : TEAM_W;
    const maxDigits = Math.max(String(snap.home.score).length, String(snap.away.score).length);
    const scoreW = maxDigits <= 1 ? SCORE_W : Math.max(SCORE_W, SCORE_W + (maxDigits - 1) * 36);
    const clockW = Math.max(108, clockSlotWidth(snap.clockText) + 34);
    const periodW = snap.showPeriod ? Math.max(SIDE_W, textWidth(el.periodText) + 30) : 0;
    const addedW = snap.added ? Math.max(SIDE_W, textWidth(el.addedText) + 30) : 0;
    const homeX = X0;
    const scoreX = homeX + homeW;
    const awayEnd = scoreX + scoreW + awayW;
    const periodEnd = awayEnd + periodW;
    const clockEnd = periodEnd + clockW;
    const set = (node, left, width) => { node.style.left = `${left}px`; node.style.width = `${width}px`; };
    set(el.home, homeX, homeW + 17);
    set(el.score, scoreX, scoreW);
    set(el.away, scoreX + scoreW - 17, awayW + 17);
    set(el.period, awayEnd - TUCK, (periodW || SIDE_W) + TUCK);
    set(el.clock, periodEnd - TUCK, clockW + TUCK);
    set(el.added, clockEnd - TUCK - 40, (addedW || SIDE_W) + TUCK + 40);
    el.homeText.style.left = '0px';
    layout = { ...layout, homeW, awayW, scoreW, periodW, clockW, addedW, end: clockEnd + addedW, awayEnd, periodEnd, clockEnd };
    return layout;
  }

  function paint(snap) {
    el.home.classList.toggle('is-open', isOpen);
    el.away.classList.toggle('is-open', isOpen);
    el.home.style.background = snap.home.primary;
    el.away.style.background = snap.away.primary;
    el.homeText.style.color = snap.home.text;
    el.awayText.style.color = snap.away.text;
    el.homeText.textContent = snap.home.abbr;
    el.awayText.textContent = snap.away.abbr;
    ['home', 'away'].forEach(side => {
      const box = el[`${side}Reds`];
      const count = snap[side].reds || 0;
      if (!box || box.childElementCount === count) return;
      box.textContent = '';
      for (let i = 0; i < count; i += 1) make('lp-red', box, 'i');
    });
    // "1ºT": o "º" é um pontinho redondo, como na arte.
    el.periodText.textContent = '';
    if (snap.period) {
      const [, number, letter] = snap.period.match(/^(\d)º(\w)$/) || [null, snap.period, ''];
      el.periodText.append(number);
      if (letter) { make('lp-ord', el.periodText, 'span'); el.periodText.append(letter); }
    }
    el.clockText.textContent = snap.clockText;
    el.clock.classList.toggle('is-context', snap.contextual);
    el.addedText.textContent = snap.added ? `+${snap.added}` : '';
  }

  // Número do placar: o antigo sai para cima e o novo entra por baixo.
  function setDigit(side, value, animate) {
    const box = side === 'home' ? el.homeDigit : el.awayDigit;
    if (!box) return;
    box.style.opacity = '1';
    const strVal = String(value);
    box.classList.toggle('is-double', strVal.length === 2);
    box.classList.toggle('is-triple', strVal.length >= 3);
    const existingSpan = box.querySelector('span');
    if (displayed[side] === value && existingSpan) return;
    // Só o número mais recente conta como "anterior"; sobras de trocas rápidas saem na hora.
    const spans = [...box.querySelectorAll('span')];
    const previous = spans.pop() || null;
    spans.forEach(span => span.remove());
    const next = document.createElement('span');
    next.textContent = String(value);
    box.appendChild(next);
    displayed[side] = value;
    if (!animate || !previous) { if (previous) previous.remove(); return; }
    // O fim fica no estilo (o número novo parado e visível), sem depender de animação segurando o último quadro.
    const dropPrev = () => previous.remove();
    previous.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], { duration: 420, easing: EASE, fill: 'forwards' }).finished.then(dropPrev).catch(dropPrev);
    setTimeout(dropPrev, 450);
    const enterAnim = next.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 420, easing: EASE });
    setTimeout(() => { try { enterAnim.cancel(); } catch {} }, 450);
  }

  // Período e acréscimo: deslizam de trás da vizinha quando aparecem e voltam quando somem.
  // O estado final fica no estilo (as animações não seguram o fim), o que também redesenha bem no navegador do OBS.
  function settle(node, transform, opacity, clipPath) {
    clearTimeout(node._onceTimer);
    node.getAnimations().forEach(animation => animation.cancel());
    node.style.transform = transform;
    node.style.opacity = opacity;
    if (clipPath !== undefined) node.style.clipPath = clipPath;
  }
  const once = (node, frames, duration, delay, end) => {
    clearTimeout(node._onceTimer);
    const applyEnd = () => {
      node.style.transform = end.transform;
      node.style.opacity = end.opacity;
      if (end.clipPath !== undefined) node.style.clipPath = end.clipPath;
    };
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
  };
  function toggleSide(node, visible, width) {
    const now = node.dataset.on === '1';
    if (now === visible) return;
    node.dataset.on = visible ? '1' : '0';
    const away = `translateX(${-width - TUCK}px)`;
    if (!shown) return settle(node, visible ? 'translateX(0)' : away, visible ? '1' : '0');
    node.getAnimations().forEach(animation => animation.cancel());
    if (visible) once(node, [{ transform: away, opacity: 0, offset: 0 }, { transform: away, opacity: 1, offset: 0.001 }, { transform: 'translateX(0)', opacity: 1 }], 550, 0, { transform: 'translateX(0)', opacity: '1' });
    else once(node, [{ transform: 'translateX(0)', opacity: 1 }, { transform: away, opacity: 1, offset: 0.999 }, { transform: away, opacity: 0 }], 550, 0, { transform: away, opacity: '0' });
  }

  function render(snap, module = {}, wantShown = true, open = false) {
    if (!root || !snap) return;
    if (displayed.gameId !== (snap.gameId || null)) {
      displayed = { gameId: snap.gameId || null, home: null, away: null };
    }
    isOpen = Boolean(open);
    if (shown) el.bar.classList.add('is-shown');
    const scale = Math.min(4, Math.max(0.1, Number(module.scale) || 1));
    layout = { ...(layout || {}), scale };
    el.stage.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${scale})`;
    el.layers.style.transform = el.stage.style.transform;
    current = snap;
    paint(snap);
    const spot = place(snap);
    // O relógio anda para a direita quando o período entra/sai, junto com o acréscimo.
    el.clock.style.left = `${spot.periodEnd - TUCK}px`;
    toggleSide(el.period, snap.showPeriod, spot.periodW || SIDE_W);
    toggleSide(el.added, Boolean(snap.added), spot.addedW || SIDE_W);
    if (!playing) ['home', 'away'].forEach(side => setDigit(side, snap[side].score, shown && displayed[side] !== null));
    if (wantShown && !shown) enter();
    else if (!wantShown && shown) leave();
  }

  // Entrada no ritmo do pacote: placar 0–600 ms; siglas 600–1750; período/relógio 1750–2450; acréscimo 2300–2900.
  let leaveTimer = 0;
  function enter() {
    shown = true;
    clearTimeout(leaveTimer);
    el.bar.classList.remove('is-shown');
    el.stage.style.visibility = 'visible';
    [el.homeDigit, el.awayDigit].forEach(box => { box.style.opacity = '1'; });
    const spot = layout;
    // Cada peça fica invisível até a vez dela; então aparece já escondida atrás da vizinha e desliza para fora.
    const slide = (node, from, duration, delay) => {
      node.getAnimations().forEach(animation => animation.cancel());
      once(node, [
        { transform: `translateX(${from}px)`, opacity: 0, offset: 0 },
        { transform: `translateX(${from}px)`, opacity: 1, offset: 0.001 },
        { transform: 'translateX(0)', opacity: 1 }
      ], duration, delay, { transform: 'translateX(0)', opacity: '1' });
    };
    el.score.getAnimations().forEach(animation => animation.cancel());
    once(
      el.score,
      [{ clipPath: 'inset(-60px 50% -60px 50%)', opacity: 1 }, { clipPath: 'inset(-60px 0px -60px 0px)', opacity: 1 }],
      600,
      0,
      { transform: 'none', opacity: '1', clipPath: 'none' }
    );
    slide(el.home, spot.homeW || TEAM_W, 1150, 600);
    slide(el.away, -(spot.awayW || TEAM_W), 1150, 600);
    const periodOn = el.period.dataset.on === '1';
    if (periodOn) slide(el.period, -spot.periodW - TUCK, 450, 1750);
    slide(el.clock, -spot.clockW - TUCK - (periodOn ? spot.periodW : 0), 550, periodOn ? 1950 : 1750);
    if (el.added.dataset.on === '1') slide(el.added, -spot.addedW - TUCK - 40, 600, 2300);
  }

  // Saída: o inverso, em ~900 ms; cada peça apaga enquanto entra por baixo da vizinha (nada fica amontoado à vista).
  function leave() {
    shown = false;
    clearTimeout(leaveTimer);
    if (el.bar) el.bar.classList.remove('is-shown');
    if (playing) { const item = playing; cancelGoals(); finishGoal(item); }
    const spot = layout;
    const hideUnder = (node, to, duration, delay) => {
      node.getAnimations().forEach(animation => animation.cancel());
      once(node, [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${to}px)`, opacity: 0 }], duration, delay, { transform: `translateX(${to}px)`, opacity: '0' });
    };
    if (el.added.dataset.on === '1') hideUnder(el.added, -spot.addedW - TUCK - 40, 250, 0);
    hideUnder(el.clock, -spot.clockW - TUCK - spot.periodW, 300, 100);
    if (el.period.dataset.on === '1') hideUnder(el.period, -spot.periodW - TUCK, 250, 250);
    hideUnder(el.home, spot.homeW || TEAM_W, 350, 350);
    hideUnder(el.away, -(spot.awayW || TEAM_W), 350, 350);
    el.score.getAnimations().forEach(animation => animation.cancel());
    const closing = once(
      el.score,
      [{ clipPath: 'inset(-60px 0px -60px 0px)', opacity: 1 }, { clipPath: 'inset(-60px 50% -60px 50%)', opacity: 0 }],
      250,
      650,
      { transform: 'none', opacity: '0', clipPath: 'inset(-60px 50% -60px 50%)' }
    );
    closing.finished.then(() => { if (!shown) el.stage.style.visibility = 'hidden'; }).catch(() => {});
    leaveTimer = setTimeout(() => { if (!shown) el.stage.style.visibility = 'hidden'; }, 920);
  }

  // ---- Gol: faixas nas cores do time sobem, escudo sobe e vai para a esquerda, GOOOOL preenche; depois descem. ----
  // Faixas finas (~30 px): quantas couberem na barra; o tempo total da subida não muda com a quantidade.
  const STRIPE_W = 30;
  let hideDigitsTimer = 0;
  async function playGoal(item) {
    const team = current[item.side];
    const [first, second] = goalColors(team.primary, team.secondary);
    const width = layout.end - X0;
    const box = el.goal;
    box.textContent = '';
    box.style.left = `${X0}px`;
    box.style.width = `${width}px`;
    box.style.display = 'block';
    const stripeCount = Math.max(8, Math.round(width / STRIPE_W));
    const step = 270 / (stripeCount - 1);
    const stripes = Array.from({ length: stripeCount }, (_, index) => {
      const stripe = make('lg-stripe', box);
      stripe.style.left = `${(width / stripeCount) * index - 1}px`;
      stripe.style.width = `${width / stripeCount + 2}px`;
      stripe.style.background = index % 2 ? second : first;
      return stripe;
    });
    stripes.forEach((stripe, index) => run(stripe, [{ transform: 'translateY(101%)' }, { transform: 'translateY(0)' }], 330, index * step));
    // As pontas dos números (que saem da barra) somem enquanto as faixas cobrem a barra.
    clearTimeout(hideDigitsTimer);
    hideDigitsTimer = setTimeout(() => { if (playing === item && !item.cancelled) [el.homeDigit, el.awayDigit].forEach(box => { if (box) box.style.opacity = '0'; }); }, 120);
    await wait(600);
    if (item.cancelled || playing !== item) return finishGoal(item);
    let crestEnd = 18;
    if (team.crest) {
      const crest = make('lg-crest', box, 'img');
      crest.src = team.crest;
      crest.referrerPolicy = 'no-referrer';
      crest.onerror = () => { if (/^https?:\/\//i.test(team.crest) && !crest.dataset.proxy) { crest.dataset.proxy = '1'; crest.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`; } else crest.style.visibility = 'hidden'; };
      const center = width / 2 - 20;
      run(crest, [{ transform: `translate(${center}px, 30px)`, opacity: 0 }, { transform: `translate(${center}px, 0)`, opacity: 1 }], 250);
      await wait(250);
      if (item.cancelled || playing !== item) return finishGoal(item);
      run(crest, [{ transform: `translate(${center}px, 0)` }, { transform: 'translate(14px, 0)' }], 250);
      await wait(250);
      if (item.cancelled || playing !== item) return finishGoal(item);
      crestEnd = 14 + 40 + 14;
    }
    const word = make('lg-word', box, 'span');
    word.style.left = `${crestEnd}px`;
    // Preenche a faixa com mais "O" (sem esticar a letra): quantos couberem até a outra ponta.
    const room = width - crestEnd - 22;
    const widthOf = text => { word.textContent = text; return word.getBoundingClientRect().width / (layout.scale || 1); };
    let count = 1;
    while (count < 40 && widthOf(`G${'O'.repeat(count + 1)}L`) <= room) count += 1;
    word.textContent = `G${'O'.repeat(count)}L`;
    const ink = goalTextColor([first, second]);
    word.style.color = ink.fill;
    word.style.webkitTextStroke = `2px ${ink.stroke}`;
    word.style.paintOrder = 'stroke fill';
    run(word, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 500);
    await wait(500 + 2000);
    if (item.cancelled || playing !== item) return finishGoal(item);
    [...box.querySelectorAll('.lg-word, .lg-crest')].forEach(node => run(node, [{ opacity: 1, transform: getComputedStyle(node).transform === 'none' ? 'none' : getComputedStyle(node).transform }, { opacity: 0 }], 200));
    await wait(200);
    if (item.cancelled || playing !== item) return finishGoal(item);
    stripes.forEach((stripe, index) => run(stripe, [{ transform: 'translateY(0)' }, { transform: 'translateY(101%)' }], 330, index * step));
    await wait(600);
    if (playing !== item) return;
    finishGoal(item);
  }

  function finishGoal(item) {
    if (item && item.finished) return;
    if (item) item.finished = true;
    clearTimeout(hideDigitsTimer);
    el.goal.textContent = '';
    el.goal.style.display = 'none';
    [el.homeDigit, el.awayDigit].forEach(box => { if (box) box.style.opacity = '1'; });
    playing = null;
    if (current) ['home', 'away'].forEach(side => setDigit(side, current[side].score, shown));
    next();
  }

  function next() {
    if (playing || !queue.length || !current || !layout) return;
    playing = queue.shift();
    playGoal(playing).catch(() => finishGoal(playing));
  }

  function goal(side) {
    queue.push({ side: side === 'away' ? 'away' : 'home' });
    next();
  }

  function cancelGoals() {
    queue = [];
    if (playing) playing.cancelled = true;
  }

  function hideImmediate() {
    shown = false;
    clearTimeout(leaveTimer);
    if (playing) { const item = playing; cancelGoals(); finishGoal(item); }
    if (el.bar) el.bar.classList.remove('is-shown');
    if (el.stage) el.stage.style.visibility = 'hidden';
    [el.homeDigit, el.awayDigit].forEach(box => { if (box) box.style.opacity = '1'; });
  }

  function hide(immediate = false) {
    if (immediate) return hideImmediate();
    if (shown) leave();
  }

  const layer = name => (['strips', 'shootout', 'table', 'screen'].includes(name) ? el[name] || null : null);
  const isBusy = () => Boolean(playing);

  window.PlacarLinha = { mount, render, goal, testGoal: goal, cancelGoals, hide, hideImmediate, layer, isBusy, debug: () => ({ shown, open: isOpen, playing: Boolean(playing), queue: queue.length, displayed: { home: displayed.home, away: displayed.away }, layout: layout && { ...layout } }) };
})();
