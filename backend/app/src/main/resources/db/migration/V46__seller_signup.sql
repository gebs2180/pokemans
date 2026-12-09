-- Self-serve seller sign-up through a waitlist (Zach, 2026-12-09), behind pokemans.signup.self-serve, off by default.
-- A signed-in login with a verified email and no org opens a collector org of its own. The first few a day are let in
-- at once; the rest wait for the admin. Orgs made by invite have no application and need none: they count as admitted.

-- Each time someone asks to sell. The unique attempt per user is what stops a double click opening two orgs.
create table seller_application (
    id         uuid primary key,
    org_id     uuid        not null references org (id),
    user_id    uuid        not null references app_user (id),
    attempt    int         not null check (attempt >= 1),
    created_at timestamptz not null,
    unique (user_id, attempt)
);
create index seller_application_org_idx on seller_application (org_id, created_at);

-- The answer: at most one per application, never changed. An automatic admit (within the day's number) has no admin
-- behind it; every other answer does. A decline carries the reason the person sees.
create table seller_decision (
    application_id uuid primary key references seller_application (id),
    admitted       boolean     not null,
    automatic      boolean     not null,
    decided_by     uuid references app_user (id),
    decided_at     timestamptz not null,
    note           text,
    check (automatic = (decided_by is null)),
    check (not automatic or admitted),
    check (admitted or (note is not null and length(btrim(note)) > 0))
);
-- The day's automatic admits are counted on every sign-up.
create index seller_decision_automatic_idx on seller_decision (decided_at) where automatic;

-- The daily card cap counts each self-serve org's cards made since midnight UTC.
create index card_item_org_created_idx on card_item (org_id, created_at);

-- refuse_update() is from V9. Deletes stay possible, for data-deletion requests (deploy/forget-org.sql).
create trigger seller_application_append_only before update on seller_application
    for each row execute function refuse_update();
create trigger seller_decision_append_only before update on seller_decision
    for each row execute function refuse_update();
