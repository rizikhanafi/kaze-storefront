/**
 * robots.txt, generated at build time.
 *
 * This is a route rather than a file in `public/` because the `Sitemap:` line
 * must be an absolute URL. A static file would either hardcode the production
 * domain (wrong on localhost and on every preview deployment) or omit the
 * sitemap entirely, and that line is what gets the sitemap found.
 *
 * `site` comes from `SITE_URL`, which `astro.config.mjs` now loads from `.env`
 * as well as from real environment variables.
 */
import type { APIRoute } from 'astro';

/** Pages that sit behind a sign in, so they have no value in search results. */
const DISALLOWED = ['/account', '/checkout', '/cart', '/login', '/reset-password'];

export const GET: APIRoute = ({ site }) => {
  const origin = site ?? new URL('https://kaze.example.com');

  // The sitemap integration writes `sitemap-index.xml`, which points at the
  // per-locale files. Submit the index, not the child.
  const sitemapUrl = new URL('sitemap-index.xml', origin).href;

  const body = [
    'User-agent: *',
    'Allow: /',
    '',
    '# These pages sit behind a sign in, so they have no value in search results.',
    '# Crawling them only wastes crawl budget and can surface a redirect to',
    '# /login as if it were the page itself.',
    ...DISALLOWED.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${sitemapUrl}`,
    '',
  ].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
