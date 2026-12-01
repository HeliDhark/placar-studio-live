(function () {
  'use strict';

  // Escolha em árvore no Preparar (como o Banco): lugares à esquerda; à direita, as competições do lugar (no time,
  // cada competição abre com os escudos dos times, mais "Times sem competição"). O escolhido neste jogo fica marcado.
  const apply = () => window.PlacarCatalogApply;
  const esc = value => String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
  const GROUP_LIMIT = 8;

  function teamGroups(catalog, placeId) {
    const teams = new Map(((catalog && catalog.teams) || []).map(team => [team.id, team]));
    const used = new Set();
    const groups = apply().competitionsForPlace(catalog, placeId).map(competition => {
      const list = (competition.participantIds || []).map(id => teams.get(id)).filter(Boolean).sort(byName);
      list.forEach(team => used.add(team.id));
      return { id: competition.id, name: competition.name, logo: competition.logo || '', teams: list };
    });
    const loose = [...teams.values()].filter(team => (team.placeId || 'other') === placeId && !used.has(team.id)).sort(byName);
    if (loose.length) groups.push({ id: '', name: 'Times sem competição', logo: '', teams: loose });
    return groups;
  }

  // Abre no lugar do escolhido; sem escolha, no lugar com mais times (ou competições), para não abrir vazio.
  function startPlace(catalog, kind, selectedId) {
    const items = (catalog && catalog[kind === 'team' ? 'teams' : 'competitions']) || [];
    const item = items.find(entry => entry.id === selectedId);
    if (item && apply().findPlace(catalog, item.placeId || 'other')) return item.placeId || 'other';
    const counts = new Map();
    items.forEach(entry => counts.set(entry.placeId || 'other', (counts.get(entry.placeId || 'other') || 0) + 1));
    const best = [...counts].filter(([id]) => apply().findPlace(catalog, id)).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : 'world';
  }

  function treeRows(catalog, current) {
    const path = new Set(apply().placePath(catalog, current).map(item => item.id));
    const row = (item, depth, name) => ({ id: item.id, name: name || item.name, flag: item.flag || '', depth });
    const rows = [row(apply().findPlace(catalog, 'world'), 0)];
    apply().placeChildren(catalog, 'world').forEach(continent => {
      rows.push(row(continent, 1));
      if (path.has(continent.id)) apply().placeChildren(catalog, continent.id).forEach(country => rows.push(row(country, 2)));
    });
    rows.push(row(apply().findPlace(catalog, 'other'), 0));
    apply().placeChildren(catalog, '').forEach(country => rows.push(row(country, 1, `${country.name} (sem continente)`)));
    return rows;
  }

  // options: { root, kind: 'team' | 'competition', getCatalog, getSelectedId, onPick(id) }
  function create(options) {
    let place = '';
    let placeFor = null; // escolha que posicionou a árvore (muda de escolha → volta ao lugar dela)
    let open = null; // competição aberta na lista de times
    const expanded = new Set();

    const chip = (item, chosen) => {
      const image = item.crest || item.logo;
      return `<button type="button" class="catalog-chip${chosen ? ' chosen' : ''}" data-tree-pick="${esc(item.id)}">${image ? `<img src="${esc(image)}" alt="">` : ''}<span>${esc(item.playerIds ? apply().teamLabel(options.getCatalog(), item) : item.name)}</span></button>`;
    };

    function render() {
      const catalog = options.getCatalog();
      const selected = options.getSelectedId() || '';
      // Reposiciona quando muda a escolha ou o Banco (no começo o Banco pode chegar depois da primeira montagem).
      const key = [selected, ((catalog && catalog.teams) || []).length, ((catalog && catalog.competitions) || []).length].join('|');
      if (placeFor !== key || !apply().findPlace(catalog, place)) {
        place = startPlace(catalog, options.kind, selected);
        placeFor = key;
        open = null;
      }
      const current = apply().findPlace(catalog, place);
      const tree = treeRows(catalog, place).map(row => `<button type="button" class="catalog-tree-node${row.id === place ? ' active' : ''}" data-tree-place="${esc(row.id)}" style="--depth:${row.depth}">${row.flag ? `<img src="${esc(row.flag)}" alt="">` : ''}<span>${esc(row.name)}</span></button>`).join('');
      let body;
      if (options.kind === 'competition') {
        const list = apply().competitionsForPlace(catalog, place);
        body = `<div class="prepare-tree-label">COMPETIÇÕES DE ${esc(current.name).toLocaleUpperCase('pt-BR')}</div>`
          + (list.length ? `<div class="catalog-chips">${list.map(item => chip(item, item.id === selected)).join('')}</div>` : '<span class="catalog-empty">Nenhuma competição aqui.</span>');
      } else {
        const groups = teamGroups(catalog, place);
        if (open === null) open = (groups.find(group => group.teams.some(team => team.id === selected)) || groups[0] || { id: '' }).id;
        body = `<div class="prepare-tree-label">${esc(current.name).toLocaleUpperCase('pt-BR')} › POR COMPETIÇÃO</div>`
          + (groups.length ? groups.map(group => {
            const isOpen = group.id === open;
            const all = expanded.has(group.id) || group.teams.length <= GROUP_LIMIT + 1 || group.teams.slice(GROUP_LIMIT).some(team => team.id === selected);
            const shown = all ? group.teams : group.teams.slice(0, GROUP_LIMIT);
            const chips = isOpen ? `<div class="catalog-chips">${shown.map(team => chip(team, team.id === selected)).join('')}${all ? '' : `<button type="button" class="catalog-chip" data-tree-more="${esc(group.id)}"><span>… mais ${group.teams.length - GROUP_LIMIT}</span></button>`}</div>` : '';
            return `<div class="prepare-tree-group${isOpen ? ' open' : ''}"><button type="button" class="prepare-tree-head" data-tree-group="${esc(group.id)}">${isOpen ? '▾' : '▸'} ${group.logo ? `<img src="${esc(group.logo)}" alt="">` : ''}<b>${esc(group.name)}</b><span>${group.teams.length} ${group.teams.length === 1 ? 'time' : 'times'}</span></button>${chips}</div>`;
          }).join('') : '<span class="catalog-empty">Nenhum time aqui.</span>');
      }
      options.root.innerHTML = `<div class="catalog-tree prepare-tree-places">${tree}</div><div class="prepare-tree-items">${body}</div>`;
    }

    function bind() {
      options.root.addEventListener('click', event => {
        const pick = event.target.closest('[data-tree-pick]');
        if (pick) { options.onPick(pick.dataset.treePick); return; }
        const node = event.target.closest('[data-tree-place]');
        if (node) { place = node.dataset.treePlace; open = null; render(); return; }
        const head = event.target.closest('[data-tree-group]');
        if (head) { open = open === head.dataset.treeGroup ? '\u0000' : head.dataset.treeGroup; render(); return; }
        const more = event.target.closest('[data-tree-more]');
        if (more) { expanded.add(more.dataset.treeMore); render(); }
      });
    }

    return { root: options.root, render, bind, debug: () => ({ place, open }) };
  }

  window.PlacarPrepareTree = { create, teamGroups, startPlace, treeRows };
})();
