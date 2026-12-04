(function () {
  'use strict';

  // Banco em árvore: lista de lugares (Mundo → continentes → países, mais Outros) e o cartão do lugar escolhido, com as
  // competições, seleções e times dele. Criar, renomear e excluir lugares fica aqui; os editores de time e de
  // competição ficam em catalog.js (chamados pelas funções recebidas em create).
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function create(options) {
    const apply = () => window.PlacarCatalogApply;
    let current = 'world';
    let editor = null; // { mode: 'new' | 'edit', parentId }
    let flag = '';
    let teamFilter = 'all'; // all | missing | ready

    const catalog = () => options.getCatalog();
    const place = () => apply().findPlace(catalog(), current) || apply().findPlace(catalog(), 'world');

    function select(id) {
      current = apply().findPlace(catalog(), id) ? id : 'world';
      editor = null;
      render();
    }

    function node(item, depth) {
      const flagImage = item.flag ? `<img src="${esc(item.flag)}" alt="">` : '';
      return `<button type="button" class="catalog-tree-node${item.id === current ? ' active' : ''}" data-place="${esc(item.id)}" style="--depth:${depth}">${flagImage}<span>${esc(item.name)}</span></button>`;
    }

    function renderTree() {
      const data = catalog();
      const path = new Set(apply().placePath(data, current).map(item => item.id));
      const rows = [node(apply().findPlace(data, 'world'), 0)];
      apply().placeChildren(data, 'world').forEach(continent => {
        rows.push(node(continent, 1));
        // Os países aparecem no continente escolhido (ou no do país escolhido).
        if (path.has(continent.id)) apply().placeChildren(data, continent.id).forEach(country => rows.push(node(country, 2)));
      });
      rows.push(node(apply().findPlace(data, 'other'), 0));
      apply().placeChildren(data, '').forEach(country => rows.push(node({ ...country, name: `${country.name} (sem continente)` }, 1)));
      $('#catalogTree').innerHTML = rows.join('');
    }

    // Desenho do formato da competição (o mesmo da aba Formato) e o que falta para ela funcionar sozinha.
    const DRAW = {
      league: 'repeating-linear-gradient(#0f1115 0 7px,#4c8dff 7px 10px)',
      groups: 'conic-gradient(#4c8dff 25%,#0f1115 0 50%,#4c8dff 0 75%,#0f1115 0) 0 0/50% 50%,#0f1115',
      cup: 'linear-gradient(90deg,#0f1115 20%,#4c8dff 20% 24%,#0f1115 24% 46%,#4c8dff 46% 50%,#0f1115 50% 72%,#4c8dff 72% 76%,#0f1115 76%)',
      league_cup: 'linear-gradient(#4c8dff 0 0) 10px 8px/45% 70% no-repeat,linear-gradient(#38c789 0 0) right 10px top 30%/30% 40% no-repeat,#0f1115'
    };
    const KIND = { league: 'Pontos corridos', groups: 'Grupos + mata-mata', cup: 'Só mata-mata', league_cup: 'Liga + mata-mata' };
    function competitionKind(item) {
      const plan = item.format && item.format.plan;
      if (plan && KIND[plan.kind]) return plan.kind;
      const groups = (item.format && item.format.groups || []).length;
      const phases = Object.values(item.knockout && item.knockout.slots || {}).some(list => Array.isArray(list) && list.length);
      return groups > 1 ? 'groups' : phases ? 'cup' : '';
    }
    function competitionCards(list) {
      const cards = list.map(item => {
        const kind = competitionKind(item);
        const teams = (item.participantIds || []).length;
        const games = (item.matches || []).length;
        const tags = [];
        if (!kind) tags.push('<span class="tv-tag mis">Falta o formato</span>');
        if (!teams) tags.push('<span class="tv-tag mis">Sem times</span>');
        if (!games) tags.push(item.tableMode === 'manual' ? '<span class="tv-tag info">Tabela digitada</span>' : '<span class="tv-tag mis">Sem jogos</span>');
        if (!tags.length) tags.push('<span class="tv-tag ok">Pronta</span>');
        const image = item.logo ? `<img src="${esc(item.logo)}" alt="">` : '';
        return `<button type="button" class="catalog-comp-card" data-open-competition="${esc(item.id)}"><i style="background:${kind ? DRAW[kind] : '#0f1115'}">${kind ? '' : '<em>formato a escolher</em>'}</i><b>${image}${esc(item.name)}</b><small>${esc(KIND[kind] || 'Formato ainda não escolhido')} · ${teams} times · ${games} jogos</small><span class="tv-tags">${tags.join('')}</span></button>`;
      });
      return cards.length ? cards.join('') : '<span class="catalog-empty">Nenhuma competição aqui.</span>';
    }
    function teamCards(list, empty) {
      if (!list.length) return `<span class="catalog-empty">${esc(empty)}</span>`;
      return list.map(({ team, state }) => {
        const primary = team.primary || '#e33b2f';
        const abbr = team.abbr || String(team.name || '').slice(0, 3).toUpperCase();
        const crest = team.crest ? `<img src="${esc(team.crest)}" alt="">` : `<span class="tv-crest" style="background:${esc(primary)};color:${esc(state.text)};border-color:${esc(team.secondary || primary)}">${esc(abbr)}</span>`;
        const tags = [...(state.ready ? ['<span class="tv-tag ok">Pronto</span>'] : []), ...state.missing.map(text => `<span class="tv-tag mis">${esc(text)}</span>`), ...state.info.map(text => `<span class="tv-tag info" title="A cor do texto cadastrada não dá leitura; o placar usa a do quadradinho.">${esc(text)}</span>`)];
        return `<button type="button" class="catalog-chip catalog-team-card${state.ready ? '' : ' missing'}" data-open-team="${esc(team.id)}">${crest}<span class="tv-team-body"><b>${esc(apply().teamLabel(catalog(), team))}</b><span><span class="tv-mini" style="background:${esc(primary)};color:${esc(state.text)}">${esc(abbr)}</span><small>${state.roster} jogadores</small></span><span class="tv-tags">${tags.join('')}</span></span></button>`;
      }).join('');
    }

    function renderCard() {
      const data = catalog();
      const item = place();
      const kind = item.kind;
      const teams = (data.teams || []).filter(team => (team.placeId || 'other') === item.id);
      const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
      $('#catalogPlacePath').textContent = apply().placePath(data, item.id).map(value => value.name).join(' › ');
      $('#catalogPlaceTitle').textContent = item.name;
      const titleFlag = $('#catalogPlaceFlagShow');
      if (item.flag) titleFlag.src = item.flag; else titleFlag.removeAttribute('src');
      titleFlag.hidden = !item.flag;
      const add = $('#catalogPlaceAddChild');
      add.hidden = !['world', 'continent'].includes(kind);
      add.textContent = kind === 'world' ? '+ continente' : '+ país';
      $('#catalogPlaceEdit').hidden = !['continent', 'country'].includes(kind);
      $('#catalogPlaceDelete').hidden = !['continent', 'country'].includes(kind);
      const competitions = apply().competitionsForPlace(data, item.id);
      $('#catalogPlaceCompetitions').innerHTML = competitionCards(competitions);
      $('#catalogPlaceNationalsBlock').hidden = kind !== 'country';
      $('#catalogPlaceClubsBlock').hidden = !['country', 'other'].includes(kind);
      // Selos de cada time (Pronto / Sem escudo / Sem elenco / Sem técnico / Texto ajustado sozinho) e o filtro.
      const status = window.PlacarTeamView ? window.PlacarTeamView.status : () => ({ ready: true, missing: [], info: [], roster: 0, text: '#ffffff' });
      const rated = teams.slice().sort(byName).map(team => ({ team, state: status(data, team) }));
      const ready = rated.filter(entry => entry.state.ready).length;
      const pass = entry => teamFilter === 'all' || (teamFilter === 'ready') === entry.state.ready;
      const nationals = rated.filter(entry => entry.team.type === 'national');
      const clubs = rated.filter(entry => entry.team.type !== 'national');
      const emptyText = filterEmpty => teamFilter === 'all' ? filterEmpty : teamFilter === 'ready' ? 'Nenhum pronto ainda.' : 'Nenhum com algo faltando.';
      $('#catalogPlaceNationals').innerHTML = teamCards(nationals.filter(pass), emptyText('Nenhuma seleção cadastrada.'));
      $('#catalogPlaceClubs').innerHTML = teamCards(clubs.filter(pass), emptyText('Nenhum time cadastrado.'));
      const filter = $('#catalogPlaceTeamFilter');
      filter.hidden = !rated.length;
      filter.innerHTML = [['all', `Todos (${rated.length})`], ['missing', `Faltando algo (${rated.length - ready})`], ['ready', `Prontos (${ready})`]]
        .map(([value, label]) => `<button type="button" class="${teamFilter === value ? 'on' : ''}" data-team-filter="${value}">${label}</button>`).join('');
      const summary = $('#catalogPlaceSummary');
      const missingSome = rated.length - ready;
      summary.hidden = !rated.length && !competitions.length;
      summary.className = `tv-banner ${missingSome ? 'warn' : 'ok'}`;
      const noFormat = competitions.filter(entry => !competitionKind(entry)).length;
      const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
      summary.innerHTML = `${missingSome ? '!' : '✓'} <span><b>${esc(item.name)}:</b> ${plural(competitions.length, 'competição', 'competições')} e ${plural(rated.length, 'time', 'times')} · <b>${plural(ready, 'pronto', 'prontos')} para o jogo</b>${missingSome ? ` · ${missingSome} com algo faltando (dá para jogar, mas falta escudo, elenco ou técnico)` : ''}${noFormat ? ` · ${plural(noFormat, 'competição sem formato', 'competições sem formato')}` : ''}.</span>`;
      $('#catalogPlaceHint').textContent = kind === 'world' ? 'Competições mundiais (Copa do Mundo, Mundial de Clubes). Os continentes ficam aqui embaixo.'
        : kind === 'continent' ? 'Competições do continente (Libertadores, Champions) e os países dele.'
          : kind === 'other' ? 'Competições extraoficiais e times de fora da árvore. Aqui dá para usar times de qualquer lugar.'
            : 'Competições, seleções e times deste país.';
      const box = $('#catalogPlaceEditor');
      box.hidden = !editor;
      if (editor) {
        $('#catalogPlaceEditorTitle').textContent = editor.mode === 'new' ? (editor.kind === 'continent' ? 'Novo continente' : 'Novo país') : `Editar ${item.name}`;
        // País: escolhe (ou muda) o continente; continente fica sempre no Mundo.
        $('#catalogPlaceContinentField').hidden = editor.kind !== 'country';
        const select = $('#catalogPlaceContinent');
        const options = [{ id: '', name: 'Sem continente' }, ...apply().placeChildren(data, 'world')];
        if (select.dataset.token !== JSON.stringify(options)) {
          select.dataset.token = JSON.stringify(options);
          select.innerHTML = options.map(option => `<option value="${esc(option.id)}">${esc(option.name)}</option>`).join('');
        }
        const preview = $('#catalogPlaceFlagPreview');
        if (flag) preview.src = flag; else preview.removeAttribute('src');
      }
    }

    function render() {
      if (!$('#catalogTree')) return;
      if (!apply().findPlace(catalog(), current)) current = 'world';
      renderTree();
      renderCard();
    }

    function openEditor(mode) {
      const item = place();
      editor = mode === 'new'
        ? { mode, parentId: item.id, kind: item.kind === 'world' ? 'continent' : 'country' }
        : { mode, parentId: item.parentId, kind: item.kind };
      flag = mode === 'edit' ? item.flag || '' : '';
      render();
      $('#catalogPlaceContinent').value = editor.kind === 'country' ? editor.parentId || '' : '';
      $('#catalogPlaceName').value = mode === 'edit' ? item.name : '';
      $('#catalogPlaceName').focus();
    }

    function savePlace() {
      const name = String($('#catalogPlaceName').value || '').replace(/\s+/g, ' ').trim();
      if (!name) return options.toast('Preencha o nome.', true);
      const next = options.clone(catalog());
      if (!Array.isArray(next.places)) next.places = [];
      let id = current;
      const continentId = editor.kind === 'country' ? $('#catalogPlaceContinent').value : 'world';
      if (editor.mode === 'new') {
        id = `place_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        next.places.push({ id, kind: editor.kind, name, flag, parentId: continentId });
      } else {
        const target = next.places.find(item => item.id === current);
        if (target) Object.assign(target, { name, flag, parentId: continentId });
      }
      current = id;
      editor = null;
      options.persist(next, `${name} salvo.`);
    }

    function deletePlace() {
      const item = place();
      const usage = apply().placeUsage(catalog(), item.id);
      const parts = [
        usage.children ? `${usage.children} país(es)` : '',
        usage.teams ? `${usage.teams} time(s)` : '',
        usage.competitions ? `${usage.competitions} competição(ões)` : ''
      ].filter(Boolean);
      if (parts.length) return options.toast(`${item.name} ainda tem ${parts.join(', ')}. Esvazie antes de excluir.`, true);
      if (!confirm(`Excluir ${item.name} do Banco?`)) return;
      const next = options.clone(catalog());
      next.places = (next.places || []).filter(value => value.id !== item.id);
      current = item.kind === 'country' ? item.parentId || 'world' : 'world';
      editor = null;
      options.persist(next, `${item.name} excluído.`);
    }

    function bind() {
      $('#catalogTree').addEventListener('click', event => {
        const button = event.target.closest('[data-place]');
        if (button) { select(button.dataset.place); options.onPlaceChange(current); }
      });
      $('#catalogPlaceTeamFilter').addEventListener('click', event => {
        const button = event.target.closest('[data-team-filter]');
        if (button) { teamFilter = button.dataset.teamFilter; renderCard(); }
      });
      $('#catalogPlaceAddChild').addEventListener('click', () => openEditor('new'));
      $('#catalogPlaceEdit').addEventListener('click', () => openEditor('edit'));
      $('#catalogPlaceDelete').addEventListener('click', deletePlace);
      $('#catalogPlaceSave').addEventListener('click', savePlace);
      $('#catalogPlaceCancel').addEventListener('click', () => { editor = null; render(); });
      $('#catalogPlaceName').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); savePlace(); } });
      $('#catalogPlaceFlag').addEventListener('change', async event => {
        try { flag = await options.optimizedImage(event.target.files[0]); renderCard(); } catch (error) { options.toast(error.message, true); }
        event.target.value = '';
      });
      $('#catalogPlaceFlagClear').addEventListener('click', () => { flag = ''; renderCard(); });
      $('#catalogPlaceCard').addEventListener('click', event => {
        const competition = event.target.closest('[data-open-competition]');
        if (competition) return options.onOpenCompetition(competition.dataset.openCompetition);
        const team = event.target.closest('[data-open-team]');
        if (team) return options.onOpenTeam(team.dataset.openTeam);
        if (event.target.closest('#catalogPlaceNewCompetition')) return options.onNewCompetition(current);
        if (event.target.closest('#catalogPlaceNewNational')) return options.onNewTeam(current, 'national');
        if (event.target.closest('#catalogPlaceNewClub')) return options.onNewTeam(current, 'club');
        return null;
      });
    }

    return { bind, render, select, selected: () => current };
  }

  window.PlacarCatalogTree = { create };
})();
