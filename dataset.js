#!/usr/bin/env node
'use strict';
// Shows the study dataset as it is on disk: every config.<project>.json with a runs/<project>/candidates.json.
// Nothing is typed in by hand, so the numbers always match the files.
//
// usage:
//   node dataset.js           one row per project + total
//   node dataset.js --list    also every selected function (project, file:line, name, human CTS)
//   node dataset.js --stages  also the filter counts per project 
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
const stages = [];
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
  const repFile = path.join(path.dirname(candFile), 'selection_report.json');
  if (fs.existsSync(repFile)) {
    const rep = JSON.parse(fs.readFileSync(repFile, 'utf8'));
    if (rep.stages) stages.push({ project: cfg.name.split('__').pop(), n: cands.length, s: rep.stages });
  }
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
if (process.argv.includes('--stages') && stages.length) {
  // Filter counts per project (one row per project, one column per stage), in the same style as the table above.
  const HEAD = ['1 block body', '2 named', '3 ≥5 lines', '4 post-cutoff', '5 no AI trace', '6 tested', '7 doc comment', '8 CTS'];
  stages.sort((a, b) => b.n - a.n);
  const keys = Object.keys(stages[0].s);
  const out = stages.map((p) => {
    const r = { project: p.project };
    keys.forEach((k, i) => { r[HEAD[i] || k] = p.s[k]; });
    return r;
  });
  const total = { project: 'TOTAL' };
  keys.forEach((k, i) => { total[HEAD[i] || k] = stages.reduce((sum, p) => sum + p.s[k], 0); });
  out.push(total);
  console.log('\nFilter counts per project (stage 8 = selected functions):');
  console.table(out);
}