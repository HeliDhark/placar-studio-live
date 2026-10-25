(function () {
  'use strict';

  // Apresentação dos times do Modelo 3 no overlay: o placar sai (animação de saída), a apresentação toca no mesmo
  // canvas e, no fim, o placar volta e os gols guardados durante ela tocam (como na escalação).
  function create(options = {}) {
    const model3 = () => window.PlacarModel3;
    const intro = () => window.PlacarModel3Intro;
    let running = false;
    let seeded = false;
    let lastId = 0;
    let gameId = null;
    let pending = [];

    function finished() {
      running = false;
      model3().suspend(false);
      if (options.onDone) options.onDone();
      const goals = pending;
      pending = [];
      goals.forEach(goal => model3().playGoal(goal.side, goal.before, goal.after));
    }

    function start(request, game, instant) {
      running = true;
      gameId = game.id;
      const snapshot = window.Placar.model3IntroSnapshot(game);
      const go = () => {
        if (!running) return;
        model3().suspend(true);
        intro().start(snapshot, { seconds: request.seconds, fixed: Boolean(request.fixed), instant }, finished);
      };
      if (instant) go();
      else model3().hide(go);
    }

    // Chamado a cada atualização do estado, com o pedido (visual.introShow), o jogo da cena e o modelo do placar.
    // blocked: a escalação começou — a apresentação sai sem animação.
    function update(request = {}, game = null, template = '', state = {}) {
      if (running && (template !== 'tv' || !game || game.id !== gameId || state.blocked)) intro().stop(false);
      // Cena em outro modelo: o pedido é consumido mesmo assim (não toca depois, quando a cena voltar ao Modelo 3).
      if (template !== 'tv') {
        seeded = true;
        lastId = request.id || lastId;
        return;
      }
      // Primeira leitura (overlay acabou de abrir): só anota o pedido; com "Fixa" ainda no ar, volta parada.
      if (!seeded) {
        seeded = true;
        lastId = request.id || 0;
        if (request.action === 'show' && request.fixed && request.id && game && !state.blocked) start(request, game, true);
        return;
      }
      if (!request.id || request.id === lastId) return;
      lastId = request.id;
      if (request.action !== 'show') {
        if (running) intro().stop(true);
        return;
      }
      if (!game || state.blocked) return;
      if (running) intro().stop(false);
      start(request, game, false);
    }

    // Gol detectado: durante a apresentação fica guardado (devolve true); senão o placar toca na hora.
    function goal(side, before, after) {
      if (!running) return false;
      pending.push({ side, before, after });
      return true;
    }

    return { update, goal, busy: () => running };
  }

  window.PlacarModel3IntroLink = { create };
})();
