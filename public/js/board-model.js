(function () {
  'use strict';

  // Modelo de placar único (pedido de 10/12/2026): um modelo, escolhido na barra lateral do painel, vale para todas as cenas.
  // O modelo antigo de cada cena (modules.scoreboard.template) fica guardado e deixa de valer. Plano B (opcional): lista de
  // outros modelos que desenham, no desenho deles, o que o modelo no ar não tem. O tema do painel segue o modelo.
  // Desenho: docs/superpowers/specs/2026-12-10-modelo-unico-design.md. Usado no navegador e no servidor.

  const MODELS = [
    { id: 'tv', label: 'TV Globo', theme: 'globo', colors: ['#08174d', '#304adf', '#40eaf0'] },
    { id: 'sportv', label: 'SporTV', theme: 'sportv', colors: ['#0a003f', '#1cffee', '#ffffff'] },
    { id: 'geometrico', label: 'Geométrico', theme: 'padrao', colors: ['#111111', '#ffffff', '#e33b2f'] },
    { id: 'soma', label: 'Soma', theme: 'padrao', colors: ['#1b1b1b', '#ff6a00', '#ffd400'] },
    { id: 'linha', label: 'Linha', theme: 'padrao', colors: ['#000000', '#7a7a7a', '#ffffff'] }
  ];
  const IDS = MODELS.map(item => item.id);
  const cleanModel = value => (IDS.includes(value) ? value : '');
  const labelOf = id => (MODELS.find(item => item.id === id) || {}).label || id;
  const themeOf = id => (MODELS.find(item => item.id === id) || {}).theme || 'padrao';

  // O que cada modelo tem — até a tabela completa (medir Linha e Soma). Por enquanto só o que se sabe que falta.
  const ONLY = { rankingShow: ['sportv'], splitShow: ['sportv'] };
  const VINHETAS = { globoOne: ['tv'], globoTwo: ['tv'], highlights: ['sportv'], halftime: ['sportv'], premiere: ['sportv'], institutional: ['sportv'], custom: ['sportv'] };
  // Pedidos que nem todo modelo tem ("vinhetaShow:<tipo>" para as vinhetas).
  const LIMITED = [...Object.keys(ONLY), ...Object.keys(VINHETAS).map(kind => 'vinhetaShow:' + kind)];
  function modelHas(model, key, kind) {
    if (key === 'vinhetaShow') return kind ? (VINHETAS[kind] || IDS).includes(model) : true;
    return (ONLY[key] || IDS).includes(model);
  }
  const split = item => { const [key, kind] = String(item).split(':'); return [key, kind]; };

  const scenes = state => ((state && state.visuals && state.visuals.items) || []).filter(Boolean);
  // Sem modelo guardado (estado antigo): o da primeira cena com placar ligado, para nada mudar no ar ao atualizar.
  function defaultModel(state) {
    const first = scenes(state).find(item => item.modules && item.modules.scoreboard && item.modules.scoreboard.enabled !== false);
    return (first && cleanModel(first.modules.scoreboard.template)) || 'tv';
  }
  const boardModel = state => cleanModel(((state && state.visual) || {}).boardModel) || defaultModel(state);
  function cleanFallback(list, model) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(id => { if (cleanModel(id) && id !== model && !out.includes(id)) out.push(id); });
    return out;
  }
  const fallbackOf = state => cleanFallback(((state && state.visual) || {}).boardFallback, boardModel(state));

  // De onde vem a arte: o modelo no ar; senão o primeiro do plano B que tem; senão nenhum (não aparece).
  function resolveArt(state, key, kind) {
    const model = boardModel(state);
    if (modelHas(model, key, kind)) return { model, via: false };
    const other = fallbackOf(state).find(id => modelHas(id, key, kind));
    return other ? { model: other, via: true } : null;
  }
  // Plano B no ar: cada modelo da lista recebe só o que o modelo no ar não tem e nenhum anterior da lista cobre.
  function fallbackPlan(state) {
    const model = boardModel(state);
    let missing = LIMITED.filter(item => !modelHas(model, ...split(item)));
    const plan = [];
    fallbackOf(state).forEach(id => {
      const keys = missing.filter(item => modelHas(id, ...split(item)));
      if (keys.length) { plan.push({ model: id, keys }); missing = missing.filter(item => !keys.includes(item)); }
    });
    return plan;
  }
  // Cópia do estado em que toda cena desenha com o modelo no ar (os links com tema próprio continuam com o tema deles).
  function withBoardModel(state) {
    if (!state || !state.visuals || !Array.isArray(state.visuals.items)) return state;
    const model = boardModel(state);
    const items = state.visuals.items.map(item => (item && item.modules && item.modules.scoreboard
      ? { ...item, modules: { ...item.modules, scoreboard: { ...item.modules.scoreboard, template: model } } } : item));
    return { ...state, visuals: { ...state.visuals, items } };
  }

  const rules = { MODELS, LIMITED, cleanModel, labelOf, themeOf, modelHas, defaultModel, boardModel, cleanFallback, resolveArt, fallbackPlan, withBoardModel };
  if (typeof module !== 'undefined' && module.exports) module.exports = rules;
  if (typeof window !== 'undefined') window.PlacarBoardModel = rules;
})();
