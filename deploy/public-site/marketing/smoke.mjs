import { audit, finishAudit } from '../theme-audit.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const [, , origin, packageDir, executablePath] = process.argv;
const require = createRequire(path.resolve(packageDir, 'package.json'));
const { chromium } = require('playwright-core');
const release = JSON.parse(readFileSync(new URL('./release.json', import.meta.url), 'utf8'));
const base = 'https://github.com/' + release.repository;
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://api.chess-publisher.org/api/auth/me?optional=1', route =>
    route.fulfill({ json: { ok: true, authenticated: false } })
  );

  await page.goto(new URL('/download.html', origin).href);
  const theme = page.getByRole('button',{name:'Dark theme'});
  await theme.click();
  assert.equal(await theme.getAttribute('aria-pressed'),'true');
  await page.reload();
  assert.equal(await theme.getAttribute('aria-pressed'),'true');
  await page.emulateMedia({colorScheme:'dark'});
  await theme.press('Enter');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.goto(new URL('/contact.html',origin).href);
  assert.equal(await theme.getAttribute('aria-pressed'),'false');
  await page.goto(new URL('/download.html',origin).href);
  await page.emulateMedia({colorScheme:'light'});
  const macDownload = page.getByRole('link', { name: 'Download for macOS' });
  assert.equal(await macDownload.getAttribute('href'),
    base + '/releases/download/macos-v' + release.version + '-b' + release.build +
    '/ChessPublisher-macOS-' + release.version + '-' + release.build + '.dmg');
  assert.ok(await macDownload.isVisible());
  assert.equal(await page.locator('.cp-hero-secondary').getAttribute('href'), '/app/');
  assert.equal(await page.locator('.cp-hero-secondary').textContent(), 'Chess-Publisher for Web');
  assert.equal(await page.getByRole('link', {name:/Browse tournaments/}).getAttribute('href'), '/tournaments');
  assert.match(await page.locator('#mac-title').textContent(), /Run the tournament.*Share every result/s);

  assert.ok(await page.locator('.cp-hero-icon').evaluate(image => image.complete && image.naturalWidth === 256));
  await page.getByText('Installation and release details', { exact: true }).click();
  assert.ok(await page.getByRole('link', { name: 'SHA-256 checksum' }).isVisible());

  await audit(page,'Download');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  assert.equal(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).getAttribute('href'), '/app/');
  assert.equal(await nav.getByRole('link', { name: 'Tournament Hub' }).getAttribute('href'), '/tournaments');
  assert.equal(await page.locator('#platforms-title').textContent(), 'macOS, Web, and Tournament Hub');
  assert.equal(await page.locator('#chesspublisher-web h3 a').textContent(), 'Chess-Publisher for Web');
  assert.equal(await page.locator('#chesspublisher-macos h3 a').getAttribute('href'), '#macos');
  assert.equal(await page.locator('a[href*="/releases/download/v1.06.00/"]').count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Mac preview feedback' }).getAttribute('href'), base + '/issues/1');
  assert.equal(await page.getByText('Historical Windows screenshots', { exact: true }).count(), 0);

  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(new URL('/download.html', origin).href);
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
      await audit(page,'Open menu '+width);
      assert.ok(await nav.getByRole('link', { name: 'Tournament Hub' }).isVisible());
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL('/contact.html', origin).href);
  assert.equal(await page.getByRole('link', { name: 'contact@chess-publisher.org' }).getAttribute('href'), 'mailto:contact@chess-publisher.org');
  assert.equal(await page.getByRole('link', { name: 'Sign in to ChessPublisher' }).getAttribute('href'), '/app/');
  assert.equal(await page.getByText('Request an Organizer Token', { exact: true }).count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await audit(page,'Contact');
  await page.goto(new URL('/support.html', origin).href);
  await audit(page,'Support');
  for (const news of ['news-web-companion-linux-2026.html','news-october-2026.html','news-release-1.06.00.html']) {
    await page.goto(new URL('/'+news,origin).href);
    assert.ok(await theme.isVisible(),news);
    for(const width of [320,1440]){
      await page.setViewportSize({width,height:844});
      await audit(page, news+' '+width);
    }
  }
  for (const manualPath of ['/user-manual.html', '/macos-user-manual.html']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(new URL(manualPath, origin).href);
    assert.equal(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).getAttribute('href'), '/app/');
    assert.ok(await nav.getByRole('link', { name: 'Chess-Publisher for Web' }).isVisible());
    assert.equal(await page.getByText('Web Portal', { exact: false }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(()=>document.querySelectorAll('details').forEach(el=>el.open=true));
    await audit(page,manualPath+' mobile');
    const manualOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await page.setViewportSize({width:1440,height:900});
    await audit(page,manualPath+' desktop');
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
  await account.waitFor();
  for (const width of [760, 980, 1280, 1441]) {
    await page.setViewportSize({ width, height: 844 });
    const header = page.locator('.site-header');
    assert.equal(await header.locator('.hub-tool:visible').count(), 3);
    const geometry = await header.evaluate(el => {
      const boxes = [...el.querySelectorAll('.brand, .hub-tool, .cp-site-auth-btn, .nav-toggle')]
        .map(n => n.getBoundingClientRect()).filter(r => r.width).sort((a,b) => a.left - b.left);
      return boxes.every((r,i) => r.right <= innerWidth && (!i || r.left >= boxes[i-1].right - 1));
    });
    assert.ok(geometry, 'Signed-in header fits at ' + width);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await account.click();
  await page.getByText('No Cloud tournaments yet.', { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await audit(page,'Account');
  await page.route(new URL('/download', origin).href, route =>
    route.fulfill({ body: 'Product page', contentType: 'text/plain' })
  );
  await page.goto(new URL('/index.html#macos', origin).href);
  await page.waitForURL(new URL('/download#macos', origin).href);

  await page.route('https://web.chess-publisher.org/?arbiter=marketing-smoke', route =>
    route.fulfill({ body: 'Test invitation destination', contentType: 'text/plain' })
  );
  await page.goto(new URL('/?arbiter=marketing-smoke', origin).href);
  await page.waitForURL('https://web.chess-publisher.org/?arbiter=marketing-smoke');
  assert.deepEqual(errors, []);
  console.log('Marketing Chromium smoke passed at 320, 390, 768, and 1440 px');
  finishAudit();
} finally {
  await browser.close();
}
