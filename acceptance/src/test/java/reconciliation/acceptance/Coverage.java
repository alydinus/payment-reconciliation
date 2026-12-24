package reconciliation.acceptance;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.jacoco.core.data.ExecutionDataStore;
import org.jacoco.core.data.ExecutionDataWriter;
import org.jacoco.core.data.SessionInfoStore;
import org.jacoco.core.runtime.RemoteControlReader;
import org.jacoco.core.runtime.RemoteControlWriter;

/**
 * Collects JaCoCo data from the service processes when the build runs with {@code -Pcoverage}.
 *
 * <p>The scenarios end a service with a forced kill, which skips the agent's own write at JVM exit. So every
 * agent connects to one loopback collector in this JVM, and {@link #dump} asks it for its data just before the
 * kill. Without the {@code coverage.agent} property nothing here runs and the services start as before.
 */
final class Coverage {

    private static final long DUMP_TIMEOUT_NANOS = TimeUnit.SECONDS.toNanos(2);
    private static final String AGENT = System.getProperty("coverage.agent", "");
    private static Coverage instance;

    private final ServerSocket server;
    private final Path file;
    private final Map<String, CompletableFuture<Connection>> waiting = new ConcurrentHashMap<>();
    private final ExecutionDataStore data = new ExecutionDataStore();
    private final SessionInfoStore infos = new SessionInfoStore();

    private Coverage(ServerSocket server, Path file) {
        this.server = server;
        this.file = file;
    }

    static boolean enabled() {
        return !AGENT.isEmpty();
    }

    /** The JVM arguments that attach the agent for one service process, or none without coverage. */
    static List<String> agentArguments(String session) {
        if (!enabled()) {
            return List.of();
        }
        return List.of("-javaagent:" + AGENT + "=output=tcpclient,address=127.0.0.1,port=" + collector().server.getLocalPort()
                + ",includes=reconciliation.*,sessionid=" + session);
    }

    static String newSession(String service) {
        return service + "-" + UUID.randomUUID();
    }

    /** Fetches the data of a live process. A failure is reported and never fails the scenario. */
    static void dump(String session) {
        if (!enabled()) {
            return;
        }
        try {
            collector().request(session);
        } catch (Exception e) {
            System.err.println("coverage: no data from " + session + ": " + e);
        }
    }

    private static synchronized Coverage collector() {
        if (instance == null) {
            try {
                ServerSocket server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
                Coverage started = new Coverage(server, Path.of(System.getProperty("coverage.file")));
                Thread acceptor = new Thread(started::accept, "coverage-collector");
                acceptor.setDaemon(true);
                acceptor.start();
                Runtime.getRuntime().addShutdownHook(new Thread(started::save, "coverage-save"));
                System.out.println("coverage: services run with the JaCoCo agent " + AGENT + ", collector on 127.0.0.1:"
                        + server.getLocalPort());
                instance = started;
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }
        return instance;
    }

    private void accept() {
        while (true) {
            try {
                Socket socket = server.accept();
                Thread reader = new Thread(() -> new Connection(socket).run(), "coverage-agent");
                reader.setDaemon(true);
                reader.start();
            } catch (IOException e) {
                System.err.println("coverage: collector stopped: " + e);
                return;
            }
        }
    }

    private void request(String session) throws Exception {
        long deadline = System.nanoTime() + DUMP_TIMEOUT_NANOS;
        try {
            // The agent connects before the service's main method, but its first reply may still be in flight.
            Connection connection = waiting.computeIfAbsent(session, key -> new CompletableFuture<>())
                    .get(remaining(deadline), TimeUnit.NANOSECONDS);
            connection.dump().get(remaining(deadline), TimeUnit.NANOSECONDS);
        } finally {
            waiting.remove(session);
        }
    }

    private static long remaining(long deadline) {
        return Math.max(0, deadline - System.nanoTime());
    }

    private void merge(SessionInfoStore newInfos, ExecutionDataStore newData) {
        synchronized (Coverage.class) {
            newInfos.accept(infos);
            newData.accept(data);
            save();
        }
    }

    /** Writes everything collected so far. The lock keeps parallel scenarios and the exit hook from mixing files. */
    private void save() {
        synchronized (Coverage.class) {
            try {
                Files.createDirectories(file.toAbsolutePath().getParent());
                try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(file))) {
                    ExecutionDataWriter writer = new ExecutionDataWriter(out);
                    infos.accept(writer);
                    data.accept(writer);
                }
            } catch (IOException e) {
                System.err.println("coverage: cannot write " + file + ": " + e);
            }
        }
    }

    /** One agent connection. Its first dump tells the session ID, later ones answer {@link #dump}. */
    private final class Connection {

        private final Socket socket;
        private RemoteControlWriter writer;
        private CompletableFuture<Void> pending;
        private String session;
        private boolean registered;
        private SessionInfoStore newInfos = new SessionInfoStore();
        private ExecutionDataStore newData = new ExecutionDataStore();

        Connection(Socket socket) {
            this.socket = socket;
        }

        void run() {
            try (socket) {
                RemoteControlReader reader = new RemoteControlReader(socket.getInputStream());
                reader.setSessionInfoVisitor(info -> {
                    session = info.getId();
                    newInfos.visitSessionInfo(info);
                });
                // A lambda, not a method reference: each dump goes into a fresh store.
                reader.setExecutionDataVisitor(execution -> newData.visitClassExecution(execution));
                synchronized (this) {
                    writer = new RemoteControlWriter(socket.getOutputStream());
                    writer.visitDumpCommand(true, false);
                }
                while (reader.read()) {
                    collected();
                }
                // The process ended on its own and sent its last data without an answer block.
                collected();
            } catch (IOException e) {
                // A forced kill can cut the connection in the middle of a block.
            } catch (RuntimeException e) {
                System.err.println("coverage: unreadable data from " + session + ": " + e);
            } finally {
                CompletableFuture<Void> open;
                synchronized (this) {
                    open = pending;
                    pending = null;
                }
                if (open != null) {
                    open.completeExceptionally(new IOException("the agent disconnected"));
                }
            }
        }

        private void collected() {
            merge(newInfos, newData);
            newInfos = new SessionInfoStore();
            newData = new ExecutionDataStore();
            // Take the answered request before announcing the session, so a request sent after it waits for its own reply.
            CompletableFuture<Void> done;
            synchronized (this) {
                done = pending;
                pending = null;
            }
            if (done != null) {
                done.complete(null);
            }
            if (session != null && !registered) {
                registered = true;
                waiting.computeIfAbsent(session, key -> new CompletableFuture<>()).complete(this);
            }
        }

        synchronized CompletableFuture<Void> dump() throws IOException {
            if (pending == null) {
                pending = new CompletableFuture<>();
                writer.visitDumpCommand(true, false);
            }
            return pending;
        }
    }
}
