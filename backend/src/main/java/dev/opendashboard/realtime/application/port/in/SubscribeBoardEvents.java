package dev.opendashboard.realtime.application.port.in;

import dev.opendashboard.identity.UserId;

import java.io.IOException;
import java.util.UUID;

public interface SubscribeBoardEvents {

    Subscription subscribe(UserId actor, UUID boardId, Client client);

    interface Client {

        void send(String event, Object data) throws IOException;

        void heartbeat() throws IOException;

        void complete();
    }

    interface Subscription {

        void close();
    }
}
