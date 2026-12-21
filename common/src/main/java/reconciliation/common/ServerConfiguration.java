package reconciliation.common;

import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Applies {@code LISTEN_ADDR} and the shared error format to a service. */
@Configuration(proxyBeanMethods = false)
public class ServerConfiguration {

    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> listenAddress(ListenAddress address) {
        return factory -> {
            factory.setPort(address.port());
            factory.setAddress(address.host());
        };
    }

    @Bean
    ErrorHandler errorHandler() {
        return new ErrorHandler();
    }
}
