package com.pokemans.app.condition;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.pokemans.app.identity.CurrentUser;
import com.pokemans.app.intake.CardItems;
import com.pokemans.app.storage.BlobStore;
import com.pokemans.app.storage.PhotoDecodes;
import com.pokemans.app.storage.StorageProperties;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** What a labeller gets when no turn at decoding the photo comes up. */
class CenteringLabelsBusyTest {

    private final UUID card = UUID.randomUUID();
    private final UUID front = UUID.randomUUID();
    private CenteringLabels labels;

    @BeforeEach
    void everyTurnIsTaken() {
        CardItems cardItems = mock(CardItems.class);
        when(cardItems.passedPhotos(card)).thenReturn(List.of(new CardItems.PhotoRef(front, card, "FRONT", "photos/front.jpg",
                "image/jpeg", null, Instant.now(), Instant.now(), "sha", null, null, null, null)));
        PhotoDecodes decodes = mock(PhotoDecodes.class);
        when(decodes.withTurn(any(), any())).thenThrow(PhotoDecodes.Busy.class);
        labels = new CenteringLabels(mock(CenteringLabelRepository.class), mock(ProviderPredictionRepository.class), cardItems,
                mock(CurrentUser.class), mock(BlobStore.class), mock(StorageProperties.class), decodes, CenteringMeasurerTest.QUALITY);
    }

    @Test
    void theReadingAfterASavedLabelIsMissingRatherThanAnError() {
        assertThat(labels.measure(card, front)).isEqualTo(new CenteringLabels.SystemReading(null, null, null, null,
                "too many photos were being checked to measure this one"));
    }

    @Test
    void straighteningAsksToTryAgain() {
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(() -> labels.straighten(card, front))
                .satisfies(e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }
}
