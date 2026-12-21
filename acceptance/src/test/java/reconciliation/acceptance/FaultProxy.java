package reconciliation.acceptance;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import tools.jackson.databind.node.ObjectNode;

/** Sits between the shop and the operator so that a scenario can lose, delay or alter traffic. */
final class FaultProxy implements AutoCloseable {

    record Call(String method, String path, String query, Map<String, String> headers, byte[] body) {
        boolean isListing() {
            return method.equals("GET") && path.equals("/payments");
        }

        boolean startsAfter(int cursor) {
            return ("&" + query + "&").contains("&after=" + cursor + "&");
        }
    }

    /** @param status 0 closes the connection without any response */
    record Reply(int status, byte[] body) {
        static final Reply DROPPED = new Reply(0, new byte[0]);

        static Reply status(int status) {
            return new Reply(status, new byte[0]);
        }
    }

    interface Upstream {
        Reply forward(Call call);
    }

    interface Hook {
        Reply handle(Call call, Upstream next) throws Exception;
    }

    private static final Hook TRANSPARENT = (call, next) -> next.forward(call);

    private final HttpServer server;
    private final String target;
    private final Client client = new Client();
    private volatile Hook hook = TRANSPARENT;

    FaultProxy(String target) {
        this.target = target;
        this.server = serve(this::handle);
    }

    String url() {
        return url(server);
    }

    void intercept(Hook replacement) {
        hook = replacement;
    }

    void restore() {
        hook = TRANSPARENT;
    }

    /** Lets a scenario change each successful listing page before the shop sees it. */
    void editPages(Consumer<ObjectNode> edit) {
        intercept((call, next) -> {
            Reply reply = next.forward(call);
            if (!call.isListing() || reply.status() != 200) {
                return reply;
            }
            ObjectNode page = (ObjectNode) Client.JSON.readTree(reply.body());
            edit.accept(page);
            return new Reply(200, Client.JSON.writeValueAsBytes(page));
        });
    }

    private Reply handle(Call call) throws Exception {
        return hook.handle(call, this::forward);
    }

    private Reply forward(Call call) {
        Client.Reply reply = client.send(call.method(), target + call.path() + (call.query().isEmpty() ? "" : "?" + call.query()),
                call.body(), call.headers());
        return reply.failure() == null ? new Reply(reply.status(), reply.body()) : Reply.status(502);
    }

    interface Handler {
        Reply handle(Call call) throws Exception;
    }

    /** Starts a small local server. Also used on its own to lose a reply after the work is done. */
    static HttpServer serve(Handler handler) {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
            server.createContext("/", exchange -> respond(exchange, handler));
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    static String url(HttpServer server) {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private static void respond(HttpExchange exchange, Handler handler) throws IOException {
        // Closing an exchange that never sent headers closes its connection.
        try (exchange) {
            Map<String, String> headers = new HashMap<>();
            for (String name : new String[] {"Authorization", "Content-Type", "X-Timestamp", "X-Signature"}) {
                if (exchange.getRequestHeaders().getFirst(name) != null) {
                    headers.put(name, exchange.getRequestHeaders().getFirst(name));
                }
            }
            String query = exchange.getRequestURI().getRawQuery();
            Reply reply = handler.handle(new Call(exchange.getRequestMethod(), exchange.getRequestURI().getPath(),
                    query == null ? "" : query, headers, exchange.getRequestBody().readAllBytes()));
            if (reply.status() != 0) {
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(reply.status(), reply.body().length == 0 ? -1 : reply.body().length);
                exchange.getResponseBody().write(reply.body());
            }
        } catch (IOException e) {
            // The caller gave up first, which several scenarios provoke.
        } catch (Exception e) {
            throw new IOException(e);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
