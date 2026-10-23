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

test('alimentador: página de verificação do SofaScore presa é reaberta depois de 15 s', async () => {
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
  assert.ok(calls.includes('Page.navigate'));

  const okTab = { url: tab.url, challengeSince: 5, client: { call: async () => ({ result: { value: { href: tab.url, text: 'Montevideo City Torque' } } }) } };
  assert.equal(await recoverSofaScoreChallenge(okTab, 20000), false);
  assert.equal(okTab.challengeSince, 0);
});
