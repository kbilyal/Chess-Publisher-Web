import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const [, , origin, packageDir, executablePath] = process.argv;
const require = createRequire(path.resolve(packageDir, 'package.json'));
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://api.chess-publisher.org/api/auth/me?optional=1', route =>
    route.fulfill({ json: { ok: true, authenticated: false } })
  );

  await page.goto(origin);
  const macDownload = page.getByRole('link', { name: 'Download for macOS' });
  assert.match(await macDownload.getAttribute('href'), /ChessPublisher-macOS-1\.3\.6-24\.dmg$/);
  assert.ok(await macDownload.isVisible());
  assert.equal(await page.locator('.cp-hero-secondary').getAttribute('href'), '/app/');
  assert.equal(await page.locator('.cp-hero-secondary').textContent(), 'Chess-Publisher for Web');
  assert.equal(await page.getByRole('link', {name:/Browse tournaments/}).getAttribute('href'), '/tournaments');
  assert.match(await page.locator('#mac-title').textContent(), /Run the tournament.*Share every result/s);

  assert.ok(await page.locator('.cp-hero-icon').evaluate(image => image.complete && image.naturalWidth === 256));
  await page.getByText('Installation and release details', { exact: true }).click();
  assert.ok(await page.getByRole('link', { name: 'SHA-256 checksum' }).isVisible());

  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  assert.equal(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).getAttribute('href'), '/app/');
  assert.equal(await nav.getByRole('link', { name: 'Tournament Hub' }).getAttribute('href'), '/tournaments');
  assert.equal(await page.locator('#platforms-title').textContent(), 'macOS, Web, and Tournament Hub');
  assert.equal(await page.locator('#chesspublisher-web h3 a').textContent(), 'Chess-Publisher for Web');
  assert.equal(await page.locator('#chesspublisher-macos h3 a').getAttribute('href'), '#macos');
  assert.equal(await page.locator('a[href*="/releases/download/v1.06.00/"]').count(), 0);
  assert.match(await page.getByRole('link', { name: 'Mac preview feedback' }).getAttribute('href'), /ChessPublisher-Releases\/issues\/1$/);
  await page.getByText('Historical Windows screenshots', { exact: true }).click();
  await page.getByRole('button', { name: 'Enlarge Tournament setup' }).press('Enter');
  const lightbox = page.getByRole('dialog', { name: 'Historical Windows screenshot preview' });
  await lightbox.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await lightbox.waitFor({ state: 'hidden' });

  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(origin);
    await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor();
    assert.ok(await macDownload.isVisible());
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('body *')]
        .filter(element => element.getBoundingClientRect().right > innerWidth)
        .slice(0, 8)
        .map(element => element.id || element.className || element.tagName),
    }));
    assert.ok(layout.width <= width, `Homepage layout at ${width}px: ${JSON.stringify(layout)}`);
    if (width <= 900) {
      const menu = page.getByRole('button', { name: 'Menu' });
      assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      await menu.click();
      assert.equal(await menu.getAttribute('aria-expanded'), 'true');
      assert.ok(await nav.getByRole('link', { name: 'Tournament Hub' }).isVisible());
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL('/contact.html', origin).href);
  assert.equal(await page.getByRole('link', { name: 'contact@chess-publisher.org' }).getAttribute('href'), 'mailto:contact@chess-publisher.org');
  assert.equal(await page.getByRole('link', { name: 'Sign in to ChessPublisher' }).getAttribute('href'), '/app/');
  assert.equal(await page.getByText('Request an Organizer Token', { exact: true }).count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  for (const manualPath of ['/user-manual.html', '/macos-user-manual.html']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(new URL(manualPath, origin).href);
    assert.equal(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).getAttribute('href'), '/app/');
    assert.ok(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).isVisible());
    assert.equal(await page.getByText('Web Portal', { exact: false }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    const manualOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.ok(manualOverflow, `Manual horizontal overflow at 390px on ${manualPath}`);
  }

  await page.route('https://api.chess-publisher.org/api/auth/me?optional=1', route =>
    route.fulfill({ json: { ok: true, authenticated: true, user: {
      id: 'test-account', organizerId: 'test-organizer', name: 'Test Organizer',
    } } })
  );
  await page.route('https://api.chess-publisher.org/api/v1/cloud/tournaments', route =>
    route.fulfill({ json: { tournaments: [] } })
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(origin);
  const account = page.getByRole('button', { name: 'Account for Test Organizer' });
  await account.click();
  await page.getByText('No Cloud tournaments yet.', { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.route('https://web.chess-publisher.org/?arbiter=marketing-smoke', route =>
    route.fulfill({ body: 'Test invitation destination', contentType: 'text/plain' })
  );
  await page.goto(new URL('/?arbiter=marketing-smoke', origin).href);
  await page.waitForURL('https://web.chess-publisher.org/?arbiter=marketing-smoke');
  assert.deepEqual(errors, []);
  console.log('Marketing Chromium smoke passed at 320, 390, 768, and 1440 px');
} finally {
  await browser.close();
}
