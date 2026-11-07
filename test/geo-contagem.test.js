'use strict';

// Contagem regressiva do Geométrico: formato do relógio, hora do início (digitada ou SofaScore) e o servidor guardando
// a hora do SofaScore, a digitada e o pedido. Servidor de teste em porta aleatória (nunca a 4567).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const window = {};
const context = vm.createContext({ window, Date, Math, JSON, Number, String, Object, Array, Set, Map, Intl });
for (const file of ['public/js/common.js', 'public/js/geo-countdown.js']) vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
const R = window.PlacarGeoCountdownRules;

test('relógio: MM:SS até uma hora, H:MM:SS acima, nunca negativo', () => {
  assert.equal(R.formatCountdown(5 * 60 * 1000), '05:00');
  assert.equal(R.formatCountdown(4 * 60 * 1000 + 59500), '05:00', 'arredonda para cima (não mostra 00:00 antes da hora)');
  assert.equal(R.formatCountdown(59 * 1000), '00:59');
  assert.equal(R.formatCountdown(3600 * 1000), '1:00:00');
  assert.equal(R.formatCountdown((2 * 3600 + 5 * 60 + 9) * 1000), '2:05:09');
  assert.equal(R.formatCountdown(-1000), '00:00');
});

test('hora do início: a digitada tem a vez; senão a do SofaScore; virada do dia', () => {
  const now = new Date(2026, 10, 7, 15, 0, 0).getTime();
  assert.equal(R.kickoffAt({ kickoff: '16:00' }, now), new Date(2026, 10, 7, 16, 0, 0).getTime());
  assert.equal(R.kickoffAt({ kickoff: '16:00', startAt: 1 }, now), new Date(2026, 10, 7, 16, 0, 0).getTime());
  // 00:30 visto às 23:50: é amanhã? Não — 00:30 de hoje passou há mais de 12 h, então vale o de amanhã.
  const late = new Date(2026, 10, 7, 23, 50, 0).getTime();
  assert.equal(R.kickoffAt({ kickoff: '00:30' }, late), new Date(2026, 10, 8, 0, 30, 0).getTime());
  // Hora que passou há pouco (jogo atrasado): continua hoje (o painel avisa que já passou).
  assert.equal(R.kickoffAt({ kickoff: '14:50' }, now), new Date(2026, 10, 7, 14, 50, 0).getTime());
  assert.equal(R.kickoffAt({ startAt: 1794070000 }, now), 1794070000 * 1000);
  assert.equal(R.kickoffAt({ kickoff: '25:00' }, now), 0);
  assert.equal(R.kickoffAt({}, now), 0);
});

test('tela: siglas, nomes e a linha de baixo com competição, rodada e estádio', () => {
  const view = JSON.parse(JSON.stringify(R.countdownView({ teams: { home: { name: 'Flamengo', abbr: 'FLA', primary: '#c3281e' }, away: { name: 'Palmeiras', abbr: '', primary: '#006437' } }, match: { competition: 'Copa do Brasil', round: 'Final', stadium: 'Maracanã' } })));
  assert.equal(view.home.name, 'FLAMENGO');
  assert.equal(view.away.abbr, 'VIS');
  assert.equal(view.foot, 'COPA DO BRASIL · FINAL · MARACANÃ');
});

test('servidor: guarda a hora do SofaScore, a digitada (só HH:MM) e o pedido', async () => {
  const port = 45100 + Math.floor(Math.random() * 800);
  const origin = `http://127.0.0.1:${port}`;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-contagem-test-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  try {
    for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(origin + '/api/state')).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve, 80)); }
    const post = (url, body) => fetch(origin + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(response => response.json());
    const URL1 = 'https://www.sofascore.com/pt/football/match/fluminense-EV9L3kU4-santos-n3QdnjFB/MF0OCIC6#id:MF0OCIC6';
    await post('/api/patch', { sofascore: { url: URL1 } });
    await post('/api/sofascore', { url: URL1, homeName: 'Fluminense', awayName: 'Santos', period: 'Não iniciado', scoreHome: 0, scoreAway: 0, startTimestamp: 1794070000 });
    let s = await (await fetch(origin + '/api/state')).json();
    assert.equal(s.match.startAt, 1794070000);
    await post('/api/patch', { match: { kickoff: '16:00' }, visual: { countdownShow: { id: 9, action: 'show', endsAt: 1794070000123 } } });
    s = await (await fetch(origin + '/api/state')).json();
    assert.equal(s.match.kickoff, '16:00');
    assert.deepEqual(s.visual.countdownShow, { id: 9, action: 'show', endsAt: 1794070000123, pos: 'center', size: 'large' });
    await post('/api/patch', { visual: { countdownShow: { id: 10, action: 'show', endsAt: 5, pos: 'topLeft', size: 'small' } } });
    s = await (await fetch(origin + '/api/state')).json();
    assert.equal(s.visual.countdownShow.pos, 'topLeft');
    assert.equal(s.visual.countdownShow.size, 'small');
    await post('/api/patch', { visual: { countdownShow: { id: 11, action: 'show', endsAt: 5, pos: 'lua', size: 'gigante' } } });
    s = await (await fetch(origin + '/api/state')).json();
    assert.equal(s.visual.countdownShow.pos, 'center');
    assert.equal(s.visual.countdownShow.size, 'large');
    await post('/api/patch', { match: { kickoff: 'amanhã' } });
    assert.equal((await (await fetch(origin + '/api/state')).json()).match.kickoff, '');
  } finally {
    child.kill('SIGTERM');
    try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
  }
});
