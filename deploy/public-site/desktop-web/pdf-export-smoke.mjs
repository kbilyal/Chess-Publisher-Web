import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [url, modules, executablePath, artifacts] = process.argv.slice(2);
const { chromium } = createRequire(`${modules}/package.json`)('playwright-core');
const browser = await chromium.launch({ executablePath });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('https://accounts.google.com/**', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
  const user = { id: 'usr_pdf_ci', email: 'pdf-ci@example.com', name: 'PDF Test', organizerId: 'pdf-test' };
  const handleApiRoute = route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'access-control-allow-origin': new URL(url).origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type, X-Client-Version, X-Expected-Revision, X-Expected-Organizer',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/api/auth/me') return route.fulfill({ headers, json: { ok: true, authenticated: true, user } });
    if (path === '/api/auth/config') return route.fulfill({ headers, json: { ok: true, googleClientId: null } });
    return route.fulfill({ headers, json: { ok: true, organizer: { id: 'pdf-test', displayName: 'PDF Test' }, tournaments: [] } });
  };
  await page.route('https://api.chess-publisher.org/**', handleApiRoute);
  await page.route('https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/**', handleApiRoute);
  await page.addInitScript(({ user: u, scope }) => {
    if (!sessionStorage.getItem('cp.desktop-web.session')) {
      sessionStorage.setItem('cp.desktop-web.session', JSON.stringify({ authMode: 'cookie', scope, user: u }));
    }
  }, { user, scope: 'b'.repeat(64) });
  await page.goto(new URL('workspace.html', url).href);
  const name = page.getByRole('textbox', { name: 'Tournament name', exact: true });
  try {
    await name.fill('Sofia Open', { timeout: 10000 });
  } catch (error) {
    throw new Error(`Workspace did not open at ${page.url()}: ${errors.join('; ')} · ${(await page.locator('body').innerText()).slice(0, 300)}`, { cause: error });
  }
  await name.press('Enter');
  await page.locator('#createScreen').waitFor({ state: 'hidden', timeout: 10000 });
  await page.locator('#main').waitFor();
  await page.waitForFunction(
    () => typeof getCurrentTournament === 'function' && typeof data !== 'undefined' && data.currentTournament === 'Sofia Open',
    null,
    { timeout: 10000 },
  );
  await page.evaluate(() => {
    const tournament = getCurrentTournament();
    Object.assign(tournament.settings, {
      city: 'Sofia', venue: 'Central Chess Club', timeControl: '90+30', timeControlPreset: '90+30',
      startDate: '2026-11-23T09:30', endDate: '2026-11-25T18:00',
    });
    tournament.telegram.language = 'bg';
    tournament.schedule.rows = [{ event: 'Round 2', dateTime: '2026-11-24T10:00' }];
    tournament.players = Array.from({ length: 121 }, (_, index) => ({
      name: index === 0 ? 'Александър Иванов <Юноши>' : `Player ${String(index + 1).padStart(3, '0')}`,
      pairingNumber: index + 1, rating: 2450 - index, title: index === 0 ? 'GM' : '',
      fed: 'BUL', fideId: String(2900000 + index), gender: 'M', birth: '2000',
    }));
    const keys = tournament.players.map((player, index) => playerKey(player, index));
    tournament.pairings.liveBoards = {
      1: [{ board: 1, whiteKey: keys[1], blackKey: keys[0], result: '½ - ½' }],
      2: [...Array.from({ length: 60 }, (_, index) => ({
        board: index + 1, whiteKey: keys[index * 2], blackKey: keys[index * 2 + 1],
        result: ['1 - 0', '½ - ½', '0F - 1F'][index] ?? '-',
      })), { board: 61, whiteKey: keys[120], blackKey: '', result: 'PAB' }],
    };
    tournament.pairings.round = '2';
    tournament.pairings.exportOptions = { ...pairingsExportDefaults(), resultMode: 'none' };
    refreshEverything();
  });
  // Exercise the generated controls and both prize and export paths, including
  // a tournament crossing New Year and a birth year with no day recorded.
  const cutoffCheck = await page.evaluate(() => {
    const t = getCurrentTournament();
    const original = t.specialPrizeConfig;
    const dates = [t.settings.startDate, t.settings.endDate];
    t.settings.startDate = '2026-12-30T09:00';
    t.settings.endDate = '2027-01-02T18:00';
    setVal('startDate', t.settings.startDate); setVal('endDate', t.settings.endDate);
    t.specialPrizeConfig = {ages:['U8','U10'], places:10, ratingRanges:[]};
    renderSpecialPrizeSettings();
    const select = document.getElementById('youthCutoff');
    const births = ['2018-01-01','2018-12-30','2018-12-31','2018','2019','2027','2026-12-31','2018-02-31','2018/11/00'];
    const rows = births.map((birth,i) => ({name:birth, birth, key:'fixture-'+i, beta69FinalRank:i+1}));
    const read = () => ({
      mode: select.value,
      exports: rows.map(cpStandingsAgeCategoryLookup()),
      groups: calculateSpecialPrizeGroups({players:rows}).groups.map(g=>g.players.map(p=>p.name)),
      help: document.getElementById('youthCutoffHelp').textContent
    });
    const calendar = read();
    select.value = 'firstDay';
    select.dispatchEvent(new Event('change', {bubbles:true}));
    select.value = 'calendar';
    renderSpecialPrizeSettings();
    const first = read();
    document.getElementById('allowHigherYouthGroups').click();
    const higher = read();
    // A settings change captures the form as well as the tournament model.
    t.settings.startDate = '';
    setVal('startDate', '');
    const missingHigher = read();
    document.getElementById('allowHigherYouthGroups').click();
    const missing = read();
    [t.settings.startDate, t.settings.endDate] = dates;
    setVal('startDate', dates[0]); setVal('endDate', dates[1]);
    t.specialPrizeConfig = original;
    renderSpecialPrizeSettings();
    return {calendar,first,higher,missingHigher,missing};
  });
  assert.equal(cutoffCheck.calendar.mode,'calendar');
  assert.match(cutoffCheck.calendar.help,/2018–2026/);
  assert.deepEqual(cutoffCheck.calendar.exports,['U8','U8','U8','U8','U8','Unknown','Unknown','Unknown','U8']);
  assert.deepEqual(cutoffCheck.calendar.groups,[['2018-01-01','2018-12-30','2018-12-31','2018','2019','2018/11/00'],[]]);
  assert.equal(cutoffCheck.first.mode,'firstDay');
  assert.match(cutoffCheck.first.help,/after 2018-12-30/);
  assert.deepEqual(cutoffCheck.first.exports,['U10','U10','U8','Unknown','U8','Unknown','Unknown','Unknown','U10']);
  assert.deepEqual(cutoffCheck.first.groups,[['2018-12-31','2019'],['2018-01-01','2018-12-30','2018/11/00']]);
  assert.deepEqual(cutoffCheck.higher.groups,[
    ['2018-12-31','2019'], ['2018-01-01','2018-12-30','2018-12-31','2019','2018/11/00']
  ]);
  assert.deepEqual(cutoffCheck.higher.exports,cutoffCheck.first.exports);
  assert.deepEqual(cutoffCheck.missingHigher.groups,[[],[]]);
  assert.deepEqual(cutoffCheck.missing.groups,[[],[]]);
  console.log('Calendar and first-day youth prize and export checks passed.');
  // Capture the filename when the browser is asked to print. The native
  // dialog is stubbed here, so app timers keep running during verification.
  const capturePrint = () => {
    window.print = () => { document.body.dataset.printRequested = document.title; };
  };
  await page.evaluate(capturePrint);

  const dialog = page.locator('#cpPdfDialog');
  const preview = dialog.locator('.cp-pdf-report');
  const printRoot = page.locator('#screenPrintReport');
  if (artifacts) await mkdir(artifacts, { recursive: true });
  async function verifyPrint(filename, documentTitle, { singlePage = false, report = '.cp-pdf-report', orientation = 'portrait' } = {}) {
    const printedReport = printRoot.locator(report);
    const originalTitle = await page.title();
    await dialog.getByRole('button', { name: 'Print / Save PDF' }).click();
    await page.waitForFunction(
      () => document.body.hasAttribute('data-print-requested'),
      null,
      { timeout: 10000 },
    );
    assert.match(await page.locator('body').getAttribute('data-print-requested'), documentTitle);
    assert.equal(await printRoot.innerHTML(), await dialog.locator('.cp-pdf-paper').innerHTML());
    await page.emulateMedia({ media: 'print' });
    await printedReport.waitFor({ state: 'visible', timeout: 10000 });
    await dialog.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForFunction(
      () => getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)',
      null,
      { timeout: 10000 },
    );
    assert.equal(await printedReport.isVisible(), true);
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await page.locator('body').evaluate(body => getComputedStyle(body).backgroundColor), 'rgb(255, 255, 255)');
    const pdf = await page.pdf({ path: artifacts && join(artifacts, filename), preferCSSPageSize: true, printBackground: true });
    const pdfText = pdf.toString('latin1');
    const pageBoxes = [...pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
    assert.ok(pageBoxes.length > 0, 'Generated PDF must contain page dimensions');
    for (const [,width,height] of pageBoxes) {
      assert.equal(Number(width)>Number(height),orientation==='landscape','Actual PDF page orientation');
      assert.ok(Math.abs(Math.min(Number(width),Number(height))-595.28)<3,'A4 short edge');
      assert.ok(Math.abs(Math.max(Number(width),Number(height))-841.89)<3,'A4 long edge');
    }
    const pages = (pdfText.match(/\/Type \/Page\b/g) || []).length;
    if (singlePage) assert.equal(pages, 1, 'One board and sign-off must fit on one page');
    else assert.ok(pages >= 2, 'Long tables must span multiple pages');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(report => {
      if (document.querySelector('#screenPrintReport ' + report)) {
        window.dispatchEvent(new Event('afterprint'));
      }
      delete document.body.dataset.printRequested;
    }, report);
    await page.waitForFunction(
      ({ originalTitle, report }) => document.title === originalTitle && !document.querySelector('#screenPrintReport ' + report),
      { originalTitle, report },
      { timeout: 10000 },
    );
    assert.equal(await page.title(), originalTitle);
    assert.equal(await printedReport.count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--cp-pdf-page-label')), '');
    assert.equal(await page.locator('#cpActivePrintPage').count(),0,'Temporary print page rules must be removed');
  }

  await page.evaluate(()=>{
    const t=getCurrentTournament();
    getSpecialPrizeConfig().ages=['U8','U10','U18','50+','65+'];
    ['2018','2017','2008','1961','1976','-','2000'].forEach((birth,i)=>t.players[i].birth=birth);
    refreshEverything();
  });
  const startingAgeFixtures=[['Александър Иванов <Юноши>','U8'],['Player 002','U10'],['Player 003','U18'],['Player 004','65+'],['Player 005','50+'],['Player 006','Unknown'],['Player 007','-']];
  await page.locator('#tabRegistration').click();
  const startingButton = page.locator('#registration button[onclick="openStartingListExportDialog()"]');
  await startingButton.click();
  await dialog.waitFor();
  await preview.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await dialog.getAttribute('lang'), 'en');
  assert.equal(await preview.getAttribute('lang'), 'en');
  assert.equal(await preview.locator('h1').textContent(), 'Starting list');
  async function assertUnifiedPrintStyle() {
    assert.equal(await preview.locator('.cp-exact-table').count(), 1);
    const style = await preview.locator('tbody td').first().evaluate(cell=>{
      const s=getComputedStyle(cell);
      return {color:s.color,border:s.borderTopStyle,background:s.backgroundColor,font:s.fontSize};
    });
    assert.equal(style.color,'rgb(0, 0, 0)');
    assert.equal(style.border,'solid');
    assert.equal(style.background,'rgb(255, 255, 255)');
    assert.ok(parseFloat(style.font)>=14,'Use readable standings-style 11pt font');
  }
  await assertUnifiedPrintStyle();
  assert.equal(await preview.getByRole('columnheader', { name: 'Player', exact: true }).count(), 1);
  assert.equal(await preview.locator('tbody tr').count(), 121);
  assert.match(await preview.locator('tbody tr').first().textContent(), /Иванов <Юноши>/);
  const startingAgeTick=dialog.getByRole('checkbox',{name:'Age category',exact:true});
  assert.equal(await startingAgeTick.isChecked(),false);
  assert.equal(await preview.locator('.cp-pdf-ageCategory').count(),0);
  await startingAgeTick.check();
  assert.equal(await preview.getByRole('columnheader',{name:'Age cat.',exact:true}).count(),1);
  assert.equal(await preview.locator('td.cp-pdf-ageCategory').count(),121);
  for(const [name,age] of startingAgeFixtures){
    assert.equal(await preview.locator('tbody tr').filter({hasText:name}).locator('td.cp-pdf-ageCategory').textContent(),age);
  }
  await startingAgeTick.uncheck();
  assert.equal(await preview.locator('.cp-pdf-ageCategory').count(),0);
  await startingAgeTick.check();
  await dialog.getByRole('button', { name: 'FIDE details' }).click();
  assert.equal(await startingAgeTick.isChecked(),true,'Changing presets preserves independent age option');
  assert.equal(await preview.getByRole('columnheader', { name: 'FIDE ID' }).count(), 1);
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'starting-list-preview.png') });
  await verifyPrint('starting-list.pdf', /Sofia Open - Starting list/);
  const orientationControl=dialog.getByLabel('Orientation',{exact:true});
  const densityControl=dialog.getByLabel('Text size',{exact:true});
  const pageNumbersControl=dialog.getByLabel('Page numbers',{exact:true});
  await orientationControl.selectOption('landscape');
  await densityControl.selectOption('large');
  await pageNumbersControl.uncheck();
  assert.equal(await preview.getAttribute('data-orientation'),'landscape');
  assert.match(await dialog.locator('[data-paper-label]').textContent(),/Landscape/);
  assert.ok(await preview.locator('tbody td').first().evaluate(cell=>parseFloat(getComputedStyle(cell).fontSize)>17));
  await verifyPrint('starting-list-landscape.pdf', /Sofia Open - Starting list/,{orientation:'landscape'});
  await densityControl.selectOption('compact');
  assert.equal(await preview.locator('tbody td').first().evaluate(cell=>getComputedStyle(cell).fontSize),'12px');
  await orientationControl.selectOption('portrait');
  await densityControl.selectOption('standard');
  await pageNumbersControl.check();
  await verifyPrint('starting-list-restored.pdf', /Sofia Open - Starting list/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await startingButton.evaluate(element => element === document.activeElement), true);
  // A new dialog restores the last selected fields even without printing.
  await startingButton.click();
  await dialog.waitFor();
  assert.equal(await startingAgeTick.isChecked(),true);
  assert.equal(await preview.getByRole('columnheader', { name: 'FIDE ID' }).count(),1);
  await startingAgeTick.uncheck();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await startingButton.click();
  await dialog.waitFor();
  assert.equal(await startingAgeTick.isChecked(),false,'Unchecked values also persist after cancel');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  // Registration TXT is the existing Participants report, preserving its order and columns.
  await page.locator('#registration button[onclick="exportParticipantsTxt()"]').click();
  await dialog.waitFor();
  const startingTxt=dialog.locator('pre');
  const startingTxtOriginal=await startingTxt.textContent();
  const startingTxtAge=dialog.getByRole('checkbox',{name:'Age category',exact:true});
  assert.equal(await startingTxtAge.isChecked(),false);
  await startingTxtAge.check();
  const checkedStartingTxt=await startingTxt.textContent();
  assert.match(checkedStartingTxt,/Age cat\./);
  for(const [name,age] of startingAgeFixtures){
    const row=checkedStartingTxt.split('\n').find(line=>line.includes(name));
    assert.ok(row?.trimEnd().endsWith(' '+age),'Participants TXT category: '+name);
  }
  await startingTxtAge.uncheck();
  assert.equal(await startingTxt.textContent(),startingTxtOriginal);
  await startingTxtAge.check();
  const [startingAgeDownload]=await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button',{name:'Export TXT',exact:true}).click()
  ]);
  assert.equal(await readFile(await startingAgeDownload.path(),'utf8'),'\uFEFF'+checkedStartingTxt);
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>{
    const t=getCurrentTournament();
    t.players.slice(0,7).forEach(p=>p.birth='2000');
    getSpecialPrizeConfig().ages=[];
    Object.assign(t.players[15], {name:'Pehlivanova, Aleksandra',title:'WFM'});
    refreshEverything();
  });

  await page.locator('#tabPairings').click();
  await page.locator('#pairingsRound').selectOption('2');
  await page.locator('#pairings button[onclick="openPairingsExportDialog(\'pdf\')"]').click();
  await dialog.waitFor();
  await preview.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  const results = preview.locator('tbody .cp-pdf-result');
  async function verifyMixedResults() {
    const headers = (await preview.getByRole('columnheader').allTextContents()).map(text => text.trim());
    assert.deepEqual(headers.slice(-3), ['White', 'Result', 'Black']);
    const [whiteName, blackName] = await results.first().evaluate(cell => [
      cell.previousElementSibling.querySelector('.cp-pdf-player-name').textContent.trim(),
      cell.nextElementSibling.querySelector('.cp-pdf-player-name').textContent.trim(),
    ]);
    assert.match(whiteName, /Иванов <Юноши>/);
    assert.equal(blackName, 'Player 002');
    assert.deepEqual((await results.allTextContents()).slice(0, 4), ['1 - 0', '½ - ½', '0F - 1F', '']);
    assert.equal(await results.nth(3).getByRole('img', { name: 'Blank space for handwritten result' }).count(), 1);
    assert.equal(await preview.locator('.cp-pdf-score-box').count(), 57);
    assert.equal(await results.last().locator('.cp-pdf-score-box').count(), 0);
  }
  const notice = preview.locator('.cp-pdf-player-notice');
  assert.equal(await notice.count(), 1, 'Player notice is the default');
  const noticeHeaders = () => notice.getByRole('columnheader').allTextContents();
  assert.deepEqual(await noticeHeaders(), ['Bd.','No.','White','Rtg','Pts','Result','Pts','Rtg','Black','No.']);
  const firstNoticeRow = notice.locator('tbody tr').first();
  assert.deepEqual(await firstNoticeRow.locator('.cp-notice-sno').allTextContents(), ['1','2']);
  assert.deepEqual(await firstNoticeRow.locator('.cp-notice-rating').allTextContents(), ['2450','2449']);
  const scoreValue = value => Number(value.trim().replace('½','.5').replace(',','.'));
  assert.deepEqual((await firstNoticeRow.locator('.cp-notice-points').allTextContents()).map(scoreValue), [0.5,0.5],
    'Printed points must be before selected round, not include its result');
  const secondNoticeRow = notice.locator('tbody tr').nth(1);
  assert.deepEqual((await secondNoticeRow.locator('.cp-notice-points').allTextContents()).map(scoreValue), [0,0],
    'Zero points must be printed rather than treated as missing');
  assert.match(await firstNoticeRow.locator('.cp-pdf-white').textContent(), /Иванов <Юноши>/);
  assert.match(await firstNoticeRow.locator('.cp-pdf-black').textContent(), /Player 002/);
  assert.deepEqual((await results.allTextContents()).slice(0,4), ['1 - 0','½ - ½','0F - 1F','–']);
  assert.equal(await notice.locator('.cp-pdf-score-box').count(),0);
  assert.equal(await results.last().textContent(),'');
  assert.ok(await notice.locator('th.cp-pdf-result').evaluate(cell => cell.getBoundingClientRect().width / cell.closest('table').getBoundingClientRect().width < .105));
  const longName = notice.locator('tbody tr').nth(7).locator('.cp-pdf-black .cp-pdf-player-name');
  assert.match(await longName.textContent(), /Pehlivanova, Aleksandra/);
  assert.ok(await longName.evaluate(name => {
    const row = name.closest('tr');
    const other = row.previousElementSibling;
    return getComputedStyle(name).whiteSpace === 'nowrap' &&
      name.scrollWidth <= name.clientWidth + 1 &&
      Math.abs(row.getBoundingClientRect().height - other.getBoundingClientRect().height) <= 1.5;
  }), 'Long titled names must fit on one line without clipping or taller rows');
  await verifyPrint('pairings-player-notice.pdf', /Sofia Open - Pairings - Round 2/);
  await dialog.getByLabel('Orientation',{exact:true}).selectOption('landscape');
  await verifyPrint('pairings-player-notice-landscape.pdf', /Sofia Open - Pairings - Round 2/,{orientation:'landscape'});
  await dialog.getByLabel('Orientation',{exact:true}).selectOption('portrait');
  await dialog.getByRole('button', { name: 'Compact' }).click();
  assert.equal(await notice.count(),1);
  assert.deepEqual(await noticeHeaders(), ['Bd.','White','Rtg','Result','Rtg','Black']);
  await dialog.getByRole('button', { name: 'Player notice' }).click();
  assert.equal(await preview.locator('h1').textContent(), 'Pairings');
  await assertUnifiedPrintStyle();
  assert.equal(await preview.locator('.cp-pdf-round-card strong').textContent(), '2');
  assert.match(await preview.locator('.cp-pdf-round-details').textContent(), /Round start\s*24 Nov 2026/);
  assert.match(await preview.locator('.cp-pdf-round-details').textContent(), /Time control\s*90\+30/);
  assert.deepEqual(await preview.locator('.cp-pdf-round-summary span').allTextContents(),
    ['60 games', '3 recorded', '57 pending', '1 bye']);
  assert.match(await preview.locator('tbody tr').last().textContent(), /Bye\s*PAB/);
  assert.equal(await preview.getByRole('heading', { name: 'Arbiter sign-off' }).count(), 0);
  await dialog.getByRole('button', { name: 'Arbiter sheet' }).click();
  await verifyMixedResults();
  const signOff = preview.getByRole('region', { name: 'Arbiter sign-off' });
  assert.deepEqual(await signOff.locator('span').allTextContents(), ['Name', 'Signature', 'Date / time']);
  await dialog.getByText('Customize fields', { exact: true }).click();
  const signOffOption = dialog.getByRole('checkbox', { name: 'Arbiter sign-off' });
  await signOffOption.uncheck();
  assert.equal(await signOff.count(), 0);
  await signOffOption.check();
  await dialog.getByText('Customize fields', { exact: true }).click();
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'pairings-preview.png') });
  await verifyPrint('pairings.pdf', /Sofia Open - Pairings - Round 2/);

  await page.setViewportSize({ width: 390, height: 780 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const box = await dialog.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, 'Dialog must fit on a phone');
  const phoneSettings = dialog.locator('[data-phone-panel="settings"]');
  const phonePreview = dialog.locator('[data-phone-panel="preview"]');
  assert.equal(await phonePreview.getAttribute('aria-pressed'), 'true');
  assert.ok(await dialog.locator('.cp-pdf-preview').isVisible());
  assert.equal(await dialog.locator('.cp-pdf-settings').isVisible(), false);
  assert.ok(await phoneSettings.evaluate(el => el.getBoundingClientRect().height >= 44));
  const savedOrientation = await dialog.getByLabel('Orientation', {exact:true}).inputValue();
  await phoneSettings.click();
  assert.ok(await dialog.locator('.cp-pdf-settings').isVisible());
  assert.equal(await dialog.locator('.cp-pdf-preview').isVisible(), false);
  assert.ok(await dialog.getByLabel('Orientation', {exact:true}).isVisible());
  await phonePreview.click();
  assert.equal(await phonePreview.getAttribute('aria-pressed'), 'true');
  assert.ok(await dialog.locator('.cp-pdf-preview').isVisible());
  assert.equal(await dialog.getByLabel('Orientation', {exact:true}).inputValue(), savedOrientation);
  assert.ok(await dialog.locator('[data-print]').isVisible());

  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'pairings-mobile.png') });
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  assert.equal(await dialog.getByRole('button', { name: 'Actual size' }).getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const choices = '[ ] 1-0 [ ] ½-½ [ ] 0-1';
  const sheet = await page.evaluate(() => buildPairingsReadableText({...pairingsExportDefaults(),resultMode:'boxes'}));
  assert.equal(sheet.split(choices).length - 1, 60, 'One set of boxes per real board');
  assert.match(sheet.trimEnd().split('\n').at(-1), /\sPAB$/);
  const byeChecks = await page.evaluate(() => {
    const row = getLivePairingBoards().at(-1);
    const original = row.result;
    try {
      return ['PAB','0 BYE','½ BYE','1 BYE','1/2 BYE','0.5 BYE','FULL BYE'].flatMap(code => {
        row.result = code;
        return ['none','boxes','blank','current'].map(resultMode => {
          const report = buildPairingsReadableText({...pairingsExportDefaults(), resultMode});
          return {code, resultMode, line:report.trimEnd().split('\n').at(-1)};
        });
      });
    } finally { row.result = original; }
  });
  for (const {code,resultMode,line} of byeChecks) {
    assert.ok(line.endsWith(' '+code), resultMode+' must preserve '+code+': '+line);
    assert.equal(line.split(code).length,2);
    assert.ok(!line.includes('[ ]'));
    assert.ok(!line.endsWith(' 0   '+code), 'No phantom opponent score');
  }
  await page.locator('#pairingsRound').selectOption('1');
  await page.locator('#pairings button[onclick="openPairingsExportDialog(\'pdf\')"]').click();
  await dialog.waitFor();
  await preview.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await signOff.count(), 1, 'The selected sign-off option is saved');
  assert.equal(await preview.locator('.cp-pdf-round-details').getByText('Round start').count(), 0);
  assert.deepEqual(await preview.locator('.cp-pdf-round-summary span').allTextContents(),
    ['1 game', '1 recorded', '0 pending']);
  await verifyPrint('pairings-one-board.pdf', /Sofia Open - Pairings - Round 1/, { singlePage: true });
  await dialog.getByText('Customize fields', { exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Start number', exact: true }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Points before round', exact: true }).uncheck();
  await dialog.getByRole('combobox', { name: 'Font', exact: true }).selectOption('Arial');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await page.locator('#pairings button[onclick="openPairingsExportDialog(\'pdf\')"]').click();
  await dialog.waitFor();
  await dialog.getByText('Customize fields', { exact: true }).click();
  assert.equal(await dialog.getByRole('checkbox', {name:'Start number',exact:true}).isChecked(),false);
  assert.equal(await dialog.getByRole('checkbox', {name:'Points before round',exact:true}).isChecked(),false);
  assert.equal(await dialog.getByRole('combobox', {name:'Font',exact:true}).inputValue(),'Arial');
  assert.equal(await signOff.count(),1);
  const rememberedPdfFields = await page.evaluate(() => JSON.parse(localStorage.getItem('cp.print.fields.pairings')));
  assert.equal(rememberedPdfFields.sno,false);
  assert.equal(rememberedPdfFields.points,false);
  assert.equal(rememberedPdfFields.fontFamily,'Arial');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  const txtButton = page.locator('#pairings button[onclick="openPairingsExportDialog(\'txt\')"]');
  await txtButton.click();
  await dialog.waitFor();
  assert.equal(await dialog.locator('.cp-pdf-dialog-head p').textContent(), 'Export TXT');
  assert.equal(await dialog.getByRole('heading', { name: 'Pairings', exact: true }).count(), 1);
  assert.equal(await page.locator('#pairingsExportModal').isVisible(), false);
  const txtPreview = dialog.locator('.cp-pdf-paper pre');
  const resultMode = dialog.getByRole('combobox', { name: 'Result area' });
  await dialog.getByText('Customize fields', { exact: true }).click();
  assert.equal(await resultMode.inputValue(), 'none');
  assert.doesNotMatch(await txtPreview.textContent(), /Res\./);
  await dialog.getByRole('button', { name: 'Arbiter result sheet' }).click();
  assert.equal(await resultMode.inputValue(), 'boxes');
  assert.equal((await txtPreview.textContent()).split(choices).length - 1, 1, 'Round 1 has one board');
  assert.equal(await dialog.getByRole('combobox', { name: 'Font' }).count(), 0);
  await dialog.getByRole('button', { name: 'Detailed', exact: true }).click();
  assert.match(await txtPreview.textContent(), /FIDE ID/);
  await dialog.getByRole('button', { name: 'Minimal', exact: true }).click();
  assert.doesNotMatch(await txtPreview.textContent(), /SNo\.|FIDE ID/);
  await dialog.getByRole('button', { name: 'Public', exact: true }).click();
  assert.equal(await resultMode.inputValue(), 'blank');
  assert.ok(!(await txtPreview.textContent()).includes(choices));
  await resultMode.selectOption('current');
  await dialog.getByRole('checkbox', { name: 'Points before round' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Chess title' }).uncheck();
  const expectedTxt = await txtPreview.textContent();
  assert.equal(await txtPreview.locator('*').count(), 0);
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'pairings-txt-preview.png') });

  await page.setViewportSize({ width: 320, height: 730 });
  assert.equal(await dialog.evaluate(element => element.scrollWidth === element.clientWidth), true);
  assert.equal(await dialog.locator('.cp-pdf-presets button').evaluateAll(buttons =>
    buttons.every(button => button.scrollWidth <= button.clientWidth)), true);
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  const previewScroll = dialog.getByLabel('Report content');
  assert.equal(await previewScroll.evaluate(element => element.scrollWidth > element.clientWidth), true);
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'pairings-txt-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  const titleBeforeTxt = await page.title();
  const printRootBeforeTxt = await printRoot.innerHTML();
  await page.evaluate(() => {
    window.__cpTxtPrintCalls = 0;
    window.print = () => { window.__cpTxtPrintCalls++; };
  });
  const txtPrint = printRoot.locator('.final-txt-print > pre.final-txt-pre');
  const printTextStyle = element => {
    const style = getComputedStyle(element);
    return { fontFamily: style.fontFamily, whiteSpace: style.whiteSpace };
  };
  await dialog.getByRole('button', { name: 'Print TXT', exact: true }).click();
  await page.waitForFunction(() => window.__cpTxtPrintCalls === 1);
  const printedTxt = await txtPrint.textContent();
  assert.equal(printedTxt, expectedTxt.replace(/\r\n/g, '\n'));
  const [tournament, , round, , columns, board, end] = printedTxt.split(/\r?\n/);
  assert.equal(tournament, 'Sofia Open');
  assert.equal(round, 'Round 1');
  assert.match(columns, /Bo\.\s+SNo\.\s+White\s+Res\.\s+Black\s+SNo\./);
  assert.match(board, /^\s*1\s+2\s+Player 002\s+½ - ½\s+Александър Иванов <Юноши>\s+1$/);
  assert.equal(board.length, columns.length);
  assert.equal(end, '');
  assert.match(await page.title(), /Sofia Open - Pairings - Round 1/);
  await page.emulateMedia({ media: 'print' });
  await dialog.waitFor({ state: 'hidden' });
  await txtPrint.waitFor();
  const pairingsStyle = await txtPrint.evaluate(printTextStyle);
  assert.match(pairingsStyle.fontFamily, /monospace/i);
  assert.equal(pairingsStyle.whiteSpace, 'pre');
  await page.pdf({ path: artifacts && join(artifacts, 'pairings-txt.pdf'), preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => {
    if (document.querySelector('#screenPrintReport .final-txt-pre')) {
      window.dispatchEvent(new Event('afterprint'));
    }
  });
  await dialog.waitFor();
  assert.equal(await page.title(), titleBeforeTxt);
  assert.equal(await printRoot.innerHTML(), printRootBeforeTxt);
  assert.equal(await resultMode.inputValue(), 'current');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export TXT', exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'Sofia Open_Pairings_R1.txt');
  assert.equal(await readFile(await download.path(), 'utf8'), '\uFEFF' + expectedTxt);
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await txtButton.evaluate(element => element === document.activeElement), true);

  await page.locator('#pairingsRound').selectOption('2');
  await page.locator('#pairingsMenuRoot > button').click();
  await page.locator('#menuPairingsTxt').click();
  await dialog.waitFor();
  assert.match(await txtPreview.textContent(), /Round 2/);
  assert.doesNotMatch(await txtPreview.textContent(), /\bPts\b/);
  await dialog.getByText('Customize fields', { exact: true }).click();
  assert.equal(await resultMode.inputValue(), 'current');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  await page.evaluate(()=>{
    const t=getCurrentTournament();
    getSpecialPrizeConfig().ages=['U8','U10','U18','50+','65+'];
    ['2018','2017','2008','1961','1976','-','2000'].forEach((birth,i)=>t.players[i].birth=birth);
    refreshFinalStandings();
  });
  await page.locator('#tabStandings').click();
  const standingsExports = page.locator('#standings .cp-ws-command-strip .cp-ws-export-segmented');
  const standingsTxtButton = standingsExports.getByRole('button', { name: 'Export TXT', exact: true });
  await standingsTxtButton.click();
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('heading', { name: 'Standings', exact: true }).count(), 1);
  assert.equal(await dialog.locator('.cp-pdf-dialog-head p').textContent(), 'Export TXT');
  const standingsText = await txtPreview.textContent();
  const ageTick=dialog.getByRole('checkbox',{name:'Age category',exact:true});
  assert.equal(await ageTick.isChecked(),false);
  await ageTick.check();
  const ageText=await txtPreview.textContent();
  assert.match(ageText,/Възр\. гр\.|Age cat\./);
  const ageFixtures=[['Александър Иванов <Юноши>','U8'],['Player 002','U10'],['Player 003','U18'],['Player 004','65+'],['Player 005','50+'],['Player 006','Unknown'],['Player 007','-']];
  for(const [name,age] of ageFixtures){
    const row=ageText.split('\n').find(line=>line.includes(name));
    assert.ok(row,'TXT row for '+name);
    assert.ok(row.trimEnd().endsWith(' '+age),'TXT age category for '+name+': '+row);
  }
  await ageTick.uncheck();
  assert.equal(await txtPreview.textContent(),standingsText,'Unchecked restores original TXT');
  assert.equal(standingsText, await page.evaluate(() => withExportLanguage(() =>
    cpBeta69.buildFixedText(refreshFinalStandings(), getLanguage() === 'bg'))));
  assert.match(standingsText, /КРАЙНО КЛАСИРАНЕ/);
  assert.match(standingsText, /Александър Иванов <Юноши>/);
  assert.equal(await txtPreview.locator('*').count(), 0);
  assert.equal(await page.evaluate(() => window.__cpTxtPrintCalls), 1, 'Opening the preview does not start printing');
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'standings-txt-preview.png') });
  await dialog.getByRole('button', { name: 'Print TXT', exact: true }).click();
  await page.waitForFunction(() => window.__cpTxtPrintCalls === 2);
  assert.equal(await txtPrint.textContent(), standingsText);
  assert.match(await page.title(), /Sofia Open - Final Standings/);
  await page.emulateMedia({ media: 'print' });
  await dialog.waitFor({ state: 'hidden' });
  await txtPrint.waitFor();
  assert.deepEqual(await txtPrint.evaluate(printTextStyle), pairingsStyle);
  await page.pdf({ path: artifacts && join(artifacts, 'standings-txt.pdf'), preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => {
    if (document.querySelector('#screenPrintReport .final-txt-pre')) window.dispatchEvent(new Event('afterprint'));
  });
  await dialog.waitFor();
  assert.equal(await txtPreview.textContent(), standingsText);
  const [standingsDownload] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export TXT', exact: true }).click(),
  ]);
  assert.equal(standingsDownload.suggestedFilename(), 'Sofia Open_Standings.txt');
  assert.equal(await readFile(await standingsDownload.path(), 'utf8'), '\uFEFF' + standingsText);
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await standingsTxtButton.evaluate(button => button === document.activeElement), true);

  // Export the checked TXT as well, not merely its preview.
  await standingsTxtButton.click();
  await dialog.waitFor();
  await dialog.getByRole('checkbox',{name:'Age category',exact:true}).check();
  const ageExportText=await txtPreview.textContent();
  const [ageDownload]=await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button',{name:'Export TXT',exact:true}).click()
  ]);
  assert.equal(await readFile(await ageDownload.path(),'utf8'),'\uFEFF'+ageExportText);
  await dialog.waitFor({state:'detached'});

  await standingsTxtButton.click();
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('checkbox',{name:'Age category',exact:true}).isChecked(),true,
    'Standings TXT remembers the last report fields');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  const standingsPdfButton = standingsExports.getByRole('button', { name: 'Export PDF', exact: true });
  await standingsPdfButton.click();
  await dialog.waitFor();
  const standingsReport = dialog.locator('.cp-exact-report');
  assert.equal(await dialog.getByRole('heading', { name: 'Standings', exact: true }).count(), 1);
  assert.equal(await dialog.locator('.cp-pdf-dialog-head p').textContent(), 'Export PDF');
  assert.equal(await standingsReport.locator('tbody tr').count(), 121);
  // The PDF must reuse the sporting rank (with explicit `=` for shared ties),
  // not its row index, and the fixed pairing number. Also verify large-table chunking,
  // half-point score normalization, and consistent ASCII `.` decimal separators.
  const expectedStandingRows = await page.evaluate(() => {
    const st = refreshFinalStandings();
    const roster = new Map(getCurrentTournament().players.map((p,i) =>
      [playerKey(p,i), Number(p.pairingNumber || p.pairingNo)]));
    return st.players.map(p => ({
      rank: p.beta69Tied ? `${p.beta69FinalRank}=` : String(p.beta69FinalRank),
      sno: String(roster.get(p.key)),
    }));
  });
  assert.ok(expectedStandingRows.some(p => p.rank.endsWith('=')),
    'Fixture must exercise an exact shared place with explicit = suffix');
  const bareStandingRanks = expectedStandingRows.filter(p => !p.rank.endsWith('=')).map(p => p.rank);
  assert.equal(new Set(bareStandingRanks).size, bareStandingRanks.length,
    'No two distinct players may share a bare rank number without =');
  assert.ok(expectedStandingRows.some((p,i) => p.rank.replace(/=$/, '')!==String(i+1)),
    'Fixture must distinguish competition rank from the row index');
  assert.deepEqual(expectedStandingRows.map(p=>Number(p.sno)).sort((a,b)=>a-b),
    Array.from({length:121},(_,i)=>i+1),'Every registered pairing number is represented once');
  const actualStandingRows = await standingsReport.locator('tbody tr').evaluateAll(rows =>
    rows.map(row=>({rank:row.querySelector('.x-num').textContent.trim(),
      sno:row.querySelector('.x-sno').textContent.trim()})));
  assert.deepEqual(actualStandingRows,expectedStandingRows,
    'PDF ranks and starting numbers must match the canonical standings and roster');

  assert.ok((await standingsReport.locator('table > tbody').count()) >= 3,
    'Large 121-row table must be chunked into multiple tbody segments');
  const standingPointsCells = await standingsReport.locator('td.x-points').allTextContents();
  assert.ok(standingPointsCells.includes('0.5'), 'Half-point score must render as 0.5');
  assert.ok(standingPointsCells.every(text => /^\d+\.\d$/.test(text.trim())),
    'All standings points must use numeric ASCII dot half-point precision (no ½, commas, or 612)');
  const standingTbCells = await standingsReport.locator('td.x-center').allTextContents();
  assert.ok(standingTbCells.every(text => !text.includes(',')),
    'All tie-break cells must use ASCII dot decimal separators (no mixed commas)');

  assert.match(await standingsReport.locator('.cp-exact-report-title').textContent(), /Ranking after Round/);
  assert.match(await standingsReport.locator('table').textContent(), /Александър Иванов <Юноши>/);
  const pdfAgeTick=dialog.getByRole('checkbox',{name:'Age category',exact:true});
  assert.equal(await pdfAgeTick.isChecked(),false);
  assert.equal(await standingsReport.locator('.x-age-category').count(),0);
  await pdfAgeTick.check();
  assert.equal(await standingsReport.locator('th.x-age-category').textContent(),'Age cat.');
  assert.equal(await standingsReport.locator('td.x-age-category').count(),121);
  for(const [name,age] of ageFixtures){
    const row=standingsReport.locator('tbody tr').filter({hasText:name});
    assert.equal(await row.locator('td.x-age-category').textContent(),age);
  }
  await pdfAgeTick.uncheck();
  assert.equal(await standingsReport.locator('.x-age-category').count(),0);
  await pdfAgeTick.check();
  assert.equal(await page.evaluate(() => window.__cpTxtPrintCalls), 2, 'Opening the PDF preview does not start printing');
  if (artifacts) await dialog.screenshot({ path: join(artifacts, 'standings-pdf-preview.png') });
  await page.setViewportSize({ width: 320, height: 730 });
  assert.equal(await dialog.evaluate(element => element.scrollWidth === element.clientWidth), true);
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  assert.equal(await dialog.getByLabel('Report content').evaluate(element => element.scrollWidth > element.clientWidth), true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(capturePrint);
  await verifyPrint('standings.pdf', /Sofia Open - Final Standings/, { report: '.cp-exact-report' });
  await dialog.getByLabel('Orientation',{exact:true}).selectOption('landscape');
  await dialog.getByLabel('Text size',{exact:true}).selectOption('compact');
  await verifyPrint('standings-landscape.pdf', /Sofia Open - Final Standings/, { report: '.cp-exact-report', orientation:'landscape' });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await standingsPdfButton.evaluate(button => button === document.activeElement), true);
  // An exact sporting tie for a single prize must not block either export.
  // Use only synthetic registrations and results from this isolated browser.
  await page.evaluate(()=>{
    const t=getCurrentTournament();
    t.players=t.players.slice(0,8).map(p=>({...p,gender:'F'}));
    const keys=t.players.map((p,i)=>playerKey(p,i));
    t.settings.rounds='1';
    t.regulations.tieBreaks=[];
    t.pairings.liveBoards={1:Array.from({length:4},(_,i)=>({
      board:i+1,whiteKey:keys[i*2],blackKey:keys[i*2+1],result:'½ - ½'
    }))};
    t.specialPrizeConfig={places:1,ages:[],female:true,ratingRanges:[]};
    // Simulate a saved pre-shared-rank snapshot with obsolete points and no
    // specialPrizePlace. Restoring it must not display any historical rows.
    t.specialPrizeResult={year:2026,places:1,groups:[{
      name:'Best female',kind:'female',players:[{name:'STALE PRIZE PLAYER',score:99,rating:0}]
    }]};
    refreshEverything();
    renderSpecialPrizeSettings();
  });
  const specialRows=page.locator('#specialPrizeResults tbody tr');
  assert.equal(await specialRows.count(),8,'All 8 tied candidates must be listed (never silently truncated)');
  assert.deepEqual(await specialRows.locator('.final-place').allTextContents(),Array(8).fill('1='));
  assert.deepEqual(await specialRows.locator('.final-points').allTextContents(),Array(8).fill('0.5'));
  assert.doesNotMatch(await page.locator('#specialPrizeResults').textContent(),/undefined|STALE PRIZE PLAYER|99\.0/);
  // A corrected result must refresh the visible candidates without Generate.
  await page.evaluate(()=>{
    getCurrentTournament().pairings.liveBoards[1][0].result='1 - 0';
    refreshFinalStandings();
  });
  assert.equal(await specialRows.count(),1);
  assert.deepEqual(await specialRows.locator('.final-points').allTextContents(),['1.0']);
  await page.evaluate(()=>{
    getCurrentTournament().pairings.liveBoards[1][0].result='½ - ½';
    refreshFinalStandings();
  });
  assert.equal(await specialRows.count(),8);
  // Reproduce the reported issue: every competitor tied, but the row cap
  // is five. All 8 tied candidates must be listed with an explicit cutoff warning.
  await page.evaluate(()=>{
    getCurrentTournament().specialPrizeConfig.places=5;
    renderSpecialPrizeSettings();
    generateSpecialPrizes();
  });
  assert.equal(await specialRows.count(),8);
  assert.match(await page.locator('#specialPrizeResults').textContent(),/8 candidates tied for 5 remaining places/);
  assert.match(await page.locator('#specialPrizeResults').textContent(),/All 8 candidates are listed below/);
  await page.evaluate(()=>{
    getCurrentTournament().specialPrizeConfig.places=1;
    renderSpecialPrizeSettings();
    generateSpecialPrizes();
  });
  assert.equal(await specialRows.count(),8);
  const prizesPdf=page.locator('#standings button[onclick*="printSpecialPrizesPdf"]');
  await prizesPdf.click();
  await dialog.waitFor();
  assert.equal(await preview.locator('tbody tr').count(),8);
  assert.deepEqual(await preview.locator('tbody .cp-pdf-sno').allTextContents(),Array(8).fill('1='));
  assert.match(await preview.locator('.cp-pdf-prize-note').textContent(),/Unresolved tie at prize cutoff \(0\.5 pts\)/);
  assert.equal(await dialog.getByRole('button',{name:'Print / Save PDF'}).isEnabled(),true);
  await verifyPrint('special-prizes-tied.pdf', /Sofia Open - Special prizes/,{singlePage:true});
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  const prizesTxt=page.locator('#standings button[onclick*="printSpecialPrizesTxt"]');
  await prizesTxt.click();
  await dialog.waitFor();
  const prizeText=await txtPreview.textContent();
  assert.match(prizeText,/Unresolved tie at prize cutoff \(0\.5 pts\)/);
  assert.equal((prizeText.match(/^1=\. /gm)||[]).length,8);
  const [prizeDownload]=await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button',{name:'Export TXT',exact:true}).click()
  ]);
  assert.equal(prizeDownload.suggestedFilename(),'Sofia Open_Special_Prizes.txt');
  assert.equal(await readFile(await prizeDownload.path(),'utf8'),'\uFEFF'+prizeText);
  await dialog.waitFor({state:'detached'});
  // Four players play three distinct rounds. The hand-calculated totals are
  // 3, 2, 1, 0, with no tie at the prize cutoff. Exercise the real change
  // handler, not just direct config mutation.
  const expectedPrizeRows=await page.evaluate(()=>{
    const t=getCurrentTournament();
    t.players=t.players.slice(0,4).map((p,i)=>({...p,name:'Prize Test '+(i+1),gender:'F',birth:'2010'}));
    const keys=t.players.map((p,i)=>playerKey(p,i));
    t.settings.rounds='3';
    t.regulations.tieBreaks=[];
    t.pairings.liveBoards=Object.fromEntries([
      [[0,1],[2,3]], [[0,2],[1,3]], [[0,3],[1,2]]
    ].map((round,i)=>[i+1,round.map(([a,b],j)=>({
      board:j+1,whiteKey:keys[a],blackKey:keys[b],result:'1 - 0'
    }))]));
    t.specialPrizeConfig={places:3,ages:[],female:true,ratingRanges:[
      {enabled:false,name:'Rating Test',from:'0',to:'3000'}
    ]};
    refreshEverything();
    renderSpecialPrizeSettings();
    generateSpecialPrizes();
    return ['Prize Test 1','Prize Test 2','Prize Test 3','Prize Test 4'];
  });
  const prizeLimit=page.locator('#specialPrizePlaces');
  const setPrizeLimit=async raw=>prizeLimit.evaluate((input,value)=>{
    input.value=value;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  },raw);
  const assertPrizeRows=async (limit, count)=>{
    assert.equal(await prizeLimit.inputValue(),String(limit));
    assert.equal(await page.evaluate(()=>getSpecialPrizeConfig().places),limit);
    assert.equal(await specialRows.count(),count);
    assert.deepEqual(await specialRows.locator('.final-place').allTextContents(),
      Array.from({length:count},(_,i)=>String(i+1)));
    assert.deepEqual(await specialRows.locator('td:nth-child(3)').allTextContents(),
      expectedPrizeRows.slice(0,count));
    assert.deepEqual(await specialRows.locator('.final-points').allTextContents(),
      ['3.0','2.0','1.0','0.0'].slice(0,count));
    assert.doesNotMatch(await page.locator('#specialPrizeResults').textContent(),/undefined|NaN|Unresolved tie at prize cutoff/);
  };
  for(const [raw,limit,count] of [
    ['1',1,1],['2',2,2],['3',3,3],['4',4,4],['20',20,4],
    ['21',20,4],['0',1,1],['-2',1,1],['2.9',2,2],['',3,3],['2',2,2]
  ]){
    await setPrizeLimit(raw);
    await assertPrizeRows(limit,count);
  }
  // Type a value, simulate a standings refresh while editing, then Generate.
  const configurePrizes=page.locator('#standings').getByRole('button',{name:'Configure ▾',exact:true});
  if (!(await prizeLimit.isVisible())) await configurePrizes.click();
  await prizeLimit.waitFor({state:'visible'});
  await prizeLimit.fill('4');
  await page.evaluate(()=>renderSpecialPrizeSettings());
  assert.equal(await prizeLimit.inputValue(),'4','A standings refresh must not overwrite the focused input');
  await page.locator('#standings button[onclick="generateSpecialPrizes()"]').click();
  await assertPrizeRows(4,4);
  await prizeLimit.fill('2');
  await page.locator('#standings button[onclick="generateSpecialPrizes()"]').click();
  await assertPrizeRows(2,2);
  // Enable a second category via its UI and verify that the limit applies
  // independently to each category, not across the whole report.
  await page.locator('[data-prize-range="0"]').evaluate(input=>{
    input.checked=true;input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.equal(await specialRows.count(),4);
  assert.deepEqual(await specialRows.locator('.final-place').allTextContents(),['1','2','1','2']);
  assert.deepEqual(await specialRows.locator('.final-points').allTextContents(),['3.0','2.0','3.0','2.0']);
  await prizesPdf.click();
  await dialog.waitFor();
  assert.equal(await preview.locator('tbody tr').count(),4);
  assert.deepEqual(await preview.locator('tbody .cp-pdf-sno').allTextContents(),['1','2','1','2']);
  assert.deepEqual(await preview.locator('tbody .cp-pdf-result').allTextContents(),['3.0','2.0','3.0','2.0']);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await prizesTxt.click();
  await dialog.waitFor();
  const limitedText=await txtPreview.textContent();
  assert.equal((limitedText.match(/^1\. Prize Test 1 .*3\.0 pts/gm)||[]).length,2);
  assert.equal((limitedText.match(/^2\. Prize Test 2 .*2\.0 pts/gm)||[]).length,2);
  assert.doesNotMatch(limitedText,/Prize Test [34]|undefined|NaN/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  // Imported/saved settings are normalized on render too.
  await page.evaluate(()=>{
    getSpecialPrizeConfig().places=99;
    refreshEverything();renderSpecialPrizeSettings();
  });
  assert.equal(await prizeLimit.inputValue(),'20');
  assert.equal(await specialRows.count(),8);
  console.log('Special prize limit, live settings changes, exact scores, category independence and export parity passed.');
  // All remaining legacy document routes must share preview, print and restore.
  await page.evaluate(()=>{
    const t=getCurrentTournament();
    t.settings.generalNotes='TEST GENERAL NOTE ' + 'Long website '.repeat(30);
    t.regulations.additional='TEST REGULATION NOTE\n'+'Long condition '.repeat(40);
    t.schedule.notes='TEST SCHEDULE NOTE';
    t.schedule.rows=[{event:'Round 1',dateTime:'2026-11-24T10:00',description:'TEST ROUND'}];
    refreshEverything();
  });
  for (const [kind,label,note] of [
    ['general','General','TEST GENERAL NOTE'],
    ['program','Tournament schedule','TEST SCHEDULE NOTE'],
    ['regulations','Regulations','TEST REGULATION NOTE']
  ]) {
    await page.evaluate(kind=>window.printReport(kind),kind);
    await dialog.waitFor();
    assert.match(await dialog.locator('.cp-legacy-print-document').textContent(),new RegExp(note));
    assert.equal(await dialog.locator('.cp-legacy-print-document .print-footer').count(),0,'Legacy report must not include branding footer');
    assert.doesNotMatch(await dialog.locator('.cp-legacy-print-document').textContent(),/Tournament Manager & Publisher/);
    assert.equal(await dialog.getByLabel('Orientation',{exact:true}).isVisible(),true);
    await dialog.getByLabel('Orientation',{exact:true}).selectOption('landscape');
    await dialog.getByLabel('Text size',{exact:true}).selectOption('compact');
    await verifyPrint(kind+'-landscape.pdf',new RegExp('Sofia Open - '+label),{report:'.cp-legacy-print-document',orientation:'landscape',singlePage:true});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
  }
  for(const [fn,label] of [['exportGeneralTxt','General'],['exportParticipantsTxt','Participants'],['exportScheduleTxt','Tournament schedule'],['exportRegulationsTxt','Regulations']]){
    await page.evaluate(fn=>window[fn](),fn);
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('heading',{name:label,exact:true}).count(),1);
    const original=await txtPreview.textContent();
    assert.ok(original.length>0);
    await dialog.getByLabel('Orientation',{exact:true}).selectOption('landscape');
    assert.equal(await txtPreview.textContent(),original);
    await page.evaluate(capturePrint);
    await dialog.getByRole('button',{name:'Print TXT',exact:true}).click();
    assert.equal(await printRoot.locator('.final-txt-pre').textContent(),original.replace(/\r\n/g,'\n'));
    await page.emulateMedia({media:'print'});
    const bytes=await page.pdf({preferCSSPageSize:true});
    for(const [,w,h] of bytes.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g))assert.ok(Number(w)>Number(h));
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>{window.dispatchEvent(new Event('afterprint'));delete document.body.dataset.printRequested;});
    assert.equal(await page.locator('#cpActivePrintPage').count(),0);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
  }
  await page.evaluate(()=>window.printTextReport('TEST WIDE '+ 'X'.repeat(500),'General'));
  await dialog.waitFor();
  assert.equal(await txtPreview.evaluate(e=>e.classList.contains('cp-txt-wrap')),true);
  assert.match(await txtPreview.textContent(),/X{500}/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});

  // Verify Safari/WebKit fallback (popup blocked), re-entrancy guard, error UI, and telemetry
  await page.locator('#tabStandings').click();
  await standingsPdfButton.click();
  await dialog.waitFor();

  // Verify ergonomic footer layout, zero horizontal scrollbar, hidden error banner, and static preview headers
  // across desktop (1440x900) and compact laptop/tablet (1024x700) viewports.
  for (const vp of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }]) {
    await page.setViewportSize(vp);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layoutMetrics = await page.evaluate(() => {
      const dlg = document.getElementById('cpPdfDialog');
      const err = dlg.querySelector('[data-export-error]');
      const printBtn = dlg.querySelector('[data-print]');
      const hint = dlg.querySelector('.cp-pdf-dialog-foot p');
      const th = dlg.querySelector('.cp-pdf-paper th');
      const dlgRect = dlg.getBoundingClientRect();
      const btnRect = printBtn.getBoundingClientRect();
      const hintRect = hint.getBoundingClientRect();
      return {
        noHorizontalOverflow: dlg.scrollWidth === dlg.clientWidth,
        scrollWidth: dlg.scrollWidth,
        clientWidth: dlg.clientWidth,
        errorHiddenDisplay: err.hidden && getComputedStyle(err).display === 'none',
        printBtnInsideDialog:
          btnRect.x >= dlgRect.x - 1 &&
          btnRect.x + btnRect.width <= dlgRect.x + dlgRect.width + 1 &&
          btnRect.y >= dlgRect.y - 1 &&
          btnRect.y + btnRect.height <= dlgRect.y + dlgRect.height + 1,
        printBtnInsideViewport:
          btnRect.x >= 0 &&
          btnRect.x + btnRect.width <= window.innerWidth + 1 &&
          btnRect.y >= 0 &&
          btnRect.y + btnRect.height <= window.innerHeight + 1,
        hintWidthOk: hintRect.width >= 160,
        thStatic: th ? getComputedStyle(th).position === 'static' : true,
      };
    });
    assert.equal(layoutMetrics.noHorizontalOverflow, true, `Dialog must have no horizontal scrollbar at ${vp.width}x${vp.height}: ${layoutMetrics.scrollWidth} vs ${layoutMetrics.clientWidth}`);
    assert.equal(layoutMetrics.errorHiddenDisplay, true, `Hidden error banner must have display:none at ${vp.width}x${vp.height}`);
    assert.equal(layoutMetrics.printBtnInsideDialog, true, `Print / Save PDF button must fit inside dialog at ${vp.width}x${vp.height}`);
    assert.equal(layoutMetrics.printBtnInsideViewport, true, `Print / Save PDF button must fit inside viewport at ${vp.width}x${vp.height}`);
    assert.equal(layoutMetrics.hintWidthOk, true, `Footer hint must not be squeezed vertically at ${vp.width}x${vp.height}`);
    assert.equal(layoutMetrics.thStatic, true, `Preview table <th> must be position:static (not sticky) at ${vp.width}x${vp.height}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const safariInlineCheck = await page.evaluate(async () => {
    const origOpen = window.open;
    const origPrint = window.print;
    const origForce = window.__cpForceSafariPrintMode;
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    let openCalls = 0;
    let printCalls = 0;
    let dialogWasClosedDuringPrint = false;
    let savedHtmlBlob = null;
    let revokedImmediately = false;
    window.__cpForceSafariPrintMode = true;
    window.__cpExportTelemetry = [];
    window.open = () => { openCalls++; return null; };
    URL.createObjectURL = blob => { savedHtmlBlob = blob; return origCreateUrl.call(URL, blob); };
    URL.revokeObjectURL = () => { revokedImmediately = true; };
    const dlg = document.getElementById('cpPdfDialog');
    const printBtn = dlg.querySelector('[data-print]');
    const saveHtmlBtn = dlg.querySelector('[data-export-html]');

    // Test Save HTML standalone export while dialog is open
    const saveHtmlPresent = Boolean(saveHtmlBtn);
    saveHtmlBtn.click();
    const savedHtmlText = savedHtmlBlob ? await savedHtmlBlob.text() : '';
    const savedHtmlValid = /<!doctype html>/i.test(savedHtmlText) && /@media print/.test(savedHtmlText) && /cp-standalone-toolbar/.test(savedHtmlText) && !revokedImmediately;

    // Test native Cmd+P (beforeprint) populates #screenPrintReport while dialog is open
    const printRootEl = document.getElementById('screenPrintReport');
    window.dispatchEvent(new Event('beforeprint'));
    const nativeBeforePrintPopulated = Boolean(printRootEl && printRootEl.innerHTML.length > 0 && document.body.classList.contains('cp-printing-active'));
    window.dispatchEvent(new Event('afterprint'));
    const nativeAfterPrintCleaned = Boolean(printRootEl && !document.body.classList.contains('cp-printing-active'));

    // Test explicit Safari inline print path (must NOT open auto-closing popup)
    window.print = () => {
      printCalls++;
      dialogWasClosedDuringPrint = dlg ? !dlg.open : false;
    };
    printBtn.click();
    const disabledWhilePrinting = printBtn.disabled;
    const noPopupOpened = openCalls === 0;
    printBtn.click(); // blocked by disabled state
    printBtn.disabled = false;
    printBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    printBtn.disabled = true;
    const callsAfterDouble = printCalls;
    await new Promise(resolve => setTimeout(resolve, 200));
    const stayedClosedBeforeAfterprint = dlg ? !dlg.open : false;
    window.dispatchEvent(new Event('afterprint'));
    const reopenedAfterPrint = dlg ? dlg.open : false;
    const reenabledAfterPrint = !printBtn.disabled;
    const hasBlockedTelemetry = window.__cpExportTelemetry.some(e => e.status === 'blocked-reentrant');
    const hasSafariInlineTelemetry = window.__cpExportTelemetry.some(e => e.mode === 'safari-inline-print' && e.status === 'completed');

    // Also test explicit print error UI + recovery guidance + telemetry
    window.print = () => { throw new Error('Simulated Safari print failure'); };
    printBtn.click();
    const errorBox = dlg.querySelector('[data-export-error]');
    const errorShown = Boolean(errorBox && !errorBox.hidden && /Simulated Safari print failure/.test(errorBox.textContent) && /Save HTML/.test(errorBox.textContent));
    const dlgRectErr = dlg.getBoundingClientRect();
    const btnRectErr = printBtn.getBoundingClientRect();
    const noOverflowWithError = dlg.scrollWidth === dlg.clientWidth;
    const printBtnInDialogWithError =
      btnRectErr.x >= dlgRectErr.x - 1 &&
      btnRectErr.x + btnRectErr.width <= dlgRectErr.x + dlgRectErr.width + 1;
    const hasErrorTelemetry = window.__cpExportTelemetry.some(e => e.status === 'error');
    const reenabledAfterError = !printBtn.disabled;

    window.open = origOpen;
    window.print = origPrint;
    window.__cpForceSafariPrintMode = origForce;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
    return {
      saveHtmlPresent,
      savedHtmlValid,
      nativeBeforePrintPopulated,
      nativeAfterPrintCleaned,
      dialogWasClosedDuringPrint,
      noPopupOpened,
      disabledWhilePrinting,
      callsAfterDouble,
      stayedClosedBeforeAfterprint,
      reopenedAfterPrint,
      reenabledAfterPrint,
      hasBlockedTelemetry,
      hasSafariInlineTelemetry,
      errorShown,
      noOverflowWithError,
      printBtnInDialogWithError,
      hasErrorTelemetry,
      reenabledAfterError,
    };
  });
  assert.deepEqual(safariInlineCheck, {
    saveHtmlPresent: true,
    savedHtmlValid: true,
    nativeBeforePrintPopulated: true,
    nativeAfterPrintCleaned: true,
    dialogWasClosedDuringPrint: true,
    noPopupOpened: true,
    disabledWhilePrinting: true,
    callsAfterDouble: 1,
    stayedClosedBeforeAfterprint: true,
    reopenedAfterPrint: true,
    reenabledAfterPrint: true,
    hasBlockedTelemetry: true,
    hasSafariInlineTelemetry: true,
    errorShown: true,
    noOverflowWithError: true,
    printBtnInDialogWithError: true,
    hasErrorTelemetry: true,
    reenabledAfterError: true,
  }, 'Safari inline print, Save HTML, native beforeprint, re-entrancy guard, error recovery UI, and telemetry must all work cleanly');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  // Karlovo-style youth prizes. The youngest player leads all three
  // categories only when the organizer opts in. Each keeps its own limit.
  await page.evaluate(() => {
    const t = getCurrentTournament();
    t.players.forEach((p,i) => { p.birth = ['2012','2010','2008','2007'][i]; });
    t.specialPrizeConfig = { ages:['U14','U16','U18'], places:2, ratingRanges:[] };
    renderSpecialPrizeSettings();
    generateSpecialPrizes();
  });
  const higher = page.getByRole('checkbox', {name:'Allow younger players to compete in higher age groups', exact:true});
  assert.equal(await higher.count(), 1);
  assert.equal(await higher.isChecked(), false);
  const prizeNames = () => specialRows.locator('td:nth-child(3)').allTextContents();
  const exclusive = expectedPrizeRows.slice(0,3);
  const inclusive = [exclusive[0], ...exclusive.slice(0,2), ...exclusive.slice(0,2)];
  assert.deepEqual(await prizeNames(), exclusive);
  await page.setViewportSize({width:390,height:844});
  await higher.check();
  assert.deepEqual(await prizeNames(), inclusive);
  assert.deepEqual(await specialRows.locator('.final-place').allTextContents(), ['1','1','2','1','2']);
  assert.deepEqual(await page.evaluate(() => {
    const st = calculateFinalStandings();
    return st.players.map(cpStandingsAgeCategoryLookup());
  }), ['U14','U16','U18','-']);
  await page.setViewportSize({width:1440,height:900});
  await prizesPdf.click();
  await dialog.waitFor();
  assert.deepEqual(await preview.locator('.cp-pdf-prize-group h2').allTextContents(),
    ['U14 (birth years 2012–2026)','U16 (birth years 2010–2026)','U18 (birth years 2008–2026)']);
  assert.deepEqual(await preview.locator('tbody .cp-pdf-name').allTextContents(), inclusive);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await prizesTxt.click();
  await dialog.waitFor();
  const youthText = await txtPreview.textContent();
  assert.match(youthText, /U18 \(birth years 2008–2026\)/);
  assert.deepEqual([...youthText.matchAll(/^\d+\. (Prize Test \d+) /gm)].map(m=>m[1]), inclusive);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => writePersistentState(false,true)), true);
  await page.reload();
  await page.waitForFunction(() => window.getCurrentTournament?.()?.players?.length === 4);
  await page.locator('#tabStandings').click();
  if (!(await prizeLimit.isVisible())) await configurePrizes.click();
  assert.equal(await higher.isChecked(), true);
  assert.deepEqual(await prizeNames(), inclusive);
  await higher.uncheck();
  assert.deepEqual(await prizeNames(), exclusive);
  console.log('Higher youth groups, individual limits, age labels, PDF/TXT and reload passed.');
  assert.deepEqual(errors, []);
  console.log('Shared Starting List, Pairings and Standings export dialogs passed. Pairings and Standings TXT preview, download and print matched. PDF printing and mobile controls passed.');
} finally {
  await browser.close();
}
