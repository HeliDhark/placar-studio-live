(function () {
  'use strict';

  // Campo de time do Banco (Resultado, Próximo jogo no centro, Próximos jogos): digitando, abre a lista do Banco com
  // escudo, nome, sigla e país, como a busca do Preparar jogo; o clique põe o nome exato no campo (o painel acha o time
  // pelo nome). Vazio e com foco, mostra os primeiros do Banco.
  function attach(input, getCatalog) {
    if (!input || input.dataset.teamFieldReady) return;
    input.dataset.teamFieldReady = '1';
    input.removeAttribute('list');
    input.setAttribute('autocomplete', 'off');
    const wrap = document.createElement('div');
    wrap.className = 'team-field';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const box = document.createElement('div');
    box.className = 'team-field-results source-results';
    box.hidden = true;
    wrap.appendChild(box);

    // Campo vazio: a árvore do Preparar jogo (lugar › competição › times); digitando: a busca. Clicar na árvore não
    // tira o foco do campo (senão a lista fecharia antes do clique).
    let tree = null;
    box.addEventListener('mousedown', event => { if (event.target.closest('.team-field-tree')) event.preventDefault(); });
    const pick = team => {
      input.value = window.PlacarCatalogApply.teamLabel(getCatalog() || {}, team);
      box.hidden = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const renderTree = () => {
      const catalog = getCatalog() || {};
      box.textContent = '';
      box.classList.add('is-tree');
      const root = document.createElement('div');
      root.className = 'team-field-tree prepare-tree';
      box.appendChild(root);
      tree = window.PlacarPrepareTree.create({ root, kind: 'team', getCatalog: () => getCatalog() || {}, getSelectedId: () => (window.PlacarCatalogApply.typedTeam(catalog, input.value) || {}).id || '',
        onPick: id => { const team = ((getCatalog() || {}).teams || []).find(item => item.id === id); if (team) pick(team); } });
      tree.bind();
      tree.render();
      box.hidden = false;
    };
    const render = () => {
      if (!input.value.trim() && window.PlacarPrepareTree && ((getCatalog() || {}).teams || []).length) return renderTree();
      box.classList.remove('is-tree');
      const catalog = getCatalog() || {};
      const apply = window.PlacarCatalogApply;
      const teams = apply ? apply.searchTeams(catalog, input.value, 8) : [];
      const places = new Map((catalog.places || []).map(place => [place.id, place.name]));
      box.textContent = '';
      if (!(catalog.teams || []).length) box.textContent = 'O Banco ainda não tem times cadastrados.';
      else if (!teams.length) box.textContent = 'Nenhum time encontrado.';
      teams.forEach(team => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'source-result';
        button.dataset.teamId = team.id;
        const img = document.createElement('img');
        img.alt = '';
        if (team.crest) img.src = team.crest;
        const text = document.createElement('span');
        const strong = document.createElement('b');
        strong.textContent = apply.teamLabel(catalog, team);
        const small = document.createElement('small');
        small.textContent = [team.abbr, places.get(team.placeId)].filter(Boolean).join(' · ');
        text.append(strong, small);
        button.append(img, text);
        // mousedown: escolhe antes de o campo perder o foco (o blur fecha a lista).
        button.addEventListener('mousedown', event => {
          event.preventDefault();
          input.value = apply.teamLabel(catalog, team);
          box.hidden = true;
          input.dispatchEvent(new Event('change', { bubbles: true }));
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

  window.PlacarTeamField = { attach };
})();
