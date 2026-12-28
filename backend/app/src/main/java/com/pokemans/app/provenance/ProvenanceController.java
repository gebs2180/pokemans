package com.pokemans.app.provenance;

import com.pokemans.app.catalog.AuthenticityRisk;
import com.pokemans.app.catalog.Catalog;
import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.identity.OrgAccess;
import com.pokemans.app.intake.CardItems;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Authenticity findings and custody per card. Findings are admin work. Members of the card's org
 * can read both and record custody, but only an admin can record custody as checked. Notes the admin wrote, and who made
 * a finding or check, are for the admin only.
 */
@RestController
class ProvenanceController {

    /** @param photoIds the card's photos the finding was based on; required for a photo review */
    record VerifyRequest(@NotNull Provenance.Finding status, @NotNull Provenance.AuthMethod method, @Size(max = 2000) String note,
                         @Size(max = 50) List<UUID> photoIds) {
    }

    /** @param verificationMethod how custody was checked; null records it unverified */
    record CustodyRequest(@NotNull Provenance.HolderType holderType,
                          @NotBlank @Size(max = 200) String holderName,
                          @NotBlank @Size(max = 500) String location,
                          @NotNull LocalDate heldSince,
                          Provenance.CustodyMethod verificationMethod,
                          @Size(max = 2000) String note) {
    }

    /**
     * @param note               null for members, as is {@code verifiedBy}
     * @param forCurrentIdentity whether the finding was made against the identity the card has now, since it got it
     */
    record VerificationView(UUID id, Provenance.Finding status, Provenance.AuthMethod method, String note, UUID catalogCardId,
                            boolean forCurrentIdentity, List<UUID> photoIds, UUID verifiedBy, Instant createdAt) {
    }

    /**
     * @param verifiedBy null for members
     * @param note       null for members, as is {@code recordedBy}, unless a member of the org recorded it: the admin
     *                   records custody too
     */
    record CustodyView(UUID id, Provenance.HolderType holderType, String holderName, String location, LocalDate heldSince,
                       boolean verified, Provenance.CustodyMethod verificationMethod, UUID verifiedBy, String note,
                       UUID recordedBy, Instant createdAt) {
    }

    /**
     * @param authenticityRisk     the current identity's risk category, or null if not identified
     * @param verifyMethods        the methods that can verify this card as genuine; any method can record a doubt
     * @param verifications        findings, newest first
     * @param custodyVerifiedUntil when the current custody check lapses, or null if custody isn't verified
     * @param custody          current custody, or null if none is recorded
     * @param custodyHistory   custody records, current first
     */
    record ProvenanceView(UUID cardId, boolean authFlagUnresolved, Provenance.AuthState authState,
                          AuthenticityRisk authenticityRisk, List<Provenance.AuthMethod> verifyMethods,
                          List<VerificationView> verifications, boolean custodyVerified, Provenance.CustodyState custodyState,
                          Instant custodyVerifiedUntil, CustodyView custody, List<CustodyView> custodyHistory) {
    }

    private final ProvenanceService service;
    private final Provenance provenance;
    private final Catalog catalog;
    private final CardItems cardItems;
    private final CurrentUser currentUser;
    private final OrgAccess access;

    ProvenanceController(ProvenanceService service, Provenance provenance, Catalog catalog, CardItems cardItems,
                         CurrentUser currentUser, OrgAccess access) {
        this.service = service;
        this.provenance = provenance;
        this.catalog = catalog;
        this.cardItems = cardItems;
        this.currentUser = currentUser;
        this.access = access;
    }

    @PostMapping("/api/admin/orgs/{orgId}/cards/{cardId}/authenticity-verifications")
    @ResponseStatus(HttpStatus.CREATED)
    ProvenanceView verify(@PathVariable UUID orgId, @PathVariable UUID cardId, @Valid @RequestBody VerifyRequest r) {
        service.verify(orgId, cardId, r.status(), r.method(), r.note(), r.photoIds());
        return view(orgId, cardId);
    }

    /** Members record who holds the card; only an admin can record custody as checked. */
    @PostMapping("/api/orgs/{orgId}/cards/{cardId}/custody-records")
    @ResponseStatus(HttpStatus.CREATED)
    ProvenanceView recordCustody(@PathVariable UUID orgId, @PathVariable UUID cardId, @Valid @RequestBody CustodyRequest r) {
        service.recordCustody(orgId, cardId, new ProvenanceService.CustodyEntry(r.holderType(), r.holderName(), r.location(),
                r.heldSince(), r.verificationMethod(), r.note()));
        return view(orgId, cardId);
    }

    @GetMapping("/api/orgs/{orgId}/cards/{cardId}/provenance")
    ProvenanceView provenance(@PathVariable UUID orgId, @PathVariable UUID cardId) {
        cardItems.requireAccessible(orgId, cardId);
        return view(orgId, cardId);
    }

    private ProvenanceView view(UUID orgId, UUID cardId) {
        boolean admin = currentUser.isAdmin();
        Provenance.Status status = provenance.status(cardId);
        Catalog.IdentifiedCard identity = catalog.current(cardId).orElse(null);
        List<VerificationView> findings = service.verifications(cardId).stream()
                .map(v -> new VerificationView(v.getId(), v.getStatus(), v.getMethod(), admin ? v.getNote() : null, v.getCatalogCardId(),
                        Provenance.countsFor(v, identity), v.getPhotoIds().stream().sorted().toList(),
                        admin ? v.getVerifiedBy() : null, v.getCreatedAt()))
                .toList();
        List<CustodyView> custody = service.custody(cardId).stream()
                .map(c -> view(c, admin, admin || !c.isVerified() && access.isMember(orgId, c.getRecordedBy())))
                .toList();
        List<Provenance.AuthMethod> verifyMethods = identity == null ? List.of() : Arrays.stream(Provenance.AuthMethod.values())
                .filter(m -> Provenance.canVerify(identity.authenticityRisk(), m)).toList();
        return new ProvenanceView(cardId, status.authFlagUnresolved(), status.authState(), status.authenticityRisk(), verifyMethods,
                findings, status.custodyVerified(), status.custodyState(), status.custodyVerifiedUntil(),
                custody.isEmpty() ? null : custody.getFirst(), custody);
    }

    private static CustodyView view(CustodyRecord c, boolean admin, boolean showNote) {
        return new CustodyView(c.getId(), c.getHolderType(), c.getHolderName(), c.getLocation(), c.getHeldSince(), c.isVerified(),
                c.getVerificationMethod(), admin ? c.getVerifiedBy() : null, showNote ? c.getNote() : null,
                showNote ? c.getRecordedBy() : null, c.getCreatedAt());
    }
}
