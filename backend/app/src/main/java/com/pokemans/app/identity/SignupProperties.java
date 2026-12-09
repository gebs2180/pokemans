package com.pokemans.app.identity;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Self-serve seller sign-up (Zach, 2026-12-09). Off by default: turning it on waits on Zach's employment-IP decision.
 * The two numbers are defaults to confirm.
 *
 * @param selfServe          whether a signed-in login with a verified email and no org may open a seller account itself
 * @param autoAdmitPerDay    self-serve sellers let in at once per UTC day; later ones wait for the admin
 * @param selfServeCardsPerDay new cards per UTC day across every self-serve org together; invited orgs don't count
 */
@ConfigurationProperties("pokemans.signup")
public record SignupProperties(@DefaultValue("false") boolean selfServe,
                               @DefaultValue("10") int autoAdmitPerDay,
                               @DefaultValue("300") int selfServeCardsPerDay) {
}
