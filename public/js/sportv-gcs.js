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
  // Quantos gols (segunda linha do autor, como no ar em 01/12 43:22: "2 GOLS"). count: 'match' (gols dele neste jogo,
  // a partir do 2º), 'competition' (artilharia da competição no Banco) ou 'off'.
  const norm = value => upper(value).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const known = player => Boolean(player && (player.catalogPlayerId || player.number || text(player.name)));
  const samePlayer = (a, b) => known(a) && known(b) && (a.catalogPlayerId && b.catalogPlayerId ? a.catalogPlayerId === b.catalogPlayerId
    : String(a.number || '') === String(b.number || '') && norm(a.name) === norm(b.name));
  function goalsInMatch(events, event, scorer) {
    const list = (events || []).filter(item => item && item.gameId === event.gameId && Number(item.id) <= Number(event.id));
    const undone = goal => list.some(item => item.type === 'goalCancel' && Number(item.id) > Number(goal.id) && (item.data || {}).side === (goal.data || {}).side && Number((item.data || {}).to) < Number((goal.data || {}).to));
    return list.reduce((count, item) => {
      const player = item.type === 'goal' && !undone(item) ? (item.data || {}).scorer : item.type === 'scorer' ? item.data : null;
      return player && !player.ownGoal && samePlayer(player, scorer) ? count + 1 : count;
    }, 0);
  }
  function goalsInCompetition(game, catalog, scorer) {
    const id = game && game.match && game.match.catalogCompetitionId;
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === id);
    if (!competition) return 0;
    const list = Array.isArray(competition.manualScorers) && competition.manualScorers.length ? competition.manualScorers : competition.scorers || [];
    const found = list.find(item => norm(item.name) === norm(scorer.name));
    return found ? Number(found.goals) || 0 : 0;
  }
  function goalsLabel(scorer, event, game, context) {
    if (!scorer || scorer.ownGoal || !context) return '';
    if (context.count === 'competition') { const n = goalsInCompetition(game, context.catalog, scorer); return n > 0 ? `${n} ${n === 1 ? 'GOL' : 'GOLS'} NO CAMPEONATO` : ''; }
    if (context.count === 'off') return '';
    const n = goalsInMatch(context.events, event, scorer);
    return n >= 2 ? `${n} GOLS` : '';
  }
  const author = (game, side, scorer, extra = '') => (playerLine(scorer) ? [gc('author', side, { key: 'goal', name: playerLine(scorer), label: scorer.ownGoal ? 'GOL CONTRA' : extra, ...(extra && !scorer.ownGoal ? { labelSize: 30 } : {}) })] : []);
  const CARD_LABELS = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  function card(game, side, data) {
    const type = CARD_LABELS[data && data.type] ? data.type : 'yellow';
    const coach = data && data.role === 'coach';
    // Pendurado (3º amarelo): depois do "CARTÃO AMARELO" a linha troca para "FORA DO PRÓXIMO JOGO" (vídeo de 01/12, 9:15).
    const next = data && data.suspended === true && type !== 'red' ? 'FORA DO PRÓXIMO JOGO' : '';
    return gc('card', side, { card: type, label: CARD_LABELS[type], name: coach ? upper(data.name) || 'TÉCNICO' : playerLine(data) || teamName(game, side), hold: next ? 7000 : 6000, ...(next ? { next } : {}) });
  }
  // Até cinco trocas por GC (o pacote vai até cinco).
  function subs(game, item, style = 'pair') {
    const pairs = (item && item.pairs) || [];
    const list = [];
    // Desenho de 2026 (01/12, 23:01): uma caixa por troca, quem sai e depois quem entra em destaque.
    // Automático, como no ar: uma troca = essa caixa; duas ou mais juntas = a lista (01/12, 21-37-15, 50:05).
    if (style === 'pairs' || (style !== 'list' && pairs.length < 2)) {
      pairs.forEach(pair => {
        const inName = playerLine({ name: pair.inName, number: pair.inNumber });
        const outName = playerLine({ name: pair.outName, number: pair.outNumber });
        if (inName && outName) list.push(gc('swap', item.side, { key: 'sub', inName, outName, hold: 5200 }));
      });
      if (list.length) return list;
    }
    for (let i = 0; i < pairs.length; i += 5) {
      const part = pairs.slice(i, i + 5);
      const ins = part.map(pair => playerLine({ name: pair.inName, number: pair.inNumber })).filter(Boolean);
      const outs = part.map(pair => playerLine({ name: pair.outName, number: pair.outNumber })).filter(Boolean);
      // No ar: sai aos 3,18 s, entra até 3,8 s e a caixa começa a sair aos 6,02 s.
      if (ins.length || outs.length) list.push(gc('sub', item.side, { team: teamName(game, item.side), ins, outs, hold: ins.length && outs.length ? 4670 : 3300 }));
    }
    return list;
  }
  // VAR: a checagem fica até a decisão (ou o Retirar); a decisão dura 5 s e puxa o GC do cartão, quando há.
  function varItems(game, data) {
    if (data.phase === 'clear') return [];
    const P = (typeof window !== 'undefined' && window.Placar) || {};
    const side = sideOf(data.side);
    if (data.phase === 'check') {
      const kinds = P.VAR_KINDS || { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
      const motive = upper(data.motive);
      return [gc('var', side, { key: 'varCheck', label: data.kind === 'monitor' ? 'REVISÃO NO MONITOR' : 'EM CHECAGEM', name: motive || kinds[data.kind] || 'CHECAGEM DO VAR', tone: '#ffd400', hold: Infinity })];
    }
    const decisions = P.VAR_DECISIONS || {};
    const name = upper(data.decisionText) || decisions[data.decision] || 'DECISÃO DO VAR';
    const list = [gc('var', side, { key: 'varDecision', label: 'DECISÃO', name, tone: /ANULAD|CANCELAD|VERMELHO/.test(name) ? '#f81414' : '#16f516', hold: 5000 })];
    const rules = typeof window !== 'undefined' && window.PlacarRules;
    const chained = rules && rules.varChainedCard ? rules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && (data.side === 'home' || data.side === 'away') && data.name) list.push(card(game, data.side, { type: chained, number: data.number, name: data.name }));
    return list;
  }
  function fromEvent(event, game, context = null) {
    const data = (event && event.data) || {};
    switch (event && event.type) {
      case 'goal': return data.scorer ? author(game, data.side, data.scorer, goalsLabel(data.scorer, event, game, context)) : [];
      case 'scorer': return author(game, data.side, data, goalsLabel(data, event, game, context));
      case 'card': return [card(game, data.side, data)];
      case 'sub': return (data.events || []).flatMap(item => subs(game, item, (context && context.subStyle) || 'auto'));
      case 'var': return varItems(game, data);
      default: return [];
    }
  }

  // Gols com autor de cada lado: a lista do SofaScore manda; sem ela, os acontecimentos (gol anulado tira o último).
  const minuteText = value => { const clean = text(value); return /^\d+(\+\d+)?$/.test(clean) ? `${clean}'` : clean; };
  // Gols por tempo (placar do intervalo/fim, como no ar em 01/12): 1T, 2T e, na prorrogação, 1P e 2P. O minuto do
  // SofaScore "45+2" vira 47' e fica no 1º tempo; sem o tempo do lance, vale o minuto (até 45, 90, 105, 120).
  const PERIOD_TAG = { FIRST_HALF: '1T', SECOND_HALF: '2T', EXTRA_FIRST: '1P', EXTRA_SECOND: '2P' };
  const TAG_ORDER = ['1T', '2T', '1P', '2P'];
  function goalMinute(raw) {
    const clean = text(raw).replace(/['’]/g, '');
    const m = clean.match(/^(\d+)(?:\+(\d+))?$/);
    if (!m) return { base: 0, total: 0, label: clean };
    const total = Number(m[1]) + Number(m[2] || 0);
    return { base: Number(m[1]), total, label: `${total}'` };
  }
  function tagOf(period, base) {
    if (PERIOD_TAG[period]) return PERIOD_TAG[period];
    if (!base) return '';
    return base <= 45 ? '1T' : base <= 90 ? '2T' : base <= 105 ? '1P' : '2P';
  }
  function goalSections(game, events) {
    const goals = [];
    const feed = game && game.sofascore && Array.isArray(game.sofascore.goalList) ? game.sofascore.goalList : [];
    if (feed.length) feed.forEach((goal, order) => { const m = goalMinute(goal.minute); goals.push({ side: sideOf(goal.side), player: goal, minute: m, tag: tagOf('', m.base), order }); });
    else {
      const open = { home: [], away: [] };
      (Array.isArray(events) ? events : []).filter(event => event && game && event.gameId === game.id).forEach((event, order) => {
        const data = event.data || {};
        const side = sideOf(data.side);
        if (event.type === 'goal') { const m = goalMinute(event.minute); const goal = { side, player: data.scorer || null, minute: m, tag: tagOf(event.period, m.base), order }; goals.push(goal); open[side].push(goal); }
        else if (event.type === 'goalCancel') { const gone = open[side].pop(); if (gone) goals.splice(goals.indexOf(gone), 1); }
        else if (event.type === 'scorer') { const target = [...open[side]].reverse().find(goal => !goal.player); if (target) target.player = data; }
      });
    }
    // Nome como no cadastro ("2 Tinga", "10 Josué"), como no ar.
    const name = goal => { const p = goal.player || {}; const line = text(p.name) ? [text(p.number), text(p.name)].filter(Boolean).join(' ') : ''; return line ? `${line}${p.ownGoal ? ' (contra)' : ''}` : ''; };
    const sections = TAG_ORDER.map(tag => ({ tag, rows: goals.filter(goal => goal.tag === tag && name(goal))
      .sort((a, b) => b.minute.total - a.minute.total || b.order - a.order)
      .map(goal => ({ side: goal.side, name: name(goal), minute: goal.minute.label })) })).filter(section => section.rows.length);
    // Sem minuto nenhum (gol digitado sem relógio): um bloco só, sem etiqueta.
    const loose = goals.filter(goal => !goal.tag && name(goal)).map(goal => ({ side: goal.side, name: name(goal), minute: goal.minute.label }));
    if (loose.length) sections.unshift({ tag: '', rows: loose.reverse() });
    // Jogo de tempo único: todos os gols num bloco só, sem a etiqueta do tempo (o mais recente em cima).
    if (Number(game && game.match && game.match.halves) === 1) {
      const all = goals.filter(goal => name(goal)).sort((a, b) => (b.minute.total || 0) - (a.minute.total || 0) || b.order - a.order)
        .map(goal => ({ side: goal.side, name: name(goal), minute: goal.minute.label }));
      return all.length ? [{ tag: '', rows: all }] : [];
    }
    // O tempo mais recente em cima.
    return sections.reverse();
  }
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
  const MOMENTS = { FIRST_HALF: '1º TEMPO', HALF_TIME: 'INTERVALO', SECOND_HALF: '2º TEMPO', REG_END: 'FIM DO TEMPO REGULAMENTAR', EXTRA_FIRST: 'PRORROGAÇÃO', EXTRA_INTERVAL: 'INTERVALO DA PRORROGAÇÃO', EXTRA_SECOND: 'PRORROGAÇÃO', EXTRA_END: 'FIM DA PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'ENCERRADO' };
  function resultView(game, events) {
    const match = (game && game.match) || {};
    const P = (typeof window !== 'undefined' && window.Placar) || {};
    const M = typeof window !== 'undefined' && window.PlacarSportvMoreRules;
    const played = M ? M.penaltiesView(game) : null;
    const done = match.period === 'FINISHED';
    // "Fim de jogo" só leva os pênaltis quando a disputa já tem vencedor.
    const shootout = P.shootoutOutcome && (!played || played.winner) ? P.shootoutOutcome(game) : null;
    // Jogo de tempo único: sem a faixa "1º TEMPO" (não existe 2º).
    const single = Number(match.halves) === 1;
    const moment = shootout && done ? `FIM DE JOGO - PÊNALTIS ${shootout.home} X ${shootout.away}` : (single && match.period === 'FIRST_HALF') ? '' : MOMENTS[match.period] || '';
    // Gols por tempo no intervalo, nos fins de tempo e no fim de jogo (até 14 linhas).
    const pause = ['HALF_TIME', 'REG_END', 'EXTRA_INTERVAL', 'EXTRA_END', 'PENALTY_WAIT', 'PENALTIES', 'FINISHED'].includes(match.period);
    let left = 14;
    const sections = pause ? goalSections(game, events).map(section => { const rows = section.rows.slice(0, Math.max(0, left)); left -= rows.length; return { ...section, rows }; }).filter(section => section.rows.length) : [];
    const rows = sections.flatMap(section => section.rows);
    const score = value => Math.max(0, Math.floor(Number(value) || 0));
    const side = key => ({ name: teamName(game, key), crest: text(teamOf(game, key).crest) });
    return { title: done ? moment : [upper(match.competition), moment].filter(Boolean).join(' - '), rows, sections, home: { ...side('home'), score: score(match.scoreHome) }, away: { ...side('away'), score: score(match.scoreAway) } };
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

  // ---- Movimento do autor medido quadro a quadro (D:\\2026-11-01 18-10-29.mp4, 33:05,82 a 33:10,11; px de 1920): o violeta
  // varre o quadrado, o ciano e o azul-marinho vêm atrás, o escudo desliza da esquerda; o quadro achata (bordas violeta),
  // a barra estica e o nome é revelado da esquerda para a direita. Cartão e substituição usam a mesma entrada.
  function track(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i += 1) {
      if (t <= points[i][0]) { const [a, va] = points[i - 1]; const [b, vb] = points[i]; return va + ((vb - va) * (t - a)) / (b - a); }
    }
    return points[points.length - 1][1];
  }
  const A = {
    violet: [[0, 120], [8, 144], [25, 162], [42, 174], [58, 183], [75, 189], [92, 195], [108, 199], [125, 202], [142, 206], [175, 211], [208, 214], [242, 217], [292, 220], [342, 222], [375, 223], [600, 224]],
    cyan: [[25, 95], [42, 102], [58, 112], [75, 125], [92, 140], [108, 155], [125, 167], [142, 176], [158, 183], [175, 189], [192, 194], [208, 198], [225, 201], [242, 204], [275, 206], [292, 209], [308, 212], [342, 214], [375, 217], [442, 220], [475, 222], [508, 223], [592, 224]],
    navy: [[192, 95], [208, 101], [225, 110], [242, 121], [275, 133], [292, 147], [308, 168], [342, 177], [358, 184], [375, 194], [392, 197], [408, 200], [442, 202], [458, 207], [508, 211], [542, 215], [592, 217], [642, 219], [708, 221], [808, 223], [960, 224]],
    crestX: [[160, 46], [175, 69], [192, 78], [208, 87], [225, 95], [242, 99], [275, 102], [292, 111], [308, 115], [358, 118], [375, 125], [392, 129], [442, 132], [475, 136], [525, 139], [575, 141], [608, 148], [675, 152], [758, 157], [925, 159], [1058, 160], [1075, 159], [1092, 152], [1108, 145], [1142, 138], [1192, 136], [1325, 133], [1900, 133]],
    crestY: [[1000, 940], [1042, 941], [1075, 945], [1108, 950], [1192, 955], [1258, 958], [1358, 961], [1900, 962]],
    crestSize: [[1042, 100], [1092, 104], [1900, 104]],
    crestPad: [[1075, 14], [1142, 12], [1208, 8], [1258, 0]],
    outTop: [[996, 876], [1008, 877], [1042, 878], [1058, 889], [1075, 906]],
    outBottom: [[996, 1004], [1042, 1001], [1058, 991], [1075, 978]],
    top: [[996, 876], [1008, 881], [1025, 888], [1042, 889], [1058, 906], [1225, 908], [1258, 911], [1292, 914], [1325, 916], [1358, 917], [1900, 920]],
    bottom: [[996, 1004], [1008, 1000], [1025, 990], [1042, 990], [1058, 976], [1075, 978], [1108, 980], [1142, 984], [1192, 989], [1225, 993], [1258, 997], [1292, 999], [1325, 1001], [1358, 1002], [1500, 1003], [1900, 1004]],
    right: [[1058, 224], [1075, 250], [1092, 296], [1108, 320], [1125, 345], [1142, 373], [1158, 391], [1192, 421], [1208, 432], [1225, 442], [1242, 453], [1258, 462], [1275, 473], [1292, 482], [1308, 490], [1325, 497], [1342, 504], [1358, 510], [1392, 521], [1425, 531], [1458, 539], [1492, 545], [1525, 551], [1650, 563], [1900, 571]],
    textX: [[1225, -18], [1242, -16], [1292, -11], [1325, -9], [1408, -6], [1492, -2], [1650, 0]],
    reveal: [[1212, 199], [1225, 220], [1242, 277], [1258, 319], [1275, 356], [1292, 389], [1308, 412], [1325, 437], [1342, 458], [1358, 477], [1392, 500], [1450, 545], [1520, 590]],
    outY: [[0, 0], [17, 1], [33, 4], [50, 6], [83, 12], [100, 18], [117, 23], [150, 28], [167, 34], [190, 46]],
    outA: [[135, 1], [167, 0.65], [190, 0]]
  };
  const AUTHOR_END = 4125;
  const GC_OUT = 190;
  function gcAt(t) { const out = {}; Object.keys(A).filter(key => !/^out[YA]/.test(key)).forEach(key => { out[key] = track(A[key], t); }); return out; }
  function gcOut(t) { return { y: track(A.outY, t), alpha: track(A.outA, t) }; }

  window.PlacarSportvGcRules = { gcAt, gcOut, AUTHOR_END, playerLine, fromEvent, varItems, scorerLists, resultView, resultStep };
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

  const STRETCH_END = 1350;
  const BASE = { top: 920, bottom: 1004, right: 571, text: 217 };
  const SHAPES = { author: { x: 95, y: 920, w: 476, h: 84, text: 217 }, card: { x: 93, y: 943, w: 415, h: 83, text: 234 }, var: { x: 94, y: 888, w: 780, h: 112, text: 235 }, swap: { x: 95, y: 942, w: 580, h: 89, text: 222 } };
  // Setas da substituição (01/12, 23:01): vermelha ▼ de quem sai; depois branca ▲ de quem entra e ▼ cinza pequena.
  const arrow = (up, color) => `<svg viewBox="0 0 48 44" width="100%" height="100%" preserveAspectRatio="none"><path d="${up ? 'M24 0L48 44H0Z' : 'M0 0H48L24 44Z'}" fill="${color}"/></svg>`;
  const SWAP_AT = 3200;

  let root = null;
  let game = null;
  let alone = false;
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
      // Cartão com "FORA DO PRÓXIMO JOGO": a caixa vai até x 530, como no ar (01/12, 9:19).
      : item.kind === 'card' && item.next ? { ...SHAPES.card, w: 437 } : SHAPES[item.kind];
    const el = { node, shape };
    el.flashViolet = make('sptv-gc-violet', node);
    el.flashCyan = make('sptv-gc-cyan', node);
    el.bar = make('sptv-gc-bar', node);
    el.crest = make('sptv-gc-crest', node);
    if (item.kind === 'var') { el.img = make('sptv-gc-var', el.crest); el.img.textContent = 'VAR'; el.crest.classList.add('is-var'); }
    else el.img = crestImg(el.crest, text(team.crest));
    el.text = make('sptv-gc-layer', node);
    const right = shape.x + shape.w - 12;
    const room = right - shape.text;
    if (item.kind === 'author') {
      if (item.label) {
        label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y + 4, room, 52, 39);
        label(el.text, 'sptv-gc-label', item.label, shape.text, shape.y + 48, room, 34, item.labelSize || 25);
      } else label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y, room, shape.h, 40);
    } else if (item.kind === 'var') {
      label(el.text, 'sptv-gc-label is-cyan', item.label, shape.text + 6, shape.y + 6, room, 40, 30);
      label(el.text, 'sptv-gc-name', item.name, shape.text + 6, shape.y + 46, room, 54, 46);
      const tone = make('', el.text);
      box(tone, 224, shape.y + shape.h - 8, shape.x + shape.w - 224, 8);
      tone.style.background = item.tone;
    } else if (item.kind === 'card') {
      label(el.text, 'sptv-gc-name', item.name, shape.text, shape.y + 2, room, 46, 38);
      const square = make('sptv-gc-card', el.text);
      box(square, 234, 993, item.card === 'secondYellow' ? 36 : 24, 33);
      square.style.background = item.card === 'secondYellow' ? 'linear-gradient(90deg,#f9ff09 50%,#f81414 50%)' : item.card === 'red' ? '#f81414' : '#f9ff09';
      const x = item.card === 'secondYellow' ? 283 : 271;
      el.cardLabel = label(el.text, 'sptv-gc-label', item.label, x, 989, right - x, 36, 26);
      if (item.next) { el.cardNext = label(el.text, 'sptv-gc-label', item.next, x, 989, right - x, 36, 26); el.cardNext.style.opacity = '0'; }
    } else if (item.kind === 'swap') {
      // Primeiro quem sai em destaque (grande, cinza, seta vermelha); depois quem entra (grande, branco, seta branca).
      const room2 = 600 - shape.text;
      el.swapA = make('sptv-gc-swap', el.text);
      label(el.swapA, 'sptv-gc-name', item.inName, shape.text, shape.y + 8, room2, 34, 27);
      label(el.swapA, 'sptv-gc-name is-out', item.outName, shape.text, shape.y + 34, room2, 54, 46);
      const mark = (parent, x, y, w, h, html) => { const node = make('sptv-gc-arrow', parent); box(node, x, y, w, h); node.innerHTML = html; };
      mark(el.swapA, 607, shape.y + 22, 48, 44, arrow(false, '#f81414'));
      el.swapB = make('sptv-gc-swap', el.text);
      label(el.swapB, 'sptv-gc-name', item.inName, shape.text, shape.y + 2, room2, 56, 46);
      label(el.swapB, 'sptv-gc-name is-out', item.outName, shape.text, shape.y + 54, room2, 32, 26);
      mark(el.swapB, 607, shape.y + 6, 44, 40, arrow(true, '#e4e4ea'));
      mark(el.swapB, 616, shape.y + 58, 26, 22, arrow(false, '#8f91ad'));
      el.swapB.style.opacity = '0';
    } else {
      // Lista (2026): só o nome do time no cabeçalho; nas linhas, quem sai (▼ vermelha) e depois quem entra (▲ ciano).
      label(el.text, 'sptv-gc-team', item.team, shape.text, shape.y + 2, room, shape.h, 50);
      const pages = [item.outs, item.ins].filter(list => list.length);
      el.rows = Array.from({ length: Math.max(item.ins.length, item.outs.length) }, (_, i) => {
        const row = make('sptv-gc-row', node);
        box(row, shape.x, shape.y + 90 + i * 58, shape.w, 56);
        const name = make('sptv-gc-name', row);
        box(name, 26, 0, 380, 56);
        Object.assign(name.style, { lineHeight: '58px', fontSize: '37px', overflow: 'hidden' });
        const texts = pages.map(list => { const inner = make('', name, 'span'); inner.textContent = list[i] || ''; Object.assign(inner.style, { position: 'absolute', left: '0', top: '0', whiteSpace: 'nowrap' }); squeeze(inner, 380); return inner; });
        const arrows = pages.map(list => { const mark = make(`sptv-gc-arrow is-${list === item.ins ? 'in' : 'out'}`, row); box(mark, 423, 11, 40, 34); return mark; });
        return { row, texts, arrows, has: pages.map(list => Boolean(list[i])) };
      });
    }
    return el;
  }

  // Substituição em lista, medida no ar (01/12, 21-37-15, 50:13): enquanto o escudo ainda está no quadrado, as linhas
  // abrem dele (400–1000 ms), os nomes entram da esquerda e as setas crescem; o cabeçalho estica depois (entrada comum).
  // Na troca as linhas ficam: quem sai some (3180–3380) e quem entra desliza da esquerda (3420–3820).
  const SUB = {
    left: [[400, -46], [470, -26], [530, -16], [600, -10], [670, -6], [730, 0]],
    right: [[400, 124], [470, 310], [530, 410], [600, 466], [670, 502], [730, 526], [800, 544], [870, 558], [930, 562], [1000, 574]],
    text: [[730, -90], [800, -45], [870, -20], [930, -8], [1000, 0]],
    arrow: [[760, 0], [800, 0.25], [870, 0.6], [930, 0.85], [1000, 1]],
    swap: 3180,
    textIn: [[0, -250], [30, -170], [100, -130], [130, -110], [180, -75], [230, -50], [260, -24], [300, -14], [330, -6], [400, 0]]
  };
  function paintPage(el, item, t) {
    const second = el.rows.length && el.rows[0].texts.length > 1 && t >= SUB.swap;
    const fade = second ? Math.max(0, Math.min(1, (t - SUB.swap) / 200)) : 0;
    const enter = t - SUB.swap - 240;
    el.rows.forEach((row, i) => {
      // Linha em x 94–574: começa encostada à esquerda (x 48) e estreita, abre até a direita (r em px da tela).
      const l = track(SUB.left, t);
      const r = track(SUB.right, t);
      row.row.style.display = t < 400 ? 'none' : '';
      row.row.style.clipPath = `inset(0 ${Math.max(0, 574 + l - r).toFixed(1)}px 0 0)`;
      row.row.style.transform = l < 0 ? `translateX(${l.toFixed(1)}px)` : '';
      row.texts.forEach((node, k) => {
        if (k === 0) {
          node.style.visibility = t < 730 || !row.has[0] ? 'hidden' : '';
          node.style.transform = `translateX(${track(SUB.text, t).toFixed(1)}px)`;
          node.style.opacity = String(1 - fade);
        } else {
          node.style.visibility = enter < 0 || !row.has[1] ? 'hidden' : '';
          node.style.transform = `translateX(${track(SUB.textIn, enter).toFixed(1)}px)`;
        }
      });
      row.arrows.forEach((node, k) => {
        const size = k === 0 ? track(SUB.arrow, t) * (1 - fade) : track([[50, 0], [130, 1]], enter);
        node.style.display = size > 0 && row.has[k] ? '' : 'none';
        node.style.transform = `scale(${size.toFixed(3)})`;
      });
    });
  }

  // Instante em que a peça começa a sair (o autor sai no tempo do ar; as outras, depois do tempo delas).
  const leaveTime = item => (item.kind === 'author' ? AUTHOR_END : STRETCH_END + item.hold);
  function finishGc(target) { if (current !== target) return; if (target.el) target.el.node.remove(); current = null; next(); }
  let frozen = null;
  let resultFrozen = null;
  // Autor do gol como no ar em 01/12 (37:06): o quadrado do escudo fica menos tempo parado que na medida de 01/11
  // (bordas somem em 470 ms, achata em 860, completo em 1230): o relógio da animação corre mais nesse trecho.
  const AUTHOR_WARP = [[0, 0], [300, 300], [470, 790], [860, 1050], [100000, 100190]];
  function frameGc(at) {
    if (!current || !current.el) return;
    const { item, el } = current;
    const s = el.shape;
    const raw = frozen === null ? at - current.start : frozen;
    const t = item.kind === 'author' ? track(AUTHOR_WARP, raw) : raw;
    const a = gcAt(t);
    // Peças de outra altura (cartão, substituição): mesma entrada, encaixada no lugar delas.
    const shift = s.y + s.h - BASE.bottom;
    const ramp = Math.max(0, Math.min(1, (t - 1075) / 285));
    const left = s.x;
    const top = a.top + shift + (s.y - BASE.top - shift) * ramp;
    const bottom = a.bottom + shift;
    const stretch = x => (x <= 224 ? x : 224 + ((x - 224) * (s.x + s.w - 224)) / (BASE.right - 224));
    const square = t < 1070;
    const edge = square ? a.navy : stretch(a.right);
    const outTop = a.outTop + shift;
    const outHeight = a.outBottom - a.outTop;
    // Violeta por baixo, ciano e azul-marinho por cima (no achatar, sobra a borda violeta).
    box(el.flashViolet, left, outTop, square ? Math.max(0, a.violet - 95) : 0, outHeight);
    el.flashViolet.style.opacity = t < 25 ? '0.6' : '';
    box(el.flashCyan, left, outTop, t < 1000 ? Math.max(0, a.cyan - 95) : 0, outHeight);
    box(el.bar, left, top, Math.max(0, edge - 95), bottom - top);
    // Escudo: desliza da esquerda dentro do quadrado; depois vai para a ponta e a barra corta.
    const pad = t < 1058 ? 0 : a.crestPad;
    const clipTop = t < 1058 ? outTop : top;
    const clipBottom = t < 1058 ? a.outBottom + shift : bottom + pad;
    const size = a.crestSize * (s.h > 86 && t > 1075 ? 1 + 0.04 * ramp : 1);
    const cy = a.crestY + shift + ((s.y + s.h / 2) - (BASE.top + BASE.bottom) / 2 - shift) * ramp;
    box(el.crest, left, clipTop, t < 160 ? 0 : square || item.kind === 'var' ? 129 : Math.max(129, edge - 95), clipBottom - clipTop);
    Object.assign(el.img.style, { width: `${size}px`, height: `${size}px`, left: `${(a.crestX - size / 2 - 95).toFixed(2)}px`, top: `${(cy - size / 2 - clipTop).toFixed(2)}px` });
    if (item.kind === 'var' && t > 900) el.img.style.left = `${((129 - size) / 2).toFixed(2)}px`;
    // Texto revelado da esquerda para a direita.
    const reveal = 199 + (a.reveal - 199) * ((s.x + s.w - 199) / (BASE.right - 199));
    el.text.style.visibility = t < 1212 ? 'hidden' : '';
    el.text.style.clipPath = t >= 1520 ? '' : `inset(0 ${(1920 - reveal).toFixed(1)}px 0 0)`;
    el.text.style.transform = a.textX ? `translateX(${a.textX.toFixed(2)}px)` : '';
    if (item.kind === 'sub') paintPage(el, item, t);
    // Substituição: a ênfase passa de quem sai para quem entra em ~150 ms (medido: 1386,5 → 1386,65).
    if (el.swapB) {
      const k = Math.max(0, Math.min(1, (t - SWAP_AT) / 150));
      el.swapA.style.opacity = String(1 - k);
      el.swapB.style.opacity = String(k);
    }
    // Troca da segunda linha do cartão: fusão com desfoque, 1 s depois do texto (medido: 557,87 → 558,13).
    if (el.cardNext) {
      const k = Math.max(0, Math.min(1, (t - 2200) / 260));
      Object.assign(el.cardLabel.style, { opacity: String(1 - k), filter: k > 0 && k < 1 ? `blur(${(k * 3).toFixed(1)}px)` : '' });
      Object.assign(el.cardNext.style, { opacity: String(k), filter: k > 0 && k < 1 ? `blur(${((1 - k) * 3).toFixed(1)}px)` : '' });
    }
    // Fora: desce um pouco e some, rápido.
    if (current.leaveAt === undefined && frozen === null && t >= leaveTime(item)) current.leaveAt = at;
    if (current.leaveAt !== undefined) {
      const out = at - current.leaveAt;
      const o = gcOut(out);
      el.node.style.transform = `translateY(${o.y.toFixed(2)}px)`;
      el.node.style.opacity = o.alpha.toFixed(3);
      if (out >= GC_OUT) finishGc(current);
    }
  }

  // Placar do intervalo/fim (pacote: 390–1528): linha dos times, filete ciano, faixa navy; gols e título em cima.
  function buildResult(view) {
    const node = make('sptv-res', root);
    // Um gol por linha, agrupados por tempo (o mais recente em cima); minuto em ciano no meio (em cima do x), casa à
    // esquerda, visitante à direita; etiqueta do tempo na última linha do bloco, à esquerda, e filete ciano embaixo.
    const sections = view.sections || [];
    const n = view.rows.length;
    const rowH = n > 6 ? Math.max(28, Math.floor(300 / n) - 2) : 48;
    const rowStep = rowH + 2;
    const LINE = 4;
    const height = n * rowStep + sections.length * LINE;
    const titleTop = 830 - (n ? height + 4 : 0);
    const el = { node, title: label(node, 'sptv-res-title', view.title, 551, titleTop, 815, 57), rows: [] };
    let y = titleTop + 61;
    const tags = [];
    el.tags = tags;
    sections.forEach(section => {
      section.rows.forEach((row, i) => {
        const last = i === section.rows.length - 1;
        const line = make('sptv-res-row', node);
        box(line, 496, y, 870, rowH + (last ? LINE + 2 : 0));
        if (n > 6) line.style.fontSize = `${Math.max(20, Math.round(rowH * 0.62))}px`;
        const band = make('sptv-res-band', line);
        box(band, 55, 0, 815, rowH);
        if (n > 6) band.style.fontSize = line.style.fontSize;
        const home = row.side === 'home';
        label(band, `sptv-res-goal is-${home ? 'home' : 'away'}`, row.name, home ? 12 : 461, 0, home ? 357 : 342, rowH);
        label(band, 'sptv-res-minute', row.minute, home ? 386 : 389, 0, 52, rowH);
        if (last && section.tag) tags.push(label(line, 'sptv-res-tag', section.tag, 0, 0, 55, rowH));
        if (last) box(make('sptv-res-line', line), 0, rowH + 1, 870, LINE);
        el.rows.push(line);
        y += rowStep + (last ? LINE : 0);
      });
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
    el.cyan = make('sptv-res-cyan', el.main);
    el.navy = make('sptv-res-navy', el.main);
    el.crests = [...el.main.querySelectorAll('.sptv-res-crest')];
    el.names = [...el.main.querySelectorAll('.sptv-res-name')];
    el.scores = [el.home, el.away];
    // Abertura do ar (01/12, 21-37-15, 1:01:05): as duas caixas dos escudos no meio (a do Resultado).
    const texts = window.PlacarSportvTexts;
    el.opener = texts && texts.opener ? texts.opener(node, [view.home.crest, view.away.crest]) : null;
    return el;
  }
  // Faixa do placar acompanhando as caixas: abre do meio (largura da faixa do Resultado), nomes e números depois;
  // título e gols abrem do meio da linha para cima e para baixo; a etiqueta do tempo por último. Sai descendo e sumindo.
  const RES = {
    width: [[0, 0.5], [33, 0.55], [50, 0.86], [100, 0.88], [150, 0.95], [200, 0.97], [250, 0.985], [300, 1]],
    name: [[60, 0], [150, 0.15], [250, 0.45], [350, 0.75], [420, 1]],
    score: [[350, 0], [366, 0.5], [416, 0.9], [480, 1]],
    rows: [[230, 0], [260, 0.12], [300, 0.4], [340, 0.75], [380, 1]],
    tag: [[440, 0], [480, 0.6], [510, 1]]
  };
  function paintResultOpen(el, t) {
    const u = el.opener.paint(t);
    el.opener.node.style.display = u >= 300 ? 'none' : '';
    const w = 1139 * (u >= 50 ? track(RES.width, u) : 0);
    el.main.style.visibility = u >= 50 ? '' : 'hidden';
    el.main.style.clipPath = `inset(0 ${((1139 - w) / 2).toFixed(1)}px 0 ${((1139 - w) / 2).toFixed(1)}px)`;
    el.crests.forEach(node => { node.style.visibility = u >= 300 ? '' : 'hidden'; });
    el.names.forEach(node => { node.style.opacity = track(RES.name, u).toFixed(3); });
    el.scores.forEach((node, i) => { const k = track(RES.score, u); node.style.opacity = k.toFixed(3); node.style.transform = `translateX(${((1 - k) * (i ? -26 : 26)).toFixed(1)}px)`; });
    [el.cyan, el.navy].forEach(node => { node.style.visibility = u >= 230 ? '' : 'hidden'; });
    const k = track(RES.rows, u);
    const cut = ((1 - k) * 50).toFixed(2);
    [el.title, ...el.rows].forEach(node => { node.style.clipPath = k >= 1 ? '' : `inset(${cut}% 0 ${cut}% 0)`; });
    el.tags.forEach(node => { node.style.opacity = track(RES.tag, u).toFixed(3); });
  }
  function leaveResult(at) {
    const out = at - result.leaveAt;
    const o = gcOut(out);
    result.el.node.style.transform = `translateY(${o.y.toFixed(2)}px)`;
    result.el.node.style.opacity = o.alpha.toFixed(3);
    if (out >= GC_OUT) { result.el.node.remove(); result = null; if (changed) changed(); next(); }
  }
  function frameResult(at) {
    if (!result) return;
    const t = resultFrozen !== null ? resultFrozen : at - result.start;
    const { el } = result;
    if (result.until && at >= result.until && result.leaveAt === undefined) result.leaveAt = at;
    if (el.opener) { paintResultOpen(el, t); if (result.leaveAt !== undefined) leaveResult(at); return; }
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
    if (!live || result || !dbg || (dbg.phase !== 'shown' && !alone) || dbg.goal) { if (live) waitTimer = setTimeout(next, 200); return; }
    const item = queue.shift();
    if (item.kind === 'stat') { current = { item, el: null, start: now() }; sportv().showStat(item.view, item.seconds, item.fixed); }
    else {
      const target = { item, el: build(item), start: now() };
      current = target;
      // O fim vem também pelo tempo: o navegador pode atrasar o desenho e a fila não pode travar.
      // A checagem do VAR não tem hora para sair.
      if (Number.isFinite(leaveTime(item))) setTimeout(() => { if (frozen === null) finishGc(target); }, leaveTime(item) + GC_OUT + 400);
    }
    loop();
  }
  function dismiss() {
    if (!current) return;
    if (current.item.kind === 'stat') { if (sportv()) sportv().hideStat(); } else if (current.leaveAt === undefined) { const target = current; target.leaveAt = now(); setTimeout(() => finishGc(target), GC_OUT + 300); }
    loop();
  }

  window.PlacarSportvGcs = {
    mount(target) { if (target && root !== target) { root = target; root.textContent = ''; } },
    setGame(value) { game = value; },
    // free: fonte só de artes, sem o placar para esperar.
    setLive(value, free = false) {
      const was = live;
      alone = Boolean(free);
      live = Boolean(value);
      if (!live && was) dismiss();
      if (live) next();
    },
    play(item) {
      if (!item) return;
      // A decisão (ou outra checagem) tira a checagem do ar.
      if (item.kind === 'var') { queue = queue.filter(entry => entry.key !== 'varCheck'); if (current && current.item.key === 'varCheck') dismiss(); }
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
    // Quadro fixo (testes e comparação com o vídeo).
    freeze(t) { frozen = t; if (current) frameGc(now()); if (t === null) loop(); },
    freezeResult(t) { resultFrozen = t; if (result) frameResult(now()); },
    debug: () => ({ showing: current ? current.item.key : null, queue: queue.length, live, result: Boolean(result) })
  };
})();
