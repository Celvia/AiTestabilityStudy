'use strict';
// Picks the pilot functions: a fixed number per project, spread over each project's CTS range.
// usage: node pick_pilot.js [total=10] [out=pilot.json]
// Within a project the functions are sorted by the developer version's CTS and taken at evenly spaced
// positions (e.g. 2 functions -> 1/4 and 3/4 of the way), so the pilot covers low and high testability.
// No randomness: the same candidates always give the same pilot.
const fs = require('fs');
const path = require('path');

const total = Number(process.argv[2] || 10);
const out = process.argv[3] || 'pilot.json';
const runs = path.join(__dirname, 'runs');
const projects = fs.readdirSync(runs)
  .filter((d) => d !== '_dropped' && fs.existsSync(path.join(runs, d, 'candidates.json')))
  .map((d) => ({ name: d, cands: JSON.parse(fs.readFileSync(path.join(runs, d, 'candidates.json'), 'utf8')) }))
  .sort((a, b) => b.cands.length - a.cands.length);

// One per project first, then the rest to the projects with the most functions.
const quota = new Map(projects.map((p) => [p.name, 0]));
for (let k = 0; k < total; k++) {
  const p = projects[k % projects.length];
  if (quota.get(p.name) < p.cands.length) quota.set(p.name, quota.get(p.name) + 1);
}

const pilot = [];
for (const p of projects) {
  const q = quota.get(p.name);
  const sorted = [...p.cands].sort((a, b) => a.human.cts - b.human.cts);
  for (let j = 0; j < q; j++) {
    const c = sorted[Math.floor(((j + 0.5) / q) * sorted.length)];
    pilot.push({ repo: p.name, id: c.id, cts: c.human.cts, context: c.context.level, sloc: c.metrics.sloc });
  }
}
fs.writeFileSync(out, JSON.stringify(pilot, null, 2) + '\n');
console.table(pilot);
console.log(`Wrote ${pilot.length} functions to ${out}`);
