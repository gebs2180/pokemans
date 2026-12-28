package com.pokemans.app.intake;

import com.pokemans.app.identity.CurrentUser;
import java.util.UUID;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** How many collections one org may have ({@code pokemans.intake.max-collections-per-org}). */
@Component
@EnableConfigurationProperties(IntakeProperties.class)
class CollectionLimit {

    private final CardCollectionRepository collections;
    private final IntakeProperties properties;
    private final CurrentUser currentUser;
    private final JdbcClient jdbc;

    CollectionLimit(CardCollectionRepository collections, IntakeProperties properties, CurrentUser currentUser, JdbcClient jdbc) {
        this.collections = collections;
        this.properties = properties;
        this.currentUser = currentUser;
        this.jdbc = jdbc;
    }

    /**
     * 429 when the org is at its limit. Holds the org's advisory lock to the end of the caller's transaction, which
     * must be the one that saves the collection, so requests at once can't share the last place.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void beforeNewCollection(UUID orgId) {
        if (currentUser.isAdmin()) {
            return;
        }
        jdbc.sql("select pg_advisory_xact_lock(hashtext(:key))").param("key", "collections:" + orgId).query((rs, n) -> 1).list();
        if (collections.countByOrgId(orgId) >= properties.maxCollectionsPerOrg()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You've reached the limit of " + properties.maxCollectionsPerOrg() + " collections. Message us if you need more.");
        }
    }
}
