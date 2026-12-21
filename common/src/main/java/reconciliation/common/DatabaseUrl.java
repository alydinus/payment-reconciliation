package reconciliation.common;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.StringJoiner;

/** Translates a {@code postgres://user:password@host:port/database?option=value} URL for JDBC. */
public record DatabaseUrl(String jdbcUrl, String username, String password) {

    public static DatabaseUrl parse(String value) {
        try {
            URI uri = URI.create(value);
            boolean supported = "postgres".equals(uri.getScheme()) || "postgresql".equals(uri.getScheme());
            if (!supported || uri.getHost() == null || uri.getRawUserInfo() == null) {
                throw new IllegalArgumentException();
            }
            String[] user = uri.getRawUserInfo().split(":", 2);
            String username = decode(user[0]);
            String database = uri.getPath() == null || uri.getPath().length() < 2 ? username : uri.getPath().substring(1);
            // Statement timeouts end every query sooner. The socket timeout only covers a silent network failure.
            StringJoiner options = new StringJoiner("&", "?", "");
            options.add("connectTimeout=3").add("socketTimeout=40").add("tcpKeepAlive=true");
            if (uri.getRawQuery() != null) {
                for (String option : uri.getRawQuery().split("&")) {
                    options.add(option.replaceFirst("^search_path=", "currentSchema="));
                }
            }
            String address = uri.getHost() + ":" + (uri.getPort() < 0 ? 5432 : uri.getPort());
            return new DatabaseUrl(
                    "jdbc:postgresql://" + address + "/" + URLEncoder.encode(database, StandardCharsets.UTF_8) + options,
                    username, user.length == 2 ? decode(user[1]) : "");
        } catch (IllegalArgumentException e) {
            // The cause can contain the password, so it is not attached.
            throw new IllegalStateException("invalid configuration DATABASE_URL");
        }
    }

    private static String decode(String value) {
        // URLDecoder reads "+" as a space, which is only right in a query string.
        return URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8);
    }

    @Override
    public String toString() {
        return "DatabaseUrl[" + jdbcUrl + "]";
    }
}
