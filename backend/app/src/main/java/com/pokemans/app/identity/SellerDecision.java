package com.pokemans.app.identity;

import com.pokemans.app.persistence.AssignedIdEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * The answer to a request to sell: admitted within the day's automatic number, or by the admin, or declined by the
 * admin with a reason. At most one per request, never changed.
 */
@Entity
@Table(name = "seller_decision")
class SellerDecision extends AssignedIdEntity<UUID> {

    @Id
    private UUID applicationId;
    private boolean admitted;
    private boolean automatic;
    private UUID decidedBy;
    private Instant decidedAt;
    private String note;

    protected SellerDecision() {
    }

    private SellerDecision(UUID applicationId, boolean admitted, boolean automatic, UUID decidedBy, String note) {
        this.applicationId = applicationId;
        this.admitted = admitted;
        this.automatic = automatic;
        this.decidedBy = decidedBy;
        this.decidedAt = Instant.now();
        this.note = note;
    }

    static SellerDecision automatic(UUID applicationId) {
        return new SellerDecision(applicationId, true, true, null, null);
    }

    static SellerDecision byAdmin(UUID applicationId, boolean admitted, UUID decidedBy, String note) {
        return new SellerDecision(applicationId, admitted, false, decidedBy, note);
    }

    @Override
    public UUID getId() {
        return applicationId;
    }

    boolean isAdmitted() {
        return admitted;
    }

    boolean isAutomatic() {
        return automatic;
    }

    UUID getDecidedBy() {
        return decidedBy;
    }

    Instant getDecidedAt() {
        return decidedAt;
    }

    String getNote() {
        return note;
    }
}
