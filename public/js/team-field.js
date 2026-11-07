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

    const render = () => {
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
        strong.textContent = team.name;
        const small = document.createElement('small');
        small.textContent = [team.abbr, places.get(team.placeId)].filter(Boolean).join(' · ');
        text.append(strong, small);
        button.append(img, text);
        // mousedown: escolhe antes de o campo perder o foco (o blur fecha a lista).
        button.addEventListener('mousedown', event => {
          event.preventDefault();
          input.value = team.name;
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
