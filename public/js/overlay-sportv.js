(function () {
  'use strict';

  // Modelo SporTV (demanda oficial; mockup aprovado em 2026-11-28: imagens-sportv/mockups/sportv-vertical.html).
  // Placar vertical 2022 do pacote: uma linha por time (faixa de cor 12 px · sigla no branco · placar navy com o número
  // em ciano) e o relógio ciano embaixo ("1º 20:53"); acréscimo num quadrado navy ao lado do relógio; agregado num
  // quadrado ciano ao lado de cada linha; expulsões em cartões à esquerda. Entrada igual à transmissão: as siglas
  // entram, as linhas abrem com os nomes inteiros e o relógio por uns segundos e voltam à sigla. Gol (pacote "GC's gol
  // no placar"): a linha do time vira azul com o nome e a outra vira a faixa roxa com GOOOOOOOOOOOOL!.

  const X0 = 87;
  const Y0 = 54;
  const STRIP = 12;
  const SIG = 91;
  const SIG_OPEN = 303;
  const SIG_GOAL = 244;
  const NUM = 52;
  const ROW_H = 41;
  const GAP = 3;
  const ENTER_MS = 1150;
  const LEAVE_MS = 780;
  const GOAL_MS = 4200;
  const STAT_IN = 420;

  // ---- Regras puras (testadas) ----
  const hex = value => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '');
  // Relógio: "1T 20:53" vira "1º 20:53" (prorrogação: "1ºP"); contexto em palavras (intervalo, fim, pênaltis…).
  const WORDS = { 'PRÉ-JOGO': 'PRÉ-JOGO', INTERVALO: 'INTERVALO', 'INT. PRORROGAÇÃO': 'INTERVALO', PÊNALTIS: 'PÊNALTIS', FINAL: 'FIM DE JOGO' };
  function clockView(clock) {
    const text = String((clock && clock.text) || '');
    const added = String((clock && clock.added) || '');
    const period = /^([12])([TP]) (.+)$/.exec(text);
    if (period) return { text: `${period[1]}º${period[2] === 'P' ? 'P' : ''}  ${period[3]}`, added, word: false };
    if (/^\d+:\d\d$/.test(text)) return { text, added, word: false };
    if (/^PÊN\./.test(text)) return { text: text.replace(/^PÊN\./, 'PÊN'), added: '', word: true };
    return { text: WORDS[text] || text || 'PRÉ-JOGO', added: '', word: true };
  }
  // Faixa de cor: até três cores empilhadas (pacote: metades ou terços), de cima para baixo.
  function stripPaint(colors) {
    const list = (Array.isArray(colors) ? colors : []).map(hex).filter(Boolean).slice(0, 3);
    if (!list.length) return '#130b44';
    if (list.length === 1) return list[0];
    const step = 100 / list.length;
    return `linear-gradient(180deg,${list.map((color, i) => `${color} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`).join(',')})`;
  }
  // Pênaltis em andamento: total de cada lado na caixa do relógio.
  function shootText(game) {
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) ? penalties.rounds : [];
    const total = side => rounds.reduce((sum, round) => sum + (((round && round[side]) || []).filter(value => value === true).length), 0);
    return `PÊN ${total('home')} × ${total('away')}`;
  }
  // Cores da faixa: as escolhidas no Banco (2 ou 3), senão principal e secundária, senão só a principal.
  // Preto fica preto (como na transmissão), sem o clareamento dos outros modelos.
  function teamColors(team, side) {
    const value = team || {};
    const manual = (Array.isArray(value.stripColors) ? value.stripColors : []).map(hex).filter(Boolean).slice(0, 3);
    if (manual.length >= 2) return manual;
    const primary = hex(value.primary) || (side === 'away' ? '#1769d2' : '#e33b2f');
    const secondary = hex(value.secondary);
    return secondary && secondary !== primary ? [primary, secondary] : [primary];
  }
  function sportvSnapshot(game, now = Date.now()) {
    const base = window.PlacarGeometricoRules.geoSnapshot(game, now);
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const P = window.Placar;
    ['home', 'away'].forEach(side => { base[side] = { ...base[side], colors: teamColors(teams[side], side) }; });
    let clock = clockView(base.clock);
    if (match.period === 'PENALTY_WAIT' || match.period === 'PENALTIES') clock = { text: shootText(game), added: '', word: true };
    const aggregate = match.aggregateEnabled && P.model3Aggregate ? P.model3Aggregate(game) : null;
    const empty = match.period === 'PRE_GAME' || match.period === 'WARMUP';
    return { ...base, clock, aggregate, empty };
  }
  // Estatística do Ao vivo: rótulo em maiúsculas e os dois valores.
  function statView(stat) {
    if (!stat) return null;
    return { label: String(stat.label || '').toLocaleUpperCase('pt-BR'), home: String(stat.home == null ? '' : stat.home), away: String(stat.away == null ? '' : stat.away) };
  }

  window.PlacarSportvRules = { clockView, stripPaint, teamColors, shootText, sportvSnapshot, statView, SIZES: { X0, Y0, STRIP, SIG, SIG_OPEN, SIG_GOAL, NUM, ROW_H, GAP } };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  // Animações tiradas da transmissão (D:\2026-11-01 18-10-29.mp4): entrada aos 21:47 (t≈1307 s), gol aos 32:20.
  // Entrada: uma linha fina (branca, ciano sobre os números) aparece entre as duas linhas, engrossa (preto sobre as
  // siglas, ciano sobre os números), abre para cima e para baixo; o preto corre para a esquerda e o ciano sai dos
  // números; o relógio entra. Uns 5 s depois as linhas esticam com os nomes inteiros e voltam. Saída: o caminho de volta.
  // Gol: a faixa azul com o nome entra da esquerda sobre a linha do time (número vazio, depois o novo), a faixa roxa
  // com o escudo e o GOOOOL (letras girando) entra sobre a outra; o relógio fica; as faixas recolhem para a esquerda.
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
  const inout = t => { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const span = (t, a, b) => ease((t - a) / (b - a));
  const spanIO = (t, a, b) => inout((t - a) / (b - a));
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  // Varredura: amount 0..1 mostra da esquerda para a direita (fromRight: some para a esquerda ao voltar).
  const wipe = (node, amount) => { node.style.clipPath = amount >= 1 ? '' : `inset(0 ${((1 - Math.max(0, amount)) * 100).toFixed(2)}% 0 0)`; };
  const NAMES_AT = 5000;
  const NAMES_UNTIL = 15000;
  const GOL_LETTERS = 'GOOOOOOOOOOOOL!';

  let root = null;
  let el = null;
  let snap = null;
  let shown = false;
  let forcedOpen = false;
  let phase = 'hidden'; // hidden | entering | shown | leaving
  let phaseStart = 0;
  let goal = null; // { side, start, crest, name }
  const displayed = { home: null, away: null };
  let stat = null;
  let raf = 0;

  function build() {
    root.textContent = '';
    const board = make('sptv-board', root);
    el = { board };
    el.rows = make('sptv-rows', board);
    ['home', 'away'].forEach(side => {
      const row = make(`sptv-row is-${side}`, el.rows);
      el[`${side}Row`] = row;
      el[`${side}Strip`] = make('sptv-strip', row);
      el[`${side}Sig`] = make('sptv-sig', row);
      el[`${side}SigText`] = make('', el[`${side}Sig`], 'span');
      el[`${side}Num`] = make('sptv-num', row);
      el[`${side}Reds`] = make('sptv-reds', board);
      el[`${side}Agg`] = make('sptv-agg', board);
      row.style.left = '0px';
      row.style.top = `${side === 'home' ? 0 : ROW_H + GAP}px`;
    });
    Object.assign(el.rows.style, { left: `${X0}px`, top: `${Y0}px`, height: `${2 * ROW_H + GAP}px` });
    // Capas da entrada/saída: preto sobre as siglas, ciano sobre os números; e a linha fina.
    el.coverSig = make('sptv-cover is-sig', el.rows);
    el.coverNum = make('sptv-cover is-num', el.rows);
    el.line = make('sptv-line', board);
    el.lineCyan = make('sptv-line-cyan', el.line);
    el.clock = make('sptv-clock', board);
    Object.assign(el.clock.style, { left: `${X0}px`, top: `${Y0 + 2 * (ROW_H + GAP)}px` });
    el.added = make('sptv-added', board);
    Object.assign(el.added.style, { left: `${X0 + 160}px`, top: `${Y0 + 2 * (ROW_H + GAP)}px` });
    // Gol: faixa azul do time (nome + número) e faixa roxa (escudo + GOOOOL).
    el.goalRow = make('sptv-goal-row', board);
    el.goalName = make('sptv-goal-name', el.goalRow);
    el.goalNameText = make('', el.goalName, 'span');
    el.goalNum = make('sptv-num is-goal', el.goalRow);
    el.gol = make('sptv-gol', board);
    el.golCrest = make('sptv-gol-crest', el.gol);
    el.golImg = make('', el.golCrest, 'img');
    el.golImg.alt = '';
    el.golImg.referrerPolicy = 'no-referrer';
    el.golText = make('sptv-gol-text', el.gol);
    el.golLetters = GOL_LETTERS.split('').map(letter => { const node = make('', el.golText, 'span'); node.textContent = letter; return node; });
    [el.goalRow, el.gol].forEach(node => { node.style.left = `${X0}px`; node.style.display = 'none'; });
    el.stat = make('sptv-stat', root);
    el.stat.style.display = 'none';
    el.statHomeCrest = make('sptv-stat-crest is-home', el.stat);
    el.statHomeImg = make('', el.statHomeCrest, 'img');
    el.statHome = make('sptv-stat-pct', el.stat);
    el.statLabel = make('sptv-stat-label', el.stat);
    el.statLabelText = make('', el.statLabel, 'span');
    el.statAway = make('sptv-stat-pct', el.stat);
    el.statAwayCrest = make('sptv-stat-crest is-away', el.stat);
    el.statAwayImg = make('', el.statAwayCrest, 'img');
    [el.statHomeImg, el.statAwayImg].forEach(img => { img.alt = ''; img.referrerPolicy = 'no-referrer'; });
  }

  function setCrest(img, src) {
    if (!src) { img.style.visibility = 'hidden'; img.dataset.src = ''; return; }
    if (img.dataset.src === src) return;
    img.dataset.src = src;
    img.dataset.proxy = '';
    img.style.visibility = '';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = imageUrl(src); return; }
      img.style.visibility = 'hidden';
    };
    img.src = src;
  }

  // Nomes inteiros: uns segundos depois da entrada (como na transmissão) ou pelo "Nome no placar" / campo open.
  function isOpen(now) {
    if (forcedOpen) return true;
    if (phase !== 'shown') return false;
    const t = now - phaseStart;
    return t >= NAMES_AT && t < NAMES_UNTIL;
  }

  function fit(label, room) {
    label.style.transform = '';
    const width = label.scrollWidth;
    if (width > room) label.style.transform = `scaleX(${(room / width).toFixed(3)})`;
  }

  const sigWidth = open => (open ? SIG_OPEN : SIG);

  function paint(now) {
    if (!snap || !el) return;
    const open = isOpen(now);
    ['home', 'away'].forEach(side => {
      const team = snap[side];
      const row = el[`${side}Row`];
      row.classList.toggle('is-open', open);
      const width = sigWidth(open);
      el[`${side}Sig`].style.width = `${width}px`;
      el[`${side}Strip`].style.background = stripPaint(team.colors);
      const text = open ? team.name : team.abbr;
      if (el[`${side}SigText`].textContent !== text) { el[`${side}SigText`].textContent = text; fit(el[`${side}SigText`], SIG_OPEN - 20); }
      el[`${side}Num`].classList.toggle('is-empty', Boolean(snap.empty));
      // Expulsões: cartões à esquerda da faixa (pacote: 16 px, passo 12).
      const reds = el[`${side}Reds`];
      const count = Math.max(0, Math.min(5, team.reds || 0));
      if (reds.childElementCount !== count) { reds.textContent = ''; for (let i = 0; i < count; i += 1) { const card = make('sptv-card', reds, 'i'); card.style.left = `${-25 - i * 12}px`; card.style.zIndex = String(10 - i); } }
      Object.assign(reds.style, { left: `${X0}px`, top: `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px` });
      // Agregado: quadrado ciano colado à linha (anda junto quando a linha estica).
      const agg = el[`${side}Agg`];
      agg.style.display = snap.aggregate ? '' : 'none';
      if (snap.aggregate) {
        agg.textContent = String(snap.aggregate[side]);
        Object.assign(agg.style, { left: `${X0 + STRIP + width + NUM + 5}px`, top: `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px` });
      }
    });
    const clock = snap.clock || { text: '', added: '', word: true };
    el.clock.classList.toggle('is-word', Boolean(clock.word));
    if (el.clock.textContent !== clock.text) el.clock.textContent = clock.text;
    el.added.textContent = clock.added;
    el.added.style.display = clock.added ? '' : 'none';
    // Capas e linha acompanham a largura atual (sigla ou nome).
    const width = sigWidth(open);
    Object.assign(el.coverSig.style, { left: '0px', width: `${STRIP + width}px` });
    Object.assign(el.coverNum.style, { left: `${STRIP + width}px`, width: `${NUM}px` });
    Object.assign(el.line.style, { left: `${X0}px`, width: `${STRIP + width + NUM}px` });
    Object.assign(el.lineCyan.style, { left: `${STRIP + width}px`, width: `${NUM}px` });
  }

  function setNumber(node, old, nu, k) {
    const key = `${old}|${nu}|${k >= 1 ? 1 : k.toFixed(2)}`;
    if (node.dataset.key === key) return;
    node.dataset.key = key;
    if (k >= 1 || old === nu) { node.innerHTML = `<b style="top:0">${nu}</b>`; return; }
    node.innerHTML = `<b style="top:${-ROW_H * k}px">${old}</b><b style="top:${ROW_H - ROW_H * k}px">${nu}</b>`;
  }

  // Entrada (t desde o começo) e saída (o mesmo caminho de volta): valor "aberto" de 0 a 1 em cada etapa.
  function stage(now) {
    if (phase === 'hidden') return { line: 0, thick: 0, open: 0, sig: 0, num: 0, clock: 0 };
    if (phase === 'shown') return { line: 1, thick: 1, open: 1, sig: 1, num: 1, clock: 1 };
    const t = now - phaseStart;
    if (phase === 'entering') {
      return { line: span(t, 0, 180), thick: span(t, 180, 380), open: spanIO(t, 380, 640), sig: span(t, 640, 900), num: span(t, 700, 950), clock: span(t, 900, 1150) };
    }
    // Saída: relógio, capas voltam, fecha na linha, a linha fica branca e some.
    return { clock: 1 - span(t, 0, 180), num: 1 - span(t, 60, 240), sig: 1 - span(t, 100, 300), open: 1 - spanIO(t, 300, 520), thick: 1 - span(t, 520, 640), line: 1 - span(t, 640, 760) };
  }

  function frame(now) {
    if (!el) return;
    paint(now);
    const s = stage(now);
    el.board.style.visibility = phase === 'hidden' ? 'hidden' : '';
    // Linhas abrem do meio (entre as duas) para cima e para baixo.
    const half = (1 - s.open) * 50;
    el.rows.style.clipPath = s.open >= 1 ? '' : `inset(${half.toFixed(2)}% 0 ${half.toFixed(2)}% 0)`;
    el.rows.style.visibility = s.open > 0 ? '' : 'hidden';
    // Capas: o preto corre para a esquerda descobrindo as siglas; o ciano sai dos números.
    el.coverSig.style.display = s.sig < 1 ? '' : 'none';
    el.coverSig.style.clipPath = `inset(0 ${(s.sig * 100).toFixed(2)}% 0 0)`;
    el.coverNum.style.display = s.num < 1 ? '' : 'none';
    el.coverNum.style.clipPath = `inset(0 0 ${(s.num * 100).toFixed(2)}% 0)`;
    // Linha fina: aparece branca, engrossa (preto + ciano) e some quando as linhas abrem.
    const showLine = s.line > 0 && s.open < 0.15;
    el.line.style.display = showLine ? '' : 'none';
    if (showLine) {
      const thick = 3 + 9 * s.thick;
      Object.assign(el.line.style, { top: `${Y0 + ROW_H + GAP / 2 - thick / 2}px`, height: `${thick}px`, background: s.thick > 0.3 ? '#000' : '#e7e6ed' });
      wipe(el.line, phase === 'leaving' ? 1 : s.line);
      el.line.style.opacity = phase === 'leaving' ? String(s.line) : '1';
    }
    ['home', 'away'].forEach(side => {
      el[`${side}Reds`].style.opacity = String(s.sig);
      el[`${side}Agg`].style.opacity = String(s.num);
    });
    wipe(el.clock, s.clock);
    wipe(el.added, s.clock);
    // Números (fora do gol): trocam na hora.
    const target = { home: snap ? snap.homeScore : 0, away: snap ? snap.awayScore : 0 };
    frameGoal(now, target);
    ['home', 'away'].forEach(side => {
      if (goal && goal.side === side) return;
      if (displayed[side] === null || displayed[side] !== target[side]) displayed[side] = target[side];
      setNumber(el[`${side}Num`], displayed[side], displayed[side], 1);
    });
    frameStat(now);
  }

  function frameGoal(now, target) {
    if (!goal) { el.goalRow.style.display = 'none'; el.gol.style.display = 'none'; return; }
    const gt = now - goal.start;
    const other = goal.side === 'home' ? 'away' : 'home';
    const topOf = side => `${Y0 + (side === 'home' ? 0 : ROW_H + GAP)}px`;
    el.goalRow.style.top = topOf(goal.side);
    el.gol.style.top = topOf(other);
    el.goalRow.style.display = '';
    el.gol.style.display = '';
    // Entram da esquerda (com um leve inclinado), seguram e recolhem para a esquerda.
    const back = span(gt, GOAL_MS - 600, GOAL_MS - 150);
    const inRow = span(gt, 0, 420) * (1 - back);
    const inGol = span(gt, 120, 560) * (1 - span(gt, GOAL_MS - 700, GOAL_MS - 250));
    wipe(el.goalRow, inRow);
    wipe(el.gol, inGol);
    el.goalRow.style.transform = `skewX(${(-10 * (1 - span(gt, 0, 420))).toFixed(2)}deg)`;
    el.gol.style.transform = `skewX(${(-10 * (1 - span(gt, 120, 560))).toFixed(2)}deg)`;
    if (el.goalNameText.textContent !== goal.name) { el.goalNameText.textContent = goal.name; fit(el.goalNameText, SIG_GOAL - 24); }
    // Letras do GOOOOL entram girando, uma depois da outra.
    el.golLetters.forEach((node, i) => {
      const k = span(gt, 380 + i * 45, 640 + i * 45);
      node.style.opacity = String(k);
      node.style.transform = `rotate(${(-90 * (1 - k)).toFixed(1)}deg) translateY(${(-14 * (1 - k)).toFixed(1)}px)`;
    });
    // Número na faixa azul: vazio, depois o novo; a linha de baixo já fica com ele.
    const showNew = gt >= 1300;
    const pop = span(gt, 1300, 1550);
    el.goalNum.innerHTML = showNew ? `<b style="top:0;transform:scale(${(0.6 + 0.4 * pop).toFixed(3)});opacity:${pop.toFixed(3)}">${target[goal.side]}</b>` : '';
    if (showNew) displayed[goal.side] = target[goal.side];
    setNumber(el[`${goal.side}Num`], displayed[goal.side], displayed[goal.side], 1);
    if (gt >= GOAL_MS) { goal = null; el.goalRow.style.display = 'none'; el.gol.style.display = 'none'; }
  }

  function frameStat(now) {
    if (!stat) { el.stat.style.display = 'none'; return; }
    el.stat.style.display = '';
    const st = now - stat.start;
    let k = span(st, 0, STAT_IN);
    if (stat.leaving !== undefined) k = Math.min(k, 1 - span(now - stat.leaving, 0, 380));
    wipe(el.stat, k);
    const text = span(st, 250, 550) * (stat.leaving !== undefined ? 1 - span(now - stat.leaving, 0, 200) : 1);
    [el.statHome, el.statLabel, el.statAway].forEach(node => { node.style.opacity = String(text); });
    if (stat.until && now >= stat.until && stat.leaving === undefined) stat.leaving = now;
    if (stat.leaving !== undefined && now - stat.leaving >= 380) { stat = null; el.stat.style.display = 'none'; }
  }

  const busy = now => phase === 'entering' || phase === 'leaving' || goal || stat
    || (phase === 'shown' && !forcedOpen && now - phaseStart < NAMES_UNTIL + 500);

  function loop() {
    cancelAnimationFrame(raf);
    const step = now => {
      if (phase === 'entering' && now - phaseStart >= ENTER_MS + 100) { phase = 'shown'; phaseStart = now; }
      if (phase === 'leaving' && now - phaseStart >= LEAVE_MS) phase = 'hidden';
      frame(now);
      if (busy(now)) raf = requestAnimationFrame(step);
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
      el.board.style.transform = `translate(${Number(module.x) || 0}px, ${Number(module.y) || 0}px) scale(${Number(module.scale) || 1})`;
      const now = performance.now();
      if (visible && !shown) { shown = true; phase = options.still ? 'shown' : 'entering'; phaseStart = options.still ? now - NAMES_UNTIL : now; }
      if (!visible && shown) { shown = false; goal = null; phase = 'leaving'; phaseStart = now; }
      setCrest(el.statHomeImg, snap.home.crest);
      setCrest(el.statAwayImg, snap.away.crest);
      frame(now);
      loop();
    },
    setOpen(value) {
      const next = Boolean(value);
      if (next === forcedOpen) return;
      forcedOpen = next;
      frame(performance.now());
      loop();
    },
    goal(side) {
      if (!shown || !snap || (side !== 'home' && side !== 'away')) return;
      goal = { side, start: performance.now(), name: snap[side].name };
      setCrest(el.golImg, snap[side].crest);
      loop();
    },
    cancelGoal() { goal = null; frame(performance.now()); },
    // Faixa de estatística do Ao vivo (pé da tela): seconds no ar; fixed fica até retirar.
    showStat(view, seconds = 7, fixed = false) {
      if (!el || !view) return;
      el.statLabelText.textContent = view.label;
      el.statHome.textContent = view.home;
      el.statAway.textContent = view.away;
      const now = performance.now();
      stat = { start: now, until: fixed ? 0 : now + Math.max(2, Number(seconds) || 7) * 1000 };
      requestAnimationFrame(() => fit(el.statLabelText, el.statLabel.clientWidth - 8));
      loop();
    },
    hideStat() { if (stat && stat.leaving === undefined) { stat.leaving = performance.now(); loop(); } },
    hide() {
      if (shown) { shown = false; goal = null; phase = 'leaving'; phaseStart = performance.now(); }
      if (stat && stat.leaving === undefined) stat.leaving = performance.now();
      loop();
    },
    debug: () => ({ shown, phase, open: el ? isOpen(performance.now()) : false, goal: Boolean(goal), displayed: { ...displayed }, stat: Boolean(stat) })
  };
  window.PlacarSportv = api;
})();
