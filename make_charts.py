"""Makes the two presentation charts from the run results.

  1. correctness_by_project.png : % of AI answers that passed everything, per project
  2. similarity_histogram.png   : how similar each AI answer is to the developer's original

Run from the AiTestabilityStudy folder:  python make_charts.py
Needs matplotlib:                         pip install matplotlib
Reads runs/*/generation/checks.jsonl, so the numbers always match the current results.
"""
import glob
import json
import os

import matplotlib.pyplot as plt

RED, GREY, INK, MUTED, GRID, BG = "#C03221", "#C9C2BD", "#2B2B2B", "#6B6B6B", "#ECE7E3", "#FFFCF9"


def load_checks():
    """{project name: [check records]} for every project that has results."""
    out = {}
    for f in sorted(glob.glob(os.path.join("runs", "*", "generation", "checks.jsonl"))):
        project = f.split(os.sep)[1].split("__")[-1]  # "sindresorhus__ky" -> "ky"
        with open(f, encoding="utf-8") as fh:
            out[project] = [json.loads(line) for line in fh if line.strip()]
    return out


def style(ax, title):
    ax.set_facecolor(BG)
    ax.set_title(title, color=INK, fontsize=12, fontweight="bold", loc="left", pad=12)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color("#D8D2CD")
    ax.tick_params(colors=MUTED, labelsize=9, length=0)
    ax.set_axisbelow(True)


def correctness_chart(checks):
    rows = [(p, 100 * sum(1 for r in recs if r.get("correct")) / len(recs)) for p, recs in checks.items()]
    rows.sort(key=lambda x: x[1])  # lowest at the bottom, highest on top
    total = sum(len(r) for r in checks.values())
    correct = sum(1 for recs in checks.values() for r in recs if r.get("correct"))

    fig, ax = plt.subplots(figsize=(7, 4.2), facecolor=BG)
    bars = ax.barh([p for p, _ in rows], [v for _, v in rows], color=RED, height=0.65)
    for bar, (_, v) in zip(bars, rows):
        ax.text(bar.get_width() + 1, bar.get_y() + bar.get_height() / 2, f"{v:.0f}%", va="center", color=INK, fontsize=9)
    style(ax, f"Correct answers by project  ({correct}/{total} overall, {100 * correct / total:.0f}%)")
    ax.set_xlim(0, 100)
    ax.set_xticks([0, 25, 50, 75, 100])
    ax.set_xticklabels([f"{t}%" for t in [0, 25, 50, 75, 100]])
    ax.xaxis.grid(True, color=GRID)
    ax.tick_params(axis="y", colors=INK)
    fig.tight_layout()
    fig.savefig("correctness_by_project.png", dpi=200, facecolor=BG)
    print(f"saved correctness_by_project.png  ({correct}/{total} correct)")


def similarity_chart(checks):
    sims = sorted(r["similarity"] for recs in checks.values() for r in recs if r.get("similarity") is not None)
    bins = [0] * 10
    for s in sims:
        bins[min(9, int(s * 10))] += 1
    median = sims[len(sims) // 2] if len(sims) % 2 else (sims[len(sims) // 2 - 1] + sims[len(sims) // 2]) / 2
    labels = ["0–.1", ".1–.2", ".2–.3", ".3–.4", ".4–.5", ".5–.6", ".6–.7", ".7–.8", ".8–.9", ".9–1"]

    fig, ax = plt.subplots(figsize=(7, 4.2), facecolor=BG)
    colors = [GREY] * 9 + [RED]  # highlight the >= 0.9 bin (set aside as possible copies)
    bars = ax.bar(labels, bins, color=colors, width=0.7)
    for bar, n in zip(bars, bins):
        ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 1.5, str(n), ha="center", color=INK, fontsize=9)
    style(ax, f"AI answers by similarity to the original  ({len(sims)} answers, median {median:.2f})")
    ax.set_xlabel("Token similarity to the developer's code", color=MUTED, fontsize=9)
    ax.set_ylabel("Answers", color=MUTED, fontsize=9)
    ax.yaxis.grid(True, color=GRID)
    ax.tick_params(axis="x", colors=INK)
    fig.tight_layout()
    fig.savefig("similarity_histogram.png", dpi=200, facecolor=BG)
    print(f"saved similarity_histogram.png  (median {median:.2f}, {bins[9]} answers >= 0.9)")


if __name__ == "__main__":
    data = load_checks()
    if not data:
        raise SystemExit("No runs/*/generation/checks.jsonl found. Run this from the AiTestabilityStudy folder.")
    correctness_chart(data)
    similarity_chart(data)