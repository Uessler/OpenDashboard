package dev.opendashboard.board;

import java.util.UUID;

public record Label(UUID id, String name, String color) {
    public static final String COLORS = "gray|red|orange|yellow|green|teal|blue|indigo|purple|pink";
}
