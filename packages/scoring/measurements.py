"""Pure threshold helpers for the future renderer; no fabricated image evidence."""

from fractions import Fraction
import math
from .engine import ValidationError


def classify_measurement(*, full_pixels, visible_pixels, visible_width, visible_height,
                         output_width, output_height, front_facing, render_ok=True):
    if not render_ok:
        raise ValidationError("RENDER_ERROR: incomplete evidence blocks scoring.")
    if not isinstance(front_facing, bool):
        raise ValidationError("front_facing must be a boolean.")
    for name, value in {"full_pixels": full_pixels, "visible_pixels": visible_pixels,
                        "visible_width": visible_width, "visible_height": visible_height,
                        "output_width": output_width, "output_height": output_height}.items():
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValidationError(f"{name} must be a non-negative pixel count.")
    if not output_width or not output_height:
        raise ValidationError("Output dimensions must be positive.")
    if visible_pixels > full_pixels:
        raise ValidationError("Visible ink cannot exceed the reference ink area.")
    if visible_width > output_width or visible_height > output_height:
        raise ValidationError("Visible bounds cannot extend beyond the output.")
    if visible_pixels > visible_width * visible_height:
        raise ValidationError("Visible ink cannot exceed its bounding box.")
    coverage = Fraction(visible_pixels, full_pixels) if full_pixels else Fraction(0)
    size = Fraction(min(visible_width, visible_height), min(output_width, output_height))
    reasons = []
    if not front_facing:
        reasons.append("BACK_FACING")
    if not full_pixels:
        reasons.append("DEGENERATE_PROJECTION")
    if coverage < Fraction(4, 5):
        reasons.append("LOW_COVERAGE")
    if size < Fraction(1, 40):
        reasons.append("TOO_SMALL")
    return {"pass": not reasons, "coverage": float(coverage), "size_ratio": float(size), "reasons": reasons}


def channel_score(samples):
    """All valid samples stay in the denominator; incomplete evidence raises."""
    numerator = Fraction(0)
    denominator = Fraction(0)
    for sample in samples:
        if sample.get("render_ok") is False or sample.get("pass") is None:
            raise ValidationError("RENDER_ERROR: incomplete evidence blocks scoring.")
        if not isinstance(sample["pass"], bool):
            raise ValidationError("A sample verdict must be a boolean.")
        weight = sample.get("weight", 1)
        if isinstance(weight, bool) or not isinstance(weight, (int, float, Fraction)) or not math.isfinite(weight) or weight <= 0:
            raise ValidationError("Sample weights must be finite and positive.")
        weight = Fraction(str(weight)) if isinstance(weight, float) else Fraction(weight)
        numerator += weight * int(sample["pass"])
        denominator += weight
    if not denominator:
        raise ValidationError("MISSING_COVERAGE: a scored channel needs usable samples.")
    return 100 * numerator / denominator
