(function () {
  'use strict';

  // Escalação do Modelo 3: toca, no canvas do Modelo 3, a cena montada a partir do projeto "Escalação" do pacote.
  // Automático: segue os tempos do pacote. Manual: para no fim de cada parte e espera o Avançar.
  const { drawScene } = window.PlacarModel3Render;
  const { buildLineupScene, liftAt } = window.PlacarModel3LineupScene;
  const timelines = window.PlacarModel3Timelines || {};
  const FADE_MS = 300;
  const BENCH_PAGE_MS = 5000;
  // Medidas em pixels de tela.
  const NAME_WIDTH_LINE = 150;
  const NAME_WIDTH_PITCH = 110;
  const TEAM_NAME_WIDTH = 420;
  const BENCH_ROW = 44;
  const BENCH_TOP = 210;
  const BENCH_PAD = 26;
  const FORMATION_GAP = 16;

  let scale = 1;
  let run = null;
  let frame = 0;
  let timer = 0;
  const images = new Map();
  let silhouetteCanvas = null;
  let pitchCanvas = null;
  const crests = new Map();

  const canvas = () => window.PlacarModel3 && window.PlacarModel3.canvas();
  const hex = color => /^#[0-9a-f]{6}$/i.test(color || '') ? `#ff${color.slice(1)}` : color;

  // Silhueta neutra (cabeça e ombros) para jogador ou técnico sem foto.
  function silhouette() {
    if (silhouetteCanvas) return silhouetteCanvas;
    const element = document.createElement('canvas');
    // Mais estreita que a foto típica: na linha de 5 do pacote os espaços ficam a ~250 px.
    element.width = 240;
    element.height = 380;
    const g = element.getContext('2d');
    g.fillStyle = 'rgba(190,198,208,0.55)';
    g.beginPath();
    g.arc(120, 120, 62, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(22, 380);
    g.quadraticCurveTo(28, 222, 120, 212);
    g.quadraticCurveTo(212, 222, 218, 380);
    g.closePath();
    g.fill();
    silhouetteCanvas = element;
    return element;
  }

  // Foto pela URL; enquanto carrega ou se falhar, a silhueta.
  function imageFor(src) {
    if (!src) return silhouette();
    if (!images.has(src)) {
      const image = new Image();
      const entry = { image, ok: false, failed: false };
      image.onload = () => { entry.ok = true; draw(); };
      image.onerror = () => { entry.failed = true; };
      image.src = src;
      images.set(src, entry);
    }
    const entry = images.get(src);
    return entry.ok ? entry.image : silhouette();
  }

  // Campo desenhado por código, com as medidas da imagem do pacote (linhas brancas sobre transparente).
  function pitch() {
    if (pitchCanvas) return pitchCanvas;
    const element = document.createElement('canvas');
    element.width = 1920;
    element.height = 1080;
    const g = element.getContext('2d');
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    g.strokeRect(682, 264, 556, 686);
    g.beginPath();
    g.moveTo(682, 607);
    g.lineTo(1238, 607);
    g.stroke();
    g.beginPath();
    g.arc(960, 607, 56, 0, Math.PI * 2);
    g.stroke();
    g.strokeRect(835, 264, 250, 100);
    g.strokeRect(835, 850, 250, 100);
    pitchCanvas = element;
    return element;
  }

  // Sem escudo: a sigla no lugar dele.
  function crestFallback(abbr) {
    if (crests.has(abbr)) return crests.get(abbr);
    const element = document.createElement('canvas');
    element.width = 240;
    element.height = 240;
    const g = element.getContext('2d');
    g.fillStyle = '#ffffff';
    g.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(abbr, 120, 124);
    crests.set(abbr, element);
    return element;
  }

  function makeBind(team, state) {
    const data = team.snapshot;
    const fonts = (window.PlacarModel3 && window.PlacarModel3.fontHooks) || {};
    return {
      text(layer, original) {
        const player = layer.player;
        switch (layer.lineupRole) {
          case 'number': return player ? String(player.number || '') : '';
          case 'name': return player ? String(player.name || '').toLocaleUpperCase('pt-BR') : '';
          case 'teamName': return data.name;
          case 'formation': return data.formation;
          case 'coachName': return data.coach ? data.coach.name.toLocaleUpperCase('pt-BR') : '';
          default: return original;
        }
      },
      image(layer) {
        if (layer.lineupRole === 'photo') return layer.player ? imageFor(layer.player.photo) : null;
        if (layer.lineupRole === 'coachPhoto') return data.coach ? imageFor(data.coach.photo) : null;
        if (layer.lineupRole === 'crest') return data.crest ? (images.get(data.crest) && images.get(data.crest).ok ? images.get(data.crest).image : (imageFor(data.crest), crestFallback(data.abbr))) : crestFallback(data.abbr);
        if (layer.lineupRole === 'pitch') return pitch();
        return null;
      },
      hidden(layer) {
        if (['photo', 'number', 'name'].includes(layer.lineupRole)) return !layer.player;
        if (layer.lineupRole === 'coachPhoto' || layer.lineupRole === 'coachName') return !data.coach;
        return false;
      },
      fill(layer, original, context) {
        if (layer.lineupRole === 'benchPanel') {
          const m = context.getTransform();
          const [w, h] = layer.size || [100, 100];
          state.benchRect = { left: m.e - Math.abs(m.a) * w, top: m.f - Math.abs(m.d) * h, width: 2 * Math.abs(m.a) * w, height: 2 * Math.abs(m.d) * h };
        }
        // Barras azul-escuras do pacote ficam na cor do time (vermelho no vídeo do Flamengo).
        if (String(original || '').toLowerCase() === '#ff11113b') return hex(data.colors.light);
        return original;
      },
      // O esquema vem logo depois do nome do time (no vídeo: "FLAMENGO 4-2-3-1"), não na posição fixa do pacote.
      drawn(layer, content, context, x, width) {
        if (layer.lineupRole !== 'teamName') return;
        const m = context.getTransform();
        const right = layer.text.align === 'left' ? x + width : layer.text.align === 'right' ? x : x + width / 2;
        state.nameRight = m.e + m.a * right;
      },
      shiftX(layer, content, context, width) {
        // Número do campo: centro da tinta dos algarismos no centro do quadradinho.
        if (layer.lineupRole === 'number' && layer.squareDx != null) {
          const ink = context.measureText(content);
          const left = ink.actualBoundingBoxLeft != null ? ink.actualBoundingBoxLeft : width / 2;
          const right = ink.actualBoundingBoxRight != null ? ink.actualBoundingBoxRight : width / 2;
          return layer.squareDx / layer.textScale - (right - left) / 2;
        }
        // "RESERVAS" começa na mesma margem da lista dos reservas.
        if (layer.lineupRole === 'benchTitle' && state.benchRect) {
          const m = context.getTransform();
          const left = layer.text.align === 'left' ? -layer.text.wrap / 2 : layer.text.align === 'right' ? layer.text.wrap / 2 - width : -width / 2;
          return (state.benchRect.left + BENCH_PAD - (m.e + m.a * left)) / (m.a || 1);
        }
        if (layer.lineupRole !== 'formation' || state.nameRight == null) return 0;
        const m = context.getTransform();
        const left = layer.text.align === 'left' ? -layer.text.wrap / 2 : layer.text.align === 'right' ? layer.text.wrap / 2 - width : -width / 2;
        return (state.nameRight + FORMATION_GAP - (m.e + m.a * left)) / (m.a || 1);
      },
      // Barras em degradê (#11113B → #1D2964 no pacote): na cor do time, do escuro para o claro.
      gradient(layer, from, to) {
        if (String(from).toLowerCase() === '#ff11113b') return [hex(data.colors.dark), hex(data.colors.light)];
        return [from, to];
      },
      offset: layer => (layer.liftKeys ? [0, liftAt(layer.liftKeys, state.ms)] : layer.liftY ? [0, layer.liftY] : null),
      fitWidth(layer, content, context) {
        const scaleX = Math.abs(context.getTransform().a) || 1;
        if (layer.lineupRole === 'name') return (layer.pitchSlotName ? NAME_WIDTH_PITCH : NAME_WIDTH_LINE) / scaleX;
        if (layer.lineupRole === 'teamName' || layer.lineupRole === 'coachName') return TEAM_NAME_WIDTH / scaleX;
        return 0;
      },
      font: fonts.font,
      weight: fonts.weight
    };
  }

  // Lista de reservas dentro do painel da direita do quadro final.
  function drawBench(ctx, team, state) {
    const rect = state.benchRect;
    const data = team.snapshot;
    if (!rect || !data.bench.length) return;
    const page = data.benchLayout.pages[Math.min(run.benchPage, data.benchLayout.pages.length - 1)] || [0, 0];
    const items = data.bench.slice(page[0], page[1]);
    const columns = data.benchLayout.columns;
    const perColumn = Math.ceil(items.length / columns) || 1;
    const columnWidth = (rect.width - BENCH_PAD * 2) / columns;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    items.forEach((player, index) => {
      const column = Math.floor(index / perColumn);
      const row = index % perColumn;
      const x = rect.left + BENCH_PAD + column * columnWidth;
      const y = rect.top + BENCH_TOP + row * BENCH_ROW;
      ctx.font = 'bold 22px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(player.number || ''), x + 34, y);
      const name = String(player.name || '').toLocaleUpperCase('pt-BR');
      let size = 20;
      ctx.font = `${size}px "Segoe UI", Arial, sans-serif`;
      const room = columnWidth - 52;
      const width = ctx.measureText(name).width;
      if (width > room) size = Math.max(10, Math.floor(size * room / width));
      ctx.font = `${size}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(name, x + 46, y);
    });
    ctx.restore();
  }

  function currentMs() {
    if (!run) return 0;
    const segment = run.segment;
    if (!segment) return run.ms;
    const elapsed = (performance.now() - segment.startedAt) / scale;
    return Math.min(segment.to, segment.from + elapsed);
  }

  function draw() {
    const element = canvas();
    if (!element || !run) return;
    const ctx = element.getContext('2d');
    const team = run.teams[run.teamIndex];
    const ms = currentMs();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, element.width || 1920, element.height || 1080);
    ctx.save();
    if (run.fade) ctx.globalAlpha = Math.max(0, 1 - (performance.now() - run.fade.startedAt) / (FADE_MS * scale));
    const state = { benchRect: null, ms };
    drawScene(ctx, team.scene, ms, makeBind(team, state));
    if (team.parts[run.partIndex].kind === 'board') drawBench(ctx, team, state);
    ctx.restore();
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(tick, Math.max(0, delay));
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function loop() {
    frame = 0;
    if (!run) return;
    draw();
    tick();
    if (run && (run.segment || run.fade)) frame = requestAnimationFrame(loop);
  }

  // Avança o estado quando o trecho atual chega ao fim (também chamado por timer, se os quadros pararem).
  function tick() {
    if (!run) return;
    if (run.fade) {
      if (performance.now() - run.fade.startedAt >= FADE_MS * scale) finish();
      return;
    }
    const segment = run.segment;
    if (!segment || currentMs() < segment.to) return;
    run.ms = segment.to;
    run.segment = null;
    const done = segment.then;
    if (done) done();
    draw();
  }

  function play(from, to, then) {
    run.ms = from;
    run.segment = { from, to, startedAt: performance.now(), then };
    schedule((to - from) * scale + 20);
    draw();
  }

  function hold(then, delay) {
    run.segment = null;
    clearTimeout(timer);
    timer = setTimeout(() => { if (run) then(); }, delay * scale);
    draw();
  }

  const part = () => run.teams[run.teamIndex].parts[run.partIndex];

  // Toca a parte atual até o ponto de parada (manual) ou até o fim (automático).
  function playPart(from = part().from) {
    const current = part();
    run.paused = false;
    run.benchPage = 0;
    if (current.kind === 'board') return play(from, current.hold, atBoardHold);
    if (run.auto) return play(from, current.to, nextPart);
    play(from, current.hold, () => { run.paused = true; });
  }

  // Quadro final: no automático, mostra cada página de reservas por 5 s e sai; no manual, espera.
  function atBoardHold() {
    const pages = run.teams[run.teamIndex].snapshot.benchLayout.pages.length;
    if (!run.auto) { run.paused = true; return; }
    const nextPage = () => {
      if (run.benchPage < pages - 1) { run.benchPage += 1; draw(); hold(nextPage, BENCH_PAGE_MS); }
      else boardExit();
    };
    if (pages > 1) hold(nextPage, BENCH_PAGE_MS);
    else boardExit();
  }

  function boardExit() {
    run.paused = false;
    play(Math.max(currentMs(), part().hold), part().to, nextTeam);
  }

  function nextPart() {
    if (run.partIndex < run.teams[run.teamIndex].parts.length - 1) {
      run.partIndex += 1;
      playPart(Math.max(currentMs(), part().from));
    } else nextTeam();
  }

  function firstPart(team) {
    return run.presentation === 'board' ? team.parts.length - 1 : 0;
  }

  function nextTeam() {
    if (run.teamIndex < run.teams.length - 1) {
      run.teamIndex += 1;
      run.partIndex = firstPart(run.teams[run.teamIndex]);
      playPart();
    } else finish();
  }

  function finish() {
    const done = run && run.onEnd;
    run = null;
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const element = canvas();
    if (element) element.getContext('2d').clearRect(0, 0, element.width || 1920, element.height || 1080);
    if (done) done();
  }

  function start(snapshots, presentation, auto, onEnd) {
    if (run) finish();
    const base = timelines.escalacao;
    const teams = (snapshots || []).filter(snapshot => snapshot && snapshot.lines && snapshot.lines.length && base)
      .map(snapshot => ({ snapshot, ...buildLineupScene(base, snapshot) }));
    if (!teams.length) { if (onEnd) onEnd(); return; }
    run = { teams, teamIndex: 0, presentation: presentation === 'board' ? 'board' : 'sequence', auto: auto !== false, onEnd, ms: 0, segment: null, paused: false, fade: null, benchPage: 0, partIndex: 0 };
    run.partIndex = firstPart(teams[0]);
    playPart();
  }

  // Avançar: próxima parte (ou próxima página de reservas no quadro); no quadro, sai para o próximo time ou o fim.
  function advance() {
    if (!run || run.fade) return;
    const current = part();
    if (current.kind === 'board') {
      const pages = run.teams[run.teamIndex].snapshot.benchLayout.pages.length;
      if (run.benchPage < pages - 1 && currentMs() >= current.hold - 1) { run.benchPage += 1; draw(); return; }
      return boardExit();
    }
    run.partIndex += 1;
    playPart(run.auto ? part().from : Math.max(currentMs(), part().from));
  }

  // Ocultar: no quadro toca a saída do pacote; nas outras partes some em 300 ms. immediate = sem animação.
  function stop(immediate = false) {
    if (!run) return;
    if (immediate) return finish();
    if (part().kind === 'board') {
      run.teamIndex = run.teams.length - 1;
      return boardExit();
    }
    run.segment = null;
    run.fade = { startedAt: performance.now() };
    schedule(FADE_MS * scale + 20);
  }

  window.PlacarModel3Lineup = {
    start, advance, stop,
    setAuto(auto) { if (run) run.auto = auto !== false; },
    active: () => Boolean(run),
    imageFor,
    // Depuração/comparação com o pacote: desenha a cena de um time num instante fixo (não altera o estado).
    drawAt(snapshot, ms, benchPage = 0) {
      const element = canvas();
      if (!element || !timelines.escalacao) return false;
      const team = { snapshot, ...buildLineupScene(timelines.escalacao, snapshot) };
      const saved = run;
      run = { teams: [team], teamIndex: 0, partIndex: team.parts.findIndex(item => ms < item.to) < 0 ? team.parts.length - 1 : team.parts.findIndex(item => ms < item.to), ms, segment: null, fade: null, benchPage };
      draw();
      run = saved;
      return team.parts;
    },
    setTimeScale(value) { scale = Number(value) > 0 ? Number(value) : 1; },
    debug: () => run ? {
      active: true, team: run.teamIndex, part: run.partIndex, kind: part().kind, paused: run.paused,
      auto: run.auto, benchPage: run.benchPage, fading: Boolean(run.fade)
    } : { active: false }
  };
})();
