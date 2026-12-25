import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import domainsConfig from "./src/config/domains.json" with { type: "json" };

const profileKey = (process.env.SITE_PROFILE || domainsConfig.default).trim();
const activeDomain = domainsConfig.profiles[profileKey];
if (!activeDomain) {
  throw new Error(
    `Unknown SITE_PROFILE "${profileKey}". Expected one of: ${Object.keys(domainsConfig.profiles).join(", ")}`
  );
}

export default defineConfig({
  site: activeDomain.siteUrl,
  trailingSlash: "always",
  compressHTML: true,
  devToolbar: {
    enabled: false,
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: "hover",
  },
  integrations: [sitemap()],
  markdown: {
    shikiConfig: {
      themes: {
        dark: "vitesse-dark",
        light: "vitesse-light",
      },
      wrap: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      cssCodeSplit: true,
      assetsInlineLimit: 4096,
    },
  },
});
