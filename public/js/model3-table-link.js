(function () {
  'use strict';

  // Tabelas do Modelo 3 no overlay: a mini entra com o placar no ar; a completa tira o placar (saída do pacote),
  // toca e devolve o placar no fim, repassando os gols guardados (como a apresentação dos times).
  function create(options = {}) {
    const model3 = () => window.PlacarModel3;
    const table = () => window.PlacarModel3Table;
    let running = null;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    let pending = [];

    function finished() {
      const wasFull = running === 'full';
      running = null;
      if (wasFull) model3().suspend(false);
      if (options.onDone) options.onDone();
      const goals = pending;
      pending = [];
      goals.forEach(goal => model3().playGoal(goal.side, goal.before, goal.after));
    }

    function start(request, game, state, instant) {
      const snapshot = window.PlacarStandings && window.PlacarStandings.tableSnapshot(state.catalog, request, game, state.liveRounds || {});
      if (!snapshot) return;
      running = snapshot.kind;
      gameId = game.id;
      const go = () => {
        if (!running) return;
        if (running === 'full') model3().suspend(true);
        table().start(snapshot, { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, finished);
      };
      if (snapshot.kind === 'full' && !instant) model3().hide(go);
      else go();
    }

    // Chamado a cada atualização: pedido (visual.tableShow), jogo da cena, modelo do placar e o Banco.
    function update(request = {}, game = null, template = '', state = {}) {
      if (running && (template !== 'tv' || !game || game.id !== gameId || state.blocked)) table().stop(false);
      // Cena em outro modelo: o pedido é consumido mesmo assim (não toca depois, quando a cena voltar ao Modelo 3).
      if (template !== 'tv') {
        seeded = true;
        lastId = request.id || lastId;
        return;
      }
      // Primeira leitura (overlay acabou de abrir): só anota; tabela fixa ainda no ar volta parada.
      if (!seeded) {
        seeded = true;
        lastId = request.id || 0;
        if (request.action === 'show' && request.fixed && request.id && game && !state.blocked) start(request, game, state, true);
        return;
      }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') {
        if (running) table().stop(true);
        return;
      }
      if (!game || state.blocked) return;
      if (running) table().stop(false);
      start(request, game, state, false);
    }

    // Aviso automático (time do jogo mudou de posição): mostra sem mexer no pedido do painel; não interrompe nada.
    function show(request, game, state = {}) {
      if (running || !game || state.blocked) return;
      start(request, game, state, false);
    }

    // Gol: só a completa (placar fora) guarda; com a mini o placar toca na hora.
    function goal(side, before, after) {
      if (running !== 'full') return false;
      pending.push({ side, before, after });
      return true;
    }

    return { update, show, goal, busy: () => running === 'full' };
  }

  window.PlacarModel3TableLink = { create };
})();
