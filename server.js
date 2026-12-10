'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dgram = require('dgram');
const { isDeepStrictEqual } = require('node:util');
const { exec, spawn } = require('child_process');
const { RemotePanelTunnel } = require('./remote-panel-tunnel');
const { createZipStream } = require('./zip-export');
const RoundFeed = require('./public/js/round-feed');
const { registerCalendar } = require('./public/js/catalog-matches');
const CupFeed = require('./public/js/cup-feed');
const EventCentral = require('./public/js/event-central');
const Suspension = require('./public/js/suspension-rules');
const { roundNamePt } = require('./public/js/round-names');
const GloboVinheta = require('./public/js/globo-vinheta');
const BoardModel = require('./public/js/board-model');
const YoutubeTracks = require('./youtube-tracks');
const EVENTS_LIMIT = 200;

const root = __dirname;
const publicRoot = path.join(root, 'public');
const dataRoot = process.env.PLACAR_DATA_ROOT ? path.resolve(process.env.PLACAR_DATA_ROOT) : path.join(root, 'data');
// Imagens baixadas pelo proxy (escudos, fotos dos jogadores): reaproveitadas sem internet e sem esperar.
const IMAGE_CACHE_DIR = path.join(dataRoot, 'image-cache');
const roblox = require('./roblox-players').create({ folder: path.join(dataRoot, 'roblox') });
const statePath = path.join(dataRoot, 'state.json');
const fontsRoot = path.join(dataRoot, 'fonts');
const fontTypes = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
// Trilhas de gol: áudio enviado pelo painel (nome gerado trk_<hex>.<ext>), até 30 MB cada.
const tracksRoot = path.join(dataRoot, 'trilhas');
const trackTypes = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const TRACK_LIMIT = 30 * 1024 * 1024;
// yt-dlp para baixar trilhas do YouTube (fica fora do Exportar pacote; cada um baixa o seu na primeira vez).
const ytdlpPath = () => process.env.PLACAR_YTDLP ? path.resolve(process.env.PLACAR_YTDLP) : path.join(dataRoot, 'ferramentas', 'yt-dlp.exe');
let youtubeBusy = false;
const defaultStatePath = path.join(root, 'data', 'default-state.json');
const pidPath = path.join(dataRoot, 'server.pid');
const port = Math.max(1, Math.min(65535, Number(process.env.PORT) || 4567));
const discoveryPort = Math.max(1, Math.min(65535, Number(process.env.PLACAR_DISCOVERY_PORT) || 4568));
const discoveryMessage = 'PLACAR_STUDIO_DISCOVER_V1';
const pendingPairings = new Map();
const deviceActivity = new Map();
const feederLeases = new Map();
const windowsFeederReports = new Map();
const defaultChatUrl = 'https://botrix.live/widgets/chat/?bid=SVP4I0OtKcIpXTtXgkw1Tw&bots=true&emojis=true&hideCommands=false&hideMessages=true&hideMessagesSeconds=200&widgetSize=20&trovo=false&twitch=false&youtube=false&kick=true&platformIcon=false&theme=carbon&ignoredUsers=&streamTogether=true&cheer=true&pointsReward=false&animation=slideIn&showTimestamp=false&shadowThickness=1';
let discoverySocket = null;
let windowsFeederProcess = null;
let windowsFeederRestartTimer = null;
// Ponte do OBS: o painel aberto pelo link de fora usa o OBS deste computador.
const obsBridge = require('./obs-bridge').create({ folder: dataRoot, port, replays: () => ((state.mesa || {}).replays || []).map(item => String(item && item.path || '')) });
const remotePanelTunnel = new RemotePanelTunnel({ rootDirectory: root, originPort: port, onUpgrade: obsBridge.handleUpgrade, onClose: obsBridge.closeAll });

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
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4'
};

// Carregado por um teste (require), o servidor não lê nem grava a pasta de dados: na pasta principal ela é o placar
// de verdade do usuário. Só o programa rodando (node server.js) usa o data/state.json.
const isMain = require.main === module;
if (isMain) {
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.mkdirSync(fontsRoot, { recursive: true });
  fs.mkdirSync(tracksRoot, { recursive: true });
  if (!fs.existsSync(statePath)) fs.copyFileSync(defaultStatePath, statePath);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

let state;
try { state = readJson(isMain ? statePath : defaultStatePath); }
catch { state = readJson(defaultStatePath); }

let pendingWriteTimer = null;
let hasPendingWrite = false;

function atomicWrite() {
  if (!isMain) return;
  if (pendingWriteTimer) {
    clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
  }
  hasPendingWrite = false;
  const temporary = `${statePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  try {
    fs.renameSync(temporary, statePath);
  } catch (err) {
    if (['EPERM', 'EBUSY'].includes(err.code)) {
      try {
        fs.copyFileSync(temporary, statePath);
      } finally {
        try { fs.unlinkSync(temporary); } catch {}
      }
    } else {
      try { fs.unlinkSync(temporary); } catch {}
      throw err;
    }
  }
}

function scheduleWrite(delayMs = 15000) {
  if (!isMain) return;
  hasPendingWrite = true;
  if (pendingWriteTimer) return;
  pendingWriteTimer = setTimeout(() => {
    pendingWriteTimer = null;
    if (hasPendingWrite) {
      try { atomicWrite(); } catch {}
    }
  }, delayMs);
  if (pendingWriteTimer.unref) pendingWriteTimer.unref();
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function defaultMatch() {
  return {
    competition: 'CAMPEONATO', competitionLogo: '', catalogCompetitionId: '', period: 'PRE_GAME', scoreHome: 0, scoreAway: 0,
    aggregateEnabled: false, aggregateHomeBase: 0, aggregateAwayBase: 0, additionalTime: 0, halfMinutes: 45, extraMinutes: 15, playersPerSide: 11,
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
    home: { name: 'TIME DA CASA', abbr: 'CAS', primary: '#e33b2f', secondary: '#111111', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0, source: 'sofascore' },
    away: { name: 'TIME VISITANTE', abbr: 'FOR', primary: '#1769d2', secondary: '#ffffff', textColor: '#ffffff', crest: '', catalogTeamId: '', redCards: 0, source: 'sofascore' }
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
    .map(position => ({ number: '', name: '', position, captain: false, yellowCards: 0 }));
}

const lineupSources = ['sofascore', 'catalog', 'manual'];

function defaultLineupTeam() {
  return { source: 'sofascore', formation: '4-3-3', coach: '', coachId: '', coachPhoto: '', catalogTeamId: '', starters: defaultLineupStarters(), bench: [], benchMax: 12 };
}

function defaultLineups() {
  return {
    sourceMode: 'sofascore', sync: true, lastUpdate: 0, lastStatus: 'Aguardando escalações do SofaScore',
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
    catalogPlayerId: cleanId(value.catalogPlayerId || fallback.catalogPlayerId),
    externalId: cleanText(value.externalId || fallback.externalId, 100),
    number: cleanText(value.number !== undefined ? value.number : fallback.number, 4),
    name: cleanText(value.name || fallback.name, 80),
    position: normalizePlayerPosition(value.position, fallback.position),
    photo: cleanImage(value.photo || fallback.photo),
    captain: Boolean(value.captain !== undefined ? value.captain : fallback.captain),
    yellowCards: Math.max(0, Math.min(3, parseInt(value.yellowCards !== undefined ? value.yellowCards : fallback.yellowCards, 10) || 0))
  };
}

function lineupBenchMax(value) {
  const number = parseInt(value, 10);
  return Number.isInteger(number) && number >= 0 && number <= 24 ? number : 12;
}

function normalizeLineupTeam(source, fallbackSource = 'sofascore') {
  const value = safeObject(source) ? source : {};
  const defaults = defaultLineupTeam();
  const incomingStarters = Array.isArray(value.starters) ? value.starters.slice(0, 11) : [];
  const starters = defaults.starters.map((fallback, index) => normalizeLineupPlayer(incomingStarters[index], fallback));
  // Máximo de reservas (passo Escalação): 0 a 24, começa em 12.
  const benchMax = lineupBenchMax(value.benchMax);
  const bench = (Array.isArray(value.bench) ? value.bench : []).slice(0, benchMax).map(player => normalizeLineupPlayer(player));
  return {
    benchMax,
    source: lineupSources.includes(value.source) ? value.source : fallbackSource,
    formation: cleanText(value.formation, 20) || defaults.formation,
    coach: cleanText(value.coach, 100),
    coachId: cleanId(value.coachId),
    coachPhoto: cleanImage(value.coachPhoto),
    catalogTeamId: cleanId(value.catalogTeamId),
    // Elenco do Banco na hora em que foi carregado (para saber quem é novo).
    rosterIds: uniqueIds(value.rosterIds, 200),
    starters,
    bench,
    // Substituição: quem saiu e as levas para o Desfazer.
    subbedOff: (Array.isArray(value.subbedOff) ? value.subbedOff : []).slice(-24).map(player => normalizeLineupPlayer(player)),
    subLog: (Array.isArray(value.subLog) ? value.subLog : []).slice(-10).filter(safeObject).map(entry => ({
      pairs: (Array.isArray(entry.pairs) ? entry.pairs : []).filter(safeObject)
        // slot -1: troca registrada antes de a escalação chegar (é reaplicada quando o time for preenchido).
        .filter(pair => Number.isInteger(pair.slot) && pair.slot >= -1 && pair.slot <= 10 && Number.isInteger(pair.benchIndex) && pair.benchIndex >= -1 && pair.benchIndex <= 23)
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
    ? value.sourceMode : value.sync === false ? 'manual' : 'sofascore';
  if (legacyMode === 'sofascore' && value.sync === false) legacyMode = 'manual';
  if (legacyMode === 'manual' && value.sync === true) legacyMode = 'sofascore';
  const home = normalizeLineupTeam(value.home, legacyMode);
  const away = normalizeLineupTeam(value.away, legacyMode);
  return {
    sourceMode: home.source === away.source ? home.source : 'mixed',
    sync: home.source === 'sofascore' || away.source === 'sofascore',
    lastUpdate: Math.max(0, Math.floor(Number(value.lastUpdate) || 0)),
    lastStatus: cleanText(value.lastStatus, 140) || 'Aguardando escalações do SofaScore',
    home,
    away
  };
}

// Banco em árvore: Mundo (fixo) → continentes → países, mais Outros (fixo). Times e seleções moram no país;
// competições, no lugar a que pertencem. O Banco novo nasce com os continentes.
const PLACE_ROOTS = ['world', 'other'];
const playersPerSide = value => { const number = Math.round(Number(value)); return Number.isFinite(number) && number >= 3 && number <= 11 ? number : 11; };
const TEAM_CATEGORIES = ['principal', 'feminino', 'sub-23', 'sub-20', 'sub-17', 'sub-15'];
const DEFAULT_CONTINENTS = [
  ['continent_africa', 'África'], ['continent_america_norte', 'América do Norte e Central'], ['continent_america_sul', 'América do Sul'],
  ['continent_asia', 'Ásia'], ['continent_europa', 'Europa'], ['continent_oceania', 'Oceania']
];

function defaultCatalog() {
  return {
    version: 2,
    places: DEFAULT_CONTINENTS.map(([id, name]) => ({ id, kind: 'continent', name, flag: '', parentId: 'world' })),
    competitions: [],
    teams: [],
    players: [],
    coaches: []
  };
}

// Banco de antes da árvore (continentes, entidades, países e federações em listas): vai para um arquivo de backup
// e o novo começa vazio. Dispara pela falta da lista de lugares, nunca pela versão (patch antigo não apaga nada).
function migrateOldCatalog(value) {
  if (safeObject(value.catalog) && Array.isArray(value.catalog.places)) return false;
  const old = safeObject(value.catalog) ? value.catalog : null;
  const hasContent = old && ['continents', 'organizations', 'countries', 'federations', 'competitions', 'teams', 'players', 'coaches']
    .some(key => Array.isArray(old[key]) && old[key].length);
  if (hasContent && (isMain || process.env.PLACAR_DATA_ROOT)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try { fs.writeFileSync(path.join(dataRoot, `catalog-antes-da-arvore-${stamp}.json`), JSON.stringify(old, null, 2)); } catch {}
  }
  value.catalog = defaultCatalog();
  return true;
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
const STANDINGS_TIEBREAKERS = ['wins', 'goalDiff', 'goalsFor', 'fewerAgainst', 'fewerLosses', 'headToHead'];
const EXTERNAL_PLATFORMS = ['sofascore'];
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
  const plan = normalizeFormatPlan(value.plan);
  return { template: STANDINGS_TEMPLATES.includes(value.template) ? value.template : 'blank', points: { win: pointValue(points.win, 3), draw: pointValue(points.draw, 1) }, tiebreakers, zones, groups, ...(plan ? { plan } : {}) };
}
// Formato didático (aba Formato): desenho, times por grupo, quem passa direto, terceiros e o que acontece com eles.
// Competição antiga não tem "plan" e continua igual.
function normalizeFormatPlan(source) {
  if (!safeObject(source)) return null;
  const int = (raw, min, max, fallback) => Number.isInteger(Number(raw)) && raw !== '' && raw !== null ? Math.max(min, Math.min(max, Number(raw))) : fallback;
  return {
    kind: ['league', 'groups', 'cup', 'league_cup'].includes(source.kind) ? source.kind : 'groups',
    teamsPerGroup: int(source.teamsPerGroup, 2, 40, 4),
    direct: int(source.direct, 0, 40, 2),
    thirds: int(source.thirds, 0, 32, 0),
    thirdsMode: ['direct', 'playoff', 'none'].includes(source.thirdsMode) ? source.thirdsMode : 'direct',
    groupLegs: Number(source.groupLegs) === 2 ? 2 : 1
  };
}
function optionalPoints(value, min, max) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '' || !Number.isFinite(Number(value))) return null;
  return Math.max(min, Math.min(max, Math.trunc(Number(value))));
}
function normalizeStandingsTables(source, keys) {
  const value = safeObject(source) ? source : {};
  const tables = {};
  keys.forEach(key => {
    if (!Array.isArray(value[key])) return;
    const seen = new Set();
    tables[key] = value[key].filter(safeObject).slice(0, 64).map(row => {
      const adjust = optionalPoints(row.pointsAdjust, -99, 99);
      const fixed = optionalPoints(row.pointsFixed, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
      return { teamId: cleanId(row.teamId), w: tableCount(row.w), d: tableCount(row.d), l: tableCount(row.l), gf: tableCount(row.gf), ga: tableCount(row.ga),
        ...(adjust ? { pointsAdjust: adjust } : {}), ...(fixed !== null ? { pointsFixed: fixed } : {}),
        ...(cleanText(row.guaranteed, 40) ? { guaranteed: cleanText(row.guaranteed, 40) } : {}) };
    })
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

// Une mudanças de abas diferentes. Cada resultado só pode trocar o valor que o
// operador viu, ou repetir um valor já salvo (a resposta pode se perder na rede).
function mergeCompetitionChanges(current, changes, teamIds) {
  if (!Array.isArray(changes)) return null;
  const result = new Map(current.map(item => [item.id, item]));
  for (const edit of changes) {
    if (!safeObject(edit) || !edit.id || (edit.before !== null && edit.before?.id !== edit.id) || (edit.after !== null && edit.after?.id !== edit.id)) return null;
    const { id, before, after } = edit;
    const stored = result.get(id) || null;
    if (isDeepStrictEqual(stored, after)) continue;
    if (!stored || !after || !before) {
      if (!isDeepStrictEqual(stored, before)) return null;
      if (after) result.set(id, after); else result.delete(id);
      continue;
    }
    if (stored.tableMode !== before.tableMode && !isDeepStrictEqual(before.matches, after.matches)) return null;
    const merged = { ...stored };
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) return null;
      if (key === 'matches' || isDeepStrictEqual(before[key], after[key])) continue;
      if (!isDeepStrictEqual(stored[key], before[key]) && !isDeepStrictEqual(stored[key], after[key])) return null;
      if (Object.hasOwn(after, key)) merged[key] = after[key]; else delete merged[key];
    }
    const previous = new Map((before.matches || []).map(match => [match.id, match]));
    const wanted = new Map((after.matches || []).map(match => [match.id, match]));
    const matches = new Map((stored.matches || []).map(match => [match.id, match]));
    for (const key of new Set([...previous.keys(), ...wanted.keys()])) {
      const old = previous.get(key), next = wanted.get(key), actual = matches.get(key);
      if (isDeepStrictEqual(old, next) || isDeepStrictEqual(actual, next)) continue;
      if (!isDeepStrictEqual(actual, old)) return null;
      if (next) matches.set(key, next); else matches.delete(key);
    }
    merged.matches = [...matches.values()];
    if (merged.matches.some(m => m.seasonId && !sameEdition(m, selectedSeason(merged)))) return null;
    if (normalizeMatches(merged.matches, teamIds, merged.format?.groups || []).length !== merged.matches.length) return null;
    result.set(id, merged);
  }
  return [...result.values()];
}

function normalizeMatches(source, teamIds, groups) {
  const games = [], ids = new Set(), events = new Set(), occupied = new Set();
  const validGroups = new Set(['main', ...groups.map(group => group.id)]);
  const score = raw => (typeof raw === 'number' || typeof raw === 'string') && /^\d{1,2}$/.test(String(raw)) ? Number(raw) : null;
  for (const row of Array.isArray(source) ? source : []) {
    if (games.length >= 1000) break;
    if (!safeObject(row)) continue;
    const id = cleanId(row.id), groupId = cleanId(row.groupId) || 'main', round = Number(row.round);
    const homeId = cleanId(row.homeId), awayId = cleanId(row.awayId);
    const status = row.status;
    const homeScore = status === 'finished' ? score(row.homeScore) : null;
    const awayScore = status === 'finished' ? score(row.awayScore) : null;
    const eventId = providerId(row.eventId);
    if (!id || ids.has(id) || (eventId && events.has(eventId)) || !validGroups.has(groupId) ||
        !Number.isSafeInteger(round) || round < 1 || round > 1000 || !teamIds.has(homeId) || !teamIds.has(awayId) ||
        homeId === awayId || !['pending','finished','notPlayed'].includes(status) ||
        (status === 'finished' && (homeScore === null || awayScore === null))) continue;
    const slots = [homeId, awayId].map(team => JSON.stringify([round, team]));
    if (slots.some(slot => occupied.has(slot))) continue;
    slots.forEach(slot => occupied.add(slot));
    ids.add(id);
    if (eventId) events.add(eventId);
    const timestamp = Number(row.startAt);
    const stadium = cleanText(row.stadium, 60);
    const city = cleanText(row.city, 40);
    const whenLabel = cleanText(row.whenLabel, 36);
    games.push({ id, round, groupId, homeId, awayId, ...(eventId && providerId(row.seasonId) && providerId(row.tournamentId) ? { seasonId: String(row.seasonId), tournamentId: String(row.tournamentId) } : {}), startAt: Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= 253402300799 ? timestamp : 0,
      ...(stadium ? { stadium } : {}), ...(city ? { city } : {}), ...(whenLabel ? { whenLabel } : {}),
      status, homeScore, awayScore, source: row.source === 'sofascore' ? 'sofascore' : 'manual', eventId });
  }
  return games;
}
// Mata-mata da copa: fases da fase de início até a final (3º lugar opcional, antes da final) e confrontos.
const KNOCKOUT_PHASES = [['r64', 32], ['r32', 16], ['r16', 8], ['qf', 4], ['sf', 2], ['final', 1]];
const KNOCKOUT_START = ['r64', 'r32', 'r16', 'qf', 'sf'];
const KNOCKOUT_LEGS = { r64: 1, r32: 1, r16: 2, qf: 2, sf: 2, final: 1, third: 1 };
function normalizeKnockout(source) {
  const value = safeObject(source) ? source : {};
  const legs = safeObject(value.legs) ? value.legs : {};
  const startPhase = KNOCKOUT_START.includes(value.startPhase) ? value.startPhase : 'r16';
  const thirdPlace = Boolean(value.thirdPlace);
  const rawTiebreaks = safeObject(value.tiebreaks) ? value.tiebreaks : {};
  const tiebreaks = Object.fromEntries(
    ['r64', 'r32', 'r16', 'qf', 'sf', 'third', 'final']
      .filter(k => ['none', 'penalties', 'extra_penalties', 'extra'].includes(rawTiebreaks[k]))
      .map(k => [k, rawTiebreaks[k]])
  );
  const knockout = {
    enabled: Boolean(value.enabled), startPhase,
    legs: Object.fromEntries(Object.entries(KNOCKOUT_LEGS).map(([key, fallback]) => [key, [1, 2].includes(Number(legs[key])) ? Number(legs[key]) : fallback])),
    ...(Object.keys(tiebreaks).length ? { tiebreaks } : {}),
    thirdPlace, ...(value.thirdPlaceMode === 'shared' && !thirdPlace ? { thirdPlaceMode: 'shared' } : {}),
    seeding: value.seeding === 'groups' ? 'groups' : 'manual', groupsFinished: value.groupsFinished === true, slots: {}, ties: {}
  };
  const slot = raw => {
    if (Number.isInteger(raw?.thirdRank) && raw.thirdRank >= 1 && raw.thirdRank <= 32) return { thirdRank: raw.thirdRank };
    if (Array.isArray(raw?.thirdFrom)) {
      const from = [...new Set(raw.thirdFrom.map(cleanId).filter(Boolean))].slice(0, 16);
      if (from.length) return { thirdFrom: from };
    }
    if (cleanId(raw?.group) && Number.isInteger(raw?.position) && raw.position >= 1 && raw.position <= 64) return { group: cleanId(raw.group), position: raw.position };
    return null;
  };
  for (const [key, count] of KNOCKOUT_PHASES) {
    if (Array.isArray(value.slots?.[key])) knockout.slots[key] = value.slots[key].slice(0, count).map(pair => ({ home: slot(pair?.home), away: slot(pair?.away) }));
  }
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
      const result = { id: `${key}_${index + 1}`, homeId: cleanId(tie.homeId), awayId: cleanId(tie.awayId), leg1: score(tie.leg1), leg2: score(tie.leg2), penalties: score(tie.penalties), winnerId: cleanId(tie.winnerId),
        startAt: Math.max(0, Math.floor(Number(tie.startAt) || 0)), nextLeg: [1, 2].includes(Number(tie.nextLeg)) ? Number(tie.nextLeg) : 0 };
      // Data e local de cada jogo do confronto (aba Chave). startAt/nextLeg seguem o próximo jogo sem placar.
      const when = raw => { const t = Math.floor(Number(raw) || 0); return t > 0 && t <= 253402300799 ? t : 0; };
      const twoLegs = (Number(knockout.legs[key]) || 1) === 2;
      const legs = [1, 2].filter(n => n === 1 || twoLegs);
      let detailed = false;
      legs.forEach(n => {
        const at = when(tie[`leg${n}At`]), venue = cleanText(tie[`leg${n}Venue`], 60);
        if (at) { result[`leg${n}At`] = at; detailed = true; }
        if (venue) { result[`leg${n}Venue`] = venue; detailed = true; }
      });
      if (detailed) {
        const next = legs.find(n => !result[`leg${n}`]);
        result.startAt = next ? (result[`leg${next}At`] || 0) : 0;
        result.nextLeg = next && result[`leg${next}At`] ? next : 0;
      }
      return result;
    });
  });
  return knockout;
}
function normalizeRound(source) {
  const value = safeObject(source) ? source : {};
  return {
    games: (Array.isArray(value.games) ? value.games : []).filter(safeObject).slice(0, 40).map((game, index) => {
      const startAt = Number(game.startAt);
      const stadium = cleanText(game.stadium, 60);
      const city = cleanText(game.city, 40);
      const whenLabel = cleanText(game.whenLabel, 36);
      return {
        id: cleanId(game.id) || `jogo_${index + 1}`, groupId: cleanId(game.groupId) || 'main', homeId: cleanId(game.homeId), awayId: cleanId(game.awayId),
        ...(Number.isInteger(Number(game.round)) && Number(game.round) >= 1 && Number(game.round) <= 1000 ? { round: Number(game.round) } : {}),
        ...(Number.isSafeInteger(startAt) && startAt > 0 && startAt <= 253402300799 ? { startAt } : {}),
        ...(stadium ? { stadium } : {}), ...(city ? { city } : {}), ...(whenLabel ? { whenLabel } : {}),
        homeScore: Math.max(0, Math.min(99, Math.floor(Number(game.homeScore) || 0))), awayScore: Math.max(0, Math.min(99, Math.floor(Number(game.awayScore) || 0))),
        status: ['pending', 'live', 'finished'].includes(game.status) ? game.status : 'pending', fromBroadcast: game.fromBroadcast === true
      };
    }).filter(game => game.homeId && game.awayId && game.homeId !== game.awayId)
  };
}

// Jogos da rodada vindos do SofaScore (lista do alimentador), com limites.
function normalizeRoundFeed(source) {
  if (!safeObject(source)) return undefined;
  const score = value => Math.max(0, Math.min(99, Math.floor(Number(value) || 0)));
  const color = value => (safeObject(value) ? { primary: cleanText(value.primary, 20), secondary: cleanText(value.secondary, 20), text: cleanText(value.text, 20) } : null);
  return {
    enabled: source.enabled !== false,
    source: 'sofascore',
    tournamentId: cleanText(source.tournamentId, 20),
    seasonId: cleanText(source.seasonId, 20),
    round: Math.max(0, Math.floor(Number(source.round) || 0)),
    updatedAt: Math.max(0, Math.floor(Number(source.updatedAt) || 0)),
    games: (Array.isArray(source.games) ? source.games : []).filter(safeObject).slice(0, 40).map(game => ({
      id: cleanId(game.id), eventId: cleanText(game.eventId, 20), groupId: cleanId(game.groupId) || 'main',
      homeId: cleanId(game.homeId), awayId: cleanId(game.awayId),
      homeName: cleanText(game.homeName, 80), awayName: cleanText(game.awayName, 80),
      homeAbbr: cleanText(game.homeAbbr, 8), awayAbbr: cleanText(game.awayAbbr, 8),
      homeScore: score(game.homeScore), awayScore: score(game.awayScore),
      status: ['pending', 'live', 'finished'].includes(game.status) ? game.status : 'pending',
      minute: Number.isFinite(Number(game.minute)) && game.minute !== null && game.minute !== '' ? Math.max(0, Math.floor(Number(game.minute))) : null,
      startAt: Math.max(0, Math.floor(Number(game.startAt) || 0)),
      homePen: optionalScore(game.homePen), awayPen: optionalScore(game.awayPen),
      homeAgg: optionalScore(game.homeAgg), awayAgg: optionalScore(game.awayAgg),
      winner: ['home', 'away'].includes(game.winner) ? game.winner : '',
      unknown: game.unknown === true || !cleanId(game.homeId) || !cleanId(game.awayId),
      homeBase: feedBase(game.homeBase), awayBase: feedBase(game.awayBase)
    })).filter(game => game.id && game.eventId),
    unknownTeams: normalizeUnknownTeams(source.unknownTeams)
  };
}

const feedBase = value => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.min(200, Math.floor(Number(value)))));

function normalizeUnknownTeams(source) {
  const color = value => (safeObject(value) ? { primary: cleanText(value.primary, 20), secondary: cleanText(value.secondary, 20), text: cleanText(value.text, 20) } : null);
  return (Array.isArray(source) ? source : []).filter(safeObject).slice(0, 40).map(team => ({
    externalId: cleanText(team.externalId, 20), name: cleanText(team.name, 80), abbr: cleanText(team.abbr, 8), colors: color(team.colors)
  })).filter(team => team.name);
}

// Tabela oficial pelo SofaScore: chave (começa desligada), quando atualizou e os times que faltam no Banco.
function normalizeOfficialFeed(source) {
  if (!safeObject(source)) return undefined;
  return { enabled: source.enabled === true, updatedAt: Math.max(0, Math.floor(Number(source.updatedAt) || 0)), unknownTeams: normalizeUnknownTeams(source.unknownTeams) };
}

// Número opcional (pênaltis, agregado): vazio continua vazio (null), não vira 0.
const optionalScore = value => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.min(99, Math.floor(Number(value)))));

const providerId = value => /^[1-9]\d{0,11}$/.test(String(value ?? '')) ? String(value) : '';

function selectedSeason(competition) {
  const item = competition && competition.sofaSeason;
  const tournamentId = providerId(competition?.externalIds?.sofascore);
  if (!tournamentId || !safeObject(item) || providerId(item.tournamentId) !== tournamentId || !providerId(item.id)) return null;
  return { tournamentId, id: String(item.id), name: cleanText(item.name, 100) || String(item.id), autoUpdate: item.autoUpdate !== false,
    ...(item.recordMatches === true ? { recordMatches: true } : {}) };
}

function sameEdition(value, season) {
  return !!value && !!season && value.tournamentId === season.tournamentId && value.seasonId === season.id;
}

function normalizeSeasonCalendar(source) {
  if (!safeObject(source) || !providerId(source.tournamentId) || !providerId(source.seasonId)
    || !Array.isArray(source.games) || source.games.length > 10000) return null;
  const games = new Map();
  for (const row of source.games) {
    if (!safeObject(row) || !providerId(row.eventId) || !row.homeName || !row.awayName
      || !['pending','live','finished','postponed','cancelled'].includes(row.status)) return null;
    const eventId = String(row.eventId);
    const scored = row.status === 'finished' || row.status === 'live';
    games.set(eventId, {
      eventId, round: Math.max(0, Math.floor(Number(row.round) || 0)), stage: cleanText(row.stage, 100),
      ...(/^[a-z0-9-]{1,180}\/[a-z0-9]{1,60}$/i.test(row.eventPath || '') ? { eventPath: row.eventPath } : {}),
      homeExternalId: providerId(row.homeExternalId), awayExternalId: providerId(row.awayExternalId),
      homeName: cleanText(row.homeName, 100), awayName: cleanText(row.awayName, 100),
      startAt: Math.max(0, Math.floor(Number(row.startAt) || 0)), status: row.status,
      homeScore: scored ? optionalScore(row.homeScore) : null, awayScore: scored ? optionalScore(row.awayScore) : null
    });
  }
  return { tournamentId: String(source.tournamentId), seasonId: String(source.seasonId), games: [...games.values()],
    updatedAt: Math.max(0, Number(source.updatedAt) || 0), attemptedAt: Math.max(0, Number(source.attemptedAt) || 0),
    error: cleanText(source.error, 220) };
}

function normalizeLiveRounds(source, competitions = []) {
  const rounds = safeObject(source) ? source : {};
  const pinnedIds = new Set(competitions.filter(selectedSeason).map(c => c.id));
  return Object.fromEntries(Object.entries(rounds).filter(([id, round]) => cleanId(id) && safeObject(round))
    .filter(([id], index) => index < 30 || pinnedIds.has(id))
    .map(([id, round]) => {
      const feed = normalizeRoundFeed(round.feed);
      const official = normalizeOfficialFeed(round.official);
      const cup = normalizeOfficialFeed(round.cup);
      const calendar = normalizeSeasonCalendar(round.calendar);
      const selectedRound = Number(round.selectedRound);
      return [cleanId(id), {
        games: normalizeRound(round).games.map(({ fromBroadcast, ...game }) => game),
        closedGameId: cleanId(round.closedGameId),
        closedEventIds: [...new Set((Array.isArray(round.closedEventIds) ? round.closedEventIds : []).map(item => cleanText(item, 20)).filter(Boolean))].slice(-60),
        ...(Number.isInteger(selectedRound) && (selectedRound === -1 || (selectedRound >= 1 && selectedRound <= 1000)) ? { selectedRound } : {}),
        ...(feed ? { feed } : {}),
        ...(official ? { official } : {}),
        ...(cup ? { cup } : {}), ...(calendar ? { calendar } : {})
      }];
    }));
}

// A rodada guardada é mesmo do torneio desta competição? (sem número de um dos lados, vale)
function sameTournament(feed, competition) {
  const known = competition && competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
  const read = cleanText(feed && feed.tournamentId, 20);
  return !known || !read || known === read;
}

// Rodada de outro torneio (jogo ligado errado, ou número trocado no Banco): esvazia e a próxima leitura traz a certa.
function dropForeignFeeds(rounds, competitions) {
  (Array.isArray(competitions) ? competitions : []).filter(safeObject).forEach(competition => {
    const live = rounds[cleanId(competition.id)];
    if (!live) return;
    const season = selectedSeason(competition);
    if (live.calendar && !sameEdition(live.calendar, season)) delete live.calendar;
    if (live.feed && (!sameTournament(live.feed, competition) || (season && !sameEdition(live.feed, season)))) {
      live.feed = normalizeRoundFeed({ enabled: live.feed.enabled });
    }
  });
  return rounds;
}

// Jogos da rodada do SofaScore: vão para a competição do Banco com o ID do torneio (ou a ligada ao jogo, que passa a
// guardar o ID); times reconhecidos pelo nome ganham o ID do SofaScore. Chave desligada: não substitui a lista.
function findFeedCompetition(game, tournamentId, target, seasonId) {
  const competitions = Array.isArray(target.catalog.competitions) ? target.catalog.competitions : [];
  const linkedId = game.match && game.match.catalogCompetitionId;
  const linked = competitions.find(item => linkedId && item.id === linkedId);
  const matching = competitions.filter(item => tournamentId && String(item.externalIds?.sofascore || '') === tournamentId);
  const competition = (game.targeted || selectedSeason(linked)) ? linked
    : matching.find(item => item === linked) || matching.find(item => selectedSeason(item)?.id === seasonId)
      || matching.find(item => !selectedSeason(item)) || linked;
  if (!competition) return null;
  const season = selectedSeason(competition);
  if (season && !sameEdition({ tournamentId, seasonId }, season)) return null;
  // Jogo ligado à mão a uma competição que tem outro número no SofaScore: os dados são de outro torneio e não entram
  // (a Copa do Brasil ficou com a rodada e a temporada da segunda divisão espanhola).
  const known = competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
  if (known && tournamentId && known !== tournamentId) return null;
  if (!safeObject(competition.externalIds)) competition.externalIds = { sofascore: '' };
  if (!competition.externalIds.sofascore && tournamentId) competition.externalIds.sofascore = tournamentId;
  if (!safeObject(target.visual)) target.visual = {};
  if (!safeObject(target.visual.liveRounds)) target.visual.liveRounds = {};
  return competition;
}

function saveLearnedIds(target, learnedIds) {
  const teams = Array.isArray(target.catalog.teams) ? target.catalog.teams : [];
  learnedIds.forEach(({ teamId, sofascore }) => {
    const team = teams.find(item => item.id === teamId);
    if (!team) return;
    if (!safeObject(team.externalIds)) team.externalIds = { sofascore: '' };
    if (!team.externalIds.sofascore) team.externalIds.sofascore = sofascore;
  });
}

function applyRoundFeed(game, payload, target = state) {
  const feed = payload && payload.roundFeed;
  if (!game || !safeObject(feed) || !Array.isArray(feed.games) || !target || !safeObject(target.catalog)) return false;
  const tournamentId = cleanText(feed.tournamentId, 20);
  const competition = findFeedCompetition(game, tournamentId, target, cleanText(feed.seasonId, 20));
  if (!competition) return false;
  const current = target.visual.liveRounds[competition.id] || { games: [], closedGameId: '', closedEventIds: [] };
  const season = selectedSeason(competition);
  const record = season?.recordMatches && sameEdition(feed, season);
  if (record) {
    const games = feed.games.filter(g => g && providerId(g.eventId) && ['pending','live','finished','postponed','cancelled'].includes(g.status))
      .map(g => ({ ...g, eventId: String(g.eventId), startAt: Number(g.startAt) || 0, round: Number(g.round || feed.round) }));
    autoRegisterMatches(target, competition, season, { ...feed, games });
  }
  if (current.feed && current.feed.enabled === false) return Boolean(record);
  const ticker = target.visual.tickerShow;
  if (record && game.targeted && !current.feed && !(ticker?.enabled && ticker.competitionId === competition.id)) return true;
  const built = RoundFeed.buildRoundFeed(target.catalog, competition, feed, current.feed ? current.feed.games : []);
  saveLearnedIds(target, built.learnedIds);
  target.visual.liveRounds[competition.id] = {
    ...current,
    feed: { enabled: true, source: 'sofascore', tournamentId, seasonId: cleanText(feed.seasonId, 20), round: Number(feed.round) || 0, updatedAt: Date.now(), games: built.games, unknownTeams: built.unknownTeams }
  };
  return true;
}

function autoRegisterMatches(target, competition, season, calendar) {
  if (!season?.recordMatches || !sameEdition(calendar, season)) return;
  if ((competition.matches || []).some(m => m.seasonId && !sameEdition(m, season))) return;
  const result = registerCalendar(competition.matches || [], calendar, season, target.catalog, competition, RoundFeed);
  competition.matches = result.matches;
}

// Tabela oficial pelo SofaScore (chave ligada, tabela única): troca a tabela do Banco pela oficial, com a ordem do
// SofaScore como desempate; times reconhecidos entram nos participantes, os outros vão para o cadastro.
function applyStandingsFeed(game, payload, target = state) {
  const feed = payload && payload.standingsFeed;
  if (!game || !safeObject(feed) || !Array.isArray(feed.rows) || !target || !safeObject(target.catalog)) return false;
  const competition = findFeedCompetition(game, cleanText(feed.tournamentId, 20), target, cleanText(feed.seasonId, 20));
  if (!competition || competition.tableMode === 'matches') return false;
  const current = target.visual.liveRounds[competition.id];
  if (!current || !current.official || current.official.enabled !== true) return false;
  // Vários grupos no SofaScore: cada grupo do Banco (casado pela letra; o que falta é criado) recebe a sua tabela.
  if (Array.isArray(feed.groups) && feed.groups.length > 1) {
    const grouped = RoundFeed.buildOfficialGroups(target.catalog, competition, feed);
    saveLearnedIds(target, grouped.learnedIds);
    const order = Object.values(grouped.order).flat();
    competition.format = { ...(safeObject(competition.format) ? competition.format : {}), groups: grouped.groups };
    competition.standings = { ...(safeObject(competition.standings) ? competition.standings : {}), ...grouped.standings };
    competition.manualOrder = { ...(safeObject(competition.manualOrder) ? competition.manualOrder : {}), ...grouped.order };
    competition.participantIds = [...new Set([...(Array.isArray(competition.participantIds) ? competition.participantIds : []), ...order])];
    current.official = { ...current.official, enabled: true, updatedAt: Date.now(), unknownTeams: grouped.unknownTeams };
    return true;
  }
  if (((competition.format || {}).groups || []).length) return false;
  const built = RoundFeed.buildOfficialTable(target.catalog, feed, competition.standings?.main);
  saveLearnedIds(target, built.learnedIds);
  if (built.rows.length) {
    competition.standings = { ...(safeObject(competition.standings) ? competition.standings : {}), main: built.rows };
    competition.manualOrder = { ...(safeObject(competition.manualOrder) ? competition.manualOrder : {}), main: built.order };
    competition.participantIds = [...new Set([...(Array.isArray(competition.participantIds) ? competition.participantIds : []), ...built.order])];
  }
  current.official = { ...current.official, enabled: true, updatedAt: Date.now(), unknownTeams: built.unknownTeams };
  return true;
}

// Chave da copa pelo SofaScore (chave ligada no cartão Copa): a chave lida pelo alimentador entra no mata-mata da
// competição com esse ID; times fora do Banco ficam vazios e vão para a lista.
function applyCupFeed(body, target = state) {
  if (!safeObject(body) || !safeObject(body.cup) || !Array.isArray(body.cup.phases) || !target || !safeObject(target.catalog)) return false;
  const tournamentId = cleanText(body.tournamentId, 20);
  const competition = (target.catalog.competitions || []).find(item => {
    if (!tournamentId || String(item.externalIds?.sofascore || '') !== tournamentId || (body.competitionId && item.id !== body.competitionId)) return false;
    const season = selectedSeason(item);
    return (!body.pinnedSeason && !season) || sameEdition({ tournamentId, seasonId: cleanText(body.seasonId, 20) }, season);
  });
  const live = competition && safeObject(target.visual) && safeObject(target.visual.liveRounds) && target.visual.liveRounds[competition.id];
  if (!live || !live.cup || live.cup.enabled !== true) return false;
  const merged = CupFeed.mergeCupTree(target.catalog, competition, body.cup);
  competition.knockout = normalizeKnockout(merged.knockout);
  competition.sofaCupEnabled = true;
  live.cup = { ...live.cup, enabled: true, updatedAt: Date.now(), unknownTeams: normalizeUnknownTeams(merged.unknownTeams) };
  return true;
}

// Jogo de uma copa com a chave ligada: o alimentador lê a chave desse torneio (ID do SofaScore da competição).
function cupTournamentForGame(game, target = state) {
  const id = game && game.match && game.match.catalogCompetitionId;
  const competition = id && target && safeObject(target.catalog) && (target.catalog.competitions || []).find(item => item.id === id);
  const live = competition && safeObject(target.visual) && safeObject(target.visual.liveRounds) && target.visual.liveRounds[competition.id];
  const tournamentId = competition && competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
  return !selectedSeason(competition) && live && live.cup && live.cup.enabled === true && /^\d+$/.test(tournamentId) ? tournamentId : '';
}

// Competições lidas pelo alimentador mesmo sem jogo ligado (a cada 2 min e na hora pelo "Atualizar agora"): jogos da
// rodada (chave já ligada), tabela oficial e chave da copa. O pedido do botão fica só na memória.
const COMPETITION_FEED_MS = 120000;
const competitionRefreshAt = new Map();
function competitionFeedTargets(target = state, now = Date.now()) {
  const competitions = target && safeObject(target.catalog) && Array.isArray(target.catalog.competitions) ? target.catalog.competitions : [];
  const live = target && safeObject(target.visual) && safeObject(target.visual.liveRounds) ? target.visual.liveRounds : {};
  return competitions.map(competition => {
    const tournamentId = competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
    if (!/^\d+$/.test(tournamentId)) return null;
    const item = safeObject(live[competition.id]) ? live[competition.id] : {};
    const refreshAt = competitionRefreshAt.get(competition.id) || 0;
    const forced = refreshAt > 0 && now - refreshAt < 60000;
    const season = selectedSeason(competition);
    // Letreiro ligado nesta competição (ex.: copa sem "Jogos da rodada" ligado): lê a rodada também.
    const ticker = target && safeObject(target.visual) && safeObject(target.visual.tickerShow) ? target.visual.tickerShow : {};
    const wantRound = Boolean((season?.recordMatches && (season.autoUpdate || forced)) || (item.feed && item.feed.enabled !== false)) || (!season && forced) || (ticker.enabled === true && ticker.competitionId === competition.id);
    const wantStandings = competition.tableMode !== 'matches' && Boolean(item.official && item.official.enabled === true);
    const wantCup = Boolean(item.cup && item.cup.enabled === true);
    const calendar = sameEdition(item.calendar, season) ? item.calendar : null;
    const due = !calendar || now - (calendar.attemptedAt || calendar.updatedAt || 0) >= 15 * 60 * 1000;
    const wantCalendar = Boolean(season && (forced || (season.autoUpdate && due)));
    if (!wantRound && !wantStandings && !wantCup && !wantCalendar) return null;
    return {
      competitionId: competition.id, tournamentId, seasonId: item.feed && sameTournament(item.feed, competition) ? cleanText(item.feed.seasonId, 20) : '',
      wantRound, wantStandings, wantCup, refreshAt, ...(season ? { pinnedSeason: true, seasonId: season.id, wantCalendar } : {})
    };
  }).filter(Boolean);
}

// Leitura de uma competição sem jogo: os mesmos dados que a aba do jogo manda, aplicados pelo ID do torneio.
function applyCompetitionFeed(body, target = state) {
  if (!safeObject(body)) return false;
  const competition = (target.catalog?.competitions || []).find(item => item.id === body.competitionId);
  const season = selectedSeason(competition);
  if (body.pinnedSeason && !sameEdition(body, season)) return false;
  const pseudoGame = { match: { catalogCompetitionId: cleanId(body.competitionId) }, targeted: !!body.competitionId };
  let applied = false;
  const result = body.calendar || body.calendarError;
  if (safeObject(result)) {
    if (sameEdition(result, season)) {
      const now = Date.now();
      const rounds = target.visual.liveRounds;
      const live = rounds[competition.id] || { games: [], closedGameId: '', closedEventIds: [] };
      const previous = sameEdition(live.calendar, season) ? live.calendar : null;
      const calendar = body.calendar ? normalizeSeasonCalendar({ ...result, updatedAt: now, attemptedAt: now, error: '' })
        : { tournamentId: season.tournamentId, seasonId: season.id, games: [], updatedAt: 0, ...previous,
          attemptedAt: now, error: cleanText(result.message, 220) || 'Não foi possível ler o calendário desta edição.' };
      if (calendar) { rounds[competition.id] = { ...live, calendar }; applied = true; }
      if (calendar && body.calendar) autoRegisterMatches(target, competition, season, calendar);
    }
  }
  if (safeObject(body.standingsFeed) && applyStandingsFeed(pseudoGame, { standingsFeed: body.standingsFeed }, target)) applied = true;
  if (safeObject(body.roundFeed) && applyRoundFeed(pseudoGame, { roundFeed: body.roundFeed }, target)) applied = true;
  return applied;
}

// Trilha de gol: id trk_<hex> e arquivo <id><extensão de áudio>; qualquer outra coisa vira nada.
function normalizeTrackRef(id, file) {
  const cleanTrackId = String(id || '');
  const name = String(file || '');
  const ext = path.extname(name).toLowerCase();
  return /^trk_[0-9a-f]{1,32}$/.test(cleanTrackId) && trackTypes[ext] && name === cleanTrackId + ext
    ? { id: cleanTrackId, file: name } : null;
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
  const catalog = { version: 2, places: [], competitions: [], teams: [], players: [], coaches: [], tracks: [], defaultTrackId: '' };
  catalog.places = normalizeList('places', 500, (item, id) => ({
    id, kind: item.kind === 'country' ? 'country' : 'continent', name: cleanText(item.name, 100),
    flag: cleanImage(item.flag), parentId: cleanId(item.parentId), code: cleanText(item.code, 2).toUpperCase()
  })).filter(item => !PLACE_ROOTS.includes(item.id));
  const continentIds = new Set(catalog.places.filter(item => item.kind === 'continent').map(item => item.id));
  catalog.places.forEach(item => { item.parentId = item.kind === 'continent' ? 'world' : (continentIds.has(item.parentId) ? item.parentId : ''); });
  const countryIds = new Set(catalog.places.filter(item => item.kind === 'country').map(item => item.id));
  const placeIds = new Set(['world', 'other', ...catalog.places.map(item => item.id)]);
  // Categorias criadas no Banco (as seis fixas não entram na lista).
  catalog.categories = normalizeList('categories', 100, (item, id) => ({ id, name: cleanText(item.name, 40) })).filter(item => item.name && !TEAM_CATEGORIES.includes(item.id));
  const categoryIds = new Set([...TEAM_CATEGORIES, ...catalog.categories.map(item => item.id)]);
  const category = value => (categoryIds.has(value) ? value : '');
  catalog.competitions = normalizeList('competitions', 1000, (item, id) => ({
    id, name: cleanText(item.name, 120), logo: cleanImage(item.logo),
    placeId: placeIds.has(cleanId(item.placeId)) ? cleanId(item.placeId) : 'other',
    participantType: ['club', 'national', 'both'].includes(item.participantType) ? item.participantType : 'club',
    category: category(item.category), playersPerSide: playersPerSide(item.playersPerSide),
    ...(Number(item.halves) === 1 ? { halves: 1 } : {}),
    ...(Number.isInteger(Number(item.halfMinutes)) && Number(item.halfMinutes) >= 1 && Number(item.halfMinutes) <= 60 && Number(item.halfMinutes) !== 45 ? { halfMinutes: Number(item.halfMinutes) } : {}),
    ...(Number.isInteger(Number(item.extraMinutes)) && Number(item.extraMinutes) >= 1 && Number(item.extraMinutes) <= 60 && Number(item.extraMinutes) !== 15 ? { extraMinutes: Number(item.extraMinutes) } : {}),
    ...(['none', 'penalties', 'extra_penalties', 'extra'].includes(item.tiebreakMode) ? { tiebreakMode: item.tiebreakMode } : {}),
    // Regras de suspensão: só para o aviso "fora do próximo jogo" (nunca travam a escalação).
    ...(safeObject(item.suspension) ? { suspension: Suspension.normalizeSuspension(item.suspension) } : {}),
    participantIds: uniqueIds(item.participantIds, 500),
    tableMode: item.tableMode === 'matches' ? 'matches' : 'manual', matches: item.matches,
    // Tabela: formato (modelo, pontos, desempate, faixas, grupos), classificação oficial, ordem manual e rodada.
    ...(() => {
      const format = normalizeStandingsFormat(item.format);
      const keys = ['main', ...format.groups.map(group => group.id)];
      return { format, standings: normalizeStandingsTables(item.standings, keys), manualOrder: normalizeManualOrder(item.manualOrder, keys), fixedOrder: normalizeManualOrder(item.fixedOrder, keys), round: normalizeRound(item.round), knockout: normalizeKnockout(item.knockout) };
    })(),
    externalIds: normalizeExternalIds(item.externalIds),
    ...(selectedSeason(item) ? { sofaSeason: selectedSeason(item) } : {}),
    ...(Array.isArray(item.manualScorers) ? { manualScorers: normalizeScorers(item.manualScorers) } : {}),
    scorers: normalizeScorers(item.scorers), scorersUpdatedAt: Math.max(0, Math.floor(Number(item.scorersUpdatedAt) || 0))
  }));
  catalog.teams = normalizeList('teams', 3000, (item, id) => ({
    id, type: item.type === 'national' ? 'national' : 'club', name: cleanText(item.name, 120),
    abbr: cleanText(item.abbr, 8).toUpperCase(), city: cleanText(item.city, 60), ...(cleanText(item.stadium, 60) ? { stadium: cleanText(item.stadium, 60) } : {}), placeId: countryIds.has(cleanId(item.placeId)) ? cleanId(item.placeId) : 'other',
    category: category(item.category) || 'principal', baseTeamId: cleanId(item.baseTeamId), crest: cleanImage(item.crest),
    sourceProvider: item.sourceProvider === 'sofascore' ? 'sofascore' : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    externalIds: normalizeExternalIds(item.externalIds),
    primary: /^#[0-9a-f]{6}$/i.test(item.primary) ? item.primary : '#e33b2f',
    secondary: /^#[0-9a-f]{6}$/i.test(item.secondary) ? item.secondary : '#111111',
    textColor: /^#[0-9a-f]{6}$/i.test(item.textColor) ? item.textColor : '#ffffff',
    // Escudo de seleção: bandeira dentro do escudo padrão (ligado por padrão nas seleções) e o corte da bandeira.
    flagShield: typeof item.flagShield === 'boolean' ? item.flagShield : item.type === 'national',
    flagPosition: ['auto', 'center', 'left', 'right', 'custom'].includes(item.flagPosition) ? item.flagPosition : 'auto',
    flagPositionX: Math.max(0, Math.min(100, Math.round(Number(item.flagPositionX) || 0))),
    formation: cleanText(item.formation, 20) || '4-3-3', playerIds: uniqueIds(item.playerIds, 120),
    defaultStarterIds: uniqueIds(item.defaultStarterIds, 11), coachIds: uniqueIds(item.coachIds, 12),
    ...(() => { const ref = safeObject(item.goalTrack) && normalizeTrackRef(item.goalTrack.id, item.goalTrack.file); const name = ref ? cleanText(item.goalTrack.name, 60) : ''; return ref ? { goalTrack: name ? { ...ref, name } : ref } : {}; })()
  }));
  // Trilhas gerais (sem repetir id) e a padrão, que precisa ser uma delas.
  const usedTrackIds = new Set();
  catalog.tracks = (Array.isArray(value.tracks) ? value.tracks : []).slice(0, 200).filter(safeObject).map(item => {
    const ref = normalizeTrackRef(item.id, item.file);
    return ref && !usedTrackIds.has(ref.id) && usedTrackIds.add(ref.id) ? { id: ref.id, name: cleanText(item.name, 60) || 'Trilha', file: ref.file } : null;
  }).filter(Boolean);
  catalog.defaultTrackId = usedTrackIds.has(String(value.defaultTrackId || '')) ? String(value.defaultTrackId) : '';
  catalog.players = normalizeList('players', 12000, (item, id) => ({
    id, name: cleanText(item.name, 100), nationalityCountryId: cleanId(item.nationalityCountryId),
    sourceProvider: ['sofascore', 'roblox'].includes(item.sourceProvider) ? item.sourceProvider : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    ...(item.sourceProvider === 'roblox' ? { nick: cleanText(item.nick, 40) } : {}),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    number: cleanText(item.number, 4), position: normalizePlayerPosition(item.position), photo: cleanImage(item.photo),
    memberships: (Array.isArray(item.memberships) ? item.memberships : []).slice(0, 32).filter(safeObject).map(membership => ({
      teamId: cleanId(membership.teamId), number: cleanText(membership.number, 4),
      position: normalizePlayerPosition(membership.position, normalizePlayerPosition(item.position)), photo: cleanImage(membership.photo)
    })).filter(membership => membership.teamId)
  }));
  catalog.coaches = normalizeList('coaches', 3000, (item, id) => ({
    id, name: cleanText(item.name, 100), nationalityCountryId: cleanId(item.nationalityCountryId),
    sourceProvider: item.sourceProvider === 'sofascore' ? 'sofascore' : '', sourceUrl: cleanText(item.sourceUrl, 2000),
    externalId: cleanText(item.externalId, 100), importedAt: Math.max(0, Math.floor(Number(item.importedAt) || 0)),
    photo: cleanImage(item.photo), teamIds: uniqueIds(item.teamIds, 32)
  }));
  const teamIds = new Set(catalog.teams.map(item => item.id));
  const teamById = new Map(catalog.teams.map(item => [item.id, item]));
  const playerIds = new Set(catalog.players.map(item => item.id));
  const coachIds = new Set(catalog.coaches.map(item => item.id));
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
    // Variante: a origem precisa existir e não ser outra variante.
    const base = item.baseTeamId && item.baseTeamId !== item.id ? teamById.get(item.baseTeamId) : null;
    if (!base || base.baseTeamId) item.baseTeamId = '';
    item.playerIds = item.playerIds.filter(id => playerIds.has(id));
    const rosterIds = new Set([...item.playerIds, ...(membershipRoster.get(item.id) || [])]);
    item.defaultStarterIds = item.defaultStarterIds.filter(id => rosterIds.has(id)).slice(0, 11);
    item.coachIds = item.coachIds.filter(id => coachIds.has(id));
  });
  catalog.competitions.forEach(item => {
    // Participantes podem vir de qualquer lugar ("times de outros lugares"); só o tipo (clube/seleção) é conferido.
    const accepts = team => team && (item.participantType === 'both' || team.type === item.participantType);
    item.participantIds = item.participantIds.filter(id => accepts(teamById.get(id)));
    item.matches = normalizeMatches(item.matches, teamIds, item.format.groups);
    // Tabela: só times que existem no Banco.
    Object.keys(item.standings).forEach(key => { item.standings[key] = item.standings[key].filter(row => teamIds.has(row.teamId)); });
    Object.keys(item.manualOrder).forEach(key => { item.manualOrder[key] = item.manualOrder[key].filter(id => teamIds.has(id)); });
    Object.keys(item.fixedOrder).forEach(key => { item.fixedOrder[key] = item.fixedOrder[key].filter(id => teamIds.has(id)); });
    item.round.games = item.round.games.filter(game => teamIds.has(game.homeId) && teamIds.has(game.awayId));
    Object.values(item.knockout.ties).forEach(list => list.forEach(tie => ['homeId', 'awayId', 'winnerId'].forEach(key => { if (!teamIds.has(tie[key])) tie[key] = ''; })));
  });
  return catalog;
}

function defaultSofaScore() {
  return {
    enabled: true, url: '', lastUpdate: 0, lastPage: '', lastStatus: 'Selecione o link do jogo',
    urlRevision: 0, urlUpdatedAt: 0, urlUpdatedBy: '', feederMode: 'auto', feederDeviceId: '',
    penaltyShootoutDetected: false, penaltyScoreHome: 0, penaltyScoreAway: 0,
    seenGoalKeys: [], seenSubKeys: [], seenCardKeys: [],
    initialSubsSynced: false, initialGoalsSynced: false, initialCardsSynced: false, lastScorer: null, goalList: [], subList: [], cardList: [],
    lastStats: null,
    sync: {
      teams: true, abbreviations: true, crests: true, competition: true, score: true, redCards: true, clock: true, period: true,
      additionalTime: true, homeTeam: true, awayTeam: true, scorerAuto: true, subAuto: true, cardAuto: true, stats: true,
      colors: true, presentation: true
    }
  };
}

function defaultFeedSources() {
  return {
    score: 'sofascore',        // sofascore | manual
    clock: 'sofascore',        // sofascore | manual
    incidents: 'sofascore',    // sofascore | manual
    lineup: 'sofascore',       // sofascore | catalog | manual
    presentation: 'sofascore', // sofascore | manual
    teamColors: 'sofascore',   // sofascore | catalog | manual
    stats: 'sofascore'         // sofascore | manual
  };
}

function shouldFeedModule(game, provider, module) {
  if (!game) return false;
  const feedSources = game.feedSources || defaultFeedSources();
  const choice = feedSources[module];

  // 'manual' ou 'catalog': o alimentador não mexe neste módulo.
  return choice !== 'manual' && choice !== 'catalog';
}

function defaultRemote() {
  return { enabled: false, name: 'Placar Studio Live', devices: [] };
}

function defaultWindowsFeeder() {
  return { enabled: false, autoStart: true, maxConcurrent: 6 };
}

// Duração do tempo e da prorrogação do jogo: minutos inteiros de 1 a 60 (padrão 45 e 15); vazio ou inválido = padrão.
function durationMinutes(value, fallback) {
  const number = Math.floor(Number(value));
  return number >= 1 ? Math.min(60, number) : fallback;
}

// Começo e fim regulamentar de cada tempo (em segundos) para a duração do jogo.
function matchBounds(match) {
  const half = durationMinutes(match && match.halfMinutes, 45) * 60;
  const extra = durationMinutes(match && match.extraMinutes, 15) * 60;
  return {
    starts: { FIRST_HALF: 0, SECOND_HALF: half, EXTRA_FIRST: 2 * half, EXTRA_SECOND: 2 * half + extra },
    ends: { FIRST_HALF: half, SECOND_HALF: 2 * half, EXTRA_FIRST: 2 * half + extra, EXTRA_SECOND: 2 * half + 2 * extra }
  };
}

// Cores do Banco nos jogos: cada time de jogo ligado a um time do Banco recebe as cores dele. Devolve se mudou algo.
function applyBankColors(value) {
  const bank = new Map(((value.catalog && value.catalog.teams) || []).map(team => [team.id, team]));
  const valid = color => /^#[0-9a-f]{6}$/i.test(color || '');
  let changed = false;
  ((value.games && value.games.items) || []).forEach(game => ['home', 'away'].forEach(side => {
    const team = game && game.teams && game.teams[side];
    const source = team && team.catalogTeamId && bank.get(team.catalogTeamId);
    if (!source) return;
    ['primary', 'secondary', 'textColor'].forEach(key => {
      if (valid(source[key]) && team[key] !== source[key]) { team[key] = source[key]; changed = true; }
    });
  }));
  return changed;
}

// Acréscimo: minutos inteiros de 0 a 99.
// Jogo fora do comum: marca que congela o relógio e aparece na caixa do relógio (o período fica onde estava).
// W.O.: resultado decretado (tribunal, W.O.) — placar fixo, sem tocar gol.
const HALTS = ['PARALISADO', 'SUSPENSO', 'ADIADO', 'CANCELADO', 'W.O.'];
function haltOf(value) {
  const raw = cleanText(value, 80).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/interromp|interrupt|paralisad/.test(raw)) return 'PARALISADO';
  if (/suspen|abandon/.test(raw)) return 'SUSPENSO';
  if (/adiad|postpon/.test(raw)) return 'ADIADO';
  if (/cancel/.test(raw)) return 'CANCELADO';
  if (/awarded|decretad|^w.?o.?$/.test(raw)) return 'W.O.';
  return '';
}

// Confronto direto do SofaScore (jogos entre os dois times; ids do SofaScore para saber quem é quem).
// Confronto direto digitado no painel: números e até 6 jogos (textos curtos).
function h2hManual(value) {
  const source = safeObject(value) ? value : {};
  const fields = { homeWins: 4, draws: 4, awayWins: 4, homeGoals: 4, awayGoals: 4, homeBest: 20, awayBest: 20, homeHome: 20, awayHome: 20 };
  return {
    ...Object.fromEntries(Object.entries(fields).map(([key, size]) => [key, cleanText(source[key], size)])),
    games: (Array.isArray(source.games) ? source.games : []).filter(safeObject).slice(0, 6).map(item => ({ date: cleanText(item.date, 8), comp: cleanText(item.comp, 24), hs: cleanText(item.hs, 2), as: cleanText(item.as, 2) }))
  };
}
function normalizeH2h(value) {
  const source = safeObject(value) ? value : {};
  const side = item => ({ id: cleanText(item && item.id, 20), name: cleanText(item && item.name, 60), code: cleanText(item && item.code, 6) });
  const score = number => Math.max(0, Math.min(99, Math.floor(Number(number) || 0)));
  return {
    updatedAt: Math.max(0, Math.floor(Number(source.updatedAt) || 0)),
    homeId: cleanText(source.homeId, 20), awayId: cleanText(source.awayId, 20),
    manual: h2hManual(source.manual),
    games: (Array.isArray(source.games) ? source.games : []).filter(safeObject).slice(0, 80).map(game => ({
      ts: Math.max(0, Math.floor(Number(game.ts) || 0)), home: side(game.home), away: side(game.away),
      hs: score(game.hs), as: score(game.as), comp: cleanText(game.comp, 60)
    })).filter(game => game.ts && game.home.id && game.away.id)
  };
}
// Artilharia de uma competição (do SofaScore ou digitada): até 20.
function normalizeScorers(list) {
  return (Array.isArray(list) ? list : []).filter(safeObject).slice(0, 20).map(item => ({
    name: cleanText(item.name, 60), team: cleanText(item.team, 60), teamId: cleanId(item.teamId),
    crest: cleanImage(item.crest), photo: cleanImage(item.photo), goals: Math.max(0, Math.min(999, Math.floor(Number(item.goals) || 0)))
  })).filter(item => item.name);
}

function normalizeMatchTimes(match) {
  match.additionalTime = Math.max(0, Math.min(99, Math.floor(Number(match.additionalTime) || 0)));
  match.halt = HALTS.includes(match.halt) ? match.halt : '';
  match.haltSource = match.halt && ['feed', 'manual'].includes(match.haltSource) ? match.haltSource : '';
  match.playersPerSide = playersPerSide(match.playersPerSide);
  match.halves = Number(match.halves) === 1 ? 1 : 2;
  match.halfMinutes = durationMinutes(match.halfMinutes, 45);
  match.extraMinutes = durationMinutes(match.extraMinutes, 15);
  match.tiebreakMode = ['none', 'penalties', 'extra_penalties', 'extra'].includes(match.tiebreakMode) ? match.tiebreakMode : '';
  // Apresentação dos times (Modelo 3): estádio, cidade e rodada/fase digitados por jogo.
  match.stadium = cleanText(match.stadium, 60);
  // Contagem regressiva: início pelo SofaScore (segundos) e a hora digitada no painel ("16:00"), que tem a vez.
  match.startAt = Math.max(0, Math.floor(Number(match.startAt) || 0));
  for (const key of ['scorersMode', 'motmMode']) match[key] = match[key] === 'manual' ? 'manual' : 'sofascore';
  match.motmSide = match.motmSide === 'away' ? 'away' : 'home';
  match.motmName = cleanText(match.motmName, 80);
  match.motmGrade = cleanText(match.motmGrade, 4);
  if (match.manualScorers) match.manualScorers = normalizeScorers(match.manualScorers);
  if (match.preparedFixtureKey !== undefined) match.preparedFixtureKey = cleanText(match.preparedFixtureKey, 500);
  match.h2h = normalizeH2h(match.h2h);
  match.kickoff = /^\d{1,2}:\d{2}$/.test(cleanText(match.kickoff, 5)) ? cleanText(match.kickoff, 5) : '';
  match.city = cleanText(match.city, 60);
  // Estádio e clima (Geométrico): público e clima digitados.
  match.attendance = cleanText(match.attendance, 12);
  match.weather = cleanText(match.weather, 40);
  // Fase em inglês do SofaScore ("Quarterfinals") vira português, também no que já está gravado.
  match.round = cleanText(roundNamePt(match.round), 60);
  // Rodapé da apresentação (Modelo Linha): data e hora digitadas por jogo.
  match.date = cleanText(match.date, 30);
  match.time = cleanText(match.time, 30);
  normalizeOfficials(match);
  return match;
}

// Arbitragem do jogo: árbitro (com país, jogos e cartões do SofaScore), assistentes, 4º árbitro, VAR e AVAR.
// refereeSource diz quem pôs o árbitro: 'sofascore' (pode ser trocado na próxima leitura) ou 'manual' (fica).
const OFFICIAL_ROLES = ['assistant1', 'assistant2', 'fourth', 'var', 'avar'];
function normalizeOfficials(match) {
  const source = safeObject(match.officials) ? match.officials : {};
  const typed = cleanText(source.referee, 80);
  const referee = typed || cleanText(match.referee, 80);
  const count = value => Math.max(0, Math.floor(Number(value) || 0));
  const origin = ['sofascore', 'manual'].includes(source.refereeSource) ? source.refereeSource : typed ? 'manual' : 'sofascore';
  match.officials = {
    referee, refereeSource: referee ? origin : '',
    refereeCountry: cleanText(source.refereeCountry, 2).toUpperCase(),
    refereeGames: count(source.refereeGames), refereeYellow: count(source.refereeYellow), refereeRed: count(source.refereeRed),
    ...Object.fromEntries(OFFICIAL_ROLES.map(role => [role, cleanText(source[role], 80)]))
  };
  delete match.referee;
}

// Árbitro lido do SofaScore: entra se o campo está vazio ou veio do próprio SofaScore.
function applyOfficials(game, payload) {
  const info = safeObject(payload && payload.refereeInfo) ? payload.refereeInfo : (payload && payload.referee ? { name: payload.referee } : null);
  const name = info ? cleanText(info.name, 80) : '';
  if (!game || !name) return false;
  const officials = game.match.officials || {};
  if (officials.refereeSource === 'manual' && officials.referee) return false;
  const count = value => Math.max(0, Math.floor(Number(value) || 0));
  const next = {
    ...officials, referee: name, refereeSource: 'sofascore', refereeCountry: cleanText(info.country, 2).toUpperCase(),
    refereeGames: count(info.games), refereeYellow: count(info.yellowCards), refereeRed: count(info.redCards)
  };
  if (JSON.stringify(next) === JSON.stringify(officials)) return false;
  game.match.officials = next;
  return true;
}

// Memória dos nomes da arbitragem: todos os nomes usados nos jogos (sem repetir, ignorando maiúsculas), até 300.
function officialNamesFor(value) {
  const known = new Map();
  const add = name => { const clean = cleanText(name, 80); if (clean && !known.has(clean.toLocaleLowerCase('pt-BR'))) known.set(clean.toLocaleLowerCase('pt-BR'), clean); };
  (Array.isArray(value.officialNames) ? value.officialNames : []).forEach(add);
  gameItems(value).forEach(game => {
    const officials = (game.match && game.match.officials) || {};
    ['referee', ...OFFICIAL_ROLES].forEach(role => add(officials[role]));
  });
  return [...known.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 300);
}

// Estatísticas do jogo (Modelo 3): par casa/visitante por estatística; posse em %, personalizada com nome.
const STAT_KEYS = [
  'corners', 'shots', 'shotsOnTarget', 'possession', 'fouls', 'offsides', 'yellowCards', 'saves',
  'expectedGoals', 'bigChances', 'bigChancesScored', 'bigChancesMissed',
  'shotsOffTarget', 'blockedShots', 'shotsInsideBox', 'shotsOutsideBox', 'hitWoodwork',
  'touchesInBox', 'fouledFinalThird', 'counterAttacks', 'counterAttackShots', 'counterAttackGoals',
  'redCards', 'freeKicks', 'throwIns', 'goalKicks',
  'passes', 'accuratePasses', 'longBalls', 'crosses', 'throughBalls', 'finalThirdEntries', 'finalThirdPasses',
  'duelsWonPercent', 'groundDuels', 'aerialDuels', 'dribbles', 'dispossessed',
  'tackles', 'tacklesWonPercent', 'interceptions', 'recoveries', 'clearances', 'errorsLeadToShot', 'errorsLeadToGoal',
  'bigSaves', 'diveSaves', 'highClaims', 'punches', 'penaltySaves', 'goalsPrevented'
];
const STAT_PERCENT_KEYS = ['possession', 'duelsWonPercent', 'tacklesWonPercent'];
const STAT_DECIMAL_KEYS = ['expectedGoals', 'goalsPrevented'];

function normalizeStatValue(key, number) {
  if (STAT_DECIMAL_KEYS.includes(key)) {
    const val = Number(number);
    if (!Number.isFinite(val)) return 0;
    return Math.max(0, Math.min(99.99, Math.round(val * 100) / 100));
  }
  const max = STAT_PERCENT_KEYS.includes(key) ? 100 : 999;
  return Math.max(0, Math.min(max, Math.round(Number(number) || 0)));
}

function normalizeStats(source) {
  const value = safeObject(source) ? source : {};
  const pair = (item, key) => ({
    home: normalizeStatValue(key, safeObject(item) ? item.home : 0),
    away: normalizeStatValue(key, safeObject(item) ? item.away : 0)
  });
  const stats = {};
  STAT_KEYS.forEach(key => { stats[key] = pair(value[key], key); });
  const custom = safeObject(value.custom) ? value.custom : {};
  stats.custom = { name: cleanText(custom.name, 24), ...pair(custom, 'custom') };
  return stats;
}

// Cidade de cada time (apresentação do Modelo Linha), opcional.
function normalizeTeamCities(teams) {
  ['home', 'away'].forEach(side => {
    teams[side].city = cleanText(teams[side].city, 60);
    // Sem sigla: sai do nome (ex.: Corinthians Paulista → CP), em vez do CAS/FOR fixo das telas.
    if (!cleanText(teams[side].abbr, 8) && cleanText(teams[side].name, 80)) teams[side].abbr = abbreviation(teams[side].name, '');
    // Trilha do gol deste lado: do time (padrão), uma geral, a de outro time ou nenhuma.
    const choice = safeObject(teams[side].trackChoice) ? teams[side].trackChoice : {};
    const mode = ['team', 'general', 'other', 'none'].includes(choice.mode) ? choice.mode : 'team';
    teams[side].trackChoice = { mode, trackId: mode === 'general' ? cleanId(choice.trackId) : '', teamId: mode === 'other' ? cleanId(choice.teamId) : '' };
  });
  return teams;
}

// Notas do SofaScore por jogador (até 60), com os números do jogo; vazio quando não vieram.
function normalizeRatings(source) {
  const count = value => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
  return (Array.isArray(source) ? source : []).filter(safeObject).slice(0, 60).map(item => ({
    side: item.side === 'away' ? 'away' : 'home', externalId: cleanText(item.externalId, 20), name: cleanText(item.name, 80),
    number: cleanText(item.number, 4), position: cleanText(item.position, 4),
    rating: Math.max(0, Math.min(10, Math.round((Number(item.rating) || 0) * 10) / 10)),
    goals: count(item.goals), assists: count(item.assists), shots: count(item.shots), passes: count(item.passes), accuratePasses: count(item.accuratePasses),
    photo: cleanImage(item.photo)
  })).filter(item => item.name && item.rating > 0);
}

function newGame(id, name, source = {}) {
  return {
    id,
    name,
    match: normalizeMatchTimes(deepMerge(defaultMatch(), clone(source.match || {}))),
    teams: normalizeTeamCities(deepMerge(defaultTeams(), clone(source.teams || {}))),
    penalties: deepMerge(defaultPenalties(), clone(source.penalties || {})),
    lineups: normalizeLineups(source.lineups),
    stats: normalizeStats(source.stats),
    ratings: normalizeRatings(source.ratings),
    statsLocks: safeObject(source.statsLocks) ? { ...source.statsLocks } : {},
    sofascore: deepMerge(defaultSofaScore(), clone(source.sofascore || {})),
    feedSources: deepMerge(defaultFeedSources(), clone(source.feedSources || {}))
  };
}

// Placar da cena: Modelo 3 (TV) ou Modelo Linha. Cena antiga do Padrão/Simplificado (removidos na 1.0.55) entra no
// Modelo 3 com a posição e a escala dele, porque x/y/escala deles tinham outro sentido.
const SCOREBOARD_TEMPLATES = ['tv', 'linha', 'geometrico', 'soma', 'sportv'];
const OLD_SCOREBOARD_KEYS = ['width', 'penaltyX', 'penaltyY', 'penaltyScale', 'brightness', 'contrast', 'saturation', 'animationSpeed', 'fontFamily', 'fontSharpness', 'competitionFontSize', 'teamFontSize', 'scoreFontSize', 'clockFontSize'];
function defaultVisualModule(source = {}) {
  const incoming = clone(source || {});
  if (!SCOREBOARD_TEMPLATES.includes(incoming.template)) { delete incoming.x; delete incoming.y; delete incoming.scale; }
  OLD_SCOREBOARD_KEYS.forEach(key => { delete incoming[key]; });
  // x/y deslocam o gráfico inteiro; a escala parte do canto do placar.
  const value = deepMerge({ enabled: true, template: 'tv', gameId: 'game_1', x: 0, y: 0, scale: 1, open: false, stripX: 0, stripY: 0, openOnEnter: false, textFont: '', numberFont: '', clockFont: '' }, incoming);
  const finite = (number, fallback) => Number.isFinite(Number(number)) ? Number(number) : fallback;
  value.template = SCOREBOARD_TEMPLATES.includes(incoming.template) ? incoming.template : 'tv';
  value.x = finite(value.x, 0);
  value.y = finite(value.y, 0);
  value.scale = Math.min(4, Math.max(.1, finite(value.scale, 1)));
  value.openOnEnter = value.openOnEnter === true;
  // Modelo Geométrico: placar aberto (nomes completos, escudos e campeonato) pelo botão, por cena.
  value.open = value.open === true || value.open === 1 || value.open === 'true';
  // Faixas do Geométrico (gol, cartão, substituição, VAR): deslocamento próprio, a partir do canto de baixo.
  value.stripX = Math.min(2000, Math.max(-2000, finite(value.stripX, 0)));
  value.stripY = Math.min(1000, Math.max(-1000, finite(value.stripY, 0)));
  value.textFont = safeFontName(value.textFont);
  value.numberFont = safeFontName(value.numberFont);
  value.clockFont = safeFontName(value.clockFont);
  return value;
}

// Artes por cena (public/js/arts.js): grupos desligados e se o placar sai com tela cheia de outra fonte.
const ART_GROUPS = ['placar', 'lances', 'escalacao', 'apresentacao', 'tabelas', 'dividida', 'copa', 'estatisticas', 'textos', 'proximos', 'letreiro', 'vinhetas', 'publico'];
function normalizeSceneArts(source) {
  const value = safeObject(source) ? source : {};
  return { off: ART_GROUPS.filter(id => Array.isArray(value.off) && value.off.includes(id)), cover: value.cover !== false };
}

// Links de uma arte só: overlay.html?link=<id>.
function normalizeArtLinks(source, visuals, games) {
  const seen = new Set();
  return (Array.isArray(source) ? source : []).filter(safeObject).slice(0, 40).map(item => ({
    id: cleanId(item.id).slice(0, 40),
    name: cleanText(item.name, 60),
    so: [...ART_GROUPS, 'cenario'].filter(id => Array.isArray(item.so) && item.so.includes(id)),
    theme: SCOREBOARD_TEMPLATES.includes(item.theme) ? item.theme : '',
    base: visuals.some(visual => visual.id === item.base) ? item.base : '',
    game: games.some(game => game.id === item.game) ? item.game : '',
    background: /^#[0-9a-f]{6}$/i.test(String(item.background || '')) ? String(item.background).toLowerCase() : '',
    pos: ['full', 'tl', 'tr', 'bl', 'br', 'center'].includes(item.pos) ? item.pos : 'full',
    scale: Math.round(Math.min(100, Math.max(20, Number(item.scale) || 100))),
    sound: item.sound === true
  })).filter(item => item.id && item.so.length && !seen.has(item.id) && seen.add(item.id));
}

// Só nomes-base de arquivos de fonte; qualquer caminho vira ''.
function safeFontName(value) {
  const name = String(value || '');
  return /^[^\\/:*?"<>|]{1,120}$/.test(name) && !name.includes('..') && fontTypes[path.extname(name).toLowerCase()] ? name : '';
}

function defaultLineupModule(source = {}) {
  return deepMerge({
    enabled: false, gameId: 'game_1', mode: 'home',
    presentation: 'board', playId: 0, showBench: true, showCoach: true, auto: true, advanceId: 0
  }, clone(source || {}));
}

// Escalação fixa (modo persistente): lados, posição e escala dos painéis e a chave de centralizar o placar.
function defaultFixedLineupModule(source = {}) {
  const value = safeObject(source) ? source : {};
  const bounded = (number, min, max, fallback) => (Number.isFinite(Number(number)) ? Math.max(min, Math.min(max, Number(number))) : fallback);
  return {
    enabled: value.enabled === true,
    gameId: cleanText(value.gameId, 40),
    sides: ['home', 'away', 'both'].includes(value.sides) ? value.sides : 'both',
    x: Math.round(bounded(value.x, -1920, 1920, 0)),
    y: Math.round(bounded(value.y, -1080, 1080, 0)),
    scale: Math.round(bounded(value.scale, 0.5, 1.5, 1) * 100) / 100,
    centerScoreboard: value.centerScoreboard !== false
  };
}

// Cena live: campo ao vivo (posição e largura), QR de doação (link, tamanho, cores, logo, textos) e alerta (posição).
function defaultLiveSceneModule(source = {}) {
  const value = safeObject(source) ? source : {};
  const part = key => (safeObject(value[key]) ? value[key] : {});
  const bounded = (number, min, max, fallback) => (Number.isFinite(Number(number)) ? Math.round(Math.max(min, Math.min(max, Number(number)))) : fallback);
  const color = (raw, fallback) => (/^#[0-9a-f]{6}$/i.test(String(raw || '')) ? String(raw).toLowerCase() : fallback);
  const field = part('field');
  const qr = part('qr');
  const alert = part('alert');
  const chat = part('chat');
  return {
    // Montagem do Modelo SporTV (vazia = posições soltas) e a faixa de estatísticas dela.
    layout: ['B', 'C', 'D'].includes(value.layout) ? value.layout : '',
    stats: { enabled: part('stats').enabled !== false },
    field: { enabled: field.enabled === true, x: bounded(field.x, -1920, 1920, 566), y: bounded(field.y, -1080, 1080, 548), width: bounded(field.width, 320, 1600, 556) },
    qr: {
      enabled: qr.enabled === true, x: bounded(qr.x, -1920, 1920, 1138), y: bounded(qr.y, -1080, 1080, 548), size: bounded(qr.size, 140, 600, 216),
      link: cleanText(qr.link, 300), title: cleanText(qr.title, 30), accent: cleanText(qr.accent, 20), caption: cleanText(qr.caption, 80),
      fg: color(qr.fg, '#111111'), bg: color(qr.bg, '#ffffff'), logo: ['home', 'away'].includes(qr.logo) ? qr.logo : 'none'
    },
    alert: { enabled: alert.enabled === true, x: bounded(alert.x, -1920, 1920, 960), y: bounded(alert.y, -1080, 1080, 300) },
    // Chat: link próprio (vazio = o do módulo "Background e chat"), posição, tamanho e cor do fundo.
    chat: {
      enabled: chat.enabled === true, url: cleanText(chat.url, 1000), x: bounded(chat.x, -1920, 1920, 36), y: bounded(chat.y, -1080, 1080, 880),
      width: bounded(chat.width, 200, 1920, 1848), height: bounded(chat.height, 80, 1080, 180), surface: color(chat.surface, '#161616')
    }
  };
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
  value.sofascore = game.sofascore;
  value.stats = game.stats;
  value.statsLocks = game.statsLocks;
}

const dataSources = ['sofascore', 'catalog', 'manual'];

// Estado de antes da simplificação (Flashscore e 365Scores): o link do SofaScore guardado no lugar do Flashscore
// passa para o SofaScore, as chaves de automação do painel (que eram gravadas no Flashscore) também, e as escolhas
// "flashscore" viram "sofascore". O bloco antigo é descartado.
function migrateFromFlashscore(game) {
  if (!safeObject(game)) return game;
  const old = game.flashscore;
  const next = { ...game };
  delete next.flashscore;
  next.sofascore = safeObject(game.sofascore) ? { ...game.sofascore } : {};
  if (next.sofascore.feederMode === 'device') next.sofascore.feederMode = 'auto';
  if (safeObject(old)) {
    if (!next.sofascore.url && sofascoreIdentity(old.url)) next.sofascore.url = old.url;
    if (safeObject(old.sync)) {
      next.sofascore.sync = { ...(safeObject(next.sofascore.sync) ? next.sofascore.sync : {}) };
      ['scorerAuto', 'subAuto', 'cardAuto', 'stats'].forEach(key => { if (typeof old.sync[key] === 'boolean') next.sofascore.sync[key] = old.sync[key]; });
    }
  }
  const legacy = value => (value === 'flashscore' || value === 'scores365' ? 'sofascore' : value);
  if (safeObject(game.feedSources)) next.feedSources = Object.fromEntries(Object.entries(game.feedSources).map(([key, value]) => [key, legacy(value)]));
  if (safeObject(game.teams)) next.teams = Object.fromEntries(Object.entries(game.teams).map(([side, team]) => [side, safeObject(team) ? { ...team, source: legacy(team.source) } : team]));
  if (safeObject(game.match)) next.match = { ...game.match, competitionSource: legacy(game.match.competitionSource) };
  if (safeObject(game.lineups)) {
    next.lineups = { ...game.lineups, sourceMode: legacy(game.lineups.sourceMode) };
    ['home', 'away'].forEach(side => { if (safeObject(game.lineups[side])) next.lineups[side] = { ...game.lineups[side], source: legacy(game.lineups[side].source) }; });
  }
  return next;
}

// Os padrões do newGame mascaram campos ausentes, por isso a migração lê o objeto original.
function migrateSourceFields(game, original) {
  if (!safeObject(game.sofascore)) game.sofascore = defaultSofaScore();
  if (!safeObject(game.feedSources)) game.feedSources = defaultFeedSources();
  else game.feedSources = deepMerge(defaultFeedSources(), game.feedSources);
  const rawScorer = safeObject(game.sofascore.lastScorer) ? game.sofascore.lastScorer : null;
  game.sofascore.lastScorer = rawScorer && rawScorer.name ? {
    side: rawScorer.side === 'away' ? 'away' : 'home',
    catalogPlayerId: cleanId(rawScorer.catalogPlayerId),
    number: cleanText(rawScorer.number, 4),
    name: cleanText(rawScorer.name, 80),
    minute: cleanText(rawScorer.minute, 20),
    key: cleanText(rawScorer.key, 160),
    ownGoal: Boolean(rawScorer.ownGoal)
  } : null;

  // Gols do jogo como o SofaScore manda (autor e minuto), para a escalação fixa marcar até os de antes do link.
  game.sofascore.goalList = (Array.isArray(game.sofascore.goalList) ? game.sofascore.goalList : []).filter(safeObject).slice(-30).map(goal => ({
    side: goal.side === 'away' ? 'away' : 'home', catalogPlayerId: cleanId(goal.catalogPlayerId), number: cleanText(goal.number, 4),
    name: cleanText(goal.name, 80), minute: cleanText(goal.minute, 8), ownGoal: Boolean(goal.ownGoal)
  })).filter(goal => goal.name);
  game.sofascore.subList = (Array.isArray(game.sofascore.subList) ? game.sofascore.subList : []).filter(safeObject).slice(-30).map(sub => ({
    side: sub.side === 'away' ? 'away' : 'home', outNumber: cleanText(sub.outNumber, 4), outName: cleanText(sub.outName, 80),
    inNumber: cleanText(sub.inNumber, 4), inName: cleanText(sub.inName, 80), minute: cleanText(sub.minute, 8)
  })).filter(sub => sub.outName && sub.inName);
  game.sofascore.cardList = (Array.isArray(game.sofascore.cardList) ? game.sofascore.cardList : []).filter(safeObject).slice(-40).map(card => ({
    side: card.side === 'away' ? 'away' : 'home', number: cleanText(card.number, 4), name: cleanText(card.name, 80),
    type: ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow', minute: cleanText(card.minute, 8)
  })).filter(card => card.name);
  const rawSofaSync = safeObject(original.sofascore) && safeObject(original.sofascore.sync) ? original.sofascore.sync : {};
  const sofaSync = game.sofascore.sync;
  const sync = sofaSync;
  sofaSync.homeTeam = typeof rawSofaSync.homeTeam === 'boolean' ? rawSofaSync.homeTeam : rawSofaSync.teams !== false;
  sofaSync.awayTeam = typeof rawSofaSync.awayTeam === 'boolean' ? rawSofaSync.awayTeam : rawSofaSync.teams !== false;
  sofaSync.additionalTime = typeof rawSofaSync.additionalTime === 'boolean' ? rawSofaSync.additionalTime : rawSofaSync.clock !== false;
  sofaSync.scorerAuto = typeof rawSofaSync.scorerAuto === 'boolean' ? rawSofaSync.scorerAuto : true;
  sofaSync.subAuto = typeof rawSofaSync.subAuto === 'boolean' ? rawSofaSync.subAuto : true;
  sofaSync.cardAuto = typeof rawSofaSync.cardAuto === 'boolean' ? rawSofaSync.cardAuto : true;
  game.sofascore.seenGoalKeys = Array.isArray(game.sofascore.seenGoalKeys)
    ? game.sofascore.seenGoalKeys.slice(-60).map(item => cleanText(item, 160)).filter(Boolean)
    : [];
  game.sofascore.seenSubKeys = Array.isArray(game.sofascore.seenSubKeys)
    ? game.sofascore.seenSubKeys.slice(-60).map(item => cleanText(item, 160)).filter(Boolean)
    : [];
  game.sofascore.seenCardKeys = Array.isArray(game.sofascore.seenCardKeys)
    ? game.sofascore.seenCardKeys.slice(-120).map(item => cleanText(item, 160)).filter(Boolean)
    : [];
  game.sofascore.initialSubsSynced = Boolean(game.sofascore.initialSubsSynced);
  game.sofascore.initialGoalsSynced = Boolean(game.sofascore.initialGoalsSynced);
  game.sofascore.initialCardsSynced = Boolean(game.sofascore.initialCardsSynced);
  const rawTeams = safeObject(original.teams) ? original.teams : {};
  for (const side of ['home', 'away']) {
    const raw = safeObject(rawTeams[side]) ? rawTeams[side] : {};
    game.teams[side].source = dataSources.includes(raw.source) ? raw.source
      : game.teams[side].catalogTeamId ? 'catalog' : sync[`${side}Team`] ? 'sofascore' : 'manual';
  }
  const rawMatch = safeObject(original.match) ? original.match : {};
  game.match.competitionSource = dataSources.includes(rawMatch.competitionSource) ? rawMatch.competitionSource
    : game.match.catalogCompetitionId ? 'catalog' : sync.competition ? 'sofascore' : 'manual';
}

const overlayOnAir = new Map();
let vinhetaAlive = 0;
function normalizeDeck(source) {
  if (!safeObject(source)) return null;
  const layout = ['3x2', '5x3', '8x4'].includes(source.layout) ? source.layout : '5x3';
  const pages = (Array.isArray(source.pages) ? source.pages : []).filter(safeObject).slice(0, 8).map((page, index) => ({
    id: cleanId(page.id) || `page_${index + 1}`,
    name: cleanText(page.name, 28) || `Página ${index + 1}`,
    keys: (Array.isArray(page.keys) ? page.keys : []).filter(safeObject).slice(0, 32).map((key, kIndex) => ({
      id: cleanId(key.id) || `k_${index + 1}_${kIndex + 1}`,
      command: cleanId(key.command),
      label: cleanText(key.label, 32),
      accent: /^#[0-9a-f]{6}$/i.test(String(key.accent || '').trim()) ? String(key.accent).trim() : '',
      ...(key.pinToggle === true ? { pinToggle: true } : {})
    })).filter(key => key.command)
  }));
  return { layout, pages };
}
// Mesa: fila de artes preparadas, replays salvos e configuração opcional do modo Stream Deck.
function normalizeMesa(source) {
  const value = safeObject(source) ? source : {};
  const deck = normalizeDeck(value.deck);
  const out = {
    queue: (Array.isArray(value.queue) ? value.queue : []).filter(safeObject).slice(-30).map(item => {
      const visual = safeObject(item.patch) && safeObject(item.patch.visual) ? Object.fromEntries(Object.entries(item.patch.visual).filter(([key]) => /^[a-zA-Z]+Show$/.test(key))) : {};
      return { id: cleanId(item.id), label: cleanText(item.label, 60), ready: item.ready === true, patch: { visual } };
    }).filter(item => item.id && Object.keys(item.patch.visual).length && JSON.stringify(item.patch).length < 400000),
    replays: (Array.isArray(value.replays) ? value.replays : []).filter(safeObject).slice(-40).map(item => ({ eventId: Math.max(0, Math.floor(Number(item.eventId) || 0)), path: cleanText(item.path, 500), at: Math.max(0, Math.floor(Number(item.at) || 0)) })).filter(item => item.path)
  };
  if (deck) out.deck = deck;
  return out;
}

function migrateState(value) {
  value.mesa = normalizeMesa(value.mesa);
  if (!safeObject(value)) return false;
  let changed = false;
  if (Number(value.version) < 2) {
    if (value.visual && Number(value.visual.scale) === 0.35) value.visual.scale = 0.55;
    value.version = 2;
    changed = true;
  }
  if (!safeObject(value.visual)) value.visual = {};
  if (Number(value.version) < 3) {
    value.version = 3;
    changed = true;
  }
  if (Number(value.version) < 4) {
    value.version = 4;
    changed = true;
  }
  const legacy = { match: value.match, teams: value.teams, penalties: value.penalties, lineups: value.lineups, flashscore: value.flashscore, sofascore: value.sofascore };
  if ('flashscore' in value) { delete value.flashscore; changed = true; }
  if (!safeObject(value.games)) {
    value.games = { activeId: 'game_1', items: [] };
    changed = true;
  }
  if (!Array.isArray(value.games.items)) {
    value.games.items = [];
    changed = true;
  }
  const sourceGames = value.games.items.filter(safeObject).map(migrateFromFlashscore);
  if (!sourceGames.length) {
    sourceGames.push(
      migrateFromFlashscore({ id: 'game_1', name: 'Jogo 1', ...legacy }),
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
    normalized.sofascore.urlRevision = Math.max(0, Math.floor(Number(normalized.sofascore.urlRevision) || 0));
    normalized.sofascore.urlUpdatedAt = Math.max(0, Math.floor(Number(normalized.sofascore.urlUpdatedAt) || 0));
    normalized.sofascore.urlUpdatedBy = cleanText(normalized.sofascore.urlUpdatedBy, 120);
    normalized.sofascore.feederMode = ['auto', 'windows', 'device', 'off'].includes(normalized.sofascore.feederMode)
      ? normalized.sofascore.feederMode : 'auto';
    normalized.sofascore.feederDeviceId = cleanText(normalized.sofascore.feederDeviceId, 120);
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
        { id: 'visual_1', name: 'Cena 1', modules: { scoreboard: defaultVisualModule(legacyVisual), background: defaultBackgroundModule() } },
        { id: 'visual_2', name: 'Cena 2', modules: { scoreboard: defaultVisualModule({ template: 'tv' }), background: defaultBackgroundModule() } }
      ]
    };
    changed = true;
  }
  if (!Array.isArray(value.visuals.items) || !value.visuals.items.length) {
    value.visuals.items = [{ id: 'visual_1', name: 'Cena 1', modules: { scoreboard: defaultVisualModule(value.visual || {}), background: defaultBackgroundModule() } }];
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
    const normalizedScoreboard = defaultVisualModule(scoreboard);
    if (!normalizedGames.some(game => game.id === normalizedScoreboard.gameId)) normalizedScoreboard.gameId = normalizedGames[0].id;
    const normalizedLineup = defaultLineupModule(safeObject(modules.lineup) ? modules.lineup : {});
    normalizedLineup.enabled = normalizedLineup.enabled === true;
    normalizedLineup.mode = ['home', 'away', 'both'].includes(normalizedLineup.mode) ? normalizedLineup.mode : 'home';
    // Modelo 3: sequência completa ou quadro tático (as listas do placar antigo viram o equivalente).
    normalizedLineup.presentation = ({ sequence: 'sequence', starters: 'sequence' })[normalizedLineup.presentation] || 'board';
    ['x', 'y', 'scale'].forEach(key => { delete normalizedLineup[key]; });
    normalizedLineup.playId = Math.max(0, Math.floor(Number(normalizedLineup.playId) || 0));
    normalizedLineup.showBench = normalizedLineup.showBench !== false;
    normalizedLineup.showCoach = normalizedLineup.showCoach !== false;
    // Escalação do Modelo 3: automático (padrão) ou manual, e o pedido de Avançar do painel.
    normalizedLineup.auto = normalizedLineup.auto !== false;
    normalizedLineup.advanceId = Math.max(0, Math.floor(Number(normalizedLineup.advanceId) || 0));
    if (!normalizedGames.some(game => game.id === normalizedLineup.gameId)) normalizedLineup.gameId = normalizedGames[0].id;
    const normalizedBackground = defaultBackgroundModule(safeObject(modules.background) ? modules.background : {});
    if (!normalizedGames.some(game => game.id === normalizedBackground.gameId)) normalizedBackground.gameId = normalizedGames[0].id;
    // Trilhas de gol: ausente → só a primeira cena toca (a cena duplicada pelo painel nasce desligada).
    const playTracks = typeof visual.playTracks === 'boolean' ? visual.playTracks : index === 0;
    const normalizedFixed = defaultFixedLineupModule(modules.fixedLineup);
    if (normalizedFixed.gameId && !normalizedGames.some(game => game.id === normalizedFixed.gameId)) normalizedFixed.gameId = '';
    return { ...visual, id, name, playTracks, arts: normalizeSceneArts(visual.arts), modules: { ...modules, scoreboard: normalizedScoreboard, lineup: normalizedLineup, background: normalizedBackground, fixedLineup: normalizedFixed, liveScene: defaultLiveSceneModule(modules.liveScene) } };
  });
  if (!value.visuals.items.some(visual => visual.id === value.visuals.activeId)) {
    value.visuals.activeId = value.visuals.items[0].id;
    changed = true;
  }
  if (!value.visuals.items.some(visual => visual.id === value.visuals.mainId)) {
    value.visuals.mainId = value.visuals.activeId;
    changed = true;
  }
  value.artLinks = normalizeArtLinks(value.artLinks, value.visuals.items, normalizedGames);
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
    mode: ['around', 'page', 'top', 'match', 'teams', 'all'].includes(table.mode) ? table.mode : 'page',
    page: Math.max(1, Math.min(10, Math.floor(Number(table.page) || 1))),
    top: Math.max(1, Math.min(20, Math.floor(Number(table.top) || 4))),
    teamIds: uniqueIds(table.teamIds, 20),
    seconds: tableSeconds ? Math.max(1, Math.min(120, tableSeconds)) : 8,
    fixed: Boolean(table.fixed),
    live: Boolean(table.live),
    ...(table.highlightTeams === false ? { highlightTeams: false } : {}),
    // SporTV: tabela normal ou classificação em duas colunas.
    style: ['columns', 'mini2'].includes(table.style) ? table.style : 'table',
    season: cleanText(table.season, 40),
    heading: cleanText(table.heading, 40)
  };
  // SporTV: ranking de uma estatística (digitado) e tela dividida (duas câmeras do OBS).
  const ranking = safeObject(value.visual.rankingShow) ? value.visual.rankingShow : {};
  const rankingSeconds = Math.round(Number(ranking.seconds) || 0);
  value.visual.rankingShow = {
    id: Math.max(0, Math.floor(Number(ranking.id) || 0)), action: ranking.action === 'show' ? 'show' : 'hide',
    title: cleanText(ranking.title, 40), column: cleanText(ranking.column, 16), source: cleanText(ranking.source, 30),
    rows: (Array.isArray(ranking.rows) ? ranking.rows : []).filter(safeObject).slice(0, 6).map(row => ({ teamId: cleanId(row.teamId), name: cleanText(row.name, 30), value: cleanText(row.value, 10) })).filter(row => row.teamId || row.name),
    seconds: rankingSeconds ? Math.max(1, Math.min(120, rankingSeconds)) : 12, fixed: Boolean(ranking.fixed)
  };
  const vinheta = safeObject(value.visual.vinhetaShow) ? value.visual.vinhetaShow : {};
  value.visual.vinhetaStarted = Math.max(0, Math.floor(Number(value.visual.vinhetaStarted) || 0));
  // Texto de fundo das vinhetas ("Futebol 2026"); vazio = Futebol e o ano.
  value.visual.vinhetaBack = cleanText(value.visual.vinhetaBack, 30);
  value.visual.vinhetaShow = { id: Math.max(0, Math.floor(Number(vinheta.id) || 0)), action: vinheta.action === 'show' ? 'show' : 'hide', via: vinheta.via === 'fonte' ? 'fonte' : '', kind: ['highlights', 'halftime', 'institutional', 'premiere', 'custom', 'globoOne', 'globoTwo'].includes(vinheta.kind) ? vinheta.kind : 'highlights', text: cleanText(vinheta.text, 40), sound: vinheta.sound !== false };
  // Vinheta Institucional: imagens, nome, textos e cores (vazio = padrão do SporTV).
  const institutional = safeObject(value.visual.institutional) ? value.visual.institutional : {};
  const institutionalColors = safeObject(institutional.colors) ? institutional.colors : {};
  value.visual.institutional = {
    startImage: cleanImage(institutional.startImage), endImage: cleanImage(institutional.endImage),
    name: cleanText(institutional.name, 20), word: cleanText(institutional.word, 14), rows: cleanText(institutional.rows, 14), outline: cleanText(institutional.outline, 18),
    colors: Object.fromEntries(['white', 'navy', 'cyan', 'red', 'blue', 'purple'].map(key => [key, /^#[0-9a-f]{6}$/i.test(institutionalColors[key]) ? institutionalColors[key] : '']))
  };
  // Institucional da Globo (uma cor / duas cores): texto, linha menor, ano, fontes, alinhamento e cores.
  value.visual.globoVinheta = GloboVinheta.cleanConfig(value.visual.globoVinheta);
  // Modelo de placar único (barra lateral) e plano B.
  value.visual.boardModel = BoardModel.cleanModel(value.visual.boardModel) || BoardModel.defaultModel(value);
  value.visual.boardFallback = BoardModel.cleanFallback(value.visual.boardFallback, value.visual.boardModel);
  const split = safeObject(value.visual.splitShow) ? value.visual.splitShow : {};
  const splitSeconds = Math.round(Number(split.seconds) || 0);
  value.visual.splitShow = {
    id: Math.max(0, Math.floor(Number(split.id) || 0)), action: split.action === 'show' ? 'show' : 'hide',
    ...Object.fromEntries(['leftPlace', 'leftName', 'rightPlace', 'rightName'].map(key => [key, cleanText(split[key], 50)])),
    seconds: splitSeconds ? Math.max(1, Math.min(120, splitSeconds)) : 15, fixed: Boolean(split.fixed)
  };
  // Copa (Modelo 3): chave ou confrontos de uma fase (todos ou os escolhidos), tempo ou fixa.
  const cup = safeObject(value.visual.cupShow) ? value.visual.cupShow : {};
  const cupSeconds = Math.round(Number(cup.seconds) || 0);
  value.visual.cupShow = {
    id: Math.max(0, Math.floor(Number(cup.id) || 0)),
    action: cup.action === 'show' ? 'show' : 'hide',
    competitionId: cleanId(cup.competitionId),
    kind: ['phase', 'full'].includes(cup.kind) ? cup.kind : 'bracket',
    phase: ['r64', 'r32', 'r16', 'qf', 'sf', 'final', 'third'].includes(cup.phase) ? cup.phase : '',
    from: KNOCKOUT_START.includes(cup.from) ? cup.from : '',
    tieIds: uniqueIds(cup.tieIds, 32),
    seconds: cupSeconds ? Math.max(1, Math.min(120, cupSeconds)) : 10,
    fixed: Boolean(cup.fixed)
  };
  // Classificação ao vivo: jogos da rodada por competição (estado ao vivo, fora do Banco) e aviso automático.
  const rounds = safeObject(value.visual.liveRounds) ? value.visual.liveRounds : {};
  const calendarCompetitions = Array.isArray(value.catalog?.competitions) ? value.catalog.competitions : [];
  value.visual.liveRounds = dropForeignFeeds(normalizeLiveRounds(rounds, calendarCompetitions), calendarCompetitions);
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
  // Pré-jogo do SporTV: texto da linha de baixo e quais logos aparecem.
  const sportvIntro = safeObject(value.visual.sportvIntro) ? value.visual.sportvIntro : {};
  value.visual.sportvIntro = {
    line: sportvIntro.line === undefined ? 'AGORA' : cleanText(sportvIntro.line, 30),
    logos: ['both', 'sportv', 'premiere', 'none', 'custom'].includes(sportvIntro.logos) ? sportvIntro.logos : 'both',
    // Desenho da Apresentação: no pé da tela (2025) ou grande no alto (Premiere 2026).
    style: sportvIntro.style === 'big' ? 'big' : 'foot',
    // Até duas logos próprias (imagem, até 700 KB cada).
    custom: (Array.isArray(sportvIntro.custom) ? sportvIntro.custom : []).map(cleanImage).filter(image => image && image.length <= 700 * 1024).slice(0, 2)
  };
  // Arbitragem (Modelo TV): mostrar (pelo tempo ou fixa) ou retirar.
  const officialsShow = safeObject(value.visual.officialsShow) ? value.visual.officialsShow : {};
  const officialsSeconds = Math.round(Number(officialsShow.seconds) || 0);
  value.visual.officialsShow = {
    id: Math.max(0, Math.floor(Number(officialsShow.id) || 0)),
    action: officialsShow.action === 'show' ? 'show' : 'hide',
    seconds: officialsSeconds ? Math.max(1, Math.min(120, officialsSeconds)) : 10,
    fixed: Boolean(officialsShow.fixed)
  };
  // Jogos da rodada (Geométrico): mostrar (pelo tempo por página ou fixa) ou retirar, da competição escolhida.
  const roundShow = safeObject(value.visual.roundShow) ? value.visual.roundShow : {};
  const roundSeconds = Math.round(Number(roundShow.seconds) || 0);
  value.visual.roundShow = {
    id: Math.max(0, Math.floor(Number(roundShow.id) || 0)),
    action: roundShow.action === 'show' ? 'show' : 'hide',
    competitionId: cleanId(roundShow.competitionId),
    ...(safeObject(roundShow.calendarRound) && providerId(roundShow.calendarRound.tournamentId) && providerId(roundShow.calendarRound.seasonId)
      ? { calendarRound: { tournamentId: providerId(roundShow.calendarRound.tournamentId), seasonId: providerId(roundShow.calendarRound.seasonId),
        round: Math.max(0, Math.floor(Number(roundShow.calendarRound.round) || 0)), stage: cleanText(roundShow.calendarRound.stage, 100) } } : {}),
    // Próximos jogos (uma ou mais competições): a lista montada pelo painel, até 16.
    ...(safeObject(roundShow.upcoming) && Array.isArray(roundShow.upcoming.games) && roundShow.upcoming.games.length ? { upcoming: {
      upcoming: true, stage: cleanText(roundShow.upcoming.stage, 60) || 'Próximos jogos',
      games: roundShow.upcoming.games.filter(safeObject).slice(0, 16).map(game => ({
        homeId: cleanId(game.homeId), awayId: cleanId(game.awayId), homeName: cleanText(game.homeName, 120), awayName: cleanText(game.awayName, 120),
        // Fase da Copa: jogo já jogado vem encerrado, com o placar.
        startAt: Math.max(0, Math.floor(Number(game.startAt) || 0)), eventId: cleanText(game.eventId, 20),
        ...((game.status === 'finished' || game.status === 'live') && Number.isFinite(Number(game.homeScore)) && Number.isFinite(Number(game.awayScore)) && game.homeScore !== null && game.awayScore !== null
          ? { status: game.status, homeScore: Math.max(0, Math.min(99, Math.floor(Number(game.homeScore)))), awayScore: Math.max(0, Math.min(99, Math.floor(Number(game.awayScore)))) }
          : { status: 'pending' }),
        stadium: cleanText(game.stadium, 60), city: cleanText(game.city, 60), ...(cleanText(game.competition, 120) ? { competition: cleanText(game.competition, 120) } : {})
      })).filter(game => (game.homeId || game.homeName) && (game.awayId || game.awayName))
    } } : {}),
    logos: ['inherit', 'both', 'sportv', 'premiere', 'custom', 'none'].includes(roundShow.logos) ? roundShow.logos : 'inherit',
    seconds: roundSeconds ? Math.max(1, Math.min(120, roundSeconds)) : 10,
    fixed: Boolean(roundShow.fixed)
  };
  // Melhor em campo e Estádio (Geométrico): pedidos com tempo/fixa; melhor em campo pode escolher o jogador.
  // Confronto direto e artilharia (Geométrico): recorte do confronto; artilharia em tela cheia (10) ou no canto (5).
  const h2hShow = safeObject(value.visual.h2hShow) ? value.visual.h2hShow : {};
  const scorersShow = safeObject(value.visual.scorersShow) ? value.visual.scorersShow : {};
  const showSeconds = raw => { const seconds = Math.round(Number(raw) || 0); return seconds ? Math.max(1, Math.min(120, seconds)) : 12; };
  value.visual.h2hShow = { id: Math.max(0, Math.floor(Number(h2hShow.id) || 0)), action: h2hShow.action === 'show' ? 'show' : 'hide',
    cut: ['all', '10', '5', 'year', 'manual'].includes(String(h2hShow.cut)) ? String(h2hShow.cut) : 'all', year: Math.max(0, Math.min(2100, Math.floor(Number(h2hShow.year) || 0))),
    seconds: showSeconds(h2hShow.seconds), fixed: Boolean(h2hShow.fixed) };
  value.visual.scorersShow = { id: Math.max(0, Math.floor(Number(scorersShow.id) || 0)), action: scorersShow.action === 'show' ? 'show' : 'hide',
    ...(scorersShow.manual === true ? { manual: true, rows: normalizeScorers(scorersShow.rows) } : {}),
    kind: scorersShow.kind === 'corner' ? 'corner' : 'full', competitionId: cleanId(scorersShow.competitionId), seconds: showSeconds(scorersShow.seconds), fixed: Boolean(scorersShow.fixed) };
  // Contagem regressiva (Geométrico): até a hora marcada (ms); no zero some sozinha.
  const countdown = safeObject(value.visual.countdownShow) ? value.visual.countdownShow : {};
  value.visual.countdownShow = { id: Math.max(0, Math.floor(Number(countdown.id) || 0)), action: countdown.action === 'show' ? 'show' : 'hide', endsAt: Math.max(0, Math.floor(Number(countdown.endsAt) || 0)),
    pos: ['center', 'top', 'topLeft', 'bottomLeft'].includes(countdown.pos) ? countdown.pos : 'center', size: ['large', 'medium', 'small'].includes(countdown.size) ? countdown.size : 'large' };
  ['motmShow', 'venueShow'].forEach(key => {
    const raw = safeObject(value.visual[key]) ? value.visual[key] : {};
    const seconds = Math.round(Number(raw.seconds) || 0);
    value.visual[key] = {
      id: Math.max(0, Math.floor(Number(raw.id) || 0)), action: raw.action === 'show' ? 'show' : 'hide',
      seconds: seconds ? Math.max(1, Math.min(120, seconds)) : 10, fixed: Boolean(raw.fixed),
      ...(key === 'venueShow' ? { mode: raw.mode, unit: raw.unit, icon: raw.icon } : {}),
      ...(key === 'motmShow' ? { ...(raw.manual === true ? { manual: true, grade: cleanText(raw.grade, 4) } : {}), side: raw.side === 'away' ? 'away' : raw.side === 'home' ? 'home' : '', externalId: cleanText(raw.externalId, 20), name: cleanText(raw.name, 80) } : {})
    };
  });
  // Estádio, clima e público separados: o que mostrar, a unidade da temperatura e o ícone (SporTV).
  const venueRaw = safeObject(value.visual.venueShow) ? value.visual.venueShow : {};
  Object.assign(value.visual.venueShow, { mode: ['weather', 'crowd'].includes(venueRaw.mode) ? venueRaw.mode : 'all', unit: venueRaw.unit === 'F' ? 'F' : 'C', icon: ['moon', 'sun', 'cloud', 'rain', 'none'].includes(venueRaw.icon) ? venueRaw.icon : 'auto' });
  // Letreiro de outros jogos (Geométrico): ligado ou não, e de qual competição (vazio = a do jogo).
  const ticker = safeObject(value.visual.tickerShow) ? value.visual.tickerShow : {};
  value.visual.tickerShow = { enabled: ticker.enabled === true, competitionId: cleanId(ticker.competitionId) };
  // Artes salvas do Ao vivo (saved-arts.js): por cartão, até 30, cada uma com os campos e as pessoas extras.
  const savedRaw = safeObject(value.visual.savedArts) ? value.visual.savedArts : {};
  value.visual.savedArts = Object.fromEntries(Object.entries(savedRaw).filter(([art, list]) => /^[a-z][a-z0-9]{0,23}$/i.test(art) && Array.isArray(list)).slice(0, 60).map(([art, list]) => [art,
    list.filter(safeObject).slice(-30).map(item => ({
      id: cleanText(item.id, 24) || 's0', label: cleanText(item.label, 40) || 'Arte',
      fields: Object.fromEntries(Object.entries(safeObject(item.fields) ? item.fields : {}).filter(([key, val]) => /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) && (typeof val === 'boolean' || typeof val === 'string' || typeof val === 'number')).slice(0, 60)
        .map(([key, val]) => [key, typeof val === 'string' ? String(val).slice(0, 2000) : val])),
      extras: (Array.isArray(item.extras) ? item.extras : []).filter(safeObject).slice(0, 4).map(person => Object.fromEntries(Object.entries(person).filter(([key]) => /^[a-z]{1,12}$/i.test(key)).slice(0, 8).map(([key, val]) => [key, cleanText(val, 120)])))
    }))]));
  // Estatísticas do intervalo (Geométrico): até 8 chaves de estatística na ordem escolhida.
  const halfStats = safeObject(value.visual.halfStatsShow) ? value.visual.halfStatsShow : {};
  const halfStatsSeconds = Math.round(Number(halfStats.seconds) || 0);
  value.visual.halfStatsShow = {
    id: Math.max(0, Math.floor(Number(halfStats.id) || 0)),
    action: halfStats.action === 'show' ? 'show' : 'hide',
    keys: [...new Set((Array.isArray(halfStats.keys) ? halfStats.keys : []).map(key => String(key || '')).filter(key => /^[a-zA-Z]{2,30}$/.test(key)))].slice(0, 8),
    title: cleanText(halfStats.title, 60),
    seconds: halfStatsSeconds ? Math.max(1, Math.min(120, halfStatsSeconds)) : 15,
    fixed: Boolean(halfStats.fixed)
  };
  // Página anterior/seguinte da tela cheia no ar (tabela, confrontos, jogos da rodada), pelo painel.
  const pageStep = safeObject(value.visual.pageStep) ? value.visual.pageStep : {};
  value.visual.pageStep = { id: Math.max(0, Math.floor(Number(pageStep.id) || 0)), step: Number(pageStep.step) < 0 ? -1 : 1 };
  // Placar embaixo (Modelo TV): mostrar (pelo tempo ou fixa) ou retirar; automático no intervalo e no fim (ligado).
  const lowScoreShow = safeObject(value.visual.lowScoreShow) ? value.visual.lowScoreShow : {};
  const lowScoreSeconds = Math.round(Number(lowScoreShow.seconds) || 0);
  value.visual.lowScoreShow = {
    id: Math.max(0, Math.floor(Number(lowScoreShow.id) || 0)),
    action: lowScoreShow.action === 'show' ? 'show' : 'hide',
    seconds: lowScoreSeconds ? Math.max(1, Math.min(120, lowScoreSeconds)) : 10,
    fixed: Boolean(lowScoreShow.fixed)
  };
  value.visual.lowScoreAuto = value.visual.lowScoreAuto !== false;
  // Autor do gol (SporTV): segunda linha com os gols no jogo, na competição ou nada.
  value.visual.scorerCount = ['match', 'competition', 'off'].includes(value.visual.scorerCount) ? value.visual.scorerCount : 'match';
  // Substituição (SporTV): uma troca por vez (2026) ou a lista antiga.
  // Automático (1 troca = caixa, 2+ = lista); o antigo 'pair' (padrão) vira automático.
  value.visual.subStyle = ['list', 'pairs'].includes(value.visual.subStyle) ? value.visual.subStyle : 'auto';
  // Textos (Modelo TV): GC de nome (nome + segunda linha) e lower third de uso geral (assunto + texto).
  const textRequest = (source, fields) => {
    const request = safeObject(source) ? source : {};
    const seconds = Math.round(Number(request.seconds) || 0);
    return {
      id: Math.max(0, Math.floor(Number(request.id) || 0)),
      action: request.action === 'show' ? 'show' : 'hide',
      seconds: seconds ? Math.max(1, Math.min(120, seconds)) : 10,
      fixed: Boolean(request.fixed),
      ...Object.fromEntries(Object.entries(fields).map(([key, max]) => [key, cleanText(request[key], max)]))
    };
  };
  // GC de nome e de entrevista com até 3 pessoas (people) e posição: auto, left, center ou right.
  const gcPosition = value => (['left', 'center', 'right'].includes(value) ? value : 'auto');
  const gcPeople = (source, fields) => (safeObject(source) && Array.isArray(source.people) ? source.people : []).filter(safeObject)
    .map(person => ({ ...Object.fromEntries(Object.entries(fields).map(([key, max]) => [key, cleanText(person[key], max)])), side: person.side === 'away' ? 'away' : 'home', position: gcPosition(person.position) }))
    .filter(person => person.name).slice(0, 3);
  const gcRequest = (source, fields) => ({ ...textRequest(source, fields), side: safeObject(source) && source.side === 'away' ? 'away' : 'home', position: gcPosition(safeObject(source) && source.position), people: gcPeople(source, fields) });
  // SporTV: o GC de nome pode ser de repórter ou de narrador; a notícia tem linha de cima e escudo de um dos times.
  const nameStyle = safeObject(value.visual.nameShow) && value.visual.nameShow.style === 'narrator' ? 'narrator' : 'reporter';
  value.visual.nameShow = { ...gcRequest(value.visual.nameShow, { name: 60, line: 80 }), style: nameStyle };
  const textSide = safeObject(value.visual.textShow) && ['home', 'away'].includes(value.visual.textShow.side) ? value.visual.textShow.side : '';
  value.visual.textShow = { ...textRequest(value.visual.textShow, { topic: 50, body: 160, top: 80 }), side: textSide };
  // GC de entrevista (lado, nome, função) e lower third de resultado (jogo da cena ou outro jogo do Banco + texto).
  value.visual.interviewShow = gcRequest(value.visual.interviewShow, { name: 60, role: 40 });
  // Próximo jogo no centro: times do Banco (nomes podem ser trocados), linha de cima e a de baixo (dia e hora,
  // agora ou texto livre com etiqueta).
  const matchupRaw = safeObject(value.visual.matchupShow) ? value.visual.matchupShow : {};
  const matchupStadium = cleanText(matchupRaw.stadium, 60);
  const matchupCity = cleanText(matchupRaw.city, 40);
  value.visual.matchupShow = {
    ...textRequest(matchupRaw, { homeName: 40, awayName: 40, top: 60, when: 50, tag: 20, free: 60 }),
    homeId: cleanId(matchupRaw.homeId),
    awayId: cleanId(matchupRaw.awayId),
    bottomMode: ['when', 'now', 'free'].includes(matchupRaw.bottomMode) ? matchupRaw.bottomMode : 'when',
    ...(matchupStadium ? { stadium: matchupStadium } : {}),
    ...(matchupCity ? { city: matchupCity } : {})
  };
  // Enquete: pergunta, até 4 opções (rótulo + porcentagem digitada), QR code (imagem, até 1 MB) e a chamada.
  const pollRaw = safeObject(value.visual.pollShow) ? value.visual.pollShow : {};
  const pollQr = cleanImage(pollRaw.qr);
  value.visual.pollShow = {
    ...textRequest(pollRaw, { question: 80, qrText: 30 }),
    options: (Array.isArray(pollRaw.options) ? pollRaw.options : []).filter(safeObject).slice(0, 4).map(option => ({ label: cleanText(option.label, 40), value: cleanText(option.value, 8) })),
    qr: pollQr.length <= 1024 * 1024 ? pollQr : ''
  };
  // Público no estádio: título, linha e o número (só dígitos, até 7).
  value.visual.crowdShow = textRequest(value.visual.crowdShow, { title: 40, line: 30, number: 12 });
  const resultRaw = safeObject(value.visual.resultShow) ? value.visual.resultShow : {};
  const resultScore = raw => (raw === '' || raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? '' : Math.max(0, Math.min(99, Math.floor(Number(raw)))));
  const teamNames = row => ({
    ...(row.homeName ? { homeName: cleanText(row.homeName, 80) } : {}),
    ...(row.awayName ? { awayName: cleanText(row.awayName, 80) } : {})
  });
  value.visual.resultShow = {
    ...textRequest(resultRaw, { body: 160, title: 60 }),
    mode: resultRaw.mode === 'other' ? 'other' : 'game',
    homeId: cleanId(resultRaw.homeId),
    awayId: cleanId(resultRaw.awayId),
    ...teamNames(resultRaw),
    homeScore: resultScore(resultRaw.homeScore),
    awayScore: resultScore(resultRaw.awayScore),
    // Autor do gol (SporTV): linha cinza com a bola embaixo do título.
    scorer: cleanText(resultRaw.scorer, 60),
    scorerHome: cleanText(resultRaw.scorerHome, 80),
    scorerAway: cleanText(resultRaw.scorerAway, 80),
    // "Jogo encerrado" marcado no painel: o título leva Encerrado (outro jogo também).
    finished: resultRaw.finished === true
  };
  // Próximos jogos (Modelo TV): até dois jogos com times do Banco, campeonato e dia/hora.
  const nextShow = safeObject(value.visual.nextShow) ? value.visual.nextShow : {};
  const nextSeconds = Math.round(Number(nextShow.seconds) || 0);
  value.visual.nextShow = {
    id: Math.max(0, Math.floor(Number(nextShow.id) || 0)),
    action: nextShow.action === 'show' ? 'show' : 'hide',
    seconds: nextSeconds ? Math.max(1, Math.min(120, nextSeconds)) : 10,
    fixed: Boolean(nextShow.fixed),
    ...(Number(nextShow.perPage) === 3 || Number(nextShow.perPage) === 4 ? { perPage: Number(nextShow.perPage) } : {}),
    // Até 16 jogos (paginados de 3 em 3 ou 4 em 4 no SporTV; Geométrico usa 4; Modelo TV usa 2).
    games: (Array.isArray(nextShow.games) ? nextShow.games : []).filter(safeObject).slice(0, 16)
      .map(game => ({ homeId: cleanId(game.homeId), awayId: cleanId(game.awayId), ...teamNames(game), when: cleanText(game.when, 30), ...(cleanText(game.place, 40) ? { place: cleanText(game.place, 40) } : {}) })),
    title: cleanText(nextShow.title, 40),
    when: cleanText(nextShow.when, 40)
  };
  // Faixa de escalação (Modelo TV): casa, visitante ou os dois.
  const lineupBarShow = safeObject(value.visual.lineupBarShow) ? value.visual.lineupBarShow : {};
  value.visual.lineupBarShow = {
    id: Math.max(0, Math.floor(Number(lineupBarShow.id) || 0)),
    action: lineupBarShow.action === 'show' ? 'show' : 'hide',
    mode: ['home', 'away', 'both'].includes(lineupBarShow.mode) ? lineupBarShow.mode : 'home'
  };
  // Promo de evento (Modelo TV): logo (imagem) e duas linhas de texto.
  const promoShow = safeObject(value.visual.promoShow) ? value.visual.promoShow : {};
  const promoSeconds = Math.round(Number(promoShow.seconds) || 0);
  const promoLogo = cleanImage(promoShow.logo);
  value.visual.promoShow = {
    id: Math.max(0, Math.floor(Number(promoShow.id) || 0)),
    action: promoShow.action === 'show' ? 'show' : 'hide',
    seconds: promoSeconds ? Math.max(1, Math.min(120, promoSeconds)) : 10,
    fixed: Boolean(promoShow.fixed),
    logo: promoLogo.length <= 3 * 1024 * 1024 ? promoLogo : '',
    title: cleanText(promoShow.title, 40),
    line: cleanText(promoShow.line, 50)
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
    inNumber: cleanText(pair.inNumber, 4), inName: cleanText(pair.inName, 80), ...(cleanText(pair.minute, 8) ? { minute: cleanText(pair.minute, 8) } : {})
  }));
  const rawSubEvents = (Array.isArray(sub.events) ? sub.events : []).filter(safeObject).slice(0, 10).map(event => ({
    side: event.side === 'away' ? 'away' : 'home',
    pairs: (Array.isArray(event.pairs) ? event.pairs : []).filter(safeObject).slice(0, 5).map(pair => ({
      outNumber: cleanText(pair.outNumber, 4), outName: cleanText(pair.outName, 80),
      inNumber: cleanText(pair.inNumber, 4), inName: cleanText(pair.inName, 80), ...(cleanText(pair.minute, 8) ? { minute: cleanText(pair.minute, 8) } : {})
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
  // Alerta de doação (LivePix ou teste do painel): nome, valor em centavos e mensagem.
  const donation = safeObject(value.visual.donationShow) ? value.visual.donationShow : {};
  value.visual.donationShow = {
    id: Math.max(0, Math.floor(Number(donation.id) || 0)),
    action: donation.action === 'show' ? 'show' : 'hide',
    name: cleanText(donation.name, 60), message: cleanText(donation.message, 240),
    amount: Math.max(0, Math.min(100000000, Math.round(Number(donation.amount) || 0))), currency: cleanText(donation.currency, 6) || 'BRL'
  };
  value.visual.cardShow = {
    id: Math.max(0, Math.floor(Number(card.id) || 0)),
    side: card.side === 'away' ? 'away' : 'home',
    type: ['yellow', 'red', 'secondYellow'].includes(card.type) ? card.type : 'yellow',
    catalogPlayerId: cleanId(card.catalogPlayerId),
    number: cleanText(card.number, 4),
    name: cleanText(card.name, 80),
    role: card.role === 'coach' ? 'coach' : '',
    // Terceiro amarelo: a segunda linha troca para "FORA DO PRÓXIMO JOGO".
    suspended: card.suspended === true && card.type !== 'red'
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
    withGoal: Boolean(scorer.withGoal),
    // Gol contra: o lado é o do time que ganhou o gol; o jogador é do outro time.
    ownGoal: Boolean(scorer.ownGoal)
  };
  // Trilhas de gol: volume do overlay (0–100) e pedido de tocar ou parar do painel.
  const trackVolume = value.visual.trackVolume === '' || value.visual.trackVolume === null ? NaN : Number(value.visual.trackVolume);
  value.visual.trackVolume = Number.isFinite(trackVolume) ? Math.min(100, Math.max(0, Math.round(trackVolume))) : 80;
  // Trilha no gol: sozinha (padrão) ou só pelos botões.
  value.visual.trackAuto = value.visual.trackAuto !== false;
  const trackRequest = safeObject(value.visual.trackShow) ? value.visual.trackShow : {};
  value.visual.trackShow = {
    id: Math.max(0, Math.floor(Number(trackRequest.id) || 0)),
    action: trackRequest.action === 'play' ? 'play' : 'stop',
    side: trackRequest.side === 'away' ? 'away' : 'home'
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
  const events = normalizeEvents(value.events);
  if (JSON.stringify(value.events || null) !== JSON.stringify(events)) changed = true;
  value.events = events;
  const officialNames = officialNamesFor(value);
  if (JSON.stringify(value.officialNames || []) !== JSON.stringify(officialNames)) changed = true;
  value.officialNames = officialNames;
  if (migrateOldCatalog(value)) changed = true;
  const normalizedCatalog = normalizeCatalog(value.catalog);
  for (const comp of normalizedCatalog.competitions) {
    if (value.visual.liveRounds?.[comp.id]?.cup?.enabled) comp.sofaCupEnabled = true;
  }
  if (JSON.stringify(value.catalog || {}) !== JSON.stringify(normalizedCatalog)) changed = true;
  value.catalog = normalizedCatalog;
  if (!safeObject(value.settings)) {
    value.settings = {};
    changed = true;
  }
  if (typeof value.settings.supersampling !== 'boolean') {
    value.settings.supersampling = false;
    changed = true;
  }
  // Cores dos times: com a chave ligada (padrão), time do jogo ligado ao Banco usa as cores do Banco.
  if (typeof value.settings.teamColorsBank !== 'boolean') {
    value.settings.teamColorsBank = true;
    changed = true;
  }
  if (value.settings.teamColorsBank && applyBankColors(value)) changed = true;
  if (Number(value.version) < 15) changed = true;
  value.version = 15;
  syncLegacyPrimary(value);
  return changed;
}

if (migrateState(state) && isMain) atomicWrite();
// Central de acontecimentos: referência do estado (o que já estava aqui ao abrir o servidor não vira acontecimento).
let eventMemory = EventCentral.detectEvents(null, state).memory;

function headers(extra = {}) {
  return {
    'Cache-Control': 'no-store, max-age=0',
    ...extra
  };
}

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]'].flatMap(host => port === 80 ? [host, `${host}:80`] : [`${host}:${port}`]));
const localOrigins = new Set([...localHosts].map(host => `http://${host}`));

function allowCors(res, origin) {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (origin !== '*') res.setHeader('Vary', 'Origin');
}

// Pedidos locais só são aceitos com Host local (bloqueia DNS rebinding) e sem Origin de outro site.
function localAccess(req, pathname) {
  if (!localHosts.has(String(req.headers.host || '').toLowerCase())) return null;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (!origin || localOrigins.has(origin)) return { cors: '' };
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

// Corpo binário com limite: passando dele, o resto é descartado (sem derrubar a conexão) e o resultado avisa.
function readBodyBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => resolve({ tooLarge: size > limit, body: size > limit ? Buffer.alloc(0) : Buffer.concat(chunks) }));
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

// Lista de acontecimentos: cada mudança gravada passa pela central (origem e jogo de quem mudou); os jogos em
// quietGameIds só atualizam a referência (primeira leitura do SofaScore, troca do link).
function recordEvents(origin = 'painel', gameId = '', quietGameIds = []) {
  const result = EventCentral.detectEvents(eventMemory, state, { origin, gameId: gameId || (state.games && state.games.activeId) || '', now: Date.now(), quietGameIds });
  eventMemory = result.memory;
  if (!result.events.length) return 0;
  const list = safeObject(state.events) ? state.events : (state.events = { seq: 0, items: [] });
  const now = Date.now();
  result.events.forEach(event => { list.seq += 1; list.items.push({ id: list.seq, at: now, ...event }); });
  list.items = list.items.slice(-EVENTS_LIMIT);
  return result.events.length;
}

function normalizeEvents(source) {
  const value = safeObject(source) ? source : {};
  const seq = Math.max(0, Math.floor(Number(value.seq) || 0));
  const items = (Array.isArray(value.items) ? value.items : []).filter(item => safeObject(item) && Number(item.id) > 0 && Number(item.id) <= seq && typeof item.type === 'string');
  return { seq, items: items.slice(-EVENTS_LIMIT) };
}

function commit(origin = 'painel', gameId = '', quietGameIds = [], immediate = false) {
  syncLegacyPrimary(state);
  const seqBefore = Number(state.events && state.events.seq) || 0;
  recordEvents(origin, gameId, quietGameIds);
  const seqAfter = Number(state.events && state.events.seq) || 0;
  state.revision = Math.max(0, Number(state.revision) || 0) + 1;
  if (!immediate && origin === 'sofascore' && seqAfter === seqBefore) scheduleWrite(15000);
  else atomicWrite();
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

// Pedido que veio pelo link de fora (chega ao servidor como local).
const fromTunnel = req => Boolean(req.headers['x-placar-remote-panel']);

// Exportar pacote: programa + banco limpo para compartilhar. Só entra o que está nestas listas.
const PACKAGE_ROOT = 'Placar-Studio-Live';
const PACKAGE_FILES = ['server.js', 'zip-export.js', 'youtube-tracks.js', 'roblox-players.js', 'botoes.js', 'deck-icons.js', 'stream-deck-plugin.js', 'obs-bridge.js', 'remote-panel-tunnel.js', 'package.json', 'package-lock.json',
  'LEIA-ME.txt', 'LICENSE.txt', 'THIRD_PARTY_NOTICES.md', 'ANTON-OFL.txt', 'Placar Studio Live.exe', 'tools/cloudflared.exe'];
const PACKAGE_FOLDERS = ['public', 'runtime', 'node_modules', 'windows-feeder', 'launcher', 'licenses'];

function packageState(current, defaults) {
  const value = structuredClone(defaults);
  value.catalog = structuredClone(current.catalog || {});
  value.officialNames = structuredClone(current.officialNames || []);
  value.remote = { ...(value.remote || {}), enabled: false, devices: [] };
  return value;
}

function packageEntries() {
  const entries = [];
  const addFile = (source, name) => {
    if (fs.existsSync(source) && fs.statSync(source).isFile()) entries.push({ name: `${PACKAGE_ROOT}/${name}`, path: source });
  };
  const addFolder = (source, name) => {
    if (!fs.existsSync(source)) return;
    for (const item of fs.readdirSync(source, { withFileTypes: true })) {
      const child = path.join(source, item.name);
      if (item.isDirectory()) addFolder(child, `${name}/${item.name}`);
      else if (item.isFile()) addFile(child, `${name}/${item.name}`);
    }
  };
  PACKAGE_FILES.forEach(name => addFile(path.join(root, ...name.split('/')), name));
  fs.readdirSync(root).filter(name => /\.(bat|ps1)$/i.test(name)).forEach(name => addFile(path.join(root, name), name));
  PACKAGE_FOLDERS.forEach(name => addFolder(path.join(root, name), name));
  addFile(defaultStatePath, 'data/default-state.json');
  addFolder(fontsRoot, 'data/fonts');
  addFolder(tracksRoot, 'data/trilhas');
  const clean = packageState(state, readJson(defaultStatePath));
  entries.push({ name: `${PACKAGE_ROOT}/data/state.json`, data: Buffer.from(JSON.stringify(clean, null, 2)) });
  return entries;
}

function packageFileName() {
  const version = readJson(path.join(root, 'package.json')).version;
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return `${PACKAGE_ROOT}-${version}-pacote-${day}.zip`;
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
  return ['/api/remote/request', '/api/remote/status', '/api/remote/heartbeat', '/api/remote/link', '/api/image-proxy'].includes(pathname);
}

function feederSource(type, id = '') {
  const normalizedType = ['windows', 'device', 'browser'].includes(type) ? type : 'browser';
  const normalizedId = cleanText(id, 120) || (normalizedType === 'windows' ? 'windows' : 'local');
  return { type: normalizedType, id: normalizedId, key: `${normalizedType}:${normalizedId}` };
}

function feederModeAllows(game, source) {
  const config = (game && game.sofascore) || {};
  if (config.feederMode === 'off') return false;
  if (config.feederMode === 'windows') return source.type === 'windows';
  if (config.feederMode === 'device') return source.type === 'device' && source.id === config.feederDeviceId;
  return true;
}

function claimFeeder(game, source, claim = true) {
  if (!game || !feederModeAllows(game, source)) return false;
  const config = (game && game.sofascore) || {};
  if (config.feederMode !== 'auto') return true;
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

function assignmentsForGame(game, source, claim = true) {
  if (!game) return [];
  const assignments = [];
  const active = claimFeeder(game, source, claim);

  const sofaUrl = game.sofascore && game.sofascore.url;
  if (sofaUrl && sofascoreIdentity(sofaUrl)) {
    const config = game.sofascore;
    assignments.push({
      id: `${game.id}:sofascore`,
      gameId: game.id,
      name: game.name,
      url: cleanText(sofaUrl, 2000),
      provider: 'sofascore',
      urlRevision: Math.max(0, Number(config.urlRevision) || 0),
      urlUpdatedAt: Math.max(0, Number(config.urlUpdatedAt) || 0),
      urlUpdatedBy: cleanText(config.urlUpdatedBy, 120),
      feederMode: config.feederMode || 'auto',
      feederDeviceId: cleanText(config.feederDeviceId, 120),
      cupTournamentId: cupTournamentForGame(game),
      active
    });
  }

  return assignments;
}

function assignmentFor(gameId, source, claim = true) {
  const game = gameItems().find(item => item.id === cleanText(gameId, 50)) || primaryGame();
  if (!game) return null;
  const list = assignmentsForGame(game, source, claim);
  return list[0] || null;
}

function updateGameUrl(game, nextUrl, updatedBy) {
  if (!game) return false;
  const cleanUrl = cleanText(nextUrl, 2000);
  if (cleanUrl && !sofascoreIdentity(cleanUrl)) {
    throw new Error('Use um link válido de jogo do SofaScore.');
  }
  const targetConfig = game.sofascore;
  const previousUrl = cleanText(targetConfig && targetConfig.url, 2000);
  if (previousUrl === cleanUrl) return false;
  targetConfig.url = cleanUrl;
  targetConfig.urlRevision = Math.max(0, Number(targetConfig.urlRevision) || 0) + 1;
  targetConfig.urlUpdatedAt = Date.now();
  targetConfig.urlUpdatedBy = cleanText(updatedBy, 120);
  feederLeases.delete(game.id);
  resetSofaScoreMatch(game, sofascoreIdentity(cleanUrl) ? 'Aguardando o jogo selecionado' : 'Selecione o link do jogo');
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
      configured: ['auto', 'windows'].includes(game.sofascore.feederMode) && Boolean(sofascoreIdentity(game.sofascore.url)),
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

function normalizePeriod(value, clockSeconds = null, secondExtraStart = 105 * 60) {
  const raw = cleanText(value, 80);
  const normalized = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/apos.*penalt|after.*penalt/.test(normalized)) return 'FINISHED';
  if (/penalt/.test(normalized)) return 'PENALTIES';
  if (/int.*prorrog|intervalo.*prorrog|intervalo.*extra/.test(normalized)) return 'EXTRA_INTERVAL';
  if (/(2|segundo).*(prorrog|extra)/.test(normalized)) return 'EXTRA_SECOND';
  if (/(1|primeiro).*(prorrog|extra)/.test(normalized)) return 'EXTRA_FIRST';
  if (/intervalo|half.?time/.test(normalized) && Number.isFinite(clockSeconds) && clockSeconds >= secondExtraStart) return 'EXTRA_INTERVAL';
  if (/prorrog|extra.?time/.test(normalized)) {
    return Number.isFinite(clockSeconds) && clockSeconds >= secondExtraStart ? 'EXTRA_SECOND' : 'EXTRA_FIRST';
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
  if (/\b(fim|ft|final|ended|finished|encerrad[oa]|finalizad[oa]|terminad[oa]|termino|full.?time|aet|ap|concluid[oa])\b|encerr|finaliz|finished|ended|termin/.test(normalized)) return 'FINISHED';
  if (/aquec|warm/.test(normalized)) return 'WARMUP';
  if (/agend|nao inici|pre.?jogo|scheduled/.test(normalized)) return 'PRE_GAME';
  return '';
}

function parseClockReading(value, precisionHint = '') {
  const raw = cleanText(value, 30);
  if (!raw) return null;
  const fullWithStoppage = raw.match(/^(\d{1,3}):([0-5]\d)\s*\+\s*(\d{1,2}):([0-5]\d)\s*(?:['’′])?$/);
  if (fullWithStoppage) {
    const baseMinutes = Number(fullWithStoppage[1]);
    const baseSeconds = Number(fullWithStoppage[2]);
    const addedMinutes = Number(fullWithStoppage[3]);
    const addedSeconds = Number(fullWithStoppage[4]);
    const stoppageSeconds = addedMinutes * 60 + addedSeconds;
    return {
      seconds: Math.max(0, baseMinutes * 60 + baseSeconds + stoppageSeconds),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds
    };
  }
  const fullWithBoard = raw.match(/^(\d{1,3}):([0-5]\d)\s*\+\s*(\d{1,2})\s*(?:['’′])?$/);
  if (fullWithBoard) {
    const baseMinutes = Number(fullWithBoard[1]);
    const baseSeconds = Number(fullWithBoard[2]);
    return {
      seconds: Math.max(0, baseMinutes * 60 + baseSeconds),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds: 0,
      announcedStoppageMinutes: Number(fullWithBoard[3])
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
      stoppageSeconds,
      announcedStoppageMinutes: 0
    };
  }
  const withSeconds = raw.match(/^(\d{1,3}):([0-5]\d)$/);
  if (withSeconds) {
    const baseMinutes = Number(withSeconds[1]);
    return {
      seconds: Math.max(0, baseMinutes * 60 + Number(withSeconds[2])),
      precision: 'seconds',
      baseMinutes,
      stoppageSeconds: 0,
      announcedStoppageMinutes: 0
    };
  }
  const stoppageMinutes = raw.match(/^(\d{1,3})\s*(?:['’′])?\s*\+\s*(\d{1,2})\s*(?:['’′]|min(?:uto)?s?\.?)?$/i);
  if (stoppageMinutes) {
    if (precisionHint && precisionHint !== 'minutes') return null;
    const baseMinutes = Number(stoppageMinutes[1]);
    const addedMinutes = Number(stoppageMinutes[2]);
    return {
      seconds: Math.max(0, baseMinutes * 60),
      precision: 'minutes',
      baseMinutes,
      stoppageSeconds: 0,
      announcedStoppageMinutes: addedMinutes
    };
  }
  const minutesOnly = raw.match(/^(\d{1,3})\s*(?:['’′]|min(?:uto)?s?\.?)?$/i);
  if (!minutesOnly || (precisionHint && precisionHint !== 'minutes')) return null;
  const baseMinutes = Number(minutesOnly[1]);
  // No futebol, a notação de minuto (ex.: 1', 46', 91') indica o minuto corrente em andamento:
  // 1' = 00:00 a 00:59 (início em 00:00)
  // 46' = 45:00 a 45:59 (início em 45:00)
  // 91' = 90:00 a 90:59 (início em 90:00)
  // Utilizar baseMinutes * 60 adiantava o cronômetro em 1 minuto inteiro na saída.
  const secondBase = baseMinutes > 0 ? (baseMinutes - 1) * 60 : 0;
  return {
    seconds: Math.max(0, secondBase),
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

function buildPenaltyRounds(homeKicks = [], awayKicks = []) {
  const safeHome = Array.isArray(homeKicks) ? homeKicks : [];
  const safeAway = Array.isArray(awayKicks) ? awayKicks : [];
  const maxKicks = Math.max(5, safeHome.length, safeAway.length);
  const roundCount = Math.max(1, Math.ceil(maxKicks / 5));
  const rounds = [];

  for (let r = 0; r < roundCount; r++) {
    const roundHome = [];
    const roundAway = [];
    for (let i = 0; i < 5; i++) {
      const idx = r * 5 + i;
      roundHome.push(idx < safeHome.length ? safeHome[idx] : null);
      roundAway.push(idx < safeAway.length ? safeAway[idx] : null);
    }
    rounds.push({
      id: `round_${r + 1}`,
      name: `Rodada ${r + 1}`,
      home: roundHome,
      away: roundAway
    });
  }

  let activeRoundId = 'round_1';
  if (rounds.length > 1) {
    const lastRound = rounds[rounds.length - 1];
    const hasAnyInLast = lastRound.home.some(v => v !== null) || lastRound.away.some(v => v !== null);
    activeRoundId = hasAnyInLast ? lastRound.id : rounds[rounds.length - 2].id;
  }

  return { rounds, activeRoundId };
}

function applyPenaltyShootout(game, payload, config, provider) {
  const shootout = penaltyShootoutState(payload);
  const rawPeriod = cleanText(payload.period || payload.periodLabel || payload.status, 80);
  const normalizedObservedPeriod = normalizePeriod(rawPeriod);
  const isPeriodPenalties = normalizedObservedPeriod === 'PENALTIES';
  const isPeriodFinished = normalizedObservedPeriod === 'FINISHED' || /apos.*penalt|after.*penalt/i.test(rawPeriod);

  const shootoutDetected = Boolean(shootout || payload.penaltyShootoutDetected || isPeriodPenalties || (payload.penaltyKicks && (payload.penaltyKicks.home?.length || payload.penaltyKicks.away?.length)));
  if (!shootoutDetected) return null;

  const penaltyAutomation = game.penalties || {};
  const shootoutFinished = Boolean((shootout && shootout.finished) || payload.penaltyShootoutFinished === true || isPeriodFinished);

  let observedPeriod = normalizedObservedPeriod;
  const isActive = (shootout && shootout.active) || payload.penaltyShootoutActive === true || isPeriodPenalties;

  if (shootoutFinished) {
    observedPeriod = penaltyAutomation.autoExit !== false ? 'FINISHED' : '';
  } else {
    observedPeriod = penaltyAutomation.autoEnter !== false ? (isActive ? 'PENALTIES' : 'PENALTY_WAIT') : '';
  }

  const homeScore = shootout ? shootout.home : (finiteNumber(payload.penaltyScoreHome) ?? 0);
  const awayScore = shootout ? shootout.away : (finiteNumber(payload.penaltyScoreAway) ?? 0);

  config.penaltyShootoutDetected = true;
  config.penaltyScoreHome = homeScore;
  config.penaltyScoreAway = awayScore;
  config.lastStatus = shootoutFinished
    ? penaltyAutomation.autoExit !== false
      ? `Encerrado após pênaltis · ${homeScore} × ${awayScore}`
      : `Pênaltis encerrados · ${homeScore} × ${awayScore} · aguardando comando manual`
    : isActive
      ? penaltyAutomation.autoEnter !== false
        ? `Pênaltis em andamento · ${homeScore} × ${awayScore}`
        : `Pênaltis detectados · ${homeScore} × ${awayScore} · aguardando exibição manual`
      : penaltyAutomation.autoEnter !== false
        ? 'Penalidades · aguardando a primeira cobrança'
        : 'Penalidades detectadas · aguardando exibição manual';

  // Sincronização dos rounds de pênaltis
  const sync = config.sync || {};
  const scoreAllowed = (sync.score !== false) && shouldFeedModule(game, provider, 'score');
  if (scoreAllowed) {
    let homeKicks = Array.isArray(payload.penaltyKicks && payload.penaltyKicks.home) ? payload.penaltyKicks.home : null;
    let awayKicks = Array.isArray(payload.penaltyKicks && payload.penaltyKicks.away) ? payload.penaltyKicks.away : null;

    if (!homeKicks && !awayKicks && (homeScore > 0 || awayScore > 0)) {
      const currentRounds = Array.isArray(game.penalties && game.penalties.rounds) ? game.penalties.rounds : [];
      const currentHomeScored = currentRounds.reduce((sum, r) => sum + (r.home || []).filter(v => v === true).length, 0);
      const currentAwayScored = currentRounds.reduce((sum, r) => sum + (r.away || []).filter(v => v === true).length, 0);
      if (currentHomeScored !== homeScore || currentAwayScored !== awayScore) {
        homeKicks = Array.from({ length: homeScore }, () => true);
        awayKicks = Array.from({ length: awayScore }, () => true);
      }
    }

    if (homeKicks !== null || awayKicks !== null) {
      const { rounds, activeRoundId } = buildPenaltyRounds(homeKicks || [], awayKicks || []);
      if (!safeObject(game.penalties)) game.penalties = defaultPenalties();
      game.penalties.rounds = rounds;
      game.penalties.activeRoundId = activeRoundId;
    }
  }

  return { shootout, observedPeriod, shootoutFinished };
}

function sofascoreIdentity(value) {
  try {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const url = new URL(raw);
    if (!/(^|\.)sofascore\.com$/i.test(url.hostname)) return null;
    const pathname = url.pathname.replace(/\/+$/, '');
    const parts = pathname.split('/').filter(Boolean);

    // Deve ser uma rota de jogo/evento (ex: /pt/football/match/..., /match/..., /football/match/...)
    // Rejeitar rotas de times (/team/...), torneios (/tournament/...), jogadores (/player/...)
    const invalidTop = ['team', 'tournament', 'player', 'manager', 'news', 'category'];
    const filteredParts = parts.filter(p => !/^[a-z]{2}(-[a-z]{2})?$/i.test(p)); // remove prefixo de idioma como 'pt'
    if (filteredParts.length === 0 || invalidTop.includes(filteredParts[0].toLowerCase())) {
      return null;
    }
    const hasMatchKeyword = filteredParts.some(p => ['match', 'event'].includes(p.toLowerCase()));
    if (!hasMatchKeyword && filteredParts.length < 2) {
      return null;
    }

    // Tentar extrair eventId do hash (#id:16348620)
    let eventId = '';
    const hash = url.hash || '';
    const hashMatch = hash.match(/id:([0-9a-zA-Z_-]+)/i);
    if (hashMatch) {
      eventId = hashMatch[1];
    }

    // Tentar extrair de query (?id=16348620 ou ?eventId=16348620)
    if (!eventId) {
      eventId = cleanText(url.searchParams.get('id') || url.searchParams.get('eventId'), 80);
    }

    // Extrair slug e shortCode do path
    const matchIndex = filteredParts.findIndex(p => ['match', 'event'].includes(p.toLowerCase()));
    let slug = '';
    let shortCode = '';
    if (matchIndex !== -1 && matchIndex + 1 < filteredParts.length) {
      slug = cleanText(filteredParts[matchIndex + 1], 120);
      if (matchIndex + 2 < filteredParts.length) {
        shortCode = cleanText(filteredParts[matchIndex + 2], 80);
      }
    } else if (filteredParts.length > 0) {
      slug = cleanText(filteredParts[filteredParts.length - 1], 120);
    }

    if (!eventId && shortCode && /^\d+$/.test(shortCode)) {
      eventId = shortCode;
    }
    if (!eventId && slug && /^\d+$/.test(slug)) {
      eventId = slug;
    }

    const id = eventId || shortCode || slug;
    if (!id) return null;

    return {
      id,
      eventId: eventId || '',
      slug,
      shortCode,
      pathname
    };
  } catch {
    return null;
  }
}

function detectFeederProvider(value) {
  if (sofascoreIdentity(value)) return 'sofascore';
  return null;
}

function normalizeFeederMatchUrl(value) {
  const text = cleanText(value, 2000);
  if (!text) return '';
  if (sofascoreIdentity(text)) return text;
  return '';
}

function sameSofaScoreMatch(first, second) {
  const left = sofascoreIdentity(first);
  const right = sofascoreIdentity(second);
  if (!left || !right) return false;

  // 1. Se ambos tiverem shortCode (código alfanumérico único da rota SofaScore, ex: 'COsxZub')
  if (left.shortCode && right.shortCode) {
    return left.shortCode.toLowerCase() === right.shortCode.toLowerCase();
  }

  // 2. Se ambos tiverem eventId
  if (left.eventId && right.eventId) {
    return String(left.eventId).toLowerCase() === String(right.eventId).toLowerCase();
  }

  // 3. Se ambos tiverem id direto e forem iguais
  if (left.id && right.id && String(left.id).toLowerCase() === String(right.id).toLowerCase()) {
    return true;
  }

  // 4. Se um tem eventId e o outro tem id correspondente
  if (left.eventId && right.id && String(left.eventId).toLowerCase() === String(right.id).toLowerCase()) {
    return true;
  }
  if (right.eventId && left.id && String(right.eventId).toLowerCase() === String(left.id).toLowerCase()) {
    return true;
  }

  // 5. Normalização de pathname (removendo idioma /pt/, /en/ e barra final)
  const normPath = (p) => String(p || '')
    .toLowerCase()
    .replace(/\/+$/, '')
    .replace(/^\/[a-z]{2}(-[a-z]{2})?\//i, '/');

  if (left.pathname && right.pathname) {
    return normPath(left.pathname) === normPath(right.pathname);
  }

  return false;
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

function namesCompatible(feedName, catalogName) {
  const left = normalizeSearchName(feedName);
  const right = normalizeSearchName(catalogName);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftTokens = left.split(' ').filter(Boolean);
  const rightTokens = right.split(' ').filter(Boolean);
  if (!leftTokens.length || !rightTokens.length) return false;

  // Monônimos de uma única palavra (ex: "Gabriel", "Pedro") nunca devem casar com nomes compostos diferentes
  if (leftTokens.length === 1 && rightTokens.length > 1) return false;
  if (rightTokens.length === 1 && leftTokens.length > 1) return false;

  const matchesDirectional = (shortTokens, fullTokens) => {
    const words = shortTokens.filter(token => token.length >= 2);
    const initials = shortTokens.filter(token => token.length === 1);
    if (!words.length && !initials.length) return false;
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

function findBestPlayerMatch(searchName, searchExternalId = '', searchCatalogPlayerId = '', playerPool = [], options = {}) {
  if (!Array.isArray(playerPool) || !playerPool.length) return null;

  const targetExtId = cleanText(searchExternalId, 100).toLowerCase();
  const targetCatId = cleanId(searchCatalogPlayerId);
  const targetNormName = normalizeSearchName(searchName);
  const targetNumber = cleanText(options.number, 4);

  const getPlayerExtId = player => {
    if (!player) return '';
    return cleanText(
      player.externalId
      || (player.externalIds && player.externalIds.sofascore)
      || '',
      100
    ).toLowerCase();
  };

  const getPlayerId = player => {
    if (!player) return '';
    return cleanId(player.id || player.catalogPlayerId || '');
  };

  // 1. Prioridade 1: Match por externalId (ID do SofaScore)
  if (targetExtId) {
    const byExt = playerPool.find(p => getPlayerExtId(p) === targetExtId);
    if (byExt) return byExt;
  }

  // 2. Prioridade 2: Match por ID do catálogo
  if (targetCatId) {
    const byCat = playerPool.find(p => getPlayerId(p) === targetCatId);
    if (byCat) return byCat;
  }

  // 3. Prioridade 3: Match exato de nome (normalizado)
  if (targetNormName) {
    const exactMatches = playerPool.filter(p => normalizeSearchName(p && p.name) === targetNormName);
    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length > 1) {
      if (targetNumber) {
        const byNum = exactMatches.find(p => cleanText(p.number, 4) === targetNumber);
        if (byNum) return byNum;
      }
      return exactMatches[0];
    }
  }

  // 4. Prioridade 4: Compatibilidade de nomes (abreviações, iniciais, compostos)
  if (targetNormName) {
    const compatible = playerPool.filter(p => p && p.name && namesCompatible(searchName, p.name));
    if (compatible.length === 1) return compatible[0];
    if (compatible.length > 1) {
      if (targetNumber) {
        const byNum = compatible.find(p => cleanText(p.number, 4) === targetNumber);
        if (byNum) return byNum;
      }
      return null;
    }
  }

  return null;
}


function resolveCatalogTeam(game, side, payload = {}, sourceTeam = {}) {
  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  const teams = Array.isArray(catalog.teams) ? catalog.teams : [];
  if (!teams.length) return null;
  const currentTeamName = (safeObject(payload) && payload[`${side}Name`])
    || (sourceTeam && sourceTeam.name)
    || (game && game.teams && game.teams[side] && game.teams[side].name);
  const existingId = cleanId(
    (game && game.lineups && game.lineups[side] && game.lineups[side].catalogTeamId)
    || (game && game.teams && game.teams[side] && game.teams[side].catalogTeamId)
  );
  if (existingId) {
    const byId = teams.find(team => team.id === existingId);
    if (byId) {
      if (!currentTeamName || namesCompatible(currentTeamName, byId.name) || ['time da casa', 'time visitante'].includes(normalizeSearchName(currentTeamName))) {
        return byId;
      }
    }
  }
  const extId = cleanText((safeObject(sourceTeam) && sourceTeam.externalId) || (safeObject(payload) && payload[`${side}ExternalId`]), 100).toLowerCase();
  if (extId) {
    const byExt = teams.find(team => (cleanText(team.externalIds && team.externalIds.sofascore, 100) || cleanText(team.externalId, 100)).toLowerCase() === extId);
    if (byExt) return byExt;
  }
  const rawName = normalizeSearchName(currentTeamName);
  if (rawName && !['time da casa', 'time visitante'].includes(rawName)) {
    const exact = teams.find(team => !team.baseTeamId && normalizeSearchName(team.name) === rawName);
    if (exact) return exact;
    const partial = teams.filter(team => !team.baseTeamId && namesCompatible(rawName, team.name));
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
  let matched = findBestPlayerMatch(base.name, extId, base.catalogPlayerId, roster, { number: base.number });
  if (!matched && !roster.some(p => p.id === base.catalogPlayerId)) {
    matched = findBestPlayerMatch(base.name, extId, base.catalogPlayerId, allPlayers, { number: base.number });
  }
  if (!matched && base.number && roster.length) {
    const numMatches = roster.filter(player => playerNumberForTeam(player) === base.number);
    if (numMatches.length === 1) matched = numMatches[0];
  }
  if (matched) {
    const membership = catalogTeam && Array.isArray(matched.memberships)
      ? matched.memberships.find(link => link.teamId === catalogTeam.id)
      : null;
    base.catalogPlayerId = matched.id;
    if (!base.number) base.number = cleanText((membership && membership.number) || matched.number, 4);
    if (!base.position) base.position = normalizePlayerPosition((membership && membership.position) || matched.position, fallback.position);
    // Foto do Banco tem prioridade sobre a do SofaScore; sem foto no Banco, fica a que veio.
    const bancoPhoto = cleanImage((membership && membership.photo) || matched.photo);
    if (bancoPhoto) base.photo = bancoPhoto;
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

// Substituições registradas antes de a escalação chegar (sem lugar no time, slot -1): depois que o time é preenchido,
// quem entrou ocupa o lugar de quem saiu e deixa o banco.
function replayPendingSubstitutions(target, pairs) {
  for (const pair of pairs) {
    const out = pair.out || {};
    const incoming = pair.in || {};
    const starters = target.starters.filter(player => player && player.name);
    const matchedOut = findBestPlayerMatch(out.name, out.externalId, out.catalogPlayerId, starters, { number: out.number });
    const slot = matchedOut ? target.starters.indexOf(matchedOut) : -1;
    if (slot < 0) continue;
    const bench = Array.isArray(target.bench) ? target.bench : [];
    const matchedIn = findBestPlayerMatch(incoming.name, incoming.externalId, incoming.catalogPlayerId, bench.filter(player => player && player.name), { number: incoming.number });
    const benchIndex = matchedIn ? bench.indexOf(matchedIn) : -1;
    const outPlayer = target.starters[slot];
    target.starters[slot] = normalizeLineupPlayer({ ...(matchedIn || incoming), position: (matchedIn || incoming).position === 'GK' ? 'GK' : outPlayer.position }, outPlayer);
    if (benchIndex >= 0) target.bench = bench.filter((_, index) => index !== benchIndex);
    pair.slot = slot;
    pair.benchIndex = benchIndex;
  }
}

function applyAutomaticLineupTeam(target, source, catalogTeam = null, catalog = null, perSide = 11) {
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
    // Sem foto no Banco, vale a do SofaScore (proxy de imagens).
    if (!(matchedCoach && matchedCoach.photo) && cleanImage(source.coachPhoto)) target.coachPhoto = cleanImage(source.coachPhoto);
    changed = true;
  }
  // Só uma substituição que já trocou alguém no time (slot >= 0) protege a escalação de ser sobrescrita.
  const subPairs = Array.isArray(target.subLog) ? target.subLog.flatMap(entry => (entry && Array.isArray(entry.pairs) ? entry.pairs : [])) : [];
  const hasActiveSubs = subPairs.some(pair => Number(pair.slot) >= 0);
  const pendingSubs = subPairs.filter(pair => !(Number(pair.slot) >= 0));
  let filledStarters = false;
  const defaults = defaultLineupStarters();
  const rawStarters = Array.isArray(source.starters) ? source.starters.slice(0, 11) : [];
  const starters = rawStarters
    .map((player, index) => enrichLineupPlayerWithCatalog(player, defaults[index], catalogTeam, catalog))
    .filter(player => player.name);
  if (starters.length >= Math.min(7, playersPerSide(perSide)) && !hasActiveSubs) {
    target.starters = defaults.map((fallback, index) => {
      const existing = (Array.isArray(target.starters) && target.starters[index]) || {};
      const currentCards = Number(existing.yellowCards) || 0;
      if (starters[index]) {
        return normalizeLineupPlayer({ ...starters[index], yellowCards: starters[index].yellowCards || currentCards }, fallback);
      }
      return normalizeLineupPlayer({}, fallback);
    });
    filledStarters = true;
    changed = true;
  }
  const rawBench = Array.isArray(source.bench) ? source.bench.slice(0, lineupBenchMax(target.benchMax)) : [];
  const bench = rawBench
    .map(player => enrichLineupPlayerWithCatalog(player, {}, catalogTeam, catalog))
    .filter(player => player.name);
  if (bench.length && !hasActiveSubs) {
    target.bench = bench.map((b, i) => {
      const existing = (Array.isArray(target.bench) && target.bench[i]) || {};
      const currentCards = Number(existing.yellowCards) || 0;
      return normalizeLineupPlayer({ ...b, yellowCards: b.yellowCards || currentCards });
    });
    changed = true;
  }
  if (filledStarters && pendingSubs.length) replayPendingSubstitutions(target, pendingSubs);
  return changed;
}

function applyAutomaticLineups(game, source, payload = {}) {
  if (!game || !safeObject(source) || !game.lineups) return false;
  const isSofa = payload && payload.provider === 'sofascore';
  const provider = 'sofascore';
  if (!shouldFeedModule(game, provider, 'lineup')) return false;

  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  const allowsProvider = side => {
    if (!game.lineups[side]) return false;
    const teamSource = game.lineups[side].source;
    if (teamSource === 'manual' || teamSource === 'catalog') return false;
    if (teamSource === provider) return true;
    const configuredSource = game.feedSources && game.feedSources.lineup;
    return configuredSource === provider || (!teamSource && configuredSource !== 'manual' && configuredSource !== 'catalog');
  };
  const homeAllowed = allowsProvider('home');
  const awayAllowed = allowsProvider('away');
  const homeCatalogTeam = homeAllowed ? resolveCatalogTeam(game, 'home', payload, source.home) : null;
  const awayCatalogTeam = awayAllowed ? resolveCatalogTeam(game, 'away', payload, source.away) : null;
  const homeChanged = homeAllowed && applyAutomaticLineupTeam(game.lineups.home, source.home, homeCatalogTeam, catalog, game.match && game.match.playersPerSide);
  const awayChanged = awayAllowed && applyAutomaticLineupTeam(game.lineups.away, source.away, awayCatalogTeam, catalog, game.match && game.match.playersPerSide);
  if (!homeChanged && !awayChanged) return false;
  game.lineups.lastUpdate = Date.now();
  const homeCount = game.lineups.home.starters.filter(player => player.name).length;
  const awayCount = game.lineups.away.starters.filter(player => player.name).length;
  game.lineups.lastStatus = `Escalações atualizadas · ${homeCount} casa · ${awayCount} visitante`;
  return true;
}

const pendingGoals = new Map();
let lastGeneratedEventId = 0;

function nextEventId() {
  const now = Date.now();
  lastGeneratedEventId = now > lastGeneratedEventId ? now : lastGeneratedEventId + 1;
  return lastGeneratedEventId;
}

function clearPendingGoal(gameId, side) {
  const key = `${gameId}:${side}`;
  const pending = pendingGoals.get(key);
  if (pending && pending.timer) clearTimeout(pending.timer);
  pendingGoals.delete(key);
}

function clearPendingGoalsForGame(gameId) {
  clearPendingGoal(gameId, 'home');
  clearPendingGoal(gameId, 'away');
}

// Gol contra do SofaScore (incidentClass ownGoal): o lado do gol é o do time beneficiado; o autor é do outro time.
const isOwnGoal = goal => /own/i.test(String((goal && goal.type) || ''));
const otherSide = side => (side === 'away' ? 'home' : 'away');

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
  const fromLineup = findBestPlayerMatch(
    rawGoal && rawGoal.playerName,
    rawGoal && (rawGoal.playerExternalId || rawGoal.externalId || rawGoal.playerId),
    enriched.catalogPlayerId,
    lineupPool,
    { number: enriched.number }
  );
  return {
    catalogPlayerId: (fromLineup && fromLineup.catalogPlayerId) || enriched.catalogPlayerId || '',
    number: (fromLineup && fromLineup.number) || enriched.number || '',
    name: cleanText((fromLineup && fromLineup.name) || enriched.name || (rawGoal && rawGoal.playerName), 80)
  };
}

function applyAutomaticGoalsAndScore(game, payload, isFirstReading) {
  const { match } = game;
  const isSofa = payload && payload.provider === 'sofascore';
  const provider = 'sofascore';
  const config = game.sofascore || {};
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

  // Resultado decretado à mão: o placar é o do operador; os gols do SofaScore só viram referência (não tocam depois).
  if (match.halt === 'W.O.' && match.haltSource === 'manual') {
    rawGoals.forEach(rememberGoal);
    return true;
  }

  // Lista de gols (autor e minuto) a cada leitura que traz gols, também na primeira.
  if (hasGoalsArray) {
    config.goalList = rawGoals.filter(goal => cleanText(goal.playerName, 80) && (goal.side === 'home' || goal.side === 'away')).slice(-30).map(goal => {
      const ownGoal = isOwnGoal(goal);
      const scorer = resolveGoalScorer(game, ownGoal ? otherSide(goal.side) : goal.side, goal, payload);
      return { side: goal.side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: feedMinute(goal), ownGoal };
    });
  }

  // Autor corrigido / gol normal ↔ contra / gol anulado depois: o "Autor do gol" do Ao vivo acompanha o SofaScore
  // pela chave do lance (sem tocar o gol de novo); se o gol sumiu, volta para o último gol que ficou.
  if (hasGoalsArray && config.lastScorer && config.lastScorer.key) {
    const same = rawGoals.find(goal => cleanText(goal.key, 160) === config.lastScorer.key);
    const target = same || rawGoals.slice().reverse().find(goal => cleanText(goal.playerName, 80) && (goal.side === 'home' || goal.side === 'away'));
    if (!target) config.lastScorer = null;
    else if (cleanText(target.playerName, 80)) {
      const ownGoal = isOwnGoal(target);
      const scorer = resolveGoalScorer(game, ownGoal ? otherSide(target.side) : target.side, target, payload);
      config.lastScorer = { side: target.side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(target.minute, 20), key: cleanText(target.key, 160), ownGoal };
    }
  }

  if (!shouldFeedModule(game, provider, 'score')) {
    rawGoals.forEach(rememberGoal);
    return;
  }

  if (sync.score !== false) {
    const aggregateHome = finiteNumber(payload.aggregateHomeBase);
    const aggregateAway = finiteNumber(payload.aggregateAwayBase);
    if (aggregateHome !== null && aggregateAway !== null) {
      match.aggregateHomeBase = Math.max(0, Math.floor(aggregateHome));
      match.aggregateAwayBase = Math.max(0, Math.floor(aggregateAway));
    }
    if (payload.aggregateEnabled !== undefined) {
      match.aggregateEnabled = Boolean(payload.aggregateEnabled);
    }
  }

  if (isFirstReading || !config.initialGoalsSynced || !hasGoalsArray) {
    rawGoals.forEach(rememberGoal);
    const latest = rawGoals[rawGoals.length - 1];
    if (latest && cleanText(latest.playerName, 80) && (latest.side === 'home' || latest.side === 'away')) {
      const scorer = resolveGoalScorer(game, latest.side, latest, payload);
      config.lastScorer = { side: latest.side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latest.minute, 20), key: cleanText(latest.key, 160), ownGoal: false };
    }
    if (sync.score !== false) {
      const home = finiteNumber(payload.scoreHome);
      const away = finiteNumber(payload.scoreAway);
      if (home !== null) match.scoreHome = Math.max(0, Math.floor(home));
      if (away !== null) match.scoreAway = Math.max(0, Math.floor(away));
    }
    if (hasGoalsArray) config.initialGoalsSynced = true;
    return true;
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
      // Gol tirado pelo SofaScore (VAR): faixa "GOL ANULADO" sozinha, como a decisão do VAR do painel (o placar já baixou).
      if (sync.scorerAuto !== false) {
        state.visual.varShow = { id: nextEventId(), phase: 'decision', side, kind: 'check', motive: '', decision: 'goalCancelled', decisionText: '', cardType: 'yellow', catalogPlayerId: '', number: '', name: '' };
      }
      continue;
    }

    if (nextScore > currentScore) {
      if (newSideGoals.length > 0) {
        clearPendingGoal(game.id, side);
        match[scoreField] = nextScore;
        newSideGoals.forEach(rememberGoal);
        const latestGoal = newSideGoals[newSideGoals.length - 1];
        const ownGoal = isOwnGoal(latestGoal);
        const scorer = resolveGoalScorer(game, ownGoal ? otherSide(side) : side, latestGoal, payload);
        config.lastScorer = { side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latestGoal.minute, 20), key: cleanText(latestGoal.key, 160), ownGoal };
        if (sync.scorerAuto !== false && scorer.name) {
          state.visual.scorerShow = {
            id: nextEventId(),
            side,
            catalogPlayerId: scorer.catalogPlayerId,
            number: scorer.number,
            name: scorer.name,
            withGoal: true,
            ownGoal
          };
        }
      } else if (sync.scorerAuto === false) {
        clearPendingGoal(game.id, side);
        match[scoreField] = nextScore;
      } else {
        const pendingKey = `${game.id}:${side}`;
        const existing = pendingGoals.get(pendingKey);
        if (!existing || existing.targetScore !== nextScore) {
          clearPendingGoal(game.id, side);
          const timer = setTimeout(() => {
            pendingGoals.delete(pendingKey);
            if (config.sync && config.sync.score !== false) {
              game.match[scoreField] = nextScore;
              commit('sofascore', game.id);
            }
          }, 5000);
          if (timer && typeof timer.unref === 'function') timer.unref();
          pendingGoals.set(pendingKey, { targetScore: nextScore, timer, createdAt: Date.now() });
        }
      }
      continue;
    }

    // nextScore === currentScore: se o nome do autor chegou depois do timeout (ou com placar já atualizado)
    if (newSideGoals.length > 0) {
      newSideGoals.forEach(rememberGoal);
      const latestGoal = newSideGoals[newSideGoals.length - 1];
      const ownGoal = isOwnGoal(latestGoal);
      const scorer = resolveGoalScorer(game, ownGoal ? otherSide(side) : side, latestGoal, payload);
      config.lastScorer = { side, catalogPlayerId: scorer.catalogPlayerId, number: scorer.number, name: scorer.name, minute: cleanText(latestGoal.minute, 20), key: cleanText(latestGoal.key, 160), ownGoal };
      if (sync.scorerAuto !== false && scorer.name) {
        state.visual.scorerShow = {
          id: nextEventId(),
          side,
          catalogPlayerId: scorer.catalogPlayerId,
          number: scorer.number,
          name: scorer.name,
          withGoal: false,
          ownGoal
        };
      }
    }
  }
  return false;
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
  const isSofa = payload && payload.provider === 'sofascore';
  const provider = 'sofascore';
  if (!shouldFeedModule(game, provider, 'incidents')) return false;
  const config = game.sofascore || {};
  const sync = config.sync || {};
  if (!Array.isArray(config.seenSubKeys)) config.seenSubKeys = [];
  const seenSet = new Set(config.seenSubKeys);
  const rawSubs = payload.substitutions.filter(safeObject);
  // Lista de trocas como o SofaScore manda (com o minuto), para a escalação fixa marcar até as de antes do link.
  config.subList = rawSubs.filter(sub => (sub.side === 'home' || sub.side === 'away') && cleanText(sub.outName, 80) && cleanText(sub.inName, 80)).slice(-30).map(sub => ({
    side: sub.side, outNumber: cleanText(sub.outNumber, 4), outName: cleanText(sub.outName, 80), inNumber: cleanText(sub.inNumber, 4), inName: cleanText(sub.inName, 80), minute: feedMinute(sub)
  }));
  const newSubs = rawSubs.filter(sub => {
    const key = cleanText(sub.key, 160);
    return key && !seenSet.has(key) && (sub.side === 'home' || sub.side === 'away') && cleanText(sub.outName, 80) && cleanText(sub.inName, 80);
  });

  const hasLineupStarters = side => Boolean(
    game.lineups[side] && Array.isArray(game.lineups[side].starters) && game.lineups[side].starters.some(p => p && p.name)
  );
  const anyStartersLoaded = hasLineupStarters('home') || hasLineupStarters('away');

  if (!newSubs.length) {
    if (!config.initialSubsSynced && (isFirstReading || anyStartersLoaded)) {
      config.initialSubsSynced = true;
    }
    return false;
  }

  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();
  let anyChanged = false;
  const pendingSubEvents = [];
  const isInitialSync = isFirstReading || !config.initialSubsSynced;

  for (const side of ['home', 'away']) {
    // O SofaScore manda da troca mais nova para a mais antiga: aplica em ordem de minuto (quem entrou e depois
    // saiu precisa entrar primeiro, senão fica em campo e em "saíram" ao mesmo tempo).
    const minuteOrder = sub => {
      const [base, extra] = String(sub.minute === undefined || sub.minute === null ? '' : sub.minute).split('+');
      return (parseInt(base, 10) || 0) * 100 + (parseInt(extra, 10) || Number(sub.extraMinute) || 0);
    };
    const sideSubs = newSubs.filter(sub => sub.side === side).sort((a, b) => minuteOrder(a) - minuteOrder(b)).slice(0, 6);
    if (!sideSubs.length) continue;
    sideSubs.forEach(sub => {
      const key = cleanText(sub.key, 160);
      if (key && !seenSet.has(key)) {
        seenSet.add(key);
        config.seenSubKeys.push(key);
        if (config.seenSubKeys.length > 60) config.seenSubKeys = config.seenSubKeys.slice(-60);
      }
    });

    if (!game.lineups[side]) game.lineups[side] = defaultLineupTeam();
    const lineup = game.lineups[side];
    if (!Array.isArray(lineup.starters)) lineup.starters = defaultLineupStarters();
    const catalogTeam = resolveCatalogTeam(game, side, payload);
    const usedSlots = new Set();
    const usedBench = new Set();
    const logPairs = [];
    const showPairs = [];

    for (const sub of sideSubs) {
      if (isSubAlreadyApplied(lineup, sub)) continue;

      const outResolved = enrichLineupPlayerWithCatalog({ number: sub.outNumber, name: sub.outName, externalId: sub.outExternalId }, {}, catalogTeam, catalog);
      // A mesma posição pode trocar de novo na mesma leitura (entrou e depois saiu): cada troca já atualiza a escalação.
      const availableStarters = lineup.starters.filter(starter => starter && starter.name);
      const matchedOut = findBestPlayerMatch(sub.outName, sub.outExternalId, outResolved.catalogPlayerId, availableStarters, { number: sub.outNumber });
      const slot = matchedOut ? lineup.starters.indexOf(matchedOut) : -1;

      const inResolved = enrichLineupPlayerWithCatalog(
        { number: sub.inNumber, name: sub.inName, externalId: sub.inExternalId },
        slot >= 0 && lineup.starters[slot] ? { position: lineup.starters[slot].position } : {},
        catalogTeam,
        catalog
      );
      const availableBench = Array.isArray(lineup.bench)
        ? lineup.bench.filter((candidate, idx) => !usedBench.has(idx) && candidate && candidate.name)
        : [];
      const matchedIn = findBestPlayerMatch(sub.inName, sub.inExternalId, inResolved.catalogPlayerId, availableBench, { number: sub.inNumber });
      const benchIndex = matchedIn ? lineup.bench.findIndex((candidate, idx) => !usedBench.has(idx) && candidate === matchedIn) : -1;

      let outPlayer;
      let inPlayer;

      if (slot !== -1) {
        usedSlots.add(slot);
        if (benchIndex >= 0) usedBench.add(benchIndex);
        outPlayer = normalizeLineupPlayer(lineup.starters[slot], defaultLineupStarters()[slot]);
        const sourceIn = benchIndex >= 0 ? lineup.bench[benchIndex] : inResolved;
        // Goleiro reserva entrando no lugar de um jogador de linha (goleiro expulso): continua goleiro (marca GOL).
        inPlayer = normalizeLineupPlayer({ ...sourceIn, position: sourceIn.position === 'GK' ? 'GK' : (outPlayer.position || sourceIn.position) }, outPlayer);
        lineup.starters[slot] = inPlayer;
        if (!Array.isArray(lineup.subbedOff)) lineup.subbedOff = [];
        lineup.subbedOff.push(outPlayer);
      } else {
        // Fallback: mesmo se o titular não estiver na prancheta tática, a transmissão de TV (subShow)
        // e o registro da substituição NÃO podem ser descartados!
        if (benchIndex >= 0) usedBench.add(benchIndex);
        outPlayer = normalizeLineupPlayer(outResolved, { number: sub.outNumber, name: sub.outName, externalId: sub.outExternalId });
        const sourceIn = benchIndex >= 0 ? lineup.bench[benchIndex] : inResolved;
        inPlayer = normalizeLineupPlayer(sourceIn, { number: sub.inNumber, name: sub.inName, externalId: sub.inExternalId });
        if (!Array.isArray(lineup.subbedOff)) lineup.subbedOff = [];
        lineup.subbedOff.push(outPlayer);
      }

      logPairs.push({ slot, benchIndex, out: outPlayer, in: inPlayer });
      showPairs.push({
        outNumber: outPlayer.number || sub.outNumber || '',
        outName: outPlayer.name || sub.outName || '',
        inNumber: inPlayer.number || sub.inNumber || '',
        inName: inPlayer.name || sub.inName || '',
        minute: feedMinute(sub)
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

  config.initialSubsSynced = true;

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

// Minuto do lance como o SofaScore manda (55 → 55'; 90 + 2 de acréscimo → 90+2'); sem minuto, vazio.
function feedMinute(item) {
  const minute = String(item && item.minute !== undefined && item.minute !== null ? item.minute : '').trim();
  if (!minute || minute === '0') return '';
  if (/'$/.test(minute)) return minute.slice(0, 8);
  const extra = Number(item.extraMinute) || 0;
  return (/^\d+$/.test(minute) && extra ? `${minute}+${extra}'` : `${minute}'`).slice(0, 8);
}

function applyAutomaticCards(game, payload, isFirstReading) {
  if (!game || !Array.isArray(payload.cards)) return false;
  const isSofa = payload && payload.provider === 'sofascore';
  const provider = 'sofascore';
  if (!shouldFeedModule(game, provider, 'incidents')) return false;
  const config = game.sofascore || {};
  const sync = config.sync || {};
  if (!Array.isArray(config.seenCardKeys)) config.seenCardKeys = [];
  const seenSet = new Set(config.seenCardKeys);
  const rawCards = payload.cards.filter(safeObject);
  // Lista de cartões como o SofaScore manda, para a escalação fixa marcar até os de antes do link.
  config.cardList = rawCards.filter(card => (card.side === 'home' || card.side === 'away') && cleanText(card.playerName, 80)).slice(-40).map(card => {
    const rawType = card.cardType || card.type;
    return { side: card.side, number: cleanText(card.number || card.jerseyNumber, 4), name: cleanText(card.playerName, 80), type: (rawType === 'yellowRed' || rawType === 'secondYellow') ? 'secondYellow' : (rawType === 'red' ? 'red' : 'yellow'), minute: feedMinute(card) };
  });
  // Identidade do cartão: o número do lance no SofaScore (sem o minuto, que ele corrige depois e duplicava o cartão).
  // Junto fica o tipo visto (":red"), para o amarelo que o VAR troca por vermelho tocar o vermelho uma vez.
  const typeOf = card => {
    const rawType = card.cardType || card.type;
    return (rawType === 'yellowRed' || rawType === 'secondYellow') ? 'secondYellow' : (rawType === 'red' ? 'red' : 'yellow');
  };
  const identity = card => {
    const id = cleanText(card && card.id, 80);
    return id ? `sofa_card_id_${id}_${card.side === 'away' ? 'away' : 'home'}` : cleanText(card && card.key, 160);
  };
  // Uma entrada por cartão visto: "<identidade>:<tipo>". O conjunto guarda a identidade sozinha e com o tipo.
  // Chaves antigas (sofa_card_<id>_<lado>_<minuto>) valem como já vistas.
  config.seenCardKeys.forEach(key => {
    const typed = /^(sofa_card_id_.+):(yellow|red|secondYellow)$/.exec(key);
    if (typed) seenSet.add(typed[1]);
    const old = /^sofa_card_(.+)_(home|away)_\d+$/.exec(key);
    // (sem o tipo guardado: vale para todos, para um vermelho antigo não tocar de novo depois da atualização).
    if (old && !key.startsWith('sofa_card_id_')) ['', ':yellow', ':red', ':secondYellow'].forEach(type => seenSet.add(`sofa_card_id_${old[1]}_${old[2]}${type}`));
  });
  const rememberCard = card => {
    const base = identity(card);
    if (!base) return;
    const typed = base.startsWith('sofa_card_id_') ? `${base}:${typeOf(card)}` : base;
    seenSet.add(base);
    if (seenSet.has(typed) && typed !== base) return;
    if (typed !== base) seenSet.add(typed);
    else if (config.seenCardKeys.includes(base)) return;
    config.seenCardKeys.push(typed);
    if (config.seenCardKeys.length > 120) config.seenCardKeys = config.seenCardKeys.slice(-120);
  };

  if (isFirstReading || !config.initialCardsSynced) {
    rawCards.forEach(rememberCard);
    config.initialCardsSynced = true;
    return false;
  }

  const valid = card => (card.side === 'home' || card.side === 'away') && cleanText(card.playerName, 80);
  // Novo: lance nunca visto. Trocado: lance visto que virou vermelho (ou 2º amarelo) e esse tipo ainda não tocou.
  const newCards = rawCards.filter(card => valid(card) && identity(card) && (
    !seenSet.has(identity(card))
    || (typeOf(card) !== 'yellow' && !seenSet.has(`${identity(card)}:${typeOf(card)}`))
  )).map(card => ({ card, upgrade: seenSet.has(identity(card)) }));

  if (!newCards.length) return false;

  let anyChanged = false;
  const catalog = safeObject(state && state.catalog) ? state.catalog : defaultCatalog();

  for (const { card, upgrade } of newCards) {
    rememberCard(card);
    const side = card.side === 'away' ? 'away' : 'home';
    const cardType = typeOf(card);

    if (sync.redCards !== false && (cardType === 'red' || cardType === 'secondYellow')) {
      if (game.teams && game.teams[side] && finiteNumber(payload.redCardsHome ?? payload.homeRedCards) === null) {
        game.teams[side].redCards = Math.min(9, (Number(game.teams[side].redCards) || 0) + 1);
      }
    }

    if (sync.cardAuto !== false) {
      const catalogTeam = resolveCatalogTeam(game, side, payload);
      const lineup = game.lineups && game.lineups[side];
      const lineupPool = lineup
        ? [...(Array.isArray(lineup.starters) ? lineup.starters : []), ...(Array.isArray(lineup.bench) ? lineup.bench : [])]
        : [];
      const roster = teamCatalogRoster(catalogTeam, catalog);
      const allPlayers = Array.isArray(catalog.players) ? catalog.players : [];

      const extId = card.playerExternalId || card.externalId || card.playerId || '';
      const matched = findBestPlayerMatch(card.playerName, extId, '', lineupPool)
        || findBestPlayerMatch(card.playerName, extId, '', roster)
        || findBestPlayerMatch(card.playerName, extId, '', allPlayers);

      // Amarelos que ele tinha antes deste cartão: decidem o "fora do próximo jogo" pela regra da competição.
      const yellowsBefore = matched ? Suspension.yellowsOf(matched) : 0;
      if (matched && cardType === 'yellow') {
        matched.yellowCards = Math.min(3, (Number(matched.yellowCards) || 0) + 1);
      }
      // Amarelo trocado por vermelho direto (VAR): o amarelo deste lance sai da conta do jogador.
      if (matched && upgrade && cardType === 'red') matched.yellowCards = Math.max(0, (Number(matched.yellowCards) || 0) - 1);

      const resolvedPlayer = matched || {
        catalogPlayerId: '',
        number: cleanText(card.number || card.jerseyNumber, 4),
        name: cleanText(card.playerName, 80)
      };

      // Técnico: o SofaScore manda o cartão sem jogador; a faixa diz TÉCNICO EXPULSO / ADVERTIDO (não conta no placar).
      const coachName = normalizeSearchName((game.lineups && game.lineups[side] && game.lineups[side].coach) || '');
      const isCoach = card.hasPlayer === false || (!matched && coachName && normalizeSearchName(card.playerName) === coachName);
      state.visual.cardShow = {
        id: nextEventId(),
        side,
        role: isCoach ? 'coach' : '',
        type: cardType,
        catalogPlayerId: resolvedPlayer.catalogPlayerId || resolvedPlayer.id || '',
        number: cleanText(resolvedPlayer.number || card.number || card.jerseyNumber, 4),
        name: cleanText(resolvedPlayer.name || card.playerName, 80),
        ...(!isCoach && (matched || cardType === 'secondYellow') && Suspension.outNextGame(cardType, yellowsBefore, Suspension.ruleForGame(game, catalog)) ? { suspended: true } : {})
      };
      anyChanged = true;
    }
  }

  return anyChanged;
}

// O link do SofaScore liga o jogo ao Banco pelo ID do SofaScore (competição e times), sem tirar o automático.
// Escolhas à mão (Banco ou Manual) não mudam.
function linkGameToCatalog(game, payload, catalog = state.catalog) {
  if (!game || !safeObject(payload) || !safeObject(catalog)) return false;
  const bySofascore = (list, id) => (Array.isArray(list) ? list : []).find(item => id && String((item.externalIds || {}).sofascore || '') === id);
  let changed = false;
  const match = game.match;
  const tournamentId = cleanText(payload.tournamentId || (safeObject(payload.roundFeed) && payload.roundFeed.tournamentId), 20);
  const competition = (match.competitionSource || 'sofascore') === 'sofascore' && !match.catalogCompetitionId && bySofascore(catalog.competitions, tournamentId);
  if (competition) {
    match.catalogCompetitionId = competition.id;
    match.competitionSource = 'sofascore';
    if (competition.name) match.competition = competition.name;
    if (competition.logo && !match.competitionLogo) match.competitionLogo = competition.logo;
    changed = true;
  }
  for (const side of ['home', 'away']) {
    const team = game.teams[side];
    if ((team.source || 'sofascore') !== 'sofascore' || team.catalogTeamId) continue;
    const found = bySofascore(catalog.teams, cleanText(payload[`${side}ExternalId`], 20));
    if (found) { team.catalogTeamId = found.id; changed = true; }
  }
  return changed;
}

function resetSofaScoreMatch(game, status = 'Aguardando o jogo selecionado', keepSelectedTeams = false) {
  if (!game || !safeObject(game.sofascore)) return;
  clearPendingGoalsForGame(game.id);
  if (safeObject(game.sofascore.sync)) {
    for (const group of ['score', 'redCards', 'clock', 'period', 'additionalTime', 'scorerAuto', 'subAuto', 'cardAuto']) {
      game.sofascore.sync[group] = true;
    }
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
  game.sofascore.lastUpdate = 0;
  game.sofascore.lastPage = '';
  game.sofascore.lastStatus = status;
  game.sofascore.penaltyShootoutDetected = false;
  game.sofascore.penaltyScoreHome = 0;
  game.sofascore.penaltyScoreAway = 0;
  game.sofascore.seenGoalKeys = [];
  game.sofascore.seenSubKeys = [];
  game.sofascore.seenCardKeys = [];
  game.sofascore.initialSubsSynced = false;
  game.sofascore.initialGoalsSynced = false;
  game.sofascore.initialCardsSynced = false;
  game.sofascore.lastScorer = null;
  game.sofascore.goalList = [];
  game.sofascore.subList = [];
  game.sofascore.cardList = [];
  game.sofascore.lastStats = null;
  game.sofascore.homeExternalId = '';
  game.sofascore.awayExternalId = '';
  game.sofascore.tournamentId = '';
  // Ligações automáticas ao Banco são do jogo anterior; as escolhidas à mão ficam.
  for (const side of ['home', 'away']) if (!keepSelectedTeams && (game.teams[side].source || 'sofascore') === 'sofascore') game.teams[side].catalogTeamId = '';
  if ((game.match.competitionSource || 'sofascore') === 'sofascore') game.match.catalogCompetitionId = '';
  const currentLineups = normalizeLineups(game.lineups);
  for (const side of ['home', 'away']) {
    if (currentLineups[side].source === 'sofascore') currentLineups[side] = defaultLineupTeam();
  }
  if (currentLineups.sourceMode === 'sofascore') {
    currentLineups.lastUpdate = 0;
    currentLineups.lastStatus = defaultLineups().lastStatus;
  }
  game.lineups = currentLineups;
}

function applyAutomaticStats(game, incomingStats, isFirstReading = false, sourceConfig = null, payload = null) {
  if (!game || !safeObject(incomingStats)) return false;
  const isSofa = (payload && payload.provider === 'sofascore') || (sourceConfig && sourceConfig === game.sofascore);
  const provider = 'sofascore';
  const config = sourceConfig || game.sofascore || {};
  const sync = config.sync || {};
  if (sync.stats === false) return false;

  const previousLastStats = safeObject(config.lastStats) ? config.lastStats : {};
  config.lastStats = { ...previousLastStats, ...clone(incomingStats) };

  if (!shouldFeedModule(game, provider, 'stats')) {
    return false;
  }
  if (!safeObject(game.statsLocks)) game.statsLocks = {};
  if (!safeObject(game.stats)) game.stats = normalizeStats({});

  let changed = false;
  STAT_KEYS.forEach(key => {
    if (key === 'custom') return;
    const pair = incomingStats[key];
    if (!pair || !safeObject(pair)) return;
    if (game.statsLocks[key]) return;

    const home = normalizeStatValue(key, pair.home);
    const away = normalizeStatValue(key, pair.away);

    if (!game.stats[key] || game.stats[key].home !== home || game.stats[key].away !== away) {
      game.stats[key] = { home, away };
      changed = true;
    }
  });

  return changed;
}

function restoreGameStats(game, key = 'all') {
  if (!game) return false;
  if (!safeObject(game.statsLocks)) game.statsLocks = {};
  if (!safeObject(game.stats)) game.stats = normalizeStats({});
  const lastStats = (game.sofascore && game.sofascore.lastStats) || {};

  const restoreKey = k => {
    delete game.statsLocks[k];
    const pair = lastStats[k];
    if (pair && safeObject(pair)) {
      game.stats[k] = {
        home: normalizeStatValue(k, pair.home),
        away: normalizeStatValue(k, pair.away)
      };
      return true;
    }
    return false;
  };

  if (key === 'all') {
    game.statsLocks = {};
    let any = false;
    STAT_KEYS.forEach(k => {
      if (k === 'custom') return;
      if (restoreKey(k)) any = true;
    });
    return true;
  }

  if (STAT_KEYS.includes(key) && key !== 'custom') {
    return restoreKey(key);
  }

  return false;
}

function applyTeamIdentities(game, payload) {
  if (!game || !game.teams || !safeObject(payload)) return;
  const { teams } = game;
  const isSofa = payload.provider === 'sofascore';
  const provider = 'sofascore';
  const config = game.sofascore || {};
  const sync = config.sync || {};

  for (const side of ['home', 'away']) {
    if (sync[`${side}Team`] === false) continue;
    const name = cleanText(payload[`${side}Name`], 100);
    const rawCrest = cleanText(payload[`${side}Crest`], 2000);
    const crest = rawCrest.replace('api.sofascore.app', 'img.sofascore.com');
    const feedAbbr = cleanText(payload[`${side}Abbr`] || payload[side === 'home' ? 'homeAbbr' : 'awayAbbr'], 10);
    if (name) teams[side].name = name;
    if (crest && sync.crests !== false) teams[side].crest = crest;

    const colors = payload[`${side}Colors`];
    // Time ligado ao Banco com a chave das cores ligada: as cores vêm do Banco, não do SofaScore.
    const bankColors = Boolean(state.settings && state.settings.teamColorsBank !== false && teams[side].catalogTeamId);
    if (colors && safeObject(colors) && !bankColors && sync.colors !== false && shouldFeedModule(game, provider, 'teamColors')) {
      if (/^#[0-9a-f]{6}$/i.test(colors.primary)) teams[side].primary = colors.primary;
      if (/^#[0-9a-f]{6}$/i.test(colors.secondary)) teams[side].secondary = colors.secondary;
      if (/^#[0-9a-f]{6}$/i.test(colors.text)) teams[side].textColor = colors.text;
    }

    const currentAbbr = teams[side].abbr;
    const isPlaceholder = !currentAbbr || currentAbbr === 'CAS' || currentAbbr === 'FOR';
    if (sync.abbreviations !== false || isPlaceholder) {
      const fallbackAbbr = name ? abbreviation(name, side === 'home' ? 'CAS' : 'FOR') : '';
      const targetAbbr = feedAbbr || fallbackAbbr;
      if (targetAbbr && targetAbbr !== 'CAS' && targetAbbr !== 'FOR') {
        teams[side].abbr = targetAbbr;
      }
    }
  }
}

function applySofaScore(payload, requestedGameId = '', source = feederSource('browser', 'local')) {
  if (!safeObject(payload)) throw new Error('Dados do SofaScore inválidos.');
  payload.provider = 'sofascore';
  const targetId = (typeof requestedGameId === 'object' && requestedGameId !== null)
    ? requestedGameId.id
    : cleanText(requestedGameId || payload.targetGameId || payload.gameId, 40);
  const targetedGame = (typeof requestedGameId === 'object' && requestedGameId !== null)
    ? requestedGameId
    : (targetId ? gameItems().find(item => item.id === targetId) : null);
  const configuredGames = targetedGame ? [targetedGame] : gameItems().filter(game => sofascoreIdentity(game.sofascore && game.sofascore.url));
  const incomingRawUrl = cleanText(payload.url, 2000);
  const game = targetedGame || configuredGames.find(item => {
    const sUrl = item.sofascore && item.sofascore.url;
    return sameSofaScoreMatch(sUrl, incomingRawUrl) ||
           (payload.eventId && sofascoreIdentity(sUrl)?.eventId === String(payload.eventId));
  });

  if (!configuredGames.length && !targetedGame) return { accepted: false, reason: 'missing_selected_match' };
  if (targetId && !targetedGame) return { accepted: false, reason: 'invalid_game_slot' };
  if (!game) return { accepted: false, reason: 'different_match' };

  const configuredUrl = game.sofascore && game.sofascore.url;
  const incomingUrl = incomingRawUrl || (targetedGame ? configuredUrl : '');
  if (!sofascoreIdentity(configuredUrl)) return { accepted: false, reason: 'missing_selected_match', gameId: targetId || game.id };
  if (!sameSofaScoreMatch(configuredUrl, incomingUrl)) {
    const conf = sofascoreIdentity(configuredUrl);
    const hasEventMatch = Boolean(conf && payload.eventId && String(conf.eventId || conf.id).toLowerCase() === String(payload.eventId).toLowerCase());
    if (!hasEventMatch) {
      return { accepted: false, reason: 'different_match', gameId: game.id };
    }
  }

  if (!claimFeeder(game, source)) return { accepted: false, reason: 'standby_feeder', gameId: game.id };

  const { match, teams } = game;
  const config = game.sofascore || {};
  const sync = config.sync || {};
  for (const side of ['home', 'away']) {
    const externalId = cleanText(payload[`${side}ExternalId`], 20);
    if (externalId) config[`${side}ExternalId`] = externalId;
  }
  const readTournamentId = cleanText(payload.tournamentId, 20);
  if (readTournamentId) config.tournamentId = readTournamentId;

  const hadLastPage = Boolean(config.lastPage && sameSofaScoreMatch(config.lastPage, incomingUrl));
  const changedPage = config.lastPage && !sameSofaScoreMatch(config.lastPage, incomingUrl);
  if (changedPage) resetSofaScoreMatch(game);
  const isFirstReading = !hadLastPage;

  config.lastUpdate = Date.now();
  config.lastPage = incomingUrl;
  config.lastStatus = cleanText(payload.status || payload.periodLabel || 'Página conectada', 100);
  if (game.sofascore) game.sofascore = config;

  if (!config.enabled) return { accepted: true, applied: false, gameId: game.id };

  // Identidades dos times (nome, escudo, sigla e cores oficiais)
  applyTeamIdentities(game, payload);
  linkGameToCatalog(game, payload);

  // Apresentação: Estádio, Cidade, Rodada e Árbitro
  if (sync.presentation !== false && shouldFeedModule(game, 'sofascore', 'presentation')) {
    if (payload.stadium) match.stadium = cleanText(payload.stadium, 60);
    if (Number(payload.startTimestamp) > 0) match.startAt = Math.floor(Number(payload.startTimestamp));
    if (payload.city) match.city = cleanText(payload.city, 60);
    if (payload.roundName || payload.round) match.round = cleanText(roundNamePt(payload.roundName) || (payload.round ? `${payload.round}ª rodada` : ''), 60);
    applyOfficials(game, payload);
  }

  // Competição
  const competitionAllowed = (sync.competition === true) ||
    ((sync.competition !== false || match.competition === 'CAMPEONATO') && shouldFeedModule(game, 'sofascore', 'presentation')) ||
    (!match.competition || match.competition === 'CAMPEONATO');

  // Competição ligada ao Banco: vale o nome do Banco.
  if (competitionAllowed && payload.competition && !match.catalogCompetitionId) {
    match.competition = cleanText(payload.competition, 120);
  }

  // Cartões vermelhos
  if (sync.redCards !== false && shouldFeedModule(game, 'sofascore', 'incidents')) {
    const homeRedCards = finiteNumber(payload.redCardsHome ?? payload.homeRedCards);
    const awayRedCards = finiteNumber(payload.redCardsAway ?? payload.awayRedCards);
    if (homeRedCards !== null && awayRedCards !== null) {
      teams.home.redCards = Math.max(0, Math.min(9, Math.floor(homeRedCards)));
      teams.away.redCards = Math.max(0, Math.min(9, Math.floor(awayRedCards)));
    }
  }

  // Período e Pênaltis
  const observedClock = parseClockReading(payload.clock, cleanText(payload.clockPrecision, 20));
  const observedClockSeconds = observedClock ? observedClock.seconds : null;
  const bounds = matchBounds(game.match);
  let normalizedObservedPeriod = normalizePeriod(payload.period || payload.periodLabel || payload.status, observedClockSeconds, bounds.starts.EXTRA_SECOND);
  const shootoutResult = applyPenaltyShootout(game, payload, config, 'sofascore');
  if (shootoutResult) {
    normalizedObservedPeriod = shootoutResult.observedPeriod;
  }
  // Paralisado/suspenso/adiado/cancelado no SofaScore: marca o jogo; quando ele volta, tira a marca (só a que ele pôs —
  // a que o operador pôs à mão só sai no botão Retomar).
  if (sync.period !== false && shouldFeedModule(game, 'sofascore', 'clock')) {
    const feedHalt = haltOf(payload.period || payload.periodLabel || payload.status);
    if (feedHalt) { match.halt = feedHalt; match.haltSource = 'feed'; }
    else if (match.haltSource === 'feed' && normalizedObservedPeriod) { match.halt = ''; match.haltSource = ''; }
  }
  if (sync.period !== false && normalizedObservedPeriod && shouldFeedModule(game, 'sofascore', 'clock')) {
    if (sync.additionalTime !== false && match.period !== 'PRE_GAME' && match.period !== normalizedObservedPeriod) match.additionalTime = 0;
    match.period = normalizedObservedPeriod;
  }

  // Cronômetro
  const timedPeriod = ['FIRST_HALF', 'SECOND_HALF', 'EXTRA_FIRST', 'EXTRA_SECOND'].includes(match.period);
  if (sync.clock !== false && shouldFeedModule(game, 'sofascore', 'clock')) {
    const displayMode = normalizeClockDisplayMode(match.clock);
    const now = Date.now();
    const current = match.clock || {};
    const currentElapsed = current.running && current.startedAt && current.mode === 'countup'
      ? Math.max(0, Math.floor((now - Number(current.startedAt)) / 1000))
      : 0;
    const currentTotal = (Number(current.seconds) || 0) + currentElapsed;

    if (match.halt) {
      // Jogo parado: o relógio fica no minuto em que parou até a marca sair.
      match.clock = { seconds: currentTotal, running: false, startedAt: null, mode: 'manual', precision: 'seconds', displayMode };
    } else if (timedPeriod) {
      if (observedClock !== null) {
        const regulationThreshold = bounds.ends[match.period] || bounds.ends.EXTRA_SECOND;
        const inStoppageTime = currentTotal >= regulationThreshold && observedClock.seconds >= regulationThreshold && observedClock.stoppageSeconds === 0;
        const sameMinuteReading = observedClock.precision === 'minutes'
          && current.running
          && current.startedAt
          && current.mode === 'countup'
          && Math.floor(currentTotal / 60) === Math.floor(observedClock.seconds / 60);
        // A página mostra segundos inteiros e a leitura cai em qualquer ponto do segundo: com o relógio correndo, uma
        // diferença de até 2 s não reinicia a contagem (senão o cronômetro pula 1 s de vez em quando).
        const exactTotal = (Number(current.seconds) || 0) + (current.running && current.startedAt ? Math.max(0, (now - Number(current.startedAt)) / 1000) : 0);
        const smallDrift = observedClock.precision !== 'minutes' && current.running && current.startedAt && current.mode === 'countup'
          && Math.abs(observedClock.seconds - exactTotal) <= 2;
        const keepRunning = current.running && current.startedAt && current.mode === 'countup' && (sameMinuteReading || inStoppageTime || smallDrift);
        match.clock = {
          seconds: keepRunning ? current.seconds : observedClock.seconds,
          running: true,
          startedAt: keepRunning ? current.startedAt : now,
          mode: 'countup',
          precision: 'seconds',
          displayMode
        };
      }
    } else {
      let finalSeconds = currentTotal;
      if (match.period === 'HALF_TIME') finalSeconds = Math.max(finalSeconds, bounds.ends.FIRST_HALF);
      else if (match.period === 'EXTRA_INTERVAL') finalSeconds = Math.max(finalSeconds, bounds.ends.EXTRA_FIRST);
      else if (match.period === 'FINISHED') {
        // Tempo real do jogo, com o fim do 2º tempo (ou da prorrogação: AET/pênaltis) como mínimo; 90:00/120:00 no padrão.
        const extraTime = finalSeconds >= bounds.ends.EXTRA_FIRST || [110, 120].includes(Number(payload.statusCode));
        finalSeconds = Math.max(finalSeconds, extraTime ? bounds.ends.EXTRA_SECOND : bounds.ends.SECOND_HALF);
      }
      if (observedClock !== null && observedClock.seconds > 0 && match.period !== 'FINISHED') {
        finalSeconds = Math.max(finalSeconds, observedClock.seconds);
      }
      match.clock = {
        seconds: finalSeconds,
        running: false,
        startedAt: null,
        mode: 'manual',
        precision: observedClock ? observedClock.precision : 'seconds',
        displayMode
      };
    }
  }

  // Acréscimos
  if (sync.additionalTime !== false && shouldFeedModule(game, 'sofascore', 'clock')) {
    const additional = finiteNumber(payload.additionalTime);
    if (additional !== null && additional > 0) {
      match.additionalTime = Math.max(0, Math.floor(additional));
    } else if (observedClock && observedClock.announcedStoppageMinutes > 0) {
      match.additionalTime = Math.max(0, Math.floor(observedClock.announcedStoppageMinutes));
    } else if (!timedPeriod) {
      match.additionalTime = 0;
    }
  }

  // Gols e Placar (leitura silenciosa: a central não anota gol)
  const quietScore = applyAutomaticGoalsAndScore(game, payload, isFirstReading);

  // Substituições
  applyAutomaticSubstitutions(game, payload, isFirstReading);

  // Cartões
  applyAutomaticCards(game, payload, isFirstReading);

  // Estatísticas e Escalações se presentes
  if (payload.lineups) applyAutomaticLineups(game, payload.lineups, payload);
  if (payload.stats) applyAutomaticStats(game, payload.stats, isFirstReading, config, payload);

  // Notas dos jogadores (melhor em campo).
  if (Array.isArray(payload.ratings) && payload.ratings.length) game.ratings = normalizeRatings(payload.ratings);

  // Tabela oficial (antes da rodada, para as bases dos jogos usarem a tabela nova) e outros jogos da rodada
  if (payload.standingsFeed) applyStandingsFeed(game, payload);
  if (payload.roundFeed) applyRoundFeed(game, payload);

  return { accepted: true, applied: true, gameId: game.id, quietScore };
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

    // Jogador Roblox: busca pelos nicks e imagem guardada.
    if (req.method === 'POST' && url.pathname === '/api/roblox/players') {
      const body = JSON.parse(await readBody(req, 16384) || '{}');
      try { return sendJson(res, 200, { players: await roblox.find(body.nicks) }); } catch (error) { return sendJson(res, 200, { error: /fetch failed|timeout|aborted/i.test(error.message) ? 'Sem resposta do Roblox. Confira a internet.' : error.message }); }
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/roblox/photo/')) {
      const image = await roblox.photo(url.pathname.slice('/api/roblox/photo/'.length));
      if (!image) return send(res, 404, 'Imagem não encontrada.');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': image.length, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' });
      return res.end(image);
    }

    if (req.method === 'GET' && url.pathname === '/api/image-proxy') {
      const target = url.searchParams.get('url');
      if (!target) return send(res, 400, 'URL ausente.');
      let parsedTarget;
      try {
        parsedTarget = new URL(target);
        if (!['http:', 'https:'].includes(parsedTarget.protocol)) throw new Error('Protocolo inválido');
      } catch {
        return send(res, 400, 'URL inválida.');
      }
      // Imagem já baixada (escudos, fotos): sai da pasta data/image-cache, sem esperar a internet.
      const cacheKey = crypto.createHash('sha1').update(parsedTarget.href).digest('hex');
      const cacheFile = path.join(IMAGE_CACHE_DIR, `${cacheKey}.img`);
      try {
        const cachedType = fs.readFileSync(`${cacheFile}.type`, 'utf8');
        const cached = fs.readFileSync(cacheFile);
        res.writeHead(200, { 'Content-Type': cachedType || 'image/png', 'Content-Length': cached.length, 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' });
        return res.end(cached);
      } catch {}
      try {
        const fetchHeaders = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
        };
        if (parsedTarget.hostname.includes('sofascore.')) {
          fetchHeaders['Referer'] = 'https://www.sofascore.com/';
        }
        const upstream = await fetch(parsedTarget.href, {
          headers: fetchHeaders,
          signal: AbortSignal.timeout(10000)
        });
        if (!upstream.ok) {
          return send(res, upstream.status, `Erro ao carregar imagem externa: ${upstream.statusText}`);
        }
        const contentType = upstream.headers.get('content-type') || 'image/png';
        const buffer = Buffer.from(await upstream.arrayBuffer());
        // Guarda só imagens de verdade e de tamanho razoável (até 5 MB).
        if (/^image\//i.test(contentType) && buffer.length <= 5 * 1024 * 1024) {
          try {
            fs.mkdirSync(IMAGE_CACHE_DIR, { recursive: true });
            fs.writeFileSync(cacheFile, buffer);
            fs.writeFileSync(`${cacheFile}.type`, contentType);
          } catch {}
        }
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': buffer.length,
          'Cache-Control': 'public, max-age=86400',
          'Access-Control-Allow-Origin': '*'
        });
        return res.end(buffer);
      } catch (proxyErr) {
        return send(res, 502, `Falha ao buscar imagem: ${proxyErr && proxyErr.message}`);
      }
    }

    if (!localRequest) return send(res, 403, 'Este recurso só pode ser aberto no computador principal.');
    const access = localAccess(req, url.pathname);
    if (!access) return send(res, 403, 'Origem da requisição não autorizada.');
    if (access.cors) allowCors(res, access.cors);

    if (req.method === 'GET' && url.pathname === '/api/export/package') {
      if (req.headers['x-placar-remote-panel']) return sendJson(res, 403, { ok: false, message: 'Disponível só no PC do placar.' });
      const entries = packageEntries();
      res.writeHead(200, headers({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${packageFileName()}"` }));
      try {
        await createZipStream(entries, res);
        return res.end();
      } catch (error) {
        console.error('Falha ao exportar o pacote:', error && error.message);
        return res.destroy(error);
      }
    }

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
      const hasValidFeederUrl = game => game.sofascore && sofascoreIdentity(game.sofascore.url);
      const assignments = [];
      const activeFeederMode = g => (g.sofascore || {}).feederMode || 'auto';
      for (const game of gameItems().filter(g => ['auto', 'windows'].includes(activeFeederMode(g)) && hasValidFeederUrl(g))) {
        assignments.push(...assignmentsForGame(game, source, false));
      }
      return sendJson(res, 200, { ok: true, enabled: Boolean(state.windowsFeeder && state.windowsFeeder.enabled), revision: state.revision, assignments: assignments.slice(0, maximum), competitions: competitionFeedTargets(), competitionFeedMs: COMPETITION_FEED_MS });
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

    if (req.method === 'POST' && url.pathname === '/api/catalog/import') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const kind = ['team', 'competition', 'cuptree', 'search', 'h2h', 'scorers', 'seasons', 'venues', 'yellows'].includes(body.kind) ? body.kind : '';
      const sofascoreId = /^\d{1,12}$/.test(String(body.id || '').trim()) ? String(body.id).trim() : '';
      // Busca por nome (competições do SofaScore): o texto vai no lugar do ID. Confronto direto: o código do jogo (fim do link).
      // Estádios: até 400 IDs de times do SofaScore separados por vírgula.
      // Amarelos: até 80 IDs de jogadores do SofaScore (o id é o da competição).
      const query = kind === 'yellows' && /^\d{1,12}(,\d{1,12}){0,79}$/.test(String(body.query || '')) ? String(body.query)
        : kind === 'venues' && /^\d{1,12}(,\d{1,12}){0,399}$/.test(String(body.query || '')) ? String(body.query) : kind === 'search' ? cleanText(body.query, 60) : kind === 'h2h' && /^[A-Za-z0-9]{3,20}$/.test(String(body.query || '')) ? String(body.query) : '';
      if (!kind || (kind === 'search' ? query.length < 2 : kind === 'h2h' || kind === 'venues' ? !query : kind === 'yellows' ? !query || !sofascoreId : !sofascoreId)) return sendJson(res, 400, { ok: false, message: 'Cole o link (ou o ID) do time ou da competição no SofaScore.' });
      if (!(state.windowsFeeder && state.windowsFeeder.enabled)) {
        return sendJson(res, 409, { ok: false, message: 'A importação usa o alimentador do Windows: ligue “Executar jogos em segundo plano” em Ajustes.' });
      }
      pruneImportJobs();
      const seasonId = providerId(body.seasonId);
      if (body.seasonId && !seasonId) return sendJson(res, 400, { ok: false, message: 'Edição do SofaScore inválida.' });
      const job = { id: crypto.randomBytes(6).toString('hex'), kind, sofascoreId, query, seasonId, status: 'pending', done: 0, total: 0, message: 'Aguardando o alimentador do Windows', result: null, createdAt: Date.now() };
      importJobs.set(job.id, job);
      return sendJson(res, 200, { ok: true, job: importJobView(job) });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/api/catalog/import/')) {
      const job = importJobs.get(cleanText(url.pathname.slice('/api/catalog/import/'.length), 40));
      return job ? sendJson(res, 200, { ok: true, job: importJobView(job) }) : sendJson(res, 404, { ok: false, message: 'Importação não encontrada.' });
    }

    if (req.method === 'GET' && url.pathname === '/api/windows-feeder/import-jobs') {
      pruneImportJobs();
      const jobs = [...importJobs.values()].filter(job => job.status === 'pending');
      jobs.forEach(job => { job.status = 'running'; job.message = 'Buscando no SofaScore'; });
      return sendJson(res, 200, { ok: true, jobs: jobs.map(job => ({ id: job.id, kind: job.kind, sofascoreId: job.sofascoreId,
        ...(job.seasonId ? { seasonId: job.seasonId } : {}), query: job.query || '' })) });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/import-progress') {
      const body = JSON.parse(await readBody(req, 16 * 1024) || '{}');
      const job = importJobs.get(cleanText(body.id, 40));
      if (job) {
        job.done = Math.max(0, Math.floor(Number(body.done) || 0));
        job.total = Math.max(0, Math.floor(Number(body.total) || 0));
        if (body.message) job.message = cleanText(body.message, 160);
      }
      return sendJson(res, 200, { ok: Boolean(job) });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/import-result') {
      const body = JSON.parse(await readBody(req, 8 * 1024 * 1024) || '{}');
      const job = importJobs.get(cleanText(body.id, 40));
      if (job) {
        job.status = body.ok ? 'done' : 'error';
        job.result = body.ok && safeObject(body.data) ? body.data : null;
        job.message = body.ok ? 'Importação pronta' : cleanText(body.message, 200) || 'A importação falhou.';
      }
      return sendJson(res, 200, { ok: Boolean(job) });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/competition-feed') {
      const body = JSON.parse(await readBody(req, 8 * 1024 * 1024) || '{}');
      const applied = applyCompetitionFeed(body);
      if (applied) commit('sofascore', '', [], Boolean(body.calendar || body.calendarError));
      return sendJson(res, 200, { ok: true, applied });
    }

    // Botão "Atualizar agora" (Tabelas e Copa): o alimentador lê essa competição na próxima volta (até 2 s).
    if (req.method === 'POST' && url.pathname === '/api/competition-refresh') {
      const body = JSON.parse(await readBody(req, 4096) || '{}');
      const id = cleanId(body.competitionId);
      const competition = id && (state.catalog.competitions || []).find(item => item.id === id);
      const tournamentId = competition && competition.externalIds ? String(competition.externalIds.sofascore || '') : '';
      if (!/^\d+$/.test(tournamentId)) return sendJson(res, 200, { ok: false, reason: 'no_sofascore' });
      if ((body.seasonId || body.tournamentId) && !sameEdition(body, selectedSeason(competition))) {
        return sendJson(res, 409, { ok: false, reason: 'season_changed' });
      }
      competitionRefreshAt.set(id, Date.now());
      return sendJson(res, 200, { ok: true, feeder: Boolean(state.windowsFeeder && state.windowsFeeder.enabled) });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/cup-feed') {
      const body = JSON.parse(await readBody(req, 1024 * 1024) || '{}');
      const applied = applyCupFeed(body);
      if (applied) commit('sofascore');
      return sendJson(res, 200, { ok: true, applied });
    }

    if (req.method === 'POST' && url.pathname === '/api/windows-feeder/restart') {
      syncWindowsFeederProcess(true);
      return sendJson(res, 200, { ok: true, ...windowsFeederSnapshot() });
    }

    if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state);

    // LivePix: status para o painel (sem o segredo); gravar as chaves só no próprio computador; testar o alerta.
    if (req.method === 'GET' && url.pathname === '/api/livepix') return sendJson(res, 200, livepixStatus());
    if (req.method === 'POST' && url.pathname === '/api/livepix') {
      if (!isLoopback(req) || !localAccess(req, url.pathname)) return sendJson(res, 403, { ok: false, message: 'As chaves do LivePix só podem ser gravadas no computador do placar.' });
      const body = JSON.parse(await readBody(req, 16 * 1024) || '{}');
      const current = livepixConfig();
      const next = {
        enabled: body.enabled === true,
        clientId: body.clientId !== undefined ? cleanText(body.clientId, 200) : current.clientId,
        clientSecret: cleanText(body.clientSecret, 400) || current.clientSecret,
        scope: cleanText(body.scope, 200) || current.scope
      };
      fs.mkdirSync(path.dirname(LIVEPIX_FILE), { recursive: true });
      fs.writeFileSync(LIVEPIX_FILE, JSON.stringify(next, null, 2));
      Object.assign(livepix, { token: '', tokenUntil: 0, seen: null, lastError: '' });
      startLivepix();
      return sendJson(res, 200, { ok: true, ...livepixStatus() });
    }
    // Fonte do placar separada das artes: outra fonte do mesmo jogo, à vista, está com tela cheia?
    if (req.method === 'GET' && url.pathname === '/api/overlay/cover') {
      const now = Date.now();
      const client = cleanId(url.searchParams.get('client'));
      const game = cleanId(url.searchParams.get('game'));
      return sendJson(res, 200, { covered: [...overlayOnAir].some(([id, entry]) => id !== client && entry.partial && entry.full && !entry.hidden && entry.game === game && now - entry.at < 5000) });
    }

    // Mesa: o que cada tela do placar está desenhando agora (some sozinho quando a tela para de avisar).
    if (url.pathname === '/api/overlay/on') {
      const now = Date.now();
      for (const [key, entry] of overlayOnAir) if (now - entry.at > 7000) overlayOnAir.delete(key);
      if (req.method === 'GET') return sendJson(res, 200, { clients: [...overlayOnAir.values()].map(entry => ({ visual: entry.visual, link: entry.link, hidden: entry.hidden, items: entry.items })) });
      if (req.method === 'POST') {
        const body = JSON.parse(await readBody(req, 8192) || '{}');
        const client = cleanId(body.client);
        if (client && overlayOnAir.size < 40) overlayOnAir.set(client, { at: now, visual: cleanId(body.visual), link: cleanId(body.link), game: cleanId(body.game), partial: body.partial === true, full: body.full === true, hidden: body.hidden === true, items: (Array.isArray(body.items) ? body.items : []).filter(safeObject).slice(0, 20).map(item => ({ label: cleanText(item.label, 40), key: cleanText(item.key, 30) })) });
        return sendJson(res, 200, { ok: true });
      }
    }

    // Botões (Stream Deck, Ampligame): comando por endereço, só deste computador e com a chave.
    if (url.pathname.startsWith('/botao/')) {
      if (!isLoopback(req) || !localAccess(req, url.pathname) || !['GET', 'POST'].includes(req.method)) return sendJson(res, 403, { ok: false, message: 'Só no computador do placar.' });
      if (!buttons.allowed(url.searchParams.get('chave'))) return sendJson(res, 403, { ok: false, message: 'Chave errada.' });
      const { status, ...result } = await buttons.run(cleanId(url.pathname.slice('/botao/'.length)), { pinToggle: url.searchParams.get('fixar') === '1' });
      return sendJson(res, status, result);
    }
    // Estado e ícones dinâmicos para o plugin do Elgato Stream Deck (só deste computador, com chave).
    if (url.pathname === '/api/botoes/estado' && req.method === 'GET') {
      if (!isLoopback(req) || !localAccess(req, url.pathname)) return sendJson(res, 403, { ok: false, message: 'Só no computador do placar.' });
      if (!buttons.allowed(url.searchParams.get('chave'))) return sendJson(res, 403, { ok: false, message: 'Chave errada.' });
      return sendJson(res, 200, buttons.snapshot());
    }
    if (url.pathname.startsWith('/api/botoes/icone/') && req.method === 'GET') {
      if (!isLoopback(req) || !localAccess(req, url.pathname)) return sendJson(res, 403, { ok: false, message: 'Só no computador do placar.' });
      if (!buttons.allowed(url.searchParams.get('chave'))) return sendJson(res, 403, { ok: false, message: 'Chave errada.' });
      const png = buttons.iconFor(cleanId(url.pathname.slice('/api/botoes/icone/'.length)), { pinToggle: url.searchParams.get('fixar') === '1' });
      if (!png) return sendJson(res, 404, { ok: false, message: 'Comando desconhecido.' });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      return res.end(png);
    }
    // Tela Stream Deck (/deck.html): funciona localmente e pelo link do Cloudflare (já autenticado pelo portão do túnel).
    if (url.pathname === '/api/deck/estado' && req.method === 'GET') {
      return sendJson(res, 200, {
        ...buttons.snapshot(),
        commands: buttons.COMMANDS.map(({ id, label, group, where, key }) => ({ id, label, group, where, key: key || '' })),
        deck: (state.mesa && state.mesa.deck) || null
      });
    }
    if (url.pathname === '/api/deck/run' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2048) || '{}');
      const { status, ...result } = await buttons.run(cleanId(body.id), { pinToggle: body.pinToggle === true });
      return sendJson(res, status, result);
    }
    // Ponte do OBS: ligar, desligar e a senha, só no computador do placar; de fora, só saber se está ligada.
    if (url.pathname === '/api/obs-bridge') {
      if (req.method === 'GET') return sendJson(res, 200, obsBridge.status());
      if (req.method !== 'POST' || !isLoopback(req) || fromTunnel(req) || !localAccess(req, url.pathname)) return sendJson(res, 403, { ok: false, message: 'Só no computador do placar.' });
      const body = JSON.parse(await readBody(req, 4096) || '{}');
      try { return sendJson(res, 200, { ok: true, ...obsBridge.save({ enabled: body.enabled, url: body.url, password: body.password }) }); } catch (error) { return sendJson(res, 400, { ok: false, message: error.message }); }
    }

    if (url.pathname === '/api/botoes' || url.pathname === '/api/botoes/fila') {
      if (!isLoopback(req) || !localAccess(req, url.pathname)) return sendJson(res, 403, { ok: false, message: 'Só no computador do placar.' });
      if (url.pathname === '/api/botoes/fila') {
        if (req.method === 'GET') return buttons.wait(res, true);
        buttons.ack(JSON.parse(await readBody(req, 2048) || '{}'));
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST') {
        const body = JSON.parse(await readBody(req, 2048) || '{}');
        if (body.action === 'files') return sendJson(res, 200, buttons.writeFiles());
        if (body.action === 'icons') return sendJson(res, 200, buttons.writeIcons());
        if (body.action === 'plugin') return sendJson(res, 200, buttons.writePlugin());
        if (body.action === 'address') return sendJson(res, 200, { address: buttons.address(cleanId(body.id)) });
        if (body.action === 'key') {
          buttons.newKey();
          if (buttons.hasFiles()) buttons.writeFiles();
          if (buttons.hasPlugin()) buttons.writePlugin();
          return sendJson(res, 200, { ok: true });
        }
        if (body.action === 'run') { const { status, ...result } = await buttons.run(cleanId(body.id)); return sendJson(res, 200, result); }
        if (body.action === 'open') {
          if (!buttons.hasFiles()) return sendJson(res, 409, { message: 'Crie a pasta primeiro.' });
          spawn('explorer.exe', [buttons.files], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
          return sendJson(res, 200, { ok: true });
        }
        if (body.action === 'open-icons') {
          if (!buttons.hasIcons()) return sendJson(res, 409, { message: 'Gere os ícones SporTV primeiro.' });
          spawn('explorer.exe', [buttons.iconsFolder], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
          return sendJson(res, 200, { ok: true });
        }
        if (body.action === 'open-plugin') {
          if (!buttons.hasPlugin()) return sendJson(res, 409, { message: 'Gere o plugin do Stream Deck primeiro.' });
          spawn('explorer.exe', [buttons.pluginFolder], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 400, { message: 'Pedido inválido.' });
      }
      return sendJson(res, 200, {
        commands: buttons.COMMANDS.map(({ id, label, group, where }) => ({ id, label, group, where })),
        folder: buttons.files,
        hasFiles: buttons.hasFiles(),
        iconsFolder: buttons.iconsFolder,
        hasIcons: buttons.hasIcons(),
        pluginFolder: buttons.pluginFolder,
        hasPlugin: buttons.hasPlugin(),
        obsBridgeReady: obsBridge.status().ready
      });
    }

    // Fonte só da vinheta: o pedido, o volume e o sinal de vida (o painel espera ela carregar).
    if (url.pathname === '/api/vinheta') {
      if (req.method === 'POST') vinhetaAlive = Date.now();
      return sendJson(res, 200, { show: state.visual.vinhetaShow, institutional: (state.visual.vinhetaShow || {}).kind === 'institutional' ? state.visual.institutional : null, globo: state.visual.globoVinheta, volume: state.visual.trackVolume, alive: Date.now() - vinhetaAlive < 1500 });
    }

    // A tela do placar avisa que a vinheta pedida começou a aparecer.
    if (req.method === 'POST' && url.pathname === '/api/vinheta/started') {
      const body = JSON.parse(await readBody(req, 1024) || '{}');
      const id = Number(body && body.id) || 0;
      if (id && state.visual.vinhetaShow && id === state.visual.vinhetaShow.id && state.visual.vinhetaStarted !== id) {
        state.visual.vinhetaStarted = id;
        state.visual.vinhetaStartedAt = Date.now();
        commit('painel');
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/livepix/test') {
      state.visual.donationShow = { id: nextEventId(), action: 'show', name: 'Torcedor de teste', message: 'Vai, time! Mensagem de teste do alerta.', amount: 1000, currency: 'BRL' };
      commit('painel');
      return sendJson(res, 200, { ok: true });
    }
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

    // Trilha do YouTube: status/instalação do yt-dlp e o download (só o áudio M4A, até 10 min).
    if (req.method === 'GET' && url.pathname === '/api/tracks/youtube') {
      return sendJson(res, 200, { ok: true, installed: fs.existsSync(ytdlpPath()) });
    }
    if (req.method === 'POST' && url.pathname === '/api/tracks/youtube/install') {
      req.resume();
      if (youtubeBusy) return sendJson(res, 409, { ok: false, message: 'Já tem um download do YouTube em andamento.' });
      youtubeBusy = true;
      try {
        await YoutubeTracks.installYtdlp(ytdlpPath(), process.env.PLACAR_YTDLP_URL || YoutubeTracks.RELEASE_URL);
        return sendJson(res, 200, { ok: true });
      } catch (error) {
        return sendJson(res, 502, { ok: false, message: `Não deu para baixar o yt-dlp: ${error.message}` });
      } finally { youtubeBusy = false; }
    }
    if (req.method === 'POST' && url.pathname === '/api/tracks/youtube') {
      let body = {};
      try { body = JSON.parse(await readBody(req, 4096) || '{}'); } catch { body = {}; }
      const videoId = YoutubeTracks.youtubeId(body.url);
      if (!videoId) return sendJson(res, 400, { ok: false, message: 'Cole um link do YouTube (youtube.com ou youtu.be).' });
      if (!fs.existsSync(ytdlpPath())) return sendJson(res, 409, { ok: false, needInstall: true, message: 'O yt-dlp ainda não foi baixado.' });
      if (youtubeBusy) return sendJson(res, 409, { ok: false, message: 'Já tem um download do YouTube em andamento.' });
      youtubeBusy = true;
      const id = 'trk_' + crypto.randomBytes(6).toString('hex');
      try {
        const result = await YoutubeTracks.downloadAudio({ exe: ytdlpPath(), videoId, outDir: tracksRoot, id, jsRuntime: process.execPath });
        const name = cleanText(result.title, 60) || 'Trilha do YouTube';
        return sendJson(res, 200, { ok: true, id, file: result.file, name });
      } catch (error) {
        return sendJson(res, 422, { ok: false, canUpdate: Boolean(error.ytdlpFailed), message: error.message });
      } finally { youtubeBusy = false; }
    }
    if (req.method === 'POST' && url.pathname === '/api/tracks') {
      const ext = '.' + String(req.headers['x-track-ext'] || '').replace(/^\./, '').toLowerCase();
      if (!trackTypes[ext]) {
        req.resume();
        return sendJson(res, 400, { ok: false, message: 'Formato não aceito. Use MP3, M4A, OGG ou WAV.' });
      }
      const { tooLarge, body } = await readBodyBuffer(req, TRACK_LIMIT);
      if (tooLarge) return sendJson(res, 413, { ok: false, message: 'Arquivo grande demais (máximo de 30 MB).' });
      if (!body.length) return sendJson(res, 400, { ok: false, message: 'O arquivo veio vazio.' });
      let name = '';
      try { name = decodeURIComponent(String(req.headers['x-track-name'] || '')); } catch { name = ''; }
      name = cleanText(name.replace(/\.(mp3|m4a|ogg|wav)$/i, ''), 60) || 'Trilha';
      const id = 'trk_' + crypto.randomBytes(6).toString('hex');
      fs.mkdirSync(tracksRoot, { recursive: true });
      fs.writeFileSync(path.join(tracksRoot, id + ext), body);
      return sendJson(res, 200, { ok: true, id, file: id + ext, name });
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/tracks/')) {
      let id = '';
      try { id = decodeURIComponent(url.pathname.slice('/api/tracks/'.length)); } catch { id = ''; }
      if (!/^trk_[0-9a-f]{1,32}$/.test(id)) return sendJson(res, 400, { ok: false, message: 'Trilha inválida.' });
      // Arquivo (qualquer extensão aceita) e todas as referências: Banco, time, padrão e escolha dos jogos.
      Object.keys(trackTypes).forEach(ext => { try { fs.unlinkSync(path.join(tracksRoot, id + ext)); } catch {} });
      const catalog = state.catalog || {};
      if (Array.isArray(catalog.tracks)) catalog.tracks = catalog.tracks.filter(item => item.id !== id);
      if (catalog.defaultTrackId === id) catalog.defaultTrackId = '';
      (catalog.teams || []).forEach(team => { if (team.goalTrack && team.goalTrack.id === id) delete team.goalTrack; });
      gameItems().forEach(game => ['home', 'away'].forEach(side => {
        const choice = game.teams[side].trackChoice;
        if (choice && choice.trackId === id) game.teams[side].trackChoice = { mode: 'team', trackId: '', teamId: '' };
      }));
      commit('painel');
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/trilhas/')) {
      let name = '';
      try { name = decodeURIComponent(url.pathname.slice('/trilhas/'.length)); } catch { name = ''; }
      const type = trackTypes[path.extname(name).toLowerCase()];
      const file = /^trk_[0-9a-f]{1,32}\.[a-z0-9]{3,4}$/.test(name) && type ? path.join(tracksRoot, name) : '';
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Trilha não encontrada.');
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store, max-age=0' });
      return res.end(fs.readFileSync(file));
    }

    if (req.method === 'POST' && url.pathname === '/api/patch') {
      const patch = JSON.parse(await readBody(req, 120 * 1024 * 1024) || '{}');
      const conflict = () => sendJson(res, 409, { code: 'competition_conflict', message: 'Outra alteração foi salva no Banco ou na rodada. Confira os dados atualizados antes de salvar novamente.', state });
      if (patch.roundGuard) {
        for (const [id, guard] of Object.entries(patch.roundGuard)) {
          const live = state.visual.liveRounds[id] || {};
          const requested = patch.visual?.liveRounds?.[id] || {};
          for (const key of ['games', 'closedGameId', 'closedEventIds']) {
            const actual = live[key] || (key === 'closedGameId' ? '' : []);
            if (!isDeepStrictEqual(actual, guard[key]) && !isDeepStrictEqual(actual, requested[key])) return conflict();
          }
        }
        delete patch.roundGuard;
      }
      if (Object.hasOwn(patch, 'competitionChanges')) {
        const teams = patch.catalog?.teams || state.catalog.teams;
        const teamIds = new Set(teams.map(team => team.id));
        if (patch.catalogTeamIds && !isDeepStrictEqual(patch.catalogTeamIds, state.catalog.teams.map(team => team.id))
            && !isDeepStrictEqual([...teamIds], state.catalog.teams.map(team => team.id))) return conflict();
        delete patch.catalogTeamIds;
        const competitions = mergeCompetitionChanges(state.catalog.competitions, patch.competitionChanges, teamIds);
        if (!competitions) return conflict();
        if (patch.catalog?.teams && competitions.some(item => (item.matches || []).some(game => !teamIds.has(game.homeId) || !teamIds.has(game.awayId)))) return conflict();
        patch.catalog = { ...(patch.catalog || {}), competitions };
        delete patch.competitionChanges;
      } else if (Array.isArray(patch.catalog?.competitions)) {
        // Painéis anteriores ao histórico não conhecem esses dois campos.
        const existing = new Map(state.catalog.competitions.map(item => [item.id, item]));
        for (const item of patch.catalog.competitions) {
          const saved = item && existing.get(item.id);
          if (!saved) continue;
          if (!Object.hasOwn(item, 'matches')) item.matches = saved.matches;
          if (!Object.hasOwn(item, 'tableMode')) item.tableMode = saved.tableMode;
        }
      }
      delete patch.events;
      if (fromTunnel(req) && safeObject(patch.mesa) && patch.mesa.replays !== undefined) patch.mesa.replays = obsBridge.filterReplays(patch.mesa.replays);
      const quietGameIds = [];
      const remoteWasEnabled = Boolean(state.remote && state.remote.enabled);
      const previousSofaUrls = new Map(gameItems().map(game => [game.id, {
        url: cleanText(game.sofascore && game.sofascore.url, 2000),
        fixture: game.match.preparedFixtureKey,
        revision: Math.max(0, Number(game.sofascore && game.sofascore.urlRevision) || 0)
      }]));
      const patchGameItems = Array.isArray(patch.games) ? patch.games
        : (safeObject(patch.games) && Array.isArray(patch.games.items) ? patch.games.items : []);
      // Pedido por jogo (o painel não manda mais a lista inteira): só o que mudou, com o id do jogo.
      const gamePatches = safeObject(patch.gamePatches) ? patch.gamePatches : {};
      const gamesAdd = safeObject(patch.gamesAdd) ? patch.gamesAdd : {};
      const gamesRemove = safeObject(patch.gamesRemove) ? patch.gamesRemove : {};
      const gameUnset = safeObject(patch.gameUnset) ? patch.gameUnset : {};
      ['gamePatches', 'gamesAdd', 'gamesRemove', 'gameUnset'].forEach(key => delete patch[key]);
      const gameParts = Object.entries(gamePatches).filter(([, part]) => safeObject(part)).map(([id, part]) => ({ ...part, id }));
      [...patchGameItems, ...gameParts].forEach(g => {
        if (!g || !g.id) return;
        const target = gameItems().find(item => item.id === g.id);
        if (!target) return;
        if (!safeObject(target.statsLocks)) target.statsLocks = {};
        if (safeObject(g.statsLocks)) {
          Object.assign(target.statsLocks, g.statsLocks);
        }
        if (safeObject(g.stats)) {
          Object.keys(g.stats).forEach(k => {
            if (STAT_KEYS.includes(k) && k !== 'custom') {
              const current = target.stats && target.stats[k];
              const incoming = g.stats[k];
              if (incoming && (!current || Number(current.home) !== Number(incoming.home) || Number(current.away) !== Number(incoming.away))) {
                target.statsLocks[k] = true;
              }
            }
          });
        }
      });
      if (safeObject(patch.stats)) {
        const prim = primaryGame();
        if (prim) {
          if (!safeObject(prim.statsLocks)) prim.statsLocks = {};
          if (!safeObject(prim.stats)) prim.stats = normalizeStats({});
          Object.keys(patch.stats).forEach(k => {
            if (STAT_KEYS.includes(k) && k !== 'custom') {
              prim.statsLocks[k] = true;
            }
          });
          deepMerge(prim.stats, patch.stats);
        }
      }
      // Notas dos jogadores (melhor em campo) pelo atalho do jogo principal: troca a lista inteira.
      if (Array.isArray(patch.ratings)) {
        const prim = primaryGame();
        if (prim) prim.ratings = normalizeRatings(patch.ratings);
        delete patch.ratings;
      }
      if (safeObject(patch.visual) && safeObject(patch.visual.subShow) && !Array.isArray(patch.visual.subShow.events) && Array.isArray(patch.visual.subShow.pairs)) {
        const subSide = patch.visual.subShow.side === 'away' ? 'away' : 'home';
        patch.visual.subShow.events = [{ side: subSide, pairs: patch.visual.subShow.pairs }];
      }
      deepMerge(state, patch);
      if (safeObject(state.games) && Array.isArray(state.games.items)) {
        Object.entries(gamesAdd).forEach(([id, game]) => { if (safeObject(game) && !gameItems().some(item => item.id === id)) state.games.items.push({ ...game, id }); });
        Object.entries(gameUnset).filter(([, paths]) => safeObject(paths)).forEach(([id, paths]) => {
          const target = gameItems().find(item => item.id === id);
          if (!target) return;
          Object.keys(paths).forEach(pathName => {
            const keys = pathName.split('.');
            const last = keys.pop();
            if ([...keys, last].some(key => ['__proto__', 'prototype', 'constructor', 'id'].includes(key))) return;
            const parent = keys.reduce((value, key) => (safeObject(value) ? value[key] : undefined), target);
            if (safeObject(parent)) delete parent[last];
          });
        });
        gameParts.forEach(part => { const target = gameItems().find(item => item.id === part.id); if (target) deepMerge(target, part); });
        const left = gameItems().filter(game => gamesRemove[game.id] !== true);
        if (left.length) state.games.items = left;
      }
      migrateState(state);
      if (remoteWasEnabled && !state.remote.enabled) {
        pendingPairings.clear();
        deviceActivity.clear();
      }
      for (const game of gameItems()) {
        const previousSofa = previousSofaUrls.get(game.id);
        const previousSofaUrl = previousSofa && previousSofa.url || '';
        const nextSofaUrl = cleanText(game.sofascore && game.sofascore.url, 2000);
        const selectedFixture = previousSofa && game.match.preparedFixtureKey && previousSofa.fixture !== game.match.preparedFixtureKey;
        if ((!previousSofa && nextSofaUrl) || (previousSofa && previousSofaUrl !== nextSofaUrl)) {
          if (previousSofa?.fixture && !selectedFixture) delete game.match.preparedFixtureKey;
          game.sofascore.urlRevision = (previousSofa ? previousSofa.revision : 0) + 1;
          game.sofascore.urlUpdatedAt = Date.now();
          game.sofascore.urlUpdatedBy = 'panel';
          feederLeases.delete(game.id);
          resetSofaScoreMatch(game, sofascoreIdentity(nextSofaUrl) ? 'Aguardando a página selecionada' : 'Selecione o link do jogo', selectedFixture);
          quietGameIds.push(game.id);
        } else if (selectedFixture && !nextSofaUrl) {
          resetSofaScoreMatch(game, 'Partida do Banco selecionada');
          quietGameIds.push(game.id);
        }
      }
      const primary = primaryGame();
      if (safeObject(patch.match)) { deepMerge(primary.match, patch.match); normalizeMatchTimes(primary.match); }
      if (safeObject(patch.teams)) { deepMerge(primary.teams, patch.teams); normalizeTeamCities(primary.teams); }
      if (safeObject(patch.penalties)) deepMerge(primary.penalties, patch.penalties);
      if (safeObject(patch.lineups)) primary.lineups = normalizeLineups(deepMerge(primary.lineups, clone(patch.lineups)));
      if (safeObject(patch.stats)) deepMerge(primary.stats, patch.stats);
      if (safeObject(patch.statsLocks)) deepMerge(primary.statsLocks, patch.statsLocks);
      if (safeObject(patch.sofascore)) deepMerge(primary.sofascore, patch.sofascore);
      if (safeObject(patch.feedSources)) deepMerge(primary.feedSources, patch.feedSources);
      commit('painel', state.games && state.games.activeId, quietGameIds);
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/state') {
      const next = JSON.parse(await readBody(req, 160 * 1024 * 1024) || '{}');
      if (!safeObject(next) || !safeObject(next.match) || !safeObject(next.teams) || !safeObject(next.visual)) return send(res, 400, 'Backup inválido.');
      if (fromTunnel(req) && safeObject(next.mesa)) next.mesa.replays = obsBridge.filterReplays(next.mesa.replays);
      const previousSeq = Number(state.events && state.events.seq) || 0;
      state = next;
      migrateState(state);
      eventMemory = EventCentral.detectEvents(null, state).memory;
      // O número da lista nunca volta (um OBS aberto continua reconhecendo os acontecimentos novos).
      state.events.seq = Math.max(previousSeq, state.events.seq);
      pendingPairings.clear();
      deviceActivity.clear();
      feederLeases.clear();
      windowsFeederReports.clear();
      commit();
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      const previousSeq = Number(state.events && state.events.seq) || 0;
      state = readJson(defaultStatePath);
      migrateState(state);
      eventMemory = EventCentral.detectEvents(null, state).memory;
      // O número da lista nunca volta (um OBS aberto continua reconhecendo os acontecimentos novos).
      state.events.seq = Math.max(previousSeq, state.events.seq);
      pendingPairings.clear();
      deviceActivity.clear();
      feederLeases.clear();
      windowsFeederReports.clear();
      commit();
      syncWindowsFeederProcess();
      return sendJson(res, 200, state);
    }

    if (req.method === 'POST' && url.pathname === '/api/sofascore') {
      const payload = JSON.parse(await readBody(req, 1024 * 1024) || '{}');
      const source = feederSource(
        payload.sourceType || 'browser',
        payload.sourceId || payload.feederDeviceId || (payload.sourceType === 'windows' ? 'windows' : 'local')
      );
      const result = applySofaScore(payload, payload.targetGameId || payload.gameId, source);
      if (result.accepted) commit('sofascore', result.gameId, result.quietScore ? [result.gameId] : []);
      return sendJson(res, 200, { ok: true, ...result, revision: state.revision });
    }

    if (req.method === 'POST' && url.pathname === '/api/game/stats/restore') {
      const body = JSON.parse(await readBody(req, 64 * 1024) || '{}');
      const gameId = cleanText(body.gameId, 40);
      const key = cleanText(body.key, 40) || 'all';
      const game = (gameId ? gameItems().find(item => item.id === gameId) : null) || primaryGame();
      if (!game) return sendJson(res, 404, { ok: false, message: 'Jogo não encontrado.' });
      const restored = restoreGameStats(game, key);
      if (restored) commit();
      return sendJson(res, 200, { ok: true, stats: game.stats, statsLocks: game.statsLocks });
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

// Importar pelo link: pedidos do painel (time ou competição) que o alimentador do Windows busca no SofaScore.
// Ficam 10 minutos; o painel acompanha o andamento e aplica o resultado no Banco.
const importJobs = new Map();
const IMPORT_JOB_TTL_MS = 10 * 60 * 1000;
function importJobView(job) {
  return { id: job.id, kind: job.kind, sofascoreId: job.sofascoreId, status: job.status, done: job.done, total: job.total, message: job.message, result: job.result };
}
function pruneImportJobs(now = Date.now()) {
  for (const [id, job] of importJobs) if (now - job.createdAt > IMPORT_JOB_TTL_MS) importJobs.delete(id);
}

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

// LivePix (opcional): alerta de doação no visual do placar. As chaves ficam em livepix.json (fora do estado que vai
// para o painel, o placar e o controle remoto). O servidor consulta as mensagens novas a cada poucos segundos; a
// primeira leitura só marca as que já existiam. Mensagem marcada pela moderação (flagged) não aparece.
// Botões: os comandos passam pelo mesmo /api/patch do painel.
const buttons = require('./botoes').create({
  folder: dataRoot, root, port,
  obsBridge,
  getState: () => state,
  onAir: () => [...overlayOnAir.values()].filter(entry => !entry.hidden && Date.now() - entry.at < 7000).flatMap(entry => entry.items.map(item => item.key)).filter(Boolean),
  send: async patch => {
    const reply = await fetch(`http://127.0.0.1:${port}/api/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
    if (!reply.ok) throw new Error(await reply.text());
  }
});

const LIVEPIX_FILE = path.join(dataRoot, 'livepix.json');
const LIVEPIX_OAUTH = process.env.LIVEPIX_OAUTH_URL || 'https://oauth.livepix.gg/oauth2/token';
const LIVEPIX_API = process.env.LIVEPIX_API_URL || 'https://api.livepix.gg/v2';
const LIVEPIX_POLL_MS = Math.max(500, Number(process.env.LIVEPIX_POLL_MS) || 6000);
const livepix = { token: '', tokenUntil: 0, seen: null, timer: null, busy: false, lastCheck: 0, lastError: '', lastCount: 0 };

function livepixConfig() {
  try {
    const value = JSON.parse(fs.readFileSync(LIVEPIX_FILE, 'utf8'));
    return { enabled: value.enabled === true, clientId: cleanText(value.clientId, 200), clientSecret: cleanText(value.clientSecret, 400), scope: cleanText(value.scope, 200) || 'messages:read' };
  } catch {
    return { enabled: false, clientId: '', clientSecret: '', scope: 'messages:read' };
  }
}

function livepixStatus() {
  const config = livepixConfig();
  return { enabled: config.enabled, configured: Boolean(config.clientId && config.clientSecret), clientId: config.clientId, scope: config.scope, lastCheck: livepix.lastCheck, lastError: livepix.lastError, lastCount: livepix.lastCount };
}

// Doação da lista da API → pedido do alerta (valor em centavos).
function livepixDonation(item) {
  const cents = Math.max(0, Math.round(Number(item && item.amount) || 0));
  return { name: cleanText(item && item.username, 60) || 'Anônimo', message: cleanText(item && item.message, 240), amount: cents, currency: cleanText(item && item.currency, 6) || 'BRL' };
}

async function livepixToken(config) {
  if (livepix.token && Date.now() < livepix.tokenUntil) return livepix.token;
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: config.clientId, client_secret: config.clientSecret, scope: config.scope });
  const response = await fetch(LIVEPIX_OAUTH, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(`LivePix recusou as chaves (${response.status}${data.error ? `: ${data.error}` : ''}).`);
  livepix.token = data.access_token;
  livepix.tokenUntil = Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 - 60000;
  return livepix.token;
}

async function livepixPoll() {
  const config = livepixConfig();
  if (livepix.busy || !config.enabled || !config.clientId || !config.clientSecret) return;
  livepix.busy = true;
  try {
    const token = await livepixToken(config);
    const response = await fetch(`${LIVEPIX_API}/messages?page=1&limit=20`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    if (response.status === 401) { livepix.token = ''; throw new Error('LivePix: acesso expirado; tentando de novo.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`LivePix respondeu ${response.status}${data && data.error ? `: ${data.error}` : ''}.`);
    const items = (Array.isArray(data.data) ? data.data : []).filter(item => item && item.id);
    livepix.lastCheck = Date.now();
    livepix.lastError = '';
    livepix.lastCount = items.length;
    if (!livepix.seen) { livepix.seen = new Set(items.map(item => String(item.id))); return; }
    // Mais antiga primeiro; uma de cada vez no alerta (a última vence se chegarem várias juntas).
    const fresh = items.filter(item => !livepix.seen.has(String(item.id))).reverse();
    fresh.forEach(item => livepix.seen.add(String(item.id)));
    const shown = fresh.filter(item => !item.flagged);
    if (shown.length) {
      state.visual.donationShow = { id: nextEventId(), action: 'show', ...livepixDonation(shown[shown.length - 1]) };
      commit('livepix');
    }
  } catch (error) {
    livepix.lastError = cleanText(error && error.message, 200) || 'Falha ao consultar o LivePix.';
  } finally {
    livepix.busy = false;
  }
}

function startLivepix() {
  clearInterval(livepix.timer);
  livepix.timer = setInterval(() => { livepixPoll(); }, LIVEPIX_POLL_MS);
  livepixPoll();
}

function cleanup() {
  if (hasPendingWrite) {
    try { atomicWrite(); } catch {}
  }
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

if (require.main === module) {
  server.listen(port, '0.0.0.0', () => {
    fs.writeFileSync(pidPath, String(process.pid));
    const control = `http://127.0.0.1:${port}/control.html`;
    startDiscovery();
    syncWindowsFeederProcess();
    startLivepix();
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
    cleanup();
    await remotePanelTunnel.stop({ emit: false });
    server.close(() => process.exit(0));
  });
  process.on('SIGTERM', async () => {
    cleanup();
    await remotePanelTunnel.stop({ emit: false });
    server.close(() => process.exit(0));
  });
}

module.exports = {
  normalizePeriod, parseClock, parseClockReading, abbreviation, deepMerge,
  sofascoreIdentity, sameSofaScoreMatch, detectFeederProvider, normalizeFeederMatchUrl, migrateState, newGame, defaultFeedSources, shouldFeedModule, normalizeLineups, normalizeCatalog, defaultCatalog, applyRoundFeed, applyStandingsFeed, applyCupFeed, competitionFeedTargets, applyCompetitionFeed, competitionRefreshAt, applyOfficials, cupTournamentForGame, normalizeLiveRounds, dropForeignFeeds,
  namesCompatible, findBestPlayerMatch, applyAutomaticCards, applyAutomaticStats, restoreGameStats, applyTeamIdentities,
  packageState, applySofaScore, resetSofaScoreMatch, linkGameToCatalog, buildPenaltyRounds, applyPenaltyShootout
};
