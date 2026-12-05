(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const collections = ['competitions', 'teams', 'players', 'coaches'];
  const selected = Object.fromEntries(collections.map(name => [name, '']));
  const images = {};
  let control = null;
  let initialized = false;
  let catalogToken = '';
  let gameToken = '';
  let teamImportPreview = null;
  let teamImportBusy = false;
  let competitionSourceKey = '';
  let seasonContext = 0;
  let sofaSearchRequest = 0;
  let sofaChoice = null;
  const loaded = {};
  // Editor aberto a partir da árvore: em que lugar (país/continente/Mundo/Outros) e, no "+ time" da competição,
  // em qual competição o time novo entra.
  const editing = { competition: false, competitionPlace: 'world', team: false, teamPlace: 'other', teamType: 'club', addToCompetition: '' };
  let tree = null;
  let teamView = null;
  const formImages = {
    competitions: [['competitionLogo', '#catalogCompetitionLogoPreview']],
    teams: [['teamCrest', '#catalogTeamCrestPreview']],
    players: [['playerPhoto', '#catalogPlayerPhotoPreview']],
    coaches: [['coachPhoto', '#catalogCoachPhotoPreview']]
  };

  function state() { return control && control.getState(); }
  function catalog() {
    const source = state() && state().catalog || {};
    [...collections, 'places'].forEach(name => { if (!Array.isArray(source[name])) source[name] = []; });
    return source;
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function entity(name, id = selected[name]) { return catalog()[name].find(item => item.id === id) || null; }
  function byId(name, id) { return catalog()[name].find(item => item.id === id) || null; }
  function clean(value) { return String(value || '').replace(/\s+/g, ' ').trim(); }
  function normalized(value) { return clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function makeId(prefix) { return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`; }
  function checkedValues(selector) { return $$(selector).filter(input => input.checked).map(input => input.value); }
  // Time de outra categoria aparece com ela: "Flamengo · Sub-9".
  function optionLabel(item) { return !item ? '' : Array.isArray(item.playerIds) && item.name ? window.PlacarCatalogApply.teamLabel(catalog(), item) : item.name || item.abbr || item.id; }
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
      && !element.closest('#catalogStandings, #catalogCompetitionTiebreakers, #catalogCompetitionZones, #catalogCompetitionGroups, #catalogKnockout, #catalogMatches, .sofa-season')
      && !['catalogCompetitionIdSofascore', 'catalogCompetitionSofaQuery'].includes(element.id)) : [];
  }

  function snapshotForm(name) {
    const root = editorRoot(name);
    return {
      values: new Map(formFields(name).map(element => [fieldKey(element), element.type === 'checkbox' ? element.checked : element.value])),
      photos: new Map(root ? $$('.catalog-membership-row', root).map(row => [row.dataset.teamId, row.dataset.photo || '']) : []),
      images: (formImages[name] || []).map(([key, preview]) => [key, preview, images[key] || '']),
      participants: name === 'competitions' ? checkedValues('#catalogCompetitionParticipants input') : [],
      standings: name === 'competitions' && standingsEditor ? standingsEditor.value() : null,
      matches: name === 'competitions' && matchesEditor ? matchesEditor.snapshot() : null,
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
    if (name === 'competitions') {
      renderCompetitionCandidates(snapshot.participants);
      if (snapshot.standings && standingsEditor) standingsEditor.restore(snapshot.standings);
      if (snapshot.matches && matchesEditor) matchesEditor.restore(snapshot.matches);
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

  let shieldPreviewTimer = 0;
  function renderShieldPreview() {
    const on = $('#catalogTeamFlagShield').checked;
    const position = $('#catalogTeamFlagPosition').value;
    $('#catalogTeamFlagCustom').hidden = !on || position !== 'custom';
    $('#catalogTeamFlagXOut').textContent = `${$('#catalogTeamFlagX').value}%`;
    $('#catalogTeamFlagPosition').disabled = !on;
    const preview = $('#catalogTeamShieldPreview');
    const shields = window.PlacarFlagShield;
    if (!on || !images.teamCrest || !shields) { preview.hidden = true; return; }
    const x = window.PlacarFlagShieldRules.flagPositionX({ name: $('#catalogTeamName').value, flagPosition: position, flagPositionX: $('#catalogTeamFlagX').value });
    const url = shields.shieldFor(images.teamCrest, x);
    preview.hidden = !url;
    if (url) preview.src = url;
    else { clearTimeout(shieldPreviewTimer); shieldPreviewTimer = setTimeout(renderShieldPreview, 250); }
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
    next.version = 2;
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

  // Importar pelo link: o painel pede, o alimentador do Windows busca no SofaScore e o painel acompanha até o fim.
  async function runImport(kind, id, onProgress, query = '', seasonId = '') {
    const created = await fetch('/api/catalog/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, query, ...(seasonId ? { seasonId } : {}) }) });
    const answer = await created.json().catch(() => ({}));
    if (!created.ok) { const error = new Error(answer.message || 'Não foi possível pedir a importação.'); error.status = created.status; throw error; }
    const started = Date.now();
    while (Date.now() - started < 6 * 60 * 1000) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const job = (await (await fetch(`/api/catalog/import/${answer.job.id}`)).json()).job;
      if (!job) throw new Error('A importação se perdeu. Tente de novo.');
      if (job.status === 'done') {
        if (seasonId && String(job.result?.seasonId || '') !== seasonId) throw new Error('O alimentador não confirmou a edição solicitada. Os dados foram descartados.');
        return job.result;
      }
      if (job.status === 'error') throw new Error(job.message);
      if (onProgress) onProgress(job);
    }
    throw new Error('O alimentador não respondeu a tempo. Confira se o placar está com o alimentador ligado.');
  }

  async function pullTeamImport() {
    if (teamImportBusy) return;
    const url = clean($('#catalogTeamImportUrl').value);
    if (!url) return control.toast('Cole o link da página do time no SofaScore.', true);
    const teamId = window.PlacarSofaScoreImport.teamIdFromLink(url);
    if (teamId) {
      const button = $('#catalogTeamImportPull');
      teamImportBusy = true;
      button.disabled = true;
      button.textContent = 'Importando…';
      setTeamImportStatus('Buscando o time e o elenco no SofaScore…');
      try {
        const data = await runImport('team', teamId);
        const { catalog: next, teamId: savedId } = window.PlacarCatalogApply.importTeam(catalog(), data, editing.teamPlace);
        selected.teams = savedId;
        editing.teamPlace = (next.teams.find(item => item.id === savedId) || {}).placeId || editing.teamPlace;
        setTeamImportStatus(`${data.name} importado com ${data.players.length} jogador(es)${data.coach ? ' e o técnico' : ''}.`, 'success');
        persist(next, `${data.name} importado do SofaScore.`);
        return;
      } catch (error) {
        if (error.status !== 409) { setTeamImportStatus(error.message, 'error'); control.toast(error.message, true); return; }
        setTeamImportStatus('Alimentador do Windows desligado: preenchi só o ID, o nome e o escudo (o elenco vem com o alimentador ligado).');
      } finally {
        teamImportBusy = false;
        button.disabled = false;
        button.textContent = 'Puxar informações';
      }
    }

    const sofaMatch = url.match(/sofascore\.com\/(?:[a-z]{2}\/)?(?:time|team)\/[^/]+\/([^/]+)\/(\d+)/i)
      || url.match(/sofascore\.com\/.*\/(\d+)$/i);
    if (sofaMatch) {
      const sofaId = sofaMatch[2] || sofaMatch[1];
      const rawSlug = sofaMatch[2] ? sofaMatch[1] : '';
      const sofaName = rawSlug ? rawSlug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';
      const sofaCrest = `https://api.sofascore.app/api/v1/team/${sofaId}/image`;

      const duplicate = existingTeam(sofaName, sofaId);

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

    control.toast('Cole o link da página do time no SofaScore (ex.: sofascore.com/pt/team/football/flamengo/5981).', true);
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

  const placeName = id => (window.PlacarCatalogApply.findPlace(catalog(), id) || {}).name || '';
  const countryName = id => { const place = window.PlacarCatalogApply.findPlace(catalog(), id); return place && place.kind === 'country' ? place.name : ''; };
  const countries = () => catalog().places.filter(place => place.kind === 'country');

  // Times que a competição pode escolher: os do lugar (com tipo e categoria), os de outros lugares no avançado, e
  // sempre os que já estão marcados.
  function renderCompetitionCandidates(participantIds) {
    const picked = new Set(participantIds || []);
    const participantType = $('#catalogCompetitionParticipantType').value;
    const category = $('#catalogCompetitionCategory').value;
    const outside = $('#catalogCompetitionOutside').checked;
    const placeId = editing.competitionPlace;
    const eligible = window.PlacarCatalogApply.teamsForPlace(catalog(), placeId, { participantType, category: participantType === 'club' ? '' : category, outside });
    const wanted = category && category !== 'principal';
    $('#catalogCompetitionVariantField').hidden = !wanted;
    if (wanted) $('#catalogCompetitionVariantText').textContent = `Usar a versão ${window.PlacarCatalogApply.categoryName(catalog(), category)} dos marcados (cria as que faltam ao salvar)`;
    const ids = new Set(eligible.map(team => team.id));
    const extra = catalog().teams.filter(team => picked.has(team.id) && !ids.has(team.id));
    renderChecks('#catalogCompetitionParticipants', [...eligible, ...extra], [...picked], team => countryName(team.placeId) || 'Outros');
    filterCompetitionTeams();
    updateCompetitionHint();
    $('#catalogCompetitionNewTeam').hidden = !(placeId === 'other' || (window.PlacarCatalogApply.findPlace(catalog(), placeId) || {}).kind === 'country');
  }

  function updateCompetitionHint() {
    const placeId = editing.competitionPlace;
    const scope = placeId === 'world' ? 'de todos os países' : placeId === 'other' ? 'de qualquer lugar' : `de ${placeName(placeId)}`;
    const outside = $('#catalogCompetitionOutside').checked ? ' e de outros lugares' : '';
    $('#catalogCompetitionTeamsHint').textContent = `${checkedValues('#catalogCompetitionParticipants input').length} marcado(s). A lista mostra os times ${scope}${outside}.`;
  }

  function filterCompetitionTeams() {
    const term = normalized($('#catalogCompetitionTeamSearch').value);
    $$('#catalogCompetitionParticipants .catalog-check-row').forEach(row => { row.hidden = Boolean(term) && !normalized(row.textContent).includes(term); });
  }

  function tournamentId(value) { return window.PlacarSofaScoreImport.tournamentIdFromLink(value); }
  function formTournament() { return tournamentId($('#catalogCompetitionIdSofascore').value); }
  function formSeason() {
    const select = $('#catalogCompetitionSeason');
    if (!select.value || select.dataset.tournament !== formTournament()) return null;
    return { tournamentId: select.dataset.tournament, id: select.value, name: select.selectedOptions[0].textContent, autoUpdate: $('#catalogCompetitionSeasonAuto').checked,
      ...($('#catalogCompetitionRecordMatches').checked ? { recordMatches: true } : {}) };
  }

  function invalidateSeasonRequests() {
    seasonContext += 1;
    ['#catalogCompetitionSeasonSearch', '#catalogCompetitionImport', '#catalogCompetitionVenues', '#catalogCompetitionSofaImport', '#catalogKnockoutImport'].forEach(selector => { $(selector).disabled = false; });
    ['#catalogCompetitionSeasonStatus', '#catalogCompetitionImportStatus', '#catalogKnockoutImportStatus'].forEach(selector => { $(selector).textContent = ''; });
  }

  function setSeasonOptions(items, selection) {
    const select = $('#catalogCompetitionSeason');
    const options = new Map();
    for (const item of items || []) {
      const id = String(item?.id ?? '');
      if (/^[1-9]\d*$/.test(id)) options.set(id, clean(item.name) || id);
    }
    if (selection && !options.has(selection.id)) options.set(selection.id, selection.name);
    select.replaceChildren(new Option('Sem edição vinculada', ''));
    options.forEach((name, id) => select.add(new Option(name, id)));
    select.value = selection?.id || '';
    $('#catalogCompetitionSeasonAuto').disabled = !select.value;
    $('#catalogCompetitionSeasonAuto').checked = Boolean(selection?.autoUpdate);
    $('#catalogCompetitionRecordMatches').disabled = !select.value;
    $('#catalogCompetitionRecordMatches').checked = Boolean(selection?.recordMatches);
    return options.size;
  }

  function setTournament(id, force = false) {
    const select = $('#catalogCompetitionSeason');
    $('#catalogCompetitionIdSofascore').value = id;
    if (!force && select.dataset.tournament === id) return;
    invalidateSeasonRequests();
    select.dataset.tournament = id;
    const saved = entity('competitions')?.sofaSeason;
    setSeasonOptions([], saved && saved.tournamentId === id ? saved : null);
  }

  function fillCompetitionSource(competition, force = false) {
    const id = tournamentId(competition.externalIds?.sofascore);
    const key = JSON.stringify([competition.id || '', id, competition.sofaSeason || null]);
    if (!force && key === competitionSourceKey) return;
    competitionSourceKey = key;
    sofaSearchRequest += 1;
    sofaChoice = null;
    $('#catalogCompetitionSofaQuery').value = id;
    $('#catalogCompetitionSofaStatus').textContent = '';
    $('#catalogCompetitionSofaResults').replaceChildren();
    $('#catalogCompetitionSofaResults').hidden = true;
    setTournament(id, true);
  }

  async function searchCompetitionSeasons() {
    const id = formTournament();
    const status = $('#catalogCompetitionSeasonStatus');
    if (!id) { status.textContent = 'Cole o ID ou link da competição, ou escolha um resultado da busca.'; return; }
    const context = seasonContext;
    const savedTournament = tournamentId(entity('competitions')?.externalIds?.sofascore);
    const button = $('#catalogCompetitionSeasonSearch');
    button.disabled = true;
    status.textContent = 'Buscando edições com o alimentador…';
    try {
      const data = await runImport('seasons', id);
      if (context !== seasonContext || !editing.competition || id !== formTournament() || savedTournament !== tournamentId(entity('competitions')?.externalIds?.sofascore)) return;
      const count = setSeasonOptions(data?.seasons, formSeason());
      status.textContent = count ? 'Escolha a edição e clique em Salvar competição.' : 'Nenhuma edição encontrada.';
    } catch (error) {
      if (context === seasonContext) status.textContent = error.message;
    } finally {
      if (context === seasonContext) button.disabled = false;
    }
  }

  function editionReadyForImport() {
    const saved = entity('competitions')?.sofaSeason;
    const draft = formSeason();
    if ((saved?.id || '') === (draft?.id || '') && (saved?.tournamentId || '') === (draft?.tournamentId || '')
      && Boolean(saved?.autoUpdate) === Boolean(draft?.autoUpdate)) return true;
    const message = 'Clique em Salvar competição para confirmar a edição antes de importar.';
    $('#catalogCompetitionSeasonStatus').textContent = message;
    control.toast(message, true);
    return false;
  }

  function competitionImportTarget() {
    const context = seasonContext;
    const id = formTournament();
    const competitionId = selected.competitions;
    const seasonId = formSeason()?.id || '';
    const savedTournament = tournamentId(entity('competitions')?.externalIds?.sofascore);
    return { competitionId, seasonId, current: () => {
      const saved = entity('competitions');
      return context === seasonContext && editing.competition && competitionId === selected.competitions && id === formTournament()
        && saved && savedTournament === tournamentId(saved.externalIds?.sofascore) && (saved.sofaSeason?.id || '') === seasonId;
    } };
  }

  function fillCompetition(resetSource) {
    const c = catalog();
    const competition = entity('competitions') || {};
    if (competition.placeId) editing.competitionPlace = competition.placeId;
    editorRoot('competitions').hidden = !editing.competition;
    $('#catalogCompetitionPlace').textContent = `COMPETIÇÃO · ${placeName(editing.competitionPlace)}`;
    $('#catalogCompetitionHeading').textContent = competition.name || 'Nova competição';
    $('#catalogCompetitionName').value = competition.name || '';
    $('#catalogCompetitionParticipantType').value = competition.participantType || (editing.competitionPlace === 'world' ? 'national' : 'club');
    fillCategorySelects();
    $('#catalogCompetitionCategory').value = competition.category || '';
    $('#catalogCompetitionPerSide').value = String(window.PlacarCatalogApply.playersPerSide(competition.playersPerSide));
    if ($('#catalogCompetitionHalves')) $('#catalogCompetitionHalves').value = Number(competition.halves) === 1 ? '1' : '2';
    if ($('#catalogCompetitionHalfMinutes')) $('#catalogCompetitionHalfMinutes').value = competition.halfMinutes && Number(competition.halfMinutes) !== 45 ? String(competition.halfMinutes) : '';
    if ($('#catalogCompetitionExtraMinutes')) $('#catalogCompetitionExtraMinutes').value = competition.extraMinutes && Number(competition.extraMinutes) !== 15 ? String(competition.extraMinutes) : '';
    if ($('#catalogCompetitionTiebreak')) $('#catalogCompetitionTiebreak').value = competition.tiebreakMode || '';
    fillSuspension(competition.suspension);
    $('#catalogCompetitionVariant').checked = false;
    $('#catalogCompetitionOutside').checked = false;
    $('#catalogCompetitionTeamSearch').value = '';
    images.competitionLogo = competition.logo || '';
    setPreview('#catalogCompetitionLogoPreview', images.competitionLogo);
    setOptions($('#catalogCompetitionCopyFrom'), window.PlacarCatalogApply.competitionsForPlace(c, editing.competitionPlace).filter(item => item.id !== competition.id), 'Escolha uma competição', '');
    renderCompetitionCandidates(competition.participantIds || []);
    fillCompetitionSource(competition, resetSource);
    if (standingsEditor) standingsEditor.load(competition);
    if (matchesEditor) matchesEditor.load(competition, resetSource);
    if (knockoutEditor) knockoutEditor.load(competition);
    if (formatEditor) formatEditor.render();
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
    // Jogadores Roblox num grupo só deles, no começo da lista.
    const apply = window.PlacarCatalogApply;
    const robloxGroup = document.createElement('optgroup');
    robloxGroup.label = 'Jogadores Roblox';
    if (available.some(apply.isRoblox)) select.appendChild(robloxGroup);
    available.forEach(player => {
      const currentClub = (player.memberships || [])
        .map(m => catalog().teams.find(t => t.id === m.teamId && t.type !== 'national' && window.PlacarCatalogApply.sameSlot(t, entity('teams') || {})))
        .filter(Boolean)[0];
      const opt = document.createElement('option');
      opt.value = player.id;
      const status = currentClub ? currentClub.name : 'Sem clube';
      const pos = player.position || 'MF';
      opt.textContent = apply.isRoblox(player) ? `${player.name} (Roblox · ${status})` : `${player.name} (${status} · ${pos})`;
      (apply.isRoblox(player) ? robloxGroup : select).appendChild(opt);
    });
  }

  function createRosterRow(player, teamId, isStarter) {
    const row = document.createElement('div');
    row.className = 'catalog-roster-row';
    // Dados para o Resumo e o campo da ficha (catalog-team-view.js).
    row.dataset.name = player.name || '';
    const membership = (player.memberships || []).find(m => m.teamId === teamId) || {};
    const pos = membership.position || player.position || '';
    const num = membership.number || player.number || '';
    const numLabel = num ? ` #${num}` : '';
    row.dataset.number = String(num || '');
    row.dataset.pos = String(pos || '').toUpperCase();
    row.innerHTML = `
      <input class="roster-member" type="checkbox" value="${esc(player.id)}" checked style="display:none;">
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>${esc(player.name)}</strong>${esc(numLabel)} <small style="opacity:0.75;">${esc(pos)}</small></span>
      <label class="starter-check"><input class="roster-starter" type="checkbox" value="${esc(player.id)}"${isStarter ? ' checked' : ''}> titular</label>
      <button type="button" class="button small ghost danger roster-remove-btn" data-player-id="${esc(player.id)}" title="Dispensar do time (fica Sem Clube)">Dispensar</button>
    `;
    return row;
  }

  // Limpar elenco: lista com "manter" marcado em todos; o que for desmarcado sai do time ao confirmar.
  function openRosterClean(team) {
    $('#catalogRosterCleanList').innerHTML = window.PlacarCatalogApply.cleanRosterList(catalog(), team).map(row =>
      `<label class="catalog-clean-row"><input type="checkbox" checked data-clean-keep="${esc(row.id)}"><span class="pos">${esc(row.position)}</span><b>${esc(row.number)}</b><span>${esc(row.name)}</span></label>`).join('');
    $('#catalogRosterClean').hidden = false;
    updateRosterCleanCount();
  }

  function updateRosterCleanCount() {
    const count = $$('#catalogRosterCleanList [data-clean-keep]').filter(input => !input.checked).length;
    $('#catalogRosterCleanApply').textContent = `Remover ${count} do elenco`;
    $('#catalogRosterCleanApply').disabled = !count;
  }

  function renderTeamRoster(team) {
    const root = $('#catalogTeamRoster');
    if (!root) return;
    root.textContent = '';
    $('#catalogRosterClean').hidden = true;
    $('#catalogRosterCleanOpen').hidden = !team.id;
    $('#catalogRosterPhotos').hidden = !team.id;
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

  // Trilha de gol do time: só depois de salvo (a trilha fica no cadastro). Ouvir toca no painel; remover apaga o arquivo.
  function renderTeamTrack(team) {
    const saved = Boolean(team.id);
    const track = team.goalTrack;
    const name = track ? (track.name || window.PlacarTrackPanel.nameOf(track.id)) : '';
    $('#catalogTeamTrackFile').disabled = !saved;
    $('#catalogTeamTrackName').textContent = !saved ? 'Salve o time para enviar uma trilha.' : track ? `Trilha enviada${name ? `: ${name}` : ''}` : 'Sem trilha: toca a trilha padrão do Banco.';
    $('#catalogTeamTrackPlay').disabled = !track;
    $('#catalogTeamTrackYoutubeBtn').disabled = !saved;
    $('#catalogTeamTrackYoutube').disabled = !saved;
    $('#catalogTeamTrackClear').disabled = !track;
    $('#catalogTeamTrackRename').disabled = !track;
  }

  // Trilhas gerais: nome, ouvir, padrão e remover.
  function renderTracks() {
    const list = $('#catalogTrackList');
    const items = catalog().tracks || [];
    const token = JSON.stringify([items, catalog().defaultTrackId || '']);
    if (list.dataset.token === token) return;
    list.dataset.token = token;
    list.textContent = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'catalog-empty';
      empty.textContent = 'Nenhuma trilha geral enviada.';
      list.appendChild(empty);
      return;
    }
    items.forEach(track => {
      const isDefault = track.id === catalog().defaultTrackId;
      const row = document.createElement('div');
      row.className = 'catalog-track-row';
      row.dataset.trackId = track.id;
      const name = document.createElement('b');
      name.textContent = track.name;
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'button small';
      play.dataset.trackPlay = '';
      play.textContent = '▶ Ouvir';
      const standard = document.createElement('button');
      standard.type = 'button';
      standard.className = `button small${isDefault ? ' primary' : ''}`;
      standard.dataset.trackDefault = '';
      standard.setAttribute('aria-pressed', String(isDefault));
      standard.textContent = isDefault ? 'Padrão' : 'Tornar padrão';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button small danger ghost';
      remove.dataset.trackRemove = '';
      remove.textContent = 'Remover';
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.className = 'button small ghost';
      rename.dataset.trackRename = '';
      rename.textContent = '✎ Renomear';
      row.append(name, play, rename, standard, remove);
      list.appendChild(row);
    });
  }

  // Novo nome da trilha (só o nome mostrado; o arquivo continua o mesmo). Vazio ou cancelado: nada muda.
  function askTrackName(current) {
    const typed = prompt('Novo nome da trilha:', current || '');
    const name = String(typed || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return name && name !== current ? name : '';
  }

  function bindTracks() {
    const panel = () => window.PlacarTrackPanel;
    $('#catalogTrackFile').addEventListener('change', async event => {
      const file = event.target.files[0];
      try {
        if (!file) return;
        const data = await panel().upload(file);
        const next = clone(catalog());
        next.tracks = [...(next.tracks || []), { id: data.id, name: data.name, file: data.file }];
        persist(next, 'Trilha enviada.');
      } catch (error) { control.toast(error.message, true); }
      event.target.value = '';
    });
    $('#catalogTrackList').addEventListener('click', event => {
      const button = event.target.closest('button');
      const row = button && button.closest('[data-track-id]');
      const track = row && (catalog().tracks || []).find(item => item.id === row.dataset.trackId);
      if (!track) return;
      if (button.hasAttribute('data-track-play')) panel().listen(`/trilhas/${track.file}`);
      else if (button.hasAttribute('data-track-rename')) {
        const name = askTrackName(track.name);
        if (!name) return;
        const next = clone(catalog());
        next.tracks.find(item => item.id === track.id).name = name;
        persist(next, 'Trilha renomeada.');
      }
      else if (button.hasAttribute('data-track-default')) {
        const next = clone(catalog());
        next.defaultTrackId = next.defaultTrackId === track.id ? '' : track.id;
        persist(next);
      } else if (button.hasAttribute('data-track-remove')) {
        if (!confirm(`Remover a trilha “${track.name}”? O arquivo é apagado e os jogos que a usavam voltam para a trilha padrão.`)) return;
        const next = clone(catalog());
        next.tracks = next.tracks.filter(item => item.id !== track.id);
        if (next.defaultTrackId === track.id) next.defaultTrackId = '';
        persist(next, 'Trilha removida.');
        panel().removeFile(track.id);
      }
    });
    $('#catalogTeamTrackFile').addEventListener('change', async event => {
      const file = event.target.files[0];
      const team = entity('teams');
      try {
        if (!file) return;
        if (!team) throw new Error('Salve o time antes de enviar a trilha.');
        const data = await panel().upload(file);
        const next = clone(catalog());
        next.teams.find(item => item.id === team.id).goalTrack = { id: data.id, file: data.file, name: data.name };
        persist(next, 'Trilha do time enviada.');
        if (team.goalTrack) panel().removeFile(team.goalTrack.id);
      } catch (error) { control.toast(error.message, true); }
      event.target.value = '';
    });
    // Link do YouTube: baixa o áudio e grava como a trilha geral (vira padrão se ainda não houver) ou a do time.
    const youtubeButton = (button, input, statusEl, save) => $(button).addEventListener('click', async () => {
      const link = $(input).value.trim();
      if (!link) return control.toast('Cole o link do vídeo do YouTube.', true);
      $(button).disabled = true;
      const status = text => { $(statusEl).textContent = text; };
      try {
        const data = await panel().fromYoutube(link, status);
        save(data);
        $(input).value = '';
      } catch (error) { status(''); control.toast(error.message, true); }
      finally { $(button).disabled = false; }
    });
    youtubeButton('#catalogTrackYoutubeBtn', '#catalogTrackYoutube', '#catalogTrackYoutubeStatus', data => {
      const next = clone(catalog());
      next.tracks = [...(next.tracks || []), { id: data.id, name: data.name, file: data.file }];
      if (!next.defaultTrackId) next.defaultTrackId = data.id;
      persist(next, `Trilha baixada: ${data.name}`);
    });
    youtubeButton('#catalogTeamTrackYoutubeBtn', '#catalogTeamTrackYoutube', '#catalogTeamTrackYoutubeStatus', data => {
      const team = entity('teams');
      if (!team) { panel().removeFile(data.id); throw new Error('Salve o time antes de baixar a trilha.'); }
      const next = clone(catalog());
      next.teams.find(item => item.id === team.id).goalTrack = { id: data.id, file: data.file, name: data.name };
      persist(next, `Trilha do time baixada: ${data.name}`);
      if (team.goalTrack) panel().removeFile(team.goalTrack.id);
    });
    $('#catalogTeamTrackRename').addEventListener('click', () => {
      const team = entity('teams');
      if (!team || !team.goalTrack) return;
      const name = askTrackName(team.goalTrack.name || panel().nameOf(team.goalTrack.id));
      if (!name) return;
      const next = clone(catalog());
      next.teams.find(item => item.id === team.id).goalTrack.name = name;
      persist(next, 'Trilha do time renomeada.');
    });
    $('#catalogTeamTrackPlay').addEventListener('click', () => {
      const team = entity('teams');
      if (team && team.goalTrack) panel().listen(`/trilhas/${team.goalTrack.file}`);
    });
    $('#catalogTeamTrackClear').addEventListener('click', () => {
      const team = entity('teams');
      if (!team || !team.goalTrack) return;
      const next = clone(catalog());
      delete next.teams.find(item => item.id === team.id).goalTrack;
      persist(next, 'Trilha do time removida.');
      panel().removeFile(team.goalTrack.id);
    });
  }

  function fillTeam() {
    const c = catalog();
    const team = entity('teams') || {};
    if (team.id) editing.teamPlace = team.placeId || 'other';
    editorRoot('teams').hidden = !editing.team;
    $('#catalogTeamPlace').textContent = `${(team.type || editing.teamType) === 'national' ? 'SELEÇÃO' : 'TIME'} · ${placeName(editing.teamPlace)}`;
    $('#catalogTeamHeading').textContent = team.name || ((team.type || editing.teamType) === 'national' ? 'Nova seleção' : 'Novo time');
    $('#catalogTeamName').value = team.name || '';
    fillPlatformIds('catalogTeamId', team.externalIds);
    $('#catalogTeamAbbr').value = team.abbr || '';
    $('#catalogTeamCity').value = team.city || '';
    $('#catalogTeamStadium').value = team.stadium || '';
    $('#catalogTeamType').value = (team.type || editing.teamType) === 'national' ? 'national' : 'club';
    fillCategorySelects();
    $('#catalogTeamCategory').value = team.category || 'principal';
    renderVariants(team);
    $('#catalogTeamFormation').value = team.formation || '4-3-3';
    $('#catalogTeamPrimary').value = color(team.primary, '#e33b2f');
    $('#catalogTeamSecondary').value = color(team.secondary, '#111111');
    $('#catalogTeamTextColor').value = color(team.textColor, '#ffffff');
    images.teamCrest = team.crest || '';
    setPreview('#catalogTeamCrestPreview', images.teamCrest);
    // Escudo de seleção: padrão ligado nas seleções; corte automático (esquerda para bandeiras com desenho no canto).
    $('#catalogTeamFlagShield').checked = typeof team.flagShield === 'boolean' ? team.flagShield : ((team.type || editing.teamType) === 'national');
    $('#catalogTeamFlagPosition').value = team.flagPosition || 'auto';
    $('#catalogTeamFlagX').value = String(Number(team.flagPositionX) || 0);
    renderShieldPreview();
    if (!teamImportPreview) {
      $('#catalogTeamImportUrl').value = team.sourceUrl || '';
      setTeamImportStatus();
      renderTeamImportPreview();
    }
    renderTeamTrack(team);
    renderTeamRoster(team);
    renderChecks('#catalogTeamCoaches', c.coaches || [], team.coachIds || [], coach => countryName(coach.nationalityCountryId) || 'Nacionalidade não informada');
    const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
    if (saveBtn) {
      saveBtn.textContent = selected.teams ? 'Atualizar time' : 'Salvar time';
    }
    if (teamView) teamView.refresh(team);
    markLoaded('teams');
  }

  function renderMemberships(player) {
    const root = $('#catalogPlayerMemberships');
    root.textContent = '';
    if (!catalog().teams.length) {
      root.innerHTML = '<div class="catalog-empty">Cadastre um clube ou seleção primeiro.</div>';
      return;
    }
    // Só os times do jogador (o resto se acha pela busca "+ Vincular a um time").
    const memberships = new Map((player.memberships || []).map(item => [item.teamId, item]));
    if (!memberships.size) root.innerHTML = '<div class="catalog-empty">Sem time: use a busca abaixo para vincular.</div>';
    catalog().teams.filter(team => memberships.has(team.id)).forEach(team => appendMembershipRow(team, memberships.get(team.id), player));
  }

  function appendMembershipRow(team, membership = {}, player = {}) {
    const root = $('#catalogPlayerMemberships');
    $('.catalog-empty', root)?.remove();
    {
      const row = document.createElement('div');
      row.className = 'catalog-membership-row';
      row.dataset.teamId = team.id;
      row.dataset.photo = membership.photo || '';
      row.innerHTML = `<input class="membership-enabled" type="checkbox" checked><span>${esc(optionLabel(team))} <small>${team.type === 'national' ? 'Seleção' : 'Clube'}${countryName(team.placeId) ? ` · ${esc(countryName(team.placeId))}` : ''}</small></span><input class="membership-number" maxlength="4" value="${esc(membership.number || player.number || '')}" placeholder="Nº"><select class="membership-position"><option value="GK">Goleiro</option><option value="DF">Defesa</option><option value="MF">Meio</option><option value="FW">Ataque</option></select><label class="catalog-membership-photo${membership.photo ? ' has-image' : ''}" title="Foto específica neste time">▣<input type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label><button type="button" class="membership-remove" title="Tirar este vínculo">✕</button>`;
      $('.membership-position', row).value = membership.position || player.position || 'MF';
      root.appendChild(row);
    }
  }

  // Técnico: só os times dele (o resto pela busca).
  function renderCoachTeams(teamIds) {
    const root = $('#catalogCoachTeams');
    root.textContent = '';
    const ids = new Set(teamIds);
    const teams = catalog().teams.filter(team => ids.has(team.id));
    if (!teams.length) root.innerHTML = '<div class="catalog-empty">Sem time: use a busca abaixo para vincular.</div>';
    teams.forEach(appendCoachTeam);
  }
  function appendCoachTeam(team) {
    const root = $('#catalogCoachTeams');
    $('.catalog-empty', root)?.remove();
    if ($(`input[value="${team.id}"]`, root)) return;
    const label = document.createElement('label');
    label.className = 'catalog-check-row';
    label.innerHTML = `<input type="checkbox" value="${esc(team.id)}" checked hidden><span>${esc(team.name)}<br><small>${esc(countryName(team.placeId) || 'Outros')}</small></span><button type="button" class="membership-remove" title="Tirar">✕</button>`;
    root.appendChild(label);
  }
  // Busca de times do Banco para vincular (escudo, sigla, país).
  const teamSearch = (query, exclude = []) => window.PlacarCatalogApply.searchTeams(catalog(), query, 10)
    .filter(team => !exclude.includes(team.id))
    .map(team => ({ id: team.id, label: optionLabel(team), image: team.crest, meta: [team.abbr, team.type === 'national' ? 'Seleção' : 'Clube', countryName(team.placeId)].filter(Boolean).join(' · ') }));

  function fillPeople() {
    const c = catalog();
    setOptions($('[data-catalog-select="players"]'), c.players, 'Novo jogador', selected.players);
    const player = entity('players') || {};
    $('#catalogPlayerName').value = player.name || '';
    setOptions($('#catalogPlayerNationality'), countries(), 'Nacionalidade opcional', player.nationalityCountryId || '');
    $('#catalogPlayerNumber').value = player.number || '';
    $('#catalogPlayerPosition').value = player.position || 'MF';
    images.playerPhoto = player.photo || '';
    setPreview('#catalogPlayerPhotoPreview', images.playerPhoto);
    renderMemberships(player);
    setOptions($('[data-catalog-select="coaches"]'), c.coaches, 'Novo técnico', selected.coaches);
    const coach = entity('coaches') || {};
    $('#catalogCoachName').value = coach.name || '';
    setOptions($('#catalogCoachNationality'), countries(), 'Nacionalidade opcional', coach.nationalityCountryId || '');
    images.coachPhoto = coach.photo || '';
    setPreview('#catalogCoachPhotoPreview', images.coachPhoto);
    renderCoachTeams(coach.teamIds || []);
    markLoaded('players', 'coaches');
    if (peopleTree) peopleTree.render();
  }

  // Atualiza todos os formulários; só os de `reload` e os cuja ficha mudou perdem o que foi digitado.
  function refreshForms(reload = []) {
    const keepGames = !reload.includes('competitions') && editing.competition && loaded.competitions !== entityToken('competitions')
      && matchesEditor?.hasDraftFor(selected.competitions) ? matchesEditor.snapshot() : null;
    const kept = collections
      .filter(name => !reload.includes(name) && loaded[name] !== undefined && loaded[name] === entityToken(name))
      .map(name => [name, snapshotForm(name)]);
    renderSummary();
    if (tree) tree.render();
    fillCompetition(reload.includes('competitions') || !editing.competition);
    fillTeam();
    renderTracks();
    fillPeople();
    kept.forEach(([name, snapshot]) => restoreForm(name, snapshot));
    if (keepGames) matchesEditor.restore(keepGames);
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
    const teamLabel = team => `${optionLabel(team)} · ${team.type === 'national' ? 'seleção' : 'clube'}`;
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
    if (name === 'competitions') editing.competition = false;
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
    const track = (entity('teams') || {}).goalTrack;
    next.teams = next.teams.filter(value => value.id !== id);
    selected.teams = '';
    editing.team = false;
    persist(next, 'Time excluído. Jogos já carregados mantêm sua cópia.');
    if (track) window.PlacarTrackPanel.removeFile(track.id);
  }

  // Cadastro já existente: pelo ID do SofaScore em qualquer lugar; pelo nome, só no mesmo país (o Liverpool do
  // Uruguai não é o da Inglaterra).
  function existingTeam(name, sofascoreId) {
    if (sofascoreId) {
      const byId = window.PlacarCatalogApply.findTeamMatch(catalog(), { sofascoreId });
      if (byId) return byId;
    }
    const key = normalized(name);
    if (!key) return null;
    const same = catalog().teams.filter(team => (team.placeId || 'other') === editing.teamPlace && normalized(team.name) === key && (team.category || 'principal') === ($('#catalogTeamCategory').value || 'principal'));
    return same.length === 1 ? same[0] : null;
  }

  function saveTeam() {
    const nameVal = requireValue($('#catalogTeamName').value, 'o nome do time');
    const pIds = platformIds('catalogTeamId');
    let id = currentFormId('teams');
    let previous = entity('teams') || {};

    if (!selected.teams) {
      const match = existingTeam(nameVal, pIds.sofascore);
      if (match) {
        id = match.id;
        previous = match;
      }
    }

    const mergedExternalIds = { ...(previous.externalIds || {}) };
    if (pIds.sofascore) mergedExternalIds.sofascore = pIds.sofascore;

    const selectedRosterIds = checkedValues('#catalogTeamRoster .roster-member');
    const defaultStarterIds = checkedValues('#catalogTeamRoster .roster-starter').filter(playerId => selectedRosterIds.includes(playerId));
    if (defaultStarterIds.length > 11) throw new Error('Marque no máximo 11 titulares padrão.');
    const next = clone(catalog());
    const wasExistingTeam = Boolean(previous.id);
    const team = {
      id, name: nameVal,
      abbr: requireValue($('#catalogTeamAbbr').value, 'a sigla').slice(0, 8).toUpperCase(), city: clean($('#catalogTeamCity').value), stadium: clean($('#catalogTeamStadium').value), type: $('#catalogTeamType').value,
      placeId: previous.placeId || editing.teamPlace || 'other', category: $('#catalogTeamCategory').value || 'principal',
      crest: images.teamCrest || '', primary: $('#catalogTeamPrimary').value, secondary: $('#catalogTeamSecondary').value,
      textColor: $('#catalogTeamTextColor').value, formation: clean($('#catalogTeamFormation').value) || '4-3-3',
      ...(previous.baseTeamId ? { baseTeamId: previous.baseTeamId } : {}),
      flagShield: $('#catalogTeamFlagShield').checked, flagPosition: $('#catalogTeamFlagPosition').value, flagPositionX: Number($('#catalogTeamFlagX').value) || 0,
      playerIds: wasExistingTeam && !selected.teams
        ? [...new Set([...(previous.playerIds || []), ...selectedRosterIds])]
        : [...selectedRosterIds],
      defaultStarterIds: defaultStarterIds.length ? defaultStarterIds : (previous.defaultStarterIds || []),
      coachIds: checkedValues('#catalogTeamCoaches input').length ? checkedValues('#catalogTeamCoaches input') : (previous.coachIds || []),
      sourceProvider: previous.sourceProvider || '',
      sourceUrl: previous.sourceUrl || $('#catalogTeamImportUrl')?.value || '',
      externalId: previous.externalId || '',
      importedAt: previous.importedAt || 0,
      externalIds: mergedExternalIds,
      ...(previous.goalTrack ? { goalTrack: previous.goalTrack } : {})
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
    selected.teams = id;
    const target = editing.addToCompetition && next.competitions.find(item => item.id === editing.addToCompetition);
    if (target) {
      target.participantIds = [...new Set([...(target.participantIds || []), id])];
      editing.addToCompetition = '';
      editing.team = false;
      editing.competition = true;
      selected.competitions = target.id;
      persist(next, `${nameVal} salvo e incluído em ${target.name}.`);
      return;
    }
    persist(next, wasExistingTeam ? 'Time atualizado no banco.' : 'Time salvo no banco.');
  }

  // Formato e classificação da competição (editor próprio) e IDs nas plataformas.
  const standingsEditor = window.PlacarCatalogStandings ? window.PlacarCatalogStandings.create({
    getCatalog: () => catalog(),
    getMatchDraft: () => matchesEditor?.value(),
    getParticipants: () => checkedValues('#catalogCompetitionParticipants input')
  }) : null;
  // Mata-mata da competição (editor próprio).
  const knockoutEditor = window.PlacarCatalogKnockout ? window.PlacarCatalogKnockout.create({
    getGroupDraft: () => ({ ...standingsEditor?.value(), ...matchesEditor?.value() }),
    getCatalog: () => catalog(),
    getParticipants: () => checkedValues('#catalogCompetitionParticipants input')
  }) : null;
  const matchesEditor = window.PlacarCatalogMatches ? window.PlacarCatalogMatches.create({
    importContext: () => {
      const competition = entity('competitions'), season = formSeason();
      if (!season || !competition?.sofaSeason || !editionReadyForImport()) throw Error('Escolha e salve a edição do SofaScore antes de registrar os jogos.');
      return { competition, season, calendar: state().visual?.liveRounds?.[competition.id]?.calendar };
    },
    getSeason: formSeason,
    getCatalog: catalog,
    getParticipants: () => checkedValues('#catalogCompetitionParticipants input'),
    getStandings: () => standingsEditor?.value(),
    refreshStandings: () => standingsEditor?.render(),
    makeId: () => 'match_' + [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  }) : null;
  // Abas Formato e Grupos (editor didático sobre os rascunhos da Classificação e do Mata-mata).
  const formatEditor = window.PlacarCatalogFormat && standingsEditor && knockoutEditor ? window.PlacarCatalogFormat.create({
    standings: standingsEditor, knockout: knockoutEditor, matches: matchesEditor,
    getCatalog: () => catalog(), getCompetition: () => entity('competitions'),
    getParticipants: () => checkedValues('#catalogCompetitionParticipants input')
  }) : null;
  const platformIds = prefix => ({ sofascore: clean($(`#${prefix}Sofascore`).value) });
  const fillPlatformIds = (prefix, ids = {}) => { $(`#${prefix}Sofascore`).value = ids.sofascore || ''; };

  // Com "usar a versão da categoria": os participantes viram as variantes deles (criando as que faltam).
  function saveCompetition(value) {
    const apply = window.PlacarCatalogApply;
    if (!value.category || value.category === 'principal' || !$('#catalogCompetitionVariant').checked) return replaceEntity('competitions', value, 'Competição salva.');
    const next = clone(catalog());
    const index = next.competitions.findIndex(item => item.id === value.id);
    const result = apply.useCategoryTeams(next, { ...(index >= 0 ? next.competitions[index] : {}), ...value }, value.category);
    if (index >= 0) next.competitions[index] = result.competition;
    else next.competitions.push(result.competition);
    selected.competitions = value.id;
    return persist(next, `Competição salva: ${result.changed} times na categoria (${result.created} criados agora, com elenco vazio).`);
  }

  // ---- Jogador Roblox: só o nick; nome, foto do avatar e, se quiser, o time ----
  function renderRobloxTeams() {
    const select = $('#robloxTeam');
    if (!select) return;
    const teams = catalog().teams.slice().sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), 'pt-BR'));
    const token = JSON.stringify(teams.map(team => [team.id, optionLabel(team)]));
    if (select.dataset.token === token) return;
    select.dataset.token = token;
    setOptions(select, teams, 'Sem time por enquanto', select.value);
    const count = catalog().players.filter(window.PlacarCatalogApply.isRoblox).length;
    $('#robloxCount').textContent = count ? `${count} jogador(es) Roblox no Banco` : 'Nenhum jogador Roblox ainda';
  }
  function bindRoblox() {
    const status = (text, bad) => { $('#robloxStatus').textContent = text; $('#robloxStatus').style.color = bad ? 'var(--danger)' : ''; };
    const pull = async (nicks, options) => {
      status('Buscando no Roblox…');
      const reply = await (await fetch('/api/roblox/players', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nicks }) })).json();
      if (reply.error) throw new Error(reply.error);
      const next = clone(catalog());
      const result = window.PlacarCatalogApply.upsertRoblox(next, reply.players, options);
      const missing = reply.players.filter(item => !item.found).map(item => item.nick);
      const noPhoto = reply.players.filter(item => item.found && !item.photo).map(item => item.nick);
      const text = [result.created ? `${result.created} criado(s)` : '', result.updated ? `${result.updated} atualizado(s)` : '', missing.length ? `não achei: ${missing.join(', ')}` : '', noPhoto.length ? `sem imagem agora: ${noPhoto.join(', ')}` : ''].filter(Boolean).join(' · ');
      status(text, Boolean(missing.length || noPhoto.length));
      if (result.ids.length) {
        if (result.ids.length === 1) selected.players = result.ids[0];
        persist(next, `Roblox: ${text}.`);
        $('#robloxTeam').dataset.token = '';
      }
      return result;
    };
    const run = button => async work => { button.disabled = true; try { await work(); } catch (error) { status(error.message, true); } finally { button.disabled = false; } };
    $('#robloxPull').addEventListener('click', event => run(event.currentTarget)(async () => {
      const nicks = clean($('#robloxNicks').value);
      if (!nicks) throw new Error('Escreva o nick do Roblox.');
      const result = await pull(nicks, { display: $('#robloxDisplay').checked, teamId: $('#robloxTeam').value });
      if (result.ids.length) $('#robloxNicks').value = '';
    }));
    $('#robloxRefresh').addEventListener('click', event => run(event.currentTarget)(async () => {
      const list = catalog().players.filter(player => window.PlacarCatalogApply.isRoblox(player) && player.nick);
      if (!list.length) throw new Error('Nenhum jogador Roblox no Banco.');
      let updated = 0;
      for (let i = 0; i < list.length; i += 50) { updated += (await pull(list.slice(i, i + 50).map(player => player.nick).join(' '), {})).updated; await new Promise(resolve => setTimeout(resolve, 300)); }
      status(`${updated} imagem(ns) atualizada(s).`);
    }));
  }

  // ---- Categorias e variantes ----
  // Suspensões por cartão (regras em suspension-rules.js): regra pronta preenche os campos; mexer num campo vira "Do meu jeito".
  function suspensionValue() {
    const S = window.PlacarSuspension;
    if (!S || !$('#catalogSuspensionPreset')) return null;
    return S.normalizeSuspension({ preset: $('#catalogSuspensionPreset').value, limit: Number($('#catalogSuspensionLimit').value), red: $('#catalogSuspensionRed').checked, reset: $('#catalogSuspensionReset').value });
  }
  function explainSuspension() {
    const S = window.PlacarSuspension;
    const value = suspensionValue();
    if (!S || !value) return;
    const off = value.preset === 'off';
    ['#catalogSuspensionLimit', '#catalogSuspensionReset', '#catalogSuspensionRed'].forEach(id => { $(id).disabled = off; });
    $('#catalogSuspensionExplain').textContent = S.explain(value);
  }
  function fillSuspension(raw) {
    const S = window.PlacarSuspension;
    if (!S || !$('#catalogSuspensionPreset')) return;
    const preset = $('#catalogSuspensionPreset');
    if (!preset.options.length) {
      Object.entries(S.PRESETS).forEach(([key, item]) => preset.appendChild(new Option(item.label, key)));
      Object.entries(S.RESETS).forEach(([key, label]) => $('#catalogSuspensionReset').appendChild(new Option(label[0].toUpperCase() + label.slice(1).replace(/^Zeram /, 'Zeram '), key)));
      preset.addEventListener('change', () => {
        const item = S.PRESETS[preset.value];
        if (item && preset.value !== 'custom') { $('#catalogSuspensionLimit').value = String(item.limit); $('#catalogSuspensionRed').checked = item.red; $('#catalogSuspensionReset').value = item.reset; }
        explainSuspension();
      });
      ['#catalogSuspensionLimit', '#catalogSuspensionReset', '#catalogSuspensionRed'].forEach(id => $(id).addEventListener('change', () => { preset.value = 'custom'; explainSuspension(); }));
    }
    const value = S.normalizeSuspension(raw);
    preset.value = value.preset;
    $('#catalogSuspensionLimit').value = String(value.limit);
    $('#catalogSuspensionRed').checked = value.red;
    $('#catalogSuspensionReset').value = value.reset;
    explainSuspension();
  }

  function fillCategorySelects() {
    const list = window.PlacarCatalogApply.categories(catalog());
    const token = JSON.stringify(list);
    [['#catalogCompetitionCategory', true], ['#catalogTeamCategory', false], ['#catalogVariantCategory', false]].forEach(([selector, any]) => {
      const select = $(selector);
      if (select.dataset.token === token) return;
      const keep = select.value;
      select.dataset.token = token;
      select.replaceChildren(...(any ? [new Option('Qualquer', '')] : []), ...list.map(item => new Option(item.name, item.id)));
      if (list.some(item => item.id === keep)) select.value = keep;
    });
  }
  function renderCategories() {
    const root = $('#catalogCategoryList');
    const token = JSON.stringify([catalog().categories || [], catalog().teams.map(team => team.category), catalog().competitions.map(item => item.category)]);
    if (!root || root.dataset.token === token) return;
    root.dataset.token = token;
    root.textContent = '';
    window.PlacarCatalogApply.categories(catalog()).forEach(item => {
      const custom = (catalog().categories || []).some(entry => entry.id === item.id);
      const used = catalog().teams.filter(team => (team.category || 'principal') === item.id).length;
      const row = document.createElement('div');
      row.className = 'catalog-category';
      const name = document.createElement('b');
      name.textContent = item.name;
      const info = document.createElement('small');
      info.textContent = `${used} time(s)${custom ? '' : ' · fixa'}`;
      row.append(name, info);
      if (custom) {
        [['Renomear', 'rename'], ['Excluir', 'remove']].forEach(([label, action]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'button small ghost';
          button.textContent = label;
          button.dataset.categoryAction = action;
          button.dataset.categoryId = item.id;
          row.appendChild(button);
        });
      }
      root.appendChild(row);
    });
    fillCategorySelects();
  }
  function renderVariants(team) {
    const box = $('#catalogTeamVariants');
    box.hidden = !team.id;
    if (!team.id) return;
    const apply = window.PlacarCatalogApply;
    const chips = $('#catalogVariantChips');
    chips.textContent = '';
    apply.teamFamily(catalog(), team).forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `catalog-chip${item.id === team.id ? ' chosen' : ''}`;
      button.dataset.variantOpen = item.id;
      const span = document.createElement('span');
      span.textContent = `${apply.categoryName(catalog(), item.category)} · ${apply.rosterForTeam(catalog(), item).length} jogadores`;
      button.appendChild(span);
      chips.appendChild(button);
    });
    $('#catalogVariantRefresh').hidden = !team.baseTeamId;
  }
  function bindCategories() {
    const apply = window.PlacarCatalogApply;
    const same = (name, except = '') => apply.categories(catalog()).some(item => item.id !== except && normalized(item.name) === normalized(name));
    $('#catalogCategoryAdd').addEventListener('click', () => {
      const name = clean($('#catalogCategoryName').value).slice(0, 40);
      if (!name) return control.toast('Escreva o nome da categoria.', true);
      if (same(name)) return control.toast('Essa categoria já existe.', true);
      const next = clone(catalog());
      next.categories = [...(next.categories || []), { id: `cat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, name }];
      $('#catalogCategoryName').value = '';
      persist(next, `Categoria ${name} criada.`);
    });
    $('#catalogCategoryName').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); $('#catalogCategoryAdd').click(); } });
    $('#catalogCategoryList').addEventListener('click', event => {
      const button = event.target.closest('[data-category-action]');
      if (!button) return;
      const next = clone(catalog());
      const item = (next.categories || []).find(entry => entry.id === button.dataset.categoryId);
      if (!item) return;
      if (button.dataset.categoryAction === 'rename') {
        const name = clean(prompt('Novo nome da categoria:', item.name)).slice(0, 40);
        if (!name || name === item.name) return;
        if (same(name, item.id)) { control.toast('Essa categoria já existe.', true); return; }
        item.name = name;
        persist(next, 'Categoria renomeada.');
        return;
      }
      const uses = [next.teams.filter(team => team.category === item.id).length, next.competitions.filter(entry => entry.category === item.id).length];
      if (uses[0] || uses[1]) { control.toast(`${item.name} está em ${uses[0]} time(s) e ${uses[1]} competição(ões). Troque a categoria deles antes.`, true); return; }
      if (!confirm(`Excluir a categoria ${item.name}?`)) return;
      next.categories = next.categories.filter(entry => entry.id !== item.id);
      persist(next, 'Categoria excluída.');
    });
    $('#catalogVariantCreate').addEventListener('click', () => {
      const team = entity('teams');
      if (!team) return;
      const category = $('#catalogVariantCategory').value;
      const next = clone(catalog());
      const exists = apply.variantOf(next, team, category);
      const variant = apply.createVariant(next, team.id, category, { roster: $('#catalogVariantRoster').checked });
      if (!variant) return;
      selected.teams = variant.id;
      if (exists) { refreshForms(['teams']); control.toast('Essa versão já existia: aberta.'); return; }
      persist(next, `${apply.teamLabel(next, variant)} criado.`);
      setTimeout(() => refreshForms(['teams']), 80);
    });
    $('#catalogVariantChips').addEventListener('click', event => {
      const button = event.target.closest('[data-variant-open]');
      if (!button) return;
      selected.teams = button.dataset.variantOpen;
      refreshForms(['teams']);
    });
    $('#catalogVariantRefresh').addEventListener('click', () => {
      const team = entity('teams');
      const next = clone(catalog());
      if (!team || !apply.refreshVariant(next, team.id)) return;
      persist(next, 'Identidade igual à do time de origem de novo (o elenco não muda).');
      setTimeout(() => refreshForms(['teams']), 80);
    });
  }

  function save(name) {
    try {
      if (name === 'competitions') {
        return saveCompetition({
          ...entity('competitions'),
          id: currentFormId(name), name: requireValue($('#catalogCompetitionName').value, 'o nome da competição'), logo: images.competitionLogo || '',
          placeId: entity('competitions')?.placeId || editing.competitionPlace,
          participantType: $('#catalogCompetitionParticipantType').value, category: $('#catalogCompetitionCategory').value, playersPerSide: Number($('#catalogCompetitionPerSide').value),
          ...(Number($('#catalogCompetitionHalves')?.value) === 1 ? { halves: 1 } : {}),
          ...((() => { const hm = Math.floor(Number($('#catalogCompetitionHalfMinutes')?.value)); return hm >= 1 && hm <= 60 && hm !== 45 ? { halfMinutes: hm } : {}; })()),
          ...((() => { const em = Math.floor(Number($('#catalogCompetitionExtraMinutes')?.value)); return em >= 1 && em <= 60 && em !== 15 ? { extraMinutes: em } : {}; })()),
          ...(['none', 'penalties', 'extra_penalties', 'extra'].includes($('#catalogCompetitionTiebreak')?.value) ? { tiebreakMode: $('#catalogCompetitionTiebreak').value } : {}),
          ...(suspensionValue() ? { suspension: suspensionValue() } : {}),
          participantIds: checkedValues('#catalogCompetitionParticipants input'),
          sourceUrl: entity('competitions')?.sourceUrl || '',
          ...(standingsEditor ? standingsEditor.value() : {}), ...(knockoutEditor && !entity('competitions')?.sofaCupEnabled ? knockoutEditor.value() : {}),
          ...(matchesEditor ? matchesEditor.forSave(entity('competitions')) : {}),
          externalIds: { ...entity('competitions')?.externalIds, sofascore: formTournament() }, sofaSeason: formSeason()
        });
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
          externalId: entity('players')?.externalId || '', importedAt: entity('players')?.importedAt || 0,
          ...(entity('players')?.nick ? { nick: entity('players').nick } : {})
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

  // Árvore → editores.
  function openCompetition(id, placeId = '') {
    selected.competitions = id;
    editing.competition = true;
    editing.team = false;
    if (placeId) editing.competitionPlace = placeId;
    refreshForms(['competitions', 'teams']);
    editorRoot('competitions').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function openTeam(id, placeId = '', type = 'club') {
    selected.teams = id;
    editing.team = true;
    editing.competition = Boolean(editing.addToCompetition);
    if (placeId) editing.teamPlace = placeId;
    editing.teamType = type;
    resetTeamImport();
    refreshForms(['teams']);
    editorRoot('teams').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  let peopleTree = null;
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
    tree = window.PlacarCatalogTree.create({
      getCatalog: () => catalog(), clone, optimizedImage, persist,
      toast: (message, error) => control.toast(message, error),
      onPlaceChange: () => { editing.competition = false; editing.team = false; editing.addToCompetition = ''; refreshForms(['competitions', 'teams']); },
      onOpenCompetition: id => openCompetition(id),
      onNewCompetition: placeId => openCompetition('', placeId),
      onOpenTeam: id => { editing.addToCompetition = ''; openTeam(id); },
      onNewTeam: (placeId, type) => { editing.addToCompetition = ''; openTeam('', placeId, type); }
    });
    tree.bind();
    // Resumo e campo da ficha do time (catalog-team-view.js); páginas sem o módulo seguem como antes.
    teamView = window.PlacarTeamView ? window.PlacarTeamView.create({ toast: (message, error) => control.toast(message, error) }) : null;
    if (teamView) teamView.bind();
    // Jogadores e técnicos: árvore e busca à esquerda; clicar abre a ficha.
    peopleTree = window.PlacarPeopleTree.create({
      getCatalog: () => catalog(),
      getSelected: kind => selected[kind] || '',
      onPick: (kind, id) => { selected[kind] = id; refreshForms([kind]); },
      onNew: kind => newEntity(kind)
    });
    peopleTree.bind();
    const P = window.PlacarPeopleTree;
    P.picker({ input: $('#catalogTeamAddPlayerSearch'), empty: 'Nenhum atleta encontrado.',
      search: query => {
        const select = $('#catalogTeamAddPlayerSelect');
        const available = new Set([...select.options].map(option => option.value).filter(Boolean));
        const free = new Set(P.freePeople(catalog(), 'players').map(player => player.id));
        const list = String(query || '').trim()
          ? P.searchPeople(catalog(), 'players', query, '').filter(player => available.has(player.id))
          : catalog().players.filter(player => free.has(player.id) && available.has(player.id)).slice(0, 30);
        return list.slice(0, /^roblox$/i.test(String(query || '').trim()) ? 300 : 30).map(player => {
          const team = P.firstTeamOf(catalog(), 'players', player);
          return { id: player.id, label: player.name, image: player.photo, meta: [window.PlacarCatalogApply.isRoblox(player) ? 'Roblox' : '', team ? team.name : 'Sem clube', countryName(player.nationalityCountryId), player.position].filter(Boolean).join(' · ') };
        });
      },
      onPick: id => { const select = $('#catalogTeamAddPlayerSelect'); select.value = id; $('#catalogTeamAddPlayerBtn').click(); } });
    P.picker({ input: $('#catalogPlayerLinkSearch'), empty: 'Nenhum time encontrado.',
      search: query => teamSearch(query, $$('#catalogPlayerMemberships .catalog-membership-row').map(row => row.dataset.teamId)),
      onPick: id => {
        const team = byId('teams', id);
        if (!team) return;
        // Um clube e uma seleção por vez: o novo do mesmo tipo troca o anterior (transferência).
        $$('#catalogPlayerMemberships .catalog-membership-row').forEach(row => {
          const other = byId('teams', row.dataset.teamId);
          if (other && window.PlacarCatalogApply.sameSlot(other, team)) { row.remove(); control.toast(`${other.name} trocado por ${team.name}. Salve para confirmar.`); }
        });
        appendMembershipRow(team, {}, entity('players') || {});
      } });
    P.picker({ input: $('#catalogCoachLinkSearch'), empty: 'Nenhum time encontrado.',
      search: query => teamSearch(query, checkedValues('#catalogCoachTeams input')),
      onPick: id => { const team = byId('teams', id); if (team) appendCoachTeam(team); } });
    ['#catalogPlayerMemberships', '#catalogCoachTeams'].forEach(selector => $(selector).addEventListener('click', event => {
      const remove = event.target.closest('.membership-remove');
      if (!remove) return;
      event.preventDefault();
      remove.closest('.catalog-membership-row, .catalog-check-row').remove();
    }));
    bindCategories();
    bindRoblox();
    $('#catalogCompetitionClose').addEventListener('click', () => { editing.competition = false; refreshForms(['competitions']); });
    $('#catalogTeamClose').addEventListener('click', () => { editing.team = false; editing.addToCompetition = ''; refreshForms(['teams']); });
    $('#catalogCompetitionTeamSearch').addEventListener('input', filterCompetitionTeams);
    ['#catalogCompetitionParticipantType', '#catalogCompetitionCategory', '#catalogCompetitionOutside'].forEach(selector => $(selector).addEventListener('change', () => {
      renderCompetitionCandidates(checkedValues('#catalogCompetitionParticipants input'));
      if (standingsEditor) standingsEditor.render();
      if (knockoutEditor) knockoutEditor.render();
    }));
    $('#catalogCompetitionCopyFrom').addEventListener('change', event => {
      const source = byId('competitions', event.target.value);
      if (!source) return;
      renderCompetitionCandidates([...new Set([...checkedValues('#catalogCompetitionParticipants input'), ...(source.participantIds || [])])]);
      if (standingsEditor) standingsEditor.render();
      if (knockoutEditor) knockoutEditor.render();
      event.target.value = '';
      control.toast(`Times de ${source.name} marcados. Tire ou acrescente à mão e salve.`);
    });
    // Estádio e cidade dos participantes que vieram do SofaScore (só preenche o que está vazio). Roda pelo botão e
    // sozinho depois de cada importação da competição (edição antiga e chave não abrem a página de cada time).
    async function fillVenues(competitionId, after = '') {
      const button = $('#catalogCompetitionVenues');
      const status = $('#catalogCompetitionImportStatus');
      const say = text => { if (selected.competitions === competitionId) status.textContent = [after, text].filter(Boolean).join(' · '); };
      const competition = (catalog().competitions || []).find(item => item.id === competitionId);
      if (!competition) { if (!after) control.toast('Salve a competição primeiro.', true); return; }
      const teams = (catalog().teams || []).filter(team => (competition.participantIds || []).includes(team.id));
      const ids = [...new Set(teams.filter(team => !team.stadium || !team.city).map(team => String((team.externalIds || {}).sofascore || '')).filter(id => /^\d{1,12}$/.test(id)))].slice(0, 400);
      if (!ids.length) { if (!after) say(teams.length ? 'Todos os times já têm estádio e cidade (ou não vieram do SofaScore).' : 'A competição ainda não tem times.'); return; }
      button.disabled = true;
      say('Buscando estádios e cidades…');
      try {
        const data = await runImport('venues', '', job => say(job.total ? `Buscando estádios… ${job.done} de ${job.total}` : 'Buscando estádios e cidades…'), ids.join(','));
        const { catalog: next, changed } = window.PlacarCatalogApply.applyVenues(catalog(), data.venues);
        say(`${changed} time(s) com estádio e cidade.`);
        if (changed) persist(next, after ? '' : `${changed} time(s) com estádio e cidade.`);
      } catch (error) {
        say(`Estádios: ${error.message}`);
        if (!after) control.toast(error.message, true);
      } finally {
        button.disabled = false;
      }
    }
    $('#catalogCompetitionVenues').addEventListener('click', () => fillVenues(selected.competitions));
    $('#catalogCompetitionImport').addEventListener('click', async () => {
      const button = $('#catalogCompetitionImport');
      const status = $('#catalogCompetitionImportStatus');
      const id = window.PlacarSofaScoreImport.tournamentIdFromLink($('#catalogCompetitionIdSofascore').value);
      if (!selected.competitions) return control.toast('Salve a competição antes de importar os times.', true);
      if (!id) return control.toast('Preencha o ID no SofaScore da competição (em "IDs nas plataformas") ou cole o link dela ali.', true);
      if (!editionReadyForImport()) return;
      const target = competitionImportTarget();
      button.disabled = true;
      status.textContent = 'Pedindo ao alimentador do Windows…';
      try {
        const data = await runImport('competition', id, job => {
          if (target.current()) status.textContent = job.total ? `Importando… ${job.done} de ${job.total}${job.message ? ` · ${job.message}` : ''}` : job.message || 'Buscando no SofaScore…';
        }, '', target.seasonId);
        if (!target.current()) return;
        const { catalog: next, summary } = window.PlacarCatalogApply.importCompetition(catalog(), target.competitionId, data);
        status.textContent = `${summary.teams} time(s) importado(s): ${summary.created} novo(s), ${summary.players} jogador(es).`;
        persist(next, `${data.name}: ${summary.teams} times importados.`);
        fillVenues(target.competitionId, status.textContent);
      } catch (error) {
        if (!target.current()) return;
        status.textContent = error.message;
        control.toast(error.message, true);
      } finally {
        if (target.current()) button.disabled = false;
      }
    });
    // Seção do SofaScore: link/ID direto ou busca pelo nome (pelo alimentador); importar salva a competição junto.
    const sofaStatus = text => { $('#catalogCompetitionSofaStatus').textContent = text; };
    const chooseSofa = choice => {
      sofaChoice = choice;
      setTournament(String(choice.id));
      $$('#catalogCompetitionSofaResults .source-result').forEach(button => button.classList.toggle('chosen', button.dataset.sofaId === String(choice.id)));
      sofaStatus(choice.name ? `Escolhida: ${choice.name}${choice.country ? ` (${choice.country})` : ''} · ID ${choice.id}` : `Competição selecionada · ID ${choice.id}`);
    };
    $('#catalogCompetitionSeasonSearch').addEventListener('click', searchCompetitionSeasons);
    $('#catalogCompetitionSeason').addEventListener('change', event => {
      invalidateSeasonRequests();
      const auto = $('#catalogCompetitionSeasonAuto');
      auto.disabled = !event.target.value;
      auto.checked = Boolean(event.target.value);
      $('#catalogCompetitionRecordMatches').disabled = !event.target.value;
      $('#catalogCompetitionRecordMatches').checked = false;
      $('#catalogCompetitionSeasonStatus').textContent = 'Clique em Salvar competição para confirmar a edição.';
    });
    $('#catalogCompetitionIdSofascore').addEventListener('input', event => setTournament(tournamentId(event.target.value)));
    $('#catalogCompetitionSofaQuery').addEventListener('input', event => {
      sofaSearchRequest += 1;
      $('#catalogCompetitionSofaResults').hidden = true;
      const id = tournamentId(event.target.value);
      if (id || !event.target.value.trim()) {
        sofaChoice = null;
        setTournament(id);
        sofaStatus(id ? `Competição selecionada · ID ${id}` : '');
      }
    });
    const sofaLogo = id => `https://img.sofascore.com/api/v1/unique-tournament/${id}/image`;
    $('#catalogCompetitionSofaSearch').addEventListener('click', async () => {
      const request = ++sofaSearchRequest;
      const text = $('#catalogCompetitionSofaQuery').value.trim();
      const box = $('#catalogCompetitionSofaResults');
      const direct = window.PlacarSofaScoreImport.tournamentIdFromLink(text);
      if (direct) { box.hidden = true; return chooseSofa({ id: direct, name: '', country: '' }); }
      if (text.length < 2) return control.toast('Digite o nome, o ID ou cole o link da competição.', true);
      sofaStatus('Buscando no SofaScore (alimentador do Windows)…');
      try {
        const data = await runImport('search', '', null, text);
        if (request !== sofaSearchRequest || !editing.competition) return;
        const results = (data && data.results) || [];
        box.textContent = '';
        if (!results.length) { box.hidden = true; return sofaStatus('Nada encontrado no SofaScore com esse nome.'); }
        results.forEach(item => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'source-result';
          button.dataset.sofaId = item.id;
          button.innerHTML = `<img src="${esc(sofaLogo(item.id))}" alt=""><span><b>${esc(item.name)}</b><small>${esc([item.country, item.gender === 'F' ? 'Feminino' : '', `ID ${item.id}`].filter(Boolean).join(' · '))}</small></span>`;
          button.addEventListener('click', () => chooseSofa(item));
          box.appendChild(button);
        });
        box.hidden = false;
        sofaStatus('Escolha a competição na lista.');
      } catch (error) { if (request === sofaSearchRequest) { sofaStatus(error.message); control.toast(error.message, true); } }
    });
    $('#catalogCompetitionSofaQuery').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); $('#catalogCompetitionSofaSearch').click(); } });
    $('#catalogCompetitionSofaImport').addEventListener('click', async () => {
      const id = window.PlacarSofaScoreImport.tournamentIdFromLink($('#catalogCompetitionIdSofascore').value || $('#catalogCompetitionSofaQuery').value);
      if (!id) return control.toast('Escolha a competição (busca, ID ou link) antes de importar.', true);
      const basics = $('#catalogSofaBasics').checked;
      const wantTeams = $('#catalogSofaTeams').checked;
      const wantCup = $('#catalogSofaCup').checked;
      if (!basics && !wantTeams && !wantCup) return control.toast('Marque o que trazer do SofaScore.', true);
      setTournament(id);
      if (!editionReadyForImport()) return;
      const button = $('#catalogCompetitionSofaImport');
      let target;
      try {
        // Sem salvar antes: usa o nome escolhido (ou um provisório) e salva já com o ID do SofaScore.
        if (!$('#catalogCompetitionName').value.trim()) $('#catalogCompetitionName').value = (sofaChoice && sofaChoice.name) || `Competição ${id}`;
        if (basics && !images.competitionLogo) { images.competitionLogo = sofaLogo(id); setPreview('#catalogCompetitionLogoPreview', images.competitionLogo); }
        if (!selected.competitions || basics) {
          save('competitions');
          fillCompetitionSource(entity('competitions') || {});
        }
        if (!selected.competitions) throw new Error('Não deu para salvar a competição.');
        target = competitionImportTarget();
        button.disabled = true;
        const parts = [];
        if (wantTeams) {
          sofaStatus('Importando os times…');
          const data = await runImport('competition', id, job => {
            if (target.current()) sofaStatus(job.total ? `Times: ${job.done} de ${job.total}${job.message ? ` · ${job.message}` : ''}` : job.message || 'Buscando no SofaScore…');
          }, '', target.seasonId);
          if (!target.current()) return;
          const { catalog: next, summary } = window.PlacarCatalogApply.importCompetition(catalog(), target.competitionId, data);
          const item = next.competitions.find(competition => competition.id === target.competitionId);
          if (item && basics) { item.name = data.name || item.name; item.logo = item.logo || sofaLogo(id); }
          persist(next, `${data.name}: ${summary.teams} times importados.`);
          parts.push(`${summary.teams} times (${summary.created} novos, ${summary.players} jogadores)`);
          // Com a chave junto, a busca dos estádios vem depois dela (uma vez só).
          if (!wantCup) setTimeout(() => fillVenues(target.competitionId, 'Times importados'), 0);
        }
        if (wantCup) {
          sofaStatus('Importando a chave…');
          refreshForms();
          $('#catalogKnockoutImport').click();
          parts.push('a chave (veja o andamento no Mata-mata)');
        }
        if (basics) parts.unshift('nome e logo');
        sofaStatus(`✓ Importado do SofaScore: ${parts.join(', ')}.`);
        refreshForms();
      } catch (error) { if (!target || target.current()) { sofaStatus(error.message); control.toast(error.message, true); } }
      finally { if (!target || target.current()) button.disabled = false; }
    });
    // Importar chave: fases e confrontos do SofaScore no mata-mata; os times que faltam nascem sem elenco.
    $('#catalogKnockoutImport').addEventListener('click', async () => {
      const button = $('#catalogKnockoutImport');
      const status = $('#catalogKnockoutImportStatus');
      const id = window.PlacarSofaScoreImport.tournamentIdFromLink($('#catalogCompetitionIdSofascore').value);
      if (!selected.competitions) return control.toast('Salve a competição antes de importar a chave.', true);
      if (!id) return control.toast('Preencha o ID no SofaScore da competição (em "IDs nas plataformas") ou cole o link dela ali.', true);
      if (!editionReadyForImport()) return;
      const target = competitionImportTarget();
      button.disabled = true;
      status.textContent = 'Pedindo ao alimentador do Windows…';
      try {
        const cup = await runImport('cuptree', id, job => {
          if (target.current()) status.textContent = job.total ? `Lendo os jogos da chave… ${job.done} de ${job.total}` : job.message || 'Buscando no SofaScore…';
        }, '', target.seasonId);
        if (!target.current()) return;
        const { catalog: next, created } = window.PlacarCatalogApply.addCupTeams(catalog(), target.competitionId, cup);
        const competition = next.competitions.find(item => item.id === target.competitionId);
        competition.knockout = { ...window.PlacarCupFeed.mergeCupTree(next, competition, cup).knockout, seeding: 'manual' };
        competition.externalIds = { ...(competition.externalIds || {}), sofascore: id };
        const ties = cup.phases.reduce((sum, phase) => sum + phase.ties.filter(tie => tie.home && tie.away).length, 0);
        const names = { r64: '32 avos', r32: '16 avos', r16: 'oitavas', qf: 'quartas', sf: 'semifinal', final: 'final' };
        status.textContent = `Chave importada: ${cup.phases.map(phase => names[phase.key]).join(', ')} · ${ties} confronto(s) · ${created} time(s) novo(s).`;
        if (knockoutEditor) knockoutEditor.load(competition);
        persist(next, `${competition.name}: chave importada do SofaScore.`);
        fillVenues(target.competitionId, 'Chave importada');
      } catch (error) {
        if (!target.current()) return;
        status.textContent = error.message;
        control.toast(error.message, true);
      } finally {
        if (target.current()) button.disabled = false;
      }
    });
    $('#catalogCompetitionNewTeam').addEventListener('click', () => {
      if (!selected.competitions) return control.toast('Salve a competição antes de criar um time nela.', true);
      editing.addToCompetition = selected.competitions;
      openTeam('', editing.competitionPlace, $('#catalogCompetitionParticipantType').value === 'national' ? 'national' : 'club');
    });
    $('#catalogCompetitionParticipants').addEventListener('change', updateCompetitionHint);
    $$('[data-catalog-save]').forEach(button => button.addEventListener('click', () => save(button.dataset.catalogSave)));
    if (matchesEditor) matchesEditor.bind();
    if (standingsEditor) {
      standingsEditor.bind();
      // Participantes marcados mudam a lista de times que podem entrar na tabela.
      $('#catalogCompetitionParticipants').addEventListener('change', () => standingsEditor.render());
    }
    if (formatEditor) {
      formatEditor.bind();
      $('#catalogCompetitionParticipants').addEventListener('change', () => formatEditor.render());
    }
    if (knockoutEditor) {
      knockoutEditor.bind();
      $('#catalogCompetitionParticipants').addEventListener('change', () => knockoutEditor.render());
    }
    $$('[data-catalog-delete]').forEach(button => button.addEventListener('click', () => removeEntity(button.dataset.catalogDelete)));
    bindImage('#catalogCompetitionLogo', '#catalogCompetitionLogoPreview', 'competitionLogo', '#catalogCompetitionLogoClear');
    bindImage('#catalogTeamCrest', '#catalogTeamCrestPreview', 'teamCrest', '#catalogTeamCrestClear');
    ['#catalogTeamFlagShield', '#catalogTeamFlagPosition', '#catalogTeamFlagX', '#catalogTeamCrest', '#catalogTeamName', '#catalogTeamType'].forEach(selector => {
      $(selector).addEventListener(selector === '#catalogTeamFlagX' || selector === '#catalogTeamName' ? 'input' : 'change', renderShieldPreview);
    });
    $('#catalogTeamCrestClear').addEventListener('click', () => setTimeout(renderShieldPreview, 0));
    bindImage('#catalogPlayerPhoto', '#catalogPlayerPhotoPreview', 'playerPhoto', '#catalogPlayerPhotoClear');
    bindImage('#catalogCoachPhoto', '#catalogCoachPhotoPreview', 'coachPhoto', '#catalogCoachPhotoClear');
    bindTracks();
    $('#catalogTeamImportPull').addEventListener('click', pullTeamImport);
    $('#catalogTeamImportUrl').addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      pullTeamImport();
    });
    $('#catalogPlayerMemberships').addEventListener('change', async event => {
      if (event.target.classList.contains('membership-enabled') && event.target.checked) {
        const row = event.target.closest('.catalog-membership-row');
        const team = byId('teams', row.dataset.teamId);
        $$('#catalogPlayerMemberships .catalog-membership-row').forEach(otherRow => {
          if (otherRow === row) return;
          const otherTeam = byId('teams', otherRow.dataset.teamId);
          if (window.PlacarCatalogApply.sameSlot(team, otherTeam)) {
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
    $('#catalogRosterCleanOpen').addEventListener('click', () => {
      const team = entity('teams');
      if (team) openRosterClean(team);
    });
    $('#catalogRosterPhotos').addEventListener('click', () => {
      const team = entity('teams');
      if (!team) return;
      const { catalog: next, count } = window.PlacarCatalogApply.fillSofaPhotos(catalog(), team.id);
      if (!count) return control.toast(`Ninguém de ${team.name} ficou sem foto (só quem veio do SofaScore ganha foto).`);
      persist(next, `${count} foto(s) do SofaScore em ${team.name}. Nos jogos já preparados, escolha o time de novo para levar as fotos.`);
    });
    $('#catalogRosterCleanCancel').addEventListener('click', () => { $('#catalogRosterClean').hidden = true; });
    $('#catalogRosterCleanList').addEventListener('change', updateRosterCleanCount);
    $$('[data-clean-mark]').forEach(button => button.addEventListener('click', () => {
      const rule = button.dataset.cleanMark;
      const marked = new Set(['noNumber', 'dupNumber'].includes(rule) ? window.PlacarCatalogApply.cleanRosterMarks(catalog(), entity('teams'), rule) : []);
      $$('#catalogRosterCleanList [data-clean-keep]').forEach(input => {
        if (rule === 'all' || rule === 'none') input.checked = rule === 'all';
        else if (marked.has(input.dataset.cleanKeep)) input.checked = false;
      });
      updateRosterCleanCount();
    }));
    $('#catalogRosterCleanApply').addEventListener('click', () => {
      const team = entity('teams');
      const ids = $$('#catalogRosterCleanList [data-clean-keep]').filter(input => !input.checked).map(input => input.dataset.cleanKeep);
      if (!team || !ids.length) return;
      if (!window.confirm(`Remover ${ids.length} do elenco de ${team.name}? Quem não estiver em outro time sai também do Banco.`)) return;
      $('#catalogRosterClean').hidden = true;
      persist(window.PlacarCatalogApply.cleanRoster(catalog(), team.id, ids), `${ids.length} removido(s) do elenco de ${team.name}.`);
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
        .map(m => catalog().teams.find(t => t.id === m.teamId && t.type !== 'national' && window.PlacarCatalogApply.sameSlot(t, entity('teams') || {})))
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
      const sofascoreId = $('#catalogTeamIdSofascore')?.value;
      const match = existingTeam(name, sofascoreId);
      const saveBtn = $('#catalogTeamSaveBtn') || $('[data-catalog-save="teams"]');
      if (saveBtn) {
        saveBtn.textContent = match ? 'Atualizar time' : 'Salvar time';
      }
    };
    $('#catalogTeamName')?.addEventListener('input', checkTeamMatchLive);
    $('#catalogTeamIdSofascore')?.addEventListener('input', checkTeamMatchLive);
  }

  function render(force = false) {
    if (!initialized || !state()) return;
    renderCategories();
    renderRobloxTeams();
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
