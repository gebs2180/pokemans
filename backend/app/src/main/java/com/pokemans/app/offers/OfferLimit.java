package com.pokemans.app.offers;

import com.pokemans.app.identity.CurrentUser;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** How many offers one org may get in a day ({@code pokemans.offers.limit.per-org-per-day}): each one is stored for good. */
@Component
@EnableConfigurationProperties(OfferLimitProperties.class)
class OfferLimit {

    private final OfferLimitProperties properties;
    private final CurrentUser currentUser;
    private final JdbcClient jdbc;

    OfferLimit(OfferLimitProperties properties, CurrentUser currentUser, JdbcClient jdbc) {
        this.properties = properties;
        this.currentUser = currentUser;
        this.jdbc = jdbc;
    }

    /**
     * 429 when the org has had its day's offers. Holds the org's advisory lock to the end of the caller's transaction,
     * which must be the one that saves the offer, so requests at once can't share the last place.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void beforeNewOffer(UUID orgId) {
        if (currentUser.isAdmin()) {
            return;
        }
        jdbc.sql("select pg_advisory_xact_lock(hashtext(:key))").param("key", "offers:" + orgId).query((rs, n) -> 1).list();
        long lastDay = jdbc.sql("select count(*) from card_offer where org_id = :org and created_at > :since")
                .param("org", orgId)
                .param("since", Timestamp.from(Instant.now().minus(Duration.ofDays(1))))
                .query(Long.class).single();
        if (lastDay >= properties.perOrgPerDay()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You've reached the limit of " + properties.perOrgPerDay() + " offers in a day. Try again tomorrow.");
        }
    }
}
