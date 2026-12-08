// Starlight sidecar for the end-user guide. Built output is copied into
// site/dist/docs/ by .github/workflows/deploy-site.yml. See change: add-end-user-docs.

import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { CATEGORIES, flattenRegistry } from "./src/docs-registry.ts";

const { pages } = flattenRegistry();

export default defineConfig({
  site: "https://pi-dashboard.dev",
  base: "/docs",
  output: "static",
  trailingSlash: "ignore",
  integrations: [
    starlight({
      title: "pi-dashboard guide",
      description: "How to use pi-dashboard: sessions, chat, tools, flows, git and more.",
      favicon: "/favicon.png",
      customCss: ["./src/styles/docs-theme.css"],
      head: [
        { tag: "link", attrs: { rel: "preconnect", href: "https://fonts.googleapis.com" } },
        { tag: "link", attrs: { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" } },
        {
          tag: "link",
          attrs: {
            rel: "stylesheet",
            href: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap",
          },
        },
      ],
      components: {
        ThemeProvider: "./src/components/overrides/ThemeProvider.astro",
        ThemeSelect: "./src/components/overrides/ThemeSelect.astro",
      },
      sidebar: CATEGORIES.map((c) => ({
        label: c.label,
        items: pages.filter((p) => p.category === c.id).map((p) => ({ label: p.title, slug: p.slug })),
      })),
      pagefind: true,
    }),
  ],
});
