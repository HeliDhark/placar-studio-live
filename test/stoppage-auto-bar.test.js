'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const serverModule = require('../server.js');
const { parseClockReading } = serverModule;

const projectRoot = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function loadModel3() {
  const context2d = new Proxy({}, {
    get: (target, name) => name === 'getTransform'
      ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : name === 'measureText' ? () => ({ width: 10 }) : () => {},
    set: () => true
  });
  const scene = duration => ({ width: 1920, height: 1080, duration, layers: [] });
  const window = {
    PlacarModel3Timelines: {
      placar: scene(5), entrando: scene(15), fechando: scene(10), aberto: scene(10020),
      golCasa: scene(200), golFora: scene(200), golJogadorCasa: scene(5000), golJogadorFora: scene(5000),
      rcEntrando: scene(30), rcSaindo: scene(30), acrescimoEntrando: scene(30), acrescimoSaindo: scene(30),
      acrescimoRcEntrando: scene(30), acrescimoRcSaindo: scene(30), acrescimo: scene(30),
      penaltis: scene(30), informacoes: scene(9000), informacoesPct: scene(9000),
      cartaoAmarelo: scene(300), cartaoVermelho: scene(300), substituicao: scene(300), soma: scene(10899)
    }
  };
  const document = {
    createElement: () => ({ width: 0, height: 0, className: '', getContext: () => context2d }),
    fonts: { add() {} }
  };
  const sandbox = {
    window, document, Image: class {}, performance,
    requestAnimationFrame: fn => setTimeout(fn, 1),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout,
    Math, Number, String, Object, Array, Map, Set, Promise
  };
  vm.createContext(sandbox);
  for (const file of ['public/js/model3-render.js', 'public/js/overlay-model3.js']) {
    vm.runInContext(fs.readFileSync(path.join(projectRoot, file), 'utf8'), sandbox, { filename: file });
  }
  const model3 = window.PlacarModel3;
  model3.mount({ appendChild() {}, style: {}, hidden: true });
  return model3;
}

// Carrega model3Clock e displayClockSeconds do common.js
function loadCommonClock() {
  const sandbox = { window: {}, Math, Number, String, Object, Array, Date };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(projectRoot, 'public/js/common.js'), 'utf8'), sandbox);
  return sandbox.window.Placar;
}

test('parseClockReading: não infla minutos e extrai tempo anunciado corretamente', () => {
  // Leitura com placa de acréscimo (+9) não deve somar 99 minutos
  const r90plus9 = parseClockReading('90 + 9', 'minutes');
  assert.equal(r90plus9.seconds, 5400, '90 + 9 deve manter 5400s (90:00)');
  assert.equal(r90plus9.baseMinutes, 90);
  assert.equal(r90plus9.stoppageSeconds, 0, 'stoppageSeconds decorridos começa em 0');
  assert.equal(r90plus9.announcedStoppageMinutes, 9, 'announcedStoppageMinutes deve ser 9');

  const r45plus3 = parseClockReading('45 + 3', 'minutes');
  assert.equal(r45plus3.seconds, 2700, '45 + 3 deve manter 2700s (45:00)');
  assert.equal(r45plus3.announcedStoppageMinutes, 3);

  const r90Board = parseClockReading('90:00 + 5');
  assert.equal(r90Board.seconds, 5400);
  assert.equal(r90Board.announcedStoppageMinutes, 5);

  const rLiveStoppage = parseClockReading('90:00 + 01:12');
  assert.equal(rLiveStoppage.seconds, 5400 + 72);
  assert.equal(rLiveStoppage.stoppageSeconds, 72);
});

test('model3Clock: congela o relógio regulamentar e calcula tempo corrido do acréscimo', () => {
  const common = loadCommonClock();
  const { model3Clock } = common;

  // 1º Tempo aos 44:59 -> normal
  const t1Before = model3Clock({ period: 'FIRST_HALF', clock: { seconds: 2699, running: false, mode: 'countup', displayMode: 'continuous' } });
  assert.equal(t1Before.clock, '44:59');
  assert.equal(t1Before.stoppage.active, false);

  // 1º Tempo aos 45:00 -> acréscimo ativo a 00:00
  const t1At = model3Clock({ period: 'FIRST_HALF', clock: { seconds: 2700, running: false, mode: 'countup', displayMode: 'continuous' } });
  assert.equal(t1At.clock, '45:00');
  assert.equal(t1At.stoppage.active, true);
  assert.equal(t1At.stoppage.elapsed, '00:00');

  // 1º Tempo aos 45:12 -> acréscimo ativo a 00:12
  const t1Past = model3Clock({ period: 'FIRST_HALF', clock: { seconds: 2712, running: false, mode: 'countup', displayMode: 'continuous' } });
  assert.equal(t1Past.clock, '45:00');
  assert.equal(t1Past.stoppage.active, true);
  assert.equal(t1Past.stoppage.elapsed, '00:12');

  // 2º Tempo aos 90:15 no modo contínuo -> relógio 90:00 e acréscimo 00:15
  const t2Cont = model3Clock({ period: 'SECOND_HALF', clock: { seconds: 5415, running: false, mode: 'countup', displayMode: 'continuous' } });
  assert.equal(t2Cont.clock, '90:00');
  assert.equal(t2Cont.stoppage.active, true);
  assert.equal(t2Cont.stoppage.elapsed, '00:15');

  // 2º Tempo aos 90:15 no modo por período -> relógio 45:00 e acréscimo 00:15
  const t2Period = model3Clock({ period: 'SECOND_HALF', clock: { seconds: 5415, running: false, mode: 'countup', displayMode: 'period' } });
  assert.equal(t2Period.clock, '45:00');
  assert.equal(t2Period.stoppage.active, true);
  assert.equal(t2Period.stoppage.elapsed, '00:15');
});

test('overlay-model3: abre barra de acréscimo de imediato aos 45:00 com (+ 00:00) e depois insere o número (+5 00:00)', async () => {
  const model3 = loadModel3();
  const baseTeam = { abbr: 'FLU', name: 'FLUMINENSE', crest: '', score: 1, redCards: 0, colors: { light: '#ffffff', dark: '#006633', strip: '#990000', shine: '#ffffff' } };
  const base = {
    home: { ...baseTeam },
    away: { ...baseTeam, abbr: 'SAN', name: 'SANTOS' },
    period: '2T',
    clock: '45:00',
    added: 0,
    stoppage: { active: true, elapsed: '00:00' },
    competition: 'Brasileirão',
    penalties: { home: [], away: [], homeTotal: 0, awayTotal: 0 }
  };

  model3.render(base, {});
  model3.show();
  await wait(60);

  // Aguarda a entrada terminar
  for (let i = 0; i < 40; i++) {
    if (!model3.debug().playing) break;
    await wait(10);
  }

  // A barra de acréscimo deve ter entrado de imediato (steady === 'acrescimo') mesmo com added = 0
  assert.equal(model3.debug().steady, 'acrescimo', 'A barra de acréscimo entra de imediato');

  // Agora o Flashscore / operador informa que são +5 de acréscimo
  model3.render({
    ...base,
    added: 5,
    stoppage: { active: true, elapsed: '00:12' }
  }, {});

  // Não deve reiniciar a animação de entrada nem sair; fica no estado estável 'acrescimo'
  assert.equal(model3.debug().playing, null, 'Não dispara nova animação ao atualizar os minutos de acréscimo');
  assert.equal(model3.debug().steady, 'acrescimo');
});
