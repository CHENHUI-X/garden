/** Concurrent intents share one link. A failed request can be retried on the next tap. */
export function lazyStylesheet(id: string, href: string): () => Promise<boolean> {
  let pending: Promise<boolean> | null = null;
  return () => {
    if (!pending) {
      pending = new Promise<boolean>((resolve) => {
        const link = document.createElement("link");
        link.id = id;
        link.rel = "stylesheet";
        link.href = href;
        link.onload = () => resolve(true);
        link.onerror = () => {
          link.remove();
          pending = null;
          resolve(false);
        };
        document.head.appendChild(link);
      });
    }
    return pending;
  };
}
