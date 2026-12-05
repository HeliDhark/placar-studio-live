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
  const validHex = value => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : '');
  const liftBlack = hex => {
    const clean = validHex(hex);
    if (!clean) return '#363636';
    if (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack) return window.PlacarLinhaRules.liftBlack(clean);
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    return Math.max(r, g, b) < 28 ? '#363636' : clean;
  };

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

  // Modelo Geométrico (Opção 3B — 3 degraus contínuos): separa competição·fase (degrau do meio) do momento (degrau branco inferior).
  function geoLowScoreSnapshot(game) {
    const match = (game && game.match) || {};
    const shootout = window.Placar && window.Placar.shootoutOutcome ? window.Placar.shootoutOutcome(game) : null;
    const teams = (game && game.teams) || {};
    const side = key => {
      const team = teams[key] || {};
      const abbr = upper(team.abbr) || (key === 'home' ? 'CAS' : 'FOR');
      const primary = validHex(team.primary) || (key === 'home' ? '#e33b2f' : '#1769d2');
      return {
        name: upper(team.name) || abbr,
        abbr,
        crest: text(team.crest),
        score: Math.max(0, Math.floor(Number(key === 'home' ? match.scoreHome : match.scoreAway) || 0)),
        strip: liftBlack(primary),
        stripColors: window.Placar && window.Placar.geoStripColors ? window.Placar.geoStripColors({ ...team, primary }) : [liftBlack(primary), '#000000']
      };
    };
    return {
      home: side('home'),
      away: side('away'),
      comp: [upper(match.competition), upper(match.round)].filter(Boolean),
      // Jogo de tempo único: não há "1º tempo" para mostrar.
      moment: shootout ? `PÊNALTIS ${shootout.home} × ${shootout.away}` : (Number(match.halves) === 1 && match.period === 'FIRST_HALF' ? '' : MOMENTS[match.period] || ''),
      lose: shootout ? shootout.lose : ''
    };
  }

  // O automático entra quando o jogo chega ao intervalo ou ao fim.
  const autoMoment = period => period === 'HALF_TIME' || period === 'FINISHED';

  window.PlacarTvLowScoreRules = { lowScoreSnapshot, geoLowScoreSnapshot, autoMoment };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ENTRY_MS = 1200;
  const EXIT_MS = 300;
  // Espaço do nome: centralizado entre a margem do escudo (56 px) e a do placar (84 px).
  const NAME_ROOM = 400 - 56 - 84;
  // Espaço útil do nome no bloco de 309,2 px do Modelo Geométrico (56 px do lado do escudo + 20 px do lado do quadro central).
  // Placar embaixo do Geométrico (mockup aprovado 2026-11-06): o escudo fica num quadrado preto de 84,57 px preso à
  // ponta de cada bloco (a faixa branca + cor passa embaixo do escudo e do nome); a faixa da competição só do tamanho
  // do texto; a caixa do momento com a largura do quadro do placar.
  const GEO_NAME_ROOM = 309.2 - 40;
  const GEO_COMP_MAX = 900;
  const GEO_CREST = 56;
  const GEO_CREST_HOME = 482.43 + 84.57 / 2 - GEO_CREST / 2;
  const GEO_CREST_AWAY = 1353 + 84.57 / 2 - GEO_CREST / 2;
  const GEO_CREST_CENTER = 960 - GEO_CREST / 2;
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
  let isGeo = false;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let lastRequestId = 0;
  let seeded = false;
  let gameId = null;
  let changed = null;

  const notify = () => { if (changed) setTimeout(changed, 0); };

  function buildGeo(snap) {
    const root = document.getElementById('overlayRoot') || document.body;
    box = make('tvl-box is-geo', root);
    const home = make('tvl-team is-home', box);
    const homeName = make('tvl-name', home, 'span');
    homeName.textContent = snap.home.name;
    const homeFoot = make('tvl-geo-foot', home);
    make('tvl-geo-wline', homeFoot, 'i');
    const homeBar = make('tvl-geo-bar', homeFoot, 'b');
    homeBar.style.background = window.Placar && window.Placar.geoStripPaint ? `linear-gradient(90deg, ${window.Placar.geoStripPaint(snap.home.stripColors, 0, 100)})` : `linear-gradient(90deg, ${snap.home.strip} 50%, #000 50%)`;

    const square = make('tvl-geo-square', box);
    const scoreHome = make('tvl-score is-home', square);
    scoreHome.textContent = String(snap.home.score);
    const sep = make('tvl-sep', square);
    const scoreAway = make('tvl-score is-away', square);
    scoreAway.textContent = String(snap.away.score);

    const away = make('tvl-team is-away', box);
    const awayName = make('tvl-name', away, 'span');
    awayName.textContent = snap.away.name;
    awayName.classList.toggle('is-lose', snap.lose === 'away');
    homeName.classList.toggle('is-lose', snap.lose === 'home');
    const awayFoot = make('tvl-geo-foot', away);
    make('tvl-geo-wline', awayFoot, 'i');
    const awayBar = make('tvl-geo-bar', awayFoot, 'b');
    awayBar.style.background = window.Placar && window.Placar.geoStripPaint ? `linear-gradient(90deg, ${window.Placar.geoStripPaint(snap.away.stripColors, 0, 100, true)})` : `linear-gradient(90deg, #000 50%, ${snap.away.strip} 50%)`;

    const crestHome = crestInto(box, 'tvl-crest is-home', snap.home);
    const crestAway = crestInto(box, 'tvl-crest is-away', snap.away);

    let comp = null;
    let compText = null;
    if (snap.comp.length) {
      comp = make('tvl-comp', box);
      compText = make('tvl-comp-text', comp, 'span');
      compText.textContent = snap.comp.join(' · ');
      const compFoot = make('tvl-geo-foot', comp);
      make('tvl-geo-wline', compFoot, 'i');
      const compBar = make('tvl-geo-bar', compFoot, 'b');
      compBar.style.background = window.Placar && window.Placar.geoStripPaint ? `linear-gradient(90deg, ${window.Placar.geoStripPaint(snap.home.stripColors, 0, 50)}, ${window.Placar.geoStripPaint(snap.away.stripColors, 50, 100, true)})` : `linear-gradient(90deg, ${snap.home.strip} 50%, ${snap.away.strip} 50%)`;
    }

    let moment = null;
    if (snap.moment) {
      moment = make('tvl-moment', box);
      if (!comp) moment.classList.add('is-no-comp');
      moment.textContent = snap.moment;
    }

    refs = { geo: true, square, comp, compText, moment, home, away, scores: [scoreHome, scoreAway], sep, crestHome, crestAway };
    const fit = () => {
      [homeName, awayName].forEach(label => {
        label.style.transform = '';
        if (label.scrollWidth > GEO_NAME_ROOM) label.style.transform = `scaleX(${(GEO_NAME_ROOM / label.scrollWidth).toFixed(4)})`;
      });
      if (compText) {
        // A faixa acompanha o texto (centrada); texto maior que o máximo encolhe na largura.
        compText.style.transform = '';
        const room = Math.min(GEO_COMP_MAX, compText.scrollWidth);
        if (compText.scrollWidth > room) compText.style.transform = `scaleX(${(room / compText.scrollWidth).toFixed(4)})`;
        const width = Math.round((room + 44) / 2) * 2;
        comp.style.width = `${width}px`;
        comp.style.left = `${(960 - width / 2).toFixed(1)}px`;
      }
    };
    fit();
    const mine = box;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (box === mine) fit(); });
  }

  function build(snap, geo = false) {
    if (geo) { buildGeo(snap); return; }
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
    refs = { geo: false, comp, home, away, scores: [scoreHome, scoreAway], sep, crestHome, crestAway };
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
    if (refs.geo) {
      const sqOpen = span(ms, 0, 350);
      const open = span(ms, 200, 750);
      const comp = span(ms, 550, 950);
      const mom = span(ms, 800, 1200);
      const sqSide = ((1 - sqOpen) * 50).toFixed(2);
      refs.square.style.clipPath = sqOpen >= 1 ? '' : `inset(0 ${sqSide}% 0 ${sqSide}%)`;
      refs.sep.style.transform = sqOpen >= 1 ? '' : `scaleY(${sqOpen.toFixed(3)})`;
      refs.home.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
      refs.away.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
      const homeFrom = GEO_CREST_CENTER - 42;
      const awayFrom = GEO_CREST_CENTER + 42;
      refs.crestHome.style.left = `${(homeFrom + (GEO_CREST_HOME - homeFrom) * open).toFixed(1)}px`;
      refs.crestAway.style.left = `${(awayFrom + (GEO_CREST_AWAY - awayFrom) * open).toFixed(1)}px`;
      [refs.crestHome, refs.crestAway].forEach(node => {
        node.style.opacity = sqOpen > 0 ? '1' : '0';
        node.style.transform = sqOpen >= 1 ? '' : `scale(${(0.5 + 0.5 * sqOpen).toFixed(3)})`;
      });
      refs.scores.forEach(node => {
        node.style.opacity = String(open);
        node.style.transform = open >= 1 ? '' : `translateY(${((1 - open) * 14).toFixed(1)}px)`;
      });
      if (refs.comp) {
        refs.comp.style.clipPath = comp >= 1 ? '' : `inset(0 0 ${((1 - comp) * 100).toFixed(2)}% 0)`;
        refs.comp.style.transform = comp >= 1 ? '' : `translateY(${(-((1 - comp) * 38)).toFixed(1)}px)`;
      }
      if (refs.moment) {
        refs.moment.style.clipPath = mom >= 1 ? '' : `inset(0 0 ${((1 - mom) * 100).toFixed(2)}% 0)`;
        refs.moment.style.transform = mom >= 1 ? '' : `translateY(${(-((1 - mom) * 32)).toFixed(1)}px)`;
      }
      return;
    }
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
    isGeo = Boolean(options.geo);
    running = true;
    build(isGeo ? geoLowScoreSnapshot(game) : lowScoreSnapshot(game), isGeo);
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
  // blocked: uma tela cheia está no ar (ela tem a vez).
  function update(request = {}, game = null, active = false, options = {}) {
    changed = options.onChange || changed;
    const wantGeo = Boolean(options.geo);
    const modeChanged = Boolean(box && isGeo !== wantGeo);
    if (box && (!active || !game || game.id !== gameId || modeChanged)) stop(false);
    if (box && running && options.blocked) stop(false);
    if (!active || !game) { lastRequestId = request.id || lastRequestId; seeded = true; return; }
    if (!seeded) {
      seeded = true;
      lastRequestId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && !options.blocked) start(game, { fixed: true, instant: true, geo: wantGeo });
      return;
    }
    if (options.autoPeriod && !options.blocked && autoMoment(options.autoPeriod)) start(game, { seconds: request.seconds || 10, geo: wantGeo });
    if (!request.id || request.id === lastRequestId) {
      if (modeChanged && request.action === 'show' && request.fixed && request.id && !options.blocked) start(game, { fixed: true, instant: true, geo: wantGeo });
      return;
    }
    lastRequestId = request.id;
    if (request.action !== 'show') { if (box) stop(true); return; }
    if (options.blocked) return;
    start(game, { seconds: request.seconds, fixed: Boolean(request.fixed), geo: wantGeo });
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
