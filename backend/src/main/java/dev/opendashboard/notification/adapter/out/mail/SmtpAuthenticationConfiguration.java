package dev.opendashboard.notification.adapter.out.mail;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.util.StringUtils;

@Configuration(proxyBeanMethods = false)
class SmtpAuthenticationConfiguration {

    @Bean
    static BeanPostProcessor smtpAuthentication() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessBeforeInitialization(Object bean, String beanName) {
                if (bean instanceof JavaMailSenderImpl sender) {
                    boolean authenticate = StringUtils.hasText(sender.getUsername());
                    sender.getJavaMailProperties().setProperty("mail.smtp.auth", Boolean.toString(authenticate));
                    if (!authenticate) {
                        // Jakarta Mail can infer a user name if it receives a password by itself.
                        sender.setUsername(null);
                        sender.setPassword(null);
                    }
                }
                return bean;
            }
        };
    }
}
