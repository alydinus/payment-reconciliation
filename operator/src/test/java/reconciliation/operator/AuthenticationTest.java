package reconciliation.operator;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.Cookie;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import reconciliation.common.ErrorHandler;

/** AC-9: service credentials and browser credentials are independent. No case may need the database. */
class AuthenticationTest {

    private static final String LOGIN = "{\"username\":\"admin\",\"password\":\"admin-test\"}";

    private final MockMvc operator = service(null, new Access("service", "admin-test", "session"));

    static MockMvc service(Payments payments, Access access) {
        return MockMvcBuilders.standaloneSetup(new PaymentController(payments, access), new DemoController(payments, access))
                .setControllerAdvice(new ErrorHandler()).build();
    }

    @ParameterizedTest
    @ValueSource(strings = {"/payments", "/demo/payments"})
    @DisplayName("AC-9 anonymous requests are rejected")
    void anonymous(String path) throws Exception {
        operator.perform(get(path)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("AC-9 one credential does not open the other interface")
    void credentialsAreIndependent() throws Exception {
        operator.perform(get("/demo/payments").header("Authorization", "Bearer service")).andExpect(status().isUnauthorized());
        operator.perform(get("/payments").cookie(new Cookie("operator_session", "session"))).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("AC-9 cross-origin sign-in is rejected")
    void crossOriginLogin() throws Exception {
        operator.perform(post("/login").content(LOGIN).header("Host", "localhost").header("Origin", "https://other.example"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("AC-9 sign-in sets a strict HTTP-only cookie")
    void login() throws Exception {
        operator.perform(post("/login").content(LOGIN).header("Host", "localhost").header("Origin", ""))
                .andExpect(status().isNoContent())
                .andExpect(cookie().value("operator_session", "session"))
                .andExpect(header().string("Set-Cookie", Matchers.allOf(
                        Matchers.containsString("HttpOnly"), Matchers.containsString("SameSite=Strict"))));
    }

    /** An invalid mode stops an accepted request before it needs the database. */
    @ParameterizedTest
    @CsvSource({"https://other.example,403", "http://example.com,400"})
    @DisplayName("AC-9 controls accept only their own origin")
    void controlOrigins(String origin, int expected) throws Exception {
        operator.perform(post("/demo/mode").content("{\"mode\":\"invalid\"}").cookie(new Cookie("operator_session", "session"))
                .header("Host", "example.com").header("Origin", origin)).andExpect(status().is(expected));
    }
}
