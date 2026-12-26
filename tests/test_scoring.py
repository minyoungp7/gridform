from fractions import Fraction as F
import unittest

from packages.scoring.engine import BASELINE, Scenario, ValidationError, optimize, score_layout, validate_layout
from packages.scoring.measurements import channel_score, classify_measurement
from replay_example import choose


class SolverTests(unittest.TestCase):
    def test_spec_exact_scores(self):
        self.assertEqual(choose(F(3, 5)), ("NCW", F(289, 6), F(355, 6)))
        self.assertEqual(choose(F(3, 10)), ("LNW", F(689, 12), F(689, 12)))
        self.assertEqual(choose(F(4, 5)), ("NCW", F(42), F(185, 3)))

    def test_exact_tie_keeps_original(self):
        self.assertEqual(choose(F(9, 26))[0], "LNW")

    def test_photo_floor_changes_winner_or_proves_infeasible(self):
        self.assertEqual(choose(F(3, 5), 70)[0], "LNW")
        self.assertIsNone(choose(F(3, 5), 90))
        result = optimize(Scenario(photo_min=90))
        self.assertEqual(result["status"], "infeasible")
        self.assertIsNone(result["candidate"])
        self.assertIsNone(result["team_delta"])
        self.assertTrue(any("minimum" in reason for reason in result["reasons"]))

    def test_protection_and_separate_channel_losses(self):
        result = optimize()
        swap = next(item for item in result["alternatives"] if item["code"] == "NLW")
        self.assertFalse(swap["feasible"])
        self.assertIn("Pico loses 36", swap["reasons"][0])
        pico = result["sponsor_deltas"][1]
        self.assertEqual((pico["vertical_seconds"], pico["blended_points"]), (-1, -3))
        aster = result["sponsor_deltas"][0]
        self.assertEqual((aster["vertical_seconds"], aster["photo_count"]), (12, -3))
        self.assertEqual(result["team_delta"], 11)
        self.assertTrue(result["sensitive"])

    def test_no_loss_protection_keeps_original(self):
        result = optimize(Scenario(max_loss_points=0))
        self.assertEqual(result["candidate"]["code"], "LNW")
        self.assertEqual(result["team_delta"], 0)
        self.assertTrue(all(delta["blended_points"] == 0 for delta in result["sponsor_deltas"]))

    def test_frozen_layout(self):
        result = optimize(Scenario(locked=True))
        self.assertEqual(result["candidate"]["code"], "LNW")
        self.assertFalse(result["sensitive"])
        self.assertEqual(optimize(Scenario(locked=True, photo_min=90))["status"], "infeasible")

    def test_channel_extremes_recompute_baseline(self):
        self.assertEqual(score_layout(BASELINE, 0)[1], (F(80), F(60), F(40)))
        self.assertEqual(score_layout(BASELINE, 100)[1], (F(15), F(70), F(30)))

    def test_invalid_scenarios(self):
        for data in ({"vertical_share": -1}, {"vertical_share": 101}, {"vertical_share": True},
                     {"vertical_share": float("nan")}, {"vertical_share": float("inf")},
                     {"photo_min": "70"}, {"locked": 1}, {"max_loss_points": -5},
                     {"price": 100}, [], None):
            with self.subTest(data=data), self.assertRaises(ValidationError):
                Scenario.from_dict(data)

    def test_exclusive_and_eligible_zones(self):
        for layout in (("N", "N", "W"), ("L", "N", "C"), ("L", "N")):
            with self.subTest(layout=layout), self.assertRaises(ValidationError):
                validate_layout(layout)


class ThresholdTests(unittest.TestCase):
    def measure(self, **overrides):
        values = {"full_pixels": 1000, "visible_pixels": 800, "visible_width": 40,
                  "visible_height": 27, "output_width": 1080, "output_height": 1920,
                  "front_facing": True}
        return classify_measurement(**(values | overrides))

    def test_inclusive_cutoffs(self):
        self.assertTrue(self.measure()["pass"])
        self.assertEqual(self.measure(visible_height=26)["reasons"], ["TOO_SMALL"])
        self.assertEqual(self.measure(visible_pixels=799)["reasons"], ["LOW_COVERAGE"])

    def test_occlusion_and_back_facing_fail(self):
        self.assertFalse(self.measure(visible_pixels=500)["pass"])
        self.assertFalse(self.measure(front_facing=False)["pass"])
        self.assertFalse(self.measure(full_pixels=0, visible_pixels=0, visible_width=0, visible_height=0)["pass"])

    def test_data_errors_block_scoring(self):
        with self.assertRaises(ValidationError):
            self.measure(render_ok=False)
        with self.assertRaises(ValidationError):
            self.measure(visible_pixels=1001)
        with self.assertRaises(ValidationError):
            channel_score([])
        with self.assertRaises(ValidationError):
            channel_score([{"pass": True}, {"pass": None, "render_ok": False}])

    def test_hidden_samples_remain_in_denominator(self):
        self.assertEqual(channel_score([{"pass": True}, {"pass": False}]), F(50))

    def test_splitting_duration_does_not_change_score(self):
        original = [{"pass": True, "weight": 2}, {"pass": False, "weight": 3}]
        split = [{"pass": True, "weight": 1}, {"pass": True, "weight": 1}, {"pass": False, "weight": 3}]
        self.assertEqual(channel_score(original), channel_score(split))


if __name__ == "__main__":
    unittest.main()
