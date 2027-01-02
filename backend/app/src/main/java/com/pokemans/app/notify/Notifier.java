package com.pokemans.app.notify;

import com.pokemans.app.identity.Directory;
import com.pokemans.app.notify.EmailOutbox.Status;
import com.pokemans.app.notify.EmailOutbox.Template;
import java.sql.SQLException;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Queues an email to a user, in the caller's transaction. The address is the user's login email as last synced from
 * Auth0. Every email is stored: one to a user with no email on file, or while sending is off, is stored as skipped
 * with that reason.
 *
 * <p>An email the database refuses is logged and left out, and never takes the caller's work with it: the insert is
 * behind a savepoint. Without one, a refused insert leaves the transaction unable to commit, and Postgres then rolls the
 * caller's step back without an error: a seller's "I've shipped it" answered 200 and recorded nothing.
 */
@Component
class Notifier {

    static final String NO_EMAIL = "no email on file";
    static final String SENDING_OFF = "sending is off";

    private static final Logger log = LoggerFactory.getLogger(Notifier.class);

    private final EmailOutbox outbox;
    private final Directory directory;
    private final EmailProperties properties;
    private final JdbcTemplate jdbc;

    Notifier(EmailOutbox outbox, Directory directory, EmailProperties properties, JdbcTemplate jdbc) {
        this.outbox = outbox;
        this.directory = directory;
        this.properties = properties;
        this.jdbc = jdbc;
    }

    /** Returns whether it was queued; false if this dedupe key already was, or the database refused it. */
    boolean queue(String dedupeKey, Template template, UUID userId, UUID orgId, UUID listingId, EmailContent content, Instant sendAt,
                  Instant now) {
        String email = userId == null ? null : blankToNull(directory.email(userId));
        Status status = Status.PENDING;
        String reason = null;
        if (email == null) {
            status = Status.SKIPPED;
            reason = NO_EMAIL;
        } else if (!properties.enabled()) {
            status = Status.SKIPPED;
            reason = SENDING_OFF;
        }
        boolean queued = insert(new EmailOutbox.New(dedupeKey, template, userId, email, orgId, listingId, content, status, reason,
                sendAt, now));
        if (queued) {
            // The key names the template and ids only: no address, no content.
            log.info("Email {} {}{}", dedupeKey, status, reason == null ? "" : " (" + reason + ")");
        }
        return queued;
    }

    private boolean insert(EmailOutbox.New email) {
        // In SQL: Spring's nested transactions aren't supported with Hibernate. The sweeps call this outside a transaction,
        // where a refused insert undoes nothing else.
        boolean inTransaction = TransactionSynchronizationManager.isActualTransactionActive();
        if (inTransaction) {
            jdbc.execute("savepoint email");
        }
        try {
            boolean queued = outbox.queue(email);
            if (inTransaction) {
                jdbc.execute("release savepoint email");
            }
            return queued;
        } catch (DataAccessException e) {
            if (inTransaction) {
                jdbc.execute("rollback to savepoint email");
            }
            // Not the exception itself: Postgres quotes the refused row, the address included, and ERROR lines go to Sentry.
            log.error("Couldn't queue the email {}: {}{}", email.dedupeKey(), e.getClass().getSimpleName(),
                    e.getMostSpecificCause() instanceof SQLException sql ? " " + sql.getSQLState() : "");
            return false;
        }
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
