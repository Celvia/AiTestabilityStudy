#!/usr/bin/env node
'use strict';
// Shows the study dataset as it is on disk: every config.<project>.json with a runs/<project>/candidates.json.
//
// usage:
//   node dataset.js           one row per project + total
//   node dataset.js --list    also every selected function (project, file:line, name, human CTS)
//
// Projects dropped after selection (runs/_dropped/) have no config, so they are not counted.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const LOW_CTS = 0.7292; // bottom 20% of CTS in the original study ("low testability")
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const rows = [];
const all = [];
for (const cfgFile of fs.readdirSync('.').filter((f) => /^config\..+\.json$/.test(f)).sort()) {
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  const candFile = path.join(cfg.runDir || path.join('runs', cfg.name), 'candidates.json');
  if (!fs.existsSync(candFile)) continue; // screened but not selected (yet)
  const cands = JSON.parse(fs.readFileSync(candFile, 'utf8'));
  if (!cands.length) continue;

  const head = spawnSync('git', ['-C', cfg.repoDir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  const cts = cands.map((c) => c.human.cts);
  const ts = cands.filter((c) => /\.(ts|tsx|mts|cts)$/.test(c.file)).length;
  rows.push({
    project: cfg.name,
    functions: cands.length,
    JS: cands.length - ts,
    TS: ts,
    medianCTS: +median(cts).toFixed(3),
    lowCTS: cts.filter((v) => v < LOW_CTS).length,
    commit: head.status === 0 ? head.stdout.trim() : '(not cloned)',
    compileCheck: cfg.compileCommand ? 'yes' : 'no',
  });
  for (const c of cands) all.push({ project: cfg.name, where: `${c.file}:${c.line}`, name: c.name, cts: +c.human.cts.toFixed(3) });
}

rows.sort((a, b) => b.functions - a.functions);
const n = all.length;
const allCts = all.map((r) => r.cts);
rows.push({
  project: 'TOTAL',
  functions: n,
  JS: rows.reduce((s, r) => s + r.JS, 0),
  TS: rows.reduce((s, r) => s + r.TS, 0),
  medianCTS: n ? +median(allCts).toFixed(3) : null,
  lowCTS: allCts.filter((v) => v < LOW_CTS).length,
  commit: '',
  compileCheck: '',
});
console.table(rows);
if (n) {
  const top = rows[0];
  console.log(`${rows.length - 1} projects, ${n} functions. Largest: ${top.project} (${top.functions}, ${Math.round((100 * top.functions) / n)}% of the data).`);
}
if (process.argv.includes('--list')) console.table(all);