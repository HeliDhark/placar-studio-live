(function () {
  'use strict';

  // Tela dividida pelo painel (Ao vivo › Transmissão): uma cena do OBS só dela, com as duas câmeras embaixo da moldura do
  // placar. Trocar câmera, trocar os lados, levar ao ar e voltar, sem abrir o OBS. Nada do que já existe é apagado.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const SCENE = 'Tela dividida';
  const LINK_ID = 'tela-dividida';
  // Janelas da moldura (1920 × 1080): as mesmas de sportv-screens.js.
  const WINDOWS = { left: { x: 46, y: 288, w: 900, h: 504 }, right: { x: 976, y: 288, w: 900, h: 504 } };
  // Fontes que têm imagem (som e texto ficam de fora) e as cenas, menos a da tela dividida.
  function pictureSources(inputs, scenes) {
    const list = (inputs || []).filter(item => !/^(wasapi|coreaudio|pulse|text_|color_source)/.test(text(item.unversionedInputKind || item.inputKind))).map(item => ({ name: item.inputName, kind: 'fonte' }));
    return [...list, ...(scenes || []).filter(scene => scene.sceneName !== SCENE).map(scene => ({ name: scene.sceneName, kind: 'cena' }))];
  }
  function problem(left, right) {
    if (!left || !right) return 'Escolha as duas câmeras.';
    if (left === right) return 'As duas janelas não podem usar a mesma fonte.';
    return '';
  }
  // O que fazer na cena: pôr/mostrar as escolhidas e esconder só as que o painel pôs antes (placed).
  function plan(items, choice, placed, art) {
    const wanted = [choice.left, choice.right];
    return {
      create: wanted.filter(name => !items.some(item => item.sourceName === name)),
      show: wanted.filter(name => items.some(item => item.sourceName === name && item.sceneItemEnabled === false)),
      hide: items.filter(item => placed.includes(item.sourceName) && !wanted.includes(item.sourceName) && item.sourceName !== art && item.sceneItemEnabled !== false).map(item => item.sourceName)
    };
  }

  window.PlacarSplitRules = { SCENE, LINK_ID, WINDOWS, pictureSources, problem, plan };
  if (typeof document === 'undefined' || !document.getElementById('splitObs')) return;

  // ---- Painel ----
  const control = window.PlacarControl;
  const $ = selector => document.querySelector(selector);
  const STORE = 'placar.split';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
  const save = patch => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(saved, patch))); } catch {} };
  const link = () => window.PlacarObsLink;
  const online = () => Boolean(link() && link().connected());
  const request = (type, data) => link().request(type, data);
  const toast = (message, bad) => control.toast(message, bad);
  const choice = () => ({ left: $('#splitLeftSource').value, right: $('#splitRightSource').value });
  let back = ''; // cena que estava no ar antes
  let program = '';

  async function readSources() {
    if (!online()) return;
    const [{ inputs = [] }, { scenes = [] }, current] = await Promise.all([request('GetInputList'), request('GetSceneList'), request('GetCurrentProgramScene')]);
    program = text(current.currentProgramSceneName || current.sceneName);
    const sources = pictureSources(inputs, scenes);
    const token = JSON.stringify(sources);
    ['left', 'right'].forEach(side => {
      const select = $(side === 'left' ? '#splitLeftSource' : '#splitRightSource');
      if (select.dataset.token === token) return;
      select.dataset.token = token;
      const keep = select.value || saved[side] || '';
      const group = (label, kind) => { const node = document.createElement('optgroup'); node.label = label; sources.filter(item => item.kind === kind).forEach(item => node.append(new Option(item.name, item.name))); return node; };
      select.replaceChildren(new Option('Escolha a câmera', ''), group('Fontes', 'fonte'), group('Cenas', 'cena'));
      select.value = sources.some(item => item.name === keep) ? keep : '';
    });
    state();
  }
  function state() {
    const on = online();
    $('#splitObs').classList.toggle('is-offline', !on);
    const live = on && program === SCENE;
    $('#splitAir').textContent = live ? 'NO AR' : on ? 'Fora do ar' : 'OBS desconectado';
    $('#splitAir').classList.toggle('on', live);
    $('#splitBack').disabled = !live;
  }
  // Moldura: uma fonte só da tela dividida (link de uma arte), por cima das câmeras.
  async function artSource() {
    const arts = window.PlacarSceneArts;
    const current = (control.getState().artLinks || []).find(item => item.id === LINK_ID);
    const wanted = current || { id: LINK_ID, so: ['dividida'], theme: 'sportv', base: '', game: '', background: '', pos: 'full', scale: 100, sound: false };
    const ready = arts.saveLink(wanted);
    const { name } = await arts.createSource(ready, SCENE);
    // A moldura não sai também na cena inteira do placar (senão taparia o jogo na volta).
    arts.takeEverywhere('dividida');
    return name;
  }
  async function arrange() {
    const picked = choice();
    const wrong = problem(picked.left, picked.right);
    if (wrong) throw new Error(wrong);
    const { scenes = [] } = await request('GetSceneList');
    if (!scenes.some(scene => scene.sceneName === SCENE)) await request('CreateScene', { sceneName: SCENE });
    const video = await request('GetVideoSettings').catch(() => ({}));
    const canvas = { w: Number(video.baseWidth) || 1920, h: Number(video.baseHeight) || 1080 };
    const read = async () => (await request('GetSceneItemList', { sceneName: SCENE })).sceneItems || [];
    const art = await artSource();
    let items = await read();
    const todo = plan(items, picked, saved.placed || [], art);
    for (const name of todo.create) await request('CreateSceneItem', { sceneName: SCENE, sourceName: name, sceneItemEnabled: true });
    items = await read();
    const idOf = name => (items.find(item => item.sourceName === name) || {}).sceneItemId;
    // Primeiro as novas aparecem no lugar; só depois as antigas somem (a janela não fica vazia no ar).
    for (const side of ['left', 'right']) await request('SetSceneItemTransform', { sceneName: SCENE, sceneItemId: idOf(picked[side]), sceneItemTransform: window.PlacarObsSceneRules.transformFor(WINDOWS[side], canvas) });
    for (const name of todo.show) await request('SetSceneItemEnabled', { sceneName: SCENE, sceneItemId: idOf(name), sceneItemEnabled: true });
    for (const name of todo.hide) await request('SetSceneItemEnabled', { sceneName: SCENE, sceneItemId: idOf(name), sceneItemEnabled: false });
    if (items.length > 1 && items[items.length - 1].sourceName !== art) await request('SetSceneItemIndex', { sceneName: SCENE, sceneItemId: idOf(art), sceneItemIndex: items.length - 1 });
    save({ ...picked, placed: [...new Set([...(saved.placed || []), picked.left, picked.right])] });
  }
  const showFrame = () => control.queuePatch({ visual: { splitShow: { id: Date.now(), action: 'show', leftPlace: $('#splitLeftPlace').value.trim(), leftName: $('#splitLeftName').value.trim(), rightPlace: $('#splitRightPlace').value.trim(), rightName: $('#splitRightName').value.trim(), seconds: 15, fixed: true } } });
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  let busy = false;
  const run = (selector, work) => $(selector).addEventListener('click', async () => {
    if (!online()) { toast('Conecte o OBS primeiro (página OBS).', true); return; }
    if (busy) return;
    busy = true;
    try { await work(); } catch (error) { toast(error.message, true); } finally { busy = false; await readSources().catch(() => {}); }
  });
  run('#splitBuild', async () => { await arrange(); toast(`Cena "${SCENE}" pronta no OBS.`); });
  run('#splitTake', async () => {
    const current = await request('GetCurrentProgramScene');
    const now = text(current.currentProgramSceneName || current.sceneName);
    await arrange();
    showFrame();
    if (now !== SCENE) {
      back = now;
      await pause(600);
      await request('SetCurrentProgramScene', { sceneName: SCENE });
    }
    toast('Tela dividida no ar.');
  });
  run('#splitBack', async () => {
    const target = back || (window.PlacarMesa && window.PlacarMesa.nextScene ? window.PlacarMesa.nextScene() : '');
    if (!target || target === SCENE) throw new Error('Não sei qual era a cena de antes: troque pela Mesa.');
    await request('SetCurrentProgramScene', { sceneName: target });
    await pause(900);
    control.queuePatch({ visual: { splitShow: { id: Date.now(), action: 'hide' } } });
    toast(`De volta: ${target}.`);
  });
  run('#splitSwap', async () => {
    const { left, right } = choice();
    $('#splitLeftSource').value = right;
    $('#splitRightSource').value = left;
    [['#splitLeftPlace', '#splitRightPlace'], ['#splitLeftName', '#splitRightName']].forEach(([a, b]) => { [$(a).value, $(b).value] = [$(b).value, $(a).value]; });
    if (program === SCENE) { await arrange(); showFrame(); }
  });
  // Trocar a câmera com a tela no ar: entra na hora.
  ['#splitLeftSource', '#splitRightSource'].forEach(selector => $(selector).addEventListener('change', async event => {
    event.target.blur();
    save(choice());
    if (!online() || busy || program !== SCENE) return;
    busy = true;
    try { await arrange(); toast('Câmera trocada.'); } catch (error) { toast(error.message, true); } finally { busy = false; }
  }));
  // O mesmo cartão aparece no Ao vivo e na Mesa (aba Direção): muda de lugar com a página (um só, com os mesmos campos).
  const card = $('#splitObs').closest('[data-live-art]');
  const home = document.createComment('tela dividida');
  card.before(home);
  function place() {
    const mesa = document.body.dataset.mesaTab === 'direction';
    const slot = $('#mesaSplit');
    if (mesa && card.parentNode !== slot) { slot.append(card); card.classList.remove('is-tab-hidden'); }
    if (!mesa && card.parentNode === slot) { home.after(card); card.classList.toggle('is-tab-hidden', !window.PlacarLiveTabs || window.PlacarLiveTabs.current() !== 'split'); }
  }
  new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['data-active-page', 'data-mesa-tab'] });
  place();

  // Prévia de cada câmera, 1 foto a cada 1,5 s, só com o cartão à vista.
  async function photos() {
    if (online() && ['live', 'mesa'].includes(document.body.dataset.activePage) && !document.hidden && !card.classList.contains('is-tab-hidden')) {
      await readSources().catch(() => {});
      for (const [selector, name] of [['#splitLeftPhoto', choice().left], ['#splitRightPhoto', choice().right]]) {
        const image = $(selector);
        if (!name) { image.removeAttribute('src'); continue; }
        try { image.src = (await request('GetSourceScreenshot', { sourceName: name, imageFormat: 'jpg', imageWidth: 400, imageCompressionQuality: 60 })).imageData; } catch { image.removeAttribute('src'); }
      }
    } else state();
    setTimeout(photos, 1500);
  }
  photos();
})();
