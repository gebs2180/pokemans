package com.pokemans.app;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.testcontainers.junit.jupiter.Testcontainers;

// One scheduled job on, so there's a scheduler to look at: retention, which only runs at 04:15 UTC.
@SpringBootTest(properties = "pokemans.retention.enabled=true")
@Import(TestcontainersConfiguration.class)
@Testcontainers(disabledWithoutDocker = true)
class PokemansApplicationTest {

    @Test
    void contextLoadsAndMigrationsApply() {
    }

    /** The scheduled jobs don't share one thread, where a slow one would hold up the emails. */
    @Test
    void scheduledJobsRunSideBySide(@Autowired ThreadPoolTaskScheduler scheduler) {
        assertThat(scheduler.getScheduledThreadPoolExecutor().getCorePoolSize()).isGreaterThan(1);
    }
}
