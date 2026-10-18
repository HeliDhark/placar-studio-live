(function () {
  'use strict';

  // Banco esportivo: editor do mata-mata de uma competição (rascunho salvo junto com a competição).
  const K = () => window.PlacarKnockout;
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

  function create(options = {}) {
    let draft = null;
    let phaseKey = '';

    const phases = () => K().phaseList(draft);
    const currentPhase = () => (phases().some(phase => phase.key === phaseKey) ? phaseKey : phases()[0].key);
    // Garante a quantidade certa de confrontos em cada fase da lista (as fases que saíram ficam guardadas no rascunho).
    function ensureTies() {
      draft.ties = draft.ties || {};
      phases().forEach(phase => {
        const list = draft.ties[phase.key] || (draft.ties[phase.key] = []);
        for (let index = list.length; index < phase.ties; index += 1) list.push(K().emptyTie(phase.key, index));
      });
    }

    function load(competition) {
      draft = copy({ ...K().defaultKnockout(), ...((competition && competition.knockout) || {}) });
      phaseKey = '';
      render();
    }

    function value() {
      const knockout = copy(draft || K().defaultKnockout());
      const keep = K().phaseList(knockout).map(phase => [phase.key, Array.from({ length: phase.ties }, (_, index) => ((knockout.ties || {})[phase.key] || [])[index] || K().emptyTie(phase.key, index))]);
      knockout.ties = Object.fromEntries(keep);
      return { knockout };
    }

    // Devolve um rascunho guardado (a tela do Banco se redesenhou sem a ficha ter mudado).
    function restore(saved) {
      draft = copy(saved.knockout || saved);
      render();
    }

    function teamsById() {
      const catalog = options.getCatalog ? options.getCatalog() : { teams: [] };
      return new Map((catalog.teams || []).map(team => [team.id, team]));
    }

    function renderFormat() {
      $('#catalogKnockoutEnabled').checked = Boolean(draft.enabled);
      $('#catalogKnockoutBody').style.display = draft.enabled ? '' : 'none';
      $('#catalogKnockoutStart').value = draft.startPhase;
      $('#catalogKnockoutThird').checked = Boolean(draft.thirdPlace);
      const legs = $('#catalogKnockoutLegs');
      legs.textContent = '';
      phases().forEach(phase => legs.appendChild(el('label', {}, [
        document.createTextNode(phase.name),
        el('select', { onchange: event => { draft.legs[phase.key] = Number(event.target.value); render(); } }, [
          el('option', { value: '2', text: 'Ida e volta', selected: draft.legs[phase.key] === 2 }),
          el('option', { value: '1', text: 'Jogo único', selected: draft.legs[phase.key] !== 2 })
        ])
      ])));
      const tabs = $('#catalogKnockoutTabs');
      tabs.textContent = '';
      phases().forEach(phase => tabs.appendChild(el('button', { type: 'button', class: `chip${phase.key === currentPhase() ? ' active' : ''}`, text: phase.name, onclick: () => { phaseKey = phase.key; render(); } })));
    }

    // Dois campos de gols (vazio = jogo ainda não disputado).
    function scoreInputs(score, onchange) {
      const field = value => el('input', { type: 'number', min: 0, max: 99, class: 'standings-number', value: score ? String(value) : '' });
      const home = field(score && score.home);
      const away = field(score && score.away);
      const changed = () => onchange(K().parseScore(home.value, away.value));
      home.addEventListener('change', changed);
      away.addEventListener('change', changed);
      return el('span', { class: 'knockout-score' }, [home, el('span', { text: '×' }), away]);
    }

    function renderTies() {
      const key = currentPhase();
      const resolved = K().resolveKnockout({ knockout: draft }).phases.find(phase => phase.key === key);
      const stored = draft.ties[key];
      const teams = teamsById();
      const label = id => (teams.get(id) ? teams.get(id).abbr || teams.get(id).name : '');
      const first = phases()[0].key === key;
      const participants = (options.getParticipants ? options.getParticipants() : []).filter(id => teams.has(id));
      const twoLegs = resolved.legs === 2;
      const box = $('#catalogKnockoutTies');
      box.textContent = '';
      box.classList.toggle('single-leg', !twoLegs);
      box.appendChild(el('div', { class: 'knockout-row knockout-head' }, ['Jogo', 'Mandante', 'Visitante', twoLegs ? 'Ida' : 'Placar', twoLegs ? 'Volta' : null, 'Pênaltis', 'Quem passa', 'Resultado']
        .filter(text => text !== null).map(text => el('span', { text }))));
      resolved.ties.forEach((tie, index) => {
        const raw = stored[index];
        const set = changes => { Object.assign(raw, changes); render(); };
        // Fase de início: o operador escolhe; nas seguintes, o automático é o time que avançou.
        const teamSelect = (side, auto) => {
          const current = raw[side];
          const ids = [...new Set([...participants, ...(current ? [current] : [])])];
          const blank = first ? '— escolher —' : `${label(auto) || 'A definir'} · automático`;
          return el('select', { onchange: event => set({ [side]: event.target.value }) }, [
            el('option', { value: '', text: blank }),
            ...ids.map(id => el('option', { value: id, text: teams.has(id) ? teams.get(id).name : id, selected: id === current }))
          ]);
        };
        const autoHome = tie.autoHome ? tie.homeId : '';
        const autoAway = tie.autoAway ? tie.awayId : '';
        const result = tie.result;
        const summary = [
          result.aggregate && twoLegs ? `Agregado ${result.aggregate.home} × ${result.aggregate.away}` : '',
          result.winnerId ? `passa ${label(result.winnerId)}${result.decidedBy === 'manual' ? ' (manual)' : ''}` : 'a definir'
        ].filter(Boolean).join(' · ');
        box.appendChild(el('div', { class: 'knockout-row' }, [
          el('span', { class: 'knockout-number', text: String(index + 1) }),
          teamSelect('homeId', autoHome),
          teamSelect('awayId', autoAway),
          scoreInputs(raw.leg1, score => set({ leg1: score })),
          twoLegs ? scoreInputs(raw.leg2, score => set({ leg2: score })) : null,
          scoreInputs(raw.penalties, score => set({ penalties: score })),
          el('select', { title: 'Quem passa', onchange: event => set({ winnerId: event.target.value }) }, [
            el('option', { value: '', text: 'Automático' }),
            ...[tie.homeId, tie.awayId].filter(Boolean).map(id => el('option', { value: id, text: label(id), selected: raw.winnerId === id }))
          ]),
          el('span', { class: 'knockout-result', text: summary })
        ]));
      });
      if (twoLegs) box.appendChild(el('p', { class: 'hint', text: 'Na volta os times trocam de mando, mas os gols são digitados na mesma ordem: mandante da ida à esquerda.' }));
      if (first && !participants.length) box.appendChild(el('p', { class: 'hint', text: 'Marque os participantes da competição acima para escolher os times.' }));
    }

    function render() {
      if (!draft || !$('#catalogKnockoutTies')) return;
      ensureTies();
      renderFormat();
      renderTies();
    }

    function bind() {
      $('#catalogKnockoutEnabled').addEventListener('change', event => { draft.enabled = event.target.checked; render(); });
      $('#catalogKnockoutStart').addEventListener('change', event => { draft.startPhase = event.target.value; render(); });
      $('#catalogKnockoutThird').addEventListener('change', event => { draft.thirdPlace = event.target.checked; render(); });
    }

    return { load, value, restore, render, bind };
  }

  window.PlacarCatalogKnockout = { create };
})();
