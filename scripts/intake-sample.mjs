// Run with Node 22.12+ and --experimental-strip-types. No third-party assets.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { buildCar } from '../apps/viewer/src/components/model.ts';

const write = (file, data) => writeFileSync(new URL('../fixtures/intake/' + file, import.meta.url), data);
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const car = buildCar(false),
  scene = new T.Scene();
car.updateMatrixWorld();
for (const [index, m] of car.children.entries()) {
  if (m.material.isMeshBasicMaterial) continue;
  const geometry = m.geometry.clone().applyMatrix4(m.matrixWorld);
  geometry.clearGroups();
  const panel = new T.Mesh(geometry, m.material);
  panel.name = 'part_' + index;
  scene.add(panel);
}
const zones = {};
function panel(id, name, center, right, up, w, h) {
  const normal = new T.Vector3().crossVectors(new T.Vector3(...right), new T.Vector3(...up));
  const basis = new T.Matrix4()
    .makeBasis(new T.Vector3(...right), new T.Vector3(...up), normal)
    .setPosition(...center);
  const m = new T.Mesh(
    new T.PlaneGeometry(w / 1000, h / 1000).applyMatrix4(basis),
    new T.MeshStandardMaterial({ color: 0x262932 })
  );
  m.name = name;
  scene.add(m);
  zones[id] = {
    mesh: name,
    triangles: [0, 1],
    center_m: center,
    right,
    up,
    size_mm: [w - 4, h - 4],
    clear_mm: 10,
    conflicts: [],
  };
}
panel('L', 'sidepod', [0.746, 0.396, -0.35], [0, 0, -1], [0, 1, 0], 880, 168);
panel('W', 'wing', [0.852, 0.98, -1.62], [0, 0, -1], [0, 1, 0], 550, 280);
panel('N', 'nose', [0, 0.481, 1], [1, 0, 0], [0, 0.143, -0.989722688], 242, 520);
const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
write('formula.glb', Buffer.from(glb));
const length_mm = Math.round(new T.Box3().setFromObject(scene).getSize(new T.Vector3()).z * 1000);
// Pixel lettering for three synthetic transparent RGBA decals.
const glyphs = {
  A: '0e11111f111111',
  S: '0f10100e01011e',
  T: '1f040404040404',
  E: '1f10101e10101f',
  R: '1e11111e141211',
  P: '1e11111e101010',
  I: '1f04040404041f',
  C: '0f10101010100f',
  O: '0e11111111110e',
  V: '11111111110a04',
  L: '1010101010101f',
};
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const b = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), b, u32(crc32(b))]);
}
function logo(name) {
  const rows = Buffer.alloc(128 * 2049);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 512; x++) {
      const gx = Math.floor((x - 256) / 14 + name.length * 3 - 0.5),
        gy = Math.floor(y / 16 - 0.5);
      const char = name[Math.floor(gx / 6)];
      if (char && gy >= 0 && gy < 7 && gx % 6 < 5 && Buffer.from(glyphs[char], 'hex')[gy] & (16 >> (gx % 6)))
        rows.writeUInt32BE(0xffffffff, y * 2049 + 1 + x * 4);
    }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(512), u32(128), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const artwork = {};
for (const name of ['Aster', 'Pico', 'Vale']) {
  const id = 'art_' + name[0].toLowerCase();
  write(id + '.png', logo(name.toUpperCase()));
  artwork[id] = {
    version: '1',
    permission: 'Original fictional ' + name + ' mark for local testing',
    minimum_mm: [100, 25],
  };
}
write(
  'agreements.csv',
  'sponsor_id,art_id,priority,eligible_zones,baseline_zone,locked_zone,max_loss_points,terms\nAster,art_a,3,L|N,L,,5,\nPico,art_p,2,N|L,N,,5,\nVale,art_v,1,W,W,W,5,\n'
);
const shot = (shot_id, camera_m, channel = 'photo') => ({
  shot_id,
  channel,
  source_kind: 'hypothetical',
  camera_m,
  look_at_m: [0, 0.48, 0],
  up: [0, 1, 0],
  vertical_fov_deg: channel === 'photo' ? 24 : 26.5765,
  source_px: channel === 'photo' ? [3840, 2160] : [3840, 2400],
  crop_xywh_px: channel === 'photo' ? [0, 0, 3840, 2160] : [1312, 120, 1215, 2160],
  output_px: channel === 'photo' ? [1920, 1080] : [1080, 1920],
  ...(channel === 'vertical' ? { time_ms: 0, duration_ms: 1000 } : {}),
});
write(
  'manifest.json',
  JSON.stringify(
    {
      project_id: 'Formula-01',
      owner: 'Livery Replay sample',
      car: {
        version: 'body-1',
        permission: 'Original Livery Replay test geometry for local review',
        units: 'm',
        forward: '+Z',
        up: '+Y',
        origin: [0, 0, 0],
        length_mm,
      },
      artwork,
      protected: [{ mesh: 'part_0', triangles: [0, 1], reason: 'Floor edge' }],
      zones,
      fits: {
        Aster: { L: [540, 0, 0], N: [208, 0, 0] },
        Pico: { N: [200, 0, 0], L: [440, 0, 0] },
        Vale: { W: [440, 0, 0] },
      },
      pack: {
        id: 'studio-2',
        permission: 'Original hypothetical views',
        shots: [
          shot('side', [7, 1.35, 0.55]),
          shot('approach', [2.2, 2.7, 6], 'vertical'),
          shot('wing', [4, 2, -5]),
        ],
      },
    },
    null,
    2
  ) + '\n'
);
