# High-level design: raw collection collateral reports

Status: draft v1 · 2026-10-16 · Zach. Corrected to the system as built on 2026-11-03 (review finding 15); where this plan was not built it says so. The as-built reference is [architecture/](architecture/README.md).
Product name: Rawmark (`rawmark.app`, 2026-10-25). "pokemans" remains the internal name in code and infrastructure identifiers.
Shareable copy: [Raw Collection Collateral Reports: HLD](https://claude.ai/artifact/NH4ParzZyrmGe87Nh7m3Zy) (Claude Doc). This file is the source of truth; update the doc when this changes.

Related: [CLAUDE.md](../CLAUDE.md) (methodology summary) · [Valuation Methodology](https://claude.ai/artifact/1XVmPmLtueJk37u2hXgDmL) · [Leave Project Checklist](https://claude.ai/artifact/2CHCuUTTKJicxmLFNvD1qn) · [Diagrams of the system as built](architecture/README.md) (they note where it differs from this plan)

## 1. Goals and non-goals

**Goal:** a system that turns photos of raw cards into a defensible collateral report (inventory, per-card grade distributions, FMV/RV/QSV/FLV with confidence, portfolio caps, collateral base, grade-first list), and that captures every prediction and its real grading outcome so the method can be calibrated.

v1 (through week 16) must:
- Let submission partners upload photos to a capture standard and later record returned grades.
- Let collectors upload their own collections and receive reports.
- Let the admin/reviewer (Zach) identify cards, review and adjust distributions, manage comps and parameters, and generate reports.
- Produce lender-ready and insurer-ready PDFs.
- Export prediction-vs-outcome and FLV-vs-later-price data for calibration.

Not in v1: a native mobile app, a custom photo model, lender/insurer portals, payments and billing, vault or custody integrations, automated authenticity verification.

## 2. Actors and external systems

| Actor | What they do |
|---|---|
| Admin / reviewer | Everything; works the review queues, owns parameter sets, issues reports |
| Partner user | Belongs to a partner org (shop, group-submission operator); uploads batches, records grader submissions and returned grades |
| Collector | Uploads their own collection, sees their cards and reports |
| Lender / insurer | No login in v1; receives PDF reports |

| External system | Role | Adapter |
|---|---|---|
| Card catalog (e.g. Pokémon TCG API) | Canonical card identities | `CatalogProvider` |
| Pre-grading APIs (two, compared) | Per-photo condition predictions | `PreGradeProvider` |
| Licensed price data | Sold comps per grade | `PriceDataProvider` (built as `PriceSource`, with no production implementation; comps are entered by hand) |
| S3-compatible storage (R2/S3) | Photos, derivatives, report PDFs | `BlobStore` |
| OIDC provider (Auth0/Clerk-type) | Login, MFA | Spring Security resource server |
| Email (transactional) | Invites, report-ready notices | `Notifier` (planned, **not built**: there is no email; invites are links and each side sees its next step on its home page) |

Every provider port has a **manual implementation** (the reviewer enters the identity, distribution or comps by hand), so the system never blocks on a vendor.

## 3. Architecture

A modular monolith: one Spring Boot app with enforced module boundaries (Spring Modulith, plus ArchUnit tests), one pure-Java valuation library, one React SPA, and a Python analysis workspace.

```mermaid
flowchart LR
  subgraph Clients
    W[React SPA / PWA<br/>admin console · partner capture · collector]
  end
  subgraph App[Spring Boot app]
    ID[identity]
    IN[intake]
    CA[catalog]
    CO[condition]
    PR[pricing]
    VA[valuation]
    RE[reporting]
    OU[outcomes]
    AD[admin]
    JB[scheduled pollers - Spring @Scheduled]
  end
  VC[[valuation-core<br/>pure Java library]]
  DB[(Postgres)]
  BS[(Object storage)]
  AN[analysis/ Python notebooks]
  EXT1[Catalog API]
  EXT2[Pre-grade API A / B]
  EXT3[Price data API]
  OIDC[OIDC provider]

  W -- REST/JSON --> App
  W -- presigned PUT --> BS
  W -- login --> OIDC
  VA --> VC
  App --> DB
  App --> BS
  CA --> EXT1
  CO --> EXT2
  PR --> EXT3
  AN -- read-only views --> DB
```

### 3.1 `valuation-core` (separate Gradle module)

No Spring, no I/O, `BigDecimal` throughout. Inputs are plain value objects; outputs carry an **explanation trace** (which comps, which rule, which parameter produced each number), which the report renders.

- `GradeDistribution`: 11 outcomes (U, 1–10), validation (sums to 1), `shiftDown(n)` with floor at 1 and U held, photo-confidence and surface adjustments (downward only).
- `GradePricer`: recency-weighted median (30-day half-life), 90 → 180-day window extension, outlier trim at n ≥ 10, missing-grade rule (log interpolation / step-down ratio / never step up), net-of-grading-cost with raw-price override, derived-price confidence drop.
- `CardValuator`: FMV, RV, QSV, FLV; confidence A–D.
- `PortfolioEvaluator`: eligibility, 20% single-card cap, 50% top-five cap, 40% set/character correlation haircut, raw/graded share, advance range for a lender-supplied α.
- `GradeFirstRanker`: lift per card, top 20 with lift > 1.0.
- `ParameterSet`: every constant from the methodology (f, b, s and d tiers, k, t, ℓ floor/cap, half-life, windows, caps, thresholds), loaded from versioned config.

The methodology's worked example (FMV $411 → RV $481 → QSV $314 → stressed FMV $181 → FLV $107 → advance $64) is the first golden test.

### 3.2 App modules

| Module | Owns |
|---|---|
| `identity` | Orgs, users, roles, invites, self-serve seller sign-up and its waitlist (built 2026-12-09, off by default; [auth.md](auth.md#who-gets-in)), buyer requests, data-sharing agreements and training consent |
| `intake` | Collections, submission batches, card items, photos, photo quality checks |
| `provenance` | Authenticity verifications and custody records per card item (built 2026-10-18; it needs both `intake` and `catalog`, so it isn't part of `intake`) |
| `catalog` | Catalog cards and variants, identification (provider suggestion + reviewer confirm) |
| `condition` | Provider predictions (append-only), assessed distributions (versioned), reviewer adjustments, review queue |
| `pricing` | Comp ingestion, per-grade price snapshots, step-down ratio tables, volatility and liquidity stats |
| `valuation` | Valuation runs: snapshot inputs → `valuation-core` → stored results and trace |
| `reporting` | HTML templates, PDF rendering (OpenHTMLtoPDF), report storage and hashing |
| `outcomes` | Grader submissions, returned grades (manual + CSV import), linking outcomes to predictions |
| `offers` | Instant offers on raw cards, listings posted to buyer orgs, first-come acceptance, buyers' inspection records |
| `admin` | Parameter set versions, review queues, comp overrides, user and org management (planned as a module; as built, most of its work lives in each module's admin controllers, parameter sets are classpath files, and the review queue is in `condition`. The `admin` package holds only the hard delete of test and junk cards and orgs, 2026-11-15, see [data-deletion.md](data-deletion.md)) |

Modules talk through published interfaces, not each other's repositories. The application events built are `CaptureCompleted` and `PhotoRetaken` (both from `intake`). The events first planned here (`PhotosAccepted`, `CardIdentified`, `AssessmentFinalized`, `GradeReturned`) were not built; modules call each other's published API instead.

**Built so far (M3 skeleton, 2026-10-16; M4 2026-10-18):** `identity`, `storage`, `intake`, `catalog`, `condition`, `outcomes`, `pricing`, `provenance`, `valuation` and `reporting`.
- **Published APIs:** each module exposes a small public API: `intake.CardItems` (cards, passing photos, the `CaptureCompleted` and `PhotoRetaken` events), `catalog.Catalog` (current identity per card, and the identified catalog cards), `identity.Consents` and `pricing.Prices` (a card's latest snapshot set). `provenance.Provenance` gives each card's two eligibility gates: `authFlagUnresolved` with its reason, and `custodyVerified`.
- **Review queue:** it lives in `condition`, not `admin`.
- **Contributor consent:** it lives in `identity` as a versioned terms text plus append-only acceptances that store the hash of the exact text.

### 3.3 Frontend

One React + TypeScript + Vite SPA with role-based areas:
- **Capture (partner, collector):** batch/collection setup, guided capture checklist, `<input capture>` uploads straight to storage, per-photo pass/fail with retake reasons.
- **Partner:** batch status, record grader submission (grader, tier, date), enter or import returned grades.
- **Collector:** my collection, card status, reports.
- **Admin console:** identification queue, condition review (side-by-side photos, provider outputs, editable distribution), comps browser, parameter sets, valuation runs, report issue.

Installable as a PWA. The upload API is client-agnostic so a future Expo capture app can reuse it.

### 3.4 Analysis workspace

`analysis/` (Python, pandas, scikit-learn, Jupyter) reads from a read-only Postgres role and stable SQL views (`v_prediction_outcomes`, `v_flv_followup_prices`, `v_provider_comparison`; none built, and no read-only role yet. Built so far: only `v_offer_outcomes`, V15, rewritten in V16, V18 and V20). Outputs: calibration curves, ±1-grade hit rate, below-stressed-median rate, the 2021–2023 liquidation replay, and the week 1–2 provider comparison.

## 4. Key flows

### 4.1 Partner submission (the data engine)

```mermaid
sequenceDiagram
  participant P as Partner (PWA)
  participant A as App
  participant S as Storage
  participant G as Pre-grade A/B
  participant R as Reviewer
  P->>A: create batch
  P->>A: request upload slots (card, side)
  A-->>P: presigned PUT URLs
  P->>S: upload originals
  P->>A: confirm uploads
  A->>A: quality checks (resolution, blur, glare, both sides)
  A-->>P: pass / retake reasons
  A->>A: identify card (catalog suggestion)
  A->>G: request predictions (both providers)
  G-->>A: predictions (stored raw + normalized)
  A->>A: build assessed distribution v1
  R->>A: confirm identity, adjust distribution
  P->>A: record grader submission
  P->>A: enter returned grades (or CSV)
  A->>A: link GradeOutcome to predictions and assessment
```

### 4.2 Collector valuation

Create collection → capture (cards above $25 individually, cheaper cards as photographed lots) → same quality / identify / predict / review pipeline → admin starts a valuation run against current price snapshots and a chosen parameter set → report PDF generated, hashed and stored → collector notified.

### 4.3 Scheduled jobs

Planned as JobRunr (Postgres-backed). **As built, JobRunr is not a dependency:** `@Scheduled` pollers in `catalog` (`RecognitionScheduler`), `condition` (`PredictionScheduler`) and `pricing` (`PricingScheduler`) do the retries and the nightly ingestion. The rest of this list is the plan; the weekly step-down recompute, the backup check and the orphan cleanup are not built (era ratios are computed on the fly; backups are `deploy/backup`).

- Nightly comp ingestion per tracked catalog card, then per-grade price snapshots, volatility (12-month σ of 30-day changes), monthly sales counts.
- Weekly step-down ratio recompute per era.
- Retry queue for provider calls and PDF rendering.
- Nightly DB backup check and orphaned-upload cleanup (uploads not confirmed within 24 h, never confirmed photos).

## 5. Data model (core entities)

This is the plan. The schema as built differs in several places (35 tables after V21): see [architecture/03-data-model.md](architecture/03-data-model.md#differences-from-docshldmd-5). In short: `DATA_SHARING_AGREEMENT` is `consent_record`; `AUTH_FLAG` is derived, not a table; there is no `GRADER_SUBMISSION` (`grade_outcome` hangs off `card_item`); `PARAMETER_SET` and the step-down ratio tables are classpath files and on-the-fly computation; a card has many `card_identification` rows; users reach orgs through `membership`; one run has many reports; and the offers tables are not in the diagram.

```mermaid
erDiagram
  ORG ||--o{ USER : has
  ORG ||--o{ DATA_SHARING_AGREEMENT : signs
  ORG ||--o{ COLLECTION : owns
  ORG ||--o{ SUBMISSION_BATCH : owns
  COLLECTION ||--o{ CARD_ITEM : contains
  SUBMISSION_BATCH ||--o{ CARD_ITEM : contains
  CARD_ITEM }o--|| CATALOG_CARD : "identified as"
  CARD_ITEM ||--o{ PHOTO : has
  CARD_ITEM ||--o{ CUSTODY_RECORD : has
  CARD_ITEM ||--o{ AUTH_FLAG : has
  CARD_ITEM ||--o{ PROVIDER_PREDICTION : has
  CARD_ITEM ||--o{ CONDITION_ASSESSMENT : has
  CARD_ITEM ||--o{ GRADER_SUBMISSION : has
  GRADER_SUBMISSION ||--o| GRADE_OUTCOME : returns
  CATALOG_CARD ||--o{ COMP : has
  CATALOG_CARD ||--o{ GRADE_PRICE_SNAPSHOT : has
  PARAMETER_SET ||--o{ VALUATION_RUN : used_by
  COLLECTION ||--o{ VALUATION_RUN : has
  VALUATION_RUN ||--o{ CARD_VALUATION : produces
  VALUATION_RUN ||--o| REPORT : renders
```

Notes on key entities:
- **CardItem** is the physical card; **CatalogCard** is the canonical identity (set, number, language, edition, variant, promo). Lots are a CardItem with a quantity and `is_lot`.
- **Photo:** content hash (SHA-256), storage key, side, `captured_at` (EXIF) and `uploaded_at`, quality metrics. The stored image is immutable and is never overwritten; derivatives (crops) are separate keys. The row is not immutable: the photo check updates its status and metrics. A per-photo training-consent flag was planned and **not built**: consent is a versioned `consent_record` per user and org, and exports must be filtered through it.
- **ProviderPrediction:** provider, model/version, request id, raw JSONB, normalized 11-outcome distribution, latency. Append-only.
- **ConditionAssessment:** version, distribution, confidence, author (system or reviewer), the adjustments as a diff, reason. A new version for every change, and one is marked current.
- **CenteringLabel:** a person's reading of one face of a card's printed frame: four border widths in mm (null is "can't see it"), hard-card flag, who, when, and the photo it was drawn on. Applies to every photo of that face. Append-only, and the newest counts. It scores the centering measurer and never touches a cap.
- **Comp** (`sold_comp`): source, external id, sold date, price + currency, grader, grade (half grades kept as-is and folded in pricing), raw/damaged flag, listing type. Asking prices are never stored as comps. A PokeTrace comp is one sale day at the day's average (`<poketraceId>|<tier>|<source>|<day>`).
- **PokeTrace mapping** (`poketrace_card`, V24): append-only catalog card → PokeTrace card id, with who, when and an override reason when the two disagree; a null id unmaps. The latest row is the mapping, and price tables use only its comps. Since V42 a row can be the system's (`automatic`, no user, a `rule_version`, never an override), and a `card_identification` can be CONFIRMED by source `SYSTEM` with its rule version, proposal and suggestion: see [offers.md "Automatic gates"](offers.md#automatic-gates-zach-2026-11-22-defaults-to-confirm). `Catalog.CardIdentified` is published for every new CONFIRMED identity, the system's and the admin's.
- **GradePriceSnapshot** (`price_snapshot`): per catalog card × grade × date: gross price, method (`OBSERVED`, `INTERPOLATED`, `STEP_DOWN`, `CARD_STEP_DOWN`, `CARRIED_DOWN`, `NO_SALES`; `FLOOR` was removed in V9), comp ids used, n, window, basis grades, step-down ratio, confidence, parameter set and trace. The 11 rows computed together share a `snapshot_set_id`, which a valuation run references. Per-card σ and sales per month sit beside it in `price_stats`.
- **ParameterSet:** semantic version + JSON body; immutable once any valuation run references it. Built as versioned classpath files, not a table; a run stores the full body as jsonb.
- **ValuationRun / CardValuation:** inputs snapshot (assessment version, price snapshot ids, parameter set), the four values, confidence, eligibility, cap adjustments, trace JSON. Re-running with the same inputs must give the same output.
- **Report:** type (lender, insurer), run id, PDF key, SHA-256, issued_at.

## 6. Cross-cutting rules

- **Append-only evidence:** predictions, outcomes, stored photo objects and issued reports are never overwritten or deleted in place. Corrections are new rows. A `refuse_update()` trigger enforces this on 21 tables; the `photo` row itself is updated by the photo check, and `centering_label`, `condition_assessment` (only `is_current` changes) and `card_reading` aren't covered.
- **Reproducible reports:** every report ties to exact assessment versions, price snapshots and a parameter set version.
- **Traceability:** every value in a report can be traced back to comps (with dates and counts) and to the rule that produced it.
- **Tenancy:** every org-owned row carries `org_id`. Queries are scoped by the org checks in the controllers, services and `CardItems`. Postgres row-level security as a second line of defense was planned and **not built**: tenancy is enforced in the app only. Admin is cross-org.
- **Consent:** photos may feed model training only when the uploading org's consent allows it. As built, consent is a versioned `consent_record` (user and org), and there is no flag on the photo or in exports, so any training export has to be filtered through `consent_record`. (Planned: a flag carried on the photo and exports.)
- **Money:** `BigDecimal` in Java, `numeric` in Postgres. Currency is stored only on comps and price snapshots; other money columns have none, which is fine while the product is USD only.
- **Time:** UTC everywhere; sold dates as dates.

## 7. Security

- Managed OIDC (free tier) with Spring Security as a resource server. Roles ADMIN, PARTNER, COLLECTOR. MFA required for ADMIN. ADMIN comes from the token; PARTNER and COLLECTOR come from org membership in Postgres, created by accepting an invite link (decided 2026-10-16), or, for sellers, by self-serve sign-up through a waitlist when `pokemans.signup.self-serve` is on (Zach, 2026-12-09; off until Zach's employment-IP decision). See [auth.md](auth.md#who-gets-in).
- Invite-only onboarding for partners in v1. Collectors self-register behind an allowlist until pilots end.
- Presigned upload URLs scoped to one key, short expiry, content-type and size limits. The photo bucket is private. R2 has no bucket versioning, so the app never overwrites a photo and the nightly backup copies the bucket to a second bucket it never deletes from ([hosting.md](hosting.md)). Reports are served through short-lived signed links.
- Secrets live in the host's environment config (a `.env` on the server), never in the repo.
- Nightly `pg_dump` and photo-bucket copy to R2 by our own backup container, with a restore test ([hosting.md](hosting.md)). Planned as managed-Postgres backups; not used.
- Dependency and container scanning in CI (planned; check the workflows before relying on it).

## 8. Deployment and operations

- **Local:** docker-compose with Postgres and MinIO (Chainguard's build, since MinIO left Docker Hub); seed data includes the worked-example card and a small fake collection. See [local-dev.md](local-dev.md).
- **Prod:** as built, four containers on one self-managed Hetzner VPS under Docker Compose: Caddy (TLS, and serves the built SPA), the Spring Boot backend, Postgres and a backup runner, with photos and backups in Cloudflare R2. Live at beta.rawmark.app since 2026-10-28; see [hosting.md](hosting.md). Planned here: one container serving the SPA on a managed platform with managed Postgres; revisit if the beta becomes a product. A single environment plus local in v1; add staging only when there are paying users.
- **CI/CD:** GitHub Actions running backend tests (unit, `valuation-core` golden tests, Testcontainers integration), web build and lint. Every push to `main` builds the backend, web and backup images and pushes them to GHCR tagged by commit (`.github/workflows/images.yml`). Deploys are manual: `deploy/deploy.sh [sha]` on the server pulls a commit's images, so an earlier SHA is the rollback (`docs/hosting.md`). Deploy on merge to `main` was planned and not built.
- **Observability:** built: logs from `docker compose logs`, Sentry error tracking, an outside uptime check on `/actuator/health` and a healthchecks ping from the backup job. Not built: structured JSON logs, a JobRunr dashboard and the admin health page (queue depth, failed jobs, last comp refresh).
- **Ops budget:** a target under 5 h/week after leave: no self-managed infra, alert only on failed jobs and errors.

## 9. Repo layout

```
backend/
  valuation-core/   pure Java library + golden tests
  app/              Spring Boot modular monolith
web/                React + TS + Vite SPA/PWA
analysis/           Python notebooks, calibration scripts
docs/               hld.md, ADRs
docker-compose.yml
```

## 10. Milestones (mapped to the leave checklist)

| Milestone | Weeks | Scope | Done when |
|---|---|---|---|
| M0 Skeleton | 1–2 | Repo layout, CI, docker-compose, auth wiring, `valuation-core` with full methodology math | Worked-example golden test passes; deploy pipeline green |
| M1 Intake | 3–4 | Orgs/invites, batches, collections, presigned uploads, quality checks, capture PWA | A partner can upload a batch and see pass/retake per photo |
| M2 Identify + condition | 4–6 | Catalog adapter, two pre-grade adapters, manual fallbacks, review UI, assessments, whole-card-in-frame photo check and centering measurement, contributor upload of graded examples (see below) | Controlled set has stored predictions from both providers plus reviewed distributions |
| M3 Pricing | 5–7 | Price adapter, comp ingestion job, per-grade snapshots, missing-grade rule, volatility/liquidity | Snapshots exist for the controlled set with method and comp ids |
| M4 Valuation + reports | 8–10 | Valuation runs, portfolio caps, grade-first list, lender and insurer PDFs | First free report delivered from real data |
| M5 Outcomes + calibration | 8–12 | Grader submissions, returned-grade entry/CSV, analysis views, notebooks | First calibration check run (weeks 8–14 item) |
| M6 Collector self-serve + automation | 12–16 | Collector registration, notifications, automated refreshes, admin health page | System runs on about 5 h/week |

**M2 carry-over from M1 testing (2026-10-16):** photo quality checks only covered resolution, blur, glare and duplicates, so a sharp photo of half a card passed. Now built:
- **Finding the card:** the card is found with OpenCV (`org.openpnp:opencv`, `CardDetector`) on an 800 px copy, using edges per colour channel plus saturation after a median blur. Gray-only edges lose a blue border on a dark cloth and pick up fabric texture.
- **What counts as a whole card:** the largest convex quadrilateral with a card's aspect ratio (63 × 88 mm, 0.716 ± 0.05) that doesn't touch the frame edge, with a clear margin of 6% of the card's size on every side. The margin also rejects a card cut off just past its border, whose inner border would otherwise pass for a whole card.
- **Retake reasons:** `CARD_NOT_FOUND` covers no card, cut off and too close to the edge in one message. `CARD_TOO_SMALL` fires below 25% frame coverage when the card is also under 1000 px wide (the crop's width).
- **Lots and close-ups:** lots and DETAIL close-ups skip the card checks.
- **Card crop:** a perspective-corrected crop (1000 px wide) is stored next to the original as `<key>.card.jpg`, with the corners and measurements on the photo row (V3).
- **Blur:** blur and glare are measured on the card crop, not the whole frame. On the first real photos, a sharp card crop scored about 370. The same photo scored 75 with a slight blur and 17 when clearly soft. The threshold is 50. The whole-frame score is still stored and is used only when no card is found.
- **Colour segmentation first (fixed after M2 testing):** the card is first found as the region whose colour differs from the background. The background colour is the median of a strip around the photo's edge, and the threshold is set from how much the background varies. The edge pass is only a fallback. Edges alone failed on real photos: a sparkly holo border, a navy back on black cloth, and a cloth fold joined to the card's edge. If the coloured region runs off the photo, the card is reported as not whole, even when an inner box inside it looks like a card. All 8 real photos so far get the right result: 3 pass and 5 are rejected.
- **Checked on real photos:** the four M1 test photos (half card, cut-off top, blurry with no card, one good back) all get the right result. `RealPhotoCalibrationTest` reruns this against any local folder of photos (`POKEMANS_REAL_PHOTOS`). Real photos are kept out of the repo.
- **Centering is measured by us (since 2026-10-28, off unless `CENTERING_ENABLED` is set).** The first attempt, refining corners to sub-pixel accuracy on the card detector's outline, wasn't reliable on real backgrounds. `CenteringMeasurer` instead refits each edge on a straightened copy and finds the border's inner edge at full resolution. It runs as one more provider, caps the system distribution and is never averaged in. See [pregrade-providers.md](pregrade-providers.md). It still needs validating against the controlled PSA set.

**M2 status (2026-10-16): built.** The pieces still open are listed below. All are needed before the "done when" is met:
- **Pre-grading providers:** CardGrade.io is the one provider, checked against its API and a live grading (PR #118). Its written confirmation is still pending; Zach went ahead on 2026-11-10. Ximilar was removed on 2026-11-10 because its grades were too inaccurate: its stored predictions stay as calibration data but never build a distribution, and a system assessment that took one in holds the card until it is asked again. With one provider, a system distribution tops out at confidence B. When CardGrade is off or out of credits, the reviewer enters the distribution by hand.
- **Identification:** automatic recognition is built and off by default. A `CardReader` port (Claude vision, `ClaudeCardReader`) reads name, number, set size, language, finish and the copyright year from the front crop. `SuggestionMatcher` ranks TCGdex candidates, mostly on number plus set size. Up to three are stored as `SUGGESTED` identifications with a confidence, and the reviewer confirms one. Readings are queued and retried like provider predictions (`card_reading`, V7). CardGrade.io's and Ximilar's identification outputs could be added as further readers. Front crops of partners' cards go to Anthropic's API; partner data-sharing terms should say so.
- **Collector's pick (V35), photo-first since V37 (2026-11-15):** "Add card" creates a card with no name (shown as "New card") and goes straight to its front and back photos. Once both pass, the card page asks "Is this your card?" with the reader's suggestion (catalog image, name, set, number) and up to two close alternatives, polling while the reading is pending. The collector confirms with one tap, and edition, finish or stamp are asked only where the catalog lists more than one, with "Not sure" allowed. When the reader can't help (off, slow, failed, no match) or the collector says "Not my card", the TCGdex search (`GET /api/catalog/search`, any signed-in user, rate-limited, at most 10 rows) takes over, prefilled with the name and number the reader saw; describing the card in words is the last resort. `IdentifyPolicy` is the one place that decides which (`GET /api/orgs/{o}/cards/{c}/identify`). The answer is stored in the append-only `card_identity_proposal` table with its source (SUGGESTION, SEARCH or DESCRIBED), linked to the reading and suggestion it answered, and names the card. It is only a proposal: pricing, flags and offers still wait for the admin's `CONFIRMED` identification, and the reviewer sees the proposal and its source next to the reader's suggestions, with a "Start from their pick" button. After the answer, `GET /api/catalog/price-hint` says early if the price table puts every grade under the $25 minimum; it never refuses. Lots are still described when added.
- **Authenticity flags and custody (built 2026-10-18, V12):** the `provenance` module. Both tables are append-only, and the latest row counts. The review page has a panel for both. The capture page lets partners and collectors record custody.
  - **Findings:** an admin records VERIFIED_AUTHENTIC, SUSPECTED_COUNTERFEIT or COUNTERFEIT, with the method (in-hand inspection, grader slab, third-party authentication, photo review), a note, and the card's photos it was based on (any number, `authenticity_verification_photo`). A photo review has to name its photos, and all of them must be the card's passing photos. Each finding is stored against the catalog card the card was identified as at the time.
  - **Lifecycle:** a card is unresolved, so it has zero collateral value, in three cases:
    - it isn't identified;
    - it is in a risk category with no verification;
    - its latest finding is a doubt.

    A finding, whether a verification or a doubt, counts only for the identity it was made against, from when the card got that identity. Re-identifying the card as a different catalog card, even briefly, starts again from the new identity's risk category (Zach, 2026-10-18).
  - **Risk tiers (decided 2026-10-18):**
    - **High risk:** vintage holos and 1st Editions, and Japanese promos. They are the most faked and the hardest to judge from photos, so only an in-hand inspection, a grader's slab or a third-party authentication verifies them.
    - **Recent chase cards:** lower risk. A photo review can verify them too, if the photos it names include a passing close-up (DETAIL).
    - **Every card gets both gates (Zach, 2026-10-18):** this covers every card at or above the $25 minimum and unidentified cards, which count as unresolved. Bulk lots aren't really supported.
    - **Any risk:** every method can record a doubt.
  - **Custody:** holder type and name, location, held since, and whether it was checked (in person, vault statement, grader receipt, video call) and by whom.
    - **Who records it:** members of the card's org record custody, always unverified. Only an admin records a check.
    - **When it counts:** custody is verified only while the latest record was checked within the last 90 days (`pokemans.provenance.custody-check-valid-for`). After that it is LAPSED and gets no advance until checked again. A move to a new holder needs a new check.
    - **No record:** a card with no custody record has no verified custody.
- **Cert checks:** they are manual. An automated PSA cert lookup waits on a review of its API terms.
- **Contributor terms:** the text in `Consents` is a plain-language draft for Zach to review, not reviewed legal wording.
- **System distribution parameters:** spread, confidence penalties and the holo shift are starting values in `pokemans.condition`. Each assessment stores the values it was built with, so they can be tuned against returned grades in M5.

**M2 contributor upload (2026-10-16):** "guess the grade" posts (Reddit and forums) pair raw photos with the returned grade, which makes them labelled examples. Scraping them is out: Reddit's Data API terms bar AI training without the posters' permission and require a separate agreement for commercial use, and the photos belong to the posters. Instead, Zach contacts posters by hand and offers a free collection report. Contributors use a consent-first upload, built on M1 intake:
- **Who and where:** a `CONTRIBUTOR` org type, reached by invite like the others.
- **Each submission:** raw front and back photos run through the same quality checks, plus the grader and cert number.
- **Consent:** a required checkbox, stored as a versioned consent record (text version, timestamp, user). It covers storing the photos and grade and using them to train and evaluate our models.
- **Cert check:** the cert number is checked against the grader's public cert lookup (PSA first). The submission is held until the card and grade match. The cert lookup's API terms need the same review as the pre-graders' (`docs/pregrade-providers.md`).
- **Storage:** results become outcomes with source `CONTRIBUTOR`, kept apart from partner submissions so selection bias (people post surprises) can be measured, not mixed in. Photo capture conditions vary, so these are tagged and down-weighted until compared against the capture standard.

Posts are only read by hand to find people to ask. They are never stored.

**M3 status (2026-10-16): skeleton built, on fixture data only.** No price source is licensed yet ([price-data-sources.md](price-data-sources.md)), so nothing calls a real price API.
- **Module:** `pricing`, with a `PriceSource` port for sold comps. Sales can't be built without a sold date, and there is no listing type for an asking price. The only adapter is a test fixture.
- **Schema (V8):** append-only `sold_comp` with provenance (source, licence, retrieval time, raw record, ingest run), `comp_ingest_run`, `price_snapshot` and `price_stats`.
- **Rules:** all step 3 math stays in `valuation-core`. `GradePricer` now also records each grade's window, sales before trimming, basis grades and confidence. New: `StepDownRatios` (era table) and `Volatility.fromComps` (σ from 30-day buckets).
- **Job:** `PricingRefresh` ingests from every `PriceSource` bean for the identified cards, then snapshots. It runs nightly only with `PRICING_INGESTION_ENABLED=true`. It uses `@Scheduled`, like the other modules, not JobRunr.
- **Decisions (2026-10-17, V9):**
  - **Graders priced separately.** Each grading company's sales price that company's grades, with its own era ratio tables, and are never pooled or converted. `Prices.latest(card, company)` and `latestByCompany(card)`.
  - **No bulk floor.** U with no damaged or altered sales is $0 (`NO_SALES`), and a card with no graded sales is left unpriced. Low-value cards are kept out by the $25 FMV eligibility minimum instead.
  - **The card's own ladder:** with no era step-down ratio yet, grades below the lowest sale step down by the card's steepest per-grade ratio, if it sold in at least 2 grades at least 2 apart (`CARD_STEP_DOWN`, V10).
  - **Grade 1 stands alone:** PSA 1 sales price grade 1 only, never other grades. In `CardValuator`, the stressed FMV caps each grade at the grade above it.
  - **σ** comes from graded sales only (raw never), pooled across graders and grades. The sales rate is per card.
  - **Append-only tables** (`sold_comp`, `price_snapshot`, `price_stats`) refuse updates with a database trigger. Deletes stay possible for licence purges.
- **Manual comp entry (2026-10-17):** the pilot route. `PricingController` under `/api/admin/catalog-cards/{id}`: `POST comps`, `GET prices`, `POST prices/refresh`. The review page shows the panel once the card is identified.
- **Not built yet:** a licensed adapter, excluding a mistaken comp, the comps browser, and stored step-down ratio tables. Snapshots are gross: grading costs are netted in the valuation run (M4). Details and open questions are in [m3-progress.md](m3-progress.md).

**M4 status (2026-10-18): built, on fixture and hand-entered data. Paused 2026-10-19:** the lender and insurer APIs and screens are off unless `pokemans.collateral.enabled` / `VITE_COLLATERAL_ENABLED` is set, while Zach's outside interest is cleared with his employer. Work moves to instant offers. Details and what's left are in [m4-progress.md](m4-progress.md).
- **Modules:**
  - `valuation` snapshots a collection's inputs into a run, values it with `valuation-core`, and stores the inputs, results and trace (V13, append-only). Its published API is `Valuations`.
  - `reporting` renders lender and insurer PDFs from a stored run. Thymeleaf fills XHTML templates and OpenHTMLtoPDF lays them out, in the JVM, with bundled Noto Sans fonts. The PDFs are stored once under `reports/` in the private photo bucket, with their SHA-256.
  - New published APIs feed them: `condition.Assessments` (current assessment), `outcomes.Outcomes` (verified returned grades) and `CardItems.requireCollection` / `inCollection`.
- **Reproducible:** each card's stored inputs (identity, assessment version and distribution, the gross price table, σ, sales rate, copies, provenance states, photos) plus the run's parameter-set body and grading cost are enough to value it again. `GET /api/admin/valuation-runs/{id}/replay` does that and lists any difference. The inputs are hashed onto the run.
- **Decisions (Zach, 2026-10-18):**
  - raw cards on PSA tables only;
  - grading cost per run ($25 / $5 / $2 / 2% by default);
  - fallback σ 20% with one confidence level off (parameter set 1.1.0);
  - concentration caps measured against the eligible FLV before caps, at every collection size (2026-10-19);
  - grade-first lift counts C once;
  - verified slabs valued as graded;
  - the insurer report covers every priced card, with doubted ones at $0;
  - only the admin issues reports and org members download them.
- **UI:** the collection page lists issued reports for members. Admins get a valuation page (start a run with the grading cost, list runs) and a run page (figures, per-card trace, exclusions, grade-first, report issuing).

**Instant offers (2026-10-19): built on fixture data.** While the lender and insurer side is paused, the same valuation engine prices instant offers for collectors selling raw cards to buyer orgs (shops, dealers). It adds:
- a `BUYER` org type with versioned buyer terms;
- the `offers` module (`card_offer`, `sale_listing`, `listing_event`, V14, append-only);
- `OfferLadder` in valuation-core;
- the offer track record: views `v_offer_outcomes` and `v_offer_grade_calibration` (V15) and an admin page, so realized sales can later back the lender and insurer pitch.

Since 2026-10-19 the offer is one firm price. Accepting buys a prepaid, insured label (EasyPost, behind a `ShippingProvider` port), and the buyer records the arrival or a return (V16: `ship_address`, `shipping_label`). Since 2026-11-01 what happens after the sale is more `listing_event` rows, recording what each side says, and `ship_address` holds the seller's payment handle (V20). Details in [offers.md](offers.md).

## 11. Risks and open decisions

| Item | Notes |
|---|---|
| Employment agreement / IP | Zach is proceeding without clearance and believes it only matters if he charges. Invention-assignment clauses often cover inventions related to the employer's business regardless of monetization, and lending tech is adjacent. Personal accounts and devices only. Revisit before charging, publicizing, or approaching lenders. |
| Price data licensing | Which sources allow commercial use and storage. `PriceDataProvider` keeps this swappable. |
| Contributor terms wording | Draft in `identity.Consents`. Review before inviting the first contributor; a changed text needs a new version string. |
| Pre-grading API terms | Reviewed 2026-10-16 in `docs/pregrade-providers.md`. Plan: CardGrade.io (opted out of training); Ximilar was removed on 2026-11-10 as too inaccurate. CardGrader.AI is out: its terms ban storing results and training on them. Get storage, training and lender-report rights confirmed in writing before production data. |
| Lender error tolerance | Drives confidence thresholds and α ranges; ask during pilots. |
| Custody | Whether to partner with an existing vault. Out of v1; CustodyRecord is manual. |
| Native capture | Revisit if photo rejection data shows phone capture is the bottleneck, or if borrowers become the main channel (React Native + Expo, capture only). |
| Lender pitch drift | The pitch still says three values; the methodology has four (RV added). Update before sending. |
