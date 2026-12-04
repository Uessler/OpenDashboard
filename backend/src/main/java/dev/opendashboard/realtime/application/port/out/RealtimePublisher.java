package dev.opendashboard.realtime.application.port.out;

import dev.opendashboard.realtime.application.BoardEventType;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents.Client;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents.Subscription;

import java.util.UUID;

public interface RealtimePublisher {

    Registration register(UUID boardId, UUID teamId, UUID userId, Client client);

    void publish(UUID boardId, BoardEventType type, Object data);

    void closeBoard(UUID boardId, Object deletion);

    void closeMember(UUID teamId, UUID userId);

    interface Registration extends Subscription {

        void start();
    }
}
