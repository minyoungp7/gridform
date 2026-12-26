import * as THREE from 'three';

export type InkSample = {
  full_pixels: number;
  visible_pixels: number;
  visible_width: number;
  visible_height: number;
  front_facing: boolean;
  inside_crop: number;
};

const WIDTH = 1080;
const HEIGHT = 1920;
const SOURCE = (HEIGHT * 16) / 9;
const LEFT = (SOURCE - WIDTH) / 2;

// Both passes share an integer grid in final portrait pixels. Render only a
// padded tile around the projected plane, including any ink outside the crop.
export function measureInk(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  car: THREE.Group,
  decal: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
): InkSample {
  camera.updateMatrixWorld();
  decal.updateWorldMatrix(true, false);
  const normal = new THREE.Vector3(0, 0, 1).transformDirection(decal.matrixWorld);
  const toCamera = camera.position.clone().sub(decal.getWorldPosition(new THREE.Vector3()));
  const front_facing = normal.dot(toCamera) > 0;
  const view = camera.clone();
  view.clearViewOffset();
  view.aspect = 16 / 9;
  view.updateProjectionMatrix();
  const vertices = decal.geometry.getAttribute('position');
  const corners = Array.from({ length: vertices.count }, (_, index) =>
    new THREE.Vector3().fromBufferAttribute(vertices, index).applyMatrix4(decal.matrixWorld).project(view)
  );
  const xs = corners.map((p) => ((p.x + 1) * SOURCE) / 2 - LEFT);
  const ys = corners.map((p) => ((1 - p.y) * HEIGHT) / 2);
  const x0 = Math.floor(Math.min(...xs)) - 2;
  const y0 = Math.floor(Math.min(...ys)) - 2;
  const width = Math.ceil(Math.max(...xs)) + 2 - x0;
  const height = Math.ceil(Math.max(...ys)) + 2 - y0;
  view.setViewOffset(SOURCE, HEIGHT, x0 + LEFT, y0, width, height);
  const target = new THREE.WebGLRenderTarget(width, height, { samples: 0, depthBuffer: true });
  const ink = new THREE.MeshBasicMaterial({
    map: decal.material.map,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    toneMapped: false,
    blending: THREE.NoBlending,
    depthWrite: false,
  });
  const depth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const plane = new THREE.Mesh(decal.geometry, ink);
  plane.matrixAutoUpdate = false;
  plane.matrix.copy(decal.matrixWorld);
  const pass = new THREE.Scene();
  pass.add(plane);
  const pixels = new Uint8Array(width * height * 4);
  const prevTarget = renderer.getRenderTarget();
  const clear = renderer.autoClear;
  const clearColor = renderer.getClearColor(new THREE.Color());
  const clearAlpha = renderer.getClearAlpha();
  const shadow = renderer.shadowMap.enabled;
  let full_pixels = 0,
    inside_crop = 0,
    visible_pixels = 0;
  let left = WIDTH,
    top = HEIGHT,
    right = -1,
    bottom = -1;
  try {
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(pass, view);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    for (let i = 0; i < width * height; i++) {
      if (pixels[i * 4 + 3] < 128) continue;
      full_pixels++;
      const x = x0 + (i % width),
        y = y0 + height - 1 - Math.floor(i / width);
      if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) inside_crop++;
    }
    if (front_facing && inside_crop) {
      renderer.clear();
      // A shallow copy of each physical part shares its geometry and leaves
      // the live scene untouched. Transparent lettering has no body depth.
      const occluders = new THREE.Scene();
      occluders.overrideMaterial = depth;
      for (const child of car.children) {
        if (!child.userData.ignoreDepth) occluders.add(child.clone(false));
      }
      renderer.render(occluders, view);
      renderer.render(pass, view);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      for (let i = 0; i < width * height; i++) {
        if (pixels[i * 4 + 3] < 128) continue;
        const x = x0 + (i % width),
          y = y0 + height - 1 - Math.floor(i / width);
        if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) continue;
        visible_pixels++;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  } finally {
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = clear;
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.shadowMap.enabled = shadow;
    target.dispose();
    ink.dispose();
    depth.dispose();
  }
  return {
    full_pixels,
    visible_pixels,
    inside_crop,
    front_facing,
    visible_width: visible_pixels ? right - left + 1 : 0,
    visible_height: visible_pixels ? bottom - top + 1 : 0,
  };
}
