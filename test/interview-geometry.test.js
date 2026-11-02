'use strict';

// GC de entrevista: o centro do escudo fica na ponta esquerda das barras (nome e função), sem sobrar barra
// por baixo do escudo; o texto continua no mesmo lugar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'overlay.css'), 'utf8');
const rule = selector => {
  const start = css.indexOf(`${selector}{`);
  assert.ok(start >= 0, selector);
  const body = css.slice(start + selector.length + 1, css.indexOf('}', start));
  const px = name => Number((body.split(';').find(item => item.startsWith(`${name}:`)) || '').slice(name.length + 1).replace('px', ''));
  return { left: px("left"), padding: px("padding-left") };
};

test('GC de entrevista: centro do escudo na ponta das barras; texto no mesmo lugar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tv-texts.js'), 'utf8');
  const size = Number(src.match(/const INTERVIEW_CREST = (\d+);/)[1]);
  const crest = rule('.tvt-crest.is-interview');
  const name = rule('.tvt-name.is-interview');
  const line = rule('.tvt-line.is-interview');
  assert.equal(name.left, crest.left + size / 2);
  assert.equal(line.left, crest.left + size / 2);
  assert.equal(name.left + name.padding, 298, 'nome no mesmo lugar');
  assert.equal(line.left + line.padding, 298, 'função no mesmo lugar');
});
