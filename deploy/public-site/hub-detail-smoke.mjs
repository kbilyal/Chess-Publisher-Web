import team from './team-fixture.cjs';
import { audit, finishAudit } from './theme-audit.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const [, , origin, packageDir, executablePath] = process.argv;
const require = createRequire(path.resolve(packageDir, 'package.json'));
const { chromium, webkit, devices } = require('playwright-core');
const mobileWebKit = process.env.CP_HUB_MOBILE_WEBKIT === '1';
const browser = mobileWebKit
  ? await webkit.launch({ executablePath })
  : await chromium.launch({ executablePath, args:['--no-sandbox'] });
const names = ['Alex Baker','Zeynep Demir','Мария Иванова','كريم علي','Li Wei','Oliver Longlastname'];
const players = Array.from({length:228},(_,i)=>({
  key:'p'+(i+1), startNo:i+1, rank:i+1, title:i<3?'GM':'', name:i<names.length?names[i]:'Player '+String(i+1).padStart(3,'0'),
  federation:['BUL','TUR','FRA','IRQ','CHN','NOR'][i%6], rating:2500-i, fideId:String(3100000+i), points:i%3===0?1:0.5,
  tieBreakValues:[5.5-i/100,4,0,2.5,1.25,3]
}));
const results=['1 - 0','½ - ½','0 - 1','+ - -','—'];
const pairs=Array.from({length:114},(_,i)=>({board:i+1,white:players[2*i],black:players[2*i+1],result:results[i%results.length]}));
const round1=pairs.map((p,i)=>({...p,result:['1 - 0','½ - ½','0 - 1'][i%3]}));
const fixture={
  id:'detail-fixture', slug:'detail-fixture', hubTournamentId:'detail-fixture', name:'International Open — Published results',
  federation:'BUL', location:'Kardzhali', status:'live', date:'29 Dec 2026', format:'Individual Swiss', timeControl:'15+10',
  players, playerCount:players.length, rounds:13,currentRound:2, pairings:{'1':round1,'2':pairs},
  staff:{organizer:'FIDE',director:'Director Name',chiefArbiter:'IA Syrovy, Ivan 14904195',deputyArbiter:'IA Caliskan, Ismail 6301258; IA de San Vicente, Sabrina 3003973',arbiter:'PO: IA Srebrnic, Ana 14603314; PO: IA Bansod Swapnil 25017993'},
  contact:{email:'worldrapidandblitz@fide.com'},
  links:{website:'https://worldrapidandblitz.fide.com/'},
  tieBreaks:['Buchholz (BH)','Sonneborn-Berger (SB)','Direct encounter (DE)','Progressive (PS)','Wins (WIN)','Average rating (ARO)'].map((label,i)=>({key:'tb'+i,label})),
  schedule:Array.from({length:13},(_,i)=>({no:i+1,event:'Round '+(i+1),dateTime:i===0?'2026-12-26T14:00:00':i===1?'2026-12-26 15:30 Hrs':'2026-12-29T10:00:00Z',description:i===1?'Round two — Зала A\nPlease arrive early.':''})),
  scheduleInfo:{registrationOpens:'2026-12-28T09:00:00',notes:'Schedule notes — Зала A'},
  regulations:{eligibility:'Open to all players — текст на български.',entryFee:'25 EUR',tieBreaks:['Buchholz','Direct encounter'],additional:'Rules\n第二行',pinBoard:{enabled:true,text:'Round 2 starts at 15:30 in Hall A.\nOfficial site: https://worldrapidandblitz.fide.com/',updatedAt:'2026-12-29T00:00:00Z'},attachment:{name:'Regulations.pdf',contentType:'application/pdf',size:2000},
    specialPrizeGroups:[{name:'U18',note:'Shared places',players:[{...players[0],place:1,tied:true},{...players[1],place:1,tied:true},{...players[2],place:3}]}]},
  updatedAt:'2026-12-29T00:00:00Z', revision:42
};
const api='https://api.chess-publisher.org/api/v1/public/tournaments';
const previewPath=process.env.CP_HUB_DETAIL_PREVIEW_DATA;
let data=previewPath?JSON.parse(fs.readFileSync(previewPath,'utf8')):fixture;
const eventId=data.id||data.slug;
const url=new URL('/tournaments?id='+encodeURIComponent(eventId),origin).href;

try {
  const context=await browser.newContext({
    ...(mobileWebKit ? devices['iPhone 13'] : {deviceScaleFactor:1}),
    viewport:{width:390,height:844},
  });
  const page=await context.newPage();
  await page.emulateMedia({colorScheme:'light'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://api.chess-publisher.org/api/auth/me?optional=1',route=>route.fulfill({json:{ok:true,authenticated:false}}));
  await page.route(api,route=>route.fulfill({json:{tournaments:[data]}}));
  await page.route(api+'/**',route=>route.fulfill({json:data}));
  await page.route('**/tournaments?*',async route=>{
    if(new URL(route.request().url()).origin!==new URL(origin).origin)return route.fallback();
    return route.fulfill({response:await route.fetch({url:new URL('tournaments.html',origin).href})});
  });
  const panel=page.locator('#detailPanel');
  const tabs=page.locator('.detail-tabs .detail-tab');
  const clickTab=async id=>{await page.locator(id.startsWith('extra:')?'[data-cp-extra-tab="'+id.slice(6)+'"]':'[data-tab="'+id+'"]').click();};
  const pageFits=async label=>{
    if(!previewPath) await audit(page,label);
    const layout=await page.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));
    assert.ok(layout.sw<=layout.w+1,label+' overflow: '+JSON.stringify(layout));
  };
  const navFits=async ()=>{
    const info=await page.locator('.detail-tabs').evaluate(nav=>{
      const r=nav.getBoundingClientRect();
      return {scroll:nav.scrollWidth,client:nav.clientWidth,all:[...nav.querySelectorAll('button')].every(b=>{const t=b.getBoundingClientRect();return t.left>=r.left-1&&t.right<=r.right+1&&t.height>=36;})};
    });
    assert.ok(info.all&&info.scroll<=info.client+1,'All tournament tabs must be visible and reachable: '+JSON.stringify(info));
  };
  const visible=(sel)=>panel.locator(sel+':visible');
  const widths=previewPath?[390]:mobileWebKit?[320,375,390,414,430]:[320,390,430,768,1440];
  const infoContrast = async (container, selector, label) => {
    const ratios = await container.locator(selector).evaluateAll(elements => {
      const luminance = color => {
        const channels = color.match(/\d+/g).slice(0,3).map(Number);
        const linear = channels.map(channel => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      return elements.filter(el => el.getClientRects().length && el.textContent.trim()).map(el => {
        let surface = el;
        while (getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
        const foreground = luminance(getComputedStyle(el).color);
        const background = luminance(getComputedStyle(surface).backgroundColor);
        return [el.textContent.trim(), (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)];
      });
    });
    assert.ok(ratios.length, label+' should contain visible text');
    for (const [text, ratio] of ratios) assert.ok(ratio >= 4.5, label+' '+text+' contrast '+ratio);
  };
  for(const width of widths){
    await page.setViewportSize({width,height:844});
    await page.goto(url);
    await page.locator('#tournamentDetail h1').waitFor();
    await page.locator('[data-cp-extra-tab="alphabetical"]').waitFor();
    await page.locator('[data-cp-extra-tab="info"]').waitFor();
    if(!previewPath)await page.locator('[data-cp-extra-tab="special-prizes"]').waitFor();
    await navFits();
    await pageFits('Starting list '+width);
    assert.ok(await page.locator('.detail-header.cp-header-v2').isVisible(),'Light header v2 card must render');
    const headerStyle=await page.locator('.detail-header.cp-header-v2').evaluate(el=>({background:getComputedStyle(el).backgroundImage,shadow:getComputedStyle(el).boxShadow}));
    assert.match(headerStyle.background,/rgb\(243, 247, 252\)/,'Header keeps a light brand tint');
    assert.match(headerStyle.shadow,/rgb\(215, 181, 104\)/,'Header has the subtle icon-gold accent');
    const activeTab=page.locator('.detail-tab.active');
    const activeStyle=await activeTab.evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,shadow:getComputedStyle(el).boxShadow}));
    assert.equal(activeStyle.background,'rgb(37, 59, 91)');
    assert.equal(activeStyle.color,'rgb(255, 255, 255)');
    assert.match(activeStyle.shadow,/rgb\(215, 181, 104\)/);
    if(width<=860){
      const nav=await page.locator('.detail-tabs').evaluate(el=>{
        const rect=el.getBoundingClientRect();
        const buttons=[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length);
        const sizes=buttons.map(b=>{const r=b.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,right:r.right,top:r.top};});
        const last=sizes.filter(s=>Math.abs(s.top-sizes.at(-1).top)<1);
        return {sizes,lastRight:Math.max(...last.map(s=>s.right)),edge:rect.right};
      });
      assert.ok(nav.sizes.every(s=>s.w>=44&&s.h>=44),'All views are touch-friendly: '+JSON.stringify(nav));
      assert.ok(Math.abs(nav.lastRight-nav.edge)<2,'Final tab row uses full available width');
      assert.equal(await activeTab.evaluate(el=>getComputedStyle(el).transitionProperty), 'box-shadow');
      const actions=await page.locator('.detail-toolbar .detail-action').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.width,r.height];}));
      assert.ok(actions.every(([w,h])=>w>=44&&h>=44),'Refresh/share touch targets are 44px');
    }


    if(!previewPath){
      const quickBar=page.locator('.cp-header-info-bar');
      if(width>860){
        await quickBar.waitFor({state:'visible'});
        assert.match(await quickBar.textContent(),/FIDE/);
        assert.match(await quickBar.textContent(),/IA Syrovy, Ivan/);
        assert.ok(await quickBar.locator('a[href="https://worldrapidandblitz.fide.com/"]').isVisible());
        assert.doesNotMatch(await page.locator('.detail-round').textContent(),/\bFINAL\b/);
      }else{
        assert.equal(await quickBar.isVisible(), false, 'Officials and contact details appear once in the mobile header');
        assert.ok(await page.locator('.cp-mobile-round-pill').isVisible());
        const header = page.locator('.site-header');
        assert.equal(await header.evaluate(el=>getComputedStyle(el).position), 'relative');
        await page.evaluate(()=>window.scrollTo({top:180,behavior:'instant'}));
        assert.ok((await header.boundingBox()).y < 0, 'Mobile site header scrolls out of the way');
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      }
      const pinBoard=page.locator('[data-cp-hub-pin-board="v1"]');
      await pinBoard.waitFor({state:'visible'});
      assert.match(await pinBoard.textContent(),/Round 2 starts at 15:30 in Hall A/);
      assert.ok(await pinBoard.locator('a[href="https://worldrapidandblitz.fide.com/"]').isVisible());
    }
    const information=page.locator('.cp-detail-extra');
    if(await information.count()){
      assert.equal(await information.evaluate(e=>e.open),false);
      await information.locator('summary').click();
      assert.equal(await information.evaluate(e=>e.open),true);
      assert.ok(await information.getByText('Registration opens',{exact:true}).isVisible());
      if(!previewPath){
        assert.ok(await information.getByText('Chief arbiter',{exact:true}).isVisible());
        assert.ok(await information.getByText('Deputy chief arbiter',{exact:true}).isVisible());
        assert.ok(await information.getByText('Arbiter',{exact:true}).isVisible());
        assert.match(await information.textContent(),/IA Caliskan, Ismail/);
        assert.match(await information.textContent(),/IA Srebrnic, Ana/);
        assert.ok(await information.locator('a[href="https://worldrapidandblitz.fide.com/"]').isVisible());
      }
      if(!previewPath){
        const selector = 'h3, .detail-info-list > li > span, strong > span, a, small, .cp-official-list li';
        const card = information.locator('.detail-info-card').first();
        const lightSurface = await card.evaluate(el=>getComputedStyle(el).backgroundColor);
        await infoContrast(information, selector, 'Light information '+width);
        await page.emulateMedia({colorScheme:'dark'});
        await page.locator('html[data-theme="dark"]').waitFor({state:'attached'});
        const darkSurface = await card.evaluate(el=>getComputedStyle(el).backgroundColor);
        assert.notEqual(darkSurface, lightSurface, 'Information follows the system appearance');
        await infoContrast(information, selector, 'Dark information '+width);
        await pageFits('Expanded dark information '+width);
        await clickTab('extra:info');
        await infoContrast(panel, '.cp-info-card h3, .cp-info-row dt, .cp-info-row dd, .cp-info-row a, .cp-arbiter-item', 'Dark Info tab '+width);
        await tabs.first().click();
        await page.emulateMedia({colorScheme:'light'});
        await page.locator('html[data-theme="light"]').waitFor({state:'attached'});
      }
      await information.locator('summary').click();
    }
    if(width===390){
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await activeTab.evaluate(e=>getComputedStyle(e).transitionDuration),'0s','Respect reduced motion');
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
    if(width<=860){
      const header=await page.locator('.detail-header').boundingBox();
      assert.ok(header.height<=300,'Collapsed tournament header too tall: '+header.height);
    }
    assert.equal(await visible('#players [data-search-row]').count(),data.players.length);
    if(width<=860){
      assert.ok(await visible('.mobile-standing-card').count()===data.players.length);
      const h=(await visible('.mobile-standing-card').first().boundingBox()).height;
      assert.ok(h<=65,'Starting list row too tall: '+h);
      assert.equal(await page.locator('.detail-tabs-wrap').evaluate(e=>getComputedStyle(e).position),'static');
    }
    if(process.env.CP_HUB_DETAIL_SCREENSHOT){await panel.locator('.panel-heading').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.CP_HUB_DETAIL_SCREENSHOT+'-starting.png'});}
    if(!previewPath){
      await panel.getByRole('searchbox').fill('Alex Baker');
      assert.equal(await visible('#players [data-search-row]').count(),1);
      await panel.getByRole('searchbox').fill('not-found');
      assert.equal(await visible('#players [data-search-row]').count(),0);
      assert.ok(await panel.locator('.table-empty').isVisible());
      await panel.getByRole('searchbox').fill('');
      const player=visible('#players [data-search-row]').first().locator('[data-player-key]');
      await player.click();
      await page.locator('#playerHistoryModal').waitFor({state:'visible'});
      assert.match(await page.locator('#playerModalTitle').textContent(),/Alex Baker/);
      assert.ok(await page.locator('#playerHistoryModal a[href*="ratings.fide.com/profile/"]').first().isVisible());
      const modal=page.locator('#playerHistoryModal');
      await audit(page,'Player '+width);
      const history=width<=760?modal.locator('.cp-player-round'):modal.locator('.player-history-table tbody tr');
      assert.equal(await history.count(),2);
      assert.match(await history.first().textContent(),/Zeynep Demir/);
      assert.ok(await history.first().isVisible());
      assert.equal(await modal.locator('.player-modal-rank').getByText('Points',{exact:true}).isVisible(),true);
      assert.equal(await modal.locator('.player-modal').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'No horizontal overflow in player performance');
      if(width>760){
        const bounds=await modal.locator('.player-modal').boundingBox();
        assert.ok(bounds.width<=702 && bounds.height<=640,'Desktop inspector is compact: '+JSON.stringify(bounds));
        const first=await history.first().boundingBox();
        assert.ok(first.height<=48,'Desktop round history uses compact rows: '+first.height);
        assert.equal(await modal.locator('.player-history-table th').count(),6,'All history columns remain');
        assert.equal(await modal.locator('.player-modal-stats > div').count(),4,'All summary statistics remain');
      }
      if(width<=760){
        assert.equal(await modal.locator('.player-history-table-wrap').isVisible(),false);
        assert.equal(await modal.locator('.cp-player-history-mobile').isVisible(),true);
      }
      await history.first().getByRole('button',{name:/Zeynep Demir/}).click();
      assert.match(await page.locator('#playerModalTitle').textContent(),/Zeynep Demir/);
      if(width<=760){
        const close=await modal.locator('.player-modal-close').boundingBox();
        assert.ok(close.width>=44&&close.height>=44,'Player history close has a 44px target');
      }
      await page.locator('.player-modal-close').click();
    }
    await clickTab('pairings');
    await pageFits('Pairings '+width);
    const selectedRound=panel.locator('.round-pill.active');
    if(await selectedRound.count()){
      assert.equal(await selectedRound.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(37, 59, 91)','Use consistent brand feedback for selected round');
      if(width<=860){
        const rounds=await panel.locator('.round-pill').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.width,r.height];}));
        assert.ok(rounds.every(([w,h])=>w>=44&&h>=44),'Round selectors have 44px touch targets');
      }
    }

    const round=String(data.currentRound||1);
    assert.equal(await visible('#pairings [data-search-row]').count(),data.pairings[round].length);
    if(width<=860){
      const size=await visible('.mobile-pairing-card').first().boundingBox();
      assert.ok(size.height<=104,'Pairing row too tall: '+size.height);
      assert.ok(await visible('.mobile-pairing-card').first().locator('.result-chip').isVisible());
    }
    if(process.env.CP_HUB_DETAIL_SCREENSHOT){await panel.locator('.pairings-search-row').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.CP_HUB_DETAIL_SCREENSHOT+'-pairings.png'});}
    if(!previewPath){
      await panel.getByRole('searchbox').fill('Alex Baker');
      assert.equal(await visible('#pairings [data-search-row]').count(),1);
      await panel.locator('[data-pairing-round="1"]').click();
      assert.equal(await visible('#pairings [data-search-row]').count(),114);
      assert.equal(await panel.locator('.pairing-schedule-status').textContent(),'Completed');
      assert.match(await visible('#pairings [data-search-row]').first().textContent(),/1 - 0/);
    }
    await clickTab('standings');
    await pageFits('Standings '+width);
    if(!previewPath)assert.equal(await panel.locator('[data-cp-hub-final-pill]').count(),0);
    assert.equal(await visible('#standings [data-search-row]').count(),data.players.length);
    if(!previewPath){
      const vals=width<=860?visible('.mobile-standing-card').first().locator('.mobile-tiebreaks span'):visible('#standings tbody tr').first().locator('.tiebreak-value');
      assert.equal(await vals.count(),6,'All tie-break columns remain');
      assert.match(await vals.first().textContent(),/5.5/);
    }
    if(process.env.CP_HUB_DETAIL_SCREENSHOT){await panel.locator('.panel-heading').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.CP_HUB_DETAIL_SCREENSHOT+'-standings.png'});}
    await clickTab('schedule');
    await pageFits('Schedule '+width);
    if(!previewPath){
      const schedSel=width<=860?'.cp-schedule-row':'.schedule-public-table tbody tr';
      assert.equal(await visible(schedSel).count(),13);
      assert.match(await visible(schedSel).nth(0).textContent(),/Sat, 26 Dec 2026, 14:00/);
      assert.match(await visible(schedSel).nth(1).textContent(),/Sat, 26 Dec 2026, 15:30/);
      assert.match(await visible(schedSel).nth(1).textContent(),/Round two — Зала A/);
    }
    await clickTab('regulations');
    await pageFits('Regulations '+width);
    if(!previewPath){
      assert.ok(await panel.getByText('Open to all players — текст на български.',{exact:true}).isVisible());
      assert.ok(await panel.locator('a.regulations-download').isVisible());
      assert.match(await panel.locator('a.regulations-download').getAttribute('href'),/regulations-file$/);
    }
    await clickTab('extra:alphabetical');
    await pageFits('Alphabetical '+width);
    const alphaRows=width<=860?'.cp-compact-mobile .cp-compact-row':'.cp-hub-ext-table tbody tr';
    assert.equal(await visible(alphaRows).count(),data.players.length);
    if(!previewPath){
      await panel.getByRole('searchbox').fill('Zeynep');
      assert.equal(await visible(alphaRows).count(),1);
      assert.match(await visible(alphaRows).first().textContent(),/Zeynep Demir/);
      await visible(alphaRows).first().getByRole('button',{name:/Zeynep Demir/}).click();
      assert.match(await page.locator('#playerModalTitle').textContent(),/Zeynep Demir/);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#playerHistoryModal').isVisible(),false);

    }
    if(!previewPath){
      await clickTab('extra:special-prizes');
      await pageFits('Special prizes '+width);
      const prizeRows=width<=860?'.cp-compact-mobile .cp-compact-row':'.cp-hub-ext-table tbody tr';
      assert.equal(await visible(prizeRows).count(),3);
      assert.match(await visible(prizeRows).first().textContent(),/=1/);
      await clickTab('extra:info');
      await pageFits('Info '+width);
      assert.ok(await panel.getByText('Tournament information',{exact:true}).isVisible());
      assert.ok(await panel.getByText('IA Syrovy, Ivan 14904195',{exact:true}).isVisible());
      assert.equal(await panel.locator('.cp-arbiter-item').count(),2);
      assert.ok(await panel.locator('a[href="https://worldrapidandblitz.fide.com/"]').isVisible());
      await clickTab('overview');
      await audit(page,'Overview '+width);
      assert.equal(await visible('#players [data-search-row]').count(),228);
    }
  }
  if(!previewPath){
    data={...fixture,status:'completed',date:'01 Dec 2020',rounds:7,currentRound:1,pairings:{}};
    await page.setViewportSize({width:390,height:844});
    await page.goto(url);
    await page.locator('#tournamentDetail h1').waitFor();
    assert.equal(await page.locator('.detail-header .status-badge').textContent(),'Ended');
    assert.match(await page.locator('.cp-mobile-round-pill').textContent(),/Published 0 \/ 7/);
    await page.setViewportSize({width:1440,height:844});
    assert.equal(await page.locator('.detail-round-smart strong').textContent(),'0 / 7');
    assert.match(await page.locator('.detail-round-smart').textContent(),/No rounds published/);
    await pageFits('No published rounds');
    data={...fixture,status:'completed',date:'01 Dec 2020',rounds:2,currentRound:2,pairings:{1:round1,2:round1},standingsFinal:true};
    await page.goto(url);
    await page.locator('#tournamentDetail h1').waitFor();
    assert.equal(await page.locator('.detail-header .status-badge').textContent(),'Completed');
    await clickTab('standings');
    const finalPill=panel.locator('[data-cp-hub-final-pill]');
    await finalPill.waitFor({state:'visible'});
    assert.equal(await finalPill.textContent(),'Final');
    assert.equal(await page.locator('.detail-round-smart strong').textContent(),'2 / 2');
    await pageFits('Final standings');
    data=team;
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:844});
      await page.goto(new URL('/tournaments?id='+team.id,origin).href);
      await page.locator('#tournamentDetail h1').waitFor();
      await clickTab('overview');
      await page.locator('#teamRostersList').waitFor();
      await pageFits('Team rosters '+width);
      await clickTab('pairings');
      await pageFits('Team pairings '+width);
      await clickTab('standings');
      await page.locator('#teamStandingsWrap').waitFor();
      await pageFits('Team standings '+width);
    }
  }
  assert.deepEqual(errors,[]);
  console.log((mobileWebKit?'Mobile WebKit':'Chromium')+' detail views ('+widths.join(', ')+' px): responsive tabs, 228 players, 114 pairings, search, FIDE links/history, standings/tie-breaks, schedule, regulations, alphabetical list and special prizes PASS');
  finishAudit();
} finally { await browser.close(); }
