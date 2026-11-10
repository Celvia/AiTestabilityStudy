'use strict';
// Shared helpers for the pipeline: config, shell, Babel function extraction,
// git blame, token similarity, CSV parsing, and the CTS analyzer wrapper.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const t = require('@babel/types');

// Load API keys etc. from a local .env file (KEY=VALUE per line). The .env file is in .gitignore: never commit it.
(function loadDotEnv() {
  const f = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^["']|["']$/g, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const slug = (s) => s.replace(/[^A-Za-z0-9._-]+/g, '_');

// ---------- shell ----------
function sh(cmd, opts = {}) {
  const runner = path.join(__dirname, 'runner.js');
  const r = spawnSync(process.execPath, [runner, String(opts.timeout || 600000), opts.cwd || process.cwd(), cmd], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...(opts.env || {}) },
  });
  try {
    const j = JSON.parse(r.stdout);
    return { code: j.code, out: j.out, timedOut: j.timedOut };
  } catch (e) {
    return { code: -1, out: (r.stdout || '') + (r.stderr || ''), timedOut: false };
  }
}

// Runs git directly (no shell, no output limit). Used for git blame / log / show, whose output can be very long.
function git(repoDir, args) {
  const r = spawnSync('git', args, { cwd: repoDir, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  return { code: r.status === null ? -1 : r.status, out: (r.stdout || '') + (r.status ? r.stderr || '' : '') };
}

// ---------- config ----------
function loadConfig(cfgPath) {
  const full = path.resolve(cfgPath);
  const cfg = JSON.parse(fs.readFileSync(full, 'utf8'));
  const base = path.dirname(full);
  const abs = (x) => (x ? path.resolve(base, x) : x);
  cfg.repoDir = abs(cfg.repoDir);
  cfg.runDir = abs(cfg.runDir || `./runs/${cfg.name}`);
  cfg.analyzerDir = abs(cfg.analyzerDir);
  cfg.boundsFile = abs(cfg.boundsFile);
  const d = {
    set: 'post-cutoff', // 'post-cutoff' (main study) or 'pre-2021' (contamination check)
    conditions: ['baseline'],
    minSloc: 5,
    requireReachable: false,
    requireDocOrSpec: true,
    excludeAiCommits: true,
    bufferDays: 0,
    postCutoffShare: 1.0,
    flakyChecks: 2,
    sampleSize: 200,
    seed: 42,
    testTimeoutSec: 600,
    maxShownTests: 3,
    srcGlobs: ['src/**/*.{ts,js}'],
    testGlobs: ['**/*.test.{ts,js}', '**/*.spec.{ts,js}', 'test/**/*.{ts,js}'],
    analyzerExclude: ['**/node_modules/**'],
    compileCommand: null,
    affectedTestCommand: null,
    llm: { provider: 'mock', model: 'claude-sonnet-4-6', effort: 'medium', temperature: null, maxTokens: 8000 },
  };
  for (const k of Object.keys(d)) if (cfg[k] === undefined) cfg[k] = d[k];
  cfg.llm = { ...d.llm, ...(cfg.llm || {}) };
  if (cfg.conditions.length !== 1 || cfg.conditions[0] !== 'baseline') {
    throw new Error('This study uses ONE prompt condition: "conditions": ["baseline"] (see the literature review).');
  }
  return cfg;
}

// ---------- parsing ----------
function parseSource(src, file) {
  const isTs = /\.(ts|tsx|mts|cts)$/.test(file);
  const plugins = isTs ? ['typescript', 'decorators-legacy'] : ['jsx', 'decorators-legacy'];
  if (/\.tsx$/.test(file)) plugins.push('jsx');
  return parser.parse(src, {
    sourceType: 'unambiguous',
    plugins,
    errorRecovery: false,
    allowReturnOutsideFunction: true,
    allowImportExportEverywhere: true,
    allowAwaitOutsideFunction: true,
  });
}

const BUILTIN_GLOBALS = new Set([
  'Object', 'Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Error', 'TypeError',
  'RangeError', 'Promise', 'JSON', 'Math', 'Number', 'String', 'Boolean', 'Symbol', 'BigInt',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'undefined', 'NaN', 'Infinity', 'Buffer', 'Reflect',
]);

function rootIdent(node) {
  let n = node;
  while (n) {
    if (t.isIdentifier(n)) return n;
    if (t.isMemberExpression(n) || t.isOptionalMemberExpression(n)) n = n.object;
    else if (t.isCallExpression(n) || t.isOptionalCallExpression(n)) n = n.callee;
    else if (t.isTSNonNullExpression(n) || t.isTSAsExpression(n)) n = n.expression;
    else return null;
  }
  return null;
}

function scopeInside(scope, fnScope) {
  for (let s = scope; s; s = s.parent) if (s === fnScope) return true;
  return false;
}

function fnName(p) {
  const n = p.node;
  const par = p.parent;
  if (n.id && n.id.name) return n.id.name;
  if ((t.isObjectMethod(n) || t.isClassMethod(n)) && !n.computed) {
    if (t.isIdentifier(n.key)) return n.key.name;
    if (t.isStringLiteral(n.key)) return n.key.value;
  }
  if (t.isVariableDeclarator(par) && t.isIdentifier(par.id)) return par.id.name;
  if (t.isAssignmentExpression(par)) {
    const l = par.left;
    if (t.isMemberExpression(l) && !l.computed && t.isIdentifier(l.property)) return l.property.name;
    if (t.isIdentifier(l)) return l.name;
  }
  if (t.isObjectProperty(par) && !par.computed && t.isIdentifier(par.key)) return par.key.name;
  if (t.isClassProperty(par) && t.isIdentifier(par.key)) return par.key.name;
  return null;
}

function cleanComment(c) {
  if (c.type === 'CommentBlock') {
    return c.value.split('\n').map((l) => l.replace(/^\s*\*+ ?/, '').trimEnd()).join('\n').trim();
  }
  return c.value.trim();
}

function docComment(p) {
  const startLine = p.node.loc.start.line;
  let q = p;
  for (let i = 0; i < 5 && q && q.node && q.node.type !== 'Program'; i++, q = q.parentPath) {
    const lc = q.node.leadingComments;
        if (lc && lc.length) {
      const c = lc[lc.length - 1];
      if (!c.loc || c.loc.end.line < startLine - 2) return null;
      if (c.type === 'CommentBlock') return cleanComment(c);
      // A `//` comment over several lines is one comment per line: join the lines that touch each other.
      const lines = [cleanComment(c)];
      for (let j = lc.length - 2; j >= 0; j--) {
        const prev = lc[j], next = lc[j + 1];
        if (prev.type !== 'CommentLine' || prev.loc.end.line !== next.loc.start.line - 1) break;
        lines.unshift(cleanComment(prev));
      }
      return lines.join('\n');
    }
  }
  return null;
}

function sigStart(p) {
  const n = p.node;
  const par = p.parent;
  if (t.isExportNamedDeclaration(par) || t.isExportDefaultDeclaration(par)) return par.start;
  if (t.isFunctionExpression(n) || t.isArrowFunctionExpression(n)) {
    const stmt = p.getStatementParent();
    if (stmt && (t.isVariableDeclaration(stmt.node) || t.isExpressionStatement(stmt.node)) && stmt.node.start <= n.start) {
      return stmt.node.start;
    }
    if (stmt && t.isExportNamedDeclaration(stmt.node)) return stmt.node.start;
  }
  return n.start;
}

function slocOf(src, start, end, comments) {
  let text = '';
  let pos = start;
  for (const c of comments) {
    if (c.end <= start || c.start >= end) continue;
    text += src.slice(pos, Math.max(pos, c.start));
    pos = Math.max(pos, c.end);
  }
  text += src.slice(pos, end);
  return text.split('\n').filter((l) => l.trim().length > 0).length;
}

function metricsOf(p, src, comments) {
  let cc = 1;
  p.traverse({
    IfStatement() { cc++; },
    ConditionalExpression() { cc++; },
    ForStatement() { cc++; }, ForInStatement() { cc++; }, ForOfStatement() { cc++; },
    WhileStatement() { cc++; }, DoWhileStatement() { cc++; },
    SwitchCase(c) { if (c.node.test) cc++; },
    CatchClause() { cc++; },
    LogicalExpression() { cc++; },
  });
  return {
    sloc: slocOf(src, p.node.body.start, p.node.body.end, comments),
    cc,
    params: p.node.params.length,
  };
}

// Non-trivial = has at least one branch or loop (literature review: "5+ lines with a branch or loop").
function hasBranchOrLoop(p) {
  let found = false;
  const mark = () => { found = true; };
  p.traverse({
    IfStatement: mark, ConditionalExpression: mark, SwitchStatement: mark, CatchClause: mark,
    ForStatement: mark, ForInStatement: mark, ForOfStatement: mark, WhileStatement: mark, DoWhileStatement: mark,
  });
  return found;
}

// RQ3: how much outside context a function depends on (adapted from CoderEval's runnable levels, Yu et al. ICSE'24).
//   self_contained : only its parameters, local variables and JavaScript built-ins (Math, JSON, Array, ...)
//   library        : also uses Node/browser globals (process, console, fetch, setTimeout, ...) or external packages
//   file           : also uses other declarations from the SAME file (module variables, helper functions) or `this`
//   project        : also uses something imported from ANOTHER file of the project (relative or alias import)
// The highest level reached wins. Type-only references (TypeScript types) are ignored.
const LEVELS = ['self_contained', 'library', 'file', 'project'];
function importSourceOf(binding) {
  const bp = binding.path;
  if (binding.kind === 'module' && bp.parentPath && bp.parentPath.node.source) return bp.parentPath.node.source.value;
  if (bp.isVariableDeclarator() && bp.node.init) {
    let init = bp.node.init;
    if (t.isMemberExpression(init)) init = init.object; // require('x').y
    if (t.isCallExpression(init) && t.isIdentifier(init.callee, { name: 'require' }) && t.isStringLiteral(init.arguments[0])) {
      return init.arguments[0].value;
    }
  }
  return null;
}
const isProjectImport = (src) => /^(\.|\/|@\/|~\/|#)/.test(src);
function contextLevelOf(p) {
  let level = 0;
  const counts = { library: 0, file: 0, project: 0 };
  const raise = (name) => { counts[name]++; level = Math.max(level, LEVELS.indexOf(name)); };
  const selfName = fnName(p);
  p.traverse({
    ThisExpression(tp) {
      // `this` inside an arrow function still refers to the outer object/class
      const owner = tp.getFunctionParent();
      if (owner === p || (owner && owner.isArrowFunctionExpression())) raise('file');
    },
    Identifier(ip) {
      if (!ip.isReferencedIdentifier()) return;
      if (ip.findParent((q) => q.isTSType() || q.isTSTypeAnnotation() || q.isTSTypeParameterInstantiation())) return;
      const name = ip.node.name;
      const b = ip.scope.getBinding(name);
      if (!b) {
        if (BUILTIN_GLOBALS.has(name)) return;
        raise('library'); // console, process, window, fetch, setTimeout, require, ...
        return;
      }
      if (scopeInside(b.scope, p.scope) && b.path !== p) return; // parameter or local
      if (name === selfName) return; // recursion
      const src = importSourceOf(b);
      if (src !== null) raise(isProjectImport(src) ? 'project' : 'library');
      else raise('file');
    },
  });
  return { level: LEVELS[level], counts };
}

// Returns all functions that have a block body (other forms cannot be body-swapped).
function listFunctions(src, file) {
  const ast = parseSource(src, file);
  const comments = ast.comments || [];
  const fns = [];
  traverse(ast, {
    Function(p) {
      const n = p.node;
      if (!t.isBlockStatement(n.body) || n.generator) return;
      if (t.isClassMethod(n) && ['constructor', 'get', 'set'].includes(n.kind)) return;
      const m = metricsOf(p, src, comments);
      const ss = sigStart(p);
      fns.push({
        name: fnName(p),
        line: n.loc.start.line,
        endLine: n.loc.end.line,
        fnStart: n.start,
        fnEnd: n.end,
        bodyStart: n.body.start,
        bodyEnd: n.body.end,
        sigText: src.slice(ss, n.body.start).trim(),
        doc: docComment(p),
        isAsync: !!n.async,
        kind: n.type,
        branchOrLoop: hasBranchOrLoop(p),
        context: contextLevelOf(p),
        ...m,
      });
    },
  });
  return { fns, ast };
}

function importsText(src, ast, maxLines = 40) {
  const lines = [];
  for (const node of ast.program.body) {
    if (t.isImportDeclaration(node)) lines.push(src.slice(node.start, node.end).replace(/\s*\n\s*/g, ' '));
    else if (t.isVariableDeclaration(node) && /\brequire\(/.test(src.slice(node.start, node.end))) {
      lines.push(src.slice(node.start, node.end).replace(/\s*\n\s*/g, ' '));
    }
    if (lines.length >= maxLines) break;
  }
  return lines.join('\n');
}

// Finds `it(...)` / `test(...)` blocks that mention a function name.
function testBlocksMentioning(src, file, name) {
  const ast = parseSource(src, file);
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  const out = [];
  traverse(ast, {
    CallExpression(c) {
      const callee = c.node.callee;
      if (!t.isIdentifier(callee) || !['it', 'test'].includes(callee.name)) return;
      const fn = c.node.arguments[1];
      if (!fn || !(t.isFunction(fn))) return;
      const text = src.slice(c.node.start, c.node.end);
      if (!re.test(text)) return;
      const title = t.isStringLiteral(c.node.arguments[0]) ? c.node.arguments[0].value : '';
      out.push({ start: c.node.start, calleeEnd: callee.end, text, title });
    },
  });
  return out;
}

// ---------- git ----------
// AI-authored commit traces, following Liu et al. (2026), "Debt behind the AI boom":
//   1. bot_account     : author/committer is a bot account (name or email contains "[bot]")
//   2. ai_email        : author/committer email belongs to an AI tool (e.g. noreply@anthropic.com, ...Copilot@users.noreply.github.com)
//   3. ai_author_name  : author/committer name is an AI tool (e.g. "Claude", "Copilot", "Cursor Agent", "Devin")
//   4. coauthor_ai     : a "Co-authored-by:" line in the message names an AI tool
// A function is excluded if ANY commit that touched its lines shows ANY trace.
const AI_TOOLS = 'claude|anthropic|copilot|openai|chatgpt|gpt-?\\d|codex|cursor|gemini|jules|devin|aider|codeium|windsurf|openhands|sweep|tabnine|amazon ?q|qodo';
const TRACE_RE = {
  bot_account: /\[bot\]/i,
  ai_email: new RegExp(`<[^>]*(${AI_TOOLS})[^>]*>`, 'i'),
  ai_author_name: new RegExp(`^\\s*(${AI_TOOLS})\\b[^<]*<`, 'i'),
  coauthor_ai: new RegExp(`co-authored-by:[^\\n]*(${AI_TOOLS})`, 'i'),
};

// copies=true adds "-C -C" (follow code moved/copied from other files: slower, but gives the TRUE origin date).
// Without it the dates can only be the same or NEWER, so a fast run without -C is a safe pre-check.
function blameInfo(repoDir, relFile, start, end, copies = true) {
  const args = ['blame', '--line-porcelain', '-w', ...(copies ? ['-C', '-C'] : []), '-L', `${start},${end}`, '--', relFile];
  const r = git(repoDir, args);
  if (r.code !== 0) return null;
  const shas = new Set();
  let minTime = Infinity;
  let maxTime = 0;
  const times = [];
  for (const line of r.out.split('\n')) {
    let m;
    if ((m = line.match(/^([0-9a-f]{40}) \d+ \d+/))) shas.add(m[1]);
    else if ((m = line.match(/^committer-time (\d+)/))) {
      const v = Number(m[1]);
      minTime = Math.min(minTime, v);
      maxTime = Math.max(maxTime, v);
      times.push(v);
    }
  }
  return { shas: [...shas], minTime, maxTime, times };
}

const _aiCache = new Map();
// Returns the list of AI traces found in one commit ([] = none). Uncommitted lines count as untrusted.
function commitAiTraces(repoDir, sha) {
  if (/^0+$/.test(sha)) return ['uncommitted'];
  if (_aiCache.has(sha)) return _aiCache.get(sha);
  const r = git(repoDir, ['show', '-s', '--format=%an <%ae>%n%cn <%ce>%n%B', sha]);
  const lines = r.out.split('\n');
  const people = lines.slice(0, 2); // "author <email>", "committer <email>"
  const message = lines.slice(2).join('\n');
  const found = [];
  if (people.some((l) => TRACE_RE.bot_account.test(l))) found.push('bot_account');
  if (people.some((l) => TRACE_RE.ai_email.test(l))) found.push('ai_email');
  if (people.some((l) => TRACE_RE.ai_author_name.test(l))) found.push('ai_author_name');
  if (TRACE_RE.coauthor_ai.test(message)) found.push('coauthor_ai');
  _aiCache.set(sha, found);
  return found;
}
const commitLooksAi = (repoDir, sha) => commitAiTraces(repoDir, sha).length > 0;

// ---------- similarity ----------
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}
function tokens(text) {
  return (stripComments(text).match(/[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|"[^"]*"|'[^']*'|`[^`]*`|[^\s\w]/g) || []).slice(0, 4000);
}
function tokenSimilarity(a, b) {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length && !y.length) return 1;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}

// ---------- csv + analyzer ----------
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQ = false;
      else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift() || [];
  return rows.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

const DIMS = ['C', 'O', 'BC', 'AC', 'EC', 'EL', 'SEI'];
function analyzerRowToMetrics(row) {
  const o = { cts: Number(row.CTS), er: Number(row.ER) };
  for (const d of DIMS) {
    o[`${d}_norm`] = Number(row[`${d}_norm`]);
    o[`${d}_score`] = Number(row[`${d}_score`]);
  }
  return o;
}

// Runs the CTS analyzer on ONE file with the fixed (published) normalization bounds.
function runAnalyzerOnFile(cfg, absFile, tmpDir) {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  const ex = cfg.analyzerExclude.map((g) => `"${g}"`).join(' ');
  const cmd = `node "${path.join(cfg.analyzerDir, 'dist', 'index.js')}" --paths "${absFile}" --out "${tmpDir}" --bounds-file "${cfg.boundsFile}"`;
  const r = sh(cmd, { cwd: cfg.analyzerDir, timeout: 120000 });
  if (!/Loaded global bounds/.test(r.out)) {
    throw new Error(`Analyzer did not load the global bounds file (scores would not be comparable).\n${r.out.slice(-800)}`);
  }
  const csv = path.join(tmpDir, 'functions.csv');
  if (!fs.existsSync(csv)) return [];
  void ex;
  return parseCsv(fs.readFileSync(csv, 'utf8'));
}

function pickRow(rows, line, name) {
  const same = rows.filter((r) => Number(r.line) === line);
  if (!same.length) return null;
  return same.find((r) => r.function === name) || same[0];
}

// ---------- misc ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t1 = Math.imul(a ^ (a >>> 15), 1 | a);
    t1 = (t1 + Math.imul(t1 ^ (t1 >>> 7), 61 | t1)) ^ t1;
    return ((t1 ^ (t1 >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = {
  sha1, slug, sh, git, loadConfig, parseSource, listFunctions, importsText, testBlocksMentioning,
  blameInfo, commitLooksAi, commitAiTraces, tokenSimilarity, parseCsv, analyzerRowToMetrics, runAnalyzerOnFile,
  pickRow, mulberry32, DIMS,
};
