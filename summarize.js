'use strict';
// One table over all projects, for the milestone report.
// usage: node summarize.js [--ids pilot.json] [--mock]
const fs = require('fs');
const path = require('path');
const G = require('./lib/gen');

const argv = process.argv.slice(2);
const mock = argv.includes('--mock');
const idsIdx = argv.indexOf('--ids');
const ids = idsIdx >= 0 ? new Set(JSON.parse(fs.readFileSync(argv[idsIdx + 1], 'utf8')).map((x) => x.id)) : null;
const sub = mock ? 'generation_mock' : 'generation';
const runs = path.join(__dirname, 'runs');

const rows = [];
const all = [];
for (const d of fs.readdirSync(runs)) {
  const checks = G.readJsonl(path.join(runs, d, sub, 'checks.jsonl')).filter((x) => !ids || ids.has(x.id));
  if (!checks.length) continue;
  all.push(...checks);
  rows.push(row(d, checks));
}
if (!rows.length) { console.log('No checks.jsonl found yet.'); process.exit(0); }
rows.push(row('TOTAL', all));
console.table(rows);

function row(name, xs) {
  const n = xs.length;
  const pct = (k) => `${k} (${((100 * k) / n).toFixed(0)}%)`;
  const sims = xs.filter((x) => x.similarity !== null).map((x) => x.similarity).sort((a, b) => a - b);
  return {
    project: name,
    answers: n,
    functions: new Set(xs.map((x) => x.id)).size,
    parses: pct(xs.filter((x) => x.parses).length),
    compileFail: xs.filter((x) => x.compiles === false).length,
    testsPass: pct(xs.filter((x) => x.testsPass).length),
    compileOnly: xs.filter((x) => x.compiles === false && x.testsPass).length,
    correct: pct(xs.filter((x) => x.correct).length),
    identical: xs.filter((x) => x.identical).length,
    'sim>=0.9': xs.filter((x) => x.similarity >= 0.9).length,
    medianSim: sims.length ? sims[Math.floor(sims.length / 2)] : null,
  };
}
