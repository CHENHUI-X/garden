const LOAD_TIMEOUT_MS = 8000;

/** Concurrent intents share one link. A failed or hung request can be retried on the next tap. */
export function lazyStylesheet(id: string, href: string): () => Promise<boolean> {
  let pending: Promise<boolean> | null = null;
  return () => {
    if (!pending) {
      pending = new Promise<boolean>((resolve) => {
        const link = document.createElement("link");
        let settled = false;
        const fail = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          link.onload = null;
          link.onerror = null;
          link.remove();
          pending = null;
          resolve(false);
        };
        // A stalled stylesheet (offline / captive portal) must not block the dialog forever.
        const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
        link.id = id;
        link.rel = "stylesheet";
        link.href = href;
        link.onload = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(true);
        };
        link.onerror = fail;
        document.head.appendChild(link);
      });
    }
    return pending;
  };
}
