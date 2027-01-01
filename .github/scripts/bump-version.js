// Bumps the patch version of an extension relative to the version on the base branch and,
// optionally, adds a matching entry to the version history.
//
// Usage:
//   node bump-version.js --dir <extensionDir> --base-ref <ref> [--history <file>] [--note "text"]...
//   node bump-version.js --dir <extensionDir> --base-ref <ref> --check    (only verifies, changes nothing)
//
// The bump is idempotent: when the working tree already holds a version newer than the base
// branch (a person bumped it, or this script ran before), nothing is changed.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const parse = v => v.split('.').map(Number);

function isNewer(a, b) {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

function nextPatch(version) {
  const [major, minor, patch] = parse(version);
  return `${major}.${minor}.${patch + 1}`;
}

function historyEntry(version, notes, date) {
  const lines = notes.length ? notes : ['Automated update'];
  return `## v${version}\n**Date:** ${date}\n\n### Changes\n${lines.map(n => `- ${n}`).join('\n')}\n\n`;
}

// Inserts the entry above the newest existing "## v..." heading, keeping the file's line endings.
function addHistoryEntry(text, version, notes, date) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized.includes(`## v${version}\n`)) return text;
  const entry = historyEntry(version, notes, date);
  const match = normalized.match(/^## v\d/m);
  const updated = match
    ? normalized.slice(0, match.index) + entry + normalized.slice(match.index)
    : `${normalized.trimEnd()}\n\n${entry}`;
  return updated.replace(/\n/g, eol);
}

function bump({ dir, baseVersion, history, notes = [], date = new Date().toISOString().slice(0, 10) }) {
  const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
  const write = (f, c) => fs.writeFileSync(path.join(dir, f), c);

  const current = JSON.parse(read('vss-extension.json')).version;
  if (!/^\d+\.\d+\.\d+$/.test(baseVersion)) throw new Error(`Invalid base version: ${baseVersion}`);
  if (isNewer(current, baseVersion)) {
    return { changed: false, current, next: current };
  }

  const next = nextPatch(baseVersion);
  const [major, minor, patch] = parse(next);

  write('vss-extension.json', read('vss-extension.json').replace(/("version":\s*")[^"]+(")/, `$1${next}$2`));
  write('task.json', read('task.json')
    .replace(/("Major":\s*)\d+/, `$1${major}`)
    .replace(/("Minor":\s*)\d+/, `$1${minor}`)
    .replace(/("Patch":\s*)\d+/, `$1${patch}`));
  // package.json and the two root entries of package-lock.json always track the extension version
  write('package.json', read('package.json').replace(/("version":\s*")[^"]+(")/, `$1${next}$2`));
  if (fs.existsSync(path.join(dir, 'package-lock.json'))) {
    let n = 0;
    write('package-lock.json', read('package-lock.json').replace(/("version":\s*")[^"]+(")/g, (m, a, b) => (n++ < 2 ? `${a}${next}${b}` : m)));
  }
  if (history) {
    fs.writeFileSync(history, addHistoryEntry(fs.readFileSync(history, 'utf8'), next, notes, date));
  }
  return { changed: true, current, next };
}

function isBumped({ dir, baseVersion }) {
  const current = JSON.parse(fs.readFileSync(path.join(dir, 'vss-extension.json'), 'utf8')).version;
  return { ok: isNewer(current, baseVersion), current };
}

function readArgs(argv) {
  const args = { notes: [] };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--check') { args.check = true; continue; }
    const value = argv[++i];
    if (value === undefined) throw new Error(`Missing value for ${key}`);
    if (key === '--dir') args.dir = value;
    else if (key === '--base-ref') args.baseRef = value;
    else if (key === '--base-version') args.baseVersion = value;
    else if (key === '--history') args.history = value;
    else if (key === '--note') args.notes.push(value);
    else throw new Error(`Unknown argument: ${key}`);
  }
  return args;
}

function main() {
  const args = readArgs(process.argv.slice(2));
  if (!args.dir || (!args.baseRef && !args.baseVersion)) {
    console.error('Usage: node bump-version.js --dir <extensionDir> (--base-ref <ref> | --base-version <x.y.z>) [--history <file>] [--note <text>]...');
    process.exit(1);
  }
  const baseVersion = args.baseVersion ||
    JSON.parse(execFileSync('git', ['show', `${args.baseRef}:${args.dir.replace(/\\/g, '/')}/vss-extension.json`], { encoding: 'utf8' })).version;
  if (args.check) {
    const { ok, current } = isBumped({ dir: args.dir, baseVersion });
    if (!ok) {
      console.error(`Version ${current} is not newer than ${baseVersion} on the base branch. Bump the version in vss-extension.json, task.json, package.json and package-lock.json, and add an entry to the version history.`);
      process.exit(1);
    }
    console.log(`Version ${current} is newer than ${baseVersion} - OK.`);
    return;
  }
  const result = bump({ dir: args.dir, baseVersion, history: args.history, notes: args.notes });
  console.log(result.changed
    ? `Bumped ${args.dir} from ${baseVersion} to ${result.next}`
    : `Version ${result.current} is already newer than ${baseVersion} - nothing to bump.`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${result.changed}\nversion=${result.next}\n`);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { bump, isBumped, isNewer, nextPatch, addHistoryEntry, historyEntry };
