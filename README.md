# Payment reconciliation

A shop wallet and mock payment operator demonstrate immediate credits, recovery of missed notifications and safe concurrent spending. See [handover](docs/HANDOVER.md) for diagnostics, verification and session exports.

## Start

Install Docker with Compose. From the repository root run

```powershell
./scripts/setup.ps1
```

On macOS or Linux use `sh scripts/setup.sh` with OpenSSL installed. Setup generates disposable local credentials in an ignored `.env`, builds the services and returns once they are healthy. The first build downloads its dependencies and can take several minutes. Use `docker compose ps` to check readiness later. Keep credentials local. The generated values named SHOPPER_PASSWORD, OTHER_PASSWORD and ADMIN_PASSWORD correspond to the usernames shopper, other and admin. Retrieve them locally from the generated file without posting them in logs or chat.

Open [Shop](http://localhost:8080) and [operator demo](http://localhost:8081/demo). PostgreSQL initializes separate shop and operator databases, and each service applies its schema and seeds on startup.

## Code

| Folder | Content |
|---|---|
| `shop`, `operator` | The two Spring Boot services, Java 25 |
| `common` | What both services share: settings, transactions, strict JSON, signatures |
| `frontend` | The React and TypeScript pages, built into the service jars: the Northwire storefront with its mock product catalog, and the Ledgerline sandbox page of the mock operator ([spec 002](specs/002-storefront-ui/spec.md)), in Russian and English ([spec 003](specs/003-localization/spec.md)). `shared` holds the language core both pages use |
| `acceptance` | Scenarios that run both packaged services against PostgreSQL |
| `browser` | Playwright tests of the pages in a Compose project of their own |

To work on a page with live reload, start the demo and run `npm ci` and then `npm run dev:shop` or `npm run dev:operator` in `frontend`.

A database that the earlier Go version created keeps working. The schema is unchanged, so there is nothing to migrate. Rebuild with the setup script and keep the volume. See the [handover](docs/HANDOVER.md#moving-from-the-go-version).

## Language

Both pages open in Russian. The RU and EN buttons in the header switch the language at once, with no reload. Each page stores the choice in the browser's `localStorage` under `ui-lang`. The two pages run on different ports, so each remembers its own choice. The server is not involved: its JSON keeps English codes, and the pages translate them. Money stays in USD and follows the language's format: `80,00 $` in Russian and `$80.00` in English. The amount field accepts a dot or a comma.

To add a string, add a key to the `Messages` interface and to both dictionaries in `frontend/shop/src/messages.ts` or `frontend/operator/src/messages.ts`. The type check fails if either language lacks the key.

## Demonstrate

The steps use the English names. Press EN in each page's header to follow them word for word.

1. Sign in as shopper, add $100 and watch pending become confirmed. The ledger shows a notification credit.
2. Sign in as admin on the operator page and select manual mode. Start another top-up in the shop. Select its reference on the operator page and apply confirmed with withheld delivery.
3. Sign out, or open a private window to keep the shopper page visible, and sign in as admin in the shop and start reconciliation. Inspect the recovered reference, amount and time. The 30-second scheduler may already have recovered it. Select the reference on the operator page again, apply replay and verify the balance stays unchanged.
4. For the spending race, start with a fresh demo and exactly $100 available. The verification suite synchronizes requests against the two $80 orders and checks the result. A manual attempt with two shopper tabs may be sequential.
5. Restore operator auto mode for normal demonstrations.

## Verify

Use JDK 25, Maven 3.9 and Node.js 22 or newer. The pages must be built before the services, because the jars contain them.

```sh
cd frontend
npm ci
npm test
npm run build
cd ..
mvn verify
```

`mvn verify` runs the unit tests, packages the services and runs the scenarios. The scenarios and the operator's contract tests need RECON_TEST_DATABASE_URL and TEST_OPERATOR_DATABASE_URL pointing to a disposable PostgreSQL server, and **are skipped without them**. Each scenario creates and drops its own databases, so the role needs CREATEDB. Four scenarios run at once, so allow 400 connections.

Docker must be running for the browser suite. It creates and removes a separate Compose project, stops and restarts only its own shop container and leaves the demo untouched. `flows.spec.js` covers the payment requirements of spec 001. `storefront.spec.js` covers the storefront of spec 002 and changes no data. `i18n.spec.js` covers the Russian default and the language switch of spec 003. `playwright.config.js` saves English for both pages before each test, so the 001 and 002 suites keep their English assertions. `i18n.spec.js` clears that to test Russian.

```sh
cd browser
npm ci
npx playwright install chromium
npm run test:compose
```

To measure coverage, run `npm run coverage` in `frontend` and `mvn verify -Pcoverage`, then `node scripts/coverage-check.mjs floor --list-uncovered --java acceptance/target/site/jacoco-aggregate/jacoco.xml --pages frontend/coverage/coverage-summary.json`. [Coverage](docs/COVERAGE.md) has the results, the floors and what is deliberately untested, and [traceability](docs/TRACEABILITY.md) maps every requirement to its tests. `node scripts/coverage-check.mjs trace` checks that map.

GitHub Actions runs all of these checks on every pull request and on pushes to main, and fails if a database test was skipped, if coverage falls below its floor or if the traceability map is out of date. See the handover for evidence and limitations.

For a standalone PostgreSQL test fixture, run this PowerShell example from the project root in a fresh shell. It binds a random loopback port on a disposable server. Build the pages first. The timeout test deliberately holds a lock for 25 seconds, and the periodic scan test waits about 30 seconds alongside it.

```powershell
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString("N")
$container = docker run --rm -d -e POSTGRES_PASSWORD -p 127.0.0.1::5432 postgres:17-alpine -c max_connections=400
if ($LASTEXITCODE -ne 0) { throw "Could not start PostgreSQL" }
try {
    $port = (docker port $container 5432/tcp).Split(":")[-1]
    foreach ($attempt in 1..30) {
        docker exec $container pg_isready -q -h 127.0.0.1 -U postgres
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL did not become ready" }
    $env:RECON_TEST_DATABASE_URL = "postgres://postgres:$env:POSTGRES_PASSWORD@127.0.0.1:$port/postgres?sslmode=disable"
    $env:TEST_OPERATOR_DATABASE_URL = $env:RECON_TEST_DATABASE_URL
    mvn verify
    if ($LASTEXITCODE -ne 0) { throw "Tests failed" }
} finally {
    docker stop $container
    Remove-Item Env:POSTGRES_PASSWORD, Env:RECON_TEST_DATABASE_URL, Env:TEST_OPERATOR_DATABASE_URL
}
```

## Stop and reset

`docker compose stop shop` leaves the operator running for interruption tests. Use `docker compose start shop` to restart it. `docker compose down` preserves data. For a fresh demo, `docker compose down --volumes` permanently deletes this Compose project's database volume. Check the project before running it, then rerun setup.

The design and acceptance criteria are in [spec](specs/001-payment-reconciliation/spec.md) and [plan](specs/001-payment-reconciliation/plan.md).
