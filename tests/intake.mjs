import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';

function assistantCall(url, version, name, args) {
  const lines = [
    {
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name, arguments: args } },
  ];
  const proc = spawnSync(
    'python3',
    ['-m', 'services.project.mcp', '--port', new URL(url).port, '--project-version', version],
    {
      input: lines.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n',
      encoding: 'utf8',
    }
  );
  assert.equal(proc.status, 0, proc.stderr);
  const [init, res] = proc.stdout
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(res.result.isError, false, proc.stdout);
  return res.result.structuredContent;
}
import { readFile, mkdir } from 'node:fs/promises';

export async function checkIntake(page, browser, url) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 1400, height: 1024 });
  await page.getByRole('link', { name: 'Project intake' }).click();
  await page.getByText('Geometry checked').waitFor();
  const sign = page.getByRole('checkbox');
  await page.waitForFunction(() => document.querySelector('[type=checkbox]:enabled'));
  const screenshot = async (name) => {
    if (process.env.INTAKE_PREVIEW) {
      await mkdir('test-results', { recursive: true });
      await page.screenshot({ path: 'test-results/' + name + '.png', fullPage: true });
    }
  };
  await screenshot('intake');
  await button('Placements').click();
  await page.getByLabel('Camera shot').selectOption('1');
  await button('Output crop').click();
  await page.getByLabel('Inspect placement').selectOption('Aster/N');
  await page.getByRole('heading', { name: 'Single placement' }).waitFor();
  await screenshot('placement');
  for (const width of [960, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      'Intake overflow at ' + width
    );
  }
  await page.setViewportSize({ width: 1400, height: 1024 });
  await page
    .getByLabel('Import files')
    .setInputFiles(
      ['manifest.json', 'agreements.csv', 'formula.glb', 'art_a.png', 'art_p.png', 'art_v.png'].map(
        (file) => 'fixtures/intake/' + file
      )
    );
  await page.getByText('Unsaved changes', { exact: false }).waitFor();
  await button('Agreements').click();
  await button('Edit agreements').click();
  const editor = page.getByLabel('Agreements editor');
  const source = await editor.inputValue();
  await editor.fill(source.replace('Aster,art_a,3,L|N,L,,5,', 'Aster,art_a,3,L|N,L,,5,Premium placement'));
  assert.ok(await button('Save version').isDisabled());
  await button('Check inputs').click();
  await page.getByText('Resolve the quoted terms before signing off.').waitFor();
  assert.ok(await sign.isDisabled());
  await page.getByPlaceholder('Record the agreed interpretation').fill('L or N at the approved size');
  await page.getByLabel('Reviewer').fill('Fixture reviewer');
  await sign.check();
  await button('Save version').click();
  await page.getByText('Saved locally by Fixture reviewer', { exact: false }).waitFor();
  await page.getByLabel('Feasible layouts').selectOption('1');
  await page.getByRole('heading', { name: 'Alternative 1' }).waitFor();
  await screenshot('alternative');
  await button('Frame evidence').click();
  await button('Measure frames').click();
  await page.getByText('Keep the baseline').waitFor({ timeout: 90000 });
  await page.getByLabel('Comparison layout').selectOption('1');
  await page.getByLabel('Evidence shot').selectOption('1');
  await page.getByText(/Excluded from recommendation.*Pico loses 40/).waitFor();
  const imagesReady = () =>
    page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('.ev-duo img')).filter(
          (img) => img.complete && img.naturalWidth > 0
        ).length === 2
    );
  await imagesReady();
  await screenshot('evidence');
  const comparison = page.waitForResponse(
    (res) => res.url() === url + '/api/assistant' && res.request().postDataJSON().name === 'compare_layouts'
  );
  await page.locator('.review-toggle').click();
  const compared = await comparison;
  const { version, name, arguments: args } = compared.request().postDataJSON();
  const result = assistantCall(url, version, name, args);
  assert.deepEqual(result, await compared.json());
  assert.equal(result.team_delta, 6.67);
  assert.equal(result.excluded, true);
  assert.deepEqual(result.changes.Aster.vertical.gain, ['approach']);
  const inspect = assistantCall(url, version, 'inspect_frame', {
    comparison_id: result.comparison_id,
    sponsor_id: 'Aster',
    shot_id: 'approach',
  });
  assert.equal(inspect.change, 'gain');
  assert.equal((await fetch(inspect.candidate.preview)).status, 200);
  await button('Preview draft').click();
  await button('Reject draft').waitFor();
  assert.equal(await button('Approve export').count(), 0);
  await page.getByLabel('Reviewer name').fill('Test reviewer');
  await button('Reject draft').click();
  await page.getByText(/rejected by Test reviewer/).waitFor();
  await page.getByLabel('Comparison layout').selectOption('0');
  await page.locator('.review-toggle').click();
  await page.getByLabel('Audience').selectOption('partner');
  await page.getByLabel('Report sponsor').selectOption('Aster');
  await page.getByLabel('Include a view').selectOption('approach');
  await button('Preview draft').click();
  await page.frameLocator('[title="Export draft"]').getByText('Aster / Visibility').waitFor();
  await page.getByLabel('Reviewer name').fill('Test reviewer');
  await page.getByLabel('Private review note').fill('Private team memo');
  assert.ok(await button('Approve export').isDisabled());
  await page.getByLabel(/I checked the audience/).check();
  await screenshot('review');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'review width');
  }
  await page.setViewportSize({ width: 1400, height: 1024 });
  await button('Approve export').click();
  const saved = page.waitForEvent('download');
  await page.getByText('Download approved report').click();
  const html = await readFile(await (await saved).path(), 'utf8');
  assert.match(html, /APPROVED/);
  assert.match(html, /Gridform/);
  assert.match(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /Private team memo|Test reviewer|DRAFT|Pico|Vale|Team score/);
  await page.locator('.review-toggle').click();
  console.log('Browser and stdio comparisons match. Reviewed isolated sponsor export passed.');

  await button('Visible mask').click();
  await imagesReady();
  await button('Full ink').click();
  await imagesReady();
  await page.getByRole('button', { name: /10% tighter/ }).click();
  await page.getByRole('button', { name: /Up to 10% looser/ }).click();
  for (const width of [900, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      'Evidence overflow at ' + width
    );
  }
  await page.setViewportSize({ width: 1400, height: 1024 });
  await button('Project intake').click();
  await button('Frame evidence').click();
  await page.getByText('Keep the baseline').waitFor();
  await button('Project intake').click();
  console.log(
    'Measured recommendations, synchronized shots, persisted masks, crop tests and mobile layout passed.'
  );
  const event = page.waitForEvent('download');
  await button('Export bundle').click();
  const file = await (await event).path();
  const original = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(original.report.baseline, { Aster: 'L', Pico: 'N', Vale: 'W' });
  assert.deepEqual(original.options.layouts, [
    original.report.baseline,
    { Aster: 'N', Pico: 'L', Vale: 'W' },
  ]);
  const other = await browser.newPage();
  try {
    await other.goto(url + '/intake');
    await other.getByText('Saved locally by Fixture reviewer', { exact: false }).waitFor();
    await other.locator('code').filter({ hasText: original.report.fingerprint }).waitFor();
    const otherEvent = other.waitForEvent('download');
    await other.getByRole('button', { name: 'Export bundle' }).click();
    assert.deepEqual(JSON.parse(await readFile(await (await otherEvent).path(), 'utf8')), original);
  } finally {
    await other.close();
  }
  await page
    .getByLabel('Import files')
    .setInputFiles({ name: 'project.json', mimeType: 'application/json', buffer: await readFile(file) });
  await page.getByText('Resolve the quoted terms before signing off.').waitFor();
  assert.ok(await sign.isDisabled());
  await button('Shots').click();
  await button('Edit shots').click();
  const shots = page.getByLabel('Shots editor');
  const pack = JSON.parse(await shots.inputValue());
  pack.shots[0].output_px = [0, 1080];
  await shots.fill(JSON.stringify(pack));
  await button('Check inputs').click();
  await page.getByRole('alert').filter({ hasText: 'positive' }).waitFor();
  assert.ok(await button('Save version').isDisabled());
  page.once('dialog', (dialog) => dialog.accept());
  console.log(
    'File import, placement inspection, signed review, second browser, bundle export, reimport and invalid crop passed.'
  );
}
