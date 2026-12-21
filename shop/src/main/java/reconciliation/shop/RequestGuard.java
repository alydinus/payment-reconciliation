package reconciliation.shop;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import org.springframework.web.filter.OncePerRequestFilter;
import reconciliation.common.Json;

/** Forbids caching and rejects browser mutations that come from another origin. */
final class RequestGuard extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.setHeader("Cache-Control", "no-store");
        String origin = request.getHeader("Origin");
        boolean fromBrowser = request.getMethod().equals("POST") && !request.getRequestURI().equals("/webhooks/operator")
                && origin != null && !origin.isEmpty();
        if (fromBrowser && !origin.equals(request.getScheme() + "://" + request.getHeader("Host"))) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json");
            response.getOutputStream().write(Json.write(Map.of("error", "invalid_origin")));
            return;
        }
        chain.doFilter(request, response);
    }
}
