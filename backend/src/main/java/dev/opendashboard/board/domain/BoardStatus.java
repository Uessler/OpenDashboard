package dev.opendashboard.board.domain;

import dev.opendashboard.board.StatusCategory;

import java.util.UUID;

public record BoardStatus(UUID id, UUID boardId, String name, StatusCategory category, boolean countsAsDelivery,
                          String position, long version) {

    public BoardStatus at(String newPosition) {
        return new BoardStatus(id, boardId, name, category, countsAsDelivery, newPosition, version);
    }
}
