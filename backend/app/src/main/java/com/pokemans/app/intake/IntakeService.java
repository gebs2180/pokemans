package com.pokemans.app.intake;

import com.pokemans.app.identity.Consents;
import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.identity.Org;
import com.pokemans.app.identity.OrgAccess;
import com.pokemans.app.identity.OrgType;
import com.pokemans.app.identity.SellerSignup;
import com.pokemans.app.intake.IntakeViews.CardView;
import com.pokemans.app.intake.IntakeViews.ContainerDetail;
import com.pokemans.app.intake.IntakeViews.ContainerSummary;
import com.pokemans.app.storage.BlobStore;
import com.pokemans.app.storage.StorageProperties;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Batches (partner orgs), collections (collector and contributor orgs) and the cards in them. */
@Service
class IntakeService {

    /** Org types whose cards live in collections. */
    static final OrgType[] COLLECTION_ORGS = {OrgType.COLLECTOR, OrgType.CONTRIBUTOR};

    /** What a seller's first collection is called: they never have to name one to add a card. */
    static final String DEFAULT_COLLECTION = "My cards";

    private final OrgAccess access;
    private final CurrentUser currentUser;
    private final SubmissionBatchRepository batches;
    private final CardCollectionRepository collections;
    private final CardItemRepository cards;
    private final PhotoRepository photos;
    private final BlobStore blobs;
    private final StorageProperties storage;
    private final ObjectProvider<CaptureFreeze> freezes;
    private final SellerSignup signup;
    private final CollectionLimit collectionLimit;

    IntakeService(OrgAccess access, CurrentUser currentUser, SubmissionBatchRepository batches,
                  CardCollectionRepository collections, CardItemRepository cards, PhotoRepository photos, BlobStore blobs,
                  StorageProperties storage, ObjectProvider<CaptureFreeze> freezes, SellerSignup signup,
                  CollectionLimit collectionLimit) {
        this.signup = signup;
        this.collectionLimit = collectionLimit;
        this.access = access;
        this.currentUser = currentUser;
        this.batches = batches;
        this.collections = collections;
        this.cards = cards;
        this.photos = photos;
        this.blobs = blobs;
        this.storage = storage;
        this.freezes = freezes;
    }

    // Batches

    @Transactional
    ContainerSummary createBatch(UUID orgId, String name) {
        Org org = access.require(orgId, OrgType.PARTNER);
        SubmissionBatch batch = batches.save(new SubmissionBatch(org.getId(), name, currentUser.id()));
        return new ContainerSummary(batch.getId(), batch.getName(), batch.getCreatedAt(), 0);
    }

    @Transactional(readOnly = true)
    List<ContainerSummary> listBatches(UUID orgId) {
        access.require(orgId, OrgType.PARTNER);
        return batches.findByOrgIdOrderByCreatedAtDesc(orgId).stream()
                .map(b -> new ContainerSummary(b.getId(), b.getName(), b.getCreatedAt(), cards.countByBatchId(b.getId())))
                .toList();
    }

    @Transactional(readOnly = true)
    ContainerDetail batch(UUID orgId, UUID batchId) {
        access.require(orgId, OrgType.PARTNER);
        SubmissionBatch batch = batches.findByIdAndOrgId(batchId, orgId).orElseThrow(() -> notFound("Batch"));
        return new ContainerDetail(batch.getId(), batch.getName(), batch.getCreatedAt(),
                cardViews(cards.findByBatchIdOrderByCreatedAtAsc(batchId)));
    }

    @Transactional
    CardView addCardToBatch(UUID orgId, UUID batchId, String label, boolean lot, int quantity) {
        access.require(orgId, OrgType.PARTNER);
        batches.findByIdAndOrgId(batchId, orgId).orElseThrow(() -> notFound("Batch"));
        CardItem card = cards.save(CardItem.inBatch(orgId, batchId, label, lot, quantity, currentUser.id()));
        return IntakeViews.card(card, List.of());
    }

    // Collections

    @Transactional
    ContainerSummary createCollection(UUID orgId, String name) {
        Org org = access.require(orgId, COLLECTION_ORGS);
        collectionLimit.beforeNewCollection(orgId);
        CardCollection collection = collections.save(new CardCollection(org.getId(), name, currentUser.id()));
        return new ContainerSummary(collection.getId(), collection.getName(), collection.getCreatedAt(), 0);
    }

    /** A seller who has just agreed to the terms goes straight to adding a card. */
    @EventListener
    void createDefaultCollection(Consents.TermsAccepted accepted) {
        if (accepted.orgType() == OrgType.COLLECTOR && collections.findByOrgIdOrderByCreatedAtDesc(accepted.orgId()).isEmpty()) {
            collections.save(new CardCollection(accepted.orgId(), DEFAULT_COLLECTION, accepted.userId()));
        }
    }

    @Transactional(readOnly = true)
    List<ContainerSummary> listCollections(UUID orgId) {
        access.require(orgId, COLLECTION_ORGS);
        return collections.findByOrgIdOrderByCreatedAtDesc(orgId).stream()
                .map(c -> new ContainerSummary(c.getId(), c.getName(), c.getCreatedAt(), cards.countByCollectionIdAndArchivedAtIsNull(c.getId())))
                .toList();
    }

    @Transactional(readOnly = true)
    ContainerDetail collection(UUID orgId, UUID collectionId) {
        access.require(orgId, COLLECTION_ORGS);
        CardCollection collection = collections.findByIdAndOrgId(collectionId, orgId).orElseThrow(() -> notFound("Collection"));
        return new ContainerDetail(collection.getId(), collection.getName(), collection.getCreatedAt(),
                cardViews(cards.findByCollectionIdAndArchivedAtIsNullOrderByCreatedAtAsc(collectionId)));
    }

    @Transactional
    CardView addCardToCollection(UUID orgId, UUID collectionId, String label, boolean lot, int quantity) {
        access.require(orgId, COLLECTION_ORGS);
        collections.findByIdAndOrgId(collectionId, orgId).orElseThrow(() -> notFound("Collection"));
        // A self-serve seller waiting for the admin adds nothing, and self-serve sellers share one daily cap.
        signup.beforeNewCard(orgId);
        CardItem card = cards.save(CardItem.inCollection(orgId, collectionId, label, lot, quantity, currentUser.id()));
        return IntakeViews.card(card, List.of());
    }

    /** A card in any org the caller can reach, whichever kind it is. */
    CardItem requireCard(UUID orgId, UUID cardId) {
        return checkKind(orgId, cards.findByIdAndOrgId(cardId, orgId));
    }

    /** {@link #requireCard}, holding the card's row lock until the transaction ends. */
    CardItem requireCardLocked(UUID orgId, UUID cardId) {
        return checkKind(orgId, cards.findLockedByIdAndOrgId(cardId, orgId));
    }

    private CardItem checkKind(UUID orgId, java.util.Optional<CardItem> found) {
        // Membership first, so outsiders can't tell whether a card id exists in the org.
        access.require(orgId, OrgType.values());
        CardItem card = found.orElseThrow(() -> notFound("Card"));
        if (card.getBatchId() != null) {
            access.require(orgId, OrgType.PARTNER);
        } else {
            access.require(orgId, COLLECTION_ORGS);
        }
        return card;
    }

    @Transactional(readOnly = true)
    CardView card(UUID orgId, UUID cardId) {
        CardItem card = requireCard(orgId, cardId);
        return IntakeViews.card(card, photos.findByCardItemIdOrderByCreatedAtAsc(card.getId()),
                this::thumbnail, this::thumbnail,
                p -> new IntakeViews.SurfaceLinks(link(p.getWideCropKey()), link(p.getSurfaceKey()), link(p.getSurfaceDetailKey()),
                        link(p.getSurfaceCleanKey())),
                frozenReason(card.getId()));
    }

    /**
     * A short-lived link to the card crop, else the photo as uploaded: for the card's own org only (and the admin), who
     * get it on the card page. No access check: the caller has done it.
     */
    URI thumbnail(Photo p) {
        return link(p.getCropKey() != null ? p.getCropKey() : p.getStorageKey());
    }

    private URI link(String key) {
        return key == null ? null : blobs.presignDownload(storage.photoBucket(), key);
    }

    /** Why the card's photos can't change any more (it is posted or sold), or null. */
    String frozenReason(UUID cardId) {
        return freezes.orderedStream().map(f -> f.frozenReason(cardId)).flatMap(Optional::stream).findFirst().orElse(null);
    }

    private List<CardView> cardViews(List<CardItem> items) {
        if (items.isEmpty()) {
            return List.of();
        }
        Map<UUID, List<Photo>> byCard = photos.findByCardItemIdInOrderByCreatedAtAsc(items.stream().map(CardItem::getId).toList())
                .stream()
                .collect(Collectors.groupingBy(Photo::getCardItemId));
        return items.stream().map(c -> IntakeViews.card(c, byCard.getOrDefault(c.getId(), List.of()), p -> null, this::thumbnail,
                        p -> IntakeViews.SurfaceLinks.NONE, frozenReason(c.getId())))
                .toList();
    }

    static ResponseStatusException notFound(String what) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, what + " not found");
    }
}
