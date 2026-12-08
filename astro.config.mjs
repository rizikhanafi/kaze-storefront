import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// Static output: catalog + content are fetched from WordPress / WooCommerce at
// build time. Rebuild (or fire a deploy hook) when the store changes.
export default defineConfig({
  site: process.env.SITE_URL || 'https://kaze.example.com',
  output: 'static',
  devToolbar: { enabled: false },
  build: { format: 'directory' },
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
  },
});
