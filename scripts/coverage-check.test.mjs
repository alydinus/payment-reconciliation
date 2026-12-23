// Tests for scripts/coverage-check.mjs (specs/004-test-coverage AC-4, AC-5 and AC-8).
// Run with: node --test "scripts/*.test.mjs"
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import { hasTitle, main, splitRow } from "./coverage-check.mjs";

let dirs = [];
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

/** Writes files under a fresh temporary directory and returns its path. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "coverage-check-"));
  dirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(argv) {
  const out = [];
  const err = [];
  const code = main(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const SPEC = `# 001 · Demo
| ID | Required behaviour |
|---|---|
| FR-1 | Something. |

| ID | Constraint |
|---|---|
| NFR-1 | Something else. |

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | a | b | c | FR-1 |
| AC-2 | a | b | c | NFR-1 |
`;

const SOURCES = {
  "specs/001-demo/spec.md": SPEC,
  "src/Rules.java": `class Rules {\n  @Test\n  @DisplayName("FR-1 a rule holds")\n  void rule() {}\n}\n`,
  "web/app.test.ts": `describe("AC-2 | amounts", () => {\n  test('NFR-1 | a "quoted" \\'single\\' title', () => {});\n});\n`,
  "docs/GUIDE.md": "Run the demo and watch the balance.\n",
};

const MATRIX = `# Traceability
| ID | Level | File | Evidence |
|---|---|---|---|
| 001 FR-1 | service | src/Rules.java | FR-1 a rule holds |
| 001 NFR-1 | unit | web/app.test.ts | NFR-1 \\| a "quoted" 'single' title |
| 001 AC-1 | command | - | mvn verify -Pcoverage |
| 001 AC-2 | unit | web/app.test.ts | AC-2 \\| amounts |
| 001 AC-2 | docs | docs/GUIDE.md | watch the balance |
`;

describe("trace", () => {
  test("004 AC-4 | a complete matrix passes", () => {
    const root = tree({ ...SOURCES, "docs/TRACEABILITY.md": MATRIX });
    const result = run(["trace", "--root", root]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /5 rows cover all 4 spec IDs/);
  });

  test("004 AC-4 | a renamed title and a missing AC are both named", () => {
    const broken = MATRIX.replace("FR-1 a rule holds", "FR-1 a rule that was renamed")
      .split("\n").filter((line) => !line.startsWith("| 001 AC-1 ")).join("\n");
    const root = tree({ ...SOURCES, "docs/TRACEABILITY.md": broken });
    const result = run(["trace", "--root", root]);
    assert.equal(result.code, 1);
    assert.match(result.err, /no test titled "FR-1 a rule that was renamed" in src\/Rules\.java/);
    assert.match(result.err, /001 AC-1 has no row in the matrix/);
  });

  test("004 AC-4 | a missing file, an unknown level and an ID no spec defines are reported", () => {
    const extra = MATRIX + "| 001 AC-1 | unit | web/gone.test.ts | AC-1 x |\n| 001 AC-1 | manual | - | look |\n| 001 AC-9 | command | - | npm test |\n";
    const root = tree({ ...SOURCES, "docs/TRACEABILITY.md": extra });
    const result = run(["trace", "--root", root]);
    assert.equal(result.code, 1);
    assert.match(result.err, /file web\/gone\.test\.ts does not exist/);
    assert.match(result.err, /unknown level "manual"/);
    assert.match(result.err, /\(001 AC-9\): ID is not in any spec/);
  });

  test("004 AC-4 | docs evidence must appear in the document", () => {
    const root = tree({ ...SOURCES, "docs/TRACEABILITY.md": MATRIX.replace("watch the balance", "read the ledger") });
    const result = run(["trace", "--root", root]);
    assert.equal(result.code, 1);
    assert.match(result.err, /"read the ledger" not found in docs\/GUIDE\.md/);
  });

  test("004 AC-4 | a missing matrix fails", () => {
    const root = tree(SOURCES);
    assert.equal(run(["trace", "--root", root]).code, 1);
  });
});

describe("titles and rows", () => {
  test("004 FR-3 | test, test.describe, describe, it and @DisplayName titles match in any quotes", () => {
    assert.ok(hasTitle(`test("a | b", () => {})`, "a | b"));
    assert.ok(hasTitle("test.describe(`suite`, () => {})", "suite"));
    assert.ok(hasTitle(`describe('d', () => {})`, "d"));
    assert.ok(hasTitle(`it("i", () => {})`, "i"));
    assert.ok(hasTitle(`@DisplayName("NFR-4 sessions")`, "NFR-4 sessions"));
    assert.ok(hasTitle(`test("say \\"hi\\"", () => {})`, `say "hi"`));
    assert.ok(hasTitle(`test("004 UF-8 | a decision: $status", () => {})`, "004 UF-8 | a decision: $status"));
    assert.ok(!hasTitle(`const note = "a title that is only a string";`, "a title that is only a string"));
    assert.ok(!hasTitle(`test("a longer title", () => {})`, "a longer"));
  });

  test("004 FR-3 | table cells keep escaped pipes", () => {
    assert.deepEqual(splitRow("| 001 AC-1 | unit | f.ts | a \\| b |"), ["001 AC-1", "unit", "f.ts", "a | b"]);
    assert.equal(splitRow("not a row"), null);
  });
});

const JACOCO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd">
<report name="demo">
  <group name="shop">
    <package name="demo/shop">
      <class name="demo/shop/Wallet" sourcefilename="Wallet.java">
        <method name="pay" desc="()V" line="10"><counter type="LINE" missed="1" covered="3"/></method>
        <method name="stop" desc="()V" line="20"><counter type="LINE" missed="2" covered="0"/></method>
      </class>
      <sourcefile name="Wallet.java">
        <line nr="10" mi="0" ci="3" mb="0" cb="0"/>
        <line nr="11" mi="0" ci="2" mb="1" cb="1"/>
        <line nr="12" mi="2" ci="0" mb="0" cb="0"/>
        <line nr="20" mi="3" ci="0" mb="0" cb="0"/>
        <line nr="21" mi="1" ci="0" mb="0" cb="0"/>
        <counter type="LINE" missed="3" covered="2"/>
      </sourcefile>
      <counter type="LINE" missed="3" covered="2"/>
      <counter type="BRANCH" missed="1" covered="1"/>
    </package>
  </group>
  <counter type="INSTRUCTION" missed="6" covered="5"/>
  <counter type="BRANCH" missed="1" covered="9"/>
  <counter type="LINE" missed="3" covered="17"/>
</report>
`;

const SUMMARY = JSON.stringify({ total: { lines: { total: 200, covered: 180, skipped: 0, pct: 90 } } });
const EXCLUSIONS = JSON.stringify({ exclusions: [{ class: "demo.shop.Wallet", method: "stop", reason: "graceful shutdown only" }] });

function reports(floor) {
  return tree({
    "jacoco.xml": JACOCO,
    "coverage-summary.json": SUMMARY,
    "coverage-floor.json": JSON.stringify(floor),
    "coverage-exclusions.json": EXCLUSIONS,
  });
}

function floorArgs(root, ...more) {
  return ["floor", "--java", join(root, "jacoco.xml"), "--pages", join(root, "coverage-summary.json"),
    "--config", join(root, "coverage-floor.json"), "--exclusions", join(root, "coverage-exclusions.json"), ...more];
}

describe("floor", () => {
  test("004 AC-8 | coverage at or above every floor passes", () => {
    const root = reports({ java: { line: 85, branch: 90 }, pages: { line: 90 } });
    const result = run(floorArgs(root));
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /java\.line\s+17\/20\s+85\.00%/);
    assert.match(result.out, /Coverage floors hold/);
  });

  test("004 AC-8 | coverage below a floor fails and names each metric", () => {
    const root = reports({ java: { line: 86, branch: 91 }, pages: { line: 90.5 } });
    const result = run(floorArgs(root));
    assert.equal(result.code, 1);
    assert.match(result.err, /java\.line 85\.00% is below its floor of 86%/);
    assert.match(result.err, /java\.branch 90\.00% is below its floor of 91%/);
    assert.match(result.err, /pages\.line 90\.00% is below its floor of 90\.5%/);
  });

  test("004 AC-8 | either report can be checked alone", () => {
    const root = reports({ java: { line: 99 }, pages: { line: 90 } });
    assert.equal(run(["floor", "--pages", join(root, "coverage-summary.json"), "--config", join(root, "coverage-floor.json")]).code, 0);
    assert.equal(run(["floor", "--java", join(root, "jacoco.xml"), "--config", join(root, "coverage-floor.json")]).code, 1);
  });

  test("004 AC-5 | uncovered lines outside the exclusions are listed with class and method, excluded ones are not", () => {
    const root = reports({ java: { line: 80, branch: 80 }, pages: { line: 80 } });
    const result = run(floorArgs(root, "--list-uncovered"));
    assert.equal(result.code, 1);
    assert.match(result.out, /demo\.shop\.Wallet#pay\s+demo\/shop\/Wallet\.java:11\s+missed branches 1\/2/);
    assert.match(result.out, /demo\.shop\.Wallet#pay\s+demo\/shop\/Wallet\.java:12\s+missed instructions 2\/2/);
    assert.doesNotMatch(result.out, /Wallet#stop/);
    assert.match(result.err, /2 uncovered line\(s\) are not in the exclusions/);
  });

  test("004 AC-5 | with every uncovered method excluded the list is empty", () => {
    const root = reports({ java: { line: 80, branch: 80 } });
    writeFileSync(join(root, "coverage-exclusions.json"), JSON.stringify({ exclusions: [{ class: "demo.shop.Wallet", reason: "whole class" }] }));
    const result = run(floorArgs(root, "--list-uncovered"));
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /outside the exclusions: none/);
  });

  test("004 AC-8 | bad usage and an exclusion without a reason exit 2", () => {
    const root = reports({ java: { line: 80 } });
    assert.equal(run(["floor"]).code, 2);
    assert.equal(run(["nonsense"]).code, 2);
    writeFileSync(join(root, "coverage-exclusions.json"), JSON.stringify({ exclusions: [{ class: "demo.shop.Wallet" }] }));
    assert.equal(run(floorArgs(root, "--list-uncovered")).code, 2);
  });
});
