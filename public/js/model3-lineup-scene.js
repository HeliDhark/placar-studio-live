(function () {
  'use strict';

  // Escalação do Modelo 3: monta, a partir do projeto "Escalação" do pacote, a cena de um time.
  // O pacote traz cada linha em versões de 1 a 5 jogadores, em quatro janelas de tempo; aqui fica só a versão
  // certa de cada linha (emprestada de outra janela quando falta), o quadro final vem logo depois da última linha
  // e cada camada é marcada com o dado que mostra (lineupRole + player).
  const WINDOWS = [6633, 11866, 17100, 22366];
  const FIRST_LINE = 6633;
  const LINE_STEP = 5233;
  const BOARD_FROM = 27000;
  const BOARD_PART = 27600;
  const BOARD_HOLD = 33800;
  const COACH_PANEL = 418.6;
  const CREST_LIFT = 18;
  const STRIP_SCALE = 2.08;
  // Deslocamento vertical entre duas chaves [ms, px], preso nas pontas.
  function liftAt(keys, ms) {
    const [[t0, v0], [t1, v1]] = keys;
    if (ms <= t0) return v0;
    if (ms >= t1) return v1;
    return v0 + (v1 - v0) * (ms - t0) / (t1 - t0);
  }
  const HOLD_BEFORE_END = 700;
  const LINE_GROUP = /^(\d) Jogador(es)?/;

  const windowOf = layer => WINDOWS.reduce((best, start, index) => Math.abs(layer.start - start) < Math.abs(layer.start - WINDOWS[best]) ? index : best, 0);
  const firstX = layer => ((layer.tracks.location || [])[0] || { v: [0] }).v[0];

  function shift(layer, dt) {
    layer.start += dt;
    layer.end += dt;
    Object.values(layer.tracks || {}).forEach(keys => keys.forEach(key => { key.t += dt; }));
  }

  // Foto, número e nome de um espaço de jogador (filhos do grupo do espaço).
  function markSlot(group, player) {
    (group.scene ? group.scene.layers : []).forEach(layer => {
      if (layer.fill && layer.fill.type === 'image') Object.assign(layer, { lineupRole: 'photo', player });
      else if (layer.kind === 'text' && /^\d+$/.test(String(layer.text.content).trim())) Object.assign(layer, { lineupRole: 'number', player });
      else if (layer.kind === 'text' && String(layer.text.content).trim() === 'NOME') Object.assign(layer, { lineupRole: 'name', player });
    });
  }

  function buildLineupScene(base, lineup) {
    const scene = JSON.parse(JSON.stringify(base));
    const lines = lineup.lines || [];
    const outfield = lines.slice(1);
    const delta = (outfield.length - 4) * LINE_STEP;
    const versions = WINDOWS.map(() => ({}));
    const others = [];
    for (const layer of scene.layers) {
      const match = layer.kind === 'group' && LINE_GROUP.exec(layer.label);
      if (match) versions[windowOf(layer)][Number(match[1])] = layer;
      else others.push(layer);
    }
    // Linhas: versão com o número certo de jogadores, colocada na janela da linha.
    const chosen = outfield.map((line, index) => {
      const own = versions[Math.min(index, WINDOWS.length - 1)][line.length];
      const source = own || versions.map(item => item[line.length]).find(Boolean);
      if (!source) return null;
      const group = own ? source : JSON.parse(JSON.stringify(source));
      shift(group, FIRST_LINE + index * LINE_STEP - WINDOWS[windowOf(source)]);
      const slots = (group.scene ? group.scene.layers : []).filter(layer => layer.kind === 'group').sort((a, b) => firstX(a) - firstX(b));
      // Versão de 1 jogador não tem subgrupos: foto, número e nome ficam direto no grupo (como no goleiro).
      if (slots.length) slots.forEach((slot, slotIndex) => markSlot(slot, line[slotIndex] || null));
      else markSlot(group, line[0] || null);
      return group;
    }).filter(Boolean);
    // Quadro final depois da última linha; o que atravessa (fundo, cabeçalho, escudo) estica junto.
    for (const layer of others) {
      if (layer.start >= BOARD_FROM) shift(layer, delta);
      else if (layer.end > BOARD_FROM) {
        layer.end += delta;
        Object.values(layer.tracks || {}).forEach(keys => keys.forEach(key => { if (key.t > BOARD_FROM) key.t += delta; }));
      }
    }
    // Marcas de topo.
    const pitchSpots = window.Placar.lineupPitch(lines);
    const players = lines.flat();
    for (const layer of others) {
      const content = layer.kind === 'text' ? String(layer.text.content).trim() : '';
      if (content === 'NOME DO TIME') layer.lineupRole = 'teamName';
      else if (layer.kind === 'text' && /^\d(-\d)+$/.test(content)) layer.lineupRole = 'formation';
      else if (content === 'RESERVAS') layer.lineupRole = 'benchTitle';
      else if (layer.fill && layer.fill.type === 'image' && /logo/i.test(layer.label)) {
        layer.lineupRole = 'crest';
        // No pacote o escudo fica 18 px abaixo do meio da faixa do nome do time: sobe até o meio (y 170).
        (layer.tracks.location || []).forEach(key => { key.v[1] -= CREST_LIFT; });
      } else if (layer.fill && layer.fill.type === 'image' && /técnico/i.test(layer.label)) {
        layer.lineupRole = 'coachPhoto';
        // A caixa da foto do pacote (427 px) é mais larga que o painel do técnico (418 px): encolhe até o painel,
        // mantendo o centro e a base (sem sobrar pelos lados nem embaixo da faixa).
        const before = 2 * layer.size[0] * ((layer.tracks.scale || [])[0] || { v: [1] }).v[0];
        const factor = COACH_PANEL / before;
        (layer.tracks.scale || []).forEach(key => { key.v = key.v.map(value => value * factor); });
        (layer.tracks.location || []).forEach(key => { key.v[1] += (before - COACH_PANEL) / 2; });
      }
      else if (layer.fill && layer.fill.type === 'image' && /^301/.test(layer.label)) layer.lineupRole = 'pitch';
      else if (layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616' && Math.abs(firstX(layer) - 1477) < 20) layer.lineupRole = 'benchPanel';
      else if (layer.kind === 'group' && layer.label === 'Goleiro') markSlot(layer, players[0] || null);
      // Faixas na cor do time em cima dos painéis do técnico e dos reservas: no pacote a dos reservas fica em 2,065 e não
      // chega à ponta esquerda do painel (medido na tela: 2,08). A do técnico (2,085–2,09) já bate.
      else if (layer.kind === 'shape' && String(layer.fill && layer.fill.from).toLowerCase() === '#ff11113b') {
        (layer.tracks.scale || []).forEach(key => { if (key.v[0] > 2 && key.v[0] < STRIP_SCALE) key.v[0] = STRIP_SCALE; });
      } else if (layer.kind === 'group' && layer.label === 'Técnico') {
        (layer.scene ? layer.scene.layers : []).forEach(item => { if (item.kind === 'text' && String(item.text.content).trim() === 'NOME') item.lineupRole = 'coachName'; });
      } else if (layer.kind === 'group' && layer.label === 'Escalação') {
        // Campo: um marcador por jogador, na posição do esquema (o "Grupo 3" original é o goleiro, em 960,540).
        const markers = (layer.scene ? layer.scene.layers : []).filter(item => item.kind === 'group' && /^Grupo 3/.test(item.label));
        const kept = markers.slice(0, players.length);
        const groupScale = Math.abs(((layer.tracks.scale || []).slice(-1)[0] || { v: [1] }).v[0]) || 1;
        // Distância ao vizinho mais perto da mesma linha (o nome não pode passar dela).
        const spanOf = index => {
          const spot = pitchSpots[index];
          const gaps = pitchSpots.slice(0, kept.length).filter((other, j) => j !== index && Math.abs(other.y - spot.y) < 20).map(other => Math.abs(other.x - spot.x));
          return gaps.length ? Math.min(...gaps) * groupScale : null;
        };
        kept.forEach((marker, index) => {
          const spot = pitchSpots[index];
          marker.pitchSlot = index;
          marker.tracks.location = [{ t: (marker.tracks.location || [{ t: 0 }])[0].t, v: [960 + spot.x, 540 + spot.y, 0], e: null }];
          // Número centrado no quadradinho (no pacote o texto fica 1 px à direita dele): guarda a distância e a escala.
          const square = (marker.scene ? marker.scene.layers : []).find(item => item.kind === 'shape');
          if (square) {
            square.lineupRole = 'pitchSquare';
            square.playerIndex = index;
            square.player = players[index];
          }
          (marker.scene ? marker.scene.layers : []).forEach(item => {
            if (item.kind !== 'text') return;
            if (/^\d+$/.test(String(item.text.content).trim())) {
              Object.assign(item, { lineupRole: 'number', player: players[index] });
              if (square) Object.assign(item, { squareDx: firstX(square) - firstX(item), textScale: ((item.tracks.scale || [])[0] || { v: [1] }).v[0] || 1 });
            }
            else if (String(item.text.content).trim() === 'NOME') Object.assign(item, { lineupRole: 'name', player: players[index], pitchSlotName: true, slotSpan: spanOf(index) });
          });
        });
        layer.scene.layers = layer.scene.layers.filter(item => !markers.includes(item) || kept.includes(item));
      }
    }
    // Coluna dos reservas: no pacote o painel entra 5,3 px abaixo do painel do campo e vai subindo devagar (ainda está
    // 1,2 px abaixo no quadro parado). liftKeys deixa o painel parado na altura do campo; a faixa do topo e "RESERVAS"
    // (que não se mexem no pacote) sobem o mesmo que o painel no quadro parado.
    const benchPanel = others.find(layer => layer.lineupRole === 'benchPanel');
    const pitchPanel = others.find(layer => layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616' && Math.abs(firstX(layer) - 950) < 20);
    const benchKeys = benchPanel ? (benchPanel.tracks.location || []).slice(0, 2) : [];
    if (pitchPanel && benchKeys.length === 2) {
      const pitchY = pitchPanel.tracks.location[0].v[1];
      const round = value => Math.round(value * 10) / 10;
      benchPanel.liftKeys = benchKeys.map(key => [key.t, round(pitchY - key.v[1])]);
      const benchBar = others.find(layer => layer.kind === 'shape' && firstX(layer) > 1300 && String(layer.fill && (layer.fill.color || layer.fill.from)).toLowerCase() === '#ff11113b');
      if (benchBar) {
        benchBar.lineupRole = 'benchBar';
        // Alinha o topo da barra colorida dos reservas (Y = 245.02) exatamente com o topo do painel do campo (Y = 239.68)
        benchBar.liftY = -5.3;
      }
      const benchTitle = others.find(layer => layer.lineupRole === 'benchTitle');
      if (benchTitle) {
        // Encosta o título "RESERVAS" logo abaixo da barra colorida, eliminando o vão vazio de quase 50 px
        benchTitle.liftY = -20;
      }
    }
    // Mantém a ordem original das camadas (o desenho depende dela).
    scene.layers = orderLike(base, [...others, ...chosen], chosen);
    scene.duration = base.duration + delta;
    const parts = [{ kind: 'gk', from: 0, hold: FIRST_LINE - HOLD_BEFORE_END, to: FIRST_LINE }];
    outfield.forEach((line, index) => {
      const from = FIRST_LINE + index * LINE_STEP;
      parts.push({ kind: 'line', from, hold: from + LINE_STEP - HOLD_BEFORE_END, to: from + LINE_STEP });
    });
    parts.push({ kind: 'board', from: BOARD_PART + delta, hold: BOARD_HOLD + delta, to: scene.duration });
    return { scene, parts };
  }

  // Ordem de desenho: a das camadas no pacote; linhas emprestadas entram no lugar da primeira versão de linha.
  function orderLike(base, layers, chosen) {
    const firstLine = base.layers.findIndex(layer => layer.kind === 'group' && LINE_GROUP.test(layer.label));
    const head = layers.filter(layer => !chosen.includes(layer));
    const before = head.filter(layer => base.layers.findIndex(item => item.id === layer.id && item.label === layer.label) < firstLine);
    const after = head.filter(layer => !before.includes(layer));
    return [...before, ...chosen, ...after];
  }

  window.PlacarModel3LineupScene = { buildLineupScene, LINE_STEP, liftAt };
})();
