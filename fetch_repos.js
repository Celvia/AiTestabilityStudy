'use strict';
// Find candidate JS/TS projects on GitHub, screen them, clone the good ones,
// and count their usable functions with select.js --scout. Every decision is logged for the report.
//
// Usage (Node 20.6+, run inside AiTestabilityStudy/):
//   node --env-file=.env fetch_repos.js
// .env must contain:   GITHUB_TOKEN=github_pat_xxx   (fine-grained, public repositories read-only)
//
// Output:
//   repos/<owner>__<name>/            full clones of ACCEPTED projects
//   config.<owner>__<name>.json        a ready config for each accepted project (check its test commands!)
//   runs/<owner>__<name>/scout_report.json
//   runs/repo_screening.json           every candidate + decision + reason (put this in the report)
//
// Screen specific projects with exactly the same checks (e.g. ones found outside the search):
//   node --env-file=.env fetch_repos.js --repo stylelint/stylelint --repo maplibre/maplibre-gl-js
// They are logged with "source": "manual (--repo)".
//
// Re-running RESUMES: projects already in runs/repo_screening.json are skipped (no API calls, no clone),
// earlier accepted projects are kept and counted, and new results are added to the same log.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ---------------- Study constraints ----------------
// Model training data cutoff (check Anthropic's models page) + a 31-day buffer.
const MODEL = 'claude-sonnet-5-5';
const MODEL_CUTOFF = '2026-07-01';
const BUFFER_DAYS = 31;
const CUTOFF_DATE = new Date(new Date(MODEL_CUTOFF).getTime() + BUFFER_DAYS * 86400000).toISOString().slice(0, 10); // 2026-08-01

// 'mature' = projects created before AI coding agents were common, still active after the cutoff.
//            select.js keeps only functions whose lines were ALL written after CUTOFF_DATE.
// 'new'    = projects created after the cutoff (all code is new, but more likely AI-assisted).
const STRATEGY = 'mature';
const MATURE_CREATED_BEFORE = '2025-01-01';

const LANGUAGES = ['javascript', 'typescript'];
const MIN_STARS = 500;               // no upper limit: monorepos are detected directly instead
const MAX_PAGES = 33;                // 33 x 30 = up to 990 per language (GitHub search returns at most 1000 results)
const MIN_POST_CUTOFF_COMMITS = 20;  // 'mature' only: the project must still be active
const MAX_AI_COMMIT_RATIO = 0.10;    // reject if >10% of commits since the cutoff name an AI co-author
const MIN_FUNCTIONS = 5;             // reject if select.js --scout finds fewer usable functions
const TARGET_FUNCTIONS = 500;        // stop when accepted projects add up to this many functions (scout count)
const MAX_ACCEPTED = 25;             // ...or when this many projects are accepted
const MAX_CHECKED = 900;             // ...or when this many projects have been screened in total (all runs together)
const SCOUT_TIMEOUT_MIN = 30;        // big projects can take a while

const ROOT = __dirname;
const REPO_OUT_DIR = path.join(ROOT, 'repos');
const LOG_FILE = path.join(ROOT, 'runs', 'repo_screening.json');

// Runners our pipeline can use (coverage via Jest, Vitest, or c8 around the others). Bun is not supported.
const TEST_RUNNERS_CMD = ['jest', 'vitest', 'mocha', 'ava', 'tape', 'uvu', 'node --test', 'borp', 'tap'];
const TEST_RUNNERS_DEP = ['jest', 'vitest', 'mocha', 'ava', 'tape', 'uvu', 'borp', 'tap'];
const AGENT_FILES = ['CLAUDE.md', 'AGENTS.md', '.cursor', '.cursorrules', '.claude', '.agents', '.windsurfrules', '.github'];
const MONOREPO_FILES = ['pnpm-workspace.yaml', 'lerna.json', 'turbo.json', 'nx.json', 'rush.json'];
const SRC_DIRS = ['src', 'lib', 'source'];
const AI_TOOLS = 'claude|anthropic|copilot|cursor|codex|openai|chatgpt|gemini|jules|devin|aider|windsurf|codeium';
const AI_TRAILER = new RegExp(`co-authored-by:.*(${AI_TOOLS})`, 'i');
// Any mention of an AI tool anywhere in a commit message (e.g. "omp-review.sh (claude-sonnet-5-5) PASS").
// 'cursor' and 'jules' are left out here because they are also ordinary words or names.
const AI_MENTION = /\b(claude|anthropic|copilot|codex|openai|chatgpt|gemini|devin|aider|windsurf|codeium)\b/i;

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const HEADERS = {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${GITHUB_TOKEN}`,
  'User-Agent': 'CMPT479-Testability-Miner',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- GitHub API ----------------
async function gh(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) return res.json();
    const body = await res.text().catch(() => '');
    if ((res.status === 403 || res.status === 429) && attempt < 3) {
      console.log(`\n  (rate limited, waiting 60 s...)`);
      await sleep(60000);
      continue;
    }
    throw new Error(`GitHub ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
}

function buildQuery(lang) {
  const dateFilter = STRATEGY === 'new'
    ? `created:>${CUTOFF_DATE}`
    : `created:<${MATURE_CREATED_BEFORE} pushed:>${CUTOFF_DATE}`;
  return `language:${lang} stars:>=${MIN_STARS} ${dateFilter} archived:false fork:false`;
}

async function searchAll() {
  const seen = new Map();
  for (const lang of LANGUAGES) {
    const q = buildQuery(lang);
    console.log(`Query: ${q}`);
    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=30&page=${page}`;
      const { items } = await gh(url);
      for (const it of items) if (!seen.has(it.full_name)) seen.set(it.full_name, it);
      if (items.length < 30) break;
      await sleep(2500); // search API: 30 requests/min
    }
  }
  return [...seen.values()].sort((a, b) => b.stargazers_count - a.stargazers_count);
}

// Reads the root package.json: is there a usable test runner? Is it a monorepo?
async function checkPackage(repo) {
  const url = `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/package.json`;
  const res = await fetch(url);
  if (!res.ok) return { ok: false, reason: 'no root package.json' };
  let pkg;
  try { pkg = await res.json(); } catch { return { ok: false, reason: 'package.json is not valid JSON' }; }

  if (pkg.workspaces) return { ok: false, reason: 'monorepo (package.json workspaces)' };
  const testCmd = ((pkg.scripts && pkg.scripts.test) || '').toLowerCase();
  if (!testCmd || testCmd.includes('no test specified')) return { ok: false, reason: 'no test script' };
  if (/\bbun\b|\bdeno\b|\bturbo\b|\bnx\b|\blerna\b/.test(testCmd)) return { ok: false, reason: `unsupported test command: "${testCmd}"` };

  const deps = new Set(Object.keys({ ...(pkg.devDependencies || {}), ...(pkg.dependencies || {}) }));
  const runner = TEST_RUNNERS_CMD.find((r) => new RegExp(`\\b${r.replace(' ', '\\s+')}\\b`).test(testCmd))
    || TEST_RUNNERS_DEP.find((d) => deps.has(d))
    || (/^node\s+\S+\.(m|c)?js\b/.test(testCmd) ? 'node script' : null); // e.g. "node scripts/test.mjs"
  if (!runner) return { ok: false, reason: `unrecognized test command: "${testCmd}"` };
  return { ok: true, runner, testCmd, usesTs: deps.has('typescript') };
}

// One request for the root folder listing: agent files, monorepo markers, source folders.
async function rootListing(repo) {
  const entries = await gh(`https://api.github.com/repos/${repo.full_name}/contents?ref=${repo.default_branch}`);
  const names = new Set(entries.map((e) => e.name));
  const dirs = new Set(entries.filter((e) => e.type === 'dir').map((e) => e.name));
  return {
    agentFiles: AGENT_FILES.filter((f) => f !== '.github' && names.has(f)),
    copilotInstructions: names.has('.github') ? 'check .github/copilot-instructions.md' : null,
    monorepo: MONOREPO_FILES.filter((f) => names.has(f)).concat(dirs.has('packages') ? ['packages/'] : []),
    srcDirs: SRC_DIRS.filter((d) => dirs.has(d)),
  };
}

// ---------------- Local git ----------------
function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
}

function cloneRepo(repo, dest) {
  if (fs.existsSync(path.join(dest, '.git'))) return 'already cloned';
  // FULL clone: select.js runs git blame -C -C, which needs the contents of old file versions.
  git(['clone', '--quiet', repo.clone_url, dest]);
  return 'cloned';
}

function aiCoauthorStats(dir) {
  const args = ['-C', dir, 'log', '--format=%H%x00%an <%ae>%x00%B%x01'];
  if (STRATEGY === 'mature') args.push(`--since=${CUTOFF_DATE}`);
  const all = git(args).split('\x01').map((s) => s.trim()).filter(Boolean);
  const author = (c) => c.split('\x00')[1] || '';
  const aiBot = (c) => /\[bot\]/i.test(author(c)) && new RegExp(AI_TOOLS, 'i').test(author(c)); // e.g. copilot-swe-agent[bot]
  // Dependency/release bots (dependabot, renovate, changesets...) are not AI-written code: leave them out.
  const commits = all.filter((c) => !/\[bot\]/i.test(author(c)) || aiBot(c));
  const ai = commits.filter((c) => AI_TRAILER.test(c) || aiBot(c)).length;
    const mention = commits.filter((c) => AI_MENTION.test(c)).length;
  const ratio = (n) => (commits.length ? +(n / commits.length).toFixed(3) : 0);
  return {
    commits: commits.length, botCommitsIgnored: all.length - commits.length,
    aiCommits: ai, aiRatio: ratio(ai),
    aiMentionCommits: mention, aiMentionRatio: ratio(mention),
  };
}

function removeDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
  catch (e) { console.warn(`  (could not delete ${dir}: ${e.message})`); }
}

// ---------------- Config + scout ----------------
// Writes config.<owner>__<name>.json. The test/coverage commands are a best GUESS from the runner:
// always check them in the project's package.json before the full run (see README / baby steps).
function writeConfig(name, dest, tests, listing) {
  const exts = '{js,mjs,cjs,ts,mts,cts,jsx,tsx}';
  const hasTsconfig = fs.existsSync(path.join(dest, 'tsconfig.json'));
  const c8 = 'npx --yes c8 --reporter=json --reports-dir=coverage npm test';
  const coverage = {
    jest: 'npx jest --silent --coverage --coverageReporters=json --coverageDirectory=coverage',
    vitest: 'npx vitest run --coverage --coverage.reporter=json --coverage.reportsDirectory=coverage',
  }[tests.runner] || c8;
  const cfg = {
    name,
    set: 'post-cutoff',
    repoDir: `./repos/${name}`,
    runDir: `./runs/${name}`,
    analyzerDir: '../JSTestabilityStudy',
    boundsFile: '../JSTestabilityStudy/outputs/outputs_v4/global_bounds.json',
    srcGlobs: listing.srcDirs.map((d) => `${d}/**/*.${exts}`),
    testGlobs: ['**/test/**/*', '**/tests/**/*', '**/__tests__/**/*', '**/*.test.*', '**/*.spec.*', '**/fixtures/**/*'],
    testCommand: tests.runner === 'jest' ? 'npx jest --silent' : tests.runner === 'vitest' ? 'npx vitest run' : 'npm test',
    affectedTestCommand: null,
    compileCommand: hasTsconfig ? 'npx tsc --noEmit -p tsconfig.json' : null,
    coverageCommand: coverage,
    coverageFile: 'coverage/coverage-final.json',
    cutoffDate: MODEL_CUTOFF,
    bufferDays: BUFFER_DAYS,
    sampleSize: 150,
    seed: 42,
    conditions: ['baseline'],
    llm: { provider: 'anthropic', model: MODEL, effort: 'medium', maxTokens: 8000 },
    _todo: `Guessed from the "${tests.runner}" test runner. Before the full run: npm install && npm test in ${`repos/${name}`}, then check testCommand / compileCommand / coverageCommand.`,
  };
  const file = path.join(ROOT, `config.${name}.json`);
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return file;
}

function scout(cfgFile, name) {
  execFileSync(process.execPath, [path.join(ROOT, 'select.js'), cfgFile, '--scout'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], timeout: SCOUT_TIMEOUT_MIN * 60000,
  });
  const report = JSON.parse(fs.readFileSync(path.join(ROOT, 'runs', name, 'scout_report.json'), 'utf8'));
  return { qualifying: report.qualifyingBeforeTestFilter, stages: report.stages, removedByAiTrace: report.removedByAiTrace };
}

// ---------------- Main ----------------
async function run() {
  if (!GITHUB_TOKEN) {
    console.error('FATAL: GITHUB_TOKEN is missing. Put GITHUB_TOKEN=... in .env and run: node --env-file=.env fetch_repos.js');
    process.exit(1);
  }
  if (!fs.existsSync(path.join(ROOT, 'select.js'))) {
    console.error('FATAL: run this from the AiTestabilityStudy folder (select.js not found).');
    process.exit(1);
  }
  fs.mkdirSync(REPO_OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });

  // Resume from an earlier run, if there is one.
  const prev = fs.existsSync(LOG_FILE) ? JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')) : null;
  const log = {
    runDate: prev ? prev.runDate : new Date().toISOString(),
    runs: [...((prev && prev.runs) || (prev ? [{ date: prev.runDate, maxPages: 5 }] : [])), { date: new Date().toISOString(), maxPages: MAX_PAGES }],
    strategy: STRATEGY,
    model: MODEL,
    modelCutoff: MODEL_CUTOFF,
    cutoffDate: CUTOFF_DATE,
    queries: LANGUAGES.map(buildQuery),
    order: 'GitHub search results, sorted by stars (descending), screened in that order',
    thresholds: { MIN_STARS, MIN_POST_CUTOFF_COMMITS, MAX_AI_COMMIT_RATIO, MIN_FUNCTIONS, TARGET_FUNCTIONS, MAX_ACCEPTED, MAX_CHECKED },
    candidates: prev ? prev.candidates : [],
  };
  const decided = new Map(log.candidates.filter((c) => c.decision).map((c) => [c.repo, c]));
  log.candidates = log.candidates.filter((c) => c.decision); // drop an unfinished entry from an interrupted run
  const save = () => fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));

    // --repo owner/name (repeatable): screen only these projects, with the same checks as the search.
  const manual = process.argv.flatMap((a, i, all) => (a === '--repo' && all[i + 1] ? [all[i + 1]] : []));
  let candidates;
  if (manual.length) {
    candidates = [];
    for (const full of manual) {
      const prevEntry = decided.get(full);
      if (prevEntry) { console.log(`${full}: already screened (${prevEntry.decision}${prevEntry.reason ? ': ' + prevEntry.reason : ''})`); continue; }
      candidates.push({ ...(await gh(`https://api.github.com/repos/${full}`)), _manual: true });
    }
    console.log(`\nScreening ${candidates.length} project(s) given with --repo...\n`);
  } else {
    candidates = await searchAll();
    console.log(`\n${candidates.length} candidates found. Screening in order of stars...\n`);
  }
  let accepted = log.candidates.filter((c) => c.decision === 'accepted').length;
  let totalFunctions = log.candidates.filter((c) => c.decision === 'accepted').reduce((s, c) => s + (c.qualifying || 0), 0);
  if (prev) console.log(`Resuming: ${decided.size} projects already screened (${accepted} accepted, ${totalFunctions} functions). They are skipped.\n`);

  for (const repo of candidates) {
    if (!repo._manual && (accepted >= MAX_ACCEPTED || totalFunctions >= TARGET_FUNCTIONS || log.candidates.length >= MAX_CHECKED)) break;
    if (decided.has(repo.full_name)) continue; // screened in an earlier run
    const name = repo.full_name.replace('/', '__');
    const dest = path.join(REPO_OUT_DIR, name);
    const entry = {
      repo: repo.full_name, stars: repo.stargazers_count, language: repo.language,
      createdAt: repo.created_at, pushedAt: repo.pushed_at, url: repo.html_url,
      source: repo._manual ? 'manual (--repo)' : 'GitHub search',
    };
    log.candidates.push(entry);
    process.stdout.write(`${repo.full_name} (${repo.stargazers_count}★) ... `);
    const reject = (reason) => { entry.decision = 'rejected'; entry.reason = reason; };

    try {
      // 0. (--repo only) the same conditions the search query applies
      if (repo._manual) {
        const lang = String(repo.language || '').toLowerCase();
        if (!LANGUAGES.includes(lang)) reject(`language is ${repo.language}`);
        else if (repo.stargazers_count < MIN_STARS) reject(`only ${repo.stargazers_count} stars`);
        else if (repo.archived || repo.fork) reject('archived or a fork');
        else if (STRATEGY === 'mature' && !(repo.created_at < MATURE_CREATED_BEFORE)) reject(`created ${repo.created_at.slice(0, 10)} (not before ${MATURE_CREATED_BEFORE})`);
        else if (!(repo.pushed_at > CUTOFF_DATE)) reject(`no push after ${CUTOFF_DATE}`);
        if (entry.decision) { console.log(`rejected: ${entry.reason}`); continue; }
      }
      // 1. test runner + not a monorepo (package.json)
      const tests = await checkPackage(repo);
      entry.tests = tests;
      if (!tests.ok) { reject(tests.reason); console.log(`rejected: ${tests.reason}`); continue; }

      // 2. root listing: monorepo markers, source folder, AI agent files
      const listing = await rootListing(repo);
      entry.agentFiles = listing.agentFiles;
      if (listing.monorepo.length) reject(`monorepo (${listing.monorepo.join(', ')})`);
      else if (!listing.srcDirs.length) reject('no src/, lib/ or source/ folder');
      if (entry.decision) { console.log(`rejected: ${entry.reason}`); continue; }

      // 3. clone + activity + AI co-authorship
      entry.clone = cloneRepo(repo, dest);
      Object.assign(entry, aiCoauthorStats(dest));
      if (STRATEGY === 'mature' && entry.commits < MIN_POST_CUTOFF_COMMITS) reject(`only ${entry.commits} commits since ${CUTOFF_DATE}`);
      else if (entry.aiRatio > MAX_AI_COMMIT_RATIO) reject(`${entry.aiCommits}/${entry.commits} commits since ${CUTOFF_DATE} have an AI co-author or bot author`);
      else if (entry.aiMentionRatio > MAX_AI_COMMIT_RATIO) reject(`${entry.aiMentionCommits}/${entry.commits} commits since ${CUTOFF_DATE} mention an AI tool`);

      // 4. count usable functions with select.js --scout
      let cfgFile = null;
      if (!entry.decision) {
        process.stdout.write('scouting... ');
        cfgFile = writeConfig(name, dest, tests, listing);
        Object.assign(entry, scout(cfgFile, name));
        if (entry.qualifying < MIN_FUNCTIONS) reject(`only ${entry.qualifying} qualifying functions (scout)`);
      }

      if (entry.decision === 'rejected') {
        removeDir(dest);
        if (cfgFile) fs.rmSync(cfgFile, { force: true });
        console.log(`rejected: ${entry.reason}`);
      } else {
        entry.decision = 'accepted';
        entry.localPath = path.relative(ROOT, dest);
        entry.config = path.relative(ROOT, cfgFile);
        accepted++;
        totalFunctions += entry.qualifying;
        const flags = entry.agentFiles.length ? ` [agent files: ${entry.agentFiles.join(', ')}]` : '';
        console.log(`ACCEPTED: ${entry.qualifying} functions (${tests.runner}, AI ${entry.aiCommits}/${entry.commits})${flags}  -> total ${totalFunctions}`);
      }
    } catch (e) {
      entry.decision = 'error';
      entry.reason = (e.stderr ? String(e.stderr) : e.message).slice(0, 300);
      if (fs.existsSync(dest)) removeDir(dest);
      fs.rmSync(path.join(ROOT, `config.${name}.json`), { force: true });
      console.log(`error: ${entry.reason.split('\n')[0]}`);
    } finally {
      save();
      await sleep(300);
    }
  }

  const counts = log.candidates.reduce((m, c) => ((m[c.decision] = (m[c.decision] || 0) + 1), m), {});
  log.summary = { accepted, totalScoutFunctions: totalFunctions, ...counts };
  save();
  console.log(`\nDone: ${accepted} accepted, ${totalFunctions} functions (scout count). Breakdown: ${JSON.stringify(counts)}`);
  console.log(`Full screening log: ${path.relative(ROOT, LOG_FILE)}`);
  console.log('Next: for each accepted project, npm install + npm test in repos/<name>, check its config, then node select.js config.<name>.json');
}

if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });
module.exports = { checkPackage, writeConfig, scout, aiCoauthorStats, buildQuery };