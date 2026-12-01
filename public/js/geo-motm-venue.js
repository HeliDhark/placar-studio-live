(function () {
  'use strict';

  // Melhor em campo (canto de baixo, à direita) e Estádio e clima (canto de baixo, à esquerda, opção B) do Modelo
  // Geométrico — mockups aprovados: imagens-geometrico/mockups/bloco-d-quatro.png (2) e bloco-d-estadio.png (B).

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const POSITIONS = { GK: 'GOLEIRO', DF: 'DEFENSOR', MF: 'MEIO-CAMPO', FW: 'ATACANTE' };
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

  // ---- Regras puras (testadas) ----
  // Jogador: o escolhido no painel (side + externalId ou nome) ou o de maior nota.
  function motmView(game, request = {}) {
    const ratings = (game && Array.isArray(game.ratings) ? game.ratings : []).filter(item => item && item.rating > 0);
    if (request.manual ? !request.name : !ratings.length) return null;
    const chosen = (request.externalId || request.name)
      ? ratings.find(item => (request.externalId && item.externalId === request.externalId) || (!request.externalId && item.name === request.name && (!request.side || item.side === request.side)))
      : null;
    const best = request.manual ? { name: request.name, side: request.side } : chosen || ratings.slice().sort((a, b) => b.rating - a.rating)[0];
    const team = (game.teams || {})[best.side] || {};
    const lineup = ((game.lineups || {})[best.side]) || {};
    const fromLineup = [...(lineup.starters || []), ...(lineup.bench || [])].find(player => player && ((best.externalId && player.externalId === best.externalId) || upper(player.name) === upper(best.name)));
    const stats = [
      best.goals ? plural(best.goals, 'GOL', 'GOLS') : '',
      best.assists ? plural(best.assists, 'ASSISTÊNCIA', 'ASSISTÊNCIAS') : '',
      best.shots ? plural(best.shots, 'FINALIZAÇÃO', 'FINALIZAÇÕES') : '',
      best.passes ? `${Math.round(100 * best.accuratePasses / best.passes)}% PASSES` : ''
    ].filter(Boolean).join(' · ');
    const P = window.Placar;
    return {
      name: upper(best.name), rating: request.manual ? String(request.grade || '') : best.rating.toFixed(1), side: best.side,
      team: upper(team.name) || upper(team.abbr), crest: team.crest || '', position: POSITIONS[best.position] || '',
      photo: (fromLineup && fromLineup.photo) || best.photo || '', stats,
      stripColors: P && P.geoStripColors ? P.geoStripColors(team) : [team.primary || '#363636']
    };
  }

  // Estádio: nome, e embaixo "CIDADE · PÚBLICO N · CLIMA" (só o que estiver preenchido).
  function venueView(game) {
    const match = (game && game.match) || {};
    const stadium = upper(match.stadium);
    if (!stadium) return null;
    const attendance = String(match.attendance || '').replace(/\D/g, '');
    const line = [upper(match.city), attendance ? `PÚBLICO ${Number(attendance).toLocaleString('pt-BR')}` : '', upper(match.weather)].filter(Boolean).join(' · ');
    const P = window.Placar;
    const teams = (game && game.teams) || {};
    const colors = side => (P && P.geoStripColors ? P.geoStripColors(teams[side] || {}) : ['#363636']);
    return { stadium, line, home: colors('home'), away: colors('away') };
  }

  window.PlacarGeoMotmVenueRules = { motmView, venueView };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const wipe = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }];
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
  const paint = (colors, reverse = false) => {
    const P = window.Placar;
    const value = P && P.geoStripPaint ? P.geoStripPaint(colors, 0, 100, reverse) : colors[0];
    return value.includes('%') ? `linear-gradient(90deg, ${value})` : value;
  };

  function fit(node, max) {
    if (node.tagName === 'SPAN') node.style.display = 'inline-block';
    if (node.scrollWidth > max) node.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(node).fontSize) * max / node.scrollWidth)}px`;
  }

  function buildMotm(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('geo-motm', root);
    const head = make('gmm-head', box, 'div', 'MELHOR EM CAMPO · SOFASCORE');
    const block = make('gmm-block', box);
    const photo = make('gmm-photo', block);
    if (view.photo) {
      const img = make('', photo, 'img');
      img.alt = '';
      img.src = imageUrl(view.photo);
      img.onerror = () => img.remove();
    }
    const name = make('gmm-name', block, 'div', view.name);
    const team = make('gmm-team', block);
    if (view.crest) { const img = make('gmm-crest', team, 'img'); img.alt = ''; img.src = imageUrl(view.crest); img.onerror = () => img.remove(); }
    const teamText = make('', team, 'span', [view.team, view.position].filter(Boolean).join(' · '));
    if (view.stats) make('gmm-stats', block, 'div', view.stats);
    const rate = make('gmm-rate', block);
    make('', rate, 'small', 'NOTA');
    make('', rate, 'b', view.rating);
    const strip = make('gmm-strip', box);
    make('', strip, 'i');
    make('', strip, 'b').style.background = paint(view.stripColors, view.side === 'away');
    fit(name, 340);
    fit(teamText, 340 - (view.crest ? 64 : 0));
    play(block, wipe, 500, 0);
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 350);
    play(strip, wipe, 400, 300);
    play(rate, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, 450);
    return box;
  }

  function buildVenue(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('geo-venue', root);
    const head = make('gvn-head', box, 'div', 'ESTÁDIO');
    const name = make('gvn-name', box, 'div', view.stadium);
    const line = view.line ? make('gvn-line', box, 'div', view.line) : null;
    const strip = make('gvn-strip', box);
    make('', strip, 'i');
    const bar = make('', strip, 'b');
    const P = window.Placar;
    bar.style.background = P && P.geoStripPaint ? `linear-gradient(90deg, ${P.geoStripPaint(view.home, 0, 50)}, ${P.geoStripPaint(view.away, 50, 100, true)})` : '#363636';
    // Largura: a maior entre 560 e o que o nome/linha pedirem (até 900).
    const width = Math.min(900, Math.max(560, name.scrollWidth + 44, line ? line.scrollWidth + 40 : 0));
    box.style.width = `${width}px`;
    fit(name, width - 44);
    if (line) fit(line, width - 40);
    play(name, wipe, 500, 0);
    if (line) play(line, wipe, 450, 150);
    play(strip, wipe, 450, 250);
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 350);
    return box;
  }

  // Uma tela de canto por pedido (visual.motmShow / visual.venueShow), com tempo ou fixa; troca de jogo tira.
  function corner(build, viewOf) {
    let node = null;
    let timer = null;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    const stop = () => {
      clearTimeout(timer);
      if (!node) return;
      const leaving = node;
      node = null;
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      setTimeout(() => leaving.remove(), 320);
    };
    const start = (request, game, instant) => {
      stop();
      const view = viewOf(game, request);
      if (!view) return;
      node = build(view);
      gameId = game.id;
      if (instant) node.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      if (!request.fixed) timer = setTimeout(stop, Math.max(3, Number(request.seconds) || 10) * 1000);
    };
    return (request = {}, game = null, active = false) => {
      if (node && (!active || !game || game.id !== gameId)) stop();
      if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
      if (!seeded) {
        seeded = true;
        lastId = request.id || 0;
        if (request.action === 'show' && request.fixed && request.id) start(request, game, true);
        return;
      }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') return stop();
      start(request, game, false);
    };
  }

  window.PlacarGeoMotm = { update: corner(buildMotm, motmView) };
  window.PlacarGeoVenue = { update: corner(buildVenue, venueView) };
})();
