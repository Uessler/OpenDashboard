package dev.opendashboard.notification.domain.port.out;

public interface NotificationSender {

    void send(Email message);

    record Email(String recipient, String subject, String text, String html) {
    }
}
