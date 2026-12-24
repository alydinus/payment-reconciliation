package reconciliation.shop;

import java.util.List;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import reconciliation.common.ListenAddress;
import reconciliation.common.Outbound;
import reconciliation.common.ServerConfiguration;
import reconciliation.common.Settings;
import reconciliation.common.Workers;

@SpringBootApplication(proxyBeanMethods = false)
@Import(ServerConfiguration.class)
public class ShopApplication implements WebMvcConfigurer {

    public static void main(String[] args) {
        SpringApplication.run(ShopApplication.class, args);
    }

    @Bean
    Settings settings() {
        return new Settings(System.getenv());
    }

    @Bean
    ListenAddress listenAddressSetting(Settings settings) {
        return ListenAddress.parse(settings.optional("LISTEN_ADDR", ":8080"));
    }

    @Bean
    Pools pools(Settings settings) {
        return Pools.open(settings.required("DATABASE_URL"));
    }

    @Bean
    Sessions sessions(Settings settings) {
        return new Sessions(settings.required("WEBHOOK_SECRET"), Map.of(
                "shopper", settings.required("SHOPPER_PASSWORD"),
                "other", settings.required("OTHER_PASSWORD"),
                Sessions.ADMIN, settings.required("ADMIN_PASSWORD")));
    }

    @Bean
    OperatorClient operatorClient(Settings settings) {
        return new OperatorClient(new Outbound(), settings.requiredUrl("OPERATOR_URL"), settings.required("SERVICE_TOKEN"));
    }

    @Bean
    Registrations registrations(Pools pools, OperatorClient operator) {
        return new Registrations(pools.registration(), operator);
    }

    @Bean
    Wallets wallets(Pools pools) {
        return new Wallets(pools.main());
    }

    @Bean
    RunHistory runHistory(Pools pools) {
        return new RunHistory(pools.main());
    }

    @Bean
    Reconciler reconciler(Pools pools, OperatorClient operator, Settings settings) {
        return new Reconciler(pools, operator, !settings.optional("SCHEDULER_DISABLED", "").equals("true"));
    }

    /** Two workers keep registration retries from competing with shoppers or scans. */
    @Bean
    Workers registrationWorkers(Registrations registrations) {
        return new Workers(List.of(registrations, registrations));
    }

    @Bean
    RequestGuard requestGuard() {
        return new RequestGuard();
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/web/index.html");
        // The sign-in page is a view of the same app (spec 005).
        registry.addViewController("/sign-in").setViewName("forward:/web/index.html");
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/web/**").addResourceLocations("classpath:/static/web/");
    }
}
