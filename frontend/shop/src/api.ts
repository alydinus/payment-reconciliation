export interface TopUp { id: string; amountCents: number; status: string; createdAt: string }
export interface Order { id: string; amountCents: number; status: string; createdAt: string }
export interface Attempt { id: string; orderId: string; status: string; error?: string; createdAt: string }
export interface Entry {
  id: string; deltaCents: number; source: string; topUpId?: string; orderId?: string; runId?: string; createdAt: string;
}
export interface Account {
  username: string; balanceCents: number; topUps: TopUp[]; orders: Order[]; attempts: Attempt[]; entries: Entry[];
}
export interface Issue { id: string; shopRef: string; paymentId: string; reason: string; createdAt: string }
export interface Recovery extends Entry { paymentId?: string }
export interface Run {
  id: string; status: string; startedAt: string; finishedAt?: string; scanned: number; duplicates: number;
  error?: string; recovered: Recovery[]; discrepancies: Issue[];
}
export interface RunList { runs: Run[]; totalRuns: number; notificationIssues: Issue[] }

/** Any reply may be an error, so every field has to be checked before use. */
export type Reply<T> = { ok: boolean; status: number; data: Partial<T> & { error?: string } };
export type Request = <T>(path: string, body?: object, key?: string) => Promise<Reply<T>>;

export async function send<T>(path: string, user: string | null, body?: object, key?: string): Promise<Reply<T>> {
  const headers: Record<string, string> = {};
  if (user) headers["X-Shop-User"] = user;
  if (body) headers["Content-Type"] = "application/json";
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  return { ok: response.ok, status: response.status, data: response.status === 204 ? {} : await response.json() };
}
