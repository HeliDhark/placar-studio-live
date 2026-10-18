(function () {
  'use strict';

  // Banco esportivo: editor do formato e da classificação de uma competição (rascunho salvo junto com a competição).
  const S = () => window.PlacarStandings;
  const $ = selector => document.querySelector(selector);
  const copy = value => JSON.parse(JSON.stringify(value));
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    });
    children.forEach(child => child && node.appendChild(child));
    return node;
  };
  const numberInput = (value, onchange, max = 999) => el('input', { type: 'number', min: 0, max, value: String(value), class: 'standings-number', onchange: event => onchange(Math.max(0, Math.min(max, Math.floor(Number(event.target.value) || 0)))) });

  function create(options = {}) {
    let draft = null;
    let groupId = 'main';

    const blank = () => ({ format: S().applyTemplate({}, 'blank'), standings: {}, manualOrder: {}, round: { games: [] } });
    const groups = () => draft.format.groups || [];
    const currentGroup = () => (groups().length ? (groups().some(group => group.id === groupId) ? groupId : groups()[0].id) : 'main');

    function load(competition) {
      draft = competition && competition.format ? copy({ format: competition.format, standings: competition.standings || {}, manualOrder: competition.manualOrder || {}, round: competition.round || { games: [] } }) : blank();
      groupId = 'main';
      render();
    }

    function value() { return copy(draft || blank()); }

    // Devolve um rascunho guardado (a tela do Banco se redesenhou sem a ficha ter mudado).
    function restore(saved) {
      draft = copy(saved);
      render();
    }

    function renderFormat() {
      $('#catalogCompetitionTemplate').value = draft.format.template || 'blank';
      $('#catalogCompetitionPointsWin').value = String(draft.format.points.win);
      $('#catalogCompetitionPointsDraw').value = String(draft.format.points.draw);
      // Critérios em ordem (pontos é sempre o primeiro).
      const box = $('#catalogCompetitionTiebreakers');
      box.textContent = '';
      const list = draft.format.tiebreakers;
      list.forEach((key, index) => box.appendChild(el('div', { class: 'standings-line' }, [
        el('span', { text: `${index + 2}. ${S().TIEBREAKERS[key]}` }),
        el('button', { class: 'chip small', text: '↑', disabled: index === 0, title: 'Subir', onclick: () => { [list[index - 1], list[index]] = [list[index], list[index - 1]]; render(); } }),
        el('button', { class: 'chip small', text: '↓', disabled: index === list.length - 1, title: 'Descer', onclick: () => { [list[index + 1], list[index]] = [list[index], list[index + 1]]; render(); } }),
        el('button', { class: 'chip small', text: '×', title: 'Tirar', onclick: () => { list.splice(index, 1); render(); } })
      ])));
      const missing = Object.keys(S().TIEBREAKERS).filter(key => !list.includes(key));
      if (missing.length) {
        const select = el('select', { class: 'standings-add' }, missing.map(key => el('option', { value: key, text: S().TIEBREAKERS[key] })));
        box.appendChild(el('div', { class: 'standings-line' }, [select, el('button', { class: 'chip small', text: '+ critério', onclick: () => { list.push(select.value); render(); } })]));
      }
      // Faixas coloridas por posição.
      const zones = $('#catalogCompetitionZones');
      zones.textContent = '';
      draft.format.zones.forEach((zone, index) => zones.appendChild(el('div', { class: 'standings-line' }, [
        el('input', { type: 'text', maxlength: 40, value: zone.name, placeholder: 'Nome (ex.: Libertadores)', class: 'standings-name', onchange: event => { zone.name = event.target.value; } }),
        el('span', { text: 'de' }), numberInput(zone.from, value => { zone.from = Math.max(1, value); render(); }, 64),
        el('span', { text: 'até' }), numberInput(zone.to, value => { zone.to = Math.max(1, value); render(); }, 64),
        el('input', { type: 'color', value: zone.color, onchange: event => { zone.color = event.target.value; render(); } }),
        el('button', { class: 'chip small', text: '×', title: 'Tirar faixa', onclick: () => { draft.format.zones.splice(index, 1); render(); } })
      ])));
      zones.appendChild(el('button', { class: 'chip small', text: '+ faixa', onclick: () => { draft.format.zones.push({ name: '', from: 1, to: 1, color: '#17bc4b' }); render(); } }));
      // Grupos.
      const groupBox = $('#catalogCompetitionGroups');
      groupBox.textContent = '';
      if (!groups().length) groupBox.appendChild(el('span', { class: 'hint', text: 'Sem grupos: tabela única.' }));
      groups().forEach((group, index) => groupBox.appendChild(el('div', { class: 'standings-line' }, [
        el('input', { type: 'text', maxlength: 40, value: group.name, class: 'standings-name', onchange: event => { group.name = event.target.value; render(); } }),
        el('button', { class: 'chip small', text: '×', title: 'Tirar grupo (e os times dele)', onclick: () => { groups().splice(index, 1); delete draft.standings[group.id]; delete draft.manualOrder[group.id]; render(); } })
      ])));
      groupBox.appendChild(el('button', { class: 'chip small', text: '+ grupo', onclick: () => {
        const used = new Set(groups().map(group => group.id));
        let next = groups().length + 1;
        while (used.has(`grupo_${next}`)) next += 1;
        groups().push({ id: `grupo_${next}`, name: `Grupo ${String.fromCharCode(64 + groups().length + 1)}` });
        render();
      } }));
    }

    function renderStandings() {
      const select = $('#catalogStandingsGroup');
      select.textContent = '';
      select.closest('label').style.display = groups().length ? '' : 'none';
      groups().forEach(group => select.appendChild(el('option', { value: group.id, text: group.name })));
      groupId = currentGroup();
      if (groups().length) select.value = groupId;
      const catalog = options.getCatalog ? options.getCatalog() : { teams: [] };
      const teams = new Map((catalog.teams || []).map(team => [team.id, team]));
      const rows = draft.standings[groupId] || (draft.standings[groupId] = []);
      const table = S().standingsTable({ format: draft.format, standings: draft.standings, manualOrder: draft.manualOrder }, catalog, groupId);
      const box = $('#catalogStandings');
      box.textContent = '';
      const head = el('div', { class: 'standings-row standings-head' }, ['Pos', 'Time', 'V', 'E', 'D', 'GP', 'GC', 'P', 'J', 'SG', 'Vaga garantida', ''].map(text => el('span', { text })));
      box.appendChild(head);
      // Ordem atual (para as setas do desempate manual entre empatados).
      const ids = table.map(item => item.teamId);
      const moveTied = (teamId, step) => {
        const index = ids.indexOf(teamId);
        const other = table[index + step];
        if (!other || !other.tied) return;
        const order = ids.slice();
        [order[index], order[index + step]] = [order[index + step], order[index]];
        draft.manualOrder[groupId] = order;
        render();
      };
      table.forEach((item, index) => {
        const stored = rows.find(entry => entry.teamId === item.teamId);
        const set = key => value => { stored[key] = value; render(); };
        const sameAbove = index > 0 && table[index - 1].tied && table[index - 1].p === item.p;
        const sameBelow = index < table.length - 1 && table[index + 1].tied && table[index + 1].p === item.p;
        box.appendChild(el('div', { class: 'standings-row' }, [
          el('span', { class: 'standings-pos', style: item.zone ? `box-shadow: inset 4px 0 0 ${item.zone.color}` : null, title: item.zone ? item.zone.name : '', text: `${item.position}${item.guaranteed ? '•' : ''}` }),
          el('span', { class: 'standings-team', text: `${item.abbr} ${item.name}` }),
          numberInput(stored.w, set('w')), numberInput(stored.d, set('d')), numberInput(stored.l, set('l')), numberInput(stored.gf, set('gf')), numberInput(stored.ga, set('ga')),
          el('b', { text: String(item.p) }), el('span', { text: String(item.j) }), el('span', { text: String(item.sg) }),
          // Vaga garantida (ex.: campeão de outra competição): a cor da faixa escolhida em qualquer posição.
          el('select', { class: 'standings-guaranteed', title: 'Vaga garantida', onchange: event => { if (event.target.value) stored.guaranteed = event.target.value; else delete stored.guaranteed; render(); } },
            [el('option', { value: '', text: 'Vaga garantida: —' }), ...draft.format.zones.filter(zone => zone.name).map(zone => el('option', { value: zone.name, text: zone.name, selected: stored.guaranteed === zone.name }))]),
          el('span', { class: 'standings-actions' }, [
            item.tied && sameAbove ? el('button', { class: 'chip small', text: '↑', title: 'Empate total: passar à frente', onclick: () => moveTied(item.teamId, -1) }) : null,
            item.tied && sameBelow ? el('button', { class: 'chip small', text: '↓', title: 'Empate total: passar para trás', onclick: () => moveTied(item.teamId, 1) }) : null,
            el('button', { class: 'chip small', text: '×', title: 'Tirar da tabela', onclick: () => { draft.standings[groupId] = rows.filter(entry => entry.teamId !== item.teamId); render(); } })
          ])
        ]));
      });
      // Adicionar times (participantes da competição que ainda não estão em nenhuma tabela dela).
      // Só as tabelas em uso contam: as dos grupos (com grupos) ou a única.
      const activeKeys = groups().length ? groups().map(group => group.id) : ['main'];
      const inAny = new Set(activeKeys.flatMap(key => draft.standings[key] || []).map(entry => entry.teamId));
      const candidates = (options.getParticipants ? options.getParticipants() : []).filter(id => teams.has(id) && !inAny.has(id));
      const add = el('select', { class: 'standings-add' }, [el('option', { value: '', text: candidates.length ? 'Escolha o time' : 'Todos os participantes já estão na tabela' }), ...candidates.map(id => el('option', { value: id, text: teams.get(id).name }))]);
      const blankRow = teamId => ({ teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 });
      box.appendChild(el('div', { class: 'standings-line' }, [
        add,
        el('button', { class: 'chip small', text: '+ time', onclick: () => { if (add.value) { rows.push(blankRow(add.value)); render(); } } }),
        el('button', { class: 'chip small', text: 'Adicionar todos os participantes', disabled: !candidates.length, onclick: () => { candidates.forEach(id => rows.push(blankRow(id))); render(); } })
      ]));
      if (!(options.getParticipants && options.getParticipants().length)) box.appendChild(el('p', { class: 'hint', text: 'Marque os participantes da competição acima para montar a tabela.' }));
    }

    function render() {
      if (!draft || !$('#catalogStandings')) return;
      renderFormat();
      renderStandings();
    }

    function bind() {
      $('#catalogCompetitionTemplateApply').addEventListener('click', () => { draft.format = S().applyTemplate(draft.format, $('#catalogCompetitionTemplate').value); render(); });
      $('#catalogCompetitionPointsWin').addEventListener('change', event => { draft.format.points.win = Math.max(0, Math.min(10, Math.round(Number(event.target.value) || 0))); render(); });
      $('#catalogCompetitionPointsDraw').addEventListener('change', event => { draft.format.points.draw = Math.max(0, Math.min(10, Math.round(Number(event.target.value) || 0))); render(); });
      $('#catalogStandingsGroup').addEventListener('change', event => { groupId = event.target.value; render(); });
    }

    return { load, value, restore, render, bind };
  }

  window.PlacarCatalogStandings = { create };
})();
