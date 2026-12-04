package dev.opendashboard.shared;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class FractionalIndexTest {

    @Test
    void fitsBetweenAdjacentDigitsAndPrefixKeys() {
        assertThat(FractionalIndex.between(null, null)).isEqualTo("V");
        assertThat(FractionalIndex.between("A", "B")).isGreaterThan("A").isLessThan("B");
        assertThat(FractionalIndex.between("A", "A01")).isGreaterThan("A").isLessThan("A01");
        assertThat(FractionalIndex.between(null, "01")).isLessThan("01");
        assertThat(FractionalIndex.between("z", null)).isGreaterThan("z");
    }

    @Test
    void keepsKeysOrderedAndUniqueWhenInsertingAtArbitraryOffsets() {
        var random = new Random(12);
        var keys = new ArrayList<String>();
        for (int i = 0; i < 2000; i++) {
            int index = random.nextInt(keys.size() + 1);
            String before = index == 0 ? null : keys.get(index - 1);
            String after = index == keys.size() ? null : keys.get(index);
            keys.add(index, FractionalIndex.between(before, after));
        }
        assertThat(keys).isSorted().doesNotHaveDuplicates()
                .allMatch(key -> key.matches("[0-9A-Za-z]*[1-9A-Za-z]"));
    }

    @Test
    void evenlySpacedKeysFitStorageAfterSuccessiveInsertionsGrowTheKeys() {
        String upper = "1";
        for (int i = 0; i < 250; i++) {
            upper = FractionalIndex.between(null, upper);
        }
        assertThat(upper.length()).isGreaterThan(FractionalIndex.MAX_LENGTH);
        assertThat(FractionalIndex.evenlySpaced(250)).hasSize(250).isSorted().doesNotHaveDuplicates()
                .allMatch(key -> key.length() <= 6 && !key.endsWith("0"));
        assertThat(FractionalIndex.evenlySpaced(0)).isEmpty();
    }

    @Test
    void rejectsNonCanonicalOrReversedBounds() {
        assertThatIllegalArgumentException().isThrownBy(() -> FractionalIndex.between("A0", "B"));
        assertThatIllegalArgumentException().isThrownBy(() -> FractionalIndex.between("", "A"));
        assertThatIllegalArgumentException().isThrownBy(() -> FractionalIndex.between("a!", null));
        assertThatIllegalArgumentException().isThrownBy(() -> FractionalIndex.between("a", "Z"));
        assertThatIllegalArgumentException().isThrownBy(() -> FractionalIndex.between("a", "a"));
    }
}
