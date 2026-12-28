package com.pokemans.app.offers;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
import com.pokemans.app.TestMarket;
import com.pokemans.app.TestMarket.Posted;
import com.pokemans.app.TestMarket.Seller;
import com.pokemans.app.TestcontainersConfiguration;
import com.pokemans.app.identity.SecurityProperties;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.junit.jupiter.Testcontainers;

/** The limit on offers saved per org in a day, with room for a few, one request at a time and many at once. */
@SpringBootTest(properties = {"pokemans.condition.worker.enabled=false", "pokemans.offers.limit.per-org-per-day=4"})
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, FakeShippingProvider.Config.class})
@Testcontainers(disabledWithoutDocker = true)
class OfferLimitTest {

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

    private ResultActions offer(Seller seller, Posted card, JwtRequestPostProcessor as) throws Exception {
        return api.postJson("/api/orgs/" + seller.orgId() + "/cards/" + card.cardId() + "/offers", "", as);
    }

    private int saved(Seller seller) {
        return jdbc.queryForObject("select count(*) from card_offer where org_id = ?::uuid", Integer.class, seller.orgId());
    }

    @Test
    void anOrgAtItsDailyLimitIsRefusedAndOthersArent() throws Exception {
        Seller seller = market.seller();
        Posted card = market.offered(seller, "Limit Pikachu");
        for (int i = saved(seller); i < 4; i++) {
            offer(seller, card, seller.who()).andExpect(status().isCreated());
        }
        offer(seller, card, seller.who())
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value(containsString("limit of 4 offers in a day")));
        assertThat(saved(seller)).isEqualTo(4);

        market.offered(market.seller(), "Other Pikachu");
        // The admin isn't limited.
        offer(seller, card, api.admin()).andExpect(status().isCreated());
    }

    @Test
    void requestsAtTheSameMomentCantPassTheLimit() throws Exception {
        Seller seller = market.seller();
        Posted card = market.offered(seller, "Racing Pikachu");
        int room = 4 - saved(seller);
        List<Integer> codes = atOnce(8, () -> offer(seller, card, seller.who()).andReturn().getResponse().getStatus());
        assertThat(codes).containsOnly(201, 429);
        assertThat(codes.stream().filter(c -> c == 201)).hasSize(room);
        assertThat(saved(seller)).isEqualTo(4);
    }

    /** The status codes of the same request made {@code times} at the same moment. */
    private static List<Integer> atOnce(int times, Callable<Integer> call) throws Exception {
        CyclicBarrier start = new CyclicBarrier(times);
        ExecutorService pool = Executors.newFixedThreadPool(times);
        try {
            List<Future<Integer>> running = new ArrayList<>();
            for (int i = 0; i < times; i++) {
                running.add(pool.submit(() -> {
                    start.await(10, TimeUnit.SECONDS);
                    return call.call();
                }));
            }
            List<Integer> codes = new ArrayList<>();
            for (Future<Integer> f : running) {
                codes.add(f.get(60, TimeUnit.SECONDS));
            }
            return codes;
        } finally {
            pool.shutdownNow();
        }
    }
}
