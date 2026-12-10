(function () {
  'use strict';

  // Mesa ao vivo (mockup aprovado em 2026-11-30: imagens-sportv/mockups/mesa-ao-vivo.png e mesa-celular.png): próxima cena
  // e cena no ar do OBS, troca com faixa ou vinheta, artes no ar e na fila, áudio do OBS, replay ligado ao lance. Usa a
  // ligação da página OBS (obs-remover.js); a fila e os replays ficam no servidor (valem no computador e no celular).

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  // Fader do OBS: 0 a 100 % na curva dele (cúbica).
  const faderToMul = percent => Math.pow(Math.max(0, Math.min(100, Number(percent) || 0)) / 100, 3);
  const mulToFader = mul => Math.round(Math.cbrt(Math.max(0, Math.min(1, Number(mul) || 0))) * 100);
  // Medidor: de -60 dB (0) a 0 dB (100).
  const meterLevel = mul => (mul > 0 ? Math.max(0, Math.min(100, Math.round((20 * Math.log10(mul) + 60) / 60 * 100))) : 0);
  function duration(ms) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const pad = value => String(value).padStart(2, '0');
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  }
  // Transição do OBS para cada botão: corte e fade pelo tipo (o nome muda com o idioma), as faixas pelo nome.
  const TAKES = { cut: { label: 'Corte seco', kind: 'cut_transition' }, fade: { label: 'Fade', kind: 'fade_transition' }, cyan: { label: 'Faixa ciano', name: 'SporTV ida' }, purple: { label: 'Faixa roxa', name: 'SporTV volta' } };
  function transitionFor(take, transitions) {
    const want = TAKES[take];
    const found = want && (transitions || []).find(item => (want.kind ? item.transitionKind === want.kind : item.transitionName === want.name));
    return found ? found.transitionName : '';
  }
  // Pedido guardado na fila → pedido novo (cada arte com um id de agora).
  function freshPatch(patch, id) {
    return { visual: Object.fromEntries(Object.entries((patch && patch.visual) || {}).map(([key, value]) => [key, value && typeof value === 'object' && !Array.isArray(value) && 'id' in value ? { ...value, id } : value])) };
  }
  // O que retira uma arte (a chave do pedido dela).
  function hidePatch(key, id) {
    if (key === 'scoreboard') return { visual: { scoreboardVisible: false } };
    if (key === 'statShow') return { visual: { statShow: { id, active: false } } };
    return key ? { visual: { [key]: { id, action: 'hide' } } } : null;
  }
  // Lances que têm replay: gols e cartões do jogo, do mais novo para o mais antigo.
  const replayEvents = (events, gameId) => (events || []).filter(event => event && event.gameId === gameId && (event.type === 'goal' || event.type === 'card' || event.type === 'var')).slice(-6).reverse();
  const wantsReplay = event => event.type === 'goal' || (event.type === 'card' && ['red', 'secondYellow'].includes((event.data || {}).type));
  // Junta o que as telas do placar dizem que está no ar.
  function mergeOnAir(clients) {
    const items = new Map();
    (clients || []).filter(entry => !entry.hidden).forEach(entry => (entry.items || []).forEach(item => { if (!items.has(item.label)) items.set(item.label, item); }));
    return [...items.values()].sort((a, b) => Number(b.key === 'scoreboard') - Number(a.key === 'scoreboard'));
  }

  // Direção compacta (abas Placar e Artes): aberta no computador e recolhida no celular, até a pessoa escolher.
  const directorOpen = (choice, narrow) => (typeof choice === 'boolean' ? choice : !narrow);
  const MESA_TABS = ['direction', 'board', 'arts'];
  const cleanTab = tab => (MESA_TABS.includes(tab) ? tab : 'direction');

  window.PlacarMesaRules = { directorOpen, cleanTab, faderToMul, mulToFader, meterLevel, duration, TAKES, transitionFor, freshPatch, hidePatch, replayEvents, wantsReplay, mergeOnAir };
  if (typeof document === 'undefined' || !document.getElementById('mesaPage')) return;

  // ---- Página ----
  const $ = selector => document.querySelector(selector);
  const control = window.PlacarControl;
  const state = () => control.getState();
  const game = () => control.activeGame();
  const link = () => window.PlacarObsLink;
  const online = () => Boolean(link() && link().connected());
  const request = (type, data) => link().request(type, data);
  const toast = (message, bad) => control.toast(message, bad);
  const open = () => document.body.dataset.activePage === 'mesa';
  const compact = () => open() && document.body.dataset.mesaTab !== 'direction';
  // A direção está à vista (nas abas Placar e Artes, só sem estar recolhida).
  const showing = () => open() && !(compact() && $('#mesaPage').classList.contains('is-mini'));
  const STORE = 'placar.mesa';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
  const save = patch => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(saved, patch))); } catch {} };
  const el = (tag, className, content) => { const node = document.createElement(tag); if (className) node.className = className; if (content !== undefined) node.textContent = content; return node; };
  const button = (label, className, run) => { const node = el('button', `button small ${className || ''}`, label); node.type = 'button'; node.addEventListener('click', run); return node; };
  const guard = run => async event => {
    const target = event && event.currentTarget;
    if (!online()) { toast('Conecte o OBS na página OBS primeiro.', true); return; }
    if (target) target.disabled = true;
    try { await run(); } catch (error) { toast(error.message, true); } finally { if (target) target.disabled = false; }
  };

  const obs = { scenes: [], program: '', transitions: [], studio: false, inputs: [], stream: null, record: null, replay: null, stats: null };
  let next = '';
  let lastTake = TAKES[saved.take] ? saved.take : 'cyan';
  const thumbs = new Map();

  // ---- Cenas e troca ----
  async function readScenes() {
    const [list, transitions, studio] = await Promise.all([request('GetSceneList'), request('GetSceneTransitionList'), request('GetStudioModeEnabled').catch(() => ({}))]);
    obs.scenes = (list.scenes || []).map(item => item.sceneName).reverse();
    obs.program = text(list.currentProgramSceneName);
    if (window.PlacarMesaScenes) window.PlacarMesaScenes.scan();
    obs.transitions = transitions.transitions || [];
    obs.studio = Boolean(studio.studioModeEnabled);
    if (!obs.scenes.includes(next) || next === obs.program) next = obs.scenes.find(name => name !== obs.program) || '';
    renderScenes();
  }
  function setNext(name) {
    if (!name || name === obs.program) return;
    next = name;
    if (obs.studio) request('SetCurrentPreviewScene', { sceneName: name }).catch(() => {});
    renderScenes();
    shoot($('#mesaNextImage'), next, 640);
  }
  async function take(kind) {
    if (!next) throw new Error('Escolha a próxima cena.');
    const transitionName = transitionFor(kind, obs.transitions);
    if (!transitionName) throw new Error(`O OBS não tem a transição "${TAKES[kind].label}"${TAKES[kind].name ? ` (${TAKES[kind].name})` : ''}.`);
    lastTake = kind;
    save({ take: kind });
    const from = obs.program;
    const to = next;
    await request('SetCurrentSceneTransition', { transitionName });
    await request('SetCurrentProgramScene', { sceneName: to });
    afterTake(from, to);
  }
  // Depois da troca: a cena que saiu vira a próxima; tira as artes dela e leva a preparada, se pedido.
  function afterTake(from, to) {
    // O aviso do OBS pode ter chegado antes desta resposta.
    if (to === REPLAY_SCENE && from !== REPLAY_SCENE) returning = from;
    obs.program = to;
    next = from;
    renderScenes();
    if ($('#mesaClear').checked) clearArts();
    if ($('#mesaWithArt').checked) {
      const item = queue().find(entry => entry.ready);
      if (item) airWhenSeen(item, to);
    }
  }
  function renderScenes() {
    const root = $('#mesaScenes');
    const token = JSON.stringify([obs.scenes, obs.program, next]);
    $('#mesaProgramName').textContent = obs.program || '—';
    $('#mesaNextName').textContent = next || '—';
    $('#mesaTake').textContent = `LEVAR AO AR · ${TAKES[lastTake].label}`;
    document.querySelectorAll('[data-mesa-take]').forEach(node => node.classList.toggle('is-last', node.dataset.mesaTake === lastTake));
    renderMini();
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    root.textContent = '';
    obs.scenes.forEach((name, index) => {
      const card = el('button', `mesa-scene${name === obs.program ? ' is-program' : name === next ? ' is-next' : ''}`);
      card.type = 'button';
      const image = el('img');
      image.alt = '';
      image.dataset.scene = name;
      if (thumbs.has(name)) image.src = thumbs.get(name);
      card.append(image, el('span', '', `${index < 9 ? `${index + 1} · ` : ''}${name}`));
      card.addEventListener('click', () => setNext(name));
      root.appendChild(card);
    });
    if (window.PlacarMesaScenes) window.PlacarMesaScenes.paint();
  }
  // A linha da direção recolhida.
  function renderMini() {
    $('#dirNextName').textContent = next || '—';
    $('#dirProgramName').textContent = obs.program || '—';
    const select = $('#dirNext');
    const names = obs.scenes.filter(name => name !== obs.program);
    const token = JSON.stringify(names);
    if (select.dataset.token !== token) {
      select.dataset.token = token;
      select.replaceChildren(...names.map(name => new Option(name, name)));
    }
    select.value = next;
    $('#dirTake').value = lastTake;
  }
  const phone = window.matchMedia('(max-width:780px)');
  const queueHome = document.createComment('fila');
  $('#mesaQueueCard').before(queueHome);
  function foldDirector() {
    const opened = directorOpen(saved.director, phone.matches);
    $('#mesaPage').classList.toggle('is-mini', !opened);
    $('#dirToggle').textContent = opened ? 'Recolher' : 'Abrir';
    $('#dirToggle').setAttribute('aria-expanded', String(opened));
  }
  // A aba da Mesa: no celular, Placar e Artes usam também as abas de baixo do Ao vivo.
  function applyTab() {
    const tab = document.body.dataset.mesaTab;
    $('#mesaPage').classList.toggle('is-compact', Boolean(tab) && tab !== 'direction');
    document.querySelectorAll('[data-mesa-tab-pick]').forEach(node => node.classList.toggle('active', node.dataset.mesaTabPick === (tab || 'direction')));
    // Na aba Artes, a fila fica à vista, ao lado das artes.
    const queueCard = $('#mesaQueueCard');
    const slot = $('#liveQueueSlot');
    if (tab === 'arts') { if (queueCard.parentNode !== slot) slot.append(queueCard); }
    else if (queueCard.parentNode === slot) queueHome.after(queueCard);
    const below = document.body.dataset.liveTab;
    if (tab === 'arts' && below !== 'lineup') $('[data-live-tab="lineup"]').click();
    if (tab === 'board' && below === 'lineup') $('[data-live-tab="score"]').click();
  }
  function pickTab(tab) {
    save({ tab: cleanTab(tab) });
    control.openMesaTab(saved.tab);
    control.resizePreview();
  }
  // Foto de uma cena (a do ar e a próxima de 1 em 1 segundo; as miniaturas uma por vez).
  async function shoot(image, sceneName, width) {
    if (!online() || !sceneName || image.dataset.busy) return;
    image.dataset.busy = '1';
    try {
      const { imageData } = await request('GetSourceScreenshot', { sourceName: sceneName, imageFormat: 'jpg', imageWidth: width, imageCompressionQuality: 60 });
      image.src = imageData;
      thumbs.set(sceneName, imageData);
    } catch {} finally { delete image.dataset.busy; }
  }
  // Prévia: leve (1 foto por segundo), normal (uma foto atrás da outra, sem acumular) ou lisa (NO AR é o vídeo da Câmera
  // Virtual do OBS, só no computador dele). Miniaturas: uma a cada 2 segundos.
  let thumbIndex = 0;
  let video = null;
  // Pelo link de fora a prévia começa leve (as fotos passam pela internet) e a lisa não existe.
  const far = () => Boolean(window.PlacarObsRemote);
  const mode = () => { const chosen = ['light', 'normal', 'smooth'].includes(saved.preview) ? saved.preview : far() ? 'light' : 'normal'; return far() && chosen === 'smooth' ? 'light' : chosen; };
  const visible = () => showing() && !document.hidden && online();
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function previewLoop(image, sceneName, skip) {
    for (;;) {
      if (visible() && !skip()) await shoot(image, sceneName(), mode() === 'light' ? 640 : 480);
      await pause(!visible() ? 500 : mode() === 'light' ? 1000 : 60);
    }
  }
  function tickThumbs() {
    if (!visible()) return;
    const images = [...document.querySelectorAll('#mesaScenes img')].filter(image => ![obs.program, next].includes(image.dataset.scene));
    // A do ar e a próxima já têm foto nova.
    document.querySelectorAll('#mesaScenes img').forEach(image => { if ([obs.program, next].includes(image.dataset.scene) && thumbs.has(image.dataset.scene)) image.src = thumbs.get(image.dataset.scene); });
    if (images.length) { const image = images[thumbIndex % images.length]; thumbIndex += 1; shoot(image, image.dataset.scene, 240); }
  }
  function stopVideo() {
    if (!video) return;
    video.getTracks().forEach(track => track.stop());
    video = null;
    $('#mesaProgramVideo').srcObject = null;
    $('#mesaProgramVideo').hidden = true;
  }
  async function startVideo() {
    if (video) return;
    try {
      if (!navigator.mediaDevices) throw new Error('a câmera só funciona abrindo o painel em 127.0.0.1');
      const status = await request('GetVirtualCamStatus');
      if (!status.outputActive) await request('StartVirtualCam');
      const ask = await navigator.mediaDevices.getUserMedia({ video: true });
      const devices = await navigator.mediaDevices.enumerateDevices();
      ask.getTracks().forEach(track => track.stop());
      const camera = devices.find(item => item.kind === 'videoinput' && /obs/i.test(item.label));
      if (!camera) throw new Error('a Câmera Virtual do OBS não apareceu neste computador');
      video = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: camera.deviceId }, width: { ideal: 1280 }, frameRate: { ideal: 30 } } });
      $('#mesaProgramVideo').srcObject = video;
      $('#mesaProgramVideo').hidden = false;
    } catch (error) {
      stopVideo();
      save({ preview: 'normal' });
      $('#mesaPreview').value = 'normal';
      toast(`Prévia lisa: ${error.message}. Fica a normal.`, true);
    }
  }
  function applyPreview() { if (mode() === 'smooth' && showing() && online()) startVideo(); else stopVideo(); }

  // ---- Estado do OBS ----
  async function readStatus() {
    const [stream, record, replay, stats] = await Promise.all(['GetStreamStatus', 'GetRecordStatus', 'GetReplayBufferStatus', 'GetStats'].map(type => request(type).catch(() => null)));
    Object.assign(obs, { stream, record, replay, stats });
    renderStatus();
  }
  function renderStatus() {
    const pill = (id, on, label) => { const node = $(id); node.classList.toggle('is-on', on); node.querySelector('span').textContent = label; };
    const connected = online();
    $('#mesaPage').classList.toggle('is-offline', !connected);
    pill('#mesaObs', connected, connected ? 'OBS conectado' : 'OBS desconectado');
    pill('#mesaLive', Boolean(connected && obs.stream && obs.stream.outputActive), connected && obs.stream && obs.stream.outputActive ? `AO VIVO ${duration(obs.stream.outputDuration)}${obs.stream.outputReconnecting ? ' · reconectando' : ''}` : 'Live parada');
    pill('#mesaRec', Boolean(connected && obs.record && obs.record.outputActive), connected && obs.record && obs.record.outputActive ? `GRAVANDO ${duration(obs.record.outputDuration)}` : 'Sem gravar');
    const lost = connected && obs.stream && obs.stream.outputActive ? Number(obs.stream.outputSkippedFrames) || 0 : 0;
    $('#mesaFrames').textContent = `${lost} quadros perdidos`;
    $('#mesaRecord').textContent = obs.record && obs.record.outputActive ? 'Parar gravação' : 'Gravar';
    const buffer = $('#mesaReplayState');
    const ready = Boolean(obs.replay && obs.replay.outputActive);
    buffer.textContent = !connected ? 'Conecte o OBS.' : ready ? 'Replay Buffer ligado.' : obs.replay ? 'Replay Buffer desligado.' : 'Ligue uma vez no OBS: Configurações › Saída › Replay Buffer.';
    $('#mesaReplayStart').hidden = !connected || ready || !obs.replay;
    $('#mesaReplaySave').disabled = !ready;
    $('#dirReplay').disabled = !ready;
    $('#dirReplay').title = buffer.textContent;
  }

  // ---- Jogo ----
  function renderGame() {
    if (!state() || !game()) return;
    const { match, teams } = game();
    $('#mesaHome').textContent = teams.home.name || 'CASA';
    $('#mesaAway').textContent = teams.away.name || 'VISITANTE';
    $('#mesaScore').textContent = `${match.scoreHome} x ${match.scoreAway}`;
    $('#mesaGoalHome').textContent = `Gol ${teams.home.abbr || 'casa'}`;
    $('#mesaGoalAway').textContent = `Gol ${teams.away.abbr || 'fora'}`;
    const P = window.Placar;
    $('#mesaClock').textContent = P.formatClock(P.displayClockSeconds(match.period, match.clock, Date.now(), P.matchDurations(match)), match.clock);
    $('#mesaPeriod').textContent = P.periods[match.period] || '';
    $('#mesaClockToggle').textContent = match.clock.running ? 'Pausar relógio' : 'Iniciar relógio';
    $('#mesaBoard').textContent = state().visual.scoreboardVisible === false ? 'Mostrar placar' : 'Esconder placar';
  }

  // ---- Artes no ar ----
  let onAir = [];
  let screens = 0;
  async function readOnAir() {
    try {
      const { clients = [] } = await (await fetch('/api/overlay/on', { cache: 'no-store' })).json();
      screens = clients.filter(entry => !entry.hidden).length;
      onAir = mergeOnAir(clients);
    } catch { onAir = []; screens = 0; }
    renderOnAir();
  }
  function renderOnAir() {
    const root = $('#mesaOnAir');
    const token = JSON.stringify([screens, onAir]);
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    root.textContent = '';
    if (!screens) { root.appendChild(el('p', 'hint', 'Nenhuma tela do placar à vista (fonte do OBS fora da cena ou aba escondida).')); return; }
    if (!onAir.length) root.appendChild(el('p', 'hint', 'Nada no ar.'));
    onAir.forEach(item => {
      const row = el('div', 'mesa-row');
      row.append(el('i', 'mesa-dot'), el('b', '', item.label), el('span', '', 'desenhado'));
      if (item.key) row.appendChild(button('Retirar', 'danger ghost', () => control.queuePatch(hidePatch(item.key, Date.now()))));
      root.appendChild(row);
    });
  }
  function clearArts() {
    const patch = { visual: {} };
    onAir.filter(item => item.key && item.key !== 'scoreboard').forEach(item => Object.assign(patch.visual, hidePatch(item.key, Date.now()).visual));
    if (Object.keys(patch.visual).length) control.queuePatch(patch);
  }

  // ---- Próximas artes (fila no servidor) ----
  // O botão de mostrar de cada cartão do Ao vivo, com o que está preenchido nele.
  const ARTS = [
    ['#introShow', 'Apresentação dos times', 'intro'], ['#officialsShow', 'Arbitragem', 'officials'], ['#venueShowButton', 'Clima', 'intro'], ['#countdownShowButton', 'Contagem', 'intro'],
    ['#interviewShowButton', 'Entrevista', 'texts'], ['#nameShowButton', 'Nome', 'texts'], ['#textShowButton', 'Texto', 'texts'], ['#resultShowButton', 'Resultado', 'texts'], ['#pollShowButton', 'Enquete', 'texts'],
    ['#halfStatsShowButton', 'Estatísticas do jogo', 'stats'], ['#motmShowButton', 'Melhor em campo', 'stats'], ['#rankingShowButton', 'Ranking', 'stats'],
    ['#tableShowButton', 'Tabela', 'table'], ['#roundShowButton', 'Jogos da rodada', 'table'], ['#scorersShowButton', 'Artilharia', 'intro'], ['#h2hShowButton', 'Confronto direto', 'intro'], ['#cupShowButton', 'Copa', 'cup'],
    ['#lowScoreShow', 'Placar embaixo', 'lowscore'], ['#muShowButton', 'Próximo jogo', 'next'], ['#nextShowButton', 'Próximos jogos', 'next'], ['#promoShowButton', 'Promo', 'promo'], ['#crowdShowButton', 'Público', 'intro'], ['#splitShowButton', 'Tela dividida', 'stats']
  ];
  const LISTS = { pre: ['#introShow', '#officialsShow', '#venueShowButton', '#h2hShowButton'], half: ['#halfStatsShowButton', '#tableShowButton', '#roundShowButton', '#scorersShowButton'], post: ['#lowScoreShow', '#halfStatsShowButton', '#motmShowButton', '#muShowButton'] };
  const queue = () => ((state() && state().mesa) || {}).queue || [];
  const setMesa = patch => control.queuePatch({ mesa: patch });
  // Clica o botão do cartão sem mandar nada: devolve o pedido (ou o motivo de não dar).
  function capture(selector) {
    const node = $(selector);
    return node ? control.capture(() => node.click()) : { patch: null, message: 'Botão não encontrado.' };
  }
  function addArts(selectors, quiet = false, prepare = false) {
    const items = [];
    let message = '';
    selectors.forEach(selector => {
      const art = ARTS.find(entry => entry[0] === selector);
      const result = capture(selector);
      if (!art || !result.patch || !result.patch.visual) { message = result.message || message; return; }
      const missing = window.PlacarRules.missingOutput(state(), result.patch);
      if (missing) { message = missing; return; }
      items.push({ id: `arte_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, label: artLabel(art[1], result.patch), patch: { visual: result.patch.visual }, ready: prepare });
    });
    if (items.length) setMesa({ queue: [...queue().map(entry => (prepare ? { ...entry, ready: false } : entry)), ...items].slice(-30) });
    if (!items.length) toast(message || 'Preencha a arte no Ao vivo primeiro.', true);
    else if (prepare) toast(`${items[0].label}: entra com a próxima cena (${next || '—'}).`);
    else if (!quiet) toast(`${items.length === 1 ? items[0].label : `${items.length} artes`} na fila da Mesa.${items.length < selectors.length ? ` Ficou de fora: ${message}` : ''}`);
  }
  function artLabel(name, patch) {
    const value = Object.values(patch.visual)[0] || {};
    const people = Array.isArray(value.people) ? value.people.map(item => item && item.name).filter(Boolean) : [];
    const detail = [text(value.name), people[0], text(value.title), text(value.question), text(value.body)].find(Boolean) || '';
    return detail ? `${name} · ${detail}`.slice(0, 60) : name;
  }
  function air(item) {
    control.queuePatch(freshPatch(item.patch, Date.now()));
    if (screens || !open()) toast(`${item.label} no ar.`);
    else toast(`${item.label}: pedido feito, mas a cena no ar não tem o placar, então não aparece.`, true);
    if (item.ready) setMesa({ queue: queue().map(entry => (entry.id === item.id ? { ...entry, ready: false } : entry)) });
  }
  // A arte preparada espera a tela do placar aparecer na cena nova. Se a cena não tem o placar, continua preparada e avisa
  // (antes o pedido se perdia: a arte "passava" sem ninguém ver).
  async function airWhenSeen(item, scene) {
    await pause(1200);
    for (let tries = 0; tries < 10; tries += 1) {
      if (obs.program !== scene || !queue().some(entry => entry.id === item.id && entry.ready)) return;
      await readOnAir();
      if (screens) { await pause(300); air(item); return; }
      await pause(500);
    }
    toast(`${item.label} não entrou: a cena "${scene}" não tem o placar. Ela continua preparada.`, true);
  }
  function renderQueue() {
    const root = $('#mesaQueue');
    const list = queue();
    const token = JSON.stringify(list.map(item => [item.id, item.label, item.ready]));
    const ready = list.find(item => item.ready);
    $('#mesaNextArt').textContent = ready ? `Vai entrar: ${ready.label}` : '';
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    root.textContent = '';
    if (!list.length) root.appendChild(el('p', 'hint', 'A fila está vazia. Use "+ Adicionar" ou o botão "Na fila" dos cartões do Ao vivo.'));
    list.forEach((item, index) => {
      const row = el('div', `mesa-row${item.ready ? ' is-ready' : ''}`);
      const move = step => { const copy = [...queue()]; const at = copy.findIndex(entry => entry.id === item.id); const to = at + step; if (at < 0 || to < 0 || to >= copy.length) return; copy.splice(to, 0, copy.splice(at, 1)[0]); setMesa({ queue: copy }); };
      row.append(el('b', '', item.label), button('↑', 'ghost', () => move(-1)), button('↓', 'ghost', () => move(1)),
        button(item.ready ? 'Preparada' : 'Preparar', item.ready ? 'success' : '', () => setMesa({ queue: queue().map(entry => ({ ...entry, ready: entry.id === item.id ? !entry.ready : false })) })),
        button('Ar', 'success', () => air(queue().find(entry => entry.id === item.id) || item)),
        button('×', 'danger ghost', () => setMesa({ queue: queue().filter(entry => entry.id !== item.id) })));
      if (!index) row.querySelectorAll('button')[0].disabled = true;
      root.appendChild(row);
    });
  }

  // ---- Áudio do OBS ----
  async function readAudio() {
    const { inputs = [] } = await request('GetInputList');
    const read = await Promise.all(inputs.map(async item => {
      try {
        const [volume, mute] = await Promise.all([request('GetInputVolume', { inputName: item.inputName }), request('GetInputMute', { inputName: item.inputName })]);
        return { name: item.inputName, fader: mulToFader(volume.inputVolumeMul), muted: Boolean(mute.inputMuted) };
      } catch { return null; }
    }));
    obs.inputs = read.filter(Boolean).slice(0, 8);
    renderAudio();
  }
  function renderAudio() {
    const root = $('#mesaAudio');
    const token = JSON.stringify(obs.inputs.map(item => item.name));
    if (root.dataset.token !== token) {
      root.dataset.token = token;
      root.textContent = '';
      if (!obs.inputs.length) root.appendChild(el('p', 'hint', 'Nenhuma fonte de áudio no OBS.'));
      obs.inputs.forEach(item => {
        const row = el('div', 'mesa-fader');
        row.dataset.input = item.name;
        const meter = el('div', 'mesa-meter');
        meter.appendChild(el('i'));
        const slider = el('input');
        slider.type = 'range';
        slider.min = '0';
        slider.max = '100';
        slider.addEventListener('input', () => {
          const value = Number(slider.value);
          row.querySelector('em').textContent = `${value}%`;
          request('SetInputVolume', { inputName: item.name, inputVolumeMul: faderToMul(value) }).catch(error => toast(error.message, true));
        });
        const mute = button('Mudo', '', () => request('SetInputMute', { inputName: item.name, inputMuted: !(obs.inputs.find(entry => entry.name === item.name) || {}).muted }).catch(error => toast(error.message, true)));
        row.append(el('span', '', item.name), meter, slider, el('em'), mute);
        root.appendChild(row);
      });
    }
    obs.inputs.forEach(item => {
      const row = root.querySelector(`[data-input="${CSS.escape(item.name)}"]`);
      if (!row) return;
      const slider = row.querySelector('input');
      if (document.activeElement !== slider) slider.value = String(item.fader);
      row.querySelector('em').textContent = item.muted ? 'mudo' : `${item.fader}%`;
      row.querySelector('button').textContent = item.muted ? 'Abrir' : 'Mudo';
      row.classList.toggle('is-muted', item.muted);
    });
  }
  function meters(list) {
    (list || []).forEach(item => {
      const row = $(`#mesaAudio [data-input="${CSS.escape(item.inputName)}"]`);
      if (!row) return;
      const peak = Math.max(0, ...(item.inputLevelsMul || []).map(channel => Number(channel[1]) || 0));
      row.querySelector('.mesa-meter i').style.width = `${meterLevel(peak)}%`;
    });
  }

  // ---- Replay ----
  const REPLAY_SCENE = 'Replay Placar';
  const REPLAY_INPUT = 'Replay Placar (vídeo)';
  let waiting = []; // lances esperando o arquivo do próximo replay salvo
  let seenEvent = null;
  let returning = null;
  const replays = () => ((state() && state().mesa) || {}).replays || [];
  async function saveReplay(eventId = 0) {
    if (!obs.replay || !obs.replay.outputActive) throw new Error('O Replay Buffer do OBS está desligado.');
    waiting.push(eventId);
    try { await request('SaveReplayBuffer'); } catch (error) { waiting.pop(); throw error; }
    toast('Salvando o replay...');
  }
  function replaySaved(path) {
    const eventId = waiting.shift() || 0;
    if (!text(path)) return;
    setMesa({ replays: [...replays().filter(item => !eventId || item.eventId !== eventId), { eventId, path: text(path), at: Date.now() }].slice(-40) });
    toast('Replay salvo.');
  }
  // Põe o vídeo numa cena só dele e a deixa como próxima; ao ir para o ar, toca do começo e, no fim, volta.
  async function prepareReplay(path) {
    const { scenes = [] } = await request('GetSceneList');
    if (!scenes.some(item => item.sceneName === REPLAY_SCENE)) await request('CreateScene', { sceneName: REPLAY_SCENE });
    const { inputs = [] } = await request('GetInputList');
    const inputSettings = { local_file: path, is_local_file: true, looping: false, restart_on_activate: true, close_when_inactive: false, clear_on_media_end: false };
    if (!inputs.some(item => item.inputName === REPLAY_INPUT)) {
      const { sceneItemId } = await request('CreateInput', { sceneName: REPLAY_SCENE, inputName: REPLAY_INPUT, inputKind: 'ffmpeg_source', inputSettings });
      const video = await request('GetVideoSettings');
      await request('SetSceneItemTransform', { sceneName: REPLAY_SCENE, sceneItemId, sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: video.baseWidth, boundsHeight: video.baseHeight } });
    } else await request('SetInputSettings', { inputName: REPLAY_INPUT, inputSettings, overlay: true });
    await readScenes();
    setNext(REPLAY_SCENE);
    toast('Replay na PRÓXIMA. Leve ao ar quando quiser.');
  }
  function replayEnded(inputName) {
    if (inputName !== REPLAY_INPUT || obs.program !== REPLAY_SCENE || !returning) return;
    const back = returning;
    returning = null;
    if (!$('#mesaReplayBack').checked || !obs.scenes.includes(back)) return;
    next = back;
    take(lastTake).catch(error => toast(error.message, true));
  }
  function renderReplays() {
    const root = $('#mesaReplays');
    const current = game();
    const list = replayEvents((state().events || {}).items, current.id);
    const loose = replays().filter(item => !item.eventId).slice(-2).reverse();
    const token = JSON.stringify([current.id, list.map(event => event.id), replays().map(item => item.path)]);
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    root.textContent = '';
    const play = path => guard(() => prepareReplay(path));
    list.forEach(event => {
      const file = replays().filter(item => item.eventId === event.id).slice(-1)[0];
      const row = el('div', 'mesa-row');
      row.append(el('em', '', event.minute || ''), el('b', '', control.shared.eventText ? control.shared.eventText(event, current.teams) : event.type));
      row.appendChild(file ? button('Ver replay', 'primary', play(file.path)) : button('Salvar', '', guard(() => saveReplay(event.id))));
      root.appendChild(row);
    });
    loose.forEach(item => {
      const row = el('div', 'mesa-row');
      row.append(el('em', '', new Date(item.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })), el('b', '', 'Replay avulso'), button('Ver replay', 'primary', play(item.path)));
      root.appendChild(row);
    });
    if (!list.length && !loose.length) root.appendChild(el('p', 'hint', 'Os gols e cartões do jogo aparecem aqui.'));
  }
  // Gol e vermelho salvam o replay sozinhos (6 s depois, para pegar a comemoração), só no computador com a chave ligada.
  function watchEvents() {
    const items = ((state().events || {}).items || []).filter(event => event.gameId === game().id);
    const last = items.length ? items[items.length - 1].id : 0;
    if (seenEvent === null || !saved.autoReplay) { seenEvent = last; return; }
    items.filter(event => event.id > seenEvent && wantsReplay(event)).forEach(event => setTimeout(() => { if (online() && obs.replay && obs.replay.outputActive) saveReplay(event.id).catch(() => {}); }, 6000));
    seenEvent = Math.max(seenEvent, last);
  }

  // ---- Avisos do OBS ----
  function onEvent(type, data = {}) {
    if (type === 'CurrentProgramSceneChanged') {
      const before = obs.program;
      obs.program = text(data.sceneName);
      if (obs.program === REPLAY_SCENE && before !== REPLAY_SCENE) returning = before || next;
      if (next === obs.program) next = before && before !== obs.program ? before : obs.scenes.find(name => name !== obs.program) || '';
      renderScenes();
    } else if (['SceneCreated', 'SceneRemoved', 'SceneNameChanged', 'SceneListChanged', 'StudioModeStateChanged', 'SceneTransitionListChanged'].includes(type)) readScenes().catch(() => {});
    else if (type === 'CurrentPreviewSceneChanged') { if (obs.studio && text(data.sceneName) !== obs.program) { next = text(data.sceneName); renderScenes(); } }
    else if (['StreamStateChanged', 'RecordStateChanged', 'ReplayBufferStateChanged'].includes(type)) readStatus().catch(() => {});
    else if (type === 'ReplayBufferSaved') replaySaved(data.savedReplayPath);
    else if (type === 'MediaInputPlaybackEnded') replayEnded(text(data.inputName));
    else if (type === 'InputVolumeMeters') { if (open()) meters(data.inputs); }
    else if (type === 'InputVolumeChanged' || type === 'InputMuteStateChanged') {
      const item = obs.inputs.find(entry => entry.name === text(data.inputName));
      if (!item) return;
      if (type === 'InputVolumeChanged') item.fader = mulToFader(data.inputVolumeMul);
      else item.muted = Boolean(data.inputMuted);
      renderAudio();
    } else if (['InputCreated', 'InputRemoved', 'InputNameChanged'].includes(type)) readAudio().catch(() => {});
  }
  // Medidores de áudio pesam: só com a Mesa aberta.
  const METERS = 65536;
  function follow() { applyPreview(); if (online()) link().subscribe(open() ? METERS : 0); }
  function connected() {
    follow();
    readScenes().catch(error => toast(error.message, true));
    readStatus().catch(() => {});
    readAudio().catch(() => {});
  }

  // ---- Ligações ----
  function bind() {
    document.querySelectorAll('[data-mesa-take]').forEach(node => node.addEventListener('click', guard(() => take(node.dataset.mesaTake))));
    $('#mesaTake').addEventListener('click', guard(() => take(lastTake)));
    document.querySelectorAll('[data-mesa-vinheta]').forEach(node => node.addEventListener('click', guard(async () => {
      if (!next) throw new Error('Escolha a próxima cena.');
      // O mesmo caminho da aba Estatísticas: a cena só troca quando a vinheta já está cobrindo a tela.
      const target = $('#obsSceneTarget');
      if (![...target.options].some(option => option.value === next)) target.add(new Option(next, next));
      target.value = next;
      $('#vinhetaKind').value = node.dataset.mesaVinheta;
      $('#vinhetaShowButton').click();
      target.value = '';
    })));
    [['#mesaVinhetaA', 'highlights'], ['#mesaVinhetaB', 'halftime'], ['#mesaVinhetaC', 'globoOne'], ['#mesaVinhetaE', 'globoTwo'], ['#mesaVinhetaD', 'premiere']].forEach(([selector, kind]) => $(selector).addEventListener('click', () => { $('#obsSceneTarget').value = ''; $('#vinhetaKind').value = kind; $('#vinhetaShowButton').click(); }));
    $('#mesaVinhetaHide').addEventListener('click', () => $('#vinhetaHideButton').click());
    // Modelo único (10/12): só as vinhetas do placar no ar (ou do plano B, com "via").
    const vinhetaButtons = [['#mesaVinhetaA', 'highlights'], ['#mesaVinhetaB', 'halftime'], ['#mesaVinhetaC', 'globoOne'], ['#mesaVinhetaE', 'globoTwo'], ['#mesaVinhetaD', 'premiere']]
      .map(([selector, kind]) => [$(selector), kind]).concat([...document.querySelectorAll('[data-mesa-vinheta]')].map(node => [node, node.dataset.mesaVinheta]));
    function syncVinhetas() {
      const B = window.PlacarBoardModel;
      const state = control.getState();
      if (!B || !state) return;
      vinhetaButtons.forEach(([node, kind]) => {
        if (!node) return;
        const found = B.resolveArt(state, 'vinhetaShow', kind);
        if (node.dataset.label === undefined) node.dataset.label = node.textContent;
        node.hidden = !found;
        node.textContent = node.dataset.label + (found && found.via ? ' · via ' + B.labelOf(found.model) : '');
      });
      [...$('#vinhetaKind').options].forEach(option => { option.hidden = !B.resolveArt(state, 'vinhetaShow', option.value); });
    }
    control.registerArea('mesaVinhetasModel', { render: syncVinhetas });
    $('#mesaRecord').addEventListener('click', guard(async () => {
      if (obs.record && obs.record.outputActive) { if (!confirm('Parar a gravação do OBS?')) return; await request('StopRecord'); } else await request('StartRecord');
    }));
    $('#mesaGoalHome').addEventListener('click', () => $('[data-score="home"][data-delta="1"]').click());
    $('#mesaGoalAway').addEventListener('click', () => $('[data-score="away"][data-delta="1"]').click());
    document.querySelectorAll('[data-mesa-click]').forEach(node => node.addEventListener('click', () => $(node.dataset.mesaClick).click()));
    $('#mesaClockToggle').addEventListener('click', () => control.shared.toggleClock());
    $('#mesaBoard').addEventListener('click', () => control.queuePatch({ visual: { scoreboardVisible: state().visual.scoreboardVisible === false } }));
    document.querySelectorAll('[data-mesa-live]').forEach(node => node.addEventListener('click', () => {
      if (node.dataset.mesaLive === 'board') { pickTab('board'); return; }
      pickTab('arts');
      if (control.shared.openArt) control.shared.openArt(node.dataset.mesaLive);
    }));
    $('#mesaClearNow').addEventListener('click', clearArts);
    const select = $('#mesaArtPick');
    ARTS.forEach(([selector, label]) => { if ($(selector)) select.add(new Option(label, selector)); });
    $('#mesaArtAdd').addEventListener('click', () => addArts([select.value]));
    document.querySelectorAll('[data-mesa-list]').forEach(node => node.addEventListener('click', () => addArts(LISTS[node.dataset.mesaList])));
    $('#mesaQueueClear').addEventListener('click', () => { if (queue().length && confirm('Esvaziar a fila de artes?')) setMesa({ queue: [] }); });
    // "Na fila" ao lado do mostrar de cada cartão do Ao vivo.
    ARTS.forEach(([selector]) => {
      const node = $(selector);
      if (!node) return;
      const copy = el('button', 'button ghost mesa-add', 'Na fila');
      copy.type = 'button';
      copy.title = 'Guarda esta arte, como está preenchida, na fila da Mesa';
      copy.addEventListener('click', () => addArts([selector]));
      node.insertAdjacentElement('afterend', copy);
    });
    $('#mesaReplaySave').addEventListener('click', guard(() => saveReplay(0)));
    document.querySelectorAll('[data-mesa-tab-pick]').forEach(node => node.addEventListener('click', () => { node.blur(); pickTab(node.dataset.mesaTabPick); }));
    // No celular: "Artes" nas abas de baixo é a aba Artes da Mesa, e as outras são a do placar.
    $('#liveMobileTabs').addEventListener('click', event => {
      const tab = compact() && event.target.closest('[data-live-tab]');
      if (!tab) return;
      const wanted = tab.dataset.liveTab === 'lineup' ? 'arts' : 'board';
      if (wanted !== document.body.dataset.mesaTab) pickTab(wanted);
    });
    $('#dirTake').replaceChildren(...Object.entries(TAKES).map(([value, item]) => new Option(item.label, value)));
    $('#dirTake').addEventListener('change', event => { lastTake = event.target.value; save({ take: lastTake }); renderScenes(); event.target.blur(); });
    $('#dirNext').addEventListener('change', event => { setNext(event.target.value); event.target.blur(); });
    $('#dirTakeNow').addEventListener('click', guard(() => take(lastTake)));
    $('#dirReplay').addEventListener('click', () => $('#mesaReplaySave').click());
    $('#dirToggle').addEventListener('click', () => { save({ director: $('#mesaPage').classList.contains('is-mini') }); foldDirector(); follow(); });
    $('#mesaReplayStart').addEventListener('click', guard(() => request('StartReplayBuffer')));
    $('#mesaReplayAuto').checked = Boolean(saved.autoReplay);
    $('#mesaReplayAuto').addEventListener('change', event => save({ autoReplay: event.target.checked }));
    $('#mesaReplayBack').checked = saved.replayBack !== false;
    $('#mesaReplayBack').addEventListener('change', event => save({ replayBack: event.target.checked }));
    $('#mesaPreview').value = mode();
    $('#mesaPreview').addEventListener('change', event => { save({ preview: event.target.value }); applyPreview(); });
    ['#mesaWithArt', '#mesaClear'].forEach(selector => { const key = selector.slice(1); $(selector).checked = key in saved ? Boolean(saved[key]) : selector === '#mesaWithArt'; $(selector).addEventListener('change', event => save({ [key]: event.target.checked })); });
    document.querySelectorAll('[data-mesa-jump]').forEach(node => node.addEventListener('click', () => $(node.dataset.mesaJump).scrollIntoView({ behavior: 'smooth', block: 'start' })));
    document.addEventListener('keydown', event => {
      if (!open() || ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName) || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      // Num botão escolhido pelo Tab, nos controles do placar ou das artes, o Enter é do botão.
      if (event.key === 'Enter' && compact() && event.target.matches && event.target.matches('[data-page="live"] *:focus-visible')) return;
      if (event.key === 'Enter') { event.preventDefault(); $('#mesaTake').click(); }
      else if (/^[1-9]$/.test(event.key)) setNext(obs.scenes[Number(event.key) - 1]);
      else if (event.key.toLowerCase() === 'r' && !$('#mesaReplaySave').disabled) $('#mesaReplaySave').click();
    });
  }
  function render() {
    if (!state()) return;
    watchEvents();
    if (!open()) return;
    renderGame();
    renderQueue();
    renderReplays();
    renderStatus();
  }
  control.registerArea('mesa', { render, bind, onOpen: () => { applyTab(); follow(); render(); if (online()) connected(); readOnAir(); } });
  previewLoop($('#mesaNextImage'), () => next, () => false);
  previewLoop($('#mesaProgramImage'), () => obs.program, () => Boolean(video));
  setInterval(tickThumbs, 2000);
  setInterval(() => { if (open()) { renderGame(); readOnAir(); } }, 1000);
  setInterval(() => { if (open() && online()) readStatus().catch(() => {}); else if (open()) renderStatus(); }, 2000);
  document.querySelectorAll('[data-page-target]').forEach(node => node.addEventListener('click', () => setTimeout(follow, 0)));
  foldDirector();
  new MutationObserver(applyTab).observe(document.body, { attributes: true, attributeFilter: ['data-mesa-tab'] });
  phone.addEventListener('change', foldDirector);
  // Volta à aba em que a Mesa estava.
  if (cleanTab(saved.tab) !== 'direction') control.restoreMesaTab(saved.tab);

  window.PlacarMesa = {
    tab: pickTab,
    // Botões do teclado: próxima cena e canal de áudio pelo número que a Mesa mostra.
    next: number => { const scene = obs.scenes[number - 1]; if (scene) setNext(scene); return Boolean(scene); },
    nextScene: () => next,
    program: () => obs.program,
    isArt: selector => ARTS.some(item => item[0] === selector),
    queue: (selector, prepare) => { addArts([selector], false, prepare); if (prepare && !$('#mesaWithArt').checked) toast('Ligue "Levar também a arte preparada" para ela entrar no corte.', true); },
    channel: number => (obs.inputs[number - 1] || {}).name || '', connected, event: onEvent };
})();
