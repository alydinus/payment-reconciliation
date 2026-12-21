package reconciliation.common;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Function;
import javax.sql.DataSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.transaction.support.TransactionTemplate;

/** A bounded connection pool whose work always runs in a transaction with a time limit. */
public final class Database implements AutoCloseable {

    /** Deadlock and serialization failures roll back completely, so the work is safe to repeat. */
    private static final Set<String> RETRYABLE = Set.of("40P01", "40001");
    private static final int MAX_RETRIES = 3;

    private final DataSource source;
    private final DataSourceTransactionManager transactions;
    private final JdbcClient sql;

    private Database(DataSource source) {
        this.source = source;
        this.transactions = new DataSourceTransactionManager(source);
        this.sql = JdbcClient.create(source);
    }

    public static Database open(String url, String name, int maxConnections) {
        DatabaseUrl parsed = DatabaseUrl.parse(url);
        HikariConfig config = new HikariConfig();
        config.setPoolName(name);
        config.setJdbcUrl(parsed.jdbcUrl());
        config.setUsername(parsed.username());
        config.setPassword(parsed.password());
        config.setMaximumPoolSize(maxConnections);
        config.setMinimumIdle(Math.min(2, maxConnections));
        config.setIdleTimeout(Duration.ofMinutes(1).toMillis());
        config.setConnectionTimeout(Duration.ofSeconds(3).toMillis());
        return new Database(new HikariDataSource(config));
    }

    /** Runs the packaged schema as one transaction. The script must be safe to repeat on every start. */
    public void applySchema() {
        String script;
        try {
            script = new ClassPathResource("schema.sql").getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        transact(Duration.ofSeconds(10), statements -> statements.sql(script).update());
    }

    /**
     * Commits the work or rolls all of it back. The limit covers the statements, rounded up to whole
     * seconds. Waiting for a pooled connection is bounded separately.
     */
    public <T> T transact(Duration limit, Function<JdbcClient, T> work) {
        TransactionTemplate template = new TransactionTemplate(transactions);
        template.setTimeout((int) Math.max(1, limit.plusNanos(999_999_999).toSeconds()));
        for (int retries = 0; ; retries++) {
            try {
                return template.execute(status -> work.apply(sql));
            } catch (DataAccessException e) {
                if (retries == MAX_RETRIES || !isRetryable(e)) {
                    throw e;
                }
                try {
                    Thread.sleep(ThreadLocalRandom.current().nextInt(5, 25));
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
        }
    }

    private static boolean isRetryable(DataAccessException error) {
        return error.getMostSpecificCause() instanceof SQLException cause && RETRYABLE.contains(cause.getSQLState());
    }

    /** Takes one connection out of the pool, for work that depends on a session-level lock. */
    public Session openSession() {
        try {
            return new Session(source.getConnection());
        } catch (SQLException e) {
            throw new DataAccessResourceFailureException("no connection available", e);
        }
    }

    @Override
    public void close() {
        if (source instanceof HikariDataSource pool) {
            pool.close();
        }
    }

    public final class Session {
        private final Connection connection;
        private final Database database;

        private Session(Connection connection) {
            this.connection = connection;
            this.database = new Database(new SingleConnectionDataSource(connection, true));
        }

        public Database database() {
            return database;
        }

        /** Returns the connection to the pool, or closes it for good if its session state is unknown. */
        public void release(boolean reusable) {
            if (!reusable && source instanceof HikariDataSource pool) {
                pool.evictConnection(connection);
            }
            try {
                connection.close();
            } catch (SQLException e) {
                // The pool discards a connection that it cannot reset.
            }
        }
    }
}
