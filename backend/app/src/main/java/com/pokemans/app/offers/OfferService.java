package com.pokemans.app.offers;

import com.pokemans.app.api.ApiException;
import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.pricing.Prices;
import com.pokemans.app.valuation.CardInputs;
import com.pokemans.app.valuation.UnvaluedReason;
import com.pokemans.app.valuation.Valuations;
import com.pokemans.valuation.CardValuation;
import com.pokemans.valuation.Confidence;
import com.pokemans.valuation.Grade;
import com.pokemans.valuation.GradeDistribution;
import com.pokemans.valuation.OfferLadder;
import com.pokemans.valuation.ParameterSet;
import com.pokemans.valuation.Trace;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * Prices instant offers: the card valued as of now, then one firm price, the
 * expected value of what a buyer could pay at each grade ({@link OfferLadder}). Stored with every
 * input, the per-grade ladder behind the price, and the trace. No access checks:
 * the controllers have done them.
 */
@Service
@EnableConfigurationProperties(OffersProperties.class)
class OfferService {

    static final JsonMapper JSON = JsonMapper.builder().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS).build();


    /** Why a buyer can't take, or a seller post, an offer whose price no longer holds. */
    static final String PRICE_CHANGED = "The price has changed. Get a new offer.";

    /** Why neither can happen once the card's condition was assessed again: the offer's price rests on the older assessment. */
    static final String REASSESSED = "This card's condition was assessed again after this offer was made, so the offer no longer stands. It needs a new offer.";

    private final Valuations valuations;
    private final Prices prices;
    private final CardOfferRepository offers;
    private final OffersProperties properties;
    private final CurrentUser currentUser;
    private final OfferLimit limit;

    OfferService(Valuations valuations, Prices prices, CardOfferRepository offers, OffersProperties properties, CurrentUser currentUser,
                 OfferLimit limit) {
        this.valuations = valuations;
        this.prices = prices;
        this.offers = offers;
        this.properties = properties;
        this.currentUser = currentUser;
        this.limit = limit;
    }

    /**
     * What an offer on the card would be right now, or why it gets none: one place for both, so the
     * admin's preview, the seller's offer and the check at post and accept can't disagree.
     *
     * @param refused why the card gets no offer, as a code, or null
     * @param refusal the same in words for the seller, or null
     * @param offer   the firm price and its ladder, or null when refused (kept over the maximum, for the admin's preview)
     * @param raw       the card's raw near-mint sales of the last {@code pokemans.offers.raw-sales-days}, or null when refused
     * @param rawMedian the middle of those sales, for the admin's preview only (never stored), or null
     */
    record Quote(Valuations.CurrentValue value, OfferRefusal refused, String refusal, BigDecimal margin, OfferLadder.Offer offer,
                 CardOffer.RawCheck raw, BigDecimal rawMedian) {

        Quote(Valuations.CurrentValue value, OfferRefusal refused, String refusal) {
            this(value, refused, refusal, null, null, null, null);
        }

        /** The firm price is under what a card sure to be near mint would be offered: a flag, not a refusal. */
        boolean belowRawSales() {
            return offer != null && raw != null && raw.flags(offer.price());
        }
    }

    /**
     * The admin's preview of a card's offer, stored nowhere.
     *
     * @param price      the firm price; also set when it is refused for being over the maximum, so the admin sees it
     *
     * @param fmv        null when the card can't be valued
     * @param confidence the confidence the offer would be priced at, or null
     * @param why        the trace steps that set the offer's confidence (base, price penalties, derived grades) and the parameter set
     * @param rawSales   the card's raw near-mint sales of the last {@code pokemans.offers.raw-sales-days}, or null when it gets no offer
     * @param tenCap     the 10 rung's cap when it bound (parameter set 1.4.0 on): the uncapped rung, the cap and M; else null
     * @param rawMedian  the middle of the card's raw near-mint sales in the same window as {@code rawSales}, or null when there
     *                   were none or it gets no offer: what the card sells for ungraded, to set the offer beside (Zach, 2026-11-19)
     * @param fmvFromTen the part of FMV that is the chance of a PSA 10, P(10) x the 10's net price, or null when the card
     *                   can't be valued. FMV prices every grade at its graded sale, so a small chance of a 10 can be most of it
     */
    record Preview(boolean offered, String refusal, OfferRefusal refusalCode, BigDecimal price, BigDecimal fmv, String confidence, BigDecimal buyerMargin,
                   List<Trace.Step> why, ListingViews.RawSalesView rawSales, OfferLadder.TenCap tenCap, BigDecimal rawMedian,
                   BigDecimal fmvFromTen) {
    }

    @Transactional(readOnly = true)
    Quote quote(UUID cardItemId) {
        Valuations.CurrentValue value = valuations.current(cardItemId);
        CardInputs in = value.inputs();
        if (in.unvaluedReason() != null) {
            return switch (UnvaluedReason.of(in.unvaluedReason())) {
                case LOT -> new Quote(value, OfferRefusal.LOT, "Lots don't get offers: add the cards one by one.");
                case NOT_IDENTIFIED -> new Quote(value, OfferRefusal.NOT_IDENTIFIED, "We haven't identified this card yet.");
                case NO_ASSESSMENT -> new Quote(value, OfferRefusal.NOT_ASSESSED, "Its condition hasn't been assessed yet.");
                case PHOTOS_CHANGED -> new Quote(value, OfferRefusal.PHOTOS_CHANGED, "Its photos changed, so we're checking its condition again.");
                case PROVIDER_RETIRED -> new Quote(value, OfferRefusal.PROVIDER_RETIRED, "We're checking its condition again.");
                case NO_PRICE_TABLE -> new Quote(value, OfferRefusal.NO_PRICE_TABLE, "We don't have enough sold comps to price this card yet.");
                case OTHER -> new Quote(value, OfferRefusal.UNPRICED, "This card can't be priced: " + in.unvaluedReason() + ".");
            };
        }
        if (in.doubted()) {
            return new Quote(value, OfferRefusal.DOUBTED, "Its authenticity is in doubt, so it gets no offer.");
        }
        CardValuation v = value.valuation();
        // The offer's own confidence: the FLV-only penalties (fallback σ, the stress) don't apply.
        if (v.offerConfidence() == Confidence.D) {
            return new Quote(value, OfferRefusal.THIN_SALES, "There isn't enough sales data to make a firm offer on this card yet.");
        }
        if (v.fmv().compareTo(value.params().minFmv()) < 0) {
            return new Quote(value, OfferRefusal.UNDER_MINIMUM, "Its value is under the $" + value.params().minFmv().stripTrailingZeros().toPlainString()
                    + " minimum for an offer.");
        }
        BigDecimal margin = value.params().offerMargin(v.offerConfidence());
        OfferLadder.Offer offer = new OfferLadder(value.params(), margin)
                .offer(value.distribution(), value.prices(), in.prices().salesPerMonth());
        if (offer.price().compareTo(properties.maxPrice()) > 0) {
            // Refused, but the price is kept so the admin's preview can show what it would have been.
            return new Quote(value, OfferRefusal.OVER_MAXIMUM, "Instant offers go up to $" + String.format(Locale.US, "%,d", properties.maxPrice().longValue())
                    + ", the most a shipping label can insure, and this card is worth more than that, so it gets no offer.", margin, offer, null, null);
        }
        Prices.RawSales raw = prices.rawNearMint(in.identity().catalogCardId(), properties.rawSalesDays());
        return new Quote(value, null, null, margin, offer,
                new CardOffer.RawCheck(raw.lowest(), raw.sales(), raw.since(), netLowest(raw.lowest(), value.params(), offer, margin)),
                raw.median());
    }

    /**
     * The lowest raw near-mint sale through the offer's own factor, (1 - f)(1 - d)(1 - m) at its liquidity tier and
     * margin: what the formula would pay for a card certain to be worth that sale. Every offer sits under the raw sale
     * by its haircut, so the flag only means something against this (decision sheet item 12, Zach 2026-11-18).
     */
    static BigDecimal netLowest(BigDecimal lowest, ParameterSet params, OfferLadder.Offer offer, BigDecimal margin) {
        if (lowest == null) {
            return null;
        }
        BigDecimal factor = BigDecimal.ONE.subtract(params.sellingFees())
                .multiply(BigDecimal.ONE.subtract(params.speedDiscount(offer.liquidityTier())))
                .multiply(BigDecimal.ONE.subtract(margin));
        return lowest.multiply(factor).setScale(2, RoundingMode.HALF_EVEN);
    }

    @Transactional(readOnly = true)
    Preview preview(UUID cardItemId) {
        Quote q = quote(cardItemId);
        CardValuation v = q.value().valuation();
        List<Trace.Step> why = q.value().trace().stream()
                .filter(st -> st.subject().equals("parameters") || st.subject().equals("confidence_base") || st.subject().startsWith("offer_confidence"))
                .toList();
        return new Preview(q.refused() == null, q.refusal(), q.refused(), q.offer() == null ? null : q.offer().price(), v == null ? null : v.fmv(),
                v == null ? null : v.offerConfidence().name(), q.margin(), why,
                q.raw() == null ? null : new ListingViews.RawSalesView(q.raw().lowest(), q.raw().sales(), q.raw().since(), q.belowRawSales()),
                q.offer() == null ? null : q.offer().tenCap(), q.raw() == null ? null : q.rawMedian(),
                v == null ? null : fmvFromTen(q.value()));
    }

    /** P(10) x the 10's net price: the share of FMV that rides on the card grading a 10. */
    static BigDecimal fmvFromTen(Valuations.CurrentValue value) {
        if (value.distribution() == null || value.prices() == null) {
            return null;
        }
        com.pokemans.valuation.GradePrice ten = value.prices().get(Grade.G10);
        BigDecimal net = ten == null ? null : ten.net();
        return net == null ? null :value.distribution().p(Grade.G10).multiply(net).setScale(2, RoundingMode.HALF_EVEN);
    }

    /** A new offer on the card, or 409 with the reason it gets none. */
    @Transactional
    CardOffer price(UUID orgId, UUID cardItemId) {
        Quote q = quote(cardItemId);
        if (q.refused() != null) {
            throw new ApiException(HttpStatus.CONFLICT, q.refused(), q.refusal());
        }
        limit.beforeNewOffer(orgId);
        Valuations.CurrentValue value = q.value();
        CardInputs in = value.inputs();
        CardValuation v = value.valuation();
        BigDecimal margin = q.margin();
        OfferLadder.Offer offer = q.offer();
        List<Rung> ladder = offer.rungs().stream().map(r -> new Rung(r.grade(), r.probability(), r.price())).toList();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        String trace = JSON.writeValueAsString(java.util.stream.Stream.concat(value.trace().stream(), offer.trace().steps().stream()).toList());
        return offers.save(new CardOffer(orgId, cardItemId, in.identity().catalogCardId(),
                in.assessment() == null ? null : in.assessment().assessmentId(), in.prices().snapshotSetId(), in.graded() != null,
                JSON.writeValueAsString(in), value.params().version(), margin, JSON.writeValueAsString(ladder),
                offer.price(), v.fmv(), v.offerConfidence().name(), in.provenance().authFlagUnresolved(), trace, currentUser.id(), now,
                now.plus(properties.offerValidFor()), q.raw()));
    }

    /**
     * Whether an offer still stands today. It must pass everything a new quote on the card would ({@link #quote}, so
     * the two can't disagree), rest on the card's current assessment, and still be at about today's price: its own
     * ladder (the distribution and buyer margin it was made with) re-run against the card's current price table and
     * sales rate, under the current parameter set.
     *
     * @param now     the re-run price, or null when it can't be re-run today (no table, or no longer the same kind
     *                of card: graded since, or no longer identified)
     * @param refused why the offer no longer stands, as a code, or null while it does: a new quote's refusal,
     *                REASSESSED, or PRICE_CHANGED when the price moved more than
     *                {@code pokemans.offers.reprice-threshold} either way or can't be re-run
     * @param refusal the same in words, for the seller and the buyer alike, or null
     */
    record Reprice(BigDecimal was, BigDecimal now, OfferRefusal refused, String refusal) {
    }

    @Transactional(readOnly = true)
    Reprice reprice(CardOffer offer) {
        Quote quote = quote(offer.getCardItemId());
        BigDecimal was = offer.getPrice();
        BigDecimal now = rerun(offer, quote.value());
        if (quote.refused() != null) {
            return new Reprice(was, now, quote.refused(), quote.refusal());
        }
        if (now == null) {
            return new Reprice(was, null, OfferRefusal.PRICE_CHANGED, PRICE_CHANGED);
        }
        // A raw card's ladder is its assessment's grade chances: a newer assessment, even an equal one, needs a new offer.
        // A verified graded card is priced at its grade, whatever its photos were assessed at.
        if (!offer.isGraded() && !Objects.equals(assessmentId(inputs(offer)), assessmentId(quote.value().inputs()))) {
            return new Reprice(was, now, OfferRefusal.REASSESSED, REASSESSED);
        }
        if (moved(was, now, properties.repriceThreshold())) {
            return new Reprice(was, now, OfferRefusal.PRICE_CHANGED, PRICE_CHANGED);
        }
        return new Reprice(was, now, null, null);
    }

    private static UUID assessmentId(CardInputs in) {
        return in.assessment() == null ? null : in.assessment().assessmentId();
    }

    /** The offer's own ladder on today's prices, or null when there are none or it's no longer the card the offer was made on. */
    private static BigDecimal rerun(CardOffer offer, Valuations.CurrentValue value) {
        CardInputs in = value.inputs();
        if (value.prices() == null || in.prices() == null || in.identity() == null
                || !offer.getCatalogCardId().equals(in.identity().catalogCardId()) || (in.graded() != null) != offer.isGraded()) {
            return null;
        }
        Map<Grade, BigDecimal> p = new EnumMap<>(Grade.class);
        ladder(offer).forEach(r -> p.put(r.grade(), r.probability()));
        return new OfferLadder(value.params(), offer.getBuyerMargin())
                .offer(GradeDistribution.of(p), value.prices(), in.prices().salesPerMonth()).price();
    }

    /** More than {@code threshold} of the old price away from it, either way; exactly at the threshold still holds. */
    static boolean moved(BigDecimal was, BigDecimal now, BigDecimal threshold) {
        if (was.signum() == 0) {
            return now.signum() != 0;
        }
        return now.subtract(was).abs().divide(was, 6, RoundingMode.HALF_EVEN).compareTo(threshold) > 0;
    }

    /** The card as identified when the offer was made, without valuing it again; null for no such offer. */
    @Transactional(readOnly = true)
    CardInputs.Identity identity(UUID offerId) {
        return offers.findById(offerId).map(o -> inputs(o).identity()).orElse(null);
    }

    /** The offer's firm price, as stored. */
    @Transactional(readOnly = true)
    BigDecimal price(UUID offerId) {
        return offers.findById(offerId).orElseThrow().getPrice();
    }

    @Transactional(readOnly = true)
    Optional<CardOffer> latest(UUID cardItemId) {
        return offers.findFirstByCardItemIdOrderByCreatedAtDesc(cardItemId);
    }

    /** One rung of a stored ladder. */
    record Rung(Grade grade, BigDecimal probability, BigDecimal price) {
    }

    static List<Rung> ladder(CardOffer offer) {
        return JSON.readValue(offer.getLadder(), new TypeReference<List<Rung>>() { });
    }

    static CardInputs inputs(CardOffer offer) {
        return JSON.readValue(offer.getInputs(), CardInputs.class);
    }

}
