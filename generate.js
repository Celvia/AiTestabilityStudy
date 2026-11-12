'use strict';
// Step 3a: asks the model to rewrite the body of every selected function (Person B).
//
// usage: node generate.js config.<owner>__<name>.json [options]
//   --ids <file>        only the functions listed in this file (e.g. pilot.json from pick_pilot.js)
//   --samples <n>       answers per function (default 3)
//   --limit <n>         only the first n functions (for a quick try)
//   --concurrency <n>   requests at the same time (default 3)
//   --mock              do not call the API: "answer" with the developer's own body (to test check.js)
//   --dry-run           only write the prompts, no API calls
//
// Output (in runs/<project>/generation/, or generation_mock/ with --mock):
//   prompts/<id>.txt     the exact prompt sent for each function
//   generations.jsonl    one line per answer (see README "Generation")
// Resumable: answers already in generations.jsonl are skipped, so just run it again after a crash.
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');
const G = require('./lib/gen');

function parseArgs(argv) {
  const a = { cfg: argv[0], samples: 3, concurrency: 3 };
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--ids') a.ids = argv[++i];
    else if (k === '--samples') a.samples = Number(argv[++i]);
    else if (k === '--limit') a.limit = Number(argv[++i]);
    else if (k === '--concurrency') a.concurrency = Number(argv[++i]);
    else if (k === '--mock') a.mock = true;
    else if (k === '--dry-run') a.dryRun = true;
    else throw new Error(`Unknown option ${k}`);
  }
  if (!a.cfg) throw new Error('usage: node generate.js config.<owner>__<name>.json [--ids pilot.json] [--samples 3] [--mock] [--dry-run]');
  return a;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One call to the Claude Messages API. Sonnet 5.5 rejects temperature/top_p/top_k, so none are sent;
// effort is set with output_config.effort. Thinking is adaptive (the default) and counts toward max_tokens.
async function callAnthropic(llm, prompt) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set (put it in .env).');
  const body = {
    model: llm.model,
    max_tokens: llm.maxTokens,
    messages: [{ role: 'user', content: prompt }],
  };
  if (llm.effort) body.output_config = { effort: llm.effort };
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    let res, json;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': key,
          'anthropic-version': process.env.ANTHROPIC_VERSION || '2026-10-21',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      json = await res.json();
    } catch (e) {
      res = { status: 0 };
      json = { error: { message: e.message } };
    }
    if (res.status === 200) {
      const text = (json.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      return { text, stopReason: json.stop_reason, usage: json.usage, modelReturned: json.model, ms: Date.now() - t0 };
    }
    // 429 rate limit, 5xx/529 overloaded, network errors: wait and retry. Other errors are bugs: stop.
    const retry = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retry || attempt >= 6) throw new Error(`API error ${res.status}: ${JSON.stringify(json.error || json).slice(0, 500)}`);
    const wait = Math.min(60000, 2000 * 2 ** (attempt - 1));
    console.warn(`  API ${res.status}, retrying in ${wait / 1000}s (attempt ${attempt})`);
    await sleep(wait);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = C.loadConfig(args.cfg);
  const provider = args.mock ? 'mock' : cfg.llm.provider;
  if (provider !== 'anthropic' && provider !== 'mock') throw new Error(`Unknown llm.provider "${provider}"`);
  const outDir = G.outDirOf(cfg, provider);
  const outFile = path.join(outDir, 'generations.jsonl');
  const template = fs.readFileSync(path.join(__dirname, 'prompts', `${G.PROMPT_VERSION}.txt`), 'utf8');

  let cands = G.loadCandidates(cfg, args.ids);
  if (args.limit) cands = cands.slice(0, args.limit);
  const done = new Set(G.readJsonl(outFile).map((g) => `${g.id}#${g.sample}`));

  // Build every prompt first, so a wrong file is found before any money is spent.
  const jobs = [];
  for (const c of cands) {
    const original = G.readOriginal(cfg, c);
    const prompt = G.buildPrompt(cfg, c, template, original);
    fs.mkdirSync(path.join(outDir, 'prompts'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'prompts', `${c.id}.txt`), prompt);
    for (let s = 1; s <= args.samples; s++) {
      if (!done.has(`${c.id}#${s}`)) jobs.push({ c, s, original, prompt });
    }
  }
  console.log(`${cfg.name}: ${cands.length} functions, ${jobs.length} answers to generate (${done.size} already done) -> ${outFile}`);
  if (args.dryRun) return console.log(`Dry run: prompts written to ${path.join(outDir, 'prompts')}`);

  let next = 0, ok = 0, failed = 0;
  async function worker() {
    while (next < jobs.length) {
      const { c, s, original, prompt } = jobs[next++];
      let r;
      try {
        r = provider === 'mock'
          ? { text: '```' + G.langOf(c.file) + '\n' + c.bodyText + '\n```', stopReason: 'mock', usage: null, modelReturned: 'mock', ms: 0 }
          : await callAnthropic(cfg.llm, prompt);
      } catch (e) {
        failed++;
        console.error(`  FAILED ${c.id} sample ${s}: ${e.message}`);
        continue; // not saved, so the next run retries it
      }
      const ex = G.extractBody(r.text, c, original);
      G.appendJsonl(outFile, {
        id: c.id, repo: cfg.name, sample: s,
        provider, model: provider === 'mock' ? 'mock' : cfg.llm.model, modelReturned: r.modelReturned,
        effort: cfg.llm.effort, maxTokens: cfg.llm.maxTokens, promptVersion: G.PROMPT_VERSION, promptSha1: C.sha1(prompt),
        stopReason: r.stopReason, usage: r.usage, ms: r.ms,
        extract: ex.how, body: ex.body, raw: r.text,
        time: new Date().toISOString(),
      });
      ok++;
      const warn = ex.how === 'failed' ? '  <- could not extract a body' : r.stopReason === 'max_tokens' ? '  <- hit max_tokens' : '';
      console.log(`  [${ok + failed}/${jobs.length}] ${c.id} s${s}: ${ex.how}${warn}`);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, args.concurrency) }, worker));
  console.log(`Done: ${ok} saved, ${failed} failed${failed ? ' (run again to retry them)' : ''}.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
