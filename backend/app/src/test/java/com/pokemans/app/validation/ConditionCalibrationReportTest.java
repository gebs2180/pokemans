package com.pokemans.app.validation;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestMarket;
import com.pokemans.app.TestMarket.Buyer;
import com.pokemans.app.TestMarket.Posted;
import com.pokemans.app.TestMarket.Seller;
import com.pokemans.app.TestcontainersConfiguration;
import com.pokemans.app.identity.SecurityProperties;
import com.pokemans.app.offers.FakeShippingProvider;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * The condition calibration report over stored rows. The test market's cards are assessed 50/50 at 9 and
 * 10 at confidence B, so the predicted median is 9 and the stressed median 7.
 */
@SpringBootTest(properties = "pokemans.condition.worker.enabled=false")
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, FakeShippingProvider.Config.class})
@Testcontainers(disabledWithoutDocker = true)
class ConditionCalibrationReportTest {

    private static final String REPORT = "/api/admin/validation/condition-calibration";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    @Autowired
    private JdbcTemplate jdbc;

    private TestApi api;
    private TestMarket market;

    @BeforeEach
    void setUp() {
        api = new TestApi(mvc, security);
        market = new TestMarket(api);
    }

    private record Deal(Buyer buyer, Posted card) {

        String outcomes() {
            return "/api/orgs/" + buyer.orgId() + "/deals/" + card.listingId() + "/outcomes";
        }
    }

    private Deal arrived(String name) throws Exception {
        Seller seller = market.seller();
        Posted card = market.posted(seller, name);
        Buyer buyer = market.buyer();
        api.postJson(TestMarket.accept(buyer, card), "", buyer.who()).andExpect(status().isOk());
        market.shipped(seller, card.listingId());
        api.postJson("/api/orgs/" + buyer.orgId() + "/deals/" + card.listingId() + "/received", "{}", buyer.who())
                .andExpect(status().isCreated());
        return new Deal(buyer, card);
    }

    private void graded(Deal deal, String grade, String gradedOn) throws Exception {
        String on = gradedOn == null ? "" : ",\"gradedOn\":\"" + gradedOn + "\"";
        api.postJson(deal.outcomes(), "{\"kind\":\"GRADED\",\"grader\":\"PSA\",\"certNumber\":\"" + System.nanoTime()
                + "\",\"grade\":" + grade + on + "}", deal.buyer().who()).andExpect(status().isCreated());
    }

    private static String row(Deal deal) {
        return "$.rows[?(@.cardItemId=='" + deal.card().cardId() + "')]";
    }

    @Test
    void eachReturnedGradeIsScoredAgainstTheAssessmentBeforeIt() throws Exception {
        Deal nine = arrived("Calibrated Gengar");
        graded(nine, "9", null);
        Deal five = arrived("Calibrated Pikachu");
        graded(five, "5", null);
        // Taken back: the buyer said "kept" after all, so the grade no longer counts.
        Deal retracted = arrived("Calibrated Venusaur");
        graded(retracted, "6", null);
        api.postJson(retracted.outcomes(), "{\"kind\":\"KEPT\"}", retracted.buyer().who()).andExpect(status().isCreated());
        // Graded before the card was assessed: the assessment can't have predicted it.
        Deal early = arrived("Calibrated Mew");
        graded(early, "9", "2020-01-01");

        api.get(REPORT, api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath(row(nine) + ".median").value("9"))
                .andExpect(jsonPath(row(nine) + ".stressedMedian").value("7"))
                .andExpect(jsonPath(row(nine) + ".returned").value("9"))
                .andExpect(jsonPath(row(nine) + ".withinOne").value(true))
                .andExpect(jsonPath(row(nine) + ".belowStressed").value(false))
                .andExpect(jsonPath(row(nine) + ".source").value("BUYER"))
                .andExpect(jsonPath(row(five) + ".error").value(-4))
                .andExpect(jsonPath(row(five) + ".belowStressed").value(true))
                .andExpect(jsonPath(row(retracted)).value(Matchers.empty()))
                .andExpect(jsonPath(row(early)).value(Matchers.empty()))
                .andExpect(jsonPath("$.unpredicted").value(Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.psa.n").value(Matchers.greaterThanOrEqualTo(2)));
    }

    /** A provider's stored answer, made {@code age} ago. Each test uses its own provider name, so other tests' rows don't count. */
    private void answered(Deal deal, String provider, Double psa, Double overall, boolean succeeded, String age) {
        answered(deal, provider, psa, overall, succeeded, age, jdbc.queryForObject(
                "select (basis -> 'photoIds')::text from condition_assessment where card_item_id = ?::uuid and is_current",
                String.class, deal.card().cardId().toString()));
    }

    private void answered(Deal deal, String provider, Double psa, Double overall, boolean succeeded, String age, String photoIds) {
        UUID request = UUID.randomUUID();
        String card = deal.card().cardId().toString();
        jdbc.update("""
                insert into prediction_request (id, org_id, card_item_id, provider, status, photo_ids, next_attempt_at, created_at)
                select ?, org_id, id, ?, 'DONE', '[]', now(), now() from card_item where id = ?::uuid""", request, provider, card);
        jdbc.update("""
                insert into provider_prediction (id, org_id, card_item_id, request_id, provider, photo_ids, succeeded, overall_grade,
                                                 psa_grade, created_at)
                select ?, org_id, id, ?, ?, ?::jsonb, ?, ?, ?, now() - ?::interval from card_item where id = ?::uuid""",
                UUID.randomUUID(), request, provider, photoIds, succeeded, overall, psa, age, card);
    }

    @Test
    void eachProvidersLatestAnswerBeforeTheGradeIsScoredBesideAlwaysNine() throws Exception {
        Deal seven = arrived("Scored Gengar");
        answered(seven, "SCORED", 5.0, 5.0, true, "3 days");
        answered(seven, "SCORED", 7.5, 6.0, true, "2 days");
        answered(seven, "SCORED", null, null, false, "1 day");
        // About photos since retaken: the pipeline threw it out.
        answered(seven, "SCORED", 3.0, 3.0, true, "1 hour", "[\"" + UUID.randomUUID() + "\"]");
        // The first cert was mistyped. Recorded again, it is still one card.
        graded(seven, "2", null);
        graded(seven, "7", null);
        answered(seven, "SCORED", 10.0, 10.0, true, "-1 day");
        Deal nine = arrived("Scored Pikachu");
        answered(nine, "SCORED", null, 9.0, true, "1 day");
        graded(nine, "9", null);
        // Answered after the grading date: it may have seen the slab.
        Deal late = arrived("Scored Mew");
        answered(late, "SCORED", 9.0, 9.0, true, "1 day");
        graded(late, "9", "2020-01-01");

        String scored = "$.graders[?(@.grader=='SCORED')]";
        api.get(REPORT, api.admin()).andExpect(status().isOk())
                .andExpect(jsonPath(scored + ".n").value(2))
                .andExpect(jsonPath(scored + ".score.exact").value(2))
                .andExpect(jsonPath(scored + ".score.meanAbsoluteError").value(0.25))
                .andExpect(jsonPath(scored + ".alwaysNine.exact").value(1))
                .andExpect(jsonPath(scored + ".alwaysNine.withinOne").value(1))
                .andExpect(jsonPath(scored + ".alwaysNine.meanAbsoluteError").value(1.0))
                .andExpect(jsonPath("$.graders[?(@.grader=='RAWMARK')].n").value(Matchers.not(Matchers.empty())));
    }

    @Test
    void onlyTheAdminSeesIt() throws Exception {
        Seller seller = market.seller();
        api.get(REPORT, seller.who()).andExpect(status().isForbidden());
    }
}
