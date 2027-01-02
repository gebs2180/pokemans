package com.pokemans.app.notify;

import com.pokemans.app.notify.EmailOutbox.Template;
import com.pokemans.app.offers.DealStepRecorded;
import com.pokemans.app.offers.Deals;
import com.pokemans.app.offers.Deals.Cancelled;
import com.pokemans.app.offers.Deals.Deal;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Emails each side of a sale as it moves: the seller when the label is ready (or that the card sold, if the label is
 * late), when the card arrives, when the buyer says they paid and when it's sent back; the buyer when the card ships,
 * when payment is due, and once more two days before the deadline; both when we close something one of them raised and
 * when we cancel the deal. Queued just before the step commits, in its transaction, so an email exists exactly when its step does; the worker sends it after commit.
 */
@Component
class DealEmails {

    /** How long before the payment deadline the reminder goes. */
    static final Duration REMIND_BEFORE = Duration.ofDays(2);

    /** How long the label gets before the seller is told the card sold without one. */
    static final Duration LABEL_GRACE = Duration.ofMinutes(2);

    private static final Logger log = LoggerFactory.getLogger(DealEmails.class);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE, MMMM d", Locale.US).withZone(ZoneOffset.UTC);
    private static final String DEAL_FOOTER = "You're getting this because you're part of this sale on Rawmark. Emails about your own sales always go out.";

    /** Rawmark never holds the money, so an undone deal moves none of it back. */
    private static final String PAID_ALREADY = "A payment was already recorded on this deal. It went straight from the buyer to the seller, so "
            + "nothing is sent back automatically. Contact us and we'll help sort it out.";

    private final Deals deals;
    private final Notifier notifier;
    private final EmailOutbox outbox;
    private final EmailProperties properties;

    DealEmails(Deals deals, Notifier notifier, EmailOutbox outbox, EmailProperties properties) {
        this.deals = deals;
        this.notifier = notifier;
        this.outbox = outbox;
        this.properties = properties;
    }

    /**
     * A missed email is logged and the sale goes on ({@link Notifier} handles one the database refuses). Any other database
     * error is thrown: the step can't commit after one, and saying so beats a 200 for something that wasn't recorded.
     */
    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT, fallbackExecution = true)
    void on(DealStepRecorded event) {
        try {
            handle(event, Instant.now());
        } catch (DataAccessException e) {
            throw e;
        } catch (RuntimeException e) {
            log.error("Couldn't queue the email for {} on listing {}", event.step(), event.listingId(), e);
        }
    }

    void handle(DealStepRecorded event, Instant now) {
        switch (event.step()) {
            case TAKEN -> deals.deal(event.listingId()).ifPresent(d -> taken(d, now));
            case LABELLED -> {
                // If that email is refused, "sold, label not ready yet" still goes: it links to the page the label is on.
                if (deals.deal(event.listingId()).map(d -> labelled(d, now)).orElse(true)) {
                    cancelPending(event, Template.SALE_TAKEN, "The label was bought", now);
                }
            }
            case SHIPPED -> {
                cancelToShip(event, "The seller shipped it", now);
                deals.deal(event.listingId()).ifPresent(d -> shipped(d, now));
            }
            case ARRIVED -> {
                cancelToShip(event, "The card arrived", now);
                cancelPending(event, Template.CARD_SHIPPED, "The card arrived", now);
                deals.deal(event.listingId()).ifPresent(d -> arrived(d, now));
            }
            case PAID -> {
                cancelPending(event, Template.PAYMENT_REMINDER, "The buyer recorded paying", now);
                // Once the seller has confirmed, there's nothing left to ask them.
                deals.deal(event.listingId()).filter(d -> !d.confirmed()).ifPresent(d -> paid(d, now));
            }
            case PAYMENT_CONFIRMED -> {
                cancelPending(event, Template.PAYMENT_REMINDER, "The seller confirmed payment", now);
                // It asks them to.
                cancelPending(event, Template.BUYER_PAID, "The seller confirmed payment", now);
                cancelPending(event, Template.DEAL_RESOLVED, "The seller confirmed payment", now);
            }
            case RETURNED -> {
                cancelToShip(event, "The card was returned", now);
                cancelPending(event, Template.CARD_SHIPPED, "The card was returned", now);
                cancelPending(event, Template.DEAL_RESOLVED, "The card was returned", now);
                cancelPending(event, Template.PAYMENT_REMINDER, "The card was returned", now);
                deals.deal(event.listingId()).ifPresent(d -> returned(d, now));
            }
            case RESOLVED -> {
                cancelPending(event, Template.DEAL_RESOLVED, "We decided again", now);
                deals.deal(event.listingId()).ifPresent(d -> resolved(d, event.at(), now));
            }
            case CANCELLED -> {
                cancelToShip(event, "The deal was cancelled", now);
                cancelPending(event, Template.CARD_SHIPPED, "The deal was cancelled", now);
                cancelPending(event, Template.DEAL_RESOLVED, "The deal was cancelled", now);
                cancelPending(event, Template.BUYER_PAID, "The deal was cancelled", now);
                cancelPending(event, Template.PAYMENT_REMINDER, "The deal was cancelled", now);
                deals.cancelled(event.listingId()).ifPresent(c -> cancelled(c, now));
            }
        }
    }

    /** Goes only if the label isn't bought within the grace: buying it cancels this and sends {@link #labelled} instead. */
    private void taken(Deal d, Instant now) {
        String title = d.card().title();
        EmailContent content = EmailContent.of("Sold: " + title + " for " + money(d.price()),
                List.of("A buyer took your " + title + " at " + money(d.price()) + ".",
                        "Your shipping label wasn't ready when we wrote this. Don't ship the card until the label shows on its page in "
                                + "Rawmark, so look there. We normally email you when it does, too.",
                        "The buyer pays you directly within 7 days of the card arriving as shown."),
                "See the sale", sellerLink(d), DEAL_FOOTER);
        notifier.queue(key(Template.SALE_TAKEN, d), Template.SALE_TAKEN, d.sellerUserId(), d.sellerOrgId(), d.listingId(), content,
                now.plus(LABEL_GRACE), now);
    }

    private boolean labelled(Deal d, Instant now) {
        String title = d.card().title();
        EmailContent content = EmailContent.of("Sold, label ready: " + title + " for " + money(d.price()),
                List.of("A buyer took your " + title + " at " + money(d.price()) + ".",
                        "Your prepaid, insured shipping label is on the card's page in Rawmark. Print it, pack the card in a "
                                + "toploader inside a bubble mailer, and ship it within 3 days. Then tap \"I've shipped it\" on that page, "
                                + "so the buyer can record it arriving.",
                        "The buyer pays you directly within 7 days of the card arriving as shown."),
                "Get your label", sellerLink(d), DEAL_FOOTER);
        return notifier.queue(key(Template.LABEL_READY, d), Template.LABEL_READY, d.sellerUserId(), d.sellerOrgId(), d.listingId(), content, now, now);
    }

    /** The deal waits on the buyer from here: payment is only due once they record the arrival. */
    private void shipped(Deal d, Instant now) {
        String title = d.card().title();
        notifier.queue(key(Template.CARD_SHIPPED, d), Template.CARD_SHIPPED, d.buyerUserId(), d.buyerOrgId(), d.listingId(),
                EmailContent.of("On its way: " + title,
                        List.of("The seller says your " + title + " has shipped. Its tracking number is on your deals page.",
                                "When it arrives, check it against its photos and record it in Rawmark: that it arrived as shown, or that "
                                        + "you're returning it and why.",
                                "If you haven't paid the seller yet, you have 7 days to pay " + money(d.price()) + " once you record that it arrived."),
                        "See your deals", buyerLink(d), DEAL_FOOTER),
                now, now);
    }

    private void arrived(Deal d, Instant now) {
        String title = d.card().title();
        if (!d.owed()) { // the seller already said they got paid, so nothing is due
            notifier.queue(key(Template.CARD_ARRIVED, d), Template.CARD_ARRIVED, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                    EmailContent.of("Arrived: " + title,
                            List.of("Your " + title + " arrived genuine and as shown.",
                                    "You've already said you got paid, so there's nothing more to do."),
                            "See the sale", sellerLink(d), DEAL_FOOTER),
                    now, now);
            return;
        }
        String payBy = d.payBy() == null ? "within 7 days" : "by " + DAY.format(d.payBy());
        notifier.queue(key(Template.CARD_ARRIVED, d), Template.CARD_ARRIVED, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                EmailContent.of("Arrived: " + title,
                        List.of("Your " + title + " arrived genuine and as shown.",
                                "They owe you " + money(d.price()) + ", due " + payBy + " (UTC). We'll email you when they say they've paid."),
                        "See the sale", sellerLink(d), DEAL_FOOTER),
                now, now);
        String dealsLink = buyerLink(d);
        notifier.queue(key(Template.PAYMENT_DUE, d), Template.PAYMENT_DUE, d.buyerUserId(), d.buyerOrgId(), d.listingId(),
                EmailContent.of("Payment due " + payBy + ": " + title,
                        List.of("Your " + title + " is recorded as arrived, genuine and as shown.",
                                "Pay the seller " + money(d.price()) + " " + payBy + " (UTC), then record the payment in Rawmark."),
                        "Record payment", dealsLink, DEAL_FOOTER),
                now, now);
        if (d.payBy() != null) {
            Instant remindAt = d.payBy().minus(REMIND_BEFORE);
            notifier.queue(key(Template.PAYMENT_REMINDER, d), Template.PAYMENT_REMINDER, d.buyerUserId(), d.buyerOrgId(), d.listingId(),
                    EmailContent.of("Reminder: payment due " + payBy + ": " + title,
                            List.of("You haven't recorded paying for the " + title + " yet.",
                                    "Pay the seller " + money(d.price()) + " " + payBy + " (UTC), then record the payment in Rawmark. "
                                            + "If you've already paid, record it so the seller knows."),
                            "Record payment", dealsLink, DEAL_FOOTER),
                    remindAt.isAfter(now) ? remindAt : now, now);
        }
    }

    /** The buyer's word alone, so neither the subject nor the text says the money came: only the seller can. */
    private void paid(Deal d, Instant now) {
        String title = d.card().title();
        BigDecimal amount = d.pricePaid() == null ? d.price() : d.pricePaid();
        notifier.queue(key(Template.BUYER_PAID, d), Template.BUYER_PAID, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                EmailContent.of("Buyer says they paid you: " + title,
                        List.of("The buyer says they paid you " + money(amount) + " for the " + title + ".",
                                "Once the money is in your account, confirm it on the card's page. If it isn't, say so there and we'll look into it."),
                        "Confirm payment", sellerLink(d), DEAL_FOOTER),
                now, now);
    }

    /** The reason in words, not the buyer's note: that's on the card's page. */
    private void returned(Deal d, Instant now) {
        String title = d.card().title();
        List<String> text = new ArrayList<>(List.of(
                "The buyer is sending your " + title + " back. They say " + d.returnReason() + ".",
                "The card's page has what they wrote. Record it there once the card is back with you, or tell us there if you disagree."));
        text.add(d.paid() ? PAID_ALREADY : "They don't owe you anything for it.");
        notifier.queue(key(Template.CARD_RETURNED, d), Template.CARD_RETURNED, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                EmailContent.of("Coming back: " + title, text, "See the sale", sellerLink(d), DEAL_FOOTER), now, now);
    }

    /** What we decided about a payment or a return one of them raised: until now each had to come back and look. */
    private void resolved(Deal d, Instant at, Instant now) {
        String title = d.card().title();
        String subject = "We've reviewed your deal: " + title;
        String decided = decided(d);
        // A deal can be raised and closed more than once, so each answer is an email of its own.
        String key = key(Template.DEAL_RESOLVED, d) + ":" + at.toEpochMilli();
        notifier.queue(key + ":seller", Template.DEAL_RESOLVED, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                EmailContent.of(subject, List.of("We've reviewed the sale of your " + title + ".", decided),
                        "See the sale", sellerLink(d), DEAL_FOOTER), now, now);
        notifier.queue(key + ":buyer", Template.DEAL_RESOLVED, d.buyerUserId(), d.buyerOrgId(), d.listingId(),
                EmailContent.of(subject, List.of("We've reviewed your deal for the " + title + ".", decided),
                        "See your deals", buyerLink(d), DEAL_FOOTER), now, now);
    }

    /** The line a {@link Template#DEAL_RESOLVED} email carries; the sender looks for it, so an older decision isn't sent late. */
    static String decided(Deal d) {
        return "What we decided: " + d.resolution();
    }

    private void cancelled(Cancelled c, Instant now) {
        Deal d = c.deal();
        String title = d.card().title();
        List<String> seller = new ArrayList<>(List.of("We cancelled the sale of your " + title + ". Why: " + c.reason(),
                d.shipped() ? "You've said it shipped, so contact us about getting it back."
                        : "Don't ship it, and don't use its label if you have one. If it's already on its way, contact us about getting it back."));
        List<String> buyer = new ArrayList<>(List.of("We cancelled your deal for the " + title + ". Why: " + c.reason(),
                d.shipped() ? "The seller said it shipped, so if it reaches you, contact us before doing anything with it."
                        : "It shouldn't ship now. If it reaches you anyway, contact us."));
        if (d.paid()) {
            seller.add(PAID_ALREADY);
            buyer.add(PAID_ALREADY);
        } else {
            seller.add("If the buyer already paid you, contact us about settling that.");
            buyer.add("You don't owe anything for it. If you already paid the seller, contact us.");
        }
        String subject = "Sale cancelled: " + title;
        notifier.queue(key(Template.DEAL_CANCELLED, d) + ":seller", Template.DEAL_CANCELLED, d.sellerUserId(), d.sellerOrgId(), d.listingId(),
                EmailContent.of(subject, seller, "See the card", sellerLink(d), DEAL_FOOTER), now, now);
        notifier.queue(key(Template.DEAL_CANCELLED, d) + ":buyer", Template.DEAL_CANCELLED, d.buyerUserId(), d.buyerOrgId(), d.listingId(),
                EmailContent.of(subject, buyer, "See your deals", buyerLink(d), DEAL_FOOTER), now, now);
    }

    private String sellerLink(Deal d) {
        return properties.link("/orgs/" + d.sellerOrgId() + "/cards/" + d.cardItemId());
    }

    private String buyerLink(Deal d) {
        return properties.link("/orgs/" + d.buyerOrgId() + "/deals");
    }

    /** What tells the seller to ship, or that they soon can. */
    private void cancelToShip(DealStepRecorded event, String reason, Instant now) {
        cancelPending(event, Template.SALE_TAKEN, reason, now);
        cancelPending(event, Template.LABEL_READY, reason, now);
    }

    private void cancelPending(DealStepRecorded event, Template template, String reason, Instant now) {
        outbox.cancelPending(event.listingId(), template, reason, now);
    }

    /** One of each email per listing and recipient, ever, except {@link Template#DEAL_RESOLVED}. */
    private static String key(Template template, Deal d) {
        return template.name() + ":" + d.listingId();
    }

    static String money(BigDecimal amount) {
        return "$" + Optional.ofNullable(amount).orElse(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP).toPlainString();
    }
}
