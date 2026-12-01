(function () {
  'use strict';

  // Cenas do OBS › O que esta cena mostra, Criar link, Pacotes prontos e Seus links (a regra está em arts.js).
  const control = window.PlacarControl;
  const A = window.PlacarArts;
  if (!control || !A || !document.getElementById('sceneArts')) return;
  const $ = selector => document.querySelector(selector);
  const state = () => control.getState();
  const visual = () => control.activeVisual();
  const links = () => (state() && state().artLinks) || [];
  const toast = (message, bad) => control.toast(message, bad);
  const obs = () => window.PlacarObsLink;
  const el = (tag, className, label) => { const node = document.createElement(tag); if (className) node.className = className; if (label !== undefined) node.textContent = label; return node; };
  const button = (label, className, run) => { const node = el('button', `button small ${className || ''}`.trim(), label); node.type = 'button'; node.addEventListener('click', run); return node; };
  function chip(group, checked, change) {
    const label = el('label', 'switch art-chip');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.dataset.art = group.id;
    input.addEventListener('change', () => change(input.checked));
    const words = el('div');
    words.append(el('b', '', group.label));
    if (group.note) words.append(el('small', '', group.note));
    label.append(input, el('span'), words);
    return label;
  }

  // ---- O que esta cena mostra ----
  const sameOff = (a, b) => a.length === b.length && a.every(id => b.includes(id));
  function setOff(off) {
    control.patchVisual(visual().id, item => { item.arts = { cover: true, ...(item.arts || {}), off: A.IDS.filter(id => off.includes(id)) }; });
  }
  function renderScene() {
    const current = visual();
    const off = A.offOf(current);
    const cover = ((current.arts || {}).cover) !== false;
    const token = JSON.stringify([current.id, current.name, off, cover]);
    const root = $('#sceneArts');
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    $('#sceneArtsPresets').replaceChildren(...A.PRESETS.map(preset => button(preset.label, sameOff(preset.off, off) ? 'primary' : '', () => setOff(preset.off))));
    // O placar é uma peça da cena (Peças que ficam na tela).
    root.replaceChildren(...A.GROUPS.filter(group => group.id !== 'placar').map(group => chip(group, !off.includes(group.id), on => setOff(on ? A.offOf(visual()).filter(id => id !== group.id) : [...A.offOf(visual()), group.id]))));
    $('#sceneArtsCover').checked = cover;
  }
  $('#sceneArtsCover').addEventListener('change', event => {
    const value = event.target.checked;
    control.patchVisual(visual().id, item => { item.arts = { off: [], ...(item.arts || {}), cover: value }; });
  });

  // ---- Criar link ----
  const empty = () => ({ id: '', so: ['escalacao'], theme: '', base: '', game: '', background: '', pos: 'full', scale: 60, sound: false });
  let draft = empty();
  function fill(select, options, value) {
    const token = JSON.stringify(options);
    if (select.dataset.token !== token) {
      select.dataset.token = token;
      select.replaceChildren(...options.map(([id, label]) => new Option(label, id)));
    }
    select.value = options.some(([id]) => id === value) ? value : options[0][0];
  }
  // Como o mockup: "o mesmo da cena X" ou um jogo fixo.
  function gameOptions() {
    const main = window.PlacarRules.mainVisual(state());
    const names = game => `${((game.teams || {}).home || {}).name || 'Casa'} x ${((game.teams || {}).away || {}).name || 'Visitante'}`;
    return [['', `O mesmo da cena principal (${main ? main.name : ''})`],
      ...window.Placar.visualItems(state()).filter(item => !main || item.id !== main.id).map(item => [`base:${item.id}`, `O mesmo de ${item.name}`]),
      ...window.Placar.gameItems(state()).map((game, index) => [`game:${game.id}`, `Sempre o jogo ${index + 1}: ${names(game)}`])];
  }
  let previewToken = '';
  let previewTimer = 0;
  function preview(test = false) {
    const shown = { ...draft };
    const token = JSON.stringify(shown);
    if (!test && token === previewToken) return;
    previewToken = token;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      // A tela só abre com a página à vista; cada teste reabre a prévia.
      if (!document.querySelector('[data-page="scenes"]').classList.contains('active')) { previewToken = ''; return; }
      $('#artLinkPreview').src = `overlay.html?preview=1&draft=${encodeURIComponent(JSON.stringify(shown))}${test ? `&test=1&n=${Date.now()}` : ''}`;
    }, test ? 0 : 400);
  }
  function renderDraft() {
    const root = $('#artLinkSo');
    const token = JSON.stringify(draft.so);
    if (root.dataset.token !== token) {
      root.dataset.token = token;
      root.replaceChildren(...[...A.GROUPS, A.EXTRA].map(group => chip({ id: group.id, label: group.label }, draft.so.includes(group.id), on => {
        draft.so = A.LINK_IDS.filter(id => (id === group.id ? on : draft.so.includes(id)));
        renderDraft();
      })));
    }
    fill($('#artLinkTheme'), [['', 'O mesmo da cena'], ...Object.entries(A.THEMES)], draft.theme);
    fill($('#artLinkGame'), gameOptions(), draft.game ? `game:${draft.game}` : draft.base ? `base:${draft.base}` : '');
    fill($('#artLinkPos'), A.POSITIONS, draft.pos);
    $('#artLinkScaleRow').hidden = draft.pos === 'full';
    if (document.activeElement !== $('#artLinkScale')) $('#artLinkScale').value = String(draft.scale);
    $('#artLinkScaleOut').textContent = `${draft.scale}%`;
    $('#artLinkBackground').value = draft.background ? 'color' : '';
    $('#artLinkColor').hidden = !draft.background;
    if (draft.background) $('#artLinkColor').value = draft.background;
    $('#artLinkSound').value = draft.sound ? '1' : '';
    $('#artLinkUrl').textContent = draft.id ? A.url(control.obsOrigin(), draft.id) : 'O link aparece ao salvar.';
    $('#artLinkSave').textContent = draft.id ? 'Salvar mudanças' : 'Salvar link';
    $('#artLinkTitle').textContent = draft.id ? 'Editar link' : 'Criar link';
    $('#artLinkNew').hidden = !draft.id;
    const base = A.baseOf(state(), draft);
    $('#artLinkTakeText').textContent = `Desligar em "${base ? base.name : 'a cena'}" o que vai para esta fonte`;
    preview();
  }
  const change = (selector, run) => $(selector).addEventListener('change', event => { run(event.target.value); renderDraft(); });
  change('#artLinkTheme', value => { draft.theme = value; });
  change('#artLinkGame', value => {
    draft.base = value.startsWith('base:') ? value.slice(5) : '';
    draft.game = value.startsWith('game:') ? value.slice(5) : '';
  });
  change('#artLinkPos', value => { draft.pos = value; });
  change('#artLinkBackground', value => { draft.background = value ? '#00b140' : ''; });
  change('#artLinkColor', value => { draft.background = value; });
  change('#artLinkSound', value => { draft.sound = value === '1'; });
  $('#artLinkScale').addEventListener('input', event => { draft.scale = Number(event.target.value); renderDraft(); });

  function saveLink(link) {
    if (!link.so.length) throw new Error('Marque ao menos uma arte.');
    const saved = { ...link, name: A.nameFor(link, state()) };
    if (!saved.id) saved.id = A.slug(saved.name, links().map(item => item.id));
    const list = links().some(item => item.id === saved.id) ? links().map(item => (item.id === saved.id ? saved : item)) : [...links(), saved];
    control.queuePatch({ artLinks: list });
    return saved;
  }
  const run = (selector, work) => $(selector).addEventListener('click', async event => {
    const node = event.currentTarget;
    node.disabled = true;
    try { await work(); } catch (error) { toast(error.message, true); } finally { node.disabled = false; renderAll(); }
  });
  run('#artLinkSave', () => { draft = { ...saveLink(draft) }; toast('Link salvo.'); });
  run('#artLinkCopy', async () => { draft = { ...saveLink(draft) }; await copy(draft); });
  $('#artLinkTest').addEventListener('click', () => preview(true));
  $('#artLinkNew').addEventListener('click', () => { draft = empty(); renderDraft(); });
  async function copy(link) {
    await navigator.clipboard.writeText(A.url(control.obsOrigin(), link.id));
    toast('Link copiado. No OBS: Fontes › + › Navegador, 1920 × 1080.');
  }

  // ---- Fonte no OBS ----
  // Mesma fonte já criada: só põe na cena. Nada do que existe é mexido ou apagado.
  async function createSource(link, sceneName) {
    const { request } = obs();
    const url = A.url(control.obsOrigin(), link.id);
    const address = value => window.PlacarObsSceneRules.linkAddress(value);
    const wanted = address(url);
    const { inputs = [] } = await request('GetInputList');
    let name = '';
    for (const item of inputs.filter(entry => /^browser_source/.test(entry.unversionedInputKind || entry.inputKind || ''))) {
      const found = address((((await request('GetInputSettings', { inputName: item.inputName })) || {}).inputSettings || {}).url);
      if (found && found.place === wanted.place && found.link === wanted.link) { name = item.inputName; break; }
    }
    const { sceneItems = [] } = await request('GetSceneItemList', { sceneName });
    if (name && sceneItems.some(item => item.sourceName === name)) return { name, existed: true };
    let sceneItemId;
    if (name) ({ sceneItemId } = await request('CreateSceneItem', { sceneName, sourceName: name, sceneItemEnabled: true }));
    else {
      const taken = new Set(inputs.map(item => item.inputName));
      const wish = `Placar · ${link.name}`;
      name = wish;
      for (let n = 2; taken.has(name); n += 1) name = `${wish} ${n}`;
      ({ sceneItemId } = await request('CreateInput', { sceneName, inputName: name, inputKind: 'browser_source', inputSettings: { url, width: 1920, height: 1080, fps: 60, fps_custom: true, reroute_audio: false, shutdown: false, restart_when_active: false }, sceneItemEnabled: true }));
      if (link.sound) await window.PlacarObsScene.soundByObs(name);
    }
    const video = await request('GetVideoSettings').catch(() => ({}));
    await request('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform: { positionX: 0, positionY: 0, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0, boundsWidth: Number(video.baseWidth) || 1920, boundsHeight: Number(video.baseHeight) || 1080 } });
    return { name, existed: false };
  }
  // A cena inteira deixa de desenhar o que foi para a fonte separada (senão sairia duas vezes).
  function takeFromScene(link) {
    const base = A.baseOf(state(), link);
    if (!base) return;
    control.patchVisual(base.id, item => { item.arts = { cover: true, ...(item.arts || {}), off: A.IDS.filter(id => A.offOf(item).includes(id) || link.so.includes(id)) }; });
  }
  // Em todas as cenas (a tela dividida tem a própria fonte).
  function takeEverywhere(group) {
    const items = control.cloneVisualItems();
    if (items.every(item => A.offOf(item).includes(group))) return;
    items.forEach(item => { item.arts = { cover: true, ...(item.arts || {}), off: A.IDS.filter(id => A.offOf(item).includes(id) || id === group) }; });
    control.queuePatch({ visuals: { items } });
  }
  window.PlacarSceneArts = { saveLink, createSource, takeEverywhere };
  async function toObs(link) {
    if (!obs() || !obs().connected()) throw new Error('Conecte o OBS primeiro (página OBS).');
    const sceneName = $('#artLinkObsScene').value || (await obs().request('GetCurrentProgramScene')).currentProgramSceneName;
    const saved = saveLink(link);
    const result = await createSource(saved, sceneName);
    if ($('#artLinkTake').checked) takeFromScene(saved);
    toast(result.existed ? `A fonte "${result.name}" já está em "${sceneName}".` : `Fonte "${result.name}" criada em "${sceneName}".`);
    return saved;
  }
  run('#artLinkObs', async () => { draft = { ...(await toObs(draft)) }; });
  async function readScenes() {
    if (!obs() || !obs().connected()) return;
    const { scenes = [] } = await obs().request('GetSceneList').catch(() => ({}));
    const keep = $('#artLinkObsScene').value;
    $('#artLinkObsScene').replaceChildren(new Option('A cena que está no ar', ''), ...scenes.map(scene => scene.sceneName).reverse().map(name => new Option(name, name)));
    $('#artLinkObsScene').value = keep;
  }
  document.querySelectorAll('[data-page-target="scenes"]').forEach(node => node.addEventListener('click', () => { readScenes(); previewToken = ''; setTimeout(renderDraft, 50); }));

  // ---- Pacotes prontos ----
  $('#artPacks').replaceChildren(...[...A.PACKS, { id: 'vinheta', name: 'Vinhetas', note: 'a fonte que já existe' }].map(pack => {
    const row = el('div', 'art-row');
    row.append(el('b', '', pack.name), el('span', '', pack.note));
    row.append(button('Criar fonte', 'primary', async event => {
      const node = event.currentTarget;
      node.disabled = true;
      try {
        if (pack.id !== 'vinheta') {
          const id = `${pack.id}-${visual().id}`.slice(0, 40).replace(/[^a-z0-9_-]/g, '_');
          const before = links().find(item => item.id === id);
          await toObs(before || { ...empty(), id, so: [...pack.so], base: visual().id });
        } else {
          if (!obs() || !obs().connected()) throw new Error('Conecte o OBS primeiro (página OBS).');
          const sceneName = $('#artLinkObsScene').value || (await obs().request('GetCurrentProgramScene')).currentProgramSceneName;
          toast(`Fonte "${await window.PlacarObsScene.ensureVinheta([sceneName])}" em "${sceneName}".`);
        }
      } catch (error) { toast(error.message, true); } finally { node.disabled = false; renderAll(); }
    }));
    return row;
  }));

  // ---- Seus links ----
  let open = [];
  setInterval(async () => {
    if (!document.querySelector('[data-page="scenes"]').classList.contains('active')) return;
    try { open = ((await (await fetch('/api/overlay/on', { cache: 'no-store' })).json()).clients || []).filter(item => item.link && !item.hidden).map(item => item.link); } catch { open = []; }
    renderLinks();
  }, 1500);
  function renderLinks() {
    const list = links();
    const root = $('#artLinks');
    const token = JSON.stringify([list, open, draft.id]);
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    if (!list.length) { root.replaceChildren(el('p', 'hint', 'Nenhum link criado.')); return; }
    root.replaceChildren(...list.map(link => {
      const row = el('div', `art-row${link.id === draft.id ? ' is-editing' : ''}`);
      const on = open.includes(link.id);
      row.append(el('i', `art-dot${on ? ' is-on' : ''}`), el('b', '', link.name), el('span', '', on ? 'aberto e desenhando' : 'não está aberto agora'));
      row.append(button('Copiar', '', () => copy(link).catch(error => toast(error.message, true))), button('Editar', '', () => { draft = { ...link, so: [...link.so] }; renderAll(); $('#artLinkTitle').scrollIntoView({ block: 'center' }); }), button('×', 'danger ghost', () => {
        if (!confirm(`Excluir o link "${link.name}"? A fonte do OBS que usa ele fica vazia.`)) return;
        if (draft.id === link.id) draft = empty();
        control.queuePatch({ artLinks: links().filter(item => item.id !== link.id) });
      }));
      return row;
    }));
  }

  function renderAll() {
    if (!state()) return;
    renderScene();
    renderDraft();
    renderLinks();
  }
  control.registerArea('sceneArts', { render: renderAll });
})();
