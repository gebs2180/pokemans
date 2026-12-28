package com.pokemans.app.catalog;

import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.intake.CardItems;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Catalog search and card identification. Search and identifying are admin work (the reviewer);
 * members of the card's org can read its identification, without the reader's own errors and notes or the reviewer's.
 */
@RestController
@EnableConfigurationProperties(CatalogProperties.class)
class CatalogController {

    record IdentifyRequest(@NotNull CatalogCard.Provider provider,
                           @Size(max = 100) String externalId,
                           @NotBlank @Pattern(regexp = "[a-z]{2}(-[a-z]{2,4})?") String language,
                           @NotNull Edition edition,
                           @NotNull Variant variant,
                           @Size(max = 100) String stamp,
                           Boolean promo,
                           @Size(max = 200) String setName,
                           @Size(max = 30) String number,
                           @Size(max = 200) String name,
                           @Size(max = 100) String rarity,
                           LocalDate setReleaseDate,
                           @Size(max = 2000) String note) {
    }

    record CatalogCardView(UUID id, CatalogCard.Provider provider, String externalId, String language, String setId,
                           String setName, String seriesName, LocalDate setReleaseDate, String number, String name,
                           String rarity, Edition edition, Variant variant, String stamp, boolean promo,
                           AuthenticityRisk authenticityRisk, String imageUrl) {
    }

    /** {@code note} and {@code createdBy} are the reviewer's: null for members. */
    record IdentificationView(UUID id, CardIdentification.Source source, CardIdentification.Status status,
                              CatalogCardView card, String note, UUID createdBy, Instant createdAt) {
    }

    /**
     * @param current         the latest confirmed identification, or null if the card hasn't been identified
     * @param recognition     whether automatic recognition is turned on
     * @param reading         the latest automatic reading of the card, or null
     * @param suggestions     what that reading matched in the catalog, best first
     * @param proposal        the collector's latest pick from the catalog, or null: for the admin to confirm or correct
     */
    record CardIdentificationView(UUID cardId, IdentificationView current, List<IdentificationView> history,
                                  boolean recognition, ReadingView reading, List<SuggestionView> suggestions,
                                  ProposalView proposal) {
    }

    /**
     * The collector's pick. Null edition or variant: they weren't sure; {@code stampUnsure}: the
     * catalog lists stamps and they weren't sure. Never an identification.
     */
    record ProposalView(UUID id, IdentityProposal.Source source, CatalogCard.Provider provider, String externalId,
                        String language, String name, String setName, String number, LocalDate setReleaseDate,
                        String imageUrl, Edition edition, Variant variant, String stamp, Boolean stampUnsure,
                        String description, UUID readingId, UUID suggestionId, UUID proposedBy, Instant createdAt) {
    }

    /**
     * @param reader null for members, as is {@code notes}
     * @param error  the reader's last error for the admin; for members a plain sentence, and only once the reading failed
     */
    record ReadingView(UUID id, String reader, CardReading.Status status, String name, String number, Integer setTotal,
                       String language, Boolean firstEditionStamp, Variant finish, Integer copyrightYear, String notes,
                       String error, Instant createdAt) {
    }

    /** @param note null for members */
    record SuggestionView(UUID id, CatalogCardView card, BigDecimal confidence, String note) {
    }

    /** A provider card without the raw payload. */
    record ProviderCardView(String externalId, String language, String setId, String setName, String seriesName,
                            LocalDate setReleaseDate, String number, String name, String rarity, List<Edition> editions,
                            List<Variant> variants, List<String> stamps, boolean promo, String imageUrl) {
    }

    static final String READING_FAILED = "We couldn't read this card from its photos.";

    private final IdentificationService identification;
    private final RecognitionService recognition;
    private final CardItems cardItems;
    private final CardPicker picker;
    private final CurrentUser currentUser;

    CatalogController(IdentificationService identification, RecognitionService recognition, CardItems cardItems,
                      CardPicker picker, CurrentUser currentUser) {
        this.identification = identification;
        this.recognition = recognition;
        this.cardItems = cardItems;
        this.picker = picker;
        this.currentUser = currentUser;
    }

    @GetMapping("/api/admin/catalog/search")
    List<CatalogProvider.Hit> search(@RequestParam @NotBlank @Size(max = 100) String name,
                                     @RequestParam(required = false) @Size(max = 30) String number,
                                     @RequestParam(defaultValue = "en") @Pattern(regexp = "[a-z]{2}(-[a-z]{2,4})?") String language) {
        return identification.search(name, number, language);
    }

    @GetMapping("/api/admin/catalog/cards/{externalId}")
    ProviderCardView providerCard(@PathVariable String externalId,
                                  @RequestParam(defaultValue = "en") @Pattern(regexp = "[a-z]{2}(-[a-z]{2,4})?") String language) {
        CatalogProvider.ProviderCard c = identification.providerCard(externalId, language);
        return new ProviderCardView(c.externalId(), c.language(), c.setId(), c.setName(), c.seriesName(), c.setReleaseDate(),
                c.number(), c.name(), c.rarity(), c.editions(), c.variants(), c.stamps(), c.promo(), c.imageUrl());
    }

    @PostMapping("/api/admin/orgs/{orgId}/cards/{cardId}/identifications")
    @ResponseStatus(HttpStatus.CREATED)
    CardIdentificationView identify(@PathVariable UUID orgId, @PathVariable UUID cardId, @Valid @RequestBody IdentifyRequest r) {
        identification.identify(orgId, cardId, new IdentificationService.Choice(r.provider(), r.externalId(), r.language(),
                r.edition(), r.variant(), r.stamp(), r.promo(), r.setName(), r.number(), r.name(), r.rarity(),
                r.setReleaseDate(), r.note()));
        return view(cardId);
    }

    /**
     * Reads the card (again) from its latest front photo, while the admin waits: the answer carries
     * the suggestions, or a pending reading if the reader failed and will be retried.
     */
    @PostMapping("/api/admin/orgs/{orgId}/cards/{cardId}/readings")
    @ResponseStatus(HttpStatus.CREATED)
    CardIdentificationView read(@PathVariable UUID orgId, @PathVariable UUID cardId) {
        recognition.readNow(orgId, cardId);
        return view(cardId);
    }

    @GetMapping("/api/orgs/{orgId}/cards/{cardId}/identification")
    CardIdentificationView identification(@PathVariable UUID orgId, @PathVariable UUID cardId) {
        cardItems.requireAccessible(orgId, cardId);
        return view(cardId);
    }

    private CardIdentificationView view(UUID cardId) {
        boolean admin = currentUser.isAdmin();
        List<IdentificationView> history = identification.history(cardId).stream()
                .filter(i -> i.getStatus() == CardIdentification.Status.CONFIRMED)
                .map(i -> view(i, admin)).toList();
        IdentificationView current = history.isEmpty() ? null : history.getFirst();
        CardReading reading = recognition.latestReading(cardId).orElse(null);
        List<SuggestionView> suggestions = reading == null ? List.of() : recognition.suggestions(reading.getId()).stream()
                .map(s -> new SuggestionView(s.getId(), view(identification.catalogCard(s.getCatalogCardId()).orElseThrow()),
                        s.getConfidence(), admin ? s.getNote() : null))
                .toList();
        return new CardIdentificationView(cardId, current, history, recognition.enabled(),
                reading == null ? null : view(reading, admin), suggestions, picker.latest(cardId).map(CatalogController::view).orElse(null));
    }

    static ProposalView view(IdentityProposal p) {
        return new ProposalView(p.getId(), p.getSource(), p.getProvider(), p.getExternalId(), p.getLanguage(), p.getName(),
                p.getSetName(), p.getNumber(), p.getSetReleaseDate(), p.getImageUrl(), p.getEdition(), p.getVariant(),
                p.getStamp(), p.getStampUnsure(), p.getDescription(), p.getReadingId(), p.getSuggestionId(),
                p.getProposedBy(), p.getCreatedAt());
    }

    private IdentificationView view(CardIdentification i, boolean admin) {
        CatalogCard c = identification.catalogCard(i.getCatalogCardId()).orElseThrow();
        return new IdentificationView(i.getId(), i.getSource(), i.getStatus(), view(c),
                admin ? i.getNote() : null, admin ? i.getCreatedBy() : null, i.getCreatedAt());
    }

    private static ReadingView view(CardReading r, boolean admin) {
        String error = admin ? r.getLastError() : r.getStatus() == CardReading.Status.FAILED ? READING_FAILED : null;
        CardReader.Reading read = r.reading();
        return new ReadingView(r.getId(), admin ? r.getReader() : null, r.getStatus(), read.name(), read.number(), read.setTotal(),
                read.language(), read.firstEditionStamp(), read.finish(), read.copyrightYear(),
                admin ? read.notes() : null, error, r.getCreatedAt());
    }

    static CatalogCardView view(CatalogCard c) {
        return new CatalogCardView(c.getId(), c.getProvider(), c.getExternalId(), c.getLanguage(), c.getSetId(), c.getSetName(),
                c.getSeriesName(), c.getSetReleaseDate(), c.getNumber(), c.getName(), c.getRarity(), c.getEdition(),
                c.getVariant(), c.getStamp(), c.isPromo(), c.getAuthenticityRisk(), c.getImageUrl());
    }
}
