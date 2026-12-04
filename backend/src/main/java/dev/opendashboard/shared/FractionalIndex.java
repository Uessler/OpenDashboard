package dev.opendashboard.shared;

import java.util.ArrayList;
import java.util.List;

public final class FractionalIndex {

    public static final int MAX_LENGTH = 32;

    private static final String DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    private static final int BASE = DIGITS.length();
    private static final int REBALANCE_WIDTH = 6;

    private FractionalIndex() {
    }

    /** Returns a canonical key between two exclusive bounds, where null means unbounded. */
    public static String between(String lower, String upper) {
        validate(lower);
        validate(upper);
        if (lower != null && upper != null && lower.compareTo(upper) >= 0) {
            throw new IllegalArgumentException("The lower bound must precede the upper bound.");
        }

        var key = new StringBuilder();
        String ceiling = upper;
        for (int index = 0; ; index++) {
            int left = digitAt(lower, index, 0);
            int right = digitAt(ceiling, index, BASE);
            if (right - left > 1) {
                return key.append(DIGITS.charAt((left + right) / 2)).toString();
            }
            key.append(DIGITS.charAt(left));
            if (right > left) {
                ceiling = null;
            }
        }
    }

    /** Spreads keys over the base62 space, leaving room on both sides and between neighbors. */
    public static List<String> evenlySpaced(int count) {
        if (count < 0) {
            throw new IllegalArgumentException("A key count cannot be negative.");
        }
        long space = 1;
        for (int index = 0; index < REBALANCE_WIDTH; index++) {
            space *= BASE;
        }

        var keys = new ArrayList<String>(count);
        long step = space / (count + 1L);
        for (long i = 1; i <= count; i++) {
            long value = step * i;
            char[] digits = new char[REBALANCE_WIDTH];
            for (int j = digits.length - 1; j >= 0; j--) {
                digits[j] = DIGITS.charAt((int) (value % BASE));
                value /= BASE;
            }
            int length = digits.length;
            while (digits[length - 1] == DIGITS.charAt(0)) {
                length--;
            }
            keys.add(new String(digits, 0, length));
        }
        return List.copyOf(keys);
    }

    private static int digitAt(String bound, int index, int missing) {
        return bound != null && index < bound.length() ? DIGITS.indexOf(bound.charAt(index)) : missing;
    }

    private static void validate(String key) {
        // A trailing zero would make a key and its prefix consecutive in lexicographic order.
        if (key != null && (key.isEmpty() || key.endsWith("0") || key.chars().anyMatch(digit -> DIGITS.indexOf(digit) < 0))) {
            throw new IllegalArgumentException("Invalid fractional index.");
        }
    }
}
