package reconciliation.operator;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reconciliation.common.Workers;

/** Confirms payments created in automatic mode once their delay has passed. */
final class AutoConfirmation implements Workers.Loop {

    private static final Logger log = LoggerFactory.getLogger(AutoConfirmation.class);

    private final Payments payments;

    AutoConfirmation(Payments payments) {
        this.payments = payments;
    }

    @Override
    public void run() throws InterruptedException {
        while (true) {
            Thread.sleep(50);
            try {
                for (int i = 0; i < 50 && payments.confirmNextDue(); i++) {
                    // Each confirmation commits on its own.
                }
            } catch (RuntimeException e) {
                if (Thread.currentThread().isInterrupted()) {
                    return;
                }
                log.warn("operator auto confirmation failed: {}", e.getClass().getSimpleName());
            }
        }
    }
}
