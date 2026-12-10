(function () {
  'use strict';

  // Temas do painel: a escolha fica neste computador (quem entra pelo link escolhe a sua). Nada do que vai ao ar muda.
  // Este arquivo carrega no <head>: o tema já vale antes de a página aparecer.

  // ---- Regras puras (testadas) ----
  const THEMES = [
    { id: 'padrao', label: 'Padrão', colors: ['#171a20', '#4c8dff'] },
    { id: 'sportv', label: 'SporTV', colors: ['#4fe3ec', '#5a10be', '#0a0430'], intro: true },
    { id: 'globo', label: 'TV Globo', colors: ['#08174d', '#304adf', '#40eaf0'], intro: 'globo' }
  ];
  const cleanTheme = id => (THEMES.some(theme => theme.id === id) ? id : 'padrao');
  // Mini placar da guia em pé.
  function gameCard(game, clock, scenes) {
    const teams = (game && game.teams) || {};
    const match = (game && game.match) || {};
    const abbr = (side, other) => String((teams[side] || {}).abbr || other).slice(0, 4).toUpperCase();
    const names = scenes || [];
    return { name: (game && game.name) || 'Jogo', home: abbr('home', 'CAS'), away: abbr('away', 'VIS'), scoreHome: Number(match.scoreHome) || 0, scoreAway: Number(match.scoreAway) || 0, clock: clock || '', where: names.length > 1 ? `em ${names.length} cenas` : names.length ? `na ${names[0]}` : 'sem cena' };
  }

  window.PlacarThemes = { THEMES, cleanTheme, gameCard };
  if (typeof document === 'undefined') return;

  // ---- Painel ----
  const STORE = 'placar.theme';
  const read = () => { try { return cleanTheme(localStorage.getItem(STORE)); } catch { return 'padrao'; } };
  let current = read();
  const put = () => { if (current === 'padrao') delete document.documentElement.dataset.panelTheme; else document.documentElement.dataset.panelTheme = current; };
  put();

  document.addEventListener('DOMContentLoaded', () => {
    const $ = selector => document.querySelector(selector);
    const control = window.PlacarControl;
    const list = $('#themeList');
    const button = $('#themeButton');
    if (!list || !button || !control) return;
    function open(on) {
      list.hidden = !on;
      button.setAttribute('aria-expanded', String(on));
    }
    function pick(id) {
      const next = cleanTheme(id);
      const theme = THEMES.find(item => item.id === next);
      // Cada tema com a sua abertura: SporTV (vinheta com som) e TV Globo (o placar chegando e o painel montando).
      const player = theme.intro === 'globo' ? window.PlacarThemeIntroGlobo : window.PlacarThemeIntro;
      const intro = next !== current && theme.intro && player;
      current = next;
      try { localStorage.setItem(STORE, current); } catch {}
      render();
      open(false);
      const apply = () => { put(); card(); control.resizePreview(); };
      if (!intro) { [window.PlacarThemeIntro, window.PlacarThemeIntroGlobo].forEach(item => { if (item) item.stop(); }); apply(); return; }
      // Tema com abertura: troca por baixo, com a tela coberta. O som segue o volume e o mudo das trilhas no painel.
      const sound = window.PlacarTrackPanel;
      intro.play({ covered: apply, volume: !sound || sound.isMuted() ? 0 : sound.getVolume() / 100, card: cardData() });
    }
    // O bloco PLACAR da barra lateral troca o tema junto com o modelo (board-picker.js).
    window.PlacarThemes.pick = pick;
    window.PlacarThemes.current = () => current;
    function render() {
      $('#themeName').textContent = `${THEMES.find(theme => theme.id === current).label} ▴`;
      list.replaceChildren(...THEMES.map(theme => {
        const node = document.createElement('button');
        node.type = 'button';
        node.setAttribute('role', 'option');
        node.setAttribute('aria-selected', String(theme.id === current));
        node.classList.toggle('on', theme.id === current);
        node.dataset.theme = theme.id;
        const chip = document.createElement('span');
        theme.colors.forEach(color => { const bar = document.createElement('i'); bar.style.background = color; chip.append(bar); });
        node.append(chip, theme.label);
        node.addEventListener('click', () => pick(theme.id));
        return node;
      }));
    }
    // Retrato do jogo aberto (mini placar e abertura do TV Globo).
    function cardData() {
      const state = control.getState();
      if (!state) return null;
      const P = window.Placar;
      const game = control.activeGame();
      if (!game) return null;
      const scenes = window.PlacarRules.onAirScenes(state, game.id).map(visual => visual.name);
      const added = Math.max(0, Math.floor(Number(game.match.additionalTime) || 0));
      return { ...gameCard(game, P.formatClock(P.displayClockSeconds(game.match.period, game.match.clock, Date.now(), P.matchDurations(game.match)), game.match.clock), scenes), added: added ? `+${added}` : '' };
    }
    // O mini placar só trabalha no tema que o mostra.
    let token = '';
    function card() {
      const state = control.getState();
      if (current === 'padrao' || !state) return;
      const P = window.Placar;
      const game = control.activeGame();
      const scenes = window.PlacarRules.onAirScenes(state, game.id).map(visual => visual.name);
      const data = gameCard(game, P.formatClock(P.displayClockSeconds(game.match.period, game.match.clock, Date.now(), P.matchDurations(game.match)), game.match.clock), scenes);
      const next = JSON.stringify(data);
      if (next === token) return;
      token = next;
      const root = $('#themeGame');
      root.querySelector('u').textContent = data.name;
      const [home, away] = root.querySelectorAll('div');
      home.querySelector('b').textContent = data.home;
      home.querySelector('i').textContent = data.scoreHome;
      away.querySelector('b').textContent = data.away;
      away.querySelector('i').textContent = data.scoreAway;
      root.querySelector('em').textContent = data.clock;
      root.querySelector('small').textContent = `${data.where} ▾`;
    }
    button.addEventListener('click', () => open(list.hidden));
    document.addEventListener('click', event => { if (!list.hidden && !event.target.closest('.theme-box')) open(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') open(false); });
    render();
    control.registerArea('theme', { render: card, tick: card });
  });
})();
