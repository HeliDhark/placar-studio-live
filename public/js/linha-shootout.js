(function () {
  'use strict';

  // Disputa de pênaltis do Modelo Linha: nos períodos de pênaltis a barra sai e duas linhas entram no lugar dela —
  // [sigla][placar dos pênaltis][bolinhas] por time, com "PÊNALTIS" na ponta; traço amarelo no placar do vencedor.

  // ---- Regras puras (testadas) ----
  const PERIODS = ['PENALTY_WAIT', 'PENALTIES'];
  const kicked = value => value === true || value === false;

  // Vencedor da rodada ativa: na série de 5, quando um lado não pode mais ser alcançado; nas alternadas, a dupla
  // completa com resultados diferentes.
  function roundWinner(round, sudden) {
    const home = round.home || [];
    const away = round.away || [];
    if (sudden) {
      for (let index = 0; index < Math.max(home.length, away.length); index += 1) {
        if (kicked(home[index]) && kicked(away[index]) && home[index] !== away[index]) return home[index] ? 'home' : 'away';
      }
      return null;
    }
    const hits = list => list.filter(value => value === true).length;
    const left = list => 5 - list.filter(kicked).length;
    if (hits(home) > hits(away) + left(away)) return 'home';
    if (hits(away) > hits(home) + left(home)) return 'away';
    return null;
  }

  function shootoutSnapshot(game) {
    const match = (game && game.match) || {};
    if (!PERIODS.includes(match.period)) return null;
    const P = window.Placar;
    const L = window.PlacarLinhaRules;
    const marks = P.model3Snapshot(game).penalties;
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [{ id: 'round_1', home: [], away: [] }];
    const active = rounds.find(round => round.id === penalties.activeRoundId) || rounds[0];
    const winner = roundWinner(active, rounds.indexOf(active) > 0);
    const count = side => (active[side] || []).filter(kicked).length;
    const nextSide = count('home') <= count('away') ? 'home' : 'away';
    const next = !winner && count(nextSide) < marks.slots ? { side: nextSide, index: count(nextSide) } : null;
    const linha = L.linhaSnapshot(game);
    const side = key => {
      const raw = ((game && game.teams) || {})[key] || {};
      const bg = L.liftBlack(linha[key].primary);
      return {
        abbr: linha[key].abbr,
        bg,
        color: L.teamTextColor(bg, /^#[0-9a-f]{6}$/i.test(raw.textColor || '') ? raw.textColor.toLowerCase() : '#ffffff', linha[key].secondary),
        total: key === 'home' ? marks.homeTotal : marks.awayTotal,
        marks: marks[key].slice(0, marks.slots)
      };
    };
    return { home: side('home'), away: side('away'), slots: marks.slots, next, winner };
  }

  window.PlacarLinhaShootoutRules = { shootoutSnapshot };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  let visible = false;
  let last = null;
  let box = null;
  let hideTimer = null;
  // Até quando a disputa ainda está saindo (a barra só volta depois).
  let leavingUntil = 0;
  const make = (className, parent, tag = 'div') => { const node = document.createElement(tag); node.className = className; if (parent) parent.appendChild(node); return node; };

  // Monta (ou atualiza) as duas linhas; as bolinhas e os números trocam sem animar.
  function fill(snap) {
    ['home', 'away'].forEach((key, index) => {
      const row = box.children[index];
      const [team, score, kicks] = row.children;
      team.style.background = snap[key].bg;
      team.style.color = snap[key].color;
      team.firstChild.textContent = snap[key].abbr;
      score.firstChild.textContent = String(snap[key].total);
      score.classList.toggle('is-won', snap.winner === key);
      kicks.firstChild.textContent = '';
      snap[key].marks.forEach((mark, slot) => {
        const isNext = snap.next && snap.next.side === key && snap.next.index === slot;
        const ball = make(`lso-k ${mark === 'hit' ? 'is-hit' : mark === 'miss' ? 'is-miss' : isNext ? 'is-next' : 'is-wait'}`, kicks.firstChild, 'span');
        if (mark === 'miss') ball.textContent = '✕';
      });
    });
  }

  function build(layer) {
    layer.textContent = '';
    box = make('lso-box', layer);
    ['home', 'away'].forEach((key, index) => {
      const row = make('lso-line', box);
      make('lso-abbr', make('lso-pill lso-team', row), 'span');
      make('lso-num', make('lso-pill lso-score', row), 'span');
      make('lso-kicks', make('lso-pill lso-balls', row), 'span');
      if (index === 0) make('lso-label', make('lso-pill lso-tag', row), 'span').textContent = 'PÊNALTIS';
    });
  }

  // `wait`: espera antes de entrar (a barra saindo do mesmo lugar).
  function render(snap, shown, wait = 0) {
    const layer = window.PlacarLinha && window.PlacarLinha.layer && window.PlacarLinha.layer('shootout');
    const strips = window.PlacarLinhaStrips;
    if (!layer || !strips) return;
    last = snap;
    if (snap && shown) {
      if (!visible) {
        clearTimeout(hideTimer);
        build(layer);
        fill(snap);
        visible = true;
        strips.enterPills([...box.children], 17, wait);
      } else fill(snap);
    } else if (visible) {
      visible = false;
      const leaving = box;
      const time = strips.leavePills(leaving);
      leavingUntil = performance.now() + time;
      hideTimer = setTimeout(() => { if (!visible && leaving.parentNode) leaving.remove(); }, time);
    }
  }

  const busy = () => performance.now() < leavingUntil;

  window.PlacarLinhaShootout = { render, busy, debug: () => ({ shown: visible, winner: last ? last.winner : null }) };
})();
