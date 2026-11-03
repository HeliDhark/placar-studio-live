(function () {
  'use strict';

  // Cena live (opcional, cada peça liga sozinha): "Campo ao vivo" (rastreador do lance do SofaScore/Sportradar num
  // quadro 16:9 no visual do Modelo TV), QR de doação gerado aqui (cores, tamanho, logo e textos) e alerta de doação
  // (LivePix ou teste do painel) com nome, valor e mensagem.

  // ---- Regras puras ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const hex = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : fallback);

  // Número do jogo no link do SofaScore ("…#id:16285070"); sem número, vazio.
  function trackerEventId(url) {
    const match = text(url).match(/#id:(\d{4,12})\b/) || text(url).match(/\/event\/(\d{4,12})\b/);
    return match ? match[1] : '';
  }

  function trackerUrl(eventId) {
    return eventId ? `https://www.sofascore.com/api/v1/event/${eventId}/live-match-tracker/pt/invert-teams/false` : '';
  }

  // Campo ao vivo só com o jogo em andamento: antes do início o SofaScore ainda não entregou o campo (e o widget podia
  // ficar com o de outro jogo). Ao começar, o campo é recriado do zero.
  const fieldReady = game => {
    const period = text(game && game.match && game.match.period);
    return Boolean(period) && !['PRE_GAME', 'WARMUP'].includes(period);
  };

  // Valor em centavos → "R$ 10,00" (outras moedas: código e número).
  function formatAmount(cents, currency = 'BRL') {
    const value = (Math.max(0, Number(cents) || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return currency === 'BRL' ? `R$ ${value}` : `${currency} ${value}`;
  }

  // Altura do quadro do campo: barra (34) + faixa (6) + corpo 16:9.
  const FIELD_HEAD = 40;
  const fieldHeight = width => FIELD_HEAD + Math.round(width * 9 / 16);

  // QR do link: matriz de módulos (true = escuro). Com logo no meio, correção alta (H) para continuar lendo.
  function qrMatrix(link, withLogo) {
    const make = typeof window !== 'undefined' && window.qrcode;
    if (!make || !text(link)) return null;
    const code = make(0, withLogo ? 'H' : 'M');
    code.addData(text(link));
    code.make();
    const size = code.getModuleCount();
    return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
  }

  window.PlacarLiveWidgetsRules = { trackerEventId, trackerUrl, fieldReady, formatAmount, fieldHeight, qrMatrix };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const ALERT_MS = 9000;
  const TRACKER_WIDTH = 620;
  const ALERT_OUT_MS = 450;
  let root = null;
  let fieldKey = '';
  let qrKey = '';
  let alertSeen = null;
  let alertTimer = null;
  let chatKey = '';
  const safeUrl = value => (/^https?:\/\/[^\s]+$/i.test(text(value)) ? text(value) : '');

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  function teamStrip(game) {
    if (root && root.classList.contains('is-geo')) return geoTeamStrip(game);
    const teams = (game && game.teams) || {};
    const colors = side => (window.Placar && window.Placar.model3TeamColors ? window.Placar.model3TeamColors(teams[side] && teams[side].primary, side) : { light: '#c4161c', dark: '#111111' });
    return `linear-gradient(90deg, ${colors('home').light}, ${colors('home').dark} 50%, ${colors('away').light})`;
  }

  function geoTeamStrip(game) {
    const teams = (game && game.teams) || {};
    const lift = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack;
    const color = side => {
      const raw = hex(teams[side] && teams[side].primary, side === 'home' ? '#e33b2f' : '#1769d2');
      return lift ? lift(raw) : raw;
    };
    return `linear-gradient(90deg, ${color('home')} 50%, ${color('away')} 50%)`;
  }

  function ensureRoot(isGeo = false) {
    if (!root || !root.isConnected) {
      root = make('lw-root', document.getElementById('overlayRoot') || document.body);
    }
    root.classList.toggle('is-geo', isGeo);
    const family = isGeo ? '' : textFont();
    root.style.fontFamily = family || '';
    return root;
  }

  function box(className, title, accent) {
    const node = make(`lw-box ${className}`, root);
    const bar = make('lw-bar', node);
    bar.append(document.createTextNode(`${title} `));
    if (accent) make('lw-accent', bar, 'b').textContent = accent;
    make('lw-strip', node);
    return node;
  }

  function renderField(module, game) {
    const old = root.querySelector('.lw-field');
    const eventId = trackerEventId(game && game.sofascore && game.sofascore.url);
    const width = Math.max(320, Math.min(1600, Number(module.width) || 556));
    const ready = fieldReady(game);
    const key = JSON.stringify([module.enabled, eventId, width, ready]);
    if (!module.enabled) { if (old) old.remove(); fieldKey = ''; return; }
    let node = old;
    if (key !== fieldKey || !node) {
      if (old) old.remove();
      node = box('lw-field', 'CAMPO', 'AO VIVO');
      make('lw-live', node.querySelector('.lw-bar'), 'span').textContent = 'AO VIVO';
      const body = make('lw-field-body', node);
      body.style.height = `${fieldHeight(width) - FIELD_HEAD}px`;
      if (eventId && ready) {
        // O widget da Sportradar é 16:9 e só desenha a partir de ~600 px de largura (o máximo dele é 620): roda com
        // 620 × 349 e a escala leva exatamente ao corpo 16:9 do quadro, sem corte.
        const frame = make('lw-field-frame', body, 'iframe');
        const scale = width / TRACKER_WIDTH;
        frame.src = trackerUrl(eventId);
        frame.setAttribute('scrolling', 'no');
        frame.setAttribute('allowtransparency', 'true');
        frame.style.width = `${TRACKER_WIDTH}px`;
        frame.style.height = `${Math.round(TRACKER_WIDTH * 9 / 16)}px`;
        frame.style.transform = `scale(${scale.toFixed(4)})`;
        frame.style.top = '0px';
      } else make('lw-empty', body).textContent = eventId ? 'O campo entra quando o jogo começar' : 'Cole o link do jogo no SofaScore';
      fieldKey = key;
    }
    node.style.left = `${Number(module.x) || 0}px`;
    node.style.top = `${Number(module.y) || 0}px`;
    node.style.width = `${width}px`;
    node.style.height = `${fieldHeight(width)}px`;
    node.querySelector('.lw-strip').style.background = teamStrip(game);
  }

  function crestOf(game, side) {
    const team = game && game.teams && game.teams[side];
    return team && team.crest ? team.crest : '';
  }

  function renderQr(module, game) {
    const old = root.querySelector('.lw-qr');
    if (!module.enabled) { if (old) old.remove(); qrKey = ''; return; }
    const size = Math.max(140, Math.min(600, Number(module.size) || 216));
    const fg = hex(module.fg, '#111111');
    const bg = hex(module.bg, '#ffffff');
    const logo = module.logo === 'home' || module.logo === 'away' ? crestOf(game, module.logo) : '';
    const key = JSON.stringify([module.link, size, fg, bg, logo, module.title, module.accent, module.caption]);
    let node = old;
    if (key !== qrKey || !node) {
      if (old) old.remove();
      node = box('lw-qr', text(module.title) || 'MANDE SEU', text(module.accent) || 'PIX');
      const body = make('lw-qr-body', node);
      const matrix = qrMatrix(module.link, Boolean(logo));
      const inner = size - 24;
      // Em SVG (vetor): nítido em qualquer tamanho e fora do anti-serrilhado do placar, que estica todo canvas para a
      // tela inteira. Margem de 2 módulos (a "zona quieta" mínima que os celulares leem bem).
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'lw-qr-code');
      svg.setAttribute('width', String(inner));
      svg.setAttribute('height', String(inner));
      svg.setAttribute('shape-rendering', 'crispEdges');
      const count = matrix ? matrix.length + 4 : 1;
      svg.setAttribute('viewBox', `0 0 ${count} ${count}`);
      const back = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      back.setAttribute('width', String(count));
      back.setAttribute('height', String(count));
      back.setAttribute('fill', bg);
      svg.appendChild(back);
      if (matrix) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('fill', fg);
        path.setAttribute('d', matrix.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 2} ${r + 2}h1v1h-1z` : ''))).join(''));
        svg.appendChild(path);
      }
      body.appendChild(svg);
      if (!matrix) make('lw-empty', body).textContent = 'Coloque o link da doação';
      if (logo && matrix) {
        const badge = make('lw-qr-logo', body, 'img');
        badge.referrerPolicy = 'no-referrer';
        badge.src = logo;
        badge.style.width = badge.style.height = `${Math.round(inner * 0.22)}px`;
        badge.style.background = bg;
      }
      const caption = text(module.caption);
      if (caption) make('lw-qr-caption', node).textContent = caption;
      qrKey = key;
    }
    node.style.left = `${Number(module.x) || 0}px`;
    node.style.top = `${Number(module.y) || 0}px`;
    node.style.width = `${size}px`;
    node.querySelector('.lw-strip').style.background = teamStrip(game);
  }

  // Alerta: só pedidos novos (abrir o placar com um pedido antigo não toca); um de cada vez, a última vence.
  function renderAlert(module, request, game) {
    const id = Number(request && request.id) || 0;
    if (alertSeen === null) { alertSeen = id; return; }
    if (!module.enabled || !id || id === alertSeen || request.action !== 'show') { alertSeen = id || alertSeen; return; }
    alertSeen = id;
    const old = root.querySelector('.lw-alert');
    if (old) old.remove();
    clearTimeout(alertTimer);
    const node = make('lw-alert', root);
    node.style.left = `${Number(module.x) || 0}px`;
    node.style.top = `${Number(module.y) || 0}px`;
    const head = make('lw-alert-head', node);
    head.append(document.createTextNode('PIX '));
    make('lw-accent', head, 'b').textContent = 'RECEBIDO';
    make('lw-strip', node).style.background = teamStrip(game);
    const body = make('lw-alert-body', node);
    make('lw-alert-amount', body).textContent = formatAmount(request.amount, request.currency);
    make('lw-alert-name', body).textContent = text(request.name).toLocaleUpperCase('pt-BR') || 'ANÔNIMO';
    if (text(request.message)) make('lw-alert-message', node).textContent = text(request.message);
    requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('is-in')));
    alertTimer = setTimeout(() => {
      node.classList.remove('is-in');
      node.classList.add('is-out');
      setTimeout(() => node.remove(), ALERT_OUT_MS);
    }, ALERT_MS);
  }

  // Chat: o link do chat (YouTube, Twitch etc.) num quadro no estilo do placar; sem link próprio, o do "Background e chat".
  function renderChat(module, game, fallbackUrl) {
    const old = root.querySelector('.lw-chat');
    const url = safeUrl(module.url) || safeUrl(fallbackUrl);
    if (!module.enabled) { if (old) old.remove(); chatKey = ''; return; }
    const width = Math.max(200, Math.min(1920, Number(module.width) || 1848));
    const height = Math.max(80, Math.min(1080, Number(module.height) || 180));
    let node = old;
    if (chatKey !== url || !node) {
      if (old) old.remove();
      node = box('lw-chat', 'CHAT', '');
      const body = make('lw-chat-body', node);
      if (url) {
        const frame = make('lw-chat-frame', body, 'iframe');
        frame.title = 'Chat da transmissão';
        frame.setAttribute('scrolling', 'no');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        frame.src = url;
      } else make('lw-empty', body).textContent = 'Coloque o link do chat';
      chatKey = url;
    }
    node.style.left = `${Number(module.x) || 0}px`;
    node.style.top = `${Number(module.y) || 0}px`;
    node.style.width = `${width}px`;
    node.style.height = `${height}px`;
    node.querySelector('.lw-chat-body').style.background = hex(module.surface, '#161616');
    node.querySelector('.lw-strip').style.background = teamStrip(game);
  }

  // module: modules.liveScene da cena; game: jogo do placar da cena; donation: visual.donationShow;
  // chatUrl: link do chat do módulo "Background e chat" (usado quando o chat da cena live não tem link próprio).
  function update(module = {}, game = null, donation = {}, chatUrl = '', template = 'tv') {
    const field = module.field || {};
    const qr = module.qr || {};
    const alert = module.alert || {};
    const chat = module.chat || {};
    if (!field.enabled && !qr.enabled && !alert.enabled && !chat.enabled && !root) { alertSeen = Number(donation && donation.id) || 0; return; }
    ensureRoot(template === 'geometrico');
    renderField(field, game);
    renderQr(qr, game);
    renderChat(chat, game, chatUrl);
    renderAlert(alert, donation || {}, game);
  }

  window.PlacarLiveWidgets = { update };
})();
