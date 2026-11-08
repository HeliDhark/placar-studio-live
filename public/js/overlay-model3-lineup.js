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
  // Folga entre nomes vizinhos no campo (px de tela).
  const NAME_GAP_PITCH = 8;
  // Sozinho na linha (goleiro, centroavante único): mais espaço, dentro da largura da área.
  const NAME_WIDTH_PITCH_ALONE = 180;
  const TEAM_NAME_WIDTH = 420;
  const BENCH_ROW = 44;
  const BENCH_TOP = 90;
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
    element.width = 480;
    element.height = 760;
    const g = element.getContext('2d');
    g.scale(2, 2);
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
    element.width = 3840;
    element.height = 2160;
    const g = element.getContext('2d');
    g.scale(2, 2);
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
    element.width = 480;
    element.height = 480;
    const g = element.getContext('2d');
    g.scale(2, 2);
    g.fillStyle = '#ffffff';
    g.font = 'bold 96px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(abbr, 120, 124);
    crests.set(abbr, element);
    return element;
  }

  // Desenha a luva de goleiro (traçado geométrico idêntico ao GC da transmissão).
  const PANEL_OPACITY = 0.7;
  function drawGoalkeeperGlove(ctx, x, y, w, h, strokeColor = '#ffffff', lineWidth = 1.5) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 0.15 * w, y + h);
    ctx.lineTo(x + 0.85 * w, y + h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + 0.20 * w, y + 0.85 * h);
    ctx.lineTo(x + 0.02 * w, y + 0.65 * h);
    ctx.lineTo(x + 0.05 * w, y + 0.48 * h);
    ctx.lineTo(x + 0.25 * w, y + 0.50 * h);
    ctx.lineTo(x + 0.25 * w, y + 0.05 * h);
    ctx.lineTo(x + 0.38 * w, y + 0.05 * h);
    ctx.lineTo(x + 0.38 * w, y + 0.32 * h);
    ctx.lineTo(x + 0.44 * w, y + 0.32 * h);
    ctx.lineTo(x + 0.44 * w, y);
    ctx.lineTo(x + 0.58 * w, y);
    ctx.lineTo(x + 0.58 * w, y + 0.32 * h);
    ctx.lineTo(x + 0.64 * w, y + 0.32 * h);
    ctx.lineTo(x + 0.64 * w, y + 0.06 * h);
    ctx.lineTo(x + 0.77 * w, y + 0.06 * h);
    ctx.lineTo(x + 0.77 * w, y + 0.35 * h);
    ctx.lineTo(x + 0.82 * w, y + 0.35 * h);
    ctx.lineTo(x + 0.82 * w, y + 0.16 * h);
    ctx.lineTo(x + 0.95 * w, y + 0.16 * h);
    ctx.lineTo(x + 0.95 * w, y + 0.85 * h);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Desenha os mini-cartões amarelos verticais acumulados (pendurados).
  function drawYellowCards(ctx, x, y, count, cardWidth, cardHeight, gap = 2.5) {
    if (!count || count <= 0) return;
    ctx.save();
    ctx.fillStyle = '#ffe600';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 1;
    for (let i = 0; i < count; i++) {
      const cx = x + i * (cardWidth + gap);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx, y, cardWidth, cardHeight, 1);
      else ctx.rect(cx, y, cardWidth, cardHeight);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Desenha a insígnia de capitão [C].
  function drawCaptainBadge(ctx, x, y, width, height, fontSize = 8) {
    ctx.save();
    ctx.fillStyle = '#161616';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, 2);
    else ctx.rect(x, y, width, height);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${fontSize}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('c', x + width / 2, y + height / 2 + 0.5);
    ctx.restore();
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
      // Foto quadrada com fundo (SofaScore, JPG/WEBP do Banco) no lugar do recorte sem fundo do pacote: o jogador fica a
      // 62% da caixa, apoiado na faixa do nome (não encosta no vizinho nem passa da borda); PNG (recorte) fica inteiro.
      // A do técnico fica recortada na própria caixa (não escapa do painel na entrada).
      imageFit(layer) {
        if (layer.lineupRole === 'photo') {
          const src = String((layer.player && layer.player.photo) || '');
          return /^data:image\/png/i.test(src) ? { clip: true } : { scale: 0.62, anchor: 'bottom', clip: true };
        }
        if (layer.lineupRole === 'coachPhoto') return { clip: true };
        return null;
      },
      hidden(layer) {
        if (['photo', 'number', 'name'].includes(layer.lineupRole)) return !layer.player;
        if (layer.lineupRole === 'coachPhoto' || layer.lineupRole === 'coachName') return !data.coach;
        return false;
      },
      fill(layer, original, context) {
        if (layer.lineupRole === 'pitchSquare') {
          const m = context.getTransform();
          const radX = Math.abs(m.a) * (layer.size ? layer.size[0] : 100);
          const radY = Math.abs(m.d) * (layer.size ? layer.size[1] : 100);
          if (!state.pitchSquares) state.pitchSquares = {};
          state.pitchSquares[layer.playerIndex] = {
            centerX: m.e,
            centerY: m.f,
            left: m.e - radX,
            right: m.e + radX,
            top: m.f - radY,
            bottom: m.f + radY,
            width: 2 * radX,
            height: 2 * radY,
            player: layer.player
          };
        }
        if (layer.lineupRole === 'benchPanel') {
          const m = context.getTransform();
          const [w, h] = layer.size || [100, 100];
          state.benchRect = { left: m.e - Math.abs(m.a) * w, top: m.f - Math.abs(m.d) * h, width: 2 * Math.abs(m.a) * w, height: 2 * Math.abs(m.d) * h };
        }
        // Barras azul-escuras do pacote ficam na cor do time (vermelho no vídeo do Flamengo).
        if (String(original || '').toLowerCase() === '#ff11113b') return hex(data.colors.light);
        // Barras de transição/entrada da escalação (no pacote são amareladas #fff4fed2): na cor do time (vinho no Fluminense, cinza escuro no Santos).
        if (String(original || '').toLowerCase() === '#fff4fed2') return hex(data.colors.dark);
        return original;
      },
      // O esquema vem logo depois do nome do time (no vídeo: "FLAMENGO 4-2-3-1"), não na posição fixa do pacote.
      drawn(layer, content, context, x, width) {
        if (layer.lineupRole === 'teamName') {
          const m = context.getTransform();
          const right = layer.text.align === 'left' ? x + width : layer.text.align === 'right' ? x : x + width / 2;
          state.nameRight = m.e + m.a * right;
          return;
        }
        const player = layer.player;
        if (!player) return;

        // 1. Apresentação por linhas (fora do campinho):
        // A luva do goleiro, o capitão e os cartões acompanham a altura das letras do nome (≈24px em coordenadas locais)
        if (layer.lineupRole === 'name' && !layer.pitchSlotName) {
          const right = layer.text.align === 'left' ? x + width : layer.text.align === 'right' ? x : x + width / 2;
          let badgeX = right + 10;
          const badgeH = 24;
          const badgeY = -badgeH / 2;
          if (player.position === 'GK') {
            const gloveW = 18;
            drawGoalkeeperGlove(context, badgeX, badgeY, gloveW, badgeH, '#ffffff', 1.5);
            badgeX += gloveW + 8;
          }
          if (player.captain) {
            drawCaptainBadge(context, badgeX, badgeY, 26, badgeH, 15);
            badgeX += 26 + 6;
          }
          const cards = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
          if (cards > 0) {
            drawYellowCards(context, badgeX, badgeY, cards, 13, badgeH, 4);
          }
          return;
        }

        // 2. Marcador dos 11 titulares no Campinho Tático:
        // Executa apenas nos marcadores do campo (que possuem squareDx definido)
        if (layer.lineupRole === 'number' && layer.squareDx != null) {
          const sq = state.pitchSquares && Object.values(state.pitchSquares).find(s => s.player === player);
          const m = context.getTransform();
          context.save();
          context.setTransform(1, 0, 0, 1, 0, 0);
          const sqCenterX = sq ? sq.centerX : (m.e + layer.squareDx);
          const sqCenterY = sq ? sq.centerY : m.f;
          const sqRight = sq ? sq.right : (sqCenterX + 21);
          const sqTop = sq ? sq.top : (sqCenterY - 21);
          const sqHeight = sq ? sq.height : 42;

          if (player.position === 'GK') {
            // Goleiro (medido na Globo): luva com ~84% da altura visível do quadrado e ~63% da largura, toda dentro da altura
            // do quadrado (a base não passa da borda de baixo), 4 px à direita.
            const gloveH = Math.round(sqHeight * 0.68);
            const gloveW = Math.round(sqHeight * 0.52);
            const gloveY = sqTop + (sqHeight - gloveH) / 2 + 1;
            drawGoalkeeperGlove(context, sqRight + 4, gloveY, gloveW, gloveH, '#ffffff', 1.5);
          } else {
            const cards = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
            const hasCap = Boolean(player.captain);
            // Medido na Globo (Neymar, Santos): cartões no topo do quadrado e o [c] embaixo, com a base na base do
            // quadrado; 7 px de folga do quadrado. Tamanhos proporcionais ao quadrado.
            const gap = Math.round(sqHeight * 0.14);
            const cardW = Math.round(sqHeight * 0.17);
            const cardH = Math.round(sqHeight * 0.33);
            const cardGap = 2.5;
            const capW = Math.round(sqHeight * 0.46);
            const capH = Math.round(sqHeight * 0.36);
            if (cards > 0) drawYellowCards(context, sqRight + gap, sqTop + 1, cards, cardW, cardH, cardGap);
            if (hasCap) drawCaptainBadge(context, sqRight + gap, sqTop + sqHeight - capH - 1, capW, capH, Math.round(capH * 0.75));
          }
          context.restore();
        }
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
      opacity(layer, at) {
        // Painéis escuros translúcidos (vidro fumê) como na Globo: o das fotos, o do técnico, o do campo e o dos reservas.
        if (layer.kind === 'shape' && String(layer.fill && layer.fill.color).toLowerCase() === '#ff161616') return PANEL_OPACITY;
        return null;
      },
      // Barras em degradê (#11113B → #1D2964 no pacote): na cor do time, do escuro para o claro.
      gradient(layer, from, to) {
        if (String(from).toLowerCase() === '#ff11113b') return [hex(data.colors.dark), hex(data.colors.light)];
        return [from, to];
      },
      offset: layer => (layer.liftKeys ? [0, liftAt(layer.liftKeys, state.ms)] : layer.liftY ? [0, layer.liftY] : null),
      fitWidth(layer, content, context) {
        const scaleX = Math.abs(context.getTransform().a) || 1;
        if (layer.lineupRole === 'name') {
          // Na apresentação do goleiro (tela individual), há espaço amplo (500 px), ao contrário de 4 jogadores dividindo 150 px cada
          const isGk = !layer.pitchSlotName && layer.player && layer.player.position === 'GK';
          let maxWidth = layer.pitchSlotName
            ? (layer.slotSpan ? Math.min(NAME_WIDTH_PITCH, layer.slotSpan - NAME_GAP_PITCH) : NAME_WIDTH_PITCH_ALONE)
            : (isGk ? 500 : NAME_WIDTH_LINE);
          if (!layer.pitchSlotName && layer.player) {
            const cards = Math.max(0, Math.min(3, parseInt(layer.player.yellowCards, 10) || 0));
            const hasCap = Boolean(layer.player.captain);
            const extra = (isGk ? 26 : 0) + (hasCap ? 34 : 0) + (cards > 0 ? cards * 17 + 8 : 0);
            maxWidth = Math.max(80, maxWidth - extra);
          }
          return maxWidth / scaleX;
        }
        if (layer.lineupRole === 'teamName' || layer.lineupRole === 'coachName') return TEAM_NAME_WIDTH / scaleX;
        return 0;
      },
      // Nome que não cabe sem encolher demais: só o sobrenome (como nos gráficos da TV).
      shortText: (layer, content) => (layer.lineupRole === 'name' && window.Placar && window.Placar.shortPlayerName ? window.Placar.shortPlayerName(content) : ''),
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

      const cards = Math.max(0, Math.min(3, parseInt(player.yellowCards, 10) || 0));
      const isGk = player.position === 'GK';
      const cardWidth = 12.5;
      const cardHeight = 22;
      const cardGap = 3;
      const totalCardsWidth = cards > 0 ? cards * cardWidth + (cards - 1) * cardGap : 0;
      const gloveWidth = 16;
      const gloveHeight = 22;
      const badgeSpace = (cards > 0 ? totalCardsWidth + 8 : 0) + (isGk ? gloveWidth + 8 : 0);

      const rightEdge = x + columnWidth - 10;
      if (cards > 0) {
        const cardsX = rightEdge - totalCardsWidth;
        drawYellowCards(ctx, cardsX, y - cardHeight / 2, cards, cardWidth, cardHeight, cardGap);
      }
      if (isGk) {
        const gloveX = cards > 0 ? rightEdge - totalCardsWidth - 8 - gloveWidth : rightEdge - gloveWidth;
        drawGoalkeeperGlove(ctx, gloveX, y - gloveHeight / 2, gloveWidth, gloveHeight, '#ffffff', 1.5);
      }

      const room = columnWidth - 52 - badgeSpace;
      const measure = (text, size) => { ctx.font = `${size}px "Segoe UI", Arial, sans-serif`; return ctx.measureText(text).width; };
      const { text, size } = window.Placar.fitBenchName(player.name, room, measure);
      ctx.font = `${size}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(text, x + 46, y);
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
    redraw() { if (run) draw(); },
    setAuto(auto) { if (run) run.auto = auto !== false; },
    active: () => Boolean(run),
    imageFor,
    // Pré-carrega as fotos dos dois times e dos técnicos: a animação já começa com elas (sem a silhueta antes).
    preload(game) {
      const lineups = (game && game.lineups) || {};
      ['home', 'away'].forEach(side => {
        const lineup = lineups[side] || {};
        [...(lineup.starters || []), ...(lineup.bench || [])].forEach(player => { if (player && player.photo) imageFor(player.photo); });
        if (lineup.coachPhoto) imageFor(lineup.coachPhoto);
      });
    },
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
