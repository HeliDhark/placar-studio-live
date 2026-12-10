(function () {
  'use strict';

  // Ao vivo em 7 abas (mockup aprovado em 2026-12-02: imagens-sportv/mockups/ao-vivo-7-abas.png): a aba, a fileira de artes e
  // um cartão por vez; a bolinha marca o que está no ar. Mais o "No ar agora" e o "Buscar arte".

  // Arte: [id (data-live-art do cartão), nome, pedidos que ela mostra]. O id é também o que a Mesa e os testes usam.
  const TABS = [
    { id: 'lances', label: 'Lances', arts: [['var', 'VAR', ['varShow']], ['penalties', 'Pênaltis', []], ['events', 'Acontecimentos', []]] },
    { id: 'times', label: 'Times', arts: [['lineup', 'Escalação', ['lineupBarShow']], ['intro', 'Apresentação', ['introShow']], ['officials', 'Arbitragem', ['officialsShow']]] },
    { id: 'jogos', label: 'Jogos', arts: [['round', 'Rodada', ['roundShow']], ['matchup', 'Próximo no centro', ['matchupShow']], ['next', 'Próximos jogos', ['nextShow']], ['result', 'Resultado', ['resultShow']], ['lowscore', 'Placar embaixo', ['lowScoreShow']], ['ticker', 'Letreiro', ['tickerShow']]] },
    { id: 'tabelas', label: 'Tabelas e copa', arts: [['table', 'Classificação', ['tableShow']], ['cup', 'Copa', ['cupShow']], ['scorers', 'Artilharia', ['scorersShow']]] },
    { id: 'estatisticas', label: 'Estatísticas', arts: [['stats', 'Faixa', ['statShow']], ['halfstats', 'Tela do jogo', ['halfStatsShow']], ['ranking', 'Ranking', ['rankingShow']], ['h2h', 'Confronto direto', ['h2hShow']], ['motm', 'Melhor em campo', ['motmShow']]] },
    { id: 'textos', label: 'Textos', arts: [['name', 'Nome', ['nameShow']], ['text', 'Notícia', ['textShow']], ['interview', 'Entrevista', ['interviewShow']], ['poll', 'Enquete', ['pollShow']], ['venue', 'Estádio e clima', ['venueShow']], ['crowd', 'Público', ['crowdShow']]] },
    { id: 'transmissao', label: 'Transmissão', arts: [['countdown', 'Contagem', ['countdownShow']], ['vinheta', 'Vinhetas e transição', ['vinhetaShow']], ['split', 'Tela dividida', ['splitShow']], ['promo', 'Promo', ['promoShow']]] }
  ];
  const plain = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const all = () => TABS.flatMap(tab => tab.arts.map(([id, label, keys]) => ({ id, label, keys, tab: tab.id, tabLabel: tab.label })));
  const artById = id => all().find(art => art.id === id) || null;
  // Busca: pelo nome da arte (o começo vale mais) e pelo nome da aba.
  function search(query) {
    const wanted = plain(query);
    if (!wanted) return [];
    const rank = art => { const name = plain(art.label); return name.startsWith(wanted) ? 0 : name.split(/\s+/).some(word => word.startsWith(wanted)) ? 1 : name.includes(wanted) ? 2 : plain(art.tabLabel).startsWith(wanted) ? 3 : -1; };
    return all().map(art => ({ art, at: rank(art) })).filter(item => item.at >= 0).sort((a, b) => a.at - b.at).map(item => item.art).slice(0, 8);
  }
  // Guardado neste navegador: a aba e a última arte de cada uma; o que não existe mais volta ao começo.
  function cleanMemory(value) {
    const saved = value && typeof value === 'object' ? value : {};
    const last = {};
    TABS.forEach(tab => { const id = (saved.last || {})[tab.id]; last[tab.id] = tab.arts.some(art => art[0] === id) ? id : tab.arts[0][0]; });
    return { tab: TABS.some(tab => tab.id === saved.tab) ? saved.tab : 'times', last };
  }

  // Modelo único (10/12): a arte aparece se o modelo no ar (ou o plano B) tem algum dos pedidos dela; vinda só do plano B,
  // leva o nome do modelo ("via SporTV"). Arte sem pedido próprio (pênaltis, acontecimentos) sempre aparece.
  function availability(state, art) {
    const B = window.PlacarBoardModel;
    if (!B || !state || !art || !art.keys.length) return { show: true, via: '' };
    const found = art.keys.map(key => B.resolveArt(state, key)).filter(Boolean);
    if (!found.length) return { show: false, via: '' };
    return { show: true, via: found.some(item => !item.via) ? '' : B.labelOf(found[0].model) };
  }
  const visibleArts = state => all().filter(art => availability(state, art).show);

  window.PlacarLiveTabsRules = { TABS, all, artById, search, cleanMemory, availability, visibleArts };
  if (typeof document === 'undefined' || !document.getElementById('liveTabbar')) return;

  const control = window.PlacarControl;
  const $ = selector => document.querySelector(selector);
  const STORE = 'placar.liveTabs';
  let memory = cleanMemory((() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })());
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(memory)); } catch {} };
  const el = (tag, className, label) => { const node = document.createElement(tag); if (className) node.className = className; if (label !== undefined) node.textContent = label; return node; };
  const cards = () => [...document.querySelectorAll('.live-bottom > [data-live-art]')];
  let onAir = []; // { label, key } do que as telas dizem estar desenhando
  const airKeys = () => new Set(onAir.map(item => item.key).filter(Boolean));

  $('#liveTabbar').prepend(...TABS.map(tab => { const node = el('button', '', tab.label); node.type = 'button'; node.dataset.liveTabset = tab.id; node.addEventListener('click', () => open(memory.last[tab.id])); return node; }));
  const art3 = ([id, label, keys]) => ({ id, label, keys });
  const shownArts = tab => tab.arts.filter(art => availability(control.getState(), art3(art)).show);
  function chips(tab) {
    const keys = airKeys();
    $('#liveArtChips').replaceChildren(...shownArts(tab).map(([id, label, own]) => {
      const via = availability(control.getState(), art3([id, label, own])).via;
      const node = el('button', `art-pick${id === memory.last[tab.id] ? ' active' : ''}${own.some(key => keys.has(key)) ? ' is-air' : ''}`, label);
      if (via) { const tag = el('small', 'art-via', 'via ' + via); node.append(' ', tag); node.title = 'Este placar não tem esta arte: ela vem do plano B (' + via + ').'; }
      node.type = 'button';
      node.dataset.liveArt = id;
      node.addEventListener('click', () => open(id));
      return node;
    }));
  }
  function open(id) {
    const art = artById(id);
    if (!art) return false;
    memory.tab = art.tab;
    memory.last[art.tab] = id;
    save();
    render();
    document.dispatchEvent(new CustomEvent('placar:live-art', { detail: { id } }));
    return true;
  }
  function render() {
    const tab = TABS.find(item => item.id === memory.tab);
    // A arte guardada desta aba sumiu com o modelo novo: abre a primeira que aparece.
    const visible = shownArts(tab);
    if (visible.length && !visible.some(art => art[0] === memory.last[tab.id])) memory.last[tab.id] = visible[0][0];
    const current = memory.last[tab.id];
    document.querySelectorAll('[data-live-tabset]').forEach(node => node.classList.toggle('active', node.dataset.liveTabset === tab.id));
    cards().forEach(card => card.classList.toggle('is-tab-hidden', card.dataset.liveArt !== current));
    chips(tab);
  }
  render();
  // Trocou o modelo ou o plano B: redesenha as fileiras.
  let modelKey = '';
  control.registerArea('liveTabsModel', { render: () => { const v = (control.getState() || {}).visual || {}; const key = JSON.stringify([v.boardModel, v.boardFallback]); if (key !== modelKey) { modelKey = key; render(); } } });
  $('#livePenaltyPanel').addEventListener('toggle', () => { if ($('#livePenaltyPanel').open) open('penalties'); });

  // ---- Buscar arte ----
  const input = $('#liveArtSearch');
  const list = $('#liveArtFound');
  function showFound() {
    const found = search(input.value).filter(art => availability(control.getState(), art).show);
    list.hidden = !found.length;
    list.replaceChildren(...found.map(art => { const node = el('button', '', art.label); node.type = 'button'; node.append(el('small', '', art.tabLabel)); node.addEventListener('mousedown', event => { event.preventDefault(); pick(art.id); }); return node; }));
    return found;
  }
  function pick(id) { input.value = ''; list.hidden = true; input.blur(); open(id); }
  input.addEventListener('input', showFound);
  input.addEventListener('blur', () => { list.hidden = true; });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { input.value = ''; showFound(); input.blur(); }
    if (event.key === 'Enter') { const found = showFound(); if (found[0]) pick(found[0].id); }
  });

  // ---- No ar agora ----
  async function readAir() {
    if (!control.liveShown() || document.hidden) return;
    let clients = [];
    try { clients = (await (await fetch('/api/overlay/on', { cache: 'no-store' })).json()).clients || []; } catch {}
    const rules = window.PlacarMesaRules;
    const screens = clients.filter(entry => !entry.hidden).length;
    onAir = rules ? rules.mergeOnAir(clients) : [];
    const root = $('#liveOnAir');
    const token = JSON.stringify([screens, onAir]);
    if (root.dataset.token === token) return;
    root.dataset.token = token;
    const rows = onAir.map(item => {
      const row = el('div', 'live-air-row');
      row.append(el('i'), el('b', '', item.label));
      if (item.key) { const off = el('button', 'button small danger ghost', 'Retirar'); off.type = 'button'; off.addEventListener('click', () => control.queuePatch(rules.hidePatch(item.key, Date.now()))); row.append(off); }
      return row;
    });
    if (!screens) rows.push(el('p', 'hint', 'Nenhuma tela do placar à vista no OBS.'));
    else if (!rows.length) rows.push(el('p', 'hint', 'Nada no ar.'));
    root.replaceChildren(...rows);
    $('#liveClearArts').hidden = !onAir.some(item => item.key && item.key !== 'scoreboard');
    chips(TABS.find(item => item.id === memory.tab));
  }
  $('#liveClearArts').addEventListener('click', () => {
    const visual = {};
    onAir.filter(item => item.key && item.key !== 'scoreboard').forEach(item => Object.assign(visual, window.PlacarMesaRules.hidePatch(item.key, Date.now()).visual));
    if (Object.keys(visual).length) control.queuePatch({ visual });
  });
  setInterval(readAir, 1000);
  control.shared.openArt = open;
  window.PlacarLiveTabs = { open, current: () => memory.last[memory.tab] };
})();
