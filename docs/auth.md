# Auth setup

The backend is an OAuth2 resource server (HLD §7). The SPA logs in with a managed OIDC provider and calls the API with the access token as a bearer token. The backend only validates tokens and reads ADMIN from them, so any OIDC provider works. The steps below use Auth0's free tier as the example.

## What the backend expects

| Setting | Environment variable | Example |
|---|---|---|
| Issuer | `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI` | `https://pokemans.us.auth0.com/` |
| Audience (API identifier) | `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_AUDIENCES` | `https://api.pokemans.app` |
| Roles claim | `POKEMANS_SECURITY_ROLES_CLAIM` (optional) | default `https://pokemans.app/roles` |
| MFA claim | `POKEMANS_SECURITY_MFA_CLAIM` (optional) | default `https://pokemans.app/mfa` |
| Require MFA for ADMIN | `POKEMANS_SECURITY_REQUIRE_ADMIN_MFA` (optional) | default `true` |

- **ADMIN comes from the token.** The roles claim is a list of strings; only `ADMIN` (case-insensitive) is read from it.
- **PARTNER and COLLECTOR come from the database.** An admin creates an org and an invite link; whoever accepts the link while signed in becomes a member of that org with the org's role. Nothing needs to be set per user in Auth0. Users are created in the database on their first API call, keyed by the token's `sub`.
- **Self-serve sellers, through a waitlist (built, off).** See [Who gets in](#who-gets-in).
- ADMIN is granted only for an MFA login: the token's `amr` contains `mfa`, or the MFA claim is `true`. Auth0 puts `amr` only in the ID token, so the post-login Action sets the MFA claim on the access token.
- With no issuer set, the app still starts, but every bearer token is rejected (fail closed). `/actuator/health` stays public.

| Path | Who |
|---|---|
| `/actuator/health`, `/actuator/info` | anyone |
| `/api/admin/**` | ADMIN |
| `/api/orgs/{orgId}/**` | members of that org, and ADMIN (checked per request; others get 404) |
| other `/api/**` (`/api/me`, `/api/me/selling`, `/api/invites/...`) | any signed-in user |
| everything else | denied (opened for the SPA's static files when the app serves them) |

## Who gets in

A login gets nothing until it belongs to an org. There are two ways in (Zach, 2026-12-09):

- **An invite link** (always on). The admin makes the org and the link; opening it while signed in makes the member. This
  is how buyer and dealer orgs, partners and contributors come in, and how sellers do while self-serve sign-up is off.
  Invited orgs are admitted from the start: they have no waitlist row and need none, and an invited buyer org needs no
  approval to buy (unchanged).
- **Self-serve seller sign-up**, behind `pokemans.signup.self-serve` (env `SIGNUP_SELF_SERVE`, default `false`). With it
  off, nothing changes: a login with no org sees "You're not set up yet" and `POST /api/me/selling` is a 404. Turning it on
  waits on Zach's employment-IP decision: the clearance was skipped because the beta was a small closed test.

With it on, a signed-in login with **no org** and a **verified email** can start selling from the home page. "Verified"
means the access token carries the `email` claim, which the post-login Action below sets only for a verified address
(a token that also says `email_verified: false` is refused too); without one, `POST /api/me/selling` is a 403 that says
to verify first. Starting takes a seller name, the seller terms (recorded in `consent_record` like any acceptance) and
an optional, unticked opt-in to let their photos and grades train our models (its own `consent_record` row,
`training-2026-12-09`, with the text's hash and time, only when ticked). It opens a COLLECTOR org they own and their
membership in one transaction; asking twice at once opens one org (the second gets 409).

**The waitlist.** The first `pokemans.signup.auto-admit-per-day` self-serve sign-ups per UTC day (default 10) are let in at
once; later ones wait for the admin under **Admin → Seller waitlist** (`/admin/sellers`), which lists who is waiting and
who was answered lately, with email and sign-up time. The admin admits one or several at once, or declines one with a
reason; each answer emails the person once (`SELLER_DECISION`), and answering twice is a 409. A decline is final for that
account: it keeps its org, so signing up again is a 409, and the page says to write to us. (Only if the admin ends
its membership can the login sign up again, and then it always waits for the admin.) A declined seller can't ask to buy
either (403), unless the login also belongs to an org that was invited or admitted. A waiting or declined org
can't add cards or upload photos (403: "You're on the waitlist; we'll email you when you're in"), and its home page says
where it stands. Requests and answers are append-only (`seller_application`, `seller_decision`, V46), like the buyer
requests.

**A shared daily card cap.** All self-serve orgs together add at most `pokemans.signup.self-serve-cards-per-day` new
cards per UTC day (default 300); past it, adding a card is a 429 that says to try again tomorrow. Invited orgs are exempt
and don't count. The cap exists because the per-org abuse limits (50 photos a card, 200 a day, 2 photo checks at once)
multiply with throwaway accounts, every card costs a card-reader call, pre-grades and price pulls, and the admin still
confirms each card's identity by hand.

The 10 a day, the 300 cards a day and the training opt-in's wording are **defaults to confirm**.

`GET /api/me` returns the caller's subject, issuer, roles (ADMIN plus membership roles), org memberships, the raw roles claim and whether the token shows MFA. The web app displays these after login, which is the quickest way to check the wiring.

## Auth0 setup (free tier)

1. Create a tenant. Its domain gives the issuer: `https://<tenant>.<region>.auth0.com/`, trailing slash included.
2. **Applications → APIs → Create API.** The identifier is the audience, e.g. `https://api.pokemans.app` (it can't be changed later). Use RS256.
3. **Applications → Create Application → Single Page Application** (React) for the web app. Allowed Callback URLs, Allowed Logout URLs and Allowed Web Origins: `http://localhost:5173`.
4. **Applications → APIs → (your API) → Application Access:** authorize the SPA for user access. Newer tenants block apps from APIs by default ("Client … is not authorized to access resource server").
5. **User Management → Roles:** create `ADMIN` and assign it to admin users. Partners and collectors join through invite links instead.
6. **Actions → Library → Build from scratch** (trigger Login / Post Login), deploy it, then add it to **Actions → Triggers → post-login** and click Apply. It must be the only action that sets these claims:
   ```js
   exports.onExecutePostLogin = async (event, api) => {
     const roles = event.authorization?.roles ?? [];
     api.accessToken.setCustomClaim('https://pokemans.app/roles', roles);
     // The two sides of a deal reach each other by this email. Verified only: it's shown to strangers.
     if (event.user.email && event.user.email_verified) {
       api.accessToken.setCustomClaim('email', event.user.email);
     }

     if (roles.includes('ADMIN')) {
       // Admins must pass MFA on every login; no token is issued unless they do.
       api.multifactor.enable('any', { allowRememberBrowser: false });
       api.accessToken.setCustomClaim('https://pokemans.app/mfa', true);
     } else {
       const mfa = (event.authentication?.methods ?? []).some((m) => m.name === 'mfa');
       api.accessToken.setCustomClaim('https://pokemans.app/mfa', mfa);
     }
   };
   ```
   Why the Action requires MFA itself: post-login Actions run *before* a policy-triggered MFA prompt, so checking `event.authentication.methods` alone misses the MFA done in the same login. Auth0 also puts `amr` only in the ID token, not the access token.
7. **Security → Multi-factor Auth:** enable One-time Password (the Action needs at least one factor turned on).

8. Run the backend with the issuer and audience set:
   ```powershell
   $env:SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI = "https://<tenant>.<region>.auth0.com/"
   $env:SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_AUDIENCES = "https://api.pokemans.app"
   .\gradlew.bat :app:bootRun
   ```

Changes to Actions can take a minute to take effect. Log out and back in to get a fresh token.

## Web app

The SPA uses `@auth0/auth0-react`. Copy `web/.env.example` to `web/.env.local` and set the tenant domain, the SPA application's client ID and the API audience (none of these are secrets). After login it calls `/api/me` and shows the roles the backend sees.

Logins survive a page reload through rotating refresh tokens cached in `localStorage`. That needs two Auth0 settings:
- **Applications → APIs → (your API) → Settings → Access Settings:** turn on **Allow Offline Access**.
- **Applications → (the SPA) → Settings → Refresh Token Rotation:** turn on **Allow Refresh Token Rotation**.

`localStorage` is readable by any script on the page, so this relies on rotation, short token lifetimes and keeping third-party scripts off the app.
