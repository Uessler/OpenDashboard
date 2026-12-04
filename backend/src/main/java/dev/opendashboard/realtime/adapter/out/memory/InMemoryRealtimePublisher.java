package dev.opendashboard.realtime.adapter.out.memory;

import dev.opendashboard.realtime.application.BoardEventType;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents.Client;
import dev.opendashboard.realtime.application.port.out.RealtimePublisher;
import dev.opendashboard.shared.ApiException;
import jakarta.annotation.PreDestroy;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

@Component
class InMemoryRealtimePublisher implements RealtimePublisher {

    private static final int MAX_PER_USER = 10;
    private static final int MAX_QUEUED_FRAMES = 32;
    private static final Frame READY = new Frame(BoardEventType.READY, Map.of(), false);
    private static final Frame PING = new Frame(null, null, false);

    private final Object monitor = new Object();
    private final Map<UUID, LinkedHashSet<Connection>> byBoard = new HashMap<>();
    private final Map<UUID, LinkedHashSet<Connection>> byUser = new HashMap<>();
    private final ExecutorService dispatch = Executors.newVirtualThreadPerTaskExecutor();
    private boolean stopping;

    @Override
    public Registration register(UUID boardId, UUID teamId, UUID userId, Client client) {
        synchronized (monitor) {
            if (stopping) {
                throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "realtime.unavailable",
                        "Board events are temporarily unavailable.");
            }
            var connection = new Connection(boardId, teamId, userId, client);
            byUser.computeIfAbsent(userId, ignored -> new LinkedHashSet<>()).add(connection);
            byBoard.computeIfAbsent(boardId, ignored -> new LinkedHashSet<>()).add(connection);
            return connection;
        }
    }

    @Override
    public void publish(UUID boardId, BoardEventType type, Object data) {
        var frame = new Frame(type, data, false);
        synchronized (monitor) {
            for (Connection connection : snapshot(byBoard.get(boardId))) {
                offer(connection, frame);
            }
        }
    }

    @Override
    public void closeBoard(UUID boardId, Object deletion) {
        var terminal = new Frame(BoardEventType.BOARD_DELETED, deletion, true);
        synchronized (monitor) {
            for (Connection connection : snapshot(byBoard.get(boardId))) {
                if (!connection.started) {
                    disconnect(connection);
                } else if (!connection.retiring) {
                    connection.queue.removeIf(frame -> frame != READY);
                    offer(connection, terminal);
                    connection.retiring = true;
                }
            }
        }
    }

    @Override
    public void closeMember(UUID teamId, UUID userId) {
        synchronized (monitor) {
            for (Connection connection : snapshot(byUser.get(userId))) {
                if (connection.teamId.equals(teamId)) {
                    disconnect(connection);
                }
            }
        }
    }

    @Scheduled(fixedRateString = "${opendashboard.realtime.heartbeat-interval:PT25S}")
    public void heartbeat() {
        synchronized (monitor) {
            var connections = byBoard.values().stream().flatMap(LinkedHashSet::stream).toList();
            for (Connection connection : connections) {
                offer(connection, PING);
            }
        }
    }

    @EventListener(ContextClosedEvent.class)
    @PreDestroy
    public void shutdown() {
        synchronized (monitor) {
            if (stopping) {
                return;
            }
            stopping = true;
            var connections = byBoard.values().stream().flatMap(LinkedHashSet::stream).toList();
            connections.forEach(this::disconnect);
            dispatch.shutdown();
        }
    }

    private void offer(Connection connection, Frame frame) {
        if (!connection.started || connection.retiring || connection.closed) {
            return;
        }
        if (connection.queue.size() >= MAX_QUEUED_FRAMES) {
            disconnect(connection);
            return;
        }
        connection.queue.addLast(frame);
        if (connection.writer == null) {
            connection.writer = dispatch.submit(() -> drain(connection));
        }
    }

    private void drain(Connection connection) {
        try {
            while (true) {
                Frame frame;
                synchronized (monitor) {
                    frame = connection.queue.pollFirst();
                    if (frame == null) {
                        connection.writer = null;
                        return;
                    }
                }
                if (Thread.currentThread().isInterrupted()) {
                    break;
                }
                if (frame == PING) {
                    connection.client.heartbeat();
                } else {
                    connection.client.send(frame.type().wireName(), frame.data());
                }
                if (frame.terminal()) {
                    break;
                }
            }
        } catch (IOException | RuntimeException ignored) {
            // A failed socket only closes its own stream.
        }
        synchronized (monitor) {
            connection.writer = null;
            disconnect(connection);
        }
    }

    private void disconnect(Connection connection) {
        if (connection.closed) {
            return;
        }
        connection.closed = true;
        connection.queue.clear();
        remove(byBoard, connection.boardId, connection);
        remove(byUser, connection.userId, connection);
        if (connection.writer != null) {
            connection.writer.cancel(true);
        }
        dispatch.execute(connection.client::complete);
    }

    private void remove(Map<UUID, LinkedHashSet<Connection>> index, UUID key, Connection connection) {
        var entries = index.get(key);
        entries.remove(connection);
        if (entries.isEmpty()) {
            index.remove(key);
        }
    }

    private List<Connection> snapshot(LinkedHashSet<Connection> connections) {
        return connections == null ? List.of() : List.copyOf(connections);
    }

    private record Frame(BoardEventType type, Object data, boolean terminal) {
    }

    private final class Connection implements Registration {

        private final UUID boardId;
        private final UUID teamId;
        private final UUID userId;
        private final Client client;
        private final ArrayDeque<Frame> queue = new ArrayDeque<>();

        private Future<?> writer;
        private boolean started;
        private boolean retiring;
        private boolean closed;

        private Connection(UUID boardId, UUID teamId, UUID userId, Client client) {
            this.boardId = boardId;
            this.teamId = teamId;
            this.userId = userId;
            this.client = client;
        }

        @Override
        public void start() {
            synchronized (monitor) {
                if (!closed && !started) {
                    var userConnections = byUser.get(userId);
                    var open = userConnections.stream().filter(connection -> connection.started).toList();
                    if (open.size() >= MAX_PER_USER) {
                        disconnect(open.getFirst());
                    }
                    // Registration can precede authorization's final check. Order streams by start time.
                    userConnections.remove(this);
                    userConnections.add(this);
                    started = true;
                    offer(this, READY);
                }
            }
        }

        @Override
        public void close() {
            synchronized (monitor) {
                disconnect(this);
            }
        }
    }
}
