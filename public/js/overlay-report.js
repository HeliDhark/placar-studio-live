(function () {
  'use strict';

  // A tela do placar conta ao servidor o que está desenhando (Mesa › Artes no ar). Cada arte leva os pedidos do painel
  // que a retiram. Prévia do painel não conta; tela escondida (aba atrás) também não.
  const TEXTS = { name: ['Nome', 'nameShow'], interview: ['Entrevista', 'interviewShow'], text: ['Texto', 'textShow'], matchup: ['Próximo jogo', 'matchupShow'], result: ['Resultado', 'resultShow'], venue: ['Clima e público', 'venueShow'], officials: ['Arbitragem', 'officialsShow'], lineup: ['Faixa de escalação', 'lineupBarShow'] };
  const SCREENS = { stats: ['Estatísticas do jogo', 'halfStatsShow'], ranking: ['Ranking', 'rankingShow'], columns: ['Tabela em colunas', 'tableShow'], split: ['Tela dividida', 'splitShow'], h2h: ['Confronto direto', 'h2hShow'], scorers: ['Artilharia', 'scorersShow'], groups: ['Grupos', 'tableShow'], cup: ['Copa', 'cupShow'] };
  const MORE = { motm: ['Melhor em campo', 'motmShow'], crowd: ['Público', 'crowdShow'], poll: ['Enquete', 'pollShow'], promo: ['Promo', 'promoShow'], next: ['Próximos jogos', 'nextShow'], corner: ['Artilharia', 'scorersShow'], scorers: ['Artilharia', 'scorersShow'], countdown: ['Contagem', 'countdownShow'] };
  // Módulos que só dizem se estão no ar.
  const BUSY = {
    PlacarSportvTable: ['Tabela', 'tableShow'], PlacarSportvRound: ['Jogos da rodada', 'roundShow'], PlacarSportvIntro: ['Apresentação', 'introShow'], PlacarSportvVinheta: ['Vinheta', 'vinhetaShow'], PlacarSportvLineup: ['Escalação'],
    PlacarTvRound: ['Jogos da rodada', 'roundShow'], PlacarTvHalfStats: ['Estatísticas do jogo', 'halfStatsShow'], PlacarTvH2h: ['Confronto direto', 'h2hShow'], PlacarTvScorers: ['Artilharia', 'scorersShow'], PlacarTvGroups: ['Grupos', 'tableShow'], PlacarTvLowScore: ['Placar embaixo', 'lowScoreShow'], PlacarTvOfficials: ['Arbitragem', 'officialsShow'], PlacarTvCountdown: ['Contagem', 'countdownShow'],
    PlacarGeoRound: ['Jogos da rodada', 'roundShow'], PlacarGeoHalfStats: ['Estatísticas do jogo', 'halfStatsShow'], PlacarGeoH2h: ['Confronto direto', 'h2hShow'], PlacarGeoScorers: ['Artilharia', 'scorersShow'], PlacarGeoGroups: ['Grupos', 'tableShow'], PlacarGeoOfficials: ['Arbitragem', 'officialsShow'], PlacarGeoCup: ['Copa', 'cupShow'], PlacarGeoTable: ['Tabela', 'tableShow'], PlacarGeoIntro: ['Apresentação', 'introShow'], PlacarGeoLineup: ['Escalação'], PlacarGeoCountdown: ['Contagem', 'countdownShow'],
    PlacarLinhaIntro: ['Apresentação', 'introShow'], PlacarLinhaLineup: ['Escalação'], PlacarLinhaTable: ['Tabela', 'tableShow'], PlacarModel3Table: ['Tabela', 'tableShow'], PlacarModel3Cup: ['Copa', 'cupShow'], PlacarModel3Intro: ['Apresentação', 'introShow'], PlacarModel3Lineup: ['Escalação']
  };

  // globals: window; ticker: letreiro ligado no pedido (o módulo não diz sozinho).
  function onAir(globals) {
    const items = [];
    const add = (label, key = '') => { if (!items.some(item => item.label === label)) items.push({ label, key }); };
    const read = (name, method) => { try { const part = globals[name]; return part && typeof part[method] === 'function' ? part[method]() : null; } catch { return null; } };
    const boards = [['PlacarSportv', 'shown'], ['PlacarModel3', 'visible'], ['PlacarLinha', 'shown'], ['PlacarGeometrico', 'shown'], ['PlacarSoma', 'shown']];
    if (boards.some(([name, field]) => Boolean((read(name, 'debug') || {})[field]))) add('Placar', 'scoreboard');
    const texts = read('PlacarSportvTexts', 'debug') || {};
    if (texts.kind && TEXTS[texts.source]) add(...TEXTS[texts.source]);
    const screens = read('PlacarSportvScreens', 'debug') || {};
    if (screens.kind) add(...(SCREENS[screens.source] || ['Tela cheia', '']));
    const more = read('PlacarSportvMore', 'debug') || {};
    if (more.kind && MORE[more.kind]) add(...MORE[more.kind]);
    const gcs = read('PlacarSportvGcs', 'debug') || {};
    if (gcs.result) add('Placar embaixo', 'lowScoreShow');
    if (gcs.showing) add(gcs.showing === 'stat' ? 'Estatística' : 'Faixa de lance', gcs.showing === 'stat' ? 'statShow' : '');
    ['PlacarLinhaStrips', 'PlacarSomaStrips', 'PlacarGeoStrips'].forEach(name => { const strip = read(name, 'debug') || {}; if (strip.showing) add(strip.showing === 'stat' ? 'Estatística' : 'Faixa de lance', strip.showing === 'stat' ? 'statShow' : ''); });
    (read('PlacarSomaArt', 'onAir') || []).forEach(([label, key]) => add(label, key));
    Object.entries(BUSY).forEach(([name, [label, key]]) => {
      if (read(name, 'busy')) { add(label, key); return; }
      const info = read(name, 'debug') || {};
      if (info.active || info.running) add(label, key);
    });
    return items;
  }

  window.PlacarOverlayReport = { onAir };
  if (typeof document === 'undefined' || typeof fetch === 'undefined') return;
  const params = new URLSearchParams(location.search);
  if (params.get('preview') === '1') return;
  let last = '';
  let sent = 0;
  const info = () => (window.PlacarOverlayInfo ? window.PlacarOverlayInfo() : { client: 'x', visual: params.get('visual') || '' });
  let lastFull = false;
  function report() {
    const items = document.hidden ? [] : onAir(window);
    const who = info();
    lastFull = Boolean(who.full);
    const key = JSON.stringify([document.hidden, items, who]);
    if (key === last && Date.now() - sent < 3000) return;
    last = key;
    sent = Date.now();
    fetch('/api/overlay/on', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...who, hidden: document.hidden, items }) }).catch(() => {});
  }
  setInterval(report, 700);
  // Entrada e saída de tela cheia: a outra fonte (do placar) precisa saber logo.
  setInterval(() => { if (Boolean(info().full) !== lastFull) report(); }, 80);
})();
