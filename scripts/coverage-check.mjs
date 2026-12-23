#!/usr/bin/env node
// Traceability and coverage-floor checks (specs/004-test-coverage, FR-3 and FR-7).
// Node 22, no dependencies.
//
//   node scripts/coverage-check.mjs trace [--matrix docs/TRACEABILITY.md] [--specs specs] [--root .]
//   node scripts/coverage-check.mjs floor [--java jacoco.xml] [--pages coverage-summary.json]
//        [--config coverage-floor.json] [--exclusions coverage-exclusions.json] [--list-uncovered]
//
// Exit codes: 0 all checks pass, 1 a check failed, 2 bad usage or unreadable input.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LEVELS = new Set(["unit", "component", "service", "browser", "docs", "command"]);
const TEST_LEVELS = new Set(["unit", "component", "service", "browser"]);

class UsageError extends Error {}

// ---------------------------------------------------------------- arguments

function parseArgs(argv, { flags = [], options = [] }) {
  const result = { flags: new Set(), options: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const name = arg.replace(/^--/, "");
    if (flags.includes(name) && arg.startsWith("--")) {
      result.flags.add(name);
    } else if (options.includes(name) && arg.startsWith("--")) {
      if (i + 1 >= argv.length) throw new UsageError(`${arg} needs a value`);
      result.options[name] = argv[++i];
    } else {
      throw new UsageError(`unknown argument ${arg}`);
    }
  }
  return result;
}

function readText(path, what) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new UsageError(`cannot read ${what} ${path}: ${error.code ?? error.message}`);
  }
}

function readJson(path, what) {
  const text = readText(path, what);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${what} ${path} is not valid JSON: ${error.message}`);
  }
}

// ---------------------------------------------------------------- trace

/** Splits a Markdown table row on unescaped pipes and unescapes `\|`. */
export function splitRow(line) {
  let body = line.trim();
  if (!body.startsWith("|")) return null;
  body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  const cells = [];
  let current = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && body[i + 1] === "|") {
      current += "|";
      i++;
    } else if (body[i] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += body[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function stripCode(cell) {
  const match = /^`(.*)`$/s.exec(cell);
  return match ? match[1] : cell;
}

/** Parses every `| ID | Level | File | Evidence |` row of the matrix. */
export function parseMatrix(text) {
  const rows = [];
  const problems = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const cells = splitRow(line);
    if (!cells) return;
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) return; // separator
    if (cells[0].toLowerCase() === "id") return; // heading
    const where = `matrix line ${index + 1}`;
    if (cells.length !== 4) {
      problems.push(`${where}: expected 4 cells (ID | Level | File | Evidence), found ${cells.length}`);
      return;
    }
    const [id, level, file, evidence] = cells.map(stripCode);
    if (!/^\d{3} (UF|FR|NFR|AC)-\d+$/.test(id)) {
      problems.push(`${where}: ID "${id}" is not like "001 AC-6"`);
      return;
    }
    rows.push({ id, level, file, evidence, line: index + 1 });
  });
  return { rows, problems };
}

/** Collects `NNN ID` for the first-column FR, NFR, AC and UF IDs of every specs/NNN-x/spec.md. */
export function collectSpecIds(specsDir) {
  const ids = new Set();
  let dirs;
  try {
    dirs = readdirSync(specsDir).filter((name) => /^\d{3}-/.test(name)).sort();
  } catch (error) {
    throw new UsageError(`cannot read specs directory ${specsDir}: ${error.code ?? error.message}`);
  }
  for (const dir of dirs) {
    const specPath = join(specsDir, dir, "spec.md");
    if (!existsSync(specPath)) continue;
    const prefix = dir.slice(0, 3);
    for (const line of readFileSync(specPath, "utf8").split(/\r?\n/)) {
      const match = /^\|\s*((?:UF|FR|NFR|AC)-\d+)\s*\|/.exec(line);
      if (match) ids.add(`${prefix} ${match[1]}`);
    }
  }
  return ids;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when `source` declares a test or suite titled exactly `title`:
 * @DisplayName("…"), test("…", test.describe("…", describe("…" or it("…",
 * with ', " or ` quotes. Parameterized titles are matched literally.
 */
export function hasTitle(source, title) {
  const callee = String.raw`(?:@DisplayName|\btest\.describe|\bdescribe|\btest|\bit)\s*\(\s*`;
  return ['"', "'", "`"].some((quote) => {
    // In the source a quote matching the delimiter is escaped with a backslash.
    const literal = title.replace(/\\/g, "\\\\").split(quote).join(`\\${quote}`);
    const plain = new RegExp(callee + escapeRegex(quote + title + quote));
    const escaped = new RegExp(callee + escapeRegex(quote + literal + quote));
    return plain.test(source) || escaped.test(source);
  });
}

export function trace({ matrixPath, specsDir, root }) {
  const problems = [];
  if (!existsSync(matrixPath)) {
    return { problems: [`matrix ${matrixPath} does not exist`], rows: 0 };
  }
  const { rows, problems: parseProblems } = parseMatrix(readFileSync(matrixPath, "utf8"));
  problems.push(...parseProblems);

  const specIds = collectSpecIds(specsDir);
  const sources = new Map();
  for (const row of rows) {
    const where = `matrix line ${row.line} (${row.id})`;
    if (!specIds.has(row.id)) problems.push(`${where}: ID is not in any spec`);
    if (!LEVELS.has(row.level)) {
      problems.push(`${where}: unknown level "${row.level}"`);
      continue;
    }
    if (row.level === "command") {
      if (row.file && row.file !== "-" && !existsSync(resolve(root, row.file))) {
        problems.push(`${where}: file ${row.file} does not exist`);
      }
      if (!row.evidence) problems.push(`${where}: no command given`);
      continue;
    }
    const path = resolve(root, row.file);
    if (!row.file || row.file === "-" || !existsSync(path) || !statSync(path).isFile()) {
      problems.push(`${where}: file ${row.file || "(none)"} does not exist`);
      continue;
    }
    if (!sources.has(path)) sources.set(path, readFileSync(path, "utf8"));
    const source = sources.get(path);
    if (TEST_LEVELS.has(row.level)) {
      if (!hasTitle(source, row.evidence)) {
        problems.push(`${where}: no test titled "${row.evidence}" in ${row.file}`);
      }
    } else if (!source.includes(row.evidence)) {
      // docs: the evidence is a literal passage of the document.
      problems.push(`${where}: "${row.evidence}" not found in ${row.file}`);
    }
  }

  const mapped = new Set(rows.map((row) => row.id));
  for (const id of [...specIds].sort()) {
    if (!mapped.has(id)) problems.push(`${id} has no row in the matrix`);
  }
  return { problems, rows: rows.length, ids: specIds.size };
}

// ---------------------------------------------------------------- jacoco

function attributes(text) {
  const attrs = {};
  for (const match of text.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

/**
 * Reads a JaCoCo XML report (plain or report-aggregate with <group>s).
 * Returns report-level counters, per-package counters, classes with methods,
 * and source files with their line entries.
 */
export function parseJacoco(xml) {
  const report = { counters: {}, packages: new Map(), classes: [], sourcefiles: [] };
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[^>]*?)?)\s*(\/?)>/g;
  const body = xml.replace(/<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/g, "");
  for (const match of body.matchAll(tag)) {
    const [, closing, name, rawAttrs, selfClosing] = match;
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = attributes(rawAttrs);
    const node = { name, attrs };
    const parent = stack.at(-1);
    const packageNode = stack.findLast((n) => n.name === "package");
    if (name === "counter" && parent) {
      const counter = { missed: Number(attrs.missed), covered: Number(attrs.covered) };
      if (parent.name === "report") report.counters[attrs.type] = counter;
      if (parent.name === "package") {
        const pkg = report.packages.get(parent.attrs.name) ?? {};
        const sum = pkg[attrs.type] ?? { missed: 0, covered: 0 };
        sum.missed += counter.missed;
        sum.covered += counter.covered;
        pkg[attrs.type] = sum;
        report.packages.set(parent.attrs.name, pkg);
      }
    } else if (name === "class" && packageNode) {
      node.methods = [];
      report.classes.push({
        name: attrs.name.replaceAll("/", "."),
        packageName: packageNode.attrs.name,
        sourcefile: attrs.sourcefilename,
        methods: node.methods,
      });
    } else if (name === "method" && parent?.name === "class") {
      if (attrs.line !== undefined) parent.methods.push({ name: attrs.name, line: Number(attrs.line) });
    } else if (name === "sourcefile" && packageNode) {
      node.lines = [];
      report.sourcefiles.push({ packageName: packageNode.attrs.name, name: attrs.name, lines: node.lines });
    } else if (name === "line" && parent?.name === "sourcefile") {
      parent.lines.push({
        nr: Number(attrs.nr),
        mi: Number(attrs.mi ?? 0),
        ci: Number(attrs.ci ?? 0),
        mb: Number(attrs.mb ?? 0),
        cb: Number(attrs.cb ?? 0),
      });
    }
    if (!selfClosing) stack.push(node);
  }
  return report;
}

/** Every line with missed instructions or branches, mapped to class#method. */
export function uncoveredLines(report) {
  const result = [];
  for (const file of report.sourcefiles) {
    const methods = report.classes
      .filter((c) => c.packageName === file.packageName && c.sourcefile === file.name)
      .flatMap((c) => c.methods.map((m) => ({ className: c.name, method: m.name, line: m.line })))
      .sort((a, b) => a.line - b.line);
    for (const line of file.lines) {
      if (line.mi === 0 && line.mb === 0) continue;
      const owner = methods.findLast((m) => m.line <= line.nr);
      result.push({
        className: owner?.className ?? `${file.packageName.replaceAll("/", ".")}.?`,
        method: owner?.method ?? "?",
        file: `${file.packageName}/${file.name}`,
        ...line,
      });
    }
  }
  return result;
}

export function isExcluded(entry, exclusions) {
  return exclusions.some((ex) => {
    if (ex.method === undefined) {
      return entry.className === ex.class || entry.className.startsWith(`${ex.class}$`);
    }
    if (entry.className !== ex.class) return false;
    // A lambda inside the method compiles to lambda$<method>$N.
    return entry.method === ex.method || entry.method.startsWith(`lambda$${ex.method}$`);
  });
}

function loadExclusions(path) {
  const data = readJson(path, "exclusions");
  const list = Array.isArray(data) ? data : data.exclusions;
  if (!Array.isArray(list)) throw new UsageError(`exclusions ${path} has no "exclusions" array`);
  list.forEach((ex, index) => {
    if (typeof ex.class !== "string" || typeof ex.reason !== "string" || !ex.reason.trim()) {
      throw new UsageError(`exclusion ${index} in ${path} needs "class" and a non-empty "reason"`);
    }
  });
  return list;
}

// ---------------------------------------------------------------- floor

function pct(counter) {
  if (!counter) return 100;
  const total = counter.missed + counter.covered;
  return total === 0 ? 100 : (counter.covered / total) * 100;
}

function fmt(value) {
  return `${value.toFixed(2)}%`;
}

export function floor({ javaPath, pagesPath, config, exclusionsPath, listUncovered, out }) {
  const failures = [];
  const metrics = [];

  if (javaPath) {
    const report = parseJacoco(readText(javaPath, "JaCoCo report"));
    if (!report.counters.LINE) throw new UsageError(`${javaPath} has no report-level LINE counter`);
    out("Java coverage by package (raw):");
    out(`  ${"package".padEnd(40)} ${"lines".padStart(8)} ${"branches".padStart(9)}`);
    for (const [name, counters] of [...report.packages].sort(([a], [b]) => a.localeCompare(b))) {
      out(`  ${name.replaceAll("/", ".").padEnd(40)} ${fmt(pct(counters.LINE)).padStart(8)} ${fmt(pct(counters.BRANCH)).padStart(9)}`);
    }
    metrics.push({ name: "java.line", counter: report.counters.LINE, floor: config.java?.line });
    metrics.push({ name: "java.branch", counter: report.counters.BRANCH, floor: config.java?.branch });

    if (listUncovered) {
      const exclusions = exclusionsPath ? loadExclusions(exclusionsPath) : [];
      const remaining = uncoveredLines(report).filter((entry) => !isExcluded(entry, exclusions));
      out("");
      if (remaining.length === 0) {
        out("Uncovered lines outside the exclusions: none");
      } else {
        out(`Uncovered lines outside the exclusions: ${remaining.length}`);
        for (const e of remaining) {
          const what = [];
          if (e.mi > 0) what.push(`missed instructions ${e.mi}/${e.mi + e.ci}`);
          if (e.mb > 0) what.push(`missed branches ${e.mb}/${e.mb + e.cb}`);
          out(`  ${e.className}#${e.method}  ${e.file}:${e.nr}  ${what.join(", ")}`);
        }
        failures.push(`${remaining.length} uncovered line(s) are not in the exclusions`);
      }
    }
  }

  if (pagesPath) {
    const summary = readJson(pagesPath, "coverage summary");
    const lines = summary?.total?.lines;
    if (typeof lines?.pct !== "number") throw new UsageError(`${pagesPath} has no total.lines.pct`);
    metrics.push({ name: "pages.line", value: lines.pct, covered: lines.covered, total: lines.total, floor: config.pages?.line });
  }

  out("");
  out(`  ${"metric".padEnd(12)} ${"covered".padStart(15)} ${"raw".padStart(8)} ${"floor".padStart(6)}  status`);
  for (const m of metrics) {
    const value = m.value ?? pct(m.counter);
    const covered = m.counter ? m.counter.covered : m.covered;
    const total = m.counter ? m.counter.missed + m.counter.covered : m.total;
    const hasFloor = typeof m.floor === "number";
    const ok = !hasFloor || value >= m.floor;
    const status = hasFloor ? (ok ? "ok" : "BELOW FLOOR") : "no floor";
    out(`  ${m.name.padEnd(12)} ${`${covered ?? 0}/${total ?? 0}`.padStart(15)} ${fmt(value).padStart(8)} ${(hasFloor ? `${m.floor}%` : "-").padStart(6)}  ${status}`);
    if (!ok) failures.push(`${m.name} ${fmt(value)} is below its floor of ${m.floor}%`);
  }
  return { failures };
}

// ---------------------------------------------------------------- main

const USAGE = `usage:
  coverage-check.mjs trace [--matrix docs/TRACEABILITY.md] [--specs specs] [--root .]
  coverage-check.mjs floor [--java jacoco.xml] [--pages coverage-summary.json]
                           [--config coverage-floor.json] [--exclusions coverage-exclusions.json]
                           [--list-uncovered]`;

export function main(argv, { out = console.log, err = console.error } = {}) {
  const [command, ...rest] = argv;
  try {
    if (command === "trace") {
      const { options } = parseArgs(rest, { options: ["matrix", "specs", "root"] });
      const root = resolve(options.root ?? ".");
      const result = trace({
        matrixPath: options.matrix ? resolve(options.matrix) : join(root, "docs", "TRACEABILITY.md"),
        specsDir: options.specs ? resolve(options.specs) : join(root, "specs"),
        root,
      });
      if (result.problems.length > 0) {
        err(`Traceability check failed with ${result.problems.length} problem(s):`);
        for (const problem of result.problems) err(`  - ${problem}`);
        return 1;
      }
      out(`Traceability check passed: ${result.rows} rows cover all ${result.ids} spec IDs.`);
      return 0;
    }
    if (command === "floor") {
      const { flags, options } = parseArgs(rest, {
        flags: ["list-uncovered"],
        options: ["java", "pages", "config", "exclusions"],
      });
      if (!options.java && !options.pages) throw new UsageError("give --java, --pages or both");
      if (flags.has("list-uncovered") && !options.java) throw new UsageError("--list-uncovered needs --java");
      const config = readJson(resolve(options.config ?? "coverage-floor.json"), "floor config");
      const { failures } = floor({
        javaPath: options.java && resolve(options.java),
        pagesPath: options.pages && resolve(options.pages),
        config,
        exclusionsPath: resolve(options.exclusions ?? "coverage-exclusions.json"),
        listUncovered: flags.has("list-uncovered"),
        out,
      });
      if (failures.length > 0) {
        for (const failure of failures) err(`FAIL ${failure}`);
        return 1;
      }
      out("Coverage floors hold.");
      return 0;
    }
    throw new UsageError(command ? `unknown command ${command}` : "no command given");
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    err(`coverage-check: ${error.message}`);
    err(USAGE);
    return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
