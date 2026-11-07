(function () {
  'use strict';

  // Chave da copa pelo SofaScore (regras puras): a chave lida (normalizeCupTree) entra no mata-mata da competição do
  // Banco. Usado no botão "Importar chave" (painel) e na chave "Chave pelo SofaScore" (servidor, a cada leitura).
  const START_PHASES = ['r64', 'r32', 'r16', 'qf'];
  const copy = value => JSON.parse(JSON.stringify(value));
  const flipScore = score => (score ? { home: score.away, away: score.home } : null);

  // Mesmos times: perna nova substitui, vazia mantém a do Banco (com os times invertidos, invertida); times
  // diferentes: o confronto é trocado. Vencedor do SofaScore manda; sem ele, fica o do Banco (mesmos times).
  function mergeTie(stored, homeId, awayId, tie) {
    const same = stored.homeId === homeId && stored.awayId === awayId;
    const flipped = stored.homeId === awayId && stored.awayId === homeId && homeId && awayId;
    const kept = same ? stored : flipped ? { ...stored, leg1: flipScore(stored.leg1), leg2: flipScore(stored.leg2), penalties: flipScore(stored.penalties) } : {};
    return {
      id: stored.id, homeId, awayId,
      leg1: tie.leg1 || kept.leg1 || null, leg2: tie.leg2 || kept.leg2 || null, penalties: tie.penalties || kept.penalties || null,
      startAt: Number(tie.startAt) || 0, nextLeg: Number(tie.nextLeg) || 0,
      keptWinner: same || flipped ? stored.winnerId || '' : ''
    };
  }

  function mergeCupTree(catalog, competition, cup) {
    const teams = (catalog && Array.isArray(catalog.teams)) ? catalog.teams : [];
    const bySofascore = new Map(teams.map(team => [String((team.externalIds || {}).sofascore || ''), team.id]).filter(([id]) => id));
    const knockout = copy((competition && competition.knockout) || { enabled: false, startPhase: 'r16', legs: {}, thirdPlace: false, ties: {} });
    knockout.legs = knockout.legs || {};
    knockout.ties = knockout.ties || {};
    const phases = (cup && Array.isArray(cup.phases)) ? cup.phases : [];
    const unknown = new Map();
    const idOf = team => {
      if (!team) return '';
      const id = bySofascore.get(team.externalId);
      if (!id) unknown.set(team.externalId, team.name);
      return id || '';
    };
    phases.forEach(phase => {
      if (phase.legs === 1 || phase.legs === 2) knockout.legs[phase.key] = phase.legs;
      const list = knockout.ties[phase.key] || [];
      knockout.ties[phase.key] = phase.ties.map((tie, index) => {
        const stored = { id: `${phase.key}_${index + 1}`, homeId: '', awayId: '', leg1: null, leg2: null, penalties: null, winnerId: '', ...(list[index] || {}) };
        const homeId = idOf(tie.home);
        const awayId = idOf(tie.away);
        const { keptWinner, ...merged } = mergeTie(stored, homeId, awayId, tie);
        const winnerId = tie.winnerExternalId ? bySofascore.get(tie.winnerExternalId) || '' : keptWinner;
        return { ...merged, winnerId };
      });
    });
    const first = phases.map(phase => phase.key).find(key => START_PHASES.includes(key));
    if (phases.length) {
      knockout.enabled = true;
      knockout.startPhase = first || 'qf';
    }
    return { knockout, unknownTeams: [...unknown].map(([externalId, name]) => ({ externalId, name })) };
  }

  const api = { mergeCupTree };
  if (typeof window !== 'undefined') window.PlacarCupFeed = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
