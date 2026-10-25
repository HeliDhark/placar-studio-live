(function () {
  'use strict';

  // Faixas do Modelo Linha embaixo da barra: autor do gol, cartão, substituição, VAR e copa. Cada acontecimento da
  // central vira uma faixa (linhas de pílulas encadeadas); o desenho toca uma por vez, em fila.

  // ---- Regras puras (testadas) ----
  // Strip = { key, lines: Pill[][], hold (ms), sticky?, clear? }
  // Pill = { tone: black|grey|light|dark|team|verdict|red, text?, num?, icon?, crest?, bg?, color? }
  const L = () => window.PlacarLinhaRules;
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const liftBlack = value => L().liftBlack(value);
  const CANCELLED = ['goalCancelled', 'penaltyCancelled', 'cardCancelled'];
  const VAR_KINDS = { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };

  function teamOf(game, side) {
    const snap = L().linhaSnapshot(game);
    const team = snap[side === 'away' ? 'away' : 'home'];
    const raw = ((game && game.teams) || {})[side === 'away' ? 'away' : 'home'] || {};
    return { ...team, name: upper(raw.name) || team.abbr, rawText: /^#[0-9a-f]{6}$/i.test(raw.textColor || '') ? raw.textColor.toLowerCase() : '#ffffff' };
  }

  // Pílula na cor do time: preto vira cinza escuro; o texto é o que se lê nesse fundo.
  function teamPill(team, extra = {}) {
    const bg = liftBlack(team.primary);
    return { tone: 'team', bg, color: L().teamTextColor(bg, team.rawText || team.text, team.secondary), crest: team.crest || '', ...extra };
  }

  const playerName = (player, team) => upper(player && player.name) || (player && player.number ? `Nº ${player.number}` : team.name);
  const samePlayer = (a, b) => (a.catalogPlayerId && b.catalogPlayerId ? a.catalogPlayerId === b.catalogPlayerId
    : String(a.number || '') === String(b.number || '') && upper(a.name) === upper(b.name));

  // Quantos gols esse jogador já tem no jogo, contando este (pela lista da central).
  function goalOrder(events, gameId, scorer, uptoId) {
    return (events || []).filter(event => event.gameId === gameId && Number(event.id) <= Number(uptoId)).reduce((count, event) => {
      const player = event.type === 'goal' ? (event.data || {}).scorer : event.type === 'scorer' ? event.data : null;
      return player && samePlayer(player, scorer) ? count + 1 : count;
    }, 0);
  }

  function scorerStrip(game, side, scorer, minute, order) {
    const team = teamOf(game, side);
    const line = [{ tone: 'black', icon: 'ball' }, teamPill(team, { text: playerName(scorer, team) }), { tone: 'grey', text: minute || '', num: true }];
    if (order >= 2) line.push({ tone: 'light', text: `${order}º GOL NO JOGO` });
    return { key: 'scorer', lines: [line], hold: 5000 };
  }

  function cardStrip(game, side, card, minute) {
    const team = teamOf(game, side);
    const type = ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow';
    const line = [{ tone: 'black', icon: type }, teamPill(team, { text: playerName(card, team) }), { tone: 'grey', text: minute || '', num: true }];
    if (type === 'secondYellow') line.push({ tone: 'red', text: 'EXPULSO' });
    return { key: 'card', lines: [line], hold: 5000 };
  }

  function subStrip(game, side, pairs) {
    const team = teamOf(game, side);
    const lines = [[teamPill(team, { text: 'SUBSTITUIÇÃO' })]];
    (pairs || []).forEach(pair => {
      lines.push([{ tone: 'black', icon: 'up' }, teamPill(team, { text: playerName({ name: pair.inName, number: pair.inNumber }, team), crest: '' })]);
      lines.push([{ tone: 'black', icon: 'down' }, { tone: 'dark', text: playerName({ name: pair.outName, number: pair.outNumber }, team) }]);
    });
    return { key: 'sub', lines, hold: 6000 };
  }

  function varStrips(game, data, minute) {
    if (data.phase === 'clear') return [{ key: 'varClear', lines: [], hold: 0, clear: true }];
    const kinds = (window.Placar && window.Placar.VAR_KINDS) || VAR_KINDS;
    if (data.phase === 'check') {
      const line = [{ tone: 'black', icon: 'var' }, { tone: 'grey', icon: 'dot', text: kinds[data.kind] || kinds.check }];
      if (upper(data.motive)) line.push({ tone: 'light', text: upper(data.motive) });
      return [{ key: 'varCheck', lines: [line], hold: 0, sticky: true }];
    }
    const side = data.side === 'home' || data.side === 'away' ? data.side : '';
    const decisions = (window.Placar && window.Placar.VAR_DECISIONS) || {};
    const verdict = { tone: 'verdict', text: upper(data.decisionText) || decisions[data.decision] || '' };
    if (data.decision !== 'custom') verdict.icon = CANCELLED.includes(data.decision) ? 'cross' : 'check';
    const line = [{ tone: 'black', icon: 'var' }];
    if (side) line.push(teamPill(teamOf(game, side), { text: '' }));
    line.push(verdict);
    const strips = [{ key: 'varDecision', lines: [line], hold: 5000 }];
    const chained = window.PlacarRules && window.PlacarRules.varChainedCard ? window.PlacarRules.varChainedCard({ decision: data.decision, cardType: data.cardType }) : null;
    if (chained && side && data.name) strips.push(cardStrip(game, side, { type: chained, number: data.number, name: data.name }, minute));
    return strips;
  }

  function fromEvent(event, game, context = {}) {
    const data = (event && event.data) || {};
    const minute = (event && event.minute) || '';
    switch (event && event.type) {
      case 'goal':
        return data.scorer ? [scorerStrip(game, data.side, data.scorer, minute, goalOrder(context.events, event.gameId, data.scorer, event.id))] : [];
      case 'scorer':
        return [scorerStrip(game, data.side, data, minute, goalOrder(context.events, event.gameId, data, event.id))];
      case 'card':
        return [cardStrip(game, data.side, data, minute)];
      case 'sub':
        return (data.events || []).map(item => subStrip(game, item.side, item.pairs));
      case 'var':
        return varStrips(game, data, minute);
      default:
        return [];
    }
  }

  // Copa: volta = título · VOLTA + agregado; ida = título + "1º JOGO"; jogo único = só o título.
  function cupStrip(game, catalog) {
    const K = window.PlacarKnockout;
    const id = game && game.match && game.match.catalogCompetitionId;
    const competition = K && id && ((catalog && catalog.competitions) || []).find(item => item.id === id);
    const strip = competition ? K.tieStripRows(competition, game) : null;
    if (!strip) return null;
    const row = label => strip.rows.find(item => item.label === label);
    const total = row('AGREGADO');
    let line;
    if (total) line = [{ tone: 'black', text: `${strip.title} · VOLTA` }, { tone: 'grey', text: 'AGREGADO' }, { tone: 'light', text: `${total.home} – ${total.away}`, num: true }];
    else if (row('IDA') && !row('VOLTA')) line = [{ tone: 'black', text: strip.title }, { tone: 'grey', text: '1º JOGO' }];
    else line = [{ tone: 'black', text: strip.title }];
    return { key: 'cup', lines: [line], hold: 8000 };
  }

  window.PlacarLinhaStripRules = { liftBlack, teamPill, goalOrder, fromEvent, cupStrip };
  if (typeof document === 'undefined') return;
})();
