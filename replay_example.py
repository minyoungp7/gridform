"""Runnable exact-count example from the spec using the shared scoring engine."""

from fractions import Fraction as F
from packages.scoring.engine import BASELINE, Scenario, optimize, score_layout


def choose(v, photo_min=0):
    result = optimize(Scenario(vertical_share=v * 100, photo_min=photo_min))
    if result["candidate"] is None:
        return None
    old, _ = score_layout(BASELINE, v * 100)
    candidate = result["candidate"]
    new, _ = score_layout(candidate["layout"], v * 100)
    return candidate["code"], old, new


if __name__ == "__main__":
    for mix in (30, 60, 80):
        winner, old, new = choose(F(mix, 100))
        print(f"{mix}% vertical | {winner} | {float(old):.2f} -> {float(new):.2f}")
    assert choose(F(3, 5)) == ("NCW", F(289, 6), F(355, 6))
    assert choose(F(9, 26))[0] == "LNW"
    assert choose(F(3, 5), photo_min=70)[0] == "LNW"
    assert choose(F(3, 5), photo_min=90) is None
