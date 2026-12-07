(function () {
  'use strict';

  // Regras de suspensão da competição (Banco). Servem SÓ para o aviso "FORA DO PRÓXIMO JOGO" do cartão e para dizer
  // quem está pendurado: nunca travam escalação, substituição ou qualquer outra coisa.
  // A conta usa os amarelos que o jogador já tem na escalação do jogo (os quadradinhos amarelos do Preparar), ou seja,
  // os amarelos desde a última suspensão que ele cumpriu.
  const RESETS = {
    never: 'nunca zeram',
    knockout: 'zeram quando começa o mata-mata',
    quarter: 'zeram depois das quartas de final',
    phase: 'zeram a cada fase nova'
  };
  // Regras prontas (modelos comuns; confira o regulamento da sua competição e ajuste se precisar).
  const PRESETS = {
    padrao3: { label: '3 amarelos, sem zerar (pontos corridos)', limit: 3, red: true, reset: 'never' },
    copa2q: { label: '2 amarelos, zera após quartas (Copa do Mundo)', limit: 2, red: true, reset: 'quarter' },
    copa3q: { label: '3 amarelos, zera após quartas (copas europeias)', limit: 3, red: true, reset: 'quarter' },
    copa2m: { label: '2 amarelos, zera no mata-mata (torneios curtos)', limit: 2, red: true, reset: 'knockout' },
    custom: { label: 'Do meu jeito', limit: 3, red: true, reset: 'never' },
    off: { label: 'Não usar', limit: 3, red: false, reset: 'never' }
  };
  const DEFAULT = { preset: 'padrao3', limit: 3, red: true, reset: 'never' };

  function normalizeSuspension(raw) {
    const value = raw && typeof raw === 'object' ? raw : {};
    const preset = Object.prototype.hasOwnProperty.call(PRESETS, value.preset) ? value.preset : DEFAULT.preset;
    const base = PRESETS[preset];
    const limit = Math.floor(Number(value.limit));
    return {
      preset,
      limit: limit >= 1 && limit <= 4 ? limit : base.limit,
      red: value.red === undefined ? base.red : value.red !== false,
      reset: Object.prototype.hasOwnProperty.call(RESETS, value.reset) ? value.reset : base.reset
    };
  }
  // Regra da competição do jogo (sem competição no Banco: o padrão de 3 amarelos).
  function ruleForGame(game, catalog) {
    const id = game && game.match && game.match.catalogCompetitionId;
    const list = catalog && Array.isArray(catalog.competitions) ? catalog.competitions : [];
    const competition = id ? list.find(item => item && item.id === id) : null;
    return normalizeSuspension(competition && competition.suspension);
  }
  const yellowsOf = player => Math.max(0, Math.floor(Number(player && player.yellowCards) || 0));
  // Pendurado: mais um amarelo e fica fora do próximo jogo.
  function isHanging(yellows, rule) {
    const r = normalizeSuspension(rule);
    return r.preset !== 'off' && r.limit > 1 && Math.max(0, Math.floor(Number(yellows) || 0)) === r.limit - 1;
  }
  // O cartão deixa o jogador fora do próximo jogo? "before" = amarelos que ele tinha antes deste cartão.
  // Vermelho direto não leva o aviso (a arte já diz EXPULSO); segundo amarelo leva se a regra mandar.
  function outNextGame(type, before, rule) {
    const r = normalizeSuspension(rule);
    if (r.preset === 'off' || type === 'red') return false;
    if (type === 'secondYellow') return r.red;
    if (type !== 'yellow') return false;
    return Math.max(0, Math.floor(Number(before) || 0)) + 1 >= r.limit;
  }
  // Amarelos do SofaScore na competição (total) → amarelos desde a última suspensão: o resto da divisão pelo limite
  // (cada vez que bateu o limite ele cumpriu um jogo). Desligado ou limite 1: não marca nada.
  function cycleYellows(total, rule) {
    const r = normalizeSuspension(rule);
    const value = Math.max(0, Math.floor(Number(total) || 0));
    if (r.preset === 'off' || r.limit < 2) return 0;
    return Math.min(3, value % r.limit);
  }
  // ID do jogador no SofaScore: o da escalação, o do Banco ou o que está no endereço da foto.
  function playerSofaId(player, catalog) {
    const own = String((player && player.externalId) || '').trim();
    if (/^\d{1,12}$/.test(own)) return own;
    const list = catalog && Array.isArray(catalog.players) ? catalog.players : [];
    const bank = player && player.catalogPlayerId ? list.find(item => item && item.id === player.catalogPlayerId) : null;
    const fromBank = String((bank && (bank.externalId || (bank.externalIds && bank.externalIds.sofascore))) || '').trim();
    if (/^\d{1,12}$/.test(fromBank)) return fromBank;
    const photo = decodeURIComponent(String((player && player.photo) || (bank && bank.photo) || ''));
    const match = photo.match(/sofascore\.com\/api\/v1\/player\/(\d{1,12})\/image/);
    return match ? match[1] : '';
  }
  // Põe nos jogadores da escalação os amarelos desde a última suspensão (pelo total do SofaScore e pela regra).
  // Jogador sem ID ou que o SofaScore não devolveu fica como está.
  function applyYellows(lineups, players, rule, catalog) {
    const totals = new Map((Array.isArray(players) ? players : []).filter(item => item && item.found !== false).map(item => [String(item.id), Number(item.yellow) || 0]));
    const report = { updated: 0, hanging: [], missing: 0 };
    ['home', 'away'].forEach(side => {
      const team = lineups && lineups[side];
      if (!team) return;
      ['starters', 'bench'].forEach(list => (Array.isArray(team[list]) ? team[list] : []).forEach(player => {
        if (!player || !String(player.name || '').trim()) return;
        const id = playerSofaId(player, catalog);
        if (!id || !totals.has(id)) { report.missing += 1; return; }
        player.yellowCards = cycleYellows(totals.get(id), rule);
        report.updated += 1;
        if (isHanging(player.yellowCards, rule)) report.hanging.push(player.name);
      }));
    });
    return report;
  }
  // Frase didática do painel.
  function explain(rule) {
    const r = normalizeSuspension(rule);
    if (r.preset === 'off') return 'Desligado: o placar nunca marca "fora do próximo jogo" sozinho. Você ainda pode marcar à mão no cartão.';
    const hanging = r.limit - 1;
    return [
      `Com ${r.limit} amarelo${r.limit > 1 ? 's' : ''} o jogador fica fora do próximo jogo.`,
      hanging > 0 ? `Quem já tem ${hanging} amarelo${hanging > 1 ? 's' : ''} está pendurado: no próximo amarelo o cartão sai com "FORA DO PRÓXIMO JOGO".` : 'Qualquer amarelo já tira o jogador do próximo jogo.',
      r.red ? 'Segundo amarelo (expulsão) também sai com "fora do próximo jogo".' : 'Segundo amarelo não marca "fora do próximo jogo".',
      `Os amarelos ${RESETS[r.reset]}: nessa hora, tire os quadradinhos amarelos dos jogadores no Preparar.`,
      'Isso só muda o aviso da arte. Não impede ninguém de ser escalado.'
    ].join(' ');
  }

  const api = { PRESETS, RESETS, DEFAULT, normalizeSuspension, ruleForGame, yellowsOf, isHanging, outNextGame, cycleYellows, playerSofaId, applyYellows, explain };
  if (typeof window !== 'undefined') window.PlacarSuspension = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
