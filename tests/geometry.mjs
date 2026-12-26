import * as THREE from 'three';
import { measureInk } from '../apps/viewer/src/components/ink';

// Browser-only reference scene. The camera sees a solid square on the
// image centerline. The left edge of the blocker bisects it exactly.
export function checkMasks() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const view = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 30);
  view.position.z = 5;
  const car = new THREE.Group();
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  const blocker = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.05), new THREE.MeshBasicMaterial());
  blocker.position.set(0.5, 0, 0.2);
  try {
    const full = measureInk(renderer, view, car, mark);
    car.add(blocker);
    const half = measureInk(renderer, view, car, mark);
    car.remove(blocker);
    mark.position.x = 2;
    const cropped = measureInk(renderer, view, car, mark);
    mark.position.x = 0;
    mark.rotation.y = Math.PI;
    const back = measureInk(renderer, view, car, mark);
    return { full, half, cropped, back };
  } finally {
    for (const mesh of [mark, blocker]) {
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
