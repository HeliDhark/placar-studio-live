(function () {
  'use strict';

  // Página OBS (mockup aprovado em 2026-11-30: imagens-sportv/mockups/sportv-painel-obs.png): conferência do que o OBS
  // precisa, montagem da cena da live (nada do que já existe é apagado), visual SporTV do alerta do LivePix por CSS,
  // modelos de recorte e troca de cena. Usa a ligação da página (obs-remover.js).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const ALERT = { w: 860, h: 240 };
  // Retângulos (1920 × 1080) → transformação da fonte no canvas do OBS: preenche a janela e corta a sobra.
  function transformFor(rect, canvas = { w: 1920, h: 1080 }) {
    const kx = canvas.w / 1920;
    const ky = canvas.h / 1080;
    return { positionX: rect.x * kx, positionY: rect.y * ky, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0, boundsWidth: rect.w * kx, boundsHeight: rect.h * ky, cropToBounds: true };
  }
  // Fontes da cena, de baixo para cima: captura, câmera, placar e alerta.
  function scenePlan(layout, names, canvas) {
    const full = { x: 0, y: 0, w: 1920, h: 1080 };
    const alert = { x: layout.alert[0] - 20, y: layout.alert[1] - 20, ...ALERT };
    return [
      { role: 'capture', name: layout.capture ? text(names.capture) : '', rect: layout.capture },
      { role: 'camera', name: text(names.camera), rect: layout.camera },
      { role: 'board', name: text(names.board), rect: full },
      { role: 'alert', name: text(names.alert), rect: alert }
    ].filter(item => item.name && item.rect).map(item => ({ role: item.role, name: item.name, transform: transformFor(item.rect, canvas) }));
  }
  // Endereço de uma fonte do placar: { place: computador e porta, visual }. localhost e 127.0.0.1 são o mesmo lugar.
  function boardAddress(value) {
    const match = text(value).match(/^https?:\/\/([^/]+)\/overlay\.html(?:\?([^#]*))?/i);
    if (!match) return null;
    const params = (match[2] || '').split('&').map(part => part.split('='));
    // Link de uma arte só não é a cena inteira.
    if (params.some(([key]) => key === 'link')) return null;
    const visual = params.find(([key]) => key === 'visual');
    return { place: match[1].toLowerCase().replace(/^(localhost|\[::1\])(?=:|$)/, '127.0.0.1'), visual: visual ? decodeURIComponent(visual[1] || '') : '' };
  }
  // Endereço de um link de arte: { place, link }.
  function linkAddress(value) {
    const match = text(value).match(/^https?:\/\/([^/]+)\/overlay\.html\?(?:[^#]*&)?link=([^&#]+)/i);
    return match ? { place: match[1].toLowerCase().replace(/^(localhost|\[::1\])(?=:|$)/, '127.0.0.1'), link: decodeURIComponent(match[2]) } : null;
  }
  // A fonte de navegador é o placar desta cena, neste computador?
  function isBoardUrl(url, boardUrl) {
    const [a, b] = [boardAddress(url), boardAddress(boardUrl)];
    return Boolean(a && b && a.place === b.place && a.visual === b.visual);
  }
  // Recortes guardados como modelo: em fração da foto, para valer em fontes de outro tamanho.
  const cutsToModel = (cuts, size) => cuts.map(cut => ({ x: cut.x / size.w, y: cut.y / size.h, w: cut.w / size.w, h: cut.h / size.h, dx: cut.dx / size.w, dy: cut.dy / size.h, radius: cut.radius, soft: cut.soft, mode: cut.mode }));
  const modelToCuts = (model, size) => model.map(cut => ({ x: Math.round(cut.x * size.w), y: Math.round(cut.y * size.h), w: Math.round(cut.w * size.w), h: Math.round(cut.h * size.h), dx: Math.round(cut.dx * size.w), dy: Math.round(cut.dy * size.h), radius: cut.radius, soft: cut.soft, mode: cut.mode }));

  // CSS do alerta do LivePix (modelo com o quadro do Pix à esquerda; visto em 2026-11-30). Pelos lugares das peças, não
  // pelos nomes delas, que o LivePix gera de novo a cada cor. fonts: {titulo, nome, texto} em data: (ou vazio).
  function livepixCss({ home = '#2dfcff', away = '#3c32e6', fonts = {} } = {}) {
    const face = (name, src) => (src ? `@font-face{font-family:'${name}';src:url(${src}) format('opentype');font-weight:700}\n` : '');
    const card = '#app>div>div>div>div[color]';
    return `/* Alerta do LivePix no desenho do SporTV (Placar Studio Live) */
${face('SptvT', fonts.titulo)}${face('SptvN', fonts.nome)}${face('SptvM', fonts.texto)}body{background:transparent!important;margin:0;overflow:hidden}
#app>div>div>div:has(>div[color]){width:820px!important;height:198px!important;overflow:visible!important}
${card}{position:relative!important;display:block!important;width:820px!important;height:198px!important;border:0!important;border-radius:0!important;overflow:hidden!important;background:linear-gradient(90deg,${home} 50%,${away} 50%) 0 100%/100% 8px no-repeat!important;animation:sptvAbre 1s cubic-bezier(.3,.7,.2,1) both!important}
${card}>div[color]{position:absolute!important;left:0;top:0;width:190px!important;height:190px!important;border-radius:0!important;background:#2dfcff!important;animation:none!important}
${card}>div[color] img{display:none!important}
${card}>div[color]::after{content:'PIX';color:#100c34;font:italic 700 92px/194px SptvT,Impact,sans-serif;font-style:normal}
${card}>div:not([color]){position:absolute!important;left:190px;top:0;width:630px!important;height:190px!important;padding:0!important;margin:0!important;background:linear-gradient(#3c32e6 64px,#130b44 64px)!important;animation:none!important;opacity:1!important}
${card}>div:not([color])::before{content:'NOVA DOAÇÃO';position:absolute;left:24px;top:0;color:#fff;font:700 42px/66px SptvT,Impact,sans-serif}
${card}>div:not([color])>div[color]{position:static!important;max-width:none!important;margin:0!important}
${card} span{display:block!important;box-sizing:border-box}
${card} span:nth-child(1){position:absolute!important;left:24px;top:66px;width:582px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:uppercase;color:#fff!important;font:700 52px/58px SptvN,Impact,sans-serif!important}
${card} span:nth-child(2){display:none!important}
${card} span:nth-child(3){position:absolute!important;right:24px;top:0;color:#2dfcff!important;font:700 46px/66px SptvN,Impact,sans-serif!important;white-space:nowrap}
${card} p{position:absolute!important;left:24px;top:125px;width:582px!important;max-height:62px!important;margin:0!important;color:#e9e6fa!important;font:700 29px/31px SptvM,Arial,sans-serif!important;overflow:hidden;display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical}
@keyframes sptvAbre{0%{clip-path:inset(0 100% 0 0)}30%,42%{clip-path:inset(0 76.8% 0 0)}100%{clip-path:inset(0)}}
`;
  }

  // Fonte só da vinheta, deste painel (localhost = 127.0.0.1).
  function isVinhetaUrl(value, wanted) {
    const pick = url => { const match = text(url).match(/^https?:\/\/([^/]+)\/vinheta\.html/i); return match ? match[1].toLowerCase().replace(/^(localhost|\[::1\])(?=:|$)/, '127.0.0.1') : ''; };
    return Boolean(pick(value)) && pick(value) === pick(wanted);
  }

  window.PlacarObsSceneRules = { linkAddress, isVinhetaUrl, transformFor, scenePlan, boardAddress, isBoardUrl, cutsToModel, modelToCuts, livepixCss, ALERT };
  if (typeof document === 'undefined' || !document.getElementById('obsRemoverPage')) return;

  // ---- Página ----
  const $ = selector => document.querySelector(selector);
  const control = window.PlacarControl;
  const STORE = 'placar.obsScene';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
  const save = patch => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(saved, patch))); } catch {} };
  const link = () => window.PlacarObsLink;
  const request = (type, data) => link().request(type, data);
  const toast = (message, bad) => control.toast(message, bad);
  // Botão que fala com o OBS: erro vira aviso na tela.
  const action = (selector, run) => $(selector).addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!link() || !link().connected()) { toast('Conecte o OBS primeiro.', true); return; }
    button.disabled = true;
    try { await run(); } catch (error) { toast(error.message, true); } finally { button.disabled = false; }
  });
  function fill(select, names, empty, keep) {
    select.replaceChildren(new Option(empty, ''), ...names.map(name => new Option(name, name)));
    select.value = names.includes(keep) ? keep : '';
  }
  const visual = () => control.activeVisual();
  const liveRules = () => window.PlacarSportvLiveRules;

  let inputs = [];
  let browsers = []; // { name, url }
  let boardName = '';
  async function readObs() {
    const [{ inputs: list = [] }, { scenes = [] }] = await Promise.all([request('GetInputList'), request('GetSceneList')]);
    inputs = list;
    const names = list.map(item => item.inputName).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    browsers = await Promise.all(list.filter(item => /^browser_source/.test(item.unversionedInputKind || item.inputKind || '')).map(async item => {
      const reply = await request('GetInputSettings', { inputName: item.inputName }).catch(() => ({}));
      return { name: item.inputName, url: text((reply.inputSettings || {}).url) };
    }));
    const boards = browsers.filter(item => boardAddress(item.url));
    const found = boards.filter(item => isBoardUrl(item.url, control.activeOverlayUrl()));
    fill($('#obsBoard'), boards.map(item => item.name), found.length > 1 ? 'Automática (há mais de uma: escolha)' : 'Automática', saved.board);
    boardName = $('#obsBoard').value || (found[0] ? found[0].name : '');
    const livepix = browsers.find(item => /widget\.livepix\.gg/.test(item.url));
    fill($('#obsCamera'), names, 'Não usar', saved.camera);
    fill($('#obsCapture'), names, 'Não usar', saved.capture);
    fill($('#obsLivepix'), browsers.map(item => item.name), 'Não usar', saved.livepix || (livepix && livepix.name));
    fill($('#obsWipeScene'), scenes.map(scene => scene.sceneName).reverse(), 'Escolha a cena', saved.wipeScene);
    return scenes;
  }

  function line(tone, title, note) {
    const row = document.createElement('div');
    row.className = `obs-check is-${tone}`;
    const b = document.createElement('b');
    b.textContent = title;
    const span = document.createElement('span');
    span.textContent = note;
    row.append(document.createElement('i'), b, span);
    return row;
  }
  async function check() {
    const scenes = await readObs();
    const [filters, kinds, transitions, current] = await Promise.all([
      request('GetSourceFilterKindList').catch(() => ({})), request('GetInputKindList', { unversioned: true }).catch(() => ({})),
      request('GetSceneTransitionList').catch(() => ({})), request('GetCurrentSceneTransition').catch(() => ({}))
    ]);
    const program = await request('GetCurrentProgramScene').catch(() => ({}));
    const scene = text(program.currentProgramSceneName || program.sceneName);
    const items = scene ? ((await request('GetSceneItemList', { sceneName: scene }).catch(() => ({}))).sceneItems || []) : [];
    const list = (transitions.transitions || []).map(item => item.transitionName);
    const rows = [];
    const has = (filters.sourceFilterKinds || []).includes('shader_filter');
    rows.push(line(has ? 'ok' : 'no', 'obs-shaderfilter', has ? 'instalado' : 'não instalado'));
    const web = (kinds.inputKinds || []).includes('browser_source');
    rows.push(line(web ? 'ok' : 'no', 'Navegador (Browser Source)', web ? 'ok' : 'não encontrado'));
    [['SporTV ida', 'sportv-transicao-ida-2.webm'], ['SporTV volta', 'sportv-transicao-volta-2.webm']].forEach(([name, file]) => {
      // O OBS só mostra o arquivo da transição que está escolhida agora.
      const mine = text(current.transitionName) === name ? text((current.transitionSettings || {}).path) : '';
      if (!list.includes(name)) rows.push(line('no', `Transição "${name}"`, 'falta criar (Stinger)'));
      else if (mine) rows.push(line(mine.endsWith(file) ? 'ok' : 'wait', `Transição "${name}"`, mine.endsWith(file) ? 'criada, arquivo certo' : `troque para ${file}`));
      else rows.push(line('ok', `Transição "${name}"`, `criada; confira o arquivo ${file}`));
    });
    const inScene = boardName && items.some(item => item.sourceName === boardName);
    rows.push(line(inScene ? 'ok' : boardName ? 'wait' : 'no', 'Fonte do placar', inScene ? `${boardName}, na cena no ar` : boardName ? `${boardName}, fora da cena no ar` : 'ainda não existe'));
    rows.push(line('ok', 'Cena no ar', scene || '—'));
    $('#obsChecks').replaceChildren(...rows);
    return scenes;
  }

  // Monta a cena: cria o que falta (cena, fonte do placar, itens) e arruma lugares e ordem; não apaga nada.
  async function build(create) {
    const name = text($('#obsSceneName').value) || 'Live SporTV';
    const key = $('#obsLayout').value;
    const layout = liveRules().LAYOUTS[key];
    const scenes = await readObs();
    const choice = { camera: $('#obsCamera').value, capture: $('#obsCapture').value, alert: $('#obsLivepix').value };
    save({ sceneName: name, camera: choice.camera, capture: choice.capture, livepix: choice.alert });
    if (!scenes.some(scene => scene.sceneName === name)) {
      if (!create) throw new Error(`A cena "${name}" não existe no OBS. Use "Montar no OBS".`);
      await request('CreateScene', { sceneName: name });
    }
    const video = await request('GetVideoSettings').catch(() => ({}));
    const canvas = { w: Number(video.baseWidth) || 1920, h: Number(video.baseHeight) || 1080 };
    if (!boardName && create) {
      const taken = new Set(inputs.map(item => item.inputName));
      boardName = 'Placar SporTV';
      for (let n = 2; taken.has(boardName); n += 1) boardName = `Placar SporTV ${n}`;
      await request('CreateInput', { sceneName: name, inputName: boardName, inputKind: 'browser_source', inputSettings: { url: control.activeOverlayUrl(), width: 1920, height: 1080, fps: 60, fps_custom: true, reroute_audio: false }, sceneItemEnabled: true });
      await soundByObs(boardName);
    }
    const plan = scenePlan(layout, { ...choice, board: boardName }, canvas);
    let items = (await request('GetSceneItemList', { sceneName: name })).sceneItems || [];
    const missing = [];
    for (const part of plan) {
      let item = items.find(entry => entry.sourceName === part.name);
      if (!item && !create) { missing.push(part.name); continue; }
      const sceneItemId = item ? item.sceneItemId : (await request('CreateSceneItem', { sceneName: name, sourceName: part.name, sceneItemEnabled: true })).sceneItemId;
      await request('SetSceneItemTransform', { sceneName: name, sceneItemId, sceneItemTransform: part.transform });
      if (!item) items = (await request('GetSceneItemList', { sceneName: name })).sceneItems || [];
      // Uma de cada vez para o topo: no fim ficam captura, câmera, placar e alerta, nessa ordem.
      await request('SetSceneItemIndex', { sceneName: name, sceneItemId, sceneItemIndex: items.length - 1 });
    }
    // A cena do placar passa a usar a mesma montagem.
    control.patchActiveVisual(item => {
      item.modules.liveScene = { ...(item.modules.liveScene || {}), layout: key };
      ['field', 'qr', 'chat'].forEach(part => { if (create) item.modules.liveScene[part] = { ...(item.modules.liveScene[part] || {}), enabled: true }; });
      if (create) item.modules.fixedLineup = { x: 0, y: 0, scale: 1, sides: 'both', ...(item.modules.fixedLineup || {}), enabled: true };
    });
    await check();
    toast(missing.length ? `Posições arrumadas. Não estão na cena: ${missing.join(', ')}.` : `Cena "${name}" pronta no OBS.`);
  }

  // ---- Alerta do LivePix ----
  const fontData = async file => {
    const blob = await (await fetch(`fonts/${file}`)).blob();
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
  };
  async function currentCss() {
    const [titulo, nome, texto] = await Promise.all(['sportv-galeana-condensed-blackit.otf', 'sportv-galeana-condensed-black.otf', 'sportv-galeana-condensed-regularit.otf'].map(fontData));
    const teams = (control.activeGame() || {}).teams || {};
    const color = (side, fallback) => (/^#[0-9a-f]{6}$/i.test(text((teams[side] || {}).primary)) ? teams[side].primary : fallback);
    return livepixCss({ home: color('home', '#2dfcff'), away: color('away', '#3c32e6'), fonts: { titulo, nome, texto } });
  }
  action('#livepixApply', async () => {
    const inputName = $('#obsLivepix').value;
    if (!inputName) throw new Error('Escolha a fonte do LivePix.');
    const { inputSettings = {} } = await request('GetInputSettings', { inputName });
    const before = { ...(saved.livepixBefore || {}) };
    if (!/Placar Studio Live/.test(text(inputSettings.css))) before[inputName] = { css: text(inputSettings.css), width: inputSettings.width || 800, height: inputSettings.height || 600 };
    save({ livepix: inputName, livepixBefore: before });
    await request('SetInputSettings', { inputName, inputSettings: { css: await currentCss(), width: ALERT.w, height: ALERT.h }, overlay: true });
    toast('Visual SporTV aplicado. Mande um alerta de teste pelo LivePix.');
  });
  action('#livepixRestore', async () => {
    const inputName = $('#obsLivepix').value;
    const before = (saved.livepixBefore || {})[inputName];
    if (!before) throw new Error('Não há visual anterior guardado dessa fonte.');
    await request('SetInputSettings', { inputName, inputSettings: before, overlay: true });
    toast('Visual anterior de volta.');
  });
  $('#livepixCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(await currentCss()); toast('CSS copiado. Cole no "CSS personalizado" da fonte do navegador (860 × 240).'); } catch (error) { toast(error.message, true); }
  });

  // ---- Som das fontes do placar ----
  // O som passa pelo OBS (senão não entra na gravação quando o áudio do computador não é capturado). Sem captura do áudio
  // do computador, o OBS também toca nos fones, porque o som deixa de sair direto do navegador.
  async function soundByObs(inputName) {
    await request('SetInputSettings', { inputName, inputSettings: { reroute_audio: true }, overlay: true });
    const { inputs: list = [] } = await request('GetInputList');
    const desktop = list.filter(item => /^wasapi_output_capture/.test(item.unversionedInputKind || item.inputKind || ''));
    let captured = false;
    for (const item of desktop) if (!((await request('GetInputMute', { inputName: item.inputName }).catch(() => ({}))).inputMuted)) captured = true;
    if (!captured) await request('SetInputAudioMonitorType', { inputName, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' }).catch(() => {});
  }

  // ---- Vídeo da próxima cena parado até a vinheta acabar ----
  // Vídeos (arquivo e VLC) ligados na cena de destino e que não estão na cena no ar: os da cena no ar não são mexidos.
  async function heldMedia(sceneName) {
    const current = await request('GetCurrentProgramScene');
    const [target, shown] = await Promise.all([visibleSources(sceneName), visibleSources(text(current.currentProgramSceneName || current.sceneName))]);
    const { inputs: list = [] } = await request('GetInputList');
    const media = new Set(list.filter(item => /^(ffmpeg_source|vlc_source)/.test(item.unversionedInputKind || item.inputKind || '')).map(item => item.inputName));
    return [...new Set(target)].filter(name => media.has(name) && !shown.includes(name));
  }
  const mediaAction = (names, action) => Promise.all(names.map(inputName => request('TriggerMediaInputAction', { inputName, mediaAction: `OBS_WEBSOCKET_MEDIA_INPUT_ACTION_${action}` }).catch(() => {})));

  // ---- Vinheta numa fonte própria ----
  // Cria "Vinheta SporTV" (uma vez) e põe por cima das cenas pedidas; nada do que já existe é mexido ou apagado.
  const VINHETA_NAME = 'Vinheta SporTV';
  async function ensureVinheta(scenes) {
    const url = `${new URL(control.activeOverlayUrl()).origin}/vinheta.html`;
    const { inputs: list = [] } = await request('GetInputList', { inputKind: 'browser_source' });
    let name = '';
    let soundDone = false;
    for (const item of list) {
      const settings = (await request('GetInputSettings', { inputName: item.inputName })).inputSettings || {};
      if (isVinhetaUrl(settings.url, url)) { name = item.inputName; if (settings.reroute_audio !== true) await soundByObs(name); break; }
    }
    const video = await request('GetVideoSettings').catch(() => ({}));
    const transform = { positionX: 0, positionY: 0, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0, boundsWidth: Number(video.baseWidth) || 1920, boundsHeight: Number(video.baseHeight) || 1080 };
    for (const sceneName of [...new Set(scenes.filter(Boolean))]) {
      let items = (await request('GetSceneItemList', { sceneName })).sceneItems || [];
      let item = name && items.find(entry => entry.sourceName === name);
      if (!item) {
        let sceneItemId;
        if (!name) {
          const taken = new Set((await request('GetInputList')).inputs.map(entry => entry.inputName));
          name = VINHETA_NAME;
          for (let n = 2; taken.has(name); n += 1) name = `${VINHETA_NAME} ${n}`;
          ({ sceneItemId } = await request('CreateInput', { sceneName, inputName: name, inputKind: 'browser_source', inputSettings: { url, width: 1920, height: 1080, fps: 60, fps_custom: true, reroute_audio: false, shutdown: false, restart_when_active: false }, sceneItemEnabled: true }));
        } else ({ sceneItemId } = await request('CreateSceneItem', { sceneName, sourceName: name, sceneItemEnabled: true }));
        if (!items.some(entry => entry.sourceName === name) && !soundDone) { soundDone = true; await soundByObs(name); }
        await request('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform: transform });
        items = (await request('GetSceneItemList', { sceneName })).sceneItems || [];
        item = items.find(entry => entry.sceneItemId === sceneItemId) || { sceneItemId };
      } else if (item.sceneItemEnabled === false) await request('SetSceneItemEnabled', { sceneName, sceneItemId: item.sceneItemId, sceneItemEnabled: true });
      if (items.length > 1 && items[items.length - 1] && items[items.length - 1].sceneItemId !== item.sceneItemId) await request('SetSceneItemIndex', { sceneName, sceneItemId: item.sceneItemId, sceneItemIndex: items.length - 1 });
    }
    // A fonte acabou de ser criada ou estava parada: espera ela dar sinal de vida.
    for (let i = 0; i < 40; i += 1) {
      const { alive } = await (await fetch('/api/vinheta', { cache: 'no-store' })).json();
      if (alive) return name;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error(`A fonte "${name}" do OBS não abriu. Confira se ela aparece na cena.`);
  }

  // ---- Modelos de recorte ----
  const models = () => saved.models || {};
  function renderModels(keep) {
    fill($('#obsModels'), Object.keys(models()).sort((a, b) => a.localeCompare(b, 'pt-BR')), 'Modelos salvos', keep);
  }
  action('#obsModelSave', async () => {
    const { cuts, photo } = link().cuts();
    if (!cuts.length || !photo) throw new Error('Marque ao menos um recorte na foto.');
    const name = text($('#obsModelName').value);
    if (!name) throw new Error('Dê um nome ao modelo.');
    save({ models: { ...models(), [name]: cutsToModel(cuts, photo) } });
    renderModels(name);
    toast(`Modelo "${name}" salvo.`);
  });
  action('#obsModelApply', async () => {
    const model = models()[$('#obsModels').value];
    const { photo } = link().cuts();
    if (!model) throw new Error('Escolha um modelo.');
    if (!photo) throw new Error('Escolha a fonte e tire uma foto primeiro.');
    const list = modelToCuts(model, photo);
    let done = 0;
    for (const cut of list) { try { await link().addCut(cut); done += 1; } catch (error) { throw new Error(`${done} de ${list.length} recortes aplicados: ${error.message}`); } }
    toast('Modelo aplicado na fonte.');
  });
  $('#obsModelDelete').addEventListener('click', () => {
    const name = $('#obsModels').value;
    if (!name || !confirm(`Excluir o modelo "${name}"? Os recortes que já estão no OBS continuam.`)) return;
    const left = { ...models() };
    delete left[name];
    save({ models: left });
    renderModels('');
  });

  // ---- Troca de cena ----
  async function wipe(transitionName, sceneName) {
    if (!sceneName) throw new Error('Escolha a cena de destino.');
    await request('SetCurrentSceneTransition', { transitionName }).catch(() => { throw new Error(`Crie no OBS a transição "${transitionName}".`); });
    await request('SetCurrentProgramScene', { sceneName });
  }
  $('#obsWipeScene').addEventListener('change', event => save({ wipeScene: event.target.value }));
  action('#obsWipeCyan', () => wipe('SporTV ida', $('#obsWipeScene').value));
  action('#obsWipePurple', () => wipe('SporTV volta', $('#obsWipeScene').value));
  action('#obsVinhetaGo', async () => {
    const sceneName = $('#obsWipeScene').value;
    if (!sceneName) throw new Error('Escolha a cena de destino.');
    // O mesmo botão da aba Estatísticas (vinheta no ar e corte escondido no meio dela).
    const target = $('#obsSceneTarget');
    if (![...target.options].some(option => option.value === sceneName)) target.add(new Option(sceneName, sceneName));
    target.value = sceneName;
    $('#vinhetaKind').value = $('#obsVinhetaKind').value;
    $('#vinhetaShowButton').click();
  });

  // ---- Ligações ----
  action('#obsCheck', check);
  action('#obsBuild', () => build(true));
  action('#obsArrange', () => build(false));
  action('#obsBuildGo', () => wipe('SporTV ida', text($('#obsSceneName').value) || 'Live SporTV'));
  $('#obsSceneName').value = saved.sceneName || 'Live SporTV';
  $('#obsCamera').addEventListener('change', event => save({ camera: event.target.value }));
  $('#obsCapture').addEventListener('change', event => save({ capture: event.target.value }));
  $('#obsLivepix').addEventListener('change', event => save({ livepix: event.target.value }));
  // A montagem no OBS fica em Cenas do OBS: segue a montagem da cena em edição.
  const followScene = () => {
    const live = ((visual() || {}).modules || {}).liveScene || {};
    if (liveRules().layoutOf(live)) $('#obsLayout').value = live.layout;
    $('#obsSceneWarning').hidden = (window.PlacarBoardModel ? window.PlacarBoardModel.boardModel(control.getState()) : (((visual() || {}).modules || {}).scoreboard || {}).template) === 'sportv';
  };
  document.querySelectorAll('[data-page-target="scenes"]').forEach(button => button.addEventListener('click', followScene));
  ['#liveSceneLayout', '#visualScoreboardTemplate'].forEach(selector => $(selector).addEventListener('change', () => setTimeout(followScene, 300)));
  renderModels('');
  $('#obsBoard').addEventListener('change', event => save({ board: event.target.value }));

  // Cenas do placar que o OBS está mostrando (a cena no ar, os grupos e as cenas dentro dela). null = não sabemos.
  let program = null;
  let reading = false;
  let again = false;
  async function visibleSources(sceneName, depth = 0, group = false) {
    const { sceneItems = [] } = await request(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName });
    const names = [];
    for (const item of sceneItems.filter(entry => entry.sceneItemEnabled !== false)) {
      names.push(item.sourceName);
      if (depth < 4 && (item.isGroup || item.sourceType === 'OBS_SOURCE_TYPE_SCENE')) names.push(...await visibleSources(item.sourceName, depth + 1, Boolean(item.isGroup)));
    }
    return names;
  }
  async function readProgram() {
    if (reading) { again = true; return; }
    if (!link().connected()) { program = null; return; }
    reading = true;
    try {
      const current = await request('GetCurrentProgramScene');
      const names = new Set(await visibleSources(text(current.currentProgramSceneName || current.sceneName)));
      const { place } = boardAddress(control.activeOverlayUrl()) || {};
      const { inputs: list = [] } = await request('GetInputList', { inputKind: 'browser_source' });
      const ids = [];
      for (const item of list.filter(entry => names.has(entry.inputName))) {
        const url = ((await request('GetInputSettings', { inputName: item.inputName })).inputSettings || {}).url;
        const arts = window.PlacarArts;
        const current = control.getState();
        const asLink = linkAddress(url);
        if (asLink && asLink.place === place) {
          const found = (current.artLinks || []).find(entry => entry.id === asLink.link);
          const base = found && found.so.includes('placar') ? arts.baseOf(current, found) : null;
          if (base) ids.push(base.id);
          continue;
        }
        const address = boardAddress(url);
        // Sem "visual" no endereço, o overlay usa a primeira cena.
        if (address && address.place === place) {
          const shown = window.Placar.visualItems(current).find(entry => !address.visual || entry.id === address.visual);
          if (shown && arts.sceneHas(shown, 'placar')) ids.push(shown.id);
        }
      }
      program = ids;
    } catch { program = null; } finally {
      reading = false;
      if (again) { again = false; readProgram(); }
    }
  }
  setInterval(readProgram, 5000);

  window.PlacarObsScene = {
    program: () => (link().connected() ? program : null),
    ensureVinheta,
    soundByObs,
    heldMedia,
    mediaAction,
    changed: type => { if (['CurrentProgramSceneChanged', 'SceneItemEnableStateChanged', 'SceneItemCreated', 'SceneItemRemoved'].includes(type)) readProgram(); },
    connected: () => { readProgram(); return check().catch(error => toast(error.message, true)); }
  };
})();
