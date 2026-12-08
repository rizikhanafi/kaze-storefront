/**
 * End-to-end check of the sign up / sign in / checkout flow.
 *
 *   node scripts/e2e-auth-checkout.mjs [baseUrl]
 *
 * Drives a real browser against the running storefront and the live WordPress
 * install:
 *
 *   1. checkout is gated when signed out
 *   2. signing up creates a real customer and returns to checkout
 *   3. placing the order creates a real WooCommerce order
 *   4. the order is attributed to the signed in customer
 *
 * Prints PASS/FAIL per step and exits non-zero on failure.
 */
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const stamp = Date.now();
const EMAIL = `e2e${stamp}@example.com`;
const PASSWORD = 'E2eStrongPass123!';

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  // Keep the source URL so an expected failure can be filtered by endpoint
  // rather than by status code, which would hide genuine 400s.
  consoleErrors.push(`${message.text()} :: ${message.location()?.url ?? ''}`);
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

// Verbose trace of Store API calls, so a silent checkout failure is diagnosable.
const storeTrace = [];
page.on('response', async (response) => {
  const url = response.url();
  if (!url.includes('/wp-json/')) return;
  const line = `${response.status()} ${response.request().method()} ${url.replace(/^https:\/\/[^/]+/, '')}`;
  storeTrace.push(line);
  if (response.status() >= 400) {
    const body = await response.text().catch(() => '');
    storeTrace.push(`   body: ${body.slice(0, 300)}`);
  }
});

try {
  /* ---------------------------------------------------------------------- */
  /* 0. Navigation: search, active state and overlay accessibility          */
  /* ---------------------------------------------------------------------- */
  await page.goto(`${base}/shop`, { waitUntil: 'load' });
  await page.waitForTimeout(1800);

  // The header search box used to submit to /shop?q=... which nothing read, so
  // every query silently landed on the unfiltered grid. It must now filter.
  await page.fill('#product-search', 'hoodie');
  await page.waitForTimeout(700);
  const searched = await page.evaluate(() => {
    const slugs = [...document.querySelectorAll('a[href^="/product/"]')]
      .map((a) => a.getAttribute('href').replace('/product/', ''))
      .filter((slug, i, arr) => arr.indexOf(slug) === i);
    const text = document.body.innerText.replace(/\s+/g, ' ');
    return {
      count: slugs.length,
      allHoodies: slugs.every((slug) => /hoodie/.test(slug)),
      label: text.match(/(\d+) results?/)?.[0] ?? null,
      url: window.location.search,
    };
  });
  record(
    'search filters the grid',
    searched.count > 0 && searched.allHoodies,
    `${searched.count} result(s), ${searched.label}, url ${searched.url}`,
  );

  // A query with no match must say so rather than show the whole catalog.
  await page.fill('#product-search', 'zzzznothing');
  await page.waitForTimeout(700);
  const noMatch = await page.evaluate(() => {
    const text = document.body.innerText.replace(/\s+/g, ' ');
    return {
      notice: /No results for/i.test(text),
      cards: document.querySelectorAll('a[href^="/product/"]').length,
    };
  });
  record(
    'empty search shows a no results notice',
    noMatch.notice && noMatch.cards === 0,
    `${noMatch.cards} card(s)`,
  );

  // The current section is marked in the nav.
  await page.goto(`${base}/shop/men`, { waitUntil: 'load' });
  await page.waitForTimeout(1600);
  const activeNav = await page.evaluate(() => {
    const current = document.querySelector('nav[aria-label="Primary"] a[aria-current="page"]');
    return {
      label: current?.textContent?.trim() ?? null,
      count: document.querySelectorAll('nav[aria-label="Primary"] a[aria-current]').length,
    };
  });
  record(
    'nav marks the current section',
    activeNav.count === 1 && activeNav.label === 'Men',
    `${activeNav.label}, ${activeNav.count} marked`,
  );

  // The search overlay must behave like a dialog, not a floating div.
  await page.getByRole('button', { name: /search products/i }).click();
  await page.waitForTimeout(600);
  const searchDialog = await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"][aria-label="Search the store"]');
    return {
      modal: el?.getAttribute('aria-modal') ?? null,
      scrollLocked: document.documentElement.style.overflow === 'hidden',
      focusInside: Boolean(el && el.contains(document.activeElement)),
    };
  });
  record(
    'search overlay is an accessible dialog',
    searchDialog.modal === 'true' && searchDialog.scrollLocked && searchDialog.focusInside,
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // Mobile menu: dialog semantics, focus trap, focus return.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`${base}/shop/men`, { waitUntil: 'load' });
  await page.waitForTimeout(1600);
  await page.getByRole('button', { name: /open menu/i }).click();
  await page.waitForTimeout(700);
  const menuState = await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"][aria-label="Site menu"]');
    return {
      modal: el?.getAttribute('aria-modal') ?? null,
      scrollLocked: document.documentElement.style.overflow === 'hidden',
      focusInside: Boolean(el && el.contains(document.activeElement)),
    };
  });
  let trapped = true;
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const el = document.querySelector('[role="dialog"][aria-label="Site menu"]');
      return Boolean(el && el.contains(document.activeElement));
    });
    if (!inside) trapped = false;
  }
  record(
    'mobile menu traps focus and locks scroll',
    menuState.modal === 'true' && menuState.scrollLocked && menuState.focusInside && trapped,
  );

  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  const menuClosed = await page.evaluate(() => ({
    closed: !document.querySelector('[role="dialog"][aria-label="Site menu"]'),
    scrollRestored: document.documentElement.style.overflow !== 'hidden',
    focusReturned: document.activeElement?.getAttribute('aria-label') === 'Open menu',
  }));
  record(
    'closing the menu restores scroll and focus',
    menuClosed.closed && menuClosed.scrollRestored && menuClosed.focusReturned,
  );
  await page.setViewportSize({ width: 1280, height: 900 });

  /* ---------------------------------------------------------------------- */
  /* 1. Add a product to the bag                                            */
  /* ---------------------------------------------------------------------- */
  await page.goto(`${base}/product/original-cat-t-shirt`, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /add to bag/i }).first().click();
  await page.waitForTimeout(1200);

  const cartState = await page.evaluate(() => {
    const raw = window.localStorage.getItem('kaze-cart-v1');
    const lines = raw ? JSON.parse(raw) : [];
    return { count: lines.length, productId: lines[0]?.productId ?? 0 };
  });
  record('add to bag stores a cart line', cartState.count > 0, `${cartState.count} line(s)`);

  /* ---------------------------------------------------------------------- */
  /* 2. Checkout redirects to login when signed out                         */
  /* ---------------------------------------------------------------------- */
  await page.goto(`${base}/checkout`, { waitUntil: 'load' });

  // The gate redirects rather than showing a card, so wait for the URL.
  await page.waitForURL(/\/login/, { timeout: 20000 }).catch(() => {});
  record(
    'checkout redirects to login when signed out',
    page.url().includes('/login'),
    page.url().replace(base, ''),
  );

  const nextParam = new URL(page.url()).searchParams.get('next');
  record('redirect carries the checkout return target', nextParam === '/checkout', nextParam ?? 'none');

  // The bag must survive the bounce to the login page.
  const cartAfterRedirect = await page.evaluate(() => {
    const raw = window.localStorage.getItem('kaze-cart-v1');
    return raw ? JSON.parse(raw).length : 0;
  });
  record('bag survives the login redirect', cartAfterRedirect > 0, `${cartAfterRedirect} line(s)`);

  /* ---------------------------------------------------------------------- */
  /* 3. Sign up from the login page                                         */
  /* ---------------------------------------------------------------------- */
  await page.goto(`${base}/login?next=%2Fcheckout&mode=signup`, { waitUntil: 'load' });
  await page.waitForTimeout(2000);

  await page.fill('input[autocomplete="given-name"]', 'E2e');
  await page.fill('input[autocomplete="family-name"]', 'Buyer');
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.getByRole('button', { name: /create account/i }).click();

  // Registration redirects to checkout.
  await page.waitForURL(/\/checkout/, { timeout: 25000 }).catch(() => {});
  record('sign up redirects back to checkout', page.url().includes('/checkout'), page.url());

  const sessionState = await page.evaluate(() => {
    const raw = window.localStorage.getItem('kaze-session-v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { email: parsed.user?.email, tokenLength: parsed.token?.length ?? 0 };
  });
  record(
    'session stored with a JWT',
    Boolean(sessionState?.tokenLength > 50),
    sessionState ? `token ${sessionState.tokenLength} chars` : 'no session',
  );

  /* ---------------------------------------------------------------------- */
  /* 4. Checkout is now unlocked                                            */
  /* ---------------------------------------------------------------------- */
  await page.waitForTimeout(1200);
  const orderButton = page.getByRole('button', { name: /place order/i });
  const unlocked = await orderButton.isVisible().catch(() => false);
  record('checkout unlocked after sign up', unlocked);

  if (unlocked) {
    // Fill delivery details; email/name should be prefilled from the account.
    const prefilledEmail = await page.inputValue('input[type="email"]');
    record('email prefilled from account', prefilledEmail === EMAIL, prefilledEmail);

    // Country and state come from WooCommerce, not a hardcoded guess. A US
    // postcode with the wrong country is rejected by the Store API, so the test
    // picks a non-default country to prove the selectors actually drive the
    // address validation.
    const countrySelect = page.locator('select[autocomplete="country"]');
    const countryCount = await countrySelect.locator('option').count();
    record('countries loaded from WooCommerce', countryCount > 100, `${countryCount} options`);

    await countrySelect.selectOption('NG');
    await page.waitForTimeout(300);

    const stateSelect = page.locator('select[autocomplete="address-level1"]');
    const stateVisible = await stateSelect.isVisible().catch(() => false);
    record('state selector appears for a country with states', stateVisible);
    if (stateVisible) await stateSelect.selectOption('KD');

    await page.fill('input[autocomplete="given-name"]', 'E2e');
    await page.fill('input[autocomplete="family-name"]', 'Buyer');
    await page.fill('input[autocomplete="street-address"]', '1 Playwright Way');
    await page.fill('input[autocomplete="address-level2"]', 'Kaduna');
    await page.fill('input[autocomplete="postal-code"]', '800001');

    // Payment method radios come from the WooCommerce gateway list.
    const paymentRadios = page.locator('input[name="payment"]');
    const paymentCount = await paymentRadios.count();
    record('payment methods loaded from WooCommerce', paymentCount > 0, `${paymentCount} gateway(s)`);
    if (paymentCount > 0) await paymentRadios.first().check();

    await page.waitForTimeout(300);
    const submitReady = await page.evaluate(() => {
      const submit = document.querySelector('button[type="submit"]');
      return Boolean(submit && !submit.disabled && submit.closest('form'));
    });
    record('submit button ready', submitReady);

    // The summary must be priced by WooCommerce, not by the price frozen into
    // localStorage when the item was added. A static build can be days old, so
    // trusting the stored price risks showing one figure and charging another.
    // The store round trip is debounced, so wait for it rather than sampling once.
    const storePriced = await page
      .waitForFunction(
        () => {
          const marks = [...document.querySelectorAll('[data-priced-by]')];
          if (marks.length === 0) return false;
          return marks.every((m) => m.getAttribute('data-priced-by') === 'store');
        },
        undefined,
        { timeout: 20000 },
      )
      .then(() => true)
      .catch(() => false);

    const pricedByStore = await page.evaluate(() => {
      const marks = [...document.querySelectorAll('[data-priced-by]')];
      const total = document.querySelector('[data-testid="checkout-total"]');
      return {
        lines: marks.length,
        total: total?.textContent?.trim() ?? '',
      };
    });
    record(
      'summary priced by WooCommerce',
      storePriced && /\$/.test(pricedByStore.total),
      `${pricedByStore.lines} line(s), total ${pricedByStore.total}`,
    );

    /* -------------------------------------------------------------------- */
    /* Promo codes are validated by WooCommerce, not by the browser          */
    /* -------------------------------------------------------------------- */

    // An unknown code must be rejected using WooCommerce's own wording, with the
    // HTML entities decoded. Before this, the raw message rendered as
    // `Coupon &quot;nope123&quot; ...`, entities and all.
    await page.fill('#promo-code', 'NOPE123');
    await page.getByRole('button', { name: /^apply$/i }).click();
    await page.waitForTimeout(2500);
    const badCode = await page.evaluate(() => {
      const notice = document.querySelector('#promo-notice');
      return {
        text: notice?.textContent?.trim() ?? '',
        isAlert: notice?.getAttribute('role') === 'alert',
        total: document.querySelector('[data-testid="checkout-total"]')?.textContent?.trim() ?? '',
      };
    });
    record(
      'unknown promo code is rejected with a readable message',
      badCode.isAlert && /cannot be applied/i.test(badCode.text) && !/&quot;/.test(badCode.text),
      badCode.text,
    );

    // The code the announcement bar advertises must actually work.
    const totalBeforeCode = badCode.total;
    await page.fill('#promo-code', 'STILL10');
    await page.getByRole('button', { name: /^apply$/i }).click();
    await page.waitForTimeout(3000);
    const goodCode = await page.evaluate(() => {
      const text = document.body.innerText.replace(/\s+/g, ' ');
      return {
        discount: document.querySelector('[data-testid="checkout-discount"]')?.textContent?.trim() ?? '',
        total: document.querySelector('[data-testid="checkout-total"]')?.textContent?.trim() ?? '',
        chip: Boolean(document.querySelector('[aria-label="Remove promo code still10"]')),
        saved: /You saved/i.test(text),
      };
    });
    record(
      'valid promo code discounts the order',
      goodCode.chip && /^-?\$/.test(goodCode.discount) && goodCode.total !== totalBeforeCode,
      `${totalBeforeCode} to ${goodCode.total}, discount ${goodCode.discount}`,
    );

    // An expired code must be refused rather than silently ignored.
    await page.fill('#promo-code', 'EXPIRED20');
    await page.getByRole('button', { name: /^apply$/i }).click();
    await page.waitForTimeout(2500);
    const expiredCode = await page.evaluate(
      () => document.querySelector('#promo-notice')?.textContent?.trim() ?? '',
    );
    record('expired promo code is refused', /expired/i.test(expiredCode), expiredCode);

    // The applied code must survive a reload: the checkout rebuilds the server
    // cart on every address change, which drops coupons unless they are re-applied.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(6000);
    const codeAfterReload = await page.evaluate(() => ({
      discount: document.querySelector('[data-testid="checkout-discount"]')?.textContent?.trim() ?? '',
      chip: Boolean(document.querySelector('[aria-label="Remove promo code still10"]')),
    }));
    record(
      'promo code survives a reload',
      codeAfterReload.chip && /\$/.test(codeAfterReload.discount),
      `discount ${codeAfterReload.discount}`,
    );

    // Rewriting the stored price must not change what the summary shows, and the
    // difference must be surfaced before the customer pays.
    await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-cart-v1');
      if (!raw) return;
      const lines = JSON.parse(raw);
      for (const line of lines) line.price = 100;
      window.localStorage.setItem('kaze-cart-v1', JSON.stringify(lines));
    });
    await page.reload({ waitUntil: 'load' });
    await page
      .waitForFunction(
        () => {
          const marks = [...document.querySelectorAll('[data-priced-by]')];
          return marks.length > 0 && marks.every((m) => m.getAttribute('data-priced-by') === 'store');
        },
        undefined,
        { timeout: 20000 },
      )
      .catch(() => {});
    await page.waitForTimeout(800);

    const staleGuard = await page.evaluate(() => {
      const text = document.body.innerText.replace(/\s+/g, ' ');
      const total = document.querySelector('[data-testid="checkout-total"]')?.textContent?.trim() ?? '';
      const marks = [...document.querySelectorAll('[data-priced-by]')];
      return {
        total,
        allStore: marks.length > 0 && marks.every((m) => m.getAttribute('data-priced-by') === 'store'),
        warned: /Prices changed since these went in your bag/i.test(text),
      };
    });
    record(
      'tampered local price is ignored',
      staleGuard.allStore && staleGuard.total !== '$1',
      `total ${staleGuard.total}`,
    );
    record('price change is shown before paying', staleGuard.warned);

    // Restore the address after the reload, since the form state is not persisted.
    await page.locator('select[autocomplete="country"]').selectOption('NG');
    await page.waitForTimeout(300);
    const stateAfterReload = page.locator('select[autocomplete="address-level1"]');
    if (await stateAfterReload.isVisible().catch(() => false)) await stateAfterReload.selectOption('KD');
    await page.fill('input[autocomplete="given-name"]', 'E2e');
    await page.fill('input[autocomplete="family-name"]', 'Buyer');
    await page.fill('input[autocomplete="street-address"]', '1 Playwright Way');
    await page.fill('input[autocomplete="address-level2"]', 'Kaduna');
    await page.fill('input[autocomplete="postal-code"]', '800001');
    const paymentAfterReload = page.locator('input[name="payment"]');
    if ((await paymentAfterReload.count()) > 0) await paymentAfterReload.first().check();
    await page.waitForTimeout(2500);

    // Invalid input must be caught locally with a specific notice, before
    // WooCommerce can return the vague "Invalid parameter(s)" error.
    await page.fill('input[autocomplete="postal-code"]', '12');
    await orderButton.click();
    await page.waitForTimeout(800);
    const badPostcode = await page
      .getByText(/a nigerian postcode is 6 digits/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('invalid postcode shows a specific notice', badPostcode);
    const genericError = /invalid parameter\(s\)/i.test((await page.textContent('body')) ?? '');
    record('no generic parameter error shown', !genericError);

    // Restore a valid postcode and place the order.
    await page.fill('input[autocomplete="postal-code"]', '800001');
    await page.waitForTimeout(200);
    await orderButton.click();

    // `isVisible()` returns immediately and ignores a timeout, so wait for the
    // confirmation to appear instead of checking once. The order round trip
    // rebuilds the server cart, so it takes a few seconds.
    const confirmed = await page
      .getByText(/order placed/i)
      .waitFor({ state: 'visible', timeout: 45000 })
      .then(() => true)
      .catch(() => false);
    const bodyText = (await page.textContent('body')) ?? '';
    const reference = bodyText.match(/#(\d+)/)?.[1] ?? '';
    const alerts = await page.locator('[role="alert"]').allTextContents().catch(() => []);
    record(
      'order placed',
      confirmed,
      reference ? `order #${reference}` : `alerts: ${JSON.stringify(alerts)}`,
    );
    if (!confirmed) {
      console.log('--- Store API trace ---');
      console.log(storeTrace.join('\n'));
    }

    // The bag is emptied only after a successful order.
    const cartAfter = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-cart-v1');
      return raw ? JSON.parse(raw).length : 0;
    });
    record('bag cleared after order', cartAfter === 0, `${cartAfter} line(s)`);

    // The confirmation must quote the amount WooCommerce actually charged, read
    // back from the order, rather than the quote shown before paying.
    const placedTotal = await page
      .locator('[data-testid="placed-total"]')
      .textContent({ timeout: 15000 })
      .catch(() => null);
    const placedAmount = placedTotal?.replace(/\s+/g, ' ').match(/\$[\d.,]+/)?.[0] ?? '';
    record(
      'confirmation shows the charged total',
      Boolean(placedAmount),
      placedAmount ? `total ${placedAmount}` : 'no total shown',
    );

    // The code applied above must still be on the order. If the cart rebuild
    // dropped it, the customer would be charged the full price despite the
    // summary. Compare against the total shown before the code went on.
    const beforeCents = Number((totalBeforeCode.match(/\$([\d.,]+)/)?.[1] ?? '0').replace(/,/g, '')) * 100;
    const chargedCents = Number((placedAmount.match(/\$([\d.,]+)/)?.[1] ?? '0').replace(/,/g, '')) * 100;
    record(
      'charged total reflects the promo code',
      beforeCents > 0 && chargedCents > 0 && chargedCents < beforeCents,
      `before ${totalBeforeCode}, charged ${placedAmount || 'nothing'}`,
    );

    if (reference) {
      console.log(`\nORDER_ID=${reference}`);
      console.log(`CUSTOMER_EMAIL=${EMAIL}`);
    }

    // An on-hold order is not received yet, so reviews must be locked.
    await page.goto(`${base}/product/original-cat-t-shirt#reviews`, { waitUntil: 'load' });
    await page.waitForTimeout(2200);
    const lockedReview = await page
      .getByText(/once your order for this product is completed/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('review locked until order completed', lockedReview);
    const noReviewForm = (await page.locator('textarea').count()) === 0;
    record('no review form before completion', noReviewForm);

    /* -------------------------------------------------------------------- */
    /* 5. Account: order history and profile editing                        */
    /* -------------------------------------------------------------------- */
    await page.goto(`${base}/account`, { waitUntil: 'load' });
    await page.waitForTimeout(2200);

    const orderVisible = reference
      ? await page.getByText(`Order #${reference}`).first().isVisible().catch(() => false)
      : false;
    record('order appears in account history', orderVisible, `order #${reference}`);

    if (orderVisible && reference) {
      await page.getByText(`Order #${reference}`).first().click();
      await page.waitForTimeout(500);
      const detailVisible = await page.getByText(/need help/i).isVisible().catch(() => false);
      record('order detail expands', detailVisible);

      // A newly placed bank-transfer order is on hold, so "Order received"
      // must NOT be shown yet. Only a completed order earns that badge.
      const body = (await page.textContent('body')) ?? '';
      const received = /order received/i.test(body);
      const onHold = /on hold/i.test(body);
      record('on-hold order hides "Order received" badge', !received, received ? 'badge shown' : '');
      record('on-hold order shows its status and progress', onHold);

      const trail = await page.getByRole('list', { name: /order progress/i }).isVisible().catch(() => false);
      record('order progress timeline visible', trail);

      /* ------------------------------------------------------------------ */
      /* Order detail: address, payment, dates and the price breakdown      */
      /* ------------------------------------------------------------------ */

      // Everything below comes from the order record, so these checks also prove
      // the server payload carries it, not just that some markup exists.
      const detail = await page.evaluate(() => {
        const text = (document.body.innerText ?? '').replace(/\s+/g, ' ');
        const addresses = [...document.querySelectorAll('address')].map((el) =>
          (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
        );
        return {
          text,
          addresses,
          hasBilling: /billing address/i.test(text),
          hasDelivery: /delivery address/i.test(text),
          hasPayment: /payment/i.test(text),
          hasDates: /order dates/i.test(text),
          // The e2e checkout deliberately ships to Nigeria, so the address must
          // echo what was actually entered rather than the account default.
          cityShown: /Kaduna/i.test(text),
          streetShown: /1 Playwright Way/i.test(text),
          // Bank transfer is the first gateway on this store.
          paymentTitle: /direct bank transfer/i.test(text),
          awaiting: /awaiting payment/i.test(text),
          // A coupon was applied earlier, so the breakdown must be present and
          // must not silently equal the total.
          discountRow: document.querySelector('[data-testid="order-discount"]')?.textContent?.trim() ?? '',
          orderTotal: document.querySelector('[data-testid="order-total"]')?.textContent?.trim() ?? '',
          // Internal order notes are admin-only and must never reach the browser.
          leaksInternal: /Email "|Awaiting BACS payment|Order status changed from/i.test(text),
        };
      });
      record('order detail shows the billing address', detail.hasBilling && detail.addresses.length > 0);
      record('order detail shows the delivery address', detail.hasDelivery);
      record(
        'address matches what was entered at checkout',
        detail.cityShown && detail.streetShown,
        detail.addresses[0] ?? 'no address rendered',
      );
      record('order detail shows the payment method', detail.hasPayment && detail.paymentTitle);
      record(
        'unpaid order says payment is awaited',
        detail.awaiting,
        detail.paymentTitle ? 'bank transfer shown' : 'no payment method',
      );
      record('order detail shows the order dates', detail.hasDates);
      record(
        'order detail shows the discount that was applied',
        /-\$/.test(detail.discountRow),
        detail.discountRow ? `discount ${detail.discountRow}` : 'no discount row',
      );
      record(
        'order detail shows the total charged',
        /\$/.test(detail.orderTotal),
        detail.orderTotal || 'no total row',
      );
      record('internal order notes are not exposed', !detail.leaksInternal);

      // Flip the test order to completed and reload. The badge should now
      // appear, proving it is driven by status and not just by order presence.
      const { execFileSync } = await import('node:child_process');
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          'scripts/wp.ps1',
          'wc',
          'shop_order',
          'update',
          reference,
          '--status=completed',
          '--user=1',
        ],
        { stdio: 'ignore' },
      );
      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(2200);
      await page.getByText(`Order #${reference}`).first().click();
      await page.waitForTimeout(500);
      const receivedAfterComplete = /order received/i.test((await page.textContent('body')) ?? '');
      record('completed order shows "Order received" badge', receivedAfterComplete);

      // A completed order must offer the review inline, so the customer does not
      // have to find the product in the shop and open the form themselves.
      const writeReview = page.getByRole('button', { name: /^write a review$/i }).first();
      const reviewOffered = await writeReview.isVisible().catch(() => false);
      record('completed order offers a review button', reviewOffered);

      if (reviewOffered) {
        await writeReview.click();
        await page.waitForTimeout(600);
        const formInline = (await page.locator('section ul li textarea').count()) > 0;
        record('review form opens inside the order', formInline);

        // Submitting with no rating must show a notice, not navigate away.
        await page.getByRole('button', { name: /^post review$/i }).click();
        await page.waitForTimeout(500);
        const ratingNotice = await page
          .getByText(/choose a star rating/i)
          .first()
          .isVisible()
          .catch(() => false);
        record('review form validates before posting', ratingNotice);

        await page.getByRole('button', { name: '5 stars' }).click();
        await page
          .locator('section ul li textarea')
          .fill('Reviewed straight from the order history without visiting the product page.');
        await page.getByRole('button', { name: /^post review$/i }).click();

        const posted = await page
          .getByText(/thanks\. your review is now live/i)
          .first()
          .waitFor({ state: 'visible', timeout: 25000 })
          .then(() => true)
          .catch(() => false);
        record('review posted from order history', posted);

        const markedReviewed = await page
          .getByText(/you reviewed this/i)
          .first()
          .waitFor({ state: 'visible', timeout: 20000 })
          .then(() => true)
          .catch(() => false);
        record('order line marked as reviewed', markedReviewed);
        record('still on the account page', page.url().includes('/account'), page.url());
      }
    }

    await page.getByRole('button', { name: /edit details/i }).click();
    await page.waitForTimeout(700);
    const profileEmail = await page.inputValue('input[autocomplete="email"]');
    record('account form prefilled from profile', profileEmail === EMAIL, profileEmail);

    await page.fill('input[autocomplete="given-name"]', 'Renamed');
    await page.getByRole('button', { name: /save changes/i }).click();
    const profileSaved = await page
      .getByText(/your details have been saved/i)
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    record('profile changes saved', profileSaved);

    const storedName = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return raw ? JSON.parse(raw).user?.firstName : null;
    });
    record('header session updated after save', storedName === 'Renamed', String(storedName));

    /* -------------------------------------------------------------------- */
    /* 6. Product reviews with verified purchase                            */
    /* -------------------------------------------------------------------- */
    await page.goto(`${base}/product/original-cat-t-shirt#reviews`, { waitUntil: 'load' });
    await page.waitForTimeout(2400);

    const reviewHeading = await page.getByRole('heading', { name: /^reviews$/i }).first().isVisible().catch(() => false);
    record('reviews section visible on product page', reviewHeading);

    // The order history already reviewed this product, so the product page must
    // reflect that instead of offering a second form.
    const reviewedOnPage = await page
      .getByText(/already reviewed this product/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('product page reflects review left in order history', reviewedOnPage);
    record('no duplicate review form', (await page.locator('textarea').count()) === 0);

    const verified = await page.getByText(/verified purchase/i).first().isVisible().catch(() => false);
    record('buyer gets Verified purchase badge', verified);

    const ratingShown = await page.getByText(/4\.0|5\.0|out of 5 stars/i).first().isVisible().catch(() => false);
    record('review rating shown', ratingShown);

    // Reloading must keep the "already reviewed" state, since it comes from the
    // server rather than from React state.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const alreadyReviewedAfterReload = await page
      .getByText(/already reviewed this product/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('already-reviewed state survives reload', alreadyReviewedAfterReload);

    // A signed-out visitor can read reviews but is prompted to log in.
    const guestContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`${base}/product/original-cat-t-shirt#reviews`, { waitUntil: 'load' });
    await guestPage.waitForTimeout(2000);
    const guestPrompt = await guestPage.getByText(/log in to share your thoughts/i).isVisible().catch(() => false);
    const guestCanRead = await guestPage.getByText(/verified purchase/i).first().isVisible().catch(() => false);
    record('guest sees login prompt for reviews', guestPrompt);
    record('guest can read existing reviews', guestCanRead);
    await guestContext.close();

    /* -------------------------------------------------------------------- */
    /* 7. Sign out, then sign back in with the same account                 */
    /* -------------------------------------------------------------------- */
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    // The account menu lives in the header; open it and sign out. After the
    // profile edit the first name changed, so match the menu button generically.
    const accountButton = page.getByRole('button', { name: /Renamed|E2e|Buyer|Dbg/i }).first();
    if (await accountButton.isVisible().catch(() => false)) {
      await accountButton.click();
      await page.getByRole('menuitem', { name: /sign out/i }).click();
      await page.waitForTimeout(500);
    }

    const signedOut = await page.evaluate(() => window.localStorage.getItem('kaze-session-v1'));
    record('sign out clears the session', signedOut === null, signedOut ? 'still stored' : '');

    // Signing in again with the same credentials must work.
    await page.goto(`${base}/login?next=%2Fcheckout`, { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await page.fill('input[type="email"]', EMAIL);
    await page.fill('input[type="password"]', PASSWORD);
    await page.getByRole('button', { name: /^log in$/i }).click();
    await page.waitForURL(/\/checkout/, { timeout: 25000 }).catch(() => {});
    record('sign in returns to checkout', page.url().includes('/checkout'), page.url());

    const signedInAgain = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return raw ? JSON.parse(raw).token?.length ?? 0 : 0;
    });
    record('sign in issues a fresh token', signedInAgain > 50, `${signedInAgain} chars`);

    // A wrong password must be rejected. Use a fresh context: clearing
    // localStorage in the same tab does not fire a `storage` event, so the
    // in-memory session stays signed in and can redirect during navigation.
    const freshContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const loginPage = await freshContext.newPage();
    await loginPage.goto(`${base}/login`, { waitUntil: 'load' });
    await loginPage.waitForTimeout(1800);
    await loginPage.fill('input[type="email"]', EMAIL);
    await loginPage.fill('input[type="password"]', 'WrongPassword123!');
    await loginPage.getByRole('button', { name: /^log in$/i }).click();
    const rejected = await loginPage
      .locator('[role="alert"]')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    const stillOnLogin = loginPage.url().includes('/login');
    record('wrong password is rejected', rejected && stillOnLogin, loginPage.url());
    await freshContext.close();

    /* -------------------------------------------------------------------- */
    /* Session persistence and the cookie notice                            */
    /* -------------------------------------------------------------------- */

    // A signed in session must survive a browser restart, which is what
    // localStorage buys over sessionStorage. A fresh context cannot reuse the
    // token, so this checks the storage choice directly: the token is written to
    // localStorage, not sessionStorage.
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const persistence = await page.evaluate(() => {
      const local = window.localStorage.getItem('kaze-session-v1');
      const sessionStore = window.sessionStorage.getItem('kaze-session-v1');
      return {
        inLocalStorage: Boolean(local),
        inSessionStorage: Boolean(sessionStore),
        tokenLength: local ? (JSON.parse(local).token?.length ?? 0) : 0,
      };
    });
    record(
      'session is stored in localStorage, not sessionStorage',
      persistence.inLocalStorage && !persistence.inSessionStorage && persistence.tokenLength > 50,
      `token ${persistence.tokenLength} chars`,
    );

    // The token lifetime must be long enough that a customer is not signed out
    // daily. Decode the JWT payload and check the expiry window.
    const tokenLifetime = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      if (!raw) return null;
      const token = JSON.parse(raw).token;
      const part = token.split('.')[1];
      const padded = part.replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(atob(padded + '='.repeat((4 - (padded.length % 4)) % 4)));
      return { iat: claims.iat, exp: claims.exp, days: (claims.exp - claims.iat) / 86400 };
    });
    record(
      'session token lasts at least a week',
      Boolean(tokenLifetime) && tokenLifetime.days >= 7,
      tokenLifetime ? `${tokenLifetime.days.toFixed(1)} day lifetime` : 'no token',
    );

    // The sliding refresh must actually run: with the throttle cleared, a page
    // load should trade the stored token for a fresh one, without a password.
    const beforeRefresh = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return raw ? JSON.parse(raw).token : null;
    });
    await page.evaluate(() => window.localStorage.removeItem('kaze-session-renewed-at'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(4000);
    const afterRefresh = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return {
        token: raw ? JSON.parse(raw).token : null,
        renewedAt: Number(window.localStorage.getItem('kaze-session-renewed-at') ?? 0),
      };
    });
    record(
      'session is extended automatically while browsing',
      Boolean(beforeRefresh) &&
        Boolean(afterRefresh.token) &&
        afterRefresh.token !== beforeRefresh &&
        afterRefresh.renewedAt > 0,
      afterRefresh.token ? `token rotated, renewed ${afterRefresh.renewedAt > 0 ? 'recorded' : 'not recorded'}` : 'no token',
    );

    // The cookie notice must be honest and dismissible.
    await page.evaluate(() => window.localStorage.removeItem('kaze-cookie-notice-v1'));
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const cookieNotice = await page.evaluate(() => {
      const el = document.querySelector('[aria-label="Cookies and stored data"]');
      const text = (el?.textContent ?? '').replace(/\s+/g, ' ');
      return {
        present: Boolean(el),
        noTracking: /no third party tracking/i.test(text),
        thirtyDays: /thirty days/i.test(text),
        clearAction: /Clear stored data/i.test(text),
        privacyLink: Boolean(el?.querySelector('a[href="/info/privacy"]')),
      };
    });
    record(
      'cookie notice explains what is stored',
      cookieNotice.present && cookieNotice.noTracking && cookieNotice.thirtyDays && cookieNotice.clearAction,
      cookieNotice.present ? 'shown' : 'missing',
    );
    record('cookie notice links to the privacy page', cookieNotice.privacyLink);

    // Dismissing it must persist.
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.waitForTimeout(600);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2200);
    const noticeGone = await page.evaluate(
      () => !document.querySelector('[aria-label="Cookies and stored data"]'),
    );
    record('dismissed cookie notice stays dismissed', noticeGone);

    // The privacy page must exist and describe the real storage keys.
    const privacyResponse = await page.goto(`${base}/info/privacy`, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    const privacyText = (await page.textContent('body')) ?? '';
    record(
      'privacy page documents the stored data',
      privacyResponse?.status() === 200 &&
        /keys beginning with kaze/i.test(privacyText) &&
        /thirty days/i.test(privacyText),
      `HTTP ${privacyResponse?.status()}`,
    );

    /* -------------------------------------------------------------------- */
    /* Password change requires the current password                        */
    /* -------------------------------------------------------------------- */
    await page.goto(`${base}/account`, { waitUntil: 'load' });
    await page.waitForTimeout(2200);
    await page.getByRole('button', { name: /edit details/i }).click();
    await page.waitForTimeout(700);

    const currentPasswordField = page.locator('input[autocomplete="current-password"]');
    record(
      'edit details asks for the current password',
      (await currentPasswordField.count()) === 1,
    );

    // A stolen session token must not be enough to take the account over, so the
    // server has to refuse a new password that is not backed by the old one.
    const tokenBeforeChange = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return raw ? JSON.parse(raw).token : null;
    });

    await page.fill('input[autocomplete="new-password"]', 'ChangedPass456!');
    await page.getByRole('button', { name: /save changes/i }).click();
    await page.waitForTimeout(900);
    const blankCurrentBlocked = await page
      .getByText(/enter your current password to set a new one/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('blank current password is refused before any request', blankCurrentBlocked);

    await currentPasswordField.fill('DefinitelyNotThePassword1!');
    await page.getByRole('button', { name: /save changes/i }).click();
    const wrongCurrentRejected = await page
      .getByText(/that is not your current password/i)
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    record('wrong current password is rejected', wrongCurrentRejected);

    // With the right current password it must succeed, and because the change
    // revokes every earlier token the page must swap in the new one rather than
    // signing the customer out of the tab they are using.
    await currentPasswordField.fill(PASSWORD);
    await page.getByRole('button', { name: /save changes/i }).click();
    const passwordSaved = await page
      .getByText(/your details have been saved/i)
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    record('password changes with the correct current password', passwordSaved);

    const tokenAfterChange = await page.evaluate(() => {
      const raw = window.localStorage.getItem('kaze-session-v1');
      return raw ? JSON.parse(raw).token : null;
    });
    record(
      'password change swaps in a fresh session token',
      Boolean(tokenAfterChange) && tokenAfterChange !== tokenBeforeChange,
    );

    // The account must still load with the new token: if the server revoked it
    // and the client kept the old one, this reload would bounce to /login.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2200);
    record(
      'account still reachable after changing the password',
      page.url().includes('/account'),
      page.url(),
    );

    // Sign out and prove the new password is the one that now works, then put the
    // suite's password back so the account is left as it was found.
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    const menuAfterChange = page.getByRole('button', { name: /Renamed|E2e|Buyer|Dbg/i }).first();
    if (await menuAfterChange.isVisible().catch(() => false)) {
      await menuAfterChange.click();
      await page.getByRole('menuitem', { name: /sign out/i }).click();
      await page.waitForTimeout(500);
    }

    const changedLogin = await browser.newContext({ ignoreHTTPSErrors: true });
    const changedPage = await changedLogin.newPage();
    await changedPage.goto(`${base}/login`, { waitUntil: 'load' });
    await changedPage.waitForTimeout(1600);
    await changedPage.fill('input[type="email"]', EMAIL);
    await changedPage.fill('input[type="password"]', 'ChangedPass456!');
    await changedPage.getByRole('button', { name: /^log in$/i }).click();
    const newPasswordWorks = await changedPage
      .waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25000 })
      .then(() => true)
      .catch(() => false);
    record('the new password signs in', newPasswordWorks, changedPage.url());

    // Restore the original password through the account form.
    if (newPasswordWorks) {
      await changedPage.goto(`${base}/account`, { waitUntil: 'load' });
      await changedPage.waitForTimeout(2200);
      await changedPage.getByRole('button', { name: /edit details/i }).click();
      await changedPage.waitForTimeout(600);
      await changedPage.fill('input[autocomplete="current-password"]', 'ChangedPass456!');
      await changedPage.fill('input[autocomplete="new-password"]', PASSWORD);
      await changedPage.getByRole('button', { name: /save changes/i }).click();
      await changedPage
        .getByText(/your details have been saved/i)
        .first()
        .waitFor({ state: 'visible', timeout: 20000 })
        .catch(() => {});
    }
    await changedLogin.close();

    /* -------------------------------------------------------------------- */
    /* Password reset by email                                              */
    /* -------------------------------------------------------------------- */

    // The sign in panel must offer recovery, since a customer who has forgotten
    // their password has no other way back in.
    const forgotContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const forgotPage = await forgotContext.newPage();
    await forgotPage.goto(`${base}/login`, { waitUntil: 'load' });
    await forgotPage.waitForTimeout(1800);
    const forgotLink = forgotPage.getByRole('button', { name: /forgot your password/i });
    record('login offers a password reset link', await forgotLink.isVisible().catch(() => false));

    if (await forgotLink.isVisible().catch(() => false)) {
      await forgotLink.click();
      await forgotPage.waitForTimeout(600);
      await forgotPage.fill('input[type="email"]', EMAIL);
      await forgotPage.getByRole('button', { name: /send reset link/i }).click();
      const resetSent = await forgotPage
        .getByText(/if that email has an account/i)
        .first()
        .waitFor({ state: 'visible', timeout: 20000 })
        .then(() => true)
        .catch(() => false);
      record('reset request answers without revealing whether the account exists', resetSent);
    }
    await forgotContext.close();

    // A customer who is still signed in on one device must be able to start a
    // reset from the account page. That link goes to `/login?reset=1`, which
    // opens the recovery panel instead of bouncing to the homepage, because a
    // signed in visitor on plain `/login` is redirected away. Regression guard:
    // this used to land on the homepage with no way to request a reset at all.
    const resetIntentContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const resetIntentPage = await resetIntentContext.newPage();
    await resetIntentPage.goto(`${base}/login`, { waitUntil: 'load' });
    await resetIntentPage.waitForTimeout(1800);
    await resetIntentPage.fill('input[type="email"]', EMAIL);
    await resetIntentPage.fill('input[type="password"]', PASSWORD);
    await resetIntentPage.getByRole('button', { name: /^log in$/i }).click();
    const signedInForReset = await resetIntentPage
      .waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25000 })
      .then(() => true)
      .catch(() => false);
    record('signed in before starting a reset', signedInForReset, resetIntentPage.url());

    if (signedInForReset) {
      // The account page's own link is the thing under test, so follow it.
      await resetIntentPage.goto(`${base}/account`, { waitUntil: 'load' });
      await resetIntentPage.waitForTimeout(2200);
      await resetIntentPage.getByRole('button', { name: /edit details/i }).click();
      await resetIntentPage.waitForTimeout(700);
      const resetHref = await resetIntentPage
        .getByRole('link', { name: /reset it by email/i })
        .getAttribute('href')
        .catch(() => null);
      record('account page reset link keeps the reset intent', resetHref === '/login?reset=1', resetHref ?? 'none');

      await resetIntentPage.goto(`${base}/login?reset=1`, { waitUntil: 'load' });
      await resetIntentPage.waitForTimeout(2400);
      record(
        'signed in customer can still start a password reset',
        resetIntentPage.url().includes('/login'),
        resetIntentPage.url(),
      );
      record(
        'reset link opens the recovery panel, not the sign in form',
        (await resetIntentPage
          .getByText(/we will send you a link/i)
          .count()
          .catch(() => 0)) > 0,
      );
    }
    await resetIntentContext.close();

    // An unknown address must get the identical answer, or the endpoint becomes a
    // way to find out who shops here. Both requests are compared directly.
    //
    // Issued from the page rather than from Node for two reasons: the local
    // WordPress uses a self-signed certificate Node's fetch rejects, and going
    // through the browser also exercises the CORS headers this endpoint needs.
    const { readFileSync } = await import('node:fs');
    const envText = readFileSync('.env', 'utf8');
    const wpBase = (envText.match(/^PUBLIC_WP_URL=(.+)$/m)?.[1] ?? '').trim().replace(/\/+$/, '');

    if (wpBase) {
      const answers = await page.evaluate(
        async ({ origin, known, unknown }) => {
          const ask = async (email) => {
            try {
              const response = await fetch(`${origin}/wp-json/kaze/v1/password/request`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ email }),
              });
              const body = await response.json().catch(() => null);
              return { status: response.status, message: body?.message ?? '' };
            } catch (error) {
              return { status: 0, message: String(error) };
            }
          };
          return { known: await ask(known), unknown: await ask(unknown) };
        },
        { origin: wpBase, known: EMAIL, unknown: `nobody-${stamp}@example.com` },
      );

      record(
        'reset request does not reveal whether an account exists',
        answers.known.status === 200 &&
          answers.unknown.status === 200 &&
          answers.known.message === answers.unknown.message,
        `known ${answers.known.status}, unknown ${answers.unknown.status}`,
      );
    } else {
      record('reset request does not reveal whether an account exists', false, 'PUBLIC_WP_URL unset');
    }

    // The reset page must explain a broken link instead of failing on submit.
    const brokenReset = await browser.newContext({ ignoreHTTPSErrors: true });
    const brokenPage = await brokenReset.newPage();
    await brokenPage.goto(`${base}/reset-password`, { waitUntil: 'load' });
    await brokenPage.waitForTimeout(1600);
    const incomplete = await brokenPage
      .getByText(/link incomplete/i)
      .first()
      .isVisible()
      .catch(() => false);
    record('reset page explains an incomplete link', incomplete);

    // With a key and login present it must show the form rather than the notice.
    await brokenPage.goto(`${base}/reset-password?key=abc123&login=someone`, {
      waitUntil: 'load',
    });
    await brokenPage.waitForTimeout(1600);
    const resetFormShown = await brokenPage
      .getByRole('heading', { name: /choose a new password/i })
      .isVisible()
      .catch(() => false);
    record('reset page shows the form when the link is complete', resetFormShown);
    await brokenReset.close();

    /* -------------------------------------------------------------------- */
    /* Crawlability: robots.txt and the sitemap                             */
    /* -------------------------------------------------------------------- */
    const robotsResponse = await page.goto(`${base}/robots.txt`, { waitUntil: 'load' });
    const robotsText = (await page.textContent('body')) ?? '';
    record(
      'robots.txt is served',
      robotsResponse?.status() === 200 && /User-agent: \*/i.test(robotsText),
      `HTTP ${robotsResponse?.status()}`,
    );
    record(
      'robots.txt points at an absolute sitemap URL',
      /Sitemap: https?:\/\/[^\s]+\/sitemap-index\.xml/.test(robotsText),
      robotsText.match(/Sitemap: .*/)?.[0] ?? 'no sitemap line',
    );
    record(
      'robots.txt keeps private pages out of the index',
      ['/account', '/checkout', '/cart', '/login', '/reset-password'].every((path) =>
        robotsText.includes(`Disallow: ${path}`),
      ),
    );

    const sitemapResponse = await page.goto(`${base}/sitemap-index.xml`, { waitUntil: 'load' });
    const sitemapIndex = (await page.textContent('body')) ?? '';
    record(
      'sitemap index is served',
      sitemapResponse?.status() === 200 && /<sitemapindex/.test(sitemapIndex),
      `HTTP ${sitemapResponse?.status()}`,
    );

    const sitemapChild = sitemapIndex.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (sitemapChild) {
      // The index lists absolute URLs built from SITE_URL, which is the dev server
      // port even when the suite runs against a preview port. Point the child at
      // the origin under test so this checks the sitemap's contents rather than
      // whether two ports happen to match.
      const childUrl = new URL(sitemapChild);
      childUrl.protocol = new URL(base).protocol;
      childUrl.host = new URL(base).host;

      const childResponse = await page.goto(childUrl.href, { waitUntil: 'load' });
      const childText = (await page.textContent('body')) ?? '';
      const locs = [...childText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
      record(
        'sitemap lists the catalog',
        childResponse?.status() === 200 && locs.some((loc) => /\/product\//.test(loc)),
        `${locs.length} URLs`,
      );
      const leaked = ['/account', '/cart', '/checkout', '/login', '/reset-password', '/404'].filter(
        (path) => locs.some((loc) => new URL(loc).pathname.replace(/\/+$/, '') === path),
      );
      record(
        'sitemap excludes signed in and error pages',
        leaked.length === 0,
        leaked.join(', ') || 'none',
      );
    } else {
      record('sitemap lists the catalog', false, 'no child sitemap in the index');
      record('sitemap excludes signed in and error pages', false, 'no child sitemap');
    }

    /* -------------------------------------------------------------------- */
    /* Announcement bar follows WooCommerce's store notice                  */
    /* -------------------------------------------------------------------- */

    // The bar must be driven by WordPress, not only by the built-in string in
    // `src/config.ts`. Editing the option and reloading proves the island really
    // fetches, without needing a rebuild.
    const { execFileSync: wpExec } = await import('node:child_process');
    const setOption = (key, value) =>
      wpExec(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          'scripts/wp.ps1',
          'option',
          'update',
          key,
          value,
        ],
        { stdio: 'ignore' },
      );

    const originalNotice = 'Mid season edit is live. Use code STILL10 for 10% off';
    const editedNotice = `E2E notice ${stamp}`;

    try {
      setOption('woocommerce_demo_store', 'yes');
      setOption('woocommerce_demo_store_notice', editedNotice);

      // A fresh context, because the notice is cached per tab for a minute.
      const barContext = await browser.newContext({ ignoreHTTPSErrors: true });
      const barPage = await barContext.newPage();
      await barPage.goto(`${base}/`, { waitUntil: 'load' });
      await barPage.waitForTimeout(3000);
      const edited = await barPage.evaluate(() => {
        const text = document.querySelector('[data-testid="announcement-text"]');
        return {
          text: text?.textContent?.trim() ?? '',
          visible: text ? text.getBoundingClientRect().height > 0 : false,
        };
      });
      record(
        'announcement follows the WordPress store notice',
        edited.text === editedNotice && edited.visible,
        edited.text || 'bar missing',
      );

      // Turning the notice off must remove the bar, not leave an empty strip.
      setOption('woocommerce_demo_store', 'no');
      await barPage.reload({ waitUntil: 'load' });
      await barPage.waitForTimeout(3000);
      const hidden = await barPage.evaluate(
        () => !document.querySelector('[data-testid="announcement-text"]'),
      );
      record('announcement hides when the store notice is off', hidden);

      await barContext.close();
    } finally {
      // Always restore the store's real notice, even if a check above threw.
      setOption('woocommerce_demo_store_notice', originalNotice);
      setOption('woocommerce_demo_store', 'yes');
    }
  }
} catch (error) {
  record('flow completed without throwing', false, error.message);
} finally {
  const relevant = consoleErrors.filter(
    (text) =>
      !/hydrat|did not match|React DevTools|Download the React/i.test(text) &&
      // The wrong-password check deliberately provokes a 401; that is the test
      // working, not a defect.
      !/Failed to load resource.*401/i.test(text) &&
      // The promo code checks deliberately submit invalid and expired codes, and
      // WooCommerce answers 400 for each. Filtered by endpoint, not by status, so
      // a real 400 elsewhere still fails the run.
      !/status of 400.*cart\/apply-coupon/i.test(text) &&
      // The password checks deliberately send a wrong current password (403) and
      // a bad reset key (400). Filtered by endpoint so a genuine failure
      // elsewhere is still reported.
      !/status of (400|403).*kaze\/v1\/(account|password)/i.test(text),
  );
  record('no console errors', relevant.length === 0, relevant.slice(0, 2).join(' | '));
  await browser.close();
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
