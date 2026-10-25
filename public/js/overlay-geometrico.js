(function () {
  'use strict';

  // Modelo Geométrico (arte do usuário): quadro preto com os números e a linha branca no meio, blocos pretos com a
  // sigla e a faixa metade cor do time, caixa branca do relógio embaixo. Entrada com os escudos (contornos nas cores do
  // time), placar aberto pelo botão (nomes completos, escudos nas pontas e o campeonato).

  // ---- Regras puras (testadas) ----
  const PERIODS = { FIRST_HALF: '1T', SECOND_HALF: '2T', EXTRA_FIRST: '1P', EXTRA_SECOND: '2P' };
  const CONTEXT = { PRE_GAME: 'PRÉ-JOGO', WARMUP: 'PRÉ-JOGO', HALF_TIME: 'INTERVALO', EXTRA_INTERVAL: 'INT. PRORROGAÇÃO', PENALTY_WAIT: 'PÊNALTIS', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL' };
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');

  // Contornos do escudo: principal e secundária (secundária ausente ou parecida → principal escurecida).
  const ringColors = (primary, secondary) => window.PlacarLinhaRules.goalColors(primary, secondary);

  // Placar de dois ou três dígitos: o número diminui para caber na metade do quadro (a forma nunca muda).
  const digitScale = score => (String(Math.max(0, Math.floor(Number(score) || 0))).length >= 3 ? 0.45 : String(Math.max(0, Math.floor(Number(score) || 0))).length === 2 ? 0.62 : 1);

  function clockLabel(match, now) {
    const P = window.Placar;
    if (!PERIODS[match.period]) return { text: CONTEXT[match.period] || 'PRÉ-JOGO', added: '' };
    const clock = match.clock || {};
    const added = Math.max(0, Math.floor(Number(match.additionalTime) || 0));
    return { text: `${PERIODS[match.period]} ${P.formatClock(P.displayClockSeconds(match.period, clock, now), clock)}`, added: added ? `+${added}` : '' };
  }

  function geoSnapshot(game, now = Date.now()) {
    const match = (game && game.match) || {};
    const teams = (game && game.teams) || {};
    const L = window.PlacarLinhaRules;
    const team = side => {
      const value = teams[side] || {};
      const abbr = upper(value.abbr) || (side === 'home' ? 'CAS' : 'FOR');
      const primary = hex(value.primary) || (side === 'home' ? '#e33b2f' : '#1769d2');
      return { abbr, name: upper(value.name) || abbr, crest: value.crest || '', strip: L.liftBlack(primary), ring: ringColors(primary, hex(value.secondary)) };
    };
    const score = value => Math.max(0, Math.floor(Number(value) || 0));
    return { home: team('home'), away: team('away'), homeScore: score(match.scoreHome), awayScore: score(match.scoreAway), clock: clockLabel(match, now), competition: upper(match.competition) };
  }

  window.PlacarGeometricoRules = { geoSnapshot, digitScale, ringColors, clockLabel };
  if (typeof document === 'undefined') return;
})();
