package dev.opendashboard.realtime.adapter.out.memory;

import dev.opendashboard.realtime.application.BoardEventType;
import dev.opendashboard.realtime.application.port.in.SubscribeBoardEvents.Client;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class InMemoryRealtimePublisherTest {

    @Test
    void discardsABlockedClientWithoutDelayingOtherClients() throws Exception {
        var publisher = new InMemoryRealtimePublisher();
        try {
            var board = UUID.randomUUID();
            var team = UUID.randomUUID();
            var slow = new BlockedClient();
            var fast = new RecordingClient();
            publisher.register(board, team, UUID.randomUUID(), slow).start();
            publisher.register(board, team, UUID.randomUUID(), fast).start();
            assertThat(slow.writing.await(2, TimeUnit.SECONDS)).isTrue();
            assertThat(fast.messages.poll(2, TimeUnit.SECONDS)).isEqualTo("ready");

            for (int frame = 0; frame < 40; frame++) {
                publisher.publish(board, BoardEventType.BOARD_UPDATED, frame);
                assertThat(fast.messages.poll(2, TimeUnit.SECONDS)).isEqualTo("board.updated");
            }
            assertThat(slow.awaitCompletion()).isTrue();
            publisher.publish(board, BoardEventType.BOARD_UPDATED, "still connected");
            assertThat(fast.messages.poll(2, TimeUnit.SECONDS)).isEqualTo("board.updated");
        } finally {
            publisher.shutdown();
        }
    }

    @Test
    void closesOpenStreamsOnShutdown() throws Exception {
        var publisher = new InMemoryRealtimePublisher();
        var first = new RecordingClient();
        var second = new RecordingClient();
        try {
            publisher.register(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), first).start();
            publisher.register(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), second).start();
            assertThat(first.messages.poll(2, TimeUnit.SECONDS)).isEqualTo("ready");
            assertThat(second.messages.poll(2, TimeUnit.SECONDS)).isEqualTo("ready");
            publisher.shutdown();
            assertThat(first.awaitCompletion()).isTrue();
            assertThat(second.awaitCompletion()).isTrue();
        } finally {
            publisher.shutdown();
        }
    }

    private static class RecordingClient implements Client {

        private final LinkedBlockingQueue<String> messages = new LinkedBlockingQueue<>();
        private final CountDownLatch completed = new CountDownLatch(1);

        @Override
        public void send(String event, Object data) throws IOException {
            messages.add(event);
        }

        @Override
        public void heartbeat() {
        }

        @Override
        public void complete() {
            completed.countDown();
        }

        boolean awaitCompletion() throws InterruptedException {
            return completed.await(2, TimeUnit.SECONDS);
        }
    }

    private static final class BlockedClient extends RecordingClient {

        private final CountDownLatch writing = new CountDownLatch(1);

        @Override
        public void send(String event, Object data) throws IOException {
            writing.countDown();
            try {
                new CountDownLatch(1).await();
            } catch (InterruptedException failure) {
                Thread.currentThread().interrupt();
                throw new IOException("Write interrupted", failure);
            }
        }
    }
}
