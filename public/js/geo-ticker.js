(function () {
  'use strict';

  // Letreiro de outros jogos ao vivo do Modelo Geométrico (mockup aprovado: opção A,
  // imagens-geometrico/mockups/bloco-d-letreiro.png). Faixa preta no pé da tela com a caixa branca "OUTROS JOGOS ·
  // competição · rodada" e os jogos da rodada (SofaScore) passando da direita para a esquerda, sem o jogo da
  // transmissão. Gol num desses jogos: o placar fica branco e "GOL" no lugar do minuto por 12 s.

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const GOAL_MS = 12000;

  // ---- Regras puras (testadas) ----
  function tickerView(catalog, liveRounds, competitionId, game) {
    const competition = ((catalog && catalog.competitions) || []).find(item => item.id === competitionId);
    const live = (liveRounds || {})[competitionId] || {};
    const feed = live.feed && live.feed.enabled !== false && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
    const manual = !feed && window.Placar && window.Placar.resolveManualRound ? window.Placar.resolveManualRound(competition, live) : null;
    const sourceGames = feed ? feed.games : (manual ? manual.games : (Array.isArray(live.games) ? live.games : []));
    if (!competition || !sourceGames.length) return null;
    const teams = (catalog && catalog.teams) || [];
    const teamOf = (id, abbr, name) => {
      const found = id && teams.find(team => team.id === id);
      return { abbr: upper((found && found.abbr) || abbr || (found && found.name) || name).slice(0, 4), crest: (found && found.crest) || '', primary: (found && found.primary) || '' };
    };
    const broadcast = side => game && game.teams && game.teams[side] && game.teams[side].catalogTeamId;
    const games = sourceGames
      .filter(item => !(item.homeId && item.homeId === broadcast('home') && item.awayId === broadcast('away')))
      .map(item => ({
        eventId: String(item.eventId || item.id || ''),
        home: teamOf(item.homeId, item.homeAbbr, item.homeName),
        away: teamOf(item.awayId, item.awayAbbr, item.awayName),
        homeScore: Number(item.homeScore) || 0,
        awayScore: Number(item.awayScore) || 0,
        status: item.status,
        tag: item.status === 'live'
          ? (item.minute !== null && item.minute !== undefined ? `${item.minute}'` : 'AO VIVO')
          : item.status === 'finished'
            ? 'FIM'
            : (startText(item.startAt) || upper(item.whenLabel))
      }));
    if (!games.length) return null;
    const head = [upper(competition.name), feed && feed.round ? `RODADA ${feed.round}` : ''].filter(Boolean).join(' · ');
    return { head, games };
  }
  const two = value => String(value).padStart(2, '0');
  function startText(startAt) {
    if (!(Number(startAt) > 0)) return '';
    const date = new Date(Number(startAt) * 1000);
    return `${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  // Gols novos: jogos cujo placar subiu desde a última leitura (por eventId).
  function newGoals(before, games) {
    if (!before) return [];
    return games.filter(item => { const old = before.get(item.eventId); return old !== undefined && item.homeScore + item.awayScore > old; }).map(item => item.eventId);
  }

  window.PlacarGeoTickerRules = { tickerView, newGoals };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const SPEED = 90; // px por segundo
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  let box = null;
  let track = null;
  let lastKey = '';
  let totals = null;
  let goalUntil = new Map();
  let goalTimer = null;

  function item(parent, game, goal) {
    const node = make(`gtk-game${goal ? ' is-goal' : ''}${game.status === 'finished' ? ' is-done' : ''}`, parent);
    const crest = team => {
      if (!team.crest) return;
      const img = make('gtk-crest', node, 'img');
      img.alt = '';
      img.src = imageUrl(team.crest);
      img.onerror = () => img.remove();
    };
    crest(game.home);
    make('gtk-abbr', node, 'span', game.home.abbr);
    make('gtk-score', node, 'span', `${game.homeScore} × ${game.awayScore}`);
    make('gtk-abbr', node, 'span', game.away.abbr);
    crest(game.away);
    make('gtk-tag', node, 'span', goal ? 'GOL' : game.tag);
  }

  function render(view) {
    const now = Date.now();
    const key = JSON.stringify([view.head, view.games, [...goalUntil].filter(([, until]) => until > now).map(([id]) => id)]);
    if (key === lastKey) return;
    lastKey = key;
    box.querySelector('.gtk-head b').textContent = 'OUTROS JOGOS';
    box.querySelector('.gtk-head small').textContent = view.head;
    track.textContent = '';
    // Duas cópias seguidas: a faixa anda metade do comprimento e recomeça sem emenda.
    for (let copy = 0; copy < 2; copy += 1) {
      const row = make('gtk-row', track);
      view.games.forEach(game => item(row, game, (goalUntil.get(game.eventId) || 0) > now));
    }
    const width = track.firstChild.offsetWidth || 1000;
    track.style.animationDuration = `${Math.max(10, width / SPEED)}s`;
  }

  function show(view) {
    if (!box) {
      const root = document.getElementById('overlayRoot') || document.body;
      box = make('geo-ticker', root);
      const head = make('gtk-head', box);
      make('', head, 'b');
      make('', head, 'small');
      const window_ = make('gtk-window', box);
      track = make('gtk-track', window_);
      box.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 450, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
    }
    render(view);
  }

  function hide() {
    if (!box) return;
    const leaving = box;
    box = null;
    track = null;
    lastKey = '';
    leaving.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 350, easing: 'cubic-bezier(.42,0,0,1)', fill: 'forwards' });
    setTimeout(() => leaving.remove(), 380);
  }

  // Pedido do painel (visual.tickerShow: chave ligada); active: a cena está no Modelo Geométrico.
  function update(request = {}, game = null, active = false, state = {}) {
    const competitionId = request.competitionId || (game && game.match && game.match.catalogCompetitionId) || '';
    const view = active && request.enabled && game ? tickerView(state.catalog, state.liveRounds, competitionId, game) : null;
    if (!view) { totals = null; return hide(); }
    const fresh = newGoals(totals, view.games);
    totals = new Map(view.games.map(item => [item.eventId, item.homeScore + item.awayScore]));
    if (fresh.length) {
      const until = Date.now() + GOAL_MS;
      fresh.forEach(id => goalUntil.set(id, until));
      clearTimeout(goalTimer);
      goalTimer = setTimeout(() => { if (box) { lastKey = ''; render(tickerView(state.catalog, state.liveRounds, competitionId, game) || view); } }, GOAL_MS + 50);
    }
    show(view);
  }

  window.PlacarGeoTicker = { update, hide, visible: () => Boolean(box) };
})();
