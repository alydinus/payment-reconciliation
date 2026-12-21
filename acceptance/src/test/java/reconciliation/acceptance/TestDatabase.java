package reconciliation.acceptance;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.net.URI;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import reconciliation.common.DatabaseUrl;

/**
 * A disposable database on the server in RECON_TEST_DATABASE_URL. The reconciliation lock spans a
 * whole database, so separate ones let scenarios run side by side.
 */
final class TestDatabase implements AutoCloseable {

    static final String VARIABLE = "RECON_TEST_DATABASE_URL";

    private final String name = "recon_test_" + UUID.randomUUID().toString().replace("-", "");
    private final DatabaseUrl server = DatabaseUrl.parse(System.getenv(VARIABLE));
    private final String url;
    private final HikariDataSource pool;
    private final JdbcClient sql;

    TestDatabase() {
        administer("CREATE DATABASE " + name);
        URI base = URI.create(System.getenv(VARIABLE));
        url = base.getScheme() + "://" + base.getRawAuthority() + "/" + name
                + (base.getRawQuery() == null ? "" : "?" + base.getRawQuery());
        DatabaseUrl parsed = DatabaseUrl.parse(url);
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(parsed.jdbcUrl());
        config.setUsername(parsed.username());
        config.setPassword(parsed.password());
        config.setMaximumPoolSize(4);
        config.setMinimumIdle(0);
        pool = new HikariDataSource(config);
        sql = JdbcClient.create(pool);
    }

    String url() {
        return url;
    }

    JdbcClient sql() {
        return sql;
    }

    int count(String query, Object... params) {
        return sql.sql(query).params(params).query(Integer.class).single();
    }

    /** A connection of its own, for tests that hold locks. */
    Connection connect() throws SQLException {
        DatabaseUrl parsed = DatabaseUrl.parse(url);
        return DriverManager.getConnection(parsed.jdbcUrl(), parsed.username(), parsed.password());
    }

    private void administer(String statement) {
        try (Connection connection = DriverManager.getConnection(server.jdbcUrl(), server.username(), server.password());
             var command = connection.createStatement()) {
            command.execute(statement);
        } catch (SQLException e) {
            throw new IllegalStateException("cannot manage the isolated database: " + e.getSQLState(), e);
        }
    }

    @Override
    public void close() {
        pool.close();
        administer("DROP DATABASE " + name + " WITH (FORCE)");
    }
}
