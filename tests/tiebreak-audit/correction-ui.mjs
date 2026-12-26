import assert from 'node:assert/strict';

export async function run(page,setup,setRound) {
  page.on('pageerror',error=>console.error(error.message));
  page.setDefaultTimeout(4500);
  await page.setViewportSize({width:1280,height:720});
  const players=Array.from({length:6},(_,i)=>({localKey:'audit-'+(i+1),name:'TEST Player '+(i+1),rating:2100-i*10,pairingNumber:i+1,fed:'FID',attendance:'present'}));
  await setup(players,3,false);
  await setRound(1,[[1,2,'1 - 0'],[3,4,'0 - 1'],[5,6,'½ - ½']]);
  await setRound(2,[[1,3,'½ - ½'],[2,5,'-'],[4,6,'-']]);
  await page.evaluate(async()=>{
    const t=getCurrentTournament();
    t.settings.fideRated='Yes';
    setVal('fideRated','Yes');
    recalculateRoundHistoryState();
    populatePairingsRoundMenu();
    await idbWriteSnapshot(getPersistentSnapshot());
    if(!loadSnapshotObject(await idbReadSnapshot())) throw Error('reopen');
    populatePairingsRoundMenu();
    showTab('pairings',document.getElementById('tabPairings'));
  });
  const click=selector=>page.locator(selector).click();
  const field=k=>page.locator('#resultCorrection [name="'+k+'"]');
  const snapshot=()=>page.evaluate(()=>JSON.stringify([getCurrentTournament().pairings.liveBoards,cpCorrections.history(getCurrentTournament())]));
  const close=async()=>{
    await click('#commitCorrection');
    try { await page.locator('#resultCorrection').waitFor({state:'hidden'}); }
    catch(e){console.error(await page.locator('#resultCorrection').innerText()); throw e;}
  };
  await page.selectOption('#pairingsRound','1');
  const before=await snapshot();
  await click('#livePairingsBody tr:first-child');
  await click('#correctGame');
  await field('corrected').selectOption('0 - 1');
  await field('stage').selectOption('during');
  await field('reviewed').check();
  await field('reason').fill('TEST ONLY');
  assert.match(await page.innerText('#scorePreview'),/1.5 → 0.5/);
  await page.keyboard.press('Escape');
  assert.equal(await snapshot(),before);
  await page.emulateMedia({colorScheme:'dark'});
  await page.locator('#livePairingsBody tr:first-child').click({button:'right'});
  await click('#correctionMenu');
  await field('corrected').selectOption('0 - 1');
  await field('stage').selectOption('during');
  await field('reviewed').check();
  await field('reason').fill('TEST ONLY');
  const box=await page.locator('#commitCorrection').boundingBox();
  assert.ok(box.y>=0&&box.y+box.height<=720&&box.x+box.width<=1280);
  await close();
  assert.equal(JSON.parse(await snapshot())[0][1][0].result,'0 - 1');
  await click('#correctGame');
  await field('corrected').selectOption('½ - ½');
  await field('stage').selectOption('after');
  assert.match(await page.innerText('#scorePreview'),/Article 4.3/);
  await close();
  const committed=await snapshot();
  assert.deepEqual(JSON.parse(committed)[0][2],JSON.parse(before)[0][2]);
  assert.equal(JSON.parse(committed)[1].length,2);
  await click('#correctionHistory');
  assert.match(await page.innerText('#resultCorrection'),/rating/);
  await click('#dismissCorrection');
  await click('#correctionReturn');
  assert.equal(await page.evaluate(()=>getSelectedPairingRoundNumber()),2);
  await page.evaluate(async()=>{
    await cpFlushPersistence();
    if(!loadSnapshotObject(await idbReadSnapshot())) throw Error('reopen');
  });
  assert.equal(await snapshot(),committed);
  await page.selectOption('#pairingsRound','2');
  await click('#livePairingsBody tr:nth-child(2)');
  await page.keyboard.press('1');
  await page.waitForFunction(()=>getCurrentTournament().pairings.liveBoards[2][1].result==='1 - 0');
  await page.selectOption('#pairingsRound','1');
  await click('#livePairingsBody tr:first-child');
  const stable=await snapshot();
  await click('#correctGame');
  await field('corrected').selectOption('1 - 0');
  await field('stage').selectOption('after');
  await page.evaluate(()=>{
    const write=window.writePersistentState;
    window.writePersistentState=async function(...args) {
      if(cpCorrections.history(getCurrentTournament()).length===3) {
        window.writePersistentState=write;
        return false;
      }
      return write(...args);
    };
  });
  await click('#commitCorrection');
  await page.waitForFunction(()=>document.querySelector('#resultCorrection output').textContent.includes('Save failed'));
  await click('#dismissCorrection');
  assert.equal(await snapshot(),stable);
  await page.selectOption('#pairingsRound','1');
  await click('#livePairingsBody tr:first-child');
  await click('#correctGame');
  await field('corrected').selectOption('1 - 0');
  await field('stage').selectOption('after');
  await page.evaluate(()=>{getCurrentTournament().pairings.liveBoards[2][1].result='0 - 1';});
  await click('#commitCorrection');
  await page.waitForFunction(()=>document.querySelector('#resultCorrection output').textContent.includes('Tournament changed'));
  await click('#dismissCorrection');
  assert.equal(JSON.parse(await snapshot())[1].length,2);
  await click('#correctionTimes');
  await field('results').fill('2026-03-01T10:00:00');
  await field('deadline').fill('2026-03-01T10:05:00');
  await close();
  assert.ok(await page.evaluate(()=>cpCorrections.timing(getCurrentTournament(),1).deadline));
  await click('#tabMain');
  await click('#correctionSettings');
  assert.equal(await field('policy').inputValue(),'FIDE Strict');
  assert.ok(await field('policy').locator('option[value="Flexible"],option:text-is("Flexible")').isDisabled());
  await click('#dismissCorrection');
  await page.evaluate(()=>{
    const t=getCurrentTournament();
    t.settings.fideRated='No';
    t.regulations.rating='Unrated';
    setVal('fideRated','No');
    refreshEverything();
  });
  await click('#correctionSettings');
  await field('policy').selectOption('Flexible');
  await close();
  await page.evaluate(async()=>{
    if(!loadSnapshotObject(await idbReadSnapshot())) throw Error('reopen policy');
    populatePairingsRoundMenu();
  });
  assert.equal(await page.evaluate(()=>cpCorrections.policy(getCurrentTournament())),'Flexible');
  await click('#tabPairings');
  await page.selectOption('#pairingsRound','1');
  await click('#livePairingsBody tr:nth-child(2)');
  await click('#correctGame');
  await field('corrected').selectOption('1 - 0');
  await field('reportedAt').fill('2026-03-01T10:06:00');
  await close();
  assert.equal(JSON.parse(await snapshot())[0][1][1].result,'1 - 0');
  console.log('Correction UI passed');
}
