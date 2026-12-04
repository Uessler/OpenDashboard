package dev.opendashboard.shared;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.UUID;

public final class UuidV7 {

    private static final SecureRandom RANDOM = new SecureRandom();

    private UuidV7() {
    }

    public static UUID generate() {
        long timestamp = Instant.now().toEpochMilli();
        long mostSignificant = (timestamp << 16) | 0x7000L | RANDOM.nextInt(0x1000);
        long leastSignificant = (RANDOM.nextLong() & 0x3fff_ffff_ffff_ffffL) | 0x8000_0000_0000_0000L;
        return new UUID(mostSignificant, leastSignificant);
    }
}
