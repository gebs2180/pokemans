package com.pokemans.app.intake;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pokemans.app.TestApi;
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
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.junit.jupiter.Testcontainers;

/** The limit on collections per org, with room for a few, one request at a time and many at once. */
@SpringBootTest(properties = {"pokemans.condition.worker.enabled=false", "pokemans.intake.max-collections-per-org=5"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@Testcontainers(disabledWithoutDocker = true)
class CollectionLimitTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private SecurityProperties security;

    @Autowired
    private CardCollectionRepository collections;

    private TestApi api;
    private String orgId;
    private JwtRequestPostProcessor who;

    @BeforeEach
    void setUp() throws Exception {
        api = new TestApi(mvc, security);
        String subject = "auth0|collections-" + UUID.randomUUID();
        orgId = api.collectorOrg("Collections " + UUID.randomUUID(), subject);
        who = api.user(subject, List.of());
    }

    private ResultActions create(String org, JwtRequestPostProcessor as) throws Exception {
        return api.postJson("/api/orgs/" + org + "/collections", "{\"name\":\"Binder\"}", as);
    }

    private long count() {
        return collections.countByOrgId(UUID.fromString(orgId));
    }

    @Test
    void anOrgAtItsLimitIsRefusedAndOthersArent() throws Exception {
        for (long i = count(); i < 5; i++) {
            create(orgId, who).andExpect(status().isCreated());
        }
        create(orgId, who)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value(containsString("limit of 5 collections")));
        assertThat(count()).isEqualTo(5);

        String other = "auth0|collections-other-" + UUID.randomUUID();
        create(api.collectorOrg("Other " + UUID.randomUUID(), other), api.user(other, List.of())).andExpect(status().isCreated());
        // The admin isn't limited.
        create(orgId, api.admin()).andExpect(status().isCreated());
    }

    @Test
    void requestsAtTheSameMomentCantPassTheLimit() throws Exception {
        int room = (int) (5 - count());
        List<Integer> codes = atOnce(10, () -> create(orgId, who).andReturn().getResponse().getStatus());
        assertThat(codes).containsOnly(201, 429);
        assertThat(codes.stream().filter(c -> c == 201)).hasSize(room);
        assertThat(count()).isEqualTo(5);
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
