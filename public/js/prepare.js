(function () {
  'use strict';

  // Preparar jogo: passos que não travam e escolha de fonte (Flashscore, Banco ou Manual) por lado.
  const control = window.PlacarControl;
  const rules = window.PlacarRules;
  const apply = window.PlacarCatalogApply;
  const { gameItems } = window.Placar;
  const { $, $$ } = control;
  const defaultNames = { home: 'TIME DA CASA', away: 'TIME VISITANTE' };
  const steps = ['game', 'teams', 'competition', 'lineup'];
  const uiSource = { home: '', away: '', competition: '' };
  let activeStep = 'game';
  let lastGameId = '';
  let lastResultsToken = '';

  const state = () => control.getState();
  const game = () => control.activeGame();
  const catalog = () => (window.PlacarCatalog && window.PlacarCatalog.catalogData()) || {};
  const capital = side => (side === 'home' ? 'Home' : 'Away');

  function teamSource(side) {
    return uiSource[side] || game().teams[side].source || 'flashscore';
  }

  function competitionSource() {
    return uiSource.competition || game().match.competitionSource || 'manual';
  }

  function withActiveGame(update) {
    const items = control.clone(gameItems(state()));
    const target = items.find(item => item.id === game().id);
    update(target);
    control.queuePatch({ games: { items } });
  }

  function chooseTeam(side, teamId) {
    const team = (catalog().teams || []).find(item => item.id === teamId);
    if (!team) return;
    withActiveGame(target => apply.applyTeamToGame(catalog(), team, side, target));
    uiSource[side] = '';
    $(`#teamSearch${capital(side)}`).value = '';
    control.toast(`${team.name} carregado no ${side === 'home' ? 'time da casa' : 'visitante'}.`);
  }

  function chooseCompetition(id) {
    const competition = (catalog().competitions || []).find(item => item.id === id);
    if (!competition) return;
    withActiveGame(target => apply.applyCompetitionToGame(competition, target));
    uiSource.competition = '';
    $('#competitionSearch').value = '';
    control.toast(`${competition.name} carregada neste jogo.`);
  }

  function setTeamSource(side, source) {
    uiSource[side] = source;
    if (source === 'flashscore') {
      control.queuePatch(control.deepMerge(rules.restoreAuto(`${side}Team`), { teams: { [side]: { catalogTeamId: '' } } }));
      uiSource[side] = '';
    } else if (source === 'manual') {
      control.queuePatch(rules.manualOverride(`${side}Team`));
      uiSource[side] = '';
    }
    render(true);
    if (source === 'catalog') $(`#teamSearch${capital(side)}`).focus();
  }

  function setCompetitionSource(source) {
    uiSource.competition = source;
    if (source === 'flashscore') {
      control.queuePatch(control.deepMerge(rules.restoreAuto('competition'), { match: { catalogCompetitionId: '' } }));
      uiSource.competition = '';
    } else if (source === 'manual') {
      control.queuePatch(rules.manualOverride('competition'));
      uiSource.competition = '';
    }
    render(true);
    if (source === 'catalog') $('#competitionSearch').focus();
  }

  function resultButton({ id, image, name, meta, attribute }) {
    const button = document.createElement('button');
    button.className = 'source-result';
    button.dataset[attribute] = id;
    const img = document.createElement('img');
    img.alt = '';
    if (image) img.src = image;
    const text = document.createElement('span');
    const strong = document.createElement('b');
    strong.textContent = name;
    const small = document.createElement('small');
    small.textContent = meta;
    text.append(strong, small);
    button.append(img, text);
    return button;
  }

  function renderTeamResults(side) {
    const root = $(`#teamResults${capital(side)}`);
    const data = catalog();
    const query = $(`#teamSearch${capital(side)}`).value;
    const countries = new Map((data.countries || []).map(country => [country.id, country.name]));
    const teams = apply.searchTeams(data, query, 8);
    root.textContent = '';
    if (!(data.teams || []).length) {
      root.textContent = 'O Banco ainda não tem times cadastrados.';
      return;
    }
    if (!teams.length) {
      root.textContent = 'Nenhum time encontrado.';
      return;
    }
    teams.forEach(team => root.appendChild(resultButton({
      id: team.id,
      image: team.crest,
      name: team.name,
      meta: [team.abbr, countries.get(team.countryId), `${apply.rosterForTeam(data, team).length} jogadores`].filter(Boolean).join(' · '),
      attribute: `teamPick${capital(side)}`
    })));
  }

  function renderCompetitionResults() {
    const root = $('#competitionResults');
    const data = catalog();
    const term = rules.normalizeName($('#competitionSearch').value);
    const found = (data.competitions || []).filter(item => !term || rules.normalizeName(item.name).includes(term)).slice(0, 8);
    root.textContent = '';
    if (!found.length) {
      root.textContent = (data.competitions || []).length ? 'Nenhuma competição encontrada.' : 'O Banco ainda não tem competições cadastradas.';
      return;
    }
    found.forEach(item => root.appendChild(resultButton({ id: item.id, image: item.logo, name: item.name, meta: '', attribute: 'competitionPick' })));
  }

  function renderSourceSwitch(root, source) {
    root.querySelectorAll('[data-source]').forEach(button => button.classList.toggle('active', button.dataset.source === source));
    const card = root.closest('.source-card');
    card.dataset.source = source;
  }

  function renderSuggestion(side) {
    const team = game().teams[side];
    const box = $(`#teamSuggest${capital(side)}`);
    const match = teamSource(side) === 'flashscore' ? apply.findUniqueTeamByName(catalog(), team.name) : null;
    box.hidden = !match || match.id === team.catalogTeamId;
    if (!box.hidden) {
      box.dataset.teamId = match.id;
      box.querySelector('span').textContent = `"${match.name}" existe no Banco.`;
    }
  }

  function stepDone(step) {
    const current = game();
    if (step === 'game') return Boolean(String(current.name || '').trim());
    if (step === 'teams') return current.teams.home.name !== defaultNames.home && current.teams.away.name !== defaultNames.away;
    if (step === 'competition') {
      const name = String(current.match.competition || '').trim().toUpperCase();
      return Boolean(name) && name !== 'CAMPEONATO';
    }
    const named = side => (current.lineups[side].starters || []).filter(player => String(player.name || '').trim()).length >= 7;
    return named('home') && named('away');
  }

  function showStep(step) {
    activeStep = steps.includes(step) ? step : 'game';
    $$('[data-prepare-step]').forEach(button => button.classList.toggle('active', button.dataset.prepareStep === activeStep));
    $$('[data-prepare-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.preparePanel === activeStep));
  }

  function render(force = false) {
    if (!state()) return;
    const current = game();
    if (current.id !== lastGameId) {
      lastGameId = current.id;
      Object.keys(uiSource).forEach(key => { uiSource[key] = ''; });
      force = true;
    }
    $$('[data-prepare-step]').forEach(button => button.classList.toggle('is-done', stepDone(button.dataset.prepareStep)));
    ['home', 'away'].forEach(side => {
      renderSourceSwitch($(`[data-source-side="${side}"]`), teamSource(side));
      control.displayImage($(`#prepare${capital(side)}Crest`), current.teams[side].crest);
      $(`#prepare${capital(side)}Title`).textContent = current.teams[side].name || (side === 'home' ? 'Casa' : 'Visitante');
      renderSuggestion(side);
    });
    renderSourceSwitch($('[data-source-competition]'), competitionSource());
    control.displayImage($('#prepareCompetitionLogo'), current.match.competitionLogo);
    const token = JSON.stringify([teamSource('home'), teamSource('away'), competitionSource(), (catalog().teams || []).length, (catalog().competitions || []).length]);
    if (force || token !== lastResultsToken) {
      lastResultsToken = token;
      if (teamSource('home') === 'catalog') renderTeamResults('home');
      if (teamSource('away') === 'catalog') renderTeamResults('away');
      if (competitionSource() === 'catalog') renderCompetitionResults();
    }
  }

  // Editar à mão nome ou escudo de um lado que vem do Flashscore passa aquele lado para Manual (Banco continua Banco).
  function onManualEdit(group) {
    const current = game();
    const source = group === 'competition' ? current.match.competitionSource : current.teams[group.replace('Team', '')].source;
    if (source === 'flashscore') control.queuePatch(rules.manualOverride(group));
  }

  function onSyncCheckbox(group, checked) {
    control.queuePatch(checked ? rules.restoreAuto(group) : rules.manualOverride(group));
  }

  function bind() {
    $$('[data-prepare-step]').forEach(button => button.addEventListener('click', () => showStep(button.dataset.prepareStep)));
    ['home', 'away'].forEach(side => {
      $(`[data-source-side="${side}"]`).addEventListener('click', event => {
        const button = event.target.closest('[data-source]');
        if (button) setTeamSource(side, button.dataset.source);
      });
      $(`#teamSearch${capital(side)}`).addEventListener('input', () => renderTeamResults(side));
      $(`#teamResults${capital(side)}`).addEventListener('click', event => {
        const button = event.target.closest('.source-result');
        if (button) chooseTeam(side, button.dataset[`teamPick${capital(side)}`]);
      });
    });
    $('[data-source-competition]').addEventListener('click', event => {
      const button = event.target.closest('[data-source]');
      if (button) setCompetitionSource(button.dataset.source);
    });
    $('#competitionSearch').addEventListener('input', renderCompetitionResults);
    $('#competitionResults').addEventListener('click', event => {
      const button = event.target.closest('.source-result');
      if (button) chooseCompetition(button.dataset.competitionPick);
    });
    $$('[data-suggest-apply]').forEach(button => button.addEventListener('click', () => {
      const side = button.dataset.suggestApply;
      chooseTeam(side, $(`#teamSuggest${capital(side)}`).dataset.teamId);
    }));
    [['flashscore.sync.homeTeam', 'homeTeam'], ['flashscore.sync.awayTeam', 'awayTeam'], ['flashscore.sync.competition', 'competition']].forEach(([path, group]) => {
      const box = $(`[data-bind="${path}"]`);
      if (box) box.addEventListener('change', () => onSyncCheckbox(group, box.checked));
    });
    $$('[data-manual-group]').forEach(input => {
      const event = input.type === 'file' ? 'change' : input.tagName === 'BUTTON' ? 'click' : 'input';
      input.addEventListener(event, () => onManualEdit(input.dataset.manualGroup));
    });
  }

  control.registerArea('prepare', { render: () => render(false), bind, onOpen: () => render(true) });
})();
