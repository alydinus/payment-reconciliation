import type { Reply, Request } from "./api";

const storageKey = (user: string, intent: string) => "shop-intent:" + user + ":" + intent;

export const hasIntent = (user: string, intent: string) => sessionStorage.getItem(storageKey(user, intent)) !== null;

export const UNKNOWN_OUTCOME = "Could not confirm the outcome. Submit the same request to retry safely.";

/**
 * Sends a mutation under a key that outlives lost replies, reloads and new sign-ins. The key is
 * dropped only once the outcome is known. Returns "unknown" if it is not, or "denied" if the
 * session no longer matches.
 */
export async function submitIntent<T>(
  request: Request, user: string, path: string, body: object, intent: string,
): Promise<Reply<T> | "unknown" | "denied"> {
  const name = storageKey(user, intent);
  const key = sessionStorage.getItem(name) ?? crypto.randomUUID();
  sessionStorage.setItem(name, key);
  try {
    const reply = await request<T>(path, body, key);
    if (reply.status >= 500) return "unknown";
    if (reply.status === 401 || reply.status === 403) return "denied";
    sessionStorage.removeItem(name);
    return reply;
  } catch {
    return "unknown";
  }
}
