"""Checks a set of card photos with returned grades and splits it into training and test (docs/grading-dataset.md).

    python dataset.py photos.csv --out split.csv [--previous old-split.csv] [--test-share 0.25]

photos.csv has one row per photo. split.csv gets one row per card, train or test. No card, and nobody's photos, are ever on
both sides. Keep both files, and the photos, out of the repository. Standard library only.
"""

import argparse
import csv
import datetime as dt
import hashlib
import re
import sys
from collections import Counter, defaultdict

from score import InputError, number, read

COLUMNS = ["photo_id", "sha256", "card_id", "side", "owner", "consent", "consented_on", "withdrawn_on", "source",
           "company", "cert_number", "grade", "graded_on", "cert_status", "phone", "captured_on", "capture"]
SPLIT_COLUMNS = ["card_id", "split", "usable", "owners", "photos"]
# The texts that allow training (backend resources/terms). Seller terms alone don't. "own" is Zach's own photos, and
# nobody else's.
TRAINING_CONSENTS = {"own", "training-2026-12-09", "contributor-2026-11-01", "contributor-2026-11-12"}
OWN = "zach"
COMPANIES = {"PSA", "BGS", "CGC", "SGC", "TAG"}
SIDES = {"FRONT", "BACK"}
# before: photographed raw, then graded. cracked: graded, then taken out of the slab.
SOURCES = {"before", "cracked"}
TRAIN, TEST = "train", "test"


def day(text, where, required=True):
    if not text and not required:
        return None
    try:
        return dt.date.fromisoformat(text)
    except ValueError:
        raise InputError(f"{where}: {text!r} isn't a date (YYYY-MM-DD)") from None


def one_of(value, allowed, where, column):
    if value not in allowed:
        raise InputError(f"{where}: {column} is {value!r}, not one of {', '.join(sorted(allowed))}")


def check_row(row, where):
    for column in ("photo_id", "card_id", "owner", "cert_number"):
        if not row[column]:
            raise InputError(f"{where}: no {column}")
        if ";" in row[column]:
            raise InputError(f"{where}: {column} has a ';' in it")
    row["owner"] = row["owner"].lower()
    row["sha256"] = row["sha256"].lower()
    if not re.fullmatch(r"[0-9a-f]{64}", row["sha256"]):
        raise InputError(f"{where}: sha256 isn't 64 hex digits")
    for column, allowed in (("side", SIDES), ("company", COMPANIES), ("cert_status", {"", "VERIFIED", "MISMATCH"})):
        row[column] = row[column].upper()
        one_of(row[column], allowed, where, column)
    one_of(row["source"], SOURCES, where, "source")
    # "1234 5678" and "012345678" are the same cert.
    row["cert_number"] = re.sub(r"[^0-9A-Z]", "", row["cert_number"].upper()).lstrip("0")
    row["grade"] = number(row["grade"], where) if row["grade"] else None
    required = {"captured_on"} | ({"graded_on"} if row["source"] == "before" else set())
    for column in ("consented_on", "withdrawn_on", "captured_on", "graded_on"):
        row[column] = day(row[column], where, required=column in required)
        if row[column] and row[column] > dt.date.today():
            raise InputError(f"{where}: {column} is in the future")
    if row["consent"] == "own" and row["owner"] != OWN:
        raise InputError(f"{where}: consent 'own' is for {OWN}'s photos, not {row['owner']}'s")
    if row["consent"] in TRAINING_CONSENTS - {"own"} and row["consented_on"] and row["consented_on"].isoformat() < row["consent"][-10:]:
        raise InputError(f"{where}: consented on {row['consented_on']}, before {row['consent']} was written")
    if row["graded_on"] and row["source"] == "before" and row["captured_on"] >= row["graded_on"]:
        raise InputError(f"{where}: not photographed before the day it was graded")
    if row["graded_on"] and row["source"] == "cracked" and row["captured_on"] < row["graded_on"]:
        raise InputError(f"{where}: a cracked card photographed before it was graded")


def unusable(row):
    """Why this photo may not be used at all, or None. No consent keeps it out of the test set too."""
    if row["consent"] not in TRAINING_CONSENTS:
        return "no consent to training"
    if row["consent"] != "own" and not row["consented_on"]:
        return "no consent date"
    return None


def load(rows):
    """The usable photos by card, and how many were left out and why. Anything contradictory stops the run."""
    for i, row in enumerate(rows, 2):
        check_row(row, f"photos line {i}")
    # One wrong cert row means the card's grade can't be trusted, whatever its other rows say.
    mismatched = {r["card_id"] for r in rows if r["cert_status"] == "MISMATCH"}
    # Withdrawing is the person's choice, not one photo's: everything they took goes.
    withdrawn = {r["owner"] for r in rows if r["withdrawn_on"]}
    photos, hashes, certs, facts, left_out = set(), {}, {}, {}, Counter()
    cards = defaultdict(list)
    for i, row in enumerate(rows, 2):
        where, card = f"photos line {i}", row["card_id"]
        if row["photo_id"] in photos:
            raise InputError(f"{where}: photo {row['photo_id']} is listed twice")
        photos.add(row["photo_id"])
        if row["sha256"] in hashes:
            raise InputError(f"{where}: the same file as photo {hashes[row['sha256']]}")
        hashes[row["sha256"]] = row["photo_id"]
        if card in mismatched:
            left_out["cert doesn't match the card"] += 1
            continue
        cert = (row["company"], row["cert_number"])
        if certs.setdefault(cert, card) != card:
            raise InputError(f"{where}: cert {' '.join(cert)} is also on card {certs[cert]}")
        fact = (*cert, row["grade"], row["graded_on"], row["source"])
        if facts.setdefault(card, fact) != fact:
            raise InputError(f"{where}: card {card} has two different grades, grading dates, certs or sources")
        reason = "consent withdrawn" if row["owner"] in withdrawn else unusable(row)
        if reason:
            left_out[reason] += 1
        else:
            cards[card].append(row)
    for card in [c for c, p in cards.items() if {x["side"] for x in p} != SIDES]:
        left_out["card without both a front and a back"] += len(cards.pop(card))
    return dict(cards), left_out


def owners(photos):
    return {p["owner"] for p in photos}


def groups(cards):
    """Cards linked by who photographed them, directly or through a card two people photographed. An owner's phones,
    background and light all go with them, so no phone is ever on both sides."""
    found = []
    for card, photos in cards.items():
        people, members = owners(photos), [card]
        for other in [g for g in found if g[0] & people]:
            found.remove(other)
            people |= other[0]
            members += other[1]
        found.append((people, members))
    return sorted((sorted(members), people) for people, members in found)


def read_previous(rows):
    """The last split: each card's side, owners and photos."""
    previous = {}
    for i, row in enumerate(rows, 2):
        where = f"previous split line {i}"
        one_of(row["split"], {TRAIN, TEST}, where, "split")
        if not row["card_id"] or row["card_id"] in previous:
            raise InputError(f"{where}: no card_id, or a card listed twice")
        previous[row["card_id"]] = {"split": row["split"], "owners": set(filter(None, row["owners"].split(";"))),
                                    "photos": set(filter(None, row["photos"].split(";")))}
    return previous


def split(cards, previous=None, test_share=0.25):
    """Train or test per card. A side is for good: photos, cards, and everything by the same owner, keep the one they had.
    When new photos join the two sides the run stops, and a person has to choose which photos to drop."""
    previous = previous or {}
    owner_sides = defaultdict(set)
    for p in previous.values():
        for owner in p["owners"]:
            owner_sides[owner].add(p["split"])
    photo_sides = {photo: p["split"] for p in previous.values() for photo in p["photos"]}
    sides, fresh = {}, []
    for members, people in groups(cards):
        before = {previous[c]["split"] for c in members if c in previous}.union(*(owner_sides[o] for o in people))
        # Also by photo, in case a card or owner was renamed since.
        before |= {photo_sides[p["photo_id"]] for c in members for p in cards[c] if p["photo_id"] in photo_sides}
        if len(before) > 1:
            raise InputError(f"photos by {', '.join(sorted(people))} are linked now but were on both sides before. "
                             f"Cards: {', '.join(members)}")
        if before:
            sides.update(dict.fromkeys(members, before.pop()))
        else:
            fresh.append(members)
    target = test_share * len(cards)
    in_test = sum(s == TEST for s in sides.values())
    # By hash, so nobody picks which cards are the test and a rerun gives the same answer.
    for members in sorted(fresh, key=lambda g: hashlib.sha256(g[0].encode()).hexdigest()):
        side = TEST if in_test + len(members) <= target else TRAIN
        in_test += len(members) if side == TEST else 0
        sides.update(dict.fromkeys(members, side))
    return sides


def split_rows(cards, sides, previous):
    """What split.csv holds: every card, owner and photo ever assigned, usable or not, so nothing that drops out for a
    while can come back on the other side, and a withdrawn training photo is named on every later run."""
    rows = []
    for card in sorted(set(sides) | set(previous)):
        old = previous.get(card, {"split": None, "owners": set(), "photos": set()})
        photos = cards.get(card, [])
        rows.append({"card_id": card, "split": sides.get(card, old["split"]), "usable": "yes" if photos else "no",
                     "owners": ";".join(sorted(old["owners"] | owners(photos))),
                     "photos": ";".join(sorted(old["photos"] | {p["photo_id"] for p in photos}))})
    return rows


def no_longer_usable(cards, previous):
    """Photos ever in the training set that may not be used now: a model trained on them has to be retrained."""
    now = {p["photo_id"] for photos in cards.values() for p in photos}
    return sorted(photo for p in previous.values() if p["split"] == TRAIN for photo in p["photos"] - now)


def summary(cards, sides, left_out):
    out = [f"{len(cards)} usable cards, from {len(groups(cards))} separate owners or groups of owners."]
    out += [f"- Left out: {n} photos, {reason}" for reason, n in sorted(left_out.items())]
    out += ["", "| Grade | Train | Test |", "|---|---|---|"]
    grades = defaultdict(Counter)
    for card, side in sides.items():
        grades[(cards[card][0]["company"], cards[card][0]["grade"] or 0)][side] += 1
    out += [f"| {company} {grade or 'no number'} | {n[TRAIN]} | {n[TEST]} |" for (company, grade), n in sorted(grades.items())]
    total = Counter(sides.values())
    out.append(f"| All | {total[TRAIN]} | {total[TEST]} |")
    if not total[TEST]:
        out += ["", "**There is no test set.** Every owner has more cards than the test share, so cards from more people are needed."]
    return "\n".join(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a grading dataset and split it into training and test.")
    parser.add_argument("photos")
    parser.add_argument("--out", required=True)
    parser.add_argument("--previous", help="the last split.csv, so no card changes side")
    parser.add_argument("--test-share", type=float, default=0.25)
    args = parser.parse_args(argv)
    try:
        cards, left_out = load(read(args.photos, COLUMNS))
        previous = read_previous(read(args.previous, SPLIT_COLUMNS)) if args.previous else {}
        sides = split(cards, previous, args.test_share)
    except InputError as e:
        print(e, file=sys.stderr)
        return 1
    try:
        # Never over an old split: it is the only record of who is on which side.
        with open(args.out, "x", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, SPLIT_COLUMNS)
            writer.writeheader()
            writer.writerows(split_rows(cards, sides, previous))
    except FileExistsError:
        print(f"{args.out} already exists. Write to a new file, and pass the old split as --previous", file=sys.stderr)
        return 1
    if not previous:
        print("No previous split given, so every side is new. If a model was trained on one, run this again with --previous.\n")
    print(summary(cards, sides, left_out))
    gone = no_longer_usable(cards, previous)
    if gone:
        print(f"\n{len(gone)} photos that were in the training set can't be used any more. Retrain any model that saw them: {', '.join(gone)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
