'use strict';
// After a full run: finds failed answers that may have failed because of the machine (CPU load, timing,
// ports, locked files) rather than because of the AI's code. Reads checks.jsonl and generations.jsonl only.
//
// usage:
//   node flake_check.js            list suspicious failures in every project
//   node flake_check.js --reset    also remove them from checks.jsonl (a backup is kept as checks.backup-<time>.jsonl),
//                                  so running check.js again re-checks exactly those answers on an idle machine
//
// A failed answer is flagged if any of these is true:
//   inconsistent : another answer for the same function has the SAME body (ignoring whitespace) but a different
//                  test result. Same code, different outcome = noise, not the AI.
//   timeout      : the test run hit the time limit.
//   env error    : the test output names a timing or system problem (timeout, EADDRINUSE, EBUSY, EPERM, ...).
//   slow         : one test run took more than 2x the project's median for passing answers (a sign of a busy machine).
// Compile failures are never flagged: tsc does not depend on CPU load.
const fs = require('fs');
const path = require('path');
const G = require('./lib/gen');

const reset = process.argv.includes('--reset');
const ENV_RE = /time(d)? ?out|exceeded timeout|ETIMEDOUT|EADDRINUSE|ECONNRESET|ECONNREFUSED|EBUSY|EPERM|EMFILE|ENOSPC|heap out of memory|worker .*(exited|crashed)/i;
const norm = (s) => (s || '').replace(/\s+/g, '');
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

const runs = path.join(__dirname, 'runs');
let total = 0, failedTotal = 0, flaggedTotal = 0;
for (const d of fs.readdirSync(runs)) {
  const dir = path.join(runs, d, 'generation');
  const checkFile = path.join(dir, 'checks.jsonl');
  const checks = G.readJsonl(checkFile);
  if (!checks.length) continue;
  const body = new Map(G.readJsonl(path.join(dir, 'generations.jsonl')).map((g) => [`${g.id}#${g.sample}`, norm(g.body)]));

  // per test run: a failed answer is run twice, so its total time is naturally about double
  const perRun = (x) => x.testMs / (x.testRuns || 1);
  const passMs = median(checks.filter((x) => x.testsPass && x.testMs).map(perRun));
  const flagged = [];
  for (const x of checks) {
    if (x.testsPass || !x.parses || x.compiles === false) continue; // only behaviour failures
    const why = [];
    const mine = body.get(`${x.id}#${x.sample}`);
    const twinPassed = checks.some((y) => y.id === x.id && y.sample !== x.sample && y.testsPass && body.get(`${y.id}#${y.sample}`) === mine);
    if (mine && twinPassed) why.push('inconsistent');
    if (x.testsTimedOut) why.push('timeout');
    else if (ENV_RE.test(x.testError || '')) why.push('env error');
    if (passMs && perRun(x) > 2 * passMs) why.push(`slow (${(perRun(x) / 1000).toFixed(0)} s per run vs median ${(passMs / 1000).toFixed(0)} s)`);
    if (why.length) flagged.push({ x, why });
  }

  const failed = checks.filter((x) => !x.correct).length;
  total += checks.length; failedTotal += failed; flaggedTotal += flagged.length;
  console.log(`${d}: ${checks.length} answers, ${failed} not correct, ${flagged.length} suspicious`);
  for (const { x, why } of flagged) console.log(`    ${x.id} s${x.sample}: ${why.join(', ')}`);

  if (reset && flagged.length) {
    const drop = new Set(flagged.map(({ x }) => `${x.id}#${x.sample}`));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(checkFile, path.join(dir, `checks.backup-${stamp}.jsonl`));
    fs.writeFileSync(checkFile, checks.filter((x) => !drop.has(`${x.id}#${x.sample}`)).map((x) => JSON.stringify(x)).join('\n') + '\n');
    console.log(`    -> removed ${drop.size} from checks.jsonl (backup kept); run check.js for ${d} again to re-check them`);
  }
}
console.log(`\nTotal: ${total} answers, ${failedTotal} not correct, ${flaggedTotal} suspicious${reset ? ' (removed, ready to re-check)' : ''}.`);