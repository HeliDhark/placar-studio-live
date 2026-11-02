(function () {
  'use strict';

  // Disputa de pênaltis do Modelo Geométrico: quadro preso embaixo do relógio do placar — por time, bloco preto com a
  // sigla e a cor do time, uma casa quadrada por cobrança e o total na caixa branca. As regras (marcas, quem bate,
  // vencedor) são as do Linha (PlacarLinhaShootoutRules).
  if (typeof document === 'undefined') return;

  const EASE = 'cubic-bezier(.42,0,0,1)';
  // Topo do quadro: topo do placar (39.32) + quadro (100.83) + relógio (31.76) + 4 px de folga.
  const TOP = 39.32 + 100.83 + 31.76 + 4;
  const ROW_MS = 450;
  const STEP_MS = 90;
  let box = null;
  let visible = false;
  let leaveTimer = null;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };

  function build(scene) {
    if (box && box.parentNode !== scene) { box.remove(); box = null; }
    if (box) return;
    box = make('gso-box', scene);
    box.style.top = `${TOP}px`;
    ['home', 'away'].forEach(side => {
      const row = make(`gso-row ${side}`, box);
      const who = make('gso-who', row);
      make('gso-abbr', who, 'span');
      make('gso-bar', who);
      make('gso-kicks', row);
      make('gso-total', row, 'span');
    });
  }

  function fill(snap) {
    ['home', 'away'].forEach((side, index) => {
      const [who, kicks, total] = box.children[index].children;
      who.firstChild.textContent = snap[side].abbr;
      who.lastChild.style.background = snap[side].bg;
      total.textContent = String(snap[side].total);
      total.classList.toggle('is-won', snap.winner === side);
      kicks.textContent = '';
      snap[side].marks.forEach((mark, slot) => {
        const isNext = snap.next && snap.next.side === side && snap.next.index === slot;
        const k = make(`gso-k ${mark === 'hit' ? 'is-hit' : mark === 'miss' ? 'is-miss' : isNext ? 'is-next' : 'is-wait'}`, kicks, 'span');
        if (isNext) k.style.setProperty('--team', snap[side].bg);
      });
    });
  }

  // Cada linha desce de dentro do relógio (corte de cima para baixo), uma depois da outra.
  function slide(enter) {
    [...box.children].forEach((row, index) => {
      const delay = (enter ? index : box.children.length - 1 - index) * STEP_MS;
      const hidden = { transform: 'translateY(-100%)', clipPath: 'inset(100% 0 0 0)' };
      const full = { transform: 'translateY(0)', clipPath: 'inset(0 0 0 0)' };
      row.getAnimations().forEach(animation => animation.cancel());
      row.animate(enter ? [hidden, full] : [full, hidden], { duration: ROW_MS, delay, easing: EASE, fill: 'both' });
    });
    return ROW_MS + STEP_MS * (box.children.length - 1);
  }

  // snap: PlacarLinhaShootoutRules.shootoutSnapshot(game) (null fora dos pênaltis); shown: placar do Geométrico no ar.
  function render(snap, shown) {
    const scene = document.querySelector('#geoRoot .geo-scene');
    if (snap && shown && scene) {
      clearTimeout(leaveTimer);
      const fresh = !box || box.parentNode !== scene;
      build(scene);
      fill(snap);
      if (!visible || fresh) slide(true);
      visible = true;
    } else if (visible && box) {
      visible = false;
      const leaving = box;
      const time = slide(false);
      leaveTimer = setTimeout(() => { if (!visible && leaving === box) { leaving.remove(); box = null; } }, time + 30);
    }
  }

  function clear() {
    clearTimeout(leaveTimer);
    visible = false;
    if (box) box.remove();
    box = null;
  }

  window.PlacarGeoShootout = { render, clear, debug: () => ({ shown: visible }) };
})();
