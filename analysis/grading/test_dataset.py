"""Tests for dataset.py on made-up cards: python -m unittest test_dataset"""

import contextlib
import csv
import hashlib
import io
import tempfile
import unittest
from pathlib import Path

import dataset
from score import InputError


def photo(card, side, owner="zed", **changes):
    pid = f"{card}-{side}-{changes.pop('shot', 1)}"
    row = {"photo_id": pid, "sha256": hashlib.sha256(pid.encode()).hexdigest(), "card_id": card, "side": side, "owner": owner,
           "consent": "training-2026-12-09", "consented_on": "2026-12-10", "withdrawn_on": "", "source": "before",
           "company": "PSA", "cert_number": f"9{card}", "grade": "8", "graded_on": "2026-12-20", "cert_status": "VERIFIED",
           "phone": "pixel", "captured_on": "2026-12-11", "capture": "dark mat"}
    return dict(row, **changes)


def both(card, owner="zed", **changes):
    return [photo(card, side, owner, **changes) for side in ("FRONT", "BACK")]


def was(split, owners="", photos=""):
    return {"split": split, "owners": set(owners.split()), "photos": set(photos.split())}


class Consent(unittest.TestCase):

    def test_photos_without_training_consent_are_in_neither_side(self):
        rows = (both("a") + both("b", consent="seller-2026-11-12") + both("c", consent="") + both("d", consented_on="")
                + both("e", "yan") + both("g", "yan", withdrawn_on="2027-01-01") + both("f", "zach", consent="own", consented_on=""))
        cards, left_out = dataset.load(rows)
        self.assertEqual(set(cards), {"a", "f"})
        self.assertEqual(left_out, {"no consent to training": 4, "no consent date": 2, "consent withdrawn": 4})


class Checks(unittest.TestCase):

    def test_contradictions_stop_the_run(self):
        same_file = photo("b", "FRONT")["sha256"]
        for rows in (both("a") + both("b", cert_number="9 A"),                      # one cert, two cards
                     both("a", cert_number="123") + both("b", cert_number="0123"),
                     both("a") + [photo("a", "FRONT", shot=2, grade="9")],           # one card, two grades
                     both("a") + [photo("a", "FRONT", shot=2, graded_on="2026-12-30")],
                     both("a") + [photo("a", "FRONT")],                             # one photo twice
                     both("b") + [photo("a", "FRONT", sha256=same_file)],           # one file as two photos
                     both("a", captured_on="2026-12-21"),                           # taken after grading
                     both("a", captured_on="2026-12-20"),                           # or the same day
                     both("a", graded_on=""),                                       # can't tell
                     both("a", source="cracked"),                                   # taken before it was graded
                     both("a", consented_on="unknown"),
                     both("a", consented_on="2962-12-10"),
                     both("a", withdrawn_on="no"),
                     both("a", graded_on="2962-12-20"),
                     both("a", consented_on="2026-01-01"),                          # before that text existed
                     both("a", "bob", consent="own"),
                     both("a", "o;p"),
                     both("a", company="ACE"),
                     both("a", grade="11"),
                     both("a", owner="")):
            with self.assertRaises(InputError):
                dataset.load(rows)

    def test_the_same_grade_written_two_ways_is_one_grade(self):
        cards, _ = dataset.load(both("a") + [photo("a", "FRONT", shot=2, grade="8.0")])
        self.assertEqual(len(cards["a"]), 3)

    def test_a_card_needs_both_sides(self):
        self.assertEqual(dataset.load([photo("a", "FRONT")]), ({}, {"card without both a front and a back": 1}))

    def test_one_mismatched_row_drops_the_card_and_frees_its_cert(self):
        rows = both("a") + both("b", cert_number="9a", cert_status="MISMATCH") + both("c") + both("c", shot=2, cert_status="MISMATCH")
        cards, left_out = dataset.load(rows)
        self.assertEqual(set(cards), {"a"})
        self.assertEqual(left_out, {"cert doesn't match the card": 6})


class Split(unittest.TestCase):

    @staticmethod
    def cards(*rows):
        return dataset.load([r for group in rows for r in group])[0]

    def test_an_owners_cards_stay_together_even_through_another_owner(self):
        cards = self.cards(both("a", "one"), both("b", "one"), both("b", "two", shot=2), both("c", "TWO"), both("d", "three"))
        self.assertEqual([members for members, _ in dataset.groups(cards)], [["a", "b", "c"], ["d"]])

    def test_no_owner_is_on_both_sides_and_a_rerun_agrees(self):
        cards = self.cards(*(both(f"{i:03}", f"owner {i % 20}") for i in range(200)))
        sides = dataset.split(cards)
        self.assertEqual(sides, dataset.split(cards))
        self.assertEqual(sum(s == "test" for s in sides.values()), 50)
        people = {side: {p["owner"] for c, s in sides.items() if s == side for p in cards[c]} for side in ("train", "test")}
        self.assertFalse(people["train"] & people["test"])

    def test_one_owner_gives_no_test_set_and_says_so(self):
        cards = self.cards(*(both(str(i)) for i in range(10)))
        sides = dataset.split(cards)
        self.assertEqual(set(sides.values()), {"train"})
        self.assertIn("no test set", dataset.summary(cards, sides, {}))

    def test_cards_keep_their_side_and_the_owners_new_ones_follow(self):
        cards = self.cards(both("a", "one"), both("b", "one"), both("c", "two"), both("d", "gone"))
        # Nothing of "gone"'s is usable from the last split, but a model may have seen their photos.
        previous = {"a": was("test", "one"), "c": was("train", "two"), "x": was("test", "gone")}
        self.assertEqual(dataset.split(cards, previous), {"a": "test", "b": "test", "c": "train", "d": "test"})

    def test_photos_that_join_the_two_sides_stop_the_run(self):
        cards = self.cards(both("a", "one"), both("c", "two"), both("c", "one", shot=2))
        with self.assertRaisesRegex(InputError, "a, c"):
            dataset.split(cards, {"a": was("test", "one"), "c": was("train", "two")})

    def test_photos_keep_their_side_when_the_card_and_owner_are_renamed(self):
        cards = self.cards(both("a", "john"))
        self.assertEqual(dataset.split(cards, {"old": was("test", "jon", "a-FRONT-1 a-BACK-1")}), {"a": "test"})

    def test_a_card_listed_twice_in_the_last_split_stops_the_run(self):
        row = {"card_id": "a", "split": "test", "owners": "", "photos": ""}
        with self.assertRaises(InputError):
            dataset.read_previous([row, dict(row, split="train")])


class CommandLine(unittest.TestCase):

    def run_on(self, d, rows, out, previous=None):
        photos = Path(d, "photos.csv")
        with photos.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, dataset.COLUMNS)
            w.writeheader()
            w.writerows(rows)
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            args = [str(photos), "--out", str(Path(d, out))] + (["--previous", str(Path(d, previous))] if previous else [])
            self.assertEqual(dataset.main(args), 0)
        return printed.getvalue(), {r["card_id"]: r for r in dataset.read(Path(d, out), dataset.SPLIT_COLUMNS)}

    def test_a_card_that_drops_out_for_a_while_keeps_its_side(self):
        with tempfile.TemporaryDirectory() as d:
            everyone = [r for i in range(8) for r in both(f"c{i}", f"owner {i}")]
            _, first = self.run_on(d, everyone, "1.csv")
            _, second = self.run_on(d, both("c0", "owner 0"), "2.csv", "1.csv")
            self.assertEqual([r["usable"] for r in second.values()].count("no"), 7)
            _, third = self.run_on(d, everyone, "3.csv", "2.csv")
            self.assertEqual(third, first)

    def test_names_training_photos_withdrawn_since_even_when_the_card_stays(self):
        with tempfile.TemporaryDirectory() as d:
            zed, yan = both("a", "zed"), both("a", "yan", shot=2)
            self.run_on(d, zed + yan, "1.csv")
            printed, now = self.run_on(d, zed + both("a", "yan", shot=2, withdrawn_on="2027-01-01"), "2.csv", "1.csv")
            self.assertIn("a-BACK-2, a-FRONT-2", printed)
            self.assertEqual(now["a"]["usable"], "yes")
            # And on every run after, not just the first.
            printed, _ = self.run_on(d, zed, "3.csv", "2.csv")
            self.assertIn("a-BACK-2, a-FRONT-2", printed)

    def test_never_writes_over_an_old_split(self):
        with tempfile.TemporaryDirectory() as d:
            self.run_on(d, both("a"), "1.csv")
            before = Path(d, "1.csv").read_text(encoding="utf-8")
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(dataset.main([str(Path(d, "photos.csv")), "--out", str(Path(d, "1.csv"))]), 1)
            self.assertEqual(Path(d, "1.csv").read_text(encoding="utf-8"), before)


if __name__ == "__main__":
    unittest.main()
