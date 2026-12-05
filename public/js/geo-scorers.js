(function () {
  'use strict';

  // Artilharia no Modelo Geométrico (mockup aprovado: imagens-geometrico/mockups/h2h-artilharia.png): Top 10 em tela
  // cheia (o 1º com foto e gols grandes, os outros em lista) ou Top 5 no canto de baixo, à esquerda, com o placar no ar.
  // Dados: a artilharia da competição no Banco (do SofaScore ou digitada no painel).

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');

  // ---- Regras puras (testadas) ----
  function scorersView(game, catalog, request = {}) {
    const competitions = (catalog && catalog.competitions) || [];
    const id = request.competitionId || (game && game.match && game.match.catalogCompetitionId) || '';
    const competition = competitions.find(item => item.id === id);
    // Manual: vale a ordem montada no painel (arrastar); da competição/SofaScore, por gols.
    const base = ((request.manual ? request.rows : competition?.scorers) || []).filter(item => item && item.name).slice();
    const list = request.manual ? base : base.sort((a, b) => b.goals - a.goals);
    if (!list.length) return null;
    const teams = (catalog && catalog.teams) || [];
    const count = request.kind === 'corner' ? 5 : 10;
    return {
      kind: request.kind === 'corner' ? 'corner' : 'full',
      title: ['ARTILHARIA', upper(competition?.name || game?.match?.competition)].filter(Boolean).join(' · '),
      players: list.slice(0, count).map((item, index) => {
        const team = teams.find(entry => entry.id === item.teamId) || null;
        // Posição: empatados em gols dividem a posição (1, 2, 2, 4…).
        const position = list.findIndex(other => other.goals === item.goals) + 1;
        return { position: index && list[index - 1].goals === item.goals ? position : index + 1, name: upper(item.name), team: upper(item.team) || upper(team && team.name),
          abbr: upper(team && team.abbr) || upper(item.team).slice(0, 3), crest: item.crest || (team && team.crest) || '', color: (team && team.primary) || '#363636', photo: item.photo || '', goals: item.goals };
      })
    };
  }

  window.PlacarGeoScorersRules = { scorersView };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text !== '') node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
  const fromLeft = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }];

  function crest(parent, player, className) {
    const holder = make(className, parent);
    const initials = () => { holder.classList.add('is-text'); holder.style.background = player.color; holder.textContent = player.abbr; };
    if (!player.crest) initials();
    else { const img = make('', holder, 'img'); img.alt = ''; img.src = imageUrl(player.crest); img.onerror = () => { img.remove(); initials(); }; }
    return holder;
  }
  function fit(node, max) {
    if (node.scrollWidth > max) node.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(node).fontSize) * max / node.scrollWidth)}px`;
  }

  function buildFull(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const stage = make('geo-cup-stage geo-scorers-stage', root);
    const head = make('gsc-head', stage, 'div', view.title);
    const first = view.players[0];
    const card = make('gsc-first', stage);
    const photo = make('gsc-photo', card);
    if (first.photo) { const img = make('', photo, 'img'); img.alt = ''; img.src = imageUrl(first.photo); img.onerror = () => img.remove(); }
    const name = make('gsc-first-name', card, 'div', first.name);
    const team = make('gsc-first-team', card);
    crest(team, first, 'gsc-crest');
    make('', team, 'span', first.team);
    const goals = make('gsc-first-goals', stage);
    make('', goals, 'b', String(first.goals));
    make('', goals, 'small', first.goals === 1 ? 'GOL' : 'GOLS');
    const strip = make('gsc-strip', stage);
    make('', strip, 'i');
    make('', strip, 'b').style.background = first.color;
    const list = make('gsc-list', stage);
    view.players.slice(1).forEach((player, index) => {
      const row = make('gsc-row', list);
      make('gsc-pos', row, 'span', String(player.position));
      crest(row, player, 'gsc-crest');
      make('gsc-name', row, 'span', player.name);
      make('gsc-goals', row, 'span', String(player.goals));
      play(row, fromLeft, 350, 350 + index * 60);
    });
    fit(name, 480);
    [...list.querySelectorAll('.gsc-name')].forEach(node => fit(node, 600));
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 0);
    play(card, fromLeft, 500, 100);
    play(goals, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, 400);
    play(strip, fromLeft, 400, 450);
    return stage;
  }

  function buildCorner(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('geo-scorers-corner', root);
    const head = make('gsc-head', box, 'div', view.title);
    view.players.forEach((player, index) => {
      const row = make('gsc-row', box);
      make('gsc-pos', row, 'span', String(player.position));
      crest(row, player, 'gsc-crest');
      make('gsc-name', row, 'span', player.name);
      make('gsc-goals', row, 'span', String(player.goals));
      fit(row.querySelector('.gsc-name'), 420);
      play(row, fromLeft, 350, 150 + index * 60);
    });
    const strip = make('gsc-strip', box);
    make('', strip, 'i');
    make('', strip, 'b');
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 0);
    return box;
  }

  let node = null;
  let kind = '';
  let timer = null;
  let lastId = 0;
  let seeded = false;
  let gameId = null;
  let done = null;

  function stop(animated = true) {
    clearTimeout(timer);
    if (!node) return;
    const leaving = node;
    node = null;
    kind = '';
    if (animated) { leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }); setTimeout(() => leaving.remove(), 320); } else leaving.remove();
    if (done) done();
  }

  function update(request = {}, game = null, active = false, catalog = null, onDone = null) {
    done = onDone;
    if (node && (!active || !game || game.id !== gameId)) stop(false);
    if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      stop(false);
      const view = scorersView(game, catalog, request);
      if (!view) return;
      node = view.kind === 'corner' ? buildCorner(view) : buildFull(view);
      kind = view.kind;
      gameId = game.id;
      if (instant) node.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      if (!request.fixed) timer = setTimeout(() => stop(true), Math.max(3, Number(request.seconds) || 12) * 1000);
    };
    if (!seeded) { seeded = true; lastId = request.id || 0; if (request.action === 'show' && request.fixed && request.id) go(true); return; }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    go(false);
  }

  window.PlacarGeoScorers = { update, stop, busy: () => Boolean(node && kind === 'full') };
})();
