package reconciliation.common;

import java.util.ArrayList;
import java.util.List;
import org.springframework.context.SmartLifecycle;

/**
 * Background loops that start with the service and stop before its HTTP listener and pools do.
 * Work that a stop interrupts must be safe to repeat, because a crash interrupts it too.
 */
public final class Workers implements SmartLifecycle {

    @FunctionalInterface
    public interface Loop {
        void run() throws InterruptedException;
    }

    private final List<Loop> loops;
    private final List<Thread> threads = new ArrayList<>();

    public Workers(List<Loop> loops) {
        this.loops = List.copyOf(loops);
    }

    @Override
    public synchronized void start() {
        for (Loop loop : loops) {
            threads.add(Thread.ofVirtual().start(() -> {
                try {
                    loop.run();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
        }
    }

    @Override
    public synchronized void stop() {
        threads.forEach(Thread::interrupt);
        try {
            for (Thread thread : threads) {
                thread.join(2000);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        threads.clear();
    }

    @Override
    public synchronized boolean isRunning() {
        return !threads.isEmpty();
    }
}
