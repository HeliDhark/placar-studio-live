(function () {
  'use strict';

  // Banco → Jogadores e técnicos (mockup aprovado: imagens-geometrico/mockups/banco-jogadores.png): à esquerda, busca
  // pelo nome + filtro de nacionalidade e a árvore Lugar → time → pessoas, com "livres" (sem time) no fim; clicar abre a
  // ficha. picker(): campo de busca com lista (escudo/foto, nome, detalhe) usado para vincular times e adicionar atletas.
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const norm = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const POS = { GK: 'GOL', DF: 'DEF', MF: 'MEI', FW: 'ATA' };

  // ---- Regras puras (testadas) ----
  // Pessoas de um time e as livres (sem time), para jogadores e técnicos.
  function peopleOfTeam(catalog, kind, team) {
    const apply = window.PlacarCatalogApply;
    return kind === 'coaches' ? apply.coachesForTeam(catalog, team) : apply.rosterForTeam(catalog, team);
  }
  function freePeople(catalog, kind) {
    const teams = (catalog && catalog.teams) || [];
    if (kind === 'coaches') {
      const linked = new Set(teams.flatMap(team => team.coachIds || []));
      return ((catalog && catalog.coaches) || []).filter(coach => !(coach.teamIds || []).length && !linked.has(coach.id));
    }
    const linked = new Set(teams.flatMap(team => team.playerIds || []));
    return ((catalog && catalog.players) || []).filter(player => !(player.memberships || []).length && !linked.has(player.id));
  }
  // Busca: nome (sem acento) e nacionalidade; até 60.
  function searchPeople(catalog, kind, query, nationality) {
    const matches = (window.PlacarCatalogApply && window.PlacarCatalogApply.matchesPerson) || (person => !norm(query) || norm(person.name).includes(norm(query)));
    return (((catalog && catalog[kind]) || []))
      .filter(person => matches(person, query) && (!nationality || person.nationalityCountryId === nationality))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'))
      .slice(0, /^roblox$/i.test(String(query || '').trim()) ? 300 : 60);
  }
  // Primeiro time da pessoa (para abrir a árvore no lugar certo).
  function firstTeamOf(catalog, kind, person) {
    if (!person) return null;
    const teams = (catalog && catalog.teams) || [];
    const ids = kind === 'coaches' ? (person.teamIds || []) : (person.memberships || []).map(item => item.teamId);
    return teams.find(team => ids.includes(team.id) || (kind === 'coaches' ? (team.coachIds || []) : (team.playerIds || [])).includes(person.id)) || null;
  }

  // ---- Campo de busca com lista ----
  function picker({ input, search, onPick, empty = 'Nada encontrado.' }) {
    if (!input || input.dataset.pickerReady) return;
    input.dataset.pickerReady = '1';
    input.setAttribute('autocomplete', 'off');
    const wrap = document.createElement('div');
    wrap.className = 'people-picker';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const box = document.createElement('div');
    box.className = 'people-picker-results source-results';
    box.hidden = true;
    wrap.appendChild(box);
    const render = () => {
      const items = search(input.value) || [];
      box.textContent = '';
      if (!items.length) box.innerHTML = `<div class="catalog-empty">${esc(empty)}</div>`;
      items.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'source-result';
        button.innerHTML = `${item.image ? `<img src="${esc(item.image)}" alt="">` : '<img alt="">'}<span><b>${esc(item.label)}</b><small>${esc(item.meta || '')}</small></span>`;
        button.addEventListener('mousedown', event => {
          event.preventDefault();
          box.hidden = true;
          input.value = '';
          onPick(item.id);
        });
        box.appendChild(button);
      });
      box.hidden = false;
    };
    input.addEventListener('focus', render);
    input.addEventListener('input', render);
    input.addEventListener('blur', () => { box.hidden = true; });
    input.addEventListener('keydown', event => { if (event.key === 'Escape') box.hidden = true; });
  }

  // ---- Árvore ----
  function create(options) {
    const apply = () => window.PlacarCatalogApply;
    const catalog = () => options.getCatalog() || {};
    let kind = 'players';
    let query = '';
    let nationality = '';
    const open = new Set(['place:world']);
    let lastSelected = '';

    const placeName = id => { const place = apply().findPlace(catalog(), id); return place ? place.name : ''; };
    const teamMeta = team => (team.type === 'national' ? 'Seleção' : 'Clube');

    function personRow(person, depth) {
      const active = person.id === options.getSelected(kind) ? ' active' : '';
      const membership = kind === 'players' ? (person.memberships || [])[0] : null;
      const number = (membership && membership.number) || person.number || '';
      const position = POS[(membership && membership.position) || person.position] || '';
      const meta = kind === 'players' ? [number, position].filter(Boolean).join(' · ') : '';
      return `<button type="button" class="people-node is-person${active}" data-person="${esc(person.id)}" style="--depth:${depth}">${person.photo ? `<img src="${esc(person.photo)}" alt="">` : '<i class="people-dot"></i>'}<span>${esc(person.name)}</span><small>${esc(meta)}</small></button>`;
    }

    function teamRows(team, depth) {
      const people = peopleOfTeam(catalog(), kind, team).slice().sort((a, b) => (Number(a.number) || 99) - (Number(b.number) || 99) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
      const isOpen = open.has(`team:${team.id}`);
      const rows = [`<button type="button" class="people-node is-team${isOpen ? ' open' : ''}" data-team="${esc(team.id)}" style="--depth:${depth}">${team.crest ? `<img src="${esc(team.crest)}" alt="">` : '<i class="people-dot"></i>'}<span>${esc(team.name)}</span><small>${people.length}</small></button>`];
      if (isOpen) {
        if (!people.length) rows.push(`<div class="people-empty" style="--depth:${depth + 1}">${kind === 'coaches' ? 'Sem técnico' : 'Sem jogadores'}</div>`);
        people.forEach(person => rows.push(personRow(person, depth + 1)));
      }
      return rows;
    }

    function renderTree() {
      const data = catalog();
      const teams = data.teams || [];
      // Lugares com times (o próprio ou dentro dele) aparecem; os vazios ficam escondidos.
      const withTeams = new Set();
      teams.forEach(team => apply().placePath(data, team.placeId || 'other').forEach(place => withTeams.add(place.id)));
      const rows = [];
      const walk = (place, depth) => {
        if (!withTeams.has(place.id)) return;
        const isOpen = open.has(`place:${place.id}`);
        const own = teams.filter(team => (team.placeId || 'other') === place.id).sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
        rows.push(`<button type="button" class="people-node is-place${isOpen ? ' open' : ''}" data-place="${esc(place.id)}" style="--depth:${depth}">${place.flag ? `<img src="${esc(place.flag)}" alt="">` : ''}<span>${esc(place.name)}</span><small>${own.length ? `${own.length} time${own.length === 1 ? '' : 's'}` : ''}</small></button>`);
        if (!isOpen) return;
        own.forEach(team => rows.push(...teamRows(team, depth + 1)));
        apply().placeChildren(data, place.id).forEach(child => walk(child, depth + 1));
      };
      const world = apply().findPlace(data, 'world');
      if (world) walk(world, 0);
      const other = apply().findPlace(data, 'other');
      if (other) walk(other, 0);
      const free = freePeople(data, kind);
      const freeOpen = open.has('free');
      rows.push(`<button type="button" class="people-node is-free${freeOpen ? ' open' : ''}" data-free="1" style="--depth:0"><span>⚑ ${kind === 'coaches' ? 'Técnicos livres' : 'Jogadores livres'} (sem time)</span><small>${free.length}</small></button>`);
      if (freeOpen) free.forEach(person => rows.push(personRow(person, 1)));
      return rows.join('');
    }

    function renderResults() {
      const list = searchPeople(catalog(), kind, query, nationality);
      if (!list.length) return '<div class="catalog-empty">Ninguém encontrado.</div>';
      return list.map(person => {
        const team = firstTeamOf(catalog(), kind, person);
        const meta = [apply().isRoblox(person) ? 'Roblox' : '', team ? team.name : 'Sem time', placeName(person.nationalityCountryId)].filter(Boolean).join(' · ');
        return `<button type="button" class="people-node is-person${person.id === options.getSelected(kind) ? ' active' : ''}" data-person="${esc(person.id)}" style="--depth:0">${person.photo ? `<img src="${esc(person.photo)}" alt="">` : '<i class="people-dot"></i>'}<span>${esc(person.name)}</span><small>${esc(meta)}</small></button>`;
      }).join('');
    }

    // Abre a árvore até o time da pessoa escolhida (uma vez por escolha).
    function revealSelected() {
      const id = options.getSelected(kind);
      if (!id || id === lastSelected) return;
      lastSelected = id;
      const person = ((catalog()[kind]) || []).find(item => item.id === id);
      const team = firstTeamOf(catalog(), kind, person);
      if (!team) { if (person) open.add('free'); return; }
      apply().placePath(catalog(), team.placeId || 'other').forEach(place => open.add(`place:${place.id}`));
      open.add(`team:${team.id}`);
    }

    function renderNationalities() {
      const select = $('#peopleNationality');
      const used = new Set(((catalog()[kind]) || []).map(person => person.nationalityCountryId).filter(Boolean));
      const key = [...used].sort().join('|') + kind;
      if (select.dataset.key === key) return;
      select.dataset.key = key;
      const value = select.value;
      select.innerHTML = '<option value="">Toda nacionalidade</option>' + [...used].map(id => [id, placeName(id)]).filter(([, name]) => name).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
      select.value = used.has(value) ? value : '';
      nationality = select.value;
    }

    function render() {
      const root = $('#peopleTree');
      if (!root) return;
      document.querySelectorAll('[data-people-kind]').forEach(button => button.classList.toggle('active', button.dataset.peopleKind === kind));
      const layout = $('.people-layout');
      if (layout) layout.dataset.kind = kind;
      $('#peopleSearch').placeholder = kind === 'coaches' ? 'Buscar técnico pelo nome…' : 'Buscar jogador pelo nome…';
      renderNationalities();
      revealSelected();
      root.innerHTML = query || nationality ? renderResults() : renderTree();
    }

    function bind() {
      $('#peopleSearch').addEventListener('input', event => { query = event.target.value; render(); });
      $('#peopleNationality').addEventListener('change', event => { nationality = event.target.value; render(); });
      document.querySelectorAll('[data-people-kind]').forEach(button => button.addEventListener('click', () => { kind = button.dataset.peopleKind; lastSelected = ''; render(); if (options.onKind) options.onKind(kind); }));
      $('#peopleNew').addEventListener('click', () => options.onNew(kind));
      $('#peopleTree').addEventListener('click', event => {
        const node = event.target.closest('.people-node');
        if (!node) return;
        if (node.dataset.person) { lastSelected = node.dataset.person; options.onPick(kind, node.dataset.person); return; }
        const key = node.dataset.place ? `place:${node.dataset.place}` : node.dataset.team ? `team:${node.dataset.team}` : 'free';
        if (open.has(key)) open.delete(key); else open.add(key);
        render();
      });
    }

    return { render, bind, kind: () => kind };
  }

  window.PlacarPeopleTree = { create, picker, peopleOfTeam, freePeople, searchPeople, firstTeamOf };
})();
