// Som da troca do Modelo SporTV (jogos da rodada e escalação), tirado da transmissão. Só toca na cena com "Tocar trilhas
// nesta cena" ligado, no volume das trilhas (o mesmo cuidado das trilhas de gol: um OBS com várias cenas não toca dobrado).
(function () {
  let audio = null;
  let on = false;
  let volume = 0.8;
  let count = 0;
  window.PlacarSportvSound = {
    set(active, level) { on = Boolean(active); const value = Number(level); if (Number.isFinite(value)) volume = Math.min(1, Math.max(0, value)); },
    play(gain = 1) {
      if (!on) return false;
      if (!audio) { audio = new Audio('assets/sportv-troca.wav'); audio.preload = 'auto'; }
      audio.volume = volume * gain;
      audio.currentTime = 0;
      count += 1;
      audio.play().catch(() => {});
      return true;
    },
    debug: () => ({ on, volume, count })
  };
})();
