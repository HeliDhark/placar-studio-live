(function () {
  'use strict';

  async function request(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && typeof options.body !== 'string') {
      headers.set('Content-Type', 'application/json');
      options.body = JSON.stringify(options.body);
    }
    const response = await fetch(url, { ...options, headers, cache: 'no-store' });
    const type = response.headers.get('content-type') || '';
    const value = type.includes('application/json') ? await response.json() : await response.text();
    if (!response.ok) {
      const error = new Error(typeof value === 'string' ? value : value.message || `HTTP ${response.status}`);
      error.status = response.status;
      if (value && value.code === 'competition_conflict') error.currentState = value.state;
      throw error;
    }
    return value;
  }

  const api = {
    request,
    state: () => request('/api/state'),
    patch: patch => request('/api/patch', { method: 'POST', body: patch }),
    saveState: state => request('/api/state', { method: 'POST', body: state }),
    reset: () => request('/api/reset', { method: 'POST' }),
    remoteDevices: () => request('/api/remote/devices'),
    remoteApprove: pairingId => request('/api/remote/approve', { method: 'POST', body: { pairingId } }),
    remoteReject: pairingId => request('/api/remote/reject', { method: 'POST', body: { pairingId } }),
    remoteRevoke: deviceId => request('/api/remote/revoke', { method: 'POST', body: { deviceId } }),
    remotePanelStatus: () => request('/api/remote-panel/status'),
    remotePanelStart: () => request('/api/remote-panel/start', { method: 'POST' }),
    remotePanelStop: () => request('/api/remote-panel/stop', { method: 'POST' }),
    windowsFeederStatus: () => request('/api/windows-feeder/status'),
    restartWindowsFeeder: () => request('/api/windows-feeder/restart', { method: 'POST' })
  };

  function assignPath(object, path, value) {
    const parts = path.split('.');
    let target = object;
    for (let index = 0; index < parts.length - 1; index += 1) {
      if (!target[parts[index]] || typeof target[parts[index]] !== 'object') target[parts[index]] = {};
      target = target[parts[index]];
    }
    target[parts[parts.length - 1]] = value;
  }

  function readPath(object, path) {
    return path.split('.').reduce((value, key) => value == null ? undefined : value[key], object);
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve('');
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Use uma imagem PNG, JPEG, WebP ou GIF.'));
      if (file.size > 8 * 1024 * 1024) return reject(new Error('A imagem deve ter no máximo 8 MB.'));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      reader.readAsDataURL(file);
    });
  }

  function clockSeconds(clock, now = Date.now()) {
    const base = Math.max(0, Number(clock && clock.seconds) || 0);
    if (!clock || !clock.running || !clock.startedAt || clock.mode === 'manual') return base;
    const elapsed = Math.max(0, Math.floor((now - Number(clock.startedAt)) / 1000));
    return clock.mode === 'countdown' ? Math.max(0, base - elapsed) : base + elapsed;
  }

  function formatClock(seconds, clock = null) {
    const safe = Math.max(0, Math.floor(Number(seconds) || 0));
    if (clock && clock.precision === 'minutes') return `${Math.floor(safe / 60)}'`;
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  function clockDisplayMode(clock) {
    return clock && clock.displayMode === 'period' ? 'period' : 'continuous';
  }

  function isTimedPeriod(period) {
    return ['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(period);
  }

  // Duração do tempo, prorrogação (1 a 60 min, padrão 45 e 15) e número de tempos (2 ou 1 tempo único).
  const DEFAULT_DURATIONS = { half: 45 * 60, extra: 15 * 60, halves: 2 };
  function matchDurations(match) {
    const minutes = (value, fallback) => {
      const number = Math.floor(Number(value));
      return number >= 1 ? Math.min(60, number) * 60 : fallback;
    };
    const halves = Number(match && match.halves) === 1 ? 1 : 2;
    return { half: minutes(match && match.halfMinutes, DEFAULT_DURATIONS.half), extra: minutes(match && match.extraMinutes, DEFAULT_DURATIONS.extra), halves };
  }

  // Começo e fim regulamentar de cada tempo para a duração do jogo.
  function periodBounds(durations = DEFAULT_DURATIONS) {
    const { half, extra } = durations;
    const reg = Number(durations.halves) === 1 ? half : 2 * half;
    return {
      starts: { FIRST_HALF: 0, SECOND_HALF: half, EXTRA_FIRST: reg, EXTRA_SECOND: reg + extra },
      ends: { FIRST_HALF: half, SECOND_HALF: reg, EXTRA_FIRST: reg + extra, EXTRA_SECOND: reg + 2 * extra }
    };
  }

  function displayClockSeconds(period, clock, now = Date.now(), durations = DEFAULT_DURATIONS) {
    const total = clockSeconds(clock, now);
    if (clock && clock.mode === 'countdown') return total;
    const mode = clockDisplayMode(clock);
    const { half, extra } = durations;
    const single = Number(durations.halves) === 1;
    const reg = single ? half : 2 * half;
    const { starts } = periodBounds(durations);
    if (isTimedPeriod(period)) {
      if (mode !== 'period') return total;
      const offset = starts[period] || 0;
      return offset > 0 && total >= offset ? total - offset : total;
    }
    if (period === 'HALF_TIME') {
      return total >= half ? half : total;
    }
    if (period === 'EXTRA_INTERVAL') {
      if (mode === 'period') return total >= starts.EXTRA_SECOND ? extra : (total >= starts.EXTRA_FIRST ? total - starts.EXTRA_FIRST : total);
      return total >= starts.EXTRA_SECOND ? starts.EXTRA_SECOND : total;
    }
    // Fim de jogo: tempo real (com acréscimo), com o fim do tempo regulamentar como mínimo.
    if (period === 'FINISHED') {
      if (mode === 'period') {
        if (total >= starts.EXTRA_SECOND) return Math.max(total - starts.EXTRA_SECOND, extra);
        if (single && total > 0) return Math.max(total, half);
        if (total >= half) return Math.max(total - half, half);
        return total;
      }
      if (total >= starts.EXTRA_SECOND) return Math.max(total, starts.EXTRA_SECOND + extra);
      if (single ? total > 0 : total >= half) return Math.max(total, reg);
      return total;
    }
    return total;
  }

  function showPeriodLabel(period, clock) {
    return !isTimedPeriod(period) || clockDisplayMode(clock) === 'period';
  }

  // Tempo digitado: "MM:SS" (também com espaço ou ponto) ou só os minutos ("0" = 00:00, "20" = 20:00).
  function parseClock(value) {
    const match = String(value || '').trim().match(/^(\d{1,3})(?:[:. ]([0-5]?\d))?$/);
    return match ? Number(match[1]) * 60 + Number(match[2] || 0) : null;
  }

  const periods = {
    PRE_GAME: 'PRÉ-JOGO', WARMUP: 'AQUECIMENTO', FIRST_HALF: '1º TEMPO', HALF_TIME: 'INTERVALO',
    SECOND_HALF: '2º TEMPO', REG_END: 'FIM REGULAMENTAR', EXTRA_FIRST: '1º TEMPO DA PRORROGAÇÃO', EXTRA_INTERVAL: 'INT PRORROGAÇÃO',
    EXTRA_SECOND: '2º TEMPO DA PRORROGAÇÃO', EXTRA_END: 'FIM DA PRORROGAÇÃO', PENALTY_WAIT: 'PENALIDADES', PENALTIES: 'PÊNALTIS', FINISHED: 'FINAL'
  };
  function periodLabelFor(period, match) {
    if (Number(match && match.halves) === 1) {
      if (period === 'FIRST_HALF') return 'TEMPO ÚNICO';
      if (period === 'REG_END') return 'FIM TEMPO NORMAL';
    }
    return periods[period] || period;
  }

  function gameItems(state) {
    if (state && state.games && Array.isArray(state.games.items) && state.games.items.length) return state.games.items;
    return state ? [{ id: 'game_1', name: 'Jogo 1', match: state.match, teams: state.teams, penalties: state.penalties, lineups: state.lineups, stats: state.stats, sofascore: state.sofascore }] : [];
  }

  function resolveGame(state, requestedId = '') {
    const items = gameItems(state);
    return items.find(item => item && item.id === requestedId) || items[0] || null;
  }

  function visualItems(state) {
    const items = state && state.visuals && Array.isArray(state.visuals.items) ? state.visuals.items : [];
    if (items.length) return items;
    return [{
      id: 'visual_1',
      name: 'Cena 1',
      modules: {
        scoreboard: {
          enabled: true,
          template: 'tv', x: 0, y: 0, scale: 1
        },
        lineup: { enabled: false, gameId: 'game_1', mode: 'home', presentation: 'board', playId: 0, showBench: true, showCoach: true },
        fixedLineup: { enabled: false, gameId: '', sides: 'both', x: 0, y: 0, scale: 1, centerScoreboard: true },
        liveScene: { layout: '', stats: { enabled: true }, field: { enabled: false, x: 566, y: 548, width: 556 }, qr: { enabled: false, x: 1138, y: 548, size: 216, link: '', title: 'MANDE SEU', accent: 'PIX', caption: '', fg: '#111111', bg: '#ffffff', logo: 'none' }, alert: { enabled: false, x: 960, y: 300 }, chat: { enabled: false, url: '', x: 36, y: 880, width: 1848, height: 180, surface: '#161616' } },
        background: {
          enabled: false, gameId: 'game_1', followScoreboardGame: true,
          image: 'assets/background-default.png', imageFit: 'cover', brightness: 1,
          showBars: true, useTeamColors: true, homeColor: '#ef0800', awayColor: '#2000c7', barTextColor: '#ffffff',
          barHeight: 60, barTextSize: 46, barGap: 58, showChat: true, chatUrl: '',
          chatX: 1146, chatY: 504, chatWidth: 746, chatHeight: 480, chatScale: 1, chatOpacity: 1,
          chatTitle: 'CHAT', showChatTitle: true, chatFrameColor: '#000000', chatSurfaceColor: '#ffffff',
          chatTextColor: '#ffffff', chatRadius: 17, chatPadding: 18
        }
      }
    }];
  }

  function resolveVisual(state, requestedId = '') {
    const items = visualItems(state);
    return items.find(item => item && item.id === requestedId) || items[0];
  }

  // Lados cujo placar aumentou entre duas leituras do mesmo jogo: base da animação de gol.
  function goalEvents(previous, next) {
    if (!previous || !next || previous.gameId !== next.gameId) return [];
    if (['PENALTY_WAIT', 'PENALTIES'].includes(next.period)) return [];
    return ['home', 'away'].filter(side => Number(next[side]) > Number(previous[side]));
  }

  // Nome no placar: decide quais lados mostram o nome em vez da sigla.
  // memory guarda o último pedido visto e quando ele começou neste overlay; a primeira
  // leitura só marca a referência, para um pedido antigo não tocar ao abrir o OBS.
  function nameRevealStep(memory, reveal, now, seconds) {
    const value = reveal && typeof reveal === 'object' ? reveal : {};
    const id = Number(value.id) || 0;
    const sides = ['home', 'away'].filter(side => Array.isArray(value.sides) && value.sides.includes(side));
    const parsed = Number(seconds);
    const duration = Math.min(30, Math.max(2, Number.isFinite(parsed) ? parsed : 6)) * 1000;
    let next = memory ? { ...memory } : { id, startedAt: 0 };
    if (memory && id && id !== memory.id) next = { id, startedAt: now };
    if (value.locked) return { memory: next, sides, endsAt: 0 };
    const endsAt = next.startedAt ? next.startedAt + duration : 0;
    return endsAt > now ? { memory: next, sides, endsAt } : { memory: next, sides: [], endsAt: 0 };
  }

  // Modelo 3 (TV): rótulos curtos, cores derivadas do time e o "retrato" do jogo que o overlay desenha.
  const model3Periods = {
    FIRST_HALF: '1T', SECOND_HALF: '2T', HALF_TIME: 'INTERVALO', REG_END: 'FIM 2T', EXTRA_FIRST: '1P', EXTRA_INTERVAL: 'INT PRORROGAÇÃO', EXTRA_SECOND: '2P',
    EXTRA_END: 'FIM PR', PENALTY_WAIT: 'PEN', PENALTIES: 'PEN', FINISHED: 'FINAL'
  };
  function model3PeriodLabel(period, match) {
    if (Number(match && match.halves) === 1) {
      if (period === 'FIRST_HALF') return 'ÚN';
      if (period === 'REG_END') return 'FIM TN';
    }
    return model3Periods[period] || 'PRÉ';
  }

  function mixHex(hex, target, amount) {
    const channel = index => parseInt(hex.slice(index, index + 2), 16);
    return '#' + [1, 3, 5].map(index => Math.round(channel(index) + (target - channel(index)) * amount).toString(16).padStart(2, '0')).join('');
  }

  // Pênaltis: série normal com 5 marcadores; nas alternadas (rodada 2 em diante) as marcas vão aparecendo conforme
  // as cobranças — dupla empatada abre mais uma (vazia), até 5 por rodada; dupla que decidiu continua na tela.
  function penaltyMarks(sudden, round, marks) {
    if (!sudden) return { slots: 5, home: marks(round.home), away: marks(round.away) };
    const home = round.home || [];
    const away = round.away || [];
    const filled = index => home[index] != null || away[index] != null;
    let last = -1;
    for (let index = 0; index < Math.max(home.length, away.length); index += 1) if (filled(index)) last = index;
    let pair = Math.max(0, last);
    if (last >= 0 && home[last] != null && away[last] != null && home[last] === away[last]) pair = last + 1;
    return { slots: Math.min(5, pair + 1), home: marks(home), away: marks(away) };
  }

  // Acréscimo como na transmissão: no fim do tempo regulamentar o relógio para (45:00, ou 90:00 no modo contínuo;
  // nos jogos mais curtos, no fim do tempo do jogo)
  // e o tempo corrido do acréscimo vai para a caixa verde, mesmo antes de os minutos serem anunciados.
  function model3Clock(match, now) {
    // Jogo paralisado/suspenso/adiado/cancelado: a palavra no lugar do tempo (o período continua no quadro ao lado).
    if (match.halt) return { clock: match.halt, stoppage: { active: false, elapsed: '00:00' } };
    if (['HALF_TIME', 'EXTRA_INTERVAL', 'FINISHED'].includes(match.period)) {
      return { clock: '', stoppage: { active: false, elapsed: '00:00' } };
    }
    const clock = match.clock || {};
    const durations = matchDurations(match);
    const normal = { clock: formatClock(displayClockSeconds(match.period, clock, now, durations), clock), stoppage: { active: false, elapsed: '00:00' } };
    if (!isTimedPeriod(match.period) || clock.mode === 'countdown') return normal;
    const length = /^EXTRA/.test(match.period) ? durations.extra : durations.half;
    const total = clockSeconds(clock, now);
    const offset = periodBounds(durations).starts[match.period] || 0;
    // Relógio reiniciado no zero no começo do tempo: conta a partir daí.
    const inPeriod = total >= offset ? total - offset : total;
    if (inPeriod < length) return normal;
    const frozen = { ...clock, seconds: total - (inPeriod - length), running: false };
    return {
      clock: formatClock(displayClockSeconds(match.period, frozen, now, durations), clock),
      stoppage: { active: true, elapsed: formatClock(inPeriod - length) }
    };
  }

  // Degradê do bloco medido na transmissão de 2026 (vermelho 255,55,52 por fora → 135,0,3 por dentro).
  function model3TeamColors(primary, side) {
    const base = /^#[0-9a-f]{6}$/i.test(primary || '') ? primary.toLowerCase() : side === 'away' ? '#1769d2' : '#e33b2f';
    return { light: mixHex(base, 255, .12), dark: mixHex(base, 0, .47), strip: mixHex(base, 255, .45), shine: mixHex(base, 255, .55) };
  }

  const validHex = value => /^#[0-9a-f]{6}$/i.test(value || '') ? String(value).toLowerCase() : '';

  const colorLuminance = value => {
    const hex = /^#([0-9a-f]{6})$/i.test(value || '') ? value.toLowerCase() : '#000000';
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const colorContrast = (a, b) => {
    const [hi, lo] = [colorLuminance(a), colorLuminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  // Regra das cores (Ajustes > Cores dos times): ligada, o texto sem contraste vira branco sempre que o branco for
  // legível na cor do time, como na TV; desligada, o mais contrastado (como antes).
  let preferWhiteText = false;
  function setTeamTextRule(enabled) { preferWhiteText = Boolean(enabled); }

  function teamContrastColor(primary, text, secondary) {
    const READABLE = 3;
    if (text && colorContrast(text, primary) >= READABLE) return text;
    if (secondary && colorContrast(secondary, primary) >= READABLE) return secondary;
    if (preferWhiteText && colorContrast('#ffffff', primary) >= READABLE) return '#ffffff';
    return colorContrast('#ffffff', primary) >= colorContrast('#111111', primary) ? '#ffffff' : '#111111';
  }

  function model3Snapshot(game, now = Date.now()) {
    const match = game && game.match || {};
    const teams = game && game.teams || {};
    const penalties = game && game.penalties || {};
    const rounds = Array.isArray(penalties.rounds) && penalties.rounds.length ? penalties.rounds : [{ id: 'round_1', home: [], away: [] }];
    const active = rounds.find(round => round.id === penalties.activeRoundId) || rounds[0];
    const marks = kicks => Array.from({ length: 5 }, (_, index) => {
      const value = (kicks || [])[index];
      return value === true ? 'hit' : value === false ? 'miss' : null;
    });
    const total = side => rounds.reduce((sum, round) => sum + (round[side] || []).filter(value => value === true).length, 0);
    const team = side => {
      const value = teams[side] || {};
      const abbr = value.abbr || (side === 'home' ? 'CAS' : 'FOR');
      const primary = validHex(value.primary) || (side === 'away' ? '#1769d2' : '#e33b2f');
      const secondary = validHex(value.secondary) || (side === 'away' ? '#ffffff' : '#111111');
      const textColor = teamContrastColor(primary, validHex(value.textColor), secondary);
      return {
        abbr,
        name: String(value.name || '').trim().toLocaleUpperCase('pt-BR') || abbr,
        crest: value.crest || '',
        score: Number(side === 'home' ? match.scoreHome : match.scoreAway) || 0,
        redCards: Math.max(0, Number(value.redCards) || 0),
        colors: model3TeamColors(value.primary, side),
        // Cores do time; a faixinha (strip) é manual por jogo porque muda com o uniforme.
        primary,
        secondary,
        textColor,
        strip: (() => {
          const manual = (Array.isArray(value.stripColors) ? value.stripColors : []).map(validHex).filter(Boolean).slice(0, 3);
          return manual.length >= 2 ? manual : [primary, secondary];
        })()
      };
    };
    return {
      gameId: (game && game.id) || null,
      home: team('home'),
      away: team('away'),
      period: model3PeriodLabel(match.period),
      ...model3Clock(match, now),
      added: isTimedPeriod(match.period) ? Math.max(0, Number(match.additionalTime) || 0) : 0,
      competition: String(match.competition || '').trim().toLocaleUpperCase('pt-BR'),
      penaltyMode: match.period === 'PENALTIES',
      penalties: { ...penaltyMarks(rounds.indexOf(active) > 0, active, marks), homeTotal: total('home'), awayTotal: total('away') }
    };
  }

  // Autor do gol: jogadores da escalação do lado e, se o time veio do Banco, o resto do elenco dele.
  function bankRoster(catalog, teamId) {
    if (!teamId || !catalog) return [];
    const team = (catalog.teams || []).find(item => item.id === teamId) || {};
    const listed = new Set(team.playerIds || []);
    return (catalog.players || []).filter(player => listed.has(player.id) || (player.memberships || []).some(link => link.teamId === teamId));
  }

  function scorerOptions(game, catalog, side) {
    const lineup = game && game.lineups && game.lineups[side] || {};
    const fromList = list => (lineup[list] || [])
      .map((player, index) => ({ key: `l:${list}:${index}`, catalogPlayerId: player.catalogPlayerId || '', number: String(player.number || ''), name: String(player.name || '').trim(), yellowCards: Math.max(0, Math.floor(Number(player.yellowCards) || 0)) }))
      .filter(option => option.name);
    const starters = fromList('starters');
    const bench = fromList('bench');
    const used = new Set([...starters, ...bench].map(option => option.catalogPlayerId).filter(Boolean));
    const teamId = game && game.teams && game.teams[side] && game.teams[side].catalogTeamId;
    const roster = bankRoster(catalog, teamId)
      .filter(player => !used.has(player.id) && String(player.name || '').trim())
      .map(player => {
        const link = (player.memberships || []).find(item => item.teamId === teamId) || {};
        return { key: `c:${player.id}`, catalogPlayerId: player.id, number: String(link.number || ''), name: String(player.name).trim() };
      });
    return { starters, bench, roster };
  }

  // Apresentação dos times: nomes, siglas, escudos e cores como no placar, mais campeonato, rodada, estádio e cidade.
  function model3IntroSnapshot(game) {
    const match = game && game.match || {};
    const teams = game && game.teams || {};
    const team = side => {
      const value = teams[side] || {};
      const abbr = String(value.abbr || '').trim() || (side === 'home' ? 'CAS' : 'FOR');
      return { name: String(value.name || '').trim().toLocaleUpperCase('pt-BR') || abbr, abbr, crest: value.crest || '', colors: model3TeamColors(value.primary, side) };
    };
    const text = value => String(value || '').trim();
    return { home: team('home'), away: team('away'), competitionLogo: match.competitionLogo || '', round: text(match.round), stadium: text(match.stadium), city: text(match.city) };
  }

  // Substituição: sai = titulares com nome (slot = vaga); entra = reservas (benchIndex) + elenco do Banco (-1).
  function substitutionOptions(game, catalog, side) {
    const lineup = game && game.lineups && game.lineups[side] || {};
    const options = scorerOptions(game, catalog, side);
    const index = key => Number(key.split(':')[2]);
    const out = options.starters.map(item => ({ key: item.key, slot: index(item.key), catalogPlayerId: item.catalogPlayerId, number: item.number, name: item.name }));
    // Elenco do Banco sem quem já está na escalação com o mesmo nome (sem ligação ao Banco) e sem quem já saiu.
    const listed = [...(lineup.starters || []), ...(lineup.bench || []), ...(lineup.subbedOff || [])];
    const nameKey = value => String(value || '').trim().toLocaleLowerCase('pt-BR');
    const names = new Set(listed.map(player => nameKey(player.name)).filter(Boolean));
    const ids = new Set(listed.map(player => player.catalogPlayerId).filter(Boolean));
    const incoming = [
      ...options.bench.map(item => ({ key: item.key, benchIndex: index(item.key), catalogPlayerId: item.catalogPlayerId, number: item.number, name: item.name })),
      ...options.roster.filter(item => !names.has(nameKey(item.name)) && !ids.has(item.catalogPlayerId))
        .map(item => ({ key: item.key, benchIndex: -1, catalogPlayerId: item.catalogPlayerId, number: item.number, name: item.name }))
    ];
    return { out: lineup.starters ? out : [], in: incoming };
  }

  function scorerPhoto(game, catalog, side, request) {
    const value = request || {};
    const lineup = game && game.lineups && game.lineups[side] || {};
    const same = player => value.catalogPlayerId
      ? player.catalogPlayerId === value.catalogPlayerId
      : String(player.number || '') === String(value.number || '') && String(player.name || '').trim() === String(value.name || '').trim();
    const listed = [...(lineup.starters || []), ...(lineup.bench || [])].find(player => same(player) && player.photo);
    if (listed) return listed.photo;
    if (!value.catalogPlayerId || !catalog) return '';
    const player = (catalog.players || []).find(item => item.id === value.catalogPlayerId);
    if (!player) return '';
    const teamId = game && game.teams && game.teams[side] && game.teams[side].catalogTeamId;
    const link = (player.memberships || []).find(item => item.teamId === teamId);
    return link && link.photo || player.photo || '';
  }

  // Escalação do Modelo 3: linhas do gol ao ataque. Esquema "4-2-3-1" (somando 10, ou os jogadores de linha que há: 7 em campo = 3-2-1); senão as posições dos jogadores
  // (defesa, meio, ataque); senão 4-4-2. Linha com mais de 5 vira duas (o pacote vai até 5 por linha).
  function lineupLines(team) {
    const players = ((team && team.starters) || []).filter(player => player && String(player.name || '').trim());
    if (!players.length) return [];
    const keeperIndex = Math.max(0, players.findIndex(player => player.position === 'GK'));
    const keeper = players[keeperIndex];
    const rest = players.filter((player, index) => index !== keeperIndex);
    const formation = String(team.formation || '').trim();
    let counts = /^\d(-\d){1,4}$/.test(formation) ? formation.split('-').map(Number) : null;
    if (counts && counts.reduce((sum, value) => sum + value, 0) !== 10 && counts.reduce((sum, value) => sum + value, 0) !== rest.length) counts = null;
    if (!counts && rest.length && rest.every(player => ['DF', 'MF', 'FW'].includes(player.position))) {
      const ordered = ['DF', 'MF', 'FW'].flatMap(position => rest.filter(player => player.position === position));
      rest.splice(0, rest.length, ...ordered);
      counts = ['DF', 'MF', 'FW'].map(position => ordered.filter(player => player.position === position).length).filter(Boolean);
    }
    if (!counts) counts = [4, 4, 2];
    counts = counts.flatMap(count => count > 5 ? [Math.ceil(count / 2), Math.floor(count / 2)] : [count]);
    const lines = [[keeper]];
    let cursor = 0;
    for (const count of counts) {
      const line = rest.slice(cursor, cursor + count);
      cursor += count;
      if (line.length) lines.push(line);
    }
    return lines;
  }

  // Posições no campo (deslocamento em relação ao goleiro). 4-2-3-1 = exatamente as do pacote; outros esquemas:
  // linhas de y -88 a -555 e jogadores espaçados como no pacote.
  // O marcador desenha ~10 px à direita do ponto: x = -10 fica no meio do campo (goleiro alinhado ao zagueiro/centroavante do meio).
  const PITCH_CENTER = -10;
  const PITCH_4231 = [[0, 0], [-203, -91], [-82, -85], [89, -85], [206, -91], [-82, -266], [89, -266], [-191, -442], [0, -411], [196, -442], [0, -555]].map(([x, y]) => [x + PITCH_CENTER, y]);
  const PITCH_STEP = { 1: 0, 2: 171, 3: 193, 4: 136, 5: 102 };
  // Nome curto para a TV: o sobrenome, com partículas (VAN DIJK, DE LA CRUZ) e sufixos (CENI FILHO).
  // Nome de duas palavras com sufixo (VINÍCIUS JÚNIOR) fica inteiro.
  const NAME_SUFFIXES = ['JUNIOR', 'JR', 'JR.', 'FILHO', 'NETO', 'SOBRINHO'];
  const NAME_PARTICLES = ['VAN', 'VON', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'DI', 'DEL', 'LA', 'LE', 'DU', 'TEN', 'TER'];
  function shortPlayerName(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= 1) return words.join(' ');
    const plain = word => word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    let start = words.length - 1;
    if (NAME_SUFFIXES.includes(plain(words[start]))) {
      if (words.length === 2) return words.join(' ');
      start -= 1;
    }
    while (start > 1 && NAME_PARTICLES.includes(plain(words[start - 1]))) start -= 1;
    if (start === 1 && NAME_PARTICLES.includes(plain(words[0]))) start = 0;
    return words.slice(start).join(' ');
  }

  function lineupPitch(lines) {
    const counts = lines.map(line => line.length);
    if (counts.join('-') === '1-4-2-3-1') return PITCH_4231.map(([x, y]) => ({ x, y }));
    const outfield = lines.length - 1;
    const spots = [{ x: PITCH_CENTER, y: 0 }];
    lines.slice(1).forEach((line, k) => {
      const y = Math.round(outfield > 1 ? -88 - k * (555 - 88) / (outfield - 1) : -555);
      const step = PITCH_STEP[line.length] || 102;
      line.forEach((player, j) => spots.push({ x: Math.round(PITCH_CENTER + (j - (line.length - 1) / 2) * step), y }));
    });
    return spots;
  }

  // Nome do reserva na coluna: encolhe até 15px; senão só o sobrenome (até 12px); senão corta com "…".
  function fitBenchName(name, room, measure) {
    const upper = text => String(text || '').trim().toLocaleUpperCase('pt-BR');
    const fit = (text, min) => {
      const width = measure(text, 20);
      const size = width > room ? Math.floor(20 * room / width) : 20;
      return size >= min ? { text, size } : null;
    };
    const short = upper(shortPlayerName(name));
    const found = fit(upper(name), 15) || fit(short, 12);
    if (found) return found;
    let text = short;
    while (text.length > 1 && measure(`${text}…`, 12) > room) text = text.slice(0, -1);
    return { text: `${text.trimEnd()}…`, size: 12 };
  }

  // Reservas: 1 coluna até 12 (como no pacote); 13–24 em 2 colunas; acima de 24, páginas de 24.
  function benchLayout(count) {
    const total = Math.max(0, Array.isArray(count) ? count.length : Number(count) || 0);
    const pages = [];
    for (let start = 0; start < total; start += 24) pages.push([start, Math.min(total, start + 24)]);
    return { columns: total > 12 ? 2 : 1, pages };
  }

  // Retrato de um time para a escalação do Modelo 3 (técnico e reservas seguem as opções da cena).
  function model3LineupSnapshot(game, side, module = {}) {
    const team = (game && game.teams && game.teams[side]) || {};
    const lineup = (game && game.lineups && game.lineups[side]) || {};
    const abbr = team.abbr || (side === 'home' ? 'CAS' : 'FOR');
    const lines = lineupLines(lineup);
    const typed = String(lineup.formation || '').trim();
    const counts = lines.slice(1).map(line => line.length);
    const formation = /^\d(-\d){1,4}$/.test(typed) && typed.split('-').map(Number).join('-') === counts.join('-') ? typed : counts.join('-');
    const bench = module.showBench === false ? [] : (lineup.bench || []).filter(player => player && String(player.name || '').trim());
    const coachName = String(lineup.coach || '').trim();
    return {
      side,
      name: String(team.name || '').trim().toLocaleUpperCase('pt-BR') || abbr,
      abbr,
      crest: team.crest || '',
      colors: model3TeamColors(team.primary, side),
      formation,
      lines,
      bench,
      benchLayout: benchLayout(bench.length),
      coach: module.showCoach === false || !coachName ? null : { name: coachName, photo: lineup.coachPhoto || '' }
    };
  }

  // Estatísticas do Modelo 3 e do SofaScore: ordem do painel e nomes da faixa (a personalizada usa o nome digitado).
  const STAT_KEYS = [
    'corners', 'shots', 'shotsOnTarget', 'possession', 'fouls', 'offsides', 'yellowCards', 'saves',
    'expectedGoals', 'bigChances', 'bigChancesScored', 'bigChancesMissed',
    'shotsOffTarget', 'blockedShots', 'shotsInsideBox', 'shotsOutsideBox', 'hitWoodwork',
    'touchesInBox', 'fouledFinalThird', 'counterAttacks', 'counterAttackShots', 'counterAttackGoals',
    'redCards', 'freeKicks', 'throwIns', 'goalKicks',
    'passes', 'accuratePasses', 'longBalls', 'crosses', 'throughBalls', 'finalThirdEntries', 'finalThirdPasses',
    'duelsWonPercent', 'groundDuels', 'aerialDuels', 'dribbles', 'dispossessed',
    'tackles', 'tacklesWonPercent', 'interceptions', 'recoveries', 'clearances', 'errorsLeadToShot', 'errorsLeadToGoal',
    'bigSaves', 'diveSaves', 'highClaims', 'punches', 'penaltySaves', 'goalsPrevented',
    'custom'
  ];
  const STAT_LABELS = {
    corners: 'ESCANTEIOS',
    shots: 'FINALIZAÇÕES',
    shotsOnTarget: 'FINALIZAÇÕES NO GOL',
    possession: 'POSSE DE BOLA',
    fouls: 'FALTAS',
    offsides: 'IMPEDIMENTOS',
    yellowCards: 'CARTÕES AMARELOS',
    saves: 'DEFESAS',
    expectedGoals: 'GOLS ESPERADOS (XG)',
    bigChances: 'GRANDES CHANCES',
    bigChancesScored: 'CHANCES CONVERTIDAS',
    bigChancesMissed: 'CHANCES PERDIDAS',
    shotsOffTarget: 'FINALIZAÇÕES PARA FORA',
    blockedShots: 'FINALIZAÇÕES BLOQUEADAS',
    shotsInsideBox: 'FINALIZAÇÕES NA ÁREA',
    shotsOutsideBox: 'FINALIZAÇÕES FORA DA ÁREA',
    hitWoodwork: 'BOLA NA TRAVE',
    touchesInBox: 'TOQUES NA ÁREA',
    fouledFinalThird: 'FALTAS NO TERÇO FINAL',
    counterAttacks: 'CONTRA-ATAQUES',
    counterAttackShots: 'CHUTES EM CONTRA-ATAQUE',
    counterAttackGoals: 'GOLS DE CONTRA-ATAQUE',
    redCards: 'CARTÕES VERMELHOS',
    freeKicks: 'COBRANÇAS DE FALTA',
    throwIns: 'LATERAIS',
    goalKicks: 'TIROS DE META',
    passes: 'PASSES',
    accuratePasses: 'PASSES CERTOS',
    longBalls: 'BOLAS LONGAS CERTAS',
    crosses: 'CRUZAMENTOS CERTOS',
    throughBalls: 'PASSES EM PROFUNDIDADE',
    finalThirdEntries: 'ENTRADAS NO TERÇO FINAL',
    finalThirdPasses: 'PASSES NO TERÇO FINAL',
    duelsWonPercent: 'DUELOS GANHOS',
    groundDuels: 'DUELOS NO CHÃO',
    aerialDuels: 'DUELOS AÉREOS',
    dribbles: 'DRIBLES CERTOS',
    dispossessed: 'PERDAS DE POSSE',
    tackles: 'DESARMES',
    tacklesWonPercent: 'DESARMES GANHOS',
    interceptions: 'INTERCEPTAÇÕES',
    recoveries: 'RECUPERAÇÕES DE BOLA',
    clearances: 'CORTES',
    errorsLeadToShot: 'ERROS P/ FINALIZAÇÃO',
    errorsLeadToGoal: 'ERROS PARA GOL',
    bigSaves: 'GRANDES DEFESAS',
    diveSaves: 'DEFESAS COM SALTO',
    highClaims: 'SAÍDAS DO GOL',
    punches: 'SOCOS DO GOLEIRO',
    penaltySaves: 'PÊNALTIS DEFENDIDOS',
    goalsPrevented: 'GOLS EVITADOS'
  };
  const STAT_PERCENT_KEYS = ['possession', 'duelsWonPercent', 'tacklesWonPercent'];
  const STAT_DECIMAL_KEYS = ['expectedGoals', 'goalsPrevented'];
  const STAT_GROUPS = {
    overview: [
      'corners', 'shots', 'shotsOnTarget', 'possession', 'fouls', 'offsides', 'yellowCards', 'redCards', 'saves',
      'expectedGoals', 'bigChances', 'passes', 'custom', 'aggregate'
    ],
    attack: [
      'shots', 'shotsOnTarget', 'shotsOffTarget', 'blockedShots', 'shotsInsideBox', 'shotsOutsideBox', 'hitWoodwork',
      'expectedGoals', 'bigChances', 'bigChancesScored', 'bigChancesMissed', 'touchesInBox',
      'fouledFinalThird', 'counterAttacks', 'counterAttackShots', 'counterAttackGoals'
    ],
    passes: [
      'passes', 'accuratePasses', 'longBalls', 'crosses', 'throughBalls',
      'finalThirdEntries', 'finalThirdPasses', 'throwIns', 'goalKicks'
    ],
    defense: [
      'fouls', 'yellowCards', 'redCards', 'freeKicks',
      'duelsWonPercent', 'groundDuels', 'aerialDuels', 'dribbles', 'dispossessed',
      'tackles', 'tacklesWonPercent', 'interceptions', 'recoveries', 'clearances',
      'errorsLeadToShot', 'errorsLeadToGoal'
    ],
    goalkeeping: [
      'saves', 'bigSaves', 'diveSaves', 'highClaims', 'punches', 'penaltySaves', 'goalsPrevented'
    ]
  };

  function formatStatValue(key, value) {
    if (STAT_DECIMAL_KEYS.includes(key)) {
      const num = Math.max(0, Math.min(99.99, Number(value) || 0));
      return num.toFixed(2).replace('.', ',');
    }
    const percent = STAT_PERCENT_KEYS.includes(key);
    const max = percent ? 100 : 999;
    return `${Math.max(0, Math.min(max, Math.round(Number(value) || 0)))}${percent ? '%' : ''}`;
  }

  // Posse: um lado define o outro (somam 100).
  function possessionPair(value) {
    const home = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    return { home, away: 100 - home };
  }

  // Soma dos placares: agregado anterior (Preparar jogo) + placar atual.
  function model3Aggregate(game) {
    const match = game && game.match || {};
    const value = (base, score) => Math.max(0, Math.floor(Number(base) || 0)) + Math.max(0, Math.floor(Number(score) || 0));
    return { home: value(match.aggregateHomeBase, match.scoreHome), away: value(match.aggregateAwayBase, match.scoreAway) };
  }

  function model3StatSnapshot(game, statShow, catalog = null, rowIndex = 0) {
    const key = statShow && statShow.key;
    // Confronto do jogo (copa): IDA → VOLTA → AGREGADO → PÊNALTIS, uma linha por vez (rowIndex em ciclo).
    if (key === 'tie') {
      const K = window.PlacarKnockout;
      const competitionId = game && game.match && game.match.catalogCompetitionId;
      const competition = K && competitionId && ((catalog && catalog.competitions) || []).find(item => item.id === competitionId);
      const strip = competition ? K.tieStripRows(competition, game, catalog) : null;
      if (!strip) return null;
      const row = strip.rows[Math.max(0, Math.floor(Number(rowIndex) || 0)) % strip.rows.length];
      return { key, label: row.label, home: row.home, away: row.away, percent: false, rows: strip.rows.length };
    }
    if (key === 'aggregate') {
      const total = model3Aggregate(game);
      return { key, project: 'soma', label: 'SOMA DOS PLACARES', home: String(total.home), away: String(total.away), percent: false };
    }
    if (!STAT_KEYS.includes(key)) return null;
    const stats = (game && game.stats) || {};
    const item = stats[key] || {};
    const label = key === 'custom' ? String(item.name || '').trim() : STAT_LABELS[key];
    if (!label) return null;
    const percent = STAT_PERCENT_KEYS.includes(key);
    return { key, label: label.toLocaleUpperCase('pt-BR'), home: formatStatValue(key, item.home), away: formatStatValue(key, item.away), percent };
  }

  // GC de cartão do Modelo 3: texto e projeto do pacote por tipo (o segundo amarelo usa o do vermelho).
  const CARD_LABELS = { yellow: 'CARTÃO AMARELO', red: 'CARTÃO VERMELHO', secondYellow: 'SEGUNDO AMARELO' };
  // VAR (o pacote não tem projeto de VAR: usa o GC de cartão). Regras da IFAB de 2026 incluídas
  // (escanteio marcado errado, segundo amarelo, erro de identidade).
  const VAR_KINDS = { check: 'CHECAGEM DO VAR', monitor: 'REVISÃO NO MONITOR' };
  const VAR_MOTIVES = ['POSSÍVEL GOL', 'POSSÍVEL PÊNALTI', 'POSSÍVEL CARTÃO VERMELHO', 'SEGUNDO AMARELO', 'ERRO DE IDENTIDADE', 'ESCANTEIO', 'IMPEDIMENTO'];
  const VAR_DECISIONS = { goalConfirmed: 'GOL CONFIRMADO', goalCancelled: 'GOL ANULADO', penaltyAwarded: 'PÊNALTI MARCADO', penaltyCancelled: 'PÊNALTI CANCELADO', redCard: 'CARTÃO VERMELHO', cardCancelled: 'CARTÃO CANCELADO', identity: 'ERRO DE IDENTIDADE', cornerCorrected: 'ESCANTEIO CORRIGIDO', decisionKept: 'DECISÃO MANTIDA', custom: '' };
  const CARD_PROJECTS = { yellow: 'cartaoAmarelo', red: 'cartaoVermelho', secondYellow: 'cartaoVermelho' };

  function applyCanvasSupersampling(canvas, enabled) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const targetDpr = enabled ? 2 : 1;
    if ((canvas._ssDpr || 1) === targetDpr) return false;
    const baseW = canvas._ssBaseWidth || 1920;
    const baseH = canvas._ssBaseHeight || 1080;
    canvas._ssBaseWidth = baseW;
    canvas._ssBaseHeight = baseH;
    canvas._ssDpr = targetDpr;
    canvas.width = baseW * targetDpr;
    canvas.height = baseH * targetDpr;
    if (canvas.style) {
      canvas.style.width = `${baseW}px`;
      canvas.style.height = `${baseH}px`;
    }
    if (!canvas._ssRawGetTransform) {
      canvas._ssRawGetTransform = ctx.getTransform;
      canvas._ssRawSetTransform = ctx.setTransform;
    }
    const rawGetTransform = canvas._ssRawGetTransform;
    const rawSetTransform = canvas._ssRawSetTransform;
    if (targetDpr === 1) {
      ctx.getTransform = rawGetTransform;
      ctx.setTransform = rawSetTransform;
      delete ctx.resetTransform;
      rawSetTransform.call(ctx, 1, 0, 0, 1, 0, 0);
    } else {
      ctx.getTransform = function () {
        const m = rawGetTransform.call(this);
        if (typeof DOMMatrix !== 'undefined') {
          return new DOMMatrix([m.a / targetDpr, m.b / targetDpr, m.c / targetDpr, m.d / targetDpr, m.e / targetDpr, m.f / targetDpr]);
        }
        return { a: m.a / targetDpr, b: m.b / targetDpr, c: m.c / targetDpr, d: m.d / targetDpr, e: m.e / targetDpr, f: m.f / targetDpr };
      };
      ctx.setTransform = function (a, b, c1, d, e, f) {
        if (arguments.length === 6) {
          return rawSetTransform.call(this, a * targetDpr, b * targetDpr, c1 * targetDpr, d * targetDpr, e * targetDpr, f * targetDpr);
        }
        if (arguments.length === 1 && arguments[0] && typeof arguments[0] === 'object') {
          const m = arguments[0];
          return rawSetTransform.call(this, (m.a != null ? m.a : 1) * targetDpr, (m.b != null ? m.b : 0) * targetDpr, (m.c != null ? m.c : 0) * targetDpr, (m.d != null ? m.d : 1) * targetDpr, (m.e != null ? m.e : 0) * targetDpr, (m.f != null ? m.f : 0) * targetDpr);
        }
        if (arguments.length === 0) {
          return rawSetTransform.call(this, targetDpr, 0, 0, targetDpr, 0, 0);
        }
        return rawSetTransform.apply(this, arguments);
      };
      ctx.resetTransform = function () {
        rawSetTransform.call(this, targetDpr, 0, 0, targetDpr, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return true;
  }

  // Trilha de gol do lado: nenhuma / geral / de outro time / do próprio time; o que faltar cai na trilha padrão do Banco.
  function resolveGoalTrack(game, side, catalog) {
    const teams = game && game.teams && game.teams[side];
    if (!teams) return null;
    const bank = catalog || {};
    const choice = teams.trackChoice || {};
    const file = (name, track) => (track && track.file ? { url: `/trilhas/${track.file}`, name } : null);
    const teamTrack = id => {
      const team = (bank.teams || []).find(item => item.id === id);
      return team && team.goalTrack ? file(team.name || '', team.goalTrack) : null;
    };
    if (choice.mode === 'none') return null;
    let found = null;
    if (choice.mode === 'general') {
      const general = (bank.tracks || []).find(item => item.id === choice.trackId);
      found = general ? file(general.name, general) : null;
    } else if (choice.mode === 'other') found = teamTrack(choice.teamId);
    else found = teamTrack(teams.catalogTeamId);
    if (found) return found;
    const fallback = (bank.tracks || []).find(item => item.id === bank.defaultTrackId);
    return fallback ? file(fallback.name, fallback) : null;
  }

  function geoStripColors(team) {
    const value = team || {};
    const lift = color => { const clean = validHex(color); if (!clean) return ''; const max = Math.max(...[1, 3, 5].map(at => parseInt(clean.slice(at, at + 2), 16))); return max < 28 ? '#363636' : clean; };
    const manual = (Array.isArray(value.stripColors) ? value.stripColors : []).map(lift).filter(Boolean).slice(0, 3);
    return manual.length >= 2 ? manual : [lift(value.primary) || '#363636', lift(value.secondary) || '#363636'];
  }
  // Fundo da faixinha: as cores em partes iguais entre from% e to% (reverse: a de fora fica na ponta direita).
  function geoStripPaint(colors, from = 0, to = 100, reverse = false) {
    const list = reverse ? colors.slice().reverse() : colors.slice();
    if (list.length === 1 && from === 0 && to === 100) return list[0];
    const step = (to - from) / list.length;
    return list.map((color, index) => `${color} ${(from + index * step).toFixed(2)}% ${(from + (index + 1) * step).toFixed(2)}%`).join(', ');
  }

  function shootoutOutcome(game) {
    const match = (game && game.match) || {};
    if (match.period !== 'FINISHED') return null;
    const rounds = Array.isArray(game.penalties && game.penalties.rounds) ? game.penalties.rounds : [];
    const total = side => rounds.reduce((sum, round) => sum + ((round && round[side]) || []).filter(value => value === true).length, 0);
    const home = total('home');
    const away = total('away');
    if (home === away) return null;
    return { home, away, lose: home > away ? 'away' : 'home' };
  }

  // Rodada manual: combina partidas salvas em competition.matches (da rodada escolhida) com edições ao vivo em live.games.
  function resolveManualRound(competition, live, requestedRound = 0, groupId = '__all__') {
    const liveGames = Array.isArray(live && live.games) ? live.games : [];
    const filterGroup = list => (!groupId || groupId === '__all__' ? list : list.filter(g => (g.groupId || 'main') === groupId));
    if (!competition || competition.sofaSeason || !Array.isArray(competition.matches) || !competition.matches.length) {
      return { games: filterGroup(liveGames), round: 0, rounds: [] };
    }
    const allMatches = competition.matches.filter(m => m && m.homeId && m.awayId && m.status !== 'notPlayed');
    const scoped = filterGroup(allMatches);
    if (!scoped.length) return { games: filterGroup(liveGames), round: 0, rounds: [] };
    const rounds = [...new Set(scoped.map(m => Number(m.round) || 1))].sort((a, b) => a - b);
    const wanted = Number(requestedRound) || Number(live && live.selectedRound) || 0;
    const activeRound = wanted === -1 ? -1 : (wanted > 0 && rounds.includes(wanted) ? wanted : (rounds.find(r => scoped.some(m => (Number(m.round) || 1) === r && m.status !== 'finished')) || rounds[rounds.length - 1] || 0));
    const roundMatches = activeRound === -1 ? scoped : scoped.filter(m => (Number(m.round) || 1) === activeRound);
    const usedLive = new Set();
    const merged = roundMatches.map(m => {
      const idx = liveGames.findIndex((g, i) => !usedLive.has(i) && (g.id === m.id || ((g.groupId || 'main') === (m.groupId || 'main') && g.homeId === m.homeId && g.awayId === m.awayId && (!g.round || Number(g.round) === (Number(m.round) || 1)))));
      const over = idx >= 0 ? (usedLive.add(idx), liveGames[idx]) : null;
      const status = over ? (over.status || 'pending') : (m.status === 'finished' ? 'finished' : 'pending');
      return {
        ...m,
        ...(over || {}),
        id: (over && over.id) || m.id,
        groupId: m.groupId || 'main',
        round: Number(m.round) || 1,
        homeScore: over ? (Number(over.homeScore) || 0) : (m.status === 'finished' ? (Number(m.homeScore) || 0) : 0),
        awayScore: over ? (Number(over.awayScore) || 0) : (m.status === 'finished' ? (Number(m.awayScore) || 0) : 0),
        status,
        fromBank: true
      };
    });
    const extras = filterGroup(liveGames.filter((g, i) => !usedLive.has(i) && (activeRound === -1 || !g.round || Number(g.round) === activeRound)));
    return { games: [...merged, ...extras], round: activeRound > 0 ? activeRound : 0, rounds, selectedRound: activeRound };
  }

  window.Placar = {
    resolveManualRound,
    shootoutOutcome, geoStripColors, geoStripPaint,
    resolveGoalTrack,
    CARD_LABELS, CARD_PROJECTS, VAR_KINDS, VAR_MOTIVES, VAR_DECISIONS,
    STAT_KEYS, STAT_LABELS, STAT_PERCENT_KEYS, STAT_DECIMAL_KEYS, STAT_GROUPS, formatStatValue, possessionPair, model3StatSnapshot,
    lineupLines, lineupPitch, benchLayout, fitBenchName, model3LineupSnapshot, shortPlayerName,
    api, assignPath, readPath, fileToDataUrl, clockSeconds, formatClock, clockDisplayMode,
    isTimedPeriod, displayClockSeconds, matchDurations, periodBounds, showPeriodLabel, parseClock, periods, periodLabelFor,
    gameItems, resolveGame, visualItems, resolveVisual, goalEvents, nameRevealStep,
    model3PeriodLabel, model3TeamColors, model3Clock, model3Snapshot, scorerOptions, scorerPhoto, substitutionOptions, model3IntroSnapshot, model3Aggregate,
    colorLuminance, colorContrast, teamContrastColor, setTeamTextRule,
    applyCanvasSupersampling
  };
})();
