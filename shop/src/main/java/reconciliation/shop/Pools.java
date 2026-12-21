package reconciliation.shop;

import reconciliation.common.Database;

/**
 * Separate connection limits, so that slow registrations cannot starve shoppers and a scan always
 * has its own session for the reconciliation lock.
 */
record Pools(Database main, Database registration, Database coordinator) implements AutoCloseable {

    static Pools open(String url) {
        Database main = Database.open(url, "shop", 20);
        try {
            main.applySchema();
        } catch (RuntimeException e) {
            main.close();
            throw e;
        }
        return new Pools(main, Database.open(url, "registration", 2), Database.open(url, "coordinator", 1));
    }

    @Override
    public void close() {
        coordinator.close();
        registration.close();
        main.close();
    }
}
