package dev.opendashboard.realtime.application;

import dev.opendashboard.board.BoardAccess;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents;
import dev.opendashboard.realtime.application.port.out.RealtimePublisher;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
class BoardEventSubscriptions implements SubscribeBoardEvents {

    private final BoardAccess boards;
    private final RealtimePublisher publisher;

    BoardEventSubscriptions(BoardAccess boards, RealtimePublisher publisher) {
        this.boards = boards;
        this.publisher = publisher;
    }

    @Override
    public Subscription subscribe(UserId actor, UUID boardId, Client client) {
        var board = boards.requireBoard(actor, boardId);
        var registration = publisher.register(boardId, board.teamId(), actor.value(), client);
        try {
            // Catch a removal or deletion committed between authorization and registration.
            boards.requireBoard(actor, boardId);
            registration.start();
            return registration;
        } catch (RuntimeException failure) {
            registration.close();
            throw failure;
        }
    }
}
