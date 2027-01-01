'use strict';
/**
 * Dependency audit gate.
 *
 * Audits every dependency in the lock file, development tools included, and decides whether the
 * branch may merge:
 *   - FAIL  a high or critical advisory in the shipped (production) dependencies
 *   - FAIL  an advisory at or above --fail-level (default: moderate) that the base branch does not
 *           have, in production or development dependencies: the branch is introducing it
 *   - WARN  every other advisory (already on the base branch, or below the fail level)
 *
 * Usage: node audit-gate.js --dir <package dir> [--base-ref origin/main] [--fail-level moderate]
 * Without --base-ref every advisory counts as existing, so only the production rule can fail.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };

/** Flattens `npm audit --json` output to one entry per advisory (deduplicated by advisory id). */
function advisories(report) {
  if (!report || typeof report !== 'object' || report.error) {
    const detail = report && report.error ? `${report.error.code || ''} ${report.error.summary || ''}`.trim() : 'unexpected output';
    throw new Error(`npm audit did not produce a report: ${detail}`);
  }
  const found = new Map();
  for (const [name, vuln] of Object.entries(report.vulnerabilities || {})) {
    for (const via of vuln.via || []) {
      if (typeof via !== 'object' || via.source === undefined) continue; // transitive pointer, not an advisory
      const id = String(via.source);
      const current = found.get(id);
      if (current) {
        if (!current.packages.includes(name)) current.packages.push(name);
      } else {
        found.set(id, { id, title: via.title || id, url: via.url || '', severity: via.severity || 'low', module: via.name || name, packages: [name] });
      }
    }
  }
  return [...found.values()];
}

/** Decides the outcome from the advisories of the whole tree, of production only, and of the base. */
function gate({ all, prod, base, failLevel = 'moderate' }) {
  const prodIds = new Set(prod.map(a => a.id));
  const baseIds = base ? new Set(base.map(a => a.id)) : null;
  const failRank = RANK[failLevel];
  const failures = [];
  const warnings = [];
  for (const a of all) {
    const scope = prodIds.has(a.id) ? 'production' : 'development';
    const item = { ...a, scope };
    const isNew = baseIds ? !baseIds.has(a.id) : false;
    if (scope === 'production' && RANK[a.severity] >= RANK.high) {
      failures.push({ ...item, reason: 'high or critical vulnerability in a shipped dependency' });
    } else if (isNew && RANK[a.severity] >= failRank) {
      failures.push({ ...item, reason: 'introduced by this branch' });
    } else {
      warnings.push({ ...item, reason: !baseIds ? 'existing finding (no base branch to compare with)' : !isNew ? 'already on the base branch' : 'below the failing severity' });
    }
  }
  const order = (x, y) => RANK[y.severity] - RANK[x.severity] || x.module.localeCompare(y.module);
  return { failures: failures.sort(order), warnings: warnings.sort(order) };
}

function runAudit(dir, omitDev) {
  const args = ['audit', '--package-lock-only', '--json'];
  if (omitDev) args.push('--omit=dev');
  const result = spawnSync('npm', args, { cwd: dir, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error(`npm audit returned output that is not JSON (exit ${result.status}): ${(result.stderr || result.stdout || '').slice(0, 300)}`);
  }
  return advisories(report);
}

/** Copies package.json and package-lock.json of a git ref into a temp folder and audits that. */
function auditRef(ref, dir) {
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' }).trim();
  const rel = path.relative(top, path.resolve(dir)).split(path.sep).join('/');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-base-'));
  try {
    for (const file of ['package.json', 'package-lock.json']) {
      const content = execFileSync('git', ['show', `${ref}:${rel ? rel + '/' : ''}${file}`], { cwd: top, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      fs.writeFileSync(path.join(tmp, file), content);
    }
    return runAudit(tmp, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function annotate(level, a, text) {
  const title = `${a.module} (${a.severity}, ${a.scope})`.replace(/[,:]/g, ' ');
  return `::${level} title=${title}::${text}`.replace(/\r?\n/g, ' ');
}

function summarize(result, mode) {
  const row = a => `| ${a.severity} | ${a.module} | ${a.scope} | ${a.url ? `[${a.title.replace(/\|/g, '/')}](${a.url})` : a.title.replace(/\|/g, '/')} | ${a.reason} |`;
  const lines = ['## Dependency audit', '', `Mode: ${mode}. Development tools are included.`, ''];
  if (!result.failures.length && !result.warnings.length) {
    lines.push('No known vulnerabilities.');
  } else {
    lines.push('| Severity | Package | Scope | Advisory | Why |', '| --- | --- | --- | --- | --- |');
    for (const a of [...result.failures, ...result.warnings]) lines.push(row(a));
    lines.push('', `**${result.failures.length}** blocking, **${result.warnings.length}** warning.`);
  }
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const opts = { dir: '.', baseRef: '', failLevel: 'moderate' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--dir') opts.dir = argv[++i];
    else if (key === '--base-ref') opts.baseRef = argv[++i];
    else if (key === '--fail-level') opts.failLevel = argv[++i];
    else throw new Error(`Unknown argument ${key}`);
  }
  if (!(opts.failLevel in RANK)) throw new Error(`Unknown fail level ${opts.failLevel}`);
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const all = runAudit(opts.dir, false);
  const prod = runAudit(opts.dir, true);
  const base = opts.baseRef ? auditRef(opts.baseRef, opts.dir) : null;
  const result = gate({ all, prod, base, failLevel: opts.failLevel });
  for (const a of result.failures) console.log(annotate('error', a, `${a.title} - ${a.reason}. ${a.url}`));
  for (const a of result.warnings) console.log(annotate('warning', a, `${a.title} - ${a.reason}. ${a.url}`));
  const mode = base ? `compared with ${opts.baseRef}` : 'absolute (no base branch to compare with)';
  const summary = summarize(result, mode);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (result.failures.length) {
    console.error(`Audit failed: ${result.failures.length} advisory(ies) block this branch.`);
    process.exit(1);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}

module.exports = { RANK, advisories, gate, summarize, parseArgs };
