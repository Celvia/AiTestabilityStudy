# Data collection notes

## Summary
- **868 projects screened** (by GitHub search in four runs, plus 2 named with `--repo`); **29 accepted**.
- Batch 1 (runs 1–2): 11 accepted, 5 ran reliably on Windows, then react-grid-layout was dropped (too many commits mentioning AI tools).
- Batch 2 (run 3): 3 accepted; web-llm and ky were added, apexcharts was dropped (see "Projects dropped").
- Batch 3 (run 4, JavaScript projects only): 15 accepted; eslint-plugin-react, pdfkit, i18next and konva were added. 3 were dropped by judgement (Node-Media-Server, Surfingkeys, AlgerMusicPlayer) and 8 because their tests could not run reliably here.
- **Final: 184 functions from 10 projects** (127 JavaScript, 57 TypeScript), above the planned minimum of 100.
- `node dataset.js` prints this table from the files in the repo (`--list` for every function, `--stages` for the filter counts), so the numbers always match the data.
- Model: Claude Sonnet 5.5 (training data cutoff June 2026). Every selected function was written after 2026-08-01.

## Selected functions
| Project | Functions | Commit used | Test runner | Notes |
|---|---|---|---|---|
| Leaflet/Leaflet | 27 | f5bc2297333c83f7c8018039112a05a087b25e4d | Vitest (headless browser) | needs `npx playwright install chromium` |
| stylelint/stylelint | 64 | a84cea3b3e93df48bcd1e6a3375968fd4ef0521c | node test + c8 | `lib/testUtils` excluded (test helpers); `compileCommand` is `null` because the original code already fails `tsc` |
| oldj/SwitchHosts | 9 | 7c8eaa50a6c45dde8ce7614c5659747000b36671 | Vitest (unit tests only) | install with `npm install --ignore-scripts` + `@vitest/coverage-v8` (`--no-save`); `test/common/normalize.test.ts` excluded (fails on Windows: `\r\n` vs `\n`) |
| refined-github/refined-github | 2 | aa04100a9bd8ebe8a3ec095f8ca8d212cdcb0142 | Vitest | install with `npm install --ignore-scripts`, then `git restore package-lock.json` |
| mlc-ai/web-llm | 16 | e56c954a187590c404fc19dcf9942df4f002f661 | Jest | `compileCommand` is `null`: `tsc` fails on the original project because two type packages in `node_modules` clash (`@types/serviceworker` and the DOM / web-worker types); none of the errors are in web-llm's code |
| sindresorhus/ky | 11 | 3541888878c4d303a8bc2ad61815f4e048f55a5d | ava + c8 | `test/browser.ts` excluded (it tests the built `distribution/` bundle in Playwright browsers, not `source/`); `--concurrency=1` (timing tests fail on Windows when test files run in parallel; 3 of 3 runs passed with it); `"coverageBy": "statements"` (see "Pipeline fixes") |
| jsx-eslint/eslint-plugin-react | 21 | 61b91b61 | Mocha + c8 | tests named "virtual filename" skipped (`--grep … --invert`; they fail on Windows, and mocha's `--ignore` does not match Windows paths); compile check `tsc` |
| konvajs/konva | 19 | bf1927c1 | Mocha + `tsx` + c8 | only the Node tests (napi canvas backend); the browser tests need Chrome through puppeteer and Unix-style commands; test timeout raised to 10 s (one test is slow on Windows); compile check `tsc --noEmit` |
| foliojs/pdfkit | 9 | e42e25b | Vitest | install with `npm install --legacy-peer-deps` + `@vitest/coverage-v8@5.1.1` (`--no-save`), then restore `yarn.lock`; `tests/tools/**` excluded; test timeout 30 s; `compileCommand` is `null` |
| i18next/i18next | 6 | cb3add8c | Vitest | run with `TZ=UTC` (through `cross-env`, since Windows has no `VAR=x` syntax), because date tests depend on the time zone; restore `package-lock.json` after install; `compileCommand` is `null` because `tsc` fails on the project's own type tests and examples |
| **Total** | **184** | | | |

The commit matters: functions are identified by file and line, so a project must be checked out at the commit above
(short hashes for the run-4 projects; `git -C repos/<project> rev-parse HEAD` prints the full one).
Each project's config holds the exact test, compile and coverage commands that were used.

### Filter counts per project (from `runs/<project>/selection_report.json`; `node dataset.js --stages` prints the same counts)
| Stage                          | stylelint | Leaflet | eslint-plugin-react |  konva | web-llm |     ky | pdfkit | SwitchHosts | i18next | refined-github |
|:-------------------------------|----------:|--------:|--------------------:|-------:|--------:|-------:|-------:|------------:|--------:|---------------:|
| 1. functions with a block body |      1535 |     825 |                1371 |    952 |     530 |    111 |    472 |         578 |     196 |           1074 |
| 2. named                       |       944 |     803 |                1154 |    823 |     467 |     64 |    431 |         345 |     135 |            961 |
| 3. ≥5 lines + branch or loop   |       620 |     391 |                 734 |    412 |     303 |     50 |    239 |         225 |      98 |            403 |
| 4. all lines after 2026-08-01  |        67 |      29 |                  25 |     36 |     162 |     14 |     36 |          42 |       6 |             18 |
| 5. no AI commit trace          |        67 |      28 |                  24 |     36 |     162 |     14 |     35 |          42 |       6 |             18 |
| 6. run by passing tests        |        66 |      28 |                  24 |     32 |     158 |     14 |     35 |          28 |       6 |              5 |
| 7. has a doc comment           |        64 |      27 |                  21 |     19 |      17 |     11 |      9 |           9 |       6 |              2 |
| 8. scored by CTS               |    **64** |  **27** |              **21** | **19** |  **16** | **11** |  **9** |       **9** |   **6** |          **2** |

Across all 10 projects: 7,644 functions with a block body → 435 written entirely after the cutoff → 184 selected.
The biggest drop is at stage 4: in older projects most new commits *edit* existing functions, so few functions are written
entirely after the cutoff.

### Check after selection: every commit behind the selected functions
Stage 5 checks the commits that last changed each line (`git blame`). As an extra check for the **first 129 functions
(batches 1–2)**, I listed **every commit that ever changed the lines of each selected function** (`git log -L`, full history) and searched their author, committer and message
for AI tools (Claude, Anthropic, Copilot, Codex, OpenAI, ChatGPT, Gemini, Devin, Aider, Windsurf, Codeium, "generated with/by").

| Project | Functions | Commits behind them | With any AI trace or mention |
|---|---|---|---|
| Leaflet | 27 | 108 | 0 |
| stylelint | 64 | 23 | 0 |
| SwitchHosts | 9 | 7 | 0 |
| refined-github | 2 | 1 | 0 |
| web-llm | 16 | 3 | 0 |
| ky | 11 | 18 | 0 |

The few AI-assisted commits in these projects since the cutoff (Leaflet 4, refined-github 1) changed other code, not the
selected functions. The broad search also matched a few words that are not AI authorship and were checked by hand:
web-llm is a library for running LLMs, so its commits name "mlc-llm", "OpenAI API" (the API format it supports) and
model names such as Gemma; one ky commit names undici's `Agent` class. GitHub lists "claude" as a contributor of SwitchHosts because of 4 commits with
`Co-Authored-By: Claude` from April 2026, before the cutoff; none of those lines are in a selected function.

The 55 functions added in batch 3 (eslint-plugin-react, konva, pdfkit, i18next) were **not** checked this way. They went through
stage 5 (which by then also searched `Assisted-by` lines; it removed 1 function each in eslint-plugin-react and pdfkit) and both 10% project rules, and their projects passed the burst check
(see "Projects dropped").

## Design decisions (why each rule, and where the idea comes from)
Each rule is labelled with where it comes from:
- **[lit]**: taken from or directly based on a paper in our literature review;
- **[common]**: standard practice in mining-software-repositories studies;
- **[my decision]**: my own design or practical choice; a reasonable default, not taken from a paper, and stated as such in the report.

### Project screening
| Rule | Why | Source | Alternatives / trade-off |
|---|---|---|---|
| **JavaScript or TypeScript** | The CTS analyzer only scores JS/TS, and the course theme is JS/TS. | [lit] CTS paper (Mirzaei & Alimadadi) | none: the measurement tool decides this |
| **≥500 stars** | Removes personal, toy and abandoned repositories, so the code is real, maintained software with real tests. Most GitHub repositories are personal or inactive. | [common] stars are a widely used popularity filter | a lower limit gives more projects but more toy code; a higher one gives fewer projects |
| **No upper star limit** | The largest projects are often monorepos, but those are detected directly; an upper limit would also exclude good large libraries. | [my decision] | an upper limit (e.g. 5,000) was tried first and dropped |
| **Created before 2025-01-01** ("mature" strategy) | AI coding agents (Claude Code, Copilot agent mode, Cursor agents) became common during 2025. Projects that existed before then have long-time human maintainers, so their new code is less likely to be AI-generated. We still use only their *new* functions (stage 4). | [my decision] | **"new" strategy** (projects created after the cutoff): all code is unseen, but such projects are much more likely to be AI-built and rarely have mature tests. `fetch_repos.js` supports it (`STRATEGY = 'new'`). |
| **Pushed after 2026-08-01** | The project must have code written after the model's cutoff, otherwise stage 4 leaves nothing. | follows from stage 4 | none |
| **Not archived, not a fork** | Archived projects have no new code; forks duplicate another project's history and code. | [common] | none |
| **Supported Node test runner** (Jest, Vitest, Mocha, ava, tape, uvu, tap, node --test, a node script) | Tests are the correctness check (stage 6, and later the check that AI code still works). The pipeline needs a pass/fail result and a coverage file. | [my decision], based on the pipeline's needs | Bun, Deno, turbo, nx and lerna setups were rejected: not runnable by our Node tooling |
| **Not a monorepo** (workspaces, pnpm-workspace, lerna, turbo, nx, rush, `packages/`) | A monorepo holds many packages, each with its own build and tests, so one config and test command cannot cover it. | [my decision], practical | handling monorepos per package; too much work for the timeline |
| **Has `src/`, `lib/` or `source/`** | Tells the tool where the source code is, separate from tests, docs and examples. | [my decision], practical | hand-picking the folder per project |
| **≥20 non-bot commits since 2026-08-01** | The project must still be actively developed, so there is enough new code; dependency bots (dependabot, renovate) are not counted. | [my decision] | lower: more projects with almost no new functions; higher: fewer projects |
| **≤10% of those commits name an AI co-author** (or have an AI bot author) | A project where much recent work is openly AI-assisted is likely to contain more *undisclosed* AI code, which would contaminate the "human" side. Stage 5 removes traced functions anyway; this adds a project-level safety margin. | [my decision], building on the AI-trace idea [lit] Liu et al. | 0% would remove almost every active project; 25% would be weak. Example: mifi/lossless-cut (70%) and maplibre (11%) were rejected. |
| **≤10% of those commits mention an AI tool anywhere in the message** | AI review or agent workflows (e.g. "omp-review.sh (claude-sonnet-5-5) PASS") leave no co-author line, but a maintainer working through AI tools makes "human-written" unsafe. Same 10% line as the co-author rule. "cursor" and "jules" are not searched here because they are also ordinary words or names. Added after react-grid-layout was found; the 4 kept projects were re-checked with it. | [my decision], extends Liu et al.'s traces | counting only co-author lines (the first rule) missed react-grid-layout |
| **≥5 usable functions (scout)** | A project with only 1–4 functions costs as much setup as a big one but adds almost no data. | [my decision], practical | none |
| **Order: by stars, top 990 per language; stop at 200 scout functions / 15 projects / 500 checked (runs 1–2), raised to 500 / 25 / 900 for run 3 and 1500 / 35 / 1200 for run 4** | A fixed order and fixed stopping rules mean no one hand-picks projects; every decision is logged. Run 3 was added because batch 1 left only 102 functions, 63% of them from stylelint. It resumed from the log and stopped at 560 checked, when the scout total passed 500. Run 4 searched JavaScript projects only, to add plain-JavaScript functions; it stopped at about 850 checked (27 accepted) when the scout total passed 1500, then was resumed once with the project limit set to 29 (scout limit removed) to find 2 more, and stopped at 868 checked. | [my decision], to reduce selection bias | random sampling; equally fair, but harder to explain and repeat |
| **Projects whose tests fail on Windows were dropped** | If the original tests fail, a failing test later says nothing about the AI code. | [my decision] | running on Linux (e.g. WSL) might keep more projects |

### Function selection (`select.js`)
| Stage | Why | Source | Alternatives / trade-off |
|---|---|---|---|
| **1. Block body** `{ … }` | The AI rewrites the *body*; one-line arrow functions have no body to rewrite or measure. | [my decision] | none |
| **2. Named** | The prompt and the CTS analyzer identify a function by its name; anonymous callbacks have none. | [my decision] | none |
| **3. ≥5 lines with a branch or loop** | Tiny or straight-line functions are trivially testable whoever writes them, so they add noise and no signal about testability. A branch or loop is the minimum for testability to vary. | [my decision], following the proposal; excluding trivial functions is [common] | 3 lines: many getters/setters; 10 lines: far fewer functions |
| **4. Every line after 2026-08-01** (`git blame -w -C -C`) | **Data contamination:** if the model saw the original function during training, it could reproduce it from memory instead of writing it. Sonnet 5.5's training data ends June 2026 (Anthropic model page); the 31-day buffer covers uncertainty in that date. `-w` ignores whitespace-only edits; `-C -C` follows code moved or copied from other files, so old code that was only moved still counts as old. | [lit] the time-based cutoff idea from our review's contamination discussion | **≥80% of lines** after the cutoff: more functions, weaker guarantee. **Sonnet 4.6** (earlier cutoff): checked, gave only slightly more functions. |
| **5. No AI trace** | The "human" side must be human-written. A function is excluded if a commit that last changed one of its lines (`git blame`) shows a bot account, an AI tool's email, an AI tool as author name, or a `Co-authored-by` line naming an AI tool. Every commit that ever changed the selected functions was also checked afterwards (see "Check after selection"). | [lit] the 4 traces from Liu et al. | none of these can catch AI help that left no trace (threat to validity) |
| **6. Run by passing tests** (coverage) | Later, an AI version counts as correct only if the project's tests still pass. If no test runs the function, a broken AI version would still "pass". | [my decision], standard for correctness checks in code-generation studies | generating new tests: much more work and a different research question |
| **7. Has a doc comment** | The AI needs to know what the function should do. The doc comment plays the role of the specification, like the docstring in code-generation benchmarks. Several `//` lines directly above a function count as one comment. | [lit] benchmark-style prompts with a docstring (e.g. CoderEval) | prompting without a description: the AI would mostly guess |
| **8. Scored by CTS** (published global bounds) | Gives the developer version's testability score; using the original study's bounds makes scores comparable with the CTS paper. | [lit] CTS paper | none |
| **Context level** (`self_contained`, `library`, `file`, `project`) | Recorded for RQ3: functions that depend on more outside code may differ more when an AI rewrites them. | [lit] CoderEval's runnable levels | none |
| **Sample up to 150 per project**, stratified by CTS, seed 42 | Keeps one huge project from dominating, and makes the sample repeatable. No project reached 150, so all were kept. | [my decision] | a lower cap for every project (e.g. 30) would reduce stylelint's share (see "Threats") but drop real functions |

## Projects dropped
### Dropped by judgement (passed every rule)
These projects passed every screening rule and had no AI traces that the rules count, but the way their recent code was written
makes "human-written" doubtful. After Node-Media-Server, this was turned into one check, applied to every project tested after it:
**burst check**: most of the project's code since 2026-08-01 comes from one developer **and** on at least one day more than about
2,000 lines of hand-written source were added (copied libraries, data and translation files do not count). Agent files
(`AGENTS.md`, `CLAUDE.md`) are noted but do not decide. konva passed it (13 contributors since the cutoff; largest day 1,172 lines).
The projects kept before Node-Media-Server were not checked this way.

| Project | Scout count | Reason |
|---|---|---|
| apexcharts/apexcharts.js | 726 | One author made 801 non-merge commits since 2026-08-01 (665 commits in October 2026 alone); the busiest author in every other project made 64–218. The repo has `CLAUDE.md` and a `.claude/` folder, and it went from version 6.9 to 8.3 in two months through large rewrites. That pace is very hard to explain without AI agents, and rewritten old code is also a contamination risk (the model has seen the old version). Its 726 functions would also have outnumbered all other projects together. It passed the 10% rules (1% AI co-authors, 1.3% AI mentions), so this is a judgement, not a rule. |
| illuspas/Node-Media-Server | 118 (91 selected, then dropped) | One developer wrote all of the code since the cutoff, about 10,000 lines of it on Aug 22–23; the repo has `AGENTS.md`; and 91 of its 96 tested new functions have a doc comment (far more than in any other project). No AI traces in its commits. It would also have been 36% of the dataset. Results kept in `runs/_dropped/illuspas__Node-Media-Server/`. |
| brookhong/Surfingkeys | 90 | 27 of 31 commits since the cutoff are from one developer, including about 5,100 lines of new source code on Aug 29–30; the repo has `AGENTS.md` and 1 AI co-author commit. Dropped before its tests were set up. |
| algerkong/AlgerMusicPlayer | 38 | About 29 of 35 commits since the cutoff are from one developer (under three spellings of the name), including about 3,600 lines on Oct 25, mostly new TypeScript files for a plugin system. Dropped before its tests were run. |

### Dropped after selection
| Project | Functions | Reason |
|---|---|---|
| react-grid-layout/react-grid-layout | 40 selected, then dropped | 18 of 135 non-bot commits since 2026-08-01 mention an AI tool (13.3%, over 10%), e.g. "omp-review.sh (claude-sonnet-5-5) PASS" and "codex-review.sh round 2 PASS". The repo also has `CLAUDE.md`, `AGENTS.md` and a `.claude/` folder, and 9 of the 40 functions were changed by commits whose message mentions AI review. No commit since the cutoff had a `Co-authored-by` AI line, so the co-author rule passed it. Its results are kept in `runs/_dropped/react-grid-layout__react-grid-layout/` (still marked accepted in `runs/repo_screening.json`, which was written before the rule existed). |

### Dropped after screening (tests could not run reliably on this setup: Windows, Node 26)
| Project | Scout count | Reason |
|---|---|---|
| Acode-Foundation/Acode | 113 | 7 of its own test files fail (a missing dependency, Windows paths, text encoding, `localStorage`) |
| sverweij/dependency-cruiser | 18 | 14 test failures (number formatting that ignores the language setting, Windows file paths, missing GraphViz) |
| openlayers/openlayers | 17 | the browser tests cannot open their port (EACCES); the Node tests run none of the 18 new functions |
| sindresorhus/np | 17 | 10 test failures, plus Unix-only shell syntax in the test setup |
| notionnext-org/NotionNext | 13 | requires Node 22–24 |
| isomorphic-git/isomorphic-git | 13 | 125 of 170 test suites fail |
| leeoniya/uPlot | 9 | its own test runner fails on Windows (ESM file URLs) |
| cytoscape/cytoscape.js | 5 | tests need a Playwright browser that was not installed; set aside for time, since it had only 5 functions |
| neoclide/coc.nvim | 72 | tests need Neovim and Windows symlink permission; custom coverage format |
| Unitech/pm2 | 30 | Linux shell test scripts (bash, bc); a timing test fails on Windows every run |
| koodo-reader/koodo-reader | 18 | no unit tests (only browser end-to-end tests); install needs Visual Studio build tools |
| Automattic/mongoose | 14 | one test times out even at 60 s; the test MongoDB does not shut down (exit code 2) |
| fosrl/pangolin | 9 | 6 of its own test files fail on Windows |
| docsifyjs/docsify | 6 | tests run the built `dist/` bundle, not `src/`, so per-function coverage cannot be measured |

Also screened with `--repo`: maplibre/maplibre-gl-js was **rejected** (35 of 308 recent commits name an AI co-author, over the 10% limit).

### Most common screening rejections (`runs/repo_screening.json`, first 385 projects; runs 3–4 screened 483 more)
monorepo (about 130 projects), no test script (67), unrecognized or unsupported test command (63), no root `package.json` (36),
too few commits since 2026-08-01 (28), too many AI co-authored commits (16), no `src/` / `lib/` / `source/` folder (15),
fewer than 5 usable functions (14). Two projects could not be cloned on Windows (webpack, p5.js: invalid or too-long file paths).

## Outputs and how to use them
| File | Contents |
|---|---|
| `runs/repo_screening.json` | every screened project: stars, dates, test runner, AI co-author counts, agent files (AGENTS.md / CLAUDE.md), decision and reason |
| `runs/<project>/scout_report.json` | quick counts per filter (no tests) |
| `runs/<project>/selection_report.json` | counts per filter for the full selection (table above), AI traces, context levels |
| `runs/<project>/candidates.json` | **the selected functions** (below) |
| `runs/<project>/candidates_all.json` | every eligible function before sampling (same functions as `candidates.json` here, since no project exceeded 150; its `doc` text is from before the doc-comment fix) |
| `runs/_dropped/` | results of projects dropped after selection or by judgement (react-grid-layout, Node-Media-Server, Surfingkeys, AlgerMusicPlayer) |
| `dataset.js` | prints the dataset table (projects, functions, JS/TS, median CTS, commit, compile check) from the configs and `candidates.json` files |
| `config.<project>.json` | paths and the exact test / compile / coverage commands used for that project |

Each entry in `candidates.json` contains:
- `id`, `repo`, `file`, `name`, `line`, `endLine`: where the function is (at the commit above);
- `sigText`, `doc`, `bodyText`: the developer's signature, doc comment and original body;
- `metrics`: lines of code, cyclomatic complexity, number of parameters;
- `human`: the developer version's CTS score (`cts`), each of the 7 dimensions as a raw score and normalized value
  (`C`, `O`, `BC`, `AC`, `EC`, `EL`, `SEI`, e.g. `C_score` / `C_norm`) and entry-point reachability (`er`);
- `context`: CoderEval-style context level (`self_contained`, `library`, `file`, `project`), used for RQ3;
- `blame`: first and last commit time of its lines (Unix seconds), the share of post-cutoff lines (always 1), the number of commits;
- `fileHash`, `fnStart`/`fnEnd`, `bodyStart`/`bodyEnd`: exact position in the file, to check the file is unchanged before swapping code;
- `testFiles`: test files that mention the function.

Quick look at one project:
```bash
node -e "require('./runs/stylelint__stylelint/candidates.json').forEach(c=>console.log(c.file+':'+c.line, c.name, 'CTS', c.human.cts.toFixed(3)))"
```

Print the full code of every function in one project:
```bash
node -e "for (const c of require('./runs/refined-github__refined-github/candidates.json')) console.log('// ' + c.file + ' line ' + c.line + '\n// ' + c.doc + '\n' + c.sigText + ' ' + c.bodyText + '\n')"
```

## Threats to validity (selection)
- Only actively maintained, non-monorepo JS/TS projects whose Node tests run on Windows.
- A missing AI trace does not prove a human wrote the code. AI use that leaves no trace in commits (autocomplete, code pasted
  from a chat) cannot be detected. The co-author rule, the AI-mention rule, stage 5 and the full-history check reduce this
  risk but cannot remove it. Leaflet (`AGENTS.md`) and refined-github (`CLAUDE.md`, `AGENTS.md`, Copilot instructions) have
  AI agent files, although no selected function was changed by a commit with an AI trace. ky has `AGENTS.md`.
- The full-history check covers only the first 129 functions, and the burst check only the projects tested after Node-Media-Server.
- If some selected functions were written with AI that left no trace, the human group would look more like the AI group,
  which would make the measured gap smaller, not larger.
- Functions are new code inside older projects; the model may know the surrounding code style.
- One project contributes the most functions: stylelint has 64 of the 184 (35%). Results should also be reported per project,
  and with stylelint left out, to check it does not drive the overall result.
- Four projects were excluded by judgement (apexcharts by commit pace and agent files; Node-Media-Server, Surfingkeys and
  AlgerMusicPlayer by the burst check), not by the fixed screening rules; this is stated as such in the report.
- Some tests were not run: one test file in SwitchHosts, ky's and konva's browser tests, pdfkit's `tests/tools`, the
  "virtual filename" tests in eslint-plugin-react, and browser end-to-end tests in other projects. Functions covered only by
  those tests are not included.
- web-llm, stylelint, pdfkit and i18next have no compile check (`compileCommand: null`), so an AI version with a type-only
  mistake that still passes the tests would count as correct.
- Several thresholds (≥20 commits, ≤10% AI commits, ≤10% AI mentions, ≥5 functions, ≥5 lines, about 2,000 lines in the burst
  check) are my own choices; other values would change which projects are included.

## Pipeline fixes made during collection
- git output is read in full (long output had been cut off, undercounting busy projects and possibly missing AI co-author commits).
- On Windows, coverage file paths (`src\x.ts`) are normalized to `src/x.ts`; before this fix, every function looked untested.
- Faster scouting: files untouched since the cutoff are skipped, and scout mode does not read test files.
- **Multi-line `//` comments were cut to their last line.** Each `//` line is a separate comment, and only the last was kept (e.g. refined-github `loadBatchDeferredContent` got "and `<batch-deferred-content>` is not defined…"). Fixed in `lib/common.js` by joining touching `//` lines; `refresh_docs.js` updated 8 `doc` fields (Leaflet 2, SwitchHosts 5, refined-github 1; react-grid-layout and stylelint had none). Selection, code and CTS unchanged.
- **Coverage of arrow functions with c8 + `tsx` (ky).** In this setup the coverage file leaves `const f = () => {…}` functions out
  of its list of executed functions, but still records the statements inside them, so only 3 of ky's 14 post-cutoff functions
  looked executed. `select.js` has a config option `"coverageBy": "statements"`: a function counts as executed if a statement
  inside its body ran (not the declaration on its first line). Used only for ky (14 of 14 executed, 99.9% of ky's statements
  are covered); the other projects use the default, which worked for them (Jest and Vitest coverage, and stylelint's plain `.mjs`).
- **AI-mention rule added to `fetch_repos.js`** (see "Project screening"), after react-grid-layout was found to work through AI review tools without co-author lines.
- **`Assisted-by` lines added to the AI co-author trace** in `lib/common.js` (stage 5 and the co-author rule), before run 4. The batch 1–2
  projects were selected before this, but the full-history check (which searched whole commit messages) found no AI mention behind their functions.
- `refresh_docs.js` (the one-time fix of the 8 `doc` fields above) was removed from the repo; the fix itself is in `lib/common.js`.
- `dataset.js` added, so the dataset table in the report comes from the files rather than being typed by hand.

## Files for the next step
Only these are inputs for generating and checking the AI versions. Both are in this repo:

| Project | Functions to rewrite | Config (paths and test / compile / coverage commands) |
|---|---|---|
| Leaflet | `runs/Leaflet__Leaflet/candidates.json` | `config.Leaflet__Leaflet.json` |
| stylelint | `runs/stylelint__stylelint/candidates.json` | `config.stylelint__stylelint.json` |
| SwitchHosts | `runs/oldj__SwitchHosts/candidates.json` | `config.oldj__SwitchHosts.json` |
| refined-github | `runs/refined-github__refined-github/candidates.json` | `config.refined-github__refined-github.json` |
| web-llm | `runs/mlc-ai__web-llm/candidates.json` | `config.mlc-ai__web-llm.json` |
| ky | `runs/sindresorhus__ky/candidates.json` | `config.sindresorhus__ky.json` |
| eslint-plugin-react | `runs/jsx-eslint__eslint-plugin-react/candidates.json` | `config.jsx-eslint__eslint-plugin-react.json` |
| konva | `runs/konvajs__konva/candidates.json` | `config.konvajs__konva.json` |
| pdfkit | `runs/foliojs__pdfkit/candidates.json` | `config.foliojs__pdfkit.json` |
| i18next | `runs/i18next__i18next/candidates.json` | `config.i18next__i18next.json` |

The projects themselves are not in this repo. They must be cloned into `repos/<owner>__<name>` at the commits listed in "Selected functions".

Not needed for the next step (evidence for the report only): `runs/repo_screening.json`, `runs/<project>/scout_report.json`, `runs/<project>/selection_report.json`, `runs/<project>/candidates_all.json`, `runs/_dropped/`.