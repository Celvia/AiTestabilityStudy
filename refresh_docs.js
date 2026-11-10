#!/usr/bin/env node
// Re-reads the doc comment of every function already in runs/<project>/candidates.json,
// using the fixed docComment() in lib/common.js (multi-line `//` comments are now kept whole).
// Changes only the `doc` field. Does not run tests, coverage or the CTS analyzer.
//
// Usage: node refresh_docs.js config.<owner>__<name>.json
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');

const cfg = C.loadConfig(process.argv[2]);
const outFile = path.join(cfg.runDir, 'candidates.json');
const cands = JSON.parse(fs.readFileSync(outFile, 'utf8'));

let changed = 0;
const cache = {};
for (const cand of cands) {
  const abs = path.join(cfg.repoDir, cand.file);
  const src = fs.readFileSync(abs, 'utf8');
  if (C.sha1(src) !== cand.fileHash) throw new Error(`${cand.file} is not the version that was selected (wrong commit?)`);
  cache[cand.file] = cache[cand.file] || C.listFunctions(src, cand.file).fns;
  const fn = cache[cand.file].find((f) => f.fnStart === cand.fnStart && f.name === cand.name);
  if (!fn) throw new Error(`cannot find ${cand.name} in ${cand.file}`);
  if (!fn.doc) throw new Error(`${cand.name}: no doc comment found (should not happen)`);
  if (fn.doc !== cand.doc) {
    changed++;
    console.log(`\n${cand.file}:${cand.line} ${cand.name}\n  before: ${JSON.stringify(cand.doc)}\n  after:  ${JSON.stringify(fn.doc)}`);
    cand.doc = fn.doc;
  }
}
fs.writeFileSync(outFile, JSON.stringify(cands, null, 1));
console.log(`\n${path.basename(cfg.runDir)}: ${changed} of ${cands.length} doc comments updated`);