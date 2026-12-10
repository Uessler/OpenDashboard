package dev.opendashboard.realtime.application;

import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;

@Schema(enumAsRef = true)
public enum BoardEventType {
    READY("ready"),
    TASK_CREATED("task.created"),
    TASK_UPDATED("task.updated"),
    TASK_MOVED("task.moved"),
    TASK_DELETED("task.deleted"),
    TASK_COMMENTS_CHANGED("task.comments_changed"),
    TASK_ATTACHMENTS_CHANGED("task.attachments_changed"),
    TASK_TIME_CHANGED("task.time_changed"),
    BOARD_UPDATED("board.updated"),
    BOARD_DELETED("board.deleted");

    private final String wireName;

    BoardEventType(String wireName) {
        this.wireName = wireName;
    }

    @JsonValue
    public String wireName() {
        return wireName;
    }
}
