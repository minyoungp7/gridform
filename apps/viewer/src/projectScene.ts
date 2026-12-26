import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Bundle, Report, Shot } from './intakeTypes';

export function positionCamera(camera: T.PerspectiveCamera, shot: Shot, crop = true) {
  const [sw, sh] = shot.source_px;
  const [x, y, w, h] = shot.crop_xywh_px;
  camera.clearViewOffset();
  camera.position.set(...shot.camera_m);
  camera.up.set(...shot.up);
  camera.lookAt(...shot.look_at_m);
  camera.fov = shot.vertical_fov_deg;
  camera.aspect = sw / sh;
  if (crop) camera.setViewOffset(sw, sh, x, y, w, h);
  camera.updateProjectionMatrix();

  camera.updateMatrixWorld();
}
export async function populate(scene: T.Scene, project: Bundle, report: Report) {
  const manager = new T.LoadingManager();
  manager.setURLModifier(() => {
    throw new Error('Only embedded geometry is allowed.');
  });
  const bytes = Uint8Array.from(atob(project.model), (c) => c.charCodeAt(0));
  const { scene: body } = await new GLTFLoader(manager).parseAsync(bytes.buffer, '');
  scene.add(body);
  const manifest = project.manifest;
  body.scale.setScalar(report.scale);
  body.position.set(...manifest.car.origin).multiplyScalar(-report.scale);
  const sun = new T.DirectionalLight(0xfff6e8, 2.3);
  sun.position.set(5, 8, 4);
  scene.add(new T.HemisphereLight(0xffffff, 0x8992b1, 2.25), sun);
  const rim = new T.DirectionalLight(0xe6edff, 2);
  rim.position.set(-2, 4, -4);
  scene.add(rim);
  const marks = new Map<string, T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>>();
  for (const row of report.rows) {
    const map = await new T.TextureLoader().loadAsync('data:image/png;base64,' + project.logos[row.art_id]);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (const zid of row.eligible) {
      const fit = report.placements[row.sponsor_id][zid],
        zone = manifest.zones[zid];
      const [w, h] = fit.size_mm;
      const logo = new T.Mesh(new T.PlaneGeometry(w / 1000, h / 1000), material);
      const u = new T.Vector3(...zone.right),
        v = new T.Vector3(...zone.up),
        n = new T.Vector3().crossVectors(u, v);
      logo.setRotationFromMatrix(new T.Matrix4().makeBasis(u, v, n));
      logo.position.set(...fit.center_m).addScaledVector(n, 0.00025);
      marks.set(row.sponsor_id + '/' + zid, logo);
      scene.add(logo);
    }
  }

  return { marks, body };
}
