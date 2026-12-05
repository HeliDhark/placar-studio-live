(function () {
  'use strict';

  // Central de acontecimentos (regras puras): compara o estado com a última referência e diz o que aconteceu, uma vez,
  // com o jogo, a origem (painel, sofascore, sistema) e o minuto. O servidor numera e guarda; os placares só leem.
  // Gol pelo número do placar (3→5 são dois gols), nunca por tempo. Ordem: VAR, cartão, substituição, gols,
  // autor sem gol, período, pênaltis, telas e teste de gol.
  const REQUESTS = ['var', 'card', 'sub', 'scorer', 'stat', 'intro', 'table', 'cup', 'track'];
  const SCREENS = ['stat', 'intro', 'table', 'cup'];
  const number = value => Math.max(0, Math.floor(Number(value) || 0));
  const games = state => (state && state.games && Array.isArray(state.games.items) ? state.games.items : []);
  const scenes = state => (state && state.visuals && Array.isArray(state.visuals.items) ? state.visuals.items : []);
  const request = (state, key) => ((state && state.visual) || {})[`${key}Show`] || {};

  function clockSeconds(clock, now) {
    const base = number(clock && clock.seconds);
    if (!clock || !clock.running || !clock.startedAt || clock.mode === 'manual') return base;
    const elapsed = Math.max(0, Math.floor((now - Number(clock.startedAt)) / 1000));
    return clock.mode === 'countdown' ? Math.max(0, base - elapsed) : base + elapsed;
  }

  // Minuto do lance, como na TV (23:10 → 23'); antes do jogo, vazio.
  function minuteOf(game, now) {
    const match = (game && game.match) || {};
    if (!match.period || match.period === 'PRE_GAME' || match.period === 'WARMUP') return '';
    return `${Math.floor(clockSeconds(match.clock, now) / 60) + 1}'`;
  }

  function penaltyMarks(game) {
    const penalties = (game && game.penalties) || {};
    const rounds = Array.isArray(penalties.rounds) ? penalties.rounds : [];
    return rounds.map(round => ({ home: [...((round && round.home) || [])], away: [...((round && round.away) || [])] }));
  }

  function snapshot(state) {
    return {
      games: Object.fromEntries(games(state).map(game => [game.id, {
        home: number(game.match && game.match.scoreHome), away: number(game.match && game.match.scoreAway),
        period: (game.match && game.match.period) || '', halt: (game.match && game.match.halt) || '', penalties: penaltyMarks(game)
      }])),
      requests: Object.fromEntries(REQUESTS.map(key => [key, number(request(state, key).id)])),
      stat: Boolean(request(state, 'stat').active),
      goalTests: Object.fromEntries(scenes(state).map(scene => [scene.id, number((((scene.modules || {}).scoreboard || {}).goalTest || {}).id)])),
      lineups: Object.fromEntries(scenes(state).map(scene => { const lineup = (scene.modules || {}).lineup || {}; return [scene.id, { enabled: lineup.enabled === true, playId: number(lineup.playId) }]; }))
    };
  }

  function detectEvents(memory, state, context = {}) {
    const next = snapshot(state);
    if (!memory) return { memory: next, events: [] };
    const now = context.now || Date.now();
    const origin = context.origin || 'sistema';
    const contextGame = games(state).find(game => game.id === context.gameId) || games(state)[0] || null;
    const contextGameId = contextGame ? contextGame.id : '';
    const events = [];
    // period: o tempo do jogo no lance (o "47'" do acréscimo do 1º tempo não se confunde com o 47' do 2º).
    const add = (type, gameItem, data) => events.push({ type, gameId: gameItem ? gameItem.id : '', origin, minute: minuteOf(gameItem, now), period: ((gameItem && gameItem.match) || {}).period || '', data });
    // Jogos em leitura silenciosa (primeira leitura do link, troca de link): placar, período e pênaltis só viram referência.
    const quiet = new Set(context.quietGameIds || []);
    const watched = game => (memory.games || {})[game.id] && !quiet.has(game.id) ? memory.games[game.id] : null;
    const isNew = key => next.requests[key] && next.requests[key] !== (memory.requests || {})[key];

    if (isNew('var')) {
      const value = request(state, 'var');
      add('var', contextGame, { phase: value.phase, side: value.side || '', kind: value.kind, motive: value.motive || '', decision: value.decision, decisionText: value.decisionText || '', cardType: value.cardType, catalogPlayerId: value.catalogPlayerId || '', number: value.number || '', name: value.name || '' });
    }
    if (isNew('card')) {
      const value = request(state, 'card');
      add('card', contextGame, { side: value.side === 'away' ? 'away' : 'home', role: value.role === 'coach' ? 'coach' : '', type: value.type, catalogPlayerId: value.catalogPlayerId || '', number: value.number || '', name: value.name || '', ...(value.suspended === true ? { suspended: true } : {}) });
    }
    if (isNew('sub')) {
      const value = request(state, 'sub');
      const list = Array.isArray(value.events) && value.events.length ? value.events : (value.pairs && value.pairs.length ? [{ side: value.side, pairs: value.pairs }] : []);
      add('sub', contextGame, { events: list.map(item => ({ side: item.side === 'away' ? 'away' : 'home', pairs: item.pairs || [] })) });
    }

    // Gols e correções, jogo a jogo; o autor (gol com autor) vai no último gol daquele lado do jogo do pedido.
    const scorerRequest = isNew('scorer') ? request(state, 'scorer') : null;
    let scorerUsed = false;
    games(state).forEach(game => {
      const before = watched(game);
      const after = next.games[game.id];
      // Na disputa de pênaltis o número que muda não é gol nem correção (como o placar sempre fez).
      // Resultado decretado (W.O.): o número muda sem ser gol nem correção, ao pôr e ao tirar a marca.
      if (!before || ['PENALTY_WAIT', 'PENALTIES'].includes(after.period) || after.halt === 'W.O.' || before.halt === 'W.O.') return;
      ['home', 'away'].forEach(side => {
        if (after[side] < before[side]) add('goalCancel', game, { side, from: before[side], to: after[side] });
        for (let score = before[side] + 1; score <= after[side]; score += 1) {
          const data = { side, from: score - 1, to: score };
          if (score === after[side] && scorerRequest && scorerRequest.withGoal && !scorerUsed && game.id === contextGameId && (scorerRequest.side === 'away' ? 'away' : 'home') === side) {
            data.scorer = { catalogPlayerId: scorerRequest.catalogPlayerId || '', number: scorerRequest.number || '', name: scorerRequest.name || '', ...(scorerRequest.ownGoal ? { ownGoal: true } : {}) };
            scorerUsed = true;
          }
          add('goal', game, data);
        }
      });
    });
    if (scorerRequest && !scorerUsed) {
      add('scorer', contextGame, { side: scorerRequest.side === 'away' ? 'away' : 'home', catalogPlayerId: scorerRequest.catalogPlayerId || '', number: scorerRequest.number || '', name: scorerRequest.name || '', ...(scorerRequest.ownGoal ? { ownGoal: true } : {}) });
    }

    games(state).forEach(game => {
      const before = watched(game);
      const after = next.games[game.id];
      if (before && before.period !== after.period) add('period', game, { from: before.period, to: after.period });
    });
    games(state).forEach(game => {
      const before = watched(game);
      if (!before) return;
      next.games[game.id].penalties.forEach((round, roundIndex) => ['home', 'away'].forEach(side => round[side].forEach((value, index) => {
        const old = ((before.penalties[roundIndex] || {})[side] || [])[index];
        if ((value === true || value === false) && value !== old) add('penalty', game, { side, round: roundIndex, index, result: value });
      })));
    });

    // Trilha de gol tocada ou parada à mão pelo painel.
    if (isNew('track')) {
      const value = request(state, 'track');
      add('track', contextGame, { action: value.action === 'play' ? 'play' : 'stop', side: value.side === 'away' ? 'away' : 'home' });
    }
    SCREENS.forEach(key => {
      if (!isNew(key)) return;
      const value = request(state, key);
      const action = key === 'stat' ? (value.active ? 'show' : 'hide') : (value.action === 'show' ? 'show' : 'hide');
      add('screen', contextGame, { kind: key, action, request: JSON.parse(JSON.stringify(value)) });
    });
    scenes(state).forEach(scene => {
      const before = (memory.lineups || {})[scene.id];
      const after = next.lineups[scene.id];
      if (!before) return;
      const sceneGame = games(state).find(game => game.id === ((scene.modules || {}).lineup || {}).gameId) || contextGame;
      if (after.enabled && (!before.enabled || after.playId !== before.playId)) add('screen', sceneGame, { kind: 'lineup', action: 'show', visualId: scene.id });
      else if (!after.enabled && before.enabled) add('screen', sceneGame, { kind: 'lineup', action: 'hide', visualId: scene.id });
    });
    scenes(state).forEach(scene => {
      const goalTest = (((scene.modules || {}).scoreboard || {}).goalTest) || {};
      const before = (memory.goalTests || {})[scene.id];
      if (before === undefined || !next.goalTests[scene.id] || next.goalTests[scene.id] === before) return;
      const sceneGame = games(state).find(game => game.id === ((scene.modules || {}).scoreboard || {}).gameId) || contextGame;
      add('goalTest', sceneGame, { side: goalTest.side === 'away' ? 'away' : 'home', visualId: scene.id });
    });
    return { memory: next, events };
  }

  const api = { detectEvents, minuteOf };
  if (typeof window !== 'undefined') window.PlacarEvents = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
