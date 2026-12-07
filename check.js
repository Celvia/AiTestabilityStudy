'use strict';
// Step 3b: checks whether each AI-written body still works.
// For every answer in generations.jsonl: put the AI body into the original file, compile (if the project has a
// compile command), run the project's tests, record the result, save the changed file for CTS scoring,
// and put the original file back.
//
// usage: node check.js config.<owner>__<name>.json [options]
//   --ids <file>        only the functions listed in this file (e.g. pilot.json)
//   --mock              check the answers made by `generate.js --mock` (should all pass: tests the harness itself)
//   --skip-baseline     do not run the original test suite first
//   --score             also score each changed file with the CTS analyzer
//   --limit <n>         only the first n answers
//
// Output (next to generations.jsonl):
//   checks.jsonl              one line per answer (see README "Correctness check")
//   spliced/<id>__s<k>/<file> the file with the AI body, for CTS scoring
// Resumable: answers already in checks.jsonl are skipped.
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');
const G = require('./lib/gen');

function parseArgs(argv) {
  const a = { cfg: argv[0] };
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--ids') a.ids = argv[++i];
    else if (k === '--mock') a.mock = true;
    else if (k === '--skip-baseline') a.skipBaseline = true;
    else if (k === '--score') a.score = true;
    else if (k === '--limit') a.limit = Number(argv[++i]);
    else throw new Error(`Unknown option ${k}`);
  }
  if (!a.cfg) throw new Error('usage: node check.js config.<owner>__<name>.json [--ids pilot.json] [--mock] [--score]');
  return a;
}

// always put the original file back
// Before a file is changed, its original text is saved in .restore.json. If the script is stopped
// (Ctrl+C, crash, power cut), the next run puts the original back before doing anything else.
let restoreFile = null;
function saveForRestore(abs, disk) {
  fs.writeFileSync(restoreFile, JSON.stringify({ abs, disk }));
}
function restoreIfNeeded() {
  if (!restoreFile || !fs.existsSync(restoreFile)) return;
  const { abs, disk } = JSON.parse(fs.readFileSync(restoreFile, 'utf8'));
  fs.writeFileSync(abs, disk);
  fs.rmSync(restoreFile);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { restoreIfNeeded(); console.error(`\nStopped (${sig}); original file restored.`); process.exit(130); });
}

const tail = (s, n = 3000) => (s && s.length > n ? '...' + s.slice(-n) : s || '');

// Files in the project that git sees as changed (tracked files only).
// Some test suites write to their own fixture files and only put them back at the end, so a test run that is
// stopped or crashes can leave them changed, and then every later answer fails for a reason that has nothing to
// do with the AI (this happened with stylelint's syntax_error fixtures). Files already changed before the run
// (e.g. a package-lock.json from npm install) are left alone.
function changedFiles(cfg) {
  const r = C.git(cfg.repoDir, ['status', '--porcelain', '--untracked-files=no']);
  return r.out.split('\n').filter((l) => l.trim()).map((l) => l.slice(3).trim().replace(/^"|"$/g, ''));
}
let cleanAtStart = new Set();
// Puts back every tracked file a test run changed, except `keep` (the file holding the AI body, while it is in
// place). Returns the files it restored.
function restoreTestDamage(cfg, keep) {
  const extra = changedFiles(cfg).filter((f) => !cleanAtStart.has(f) && f !== keep);
  if (extra.length) C.git(cfg.repoDir, ['checkout', '--', ...extra]);
  return extra;
}

// Runs the test command; a failure is run once more, so one flaky failure does not count against the AI.
// `between` runs before the second try (used to undo files the first run changed).
function runTests(cfg, between) {
  const t0 = Date.now();
  let r = C.sh(cfg.testCommand, { cwd: cfg.repoDir, timeout: cfg.testTimeoutSec * 1000 });
  let runs = 1;
  if (r.code !== 0 && !r.timedOut) {
    if (between) between();
    const again = C.sh(cfg.testCommand, { cwd: cfg.repoDir, timeout: cfg.testTimeoutSec * 1000 });
    runs = 2;
    if (again.code === 0) r = again;
  }
  return { pass: r.code === 0, timedOut: !!r.timedOut, runs, ms: Date.now() - t0, out: r.out };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = C.loadConfig(args.cfg);
  const outDir = G.outDirOf(cfg, args.mock ? 'mock' : cfg.llm.provider);
  restoreFile = path.join(outDir, '.restore.json');
  restoreIfNeeded();

  const genFile = path.join(outDir, 'generations.jsonl');
  const checkFile = path.join(outDir, 'checks.jsonl');
  const cands = new Map(G.loadCandidates(cfg, args.ids).map((c) => [c.id, c]));
  const done = new Set(G.readJsonl(checkFile).map((x) => `${x.id}#${x.sample}`));
  let todo = G.readJsonl(genFile).filter((g) => cands.has(g.id) && !done.has(`${g.id}#${g.sample}`));
  if (args.limit) todo = todo.slice(0, args.limit);
  console.log(`${cfg.name}: ${todo.length} answers to check (${done.size} already checked) -> ${checkFile}`);
  if (!todo.length) return;

  const head = C.git(cfg.repoDir, ['rev-parse', 'HEAD']).out.trim();
  cleanAtStart = new Set(changedFiles(cfg));
  if (cleanAtStart.size) console.log(`Note: already changed before this run (left alone): ${[...cleanAtStart].join(', ')}`);
  // Every selected file must be unchanged before we start (also catches a wrong commit).
  for (const id of new Set(todo.map((g) => g.id))) G.readOriginal(cfg, cands.get(id));

  if (!args.skipBaseline) {
    process.stdout.write('Baseline: original tests ... ');
    const b = runTests(cfg);
    console.log(b.pass ? `pass (${(b.ms / 1000).toFixed(0)} s per run)` : 'FAIL');
    const reset = restoreTestDamage(cfg);
    if (reset.length) console.log(`  (the baseline run changed and was reset: ${reset.join(', ')})`);
    if (!b.pass) {
      console.error(tail(b.out, 2000));
      throw new Error('The original test suite fails, so a failure would say nothing about the AI code. Fix the setup first (see DATA_COLLECTION.md for this project).');
    }
  }

  let i = 0;
  for (const g of todo) {
    i++;
    const c = cands.get(g.id);
    const original = G.readOriginal(cfg, c);
    const rec = {
      id: g.id, repo: cfg.name, sample: g.sample, commit: head, extract: g.extract,
      parses: false, compiles: null, testsPass: false, testsTimedOut: false, testRuns: 0,
      similarity: null, identical: false, error: null, splicedFile: null, compileMs: null, testMs: null,
    };

    if (!g.body) {
      rec.error = 'no body could be extracted from the answer';
      rec.repoRestored = [];
    } else {
      const sp = G.checkSplice(original, c, g.body);
      rec.similarity = Number(C.tokenSimilarity(g.body, c.bodyText).toFixed(4));
      rec.identical = g.body.replace(/\s+/g, '') === c.bodyText.replace(/\s+/g, '');
      if (!sp.ok) {
        rec.error = sp.error;
      } else {
        rec.parses = true;
        const changed = G.toDiskEol(sp.text, original.eol);
        // Keep a copy for CTS scoring (same file name, so the analyzer sees the same file type).
        const keep = path.join(outDir, 'spliced', `${g.id}__s${g.sample}`, path.basename(c.file));
        fs.mkdirSync(path.dirname(keep), { recursive: true });
        fs.writeFileSync(keep, changed);
        rec.splicedFile = path.relative(__dirname, keep).split(path.sep).join('/');

        saveForRestore(original.abs, original.disk);
        const restoredBetween = [];
        try {
          fs.writeFileSync(original.abs, changed);
          if (cfg.compileCommand) {
            const t0 = Date.now();
            const r = C.sh(cfg.compileCommand, { cwd: cfg.repoDir, timeout: cfg.testTimeoutSec * 1000 });
            rec.compiles = r.code === 0;
            rec.compileMs = Date.now() - t0;
            if (!rec.compiles) rec.compileError = tail(r.out, 1500);
          }
          // The tests run even if the compile check failed, so "breaks a strict type rule" and
          // "behaves wrongly" are recorded separately. (`correct` below still needs both.)
          const t = runTests(cfg, () => restoredBetween.push(...restoreTestDamage(cfg, c.file)));
          rec.testsPass = t.pass;
          rec.testsTimedOut = t.timedOut;
          rec.testRuns = t.runs;
          rec.testMs = t.ms;
          if (!t.pass) rec.testError = (t.timedOut ? 'tests timed out: ' : '') + tail(t.out);
          rec.error = [rec.compileError && 'compile failed: ' + rec.compileError, rec.testError && 'tests failed: ' + rec.testError]
            .filter(Boolean).join('\n\n') || null;
        } finally {
          restoreIfNeeded();
          const after = restoreTestDamage(cfg);
          rec.repoRestored = [...new Set([...restoredBetween, ...after])];
          if (rec.repoRestored.length) console.log(`    (tests changed and were reset: ${rec.repoRestored.join(', ')})`);
        }
        if (C.sha1(fs.readFileSync(original.abs, 'utf8')) !== C.sha1(original.disk)) {
          throw new Error(`Could not restore ${c.file}. Run "git checkout -- ${c.file}" in ${cfg.repoDir}.`);
        }

        if (args.score) {
          try {
            const rows = C.runAnalyzerOnFile(cfg, path.resolve(keep), path.join(outDir, '.tmp_an'));
            const row = C.pickRow(rows, c.line, c.name);
            rec.ai = row ? C.analyzerRowToMetrics(row) : null;
          } catch (e) {
            rec.ai = null;
            rec.scoreError = e.message.slice(0, 500);
          }
        }
      }
    }
    rec.correct = rec.parses && rec.compiles !== false && rec.testsPass;
    G.appendJsonl(checkFile, rec);
    const testPart = rec.testsPass ? 'tests pass' : rec.testsTimedOut ? 'tests TIMEOUT' : 'tests FAIL';
    const status = rec.correct ? 'PASS' : !rec.parses ? 'NO PARSE'
      : rec.compiles === false ? `COMPILE FAIL, ${testPart}` : rec.testsTimedOut ? 'TIMEOUT' : 'TEST FAIL';
    const cts = rec.ai ? `  CTS ${c.human.cts.toFixed(3)} -> ${rec.ai.cts.toFixed(3)}` : '';
    console.log(`  [${i}/${todo.length}] ${g.id} s${g.sample}: ${status}  sim ${rec.similarity ?? '-'}${rec.identical ? ' (identical)' : ''}${cts}`);
  }

  // Short summary over everything checked so far in this project.
  const all = G.readJsonl(checkFile).filter((x) => cands.has(x.id));
  const n = all.length;
  const count = (f) => all.filter(f).length;
  const sims = all.filter((x) => x.similarity !== null).map((x) => x.similarity);
  const pct = (k) => `${k}/${n} (${n ? ((100 * k) / n).toFixed(0) : 0}%)`;
  console.log(`\nSummary for ${cfg.name} (${n} answers):`);
  console.log(`  body extracted & parses : ${pct(count((x) => x.parses))}`);
  if (cfg.compileCommand) console.log(`  compiles                : ${pct(count((x) => x.compiles === true))}`);
  console.log(`  tests pass              : ${pct(count((x) => x.testsPass))}`);
  if (cfg.compileCommand) console.log(`  compile fails only      : ${pct(count((x) => x.compiles === false && x.testsPass))}  (tests pass, strict type check fails)`);
  console.log(`  correct (both)          : ${pct(count((x) => x.correct))}`);
  console.log(`  identical to original   : ${pct(count((x) => x.identical))}`);
  console.log(`  similarity >= 0.9       : ${pct(count((x) => x.similarity >= 0.9))}`);
  if (sims.length) console.log(`  median similarity       : ${sims.sort((a, b) => a - b)[Math.floor(sims.length / 2)]}`);
}

try {
  main();
} catch (e) {
  restoreIfNeeded();
  console.error(e.message);
  process.exit(1);
}