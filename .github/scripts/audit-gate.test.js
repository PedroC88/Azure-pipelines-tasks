'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { advisories, gate, summarize, parseArgs } = require('./audit-gate');
const { report } = require('./lint-report');

const adv = (id, severity, module = 'pkg') => ({ id, title: `t${id}`, url: '', severity, module, packages: [module] });

test('advisories flattens via entries and ignores transitive pointers', () => {
  const found = advisories({
    vulnerabilities: {
      a: { via: [{ source: 1, name: 'a', severity: 'high', title: 'x', url: 'u' }] },
      b: { via: ['a', { source: 1, name: 'a', severity: 'high', title: 'x' }, { source: 2, name: 'b', severity: 'low', title: 'y' }] }
    }
  });
  assert.deepStrictEqual(found.map(a => a.id).sort(), ['1', '2']);
  assert.deepStrictEqual(found.find(a => a.id === '1').packages, ['a', 'b']);
});

test('advisories rejects npm error output', () => {
  assert.throws(() => advisories({ error: { code: 'ENOLOCK', summary: 'no lock' } }), /ENOLOCK no lock/);
  assert.throws(() => advisories(null), /unexpected output/);
});

test('clean tree passes', () => {
  const r = gate({ all: [], prod: [], base: [] });
  assert.strictEqual(r.failures.length, 0);
  assert.strictEqual(r.warnings.length, 0);
});

test('new moderate advisory in a dev tool fails', () => {
  const a = adv('1', 'moderate');
  const r = gate({ all: [a], prod: [], base: [] });
  assert.strictEqual(r.failures.length, 1);
  assert.strictEqual(r.failures[0].scope, 'development');
});

test('new low advisory only warns', () => {
  const a = adv('1', 'low');
  const r = gate({ all: [a], prod: [], base: [] });
  assert.strictEqual(r.failures.length, 0);
  assert.strictEqual(r.warnings.length, 1);
});

test('advisory already on the base branch only warns, even when high in dev', () => {
  const a = adv('1', 'critical');
  const r = gate({ all: [a], prod: [], base: [a] });
  assert.strictEqual(r.failures.length, 0);
  assert.strictEqual(r.warnings[0].reason, 'already on the base branch');
});

test('high advisory in production fails even when the base has it', () => {
  const a = adv('1', 'high');
  const r = gate({ all: [a], prod: [a], base: [a] });
  assert.strictEqual(r.failures.length, 1);
  assert.strictEqual(r.failures[0].scope, 'production');
});

test('without a base only production high fails', () => {
  const dev = adv('1', 'critical');
  const prodMod = adv('2', 'moderate');
  const r = gate({ all: [dev, prodMod], prod: [prodMod], base: null });
  assert.strictEqual(r.failures.length, 0);
  assert.strictEqual(r.warnings.length, 2);
});

test('fail level can be raised', () => {
  const a = adv('1', 'moderate');
  assert.strictEqual(gate({ all: [a], prod: [], base: [], failLevel: 'high' }).failures.length, 0);
});

test('summary lists findings and the counts', () => {
  const text = summarize(gate({ all: [adv('1', 'high')], prod: [], base: [] }), 'm');
  assert.match(text, /\| high \| pkg \| development/);
  assert.match(text, /\*\*1\*\* blocking/);
  assert.match(summarize({ failures: [], warnings: [] }, 'm'), /No known vulnerabilities/);
});

test('parseArgs validates', () => {
  assert.deepStrictEqual(parseArgs(['--dir', 'x', '--base-ref', 'origin/main']), { dir: 'x', baseRef: 'origin/main', failLevel: 'moderate' });
  assert.throws(() => parseArgs(['--fail-level', 'bad']), /Unknown fail level/);
  assert.throws(() => parseArgs(['--nope']), /Unknown argument/);
});

test('lint report annotates errors, caps warnings and counts per rule', () => {
  const root = path.resolve('/repo');
  const messages = Array.from({ length: 12 }, (_, i) => ({ ruleId: 'no-x', severity: 1, line: i + 1, message: 'bad' }));
  messages.push({ ruleId: 'no-y', severity: 2, line: 3, message: 'worse\nline' });
  const r = report([{ filePath: path.join(root, 'src', 'a.ts'), messages }], root);
  assert.strictEqual(r.errors, 1);
  assert.strictEqual(r.warnings, 12);
  assert.strictEqual(r.annotations.filter(a => a.startsWith('::warning')).length, 10);
  assert.ok(r.annotations.includes('::error file=src/a.ts,line=3,title=no-y::worse line (no-y)'));
  assert.match(r.summary, /\| warning \| `no-x` \| 12 \|/);
});
