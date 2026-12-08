package dev.opendashboard.identity.adapter.in.web;

import org.junit.jupiter.api.Test;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;

class AccessTokenRateLimiterTest {

    @Test
    void reclaimsExpiredWindowsWithoutEvictingLiveCounters() {
        var now = new AtomicLong();
        var limiter = new AccessTokenRateLimiter(now::get, 2);
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        UUID third = UUID.randomUUID();

        for (int request = 0; request < 300; request++) {
            assertThat(limiter.acquire(first)).isZero();
        }
        now.set(SECONDS.toNanos(10));
        assertThat(limiter.acquire(second)).isZero();
        assertThat(limiter.acquire(third)).isEqualTo(50);
        assertThat(limiter.acquire(first)).isEqualTo(50);

        now.set(SECONDS.toNanos(60) - 1);
        assertThat(limiter.acquire(third)).isEqualTo(1);
        now.incrementAndGet();
        assertThat(limiter.acquire(third)).isZero();
        assertThat(limiter.acquire(first)).isEqualTo(10);

        now.set(SECONDS.toNanos(70));
        assertThat(limiter.acquire(first)).isZero();
    }
}
