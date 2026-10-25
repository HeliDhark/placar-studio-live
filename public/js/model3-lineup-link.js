(function () {
  'use strict';

  // Escalação do Modelo 3 no overlay: o placar sai (animação de saída), a escalação toca no mesmo canvas e, no fim,
  // o placar volta e os gols guardados durante a escalação tocam.
  const sidesFor = mode => mode === 'both' ? ['home', 'away'] : [mode === 'away' ? 'away' : 'home'];
  const presentationFor = value => value === 'board' || value === 'bench' ? 'board' : 'sequence';
  const hasContent = (game, sides) => sides.some(side => {
    const team = (game && game.lineups && game.lineups[side]) || {};
    return (team.starters || []).some(player => player && String(player.name || '').trim());
  });

  function create(options = {}) {
    const model3 = () => window.PlacarModel3;
    const lineup = () => window.PlacarModel3Lineup;
    let running = false;
    let playId = null;
    let seeded = false;
    let advanceId = null;
    let auto = null;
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

    function start(module, game) {
      const sides = sidesFor(module.mode);
      if (!hasContent(game, sides)) return;
      running = true;
      gameId = game.id;
      advanceId = module.advanceId || 0;
      auto = module.auto !== false;
      const snapshots = sides.map(side => window.Placar.model3LineupSnapshot(game, side, module));
      model3().hide(() => {
        if (!running) return;
        model3().suspend(true);
        lineup().start(snapshots, presentationFor(module.presentation), auto, finished);
      });
    }

    // Chamado a cada atualização do estado, com o módulo de escalação da cena, o jogo dela e o modelo do placar.
    function update(module = {}, game = null, template = '') {
      if (running && (template !== 'tv' || !game || game.id !== gameId)) lineup().stop(true);
      // Cena em outro modelo: o pedido é consumido mesmo assim (não toca depois, quando a cena voltar ao Modelo 3).
      if (template !== 'tv') {
        seeded = true;
        playId = module.playId;
        advanceId = module.advanceId || 0;
        return;
      }
      // Primeira leitura (overlay acabou de abrir): só anota o pedido que já estava no estado, sem tocar.
      if (!seeded) {
        seeded = true;
        playId = module.playId;
        return;
      }
      const enabled = module.enabled === true && game;
      if (!enabled) {
        if (running) lineup().stop(false);
        return;
      }
      if (module.playId !== playId) {
        playId = module.playId;
        if (running) lineup().stop(true);
        return start(module, game);
      }
      if (!running) return;
      if ((module.advanceId || 0) !== advanceId) {
        advanceId = module.advanceId || 0;
        lineup().advance();
      }
      if ((module.auto !== false) !== auto) {
        auto = module.auto !== false;
        lineup().setAuto(auto);
      }
    }

    // Gol detectado: durante a escalação fica guardado (devolve true); senão o placar toca na hora.
    function goal(side, before, after) {
      if (!running) return false;
      pending.push({ side, before, after });
      return true;
    }

    return { update, goal, busy: () => running };
  }

  window.PlacarModel3LineupLink = { create };
})();
