(function () {
  'use strict';

  // Remover placar (OBS): o painel conversa direto com o OBS pelo WebSocket (v5), tira uma foto da fonte com o jogo,
  // o usuário marca o placar da emissora na foto e cada recorte vira um filtro "Shader Filter" na fonte, com o efeito
  // public/obs/remover-placar.shader. Os recortes moram no próprio OBS (filtros "Remover placar N"); nada fica no placar.
  // Mockup aprovado em 2026-11-08: imagens-obs/remover-placar-mockup.html.

  const PREFIX = 'Remover placar';
  const MODES = ['Copiar de ao lado', 'Preencher', 'Desfocar', 'Mostrar'];
  const clampInt = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value) || 0)));

  // ---- Regras puras (testadas) ----
  // Retângulo dentro da imagem e com tamanho mínimo.
  function clampRect(rect, size) {
    const w = clampInt(rect.w, 4, size.w);
    const h = clampInt(rect.h, 4, size.h);
    return { x: clampInt(rect.x, 0, size.w - w), y: clampInt(rect.y, 0, size.h - h), w, h };
  }
  // De onde copiar, de saída: embaixo do recorte se couber; senão em cima; senão do lado com mais espaço.
  function defaultOffset(rect, size) {
    const gap = 8;
    if (rect.y + 2 * rect.h + gap <= size.h) return { dx: 0, dy: rect.h + gap };
    if (rect.y - rect.h - gap >= 0) return { dx: 0, dy: -(rect.h + gap) };
    return rect.x + rect.w / 2 > size.w / 2 ? { dx: -(rect.w + gap), dy: 0 } : { dx: rect.w + gap, dy: 0 };
  }
  // Configuração do filtro no OBS (nomes = os uniforms do shader).
  function filterSettings(cut, shaderText) {
    const settings = {
      Esquerda: cut.x, Topo: cut.y, Largura: cut.w, Altura: cut.h,
      Arredondado: clampInt(cut.radius, 0, 80), Suave: clampInt(cut.soft, 0, 40),
      DeslocX: Math.round(cut.dx || 0), DeslocY: Math.round(cut.dy || 0), Modo: clampInt(cut.mode, 0, 3)
    };
    if (shaderText !== undefined) Object.assign(settings, { from_file: false, override_entire_effect: false, shader_text: shaderText });
    return settings;
  }
  // Recorte lido de um filtro do OBS (só os nossos: Shader Filter com o nome "Remover placar ...").
  function cutFromFilter(filter) {
    if (!filter || filter.filterKind !== 'shader_filter' || !String(filter.filterName || '').startsWith(PREFIX)) return null;
    const s = filter.filterSettings || {};
    const num = (key, fallback) => (Number.isFinite(Number(s[key])) ? Number(s[key]) : fallback);
    return {
      name: filter.filterName, enabled: filter.filterEnabled !== false,
      x: num('Esquerda', 40), y: num('Topo', 30), w: num('Largura', 360), h: num('Altura', 90),
      radius: num('Arredondado', 6), soft: num('Suave', 6), dx: num('DeslocX', 0), dy: num('DeslocY', 96), mode: num('Modo', 0)
    };
  }
  // Próximo nome livre: "Remover placar 1", "Remover placar 2"...
  function nextName(cuts) {
    const used = new Set(cuts.map(cut => cut.name));
    let n = 1;
    while (used.has(`${PREFIX} ${n}`)) n += 1;
    return `${PREFIX} ${n}`;
  }
  // Autenticação do obs-websocket v5: base64(sha256(base64(sha256(senha + salt)) + challenge)).
  async function authString(password, salt, challenge, subtle = crypto.subtle) {
    const b64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
    const sha = text => subtle.digest('SHA-256', new TextEncoder().encode(text));
    const secret = b64(await sha(password + salt));
    return b64(await sha(secret + challenge));
  }

  window.PlacarObsRemoverRules = { clampRect, defaultOffset, filterSettings, cutFromFilter, nextName, authString, MODES };
  if (typeof document === 'undefined' || !document.getElementById('obsRemoverPage')) return;

  // ---- Conexão com o OBS ----
  const $ = selector => document.querySelector(selector);
  const STORE = 'placar.obsRemover';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
  const save = patch => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(saved, patch))); } catch {} };

  // Avisos do OBS: cenas, fontes, transições, saídas, itens, mídia e modo estúdio.
  const EVENTS = 4 | 8 | 16 | 64 | 128 | 256 | 1024;
  let socket = null;
  let refused = false;
  let seq = 0;
  const pending = new Map();
  let shaderText = '';
  let cuts = [];
  let selected = '';
  let photo = null; // { w, h }

  function status(text, tone = '') {
    const node = $('#obsStatus');
    node.textContent = text;
    node.dataset.tone = tone;
  }

  function request(requestType, requestData = {}) {
    return new Promise((resolve, reject) => {
      if (!socket || socket.readyState !== 1) { reject(new Error('Sem conexão com o OBS.')); return; }
      seq += 1;
      const requestId = `r${seq}`;
      pending.set(requestId, { resolve, reject });
      socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => { if (pending.has(requestId)) { pending.delete(requestId); reject(new Error(`O OBS não respondeu (${requestType}).`)); } }, 10000);
    });
  }

  // Painel aberto pelo link de fora: a ponte do servidor fala com o OBS (a senha fica no computador do placar).
  const viaBridge = location.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  function connect() {
    if (socket) { const old = socket; socket = null; try { old.close(); } catch {} }
    const url = viaBridge ? `wss://${location.host}/obs-bridge` : $('#obsUrl').value.trim() || 'ws://127.0.0.1:4455';
    const password = viaBridge ? '' : $('#obsPassword').value;
    if (!viaBridge) save({ url, password: $('#obsRemember').checked ? password : '', remember: $('#obsRemember').checked });
    status('Conectando...');
    let ws;
    try { ws = new WebSocket(url); } catch (error) { status(`Endereço inválido: ${error.message}`, 'bad'); return; }
    socket = ws;
    ws.onmessage = async message => {
      const data = JSON.parse(message.data);
      if (data.op === 0) {
        const auth = data.d.authentication;
        const identify = { rpcVersion: 1, eventSubscriptions: EVENTS };
        if (auth) {
          if (!password) { status('O OBS pede senha: digite a senha do WebSocket.', 'bad'); refused = true; ws.close(); return; }
          identify.authentication = await authString(password, auth.salt, auth.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d: identify }));
      } else if (data.op === 2) {
        // O OBS repete este aviso quando mudamos o que queremos ouvir (medidores): só o primeiro é a conexão.
        if (ws.identified) return;
        ws.identified = true;
        onConnected().catch(error => status(error.message, 'bad'));
      } else if (data.op === 5) {
        if (window.PlacarObsScene) window.PlacarObsScene.changed(data.d.eventType);
        if (window.PlacarMesa) window.PlacarMesa.event(data.d.eventType, data.d.eventData || {});
      } else if (data.op === 7) {
        const wait = pending.get(data.d.requestId);
        if (!wait) return;
        pending.delete(data.d.requestId);
        if (data.d.requestStatus && data.d.requestStatus.result) wait.resolve(data.d.responseData || {});
        else wait.reject(new Error((data.d.requestStatus && data.d.requestStatus.comment) || `Falhou: ${data.d.requestType}`));
      }
    };
    ws.onclose = event => {
      if (socket !== ws) return;
      socket = null;
      setConnected(false);
      if (event.code === 4009) refused = true;
      if (viaBridge) {
        refused = event.code === 4102;
        status({ 4100: 'A ponte do OBS está desligada. No computador do placar: página OBS › "Usar a Mesa e o OBS pelo link de fora".', 4102: 'Senha do OBS errada. No computador do placar, conecte de novo na página OBS.', 4103: 'Já há 4 painéis de fora usando o OBS.' }[event.code] || 'O OBS não respondeu. Confira se ele está aberto no computador do placar e com o WebSocket ligado.', 'bad');
        return;
      }
      status(event.code === 4009 ? 'Senha errada.' : 'Desconectado do OBS. Confira se o OBS está aberto e o WebSocket ligado (Ferramentas → Configurações do WebSocket).', 'bad');
    };
    ws.onerror = () => {};
  }

  window.PlacarObsRemote = viaBridge;
  // Outras partes do painel (vinhetas e transição) usam a mesma ligação com o OBS.
  window.PlacarObsLink = { request, connected: () => Boolean(socket && socket.readyState === 1), cuts: () => ({ cuts, photo }), addCut: cut => createCut(cut, true), subscribe: extra => { if (socket && socket.readyState === 1) socket.send(JSON.stringify({ op: 3, d: { eventSubscriptions: EVENTS | extra } })); } };

  function setConnected(on) {
    document.querySelectorAll('#obsRemoverPage,.obs-linked').forEach(node => node.classList.toggle('is-connected', on));
    $('#obsConnect').textContent = on ? 'Reconectar' : 'Conectar';
  }

  async function onConnected() {
    setConnected(true);
    if (!viaBridge) rememberBridge().catch(() => {});
    const version = await request('GetVersion');
    const kinds = await request('GetSourceFilterKindList').catch(() => ({ sourceFilterKinds: [] }));
    const hasShader = (kinds.sourceFilterKinds || []).includes('shader_filter');
    status(`Conectado · OBS ${version.obsVersion}${hasShader ? ' · Shader Filter instalado' : ' · FALTA o plugin Shader Filter (obs-shaderfilter)'}`, hasShader ? 'ok' : 'bad');
    if (!shaderText) shaderText = await (await fetch('obs/remover-placar.shader', { cache: 'no-store' })).text();
    const list = await request('GetInputList');
    const select = $('#obsSource');
    const inputs = (list.inputs || []).map(input => input.inputName).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    select.innerHTML = '<option value="">Escolha a fonte com o jogo</option>' + inputs.map(name => `<option>${escapeHtml(name)}</option>`).join('');
    if (saved.source && inputs.includes(saved.source)) select.value = saved.source;
    if (window.PlacarObsScene) window.PlacarObsScene.connected();
    if (window.PlacarMesa) window.PlacarMesa.connected();
    await loadSource();
  }

  const escapeHtml = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const source = () => $('#obsSource').value;

  async function loadSource() {
    cuts = [];
    selected = '';
    photo = null;
    renderCuts();
    drawStage();
    if (!source()) return;
    save({ source: source() });
    const list = await request('GetSourceFilterList', { sourceName: source() });
    cuts = (list.filters || []).map(cutFromFilter).filter(Boolean);
    selected = cuts.length ? cuts[0].name : '';
    renderCuts();
    await takePhoto();
  }

  async function takePhoto() {
    if (!source()) { status('Escolha a fonte com o jogo.', 'bad'); return; }
    const shot = await request('GetSourceScreenshot', { sourceName: source(), imageFormat: 'jpg', imageCompressionQuality: 85 });
    const img = $('#obsPhoto');
    await new Promise(resolve => { img.onload = resolve; img.onerror = resolve; img.src = shot.imageData; });
    photo = img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null;
    $('#obsStage').classList.toggle('has-photo', Boolean(photo));
    drawStage();
  }

  // ---- Recortes: lista ----
  function renderCuts() {
    const box = $('#obsCuts');
    box.textContent = '';
    if (!cuts.length) box.innerHTML = '<p class="hint">Nenhum recorte nesta fonte. Arraste na foto em volta do placar da emissora.</p>';
    cuts.forEach(cut => {
      const item = document.createElement('div');
      item.className = `obs-cut${cut.name === selected ? ' is-selected' : ''}`;
      item.innerHTML = `<div class="obs-cut-head"><b>${escapeHtml(cut.name)}</b><small>x ${cut.x} · y ${cut.y} · ${cut.w} × ${cut.h}</small>
          <label class="switch"><input type="checkbox" data-act="enabled"${cut.enabled ? ' checked' : ''}><span></span></label></div>
        <div class="obs-seg">${MODES.map((label, i) => `<button type="button" data-mode="${i}" class="${cut.mode === i ? 'on' : ''}">${label}</button>`).join('')}</div>
        <label class="obs-slider">Borda suave<input type="range" min="0" max="40" value="${cut.soft}" data-act="soft"><output>${cut.soft} px</output></label>
        <label class="obs-slider">Cantos<input type="range" min="0" max="80" value="${cut.radius}" data-act="radius"><output>${cut.radius} px</output></label>
        ${cut.mode === 0 ? '<p class="hint">De onde copiar: arraste o quadro pontilhado verde na foto.</p>' : ''}
        <div class="button-row"><button type="button" class="button danger ghost" data-act="delete">Excluir</button></div>`;
      item.addEventListener('click', event => { if (selected !== cut.name && !event.target.closest('[data-act],[data-mode]')) { selected = cut.name; renderCuts(); drawStage(); } });
      item.querySelector('[data-act="enabled"]').addEventListener('change', event => {
        cut.enabled = event.target.checked;
        request('SetSourceFilterEnabled', { sourceName: source(), filterName: cut.name, filterEnabled: cut.enabled }).catch(error => { cut.enabled = !cut.enabled; renderCuts(); status(error.message, 'bad'); });
      });
      item.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
        cut.mode = Number(button.dataset.mode);
        selected = cut.name;
        push(cut);
        renderCuts();
        drawStage();
      }));
      item.querySelectorAll('input[type=range]').forEach(input => input.addEventListener('input', () => {
        cut[input.dataset.act] = Number(input.value);
        input.nextElementSibling.textContent = `${input.value} px`;
        push(cut);
      }));
      item.querySelector('[data-act="delete"]').addEventListener('click', async () => {
        try { await request('RemoveSourceFilter', { sourceName: source(), filterName: cut.name }); } catch (error) { status(error.message, 'bad'); return; }
        cuts = cuts.filter(other => other !== cut);
        if (selected === cut.name) selected = cuts.length ? cuts[0].name : '';
        renderCuts();
        drawStage();
      });
      box.appendChild(item);
    });
  }

  // Manda o recorte para o OBS (no máximo ~12 vezes por segundo enquanto arrasta).
  const timers = new Map();
  function push(cut) {
    clearTimeout(timers.get(cut.name));
    timers.set(cut.name, setTimeout(() => {
      request('SetSourceFilterSettings', { sourceName: source(), filterName: cut.name, filterSettings: filterSettings(cut), overlay: true }).catch(error => status(error.message, 'bad'));
    }, 80));
  }

  // whole: recorte completo (de um modelo salvo); senão só o retângulo arrastado.
  async function createCut(rect, whole = false) {
    const before = selected;
    const cut = whole ? { ...rect, name: nextName(cuts), enabled: true } : { name: nextName(cuts), enabled: true, ...rect, ...defaultOffset(rect, photo), radius: 6, soft: 6, mode: 0 };
    cuts.push(cut);
    selected = cut.name;
    renderCuts();
    drawStage();
    try {
      await request('CreateSourceFilter', { sourceName: source(), filterName: cut.name, filterKind: 'shader_filter', filterSettings: filterSettings(cut, shaderText) });
      // De novo só os números: garante que valem depois que o efeito compila.
      await request('SetSourceFilterSettings', { sourceName: source(), filterName: cut.name, filterSettings: filterSettings(cut), overlay: true });
    } catch (error) {
      // O OBS recusou: o recorte sai da lista.
      cuts = cuts.filter(other => other !== cut);
      selected = before;
      renderCuts();
      drawStage();
      status(`Não deu para criar o filtro: ${error.message}`, 'bad');
      if (whole) throw error;
    }
  }

  // ---- Foto: marcar, mover, redimensionar e escolher de onde copiar ----
  const scale = () => (photo ? $('#obsPhoto').clientWidth / photo.w : 1);
  function drawStage() {
    const layer = $('#obsRects');
    layer.textContent = '';
    if (!photo) return;
    const k = scale();
    const box = (className, x, y, w, h, label) => {
      const node = document.createElement('div');
      node.className = className;
      Object.assign(node.style, { left: `${x * k}px`, top: `${y * k}px`, width: `${w * k}px`, height: `${h * k}px` });
      if (label) node.innerHTML = `<span class="obs-tag">${escapeHtml(label)}</span>`;
      layer.appendChild(node);
      return node;
    };
    cuts.forEach(cut => {
      const isSel = cut.name === selected;
      if (isSel && cut.mode === 0) box('obs-rect is-source', cut.x + cut.dx, cut.y + cut.dy, cut.w, cut.h, 'copiar daqui').dataset.drag = 'source';
      const node = box(`obs-rect${isSel ? ' is-selected' : ''}${cut.enabled ? '' : ' is-off'}`, cut.x, cut.y, cut.w, cut.h, `${cut.name.replace(PREFIX, 'Recorte')} · ${cut.w} × ${cut.h}`);
      node.dataset.cut = cut.name;
      node.dataset.drag = 'move';
      if (isSel) ['nw', 'ne', 'sw', 'se'].forEach(corner => { const h = document.createElement('i'); h.className = `obs-handle is-${corner}`; h.dataset.drag = corner; node.appendChild(h); });
    });
  }

  function stagePoint(event) {
    const r = $('#obsPhoto').getBoundingClientRect();
    const k = scale();
    return { x: (event.clientX - r.left) / k, y: (event.clientY - r.top) / k };
  }

  function startDrag(event) {
    if (!photo || event.button !== 0) return;
    event.preventDefault();
    const start = stagePoint(event);
    const kind = event.target.dataset.drag || '';
    const rectNode = event.target.closest('[data-cut]');
    if (rectNode && rectNode.dataset.cut !== selected) { selected = rectNode.dataset.cut; renderCuts(); }
    const cut = cuts.find(item => item.name === selected);
    const before = cut ? { ...cut } : null;
    let draft = null;
    const move = moveEvent => {
      const p = stagePoint(moveEvent);
      const dx = Math.round(p.x - start.x);
      const dy = Math.round(p.y - start.y);
      if (kind === 'source' && cut) { cut.dx = before.dx + dx; cut.dy = before.dy + dy; push(cut); }
      else if (kind === 'move' && cut) { Object.assign(cut, clampRect({ ...before, x: before.x + dx, y: before.y + dy }, photo)); push(cut); }
      else if (/^(nw|ne|sw|se)$/.test(kind) && cut) {
        let { x, y, w, h } = before;
        if (kind.includes('w')) { x += dx; w -= dx; } else w += dx;
        if (kind.includes('n')) { y += dy; h -= dy; } else h += dy;
        Object.assign(cut, clampRect({ x, y, w, h }, photo));
        push(cut);
      } else if (!kind) {
        draft = clampRect({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }, photo);
        drawStage();
        const k = scale();
        const node = document.createElement('div');
        node.className = 'obs-rect is-draft';
        Object.assign(node.style, { left: `${draft.x * k}px`, top: `${draft.y * k}px`, width: `${draft.w * k}px`, height: `${draft.h * k}px` });
        $('#obsRects').appendChild(node);
        return;
      }
      drawStage();
      renderCutsInfo();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (draft && draft.w >= 8 && draft.h >= 8) createCut(draft);
      else { drawStage(); renderCuts(); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // Durante o arrasto só atualiza o texto da posição (sem refazer a lista).
  function renderCutsInfo() {
    const cut = cuts.find(item => item.name === selected);
    const node = document.querySelector('.obs-cut.is-selected small');
    if (cut && node) node.textContent = `x ${cut.x} · y ${cut.y} · ${cut.w} × ${cut.h}`;
  }

  // ---- Ponte para o link de fora ----
  async function bridge(body) {
    const reply = await fetch('/api/obs-bridge', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const data = await reply.json();
    if (!reply.ok) throw new Error(data.message || 'Não foi possível.');
    return data;
  }
  // Conectou com a ponte ligada: guarda no servidor o endereço e a senha que funcionaram.
  const rememberBridge = async () => { if ($('#obsBridge').checked) await bridge({ enabled: true, url: $('#obsUrl').value.trim() || 'ws://127.0.0.1:4455', password: $('#obsPassword').value }); };
  if (viaBridge) {
    $('#obsBridgeBox').hidden = true;
    ['#obsUrl', '#obsPassword'].forEach(selector => { $(selector).closest('.form-grid').hidden = true; });
    [$('#obsRemember'), $('#obsAuto')].forEach(node => { node.closest('label').hidden = true; });
  } else {
    bridge().then(data => { $('#obsBridge').checked = data.enabled; }).catch(() => {});
    $('#obsBridge').addEventListener('change', async event => {
      const on = event.target.checked;
      try {
        if (on && !(socket && socket.readyState === 1)) throw new Error('Conecte o OBS aqui primeiro; a ponte usa o endereço e a senha que funcionaram.');
        if (on) await rememberBridge(); else await bridge({ enabled: false });
        status(on ? 'Ponte ligada: a Mesa funciona pelo link de fora.' : 'Ponte desligada e senha apagada do servidor.', 'ok');
      } catch (error) { event.target.checked = !on; status(error.message, 'bad'); }
    });
  }

  // ---- Ligações ----
  // No celular (rede da casa), o OBS é o do computador que serve o painel.
  const here = ['localhost', '127.0.0.1', ''].includes(location.hostname) || location.protocol === 'https:' ? '127.0.0.1' : location.hostname;
  $('#obsUrl').value = saved.url || `ws://${here}:4455`;
  $('#obsPassword').value = saved.password || '';
  $('#obsRemember').checked = Boolean(saved.remember);
  $('#obsAuto').checked = Boolean(saved.auto);
  $('#obsAuto').addEventListener('change', event => save({ auto: event.target.checked }));
  $('#obsConnect').addEventListener('click', () => { refused = false; connect(); });
  $('#obsPassword').addEventListener('keydown', event => { if (event.key === 'Enter') { refused = false; connect(); } });
  $('#obsSource').addEventListener('change', () => loadSource().catch(error => status(error.message, 'bad')));
  $('#obsShot').addEventListener('click', () => takePhoto().catch(error => status(error.message, 'bad')));
  $('#obsAllOff').addEventListener('click', () => {
    const sourceName = source();
    Promise.all(cuts.map(cut => request('SetSourceFilterEnabled', { sourceName, filterName: cut.name, filterEnabled: false }).then(() => { cut.enabled = false; return ''; }, () => cut.name))).then(failed => {
      failed = failed.filter(Boolean);
      if (failed.length) status(`O OBS não desligou: ${failed.join(', ')}.`, 'bad');
      renderCuts();
      drawStage();
    });
  });
  $('#obsStage').addEventListener('pointerdown', startDrag);
  window.addEventListener('resize', drawStage);
  document.querySelectorAll('[data-page-target="obsremove"]').forEach(button => button.addEventListener('click', () => setTimeout(drawStage, 0)));
  status('Desconectado. Ligue o WebSocket no OBS (Ferramentas → Configurações do WebSocket) e clique em Conectar.');
  // Conectar sozinho: ao abrir e, se o OBS ainda não estava aberto, de novo a cada 15 s (senha errada para as tentativas).
  const autoConnect = () => { if ((saved.auto || viaBridge) && !socket && !refused) connect(); };
  setTimeout(autoConnect, 0);
  setInterval(autoConnect, 15000);
})();
