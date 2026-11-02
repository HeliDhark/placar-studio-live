(function () {
  'use strict';

  // Escudo de seleção: a bandeira (o escudo do time) desenhada dentro de um escudo padrão — topo reto, laterais
  // retas e ponta embaixo, contorno branco, brilho no alto e sombra na base —, igual para todas as seleções.
  // Vale para os times do Banco com a chave ligada (padrão nas seleções) e para os times dos jogos ligados a eles.

  // ---- Regras puras (testadas) ----
  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const plain = value => text(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Bandeiras com o desenho no canto esquerdo (o corte pelo meio cortaria as estrelas/o cantão).
  const LEFT_FLAGS = ['china', 'estados unidos', 'eua', 'usa', 'australia', 'nova zelandia', 'chile', 'uruguai', 'grecia', 'malasia', 'liberia', 'taiwan', 'taipe chines', 'togo', 'cuba', 'porto rico', 'fiji', 'samoa', 'tuvalu', 'myanmar', 'birmania'];

  const shieldEnabled = team => Boolean(team) && (team.flagShield === undefined ? team.type === 'national' : team.flagShield === true);

  // Posição horizontal do corte (0 = esquerda, 50 = centro, 100 = direita).
  function flagPositionX(team) {
    const position = (team && team.flagPosition) || 'auto';
    if (position === 'left') return 0;
    if (position === 'right') return 100;
    if (position === 'center') return 50;
    if (position === 'custom') return Math.max(0, Math.min(100, Math.round(Number(team.flagPositionX) || 0)));
    const name = plain(team && team.name);
    return LEFT_FLAGS.some(item => name === item || name.startsWith(`${item} `)) ? 0 : 50;
  }

  window.PlacarFlagShieldRules = { shieldEnabled, flagPositionX };
  if (typeof document === 'undefined') return;

  // ---- Desenho (canvas → imagem PNG guardada; a mesma imagem serve para todos os modelos) ----
  const W = 200;
  const H = 240;
  const cache = new Map();
  const waiting = new Set();
  let onReady = null;

  const shieldPath = (ctx, inset) => {
    const x0 = inset;
    const x1 = W - inset;
    ctx.beginPath();
    ctx.moveTo(x0, inset);
    ctx.lineTo(x1, inset);
    ctx.lineTo(x1, H * 0.74 - inset * 0.3);
    ctx.lineTo(W / 2, H - inset * 1.4);
    ctx.lineTo(x0, H * 0.74 - inset * 0.3);
    ctx.closePath();
  };

  function draw(image, positionX) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    shieldPath(ctx, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.save();
    shieldPath(ctx, 6);
    ctx.clip();
    // Bandeira cobrindo o escudo (como object-fit: cover), cortada na posição escolhida.
    const scale = Math.max(W / image.naturalWidth, H / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.drawImage(image, (W - width) * (positionX / 100), (H - height) / 2, width, height);
    const light = ctx.createLinearGradient(0, 0, 0, H);
    light.addColorStop(0, 'rgba(255,255,255,0.22)');
    light.addColorStop(0.38, 'rgba(255,255,255,0)');
    light.addColorStop(0.62, 'rgba(0,0,0,0)');
    light.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    return canvas.toDataURL('image/png');
  }

  const sourceUrl = crest => (/^https?:\/\//i.test(crest) ? `/api/image-proxy?url=${encodeURIComponent(crest)}` : crest);

  // Imagem do escudo já pronta ('' enquanto carrega ou se falhar: aí fica o escudo original).
  function shieldFor(crest, positionX) {
    const key = `${positionX}|${crest}`;
    if (cache.has(key)) return cache.get(key);
    if (!waiting.has(key)) {
      waiting.add(key);
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        waiting.delete(key);
        try { cache.set(key, draw(image, positionX)); } catch { cache.set(key, ''); }
        if (onReady) onReady();
      };
      image.onerror = () => { waiting.delete(key); cache.set(key, ''); };
      image.src = sourceUrl(crest);
    }
    return '';
  }

  // Troca, no estado lido do servidor, o escudo dos times com a chave ligada pela imagem do escudo de seleção:
  // os times do Banco e os times dos jogos ligados a eles. Devolve o mesmo estado.
  function apply(state) {
    const teams = (state && state.catalog && state.catalog.teams) || [];
    const byId = new Map(teams.map(team => [team.id, team]));
    const swap = (holder, settings) => {
      if (!holder || !holder.crest) return;
      const url = shieldFor(holder.crest, flagPositionX(settings));
      if (url) holder.crest = url;
    };
    teams.filter(shieldEnabled).forEach(team => swap(team, team));
    ((state && state.games && state.games.items) || []).forEach(game => ['home', 'away'].forEach(side => {
      const team = game && game.teams && game.teams[side];
      const bank = team && byId.get(team.catalogTeamId);
      if (bank && shieldEnabled(bank)) swap(team, bank);
    }));
    return state;
  }

  window.PlacarFlagShield = {
    apply,
    shieldFor,
    // Avisa quando uma imagem nova fica pronta (o overlay desenha de novo).
    onReady: callback => { onReady = callback; },
    size: { width: W, height: H }
  };
})();
