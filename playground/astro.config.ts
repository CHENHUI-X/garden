import type { AstroIntegration } from "astro";
import { defineConfig } from "astro/config";

import charm from "./charm.theme.ts";

const perfOverrides: AstroIntegration = {
  name: "studio-perf-overrides",
  hooks: {
    "astro:config:setup": ({ updateConfig }) => {
      updateConfig({
        build: {
          inlineStylesheets: "auto",
        },
        vite: {
          build: {
            assetsInlineLimit: 4096,
          },
        },
      });
    },
  },
};

export default defineConfig({
  prefetch: false,
  site: "https://life.xuchenhui.cc/",
  output: "static",
  server: { port: 4322 },
  integrations: [
    charm,
    perfOverrides,
  ],
});
