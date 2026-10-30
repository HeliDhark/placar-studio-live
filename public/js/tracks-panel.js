// Trilhas de gol no painel: envio e remoção de arquivos, volume e mudo deste computador, aviso de som bloqueado.
// Quem toca é o PlacarTracks (tracks-player.js); aqui só ficam as regras do painel.
(function () {
  'use strict';

  const VOLUME_KEY = 'placar.trackVolumePanel';
  const MUTED_KEY = 'placar.trackMuted';
  const names = new Map();
  let notice = null;

  function storedVolume() {
    try {
      const raw = localStorage.getItem(VOLUME_KEY);
      const value = raw === null || raw === '' ? NaN : Number(raw);
      if (Number.isFinite(value)) return Math.min(100, Math.max(0, Math.round(value)));
    } catch {}
    return 80;
  }
  let volume = storedVolume();
  let muted = false;
  try { muted = localStorage.getItem(MUTED_KEY) === 'true'; } catch {}

  const players = () => window.PlacarTracks || null;

  function showNotice(show) {
    if (!notice) notice = document.getElementById('trackSoundNotice');
    if (notice) notice.hidden = !show;
  }

  function getVolume() { return volume; }
  function setVolume(value) {
    const number = Number(value);
    volume = Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number))) : volume;
    try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch {}
    if (players()) players().setVolume(volume / 100);
  }
  function isMuted() { return muted; }
  function setMuted(value) {
    muted = Boolean(value);
    try { localStorage.setItem(MUTED_KEY, String(muted)); } catch {}
    if (muted && players()) players().stop();
  }

  // Toca no painel (acontecimentos de gol e ▶). Mudo: não toca. Só o som barrado pelo navegador mostra o aviso.
  function play(url) {
    if (muted || !url || !players()) return Promise.resolve(false);
    return players().play(url, volume / 100).then(result => { if (result === 'blocked') showNotice(true); return result === true; });
  }
  // Ouvir no Banco: o clique é do usuário, então toca mesmo no mudo.
  function listen(url) {
    if (!url || !players()) return Promise.resolve(false);
    return players().play(url, volume / 100);
  }
  function stop() { if (players()) players().stop(); }

  // Envia o arquivo (corpo = bytes). Não mexe no Banco: quem chama grava a referência no catálogo.
  async function upload(file) {
    if (!file) throw new Error('Escolha um arquivo de áudio.');
    const extension = (/\.[^.]+$/.exec(file.name) || [''])[0].toLowerCase();
    const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 60);
    const response = await fetch('/api/tracks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Track-Name': encodeURIComponent(name), 'X-Track-Ext': extension },
      body: file
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.message || 'Não foi possível enviar a trilha.');
    names.set(data.id, data.name);
    return data;
  }

  // Apaga o arquivo; o servidor também limpa as referências no Banco e nos jogos. Silencioso se falhar (arquivo órfão não quebra nada).
  async function removeFile(id) {
    if (!id) return false;
    try {
      const response = await fetch(`/api/tracks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return response.ok;
    } catch { return false; }
  }

  const nameOf = id => names.get(id) || '';

  document.addEventListener('click', () => showNotice(false), true);
  if (players()) players().setVolume(volume / 100);

  window.PlacarTrackPanel = { getVolume, setVolume, isMuted, setMuted, play, listen, stop, upload, removeFile, nameOf, showNotice };
})();
