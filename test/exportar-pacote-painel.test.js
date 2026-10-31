'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'public', 'control.html'), 'utf8');
const settings = fs.readFileSync(path.join(projectRoot, 'public', 'js', 'settings.js'), 'utf8');

test('bloco Compartilhar programa em Ajustes', () => {
  const start = html.indexOf('id="settingsWorkspace"');
  const end = html.indexOf('</section>', start);
  const area = html.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.match(area, /<a id="exportPackage"[^>]*href="\/api\/export\/package"[^>]*download/);
  assert.ok(area.includes('Compartilhar programa'));
  assert.ok(area.includes('Gera um .zip com o programa, o banco e as trilhas, sem os seus jogos.'));
  assert.ok(area.includes('>Exportar pacote<'));
  assert.ok(area.includes('Disponível só no PC do placar'));
});

test('painel remoto desativa o botão pelo endereço da página', () => {
  assert.ok(settings.includes('exportPackage'));
  assert.ok(settings.includes('location.hostname'));
});
