(function () {
  'use strict';

  // Telas cheias do Modelo Linha (tabela completa, apresentação, escalação): enquanto uma ocupa a tela a barra fica fora
  // e as faixas param; gols desse tempo ficam guardados (com as faixas deles, como a do autor) e tocam quando a barra
  // volta. Troca de cena ou de jogo: todas param e nada guardado sobrevive.
  const screens = [];
  let held = [];

  function register(name, screen) {
    const index = screens.findIndex(item => item.name === name);
    if (index >= 0) screens.splice(index, 1);
    screens.push({ name, screen });
  }

  const ownerEntry = () => screens.find(item => item.screen.busy());
  const busy = () => Boolean(ownerEntry());
  const owner = () => (ownerEntry() || {}).name || null;

  function hold(side, strips = [], gameId) {
    if (!busy()) return false;
    held.push({ side, strips, gameId });
    return true;
  }

  // Gol anulado: sai o último guardado daquele lado.
  function dropHeld(side) {
    for (let index = held.length - 1; index >= 0; index -= 1) if (held[index].side === side) { held.splice(index, 1); return; }
  }

  // Entrega os guardados do jogo da cena; os de outro jogo (cena trocou de jogo) são descartados.
  function takeHeld(gameId) {
    const list = gameId === undefined ? held : held.filter(item => item.gameId === gameId);
    held = [];
    return list;
  }

  function reset() {
    screens.forEach(item => item.screen.stop(false));
    held = [];
  }

  window.PlacarLinhaStage = { register, busy, owner, hold, dropHeld, takeHeld, reset };
})();
