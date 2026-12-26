"""Compile the exact Python solver's results for every public UI decision boundary."""
import json
from pathlib import Path

from packages.scoring.engine import BASELINE, PROJECT, Scenario, optimize, score_layout


OUT = Path(__file__).resolve().parents[1] / ".hosted/livery-replay/dist"


def breakpoints(mix):
    """Feasibility changes only when a sponsor's allowed loss reaches its actual loss."""
    before = score_layout(BASELINE, mix)[1]
    for alt in optimize(Scenario(vertical_share=mix))["alternatives"]:
        after = score_layout(alt["layout"], mix)[1]
        for old, new in zip(before, after):
            if old > new:
                yield float(old - new)


def build():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "project.json").write_text(json.dumps(PROJECT), encoding="utf-8")
    sensitivity_limits = {loss for mix in (30, 60, 80) for loss in breakpoints(mix)}
    for mix in range(0, 101, 5):
        limits = sorted({0, *breakpoints(mix)} | sensitivity_limits)
        rows = {}
        for floor in (0, 50, 70, 80, 90):
            for freeze in (False, True):
                results = []
                for limit in limits:
                    result = optimize(Scenario(mix, floor, limit, freeze))
                    results.append(result)
                rows[f"{floor}-{int(freeze)}"] = results
        (OUT / f"mix-{mix}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    build()
