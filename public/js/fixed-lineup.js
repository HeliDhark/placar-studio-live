(function () {
  'use strict';

  // Escalação fixa (modo persistente): painel da casa à esquerda e do visitante à direita, com titulares, reservas e
  // técnico, no visual do Modelo TV (vidro escuro dos reservas, faixa na cor do time, escudo para fora). Fica no ar até
  // ser desligada e acompanha a lista de acontecimentos do jogo: gols (com autor), cartões, expulsões e substituições.

  // ---- Regras puras ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const plainName = value => text(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ');
  const plainNumber = value => (/^\d+$/.test(text(value)) ? String(Number(text(value))) : text(value));
  // Placar fechado do Modelo TV: centro em x 318 com x 0; gira em torno de x 163 (overlay-model3.css).
  const TV_SCOREBOARD_CENTER = 318;
  // Centro do placar aberto (nomes inteiros): as duas metades vão de 162 a 898.
  const TV_OPEN_CENTER = 530;
  const TV_ORIGIN_X = 163;

  // Mesma pessoa: pelo cadastro; senão número e nome; senão só o nome (ou só o número, quando não veio nome).
  function samePerson(a, b) {
    if (!a || !b) return false;
    if (a.catalogPlayerId && b.catalogPlayerId) return a.catalogPlayerId === b.catalogPlayerId;
    const [na, nb] = [plainName(a.name), plainName(b.name)];
    const [ka, kb] = [plainNumber(a.number), plainNumber(b.number)];
    if (na && nb) return na === nb && (!ka || !kb || ka === kb);
    return Boolean(ka) && ka === kb;
  }

  // Marcas por lado, na ordem dos acontecimentos do jogo: gols (anulado tira o último; "autor" sem gol vai para o
  // último gol sem autor daquele lado), cartões e substituições (minuto de quem entrou e de quem saiu).
  function marksFor(events, gameId) {
    const sides = { home: { goals: [], cards: [], subs: [] }, away: { goals: [], cards: [], subs: [] } };
    (Array.isArray(events) ? events : []).filter(event => event && event.gameId === gameId).forEach(event => {
      const data = event.data || {};
      const side = sides[data.side === 'away' ? 'away' : 'home'];
      if (event.type === 'goal') side.goals.push({ scorer: data.scorer && text(data.scorer.name || data.scorer.number) ? data.scorer : null });
      else if (event.type === 'goalCancel') side.goals.pop();
      else if (event.type === 'scorer') {
        const open = [...side.goals].reverse().find(goal => !goal.scorer);
        if (open) open.scorer = data;
      } else if (event.type === 'card') side.cards.push({ type: data.type, player: data });
      else if (event.type === 'sub') {
        (data.events || []).forEach(item => (item.pairs || []).forEach(pair => {
          // O minuto do SofaScore (na troca) vale mais que o do relógio na hora em que o lance chegou.
          sides[item.side === 'away' ? 'away' : 'home'].subs.push({ minute: text(pair.minute) || event.minute || '', out: { number: pair.outNumber, name: pair.outName }, in: { number: pair.inNumber, name: pair.inName } });
        }));
      }
    });
    return sides;
  }

  function playerView(player, marks, list) {
    // Gol contra conta no time de quem fez (marks.ownGoals vem do outro lado), com a bola vermelha.
    const goals = marks.goals.filter(goal => !(goal.scorer && goal.scorer.ownGoal) && samePerson(goal.scorer, player)).length;
    const ownGoals = (marks.ownGoals || []).filter(goal => samePerson(goal.scorer, player)).length;
    // O amarelo da escalação e o da lista de cartões são o mesmo cartão: vale o maior dos dois, sem somar.
    let listed = 0;
    let red = false;
    marks.cards.filter(card => samePerson(card.player, player)).forEach(card => {
      if (card.type === 'red') red = true;
      else if (card.type === 'secondYellow') { listed = 2; red = true; }
      else listed += 1;
    });
    const yellow = Math.min(2, Math.max(Number(player.yellowCards) || 0, listed));
    const entered = [...marks.subs].reverse().find(sub => samePerson(sub.in, player));
    const left = [...marks.subs].reverse().find(sub => samePerson(sub.out, player));
    return {
      number: text(player.number), name: upper(player.name), position: text(player.position), captain: Boolean(player.captain),
      goals, ownGoals, yellow, red, inMinute: list === 'starters' && entered ? entered.minute : '', outMinute: list === 'off' && left ? left.minute : ''
    };
  }

  function sideView(game, side, marks) {
    const team = (game.teams && game.teams[side]) || {};
    const lineup = (game.lineups && game.lineups[side]) || {};
    const named = list => (Array.isArray(list) ? list : []).filter(player => player && text(player.name));
    return {
      side, name: upper(team.name), abbr: upper(team.abbr) || (side === 'home' ? 'CAS' : 'FOR'), crest: text(team.crest),
      primary: text(team.primary) || '#333333', secondary: text(team.secondary) || '#111111', coach: upper(lineup.coach),
      starters: named(lineup.starters).map(player => playerView(player, marks, 'starters')),
      bench: [...named(lineup.subbedOff).map(player => playerView(player, marks, 'off')), ...named(lineup.bench).map(player => playerView(player, marks, 'bench'))]
    };
  }

  function fixedLineupView(game, events) {
    const marks = marksFor(events, game && game.id);
    // Jogo pelo SofaScore: a lista de gols dele manda (traz o autor até dos gols de antes do link).
    const feedGoals = game && game.sofascore && Array.isArray(game.sofascore.goalList) ? game.sofascore.goalList : [];
    if (feedGoals.length) {
      ['home', 'away'].forEach(side => {
        marks[side].goals = feedGoals.filter(goal => goal && (goal.side === 'away' ? 'away' : 'home') === side).map(goal => ({ scorer: goal }));
      });
    }
    // E os cartões (até os de antes do link).
    const feedCards = game && game.sofascore && Array.isArray(game.sofascore.cardList) ? game.sofascore.cardList : [];
    if (feedCards.length) {
      ['home', 'away'].forEach(side => {
        marks[side].cards = feedCards.filter(card => card && (card.side === 'away' ? 'away' : 'home') === side).map(card => ({ type: card.type, player: card }));
      });
    }
    // Do mesmo jeito as trocas: a lista do SofaScore traz o minuto de cada uma, até das de antes do link.
    const feedSubs = game && game.sofascore && Array.isArray(game.sofascore.subList) ? game.sofascore.subList : [];
    if (feedSubs.length) {
      ['home', 'away'].forEach(side => {
        marks[side].subs = feedSubs.filter(sub => sub && (sub.side === 'away' ? 'away' : 'home') === side)
          .map(sub => ({ minute: text(sub.minute), out: { number: sub.outNumber, name: sub.outName }, in: { number: sub.inNumber, name: sub.inName } }));
      });
    }
    // Gol contra: marca o jogador no time dele (o outro lado do gol).
    const own = side => marks[side].goals.filter(goal => goal.scorer && goal.scorer.ownGoal);
    marks.home.ownGoals = own('away');
    marks.away.ownGoals = own('home');
    return { home: sideView(game || {}, 'home', marks.home), away: sideView(game || {}, 'away', marks.away) };
  }

  // Posição x do placar do Modelo TV para o centro dele ficar no meio da tela (com a escala da cena).
  function scoreboardCenterX(module, open) {
    const scale = Number(module && module.scale) || 1;
    return 960 - TV_ORIGIN_X - scale * ((open ? TV_OPEN_CENTER : TV_SCOREBOARD_CENTER) - TV_ORIGIN_X);
  }

  // Placar fechado do Modelo Geométrico: .geo-scene gira em (0, 0) e .geo-placar (left 54.13, largura 336.74) tem centro em x 222.5.
  const GEO_SCOREBOARD_CENTER = 222.5;
  function geoScoreboardCenterX(module) {
    const scale = Number(module && module.scale) || 1;
    return 960 - scale * GEO_SCOREBOARD_CENTER;
  }

  window.PlacarFixedLineupRules = { fixedLineupView, scoreboardCenterX, geoScoreboardCenterX, samePerson, TV_SCOREBOARD_CENTER, GEO_SCOREBOARD_CENTER };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const EXIT_MS = 350;
  const FLASH_MS = 3000;
  let root = null;
  let built = '';
  let marksSeen = {};
  let exitTimer = null;

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  // Fonte do texto do Modelo 3 (a do pacote, quando carregada).
  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  function squeeze(label, room) {
    label.style.transform = '';
    if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(4)})`;
  }

  function colorsOf(team) {
    const tones = window.Placar && window.Placar.model3TeamColors ? window.Placar.model3TeamColors(team.primary, team.side) : null;
    return { light: (tones && tones.light) || team.primary, dark: (tones && tones.dark) || team.secondary };
  }

  function marksNode(row, player, parent) {
    const marks = make('flu-marks', parent);
    // "GOL" só nos titulares (nos reservas tira espaço do nome).
    if (player.position === 'GK' && row.classList.contains('flu-row')) make('flu-gk', marks, 'span').textContent = 'GOL';
    if (player.captain) make('flu-cap', marks, 'span').textContent = 'C';
    if (player.ownGoals) {
      const own = make('flu-ball is-own', marks, 'span');
      own.textContent = '⚽';
      if (player.ownGoals > 1) make('flu-count', own, 'b').textContent = String(player.ownGoals);
    }
    if (player.goals) {
      const ball = make('flu-ball', marks, 'span');
      ball.textContent = '⚽';
      if (player.goals > 1) make('flu-count', ball, 'b').textContent = String(player.goals);
    }
    for (let i = 0; i < player.yellow; i += 1) make('flu-yc', marks, 'span');
    if (player.red) make('flu-rc', marks, 'span');
    if (player.inMinute) make('flu-in', marks, 'span').textContent = `▲ ${player.inMinute}`;
    if (player.outMinute) make('flu-out', marks, 'span').textContent = `▼ ${player.outMinute}`;
    return marks;
  }

  const markKey = player => [player.goals, player.ownGoals, player.yellow, player.red, player.inMinute, player.outMinute].join('|');
  // Chave da linha: lado, onde está (s = em campo, b = reservas), número e nome. A mesma pessoa nos dois lugares
  // (dado duplicado) não vira uma linha só, nem fica piscando trocando as marcas de uma com a outra.
  const personKey = (side, player, list) => `${side}:${list}:${plainNumber(player.number)}:${plainName(player.name)}`;
  const placed = (team, side) => [...team.starters.map(player => [player, personKey(side, player, 's')]), ...team.bench.map(player => [player, personKey(side, player, 'b')])];

  function buildPanel(team, parent, animate, isGeo) {
    const panel = make(`flu-panel is-${team.side}`, parent);
    const colors = colorsOf(team);
    const geoColor = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack(team.primary) : colors.light;
    const body = make('flu-body', panel);
    const rows = make('flu-rows', body);
    team.starters.forEach((player, index) => {
      const row = make('flu-row', rows);
      if (player.red) row.classList.add('is-sent');
      row.dataset.key = personKey(team.side, player, 's');
      make('flu-num', row, 'span').textContent = player.number;
      const name = make('flu-name', row, 'span');
      const label = make('flu-label', name, 'span');
      label.textContent = player.name;
      marksNode(row, player, row);
      if (animate) row.style.transitionDelay = `${450 + index * 45}ms`;
    });
    const bench = make('flu-bench', body);
    make('flu-bench-title', bench).textContent = 'RESERVAS';
    const list = make('flu-bench-list', bench);
    // Muitos reservas (12 + quem saiu): a lista aperta (2 colunas até 14, depois 3).
    list.classList.toggle('is-dense', team.bench.length > 10);
    list.classList.toggle('is-denser', team.bench.length > 14);
    team.bench.forEach(player => {
      const item = make(`flu-item${player.outMinute ? ' is-off' : ''}`, list);
      item.dataset.key = personKey(team.side, player, 'b');
      make('flu-num', item, 'span').textContent = player.number;
      const name = make('flu-name', item, 'span');
      make('flu-label', name, 'span').textContent = player.name;
      marksNode(item, player, item);
    });
    if (team.coach) make('flu-coach', bench).textContent = `TÉCNICO · ${team.coach}`;
    const head = make('flu-head', panel);
    make('flu-label', make('flu-team', head, 'span'), 'span').textContent = team.name || team.abbr;
    const strip = make('flu-strip', panel);
    if (isGeo) {
      strip.style.background = team.side === 'home' ? `linear-gradient(90deg, ${geoColor} 50%, #000000 50%)` : `linear-gradient(90deg, #000000 50%, ${geoColor} 50%)`;
      panel.style.setProperty('--flu-flash', geoColor);
    } else {
      strip.style.background = team.side === 'home' ? `linear-gradient(90deg, ${colors.dark}, ${colors.light})` : `linear-gradient(270deg, ${colors.dark}, ${colors.light})`;
      panel.style.setProperty('--flu-flash', colors.light);
    }
    if (team.crest) {
      const crest = make('flu-crest', panel, 'img');
      crest.alt = team.abbr;
      crest.referrerPolicy = 'no-referrer';
      crest.onerror = () => {
        if (/^https?:\/\//i.test(team.crest) && !crest.dataset.proxy) {
          crest.dataset.proxy = '1';
          crest.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`;
          return;
        }
        crest.style.visibility = 'hidden';
      };
      crest.src = team.crest;
    } else make('flu-crest is-fallback', panel).textContent = team.abbr;
    return panel;
  }

  // Depois de montar: nomes comprimidos na largura que sobra (o número e as marcas não encolhem).
  // Nome do time: cabe entre a borda e o escudo (que entra 58 px no painel); nome grande comprime.
  const TEAM_ROOM = 416 - 22 - 66;

  function fitNames(scope) {
    scope.querySelectorAll('.flu-team .flu-label').forEach(label => squeeze(label, TEAM_ROOM));
    scope.querySelectorAll('.flu-row, .flu-item').forEach(row => {
      const name = row.querySelector('.flu-name');
      const label = row.querySelector('.flu-label');
      if (name && label) squeeze(label, name.clientWidth);
    });
  }

  function structureKey(view, sides, isGeo) {
    return JSON.stringify([Boolean(isGeo), ...sides.map(side => [view[side].name, view[side].crest, view[side].coach, view[side].primary, view[side].starters.map(p => [p.number, p.name, p.position, p.captain]), view[side].bench.map(p => [p.number, p.name])])]);
  }

  // Lances novos: a linha acende na cor do time e as marcas aparecem com um "pop".
  function flashChanges(view, sides, first) {
    const next = {};
    sides.forEach(side => placed(view[side], side).forEach(([player, key]) => {
      next[key] = markKey(player);
      if (first || marksSeen[key] === undefined || marksSeen[key] === next[key]) return;
      const node = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (!node) return;
      node.classList.remove('is-flash');
      void node.offsetWidth;
      node.classList.add('is-flash');
      setTimeout(() => node.classList.remove('is-flash'), FLASH_MS);
    }));
    marksSeen = next;
  }

  function place(module) {
    const x = Number(module.x) || 0;
    const y = Number(module.y) || 0;
    const scale = Math.max(0.5, Math.min(1.5, Number(module.scale) || 1));
    root.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function hide() {
    if (!root) return;
    clearTimeout(exitTimer);
    const old = root;
    root = null;
    built = '';
    marksSeen = {};
    old.classList.remove('is-in');
    old.classList.add('is-out');
    exitTimer = setTimeout(() => old.remove(), EXIT_MS);
  }

  // module: modules.fixedLineup da cena; game: jogo escolhido; events: state.events.items; template: modelo do placar da cena.
  function update(module = {}, game = null, events = [], template = 'tv') {
    if (!module.enabled || !game) { hide(); return; }
    const isGeo = template === 'geometrico';
    const sides = module.sides === 'home' ? ['home'] : module.sides === 'away' ? ['away'] : ['home', 'away'];
    const view = fixedLineupView(game, events);
    const key = structureKey(view, sides, isGeo);
    const first = !root;
    if (first) {
      const parent = document.getElementById('overlayRoot') || document.body;
      root = make('flu-root', parent);
    }
    root.classList.toggle('is-geo', isGeo);
    root.style.fontFamily = isGeo ? '' : textFont();
    place(module);
    if (key !== built || first) {
      root.replaceChildren();
      sides.forEach(side => buildPanel(view[side], root, first, isGeo));
      fitNames(root);
      // A fonte do pacote pode chegar depois: mede de novo quando ela estiver pronta.
      const mine = root;
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (root === mine) fitNames(root); });
      setTimeout(() => { if (root === mine) fitNames(root); }, 400);
      built = key;
      if (first) requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('is-in')));
      else root.classList.add('is-in');
    } else {
      // Mesmos jogadores: troca só as marcas.
      sides.forEach(side => placed(view[side], side).forEach(([player, key]) => {
        const node = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
        if (!node) return;
        node.classList.toggle('is-sent', Boolean(player.red) && node.classList.contains('flu-row'));
        const old = node.querySelector('.flu-marks');
        const fresh = marksNode(node, player, node);
        if (old) old.replaceWith(fresh);
      }));
      fitNames(root);
    }
    flashChanges(view, sides, first);
  }

  window.PlacarFixedLineup = { update, hide, debug: () => ({ visible: Boolean(root), built }) };
})();
