package com.pokemans.app.identity;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestcontainersConfiguration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Testcontainers;

/** With self-serve sign-up off (the default), a login with no org gets nothing until it opens an invite, as before. */
@SpringBootTest(properties = "pokemans.condition.worker.enabled=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@Testcontainers(disabledWithoutDocker = true)
class SellerSignupOffTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    private TestApi api;

    @BeforeEach
    void setUp() {
        api = new TestApi(mvc, security);
    }

    @Test
    void nobodyCanSignUpThemselves() throws Exception {
        String id = UUID.randomUUID().toString();
        JwtRequestPostProcessor verified = jwt().jwt(b -> b.subject("auth0|off-" + id).claim("email", id + "@example.com")
                .claim(security.rolesClaim(), List.of())).authorities(new RoleClaimConverter(security)::convert);

        api.get("/api/me", verified)
                .andExpect(jsonPath("$.selfServe").value(false))
                .andExpect(jsonPath("$.memberships").isEmpty());
        api.get("/api/me/selling", verified)
                .andExpect(jsonPath("$.open").value(false))
                .andExpect(jsonPath("$.status").value("NOT_STARTED"));
        api.postJson("/api/me/selling", "{\"orgName\":\"Sam\",\"termsVersion\":\"" + Consents.SELLER_TERMS_VERSION
                + "\",\"trainingOptIn\":false}", verified).andExpect(status().isNotFound());
        api.get("/api/me", verified).andExpect(jsonPath("$.memberships").isEmpty());
    }

    @Test
    void invitedSellersAreAsBefore() throws Exception {
        String subject = "auth0|invited-" + UUID.randomUUID();
        String orgId = api.collectorOrg("Invited " + UUID.randomUUID(), subject);
        JwtRequestPostProcessor seller = api.user(subject, List.of());
        api.get("/api/me", seller).andExpect(jsonPath("$.memberships[0].waitlist").isEmpty());
        api.get("/api/me/selling", seller).andExpect(jsonPath("$.status").value("INVITED"));
        api.card(orgId, "Mew", seller);
        api.get("/api/admin/sellers", api.admin()).andExpect(status().isOk());
    }
}
