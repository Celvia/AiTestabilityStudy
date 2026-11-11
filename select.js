#!/usr/bin/env node
'use strict';
// Choose the functions to study
//
//   node select.js <config.json>           full selection (runs the project's tests + coverage first)
//   node select.js <config.json> --scout   QUICK feasibility count: no tests, no coverage, no analyzer.
//                                          Use this first to see if a project has enough new, human-written functions.
//
// Filters, in order (each one is counted in the report, so you can see where functions drop out):
//   1 block body -> 2 named -> 3 non-trivial (>= minSloc lines AND a branch or loop)
//   -> 4 post-cutoff (every line newer than cutoff + buffer, by git blame)  [or, for the pre-2021 set, every line older than beforeDate]
//   -> 5 no AI-authored commit (4 traces from Liu et al.: bot account, AI email, AI author name, Co-authored-by AI)
//   -> 6 executed by a passing test (coverage) -> 7 has a doc comment -> 8 (optional) reachable
const fs = require('fs');
const path = require('path');
const fg = require('fast-glob');
const C = require('./lib/common');

function main() {
  const cfgPath = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!cfgPath) { console.error('usage: node select.js <config.json> [--scout]'); process.exit(1); }
  const scout = process.argv.includes('--scout');
  const cfg = C.loadConfig(cfgPath);
  fs.mkdirSync(cfg.runDir, { recursive: true });
  const stages = {};
  const bump = (k) => { stages[k] = (stages[k] || 0) + 1; };
  const traceCounts = {}; // how many functions were removed by each AI trace

  if (C.git(cfg.repoDir, ['rev-parse', '--is-shallow-repository']).out.trim() === 'true') {
    throw new Error('This clone is shallow (--depth). git blame needs the full history: run "git fetch --unshallow" in the repo.');
  }
  if (C.sh('git status --porcelain --untracked-files=no', { cwd: cfg.repoDir }).out.trim()) {
    console.warn('WARNING: the repo has uncommitted changes to tracked files. Commit or stash them first.');
  }

  // Coverage tells us which functions the existing tests execute (skipped in scout mode).
  const covered = new Map(); // relFile -> Set of start lines of executed functions
  if (!scout) {
    console.log('Running coverage command (this also checks that the original tests pass)...');
    const cov = C.sh(cfg.coverageCommand, { cwd: cfg.repoDir, timeout: cfg.testTimeoutSec * 3000 });
    if (cov.code !== 0) {
      console.error(cov.out.slice(-3000));
      throw new Error('The original test suite / coverage run failed. Fix this before continuing.');
    }
    // The ORIGINAL tests must pass every time, otherwise a "fail" later could be noise.
    for (let i = 0; i < cfg.flakyChecks; i++) {
      const again = C.sh(cfg.testCommand, { cwd: cfg.repoDir, timeout: cfg.testTimeoutSec * 1000 });
      if (again.code !== 0) throw new Error(`Original test suite failed on repeat run ${i + 1}: the suite is flaky. Fix it or drop this repo.`);
    }
    const covJson = JSON.parse(fs.readFileSync(path.join(cfg.repoDir, cfg.coverageFile), 'utf8'));
    for (const [absFile, fc] of Object.entries(covJson)) {
      // Coverage files use full OS paths (C:\...\src\x.ts on Windows); normalize to "src/x.ts" like fast-glob.
      const rel = path.relative(path.resolve(cfg.repoDir), path.resolve(absFile)).split(path.sep).join('/').replace(/\\/g, '/');
      const set = covered.get(rel) || new Set();
      if (cfg.coverageBy === 'statements') {
      // Some c8 + TypeScript setups (e.g. tsx) leave arrow functions out of fnMap; statements are still mapped.
      for (const [k, info] of Object.entries(fc.statementMap || {})) if ((fc.s[k] || 0) > 0) set.add(info.start.line);
      } else {
        for (const [k, info] of Object.entries(fc.fnMap || {})) {
          if ((fc.f[k] || 0) > 0) {
            set.add(info.loc.start.line);
            if (info.decl) set.add(info.decl.start.line);
          }
        }
      }
      covered.set(rel, set);
    }
  }

  const cutoff = Math.floor(new Date(cfg.cutoffDate).getTime() / 1000) + cfg.bufferDays * 86400;
  const before = cfg.beforeDate ? Math.floor(new Date(cfg.beforeDate).getTime() / 1000) : null;

  const ignore = ['**/node_modules/**', '**/*.d.ts', '**/dist/**', '**/build/**', '**/coverage/**'];
  const srcFiles = fg.sync(cfg.srcGlobs, { cwd: cfg.repoDir, ignore });
  const testFiles = fg.sync(cfg.testGlobs, { cwd: cfg.repoDir, ignore });
  const testSet = new Set(testFiles);
  // Test file contents are only needed in full mode (to find related test files); scout mode skips reading them.
  const testSrc = scout ? new Map()
    : new Map(testFiles.filter((f) => /\.(m|c)?(j|t)sx?$/.test(f)).map((f) => [f, fs.readFileSync(path.join(cfg.repoDir, f), 'utf8')]));
  const srcOnly = srcFiles.filter((f) => !testSet.has(f));
  console.log(`Source files: ${srcOnly.length}, test files: ${testFiles.length}${scout ? '  (scout mode)' : ''}`);

  // Speed-up: a file that no commit touched after the cutoff cannot contain post-cutoff lines, so skip git blame for it.
  let changedSince = null;
  if (before === null && cfg.postCutoffShare > 0) {
    const lg = C.git(cfg.repoDir, ['log', `--since=@${cutoff}`, '--name-only', '--format=', 'HEAD']);
    if (lg.code === 0) changedSince = new Set(lg.out.split('\n').map((s) => s.trim()).filter(Boolean));
  }

  const candidates = [];
  for (const rel of srcOnly) {
    const abs = path.join(cfg.repoDir, rel);
    const src = fs.readFileSync(abs, 'utf8');
    let listed;
    try { listed = C.listFunctions(src, rel); } catch (e) { console.warn(`skip (parse error) ${rel}: ${e.message.split('\n')[0]}`); continue; }
    const fileHash = C.sha1(src);
    let analyzerRows = null;
    for (const fn of listed.fns) {
      bump('1_functions_with_block_body');
      if (!fn.name) continue;
      bump('2_named');
      if (fn.sloc < cfg.minSloc || !fn.branchOrLoop) continue;
      bump('3_nontrivial_5plus_lines_branch_or_loop');
      if (changedSince && !changedSince.has(rel)) continue; // file untouched since the cutoff
      if (before === null) {
        // fast pre-check without -C (dates can only get OLDER with -C -C, never newer)
        const q = C.blameInfo(cfg.repoDir, rel, fn.line, fn.endLine, false);
        if (!q || !q.times.length || q.times.filter((x) => x >= cutoff).length / q.times.length < cfg.postCutoffShare) continue;
      }
      const b = C.blameInfo(cfg.repoDir, rel, fn.line, fn.endLine);
      if (!b || !b.times.length) continue;
      const postShare = b.times.filter((x) => x >= cutoff).length / b.times.length;
      if (postShare < cfg.postCutoffShare) continue;
      if (before !== null && b.maxTime >= before) continue; // pre-2021 set: every line older than beforeDate
      bump(before !== null ? '4_written_before_' + cfg.beforeDate : '4_post_cutoff');
      if (cfg.excludeAiCommits) {
        const traces = new Set();
        for (const s of b.shas) for (const tr of C.commitAiTraces(cfg.repoDir, s)) traces.add(tr);
        if (traces.size) { for (const tr of traces) traceCounts[tr] = (traceCounts[tr] || 0) + 1; continue; }
      }
      bump('5_no_ai_commit_trace');
      if (!scout) {
        const cs = covered.get(rel);
        // 'statements': executed if a statement INSIDE the body ran (not the declaration on the first line).
        const ran = cfg.coverageBy === 'statements'
          ? !!cs && [...cs].some((l) => l > fn.line && l < fn.endLine)
          : !!cs && cs.has(fn.line);
        if (!ran) continue;
        bump('6_executed_by_passing_test');
      }
      if (cfg.requireDocOrSpec && !fn.doc) continue;
      bump(scout ? '6_has_doc_comment (scout: test coverage not checked)' : '7_has_doc_comment');
      if (scout) { candidates.push({ file: rel, name: fn.name, line: fn.line, context: fn.context.level }); continue; }

      if (analyzerRows === null) analyzerRows = C.runAnalyzerOnFile(cfg, abs, path.join(cfg.runDir, '.tmp_an'));
      const row = C.pickRow(analyzerRows, fn.line, fn.name);
      if (!row) continue;
      const human = C.analyzerRowToMetrics(row);
      if (cfg.requireReachable && human.er !== 1) continue;
      bump('8_measured_by_cts_analyzer');

      // Test files that mention the function (used only to speed up testing with affectedTestCommand).
      const tFiles = [];
      for (const [tf, tsrc] of testSrc) {
        try { if (C.testBlocksMentioning(tsrc, tf, fn.name).length) tFiles.push(tf); } catch (e) { /* unparsable test file */ }
      }
      const id = C.slug(`${rel}:${fn.line}:${fn.name}`);
      candidates.push({
        id, repo: cfg.name, set: cfg.set, file: rel, fileHash,
        name: fn.name, line: fn.line, endLine: fn.endLine, kind: fn.kind, isAsync: fn.isAsync,
        fnStart: fn.fnStart, fnEnd: fn.fnEnd, bodyStart: fn.bodyStart, bodyEnd: fn.bodyEnd,
        sigText: fn.sigText, doc: fn.doc, bodyText: src.slice(fn.bodyStart, fn.bodyEnd),
        metrics: { sloc: fn.sloc, cc: fn.cc, params: fn.params },
        context: fn.context,
        human,
        blame: { minTime: b.minTime, maxTime: b.maxTime, postShare, commits: b.shas.length },
        testFiles: tFiles,
      });
    }
  }
  fs.rmSync(path.join(cfg.runDir, '.tmp_an'), { recursive: true, force: true });

  const ctxCounts = {};
  for (const c of candidates) { const l = typeof c.context === 'string' ? c.context : c.context.level; ctxCounts[l] = (ctxCounts[l] || 0) + 1; }
  const window = before !== null ? `all lines before ${cfg.beforeDate}`
    : `all lines after ${new Date(cutoff * 1000).toISOString().slice(0, 10)} (cutoff ${cfg.cutoffDate} + ${cfg.bufferDays} days)`;

  if (scout) {
    const report = {
      repo: cfg.name, mode: 'scout (no tests run: the real count after the test filter will be lower)', window, stages,
      removedByAiTrace: traceCounts, contextLevels: ctxCounts, qualifyingBeforeTestFilter: candidates.length,
    };
    fs.writeFileSync(path.join(cfg.runDir, 'scout_report.json'), JSON.stringify({ ...report, functions: candidates }, null, 2));
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  // Seeded stratified sample over human CTS (low / mid / high thirds), only if there are more than sampleSize.
  let selected = candidates;
  if (candidates.length > cfg.sampleSize) {
    const rnd = C.mulberry32(cfg.seed);
    const sorted = [...candidates].sort((a, b) => a.human.cts - b.human.cts);
    const third = Math.ceil(sorted.length / 3);
    const groups = [sorted.slice(0, third), sorted.slice(third, 2 * third), sorted.slice(2 * third)];
    selected = [];
    for (const g of groups) {
      const shuffled = g.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      selected.push(...shuffled.slice(0, Math.round(cfg.sampleSize / 3)));
    }
  }
  fs.writeFileSync(path.join(cfg.runDir, 'candidates_all.json'), JSON.stringify(candidates, null, 1));
  fs.writeFileSync(path.join(cfg.runDir, 'candidates.json'), JSON.stringify(selected, null, 1));
  const report = {
    repo: cfg.name, set: cfg.set, window, stages, removedByAiTrace: traceCounts, contextLevels: ctxCounts,
    eligible: candidates.length, selected: selected.length,
    decisionGate: 'Add up "eligible" over all repos of the post-cutoff set: need >= 100 in total (about 150 to leave room for failures).',
  };
  fs.writeFileSync(path.join(cfg.runDir, 'selection_report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main();