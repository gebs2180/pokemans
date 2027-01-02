package com.pokemans.app.identity;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Self-serve seller sign-up through a waitlist (Zach, 2026-12-09). Behind {@code pokemans.signup.self-serve}, off by
 * default; with it off nobody can start, and nothing else changes.
 *
 * <p>A signed-in login with a verified email and no org opens a collector org it owns: it names it, accepts the seller
 * terms and may opt in to training. The first {@code auto-admit-per-day} of these per UTC day are admitted at once; the
 * rest wait for the admin, who admits or declines (with a reason). A waiting or declined org can't add cards or upload
 * photos. Every self-serve org's new cards also count towards one shared daily cap. Orgs made by invite have no
 * request, need none and count for neither.
 *
 * <p>Why a waitlist and not open sign-up: the admin confirms every card's identity by hand, each card costs money to
 * read, grade and price, and the abuse limits are per org, so throwaway accounts would multiply them.
 */
@Service
public class SellerSignup {

    public enum Status {
        /** The login has no org at all, so it may start. */
        NOT_STARTED,
        /** The login belongs to orgs, none of them self-serve: it came in by invite. */
        INVITED,
        /** Signed up; the admin hasn't answered. */
        WAITING,
        ADMITTED,
        /** The admin said no; the note says why. */
        DECLINED
    }

    /**
     * Where the current login stands on selling by itself.
     *
     * @param open          whether self-serve sign-up is switched on
     * @param emailVerified whether the login has a verified email, without which it can't start
     * @param terms         the seller terms it accepts to start
     * @param training      the optional training opt-in it may tick
     */
    public record State(boolean open, boolean emailVerified, Status status, UUID orgId, String orgName, Instant appliedAt,
                        Instant decidedAt, String note, Consents.Terms terms, Consents.Terms training) {
    }

    /** A request to sell, for the admin's list. {@code admitted} is null while it waits. */
    public record Request(UUID id, UUID orgId, String orgName, UUID userId, String email, int attempt, Instant appliedAt,
                          boolean trainingOptIn, Boolean admitted, boolean automatic, Instant decidedAt, String decidedBy,
                          String note) {
    }

    /** The admin answered a request to sell, published in the transaction that recorded it. Automatic admits aren't. */
    public record Decided(UUID requestId, UUID orgId, UUID userId, boolean admitted, String note, Instant at) {
    }

    // Transaction-scoped Postgres advisory locks, so two sign-ups (or two new cards) at once can't both take the last place.
    private static final long AUTO_ADMIT_LOCK = 0x5e11e75160001L;
    private static final long CARD_CAP_LOCK = 0x5e11e75160002L;

    static final String WAITLIST = "You're on the waitlist; we'll email you when you're in.";
    static final String DECLINED_MESSAGE = "We couldn't take this account on as a seller. Your home page says why.";

    private static final Comparator<Status> STANDING = Comparator.comparingInt(s -> switch (s) {
        case ADMITTED -> 0;
        case WAITING -> 1;
        case DECLINED -> 2;
        default -> 3;
    });

    private final SellerApplicationRepository applications;
    private final SellerDecisionRepository decisions;
    private final MembershipRepository memberships;
    private final OrgRepository orgs;
    private final AppUserRepository users;
    private final CurrentUser currentUser;
    private final Consents consents;
    private final SignupProperties properties;
    private final JdbcClient jdbc;
    private final ApplicationEventPublisher events;
    private final AccountLock accounts;

    SellerSignup(SellerApplicationRepository applications, SellerDecisionRepository decisions, MembershipRepository memberships,
                 OrgRepository orgs, AppUserRepository users, CurrentUser currentUser, Consents consents,
                 SignupProperties properties, JdbcClient jdbc, ApplicationEventPublisher events, AccountLock accounts) {
        this.applications = applications;
        this.decisions = decisions;
        this.memberships = memberships;
        this.orgs = orgs;
        this.users = users;
        this.currentUser = currentUser;
        this.consents = consents;
        this.properties = properties;
        this.jdbc = jdbc;
        this.events = events;
        this.accounts = accounts;
    }

    /** Whether self-serve sign-up is switched on. */
    public boolean open() {
        return properties.selfServe();
    }

    /** Where the current login stands: its best-placed self-serve org, or whether it has any org at all. */
    @Transactional(readOnly = true)
    public State state() {
        Consents.Terms terms = Consents.termsFor(OrgType.COLLECTOR).orElseThrow();
        boolean verified = currentUser.verifiedEmail().isPresent();
        List<Membership> mine = memberships.findByUserId(currentUser.id());
        Optional<State> selfServe = mine.stream()
                .flatMap(m -> applications.findFirstByOrgIdOrderByAttemptDesc(m.getOrgId()).stream())
                .map(a -> {
                    Optional<SellerDecision> d = decisions.findById(a.getId());
                    return new State(open(), verified, status(d), a.getOrgId(), orgs.findById(a.getOrgId()).map(Org::getName).orElse(null),
                            a.getCreatedAt(), d.map(SellerDecision::getDecidedAt).orElse(null), d.map(SellerDecision::getNote).orElse(null),
                            terms, Consents.training());
                })
                .min(Comparator.comparing(State::status, STANDING));
        return selfServe.orElseGet(() -> new State(open(), verified, mine.isEmpty() ? Status.NOT_STARTED : Status.INVITED,
                null, null, null, null, null, terms, Consents.training()));
    }

    /** WAITING, ADMITTED or DECLINED for a self-serve org; empty for one made by invite. No access check. */
    @Transactional(readOnly = true)
    public Optional<Status> standing(UUID orgId) {
        return applications.findFirstByOrgIdOrderByAttemptDesc(orgId).map(a -> status(decisions.findById(a.getId())));
    }

    private static Status status(Optional<SellerDecision> d) {
        return d.map(x -> x.isAdmitted() ? Status.ADMITTED : Status.DECLINED).orElse(Status.WAITING);
    }

    /** 403 while a self-serve org waits for the admin, or after a decline. Invited orgs and the admin pass. */
    @Transactional(readOnly = true)
    public void requireAdmitted(UUID orgId) {
        if (currentUser.isAdmin()) {
            return;
        }
        standing(orgId).ifPresent(SellerSignup::refuseUnlessAdmitted);
    }

    private static void refuseUnlessAdmitted(Status s) {
        switch (s) {
            case ADMITTED -> {
            }
            case DECLINED -> throw new ResponseStatusException(HttpStatus.FORBIDDEN, DECLINED_MESSAGE);
            default -> throw new ResponseStatusException(HttpStatus.FORBIDDEN, WAITLIST);
        }
    }

    /**
     * Before a new card in the org: {@link #requireAdmitted}, then, for a self-serve org, the shared daily cap. Holds a
     * lock to the end of the caller's transaction, so call it in the transaction that saves the card.
     */
    @Transactional
    public void beforeNewCard(UUID orgId) {
        if (currentUser.isAdmin()) {
            return;
        }
        Optional<Status> standing = standing(orgId);
        if (standing.isEmpty()) {
            return;
        }
        refuseUnlessAdmitted(standing.get());
        lock(CARD_CAP_LOCK);
        long today = jdbc.sql("""
                        select count(*) from card_item c
                        where c.created_at >= :since and c.org_id in (select a.org_id from seller_application a)
                        """)
                .param("since", java.sql.Timestamp.from(startOfDay()))
                .query(Long.class).single();
        if (today >= properties.selfServeCardsPerDay()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "We've taken all the new cards we can check today. Try again tomorrow.");
        }
    }

    /**
     * Opens a seller account for the current login: a collector org it owns and its membership, the seller terms
     * accepted, the training opt-in if ticked, and the request; admitted at once if today's number isn't reached.
     * All in one transaction.
     */
    @Transactional
    public State start(String orgName, String termsVersion, boolean trainingOptIn, String trainingVersion) {
        if (!open()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Sign-up isn't open. Ask us for an invite link.");
        }
        if (currentUser.verifiedEmail().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Verify your email address first: open the link we emailed you, then sign out and back in.");
        }
        Consents.Terms terms = Consents.termsFor(OrgType.COLLECTOR).orElseThrow();
        if (!terms.version().equals(termsVersion)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The terms have changed; reload and read them again");
        }
        if (trainingOptIn && !Consents.training().version().equals(trainingVersion)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The training wording has changed; reload and read it again");
        }
        UUID userId = currentUser.id();
        accounts.lock(userId);
        if (!memberships.findByUserId(userId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have an account here.");
        }
        Org org = orgs.save(new Org(orgName.strip(), OrgType.COLLECTOR));
        memberships.save(new Membership(org.getId(), userId, Role.COLLECTOR));
        int attempt = applications.findFirstByUserIdOrderByAttemptDesc(userId).map(a -> a.getAttempt() + 1).orElse(1);
        SellerApplication application;
        try {
            application = applications.saveAndFlush(new SellerApplication(org.getId(), userId, attempt));
        } catch (DataIntegrityViolationException e) {
            // The same login asking twice at once: the second one loses, and nothing of it is kept.
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You've already signed up.");
        }
        consents.accept(org.getId(), termsVersion);
        if (trainingOptIn) {
            consents.optInToTraining(org.getId(), trainingVersion);
        }
        // Someone let go and asking again always waits for the admin.
        if (attempt == 1) {
            lock(AUTO_ADMIT_LOCK);
            if (decisions.countByAutomaticTrueAndDecidedAtGreaterThanEqual(startOfDay()) < properties.autoAdmitPerDay()) {
                decisions.saveAndFlush(SellerDecision.automatic(application.getId()));
            }
        }
        return state();
    }

    /** The admin's list: requests waiting, oldest first, then the last ones answered. Admin-only by path. */
    @Transactional(readOnly = true)
    public List<Request> requests() {
        return Stream.concat(applications.findUndecided().stream(), applications.findRecentlyDecided().stream())
                .map(this::request)
                .toList();
    }

    /** Admits or declines one request. A decline needs the reason the person will see. Answering twice is a 409. */
    @Transactional
    public Request decide(UUID requestId, boolean admitted, String note) {
        SellerApplication a = applications.findById(requestId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found"));
        String reason = note == null || note.isBlank() ? null : note.strip();
        if (!admitted && reason == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Say why, so they know.");
        }
        if (decisions.existsById(requestId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This request has already been answered.");
        }
        try {
            decisions.saveAndFlush(SellerDecision.byAdmin(requestId, admitted, currentUser.id(), reason));
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This request has already been answered.");
        }
        events.publishEvent(new Decided(requestId, a.getOrgId(), a.getUserId(), admitted, reason, Instant.now()));
        return request(a);
    }

    /** Admits several at once, all or none: one already answered or not found refuses the lot. */
    @Transactional
    public List<Request> admitAll(List<UUID> requestIds) {
        return requestIds.stream().distinct().map(id -> decide(id, true, null)).toList();
    }

    private Request request(SellerApplication a) {
        Optional<SellerDecision> d = decisions.findById(a.getId());
        return new Request(a.getId(), a.getOrgId(), orgs.findById(a.getOrgId()).map(Org::getName).orElse(null), a.getUserId(),
                users.findById(a.getUserId()).map(AppUser::getEmail).orElse(null), a.getAttempt(), a.getCreatedAt(),
                consents.optedInToTraining(a.getOrgId(), a.getUserId()),
                d.map(SellerDecision::isAdmitted).orElse(null), d.map(SellerDecision::isAutomatic).orElse(false),
                d.map(SellerDecision::getDecidedAt).orElse(null),
                d.map(SellerDecision::getDecidedBy).flatMap(users::findById).map(AppUser::getEmail).orElse(null),
                d.map(SellerDecision::getNote).orElse(null));
    }

    private void lock(long key) {
        jdbc.sql("select pg_advisory_xact_lock(:key)").param("key", key).query((rs, n) -> 1).list();
    }

    private static Instant startOfDay() {
        return LocalDate.now(ZoneOffset.UTC).atStartOfDay(ZoneOffset.UTC).toInstant();
    }
}
