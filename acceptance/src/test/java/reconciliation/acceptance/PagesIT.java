package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** The packaged services must serve their pages. The browser tests cover what the pages do. */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class PagesIT {

    private static final Pattern ASSET = Pattern.compile("(?:src|href)=\"(/[^\"]+)\"");

    @Test
    @DisplayName("FR-5 FR-7 both pages arrive with everything they refer to")
    void pages() {
        try (Fixture f = new Fixture()) {
            requirePage(f.shopUrl, "/");
            requirePage(f.operatorUrl, "/demo");
            f.shopper.get(f.shopUrl + "/web/missing.js").expect(404);
            f.shopper.get(f.operatorUrl + "/demo/assets/missing.js").expect(404);
            f.shopper.get(f.operatorUrl + "/").expect(404);
        }
    }

    @Test
    @DisplayName("005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new")
    void signInPage() {
        try (Fixture f = new Fixture()) {
            requirePage(f.shopUrl, "/sign-in");
            requirePage(f.shopUrl, "/sign-in?next=x");
            f.shopper.get(f.shopUrl + "/sign-in/").expect(404);
            f.shopper.get(f.shopUrl + "/other").expect(404);
        }
    }

    private static void requirePage(String service, String path) {
        Client client = new Client();
        String page = client.get(service + path).expect(200).text();
        assertTrue(page.contains("id=\"root\""), page);
        List<String> assets = ASSET.matcher(page).results().map((MatchResult match) -> match.group(1)).toList();
        assertEquals(2, assets.stream().filter(asset -> asset.endsWith(".js") || asset.endsWith(".css")).count(), page);
        assets.forEach(asset -> assertTrue(client.get(service + asset).expect(200).body().length > 0, asset));
    }
}
