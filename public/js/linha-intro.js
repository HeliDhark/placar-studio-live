(function () {
  'use strict';

  // Apresentação dos times do Modelo Linha (tela cheia, conceito "apresentação" aprovado): cabeçalho com a competição e a
  // rodada; por time, faixa na cor dele atrás do escudo grande, nome na pílula preta e a cidade por baixo; "X" no quadro
  // preto; rodapé com data, hora, estádio e cidade — cada pílula só se houver texto.

  // ---- Regras puras (testadas) ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const text = value => String(value || '').trim();
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');

  function linhaIntroSnapshot(game) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const side = key => {
      const value = teams[key] || {};
      const abbr = text(value.abbr) || (key === 'home' ? 'CAS' : 'FOR');
      return { abbr: upper(abbr), name: upper(value.name) || upper(abbr), crest: value.crest || '', band: window.PlacarLinhaRules.liftBlack(hex(value.primary) || (key === 'home' ? '#e33b2f' : '#1769d2')), city: upper(value.city) };
    };
    return {
      competition: upper(match.competition), logo: match.competitionLogo || '', round: upper(match.round),
      date: upper(match.date), time: text(match.time), stadium: upper(match.stadium), city: upper(match.city),
      home: side('home'), away: side('away')
    };
  }

  window.PlacarLinhaIntroRules = { linhaIntroSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const CALENDAR = '<svg width="46" height="46" viewBox="0 0 66 66" fill="none" stroke="#fff" stroke-width="6"><rect x="6" y="12" width="54" height="48" rx="9"/><path d="M6 27H60M20 4v14M46 4v14"/></svg>';
  const STADIUM = '<svg width="58" height="42" viewBox="0 0 84 60" fill="none" stroke="#fff" stroke-width="6"><ellipse cx="42" cy="22" rx="36" ry="12"/><path d="M6 22v18c0 7 16 13 36 13s36-6 36-13V22"/></svg>';
  let box = null;
  let done = null;
  let timer = null;
  let leavingUntil = 0;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };
  const strips = () => window.PlacarLinhaStrips;

  function image(src, className, parent, onFail) {
    const img = make(className, parent, 'img');
    img.src = src;
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (/^https?:\/\//i.test(src) && !img.dataset.proxy) { img.dataset.proxy = '1'; img.src = `/api/image-proxy?url=${encodeURIComponent(src)}`; return; }
      img.remove();
      if (onFail) onFail();
    };
    return img;
  }

  function pill(row, className, content) {
    const node = make(`li-pill ${className}`, row);
    if (typeof content === 'string') node.textContent = content;
    else content(node);
    return node;
  }

  function team(snapSide, key) {
    const nodes = [];
    const band = make(`li-band li-band-${key}`, box);
    band.style.background = snapSide.band;
    const crest = make(`li-crest li-crest-${key}${snapSide.crest ? ' has-img' : ''}`, box);
    const initials = () => { crest.classList.remove('has-img'); make('li-crest-abbr', crest, 'span').textContent = snapSide.abbr || ''; };
    if (snapSide.crest) image(snapSide.crest, 'li-crest-img', crest, initials);
    else initials();
    nodes.push(band, crest);
    if (snapSide.city) { const city = make(`li-city li-city-${key}`, box); city.textContent = snapSide.city; nodes.push(city); }
    const name = make(`li-name li-name-${key}${snapSide.name.length > 13 ? ' is-long' : ''}`, box);
    name.textContent = snapSide.name;
    nodes.push(name);
    requestAnimationFrame(() => {
      for (let size = snapSide.name.length > 13 ? 58 : 78; size > 30 && name.scrollWidth > name.clientWidth; size -= 4) name.style.fontSize = `${size - 4}px`;
      // Nem com a letra pequena coube: corta com reticências (o flex centralizado cortaria as duas pontas).
      if (name.scrollWidth > name.clientWidth) Object.assign(name.style, { display: 'block', textAlign: 'center', lineHeight: '94px', textOverflow: 'ellipsis' });
    });
    return nodes;
  }

  function start(snap, options = {}, onDone) {
    const layer = window.PlacarLinha && window.PlacarLinha.layer && window.PlacarLinha.layer('screen');
    if (!layer || !snap || !strips()) { if (onDone) onDone(); return; }
    stop(false);
    done = onDone || null;
    box = make('li-box', layer);
    const head = make('li-chain li-head', box);
    if (snap.competition) pill(head, 'li-black', node => { if (snap.logo) image(snap.logo, 'li-logo', node); node.append(snap.competition); });
    if (snap.round) pill(head, 'li-grey', snap.round);
    const pieces = [...team(snap.home, 'home'), ...team(snap.away, 'away')];
    const x = make('li-x', box);
    make('', x, 'span').textContent = 'X';
    pieces.push(x);
    const info = make('li-chain li-info', box);
    if (snap.date) pill(info, 'li-black', node => { node.insertAdjacentHTML('beforeend', CALENDAR); make('li-t', node, 'span').textContent = snap.date; });
    if (snap.time) pill(info, 'li-grey', node => { make('li-n', node, 'span').textContent = snap.time; });
    if (snap.stadium) pill(info, 'li-black', node => { node.insertAdjacentHTML('beforeend', STADIUM); make('li-t', node, 'span').textContent = snap.stadium; });
    if (snap.city) pill(info, 'li-light', snap.city);
    if (!info.children.length) info.remove();
    const wait = Number(options.wait) || 0;
    let entry = 0;
    if (!options.instant) {
      entry = Math.max(strips().revealPills(pieces, wait, 90), strips().enterPills([head], 22, wait, 0), info.parentNode ? strips().enterPills([info], 28, wait + 600, 0) : 0);
    } else {
      [...box.querySelectorAll('.li-pill'), ...pieces].forEach(node => { node.dataset.from = '-40'; });
    }
    clearTimeout(timer);
    if (!options.fixed) timer = setTimeout(() => stop(true), entry + Math.max(1, Number(options.seconds) || 8) * 1000);
  }

  function stop(animated) {
    clearTimeout(timer);
    if (!box) return;
    const leaving = box;
    const finish = done;
    box = null;
    done = null;
    if (animated && strips()) {
      const time = strips().leavePills(leaving, 12);
      leavingUntil = performance.now() + time;
      setTimeout(() => leaving.remove(), time);
    } else leaving.remove();
    if (finish) finish();
  }
  const busy = () => Boolean(box) || performance.now() < leavingUntil;
  if (window.PlacarLinhaStage) window.PlacarLinhaStage.register('intro', { busy, stop });

  // ---- Pedido do painel (visual.introShow), como o link da apresentação do Modelo 3 ----
  let seeded = false;
  let lastId = 0;
  let gameId = null;

  function begin(request, game, instant) {
    const stage = window.PlacarLinhaStage;
    // Outra tela cheia no ar: o pedido não começa (como o "blocked" do Modelo 3).
    if (stage && stage.busy() && stage.owner() !== 'intro') return;
    gameId = game.id;
    const barUp = Boolean(window.PlacarLinha && window.PlacarLinha.debug().shown);
    start(linhaIntroSnapshot(game), { seconds: request.seconds, fixed: Boolean(request.fixed), instant, wait: barUp && !instant ? 900 : 0 }, null);
  }

  function update(request = {}, game = null, state = {}, active = false) {
    if (box && (!active || !game || game.id !== gameId)) stop(false);
    if (!active) {
      // Consumido mesmo assim: não toca depois, quando a cena voltar ao Linha.
      seeded = true;
      lastId = request.id || lastId;
      return;
    }
    if (!seeded) {
      seeded = true;
      lastId = request.id || 0;
      if (request.action === 'show' && request.fixed && request.id && game) begin(request, game, true);
      return;
    }
    if (!request.id || request.id === lastId) return;
    lastId = request.id;
    if (request.action !== 'show') { stop(true); return; }
    if (game) begin(request, game, false);
  }

  window.PlacarLinhaIntro = { start, stop, busy, update, debug: () => ({ shown: Boolean(box), pills: box ? box.querySelectorAll('.li-pill').length : 0 }) };
})();
