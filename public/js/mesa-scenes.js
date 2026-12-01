(function () {
  'use strict';

  // Mesa: o que cada cena do OBS consegue mostrar (o placar inteiro, só algumas artes ou nada), para onde vai a arte pedida
  // (agora, com a próxima cena ou só na fila) e o botão que põe o placar, ou só a arte, numa cena que não tem.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  // items: fontes à vista da cena (nome); urls: nome da fonte → endereço; devolve os grupos de arte que a cena mostra.
  function groupsOf(names, urls, { place, state, arts, rules }) {
    const groups = new Set();
    names.forEach(name => {
      const url = urls[name];
      if (!url) return;
      const link = rules.linkAddress(url);
      if (link) {
        const found = link.place === place && (state.artLinks || []).find(item => item.id === link.link);
        if (found) found.so.forEach(id => groups.add(id));
        return;
      }
      const address = rules.boardAddress(url);
      if (!address || address.place !== place) return;
      const visuals = ((state.visuals || {}).items || []).filter(Boolean);
      const visual = visuals.find(item => !address.visual || item.id === address.visual);
      if (visual) arts.IDS.filter(id => arts.sceneHas(visual, id)).forEach(id => groups.add(id));
    });
    return groups;
  }
  // O rótulo da miniatura.
  function sceneLabel(groups, arts) {
    const list = [...(groups || [])].filter(id => arts.IDS.includes(id));
    if (!list.length) return { kind: 'none', label: 'sem placar' };
    if (list.includes('placar')) return { kind: 'board', label: 'com placar' };
    const names = list.map(id => arts.GROUPS.find(group => group.id === id).label);
    return { kind: 'some', label: names.length > 2 ? `só ${names.length} artes` : `só ${names.join(' e ')}` };
  }
  const cleanDest = value => (['now', 'next', 'queue'].includes(value) ? value : 'now');
  // Falta alguma coisa na cena para a arte aparecer?
  function problem(scene, groups, group, arts) {
    if (!scene || !groups || !group || groups.has(group)) return null;
    const found = arts.GROUPS.find(item => item.id === group);
    return { scene, group, empty: groups.size === 0, shown: [...groups], message: `"${scene}" não mostra ${found ? found.label : 'esta arte'}: pedida agora, ela não apareceria ali.` };
  }
  // Link já salvo que mostra exatamente estas artes, em tela inteira.
  const sameLink = (links, so) => (links || []).find(item => item.so.length === so.length && so.every(id => item.so.includes(id)) && !item.theme && !item.base && !item.game && !item.background && item.pos === 'full') || null;

  window.PlacarMesaScenesRules = { groupsOf, sceneLabel, cleanDest, problem, sameLink };
  if (typeof document === 'undefined' || !document.getElementById('mesaDest')) return;

  // ---- Página ----
  const $ = selector => document.querySelector(selector);
  const control = window.PlacarControl;
  const A = window.PlacarArts;
  const link = () => window.PlacarObsLink;
  const online = () => Boolean(link() && link().connected());
  const request = (type, data) => link().request(type, data);
  const STORE = 'placar.mesaDest';
  let dest = cleanDest((() => { try { return localStorage.getItem(STORE); } catch { return ''; } })());
  let shows = {}; // cena → Set de grupos
  let boardInput = '';
  let reading = false;
  let again = false;
  async function namesOf(sceneName, depth = 0, group = false) {
    const { sceneItems = [] } = await request(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName });
    const names = [];
    for (const item of sceneItems.filter(entry => entry.sceneItemEnabled !== false)) {
      names.push(item.sourceName);
      if (depth < 3 && (item.isGroup || item.sourceType === 'OBS_SOURCE_TYPE_SCENE')) names.push(...await namesOf(item.sourceName, depth + 1, Boolean(item.isGroup)));
    }
    return names;
  }
  async function scan() {
    if (!online() || !control.getState()) return;
    if (reading) { again = true; return; }
    reading = true;
    try {
      const rules = window.PlacarObsSceneRules;
      const { inputs = [] } = await request('GetInputList');
      const urls = {};
      boardInput = '';
      const place = (rules.boardAddress(control.activeOverlayUrl()) || {}).place;
      for (const item of inputs.filter(entry => /^browser_source/.test(entry.unversionedInputKind || entry.inputKind || ''))) {
        const url = ((await request('GetInputSettings', { inputName: item.inputName }).catch(() => ({}))).inputSettings || {}).url;
        if (!url) continue;
        urls[item.inputName] = url;
        const address = !rules.linkAddress(url) && rules.boardAddress(url);
        if (!boardInput && address && address.place === place) boardInput = item.inputName;
      }
      const { scenes = [] } = await request('GetSceneList');
      const next = {};
      for (const { sceneName } of scenes) next[sceneName] = groupsOf(await namesOf(sceneName).catch(() => []), urls, { place, state: control.getState(), arts: A, rules });
      shows = next;
      paint();
    } catch {} finally {
      reading = false;
      if (again) { again = false; scan(); }
    }
  }
  const mesa = () => window.PlacarMesa;
  const where = () => (dest === 'now' ? mesa().program() : dest === 'next' ? mesa().nextScene() : '');
  // Grupo da arte aberta nas 7 abas.
  function currentGroup() {
    const id = window.PlacarLiveTabs ? window.PlacarLiveTabs.current() : '';
    const art = window.PlacarLiveTabsRules.artById(id);
    if (!art) return '';
    if (id === 'lineup') return 'escalacao';
    if (id === 'var') return 'lances';
    return art.keys.length ? A.groupOf(art.keys[0], 'sportv') : '';
  }
  let picked = '';
  let chosen = new Set();
  function paint() {
    document.querySelectorAll('#mesaScenes .mesa-scene').forEach(card => {
      const name = card.querySelector('img').dataset.scene;
      let tag = card.querySelector('small');
      if (!tag) { tag = document.createElement('small'); card.append(tag); }
      const info = shows[name] ? sceneLabel(shows[name], A) : { kind: '', label: '' };
      if (tag.textContent !== info.label) tag.textContent = info.label;
      tag.dataset.kind = info.kind;
    });
    const label = name => (name ? `${name}${shows[name] ? ` · ${sceneLabel(shows[name], A).label}` : ''}` : '—');
    $('#mesaDestNow').textContent = label(mesa() ? mesa().program() : '');
    $('#mesaDestNext').textContent = label(mesa() ? mesa().nextScene() : '');
    document.querySelectorAll('[data-mesa-dest]').forEach(node => { node.classList.toggle('active', node.dataset.mesaDest === dest); node.setAttribute('aria-checked', String(node.dataset.mesaDest === dest)); });
    const scene = online() && document.body.dataset.mesaTab === 'arts' && mesa() ? where() : '';
    const bad = scene ? problem(scene, shows[scene], currentGroup(), A) : null;
    const box = $('#mesaWarn');
    box.hidden = !bad;
    if (!bad) { picked = ''; return; }
    const token = `${bad.scene}|${bad.group}`;
    if (token === picked) return;
    picked = token;
    chosen = new Set([bad.group]);
    $('#mesaWarnText').textContent = bad.message;
    // Cena que já mostra alguma arte: pôr o placar inteiro sairia dobrado.
    $('#mesaWarnBoard').hidden = !bad.empty;
    $('#mesaWarnBoard').textContent = `Pôr o placar inteiro em "${bad.scene}"`;
    $('#mesaWarnArts').replaceChildren(...A.GROUPS.filter(group => (!['placar', 'lances', 'vinhetas'].includes(group.id) || group.id === bad.group) && !bad.shown.includes(group.id)).map(group => {
      const node = document.createElement('button');
      node.type = 'button';
      node.textContent = group.label;
      node.className = `warn-art${chosen.has(group.id) ? ' active' : ''}`;
      node.addEventListener('click', () => { if (chosen.has(group.id)) chosen.delete(group.id); else chosen.add(group.id); node.classList.toggle('active', chosen.has(group.id)); only(); });
      return node;
    }));
    only();
  }
  function only() {
    const names = A.GROUPS.filter(group => chosen.has(group.id)).map(group => group.label);
    $('#mesaWarnOnly').disabled = !names.length;
    $('#mesaWarnOnly').textContent = names.length ? `Pôr só ${names.length > 2 ? `${names.length} artes` : names.join(' e ')}` : 'Marque uma arte';
  }
  async function full(sceneName, sceneItemId) {
    const video = await request('GetVideoSettings').catch(() => ({}));
    await request('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform: { positionX: 0, positionY: 0, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0, boundsWidth: Number(video.baseWidth) || 1920, boundsHeight: Number(video.baseHeight) || 1080 } });
  }
  async function putBoard(sceneName, url = control.activeOverlayUrl(), input = boardInput) {
    let name = input;
    let id;
    if (name) ({ sceneItemId: id } = await request('CreateSceneItem', { sceneName, sourceName: name, sceneItemEnabled: true }));
    else {
      name = 'Placar';
      const { inputs = [] } = await request('GetInputList');
      for (let n = 2; inputs.some(item => item.inputName === name); n += 1) name = `Placar ${n}`;
      ({ sceneItemId: id } = await request('CreateInput', { sceneName, inputName: name, inputKind: 'browser_source', inputSettings: { url, width: 1920, height: 1080, fps: 60, fps_custom: true }, sceneItemEnabled: true }));
    }
    await full(sceneName, id);
    return name;
  }
  async function putOnly(sceneName, so) {
    const arts = window.PlacarSceneArts;
    const ready = arts.saveLink(sameLink(control.getState().artLinks, so) || { id: '', so, theme: '', base: '', game: '', background: '', pos: 'full', scale: 100, sound: false });
    return (await arts.createSource(ready, sceneName)).name;
  }
  const act = (selector, work) => $(selector).addEventListener('click', async event => {
    const node = event.currentTarget;
    const scene = where();
    if (!online() || !scene) return;
    node.disabled = true;
    try { const name = await work(scene); control.toast(`"${name}" posto em "${scene}", por cima do que já tem.`); picked = ''; await scan(); } catch (error) { control.toast(error.message, true); } finally { node.disabled = false; }
  });
  act('#mesaWarnBoard', scene => putBoard(scene));
  act('#mesaWarnOnly', scene => putOnly(scene, A.LINK_IDS.filter(id => chosen.has(id))));

  // Cenas do OBS › Pôr no OBS: a cena em edição numa cena do OBS (a mesma fonte, se já existir).
  $('#scenePut').addEventListener('click', async event => {
    const node = event.currentTarget;
    if (!online()) { control.toast('Conecte o OBS primeiro (botão no menu).', true); return; }
    node.disabled = true;
    try {
      const rules = window.PlacarObsSceneRules;
      const current = await request('GetCurrentProgramScene');
      const scene = $('#scenePutTarget').value || text(current.currentProgramSceneName || current.sceneName);
      const visual = control.activeVisual();
      const url = `${control.obsOrigin()}/overlay.html?visual=${encodeURIComponent(visual.id)}`;
      const { inputs = [] } = await request('GetInputList');
      let found = '';
      for (const item of inputs.filter(entry => /^browser_source/.test(entry.unversionedInputKind || entry.inputKind || ''))) {
        const address = ((await request('GetInputSettings', { inputName: item.inputName }).catch(() => ({}))).inputSettings || {}).url;
        if (rules.isBoardUrl(address, url)) { found = item.inputName; break; }
      }
      const { sceneItems = [] } = await request('GetSceneItemList', { sceneName: scene });
      if (found && sceneItems.some(item => item.sourceName === found)) control.toast(`"${found}" já está em "${scene}".`);
      else { const name = await putBoard(scene, url, found); control.toast(`"${name}" posto em "${scene}", por cima do que já tem.`); }
    } catch (error) { control.toast(error.message, true); } finally { node.disabled = false; }
  });
  document.querySelectorAll('[data-page-target="scenes"]').forEach(node => node.addEventListener('click', async () => {
    if (!online()) return;
    const { scenes = [] } = await request('GetSceneList').catch(() => ({}));
    const select = $('#scenePutTarget');
    const keep = select.value;
    select.replaceChildren(new Option('A cena que está no ar', ''), ...scenes.map(item => item.sceneName).reverse().map(name => new Option(name, name)));
    select.value = scenes.some(item => item.sceneName === keep) ? keep : '';
  }));
  // Menu: ligação com o OBS em qualquer página. Sem senha guardada, abre a página OBS.
  const side = $('#sideObs');
  function paintSide() {
    const on = online();
    side.classList.toggle('is-on', on);
    const label = on ? 'OBS conectado' : 'OBS desconectado';
    if (side.querySelector('span').textContent !== label) side.querySelector('span').textContent = label;
  }
  side.addEventListener('click', () => {
    if (online()) { control.openPage('obsremove'); return; }
    if (!$('#obsPassword').value && !window.PlacarObsRemote) control.openPage('obsremove');
    $('#obsConnect').click();
    setTimeout(paintSide, 1500);
  });
  setInterval(paintSide, 1000);

  // ---- Para onde vai a arte ----
  document.querySelectorAll('[data-mesa-dest]').forEach(node => node.addEventListener('click', () => {
    dest = cleanDest(node.dataset.mesaDest);
    try { localStorage.setItem(STORE, dest); } catch {}
    node.blur();
    picked = '';
    paint();
  }));
  // Na aba Artes da Mesa, o Mostrar obedece ao destino: com a próxima cena ou só na fila, vira uma linha da fila.
  document.addEventListener('click', event => {
    if (dest === 'now' || document.body.dataset.mesaTab !== 'arts' || !event.isTrusted && !event.mesaTest) return;
    const button = event.target.closest && event.target.closest('button');
    if (!button || !mesa().isArt(`#${button.id}`)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    mesa().queue(`#${button.id}`, dest === 'next');
  }, true);
  document.addEventListener('placar:live-art', () => { picked = ''; paint(); });
  new MutationObserver(() => { if (document.body.dataset.mesaTab) scan(); paint(); }).observe(document.body, { attributes: true, attributeFilter: ['data-mesa-tab'] });
  setInterval(() => { if (document.body.dataset.mesaTab && !document.hidden) paint(); }, 1000);
  setInterval(() => { if (document.body.dataset.mesaTab && !document.hidden) scan(); }, 12000);
  window.PlacarMesaScenes = { scan, paint, has: (scene, group) => (shows[scene] ? shows[scene].has(group) : null), dest: () => dest };
})();
