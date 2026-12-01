// Som da troca do Modelo SporTV (jogos da rodada e escalação), tirado da transmissão. Só toca na cena com "Tocar trilhas
// nesta cena" ligado, no volume das trilhas (o mesmo cuidado das trilhas de gol: um OBS com várias cenas não toca dobrado).
(function () {
  let audio = null;
  const tracks = {};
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
    // Trilha da vinheta (tirada da transmissão; a Institucional tem a dela): toca inteira, no mesmo cuidado.
    vinheta(stop = false, kind = '') {
      Object.values(tracks).forEach(item => { item.pause(); item.currentTime = 0; });
      if (stop || !on) return Promise.resolve(false);
      this.prepare();
      tracks[kind].volume = volume;
      return tracks[kind].play().then(() => true, () => false);
    },
    // Trilhas já baixadas antes da primeira vinheta (senão a primeira sai atrasada da imagem).
    prepare() {
      if (!on) return;
      Object.entries({ '': 'assets/sportv-vinheta.wav', institutional: 'assets/sportv-abertura.wav' }).forEach(([kind, file]) => {
        if (tracks[kind]) return;
        tracks[kind] = new Audio(file);
        tracks[kind].preload = 'auto';
        tracks[kind].load();
      });
    },
    vinhetaReady: (kind = '') => !on || Boolean(tracks[kind] && tracks[kind].readyState >= 4),
    debug: () => ({ on, volume, count })
  };
})();
