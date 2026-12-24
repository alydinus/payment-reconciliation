package reconciliation.shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import jakarta.servlet.ServletException;
import java.io.IOException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** 004 FR-5: the origin guard and the no-store header, without a server. */
class RequestGuardTest {

    private static final String HOST = "shop.test:8080";

    private final RequestGuard guard = new RequestGuard();
    private final MockFilterChain chain = new MockFilterChain();
    private final MockHttpServletResponse response = new MockHttpServletResponse();

    private static MockHttpServletRequest request(String method, String path, String origin) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.addHeader("Host", HOST);
        if (origin != null) {
            request.addHeader("Origin", origin);
        }
        return request;
    }

    private void filter(MockHttpServletRequest request) throws ServletException, IOException {
        guard.doFilter(request, response, chain);
    }

    private void assertPassed() {
        assertNotNull(chain.getRequest(), "the request should reach the application");
        assertEquals(200, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://evil.example", "http://shop.test", "http://shop.test:8081", "https://shop.test:8080",
            "http://shop.test:8080/", "null"})
    @DisplayName("001 NFR-4 a cross-origin POST is rejected before it reaches the application")
    void crossOrigin(String origin) throws Exception {
        filter(request("POST", "/api/topups", origin));
        assertNull(chain.getRequest(), "the application must not see the request");
        assertEquals(403, response.getStatus());
        assertEquals("application/json", response.getContentType());
        assertEquals("{\"error\":\"invalid_origin\"}", response.getContentAsString());
        assertEquals("no-store", response.getHeader("Cache-Control"));
    }

    @Test
    @DisplayName("001 NFR-4 a same-origin POST passes")
    void sameOrigin() throws Exception {
        filter(request("POST", "/api/topups", "http://" + HOST));
        assertPassed();
    }

    @Test
    @DisplayName("001 NFR-4 a same-origin POST over HTTPS passes")
    void sameOriginSecure() throws Exception {
        MockHttpServletRequest request = request("POST", "/api/login", "https://" + HOST);
        request.setScheme("https");
        filter(request);
        assertPassed();
    }

    @Test
    @DisplayName("001 FR-2 the operator's webhook is not subject to the browser origin check")
    void webhookExempt() throws Exception {
        filter(request("POST", "/webhooks/operator", "https://evil.example"));
        assertPassed();
    }

    @Test
    @DisplayName("001 NFR-4 only the exact webhook path is exempt")
    void webhookPrefixNotExempt() throws Exception {
        filter(request("POST", "/webhooks/operator/extra", "https://evil.example"));
        assertNull(chain.getRequest());
        assertEquals(403, response.getStatus());
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "HEAD", "OPTIONS", "PUT", "DELETE"})
    @DisplayName("001 NFR-4 requests other than POST are not subject to the origin check")
    void otherMethods(String method) throws Exception {
        filter(request(method, "/api/wallet", "https://evil.example"));
        assertPassed();
    }

    @Test
    @DisplayName("001 NFR-4 a POST without an Origin header passes")
    void missingOrigin() throws Exception {
        filter(request("POST", "/api/topups", null));
        assertPassed();
    }

    @Test
    @DisplayName("001 NFR-4 a POST with an empty Origin header passes")
    void emptyOrigin() throws Exception {
        filter(request("POST", "/api/topups", ""));
        assertPassed();
    }
}
