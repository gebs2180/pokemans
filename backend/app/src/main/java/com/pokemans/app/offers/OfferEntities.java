package com.pokemans.app.offers;

import com.pokemans.app.persistence.AssignedIdEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.springframework.data.domain.AfterDomainEventPublication;
import org.springframework.data.domain.DomainEvents;

/** Our firm offer on one card, valid until {@link #getExpiresAt()}. Append-only. */
@Entity
@Table(name = "card_offer")
class CardOffer extends AssignedIdEntity<UUID> {

    @Id
    private UUID id;
    private UUID orgId;
    private UUID cardItemId;
    private UUID catalogCardId;
    private UUID assessmentId;
    private UUID snapshotSetId;
    private boolean graded;
    @JdbcTypeCode(SqlTypes.JSON)
    private String inputs;
    private String parameterSet;
    private BigDecimal buyerMargin;
    @JdbcTypeCode(SqlTypes.JSON)
    private String ladder;
    /** The firm price: Σ p × the buyer's price at each grade. */
    private BigDecimal price;
    private BigDecimal fmv;
    private String confidence;
    private boolean subjectToAuthentication;
    @JdbcTypeCode(SqlTypes.JSON)
    private String trace;
    private UUID createdBy;
    private Instant createdAt;
    private Instant expiresAt;
    /** The card's raw near-mint sales when quoted: the lowest, how many, from when. Null before the check existed. */
    private BigDecimal rawNmLow;
    private Integer rawNmSales;
    private java.time.LocalDate rawNmSince;
    /**
     * What this offer's formula would pay for a card certain to be worth {@link #rawNmLow}: that times (1 - f)(1 - d)(1 - m)
     * at the offer's own liquidity tier and margin. Null when there's no raw near-mint sale, and for offers from before
     * 2026-11-18, which were flagged against {@link #rawNmLow} itself.
     */
    private BigDecimal rawNmNetLow;
    /**
     * The price was below {@link #rawNmNetLow} when quoted (before 2026-11-18: below {@link #rawNmLow}). A flag, never a
     * refusal.
     */
    private boolean belowRawSales;

    protected CardOffer() {
    }

    /**
     * What the card recently sold for raw in near mint, when the offer was quoted.
     *
     * @param netLowest {@code lowest} through the offer's own factor (1 - f)(1 - d)(1 - m): the least a sure near-mint
     *                  card would be offered. The flag compares the price with this, not with {@code lowest}, which every
     *                  offer is under by its haircut. Null when {@code lowest} is
     */
    record RawCheck(BigDecimal lowest, int sales, java.time.LocalDate since, BigDecimal netLowest) {

        /** The firm price is under what a sure near-mint card would be offered: a flag, not a refusal. */
        boolean flags(BigDecimal price) {
            return netLowest != null && price.compareTo(netLowest) < 0;
        }
    }

    CardOffer(UUID orgId, UUID cardItemId, UUID catalogCardId, UUID assessmentId, UUID snapshotSetId, boolean graded, String inputs,
              String parameterSet, BigDecimal buyerMargin, String ladder, BigDecimal price, BigDecimal fmv, String confidence,
              boolean subjectToAuthentication, String trace, UUID createdBy, Instant createdAt, Instant expiresAt, RawCheck raw) {
        this.rawNmLow = raw.lowest();
        this.rawNmSales = raw.sales();
        this.rawNmSince = raw.since();
        this.rawNmNetLow = raw.netLowest();
        this.belowRawSales = raw.flags(price);
        this.id = UUID.randomUUID();
        this.orgId = orgId;
        this.cardItemId = cardItemId;
        this.catalogCardId = catalogCardId;
        this.assessmentId = assessmentId;
        this.snapshotSetId = snapshotSetId;
        this.graded = graded;
        this.inputs = inputs;
        this.parameterSet = parameterSet;
        this.buyerMargin = buyerMargin;
        this.ladder = ladder;
        this.price = price;
        this.fmv = fmv;
        this.confidence = confidence;
        this.subjectToAuthentication = subjectToAuthentication;
        this.trace = trace;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    @Override
    public UUID getId() {
        return id;
    }

    UUID getOrgId() {
        return orgId;
    }

    UUID getCardItemId() {
        return cardItemId;
    }

    boolean isGraded() {
        return graded;
    }

    String getInputs() {
        return inputs;
    }

    String getLadder() {
        return ladder;
    }

    String getTrace() {
        return trace;
    }

    BigDecimal getPrice() {
        return price;
    }

    BigDecimal getFmv() {
        return fmv;
    }

    BigDecimal getBuyerMargin() {
        return buyerMargin;
    }

    String getConfidence() {
        return confidence;
    }

    boolean isSubjectToAuthentication() {
        return subjectToAuthentication;
    }

    Instant getCreatedAt() {
        return createdAt;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }

    UUID getCatalogCardId() {
        return catalogCardId;
    }

    BigDecimal getRawNmLow() {
        return rawNmLow;
    }

    Integer getRawNmSales() {
        return rawNmSales;
    }

    java.time.LocalDate getRawNmSince() {
        return rawNmSince;
    }

    BigDecimal getRawNmNetLow() {
        return rawNmNetLow;
    }

    boolean isBelowRawSales() {
        return belowRawSales;
    }
}

/** An offer posted to buyers. Append-only: what happens to it is in {@link ListingEvent}. */
@Entity
@Table(name = "sale_listing")
class SaleListing extends AssignedIdEntity<UUID> {

    @Id
    private UUID id;
    private UUID offerId;
    private UUID orgId;
    private UUID cardItemId;
    private UUID listedBy;
    private Instant createdAt;
    private Instant expiresAt;

    protected SaleListing() {
    }

    SaleListing(UUID offerId, UUID orgId, UUID cardItemId, UUID listedBy, Instant createdAt, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.offerId = offerId;
        this.orgId = orgId;
        this.cardItemId = cardItemId;
        this.listedBy = listedBy;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    @Override
    public UUID getId() {
        return id;
    }

    UUID getOfferId() {
        return offerId;
    }

    UUID getOrgId() {
        return orgId;
    }

    UUID getCardItemId() {
        return cardItemId;
    }

    UUID getListedBy() {
        return listedBy;
    }

    Instant getCreatedAt() {
        return createdAt;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }
}

/** Something that happened to a listing. Append-only; a listing is closed at most once. */
@Entity
@Table(name = "listing_event")
class ListingEvent extends AssignedIdEntity<UUID> {

    /**
     * RECEIVED: arrived genuine and as shown; with a price, it's from before PAID split off (UX review,
     * 2026-11-01). RETURNED: sent back for an allowed reason. INSPECTED: a grade recorded under the
     * per-grade offers that came before firm prices. VOIDED: we took an open listing down, with its
     * offer. CANCELLED: we undid a taken deal. Both are the admin's, with no actor org and the reason in
     * the note.
     *
     * <p>SHIPPED, PAYMENT_CONFIRMED, DISPUTED and CARD_BACK are what the seller says, PAID what the
     * buyer says: a record of their word, since the money never passes through us. RESOLVED: the admin
     * closed what was raised, with no actor org and how in the note.
     */
    enum Type { ACCEPTED, WITHDRAWN, INSPECTED, RECEIVED, RETURNED, VOIDED, CANCELLED, SHIPPED, PAID, PAYMENT_CONFIRMED, DISPUTED,
        CARD_BACK, RESOLVED }

    /** Why a buyer returns a card: the only reasons the buyer terms allow. */
    enum DeclinedReason { NOT_GENUINE, NOT_THE_LISTED_CARD, DOES_NOT_MATCH_PHOTOS }

    @Id
    private UUID id;
    private UUID listingId;
    @Enumerated(EnumType.STRING)
    private Type type;
    private UUID actorOrgId;
    private UUID actorUserId;
    private BigDecimal inspectedGrade;
    private Boolean authentic;
    private BigDecimal pricePaid;
    @Enumerated(EnumType.STRING)
    private DeclinedReason declinedReason;
    private String note;
    private Instant createdAt;
    /** Set only on a new event, so saving it tells other modules once; a loaded one never does. */
    @Transient
    private boolean announce;

    protected ListingEvent() {
    }

    /** What other modules hear when this event is saved: a deal step, after the save succeeds. */
    @DomainEvents
    List<Object> announcements() {
        if (!announce) {
            return List.of();
        }
        DealStepRecorded.Step step = DealStepRecorded.step(type);
        return step == null ? List.of() : List.of(new DealStepRecorded(listingId, step, createdAt));
    }

    @AfterDomainEventPublication
    void announced() {
        announce = false;
    }

    @Override
    public UUID getId() {
        return id;
    }

    private ListingEvent(UUID listingId, Type type, UUID actorOrgId, UUID actorUserId) {
        this.id = UUID.randomUUID();
        this.listingId = listingId;
        this.type = type;
        this.actorOrgId = actorOrgId;
        this.actorUserId = actorUserId;
        this.createdAt = Instant.now();
        this.announce = true;
    }

    static ListingEvent accepted(UUID listingId, UUID buyerOrgId, UUID userId) {
        return new ListingEvent(listingId, Type.ACCEPTED, buyerOrgId, userId);
    }

    static ListingEvent withdrawn(UUID listingId, UUID sellerOrgId, UUID userId) {
        return new ListingEvent(listingId, Type.WITHDRAWN, sellerOrgId, userId);
    }

    static ListingEvent received(UUID listingId, UUID buyerOrgId, UUID userId, String note) {
        ListingEvent e = new ListingEvent(listingId, Type.RECEIVED, buyerOrgId, userId);
        e.authentic = true;
        e.note = note;
        return e;
    }

    static ListingEvent paid(UUID listingId, UUID buyerOrgId, UUID userId, BigDecimal pricePaid, String note) {
        ListingEvent e = new ListingEvent(listingId, Type.PAID, buyerOrgId, userId);
        e.pricePaid = pricePaid;
        e.note = note;
        return e;
    }

    static ListingEvent shipped(UUID listingId, UUID sellerOrgId, UUID userId) {
        return new ListingEvent(listingId, Type.SHIPPED, sellerOrgId, userId);
    }

    static ListingEvent paymentConfirmed(UUID listingId, UUID sellerOrgId, UUID userId) {
        return new ListingEvent(listingId, Type.PAYMENT_CONFIRMED, sellerOrgId, userId);
    }

    static ListingEvent disputed(UUID listingId, UUID sellerOrgId, UUID userId, String note) {
        ListingEvent e = new ListingEvent(listingId, Type.DISPUTED, sellerOrgId, userId);
        e.note = note;
        return e;
    }

    static ListingEvent cardBack(UUID listingId, UUID sellerOrgId, UUID userId) {
        return new ListingEvent(listingId, Type.CARD_BACK, sellerOrgId, userId);
    }

    static ListingEvent resolved(UUID listingId, UUID adminUserId, String how) {
        ListingEvent e = new ListingEvent(listingId, Type.RESOLVED, null, adminUserId);
        e.note = how;
        return e;
    }

    static ListingEvent returned(UUID listingId, UUID buyerOrgId, UUID userId, DeclinedReason reason, String note) {
        ListingEvent e = new ListingEvent(listingId, Type.RETURNED, buyerOrgId, userId);
        e.authentic = reason != DeclinedReason.NOT_GENUINE;
        e.declinedReason = reason;
        e.note = note;
        return e;
    }

    static ListingEvent voided(UUID listingId, UUID adminUserId, String reason) {
        ListingEvent e = new ListingEvent(listingId, Type.VOIDED, null, adminUserId);
        e.note = reason;
        return e;
    }

    static ListingEvent cancelled(UUID listingId, UUID adminUserId, String reason) {
        ListingEvent e = new ListingEvent(listingId, Type.CANCELLED, null, adminUserId);
        e.note = reason;
        return e;
    }

    UUID getListingId() {
        return listingId;
    }

    Type getType() {
        return type;
    }

    UUID getActorOrgId() {
        return actorOrgId;
    }

    UUID getActorUserId() {
        return actorUserId;
    }

    BigDecimal getInspectedGrade() {
        return inspectedGrade;
    }

    Boolean getAuthentic() {
        return authentic;
    }

    BigDecimal getPricePaid() {
        return pricePaid;
    }

    DeclinedReason getDeclinedReason() {
        return declinedReason;
    }

    String getNote() {
        return note;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}

/** We voided an offer: it can't be posted again. Append-only. */
@Entity
@Table(name = "card_offer_void")
class CardOfferVoid extends AssignedIdEntity<UUID> {

    @Id
    private UUID id;
    private UUID offerId;
    private String reason;
    private UUID voidedBy;
    private Instant createdAt;
    /** For a re-price void: the offer's price, and its re-run on that day's prices (null when it couldn't be priced). */
    private BigDecimal repricedWas;
    private BigDecimal repricedNow;

    protected CardOfferVoid() {
    }

    @Override
    public UUID getId() {
        return id;
    }

    CardOfferVoid(UUID offerId, String reason, UUID voidedBy) {
        this.id = UUID.randomUUID();
        this.offerId = offerId;
        this.reason = reason;
        this.voidedBy = voidedBy;
        this.createdAt = Instant.now();
    }

    /** A void because the offer's price moved: keeps both prices, so the direction of each move can be counted. */
    static CardOfferVoid repriced(UUID offerId, String reason, UUID voidedBy, BigDecimal was, BigDecimal now) {
        CardOfferVoid v = new CardOfferVoid(offerId, reason, voidedBy);
        v.repricedWas = was;
        v.repricedNow = now;
        return v;
    }

    /**
     * The offer no longer stood when someone went to post or take it, so the check voided it: {@code voidedBy} is the seller
     * or buyer whose tap ran that check, and it wasn't their doing. Rows from before both prices were kept are known by their
     * reason.
     */
    boolean lapsed() {
        return repricedWas != null || OfferService.PRICE_CHANGED.equals(reason);
    }

    BigDecimal getRepricedWas() {
        return repricedWas;
    }

    BigDecimal getRepricedNow() {
        return repricedNow;
    }

    UUID getOfferId() {
        return offerId;
    }

    String getReason() {
        return reason;
    }

    UUID getVoidedBy() {
        return voidedBy;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}

/**
 * A label marked to be refunded, and what its provider said when asked. A request
 * the provider never answered can be made again. Append-only.
 */
@Entity
@Table(name = "label_refund")
class LabelRefund extends AssignedIdEntity<UUID> {

    @Id
    private UUID id;
    private UUID labelId;
    private UUID listingId;
    private String reason;
    private UUID requestedBy;
    private String provider;
    private String providerStatus;
    private String providerError;
    private Instant createdAt;

    protected LabelRefund() {
    }

    @Override
    public UUID getId() {
        return id;
    }

    LabelRefund(UUID labelId, UUID listingId, String reason, UUID requestedBy, String provider, String providerStatus,
                String providerError) {
        this.id = UUID.randomUUID();
        this.labelId = labelId;
        this.listingId = listingId;
        this.reason = reason;
        this.requestedBy = requestedBy;
        this.provider = provider;
        this.providerStatus = providerStatus;
        this.providerError = providerError;
        this.createdAt = Instant.now();
    }

    UUID getLabelId() {
        return labelId;
    }

    String getReason() {
        return reason;
    }

    UUID getRequestedBy() {
        return requestedBy;
    }

    String getProviderStatus() {
        return providerStatus;
    }

    String getProviderError() {
        return providerError;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}
