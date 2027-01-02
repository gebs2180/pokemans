# Photo and grade sets

How photos with returned grades come in, what has to be recorded with each, and how they are split into training and test. `analysis/grading/dataset.py` checks the set and makes the split. Written 2027-01-02. It reads CSV files only: nothing in the app exports one yet.

```
python dataset.py ~/pokemans-data/grading/photos.csv --out ~/pokemans-data/grading/split-2.csv --previous ~/pokemans-data/grading/split-1.csv
```

**Photos, `photos.csv` and `split.csv` never go in the repo.** It's public.

## One row per photo

| Column | |
|---|---|
| `photo_id`, `sha256` | The same file listed twice stops the run |
| `card_id`, `side` | The physical card, and `FRONT` or `BACK`. A card needs both |
| `owner` | Who took the photos, always written the same way. Someone borrowing a phone gets its usual owner's name |
| `consent`, `consented_on` | The version of the text they accepted that allows training, and when. `own` is for Zach's own photos, with the owner `zach` |
| `withdrawn_on` | When they asked us to stop, if they did |
| `source` | `before`: photographed raw, then graded. `cracked`: taken out of a slab |
| `company`, `cert_number`, `grade`, `graded_on` | As returned. An empty grade is a result with no number |
| `cert_status` | `VERIFIED`, `MISMATCH` or empty |
| `phone` | Which phone, for comparing results. The app removes the make and model at upload, so it has to be asked for |
| `captured_on`, `capture` | Date, and background, light and anything unusual |

## What is kept out

- **No consent to training, no use at all,** not even in the test set. Seller terms alone don't allow training. The texts that do are `training-2026-12-09` and the contributor terms. A new text has to be added to `TRAINING_CONSENTS` by someone who has read it.
- Everything by an owner who withdrew, even if only one of their rows says so. Any of it that was ever in the training set is named on every run, so a model that saw it can be retrained.
- Cards with any row whose cert doesn't match, and cards without both sides.

One cert on two cards, two grades or grading dates for one card, or a "before" photo not taken before the grading day stops the run, because it means the records are wrong.

## The split

- Everything one person photographed goes to one side whole, and so do two people who photographed the same card. That keeps each phone on one side too, along with its usual background and light. Otherwise a model can learn those instead of the card, and seem better than it is.
- Which people are the test is decided by a hash, so nobody picks them.
- A side is for good. The split file keeps every card, owner and photo it ever assigned, so one that drops out can't come back on the other side. Always pass the last split as `--previous`, and don't edit it by hand. The script never writes over an old one.
- If new photos tie a training card to a test card, the run stops and names them. Someone has to choose which photos to drop.
- Cards from only one person give no test set, and the script says so.

Cracked and "before" cards must not be scored together: see [grader-scoring.md](grader-scoring.md).
