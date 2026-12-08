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
    let view = 'sure';
    // Posição de grupo escolhida (clique) ou arrastada para pôr numa vaga: { group, position }.
    let pickedSeed = null;
    let dragSeed = null;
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
      // Só um número digitado: espera o outro (redesenhar agora apagaria o que foi digitado).
      const changed = () => { const score = K().scoreDraft(home.value, away.value); if (score !== undefined) onchange(score); };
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
      // Põe uma posição de grupo numa vaga (confronto com resultado fica travado).
      function place(target, seed) {
        if (!editable || !seed) return;
        const result = K().placeSeed(draft, key, target.index, target.side, seed);
        pickedSeed = null; dragSeed = null; picked = null;
        render();
        // Depois do redesenho (que reescreve a frase de ajuda).
        if (!result.ok) $('#catalogKnockoutSeedInfo').textContent = result.reason;
      }
      const participants = (options.getParticipants ? options.getParticipants() : []).filter(id => teams.has(id));
      const twoLegs = resolved.legs === 2;
      const box = $('#catalogKnockoutTies');
      box.textContent = '';
      box.classList.toggle('single-leg', !twoLegs);
      if (editable && draft.seeding === 'groups') positionsBox(box, data, stored.length, slots);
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
          const source = seedLabel(seed, data) || (group ? `${seed.position}º · ${group.name}` : 'Vaga pendente');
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
              if (pickedSeed) { place(target, pickedSeed); return; }
              if (picked && (picked.index !== index || picked.side !== position)) swap(picked, target);
              else { picked = picked ? null : target; render(); }
            },
            ondragstart: event => { picked = target; event.dataTransfer.setData('text/plain', 'placar-vaga'); },
            ondragend: () => { picked = null; }
          });
          return el('div', { class: `knockout-slot${pickedSeed ? ' can-drop' : ''}`, ondragover: event => { if (picked || dragSeed) event.preventDefault(); },
            ondrop: event => { event.preventDefault(); if (dragSeed) place(target, dragSeed); else swap(picked, target); } }, [handle, select]);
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
        box.appendChild(datesRow(raw, tie, twoLegs, label));
      });
      if (twoLegs) box.appendChild(el('p', { class: 'hint', text: 'Na volta os times trocam de mando, mas os gols são digitados na mesma ordem: mandante da ida à esquerda.' }));
      if (first && !participants.length) box.appendChild(el('p', { class: 'hint', text: 'Marque os participantes da competição acima para escolher os times.' }));
    }

    // Lista de todas as posições de cada grupo (1º…Nº) para arrastar (ou clicar e depois clicar na vaga) para qualquer vaga.
    function positionsBox(box, data, count, slots) {
      const groups = (data.format?.groups || []).length ? data.format.groups : [{ id: 'main', name: 'Tabela' }];
      const size = Math.max(2, Number(data.format?.plan?.teamsPerGroup) || 4);
      const list = Array.from({ length: count }, (_, index) => slots?.[index]);
      const used = new Set(list.flatMap(pair => ['home', 'away'].map(side => pair?.[side]?.group ? pair[side].group + ':' + pair[side].position : '')));
      const wrap = el('div', { class: 'knockout-positions', id: 'catalogKnockoutPositions' }, [
        el('p', { class: 'hint', text: pickedSeed ? `Agora clique no ↔ da vaga onde entra o ${seedLabel(pickedSeed, data)}.` : 'Arraste uma posição até a vaga (ou clique nela e depois no ↔ da vaga). Jogo com resultado fica travado.' })
      ]);
      groups.forEach(group => wrap.appendChild(el('div', { class: 'kp-group' }, [
        el('b', { text: group.name || 'Tabela' }),
        ...Array.from({ length: size }, (_, i) => {
          const seed = { group: group.id, position: i + 1 };
          const chosen = pickedSeed && pickedSeed.group === seed.group && pickedSeed.position === seed.position;
          return el('button', { type: 'button', draggable: 'true', class: `chip small kp-chip${used.has(seed.group + ':' + seed.position) ? ' used' : ''}${chosen ? ' picked' : ''}`,
            text: seedLabel(seed, data), title: 'Arraste para uma vaga da chave', 'aria-pressed': String(Boolean(chosen)),
            onclick: () => { pickedSeed = chosen ? null : seed; picked = null; render(); },
            ondragstart: event => { dragSeed = seed; event.dataTransfer.setData('text/plain', 'placar-posicao'); },
            ondragend: () => { dragSeed = null; } });
        })
      ])));
      const warn = K().slotWarnings(list);
      const lines = [
        warn.repeated.length ? 'Posição em duas vagas: ' + warn.repeated.map(item => { const [g, p] = item.split(':'); return seedLabel({ group: g, position: Number(p) }, data); }).join(', ') + '.' : '',
        warn.empty ? (warn.empty === 1 ? '1 vaga vazia.' : warn.empty + ' vagas vazias.') : ''
      ].filter(Boolean);
      if (lines.length) wrap.appendChild(el('p', { class: 'knockout-warn', role: 'status', text: lines.join(' ') }));
      box.appendChild(wrap);
    }

    // "1º A", "3º melhor 2", "3º de A, B ou C": de onde vem o time da vaga (letra pela ordem dos grupos).
    function seedLabel(seed, data) {
      if (!seed) return '';
      const groups = data.format?.groups || [];
      const letter = id => { const index = groups.findIndex(item => item.id === id); return index < 0 ? '?' : String.fromCharCode(65 + index); };
      if (seed.thirdRank) return `${(Number(data.format?.plan?.direct) || 2) + 1}º melhor ${seed.thirdRank}`;
      if (seed.thirdFrom && groups.length > 3 && seed.thirdFrom.length === groups.length - 1) {
        const out = groups.find(item => !seed.thirdFrom.includes(item.id));
        return `${(Number(data.format?.plan?.direct) || 2) + 1}º (não do ${letter(out.id)})`;
      }
      if (seed.thirdFrom) { const list = seed.thirdFrom.map(letter); return `${(Number(data.format?.plan?.direct) || 2) + 1}º de ${list.length > 1 ? list.slice(0, -1).join(', ') + ' ou ' + list[list.length - 1] : list[0]}`; }
      if (seed.group) return seed.group === 'main' || groups.length === 1 ? `${seed.position}º` : `${seed.position}º ${letter(seed.group)}`;
      return '';
    }

    const localDate = seconds => {
      if (!seconds) return '';
      const d = new Date(seconds * 1000), pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const shortDate = seconds => (seconds ? new Date(seconds * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '');

    // Data, hora e local de cada jogo do confronto (vão para Próximos jogos, letreiro e Preparar jogo).
    function datesRow(raw, tie, twoLegs, label) {
      const legs = twoLegs ? [[1, 'Ida', tie.homeId], [2, 'Volta', tie.awayId]] : [[1, 'Jogo', tie.homeId]];
      return el('div', { class: 'knockout-dates' }, legs.map(([n, name, homeId]) => el('span', { class: 'knockout-leg' }, [
        el('b', { text: name }),
        el('input', { type: 'datetime-local', value: localDate(raw[`leg${n}At`]), 'aria-label': `${name}: data e hora`, onchange: event => {
          const at = event.target.value ? Math.floor(new Date(event.target.value).getTime() / 1000) : 0;
          if (at) raw[`leg${n}At`] = at; else delete raw[`leg${n}At`];
          render();
        } }),
        el('input', { type: 'text', maxlength: 60, placeholder: 'Local (opcional)', value: raw[`leg${n}Venue`] || '', 'aria-label': `${name}: local`, onchange: event => {
          const venue = event.target.value.trim().slice(0, 60);
          if (venue) raw[`leg${n}Venue`] = venue; else delete raw[`leg${n}Venue`];
        } }),
        homeId ? el('small', { text: `mando: ${label(homeId)}` }) : null
      ])));
    }

    // Chave desenhada: "Só o que já é certo" (o que vai ao ar) ou "Como está agora" (quem vai passando, em itálico).
    function renderBracket() {
      const box = $('#catalogKnockoutBracket');
      if (!box) return;
      box.textContent = '';
      const data = groupDraft();
      const catalog = options.getCatalog?.();
      const resolved = view === 'now' ? K().provisionalKnockout(data, catalog) : K().resolveKnockout(data, catalog);
      const teams = teamsById();
      const name = id => (teams.get(id) ? teams.get(id).name : '');
      const first = phases()[0].key;
      box.appendChild(el('div', { class: 'kb-head' }, [
        el('span', { class: 'hint', text: 'Mostrar' }),
        el('div', { class: 'kb-seg' }, [['sure', 'Só o que já é certo'], ['now', 'Como está agora']].map(([key, text]) => el('button', {
          type: 'button', class: view === key ? 'active' : '', 'aria-pressed': String(view === key), 'data-bracket-view': key, text, onclick: () => { view = key; render(); }
        })))
      ]));
      box.appendChild(el('p', { class: 'kb-lock', text: view === 'now'
        ? '🔒 Ninguém sobe de fase no meio do confronto. Em itálico: quem está passando agora; só aqui no painel. Entra de verdade quando o confronto termina.'
        : '🔒 Ninguém sobe de fase no meio do confronto: o time só aparece na fase seguinte quando o confronto termina.' }));
      const grid = el('div', { class: 'kb-grid' });
      resolved.phases.filter(phase => phase.key !== 'third').forEach(phase => {
        const column = el('div', { class: 'kb-col' }, [el('b', { class: 'kb-title', text: phase.name })]);
        phase.ties.forEach((tie, index) => {
          const seed = phase.key === first ? draft.slots?.[first]?.[index] : null;
          const agg = tie.result?.aggregate;
          const side = (id, which, tag) => {
            const provisional = view === 'now' && (which === 'home' ? tie.provisionalHome : tie.provisionalAway);
            const prev = phase.key !== first ? `Venc. jogo ${index * 2 + (which === 'home' ? 1 : 2)}` : '';
            return el('div', { class: `kb-side${provisional ? ' provisional' : ''}${!id ? ' empty' : ''}${tie.result?.winnerId && tie.result.winnerId === id ? ' winner' : ''}` }, [
              tag ? el('span', { class: 'kb-tag', text: tag }) : null,
              el('span', { class: 'kb-name', text: name(id) || prev || 'A definir' }),
              agg && id ? el('span', { class: 'kb-score', text: String(agg[which]) }) : null
            ]);
          };
          const ties = draft.ties[phase.key] || [];
          const raw = ties[index] || {};
          const dates = [raw.leg1At ? `${phase.legs === 2 ? 'Ida ' : ''}${shortDate(raw.leg1At)}` : '', phase.legs === 2 && raw.leg2At ? `Volta ${shortDate(raw.leg2At)}` : ''].filter(Boolean).join(' · ');
          column.appendChild(el('button', { type: 'button', class: 'kb-tie', title: 'Abrir este confronto na lista abaixo', onclick: () => { phaseKey = phase.key; render(); $('#catalogKnockoutTies')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, [
            side(tie.homeId, 'home', seedLabel(seed?.home, data)),
            side(tie.awayId, 'away', seedLabel(seed?.away, data)),
            el('small', { text: dates || 'Data a definir' })
          ]));
        });
        grid.appendChild(column);
      });
      box.appendChild(grid);
      if (data.knockout?.thirdPlaceMode === 'shared') box.appendChild(el('p', { class: 'hint', text: 'Terceiro lugar: os dois que perderem na semifinal ficam em 3º, sem jogo.' }));
    }

    function render() {
      if (!draft || !$('#catalogKnockoutTies')) return;
      ensureTies();
      renderFormat();
      renderBracket();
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

    // Aba Formato mexe neste mesmo rascunho.
    function mutate(fn) { if (!draft) draft = copy(K().defaultKnockout()); fn(draft); render(); }

    return { load, value, restore, render, bind, mutate };
  }

  window.PlacarCatalogKnockout = { create };
})();
