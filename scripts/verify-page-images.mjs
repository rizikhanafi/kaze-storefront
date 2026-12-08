/**
 * Verifies that every <img> on a page actually decodes in a real browser.
 *
 *   node scripts/verify-page-images.mjs [baseUrl] [path ...]
 *
 * Lazy loading means a plain page load leaves most images unfetched, so this
 * forces every image to load (sets loading=eager, strips lazy srcset handling,
 * scrolls the page) and then reports any img whose naturalWidth is 0. That is
 * the browser's own verdict on whether the image is broken.
 */
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const paths = process.argv.slice(3).length
  ? process.argv.slice(3)
  : ['/', '/shop', '/product/original-cat-t-shirt'];

const browser = await chromium.launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true });

let totalBroken = 0;

for (const path of paths) {
  const page = await context.newPage();
  const failed = [];

  page.on('requestfailed', (request) => {
    if (/\.(jpe?g|png|webp|avif|gif|svg)(\?|$)/i.test(request.url())) {
      failed.push(`${request.failure()?.errorText} ${request.url()}`);
    }
  });
  page.on('response', (response) => {
    if (/\.(jpe?g|png|webp|avif|gif|svg)(\?|$)/i.test(response.url()) && response.status() >= 400) {
      failed.push(`${response.status()} ${response.url()}`);
    }
  });

  await page.goto(`${base}${path}`, { waitUntil: 'load' });

  // Force every image to load regardless of lazy attributes or viewport.
  const result = await page.evaluate(async () => {
    const images = [...document.images];
    for (const img of images) {
      img.loading = 'eager';
      img.removeAttribute('loading');
      // Re-assign to retrigger a load that lazy loading deferred.
      const src = img.getAttribute('src');
      if (src && !img.complete) img.src = src;
    }
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return images.map((img) => ({
      src: img.currentSrc || img.src,
      naturalWidth: img.naturalWidth,
      complete: img.complete,
    }));
  });

  const broken = result.filter((img) => img.complete && img.naturalWidth === 0);
  const pending = result.filter((img) => !img.complete);
  const uniqueFailed = [...new Set(failed)];

  console.log(`\n${path}`);
  console.log(`  <img> tags: ${result.length}`);
  console.log(`  decoded ok: ${result.length - broken.length - pending.length}`);
  console.log(`  broken:     ${broken.length}`);
  if (pending.length) console.log(`  still loading: ${pending.length}`);
  if (uniqueFailed.length) console.log(`  network failures: ${uniqueFailed.length}`);

  for (const img of broken.slice(0, 8)) console.log(`    BROKEN ${img.src}`);
  for (const failure of uniqueFailed.slice(0, 8)) console.log(`    NET ${failure}`);

  totalBroken += broken.length + uniqueFailed.length;
  await page.close();
}

await browser.close();

console.log(totalBroken === 0 ? '\nAll images decoded successfully.' : `\nPROBLEMS: ${totalBroken}`);
process.exit(totalBroken === 0 ? 0 : 1);
