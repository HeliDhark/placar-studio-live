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
  const START_PHASES = ['r64', 'r32', 'r16', 'qf'];
  const DEFAULT_LEGS = { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 };

  function defaultKnockout() {
    return { enabled: false, startPhase: 'r16', legs: { ...DEFAULT_LEGS }, thirdPlace: false, ties: {} };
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

  // Preenche os times das fases seguintes (vencedores; perdedores das semis no 3º lugar) e calcula cada resultado.
  function resolveKnockout(competition) {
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
    order.forEach((phase, at) => {
      const previous = at ? resolved[order[at - 1].key].ties : null;
      build(phase, previous ? index => [previous[index * 2].result.winnerId, previous[index * 2 + 1].result.winnerId] : null);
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
      teamId, abbr: team.abbr || team.name || '', crest: team.crest || '', primary: team.primary || '',
      score: last ? String(last[side]) : '',
      aggregate: legs === 2 && tie.leg2 && result.aggregate ? String(result.aggregate[side]) : '',
      penalties: tie.penalties ? String(tie.penalties[side]) : ''
    };
  }

  const titleOf = competition => String((competition && competition.name) || '').toLocaleUpperCase('pt-BR');
  const pairsOf = (phase, catalog) => phase.ties.map(tie => ({ id: tie.id, home: slotView(tie, 'home', phase.legs, catalog), away: slotView(tie, 'away', phase.legs, catalog) }));

  // Chave do pacote: quartas, semis e final; o título da direita é a fase mais adiantada que já tem time.
  function bracketSnapshot(competition, catalog) {
    if (!competition || !competition.knockout || !competition.knockout.enabled) return null;
    const phases = resolveKnockout(competition).phases;
    const ties = {};
    ['qf', 'sf', 'final'].forEach(key => { ties[key] = pairsOf(phases.find(phase => phase.key === key), catalog); });
    const any = key => ties[key].some(pair => pair.home || pair.away);
    const phaseTitle = any('final') ? 'FINAL' : any('sf') ? 'SEMIFINAL' : 'QUARTAS DE FINAL';
    return { kind: 'bracket', title: titleOf(competition), phaseTitle, ties };
  }

  // Lista de confrontos de uma fase (todos ou os escolhidos), em páginas de 16.
  function phaseSnapshot(competition, catalog, phaseKey, tieIds = []) {
    if (!competition || !competition.knockout || !competition.knockout.enabled) return null;
    const phase = resolveKnockout(competition).phases.find(item => item.key === phaseKey);
    if (!phase) return null;
    const wanted = (tieIds || []).length ? new Set(tieIds) : null;
    const pairs = pairsOf(phase, catalog).filter(pair => !wanted || wanted.has(pair.id));
    if (!pairs.length) return null;
    const pages = [];
    for (let index = 0; index < pairs.length; index += PAGE_SIZE) pages.push(pairs.slice(index, index + PAGE_SIZE));
    return { kind: 'phase', title: titleOf(competition), phaseTitle: phase.title, pages };
  }

  window.PlacarKnockout = { PHASES, THIRD, START_PHASES, DEFAULT_LEGS, PAGE_SIZE, defaultKnockout, phaseList, emptyTie, parseScore, tieResult, resolveKnockout, slotView, bracketSnapshot, phaseSnapshot };
})();
