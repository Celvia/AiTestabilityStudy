import argparse, glob, json, os, sys
import numpy as np
import pandas as pd
import matplotlib

try:
    from scipy import stats
except ImportError:
    stats = None
    
matplotlib.use('Agg')
import matplotlib.pyplot as plt


def is_metric(key):
    return key == "cts" or key.endswith("_norm")


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def records_from(obj):
    if isinstance(obj, list):
        return obj
    if isinstance(obj, dict):
        for k in ("candidates", "functions", "items", "records", "selected"):
            if isinstance(obj.get(k), list):
                return obj[k]
        vals = list(obj.values())
        if vals and all(isinstance(v, dict) for v in vals):
            out = []
            for k, v in obj.items():
                v = dict(v)
                v.setdefault("id", k)
                out.append(v)
            return out
    raise ValueError("Unrecognised candidates.json structure")


def load_ids(path):
    if not path:
        return None
    obj = load_json(path)
    if isinstance(obj, dict):
        obj = obj.get("ids", list(obj.keys()))
    return {x["id"] if isinstance(x, dict) else x for x in obj}


def load_human(runs_dir, ids):
    rows = []
    for path in sorted(glob.glob(os.path.join(runs_dir, "*", "candidates.json"))):
        project = os.path.basename(os.path.dirname(path))
        for rec in records_from(load_json(path)):
            if ids is not None and rec.get("id") not in ids:
                continue
            h = rec.get("human")
            if not isinstance(h, dict):
                continue
            row = {"id": rec["id"], "project": project,
                   "set": rec.get("set"),
                   "kind": rec.get("kind"),
                   "is_async": rec.get("isAsync"),
                   "context_level": (rec.get("context") or {}).get("level"),
                   "sloc": (rec.get("metrics") or {}).get("sloc"),
                   "cc": (rec.get("metrics") or {}).get("cc")}
            for k, v in h.items():
                if is_metric(k) and isinstance(v, (int, float)):
                    row["human_" + k] = float(v)
            rows.append(row)
    df = pd.DataFrame(rows)
    if not df.empty and df["id"].duplicated().any():
        print(f"WARNING: {int(df['id'].duplicated().sum())} duplicate human ids across "
              "runs/ folders; keeping the first of each.")
        df = df.drop_duplicates(subset="id", keep="first")
    return df


def load_ai(runs_dir, ids):
    rows = []
    pattern = os.path.join(runs_dir, "*", "generation", "checks.jsonl")
    for path in sorted(glob.glob(pattern)):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                if ids is not None and rec.get("id") not in ids:
                    continue
                row = {"id": rec["id"], "correct": bool(rec.get("correct")),
                       "similarity": rec.get("similarity"),
                       "identical": bool(rec.get("identical"))}
                a = rec.get("ai")
                if isinstance(a, dict):
                    for k, v in a.items():
                        if is_metric(k) and isinstance(v, (int, float)):
                            row["ai_" + k] = float(v)
                rows.append(row)
    return pd.DataFrame(rows)


def diff(paired, m):
    d = (paired["ai_" + m] - paired["human_" + m]).to_numpy(dtype=float)
    return np.where(np.abs(d) < 1e-9, 0.0, d)


def rank_biserial(d):
    """Paired rank-biserial correlation on the non-zero differences (-1..1)."""
    d = d[d != 0]
    if len(d) == 0:
        return np.nan
    ranks = stats.rankdata(np.abs(d))
    w_pos = ranks[d > 0].sum()
    w_neg = ranks[d < 0].sum()
    return (w_pos - w_neg) / (w_pos + w_neg)


def holm(pvals):
    """Holm-Bonferroni adjusted p-values (NaN entries are ignored)."""
    p = np.array(pvals, dtype=float)
    out = np.full_like(p, np.nan)
    idx = [i for i in range(len(p)) if not np.isnan(p[i])]
    order = sorted(idx, key=lambda i: p[i])
    m = len(order)
    running = 0.0
    for rank, i in enumerate(order):
        adj = min(1.0, (m - rank) * p[i])
        running = max(running, adj)
        out[i] = running
    return out


def compare(paired, metrics):
    rows = []
    for m in metrics:
        d = diff(paired, m)
        n_nonzero = int((d != 0).sum())
        p = np.nan
        if stats is not None and n_nonzero >= 1:
            try:
                p = stats.wilcoxon(d[d != 0], alternative="two-sided").pvalue
            except ValueError:
                p = np.nan
        rows.append({
            "metric": m,
            "n_functions": len(d),
            "median_human": paired["human_" + m].median(),
            "median_ai": paired["ai_" + m].median(),
            "median_diff": np.median(d),
            "mean_diff": d.mean(),
            "ai_higher": int((d > 0).sum()),
            "ai_lower": int((d < 0).sum()),
            "unchanged": int((d == 0).sum()),
            "rank_biserial": rank_biserial(d) if stats is not None else np.nan,
            "wilcoxon_p": p,
        })
    res = pd.DataFrame(rows)
    is_dim = res["metric"] != "cts"
    res["p_holm_dims"] = np.nan
    res.loc[is_dim, "p_holm_dims"] = holm(res.loc[is_dim, "wilcoxon_p"].to_list())
    return res


def plot_dimension_diffs(paired, dims, path):
    fig, ax = plt.subplots(figsize=(7, 4.5))
    for i, m in enumerate(dims):
        d = diff(paired, m)
        jitter = np.random.default_rng(0).uniform(-0.12, 0.12, len(d))
        ax.scatter(d, np.full(len(d), i) + jitter, alpha=0.7, s=28)
        ax.plot([np.median(d)] * 2, [i - 0.3, i + 0.3], color="black", lw=2)
    ax.axvline(0, color="grey", lw=1, ls="--")
    ax.set_yticks(range(len(dims)))
    ax.set_yticklabels([m.replace("_norm", "") for m in dims])
    ax.set_xlabel("AI minus human (per function; black bar = median)")
    ax.set_title("Per-dimension difference (pilot)")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_regression_check(paired, path):
    """Diff in CTS against human CTS: a downward slope hints at regression to the mean."""
    d = diff(paired, "cts")
    fig, ax = plt.subplots(figsize=(5.5, 4.5))
    ax.scatter(paired["human_cts"], d, alpha=0.8)
    ax.axhline(0, color="grey", lw=1, ls="--")
    ax.set_xlabel("Human CTS")
    ax.set_ylabel("AI minus human CTS")
    ax.set_title("Difference vs starting score")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", default="runs")
    ap.add_argument("--ids", default=None, help="pilot.json (optional id filter)")
    ap.add_argument("--out", default="analysis_out")
    args = ap.parse_args()

    ids = load_ids(args.ids)
    human = load_human(args.runs, ids)
    ai = load_ai(args.runs, ids)
    if human.empty or ai.empty:
        sys.exit("No data found. Run from AiTestabilityStudy and check --runs / --ids.")

    # Step 1-2: keep working answers, average per function
    n_answers = ai.groupby("id").size().rename("n_answers")
    ok = ai[ai["correct"]]
    n_correct = ok.groupby("id").size().rename("n_correct")
    ai_cols = [c for c in ai.columns if c.startswith("ai_")]
    ai_mean = ok.groupby("id")[ai_cols].mean()
    extra = ok.groupby("id").agg(mean_similarity=("similarity", "mean"),
                                 any_identical=("identical", "max"))
    ai_mean = ai_mean.join(extra)

    # Step 3: pair on id
    paired = (human.set_index("id")
              .join(n_answers).join(n_correct).join(ai_mean, how="left"))
    paired["n_answers"] = paired["n_answers"].fillna(0).astype(int)
    paired["n_correct"] = paired["n_correct"].fillna(0).astype(int)

    total_fn = len(paired)
    dropped = paired[paired["n_correct"] == 0]
    paired = paired[paired["n_correct"] > 0].dropna(subset=ai_cols, how="any")

    metrics = [c[len("human_"):] for c in paired.columns
               if c.startswith("human_") and ("ai_" + c[len("human_"):]) in paired.columns]
    dims = [m for m in metrics if m != "cts"]

    print(f"Functions in sample:            {total_fn}")
    print(f"AI answers read:                {int(n_answers.sum())}")
    print(f"AI answers marked correct:      {int(n_correct.sum())}")
    print(f"Functions with >=1 correct AI:  {len(paired)}")
    print(f"Functions dropped (no correct): {len(dropped)}")
    print()

    if len(paired) < 2:
        sys.exit("Fewer than 2 paired functions: nothing to compare yet.")

    results = compare(paired, ["cts"] + dims)
    pd.set_option("display.width", 200)
    pd.set_option("display.float_format", lambda x: f"{x:.3f}")
    print(results.to_string(index=False))
    if len(paired) < 20:
        print(f"\nNOTE: only {len(paired)} paired functions. Treat this as descriptive; "
              "p-values are not meaningful at this size.")
    if stats is None:
        print("NOTE: scipy not installed, so p-values and effect sizes were skipped "
              "(pip install scipy).")

    os.makedirs(args.out, exist_ok=True)
    paired.reset_index().to_csv(os.path.join(args.out, "paired.csv"), index=False)
    results.to_csv(os.path.join(args.out, "results.csv"), index=False)
    plot_dimension_diffs(paired, dims, os.path.join(args.out, "dimension_diffs.png"))
    plot_regression_check(paired, os.path.join(args.out, "diff_vs_human_cts.png"))
    print(f"\nSaved paired.csv, results.csv and two plots to {args.out}/")

if __name__ == "__main__":
    main()