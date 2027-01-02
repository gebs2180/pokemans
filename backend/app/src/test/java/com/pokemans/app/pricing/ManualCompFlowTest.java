package com.pokemans.app.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestcontainersConfiguration;
import com.pokemans.app.identity.SecurityProperties;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Testcontainers;

/** The pilot route: a reviewer enters sold comps by hand, refreshes, and sees the card's price tables. */
@SpringBootTest(properties = "pokemans.condition.worker.enabled=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@Testcontainers(disabledWithoutDocker = true)
class ManualCompFlowTest {

    private static final LocalDate TODAY = LocalDate.now(ZoneOffset.UTC);

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    @Autowired
    private PriceSnapshotService snapshots;

    private TestApi api;
    private String orgId;

    @BeforeEach
    void setUp() throws Exception {
        api = new TestApi(mvc, security);
        orgId = api.collectorOrg("Manual Comps " + UUID.randomUUID(), "auth0|manual-" + UUID.randomUUID());
    }

    private String identified(String name, LocalDate released) throws Exception {
        String cardId = api.card(orgId, name, api.admin());
        String json = "{\"provider\":\"MANUAL\",\"language\":\"en\",\"edition\":\"UNLIMITED\",\"variant\":\"HOLO\","
                + "\"setName\":\"Manual Set " + released.getYear() + "\",\"setReleaseDate\":\"" + released + "\","
                + "\"number\":\"" + UUID.randomUUID().toString().substring(0, 6) + "\",\"name\":\"" + name + "\"}";
        return TestApi.read(api.postJson("/api/admin/orgs/" + orgId + "/cards/" + cardId + "/identifications",
                json, api.admin()).andExpect(status().isCreated()), "$.current.card.id");
    }

    private static String graded(String company, String grade, String price, int daysAgo, String url) {
        return "{\"gradingCompany\":\"" + company + "\",\"grade\":" + grade + ",\"price\":" + price + ",\"soldOn\":\""
                + TODAY.minusDays(daysAgo) + "\",\"listingType\":\"AUCTION\",\"marketplace\":\"eBay\""
                + (url == null ? "" : ",\"url\":\"" + url + "\"") + "}";
    }

    @Test
    void enteredCompsArePricedPerGrader() throws Exception {
        String card = identified("Manual Target", LocalDate.of(2005, 8, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        String listing = "https://www.ebay.com/itm/" + UUID.randomUUID();

        api.postJson(comps, graded("PSA", "10", "500", 3, listing), api.admin()).andExpect(status().isCreated())
                .andExpect(jsonPath("$.source").value("MANUAL"))
                .andExpect(jsonPath("$.licence").value("manual entry"))
                .andExpect(jsonPath("$.details.marketplace").value("eBay"));
        api.postJson(comps, graded("PSA", "10", "520", 9, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "2", "20", 5, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "4", "60", 6, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("CGC", "9.5", "300", 4, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, "{\"rawCondition\":\"DAMAGED\",\"price\":5,\"soldOn\":\"" + TODAY.minusDays(2)
                + "\",\"listingType\":\"FIXED_PRICE\",\"marketplace\":\"TCGplayer\"}", api.admin()).andExpect(status().isCreated());

        // Refused: the same listing twice, a future sale, a sale both graded and raw, a grade with no grader.
        api.postJson(comps, graded("PSA", "10", "500", 3, listing), api.admin()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail", containsString("already recorded")));
        api.postJson(comps, graded("PSA", "10", "500", -2, null), api.admin()).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail", containsString("in the future")));
        api.postJson(comps, "{\"gradingCompany\":\"PSA\",\"grade\":9,\"rawCondition\":\"DAMAGED\",\"price\":5,\"soldOn\":\""
                + TODAY + "\",\"listingType\":\"AUCTION\",\"marketplace\":\"eBay\"}", api.admin()).andExpect(status().isBadRequest());
        api.postJson(comps, "{\"grade\":9,\"price\":5,\"soldOn\":\"" + TODAY + "\",\"listingType\":\"AUCTION\",\"marketplace\":\"eBay\"}",
                api.admin()).andExpect(status().isBadRequest());
        // An asking price has no sold date, so it can't be entered.
        api.postJson(comps, "{\"gradingCompany\":\"PSA\",\"grade\":9,\"price\":5,\"listingType\":\"AUCTION\",\"marketplace\":\"eBay\"}",
                api.admin()).andExpect(status().isBadRequest());

        // Before a refresh: comps listed, no tables yet.
        api.get("/api/admin/catalog-cards/" + card + "/prices", api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath("$.comps.length()").value(6))
                .andExpect(jsonPath("$.tables.length()").value(0));

        // PSA: 2, 4 and 10 observed, the rest of 3-9 interpolated, 1 stepped down with the card ladder (2 to 4; from
        // parameter set 1.4.0 a step up to 10 is left out of it). CGC: only a 9.5 (folded to 9), so 1-8 need an era ratio: skipped.
        api.postJson("/api/admin/catalog-cards/" + card + "/prices/refresh", "", api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath("$.tables.length()").value(1))
                .andExpect(jsonPath("$.tables[0].gradingCompany").value("PSA"))
                .andExpect(jsonPath("$.tables[0].grades.length()").value(11))
                .andExpect(jsonPath("$.tables[0].grades[0].grade").value("U"))
                .andExpect(jsonPath("$.tables[0].grades[0].price").value(5))
                .andExpect(jsonPath("$.tables[0].grades[10].grade").value("10"))
                .andExpect(jsonPath("$.tables[0].grades[10].method").value("OBSERVED"))
                .andExpect(jsonPath("$.tables[0].grades[10].n").value(2))
                .andExpect(jsonPath("$.tables[0].grades[5].method").value("INTERPOLATED"))
                .andExpect(jsonPath("$.tables[0].grades[5].basis", org.hamcrest.Matchers.contains("4", "10")))
                .andExpect(jsonPath("$.skipped", hasItem(containsString("CGC: No era step-down ratio"))));

        // The table is kept: reading it again needs no refresh.
        String setId = TestApi.read(api.get("/api/admin/catalog-cards/" + card + "/prices", api.admin()), "$.tables[0].snapshotSetId");
        assertThat(UUID.fromString(setId)).isNotNull();
    }

    @Test
    void aSpreadOfGradesIsEnoughWithoutLowGradeSales() throws Exception {
        // Sales at 10, 8 and 6 only, in an era with no step-down ratios: grades below 6 step down with the card's own ladder,
        // the 6-to-8 step, since from parameter set 1.4.0 the step up to 10 is left out of it: sqrt(300 / 400).
        String card = identified("Manual Spread", LocalDate.of(2022, 6, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        api.postJson(comps, graded("PSA", "10", "1000", 3, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "8", "400", 4, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "6", "300", 5, null), api.admin()).andExpect(status().isCreated());

        api.postJson("/api/admin/catalog-cards/" + card + "/prices/refresh", "", api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath("$.skipped.length()").value(0))
                .andExpect(jsonPath("$.tables[0].grades[5].method").value("CARD_STEP_DOWN"))
                .andExpect(jsonPath("$.tables[0].grades[5].stepDownRatio").value(0.866025))
                .andExpect(jsonPath("$.tables[0].grades[1].method").value("CARD_STEP_DOWN"))
                .andExpect(jsonPath("$.tables[0].grades[9].method").value("INTERPOLATED"));
    }

    @Test
    void listingLinksAreCheckedAndOneEbayItemIsOneSale() throws Exception {
        String card = identified("Manual Links", LocalDate.of(2005, 8, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        long item = 100_000_000_000L + (long) (Math.random() * 1_000_000_000L);

        api.postJson(comps, graded("PSA", "9", "100", 3, "javascript:alert(1)"), api.admin()).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail", containsString("http or https")));
        api.postJson(comps, graded("PSA", "9", "100", 3, "ftp://example.com/x"), api.admin()).andExpect(status().isBadRequest());
        // Above the stored precision: refused up front, not a database error.
        api.postJson(comps, graded("PSA", "9", "123456789012", 3, null), api.admin()).andExpect(status().isBadRequest());
        api.postJson(comps, graded("PSA", "9", "10.001", 3, null), api.admin()).andExpect(status().isBadRequest());

        api.postJson(comps, graded("PSA", "9", "100", 3, "https://www.ebay.com/itm/" + item + "?_trksid=abc"), api.admin())
                .andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "9", "100", 3, "https://www.ebay.com/itm/Charizard-PSA-9/" + item + "#seller"), api.admin())
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail", containsString("already recorded")));
    }

    @Test
    void aCsvWithoutLinksImportedTwiceCountsEachSaleOnce() throws Exception {
        String card = identified("Manual Twice", LocalDate.of(2005, 8, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        String damaged = "{\"rawCondition\":\"DAMAGED\",\"price\":5,\"soldOn\":\"" + TODAY.minusDays(3)
                + "\",\"listingType\":\"AUCTION\",\"marketplace\":\"eBay\"}";
        List<String> rows = List.of(graded("PSA", "9", "100", 3, null), graded("PSA", "9", "100", 4, null), graded("PSA", "9", "101", 3, null),
                graded("PSA", "9.5", "100", 3, null), graded("CGC", "9", "100", 3, null), damaged,
                graded("PSA", "9", "100", 3, null).replace("AUCTION", "FIXED_PRICE"));
        for (String row : rows) {
            api.postJson(comps, row, api.admin()).andExpect(status().isCreated());
        }
        for (String row : rows) {
            api.postJson(comps, row, api.admin()).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.detail", containsString("already recorded")));
        }
        api.postJson(comps, rows.getFirst().replace("eBay", "EBAY"), api.admin()).andExpect(status().isConflict());
        // Two rows of one file alike in every field are two sales: the second says so, and importing them again adds none.
        String second = rows.getFirst().replace("}", ",\"copy\":2}");
        api.postJson(comps, second, api.admin()).andExpect(status().isCreated());
        api.postJson(comps, rows.getFirst(), api.admin()).andExpect(status().isConflict());
        api.postJson(comps, second, api.admin()).andExpect(status().isConflict());
        // The same sale of another card is its own.
        String other = identified("Manual Other", LocalDate.of(2005, 8, 1));
        api.postJson("/api/admin/catalog-cards/" + other + "/comps", rows.getFirst(), api.admin()).andExpect(status().isCreated());

        api.get("/api/admin/catalog-cards/" + card + "/prices", api.admin()).andExpect(jsonPath("$.comps.length()").value(rows.size() + 1));
    }

    /** The same file imported again with its links filled in, or the other way round, adds nothing. */
    @Test
    void aSaleEnteredOnceWithItsLinkAndOnceWithoutIsOneSale() throws Exception {
        String card = identified("Manual Linked Later", LocalDate.of(2005, 8, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        String link = "https://example.com/sold/" + UUID.randomUUID();

        api.postJson(comps, graded("PSA", "9", "100", 3, null), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "9", "100", 3, link), api.admin()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail", containsString("already recorded without a link")));
        // Anything different is another sale.
        api.postJson(comps, graded("PSA", "9", "101", 3, link), api.admin()).andExpect(status().isCreated());

        api.postJson(comps, graded("PSA", "8", "60", 3, link + "-a"), api.admin()).andExpect(status().isCreated());
        api.postJson(comps, graded("PSA", "8", "60", 3, null), api.admin()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail", containsString("add its link")));
        // Two links are two sales, however alike.
        api.postJson(comps, graded("PSA", "8", "60", 3, link + "-b"), api.admin()).andExpect(status().isCreated());

        api.get("/api/admin/catalog-cards/" + card + "/prices", api.admin()).andExpect(jsonPath("$.comps.length()").value(4));
    }

    @Test
    void aLinkStoredForAnotherCardOrPriceIsAnErrorNotADuplicate() throws Exception {
        String wrong = "/api/admin/catalog-cards/" + identified("Manual Wrong", LocalDate.of(2005, 8, 1)) + "/comps";
        String right = "/api/admin/catalog-cards/" + identified("Manual Right", LocalDate.of(2005, 8, 1)) + "/comps";
        String url = "https://example.com/sold/" + UUID.randomUUID();
        api.postJson(wrong, graded("PSA", "9", "100", 3, url), api.admin()).andExpect(status().isCreated());

        api.postJson(right, graded("PSA", "9", "100", 3, url), api.admin()).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail", containsString("another card")));
        api.postJson(wrong, graded("PSA", "9", "110", 3, url), api.admin()).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail", containsString("different grade, price or date")));
        api.postJson(wrong, graded("PSA", "9.0", "100.00", 3, url), api.admin()).andExpect(status().isConflict());
    }

    @Test
    void saleKeysIgnoreTrackingButKeepOtherListingsApart() {
        assertThat(PricingController.saleKey(java.net.URI.create("https://www.ebay.com/itm/123456789012?hash=x&_trkparms=y")))
                .isEqualTo("ebay:123456789012");
        assertThat(PricingController.saleKey(java.net.URI.create("https://EBAY.co.uk/itm/some-title/123456789012/")))
                .isEqualTo("ebay:123456789012");
        assertThat(PricingController.saleKey(java.net.URI.create("https://www.tcgplayer.com/product/1?Condition=Lightly#top")))
                .isEqualTo("url:https://www.tcgplayer.com/product/1?Condition=Lightly");
        assertThat(PricingController.saleKey(java.net.URI.create("https://notebay.com/itm/123456789012")))
                .startsWith("url:");
    }

    @Test
    void aTableNoRefreshHasReplacedKeepsItsPricesAtLowerConfidence() throws Exception {
        // Priced 40 days ago and never replaced: still served, but 40 days is past the 7-day grace and into
        // the second 30-day period, so every grade has dropped two levels (A at pricing, C today).
        String card = identified("Manual Stale", LocalDate.of(2005, 8, 1));
        String comps = "/api/admin/catalog-cards/" + card + "/comps";
        for (int i = 0; i < 10; i++) {
            api.postJson(comps, graded("PSA", "10", "1000", 41 + i, null), api.admin()).andExpect(status().isCreated());
            api.postJson(comps, graded("PSA", "8", "400", 41 + i, null), api.admin()).andExpect(status().isCreated());
            api.postJson(comps, graded("PSA", "6", "300", 41 + i, null), api.admin()).andExpect(status().isCreated());
        }
        snapshots.snapshotAll(TODAY.minusDays(40));

        api.get("/api/admin/catalog-cards/" + card + "/prices", api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath("$.tables[0].asOf").value(TODAY.minusDays(40).toString()))
                .andExpect(jsonPath("$.tables[0].daysOld").value(40))
                .andExpect(jsonPath("$.tables[0].staleLevels").value(2))
                .andExpect(jsonPath("$.tables[0].grades[10].price").value(1000))
                .andExpect(jsonPath("$.tables[0].grades[10].pricedConfidence").value("A"))
                .andExpect(jsonPath("$.tables[0].grades[10].confidence").value("C"));
    }

    @Test
    void onlyAdminsAndOnlyKnownCards() throws Exception {
        String card = identified("Manual Guarded", LocalDate.of(2005, 8, 1));
        api.get("/api/admin/catalog-cards/" + card + "/prices", api.user("auth0|not-admin-" + UUID.randomUUID(), List.of()))
                .andExpect(status().isForbidden());
        api.get("/api/admin/catalog-cards/" + UUID.randomUUID() + "/prices", api.admin()).andExpect(status().isNotFound());
    }
}
