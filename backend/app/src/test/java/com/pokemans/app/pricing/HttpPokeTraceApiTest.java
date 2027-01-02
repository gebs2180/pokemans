package com.pokemans.app.pricing;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class HttpPokeTraceApiTest {

    @Test
    void settingsNeverPrintTheKey() {
        assertThat(new PricingProperties.PokeTrace(true, "pt_test", URI.create("http://localhost"), Duration.ofSeconds(1), "1y", "30d", 2, null)
                .toString()).contains("apiKey=***").doesNotContain("pt_test");
    }

    @Test
    void sendsTheKeyWithoutSurroundingWhitespace() throws Exception {
        AtomicReference<String> key = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            key.set(exchange.getRequestHeaders().getFirst("X-API-Key"));
            byte[] out = "{\"data\":[]}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, out.length);
            exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.start();
        try {
            URI base = URI.create("http://127.0.0.1:" + server.getAddress().getPort());
            new HttpPokeTraceApi(new PricingProperties("USD", 3, 12, null, null,
                    new PricingProperties.PokeTrace(true, " pt_test\r\n", base, Duration.ofSeconds(5), "1y", "30d", 2, null))).search("Pikachu");
        } finally {
            server.stop(0);
        }

        assertThat(key.get()).isEqualTo("pt_test");
    }
}
