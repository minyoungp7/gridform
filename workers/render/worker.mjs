// One isolated, offline browser per batch. The only IPC is JSON on stdin and stdout.
import { chromium } from 'playwright-core';
import { build } from 'vite';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';

const input = process.argv.includes('--controls') ? null : JSON.parse(readFileSync(0, 'utf8'));
const bundle = await build({
  configFile: false,
  logLevel: 'error',
  build: { write: false, lib: { entry: 'workers/render/frames.ts', name: 'Frames', formats: ['iife'] } },
});
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking'],
});
try {
  assert.equal(browser.version(), '159.0.8154.6', 'Unexpected Chromium revision');
  const page = await browser.newPage({ offline: true, deviceScaleFactor: 1 });
  await page.addScriptTag({ content: bundle[0].output[0].code });
  if (!input) {
    const { full, half, outside, back, boundary, small } = await page.evaluate(() =>
      window.Frames.controls()
    );
    assert.equal(full.full_pixels, 108 * 108);
    assert.equal(full.visible_pixels, full.full_pixels);
    assert.equal(half.visible_pixels, full.full_pixels / 2);
    assert.equal(outside.full_pixels, full.full_pixels);
    assert.equal(outside.visible_pixels, 0);
    assert.equal(back.front_facing, false);
    assert.equal(back.visible_pixels, 0);
    assert.equal(boundary.visible_pixels * 5, boundary.full_pixels * 4);
    assert.equal(boundary.visible_height, 27);
    assert.equal(small.visible_height, 26);
    console.log(
      'Pinned renderer geometry passed',
      JSON.stringify({ full, half, outside, back, boundary, small })
    );
  } else {
    const { tasks, ...snapshot } = input;
    const rev = await page.evaluate((data) => window.Frames.load(data), snapshot);
    assert.equal(rev, '183');
    for (const task of tasks) {
      let result;
      try {
        result = await page.evaluate((t) => window.Frames.render(t), task);
      } catch (e) {
        result = { error: e.message.split('\n')[0].slice(0, 240) };
      }
      if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain');
    }
  }
} finally {
  await browser.close();
}
