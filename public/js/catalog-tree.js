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

    function chips(list, attribute, empty) {
      if (!list.length) return `<span class="catalog-empty">${esc(empty)}</span>`;
      return list.map(item => {
        const image = item.crest || item.logo;
        return `<button type="button" class="catalog-chip" ${attribute}="${esc(item.id)}">${image ? `<img src="${esc(image)}" alt="">` : ''}<span>${esc(item.playerIds ? apply().teamLabel(catalog(), item) : item.name)}</span></button>`;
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
      $('#catalogPlaceCompetitions').innerHTML = chips(apply().competitionsForPlace(data, item.id), 'data-open-competition', 'Nenhuma competição aqui.');
      $('#catalogPlaceNationalsBlock').hidden = kind !== 'country';
      $('#catalogPlaceClubsBlock').hidden = !['country', 'other'].includes(kind);
      $('#catalogPlaceNationals').innerHTML = chips(teams.filter(team => team.type === 'national').sort(byName), 'data-open-team', 'Nenhuma seleção cadastrada.');
      $('#catalogPlaceClubs').innerHTML = chips(teams.filter(team => team.type !== 'national').sort(byName), 'data-open-team', 'Nenhum time cadastrado.');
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
