'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { browserVersion, desktopUserAgent, recoverSofaScoreChallenge } = require('../windows-feeder/manager.js');

test('alimentador: navegador invisível se identifica como Edge comum (sem HeadlessChrome)', () => {
  const exe = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  assert.equal(browserVersion(exe, () => ['130.0.2849.68', 'SetupMetrics', '129.0.1.2']), '130.0.2849.68');
  const ua = desktopUserAgent(exe);
  assert.doesNotMatch(ua, /headless/i);
  assert.match(ua, /Chrome\/\d+\.0\.0\.0 Safari\/537\.36 Edg\/\d+/);
  assert.doesNotMatch(desktopUserAgent('C:\\Google\\Chrome\\Application\\chrome.exe'), /Edg\//);
});

test('alimentador: pede janela manual após 15 s, sem recarregar o desafio', async () => {
  const calls = [];
  const tab = {
    url: 'https://www.sofascore.com/pt/football/match/a-b/COsxZub#id:17127428',
    challengeSince: 0,
    client: {
      call: async (method, params) => {
        calls.push(method);
        if (method === 'Runtime.evaluate') return { result: { value: { href: 'https://www.sofascore.com/captcha.html?redirectUrl=x', text: 'Access denied. Verification failed' } } };
        return {};
      }
    }
  };
  assert.equal(await recoverSofaScoreChallenge(tab, 1000), false);
  assert.equal(await recoverSofaScoreChallenge(tab, 10000), false);
  assert.equal(await recoverSofaScoreChallenge(tab, 16001), true);
  assert.match(tab.message, /janela/i);
  assert.equal(calls.includes('Page.navigate'), false);
  assert.equal(await recoverSofaScoreChallenge(tab, 60000, true), false);
  assert.match(tab.message, /conclua a verificação/i);
  assert.equal(calls.includes('Page.navigate'), false);

  const okTab = { url: tab.url, challengeSince: 5, client: { call: async () => ({ result: { value: { href: tab.url, text: 'Montevideo City Torque' } } }) } };
  assert.equal(await recoverSofaScoreChallenge(okTab, 20000), false);
  assert.equal(okTab.challengeSince, 0);
});

test('a sessão visível usa o navegador padrão com o perfil próprio e mantém a leitura', () => {
  const { edgeArguments } = require('../windows-feeder/manager.js');
  const profile = 'C:/perfil-do-alimentador';
  const visible = edgeArguments('msedge.exe', 4568, profile, true);
  assert.ok(visible.includes('--remote-debugging-port=4568'));
  assert.ok(visible.includes('--user-data-dir=' + profile));
  assert.ok(visible.includes('--new-window'));
  assert.ok(!visible.some(arg => /headless|--user-agent|AutomationControlled|imagesEnabled=false/.test(arg)));
});
