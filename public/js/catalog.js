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
  const loaded = {};
  const formImages = {
    organizations: [['organizationLogo', '#catalogOrganizationLogoPreview']],
    federations: [['federationLogo', '#catalogFederationLogoPreview']],
    competitions: [['competitionLogo', '#catalogCompetitionLogoPreview']],
    teams: [['teamCrest', '#catalogTeamCrestPreview']],
    players: [['playerPhoto', '#catalogPlayerPhotoPreview']],
    coaches: [['coachPhoto', '#catalogCoachPhotoPreview']]
  };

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

  function compactJson(value) {
    return JSON.stringify(value, (key, item) => ['photo', 'logo', 'crest'].includes(key) && typeof item === 'string' ? `${item.length}:${item.slice(-18)}` : item);
  }

  // Cada formulário lembra qual versão da ficha carregou. Se a ficha não mudou no banco,
  // o que o usuário digitou e ainda não salvou é guardado e devolvido após atualizar as listas.
  function entityToken(name) { const item = entity(name); return item ? compactJson(item) : `new:${selected[name]}`; }
  function markLoaded(...names) { names.forEach(name => { loaded[name] = entityToken(name); }); }
  function editorRoot(name) { return $(`[data-catalog-editor="${name}"]`); }

  function fieldKey(element) {
    if (element.id) return `#${element.id}`;
    const box = element.closest('[id]');
    const row = element.closest('[data-team-id]');
    return [box ? box.id : '', row ? row.dataset.teamId : '', element.className, element.type === 'checkbox' ? element.value : ''].join('|');
  }

  function formFields(name) {
    const root = editorRoot(name);
    // O editor da tabela da competição guarda o próprio rascunho (os campos dele são redesenhados a partir dele).
    return root ? $$('input, select, textarea', root).filter(element => element.type !== 'file' && !element.hasAttribute('data-catalog-select')
      && !element.closest('#catalogStandings, #catalogCompetitionTiebreakers, #catalogCompetitionZones, #catalogCompetitionGroups, #catalogKnockout')) : [];
  }

  function snapshotForm(name) {
    const root = editorRoot(name);
    return {
      values: new Map(formFields(name).map(element => [fieldKey(element), element.type === 'checkbox' ? element.checked : element.value])),
      photos: new Map(root ? $$('.catalog-membership-row', root).map(row => [row.dataset.teamId, row.dataset.photo || '']) : []),
      images: (formImages[name] || []).map(([key, preview]) => [key, preview, images[key] || '']),
      participants: name === 'competitions' ? checkedValues('#catalogCompetitionParticipants input') : [],
      guests: name === 'competitions' ? checkedValues('#catalogCompetitionGuests input') : [],
      standings: name === 'competitions' && standingsEditor ? standingsEditor.value() : null,
      knockout: name === 'competitions' && knockoutEditor ? knockoutEditor.value() : null
    };
  }

  function restoreForm(name, snapshot) {
    const c = catalog();
    formFields(name).forEach(element => {
      const key = fieldKey(element);
      if (!snapshot.values.has(key)) return;
      const value = snapshot.values.get(key);
      if (element.type === 'checkbox') element.checked = value;
      else if (element.tagName !== 'SELECT' || [...element.options].some(option => option.value === value)) element.value = value;
    });
    if (name === 'teams') {
      setOptions($('#catalogTeamFederation'), c.federations.filter(item => item.countryId === $('#catalogTeamCountry').value), 'Federação opcional', snapshot.values.get('#catalogTeamFederation'));
    }
    if (name === 'competitions') {
      setOptions($('#catalogCompetitionOrganizer'), organizerItems($('#catalogCompetitionOrganizerType').value), 'Selecione a entidade', snapshot.values.get('#catalogCompetitionOrganizer'));
      renderCompetitionCandidates(snapshot.participants, snapshot.guests);
      if (snapshot.standings && standingsEditor) standingsEditor.restore(snapshot.standings);
      if (snapshot.knockout && knockoutEditor) knockoutEditor.restore(snapshot.knockout);
    }
    $$('.catalog-membership-row', editorRoot(name) || document.createElement('div')).forEach(row => {
      if (!snapshot.photos.has(row.dataset.teamId)) return;
      row.dataset.photo = snapshot.photos.get(row.dataset.teamId);
      $('.catalog-membership-photo', row).classList.toggle('has-image', Boolean(row.dataset.photo));
    });
    snapshot.images.forEach(([key, preview, value]) => {
      images[key] = value;
      setPreview(preview, value);
    });
  }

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

  function replaceEntity(name, value, message, adjust) {
    const next = clone(catalog());
    const index = next[name].findIndex(item => item.id === value.id);
    if (index >= 0) next[name][index] = value;
    else next[name].push(value);
    if (adjust) adjust(next, value);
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
    if (!url) return control.toast('Cole o link da página do time ou do jogo no Flashscore ou SofaScore.', true);

    const sofaMatch = url.match(/sofascore\.com\/(?:[a-z]{2}\/)?(?:time|team)\/[^/]+\/([^/]+)\/(\d+)/i)
      || url.match(/sofascore\.com\/.*\/(\d+)$/i);
    if (sofaMatch) {
      const sofaId = sofaMatch[2] || sofaMatch[1];
      const rawSlug = sofaMatch[2] ? sofaMatch[1] : '';
      const sofaName = rawSlug ? rawSlug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';
      const sofaCrest = `https://api.sofascore.app/api/v1/team/${sofaId}/image`;

      const duplicate = window.PlacarCatalogApply ? window.PlacarCatalogApply.findTeamMatch(catalog(), {
        sofascoreId: sofaId,
        name: sofaName
      }) : null;

      if (duplicate && selected.teams !== duplicate.id) {
        selected.teams = duplicate.id;
        fillTeam();
      }
      if ($('#catalogTeamIdSofascore')) $('#catalogTeamIdSofascore').value = sofaId;
      if (sofaName && !$('#catalogTeamName').value) {
        $('#catalogTeamName').value = sofaName;
        $('#catalogTeamAbbr').value = automaticAbbreviation(sofaName);
      }
      if (!images.teamCrest) {
        images.teamCrest = sofaCrest;
        setPreview('#catalogTeamCrestPreview', images.teamCrest);
      }
      const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
      if (duplicate) {
        if (saveBtn) saveBtn.textContent = 'Atualizar time';
        setTeamImportStatus(`Time "${duplicate.name}" localizado no Banco. O ID do SofaScore (${sofaId}) foi preenchido. Clique em Atualizar time para gravar.`, 'success');
        control.toast(`Time "${duplicate.name}" localizado no Banco. Clique em Atualizar time.`);
      } else {
        if (saveBtn) saveBtn.textContent = 'Salvar time';
        setTeamImportStatus(`Dados do SofaScore (ID: ${sofaId}) preenchidos. Revise e clique em Salvar time.`, 'success');
        control.toast('Dados do SofaScore carregados.');
      }
      return;
    }

    teamImportBusy = true;
    const button = $('#catalogTeamImportPull');
    button.disabled = true;
    button.textContent = 'Lendo o elenco…';
    setTeamImportStatus('Abrindo a página, selecionando Total e aguardando o elenco completo…');
    try {
      const response = await window.Placar.api.request('/api/catalog/flashscore-team-preview', { method: 'POST', body: { url } });
      const imported = response && response.team;
      if (!imported || !Array.isArray(imported.players) || !imported.players.length) throw new Error('Nenhum jogador foi encontrado.');
      const duplicate = window.PlacarCatalogApply ? window.PlacarCatalogApply.findTeamMatch(catalog(), {
        flashscoreId: imported.externalId,
        name: imported.name
      }) : null;
      if (duplicate && selected.teams !== duplicate.id) {
        selected.teams = duplicate.id;
        fillTeam();
      }
      teamImportPreview = imported;
      $('#catalogTeamImportUrl').value = imported.sourceUrl || url;
      $('#catalogTeamName').value = imported.name || '';
      $('#catalogTeamAbbr').value = automaticAbbreviation(imported.name);
      if ($('#catalogTeamIdFlashscore')) $('#catalogTeamIdFlashscore').value = imported.externalId || '';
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
      const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
      if (duplicate) {
        if (saveBtn) saveBtn.textContent = 'Atualizar time';
        setTeamImportStatus(`Time "${duplicate.name}" localizado no Banco. ${imported.players.length} jogador(es) prontos para mesclagem. Clique em Atualizar time.`, 'success');
        control.toast('Time localizado no Banco. A importação atualizará esse cadastro.');
      } else {
        if (saveBtn) saveBtn.textContent = 'Salvar time';
        setTeamImportStatus(`${imported.players.length} jogador(es) carregado(s) para revisão. Revise as marcações e clique em Salvar time.`, 'success');
        control.toast('Prévia carregada. Nada foi salvo ainda.');
      }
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

  let competitionImportBusy = false;

  function setCompetitionImportStatus(message = '', type = '') {
    const root = $('#catalogCompetitionFlashscoreStatus');
    if (!root) return;
    if (!message) {
      root.style.display = 'none';
      root.textContent = '';
      return;
    }
    root.style.display = 'block';
    root.textContent = message;
    root.style.color = type === 'error' ? '#ef4444' : type === 'success' ? '#22c55e' : 'rgba(255, 255, 255, 0.7)';
  }

  async function pullCompetitionImport() {
    if (competitionImportBusy) return;
    const input = $('#catalogCompetitionFlashscoreUrl');
    const url = clean(input ? input.value : '');
    if (!url) {
      control.toast('Cole o link da classificação no Flashscore.', true);
      return;
    }

    competitionImportBusy = true;
    const button = $('#catalogCompetitionFlashscoreImport');
    if (button) {
      button.disabled = true;
      button.textContent = 'Importando competição…';
    }
    setCompetitionImportStatus('Conectando ao Flashscore e lendo tabela de classificação…');

    try {
      const response = await window.Placar.api.request('/api/catalog/flashscore-competition-preview', {
        method: 'POST',
        body: { url }
      });
      const imported = response && response.competition;
      if (!imported || !imported.tables || !Object.keys(imported.tables).length) {
        throw new Error('Nenhuma tabela de classificação foi encontrada no link fornecido.');
      }

      const currentCompId = selected.competitions;
      const result = window.PlacarCatalogApply.integrateCompetitionImport(catalog(), imported, {
        targetCompetitionId: currentCompId
      });

      const comp = result.competition;
      selected.competitions = comp.id;

      await window.Placar.api.patch({ catalog: catalog() });

      refreshForms(['competitions']);

      setCompetitionImportStatus(`Competição "${comp.name}" importada com sucesso! ${result.createdTeamsCount} clube(s) cadastrado(s) e tabela preenchida.`, 'success');
      control.toast(`Competição "${comp.name}" importada com sucesso!`);
    } catch (err) {
      setCompetitionImportStatus(err.message || 'Erro ao importar competição do Flashscore.', 'error');
      control.toast(err.message || 'Erro ao importar competição.', true);
    } finally {
      competitionImportBusy = false;
      if (button) {
        button.disabled = false;
        button.textContent = 'Importar Competição';
      }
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
    markLoaded('continents', 'organizations', 'countries', 'federations');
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

  function organizerItems(type) {
    if (type === 'country') return catalog().countries;
    if (type === 'federation') return catalog().federations;
    return catalog().organizations;
  }

  function eligibleTeams(organizerType, organizerId, participantType) {
    if (window.PlacarCatalogApply?.eligibleTeamsForScope) {
      return window.PlacarCatalogApply.eligibleTeamsForScope(catalog(), { organizerType, organizerId, participantType });
    }
    const c = catalog();
    let teams = c.teams.filter(team => participantType === 'both' || team.type === participantType);
    if (organizerType === 'country') {
      teams = teams.filter(team => team.countryId === organizerId);
    } else if (organizerType === 'federation') {
      const federation = byId('federations', organizerId);
      if (federation) teams = teams.filter(team => team.countryId === federation.countryId);
    } else {
      const organization = byId('organizations', organizerId);
      if (organization && organization.kind === 'confederation') {
        const countryIds = new Set(c.countries.filter(country => (country.confederationIds || []).includes(organization.id) || (organization.continentId && country.continentId === organization.continentId)).map(country => country.id));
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
    fillPlatformIds('catalogCompetitionId', competition.externalIds);
    if ($('#catalogCompetitionFlashscoreUrl')) {
      $('#catalogCompetitionFlashscoreUrl').value = competition.sourceUrl || '';
    }
    if (competition.sourceUrl) {
      setCompetitionImportStatus('Competição vinculada ao Flashscore.');
    } else {
      setCompetitionImportStatus();
    }
    if (standingsEditor) standingsEditor.load(competition);
    if (knockoutEditor) knockoutEditor.load(competition);
    markLoaded('competitions');
  }

  function rosterForTeam(team) { return window.PlacarCatalogApply.rosterForTeam(catalog(), team); }

  function coachesForTeam(team) { return window.PlacarCatalogApply.coachesForTeam(catalog(), team); }

  function updateTeamRosterSummary(teamRoster, starterIds) {
    const summary = $('#catalogTeamRosterSummary');
    if (summary) {
      const rosterCount = teamRoster.length;
      const starterCount = [...starterIds].filter(id => teamRoster.some(p => p.id === id)).length;
      summary.textContent = `${rosterCount} atleta(s) no elenco · ${starterCount} titular(es) padrão (máx. 11).`;
    }
  }

  function renderTeamRosterAddSelect(team) {
    const select = $('#catalogTeamAddPlayerSelect');
    if (!select) return;
    const currentRosterIds = new Set($$('#catalogTeamRoster .roster-member').map(input => input.value));
    const allPlayers = catalog().players.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const available = allPlayers.filter(p => !currentRosterIds.has(p.id));

    select.innerHTML = '<option value="">+ Selecionar atleta para adicionar ou transferir…</option>';
    available.forEach(player => {
      const currentClub = (player.memberships || [])
        .map(m => catalog().teams.find(t => t.id === m.teamId && t.type !== 'national'))
        .filter(Boolean)[0];
      const opt = document.createElement('option');
      opt.value = player.id;
      const status = currentClub ? currentClub.name : 'Sem clube';
      const pos = player.position || 'MF';
      opt.textContent = `${player.name} (${status} · ${pos})`;
      select.appendChild(opt);
    });
  }

  function createRosterRow(player, teamId, isStarter) {
    const row = document.createElement('div');
    row.className = 'catalog-roster-row';
    const membership = (player.memberships || []).find(m => m.teamId === teamId) || {};
    const pos = membership.position || player.position || '';
    const num = membership.number || player.number || '';
    const numLabel = num ? ` #${num}` : '';
    row.innerHTML = `
      <input class="roster-member" type="checkbox" value="${esc(player.id)}" checked style="display:none;">
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>${esc(player.name)}</strong>${esc(numLabel)} <small style="opacity:0.75;">${esc(pos)}</small></span>
      <label class="starter-check"><input class="roster-starter" type="checkbox" value="${esc(player.id)}"${isStarter ? ' checked' : ''}> titular</label>
      <button type="button" class="button small ghost danger roster-remove-btn" data-player-id="${esc(player.id)}" title="Dispensar do time (fica Sem Clube)">Dispensar</button>
    `;
    return row;
  }

  function renderTeamRoster(team) {
    const root = $('#catalogTeamRoster');
    if (!root) return;
    root.textContent = '';
    const teamRoster = team.id ? rosterForTeam(team) : [];
    const starterIds = new Set(team.defaultStarterIds || []);

    updateTeamRosterSummary(teamRoster, starterIds);

    if (!teamRoster.length) {
      root.innerHTML = '<div class="catalog-empty">Nenhum atleta no elenco. Adicione atletas do banco abaixo ou importe o elenco pelo link.</div>';
    } else {
      teamRoster.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).forEach(player => {
        root.appendChild(createRosterRow(player, team.id, starterIds.has(player.id)));
      });
    }

    renderTeamRosterAddSelect(team);
  }

  function fillTeam() {
    const c = catalog();
    setOptions($('[data-catalog-select="teams"]'), c.teams, 'Novo clube ou seleção', selected.teams, item => `${item.name} · ${item.type === 'national' ? 'seleção' : 'clube'}`);
    const team = entity('teams') || {};
    $('#catalogTeamName').value = team.name || '';
    fillPlatformIds('catalogTeamId', team.externalIds);
    $('#catalogTeamAbbr').value = team.abbr || '';
    $('#catalogTeamType').value = team.type === 'national' ? 'national' : 'club';
    setOptions($('#catalogTeamCountry'), c.countries, 'Selecione o país', team.countryId || '');
    const countryFederations = (c.federations || []).filter(item => !team.countryId || item.countryId === team.countryId);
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
    renderChecks('#catalogTeamCoaches', c.coaches || [], team.coachIds || [], coach => byId('countries', coach.nationalityCountryId)?.name || 'Nacionalidade não informada');
    const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
    if (saveBtn) {
      saveBtn.textContent = selected.teams ? 'Atualizar time' : 'Salvar time';
    }
    markLoaded('teams');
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
    setOptions($('#catalogPlayerNationality'), c.countries, 'Nacionalidade opcional', player.nationalityCountryId || '');
    $('#catalogPlayerNumber').value = player.number || '';
    $('#catalogPlayerPosition').value = player.position || 'MF';
    images.playerPhoto = player.photo || '';
    setPreview('#catalogPlayerPhotoPreview', images.playerPhoto);
    renderMemberships(player);
    setOptions($('[data-catalog-select="coaches"]'), c.coaches, 'Novo técnico', selected.coaches);
    const coach = entity('coaches') || {};
    $('#catalogCoachName').value = coach.name || '';
    setOptions($('#catalogCoachNationality'), c.countries, 'Nacionalidade opcional', coach.nationalityCountryId || '');
    images.coachPhoto = coach.photo || '';
    setPreview('#catalogCoachPhotoPreview', images.coachPhoto);
    renderChecks('#catalogCoachTeams', c.teams, coach.teamIds || [], team => byId('countries', team.countryId)?.name || 'País não informado');
    markLoaded('players', 'coaches');
  }

  // Atualiza todos os formulários; só os de `reload` e os cuja ficha mudou perdem o que foi digitado.
  function refreshForms(reload = []) {
    const kept = collections
      .filter(name => !reload.includes(name) && loaded[name] !== undefined && loaded[name] === entityToken(name))
      .map(name => [name, snapshotForm(name)]);
    renderSummary();
    fillStructure();
    fillCompetition();
    fillTeam();
    fillPeople();
    kept.forEach(([name, snapshot]) => restoreForm(name, snapshot));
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
    setOptions($('#lineupCatalogTeam'), c.teams, 'Escolha a equipe', game.lineups[lineupSide()].catalogTeamId || game.teams[lineupSide()].catalogTeamId || '', teamLabel);
  }

  function lineupSide() { return $('#lineupTeamSelect') && $('#lineupTeamSelect').value === 'away' ? 'away' : 'home'; }

  function playerSnapshot(player, team) { return window.PlacarCatalogApply.playerSnapshot(player, team); }

  function applyTeamToGame(team, side, game) { window.PlacarCatalogApply.applyTeamToGame(catalog(), team, side, game); }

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

  function applyCompetitionToGame(competition, game) { window.PlacarCatalogApply.applyCompetitionToGame(competition, game); }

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

  function dependencyMessage(name, id) {
    const c = catalog();
    const checks = {
      continents: () => c.organizations.some(item => item.continentId === id) || c.countries.some(item => item.continentId === id) ? 'Esse continente ainda está ligado a organizações ou países.' : '',
      organizations: () => c.countries.some(item => (item.confederationIds || []).includes(id)) || c.competitions.some(item => item.organizerType === 'organization' && item.organizerId === id) ? 'Essa organização ainda está ligada a países ou competições.' : '',
      countries: () => c.federations.some(item => item.countryId === id) || c.teams.some(item => item.countryId === id) || c.players.some(item => item.nationalityCountryId === id) || c.coaches.some(item => item.nationalityCountryId === id) || c.competitions.some(item => item.organizerType === 'country' && item.organizerId === id) ? 'Esse país ainda está ligado a federações, equipes, atletas, técnicos ou competições.' : '',
      federations: () => c.teams.some(item => item.federationId === id) || c.competitions.some(item => item.organizerType === 'federation' && item.organizerId === id) ? 'Essa federação ainda está ligada a equipes ou competições.' : '',
      players: () => c.teams.some(item => (item.playerIds || []).includes(id)) ? 'Esse jogador ainda está no elenco de uma equipe.' : '',
      coaches: () => c.teams.some(item => (item.coachIds || []).includes(id)) ? 'Esse técnico ainda está ligado a uma equipe.' : '',
      competitions: () => ''
    };
    return checks[name] ? checks[name]() : '';
  }

  function removeEntity(name) {
    const id = selected[name];
    if (!id) return control.toast('Selecione um cadastro para excluir.', true);
    if (name === 'teams') return removeTeam(id);
    const blocked = dependencyMessage(name, id);
    if (blocked) return control.toast(`${blocked} Remova os vínculos primeiro.`, true);
    const item = entity(name);
    if (!confirm(`Excluir “${optionLabel(item)}” do banco esportivo?`)) return;
    const next = clone(catalog());
    next[name] = next[name].filter(value => value.id !== id);
    selected[name] = '';
    persist(next, 'Cadastro excluído. Jogos já carregados mantêm sua cópia.');
  }

  // Excluir um time solta os vínculos de uma vez; jogadores e técnicos continuam no banco.
  function removeTeam(id) {
    const links = window.PlacarCatalogApply;
    const counts = links.linkCounts(catalog(), id);
    const parts = [
      counts.players ? `${counts.players} jogador(es)` : '',
      counts.coaches ? `${counts.coaches} técnico(s)` : '',
      counts.competitions ? `${counts.competitions} competição(ões)` : ''
    ].filter(Boolean);
    const detail = parts.length ? `\n\nOs vínculos com ${parts.join(', ')} serão removidos. Esses cadastros continuam no banco.` : '';
    if (!confirm(`Excluir “${optionLabel(entity('teams'))}” do banco esportivo?${detail}`)) return;
    const next = clone(catalog());
    links.unlinkTeam(next, id);
    next.teams = next.teams.filter(value => value.id !== id);
    selected.teams = '';
    persist(next, 'Time excluído. Jogos já carregados mantêm sua cópia.');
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
    const nameVal = requireValue($('#catalogTeamName').value, 'o nome do time');
    const pIds = platformIds('catalogTeamId');
    let id = currentFormId('teams');
    let previous = entity('teams') || {};

    if (!selected.teams) {
      const match = window.PlacarCatalogApply?.findTeamMatch?.(catalog(), {
        name: nameVal,
        flashscoreId: pIds.flashscore || teamImportPreview?.externalId,
        sofascoreId: pIds.sofascore
      });
      if (match) {
        id = match.id;
        previous = match;
      }
    }

    const mergedExternalIds = { ...(previous.externalIds || {}) };
    if (pIds.flashscore) mergedExternalIds.flashscore = pIds.flashscore;
    if (pIds.sofascore) mergedExternalIds.sofascore = pIds.sofascore;
    if (pIds.scores365) mergedExternalIds.scores365 = pIds.scores365;
    if (teamImportPreview && teamImportPreview.externalId) {
      mergedExternalIds.flashscore = teamImportPreview.externalId;
    }

    const selectedRosterIds = checkedValues('#catalogTeamRoster .roster-member');
    const defaultStarterIds = checkedValues('#catalogTeamRoster .roster-starter').filter(playerId => selectedRosterIds.includes(playerId));
    if (defaultStarterIds.length > 11) throw new Error('Marque no máximo 11 titulares padrão.');
    const next = clone(catalog());
    const wasExistingTeam = Boolean(previous.id);
    const team = {
      id, name: nameVal,
      abbr: requireValue($('#catalogTeamAbbr').value, 'a sigla').slice(0, 8).toUpperCase(), type: $('#catalogTeamType').value,
      countryId, federationId: $('#catalogTeamFederation').value, category: clean($('#catalogTeamCategory').value) || 'principal',
      crest: images.teamCrest, primary: $('#catalogTeamPrimary').value, secondary: $('#catalogTeamSecondary').value,
      textColor: $('#catalogTeamTextColor').value, formation: clean($('#catalogTeamFormation').value) || '4-3-3',
      playerIds: wasExistingTeam && !selected.teams
        ? [...new Set([...(previous.playerIds || []), ...selectedRosterIds])]
        : [...selectedRosterIds],
      defaultStarterIds: defaultStarterIds.length ? defaultStarterIds : (previous.defaultStarterIds || []),
      coachIds: checkedValues('#catalogTeamCoaches input').length ? checkedValues('#catalogTeamCoaches input') : (previous.coachIds || []),
      sourceProvider: previous.sourceProvider || (teamImportPreview ? 'flashscore' : ''),
      sourceUrl: previous.sourceUrl || (teamImportPreview?.sourceUrl || $('#catalogTeamImportUrl')?.value || ''),
      externalId: previous.externalId || (teamImportPreview?.externalId || ''),
      importedAt: previous.importedAt || 0,
      externalIds: mergedExternalIds
    };
    const links = window.PlacarCatalogApply;
    const previousPlayerIds = links.rosterForTeam(next, previous.id ? previous : null).map(player => player.id);
    const previousCoachIds = links.coachesForTeam(next, previous.id ? previous : null).map(coach => coach.id);
    const index = next.teams.findIndex(item => item.id === id);
    if (index >= 0) next.teams[index] = team; else next.teams.push(team);
    if (selected.teams) {
      previousPlayerIds.filter(playerId => !selectedRosterIds.includes(playerId)).forEach(playerId => links.setPlayerLink(next, id, playerId, false));
    }
    selectedRosterIds.forEach(playerId => links.setPlayerLink(next, id, playerId, true));
    team.defaultStarterIds = defaultStarterIds;
    const chosenCoachIds = [...team.coachIds];
    if (selected.teams) {
      previousCoachIds.filter(coachId => !chosenCoachIds.includes(coachId)).forEach(coachId => links.setCoachLink(next, id, coachId, false));
    }
    chosenCoachIds.forEach(coachId => links.setCoachLink(next, id, coachId, true));
    if (teamImportPreview) {
      const importedAt = Number(teamImportPreview.importedAt) || Date.now();
      const chosenIds = new Set(checkedValues('#catalogTeamImportPreview .team-import-player'));
      for (const imported of teamImportPreview.players.filter(player => chosenIds.has(player.externalId))) {
        let player = next.players.find(item => sourceMatch(item, imported)) || uniqueNameMatch(next.players, imported);
        if (!player) {
          player = { id: makeId('player'), name: imported.name, nationalityCountryId: team.type === 'national' ? countryId : '', number: imported.number || '', position: imported.position || '', photo: imported.photo || '', memberships: [] };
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
    selected.teams = id;
    persist(next, teamImportPreview ? 'Time, elenco e técnico importados com sucesso.' : (wasExistingTeam ? 'Time atualizado no banco.' : 'Time salvo no banco.'));
    teamImportPreview = null;
  }

  // Formato e classificação da competição (editor próprio) e IDs nas plataformas.
  const standingsEditor = window.PlacarCatalogStandings ? window.PlacarCatalogStandings.create({
    getCatalog: () => catalog(),
    getParticipants: () => [...checkedValues('#catalogCompetitionParticipants input'), ...checkedValues('#catalogCompetitionGuests input')]
  }) : null;
  // Mata-mata da competição (editor próprio).
  const knockoutEditor = window.PlacarCatalogKnockout ? window.PlacarCatalogKnockout.create({
    getCatalog: () => catalog(),
    getParticipants: () => [...checkedValues('#catalogCompetitionParticipants input'), ...checkedValues('#catalogCompetitionGuests input')]
  }) : null;
  const platformIds = prefix => ({ flashscore: clean($(`#${prefix}Flashscore`).value), sofascore: clean($(`#${prefix}Sofascore`).value), scores365: clean($(`#${prefix}Scores365`).value) });
  const fillPlatformIds = (prefix, ids = {}) => {
    $(`#${prefix}Flashscore`).value = ids.flashscore || '';
    $(`#${prefix}Sofascore`).value = ids.sofascore || '';
    $(`#${prefix}Scores365`).value = ids.scores365 || '';
  };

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
          participantIds: checkedValues('#catalogCompetitionParticipants input'), guestIds: checkedValues('#catalogCompetitionGuests input'),
          sourceUrl: clean($('#catalogCompetitionFlashscoreUrl')?.value) || entity('competitions')?.sourceUrl || '',
          ...(standingsEditor ? standingsEditor.value() : {}), ...(knockoutEditor ? knockoutEditor.value() : {}), externalIds: platformIds('catalogCompetitionId')
        }, 'Competição salva.');
      }
      if (name === 'teams') {
        return saveTeam();
      }
      if (name === 'players') {
        const nationalityCountryId = $('#catalogPlayerNationality').value;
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
        }, 'Jogador salvo.', (next, player) => {
          next.teams.forEach(team => window.PlacarCatalogApply.setPlayerLink(next, team.id, player.id, memberships.some(link => link.teamId === team.id)));
        });
      }
      if (name === 'coaches') {
        const nationalityCountryId = $('#catalogCoachNationality').value;
        return replaceEntity(name, {
          id: currentFormId(name), name: requireValue($('#catalogCoachName').value, 'o nome do técnico'), nationalityCountryId,
          photo: images.coachPhoto || '', teamIds: checkedValues('#catalogCoachTeams input'),
          sourceProvider: entity('coaches')?.sourceProvider || '', sourceUrl: entity('coaches')?.sourceUrl || '',
          externalId: entity('coaches')?.externalId || '', importedAt: entity('coaches')?.importedAt || 0
        }, 'Técnico salvo.', (next, coach) => {
          const teamIds = checkedValues('#catalogCoachTeams input');
          next.teams.forEach(team => window.PlacarCatalogApply.setCoachLink(next, team.id, coach.id, teamIds.includes(team.id)));
        });
      }
    } catch (error) { control.toast(error.message, true); }
  }

  function newEntity(name) {
    selected[name] = '';
    if (name === 'teams') resetTeamImport();
    refreshForms([name]);
  }

  function bind() {
    $$('[data-catalog-tab]').forEach(button => button.addEventListener('click', () => {
      $$('[data-catalog-tab]').forEach(item => item.classList.toggle('active', item === button));
      $$('[data-catalog-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.catalogPanel === button.dataset.catalogTab));
    }));
    $$('[data-catalog-select]').forEach(select => select.addEventListener('change', () => {
      const name = select.dataset.catalogSelect;
      selected[name] = select.value;
      if (name === 'teams') resetTeamImport({ keepUrl: true });
      refreshForms([name]);
    }));
    $$('[data-catalog-new]').forEach(button => button.addEventListener('click', () => newEntity(button.dataset.catalogNew)));
    $$('[data-catalog-save]').forEach(button => button.addEventListener('click', () => save(button.dataset.catalogSave)));
    if (standingsEditor) {
      standingsEditor.bind();
      // Participantes marcados mudam a lista de times que podem entrar na tabela.
      ['#catalogCompetitionParticipants', '#catalogCompetitionGuests'].forEach(selector => $(selector).addEventListener('change', () => standingsEditor.render()));
    }
    if (knockoutEditor) {
      knockoutEditor.bind();
      ['#catalogCompetitionParticipants', '#catalogCompetitionGuests'].forEach(selector => $(selector).addEventListener('change', () => knockoutEditor.render()));
    }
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
    $('#catalogCompetitionFlashscoreImport')?.addEventListener('click', pullCompetitionImport);
    $('#catalogCompetitionFlashscoreUrl')?.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      pullCompetitionImport();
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
      if (event.target.classList.contains('membership-enabled') && event.target.checked) {
        const row = event.target.closest('.catalog-membership-row');
        const team = byId('teams', row.dataset.teamId);
        const isNational = Boolean(team && team.type === 'national');
        $$('#catalogPlayerMemberships .catalog-membership-row').forEach(otherRow => {
          if (otherRow === row) return;
          const otherTeam = byId('teams', otherRow.dataset.teamId);
          const otherIsNational = Boolean(otherTeam && otherTeam.type === 'national');
          if (isNational ? otherIsNational : !otherIsNational) {
            $('.membership-enabled', otherRow).checked = false;
          }
        });
      }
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
      const currentInputs = $$('#catalogTeamRoster .roster-member');
      const starters = $$('#catalogTeamRoster .roster-starter:checked');
      const summary = $('#catalogTeamRosterSummary');
      if (summary) summary.textContent = `${currentInputs.length} atleta(s) no elenco · ${starters.length} titular(es) padrão (máx. 11).`;
    });
    $('#catalogTeamRoster').addEventListener('click', event => {
      const btn = event.target.closest('.roster-remove-btn');
      if (!btn) return;
      const row = btn.closest('.catalog-roster-row');
      if (row) {
        row.remove();
        const currentInputs = $$('#catalogTeamRoster .roster-member');
        const starters = $$('#catalogTeamRoster .roster-starter:checked');
        const summary = $('#catalogTeamRosterSummary');
        if (summary) summary.textContent = `${currentInputs.length} atleta(s) no elenco · ${starters.length} titular(es) padrão (máx. 11).`;
        if (!currentInputs.length) {
          $('#catalogTeamRoster').innerHTML = '<div class="catalog-empty">Nenhum atleta no elenco. Adicione atletas do banco abaixo ou importe o elenco pelo link.</div>';
        }
        renderTeamRosterAddSelect(entity('teams') || {});
      }
    });
    $('#catalogTeamAddPlayerBtn')?.addEventListener('click', () => {
      const select = $('#catalogTeamAddPlayerSelect');
      const playerId = select?.value;
      if (!playerId) {
        control.toast('Selecione um atleta para adicionar ou transferir.', true);
        return;
      }
      const player = byId('players', playerId);
      if (!player) return;

      const currentClub = (player.memberships || [])
        .map(m => catalog().teams.find(t => t.id === m.teamId && t.type !== 'national'))
        .filter(Boolean)[0];

      const currentTeam = entity('teams') || {};
      if (currentClub && currentClub.id !== currentTeam.id) {
        const teamName = currentTeam.name || 'este time';
        if (!confirm(`O atleta "${player.name}" pertence atualmente ao ${currentClub.name}.\n\nDeseja transferi-lo para ${teamName}?`)) {
          return;
        }
      }

      const root = $('#catalogTeamRoster');
      const emptyNotice = root.querySelector('.catalog-empty');
      if (emptyNotice) emptyNotice.remove();

      root.appendChild(createRosterRow(player, currentTeam.id, false));

      const currentInputs = $$('#catalogTeamRoster .roster-member');
      const starters = $$('#catalogTeamRoster .roster-starter:checked');
      const summary = $('#catalogTeamRosterSummary');
      if (summary) summary.textContent = `${currentInputs.length} atleta(s) no elenco · ${starters.length} titular(es) padrão (máx. 11).`;

      renderTeamRosterAddSelect(currentTeam);
      control.toast(`"${player.name}" adicionado ao elenco. Clique em Salvar/Atualizar time para gravar.`);
    });
    $('#loadCatalogLineup').addEventListener('click', () => { try { applyTeam($('#lineupCatalogTeam').value, lineupSide()); } catch (error) { control.toast(error.message, true); } });
    const checkTeamMatchLive = () => {
      if (selected.teams) return;
      const name = $('#catalogTeamName')?.value;
      const flashscoreId = $('#catalogTeamIdFlashscore')?.value;
      const sofascoreId = $('#catalogTeamIdSofascore')?.value;
      const match = window.PlacarCatalogApply?.findTeamMatch?.(catalog(), { name, flashscoreId, sofascoreId });
      const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
      if (saveBtn) {
        saveBtn.textContent = match ? 'Atualizar time' : 'Salvar time';
      }
    };
    $('#catalogTeamName')?.addEventListener('input', checkTeamMatchLive);
    $('#catalogTeamIdFlashscore')?.addEventListener('input', checkTeamMatchLive);
    $('#catalogTeamIdSofascore')?.addEventListener('input', checkTeamMatchLive);
  }

  function render(force = false) {
    if (!initialized || !state()) return;
    const nextCatalogToken = compactJson(catalog());
    const game = control.activeGame();
    const nextGameToken = JSON.stringify([game.id, game.name, game.match.catalogCompetitionId, game.teams.home.catalogTeamId, game.teams.away.catalogTeamId, game.lineups.home.source, game.lineups.away.source, game.lineups.home.catalogTeamId, game.lineups.away.catalogTeamId, lineupSide()]);
    const editingCatalog = $('.page[data-page="library"]') && $('.page[data-page="library"]').classList.contains('active') && $('.page[data-page="library"]').contains(document.activeElement);
    const catalogChanged = nextCatalogToken !== catalogToken;
    if (force || (catalogChanged && !editingCatalog)) {
      catalogToken = nextCatalogToken;
      collections.forEach(name => { if (selected[name] && !entity(name)) selected[name] = ''; });
      refreshForms();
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

  window.PlacarCatalog = { init, render, applyTeam, applyCompetition, rosterForTeam, catalogData: () => catalog() };
})();
