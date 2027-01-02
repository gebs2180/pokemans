package com.pokemans.app.notify;

import com.pokemans.app.identity.SellerSignup;
import com.pokemans.app.notify.EmailOutbox.Template;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Emails a self-serve seller once when the admin lets them in off the waitlist or declines them (Zach, 2026-12-09). A
 * decline carries the admin's note. Automatic admits send nothing: the person sees it on the page they signed up from.
 * Queued in the transaction that recorded the answer; one per request, ever.
 */
@Component
class SellerDecisionEmails {

    private static final Logger log = LoggerFactory.getLogger(SellerDecisionEmails.class);
    private static final String FOOTER = "You're getting this because you signed up to sell on Rawmark. Emails about your own account always go out.";

    private final Notifier notifier;
    private final EmailProperties properties;

    SellerDecisionEmails(Notifier notifier, EmailProperties properties) {
        this.notifier = notifier;
        this.properties = properties;
    }

    /** Never fails the answer it's about: a missed email is logged. */
    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT, fallbackExecution = true)
    void on(SellerSignup.Decided event) {
        try {
            Instant now = Instant.now();
            notifier.queue("SELLER_DECISION:" + event.requestId(), Template.SELLER_DECISION, event.userId(), event.orgId(), null,
                    content(event), now, now);
        } catch (DataAccessException e) {
            throw e; // The answer can't commit after a database error, so say so (DealEmails).
        } catch (RuntimeException e) {
            log.error("Couldn't queue the seller decision email for request {}", event.requestId(), e);
        }
    }

    EmailContent content(SellerSignup.Decided event) {
        String home = properties.link("/");
        if (event.admitted()) {
            return EmailContent.of("You're in: start selling on Rawmark",
                    List.of("You're off the waitlist.", "Add your first card and we'll make you a firm offer on it."),
                    "Add a card", home, FOOTER);
        }
        return EmailContent.of("About selling on Rawmark",
                List.of("We couldn't take your account on as a seller.", "Why: " + event.note()),
                "Open Rawmark", home, FOOTER);
    }
}
