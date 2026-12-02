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
    let competition = {};
    let picked = null;
    const groupDraft = () => ({ ...competition, ...options.getGroupDraft?.(), knockout: draft, participantIds: options.getParticipants?.() || competition.participantIds || [] });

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

    function load(item) {
      competition = item || {};
      picked = null;
      draft = copy({ ...K().defaultKnockout(), ...((competition && competition.knockout) || {}) });
      phaseKey = '';
      render();
    }

    function value() {
      const knockout = copy(draft || K().defaultKnockout());
      const keep = K().phaseList(knockout).map(phase => [phase.key, Array.from({ length: phase.ties }, (_, index) => ((knockout.ties || {})[phase.key] || [])[index] || K().emptyTie(phase.key, index))]);
      knockout.ties = Object.fromEntries(keep);
      if (knockout.tiebreaks) {
        const cleanTb = Object.fromEntries(Object.entries(knockout.tiebreaks).filter(([, v]) => ['none', 'penalties', 'extra_penalties', 'extra'].includes(v)));
        if (Object.keys(cleanTb).length) knockout.tiebreaks = cleanTb;
        else delete knockout.tiebreaks;
      }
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
      const automatic = draft.seeding === 'groups';
      $('#catalogKnockoutGroupSettings').hidden = !automatic;
      const feed = Boolean(competition.sofaCupEnabled);
      for (const field of ['Enabled', 'Seeding', 'Start', 'Third', 'ApplyTemplate', 'Template', 'GroupsFinished']) {
        $('#catalogKnockout' + field).disabled = feed;
      }
      $('#catalogKnockoutSeeding').value = automatic ? 'groups' : 'manual';
      $('#catalogKnockoutGroupsFinished').checked = Boolean(draft.groupsFinished);
      $('#catalogKnockoutSeedInfo').textContent = competition.sofaCupEnabled ? 'A chave do SofaScore está ligada e tem prioridade sobre os grupos.'
        : automatic ? 'Aplique um modelo para os grupos cadastrados. Confirme o término da fase para preencher as vagas. Grupos com jogos agendados no modo por partidas continuam pendentes. Um time escolhido à mão tem prioridade.'
          : 'Escolha os times da primeira fase. Nas fases seguintes os vencedores avançam automaticamente.';
      $('#catalogKnockoutThird').checked = Boolean(draft.thirdPlace);
      const legs = $('#catalogKnockoutLegs');
      legs.textContent = '';
      phases().forEach(phase => legs.appendChild(el('label', {}, [
        document.createTextNode(phase.name),
        el('select', { disabled: feed, onchange: event => { draft.legs[phase.key] = Number(event.target.value); render(); } }, [
          el('option', { value: '2', text: 'Ida e volta', selected: draft.legs[phase.key] === 2 }),
          el('option', { value: '1', text: 'Jogo único', selected: draft.legs[phase.key] !== 2 })
        ])
      ])));
      const tbWrap = $('#catalogKnockoutTiebreaks');
      if (tbWrap) {
        tbWrap.textContent = '';
        const tbMap = draft.tiebreaks || {};
        const tbOpts = [
          ['', 'Padrão da competição'],
          ['penalties', 'Direto para pênaltis'],
          ['extra_penalties', 'Prorrogação e pênaltis'],
          ['extra', 'Somente prorrogação'],
          ['none', 'Sem desempate']
        ];
        phases().forEach(phase => tbWrap.appendChild(el('label', {}, [
          document.createTextNode(phase.name),
          el('select', {
            disabled: feed,
            onchange: event => {
              draft.tiebreaks = draft.tiebreaks || {};
              if (event.target.value) draft.tiebreaks[phase.key] = event.target.value;
              else delete draft.tiebreaks[phase.key];
            }
          }, tbOpts.map(([val, text]) => el('option', { value: val, text, selected: (tbMap[phase.key] || '') === val })))
        ])));
      }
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
      const data = groupDraft();
      const resolved = K().resolveKnockout(data, options.getCatalog?.()).phases.find(phase => phase.key === key);
      const stored = draft.ties[key];
      const teams = teamsById();
      const label = id => (teams.get(id) ? teams.get(id).abbr || teams.get(id).name : '');
      const first = phases()[0].key === key;
      const editable = first && !competition.sofaCupEnabled;
      const slots = draft.slots?.[key];
      function swap(from, to) {
        if (!editable || !from || from.key !== key || (from.index === to.index && from.side === to.side)) return;
        const a = stored[from.index], b = stored[to.index];
        if (!a || !b) return;
        if ([a, b].some(row => row.leg1 || row.leg2 || row.penalties || row.winnerId)) {
          $('#catalogKnockoutSeedInfo').textContent = 'Para trocar estas vagas, retire primeiro o resultado dos confrontos envolvidos.';
          return;
        }
        [a[from.side + 'Id'], b[to.side + 'Id']] = [b[to.side + 'Id'], a[from.side + 'Id']];
        if (slots) {
          const left = slots[from.index] ||= {}, right = slots[to.index] ||= {};
          [left[from.side], right[to.side]] = [right[to.side] || null, left[from.side] || null];
        }
        picked = null;
        render();
      }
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
          const position = side === 'homeId' ? 'home' : 'away';
          const seed = slots?.[index]?.[position];
          const group = data.format?.groups?.find(item => item.id === seed?.group);
          const source = seed?.thirdRank ? `${seed.thirdRank}º melhor terceiro` : group ? `${seed.position}º · ${group.name}` : 'Vaga pendente';
          const blank = first && draft.seeding === 'groups' && !competition.sofaCupEnabled ? [source, label(auto)].filter(Boolean).join(' · ')
            : first ? '— escolher —' : `${label(auto) || 'A definir'} · automático`;
          const select = el('select', { onchange: event => set({ [side]: event.target.value }) }, [
            el('option', { value: '', text: blank }),
            ...ids.map(id => el('option', { value: id, text: teams.has(id) ? teams.get(id).name : id, selected: id === current }))
          ]);
          if (!editable) return select;
          const target = { key, index, side: position };
          const handle = el('button', { type: 'button', class: 'chip small', draggable: 'true',
            text: '↔', title: 'Arraste ou escolha duas vagas para trocar',
            'aria-label': `Trocar vaga do ${position === 'home' ? 'mandante' : 'visitante'} no jogo ${index + 1}`,
            'aria-pressed': String(picked?.key === key && picked.index === index && picked.side === position),
            onclick: () => {
              if (picked && (picked.index !== index || picked.side !== position)) swap(picked, target);
              else { picked = picked ? null : target; render(); }
            },
            ondragstart: event => { picked = target; event.dataTransfer.setData('text/plain', 'placar-vaga'); },
            ondragend: () => { picked = null; }
          });
          return el('div', { class: 'knockout-slot', ondragover: event => { if (picked) event.preventDefault(); },
            ondrop: event => { event.preventDefault(); swap(picked, target); } }, [handle, select]);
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
      if (competition.sofaCupEnabled) {
        $('#catalogKnockoutBody').querySelectorAll('input, select').forEach(field => { field.disabled = true; });
      }
    }

    function bind() {
      $('[data-competition-tab="knockout"]')?.addEventListener('click', render);
      $('#catalogKnockoutSeeding').addEventListener('change', event => { draft.seeding = event.target.value; picked = null; render(); });
      $('#catalogKnockoutGroupsFinished').addEventListener('change', event => { draft.groupsFinished = event.target.checked; render(); });
      $('#catalogKnockoutApplyTemplate').addEventListener('click', () => {
        const groups = groupDraft().format?.groups || [];
        const model = K().groupTemplate(groups, $('#catalogKnockoutTemplate').value);
        if (!model) {
          $('#catalogKnockoutSeedInfo').textContent = `A competição tem ${groups.length} grupo(s). Escolha o modelo correspondente ou ajuste os grupos em Classificação.`;
          return;
        }
        if (draft.startPhase !== model.phase && phases().some(phase => !K().phaseList({ ...draft, startPhase: model.phase }).some(next => next.key === phase.key)
          && draft.ties[phase.key]?.some(tie => tie.homeId || tie.awayId || tie.leg1 || tie.leg2 || tie.winnerId || tie.penalties))) {
          $('#catalogKnockoutSeedInfo').textContent = 'O modelo retiraria uma fase com confrontos preenchidos. Revise a fase de início antes de aplicar.';
          return;
        }
        draft.startPhase = model.phase;
        (draft.slots ||= {})[model.phase] = model.slots;
        phaseKey = model.phase; picked = null;
        render();
      });
      $('#catalogKnockoutEnabled').addEventListener('change', event => { draft.enabled = event.target.checked; render(); });
      $('#catalogKnockoutStart').addEventListener('change', event => { draft.startPhase = event.target.value; render(); });
      $('#catalogKnockoutThird').addEventListener('change', event => { draft.thirdPlace = event.target.checked; render(); });
    }

    return { load, value, restore, render, bind };
  }

  window.PlacarCatalogKnockout = { create };
})();
