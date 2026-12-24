import { useSyncExternalStore, type MouseEvent } from "react";

/** The shop's two pages. Any other address counts as the storefront; the server serves only these. */
export type Path = "/" | "/sign-in";

const listeners = new Set<() => void>();

/** The page for the current address, read now. Event handlers use it where a hook value could be stale. */
export function currentPath(): Path {
  return window.location.pathname === "/sign-in" ? "/sign-in" : "/";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Back and Forward change the address without going through go().
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

/** The current page, updated by go() and by Back and Forward. */
export function usePath(): Path {
  return useSyncExternalStore(subscribe, currentPath);
}

/**
 * Shows another page without a reload. The only place that writes the browser history, so the
 * address and the view cannot disagree. Going to the page already shown adds no history entry.
 */
export function go(path: Path, { replace = false }: { replace?: boolean } = {}) {
  if (path === window.location.pathname && !replace) {
    window.scrollTo(0, 0);
    return;
  }
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  for (const listener of listeners) listener();
  // A new page starts at its top, as a reload did. Scrolling after the push lets the browser keep the
  // old page's position for Back. Replacing keeps the place: it only corrects the address.
  if (!replace) window.scrollTo(0, 0);
}

/** A link's click handler: a plain primary click stays in the page, anything else is the browser's. */
export function followLink(path: Path) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(path);
  };
}
