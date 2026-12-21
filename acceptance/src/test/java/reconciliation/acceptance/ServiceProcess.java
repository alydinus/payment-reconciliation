package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.fail;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** One packaged service as an operating system process, so that killing it is a real crash. */
final class ServiceProcess {

    static final String PASSWORD = "local-fixture-password";
    static final String TOKEN = "local-fixture-service";
    static final String SECRET = "local-fixture-signing-key";

    private final Process process;
    private final Path log;

    private ServiceProcess(Process process, Path log) {
        this.process = process;
        this.log = log;
    }

    static ServiceProcess launch(String service, Map<String, String> environment, String readyUrl) {
        try {
            Path log = Files.createTempFile(service, ".log");
            ProcessBuilder builder = new ProcessBuilder(
                    Path.of(System.getProperty("java.home"), "bin", "java").toString(), "-Xmx256m",
                    "-jar", System.getProperty(service + ".jar"));
            builder.environment().putAll(Map.of("SERVICE_TOKEN", TOKEN, "WEBHOOK_SECRET", SECRET,
                    "ADMIN_PASSWORD", PASSWORD, "SHOPPER_PASSWORD", PASSWORD, "OTHER_PASSWORD", PASSWORD));
            builder.environment().putAll(environment);
            builder.redirectErrorStream(true).redirectOutput(log.toFile()).directory(new File("target"));
            ServiceProcess started = new ServiceProcess(builder.start(), log);
            started.awaitReady(service, readyUrl);
            return started;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void awaitReady(String service, String url) {
        Client client = new Client();
        try {
            Wait.until(Duration.ofSeconds(60), service + " to start", () -> {
                if (!process.isAlive()) {
                    fail(service + " exited during startup:\n" + log());
                }
                return client.get(url).status() == 200;
            });
        } catch (AssertionError e) {
            kill();
            throw e;
        }
    }

    String log() {
        try {
            return Files.readString(log);
        } catch (IOException e) {
            return "log unavailable: " + e.getMessage();
        }
    }

    /** Ends the process at once, without any shutdown handling. */
    void kill() {
        process.destroyForcibly();
        try {
            if (!process.waitFor(10, TimeUnit.SECONDS)) {
                fail("the service did not die");
            }
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /** No scenario may leave an unexpected failure behind, even if its own checks pass. */
    void requireCleanLog() {
        String text = log();
        try {
            Files.deleteIfExists(log);
        } catch (IOException e) {
            // Windows can hold the file for a moment after the process ends.
        }
        if (text.contains(" ERROR ") || text.contains("deadlock")) {
            fail("the service logged an unexpected failure:\n" + text);
        }
    }
}
