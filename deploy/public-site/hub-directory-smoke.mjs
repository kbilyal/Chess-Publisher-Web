import { audit, finishAudit } from './theme-audit.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const [, , origin, packageDir, executablePath] = process.argv;
const require = createRequire(path.resolve(packageDir, 'package.json'));
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const today = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Sofia', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
const common = { format:'Individual Swiss', players:[], pairings:{}, schedule:[], timeControl:'15+10' };
const events = [
  {...common,id:'rapid-fixture',name:'World Rapid Open',federation:'TUR',location:'Istanbul',locationUrl:'https://example.invalid/map',playerCount:228,currentRound:1,rounds:13,status:'live',startDate:'2020-12-27',endDate:'2020-12-28',updatedAt:'2026-12-28T17:49:00Z'},
  {...common,id:'arabic-fixture',name:'كربلاء',federation:'IRQ',playerCount:24,rounds:7,status:'upcoming',startDate:'2099-01-01',endDate:'2099-01-02',updatedAt:'2026-12-02T00:49:00Z',timeControl:'90+30'},
  {...common,id:'live-fixture',name:'International Chess Festival Kardzhali — extremely long tournament name to test wrapping',federation:'BUL',location:'Kardzhali',playerCount:0,rounds:9,currentRound:0,status:'upcoming',startDate:today,endDate:today,updatedAt:'2026-11-06T10:00:00Z'},
  {...common,id:'empty-fixture',name:'<img src=x onerror=alert(1)>',federation:'',location:'',playerCount:null,players:undefined,rounds:null,status:'published',updatedAt:null}
];
const baseUrl = 'https://api.chess-publisher.org/api/v1/public/tournaments';

try {
  const page = await browser.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://api.chess-publisher.org/api/auth/me?optional=1', route => route.fulfill({json:{ok:true,authenticated:false}}));
  await page.route(baseUrl, route => route.fulfill({json:{tournaments:events,updatedAt:events[0].updatedAt}}));
  await page.route(baseUrl+'/**', route => {
    const event=events.find(t=>route.request().url().endsWith('/'+t.id));
    return route.fulfill({status:event?200:404,json:event||{error:'not_found'}});
  });
  // Route the directory/detail navigation to the same HTML as the Worker.
  await page.route('**/tournaments?*', async route=>{
    if (new URL(route.request().url()).origin!==new URL(origin).origin) return route.fallback();
    const res=await route.fetch({url:new URL('tournaments.html',origin).href});
    return route.fulfill({response:res});
  });
  await page.route('**/tournaments', async route=>{
    if (new URL(route.request().url()).origin!==new URL(origin).origin) return route.fallback();
    const res=await route.fetch({url:new URL('tournaments.html',origin).href});
    return route.fulfill({response:res});
  });
  const rows=page.locator('.cp-directory-row');
  for(const width of [320,360,390,402,420,421,768,980,1440,1600]){
    await page.setViewportSize({width,height:844});
    await page.goto(origin);
    const wordmark = page.locator('.site-header .brand span');
    await page.locator('.cp-theme').waitFor();
    assert.ok(await wordmark.isVisible(), 'Missing wordmark at '+width);
    assert.ok(await wordmark.evaluate(el=>el.scrollWidth <= el.clientWidth+1), 'Clipped wordmark at '+width);
    const download = page.locator('#site-nav a[href="/download"]');
    const toggle = page.locator('.nav-toggle');
    const collapsed = await toggle.isVisible();
    const tools = page.locator('.site-header .hub-tool:visible');
    assert.equal(await tools.count(), width < 760 ? 0 : 3);
    if (collapsed) await toggle.click();
    assert.equal(await tools.count(), 3);
    assert.match(await tools.nth(0).getAttribute('href'), /ChessPublisher-macOS-[0-9.]+-[0-9]+[.]dmg$/);
    assert.equal(await tools.nth(1).getAttribute('href'), '/macos-user-manual.html');
    assert.equal(await tools.nth(2).getAttribute('href'), '/app/');
    await audit(page,'Directory menu '+width);
    assert.ok(await download.isVisible());
    assert.equal(await page.locator('#site-nav a[href="/app/"]').count(), 1);
    if (collapsed) await toggle.click();
    await rows.first().waitFor();
    assert.equal(await rows.count(),events.length);
    assert.deepEqual(await rows.locator('.cp-directory-name > strong').allTextContents(),events.map(t=>t.name));
    assert.equal(await page.locator('#directoryView h1').textContent(),'Tournament Hub');
    assert.equal(await page.getByText('Open Web Portal',{exact:true}).count(),0);
    assert.equal(await page.getByText('Download for macOS',{exact:true}).count(),0);
    assert.equal(await page.locator('a[href*="#download"], a[href*="#macos"]').count(),0);
    assert.equal(await rows.first().locator('.cp-directory-status').textContent(),'Ended');
    const activeFilter=page.locator('#directoryView .filter-pill.active');
    const filterStyle=await activeFilter.evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,shadow:getComputedStyle(el).boxShadow}));
    assert.equal(filterStyle.background,'rgb(37, 59, 91)');
    assert.equal(filterStyle.color,'rgb(255, 255, 255)');
    assert.match(filterStyle.shadow,/rgb\(215, 181, 104\)/);
    assert.equal(await rows.first().locator('.cp-directory-status').evaluate(el=>getComputedStyle(el).color),'rgb(86, 101, 120)','Ended keeps its existing lifecycle colour');
    const stateColours=await rows.locator('.cp-directory-status').evaluateAll(nodes=>nodes.slice(0,3).map(n=>getComputedStyle(n).color));
    assert.deepEqual(stateColours,['rgb(86, 101, 120)','rgb(24, 91, 164)','rgb(17, 115, 64)'],'Semantic status colours remain unchanged');
    if(width<=860){
      const controls=await page.locator('#directoryView .filter-pill').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,right:r.right};}));
      assert.ok(controls.every(c=>c.h>=44&&c.w>=44&&c.right<=width), 'Status filters have comfortable touch targets: '+JSON.stringify(controls));
      assert.equal(await page.locator('#tournamentSearch').evaluate(e=>getComputedStyle(e).fontSize),'16px','Search must not trigger iOS input zoom');
      assert.equal(await page.locator('#federationSelect').evaluate(e=>getComputedStyle(e).fontSize),'16px');
      if(width<=760)assert.equal(await page.locator('#directoryView .filter-pills').evaluate(el=>getComputedStyle(el).display),'grid');
    }


    assert.equal(await page.locator('[data-filter=completed]').textContent(),'Ended');
    assert.equal(await rows.nth(1).locator('.cp-directory-status').textContent(),'Upcoming');
    assert.equal(await rows.nth(2).locator('.cp-directory-status').textContent(),'Live');
    assert.ok((await rows.first().textContent()).includes('228'));
    assert.ok((await rows.first().textContent()).includes('1 / 13'));
    assert.ok((await rows.nth(2).locator('.cp-directory-stats').textContent()).includes('0'));
    assert.equal(await rows.locator('a').count(),0,'No nested links inside clickable row');
    assert.equal(await rows.nth(3).locator('.cp-directory-name strong img').count(),0,'Text must remain escaped');
    await audit(page,'Directory '+width);
    const layout=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(el=>[el.tagName,el.id,el.className,Math.round(el.getBoundingClientRect().right)])}));
    assert.ok(layout.scrollWidth<=width,'No horizontal overflow at '+width+': '+JSON.stringify(layout));
    if(width===390){
      const size=await rows.first().boundingBox();
      assert.ok(size.height<=145,'Typical mobile row should be compact, got '+size.height);
      assert.ok(size.y<430,'First result should be visible without scrolling, got '+size.y);
      assert.ok((await rows.nth(1).boundingBox()).y<640,'Second result is immediately visible');
      if(process.env.CP_HUB_SCREENSHOT)await page.screenshot({path:process.env.CP_HUB_SCREENSHOT,fullPage:false});
    }
  }

  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await rows.first().waitFor();
  await page.locator('.cp-theme').waitFor();
  assert.ok(await page.locator('.site-header .brand span').isVisible());
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await rows.first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s','Respect reduced motion');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('#tournamentSearch').fill('Istanbul');
  assert.equal(await rows.count(),1);
  assert.match(await rows.first().textContent(),/World Rapid Open/);
  const theme = page.getByRole('button',{name:'Dark theme'});
  await theme.click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  assert.equal(await page.locator('#tournamentSearch').inputValue(),'Istanbul');
  assert.equal(await rows.count(),1);
  await page.locator('#tournamentSearch').fill('not found');
  assert.equal(await rows.count(),0);
  assert.equal(await page.getByText('Get Chess-Publisher',{exact:true}).count(),0);
  await audit(page,'No results');
  await page.getByRole('button',{name:'Clear filters'}).click();
  assert.equal(await rows.count(),events.length);
  for(const [status,id] of [['live','live-fixture'],['upcoming','arabic-fixture'],['completed','rapid-fixture']]){
    await page.locator('[data-filter='+status+']').click();
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().getAttribute('href'),new RegExp(id));
  }
  await page.locator('[data-filter=all]').click();
  await page.locator('#federationSelect').selectOption('IRQ');
  assert.equal(await rows.count(),1);
  assert.match(page.url(),/fed=IRQ/);
  const filteredURL=page.url();
  await theme.click();
  assert.equal(page.url(),filteredURL);
  assert.equal(await page.locator('#federationSelect').inputValue(),'IRQ');
  assert.equal(await rows.count(),1);
  await page.locator('#federationSelect').selectOption('');
  assert.equal(await rows.count(),events.length);
  await rows.first().focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(/id=rapid-fixture/);
  await page.locator('#tournamentDetail h1').waitFor();
  assert.equal(await page.locator('#tournamentDetail h1').textContent(),'World Rapid Open');
  assert.ok(await page.locator('#tournamentDetail [data-tab=pairings]').isVisible());
  assert.equal(await page.locator('#directoryView').isVisible(),false);
  await page.getByRole('link',{name:'All tournaments',exact:false}).first().click();
  await rows.first().waitFor();
  assert.equal(await rows.count(),events.length);
  assert.deepEqual(errors,[]);
  console.log('Compact public Hub: viewport, status, filtering, recency, escaped names, keyboard navigation and detail route PASS');
  finishAudit();
} finally { await browser.close(); }
