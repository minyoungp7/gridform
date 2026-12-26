import { checkPilot, checkPhotoImport } from './pilot.mjs';
import { checkIntake } from './intake.mjs';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const temp = await mkdtemp(join(tmpdir(), 'gridform-'));
const service = spawn(
  'python3',
  ['-m', 'services.project.server', '--port', '0', '--database', join(temp, 'runs.db')],
  { stdio: ['ignore', 'pipe', 'inherit'] }
);
let browser;
try {
  const [message] = await once(service.stdout, 'data', { signal: AbortSignal.timeout(20000) });
  const [url] = String(message).match(/http:\/\/127\.0\.0\.1:\d+/);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      !(msg.location().url === url + '/api/intake/check' && msg.text().includes('status of 400'))
    )
      errors.push(msg.text());
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const verdict = async (text) => page.locator('.verdict').filter({ hasText: text }).first().waitFor();
  const run = async () => {
    const response = page.waitForResponse((res) => res.url() === url + '/api/optimize');
    await button('Optimize layout').click();
    const data = await (await response).json();
    await page.getByText('Draft · ' + data.run_id).waitFor();
    return data;
  };
  await page.goto(url);
  await page.getByText('59.17', { exact: true }).first().waitFor();
  await verdict('Cropped');
  assert.match(await page.title(), /^Gridform/);
  const logo = page.getByRole('button', { name: 'Gridform home' }).getByRole('img', { name: 'Gridform' });
  await logo.evaluate((img) => img.decode());
  assert.equal(await logo.getAttribute('src'), '/gridform.svg');
  if (process.env.INTAKE_PREVIEW) {
    await page.screenshot({ path: 'test-results/preview.png', fullPage: true });
    await logo.screenshot({ path: 'test-results/header-logo.png' });
  }
  assert.equal(await page.locator('canvas').count(), 2);
  await button('Side profile').click();
  await verdict('Pass');
  assert.match(await page.locator('.ink-summary').innerText(), /100%/);
  await button('Save camera view').click();
  await button('Head-on').click();
  await verdict('Facing away');
  assert.match(await page.locator('.ink-summary').innerText(), /^Left sidepod\s+0%/);
  await button('Compare').click();
  await verdict('Pass');
  assert.equal(await page.locator('.verdict').count(), 2);
  assert.match(await page.locator('.ink-summary').last().innerText(), /100%/);
  await button('Proposed').click();
  await page.getByLabel('Sponsor for live portrait check').selectOption('Pico');
  await page.locator('.ink-label').filter({ hasText: 'Upper cowl' }).waitFor();
  await page.getByLabel('Sponsor for live portrait check').selectOption('Vale');
  await page.locator('.ink-label').filter({ hasText: 'Rear wing' }).waitFor();
  await button('Show placement zones').click();
  await button('Show logos').click();
  await button('Show losses').click();
  assert.equal(await page.locator('.impact-table tbody tr').count(), 2);
  await button('Inspect Aster evidence').click();
  assert.match(await page.locator('.evidence-detail').innerText(), /65 points/);
  await page.locator('#loss').fill('-1');
  assert.ok(await button('Optimize layout').isDisabled());
  await page.locator('#loss').fill('5');
  await page.locator('#photo-min').selectOption('70');
  assert.ok(await button('Export review').isDisabled());
  assert.equal((await run()).candidate.code, 'LNW');
  await page.locator('#photo-min').selectOption('90');
  assert.equal((await run()).status, 'infeasible');
  assert.ok(await button('Proposed').isDisabled());
  await page.reload();
  await page.getByText('No placement meets the photo minimum.').waitFor();
  await button('View 1 · 90°').click();
  assert.equal(await page.locator('[aria-label="Camera angle"]').inputValue(), '90');
  await button('Remove view 1').click();
  await button('Reset brief to defaults').click();
  await page.getByLabel('Freeze baseline placements').check();
  assert.equal((await run()).candidate.code, 'LNW');
  await page.getByLabel('Freeze baseline placements').uncheck();
  const winner = await run();
  assert.equal(winner.candidate.code, 'NCW');
  assert.equal(winner.team_delta, 11);
  await button('Export review').click();
  const downloadEvent = page.waitForEvent('download');
  await button('Download internal draft').click();
  const download = await downloadEvent;
  const draft = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(draft.run_id, winner.run_id);
  assert.match(draft.title, /^Gridform/);
  assert.match(download.suggestedFilename(), /^gridform-/);
  assert.equal(draft.approval, 'draft');
  assert.equal(draft.frame_evidence_available, false);
  await button('Deal sheet').click();
  await page.getByText('Locked to Rear wing').waitFor();
  await button('Run history').click();
  await page.locator('.history-row').first().waitFor();
  assert.equal(await page.locator('.history-row').count(), 5);
  await page.locator('.history-row').filter({ hasText: 'Infeasible' }).click();
  await page.getByText('No placement meets the photo minimum.').waitFor();
  for (const width of [1280, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      'Overflow at ' + width
    );
  }
  console.log('Camera, layout search, local drafts, review export and mobile layout passed.');
  await checkIntake(page, browser, url);
  await checkPilot(page, browser, url);
  await checkPhotoImport(page, url);
  const bundle = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: 'tests/geometry.mjs', name: 'InkChecks', formats: ['iife'] } },
  });
  await page.goto('about:blank');
  await page.addScriptTag({ content: bundle[0].output[0].code });
  const { full, half, cropped, back } = await page.evaluate(() => window.InkChecks.checkMasks());
  assert.ok(full.full_pixels > 0 && full.full_pixels === full.visible_pixels);
  assert.ok(Math.abs(half.visible_pixels / half.full_pixels - 0.5) < 0.01);
  assert.ok(Math.abs(cropped.full_pixels / full.full_pixels - 1) < 0.01);
  assert.equal(cropped.visible_pixels, 0);
  assert.equal(back.front_facing, false);
  assert.equal(back.visible_pixels, 0);
  assert.deepEqual(errors, []);
  console.log('Full, half-occluded, off-crop and back-facing mask checks passed.');
} finally {
  await browser?.close();
  if (service.exitCode === null) service.kill();
  await rm(temp, { recursive: true, force: true });
}
