(function () {
  'use strict';

  // Letreiro do Modelo TV (aprovado em 2026-11-08, no desenho do mini placar da Globo): faixa escura no pé da tela com a
  // etiqueta da competição e da rodada (borda verde-limão) e os outros jogos passando da direita para a esquerda, cada
  // um como mini placar: escudo · faixa da casa (sigla + gols) | faixa do visitante (gols + sigla) · escudo, e a
  // situação em verde-limão (FIM, minuto, hora). Gol num desses jogos: caixa verde-limão "GOL" por 12 s.
  // Dados: PlacarGeoTickerRules.tickerView (o mesmo do Geométrico, rodada do SofaScore).

  const GOAL_MS = 12000;
  const SPEED = 90; // px por segundo
  if (typeof document === 'undefined') return;

  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const lift = color => (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack(color || '#333333') : (color || '#333333'));
  const colorsOf = (primary, side) => {
    const P = window.Placar;
    const colors = P && P.model3TeamColors ? P.model3TeamColors(lift(primary), side) : { dark: '#222222', light: '#444444' };
    return [colors.dark, colors.light];
  };

  let box = null;
  let track = null;
  let headText = null;
  let lastKey = '';
  let totals = null;
  const goalUntil = new Map();
  let goalTimer = null;
  // Ligado mas fora do ar por causa de outra peça no pé da tela: o overlay confere de novo até liberar.
  let held = false;

  function crest(parent, team) {
    const img = make('tvk-crest', parent, 'img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    if (!team.crest) { img.style.visibility = 'hidden'; return; }
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`; return; }
      img.style.visibility = 'hidden';
    };
    img.src = team.crest;
  }

  function item(parent, game, goal) {
    const node = make('tvk-game', parent);
    crest(node, game.home);
    const scheduled = game.status !== 'live' && game.status !== 'finished';
    const home = make('tvk-band is-home', node);
    const [h0, h1] = colorsOf(game.home.primary, 'home');
    home.style.background = `linear-gradient(90deg, ${h0}, ${h1})`;
    make('tvk-abbr', home, 'span', game.home.abbr);
    make('tvk-goals', home, 'span', scheduled ? '' : String(game.homeScore));
    make('tvk-sep', node);
    const away = make('tvk-band is-away', node);
    const [a0, a1] = colorsOf(game.away.primary, 'home');
    away.style.background = `linear-gradient(90deg, ${a0}, ${a1})`;
    make('tvk-goals', away, 'span', scheduled ? '' : String(game.awayScore));
    make('tvk-abbr', away, 'span', game.away.abbr);
    crest(node, game.away);
    if (goal) make('tvk-goal', node, 'span', 'GOL');
    else make('tvk-tag', node, 'span', game.tag);
  }

  function render(view) {
    const now = Date.now();
    const key = JSON.stringify([view.head, view.games, [...goalUntil].filter(([, until]) => until > now).map(([id]) => id)]);
    if (key === lastKey) return;
    lastKey = key;
    headText.textContent = view.head;
    track.textContent = '';
    // Duas cópias seguidas: a faixa anda metade do comprimento e recomeça sem emenda.
    for (let copy = 0; copy < 2; copy += 1) {
      const row = make('tvk-row', track);
      view.games.forEach(game => item(row, game, (goalUntil.get(game.eventId) || 0) > now));
    }
    const width = track.firstChild.offsetWidth || 1000;
    track.style.animationDuration = `${Math.max(10, width / SPEED)}s`;
  }

  function show(view) {
    if (!box) {
      const root = document.getElementById('overlayRoot') || document.body;
      box = make('tv-ticker', root);
      const head = make('tvk-head', box);
      headText = make('', head, 'span');
      const window_ = make('tvk-window', box);
      track = make('tvk-track', window_);
      if (box.animate) box.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 450, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
    }
    render(view);
  }

  function hide() {
    if (!box) return;
    const leaving = box;
    box = null;
    track = null;
    lastKey = '';
    if (leaving.animate) leaving.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 350, easing: 'cubic-bezier(.42,0,0,1)', fill: 'forwards' });
    setTimeout(() => leaving.remove(), 380);
  }

  // Pedido do painel (visual.tickerShow: chave ligada, o mesmo do Geométrico); active: a cena está no Modelo TV.
  // blocked: tela cheia, escalação ou placar embaixo no ar (a faixa sai e volta depois).
  function update(request = {}, game = null, active = false, state = {}, options = {}) {
    const rules = window.PlacarGeoTickerRules;
    const competitionId = request.competitionId || (game && game.match && game.match.catalogCompetitionId) || '';
    const view = active && request.enabled && game && rules ? rules.tickerView(state.catalog, state.liveRounds, competitionId, game) : null;
    held = false;
    if (!view) { totals = null; return hide(); }
    const fresh = rules.newGoals(totals, view.games);
    totals = new Map(view.games.map(game_ => [game_.eventId, game_.homeScore + game_.awayScore]));
    if (fresh.length) {
      const until = Date.now() + GOAL_MS;
      fresh.forEach(id => goalUntil.set(id, until));
      clearTimeout(goalTimer);
      goalTimer = setTimeout(() => { if (box) { lastKey = ''; render(rules.tickerView(state.catalog, state.liveRounds, competitionId, game) || view); } }, GOAL_MS + 50);
    }
    if (options.blocked) { held = true; return hide(); }
    show(view);
  }

  window.PlacarTvTicker = { update, hide, visible: () => Boolean(box), held: () => held };
})();
