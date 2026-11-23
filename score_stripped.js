'use strict';
// Scores every function with TypeScript types removed, for both the human original and each AI answer.
//
// Why: the CTS analyzer counts type-only references (e.g. `x: Options`, `as Foo`) as external dependencies, so the
// same code scores lower when it has type annotations. For a fair JS/TS comparison, both versions are scored with
// their types removed. The scores with types kept (from select.js and `check.js --score`) stay in the table as a
// sensitivity check.
//
// usage:
//   node score_stripped.js                        every config.*.json
//   node score_stripped.js config.sindresorhus__ky.json [more configs]
//
// writes:
//   runs/<project>/generation/scores.jsonl   one row per answer: human and AI metrics, with and without types
//   runs/scores_all.csv                      the same for all projects in one flat table (rebuilt from the scores.jsonl files, so projects can be scored one at a time)
const fs = require('fs');
const path = require('path');
const { blankSourceFile } = require('ts-blank-space');
// The TypeScript parser ts-blank-space itself depends on (5.x/6.x; TypeScript 7 has no JavaScript API).
const ts = require(require.resolve('typescript', { paths: [path.dirname(require.resolve('ts-blank-space'))] }));
const C = require('./lib/common');
const G = require('./lib/gen');

const DIMS = ['C', 'O', 'BC', 'AC', 'EC', 'EL', 'SEI'];
const isTs = (file) => /\.(ts|tsx|mts|cts)$/.test(file);

// Removes types. Returns { text, leftovers } or { error }.
// Some TypeScript syntax is not only a type and cannot be blanked: enums, namespaces, constructor parameter
// properties (`constructor(private readonly x: T)`), `<T>x` casts. ts-blank-space leaves those in place and reports
// them; `leftovers` lists the lines they are on. That is harmless outside the scored function (the analyzer scores
// each function on its own, and the rest of the file is the same in the human and AI versions), so callers only
// reject a version when a leftover falls inside the function being scored.
function stripTypes(src, fileName) {
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.ESNext, false, kind);
  const leftovers = [];
  const text = blankSourceFile(sf, (node) => leftovers.push({
    line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
    endLine: sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
    text: src.slice(node.getStart(sf), node.getEnd()).split('\n')[0].slice(0, 60),
  }));
  if (text.split('\n').length !== src.split('\n').length) return { error: 'line count changed while stripping types' };
  return { text, leftovers };
}
// Error message if a leftover overlaps lines [from, to] (the scored function), else null.
function leftoverInside(s, from, to) {
  const hit = s.leftovers.filter((l) => l.line <= to && l.endLine >= from);
  return hit.length ? `TypeScript syntax that cannot be stripped inside the function: ${hit.map((l) => `line ${l.line} "${l.text}"`).join('; ')}` : null;
}
const lineCount = (t) => t.split('\n').length;

// Scores one file's text under its own file name (so the analyzer sees the same file type). Returns analyzer rows.
function scoreText(cfg, text, fileName, work) {
  const inDir = path.join(work, 'in');
  fs.rmSync(inDir, { recursive: true, force: true });
  fs.mkdirSync(inDir, { recursive: true });
  const abs = path.join(inDir, fileName);
  fs.writeFileSync(abs, text);
  return C.runAnalyzerOnFile(cfg, abs, path.join(work, 'out'));
}
const metricsAt = (rows, c) => {
  const row = C.pickRow(rows, c.line, c.name);
  return row ? C.analyzerRowToMetrics(row) : null;
};

function scoreProject(cfgFile) {
  const cfg = C.loadConfig(cfgFile);
  let cands;
  try { cands = G.loadCandidates(cfg); } catch { return null; }
  if (!cands.length) return null;
  const outDir = G.outDirOf(cfg, 'anthropic');
  const checks = G.readJsonl(path.join(outDir, 'checks.jsonl'));
  if (!checks.length) { console.log(`${cfg.name}: no checks.jsonl yet, skipped`); return null; }
  const work = path.join(outDir, '.tmp_strip');
  const byId = new Map(cands.map((c) => [c.id, c]));
  const stats = { answers: 0, ts: 0, aiScored: 0, problems: [], typedMismatch: [] };

  // Human versions: score each TypeScript file once (typed again as a check, and stripped).
  const human = new Map(); // id -> { typed, stripped, error }
  const files = [...new Set(cands.filter((c) => isTs(c.file)).map((c) => c.file))];
  for (const file of files) {
    const inFile = cands.filter((c) => c.file === file);
    const { disk } = G.readOriginal(cfg, inFile[0]);
    const typedRows = scoreText(cfg, disk, path.basename(file), work);
    const s = stripTypes(disk, file);
    const strippedRows = s.error ? null : scoreText(cfg, s.text, path.basename(file), work);
    for (const c of inFile) {
      const typed = metricsAt(typedRows, c);
      // The typed score must match the one select.js saved; if not, the analyzer or bounds file differs.
      if (!typed || Math.abs(typed.cts - c.human.cts) > 0.0015) stats.typedMismatch.push(`${c.id} (${c.human.cts} vs ${typed && typed.cts})`);
      const inside = s.error ? null : leftoverInside(s, c.line, c.endLine);
      const stripped = strippedRows && !inside ? metricsAt(strippedRows, c) : null;
      if (inside) stats.problems.push(`${c.id} (human): ${inside}`);
      else if (!s.error && !stripped) stats.problems.push(`${c.id} (human): function not found after stripping`);
      human.set(c.id, { stripped, error: s.error || inside || null, lines: lineCount(disk) });
    }
    if (s.error) stats.problems.push(`${file} (human): ${s.error}`);
  }

  const rows = [];
  for (const rec of checks) {
    const c = byId.get(rec.id);
    if (!c) continue;
    stats.answers++;
    const ts = isTs(c.file);
    const row = {
      project: cfg.name, id: rec.id, sample: rec.sample, file: c.file, lang: ts ? 'ts' : 'js',
      correct: !!rec.correct, parses: !!rec.parses, identical: !!rec.identical, similarity: rec.similarity ?? null,
      human: c.human, humanStripped: ts ? human.get(c.id).stripped : c.human,
      ai: rec.ai || null, aiStripped: ts ? null : rec.ai || null, stripError: ts ? human.get(c.id).error : null,
    };
    if (ts) {
      stats.ts++;
      if (rec.parses && rec.splicedFile) {
        const sp = fs.readFileSync(path.resolve(__dirname, rec.splicedFile), 'utf8');
        const s = stripTypes(sp, c.file);
        // The AI body may be longer or shorter than the original; everything before the function is the same.
        const h = human.get(c.id);
        const aiEnd = c.endLine + (lineCount(sp) - h.lines);
        const inside = s.error ? null : leftoverInside(s, c.line, aiEnd);
        if (s.error || inside) {
          row.stripError = row.stripError || s.error || inside;
          stats.problems.push(`${rec.id} s${rec.sample} (AI): ${s.error || inside}`);
        } else {
          row.aiStripped = metricsAt(scoreText(cfg, s.text, path.basename(c.file), work), c);
          if (row.aiStripped) stats.aiScored++;
          else stats.problems.push(`${rec.id} s${rec.sample} (AI): function not found after stripping`);
        }
      }
    }
    rows.push(row);
  }
  fs.rmSync(work, { recursive: true, force: true });
  fs.writeFileSync(path.join(outDir, 'scores.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

  console.log(`${cfg.name}: ${stats.answers} answers, ${stats.ts} in TypeScript files; ${stats.aiScored} AI answers scored with types stripped`);
  if (stats.typedMismatch.length) console.log(`  WARNING: typed human score differs from candidates.json for ${stats.typedMismatch.length}: ${stats.typedMismatch.slice(0, 5).join(', ')}`);
  for (const p of stats.problems) console.log(`  problem: ${p}`);
  return stats;
}

// One flat CSV for all projects.
function writeCsv() {
  const runs = path.join(__dirname, 'runs');
  const all = [];
  for (const d of fs.readdirSync(runs)) {
    const f = path.join(runs, d, 'generation', 'scores.jsonl');
    if (fs.existsSync(f)) all.push(...G.readJsonl(f));
  }
  if (!all.length) return;
  const versions = [['human', 'human'], ['human_stripped', 'humanStripped'], ['ai', 'ai'], ['ai_stripped', 'aiStripped']];
  const head = ['project', 'id', 'sample', 'file', 'lang', 'correct', 'parses', 'identical', 'similarity', 'strip_error'];
  for (const [p] of versions) head.push(`${p}_cts`, ...DIMS.map((d) => `${p}_${d}_norm`));
  const q = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [head.join(',')];
  for (const r of all) {
    const cells = [r.project, r.id, r.sample, r.file, r.lang, r.correct, r.parses, r.identical, r.similarity, r.stripError];
    for (const [, k] of versions) cells.push(r[k] ? r[k].cts : null, ...DIMS.map((d) => (r[k] ? r[k][`${d}_norm`] : null)));
    lines.push(cells.map(q).join(','));
  }
  const out = path.join(runs, 'scores_all.csv');
  fs.writeFileSync(out, lines.join('\n') + '\n');
  console.log(`\nWrote ${path.relative(__dirname, out)} (${all.length} answers)`);
}

const cfgs = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(__dirname).filter((f) => /^config\..+\.json$/.test(f));
for (const f of cfgs) scoreProject(f);
writeCsv();