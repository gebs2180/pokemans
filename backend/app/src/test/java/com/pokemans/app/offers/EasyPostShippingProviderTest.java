package com.pokemans.app.offers;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

/** The EasyPost adapter against the published shipment and buy response shapes (docs.easypost.com). */
class EasyPostShippingProviderTest {

    private static final ShippingProperties.EasyPost CONFIG = new ShippingProperties.EasyPost(true, " EZTK_test\r\n", URI.create("https://ep.test/v2"),
            "USPS", Duration.ofSeconds(5), Duration.ofSeconds(5));
    private static final ShippingProvider.Address FROM = new ShippingProvider.Address("Sam", null, "1 Main St", null, "Springfield", "IL",
            "62701", "US", null);
    private static final ShippingProvider.Address TO = new ShippingProvider.Address("Card Shop", "Card Shop LLC", "9 Elm St", "Suite 2",
            "Austin", "TX", "78701", "US", "5125550100");
    private static final ShippingProvider.Parcel PARCEL = new ShippingProvider.Parcel(new BigDecimal("7"), new BigDecimal("5"),
            BigDecimal.ONE, new BigDecimal("3"));

    private static final String CREATED = """
            {"id": "shp_123", "object": "Shipment", "rates": [
              {"id": "rate_ups", "carrier": "UPS", "service": "Ground", "rate": "4.10"},
              {"id": "rate_priority", "carrier": "USPS", "service": "Priority", "rate": "9.35"},
              {"id": "rate_ground", "carrier": "USPS", "service": "GroundAdvantage", "rate": "5.10"}]}""";

    private static final String BOUGHT = """
            {"id": "shp_123", "tracking_code": "9400100000000000000000",
             "selected_rate": {"id": "rate_ground", "carrier": "USPS", "service": "GroundAdvantage", "rate": "5.10"},
             "postage_label": {"label_url": "https://easypost-files.s3.amazonaws.com/files/postage_label/label.pdf"},
             "fees": [{"type": "LabelFee", "amount": "0.00000"}, {"type": "PostageFee", "amount": "5.10000"},
                      {"type": "InsuranceFee", "amount": "2.25000"}]}""";

    @Test
    void buysTheCheapestRateOnThePreferredCarrierInsuredForTheOffer() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        String auth = "Basic " + Base64.getEncoder().encodeToString("EZTK_test:".getBytes());
        server.expect(requestTo("https://ep.test/v2/shipments/listing-1")).andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", auth)).andRespond(withStatus(HttpStatus.NOT_FOUND));
        server.expect(requestTo("https://ep.test/v2/shipments")).andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", auth))
                .andExpect(jsonPath("$.shipment.from_address.name").value("Sam"))
                .andExpect(jsonPath("$.shipment.to_address.street2").value("Suite 2"))
                .andExpect(jsonPath("$.shipment.parcel.weight").value(3))
                .andExpect(jsonPath("$.shipment.reference").value("listing-1"))
                .andExpect(jsonPath("$.shipment.options.label_format").value("PDF"))
                .andRespond(withSuccess(CREATED, MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ep.test/v2/shipments/shp_123/buy")).andExpect(method(HttpMethod.POST))
                .andExpect(content().json("{\"rate\":{\"id\":\"rate_ground\"},\"insurance\":\"225.50\"}"))
                .andRespond(withSuccess(BOUGHT, MediaType.APPLICATION_JSON));

        ShippingProvider.Label label = new EasyPostShippingProvider(CONFIG, builder)
                .buy(FROM, TO, PARCEL, new BigDecimal("225.50"), "listing-1");

        server.verify();
        assertThat(label.provider()).isEqualTo("EASYPOST");
        assertThat(label.shipmentId()).isEqualTo("shp_123");
        assertThat(label.carrier()).isEqualTo("USPS");
        assertThat(label.service()).isEqualTo("GroundAdvantage");
        assertThat(label.trackingCode()).isEqualTo("9400100000000000000000");
        assertThat(label.labelUrl()).endsWith("label.pdf");
        assertThat(label.postage()).isEqualByComparingTo("5.10");
        assertThat(label.insuranceCost()).isEqualByComparingTo("2.25");
    }

    @Test
    void quotesTheCheapestRateOnThePreferredCarrierWithoutBuyingOrAReference() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments")).andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.shipment.from_address.name").value("Sam"))
                .andExpect(jsonPath("$.shipment.reference").doesNotExist())
                .andRespond(withSuccess(CREATED, MediaType.APPLICATION_JSON));

        ShippingProvider.Rate rate = new EasyPostShippingProvider(CONFIG, builder).quote(FROM, TO, PARCEL);

        // Nothing else was asked: no buy.
        server.verify();
        assertThat(rate.carrier()).isEqualTo("USPS");
        assertThat(rate.service()).isEqualTo("GroundAdvantage");
        assertThat(rate.postage()).isEqualByComparingTo("5.10");
    }

    @Test
    void aRetryAfterALostAnswerGetsTheLabelAlreadyBoughtNotASecondOne() {
        // Audit 2026-11-02: EasyPost sold the label and the answer timed out, so we recorded nothing. The retry must find
        // that shipment by its reference (the listing id) instead of paying again.
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/listing-1")).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(BOUGHT, MediaType.APPLICATION_JSON));

        ShippingProvider.Label label = new EasyPostShippingProvider(CONFIG, builder)
                .buy(FROM, TO, PARCEL, new BigDecimal("225.50"), "listing-1");

        server.verify();
        assertThat(label.shipmentId()).isEqualTo("shp_123");
        assertThat(label.trackingCode()).isEqualTo("9400100000000000000000");
    }

    @Test
    void aShipmentThatWasNeverBoughtDoesNotStopTheRetry() {
        // The address may have changed since, so the retry starts a new shipment rather than reusing it.
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/listing-1")).andRespond(withSuccess(CREATED, MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ep.test/v2/shipments")).andExpect(method(HttpMethod.POST))
                .andRespond(withSuccess(CREATED, MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ep.test/v2/shipments/shp_123/buy")).andRespond(withSuccess(BOUGHT, MediaType.APPLICATION_JSON));

        new EasyPostShippingProvider(CONFIG, builder).buy(FROM, TO, PARCEL, BigDecimal.TEN, "listing-1");

        server.verify();
    }

    @Test
    void noPurchaseWhileItCantBeToldWhetherOneWasMade() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/listing-1")).andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));

        assertThatThrownBy(() -> new EasyPostShippingProvider(CONFIG, builder).buy(FROM, TO, PARCEL, BigDecimal.TEN, "listing-1"))
                .isInstanceOf(RuntimeException.class);
        server.verify();
    }

    @Test
    void sendsBodiesWithTheirLengthNotChunked() throws Exception {
        // EasyPost reads a chunked body as none and answers 422 "shipment cannot be blank" (live check, 2026-11-02).
        // The mock server never sees the wire, so this goes through the real client to a local server.
        List<String> posts = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            if (exchange.getRequestMethod().equals("POST")) {
                posts.add(exchange.getRequestHeaders().getFirst("Content-Length") + " " + exchange.getRequestHeaders().getFirst("Transfer-Encoding"));
            }
            exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        server.start();
        try {
            URI base = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v2");
            ShippingProperties properties = new ShippingProperties(new ShippingProperties.EasyPost(true, "EZTK_test", base, "USPS",
                    Duration.ofSeconds(5), Duration.ofSeconds(5)), new ShippingProperties.Parcel(new BigDecimal("7"), new BigDecimal("5"), BigDecimal.ONE, new BigDecimal("3")), null);

            assertThatThrownBy(() -> new EasyPostShippingProvider(properties).buy(FROM, TO, PARCEL, BigDecimal.TEN, "listing-1"))
                    .isInstanceOf(RuntimeException.class);
        } finally {
            server.stop(0);
        }
        assertThat(posts).hasSize(1);
        assertThat(posts.getFirst()).matches("\\d+ null");
    }

    @Test
    void aSlowAnswerFailsWithinTheTimeoutAndBuysNothing() throws Exception {
        // Deep review 2026-11-09, A4: the purchase runs with the card's lock and a database connection held, so a provider
        // that stops answering must not hold them for long. Here the look-up for an earlier purchase hangs: the call fails
        // fast, and since we can't tell whether a label was bought, nothing is bought.
        List<String> requests = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.createContext("/", exchange -> {
            requests.add(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath());
            try {
                Thread.sleep(5_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.close();
        });
        server.start();
        try {
            URI base = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v2");
            ShippingProperties properties = new ShippingProperties(new ShippingProperties.EasyPost(true, "EZTK_test", base, "USPS",
                    Duration.ofSeconds(1), Duration.ofMillis(300)), null, null);
            long started = System.nanoTime();

            assertThatThrownBy(() -> new EasyPostShippingProvider(properties).buy(FROM, TO, PARCEL, BigDecimal.TEN, "listing-1"))
                    .isInstanceOf(org.springframework.web.client.ResourceAccessException.class);
            assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(3));
        } finally {
            server.stop(0);
        }
        assertThat(requests).containsExactly("GET /v2/shipments/listing-1");
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 401, 403, 408, 429, 500, 503})
    void anythingButNotFoundFromTheLookUpBuysNothing(int status) {
        // Only a definite "not found" says no label was bought before: any other answer must fail, or a retry buys a second one.
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/listing-1")).andExpect(method(HttpMethod.GET))
                .andRespond(withStatus(HttpStatus.valueOf(status)));

        // The mock server fails any request beyond the look-up with an AssertionError, which isn't a RuntimeException.
        assertThatThrownBy(() -> new EasyPostShippingProvider(CONFIG, builder).buy(FROM, TO, PARCEL, BigDecimal.TEN, "listing-1"))
                .isInstanceOf(RestClientResponseException.class);
        server.verify();
    }

    @Test
    void asksForARefundAndReturnsItsStatus() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/shp_123/refund")).andExpect(method(HttpMethod.POST))
                .andRespond(withSuccess("{\"id\":\"shp_123\",\"object\":\"Shipment\",\"refund_status\":\"submitted\"}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ep.test/v2/shipments/shp_456/refund"))
                .andRespond(withSuccess("{\"id\":\"shp_456\"}", MediaType.APPLICATION_JSON));
        EasyPostShippingProvider easyPost = new EasyPostShippingProvider(CONFIG, builder);

        assertThat(easyPost.refund("shp_123")).isEqualTo("submitted");
        assertThatThrownBy(() -> easyPost.refund("shp_456")).hasMessageContaining("no refund status");
        server.verify();
    }

    @Test
    void failsLoudlyWhenThereAreNoRatesOrTheApiRefuses() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://ep.test/v2/shipments/x")).andRespond(withStatus(HttpStatus.NOT_FOUND));
        server.expect(requestTo("https://ep.test/v2/shipments"))
                .andRespond(withSuccess("{\"id\":\"shp_1\",\"rates\":[]}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ep.test/v2/shipments/x")).andRespond(withStatus(HttpStatus.NOT_FOUND));
        server.expect(requestTo("https://ep.test/v2/shipments")).andRespond(withStatus(HttpStatus.UNPROCESSABLE_ENTITY));
        EasyPostShippingProvider easyPost = new EasyPostShippingProvider(CONFIG, builder);

        assertThatThrownBy(() -> easyPost.buy(FROM, TO, PARCEL, BigDecimal.TEN, "x")).hasMessageContaining("no rates");
        assertThatThrownBy(() -> easyPost.buy(FROM, TO, PARCEL, BigDecimal.TEN, "x")).isInstanceOf(RuntimeException.class);
        assertThatThrownBy(() -> new EasyPostShippingProvider(new ShippingProperties.EasyPost(true, " ", CONFIG.baseUrl(), "USPS",
                Duration.ofSeconds(1), Duration.ofSeconds(1)), RestClient.builder())).hasMessageContaining("api-key");
        assertThat(CONFIG.toString()).doesNotContain("EZTK_test");
    }
}
