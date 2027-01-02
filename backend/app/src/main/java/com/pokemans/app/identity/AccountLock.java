package com.pokemans.app.identity;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * One account opening at a time per login: signing up to sell and asking to buy both take this before they look at
 * what the login already has. Without it, a double tap could find no org, let the first request commit, and then open
 * a second org as the login's next attempt, which the unique attempt number doesn't stop. A Postgres advisory lock
 * that goes with the caller's transaction, so it must be taken inside one.
 */
@Component
class AccountLock {

    private final JdbcClient jdbc;

    AccountLock(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Waits for the login's lock and holds it until the caller's transaction ends. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void lock(UUID userId) {
        jdbc.sql("select pg_advisory_xact_lock(hashtext(:key))").param("key", "account:" + userId).query((rs, n) -> 1).list();
    }
}
