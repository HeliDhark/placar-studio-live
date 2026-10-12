(function () {
  'use strict';

  // Cenas do OBS: lista em cartões com a cena principal; o editor detalhado continua no núcleo.
  const control = window.PlacarControl;
  const rules = window.PlacarRules;
  const { visualItems, gameItems } = window.Placar;
  const { $, $$ } = control;
  const MAX_LIVE_THUMBNAILS = 4;
  const moduleLabels = { scoreboard: 'Placar', lineup: 'Escalação', background: 'Background' };
  const thumbnailsOn = new Set();
  let lastListToken = '';

  const state = () => control.getState();

  function overlayUrl(visualId) {
    return `${location.origin}/overlay.html?visual=${encodeURIComponent(visualId)}`;
  }

  function sceneCard(visual, index, main, active, onPage) {
    const card = document.createElement('article');
    card.className = `scene-card${visual.id === main.id ? ' is-main' : ''}${visual.id === active.id ? ' is-editing' : ''}`;
    card.dataset.sceneId = visual.id;
    const thumb = document.createElement('div');
    thumb.className = 'overlay-preview scene-thumb';
    if (onPage && thumbnailsOn.has(visual.id)) {
      const frame = document.createElement('iframe');
      frame.title = `Prévia de ${visual.name}`;
      frame.loading = 'lazy';
      frame.src = `overlay.html?preview=1&visual=${encodeURIComponent(visual.id)}`;
      thumb.appendChild(frame);
    } else {
      const show = document.createElement('button');
      show.className = 'button small';
      show.dataset.showThumb = visual.id;
      show.textContent = 'Ver prévia';
      thumb.appendChild(show);
    }
    const title = document.createElement('div');
    title.className = 'scene-card-title';
    const name = document.createElement('strong');
    name.textContent = visual.name || `Cena ${index + 1}`;
    title.appendChild(name);
    if (visual.id === main.id) {
      const badge = document.createElement('span');
      badge.className = 'main-badge';
      badge.textContent = 'PRINCIPAL';
      title.appendChild(badge);
    }
    const modules = visual.modules || {};
    const on = Object.keys(moduleLabels).filter(key => modules[key] && modules[key].enabled !== false && (key === 'scoreboard' || modules[key].enabled === true));
    const game = gameItems(state()).find(item => item.id === (modules.scoreboard || {}).gameId);
    const meta = document.createElement('small');
    meta.textContent = `${on.map(key => moduleLabels[key]).join(' · ') || 'Nenhum módulo'}${game ? ` — ${game.name}` : ''}`;
    const copy = document.createElement('button');
    copy.className = 'button small ghost';
    copy.dataset.copyScene = visual.id;
    copy.textContent = 'Copiar link do OBS';
    card.append(thumb, title, meta, copy);
    return card;
  }

  function render() {
    if (!state()) return;
    const visuals = visualItems(state());
    const main = rules.mainVisual(state());
    const active = control.activeVisual();
    if (!thumbnailsOn.size) visuals.slice(0, MAX_LIVE_THUMBNAILS).forEach(visual => thumbnailsOn.add(visual.id));
    [...thumbnailsOn].forEach(id => { if (!visuals.some(visual => visual.id === id)) thumbnailsOn.delete(id); });
    const games = gameItems(state()).map(game => [game.id, game.name]);
    const onPage = document.body.dataset.activePage === 'scenes';
    const summary = visual => Object.entries(visual.modules || {}).map(([key, module]) => [key, module && module.enabled, module && module.gameId]);
    const token = JSON.stringify([visuals.map(visual => [visual.id, visual.name, summary(visual)]), main.id, active.id, [...thumbnailsOn], games, onPage]);
    if (token !== lastListToken) {
      lastListToken = token;
      const list = $('#sceneList');
      list.textContent = '';
      visuals.forEach((visual, index) => list.appendChild(sceneCard(visual, index, main, active, onPage)));
      requestAnimationFrame(control.resizePreview);
    }
    const isMain = active.id === main.id;
    $('#makeMainScene').disabled = isMain;
    $('#makeMainScene').textContent = isMain ? 'Esta é a cena principal' : 'Tornar principal';
    const sceneGame = gameItems(state()).find(item => item.id === ((active.modules || {}).scoreboard || {}).gameId);
    $('#scenePenaltyGame').textContent = sceneGame ? `As cores pertencem ao jogo exibido nesta cena: ${sceneGame.name}.` : '';
  }

  // As cores dos pênaltis ficam no jogo; ao editá-las, o jogo em edição passa a ser o da cena.
  function focusSceneGame() {
    const gameId = ((control.activeVisual().modules || {}).scoreboard || {}).gameId;
    if (gameId) control.selectGame(gameId);
  }

  async function copyLink(visualId) {
    const url = overlayUrl(visualId);
    try {
      await navigator.clipboard.writeText(url);
      control.toast('Link da cena copiado. Cole numa fonte Navegador do OBS (1920 × 1080).');
    } catch {
      control.toast(`Use ${url}`, true);
    }
  }

  function bind() {
    $('#sceneList').addEventListener('click', event => {
      const copy = event.target.closest('[data-copy-scene]');
      if (copy) return copyLink(copy.dataset.copyScene);
      const show = event.target.closest('[data-show-thumb]');
      if (show) {
        if (thumbnailsOn.size >= MAX_LIVE_THUMBNAILS) thumbnailsOn.delete([...thumbnailsOn][0]);
        thumbnailsOn.add(show.dataset.showThumb);
        return render();
      }
      const card = event.target.closest('[data-scene-id]');
      if (card && card.dataset.sceneId !== control.activeVisual().id) control.queuePatch({ visuals: { activeId: card.dataset.sceneId } });
    });
    $('#makeMainScene').addEventListener('click', () => {
      control.queuePatch({ visuals: { mainId: control.activeVisual().id } });
      control.toast(`${control.activeVisual().name} agora é a cena principal do Ao vivo.`);
    });
    $('[data-scene-panel="penalties"]').addEventListener('click', focusSceneGame);
    $$('[data-scene-panel-content="penalties"] input').forEach(input => input.addEventListener('focus', focusSceneGame));
  }

  control.registerArea('scenes', { render, bind, onOpen: render });
})();
