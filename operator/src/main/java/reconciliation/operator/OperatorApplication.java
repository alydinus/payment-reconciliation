package reconciliation.operator;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import reconciliation.common.Database;
import reconciliation.common.ListenAddress;
import reconciliation.common.Outbound;
import reconciliation.common.ServerConfiguration;
import reconciliation.common.Settings;
import reconciliation.common.Workers;

@SpringBootApplication(proxyBeanMethods = false)
@Import(ServerConfiguration.class)
public class OperatorApplication implements WebMvcConfigurer {

    private static final int DELIVERY_WORKERS = 8;

    public static void main(String[] args) {
        SpringApplication.run(OperatorApplication.class, args);
    }

    @Bean
    Settings settings() {
        return new Settings(System.getenv());
    }

    @Bean
    ListenAddress listenAddressSetting(Settings settings) {
        return ListenAddress.parse(settings.optional("LISTEN_ADDR", ":8081"));
    }

    @Bean
    Database database(Settings settings) {
        Database database = Database.open(settings.required("DATABASE_URL"), "operator", 24);
        try {
            database.applySchema();
        } catch (RuntimeException e) {
            database.close();
            throw e;
        }
        return database;
    }

    @Bean
    Payments payments(Database database, Settings settings) {
        return new Payments(database, settings.positiveDuration("OPERATOR_AUTO_DELAY", Duration.ofSeconds(2)));
    }

    @Bean
    Access access(Settings settings) {
        return new Access(settings.required("SERVICE_TOKEN"), settings.required("ADMIN_PASSWORD"), Access.newSession());
    }

    @Bean
    Delivery delivery(Database database, Settings settings) {
        return new Delivery(database, new Outbound(), settings.requiredUrl("SHOP_URL"),
                settings.required("SERVICE_TOKEN"), settings.required("WEBHOOK_SECRET"));
    }

    @Bean
    Workers workers(Payments payments, Delivery delivery) {
        List<Workers.Loop> loops = new ArrayList<>();
        loops.add(new AutoConfirmation(payments));
        for (int i = 0; i < DELIVERY_WORKERS; i++) {
            loops.add(delivery);
        }
        return new Workers(loops);
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/demo").setViewName("forward:/demo/index.html");
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // Spring looks up only the part of the path that the wildcard matched.
        registry.addResourceHandler("/demo/*.html").addResourceLocations("classpath:/static/demo/");
        registry.addResourceHandler("/demo/assets/**").addResourceLocations("classpath:/static/demo/assets/");
    }
}
