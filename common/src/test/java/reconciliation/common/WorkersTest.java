package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class WorkersTest {

    @Test
    @DisplayName("stopping the service interrupts its loops and waits for them")
    void stopInterruptsLoops() throws InterruptedException {
        CountDownLatch started = new CountDownLatch(1);
        AtomicBoolean interrupted = new AtomicBoolean();
        Workers workers = new Workers(List.of(() -> {
            started.countDown();
            try {
                Thread.sleep(60_000);
            } catch (InterruptedException e) {
                interrupted.set(true);
                throw e;
            }
        }));
        workers.start();
        assertTrue(workers.isRunning());
        assertTrue(started.await(5, TimeUnit.SECONDS), "the loop did not start");
        workers.stop();
        assertTrue(interrupted.get(), "stop returned before the loop ended");
        assertFalse(workers.isRunning());
    }

    @Test
    @DisplayName("an interrupted stop gives up waiting and keeps the interrupt")
    void stopCanBeInterrupted() {
        Workers workers = new Workers(List.of(() -> Thread.sleep(60_000)));
        workers.start();
        Thread.currentThread().interrupt();
        workers.stop();
        assertTrue(Thread.interrupted(), "the interrupt was lost");
        assertFalse(workers.isRunning());
    }
}
