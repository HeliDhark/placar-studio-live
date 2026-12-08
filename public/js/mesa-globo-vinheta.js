(function () {
  'use strict';

  // Mesa › Editar a Institucional (Globo, uma cor e duas cores): título em até 3 linhas, linha menor e ano opcionais,
  // fontes, alinhamento e paleta. Guardado no servidor (visual.globoVinheta): vale para o placar no ar, a fonte
  // "Vinheta" do OBS e a abertura do tema TV Globo. Padrão: só FUTEBOL.
  const root = document.getElementById('globoEditor');
  if (!root) return;
  const control = window.PlacarControl;
  const $$ = selector => [...root.querySelectorAll(selector)];
  const rules = () => window.PlacarGloboVinhetaRules;
  const value = () => ((control.getState() || {}).visual || {}).globoVinheta || {};
  // O servidor limpa e guarda o objeto inteiro.
  const save = change => control.queuePatch({ visual: { globoVinheta: { ...value(), ...change } } });

  function fillFonts() {
    const R = rules();
    if (!R) return;
    $$('[data-globo-font]').forEach(select => {
      if (select.options.length) return;
      Object.entries(R.FONTS).forEach(([key, font]) => select.add(new Option(font.name, key)));
    });
    const palettes = root.querySelector('#globoPalettes');
    if (palettes && !palettes.children.length) {
      Object.entries(R.PALETTES).forEach(([name, colors]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button small';
        button.textContent = name;
        button.addEventListener('click', () => save({ colors: { ...colors } }));
        palettes.appendChild(button);
      });
    }
  }
  $$('[data-globo-text]').forEach(input => input.addEventListener('change', () => save({ [input.dataset.globoText]: input.value })));
  $$('[data-globo-check]').forEach(input => input.addEventListener('change', () => save({ [input.dataset.globoCheck]: input.checked })));
  $$('[data-globo-font], [data-globo-select]').forEach(select => select.addEventListener('change', () => save({ [select.dataset.globoFont || select.dataset.globoSelect]: select.value })));
  root.querySelector('#globoReset').addEventListener('click', () => {
    if (!confirm('Voltar a Institucional ao padrão (só FUTEBOL, cores e fontes originais)?')) return;
    control.queuePatch({ visual: { globoVinheta: { ...rules().DEFAULTS } } });
  });
  // Prévia no próprio painel (clique ou Esc fecha).
  $$('[data-globo-preview]').forEach(button => button.addEventListener('click', () => {
    if (!window.PlacarGloboVinheta) return;
    const layer = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483002;background:#000;cursor:pointer;overflow:hidden';
    document.body.appendChild(layer);
    const film = window.PlacarGloboVinheta.create(layer, value(), { animation: button.dataset.globoPreview, fit: 'contain' });
    const close = () => { film.destroy(); layer.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = event => { if (event.key === 'Escape') close(); };
    layer.addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    film.start(close);
  }));
  function render() {
    fillFonts();
    const R = rules();
    const saved = R ? R.cleanConfig(value()) : value();
    $$('[data-globo-text]').forEach(input => { if (document.activeElement !== input) input.value = saved[input.dataset.globoText] || ''; });
    $$('[data-globo-check]').forEach(input => { input.checked = Boolean(saved[input.dataset.globoCheck]); });
    $$('[data-globo-font], [data-globo-select]').forEach(select => { if (document.activeElement !== select) select.value = saved[select.dataset.globoFont || select.dataset.globoSelect]; });
    const caption = root.querySelector('[data-globo-text="caption"]');
    if (caption) caption.disabled = !saved.showCaption;
  }
  control.registerArea('mesaGloboVinheta', { render: () => { if (control.getState() && root.open) render(); } });
  root.addEventListener('toggle', () => { if (root.open && control.getState()) render(); });
})();
