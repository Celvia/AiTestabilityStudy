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
3. Create `.env` in this folder (it is in `.gitignore`):
   ```
   GITHUB_TOKEN=...          # only for fetch_repos.js: fine-grained token with public read access
   ANTHROPIC_API_KEY=...     # only for generate.js
   ```
4. For the charts and the length analysis: `pip install numpy pandas scipy statsmodels matplotlib`.

## Files
| File | Purpose |
|---|---|
| `fetch_repos.js` | Searches GitHub, screens projects, clones accepted ones, counts their usable functions, writes a config per project. Logs every decision to `runs/repo_screening.json`. |
| `select.js` | Selects the functions in one project. `--scout` gives a quick count without running tests. |
| `lib/common.js` | Helpers: finding functions (Babel), git blame, AI-trace check, coverage, CTS analyzer. |
| `lib/runner.js` | Runs a command with a time limit and stops it cleanly if it hangs. |
| `status.js` | Prints the progress of `fetch_repos.js`. |
| `config.<owner>__<name>.json` | Settings for one project: paths, test / compile / coverage commands, model cutoff. |
| `runs/` | All outputs (see `DATA_COLLECTION.md`). |
| `dataset.js` | Prints the final dataset from the files on disk, so the numbers always match the files (`--stages`: functions left after each filter; `--list`: every selected function). |
| `DATA_COLLECTION.md` | Data collection notes: the reason for each rule, every dropped project and why, the commit of each project, and threats to validity for selection. |
| `prompts/v1.txt` | The prompt template used for every function. |
| `lib/gen.js` | Generation helpers: builds the prompt, extracts the body from an answer, splices it back into the file. |
| `pick_pilot.js` | Picks the pilot functions (fixed number per project, spread over each project's CTS range; no randomness). Writes `pilot.json`. |
| `generate.js` | Asks the model to rewrite the body of every selected function (3 answers each). Resumable. |
| `check.js` | Checks every answer: splices it in, runs the type check and the project's tests, restores the project. Resumable. |
| `flake_check.js` | Flags failed answers that may be caused by the machine (timeouts, system errors, slow runs, identical code with different results). `--reset` removes them so `check.js` re-checks them. |
| `summarize.js` | One table of generation and correctness results over all projects. |
| `score_stripped.js` | Scores every function with TypeScript types removed (human and AI) and writes `runs/scores_all.csv`. |
| `make_charts.py` | The two charts used in the presentation (correctness by project, similarity histogram). |
| `analysis/length_bc.py` | Checks whether the AI's extra branching comes from longer code (lines, branches, branches per line). |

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
node dataset.js                                         # one row per project + total (Table I of the paper)
node dataset.js --stages                                # functions left after each filter (Section III-A of the paper)
```
**3. Pilot (optional):** a small run on 10 functions to test the pipeline first.
```bash
node pick_pilot.js 10 pilot.json
node --env-file=.env generate.js config.<owner>__<name>.json --ids pilot.json
node check.js config.<owner>__<name>.json --ids pilot.json --score
```
To test the harness without any API calls, add `--mock` to both commands: the developer's own body is used as the "answer", so every answer should pass. Mock output goes to `generation_mock/` and never mixes with real results.

**4. Generate and check every project.** Every project's tests must pass first (`check.js` runs them once as a baseline and stops if they fail).
```bash
for cfg in config.*.json; do
  node.exe --env-file=.env generate.js "$cfg" 2>&1 | tee -a run_log.txt
  node.exe check.js "$cfg" --score 2>&1 | tee -a run_log.txt
done
node flake_check.js          # failures that may come from the machine
node summarize.js            # one table over all projects
```
Both scripts are resumable: after a crash or Ctrl+C, run the loop again and only the missing answers are done. If the computer crashed during `check.js`, first run `git -C repos/<name> status --short` and restore any changed file with `git -C repos/<name> checkout -- <file>`.

**5. Score with TypeScript types removed:**
```bash
node score_stripped.js       # all projects; writes runs/<project>/generation/scores.jsonl and runs/scores_all.csv
```

**6. Charts and length analysis:**
```bash
python make_charts.py
python analysis/length_bc.py
```

## Method (summary; the reason for each rule is in `DATA_COLLECTION.md` → "Design decisions")
**Project screening** (`fetch_repos.js`):
- **Search:** JavaScript or TypeScript, ≥500 stars, created before 2025-01-01, pushed after 2026-08-01, not archived or a fork; screened in order of stars.
- **Kept if:** it has a supported Node test runner; it is not a monorepo; it has a `src/`, `lib/` or `source/` folder; it has ≥20 non-bot commits since 2026-08-01; ≤10% of those commits name an AI co-author or mention an AI tool; and it has ≥5 usable functions (scout).

**Function selection** (`select.js`), in order:
1. has a block body;
2. has a name;
3. at least 5 lines with a branch or loop;
4. every line written after **2026-08-01** (`git blame -w -C -C`): Claude Sonnet 5.5's training data ends June 2026, plus a 31-day buffer;
5. no commit with an AI trace: bot account, AI email, AI author name, or a `Co-authored-by` line naming an AI tool (Liu et al.);
6. executed by the project's passing tests (coverage);
7. has a doc comment;
8. scored by the CTS analyzer (published bounds).

**Result:** 868 projects screened, 29 accepted, 10 used (14 dropped because their tests do not run reliably on Windows, 5 for likely AI use); 184 functions (127 JS, 57 TS).

## Generation (`generate.js`)
- **Prompt** (`prompts/v1.txt`, the same for every function): the whole file with the function's body replaced by a marker, the unchanged signature, and the developer's doc comment as the specification. It asks for a body that does what the documentation says. It does not mention testing or testability. Its only rules are needed to put the answer back: return only the body in one code block, and add no imports or top-level declarations.
- **Model:** Claude Sonnet 5.5 (`claude-sonnet-5-5`), medium effort, max 8,000 output tokens, set in each config's `llm` block. The model does not accept temperature, so its default sampling is used.
- **3 answers per function**, because the model does not give the same answer twice: 552 answers for 184 functions. The full run, including the 30-answer pilot, cost US$9.94.
- **Body extraction:** the last code block is used. A body is accepted only if the spliced file parses and the function is still found at the same position with the same name. If the model repeats the whole function, the body is taken out of it.
- **Output** (`runs/<project>/generation/`): `prompts/<id>.txt` (the exact prompt), and `generations.jsonl` with one line per answer: `id`, `sample`, `model`, `effort`, `maxTokens`, `promptSha1`, `stopReason`, `usage` (tokens), `extract` (how the body was found), `body` (the extracted body), `raw` (the full answer).

## Correctness check (`check.js`)
- **Baseline:** the original code must pass the project's type check and tests first.
- **For each answer:** splice the AI body in at the exact position of the original; run the type check if the project has one (Leaflet, eslint-plugin-react, konva, ky, refined-github); run the full test suite (10-minute limit). A failed run is repeated once, so one flaky test does not count against the AI. The original file is then restored.
- **Clean project for every answer:** any tracked file a test run changed (for example a test fixture) is reset after each run, so a test run that is cut off cannot break later answers. Files already changed before the run (e.g. a lockfile) are left alone.
- **Correct** = the body parses, the type check passes (where there is one), and the tests pass. An answer that passes the tests but fails the type check is not correct.
- **Near-copy check:** each answer gets a `similarity` to the original body: comments and whitespace removed, both bodies split into tokens, then 1 − (token edit distance ÷ length of the longer one). `identical` means the same text apart from whitespace. The analysis sets aside correct answers that are identical or have similarity ≥ 0.9.
- **Output:** `checks.jsonl`, one line per answer: `parses`, `compiles`, `testsPass`, `testsTimedOut`, `testRuns`, `correct`, `similarity`, `identical`, the last part of any error output, `ai` (CTS with types kept, with `--score`), `repoRestored` (files the tests changed and were reset), and `splicedFile` (the file with the AI body, kept in `spliced/` for scoring).

## Scoring (`score_stripped.js`)
- The CTS analyzer counts TypeScript type-only references (annotations, `as` casts) as external dependencies, so the same code scores lower with types. For the 57 TypeScript functions, types are removed from **both** versions before scoring with `ts-blank-space`, which replaces them with spaces and keeps every line in place, so each score still matches its function by line number. (TypeScript's `transpileModule` removes whole lines and breaks that match.) The tests always ran on the typed code.
- Scored with the same analyzer and the original study's normalization bounds as `select.js`. The script re-scores each human file with types kept and warns if that does not match `candidates.json`.
- If TypeScript syntax that is not only a type (an enum, `private readonly` parameters) falls inside a scored function, that version gets no stripped score and is marked in `strip_error`.
- JavaScript files have no types, so their scores are copied unchanged.
- **Output:** `runs/scores_all.csv`, one row per answer, with `correct`, `identical`, `similarity`, `lang`, and CTS plus the 7 dimension scores for four versions: `human`, `human_stripped`, `ai`, `ai_stripped`. The main analysis uses the `_stripped` columns; the typed columns are the robustness check.

## Analysis (`analysis/analysis_final.py`)
Compares each function's developer version with its AI versions as AI minus human, so a negative difference means the AI version is harder to test (CTS runs from 0 to 1 and 1 means easier to test). It keeps only correct answers, sets aside answers that are identical or have similarity ≥ 0.9, averages each function's remaining answers so every function counts once, and then runs the tests for RQ1 to RQ3. The main result uses the `_stripped` columns; the typed columns and a run without the similarity filter are sensitivity checks, and all three configurations run every time.

### Inputs
- `runs/scores_all.csv` (written by `score_stripped.js`);
- `runs/<project>/candidates.json` (function attributes and developer code: used for the RQ3 groups and the code inspection);
- `runs/<project>/generation/checks.jsonl` (paths of the spliced AI files: used for the code inspection).

### How to run
Run from the repository root.
```bash
python analysis/analysis_final.py
```

### Output files (`analysis_final_out/`)
| File | Contents |
|---|---|
| `console_output.txt` | The full printout of a run (also includes the funnel counts) |
| `funnel.csv` | Answers and functions kept at each step, per configuration |
| `results_main.csv` | Main result, per metric (CTS and the seven dimensions): medians, means with 95% intervals, down/up/unchanged counts, paired t-test, Wilcoxon test, effect sizes, Holm-adjusted p-values |
| `results_typed.csv`, `results_nofilter.csv` | The same table for the two sensitivity configurations |
| `paired_main.csv`, `paired_typed.csv`, `paired_nofilter.csv` | One row per function: developer and averaged AI scores, answers used, similarity, language and function attributes |
| `sensitivity_cts.csv` | Overall CTS under the three configurations |
| `sensitivity_all_metrics.csv` | All metrics under the three configurations |
| `by_project_main.csv` | CTS difference per project |
| `leave_one_project_out_main.csv` | CTS difference with each project left out in turn |
| `by_category_main.csv` | CTS difference by language, context level, async and function kind (RQ3) |
| `group_tests_main.csv`, `pairwise_main.csv` | Tests of whether those groups differ, and pairwise comparisons (RQ3) |
| `low_group_main.csv` | RQ1: how many developer and AI functions fall in the low-testability group |
| `bc_inspection_main.md`, `bc_inspection_main.csv` | The functions with the largest BC drop: developer and AI code side by side, with rough construct counts |
| `bc_pattern_labels.csv` | The main pattern we assigned by hand to each of those 20 functions after reading the code (DEFENSIVE, RESTRUCTURE, IMPERATIVE, SCOPE). Not written by the script, so re-running the analysis does not change it |
| `bc_inspection_summary_main.csv` | Rough construct counts (`if`, loops, `&&`/`\|\|`/`??`, nesting) over those functions |
| `dimension_diffs_main.png` | Figure: per-function difference for each CTS dimension |
| `cts_diff_by_project_main.png` | Figure: overall CTS difference by project |
| `diff_vs_human_cts_main.png` | Only with `--regression-plot` |
