import * as T from 'three';
import { populate, positionCamera } from '../../apps/viewer/src/projectScene';
import type { Bundle, Report, Shot } from '../../apps/viewer/src/intakeTypes';

type Mark = T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
type Task = { shot: Shot; pairs: string[] };
const camera = new T.PerspectiveCamera(30, 1, 0.005, 10000);
const renderer = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.NoToneMapping;
renderer.autoClear = false;
renderer.debug.onShaderError = () => {
  throw new Error('Shader compilation failed');
};
const scene = new T.Scene(),
  depthScene = new T.Scene();
const depth = new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide, blending: T.NoBlending });
depthScene.overrideMaterial = depth;
const masks = new Map<string, Mark>(),
  colors = new Map<string, Mark>();

function checkGL() {
  const gl = renderer.getContext();
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('WebGL readback failed');
}
function checkSize(w: number, h: number) {
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w < 1 ||
    h < 1 ||
    Math.max(w, h) > Math.min(8192, renderer.capabilities.maxTextureSize) ||
    w * h > 8388608
  )
    throw new Error('Projection exceeds the 8 megapixel or 8192 px render limit');
}
function bitmap(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const image = ctx.createImageData(w, h);
  return {
    put(x: number, y: number) {
      const i = (y * w + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = image.data[i + 3] = 255;
    },
    png() {
      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1];
    },
  };
}

function installMark(id: string, mark: Mark) {
  colors.set(id, mark);
  const map = mark.material.map?.clone() ?? null;
  if (map) {
    map.colorSpace = T.NoColorSpace;
    map.anisotropy = 1;
    map.generateMipmaps = false;
    map.minFilter = map.magFilter = T.NearestFilter;
    map.needsUpdate = true;
  }
  const ink = new T.MeshBasicMaterial({
    map,
    alphaTest: 0.5,
    side: T.DoubleSide,
    blending: T.NoBlending,
    toneMapped: false,
  });
  const mask = new T.Mesh(mark.geometry, ink);
  mark.updateWorldMatrix(true, false);
  mask.matrixAutoUpdate = false;
  mask.matrix.copy(mark.matrixWorld);
  mask.updateMatrixWorld(true);
  masks.set(id, mask);
}

export async function load({ project, report }: { project: Bundle; report: Report }) {
  const { body, marks } = await populate(scene, project, report);
  depthScene.add(body.clone(true));
  for (const [key, mark] of marks) installMark(key, mark);
  return T.REVISION;
}

function measure(id: string, { shot, pairs }: Task) {
  const mark = masks.get(id)!;
  const [ow, oh] = shot.output_px;
  const [sw, sh] = shot.source_px;
  const [cx, cy, cw, ch] = shot.crop_xywh_px;
  const visible = bitmap(ow, oh);
  const normal = new T.Vector3(0, 0, 1).transformDirection(mark.matrixWorld);
  const front_facing = normal.dot(camera.position.clone().sub(mark.getWorldPosition(new T.Vector3()))) > 0;
  const vertices = mark.geometry.getAttribute('position');
  const corners = Array.from({ length: vertices.count }, (_, i) =>
    new T.Vector3()
      .fromBufferAttribute(vertices, i)
      .applyMatrix4(mark.matrixWorld)
      .applyMatrix4(camera.matrixWorldInverse)
  );
  const behind = corners.every((p) => p.z >= 0);
  if (!behind && corners.some((p) => p.z >= -camera.near || p.z <= -camera.far))
    throw new Error('Decal intersects the camera clipping range');
  const ndc = behind ? [new T.Vector3()] : corners.map((p) => p.applyMatrix4(camera.projectionMatrix));
  const xs = ndc.map((p) => ((p.x + 1) * ow) / 2),
    ys = ndc.map((p) => ((1 - p.y) * oh) / 2);
  const x0 = Math.floor(Math.min(...xs)) - 2,
    y0 = Math.floor(Math.min(...ys)) - 2;
  const w = Math.ceil(Math.max(...xs)) + 2 - x0,
    h = Math.ceil(Math.max(...ys)) + 2 - y0;
  checkSize(w, h);
  const reference = bitmap(w, h);
  // Integer offset in OUTPUT pixels. The exact same frustum and target are used for both passes.
  const tile = camera.clone();
  tile.setViewOffset(sw, sh, cx + (x0 * cw) / ow, cy + (y0 * ch) / oh, (w * cw) / ow, (h * ch) / oh);
  const target = new T.WebGLRenderTarget(w, h, { samples: 0, depthBuffer: true, colorSpace: T.NoColorSpace });
  let full_pixels = 0,
    inside_crop = 0,
    visible_pixels = 0,
    left = ow,
    top = oh,
    right = -1,
    bottom = -1;
  const pixels = new Uint8Array(w * h * 4);
  const referenceInk = new Uint8Array(w * h);
  function capture(depthTest: boolean) {
    renderer.clear();
    if (depthTest) {
      renderer.render(depthScene, tile);
      for (const other of pairs) {
        if (other === id) continue;
        const occluder = masks.get(other)!;
        occluder.material.colorWrite = false;
        occluder.material.side = T.FrontSide;
        occluder.material.needsUpdate = true;
        try {
          renderer.render(occluder, tile);
        } finally {
          occluder.material.colorWrite = true;
          occluder.material.side = T.DoubleSide;
          occluder.material.needsUpdate = true;
        }
      }
    }
    renderer.render(mark, tile);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    checkGL();
    for (let i = 0; i < w * h; i++) {
      if (pixels[4 * i + 3] < 128) continue;
      const tx = i % w,
        ty = h - 1 - Math.floor(i / w),
        x = x0 + tx,
        y = y0 + ty;
      const inside = x >= 0 && x < ow && y >= 0 && y < oh;
      if (!depthTest) {
        referenceInk[i] = 1;
        reference.put(tx, ty);
        full_pixels++;
        if (inside) inside_crop++;
      } else if (inside) {
        if (!referenceInk[i]) throw new Error('Visible pass escaped reference ink');
        visible.put(x, y);
        visible_pixels++;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    if (!behind) capture(false);
    if (front_facing && inside_crop) capture(true);
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
  }
  return {
    id,
    full_pixels,
    inside_crop,
    visible_pixels,
    front_facing,
    behind,
    visible_width: visible_pixels ? right - left + 1 : 0,
    visible_height: visible_pixels ? bottom - top + 1 : 0,
    visible_origin: visible_pixels ? [left, top] : null,
    reference_rect: [x0, y0, w, h],
    reference: reference.png(),
    visible: visible.png(),
  };
}

export function render(task: Task) {
  const { shot, pairs } = task;
  const [w, h] = shot.output_px;
  checkSize(w, h);
  positionCamera(camera, shot);
  for (const [id, mark] of colors) mark.visible = pairs.includes(id);
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x485460, 1);
  renderer.clear();
  renderer.render(scene, camera);
  checkGL();
  const preview = renderer.domElement.toDataURL('image/png').split(',')[1];
  return { preview, frames: pairs.map((id) => measure(id, task)) };
}

// Analytic fixture for the worker's real projection, depth and pixel readback path.
export function controls() {
  const mark = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial());
  const shot: Shot = {
    shot_id: 'control',
    channel: 'photo',
    source_kind: 'hypothetical',
    camera_m: [0, 0, 5],
    look_at_m: [0, 0, 0],
    up: [0, 1, 0],
    vertical_fov_deg: 90,
    source_px: [1080, 1080],
    crop_xywh_px: [0, 0, 1080, 1080],
    output_px: [1080, 1080],
  };
  positionCamera(camera, shot);
  const take = () => {
    installMark('test', mark);
    const { reference, visible, ...result } = measure('test', { shot, pairs: ['test'] });
    return result;
  };
  const full = take();
  const block = new T.Mesh(new T.BoxGeometry(1, 2, 0.05), new T.MeshBasicMaterial());
  block.position.set(0.5, 0, 0.2);
  depthScene.add(block);
  const half = take();
  depthScene.remove(block);
  mark.position.x = 7;
  const outside = take();
  mark.position.x = 0;
  mark.rotation.y = Math.PI;
  const back = take();
  mark.rotation.y = 0;
  mark.scale.set(100 / 108, 27 / 108, 1);
  mark.position.set(510 / 108, 0.5 / 108, 0);
  const boundary = take();
  mark.scale.y = 26 / 108;
  mark.position.y = 0;
  const small = take();
  return { full, half, outside, back, boundary, small };
}
