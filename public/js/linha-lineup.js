(function () {
  'use strict';

  // Escalação do Modelo Linha (tela cheia, conceitos aprovados): uma tela por linha do esquema (goleiro, defesa, meio,
  // ataque) com as fotos, depois o técnico, depois a lista com o campo. Cartões deste jogo e a luva do goleiro.

  // ---- Regras puras (testadas) ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const ROLES = { GK: ['GOLEIRO', 'GOL'], DF: ['DEFENSOR', 'DEF'], MF: ['MEIO-CAMPO', 'MEI'], FW: ['ATACANTE', 'ATA'] };
  const round1 = value => Math.round(value * 10) / 10;

  // Rótulo da tela de cada linha: 1ª goleiro, 2ª defesa, a última (da 3ª em diante) ataque, as outras meio-campo.
  const stepLabel = (index, count) => (index === 0 ? 'GOLEIRO' : index === 1 ? 'DEFESA' : index === count - 1 ? 'ATAQUE' : 'MEIO-CAMPO');

  // Cartões do jogo para um jogador: pelo id do Banco; sem ele, pelo número (e pelo nome, quando o cartão tem nome).
  function cardsFor(player, side, events, gameId) {
    const mine = (events || []).filter(event => event.type === 'card' && event.gameId === gameId && (event.data || {}).side === side).map(event => event.data).filter(data => {
      if (data.catalogPlayerId && player.catalogPlayerId) return data.catalogPlayerId === player.catalogPlayerId;
      return Boolean(data.number) && String(data.number) === String(player.number || '') && (!upper(data.name) || upper(data.name) === upper(player.name));
    });
    const yellow = mine.some(data => data.type === 'yellow' || data.type === 'secondYellow');
    const red = mine.some(data => data.type === 'red' || data.type === 'secondYellow');
    return [yellow && 'yellow', red && 'red'].filter(Boolean);
  }

  function linhaLineupSnapshot(game, side, events = [], module = {}) {
    const P = window.Placar;
    const L = window.PlacarLinhaRules;
    const lineup = (game && game.lineups && game.lineups[side]) || {};
    const lines = P.lineupLines(lineup);
    if (!lines.length) return null;
    const base = P.model3LineupSnapshot(game, side, module);
    const raw = (game && game.teams && game.teams[side]) || {};
    const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
    const bg = L.liftBlack(hex(raw.primary) || (side === 'away' ? '#1769d2' : '#e33b2f'));
    const gameId = game && game.id;
    const person = (item, keeper) => {
      const [role, short] = ROLES[item.position] || ['', ''];
      return { number: String(item.number || ''), name: upper(item.name), role, short, photo: item.photo || '', keeper, cards: cardsFor(item, side, events, gameId) };
    };
    const steps = lines.map((line, index) => ({ label: stepLabel(index, lines.length), players: line.map(item => person(item, index === 0)) }));
    const spots = P.lineupPitch(lines);
    const flat = steps.flatMap(step => step.players);
    return {
      team: { name: base.name, abbr: upper(base.abbr), crest: base.crest, bg, color: L.teamTextColor(bg, hex(raw.textColor) || '#ffffff', hex(raw.secondary)) },
      formation: base.formation,
      steps,
      coach: base.coach ? { name: upper(base.coach.name), photo: base.coach.photo || '' } : null,
      // Campo de 930 × 900 do conceito: goleiro embaixo (y 800), ataque em cima.
      pitch: flat.map((item, index) => ({ number: item.number, name: item.name, keeper: item.keeper, cards: item.cards, x: round1(465 + ((spots[index] || {}).x + 16) * 0.85), y: round1(800 + ((spots[index] || {}).y || 0) * 1.25) }))
    };
  }

  window.PlacarLinhaLineupRules = { linhaLineupSnapshot };
  if (typeof document === 'undefined') return;
})();
