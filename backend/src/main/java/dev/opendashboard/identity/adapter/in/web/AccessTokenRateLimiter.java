package dev.opendashboard.identity.adapter.in.web;

import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.function.LongSupplier;

import static java.util.concurrent.TimeUnit.MINUTES;
import static java.util.concurrent.TimeUnit.SECONDS;

final class AccessTokenRateLimiter {

    private static final int REQUESTS_PER_WINDOW = 300;
    private static final int MAX_WINDOWS = 10_000;
    private static final long WINDOW_NANOS = MINUTES.toNanos(1);

    private final LinkedHashMap<UUID, Window> windows = new LinkedHashMap<>();
    private final LongSupplier nanoTime;
    private final int capacity;

    AccessTokenRateLimiter() {
        this(System::nanoTime, MAX_WINDOWS);
    }

    AccessTokenRateLimiter(LongSupplier nanoTime, int capacity) {
        this.nanoTime = nanoTime;
        this.capacity = capacity;
    }

    synchronized int acquire(UUID tokenId) {
        long now = nanoTime.getAsLong();
        while (!windows.isEmpty() && now - windows.firstEntry().getValue().startedAt >= WINDOW_NANOS) {
            windows.pollFirstEntry();
        }
        Window window = windows.get(tokenId);
        if (window == null) {
            // Keep the counters of live windows when the table is full.
            if (windows.size() == capacity) {
                return retryAfter(windows.firstEntry().getValue(), now);
            }
            windows.put(tokenId, new Window(now));
        } else {
            if (window.requests == REQUESTS_PER_WINDOW) {
                return retryAfter(window, now);
            }
            window.requests++;
        }
        return 0;
    }

    private static int retryAfter(Window window, long now) {
        long remaining = WINDOW_NANOS - (now - window.startedAt);
        return (int) Math.ceilDiv(remaining, SECONDS.toNanos(1));
    }

    private static final class Window {
        private final long startedAt;
        private int requests = 1;

        private Window(long startedAt) {
            this.startedAt = startedAt;
        }
    }
}
