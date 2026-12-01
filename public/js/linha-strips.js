(function () {
  'use strict';

  // Faixas do Modelo Linha embaixo da barra: autor do gol, cartão, substituição, VAR e copa. Cada acontecimento da
  // central vira uma faixa (linhas de pílulas encadeadas); o desenho toca uma por vez, em fila.

  // ---- Regras puras (testadas) ----
  // Strip = { key, lines: Pill[][], hold (ms), sticky?, clear? }
  // Pill = { tone: black|grey|light|dark|team|verdict|red, text?, num?, small?, icon?, crest?, bg?, color? }
  const L = () => window.PlacarLinhaRules;
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const liftBlack = value => L().liftBlack(value);
  const CANCELLED = ['goalCancelled', 'penaltyCancelled', 'cardCancelled'];
  const VAR_KINDS = { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };

  function teamOf(game, side) {
    const snap = L().linhaSnapshot(game);
    const team = snap[side === 'away' ? 'away' : 'home'];
    const raw = ((game && game.teams) || {})[side === 'away' ? 'away' : 'home'] || {};
    return { ...team, name: upper(raw.name) || team.abbr, rawText: /^#[0-9a-f]{6}$/i.test(raw.textColor || '') ? raw.textColor.toLowerCase() : '#ffffff' };
  }

  // Pílula na cor do time: preto vira cinza escuro; o texto é o que se lê nesse fundo.
  function teamPill(team, extra = {}) {
    const bg = liftBlack(team.primary);
    return { tone: 'team', bg, color: L().teamTextColor(bg, team.rawText || team.text, team.secondary), crest: team.crest || '', ...extra };
  }

  const playerName = (player, team) => upper(player && player.name) || (player && player.number ? `Nº ${player.number}` : team.name);
  const known = player => Boolean(player.catalogPlayerId || player.number || upper(player.name));
  const samePlayer = (a, b) => known(a) && known(b) && (a.catalogPlayerId && b.catalogPlayerId ? a.catalogPlayerId === b.catalogPlayerId
    : String(a.number || '') === String(b.number || '') && upper(a.name) === upper(b.name));

  // Quantos gols esse jogador já tem no jogo, contando este (pela lista da central). Gol desfeito depois por uma
  // correção do mesmo lado (o placar voltou para baixo dele) não conta.
  function goalOrder(events, gameId, scorer, uptoId) {
    const list = (events || []).filter(event => event.gameId === gameId && Number(event.id) <= Number(uptoId));
    const undone = goal => list.some(event => event.type === 'goalCancel' && Number(event.id) > Number(goal.id)
      && (event.data || {}).side === (goal.data || {}).side && Number((event.data || {}).to) < Number((goal.data || {}).to));
    return list.reduce((count, event) => {
      const player = event.type === 'goal' && !undone(event) ? (event.data || {}).scorer : event.type === 'scorer' ? event.data : null;
      // Gol contra não conta como gol do jogador.
      return player && !player.ownGoal && samePlayer(player, scorer) ? count + 1 : count;
    }, 0);
  }

  function scorerStrip(game, side, scorer, minute, order) {
    const team = teamOf(game, side);
    const line = [{ tone: 'black', icon: 'ball' }, teamPill(team, { text: playerName(scorer, team) }), { tone: 'grey', text: minute || '', num: true }];
    if (scorer && scorer.ownGoal) line.push({ tone: 'light', text: 'GOL CONTRA' });
    else if (order >= 2) line.push({ tone: 'light', text: `${order}º GOL NO JOGO` });
    return { key: 'scorer', lines: [line], hold: 5000 };
  }

  function cardStrip(game, side, card, minute) {
    const team = teamOf(game, side);
    const type = ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow';
    const line = [{ tone: 'black', icon: type }, teamPill(team, { text: playerName(card, team) }), { tone: 'grey', text: minute || '', num: true }];
    if (card.role === 'coach') line.push({ tone: type === 'yellow' ? 'grey' : 'red', text: type === 'yellow' ? 'TÉCNICO' : 'TÉCNICO EXPULSO' });
    else if (type === 'secondYellow') line.push({ tone: 'red', text: 'EXPULSO' });
    return { key: 'card', lines: [line], hold: 5000 };
  }

  function subStrip(game, side, pairs) {
    const team = teamOf(game, side);
    const lines = [[teamPill(team, { text: 'SUBSTITUIÇÃO', small: true })]];
    (pairs || []).forEach(pair => {
      lines.push([{ tone: 'black', icon: 'up' }, teamPill(team, { text: playerName({ name: pair.inName, number: pair.inNumber }, team), crest: '' })]);
      lines.push([{ tone: 'black', icon: 'down' }, { tone: 'dark', text: playerName({ name: pair.outName, number: pair.outNumber }, team) }]);
    });
    return { key: 'sub', lines, hold: 6000 };
  }

  function varStrips(game, data, minute) {
    if (data.phase === 'clear') return [{ key: 'varClear', lines: [], hold: 0, clear: true }];
    const kinds = (window.Placar && window.Placar.VAR_KINDS) || VAR_KINDS;
    if (data.phase === 'check') {
      const line = [{ tone: 'black', icon: 'var' }, { tone: 'grey', icon: 'dot', text: kinds[data.kind] || kinds.check }];
      if (upper(data.motive)) line.push({ tone: 'light', text: upper(data.motive) });
      return [{ key: 'varCheck', lines: [line], hold: 0, sticky: true }];
    }
    const side = data.side === 'home' || data.side === 'away' ? data.side : '';
    const decisions = (window.Placar && window.Placar.VAR_DECISIONS) || {};
    const verdict = { tone: 'verdict', text: upper(data.decisionText) || decisions[data.decision] || '' };
    if (data.decision !== 'custom') verdict.icon = CANCELLED.includes(data.decision) ? 'cross' : 'check';
    const line = [{ tone: 'black', icon: 'var' }];
    if (side) line.push(teamPill(teamOf(game, side), { text: '' }));
    line.push(verdict);
    const strips = [{ key: 'varDecision', lines: [line], hold: 5000 }];
    const chained = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && side && data.name) strips.push(cardStrip(game, side, { type: chained, number: data.number, name: data.name }, minute));
    return strips;
  }

  function fromEvent(event, game, context = {}) {
    const data = (event && event.data) || {};
    const minute = (event && event.minute) || '';
    switch (event && event.type) {
      case 'goal':
        return data.scorer ? [scorerStrip(game, data.side, data.scorer, minute, goalOrder(context.events, event.gameId, data.scorer, event.id))] : [];
      case 'scorer':
        return [scorerStrip(game, data.side, data, minute, goalOrder(context.events, event.gameId, data, event.id))];
      case 'card':
        return [cardStrip(game, data.side, data, minute)];
      case 'sub':
        return (data.events || []).map(item => subStrip(game, item.side, item.pairs));
      case 'var':
        return varStrips(game, data, minute);
      default:
        return [];
    }
  }

  // Copa: volta = título · VOLTA + agregado; ida = título + "1º JOGO"; jogo único = só o título.
  function cupStrip(game, catalog) {
    const K = window.PlacarKnockout;
    const id = game && game.match && game.match.catalogCompetitionId;
    const competition = K && id && ((catalog && catalog.competitions) || []).find(item => item.id === id);
    const strip = competition ? K.tieStripRows(competition, game, catalog) : null;
    if (!strip) return null;
    const row = label => strip.rows.find(item => item.label === label);
    const total = row('AGREGADO');
    let line;
    if (total) line = [{ tone: 'black', text: `${strip.title} · VOLTA` }, { tone: 'grey', text: 'AGREGADO' }, { tone: 'light', text: `${total.home} – ${total.away}`, num: true }];
    else if (row('IDA') && !row('VOLTA')) line = [{ tone: 'black', text: strip.title }, { tone: 'grey', text: '1º JOGO' }];
    else line = [{ tone: 'black', text: strip.title }];
    return { key: 'cup', lines: [line], hold: 8000 };
  }

  // Estatística do placar (statShow) no Linha: tempo do painel; fixa fica até retirar.
  function statStrip(game, stat, seconds = 7, fixed = false) {
    if (!stat) return null;
    const home = teamOf(game, 'home');
    const away = teamOf(game, 'away');
    const line = [teamPill(home, { text: String(stat.home), num: true }), { tone: 'black', text: upper(stat.label) }, teamPill(away, { text: String(stat.away), num: true })];
    return { key: 'stat', lines: [line], hold: Math.max(1, Number(seconds) || 7) * 1000, sticky: Boolean(fixed) };
  }

  window.PlacarLinhaStripRules = { liftBlack, teamPill, goalOrder, fromEvent, cupStrip, statStrip };
  if (typeof document === 'undefined') return;

  // ---- Desenho: uma faixa por vez, em fila; espera o GOOOOL; a checagem do VAR fica até a decisão ou "limpar". ----
  const EASE = 'cubic-bezier(.42,0,0,1)';
  const TUCK = 15;
  const ENTER = 450;
  const LEAVE = 350;
  let layer = null;
  let queue = [];
  let current = null;
  let box = null;
  let timer = null;
  let waiting = null;
  let leaving = false;

  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  // O fim fica no estilo (a animação só cobre o caminho), como na barra: redesenha bem no navegador do OBS.
  const once = (node, frames, duration, delay, end) => {
    const animation = node.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
    animation.finished.then(() => { node.style.transform = end.transform; node.style.opacity = end.opacity; animation.cancel(); }).catch(() => {});
    node.style.transform = end.transform;
    node.style.opacity = end.opacity;
    return animation;
  };

  const BALL = '<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="14" fill="#fff"/><polygon points="15,8 21.6,12.8 19.1,20.6 10.9,20.6 8.4,12.8" fill="#111"/><path d="M15 8V2M21.6 12.8l5.6-1.8M19.1 20.6l3.4 4.9M10.9 20.6l-3.4 4.9M8.4 12.8 2.8 11" stroke="#111" stroke-width="2"/></svg>';

  function icon(name, pill) {
    if (name === 'ball') { const span = make('ls-ball', pill, 'span'); span.innerHTML = BALL; return; }
    if (name === 'yellow' || name === 'red') { make(`ls-card ls-card-${name}`, pill, 'span'); return; }
    if (name === 'secondYellow') { make('ls-card ls-card-yellow ls-card-back', pill, 'span'); make('ls-card ls-card-red', pill, 'span'); return; }
    if (name === 'up' || name === 'down') { make(`ls-arrow ls-arrow-${name}`, pill, 'span').textContent = name === 'up' ? '▲' : '▼'; return; }
    if (name === 'var') { make('ls-var', pill, 'span').textContent = 'VAR'; return; }
    if (name === 'dot') { make('ls-dot', pill, 'span'); return; }
    if (name === 'check' || name === 'cross') { make(`ls-mark ls-mark-${name}`, pill, 'span').textContent = name === 'check' ? '✓' : '✕'; }
  }

  function crest(src, pill, alone) {
    const img = make(`ls-crest${alone ? ' is-alone' : ''}`, pill, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; } else img.remove(); };
  }

  function pillNode(pill, row) {
    const iconOnly = pill.icon && !pill.text && pill.icon !== 'dot';
    const node = make(`ls-pill ls-${pill.tone}${iconOnly ? ' ls-icon' : ''}${pill.icon === 'var' ? ' is-var' : ''}`, row);
    if (pill.tone === 'team') { node.style.background = pill.bg; node.style.color = pill.color; }
    if (pill.icon) icon(pill.icon, node);
    if (pill.crest) crest(pill.crest, node, !pill.text);
    if (pill.text) {
      const small = pill.small || (!pill.num && !['team', 'dark'].includes(pill.tone));
      make(pill.num ? 'ls-num' : small ? 'ls-text is-small' : 'ls-text', node, 'span').textContent = pill.text;
    }
    return node;
  }

  // Entrada das pílulas (faixas e disputa de pênaltis): cada uma sai de trás da vizinha da esquerda, linha a linha.
  // Devolve quanto tempo leva (contando a espera inicial `wait`).
  function enterPills(rows, tuck = TUCK, wait = 0, lineStep = 150) {
    let total = 0;
    rows.forEach((row, lineIndex) => [...row.children].forEach((node, index) => {
      node.style.zIndex = String(20 - index);
      const from = index === 0 ? -40 : -(node.offsetWidth - tuck);
      const delay = wait + lineIndex * lineStep + index * 120;
      node.dataset.from = String(from);
      total = Math.max(total, delay + ENTER);
      node.getAnimations().forEach(animation => animation.cancel());
      once(node, [{ transform: `translateX(${from}px)`, opacity: 0, offset: 0 }, { transform: `translateX(${from}px)`, opacity: index === 0 ? 0 : 1, offset: 0.001 }, { transform: 'translateX(0)', opacity: 1 }], ENTER, delay, { transform: 'translateX(0)', opacity: '1' });
    }));
    return total;
  }

  // Peças soltas das telas cheias (faixas, escudos, nomes): sobem um pouco e acendem, uma a cada `step` ms.
  // Saem com leavePills (apagam indo para a esquerda). Devolve quanto tempo leva.
  function revealPills(nodes, wait = 0, step = 80) {
    nodes.forEach((node, index) => {
      node.dataset.from = '-40';
      node.getAnimations().forEach(animation => animation.cancel());
      once(node, [{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], ENTER, wait + index * step, { transform: 'translateY(0)', opacity: '1' });
    });
    return wait + Math.max(0, nodes.length - 1) * step + ENTER;
  }

  // Saída: cada pílula apaga entrando por baixo da vizinha; devolve quanto tempo leva.
  function leavePills(container, step = 30) {
    const nodes = [...container.querySelectorAll('[data-from]')];
    nodes.forEach((node, index) => {
      const to = Number(node.dataset.from) || -40;
      node.getAnimations().forEach(animation => animation.cancel());
      once(node, [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${to}px)`, opacity: 0 }], LEAVE, (nodes.length - index) * step, { transform: `translateX(${to}px)`, opacity: '0' });
    });
    return LEAVE + nodes.length * step;
  }

  function draw(strip) {
    box = make('ls-strip', layer);
    const rows = strip.lines.map(line => {
      const row = make('ls-line', box);
      line.forEach(pill => pillNode(pill, row));
      return row;
    });
    return enterPills(rows);
  }

  function next() {
    if (current || leaving || !queue.length || !layer) return;
    // Espera o GOOOOL e a tabela (a mini fica no mesmo lugar das faixas).
    const table = window.PlacarLinhaTable;
    if ((window.PlacarLinha && window.PlacarLinha.isBusy && window.PlacarLinha.isBusy()) || (table && table.covering && table.covering())) {
      if (!waiting) waiting = setTimeout(() => { waiting = null; next(); }, 150);
      return;
    }
    current = queue.shift();
    const entry = draw(current);
    if (!current.sticky) timer = setTimeout(dismiss, entry + current.hold);
  }

  // Saída: cada pílula apaga entrando por baixo da vizinha da esquerda; depois a próxima da fila. A geração evita que
  // uma saída interrompida por uma limpeza mexa na faixa seguinte.
  let generation = 0;
  function dismiss() {
    clearTimeout(timer);
    if (!current || leaving) return;
    leaving = true;
    const leavingBox = box;
    const mine = generation;
    setTimeout(() => {
      leavingBox.remove();
      if (mine !== generation) return;
      if (box === leavingBox) box = null;
      current = null;
      leaving = false;
      next();
    }, leavePills(leavingBox));
  }

  // Tira um tipo de faixa da fila e, se estiver no ar, faz ela sair (gol anulado: a faixa do autor).
  function drop(key) {
    queue = queue.filter(item => item.key !== key);
    if (current && current.key === key) dismiss();
  }

  // Faixas só com a barra no ar (como no Modelo 3): fora dela, nada toca e o que estava no ar sai.
  let live = true;
  function setLive(value) {
    const on = Boolean(value);
    if (live && !on) clear();
    live = on;
  }

  function play(strip) {
    if (!strip) return;
    if (strip.clear) { drop('varCheck'); return; }
    if (!live) return;
    if (strip.key === 'varDecision' || (strip.key === 'varCheck' && current && current.key === 'varCheck')) {
      // A decisão (ou uma checagem nova) entra na frente da fila e tira a checagem do ar na hora.
      queue = queue.filter(item => item.key !== 'varCheck');
      queue.unshift(strip);
      if (current && current.key === 'varCheck') dismiss();
      else next();
      return;
    }
    if (strip.key === 'varCheck') queue = queue.filter(item => item.key !== 'varCheck');
    queue.push(strip);
    next();
  }

  // Troca de cena ou de modelo: nada fica na fila nem no ar.
  function clear() {
    generation += 1;
    queue = [];
    clearTimeout(timer);
    clearTimeout(waiting);
    waiting = null;
    if (box) box.remove();
    box = null;
    current = null;
    leaving = false;
  }

  function attach(node) {
    if (node && node !== layer) { clear(); layer = node; }
  }

  window.PlacarLinhaStrips = { attach, play, clear, drop, setLive, enterPills, revealPills, leavePills, debug: () => ({ showing: current ? current.key : null, queue: queue.length, lines: current ? current.lines.length : 0 }) };
})();
