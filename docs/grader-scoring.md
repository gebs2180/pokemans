# Scoring a grader against returned grades

`analysis/grading/score.py` scores any grader (CardGrade, our own distribution, a person, a future model) against the grades cards came back with, and against always guessing 9. It reads two CSV files and changes nothing. Written 2027-01-02.

`GET /api/admin/validation/condition-calibration` stays the official check of our own distribution ([validation-plan.md](validation-plan.md), check 1). This script is for comparing graders, and for sets the app doesn't hold.

```
python score.py --labels labels.csv --predictions predictions.csv --by era --json result.json
```

**Keep both files and the JSON out of the repo.** It's public, and they hold real cards' results.

## The files

| `labels.csv` | |
|---|---|
| `card_id` | Any ID that is the same in both files |
| `company` | PSA, CGC and so on. Only `--company` (PSA by default) is scored |
| `grade` | As returned, half grades kept. Empty for a result with no number ("Authentic"), which counts as U, or 0 |
| `cert_status` | `VERIFIED`, `MISMATCH` (left out) or empty |
| `grade_known_at` | When the grade could first have reached the grader. For a normal submission, the day it came back. For a slab we cracked, when the answer key was opened |
| `group` | Who the card came from. Cards from one person aren't independent, so cards without one count as a single group, and a set needs 10 groups for a verdict |
| anything else | Optional, for `--by`: era, finish, phone |

| `predictions.csv` | |
|---|---|
| `card_id`, `source` | One row per card and grader. `source` is the grader's name and version |
| `grade` | Half grades allowed, or `U` for a card that won't get a number. May be empty when the probabilities are given: the median is used |
| `predicted_at` | A prediction made at or after `grade_known_at` is left out and counted. A date without a time counts as the end of that day |
| `p_u`, `p_1` … `p_10` | Optional probabilities, adding up to 1 |

## What it reports

- **Exact and within one:** half grades fold down first, as in the validation plan, with 95% Wilson intervals.
- **Mean error:** the average distance from the returned grade, half grades kept. **Bias** is returned minus predicted, so negative means cards came back worse.
- **Always 9:** the same figures for a guess of 9 on the same cards, and the difference in mean error with a 95% bootstrap interval that resamples whole groups.
- **Verdict:** under 30 cards or 10 groups it always says "too few to tell". Above that, "better" or "worse" needs the whole interval on one side of zero.
- **By returned grade:** a grader that says 9 to everything looks fine on a set of 9s. This table shows it.
- **Calibration:** when probabilities are given, how many cards were expected at each grade against how many came back, and the ranked probability score (average distance in grades, lower is better).
- **Every grader on the same cards:** a grader that skipped the hard cards can't win by skipping them.

## Reading it honestly

- A set we chose by grade, such as five cracked slabs at each of 4 to 9, says how a grader does **at** each grade. Its overall rates depend on the mix we bought, so never quote them as the rate for real cards, and never pool it with returned submissions.
- Decide what counts as success before opening the answer key, as the validation plan requires.
- Don't tune anything on a set and then report the score on the same set.
