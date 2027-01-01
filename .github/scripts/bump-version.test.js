'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { bump, isBumped, isNewer, nextPatch, addHistoryEntry } = require('./bump-version');

function makeExtension(version, eol = '\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bump-'));
  const [major, minor, patch] = version.split('.');
  fs.writeFileSync(path.join(dir, 'vss-extension.json'), `{\n  "id": "x",\n  "version": "${version}"\n}\n`);
  fs.writeFileSync(path.join(dir, 'task.json'), `{\n  "version": {\n    "Major": ${major},\n    "Minor": ${minor},\n    "Patch": ${patch}\n  }\n}\n`);
  fs.writeFileSync(path.join(dir, 'package.json'), `{\n  "name": "x",\n  "version": "${version}"\n}\n`);
  fs.writeFileSync(path.join(dir, 'package-lock.json'),
    `{\n  "name": "x",\n  "version": "${version}",\n  "packages": {\n    "": {\n      "name": "x",\n      "version": "${version}"\n    },\n    "node_modules/dep": {\n      "version": "7.29.20"\n    }\n  }\n}\n`);
  const history = path.join(dir, 'version-history.md');
  fs.writeFileSync(history, `# Version History${eol}${eol}## v${version}${eol}**Date:** 2026-01-01${eol}${eol}### Changes${eol}- Old${eol}`);
  return { dir, history };
}
const json = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

test('version helpers', () => {
  assert.strictEqual(nextPatch('2.0.1'), '2.0.2');
  assert.strictEqual(nextPatch('2.9.4'), '2.9.5');
  assert.strictEqual(nextPatch('2.0.9'), '2.0.10');
  assert.ok(isNewer('2.1.0', '2.0.9'));
  assert.ok(!isNewer('2.0.1', '2.0.1'));
  assert.ok(!isNewer('1.9.9', '2.0.0'));
});

test('bumps every version file to the next patch of the base version', () => {
  const { dir, history } = makeExtension('2.0.1');
  const result = bump({ dir, baseVersion: '2.0.1', history, notes: ['Updated a from 1 to 2'], date: '2027-01-02' });
  assert.deepStrictEqual(result, { changed: true, current: '2.0.1', next: '2.0.2' });
  assert.strictEqual(json(dir, 'vss-extension.json').version, '2.0.2');
  assert.deepStrictEqual(json(dir, 'task.json').version, { Major: 2, Minor: 0, Patch: 2 });
  assert.strictEqual(json(dir, 'package.json').version, '2.0.2');
  const lock = json(dir, 'package-lock.json');
  assert.strictEqual(lock.version, '2.0.2');
  assert.strictEqual(lock.packages[''].version, '2.0.2');
  assert.strictEqual(lock.packages['node_modules/dep'].version, '7.29.20'); // dependencies untouched
});

test('adds the history entry above the newest one', () => {
  const { dir, history } = makeExtension('2.0.1');
  bump({ dir, baseVersion: '2.0.1', history, notes: ['Updated a from 1 to 2', 'Updated b from 3 to 4'], date: '2027-01-02' });
  const text = fs.readFileSync(history, 'utf8');
  assert.match(text, /# Version History\n\n## v2\.0\.2\n\*\*Date:\*\* 2027-01-02\n\n### Changes\n- Updated a from 1 to 2\n- Updated b from 3 to 4\n\n## v2\.0\.1/);
});

test('is idempotent: running again, or a person having bumped already, changes nothing', () => {
  const { dir, history } = makeExtension('2.0.1');
  bump({ dir, baseVersion: '2.0.1', history, notes: ['x'] });
  const before = fs.readFileSync(history, 'utf8');
  const again = bump({ dir, baseVersion: '2.0.1', history, notes: ['x'] });
  assert.strictEqual(again.changed, false);
  assert.strictEqual(fs.readFileSync(history, 'utf8'), before);

  const manual = makeExtension('2.5.0');
  const res = bump({ dir: manual.dir, baseVersion: '2.0.1', history: manual.history });
  assert.strictEqual(res.changed, false);
  assert.strictEqual(json(manual.dir, 'vss-extension.json').version, '2.5.0');
});

test('bumps relative to the base version even when the branch version is behind', () => {
  const { dir } = makeExtension('2.0.1');
  const result = bump({ dir, baseVersion: '2.3.0' });
  assert.strictEqual(result.next, '2.3.1');
});

test('keeps CRLF line endings in the history file', () => {
  const text = '# Version History\r\n\r\n## v2.0.1\r\n- Old\r\n';
  const updated = addHistoryEntry(text, '2.0.2', ['New'], '2027-01-02');
  assert.ok(updated.includes('## v2.0.2\r\n'));
  assert.ok(!/[^\r]\n/.test(updated));
});

test('falls back to a default note', () => {
  const updated = addHistoryEntry('# Version History\n\n## v2.0.1\n', '2.0.2', [], '2027-01-02');
  assert.ok(updated.includes('- Automated update'));
});

test('rejects an invalid base version', () => {
  const { dir } = makeExtension('2.0.1');
  assert.throws(() => bump({ dir, baseVersion: 'abc' }), /Invalid base version/);
});

test('isBumped compares the branch version with the base version', () => {
  const { dir } = makeExtension('2.0.1');
  assert.strictEqual(isBumped({ dir, baseVersion: '2.0.1' }).ok, false);
  assert.strictEqual(isBumped({ dir, baseVersion: '2.0.0' }).ok, true);
  assert.strictEqual(isBumped({ dir, baseVersion: '2.1.0' }).ok, false);
});
