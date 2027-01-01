'use strict';
/**
 * Turns `eslint -f json` output into GitHub annotations and a job summary, so warnings are visible
 * on the run page and the pull request without opening the log. Exits 1 when there are errors.
 *
 * Usage: node lint-report.js <eslint-json-file> [repo root for relative paths]
 */
const fs = require('fs');
const path = require('path');

const MAX_ANNOTATIONS = 10; // GitHub shows at most 10 warning annotations per step

function report(results, root) {
  const messages = [];
  for (const file of results) {
    for (const m of file.messages) {
      messages.push({ file: path.relative(root, file.filePath).split(path.sep).join('/'), line: m.line || 1, rule: m.ruleId || 'parse', severity: m.severity, text: m.message });
    }
  }
  const errors = messages.filter(m => m.severity === 2);
  const warnings = messages.filter(m => m.severity === 1);
  const perRule = new Map();
  for (const m of messages) {
    const key = `${m.severity === 2 ? 'error' : 'warning'}|${m.rule}`;
    perRule.set(key, (perRule.get(key) || 0) + 1);
  }
  const annotations = [
    ...errors.map(m => ann('error', m)),
    ...warnings.slice(0, MAX_ANNOTATIONS).map(m => ann('warning', m))
  ];
  const lines = ['## Lint', '', `**${errors.length}** errors, **${warnings.length}** warnings.`, ''];
  if (perRule.size) {
    lines.push('| Level | Rule | Count |', '| --- | --- | --- |');
    for (const [key, count] of [...perRule].sort((a, b) => b[1] - a[1])) {
      const [level, rule] = key.split('|');
      lines.push(`| ${level} | \`${rule}\` | ${count} |`);
    }
  }
  return { errors: errors.length, warnings: warnings.length, annotations, summary: lines.join('\n') + '\n' };
}

function ann(level, m) {
  const text = `${m.text} (${m.rule})`.replace(/\r?\n/g, ' ');
  return `::${level} file=${m.file},line=${m.line},title=${m.rule}::${text}`;
}

if (require.main === module) {
  const [file, root = process.cwd()] = process.argv.slice(2);
  const result = report(JSON.parse(fs.readFileSync(file, 'utf8')), root);
  result.annotations.forEach(a => console.log(a));
  console.log(result.summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.summary + '\n');
  process.exit(result.errors ? 1 : 0);
}

module.exports = { report };
