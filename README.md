# An Empirical Study of the Structural Testability of AI-Generated Versus Human-Written JavaScript/TypeScript Code

## Required folder placement
This repo is only the `AiTestabilityStudy` folder. It needs two things that are **not** in the repo:
- the **CTS analyzer** (`JSTestabilityStudy`), cloned **next to** this folder;
- the **studied projects**, cloned into `repos/` inside this folder (ignored by Git, see `.gitignore`).

```
<any folder>/
  AiTestabilityStudy/         this repo
    repos/<owner>__<name>/    studied projects (not in the repo)
  JSTestabilityStudy/         CTS analyzer (not in the repo)
```
The configs point to them with relative paths (`./repos/...` and `../JSTestabilityStudy`), so they must be placed like this.

## Setup (Windows, Git Bash)
1. Install Node.js (LTS), Git for Windows (Git Bash) and Python 3. Use the **Git Bash** terminal for all commands.
2. ```bash
   mkdir -p /c/workspace && cd /c/workspace
   git clone https://github.com/Celvia/AiTestabilityStudy.git
   git clone https://github.com/SEatSFU/JSTestabilityStudy.git
   cd JSTestabilityStudy && npm install && npx tsc && cd ..
   cd AiTestabilityStudy && npm install
   ```
3. For `fetch_repos.js` only: create `.env` with `GITHUB_TOKEN=...` (a fine-grained token with public read access). `.env` is in `.gitignore`.

## Files
| File | Purpose |
|---|---|
| `fetch_repos.js` | Searches GitHub, screens projects, clones accepted ones, counts their usable functions, writes a config per project. Logs every decision to `runs/repo_screening.json`. |
| `select.js` | Selects the functions in one project. `--scout` gives a quick count without running tests. |
| `lib/common.js` | Helpers: finding functions (Babel), git blame, AI-trace check, coverage, CTS analyzer. |
| `lib/runner.js` | Runs a command with a time limit and stops it cleanly if it hangs. |
| `status.js` | Prints the progress of `fetch_repos.js`. |
| `config.<owner>__<name>.json` | Settings for one project: paths, test / compile / coverage commands, model cutoff. |
| `runs/` | All outputs (see `NOTES.md`). |
| `refresh_docs.js` | Re-reads the doc comment of every selected function after the doc-comment fix (changes only `doc` in `candidates.json`; no tests re-run). |

## How to run
**1. Screen projects** (GitHub search, in order of stars; resumes from the existing log):
```bash
node --env-file=.env fetch_repos.js
node --env-file=.env fetch_repos.js --repo owner/name    # screen named projects with the same checks
node status.js                                           # progress
```
**2. Select functions in one project** (its tests must pass first):
```bash
cd repos/<owner>__<name> && npm install && npm test && cd ../..
node select.js config.<owner>__<name>.json --scout      # quick count, no tests
node select.js config.<owner>__<name>.json              # full selection: tests + coverage + CTS
```

## Method (summary; the reason for each rule is in `NOTES.md` → "Design decisions")
**Project screening** (`fetch_repos.js`):
- **Search:** JavaScript or TypeScript, ≥500 stars, created before 2025-01-01, pushed after 2026-08-01, not archived or a fork; screened in order of stars.
- **Kept if:** it has a supported Node test runner; it is not a monorepo; it has a `src/`, `lib/` or `source/` folder; it has ≥20 non-bot commits since 2026-08-01; ≤10% of those commits name an AI co-author; and it has ≥5 usable functions (scout).

**Function selection** (`select.js`), in order:
1. has a block body;
2. has a name;
3. at least 5 lines with a branch or loop;
4. every line written after **2026-08-01** (`git blame -w -C -C`): Claude Sonnet 5.5's training data ends June 2026, plus a 31-day buffer;
5. no commit with an AI trace: bot account, AI email, AI author name, or a `Co-authored-by` line naming an AI tool (Liu et al.);
6. executed by the project's passing tests (coverage);
7. has a doc comment;
8. scored by the CTS analyzer (published bounds).