import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function exerciseArbiter(page) {
  const panel = page.locator('.arb-panel');
  const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 12000 });
  const roster = () => page.evaluate(() => getCurrentTournament().players);
  page.on('pageerror', (e) => console.error(e.message));
  page.on('dialog', (d) => d.accept());
  try {
    await click('Tournament presets');
    await panel.getByLabel('Tournament preset', { exact: true }).selectOption('2', { timeout: 12000 });
    await click('Apply preset');
    console.log('Applying preset');
    await page.waitForFunction(() => getCurrentTournament().settings.timeControl === '15+5', null, {
      timeout: 12000,
    });
    await click('Tournament presets');
    await panel.getByLabel('Name', { exact: true }).fill('Weekend');
    await click('Save as new');
    await click('Set default');
    const download = page.waitForEvent('download');
    await click('Export JSON');
    const transfer = await readFile(await (await download).path());
    const exported = JSON.parse(transfer);
    assert.equal(exported.name, 'Weekend');
    assert.ok(!('players' in exported.value));
    await click('Duplicate');
    await panel.getByLabel('Name', { exact: true }).fill('Friday');
    await click('Rename');
    assert.equal(await panel.locator('option:checked').first().textContent(), 'Friday');
    await click('Delete');
    assert.equal(await panel.locator('option').filter({ hasText: 'Friday' }).count(), 0);
    console.log('Saved preset');
    await click('Close');
    await page.locator('#tabRegistration').click();
    await click('Spreadsheet');
    const upload = panel.locator('input[type=file]').first();
    const bytes = await page.evaluate(async () => {
      const { utils, write } = await import('./xlsx.mjs');
      const wb = utils.book_new();
      utils.book_append_sheet(wb, utils.aoa_to_sheet([['Notes']]), 'Cover');
      const ws = utils.aoa_to_sheet([
        ['Event'],
        ['Name', 'FIDE ID', 'Rapid', 'Birth', 'National ID'],
        ['İpek Жана', '12345', 1720, new Date(2001, 2, 4), 9],
        [],
        ['Βήτα', '', '', '', ''],
        ['Invalid', '', '8000'],
      ]);
      ws.E3.z = '00000';
      utils.book_append_sheet(wb, ws, 'Players');
      return [...new Uint8Array(write(wb, { type: 'array', bookType: 'xlsx' }))];
    });
    await upload.setInputFiles({
      name: 'roster.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    });
    await panel.getByLabel('Worksheet').selectOption('1', { timeout: 12000 });
    await panel.getByText('İpek Жана', { exact: false }).first().waitFor({ timeout: 12000 });
    await panel.getByText('Saved column mappings').click();
    await panel.locator('details').getByLabel('Name', { exact: true }).fill('Signups');
    await click('Save as new');
    await click('Validate and preview');
    await panel.getByText(/2 new.*1 rejected/).waitFor({ timeout: 12000 });
    await click('Close');
    assert.equal((await roster()).length, 0);
    await click('Spreadsheet');
    await upload.setInputFiles({
      name: 'roster.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    });
    await panel.getByLabel('Worksheet').selectOption('1');
    await panel.getByText('İpek Жана', { exact: false }).first().waitFor();
    await panel.getByLabel('Rapid', { exact: true }).selectOption('');
    await panel.getByText('Saved column mappings').click();
    await panel.getByLabel('Column mapping', { exact: true }).selectOption('0');
    assert.equal(await panel.getByLabel('Rapid', { exact: true }).inputValue(), 'rapid');
    await click('Validate and preview');
    await click('Confirm import');
    await page.locator('#appMessageOk').click({ timeout: 12000 });
    const players = await roster();
    assert.equal(players.length, 2);
    assert.equal(players[0].rating, 1720);
    assert.equal(players[0].nationalId, '00009');
    assert.equal(players[0].birth, '2001/03/04');
    await click('Undo import');
    await page.waitForFunction(() => getCurrentTournament().players.length === 0, null, { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector('#importInfo').textContent === 'Import undone');
    console.log('Preset, XLSX, cancellation, confirmation and undo passed');
    if (process.env.CP_ARBITER_FAILURE) {
      await click('Spreadsheet');
      await panel.getByLabel('Paste spreadsheet').fill('Name\tFIDE ID\nRollback\t12345');
      await click('Read pasted rows');
      await click('Validate and preview');
      // Fail both post-mutation writes while retaining a valid preflight checkpoint.
      await page.evaluate(() => {
        const original = window.writePersistentState;
        window.writePersistentState = function (...args) {
          if (getCurrentTournament().players.some((p) => p.name === 'Rollback'))
            return Promise.resolve(false);
          return original(...args);
        };
      });
      await click('Confirm import');
      await page.locator('#appMessageText').filter({ hasText: 'restored automatically' }).waitFor();
      assert.equal((await roster()).length, 0);
      await page.locator('#appMessageOk').click();
      await page.reload();
      await page.waitForFunction(() => window.getCurrentTournament?.()?.players?.length === 0);
      await page.locator('#tabMain').click();
      await click('Tournament presets');
      assert.match(await panel.locator('option:checked').first().textContent(), /Weekend/);
      await click('Close');
      console.log('Rollback and preset persistence after reload passed');
    }
    return transfer;
  } catch (error) {
    console.error(
      await page.evaluate(() => document.querySelector('.arb-panel')?.outerHTML.slice(0, 320)),
      await panel.innerText().catch(() => ''),
      await page
        .locator('body')
        .innerText()
        .then((s) => s.slice(-600)),
    );
    throw error;
  }
}

export async function simulate(page) {
  const imported = await page.evaluate(async () => {
    const { utils, write } = await import('./xlsx.mjs');
    const book = utils.book_new();
    const rows = Array.from({ length: 20 }, (_, i) => [
      'Player ' + String(i + 1).padStart(2, '0'),
      90000001 + i,
      2100 - i * 10,
      i < 3 ? 'BUL' : 'GRE',
      '1990',
    ]);
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet([['Name', 'FIDE ID', 'Rapid', 'Fed', 'Birth'], ...rows]),
      'Players',
    );
    return [...new Uint8Array(write(book, { type: 'array', bookType: 'xlsx' }))];
  });
  await page.locator('#tabRegistration').click();
  await page.locator('#tournamentImportFile').setInputFiles({
    name: 'players.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(imported),
  });
  const modal = page.locator('.arb-panel');
  await modal.getByText('Validate and preview').click();
  await modal.getByText('Confirm import').click();
  await page.locator('#appMessageOk').click();
  page.on('console', (m) => {
    if (m.text().startsWith('SIM')) console.log(m.text());
  });
  await page.evaluate(() => {
    fideMainDb.set('90000001', {
      name: 'Fixture name',
      fideId: '90000001',
      std: 2200,
      rapid: 2250,
      blitz: 2150,
      fed: 'BUL',
    });
  });
  await page.getByRole('button', { name: 'Spreadsheet', exact: true }).click();
  await modal
    .getByLabel('Paste spreadsheet')
    .fill('FIDE ID\tName\tRapid\tClub\n90000001\tReplacement\t2300\tLocal');
  await modal.getByText('Read pasted rows').click();
  await modal.getByText('Validate and preview').click();
  await modal.getByLabel('Find', { exact: true }).fill('90000001');
  await modal.getByText('Use Event rating 2250').waitFor();
  await modal.getByText('Club — → Local').locator('input').check();
  await modal.getByText('Confirm import').click();
  await page.locator('#appMessageOk').click();
  const changed = await page.evaluate(() => getCurrentTournament().players[0]);
  assert.equal(changed.club, 'Local');
  assert.equal(changed.name, 'Player 01');
  assert.equal(changed.rating, 2100);
  const result = await page.evaluate(async () => {
    const t = getCurrentTournament();
    if (t.players.length !== 20) throw Error('Import failed');
    Object.assign(t.settings, {
      rounds: '3',
      lastSwissRounds: '3',
      city: 'Sofia',
      chiefArbiter: 'Fixture',
      startDate: '2026-11-19T09:00',
      endDate: '2026-11-19T18:00',
    });
    t.schedule.rows = ['09:00', '12:00', '15:00'].map((time, i) => ({
      event: 'Round ' + (i + 1),
      dateTime: '2026-11-19T' + time,
    }));
    refreshEverything();
    saveAll();
    const tick = () => new Promise((r) => setTimeout(r, 150));
    const messages = setInterval(() => {
      if (document.querySelector('#appMessageModal').style.display === 'flex') {
        console.log('SIM ' + document.querySelector('#appMessageText').innerText.slice(0, 160));
        document.querySelector('#appMessageOk').click();
      }
      if (document.querySelector('#firstRoundColorModal').style.display === 'flex')
        resolveFirstRoundColorChoice('w');
    }, 100);
    try {
      await resortStartingList();
      showTab('pairings', document.getElementById('tabPairings'));
      const boards = t.pairings.liveBoards;
      const key = playerKey(t.players[19], 19);
      for (let r = 1; r <= 3; r++) {
        if (r === 2) {
          await cpFlushPersistence();
          configurePlayerExclusion(key);
          document.querySelector('#excludeRoundChecks input[value="2"]').checked = true;
          await saveExcludeRoundsModal();
          if (!isPlayerExcludedForRound(key, 2)) throw Error('Exclusion not saved');
        }
        console.log('SIM draw ' + r);
        await generatePairingWithGacrux();
        await tick();
        if (!boards[r]?.length) throw Error('No round ' + r);
        if (
          r > 1 &&
          boards[r].some((b) => b.whiteKey && b.blackKey && [b.whiteKey, b.blackKey].includes(key)) !==
            (r === 3)
        )
          throw Error(
            'Incorrect exclusion ' +
              JSON.stringify([key, boards[r].filter((b) => [b.whiteKey, b.blackKey].includes(key))]),
          );
        if (r === 2) {
          const frozen = JSON.stringify(boards[2]);
          const event = cpCorrections.apply(t, {
            gameId: cpCorrections.key(1, boards[1][0]), round: 1, corrected: '0 - 1',
            stage: 'during', decision: 'official', reviewed: true,
            reason: 'Score sheet verified before round two ended', arbiter: 'Fixture',
          });
          if (event.scope !== 'official' || t.pairings.corrections.history.length !== 1)
            throw Error('Missing correction audit');
          saveData();
          await cpFlushPersistence();
          if (boards[1][0].result !== '0 - 1' || JSON.stringify(boards[2]) !== frozen)
            throw Error('Correction failed');
        }
        if (r === 3) {
          selectLivePairingBoard(0);
          const { whiteKey, blackKey } = boards[r][0];
          await swapSelectedBoardColors();
          if (boards[r][0].whiteKey !== blackKey || boards[r][0].blackKey !== whiteKey)
            throw Error('Colour swap failed');
          await swapSelectedBoardColors();
          if (boards[r][0].whiteKey !== whiteKey) throw Error('Colour restoration failed');
        }
        for (const [i, b] of boards[r].entries()) {
          if (!b.whiteKey || !b.blackKey) continue;
          selectLivePairingBoard(i);
          await applyResultToSelectedBoard(i % 2 ? '½ - ½' : '1 - 0', false);
        }
        await tick();
        if (!isPairingRoundComplete(r)) throw Error('Incomplete round ' + r);
      }
      const text = buildFinalStandingsText();
      const trf = buildTRF26();
      if (!buildPrintReport('standings').includes('Player 01'))
        throw Error('Print report missing participant');
      const config = getSpecialPrizeConfig();
      config.ratingRanges = [{ enabled: true, name: 'U2000', from: '', to: '1999' }];
      renderSpecialPrizeSettings();
      const group = calculateSpecialPrizeGroups().groups.find(g => g.name === 'U2000');
      if (group.players.length < 3 || group.players.some(p => p.rating >= 2000 || p.specialPrizePlace > 3))
        throw Error('Prize group mismatch ' + JSON.stringify(group.players.map(p => [p.rating, p.specialPrizePlace])));
      if (group.players.length > 3 && (!group.cutoffTie || !group.note))
        throw Error('Missing cutoff tie warning');
      // Use two disjoint three-person categories for the export count assertion.
      config.ratingRanges = [{ enabled: true, name: 'U1940', from: '', to: '1939' }];
      renderSpecialPrizeSettings();
      return [
        calculateFinalStandings().completed,
        text.includes('Player'),
        trf.rounds,
        trf.text.split('\r\n').filter((l) => l.startsWith('001 ')).length,
      ];
    } finally {
      clearInterval(messages);
    }
  });
  assert.deepEqual(result, [3, true, 3, 20]);
  // Round completion can display its notice after the last result resolves.
  await page.addLocatorHandler(page.locator('#appMessageModal'), async () => {
    assert.match(await page.locator('#appMessageText').innerText(), /All results from the final Round 3 are entered/);
    await page.locator('#appMessageOk').click();
  }, { times: 1 });
  await page.locator('#tabStandings').click();
  const prizeButton = page.locator('#arbPrizeRules');
  if (!(await prizeButton.isVisible()))
    await page
      .locator('#standings .cp-ws-card-header')
      .filter({ hasText: 'Special Prizes' })
      .getByText(/Configure/)
      .click();
  await prizeButton.click();
  await modal.getByLabel('One special prize per player').check();
  await modal.getByLabel('Local classification').selectOption('fed');
  await modal.getByLabel('Exact value').fill('BUL');
  await modal.getByText('Add category').click();
  await modal.getByRole('button', { name: 'Move Federation · BUL up' }).click();
  await modal.getByText('Save allocation rules').click();
  await page.waitForFunction(() => getCurrentTournament().specialPrizeConfig.exclusive);
  const awards = await page.evaluate(() => {
    const groups = calculateSpecialPrizeGroups().groups;
    const text = buildSpecialPrizesText();
    return [
      groups.map((g) => g.name),
      new Set(groups.flatMap((g) => g.players.map((p) => p.key))).size,
      text.includes('Federation · BUL'),
    ];
  });
  assert.deepEqual(awards, [['Federation · BUL', 'U1940'], 6, true]);
  console.log('SIM passed special prize priority, local classification, unique winners and TXT output');
  await page.locator('#tabMain').click();
  await page.getByRole('button', { name: 'Tournament presets', exact: true }).click();
  await modal.getByText(/Protected event/).waitFor();
  assert.equal(await modal.getByText('Apply preset').count(), 0);
  await modal.getByText('Close', { exact: true }).click();
  await page.getByRole('button', { name: 'Spreadsheet reports' }).click();
  await modal.getByLabel('List', { exact: true }).selectOption('Standings');
  await modal.getByText('20 records', { exact: false }).waitFor();
  for (const format of ['Excel', 'CSV']) {
    const pending = page.waitForEvent('download');
    await modal.getByText('Download ' + format).click();
    const download = await pending;
    assert.ok(download.suggestedFilename().startsWith('Standings.'));
    assert.equal(await download.failure(), null);
  }
  const list = modal.getByLabel('List', { exact: true });
  await list.selectOption('Special prizes');
  await modal.getByText('6 records', { exact: false }).waitFor();
  await list.selectOption('Cross-table');
  assert.equal(await modal.locator('table tr').count(), 21);
  assert.equal(
    await modal
      .locator('th')
      .allTextContents()
      .then((h) => h.join(',')),
    'Row,Place,Starting number,Name,R1,R2,R3,Score',
  );
  await list.selectOption('Player card');
  await modal.getByLabel('Player', { exact: true }).selectOption({ index: 19 });
  assert.equal(await modal.locator('table tr').count(), 4);
  // Capture the real print document without opening an OS dialog in CI.
  const printable = await modal.evaluate((dialog) => {
    const body = dialog.querySelector('.arb-body');
    const append = body.append;
    let html = '';
    body.append = function (node) {
      append.call(this, node);
      if (node.tagName === 'IFRAME')
        node.contentWindow.print = () => {
          html = node.contentDocument.documentElement.outerHTML;
        };
    };
    try {
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Print / PDF').click();
    } finally {
      delete body.append;
    }
    return html;
  });
  assert.match(printable, /Player 20/);
  const proof = await page.context().browser().newPage();
  await proof.setContent(printable);
  assert.equal(await proof.locator('tbody tr').count(), 3);
  assert.ok((await proof.pdf({ preferCSSPageSize: true })).length > 1000);
  await proof.close();
  console.log('SIM passed cross-table, player card, PDF rendering and special prize export preview');
  console.log('SIM passed withdrawal, return, previous-round correction, standings, TRF26');
}

export async function verifyTransfer(page, buffer) {
  const panel = page.locator('.arb-panel');
  await page.getByRole('button', { name: 'Tournament presets', exact: true }).click();
  assert.equal(await panel.locator('option').filter({ hasText: 'Weekend' }).count(), 0);
  await panel
    .getByLabel('Import JSON')
    .setInputFiles({ name: 'tournament.json', mimeType: 'application/json', buffer });
  await panel.getByText('Apply preset').click();
  await page.waitForFunction(() => getCurrentTournament().settings.timeControl === '15+5');
  assert.equal(await page.evaluate(() => getCurrentTournament().players.length), 0);
  console.log('Preset transfer to isolated browser profile passed');
}

export async function scaleRegistration(page) {
  page.on('dialog', (d) => d.accept());
  page.setDefaultTimeout(120000);
  await page.locator('#tabRegistration').click();
  const panel = page.locator('.arb-panel');
  for (const count of [20, 100, 300, 500, 1000]) {
    const start = await page.evaluate(async (size) => {
      const { utils, write } = await import('./xlsx.mjs');
      const book = utils.book_new();
      const rows = Array.from({ length: size }, (_, i) => [
        'Иван ' + String(i).padStart(4, '0'),
        90000001 + i,
        1500 + i,
        'BUL',
        '1990',
      ]);
      utils.book_append_sheet(
        book,
        utils.aoa_to_sheet([['Name', 'FIDE ID', 'Rapid', 'Fed', 'Birth'], ...rows]),
        'Players',
      );
      const file = new File([write(book, { type: 'array', bookType: 'xlsx' })], 'entries.xlsx');
      const input = document.querySelector('#tournamentImportFile');
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      const start = performance.now();
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return start;
    }, count);
    await panel.getByText('Validate and preview').click();
    await panel.getByText(count + ' new · 0 updates · 0 skipped · 0 rejected', { exact: true }).waitFor();
    assert.equal(await panel.locator('.arb-scroll tr').count(), Math.min(40, count) + 1);
    const ready = await page.evaluate(() => performance.now());
    await panel.getByLabel('Order', { exact: true }).selectOption('Rating');
    await panel
      .locator('.arb-scroll tr')
      .nth(1)
      .getByText('Full name Иван ' + String(count - 1).padStart(4, '0'), { exact: true })
      .waitFor();
    await panel.getByLabel('Find', { exact: true }).fill('90000001');
    await panel.getByText('1–1 of 1', { exact: true }).waitFor();
    const filtered = await page.evaluate(() => performance.now());
    await panel.getByText('Confirm import').click();
    await page
      .locator('#appMessageText')
      .filter({ hasText: count + ' imported' })
      .waitFor();
    const committed = await page.evaluate(() => performance.now());
    assert.equal(await page.evaluate(() => getCurrentTournament().players.length), count);
    assert.equal(await page.locator('#registeredBody tr').count(), count);
    assert.equal(await page.evaluate(() => Object.keys(getCurrentTournament().pairings.standingsLots || {}).length), 0);
    await page.locator('#appMessageOk').click();
    await page.getByRole('button', { name: 'Undo import' }).click();
    await page.waitForFunction(
      () =>
        getCurrentTournament().players.length === 0 &&
        document.querySelector('#importInfo').textContent === 'Import undone',
    );
    const undone = await page.evaluate(() => performance.now());
    console.log(
      'SCALE rows, preview, sort+search, commit, undo (ms)',
      count,
      ...[ready - start, filtered - ready, committed - filtered, undone - committed].map(Math.round),
    );
  }
}
