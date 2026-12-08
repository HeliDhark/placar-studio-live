(function () {
  'use strict';

  // Mata-mata de copa (regras puras, sem DOM): fases, resultado de cada confronto (agregado, pênaltis, vencedor)
  // e avanço automático do vencedor para a fase seguinte.
  const PHASES = [
    { key: 'r64', name: '32 avos de final', title: '32 AVOS DE FINAL', ties: 32 },
    { key: 'r32', name: '16 avos de final', title: '16 AVOS DE FINAL', ties: 16 },
    { key: 'r16', name: 'Oitavas de final', title: 'OITAVAS DE FINAL', ties: 8 },
    { key: 'qf', name: 'Quartas de final', title: 'QUARTAS DE FINAL', ties: 4 },
    { key: 'sf', name: 'Semifinal', title: 'SEMIFINAL', ties: 2 },
    { key: 'final', name: 'Final', title: 'FINAL', ties: 1 }
  ];
  const THIRD = { key: 'third', name: 'Disputa de 3º lugar', title: 'DISPUTA DE 3º LUGAR', ties: 1 };
  const START_PHASES = ['r64', 'r32', 'r16', 'qf', 'sf'];
  const DEFAULT_LEGS = { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 };

  function defaultKnockout() {
    return { enabled: false, startPhase: 'r16', legs: { ...DEFAULT_LEGS }, thirdPlace: false, seeding: 'manual', groupsFinished: false, slots: {}, ties: {} };
  }

  // Da fase de início até a final; o 3º lugar (opcional) entra antes da final.
  function phaseList(knockout = {}) {
    const start = START_PHASES.includes(knockout.startPhase) ? knockout.startPhase : 'r16';
    const list = PHASES.slice(PHASES.findIndex(phase => phase.key === start)).map(phase => ({ ...phase }));
    if (knockout.thirdPlace) list.splice(list.length - 1, 0, { ...THIRD });
    return list;
  }

  function emptyTie(phaseKey, index) {
    return { id: `${phaseKey}_${index + 1}`, homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '' };
  }

  function parseScore(homeText, awayText) {
    const read = text => {
      const raw = String(text == null ? '' : text).trim();
      if (!raw || !Number.isFinite(Number(raw))) return null;
      return Math.max(0, Math.min(99, Math.floor(Number(raw))));
    };
    const home = read(homeText);
    const away = read(awayText);
    return home === null || away === null ? null : { home, away };
  }
  // Campo do placar no editor da chave: undefined = só um número digitado (espera o outro, sem apagar);
  // null = os dois vazios (tira o placar); { home, away } = completo.
  function scoreDraft(homeText, awayText) {
    const filled = [homeText, awayText].filter(text => String(text == null ? '' : text).trim() !== '').length;
    if (filled === 1) return undefined;
    return parseScore(homeText, awayText);
  }

  const legsOf = (knockout, key) => ((knockout && knockout.legs && [1, 2].includes(knockout.legs[key])) ? knockout.legs[key] : DEFAULT_LEGS[key] || 1);

  // Agregado das pernas jogadas; vencedor só com o confronto completo (empate → pênaltis). Sem gol fora de casa.
  // O vencedor manual manda, desde que seja um dos dois times do confronto.
  function tieResult(tie, legs, homeId = tie.homeId, awayId = tie.awayId) {
    const played = [tie.leg1, legs === 2 ? tie.leg2 : null].filter(Boolean);
    const aggregate = played.length ? played.reduce((sum, leg) => ({ home: sum.home + leg.home, away: sum.away + leg.away }), { home: 0, away: 0 }) : null;
    const complete = Boolean(tie.leg1) && (legs !== 2 || Boolean(tie.leg2));
    const result = (winnerId, decidedBy) => ({ aggregate, complete, winnerId, decidedBy });
    if (!homeId || !awayId) return result('', '');
    if (tie.winnerId && (tie.winnerId === homeId || tie.winnerId === awayId)) return result(tie.winnerId, 'manual');
    if (!complete) return result('', '');
    if (aggregate.home !== aggregate.away) return result(aggregate.home > aggregate.away ? homeId : awayId, 'aggregate');
    const pens = tie.penalties;
    if (pens && pens.home !== pens.away) return result(pens.home > pens.away ? homeId : awayId, 'penalties');
    return result('', '');
  }

  const loserOf = tie => (tie.result.winnerId ? (tie.result.winnerId === tie.homeId ? tie.awayId : tie.homeId) : '');

  function groupTemplate(groups, template) {
    if (!['2', '4', '8', 'thirds'].includes(String(template))) return null;
    const count = template === 'thirds' ? 6 : Number(template);
    if (![2, 4, 6, 8].includes(count) || groups.length !== count) return null;
    const place = (index, position) => ({ group: groups[index].id, position });
    const slots = [];
    if (template === 'thirds') {
      // Seis líderes, seis vice-líderes e os quatro melhores terceiros.
      for (let i = 0; i < 4; i++) slots.push({ home: place(i, 1), away: { thirdRank: i + 1 } });
      slots.push({ home: place(4, 1), away: place(5, 2) }, { home: place(5, 1), away: place(4, 2) },
        { home: place(0, 2), away: place(1, 2) }, { home: place(2, 2), away: place(3, 2) });
    } else {
      for (const reverse of [0, 1]) {
        for (let i = 0; i < count; i += 2) slots.push({ home: place(i + reverse, 1), away: place(i + 1 - reverse, 2) });
      }
    }
    return { phase: count === 2 ? 'sf' : count === 4 ? 'qf' : 'r16', slots };
  }

  // Terceiros (posição "diretos + 1") de todos os grupos, numa tabela só, com os desempates da competição.
  function rankThirds(competition, catalog) {
    const S = window.PlacarStandings;
    const groups = competition?.format?.groups || [];
    const position = Math.max(1, Number(competition?.format?.plan?.direct) || 2) + 1;
    const rows = groups.map(group => {
      const row = S.standingsTable(competition, catalog, group.id)[position - 1];
      return row ? { ...row, groupId: group.id } : null;
    });
    if (!rows.length || !rows.every(Boolean)) return [];
    return S.order(rows, competition, S.generalGroupId(groups)).map(row => ({ ...row, groupId: rows.find(item => item.teamId === row.teamId).groupId }));
  }

  // "3º de A, B ou C": distribui os terceiros que passaram (na ordem do ranking) pelas vagas, tentando todas as
  // combinações. Sem combinação possível devolve null (o painel avisa, não chuta).
  function assignThirds(slotGroups, qualified) {
    const used = new Set(), result = new Array(slotGroups.length).fill('');
    const step = at => {
      if (at === slotGroups.length) return true;
      for (const third of qualified) {
        if (used.has(third.teamId) || !slotGroups[at].includes(third.groupId)) continue;
        used.add(third.teamId); result[at] = third.teamId;
        if (step(at + 1)) return true;
        used.delete(third.teamId); result[at] = '';
      }
      return false;
    };
    return step(0) ? result : null;
  }

  // Vagas da primeira fase vindas dos grupos. Um time entra quando a posição dele é certa (grupo encerrado,
  // "fase de grupos terminou" marcado ou conta garantida). Terceiros só com todos os grupos encerrados.
  // now: "Como está agora" (só no painel) usa a tabela do momento, sem esperar.
  function groupFeed(competition, catalog, phase, now = false) {
    const k = competition?.knockout;
    if (!k) return null;
    const slots = k.slots?.[phase];
    if (k.seeding !== 'groups' || competition.sofaCupEnabled || !slots) return null;
    const S = window.PlacarStandings;
    // Sem grupos (liga + mata-mata): a tabela única é o "grupo" main.
    const groups = (competition.format?.groups || []).length ? competition.format.groups : [{ id: 'main', name: '' }];
    const tables = new Map(), status = new Map();
    const pending = new Set(competition.tableMode === 'matches' ? (competition.matches || []).filter(match => match.status === 'pending').map(match => match.groupId) : []);
    if (catalog) {
      for (const group of groups) {
        const finished = k.groupsFinished && !pending.has(group.id);
        const table = S.standingsTable(competition, catalog, group.id);
        if (finished || now) { tables.set(group.id, table); continue; }
        // Entrada sozinha só com "Resultados dos jogos" (aí se sabe quantos jogos faltam). Tabela digitada:
        // continua valendo o "Confirmo que a fase de grupos terminou".
        if (competition.tableMode !== 'matches') continue;
        const info = S.groupStatus ? S.groupStatus(competition, catalog, group.id) : { done: false, teams: new Map() };
        if (info.done) tables.set(group.id, table);
        else status.set(group.id, table.filter(row => { const e = info.teams.get(row.teamId); return e && e.best === row.position && e.worst === row.position; }));
      }
    }
    const allDone = groups.length > 0 && groups.every(group => tables.has(group.id));
    const ranked = allDone ? rankThirds(competition, catalog) : [];
    const thirdSlots = [];
    slots.forEach((pair, index) => ['home', 'away'].forEach(side => { if (pair?.[side]?.thirdFrom) thirdSlots.push({ index, side, from: pair[side].thirdFrom }); }));
    const count = Number(competition.format?.plan?.thirds) || thirdSlots.length;
    const spread = ranked.length && thirdSlots.length ? assignThirds(thirdSlots.map(item => item.from), ranked.slice(0, count)) : null;
    const team = (slot, index, side) => {
      if (!slot) return '';
      if (slot.thirdRank) return ranked[slot.thirdRank - 1]?.teamId || '';
      if (slot.thirdFrom) { const at = thirdSlots.findIndex(item => item.index === index && item.side === side); return spread ? spread[at] || '' : ''; }
      const table = tables.get(slot.group);
      if (table) return table[slot.position - 1]?.teamId || '';
      return (status.get(slot.group) || []).find(row => row.position === slot.position)?.teamId || '';
    };
    return index => ['home', 'away'].map(side => team(slots[index]?.[side], index, side));
  }

  // Vagas da primeira fase montadas pelos números do Formato: N grupos × diretos (+ terceiros que entram direto).
  // style 'rank' = "3º melhor N"; 'group' = "3º de A, B ou C". Devolve { phase, slots } ou { warning }.
  function planSlots(plan, groupList, style = 'rank') {
    const groups = groupList.length ? groupList : [{ id: 'main' }];
    const direct = Math.max(0, Number(plan?.direct) || 0);
    const thirds = plan?.thirdsMode === 'direct' ? Math.max(0, Number(plan?.thirds) || 0) : 0;
    const total = groups.length * direct + thirds;
    const phase = { 64: 'r64', 32: 'r32', 16: 'r16', 8: 'qf', 4: 'sf' }[total];
    if (!phase) return { total, warning: `${total} times não fecham uma chave (precisa de 4, 8, 16, 32 ou 64).` };
    const seeds = [];
    for (let position = 1; position <= direct; position++) groups.forEach(group => seeds.push({ group: group.id, position }));
    for (let rank = 1; rank <= thirds; rank++) seeds.push({ thirdRank: rank });
    const half = total / 2;
    const pairs = [];
    const lower = seeds.slice(half).reverse();
    for (let i = 0; i < half; i++) {
      const home = seeds[i];
      let at = lower.findIndex(item => !item.group || item.group !== home.group);
      if (at < 0) at = 0;
      pairs.push({ home, away: lower.splice(at, 1)[0] });
    }
    if (style === 'group') {
      const ids = groups.map(group => group.id);
      pairs.forEach(pair => { if (pair.away.thirdRank) pair.away = { thirdFrom: ids.filter(id => id !== pair.home.group) }; });
    }
    const spread = n => (n === 1 ? [0] : spread(n / 2).flatMap(x => [x, n - 1 - x]));
    return { phase, slots: spread(half).map(index => pairs[index]) };
  }

  // ---- Cruzamento dos grupos (pedido de 08/12): pares prontos, vagas livres e posição solta numa vaga ----
  const PHASE_OF_TOTAL = { 64: 'r64', 32: 'r32', 16: 'r16', 8: 'qf', 4: 'sf' };
  const groupLetter = index => String.fromCharCode(65 + index);
  // Pares de grupos para "Grupo 1 × Grupo k" (k = 2..count): o primeiro livre pega o livre k−1 casas depois
  // (ou o próximo livre). Só com número par de grupos.
  function crossPairings(count) {
    const n = Number(count) || 0;
    if (n < 2 || n % 2) return [];
    const seen = new Set();
    const options = [];
    for (let k = 2; k <= n; k++) {
      const free = Array.from({ length: n }, (_, i) => i);
      const pairs = [];
      while (free.length) {
        const first = free.shift();
        let at = free.indexOf(first + k - 1);
        if (at < 0) at = 0;
        pairs.push([first, free.splice(at, 1)[0]]);
      }
      const key = pairs.map(pair => pair.join('-')).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ key, label: pairs.map(([a, b]) => groupLetter(a) + '×' + groupLetter(b)).join(' e '), pairs });
    }
    return options;
  }
  // Vagas de um cruzamento: em cada par (X, Y), metade de cima com Xp × Y(D+1−p) (e o do meio, se D for ímpar), metade
  // de baixo com Yp × X(D+1−p). Assim o 1º de X e o 1º de Y só se encontram na final daquele lado da chave.
  function crossSlots(groups, direct, pairs) {
    const d = Math.max(1, Number(direct) || 1);
    const total = (pairs || []).length * 2 * d;
    const phase = PHASE_OF_TOTAL[total];
    if (!phase) return { total, warning: `${total} times não fecham uma chave (precisa de 4, 8, 16, 32 ou 64).` };
    const seat = (index, position) => ({ group: groups[index].id, position });
    const top = [], bottom = [];
    for (let p = 1; p <= Math.floor(d / 2); p++) {
      pairs.forEach(([x, y]) => top.push({ home: seat(x, p), away: seat(y, d + 1 - p) }));
      pairs.forEach(([x, y]) => bottom.push({ home: seat(y, p), away: seat(x, d + 1 - p) }));
    }
    if (d % 2) { const m = (d + 1) / 2; pairs.forEach(([x, y]) => top.push({ home: seat(x, m), away: seat(y, m) })); }
    return { phase, slots: [...top, ...bottom] };
  }
  // Vagas vazias para montar tudo arrastando.
  function freeSlots(total) {
    const phase = PHASE_OF_TOTAL[Number(total)];
    if (!phase) return { total, warning: `${total} times não fecham uma chave (precisa de 4, 8, 16, 32 ou 64).` };
    return { phase, slots: Array.from({ length: Number(total) / 2 }, () => ({ home: {}, away: {} })) };
  }
  // Põe uma posição de grupo numa vaga (muda o rascunho). O time escolhido à mão naquele lado sai, para a posição valer.
  // Confronto que já tem placar, pênaltis ou vencedor fica travado.
  function placeSeed(knockout, phaseKey, index, side, seed) {
    const tie = ((knockout.ties ||= {})[phaseKey] ||= [])[index] || {};
    if (tie.leg1 || tie.leg2 || tie.penalties || tie.winnerId) return { ok: false, reason: `O jogo ${index + 1} já tem placar ou vencedor: tire o resultado antes de mudar a vaga.` };
    const slots = ((knockout.slots ||= {})[phaseKey] ||= []);
    const slot = slots[index] || (slots[index] = { home: {}, away: {} });
    slot[side] = { ...seed };
    knockout.ties[phaseKey][index] = { ...tie, [side + 'Id']: '' };
    return { ok: true };
  }
  // Avisos das vagas: posição usada em mais de uma vaga e vagas vazias.
  function slotWarnings(slots) {
    const count = new Map();
    let empty = 0;
    (slots || []).forEach(pair => ['home', 'away'].forEach(side => {
      const seed = pair && pair[side];
      if (!seed || (!seed.group && !seed.thirdRank && !seed.thirdFrom)) { empty += 1; return; }
      if (!seed.group) return;
      const key = seed.group + ':' + seed.position;
      count.set(key, (count.get(key) || 0) + 1);
    }));
    return { repeated: [...count].filter(([, n]) => n > 1).map(([key]) => key), empty };
  }

  // "Como está agora" (só no painel): mesma chave, mas com a tabela do momento e quem está passando no confronto
  // em andamento marcado como provisório. Nunca vai para o ar.
  function provisionalKnockout(competition, catalog) {
    const knockout = (competition && competition.knockout) || defaultKnockout();
    const stored = knockout.ties || {};
    const phases = phaseList(knockout);
    const order = phases.filter(phase => phase.key !== 'third');
    const resolved = {};
    const build = (phase, feed) => {
      const legs = legsOf(knockout, phase.key);
      resolved[phase.key] = { key: phase.key, name: phase.name, title: phase.title, legs, ties: Array.from({ length: phase.ties }, (_, index) => {
        const tie = { ...emptyTie(phase.key, index), ...((stored[phase.key] || [])[index] || {}), id: `${phase.key}_${index + 1}` };
        const [autoHome, autoAway] = feed ? feed(index) : [{ id: '' }, { id: '' }];
        const homeId = tie.homeId || autoHome.id, awayId = tie.awayId || autoAway.id;
        const result = tieResult(tie, legs, homeId, awayId);
        let leader = result.winnerId, provisional = false;
        if (!leader && result.aggregate && homeId && awayId && result.aggregate.home !== result.aggregate.away) {
          leader = result.aggregate.home > result.aggregate.away ? homeId : awayId; provisional = true;
        }
        return { ...tie, homeId, awayId, provisionalHome: !tie.homeId && autoHome.provisional, provisionalAway: !tie.awayId && autoAway.provisional, result, leader, provisional };
      }) };
    };
    const firstFeed = groupFeed(competition, catalog, order[0].key, true);
    const sureFeed = groupFeed(competition, catalog, order[0].key);
    const seeds = firstFeed ? index => {
      const now = firstFeed(index), sure = sureFeed(index);
      return now.map((id, side) => ({ id, provisional: Boolean(id) && id !== sure[side] }));
    } : null;
    order.forEach((phase, at) => {
      const previous = at ? resolved[order[at - 1].key].ties : null;
      build(phase, previous ? index => [previous[index * 2], previous[index * 2 + 1]].map(tie => ({ id: tie.leader, provisional: tie.provisional || (!tie.result.winnerId && Boolean(tie.leader)) || tie.provisionalHome || tie.provisionalAway }))
        : seeds);
    });
    if (resolved.sf && phases.some(phase => phase.key === 'third')) build(THIRD, () => resolved.sf.ties.map(tie => ({ id: tie.result.winnerId ? loserOf(tie) : '', provisional: false })));
    return { phases: phases.map(phase => resolved[phase.key]) };
  }

  function resolveKnockout(competition, catalog) {
    const knockout = (competition && competition.knockout) || defaultKnockout();
    const stored = knockout.ties || {};
    const resolved = {};
    const phases = phaseList(knockout);
    const order = phases.filter(phase => phase.key !== 'third');
    const build = (phase, feed) => {
      const legs = legsOf(knockout, phase.key);
      const ties = Array.from({ length: phase.ties }, (_, index) => {
        const tie = { ...emptyTie(phase.key, index), ...((stored[phase.key] || [])[index] || {}), id: `${phase.key}_${index + 1}` };
        const [autoHomeId, autoAwayId] = feed ? feed(index) : ['', ''];
        const homeId = tie.homeId || autoHomeId;
        const awayId = tie.awayId || autoAwayId;
        return { ...tie, homeId, awayId, autoHome: Boolean(feed) && !tie.homeId, autoAway: Boolean(feed) && !tie.awayId, result: tieResult(tie, legs, homeId, awayId) };
      });
      resolved[phase.key] = { key: phase.key, name: phase.name, title: phase.title, legs, ties };
    };
    const seeds = groupFeed(competition, catalog, order[0].key);
    order.forEach((phase, at) => {
      const previous = at ? resolved[order[at - 1].key].ties : null;
      build(phase, previous ? index => [previous[index * 2].result.winnerId, previous[index * 2 + 1].result.winnerId] : seeds);
    });
    if (resolved.sf && phases.some(phase => phase.key === 'third')) build(THIRD, () => resolved.sf.ties.map(loserOf));
    return { phases: phases.map(phase => resolved[phase.key]) };
  }

  // Telas (Modelo 3): o que cada bloco de time mostra. Número branco = gols no último jogo do confronto; agregado só
  // em ida e volta, depois da volta; pênaltis só se houve.
  const PAGE_SIZE = 16;
  function slotView(tie, side, legs, catalog) {
    const teamId = side === 'home' ? tie.homeId : tie.awayId;
    const team = teamId && ((catalog && catalog.teams) || []).find(item => item.id === teamId);
    if (!team) return null;
    const last = legs === 2 && tie.leg2 ? tie.leg2 : tie.leg1;
    const result = tie.result || tieResult(tie, legs);
    return {
      teamId, abbr: team.abbr || team.name || '', name: team.name || team.abbr || '', crest: team.crest || '', primary: team.primary || '',
      score: last ? String(last[side]) : '',
      aggregate: legs === 2 && tie.leg2 && result.aggregate ? String(result.aggregate[side]) : '',
      penalties: tie.penalties ? String(tie.penalties[side]) : ''
    };
  }

  const titleOf = competition => String((competition && competition.name) || '').toLocaleUpperCase('pt-BR');
  // winner: lado que passou ('home'/'away'), vazio enquanto o confronto não tem vencedor.
  const pairsOf = (phase, catalog) => phase.ties.map(tie => ({
    id: tie.id, home: slotView(tie, 'home', phase.legs, catalog), away: slotView(tie, 'away', phase.legs, catalog),
    winner: tie.result.winnerId ? (tie.result.winnerId === tie.homeId ? 'home' : 'away') : '',
    // Próximo jogo do confronto (segundos desde 1970) e se é a ida (1) ou a volta (2); 0 = sem data.
    startAt: Number(tie.startAt) || 0, nextLeg: Number(tie.nextLeg) || 0
  }));

  // Chave do pacote: quartas, semis e final; o título da direita é a fase mais adiantada que já tem time.
  function bracketSnapshot(competition, catalog) {
    if (!competition || !competition.knockout || !competition.knockout.enabled) return null;
    const phases = resolveKnockout(competition, catalog).phases;
    const ties = {};
    ['qf', 'sf', 'final'].forEach(key => { const phase = phases.find(item => item.key === key); ties[key] = phase ? pairsOf(phase, catalog) : []; });
    const any = key => ties[key].some(pair => pair.home || pair.away);
    const phaseTitle = any('final') ? 'FINAL' : any('sf') || competition.knockout.startPhase === 'sf' ? 'SEMIFINAL' : 'QUARTAS DE FINAL';
    return { kind: 'bracket', title: titleOf(competition), phaseTitle, ties };
  }

  // Chave completa (Modelo TV): das oitavas à final; cada time com a ida e a volta separadas e eliminado ("lost")
  // quando o confronto já tem vencedor. Só para copas que passam pelas oitavas (começando antes, mostra das oitavas).
  function fullSlot(tie, side, legs, catalog) {
    const view = slotView(tie, side, legs, catalog);
    if (!view) return null;
    const winnerId = tie.result.winnerId;
    return {
      teamId: view.teamId, abbr: view.abbr, crest: view.crest,
      leg1: tie.leg1 ? String(tie.leg1[side]) : '',
      leg2: legs === 2 && tie.leg2 ? String(tie.leg2[side]) : '',
      penalties: view.penalties,
      lost: Boolean(winnerId) && winnerId !== view.teamId
    };
  }

  function fullBracketSnapshot(competition, catalog) {
    if (!competition || !competition.knockout || !competition.knockout.enabled) return null;
    const phases = resolveKnockout(competition, catalog).phases;
    if (!phases.some(phase => phase.key === 'r16')) return null;
    const rounds = {};
    ['r16', 'qf', 'sf', 'final'].forEach(key => {
      const phase = phases.find(item => item.key === key);
      rounds[key] = phase.ties.map(tie => ({ id: tie.id, legs: phase.legs, home: fullSlot(tie, 'home', phase.legs, catalog), away: fullSlot(tie, 'away', phase.legs, catalog) }));
    });
    return { kind: 'full', title: titleOf(competition), rounds };
  }

  // Lista de confrontos de uma fase (todos ou os escolhidos), em páginas de 16.
  function phaseSnapshot(competition, catalog, phaseKey, tieIds = []) {
    if (!competition || !competition.knockout || !competition.knockout.enabled) return null;
    const phase = resolveKnockout(competition, catalog).phases.find(item => item.key === phaseKey);
    if (!phase) return null;
    const wanted = (tieIds || []).length ? new Set(tieIds) : null;
    const pairs = pairsOf(phase, catalog).filter(pair => !wanted || wanted.has(pair.id));
    if (!pairs.length) return null;
    const pages = [];
    for (let index = 0; index < pairs.length; index += PAGE_SIZE) pages.push(pairs.slice(index, index + PAGE_SIZE));
    return { kind: 'phase', title: titleOf(competition), phaseTitle: phase.title, pages };
  }

  // Jogo da transmissão (Modelo 3): a competição do jogo é a copa e os dois times formam um confronto.
  // Mandante do jogo = mandante do confronto → ida (ou jogo único); invertido → volta (ou jogo único invertido).
  // Placar e pênaltis sempre na orientação do confronto; pênaltis só se houve disputa e só na perna que decide.
  function broadcastTie(competition, game, catalog) {
    if (!competition || !competition.knockout || !competition.knockout.enabled || !game || !game.match) return null;
    if (game.match.catalogCompetitionId !== competition.id) return null;
    const homeId = game.teams && game.teams.home && game.teams.home.catalogTeamId;
    const awayId = game.teams && game.teams.away && game.teams.away.catalogTeamId;
    if (!homeId || !awayId) return null;
    const phases = resolveKnockout(competition, catalog).phases;
    // Da última fase para a primeira (o 3º lugar vem antes da final na lista).
    for (let at = phases.length - 1; at >= 0; at -= 1) {
      const phase = phases[at];
      const index = phase.ties.findIndex(tie => (tie.homeId === homeId && tie.awayId === awayId) || (tie.homeId === awayId && tie.awayId === homeId));
      if (index < 0) continue;
      const tie = phase.ties[index];
      const flipped = tie.homeId !== homeId;
      const leg = flipped && phase.legs === 2 ? 'leg2' : 'leg1';
      const goals = side => Math.max(0, Math.floor(Number(side === 'home' ? game.match.scoreHome : game.match.scoreAway) || 0));
      const orient = (home, away) => (flipped ? { home: away, away: home } : { home, away });
      const rounds = ((game.penalties || {}).rounds) || [];
      const kicked = rounds.some(round => ['home', 'away'].some(side => (round[side] || []).some(value => value === true || value === false)));
      const converted = side => rounds.reduce((sum, round) => sum + (round[side] || []).filter(value => value === true).length, 0);
      const deciding = phase.legs === 2 ? leg === 'leg2' : true;
      const period = game.match.period;
      // Cobranças guardadas só contam depois que o jogo chegou às penalidades (dados antigos ficam de fora).
      const shootoutPeriod = ['PENALTY_WAIT', 'PENALTIES', 'FINISHED'].includes(period);
      const status = period === 'PRE_GAME' || period === 'WARMUP' ? 'pending' : period === 'FINISHED' ? 'finished' : 'live';
      // Volta sem a ida na chave (SofaScore ainda não trouxe): a ida vem do "agregado anterior" do jogo.
      const baseOf = side => Math.max(0, Math.floor(Number(side === 'home' ? game.match.aggregateHomeBase : game.match.aggregateAwayBase) || 0));
      const firstLeg = leg === 'leg2' && !tie.leg1 && game.match.aggregateEnabled ? orient(baseOf('home'), baseOf('away')) : null;
      return {
        phaseKey: phase.key, index, tieId: tie.id, leg, flipped, firstLeg,
        score: orient(goals('home'), goals('away')),
        penalties: kicked && deciding && shootoutPeriod ? orient(converted('home'), converted('away')) : null,
        status
      };
    }
    return null;
  }

  // Grava a perna da transmissão numa cópia da competição (ao vivo ou para o Banco).
  function withBroadcast(competition, found) {
    const copy = JSON.parse(JSON.stringify(competition));
    const ties = copy.knockout.ties || (copy.knockout.ties = {});
    const list = ties[found.phaseKey] || (ties[found.phaseKey] = []);
    for (let index = list.length; index <= found.index; index += 1) list.push(emptyTie(found.phaseKey, index));
    const tie = list[found.index];
    tie[found.leg] = { ...found.score };
    if (found.firstLeg && !tie.leg1) tie.leg1 = { ...found.firstLeg };
    if (found.penalties) tie.penalties = { ...found.penalties };
    return copy;
  }

  function liveKnockout(competition, game, catalog) {
    const found = broadcastTie(competition, game, catalog);
    return found && found.status !== 'pending' ? withBroadcast(competition, found) : competition;
  }

  function recordBroadcast(competition, game, catalog) {
    const found = broadcastTie(competition, game, catalog);
    return found && found.status !== 'pending' ? withBroadcast(competition, found) : null;
  }

  // Faixa "Confronto do jogo": linhas na orientação do placar (casa do jogo à esquerda).
  function tieStripRows(competition, game, catalog) {
    const found = broadcastTie(competition, game, catalog);
    if (!found) return null;
    const live = liveKnockout(competition, game, catalog);
    const phase = resolveKnockout(live, catalog).phases.find(item => item.key === found.phaseKey);
    const tie = phase.ties[found.index];
    const side = score => (found.flipped ? [score.away, score.home] : [score.home, score.away]).map(String);
    const row = (label, score) => { const [home, away] = side(score); return { label, home, away }; };
    const rows = [];
    if (phase.legs === 2) {
      if (tie.leg1) rows.push(row('IDA', tie.leg1));
      if (tie.leg2) rows.push(row('VOLTA', tie.leg2));
      if (tie.leg2 && tie.result.aggregate) rows.push(row('AGREGADO', tie.result.aggregate));
    } else if (tie.leg1) rows.push(row('PLACAR', tie.leg1));
    if (tie.penalties) rows.push(row('PÊNALTIS', tie.penalties));
    if (!rows.length) return null;
    return { title: `${titleOf(competition)} · ${phase.title}`, rows };
  }

  // Volta com a ida gravada: base do agregado do placar (orientação do jogo).
  function aggregateBase(competition, game, catalog) {
    const found = broadcastTie(competition, game, catalog);
    if (!found || found.leg !== 'leg2') return null;
    const tie = ((competition.knockout.ties || {})[found.phaseKey] || [])[found.index];
    if (!tie || !tie.leg1) return null;
    return { tieId: found.tieId, home: found.flipped ? tie.leg1.away : tie.leg1.home, away: found.flipped ? tie.leg1.home : tie.leg1.away };
  }

  window.PlacarKnockout = { crossPairings, crossSlots, freeSlots, placeSeed, slotWarnings, rankThirds, assignThirds, planSlots, provisionalKnockout, groupFeed, PHASES, THIRD, START_PHASES, DEFAULT_LEGS, PAGE_SIZE, groupTemplate, defaultKnockout, phaseList, emptyTie, parseScore, scoreDraft, tieResult, resolveKnockout, slotView, bracketSnapshot, fullBracketSnapshot, phaseSnapshot, broadcastTie, liveKnockout, recordBroadcast, tieStripRows, aggregateBase };
})();
