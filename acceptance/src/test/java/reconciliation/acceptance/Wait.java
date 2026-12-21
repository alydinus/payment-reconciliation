package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.fail;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;

final class Wait {

    @FunctionalInterface
    interface Condition {
        boolean holds() throws Exception;
    }

    @FunctionalInterface
    interface Work {
        void run(int index) throws Exception;
    }

    private Wait() {
    }

    static void until(Duration limit, String what, Condition condition) {
        long deadline = System.nanoTime() + limit.toNanos();
        try {
            while (!condition.holds()) {
                if (System.nanoTime() > deadline) {
                    fail("timed out waiting for " + what);
                }
                Thread.sleep(20);
            }
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static void forLatch(CountDownLatch latch, Duration limit, String what) {
        until(limit, what, () -> latch.getCount() == 0);
    }

    /** Releases all workers from one barrier and reports the first failure among them. */
    static void concurrently(int workers, Work work) {
        CountDownLatch ready = new CountDownLatch(workers);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> running = new ArrayList<>();
        for (int i = 0; i < workers; i++) {
            int index = i;
            FutureTask<Void> task = new FutureTask<>(() -> {
                ready.countDown();
                start.await();
                work.run(index);
                return null;
            });
            running.add(task);
            Thread.ofPlatform().daemon().start(task);
        }
        try {
            ready.await();
            start.countDown();
            for (Future<?> task : running) {
                task.get();
            }
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        } catch (ExecutionException e) {
            if (e.getCause() instanceof Error error) {
                throw error;
            }
            throw new IllegalStateException(e.getCause());
        }
    }
}
