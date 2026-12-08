(function () {
  'use strict';

  // Fonte só da vinheta (o painel cria "Vinheta SporTV" no OBS e põe por cima das cenas): transparente até tocar. Assim a
  // vinheta não depende de o placar estar nas duas cenas. Avisa que está viva para o painel esperar a fonte carregar.
  let busy = false;
  let globoPlayer = null;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const data = await (await fetch('/api/vinheta', { method: 'POST', cache: 'no-store' })).json();
      window.PlacarSportvSound.set(true, (Number(data.volume) || 0) / 100);
      const show = data.show || {};
      const globo = show.kind === 'globoOne' || show.kind === 'globoTwo';
      if (window.PlacarGloboVinheta) {
        globoPlayer = globoPlayer || window.PlacarGloboVinheta.createPlayer();
        globoPlayer.update(show.via === 'fonte' ? show : { id: show.id, action: 'hide' }, { active: true, config: data.globo, volume: (Number(data.volume) || 0) / 100, onStart: id => {
          fetch('/api/vinheta/started', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
        } });
      }
      window.PlacarSportvVinheta.update(show.via === 'fonte' && !globo ? show : { id: show.id, action: 'hide' }, { active: true, institutional: data.institutional, onStart: id => {
        fetch('/api/vinheta/started', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
      } });
    } catch {} finally { busy = false; }
  }
  poll();
  setInterval(poll, 250);
})();
