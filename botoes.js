'use strict';

// Botões (Stream Deck, Ampligame e outros): comandos por endereço local com chave e arquivos prontos, um por comando
// (mockup aprovado em 2026-11-30: imagens-sportv/mockups/botoes-stream-deck.png). Só o computador do placar usa.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const deckIcons = require('./deck-icons');
const streamDeckPlugin = require('./stream-deck-plugin');

// where: 'server' faz aqui mesmo; 'panel' precisa do painel aberto (OBS); 'both' tenta o painel e, sem ele, faz aqui.
const ARTS = [
  ['introShow', 'Apresentação'], ['officialsShow', 'Arbitragem'], ['venueShow', 'Clima'], ['nameShow', 'Nome'], ['interviewShow', 'Entrevista'],
  ['textShow', 'Texto'], ['resultShow', 'Resultado'], ['pollShow', 'Enquete'], ['crowdShow', 'Público'], ['motmShow', 'Melhor em campo'],
  ['halfStatsShow', 'Estatísticas do jogo'], ['rankingShow', 'Ranking'], ['tableShow', 'Tabela'], ['roundShow', 'Jogos da rodada'],
  ['scorersShow', 'Artilharia'], ['h2hShow', 'Confronto direto'], ['cupShow', 'Copa'], ['lowScoreShow', 'Placar embaixo'],
  ['matchupShow', 'Próximo jogo'], ['nextShow', 'Próximos jogos'], ['promoShow', 'Promo'], ['splitShow', 'Tela dividida']
];
const COMMANDS = [
  { id: 'gol-casa', label: 'Gol casa', group: 'Jogo', where: 'server', hold: 1000 },
  { id: 'gol-fora', label: 'Gol visitante', group: 'Jogo', where: 'server', hold: 1000 },
  { id: 'tirar-gol-casa', label: 'Tirar gol casa', group: 'Jogo', where: 'server', hold: 1000 },
  { id: 'tirar-gol-fora', label: 'Tirar gol visitante', group: 'Jogo', where: 'server', hold: 1000 },
  { id: 'relogio', label: 'Relógio iniciar ou pausar', group: 'Jogo', where: 'server', hold: 600 },
  { id: 'placar', label: 'Placar mostrar ou esconder', group: 'Jogo', where: 'server', hold: 400 },
  { id: 'nomes', label: 'Nomes no placar', group: 'Jogo', where: 'server', hold: 400 },
  { id: 'trilha-casa', label: 'Trilha casa', group: 'Som', where: 'server', hold: 400 },
  { id: 'trilha-fora', label: 'Trilha visitante', group: 'Som', where: 'server', hold: 400 },
  { id: 'trilha-parar', label: 'Trilha parar', group: 'Som', where: 'server', hold: 0 },
  { id: 'vinheta-melhores', label: 'Vinheta Melhores Momentos', group: 'Artes', where: 'both', hold: 1000 },
  { id: 'vinheta-intervalo', label: 'Vinheta Intervalo', group: 'Artes', where: 'both', hold: 1000 },
  { id: 'vinheta-institucional', label: 'Vinheta Institucional', group: 'Artes', where: 'both', hold: 1000 },
  { id: 'vinheta-premiere', label: 'Vinheta Institucional Premiere', group: 'Artes', where: 'both', hold: 1000 },
  { id: 'letreiro', label: 'Letreiro mostrar ou esconder', group: 'Artes', where: 'server', hold: 400 },
  { id: 'limpar-artes', label: 'Limpar artes', group: 'Artes', where: 'server', hold: 400 },
  { id: 'escalacao-casa', label: 'Escalação casa', group: 'Escalação', where: 'server', hold: 600 },
  { id: 'escalacao-fora', label: 'Escalação visitante', group: 'Escalação', where: 'server', hold: 600 },
  { id: 'escalacao-dois', label: 'Escalação dois times', group: 'Escalação', where: 'server', hold: 600 },
  { id: 'escalacao-retirar', label: 'Escalação retirar', group: 'Escalação', where: 'server', hold: 400 },
  ...ARTS.map(([key, label]) => ({ id: `arte-${key.replace(/Show$/, '').toLowerCase()}`, key, label: `Arte ${label}`, group: 'Artes', where: 'server', hold: 600 })),
  { id: 'ar', label: 'Mesa levar ao ar', group: 'Mesa e OBS', where: 'panel', hold: 600 },
  { id: 'corte', label: 'Mesa corte seco', group: 'Mesa e OBS', where: 'panel', hold: 600 },
  { id: 'fade', label: 'Mesa fade', group: 'Mesa e OBS', where: 'panel', hold: 600 },
  { id: 'faixa-ciano', label: 'Mesa faixa ciano', group: 'Mesa e OBS', where: 'panel', hold: 600 },
  { id: 'faixa-roxa', label: 'Mesa faixa roxa', group: 'Mesa e OBS', where: 'panel', hold: 600 },
  { id: 'replay', label: 'Salvar replay', group: 'Mesa e OBS', where: 'panel', hold: 1000 },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ id: `cena-${n}`, label: `Mesa próxima cena ${n}`, group: 'Mesa e OBS', where: 'panel', hold: 300 })),
  ...[1, 2, 3, 4, 5, 6].map(n => ({ id: `mudo-${n}`, label: `Áudio mudo canal ${n}`, group: 'Mesa e OBS', where: 'panel', hold: 300 }))
];

// As mesmas regras do painel (relógio, gol com o alimentador ligado e o pedido por jogo).
function panelRules(root) {
  const window = {};
  const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, URL });
  for (const file of ['common.js', 'control-rules.js', 'patch-queue.js']) vm.runInContext(fs.readFileSync(path.join(root, 'public', 'js', file), 'utf8'), context, { filename: file });
  return {
    rules: window.PlacarRules,
    queue: window.PlacarPatchQueue,
    clockSeconds: window.Placar.clockSeconds,
    placar: window.Placar
  };
}

function liveSnapshot(state, onAir = [], loaded = null, now = Date.now()) {
  const games = (state && state.games && Array.isArray(state.games.items)) ? state.games.items : [];
  const game = games.find(item => item.id === (state && state.games && state.games.activeId)) || games[0] || {};
  const match = game.match || {};
  const teams = game.teams || {};
  const home = teams.home || {};
  const away = teams.away || {};
  const clock = match.clock || {};
  let clockText = '00:00';
  let periodText = '';
  if (loaded && loaded.placar) {
    const secs = loaded.placar.displayClockSeconds(match.period, clock, now, loaded.placar.matchDurations(match));
    clockText = loaded.placar.formatClock(secs, clock);
    periodText = (loaded.placar.periods && loaded.placar.periods[match.period]) || '';
  }
  const visual = (state && state.visual) || {};
  return {
    game: {
      id: String(game.id || ''),
      homeName: String(home.name || 'Casa'),
      awayName: String(away.name || 'Visitante'),
      homeAbbr: String(home.abbr || 'CAS'),
      awayAbbr: String(away.abbr || 'FOR'),
      homeColor: String(home.primary || '#e6233f'),
      awayColor: String(away.primary || '#16a34a'),
      scoreHome: Number(match.scoreHome) || 0,
      scoreAway: Number(match.scoreAway) || 0,
      clock: clockText,
      period: periodText,
      running: clock.running === true
    },
    scoreboardVisible: visual.scoreboardVisible !== false,
    tickerEnabled: Boolean((visual.tickerShow || {}).enabled),
    pinned: ARTS.map(([key]) => key).filter(key => (visual[key] || {}).action === 'show' && (visual[key] || {}).fixed === true),
    onAir: Array.isArray(onAir) ? onAir : []
  };
}

const SELF_READY_ARTS = new Set(['introShow', 'officialsShow', 'venueShow', 'halfStatsShow', 'lowScoreShow', 'tableShow', 'roundShow', 'scorersShow', 'cupShow', 'h2hShow', 'motmShow']);

// Pedido de cada comando (como o painel mandaria). onAir: artes que as telas dizem estar desenhando.
function patchFor(command, state, { rules, queue, clockSeconds, onAir = [], now = Date.now(), pinToggle = false }) {
  const games = state.games.items;
  const game = games.find(item => item.id === state.games.activeId) || games[0];
  const inGame = (group, match) => {
    const patch = { match };
    if (rules.syncBadge(game, group) === 'auto') {
      Object.assign(patch, rules.manualOverride(group));
      patch.match = match;
    }
    return queue.routeGames(patch, games, game.id);
  };
  const goal = (key, delta) => inGame('score', { [key]: Math.max(0, (Number(game.match[key]) || 0) + delta) });
  const visual = state.visual || {};
  switch (command.id) {
    case 'gol-casa': return { patch: goal('scoreHome', 1) };
    case 'gol-fora': return { patch: goal('scoreAway', 1) };
    case 'tirar-gol-casa': return { patch: goal('scoreHome', -1) };
    case 'tirar-gol-fora': return { patch: goal('scoreAway', -1) };
    case 'relogio': {
      const clock = game.match.clock;
      return { patch: inGame('clock', { clock: clock.running ? { ...clock, seconds: clockSeconds(clock, now), running: false, startedAt: null } : rules.clockStartPatch(clock, now) }) };
    }
    case 'placar': return { patch: { visual: { scoreboardVisible: visual.scoreboardVisible === false } } };
    case 'nomes': {
      const current = visual.nameReveal || {};
      return { patch: { visual: { nameReveal: { id: current.locked ? current.id : now, sides: ['home', 'away'], locked: current.locked === true } } } };
    }
    case 'trilha-casa': case 'trilha-fora': return { patch: { visual: { trackShow: { id: now, action: 'play', side: command.id === 'trilha-fora' ? 'away' : 'home' } } } };
    case 'trilha-parar': return { patch: { visual: { trackShow: { id: now, action: 'stop', side: 'home' } } } };
    case 'vinheta-melhores': case 'vinheta-intervalo': case 'vinheta-institucional': case 'vinheta-premiere': return { patch: { visual: { vinhetaShow: { ...(visual.vinhetaShow || {}), id: now, action: 'show', kind: { 'vinheta-intervalo': 'halftime', 'vinheta-institucional': 'institutional', 'vinheta-premiere': 'premiere' }[command.id] || 'highlights', text: '' } } } };
    case 'letreiro': {
      const cur = visual.tickerShow || {};
      const nextOn = !cur.enabled;
      return {
        patch: { visual: { tickerShow: { ...cur, competitionId: cur.competitionId || (game && game.match && game.match.catalogCompetitionId) || '', enabled: nextOn } } },
        message: nextOn ? 'Letreiro: fixado no ar.' : 'Letreiro: retirado.'
      };
    }
    // Escalação: o mesmo que Completa (casa ou visitante), Dois times e Retirar no Ao vivo, na cena principal.
    case 'escalacao-casa': case 'escalacao-fora': case 'escalacao-dois': case 'escalacao-retirar': {
      const items = JSON.parse(JSON.stringify((state.visuals && state.visuals.items) || []));
      const main = rules.mainVisual(state);
      const target = items.find(item => main && item.id === main.id) || items[0];
      if (!target) return { error: 'Escalação: nenhuma cena do placar.' };
      if (!target.modules) target.modules = {};
      const lineup = target.modules.lineup || (target.modules.lineup = {});
      if (command.id === 'escalacao-retirar') {
        lineup.enabled = false;
        return { patch: { visuals: { items }, visual: { lineupBarShow: { id: now, action: 'hide' } } }, message: 'Escalação: retirada.' };
      }
      const both = command.id === 'escalacao-dois';
      const mode = both ? 'both' : command.id === 'escalacao-fora' ? 'away' : 'home';
      Object.assign(lineup, { enabled: true, gameId: game.id, mode, presentation: both ? 'board' : 'sequence', playId: now, showBench: lineup.showBench !== false, showCoach: lineup.showCoach !== false, auto: lineup.auto !== false });
      return { patch: { visuals: { items } }, message: `${command.label}: no ar.` };
    }
    case 'limpar-artes': {
      const keys = [...new Set([...onAir, ...ARTS.map(([key]) => key).filter(key => (visual[key] || {}).action === 'show')])].filter(key => key && key !== 'scoreboard');
      const out = {};
      keys.forEach(key => { out[key] = key === 'statShow' ? { id: now, active: false } : { id: now, action: 'hide' }; });
      return { patch: { visual: out } };
    }
    default:
  }
  if (command.key) {
    const last = visual[command.key] || {};
    const isPinnedOn = Boolean(last.action === 'show' && last.fixed === true);
    if (onAir.includes(command.key) || (pinToggle && isPinnedOn)) {
      return { patch: { visual: { [command.key]: { id: now, action: 'hide' } } }, message: `${command.label}: retirada.` };
    }
    if (pinToggle) {
      if (!last.id && !SELF_READY_ARTS.has(command.key)) {
        return { error: `${command.label}: preencha e mostre uma vez pelo painel primeiro.` };
      }
      const fallback = !last.id && game && game.match && game.match.catalogCompetitionId ? { competitionId: game.match.catalogCompetitionId } : {};
      return {
        patch: { visual: { [command.key]: { ...fallback, ...last, id: now, action: 'show', fixed: true } } },
        message: `${command.label}: fixada no ar (aperte de novo para retirar).`
      };
    }
    if (!last.id) return { error: `${command.label}: use uma vez pelo painel primeiro (o botão repete o último conteúdo).` };
    return { patch: { visual: { [command.key]: { ...last, id: now, action: 'show' } } }, message: `${command.label}: no ar.` };
  }
  return { error: 'Comando desconhecido.' };
}

// Arquivo da ação "Abrir": pede o endereço sem abrir janela. Se o placar estiver fechado, não faz nada.
function scriptFor(address) {
  return ['On Error Resume Next', 'Set pedido = CreateObject("MSXML2.ServerXMLHTTP.6.0")', 'pedido.setTimeouts 1000, 1000, 3000, 8000', `pedido.open "GET", "${address}", False`, 'pedido.send', ''].join('\r\n');
}

function create({ folder, root, port, getState, send, onAir, obsBridge = null }) {
  const keyFile = path.join(folder, 'botoes.json');
  const files = path.join(folder, 'botoes');
  const iconsFolder = path.join(files, 'Icones-SporTV');
  const pluginFolder = path.join(files, `${streamDeckPlugin.PLUGIN_UUID}.sdPlugin`);
  let key = '';
  function readKey() {
    if (key) return key;
    try { key = String(JSON.parse(fs.readFileSync(keyFile, 'utf8')).key || ''); } catch {}
    if (!/^[a-f0-9]{32}$/.test(key)) newKey();
    return key;
  }
  function newKey() {
    key = crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(keyFile, JSON.stringify({ key }));
    return key;
  }
  const allowed = value => {
    const [a, b] = [Buffer.from(String(value || '')), Buffer.from(readKey())];
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const address = id => `http://127.0.0.1:${port}/botao/${id}?chave=${readKey()}`;
  // Um arquivo por comando, em pastas por assunto; só os nossos .vbs são trocados.
  function writeFiles() {
    for (const command of COMMANDS) {
      const place = path.join(files, command.group);
      fs.mkdirSync(place, { recursive: true });
      fs.writeFileSync(path.join(place, `${command.label}.vbs`), scriptFor(address(command.id)));
      if (command.key) {
        const pinPlace = path.join(files, 'Artes - Fixar e Retirar');
        fs.mkdirSync(pinPlace, { recursive: true });
        fs.writeFileSync(path.join(pinPlace, `${command.label} (Fixar e Retirar).vbs`), scriptFor(`${address(command.id)}&fixar=1`));
      }
    }
    return { folder: files, count: COMMANDS.length };
  }
  const hasFiles = () => fs.existsSync(files) && COMMANDS.some(c => fs.existsSync(path.join(files, c.group, `${c.label}.vbs`)));
  const writeIcons = () => deckIcons.writeAmpligameIcons(files, COMMANDS);
  const hasIcons = () => fs.existsSync(iconsFolder);
  const writePlugin = () => streamDeckPlugin.writeStreamDeckPlugin({ folder: files, port, key: readKey(), commands: COMMANDS });
  const hasPlugin = () => fs.existsSync(path.join(pluginFolder, 'manifest.json'));

  // Painéis esperando (um pedido aberto por painel): o mais novo com OBS faz o comando.
  let waiting = [];
  const acks = new Map();
  let turn = 0;
  function wait(res, obs) {
    const entry = { res, obs, timer: setTimeout(() => finish(entry, null), 20000) };
    waiting.push(entry);
    res.on('close', () => { clearTimeout(entry.timer); waiting = waiting.filter(item => item !== entry); });
  }
  function finish(entry, event) {
    clearTimeout(entry.timer);
    waiting = waiting.filter(item => item !== entry);
    if (entry.res.writableEnded) return;
    entry.res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    entry.res.end(JSON.stringify({ event }));
  }
  function toPanel(id) {
    const entry = [...waiting].reverse().find(item => item.obs);
    if (!entry) return Promise.resolve(null);
    turn += 1;
    const event = { turn, id };
    return new Promise(resolve => {
      const timer = setTimeout(() => { acks.delete(event.turn); resolve({ ok: false, message: 'O painel não respondeu.' }); }, 4000);
      acks.set(event.turn, result => { clearTimeout(timer); acks.delete(event.turn); resolve(result); });
      finish(entry, event);
    });
  }
  function ack(body) {
    const done = acks.get(Number(body && body.turn));
    if (done) done({ ok: body.ok === true, message: String(body.message || '').slice(0, 200) });
  }

  let loaded = null;
  const last = new Map();
  let bridgeNextScene = '';

  async function runViaObsBridge(id) {
    if (!obsBridge || !obsBridge.status().ready || typeof obsBridge.runSession !== 'function') return null;
    try {
      const message = await obsBridge.runSession(async req => {
        if (id === 'replay') {
          await req('SaveReplayBuffer');
          return 'Replay salvo pela ponte do OBS.';
        }
        const sceneMatch = /^cena-(\d)$/.exec(id);
        if (sceneMatch) {
          const { scenes = [] } = await req('GetSceneList');
          const ordered = [...scenes].reverse().map(item => item.sceneName);
          const target = ordered[Number(sceneMatch[1]) - 1];
          if (!target) throw new Error(`Não há cena ${sceneMatch[1]} no OBS.`);
          bridgeNextScene = target;
          const studio = await req('GetStudioModeEnabled').catch(() => ({ studioModeEnabled: false }));
          if (studio && studio.studioModeEnabled) await req('SetCurrentPreviewScene', { sceneName: target });
          else await req('SetCurrentProgramScene', { sceneName: target });
          return studio && studio.studioModeEnabled ? `Próxima cena: ${target}.` : `Cena no ar: ${target}.`;
        }
        const muteMatch = /^mudo-(\d)$/.exec(id);
        if (muteMatch) {
          const { inputs = [] } = await req('GetInputList');
          const target = inputs[Number(muteMatch[1]) - 1];
          if (!target) throw new Error(`Não há canal ${muteMatch[1]} no OBS.`);
          const out = await req('ToggleInputMute', { inputName: target.inputName });
          return `${target.inputName}: ${out && out.inputMuted ? 'mudo' : 'aberto'}.`;
        }
        if (['ar', 'corte', 'fade'].includes(id)) {
          if (id === 'corte' || id === 'fade') {
            const { transitions = [] } = await req('GetSceneTransitionList').catch(() => ({ transitions: [] }));
            const wanted = transitions.find(t => (id === 'corte' ? /cut|corte/i : /fade|esmaecer/i).test(t.transitionName || ''));
            if (wanted) await req('SetCurrentSceneTransition', { transitionName: wanted.transitionName });
          }
          const studio = await req('GetStudioModeEnabled').catch(() => ({ studioModeEnabled: false }));
          let target = bridgeNextScene;
          if (studio && studio.studioModeEnabled) {
            const prev = await req('GetCurrentPreviewScene').catch(() => ({}));
            if (prev && prev.currentPreviewSceneName) target = prev.currentPreviewSceneName;
          }
          if (!target) {
            const { scenes = [], currentProgramSceneName = '' } = await req('GetSceneList');
            const ordered = [...scenes].reverse().map(item => item.sceneName);
            target = ordered.find(name => name !== currentProgramSceneName) || currentProgramSceneName;
          }
          if (!target) throw new Error('Nenhuma cena encontrada no OBS.');
          await req('SetCurrentProgramScene', { sceneName: target });
          return `No ar: ${target}.`;
        }
        throw new Error('Abra o painel para usar este comando de transição.');
      });
      return { ok: true, message };
    } catch (error) {
      return { ok: false, message: error.message || 'Erro na ponte do OBS.' };
    }
  }

  function snapshot(now = Date.now()) {
    loaded = loaded || panelRules(root);
    return {
      ...liveSnapshot(getState(), onAir(), loaded, now),
      obsBridgeReady: Boolean(obsBridge && obsBridge.status().ready),
      panelObsConnected: waiting.some(entry => entry.obs)
    };
  }

  function iconFor(id, opts = {}) {
    const command = COMMANDS.find(item => item.id === id);
    if (!command) return null;
    const snap = snapshot();
    if (opts && opts.pinToggle && command.key && Array.isArray(snap.pinned) && snap.pinned.includes(command.key) && !snap.onAir.includes(command.key)) {
      snap.onAir = [...snap.onAir, command.key];
    }
    return deckIcons.renderIconForCommand(command, snap);
  }

  async function run(id, opts = {}) {
    const command = COMMANDS.find(item => item.id === id);
    if (!command) return { status: 404, ok: false, message: 'Comando desconhecido.' };
    // Toque duplo conta um só.
    const now = Date.now();
    if (now - (last.get(id) || 0) < command.hold) return { status: 200, ok: true, message: 'Toque repetido: ignorado.' };
    last.set(id, now);
    if (command.where !== 'server') {
      const result = await toPanel(id);
      if (result) return { status: result.ok ? 200 : 409, ...result };
      if (command.where === 'panel') {
        const bridged = await runViaObsBridge(id);
        if (bridged) return { status: bridged.ok ? 200 : 409, ...bridged };
        return { status: 409, ok: false, message: 'Abra o painel com OBS conectado ou ligue a ponte do OBS.' };
      }
    }
    loaded = loaded || panelRules(root);
    const result = patchFor(command, getState(), { ...loaded, onAir: onAir(), now, pinToggle: Boolean(opts && opts.pinToggle) });
    if (result.error) return { status: 409, ok: false, message: result.error };
    await send(result.patch);
    return { status: 200, ok: true, message: result.message || `${command.label}: feito.` };
  }
  return {
    COMMANDS, allowed, address, newKey, writeFiles, hasFiles, files,
    writeIcons, hasIcons, iconsFolder, writePlugin, hasPlugin, pluginFolder,
    snapshot, iconFor, run, wait, ack
  };
}

module.exports = { create, COMMANDS, ARTS, patchFor, scriptFor, panelRules, liveSnapshot };
