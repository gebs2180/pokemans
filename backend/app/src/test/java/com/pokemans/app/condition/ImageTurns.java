package com.pokemans.app.condition;

import com.pokemans.app.storage.PhotoDecodes;
import com.pokemans.app.storage.StorageProperties;
import java.net.URI;
import java.time.Duration;

/** Decode turns for tests that build a provider without Spring. */
final class ImageTurns {

    private ImageTurns() {
    }

    static PhotoDecodes one() {
        URI none = URI.create("http://storage.test");
        return new PhotoDecodes(new StorageProperties(none, none, "us-east-1", "key", "secret", true, "photos",
                Duration.ofMinutes(5), Duration.ofMinutes(5), 1_000_000, 10, 100, 1, false, false));
    }
}
