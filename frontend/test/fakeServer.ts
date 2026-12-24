import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

/**
 * A fake network for page tests. It replaces `globalThis.fetch` with a route table keyed
 * `"METHOD /path"` and records every request, so a test can answer the page and then check
 * exactly what the page sent. No mocking library is involved.
 *
 * A handler may return a reply (`{ status, body }`), throw (a lost reply: fetch rejects with
 * the thrown error), or return `pending()` (a reply that never comes; the page's own
 * `AbortSignal` still aborts it). A request with no route fails the fetch and the test.
 */

/** One request as the page sent it. Header names are lower case, as `Headers` stores them. */
export interface FakeRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  /** The parsed JSON body, the raw text if it is not JSON, or undefined when there is none. */
  body: unknown;
}

export interface FakeReply {
  status: number;
  /** Sent as JSON. Leave it out for an empty body (a 204, for example). */
  body?: unknown;
  /** Sent as is instead of `body`, to answer with something that is not JSON. */
  raw?: string;
}

export type Handler = (request: FakeRequest) => FakeReply | Promise<FakeReply>;

/** A route is a handler or a fixed reply. */
export type Routes = Record<string, Handler | FakeReply>;

export interface FakeServer {
  /** Every request in the order it was sent, matched or not. */
  readonly requests: FakeRequest[];
  /** Adds or replaces routes. */
  on(routes: Routes): void;
  /** The requests sent to one route, `"METHOD /path"`. */
  calls(route: string): FakeRequest[];
}

/** A reply that never arrives. */
export function pending(): Promise<never> {
  return new Promise<never>(() => {});
}

/** A handler for a lost reply: fetch rejects the way a broken connection does. */
export function lost(): never {
  throw new TypeError("Failed to fetch");
}

/** A JSON reply. */
export function json(status: number, body?: unknown): FakeReply {
  return body === undefined ? { status } : { status, body };
}

const routes = new Map<string, Handler>();
const requests: FakeRequest[] = [];
const unmatched: string[] = [];
let realFetch: typeof globalThis.fetch | undefined;

const server: FakeServer = {
  requests,
  on(next) {
    for (const [route, value] of Object.entries(next)) {
      routes.set(normalize(route), typeof value === "function" ? value : () => value);
    }
  },
  calls(route) {
    const key = normalize(route);
    return requests.filter((request) => request.method + " " + request.path === key);
  },
};

function normalize(route: string): string {
  const [method = "", path = ""] = route.trim().split(/\s+/, 2);
  return method.toUpperCase() + " " + path;
}

function readUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function parseBody(body: BodyInit | null | undefined): unknown {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== "string") throw new Error("fakeServer only understands string bodies");
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function toResponse(reply: FakeReply): Response {
  const empty = reply.raw === undefined && reply.body === undefined;
  const text = reply.raw ?? (empty ? null : JSON.stringify(reply.body));
  return new Response(text, {
    status: reply.status,
    headers: empty ? {} : { "Content-Type": reply.raw === undefined ? "application/json" : "text/plain" },
  });
}

async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(readUrl(input), "http://localhost");
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  const request: FakeRequest = {
    method: (init.method ?? "GET").toUpperCase(),
    path: url.pathname,
    headers,
    body: parseBody(init.body),
  };
  requests.push(request);
  const key = request.method + " " + request.path;
  const handler = routes.get(key);
  if (!handler) {
    unmatched.push(key);
    throw new Error("fakeServer: no route for " + key);
  }
  const signal = init.signal;
  if (signal?.aborted) throw abortError(signal);
  const reply = Promise.resolve().then(() => handler(request));
  if (!signal) return toResponse(await reply);
  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    reply.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        try {
          resolve(toResponse(value));
        } catch (error) {
          reject(error);
        }
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/** Replaces fetch with the fake and starts from an empty route table and log. */
export function install(initial: Routes = {}): FakeServer {
  if (!realFetch) realFetch = globalThis.fetch;
  routes.clear();
  requests.length = 0;
  unmatched.length = 0;
  globalThis.fetch = fakeFetch;
  // jsdom has no layout, so its scrollTo only logs an error.
  if (typeof window !== "undefined") window.scrollTo = () => {};
  server.on(initial);
  return server;
}

/**
 * Puts the real fetch back. Throws if the page asked for a route that does not exist, since
 * the page itself may have swallowed the failed fetch.
 */
export function restore(): void {
  if (realFetch) globalThis.fetch = realFetch;
  realFetch = undefined;
  routes.clear();
  const missing = unmatched.splice(0);
  if (missing.length) throw new Error("fakeServer: requests with no route: " + missing.join(", "));
}

/** Unmounts what the test rendered, clears both stores, returns to `/` and restores fetch. */
export function resetPage(): void {
  cleanup();
  try {
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
  } finally {
    restore();
  }
}

/**
 * The usual setup for a component test file: a fresh fake server before each test, and
 * `resetPage` after it. Call it once at the top level of the file.
 */
export function useFakeServer(initial: Routes = {}): FakeServer {
  beforeEach(() => {
    install(initial);
  });
  afterEach(() => {
    resetPage();
  });
  return server;
}
