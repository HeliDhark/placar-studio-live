(function () {
  'use strict';

  // Lote 3 do Modelo TV (mockups de 2026-11-08), com as peças já aprovadas do TV:
  // - Confronto direto (tela cheia): no alto a barra de intervalo do TV com "CONFRONTO DIRETO" e as vitórias de cada
  //   um no lugar do placar; à esquerda os números (linhas das estatísticas do intervalo: placar grande e o ano
  //   pequeno na maior goleada); à direita as últimas partidas (linhas dos jogos da rodada, data e competição na caixa).
  // - Artilharia: Top 10 em tela cheia (linhas dos jogos da rodada: posição na caixa azul, escudo, nome, time em
  //   verde-limão, gols na caixa verde-limão) e Top 5 no canto (desenho da mini tabela, coluna G).
  // - Todos os grupos numa tela: grade de mini tabelas (cabeçalho azul "GRUPO A · P", posição na cor da zona, escudo,
  //   sigla e pontos; times do jogo em verde-limão).
  // Dados e pedidos: os mesmos do Geométrico (h2hShow, scorersShow, tableShow com groupId 'grid').

  // ---- Regras puras (testadas) ----
  // "3 × 0 (2023)" → placar e ano; "2 de 3" → número e o resto; outro texto fica inteiro.
  function splitCell(text) {
    const value = String(text === undefined || text === null ? '' : text);
    const goleada = value.match(/^(\d+ × \d+) \((\d{4})\)$/);
    if (goleada) return { main: goleada[1], sub: goleada[2], kind: 'below' };
    const share = value.match(/^(\d+) (de \d+)$/);
    if (share) return { main: share[1], sub: share[2], kind: 'after' };
    return { main: value, sub: '', kind: '' };
  }
  // Grade dos grupos: até 4 por linha; linhas da tabela do tamanho que couber (28 a 64 px).
  function groupsGrid(groupCount, teamsPerGroup) {
    const cols = groupCount <= 2 ? groupCount : groupCount <= 4 ? 2 : groupCount <= 6 ? 3 : 4;
    const rows = Math.ceil(groupCount / Math.max(1, cols));
    const top = 150;
    const room = 1080 - top - 40;
    const gap = 30;
    const per = (room - (rows - 1) * gap) / rows - 48;
    const rowH = Math.max(28, Math.min(64, Math.floor(per / Math.max(1, teamsPerGroup)) - 8));
    const width = cols <= 2 ? 620 : cols === 3 ? 520 : 380;
    const colGap = cols <= 2 ? 60 : 30;
    const left = Math.round((1920 - (cols * width + (cols - 1) * colGap)) / 2);
    return { cols, rows, top, gap, rowH, width, colGap, left, blockH: 48 + teamsPerGroup * (rowH + 8) };
  }

  // Nome curto da competição (como o título da mini tabela): "CAMPEONATO BRASILEIRO" → "BRASILEIRÃO".
  const SHORT = { 'CAMPEONATO BRASILEIRO': 'BRASILEIRÃO', 'BRASILEIRO SÉRIE A': 'BRASILEIRÃO', 'CAMPEONATO BRASILEIRO SÉRIE A': 'BRASILEIRÃO' };
  function shortTitle(title) {
    return String(title || '').split(' · ').map(part => SHORT[part] || part.replace(/^CAMPEONATO\s+/, '')).join(' · ');
  }

  window.PlacarTvLote3Rules = { splitCell, groupsGrid, shortTitle };
  if (typeof document === 'undefined') return;

  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text !== '') node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const play = (node, frames, duration, delay) => (node.animate ? node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' }) : null);
  const at = (node, left, top, width, height) => { Object.assign(node.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }); return node; };
  const img = (parent, className, src) => {
    const node = make(className, parent, 'img');
    node.alt = '';
    node.referrerPolicy = 'no-referrer';
    if (!src) { node.style.visibility = 'hidden'; return node; }
    node.onerror = () => { if (/^https?:\/\//i.test(src) && !node.dataset.proxy) { node.dataset.proxy = '1'; node.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; return; } node.style.visibility = 'hidden'; };
    node.src = src;
    return node;
  };
  const fitText = (node, max, min) => { for (let size = max; node.scrollWidth > node.clientWidth && size > min; size -= 1) node.style.fontSize = `${size}px`; };

  // Tela cheia do TV: o placar sai antes e volta no fim (como a tabela completa).
  function fullScreen(buildStage) {
    let stage = null;
    let running = false;
    let timer = null;
    let doneHandler = null;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    const stop = (animated = true) => {
      clearTimeout(timer);
      const wasRunning = running;
      running = false;
      const leaving = stage;
      stage = null;
      const done = doneHandler;
      doneHandler = null;
      const finish = () => {
        if (leaving) leaving.remove();
        if (wasRunning && window.PlacarModel3) window.PlacarModel3.suspend(false);
        if (wasRunning && done) done();
      };
      if (!animated || !leaving || !leaving.animate) { finish(); return; }
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' });
      setTimeout(finish, 430);
    };
    const start = (view, opts, onDone) => {
      stop(false);
      if (!view) return false;
      running = true;
      doneHandler = onDone || null;
      const model3 = window.PlacarModel3;
      const go = () => {
        if (!running) return;
        if (model3) model3.suspend(true);
        const root = document.getElementById('overlayRoot') || document.body;
        stage = make('tvr-stage tv3-stage', root);
        buildStage(stage, view);
        if (opts.instant && stage.getAnimations) stage.getAnimations({ subtree: true }).forEach(animation => animation.finish());
        if (!opts.fixed) timer = setTimeout(() => stop(true), Math.max(4, Number(opts.seconds) || 12) * 1000);
      };
      if (model3 && !opts.instant) model3.hide(go);
      else go();
      return true;
    };
    const update = (request, game, active, viewOf, onDone) => {
      if (running && (!active || !game || game.id !== gameId)) stop(false);
      if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
      const go = instant => { if (start(viewOf(), { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id; };
      if (!seeded) { seeded = true; lastId = request.id || 0; if (request.action === 'show' && request.fixed && request.id) go(true); return; }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') return stop(true);
      go(false);
    };
    return { update, stop, busy: () => running };
  }

  // ---- Confronto direto ----
  function cellHtml(parent, text, size) {
    const cell = splitCell(text);
    if (cell.kind === 'below') {
      const box = make('tv3-cell is-below', parent);
      make('tv3-main', box, 'span', cell.main).style.fontSize = `${size}px`;
      make('tv3-sub', box, 'span', cell.sub);
      return;
    }
    const box = make('tv3-cell', parent);
    make('tv3-main', box, 'span', cell.main).style.fontSize = `${size}px`;
    if (cell.sub) make('tv3-sub is-after', box, 'span', ` ${cell.sub}`);
  }

  function buildH2h(stage, data) {
    const { view, low } = data;
    const bar = make('tvl-box tvh-top', stage);
    bar.style.transform = 'translateY(-720px)';
    make('tvl-comp', bar, 'div', `CONFRONTO DIRETO · ${view.label}`);
    const team = (side, snap) => {
      const node = make(`tvl-team is-${side}`, bar);
      node.style.background = `linear-gradient(90deg, ${snap.colors[0]}, ${snap.colors[1]})`;
      const label = make('tvl-name', node, 'span', snap.name);
      if (label.scrollWidth > 260) label.style.transform = `scaleX(${(260 / label.scrollWidth).toFixed(4)})`;
    };
    team('home', low.home);
    team('away', low.away);
    make('tvl-score is-home', bar, 'div', view.rows[0][1]);
    make('tvl-score is-away', bar, 'div', view.rows[0][2]);
    make('tvl-sep', bar);
    img(bar, 'tvl-crest is-home', low.home.crest).style.left = '520px';
    img(bar, 'tvl-crest is-away', low.away.crest).style.left = '1316px';
    play(bar, [{ opacity: 0 }, { opacity: 1 }], 400, 0);
    const numbers = [view.rows[0], ['EMPATES', String(view.draws), String(view.draws)], ...view.rows.slice(1)];
    numbers.forEach(([label, a, b], i) => {
      const lead = (() => { const x = parseFloat(a); const y = parseFloat(b); return label === 'EMPATES' || label === 'MAIOR GOLEADA' ? '' : x > y ? 'home' : y > x ? 'away' : ''; })();
      const row = at(make(`tvh-row${i % 2 ? ' is-alt' : ''}`, stage), 140, 380 + i * 74, 700, 64);
      const home = make(`tvh-num is-home tv3-num${lead === 'away' ? ' is-behind' : ''}`, row);
      cellHtml(home, a, 30);
      const name = make('tvh-label tv3-label', row, 'div', label);
      fitText(name, 24, 16);
      const away = make(`tvh-num is-away tv3-num${lead === 'home' ? ' is-behind' : ''}`, row);
      cellHtml(away, b, 30);
      play(row, [{ opacity: 0, transform: 'translateX(-30px)' }, { opacity: 1, transform: 'none' }], 400, 250 + i * 70);
    });
    if (view.games.length) at(make('tvr-head tv3-head', stage, 'div', 'ÚLTIMAS PARTIDAS'), 880, 380, 900, 52);
    const W = 900 - 170 - 8;
    const mid = W / 2;
    const nameOf = abbr => (abbr === low.home.abbr ? low.home.name : abbr === low.away.abbr ? low.away.name : abbr);
    view.games.forEach((item, i) => {
      const top = 440 + i * 62;
      const row = at(make('tvr-row', stage), 880, top, W, 56);
      const home = make('tvr-name is-home', row, 'div', nameOf(item.a));
      Object.assign(home.style, { width: `${mid - 56}px`, fontSize: '24px' });
      const g1 = make('tvr-goal', row, 'div', String(item.hs));
      Object.assign(g1.style, { left: `${mid - 50}px`, fontSize: '34px' });
      Object.assign(make('tvr-sep', row).style, { left: `${mid - 1}px`, top: '12px', height: '32px' });
      const g2 = make('tvr-goal', row, 'div', String(item.as));
      Object.assign(g2.style, { left: `${mid + 2}px`, fontSize: '34px' });
      const away = make('tvr-name is-away', row, 'div', nameOf(item.b));
      Object.assign(away.style, { left: `${mid + 56}px`, width: `${mid - 56}px`, fontSize: '24px' });
      [home, away].forEach(node => fitText(node, 24, 16));
      const tag = at(make('tvr-tag tv3-date', stage), 880 + W + 8, top, 170, 56);
      make('tvr-tag-main', tag, 'div', item.date);
      make('tvr-tag-day', tag, 'div', item.comp);
      play(row, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 400, 300 + i * 70);
      play(tag, [{ opacity: 0 }, { opacity: 1 }], 400, 350 + i * 70);
    });
  }

  // ---- Artilharia (tela cheia) ----
  function buildScorers(stage, view) {
    const W = 1100;
    const L = (1920 - W) / 2;
    const count = view.players.length;
    const top0 = Math.round((1080 - (60 + 8 + count * 76)) / 2);
    const head = at(make('tvr-head', stage), L, top0, W, 60);
    const [title, comp] = shortTitle(view.title).split(' · ');
    make('tvr-title', head, 'div', title);
    if (comp) make('tvr-round', head, 'div', comp);
    view.players.forEach((player, i) => {
      const top = top0 + 68 + i * 76;
      at(make('tvr-tag tv3-pos', stage, 'div', String(player.position)), L, top, 76, 68);
      const row = at(make('tvr-row', stage), L + 84, top, W - 84 - 170 - 8, 68);
      img(row, 'tv3-crest', player.crest);
      const name = make('tvr-name is-away tv3-player', row, 'div', player.name);
      fitText(name, 30, 20);
      const team = make('tvr-name is-away tv3-team', row, 'div', player.team);
      fitText(team, 22, 15);
      const goals = at(make('tvr-tag is-live tv3-goals', stage), L + W - 170, top, 170, 68);
      make('', goals, 'b', String(player.goals));
      make('', goals, 'small', player.goals === 1 ? 'GOL' : 'GOLS');
      play(row, [{ opacity: 0, transform: 'translateX(-30px)' }, { opacity: 1, transform: 'none' }], 400, 150 + i * 60);
    });
  }

  // ---- Artilharia (canto: Top 5 no desenho da mini tabela) ----
  let corner = null;
  let cornerTimer = null;
  let cornerSeeded = false;
  let cornerLastId = 0;
  let cornerGameId = null;
  function stopCorner() {
    clearTimeout(cornerTimer);
    if (!corner) return;
    const leaving = corner;
    corner = null;
    if (leaving.animate) leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
    setTimeout(() => leaving.remove(), 320);
  }
  function buildCorner(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('tv3-corner', root);
    const head = make('tv3-mhead', box);
    make('', head, 'span', shortTitle(view.title).replace(/^ARTILHARIA/, 'ARTILHEIROS'));
    make('tv3-mcol', head, 'b', 'G');
    view.players.forEach((player, i) => {
      const row = make('tv3-mrow', box);
      make('tv3-mpos', row, 'div', String(player.position));
      const body = make('tv3-mbody', row);
      img(body, 'tv3-mcrest', player.crest);
      const name = make('tv3-mname', body, 'span', player.name.length > 14 && window.Placar && window.Placar.shortPlayerName ? window.Placar.shortPlayerName(player.name).toLocaleUpperCase('pt-BR') : player.name);
      fitText(name, 20, 14);
      make('tv3-mcol', body, 'b', String(player.goals));
      play(row, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 150 + i * 70);
    });
    play(head, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 0);
    return box;
  }

  const h2hScreen = fullScreen(buildH2h);
  const scorersScreen = fullScreen(buildScorers);

  window.PlacarTvH2h = {
    update(request = {}, game = null, active = false, onDone = null) {
      h2hScreen.update(request, game, active, () => {
        const view = window.PlacarGeoH2hRules ? window.PlacarGeoH2hRules.h2hView(game, request) : null;
        const low = window.PlacarTvLowScoreRules ? window.PlacarTvLowScoreRules.lowScoreSnapshot(game) : null;
        return view && low ? { view, low } : null;
      }, onDone);
    },
    stop: h2hScreen.stop,
    busy: h2hScreen.busy
  };

  window.PlacarTvScorers = {
    update(request = {}, game = null, active = false, catalog = null, onDone = null) {
      const rules = window.PlacarGeoScorersRules;
      if (request.kind === 'corner') {
        // Canto: convive com o placar; a tela cheia (se houver) sai.
        if (corner && (!active || !game || game.id !== cornerGameId)) stopCorner();
        if (!active || !game) { cornerLastId = request.id || cornerLastId; cornerSeeded = true; return scorersScreen.update(request, game, active, () => null, onDone); }
        const go = instant => {
          stopCorner();
          const view = rules ? rules.scorersView(game, catalog, request) : null;
          if (!view) return;
          corner = buildCorner(view);
          cornerGameId = game.id;
          if (instant && corner.getAnimations) corner.getAnimations({ subtree: true }).forEach(animation => animation.finish());
          if (!request.fixed) cornerTimer = setTimeout(stopCorner, Math.max(3, Number(request.seconds) || 12) * 1000);
        };
        if (!cornerSeeded) { cornerSeeded = true; cornerLastId = request.id || 0; if (request.action === 'show' && request.fixed && request.id) go(true); return; }
        if (!request.id || request.id === cornerLastId) return;
        cornerLastId = request.id;
        if (scorersScreen.busy()) scorersScreen.stop(true);
        if (request.action !== 'show') return stopCorner();
        return go(false);
      }
      if (request.id && request.id !== cornerLastId && corner) { cornerLastId = request.id; stopCorner(); }
      cornerSeeded = true;
      cornerLastId = request.id || 0;
      scorersScreen.update(request, game, active, () => (rules ? rules.scorersView(game, catalog, request) : null), onDone);
    },
    stop() { stopCorner(); scorersScreen.stop(false); },
    busy: () => scorersScreen.busy(),
    cornerBusy: () => Boolean(corner)
  };

  // ---- Todos os grupos numa tela ----
  function buildGroups(stage, view) {
    const teams = Math.max(...view.groups.map(group => group.rows.length));
    const G = groupsGrid(view.groups.length, teams);
    const [title, phase] = shortTitle(view.title).split(' · ');
    const head = at(make('tvr-head', stage), 160, 60, 1600, 60);
    make('tvr-title', head, 'div', title);
    if (phase) make('tvr-round', head, 'div', phase);
    const font = Math.max(16, Math.min(28, Math.round(G.rowH * 0.45)));
    view.groups.forEach((group, gi) => {
      const col = gi % G.cols;
      const row = Math.floor(gi / G.cols);
      const x = G.left + col * (G.width + G.colGap);
      const y = G.top + row * (G.blockH + G.gap);
      const block = at(make('tv3-group', stage), x, y, G.width, G.blockH);
      const ghead = make('tv3-ghead', block);
      make('', ghead, 'span', group.name);
      make('tv3-gcol', ghead, 'b', 'P');
      group.rows.forEach((item, ri) => {
        const line = make('tv3-grow', block);
        Object.assign(line.style, { top: `${48 + ri * (G.rowH + 8)}px`, height: `${G.rowH}px`, fontSize: `${font}px` });
        const pos = make('tv3-gpos', line, 'div', String(item.position));
        pos.style.background = item.zone || '#545356';
        const body = make('tv3-gbody', line);
        const crest = img(body, 'tv3-gcrest', item.crest);
        Object.assign(crest.style, { width: `${Math.round(G.rowH * 0.7)}px`, height: `${Math.round(G.rowH * 0.7)}px` });
        make(`tv3-gname${item.live ? ' is-live' : ''}`, body, 'span', G.cols <= 2 ? item.name : item.abbr);
        make('tv3-gcol', body, 'b', String(item.p));
      });
      play(block, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 450, 150 + gi * 80);
    });
  }

  const groupsScreen = fullScreen(buildGroups);
  window.PlacarTvGroups = {
    update(request = {}, game = null, active = false, state = {}, onDone = null) {
      // Só o pedido da grade (groupId 'grid'); os outros são da tabela do TV.
      const isGrid = request.groupId === 'grid';
      groupsScreen.update(isGrid ? request : { ...request, action: 'hide' }, game, active, () => (window.PlacarGeoGroupsRules ? window.PlacarGeoGroupsRules.groupsView(state.catalog, request, game, state.liveRounds) : null), onDone);
    },
    stop: groupsScreen.stop,
    busy: groupsScreen.busy
  };
})();
