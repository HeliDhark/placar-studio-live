(function () {
  'use strict';

  // Confronto direto no Modelo Geométrico (mockup aprovado: imagens-geometrico/mockups/h2h-f.png, F1): à esquerda os
  // números do recorte (empates em destaque, vitórias, gols, maior goleada, vitórias em casa) e à direita as últimas 6
  // partidas com data, competição e placar. Dados: jogos entre os dois times do SofaScore (game.match.h2h).

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const norm = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // ---- Regras puras (testadas) ----
  // Qual id do SofaScore é o mandante do jogo atual: o que veio do jogo; senão pelo nome; senão o 1º da lista.
  function sideIds(game) {
    const h2h = (game && game.match && game.match.h2h) || {};
    const games = h2h.games || [];
    if (h2h.homeId && h2h.awayId) return { home: h2h.homeId, away: h2h.awayId };
    const teams = (game && game.teams) || {};
    const ids = new Map();
    games.forEach(item => [item.home, item.away].forEach(team => ids.set(team.id, team)));
    const byName = name => [...ids.values()].find(team => norm(team.name) && (norm(team.name) === norm(name) || norm(name).includes(norm(team.name)) || norm(team.name).includes(norm(name))));
    const home = byName((teams.home || {}).name);
    const away = byName((teams.away || {}).name);
    const first = games[0];
    const homeId = home ? home.id : first ? first.home.id : '';
    const awayId = away && away.id !== homeId ? away.id : [...ids.keys()].find(id => id !== homeId) || '';
    return { home: homeId, away: awayId };
  }

  // Nome curto das competições mais comuns (a lista do SofaScore traz o nome oficial inteiro).
  function shortComp(name) {
    const raw = upper(name);
    const key = raw.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const known = [[/RECOPA/, 'RECOPA'], [/CAMPEONATO BRASILEIRO SERIE A|BRASILEIRAO SERIE A/, 'BRASILEIRÃO'], [/CAMPEONATO BRASILEIRO SERIE ([B-D])/, 'SÉRIE $1'], [/LIBERTADORES/, 'LIBERTADORES'], [/SUDAMERICANA|SUL-AMERICANA/, 'SUL-AMERICANA']];
    for (const [pattern, short] of known) { const match = key.match(pattern); if (match) return short.replace('$1', match[1] || ''); }
    return raw.replace(/^CAMPEONATO /, '');
  }

  // Recorte: todos, os últimos 10/5 ou desde um ano (1º de janeiro).
  function cutGames(games, cut = 'all', year = 0) {
    const list = games.slice().sort((a, b) => b.ts - a.ts);
    if (cut === '10') return list.slice(0, 10);
    if (cut === '5') return list.slice(0, 5);
    if (cut === 'year' && year) return list.filter(item => item.ts >= new Date(year, 0, 1).getTime() / 1000);
    return list;
  }

  // Digitado no painel (match.h2h.manual): os mesmos quatro números e até 6 jogos.
  function manualView(manual, home, away) {
    const count = key => Math.max(0, Math.floor(Number(manual[key]) || 0));
    const show = key => String(manual[key] === undefined ? '' : manual[key]).trim() || '—';
    const total = count('homeWins') + count('draws') + count('awayWins');
    const games = (Array.isArray(manual.games) ? manual.games : []).filter(item => item && String(item.hs).trim() !== '' && String(item.as).trim() !== '').slice(0, 6).map(item => {
      const hs = Math.max(0, Math.floor(Number(item.hs) || 0));
      const as = Math.max(0, Math.floor(Number(item.as) || 0));
      return { date: upper(item.date), comp: shortComp(item.comp || ''), a: home.abbr, b: away.abbr, hs, as, winner: hs > as ? 'home' : as > hs ? 'away' : '', homeLoses: as > hs, awayLoses: hs > as };
    });
    return {
      label: `HISTÓRICO · ${total} ${total === 1 ? 'JOGO' : 'JOGOS'}`, home, away, draws: count('draws'),
      rows: [['VITÓRIAS', String(count('homeWins')), String(count('awayWins'))], ['GOLS MARCADOS', show('homeGoals'), show('awayGoals')], ['MAIOR GOLEADA', show('homeBest'), show('awayBest')], ['VITÓRIAS EM CASA', show('homeHome'), show('awayHome')]],
      games
    };
  }
  function h2hView(game, request = {}) {
    const match = (game && game.match) || {};
    const manual = request.cut === 'manual' ? (match.h2h || {}).manual || {} : null;
    const all = manual ? [] : ((match.h2h || {}).games || []);
    const games = cutGames(all, request.cut, request.year);
    if (manual ? !['homeWins', 'draws', 'awayWins'].some(key => String(manual[key] === undefined ? '' : manual[key]).trim()) : !games.length) return null;
    const teams = (game && game.teams) || {};
    const P = window.Placar;
    const side = key => {
      const team = teams[key] || {};
      return { abbr: upper(team.abbr) || upper(team.name).slice(0, 3), name: upper(team.name) || upper(team.abbr), crest: team.crest || '',
        primary: team.primary || '#363636', colors: P && P.geoStripColors ? P.geoStripColors(team) : [team.primary || '#363636'] };
    };
    const home = side('home');
    const away = side('away');
    if (manual) return manualView(manual, home, away);
    const ids = sideIds(game);
    const forSide = id => (id === ids.home ? 'home' : id === ids.away ? 'away' : '');
    const stat = { home: { wins: 0, goals: 0, homeGames: 0, homeWins: 0, best: null }, away: { wins: 0, goals: 0, homeGames: 0, homeWins: 0, best: null } };
    let draws = 0;
    games.forEach(item => {
      const a = forSide(item.home.id);
      const b = forSide(item.away.id);
      if (!a || !b) return;
      stat[a].goals += item.hs;
      stat[b].goals += item.as;
      stat[a].homeGames += 1;
      if (item.hs === item.as) { draws += 1; return; }
      const [winner, mine, theirs] = item.hs > item.as ? [a, item.hs, item.as] : [b, item.as, item.hs];
      stat[winner].wins += 1;
      if (winner === a) stat[a].homeWins += 1;
      const best = stat[winner].best;
      if (!best || mine - theirs > best.mine - best.theirs || (mine - theirs === best.mine - best.theirs && mine > best.mine)) stat[winner].best = { mine, theirs, ts: item.ts };
    });
    const year = ts => new Date(ts * 1000).getFullYear();
    const bestText = best => (best ? `${best.mine} × ${best.theirs} (${year(best.ts)})` : '—');
    const label = request.cut === '10' ? `ÚLTIMOS ${games.length} JOGOS` : request.cut === '5' ? `ÚLTIMOS ${games.length} JOGOS`
      : request.cut === 'year' && request.year ? `DESDE ${request.year} · ${games.length} JOGOS` : `HISTÓRICO · ${games.length} JOGOS`;
    const date = ts => new Date(ts * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const abbrOf = id => (forSide(id) === 'home' ? home.abbr : forSide(id) === 'away' ? away.abbr : '');
    return {
      label, home, away, draws,
      rows: [
        ['VITÓRIAS', String(stat.home.wins), String(stat.away.wins)],
        ['GOLS MARCADOS', String(stat.home.goals), String(stat.away.goals)],
        ['MAIOR GOLEADA', bestText(stat.home.best), bestText(stat.away.best)],
        ['VITÓRIAS EM CASA', `${stat.home.homeWins} de ${stat.home.homeGames}`, `${stat.away.homeWins} de ${stat.away.homeGames}`]
      ],
      games: games.slice(0, 6).map(item => {
        const winnerId = item.hs > item.as ? item.home.id : item.as > item.hs ? item.away.id : '';
        return { date: date(item.ts), comp: shortComp(item.comp), a: abbrOf(item.home.id) || upper(item.home.code), b: abbrOf(item.away.id) || upper(item.away.code), hs: item.hs, as: item.as,
          winner: winnerId ? forSide(winnerId) : '', homeLoses: Boolean(winnerId && winnerId !== item.home.id), awayLoses: Boolean(winnerId && winnerId !== item.away.id) };
      })
    };
  }

  window.PlacarGeoH2hRules = { sideIds, cutGames, h2hView, shortComp };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text !== '') node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
  const at = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, ...(w ? { width: `${w}px` } : {}), ...(h ? { height: `${h}px` } : {}) }); return node; };
  const paint = (colors, reverse) => { const P = window.Placar; const value = P && P.geoStripPaint ? P.geoStripPaint(colors, 0, 100, reverse) : colors[0]; return value.includes('%') ? `linear-gradient(90deg, ${value})` : value; };

  function crest(parent, team, x, y, size) {
    const holder = at(make('gh2-crest', parent), x, y, size, size);
    const initials = () => { holder.classList.add('is-text'); holder.style.background = team.primary; holder.style.fontSize = `${Math.round(size * 0.34)}px`; holder.textContent = team.abbr; };
    if (!team.crest) initials();
    else { const img = make('', holder, 'img'); img.alt = ''; img.src = imageUrl(team.crest); img.onerror = () => { img.remove(); initials(); }; }
    return holder;
  }

  let stage = null;
  let timer = null;
  let lastId = 0;
  let seeded = false;
  let gameId = null;
  let done = null;

  function stop(animated = true) {
    clearTimeout(timer);
    if (!stage) return;
    const leaving = stage;
    stage = null;
    if (animated) { leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }); setTimeout(() => leaving.remove(), 320); } else leaving.remove();
    if (done) done();
  }

  function build(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-cup-stage geo-h2h-stage', root);
    stage.style.setProperty('--gh2-home', view.home.primary);
    stage.style.setProperty('--gh2-away', view.away.primary);
    const head = at(make('gh2-head', stage, 'div', `CONFRONTO DIRETO · ${view.label}`), 160, 100);
    const title = at(make('gh2-title', stage, 'div', `${view.home.name} × ${view.away.name}`), 160, 146);
    if (title.scrollWidth > 1600) title.style.fontSize = `${Math.floor(92 * 1600 / title.scrollWidth)}px`;
    crest(stage, view.home, 160, 270, 110);
    crest(stage, view.away, 780, 270, 110);
    // Números.
    const table = at(make('gh2-table', stage), 160, 400, 730, view.rows.length * 80 + 80);
    make('gh2-draws', table, 'div', `${view.draws} ${view.draws === 1 ? 'EMPATE' : 'EMPATES'}`);
    view.rows.forEach(([label, a, b]) => {
      const row = make('gh2-row', table);
      // Valor comprido (maior goleada com o ano) diminui para não encostar no rótulo do meio.
      make(`gh2-a${a.length > 6 ? ' is-long' : ''}`, row, 'span', a);
      make('gh2-label', row, 'span', label);
      make(`gh2-b${b.length > 6 ? ' is-long' : ''}`, row, 'span', b);
    });
    const strip = at(make('gh2-strip', stage), 160, 400 + view.rows.length * 80 + 80, 730, 12);
    // Faixinha: metade com as cores do mandante, metade com as do visitante.
    make('', strip, 'i');
    const bar = make('', strip, 'b');
    make('gh2-half', bar).style.background = paint(view.home.colors, false);
    make('gh2-half', bar).style.background = paint(view.away.colors, true);
    // Partidas.
    if (view.games.length) at(make('gh2-head', stage, 'div', `ÚLTIMOS ${view.games.length} JOGOS`), 960, 270);
    const list = at(make('gh2-list', stage), 960, 316, 800);
    view.games.forEach(item => {
      const row = make(`gh2-game${item.winner ? ` win-${item.winner}` : ''}`, list);
      const when = make('gh2-when', row);
      make('', when, 'b', item.date);
      make('', when, 'small', item.comp);
      make(`gh2-team${item.homeLoses ? ' is-lose' : ''}`, row, 'span', item.a);
      make('gh2-score', row, 'span', `${item.hs} × ${item.as}`);
      make(`gh2-team is-b${item.awayLoses ? ' is-lose' : ''}`, row, 'span', item.b);
    });
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 0);
    play(title, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 500, 150);
    play(table, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 500, 300);
    [...list.children].forEach((row, index) => play(row, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 400 + index * 70));
  }

  function update(request = {}, game = null, active = false, onDone = null) {
    done = onDone;
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      stop(false);
      const view = h2hView(game, request);
      if (!view) return;
      build(view);
      gameId = game.id;
      if (instant) stage.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      if (!request.fixed) timer = setTimeout(() => stop(true), Math.max(3, Number(request.seconds) || 12) * 1000);
    };
    if (!seeded) { seeded = true; lastId = request.id || 0; if (request.action === 'show' && request.fixed && request.id) go(true); return; }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    go(false);
  }

  window.PlacarGeoH2h = { update, stop, busy: () => Boolean(stage) };
})();
