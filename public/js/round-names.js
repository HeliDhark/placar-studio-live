(function () {
  'use strict';

  // Nome da rodada/fase que o SofaScore manda em inglês ("Quarterfinals") vira português ("Quartas de final").
  // O que não está na lista (ou já vem em português) passa como veio.
  const EXACT = {
    'final': 'Final',
    'finals': 'Final',
    'grand final': 'Final',
    'semifinal': 'Semifinal',
    'semifinals': 'Semifinal',
    'semi-final': 'Semifinal',
    'semi-finals': 'Semifinal',
    'quarterfinal': 'Quartas de final',
    'quarterfinals': 'Quartas de final',
    'quarter-final': 'Quartas de final',
    'quarter-finals': 'Quartas de final',
    'round of 16': 'Oitavas de final',
    'eighthfinals': 'Oitavas de final',
    'eighth-finals': 'Oitavas de final',
    'round of 32': '16 avos de final',
    'round of 64': '32 avos de final',
    'round of 128': '64 avos de final',
    'match for 3rd place': 'Disputa do 3º lugar',
    '3rd place final': 'Disputa do 3º lugar',
    'third place': 'Disputa do 3º lugar',
    'third place play-off': 'Disputa do 3º lugar',
    'play-off round': 'Repescagem',
    'playoff round': 'Repescagem',
    'playoffs': 'Repescagem',
    'play-offs': 'Repescagem',
    'knockout round play-offs': 'Repescagem',
    'qualification': 'Fase preliminar',
    'qualification round': 'Fase preliminar',
    'preliminary round': 'Fase preliminar',
    'group stage': 'Fase de grupos',
    'league phase': 'Fase de liga',
    'regular season': 'Fase regular'
  };
  const ORDINAL = { 1: '1ª', 2: '2ª', 3: '3ª', 4: '4ª', 5: '5ª', 6: '6ª', 7: '7ª', 8: '8ª' };
  function roundNamePt(value) {
    const raw = String(value === undefined || value === null ? '' : value).trim();
    if (!raw) return '';
    const key = raw.toLowerCase().replace(/\s+/g, ' ');
    if (EXACT[key]) return EXACT[key];
    let m = key.match(/^round (\d{1,3})$/);
    if (m) return `${m[1]}ª rodada`;
    m = key.match(/^(\d)(?:st|nd|rd|th) round$/);
    if (m) return `${ORDINAL[m[1]] || `${m[1]}ª`} fase`;
    m = key.match(/^group ([a-z0-9]{1,2})$/);
    if (m) return `Grupo ${m[1].toUpperCase()}`;
    m = key.match(/^qualification round (\d)$/);
    if (m) return `${ORDINAL[m[1]] || `${m[1]}ª`} fase preliminar`;
    return raw;
  }

  const api = { roundNamePt };
  if (typeof window !== 'undefined') window.PlacarRoundNames = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
