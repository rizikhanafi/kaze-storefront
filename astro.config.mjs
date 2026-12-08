import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';

/**
 * `SITE_URL` has to be read here, not from `import.meta.env`.
 *
 * Astro does not load `.env` into `process.env` before evaluating this file, so
 * the old `process.env.SITE_URL` lookup was always undefined on a local build
 * and every canonical, OG URL and sitemap entry fell back to the placeholder
 * domain. `loadEnv` reads `.env` the same way the rest of the build does, so a
 * local build and a deployed build agree. On a host that injects real
 * environment variables (Vercel does), those still win because `loadEnv` falls
 * back to `process.env`.
 */
const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
const env = loadEnv(mode, process.cwd(), '');

const site = env.SITE_URL || process.env.SITE_URL || 'https://kaze.example.com';

/**
 * Pages that must never appear in the sitemap.
 *
 * `@astrojs/sitemap` includes every built page, including the 404, the cart and
 * the signed in pages. Listing a page that redirects to /login, or that only
 * makes sense with a session, is worse than not listing it at all.
 */
const EXCLUDED_FROM_SITEMAP = [
  '/account',
  '/cart',
  '/checkout',
  '/login',
  '/reset-password',
  '/404',
];

// Static output: catalog + content are fetched from WordPress / WooCommerce at
// build time. Rebuild (or fire a deploy hook) when the store changes.
export default defineConfig({
  site,
  output: 'static',
  devToolbar: { enabled: false },
  build: { format: 'directory' },
  integrations: [
    react(),
    sitemap({
      // A trailing slash is how `build.format: 'directory'` emits the URLs, so
      // the comparison has to normalise it or nothing would ever match.
      filter: (page) => {
        const path = new URL(page).pathname.replace(/\/+$/, '') || '/';
        return !EXCLUDED_FROM_SITEMAP.includes(path);
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
