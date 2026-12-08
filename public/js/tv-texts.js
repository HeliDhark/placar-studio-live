(function () {
  'use strict';

  // Textos do Modelo TV (conceitos aprovados): GC de nome (caixa azul com o nome e a faixa escura da segunda linha),
  // lower third de uso geral (caixa azul do assunto e a faixa escura do texto em até duas linhas), GC de entrevista
  // (escudo do time + nome + função) e lower third de resultado (escudos, siglas e placar + texto). Um de cada vez.

  // ---- Regras puras ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  // GC de nome e de entrevista com até 3 pessoas (pedido antigo, sem "people", vira uma pessoa).
  // Posição: 'auto' (pela quantidade) ou escolhida: 'left', 'center', 'right'.
  const GC_MAX_PEOPLE = 3;
  const GC_GAP = 40;
  const GC_POSITIONS = ['left', 'center', 'right'];
  const positionOf = value => (GC_POSITIONS.includes(value) ? value : 'auto');
  const peopleOf = request => {
    const req = request || {};
    const list = Array.isArray(req.people) && req.people.length ? req.people : [req];
    return list.filter(person => person && text(person.name)).slice(0, GC_MAX_PEOPLE);
  };
  function gcSlots(positions) {
    const automatic = { 1: ['left'], 2: ['left', 'right'], 3: ['left', 'center', 'right'] }[positions.length] || GC_POSITIONS;
    const taken = new Set(positions.filter(position => GC_POSITIONS.includes(position)));
    return positions.map(position => {
      if (GC_POSITIONS.includes(position)) return position;
      const free = automatic.find(slot => !taken.has(slot)) || GC_POSITIONS.find(slot => !taken.has(slot)) || 'left';
      taken.add(free);
      return free;
    });
  }
  // Deslocamento de um GC que vai de "left" a "right" (px da tela) desenhado à esquerda.
  function gcShift(position, left, right) {
    if (position === 'right') return 1920 - left - right;
    if (position === 'center') return 960 - (left + right) / 2;
    return 0;
  }
  // Largura máxima da caixa para caberem "count" GCs lado a lado (margens iguais nos dois lados).
  function gcBoxMax(count, left, boxLeft, max) {
    const per = (1920 - 2 * left - (count - 1) * GC_GAP) / Math.max(1, count);
    return Math.min(max, Math.floor(per - (boxLeft - left)));
  }
  const nameSnapshot = request => {
    const people = peopleOf(request).map(person => ({ name: upper(person.name), line: upper(person.line), position: positionOf(person.position) }));
    return { name: people[0] ? people[0].name : '', line: people[0] ? people[0].line : '', people };
  };
  const textSnapshot = request => ({ topic: upper(request && request.topic), body: upper(request && request.body) });

  const validHex = value => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : '');
  const POSITION_ROLES = { GK: 'GOLEIRO', DF: 'DEFENSOR', MF: 'MEIA', FW: 'ATACANTE' };
  const roleFor = position => POSITION_ROLES[position] || '';

  // Entrevista: nome e função digitados (ou do jogador escolhido), escudo do time do lado no jogo da cena.
  function interviewSnapshot(request, game) {
    const people = peopleOf(request).map(person => {
      const side = person.side === 'away' ? 'away' : 'home';
      const team = (game && game.teams && game.teams[side]) || {};
      const color = validHex(team.primary) || (side === 'home' ? '#2f59c4' : '#e10600');
      return { name: upper(person.name), role: upper(person.role), crest: text(team.crest), abbr: upper(team.abbr) || (side === 'home' ? 'CAS' : 'FOR'), color, stripColors: window.Placar && window.Placar.geoStripColors ? window.Placar.geoStripColors(team) : null, side, position: positionOf(person.position) };
    });
    return { ...(people[0] || { name: '', role: '', crest: '', abbr: '', color: '#2f59c4', side: 'home' }), people };
  }

  // Resultado: o jogo da cena (times e placar atuais) ou outro jogo (times do Banco e placar digitado).
  function resultSnapshot(request, game, catalog) {
    const req = request || {};
    const fromTeam = (team, fallback) => ({ abbr: upper(team.abbr) || upper(team.name).slice(0, 3) || fallback, crest: text(team.crest), color: validHex(team.primary) || '#333333', stripColors: window.Placar && window.Placar.geoStripColors ? window.Placar.geoStripColors(team) : null });
    let home;
    let away;
    let scores;
    // Título (Geométrico): campeonato e rodada do jogo da cena; outro jogo usa o digitado.
    let title = upper(req.title);
    if (req.mode === 'other') {
      const teams = (catalog && catalog.teams) || [];
      const h = teams.find(item => item.id === req.homeId) || (!req.homeId && text(req.homeName) ? { name: req.homeName } : null);
      const a = teams.find(item => item.id === req.awayId) || (!req.awayId && text(req.awayName) ? { name: req.awayName } : null);
      if (!h || !a) return null;
      home = fromTeam(h, 'CAS');
      away = fromTeam(a, 'FOR');
      scores = [req.homeScore, req.awayScore];
    } else {
      const teams = (game && game.teams) || {};
      const match = (game && game.match) || {};
      home = fromTeam(teams.home || {}, 'CAS');
      away = fromTeam(teams.away || {}, 'FOR');
      scores = [match.scoreHome, match.scoreAway];
      title = title || [upper(match.competition), upper(match.round)].filter(Boolean).join(' · ');
    }
    const score =value => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) ? '' : String(Math.max(0, Math.floor(Number(value)))));
    // "Jogo encerrado" marcado no painel: o título leva ENCERRADO, sem esperar o fim de verdade.
    if (req.finished === true && !/ENCERRAD/.test(title)) title = [title, 'ENCERRADO'].filter(Boolean).join(' · ');
    return { home: { ...home, score: score(scores[0]) }, away: { ...away, score: score(scores[1]) }, body: upper(req.body), title };
  }

  // Público no estádio: título e linha (padrões "PÚBLICO NO ESTÁDIO" e "PRESENTES") e o número com ponto de milhar.
  function crowdSnapshot(request) {
    const digits = text(request && request.number).replace(/\D/g, '').slice(0, 7);
    if (!digits) return null;
    return { title: upper(request && request.title) || 'PÚBLICO NO ESTÁDIO', line: upper(request && request.line) || 'PRESENTES', total: Number(digits) };
  }
  const thousands = value => String(Math.max(0, Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  // Próximo jogo no centro: times do Banco (nomes podem ser trocados), linha de cima livre e a de baixo em três
  // formas: dia e hora, "AGORA" ou texto livre com etiqueta opcional.
  function matchupSnapshot(request, catalog) {
    const req = request || {};
    const teams = (catalog && catalog.teams) || [];
    const side = (id, typed, fallback) => {
      const team = teams.find(item => item.id === id) || (!id && text(typed) ? { name: typed, abbr: upper(typed).slice(0, 3) } : null);
      if (!team) return null;
      const darkColor = color => { const c = validHex(color); if (!c) return true; const n = parseInt(c.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l < 0.12 || l > 0.85; };
      return { name: upper(typed) || upper(team.name) || fallback, abbr: upper(team.abbr) || fallback, crest: text(team.crest), color: darkColor(team.primary) ? '' : validHex(team.primary), stripColors: window.Placar && window.Placar.geoStripColors ? window.Placar.geoStripColors(team) : null };
    };
    const home = side(req.homeId, req.homeName, 'CAS');
    const away = side(req.awayId, req.awayName, 'FOR');
    if (!home || !away) return null;
    const mode = ['when', 'now', 'free'].includes(req.bottomMode) ? req.bottomMode : 'when';
    const bottom = mode === 'now' ? 'AGORA' : mode === 'free' ? upper(req.free) : upper(req.when);
    const place = [upper(req.stadium), upper(req.city)].filter(Boolean).join(', ');
    return { home, away, top: upper(req.top), mode, bottom, tag: mode === 'free' ? upper(req.tag) : '', ...(place ? { place } : {}) };
  }

  // Enquete: a pergunta, até 4 opções com a porcentagem digitada (vírgula ou ponto) e o QR code opcional.
  function pollNumber(value) {
    const number = Number(text(value).replace('%', '').replace(',', '.'));
    return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : null;
  }
  const pollLabel = value => `${value.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}%`;
  function pollSnapshot(request) {
    const req = request || {};
    const options = (Array.isArray(req.options) ? req.options : []).slice(0, 4)
      .map(option => ({ label: upper(option && option.label), value: pollNumber(option && option.value) }))
      .filter(option => option.label && option.value !== null);
    if (!options.length) return null;
    const top = Math.max(...options.map(option => option.value));
    return { question: upper(req.question), options: options.map(option => ({ ...option, text: pollLabel(option.value), win: option.value === top })), qr: text(req.qr), qrText: upper(req.qrText) };
  }

  window.PlacarTvTextsRules = { gcSlots, gcShift, gcBoxMax, nameSnapshot, textSnapshot, interviewSnapshot, resultSnapshot, crowdSnapshot, matchupSnapshot, pollSnapshot, thousands, roleFor };
  if (typeof document === 'undefined') return;

  // ---- Desenho ----
  const LEFT = 160;
  const NAME_MIN = 420;
  const NAME_MAX = 1200;
  const TOPIC_WIDTH = 340;
  const TEXT_RIGHT = 1760;
  const EXIT_MS = 300;
  const DURATION = { name: 800, text: 1100, interview: 800, result: 1200, crowd: 1200, matchup: 1050, poll: 1700 };
  const KINDS = ['name', 'text', 'interview', 'result', 'crowd', 'matchup', 'poll'];
  // Resultado (medidas do original): barras de 65 px, escudo de 76 px com o centro no fim da sua barra, sigla a 16 px
  // do escudo, número a 16 px da sigla e a 13 px do vão de 5 px entre as barras; texto a 5 px do escudo do visitante.
  const RESULT = { top: 947, height: 65, crest: 76, gap: 5 };
  // Entrevista: escudo da altura do bloco (nome + função), centrado na altura e entrando na caixa.
  const INTERVIEW_CREST = 104;
  // Escudo em x 172 e caixas no centro dele (x 224), como em overlay.css.
  const INTERVIEW_LEFT = 172;
  const INTERVIEW_BOX_LEFT = INTERVIEW_LEFT + INTERVIEW_CREST / 2;
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Curva do pacote da Globo, cubic-bezier(.42,0,0,1).
  const ease = t => {
    t = clamp01(t);
    if (t === 0 || t === 1) return t;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 30; i += 1) {
      u = (lo + hi) / 2;
      const x = 3 * (1 - u) * (1 - u) * u * 0.42 + u * u * u;
      if (x < t) lo = u; else hi = u;
    }
    return 3 * (1 - u) * u * u + u * u * u;
  };
  const span = (ms, from, to) => ease((ms - from) / (to - from));
  const wipe = (node, p) => { node.style.clipPath = p >= 1 ? '' : `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)`; };

  const make = (className, parent, tag = 'div') => {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  };

  // Fonte do texto do Modelo 3 (a do pacote, quando carregada); "Segoe UI" de reserva.
  function textFont() {
    try {
      const hooks = window.PlacarModel3 && window.PlacarModel3.fontHooks;
      const family = hooks && hooks.font({ text: { font: 'texto' } });
      return family ? `"${family}", "Segoe UI", Arial, sans-serif` : '';
    } catch { return ''; }
  }

  // Texto que não cabe na largura: comprime na horizontal.
  function squeeze(label, room) {
    label.style.transform = '';
    if (label.scrollWidth > room) label.style.transform = `scaleX(${(room / label.scrollWidth).toFixed(4)})`;
  }

  // Até 3 GCs lado a lado: cada pessoa num grupo, desenhado à esquerda e deslocado para a sua posição.
  // one(person, group, maxWidth) desenha e devolve { right, progress }.
  function buildPeople(snap, root, left, boxLeft, one) {
    const people = snap.people && snap.people.length ? snap.people : [snap];
    const slots = gcSlots(people.map(person => person.position || 'auto'));
    const max = gcBoxMax(people.length, left, boxLeft, NAME_MAX);
    const parts = people.map((person, index) => {
      const group = make('tvt-group', root);
      group.dataset.position = slots[index];
      const part = one(person, group, max);
      const shift = gcShift(slots[index], left, part.right);
      if (shift) group.style.transform = `translateX(${shift.toFixed(1)}px)`;
      return part;
    });
    return ms => parts.forEach(part => part.progress(ms));
  }

  function buildName(snap, root) {
    return buildPeople(snap, root, LEFT, LEFT, buildNameOne);
  }

  function buildNameOne(snap, root, max) {
    const nameBox = make('tvt-name', root);
    const nameLabel = make('tvt-label', nameBox, 'span');
    nameLabel.textContent = snap.name;
    const lineBox = snap.line ? make('tvt-line', root) : null;
    const lineLabel = lineBox ? make('tvt-label', lineBox, 'span') : null;
    if (lineLabel) lineLabel.textContent = snap.line;
    // As duas caixas com a mesma largura: a do texto mais comprido, entre 420 e 1200 px (menos com 2 ou 3 pessoas).
    const natural = Math.max(nameLabel.scrollWidth + 65, lineLabel ? lineLabel.scrollWidth + 60 : 0);
    const width = Math.max(Math.min(NAME_MIN, max), Math.min(max, natural));
    [nameBox, lineBox].filter(Boolean).forEach(box => { box.style.width = `${width}px`; });
    squeeze(nameLabel, width - 65);
    if (lineLabel) squeeze(lineLabel, width - 60);
    return { right: LEFT + width, progress: ms => {
      if (lineBox) wipe(lineBox, span(ms, 0, 350));
      wipe(nameBox, span(ms, 200, 600));
      const enter = span(ms, 350, 750);
      nameLabel.style.opacity = String(span(ms, 350, 650));
      nameLabel.style.marginLeft = enter >= 1 ? '' : `${(40 * (1 - enter)).toFixed(1)}px`;
    } };
  }

  function buildText(snap, root) {
    const topicBox = snap.topic ? make('tvt-topic', root) : null;
    if (topicBox) make('tvt-label', topicBox, 'span').textContent = snap.topic;
    const bodyLeft = topicBox ? LEFT + TOPIC_WIDTH : LEFT;
    const bodyBox = snap.body ? make('tvt-body', root) : null;
    const bodyLabel = bodyBox ? make('tvt-label', bodyBox, 'span') : null;
    if (bodyBox) {
      bodyBox.style.left = `${bodyLeft}px`;
      bodyBox.style.width = `${TEXT_RIGHT - bodyLeft}px`;
      bodyLabel.textContent = snap.body;
      // Até duas linhas: a fonte desce até caber (mínimo 18 px).
      let size = 24;
      bodyLabel.style.fontSize = `${size}px`;
      while (size > 18 && bodyLabel.scrollHeight > size * 1.2 * 2 + 2) {
        size -= 1;
        bodyLabel.style.fontSize = `${size}px`;
      }
    }
    const block = bodyBox ? make('tvt-block', root) : null;
    const bodyWidth = TEXT_RIGHT - bodyLeft;
    return ms => {
      if (topicBox) wipe(topicBox, span(ms, 0, 400));
      if (!bodyBox) return;
      const lead = span(ms, 300, 800);
      const trail = span(ms, 480, 980);
      wipe(bodyBox, trail);
      block.style.left = `${(bodyLeft + trail * bodyWidth).toFixed(1)}px`;
      block.style.width = `${Math.max(0, (lead - trail) * bodyWidth).toFixed(1)}px`;
      block.style.display = lead > 0 && trail < 1 ? 'block' : 'none';
      bodyLabel.style.opacity = String(span(ms, 800, 1100));
    };
  }

  function crestNode(parent, className, team, size) {
    const fallback = () => {
      const node = make(`${className} is-fallback`, null);
      node.textContent = team.abbr;
      node.style.width = node.style.height = node.style.lineHeight = `${size}px`;
      return node;
    };
    if (!team.crest) return parent.appendChild(fallback());
    const img = make(className, parent, 'img');
    img.alt = team.abbr;
    img.referrerPolicy = 'no-referrer';
    img.style.width = img.style.height = `${size}px`;
    img.onerror = () => {
      if (/^https?:\/\//i.test(team.crest) && !img.dataset.proxy) {
        img.dataset.proxy = '1';
        img.src = `/api/image-proxy?url=${encodeURIComponent(team.crest)}`;
        return;
      }
      img.style.visibility = 'hidden';
    };
    img.src = team.crest;
    return img;
  }

  function popCrests(nodes, ms) {
    const pop = span(ms, 0, 300);
    nodes.forEach(node => {
      node.style.opacity = pop > 0 ? '1' : '0';
      node.style.transform = pop >= 1 ? '' : `scale(${(0.5 + 0.5 * pop).toFixed(3)})`;
    });
  }

  function buildInterview(snap, root) {
    return buildPeople(snap, root, INTERVIEW_LEFT, INTERVIEW_BOX_LEFT, buildInterviewOne);
  }

  function buildInterviewOne(snap, root, max) {
    const crest = crestNode(root, 'tvt-crest is-interview', snap, INTERVIEW_CREST);
    const nameBox = make('tvt-name is-interview', root);
    const nameLabel = make('tvt-label', nameBox, 'span');
    nameLabel.textContent = snap.name;
    const roleBox = snap.role ? make('tvt-line is-interview', root) : null;
    const roleLabel = roleBox ? make('tvt-label', roleBox, 'span') : null;
    if (roleLabel) roleLabel.textContent = snap.role;
    // Mesma regra do GC de nome; a caixa começa no centro do escudo e o texto depois dele (74 px de recuo).
    const natural = Math.max(nameLabel.scrollWidth + 109, roleLabel ? roleLabel.scrollWidth + 104 : 0);
    const width = Math.max(Math.min(422, max), Math.min(max, natural));
    [nameBox, roleBox].filter(Boolean).forEach(node => { node.style.width = `${width}px`; });
    squeeze(nameLabel, width - 109);
    if (roleLabel) squeeze(roleLabel, width - 104);
    return { right: INTERVIEW_BOX_LEFT + width, progress: ms => {
      popCrests([crest], ms);
      if (roleBox) wipe(roleBox, span(ms, 100, 450));
      wipe(nameBox, span(ms, 200, 600));
      const enter = span(ms, 350, 750);
      nameLabel.style.opacity = String(span(ms, 350, 650));
      nameLabel.style.marginLeft = enter >= 1 ? '' : `${(40 * (1 - enter)).toFixed(1)}px`;
    } };
  }

  // ---- Textos e GCs no Modelo Geométrico (1.0.115) ----
  const GEO_LEFT = 140;
  const GEO_INTERVIEW_LEFT = 120;
  const GEO_INTERVIEW_BOX_LEFT = 228;

  function buildGeoName(snap, root) {
    return buildPeople(snap, root, GEO_LEFT, GEO_LEFT, buildGeoNameOne);
  }

  function buildGeoNameOne(snap, root, max) {
    const nameBox = make('tvt-name is-geo', root);
    const nameLabel = make('tvt-label', nameBox, 'span');
    nameLabel.textContent = snap.name;
    const foot = make('tvt-geo-foot', nameBox);
    make('tvt-geo-wline', foot, 'i');
    make('tvt-geo-bar', foot, 'b');

    const lineBox = snap.line ? make('tvt-line is-geo', root) : null;
    const lineLabel = lineBox ? make('tvt-label', lineBox, 'span') : null;
    if (lineLabel) lineLabel.textContent = snap.line;

    const natural = Math.max(nameLabel.scrollWidth + 56, lineLabel ? lineLabel.scrollWidth + 48 : 0);
    const width = Math.max(Math.min(320, max), Math.min(max, natural));
    [nameBox, lineBox].filter(Boolean).forEach(box => { box.style.width = `${width}px`; });
    squeeze(nameLabel, width - 56);
    if (lineLabel) squeeze(lineLabel, width - 48);

    return {
      right: GEO_LEFT + width,
      progress: ms => {
        if (lineBox) wipe(lineBox, span(ms, 0, 350));
        wipe(nameBox, span(ms, 180, 580));
        const enter = span(ms, 300, 700);
        nameLabel.style.opacity = String(span(ms, 300, 600));
        nameLabel.style.marginLeft = enter >= 1 ? '' : `${(30 * (1 - enter)).toFixed(1)}px`;
      }
    };
  }

  // Lower third do Geométrico (mockup aprovado em 2026-11-06): o tema num bloco preto alto (Anton) com a faixa branca +
  // cinza embaixo; a frase na caixa branca encostada no pé do bloco, como o relógio encosta no quadro do placar.
  // Frase longa quebra em 2 linhas e a caixa cresce para cima.
  const GEO_TEXT_LEFT = 120;
  const GEO_TEXT_BOTTOM = 964;
  function buildGeoText(snap, root) {
    const topicBox = snap.topic ? make('tvt-topic is-geo', root) : null;
    let topicWidth = 0;
    if (topicBox) {
      const topicLabel = make('tvt-label', topicBox, 'span');
      topicLabel.textContent = snap.topic;
      topicWidth = Math.min(560, topicLabel.scrollWidth + 60);
      topicBox.style.width = `${topicWidth}px`;
      squeeze(topicLabel, topicWidth - 60);
      const foot = make('tvt-geo-foot', topicBox);
      make('tvt-geo-wline', foot, 'i');
      make('tvt-geo-bar', foot, 'b');
    }
    const bodyLeft = GEO_TEXT_LEFT + topicWidth;
    const bodyBox = snap.body ? make('tvt-body is-geo', root) : null;
    const bodyLabel = bodyBox ? make('tvt-label', bodyBox, 'span') : null;
    if (bodyBox) {
      bodyBox.style.left = `${bodyLeft}px`;
      bodyBox.style.maxWidth = `${TEXT_RIGHT - bodyLeft}px`;
      bodyLabel.textContent = snap.body;
      // Uma linha (56 px) ou duas (92 px); a caixa cresce para cima, o pé fica alinhado ao do tema.
      const twoLines = bodyLabel.scrollWidth > TEXT_RIGHT - bodyLeft - 52;
      bodyBox.classList.toggle('is-two', twoLines);
      bodyBox.style.top = `${GEO_TEXT_BOTTOM - (twoLines ? 92 : 56)}px`;
    }
    return ms => {
      if (topicBox) wipe(topicBox, span(ms, 0, 450));
      if (bodyBox) wipe(bodyBox, span(ms, topicBox ? 300 : 0, topicBox ? 800 : 500));
      if (bodyLabel) bodyLabel.style.opacity = String(span(ms, topicBox ? 650 : 350, topicBox ? 950 : 650));
    };
  }

  function buildGeoInterview(snap, root) {
    return buildPeople(snap, root, GEO_INTERVIEW_LEFT, GEO_INTERVIEW_BOX_LEFT, buildGeoInterviewOne);
  }

  // GC de entrevista do Geométrico (mockup aprovado): escudo num quadrado preto maior que o nome, com a faixa do time
  // embaixo; nome em Anton no bloco preto encostado; a função na caixa branca descendo um degrau.
  function buildGeoInterviewOne(snap, root, max) {
    const crest = crestNode(root, 'tvt-crest is-interview is-geo', snap, 108);
    const crestFoot = make('tvt-geo-crestfoot', root);
    make('tvt-geo-wline', crestFoot, 'i');
    const bar = make('tvt-geo-bar', crestFoot, 'b');
    // Time preto vira cinza escuro (como nas faixas do placar), senão a metade da cor some no preto.
    const lift = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack;
    const teamColor = snap.color ? (lift ? lift(snap.color) : snap.color) : '#737373';
    bar.style.background = `linear-gradient(90deg, ${teamColor} 50%, #000 50%)`;
    const nameBox = make('tvt-name is-interview is-geo', root);
    const nameLabel = make('tvt-label', nameBox, 'span');
    nameLabel.textContent = snap.name;
    const shelf = make('tvt-geo-shelf', root);
    const roleBox = snap.role ? make('tvt-line is-interview is-geo', root) : null;
    const roleLabel = roleBox ? make('tvt-label', roleBox, 'span') : null;
    if (roleLabel) roleLabel.textContent = snap.role;

    const width = Math.max(240, Math.min(max, nameLabel.scrollWidth + 56));
    nameBox.style.width = shelf.style.width = `${width}px`;
    squeeze(nameLabel, width - 56);
    if (roleLabel) squeeze(roleLabel, Math.max(120, width - 56));

    return {
      right: GEO_INTERVIEW_BOX_LEFT + width,
      progress: ms => {
        popCrests([crest], ms);
        wipe(crestFoot, span(ms, 100, 400));
        wipe(nameBox, span(ms, 200, 600));
        wipe(shelf, span(ms, 300, 650));
        if (roleBox) wipe(roleBox, span(ms, 450, 800));
        const enter = span(ms, 350, 750);
        nameLabel.style.opacity = String(span(ms, 350, 650));
        nameLabel.style.marginLeft = enter >= 1 ? '' : `${(30 * (1 - enter)).toFixed(1)}px`;
      }
    };
  }

  // ---- Bloco C do Geométrico (mockups aprovados em 2026-11-06: resultado, público, próximo jogo no centro, enquete) ----
  const geoLift = color => {
    const lift = window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack;
    return color ? (lift ? lift(color) : color) : '#737373';
  };
  // Faixa branca + faixinha do time: principal (de fora) + secundária, ou as cores da faixinha do uniforme, ocupando
  // tudo (side 'home' = a de fora à esquerda). Sem as cores do time: metade na cor e metade preta (como antes).
  function geoStrip(parent, team, side, className = 'tg-strip') {
    const node = make(className, parent);
    make('', node, 'i');
    const value = team && typeof team === 'object' ? team : { color: team };
    const P = window.Placar;
    const paint = Array.isArray(value.stripColors) && value.stripColors.length && P && P.geoStripPaint ? P.geoStripPaint(value.stripColors, 0, 100, side !== 'home') : '';
    make('', node, 'b').style.background = paint
      ? (paint.includes('%') ? `linear-gradient(90deg, ${paint})` : paint)
      : side === 'home' ? `linear-gradient(90deg, ${geoLift(value.color)} 50%, #000 50%)` : `linear-gradient(90deg, #000 50%, ${geoLift(value.color)} 50%)`;
    return node;
  }
  const place = (node, left, top, width, height) => {
    if (left !== null) node.style.left = `${left}px`;
    if (top !== null) node.style.top = `${top}px`;
    if (width) node.style.width = `${width}px`;
    if (height) node.style.height = `${height}px`;
    return node;
  };
  const geoCrest = (parent, team, left, top, size, inner) => {
    const square = place(make('tg-crest', parent), left, top, size, size);
    // Sem escudo: o quadrado fica vazio (a sigla já está no bloco ao lado).
    const img = team.crest ? crestNode(square, 'tg-crest-img', team, inner) : make('tg-crest-img', square, 'span');
    return { square, img };
  };

  // Resultado: o placar do Geométrico maior, com escudos nas pontas em quadrados pretos; o texto na caixa branca do
  // relógio; título (campeonato · rodada) no bloco preto em cima. Entra como o placar: o quadro abre de dentro para fora,
  // os números saem da linha, os blocos dos times saem do quadro e a caixa branca desce.
  const GR = { x: 120, y: 850, crest: 84.57, abbr: 120, square: 167.6, h: 100.83, bh: 74.4 };
  function buildGeoResult(snap, root) {
    const by = GR.y + (GR.h - GR.bh) / 2;
    const sqX = GR.x + GR.crest + GR.abbr;
    const team = (data, side) => {
      const left = side === 'home' ? GR.x : sqX + GR.square;
      // Como no placar: o bloco (74,4) já conta a faixa de cor; o quadro do placar sobra 13 px em cima e embaixo.
      const group = place(make(`tg-res-team is-${side}`, root), left, by, GR.crest + GR.abbr, GR.bh);
      const crest = geoCrest(group, data, side === 'home' ? 0 : GR.abbr, 0, null, 56);
      place(crest.square, null, null, GR.crest, GR.bh - 12);
      const abbr = place(make('tg-res-abbr', group), side === 'home' ? GR.crest : 0, 0, GR.abbr, GR.bh - 12);
      make('tvt-label', abbr, 'span').textContent = data.abbr;
      squeeze(abbr.firstChild, GR.abbr - 10);
      place(geoStrip(group, data, side), 0, GR.bh - 12, GR.crest + GR.abbr);
      return { group, crest: crest.img };
    };
    const title = snap.title ? place(make('tg-res-title', root), GR.x, GR.y - 40) : null;
    if (title) { make('tvt-label', title, 'span').textContent = snap.title; squeeze(title.firstChild, 900); }
    const home = team(snap.home, 'home');
    const away = team(snap.away, 'away');
    const square = place(make('tg-res-square', root), sqX, GR.y, GR.square, GR.h);
    const nums = [snap.home.score, snap.away.score].map(value => { const node = make('tg-res-num', square, 'span'); node.textContent = value; return node; });
    const line = make('tg-res-line', square, 'i');
    const body = snap.body ? make('tg-res-body', root) : null;
    if (body) {
      make('tvt-label', body, 'span').textContent = snap.body;
      const width = Math.max(GR.square, Math.min(520, body.firstChild.scrollWidth + 36));
      place(body, sqX + GR.square / 2 - width / 2, GR.y + GR.h, width, 32);
      squeeze(body.firstChild, width - 24);
    }
    return ms => {
      const open = span(ms, 0, 400);
      square.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 50).toFixed(2)}% 0 ${((1 - open) * 50).toFixed(2)}%)`;
      line.style.transform = `scaleY(${span(ms, 150, 450).toFixed(3)})`;
      const rise = span(ms, 300, 700);
      nums.forEach(node => { node.style.opacity = String(rise); node.style.transform = rise >= 1 ? '' : `translateY(${(30 * (1 - rise)).toFixed(1)}px)`; });
      const out = span(ms, 400, 850);
      home.group.style.clipPath = out >= 1 ? '' : `inset(0 0 0 ${((1 - out) * 100).toFixed(2)}%)`;
      away.group.style.clipPath = out >= 1 ? '' : `inset(0 ${((1 - out) * 100).toFixed(2)}% 0 0)`;
      popCrests([home.crest, away.crest], Math.max(0, ms - 700));
      if (body) {
        const drop = span(ms, 800, 1100);
        body.style.clipPath = drop >= 1 ? '' : `inset(${((1 - drop) * 100).toFixed(2)}% 0 0 0)`;
      }
      if (title) wipe(title, span(ms, 850, 1200));
    };
  }

  // Público: o número grande no bloco preto (conta de 0 até o total), o título na caixa branca em cima, "PRESENTES"
  // na caixa branca encostada no pé do bloco e a faixa do time da casa embaixo do número.
  const GC = { x: 120, top: 858, h: 118, min: 400 };
  function buildGeoCrowd(snap, root) {
    const num = place(make('tg-crowd-num', root), GC.x, GC.top, null, GC.h);
    num.textContent = thousands(snap.total);
    const width = Math.max(GC.min, num.scrollWidth + 60);
    num.style.width = `${width}px`;
    const strip = place(geoStrip(root, snap, 'home'), GC.x, GC.top + GC.h, width);
    const title = place(make('tg-crowd-title', root), GC.x, GC.top - 40);
    make('tvt-label', title, 'span').textContent = snap.title;
    squeeze(title.firstChild, 700);
    const line = snap.line ? place(make('tg-crowd-line', root), GC.x + width, GC.top + GC.h - 44) : null;
    if (line) { make('tvt-label', line, 'span').textContent = snap.line; squeeze(line.firstChild, 500); }
    return ms => {
      wipe(num, span(ms, 0, 400));
      wipe(strip, span(ms, 150, 550));
      num.textContent = thousands(snap.total * span(ms, 250, 1100));
      if (ms >= 1100) num.textContent = thousands(snap.total);
      wipe(title, span(ms, 650, 1000));
      if (line) wipe(line, span(ms, 800, 1150));
    };
  }

  // Próximo jogo no centro: os dois times de frente (escudo no quadrado preto na ponta, nome no bloco, faixa embaixo),
  // no meio só a linha branca do placar (sem X); a linha de cima na caixa branca em cima, a de baixo no bloco preto
  // embaixo (com etiqueta: caixa branca encostada à direita).
  const GM = { y: 858, h: 100, crest: 100, name: 330, mid: 64 };
  function buildGeoMatchup(snap, root) {
    const total = 2 * (GM.crest + GM.name) + GM.mid;
    const x0 = 960 - total / 2;
    const side = (team, which) => {
      const left = which === 'home' ? x0 : x0 + GM.crest + GM.name + GM.mid;
      const group = place(make(`tg-mu-team is-${which}`, root), left, GM.y, GM.crest + GM.name, GM.h + 12);
      const crest = geoCrest(group, team, which === 'home' ? 0 : GM.name, 0, GM.crest, 74);
      const name = place(make('tg-mu-name', group), which === 'home' ? GM.crest : 0, 0, GM.name, GM.h);
      make('tvt-label', name, 'span').textContent = team.name;
      squeeze(name.firstChild, GM.name - 40);
      // A faixinha vai até o centro (cobre o bloco do meio): sem vão em cima da caixa da data.
      place(geoStrip(group, team, which), which === 'home' ? 0 : -GM.mid / 2, GM.h, GM.crest + GM.name + GM.mid / 2);
      return { group, crest: crest.img };
    };
    const home = side(snap.home, 'home');
    const away = side(snap.away, 'away');
    const mid = place(make('tg-mu-mid', root), x0 + GM.crest + GM.name, GM.y, GM.mid, GM.h);
    const line = make('tg-res-line', mid, 'i');
    const top = snap.top ? place(make('tg-mu-top', root), 960, GM.y - 40) : null;
    if (top) { make('tvt-label', top, 'span').textContent = snap.top; squeeze(top.firstChild, 1100); }
    const bottomText = [snap.bottom, snap.place].filter(Boolean).join(' · ');
    const bottom = bottomText || snap.tag ? place(make(`tg-mu-bottom${snap.mode === 'now' ? ' is-now' : ''}`, root), 960, GM.y + GM.h + 12) : null; // embaixo da faixa de cor (12 px), sem cobri-la
    if (bottom) {
      if (bottomText) make('tg-mu-when', bottom, 'span').textContent = bottomText;
      if (snap.tag) make('tg-mu-tag', bottom, 'span').textContent = snap.tag;
    }
    return ms => {
      line.style.transform = `scaleY(${span(ms, 0, 250).toFixed(3)})`;
      const open = span(ms, 100, 600);
      home.group.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
      away.group.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
      popCrests([home.crest, away.crest], Math.max(0, ms - 450));
      [[top, 600, 1], [bottom, 650, -1]].forEach(([node, from, dir]) => {
        if (!node) return;
        const p = span(ms, from, from + 400);
        node.style.clipPath = p >= 1 ? '' : (dir > 0 ? `inset(${((1 - p) * 100).toFixed(2)}% 0 0 0)` : `inset(0 0 ${((1 - p) * 100).toFixed(2)}% 0)`);
        node.style.transform = p >= 1 ? 'translateX(-50%)' : `translate(-50%, ${(40 * dir * (1 - p)).toFixed(1)}px)`;
      });
    };
  }

  // Enquete em degraus: "ENQUETE" na caixa branca, a pergunta no bloco preto alto e uma linha por opção (nome, barra
  // fina até a porcentagem, número na caixa da ponta; a que está na frente fica branca, as outras cinza). QR opcional
  // num quadrado branco ao lado, com a chamada no bloco preto embaixo. A última linha encosta em y 950.
  const GP = { x: 120, bottom: 950, row: 62, gap: 10, width: 860, label: 300, bar: 380, pct: 150 };
  function buildGeoPoll(snap, root) {
    const n = snap.options.length;
    const rowsTop = GP.bottom - (n * (GP.row + GP.gap) - GP.gap);
    const questionTop = rowsTop - 20 - 92;
    const tag = place(make('tg-poll-tag', root), GP.x, (snap.question ? questionTop : rowsTop - 20) - 40);
    tag.textContent = 'ENQUETE';
    const question = snap.question ? place(make('tg-poll-question', root), GP.x, questionTop) : null;
    if (question) { make('tvt-label', question, 'span').textContent = snap.question; squeeze(question.firstChild, 1500); }
    const rows = snap.options.map((option, index) => {
      const row = place(make(`tg-poll-row${option.win ? ' is-win' : ''}`, root), GP.x, rowsTop + index * (GP.row + GP.gap), GP.width, GP.row);
      const label = make('tg-poll-label', row);
      make('tvt-label', label, 'span').textContent = option.label;
      squeeze(label.firstChild, GP.label - 40);
      const track = make('tg-poll-track', row);
      const fill = make('', track, 'i');
      make('tg-poll-space', row);
      const pct = make('tg-poll-pct', row);
      return { row, fill, pct, option };
    });
    let qr = null;
    if (snap.qr) {
      qr = place(make('tg-poll-qr', root), GP.x + GP.width + 20, rowsTop, 206, 206);
      const code = make('tg-poll-code', qr, 'img');
      code.alt = '';
      code.src = snap.qr;
      if (snap.qrText) make('tg-poll-call', qr).textContent = snap.qrText;
    }
    return ms => {
      wipe(tag, span(ms, 0, 300));
      if (question) wipe(question, span(ms, 100, 550));
      rows.forEach(({ row, fill, pct, option }, index) => {
        wipe(row, span(ms, 400 + index * 90, 800 + index * 90));
        const p = span(ms, 700 + index * 80, 1350 + index * 80);
        fill.style.width = `${(option.value * p).toFixed(2)}%`;
        pct.textContent = p >= 1 ? option.text : pollLabel(Math.round(option.value * p * 100) / 100);
      });
      if (qr) {
        const p = span(ms, 600, 950);
        qr.style.opacity = String(p);
        qr.style.transform = p >= 1 ? '' : `translateX(${(30 * (1 - p)).toFixed(1)}px)`;
      }
    };
  }

  function buildResult(snap, root) {
    const { top, height, crest: size, gap } = RESULT;
    const band = (side, team) => {
      const node = make(`tvt-band is-${side}`, root);
      node.style.background = side === 'home' ? `linear-gradient(90deg, ${team.color}, ${team.color}cc)` : 'linear-gradient(90deg, #1c1c1c, #3d3d3d)';
      const abbr = make('tvt-abbr', null, 'span');
      abbr.textContent = team.abbr;
      const num = team.score ? make('tvt-num', null, 'span') : null;
      if (num) num.textContent = team.score;
      (side === 'home' ? [abbr, num] : [num, abbr]).filter(Boolean).forEach(child => node.appendChild(child));
      return node;
    };
    const homeBand = band('home', snap.home);
    const awayBand = band('away', snap.away);
    const crestHome = crestNode(root, 'tvt-crest is-result', snap.home, size);
    const crestAway = crestNode(root, 'tvt-crest is-result', snap.away, size);
    // As barras acompanham o conteúdo; os escudos ficam com o centro no fim de cada barra.
    const bandLeft = LEFT + size / 2;
    homeBand.style.left = `${bandLeft}px`;
    const awayLeft = bandLeft + homeBand.getBoundingClientRect().width + gap;
    awayBand.style.left = `${awayLeft}px`;
    const awayEnd = awayLeft + awayBand.getBoundingClientRect().width;
    crestHome.style.left = `${LEFT}px`;
    crestAway.style.left = `${awayEnd - size / 2}px`;
    [crestHome, crestAway].forEach(node => { node.style.top = `${top + height / 2 - size / 2}px`; });
    let body = null;
    let bodyLabel = null;
    if (snap.body) {
      body = make('tvt-body is-result', root);
      const left = awayEnd + size / 2 + 5;
      body.style.left = `${left}px`;
      body.style.width = `${TEXT_RIGHT - left}px`;
      bodyLabel = make('tvt-label', body, 'span');
      bodyLabel.textContent = snap.body;
      // Até duas linhas: a fonte desce até caber (mínimo 17 px).
      let font = 23;
      bodyLabel.style.fontSize = `${font}px`;
      while (font > 17 && bodyLabel.scrollHeight > font * 1.2 * 2 + 2) {
        font -= 1;
        bodyLabel.style.fontSize = `${font}px`;
      }
    }
    return ms => {
      popCrests([crestHome, crestAway], ms);
      wipe(homeBand, span(ms, 200, 600));
      wipe(awayBand, span(ms, 300, 700));
      if (body) {
        wipe(body, span(ms, 600, 1000));
        bodyLabel.style.opacity = String(span(ms, 900, 1200));
      }
    };
  }

  const STADIUM_ICON = '<svg width="40" height="32" viewBox="0 0 40 32" fill="none" stroke="#cdf79d" stroke-width="2.4"><ellipse cx="20" cy="9" rx="16" ry="5"/><path d="M4 9v10c0 3 7 5.5 16 5.5S36 22 36 19V9"/><path d="M4 14c0 3 7 5.5 16 5.5S36 17 36 14"/><path d="M9 4V1M20 3V0M31 4V1"/></svg>';

  // Público: caixa azul com o título e o ícone; embaixo a faixa escura com a linha e o número na caixa verde-limão.
  function buildCrowd(snap, root) {
    const head = make('tvt-crowd-head', root);
    make('tvt-label', head, 'span').textContent = snap.title;
    head.insertAdjacentHTML('beforeend', STADIUM_ICON);
    squeeze(head.firstChild, 430 - 18 - 64);
    const band = make('tvt-crowd-band', root);
    make('tvt-label', band, 'span').textContent = snap.line;
    squeeze(band.firstChild, 430 - 18 - 124 - 12);
    const num = make('tvt-crowd-num', root);
    num.textContent = thousands(snap.total);
    return ms => {
      wipe(head, span(ms, 0, 400));
      wipe(band, span(ms, 200, 600));
      wipe(num, span(ms, 450, 750));
      // O número conta de 0 até o total enquanto a caixa verde abre.
      num.textContent = thousands(snap.total * span(ms, 500, 1200));
    };
  }

  // Próximo jogo no centro (medidas do original): linha de cima 890–927, barras 934–990 (400 px cada, vão 5),
  // escudo de 64 px com o centro no fim de fora da barra, linha de baixo 995–1035.
  function buildMatchup(snap, root) {
    const bar = (side, team, left) => {
      const node = make(`tvt-mu-band is-${side}`, root);
      node.style.left = `${left}px`;
      node.style.background = team.color ? (side === 'home' ? `linear-gradient(90deg, ${team.color}cc, ${team.color})` : `linear-gradient(90deg, ${team.color}, ${team.color}cc)`) : 'linear-gradient(90deg, #1c1c1c, #3d3d3d)';
      make('tvt-label', node, 'span').textContent = team.name;
      squeeze(node.firstChild, 400 - 2 * 46);
      return node;
    };
    const homeBar = bar('home', snap.home, 557);
    const awayBar = bar('away', snap.away, 962);
    const crestHome = crestNode(root, 'tvt-crest is-matchup', snap.home, 64);
    const crestAway = crestNode(root, 'tvt-crest is-matchup', snap.away, 64);
    crestHome.style.left = '525px';
    crestAway.style.left = '1330px';
    [crestHome, crestAway].forEach(node => { node.style.top = '930px'; });
    const top = snap.top ? make('tvt-mu-box is-top', root) : null;
    if (top) top.textContent = snap.top;
    const bottomText = [snap.bottom, snap.place].filter(Boolean).join(' · ');
    const bottom = bottomText || snap.tag ? make(`tvt-mu-box is-bottom${snap.mode === 'now' ? ' is-now' : ''}`, root) : null;
    if (bottom) {
      if (snap.tag) make('tvt-mu-tag', bottom, 'span').textContent = snap.tag;
      bottom.appendChild(document.createTextNode(bottomText));
    }
    return ms => {
      const open = span(ms, 0, 500);
      homeBar.style.clipPath = open >= 1 ? '' : `inset(0 0 0 ${((1 - open) * 100).toFixed(2)}%)`;
      awayBar.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
      popCrests([crestHome, crestAway], Math.max(0, ms - 350));
      [[top, 550, 1], [bottom, 650, -1]].forEach(([node, from, dir]) => {
        if (!node) return;
        const p = span(ms, from, from + 400);
        node.style.opacity = String(p);
        node.style.transform = p >= 1 ? '' : `translate(-50%, ${(12 * dir * (1 - p)).toFixed(1)}px)`;
      });
    };
  }

  // Enquete: painel escuro com as colunas (rótulo + porcentagem verde-limão + barrinha), a pergunta na faixa azul e o
  // QR code à direita; sem QR, o painel fica mais largo. Os números contam de 0 até o valor na entrada.
  function buildPoll(snap, root) {
    const width = snap.qr ? 980 : 1244;
    const panel = make('tvt-poll-panel', root);
    panel.style.width = `${width}px`;
    const cols = snap.options.map(option => {
      const col = make('tvt-poll-col', panel);
      const label = make('tvt-poll-label', col);
      // Palavra com hífen (ATLÉTICO-MG) não quebra no meio: cada palavra fica inteira na linha.
      option.label.split(' ').forEach(word => { make('tvt-poll-word', label, 'span').textContent = word; });
      const pct = make(`tvt-poll-pct${option.win ? ' is-win' : ''}`, col);
      const bar = make('tvt-poll-bar', col);
      const fill = make('', bar, 'i');
      return { option, pct, fill };
    });
    const question = snap.question ? make('tvt-poll-question', root) : null;
    if (question) {
      question.style.width = `${width}px`;
      make('tvt-label', question, 'span').textContent = snap.question;
      squeeze(question.firstChild, width - 57);
    }
    let qr = null;
    if (snap.qr) {
      qr = make('tvt-poll-qr', root);
      const code = make('tvt-poll-code', qr, 'img');
      code.alt = '';
      code.src = snap.qr;
      if (snap.qrText) make('tvt-poll-call', qr).textContent = snap.qrText;
    }
    return ms => {
      if (question) wipe(question, span(ms, 0, 450));
      wipe(panel, span(ms, 200, 650));
      if (qr) {
        const p = span(ms, 500, 850);
        qr.style.opacity = String(p);
        qr.style.transform = p >= 1 ? '' : `translateX(${(30 * (1 - p)).toFixed(1)}px)`;
      }
      cols.forEach(({ option, pct, fill }, index) => {
        const p = span(ms, 650 + index * 90, 1350 + index * 90);
        pct.textContent = p >= 1 ? option.text : pollLabel(Math.round(option.value * p * 100) / 100);
        fill.style.width = `${(option.value * p).toFixed(2)}%`;
      });
    };
  }

  let box = null;
  let current = null;
  let progress = null;
  let rafId = 0;
  let entryTimer = null;
  let holdTimer = null;
  let exitTimer = null;
  let seeded = false;
  const lastIds = { name: 0, text: 0, interview: 0, result: 0, crowd: 0, matchup: 0, poll: 0 };

  function clearHandles() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(entryTimer);
    clearTimeout(holdTimer);
    clearTimeout(exitTimer);
    entryTimer = holdTimer = exitTimer = null;
  }

  // kind: 'name' (GC de nome), 'text' (lower third), 'interview' (GC de entrevista) ou 'result' (resultado).
  // Um de cada vez: o que estava no ar sai. options.game e options.catalog alimentam entrevista e resultado.
  function snapshotFor(kind, request, options) {
    if (kind === 'name') { const snap = nameSnapshot(request); return snap.name ? snap : null; }
    if (kind === 'text') { const snap = textSnapshot(request); return snap.topic || snap.body ? snap : null; }
    if (kind === 'interview') { const snap = interviewSnapshot(request, options.game); return snap.name ? snap : null; }
    if (kind === 'crowd') {
      // Faixa do Geométrico na cor do time da casa do jogo da cena.
      const snap = crowdSnapshot(request);
      const home = options.game && options.game.teams && options.game.teams.home;
      return snap ? { ...snap, color: validHex(home && home.primary) } : null;
    }
    if (kind === 'matchup') return matchupSnapshot(request, options.catalog);
    if (kind === 'poll') return pollSnapshot(request);
    return resultSnapshot(request, options.game, options.catalog);
  }

  function start(kind, request, options = {}) {
    const snap = snapshotFor(kind, request, options);
    if (!snap) return false;
    stop(false);
    const root = document.getElementById('overlayRoot') || document.body;
    const isGeo = Boolean(options.geo);
    box = make(`tvt-box is-${kind}${isGeo ? ' is-geo' : ''}`, root);
    if (!isGeo) {
      const family = textFont();
      if (family) box.style.fontFamily = family;
    }
    current = kind;
    const builders = isGeo ? {
      name: buildGeoName,
      text: buildGeoText,
      interview: buildGeoInterview,
      result: buildGeoResult,
      crowd: buildGeoCrowd,
      matchup: buildGeoMatchup,
      poll: buildGeoPoll
    } : {
      name: buildName,
      text: buildText,
      interview: buildInterview,
      result: buildResult,
      crowd: buildCrowd,
      matchup: buildMatchup,
      poll: buildPoll
    };
    progress = builders[kind](snap, box);
    const duration = DURATION[kind];
    const hold = () => {
      if (!options.fixed) holdTimer = setTimeout(() => stop(true), Math.max(1, Number(options.seconds) || 10) * 1000);
    };
    if (options.instant) { progress(duration); hold(); return true; }
    const t0 = now();
    const mine = box;
    const finish = () => {
      if (box !== mine) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(entryTimer);
      entryTimer = null;
      progress(duration);
      hold();
    };
    const tick = ts => {
      if (box !== mine) return;
      const ms = (ts || now()) - t0;
      if (ms >= duration) { finish(); return; }
      progress(ms);
      rafId = requestAnimationFrame(tick);
    };
    progress(0);
    rafId = requestAnimationFrame(tick);
    entryTimer = setTimeout(finish, duration + 80);
    return true;
  }

  function stop(animated = true) {
    if (!box) return;
    clearHandles();
    const old = box;
    box = null;
    current = null;
    progress = null;
    if (!animated) { old.remove(); return; }
    old.style.transition = `opacity ${EXIT_MS}ms ease-in`;
    old.style.opacity = '0';
    exitTimer = setTimeout(() => old.remove(), EXIT_MS);
  }

  // Pedidos do painel (visual.nameShow, textShow, interviewShow e resultShow). blocked: uma tela cheia do Modelo 3
  // está no ar. options.game e options.catalog: jogo da cena e Banco (entrevista e resultado).
  function update(requests = {}, active = false, options = {}) {
    const list = KINDS.map(kind => [kind, requests[kind] || {}]);
    const extra = { game: options.game, catalog: options.catalog, geo: Boolean(options.geo) };
    if (box && (!active || options.blocked)) stop(false);
    if (!active || !seeded) {
      seeded = true;
      list.forEach(([kind, req]) => { lastIds[kind] = req.id || 0; });
      // Abrir o overlay com um texto fixo já no ar: aparece sem animar.
      if (active && !options.blocked) {
        const open = list.filter(([, req]) => req.action === 'show' && req.fixed && req.id).sort((a, b) => b[1].id - a[1].id)[0];
        if (open) start(open[0], open[1], { ...extra, fixed: true, instant: true });
      }
      return;
    }
    // O pedido mais recente vale (um de cada vez).
    list.sort((a, b) => (a[1].id || 0) - (b[1].id || 0)).forEach(([kind, req]) => {
      if (!req.id || req.id === lastIds[kind]) return;
      lastIds[kind] = req.id;
      if (req.action !== 'show') { if (current === kind) stop(true); return; }
      if (!options.blocked) start(kind, req, { ...extra, seconds: req.seconds, fixed: Boolean(req.fixed) });
    });
  }

  window.PlacarTvTexts = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    current: () => current,
    // Quadro fixo da entrada (testes e fotos): a animação em curso para de redesenhar.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; if (progress) progress(ms); }
  };
})();
