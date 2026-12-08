(function () {
  'use strict';

  // Mesa › Editar a Institucional (Globo): janela grande por cima da Mesa, como o editor feito pelo GPT.
  // À esquerda a prévia (uma cor / duas cores, Reproduzir, linha do tempo e os botões Bola / Símbolo / Cartela);
  // à direita texto e fontes, paletas e as cores da cena escolhida. Tudo aparece na prévia na hora e é guardado
  // no servidor (visual.globoVinheta): vale para o placar no ar, a fonte "Vinheta" do OBS e a abertura do tema TV Globo.
  const root = document.getElementById('globoEditor');
  const opener = document.getElementById('globoEditorOpen');
  if (!root || !opener) return;
  const control = window.PlacarControl;
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const rules = () => window.PlacarGloboVinhetaRules;
  const saved = () => ((control.getState() || {}).visual || {}).globoVinheta || {};

  // Momentos de cada cena (os mesmos do editor do GPT) e qual cena está em cada instante.
  const SCENE_TIME = { ball: 0.86, symbol: 1.73, title: 2.74 };
  const SCENE_NAME = { ball: 'Bola', symbol: 'Símbolo', title: 'Cartela' };
  const sceneAt = (mode, t) => {
    const T = rules().TIMING;
    if (mode === 'unica') return t < T.unica.cut ? 'ball' : 'title';
    return t < T.troca.cut ? 'ball' : t < T.troca.titleStart ? 'symbol' : 'title';
  };
  // Cores de cada cena. Na uma cor o fundo da bola e o símbolo da cartela usam a paleta da cartela (t…).
  const BACKGROUND = [['TL', 'Canto de cima, esquerda'], ['TR', 'Canto de cima, direita'], ['BL', 'Canto de baixo, esquerda'], ['BR', 'Canto de baixo, direita'], ['Mid', 'Centro']];
  const SYMBOL = [['Metal', 'Metal'], ['Bevel', 'Borda'], ['WindowLeft', 'Abertura esquerda'], ['WindowRight', 'Abertura direita'], ['Shadow', 'Sombra']];
  const BALL = [['ballLight', 'Luz'], ['ballShadow', 'Sombra'], ['ballRim', 'Borda'], ['ballHalo', 'Brilho']];
  const LETTERS = [['titleColor', 'Título'], ['subtitleColor', 'Linha menor'], ['yearColor', 'Ano']];
  function colorGroups(mode, scene) {
    const prefix = mode === 'unica' ? 't' : ({ ball: 'b', symbol: 's', title: 't' })[scene];
    const background = ['Fundo', BACKGROUND.map(([key, name]) => [prefix + key, name])];
    if (scene === 'ball') return [background, ['Bola', BALL]];
    return [background, ['Símbolo', SYMBOL.map(([key, name]) => [prefix + key, name])], ...(scene === 'title' ? [['Letreiro', LETTERS]] : [])];
  }

  let draft = null;
  let mode = 'troca';
  let scene = 'title';
  let film = null;
  let watch = 0;
  let saveTimer = 0;

  // Guarda com um pequeno atraso (arrastar uma cor manda muitos valores seguidos).
  function save(now) {
    clearTimeout(saveTimer);
    // O placar junta o pedido por cima do guardado: cor que voltou ao original vai como null para sair.
    const send = () => {
      const colors = Object.fromEntries(Object.keys(rules().COLORS).map(key => [key, draft.colors[key] || null]));
      control.queuePatch({ visual: { globoVinheta: { ...JSON.parse(JSON.stringify(draft)), colors } } });
    };
    if (now) send(); else saveTimer = setTimeout(send, 350);
  }
  function change(next, now) {
    draft = rules().cleanConfig({ ...draft, ...next });
    if (film) film.set(draft);
    save(now);
    renderFields();
  }

  function fillOnce() {
    const R = rules();
    $$('[data-globo-font]').forEach(select => {
      if (select.options.length) return;
      Object.entries(R.FONTS).forEach(([key, font]) => select.add(new Option(font.name, key)));
    });
    const palettes = $('#globoPalettes');
    if (!palettes.children.length) {
      Object.entries(R.PALETTES).forEach(([name, colors]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button small';
        button.textContent = name;
        button.addEventListener('click', () => { change({ colors: { ...colors } }); renderColors(); });
        palettes.appendChild(button);
      });
    }
  }

  function renderFields() {
    $$('[data-globo-text]').forEach(input => { if (document.activeElement !== input) input.value = draft[input.dataset.globoText] || ''; });
    $$('[data-globo-check]').forEach(input => { input.checked = Boolean(draft[input.dataset.globoCheck]); });
    $$('[data-globo-font], [data-globo-select]').forEach(select => { if (document.activeElement !== select) select.value = draft[select.dataset.globoFont || select.dataset.globoSelect]; });
    $('[data-globo-text="caption"]').disabled = !draft.showCaption;
  }

  function renderColors() {
    const R = rules();
    const box = $('#globoColors');
    $('#globoSceneName').textContent = SCENE_NAME[scene] + (mode === 'unica' ? ' (uma cor)' : ' (duas cores)');
    box.innerHTML = '';
    colorGroups(mode, scene).forEach(([group, fields]) => {
      const title = document.createElement('h4');
      title.textContent = group;
      const grid = document.createElement('div');
      grid.className = 'gv-swatches';
      fields.forEach(([key, name]) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'color';
        input.value = draft.colors[key] || R.COLORS[key];
        input.dataset.globoColor = key;
        label.classList.toggle('changed', Boolean(draft.colors[key]));
        input.addEventListener('input', () => {
          label.classList.add('changed');
          change({ colors: { ...draft.colors, [key]: input.value } });
        });
        label.append(input, document.createTextNode(name));
        grid.appendChild(label);
      });
      box.append(title, grid);
    });
  }

  function markScene(next) {
    if (next === scene && $('#globoColors').children.length) return;
    scene = next;
    $$('[data-gv-scene]').forEach(button => button.classList.toggle('active', button.dataset.gvScene === scene));
    renderColors();
  }

  function showTime(t) {
    $('#globoTime').value = t.toFixed(2);
    $('#globoClock').textContent = t.toFixed(2).replace('.', ',') + ' s';
    markScene(sceneAt(mode, t));
  }

  function stopPlay() {
    cancelAnimationFrame(watch);
    watch = 0;
    if (film) film.stop();
    $('#globoPlay').textContent = '▶ Reproduzir';
  }

  function seek(t) {
    stopPlay();
    if (!film) return;
    film.frame(t);
    showTime(film.time());
  }

  function play() {
    if (!film) return;
    if (watch) { stopPlay(); return; }
    const from = film.time() >= film.duration - 0.05 ? 0 : film.time();
    $('#globoPlay').textContent = '❚❚ Pausar';
    film.start(() => { stopPlay(); showTime(film.duration); }, null, from);
    const follow = () => { showTime(film.time()); watch = requestAnimationFrame(follow); };
    watch = requestAnimationFrame(follow);
  }

  // Troca de modo: recria a prévia na outra animação, no mesmo momento (ou na cartela).
  function useMode(next) {
    const keep = SCENE_TIME[next === 'unica' && scene === 'symbol' ? 'title' : scene];
    mode = next;
    stopPlay();
    if (film) film.destroy();
    film = window.PlacarGloboVinheta ? window.PlacarGloboVinheta.create($('#globoPreview'), draft, { animation: mode, fit: 'contain' }) : null;
    $$('[data-gv-mode]').forEach(button => button.classList.toggle('active', button.dataset.gvMode === mode));
    $('[data-gv-scene="symbol"]').hidden = mode === 'unica';
    if (!film) return;
    $('#globoTime').max = film.duration;
    scene = '';
    film.ready.then(() => seek(keep));
  }

  function useTab(tab) {
    $$('[data-gv-tab]').forEach(button => button.classList.toggle('active', button.dataset.gvTab === tab));
    $$('[data-gv-panel]').forEach(panel => { panel.hidden = panel.dataset.gvPanel !== tab; });
  }

  function onKey(event) {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
  }
  function open() {
    if (!rules()) return;
    // Fica direto no body: um cartão com desfoque viraria a referência da posição fixa.
    if (root.parentElement !== document.body) document.body.appendChild(root);
    draft = rules().cleanConfig(saved());
    fillOnce();
    renderFields();
    root.hidden = false;
    document.addEventListener('keydown', onKey, true);
    scene = 'title';
    useTab('texto');
    useMode(mode);
  }
  function close() {
    stopPlay();
    if (film) { film.destroy(); film = null; }
    if (saveTimer) save(true);
    root.hidden = true;
    document.removeEventListener('keydown', onKey, true);
  }

  opener.addEventListener('click', open);
  $('[data-gv-close]').addEventListener('click', close);
  root.addEventListener('mousedown', event => { if (event.target === root) close(); });
  $$('[data-gv-mode]').forEach(button => button.addEventListener('click', () => useMode(button.dataset.gvMode)));
  $$('[data-gv-tab]').forEach(button => button.addEventListener('click', () => useTab(button.dataset.gvTab)));
  $$('[data-gv-scene]').forEach(button => button.addEventListener('click', () => {
    seek(SCENE_TIME[button.dataset.gvScene]);
    useTab('cores');
  }));
  $('#globoPlay').addEventListener('click', play);
  $('#globoTime').addEventListener('input', event => seek(Number(event.target.value)));
  $$('[data-globo-text]').forEach(input => input.addEventListener('input', () => change({ [input.dataset.globoText]: input.value })));
  $$('[data-globo-check]').forEach(input => input.addEventListener('change', () => change({ [input.dataset.globoCheck]: input.checked }, true)));
  $$('[data-globo-font], [data-globo-select]').forEach(select => select.addEventListener('change', () => change({ [select.dataset.globoFont || select.dataset.globoSelect]: select.value }, true)));
  $('#globoColorsReset').addEventListener('click', () => { change({ colors: {} }, true); renderColors(); });
  $('#globoReset').addEventListener('click', () => {
    if (!confirm('Voltar a Institucional ao padrão (só FUTEBOL, cores e fontes originais)?')) return;
    draft = rules().cleanConfig(rules().DEFAULTS);
    if (film) film.set(draft);
    save(true);
    renderFields();
    renderColors();
  });
  // Outro painel mudou a Institucional enquanto a janela está fechada: nada a fazer (abre sempre com o guardado).
  control.registerArea('mesaGloboVinheta', { render: () => {} });

  // Regras puras para os testes.
  window.PlacarGloboEditorRules = { colorGroups, sceneAt: (m, t) => (rules() ? sceneAt(m, t) : ''), SCENE_TIME };
})();
