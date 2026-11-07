'use strict';

// Renomear trilha: o nome da trilha do time fica guardado no cadastro (antes se perdia ao reabrir) e o das gerais muda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('nome da trilha do time e das gerais é guardado e limpo', async () => {
  const projectRoot = path.resolve(__dirname, '..');
  const port = 46100 + Math.floor(Math.random() * 800);
  const origin = `http://127.0.0.1:${port}`;
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'placar-renomear-test-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: { ...process.env, PORT: String(port), NO_OPEN: '1', NO_WINDOWS_FEEDER: '1', PLACAR_DATA_ROOT: dataRoot, PLACAR_DISCOVERY_PORT: String(port + 1) }, stdio: 'ignore' });
  try {
    for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(origin + '/api/state')).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve, 80)); }
    const state = () => fetch(origin + '/api/state').then(response => response.json());
    const patch = body => fetch(origin + '/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(response => response.json());
    const catalog = (await state()).catalog;
    catalog.teams = [...(catalog.teams || []), { id: 'time-x', type: 'club', name: 'Time X', abbr: 'TMX', placeId: 'brazil', goalTrack: { id: 'trk_abc123', file: 'trk_abc123.m4a', name: '  Hino   do Time X  ' } }];
    catalog.tracks = [{ id: 'trk_def456', file: 'trk_def456.mp3', name: 'Nome novo' }];
    await patch({ catalog });
    const saved = (await state()).catalog;
    const team = saved.teams.find(item => item.id === 'time-x');
    assert.equal(team.goalTrack.name, 'Hino do Time X');
    assert.equal(team.goalTrack.file, 'trk_abc123.m4a');
    assert.equal(saved.tracks[0].name, 'Nome novo');
    // Sem nome continua valendo (trilhas antigas).
    catalog.teams = catalog.teams.map(item => item.id === 'time-x' ? { ...item, goalTrack: { id: 'trk_abc123', file: 'trk_abc123.m4a' } } : item);
    await patch({ catalog });
    assert.deepEqual((await state()).catalog.teams.find(item => item.id === 'time-x').goalTrack, { id: 'trk_abc123', file: 'trk_abc123.m4a' });
  } finally {
    child.kill('SIGTERM');
    try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch {}
  }
});
