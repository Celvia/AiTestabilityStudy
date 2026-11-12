'use strict';
// Shared helpers for generation (generate.js) and the correctness check (check.js).
const fs = require('fs');
const path = require('path');
const C = require('./common');

const PROMPT_VERSION = 'v1';
const MARKER = '{ /* BODY REMOVED */ }';

// ---------- files ----------
function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}
function appendJsonl(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(obj) + '\n');
}

// Where this stage's outputs go. Mock runs are kept apart so they can never mix with real ones.
function outDirOf(cfg, provider) {
  return path.join(cfg.runDir, provider === 'mock' ? 'generation_mock' : 'generation');
}

// Candidates of one project, optionally limited to the ids listed in a pilot file.
function loadCandidates(cfg, idsFile) {
  let cands = JSON.parse(fs.readFileSync(path.join(cfg.runDir, 'candidates.json'), 'utf8'));
  if (idsFile) {
    const wanted = JSON.parse(fs.readFileSync(idsFile, 'utf8'));
    const ids = new Set(wanted.filter((w) => w.repo === cfg.name).map((w) => w.id));
    cands = cands.filter((c) => ids.has(c.id));
  }
  return cands;
}

// ---------- the original file ----------
// Reads the file the function lives in and checks it is exactly the file Person A selected from.
// `text` is the version the offsets (bodyStart/bodyEnd) refer to; `eol` is how the file is stored on disk.
// (On Windows, Git may check files out with CRLF line endings; the offsets were computed on one of the two.)
function readOriginal(cfg, c) {
  const abs = path.join(cfg.repoDir, c.file);
  const disk = fs.readFileSync(abs, 'utf8');
  if (C.sha1(disk) === c.fileHash) return { abs, disk, text: disk, eol: null };
  const lf = disk.replace(/\r\n/g, '\n');
  if (C.sha1(lf) === c.fileHash) return { abs, disk, text: lf, eol: disk.includes('\r\n') ? '\r\n' : null };
  const crlf = lf.replace(/\n/g, '\r\n');
  if (C.sha1(crlf) === c.fileHash) return { abs, disk, text: crlf, eol: '\n' };
  throw new Error(`${c.file} does not match the selected version (fileHash). Check out the commit listed in NOTES.md and make sure the file has no local changes.`);
}
// Converts text back to the line endings the file uses on disk.
function toDiskEol(text, eol) {
  if (eol === '\r\n') return text.replace(/\r?\n/g, '\r\n');
  if (eol === '\n') return text.replace(/\r\n/g, '\n');
  return text;
}

const splice = (text, c, body) => text.slice(0, c.bodyStart) + body + text.slice(c.bodyEnd);

// ---------- prompt ----------
function langOf(file) {
  return /\.(ts|tsx|mts|cts)$/.test(file) ? 'ts' : 'js';
}
function buildPrompt(cfg, c, template, original) {
  const masked = splice(original.text.replace(/\r\n/g, '\n'), shiftForLf(original.text, c), MARKER);
  const fill = {
    REPO: cfg.name.replace('__', '/'),
    FILE: c.file,
    NAME: c.name,
    MARKER: '`' + MARKER + '`',
    MASKED_FILE: masked,
    LANG: langOf(c.file),
    SIGNATURE: c.sigText,
    DOC: c.doc || '',
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in fill ? fill[k] : m));
}
// Offsets of the function in the LF version of the text (the prompt always uses LF).
function shiftForLf(text, c) {
  if (!text.includes('\r\n')) return c;
  const crBefore = (i) => (text.slice(0, i).match(/\r\n/g) || []).length;
  return { ...c, bodyStart: c.bodyStart - crBefore(c.bodyStart), bodyEnd: c.bodyEnd - crBefore(c.bodyEnd) };
}

// ---------- getting the body out of the answer ----------
// Returns { body, how } where how is: 'body' (as asked), 'from_function' (the model repeated the whole
// function; its body is taken), 'wrapped' (statements without braces; braces added) or 'failed' (body null).
function extractBody(answer, c, original) {
  const blocks = [...answer.matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const code = (blocks.length ? blocks[blocks.length - 1] : answer).trim();
  const ok = (body) => checkSplice(original, c, body).ok;

  if (code.startsWith('{') && ok(code)) return { body: code, how: 'body' };

  // The model wrote the whole function: parse it on its own and take the body of the function with the same name.
  for (const snippet of [code, `class __X__ {\n${code}\n}`]) {
    try {
      const { fns } = C.listFunctions(snippet, c.file);
      const f = fns.find((x) => x.name === c.name) || (fns.length === 1 ? fns[0] : null);
      if (f) {
        const body = snippet.slice(f.bodyStart, f.bodyEnd);
        if (ok(body)) return { body, how: 'from_function' };
      }
    } catch (e) { /* not parseable on its own */ }
  }

  const wrapped = `{\n${code}\n}`;
  if (!code.startsWith('{') && ok(wrapped)) return { body: wrapped, how: 'wrapped' };
  return { body: null, how: 'failed' };
}

// The spliced file must parse, and the function must still be found at the same place with the same name.
function checkSplice(original, c, body) {
  const text = splice(original.text, c, body);
  try {
    const { fns } = C.listFunctions(text, c.file);
    const f = fns.find((x) => x.fnStart === c.fnStart && x.bodyStart === c.bodyStart);
    if (!f) return { ok: false, text, error: 'function not found at the same position after splicing' };
    if (f.name !== c.name) return { ok: false, text, error: `function name changed to ${f.name}` };
    if (f.bodyEnd !== c.bodyStart + body.length) return { ok: false, text, error: 'body boundaries changed after splicing' };
    return { ok: true, text };
  } catch (e) {
    return { ok: false, text, error: `parse error: ${e.message.split('\n')[0]}` };
  }
}

module.exports = {
  PROMPT_VERSION, MARKER, readJsonl, appendJsonl, outDirOf, loadCandidates, readOriginal, toDiskEol,
  splice, buildPrompt, extractBody, checkSplice, langOf,
};
