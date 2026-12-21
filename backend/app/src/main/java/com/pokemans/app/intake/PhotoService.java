package com.pokemans.app.intake;

import com.pokemans.app.identity.Consents;
import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.identity.OrgAccess;
import com.pokemans.app.identity.OrgType;
import com.pokemans.app.identity.SellerSignup;
import com.pokemans.app.intake.IntakeViews.PhotoView;
import com.pokemans.app.intake.IntakeViews.UploadSlot;
import com.pokemans.app.storage.BlobStore;
import com.pokemans.app.storage.PhotoDecodes;
import com.pokemans.app.storage.StorageProperties;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Photo uploads: the client asks for an upload slot, PUTs the file straight to storage, then
 * confirms; confirming runs the quality checks and records pass or retake.
 */
@Service
class PhotoService {

    private static final Logger log = LoggerFactory.getLogger(PhotoService.class);

    static final Set<String> ACCEPTED_TYPES = Set.of("image/jpeg", "image/png");

    /** How long a photo waits its turn to be checked before the seller is asked to try again. */
    private static final Duration CHECK_WAIT = Duration.ofSeconds(60);

    private final IntakeService intake;
    private final SellerSignup signup;
    private final CurrentUser currentUser;
    private final PhotoRepository photos;
    private final BlobStore blobs;
    private final StorageProperties storage;
    private final QualityChecker quality;
    private final ApplicationEventPublisher events;
    private final OrgAccess access;
    private final Consents consents;
    private final PhotoDecodes decodes;
    private final CleanBackService cleanBacks;
    private final TransactionTemplate transaction;

    PhotoService(IntakeService intake, CurrentUser currentUser, PhotoRepository photos, BlobStore blobs,
                 StorageProperties storage, QualityProperties qualityProperties, ApplicationEventPublisher events,
                 OrgAccess access, Consents consents, PhotoDecodes decodes, CleanBackService cleanBacks,
                 PlatformTransactionManager transactions, SellerSignup signup) {
        this.signup = signup;
        this.cleanBacks = cleanBacks;
        this.intake = intake;
        this.currentUser = currentUser;
        this.photos = photos;
        this.blobs = blobs;
        this.storage = storage;
        this.quality = new QualityChecker(qualityProperties);
        this.events = events;
        this.access = access;
        this.consents = consents;
        this.decodes = decodes;
        this.transaction = new TransactionTemplate(transactions);
    }

    @Transactional
    UploadSlot requestUpload(UUID orgId, UUID cardId, Photo.Side side, String contentType, long sizeBytes) {
        CardItem card = intake.requireCard(orgId, cardId);
        requireMayUpload(orgId);
        requireNotFrozen(card);
        if (!ACCEPTED_TYPES.contains(contentType)) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Photos must be JPEG or PNG. On an iPhone, set Settings, Camera, Formats to Most Compatible, then take it again.");
        }
        if (sizeBytes <= 0 || sizeBytes > storage.maxUploadBytes()) {
            throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE,
                    "Photos must be between 1 byte and " + storage.maxUploadBytes() + " bytes");
        }
        requireRoom(orgId, card.getId());
        Photo photo = photos.save(new Photo(orgId, card.getId(), side, contentType, sizeBytes, currentUser.id()));
        BlobStore.PresignedUpload upload = blobs.presignUpload(storage.photoBucket(), photo.getStorageKey(), contentType, sizeBytes);
        return new UploadSlot(photo.getId(), upload.url(), upload.method(), upload.headers(), upload.expiresAt());
    }

    private void requireRoom(UUID orgId, UUID cardId) {
        if (photos.countByCardItemId(cardId) >= storage.maxPhotosPerCard()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "This card has had " + storage.maxPhotosPerCard() + " upload attempts, which is the limit. Message us if you need more.");
        }
        if (photos.countByOrgIdAndCreatedAtAfter(orgId, Instant.now().minus(Duration.ofDays(1))) >= storage.maxPhotosPerOrgPerDay()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "You've reached the limit of " + storage.maxPhotosPerOrgPerDay() + " uploads in a day. Try again tomorrow.");
        }
    }

    /**
     * Idempotent: confirming a photo that was already checked returns the stored result. Whoever may not confirm this
     * photo is told so before it queues for a turn.
     *
     * <p>Waits its turn outside the transaction, so a burst of photos holds no database connections and
     * only a few decode at once: phone photos at full size could otherwise exhaust the server. The
     * turns are shared with everything else that decodes one ({@link PhotoDecodes}).
     */
    PhotoView confirm(UUID orgId, UUID photoId) {
        PhotoView already = transaction.execute(status -> alreadyChecked(orgId, photoId));
        if (already != null) {
            return already;
        }
        try {
            return decodes.withTurn(CHECK_WAIT, () -> transaction.execute(status -> check(orgId, photoId)));
        } catch (PhotoDecodes.Busy e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "We're checking a lot of photos right now. Try again in a minute.");
        }
    }

    /** The stored result, or null when the photo still needs its check. Refuses a caller who may not confirm it. No locks. */
    private PhotoView alreadyChecked(UUID orgId, UUID photoId) {
        requireMayUpload(orgId);
        Photo photo = photos.findByIdAndOrgId(photoId, orgId).orElseThrow(() -> IntakeService.notFound("Photo"));
        CardItem card = intake.requireCard(orgId, photo.getCardItemId());
        if (photo.getStatus() != Photo.Status.AWAITING_UPLOAD) {
            return IntakeViews.photo(photo);
        }
        requireNotFrozen(card);
        return null;
    }

    private void requireMayUpload(UUID orgId) {
        if (access.require(orgId, OrgType.values()).getType() != OrgType.PARTNER) {
            consents.requireAccepted(orgId);
            signup.requireAdmitted(orgId);
        }
    }

    private void storeSurface(Photo photo, CardDetector.Surface surface) {
        blobs.putIfAbsent(storage.photoBucket(), photo.surfaceStorageKey(), surface.hiResJpeg(), "image/jpeg");
        blobs.putIfAbsent(storage.photoBucket(), photo.surfaceDetailStorageKey(), surface.detailJpeg(), "image/jpeg");
        photo.surfaceStored(photo.surfaceStorageKey(), photo.surfaceDetailStorageKey());
    }

    /** A viewing aid: never fails the confirm. A photo it fails on is picked up by the backfill. */
    private void makeCleanBack(Photo photo, byte[] surfaceJpeg) {
        try {
            cleanBacks.make(photo, surfaceJpeg);
        } catch (RuntimeException e) {
            log.warn("Photo {}: clean back failed", photo.getId(), e);
        }
    }

    /** Runs with a decode turn held. Everything {@link #alreadyChecked} asked is asked again: it may have changed during the wait. */
    private PhotoView check(UUID orgId, UUID photoId) {
        requireMayUpload(orgId);
        // Locks photo then card: a repeated confirm waits and sees the stored result, and confirms of the
        // card's other photos run one at a time, so the capture finishing is published exactly once.
        Photo photo = photos.findLockedByIdAndOrgId(photoId, orgId).orElseThrow(() -> IntakeService.notFound("Photo"));
        CardItem card = intake.requireCardLocked(orgId, photo.getCardItemId());
        if (photo.getStatus() != Photo.Status.AWAITING_UPLOAD) {
            return IntakeViews.photo(photo);
        }
        // Checked again under the card's lock: posting takes the same lock, so a photo can't slip in as a card goes up for sale.
        requireNotFrozen(card);
        BlobStore.StoredObject stored = blobs.head(storage.photoBucket(), photo.getStorageKey())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Nothing uploaded for this photo yet"));

        byte[] bytes = blobs.read(storage.photoBucket(), photo.getStorageKey());
        String sha256 = sha256(bytes);
        boolean wholeCardExpected = !card.isLot() && photo.getSide() != Photo.Side.DETAIL;
        QualityChecker.Result result = quality.check(bytes, wholeCardExpected);

        List<RetakeReason> extra = new ArrayList<>();
        if (stored.size() != photo.getDeclaredSize()) {
            extra.add(RetakeReason.SIZE_MISMATCH);
        }
        if (photos.existsByOrgIdAndSha256AndCardItemIdNot(orgId, sha256, photo.getCardItemId())
                || (photo.getSide() != Photo.Side.DETAIL
                    && photos.existsByCardItemIdAndSha256AndSideNot(photo.getCardItemId(), sha256, photo.getSide()))) {
            extra.add(RetakeReason.DUPLICATE);
        }
        if (photo.getSide() == Photo.Side.FRONT && result.dHash() != null) {
            // Fronts only: every card back is the same design, so backs shot on one mat would all look alike.
            photos.findHashes(orgId, Photo.Side.FRONT, photo.getCardItemId()).stream()
                    .filter(other -> ImageHash.distance(result.dHash(), other.getDhash()) <= ImageHash.LOOKALIKE_DISTANCE)
                    .min(java.util.Comparator.comparingInt(other -> ImageHash.distance(result.dHash(), other.getDhash())))
                    .ifPresent(other -> photo.lookalikeOf(other.getCardItemId()));
        }
        String cropKey = null;
        if (result.card() != null) {
            cropKey = photo.cropStorageKey();
            blobs.putIfAbsent(storage.photoBucket(), cropKey, result.card().cropJpeg(), "image/jpeg");
        }
        boolean wasComplete = IntakeViews.card(card, photos.findByCardItemIdOrderByCreatedAtAsc(card.getId())).captureComplete();
        photo.checked(stored.size(), sha256, result, ExifReader.capturedAt(bytes), extra, cropKey);
        if (result.card() != null) {
            String wideKey = photo.wideCropStorageKey();
            blobs.putIfAbsent(storage.photoBucket(), wideKey, result.card().wideCropJpeg(), "image/jpeg");
            photo.wideCropStored(wideKey);
            CardDetector.Surface surface = CardDetector.surface(bytes, result.card().corners());
            if (surface != null) {
                storeSurface(photo, surface);
                if (photo.getSide() == Photo.Side.BACK && photo.getStatus() == Photo.Status.PASSED) {
                    makeCleanBack(photo, surface.hiResJpeg());
                }
            }
        }
        if (cropKey == null && photo.getStatus() == Photo.Status.PASSED) {
            // Buyers are shown this copy (CardItems.shownKey), never the upload with its EXIF location.
            byte[] clean = CardDetector.withoutMetadata(bytes);
            if (clean != null) {
                blobs.putIfAbsent(storage.photoBucket(), photo.viewStorageKey(), clean, "image/jpeg");
            }
        }
        if (photo.getStatus() == Photo.Status.PASSED) {
            // Buyers open this one full size: the photos are what the card must match on arrival.
            CardItems.storeExactCopy(blobs, storage.photoBucket(), photo.getStorageKey(), photo.getContentType(), bytes);
        }
        // Last, after everything above read the upload: the original we keep loses its location and device metadata,
        // keeping its pixels, orientation and capture time (pre-loss proof). The upload's hash stays on the row.
        removeLocation(photo, bytes);
        photos.flush();
        if (!wasComplete && IntakeViews.card(card, photos.findByCardItemIdOrderByCreatedAtAsc(card.getId())).captureComplete()) {
            events.publishEvent(new CardItems.CaptureCompleted(orgId, card.getId()));
        } else if (wasComplete && photo.getStatus() == Photo.Status.PASSED && photo.getSide() != Photo.Side.DETAIL) {
            events.publishEvent(new CardItems.PhotoRetaken(orgId, card.getId()));
        }
        return IntakeViews.photo(photo);
    }

    /**
     * Rewrites the stored original without its location and device metadata, when it carries any, and records the
     * check on the photo. Returns whether it was rewritten: not when it was already clean, isn't a JPEG or PNG we can
     * copy, or the copy would read a different capture time (never risked: it is pre-loss proof).
     */
    boolean removeLocation(Photo photo, byte[] bytes) {
        byte[] stripped = ExactCopy.withoutLocation(bytes);
        if (stripped == null || Arrays.equals(stripped, bytes)) {
            photo.locationChecked(null, null);
            return false;
        }
        if (!Objects.equals(ExifReader.capturedAt(stripped), ExifReader.capturedAt(bytes))) {
            log.warn("Photo {}: the copy without location reads a different capture time; the original is kept as it is", photo.getId());
            photo.locationChecked(null, null);
            return false;
        }
        blobs.replace(storage.photoBucket(), photo.getStorageKey(), stripped, photo.getContentType());
        photo.locationChecked(sha256(stripped), (long) stripped.length);
        return true;
    }

    private void requireNotFrozen(CardItem card) {
        String frozen = intake.frozenReason(card.getId());
        if (frozen != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, frozen);
        }
    }

    static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
