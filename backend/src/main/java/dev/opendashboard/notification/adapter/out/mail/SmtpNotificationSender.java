package dev.opendashboard.notification.adapter.out.mail;

import dev.opendashboard.notification.domain.port.out.NotificationSender;
import jakarta.mail.MessagingException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailPreparationException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;

@Component
class SmtpNotificationSender implements NotificationSender {

    private final JavaMailSender sender;
    private final String from;

    SmtpNotificationSender(JavaMailSender sender, @Value("${MAIL_FROM:no-reply@opendashboard.local}") String from) {
        this.sender = sender;
        this.from = from;
    }

    @Override
    public void send(Email email) {
        var message = sender.createMimeMessage();
        try {
            var helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
            helper.setFrom(from);
            helper.setTo(email.recipient());
            helper.setSubject(email.subject());
            helper.setText(email.text(), email.html());
        } catch (MessagingException exception) {
            throw new MailPreparationException("Could not prepare email.", exception);
        }
        sender.send(message);
    }
}
