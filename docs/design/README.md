# Design directions, 2027-01-02

**Status: the recommended approach is liked, the look is waiting for Zach.** He said the recommendations are a better approach than today's, and that his main concern is the theme, CSS and layout: it should look state of the art (2027-01-02). [The new look](#the-new-look) answers that. Nothing in `web/` has changed. Zach asked for much more sophisticated UX after comparing ours with competitors'. He named GradeValue and CardGrade.io "for starters" ([how we compare](#gradevalue-and-cardgradeio)), but not what he dislikes, so the three directions are far apart on purpose: which one he likes tells us what he meant.

**Try them:** https://claude.ai/artifact/KnWUxbq4ieCvyhspCGZxbQ (private to Zach), or open [prototype/index.html](prototype/index.html). Each has the same six screens, beside today's app, in light and dark. They're clickable: sell the lynx, ship it, get paid, or say you haven't been.

**Recommendation: Showcase**, plus the "whose move is it" line from Ticket. [Why, and the plan](#recommendation).

![Home: today, Showcase, Binder and Ticket](img/compare-home.jpg)

## The new look

**Try it:** https://claude.ai/artifact/N6Dpmy9hHcmAJ9CmF3Atvh (private to Zach), or open [look/index.html](look/index.html). It fills the screen on a phone and has its own desktop layout.

![The new look: home, offer, sale and market, then home and offer in dark](img/new-look.jpg)

It builds on Showcase, replaces its flat colour fields, and adds Binder's grid for the other cards and Ticket's "Your move".

- **Colour comes from the card.** The interface is paper and ink. The page is lit by a blurred copy of the card's photo, so every card looks different and there's no brand colour to tire of. It needs no pixel reading, which removes the field-colour problem listed under Recommendation.
- **The card feels real.** It tilts under a finger or mouse and its foil catches the light. At rest it shows its true colours. **Buyers never get these effects:** they judge condition from the photos.
- **One typeface, strong scale.** Geist, with the price at 64–92 px and tight tracking, and everything else quiet.
- **Movement with a job.** The card glides from Home to its offer to its sale. Digits and bars settle with a spring. All of it stops under reduced motion.
- **Layout.** One clear action per screen, soft panels instead of outlined boxes, a floating tab bar on phones. On a desktop, the card stays beside the details as you scroll.

| Token | Light | Dark |
|---|---|---|
| Background, ink | `#f3f2f0`, `#131314` | `#0c0c0d`, `#f5f4f2` |
| Quiet text | `#454448` | `#d0ced2` |
| Panel | white at 90% | `#1b1b1e` at 90% |
| Needs you, paid | `#9a3d00`, `#0c6b3d` | `#ffb27d`, `#7bdba6` |
| Card light | 48% | 33% |
| Shape | 28 px panels and buttons, 32 px sheets | the same |

**Checked** by script at 360 and 1280 px, in both themes: text contrast against the actual pixels behind it, text and button sizes, sideways scrolling, and the whole sale by clicking. **Not checked:** a real phone, older phones' speed, a screen reader, or real photos. Very pale or very dark cards could shift the contrast, so the real build needs a limit on the light and a test with such cards.

**To build it:** the plan below still holds. This look becomes stage 2, and it's plain CSS plus about 40 lines of script, with no new library except the self-hosted font. The card gliding between screens needs the browser's view transitions; without them, screens simply change.

## What's weak today

I ran the real app (seeded data, fake shipping) as a new seller, a buyer and the admin, from sign-in to a payment dispute.

Hobby energy and Ledger both restyled the same page structure. The problems below are in the structure, so a third set of colours wouldn't fix them either.

1. **The card is missing.** Home lists cards as text only. On the offer, the price comes first and the photo is an 82 px thumbnail in a panel further down. Collectors care about the card, and every tracker leads with it.
2. **Every page is a stack of bordered panels.** The price, a tip, a warning and a status all get the same box, so nothing leads. The card page goes: title, identity, likely grade, chip, deadline, next step, photos passed, then the offer.
3. **It explains instead of showing.** The offer screen has about ten separate pieces of text around one number. The breakdown appears twice, as a bar with a list and then as a five-column table that wraps to four lines a row on a phone.
4. **There's no sense of place.** The only navigation is the logo, "How it works" and "Log out". Selling, buying and sales under way have no fixed home, and "Back" is a text link.
5. **Home says things twice.** A card that needs you shows in "Needs you" and again in the list, with the Add card panel between them.
6. **The photo step is a form.** Two file buttons and a paragraph of advice. A failed photo gives its reason in a box under a thumbnail too small to show the problem.
7. **After the sale, the next action is buried.** The steps are good, but the one thing to do sits in the middle of a long green panel.
8. **First and worst moments are bare.** Landing is a headline, a line and a button on an empty page. If the server can't be reached at launch, the page is one red line with no logo.

Worth keeping: the plain wording, the two-step confirms, the sale steps, visible focus, and prices that add up to the cent.

| Landing | Waiting | Buying | Server unreachable |
|---|---|---|---|
| ![Landing](img/today/landing.jpg) | ![Waiting to be identified](img/today/waiting.jpg) | ![Confirming a purchase](img/today/buy-confirm.jpg) | ![Error](img/today/error.jpg) |

More: [empty home](img/today/empty.jpg), [market](img/today/market.jpg), [not paid](img/today/not-paid.jpg).

The admin's pages have the same plainness, but a dense, quiet table suits a queue. I'd leave them out of this.

## GradeValue and CardGrade.io

**I couldn't open either site.** The network here blocks both, so this rests on search-result text from their own public pages, including GradeValue's public reports. I haven't seen their screens, so I can't judge their colour, type or polish. Nothing here touches our CardGrade integration or its terms.

Both answer "what grade would this get?" before someone pays for grading. We answer "what will someone pay me for it now?" A collector will judge our condition evidence against theirs.

| | [GradeValue](https://gradevalue.com/) | [CardGrade.io](https://cardgrade.io/how-it-works) | Rawmark today |
|---|---|---|---|
| **Getting started** | Measure centering free, with no account | One free grade for eligible new accounts; about 60 seconds | Invite, sign in, terms, then photos |
| **Photos** | Upload photos | On-screen alignment guides that flag light and angle; eight close-ups on higher plans | Two file buttons. Problems are reported after the upload |
| **The grade** | One estimated grade, from [a report per card](https://gradevalue.com/report/BKB7NBYF7CH2W8) | A predicted grade for each grading company, with a confidence figure and scores for centering, corners, edges and surface | "PSA 8–10, most likely 9" in small text above the offer |
| **The evidence** | Centering for front and back, and defects counted by side and named, such as "scratch or scuff" | The sub-scores, and which one costs the most | We have centering, what holds it back and a close-up view, but as lines of text or far down the page |
| **The price** | Raw price, PSA 10 price and the return from grading | A market value estimate | **One firm price a buyer can accept**, with the sum behind it |

**What they do better:** they lead with the card's result and its evidence, and they give something useful before asking for much.

**What we do better, and should show off:** our price is an offer, not an estimate. It uses the chance of every likely grade, where the GradeValue reports I found compare the raw price with a PSA 10. We also show a range rather than a single confident grade. We should keep that even though one big "10" looks better.

**What each direction takes from this.** I added a sixth screen, "What we saw", to all three. It uses only what the app already holds: likely grade, centering and what's holding it back. The values shown are made up.
- **Showcase:** the centering lines are drawn on your own card, with the likely grade beneath.
- **Binder:** the fullest report: both sides, the chance of each grade, and the measurements.
- **Ticket:** an inspection slip, one finding per line.

![What we saw](img/compare-seen.jpg)

Not in the prototypes, because they'd change the product: a free centering check before signing in, and a report you can share. Both are worth asking Zach about.

## The wider set

**I didn't see any of these products either.** Their sites and the app stores are blocked too, so this comes from search summaries of their own pages, reviews and guides. Check the patterns on your phone before relying on them.

| Product | What's reported | What we can take |
|---|---|---|
| [Collectr](https://apps.apple.com/app/id1603892248), [CollX](https://apps.apple.com/us/app/id1581164444) | The collection is a portfolio with values. Praised as clean; complaints are about scan accuracy and paywalls | Put a picture and a number on every card (Binder) |
| [PSA](https://www.psacard.com/info/apps) | Scan to identify, a six-step submission, then order tracking by milestone | Collectors already understand milestones |
| [eBay](https://www.ebay.com/sellercenter/selling/selling-trading-cards), [TCGplayer](https://apps.apple.com/mg/app/tcgplayer/id1247645833) | Scanning fills in a listing that the seller then finishes | We ask for less: no price, no listing. Show that |
| [Courtyard](https://courtyard.io/blog/post/introducing-the-new-10-pokemon-basic-pack) | The card slides out with its value and a buyback offer, one tap to take it | The card and its price arrive together (Showcase). We shouldn't copy the pack-opening excitement: this is a sale, not a gamble |
| [Opendoor](https://medium.com/opendoor-design/case-study-preliminary-offers-f8962861daa2) | One offer plus a cost breakdown replaced a broad range. The final offer can still change | Ours can't change on arrival. Say so right under the price |
| [Carvana](https://www.carvana.com/trades), [CarMax](https://www.carmax.com/articles/selling-your-car-top-6-questions) | A few questions, then an offer good for 7 days | Show the end date beside the price |
| [Wise](https://www.transferwise.com/gb/blog/helping-recipients-track-transfers) | Full cost and arrival time before sending, then a tracker built because people kept asking where their money was | Always say what happens next, by when, and who has to act (Ticket) |

## The three directions

All three keep today's facts, prices and rules, and the same confirm steps.

| | Showcase | Binder | Ticket |
|---|---|---|---|
| **Idea** | The card never leaves the screen; everything else slides over it | Your whole collection at once, with a number on everything | One document from first photo to payment, and it says whose move it is |
| **Trust in the price** | One huge number, with "Final. No re-grade on arrival." under it, beside your own card | Price among its facts: good until, likely grade, how you're paid | Reads like a signed document, with the terms printed on it |
| **Photos** | The photo fills the screen, and the verdict colours its frame | Front and back side by side, with a checklist of what we test | One question per screen |
| **Likely grade** | Centering lines on your card, grade beneath | A full report with every chance | An inspection slip |
| **Price breakdown** | The card is cut into slices, one per grade, sized by what each adds | Blocks: width is the chance, height is the worth, and the line across is your offer | An itemised bill. Tap a line for its sales |
| **After the sale** | The card goes into the mailer and comes out at the other end | Progress bar, dated log, facts | The same ticket, stamped at each step. The tear-off holds your one action |
| **Best for** | One to about 20 cards | Dozens of cards, and buyers | Nervous first-time sellers |
| **Weakness** | Leans on sellers' photos. Slow to scan for big collections | Closest to the competition. Looks empty with one card | The card comes second, and it's the plainest. The action can fall below the fold on a small phone |

![The offer](img/compare-offer.jpg)
![Why this price](img/compare-why.jpg)
![After the sale](img/compare-deal.jpg)
![Photos](img/compare-photos.jpg)

### Design systems

The full values are at the top of each section in [prototype/style.css](prototype/style.css). All three fonts are open licensed (SIL OFL) and would be self-hosted, as Manrope is now.

| | Showcase | Binder | Ticket |
|---|---|---|---|
| **Type** | Gabarito. Price 62 px/800, headings 24–34, body 17 | Onest. Price 38 px/700, headings 22, body 15 | Archivo, widened for money. Price 40–52 px/800, body 16 |
| **Ground, light / dark** | One of six fields by card: ember `#a8350f` / `#54190a`, tide `#0b577f` / `#07304a`, dusk `#4a2f7f` / `#271a48`, moss `#24653f` / `#123522`, gale `#2a5f97` / `#17355a`, frost `#44688a` / `#263c52` | `#ffffff` / `#0e0f11` | `#0f5b4a` (today's green) / `#06231c` |
| **Surface** | Sheet `#ffffff` / `#17181c` | Plane `#f1f2f5` / `#1a1c20` | Paper `#ffffff` / `#16302a` |
| **Text, quiet text** | `#16171b`, `#585b63` / `#f6f5f3`, `#b6b8bf` | `#111317`, `#5b606b` / `#f2f3f5`, `#a6abb6` | `#10201c`, `#4f625c` / `#eef6f3`, `#a9bfb8` |
| **Action** | Ink on the sheet, white on the field | Cobalt `#1f46e0` / `#9db3ff` | Coral `#ff8066` with dark text |
| **Shape** | 26 px sheets, pill buttons, 54 px tall | 12 px, hairlines, a tab bar | 6–10 px, a notched and dashed tear line |
| **Spacing** | Roomy: 22 px gutters, one action a screen | Tight: 16 px gutters, 3 cards across | 14 px around the ticket, 20 px inside |
| **Components** | Card reel, sheet, slices, mailer, step dots | Pocket grid, filters, block chart, log, tab bar | Ticket, stub, stamps, pile |
| **Motion** | The card moves, the sheet rises. 250–700 ms | Almost none | The ticket settles in, 350 ms |

**Accessibility.** I checked every prototype screen at 375 px, in both themes, by script: text is at least 4.5:1 and 13 px, buttons are at least 44 px, and nothing is clipped. Steps and grades are marked by words and shapes, never by colour alone. The confirm step takes focus, keeps it and closes on Escape. The reel works with arrow keys. Motion stops under reduced motion. Not tested: a real screen reader, large text settings, or a real phone.

**Screens not prototyped:**
- **Buying:** the offer screen with "Buy" in place of "Sell". Binder's grid suits a market with many cards; Showcase's reel suits today's few.
- **Empty:** Showcase shows an empty card outline with "Add card".
- **Loading:** the card's outline holds its place, so nothing jumps.
- **Errors:** always inside the app's frame, with the logo and a retry.

**Simplified in the prototypes.** Some labels are shorter than the app's ("Why this price" for "How we priced it"). The "PSA 6 or lower: 0%, not counted" row, the "below recent raw sales" warning, "subject to authentication" and the address form aren't shown. Any real version keeps them. Every sold card opens the same sale.

## Recommendation

**Showcase.** It fixes the biggest gap, the missing card. Like the two sites Zach named, it leads with the card and the evidence, and it still looks least like a price tracker, because we make an offer. Beta sellers have few cards, which is where it works best. Take **"Your move / Buyer's move"** from Ticket, because no deal has been completed in production yet and a stalled one is the likeliest way to lose the first.

Choose Binder instead if what you like in GradeValue and CardGrade.io is the full report and its numbers, or if sellers will soon bring 50 cards each. Choose Ticket if you'd rather the app feel safe than exciting.

**What could go wrong:**
- **Ordinary photos.** Real photos won't look like these drawings. Try stage 1 with real cards before going further; the app already crops to the card.
- **Camera.** The prototype draws a frame over a live view. Keep the phone's own camera: a browser camera usually gives a lower resolution, and condition and centering depend on those pixels. The framed screen then shows the photo just taken, with its verdict.
- **Field colour.** Taking it from the photo in the browser is likely blocked, because photos come from another site. Start with one field for every card; choosing it from the crop on the server comes later.

### Plan

Each stage ships alone and can be stopped after. Sizes are relative: S is one small PR, M is two or three, L is more.

| Stage | What changes | Touches in `web/src` | Size | Copy or flow changes? |
|---|---|---|---|---|
| **1. Show the card** | First the card at the top of its offer, which needs only `web/`. Then on Home's lists, which needs a small backend change: list responses leave the photo link empty, and "Needs you" has no photo at all | `pages/OfferPanel`, `OfferReveal`, then `ContainerPage`, `NeedsYou` | S, then S–M | No |
| **2. Foundations** | New tokens, Gabarito, buttons, the field and sheet. Panels lose their borders, and errors get a frame | `index.css`, `ui.tsx`, `App.tsx`, `PolicyProvider.tsx` | M | No |
| **3. The offer** | Card above, sheet below, one action. The breakdown gets its own view with the slices and the existing table | `OfferPanel`, `OfferReveal`, `CardPage` | M | Order only. Shorter copy needs Zach |
| **3b. What we saw** | Likely grade, centering and what's holding it back become one view, with lines drawn on the card | `CardPage` (`LikelyGrade`), `OfferReveal` (`CenteringNote`) | M | New view, same facts. Drawing the lines needs the measured positions in the response; check that first |
| **4. After the sale** | One action per step, "Your move", step dots. The mailer comes last | `SoldPanel`, `DealTimeline`, `dealSteps.ts`, `MarketPage` (deals) | M | Adds "Your move" and "Buyer's move" |
| **5. Home and photos** | The reel, then the full-screen photo steps | `HomePage`, `OrgPage`, `ContainerPage`, `NewCardPage`, `CardPage`, `PhotoPair` | L | Yes: Home's layout and the photo order |
| **6. Buyers, landing** | Market and landing in the same style | `MarketPage`, `App.tsx` | M | Landing copy |

- **Without touching copy or flow:** stages 1 and 2, and most of 3. Stage 1 helps whichever direction wins, so it's the safe place to start.
- **Prices on Home** (Binder, or the reel's caption) need the offer price in the status response: a small backend change.
- **Admin pages** share `index.css`, so stage 2 must be checked against them. Scope the new look to member pages first.

**What the e2e tests will need.** They find things by role and name, so restyling alone should pass. These will break:
- Home's "Needs you" region and "Your cards" heading, if the reel replaces the list (stage 5).
- "How we priced it", and the PSA 9 row under "Recently sold for". Keep both inside the new view (stage 3).
- The market check for exactly two images per listing (stage 6).
- Anything matching "Shipped" exactly once, when step dots repeat the word (stage 4).

Add a check that the offer shows the card's image and its price together, and keep the no-sideways-scroll check on every page.

## Found along the way

For the web lane:
- **Stale instruction.** Right after a seller says which card it is, "Your offer" still says "Tell us which card it is" ([screenshot](img/today/waiting.jpg)). Answering reloads the card but not the offer panel's status. From the code, it stays until the page is reloaded or refreshes itself, which takes about ten minutes.
- **No logo on the launch error**, as in point 8 above.

## How this was made

The app ran from `cfdbddc` with the e2e stack: its mock sign-in, fake shipping and hand-entered sales. Card reading and catalog search were off, so I didn't see the "Which card is it?" suggestions, and I didn't walk a return. The creatures, card frames and people are invented, and the card art is drawn in [prototype/cards.js](prototype/cards.js). The $106.06 offer and its breakdown are what the real app gave the seeded card.
