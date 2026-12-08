(function () {
  'use strict';

  // ---- Regras puras (testadas em Node com vm) ----
  const LAYOUTS = { '3x2': 6, '5x3': 15, '8x4': 32 };

  const DEFAULT_PAGES = [
    {
      id: 'main',
      name: 'Principal',
      keys: [
        { id: 'k1', command: 'gol-casa', label: '', accent: '' },
        { id: 'k2', command: 'gol-fora', label: '', accent: '' },
        { id: 'k3', command: 'relogio', label: '', accent: '' },
        { id: 'k4', command: 'placar', label: '', accent: '' },
        { id: 'k5', command: 'ar', label: 'LEVAR AO AR', accent: '#e6233f' },
        { id: 'k6', command: 'cena-1', label: 'Cena 1', accent: '#4fe3ec' },
        { id: 'k7', command: 'cena-2', label: 'Cena 2', accent: '#4fe3ec' },
        { id: 'k8', command: 'cena-3', label: 'Cena 3', accent: '#4fe3ec' },
        { id: 'k9', command: 'vinheta-melhores', label: 'Melhores Momentos', accent: '#5a17d6' },
        { id: 'k10', command: 'replay', label: 'Salvar Replay', accent: '#d97706' },
        { id: 'k11', command: 'arte-table', label: 'Tabela', accent: '', pinToggle: true },
        { id: 'k12', command: 'arte-halfstats', label: 'Estatísticas', accent: '', pinToggle: true },
        { id: 'k13', command: 'trilha-casa', label: 'Trilha Casa', accent: '#5a17d6' },
        { id: 'k14', command: 'trilha-parar', label: 'Parar Trilha', accent: '#e6233f' },
        { id: 'k15', command: 'limpar-artes', label: 'Limpar artes', accent: '#e6233f' }
      ]
    },
    {
      id: 'arts',
      name: 'Artes',
      keys: [
        { id: 'a1', command: 'arte-intro', label: 'Apresentação', accent: '', pinToggle: true },
        { id: 'a2', command: 'arte-table', label: 'Tabela', accent: '', pinToggle: true },
        { id: 'a3', command: 'arte-round', label: 'Jogos da rodada', accent: '', pinToggle: true },
        { id: 'a4', command: 'arte-halfstats', label: 'Estatísticas', accent: '', pinToggle: true },
        { id: 'a5', command: 'arte-scorers', label: 'Artilharia', accent: '', pinToggle: true },
        { id: 'a6', command: 'arte-h2h', label: 'Confronto direto', accent: '', pinToggle: true },
        { id: 'a7', command: 'arte-cup', label: 'Copa', accent: '', pinToggle: true },
        { id: 'a8', command: 'arte-motm', label: 'Melhor em campo', accent: '', pinToggle: true },
        { id: 'a9', command: 'arte-result', label: 'Resultado', accent: '', pinToggle: true },
        { id: 'a10', command: 'arte-lowscore', label: 'Placar embaixo', accent: '', pinToggle: true },
        { id: 'a11', command: 'arte-next', label: 'Próximos jogos', accent: '', pinToggle: true },
        { id: 'a12', command: 'arte-split', label: 'Tela dividida', accent: '', pinToggle: true },
        { id: 'a13', command: 'vinheta-intervalo', label: 'Intervalo', accent: '#5a17d6' },
        { id: 'a14', command: 'vinheta-institucional', label: 'Institucional 1 cor', accent: '#5a17d6' },
        { id: 'a15', command: 'limpar-artes', label: 'Limpar artes', accent: '#e6233f' }
      ]
    },
    {
      id: 'obs',
      name: 'Cenas & Áudio',
      keys: [
        { id: 'o1', command: 'cena-1', label: 'Cena 1', accent: '#4fe3ec' },
        { id: 'o2', command: 'cena-2', label: 'Cena 2', accent: '#4fe3ec' },
        { id: 'o3', command: 'cena-3', label: 'Cena 3', accent: '#4fe3ec' },
        { id: 'o4', command: 'cena-4', label: 'Cena 4', accent: '#4fe3ec' },
        { id: 'o5', command: 'ar', label: 'LEVAR AO AR', accent: '#e6233f' },
        { id: 'o6', command: 'corte', label: 'Corte seco', accent: '#4fe3ec' },
        { id: 'o7', command: 'fade', label: 'Fade', accent: '#4fe3ec' },
        { id: 'o8', command: 'faixa-ciano', label: 'Faixa ciano', accent: '#4fe3ec' },
        { id: 'o9', command: 'faixa-roxa', label: 'Faixa roxa', accent: '#5a17d6' },
        { id: 'o10', command: 'replay', label: 'Salvar Replay', accent: '#d97706' },
        { id: 'o11', command: 'mudo-1', label: 'Mudo canal 1', accent: '#5a17d6' },
        { id: 'o12', command: 'mudo-2', label: 'Mudo canal 2', accent: '#5a17d6' },
        { id: 'o13', command: 'mudo-3', label: 'Mudo canal 3', accent: '#5a17d6' },
        { id: 'o14', command: 'trilha-casa', label: 'Trilha Casa', accent: '#5a17d6' },
        { id: 'o15', command: 'trilha-fora', label: 'Trilha Fora', accent: '#5a17d6' }
      ]
    }
  ];

  function defaultDeck() {
    return { layout: '5x3', pages: DEFAULT_PAGES.map(page => ({ ...page, keys: page.keys.map(k => ({ ...k })) })) };
  }

  function normalizeClientDeck(saved) {
    const base = defaultDeck();
    if (!saved || typeof saved !== 'object') return base;
    const layout = LAYOUTS[saved.layout] ? saved.layout : base.layout;
    const pages = Array.isArray(saved.pages) && saved.pages.length ? saved.pages.map((page, idx) => ({
      id: String(page.id || `page_${idx + 1}`),
      name: String(page.name || `Página ${idx + 1}`),
      keys: Array.isArray(page.keys) && page.keys.length ? page.keys.map((k, kIdx) => ({
        id: String(k.id || `k_${idx}_${kIdx}`),
        command: String(k.command || 'gol-casa'),
        label: String(k.label || ''),
        accent: String(k.accent || ''),
        ...(k.pinToggle === true ? { pinToggle: true } : {})
      })) : base.pages[idx % base.pages.length].keys
    })) : base.pages;
    return { layout, pages };
  }

  function visibleKeys(page, layout, commands = []) {
    const slots = LAYOUTS[layout] || 15;
    const list = (page && Array.isArray(page.keys) ? page.keys : []).slice(0, slots);
    if (list.length >= slots) return list;
    const used = new Set(list.map(item => item.command));
    const extras = commands.filter(item => !used.has(item.id));
    const out = [...list];
    for (let i = list.length; i < slots; i += 1) {
      const cmd = extras[i - list.length] || commands[i % Math.max(1, commands.length)] || { id: 'placar', label: 'Placar' };
      out.push({ id: `auto_${i + 1}`, command: cmd.id, label: '', accent: '' });
    }
    return out;
  }

  function swapKeys(keys, fromIndex, toIndex) {
    const list = [...keys];
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length || fromIndex === toIndex) return list;
    const temp = list[fromIndex];
    list[fromIndex] = list[toIndex];
    list[toIndex] = temp;
    return list;
  }

  function keyPresentation(slot, command, snapshot) {
    const id = slot.command;
    const game = (snapshot && snapshot.game) || {};
    const onAir = (snapshot && snapshot.onAir) || [];
    const customLabel = slot.label || (command && command.label) || id;
    const base = { head: (command && command.group) || 'PLACAR', badge: 'PRONTO', val: '●', label: customLabel, sub: '', cls: '', accent: slot.accent || '#4fe3ec' };

    if (id === 'gol-casa') {
      return { ...base, head: 'JOGO', badge: '+1 GOL', val: `${game.homeAbbr || 'CAS'} ${game.scoreHome ?? 0}`, label: slot.label || `Gol ${game.homeName || 'Casa'}`, sub: 'Somar gol casa', cls: 'is-team', accent: slot.accent || game.homeColor || '#e6233f' };
    }
    if (id === 'gol-fora') {
      return { ...base, head: 'JOGO', badge: '+1 GOL', val: `${game.awayAbbr || 'FOR'} ${game.scoreAway ?? 0}`, label: slot.label || `Gol ${game.awayName || 'Visitante'}`, sub: 'Somar gol fora', cls: 'is-team', accent: slot.accent || game.awayColor || '#16a34a' };
    }
    if (id === 'tirar-gol-casa' || id === 'tirar-gol-fora') {
      return { ...base, head: 'JOGO', badge: 'AJUSTE', val: '-1', label: customLabel, sub: 'Corrigir placar', cls: 'is-amber', accent: slot.accent || '#d97706' };
    }
    if (id === 'relogio') {
      const running = game.running === true;
      return { ...base, head: 'RELÓGIO', badge: running ? 'ATIVO' : 'PAUSA', val: game.clock || '00:00', label: slot.label || (running ? 'Pausar relógio' : 'Iniciar relógio'), sub: game.period || '', cls: running ? 'is-on' : '', accent: slot.accent || (running ? '#22c55e' : '#4fe3ec') };
    }
    if (id === 'placar') {
      const vis = snapshot ? snapshot.scoreboardVisible !== false : true;
      return { ...base, head: 'PLACAR', badge: vis ? 'NO AR' : 'OCULTO', val: vis ? '●' : '○', label: slot.label || (vis ? 'Placar no ar' : 'Mostrar placar'), sub: vis ? 'Toque para esconder' : 'Toque para exibir', cls: vis ? 'is-on' : '', accent: slot.accent || '#4fe3ec' };
    }
    if (id === 'ar') {
      return { ...base, head: 'MESA', badge: 'TAKE', val: '▶', label: slot.label || 'LEVAR AO AR', sub: 'Trocar cena no OBS', cls: 'is-air', accent: slot.accent || '#e6233f' };
    }
    if (id === 'replay') {
      return { ...base, head: 'REPLAY', badge: 'BUFFER', val: '↺', label: slot.label || 'Salvar Replay', sub: 'Gravar últimos segundos', cls: 'is-amber', accent: slot.accent || '#d97706' };
    }
    if (id.startsWith('vinheta-')) {
      return { ...base, head: 'VINHETA', badge: 'OBS', val: '✦', label: customLabel, sub: 'Tocar vinheta', cls: 'is-purple', accent: slot.accent || '#5a17d6' };
    }
    if (id.startsWith('cena-')) {
      const num = id.slice(5);
      return { ...base, head: `CENA ${num}`, badge: 'OBS', val: num.padStart(2, '0'), label: customLabel, sub: 'Selecionar cena', accent: slot.accent || '#4fe3ec' };
    }
    if (id.startsWith('mudo-')) {
      const num = id.slice(5);
      return { ...base, head: 'ÁUDIO', badge: 'OBS', val: `♪${num}`, label: customLabel, sub: 'Alternar mudo', cls: 'is-purple', accent: slot.accent || '#5a17d6' };
    }
    if (id.startsWith('trilha-')) {
      return { ...base, head: 'SOM', badge: 'TRILHA', val: id === 'trilha-parar' ? '■' : '♪', label: customLabel, sub: id === 'trilha-parar' ? 'Parar som' : 'Tocar trilha', cls: id === 'trilha-parar' ? 'is-air' : 'is-purple', accent: slot.accent || (id === 'trilha-parar' ? '#e6233f' : '#5a17d6') };
    }
    if (id === 'letreiro') {
      const active = Boolean(snapshot && snapshot.tickerEnabled);
      return { ...base, head: 'ARTE', badge: active ? 'NO AR' : 'FIXAR', val: '⇄', label: slot.label || 'Letreiro', sub: active ? 'Toque para retirar' : 'Fixar · mesmo botão retira', cls: active ? 'is-air' : '', accent: slot.accent || (active ? '#e6233f' : '#4fe3ec') };
    }
    if (id === 'limpar-artes') {
      return { ...base, head: 'ARTES', badge: 'LIMPAR', val: '✕', label: customLabel, sub: 'Mantém só o placar', accent: slot.accent || '#e6233f' };
    }
    if (id.startsWith('arte-')) {
      const pinned = (snapshot && Array.isArray(snapshot.pinned)) ? snapshot.pinned : [];
      const active = Boolean(command && command.key && (onAir.includes(command.key) || (slot.pinToggle && pinned.includes(command.key))));
      const badge = active ? 'NO AR' : (slot.pinToggle ? 'FIXAR' : 'PRONTA');
      const sub = active ? 'Toque para retirar' : (slot.pinToggle ? 'Fixar · mesmo botão retira' : 'Mostrar no ar');
      return { ...base, head: 'ARTE', badge, val: slot.pinToggle ? '📌' : '▤', label: customLabel.replace(/^Arte\s+/i, ''), sub, cls: active ? 'is-air' : '', accent: slot.accent || (active ? '#e6233f' : '#4fe3ec') };
    }
    return { ...base, val: '◆', sub: 'Executar comando' };
  }

  window.PlacarDeckRules = { LAYOUTS, DEFAULT_PAGES, defaultDeck, normalizeClientDeck, visibleKeys, swapKeys, keyPresentation };
  if (typeof document === 'undefined') return;

  // ---- Tela interativa (/deck.html) ----
  const $ = sel => document.querySelector(sel);
  let snapshot = null;
  let commands = [];
  let deck = defaultDeck();
  let pageId = deck.pages[0].id;
  let editMode = false;
  let editingIndex = -1;
  let dragFrom = -1;
  let toastTimer = null;

  function toast(text, bad = false) {
    const node = $('#dkToast');
    node.textContent = text;
    node.classList.toggle('is-bad', Boolean(bad));
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 2600);
  }

  function currentPage() {
    return deck.pages.find(p => p.id === pageId) || deck.pages[0];
  }

  async function persistDeck() {
    try {
      const reply = await fetch('/api/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mesa: { deck } })
      });
      if (!reply.ok) throw new Error('Falha ao salvar');
    } catch {
      toast('Não foi possível salvar a configuração das teclas.', true);
    }
  }

  function renderHeader() {
    const game = (snapshot && snapshot.game) || {};
    $('#dkHomeAbbr').textContent = game.homeAbbr || 'CAS';
    $('#dkAwayAbbr').textContent = game.awayAbbr || 'FOR';
    $('#dkScore').textContent = `${game.scoreHome ?? 0} × ${game.scoreAway ?? 0}`;
    $('#dkClock').textContent = `${game.clock || '00:00'}${game.period ? ` · ${game.period}` : ''}`;
    const obsReady = Boolean(snapshot && (snapshot.panelObsConnected || snapshot.obsBridgeReady));
    const pill = $('#dkObsPill');
    pill.classList.toggle('is-on', obsReady);
    $('#dkObsText').textContent = snapshot && snapshot.panelObsConnected ? 'OBS conectado' : snapshot && snapshot.obsBridgeReady ? 'OBS pela ponte' : 'OBS offline';

    $('#dkLayout').value = deck.layout;
    $('#dkEditBtn').classList.toggle('is-active', editMode);
    $('#dkEditBtn').textContent = editMode ? 'Concluir edição' : 'Editar teclas';

    const tabs = $('#dkTabs');
    tabs.replaceChildren(...deck.pages.map(page => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dk-tab${page.id === currentPage().id ? ' is-active' : ''}`;
      btn.textContent = page.name;
      btn.addEventListener('click', () => { pageId = page.id; render(); });
      return btn;
    }));
  }

  function syncPinField(cmdId, defaultPin) {
    const wrap = $('#dkEditPinField');
    const chk = $('#dkEditPin');
    if (!wrap || !chk) return;
    const isArt = String(cmdId || '').startsWith('arte-');
    wrap.hidden = !isArt;
    if (isArt && defaultPin !== undefined) chk.checked = Boolean(defaultPin);
  }

  function openEditor(index) {
    const page = currentPage();
    const list = visibleKeys(page, deck.layout, commands);
    const slot = list[index];
    if (!slot) return;
    editingIndex = index;
    const select = $('#dkEditCommand');
    const groups = [...new Set(commands.map(c => c.group))];
    select.replaceChildren(...groups.map(group => {
      const og = document.createElement('optgroup');
      og.label = group;
      commands.filter(c => c.group === group).forEach(c => og.appendChild(new Option(c.label, c.id)));
      return og;
    }));
    select.value = slot.command;
    syncPinField(slot.command, slot.pinToggle);
    $('#dkEditLabel').value = slot.label || '';
    $('#dkEditAccent').value = slot.accent || '#4fe3ec';
    $('#dkEditAccent').dataset.cleared = slot.accent ? '' : '1';
    $('#dkModal').hidden = false;
  }

  async function triggerKey(slot, buttonNode) {
    buttonNode.classList.add('is-busy');
    try {
      const reply = await fetch('/api/deck/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: slot.command, ...(slot.pinToggle ? { pinToggle: true } : {}) })
      });
      const data = await reply.json().catch(() => ({ ok: false, message: 'Erro na resposta.' }));
      toast(data.message || (data.ok ? 'Feito.' : 'Não foi possível.'), !data.ok);
    } catch {
      toast('Sem conexão com o servidor.', true);
    } finally {
      buttonNode.classList.remove('is-busy');
      poll().catch(() => {});
    }
  }

  function renderGrid() {
    const grid = $('#dkGrid');
    grid.dataset.layout = deck.layout;
    const page = currentPage();
    const list = visibleKeys(page, deck.layout, commands);
    const cmdMap = new Map(commands.map(c => [c.id, c]));

    grid.replaceChildren(...list.map((slot, index) => {
      const info = keyPresentation(slot, cmdMap.get(slot.command), snapshot);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dk-key ${info.cls}${editMode ? ' is-editing' : ''}`.trim();
      btn.style.setProperty('--dk-accent', info.accent);
      btn.draggable = editMode;
      btn.innerHTML = `<div class="dk-khead"><span></span><span class="dk-badge"></span></div><div class="dk-val"></div><div><div class="dk-lbl"></div><div class="dk-sub"></div></div>`;
      btn.querySelector('.dk-khead span:first-child').textContent = info.head;
      btn.querySelector('.dk-badge').textContent = editMode ? 'EDITAR' : info.badge;
      btn.querySelector('.dk-val').textContent = info.val;
      btn.querySelector('.dk-lbl').textContent = info.label;
      btn.querySelector('.dk-sub').textContent = editMode ? 'Arraste para trocar' : info.sub;

      btn.addEventListener('click', () => {
        if (editMode) openEditor(index);
        else triggerKey(slot, btn);
      });
      if (editMode) {
        btn.addEventListener('dragstart', () => { dragFrom = index; });
        btn.addEventListener('dragover', event => { event.preventDefault(); btn.classList.add('is-drag-over'); });
        btn.addEventListener('dragleave', () => btn.classList.remove('is-drag-over'));
        btn.addEventListener('drop', event => {
          event.preventDefault();
          btn.classList.remove('is-drag-over');
          if (dragFrom < 0 || dragFrom === index) return;
          page.keys = swapKeys(visibleKeys(page, deck.layout, commands), dragFrom, index);
          dragFrom = -1;
          render();
          persistDeck();
        });
      }
      return btn;
    }));
  }

  function render() {
    renderHeader();
    renderGrid();
  }

  let loadedInitialDeck = false;
  async function poll() {
    try {
      const reply = await fetch('/api/deck/estado', { cache: 'no-store' });
      if (!reply.ok) return;
      const data = await reply.json();
      snapshot = data;
      if (Array.isArray(data.commands) && data.commands.length) commands = data.commands;
      if (!loadedInitialDeck && data.deck) {
        deck = normalizeClientDeck(data.deck);
        pageId = deck.pages[0].id;
        loadedInitialDeck = true;
      }
      render();
    } catch {}
  }

  $('#dkLayout').addEventListener('change', event => {
    deck.layout = LAYOUTS[event.target.value] ? event.target.value : '5x3';
    render();
    persistDeck();
  });
  $('#dkEditBtn').addEventListener('click', () => { editMode = !editMode; render(); });
  $('#dkThemeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.panelTheme === 'sportv' ? 'default' : 'sportv';
    if (next === 'sportv') document.documentElement.dataset.panelTheme = 'sportv';
    else delete document.documentElement.dataset.panelTheme;
    try { localStorage.setItem('placar.theme', next); } catch {}
    toast(next === 'sportv' ? 'Tema SporTV ativado.' : 'Tema Padrão ativado.');
  });
  $('#dkFullBtn').addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  });
  $('#dkEditCommand').addEventListener('change', event => {
    const val = event.target.value;
    syncPinField(val, val.startsWith('arte-'));
  });
  $('#dkEditAccent').addEventListener('input', event => { event.target.dataset.cleared = ''; });
  $('#dkEditAccentClear').addEventListener('click', () => { $('#dkEditAccent').dataset.cleared = '1'; toast('Cor automática selecionada.'); });
  $('#dkEditCancel').addEventListener('click', () => { $('#dkModal').hidden = true; });
  $('#dkEditSave').addEventListener('click', () => {
    const page = currentPage();
    const list = visibleKeys(page, deck.layout, commands);
    if (list[editingIndex]) {
      const cmdId = $('#dkEditCommand').value;
      const pinToggle = cmdId.startsWith('arte-') && Boolean($('#dkEditPin') && $('#dkEditPin').checked);
      const nextSlot = {
        ...list[editingIndex],
        command: cmdId,
        label: $('#dkEditLabel').value.trim(),
        accent: $('#dkEditAccent').dataset.cleared === '1' ? '' : $('#dkEditAccent').value,
        ...(pinToggle ? { pinToggle: true } : {})
      };
      if (!pinToggle) delete nextSlot.pinToggle;
      list[editingIndex] = nextSlot;
      page.keys = list;
      $('#dkModal').hidden = true;
      render();
      persistDeck();
      toast('Tecla salva.');
    }
  });
  $('#dkEditReset').addEventListener('click', () => {
    const def = defaultDeck().pages.find(p => p.id === currentPage().id) || defaultDeck().pages[0];
    currentPage().keys = def.keys.map(k => ({ ...k }));
    $('#dkModal').hidden = true;
    render();
    persistDeck();
    toast('Página restaurada ao padrão.');
  });

  poll();
  setInterval(poll, 1000);
})();
