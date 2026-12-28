package com.pokemans.app.offers;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestMarket;
import com.pokemans.app.TestMarket.Buyer;
import com.pokemans.app.TestMarket.Posted;
import com.pokemans.app.TestMarket.Seller;
import com.pokemans.app.TestcontainersConfiguration;
import com.pokemans.app.identity.SecurityProperties;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
 * Which emails each step of a labelled deal queues, and which waiting ones it withdraws, against the fake shipping
 * provider. Nothing is sent: the mail server's address leads nowhere, and only the queued rows are read.
 */
@SpringBootTest(properties = {"pokemans.condition.worker.enabled=false", "pokemans.notify.email.enabled=true",
        "pokemans.notify.email.api-key=re_test_key", "pokemans.notify.email.poll-interval=1h", "pokemans.notify.email.digest-cron=-",
        "pokemans.notify.email.base-url=http://127.0.0.1:9"})
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, FakeShippingProvider.Config.class})
@Testcontainers(disabledWithoutDocker = true)
class DealStepEmailsTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private FakeShippingProvider shipper;

    private TestApi api;
    private TestMarket market;
    private Seller seller;
    private Buyer buyer;
    private Posted card;

    @BeforeEach
    void setUp() throws Exception {
        shipper.failing = false;
        api = new TestApi(mvc, security);
        market = new TestMarket(api);
        String sellerSubject = "auth0|seller-" + UUID.randomUUID();
        String buyerSubject = "auth0|buyer-" + UUID.randomUUID();
        seller = market.seller(sellerSubject);
        buyer = market.buyer(buyerSubject);
        login(sellerSubject);
        login(buyerSubject);
        card = market.posted(seller, "Emailed Card");
    }

    /** Signs in with an email claim, so the address is synced. */
    private void login(String subject) throws Exception {
        String email = subject.substring(subject.indexOf('|') + 1) + "@example.com";
        mvc.perform(get("/api/me").with(jwt().jwt(b -> b.subject(subject).claim("email", email).claim(security.mfaClaim(), true))))
                .andExpect(status().isOk());
    }

    private void take() throws Exception {
        api.postJson(TestMarket.accept(buyer, card), "", buyer.who()).andExpect(status().isOk());
    }

    private void seller(String step) throws Exception {
        api.postJson("/api/orgs/" + seller.orgId() + "/listings/" + card.listingId() + step, "", seller.who()).andExpect(status().isOk());
    }

    private void buyer(String step, String body) throws Exception {
        api.postJson("/api/orgs/" + buyer.orgId() + "/deals/" + card.listingId() + step, body, buyer.who()).andExpect(status().isCreated());
    }

    private void cancel() throws Exception {
        api.postJson("/api/admin/deals/" + card.listingId() + "/cancel", "{\"reason\":\"the seller lost it\"}", api.admin())
                .andExpect(status().isOk());
    }

    private List<Map<String, Object>> emails(String template) {
        return jdbc.queryForList("select * from email_message where listing_id = ?::uuid and template = ? order by dedupe_key",
                card.listingId(), template);
    }

    private Map<String, Object> email(String template) {
        List<Map<String, Object>> rows = emails(template);
        assertThat(rows).as(template).hasSize(1);
        return rows.getFirst();
    }

    private static String text(Map<String, Object> email) {
        return (String) email.get("text_body");
    }

    @Test
    void theSellerIsToldToShipOnlyOnceTheLabelIsBought() throws Exception {
        shipper.failing = true;
        take();

        assertThat(emails("LABEL_READY")).isEmpty();
        assertThat(email("SALE_TAKEN").get("status")).isEqualTo("PENDING");
        assertThat(text(email("SALE_TAKEN"))).contains("Don't ship the card until the label shows");

        shipper.failing = false;
        String retry = "/api/orgs/" + buyer.orgId() + "/deals/" + card.listingId() + "/label";
        api.postJson(retry, "", buyer.who()).andExpect(status().is2xxSuccessful());

        assertThat(email("SALE_TAKEN").get("status")).isEqualTo("CANCELLED");
        assertThat(email("LABEL_READY").get("status")).isEqualTo("PENDING");
        assertThat(text(email("LABEL_READY"))).contains("shipping label is on the card's page").contains("ship it within 3 days");
    }

    @Test
    void aLabelBoughtAtOnceSendsOneEmailNotTwo() throws Exception {
        take();

        assertThat(email("SALE_TAKEN").get("status")).isEqualTo("CANCELLED");
        assertThat(email("LABEL_READY").get("status")).isEqualTo("PENDING");
    }

    @Test
    void aReturnTellsTheSellerWhy() throws Exception {
        take();
        seller("/shipped");
        buyer("/returned", "{\"reason\":\"DOES_NOT_MATCH_PHOTOS\",\"note\":\"a crease\"}");

        assertThat(text(email("CARD_RETURNED"))).contains("sending your").contains("They don't owe you anything for it.")
                .doesNotContain("a crease").doesNotContain("null");
        assertThat(email("LABEL_READY").get("status")).isEqualTo("CANCELLED");
    }

    @Test
    void aCancelledDealTellsBothSides() throws Exception {
        take();
        cancel();

        assertThat(emails("DEAL_CANCELLED")).hasSize(2).allSatisfy(e -> assertThat(text(e)).contains("the seller lost it")
                .doesNotContain("payment was already recorded"));
        assertThat(emails("DEAL_CANCELLED")).extracting(DealStepEmailsTest::text)
                .anySatisfy(t -> assertThat(t).contains("Don't ship it", "If the buyer already paid you, contact us"))
                .anySatisfy(t -> assertThat(t).contains("You don't owe anything for it", "If you already paid the seller, contact us"));
        assertThat(emails("DEAL_CANCELLED")).extracting(e -> e.get("recipient_email")).doesNotHaveDuplicates().doesNotContainNull();
        assertThat(email("LABEL_READY").get("status")).isEqualTo("CANCELLED");
    }

    /** The admin can record an arrival for the buyer, so the email doesn't say who did. */
    @Test
    void thePaymentEmailDoesNotCreditTheBuyerWithAnArrivalTheAdminRecorded() throws Exception {
        take();
        api.postJson("/api/admin/deals/" + card.listingId() + "/received?buyerOrgId=" + buyer.orgId(), "{\"note\":\"handed over\"}", api.admin())
                .andExpect(status().isCreated());

        assertThat(text(email("PAYMENT_DUE"))).contains("is recorded as arrived").doesNotContain("You recorded");
    }

    @Test
    void aPaymentConfirmedBeforeArrivalLeavesNothingDue() throws Exception {
        take();
        seller("/shipped");
        seller("/payment-confirmed");
        buyer("/received", "{}");

        assertThat(text(email("CARD_ARRIVED"))).contains("already said you got paid").doesNotContain("owe you");
        assertThat(emails("PAYMENT_DUE")).isEmpty();
        assertThat(emails("PAYMENT_REMINDER")).isEmpty();

        buyer("/paid", "{\"pricePaid\":1,\"note\":\"as agreed\"}");
        assertThat(emails("BUYER_PAID")).isEmpty();
    }

    @Test
    void anUndoneDealSaysPaidMoneyIsNotSentBackByItself() throws Exception {
        take();
        seller("/shipped");
        seller("/payment-confirmed");
        buyer("/returned", "{\"reason\":\"DOES_NOT_MATCH_PHOTOS\",\"note\":\"a crease\"}");

        assertThat(text(email("CARD_RETURNED"))).contains("nothing is sent back automatically").doesNotContain("don't owe");
    }

    @Test
    void aDealCancelledAfterPaymentTellsBothSidesAboutTheMoney() throws Exception {
        take();
        seller("/shipped");
        seller("/payment-confirmed");
        cancel();

        assertThat(emails("DEAL_CANCELLED")).hasSize(2)
                .allSatisfy(e -> assertThat(text(e)).contains("nothing is sent back automatically").doesNotContain("don't owe"));
    }
}
