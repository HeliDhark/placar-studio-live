(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const collections = ['continents', 'organizations', 'countries', 'federations', 'competitions', 'teams', 'players', 'coaches'];
  const selected = Object.fromEntries(collections.map(name => [name, '']));
  const images = {};
  let control = null;
  let initialized = false;
  let catalogToken = '';
  let gameToken = '';
  let teamImportPreview = null;
  let teamImportBusy = false;

  function state() { return control && control.getState(); }
  function catalog() {
    const source = state() && state().catalog || {};
    collections.forEach(name => { if (!Array.isArray(source[name])) source[name] = []; });
    return source;
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function entity(name, id = selected[name]) { return catalog()[name].find(item => item.id === id) || null; }
  function byId(name, id) { return catalog()[name].find(item => item.id === id) || null; }
  function clean(value) { return String(value || '').replace(/\s+/g, ' ').trim(); }
  function normalized(value) { return clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function makeId(prefix) { return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`; }
  function checkedValues(selector) { return $$(selector).filter(input => input.checked).map(input => input.value); }
  function optionLabel(item) { return item ? item.name || item.abbr || item.id : ''; }
  function esc(value) { return String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }
  function color(value, fallback) { return /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback; }

  function setOptions(select, items, placeholder, value = undefined, label = optionLabel) {
    if (!select) return;
    const current = value === undefined ? select.value : value;
    select.textContent = '';
    const first = document.createElement('option');
    first.value = '';
    first.textContent = placeholder;
    select.appendChild(first);
    [...items].sort((a, b) => label(a).localeCompare(label(b), 'pt-BR')).forEach(item => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = label(item);
      select.appendChild(option);
    });
    select.value = items.some(item => item.id === current) ? current : '';
  }

  function setPreview(selector, source) {
    const image = $(selector);
    if (!image) return;
    if (source) image.src = source;
    else image.removeAttribute('src');
  }

  async function optimizedImage(file) {
    const original = await window.Placar.fileToDataUrl(file);
    if (!file || file.type === 'image/gif') {
      if (original.length > 3 * 1024 * 1024) throw new Error('Para GIF, use um arquivo de até 2 MB.');
      return original;
    }
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Não foi possível processar esta imagem.'));
      image.src = original;
    });
    const maximum = 1400;
    const scale = Math.min(1, maximum / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const optimized = canvas.toDataURL('image/webp', .88);
    const result = optimized.length < original.length ? optimized : original;
    if (result.length > 4 * 1024 * 1024) throw new Error('A imagem ainda ficou muito grande. Reduza-a para menos de 3 MB.');
    return result;
  }

  function persist(next, message) {
    next.version = 1;
    catalogToken = '';
    control.queuePatch({ catalog: next });
    if (message) control.toast(message);
    setTimeout(() => render(true), 40);
  }

  function replaceEntity(name, value, message) {
    const next = clone(catalog());
    const index = next[name].findIndex(item => item.id === value.id);
    if (index >= 0) next[name][index] = value;
    else next[name].push(value);
    selected[name] = value.id;
    persist(next, message);
  }

  function requireValue(value, label) {
    if (!clean(value)) throw new Error(`Preencha ${label}.`);
    return clean(value);
  }

  function bindImage(inputSelector, previewSelector, key, clearSelector) {
    $(inputSelector).addEventListener('change', async event => {
      try {
        images[key] = await optimizedImage(event.target.files[0]);
        setPreview(previewSelector, images[key]);
      } catch (error) { control.toast(error.message, true); }
      event.target.value = '';
    });
    $(clearSelector).addEventListener('click', () => {
      images[key] = '';
      setPreview(previewSelector, '');
    });
  }

  function currentFormId(name) { return selected[name] || makeId(name.slice(0, -1)); }

  function automaticAbbreviation(name) {
    const ignored = /^(?:de|da|do|dos|das|e)$/i;
    const words = clean(name).split(/\s+/).filter(word => word && !ignored.test(word));
    return (words.length > 1 ? words.slice(0, 4).map(word => word[0]).join('') : (words[0] || '').slice(0, 3)).toUpperCase();
  }

  function setTeamImportStatus(message = '', type = '') {
    const root = $('#catalogTeamImportStatus');
    root.textContent = message;
    root.className = `catalog-team-import-status${message ? ' active' : ''}${type ? ` ${type}` : ''}`;
  }

  function renderTeamImportPreview() {
    const root = $('#catalogTeamImportPreview');
    if (!teamImportPreview) {
      root.hidden = true;
      root.textContent = '';
      return;
    }
    root.hidden = false;
    const players = teamImportPreview.players || [];
    root.innerHTML = `<div class="catalog-team-import-summary"><div><strong>${esc(teamImportPreview.name)}</strong><br><span>${players.length} jogador(es) encontrado(s)${teamImportPreview.coach ? ' e 1 técnico' : ''}</span></div><button type="button" class="button ghost" id="catalogTeamImportToggle">Desmarcar todos</button></div><div class="catalog-team-import-list">${players.map(player => `<label class="catalog-team-import-player"><input class="team-import-player" type="checkbox" value="${esc(player.externalId)}" checked><b>${esc(player.number || '—')}</b><span>${esc(player.name)}</span><small>${esc(player.position)}</small></label>`).join('')}</div>${teamImportPreview.coach ? `<div class="catalog-team-import-coach"><label><input id="catalogTeamImportCoach" type="checkbox" checked><span><b>Técnico:</b> ${esc(teamImportPreview.coach.name)}</span></label></div>` : ''}`;
    $('#catalogTeamImportToggle').addEventListener('click', event => {
      const inputs = $$('.team-import-player', root);
      const select = inputs.some(input => !input.checked);
      inputs.forEach(input => { input.checked = select; });
      event.currentTarget.textContent = select ? 'Desmarcar todos' : 'Marcar todos';
    });
  }

  function resetTeamImport(options = {}) {
    teamImportPreview = null;
    teamImportBusy = false;
    renderTeamImportPreview();
    setTeamImportStatus();
    const button = $('#catalogTeamImportPull');
    if (button) {
      button.disabled = false;
      button.textContent = 'Puxar informações';
    }
    if (!options.keepUrl && $('#catalogTeamImportUrl')) $('#catalogTeamImportUrl').value = '';
  }

  async function pullTeamImport() {
    if (teamImportBusy) return;
    const url = clean($('#catalogTeamImportUrl').value);
    if (!url) return control.toast('Cole o link da página do time no Flashscore.', true);
    teamImportBusy = true;
    const button = $('#catalogTeamImportPull');
    button.disabled = true;
    button.textContent = 'Lendo o elenco…';
    setTeamImportStatus('Abrindo o Flashscore, selecionando Total e aguardando o elenco completo…');
    try {
      const response = await window.Placar.api.request('/api/catalog/flashscore-team-preview', { method: 'POST', body: { url } });
      const imported = response && response.team;
      if (!imported || !Array.isArray(imported.players) || !imported.players.length) throw new Error('Nenhum jogador foi encontrado.');
      const duplicate = catalog().teams.find(team => team.sourceProvider === 'flashscore' && normalized(team.externalId) === normalized(imported.externalId));
      if (duplicate && selected.teams !== duplicate.id) {
        selected.teams = duplicate.id;
        fillTeam();
      }
      teamImportPreview = imported;
      $('#catalogTeamImportUrl').value = imported.sourceUrl || url;
      $('#catalogTeamName').value = imported.name || '';
      $('#catalogTeamAbbr').value = automaticAbbreviation(imported.name);
      if (imported.crest) {
        images.teamCrest = imported.crest;
        setPreview('#catalogTeamCrestPreview', images.teamCrest);
      }
      const matchingCountry = catalog().countries.find(country => normalized(country.name) === normalized(imported.country));
      if (matchingCountry) {
        $('#catalogTeamCountry').value = matchingCountry.id;
        setOptions($('#catalogTeamFederation'), catalog().federations.filter(item => item.countryId === matchingCountry.id), 'Federação opcional');
      }
      renderTeamImportPreview();
      setTeamImportStatus(`${imported.players.length} jogador(es) carregado(s) para revisão. Revise as marcações e clique em Salvar time.`, 'success');
      control.toast(duplicate ? 'Time localizado no banco. A importação atualizará esse cadastro.' : 'Prévia carregada. Nada foi salvo ainda.');
    } catch (error) {
      teamImportPreview = null;
      renderTeamImportPreview();
      setTeamImportStatus(error.message, 'error');
      control.toast(error.message, true);
    } finally {
      teamImportBusy = false;
      button.disabled = false;
      button.textContent = 'Puxar informações';
    }
  }

  function fillStructure() {
    const c = catalog();
    setOptions($('[data-catalog-select="continents"]'), c.continents, 'Novo continente', selected.continents);
    setOptions($('[data-catalog-select="organizations"]'), c.organizations, 'Nova organização', selected.organizations);
    setOptions($('[data-catalog-select="countries"]'), c.countries, 'Novo país', selected.countries);
    setOptions($('[data-catalog-select="federations"]'), c.federations, 'Nova federação', selected.federations);
    const continent = entity('continents') || {};
    $('#catalogContinentName').value = continent.name || '';
    const organization = entity('organizations') || {};
    $('#catalogOrganizationName').value = organization.name || '';
    $('#catalogOrganizationKind').value = organization.kind === 'confederation' ? 'confederation' : 'global';
    setOptions($('#catalogOrganizationContinent'), c.continents, 'Sem continente (global)', organization.continentId || '');
    images.organizationLogo = organization.logo || '';
    setPreview('#catalogOrganizationLogoPreview', images.organizationLogo);
    const country = entity('countries') || {};
    $('#catalogCountryName').value = country.name || '';
    setOptions($('#catalogCountryContinent'), c.continents, 'Selecione o continente', country.continentId || '');
    renderChecks('#catalogCountryConfederations', c.organizations.filter(item => item.kind === 'confederation'), country.confederationIds || []);
    const federation = entity('federations') || {};
    $('#catalogFederationName').value = federation.name || '';
    setOptions($('#catalogFederationCountry'), c.countries, 'Selecione o país', federation.countryId || '');
    images.federationLogo = federation.logo || '';
    setPreview('#catalogFederationLogoPreview', images.federationLogo);
  }

  function renderChecks(selector, items, values, detail = null) {
    const root = $(selector);
    root.textContent = '';
    if (!items.length) {
      root.innerHTML = '<div class="catalog-empty">Nenhum cadastro disponível.</div>';
      return;
    }
    const selectedValues = new Set(values || []);
    [...items].sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'pt-BR')).forEach(item => {
      const label = document.createElement('label');
      label.className = 'catalog-check-row';
      label.innerHTML = `<input type="checkbox" value="${esc(item.id)}"${selectedValues.has(item.id) ? ' checked' : ''}><span>${esc(optionLabel(item))}${detail ? `<br><small>${esc(detail(item))}</small>` : ''}</span>`;
      root.appendChild(label);
    });
  }

  function organizerItems(type) { return type === 'federation' ? catalog().federations : catalog().organizations; }

  function eligibleTeams(organizerType, organizerId, participantType) {
    const c = catalog();
    let teams = c.teams.filter(team => participantType === 'both' || team.type === participantType);
    if (organizerType === 'federation') {
      const federation = byId('federations', organizerId);
      if (federation) teams = teams.filter(team => team.countryId === federation.countryId);
    } else {
      const organization = byId('organizations', organizerId);
      if (organization && organization.kind === 'confederation') {
        const countryIds = new Set(c.countries.filter(country => (country.confederationIds || []).includes(organization.id)).map(country => country.id));
        teams = teams.filter(team => countryIds.has(team.countryId));
      }
    }
    return teams;
  }

  function renderCompetitionCandidates(participantIds, guestIds) {
    const type = $('#catalogCompetitionOrganizerType').value;
    const organizerId = $('#catalogCompetitionOrganizer').value;
    const participantType = $('#catalogCompetitionParticipantType').value;
    const eligible = eligibleTeams(type, organizerId, participantType);
    const eligibleIds = new Set(eligible.map(team => team.id));
    const allMatching = catalog().teams.filter(team => participantType === 'both' || team.type === participantType);
    const guests = allMatching.filter(team => !eligibleIds.has(team.id));
    renderChecks('#catalogCompetitionParticipants', eligible, participantIds, team => byId('countries', team.countryId)?.name || 'País não informado');
    renderChecks('#catalogCompetitionGuests', guests, guestIds, team => byId('countries', team.countryId)?.name || 'País não informado');
  }

  function fillCompetition() {
    const c = catalog();
    setOptions($('[data-catalog-select="competitions"]'), c.competitions, 'Nova competição', selected.competitions);
    const competition = entity('competitions') || {};
    $('#catalogCompetitionName').value = competition.name || '';
    $('#catalogCompetitionParticipantType').value = competition.participantType || 'club';
    $('#catalogCompetitionOrganizerType').value = competition.organizerType || 'organization';
    setOptions($('#catalogCompetitionOrganizer'), organizerItems($('#catalogCompetitionOrganizerType').value), 'Selecione a entidade', competition.organizerId || '');
    images.competitionLogo = competition.logo || '';
    setPreview('#catalogCompetitionLogoPreview', images.competitionLogo);
    renderCompetitionCandidates(competition.participantIds || [], competition.guestIds || []);
  }

  function rosterForTeam(team) {
    if (!team) return [];
    const explicit = new Set(team.playerIds || []);
    return catalog().players.filter(player => explicit.has(player.id) || (player.memberships || []).some(item => item.teamId === team.id));
  }

  function coachesForTeam(team) {
    if (!team) return [];
    const explicit = new Set(team.coachIds || []);
    return catalog().coaches.filter(coach => explicit.has(coach.id) || (coach.teamIds || []).includes(team.id));
  }

  function renderTeamRoster(team) {
    const root = $('#catalogTeamRoster');
    root.textContent = '';
    if (!catalog().players.length) {
      root.innerHTML = '<div class="catalog-empty">Cadastre jogadores primeiro. Depois, vincule-os aqui ou na ficha do atleta.</div>';
      return;
    }
    const rosterIds = new Set(team.playerIds || []);
    const starterIds = new Set(team.defaultStarterIds || []);
    catalog().players.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(player => {
      const linkedByPlayer = (player.memberships || []).some(item => item.teamId === team.id);
      const row = document.createElement('div');
      row.className = 'catalog-roster-row';
      row.innerHTML = `<input class="roster-member" type="checkbox" value="${esc(player.id)}"${rosterIds.has(player.id) || linkedByPlayer ? ' checked' : ''}><span>${esc(player.name)} <small>${esc(player.position || '')}</small></span><label class="starter-check"><input class="roster-starter" type="checkbox" value="${esc(player.id)}"${starterIds.has(player.id) ? ' checked' : ''}> titular</label>`;
      root.appendChild(row);
    });
  }

  function fillTeam() {
    const c = catalog();
    setOptions($('[data-catalog-select="teams"]'), c.teams, 'Novo clube ou seleção', selected.teams, item => `${item.name} · ${item.type === 'national' ? 'seleção' : 'clube'}`);
    const team = entity('teams') || {};
    $('#catalogTeamName').value = team.name || '';
    $('#catalogTeamAbbr').value = team.abbr || '';
    $('#catalogTeamType').value = team.type === 'national' ? 'national' : 'club';
    setOptions($('#catalogTeamCountry'), c.countries, 'Selecione o país', team.countryId || '');
    const countryFederations = c.federations.filter(item => !team.countryId || item.countryId === team.countryId);
    setOptions($('#catalogTeamFederation'), countryFederations, 'Federação opcional', team.federationId || '');
    $('#catalogTeamCategory').value = team.category || 'principal';
    $('#catalogTeamFormation').value = team.formation || '4-3-3';
    $('#catalogTeamPrimary').value = color(team.primary, '#e33b2f');
    $('#catalogTeamSecondary').value = color(team.secondary, '#111111');
    $('#catalogTeamTextColor').value = color(team.textColor, '#ffffff');
    images.teamCrest = team.crest || '';
    setPreview('#catalogTeamCrestPreview', images.teamCrest);
    if (!teamImportPreview) {
      $('#catalogTeamImportUrl').value = team.sourceUrl || '';
      if (team.sourceProvider === 'flashscore' && team.importedAt) {
        setTeamImportStatus(`Cadastro ligado ao Flashscore. Última importação: ${new Date(team.importedAt).toLocaleString('pt-BR')}.`);
      } else setTeamImportStatus();
      renderTeamImportPreview();
    }
    renderTeamRoster(team);
    renderChecks('#catalogTeamCoaches', c.coaches, team.coachIds || [], coach => byId('countries', coach.nationalityCountryId)?.name || 'Nacionalidade não informada');
  }

  function renderMemberships(player) {
    const root = $('#catalogPlayerMemberships');
    root.textContent = '';
    if (!catalog().teams.length) {
      root.innerHTML = '<div class="catalog-empty">Cadastre um clube ou seleção primeiro.</div>';
      return;
    }
    const memberships = new Map((player.memberships || []).map(item => [item.teamId, item]));
    catalog().teams.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(team => {
      const membership = memberships.get(team.id) || {};
      const row = document.createElement('div');
      row.className = 'catalog-membership-row';
      row.dataset.teamId = team.id;
      row.dataset.photo = membership.photo || '';
      row.innerHTML = `<input class="membership-enabled" type="checkbox"${membership.teamId ? ' checked' : ''}><span>${esc(team.name)}</span><input class="membership-number" maxlength="4" value="${esc(membership.number || player.number || '')}" placeholder="Nº"><select class="membership-position"><option value="GK">Goleiro</option><option value="DF">Defesa</option><option value="MF">Meio</option><option value="FW">Ataque</option></select><label class="catalog-membership-photo${membership.photo ? ' has-image' : ''}" title="Foto específica neste time">▣<input type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>`;
      $('.membership-position', row).value = membership.position || player.position || 'MF';
      root.appendChild(row);
    });
  }

  function fillPeople() {
    const c = catalog();
    setOptions($('[data-catalog-select="players"]'), c.players, 'Novo jogador', selected.players);
    const player = entity('players') || {};
    $('#catalogPlayerName').value = player.name || '';
    setOptions($('#catalogPlayerNationality'), c.countries, 'Selecione a nacionalidade', player.nationalityCountryId || '');
    $('#catalogPlayerNumber').value = player.number || '';
    $('#catalogPlayerPosition').value = player.position || 'MF';
    images.playerPhoto = player.photo || '';
    setPreview('#catalogPlayerPhotoPreview', images.playerPhoto);
    renderMemberships(player);
    setOptions($('[data-catalog-select="coaches"]'), c.coaches, 'Novo técnico', selected.coaches);
    const coach = entity('coaches') || {};
    $('#catalogCoachName').value = coach.name || '';
    setOptions($('#catalogCoachNationality'), c.countries, 'Selecione a nacionalidade', coach.nationalityCountryId || '');
    images.coachPhoto = coach.photo || '';
    setPreview('#catalogCoachPhotoPreview', images.coachPhoto);
    renderChecks('#catalogCoachTeams', c.teams, coach.teamIds || [], team => byId('countries', team.countryId)?.name || 'País não informado');
  }

  function renderSummary() {
    const c = catalog();
    $('#catalogSummary').innerHTML = [
      ['Competições', c.competitions.length], ['Times/seleções', c.teams.length],
      ['Jogadores', c.players.length], ['Técnicos', c.coaches.length]
    ].map(([label, total]) => `<div><b>${total}</b><span>${label}</span></div>`).join('');
  }

  function renderGameLoaders() {
    const s = state();
    if (!s) return;
    const c = catalog();
    const game = control.activeGame();
    const teamLabel = team => `${team.name} · ${team.type === 'national' ? 'seleção' : 'clube'}`;
    setOptions($('#catalogHomeTeam'), c.teams, 'Escolha o time da casa', game.teams.home.catalogTeamId || '', teamLabel);
    setOptions($('#catalogAwayTeam'), c.teams, 'Escolha o visitante', game.teams.away.catalogTeamId || '', teamLabel);
    setOptions($('#catalogGameCompetition'), c.competitions, 'Escolha a competição', game.match.catalogCompetitionId || '');
    setOptions($('#lineupCatalogTeam'), c.teams, 'Escolha a equipe', game.lineups[lineupSide()].catalogTeamId || game.teams[lineupSide()].catalogTeamId || '', teamLabel);
    $('#catalogGameName').textContent = game.name || 'Jogo';
  }

  function lineupSide() { return $('#lineupTeamSelect') && $('#lineupTeamSelect').value === 'away' ? 'away' : 'home'; }

  function playerSnapshot(player, team) {
    const membership = (player.memberships || []).find(item => item.teamId === team.id) || {};
    return {
      catalogPlayerId: player.id,
      number: membership.number || player.number || '',
      name: player.name,
      position: membership.position || player.position || 'MF',
      photo: membership.photo || player.photo || ''
    };
  }

  function applyTeamToGame(team, side, game) {
    const roster = rosterForTeam(team);
    const defaultIds = (team.defaultStarterIds || []).filter(id => roster.some(player => player.id === id));
    const orderedIds = [...defaultIds, ...roster.map(player => player.id).filter(id => !defaultIds.includes(id))];
    const chosen = orderedIds.slice(0, 11).map(id => roster.find(player => player.id === id)).filter(Boolean);
    const positionOrder = { GK: 0, DF: 1, MF: 2, FW: 3 };
    chosen.sort((a, b) => (positionOrder[playerSnapshot(a, team).position] ?? 9) - (positionOrder[playerSnapshot(b, team).position] ?? 9));
    const fallbackPositions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
    const starters = fallbackPositions.map((position, index) => chosen[index] ? playerSnapshot(chosen[index], team) : { catalogPlayerId: '', number: '', name: '', position, photo: '' });
    const chosenIds = new Set(chosen.map(player => player.id));
    const bench = roster.filter(player => !chosenIds.has(player.id)).map(player => playerSnapshot(player, team));
    const coach = coachesForTeam(team)[0] || null;
    game.teams[side] = {
      ...game.teams[side], name: team.name, abbr: team.abbr, primary: team.primary, secondary: team.secondary,
      textColor: team.textColor, crest: team.crest, catalogTeamId: team.id
    };
    game.lineups.sourceMode = 'catalog';
    game.lineups.sync = false;
    game.lineups.lastUpdate = Date.now();
    game.lineups.lastStatus = `Elenco carregado do banco esportivo · ${team.name}`;
    game.lineups[side] = {
      formation: team.formation || '4-3-3', coach: coach ? coach.name : '', coachId: coach ? coach.id : '', coachPhoto: coach ? coach.photo || '' : '',
      catalogTeamId: team.id, starters, bench
    };
    game.flashscore.sync.teams = false;
    game.flashscore.sync.abbreviations = false;
    game.flashscore.sync.crests = false;
  }

  function applyTeam(teamId, side) {
    const team = byId('teams', teamId);
    if (!team) throw new Error('Selecione um time ou seleção do banco.');
    const items = clone(window.Placar.gameItems(state()));
    const game = items.find(item => item.id === control.activeGame().id);
    applyTeamToGame(team, side, game);
    gameToken = '';
    control.queuePatch({ games: { items } });
    control.toast(`${team.name} carregado no ${side === 'home' ? 'time da casa' : 'visitante'}.`);
  }

  function applyCompetitionToGame(competition, game) {
    Object.assign(game.match, { competition: competition.name, competitionLogo: competition.logo, catalogCompetitionId: competition.id });
    game.flashscore.sync.competition = false;
  }

  function applyCompetition(id) {
    const competition = byId('competitions', id);
    if (!competition) throw new Error('Selecione uma competição do banco.');
    const items = clone(window.Placar.gameItems(state()));
    const game = items.find(item => item.id === control.activeGame().id);
    applyCompetitionToGame(competition, game);
    gameToken = '';
    control.queuePatch({ games: { items } });
    control.toast(`${competition.name} carregada neste jogo.`);
  }

  function applyGameSelections() {
    const selected = {
      home: byId('teams', $('#catalogHomeTeam').value),
      away: byId('teams', $('#catalogAwayTeam').value),
      competition: byId('competitions', $('#catalogGameCompetition').value)
    };
    if (!selected.home && !selected.away && !selected.competition) throw new Error('Escolha pelo menos um time ou competição.');
    const items = clone(window.Placar.gameItems(state()));
    const game = items.find(item => item.id === control.activeGame().id);
    if (selected.home) applyTeamToGame(selected.home, 'home', game);
    if (selected.away) applyTeamToGame(selected.away, 'away', game);
    if (selected.competition) applyCompetitionToGame(selected.competition, game);
    gameToken = '';
    control.queuePatch({ games: { items } });
    control.toast('Seleções aplicadas à partida.');
  }

  function dependencyMessage(name, id) {
    const c = catalog();
    const checks = {
      continents: () => c.organizations.some(item => item.continentId === id) || c.countries.some(item => item.continentId === id) ? 'Esse continente ainda está ligado a organizações ou países.' : '',
      organizations: () => c.countries.some(item => (item.confederationIds || []).includes(id)) || c.competitions.some(item => item.organizerType === 'organization' && item.organizerId === id) ? 'Essa organização ainda está ligada a países ou competições.' : '',
      countries: () => c.federations.some(item => item.countryId === id) || c.teams.some(item => item.countryId === id) || c.players.some(item => item.nationalityCountryId === id) || c.coaches.some(item => item.nationalityCountryId === id) ? 'Esse país ainda está ligado a federações, equipes ou pessoas.' : '',
      federations: () => c.teams.some(item => item.federationId === id) || c.competitions.some(item => item.organizerType === 'federation' && item.organizerId === id) ? 'Essa federação ainda está ligada a equipes ou competições.' : '',
      teams: () => c.competitions.some(item => [...(item.participantIds || []), ...(item.guestIds || [])].includes(id)) || c.players.some(item => (item.memberships || []).some(link => link.teamId === id)) || c.coaches.some(item => (item.teamIds || []).includes(id)) ? 'Essa equipe ainda está ligada a competição, jogador ou técnico.' : '',
      players: () => c.teams.some(item => (item.playerIds || []).includes(id)) ? 'Esse jogador ainda está no elenco de uma equipe.' : '',
      coaches: () => c.teams.some(item => (item.coachIds || []).includes(id)) ? 'Esse técnico ainda está ligado a uma equipe.' : '',
      competitions: () => ''
    };
    return checks[name] ? checks[name]() : '';
  }

  function removeEntity(name) {
    const id = selected[name];
    if (!id) return control.toast('Selecione um cadastro para excluir.', true);
    const blocked = dependencyMessage(name, id);
    if (blocked) return control.toast(`${blocked} Remova os vínculos primeiro.`, true);
    const item = entity(name);
    if (!confirm(`Excluir “${optionLabel(item)}” do banco esportivo?`)) return;
    const next = clone(catalog());
    next[name] = next[name].filter(value => value.id !== id);
    selected[name] = '';
    persist(next, 'Cadastro excluído. Jogos já carregados mantêm sua cópia.');
  }

  function sourceMatch(item, imported) {
    return item && imported && item.sourceProvider === 'flashscore'
      && normalized(item.externalId) && normalized(item.externalId) === normalized(imported.externalId);
  }

  function uniqueNameMatch(items, imported) {
    const matches = items.filter(item => normalized(item.name) === normalized(imported.name));
    return matches.length === 1 ? matches[0] : null;
  }

  function saveTeam() {
    const countryId = $('#catalogTeamCountry').value;
    if (!countryId) throw new Error('Selecione o país do time ou seleção.');
    if (!images.teamCrest) throw new Error('Carregue o escudo obrigatório do time ou seleção.');
    const id = currentFormId('teams');
    const previous = entity('teams') || {};
    const selectedRosterIds = checkedValues('#catalogTeamRoster .roster-member');
    const defaultStarterIds = checkedValues('#catalogTeamRoster .roster-starter').filter(playerId => selectedRosterIds.includes(playerId));
    if (defaultStarterIds.length > 11) throw new Error('Marque no máximo 11 titulares padrão.');
    const next = clone(catalog());
    const team = {
      id, name: requireValue($('#catalogTeamName').value, 'o nome do time'),
      abbr: requireValue($('#catalogTeamAbbr').value, 'a sigla').slice(0, 8).toUpperCase(), type: $('#catalogTeamType').value,
      countryId, federationId: $('#catalogTeamFederation').value, category: clean($('#catalogTeamCategory').value) || 'principal',
      crest: images.teamCrest, primary: $('#catalogTeamPrimary').value, secondary: $('#catalogTeamSecondary').value,
      textColor: $('#catalogTeamTextColor').value, formation: clean($('#catalogTeamFormation').value) || '4-3-3',
      playerIds: [...selectedRosterIds], defaultStarterIds, coachIds: checkedValues('#catalogTeamCoaches input'),
      sourceProvider: previous.sourceProvider || '', sourceUrl: previous.sourceUrl || '', externalId: previous.externalId || '', importedAt: previous.importedAt || 0
    };
    if (teamImportPreview) {
      const importedAt = Number(teamImportPreview.importedAt) || Date.now();
      const chosenIds = new Set(checkedValues('#catalogTeamImportPreview .team-import-player'));
      for (const imported of teamImportPreview.players.filter(player => chosenIds.has(player.externalId))) {
        let player = next.players.find(item => sourceMatch(item, imported)) || uniqueNameMatch(next.players, imported);
        if (!player) {
          player = { id: makeId('player'), name: imported.name, nationalityCountryId: '', number: imported.number || '', position: imported.position || '', photo: imported.photo || '', memberships: [] };
          next.players.push(player);
        }
        const memberships = Array.isArray(player.memberships) ? player.memberships.filter(link => link.teamId !== id) : [];
        memberships.push({ teamId: id, number: imported.number || player.number || '', position: imported.position || player.position || '', photo: imported.photo || player.photo || '' });
        Object.assign(player, {
          name: imported.name || player.name, number: imported.number || player.number || '', position: imported.position || player.position || '',
          photo: imported.photo || player.photo || '', memberships,
          sourceProvider: 'flashscore', sourceUrl: imported.sourceUrl || player.sourceUrl || '', externalId: imported.externalId, importedAt
        });
        if (!team.playerIds.includes(player.id)) team.playerIds.push(player.id);
      }
      if (teamImportPreview.coach && $('#catalogTeamImportCoach')?.checked) {
        const imported = teamImportPreview.coach;
        let coach = next.coaches.find(item => sourceMatch(item, imported)) || uniqueNameMatch(next.coaches, imported);
        if (!coach) {
          coach = { id: makeId('coach'), name: imported.name, nationalityCountryId: '', photo: imported.photo || '', teamIds: [] };
          next.coaches.push(coach);
        }
        Object.assign(coach, {
          name: imported.name || coach.name, photo: imported.photo || coach.photo || '',
          teamIds: [...new Set([...(coach.teamIds || []), id])], sourceProvider: 'flashscore',
          sourceUrl: imported.sourceUrl || coach.sourceUrl || '', externalId: imported.externalId || coach.externalId || '', importedAt
        });
        if (!team.coachIds.includes(coach.id)) team.coachIds.push(coach.id);
      }
      Object.assign(team, {
        sourceProvider: 'flashscore', sourceUrl: teamImportPreview.sourceUrl || $('#catalogTeamImportUrl').value,
        externalId: teamImportPreview.externalId, importedAt
      });
    }
    const index = next.teams.findIndex(item => item.id === id);
    if (index >= 0) next.teams[index] = team; else next.teams.push(team);
    selected.teams = id;
    persist(next, teamImportPreview ? 'Time, elenco e técnico importados com sucesso.' : 'Time salvo.');
    teamImportPreview = null;
  }

  function save(name) {
    try {
      if (name === 'continents') return replaceEntity(name, { id: currentFormId(name), name: requireValue($('#catalogContinentName').value, 'o nome do continente') }, 'Continente salvo.');
      if (name === 'organizations') {
        const kind = $('#catalogOrganizationKind').value;
        const continentId = $('#catalogOrganizationContinent').value;
        if (kind === 'confederation' && !continentId) throw new Error('Selecione o continente da confederação.');
        return replaceEntity(name, { id: currentFormId(name), name: requireValue($('#catalogOrganizationName').value, 'o nome da organização'), kind, continentId: kind === 'confederation' ? continentId : '', logo: images.organizationLogo || '' }, 'Organização salva.');
      }
      if (name === 'countries') {
        const continentId = $('#catalogCountryContinent').value;
        if (!continentId) throw new Error('Selecione o continente do país.');
        return replaceEntity(name, { id: currentFormId(name), name: requireValue($('#catalogCountryName').value, 'o nome do país'), continentId, confederationIds: checkedValues('#catalogCountryConfederations input') }, 'País salvo.');
      }
      if (name === 'federations') {
        const countryId = $('#catalogFederationCountry').value;
        if (!countryId) throw new Error('Selecione o país da federação.');
        return replaceEntity(name, { id: currentFormId(name), name: requireValue($('#catalogFederationName').value, 'o nome da federação'), countryId, logo: images.federationLogo || '' }, 'Federação salva.');
      }
      if (name === 'competitions') {
        const organizerId = $('#catalogCompetitionOrganizer').value;
        if (!organizerId) throw new Error('Selecione a entidade organizadora.');
        if (!images.competitionLogo) throw new Error('Carregue o logo obrigatório da competição.');
        return replaceEntity(name, {
          id: currentFormId(name), name: requireValue($('#catalogCompetitionName').value, 'o nome da competição'), logo: images.competitionLogo,
          organizerType: $('#catalogCompetitionOrganizerType').value, organizerId,
          participantType: $('#catalogCompetitionParticipantType').value,
          participantIds: checkedValues('#catalogCompetitionParticipants input'), guestIds: checkedValues('#catalogCompetitionGuests input')
        }, 'Competição salva.');
      }
      if (name === 'teams') {
        return saveTeam();
      }
      if (name === 'players') {
        const nationalityCountryId = $('#catalogPlayerNationality').value;
        if (!nationalityCountryId) throw new Error('Selecione a nacionalidade do jogador.');
        const memberships = $$('#catalogPlayerMemberships .catalog-membership-row').filter(row => $('.membership-enabled', row).checked).map(row => ({
          teamId: row.dataset.teamId, number: $('.membership-number', row).value,
          position: $('.membership-position', row).value, photo: row.dataset.photo || ''
        }));
        return replaceEntity(name, {
          id: currentFormId(name), name: requireValue($('#catalogPlayerName').value, 'o nome do jogador'), nationalityCountryId,
          number: clean($('#catalogPlayerNumber').value), position: $('#catalogPlayerPosition').value,
          photo: images.playerPhoto || '', memberships,
          sourceProvider: entity('players')?.sourceProvider || '', sourceUrl: entity('players')?.sourceUrl || '',
          externalId: entity('players')?.externalId || '', importedAt: entity('players')?.importedAt || 0
        }, 'Jogador salvo.');
      }
      if (name === 'coaches') {
        const nationalityCountryId = $('#catalogCoachNationality').value;
        if (!nationalityCountryId) throw new Error('Selecione a nacionalidade do técnico.');
        return replaceEntity(name, {
          id: currentFormId(name), name: requireValue($('#catalogCoachName').value, 'o nome do técnico'), nationalityCountryId,
          photo: images.coachPhoto || '', teamIds: checkedValues('#catalogCoachTeams input'),
          sourceProvider: entity('coaches')?.sourceProvider || '', sourceUrl: entity('coaches')?.sourceUrl || '',
          externalId: entity('coaches')?.externalId || '', importedAt: entity('coaches')?.importedAt || 0
        }, 'Técnico salvo.');
      }
    } catch (error) { control.toast(error.message, true); }
  }

  function newEntity(name) {
    selected[name] = '';
    if (name === 'continents' || name === 'organizations' || name === 'countries' || name === 'federations') fillStructure();
    if (name === 'competitions') fillCompetition();
    if (name === 'teams') { resetTeamImport(); fillTeam(); }
    if (name === 'players' || name === 'coaches') fillPeople();
  }

  function bind() {
    $$('[data-catalog-tab]').forEach(button => button.addEventListener('click', () => {
      $$('[data-catalog-tab]').forEach(item => item.classList.toggle('active', item === button));
      $$('[data-catalog-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.catalogPanel === button.dataset.catalogTab));
    }));
    $$('[data-catalog-select]').forEach(select => select.addEventListener('change', () => {
      const name = select.dataset.catalogSelect;
      selected[name] = select.value;
      if (['continents', 'organizations', 'countries', 'federations'].includes(name)) fillStructure();
      if (name === 'competitions') fillCompetition();
      if (name === 'teams') { resetTeamImport({ keepUrl: true }); fillTeam(); }
      if (['players', 'coaches'].includes(name)) fillPeople();
    }));
    $$('[data-catalog-new]').forEach(button => button.addEventListener('click', () => newEntity(button.dataset.catalogNew)));
    $$('[data-catalog-save]').forEach(button => button.addEventListener('click', () => save(button.dataset.catalogSave)));
    $$('[data-catalog-delete]').forEach(button => button.addEventListener('click', () => removeEntity(button.dataset.catalogDelete)));
    bindImage('#catalogOrganizationLogo', '#catalogOrganizationLogoPreview', 'organizationLogo', '#catalogOrganizationLogoClear');
    bindImage('#catalogFederationLogo', '#catalogFederationLogoPreview', 'federationLogo', '#catalogFederationLogoClear');
    bindImage('#catalogCompetitionLogo', '#catalogCompetitionLogoPreview', 'competitionLogo', '#catalogCompetitionLogoClear');
    bindImage('#catalogTeamCrest', '#catalogTeamCrestPreview', 'teamCrest', '#catalogTeamCrestClear');
    bindImage('#catalogPlayerPhoto', '#catalogPlayerPhotoPreview', 'playerPhoto', '#catalogPlayerPhotoClear');
    bindImage('#catalogCoachPhoto', '#catalogCoachPhotoPreview', 'coachPhoto', '#catalogCoachPhotoClear');
    $('#catalogTeamImportPull').addEventListener('click', pullTeamImport);
    $('#catalogTeamImportUrl').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      pullTeamImport();
    });
    $('#catalogCompetitionOrganizerType').addEventListener('change', () => {
      const participants = checkedValues('#catalogCompetitionParticipants input');
      const guests = checkedValues('#catalogCompetitionGuests input');
      setOptions($('#catalogCompetitionOrganizer'), organizerItems($('#catalogCompetitionOrganizerType').value), 'Selecione a entidade');
      renderCompetitionCandidates(participants, guests);
    });
    ['#catalogCompetitionOrganizer', '#catalogCompetitionParticipantType'].forEach(selector => $(selector).addEventListener('change', () => {
      const selectedIds = checkedValues('#catalogCompetitionParticipants input');
      const guests = checkedValues('#catalogCompetitionGuests input');
      renderCompetitionCandidates(selectedIds, guests);
    }));
    $('#catalogTeamCountry').addEventListener('change', () => setOptions($('#catalogTeamFederation'), catalog().federations.filter(item => item.countryId === $('#catalogTeamCountry').value), 'Federação opcional'));
    $('#catalogPlayerMemberships').addEventListener('change', async event => {
      if (event.target.type !== 'file') return;
      const row = event.target.closest('.catalog-membership-row');
      try {
        row.dataset.photo = await optimizedImage(event.target.files[0]);
        event.target.closest('.catalog-membership-photo').classList.add('has-image');
        $('.membership-enabled', row).checked = true;
      } catch (error) { control.toast(error.message, true); }
      event.target.value = '';
    });
    $('#catalogTeamRoster').addEventListener('change', event => {
      if (!event.target.classList.contains('roster-starter') || !event.target.checked) return;
      const selectedStarters = $$('#catalogTeamRoster .roster-starter:checked');
      if (selectedStarters.length > 11) {
        event.target.checked = false;
        control.toast('É possível marcar no máximo 11 titulares padrão.', true);
        return;
      }
      $('.roster-member', event.target.closest('.catalog-roster-row')).checked = true;
    });
    $('#applyCatalogHome').addEventListener('click', () => { try { applyTeam($('#catalogHomeTeam').value, 'home'); } catch (error) { control.toast(error.message, true); } });
    $('#applyCatalogAway').addEventListener('click', () => { try { applyTeam($('#catalogAwayTeam').value, 'away'); } catch (error) { control.toast(error.message, true); } });
    $('#applyCatalogCompetition').addEventListener('click', () => { try { applyCompetition($('#catalogGameCompetition').value); } catch (error) { control.toast(error.message, true); } });
    $('#applyCatalogGame').addEventListener('click', () => { try { applyGameSelections(); } catch (error) { control.toast(error.message, true); } });
    $('#loadCatalogLineup').addEventListener('click', () => { try { applyTeam($('#lineupCatalogTeam').value, lineupSide()); } catch (error) { control.toast(error.message, true); } });
  }

  function render(force = false) {
    if (!initialized || !state()) return;
    const nextCatalogToken = JSON.stringify(catalog(), (key, value) => ['photo', 'logo', 'crest'].includes(key) && typeof value === 'string' ? `${value.length}:${value.slice(-18)}` : value);
    const game = control.activeGame();
    const nextGameToken = JSON.stringify([game.id, game.name, game.match.catalogCompetitionId, game.teams.home.catalogTeamId, game.teams.away.catalogTeamId, game.lineups.sourceMode, game.lineups.home.catalogTeamId, game.lineups.away.catalogTeamId, lineupSide()]);
    const editingCatalog = $('.page[data-page="library"]') && $('.page[data-page="library"]').classList.contains('active') && $('.page[data-page="library"]').contains(document.activeElement);
    const catalogChanged = nextCatalogToken !== catalogToken;
    if (force || (catalogChanged && !editingCatalog)) {
      catalogToken = nextCatalogToken;
      collections.forEach(name => { if (selected[name] && !entity(name)) selected[name] = ''; });
      renderSummary();
      fillStructure();
      fillCompetition();
      fillTeam();
      fillPeople();
    }
    if (force || nextGameToken !== gameToken || catalogChanged) {
      gameToken = nextGameToken;
      renderGameLoaders();
    }
  }

  function init(controller) {
    if (initialized) return;
    control = controller;
    initialized = true;
    bind();
    render(true);
  }

  window.PlacarCatalog = { init, render, applyTeam, rosterForTeam };
})();
