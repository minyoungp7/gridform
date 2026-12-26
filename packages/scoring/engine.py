"""Exact arithmetic for the fictional, aggregate-count demo in the project spec.

This module deliberately does not infer passing frames from aggregate counts.
It has no renderer, model API, external service, or browser dependency.
"""

from dataclasses import dataclass
from fractions import Fraction
from itertools import product
import json
import math
from pathlib import Path
from typing import Mapping


PROJECT_FILE = Path(__file__).resolve().parents[2] / "fixtures/demo/project.json"
PROJECT = json.loads(PROJECT_FILE.read_text(encoding="utf-8"))
COUNTS = {name: {zone: tuple(count) for zone, count in zones.items()}
          for name, zones in PROJECT["counts"].items()}
NAMES = tuple(sponsor["id"] for sponsor in PROJECT["sponsors"])
PRIORITIES = tuple(sponsor["priority"] for sponsor in PROJECT["sponsors"])
BASELINE = tuple(sponsor["baseline_zone"] for sponsor in PROJECT["sponsors"])
VERTICAL_TOTAL = PROJECT["sample_counts"]["vertical"]
PHOTO_TOTAL = PROJECT["sample_counts"]["photo"]
VERSION = "synthetic-counts-v1"


class ValidationError(ValueError):
    """An invalid scenario or an invalid measurement, never a geometric failure."""


def _number(value, field, low=0, high=100):
    if isinstance(value, bool) or not isinstance(value, (int, float, Fraction)):
        raise ValidationError(f"{field} must be a number between {low} and {high}.")
    if not math.isfinite(value) or not low <= value <= high:
        raise ValidationError(f"{field} must be between {low} and {high}.")
    return Fraction(str(value)) if isinstance(value, float) else Fraction(value)


@dataclass(frozen=True)
class Scenario:
    vertical_share: Fraction = Fraction(60)
    photo_min: Fraction = Fraction(0)
    max_loss_points: Fraction = Fraction(5)
    locked: bool = False

    def __post_init__(self):
        for field in ("vertical_share", "photo_min", "max_loss_points"):
            object.__setattr__(self, field, _number(getattr(self, field), field))
        if not isinstance(self.locked, bool):
            raise ValidationError("locked must be true or false.")

    @classmethod
    def from_dict(cls, data):
        if not isinstance(data, dict):
            raise ValidationError("The scenario must be a JSON object.")
        unknown = set(data) - {"vertical_share", "photo_min", "max_loss_points", "locked"}
        if unknown:
            raise ValidationError("Unknown scenario fields: " + ", ".join(sorted(unknown)))
        return cls(**data)

    def as_dict(self):
        return {"vertical_share": float(self.vertical_share), "photo_min": float(self.photo_min),
                "max_loss_points": float(self.max_loss_points), "locked": self.locked}


def validate_layout(layout):
    if isinstance(layout, Mapping):
        if set(layout) != set(NAMES):
            raise ValidationError("A layout must assign exactly Aster, Pico and Vale.")
        layout = tuple(layout[name] for name in NAMES)
    layout = tuple(layout)
    if len(layout) != len(NAMES):
        raise ValidationError("Every required sponsor needs one placement.")
    for name, zone in zip(NAMES, layout):
        if zone not in COUNTS[name]:
            raise ValidationError(f"{name} is not eligible for zone {zone}.")
    if len(set(layout)) != len(layout):
        raise ValidationError("Two sponsors cannot occupy the same exclusive zone.")
    for sponsor, zone in zip(PROJECT["sponsors"], layout):
        if sponsor["locked_zone"] and zone != sponsor["locked_zone"]:
            raise ValidationError(f"{sponsor['id']} is locked to {sponsor['locked_zone']}.")
    return layout


def score_layout(layout, vertical_share):
    """Return exact (team, sponsor scores) at vertical_share percent, 0..100."""
    layout = validate_layout(layout)
    v = _number(vertical_share, "vertical_share") / 100
    scores = tuple(100 * (v * Fraction(COUNTS[name][zone][0], VERTICAL_TOTAL)
                         + (1 - v) * Fraction(COUNTS[name][zone][1], PHOTO_TOTAL))
                   for name, zone in zip(NAMES, layout))
    return sum(weight * score for weight, score in zip(PRIORITIES, scores)) / sum(PRIORITIES), scores


def rounded(value):
    return round(float(value), 2)


def layout_result(layout, vertical_share):
    team, scores = score_layout(layout, vertical_share)
    return {"layout": dict(zip(NAMES, layout)), "code": "".join(layout), "team_score": rounded(team),
            "sponsors": [{"id": name, "zone": zone, "priority": priority,
                          "vertical_passes": COUNTS[name][zone][0], "vertical_total": VERTICAL_TOTAL,
                          "photo_passes": COUNTS[name][zone][1], "photo_total": PHOTO_TOTAL,
                          "vertical_score": rounded(Fraction(100 * COUNTS[name][zone][0], VERTICAL_TOTAL)),
                          "photo_score": rounded(Fraction(100 * COUNTS[name][zone][1], PHOTO_TOTAL)),
                          "blended_score": rounded(score)}
                         for name, zone, priority, score in zip(NAMES, layout, PRIORITIES, scores)]}


def _search(scenario):
    old_team, old_scores = score_layout(BASELINE, scenario.vertical_share)
    options = []
    eligible = []
    for layout in product(*(COUNTS[name] for name in NAMES)):
        if len(set(layout)) != len(layout):
            continue
        total, scores = score_layout(layout, scenario.vertical_share)
        reasons = []
        if scenario.locked and layout != BASELINE:
            reasons.append("The artwork is frozen; all placements must stay in their baseline zones.")
        photo = Fraction(100 * COUNTS["Aster"][layout[0]][1], PHOTO_TOTAL)
        if photo < scenario.photo_min:
            reasons.append(f"Aster passes {float(photo):g}% of photos, below its {float(scenario.photo_min):g}% minimum.")
        for name, score, before in zip(NAMES, scores, old_scores):
            if score < before - scenario.max_loss_points:
                reasons.append(f"{name} loses {float(before - score):g} blended points; the protection allows {float(scenario.max_loss_points):g}.")
        moved = sum(a != b for a, b in zip(layout, BASELINE))
        options.append({"code": "".join(layout), "layout": dict(zip(NAMES, layout)),
                        "team_score": rounded(total), "feasible": not reasons,
                        "selected": False, "reasons": reasons, "moved": moved})
        if not reasons:
            eligible.append((-total, moved, layout))
    winner = min(eligible)[2] if eligible else None
    for option in options:
        option["selected"] = winner is not None and option["code"] == "".join(winner)
    return winner, options


def optimize(scenario=None):
    scenario = scenario or Scenario()
    if isinstance(scenario, dict):
        scenario = Scenario.from_dict(scenario)
    winner, alternatives = _search(scenario)
    baseline = layout_result(BASELINE, scenario.vertical_share)
    candidate = layout_result(winner, scenario.vertical_share) if winner else None
    old_team, old_scores = score_layout(BASELINE, scenario.vertical_share)
    new_team, new_scores = score_layout(winner, scenario.vertical_share) if winner else (None, ())
    deltas = []
    if winner:
        for i, name in enumerate(NAMES):
            old_v, old_p = COUNTS[name][BASELINE[i]]
            new_v, new_p = COUNTS[name][winner[i]]
            deltas.append({"id": name, "from_zone": BASELINE[i], "to_zone": winner[i],
                           "vertical_points": rounded(Fraction(100 * (new_v - old_v), VERTICAL_TOTAL)),
                           "photo_points": rounded(Fraction(100 * (new_p - old_p), PHOTO_TOTAL)),
                           "blended_points": rounded(new_scores[i] - old_scores[i]),
                           "vertical_seconds": new_v - old_v, "photo_count": new_p - old_p})
    sensitivity = []
    for mix in (30, 60, 80):
        check = Scenario(mix, scenario.photo_min, scenario.max_loss_points, scenario.locked)
        selected, _ = _search(check)
        old, _ = score_layout(BASELINE, mix)
        new, _ = score_layout(selected, mix) if selected else (None, ())
        sensitivity.append({"vertical_share": mix, "code": "".join(selected) if selected else None,
                            "status": "optimal" if selected else "infeasible", "baseline_score": rounded(old),
                            "candidate_score": rounded(new) if new is not None else None,
                            "delta": rounded(new - old) if new is not None else None})
    reasons = []
    if not winner:
        reasons = list(dict.fromkeys(reason for option in alternatives for reason in option["reasons"]))
    elif winner == BASELINE:
        reasons = ["The original layout wins under the current constraints. Exact ties keep the fewest moved marks."]
    else:
        reasons = ["The selected layout maximizes the priority-weighted score while respecting every configured protection."]
    return {"status": "optimal" if winner else "infeasible", "evidence_type": "synthetic_counts",
            "frame_evidence_available": False, "approval": "draft", "scenario": scenario.as_dict(),
            "metric_version": VERSION, "project_version": PROJECT["id"],
            "baseline": baseline, "candidate": candidate,
            "team_delta": rounded(new_team - old_team) if winner else None,
            "sponsor_deltas": deltas, "alternatives": alternatives, "sensitivity": sensitivity,
            "sensitive": len({item["code"] for item in sensitivity}) > 1,
            "reasons": reasons, "disclaimer": PROJECT["disclaimer"]}
