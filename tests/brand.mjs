// Render the standalone lockup at publication size using the same SVG as the app.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const asset = 'apps/viewer/public/gridform';
const svg = await readFile(asset + '.svg', 'utf8');
const mark = await readFile(asset + '.png', 'base64');
assert.ok(svg.includes('data:image/png;base64,' + mark));
assert.ok(svg.includes('<title>Gridform</title>'));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1919, height: 500 } });
  await page.setContent(
    '<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fbf9f6"><img alt="Gridform" src="data:image/svg+xml;base64,' +
      Buffer.from(svg).toString('base64') +
      '"></body>'
  );
  const image = page.getByRole('img', { name: 'Gridform' });
  await image.evaluate((el) => el.decode());
  const bounds = await image.boundingBox();
  assert.equal(bounds.width, 1719);
  assert.equal(bounds.height, 300);
  await page.screenshot({ path: 'docs/brand/gridform-logo.png' });
} finally {
  await browser.close();
}
