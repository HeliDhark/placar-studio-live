(function () {
  'use strict';

  const statuses = { pending: 'Agendado', finished: 'Encerrado', notPlayed: 'Não realizado' };
  const copy = value => JSON.parse(JSON.stringify(value));
  const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

  function validateMatch(game, matches, participants, groups) {
    if (!groups.includes(game.groupId)) throw Error('Escolha um grupo atual da competição.');
    if (!integer(game.round, 1, 1000)) throw Error('Informe uma rodada de 1 a 1.000.');
    if (!participants.includes(game.homeId) || !participants.includes(game.awayId)) throw Error('Escolha mandante e visitante entre os participantes da competição.');
    if (game.homeId === game.awayId) throw Error('Escolha times diferentes para mandante e visitante.');
    if (!Object.hasOwn(statuses, game.status)) throw Error('Escolha a situação da partida.');
    if (game.status === 'finished' && ![game.homeScore, game.awayScore].every(score => integer(score, 0, 99))) throw Error('Informe os dois placares com números inteiros de 0 a 99.');
    if (!integer(game.startAt, 0, 253402300799)) throw Error('Confira a data e a hora da partida.');
    const conflict = matches.some(other => other.id !== game.id && other.round === game.round
      && [other.homeId, other.awayId].some(id => id === game.homeId || id === game.awayId));
    if (conflict) throw Error('Um dos times já joga nesta rodada.');
  }

  function generateSchedule(participants, groupId, returnLeg, makeId, existing) {
    if (existing.some(game => game.groupId === groupId)) throw Error('Este grupo já tem partidas. A geração exige um grupo sem jogos.');
    const teams = [...new Set(participants)];
    if (teams.length < 2) throw Error('Inclua pelo menos dois times na competição ou na tabela do grupo.');
    if (existing.length + teams.length * (teams.length - 1) * (returnLeg ? 1 : 0.5) > 1000) throw Error('A competição comporta até 1.000 partidas.');
    if (teams.length % 2) teams.push(null);
    const rounds = teams.length - 1;
    const games = [];
    for (let round = 1; round <= rounds; round++) {
      for (let i = 0; i < teams.length / 2; i++) {
        let homeId = teams[i], awayId = teams[teams.length - 1 - i];
        if (!homeId || !awayId) continue;
        if (i === 0 && round % 2 === 0) [homeId, awayId] = [awayId, homeId];
        games.push({ id: makeId(), groupId, round, homeId, awayId, status: 'pending', startAt: 0, homeScore: null, awayScore: null, source: 'manual', eventId: '' });
      }
      teams.splice(1, 0, teams.pop());
    }
    const generated = returnLeg ? games.concat(games.map(game => ({ ...game, id: makeId(), round: game.round + rounds, homeId: game.awayId, awayId: game.homeId }))) : games;
    for (const game of generated) validateMatch(game, existing, participants, [groupId]);
    return generated;
  }

  function draftOf(competition = {}) {
    return { matches: copy(competition.matches || []), tableMode: competition.tableMode === 'matches' ? 'matches' : 'manual' };
  }

  function registerCalendar(existing, calendar, season, catalog, competition, feed) {
    if (!season || !calendar || calendar.tournamentId !== season.tournamentId || calendar.seasonId !== season.id)
      throw Error('Atualize o calendário da edição escolhida em Ao vivo → Jogos → Atualizar agora.');
    if (existing.some(m => m.seasonId && (m.seasonId !== season.id || m.tournamentId !== season.tournamentId)))
      throw Error('Este histórico já contém jogos registrados de outra edição. Use um cadastro separado para manter as classificações independentes.');
    const edition = { seasonId: season.id, tournamentId: season.tournamentId };
    const matches = copy(existing), participants = competition.participantIds;
    const clubs = { teams: catalog.teams.filter(t => participants.includes(t.id)) };
    const keys = (competition.format?.groups || []).map(g => g.id);
    const groupFor = feed.matchGroupResolver({ matches }, keys, competition.standings || {});
    const counts = { novos: 0, vinculados: 0, atualizados: 0, existentes: 0, preservados: 0 };
    const issues = new Map();
    const skip = reason => issues.set(reason, (issues.get(reason) || 0) + 1);
    for (const event of calendar.games) {
      const { eventId, round, startAt } = event;
      const side = key => {
        const externalId = event[key + 'ExternalId'];
        if (externalId && clubs.teams.filter(t => String(t.externalIds?.sofascore) === String(externalId)).length > 1) return '';
        return feed.matchFeedTeam(clubs, { externalId, name: event[key + 'Name'] })?.teamId;
      };
      const homeId = side('home'), awayId = side('away');
      if (!homeId || !awayId) { skip('time sem vínculo entre os participantes'); continue; }
      let row = matches.find(g => g.eventId === eventId);
      if (row && (row.homeId !== homeId || row.awayId !== awayId)) { skip('mando divergente'); continue; }
      if (!row) {
        const candidates = matches.filter(g => !g.eventId && g.homeId === homeId && g.awayId === awayId &&
          (g.round === round || (startAt && g.startAt && new Date(g.startAt * 1000).toDateString() === new Date(startAt * 1000).toDateString())));
        if (candidates.length > 1) { skip('confronto ambíguo'); continue; }
        row = candidates[0];
      }
      const groupId = row?.groupId || (keys.length ? groupFor(homeId, awayId, eventId, round) : 'main');
      if (!groupId) { skip('grupo indefinido'); continue; }
      const status = event.status === 'finished' ? 'finished' : ['cancelled','postponed'].includes(event.status) ? 'notPlayed' : 'pending';
      if (status === 'finished' && ![event.homeScore,event.awayScore].every(n => integer(n,0,99))) { skip('placar incompleto'); continue; }
      const score = { status, homeScore: status === 'finished' ? event.homeScore : null, awayScore: status === 'finished' ? event.awayScore : null };
      if (row) {
        const linked = !row.eventId;
        Object.assign(row, edition, { eventId });
        if (row.source !== 'sofascore' && row.status !== 'pending') {
          counts[linked ? 'vinculados' : 'existentes']++;
          if (row.status !== status || row.homeScore !== score.homeScore || row.awayScore !== score.awayScore) counts.preservados++;
          continue;
        }
        const old = JSON.stringify(row);
        if (row.source === 'sofascore' || status !== 'pending') {
          Object.assign(row, score);
          if (status === 'finished') row.source = 'sofascore';
        }
        if (row.source === 'sofascore' || !row.startAt) row.startAt = startAt;
        counts[linked ? 'vinculados' : old === JSON.stringify(row) ? 'existentes' : 'atualizados']++;
        continue;
      }
      const item = { id: 'sofa_' + eventId, source: 'sofascore', ...edition, eventId, groupId, round, homeId, awayId, startAt, ...score };
      if (matches.length >= 1000 || matches.some(g => g.id === item.id)) { skip('limite ou identificador em uso'); continue; }
      try { validateMatch(item, matches, participants, keys.length ? keys : ['main']); }
      catch (error) { skip(error.message); continue; }
      matches.push(item);
      counts.novos++;
    }
    return { matches, counts, issues };
  }

  function mergeMatchDraft(base, local, latest) {
    const byId = games => new Map(games.map(game => [game.id, game]));
    const original = byId(base.matches), draft = byId(local.matches), merged = byId(latest.matches);
    const equal = (a, b) => a === b || (a && b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => a[key] === b[key]));
    for (const id of new Set([...original.keys(), ...draft.keys()])) {
      const before = original.get(id), after = draft.get(id), current = merged.get(id);
      if (equal(before, after)) continue;
      if (!equal(before, current) && !equal(after, current)) {
        throw Error('Outro painel alterou a partida da ' + (before || after).round + 'ª rodada. Seu rascunho foi preservado. Reabra a competição para carregar a versão atual.');
      }
      if (after) merged.set(id, after);
      else merged.delete(id);
    }
    return { matches: [...merged.values()], tableMode: base.tableMode === local.tableMode ? latest.tableMode : local.tableMode };
  }

  const $ = id => document.getElementById(id);
  const field = key => $('catalogMatch' + key);
  const fields = ['Group', 'Round', 'Home', 'Away', 'Start', 'Status', 'Stadium', 'City', 'HomeScore', 'AwayScore'];
  const emptyForm = () => ({ Group: '', Round: '1', Home: '', Away: '', Start: '', Status: 'pending', Stadium: '', City: '', HomeScore: '', AwayScore: '' });
  const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  function localDate(seconds) {
    if (!seconds) return '';
    const date = new Date(seconds * 1000);
    const pad = part => String(part).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T'
      + [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  }

  function create(options) {
    let matches = [], tableMode = 'manual', tab = 'details';
    let baseline = draftOf(), competitionId = '';
    // null = lista, '' = nova partida, id = partida existente.
    let editingId = null;
    const groups = () => {
      const configured = options.getStandings()?.format?.groups || [];
      return configured.length ? configured : [{ id: 'main', name: 'Tabela única' }];
    };
    const teamLabel = (catalog, team) => window.PlacarCatalogApply.teamLabel(catalog, team);

    function participantCatalog() {
      const catalog = options.getCatalog();
      const ids = new Set(options.getParticipants());
      const teams = catalog.teams.filter(team => ids.has(team.id));
      const counts = new Map();
      const key = team => teamLabel(catalog, team).toLocaleLowerCase('pt-BR');
      teams.forEach(team => counts.set(key(team), (counts.get(key(team)) || 0) + 1));
      // O campo compartilhado escolhe por nome. Identifica homônimos para cada escolha corresponder a um único ID.
      return { ...catalog, teams: teams.map(team => counts.get(key(team)) > 1 ? { ...team, name: team.name + ' (' + team.id + ')' } : team) };
    }

    function selectTab(next) {
      tab = next;
      document.querySelectorAll('[data-competition-tab]').forEach(button => {
        const active = button.dataset.competitionTab === tab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('[data-competition-pane]').forEach(pane => { pane.hidden = pane.dataset.competitionPane !== tab; });
      if (tab === 'matches') {
        // "Gerar calendário" já vem com o turno escolhido no Formato (turno único / turno e returno).
        const plan = options.getStandings && options.getStandings()?.format?.plan;
        if (plan && plan.groupLegs) field('Legs').value = plan.groupLegs === 2 ? 'double' : 'single';
        render();
      }
      if (tab === 'standings') options.refreshStandings();
    }

    function feedback(message = '', error = false) {
      field('Feedback').textContent = message;
      field('Feedback').classList.toggle('error', error);
    }

    function updateMode() {
      $('catalogCompetitionTableMode').value = tableMode;
      field('ModeHint').textContent = tableMode === 'matches' ? 'Somente partidas encerradas entram no cálculo da tabela.' : 'Informe vitórias, empates e derrotas na aba Classificação.';
    }

    function updateScores() {
      for (const side of ['HomeScore', 'AwayScore']) {
        const node = field(side);
        if (node) node.disabled = field('Status').value !== 'finished';
      }
    }

    function syncVenueHints() {
      const catalog = participantCatalog();
      const homeName = (field('Home')?.value || '').trim().toLocaleLowerCase('pt-BR');
      const home = homeName ? catalog.teams.find(team => teamLabel(catalog, team).toLocaleLowerCase('pt-BR') === homeName) : null;
      if (field('Stadium')) field('Stadium').placeholder = home?.stadium ? 'Do mandante: ' + home.stadium : 'Puxa do mandante se vazio';
      if (field('City')) field('City').placeholder = home?.city ? 'Do mandante: ' + home.city : 'Puxa do mandante se vazio';
    }

    function writeForm(values) {
      fields.forEach(key => { const node = field(key); if (node) node.value = values[key] ?? ''; });
      updateScores();
      syncVenueHints();
    }
    function readForm() { return Object.fromEntries(fields.map(key => [key, field(key) ? field(key).value : ''])); }

    function setGroupOptions(select, list) {
      const current = select.value;
      select.replaceChildren(...list.map(group => new Option(group.name || group.id, group.id)));
      if (list.some(group => group.id === current)) select.value = current;
      else if (select === field('Group') && editingId !== null && current) {
        select.add(new Option('Grupo removido (' + current + ')', current));
        select.value = current;
      }
    }

    function drawList(groupList) {
      const list = field('List');
      list.replaceChildren();
      const catalog = participantCatalog();
      const names = new Map(options.getCatalog().teams.map(team => [team.id, teamLabel(catalog, team)]));
      catalog.teams.forEach(team => names.set(team.id, teamLabel(catalog, team)));
      const groupNames = new Map(groupList.map(group => [group.id, group.name]));
      const filter = field('Filter').value;
      const shown = matches.filter(game => !filter || filter === game.status).sort((a, b) =>
        a.round - b.round || a.groupId.localeCompare(b.groupId) || (a.startAt || Infinity) - (b.startAt || Infinity));
      let previous, section;
      for (const game of shown) {
        const key = game.round + '/' + game.groupId;
        if (key !== previous) {
          previous = key;
          section = document.createElement('section');
          section.className = 'catalog-match-round';
          const heading = document.createElement('h5');
          heading.textContent = game.round + 'ª rodada' + (game.groupId !== 'main' ? ' · ' + (groupNames.get(game.groupId) || game.groupId) : '');
          // Mesma data e hora para todos os jogos agendados da rodada (depois dá para acertar um a um).
          const apply = document.createElement('span');
          apply.className = 'catalog-round-apply';
          const when = document.createElement('input');
          when.type = 'datetime-local';
          when.setAttribute('aria-label', 'Data e hora da ' + game.round + 'ª rodada');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'button small ghost';
          button.dataset.roundApply = key;
          button.textContent = 'Aplicar à rodada';
          apply.append(when, button);
          heading.append(apply);
          section.append(heading);
          list.append(section);
        }
        const row = document.createElement('div');
        row.className = 'catalog-match-row';
        const time = document.createElement('span');
        time.className = 'hint';
        const placeText = [game.stadium, game.city].filter(Boolean).join(', ');
        time.textContent = [game.startAt ? fullDate.format(new Date(game.startAt * 1000)) : 'Data a definir', placeText].filter(Boolean).join(' · ');
        const pairing = document.createElement('strong');
        const score = game.status === 'finished' ? '  ' + game.homeScore + ' × ' + game.awayScore + '  ' : ' × ';
        pairing.textContent = (names.get(game.homeId) || game.homeId) + score + (names.get(game.awayId) || game.awayId);
        const status = document.createElement('span');
        status.textContent = statuses[game.status];
        const edit = document.createElement('button');
        edit.className = 'button small ghost';
        edit.type = 'button';
        edit.dataset.matchEdit = game.id;
        edit.textContent = 'Editar';
        edit.setAttribute('aria-label', 'Editar ' + pairing.textContent);
        row.append(time, pairing, status, edit);
        section.append(row);
      }
      if (!shown.length) list.textContent = matches.length ? 'Nenhuma partida nesta situação.' : 'Nenhuma partida cadastrada.';
    }

    function render() {
      const list = groups();
      setGroupOptions(field('Group'), list);
      setGroupOptions(field('GenerateGroup'), list);
      updateMode();
      field('ListPane').hidden = editingId !== null;
      field('Form').hidden = editingId === null;
      field('New').hidden = editingId !== null;
      field('Register').hidden = editingId !== null || !options.getSeason?.();
      field('Delete').hidden = !editingId;
      field('Heading').textContent = editingId ? 'Editar partida' : 'Adicionar partida';
      if (editingId === null && tab === 'matches') drawList(list);
    }

    function edit(id) {
      const game = matches.find(item => item.id === id);
      const catalog = participantCatalog();
      const name = teamId => {
        const team = catalog.teams.find(item => item.id === teamId) || options.getCatalog().teams.find(item => item.id === teamId);
        return team ? teamLabel(catalog, team) : '';
      };
      editingId = game?.id || '';
      feedback();
      render();
      const values = game ? { Group: game.groupId, Round: String(game.round), Home: name(game.homeId), Away: name(game.awayId),
        Start: localDate(game.startAt), Status: game.status, Stadium: game.stadium || '', City: game.city || '', HomeScore: game.homeScore ?? '', AwayScore: game.awayScore ?? '' } : { ...emptyForm(), Group: groups()[0].id };
      if (![...field('Group').options].some(option => option.value === values.Group)) field('Group').add(new Option('Grupo removido (' + values.Group + ')', values.Group));
      writeForm(values);
      field('Round').focus();
    }

    function closeForm(message = '') {
      editingId = null;
      feedback(message);
      render();
    }

    function applyForm() {
      const values = readForm(), catalog = participantCatalog();
      const resolve = name => {
        const found = catalog.teams.filter(team => teamLabel(catalog, team).toLocaleLowerCase('pt-BR') === name.trim().toLocaleLowerCase('pt-BR'));
        return found.length === 1 ? found[0].id : '';
      };
      const previous = matches.find(item => item.id === editingId);
      if (!previous && matches.length >= 1000) throw Error('A competição comporta até 1.000 partidas.');
      const stadium = String(values.Stadium || '').trim().slice(0, 60);
      const city = String(values.City || '').trim().slice(0, 40);
      const game = { ...previous, id: previous?.id || options.makeId(), groupId: values.Group, round: Number(values.Round), homeId: resolve(values.Home), awayId: resolve(values.Away),
        startAt: field('Start').validity.badInput ? NaN : values.Start ? Math.floor(new Date(values.Start).getTime() / 1000) : 0, status: values.Status,
        ...(stadium ? { stadium } : {}), ...(city ? { city } : {}),
        homeScore: values.Status === 'finished' ? field('HomeScore').valueAsNumber : null, awayScore: values.Status === 'finished' ? field('AwayScore').valueAsNumber : null,
        source: 'manual', eventId: previous?.eventId || '' };
      if (!stadium) delete game.stadium;
      if (!city) delete game.city;
      validateMatch(game, matches, options.getParticipants(), groups().map(group => group.id));
      if (previous) matches[matches.indexOf(previous)] = game;
      else matches.push(game);
      closeForm('Partida no rascunho. Salve a competição para guardar.');
    }

    function value() { return { matches: copy(matches), tableMode }; }
    function forSave(latest) {
      try {
        if (editingId !== null) applyForm();
        const merged = mergeMatchDraft(baseline, value(), draftOf(latest || {}));
        const selectedSeason = options.getSeason?.();
        if (merged.matches.some(m => m.seasonId && (m.seasonId !== selectedSeason?.id || m.tournamentId !== selectedSeason?.tournamentId)))
          throw Error('Os jogos registrados pertencem a outra edição. Mantenha a edição original ou crie outra competição.');
        if (merged.matches.length > 1000) throw Error('A competição comporta até 1.000 partidas.');
        matches = copy(merged.matches);
        tableMode = merged.tableMode;
        const participants = options.getParticipants(), groupIds = groups().map(group => group.id);
        for (const game of matches) {
          try { validateMatch(game, matches, participants, groupIds); }
          catch (error) { edit(game.id); throw Error(game.round + 'ª rodada. ' + error.message); }
        }
        baseline = copy(merged);
        return merged;
      } catch (error) { selectTab('matches'); feedback(error.message, true); throw error; }
    }

    function load(competition, resetTab) {
      baseline = draftOf(competition);
      competitionId = competition.id || '';
      matches = copy(baseline.matches);
      tableMode = baseline.tableMode;
      editingId = null;
      field('Filter').value = '';
      field('Legs').value = 'single';
      feedback();
      selectTab(resetTab ? 'details' : tab);
      render();
    }

    function snapshot() {
      return { ...value(), baseline, tab, editingId, form: readForm(), group: field('GenerateGroup').value, legs: field('Legs').value, filter: field('Filter').value,
        message: field('Feedback').textContent, error: field('Feedback').classList.contains('error') };
    }

    function restore(saved) {
      matches = saved.matches;
      baseline = saved.baseline;
      tableMode = saved.tableMode;
      editingId = saved.editingId;
      field('Filter').value = saved.filter;
      selectTab(saved.tab);
      render();
      if (editingId !== null) writeForm(saved.form);
      field('GenerateGroup').value = saved.group;
      field('Legs').value = saved.legs;
      feedback(saved.message, saved.error);
    }

    function bind() {
      field('Register').addEventListener('click', () => {
        try {
          if (editingId !== null) throw Error('Conclua a edição do jogo antes de registrar o calendário.');
          const { competition, season, calendar } = options.importContext();
          const result = registerCalendar(matches, calendar, season, options.getCatalog(),
            { ...competition, ...options.getStandings(), participantIds: options.getParticipants() }, window.PlacarRoundFeed);
          matches = result.matches;
          render();
          const report = Object.entries(result.counts).map(([key, n]) => key + ': ' + n).join(' · ');
          const omitted = [...result.issues].map(([reason, n]) => n + ' × ' + reason).join(' · ');
          feedback(season.name + ' — ' + report + (omitted ? '. Ignorados: ' + omitted : '') + '. Salve a competição para guardar.');
        } catch (error) { feedback(error.message, true); }
      });
      document.querySelectorAll('[data-competition-tab]').forEach(button => button.addEventListener('click', () => selectTab(button.dataset.competitionTab)));
      for (const side of ['Home', 'Away']) window.PlacarTeamField.attach(field(side), participantCatalog);
      field('Home')?.addEventListener('change', syncVenueHints);
      field('Home')?.addEventListener('input', syncVenueHints);
      $('catalogCompetitionTableMode').addEventListener('change', event => { tableMode = event.target.value; updateMode(); });
      field('New').addEventListener('click', () => edit(''));
      field('Cancel').addEventListener('click', () => closeForm());
      field('Apply').addEventListener('click', () => { try { applyForm(); } catch (error) { feedback(error.message, true); } });
      field('Delete').addEventListener('click', () => {
        matches = matches.filter(game => game.id !== editingId);
        closeForm('Partida excluída do rascunho. Salve a competição para guardar.');
      });
      field('Status').addEventListener('change', updateScores);
      field('Filter').addEventListener('change', render);
      field('List').addEventListener('click', event => {
        const round = event.target.closest('[data-round-apply]');
        if (round) {
          const input = round.previousElementSibling;
          const at = input.value ? Math.floor(new Date(input.value).getTime() / 1000) : 0;
          if (!at) return feedback('Escolha a data e a hora antes de aplicar à rodada.', true);
          const [number, groupId] = round.dataset.roundApply.split('/');
          let count = 0;
          matches = matches.map(game => (String(game.round) === number && game.groupId === groupId && game.status === 'pending' ? (count++, { ...game, startAt: at }) : game));
          render();
          return feedback(count + ' jogo(s) agendado(s) da ' + number + 'ª rodada com a mesma data. Salve a competição para guardar.');
        }
        const button = event.target.closest('[data-match-edit]');
        if (button) edit(button.dataset.matchEdit);
      });
      field('Generate').addEventListener('click', () => {
        try {
          const groupId = field('GenerateGroup').value, standings = options.getStandings();
          const participants = options.getParticipants();
          const teams = standings?.format?.groups?.length ? (standings.standings[groupId] || []).map(row => row.teamId).filter(id => participants.includes(id)) : participants;
          const generated = generateSchedule(teams, groupId, field('Legs').value === 'double', options.makeId, matches);
          matches.push(...generated);
          field('Filter').value = '';
          closeForm(generated.length + ' partidas no rascunho. Salve a competição para guardar.');
        } catch (error) { feedback(error.message, true); }
      });
    }

    function hasDraftFor(id) {
      return competitionId === id && (editingId !== null || tableMode !== baseline.tableMode || JSON.stringify(matches) !== JSON.stringify(baseline.matches));
    }

    return { load, value, forSave, snapshot, restore, hasDraftFor, render, selectTab, bind };
  }

  const api = { create, validateMatch, generateSchedule, mergeMatchDraft, registerCalendar };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PlacarCatalogMatches = api;
})();
