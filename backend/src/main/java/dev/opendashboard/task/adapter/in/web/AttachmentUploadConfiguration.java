package dev.opendashboard.task.adapter.in.web;

import org.apache.coyote.ContinueResponseTiming;
import org.apache.coyote.http11.AbstractHttp11Protocol;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
class AttachmentUploadConfiguration {

    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> acknowledgeUploadsWhenReadingTheBody() {
        return server -> server.addConnectorCustomizers(connector -> {
            // Let authorization reject an Expect: 100-continue request before the client sends its file.
            if (connector.getProtocolHandler() instanceof AbstractHttp11Protocol<?> http) {
                http.setContinueResponseTiming(ContinueResponseTiming.ON_REQUEST_BODY_READ.toString());
            }
        });
    }
}
