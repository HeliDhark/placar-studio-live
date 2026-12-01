(function () {
  'use strict';

  // Mesa › Vinheta Institucional: imagens, nome, textos e cores, guardados no servidor (valem para todas as telas).
  const root = document.getElementById('instEditor');
  if (!root) return;
  const control = window.PlacarControl;
  const $$ = selector => [...root.querySelectorAll(selector)];
  const value = () => ((control.getState() || {}).visual || {}).institutional || {};
  const patch = change => control.queuePatch({ visual: { institutional: change } });
  // Imagem menor antes de guardar (até 900 px): o estado é lido por todas as telas.
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não consegui ler essa imagem.')); };
      image.onload = () => {
        const w = image.naturalWidth || 900;
        const h = image.naturalHeight || 900;
        const k = Math.min(1, 900 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * k));
        canvas.height = Math.max(1, Math.round(h * k));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/webp', 0.92));
      };
      image.src = url;
    });
  }
  $$('[data-inst-image]').forEach(input => input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    try { patch({ [input.dataset.instImage]: await shrink(file) }); control.toast('Imagem guardada.'); } catch (error) { control.toast(error.message, true); }
    input.value = '';
  }));
  $$('[data-inst-clear]').forEach(node => node.addEventListener('click', () => patch({ [node.dataset.instClear]: '' })));
  $$('[data-inst-text]').forEach(input => input.addEventListener('change', () => patch({ [input.dataset.instText]: input.value.trim() })));
  $$('[data-inst-color]').forEach(input => input.addEventListener('change', () => patch({ colors: { [input.dataset.instColor]: input.value } })));
  root.querySelector('#instReset').addEventListener('click', () => {
    if (!confirm('Voltar a vinheta Institucional ao padrão (imagens, textos e cores)?')) return;
    patch({ startImage: '', endImage: '', name: '', word: '', rows: '', outline: '', colors: { white: '', navy: '', cyan: '', red: '', blue: '', purple: '' } });
  });
  root.querySelector('#instPreview').addEventListener('click', () => {
    const sound = window.PlacarTrackPanel;
    window.PlacarThemeIntro.play({ config: value(), volume: !sound || sound.isMuted() ? 0 : sound.getVolume() / 100 });
  });
  function render() {
    const saved = value();
    const full = window.PlacarInstitucionalRules.options(saved);
    $$('[data-inst-text]').forEach(input => { if (document.activeElement !== input) input.value = saved[input.dataset.instText] || ''; });
    $$('[data-inst-color]').forEach(input => { if (document.activeElement !== input) input.value = full.colors[input.dataset.instColor]; });
    $$('[data-inst-shown]').forEach(image => { const src = saved[image.dataset.instShown] || ''; if (image.dataset.src !== src) { image.dataset.src = src; if (src) image.src = src; else image.removeAttribute('src'); image.hidden = !src; } });
    $$('[data-inst-clear]').forEach(node => { node.hidden = !saved[node.dataset.instClear]; });
  }
  control.registerArea('mesaInstitucional', { render: () => { if (control.getState() && root.open) render(); } });
  root.addEventListener('toggle', () => { if (root.open && control.getState()) render(); });
})();
