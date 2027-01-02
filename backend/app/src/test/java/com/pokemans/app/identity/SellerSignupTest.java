package com.pokemans.app.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestcontainersConfiguration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Self-serve seller sign-up through a waitlist (Zach, 2026-12-09), with the switch on: two let in a day, three new
 * self-serve cards a day between them.
 */
@SpringBootTest(properties = {"pokemans.condition.worker.enabled=false", "pokemans.signup.self-serve=true",
        "pokemans.signup.auto-admit-per-day=2", "pokemans.signup.self-serve-cards-per-day=3"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@Testcontainers(disabledWithoutDocker = true)
class SellerSignupTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    @Autowired
    private JdbcTemplate jdbc;

    private TestApi api;

    @BeforeEach
    void setUp() {
        api = new TestApi(mvc, security);
        // The daily numbers count every self-serve sign-up and card today; each test starts from none. The orgs stay,
        // counting from now on as invited ones.
        jdbc.update("delete from seller_decision");
        jdbc.update("delete from seller_application");
    }

    /** A login whose access token carries a verified email, as our Auth0 Action sets it. */
    private JwtRequestPostProcessor person() {
        String id = UUID.randomUUID().toString();
        return jwt().jwt(b -> b.subject("auth0|signup-" + id).claim("email", id + "@example.com").claim(security.rolesClaim(), List.of()))
                .authorities(new RoleClaimConverter(security)::convert);
    }

    private static String start(boolean training) {
        return "{\"orgName\":\"Sam's cards\",\"termsVersion\":\"" + Consents.SELLER_TERMS_VERSION + "\",\"trainingOptIn\":" + training
                + ",\"trainingVersion\":\"" + Consents.TRAINING_VERSION + "\"}";
    }

    private String signUp(JwtRequestPostProcessor who, String expectedStatus) throws Exception {
        return TestApi.read(api.postJson("/api/me/selling", start(false), who)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value(expectedStatus)), "$.orgId");
    }

    private String waitingRequest(String orgId) {
        return jdbc.queryForObject("select id::text from seller_application where org_id = ?::uuid", String.class, orgId);
    }

    private String collection(String orgId, JwtRequestPostProcessor who) throws Exception {
        return TestApi.read(api.get("/api/orgs/" + orgId + "/collections", who), "$[0].id");
    }

    private org.springframework.test.web.servlet.ResultActions addCard(String orgId, JwtRequestPostProcessor who) throws Exception {
        return api.postJson("/api/orgs/" + orgId + "/collections/" + collection(orgId, who) + "/cards",
                "{\"label\":\"Pikachu\",\"lot\":false,\"quantity\":1}", who);
    }

    private List<Map<String, Object>> decisionEmails(String request) {
        return jdbc.queryForList("select * from email_message where dedupe_key = ?", "SELLER_DECISION:" + request);
    }

    @Test
    void aLoginWithoutAVerifiedEmailCantStart() throws Exception {
        JwtRequestPostProcessor noEmail = api.user("auth0|no-email-" + UUID.randomUUID(), List.of());
        api.get("/api/me/selling", noEmail)
                .andExpect(jsonPath("$.open").value(true))
                .andExpect(jsonPath("$.emailVerified").value(false))
                .andExpect(jsonPath("$.status").value("NOT_STARTED"));
        api.postJson("/api/me/selling", start(false), noEmail)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value(containsString("Verify your email")));

        String id = UUID.randomUUID().toString();
        JwtRequestPostProcessor unverified = jwt().jwt(b -> b.subject("auth0|unverified-" + id).claim("email", id + "@example.com")
                .claim("email_verified", false).claim(security.rolesClaim(), List.of())).authorities(new RoleClaimConverter(security)::convert);
        api.postJson("/api/me/selling", start(false), unverified).andExpect(status().isForbidden());
        api.get("/api/me", unverified).andExpect(jsonPath("$.memberships").isEmpty());
    }

    @Test
    void theFirstFewADayAreLetInAndTheRestWait() throws Exception {
        JwtRequestPostProcessor first = person();
        api.get("/api/me/selling", first)
                .andExpect(jsonPath("$.status").value("NOT_STARTED"))
                .andExpect(jsonPath("$.emailVerified").value(true))
                .andExpect(jsonPath("$.terms.version").value(Consents.SELLER_TERMS_VERSION))
                .andExpect(jsonPath("$.training.version").value(Consents.TRAINING_VERSION));
        String firstOrg = signUp(first, "ADMITTED");
        signUp(person(), "ADMITTED");
        JwtRequestPostProcessor third = person();
        String thirdOrg = signUp(third, "WAITING");

        // They own a collector org, accepted the seller terms, and have a binder ready.
        api.get("/api/me", first)
                .andExpect(jsonPath("$.selfServe").value(true))
                .andExpect(jsonPath("$.memberships[0].orgId").value(firstOrg))
                .andExpect(jsonPath("$.memberships[0].orgType").value("COLLECTOR"))
                .andExpect(jsonPath("$.memberships[0].role").value("COLLECTOR"))
                .andExpect(jsonPath("$.memberships[0].waitlist").isEmpty());
        api.get("/api/orgs/" + firstOrg + "/consent", first).andExpect(jsonPath("$.acceptedAt").isNotEmpty());
        addCard(firstOrg, first).andExpect(status().isCreated());

        api.get("/api/me", third).andExpect(jsonPath("$.memberships[0].waitlist").value("WAITING"));
        api.get("/api/me/selling", third).andExpect(jsonPath("$.status").value("WAITING"));

        // Signing up again is refused: they already have an account.
        api.postJson("/api/me/selling", start(false), first).andExpect(status().isConflict());

        // The admin sees the one waiting, and the automatic admits as answered.
        api.get("/api/admin/sellers", api.admin())
                .andExpect(jsonPath("$[0].orgId").value(thirdOrg))
                .andExpect(jsonPath("$[0].admitted").isEmpty())
                .andExpect(jsonPath("$[0].email").value(containsString("@example.com")))
                .andExpect(jsonPath("$[1].admitted").value(true))
                .andExpect(jsonPath("$[1].automatic").value(true));
    }

    @Test
    void aWaitingOrgAddsNoCardsAndUploadsNoPhotos() throws Exception {
        signUp(person(), "ADMITTED");
        signUp(person(), "ADMITTED");
        JwtRequestPostProcessor waiting = person();
        String orgId = signUp(waiting, "WAITING");

        addCard(orgId, waiting)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value(SellerSignup.WAITLIST));

        // A card the admin added for them still takes no photos from them.
        String cardId = TestApi.read(addCard(orgId, api.admin()).andExpect(status().isCreated()), "$.id");
        api.postJson("/api/orgs/" + orgId + "/cards/" + cardId + "/photos",
                        "{\"side\":\"FRONT\",\"contentType\":\"image/png\",\"sizeBytes\":1000}", waiting)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value(SellerSignup.WAITLIST));

        // Once let in, both work.
        api.postJson("/api/admin/sellers/" + waitingRequest(orgId) + "/admit", "", api.admin()).andExpect(status().isOk());
        addCard(orgId, waiting).andExpect(status().isCreated());
        api.postJson("/api/orgs/" + orgId + "/cards/" + cardId + "/photos",
                "{\"side\":\"FRONT\",\"contentType\":\"image/png\",\"sizeBytes\":1000}", waiting).andExpect(status().isCreated());
    }

    @Test
    void theAdminAdmitsOneOrManyAndDeclinesWithAReason() throws Exception {
        signUp(person(), "ADMITTED");
        signUp(person(), "ADMITTED");
        JwtRequestPostProcessor a = person();
        JwtRequestPostProcessor b = person();
        JwtRequestPostProcessor c = person();
        JwtRequestPostProcessor d = person();
        String ra = waitingRequest(signUp(a, "WAITING"));
        String rb = waitingRequest(signUp(b, "WAITING"));
        String rc = waitingRequest(signUp(c, "WAITING"));
        String declinedOrg = signUp(d, "WAITING");
        String rd = waitingRequest(declinedOrg);

        // Not for sellers.
        api.postJson("/api/admin/sellers/" + ra + "/admit", "", a).andExpect(status().isForbidden());

        // One at a time; answering twice is a 409, and the person is emailed once.
        api.postJson("/api/admin/sellers/" + ra + "/admit", "", api.admin())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.admitted").value(true))
                .andExpect(jsonPath("$.automatic").value(false));
        assertThat(jdbc.queryForObject("select decided_by from seller_decision where application_id = ?::uuid", UUID.class, ra)).isNotNull();
        api.postJson("/api/admin/sellers/" + ra + "/admit", "", api.admin()).andExpect(status().isConflict());
        api.get("/api/me/selling", a).andExpect(jsonPath("$.status").value("ADMITTED"));
        assertThat(decisionEmails(ra)).hasSize(1);
        assertThat(decisionEmails(ra).get(0).get("subject").toString()).contains("You're in");

        // Many at once, all or none: one already answered refuses the lot.
        api.postJson("/api/admin/sellers/admit", "{\"ids\":[\"" + rb + "\",\"" + ra + "\"]}", api.admin()).andExpect(status().isConflict());
        api.get("/api/me/selling", b).andExpect(jsonPath("$.status").value("WAITING"));
        api.postJson("/api/admin/sellers/admit", "{\"ids\":[\"" + rb + "\",\"" + rc + "\"]}", api.admin())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));
        api.get("/api/me/selling", b).andExpect(jsonPath("$.status").value("ADMITTED"));
        api.get("/api/me/selling", c).andExpect(jsonPath("$.status").value("ADMITTED"));
        api.postJson("/api/admin/sellers/admit", "{\"ids\":[]}", api.admin()).andExpect(status().isBadRequest());

        // A decline needs a reason, which the person sees and is emailed.
        api.postJson("/api/admin/sellers/" + rd + "/decline", "{\"note\":\" \"}", api.admin()).andExpect(status().isBadRequest());
        api.postJson("/api/admin/sellers/" + rd + "/decline", "{\"note\":\"We only take collectors in the US for now.\"}", api.admin())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.admitted").value(false));
        api.postJson("/api/admin/sellers/" + rd + "/decline", "{\"note\":\"again\"}", api.admin()).andExpect(status().isConflict());
        api.postJson("/api/admin/sellers/" + rd + "/admit", "", api.admin()).andExpect(status().isConflict());
        api.get("/api/me/selling", d)
                .andExpect(jsonPath("$.status").value("DECLINED"))
                .andExpect(jsonPath("$.note").value("We only take collectors in the US for now."));
        api.get("/api/me", d).andExpect(jsonPath("$.memberships[0].waitlist").value("DECLINED"));
        assertThat(decisionEmails(rd).get(0).get("text_body").toString()).contains("We only take collectors in the US for now.");
        addCard(declinedOrg, d).andExpect(status().isForbidden());

        api.postJson("/api/admin/sellers/" + UUID.randomUUID() + "/admit", "", api.admin()).andExpect(status().isNotFound());
    }

    private static final String BUY = "{\"name\":\"Sam buys\",\"version\":\"" + Consents.BUYER_TERMS_VERSION + "\",\"shipTo\":"
            + com.pokemans.app.TestMarket.SHIP_TO + "}";

    @Test
    void aDeclinedSellerCantAskToBuyUnlessAnotherOrgLetThemIn() throws Exception {
        signUp(person(), "ADMITTED");
        signUp(person(), "ADMITTED");
        JwtRequestPostProcessor who = person();
        String request = waitingRequest(signUp(who, "WAITING"));
        api.postJson("/api/admin/sellers/" + request + "/decline", "{\"note\":\"Not now.\"}", api.admin()).andExpect(status().isOk());

        api.postJson("/api/me/buying", BUY, who)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value(Buying.DECLINED_SELLER));
        // Nothing of the request is kept.
        api.get("/api/me/buying", who).andExpect(jsonPath("$.status").value("NOT_STARTED"));
        api.get("/api/me", who).andExpect(jsonPath("$.memberships.length()").value(1));

        // Invited into another org since: that one is in good standing, so they may ask.
        String invitedOrg = TestApi.read(api.postJson("/api/admin/orgs", "{\"name\":\"Shop\",\"type\":\"COLLECTOR\"}", api.admin()), "$.id");
        String token = TestApi.read(api.postJson("/api/admin/orgs/" + invitedOrg + "/invites", "{}", api.admin()), "$.token");
        api.postJson("/api/invites/" + token + "/accept", "", who).andExpect(status().isOk());
        api.postJson("/api/me/buying", BUY, who).andExpect(status().isCreated());
    }

    @Test
    void aSellerDeclinedAfterAskingToBuyCantAskAgain() throws Exception {
        signUp(person(), "ADMITTED");
        signUp(person(), "ADMITTED");
        JwtRequestPostProcessor who = person();
        String request = waitingRequest(signUp(who, "WAITING"));
        String buyerOrg = TestApi.read(api.postJson("/api/me/buying", BUY, who).andExpect(status().isCreated()), "$.orgId");
        String buying = jdbc.queryForObject("select id::text from buyer_application where org_id = ?::uuid", String.class, buyerOrg);
        api.postJson("/api/admin/buyers/" + buying + "/decline", "{\"note\":\"No.\"}", api.admin()).andExpect(status().isOk());
        api.postJson("/api/admin/sellers/" + request + "/decline", "{\"note\":\"No.\"}", api.admin()).andExpect(status().isOk());

        // The buyer org they already have doesn't count as good standing.
        api.postJson("/api/me/buying", BUY, who)
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.detail").value(Buying.DECLINED_SELLER));
    }

    @Test
    void selfServeSellersShareOneDailyCardCapAndInvitedOnesDont() throws Exception {
        JwtRequestPostProcessor one = person();
        JwtRequestPostProcessor two = person();
        String oneOrg = signUp(one, "ADMITTED");
        String twoOrg = signUp(two, "ADMITTED");
        addCard(oneOrg, one).andExpect(status().isCreated());
        addCard(oneOrg, one).andExpect(status().isCreated());
        addCard(twoOrg, two).andExpect(status().isCreated());
        addCard(twoOrg, two)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value(containsString("Try again tomorrow")));
        addCard(oneOrg, one).andExpect(status().isTooManyRequests());

        String invited = "auth0|invited-" + UUID.randomUUID();
        String invitedOrg = api.collectorOrg("Invited " + UUID.randomUUID(), invited);
        api.card(invitedOrg, "Mew", api.user(invited, List.of()));
    }

    @Test
    void theTrainingOptInIsRecordedOnlyWhenTicked() throws Exception {
        JwtRequestPostProcessor yes = person();
        JwtRequestPostProcessor no = person();
        String yesOrg = TestApi.read(api.postJson("/api/me/selling", start(true), yes).andExpect(status().isCreated()), "$.orgId");
        String noOrg = TestApi.read(api.postJson("/api/me/selling", start(false), no).andExpect(status().isCreated()), "$.orgId");

        String sql = "select terms_version, terms_sha256, accepted_at from consent_record where org_id = ?::uuid and terms_version = ?";
        List<Map<String, Object>> ticked = jdbc.queryForList(sql, yesOrg, Consents.TRAINING_VERSION);
        assertThat(ticked).hasSize(1);
        assertThat(ticked.get(0).get("terms_sha256")).isEqualTo(Consents.training().sha256());
        assertThat(ticked.get(0).get("accepted_at")).isNotNull();
        assertThat(jdbc.queryForList(sql, noOrg, Consents.TRAINING_VERSION)).isEmpty();

        api.get("/api/admin/sellers", api.admin())
                .andExpect(jsonPath("$[?(@.orgId == '" + yesOrg + "')].trainingOptIn").value(true))
                .andExpect(jsonPath("$[?(@.orgId == '" + noOrg + "')].trainingOptIn").value(false));

        // Ticked against wording they weren't shown: refused, and nothing is kept.
        JwtRequestPostProcessor stale = person();
        api.postJson("/api/me/selling", start(true).replace(Consents.TRAINING_VERSION, "training-old"), stale)
                .andExpect(status().isConflict());
        api.get("/api/me", stale).andExpect(jsonPath("$.memberships").isEmpty());
    }

    @Test
    void theAdminCanHardDeleteAJunkSelfServeOrg() throws Exception {
        signUp(person(), "ADMITTED");
        signUp(person(), "ADMITTED");
        String orgId = signUp(person(), "WAITING");
        api.postJson("/api/admin/sellers/" + waitingRequest(orgId) + "/decline", "{\"note\":\"Junk\"}", api.admin()).andExpect(status().isOk());

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/admin/orgs/" + orgId)
                .param("confirm", "Sam's cards").with(api.admin())).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select count(*) from org where id = ?::uuid", Integer.class, orgId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from seller_application where org_id = ?::uuid", Integer.class, orgId)).isZero();
    }

    @Test
    void signingUpTwiceAtOnceOpensOneOrg() throws Exception {
        for (int round = 0; round < 15; round++) {
            JwtRequestPostProcessor who = person();
            List<Callable<Integer>> calls = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                calls.add(() -> mvc.perform(post("/api/me/selling").with(who).contentType(MediaType.APPLICATION_JSON).content(start(false)))
                        .andReturn().getResponse().getStatus());
            }
            assertThat(allAtOnce(calls)).containsExactlyInAnyOrder(201, 409);
            api.get("/api/me", who).andExpect(jsonPath("$.memberships.length()").value(1));
        }
    }

    private static List<Integer> allAtOnce(List<Callable<Integer>> calls) throws Exception {
        CyclicBarrier barrier = new CyclicBarrier(calls.size());
        ExecutorService pool = Executors.newFixedThreadPool(calls.size());
        try {
            List<Future<Integer>> futures = new ArrayList<>();
            for (Callable<Integer> call : calls) {
                futures.add(pool.submit(() -> {
                    barrier.await();
                    return call.call();
                }));
            }
            List<Integer> codes = new ArrayList<>();
            for (Future<Integer> f : futures) {
                codes.add(f.get());
            }
            return codes;
        } finally {
            pool.shutdown();
        }
    }
}
