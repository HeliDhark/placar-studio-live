(function () {
  'use strict';

  // Placar embaixo do Modelo TV (conceito aprovado): no centro da parte de baixo, faixa da casa na cor do time e do
  // visitante escura, escudos nas pontas, nomes inteiros e o placar; em cima, "COMPETIÇÃO · FASE · MOMENTO".
  // Entra pelo painel ou sozinho no intervalo e no fim de jogo; o placar de cima sai enquanto ele está no ar.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const MOMENTS = {
    FIRST_HALF: '1º TEMPO', HALF_TIME: 'INTERVALO', SECOND_HALF: '2º TEMPO', EXTRA_FIRST: 'PRORROGAÇÃO',
    EXTRA_INTERVAL: 'INTERVALO DA PRORROGAÇÃO', EXTRA_SECOND: 'PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS',
    FINISHED: 'FIM DE JOGO'
  };
  const AWAY_COLORS = ['#1a1a1a', '#4a4a4a'];

  function lowScoreSnapshot(game) {
    const P = window.Placar;
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const side = key => {
      const team = teams[key] || {};
      const abbr = upper(team.abbr) || (key === 'home' ? 'CAS' : 'FOR');
      const colors = P.model3TeamColors(team.primary, key);
      return {
        name: upper(team.name) || abbr,
        abbr,
        crest: text(team.crest),
        score: Number(key === 'home' ? match.scoreHome : match.scoreAway) || 0,
        colors: key === 'home' ? [colors.dark, colors.light] : AWAY_COLORS.slice()
      };
    };
    return {
      home: side('home'),
      away: side('away'),
      label: [upper(match.competition), upper(match.round), MOMENTS[match.period] || ''].filter(Boolean)
    };
  }

  // O automático entra quando o jogo chega ao intervalo ou ao fim.
  const autoMoment = period => period === 'HALF_TIME' || period === 'FINISHED';

  window.PlacarTvLowScoreRules = { lowScoreSnapshot, autoMoment };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ENTRY_MS = 1200;
  const EXIT_MS = 300;
  // Espaço do nome: da borda (96 px do escudo) até o número do placar (70 px), com 14 px de folga.
  const NAME_ROOM = 400 - 96 - 70 - 14;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1).
  const ease = t => {
    t = clamp01(t);
    if (t === 0 || t === 1) return t;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 30; i += 1) {
      u = (lo + hi) / 2;
      const x = 3 * (1 - u) * (1 - u) * u * 0.42 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  };
  const span = (ms, from, to) => ease((ms - from) / (to - from));
  const CREST_HOME = 520;
  const CREST_AWAY = 1316;
  const CREST_CENTER = 960 - 42;

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  // Fonte do texto do Modelo 3 (a do pacote, quando carregada); "Segoe UI" de reserva.
  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  function crestInto(parent, className, team) {
    if (!team.crest) {
      const fallback = make(`${className} is-fallback`, parent);
      fallback.textContent = team.abbr;
      return fallback;
    }
    const img = make(className, parent, 'img');
    img.alt = team.name;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`;
        return;
      }
      img.removeAttribute('src');
      img.style.visibility = 'hidden';
    };
    img.src = team.crest;
    return img;
  }

  let box = null;
  let refs = null;
  let running = false;
  let leaving = false;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let lastRequestId = 0;
  let seeded = false;
  let gameId = null;
  let changed = null;

  const notify = () => { if (changed) setTimeout(changed, 0); };

  function build(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvl-box', root);
    const family = textFont();
    if (family) box.style.fontFamily = family;
    const comp = snap.label.length ? make('tvl-comp', box) : null;
    if (comp) comp.textContent = snap.label.join(' · ');
    const home = make('tvl-team is-home', box);
    home.style.background = `linear-gradient(90deg, ${snap.home.colors[0]}, ${snap.home.colors[1]})`;
    make('tvl-name', home, 'span').textContent = snap.home.name;
    const away = make('tvl-team is-away', box);
    away.style.background = `linear-gradient(90deg, ${snap.away.colors[0]}, ${snap.away.colors[1]})`;
    make('tvl-name', away, 'span').textContent = snap.away.name;
    const scoreHome = make('tvl-score is-home', box);
    scoreHome.textContent = String(snap.home.score);
    const scoreAway = make('tvl-score is-away', box);
    scoreAway.textContent = String(snap.away.score);
    const sep = make('tvl-sep', box);
    const crestHome = crestInto(box, 'tvl-crest is-home', snap.home);
    const crestAway = crestInto(box, 'tvl-crest is-away', snap.away);
    refs = { comp, home, away, scores: [scoreHome, scoreAway], sep, crestHome, crestAway };
    // Nome longo encolhe na largura para caber antes do placar (mede de novo quando a fonte terminar de carregar).
    const fit = () => {
      [home, away].forEach(node => {
        const label = node.firstChild;
        label.style.transform = '';
        if (label.scrollWidth > NAME_ROOM) label.style.transform = `scaleX(${(NAME_ROOM / label.scrollWidth).toFixed(4)})`;
      });
    };
    fit();
    const mine = box;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (box === mine) fit(); });
  }

  // Entrada: escudos surgem juntos no centro e se afastam abrindo as faixas; depois a competição e o placar.
  function applyEntry(ms) {
    if (!refs) return;
    const pop = span(ms, 0, 300);
    const open = span(ms, 250, 750);
    const comp = span(ms, 650, 1050);
    const score = span(ms, 900, 1200);
    const homeFrom = CREST_CENTER - 46;
    const awayFrom = CREST_CENTER + 46;
    refs.crestHome.style.left = `${(homeFrom + (CREST_HOME - homeFrom) * open).toFixed(1)}px`;
    refs.crestAway.style.left = `${(awayFrom + (CREST_AWAY - awayFrom) * open).toFixed(1)}px`;
    [refs.crestHome, refs.crestAway].forEach(node => {
      node.style.opacity = pop > 0 ? '1' : '0';
      node.style.transform = pop >= 1 ? '' : `scale(${(0.4 + 0.6 * pop).toFixed(3)})`;
    });
    refs.home.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
    refs.away.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
    refs.sep.style.opacity = open > 0.9 ? '1' : '0';
    if (refs.comp) {
      const side = ((1 - comp) * 50).toFixed(2);
      refs.comp.style.clipPath = comp >= 1 ? '' : `inset(0 ${side}% 0 ${side}%)`;
    }
    refs.scores.forEach(node => {
      node.style.opacity = String(score);
      node.style.transform = score >= 1 ? '' : `translateY(${((1 - score) * 14).toFixed(1)}px)`;
    });
  }

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    clearTimeout(exitTimer);
    entryTimer = holdTimer = exitTimer = null;
  }

  function start(game, options = {}) {
    stop(false);
    gameId = game && game.id;
    running = true;
    build(lowScoreSnapshot(game));
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    notify();
    if (options.instant) { applyEntry(ENTRY_MS); hold(); return; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      applyEntry(ENTRY_MS);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= ENTRY_MS) { finish(); return; }
      applyEntry(ms);
      rafId = requestAnimationFrame(tick);
    };
    applyEntry(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, ENTRY_MS + 80);
  }

  // Saída: esmaece rápido; o placar de cima volta quando ela some.
  function stop(animated = true) {
    if (!box) { running = false; return; }
    clearHandles();
    const old = box;
    const drop = () => {
      old.remove();
      if (box === old) { box = null; refs = null; }
      leaving = false;
      notify();
    };
    running = false;
    if (!animated) { drop(); return; }
    leaving = true;
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(drop, EXIT_MS);
  }

  // Pedido do painel (visual.lowScoreShow) e o automático (período novo de intervalo ou fim, com a chave ligada).
  // blocked: uma tela cheia do Modelo 3 está no ar (ela tem a vez).
  function update(request = {}, game = null, active = false, options = {}) {
    changed = options.onChange || changed;
    if (box && (!active || !game || game.id !== gameId)) stop(false);
    if (box && running && options.blocked) stop(false);
    if (!active || !game) { lastRequestId = request.id || lastRequestId; seeded = true; return; }
    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && !options.blocked) start(game, { fixed: true, instant: true });
      return;
    }
    if (options.autoPeriod && !options.blocked && autoMoment(options.autoPeriod)) start(game, { seconds: request.seconds || 10 });
    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;
    if (request.action !== 'show') { if (box) stop(true); return; }
    if (options.blocked) return;
    start(game, { seconds: request.seconds, fixed: Boolean(request.fixed) });
  }

  window.PlacarTvLowScore = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    // Quadro fixo da entrada (testes e fotos): a animação em curso para de redesenhar.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; applyEntry(ms); },
    debug: () => ({ running, leaving })
  };
})();
