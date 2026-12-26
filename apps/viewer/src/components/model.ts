import * as THREE from 'three';

const ORANGE = '#ff3d16';

export function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function wingPaint(rear: boolean) {
  return paint(512, 256, (ctx) => {
    ctx.fillStyle = ORANGE;
    ctx.fillRect(0, 0, 512, 256);
    ctx.transform(1, 0, -0.52, 1, 80, 0);
    ctx.fillStyle = '#141a20';
    ctx.fillRect(rear ? 330 : 175, -5, 420, 270);
    ctx.fillStyle = '#f8f6f4';
    ctx.fillRect(rear ? 294 : 136, -5, 18, 270);
    ctx.fillRect(rear ? 264 : 106, -5, 11, 270);
    ctx.resetTransform();
    if (rear) {
      ctx.font = 'italic 900 203px Arial';
      ctx.fillStyle = 'white';
      ctx.fillText('01', 18, 200);
    } else {
      ctx.fillStyle = '#f5f7f9';
      ctx.font = '700 76px Arial';
      ctx.fillText('Gridform', 170, 156, 297);
    }
  });
}

function wheelPaint() {
  return paint(1024, 1024, (ctx) => {
    ctx.translate(512, 512);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#eae8de';
    ctx.font = 'italic 900 56px Arial';
    for (let j = 0; j < 2; j++) {
      ctx.save();
      const title = j === 0 ? 'FORMULA' : '•  SLICK  •';
      ctx.rotate(-0.066 * (title.length - 1));
      for (const letter of title) {
        ctx.fillText(letter, 0, -422);
        ctx.rotate(0.132);
      }
      ctx.restore();
      for (let k = 0; k < 3; k++) {
        ctx.rotate(0.065);
        ctx.fillRect(397, -6, 47, 11);
      }
      ctx.rotate(Math.PI - 0.195);
    }
  });
}

/** Original, deliberately simplified geometry. This preview is not measurement evidence. */
export function buildCar(textured = true) {
  const car = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: '#30363b', roughness: 0.33, metalness: 0.48 });
  const carbon = new THREE.MeshStandardMaterial({ color: '#14181d', roughness: 0.57, metalness: 0.28 });
  const orange = new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.29, metalness: 0.18 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.8 });
  const metal = new THREE.MeshStandardMaterial({ color: '#959ba4', metalness: 0.66, roughness: 0.3 });
  const black = new THREE.MeshStandardMaterial({ color: '#06080a', roughness: 0.88 });
  const pale = new THREE.MeshStandardMaterial({ color: '#d2d8d9', roughness: 0.6, metalness: 0.2 });
  const frontPlate = new THREE.MeshBasicMaterial({ map: textured ? wingPaint(false) : null, toneMapped: false });
  const rearPlate = new THREE.MeshBasicMaterial({ map: textured ? wingPaint(true) : null, toneMapped: false });
  const lettering = new THREE.MeshBasicMaterial({
    map: textured ? wheelPaint() : null,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  function mesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: number[],
    rotation?: number[]
  ) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(position[0], position[1], position[2]);
    if (rotation) m.rotation.set(rotation[0], rotation[1], rotation[2]);
    m.castShadow = true;
    m.receiveShadow = true;
    car.add(m);
    return m;
  }
  function box(size: number[], p: number[], mat: THREE.Material, rot?: number[]) {
    return mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat, p, rot);
  }
  function rod(a: number[], b: number[], radius = 0.016, mat: THREE.Material = carbon) {
    const start = new THREE.Vector3(...(a as [number, number, number]));
    const end = new THREE.Vector3(...(b as [number, number, number]));
    const direction = end.clone().sub(start);
    const m = mesh(
      new THREE.CylinderGeometry(radius, radius, direction.length(), 10),
      mat,
      start.clone().add(end).multiplyScalar(0.5).toArray()
    );
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return m;
  }
  function loft(sections: Array<[number, number, number, number]>, material: THREE.Material, offsetX = 0) {
    // Each ring is [z, half-width, bottom, top]. Small bevels preserve a manufactured silhouette.
    const vertices: number[] = [];
    for (const [z, w, bottom, top] of sections) {
      vertices.push(
        offsetX - w,
        bottom,
        z,
        offsetX + w,
        bottom,
        z,
        offsetX + w,
        top - Math.min(0.055, (top - bottom) / 2),
        z,
        offsetX + w * 0.76,
        top,
        z,
        offsetX - w * 0.76,
        top,
        z,
        offsetX - w,
        top - Math.min(0.055, (top - bottom) / 2),
        z
      );
    }
    const indices: number[] = [];
    for (let s = 0; s < sections.length - 1; s++) {
      for (let k = 0; k < 6; k++) {
        const a = s * 6 + k,
          b = s * 6 + ((k + 1) % 6),
          c = b + 6,
          d = a + 6;
        indices.push(a, b, d, b, c, d);
      }
    }
    for (let k = 1; k < 5; k++) {
      indices.push(0, k + 1, k);
      const n = (sections.length - 1) * 6;
      indices.push(n, n + k, n + k + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return mesh(geometry, material, [0, 0, 0]);
  }

  // Floor, monocoque, sculpted nose, and engine cover.
  box([1.44, 0.055, 2.45], [0, 0.19, -0.16], carbon);
  loft(
    [
      [-1.48, 0.19, 0.24, 0.49],
      [-0.85, 0.33, 0.24, 0.65],
      [-0.12, 0.31, 0.24, 0.66],
      [0.46, 0.245, 0.24, 0.54],
      [1.55, 0.15, 0.26, 0.38],
      [1.78, 0.13, 0.25, 0.34],
    ],
    orange
  );
  loft(
    [
      [0.44, 0.13, 0.539, 0.548],
      [1.54, 0.113, 0.379, 0.386],
      [1.77, 0.082, 0.337, 0.347],
    ],
    carbon
  );
  loft(
    [
      [-1.37, 0.14, 0.49, 0.61],
      [-0.81, 0.22, 0.61, 0.9],
      [-0.47, 0.22, 0.63, 0.84],
    ],
    orange
  );
  for (const side of [-1, 1]) {
    const x = side * 0.49;
    loft(
      [
        [-1.21, 0.19, 0.22, 0.42],
        [-0.83, 0.245, 0.22, 0.53],
        [0.1, 0.245, 0.22, 0.54],
        [0.39, 0.2, 0.24, 0.48],
      ],
      body,
      x
    );
    box([0.03, 0.06, 1.3], [side * 0.727, 0.256, -0.36], orange);
    box([0.025, 0.016, 1.26], [side * 0.726, 0.3, -0.36], pale);
    box([0.065, 0.022, 1.13], [side * 0.672, 0.532, -0.34], orange);
    box([0.34, 0.15, 0.019], [x, 0.39, 0.407], black);
    box([0.36, 0.025, 0.025], [x, 0.482, 0.42], orange);
    for (let i = 0; i < 6; i++)
      box([0.25, 0.012, 0.035], [x, 0.536, -0.68 + i * 0.075], carbon, [0, side * 0.17, 0]);
  }

  // Cockpit aperture, seat, headrest, and exposed roll structure.
  const cockpit = mesh(new THREE.SphereGeometry(1, 40, 20), black, [0, 0.659, -0.09]);
  cockpit.scale.set(0.235, 0.023, 0.355);
  box([0.23, 0.18, 0.12], [0, 0.7, -0.35], black, [-0.2, 0, 0]);
  rod([-0.19, 0.65, -0.43], [-0.16, 1.0, -0.48], 0.03, metal);
  rod([0.19, 0.65, -0.43], [0.16, 1.0, -0.48], 0.03, metal);
  rod([-0.16, 1.0, -0.48], [0.16, 1.0, -0.48], 0.03, metal);
  rod([0, 0.66, 0.3], [0, 0.88, 0.08], 0.022, carbon);
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.23, 0.77, -0.42),
    new THREE.Vector3(-0.26, 0.87, -0.12),
    new THREE.Vector3(0, 0.89, 0.13),
    new THREE.Vector3(0.26, 0.87, -0.12),
    new THREE.Vector3(0.23, 0.77, -0.42),
  ]);
  mesh(new THREE.TubeGeometry(haloCurve, 40, 0.024, 8, false), orange, [0, 0, 0]);
  mesh(new THREE.TorusGeometry(0.1, 0.016, 8, 24), metal, [0, 0.69, 0.09], [0.7, 0, 0]);

  // Front and rear wings, endplates, and supporting pylons.
  box([1.92, 0.045, 0.36], [0, 0.19, 1.77], carbon, [-0.04, 0, 0]);
  box([1.83, 0.035, 0.14], [0, 0.27, 1.61], body, [-0.16, 0, 0]);
  box([1.76, 0.025, 0.035], [0, 0.284, 1.53], orange);
  box([1.9, 0.012, 0.022], [0, 0.209, 1.948], orange);
  for (const side of [-1, 1]) {
    box([0.035, 0.26, 0.52], [side * 0.95, 0.27, 1.74], orange);
    mesh(
      new THREE.PlaneGeometry(0.52, 0.26),
      frontPlate,
      [side * 0.968, 0.27, 1.74],
      [0, (side * Math.PI) / 2, 0]
    );
    box([0.69, 0.024, 0.14], [side * 0.562, 0.24, 1.753], carbon, [0.16, 0, 0]);
    box([0.69, 0.017, 0.029], [side * 0.562, 0.26, 1.69], pale, [0.16, 0, 0]);
    box([0.66, 0.025, 0.136], [side * 0.592, 0.319, 1.567], carbon, [0.22, 0, 0]);
    box([0.66, 0.013, 0.035], [side * 0.592, 0.34, 1.51], orange, [0.22, 0, 0]);
    box([0.015, 0.156, 0.38], [side * 0.255, 0.233, 1.66], carbon);
    box([0.08, 0.025, 0.535], [side * 0.96, 0.147, 1.745], carbon);
    box([0.024, 0.08, 0.08], [side * 0.086, 0.236, 1.72], carbon);
    box([0.045, 0.43, 0.1], [side * 0.27, 0.68, -1.46], carbon, [0.16, 0, 0]);
    box([0.035, 0.32, 0.58], [side * 0.83, 0.98, -1.62], orange);
    mesh(
      new THREE.PlaneGeometry(0.58, 0.32),
      rearPlate,
      [side * 0.848, 0.98, -1.62],
      [0, (side * Math.PI) / 2, 0]
    );
    box([0.05, 0.015, 0.59], [side * 0.83, 1.14, -1.62], carbon);
    box([0.057, 0.02, 0.61], [side * 0.83, 0.819, -1.62], carbon);
    box([0.055, 0.075, 0.11], [side * 0.4, 0.68, 0.13], body);
    rod([side * 0.27, 0.55, 0.13], [side * 0.4, 0.66, 0.13], 0.014);
  }
  box([1.65, 0.06, 0.4], [0, 0.94, -1.64], carbon, [-0.1, 0, 0]);
  box([1.62, 0.04, 0.15], [0, 1.065, -1.84], body, [-0.23, 0, 0]);
  box([1.64, 0.025, 0.028], [0, 1.097, -1.84], orange);

  // Four slicks with rim lips, wheel hubs, spokes, and raised tire ribs.
  for (const z of [-1.14, 1.13]) {
    for (const side of [-1, 1]) {
      const x = side * 0.9;
      const width = z < 0 ? 0.34 : 0.29;
      const h = width / 2;
      const profile = [
        [0.2, -h],
        [0.3, -h],
        [0.328, -h + 0.004],
        [0.35, -h + 0.021],
        [0.354, -h + 0.039],
        [0.355, 0],
        [0.354, h - 0.039],
        [0.35, h - 0.021],
        [0.328, h - 0.004],
        [0.3, h],
        [0.2, h],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      mesh(new THREE.LatheGeometry(profile, 64), rubber, [x, 0.355, z], [0, 0, Math.PI / 2]);
      mesh(
        new THREE.CylinderGeometry(0.223, 0.223, width - 0.04, 48),
        carbon,
        [x, 0.355, z],
        [0, 0, Math.PI / 2]
      );
      const faceX = x + side * (width / 2 + 0.004);
      const print = mesh(
        new THREE.PlaneGeometry(0.68, 0.68),
        lettering,
        [faceX, 0.355, z],
        [0, (side * Math.PI) / 2, 0]
      );
      print.castShadow = false;
      print.userData.ignoreDepth = true;
      mesh(
        new THREE.CylinderGeometry(0.235, 0.235, 0.012, 48),
        black,
        [faceX, 0.355, z],
        [0, 0, Math.PI / 2]
      );
      mesh(
        new THREE.TorusGeometry(0.225, 0.014, 8, 48),
        metal,
        [faceX + side * 0.009, 0.355, z],
        [0, Math.PI / 2, 0]
      );
      mesh(new THREE.TorusGeometry(0.314, 0.004, 6, 64), orange, [faceX, 0.355, z], [0, Math.PI / 2, 0]);
      mesh(new THREE.TorusGeometry(0.255, 0.004, 6, 64), body, [faceX, 0.355, z], [0, Math.PI / 2, 0]);
      mesh(
        new THREE.CylinderGeometry(0.039, 0.039, 0.048, 6),
        orange,
        [faceX, 0.355, z],
        [0, 0, Math.PI / 2]
      );
      mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.035, 16),
        metal,
        [faceX, 0.355, z],
        [0, 0, Math.PI / 2]
      );
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        rod(
          [faceX, 0.355 + Math.cos(a) * 0.065, z + Math.sin(a) * 0.065],
          [faceX, 0.355 + Math.cos(a + 0.12) * 0.21, z + Math.sin(a + 0.12) * 0.21],
          0.014,
          metal
        );
      }
      // Two wishbones and a pushrod make the exposed suspension legible.
      for (const y of [0.24, 0.43]) {
        rod([side * 0.24, y, z - 0.25], [side * 0.82, y - 0.03, z], 0.018);
        rod([side * 0.24, y, z + 0.25], [side * 0.82, y - 0.03, z], 0.018);
      }
      rod([side * 0.3, 0.54, z - 0.08], [side * 0.8, 0.26, z], 0.019, metal);
      rod([side * 0.41, 0.46, z - 0.06], [side * 0.52, 0.39, z - 0.04], 0.032, orange);
    }
  }
  // Small fasteners and a rear safety light are enough detail without imported assets.
  for (const z of [0.64, 1.0, 1.33]) {
    for (const side of [-1, 1])
      mesh(new THREE.SphereGeometry(0.009, 8, 6), pale, [side * 0.11, 0.54 - (z - 0.38) * 0.13, z]);
  }
  box([0.13, 0.08, 0.045], [0, 0.38, -1.51], orange);
  return car;
}

function markTexture(name: string, zone = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  if (zone) {
    ctx.fillStyle = 'rgba(255, 91, 46, 0.24)';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#ff6c45';
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, 1008, 240);
  }
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 900 ${name === 'VALE' ? '198' : '224'}px Arial, sans-serif`;
  ctx.fillText(name, 512, 142, 950);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function makeArtwork(layout: Record<string, string>, zone = false) {
  const group = new THREE.Group();
  for (const [sponsor, slot] of Object.entries(layout)) {
    const material = new THREE.MeshBasicMaterial({
      map: markTexture(
        zone ? slot : sponsor === 'Aster' ? 'ASTER' : sponsor === 'Pico' ? 'pico' : 'VALE',
        zone
      ),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    let width = 0.92,
      height = 0.23;
    if (slot === 'N') {
      width = 0.83;
      height = 0.2075;
    }
    if (slot === 'C') {
      width = 0.41;
      height = 0.1025;
    }
    if (slot === 'W') {
      width = 0.8;
      height = 0.2;
    }
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    decal.name = sponsor;
    if (slot === 'L') {
      decal.position.set(0.736, 0.405, -0.34);
      decal.rotation.set(0, Math.PI / 2, 0);
    } else if (slot === 'N') {
      decal.position.set(0, 0.475, 0.97);
      decal.rotation.set(-Math.PI / 2 + 0.146, 0, Math.PI / 2);
    } else if (slot === 'C') {
      decal.position.set(0, 0.593, 0.24);
      decal.rotation.set(-Math.PI / 2 + 0.2, 0, 0);
    } else if (slot === 'W') {
      decal.position.set(0, 0.983, -1.58);
      decal.rotation.set(-Math.PI / 2 - 0.1, 0, 0);
    } else {
      material.map?.dispose();
      material.dispose();
      decal.geometry.dispose();
      continue;
    }
    decal.renderOrder = 1;
    group.add(decal);
  }
  return group;
}
