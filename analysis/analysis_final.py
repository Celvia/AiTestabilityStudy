import argparse
import glob
import json
import os
import re
import sys

import numpy as np
import pandas as pd

try:
    from scipy import stats
except ImportError:
    stats = None

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

DIMS = ["C", "O", "BC", "AC", "EC", "EL", "SEI"]
METRICS = ["cts"] + [f"{d}_norm" for d in DIMS]
TOL = 1e-9
DEFAULT_LOW_CUTOFF = 0.7292
P_COLS = {"wilcoxon_p", "p_holm_dims", "p", "p_holm", "mcnemar_exact_p", "p_ttest", "p_ttest_holm_dims"}
CONFIGS = [("main", "stripped", True),
           ("typed", "typed", True),
           ("nofilter", "stripped", False)]


class Tee:
    """Write everything printed to the console into a file as well."""
    def __init__(self, *streams):
        self.streams = streams

    def write(self, s):
        for st in self.streams:
            st.write(s)

    def flush(self):
        for st in self.streams:
            st.flush()

def to_bool(s):
    return s.astype(str).str.strip().str.lower().isin(["true", "1", "yes"])


def load_scores(path):
    df = pd.read_csv(path)
    for c in ("correct", "identical", "parses"):
        if c in df.columns:
            df[c] = to_bool(df[c])
    df["similarity"] = pd.to_numeric(df["similarity"], errors="coerce")
    return df


def _candidate_records(path):
    try:
        with open(path, encoding="utf-8") as f:
            obj = json.load(f)
    except Exception:
        return []
    if isinstance(obj, dict):
        obj = next((obj[k] for k in ("candidates", "functions", "items", "records", "selected")
                    if isinstance(obj.get(k), list)), [])
    return [r for r in obj if isinstance(r, dict) and "id" in r]


def load_attrs(runs_dir):
    """Function attributes (context level, async, size...) from candidates.json, for RQ3."""
    rows = []
    for path in sorted(glob.glob(os.path.join(runs_dir, "*", "candidates.json"))):
        project = os.path.basename(os.path.dirname(path))
        for rec in _candidate_records(path):
            rows.append({"project": project, "id": rec["id"],
                         "set": rec.get("set"), "kind": rec.get("kind"),
                         "is_async": rec.get("isAsync"),
                         "context_level": (rec.get("context") or {}).get("level"),
                         "sloc": (rec.get("metrics") or {}).get("sloc"),
                         "cc": (rec.get("metrics") or {}).get("cc")})
    df = pd.DataFrame(rows)
    return df.drop_duplicates(["project", "id"]) if not df.empty else df


def load_bodies(runs_dir):
    """Human function code from candidates.json, for the BC inspection."""
    out = {}
    for path in sorted(glob.glob(os.path.join(runs_dir, "*", "candidates.json"))):
        project = os.path.basename(os.path.dirname(path))
        for rec in _candidate_records(path):
            out[(project, rec["id"])] = {"file": rec.get("file"), "line": rec.get("line"),
                                         "sig": rec.get("sigText"), "body": rec.get("bodyText")}
    return out


def load_spliced(runs_dir):
    """Path of the spliced AI file for each (project, id, sample), from checks.jsonl."""
    out = {}
    for path in sorted(glob.glob(os.path.join(runs_dir, "*", "generation", "checks.jsonl"))):
        project = os.path.basename(os.path.dirname(os.path.dirname(path)))
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except Exception:
                    continue
                if rec.get("splicedFile"):
                    out[(project, rec.get("id"), int(rec.get("sample", 0)))] = rec["splicedFile"]
    return out


def cols_for(variant, who):
    prefix = f"{who}_stripped_" if variant == "stripped" else f"{who}_"
    return {m: prefix + m for m in METRICS}

def build_pairs(df, variant, memo_filter, sim_threshold):
    hcols, acols = cols_for(variant, "human"), cols_for(variant, "ai")
    need = list(hcols.values()) + list(acols.values())
    missing = [c for c in need if c not in df.columns]
    if missing:
        sys.exit(f"Missing columns in the CSV: {missing[:5]} ...")

    key = ["project", "id"]
    n_answers = df.groupby(key).size().rename("n_answers")
    ok = df[df["correct"]].copy()
    n_correct = ok.groupby(key).size().rename("n_correct")
    info = {"answers_total": len(df), "functions_total": len(n_answers),
            "answers_correct": len(ok), "functions_with_correct": len(n_correct)}

    if variant == "stripped" and "strip_error" in ok.columns:
        bad = ok["strip_error"].notna() & (ok["strip_error"].astype(str).str.strip() != "")
        info["dropped_strip_error"] = int(bad.sum())
        ok = ok[~bad]
    else:
        info["dropped_strip_error"] = 0

    miss = ok[need].isna().any(axis=1)
    info["dropped_missing_scores"] = int(miss.sum())
    ok = ok[~miss]
    before = ok.groupby(key).ngroups

    if memo_filter:
        memo = ok["identical"] | (ok["similarity"] >= sim_threshold)
        info["dropped_memorized"] = int(memo.sum())
        ok = ok[~memo]
    else:
        info["dropped_memorized"] = 0
    info["answers_used"] = len(ok)
    info["functions_lost_to_filter"] = before - ok.groupby(key).ngroups

    g = ok.groupby(key)
    agg = {hcols[m]: "first" for m in METRICS}
    agg.update({acols[m]: "mean" for m in METRICS})
    paired = g.agg(agg)
    rename = {hcols[m]: f"human_{m}" for m in METRICS}
    rename.update({acols[m]: f"ai_{m}" for m in METRICS})
    paired = paired.rename(columns=rename)
    paired["lang"] = g["lang"].first() if "lang" in ok.columns else np.nan
    paired["n_used"] = g.size()
    paired["mean_similarity"] = g["similarity"].mean()
    paired = paired.join(n_answers).join(n_correct)
    info["functions_used"] = len(paired)
    return paired.reset_index(), info, ok

def diff(paired, m):
    """AI minus human; differences below 1e-9 are floating-point noise -> 0."""
    d = (paired["ai_" + m] - paired["human_" + m]).to_numpy(dtype=float)
    return np.where(np.abs(d) < TOL, 0.0, d)


def boot_ci(d, stat=np.median, seed=0, n_boot=5000):
    if len(d) < 2:
        return np.nan, np.nan
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(d), size=(n_boot, len(d)))
    vals = stat(d[idx], axis=1)
    return float(np.percentile(vals, 2.5)), float(np.percentile(vals, 97.5))


def rank_biserial(d):
    d = d[d != 0]
    if len(d) == 0 or stats is None:
        return np.nan
    ranks = stats.rankdata(np.abs(d))
    w_pos, w_neg = ranks[d > 0].sum(), ranks[d < 0].sum()
    return (w_pos - w_neg) / (w_pos + w_neg)


def cliffs_delta(a, b):
    a, b = np.asarray(a), np.asarray(b)
    gt = (a[:, None] > b[None, :]).sum()
    lt = (a[:, None] < b[None, :]).sum()
    return (gt - lt) / (len(a) * len(b))


def holm(pvals):
    p = np.array(pvals, dtype=float)
    out = np.full_like(p, np.nan)
    idx = sorted([i for i in range(len(p)) if not np.isnan(p[i])], key=lambda i: p[i])
    running = 0.0
    for rank, i in enumerate(idx):
        running = max(running, min(1.0, (len(idx) - rank) * p[i]))
        out[i] = running
    return out


def compare(paired):
    rows = []
    for m in METRICS:
        d = diff(paired, m)
        nz = d[d != 0]
        p = np.nan
        if stats is not None and len(nz) >= 1:
            try:
                p = stats.wilcoxon(nz, alternative="two-sided").pvalue
            except ValueError:
                p = np.nan
        lo, hi = boot_ci(d, np.median)
        mlo, mhi = boot_ci(d, np.mean)
        sd = d.std(ddof=1) if len(d) > 1 else 0.0
        t_stat = p_t = dz = np.nan                      # paired t-test
        if stats is not None and sd > 0:
            t_stat, p_t = stats.ttest_1samp(d, 0.0)
            dz = d.mean() / sd
        rows.append({
            "metric": m, "n_functions": len(d),
            "median_human": paired["human_" + m].median(),
            "median_ai": paired["ai_" + m].median(),
            "median_diff": np.median(d), "median_ci95_low": lo, "median_ci95_high": hi,
            "mean_diff": d.mean(), "mean_ci95_low": mlo, "mean_ci95_high": mhi,
            "ai_higher": int((d > 0).sum()), "ai_lower": int((d < 0).sum()),
            "unchanged": int((d == 0).sum()),
            "rank_biserial": rank_biserial(d), "wilcoxon_p": p, "t_stat": t_stat, "p_ttest": p_t, "dz": dz})
    res = pd.DataFrame(rows)
    res["p_holm_dims"] = np.nan
    dims = res["metric"] != "cts"
    res.loc[dims, "p_holm_dims"] = holm(res.loc[dims, "wilcoxon_p"].to_list())
    res["p_ttest_holm_dims"] = np.nan
    res.loc[dims, "p_ttest_holm_dims"] = holm(res.loc[dims, "p_ttest"].to_list())
    return res


def by_group(paired, col):
    tmp = paired.assign(_d=diff(paired, "cts"))
    rows = []
    for key, g in tmp.groupby(col, dropna=False):
        d = g["_d"].to_numpy()
        rows.append({col: key, "n_functions": len(d),
                     "median_diff": np.median(d), "mean_diff": d.mean(),
                     "ai_higher": int((d > 0).sum()), "ai_lower": int((d < 0).sum()),
                     "unchanged": int((d == 0).sum())})
    return pd.DataFrame(rows).sort_values("n_functions", ascending=False)


def group_tests(paired, col, min_n=5):
    """Do groups differ in their CTS difference? Kruskal-Wallis (3+ groups) or Mann-Whitney (2),
    plus pairwise Mann-Whitney with Holm correction and Cliff's delta. Groups below min_n are skipped."""
    if stats is None or col not in paired.columns:
        return None, []
    tmp = paired.assign(_d=diff(paired, "cts"))
    groups, skipped = {}, []
    for k, g in tmp.groupby(col, dropna=True):
        if len(g) >= min_n:
            groups[k] = g["_d"].to_numpy()
        else:
            skipped.append(k)
    if len(groups) < 2:
        return None, []
    keys = list(groups)
    try:
        if len(keys) == 2:
            r = stats.mannwhitneyu(groups[keys[0]], groups[keys[1]], alternative="two-sided")
            test = "Mann-Whitney U"
        else:
            r = stats.kruskal(*groups.values())
            test = "Kruskal-Wallis"
        stat, p = float(r.statistic), float(r.pvalue)
    except ValueError:
        stat, p, test = np.nan, np.nan, "n/a (identical values)"
    summary = {"category": col, "test": test, "n_groups": len(keys),
               "groups_tested": ", ".join(f"{k} (n={len(groups[k])})" for k in keys),
               "groups_skipped_small": ", ".join(str(s) for s in skipped),
               "statistic": stat, "p": p}
    pairs, plist = [], []
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            a, b = groups[keys[i]], groups[keys[j]]
            try:
                pv = float(stats.mannwhitneyu(a, b, alternative="two-sided").pvalue)
            except ValueError:
                pv = np.nan
            pairs.append({"category": col, "group_a": keys[i], "group_b": keys[j],
                          "n_a": len(a), "n_b": len(b),
                          "cliffs_delta_a_vs_b": cliffs_delta(a, b), "p": pv})
            plist.append(pv)
    if pairs:
        for row, adj in zip(pairs, holm(plist)):
            row["p_holm"] = adj
    return summary, pairs


def leave_one_out(paired):
    rows = []
    for proj in sorted(paired["project"].unique()):
        d = diff(paired[paired["project"] != proj], "cts")
        rows.append({"left_out": proj, "n_functions": len(d),
                     "median_diff": np.median(d), "mean_diff": d.mean()})
    return pd.DataFrame(rows)


def low_group(paired, cutoff):
    hl = (paired["human_cts"] <= cutoff).to_numpy()
    al = (paired["ai_cts"] <= cutoff).to_numpy()
    into, out_ = int((~hl & al).sum()), int((hl & ~al).sum())
    p = np.nan
    if stats is not None and into + out_ > 0:
        try:
            p = float(stats.binomtest(into, into + out_, 0.5).pvalue)
        except Exception:
            pass
    n = len(paired)
    return {"cutoff": cutoff, "n_functions": n,
            "human_in_low_group": int(hl.sum()), "human_low_pct": 100 * hl.mean(),
            "ai_in_low_group": int(al.sum()), "ai_low_pct": 100 * al.mean(),
            "moved_into_low": into, "moved_out_of_low": out_, "mcnemar_exact_p": p}


_STR_COMMENT = re.compile(
    r"""//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`""", re.S)


def clean_code(s):
    return _STR_COMMENT.sub(lambda m: "" if m.group(0).startswith("/") else '""', s)


def rough_counts(code):
    """Rough regex counts of branching constructs (not exact; check by eye)."""
    c = clean_code(code)
    depth = maxd = 0
    for ch in c:
        if ch == "{":
            depth += 1
            maxd = max(maxd, depth)
        elif ch == "}":
            depth -= 1
    return {"if": len(re.findall(r"\bif\b", c)),
            "switch": len(re.findall(r"\bswitch\b", c)),
            "ternary": len(re.findall(r"(?<!\?)\?(?![.?])", c)),
            "try": len(re.findall(r"\btry\b", c)),
            "loops": len(re.findall(r"\b(?:for|while)\b", c)),
            "throw": len(re.findall(r"\bthrow\b", c)),
            "logical_ops": len(re.findall(r"&&|\|\||\?\?", c)),
            "max_nesting": max(maxd - 1, 0)}


def extract_block(text, sig):
    """Find the function by its signature text and return its { ... } body."""
    if not sig:
        return None
    pat = r"\s+".join(re.escape(t) for t in sig.split())
    m = re.search(pat, text)
    if not m:
        return None
    j = text.find("{", m.end())
    if j < 0:
        return None
    depth, k, n, in_str = 0, j, len(text), None
    while k < n:
        ch = text[k]
        nx = text[k + 1] if k + 1 < n else ""
        if in_str:
            if ch == "\\":
                k += 2
                continue
            if ch == in_str:
                in_str = None
        else:
            if ch == "/" and nx == "/":
                e = text.find("\n", k)
                k = n if e < 0 else e
                continue
            if ch == "/" and nx == "*":
                e = text.find("*/", k + 2)
                k = n if e < 0 else e + 2
                continue
            if ch in "\"'`":
                in_str = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return text[j:k + 1]
        k += 1
    return text[j:j + 3000]


def write_inspection(paired, used, runs_dir, out_dir, n):
    bodies, spliced = load_bodies(runs_dir), load_spliced(runs_dir)
    ai_bc_col = cols_for("stripped", "ai")["BC_norm"]
    cand = paired.assign(_bc=diff(paired, "BC_norm")).sort_values("_bc").head(n)
    rows, md = [], ["# Functions with the largest branching-complexity (BC) drop",
                    "",
                    "One entry per function (largest drop first). For each function the AI answer with the "
                    "lowest BC score is shown. Counts are rough regex counts, not the analyzer's exact values; "
                    "read the code to decide which pattern explains the gap.",
                    ""]
    for rank, (_, r) in enumerate(cand.iterrows(), 1):
        if r["_bc"] >= 0:
            break
        sub = used[(used["project"] == r["project"]) & (used["id"] == r["id"])]
        pick = sub.loc[sub[ai_bc_col].idxmin()]
        sample = int(pick["sample"])
        info = bodies.get((r["project"], r["id"]), {})
        human = info.get("body") or ""
        sp = spliced.get((r["project"], r["id"], sample))
        ai, note = None, ""
        if sp and os.path.exists(sp):
            with open(sp, encoding="utf-8", errors="replace") as f:
                ai = extract_block(f.read(), info.get("sig"))
            if ai is None:
                note = "function not found in the spliced file; open it manually"
        else:
            note = "spliced file not found (run from the AiTestabilityStudy folder)"
        hc = rough_counts(human) if human else {}
        ac = rough_counts(ai) if ai else {}
        row = {"rank": rank, "project": r["project"], "id": r["id"], "file": info.get("file"),
               "line": info.get("line"), "answer_shown": sample,
               "bc_norm_diff_function_avg": r["_bc"], "similarity": pick.get("similarity"),
               "spliced_file": sp, "note": note, "pattern_notes": ""}
        for k in ("if", "switch", "ternary", "try", "loops", "throw", "logical_ops", "max_nesting"):
            row[f"human_{k}"] = hc.get(k)
            row[f"ai_{k}"] = ac.get(k)
        rows.append(row)
        md += [f"## {rank}. {r['project']} / {r['id']}",
               f"- BC score difference (function average, AI minus human): {r['_bc']:.3f}; "
               f"answer shown: sample {sample}; similarity {pick.get('similarity')}",
               f"- rough counts human -> AI: " + ", ".join(
                   f"{k} {hc.get(k)}->{ac.get(k)}" for k in
                   ("if", "switch", "ternary", "try", "loops", "throw", "logical_ops", "max_nesting")
                   if hc and ac),
               f"- note: {note}" if note else "",
               "", "Human:", "```js", human.strip() or "(not available)", "```",
               "", "AI:", "```js", (ai or "(not available)").strip(), "```", ""]
    df = pd.DataFrame(rows)
    df.to_csv(os.path.join(out_dir, "bc_inspection_main.csv"), index=False)
    with open(os.path.join(out_dir, "bc_inspection_main.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md))
    summ = []
    if not df.empty and df["ai_if"].notna().any():
        ok = df[df["ai_if"].notna() & df["human_if"].notna()]
        for k in ("if", "switch", "ternary", "try", "loops", "throw", "logical_ops", "max_nesting"):
            d = ok[f"ai_{k}"].astype(float) - ok[f"human_{k}"].astype(float)
            summ.append({"construct": k, "functions_compared": len(d),
                         "ai_more": int((d > 0).sum()), "ai_fewer": int((d < 0).sum()),
                         "same": int((d == 0).sum()), "mean_ai_minus_human": float(d.mean())})
    sdf = pd.DataFrame(summ)
    if not sdf.empty:
        sdf.to_csv(os.path.join(out_dir, "bc_inspection_summary_main.csv"), index=False)
    return df, sdf


def _dot_rows(ax, data, labels):
    rng = np.random.default_rng(0)
    for i, d in enumerate(data):
        ax.scatter(d, np.full(len(d), i) + rng.uniform(-0.18, 0.18, len(d)), s=9, alpha=0.35)
        if len(d):
            q1, med, q3 = np.percentile(d, [25, 50, 75])
            ax.plot([q1, q3], [i, i], color="black", lw=3, alpha=0.6)
            ax.plot([med, med], [i - 0.3, i + 0.3], color="black", lw=2.5)
    ax.axvline(0, color="grey", lw=1, ls="--")
    ax.set_yticks(range(len(labels)))
    ax.set_yticklabels(labels)


def plot_dimensions(paired, path):
    fig, ax = plt.subplots(figsize=(7.5, 5))
    _dot_rows(ax, [diff(paired, f"{d}_norm") for d in DIMS], DIMS)
    ax.set_xlabel("AI minus human (one dot per function; bar = median, line = middle 50%)")
    ax.set_title(f"Per-dimension difference (n = {len(paired)} functions)")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_projects(paired, path):
    projects = paired["project"].value_counts().index.tolist()
    data = [diff(paired[paired["project"] == p], "cts") for p in projects]
    labels = [f"{p} (n={len(d)})" for p, d in zip(projects, data)]
    fig, ax = plt.subplots(figsize=(8, 0.5 * len(projects) + 2))
    _dot_rows(ax, data, labels)
    ax.set_xlabel("CTS: AI minus human (one dot per function)")
    ax.set_title("Overall CTS difference by project")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_regression(paired, path):
    fig, ax = plt.subplots(figsize=(5.5, 4.5))
    ax.scatter(paired["human_cts"], diff(paired, "cts"), alpha=0.5, s=14)
    ax.axhline(0, color="grey", lw=1, ls="--")
    ax.set_xlabel("Human CTS")
    ax.set_ylabel("AI minus human CTS")
    ax.set_title("Difference vs starting score")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def fmt_p(x):
    if pd.isna(x):
        return ""
    return "<0.001" if x < 0.001 else f"{x:.3f}"


def show(df, title):
    print(f"\n=== {title} ===")
    out = df.copy()
    for c in out.columns:
        if c in P_COLS:
            out[c] = out[c].map(fmt_p)
    print(out.to_string(index=False))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default="runs/scores_all.csv")
    ap.add_argument("--runs", default="runs")
    ap.add_argument("--out", default="analysis_final_out")
    ap.add_argument("--sim-threshold", type=float, default=0.9,
                    help="answers with similarity >= this are treated as memorized")
    ap.add_argument("--low-cutoff", type=float, default=DEFAULT_LOW_CUTOFF,
                    help="RQ1: bottom-20%% CTS cutoff of the original study (default 0.7292)")
    ap.add_argument("--inspect-n", type=int, default=20,
                    help="how many functions with the biggest BC drop to export for reading")
    ap.add_argument("--regression-plot", action="store_true",
                    help="also save the difference-vs-starting-score plot")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    console = open(os.path.join(args.out, "console_output.txt"), "w", encoding="utf-8")
    sys.stdout = Tee(sys.__stdout__, console)
    pd.set_option("display.width", 250)
    pd.set_option("display.max_columns", None)
    pd.set_option("display.float_format", lambda x: f"{x:.3f}")

    df = load_scores(args.csv)
    attrs = load_attrs(args.runs)
    sens_rows, funnel_rows, main_paired = [], [], None

    for tag, variant, memo_filter in CONFIGS:
        paired, info, used = build_pairs(df, variant, memo_filter, args.sim_threshold)
        funnel_rows.append({"config": tag, "variant": variant, "memo_filter": memo_filter, **info})
        if not attrs.empty:
            paired = paired.merge(attrs, on=["project", "id"], how="left")
        print(f"\n[{tag}] scores={variant}, memorization filter={'on' if memo_filter else 'off'}")
        print(f"  answers: {info['answers_total']} total, {info['answers_correct']} correct, "
              f"{info['dropped_strip_error']} dropped (strip error), "
              f"{info['dropped_missing_scores']} dropped (missing scores), "
              f"{info['dropped_memorized']} dropped (memorized), {info['answers_used']} used")
        print(f"  functions: {info['functions_total']} total, "
              f"{info['functions_with_correct']} with a correct answer, "
              f"{info['functions_lost_to_filter']} lost to the memorization filter, "
              f"{info['functions_used']} in the comparison")
        if len(paired) < 2:
            print("  fewer than 2 paired functions: skipped")
            continue

        res = compare(paired)
        res.to_csv(os.path.join(args.out, f"results_{tag}.csv"), index=False)
        paired.to_csv(os.path.join(args.out, f"paired_{tag}.csv"), index=False)
        sens_rows.append(res.assign(config=tag, variant=variant, memo_filter=memo_filter))

        if tag != "main":
            continue
        main_paired = paired
        show(res, "MAIN RESULT (RQ1 and RQ2): AI minus human, stripped types, memorization filter on")

        proj = by_group(paired, "project")
        proj.to_csv(os.path.join(args.out, "by_project_main.csv"), index=False)
        show(proj, "CTS difference by project")
        loo = leave_one_out(paired)
        loo.to_csv(os.path.join(args.out, "leave_one_project_out_main.csv"), index=False)
        show(loo, "CTS difference with one project left out")

        cat_tables, test_rows, pair_rows = [], [], []
        for col in ("lang", "context_level", "is_async", "set", "kind"):
            if col in paired.columns and paired[col].nunique(dropna=True) > 1:
                t = by_group(paired, col)
                show(t, f"RQ3: CTS difference by {col}")
                cat_tables.append(t.rename(columns={col: "group"}).assign(category=col))
                s, pr = group_tests(paired, col)
                if s:
                    test_rows.append(s)
                    pair_rows += pr
        if cat_tables:
            pd.concat(cat_tables).to_csv(os.path.join(args.out, "by_category_main.csv"), index=False)
        if test_rows:
            tdf = pd.DataFrame(test_rows)
            tdf.to_csv(os.path.join(args.out, "group_tests_main.csv"), index=False)
            show(tdf, "RQ3: do groups differ? (groups with fewer than 5 functions are skipped)")
        if pair_rows:
            pdf = pd.DataFrame(pair_rows)
            pdf.to_csv(os.path.join(args.out, "pairwise_main.csv"), index=False)
            show(pdf, "RQ3: pairwise comparisons (Holm-corrected)")

        insp, isum = write_inspection(paired, used, args.runs, args.out, args.inspect_n)
        if not isum.empty:
            show(isum, f"RQ3: rough construct counts, top {len(insp)} BC drops (AI vs human)")
        print(f"\nBC inspection: read {os.path.join(args.out, 'bc_inspection_main.md')} and "
              "fill the pattern_notes column in bc_inspection_main.csv")

        lg = low_group(paired, args.low_cutoff)
        pd.DataFrame([lg]).to_csv(os.path.join(args.out, "low_group_main.csv"), index=False)
        show(pd.DataFrame([lg]), "RQ1: low-testability group (bottom 20% of the original study)")

        plot_dimensions(paired, os.path.join(args.out, "dimension_diffs_main.png"))
        plot_projects(paired, os.path.join(args.out, "cts_diff_by_project_main.png"))
        if args.regression_plot:
            plot_regression(paired, os.path.join(args.out, "diff_vs_human_cts_main.png"))

    pd.DataFrame(funnel_rows).to_csv(os.path.join(args.out, "funnel.csv"), index=False)
    if sens_rows:
        sens = pd.concat(sens_rows)
        sens.to_csv(os.path.join(args.out, "sensitivity_all_metrics.csv"), index=False)
        cts = sens[sens["metric"] == "cts"][
            ["config", "variant", "memo_filter", "n_functions", "median_diff", "median_ci95_low",
             "median_ci95_high", "mean_diff", "ai_higher", "ai_lower", "unchanged", "wilcoxon_p", "t_stat", "p_ttest"]]
        cts.to_csv(os.path.join(args.out, "sensitivity_cts.csv"), index=False)
        show(cts, "SENSITIVITY: overall CTS under each configuration")
    if main_paired is not None and len(main_paired) < 30:
        print("\nNOTE: fewer than 30 functions in the main comparison; be careful with p-values.")
    print(f"\nSaved results to {args.out}/ (console_output.txt has this printout)")
    sys.stdout = sys.__stdout__
    console.close()


if __name__ == "__main__":
    main()