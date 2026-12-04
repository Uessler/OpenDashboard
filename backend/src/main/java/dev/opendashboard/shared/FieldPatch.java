package dev.opendashboard.shared;

/** A PATCH property that may be absent or explicitly set, including to null. */
public record FieldPatch<T>(boolean present, T value) {

    public static <T> FieldPatch<T> absent() {
        return new FieldPatch<>(false, null);
    }

    public static <T> FieldPatch<T> of(T value) {
        return new FieldPatch<>(true, value);
    }

    public T resolve(T existing) {
        return present ? value : existing;
    }
}
