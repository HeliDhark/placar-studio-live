(function () {
  'use strict';

  // Estatísticas do Modelo Geométrico em formato de escadinha:
  // - Os quadros dos números (casa e visitante, 84,57 × 56 px) descem direto de trás dos blocos dos times (y = 87,61 px);
  // - O quadro central do título + barra bicolor proporcional (167,6 × 46 px) desce de trás do relógio branco (y = 132,59 px).
  const hex = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : fallback);

  function parseStatNumber(text) {
    const cleaned = String(text === undefined || text === null ? '' : text).replace(',', '.').replace(/[^\d.]/g, '');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }

  function geoStatView(game, statShow, catalog = null, rowIndex = 0) {
    if (!statShow || !statShow.active || !window.Placar || !window.Placar.model3StatSnapshot) return null;
    const snap = window.Placar.model3StatSnapshot(game, statShow, catalog, rowIndex);
    if (!snap) return null;
    const teams = (game && game.teams) || {};
    const lift = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack;
    const color = (side, fallback) => {
      const raw = hex(teams[side] && teams[side].primary, fallback);
      return lift ? lift(raw) : raw;
    };
    const homeNum = parseStatNumber(snap.home);
    const awayNum = parseStatNumber(snap.away);
    const total = homeNum + awayNum;
    const homeShare = total > 0 ? Math.max(0, Math.min(100, Math.round((homeNum / total) * 100))) : 50;
    return {
      key: snap.key,
      label: snap.label,
      home: String(snap.home),
      away: String(snap.away),
      percent: Boolean(snap.percent),
      homeColor: color('home', '#e33b2f'),
      awayColor: color('away', '#1769d2'),
      homeShare,
      rows: snap.rows || 1
    };
  }

  window.PlacarGeoStatsRules = { geoStatView };
  if (typeof document === 'undefined') return;

  const EASE = 'cubic-bezier(.42,0,0,1)';
  const SIDE_W = 84.57;
  const CENTER_W = 167.6;
  const VAL_FONT = 35;
  const LABEL_FONT = 20;
  const IN_MS = 460;
  const OUT_MS = 380;

  let box = null;
  let el = {};
  let lastId = null;
  let activeReq = null;
  let visible = false;
  let parked = false;
  let holdTimer = 0;
  let leaveTimer = 0;

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function once(node, frames, duration, delay, end) {
    clearTimeout(node._onceTimer);
    const applyEnd = () => { Object.assign(node.style, end); };
    node.getAnimations().forEach(animation => animation.cancel());
    const animation = node.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(node._onceTimer);
      applyEnd();
      try { animation.cancel(); } catch {}
    };
    animation.finished.then(done).catch(() => { finished = true; clearTimeout(node._onceTimer); });
    node._onceTimer = setTimeout(done, delay + duration + 50);
    applyEnd();
    return animation;
  }

  function fitSpan(node, text, maxFont, maxWidth) {
    node.textContent = text;
    node.style.fontSize = `${maxFont}px`;
    const width = node.offsetWidth || 1;
    const size = Math.min(maxFont, maxFont * maxWidth / width);
    node.style.fontSize = `${size}px`;
  }

  function build(placar) {
    if (box && box.parentNode !== placar) { box.remove(); box = null; }
    if (box) return;
    box = make('gst-box', placar);
    el = {};
    ['home', 'away'].forEach(side => {
      const clip = make(`gst-side-clip ${side}`, box);
      const panel = make(`gst-side ${side}`, clip);
      const valWrap = make('gst-val-wrap', panel);
      const val = make('gst-val', valWrap, 'span');
      make('gst-wline', panel);
      const strip = make('gst-strip', panel);
      el[`${side}Panel`] = panel;
      el[`${side}Val`] = val;
      el[`${side}Strip`] = strip;
    });
    const centerClip = make('gst-center-clip', box);
    const center = make('gst-center', centerClip);
    const labelWrap = make('gst-label-wrap', center);
    const label = make('gst-label', labelWrap, 'span');
    make('gst-wline', center);
    const propBar = make('gst-prop-bar', center);
    el.center = center;
    el.label = label;
    el.propBar = propBar;
  }

  function paint(view) {
    if (!box || !view) return;
    fitSpan(el.homeVal, view.home, VAL_FONT, SIDE_W - 10);
    fitSpan(el.awayVal, view.away, VAL_FONT, SIDE_W - 10);
    fitSpan(el.label, view.label, LABEL_FONT, CENTER_W - 12);
    el.homeStrip.style.background = `linear-gradient(90deg, ${view.homeColor} 50%, #000000 50%)`;
    el.awayStrip.style.background = `linear-gradient(90deg, #000000 50%, ${view.awayColor} 50%)`;
    el.propBar.style.background = `linear-gradient(90deg, ${view.homeColor} ${view.homeShare}%, ${view.awayColor} ${view.homeShare}%)`;
  }

  function scheduleHold() {
    clearTimeout(holdTimer);
    if (!activeReq || activeReq.fixed) return;
    const ms = Math.max(1, Number(activeReq.seconds) || 7) * 1000;
    holdTimer = setTimeout(() => {
      activeReq = null;
      parked = false;
      slideOut();
    }, IN_MS + ms);
  }

  function slideIn(view) {
    const placar = document.querySelector('#geoRoot .geo-placar');
    if (!placar) return;
    clearTimeout(leaveTimer);
    build(placar);
    paint(view);
    visible = true;
    parked = false;
    once(el.homePanel, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], 360, 0, { transform: 'translateY(0)' });
    once(el.awayPanel, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], 360, 0, { transform: 'translateY(0)' });
    once(el.center, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], 380, 80, { transform: 'translateY(0)' });
    scheduleHold();
  }

  function slideOut() {
    clearTimeout(holdTimer);
    clearTimeout(leaveTimer);
    if (!visible || !box) { visible = false; return; }
    visible = false;
    const leaving = box;
    once(el.center, [{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], 280, 0, { transform: 'translateY(-100%)' });
    once(el.homePanel, [{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], 280, 80, { transform: 'translateY(-100%)' });
    once(el.awayPanel, [{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], 280, 80, { transform: 'translateY(-100%)' });
    leaveTimer = setTimeout(() => {
      if (!visible && leaving === box) {
        leaving.remove();
        box = null;
      }
    }, OUT_MS + 30);
  }

  // statShow: visual.statShow; game/catalog/rowIndex: dados do jogo; canShow: placar compacto livre no ar.
  function update(statShow = {}, game = null, catalog = null, rowIndex = 0, canShow = false) {
    const id = Number(statShow.id) || 0;
    const view = geoStatView(game, statShow, catalog, rowIndex);

    if (lastId === null) {
      lastId = id;
      // Ao abrir o OBS só volta a estatística fixa; a de tempo já acabou (o pedido fica "ativo" no estado).
      if (statShow.active && statShow.fixed && view) {
        activeReq = { id, key: statShow.key, seconds: Number(statShow.seconds) || 7, fixed: Boolean(statShow.fixed) };
        if (canShow) slideIn(view);
        else if (activeReq.fixed) parked = true;
        else activeReq = null;
      }
      return;
    }

    if (id && id !== lastId) {
      lastId = id;
      if (!statShow.active || !view) {
        activeReq = null;
        parked = false;
        slideOut();
        return;
      }
      activeReq = { id, key: statShow.key, seconds: Number(statShow.seconds) || 7, fixed: Boolean(statShow.fixed) };
      if (!canShow) {
        if (visible) slideOut();
        if (activeReq.fixed) parked = true;
        else activeReq = null;
        return;
      }
      if (visible && box) {
        paint(view);
        scheduleHold();
      } else {
        slideIn(view);
      }
      return;
    }

    // Mesma estatística: acompanha números ao vivo, linhas do Confronto do jogo e disponibilidadade do placar compacto.
    if (!activeReq) return;
    if (!statShow.active || !view) {
      activeReq = null;
      parked = false;
      slideOut();
      return;
    }
    if (!canShow) {
      if (visible) slideOut();
      if (activeReq.fixed) parked = true;
      else activeReq = null;
      return;
    }
    if (parked && !visible) {
      slideIn(view);
    } else if (visible && box) {
      paint(view);
    }
  }

  function clear() {
    clearTimeout(holdTimer);
    clearTimeout(leaveTimer);
    visible = false;
    parked = false;
    activeReq = null;
    if (box) box.remove();
    box = null;
  }

  window.PlacarGeoStats = {
    update,
    clear,
    debug: () => ({ shown: visible, parked, key: activeReq ? activeReq.key : null })
  };
})();
