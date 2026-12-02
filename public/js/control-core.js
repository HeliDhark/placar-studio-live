(function () {
  'use strict';

  const { api, assignPath, readPath, fileToDataUrl, clockSeconds, formatClock, isTimedPeriod, displayClockSeconds, showPeriodLabel, parseClock, periods, gameItems, resolveGame, visualItems, resolveVisual } = window.Placar;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const pageMeta = {
    mesa: ['Mesa', 'Próxima cena, cena no ar, artes, áudio e replay numa tela só.'],
    live: ['Ao vivo', 'Tudo que você mexe durante a transmissão, numa tela só.'],
    prepare: ['Preparar jogo', 'Fonte, times, competição e escalação, passo a passo.'],
    scenes: ['Cenas do OBS', 'Saídas do OBS e toda a aparência de cada cena.'],
    library: ['Banco esportivo', 'Cadastros reutilizáveis de competições, equipes e profissionais.'],
    obsremove: ['OBS', 'Conexão, conferência, uso pelo link de fora e cobrir o placar da emissora.'],
    settings: ['Ajustes', 'Controle remoto, alimentadores e backup.']
  };

  let state;
  let lastRevision = -1;
  let pollBusy = false;
  let saveBusy = false;
  let saveCount = 0;
  const pending = [];
  let pendingTimer = 0;
  let toastTimer = 0;
  let lastGameOptionsToken = '';
  // Cada área do painel (Ao vivo, Preparar, Cenas, Ajustes) se registra aqui a partir do seu próprio arquivo.
  const areas = [];

  function registerArea(name, area) {
    areas.push({ name, ...area });
  }

  function safeObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  const queue = window.PlacarPatchQueue;
  const { deepMerge } = queue;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function activeGame() {
    return resolveGame(state, state && state.games && state.games.activeId);
  }

  // Estado que chegou do servidor, com o que ainda está na fila por cima (nada do que foi pedido some da tela).
  function adoptState(next) {
    state = next;
    lastRevision = Number(state.revision) || 0;
    for (const entry of pending) queue.apply(state, entry.patch);
  }

  function toast(message, error = false) {
    if (capturing) { if (error) capturing.message = message; return; }
    const element = $('#toast');
    element.textContent = message;
    element.classList.toggle('error', error);
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
  }

  function setSaveStatus(label, type = '') {
    const element = $('#saveState');
    element.textContent = label;
    element.className = `save-state ${type}`.trim();
  }

  // Captura: roda uma ação e devolve o pedido dela em vez de mandar (a Mesa guarda artes assim).
  let capturing = null;
  function capture(run) {
    capturing = { patch: null, message: '' };
    const box = capturing;
    try { run(); } finally { capturing = null; }
    return box;
  }

  function queuePatch(patch, delay = 0) {
    if (!state) return;
    if (capturing) { capturing.patch = deepMerge(capturing.patch || {}, clone(patch)); return; }
    // O aviso vem depois do "no ar" do botão, por cima dele.
    const warning = window.PlacarRules.missingOutput(state, patch);
    if (warning) setTimeout(() => toast(warning, true), 0);
    patch = queue.routeGames(patch, gameItems(state), activeGame().id);
    const wire = queue.competitionRequest(state, patch);
    const guarded = wire !== patch;
    const last = pending.at(-1);
    const roundOnly = item => Boolean(item && item.roundGuard && !item.competitionChanges && !item.catalogTeamIds);
    if (!guarded && last && !last.guarded) {
      last.patch = queue.combine(last.patch, patch);
      last.wire = last.patch;
    } else if (roundOnly(wire) && last && roundOnly(last.wire)) {
      const mergedGuard = { ...wire.roundGuard, ...last.wire.roundGuard };
      last.patch = queue.combine(last.patch, patch);
      last.wire = { ...clone(last.patch), roundGuard: clone(mergedGuard) };
    } else {
      const local = clone(patch);
      pending.push({ patch: local, wire: guarded ? wire : local, guarded });
    }
    queue.apply(state, patch);
    renderAll(false);
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(flushPatch, delay);
  }

  async function flushPatch() {
    if (saveBusy || !pending.length) return;
    const entry = pending.shift();
    saveBusy = true;
    saveCount += 1;
    let wait = 60;
    setSaveStatus('Salvando…', 'saving');
    try {
      adoptState(await api.patch(entry.wire));
      setSaveStatus('Salvo');
      renderAll();
    } catch (error) {
      if (error.status === 409 && error.currentState) {
        adoptState(error.currentState);
        renderAll();
      } else {
        const next = pending[0];
        if (!entry.guarded && next && !next.guarded) {
          next.patch = queue.combine(entry.patch, next.patch);
          next.wire = next.patch;
        } else pending.unshift(entry);
        wait = 1000;
      }
      setSaveStatus('Erro', 'error');
      toast(error.message, true);
    } finally {
      saveBusy = false;
      if (pending.length) { clearTimeout(pendingTimer); pendingTimer = setTimeout(flushPatch, wait); }
    }
  }

  function patchPath(path, value, delay = 0) {
    const patch = {};
    assignPath(patch, path, value);
    queuePatch(patch, delay);
  }

  function inputValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'number' || input.type === 'range') {
      const value = Number(input.value);
      return Number.isFinite(value) ? value : 0;
    }
    return input.value;
  }

  function displayImage(image, source) {
    if (!image) return;
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => {
      if (source && !image.dataset.proxyRetried && /^https?:\/\//i.test(source)) {
        image.dataset.proxyRetried = 'true';
        image.src = `/api/image-proxy?url=${encodeURIComponent(source)}`;
        return;
      }
      image.style.visibility = 'hidden';
    };
    if (source) {
      delete image.dataset.proxyRetried;
      if (image.src !== source) image.src = source;
      image.style.visibility = 'visible';
    } else {
      image.removeAttribute('src');
      image.style.visibility = 'hidden';
    }
  }

  function cloneVisualItems() {
    return visualItems(state).map(item => JSON.parse(JSON.stringify(item)));
  }

  function activeVisual() {
    return resolveVisual(state, state && state.visuals && state.visuals.activeId);
  }

  // Endereço do placar para o OBS: pelo link de fora, o do computador do placar (a porta vem do servidor).
  let bridgeOrigin = 'http://127.0.0.1:4567';
  const outside = location.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (outside) fetch('/api/obs-bridge', { cache: 'no-store' }).then(reply => reply.json()).then(data => { if (/^http:\/\/127\.0\.0\.1:\d+$/.test(data.origin)) bridgeOrigin = data.origin; }).catch(() => {});
  const obsOrigin = () => (outside ? bridgeOrigin : location.origin);
  function activeOverlayUrl() {
    const visual = activeVisual();
    return `${obsOrigin()}/overlay.html?visual=${encodeURIComponent(visual ? visual.id : 'visual_1')}`;
  }

  function patchVisual(visualId, update, delay = 0) {
    const items = cloneVisualItems();
    const index = items.findIndex(item => item.id === visualId);
    if (index < 0) return;
    update(items[index]);
    queuePatch({ visuals: { items } }, delay);
  }

  function patchActiveVisual(update, delay = 0) {
    patchVisual(activeVisual().id, update, delay);
  }

  function renderGames() {
    const games = gameItems(state);
    const select = $('#activeGameSelect');
    const labels = games.map(game => {
      const scenes = window.PlacarRules.onAirScenes(state, game.id).map(visual => visual.name).join(', ');
      const abbr = side => ((game.teams || {})[side] || {}).abbr || (side === 'home' ? 'CAS' : 'VIS');
      const name = `${game.name} · ${abbr('home')} x ${abbr('away')}`;
      return scenes ? `${name} · em ${scenes}` : `${name} · sem cena`;
    });
    const token = games.map((game, index) => `${game.id}:${labels[index]}`).join('|');
    if (token !== lastGameOptionsToken) {
      select.textContent = '';
      games.forEach((game, index) => {
        const option = document.createElement('option');
        option.value = game.id;
        option.textContent = labels[index];
        select.appendChild(option);
      });
      lastGameOptionsToken = token;
    }
    select.value = activeGame().id;
    const follow = $('#gameFollowScene');
    const scenes = visualItems(state);
    const sceneToken = JSON.stringify(scenes.map(scene => [scene.id, scene.name]));
    if (follow.dataset.options !== sceneToken) {
      follow.replaceChildren(new Option('Nenhuma cena', ''), ...scenes.map(scene => new Option(scene.name, scene.id)));
      follow.dataset.options = sceneToken;
      follow.value = localStorage.getItem('placar.gameFollowScene') || '';
      if (follow.selectedIndex < 0) follow.value = '';
    }
  }

  function syncBoundControls() {
    if (!state) return;
    $$('[data-bind]').forEach(input => {
      const scope = input.dataset.bind.split('.')[0];
      const value = ['match', 'teams', 'penalties', 'lineups', 'stats', 'sofascore', 'feedSources'].includes(scope)
        ? readPath(activeGame(), input.dataset.bind)
        : readPath(state, input.dataset.bind);
      if (document.activeElement !== input) {
        if (input.type === 'checkbox') input.checked = Boolean(value);
        else input.value = value == null ? '' : value;
      }
      const output = input.parentElement && input.parentElement.querySelector('output');
      if (output) {
        const number = Number(value || 0);
        const formatted = Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
        output.textContent = input.dataset.bind === 'visual.width' ? `${formatted}px` : `${formatted}×`;
      }
    });
  }

  function renderAll(syncControls = true) {
    if (!state) return;
    renderGames();
    if (syncControls) syncBoundControls();
    if (window.PlacarCatalog) window.PlacarCatalog.render();
    areas.forEach(area => { if (area.render) area.render(syncControls); });
  }

  // A Mesa mostra, embaixo da direção, o placar ou as artes do Ao vivo (os mesmos controles, sem cópia).
  let mesaTab = 'direction';
  function openMesaTab(tab) {
    mesaTab = ['board', 'arts'].includes(tab) ? tab : 'direction';
    openPage('mesa');
  }
  // Os controles do Ao vivo estão à vista (na página dele ou na Mesa).
  const liveShown = () => document.body.dataset.activePage === 'live' || ['board', 'arts'].includes(document.body.dataset.mesaTab);

  function openPage(name) {
    $$('[data-page]').forEach(page => page.classList.toggle('active', page.dataset.page === name || (page.dataset.page === 'live' && name === 'mesa' && mesaTab !== 'direction')));
    $$('[data-page-target]').forEach(button => button.classList.toggle('active', button.dataset.pageTarget === name));
    const meta = pageMeta[name] || pageMeta.live;
    $('#pageTitle').textContent = meta[0];
    $('#pageSubtitle').textContent = meta[1];
    document.body.dataset.activePage = name;
    if (name === 'mesa') document.body.dataset.mesaTab = mesaTab;
    else delete document.body.dataset.mesaTab;
    // Trocar de página carrega ou descarrega as prévias de cada área.
    if (state) {
      areas.forEach(area => { if (area.render) area.render(false); });
    }
    $('#sidebar').classList.remove('open');
    if (name === 'library' && window.PlacarCatalog) window.PlacarCatalog.render(true);
    areas.forEach(area => { if (area.name === name && area.onOpen) area.onOpen(); });
  }

  function resizePreview() {
    $$('.overlay-preview').forEach(preview => preview.style.setProperty('--preview-scale', preview.clientWidth / 1920));
  }

  // Usado por Ajustes ao importar ou restaurar um backup.
  function replaceState(next) {
    state = next;
    lastRevision = Number(state.revision) || 0;
    renderAll();
  }

  function selectGame(gameId) {
    if (gameId === activeGame().id || !gameItems(state).some(item => item.id === gameId)) return;
    const patch = { games: { activeId: gameId } };
    const destination = $('#gameFollowScene').value;
    if (destination) {
      const items = cloneVisualItems();
      const scene = items.find(item => item.id === destination);
      if (scene?.modules?.scoreboard) {
        scene.modules.scoreboard.gameId = gameId;
        patch.visuals = { items };
      }
    }
    queuePatch(patch);
  }

  async function poll() {
    if (pollBusy || saveBusy) return;
    pollBusy = true;
    const saves = saveCount;
    try {
      const next = await api.state();
      $('#serverDot').classList.add('ok');
      $('#serverText').textContent = 'Servidor conectado';
      // Leitura feita antes de uma gravação: já está velha.
      if (saves !== saveCount) return;
      if (!state || Number(next.revision) !== lastRevision) {
        adoptState(next);
        renderAll();
      }
    } catch {
      $('#serverDot').classList.remove('ok');
      $('#serverText').textContent = 'Servidor desconectado';
    } finally { pollBusy = false; }
  }

  function bind() {
    $('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $$('[data-page-target]').forEach(button => button.addEventListener('click', () => openPage(button.dataset.pageTarget)));

    $('#gameFollowScene').addEventListener('change', event => localStorage.setItem('placar.gameFollowScene', event.target.value));
    $('#activeGameSelect').addEventListener('change', event => {
      if (PlacarControl.shared.resetLineups) PlacarControl.shared.resetLineups();
      selectGame(event.target.value);
    });
    $$('[data-bind]').forEach(input => {
      const event = input.type === 'range' || input.type === 'color' ? 'input' : 'change';
      input.addEventListener(event, () => patchPath(input.dataset.bind, inputValue(input), event === 'input' ? 90 : 0));
    });
    async function copyActiveOverlayUrl() {
      const url = activeOverlayUrl();
      try { await navigator.clipboard.writeText(url); toast('Link da cena copiado.'); }
      catch { toast(`Use ${url}`, true); }
    }

    $$('[data-image-path]').forEach(input => input.addEventListener('change', async () => {
      try {
        const value = await fileToDataUrl(input.files[0]);
        patchPath(input.dataset.imagePath, value);
        input.value = '';
      } catch (error) { toast(error.message, true); }
    }));

    $$('[data-clear-path]').forEach(button => button.addEventListener('click', () => patchPath(button.dataset.clearPath, '')));

    $('#copyOverlay').addEventListener('click', copyActiveOverlayUrl);
    PlacarControl.copyActiveOverlayUrl = copyActiveOverlayUrl;

    window.addEventListener('resize', resizePreview);
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(resizePreview);
      $$('.overlay-preview').forEach(preview => observer.observe(preview));
    }
  }

  const PlacarControl = window.PlacarControl = {
    getState: () => state,
    activeGame,
    activeVisual,
    queuePatch,
    patchPath,
    capture,
    toast,
    renderAll,
    openPage,
    openMesaTab,
    restoreMesaTab: tab => { mesaTab = tab; },
    liveShown,
    registerArea,
    patchVisual,
    resizePreview,
    selectGame,
    replaceState,
    shared: {},
    activeOverlayUrl,
    obsOrigin,
    patchActiveVisual,
    cloneVisualItems,
    inputValue,
    safeObject,
    displayImage,
    clone,
    deepMerge,
    $,
    $$
  };

  async function start() {
    bind();
    areas.forEach(area => { if (area.bind) area.bind(); });
    openPage('live');
    resizePreview();
    await poll();
    if (window.PlacarCatalog) window.PlacarCatalog.init(window.PlacarControl);
    for (const area of areas) if (area.start) await area.start();
    setInterval(poll, 600);
    setInterval(() => {
      areas.forEach(area => { if (area.tick) area.tick(); });
    }, 250);
  }

  document.addEventListener('DOMContentLoaded', () => start().catch(error => toast(error.message, true)));
})();
