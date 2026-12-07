import glob
import json
import os
import re

import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats

RUNS_DIR = "runs"
SIM_THRESHOLD = 0.9
N_BOOT = 5000


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def count_code_lines(code):
    # Number of lines that contain code (no blank lines, no comment-only lines).
    code = re.sub(r"/\*[\s\S]*?\*/", "", code)  # remove block comments
    lines = [line.strip() for line in code.split("\n")]
    return sum(1 for line in lines if line and not line.startswith("//"))


def is_used(row):
    if not row["correct"] or row["identical"]:
        return False
    if (row["similarity"] or 0) >= SIM_THRESHOLD:
        return False
    return row["humanStripped"] is not None and row["aiStripped"] is not None


def load_answers():
    rows = []
    for scores_file in sorted(glob.glob(os.path.join(RUNS_DIR, "*", "generation", "scores.jsonl"))):
        project_dir = os.path.dirname(os.path.dirname(scores_file))
        project = os.path.basename(project_dir)

        ai_bodies = {}
        for g in read_jsonl(os.path.join(project_dir, "generation", "generations.jsonl")):
            ai_bodies[(g["id"], g["sample"])] = g.get("body") or ""

        with open(os.path.join(project_dir, "candidates.json"), encoding="utf-8") as f:
            human_bodies = {c["id"]: c["bodyText"] for c in json.load(f)}

        for row in read_jsonl(scores_file):
            if not is_used(row):
                continue
            rows.append({
                "project": project,
                "id": row["id"],
                "human_lines": count_code_lines(human_bodies[row["id"]]),
                "ai_lines": count_code_lines(ai_bodies[(row["id"], row["sample"])]),
                "human_bc": row["humanStripped"]["BC_score"],
                "ai_bc": row["aiStripped"]["BC_score"],
            })
    return pd.DataFrame(rows)


def per_function(answers):
    df = answers.groupby(["project", "id"]).mean().reset_index()
    df["diff_lines"] = df["ai_lines"] - df["human_lines"]
    df["diff_bc"] = df["ai_bc"] - df["human_bc"]
    df["human_density"] = df["human_bc"] / df["human_lines"]
    df["ai_density"] = df["ai_bc"] / df["ai_lines"]
    df["diff_density"] = df["ai_density"] - df["human_density"]
    return df


def compare(label, human, ai):
    # Median of each version, the paired difference, and a Wilcoxon signed-rank test.
    diff = ai - human
    p = stats.wilcoxon(diff[diff != 0]).pvalue
    print(f"{label:28s} human median {np.median(human):6.2f} | AI median {np.median(ai):6.2f} | "
          f"median diff {np.median(diff):+.2f}, mean diff {diff.mean():+.2f} | "
          f"AI higher {(diff > 0).sum()}, lower {(diff < 0).sum()}, same {(diff == 0).sum()} | "
          f"Wilcoxon p = {p:.2g}")


def bootstrap_ci(values, statistic):
    rng = np.random.default_rng(0)
    samples = [statistic(rng.choice(values, len(values))) for _ in range(N_BOOT)]
    return np.percentile(samples, [2.5, 97.5])


def main():
    df = per_function(load_answers())
    print(f"Functions: {len(df)}\n")

    compare("Code lines", df["human_lines"], df["ai_lines"])
    compare("Branches (BC score)", df["human_bc"], df["ai_bc"])
    compare("Branches per code line", df["human_density"], df["ai_density"])
    print(f"\nAI / human length, median ratio: {np.median(df['ai_lines'] / df['human_lines']):.2f}")

    # Does the extra branching follow the extra length?
    rho, p = stats.spearmanr(df["diff_lines"], df["diff_bc"])
    print(f"Spearman correlation, extra lines vs extra branches: rho = {rho:.2f}, p = {p:.2g}")

    model = smf.ols("diff_bc ~ diff_lines", data=df).fit()
    print(f"Regression: extra branches = {model.params['Intercept']:.2f} "
          f"+ {model.params['diff_lines']:.3f} x extra lines "
          f"(intercept p = {model.pvalues['Intercept']:.2g}, slope p = {model.pvalues['diff_lines']:.2g}, "
          f"R^2 = {model.rsquared:.2f})")

    # Functions where the AI did not write more code
    for label, subset in [("AI within 1 line of the human length", df[df["diff_lines"].abs() <= 1]),
                          ("AI not longer than the human", df[df["diff_lines"] <= 0])]:
        d = subset["diff_bc"]
        print(f"{label}: {len(subset)} functions; more branches {(d > 0).sum()}, "
              f"fewer {(d < 0).sum()}, same {(d == 0).sum()}, median change {d.median():+.2f}")

    # How close are the two densities?
    density = df["diff_density"].to_numpy()
    med_lo, med_hi = bootstrap_ci(density, np.median)
    mean_lo, mean_hi = bootstrap_ci(density, np.mean)
    print(f"\nDensity difference: median {np.median(density):+.3f} (95% CI {med_lo:+.3f} to {med_hi:+.3f}), "
          f"mean {density.mean():+.3f} (95% CI {mean_lo:+.3f} to {mean_hi:+.3f}); "
          f"typical human density {df['human_density'].median():.3f}")


if __name__ == "__main__":
    main()