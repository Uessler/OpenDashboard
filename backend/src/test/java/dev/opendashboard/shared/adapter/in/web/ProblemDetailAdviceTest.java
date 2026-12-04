package dev.opendashboard.shared.adapter.in.web;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.slf4j.LoggerFactory;
import org.springframework.web.context.request.ServletWebRequest;

import static org.assertj.core.api.Assertions.assertThat;

class ProblemDetailAdviceTest {

    @Test
    void productionLogIncludesFramesAndCausesWithoutExceptionMessages() {
        Logger logger = (Logger) LoggerFactory.getLogger("production-exception-log-test");
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            IllegalArgumentException cause = new IllegalArgumentException("private-cause-message");
            IllegalStateException failure = new IllegalStateException("private-root-message", cause);
            failure.setStackTrace(new StackTraceElement[]{
                    new StackTraceElement("example.RequestHandler", "handle", "RequestHandler.java", 42)
            });
            cause.setStackTrace(new StackTraceElement[]{
                    new StackTraceElement("example.Database", "load", "Database.java", 17)
            });

            ProblemDetailAdvice.logUnexpectedException(logger, failure, true);

            assertThat(appender.list).hasSize(1);
            String logged = appender.list.getFirst().getFormattedMessage();
            assertThat(logged).contains("java.lang.IllegalStateException", "RequestHandler.handle(RequestHandler.java:42)",
                    "Caused by: java.lang.IllegalArgumentException", "Database.load(Database.java:17)")
                    .doesNotContain("private-root-message", "private-cause-message");
            assertThat(appender.list.getFirst().getThrowableProxy()).isNull();
        } finally {
            logger.detachAppender(appender);
        }
    }

    @Test
    void productionLogMarksCircularCausesAndSuppressedExceptions() {
        IllegalStateException root = new IllegalStateException("private-root-message");
        IllegalArgumentException cause = new IllegalArgumentException("private-cause-message");
        root.initCause(cause);
        cause.addSuppressed(root);

        String logged = ProblemDetailAdvice.productionStackTrace(root);

        assertThat(logged).contains("java.lang.IllegalStateException", "Caused by: java.lang.IllegalArgumentException",
                "Suppressed:", "[CIRCULAR REFERENCE: java.lang.IllegalStateException]")
                .doesNotContain("private-root-message", "private-cause-message");
    }

    @Test
    void handlesCircularCausesWithGenericInternalServerError() throws Exception {
        IllegalStateException root = new IllegalStateException("private-root-message");
        IllegalArgumentException cause = new IllegalArgumentException("private-cause-message");
        root.initCause(cause);
        cause.addSuppressed(root);

        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        ProblemDetailAdvice advice = new ProblemDetailAdvice(environment);
        var response = advice.handleUnexpectedError(root,
                new ServletWebRequest(new MockHttpServletRequest()));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        ProblemDetail body = (ProblemDetail) response.getBody();
        assertThat(body).isNotNull();
        assertThat(body.getDetail()).isEqualTo("An unexpected error occurred.");
        assertThat(body.getProperties()).containsEntry("code", "internal.error");
        assertThat(body.toString()).doesNotContain("private-root-message", "private-cause-message");
    }
}
