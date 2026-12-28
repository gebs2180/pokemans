package com.pokemans.app.intake;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Limits on what one org can add. The number is confirmed for the beta (Zach, 2026-12-28).
 *
 * @param maxCollectionsPerOrg collections one org may have, far above what a person keeps; the admin is exempt
 */
@ConfigurationProperties("pokemans.intake")
record IntakeProperties(@DefaultValue("200") int maxCollectionsPerOrg) {
}
