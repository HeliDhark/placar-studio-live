const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const css = name => fs.readFileSync(path.join(__dirname, '..', 'public', 'css', `${name}.css`), 'utf8');
const rule = (source, selector) => {
  const start = source.indexOf(`${selector}{`);
  assert.ok(start >= 0, `regra ${selector} não encontrada`);
  return source.slice(start, source.indexOf('}', start + 1) + 1);
};

test('tokens: azul, cinzas neutros e Segoe UI', () => {
  const root = rule(css('control-base'), ':root');
  for (const token of ['--primary:#4c8dff', '--secondary:#4c8dff', '--bg:#0f1115', '--surface:#171a20', '--surface-2:#1e222a', '--surface-3:#272c35', '--text:#e9ecf1', '--muted:#98a0ad', '--line:#262b33', "--panel-font:'Segoe UI'", '--radius:10px']) {
    assert.ok(root.includes(token), `:root sem ${token}`);
  }
});

test('base: sem degradê no fundo e sem Anton no painel', () => {
  const base = css('control-base');
  assert.ok(!rule(base, 'body').includes('gradient('));
  assert.ok(!base.includes('Anton'));
});

test('forma: raios e alturas', () => {
  const base = css('control-base');
  const card = rule(base, '.card');
  assert.ok(card.includes('border-radius:var(--radius)') && card.includes('padding:18px'));
  assert.ok(!card.includes('gradient(') && !card.includes('box-shadow:0 16px'));
  const button = rule(base, '.button');
  assert.ok(button.includes('min-height:36px') && button.includes('border-radius:8px'));
  assert.ok(rule(base, '}input,select,textarea').includes('min-height:38px'));
  assert.ok(rule(base, '.topbar').includes('height:64px'));
});

test('nenhuma folha do painel usa Anton nem #e33b2f fixo', () => {
  for (const name of ['control-base', 'live', 'scenes', 'prepare', 'catalog']) {
    const source = css(name);
    assert.ok(!source.includes('Anton'), `${name} usa Anton`);
    assert.ok(!/#e33b2f|#e43d31|#b82825/i.test(source), `${name} com vermelho fixo de destaque`);
    assert.ok(!/font:\s*(\d+px[^;}]*)var\(--panel-font\)/.test(source), `${name}: fonte do painel sem peso explícito`);
  }
});
