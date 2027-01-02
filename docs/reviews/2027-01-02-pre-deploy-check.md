# Pre-deploy check, 2027-01-02

**Verdict: GO, after you check the server's disk by hand**

**Commit to deploy:** `e2585b7448658f1b64ed1c9c2e1ad829d550b2d1`, main after #271. **Fallback:** `fdd105fe6e4ad23482717546c59340e9085a9766`, main after #265, which passed the same checks. Everything merged tonight is in the first one, from #206 on. By the notes I was given, nothing from #201 onward is live yet; step 1 of the checklist confirms that.

Why:

- Every automatic test that can run without outside services passes on this commit.
- I took cards through the whole app by hand as seller, buyer and admin. Prices, dates and next steps agreed on both sides of every deal, after the fixes below.
- There are no database migrations since #200, so rolling back is simple.
- The walk found six places where a seller could read a wrong price, a wrong payment, or nothing about a cancelled sale. All six are fixed and in this commit.

What could still go wrong is mostly what can't be tested here: a real label, a real email and a real phone. Watch the first real deal closely.

## Test results on this commit

| What | Passed | Failed | Not run |
|---|---|---|---|
| Backend | 674 | 0 | 7 |
| Valuation core | 194 | 0 | 0 |
| Web | 453 | 0 | 0 |
| Grading and PokeTrace scripts | 36 | 0 | 0 |
| Full browser flow, phone and desktop | 8 | 0 | 0 |
| Web types, lint, API types up to date, Caddy answers | all pass | | |
| Backup and restore round trip | passed in GitHub's checks | | can't build here |

The 7 not run need live services or real card photos: the live CardGrade and EasyPost checks, four real-photo measurements, and the offer sanity report. They never run in GitHub's checks either.

The walk-through began on an earlier commit (#255). On `fdd105f` I ran everything again and checked by hand what had changed: Home's posted and paid prices, all five payment states, and the new chips. I checked the cancelled-sale notice on #263, and that code hasn't changed since.

**Since `fdd105f`** (#267 to #271), I ran everything again on `e2585b7` and checked these by hand:

- **"How we priced it" on a phone (#268):** every figure, label and row is the same as on `fdd105f`, for seller and buyer. Nothing is cut off at 375 or 320 px.
- **"Postage to bill" on a phone (#271):** amounts stay whole, and a cancelled deal's label isn't billed.
- **Voided offers (#270):** one that lapsed by itself names nobody. One the admin voided still names the admin.
- **The email when a buyer records paying (#267):** its subject is now "Buyer says they paid you: …". The backend tests cover withdrawing it if the seller confirms, or the deal is cancelled, first.

No browser test was loosened tonight.

## Found and fixed

| Problem | Fix |
|---|---|
| A card's page still led with "Firm offer $1,663.51, Final" after that offer was withdrawn or expired, or its sale was cancelled or returned. The real new offer was $1,107.21. "Don't ship the card" was below it, off the first screen. | #258 |
| A buyer recorded paying $70.00 on a $75.97 card, and the seller was asked "Confirm you got $75.97? This closes the deal". | #261 |
| The seller's timeline ticked off "Buyer paid you" when only the buyer had said so. | #259 |
| A card posted from one tab showed a newer offer's price if a second tab had asked for one. | #260 (another session; I reproduced it separately) |
| After a second tab asked for an offer, cancelling the deal never told the seller on the page not to ship. | #263 |
| Home and the card page showed a green "Paid" on the buyer's word, even after the seller said they weren't paid. | #264 and #265 (other sessions; I found it, and checked the fix by hand) |

## Still open, worst first

**Could lose a deal or confuse the money**

1. **A seller isn't told when their posted card comes off the market.** If the price moved more than 10%, the buyer's purchase is refused and the card comes down. The seller gets no email, and Home just says "Get your offer".
   *Steps:* post a card, import much lower sales for it as admin and refresh prices, then try to buy it. *Needs Zach:* should we email them?
2. **A seller who got a different amount from the one the buyer recorded can't say so.** The choices are "I got paid" or "I haven't been paid", and neither is true. *Steps:* have the buyer record $70 on a $75.97 card with a note, then open the card as the seller. *Needs Zach.*
3. **A buyer sending a card back isn't told where to send it.** The app says to send it back tracked, but the seller's address is only on the parcel it came in. *Steps:* record "Sending it back" on a deal. *Needs Zach:* the address is hidden on purpose.
4. Fixed in #267: the email when a buyer records paying had the subject "Paid: <card>".
5. **The price breakdown doesn't mention the cap on PSA 10s.** It says a PSA 10 is worth its sale price less costs. With the cap, a $9,000 PSA 10 counted as $3,550, and a seller who does the sum won't get there. Showing the cap is Zach's call.

**Easy to misread**

6. Fixed in #268: "How we priced it" lost the cents of its last column on a phone.
7. **A pay-by date can differ by a day between the email and the app.** Emails use UTC and say so; the app uses the phone's time zone. It happens when a US buyer records an arrival in the evening.
8. **The terms and the app disagree on names.** The buyer terms say each side sees the other's name after a sale. The sign-up form and How it works say a seller only ever sees "a buyer", which is what happens.
9. **Before the seller says which card it is, the chip says "Waiting for us to identify it".** It's the seller's turn.
10. Emails write "$1107.21" and the app writes "$1,107.21".

**Admin pages**

11. "Offers and deals" says "Deal cancelled by <buyer>" when the admin cancelled it. The line below it names the admin. (Fixed in #270: an offer that lapsed named the buyer as the one who voided it.)
12. Fixed in #271: "Postage to bill" couldn't be read on a phone.

**Small**

13. After "Buy", keyboard focus is lost. The next Tab still lands on "Confirm", but a screen reader hears nothing.
14. The "Retake needed" chip stays while the new photo uploads.
15. If Auth0 can't be reached, tapping "Log in" shows the browser's own error page.

## What I walked through

At 375 px on a real backend with made-up cards, a stand-in login and a stand-in label provider:

- **Seller:** sign-up with a double tap (one account), a failed upload sent again, a blurry photo and its retake, a slow connection, describing the card, the offer, posting and withdrawing.
- **Offers:** one that expired with the page open, one about to expire, and one whose price moved while a buyer was confirming. The buyer was told they owe nothing.
- **Buyers:** approved, waiting and declined; a double tap on "Confirm: buy" (one deal); and a label that failed and was bought again.
- **After the sale:** shipped, arrived, "I haven't been paid", the admin closing it, paid, confirmed, a different amount, a return, a seller who disagrees, the card back, and a cancelled deal.
- **Interruptions:** server unreachable at launch, a session ending with an address half typed (the text is kept), and coming back after 16 minutes. For that one I moved the browser's clock forward.
- **Layout:** seven seller and buyer screens at 320 px in light and dark. No sideways scrolling, clipped text or low-contrast text found. Main buttons are at least 44 px high; some text links are 18 to 24 px. All twelve admin pages fit at 375 px.
- **Keyboard only:** one full purchase, photo viewer included, at desktop width.

## Not verified

- Real Auth0 sign-up and the admin's second factor.
- A real EasyPost label, its price, and a refund.
- Any email arriving. I read the text of each one the deals created.
- Photos going to R2, and the phone's own camera.
- A real phone: installing the app, the notch, Safari.
- Card search, card reading and automatic price pulls, which were off.
- Contrast of text over photos and gradients, which the measurement skips. It looked fine.
- That mail sent to the contact address in the app reaches Zach. It uses a different domain (`rawmarkapp.com`) from the site.
- What the server runs now, and how full its disk is.

## The deploy path

Read, not run. `deploy.sh`, the Caddyfile, the restore steps, the disk warning and the images workflow agree with each other and with [hosting.md](../hosting.md). Two things matter this time:

- **This deploy still runs the old `deploy.sh`,** which doesn't check for free disk space. Check it by hand (step 1). The new check starts with the deploy after this one.
- **Rolling back to #200 needs one look at the email queue first** ([hosting.md](../hosting.md), Roll back). The older code can't read the two new kinds of email.

## Checklist

1. **Check the server.** From a checkout on your computer:
   ```bash
   ssh deploy@beta.rawmark.app 'bash -s' < deploy/prod-check.sh
   ```
   - The commit should be #200's (`2c7afd0`). If it's older, there may be migrations this check didn't look at, so stop and ask.
   - **Go on only with more than 2 GB free.** The disk was 92% full on 24 December. If it's tight, follow "Disk space" in [hosting.md](../hosting.md) first.
2. **Merge nothing before deploying.** #190 (Claude vision) still has auto-merge on from November, so it could merge by itself. That's why step 4 names the exact commit.
3. **Tell Discord** that logins and uploads will fail for about a minute.
4. **Deploy the commit that was checked:**
   ```bash
   ssh deploy@beta.rawmark.app
   ```
   ```bash
   nohup bash ~/pokemans/deploy/deploy.sh e2585b7448658f1b64ed1c9c2e1ad829d550b2d1 > ~/deploy.log 2>&1 & tail -f ~/deploy.log
   ```
   Its images are already built. If something in it turns out wrong, deploy `fdd105fe6e4ad23482717546c59340e9085a9766` the same way. It's done when it prints "Deployed …" with the previous commit; keep that for a rollback. Nothing has to change in `.env` (`DISK_HEALTHCHECK_URL` is a new, optional line).
5. **Run step 1's check again.** Health should be 200 and backend errors 0.
6. **On your phone:**
   - Open the app, close it, and open it again. The first opening may still show the old version.
   - Log in, and look at Home, a card with an offer, and Account.
   - Take one real photo of a card, front and back.
   - Log in as admin and open "Offers and deals".
   - Send a test mail to the contact address in How it works.
7. **Only now re-import old comps files,** if you need to. Before this deploy, importing a file again can store its sales twice.
8. **For the first real deal,** check that the label shows on the seller's page and that each email arrives.

To roll back: the command in step 4 with the previous commit instead. Going back to #200 doesn't need `--force`, because there are no migrations.
