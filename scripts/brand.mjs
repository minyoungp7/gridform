// Compose the original 1254px avatar and outlined lettering without modifying either asset.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const avatar = await readFile(root + 'apps/viewer/public/gridform.png', 'base64');
const letters = await readFile(root + 'docs/brand/gridform-wordmark.svg', 'utf8');
const shapes = letters.slice(letters.indexOf('<g '), letters.lastIndexOf('</svg>'));
const lockup = `<svg xmlns="http://www.w3.org/2000/svg" width="1719" height="300" viewBox="0 0 573 100" role="img" aria-label="Gridform">
  <title>Gridform</title>
  <svg x="0" y="4" width="115" height="92" viewBox="252 334 734 586" overflow="hidden">
    <image width="1254" height="1254" href="data:image/png;base64,${avatar}"/>
  </svg>
  <g transform="translate(135 0)">${shapes}</g>
</svg>\n`;
await writeFile(root + 'apps/viewer/public/gridform.svg', lockup);
