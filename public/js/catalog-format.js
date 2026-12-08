(function () {
  'use strict';

  // Banco esportivo › competição: abas Formato e Grupos (editor didático). Não tem rascunho próprio: mexe nos
  // rascunhos da Classificação (formato, grupos, times de cada grupo) e do Mata-mata, que já são salvos juntos.
  const S = () => window.PlacarStandings;
  const K = () => window.PlacarKnockout;
  const $ = selector => document.querySelector(selector);
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    });
    children.forEach(child => child && node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child));
    return node;
  };
  const KINDS = [
    ['league', 'Pontos corridos', 'Todos contra todos, uma tabela'],
    ['groups', 'Grupos + mata-mata', 'Copa do Mundo, Libertadores'],
    ['cup', 'Só mata-mata', 'Copa do Brasil'],
    ['league_cup', 'Liga + mata-mata', 'Champions: tabela única e chave']
  ];
  const PHASE_BY_TOTAL = { 64: 'r64', 32: 'r32', 16: 'r16', 8: 'qf', 4: 'sf' };
  const BADGES = { first: ['1º garantido', 'first'], in: ['Classificado', 'in'], third: ['Depende dos 3º', 'third'], out: ['Fora', 'out'] };
  const letter = index => String.fromCharCode(65 + index);
  const defaultPlan = () => ({ kind: 'groups', teamsPerGroup: 4, direct: 2, thirds: 0, thirdsMode: 'direct', groupLegs: 1 });

  function create(options = {}) {
    let picked = '';
    let openTeam = '';
    let thirdStyle = 'rank';
    // Cruzamento escolhido em Montar a chave: 'auto' (melhores × piores), a chave de um par pronto (crossPairings) ou 'free'.
    let cross = 'auto';
    let note = null;
    const standings = () => options.standings;
    const knockout = () => options.knockout;
    const catalog = () => (options.getCatalog ? options.getCatalog() : { teams: [] });
    const participants = () => (options.getParticipants ? options.getParticipants() : []);
    const teams = () => new Map((catalog().teams || []).map(team => [team.id, team]));
    const composite = () => ({ ...(options.getCompetition?.() || {}), ...standings().value(), ...(options.matches?.value() || {}), ...knockout().value(), participantIds: participants() });
    const planOf = format => ({ ...defaultPlan(), ...(format.plan || {}), ...(format.plan ? {} : { kind: (format.groups || []).length ? 'groups' : 'league' }) });
    const name = id => teams().get(id)?.name || id;

    // Mudanças sempre pelos editores donos do rascunho; depois redesenha as duas abas.
    const editFormat = fn => { note = null; standings().mutate(draft => { draft.format.plan = planOf(draft.format); fn(draft, draft.format.plan); }); render(); };
    const editKnockout = fn => { note = null; knockout().mutate(fn); render(); };

    function setGroupCount(count) {
      editFormat(draft => {
        const groups = draft.format.groups;
        if (!groups.length && count > 0 && (draft.standings.main || []).length) {
          message('Esta competição tem uma tabela única com times. Criar grupos deixaria essa tabela vazia no ar. Para dividir em grupos, primeiro tire esses times da tabela (aba Classificação).');
          return;
        }
        while (groups.length < count) {
          const used = new Set(groups.map(group => group.id));
          let next = groups.length + 1;
          while (used.has(`grupo_${next}`)) next += 1;
          groups.push({ id: `grupo_${next}`, name: `Grupo ${letter(groups.length)}` });
        }
        while (groups.length > count) {
          const last = groups[groups.length - 1];
          if ((draft.standings[last.id] || []).length) { message(`Tire os times do ${last.name} (aba Grupos) antes de apagar o grupo.`); break; }
          groups.pop();
          delete draft.standings[last.id]; delete draft.manualOrder[last.id]; delete draft.fixedOrder[last.id];
        }
      });
    }

    function message(text, warn = true) {
      note = { text, warn };
      const box = $('#catalogFormatMessage');
      if (box) { box.textContent = text; box.classList.toggle('warn', warn); }
    }

    function stepper(label, value, min, max, onchange, note = '') {
      const set = next => onchange(Math.max(min, Math.min(max, next)));
      return el('div', { class: 'cf-step' }, [
        el('span', { class: 'cf-step-label', text: label }),
        el('div', { class: 'cf-step-row' }, [
          el('button', { type: 'button', class: 'cf-btn', text: '−', 'aria-label': `${label}: menos`, disabled: value <= min, onclick: () => set(value - 1) }),
          el('b', { text: String(value) }),
          el('button', { type: 'button', class: 'cf-btn', text: '+', 'aria-label': `${label}: mais`, disabled: value >= max, onclick: () => set(value + 1) })
        ]),
        note ? el('small', { text: note }) : null
      ]);
    }

    // Grupos: proteção da tabela única. Se a competição já tem uma tabela com times (ex.: veio do SofaScore), o + fica
    // travado e o aviso aparece ao lado, dizendo o que fazer; criar grupos ali esvaziaria a tabela no ar.
    function groupStepper(draft, groups) {
      const mainRows = (draft.standings.main || []).length;
      const box = stepper('Grupos', groups.length, 1, 16, setGroupCount);
      if (!groups.length && mainRows) {
        const plus = box.querySelector('[aria-label="Grupos: mais"]');
        if (plus) plus.disabled = true;
        box.appendChild(el('small', { class: 'cf-warn', text: `Esta competição já tem uma tabela única com ${mainRows} times. Para dividir em grupos, primeiro tire esses times da tabela (aba Classificação, botão × em cada linha).` }));
      }
      return box;
    }

    function segmented(choices, current, onchange) {
      return el('div', { class: 'cf-seg' }, choices.map(([value, text]) => el('button', {
        type: 'button', class: value === current ? 'active' : '', 'aria-pressed': String(value === current), text, onclick: () => onchange(value)
      })));
    }

    function drawing(kind) {
      const bars = { league: 'cf-draw-league', groups: 'cf-draw-groups', cup: 'cf-draw-cup', league_cup: 'cf-draw-lc' }[kind];
      return el('div', { class: `cf-draw ${bars}` }, Array.from({ length: kind === 'groups' ? 8 : kind === 'cup' ? 3 : kind === 'league_cup' ? 2 : 5 }, () => el('i')));
    }

    // Frase que resume o formato (verde quando a conta fecha, amarela quando não).
    function summary(plan, groups) {
      if (plan.kind === 'league') return { ok: true, text: `${participants().length} times em pontos corridos${plan.groupLegs === 2 ? ', turno e returno' : ', turno único'}.` };
      if (plan.kind === 'cup') return { ok: true, text: `${participants().length} times direto no mata-mata. Monte os confrontos na aba Chave.` };
      const count = plan.kind === 'league_cup' ? 1 : groups.length;
      if (plan.kind === 'groups' && !groups.length) return { ok: false, text: (standings().value().standings.main || []).length ? 'Sem grupos: a tabela única ainda tem times (veja o aviso em "Grupos").' : 'Sem grupos ainda: use o + em "Grupos".' };
      const thirds = plan.kind === 'groups' ? plan.thirds : 0;
      const winners = plan.thirdsMode === 'playoff' ? Math.ceil(thirds / 2) : plan.thirdsMode === 'none' ? 0 : thirds;
      const total = count * plan.direct + winners;
      const phase = PHASE_BY_TOTAL[total];
      const head = plan.kind === 'league_cup' ? `${plan.teamsPerGroup} times numa tabela · ${plan.direct} passam`
        : `${count * plan.teamsPerGroup} times em ${count} grupos de ${plan.teamsPerGroup} · ${count * plan.direct} diretos`;
      const extra = winners ? (plan.thirdsMode === 'playoff' ? ` + ${winners} da repescagem dos terceiros` : ` + ${winners} terceiros`) : '';
      if (!phase) return { ok: false, text: `${head}${extra} = ${total} times: a chave não fecha (precisa de 4, 8, 16, 32 ou 64). Mude os números acima.` };
      return { ok: true, total, phase, text: `${head}${extra} = ${total} · começa nas ${K().PHASES.find(item => item.key === phase).name.toLowerCase()}.` };
    }

    function renderFormat() {
      const box = $('#catalogFormatBody');
      if (!box) return;
      const draft = standings().value();
      const format = draft.format;
      const plan = planOf(format);
      const groups = format.groups || [];
      const ko = knockout().value().knockout;
      box.textContent = '';
      const sofa = Boolean(options.getCompetition?.()?.sofaCupEnabled);
      // 1. Desenho.
      box.appendChild(el('section', { class: 'cf-card' }, [
        el('h3', { text: 'Como é a competição' }),
        el('p', { class: 'hint', text: 'Escolha o desenho; os números abaixo mudam com ele. Nada é apagado ao trocar.' }),
        el('div', { class: 'cf-kinds' }, KINDS.map(([kind, title, note]) => el('button', {
          type: 'button', class: `cf-kind${plan.kind === kind ? ' active' : ''}`, 'aria-pressed': String(plan.kind === kind), 'data-format-kind': kind,
          onclick: () => {
            editFormat((d, p) => { p.kind = kind; });
            if (kind === 'cup' || kind === 'league_cup' || kind === 'groups') editKnockout(k => { k.enabled = true; });
          }
        }, [drawing(kind), el('b', { text: title }), el('small', { text: note })]))),
        // 2. Números.
        plan.kind === 'groups' ? el('div', { class: 'cf-steps' }, [
          groupStepper(draft, groups),
          stepper('Times por grupo', plan.teamsPerGroup, 2, 40, value => editFormat((d, p) => { p.teamsPerGroup = value; p.direct = Math.min(p.direct, value); })),
          stepper('Passam direto de cada grupo', plan.direct, 1, plan.teamsPerGroup, value => editFormat((d, p) => { p.direct = value; })),
          stepper('Terceiros que também passam', plan.thirds, 0, groups.length, value => editFormat((d, p) => { p.thirds = value; }), plan.thirds ? `dos ${groups.length} terceiros, os ${plan.thirds} melhores` : 'nenhum')
        ]) : plan.kind === 'league_cup' ? el('div', { class: 'cf-steps' }, [
          stepper('Times na tabela', plan.teamsPerGroup, 2, 40, value => editFormat((d, p) => { p.teamsPerGroup = value; p.direct = Math.min(p.direct, value); })),
          stepper('Passam para o mata-mata', plan.direct, 2, plan.teamsPerGroup, value => editFormat((d, p) => { p.direct = value; }))
        ]) : null,
        (() => { const line = summary(plan, groups); return el('p', { class: `cf-summary ${line.ok ? 'ok' : 'warn'}`, id: 'catalogFormatSummary', text: (line.ok ? '✓ ' : '! ') + line.text }); })()
      ]));
      // 3. Terceiros.
      if (plan.kind === 'groups' && plan.thirds > 0) {
        const modes = [
          ['direct', 'Entram direto na chave', 'Os melhores terceiros ocupam vagas na primeira fase (ex.: 12 grupos → 24 diretos + 8 terceiros = 32).'],
          ['playoff', 'Repescagem entre eles', 'Os terceiros jogam entre si (1º × último, 2º × penúltimo do ranking). Os vencedores entram na chave. Ímpar: o melhor passa direto.'],
          ['none', 'Nenhum terceiro passa', 'Só os que passam direto entram. É o caso da Libertadores.']
        ];
        box.appendChild(el('section', { class: 'cf-card' }, [
          el('h3', { text: 'O que acontece com os terceiros' }),
          el('div', { class: 'cf-modes' }, modes.map(([mode, title, note]) => el('button', {
            type: 'button', class: `cf-mode${plan.thirdsMode === mode ? ' active' : ''}`, 'aria-pressed': String(plan.thirdsMode === mode), 'data-thirds-mode': mode,
            onclick: () => editFormat((d, p) => { p.thirdsMode = mode; })
          }, [el('b', { text: title }), el('small', { text: note })]))),
          plan.thirdsMode === 'playoff' ? el('p', { class: 'hint', text: 'A repescagem fica guardada e entra na conta acima, mas ainda não monta a chave sozinha: por enquanto, monte os confrontos na aba Chave com "Escolha manual".' }) : null
        ]));
      }
      // 4. Jogos da fase de grupos e mata-mata.
      const phases = K().phaseList(ko).filter(phase => phase.key !== 'third');
      box.appendChild(el('div', { class: 'cf-two' }, [
        plan.kind === 'cup' ? null : el('section', { class: 'cf-card' }, [
          el('h3', { text: plan.kind === 'league' ? 'Jogos da tabela' : 'Jogos da fase de grupos' }),
          segmented(plan.kind === 'league' ? [[1, 'Turno único'], [2, 'Turno e returno']] : [[1, 'Uma vez'], [2, 'Ida e volta']], plan.groupLegs, value => editFormat((d, p) => { p.groupLegs = value; })),
          el('div', { class: 'cf-steps two' }, [
            stepper('Pontos por vitória', format.points.win, 0, 10, value => editFormat(d => { d.format.points.win = value; })),
            stepper('Pontos por empate', format.points.draw, 0, 10, value => editFormat(d => { d.format.points.draw = value; }))
          ]),
          el('p', { class: 'hint', text: 'Os critérios de desempate ficam logo abaixo; as faixas coloridas, na aba Classificação.' })
        ]),
        plan.kind === 'league' ? null : el('section', { class: 'cf-card' }, [
          el('h3', { text: 'Mata-mata' }),
          ...phases.map(phase => el('div', { class: 'cf-phase' }, [
            el('b', { text: phase.name }),
            segmented([[1, 'Jogo único'], [2, 'Ida e volta']], ko.legs[phase.key] === 2 ? 2 : 1, value => editKnockout(k => { k.legs[phase.key] = value; }))
          ])),
          el('b', { class: 'cf-label', text: 'Terceiro lugar' }),
          segmented([['none', 'Não tem'], ['match', 'Jogo do 3º lugar'], ['shared', 'Dois 3º lugares (sem jogo)']],
            ko.thirdPlace ? 'match' : ko.thirdPlaceMode === 'shared' ? 'shared' : 'none',
            value => editKnockout(k => { k.thirdPlace = value === 'match'; if (value === 'shared') k.thirdPlaceMode = 'shared'; else delete k.thirdPlaceMode; })),
          el('p', { class: 'hint', text: 'Regras de um time só (vaga garantida, pontos tirados) ficam na aba Grupos: clique no time.' })
        ])
      ]));
      // 5. Montar a chave pelos números.
      if (plan.kind === 'groups' || plan.kind === 'league_cup') {
        const line = summary(plan, groups);
        box.appendChild(el('section', { class: 'cf-card cf-build' }, [
          el('div', {}, [el('h3', { text: 'Montar a chave' }), el('p', { class: 'hint', text: 'Cria as vagas da primeira fase (1º A × 2º B…). Escolha quem cruza com quem; depois, na aba Chave, dá para arrastar qualquer posição de grupo para qualquer vaga. Os times entram sozinhos quando a posição deles estiver garantida.' })]),
          crossChoice(plan, groups),
          plan.kind === 'groups' && plan.thirds > 0 && plan.thirdsMode === 'direct' ? el('label', {}, ['Terceiros na chave ', el('select', { id: 'catalogFormatThirdStyle', onchange: event => { thirdStyle = event.target.value; } }, [
            el('option', { value: 'rank', text: 'Pela ordem do ranking (3º melhor 1, 2…)', selected: thirdStyle === 'rank' }),
            el('option', { value: 'group', text: 'Pelo grupo de onde vem (3º de A, B ou C)', selected: thirdStyle === 'group' })
          ])]) : null,
          el('button', { type: 'button', class: 'button primary', id: 'catalogFormatBuild', disabled: !line.ok || sofa || (plan.kind === 'groups' && plan.thirds > 0 && plan.thirdsMode === 'playoff'), text: 'Montar a chave pelo formato', onclick: () => build(plan, groups) })
        ]));
      }
      box.appendChild(el('p', { class: `hint${note?.warn ? ' warn' : ''}`, id: 'catalogFormatMessage', role: 'status', text: note?.text || '' }));
    }

    // Cruzamentos prontos: só com grupos em número par e sem terceiros entrando direto (aí segue o automático).
    function crossOptions(plan, groups) {
      if (plan.kind !== 'groups' || (plan.thirds > 0 && plan.thirdsMode !== 'none')) return [];
      const short = group => String(group.name || '').replace(/^grupo\s+/i, '') || '?';
      return K().crossPairings(groups.length).map(item => ({ ...item, label: item.pairs.map(([a, b]) => 'Grupo ' + short(groups[a]) + ' × Grupo ' + short(groups[b])).join(' · ') }));
    }
    function crossChoice(plan, groups) {
      if (plan.kind !== 'groups') return null;
      const options = crossOptions(plan, groups);
      if (cross !== 'auto' && cross !== 'free' && !options.some(item => item.key === cross)) cross = 'auto';
      return el('label', { class: 'cf-cross' }, ['Quem cruza com quem ', el('select', { id: 'catalogFormatCross', onchange: event => { cross = event.target.value; } }, [
        el('option', { value: 'auto', text: 'Automático (melhores × piores de outro grupo)', selected: cross === 'auto' }),
        ...options.map(item => el('option', { value: item.key, text: item.label, selected: cross === item.key })),
        el('option', { value: 'free', text: 'Livre: monto arrastando na aba Chave', selected: cross === 'free' })
      ])]);
    }

    function build(plan, groups) {
      const effective = plan.kind === 'league_cup' ? { ...plan, thirds: 0 } : plan;
      const option = crossOptions(plan, groups).find(item => item.key === cross);
      const model = cross === 'free' && plan.kind === 'groups' ? K().freeSlots(groups.length * plan.direct + (plan.thirdsMode === 'direct' ? plan.thirds : 0))
        : option ? K().crossSlots(groups, plan.direct, option.pairs)
          : K().planSlots(effective, plan.kind === 'league_cup' ? [] : groups, thirdStyle);
      if (!model.slots) return message(model.warning);
      const ko = knockout().value().knockout;
      const lost = K().phaseList(ko).filter(phase => !K().phaseList({ ...ko, startPhase: model.phase }).some(next => next.key === phase.key))
        .some(phase => (ko.ties[phase.key] || []).some(tie => tie.homeId || tie.awayId || tie.leg1 || tie.leg2 || tie.winnerId || tie.penalties));
      if (lost) return message('Montar agora apagaria uma fase com confrontos preenchidos. Limpe esses confrontos na aba Chave antes.');
      // Competição em andamento: refazer as vagas trocaria times de jogos já disputados.
      if ((ko.ties[model.phase] || []).some(tie => tie.leg1 || tie.leg2 || tie.winnerId || tie.penalties)) {
        return message('A primeira fase já tem jogo com resultado. Para mudar as vagas que ainda não jogaram, arraste as posições na aba Chave.');
      }
      editKnockout(k => { k.enabled = true; k.seeding = 'groups'; k.startPhase = model.phase; (k.slots ||= {})[model.phase] = model.slots; });
      message('Chave montada. Veja e arraste as vagas na aba Chave.', false);
    }

    // ---------- Grupos ----------
    function moveTeam(teamId, target) {
      const draft = standings().value();
      const from = (draft.format.groups || []).find(group => (draft.standings[group.id] || []).some(row => row.teamId === teamId));
      const row = from && draft.standings[from.id].find(item => item.teamId === teamId);
      if (from?.id === target) return;
      const competition = composite();
      if (row && competition.tableMode !== 'matches' && (row.w || row.d || row.l || row.gf || row.ga)) {
        return groupMessage(`${name(teamId)} já tem números digitados no ${from.name}. Zere na aba Classificação antes de trocar de grupo.`);
      }
      if (competition.tableMode === 'matches' && (competition.matches || []).some(game => game.status === 'finished' && (game.homeId === teamId || game.awayId === teamId) && game.groupId === from?.id)) {
        return groupMessage(`${name(teamId)} já jogou pelo ${from.name}. Não dá para trocar de grupo.`);
      }
      standings().mutate(d => {
        if (from) d.standings[from.id] = (d.standings[from.id] || []).filter(item => item.teamId !== teamId);
        if (target) (d.standings[target] ||= []).push(row || { teamId, w: 0, d: 0, l: 0, gf: 0, ga: 0 });
      });
      picked = '';
      render();
    }

    function groupMessage(text) {
      const box = $('#catalogGroupsMessage');
      if (box) box.textContent = text;
    }

    function chip(teamId, extra = {}) {
      const team = teams().get(teamId);
      return el('button', {
        type: 'button', class: `cf-team${picked === teamId ? ' picked' : ''}`, draggable: 'true', 'data-team': teamId, 'aria-pressed': String(picked === teamId),
        title: 'Arraste para um grupo, ou clique e depois clique no grupo',
        ondragstart: event => { event.dataTransfer.setData('text/plain', teamId); picked = teamId; },
        onclick: event => { event.stopPropagation(); picked = picked === teamId ? '' : teamId; render(); },
        ...extra
      }, [team?.crest ? el('img', { src: team.crest, alt: '' }) : el('span', { class: 'cf-dot' }), el('span', { text: team?.name || teamId })]);
    }

    function dropZone(node, target) {
      node.addEventListener('dragover', event => event.preventDefault());
      node.addEventListener('drop', event => { event.preventDefault(); const id = event.dataTransfer.getData('text/plain') || picked; if (id) moveTeam(id, target); });
      node.addEventListener('click', () => { if (picked) moveTeam(picked, target); });
      return node;
    }

    function renderGroups() {
      const box = $('#catalogGroupsBody');
      if (!box) return;
      box.textContent = '';
      const draft = standings().value();
      const format = draft.format;
      const plan = planOf(format);
      const groups = format.groups || [];
      const competition = composite();
      const inGroup = new Set(groups.flatMap(group => (draft.standings[group.id] || []).map(row => row.teamId)));
      const pool = participants().filter(id => teams().has(id) && !inGroup.has(id)).sort((a, b) => name(a).localeCompare(name(b), 'pt-BR'));
      if (!groups.length) {
        box.appendChild(el('p', { class: 'hint', text: 'Esta competição não tem grupos. Escolha "Grupos + mata-mata" na aba Formato.' }));
        return;
      }
      box.appendChild(el('div', { class: 'cf-pool-head' }, [
        el('div', {}, [el('h3', { text: 'Times sem grupo' }), el('p', { class: 'hint', text: 'Arraste cada time para um grupo (ou clique no time e depois no grupo). Antes do primeiro jogo a tabela fica em ordem alfabética.' })]),
        el('button', { type: 'button', class: 'button small', id: 'catalogGroupsFill', disabled: !pool.length, text: 'Distribuir os que faltam', onclick: () => {
          standings().mutate(d => {
            const queue = pool.slice();
            groups.forEach(group => { const list = (d.standings[group.id] ||= []); while (queue.length && list.length < plan.teamsPerGroup) list.push({ teamId: queue.shift(), w: 0, d: 0, l: 0, gf: 0, ga: 0 }); });
          });
          render();
        } })
      ]));
      box.appendChild(dropZone(el('div', { class: 'cf-pool', 'data-group-pool': '' }, pool.length ? pool.map(id => chip(id)) : [el('span', { class: 'hint', text: participants().length ? 'Todos os participantes já estão num grupo.' : 'Marque os participantes na aba Cadastro.' })]), ''));
      box.appendChild(el('p', { class: 'hint', id: 'catalogGroupsMessage', role: 'status' }));
      const zones = format.zones || [];
      const grid = el('div', { class: 'cf-groups' });
      let tooMany = false;
      groups.forEach((group, index) => {
        const table = S().standingsTable(competition, catalog(), group.id);
        const info = S().groupStatus(competition, catalog(), group.id);
        if (competition.tableMode !== 'matches' && table.some(row => row.j > (table.length - 1) * plan.groupLegs)) tooMany = true;
        const full = table.length >= plan.teamsPerGroup;
        const card = dropZone(el('section', { class: `cf-group${picked ? ' can-drop' : ''}`, 'data-group': group.id }, [
          el('header', {}, [
            el('input', { type: 'text', class: 'cf-group-name', maxlength: 40, value: group.name, 'aria-label': `Nome do grupo ${letter(index)}`,
              onclick: event => event.stopPropagation(), onchange: event => { standings().mutate(d => { d.format.groups[index].name = event.target.value || `Grupo ${letter(index)}`; }); render(); } }),
            el('small', { class: full ? '' : 'warn', text: `${table.length}/${plan.teamsPerGroup}` })
          ]),
          el('div', { class: 'cf-row cf-row-head' }, ['', 'Time', 'P', 'J', 'SG', ''].map(text => el('span', { text }))),
          ...table.map(row => {
            const badge = BADGES[S().groupBadge(info.teams.get(row.teamId), plan.direct, plan.kind === 'groups' ? plan.thirds : 0)];
            const rowNode = el('div', { class: `cf-row${row.position === plan.direct ? ' cut' : ''}` }, [
              el('span', { class: 'cf-pos', text: String(row.position) }),
              chip(row.teamId, { onclick: event => { event.stopPropagation(); if (picked && picked !== row.teamId) { moveTeam(picked, group.id); return; } openTeam = openTeam === row.teamId ? '' : row.teamId; picked = ''; render(); } }),
              el('span', { text: String(row.p) }), el('span', { text: String(row.j) }), el('span', { text: String(row.sg) }),
              badge ? el('span', { class: `cf-badge ${badge[1]}`, text: badge[0] }) : el('span')
            ]);
            if (openTeam !== row.teamId) return rowNode;
            const stored = (standings().value().standings[group.id] || []).find(item => item.teamId === row.teamId) || {};
            const setRow = changes => { standings().mutate(d => { const target = (d.standings[group.id] || []).find(item => item.teamId === row.teamId); if (target) Object.assign(target, changes); Object.keys(changes).forEach(key => { if (changes[key] === undefined) delete target[key]; }); }); render(); };
            return el('div', { class: 'cf-row-wrap' }, [rowNode, el('div', { class: 'cf-team-rules', onclick: event => event.stopPropagation() }, [
              el('label', {}, ['Pontos tirados ou dados ', el('input', { type: 'number', min: -99, max: 99, value: String(stored.pointsAdjust || 0), onchange: event => setRow({ pointsAdjust: Math.trunc(Number(event.target.value)) || undefined }) })]),
              el('label', {}, ['Vaga garantida ', el('select', { onchange: event => setRow({ guaranteed: event.target.value || undefined }) }, [
                el('option', { value: '', text: 'Nenhuma' }), ...zones.filter(zone => zone.name).map(zone => el('option', { value: zone.name, text: zone.name, selected: stored.guaranteed === zone.name }))
              ])]),
              el('button', { type: 'button', class: 'chip small', text: 'Tirar do grupo', onclick: () => moveTeam(row.teamId, '') })
            ])]);
          })
        ]), group.id);
        grid.appendChild(card);
      });
      box.appendChild(grid);
      box.appendChild(el('p', { class: 'hint', text: tooMany
        ? `A tabela tem mais jogos do que o Formato diz ("${plan.groupLegs === 2 ? 'Ida e volta' : 'Uma vez'}"). Acerte em Formato › Jogos da fase de grupos para ver os selos.`
        : format.plan || competition.tableMode === 'matches'
        ? 'Selos: "1º garantido" e "Classificado" já contam todos os resultados possíveis dos jogos que faltam; empate em pontos conta como risco.'
        : 'Para ver os selos (1º garantido, Classificado, Fora), confira os números na aba Formato: com eles o programa sabe quantos jogos faltam.' }));
      // Ranking dos terceiros.
      if (plan.kind === 'groups' && plan.thirds > 0 && groups.length > 1) {
        const ranked = K().rankThirds(competition, catalog());
        const passing = plan.thirdsMode === 'none' ? 0 : plan.thirds;
        const groupName = new Map(groups.map((group, index) => [group.id, letter(index)]));
        box.appendChild(el('section', { class: 'cf-card' }, [
          el('h3', { text: 'Ranking dos terceiros' }),
          el('p', { class: 'hint', text: 'Os terceiros de todos os grupos numa tabela só, com os mesmos desempates. Muda a cada resultado.' }),
          ranked.length ? el('div', { class: 'cf-thirds' }, ranked.map((row, index) => el('div', { class: `cf-row${index === passing - 1 ? ' cut' : ''}` }, [
            el('span', { class: 'cf-pos', text: `${index + 1}º` }),
            el('span', { class: 'cf-tag', text: `${plan.direct + 1}º ${groupName.get(row.groupId) || ''}` }),
            el('span', { text: row.name }), el('span', { text: String(row.p) }), el('span', { text: String(row.j) }), el('span', { text: String(row.sg) }),
            el('span', { class: `cf-badge ${index < passing ? 'in' : 'out'}`, text: index < passing ? 'Passa (por ora)' : 'Fica fora (por ora)' })
          ]))) : el('p', { class: 'hint', text: 'Aparece quando todos os grupos tiverem times.' })
        ]));
      }
    }

    // Abas que fazem sentido para o formato escolhido: pontos corridos não tem Grupos nem Chave; liga + mata-mata
    // não tem Grupos; só mata-mata não tem Grupos nem Classificação. Competição antiga (sem formato escolhido) mostra
    // tudo, e uma aba nunca some se já tiver dados nela (grupos criados ou confrontos na chave).
    function syncTabs() {
      const format = standings().value().format;
      const plan = planOf(format);
      const known = Boolean(format.plan);
      const slots = (knockout().value().knockout || {}).slots || {};
      const hasKnockout = Object.values(slots).some(list => Array.isArray(list) && list.length);
      const show = {
        groups: !known || plan.kind === 'groups' || (format.groups || []).length > 0,
        standings: !known || plan.kind !== 'cup',
        knockout: !known || plan.kind !== 'league' || hasKnockout
      };
      Object.entries(show).forEach(([tab, visible]) => {
        const button = document.querySelector(`[data-competition-tab="${tab}"]`);
        if (!button) return;
        button.hidden = !visible;
        if (!visible && button.classList.contains('active')) document.querySelector('[data-competition-tab="format"]')?.click();
      });
    }

    function render() {
      if (!standings() || !knockout()) return;
      renderFormat();
      renderGroups();
      syncTabs();
    }

    function bind() {
      document.querySelectorAll('[data-competition-tab="format"], [data-competition-tab="groups"]').forEach(button => button.addEventListener('click', () => { picked = ''; openTeam = ''; render(); }));
    }

    return { render, bind };
  }

  window.PlacarCatalogFormat = { create };
})();
