(function () {
  'use strict';

  // Copas do Modelo 3 no overlay: a chave e a lista tiram o placar (saída do pacote), tocam e devolvem o placar no fim,
  // repassando os gols guardados (como a tabela completa).
  function create(options = {}) {
    const model3 = () => window.PlacarModel3;
    // Chave completa (desde as oitavas) é a tela nova em DOM; a chave do pacote e a lista ficam no canvas.
    const engineFor = snapshot => (snapshot.kind === 'full' ? window.PlacarTvBracket : window.PlacarModel3Cup);
    let engine = null;
    let running = false;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    let pending = [];

    // O jogo da transmissão (se for um confronto da copa) entra com o placar ao vivo.
    function snapshotFor(request, catalog, game) {
      const K = window.PlacarKnockout;
      const stored = ((catalog && catalog.competitions) || []).find(item => item.id === request.competitionId);
      if (!K || !stored) return null;
      const competition = K.liveKnockout(stored, game, catalog);
      if (request.kind === 'full' || (request.kind === 'bracket' && ['r64', 'r32', 'r16'].includes(request.from))) return K.fullBracketSnapshot(competition, catalog) || K.bracketSnapshot(competition, catalog);
      return request.kind === 'phase' ? K.phaseSnapshot(competition, catalog, request.phase, request.tieIds || []) : K.bracketSnapshot(competition, catalog);
    }

    function finished() {
      running = false;
      model3().suspend(false);
      if (options.onDone) options.onDone();
      const goals = pending;
      pending = [];
      goals.forEach(goal => model3().playGoal(goal.side, goal.before, goal.after));
    }

    function start(request, game, state, instant) {
      const snapshot = snapshotFor(request, state.catalog, game);
      if (!snapshot || !engineFor(snapshot)) return;
      running = true;
      engine = engineFor(snapshot);
      gameId = game.id;
      const go = () => {
        if (!running) return;
        model3().suspend(true);
        engine.start(snapshot, { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, finished);
      };
      if (instant) go();
      else model3().hide(go);
    }

    // Chamado a cada atualização: pedido (visual.cupShow), jogo da cena, modelo do placar e o Banco.
    function update(request = {}, game = null, template = '', state = {}) {
      if (running && (template !== 'tv' || !game || game.id !== gameId || state.blocked)) engine.stop(false);
      if (template !== 'tv') return;
      // Primeira leitura (overlay acabou de abrir): só anota; copa fixa ainda no ar volta parada.
      if (!seeded) {
        seeded = true;
        lastId = request.id || 0;
        if (request.action === 'show' && request.fixed && request.id && game && !state.blocked) start(request, game, state, true);
        return;
      }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') {
        if (running) engine.stop(true);
        return;
      }
      if (!game || state.blocked) return;
      if (running) engine.stop(false);
      start(request, game, state, false);
    }

    // Gol com a copa no ar (placar fora): guarda e toca quando o placar voltar.
    function goal(side, before, after) {
      if (!running) return false;
      pending.push({ side, before, after });
      return true;
    }

    return { update, goal, busy: () => running };
  }

  window.PlacarModel3CupLink = { create };
})();
