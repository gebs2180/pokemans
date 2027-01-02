"""Tests for score.py on made-up cards: python -m unittest test_score"""

import contextlib
import io
import tempfile
import unittest
from pathlib import Path

import score


def label(card, grade, company="PSA", status="", known="2026-12-01", **extra):
    return dict({"card_id": card, "company": company, "grade": grade, "cert_status": status, "grade_known_at": known}, **extra)


def guess(card, grade, source="ours", at="2026-11-01", **p):
    return dict({"card_id": card, "source": source, "grade": grade, "predicted_at": at}, **p)


class Rates(unittest.TestCase):

    def test_hits_use_folded_grades_and_errors_use_grades_as_given(self):
        r = score.rates([(9, 9), (8.5, 8), (8.5, 7), (9, 7), (9, 10)])
        self.assertEqual((r["n"], r["exact"], r["within_one"]), (5, 2, 4))
        self.assertAlmostEqual(r["mean_error"], (0 + 0.5 + 1.5 + 2 + 1) / 5)
        self.assertAlmostEqual(r["bias"], (0 - 0.5 - 1.5 - 2 + 1) / 5)

    def test_wilson_matches_the_backend(self):
        # ConditionCalibration.wilson: 55 cards at a 90% rate just clear 80% (docs/validation-plan.md, sample size).
        self.assertGreaterEqual(score.wilson(50, 55)[0], 0.80)
        self.assertLess(score.wilson(11, 12)[0], 0.80)

    def test_a_result_without_a_number_counts_as_zero(self):
        r = score.report([label("a", "")], [guess("a", "9")])
        self.assertEqual(r["sources"]["ours"]["mean_error"], 9)
        self.assertIn("U", r["sources"]["ours"]["by_returned_grade"])


class Population(unittest.TestCase):

    def test_other_companies_and_mismatched_certs_are_left_out_and_counted(self):
        r = score.report([label("a", "9"), label("b", "9", company="CGC"), label("c", "9", status="MISMATCH")],
                         [guess(c, "9") for c in "abc"])
        self.assertEqual(r["sources"]["ours"]["n"], 1)
        self.assertEqual(sum(r["labels_left_out"].values()), 2)
        self.assertEqual(r["cards_without_a_label"], 2)

    def test_a_prediction_made_once_the_grade_was_known_never_counts(self):
        r = score.report([label("a", "9"), label("b", "8"), label("c", "8", known="")],
                         [guess("a", "9"), guess("b", "8", at="2026-12-01"), guess("c", "8")])
        self.assertEqual(r["sources"]["ours"]["n"], 1)
        self.assertEqual(r["predictions_left_out"], {"ours: made after the grade was known": 1,
                                                     "ours: can't tell if it was made before the grade was known": 1})

    def test_a_bare_date_on_the_day_the_grade_was_known_is_too_late(self):
        labels = [label("a", "9", known="2026-12-01T10:00"), label("b", "9", known="2026-12-01T10:00")]
        r = score.report(labels, [guess("a", "9", at="2026-12-01"), guess("b", "9", at="2026-12-01T09:00")])
        self.assertEqual(r["sources"]["ours"]["n"], 1)

    def test_a_grader_can_call_a_card_ungradable(self):
        r = score.report([label("a", ""), label("b", "")], [guess("a", "U"), guess("b", "0")])
        self.assertEqual(r["sources"]["ours"]["exact"], 2)

    def test_duplicates_and_bad_grades_stop_the_run(self):
        for labels, guesses in (([label("a", "9"), label("a", "8")], []),
                                ([label("a", "9")], [guess("a", "9"), guess("a", "8")]),
                                ([label("a", "11")], []),
                                ([label("a", "9", status="MISMATCHED")], []),
                                ([label("a", "9")], [guess("a", "nine")]),
                                ([label("a", "9")], [guess("a", "9", source=score.ALWAYS_NINE)])):
            with self.assertRaises(score.InputError):
                score.report(labels, guesses)

    def test_graders_are_compared_on_the_cards_they_all_answered(self):
        r = score.report([label(c, "8") for c in "abc"],
                         [guess("a", "8"), guess("b", "8"), guess("c", "4"), guess("a", "9", "other"), guess("b", "9", "other")])
        self.assertEqual(r["sources"]["ours"]["n"], 3)
        self.assertEqual(r["same_cards"]["ours"]["n"], 2)
        self.assertEqual(r["same_cards"]["ours"]["mean_error"], 0)


class Baseline(unittest.TestCase):

    def test_always_nine_is_scored_on_the_same_cards(self):
        s = score.report([label("a", "9"), label("b", "6")], [guess("a", "9"), guess("b", "6")])["sources"]["ours"]
        self.assertEqual(s["always_9"]["mean_error"], 1.5)
        self.assertEqual(s["against_always_9"]["difference"], -1.5)

    def test_a_small_set_gets_no_verdict_however_good_it_looks(self):
        s = score.report([label(str(i), "5") for i in range(12)], [guess(str(i), "5") for i in range(12)])
        self.assertEqual(s["sources"]["ours"]["against_always_9"]["verdict"], "too few to tell")

    def test_enough_cards_from_one_submitter_get_no_verdict_either(self):
        cards = [str(i) for i in range(40)]
        one = score.report([label(c, "5", group="zed") for c in cards], [guess(c, "5") for c in cards])
        self.assertEqual(one["sources"]["ours"]["against_always_9"]["verdict"], "too few to tell")
        unsaid = score.report([label(c, "5") for c in cards], [guess(c, "5") for c in cards])
        self.assertEqual(unsaid["sources"]["ours"]["against_always_9"]["verdict"], "too few to tell")
        self.assertEqual(unsaid["labels_without_a_group"], 40)
        many = score.report([label(c, "5", group=c) for c in cards], [guess(c, "5") for c in cards])
        self.assertEqual(many["sources"]["ours"]["against_always_9"]["verdict"], "better")


class Calibration(unittest.TestCase):

    def test_expected_against_observed_and_the_median_as_the_grade(self):
        r = score.report([label("a", "9"), label("b", "10")],
                         [guess(c, "", p_9="0.5", p_10="0.5") for c in "ab"])["sources"]["ours"]
        self.assertEqual(r["exact"], 1)  # the median of 50/50 at 9 and 10 is 9
        by = {g["grade"]: g for g in r["calibration"]["grades"]}
        self.assertEqual((by["9"]["expected"], by["9"]["observed"]), (1.0, 1))
        self.assertAlmostEqual(r["calibration"]["ranked_probability_score"], 0.25)

    def test_a_certain_guess_scores_its_error(self):
        nine = [0.0] * 11
        nine[9] = 1.0
        self.assertEqual(score.ranked_probability_score(nine, 6), 3)
        self.assertEqual(score.ranked_probability_score(nine, 10), 1)
        self.assertEqual(score.ranked_probability_score(nine, 0), 9)

    def test_probabilities_must_add_up(self):
        with self.assertRaises(score.InputError):
            score.report([label("a", "9")], [guess("a", "", p_9="0.5")])


class CommandLine(unittest.TestCase):

    def run_on(self, labels, predictions, *more):
        with tempfile.TemporaryDirectory() as d:
            paths = []
            for name, text in (("l.csv", labels), ("p.csv", predictions)):
                Path(d, name).write_text(text, encoding="utf-8")
                paths.append(str(Path(d, name)))
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = score.main(["--labels", paths[0], "--predictions", paths[1], *more])
            return code, out.getvalue(), err.getvalue()

    def test_prints_a_report(self):
        code, out, _ = self.run_on("card_id,company,grade,cert_status,grade_known_at,era\na,PSA,8,VERIFIED,2026-12-01,WOTC\n",
                                   "card_id,source,grade,predicted_at\na,ours,9,2026-11-01\n", "--by", "era")
        self.assertEqual(code, 0)
        self.assertIn("ours by era", out)
        self.assertIn("too few to tell", out)

    def test_headers_match_in_any_case(self):
        code, out, _ = self.run_on("Card_ID,Company,Grade,Cert_Status,Grade_Known_At,Group\na,PSA,8,,2026-12-01,zed\n",
                                   "card_id,source,grade,predicted_at,P_9\na,ours,9,2026-11-01,1\n")
        self.assertEqual(code, 0)
        self.assertNotIn("no `group`", out)
        self.assertIn("Ranked probability score", out)

    def test_names_a_missing_column(self):
        code, _, err = self.run_on("card_id,company,grade\na,PSA,8\n", "card_id,source,grade,predicted_at\n")
        self.assertEqual(code, 1)
        self.assertIn("cert_status", err)


if __name__ == "__main__":
    unittest.main()
