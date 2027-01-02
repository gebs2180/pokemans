# Design: our own condition model

A proposal, 2027-01-02. Nothing here is built and nothing changes a grade, an offer or a limit. The card counts and gates marked *proposed* are starting points for Zach to confirm.

**Goal:** from a front and a back photo, give a probability for each of U and 1 to 10, with the reasons a person can check on the card. It has to beat CardGrade and always guessing 9 on cards neither has seen.

**Where we are:** far too few returned grades to train or tune anything. So the first job is data and scoring ([grading-dataset.md](grading-dataset.md), [grader-scoring.md](grader-scoring.md)), and the design below keeps what has to be learned as small as possible.

## How it would work

1. **Straighten and measure.** The app already finds the card, straightens it and measures centering. Centering stays measured, never learned: it is a cap, as now.
2. **Cut full-resolution colour pieces.** Per side: four corners, strips along the four edges, and overlapping tiles of the face. A whole card shrunk to a model's usual input size loses the whitening and scratches that decide a grade.
3. **Describe each piece** with an existing image network, kept frozen at first, fed the colour pixels directly.
4. **Score defects per piece:** whitening, scratch, print line, dent or crease, stain. The labels are the marks reviewers already put on the surface view (`defect_mark`), which hold a position, type and severity. The output says where it saw what, so a person can disagree with it.
5. **Turn the evidence into a distribution** with a small ordinal model: one that knows 8 lies between 7 and 9. It combines the worst piece of each kind and the average, and outputs probabilities for U to 10. This is the only part that learns from returned grades, and it has few numbers to fit.
6. **Say when it can't tell.** Glare, blur, a sleeve or a missing piece widens the distribution or gives no answer. It never fills in a better grade.

**What it deliberately isn't:** a pipeline that converts the card to grayscale, runs a set of hand-made image filters and a bag-of-visual-words step over it, and feeds the result to a pre-trained classifier. US 12,106,334 describes that, and we stay away from it. This is an engineering choice, not legal advice: a patent lawyer should look at the design before it is used commercially.

## What the amount of data allows

| Returned grades with consent | What is worth doing (*proposed*) |
|---|---|
| Under 100 | Score graders. Train nothing |
| 100 to 300 | Check whether the spread around a provider's grade is right, by grade. Refitting it on CardGrade's grades waits for its written confirmation ([validation-plan.md](validation-plan.md), check 1) |
| 300 to 1,000 | Steps 3 to 5, with the image network frozen |
| Over 1,000, from many people | Consider training the image network itself |

Defect marks don't need returned grades, so step 4 can start earlier. Two people should mark the same 50 cards first: no model can agree with the marks better than they agree with each other.

Counting cards isn't enough. The test set needs several people's phones, and low grades, which few people send in.

## What it may learn from

| Source | Use |
|---|---|
| Our own photos, and photos with written consent to training | Yes |
| Our own defect marks and centering labels | Yes, on those same photos |
| Cracked slabs | A test at each grade, or training, but never both, and never pooled with cards graded after we photographed them |
| CardGrade's grades and sub-grades | Not until it confirms in writing that we may train on them |
| CardGrader.AI results | No: its terms forbid it |
| Graders' cert images, auction and marketplace photos, forum and social posts | No, without a licence |
| Scraped or unlicensed datasets | No |
| Claude's answers, if #190 is ever switched on | Not for training until Anthropic's current terms on competing models have been read for this use |

Before choosing the image network, read the licence of the **weights**, not only the code, and what they were trained on. Record both with the model version. Some recent ones carry their own licence rather than a standard open-source one.

## Sleeves

The app tells sellers to take the card out of its sleeve, and nothing checks that they did. A sleeve hides scratches and adds its own glare, so a sleeved card can look better than it is.

1. When the cracked slabs or any of our own cards are photographed, take one extra front and back **in a penny sleeve**, and one in a toploader. The same card bare and sleeved is the cleanest possible comparison.
2. Measure two things: how far each grader's answer moves, and whether a sleeve can be spotted from its edge, the line of plastic outside the card.
3. Only then propose a warning. Asking for a retake is a product decision for Zach, and a wrong warning costs a seller's patience.

## How it would be tested and switched on

1. **Shadow first.** It runs as another `PreGradeProvider.Local`, stored with its name and version, right or wrong, and kept out of distributions, offers and what sellers see. PR #190 has the switch for that (`ProviderPrediction.SHADOW`).
2. **The test set is looked at once per model version,** and each look is written down with its result. Choices between versions use cross-validation inside the training set, by person.
3. **Gates** (*proposed*), fixed before the first look:
   - lower mean error than CardGrade and than always 9 on the same cards, with the whole 95% interval on the right side;
   - the two condition targets in the validation plan;
   - no returned grade from 5 to 9 where it does worse than CardGrade;
   - probabilities that match what comes back, grade by grade.
4. **Passing opens a decision, it doesn't make one.** Letting it move a distribution changes the methodology, so it goes to Zach and then into the methodology doc.

## Running it

It has to fit the server: 2 CPUs, 4 GB, shared with the app, one photo at a time through the existing decode limit. Measure time and memory on a machine that size before building step 3 into the app. If it doesn't fit, a smaller network comes before a bigger server.

## Open decisions

- Whether to pay for the cracked set, and who keeps the answer key.
- Who marks defects, and on how many cards.
- CardGrade's written confirmation on training.
- A patent lawyer's review, before commercial use.
