package reconciliation.common;

import java.net.InetAddress;
import java.net.UnknownHostException;

/** A {@code LISTEN_ADDR} such as {@code :8080} for every interface or {@code 127.0.0.1:8080}. */
public record ListenAddress(InetAddress host, int port) {

    public static ListenAddress parse(String value) {
        int colon = value.lastIndexOf(':');
        try {
            String host = value.substring(0, colon).replaceAll("^\\[|]$", "");
            int port = Integer.parseInt(value.substring(colon + 1));
            if (port < 0 || port > 65535) {
                throw new NumberFormatException();
            }
            return new ListenAddress(host.isEmpty() ? null : InetAddress.getByName(host), port);
        } catch (IndexOutOfBoundsException | NumberFormatException | UnknownHostException e) {
            throw new IllegalStateException("invalid configuration LISTEN_ADDR", e);
        }
    }
}
