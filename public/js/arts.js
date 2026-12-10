(function () {
  'use strict';

  // Artes por cena e link de uma arte só (mockup aprovado em 2026-11-30: imagens-sportv/mockups/artes-por-cena.png).
  // Uma regra só para a tela do OBS e para o painel: o estado lido do servidor é filtrado uma vez (view) e todo o resto
  // do programa desenha o que sobrou.

  // keys: pedidos do painel; main: o pedido usado no "Testar agora".
  const GROUPS = [
    { id: 'placar', label: 'Placar e relógio', note: 'gol, nomes, pênaltis, placar embaixo', keys: ['lowScoreShow'], main: '' },
    { id: 'lances', label: 'Lances', note: 'autor, cartão, troca, VAR', keys: [], main: '' },
    { id: 'escalacao', label: 'Escalação', note: 'animada e faixa', keys: ['lineupBarShow'], main: 'lineup' },
    { id: 'apresentacao', label: 'Apresentação', note: 'pré-jogo, clima, arbitragem, contagem', keys: ['introShow', 'venueShow', 'officialsShow', 'countdownShow'], main: 'introShow' },
    { id: 'tabelas', label: 'Tabelas', note: 'classificação, grupos, rodada', keys: ['tableShow', 'roundShow'], main: 'tableShow' },
    { id: 'dividida', label: 'Tela dividida', note: 'duas câmeras', keys: ['splitShow'], main: 'splitShow' },
    { id: 'copa', label: 'Copa', note: 'chave, confrontos', keys: ['cupShow'], main: 'cupShow' },
    { id: 'estatisticas', label: 'Estatísticas', note: 'tela, ranking, confronto direto, artilharia', keys: ['halfStatsShow', 'rankingShow', 'h2hShow', 'scorersShow'], main: 'halfStatsShow' },
    { id: 'textos', label: 'Textos', note: 'nome, entrevista, notícia, resultado', keys: ['nameShow', 'textShow', 'interviewShow', 'resultShow', 'matchupShow'], main: 'nameShow' },
    { id: 'proximos', label: 'Próximos e promo', note: '', keys: ['nextShow', 'promoShow'], main: 'nextShow' },
    { id: 'letreiro', label: 'Letreiro', note: 'outros jogos', keys: ['tickerShow'], main: 'tickerShow' },
    { id: 'vinhetas', label: 'Vinhetas', note: 'por cima desta cena', keys: ['vinhetaShow'], main: 'vinhetaShow' },
    { id: 'publico', label: 'Enquete e público', note: 'e melhor em campo', keys: ['pollShow', 'crowdShow', 'motmShow'], main: 'motmShow' }
  ];
  // Só nos links: na cena, estas peças já têm chave própria.
  const EXTRA = { id: 'cenario', label: 'Fundo, cena live e escalação fixa', note: '', keys: [], main: '' };
  const IDS = GROUPS.map(group => group.id);
  const LINK_IDS = [...IDS, EXTRA.id];
  const PRESETS = [
    { id: 'all', label: 'Tudo', off: [] },
    { id: 'board', label: 'Só o placar', off: IDS.filter(id => !['placar', 'lances'].includes(id)) },
    { id: 'arts', label: 'Só as artes', off: ['placar', 'lances', 'letreiro'] },
    { id: 'lineup', label: 'Só a escalação', off: IDS.filter(id => id !== 'escalacao') }
  ];
  const PACKS = [
    { id: 'pacote-placar', name: 'Placar', note: 'placar e lances', so: ['placar', 'lances'] },
    { id: 'pacote-artes', name: 'Artes', note: 'tudo, menos placar, escalação e letreiro', so: IDS.filter(id => !['placar', 'lances', 'letreiro', 'escalacao', 'vinhetas'].includes(id)) },
    { id: 'pacote-escalacao', name: 'Escalação', note: 'animada e faixa', so: ['escalacao'] },
    { id: 'pacote-letreiro', name: 'Letreiro', note: 'outros jogos', so: ['letreiro'] }
  ];
  const POSITIONS = [['full', 'Tela inteira'], ['tl', 'Canto de cima, à esquerda'], ['tr', 'Canto de cima, à direita'], ['bl', 'Canto de baixo, à esquerda'], ['br', 'Canto de baixo, à direita'], ['center', 'Meio da tela']];

  const items = state => ((state && state.visuals && state.visuals.items) || []).filter(Boolean);
  const offOf = visual => ((visual && visual.arts && Array.isArray(visual.arts.off)) ? visual.arts.off : []);
  // Grupo de um pedido. A estatística do placar (statShow) é faixa do pé só no SporTV; nos outros fica presa ao placar.
  function groupOf(key, template = 'tv') {
    if (key === 'statShow') return template === 'sportv' ? 'estatisticas' : 'placar';
    const group = GROUPS.find(item => item.keys.includes(key));
    return group ? group.id : '';
  }
  function baseOf(state, link) {
    const list = items(state);
    return list.find(visual => visual.id === link.base) || list.find(visual => visual.id === (state.visuals || {}).mainId) || list[0] || null;
  }
  // Uma saída mostra este grupo? (cena inteira ou link)
  const sceneHas = (visual, id) => !offOf(visual).includes(id);
  const templateOf = (state, link) => link.theme || (((baseOf(state, link) || {}).modules || {}).scoreboard || {}).template || 'tv';

  // Pedido retirado, cada um no seu formato; o id continua o mesmo.
  function hidden(key, request) {
    if (key === 'tickerShow') return { ...request, enabled: false };
    if (key === 'statShow') return { ...request, active: false };
    return { ...request, action: 'hide' };
  }
  // memory: ids barrados nesta tela. Religar o grupo não solta um pedido velho: a arte volta no próximo pedido.
  // (Letreiro é ligado e desligado, não tem id: volta na hora.)
  function barred(memory, key, id, off) {
    if (off) { if (id) memory.set(key, id); return true; }
    return Boolean(id) && memory.get(key) === id;
  }
  // Só se a arte vai mesmo aparecer um lance: gol continua (número, som e trilha), sem o autor.
  function filterEvents(events, showPlays) {
    if (showPlays || !events || !Array.isArray(events.items)) return events;
    return {
      ...events,
      items: events.items.filter(event => !['card', 'sub', 'var', 'scorer'].includes(event.type)).map(event => {
        if (event.type !== 'goal' || !event.data || !event.data.scorer) return event;
        const { scorer, ...data } = event.data;
        return { ...event, data };
      })
    };
  }

  // Estado como esta tela deve ver. options: { visualId, link, covered, memory, test }.
  function view(state, options = {}) {
    const link = options.link || null;
    const memory = options.memory || new Map();
    const list = items(state);
    const base = link ? baseOf(state, link) : (options.visualId ? list.find(visual => visual.id === options.visualId) : list[0]);
    if (!base) return { state, visualId: options.visualId || '', off: [], partial: false, boardOff: false };
    const off = link ? LINK_IDS.filter(id => !(link.so || []).includes(id)) : offOf(base).filter(id => IDS.includes(id));
    const partial = Boolean(link) || off.length > 0;
    if (!partial) return { state, visualId: base.id, off, partial, boardOff: false };

    const modules = { ...(base.modules || {}) };
    modules.scoreboard = { ...(modules.scoreboard || {}) };
    if (link) {
      if (link.theme && link.theme !== modules.scoreboard.template) Object.assign(modules.scoreboard, { template: link.theme, x: 0, y: 0, scale: 1, open: false, stripX: 0, stripY: 0, textFont: '', numberFont: '', clockFont: '' });
      modules.scoreboard.enabled = true;
      if (link.game) {
        modules.scoreboard.gameId = link.game;
        modules.lineup = { ...(modules.lineup || {}), gameId: link.game };
      }
      if (off.includes('cenario')) {
        modules.background = { ...(modules.background || {}), enabled: false };
        modules.fixedLineup = { ...(modules.fixedLineup || {}), enabled: false };
        modules.liveScene = Object.fromEntries(Object.entries(modules.liveScene || {}).map(([key, value]) => [key, value && typeof value === 'object' ? { ...value, enabled: false } : value]));
        modules.liveScene.layout = '';
      }
    }
    const template = modules.scoreboard.template || 'tv';
    const boardOff = off.includes('placar');
    const visual = { ...(state.visual || {}) };
    Object.keys(visual).filter(key => groupOf(key, template) && visual[key] && typeof visual[key] === 'object').forEach(key => {
      if (barred(memory, key, key === 'tickerShow' ? 0 : visual[key].id, off.includes(groupOf(key, template)))) visual[key] = hidden(key, visual[key]);
    });
    // Plano B (modelo único): esta moldura desenha só os pedidos da lista (vinheta como "vinhetaShow:<tipo>").
    if (Array.isArray(options.only)) {
      const only = new Set(options.only);
      Object.keys(visual).filter(key => groupOf(key, template) && visual[key] && typeof visual[key] === 'object').forEach(key => {
        const id = key === 'vinhetaShow' ? 'vinhetaShow:' + (visual[key].kind || '') : key;
        if (!only.has(id) && !only.has(key)) visual[key] = hidden(key, visual[key]);
      });
    }
    if (off.includes('tabelas')) visual.tableAuto = { ...(visual.tableAuto || {}), enabled: false };
    if (boardOff) { visual.scoreboardVisible = false; visual.lowScoreAuto = false; }
    if (off.includes('lances')) visual.varShow = {};
    // Tela cheia noutra fonte: o placar e o letreiro desta saem e voltam depois.
    if (options.covered) { visual.scoreboardVisible = false; visual.tickerShow = hidden('tickerShow', visual.tickerShow || {}); }
    const lineup = modules.lineup || {};
    if (barred(memory, 'lineup', lineup.playId, off.includes('escalacao'))) modules.lineup = { ...lineup, enabled: false };

    const test = options.test;
    if (test && link) {
      GROUPS.filter(group => link.so.includes(group.id) && group.main).slice(0, 1).forEach(group => {
        if (group.main === 'lineup') modules.lineup = { ...lineup, enabled: true, playId: test };
        else if (group.main === 'tickerShow') visual.tickerShow = { ...(visual.tickerShow || {}), enabled: true };
        else visual[group.main] = { ...(visual[group.main] || {}), id: test, action: 'show', via: '' };
      });
      if (link.so.includes('placar')) visual.scoreboardVisible = true;
    }
    const scene = { ...base, modules, playTracks: link ? link.sound === true : base.playTracks };
    return {
      state: { ...state, visual, events: filterEvents(state.events, !off.includes('lances')), visuals: { ...state.visuals, items: list.map(item => (item === base ? scene : item)) } },
      visualId: base.id, off, partial, boardOff
    };
  }

  // Lugar e tamanho de um link: deslocamento e escala da tela 1920 × 1080.
  function placement(link) {
    const scale = Math.min(100, Math.max(20, Number(link.scale) || 100)) / 100;
    if (!link.pos || link.pos === 'full') return { x: 0, y: 0, scale: 1 };
    const [w, h] = [1920 * (1 - scale), 1080 * (1 - scale)];
    const spot = { tl: [0, 0], tr: [w, 0], bl: [0, h], br: [w, h], center: [w / 2, h / 2] }[link.pos] || [0, 0];
    return { x: Math.round(spot[0]), y: Math.round(spot[1]), scale };
  }

  // Nome pronto e id legível, sem repetir.
  function slug(name, taken = []) {
    const clean = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'arte';
    let id = clean;
    for (let n = 2; taken.includes(id); n += 1) id = `${clean}-${n}`;
    return id;
  }
  const THEMES = { tv: 'TV', linha: 'Linha', geometrico: 'Geométrico', soma: 'Soma', sportv: 'SporTV' };
  function nameFor(link, state) {
    const labels = [...GROUPS, EXTRA].filter(group => (link.so || []).includes(group.id)).map(group => group.label);
    const what = labels.length > 2 ? `${labels[0]} e mais ${labels.length - 1}` : labels.join(' e ') || 'Nada';
    return `${what} · ${THEMES[templateOf(state, link)] || ''}`.slice(0, 60);
  }
  const url = (origin, id) => `${origin}/overlay.html?link=${encodeURIComponent(id)}`;

  // Quem põe o placar deste jogo na tela: cenas com o placar e links de placar (program: cenas e links que o OBS mostra).
  function boardScenes(state) {
    const links = (state && state.artLinks) || [];
    return items(state).filter(visual => sceneHas(visual, 'placar') || links.some(link => link.so.includes('placar') && baseOf(state, link) === visual));
  }
  // Pedido que nenhuma saída mostra porque o grupo está desligado nas cenas (e nenhum link o mostra).
  function blockedEverywhere(state, keys) {
    const links = (state && state.artLinks) || [];
    const outputs = items(state).filter(visual => ((visual.modules || {}).scoreboard || {}).enabled !== false);
    if (!outputs.length) return false;
    const shows = key => outputs.some(visual => { const group = groupOf(key, ((visual.modules || {}).scoreboard || {}).template); return !group || sceneHas(visual, group); })
      || links.some(link => link.so.includes(groupOf(key, templateOf(state, link))));
    return keys.some(key => !shows(key));
  }

  window.PlacarArts = { GROUPS, EXTRA, IDS, LINK_IDS, PRESETS, PACKS, POSITIONS, THEMES, offOf, groupOf, baseOf, sceneHas, templateOf, view, placement, slug, nameFor, url, boardScenes, blockedEverywhere };
})();
