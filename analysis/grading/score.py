"""Scores any grader against the grades cards came back with (docs/grader-scoring.md).

    python score.py --labels labels.csv --predictions predictions.csv [--company PSA] [--by group] [--json out.json]

labels.csv       one row per card: card_id, company, grade, cert_status, grade_known_at, and optionally group (who it
                 came from, needed for a verdict) and any column to split by. An empty grade is a result with no number ("Authentic"): U, counted as 0.
predictions.csv  one row per card and grader: card_id, source, grade, predicted_at, and optionally p_u, p_1 ... p_10.

Both files hold real cards' results: keep them out of the repository, which is public. Standard library only.
"""

import argparse
import csv
import datetime as dt
import json
import math
import random
import statistics
import sys
from collections import Counter, defaultdict

OUTCOMES = ["u"] + [str(g) for g in range(1, 11)]
ALWAYS_NINE = "always 9"
Z95 = 1.96
# Fewer cards than this never earn a verdict, whatever the interval says: a bootstrap is too narrow on a handful.
MIN_FOR_VERDICT = 30
MIN_GROUPS_FOR_VERDICT = 10


class InputError(ValueError):
    """Something in a file that would make the score wrong."""


def fold(grade):
    """Half grades fold down, as in the backend (Grade.foldHalf)."""
    return math.floor(grade)


def number(text, where, low=1, high=10):
    try:
        value = float(text)
    except ValueError:
        raise InputError(f"{where}: {text!r} isn't a number") from None
    if not low <= value <= high:
        raise InputError(f"{where}: {text} is outside {low} to {high}")
    return value


def predicted_grade(text, where):
    """A grade from 1 to 10, or U (or 0) for a card the grader says won't get a number."""
    return 0.0 if text.upper() in ("U", "0") else number(text, where)


def instant(text, where, end_of_day=False):
    """An ISO date or time. A time without a zone is UTC; a date alone is the start of that day, or its end."""
    try:
        value = dt.datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    except ValueError:
        raise InputError(f"{where}: {text!r} isn't an ISO date or time") from None
    if end_of_day and len(text.strip()) <= 10:
        value += dt.timedelta(days=1)
    return value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)


def read(path, required):
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        # "Group" or "P_9" must not be silently ignored.
        reader.fieldnames = [(c or "").strip().lower() for c in reader.fieldnames or []]
        missing = [c for c in required if c not in reader.fieldnames]
        if missing:
            raise InputError(f"{path}: no column {', '.join(missing)}")
        return [{k: (v or "").strip() for k, v in row.items() if k} for row in reader]


def load_labels(rows, company="PSA"):
    """Labels by card, and how many rows were left out and why."""
    labels, left_out = {}, Counter()
    for i, row in enumerate(rows, 2):
        where = f"labels line {i}"
        if not row["card_id"]:
            raise InputError(f"{where}: no card_id")
        if row["company"].upper() != company.upper():
            left_out["another grading company"] += 1
            continue
        status = row["cert_status"].upper()
        if status not in ("", "VERIFIED", "MISMATCH"):
            raise InputError(f"{where}: cert_status is {row['cert_status']!r}, not VERIFIED, MISMATCH or empty")
        if status == "MISMATCH":
            left_out["cert doesn't match the card"] += 1
            continue
        if row["card_id"] in labels:
            raise InputError(f"{where}: card {row['card_id']} has two {company} grades; keep the one that counts")
        labels[row["card_id"]] = dict(
            row,
            actual=number(row["grade"], where) if row["grade"] else 0.0,
            known_at=instant(row["grade_known_at"], where) if row["grade_known_at"] else None)
    return labels, left_out


def distribution(row, where):
    """The row's probabilities over U and 1-10, or None when it gives none."""
    cells = [row.get(f"p_{o}", "") for o in OUTCOMES]
    if not any(cells):
        return None
    p = [number(c, where, 0, 1) if c else 0.0 for c in cells]
    if abs(sum(p) - 1) > 0.001:
        raise InputError(f"{where}: the probabilities add up to {sum(p):.4f}, not 1")
    return p


def median(p):
    """The lowest outcome at which the cumulative probability reaches one half, as in the backend."""
    total = 0.0
    for outcome, q in enumerate(p):
        total += q
        if total >= 0.5 - 1e-9:
            return float(outcome)
    return 10.0


def load_predictions(rows, labels):
    """Predictions by source then card, leaving out any made once the grade was known."""
    sources, left_out, unlabelled = defaultdict(dict), Counter(), set()
    for i, row in enumerate(rows, 2):
        where = f"predictions line {i}"
        card, source = row["card_id"], row["source"]
        if not card or not source:
            raise InputError(f"{where}: needs a card_id and a source")
        if source == ALWAYS_NINE:
            raise InputError(f"{where}: {ALWAYS_NINE!r} is the baseline's name")
        label = labels.get(card)
        if label is None:
            unlabelled.add(card)
            continue
        p = distribution(row, where)
        if not row["grade"] and p is None:
            left_out[f"{source}: no answer"] += 1
            continue
        if label["known_at"] is None or not row["predicted_at"]:
            left_out[f"{source}: can't tell if it was made before the grade was known"] += 1
            continue
        # A date alone could mean any time that day, so it counts as its end: the same day is too late.
        if instant(row["predicted_at"], where, end_of_day=True) >= label["known_at"]:
            left_out[f"{source}: made after the grade was known"] += 1
            continue
        if card in sources[source]:
            raise InputError(f"{where}: {source} has two predictions for card {card}; keep the one that counts")
        sources[source][card] = {"grade": predicted_grade(row["grade"], where) if row["grade"] else median(p), "p": p}
    return {s: c for s, c in sources.items() if c}, left_out, len(unlabelled)


def wilson(k, n):
    """95% Wilson score interval, as in ConditionCalibration."""
    p, z2 = k / n, Z95 * Z95
    centre = p + z2 / (2 * n)
    half = Z95 * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))
    return max(0.0, (centre - half) / (1 + z2 / n)), min(1.0, (centre + half) / (1 + z2 / n))


def rates(pairs):
    """Hit rates on folded grades, as the validation plan defines them; errors on the grades as given."""
    n = len(pairs)
    gaps = [abs(fold(p) - fold(a)) for p, a in pairs]
    exact, within = sum(g == 0 for g in gaps), sum(g <= 1 for g in gaps)
    return {"n": n, "exact": exact, "within_one": within, "within_one_interval": wilson(within, n),
            "exact_interval": wilson(exact, n), "mean_error": statistics.fmean(abs(p - a) for p, a in pairs),
            "bias": statistics.fmean(a - p for p, a in pairs)}


def resampled_mean(values, groups, rounds=4000, seed=1):
    """95% bootstrap interval for the mean, drawing whole groups: one submitter's cards aren't independent."""
    by_group = defaultdict(list)
    for v, g in zip(values, groups):
        by_group[g].append(v)
    totals = [(sum(v), len(v)) for v in by_group.values()]
    rng = random.Random(seed)
    means = []
    for _ in range(rounds):
        drawn = rng.choices(totals, k=len(totals))
        means.append(sum(t for t, _ in drawn) / sum(n for _, n in drawn))
    means.sort()
    return means[int(0.025 * rounds)], means[int(0.975 * rounds) - 1]


def ranked_probability_score(p, actual):
    """How far a distribution sits from what came back, in grades. 0 is perfect; for a certain guess it is the error."""
    total = score = 0.0
    for outcome in range(10):
        total += p[outcome]
        score += (total - (fold(actual) <= outcome)) ** 2
    return score


def calibration(items):
    """Expected against observed for the predictions that gave a distribution, or None."""
    given = [(x["p"], a) for x, a in items if x["p"]]
    if not given:
        return None
    return {
        "n": len(given),
        "ranked_probability_score": statistics.fmean(ranked_probability_score(p, a) for p, a in given),
        "always_9_score": statistics.fmean(abs(9 - fold(a)) for _, a in given),
        "grades": [{"grade": o.upper(), "expected": sum(p[i] for p, _ in given),
                    "observed": sum(fold(a) == i for _, a in given)} for i, o in enumerate(OUTCOMES)]}


def verdict(n, groups, low, high):
    if n < MIN_FOR_VERDICT or groups < MIN_GROUPS_FOR_VERDICT:
        return "too few to tell"
    return "better" if high < 0 else "worse" if low > 0 else "no clear difference"


def score_source(predictions, labels):
    cards = sorted(predictions)
    items = [(predictions[c], labels[c]["actual"]) for c in cards]
    pairs = [(x["grade"], a) for x, a in items]
    # Cards with no group given count as one group, so leaving it out can't earn a verdict.
    groups = [labels[c].get("group") or "(none given)" for c in cards]
    gains = [abs(p - a) - abs(9 - a) for p, a in pairs]
    low, high = resampled_mean(gains, groups)
    by_grade = defaultdict(list)
    for p, a in pairs:
        by_grade[fold(a)].append((p, a))
    return dict(rates(pairs), always_9=rates([(9.0, a) for _, a in pairs]),
                against_always_9={"difference": statistics.fmean(gains), "interval": (low, high),
                                  "groups": len(set(groups)),
                                  "verdict": verdict(len(pairs), len(set(groups)), low, high)},
                by_returned_grade={str(g) if g else "U": rates(v) for g, v in sorted(by_grade.items())},
                calibration=calibration(items))


def report(label_rows, prediction_rows, company="PSA", by=None):
    labels, labels_out = load_labels(label_rows, company)
    sources, predictions_out, unlabelled = load_predictions(prediction_rows, labels)
    if by and label_rows and by not in label_rows[0]:
        raise InputError(f"labels: no column {by}")
    result = {"company": company, "labels": len(labels), "labels_left_out": dict(labels_out),
              "predictions_left_out": dict(predictions_out), "cards_without_a_label": unlabelled,
              "labels_without_a_group": sum(not x.get("group") for x in labels.values()),
              "sources": {s: score_source(c, labels) for s, c in sorted(sources.items())}}
    shared = set.intersection(*(set(c) for c in sources.values())) if sources else set()
    # Two graders' own rates can't be compared when one of them skipped the hard cards.
    if len(sources) > 1 and shared:
        result["same_cards"] = {s: rates([(c[k]["grade"], labels[k]["actual"]) for k in sorted(shared)])
                                for s, c in sorted(sources.items())}
    if by:
        result["by"] = {"column": by, "sources": {}}
        for s, c in sorted(sources.items()):
            split = defaultdict(list)
            for k in sorted(c):
                split[labels[k][by] or "(blank)"].append((c[k]["grade"], labels[k]["actual"]))
            result["by"]["sources"][s] = {v: rates(p) for v, p in sorted(split.items())}
    return result


def share(k, n, interval):
    return f"{k}/{n} ({100 * k / n:.0f}%, {100 * interval[0]:.0f}-{100 * interval[1]:.0f}%)"


def rate_row(name, r):
    return (f"| {name} | {share(r['exact'], r['n'], r['exact_interval'])} "
            f"| {share(r['within_one'], r['n'], r['within_one_interval'])} | {r['mean_error']:.2f} | {r['bias']:+.2f} |")


def rate_table(first, rows):
    return [f"| {first} | Exact | Within one | Mean error | Bias |", "|---|---|---|---|---|",
            *(rate_row(name, r) for name, r in rows), ""]


def markdown(result):
    out = [f"# Graders against {result['company']}", "", f"{result['labels']} labelled cards.", ""]
    for reason, n in {**result["labels_left_out"], **result["predictions_left_out"]}.items():
        out.append(f"- Left out: {n}, {reason}")
    if result["cards_without_a_label"]:
        out.append(f"- Predicted cards with no usable label: {result['cards_without_a_label']}")
    if result["labels_without_a_group"]:
        out.append(f"- Labels with no `group`: {result['labels_without_a_group']}. They count as one group")
    out.append("")
    for name, s in result["sources"].items():
        gap = s["against_always_9"]
        out += [f"## {name}", "", *rate_table("", [(name, s), (ALWAYS_NINE, s["always_9"])]),
                f"Mean error against {ALWAYS_NINE}: {gap['difference']:+.2f} ({gap['interval'][0]:+.2f} to "
                f"{gap['interval'][1]:+.2f}, {gap['groups']} groups): **{gap['verdict']}**.", "",
                *rate_table("Came back", s["by_returned_grade"].items())]
        c = s["calibration"]
        if c:
            out += [f"Ranked probability score on {c['n']} cards: {c['ranked_probability_score']:.2f}, against "
                    f"{c['always_9_score']:.2f} for {ALWAYS_NINE} (lower is better).", "",
                    "| Grade | Expected | Came back |", "|---|---|---|",
                    *(f"| {g['grade']} | {g['expected']:.1f} | {g['observed']} |" for g in c["grades"]), ""]
    if "same_cards" in result:
        out += ["## Every grader on the same cards", "", *rate_table("Grader", result["same_cards"].items())]
    if "by" in result:
        for name, split in result["by"]["sources"].items():
            out += [f"## {name} by {result['by']['column']}", "", *rate_table(result["by"]["column"], split.items())]
    return "\n".join(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Score graders against returned grades.")
    parser.add_argument("--labels", required=True)
    parser.add_argument("--predictions", required=True)
    parser.add_argument("--company", default="PSA")
    parser.add_argument("--by", type=str.lower, help="a labels column to split the rates by")
    parser.add_argument("--json", help="also write the full result here")
    args = parser.parse_args(argv)
    try:
        result = report(read(args.labels, ["card_id", "company", "grade", "cert_status", "grade_known_at"]),
                        read(args.predictions, ["card_id", "source", "grade", "predicted_at"]), args.company, args.by)
    except InputError as e:
        print(e, file=sys.stderr)
        return 1
    print(markdown(result))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
