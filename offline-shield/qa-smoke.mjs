// Isolated browser smoke: the real generated app and its real Gacrux runtime,
// synthetic identity only. All non-loopback HTTP requests are blocked.
// This never provisions an offline account or contacts a live cloud endpoint.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createShield } from './server.mjs';
import { digest, manifestName } from './release.mjs';
import {fixture} from './fide-fixture.mjs';
const fixtureId='f'.repeat(64);
const fideStore={status:()=>({id:fixtureId,period:'2026-12'}),archive:async(id,type)=>id===fixtureId?fixture({std:2823,rapid:2801,blitz:2860}[type],true):null};

const [root, modules, executablePath] = process.argv.slice(2);
if (!root || !modules) throw Error('Usage: generated-smoke.mjs APP_DIRECTORY PLAYWRIGHT_MODULE_DIRECTORY [CHROME]');
const server = await createShield({root,manifestHash:digest(await readFile(join(root,manifestName))),port:0,qa:true,fideStore});
const origin='http://127.0.0.1:'+server.address().port;
const {chromium}=createRequire(join(modules,'package.json'))('playwright-core');
let browser;
try {
  browser=await chromium.launch({executablePath:executablePath||undefined});
  const context=await browser.newContext({viewport:{width:1440,height:920},serviceWorkers:'block'});
  let blocked=0;
  await context.route('**/*',route=>{
    if(new URL(route.request().url()).origin===origin) return route.continue();
    blocked++;
    return route.abort('internetdisconnected');
  });
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(origin+'/app/workspace.html');
  assert.equal(await page.locator('#shield-qa-banner').textContent(),'OFFLINE SHIELD TEST · Synthetic data only · No live publication');
  const remoteAttempt = await page.evaluate(async () => {
    try { await fetch('https://api.chess-publisher.org/api/auth/me'); return 'unexpected'; } catch { return 'blocked'; }
  });
  assert.equal(remoteAttempt,'blocked');
  await page.locator('#firstTournamentName').waitFor();
  await page.waitForFunction(()=>typeof resortStartingList==='function'&&typeof cpFlushPersistence==='function');
  await page.locator('#firstTournamentName').fill('Shield synthetic offline QA');
  await page.locator('#cpNewTournamentCreateBtn').click();
  await page.locator('#main').waitFor();
  await page.locator('#tabRegistration').click();
  await page.evaluate(async()=>{document.activeElement?.blur();await window.cpShieldFideRefresh();});
  await page.waitForFunction(()=>window.cpBeta72RatingLists?.activeGeneration&&window.cpBeta72RatingLists?.searchLocal('1503014').length===1,undefined,{timeout:60000});
  const cached=await page.evaluate(()=>window.cpBeta72RatingLists.searchLocal('1503014')[0]);
  assert.equal(Number(cached.std),2823);
  assert.equal(Number(cached.rapid),2801);
  assert.equal(Number(cached.blitz),2860);
  assert.equal(await page.evaluate(()=>window.cpBeta72RatingLists.searchLocal('Magnus Carlsen')[0]?.fideId),'1503014');
  console.log('Offline Shield FIDE cache: all three ratings indexed and searchable with network blocked.');
  const disclosure=page.locator('.cp-reg-manual-collapse-btn');
  if(await disclosure.count() && await disclosure.getAttribute('aria-expanded')==='false') await disclosure.click();
  for(const name of ['Alpha One','Beta Two','Gamma Three','Delta Four']){
    await page.locator('#manualName').fill(name);
    await page.locator('#manualAddPlayerBtn').click();
    await page.waitForFunction(expected=>getCurrentTournament().players.some(p=>p.name===expected),name);
    await page.evaluate(()=>cpFlushPersistence());
  }
  await page.evaluate(()=>{
    const t=getCurrentTournament();
    Object.assign(t.settings,{fideRated:'No',startDate:'2026-12-07T10:00',endDate:'2026-12-07T16:00',
      timeControl:'15+5',timeControlPreset:'15+5',rounds:'3',lastSwissRounds:'3'});
    t.regulations.rating='Unrated';refreshEverything();saveAll();void resortStartingList();
  });
  await page.locator('#appMessageOk').click();
  await page.locator('#tabPairings').click();
  await page.locator('#btnGenerateGacrux').click();
  await page.locator('#firstRoundColorModal button').filter({hasText:'White'}).click();
  await page.waitForFunction(()=>getCurrentTournament().pairings.liveBoards['1']?.length===2,undefined,{timeout:90000});
  await page.locator('#appMessageOk').click();
  await page.locator('#pairings aside.result-palette .result-main-action:not([disabled])').first().waitFor();
  await page.locator('#livePairingsBody tr[data-board-index]').first().click();
  await page.locator('#pairings aside.result-palette .result-main-action').nth(2).click();
  await page.locator('#livePairingsBody tr[data-board-index]').nth(1).click();
  await page.locator('#pairings aside.result-palette .result-main-action').nth(1).click();
  await page.locator('#appMessageOk').click();
  const result=await page.evaluate(async()=>{
    await cpFlushPersistence();
    return {players:getCurrentTournament().players.length,results:getCurrentTournament().pairings.liveBoards['1'].map(b=>b.result)};
  });
  assert.equal(result.players,4);
  assert.deepEqual(result.results,['0 - 1','½ - ½']);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(origin+'/app/workspace.html');
  await reopened.waitForFunction(()=>getCurrentTournament()?.players?.length===4&&getCurrentTournament()?.pairings?.liveBoards?.['1']?.length===2);
  assert.deepEqual(await reopened.evaluate(()=>getCurrentTournament().pairings.liveBoards['1'].map(b=>b.result)),result.results);
  await reopened.waitForFunction(()=>window.cpBeta72RatingLists?.searchLocal('1503014').length===1);
  assert.equal(Number(await reopened.evaluate(()=>window.cpBeta72RatingLists.searchLocal('1503014')[0].std)),2823);
  console.log('Packaged isolated QA workspace smoke PASS: four players, real Gacrux pairing, two results, reload; blocked external requests:',blocked);
} finally {
  await browser?.close();
  await new Promise(ok=>server.close(ok));
}
