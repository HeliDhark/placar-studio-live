(function () {
  'use strict';

  // Partidas reais que o painel conhece, de todas as competições do Banco: a rodada do SofaScore (ou os jogos digitados) e
  // os próximos confrontos das copas. Servem para preencher Próximos jogos, Próximo jogo no centro e Resultado.

  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const two = n => String(n).padStart(2, '0');
  const PHASES = { r64: '64 avos', r32: '32 avos', r16: 'Oitavas', qf: 'Quartas', sf: 'Semifinal', final: 'Final', third: '3º lugar' };
  const day = (date, style) => { const name = date.toLocaleDateString('pt-BR', { weekday: style }).replace('.', ''); return name.charAt(0).toUpperCase() + name.slice(1); };
  // "Dom 02/12 · 16:00" (curto, para os cantos) e "Domingo, 02/12 - 16:00" (comprido, para o centro).
  function whenShort(startAt) {
    if (!(Number(startAt) > 0)) return '';
    const date = new Date(Number(startAt) * 1000);
    return `${day(date, 'short')} ${two(date.getDate())}/${two(date.getMonth() + 1)} · ${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  function whenLong(startAt) {
    if (!(Number(startAt) > 0)) return '';
    const date = new Date(Number(startAt) * 1000);
    return `${day(date, 'long')}, ${two(date.getDate())}/${two(date.getMonth() + 1)} - ${two(date.getHours())}:${two(date.getMinutes())}`;
  }
  const ORDER = { live: 0, pending: 1, scheduled: 1, finished: 2 };
  const statusOf = item => (item.status === 'live' || item.status === 'finished' ? item.status : 'pending');

  function list(state) {
    const catalog = (state && state.catalog) || {};
    const rounds = ((state && state.visual) || {}).liveRounds || {};
    const teams = catalog.teams || [];
    const team = id => (id ? teams.find(item => item.id === id) || null : null);
    const K = window.PlacarKnockout;
    return (catalog.competitions || []).flatMap(competition => {
      const live = rounds[competition.id] || {};
      const feed = live.feed && Array.isArray(live.feed.games) && live.feed.games.length ? live.feed : null;
      const round = feed && Number(feed.round) ? `${feed.round}ª rodada` : '';
      const entries = (feed ? feed.games : live.games || []).map(item => ({
        key: `${competition.id}|${item.homeId}|${item.awayId}`, competitionId: competition.id, competition: text(competition.name), stage: round, home: team(item.homeId), away: team(item.awayId),
        status: statusOf(item), startAt: Number(item.startAt) || 0, score: [Number(item.homeScore) || 0, Number(item.awayScore) || 0]
      }));
      // Copa: o próximo jogo de cada confronto ainda aberto (na volta, o mando inverte).
      if (K && competition.knockout && competition.knockout.enabled) {
        K.resolveKnockout(competition).phases.forEach(phase => phase.ties.filter(tie => !(tie.result || {}).winnerId && tie.homeId && tie.awayId).forEach(tie => {
          const back = Number(tie.nextLeg) === 2 && phase.legs === 2;
          const [homeId, awayId] = back ? [tie.awayId, tie.homeId] : [tie.homeId, tie.awayId];
          const key = `${competition.id}|${homeId}|${awayId}`;
          if (entries.some(entry => entry.key === key)) return;
          entries.push({ key, competitionId: competition.id, competition: text(competition.name), stage: [PHASES[phase.key] || text(phase.label), phase.legs === 2 ? (back ? 'volta' : 'ida') : ''].filter(Boolean).join(' · '), home: team(homeId), away: team(awayId), status: 'pending', startAt: Number(tie.startAt) || 0, score: [0, 0] });
        }));
      }
      return entries.filter(entry => entry.home && entry.away);
    }).sort((a, b) => (a.competition === b.competition ? ORDER[a.status] - ORDER[b.status] || (a.startAt || Infinity) - (b.startAt || Infinity) : 0));
  }
  const label = entry => `${entry.home.name} x ${entry.away.name} · ${entry.status === 'finished' ? `${entry.score[0]} x ${entry.score[1]}, encerrado` : entry.status === 'live' ? `${entry.score[0]} x ${entry.score[1]}, ao vivo` : whenShort(entry.startAt) || 'sem horário'}`;
  // Próximos de uma competição: ao vivo não entra; primeiro os de data mais perto.
  const upcoming = (state, competitionId, max = 4) => list(state).filter(entry => entry.competitionId === competitionId && entry.status === 'pending').slice(0, max);

  window.PlacarRealGames = { list, label, upcoming, whenShort, whenLong };
  if (typeof document === 'undefined' || !document.getElementById('nextFill')) return;

  // ---- Painel (Ao vivo › Jogos e Textos › Resultado) ----
  const control = window.PlacarControl;
  const $ = selector => document.querySelector(selector);
  const state = () => control.getState();
  const shortName = name => text(name).replace(/^campeonato brasileiro/i, 'Brasileirão');
  // Lista agrupada por competição; keep: só os que servem (próximos, encerrados...).
  function fill(select, empty, keep = () => true) {
    const groups = new Map();
    list(state()).filter(keep).forEach(entry => { const name = [entry.competition, entry.stage].filter(Boolean).join(' · '); if (!groups.has(name)) groups.set(name, []); groups.get(name).push(entry); });
    select.replaceChildren(new Option(empty, ''), ...[...groups].map(([name, entries]) => { const group = document.createElement('optgroup'); group.label = name; entries.forEach(entry => group.append(new Option(label(entry), entry.key))); return group; }));
    if (!groups.size) select.append(new Option('Nenhuma partida: ligue os jogos da rodada pelo SofaScore', '', false, false));
  }
  const find = key => list(state()).find(entry => entry.key === key) || null;
  const picker = (select, empty, keep, pick) => {
    ['focus', 'pointerdown'].forEach(type => select.addEventListener(type, () => { const value = select.value; fill(select, empty, keep); select.value = value; }));
    select.addEventListener('change', () => { const entry = find(select.value); if (entry) pick(entry); });
  };
  const put = (selector, value) => { const node = $(selector); node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); };
  function setNext(index, entry) {
    put(`#nextHome${index}`, entry ? entry.home.name : '');
    put(`#nextAway${index}`, entry ? entry.away.name : '');
    put(`#nextWhen${index}`, entry ? whenShort(entry.startAt) : '');
    if (entry && !$('#nextTitle').value.trim()) $('#nextTitle').value = shortName(entry.competition);
  }
  document.querySelectorAll('[data-next-pick]').forEach(select => picker(select, 'Partida real…', entry => entry.status !== 'finished', entry => setNext(Number(select.dataset.nextPick), entry)));
  function clearNext() {
    [1, 2, 3, 4].forEach(index => setNext(index, null));
    document.querySelectorAll('[data-next-pick]').forEach(select => { select.value = ''; });
    $('#nextTitle').value = '';
    $('#nextWhen').value = '';
  }
  const fillOptions = () => {
    const ids = [...new Set(list(state()).filter(entry => entry.status === 'pending').map(entry => entry.competitionId))];
    const competitions = (state().catalog.competitions || []).filter(item => ids.includes(item.id));
    $('#nextFill').replaceChildren(new Option(competitions.length ? 'Escolher…' : 'Nenhuma partida por jogar', ''), ...competitions.map(item => new Option(item.name, item.id)));
  };
  ['focus', 'pointerdown'].forEach(type => $('#nextFill').addEventListener(type, fillOptions));
  $('#nextFill').addEventListener('change', event => {
    const id = event.target.value;
    if (!id) return;
    const games = upcoming(state(), id);
    clearNext();
    games.forEach((entry, index) => setNext(index + 1, entry));
    control.toast(`${games.length} ${games.length === 1 ? 'jogo preenchido' : 'jogos preenchidos'}. Confira e clique em Mostrar.`);
  });
  $('#nextClear').addEventListener('click', clearNext);
  picker($('#muRound'), 'Escolher uma partida…', () => true, entry => {
    put('#muHome', entry.home.name);
    put('#muAway', entry.away.name);
    $('#muTop').value = [entry.competition, entry.stage].filter(Boolean).join(' - ');
    $('#muWhen').value = entry.status === 'finished' ? `Encerrado: ${entry.score[0]} x ${entry.score[1]}` : whenLong(entry.startAt);
    put('#muBottomMode', 'when');
  });
  picker($('#resultPick'), 'Escolher uma partida…', entry => entry.status !== 'pending', entry => {
    put('#resultMode', 'other');
    put('#resultHome', entry.home.name);
    put('#resultAway', entry.away.name);
    put('#resultHomeScore', entry.score[0]);
    put('#resultAwayScore', entry.score[1]);
    $('#resultTitle').value = [shortName(entry.competition), entry.stage].filter(Boolean).join(' · ');
  });

})();
