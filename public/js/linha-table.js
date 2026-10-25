(function () {
  'use strict';

  // Tabela de classificação do Modelo Linha: mini embaixo da barra e completa em tela cheia. O retrato vem do
  // PlacarStandings.tableSnapshot (mesmos recortes e rodada ao vivo do Modelo 3, com o detalhe de cores e E/D).

  // ---- Regras puras (testadas) ----
  const upper = value => String(value || '').trim().toLocaleUpperCase('pt-BR');
  const hex = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '');
  // Cor da zona escurecida (× 0,55) no quadro da posição: não se confunde com a cor do time.
  const darken = value => (hex(value) ? '#' + [1, 3, 5].map(index => Math.round(parseInt(value.slice(index, index + 2), 16) * 0.55).toString(16).padStart(2, '0')).join('') : '');
  const signed = value => { const number = Math.round(Number(value) || 0); return number > 0 ? `+${number}` : String(number); };

  function linhaTableSnapshot(snapshot, game) {
    if (!snapshot || !Array.isArray(snapshot.pages)) return null;
    const L = window.PlacarLinhaRules;
    const teams = (game && game.teams) || {};
    const playing = new Set([teams.home && teams.home.catalogTeamId, teams.away && teams.away.catalogTeamId].filter(Boolean));
    const row = item => {
      const bg = L.liftBlack(hex(item.primary) || '#e33b2f');
      return {
        position: item.position, zoneBg: darken(item.color), abbr: upper(item.abbr), name: upper(item.name) || upper(item.abbr), crest: item.crest || '',
        bg, color: L.teamTextColor(bg, hex(item.textColor) || '#ffffff', hex(item.secondary)),
        p: item.p, j: item.j, w: item.w, d: item.d, l: item.l, sg: signed(item.sg),
        live: playing.has(item.teamId), delta: Math.round(Number(item.delta) || 0), gap: Boolean(item.gap)
      };
    };
    return {
      kind: snapshot.kind === 'full' ? 'full' : 'mini',
      group: snapshot.group || '',
      pages: snapshot.pages.map(list => list.map(row)),
      zones: (snapshot.zones || []).map(zone => ({ name: upper(zone.name), bg: darken(zone.color) })).filter(zone => zone.bg)
    };
  }

  window.PlacarLinhaTableRules = { linhaTableSnapshot, darken };
  if (typeof document === 'undefined') return;
})();
