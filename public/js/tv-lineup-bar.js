(function () {
  'use strict';

  // Faixa de escalação do Modelo TV (como na transmissão da Globo, Flu×Santos 18/10): no pé da tela, uma etiqueta com
  // escudo + nome do time na cor dele + esquema; embaixo uma barra escura que mostra uma linha do time por vez
  // (goleiro, defesa, meio, ataque), número em verde-limão e nome em branco. A troca de linha (e de time) é uma
  // varredura verde-limão da esquerda para a direita.

  // ---- Regras puras (testadas) ----
  // Linhas de cada time a partir dos retratos da escalação (window.Placar.model3LineupSnapshot).
  function barPlan(snapshots) {
    return (snapshots || []).filter(snap => snap && (snap.lines || []).some(line => line.length)).map(snap => ({
      name: snap.name,
      crest: snap.crest || '',
      color: snap.primary || (snap.colors && snap.colors.light) || '',
      secondary: snap.secondary || '',
      formation: snap.formation || '',
      lines: snap.lines.filter(line => line.length).map(line => line.map(player => ({
        number: String(player.number === undefined || player.number === null ? '' : player.number).trim(),
        name: String(player.name || '').trim().toLocaleUpperCase('pt-BR')
      })))
    }));
  }

  // Linha do tempo: entrada, cada linha LINE_MS, varredura entre linhas (e entre times), saída.
  const IN_MS = 600;
  const LINE_MS = 3200;
  const WIPE_MS = 500;
  const OUT_MS = 400;
  function timeline(plan) {
    const steps = [];
    let t = IN_MS;
    plan.forEach((team, teamIndex) => team.lines.forEach((line, lineIndex) => {
      steps.push({ team: teamIndex, line: lineIndex, from: t, to: t + LINE_MS });
      t += LINE_MS + WIPE_MS;
    }));
    const end = t - WIPE_MS + OUT_MS;
    return { steps, end };
  }

  window.PlacarTvLineupBarRules = { barPlan, timeline, IN_MS, LINE_MS, WIPE_MS, OUT_MS };
  if (typeof document === 'undefined') return;

  // ---- Desenho (medidas da Globo em 1920×1080) ----
  // Etiqueta começa junto com a barra de baixo e o centro do escudo fica em cima desse começo (como na Globo).
  const TAG = { left: 165, top: 918, height: 54, crest: 64, nameWidth: 262, formWidth: 128 };
  const BAR = { left: 165, top: 978, width: 1479, height: 53 };
  const LIME = '#cdfe92';
  // Cor da varredura em cada modelo: verde-limão no TV, branco no Geométrico, cinza claro no Linha.
  const WIPE_COLOR = { tv: LIME, geo: '#ffffff', linha: '#d9d9d9', soma: '#0a5bff' };
  // Soma (mockup imagens-soma/mockups/soma-faixas.html): uma linha só — quadro do escudo · nome · etiqueta branca da
  // linha · jogadores no meio do espaço preto (esquema no canto) — e o filete branco + faixa azul embaixo.
  const SOMA = { left: 165, top: 940, width: 1590, height: 62, crest: 92, name: 260, label: 150 };
  // Nome de cada linha (etiqueta branca do Geométrico): goleiro, defesa, meio-campo(s), ataque.
  const lineName = (index, total) => (index === 0 ? 'GOLEIRO' : index === 1 ? 'DEFESA' : index === total - 1 ? 'ATAQUE' : 'MEIO-CAMPO');
  const ease = t => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };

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

  const darken = (hex, amount) => {
    const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#333333';
    const channel = i => Math.max(0, Math.round(parseInt(clean.slice(i, i + 2), 16) * (1 - amount)));
    return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
  };
  const lift = hex => (window.PlacarLinhaRules && window.PlacarLinhaRules.liftBlack ? window.PlacarLinhaRules.liftBlack(hex || '#333333') : (hex || '#333333'));

  let box = null;
  let parts = null;
  let plan = [];
  let line = null;
  let shown = { team: -1, line: -1 };
  let t0 = 0;
  let rafId = 0;
  let onDone = null;
  let style = 'tv';

  function buildSoma(root) {
    box = make('tvlb-box is-soma', root);
    const tag = make('tvlb-tag', box);
    Object.assign(tag.style, { left: `${SOMA.left}px`, top: `${SOMA.top}px`, height: `${SOMA.height}px` });
    const tile = make('tvlb-sm-crest', tag);
    const crest = make('', tile, 'img');
    crest.referrerPolicy = 'no-referrer';
    const name = make('tvlb-name', tag);
    name.style.width = `${SOMA.name}px`;
    const nameText = make('tvlb-name-text', name, 'span');
    const label = make('tvlb-sm-label', tag);
    const barLeft = SOMA.left + SOMA.crest + SOMA.name + SOMA.label;
    const barWidth = SOMA.width - SOMA.crest - SOMA.name - SOMA.label;
    const bar = make('tvlb-bar', box);
    Object.assign(bar.style, { left: `${barLeft}px`, top: `${SOMA.top}px`, width: `${barWidth}px`, height: `${SOMA.height}px` });
    line = make('tvlb-line', bar);
    const form = make('tvlb-form', bar);
    const wipe = make('tvlb-wipe', box);
    Object.assign(wipe.style, { left: `${barLeft}px`, top: `${SOMA.top}px`, width: `${barWidth}px`, height: `${SOMA.height}px`, background: WIPE_COLOR.soma });
    const white = make('tvlb-sm-white', box);
    Object.assign(white.style, { left: `${SOMA.left}px`, top: `${SOMA.top + SOMA.height}px`, width: `${SOMA.width}px` });
    const blue = make('tvlb-sm-blue', box);
    Object.assign(blue.style, { left: `${SOMA.left}px`, top: `${SOMA.top + SOMA.height + 4}px`, width: `${SOMA.width}px` });
    parts = { tag, name, nameText, form, crest, tile, bar, wipe, label, strip: null, under: [white, blue] };
  }

  function build() {
    const root = document.getElementById('overlayRoot') || document.body;
    if (style === 'soma') { buildSoma(root); return; }
    box = make(`tvlb-box is-${style}`, root);
    const family = style === 'tv' ? textFont() : '';
    if (family) box.style.fontFamily = family;
    const tag = make('tvlb-tag', box);
    Object.assign(tag.style, { left: `${TAG.left}px`, top: `${TAG.top}px`, height: `${TAG.height}px` });
    const name = make('tvlb-name', tag);
    name.style.width = `${TAG.nameWidth}px`;
    const nameText = make('tvlb-name-text', name, 'span');
    const form = make('tvlb-form', tag);
    form.style.width = `${TAG.formWidth}px`;
    const crest = make('tvlb-crest', box, 'img');
    crest.referrerPolicy = 'no-referrer';
    Object.assign(crest.style, { left: `${TAG.left - TAG.crest / 2}px`, top: `${TAG.top + (TAG.height - TAG.crest) / 2}px`, width: `${TAG.crest}px`, height: `${TAG.crest}px` });
    const bar = make('tvlb-bar', box);
    Object.assign(bar.style, { left: `${BAR.left}px`, top: `${BAR.top}px`, width: `${BAR.width}px`, height: `${BAR.height}px` });
    line = make('tvlb-line', bar);
    const wipe = make('tvlb-wipe', box);
    Object.assign(wipe.style, { left: `${BAR.left}px`, top: `${BAR.top}px`, width: `${BAR.width}px`, height: `${BAR.height}px`, background: LIME });
    wipe.style.background = WIPE_COLOR[style] || LIME;
    // Geométrico: etiqueta branca com o nome da linha e a faixinha das cores do time embaixo da barra.
    const label = style === 'geo' ? make('tvlb-label', box) : null;
    const strip = style === 'geo' ? make('tvlb-strip', box) : null;
    if (strip) Object.assign(strip.style, { left: `${BAR.left}px`, top: `${BAR.top + BAR.height}px`, width: `${BAR.width}px` });
    parts = { tag, name, nameText, form, crest, bar, wipe, label, strip };
  }

  function showTeam(index) {
    const team = plan[index];
    const color = lift(team.color);
    // TV: degradê na cor do time; Geométrico: bloco preto (a cor vai na faixinha); Linha: pílula na cor do time.
    if (parts.tile) {
      const R = window.PlacarSomaRules;
      parts.tile.style.background = R ? R.teamGradient(team.color, 'home') : color;
    }
    parts.name.style.background = style === 'geo' ? '#000' : style === 'linha' ? color : `linear-gradient(90deg, ${color}, ${darken(color, 0.35)})`;
    if (parts.strip) {
      const P = window.Placar;
      const colors = P && P.geoStripColors ? P.geoStripColors({ primary: team.color, secondary: team.secondary }) : [color];
      const paint = P && P.geoStripPaint ? P.geoStripPaint(colors, 0, 100) : color;
      parts.strip.style.background = String(paint).includes('%') ? `linear-gradient(90deg, ${paint})` : paint;
    }
    parts.nameText.textContent = team.name;
    parts.form.textContent = team.formation;
    if (team.crest) { parts.crest.style.visibility = ''; parts.crest.src = team.crest; } else parts.crest.style.visibility = 'hidden';
  }

  function showLine(teamIndex, lineIndex) {
    if (shown.team === teamIndex && shown.line === lineIndex) return;
    if (shown.team !== teamIndex) showTeam(teamIndex);
    shown = { team: teamIndex, line: lineIndex };
    const players = plan[teamIndex].lines[lineIndex];
    if (parts.label) parts.label.textContent = style === 'soma' ? lineName(lineIndex, plan[teamIndex].lines.length) : `ESCALAÇÃO · ${lineName(lineIndex, plan[teamIndex].lines.length)}`;
    line.textContent = '';
    if (style === 'soma') { somaLine(players); return; }
    players.forEach(player => {
      const cell = make('tvlb-player', line);
      cell.style.width = `${100 / players.length}%`;
      if (player.number) make('tvlb-number', cell, 'b').textContent = player.number;
      const label = make('tvlb-player-name', cell, 'span');
      label.textContent = player.name;
      // Nome que não cabe na vaga: só o sobrenome (como a Globo); se ainda não couber, letra menor (até 20 px).
      const fits = () => cell.scrollWidth <= cell.clientWidth;
      if (!fits() && window.Placar && window.Placar.shortPlayerName) label.textContent = window.Placar.shortPlayerName(player.name).toLocaleUpperCase('pt-BR');
      const base = style === 'geo' ? 34 : 26;
      for (let size = base; !fits() && size >= base - 8; size -= 1) cell.style.fontSize = size + "px";
    });
  }

  // Soma: jogadores juntos no meio do espaço preto; não coube → só os sobrenomes, depois letra menor (até 18 px).
  function somaLine(players) {
    const labels = players.map(player => {
      const cell = make('tvlb-player', line);
      if (player.number) make('tvlb-number', cell, 'b').textContent = player.number;
      const label = make('tvlb-player-name', cell, 'span');
      label.textContent = player.name;
      return { cell, label, player };
    });
    // Centralizado, o que passa vaza dos dois lados: mede a soma das vagas + espaços contra o espaço livre (sem o esquema).
    const fits = () => {
      const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
      const used = labels.reduce((sum, item) => sum + item.cell.offsetWidth, 0) + gap * Math.max(0, labels.length - 1);
      return used <= line.clientWidth - 136;
    };
    if (!fits() && window.Placar && window.Placar.shortPlayerName) labels.forEach(({ label, player }) => { label.textContent = window.Placar.shortPlayerName(player.name).toLocaleUpperCase('pt-BR'); });
    if (!fits()) line.style.gap = '20px';
    for (let size = 23; !fits() && size >= 18; size -= 1) labels.forEach(({ cell }) => { cell.style.fontSize = `${size}px`; });
  }

  // Estado num instante (ms desde o começo): usado pela animação e pelos prints/testes.
  function applyAt(ms) {
    if (!box) return;
    const { steps, end } = timeline(plan);
    const open = ease(ms / IN_MS);
    parts.tag.style.clipPath = open >= 1 ? '' : `inset(0 ${((1 - open) * 100).toFixed(2)}% 0 0)`;
    parts.crest.style.opacity = String(Math.min(1, ms / (IN_MS / 2)));
    const barOpen = ease((ms - IN_MS * 0.3) / IN_MS);
    parts.bar.style.clipPath = barOpen >= 1 ? '' : `inset(0 ${((1 - Math.max(0, barOpen)) * 100).toFixed(2)}% 0 0)`;
    if (parts.under) parts.under.forEach(node => { node.style.clipPath = barOpen >= 1 ? '' : `inset(0 ${((1 - Math.max(0, barOpen)) * 100).toFixed(2)}% 0 0)`; });
    const out = Math.max(0, Math.min(1, (ms - (end - OUT_MS)) / OUT_MS));
    box.style.opacity = String(1 - out);
    // Linha no ar: a do passo atual; na varredura, a metade que cobre ainda mostra a velha e a que descobre a nova.
    let current = steps[0];
    let wipe = null;
    for (let i = 0; i < steps.length; i += 1) {
      if (ms >= steps[i].from) current = steps[i];
      const next = steps[i + 1];
      if (next && ms >= steps[i].to && ms < next.from) wipe = { progress: (ms - steps[i].to) / WIPE_MS, next };
    }
    if (wipe) {
      const p = wipe.progress;
      // Primeira metade: o verde cresce da esquerda até cobrir; segunda: troca o conteúdo e o verde sai pela direita.
      if (p < 0.5) {
        const grow = ease(p / 0.5);
        parts.wipe.style.clipPath = `inset(0 ${((1 - grow) * 100).toFixed(2)}% 0 0)`;
      } else {
        current = wipe.next;
        const leave = ease((p - 0.5) / 0.5);
        parts.wipe.style.clipPath = `inset(0 0 0 ${(leave * 100).toFixed(2)}%)`;
      }
      parts.wipe.style.display = '';
    } else parts.wipe.style.display = 'none';
    if (current) showLine(current.team, current.line);
  }

  function start(snapshots, done) {
    stop();
    plan = barPlan(snapshots);
    if (!plan.length) return false;
    onDone = done || null;
    shown = { team: -1, line: -1 };
    build();
    applyAt(0);
    t0 = performance.now();
    const { end } = timeline(plan);
    const tick = () => {
      const ms = performance.now() - t0;
      if (ms >= end) { const callback = onDone; stop(); if (callback) callback(); return; }
      applyAt(ms);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return true;
  }

  function stop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (box) box.remove();
    box = null;
    parts = null;
    onDone = null;
  }

  // Pedido do painel (visual.lineupBarShow): mode casa/visitante/os dois; a escalação do momento (as trocas já
  // entram nos titulares). Só no Modelo TV; a primeira leitura só anota o pedido.
  let lastRequestId = 0;
  let seeded = false;
  function update(request = {}, game = null, active = false, options = {}) {
    const wanted = options.style || 'tv';
    if (box && wanted !== style) stop();
    style = wanted;
    if (box && !active) stop();
    if (!active || !seeded) { seeded = true; lastRequestId = request.id || 0; return; }
    if (!request.id || request.id === lastRequestId) return;
    lastRequestId = request.id;
    if (request.action !== 'show') { stop(); return; }
    if (!game || !window.Placar || !window.Placar.model3LineupSnapshot) return;
    const sides = request.mode === 'both' ? ['home', 'away'] : [request.mode === 'away' ? 'away' : 'home'];
    const snapshots = sides.map(side => ({ ...window.Placar.model3LineupSnapshot(game, side, {}), primary: ((game.teams || {})[side] || {}).primary || '', secondary: ((game.teams || {})[side] || {}).secondary || '' }));
    start(snapshots);
  }

  window.PlacarTvLineupBar = {
    start,
    stop,
    update,
    busy: () => Boolean(box),
    // Para prints e testes: para a animação e mostra o instante pedido.
    setProgress: ms => { if (rafId) cancelAnimationFrame(rafId); rafId = 0; applyAt(ms); }
  };
})();
