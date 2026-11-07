(function () {
  'use strict';

  // Contagem regressiva do pré-jogo no Modelo Geométrico (mockup aprovado: imagens-geometrico/mockups/contagem.png, A):
  // no centro, "COMEÇA EM", os dois escudos com o relógio no meio, os nomes, a faixinha das cores e a competição e o
  // estádio embaixo. O placar sai enquanto ela está no ar; no zero ela some sozinha.

  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');

  // ---- Regras puras (testadas) ----
  // "MM:SS" até uma hora; "H:MM:SS" acima disso. Nunca negativo.
  function formatCountdown(ms) {
    const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const two = value => String(value).padStart(2, '0');
    return hours ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`;
  }

  // Hora do início (ms): a digitada no painel ("16:00", hoje; se já passou há mais de 12 h, amanhã) ou a do SofaScore.
  function kickoffAt(match, now = Date.now()) {
    const typed = /^(\d{1,2}):(\d{2})$/.exec(String((match && match.kickoff) || '').trim());
    if (typed && Number(typed[1]) < 24 && Number(typed[2]) < 60) {
      const date = new Date(now);
      date.setHours(Number(typed[1]), Number(typed[2]), 0, 0);
      if (date.getTime() < now - 12 * 3600 * 1000) date.setDate(date.getDate() + 1);
      return date.getTime();
    }
    const sofa = Number(match && match.startAt) || 0;
    return sofa > 0 ? sofa * 1000 : 0;
  }

  function countdownView(game) {
    const P = window.Placar;
    const teams = (game && game.teams) || {};
    const match = (game && game.match) || {};
    const side = key => {
      const team = teams[key] || {};
      return { abbr: upper(team.abbr) || (key === 'home' ? 'CAS' : 'VIS'), name: upper(team.name) || upper(team.abbr), crest: team.crest || '',
        primary: team.primary || '#363636', colors: P && P.geoStripColors ? P.geoStripColors(team) : [team.primary || '#363636'] };
    };
    const foot = [upper(match.competition), upper(match.round), upper(match.stadium)].filter(Boolean).join(' · ');
    return { home: side('home'), away: side('away'), foot };
  }

  window.PlacarGeoCountdownRules = { formatCountdown, kickoffAt, countdownView };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const make = (className, parent, tag = 'div', text = '') => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; if (parent) parent.appendChild(node); return node; };
  const imageUrl = src => (/^https?:\/\//i.test(src) ? `/api/image-proxy?url=${encodeURIComponent(src)}` : src);
  const play = (node, frames, duration, delay) => node.animate(frames, { duration, delay, easing: 'cubic-bezier(.42,0,0,1)', fill: 'backwards' });

  function crest(box, team, key) {
    const holder = make(`gcd-crest gcd-crest-${key}`, box);
    const initials = () => { holder.classList.add('is-text'); holder.style.background = team.primary; holder.textContent = team.abbr; };
    if (!team.crest) { initials(); return holder; }
    const img = make('', holder, 'img');
    img.alt = '';
    img.src = imageUrl(team.crest);
    img.onerror = () => { img.remove(); initials(); };
    return holder;
  }

  function fit(node, max) {
    if (node.scrollWidth > max) node.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(node).fontSize) * max / node.scrollWidth)}px`;
  }

  function build(view) {
    const root = document.getElementById('overlayRoot') || document.body;
    const box = make('geo-countdown', root);
    const head = make('gcd-head', box, 'div', 'COMEÇA EM');
    const block = make('gcd-block', box);
    crest(block, view.home, 'home');
    crest(block, view.away, 'away');
    const clock = make('gcd-clock', block);
    const homeName = make('gcd-name gcd-name-home', block, 'div', view.home.name);
    const awayName = make('gcd-name gcd-name-away', block, 'div', view.away.name);
    const strip = make('gcd-strip', box);
    make('', strip, 'i');
    const bar = make('', strip, 'b');
    const P = window.Placar;
    bar.style.background = P && P.geoStripPaint ? `linear-gradient(90deg, ${P.geoStripPaint(view.home.colors, 0, 50)}, ${P.geoStripPaint(view.away.colors, 50, 100, true)})` : '#363636';
    const foot = view.foot ? make('gcd-foot', box, 'div', view.foot) : null;
    fit(homeName, 300);
    fit(awayName, 300);
    if (foot) fit(foot, 1060);
    play(block, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 550, 0);
    play(head, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 400);
    play(strip, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 450, 300);
    if (foot) play(foot, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 350, 550);
    return { box, clock };
  }

  // Pedido do painel (visual.countdownShow): { id, action, endsAt }. Fica até o zero ou até retirar; troca de jogo tira.
  let shown = null;
  let ticker = null;
  let lastId = 0;
  let seeded = false;
  let gameId = null;
  let changed = null;

  function stop(animated = true) {
    clearInterval(ticker);
    ticker = null;
    if (!shown) return;
    const leaving = shown.box;
    shown = null;
    if (animated) {
      leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      setTimeout(() => leaving.remove(), 320);
    } else leaving.remove();
    if (changed) changed();
  }

  function start(request, game, instant) {
    stop(false);
    const endsAt = Number(request.endsAt) || 0;
    if (endsAt <= Date.now()) return;
    shown = build(countdownView(game));
    shown.endsAt = endsAt;
    gameId = game.id;
    if (instant) shown.box.getAnimations({ subtree: true }).forEach(animation => animation.finish());
    const tick = () => {
      if (!shown) return;
      const left = shown.endsAt - Date.now();
      if (left <= 0) return stop(true);
      shown.clock.textContent = formatCountdown(left);
      shown.box.classList.toggle('is-long', left >= 3600 * 1000);
    };
    tick();
    ticker = setInterval(tick, 250);
  }

  function update(request = {}, game = null, active = false, onChange = null) {
    changed = onChange;
    if (shown && (!active || !game || game.id !== gameId)) stop(false);
    if (!active || !game) { lastId = request.id || lastId; seeded = true; return; }
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.id) start(request, game, true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') return stop(true);
    start(request, game, false);
  }

  window.PlacarGeoCountdown = { update, stop, busy: () => Boolean(shown) };
})();
