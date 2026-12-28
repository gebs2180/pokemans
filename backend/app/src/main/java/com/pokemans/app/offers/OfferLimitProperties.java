package com.pokemans.app.offers;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * How many offers we store for one org. The number is confirmed for the beta (Zach, 2026-12-28).
 *
 * @param perOrgPerDay offers one org may get in 24 hours, repeats on the same card included; the admin is exempt
 */
@ConfigurationProperties("pokemans.offers.limit")
record OfferLimitProperties(@DefaultValue("500") int perOrgPerDay) {
}
