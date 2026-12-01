(function () {
  'use strict';

  // O que o painel manda ao servidor. Os jogos nunca vão em lista inteira (uma lista velha apagaria o que outro painel ou
  // o alimentador acabou de gravar): vai só o que mudou, com o id do jogo.
  //   gameUnset { id: { 'a.b': true } } (campos que sumiram, antes de tudo) · gamePatches { id: { campos } } ·
  //   gamesAdd { id: jogo } · gamesRemove { id: true }

  const GAME_KEYS = ['match', 'teams', 'penalties', 'lineups', 'stats', 'statsLocks', 'sofascore', 'feedSources'];
  const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function deepMerge(target, patch) {
    if (!isObject(patch)) return target;
    for (const [key, value] of Object.entries(patch)) {
      if (isObject(value)) {
        if (!isObject(target[key])) target[key] = {};
        deepMerge(target[key], value);
      } else target[key] = value;
    }
    return target;
  }

  // Só o que mudou de before para after (listas vão inteiras). undefined = nada mudou.
  function diff(before, after) {
    if (!isObject(before) || !isObject(after)) return same(before, after) ? undefined : clone(after);
    const out = {};
    for (const [key, value] of Object.entries(after)) {
      const part = diff(before[key], value);
      if (part !== undefined) out[key] = part;
    }
    return Object.keys(out).length ? out : undefined;
  }

  // Caminhos que existiam em before e sumiram em after (ex.: quem saiu, ao trocar o elenco inteiro).
  function missing(before, after, base = '') {
    if (!isObject(before) || !isObject(after)) return [];
    return Object.keys(before).flatMap(key => (Object.prototype.hasOwnProperty.call(after, key) ? missing(before[key], after[key], `${base}${key}.`) : [`${base}${key}`]));
  }
  function unset(target, path) {
    const keys = path.split('.');
    const last = keys.pop();
    const parent = keys.reduce((value, key) => (isObject(value) ? value[key] : undefined), target);
    if (isObject(parent)) delete parent[last];
  }

  // Pedido do painel → pedido por jogo. games: a lista de antes da mudança; activeId: o jogo selecionado.
  function routeGames(patch, games, activeId) {
    const hasGame = GAME_KEYS.some(key => Object.prototype.hasOwnProperty.call(patch, key));
    const list = isObject(patch.games) && Array.isArray(patch.games.items) ? patch.games.items : null;
    if (!hasGame && !list) return patch;
    const out = clone(patch);
    const patches = {};
    if (list) {
      delete out.games.items;
      if (!Object.keys(out.games).length) delete out.games;
      const before = new Map(games.map(game => [game.id, game]));
      const after = new Set(list.map(game => game.id));
      list.forEach(game => {
        if (!before.has(game.id)) { out.gamesAdd = { ...(out.gamesAdd || {}), [game.id]: clone(game) }; return; }
        const part = diff(before.get(game.id), game);
        if (part) patches[game.id] = part;
        const gone = missing(before.get(game.id), game);
        if (gone.length) out.gameUnset = { ...(out.gameUnset || {}), [game.id]: Object.fromEntries(gone.map(path => [path, true])) };
      });
      games.filter(game => !after.has(game.id)).forEach(game => { out.gamesRemove = { ...(out.gamesRemove || {}), [game.id]: true }; });
    }
    if (hasGame) {
      const part = {};
      GAME_KEYS.forEach(key => {
        if (!Object.prototype.hasOwnProperty.call(out, key)) return;
        part[key] = out[key];
        delete out[key];
      });
      patches[activeId] = deepMerge(patches[activeId] || {}, part);
    }
    if (Object.keys(patches).length) out.gamePatches = patches;
    return out;
  }

  // Aplica o pedido no estado do painel (a tela já mostra antes de o servidor responder). Pode repetir.
  function apply(state, patch) {
    const { gamePatches, gamesAdd, gamesRemove, gameUnset, ...rest } = clone(patch);
    deepMerge(state, rest);
    const games = state.games && Array.isArray(state.games.items) ? state.games.items : [];
    Object.keys(gamesRemove || {}).forEach(id => { const index = games.findIndex(game => game.id === id); if (index >= 0 && games.length > 1) games.splice(index, 1); });
    Object.entries(gamesAdd || {}).forEach(([id, game]) => { if (!games.some(item => item.id === id)) games.push(game); });
    Object.entries(gameUnset || {}).forEach(([id, paths]) => { const game = games.find(item => item.id === id); if (game) Object.keys(paths).forEach(path => unset(game, path)); });
    Object.entries(gamePatches || {}).forEach(([id, part]) => { const game = games.find(item => item.id === id); if (game) deepMerge(game, part); });
    return state;
  }

  // Dois pedidos num só: o mais novo manda (o que ele tirou sai também do mais antigo).
  function combine(older, newer) {
    const out = clone(older);
    Object.entries(newer.gameUnset || {}).forEach(([id, paths]) => { const part = out.gamePatches && out.gamePatches[id]; if (part) Object.keys(paths).forEach(path => unset(part, path)); });
    return deepMerge(out, clone(newer));
  }

  // Em vez de substituir todas as competições do Banco, envia apenas as alteradas e
  // a versão de onde cada edição partiu. O servidor pode conciliar partidas distintas.
  function competitionRequest(state, patch) {
    const rounds = patch.visual && patch.visual.liveRounds;
    const guard = {};
    for (const [id, part] of Object.entries(rounds || {})) {
      if (!Array.isArray(part.games)) continue;
      const live = ((state.visual || {}).liveRounds || {})[id] || {};
      guard[id] = { games: live.games || [], closedGameId: live.closedGameId || '', closedEventIds: live.closedEventIds || [] };
    }
    if (!Array.isArray(patch.catalog && patch.catalog.competitions) && !Object.keys(guard).length) return patch;
    const wire = { ...patch };
    if (Object.keys(guard).length) wire.roundGuard = clone(guard);
    if (Array.isArray(patch.catalog && patch.catalog.competitions)) {
      const before = new Map((state.catalog.competitions || []).map(item => [item.id, item]));
      const after = new Map(patch.catalog.competitions.map(item => [item.id, item]));
      if (Array.isArray(patch.catalog.teams) && !same(state.catalog.teams, patch.catalog.teams)) {
        wire.catalogTeamIds = (state.catalog.teams || []).map(team => team.id);
        const newIds = new Set(patch.catalog.teams.map(team => team.id));
        const removed = new Set(wire.catalogTeamIds.filter(id => !newIds.has(id)));
        if (removed.size) for (const [id, item] of after) {
          if (item.matches) after.set(id, { ...item, matches: item.matches.filter(game => !removed.has(game.homeId) && !removed.has(game.awayId)) });
        }
      }
      wire.competitionChanges = [...new Set([...before.keys(), ...after.keys()])].filter(id => !same(before.get(id), after.get(id)))
        .map(id => ({ id, before: before.get(id) || null, after: after.get(id) || null }));
      wire.catalog = Object.fromEntries(Object.entries(patch.catalog).filter(([key, value]) => key !== 'competitions' && !same(state.catalog[key], value)));
      if (!Object.keys(wire.catalog).length) delete wire.catalog;
    }
    return clone(wire);
  }

  window.PlacarPatchQueue = { GAME_KEYS, diff, routeGames, apply, combine, deepMerge, competitionRequest };
})();
