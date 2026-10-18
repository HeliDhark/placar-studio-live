'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dgram = require('dgram');
const { exec, spawn } = require('child_process');
const { RemotePanelTunnel } = require('./remote-panel-tunnel');

const root = __dirname;
const publicRoot = path.join(root, 'public');
const dataRoot = process.env.PLACAR_DATA_ROOT ? path.resolve(process.env.PLACAR_DATA_ROOT) : path.join(root, 'data');
const statePath = path.join(dataRoot, 'state.json');
const fontsRoot = path.join(dataRoot, 'fonts');
const fontTypes = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const defaultStatePath = path.join(root, 'data', 'default-state.json');
const pidPath = path.join(dataRoot, 'server.pid');
const port = Math.max(1, Math.min(65535, Number(process.env.PORT) || 4567));
const discoveryPort = Math.max(1, Math.min(65535, Number(process.env.PLACAR_DISCOVERY_PORT) || 4568));
const discoveryMessage = 'PLACAR_STUDIO_DISCOVER_V1';
const pendingPairings = new Map();
const deviceActivity = new Map();
const feederLeases = new Map();
const windowsFeederReports = new Map();
const missingClockReadings = new Map();
const MISSING_CLOCK_READINGS_TO_RESET = 3;
const defaultChatUrl = 'https://botrix.live/widgets/chat/?bid=SVP4I0OtKcIpXTtXgkw1Tw&bots=true&emojis=true&hideCommands=false&hideMessages=true&hideMessagesSeconds=200&widgetSize=20&trovo=false&twitch=false&youtube=false&kick=true&platformIcon=false&theme=carbon&ignoredUsers=&streamTogether=true&cheer=true&pointsReward=false&animation=slideIn&showTimestamp=false&shadowThickness=1';
let discoverySocket = null;
let windowsFeederProcess = null;
let windowsFeederRestartTimer = null;
const remotePanelTunnel = new RemotePanelTunnel({ rootDirectory: root, originPort: port });

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

fs.mkdirSync(dataRoot, { recursive: true });
fs.mkdirSync(fontsRoot, { recursive: true });
if (!fs.existsSync(statePath)) fs.copyFileSync(defaultStatePath, statePath);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

let state;
try { state = readJson(statePath); }
catch { state = readJson(defaultStatePath); }

function atomicWrite() {
  const temporary = `${statePath}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  fs.renameSync(temporary, statePath);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function defaultMatch() {
  return {
    competition: 'CAMPEONATO', competitionLogo: '', catalogCompetitionId: '', period: 'PRE_GAME', scoreHome: 0, scoreAway: 0,
    aggregateEnabled: false, aggregateHomeBase: 0, aggregateAwayBase: 0, additionalTime: 0,
    // Confronto da copa cuja ida já virou a base do agregado (o painel aplica uma vez só).
    aggregateCupTie: '',
    clock: { seconds: 0, running: false, startedAt: null, mode: 'countup', precision: 'seconds', displayMode: 'continuous' }
  };
}

function normalizeClockDisplayMode(clock) {
  return clock && clock.displayMode === 'period' ? 'period' : 'continuous';
}

function defaultTeams() {
  return {
    home: { name: 'TIME DA CASA', abbr: 'CAS', primary: '#e33b2f', secondary: '#111111', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0, source: 'flashscore' },
    away: { name: 'TIME VISITANTE', abbr: 'FOR', primary: '#1769d2', secondary: '#ffffff', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0, source: 'flashscore' }
  };
}

function defaultPenalties() {
  return {
    rounds: [{ id: 'round_1', name: 'Rodada 1', home: [null, null, null, null, null], away: [null, null, null, null, null] }],
    activeRoundId: 'round_1', syncBarColors: false, homeBarColor: '#ffffff', awayBarColor: '#ffffff',
    homeSuccess: '#27ff00', homeMiss: '#ff2d2d', awaySuccess: '#27ff00', awayMiss: '#ff2d2d',
    autoEnter: true, autoExit: true
  };
}

function defaultLineupStarters() {
  return ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW']
    .map(position => ({ number: '', name: '', position }));
}

const lineupSources = ['flashscore', 'catalog', 'manual'];

function defaultLineupTeam() {
  return { source: 'flashscore', formation: '4-3-3', coach: '', coachId: '', coachPhoto: '', catalogTeamId: '', starters: defaultLineupStarters(), bench: [] };
}

function defaultLineups() {
  return {
    sourceMode: 'flashscore', sync: true, lastUpdate: 0, lastStatus: 'Aguardando escalações do Flashscore',
    home: defaultLineupTeam(), away: defaultLineupTeam()
  };
}

function normalizePlayerPosition(value, fallback = '') {
  const normalized = cleanText(value, 30).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (/^(GK|GOL|GOALKEEPER|GOLEIRO)$/.test(normalized)) return 'GK';
  if (/^(DF|DEF|DEFENDER|DEFENSOR|ZAGUEIRO|LATERAL)$/.test(normalized)) return 'DF';
  if (/^(MF|MID|MIDFIELDER|MEIO|MEIA|VOLANTE)$/.test(normalized)) return 'MF';
  if (/^(FW|FWD|FORWARD|ATACANTE|ATAQUE|PONTA)$/.test(normalized)) return 'FW';
  return ['GK', 'DF', 'MF', 'FW'].includes(fallback) ? fallback : '';
}

function normalizeLineupPlayer(source, fallback = {}) {
  const value = safeObject(source) ? source : {};
  return {
    catalogPlayerId: cleanId(value.catalogPlayerId),
    number: cleanText(value.number, 4),
    name: cleanText(value.name, 80),
    position: normalizePlayerPosition(value.position, fallback.position),
    photo: cleanImage(value.photo)
  };
}

function normalizeLineupTeam(source, fallbackSource = 'flashscore') {
  const value = safeObject(source) ? source : {};
  const defaults = defaultLineupTeam();
  const incomingStarters = Array.isArray(value.starters) ? value.starters.slice(0, 11) : [];
  const starters = defaults.starters.map((fallback, index) => normalizeLineupPlayer(incomingStarters[index], fallback));
  const bench = (Array.isArray(value.bench) ? value.bench : []).slice(0, 24).map(player => normalizeLineupPlayer(player));
  return {
    source: lineupSources.includes(value.source) ? value.source : fallbackSource,
    formation: cleanText(value.formation, 20) || defaults.formation,
    coach: cleanText(value.coach, 100),
    coachId: cleanId(value.coachId),
    coachPhoto: cleanImage(value.coachPhoto),
    catalogTeamId: cleanId(value.catalogTeamId),
    starters,
    bench,
    // Substituição: quem saiu e as levas para o Desfazer.
    subbedOff: (Array.isArray(value.subbedOff) ? value.subbedOff : []).slice(-24).map(player => normalizeLineupPlayer(player)),
    subLog: (Array.isArray(value.subLog) ? value.subLog : []).slice(-10).filter(safeObject).map(entry => ({
      pairs: (Array.isArray(entry.pairs) ? entry.pairs : []).filter(safeObject)
        .filter(pair => Number.isInteger(pair.slot) && pair.slot >= 0 && pair.slot <= 10 && Number.isInteger(pair.benchIndex) && pair.benchIndex >= -1 && pair.benchIndex <= 23)
        .slice(0, 5)
        .map(pair => ({ slot: pair.slot, benchIndex: pair.benchIndex, out: normalizeLineupPlayer(pair.out), in: normalizeLineupPlayer(pair.in) }))
    })).filter(entry => entry.pairs.length)
  };
}

// Cada lado tem a própria fonte de escalação. Estados antigos, sem fonte por lado,
// herdam o modo do jogo; sourceMode e sync ficam como resumo derivado.
function normalizeLineups(source) {
  const value = safeObject(source) ? source : {};
  let legacyMode = lineupSources.includes(value.sourceMode)
    ? value.sourceMode : value.sync === false ? 'manual' : 'flashscore';
  if (legacyMode === 'flashscore' && value.sync === false) legacyMode = 'manual';
  if (legacyMode === 'manual' && value.sync === true) legacyMode = 'flashscore';
  const home = normalizeLineupTeam(value.home, legacyMode);
  const away = normalizeLineupTeam(value.away, legacyMode);
  return {
    sourceMode: home.source === away.source ? home.source : 'mixed',
    sync: home.source === 'flashscore' || away.source === 'flashscore',
    lastUpdate: Math.max(0, Math.floor(Number(value.lastUpdate) || 0)),
    lastStatus: cleanText(value.lastStatus, 140) || 'Aguardando escalações do Flashscore',
    home,
    away
  };
}

function defaultCatalog() {
  return {
    version: 1,
    continents: [],
    organizations: [],
    countries: [],
    federations: [],
    competitions: [],
    teams: [],
    players: [],
    coaches: []
  };
}

function cleanId(value) {
  return cleanText(value, 80).toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
}

function cleanImage(value) {
  const image = String(value || '');
  if (!image) return '';
  if (image.length <= 12 * 1024 * 1024 && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(image)) return image;
  if (/^(https?:\/\/|\/)[^\s]{1,2000}$/i.test(image)) return image.slice(0, 2000);
  return '';
}

function uniqueIds(values, maximum = 500) {
  return [...new Set((Array.isArray(values) ? values : []).slice(0, maximum).map(cleanId).filter(Boolean))];
}

// Tabelas (classificação) e IDs nas plataformas no Banco esportivo.
const STANDINGS_TEMPLATES = ['brasileirao', 'champions', 'libertadores', 'liga', 'blank'];
const STANDINGS_TIEBREAKERS = ['wins', 'goalDiff', 'goalsFor', 'fewerAgainst', 'fewerLosses'];
const EXTERNAL_PLATFORMS = ['flashscore', 'sofascore', 'scores365'];
function normalizeExternalIds(source, fallback = {}) {
  const value = safeObject(source) ? source : {};
  return Object.fromEntries(EXTERNAL_PLATFORMS.map(key => [key, cleanText(value[key], 100) || cleanText(fallback[key], 100)]));
}
const tableCount = value => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
function normalizeStandingsFormat(source) {
  const value = safeObject(source) ? source : {};
  const points = safeObject(value.points) ? value.points : {};
  const pointValue = (raw, fallback) => Number.isFinite(Number(raw)) && raw !== '' && raw !== null ? Math.max(0, Math.min(10, Math.round(Number(raw)))) : fallback;
  const tiebreakers = [...new Set((Array.isArray(value.tiebreakers) ? value.tiebreakers : []).filter(key => STANDINGS_TIEBREAKERS.includes(key)))];
  const zones = (Array.isArray(value.zones) ? value.zones : []).filter(safeObject).slice(0, 12).map(zone => {
    const a = Math.max(1, Math.min(64, Math.floor(Number(zone.from) || 1)));
    const b = Math.max(1, Math.min(64, Math.floor(Number(zone.to) || a)));
    return { name: cleanText(zone.name, 40), from: Math.min(a, b), to: Math.max(a, b), color: /^#[0-9a-f]{6}$/i.test(zone.color) ? zone.color : '#888888' };
  });
  const usedGroups = new Set();
  const groups = (Array.isArray(value.groups) ? value.groups : []).filter(safeObject).slice(0, 16).map((group, index) => {
    let id = cleanId(group.id);
    if (!id || id === 'main' || usedGroups.has(id)) id = `grupo_${index + 1}`;
    usedGroups.add(id);
    return { id, name: cleanText(group.name, 40) || `Grupo ${String.fromCharCode(65 + index)}` };
  });
  return { template: STANDINGS_TEMPLATES.includes(value.template) ? value.template : 'blank', points: { win: pointValue(points.win, 3), draw: pointValue(points.draw, 1) }, tiebreakers, zones, groups };
}
function normalizeStandingsTables(source, keys) {
  const value = safeObject(source) ? source : {};
  const tables = {};
  keys.forEach(key => {
    if (!Array.isArray(value[key])) return;
    const seen = new Set();
    tables[key] = value[key].filter(safeObject).slice(0, 64).map(row => ({ teamId: cleanId(row.teamId), w: tableCount(row.w), d: tableCount(row.d), l: tableCount(row.l), gf: tableCount(row.gf), ga: tableCount(row.ga), ...(cleanText(row.guaranteed, 40) ? { guaranteed: cleanText(row.guaranteed, 40) } : {}) }))
      .filter(row => row.teamId && !seen.has(row.teamId) && seen.add(row.teamId));
  });
  return tables;
}
function normalizeManualOrder(source, keys) {
  const value = safeObject(source) ? source : {};
  const order = {};
  keys.forEach(key => { if (Array.isArray(value[key])) order[key] = uniqueIds(value[key], 64); });
  return order;
}
// Mata-mata da copa: fases da fase de início até a final (3º lugar opcional, antes da final) e confrontos.
const KNOCKOUT_PHASES = [['r64', 32], ['r32', 16], ['r16', 8], ['qf', 4], ['sf', 2], ['final', 1]];
const KNOCKOUT_START = ['r64', 'r32', 'r16', 'qf'];
const KNOCKOUT_LEGS = { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 };
function normalizeKnockout(source) {
  const value = safeObject(source) ? source : {};
  const legs = safeObject(value.legs) ? value.legs : {};
  const startPhase = KNOCKOUT_START.includes(value.startPhase) ? value.startPhase : 'r16';
  const thirdPlace = Boolean(value.thirdPlace);
  const knockout = {
    enabled: Boolean(value.enabled), startPhase,
    legs: Object.fromEntries(Object.entries(KNOCKOUT_LEGS).map(([key, fallback]) => [key, [1, 2].includes(Number(legs[key])) ? Number(legs[key]) : fallback])),
    thirdPlace, ties: {}
  };
  if (!knockout.enabled) return knockout;
  const phases = KNOCKOUT_PHASES.slice(KNOCKOUT_PHASES.findIndex(([key]) => key === startPhase));
  if (thirdPlace) phases.splice(phases.length - 1, 0, ['third', 1]);
  const ties = safeObject(value.ties) ? value.ties : {};
  const goals = raw => Math.max(0, Math.min(99, Math.floor(Number(raw))));
  const score = raw => (safeObject(raw) && Number.isFinite(Number(raw.home)) && Number.isFinite(Number(raw.away)) && raw.home !== '' && raw.away !== '' && raw.home !== null && raw.away !== null
    ? { home: goals(raw.home), away: goals(raw.away) } : null);
  phases.forEach(([key, count]) => {
    const list = Array.isArray(ties[key]) ? ties[key] : [];
    knockout.ties[key] = Array.from({ length: count }, (_, index) => {
      const tie = safeObject(list[index]) ? list[index] : {};
      return { id: `${key}_${index + 1}`, homeId: cleanId(tie.homeId), awayId: cleanId(tie.awayId), leg1: score(tie.leg1), leg2: score(tie.leg2), penalties: score(tie.penalties), winnerId: cleanId(tie.winnerId) };
    });
  });
  return knockout;
}
function normalizeRound(source) {
  const value = safeObject(source) ? source : {};
  return {
    games: (Array.isArray(value.games) ? value.games : []).filter(safeObject).slice(0, 40).map((game, index) => ({
      id: cleanId(game.id) || `jogo_${index + 1}`, groupId: cleanId(game.groupId) || 'main', homeId: cleanId(game.homeId), awayId: cleanId(game.awayId),
      homeScore: Math.max(0, Math.min(99, Math.floor(Number(game.homeScore) || 0))), awayScore: Math.max(0, Math.min(99, Math.floor(Number(game.awayScore) || 0))),
      status: ['pending', 'live', 'finished'].includes(game.status) ? game.status : 'pending', fromBroadcast: game.fromBroadcast === true
    })).filter(game => game.homeId && game.awayId && game.homeId !== game.awayId)
  };
}

function normalizeCatalog(source) {
  const value = safeObject(source) ? source : {};
  const normalizeList = (name, maximum, mapper) => {
    const used = new Set();
    return (Array.isArray(value[name]) ? value[name] : []).slice(0, maximum).filter(safeObject).map((item, index) => {
      let id = cleanId(item.id);
      if (!id || used.has(id)) id = `${name.slice(0, -1)}_${index + 1}_${crypto.randomBytes(3).toString('hex')}`;
      used.add(id);
      return mapper(item, id);
    });
  };
  const catalog = defaultCatalog();
  catalog.continents = normalizeList('continents', 32, (item, id) => ({ id, name: cleanText(item.name, 80) }));
  catalog.organizations = normalizeList('organizations', 128, (item, id) => ({
    id, name: cleanText(item.name, 100), kind: item.kind === 'confederation' ? 'confederation' : 'global',
    continentId: cleanId(item.continentId), logo: cleanImage(item.logo)
  }));
  catalog.countries = normalizeList('countries', 320, (item, id) => ({
    id, name: cleanText(item.name, 100), continentId: cleanId(item.continentId),
    confederationIds: uniqueIds(item.confederationIds, 12)
  }));
  catalog.federations = normalizeList('federations', 512, (item, id) => ({
    id, name: cleanText(item.name, 120), countryId: cleanId(item.countryId), logo: cleanImage(item.logo)
  }));
  catalog.competitions = normalizeList('competitions', 1000, (item, id) => ({
    id, name: cleanText(item.name, 120), logo: cleanImage(item.logo),
    organizerType: ['organization', 'federation'].includes(item.organizerType) ? item.organizerType : 'organization',
    organizerId: cleanId(item.organizerId),
    participantType: ['club', 'national', 'both'].includes(item.participantType) ? item.participantType : 'club',
    participantIds: uniqueIds(item.participantIds, 500), guestIds: uniqueIds(item.guestIds, 500),
    // Tabela: formato (modelo, pontos, desempate, faixas, grupos), classificação oficial, ordem manual e rodada.
    ...(() => {
      const format = normalizeStandingsFormat(item.format);
      const keys = ['main', ...format.groups.map(group => group.id)];
      return { format, standings: normalizeStandingsTables(item.standings, keys), manualOrder: normalizeManualOrder(item.manualOrder, keys), round: normalizeRound(item.round), knockout: normalizeKnockout(item.knockout) };
    })(),
    externalIds: normalizeExternalIds(item.externalIds)
  }));
  catalog.teams = normalizeList('teams', 3000, (item, id) => ({
    id, type: item.type === 'national' ? 'national' : 'club', name: cleanText(item.name, 120),
    abbr: cleanText(item.abbr, 8).toUpperCase(), countryId: cleanId(item.countryId), federationId: cleanId(item.federationId),
    category: cleanText(item.category, 40) || 'principal', crest: cleanImage(item.crest),
    sourceProvider: item.sourceProvider === 'flashscore' ? 'flashscore' : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    // IDs nas plataformas; o ID antigo do Flashscore (importação) vale como o do Flashscore.
    externalIds: normalizeExternalIds(item.externalIds, { flashscore: item.sourceProvider === 'flashscore' ? item.externalId : '' }),
    primary: /^#[0-9a-f]{6}$/i.test(item.primary) ? item.primary : '#e33b2f',
    secondary: /^#[0-9a-f]{6}$/i.test(item.secondary) ? item.secondary : '#111111',
    textColor: /^#[0-9a-f]{6}$/i.test(item.textColor) ? item.textColor : '#ffffff',
    formation: cleanText(item.formation, 20) || '4-3-3', playerIds: uniqueIds(item.playerIds, 120),
    defaultStarterIds: uniqueIds(item.defaultStarterIds, 11), coachIds: uniqueIds(item.coachIds, 12)
  }));
  catalog.players = normalizeList('players', 12000, (item, id) => ({
    id, name: cleanText(item.name, 100), nationalityCountryId: cleanId(item.nationalityCountryId),
    sourceProvider: item.sourceProvider === 'flashscore' ? 'flashscore' : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    number: cleanText(item.number, 4), position: normalizePlayerPosition(item.position), photo: cleanImage(item.photo),
    memberships: (Array.isArray(item.memberships) ? item.memberships : []).slice(0, 32).filter(safeObject).map(membership => ({
      teamId: cleanId(membership.teamId), number: cleanText(membership.number, 4),
      position: normalizePlayerPosition(membership.position, normalizePlayerPosition(item.position)), photo: cleanImage(membership.photo)
    })).filter(membership => membership.teamId)
  }));
  catalog.coaches = normalizeList('coaches', 3000, (item, id) => ({
    id, name: cleanText(item.name, 100), nationalityCountryId: cleanId(item.nationalityCountryId),
    sourceProvider: item.sourceProvider === 'flashscore' ? 'flashscore' : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    photo: cleanImage(item.photo), teamIds: uniqueIds(item.teamIds, 32)
  }));
  const continentIds = new Set(catalog.continents.map(item => item.id));
  const organizationIds = new Set(catalog.organizations.map(item => item.id));
  const confederationIds = new Set(catalog.organizations.filter(item => item.kind === 'confederation').map(item => item.id));
  const countryIds = new Set(catalog.countries.map(item => item.id));
  const federationIds = new Set(catalog.federations.map(item => item.id));
  const teamIds = new Set(catalog.teams.map(item => item.id));
  const teamById = new Map(catalog.teams.map(item => [item.id, item]));
  const playerIds = new Set(catalog.players.map(item => item.id));
  const coachIds = new Set(catalog.coaches.map(item => item.id));
  catalog.organizations.forEach(item => { if (!continentIds.has(item.continentId)) item.continentId = ''; });
  catalog.countries.forEach(item => {
    if (!continentIds.has(item.continentId)) item.continentId = '';
    item.confederationIds = item.confederationIds.filter(id => confederationIds.has(id));
  });
  catalog.federations.forEach(item => { if (!countryIds.has(item.countryId)) item.countryId = ''; });
  catalog.players.forEach(item => {
    if (!countryIds.has(item.nationalityCountryId)) item.nationalityCountryId = '';
    const seenTeams = new Set();
    item.memberships = item.memberships.filter(membership => teamIds.has(membership.teamId) && !seenTeams.has(membership.teamId) && seenTeams.add(membership.teamId));
  });
  catalog.coaches.forEach(item => {
    if (!countryIds.has(item.nationalityCountryId)) item.nationalityCountryId = '';
    item.teamIds = item.teamIds.filter(id => teamIds.has(id));
  });
  const membershipRoster = new Map();
  catalog.players.forEach(player => player.memberships.forEach(link => {
    if (!membershipRoster.has(link.teamId)) membershipRoster.set(link.teamId, []);
    membershipRoster.get(link.teamId).push(player.id);
  }));
  catalog.teams.forEach(item => {
    if (!countryIds.has(item.countryId)) item.countryId = '';
    const federation = catalog.federations.find(value => value.id === item.federationId);
    if (!federation || (item.countryId && federation.countryId !== item.countryId)) item.federationId = '';
    item.playerIds = item.playerIds.filter(id => playerIds.has(id));
    const rosterIds = new Set([...item.playerIds, ...(membershipRoster.get(item.id) || [])]);
    item.defaultStarterIds = item.defaultStarterIds.filter(id => rosterIds.has(id)).slice(0, 11);
    item.coachIds = item.coachIds.filter(id => coachIds.has(id));
  });
  catalog.competitions.forEach(item => {
    const organizerExists = item.organizerType === 'federation' ? federationIds.has(item.organizerId) : organizationIds.has(item.organizerId);
    if (!organizerExists) item.organizerId = '';
    const accepts = team => team && (item.participantType === 'both' || team.type === item.participantType);
    item.participantIds = item.participantIds.filter(id => accepts(teamById.get(id)));
    const participantIds = new Set(item.participantIds);
    item.guestIds = item.guestIds.filter(id => accepts(teamById.get(id)) && !participantIds.has(id));
    // Tabela: só times que existem no Banco.
    Object.keys(item.standings).forEach(key => { item.standings[key] = item.standings[key].filter(row => teamIds.has(row.teamId)); });
    Object.keys(item.manualOrder).forEach(key => { item.manualOrder[key] = item.manualOrder[key].filter(id => teamIds.has(id)); });
    item.round.games = item.round.games.filter(game => teamIds.has(game.homeId) && teamIds.has(game.awayId));
    Object.values(item.knockout.ties).forEach(list => list.forEach(tie => ['homeId', 'awayId', 'winnerId'].forEach(key => { if (!teamIds.has(tie[key])) tie[key] = ''; })));
  });
  return catalog;
}

function defaultFlashscore() {
  return {
    enabled: true, url: '', lastUpdate: 0, lastPage: '', lastStatus: 'Selecione o link do jogo',
    urlRevision: 0, urlUpdatedAt: 0, urlUpdatedBy: '', feederMode: 'auto', feederDeviceId: '',
    penaltyShootoutDetected: false, penaltyScoreHome: 0, penaltyScoreAway: 0,
    seenGoalKeys: [], seenSubKeys: [], initialSubsSynced: false, initialGoalsSynced: false, lastScorer: null,
    sync: {
      teams: true, abbreviations: false, crests: true, competition: false, score: true, redCards: true, clock: true, period: true,
      additionalTime: true, homeTeam: true, awayTeam: true, scorerAuto: true, subAuto: true
    }
  };
}

function defaultRemote() {
  return { enabled: false, name: 'Placar Studio Live', devices: [] };
}

function defaultWindowsFeeder() {
  return { enabled: false, autoStart: true, maxConcurrent: 6 };
}

// Acréscimo: minutos inteiros de 0 a 99.
function normalizeMatchTimes(match) {
  match.additionalTime = Math.max(0, Math.min(99, Math.floor(Number(match.additionalTime) || 0)));
  // Apresentação dos times (Modelo 3): estádio, cidade e rodada/fase digitados por jogo.
  match.stadium = cleanText(match.stadium, 60);
  match.city = cleanText(match.city, 60);
  match.round = cleanText(match.round, 60);
  return match;
}

// Estatísticas do jogo (Modelo 3): par casa/visitante por estatística; posse em %, personalizada com nome.
const STAT_KEYS = ['corners', 'shots', 'shotsOnTarget', 'possession', 'fouls', 'offsides', 'yellowCards', 'saves'];
function normalizeStats(source) {
  const value = safeObject(source) ? source : {};
  const count = (number, max) => Math.max(0, Math.min(max, Math.round(Number(number) || 0)));
  const pair = (item, max) => ({ home: count(safeObject(item) ? item.home : 0, max), away: count(safeObject(item) ? item.away : 0, max) });
  const stats = {};
  STAT_KEYS.forEach(key => { stats[key] = pair(value[key], key === 'possession' ? 100 : 999); });
  const custom = safeObject(value.custom) ? value.custom : {};
  stats.custom = { name: cleanText(custom.name, 24), ...pair(custom, 999) };
  return stats;
}

function newGame(id, name, source = {}) {
  return {
    id,
    name,
    match: normalizeMatchTimes(deepMerge(defaultMatch(), clone(source.match || {}))),
    teams: deepMerge(defaultTeams(), clone(source.teams || {})),
    penalties: deepMerge(defaultPenalties(), clone(source.penalties || {})),
    lineups: normalizeLineups(source.lineups),
    stats: normalizeStats(source.stats),
    flashscore: deepMerge(defaultFlashscore(), clone(source.flashscore || {}))
  };
}

function defaultVisualModule(template = 'standard', source = {}) {
  const appearance = {
    brightness: 1.15, contrast: 1.05, saturation: 1.05, animationSpeed: 1,
    fontFamily: 'Anton', fontSharpness: 'smooth', competitionFontSize: 40,
    teamFontSize: 174, scoreFontSize: 174, clockFontSize: 86
  };
  if (template === 'tv') {
    // Modelo 3 (TV): x/y deslocam o gráfico inteiro; a escala parte do canto do placar.
    const value = deepMerge({ ...appearance, enabled: true, template, gameId: 'game_1', x: 0, y: 0, scale: 1, openOnEnter: false, textFont: '', numberFont: '', clockFont: '' }, clone(source || {}));
    const finite = (number, fallback) => Number.isFinite(Number(number)) ? Number(number) : fallback;
    value.x = finite(value.x, 0);
    value.y = finite(value.y, 0);
    value.scale = Math.min(4, Math.max(.1, finite(value.scale, 1)));
    value.openOnEnter = value.openOnEnter === true;
    value.textFont = safeFontName(value.textFont);
    value.numberFont = safeFontName(value.numberFont);
    value.clockFont = safeFontName(value.clockFont);
    return value;
  }
  const defaults = template === 'simplified'
    ? { ...appearance, enabled: true, template, gameId: 'game_1', x: 1072, y: 183, scale: 1, width: 1040, penaltyX: 960, penaltyY: 262, penaltyScale: 1 }
    : { ...appearance, enabled: true, template, gameId: 'game_1', x: 960, y: 36, scale: .55, width: 1460, penaltyX: 960, penaltyY: 262, penaltyScale: 1 };
  return deepMerge(defaults, clone(source || {}));
}

// Só nomes-base de arquivos de fonte; qualquer caminho vira ''.
function safeFontName(value) {
  const name = String(value || '');
  return /^[^\\/:*?"<>|]{1,120}$/.test(name) && !name.includes('..') && fontTypes[path.extname(name).toLowerCase()] ? name : '';
}

function defaultLineupModule(source = {}) {
  return deepMerge({
    enabled: false, gameId: 'game_1', mode: 'home', x: 960, y: 58, scale: .9,
    presentation: 'board', playId: 0, showBench: true, showCoach: true, auto: true, advanceId: 0
  }, clone(source || {}));
}

function defaultBackgroundModule(source = {}) {
  const defaults = {
    enabled: false,
    gameId: 'game_1',
    followScoreboardGame: true,
    image: 'assets/background-default.png',
    imageFit: 'cover',
    brightness: 1,
    showBars: true,
    useTeamColors: true,
    homeColor: '#ef0800',
    awayColor: '#2000c7',
    barTextColor: '#ffffff',
    barHeight: 60,
    barTextSize: 46,
    barGap: 58,
    showChat: true,
    chatUrl: defaultChatUrl,
    chatX: 1146,
    chatY: 504,
    chatWidth: 746,
    chatHeight: 480,
    chatScale: 1,
    chatOpacity: 1,
    chatTitle: 'CHAT',
    showChatTitle: true,
    chatFrameColor: '#000000',
    chatSurfaceColor: '#ffffff',
    chatTextColor: '#ffffff',
    chatRadius: 17,
    chatPadding: 18
  };
  const value = deepMerge(defaults, clone(source || {}));
  const bounded = (number, minimum, maximum, fallback) => {
    const parsed = Number(number);
    return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
  };
  const color = (candidate, fallback) => /^#[0-9a-f]{6}$/i.test(candidate) ? candidate : fallback;
  value.enabled = value.enabled === true;
  value.followScoreboardGame = value.followScoreboardGame !== false;
  value.image = cleanImage(value.image) || defaults.image;
  value.imageFit = ['cover', 'contain', 'stretch'].includes(value.imageFit) ? value.imageFit : defaults.imageFit;
  value.brightness = bounded(value.brightness, .25, 2, defaults.brightness);
  value.showBars = value.showBars !== false;
  value.useTeamColors = value.useTeamColors !== false;
  value.homeColor = color(value.homeColor, defaults.homeColor);
  value.awayColor = color(value.awayColor, defaults.awayColor);
  value.barTextColor = color(value.barTextColor, defaults.barTextColor);
  value.barHeight = bounded(value.barHeight, 32, 180, defaults.barHeight);
  value.barTextSize = bounded(value.barTextSize, 18, 96, defaults.barTextSize);
  value.barGap = bounded(value.barGap, 10, 180, defaults.barGap);
  value.showChat = value.showChat !== false;
  value.chatUrl = cleanText(value.chatUrl, 4000) || defaults.chatUrl;
  value.chatX = bounded(value.chatX, -1920, 3840, defaults.chatX);
  value.chatY = bounded(value.chatY, -1080, 2160, defaults.chatY);
  value.chatWidth = bounded(value.chatWidth, 240, 1920, defaults.chatWidth);
  value.chatHeight = bounded(value.chatHeight, 160, 1080, defaults.chatHeight);
  value.chatScale = bounded(value.chatScale, .5, 2, defaults.chatScale);
  value.chatOpacity = bounded(value.chatOpacity, .1, 1, defaults.chatOpacity);
  value.chatTitle = cleanText(value.chatTitle, 40) || defaults.chatTitle;
  value.showChatTitle = value.showChatTitle !== false;
  value.chatFrameColor = color(value.chatFrameColor, defaults.chatFrameColor);
  value.chatSurfaceColor = color(value.chatSurfaceColor, defaults.chatSurfaceColor);
  value.chatTextColor = color(value.chatTextColor, defaults.chatTextColor);
  value.chatRadius = bounded(value.chatRadius, 0, 80, defaults.chatRadius);
  value.chatPadding = bounded(value.chatPadding, 0, 50, defaults.chatPadding);
  return value;
}

function gameItems(value = state) {
  return value && value.games && Array.isArray(value.games.items) ? value.games.items : [];
}

function primaryGame(value = state) {
  return gameItems(value)[0] || null;
}

function syncLegacyPrimary(value = state) {
  const game = primaryGame(value);
  if (!game) return;
  value.match = game.match;
  value.teams = game.teams;
  value.penalties = game.penalties;
  value.lineups = game.lineups;
  value.flashscore = game.flashscore;
}

const dataSources = ['flashscore', 'catalog', 'manual'];

// Os padrões do newGame mascaram campos ausentes, por isso a migração lê o objeto original.
function migrateSourceFields(game, original) {
  const rawSync = safeObject(original.flashscore) && safeObject(original.flashscore.sync) ? original.flashscore.sync : {};
  const sync = game.flashscore.sync;
  sync.homeTeam = typeof rawSync.homeTeam === 'boolean' ? rawSync.homeTeam : rawSync.teams !== false;
  sync.awayTeam = typeof rawSync.awayTeam === 'boolean' ? rawSync.awayTeam : rawSync.teams !== false;
  sync.additionalTime = typeof rawSync.additionalTime === 'boolean' ? rawSync.additionalTime : rawSync.clock !== false;
  sync.scorerAuto = typeof rawSync.scorerAuto === 'boolean' ? rawSync.scorerAuto : true;
  sync.subAuto = typeof rawSync.subAuto === 'boolean' ? rawSync.subAuto : true;
  game.flashscore.seenGoalKeys = Array.isArray(game.flashscore.seenGoalKeys)
    ? game.flashscore.seenGoalKeys.slice(-60).map(item => cleanText(item, 160)).filter(Boolean)
    : [];
  game.flashscore.seenSubKeys = Array.isArray(game.flashscore.seenSubKeys)
    ? game.flashscore.seenSubKeys.slice(-60).map(item => cleanText(item, 160)).filter(Boolean)
    : [];
  game.flashscore.initialSubsSynced = Boolean(game.flashscore.initialSubsSynced);
  game.flashscore.initialGoalsSynced = Boolean(game.flashscore.initialGoalsSynced);
  const rawScorer = safeObject(game.flashscore.lastScorer) ? game.flashscore.lastScorer : null;
  game.flashscore.lastScorer = rawScorer && rawScorer.name ? {
    side: rawScorer.side === 'away' ? 'away' : 'home',
    catalogPlayerId: cleanId(rawScorer.catalogPlayerId),
    number: cleanText(rawScorer.number, 4),
    name: cleanText(rawScorer.name, 80),
    minute: cleanText(rawScorer.minute, 20)
  } : null;
  const rawTeams = safeObject(original.teams) ? original.teams : {};
  for (const side of ['home', 'away']) {
    const raw = safeObject(rawTeams[side]) ? rawTeams[side] : {};
    game.teams[side].source = dataSources.includes(raw.source) ? raw.source
      : game.teams[side].catalogTeamId ? 'catalog' : sync[`${side}Team`] ? 'flashscore' : 'manual';
  }
  const rawMatch = safeObject(original.match) ? original.match : {};
  game.match.competitionSource = dataSources.includes(rawMatch.competitionSource) ? rawMatch.competitionSource
    : game.match.catalogCompetitionId ? 'catalog' : sync.competition ? 'flashscore' : 'manual';
}

function migrateState(value) {
  if (!safeObject(value)) return false;
  let changed = false;
  if (Number(value.version) < 2) {
    if (value.visual && Number(value.visual.scale) === 0.35) value.visual.scale = 0.55;
    value.version = 2;
    changed = true;
  }
  if (!safeObject(value.visual)) value.visual = {};
  if (!['normal', 'smooth', 'strong'].includes(value.visual.fontSharpness)) {
    value.visual.fontSharpness = 'smooth';
    changed = true;
  }
  if (Number(value.version) < 3) {
    value.version = 3;
    changed = true;
  }
  if (!safeObject(value.flashscore)) {
    value.flashscore = {};
    changed = true;
  }
  if (!safeObject(value.flashscore.sync)) {
    value.flashscore.sync = {};
    changed = true;
  }
  if (typeof value.flashscore.sync.redCards !== 'boolean') {
    value.flashscore.sync.redCards = true;
    changed = true;
  }
  if (Number(value.version) < 4) {
    value.version = 4;
    changed = true;
  }
  const legacy = { match: value.match, teams: value.teams, penalties: value.penalties, lineups: value.lineups, flashscore: value.flashscore };
  if (!safeObject(value.games)) {
    value.games = { activeId: 'game_1', items: [] };
    changed = true;
  }
  if (!Array.isArray(value.games.items)) {
    value.games.items = [];
    changed = true;
  }
  const sourceGames = value.games.items.filter(safeObject);
  if (!sourceGames.length) {
    sourceGames.push(
      { id: 'game_1', name: 'Jogo 1', ...legacy },
      { id: 'game_2', name: 'Jogo 2' },
      { id: 'game_3', name: 'Jogo 3' }
    );
    changed = true;
  }
  const usedGameIds = new Set();
  const normalizedGames = sourceGames.slice(0, 64).map((existing, index) => {
    let id = cleanText(existing.id, 50).toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (!id || usedGameIds.has(id)) id = `game_${index + 1}_${crypto.randomBytes(3).toString('hex')}`;
    usedGameIds.add(id);
    const normalized = newGame(id, cleanText(existing.name, 60) || `Jogo ${index + 1}`, existing);
    normalized.match.clock.displayMode = normalizeClockDisplayMode(normalized.match.clock);
    normalized.flashscore.urlRevision = Math.max(0, Math.floor(Number(normalized.flashscore.urlRevision) || 0));
    normalized.flashscore.urlUpdatedAt = Math.max(0, Math.floor(Number(normalized.flashscore.urlUpdatedAt) || 0));
    normalized.flashscore.urlUpdatedBy = cleanText(normalized.flashscore.urlUpdatedBy, 120);
    normalized.flashscore.feederMode = ['auto', 'windows', 'device', 'off'].includes(normalized.flashscore.feederMode)
      ? normalized.flashscore.feederMode : 'auto';
    normalized.flashscore.feederDeviceId = cleanText(normalized.flashscore.feederDeviceId, 120);
    migrateSourceFields(normalized, existing);
    return normalized;
  });
  if (JSON.stringify(value.games.items) !== JSON.stringify(normalizedGames)) changed = true;
  value.games.items = normalizedGames;
  if (!normalizedGames.some(game => game.id === value.games.activeId)) {
    value.games.activeId = normalizedGames[0].id;
    changed = true;
  }

  if (!safeObject(value.visuals)) {
    const legacyVisual = safeObject(value.visual) ? value.visual : {};
    value.visuals = {
      activeId: 'visual_1',
      items: [
        { id: 'visual_1', name: 'Cena 1', modules: { scoreboard: defaultVisualModule('standard', legacyVisual), background: defaultBackgroundModule() } },
        { id: 'visual_2', name: 'Cena 2', modules: { scoreboard: defaultVisualModule('simplified'), background: defaultBackgroundModule() } }
      ]
    };
    changed = true;
  }
  if (!Array.isArray(value.visuals.items) || !value.visuals.items.length) {
    value.visuals.items = [{ id: 'visual_1', name: 'Cena 1', modules: { scoreboard: defaultVisualModule('standard', value.visual || {}), background: defaultBackgroundModule() } }];
    changed = true;
  }
  value.visuals.items = value.visuals.items.filter(safeObject).map((visual, index) => {
    const id = cleanText(visual.id, 50) || `visual_${index + 1}`;
    let name = cleanText(visual.name, 60) || `Cena ${index + 1}`;
    if (name === 'Visual 1 — Padrão') name = 'Cena 1';
    if (name === 'Visual 2 — Simplificado') name = 'Cena 2';
    // Nomes padrão antigos ("Visual N") seguem a nomenclatura única; nomes personalizados não mudam.
    name = name.replace(/^Visual (\d+)$/, 'Cena $1');
    const modules = safeObject(visual.modules) ? visual.modules : {};
    const scoreboard = safeObject(modules.scoreboard) ? modules.scoreboard : {};
    const template = ['simplified', 'tv'].includes(scoreboard.template) ? scoreboard.template : 'standard';
    const normalizedScoreboard = defaultVisualModule(template, scoreboard);
    normalizedScoreboard.template = template;
    if (!normalizedGames.some(game => game.id === normalizedScoreboard.gameId)) normalizedScoreboard.gameId = normalizedGames[0].id;
    const normalizedLineup = defaultLineupModule(safeObject(modules.lineup) ? modules.lineup : {});
    normalizedLineup.enabled = normalizedLineup.enabled === true;
    normalizedLineup.mode = ['home', 'away', 'both'].includes(normalizedLineup.mode) ? normalizedLineup.mode : 'home';
    normalizedLineup.presentation = ['sequence', 'board', 'starters', 'bench'].includes(normalizedLineup.presentation)
      ? normalizedLineup.presentation : 'board';
    normalizedLineup.playId = Math.max(0, Math.floor(Number(normalizedLineup.playId) || 0));
    normalizedLineup.showBench = normalizedLineup.showBench !== false;
    normalizedLineup.showCoach = normalizedLineup.showCoach !== false;
    // Escalação do Modelo 3: automático (padrão) ou manual, e o pedido de Avançar do painel.
    normalizedLineup.auto = normalizedLineup.auto !== false;
    normalizedLineup.advanceId = Math.max(0, Math.floor(Number(normalizedLineup.advanceId) || 0));
    if (!normalizedGames.some(game => game.id === normalizedLineup.gameId)) normalizedLineup.gameId = normalizedGames[0].id;
    const normalizedBackground = defaultBackgroundModule(safeObject(modules.background) ? modules.background : {});
    if (!normalizedGames.some(game => game.id === normalizedBackground.gameId)) normalizedBackground.gameId = normalizedGames[0].id;
    return { ...visual, id, name, modules: { ...modules, scoreboard: normalizedScoreboard, lineup: normalizedLineup, background: normalizedBackground } };
  });
  if (!value.visuals.items.some(visual => visual.id === value.visuals.activeId)) {
    value.visuals.activeId = value.visuals.items[0].id;
    changed = true;
  }
  if (!value.visuals.items.some(visual => visual.id === value.visuals.mainId)) {
    value.visuals.mainId = value.visuals.activeId;
    changed = true;
  }
  if (!safeObject(value.visual)) value.visual = {};
  if (typeof value.visual.scoreboardVisible !== 'boolean') value.visual.scoreboardVisible = true;
  // Nome no placar: pedido do painel (id novo a cada toque) e por quantos segundos o nome fica.
  const reveal = safeObject(value.visual.nameReveal) ? value.visual.nameReveal : {};
  value.visual.nameReveal = {
    id: Math.max(0, Math.floor(Number(reveal.id) || 0)),
    sides: ['home', 'away'].filter(side => Array.isArray(reveal.sides) && reveal.sides.includes(side)),
    locked: reveal.locked === true
  };
  // Estatística (Modelo 3): qual mostrar, por quanto tempo (1–120 s; vazio → 7) ou fixa, e se está ativa.
  const stat = safeObject(value.visual.statShow) ? value.visual.statShow : {};
  const statSeconds = Math.round(Number(stat.seconds) || 0);
  value.visual.statShow = {
    key: [...STAT_KEYS, 'custom', 'aggregate', 'tie'].includes(stat.key) ? stat.key : 'corners',
    id: Math.max(0, Math.floor(Number(stat.id) || 0)),
    seconds: statSeconds > 0 ? Math.min(120, statSeconds) : 7,
    fixed: stat.fixed === true,
    active: stat.active === true
  };
  // Tabelas (Modelo 3): competição, grupo, mini/completa, recorte, tempo ou fixa.
  const table = safeObject(value.visual.tableShow) ? value.visual.tableShow : {};
  const tableSeconds = Math.round(Number(table.seconds) || 0);
  value.visual.tableShow = {
    id: Math.max(0, Math.floor(Number(table.id) || 0)),
    action: table.action === 'show' ? 'show' : 'hide',
    competitionId: cleanId(table.competitionId),
    groupId: cleanId(table.groupId),
    kind: table.kind === 'full' ? 'full' : 'mini',
    mode: ['page', 'top', 'match', 'teams', 'all'].includes(table.mode) ? table.mode : 'page',
    page: Math.max(1, Math.min(10, Math.floor(Number(table.page) || 1))),
    top: Math.max(1, Math.min(20, Math.floor(Number(table.top) || 4))),
    teamIds: uniqueIds(table.teamIds, 20),
    seconds: tableSeconds ? Math.max(1, Math.min(120, tableSeconds)) : 8,
    fixed: Boolean(table.fixed),
    live: Boolean(table.live)
  };
  // Copa (Modelo 3): chave ou confrontos de uma fase (todos ou os escolhidos), tempo ou fixa.
  const cup = safeObject(value.visual.cupShow) ? value.visual.cupShow : {};
  const cupSeconds = Math.round(Number(cup.seconds) || 0);
  value.visual.cupShow = {
    id: Math.max(0, Math.floor(Number(cup.id) || 0)),
    action: cup.action === 'show' ? 'show' : 'hide',
    competitionId: cleanId(cup.competitionId),
    kind: cup.kind === 'phase' ? 'phase' : 'bracket',
    phase: ['r64', 'r32', 'r16', 'qf', 'sf', 'final', 'third'].includes(cup.phase) ? cup.phase : '',
    tieIds: uniqueIds(cup.tieIds, 32),
    seconds: cupSeconds ? Math.max(1, Math.min(120, cupSeconds)) : 10,
    fixed: Boolean(cup.fixed)
  };
  // Classificação ao vivo: jogos da rodada por competição (estado ao vivo, fora do Banco) e aviso automático.
  const rounds = safeObject(value.visual.liveRounds) ? value.visual.liveRounds : {};
  value.visual.liveRounds = Object.fromEntries(Object.entries(rounds).filter(([id, round]) => cleanId(id) && safeObject(round)).slice(0, 30)
    .map(([id, round]) => [cleanId(id), { games: normalizeRound(round).games.map(({ fromBroadcast, ...game }) => game), closedGameId: cleanId(round.closedGameId) }]));
  const auto = safeObject(value.visual.tableAuto) ? value.visual.tableAuto : {};
  value.visual.tableAuto = {
    enabled: Boolean(auto.enabled), competitionId: cleanId(auto.competitionId), groupId: cleanId(auto.groupId),
    seconds: Math.max(1, Math.min(60, Math.round(Number(auto.seconds) || 6)))
  };
  // Apresentação dos times (Modelo 3): mostrar (pelo tempo ou fixa) ou retirar.
  const intro = safeObject(value.visual.introShow) ? value.visual.introShow : {};
  const introSeconds = Math.round(Number(intro.seconds) || 0);
  value.visual.introShow = {
    id: Math.max(0, Math.floor(Number(intro.id) || 0)),
    action: intro.action === 'show' ? 'show' : 'hide',
    seconds: introSeconds ? Math.max(1, Math.min(120, introSeconds)) : 8,
    fixed: Boolean(intro.fixed)
  };
  // VAR (Modelo 3): checagem, decisão ou retirar; lado opcional e jogador para os casos de cartão.
  const varRequest = safeObject(value.visual.varShow) ? value.visual.varShow : {};
  const varDecisions = ['goalConfirmed', 'goalCancelled', 'penaltyAwarded', 'penaltyCancelled', 'redCard', 'cardCancelled', 'identity', 'cornerCorrected', 'decisionKept', 'custom'];
  value.visual.varShow = {
    id: Math.max(0, Math.floor(Number(varRequest.id) || 0)),
    phase: ['check', 'decision', 'clear'].includes(varRequest.phase) ? varRequest.phase : 'clear',
    side: ['home', 'away'].includes(varRequest.side) ? varRequest.side : '',
    kind: varRequest.kind === 'monitor' ? 'monitor' : 'check',
    motive: cleanText(varRequest.motive, 40),
    decision: varDecisions.includes(varRequest.decision) ? varRequest.decision : 'decisionKept',
    decisionText: cleanText(varRequest.decisionText, 40),
    cardType: ['yellow', 'red', 'secondYellow'].includes(varRequest.cardType) ? varRequest.cardType : 'yellow',
    catalogPlayerId: cleanId(varRequest.catalogPlayerId),
    number: cleanText(varRequest.number, 4),
    name: cleanText(varRequest.name, 80)
  };
  // Substituição (Modelo 3): lado e até 5 pares (sai/entra); suporta levas simultâneas em events.
  const sub = safeObject(value.visual.subShow) ? value.visual.subShow : {};
  const normalizedSubPairs = (Array.isArray(sub.pairs) ? sub.pairs : []).filter(safeObject).slice(0, 5).map(pair => ({
    outNumber: cleanText(pair.outNumber, 4), outName: cleanText(pair.outName, 80),
    inNumber: cleanText(pair.inNumber, 4), inName: cleanText(pair.inName, 80)
  }));
  const rawSubEvents = (Array.isArray(sub.events) ? sub.events : []).filter(safeObject).slice(0, 10).map(event => ({
    side: event.side === 'away' ? 'away' : 'home',
    pairs: (Array.isArray(event.pairs) ? event.pairs : []).filter(safeObject).slice(0, 5).map(pair => ({
      outNumber: cleanText(pair.outNumber, 4), outName: cleanText(pair.outName, 80),
      inNumber: cleanText(pair.inNumber, 4), inName: cleanText(pair.inName, 80)
    }))
  }));
  const normalizedSubEvents = rawSubEvents.length > 0
    ? rawSubEvents
    : (normalizedSubPairs.length > 0 ? [{ side: sub.side === 'away' ? 'away' : 'home', pairs: normalizedSubPairs }] : []);
  value.visual.subShow = {
    id: Math.max(0, Math.floor(Number(sub.id) || 0)),
    side: sub.side === 'away' ? 'away' : 'home',
    pairs: normalizedSubPairs,
    events: normalizedSubEvents
  };
  // GC de cartão (Modelo 3): lado, tipo (amarelo, vermelho, segundo amarelo) e jogador.
  const card = safeObject(value.visual.cardShow) ? value.visual.cardShow : {};
  value.visual.cardShow = {
    id: Math.max(0, Math.floor(Number(card.id) || 0)),
    side: card.side === 'away' ? 'away' : 'home',
    type: ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow',
    catalogPlayerId: cleanId(card.catalogPlayerId),
    number: cleanText(card.number, 4),
    name: cleanText(card.name, 80)
  };
  // Autor do gol (Modelo 3): pedido do painel com o lado e o jogador; a foto o overlay busca na escalação/Banco.
  const scorer = safeObject(value.visual.scorerShow) ? value.visual.scorerShow : {};
  value.visual.scorerShow = {
    id: Math.max(0, Math.floor(Number(scorer.id) || 0)),
    side: scorer.side === 'away' ? 'away' : 'home',
    catalogPlayerId: cleanId(scorer.catalogPlayerId),
    number: cleanText(scorer.number, 4),
    name: cleanText(scorer.name, 80),
    // Gol com autor: o mesmo pedido soma o gol e toca o gol já com o jogador.
    withGoal: Boolean(scorer.withGoal)
  };
  const revealSeconds = Number(value.visual.nameRevealSeconds);
  value.visual.nameRevealSeconds = Number.isFinite(revealSeconds) ? Math.min(30, Math.max(2, Math.round(revealSeconds))) : 6;
  if (!safeObject(value.remote)) {
    value.remote = defaultRemote();
    changed = true;
  }
  const normalizedRemote = deepMerge(defaultRemote(), clone(value.remote));
  normalizedRemote.enabled = normalizedRemote.enabled === true;
  normalizedRemote.name = cleanText(normalizedRemote.name, 80) || 'Placar Studio Live';
  normalizedRemote.devices = Array.isArray(normalizedRemote.devices)
    ? normalizedRemote.devices.filter(safeObject).map(device => ({
      id: cleanText(device.id, 120),
      name: cleanText(device.name, 80) || 'Dispositivo remoto',
      platform: cleanText(device.platform, 40) || 'Desconhecido',
      tokenHash: cleanText(device.tokenHash, 128),
      approvedAt: Math.max(0, Number(device.approvedAt) || 0)
    })).filter(device => device.id && /^[a-f0-9]{64}$/i.test(device.tokenHash))
    : [];
  if (JSON.stringify(value.remote) !== JSON.stringify(normalizedRemote)) changed = true;
  value.remote = normalizedRemote;
  const normalizedWindowsFeeder = deepMerge(defaultWindowsFeeder(), clone(value.windowsFeeder || {}));
  normalizedWindowsFeeder.enabled = normalizedWindowsFeeder.enabled === true;
  normalizedWindowsFeeder.autoStart = normalizedWindowsFeeder.autoStart !== false;
  normalizedWindowsFeeder.maxConcurrent = Math.max(1, Math.min(24, Math.floor(Number(normalizedWindowsFeeder.maxConcurrent) || 6)));
  if (JSON.stringify(value.windowsFeeder || {}) !== JSON.stringify(normalizedWindowsFeeder)) changed = true;
  value.windowsFeeder = normalizedWindowsFeeder;
  const normalizedCatalog = normalizeCatalog(value.catalog);
  if (JSON.stringify(value.catalog || {}) !== JSON.stringify(normalizedCatalog)) changed = true;
  value.catalog = normalizedCatalog;
  if (Number(value.version) < 15) changed = true;
  value.version = 15;
  syncLegacyPrimary(value);
  return changed;
}

if (migrateState(state)) atomicWrite();

function headers(extra = {}) {
  return {
    'Cache-Control': 'no-store, max-age=0',
    ...extra
  };
}

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]'].flatMap(host => port === 80 ? [host, `${host}:80`] : [`${host}:${port}`]));
const localOrigins = new Set([...localHosts].map(host => `http://${host}`));
const extensionPaths = new Set(['/api/flashscore', '/api/games']);

function allowCors(res, origin) {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (origin !== '*') res.setHeader('Vary', 'Origin');
}

// Pedidos locais só são aceitos com Host local (bloqueia DNS rebinding) e sem Origin de outro site.
// A extensão do navegador pode usar apenas as rotas de alimentação.
function localAccess(req, pathname) {
  if (!localHosts.has(String(req.headers.host || '').toLowerCase())) return null;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (!origin || localOrigins.has(origin)) return { cors: '' };
  if (extensionPaths.has(pathname) && /^(chrome-)?extension:\/\/[a-p]{32}$/.test(origin)) return { cors: origin };
  return null;
}

function send(res, status, body = '', type = 'text/plain; charset=utf-8') {
  res.writeHead(status, headers({ 'Content-Type': type }));
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('A requisição ultrapassou o limite permitido.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function safeObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(target, patch) {
  if (!safeObject(patch)) return target;
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor' || key === 'revision') continue;
    if (safeObject(value)) {
      if (!safeObject(target[key])) target[key] = {};
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function commit() {
  syncLegacyPrimary(state);
  state.revision = Math.max(0, Number(state.revision) || 0) + 1;
  atomicWrite();
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function cleanText(value, maximum = 120) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maximum);
}

function clientAddress(req) {
  return String(req.socket && req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function isLoopback(req) {
  const address = clientAddress(req);
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.');
}

function networkAddresses() {
  const addresses = [];
  let interfaces = {};
  try { interfaces = os.networkInterfaces(); } catch { return []; }
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (!entry || entry.internal || entry.family !== 'IPv4') continue;
      if (!addresses.includes(entry.address)) addresses.push(entry.address);
    }
  }
  return addresses.map(address => ({ address, url: `http://${address}:${port}` }));
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function tokenMatches(expected, actual) {
  try {
    const left = Buffer.from(String(expected || ''), 'hex');
    const right = Buffer.from(tokenHash(actual), 'hex');
    return left.length === 32 && right.length === 32 && crypto.timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

function authenticatedDevice(req) {
  if (!state.remote || !state.remote.enabled) return null;
  const match = String(req.headers.authorization || '').match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  return (state.remote.devices || []).find(device => tokenMatches(device.tokenHash, match[1])) || null;
}

function touchDevice(device, req, details = {}) {
  if (!device) return;
  deviceActivity.set(device.id, {
    lastSeen: Date.now(),
    address: clientAddress(req),
    gameId: cleanText(details.gameId, 40),
    status: cleanText(details.status, 100)
  });
}

function prunePairings() {
  const now = Date.now();
  for (const [id, pairing] of pendingPairings) {
    if (!pairing || Number(pairing.expiresAt) <= now) pendingPairings.delete(id);
  }
}

function remoteDevicesSnapshot() {
  prunePairings();
  const now = Date.now();
  return {
    enabled: Boolean(state.remote && state.remote.enabled),
    name: cleanText(state.remote && state.remote.name, 80) || 'Placar Studio Live',
    port,
    discoveryPort,
    addresses: networkAddresses(),
    pending: [...pendingPairings.values()]
      .filter(pairing => pairing.status === 'pending')
      .map(pairing => ({
        pairingId: pairing.pairingId,
        deviceId: pairing.deviceId,
        name: pairing.name,
        platform: pairing.platform,
        requestedAt: pairing.requestedAt,
        address: pairing.address
      })),
    approved: (state.remote && state.remote.devices || []).map(device => {
      const activity = deviceActivity.get(device.id) || {};
      const age = activity.lastSeen ? now - activity.lastSeen : Infinity;
      return {
        id: device.id,
        name: device.name,
        platform: device.platform,
        approvedAt: device.approvedAt,
        lastSeen: activity.lastSeen || 0,
        address: activity.address || '',
        gameId: activity.gameId || '',
        status: age < 15000 ? 'connected' : age < 60000 ? 'stale' : 'offline'
      };
    })
  };
}

function remotePublicPath(pathname) {
  return ['/api/remote/request', '/api/remote/status', '/api/remote/heartbeat', '/api/remote/link', '/api/remote/flashscore'].includes(pathname);
}

function feederSource(type, id = '') {
  const normalizedType = ['windows', 'device', 'browser'].includes(type) ? type : 'browser';
  const normalizedId = cleanText(id, 120) || (normalizedType === 'windows' ? 'windows' : 'local');
  return { type: normalizedType, id: normalizedId, key: `${normalizedType}:${normalizedId}` };
}

function feederModeAllows(game, source) {
  const config = game && game.flashscore || {};
  if (config.feederMode === 'off') return false;
  if (config.feederMode === 'windows') return source.type === 'windows';
  if (config.feederMode === 'device') return source.type === 'device' && source.id === config.feederDeviceId;
  return true;
}

function claimFeeder(game, source, claim = true) {
  if (!game || !feederModeAllows(game, source)) return false;
  if (game.flashscore.feederMode !== 'auto') return true;
  const now = Date.now();
  const lease = feederLeases.get(game.id);
  if (lease && lease.key !== source.key && now - lease.lastSeen < 15000) return false;
  if (claim) feederLeases.set(game.id, { key: source.key, type: source.type, id: source.id, lastSeen: now });
  return true;
}

function releaseInvalidLeases() {
  const ids = new Set(gameItems().map(game => game.id));
  for (const [gameId, lease] of feederLeases) {
    if (!ids.has(gameId) || Date.now() - lease.lastSeen >= 15000) feederLeases.delete(gameId);
  }
}

function gameDirectory() {
  return gameItems().map(game => ({ id: game.id, name: game.name }));
}

function assignmentFor(gameId, source, claim = true) {
  const game = gameItems().find(item => item.id === cleanText(gameId, 50)) || primaryGame();
  if (!game) return null;
  const active = claimFeeder(game, source, claim);
  const config = game.flashscore || {};
  return {
    gameId: game.id,
    name: game.name,
    url: cleanText(config.url, 2000),
    urlRevision: Math.max(0, Number(config.urlRevision) || 0),
    urlUpdatedAt: Math.max(0, Number(config.urlUpdatedAt) || 0),
    urlUpdatedBy: cleanText(config.urlUpdatedBy, 120),
    feederMode: config.feederMode || 'auto',
    feederDeviceId: cleanText(config.feederDeviceId, 120),
    active
  };
}

function updateGameUrl(game, nextUrl, updatedBy) {
  if (!game) return false;
  const cleanUrl = cleanText(nextUrl, 2000);
  if (cleanUrl && !flashscoreIdentity(cleanUrl)) throw new Error('Use um link válido de jogo do Flashscore.');
  const previousUrl = cleanText(game.flashscore && game.flashscore.url, 2000);
  if (previousUrl === cleanUrl) return false;
  game.flashscore.url = cleanUrl;
  game.flashscore.urlRevision = Math.max(0, Number(game.flashscore.urlRevision) || 0) + 1;
  game.flashscore.urlUpdatedAt = Date.now();
  game.flashscore.urlUpdatedBy = cleanText(updatedBy, 120);
  feederLeases.delete(game.id);
  resetFlashscoreMatch(game, flashscoreIdentity(cleanUrl) ? 'Aguardando a página selecionada' : 'Selecione o link do jogo');
  return true;
}

function windowsFeederSnapshot() {
  releaseInvalidLeases();
  const now = Date.now();
  const games = gameItems().map(game => {
    const report = windowsFeederReports.get(game.id) || {};
    const lease = feederLeases.get(game.id);
    return {
      gameId: game.id,
      name: game.name,
      configured: ['auto', 'windows'].includes(game.flashscore.feederMode) && Boolean(flashscoreIdentity(game.flashscore.url)),
      status: now - Number(report.updatedAt || 0) < 15000 ? cleanText(report.status, 80) || 'running' : 'offline',
      page: cleanText(report.page, 2000),
      message: cleanText(report.message, 160),
      updatedAt: Math.max(0, Number(report.updatedAt) || 0),
      ownsLease: Boolean(lease && lease.type === 'windows')
    };
  });
  return {
    supported: process.platform === 'win32',
    enabled: Boolean(state.windowsFeeder && state.windowsFeeder.enabled),
    running: Boolean(windowsFeederProcess && windowsFeederProcess.exitCode === null),
    maxConcurrent: state.windowsFeeder && state.windowsFeeder.maxConcurrent || 6,
    games
  };
}

function abbreviation(name, fallback) {
  const clean = cleanText(name).replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!clean) return fallback;
  const words = clean.split(/\s+/).filter(word => !/^(de|da|do|dos|das|e)$/i.test(word));
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 4).map(word => word[0]).join('').toUpperCase();
}

function normalizePeriod(value, clockSeconds = null) {
  const raw = cleanText(value, 80);
  const normalized = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/apos.*penalt|after.*penalt/.test(normalized)) return 'FINISHED';
  if (/penalt/.test(normalized)) return 'PENALTIES';
  if (/intervalo.*prorrog|intervalo.*extra/.test(normalized)) return 'EXTRA_INTERVAL';
  if (/(2|segundo).*(prorrog|extra)/.test(normalized)) return 'EXTRA_SECOND';
  if (/(1|primeiro).*(prorrog|extra)/.test(normalized)) return 'EXTRA_FIRST';
  if (/intervalo|half.?time/.test(normalized) && Number.isFinite(clockSeconds) && clockSeconds >= 105 * 60) return 'EXTRA_INTERVAL';
  if (/prorrog|extra.?time/.test(normalized)) {
    return Number.isFinite(clockSeconds) && clockSeconds >= 105 * 60 ? 'EXTRA_SECOND' : 'EXTRA_FIRST';
  }
  if (/intervalo|half.?time/.test(normalized)) return 'HALF_TIME';
  if (/(2|segundo).*tempo|second half/.test(normalized)) return 'SECOND_HALF';
  if (/(1|primeiro).*tempo|first half/.test(normalized)) return 'FIRST_HALF';
  if (/acrescimo|stoppage|added.?time|injury.?time/.test(normalized) && Number.isFinite(clockSeconds)) {
    if (clockSeconds <= 59 * 60) return 'FIRST_HALF';
    if (clockSeconds <= 104 * 60) return 'SECOND_HALF';
    if (clockSeconds <= 119 * 60) return 'EXTRA_FIRST';
    return 'EXTRA_SECOND';
  }
  if (/encerr|finaliz|fim de jogo|finished/.test(normalized)) return 'FINISHED';
  if (/aquec|warm/.test(normalized)) return 'WARMUP';
  if (/agend|nao inici|pre.?jogo|scheduled/.test(normalized)) return 'PRE_GAME';
  return '';
}

function parseClockReading(value, precisionHint = '') {
  const raw = cleanText(value, 30);
  if (!raw) return null;
  const fullWithStoppage = raw.match(/^(\d{1,3}):([0-5]\d)\s*\+\s*(\d{1,2})(?::([0-5]\d))?\s*(?:['’′])?$/);
  if (fullWithStoppage) {
    const baseMinutes = Number(fullWithStoppage[1]);
    const baseSeconds = Number(fullWithStoppage[2]);
    const addedMinutes = Number(fullWithStoppage[3]);
    const addedSeconds = fullWithStoppage[4] !== undefined ? Number(fullWithStoppage[4]) : 0;
    const stoppageSeconds = addedMinutes * 60 + addedSeconds;
    return {
      seconds: Math.max(0, baseMinutes * 60 + baseSeconds + stoppageSeconds),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds
    };
  }
  const stoppageWithSeconds = raw.match(/^(\d{1,3})\s*(?:['’′])?\s*\+\s*(\d{1,2}):([0-5]\d)$/);
  if (stoppageWithSeconds) {
    const baseMinutes = Number(stoppageWithSeconds[1]);
    const addedMinutes = Number(stoppageWithSeconds[2]);
    const addedSeconds = Number(stoppageWithSeconds[3]);
    const stoppageSeconds = addedMinutes * 60 + addedSeconds;
    return {
      seconds: Math.max(0, baseMinutes * 60 + stoppageSeconds),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds
    };
  }
  const withSeconds = raw.match(/^(\d{1,3}):([0-5]\d)$/);
  if (withSeconds) {
    const baseMinutes = Number(withSeconds[1]);
    return {
      seconds: Math.max(0, baseMinutes * 60 + Number(withSeconds[2])),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds: 0
    };
  }
  const stoppageMinutes = raw.match(/^(\d{1,3})\s*(?:['’′])?\s*\+\s*(\d{1,2})\s*(?:['’′]|min(?:uto)?s?\.?)?$/i);
  if (stoppageMinutes) {
    if (precisionHint && precisionHint !== 'minutes') return null;
    const baseMinutes = Number(stoppageMinutes[1]);
    const addedMinutes = Number(stoppageMinutes[2]);
    return {
      seconds: Math.max(0, (baseMinutes + addedMinutes) * 60),
      precision: 'minutes',
      baseMinutes,
      stoppageSeconds: addedMinutes * 60
    };
  }
  const minutesOnly = raw.match(/^(\d{1,3})\s*(?:['’′]|min(?:uto)?s?\.?)?$/i);
  if (!minutesOnly || (precisionHint && precisionHint !== 'minutes')) return null;
  const baseMinutes = Number(minutesOnly[1]);
  return {
    seconds: Math.max(0, baseMinutes * 60),
    precision: 'minutes',
    baseMinutes,
    stoppageSeconds: 0
  };
}

function parseClock(value) {
  const reading = parseClockReading(value);
  return reading ? reading.seconds : null;
}

function penaltyShootoutState(payload) {
  if (!safeObject(payload)) return null;
  const hasHome = payload.penaltyScoreHome !== null && payload.penaltyScoreHome !== undefined && payload.penaltyScoreHome !== '';
  const hasAway = payload.penaltyScoreAway !== null && payload.penaltyScoreAway !== undefined && payload.penaltyScoreAway !== '';
  const detected = payload.penaltyShootoutDetected === true || hasHome || hasAway;
  if (!detected) return null;
  const home = Math.max(0, Math.floor(hasHome && finiteNumber(payload.penaltyScoreHome) !== null ? Number(payload.penaltyScoreHome) : 0));
  const away = Math.max(0, Math.floor(hasAway && finiteNumber(payload.penaltyScoreAway) !== null ? Number(payload.penaltyScoreAway) : 0));
  return {
    detected: true,
    home,
    away,
    active: payload.penaltyShootoutActive === true || home + away > 0,
    finished: payload.penaltyShootoutFinished === true
  };
}

function flashscoreIdentity(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (!/(^|\.)flashscore\.com\.br$/i.test(url.hostname)) return null;
    const pathname = url.pathname.replace(/\/+$/, '').toLowerCase();
    if (!pathname.startsWith('/jogo/')) return null;
    return {
      mid: cleanText(url.searchParams.get('mid'), 80).toLowerCase(),
      pathname
    };
  } catch {
    return null;
  }
}

function normalizeFlashscoreTeamUrl(value) {
  try {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const url = new URL(raw);
    if (!/^https?:$/i.test(url.protocol)) return '';
    if (!/(^|\.)flashscore\.(com|com\.br|es|fr|it|de|pt)$/i.test(url.hostname)) return '';
    const parts = url.pathname.split('/').filter(Boolean);
    const teamIdx = parts.findIndex(p => /^(equipe|team)$/i.test(p));
    if (teamIdx >= 0 && parts[teamIdx + 1] && parts[teamIdx + 2]) {
      const slug = parts[teamIdx + 1];
      const id = parts[teamIdx + 2];
      if (/^[a-z0-9-]+$/i.test(slug) && /^[a-z0-9]+$/i.test(id)) {
        return `https://www.flashscore.com.br/equipe/${slug}/${id}/elenco/`;
      }
    }
    const matchIdx = parts.findIndex(p => /^(jogo|match)$/i.test(p));
    if (matchIdx >= 0) {
      for (let i = matchIdx + 1; i < parts.length; i++) {
        const match = parts[i].match(/^([a-z0-9-]+)-([a-z0-9]{8})$/i);
        if (match) {
          return `https://www.flashscore.com.br/equipe/${match[1]}/${match[2]}/elenco/`;
        }
      }
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeTeamImport(source, sourceUrl) {
  if (!safeObject(source) || source.ready !== true) throw new Error('O leitor não encontrou um elenco válido nessa página.');
  const playerMap = new Map();
  const importedAt = Date.now();
  for (const item of (Array.isArray(source.players) ? source.players : []).slice(0, 120)) {
    if (!safeObject(item)) continue;
    const externalId = cleanText(item.externalId, 100);
    const name = cleanText(item.name, 100);
    const position = normalizePlayerPosition(item.position);
    if (!externalId || !name || !position) continue;
    const player = {
      sourceProvider: 'flashscore', sourceUrl: cleanText(item.sourceUrl, 2000), externalId, importedAt,
      name, number: cleanText(item.number, 4), position, photo: cleanImage(item.photo)
    };
    const key = externalId.toLowerCase();
    const previous = playerMap.get(key);
    if (!previous || (!previous.number && player.number) || (!previous.photo && player.photo)) playerMap.set(key, { ...previous, ...player });
  }
  const coachSource = safeObject(source.coach) ? source.coach : null;
  const coachName = cleanText(coachSource && coachSource.name, 100);
  const coach = coachName ? {
    sourceProvider: 'flashscore', sourceUrl: cleanText(coachSource.sourceUrl, 2000),
    externalId: cleanText(coachSource.externalId, 100), importedAt,
    name: coachName, photo: cleanImage(coachSource.photo)
  } : null;
  const name = cleanText(source.name, 120);
  const externalId = cleanText(source.externalId, 100);
  const players = [...playerMap.values()];
  if (!name || !externalId || !players.length) throw new Error('O nome, a identificação ou os jogadores ainda não apareceram na página.');
  return {
    ready: true, sourceProvider: 'flashscore', sourceUrl, externalId, importedAt,
    name, country: cleanText(source.country, 100), crest: cleanImage(source.crest), players, coach
  };
}

function runTeamImporter(sourceUrl) {
  return new Promise((resolve, reject) => {
    const script = path.join(root, 'windows-feeder', 'team-importer.js');
    if (!fs.existsSync(script)) return reject(new Error('O leitor de times não foi encontrado na instalação.'));
    const child = spawn(process.execPath, [script, sourceUrl], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_WINDOWS_FEEDER: '1' }
    });
    let output = '';
    let errorOutput = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(new Error('A leitura excedeu o tempo máximo. O Flashscore pode não ter terminado de carregar a aba Total.'));
    }, 65000);
    child.stdout.on('data', chunk => {
      output += chunk.toString('utf8');
      if (output.length > 6 * 1024 * 1024) {
        try { child.kill(); } catch {}
        finish(new Error('A página retornou dados demais para a importação.'));
      }
    });
    child.stderr.on('data', chunk => { errorOutput = `${errorOutput}${chunk.toString('utf8')}`.slice(-3000); });
    child.once('error', error => finish(error));
    child.once('exit', code => {
      if (settled) return;
      if (code !== 0) return finish(new Error(cleanText(errorOutput, 600) || 'Não foi possível ler a página do time.'));
      try { finish(null, JSON.parse(output)); }
      catch { finish(new Error('O leitor recebeu uma resposta inválida do navegador.')); }
    });
  });
}

function sameFlashscoreMatch(first, second) {
  const left = flashscoreIdentity(first);
  const right = flashscoreIdentity(second);
  if (!left || !right) return false;
  if (left.mid && right.mid) return left.mid === right.mid;
  return Boolean(left.pathname && left.pathname === right.pathname);
}

function normalizeSearchName(value) {
  return cleanText(value, 120)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesCompatible(flashscoreName, catalogName) {
  const left = normalizeSearchName(flashscoreName);
  const right = normalizeSearchName(catalogName);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftTokens = left.split(' ').filter(Boolean);
  const rightTokens = right.split(' ').filter(Boolean);
  const matchesDirectional = (shortTokens, fullTokens) => {
    const words = shortTokens.filter(token => token.length >= 2);
    const initials = shortTokens.filter(token => token.length === 1);
    if (!words.length) return false;
    const used = new Set();
    for (const word of words) {
      const idx = fullTokens.findIndex((token, index) => !used.has(index) && token === word);
      if (idx === -1) return false;
      used.add(idx);
    }
    for (const initial of initials) {
      const idx = fullTokens.findIndex((token, index) => !used.has(index) && token.startsWith(initial));
      if (idx === -1) return false;
      used.add(idx);
    }
    return true;
  };
  return matchesDirectional(leftTokens, rightTokens) || matchesDirectional(rightTokens, leftTokens);
}

function resolveCatalogTeam(game, side, payload = {}, sourceTeam = {}) {
  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  const teams = Array.isArray(catalog.teams) ? catalog.teams : [];
  if (!teams.length) return null;
  const existingId = cleanId(
    (game && game.lineups && game.lineups[side] && game.lineups[side].catalogTeamId)
    || (game && game.teams && game.teams[side] && game.teams[side].catalogTeamId)
  );
  if (existingId) {
    const byId = teams.find(team => team.id === existingId);
    if (byId) return byId;
  }
  const extId = cleanText((safeObject(sourceTeam) && sourceTeam.externalId) || (safeObject(payload) && payload[`${side}ExternalId`]), 100).toLowerCase();
  if (extId) {
    const byExt = teams.find(team => (cleanText(team.externalIds && team.externalIds.flashscore, 100) || cleanText(team.externalId, 100)).toLowerCase() === extId);
    if (byExt) return byExt;
  }
  const rawName = normalizeSearchName((safeObject(payload) && payload[`${side}Name`]) || (game && game.teams && game.teams[side] && game.teams[side].name));
  if (rawName && !['time da casa', 'time visitante'].includes(rawName)) {
    const exact = teams.find(team => normalizeSearchName(team.name) === rawName);
    if (exact) return exact;
    const partial = teams.filter(team => namesCompatible(rawName, team.name));
    if (partial.length === 1) return partial[0];
  }
  return null;
}

function teamCatalogRoster(catalogTeam, catalog) {
  if (!catalogTeam || !safeObject(catalog)) return [];
  const playerIds = new Set(Array.isArray(catalogTeam.playerIds) ? catalogTeam.playerIds : []);
  return (Array.isArray(catalog.players) ? catalog.players : []).filter(player =>
    playerIds.has(player.id) || (Array.isArray(player.memberships) && player.memberships.some(link => link.teamId === catalogTeam.id))
  );
}

function enrichLineupPlayerWithCatalog(rawPlayer, fallback = {}, catalogTeam = null, catalog = null) {
  const base = normalizeLineupPlayer(rawPlayer, fallback);
  const extId = cleanText(safeObject(rawPlayer) && rawPlayer.externalId, 100).toLowerCase();
  if (!base.name && !base.catalogPlayerId && !extId) return base;
  const activeCatalog = safeObject(catalog) ? catalog : (safeObject(state && state.catalog) ? state.catalog : defaultCatalog());
  const allPlayers = Array.isArray(activeCatalog.players) ? activeCatalog.players : [];
  const roster = teamCatalogRoster(catalogTeam, activeCatalog);
  const playerNumberForTeam = player => {
    const membership = catalogTeam && Array.isArray(player.memberships)
      ? player.memberships.find(link => link.teamId === catalogTeam.id)
      : null;
    return cleanText((membership && membership.number) || player.number, 4);
  };
  let matched = null;
  if (base.catalogPlayerId) {
    matched = roster.find(player => player.id === base.catalogPlayerId)
      || allPlayers.find(player => player.id === base.catalogPlayerId)
      || null;
  }
  if (!matched && extId) {
    matched = roster.find(player => cleanText(player.externalId, 100).toLowerCase() === extId)
      || allPlayers.find(player => cleanText(player.externalId, 100).toLowerCase() === extId)
      || null;
  }
  if (!matched && roster.length) {
    const nameMatches = base.name ? roster.filter(player => namesCompatible(base.name, player.name)) : [];
    if (nameMatches.length === 1) matched = nameMatches[0];
    else if (nameMatches.length > 1 && base.number) {
      matched = nameMatches.find(player => playerNumberForTeam(player) === base.number) || nameMatches[0];
    } else if (!nameMatches.length && base.number) {
      const numMatches = roster.filter(player => playerNumberForTeam(player) === base.number);
      if (numMatches.length === 1) matched = numMatches[0];
    }
  }
  if (matched) {
    const membership = catalogTeam && Array.isArray(matched.memberships)
      ? matched.memberships.find(link => link.teamId === catalogTeam.id)
      : null;
    base.catalogPlayerId = matched.id;
    if (!base.number) base.number = cleanText((membership && membership.number) || matched.number, 4);
    if (!base.position) base.position = normalizePlayerPosition((membership && membership.position) || matched.position, fallback.position);
    if (!base.photo) base.photo = cleanImage((membership && membership.photo) || matched.photo);
  }
  return base;
}

function matchCatalogCoach(coachName, coachExternalId, catalogTeam = null, catalog = null) {
  const activeCatalog = safeObject(catalog) ? catalog : (safeObject(state && state.catalog) ? state.catalog : defaultCatalog());
  const allCoaches = Array.isArray(activeCatalog.coaches) ? activeCatalog.coaches : [];
  if (!allCoaches.length) return null;
  const teamCoaches = catalogTeam
    ? allCoaches.filter(coach =>
        (Array.isArray(catalogTeam.coachIds) && catalogTeam.coachIds.includes(coach.id))
        || (Array.isArray(coach.teamIds) && coach.teamIds.includes(catalogTeam.id))
      )
    : [];
  const extId = cleanText(coachExternalId, 100).toLowerCase();
  if (extId) {
    const byExt = teamCoaches.find(coach => cleanText(coach.externalId, 100).toLowerCase() === extId)
      || allCoaches.find(coach => cleanText(coach.externalId, 100).toLowerCase() === extId);
    if (byExt) return byExt;
  }
  if (coachName) {
    const byTeamName = teamCoaches.find(coach => namesCompatible(coachName, coach.name));
    if (byTeamName) return byTeamName;
    const byGlobalName = allCoaches.filter(coach => namesCompatible(coachName, coach.name));
    if (byGlobalName.length === 1) return byGlobalName[0];
  }
  return null;
}

function applyAutomaticLineupTeam(target, source, catalogTeam = null, catalog = null) {
  if (!safeObject(target) || !safeObject(source)) return false;
  let changed = false;
  if (catalogTeam && target.catalogTeamId !== catalogTeam.id) {
    target.catalogTeamId = catalogTeam.id;
    changed = true;
  }
  const formation = cleanText(source.formation, 20);
  const coach = cleanText(source.coach, 100);
  if (formation) {
    target.formation = formation;
    changed = true;
  }
  if (coach) {
    target.coach = coach;
    const matchedCoach = matchCatalogCoach(coach, source.coachExternalId, catalogTeam, catalog);
    if (matchedCoach) {
      target.coachId = matchedCoach.id;
      if (matchedCoach.photo) target.coachPhoto = cleanImage(matchedCoach.photo);
    }
    changed = true;
  }
  const hasActiveSubs = Array.isArray(target.subLog) && target.subLog.length > 0;
  const defaults = defaultLineupStarters();
  const rawStarters = Array.isArray(source.starters) ? source.starters.slice(0, 11) : [];
  const starters = rawStarters
    .map((player, index) => enrichLineupPlayerWithCatalog(player, defaults[index], catalogTeam, catalog))
    .filter(player => player.name);
  if (starters.length >= 7 && !hasActiveSubs) {
    target.starters = defaults.map((fallback, index) => starters[index] ? normalizeLineupPlayer(starters[index], fallback) : normalizeLineupPlayer({}, fallback));
    changed = true;
  }
  const rawBench = Array.isArray(source.bench) ? source.bench.slice(0, 24) : [];
  const bench = rawBench
    .map(player => enrichLineupPlayerWithCatalog(player, {}, catalogTeam, catalog))
    .filter(player => player.name);
  if (bench.length && !hasActiveSubs) {
    target.bench = bench;
    changed = true;
  }
  return changed;
}

function applyAutomaticLineups(game, source, payload = {}) {
  if (!game || !safeObject(source) || !game.lineups) return false;
  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  const fromFlashscore = side => game.lineups[side] && game.lineups[side].source === 'flashscore';
  const homeCatalogTeam = fromFlashscore('home') ? resolveCatalogTeam(game, 'home', payload, source.home) : null;
  const awayCatalogTeam = fromFlashscore('away') ? resolveCatalogTeam(game, 'away', payload, source.away) : null;
  const homeChanged = fromFlashscore('home') && applyAutomaticLineupTeam(game.lineups.home, source.home, homeCatalogTeam, catalog);
  const awayChanged = fromFlashscore('away') && applyAutomaticLineupTeam(game.lineups.away, source.away, awayCatalogTeam, catalog);
  if (!homeChanged && !awayChanged) return false;
  game.lineups.lastUpdate = Date.now();
  const homeCount = game.lineups.home.starters.filter(player => player.name).length;
  const awayCount = game.lineups.away.starters.filter(player => player.name).length;
  game.lineups.lastStatus = `Escalações atualizadas · ${homeCount} casa · ${awayCount} visitante`;
  return true;
}

const pendingFlashscoreGoals = new Map();
let lastGeneratedEventId = 0;

function nextEventId() {
  const now = Date.now();
  lastGeneratedEventId = now > lastGeneratedEventId ? now : lastGeneratedEventId + 1;
  return lastGeneratedEventId;
}

function clearPendingGoal(gameId, side) {
  const key = `${gameId}:${side}`;
  const pending = pendingFlashscoreGoals.get(key);
  if (pending && pending.timer) clearTimeout(pending.timer);
  pendingFlashscoreGoals.delete(key);
}

function clearPendingGoalsForGame(gameId) {
  clearPendingGoal(gameId, 'home');
  clearPendingGoal(gameId, 'away');
}

function resolveGoalScorer(game, side, rawGoal, payload = {}) {
  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  const catalogTeam = resolveCatalogTeam(game, side, payload);
  const enriched = enrichLineupPlayerWithCatalog(
    { name: cleanText(rawGoal && rawGoal.playerName, 80), externalId: cleanText(rawGoal && rawGoal.playerExternalId, 100) },
    {},
    catalogTeam,
    catalog
  );
  const lineup = game && game.lineups && game.lineups[side];
  const lineupPool = lineup ? [...(Array.isArray(lineup.starters) ? lineup.starters : []), ...(Array.isArray(lineup.bench) ? lineup.bench : [])] : [];
  const fromLineup = lineupPool.find(player =>
    (enriched.catalogPlayerId && player.catalogPlayerId === enriched.catalogPlayerId)
    || (player.name && namesCompatible(rawGoal && rawGoal.playerName, player.name))
  );
  return {
    catalogPlayerId: (fromLineup && fromLineup.catalogPlayerId) || enriched.catalogPlayerId || '',
    number: (fromLineup && fromLineup.number) || enriched.number || '',
    name: cleanText((fromLineup && fromLineup.name) || enriched.name || (rawGoal && rawGoal.playerName), 80)
  };
}

function applyAutomaticGoalsAndScore(game, payload, isFirstReading) {
  const { match } = game;
  const config = game.flashscore || {};
  const sync = config.sync || {};
  if (!Array.isArray(config.seenGoalKeys)) config.seenGoalKeys = [];
  const seenSet = new Set(config.seenGoalKeys);
  const hasGoalsArray = Array.isArray(payload.goals);
  const rawGoals = hasGoalsArray ? payload.goals.filter(safeObject) : [];
  const rememberGoal = goal => {
    const key = cleanText(goal && goal.key, 160);
    if (key && !seenSet.has(key)) {
      seenSet.add(key);
      config.seenGoalKeys.push(key);
      if (config.seenGoalKeys.length > 60) config.seenGoalKeys = config.seenGoalKeys.slice(-60);
    }
  };

  if (sync.score !== false) {
    const aggregateHome = finiteNumber(payload.aggregateHomeBase);
    const aggregateAway = finiteNumber(payload.aggregateAwayBase);
    if (aggregateHome !== null && aggregateAway !== null) {
      match.aggregateHomeBase = Math.max(0, Math.floor(aggregateHome));
      match.aggregateAwayBase = Math.max(0, Math.floor(aggregateAway));
    }
  }

  if (isFirstReading || !config.initialGoalsSynced || !hasGoalsArray) {
    rawGoals.forEach(rememberGoal);
    const latest = rawGoals[rawGoals.length - 1];
    if (latest && cleanText(latest.playerName, 80) && (latest.side === 'home' || latest.side === 'away')) {
      const scorer = resolveGoalScorer(game, latest.side, latest, payload);
      config.lastScorer = { side: latest.side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latest.minute, 20) };
    }
    if (sync.score !== false) {
      const home = finiteNumber(payload.scoreHome);
      const away = finiteNumber(payload.scoreAway);
      if (home !== null) match.scoreHome = Math.max(0, Math.floor(home));
      if (away !== null) match.scoreAway = Math.max(0, Math.floor(away));
    }
    if (hasGoalsArray) config.initialGoalsSynced = true;
    return;
  }

  for (const side of ['home', 'away']) {
    const scoreField = side === 'home' ? 'scoreHome' : 'scoreAway';
    const rawScore = finiteNumber(payload[scoreField]);
    const nextScore = rawScore !== null ? Math.max(0, Math.floor(rawScore)) : null;
    const currentScore = Number(match[scoreField]) || 0;
    const newSideGoals = rawGoals.filter(goal =>
      goal.side === side
      && cleanText(goal.key, 160)
      && !seenSet.has(cleanText(goal.key, 160))
      && cleanText(goal.playerName, 80)
    );

    if (sync.score === false) {
      newSideGoals.forEach(rememberGoal);
      continue;
    }
    if (nextScore === null) continue;

    if (nextScore < currentScore) {
      clearPendingGoal(game.id, side);
      match[scoreField] = nextScore;
      newSideGoals.forEach(rememberGoal);
      continue;
    }

    if (nextScore > currentScore) {
      if (newSideGoals.length > 0) {
        clearPendingGoal(game.id, side);
        match[scoreField] = nextScore;
        newSideGoals.forEach(rememberGoal);
        const latestGoal = newSideGoals[newSideGoals.length - 1];
        const scorer = resolveGoalScorer(game, side, latestGoal, payload);
        config.lastScorer = { side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latestGoal.minute, 20) };
        if (sync.scorerAuto !== false && scorer.name) {
          state.visual.scorerShow = {
            id: nextEventId(),
            side,
            catalogPlayerId: scorer.catalogPlayerId,
            number: scorer.number,
            name: scorer.name,
            withGoal: true
          };
        }
      } else if (sync.scorerAuto === false) {
        clearPendingGoal(game.id, side);
        match[scoreField] = nextScore;
      } else {
        const pendingKey = `${game.id}:${side}`;
        const existing = pendingFlashscoreGoals.get(pendingKey);
        if (!existing || existing.targetScore !== nextScore) {
          clearPendingGoal(game.id, side);
          const timer = setTimeout(() => {
            pendingFlashscoreGoals.delete(pendingKey);
            if (game.flashscore && game.flashscore.sync && game.flashscore.sync.score !== false) {
              game.match[scoreField] = nextScore;
              syncLegacyPrimary(state);
              atomicWrite();
            }
          }, 5000);
          if (timer && typeof timer.unref === 'function') timer.unref();
          pendingFlashscoreGoals.set(pendingKey, { targetScore: nextScore, timer, createdAt: Date.now() });
        }
      }
      continue;
    }

    // nextScore === currentScore: se o nome do autor chegou depois do timeout (ou com placar já atualizado)
    if (newSideGoals.length > 0) {
      newSideGoals.forEach(rememberGoal);
      const latestGoal = newSideGoals[newSideGoals.length - 1];
      const scorer = resolveGoalScorer(game, side, latestGoal, payload);
      config.lastScorer = { side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latestGoal.minute, 20) };
      if (sync.scorerAuto !== false && scorer.name) {
        state.visual.scorerShow = {
          id: nextEventId(),
          side,
          catalogPlayerId: scorer.catalogPlayerId,
          number: scorer.number,
          name: scorer.name,
          withGoal: false
        };
      }
    }
  }
}

function isSubAlreadyApplied(lineup, sub) {
  if (!lineup || !sub) return false;
  const outName = cleanText(sub.outName, 80);
  const outExtId = cleanText(sub.outExternalId, 100);
  const inName = cleanText(sub.inName, 80);
  const inExtId = cleanText(sub.inExternalId, 100);

  const playerMatches = (candidate, extId, name) => {
    if (!candidate) return false;
    if (extId && candidate.externalId && candidate.externalId === extId) return true;
    if (name && candidate.name && namesCompatible(name, candidate.name)) return true;
    return false;
  };

  const subbedOff = Array.isArray(lineup.subbedOff) ? lineup.subbedOff : [];
  if (subbedOff.some(p => playerMatches(p, outExtId, outName))) return true;

  const subLog = Array.isArray(lineup.subLog) ? lineup.subLog : [];
  for (const entry of subLog) {
    if (Array.isArray(entry.pairs)) {
      for (const pair of entry.pairs) {
        if (playerMatches(pair.out, outExtId, outName) || playerMatches(pair.in, inExtId, inName)) {
          return true;
        }
      }
    }
  }
  return false;
}

function applyAutomaticSubstitutions(game, payload, isFirstReading) {
  if (!game || !game.lineups || !Array.isArray(payload.substitutions)) return false;
  const config = game.flashscore || {};
  const sync = config.sync || {};
  if (!Array.isArray(config.seenSubKeys)) config.seenSubKeys = [];
  const seenSet = new Set(config.seenSubKeys);
  const rawSubs = payload.substitutions.filter(safeObject);
  const newSubs = rawSubs.filter(sub => {
    const key = cleanText(sub.key, 160);
    return key && !seenSet.has(key) && (sub.side === 'home' || sub.side === 'away') && cleanText(sub.outName, 80) && cleanText(sub.inName, 80);
  });

  const hasLineupStarters = side => Boolean(
    game.lineups[side] && Array.isArray(game.lineups[side].starters) && game.lineups[side].starters.some(p => p && p.name)
  );
  const anyStartersLoaded = hasLineupStarters('home') || hasLineupStarters('away');

  if (!newSubs.length) {
    if (!config.initialSubsSynced && anyStartersLoaded) {
      config.initialSubsSynced = true;
    }
    return false;
  }

  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  let anyChanged = false;
  const pendingSubEvents = [];
  const isInitialSync = isFirstReading || !config.initialSubsSynced;

  for (const side of ['home', 'away']) {
    const sideSubs = newSubs.filter(sub => sub.side === side).slice(0, 5);
    if (!sideSubs.length) continue;
    sideSubs.forEach(sub => {
      const key = cleanText(sub.key, 160);
      if (key && !seenSet.has(key)) {
        seenSet.add(key);
        config.seenSubKeys.push(key);
        if (config.seenSubKeys.length > 60) config.seenSubKeys = config.seenSubKeys.slice(-60);
      }
    });

    const lineup = game.lineups[side];
    if (!lineup || !Array.isArray(lineup.starters)) continue;
    const catalogTeam = resolveCatalogTeam(game, side, payload);
    const usedSlots = new Set();
    const usedBench = new Set();
    const logPairs = [];
    const showPairs = [];

    for (const sub of sideSubs) {
      if (isSubAlreadyApplied(lineup, sub)) continue;

      const outResolved = enrichLineupPlayerWithCatalog({ number: sub.outNumber, name: sub.outName, externalId: sub.outExternalId }, {}, catalogTeam, catalog);
      const slot = lineup.starters.findIndex((starter, index) => {
        if (usedSlots.has(index) || !starter || !starter.name) return false;
        if (outResolved.catalogPlayerId && starter.catalogPlayerId === outResolved.catalogPlayerId) return true;
        return namesCompatible(sub.outName, starter.name);
      });
      if (slot === -1) continue;
      usedSlots.add(slot);

      const inResolved = enrichLineupPlayerWithCatalog(
        { number: sub.inNumber, name: sub.inName, externalId: sub.inExternalId },
        { position: lineup.starters[slot].position },
        catalogTeam,
        catalog
      );
      const benchIndex = Array.isArray(lineup.bench)
        ? lineup.bench.findIndex((candidate, idx) => {
            if (usedBench.has(idx) || !candidate || !candidate.name) return false;
            if (inResolved.catalogPlayerId && candidate.catalogPlayerId === inResolved.catalogPlayerId) return true;
            return namesCompatible(sub.inName, candidate.name);
          })
        : -1;
      if (benchIndex >= 0) usedBench.add(benchIndex);

      const outPlayer = normalizeLineupPlayer(lineup.starters[slot], defaultLineupStarters()[slot]);
      const sourceIn = benchIndex >= 0 ? lineup.bench[benchIndex] : inResolved;
      const inPlayer = normalizeLineupPlayer({ ...sourceIn, position: outPlayer.position || sourceIn.position }, outPlayer);
      lineup.starters[slot] = inPlayer;
      if (!Array.isArray(lineup.subbedOff)) lineup.subbedOff = [];
      lineup.subbedOff.push(outPlayer);
      logPairs.push({ slot, benchIndex, out: outPlayer, in: inPlayer });
      showPairs.push({
        outNumber: outPlayer.number || sub.outNumber || '',
        outName: outPlayer.name || sub.outName || '',
        inNumber: inPlayer.number || sub.inNumber || '',
        inName: inPlayer.name || sub.inName || ''
      });
    }

    if (logPairs.length) {
      if (usedBench.size && Array.isArray(lineup.bench)) {
        lineup.bench = lineup.bench.filter((_, index) => !usedBench.has(index));
      }
      if (!Array.isArray(lineup.subLog)) lineup.subLog = [];
      lineup.subLog = [...lineup.subLog, { pairs: logPairs }].slice(-10);
      anyChanged = true;
      if (!isInitialSync && sync.subAuto !== false && showPairs.length) {
        pendingSubEvents.push({ side, pairs: showPairs });
      }
    }
  }

  if (anyStartersLoaded) {
    config.initialSubsSynced = true;
  }

  if (pendingSubEvents.length) {
    const firstEvent = pendingSubEvents[0];
    state.visual.subShow = {
      id: nextEventId(),
      side: firstEvent.side,
      pairs: firstEvent.pairs,
      events: pendingSubEvents
    };
  }

  return anyChanged;
}

function resetFlashscoreMatch(game, status = 'Aguardando a página selecionada') {
  if (!game || !safeObject(game.flashscore)) return;
  missingClockReadings.delete(game.id);
  clearPendingGoalsForGame(game.id);
  // Um jogo novo volta a receber os dados da partida; só a escolha de fonte dos times e da competição é mantida.
  if (safeObject(game.flashscore.sync)) {
    for (const group of ['score', 'redCards', 'clock', 'period', 'additionalTime', 'scorerAuto', 'subAuto']) game.flashscore.sync[group] = true;
  }
  const displayMode = normalizeClockDisplayMode(game.match && game.match.clock);
  game.match.scoreHome = 0;
  game.match.scoreAway = 0;
  game.match.aggregateHomeBase = 0;
  game.match.aggregateAwayBase = 0;
  game.match.aggregateCupTie = '';
  game.match.additionalTime = 0;
  game.match.period = 'PRE_GAME';
  game.match.clock = { seconds: 0, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode };
  game.teams.home.redCards = 0;
  game.teams.away.redCards = 0;
  game.flashscore.lastUpdate = 0;
  game.flashscore.lastPage = '';
  game.flashscore.lastStatus = status;
  game.flashscore.penaltyShootoutDetected = false;
  game.flashscore.penaltyScoreHome = 0;
  game.flashscore.penaltyScoreAway = 0;
  game.flashscore.seenGoalKeys = [];
  game.flashscore.seenSubKeys = [];
  game.flashscore.initialSubsSynced = false;
  game.flashscore.initialGoalsSynced = false;
  game.flashscore.lastScorer = null;
  const currentLineups = normalizeLineups(game.lineups);
  for (const side of ['home', 'away']) {
    if (currentLineups[side].source === 'flashscore') currentLineups[side] = defaultLineupTeam();
  }
  if (currentLineups.sourceMode === 'flashscore') {
    currentLineups.lastUpdate = 0;
    currentLineups.lastStatus = defaultLineups().lastStatus;
  }
  game.lineups = currentLineups;
}

function applyFlashscore(payload, requestedGameId = '', source = feederSource('browser', 'local')) {
  if (!safeObject(payload)) throw new Error('Dados do Flashscore inválidos.');
  const incomingUrl = cleanText(payload.url, 2000);
  const configuredGames = gameItems().filter(game => flashscoreIdentity(game.flashscore && game.flashscore.url));
  const targetId = cleanText(requestedGameId || payload.targetGameId || payload.gameId, 40);
  const targetedGame = targetId ? gameItems().find(item => item.id === targetId) : null;
  const game = targetedGame || configuredGames.find(item => sameFlashscoreMatch(item.flashscore.url, incomingUrl));
  if (!configuredGames.length) return { accepted: false, reason: 'missing_selected_match' };
  if (targetId && !targetedGame) return { accepted: false, reason: 'invalid_game_slot' };
  if (!game) return { accepted: false, reason: 'different_match' };
  if (!flashscoreIdentity(game.flashscore && game.flashscore.url)) return { accepted: false, reason: 'missing_selected_match', gameId: targetId };
  if (!sameFlashscoreMatch(game.flashscore.url, incomingUrl)) return { accepted: false, reason: 'different_match', gameId: game.id };
  if (!claimFeeder(game, source)) return { accepted: false, reason: 'standby_feeder', gameId: game.id };
  const { match, teams } = game;
  const config = game.flashscore || {};
  const sync = config.sync || {};

  const hadLastPage = Boolean(config.lastPage && sameFlashscoreMatch(config.lastPage, incomingUrl));
  const changedPage = config.lastPage && !sameFlashscoreMatch(config.lastPage, incomingUrl);
  if (changedPage) resetFlashscoreMatch(game);
  const isFirstReading = !hadLastPage;
  config.lastUpdate = Date.now();
  config.lastPage = incomingUrl;
  config.lastStatus = cleanText(payload.status || payload.periodLabel || 'Página conectada', 100);
  game.flashscore = config;

  if (!config.enabled) return { accepted: true, applied: false, gameId: game.id };

  const observedClock = parseClockReading(payload.clock, cleanText(payload.clockPrecision, 20));
  const observedClockSeconds = observedClock ? observedClock.seconds : null;
  let normalizedObservedPeriod = normalizePeriod(payload.period || payload.periodLabel || payload.status, observedClockSeconds);
  if (!normalizedObservedPeriod && observedClock && observedClock.stoppageSeconds > 0) {
    if (observedClock.baseMinutes <= 45) normalizedObservedPeriod = 'FIRST_HALF';
    else if (observedClock.baseMinutes <= 90) normalizedObservedPeriod = 'SECOND_HALF';
    else if (observedClock.baseMinutes <= 105) normalizedObservedPeriod = 'EXTRA_FIRST';
    else normalizedObservedPeriod = 'EXTRA_SECOND';
  }
  const shootout = penaltyShootoutState(payload);
  const penaltyAutomation = game.penalties || {};
  const shootoutFinished = Boolean(shootout && (shootout.finished || normalizedObservedPeriod === 'FINISHED'));
  let observedPeriod = normalizedObservedPeriod;
  if (shootout) {
    if (shootoutFinished) observedPeriod = penaltyAutomation.autoExit !== false ? 'FINISHED' : '';
    else observedPeriod = penaltyAutomation.autoEnter !== false ? (shootout.active ? 'PENALTIES' : 'PENALTY_WAIT') : '';
  }
  if (shootout) {
    config.penaltyShootoutDetected = true;
    config.penaltyScoreHome = shootout.home;
    config.penaltyScoreAway = shootout.away;
    config.lastStatus = shootoutFinished
      ? penaltyAutomation.autoExit !== false
        ? `Encerrado após pênaltis · ${shootout.home} × ${shootout.away}`
        : `Pênaltis encerrados · ${shootout.home} × ${shootout.away} · aguardando comando manual`
      : shootout.active
        ? penaltyAutomation.autoEnter !== false
          ? `Pênaltis em andamento · ${shootout.home} × ${shootout.away}`
          : `Pênaltis detectados · ${shootout.home} × ${shootout.away} · aguardando exibição manual`
        : penaltyAutomation.autoEnter !== false
          ? 'Penalidades · aguardando a primeira cobrança'
          : 'Penalidades detectadas · aguardando exibição manual';
  }
  // Uma leitura falha não pode jogar o placar no ar para zero: só reseta após leituras vazias seguidas.
  if (!observedPeriod && observedClock === null && !shootout) {
    const missing = (missingClockReadings.get(game.id) || 0) + 1;
    missingClockReadings.set(game.id, missing);
    if (missing >= MISSING_CLOCK_READINGS_TO_RESET) {
      const displayMode = normalizeClockDisplayMode(match.clock);
      if (sync.period !== false) match.period = 'PRE_GAME';
      if (sync.additionalTime !== false) match.additionalTime = 0;
      if (sync.clock !== false) match.clock = { seconds: 0, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode };
    }
  } else missingClockReadings.delete(game.id);

  for (const side of ['home', 'away']) {
    if (sync[`${side}Team`] === false) continue;
    const name = cleanText(payload[`${side}Name`], 100);
    const crest = cleanText(payload[`${side}Crest`], 2000);
    if (name) teams[side].name = name;
    if (name && sync.abbreviations) teams[side].abbr = abbreviation(name, teams[side].abbr || (side === 'home' ? 'CAS' : 'FOR'));
    if (crest && sync.crests !== false) teams[side].crest = crest;
  }
  if (sync.competition !== false) {
    const competition = cleanText(payload.competition, 120);
    if (competition) match.competition = competition;
  }
  if (sync.redCards !== false) {
    const homeRedCards = finiteNumber(payload.redCardsHome ?? payload.homeRedCards);
    const awayRedCards = finiteNumber(payload.redCardsAway ?? payload.awayRedCards);
    if (homeRedCards !== null && awayRedCards !== null) {
      teams.home.redCards = Math.max(0, Math.min(9, Math.floor(homeRedCards)));
      teams.away.redCards = Math.max(0, Math.min(9, Math.floor(awayRedCards)));
    }
  }
  if (sync.period !== false && observedPeriod) {
    match.period = observedPeriod;
  }
  const timedPeriod = ['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(match.period);
  if (sync.clock !== false) {
    if (observedClock !== null) {
      const displayMode = normalizeClockDisplayMode(match.clock);
      if (timedPeriod) {
        const now = Date.now();
        const current = match.clock || {};
        const currentElapsed = current.running && current.startedAt && current.mode === 'countup'
          ? Math.max(0, Math.floor((now - Number(current.startedAt)) / 1000))
          : 0;
        const currentTotal = (Number(current.seconds) || 0) + currentElapsed;
        const sameMinuteReading = observedClock.precision === 'minutes'
          && current.running
          && current.startedAt
          && current.mode === 'countup'
          && Math.floor(currentTotal / 60) === Math.floor(observedClock.seconds / 60);
        match.clock = {
          seconds: sameMinuteReading ? current.seconds : observedClock.seconds,
          running: true,
          startedAt: sameMinuteReading ? current.startedAt : now,
          mode: 'countup',
          precision: 'seconds',
          displayMode
        };
      } else {
        match.clock = {
          seconds: observedClock.seconds,
          running: false,
          startedAt: null,
          mode: 'manual',
          precision: observedClock.precision,
          displayMode
        };
      }
    } else if (!timedPeriod && match.clock && match.clock.running) {
      match.clock = { ...match.clock, running: false, startedAt: null };
    }
  }
  if (sync.additionalTime !== false) {
    const additional = finiteNumber(payload.additionalTime);
    if (additional !== null) {
      if (additional > 0) match.additionalTime = Math.max(0, Math.floor(additional));
      else if (!timedPeriod) match.additionalTime = 0;
    }
  }
  applyAutomaticLineups(game, payload.lineups, payload);
  applyAutomaticSubstitutions(game, payload, isFirstReading);
  applyAutomaticGoalsAndScore(game, payload, isFirstReading);
  return { accepted: true, applied: true, gameId: game.id };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${port}`}`);
    const localRequest = isLoopback(req);
    const publicPath = remotePublicPath(url.pathname);
    if (publicPath) allowCors(res, '*');
    if (req.method === 'OPTIONS') {
      if (publicPath) return send(res, 204);
      if (!localRequest) return send(res, 403, 'Acesso remoto não permitido.');
      const access = localAccess(req, url.pathname);
      if (!access || !access.cors) return send(res, 403, 'Origem da requisição não autorizada.');
      allowCors(res, access.cors);
      return send(res, 204);
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/request') {
      if (!state.remote || !state.remote.enabled) return sendJson(res, 403, { ok: false, message: 'Acesso remoto desativado no Placar Studio.' });
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const deviceId = cleanText(body.deviceId, 120);
      if (!/^[a-z0-9._:-]{8,120}$/i.test(deviceId)) return sendJson(res, 400, { ok: false, message: 'Identificação do dispositivo inválida.' });
      prunePairings();
      for (const [id, pairing] of pendingPairings) {
        if (pairing.deviceId === deviceId) pendingPairings.delete(id);
      }
      const pairingId = crypto.randomBytes(24).toString('hex');
      pendingPairings.set(pairingId, {
        pairingId,
        deviceId,
        name: cleanText(body.name, 80) || 'Dispositivo remoto',
        platform: cleanText(body.platform, 40) || 'Desconhecido',
        requestedAt: Date.now(),
        expiresAt: Date.now() + 5 * 60 * 1000,
        address: clientAddress(req),
        status: 'pending'
      });
      return sendJson(res, 202, { ok: true, pairingId, status: 'pending', serverName: state.remote.name });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/status') {
      if (!state.remote || !state.remote.enabled) return sendJson(res, 403, { ok: false, status: 'disabled', message: 'Acesso remoto desativado.' });
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const pairingId = cleanText(body.pairingId, 80);
      prunePairings();
      const pairing = pendingPairings.get(pairingId);
      if (!pairing) return sendJson(res, 404, { ok: false, status: 'expired', message: 'Pedido expirado. Solicite autorização novamente.' });
      if (pairing.status === 'approved') return sendJson(res, 200, { ok: true, status: 'approved', token: pairing.token, deviceId: pairing.deviceId, serverName: state.remote.name });
      if (pairing.status === 'rejected') return sendJson(res, 200, { ok: true, status: 'rejected', message: 'O pedido foi recusado no computador principal.' });
      return sendJson(res, 200, { ok: true, status: 'pending', serverName: state.remote.name });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/heartbeat') {
      const device = authenticatedDevice(req);
      if (!device) return sendJson(res, 401, { ok: false, message: 'Dispositivo não autorizado.' });
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const source = feederSource('device', device.id);
      const assignment = assignmentFor(body.targetGameId, source, false);
      touchDevice(device, req, { gameId: assignment && assignment.gameId, status: assignment && assignment.active ? 'Alimentador ativo' : 'Em espera' });
      return sendJson(res, 200, { ok: true, serverName: state.remote.name, revision: state.revision, games: gameDirectory(), assignment });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/link') {
      const device = authenticatedDevice(req);
      if (!device) return sendJson(res, 401, { ok: false, message: 'Dispositivo não autorizado.' });
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const game = gameItems().find(item => item.id === cleanText(body.targetGameId || body.gameId, 50));
      if (!game) return sendJson(res, 404, { ok: false, message: 'Jogo não encontrado.' });
      const changed = updateGameUrl(game, body.url, `device:${device.id}`);
      if (changed) commit();
      const assignment = assignmentFor(game.id, feederSource('device', device.id), false);
      touchDevice(device, req, { gameId: game.id, status: 'Link sincronizado' });
      return sendJson(res, 200, { ok: true, changed, revision: state.revision, games: gameDirectory(), assignment });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/flashscore') {
      const device = authenticatedDevice(req);
      if (!device) return sendJson(res, 401, { ok: false, message: 'Dispositivo não autorizado.' });
      const payload = JSON.parse(await readBody(req, 1024 * 1024) || '{}');
      const targetGameId = cleanText(payload.targetGameId || payload.gameId, 40);
      const result = applyFlashscore(payload, targetGameId, feederSource('device', device.id));
      touchDevice(device, req, { gameId: result.gameId || targetGameId, status: result.accepted ? 'Flashscore conectado' : result.reason });
      if (result.accepted) commit();
      return sendJson(res, 200, { ok: true, ...result, revision: state.revision });
    }

    if (!localRequest) return send(res, 403, 'Este recurso só pode ser aberto no computador principal.');
    const access = localAccess(req, url.pathname);
    if (!access) return send(res, 403, 'Origem da requisição não autorizada.');
    if (access.cors) allowCors(res, access.cors);

    if (req.method === 'GET' && url.pathname === '/api/remote-panel/status') {
      return sendJson(res, 200, { ok: true, ...remotePanelTunnel.snapshot() });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote-panel/start') {
      try {
        const tunnel = await remotePanelTunnel.start();
        return sendJson(res, 200, { ok: true, ...tunnel });
      } catch (error) {
        return sendJson(res, 503, { ok: false, message: error.message, ...remotePanelTunnel.snapshot() });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/remote-panel/stop') {
      const response = { ok: true, active: false, phase: 'off', detail: 'Encerrando o link público…', url: '' };
      setTimeout(() => remotePanelTunnel.stop().catch(() => {}), 100);
      return sendJson(res, 202, response);
    }

    if (req.method === 'GET' && url.pathname === '/api/remote/devices') return sendJson(res, 200, remoteDevicesSnapshot());

    if (req.method === 'POST' && url.pathname === '/api/remote/approve') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const pairingId = cleanText(body.pairingId, 80);
      prunePairings();
      const pairing = pendingPairings.get(pairingId);
      if (!pairing || pairing.status !== 'pending') return sendJson(res, 404, { ok: false, message: 'Pedido não encontrado ou expirado.' });
      const token = crypto.randomBytes(32).toString('base64url');
      const devices = (state.remote.devices || []).filter(device => device.id !== pairing.deviceId);
      devices.push({
        id: pairing.deviceId,
        name: pairing.name,
        platform: pairing.platform,
        tokenHash: tokenHash(token),
        approvedAt: Date.now()
      });
      state.remote.devices = devices;
      Object.assign(pairing, { status: 'approved', token, expiresAt: Date.now() + 2 * 60 * 1000 });
      commit();
      return sendJson(res, 200, { ok: true, devices: remoteDevicesSnapshot() });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/reject') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const pairing = pendingPairings.get(cleanText(body.pairingId, 80));
      if (!pairing || pairing.status !== 'pending') return sendJson(res, 404, { ok: false, message: 'Pedido não encontrado ou expirado.' });
      Object.assign(pairing, { status: 'rejected', expiresAt: Date.now() + 2 * 60 * 1000 });
      return sendJson(res, 200, { ok: true, devices: remoteDevicesSnapshot() });
    }

    if (req.method === 'POST' && url.pathname === '/api/remote/revoke') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const deviceId = cleanText(body.deviceId, 120);
      const before = state.remote.devices.length;
      state.remote.devices = state.remote.devices.filter(device => device.id !== deviceId);
      deviceActivity.delete(deviceId);
      if (state.remote.devices.length !== before) commit();
      return sendJson(res, 200, { ok: true, devices: remoteDevicesSnapshot() });
    }

    if (req.method === 'GET' && url.pathname === '/api/games') {
      return sendJson(res, 200, { ok: true, revision: state.revision, games: gameDirectory() });
    }

    if (req.method === 'GET' && url.pathname === '/api/windows-feeder/assignments') {
      const source = feederSource('windows', 'windows');
      const maximum = state.windowsFeeder && state.windowsFeeder.maxConcurrent || 6;
      const assignments = gameItems()
        .filter(game => ['auto', 'windows'].includes(game.flashscore.feederMode) && flashscoreIdentity(game.flashscore.url))
        .map(game => assignmentFor(game.id, source, false))
        .filter(assignment => assignment && assignment.active)
        .slice(0, maximum);
      return sendJson(res, 200, { ok: true, enabled: Boolean(state.windowsFeeder && state.windowsFeeder.enabled), revision: state.revision, assignments });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/report') {
      const body = JSON.parse(await readBody(req, 256 * 1024) || '{}');
      const reports = Array.isArray(body.games) ? body.games : [];
      const now = Date.now();
      for (const report of reports) {
        if (!safeObject(report)) continue;
        const gameId = cleanText(report.gameId, 50);
        if (!gameItems().some(game => game.id === gameId)) continue;
        windowsFeederReports.set(gameId, {
          status: cleanText(report.status, 80), page: cleanText(report.page, 2000), message: cleanText(report.message, 160), updatedAt: now
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/windows-feeder/status') return sendJson(res, 200, windowsFeederSnapshot());

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/restart') {
      syncWindowsFeederProcess(true);
      return sendJson(res, 200, { ok: true, ...windowsFeederSnapshot() });
    }

    if (req.method === 'POST' && url.pathname === '/api/catalog/flashscore-team-preview') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const sourceUrl = normalizeFlashscoreTeamUrl(body.url);
      if (!sourceUrl) return sendJson(res, 400, { ok: false, message: 'Cole um link válido da página de um time no Flashscore.' });
      if (process.platform !== 'win32') return sendJson(res, 501, { ok: false, message: 'A importação automática usa o Microsoft Edge e está disponível no pacote para Windows.' });
      const imported = await runTeamImporter(sourceUrl);
      return sendJson(res, 200, { ok: true, team: sanitizeTeamImport(imported, sourceUrl) });
    }

    if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state);
    if (req.method === 'GET' && url.pathname === '/api/fonts') {
      const fonts = fs.readdirSync(fontsRoot).filter(name => safeFontName(name) && fs.statSync(path.join(fontsRoot, name)).isFile()).sort((a, b) => a.localeCompare(b));
      return sendJson(res, 200, { fonts });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/user-fonts/')) {
      let name = '';
      try { name = decodeURIComponent(url.pathname.slice('/user-fonts/'.length)); } catch { name = ''; }
      const file = safeFontName(name) ? path.join(fontsRoot, name) : '';
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Fonte não encontrada.');
      res.writeHead(200, { 'Content-Type': fontTypes[path.extname(name).toLowerCase()], 'Cache-Control': 'no-store, max-age=0' });
      return res.end(fs.readFileSync(file));
    }

    if (req.method === 'POST' && url.pathname === '/api/patch') {
      const patch = JSON.parse(await readBody(req, 120 * 1024 * 1024) || '{}');
      const remoteWasEnabled = Boolean(state.remote && state.remote.enabled);
      const previousUrls = new Map(gameItems().map(game => [game.id, {
        url: cleanText(game.flashscore && game.flashscore.url, 2000),
        revision: Math.max(0, Number(game.flashscore && game.flashscore.urlRevision) || 0)
      }]));
      deepMerge(state, patch);
      migrateState(state);
      if (remoteWasEnabled && !state.remote.enabled) {
        pendingPairings.clear();
        deviceActivity.clear();
      }
      for (const game of gameItems()) {
        const previous = previousUrls.get(game.id);
        const previousUrl = previous && previous.url || '';
        const nextUrl = cleanText(game.flashscore && game.flashscore.url, 2000);
        if ((!previous && nextUrl) || (previous && previousUrl !== nextUrl)) {
          game.flashscore.urlRevision = (previous ? previous.revision : 0) + 1;
          game.flashscore.urlUpdatedAt = Date.now();
          game.flashscore.urlUpdatedBy = 'panel';
          feederLeases.delete(game.id);
          resetFlashscoreMatch(game, flashscoreIdentity(nextUrl) ? 'Aguardando a página selecionada' : 'Selecione o link do jogo');
        }
      }
      const primary = primaryGame();
      if (safeObject(patch.match)) deepMerge(primary.match, patch.match);
      if (safeObject(patch.teams)) deepMerge(primary.teams, patch.teams);
      if (safeObject(patch.penalties)) deepMerge(primary.penalties, patch.penalties);
      if (safeObject(patch.lineups)) primary.lineups = normalizeLineups(deepMerge(primary.lineups, clone(patch.lineups)));
      commit();
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/state') {
      const next = JSON.parse(await readBody(req, 160 * 1024 * 1024) || '{}');
      if (!safeObject(next) || !safeObject(next.match) || !safeObject(next.teams) || !safeObject(next.visual)) return send(res, 400, 'Backup inválido.');
      state = next;
      migrateState(state);
      pendingPairings.clear();
      deviceActivity.clear();
      feederLeases.clear();
      windowsFeederReports.clear();
      missingClockReadings.clear();
      commit();
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      state = readJson(defaultStatePath);
      migrateState(state);
      pendingPairings.clear();
      deviceActivity.clear();
      feederLeases.clear();
      windowsFeederReports.clear();
      missingClockReadings.clear();
      commit();
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/flashscore') {
      const payload = JSON.parse(await readBody(req, 1024 * 1024) || '{}');
      const source = feederSource(
        payload.sourceType || 'browser',
        payload.sourceId || payload.feederDeviceId || (payload.sourceType === 'windows' ? 'windows' : 'local')
      );
      const result = applyFlashscore(payload, payload.targetGameId || payload.gameId, source);
      if (result.accepted) commit();
      return sendJson(res, 200, { ok: true, ...result, revision: state.revision });
    }

    if (url.pathname.startsWith('/api/')) return send(res, 404, 'Rota não encontrada.');
    if (req.method !== 'GET') return send(res, 405, 'Método não permitido.');

    const requestPath = decodeURIComponent(url.pathname === '/' ? '/control.html' : url.pathname);
    const file = path.resolve(publicRoot, `.${requestPath}`);
    if (!file.startsWith(`${path.resolve(publicRoot)}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Arquivo não encontrado.');
    return send(res, 200, fs.readFileSync(file), mime[path.extname(file).toLowerCase()] || 'application/octet-stream');
  } catch (error) {
    return send(res, 500, `Erro no servidor: ${error.message}`);
  }
});

function syncWindowsFeederProcess(forceRestart = false) {
  const shouldRun = process.platform === 'win32'
    && Boolean(state.windowsFeeder && state.windowsFeeder.enabled && state.windowsFeeder.autoStart)
    && process.env.NO_WINDOWS_FEEDER !== '1';
  if (windowsFeederRestartTimer) {
    clearTimeout(windowsFeederRestartTimer);
    windowsFeederRestartTimer = null;
  }
  if ((forceRestart || !shouldRun) && windowsFeederProcess) {
    try { windowsFeederProcess.kill(); } catch {}
    windowsFeederProcess = null;
    windowsFeederReports.clear();
  }
  if (!shouldRun || windowsFeederProcess) return;
  const script = path.join(root, 'windows-feeder', 'manager.js');
  if (!fs.existsSync(script)) return;
  windowsFeederProcess = spawn(process.execPath, [script], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore'],
    env: { ...process.env, PLACAR_SERVER_URL: `http://127.0.0.1:${port}` }
  });
  const child = windowsFeederProcess;
  child.once('exit', () => {
    if (windowsFeederProcess !== child) return;
    windowsFeederProcess = null;
    windowsFeederReports.clear();
    if (state.windowsFeeder && state.windowsFeeder.enabled && process.env.NO_WINDOWS_FEEDER !== '1') {
      windowsFeederRestartTimer = setTimeout(() => syncWindowsFeederProcess(), 3000);
    }
  });
}

function cleanup() {
  if (windowsFeederRestartTimer) clearTimeout(windowsFeederRestartTimer);
  windowsFeederRestartTimer = null;
  try { if (windowsFeederProcess) windowsFeederProcess.kill(); } catch {}
  windowsFeederProcess = null;
  try { if (discoverySocket) discoverySocket.close(); } catch {}
  discoverySocket = null;
  remotePanelTunnel.stop({ emit: false }).catch(() => {});
  try { if (fs.existsSync(pidPath) && Number(fs.readFileSync(pidPath, 'utf8')) === process.pid) fs.unlinkSync(pidPath); } catch {}
}

function startDiscovery() {
  discoverySocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  discoverySocket.on('error', error => console.warn(`Descoberta automática indisponível na porta ${discoveryPort}: ${error.message}`));
  discoverySocket.on('message', (message, remote) => {
    if (!state.remote || !state.remote.enabled || message.toString('utf8').trim() !== discoveryMessage) return;
    const response = Buffer.from(JSON.stringify({
      service: 'placar-studio-live',
      protocol: 1,
      name: state.remote.name,
      port,
      pairing: 'approval'
    }));
    discoverySocket.send(response, remote.port, remote.address, () => {});
  });
  discoverySocket.bind(discoveryPort, '0.0.0.0', () => {
    try { discoverySocket.setBroadcast(true); } catch {}
  });
}

server.listen(port, '0.0.0.0', () => {
  fs.writeFileSync(pidPath, String(process.pid));
  const control = `http://127.0.0.1:${port}/control.html`;
  startDiscovery();
  syncWindowsFeederProcess();
  console.log(`Placar Studio Live 1.0.40\nControle: ${control}\nOverlay: http://127.0.0.1:${port}/overlay.html`);
  if (process.env.NO_OPEN !== '1') {
    const command = process.platform === 'win32' ? `start "" "${control}"` : process.platform === 'darwin' ? `open "${control}"` : `xdg-open "${control}"`;
    exec(command, () => {});
  }
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error(`A porta ${port} já está sendo usada.`);
  else console.error(error);
  cleanup();
  process.exitCode = 1;
});

process.on('exit', cleanup);
process.on('SIGINT', async () => {
  await remotePanelTunnel.stop({ emit: false });
  server.close(() => process.exit(0));
});
process.on('SIGTERM', async () => {
  await remotePanelTunnel.stop({ emit: false });
  server.close(() => process.exit(0));
});

module.exports = {
  normalizePeriod, parseClock, parseClockReading, abbreviation, deepMerge, flashscoreIdentity,
  normalizeFlashscoreTeamUrl, sanitizeTeamImport, sameFlashscoreMatch, migrateState, newGame
};
