// Tocador das trilhas de gol: um único <audio>; tocar recomeça do zero. Serve ao overlay (OBS) e ao painel.
(function () {
  let audio = null;
  let volume = 0.8;

  const element = () => {
    if (!audio) {
      audio = new Audio();
      audio.preload = 'auto';
      audio.volume = volume;
    }
    return audio;
  };
  const clamp = value => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : volume;
  };

  // Toca o arquivo inteiro desde o início. Devolve uma promessa: true se começou; 'blocked' se o navegador barrou o som
  // (NotAllowedError, falta um clique); false para qualquer outra falha (interrompido por stop()/novo play(), arquivo ausente).
  function play(url, level) {
    if (!url) return Promise.resolve(false);
    const el = element();
    if (level !== undefined) volume = clamp(level);
    el.volume = volume;
    el.pause();
    el.src = url;
    el.currentTime = 0;
    return el.play().then(() => true, error => (error && error.name === 'NotAllowedError' ? 'blocked' : false));
  }
  function stop() {
    if (!audio) return;
    audio.pause();
    try { audio.currentTime = 0; } catch {}
  }
  function setVolume(level) {
    volume = clamp(level);
    if (audio) audio.volume = volume;
  }
  function debug() {
    return { src: audio ? audio.src : '', playing: Boolean(audio && !audio.paused && !audio.ended), volume };
  }

  window.PlacarTracks = { play, stop, setVolume, debug };
})();
