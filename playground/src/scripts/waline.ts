import { lazyStylesheet } from "./lazy-stylesheet";

const base = "https://cdn.jsdelivr.net/npm/@waline/client@3/dist";
const loadStyles = lazyStylesheet("studio-waline-css", `${base}/waline.css`);

// Both readers use the same CDN resources. The browser shares the module
// request and the stylesheet loader shares a single link across comments.
export async function loadWaline(): Promise<typeof import("@waline/client/full")> {
  let timer: number | undefined;
  try {
    const [styled, client] = await Promise.race([
      Promise.all([loadStyles(), import(/* @vite-ignore */ `${base}/waline.js`)]),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("Waline load timeout")), 10000);
      }),
    ]);
    if (!styled) throw new Error("Waline stylesheet unavailable");
    return client;
  } finally {
    window.clearTimeout(timer);
  }
}
