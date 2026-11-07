(function () {
  'use strict';

  // Estatísticas do intervalo do Modelo Geométrico (mockup aprovado: conceito 1, variação 4 —
  // imagens-geometrico/mockups/bloco-d-estatisticas-v.png). Tela cheia: faixa preta com os escudos grandes passando das
  // pontas, nomes e o placar numa caixa branca alta no meio; até 8 linhas (preto e preto claro alternados) com o nome
  // no meio, o número de cada time nas pontas (quem está atrás em cinza) e as barras saindo do centro nas cores.

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const MOMENTS = { HALF_TIME: 'INTERVALO', FINISHED: 'FIM DE JOGO', EXTRA_INTERVAL: 'INTERVALO DA PRORROGAÇÃO' };
  const number = text => { const value = parseFloat(String(text || '').replace(',', '.')); return Number.isFinite(value) ? Math.max(0, value) : 0; };

  // ---- Regras puras (testadas) ----
  // Cor quase preta (nenhum canal passa de 60) some sobre a linha preta: a barra vira cinza claro. Vermelho puro, grená
  // e marinho continuam com a própria cor.
  const darkest = hex => Math.max(...[1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)));
  const isDark = hex => !/^#[0-9a-f]{6}$/i.test(hex || '') || darkest(hex) <= 60;
  function barColor(hex) {
    return isDark(hex) ? '#9a9a9a' : String(hex).toLowerCase();
  }
  function halfStatsView(game, keys = [], title = '') {
    const P = window.Placar;
    if (!P || !game) return null;
    const rows = (keys || []).slice(0, 8).map(key => P.model3StatSnapshot(game, { key })).filter(Boolean).map(stat => {
      const home = number(stat.home);
      const away = number(stat.away);
      const total = home + away;
      return {
        label: stat.label, home: stat.home, away: stat.away,
        share: total > 0 ? home / total : 0.5,
        lead: home > away ? 'home' : away > home ? 'away' : ''
      };
    });
    if (!rows.length) return null;
    const match = game.match || {};
    const teams = game.teams || {};
    const team = side => {
      const value = teams[side] || {};
      const lift = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack : color => color;
      const stripColors = P.geoStripColors ? P.geoStripColors(value) : [];
      return { stripColors, name: upper(value.name) || upper(value.abbr), abbr: upper(value.abbr), crest: value.crest || '', color: lift(/^#[0-9a-f]{6}$/i.test(value.primary || '') ? value.primary : (side === 'home' ? '#e33b2f' : '#1769d2')) };
    };
    const home = team('home');
    const away = team('away');
    const raw = side => ({ primary: (teams[side] || {}).primary, secondary: (teams[side] || {}).secondary });
    home.bar = barColor(raw('home').primary);
    away.bar = barColor(raw('away').primary);
    if (isDark(raw('home').primary) && isDark(raw('away').primary)) {
      const second = raw('away').secondary;
      away.bar = /^#[0-9a-f]{6}$/i.test(second || '') && !isDark(second) && second.toLowerCase() !== home.bar ? second : '#ffffff';
    }
    const head = upper(title) || [MOMENTS[match.period] || 'ESTATÍSTICAS', upper(match.competition)].filter(Boolean).join(' · ');
    return { head, home, away, score: { home: Math.max(0, Math.floor(Number(match.scoreHome) || 0)), away: Math.max(0, Math.floor(Number(match.scoreAway) || 0)) }, rows };
  }


  window.PlacarGeoHalfStatsRules = { halfStatsView, barColor };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const L = 460;
  const W = 1000;
  const HEAD_Y = 130;
  const HEAD_H = 120;
  const CREST = 170;
  const SQ = 150;
  const ROW_Y = 300;
  const ROW_H = 80;
  const ROW_STEP = 88;
  const HALF = 300;
  const EXIT_MS = 400;
  const fromLeft = [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }];
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const place = (node, x, y, w, h) => { Object.assign(node.style, { left: `${x}px`, top: `${y}px`, ...(w != null ? { width: `${w}px` } : {}), ...(h != null ? { height: `${h}px` } : {}) }); return node; };
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);

  let stage = null;
  let timers = [];
  let doneHandler = null;
  let seeded = false;
  let lastId = 0;
  let gameId = null;

  function crest(parent, team, x) {
    if (team.crest) {
      const img = place(make('ghs-crest', parent, 'img'), x, HEAD_Y + (HEAD_H - CREST) / 2, CREST, CREST);
      img.alt = '';
      img.src = imageUrl(team.crest);
      img.onerror = () => img.remove();
      return img;
    }
    const round = place(make('ghs-crest is-round', parent, 'div', team.abbr), x + 25, HEAD_Y + (HEAD_H - 120) / 2, 120, 120);
    round.style.background = team.color;
    return round;
  }

  function build(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    stage = make('geo-cup-stage geo-halfstats-stage', root);
    play(make('ghs-bg', stage), [{ opacity: 0 }, { opacity: 1 }], 300, 0);
    const head = make('ghs-head', stage, 'div', view.head);
    head.style.top = `${HEAD_Y - 70}px`;
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, 500);
    const band = place(make('ghs-band', stage), L, HEAD_Y, W, HEAD_H);
    play(band, fromLeft, 500, 100);
    const P = window.Placar;
    const paint = (team, reverse) => (P.geoStripPaint && team.stripColors.length ? `linear-gradient(90deg, ${P.geoStripPaint(team.stripColors, 0, 100, reverse)})` : team.color);
    const strips = [[L, 960 - SQ / 2 - L, paint(view.home, false)], [960 + SQ / 2, L + W - 960 - SQ / 2, paint(view.away, true)]].map(([x, w, color]) => {
      const strip = place(make('ghs-strip', stage), x, HEAD_Y + HEAD_H, w, 12);
      make('', strip, 'i');
      make('', strip, 'b').style.background = color;
      play(strip, fromLeft, 400, 450);
      return strip;
    });
    const homeName = place(make('ghs-name', stage, 'div', view.home.name), L + CREST / 2 + 30, HEAD_Y, 960 - SQ / 2 - L - CREST / 2 - 50, HEAD_H);
    const awayName = place(make('ghs-name is-away', stage, 'div', view.away.name), 960 + SQ / 2 + 20, HEAD_Y, L + W - 960 - SQ / 2 - CREST / 2 - 50, HEAD_H);
    [homeName, awayName].forEach(node => {
      const room = node.clientWidth;
      const text = make('', null, 'span', node.textContent);
      node.textContent = '';
      node.appendChild(text);
      if (text.offsetWidth > room) node.style.fontSize = `${Math.max(22, Math.floor(48 * room / text.offsetWidth))}px`;
      play(node, [{ opacity: 0 }, { opacity: 1 }], 300, 450);
    });
    const square = place(make('ghs-score', stage), 960 - SQ / 2, HEAD_Y - 14, SQ, HEAD_H + 28);
    make('', square, 'span', String(view.score.home));
    make('', square, 'i');
    make('', square, 'span', String(view.score.away));
    play(square, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 400, 250);
    [crest(stage, view.home, L - CREST / 2), crest(stage, view.away, L + W - CREST / 2)].forEach(node => play(node, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], 400, 550));
    view.rows.forEach((row, index) => {
      const y = ROW_Y + index * ROW_STEP;
      const line = place(make(`ghs-row${index % 2 ? ' is-alt' : ''}`, stage), L, y, W, ROW_H);
      make('ghs-label', line, 'div', row.label);
      const home = make(`ghs-num${row.lead === 'away' ? ' is-behind' : ''}`, line, 'div', row.home);
      const away = make(`ghs-num is-away${row.lead === 'home' ? ' is-behind' : ''}`, line, 'div', row.away);
      home.style.left = '30px';
      away.style.right = '30px';
      const homeBar = place(make('ghs-bar', line), W / 2 - HALF * row.share, 48, HALF * row.share, 12);
      const awayBar = place(make('ghs-bar', line), W / 2, 48, HALF * (1 - row.share), 12);
      homeBar.style.background = view.home.bar;
      awayBar.style.background = view.away.bar;
      const delay = 700 + index * 70;
      play(line, fromLeft, 450, delay);
      play(homeBar, [{ transform: 'scaleX(0)', transformOrigin: 'right' }, { transform: 'scaleX(1)', transformOrigin: 'right' }], 500, delay + 300);
      play(awayBar, [{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'scaleX(1)', transformOrigin: 'left' }], 500, delay + 300);
    });
  }

  function stop(animated = true) {
    timers.forEach(clearTimeout);
    timers = [];
    if (!stage) return;
    const leaving = stage;
    stage = null;
    const done = doneHandler;
    doneHandler = null;
    if (!animated) { leaving.remove(); if (done) done(); return; }
    leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: EXIT_MS, fill: 'forwards' });
    setTimeout(() => { leaving.remove(); if (done) done(); }, EXIT_MS + 30);
  }

  function start(view, opts = {}, onDone) {
    stop(false);
    if (!view) return false;
    doneHandler = onDone || null;
    build(view);
    if (opts.instant) stage.getAnimations({ subtree: true }).forEach(animation => animation.finish());
    if (!opts.fixed) timers.push(setTimeout(() => stop(true), Math.max(4, Number(opts.seconds) || 15) * 1000));
    return true;
  }

  // Pedido do painel (visual.halfStatsShow); active: a cena está no Modelo Geométrico. onDone: o placar volta.
  function update(request = {}, game = null, active = false, onDone = null) {
    if (stage && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) { lastId = request.id || lastId; seeded = true; return; }
    const go = instant => {
      if (start(halfStatsView(game, request.keys || [], request.title || ''), { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, onDone)) gameId = game.id;
    };
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && game) go(true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    if (game) go(false);
  }

  window.PlacarGeoHalfStats = { update, stop, busy: () => Boolean(stage) };
})();
