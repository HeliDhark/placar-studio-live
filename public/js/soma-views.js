(function () {
  'use strict';

  // Telas e peças do Modelo Soma, lotes 2 e 3 (mockups aprovados em 2026-12-01: imagens-soma/mockups/soma-lote-2-telas.png e
  // soma-lote-3-cantos.png). Aqui só as regras: o retrato de cada peça (os mesmos dados dos outros modelos) e o desenho em
  // texto HTML. A fila, a entrada e a saída ficam em soma-art.js.

  const text = value => String(value === undefined || value === null ? '' : value).trim();
  const upper = value => text(value).toLocaleUpperCase('pt-BR');
  const esc = value => text(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const teamOf = (game, side) => (game && game.teams && game.teams[side]) || {};
  const hex = value => (/^#[0-9a-f]{6}$/i.test(text(value)) ? text(value).toLowerCase() : '');
  const num = value => Math.max(0, Math.floor(Number(value) || 0));

  // Cor do time para o quadro do escudo: time do jogo ou do Banco com o mesmo escudo, nome ou sigla.
  function colorOf(item, game, catalog) {
    if (!item) return '';
    if (hex(item.color) || hex(item.primary)) return hex(item.color) || hex(item.primary);
    const same = team => Boolean(team) && ((item.crest && text(team.crest) === item.crest) || (item.name && upper(team.name) === upper(item.name)) || (item.abbr && upper(team.abbr) === upper(item.abbr)));
    const found = ['home', 'away'].map(side => teamOf(game, side)).find(same) || ((catalog && catalog.teams) || []).find(same);
    return hex(found && found.primary);
  }
  const side = (game, key) => { const team = teamOf(game, key); return { name: text(team.name) || text(team.abbr), abbr: upper(team.abbr), crest: text(team.crest), color: hex(team.primary) }; };
  const competitionOf = (request, game, catalog) => { const id = request.competitionId || (game.match && game.match.catalogCompetitionId) || ''; return ((catalog && catalog.competitions) || []).find(item => item.id === id) || null; };
  const shortComp = name => text(name).replace(/^campeonato brasileiro/i, 'Brasileirão');
  const seasonOf = (request, game, catalog) => { const found = competitionOf(request, game, catalog); return shortComp(found ? found.name : game.match && game.match.competition); };

  // ---- Retratos: telas grandes ----
  function introView(game, now = Date.now()) {
    const match = game.match || {};
    const early = !match.period || match.period === 'PRE_GAME' || match.period === 'WARMUP';
    return { kind: 'intro', title: shortComp(match.competition) || 'Apresentação', sub: [text(match.round), text(match.stadium)].filter(Boolean).join(' · '), home: side(game, 'home'), away: side(game, 'away'), line: early ? window.PlacarSomaRules.kickoffText(match, now) : 'AGORA' };
  }
  // Tabela: páginas de até 10 linhas do mesmo tamanho; a posição usa a cor da zona do Banco.
  function tableView(request, game, catalog, liveRounds) {
    const S = window.PlacarStandings;
    const wide = request.style === 'columns';
    const snapshot = S ? S.tableSnapshot(catalog, { ...request, ...(wide ? { kind: 'full', mode: 'all' } : {}), groupId: request.groupId === 'grid' ? '' : request.groupId }, game, liveRounds || {}, { detail: true }) : null;
    if (!snapshot || !snapshot.pages.length) return null;
    const playing = snapshot.highlightTeams === false ? new Set() : new Set(['home', 'away'].map(key => teamOf(game, key).catalogTeamId).filter(Boolean));
    const split = window.PlacarSportvTableRules.split;
    const mini = snapshot.kind !== 'full';
    const pages = snapshot.pages.flatMap((rows, index) => (mini ? [rows] : split(rows)).map(part => {
      const parts = text((snapshot.pageTitles || [])[index] || snapshot.title).split(' · ');
      const live = parts.includes('AO VIVO');
      const group = parts.slice(1).filter(item => item !== 'AO VIVO').join(' · ');
      return {
        title: group || 'Classificação', sub: [shortComp(parts[0]), live ? 'AO VIVO' : ''].filter(Boolean).join(' · '),
        rows: part.map(row => ({ position: row.position, name: text(row.name) || text(row.abbr), crest: text(row.crest), color: hex(row.primary), zone: hex(row.color), p: num(row.p), stats: [row.j, row.w, row.sg, row.gf].map(value => Math.round(Number(value) || 0)), playing: playing.has(row.teamId), delta: live ? Math.sign(Number(row.delta) || 0) : 0 }))
      };
    }));
    return { kind: mini ? 'mini' : 'table', pages };
  }
  function groupsView(request, game, catalog, liveRounds) {
    const R = window.PlacarGeoGroupsRules;
    const view = R ? R.groupsView(catalog, request, game, liveRounds) : null;
    if (!view) return null;
    const groups = view.groups.map(group => ({ name: group.name, rows: group.rows.slice(0, 6).map(row => ({ position: row.position, name: row.name, abbr: row.abbr, crest: row.crest, color: hex(row.primary), zone: hex(row.zone), p: row.p, j: row.j, sg: row.sg, playing: row.live })) }));
    // Quatro por página até 8 grupos; de 9 em diante, oito por página (colunas menores).
    const size = groups.length > 8 ? 8 : 4;
    const pages = Array.from({ length: Math.ceil(groups.length / size) }, (_, i) => groups.slice(i * size, (i + 1) * size));
    return { kind: 'groups', title: 'Grupos', sub: seasonOf(request, game, catalog), pages };
  }
  function statsView(request, game) {
    const base = window.PlacarSportvScreenRules.statsView(game, request.keys);
    if (!base) return null;
    return { kind: 'stats', title: 'Estatísticas', sub: shortComp(game.match && game.match.competition), home: side(game, 'home'), away: side(game, 'away'), score: base.score, rows: base.rows };
  }
  function roundView(request, game, catalog, liveRounds) {
    const id = request.competitionId || (game.match && game.match.catalogCompetitionId) || '';
    const view = window.PlacarGeoRoundRules.geoRoundView(catalog, liveRounds, id, game, request.upcoming || request.calendarRound);
    if (!view) return null;
    const rows = view.pages.flat().map(row => {
      const score = /^(\d+) × (\d+)$/.exec(row.center);
      const on = /^AO VIVO/.test(row.note);
      return { home: { abbr: row.home.abbr, crest: text(row.home.crest), color: hex(row.home.primary) }, away: { abbr: row.away.abbr, crest: text(row.away.crest), color: hex(row.away.primary) }, score: score ? [score[1], score[2]] : ['', ''], note: score ? row.note : [row.note, row.center === '×' ? '' : row.center].filter(Boolean).join(' · '), on };
    });
    const pages = Array.from({ length: Math.ceil(rows.length / 8) }, (_, i) => rows.slice(i * 8, (i + 1) * 8));
    const head = view.head.split(' · ');
    return { kind: 'ties', title: 'Jogos da rodada', sub: [shortComp(head[0]), ...head.slice(1)].filter(Boolean).join(' · '), pages };
  }
  function cupView(request, game, catalog) {
    const K = window.PlacarKnockout;
    const R = window.PlacarGeoCupRules;
    const S = window.PlacarSportvScreenRules;
    const stored = ((catalog && catalog.competitions) || []).find(item => item.id === request.competitionId);
    if (!K || !R || !stored) return null;
    const competition = K.liveKnockout ? K.liveKnockout(stored, game, catalog) : stored;
    const snapshot = request.kind === 'phase' ? K.phaseSnapshot(competition, catalog, request.phase, request.tieIds || []) : R.geoBracketSnapshot(competition, catalog, request.from || '');
    const phases = K.resolveKnockout(competition, catalog).phases;
    const legs = new Map(phases.flatMap(phase => phase.ties.map(tie => [tie.id, { legs: phase.legs, leg1: tie.leg1 || null, leg2: tie.leg2 || null }])));
    const first = new Set(phases.flatMap(phase => (phase.legs === 2 ? phase.ties.filter(tie => tie.leg1 && !tie.leg2 && !tie.result.winnerId).map(tie => tie.id) : [])));
    const base = S.cupView(snapshot, shortComp(stored.name), R.scoreText, R.whenText, first, legs);
    if (!base) return null;
    const team = item => (item ? { name: item.name, crest: item.crest, color: colorOf(item, game, catalog), score: text(item.score) } : null);
    if (base.kind === 'bracket') return { kind: 'bracket', title: shortComp(stored.name), sub: 'Mata-mata', rounds: base.rounds.map(round => ({ label: text(round.label), pairs: round.pairs.map(pair => ({ home: team(pair.home), away: team(pair.away), winner: pair.winner })) })) };
    return { kind: 'ties', title: text(base.title), sub: shortComp(stored.name), pages: base.pages.map(page => page.map(pair => ({ home: team(pair.home), away: team(pair.away), score: [pair.home ? text(pair.home.score) : '', pair.away ? text(pair.away.score) : ''], note: [pair.ida ? 'IDA' : '', text(pair.note).replace(/\s+\|\s+/g, ' · ')].filter(Boolean).join(' · '), on: false, winner: pair.winner }))) };
  }
  function h2hView(request, game) {
    const R = window.PlacarGeoH2hRules;
    const view = R ? R.h2hView(game, request) : null;
    if (!view) return null;
    return { kind: 'h2h', title: 'Confronto direto', sub: view.label, home: side(game, 'home'), away: side(game, 'away'), wins: [view.rows[0][1], view.rows[0][2]], draws: String(view.draws), rows: view.rows.slice(1), games: view.games.slice(0, 4).map(item => `${item.date} · ${item.a} ${item.hs} × ${item.as} ${item.b}`) };
  }
  function scorersView(request, game, catalog) {
    const R = window.PlacarGeoScorersRules;
    const view = R ? R.scorersView(game, catalog, request) : null;
    if (!view) return null;
    const players = view.players.map(item => ({ position: item.position, name: item.name, team: item.team, crest: text(item.crest), color: hex(item.color), photo: text(item.photo), goals: item.goals }));
    return { kind: view.kind === 'corner' ? 'corner-scorers' : 'scorers', title: 'Artilharia', sub: seasonOf(request, game, catalog), players };
  }
  function countdownView(request, game, now = Date.now()) {
    const C = window.PlacarGeoCountdownRules;
    const endsAt = Number(request.endsAt) || C.kickoffAt(game.match || {}, now);
    if (!(endsAt > now)) return null;
    const full = !request.pos || request.pos === 'center';
    return { kind: full ? 'countdown' : 'corner-countdown', title: 'Começa em', sub: `${side(game, 'home').name} × ${side(game, 'away').name}`, endsAt, pos: request.pos || 'center', size: request.size || 'large' };
  }

  // ---- Retratos: pé e cantos ----
  function nameView(request, game) {
    const R = window.PlacarTvTextsRules;
    const people = R.nameSnapshot(request).people;
    if (!people.length) return null;
    const slots = R.gcSlots(people.map(person => person.position));
    const label = request.style === 'narrator' ? upper(shortComp(game.match && game.match.competition)) : '';
    return { kind: 'gc', people: people.map((person, i) => ({ slot: slots[i], label, name: person.name, line: person.line, sign: '+' })) };
  }
  function interviewView(request, game) {
    const R = window.PlacarTvTextsRules;
    const people = R.interviewSnapshot(request, game).people;
    if (!people.length) return null;
    const list = Array.isArray(request.people) && request.people.length ? request.people : [request];
    const slots = R.gcSlots(people.map((_, i) => (list[i] || {}).position || 'auto'));
    return { kind: 'gc', people: people.map((person, i) => ({ slot: slots[i], label: person.abbr, name: person.name, line: person.role, crest: person.crest, color: person.color })) };
  }
  function newsView(request, game) {
    if (!text(request.body)) return null;
    const key = request.side === 'home' || request.side === 'away' ? request.side : '';
    const team = key ? side(game, key) : null;
    return { kind: 'news', topic: upper(request.topic), top: text(request.top), body: text(request.body), crest: team ? team.crest : '', color: team ? team.color : '' };
  }
  const ROLES = { referee: 'ÁRBITRO', assistant1: 'ASSISTENTE 1', assistant2: 'ASSISTENTE 2', fourth: 'QUARTO ÁRBITRO', var: 'VAR', avar: 'AVAR' };
  function officialsView(game) {
    const rows = window.PlacarTvOfficialsRules.officialsRows(game);
    return rows.length ? { kind: 'officials', rows: rows.map(row => ({ label: ROLES[row.role] || '', name: row.name + (row.suffix ? ` (${row.suffix})` : '') })) } : null;
  }
  // Estádio, clima e público: só os blocos preenchidos (game já vem com o recorte pedido).
  function venueView(game) {
    const match = game.match || {};
    const people = String(match.attendance || '').replace(/\D/g, '');
    const blocks = [['ESTÁDIO', [text(match.stadium), text(match.city)].filter(Boolean).join(' · ')], ['CLIMA', text(match.weather)], ['PÚBLICO', people ? Number(people).toLocaleString('pt-BR') : '']].filter(item => item[1]);
    return blocks.length ? { kind: 'blocks', blocks: blocks.map(([label, value]) => ({ label, value })) } : null;
  }
  function crowdView(request, game) {
    const R = window.PlacarTvTextsRules;
    const snap = R.crowdSnapshot(request);
    return snap ? { kind: 'blocks', blocks: [{ label: snap.title, value: R.thousands(snap.total) }, { label: snap.line, value: text(game.match && game.match.stadium) }].filter(item => item.value) } : null;
  }
  function matchupView(request, catalog) {
    const snap = window.PlacarTvTextsRules.matchupSnapshot(request, catalog);
    if (!snap) return null;
    const team = item => ({ name: item.name, crest: item.crest, color: hex(item.color) || colorOf({ crest: item.crest }, null, catalog) });
    return { kind: 'duel', home: team(snap.home), away: team(snap.away), score: null, top: snap.top, note: [snap.tag, snap.bottom, snap.place].filter(Boolean).join(' · ') };
  }
  function resultView(request, game, catalog) {
    const snap = window.PlacarTvTextsRules.resultSnapshot(request, game, catalog);
    if (!snap) return null;
    const names = ['home', 'away'].map(side => request.mode === 'other'
      ? ((catalog && catalog.teams) || []).find(team => team.id === request[side + 'Id']) || { name: request[side + 'Name'] }
      : teamOf(game, side));
    const team = (item, info) => ({ name: text(info.name) || item.abbr, crest: item.crest, color: hex(info.primary) });
    return { kind: 'duel', home: team(snap.home, names[0]), away: team(snap.away, names[1]), score: [snap.home.score, snap.away.score], top: snap.title, note: snap.body };
  }
  function lowView(game, events) {
    const base = window.PlacarSportvGcRules.resultView(game, events);
    const match = game.match || {};
    const penalties = window.Placar && window.Placar.shootoutOutcome ? window.Placar.shootoutOutcome(game) : null;
    const tab = match.period === 'FINISHED' ? (penalties ? `FIM · PÊN. ${penalties.home} × ${penalties.away}` : 'FIM DE JOGO') : match.period === 'HALF_TIME' ? 'INTERVALO' : text(base.title).split(' - ').pop();
    const goals = window.PlacarSportvGcRules.scorerLists(game, events);
    return { kind: 'low', home: side(game, 'home'), away: side(game, 'away'), score: [base.home.score, base.away.score], tab, goals: [goals.home.slice(0, 6), goals.away.slice(0, 6)] };
  }
  function pollView(request) {
    const snap = window.PlacarTvTextsRules.pollSnapshot(request);
    return snap ? { kind: 'corner-poll', title: snap.question || 'ENQUETE', options: snap.options, qr: snap.qr, qrText: snap.qrText } : null;
  }
  function motmView(request, game) {
    const view = window.PlacarGeoMotmVenueRules.motmView(game, request);
    return view ? { kind: 'corner-motm', name: view.name, team: [view.team, view.position].filter(Boolean).join(' · '), rating: text(view.rating).replace('.', ','), stats: view.stats, photo: text(view.photo), crest: text(view.crest), color: hex(teamOf(game, view.side).primary) } : null;
  }
  function nextView(request, catalog) {
    const snap = window.PlacarTvNextRules.nextSnapshot(request, catalog, 4);
    return snap.games.length ? { kind: 'corner-next', title: snap.title || 'PRÓXIMOS JOGOS', games: snap.games.map(item => ({ home: item.home, away: item.away, when: [item.when || snap.when, item.place].filter(Boolean).join(' · ') })) } : null;
  }
  function promoView(request) {
    const snap = window.PlacarTvPromoRules.promoSnapshot(request);
    return snap.title || snap.logo || snap.line ? { kind: 'corner-promo', title: 'Soma Esportiva', main: snap.title, line: snap.line, logo: snap.logo } : null;
  }

  // ---- Desenho (texto HTML) ----
  const gradient = (color, key = 'home') => window.PlacarSomaRules.teamGradient(color || '#5a5a5a', key);
  const image = src => (src ? `<img data-src="${esc(src)}" alt="">` : '');
  const tile = (item, w, h, extra = '') => `<div class="sm-tile" style="width:${w}px;height:${h}px;background:${gradient(item && item.color)};${extra}">${item && item.crest ? `<img data-src="${esc(item.crest)}" alt="" style="width:${Math.round(Math.min(w, h) * 0.8)}px;height:${Math.round(Math.min(w, h) * 0.8)}px">` : ''}</div>`;
  const face = (src, w, h, extra = '', back = '') => `<div class="sm-face" style="width:${w}px;height:${h}px;${back ? `background:${gradient(back)};` : ''}${extra}">${image(src)}</div>`;
  const cross = (size, color = '#0a5bff') => `<svg class="sm-x" width="${size}" height="${size}" viewBox="0 0 46 46"><path d="M9 2 23 16 37 2 44 9 30 23 44 37 37 44 23 30 9 44 2 37 16 23 2 9Z" fill="${color}"/></svg>`;
  const signs = count => Array.from({ length: count }, (_, k) => `<i class="sm-sg" style="left:${((k * 197 + 40) % 1000) / 10}%;top:${(k * 53 + 12) % 100}%;font-size:${40 + ((k * 37) % 60)}px;transform:rotate(${k % 2 ? 45 : 0}deg)">+</i>`).join('');
  // fit: o texto é espremido na largura da caixa.
  const fit = (value, className = '', tag = 'b') => `<${tag} class="sm-fit ${className}"><span>${esc(value)}</span></${tag}>`;
  const head = (title, sub, width, small, extra = '') => `<div class="sm-ph${small ? ' is-small' : ''}">${signs(Math.round(width / 110))}<b>${esc(title)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}${extra}</div>`;
  const panel = (width, title, sub, body, options = {}) => `<div class="sm-pn ${options.className || ''}" style="width:${width}px;${options.style || ''}">${head(title, sub, width, false, options.extra || '')}<div class="sm-pb">${body}</div><u class="sm-band"></u></div>`;
  const rowIn = (index, html, className = '') => `<div class="sm-row ${className}" data-in="${index}">${html}</div>`;
  const corner = (width, title, body) => `<div class="sm-cn" style="width:${width}px">${head(title, '', width, true)}<div class="sm-pb">${body}</div><u class="sm-band"></u></div>`;
  const foot = (body, style, className = '') => `<div class="sm-ft ${className}" style="${style}">${body}<u class="sm-band"></u></div>`;

  function tableHtml(page, compact) {
    const height = compact ? 52 : Math.min(75, Math.floor(750 / Math.max(1, page.rows.length)));
    const heads = compact ? ['P', 'J', 'SG'] : ['P', 'J', 'V', 'SG', 'GP'];
    const cells = row => (compact ? [row.stats[0], row.stats[2]] : row.stats);
    const line = (row, i) => `<div class="sm-tr${row.playing ? ' is-me' : ''}" data-in="${i}" style="height:${height}px"><i class="sm-ps" style="${row.zone ? `background:${row.zone}` : ''}">${row.position}</i>${tile(row, compact ? 46 : 64, height - (compact ? 10 : 14))}${fit(row.name, 'sm-nm')}${row.delta ? `<s class="${row.delta > 0 ? 'is-up' : 'is-down'}"></s>` : ''}<i class="sm-pt">${row.p}</i>${cells(row).map(value => `<i class="sm-st">${value}</i>`).join('')}</div>`;
    return `<div class="sm-table${compact ? ' is-compact' : ''}"><div class="sm-th"><i class="sm-ps"></i><b></b>${heads.map((label, i) => `<i class="${i ? 'sm-st' : 'sm-pt'}">${label}</i>`).join('')}</div>${page.rows.map(line).join('')}</div>`;
  }
  function tieHtml(tie, i) {
    const team = item => item || { name: 'A DEFINIR', crest: '', color: '#333333' };
    const [a, b] = [team(tie.home), team(tie.away)];
    const lose = key => (tie.winner && tie.winner !== key ? ' is-lose' : '');
    return `<div class="sm-tie${tie.on ? ' is-on' : ''}" data-in="${i}"><div class="sm-tl">${tile(a, 84, 84)}${fit(a.abbr || a.name, `sm-tn${lose('home')}`)}${tie.score[0] !== '' ? `<strong>${esc(tie.score[0])}</strong>` : ''}<span class="sm-mid">${cross(34)}</span>${tie.score[1] !== '' ? `<strong>${esc(tie.score[1])}</strong>` : ''}${fit(b.abbr || b.name, `sm-tn${lose('away')}`)}${tile(b, 84, 84)}</div>${tie.note ? `<em>${esc(tie.note)}</em>` : '<em class="is-empty"></em>'}</div>`;
  }
  // Chave: lugar de cada confronto (o mesmo cálculo do SporTV) e as linhas azuis até a próxima fase.
  function bracketHtml(view) {
    const counts = view.rounds.map(round => round.pairs.length);
    const L = window.PlacarSportvScreenRules.bracketLayout(counts);
    const at = (round, index) => L.spots.find(spot => spot.round === round && spot.index === index);
    const last = view.rounds.length - 1;
    const lines = [];
    L.spots.forEach(spot => {
      if (spot.round === last) return;
      const half = Math.ceil(counts[spot.round] / 2);
      const nextHalf = Math.ceil(counts[spot.round + 1] / 2);
      const own = spot.side ? spot.index - half : spot.index;
      const next = spot.round + 1 === last ? at(last, 0) : at(spot.round + 1, Math.floor(own / 2) + (spot.side ? nextHalf : 0));
      if (!next) return;
      const [x1, y1] = [spot.side ? spot.x : spot.x + L.width, spot.y + L.height / 2];
      const [x2, y2] = [spot.side ? next.x + L.width : next.x, next.y + L.height / 2];
      const middle = (x1 + x2) / 2;
      lines.push(`M${x1.toFixed(1)} ${y1.toFixed(1)}H${middle.toFixed(1)}V${y2.toFixed(1)}H${x2.toFixed(1)}`);
    });
    const half = L.height / 2;
    const team = (item, pair, key) => `<div class="sm-bp ${pair.winner && pair.winner !== key ? 'is-lose' : ''}" style="height:${half - 1}px;font-size:${Math.min(28, half * 0.58).toFixed(0)}px">${item ? `${tile(item, Math.round(half), half - 1)}${fit(item.name)}<strong>${esc(item.score)}</strong>` : '<b></b>'}</div>`;
    const boxes = view.rounds.flatMap((round, r) => round.pairs.map((pair, i) => { const spot = at(r, i); return spot ? `<div class="sm-bk${r === last ? ' is-final' : ''}" data-in="${r * 2 + (i % 4)}" style="left:${spot.x.toFixed(1)}px;top:${spot.y.toFixed(1)}px;width:${L.width.toFixed(1)}px">${team(pair.home, pair, 'home')}${team(pair.away, pair, 'away')}</div>` : ''; }));
    return `<div class="sm-pn is-wide">${head(view.title, view.sub, 1840, false)}<u class="sm-band"></u></div><div class="sm-bracket"><svg width="1920" height="1080"><path d="${lines.join('')}"/></svg>${boxes.join('')}</div>`;
  }
  const statRow = (label, a, b, colors, i) => {
    const [x, y] = [a, b].map(value => Math.max(0, parseFloat(String(value).replace(',', '.')) || 0));
    const k = x + y > 0 ? (x / (x + y)) * 100 : 50;
    return `<div class="sm-stat" data-in="${i}"><b>${esc(a)}</b><div><span>${esc(label)}</span><i data-grow><u style="width:${k.toFixed(1)}%;background:${colors[0]}"></u><u style="width:${(100 - k).toFixed(1)}%;background:${colors[1]}"></u></i></div><b>${esc(b)}</b></div>`;
  };
  const duelColors = (home, away) => [home.color || '#e33b2f', away.color && away.color !== home.color ? away.color : '#1769d2'];

  const HTML = {
    intro: view => panel(1600, view.title, view.sub, `<div class="sm-vs">${tile(view.home, 290, 290)}${fit(view.home.name, 'sm-big')}<span class="sm-mid">${cross(70)}</span>${fit(view.away.name, 'sm-big')}${tile(view.away, 290, 290)}</div><div class="sm-line">${esc(view.line)}</div>`),
    table: (view, page) => panel(1400, view.pages[page].title, view.pages[page].sub, tableHtml(view.pages[page], false)),
    groups: (view, page) => { const list = view.pages[page]; const four = list.length > 4; return panel(four ? 1840 : 1700, view.title, view.sub, `<div class="sm-groups${four ? ' is-four' : ''}">${list.map((group, g) => `<div data-in="${g}"><h4>${esc(group.name)}</h4>${group.rows.map(row => `<div class="sm-tr${row.playing ? ' is-me' : ''}"><i class="sm-ps" style="${row.zone ? `background:${row.zone}` : ''}">${row.position}</i>${tile(row, 46, 44)}${fit(four ? row.abbr || row.name : row.name, 'sm-nm')}<i class="sm-pt">${row.p}</i><i class="sm-st">${row.j}</i><i class="sm-st">${esc(row.sg)}</i></div>`).join('')}</div>`).join('')}</div>`); },
    stats: view => panel(1400, view.title, view.sub, `<div class="sm-hd">${tile(view.home, 130, 90)}${fit(view.home.name, 'sm-big')}<strong>${view.score[0]}</strong><span class="sm-mid">${cross(40)}</span><strong>${view.score[1]}</strong>${fit(view.away.name, 'sm-big is-right')}${tile(view.away, 130, 90)}</div>${view.rows.map((row, i) => statRow(row.label, row.home, row.away, duelColors(view.home, view.away), i)).join('')}`),
    ties: (view, page) => { const list = view.pages[page]; return panel(list.length === 1 ? 900 : 1600, view.title, view.sub, `<div class="sm-ties${list.length === 1 ? ' is-one' : ''}">${list.map(tieHtml).join('')}</div>`); },
    bracket: view => bracketHtml(view),
    h2h: view => panel(1400, view.title, view.sub, `<div class="sm-h2">${tile(view.home, 170, 150)}<strong>${esc(view.wins[0])}</strong><div><small>EMPATES</small><strong>${esc(view.draws)}</strong></div><strong>${esc(view.wins[1])}</strong>${tile(view.away, 170, 150)}</div>${view.rows.map((row, i) => `<div class="sm-cmp" data-in="${i}"><b>${esc(row[1])}</b><span>${esc(row[0])}</span><b>${esc(row[2])}</b></div>`).join('')}<div class="sm-last">${view.games.map((line, i) => `<p data-in="${i + 3}">${esc(line)}</p>`).join('')}</div>`),
    scorers: view => { const [first, ...rest] = view.players; const height = Math.min(108, Math.floor(650 / Math.max(5, rest.length))); return panel(1400, view.title, view.sub, `<div class="sm-ar"><div class="sm-first">${first.photo ? face(first.photo, 420, 470, '', first.color) : tile(first, 420, 470)}<p>${fit(first.name)}</p><strong>${first.goals}</strong></div><div class="sm-list">${rest.map((player, i) => rowIn(i, `<i>${player.position}º</i>${player.photo ? face(player.photo, height - 16, height - 16, '', player.color) : tile(player, height - 16, height - 16)}${fit(player.name, 'sm-nm')}<strong>${player.goals}</strong>`).replace('class="sm-row', `style="height:${height}px" class="sm-row`)).join('')}</div></div>`); },
    countdown: view => panel(1000, view.title, view.sub, '<div class="sm-ct" data-clock></div>'),
    gc: view => view.people.map(person => foot(`${person.crest ? tile(person, 110, 115, 'border-radius:18px 0 0 0') : `<div class="sm-tile is-blue" style="width:110px;height:115px;border-radius:18px 0 0 0">${esc(person.sign || '+')}</div>`}<div class="sm-fx">${person.label ? `<small>${esc(person.label)}</small>` : ''}${fit(person.name)}${person.line ? fit(person.line, '', 'em') : ''}</div>`, `${view.people.length > 1 ? 'width:540px' : 'min-width:700px;max-width:1180px'}`, `is-${person.slot}`)).join(''),
    news: view => `${view.topic ? `<div class="sm-topic">${esc(view.topic)}</div>` : ''}${foot(`${view.crest ? tile(view, 110, 115) : '<div class="sm-tile is-blue" style="width:110px;height:115px">+</div>'}<div class="sm-fx">${view.top ? `<small>${esc(view.top)}</small>` : ''}${fit(view.body)}</div>`, 'min-width:900px;max-width:1660px', `is-left${view.topic ? ' has-topic' : ''}`)}`,
    officials: view => foot(`<div class="sm-tile is-blue" style="width:110px;height:115px;border-radius:18px 0 0 0;font-size:30px">ARB.</div>${view.rows.map((row, i) => `<div class="sm-ab" data-in="${i}"><small>${esc(row.label)}</small>${fit(row.name)}</div>`).join('')}`, `width:${Math.min(1660, 110 + view.rows.length * 350)}px`, 'is-left'),
    blocks: view => foot(view.blocks.map((block, i) => `<div class="sm-ab is-block${i === 1 ? ' is-blue' : ''}" data-in="${i}"><small>${esc(block.label)}</small>${fit(block.value)}</div>`).join(''), `width:${Math.max(460, view.blocks.length * 420)}px`, 'is-left'),
    duel: view => foot(`${view.top ? `<h5>${esc(view.top)}</h5>` : ''}${tile(view.home, 130, 115, 'border-radius:18px 0 0 0')}${fit(view.home.name, 'sm-dn')}${view.score ? `<strong>${esc(view.score[0])}</strong>` : ''}<span class="sm-mid">${cross(40)}</span>${view.score ? `<strong>${esc(view.score[1])}</strong>` : ''}${fit(view.away.name, 'sm-dn')}${tile(view.away, 130, 115, 'border-radius:0 18px 0 0')}${view.note ? `<h6>${esc(view.note)}</h6>` : ''}`, 'width:1240px', 'is-left is-duel'),
    low: view => `<div class="sm-low">${tile(view.home, 150, 130, 'border-radius:24px 0 0 0')}${fit(view.home.name, 'sm-big')}<strong>${view.score[0]}</strong><span class="sm-mid">${cross(60)}</span><strong>${view.score[1]}</strong>${fit(view.away.name, 'sm-big is-right')}${tile(view.away, 150, 130, 'border-radius:0 24px 0 0')}<u class="sm-band"></u></div><div class="sm-lowtab">${esc(view.tab)}</div>${view.goals.map((list, k) => (list.length ? `<div class="sm-goals ${k ? 'is-away' : ''}" data-in="${k + 1}">${list.map(line => `<p>${esc(line)}</p>`).join('')}</div>` : '')).join('')}`,
    mini: (view, page) => corner(620, view.pages[page].title, tableHtml(view.pages[page], true)),
    'corner-motm': view => corner(600, 'Melhor em campo', `<div class="sm-mt">${view.photo ? face(view.photo, 190, 210, '', view.color) : tile(view, 190, 210)}<div>${fit(view.name)}${fit(view.team, '', 'em')}${view.stats ? fit(view.stats, 'sm-ss', 'em') : ''}<strong>${esc(view.rating)}</strong></div></div>`),
    'corner-scorers': view => corner(560, view.title, `<div class="sm-list is-small">${view.players.map((player, i) => rowIn(i, `<i>${player.position}º</i>${player.photo ? face(player.photo, 58, 58, '', player.color) : tile(player, 58, 58)}${fit(player.name, 'sm-nm')}<strong>${player.goals}</strong>`)).join('')}</div>`),
    'corner-poll': view => corner(560, view.title, `<div class="sm-poll">${view.options.map((option, i) => `<div data-in="${i}"><span>${esc(option.label)}</span><b>${esc(option.text)}</b><i><u data-grow class="${option.win ? 'is-win' : ''}" style="width:${option.value}%"></u></i></div>`).join('')}${view.qr ? `<div class="sm-qr">${image(view.qr)}<span>${esc(view.qrText)}</span></div>` : ''}</div>`),
    'corner-next': view => corner(600, view.title, `<div class="sm-list is-small">${view.games.map((item, i) => rowIn(i, `${tile(item.home, 60, 56)}<span>${esc(item.home.abbr)}</span>${cross(22)}<span>${esc(item.away.abbr)}</span>${tile(item.away, 60, 56)}${fit(item.when, 'sm-when')}`)).join('')}</div>`),
    'corner-promo': view => corner(500, view.title, `<div class="sm-promo">${view.logo ? image(view.logo) : ''}${view.main ? `<b>${esc(view.main)}</b>` : ''}${view.line ? `<em>${esc(view.line)}</em>` : ''}</div>`),
    'corner-countdown': view => corner(380, view.title, '<div class="sm-ct is-small" data-clock></div>')
  };
  const html = (view, page = 0) => HTML[view.kind](view, page);

  // ---- Escalação ----
  function lineupHtml(snap, step, color) {
    const R = window.PlacarSportvLineupRules;
    const crest = tile({ crest: snap.crest, color }, 92, 92, 'position:absolute;left:0;top:0;border-radius:24px 0 0 0');
    const sub = [snap.formation, snap.coach ? `TÉC. ${snap.coach}` : ''].filter(Boolean).join(' · ');
    const cards = count => Array.from({ length: Math.min(3, count) }, () => '<i class="sm-yc"></i>').join('');
    const list = players => `<div class="sm-list is-lineup">${players.map((player, i) => rowIn(i, `<i>${esc(player.number)}</i>${fit(player.list, 'sm-nm')}${player.captain ? '<em>C</em>' : ''}${cards(player.cards)}`).replace('class="sm-row', `style="height:${Math.min(70, Math.floor(770 / Math.max(11, players.length)))}px" class="sm-row`)).join('')}</div>`;
    if (step.kind === 'line') {
      const line = snap.lines[step.line];
      const scale = Math.min(1, 1500 / (line.length * 354));
      const name = window.PlacarSportvTextRules.lineName(step.line, snap.lines.length);
      return panel(1600, snap.name, sub, `<div class="sm-ln" style="height:${Math.round(500 * scale + 70)}px">${line.map((player, i) => `<div class="sm-pl" data-in="${i}" style="zoom:${scale.toFixed(3)}">${face(player.photo, 320, 400, 'border-radius:18px 18px 0 0', color)}<p><b>${esc(player.number)}</b>${fit(player.card, 'sm-nm', 'span')}${player.captain ? '<em>C</em>' : ''}</p></div>`).join('')}</div><div class="sm-linename">${name === 'GOL' ? 'GOLEIRO' : name}</div>`, { extra: crest });
    }
    if (step.kind === 'lists') return panel(720, 'Titulares', snap.formation, list(snap.lines.flat()), { extra: crest, className: 'is-tall' }) + panel(720, 'Reservas', '', list(snap.bench), { className: 'is-tall' });
    const spots = R.fieldSpots(snap.lines);
    const tokens = snap.lines.map((line, l) => line.map((player, i) => { const spot = spots[l][i]; return `<div class="sm-mp" data-in="${l}" style="left:${Math.round((spot.x + 61) * (1040 / 643) - 75)}px;top:${Math.round(spot.y * 0.83 + 4)}px">${face(player.photo, 150, 126, 'border-radius:14px 14px 0 0', color)}<b>${esc(player.number) || esc(player.card)}</b></div>`; }).join('')).join('');
    return panel(1040, snap.name, snap.formation, `<div class="sm-field">${tokens}</div>`, { extra: crest, className: 'is-tall' }) + panel(530, 'Titulares', '', list(snap.lines.flat()), { className: 'is-tall' });
  }

  window.PlacarSomaViews = { colorOf, introView, tableView, groupsView, statsView, roundView, cupView, h2hView, scorersView, countdownView, nameView, interviewView, newsView, officialsView, venueView, crowdView, matchupView, resultView, lowView, pollView, motmView, nextView, promoView, html, lineupHtml, esc };
})();
