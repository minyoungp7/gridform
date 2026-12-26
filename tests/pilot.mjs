import { strict as assert } from 'node:assert';
import { readFile, mkdir } from 'node:fs/promises';

export async function checkPilot(page, browser, url) {
  const btn = (p, name) => p.getByRole('button', { name, exact: true });
  const snap = async (name) => {
    if (process.env.INTAKE_PREVIEW) {
      await mkdir('test-results', { recursive: true });
      await page.screenshot({ path: 'test-results/' + name + '.png', fullPage: true });
    }
  };
  await page.goto(url + '/intake?example=1');
  await btn(page, 'Measure frames').click();
  await page.getByText('Keep the baseline').waitFor({ timeout: 90000 });
  await page.getByRole('link', { name: 'Recognition pilot' }).click();
  await page.getByText('Practice the protocol').waitFor();
  await snap('pilot-setup');
  await page.getByLabel('Viewing time').selectOption('1000');
  await btn(page, 'Start rehearsal').click();
  await page.getByText('Reviewer sessions').waitFor();
  const links = await page.locator('.pilot-seats a').evaluateAll((a) => a.map((x) => x.href));
  assert.equal(new Set(links).size, 3);
  await snap('pilot');
  const runSession = async (i, n) => {
    const p = await browser.newPage();
    try {
      p.setDefaultTimeout(6000);
      const res = p.waitForResponse((r) => r.url().endsWith('/api/pilots/blind'));
      await p.goto(links[i]);
      const stim = await (await res).json();
      assert.doesNotMatch(
        JSON.stringify(stim),
        /pass_predicted|layout|metrics|tuning|fingerprint|answers|render|threshold/
      );
      for (let k = 0; k < n; k++) {
        await btn(p, 'Show image').waitFor();
        assert.doesNotMatch(await p.locator('body').innerText(), /Aster|Pico|Vale|Threshold|Layout/);
        await btn(p, 'Show image').click();
        await p.locator('.exposed img').waitFor({ state: 'visible' });
        if (!k) assert.equal(await p.locator('.exposed img').evaluate((img) => img.width), stim.width);
        await p.getByText('Which marks did you identify?').waitFor();
        assert.equal(await p.locator('.stimulus img').isVisible(), false);
        assert.ok(await btn(p, 'Save responses').isDisabled());
        for (const sponsor of ['Aster', 'Pico', 'Vale']) {
          const response = sponsor === 'Pico' ? 'Unsure' : i === 2 ? 'Didn’t identify' : 'Identified';
          await p
            .getByRole('group', { name: sponsor })
            .getByRole('button', { name: response, exact: true })
            .click();
        }
        await btn(p, 'Save responses').click();
        await p.getByText('Which marks did you identify?').waitFor({ state: 'hidden' });
      }
      await p.getByText(n === 1 ? 'First round complete' : 'Review complete', { exact: true }).waitFor();
    } finally {
      await p.close();
    }
  };
  for (let i = 0; i < 3; i++) await runSession(i, 1);
  await btn(page, 'Refresh').click();
  await page.getByText('Tuning results', { exact: true }).waitFor();
  await page.getByLabel('Decision owner').fill('Fixture owner');
  await page.getByLabel('Threshold rationale').fill('Browser test only');
  await page.getByLabel('Visible ink (%)').fill('85');
  assert.ok(await btn(page, 'Lock thresholds').isDisabled());
  await btn(page, 'Test on tuning set').click();
  await btn(page, 'Lock thresholds').click();
  await page.getByText('Thresholds locked', { exact: true }).waitFor();
  for (let i = 0; i < 3; i++) await runSession(i, 2);
  await btn(page, 'Refresh').click();
  await page.getByText('Held-out results', { exact: true }).waitFor();
  await page.getByLabel('Likely cause').first().selectOption('alignment');
  await page.getByLabel('Diagnostic note').first().fill('Fixture diagnosis');
  await btn(page, 'Save diagnosis').first().click();
  await page.getByText(/Recorded · alignment/).waitFor();
  await snap('pilot-results');
  for (const width of [900, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      'pilot overflow at ' + width
    );
  }
  await page.setViewportSize({ width: 1400, height: 1024 });
  await btn(page, 'Design review (0)').click();
  for (const [label, value] of Object.entries({
    Team: 'Fixture team',
    'Review lead': 'Fixture lead',
    'Initial setup (min)': '30',
    'Usual review (min)': '12',
    'Repeat comparison (min)': '5',
    'Hard-rule violations': '0',
    'Suggestion 1': 'Swap',
    Reason: 'Pico limit',
    'Final decision and trade-off': 'Keep baseline',
    'Follow-up and buying interest': 'Unknown',
  })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByLabel('Outcome').selectOption('rejected');
  await btn(page, 'Record review').click();
  await page.getByText(/Decision · Keep baseline/).waitFor();
  await page.reload();
  await page.getByText('Design review (1)').waitFor();
  const d = page.waitForEvent('download');
  await btn(page, 'Internal report').click();
  const data = JSON.parse(await readFile(await (await d).path(), 'utf8'));
  assert.equal(data.example, true);
  assert.equal(data.sets.held.counts.total, 6);
  assert.equal(data.sets.held.counts.unresolved, 2);
  assert.equal(data.meetings[0].repeat, 5);
  assert.equal(data.freeze.thresholds.coverage, 85);
  assert.ok(!JSON.stringify(data).includes(links[0].split('reviewer=')[1]));
  console.log(
    'Blind rehearsal, three reviewers, threshold lock, holdout, diagnosis, review log and private export passed.'
  );
}

// All files and attestations below are disposable test fixtures in the integration database.
export async function checkPhotoImport(page, url) {
  const post = async (path, body) => {
    const response = await fetch(url + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.ok(response.ok, JSON.stringify(data.error));
    return data;
  };
  const project = await (await fetch(url + '/api/intake/sample')).json();
  project.manifest.project_id = 'Import-test-only';
  project.manifest.pack.shots = project.manifest.pack.shots.filter((s) => s.channel === 'photo');
  for (const s of project.manifest.pack.shots) s.source_kind = 'manual';
  const { fingerprint } = await post('/api/intake/check', project);
  const saved = await post('/api/projects', {
    project,
    review: { approved: true, reviewer: 'Automated test fixture', fingerprint },
  });
  const job = await post('/api/evidence', { version: saved.version.id, share: 0, fingerprint });
  for (let n = 0; n < 180; n++) {
    const result = await (await fetch(url + '/api/evidence/' + job.id)).json();
    if (result.status === 'complete') break;
    assert.equal(result.status, 'running', result.error);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await page.goto(url + '/pilot?run=' + job.id);
  await page.getByText('Installed baseline', { exact: true }).waitFor();
  await page.getByLabel('Study name').fill('Synthetic import test');
  const files = await page.evaluate(() =>
    [1, 2].map((i) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = i === 1 ? '#252531' : '#337732';
      ctx.fillRect(0, 0, 1920, 1080);
      return canvas.toDataURL().split(',')[1];
    })
  );
  const sheet = {
    name: 'shots.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('shot,event,family,phase,width\nside,e1,side,tuning,480\nwing,e2,rear,held,400\n'),
  };
  const png = (name, i) => ({
    name: name + '.png',
    mimeType: 'image/png',
    buffer: Buffer.from(files[i], 'base64'),
  });
  const choose = page.getByLabel('Completed CSV and photos');
  await choose.setInputFiles([sheet, png('side', 0), png('wing', 0)]);
  await page.getByLabel('Photo permission and installed design reference').fill('Fixture only');
  const create = page.getByRole('button', { name: 'Create study' });
  assert.ok(await create.isDisabled());
  await page.getByRole('checkbox').check();
  await create.click();
  await page.getByText(/Repeated source file/).waitFor();
  await choose.setInputFiles([sheet, png('side', 0), png('wing', 1)]);
  await create.click();
  await page.getByText('Reviewer sessions').waitFor();
  const link = await page.locator('.pilot-seats a').first().getAttribute('href');
  await page.goto(url + link);
  await page.getByRole('button', { name: 'Show image' }).click();
  await page.locator('.exposed img').waitFor({ state: 'visible' });
  assert.deepEqual(
    await page.locator('.exposed img').evaluate((img) => [img.naturalWidth, img.naturalHeight]),
    [480, 270]
  );
  console.log(
    'Matched photo import, repeat-source rejection and intended display size passed using synthetic images.'
  );
}
