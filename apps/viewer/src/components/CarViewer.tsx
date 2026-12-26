import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { paint, buildCar, makeArtwork } from './model';
import { measureInk, type InkSample } from './ink';

export interface CarViewerProps {
  layout: Record<string, string>;
  /** Degrees around the car: 0 = nose, 90 = left side. */
  angle: number;
  portrait?: boolean;
  showZones?: boolean;
  showCrop?: boolean;
  className?: string;
  onAngleChange?: (angle: number) => void;
  inspect?: string;
  onMeasure?: (sample: InkSample | null) => void;
  highlight?: string;
}

type SceneState = {
  draw: () => void;
  place: (layout: Record<string, string>) => void;
  sample: (name: string) => InkSample | null;
};

function disposeGroup(group: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  group.traverse((object) => {
    const m = object as THREE.Mesh;
    if (m.geometry) geometries.add(m.geometry);
    if (m.material)
      for (const material of Array.isArray(m.material) ? m.material : [m.material]) {
        materials.add(material);
        const map = (material as THREE.MeshStandardMaterial).map;
        if (map) textures.add(map);
      }
  });
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}

export function CarViewer({
  layout,
  angle,
  portrait = false,
  showZones = false,
  showCrop = false,
  className,
  onAngleChange,
  inspect,
  onMeasure,
  highlight,
}: CarViewerProps) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef({ angle, portrait, showZones, onAngleChange, highlight });
  current.current = { angle, portrait, showZones, onAngleChange, highlight };
  const state = useRef<SceneState | null>(null);
  const initialLayout = useRef(layout);
  const [error, setError] = useState(false);
  const [bounds, setBounds] = useState({ width: 0, height: 0, left: 0, top: 0 });
  const layoutKey = JSON.stringify(layout);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setError(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;';
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive illustrative 3D race car. Drag to rotate the synchronized camera.'
    );
    renderer.domElement.setAttribute('role', 'img');
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#191d22');
    scene.fog = new THREE.Fog('#191d22', 5, 13);
    const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 60);
    scene.add(new THREE.HemisphereLight('#d6e4f5', '#25282d', 2.1));
    const key = new THREE.DirectionalLight('#f5f4ed', 4.2);
    key.position.set(3.5, 7, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#9fb5d0', 3.6);
    rim.position.set(-4, 3, -3);
    scene.add(rim);
    const fill = new THREE.DirectionalLight('#ff9677', 0.5);
    fill.position.set(1, 2, -5);
    scene.add(fill);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshStandardMaterial({ color: '#22272d', roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.015;
    ground.receiveShadow = true;
    scene.add(ground);
    const grid = new THREE.GridHelper(32, 64, '#343c44', '#2b3239');
    grid.position.y = -0.013;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.5;
    });
    scene.add(grid);
    const contact = paint(256, 256, (ctx) => {
      const fade = ctx.createRadialGradient(128, 128, 10, 128, 128, 125);
      fade.addColorStop(0, 'rgba(0,0,0,.96)');
      fade.addColorStop(0.5, 'rgba(0,0,0,.65)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 256, 256);
    });
    const shade = new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false });
    for (const [x, z, w, h] of [
      [0, 0, 3, 5],
      [0.9, 1.13, 0.75, 0.84],
      [-0.9, 1.13, 0.75, 0.84],
      [0.9, -1.14, 0.8, 0.84],
      [-0.9, -1.14, 0.8, 0.84],
    ]) {
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(w, h), shade);
      shadow.position.set(x, -0.009, z);
      shadow.rotation.x = -Math.PI / 2;
      scene.add(shadow);
    }
    const car = buildCar();
    scene.add(car);
    let artwork = makeArtwork(initialLayout.current);
    const zones = makeArtwork({ L: 'L', N: 'N', C: 'C', W: 'W' }, true);
    zones.visible = false;
    scene.add(artwork, zones);
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    let viewport = { width: 1, height: 1, left: 0, top: 0 };
    let lastPortrait: boolean | null = null;
    const resize = () => {
      const width = element.clientWidth || 1,
        height = element.clientHeight || 1;
      renderer.setSize(width, height, false);
      const aspect = current.current.portrait ? 9 / 16 : 16 / 9;
      const fittedWidth = Math.min(width, height * aspect);
      const fittedHeight = fittedWidth / aspect;
      viewport = {
        width: fittedWidth,
        height: fittedHeight,
        left: (width - fittedWidth) / 2,
        top: (height - fittedHeight) / 2,
      };
      setBounds(viewport);
    };

    const draw = () => {
      const props = current.current;
      if (lastPortrait !== props.portrait) {
        if (props.portrait) camera.setViewOffset(1920, 1080, 656.25, 0, 607.5, 1080);
        else camera.clearViewOffset();
        lastPortrait = props.portrait;
        resize();
      }
      const radians = (props.angle * Math.PI) / 180;
      camera.position.set(Math.sin(radians) * 5.55, 2.14, Math.cos(radians) * 5.55);
      camera.lookAt(0, 0.48, 0);
      zones.visible = props.showZones;
      artwork.visible = !props.showZones;
      for (const decal of artwork.children) {
        (decal as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>).material.color.set(
          decal.name === props.highlight ? '#80ff5b' : '#ffffff'
        );
      }
      renderer.setViewport(viewport.left, viewport.top, viewport.width, viewport.height);
      renderer.render(scene, camera);
    };
    state.current = {
      draw,
      place(next) {
        scene.remove(artwork);
        disposeGroup(artwork);
        artwork = makeArtwork(next);
        scene.add(artwork);
        draw();
      },
      sample(name) {
        const decal = artwork.getObjectByName(name);
        if (!(decal instanceof THREE.Mesh) || renderer.getContext().isContextLost()) return null;
        return measureInk(renderer, camera, car, decal);
      },
    };
    const observer = new ResizeObserver(() => {
      resize();
      draw();
    });
    observer.observe(element);
    draw();
    let dragging = false;
    let startX = 0;
    let startAngle = 0;
    const down = (event: PointerEvent) => {
      if (!current.current.onAngleChange) return;
      dragging = true;
      startX = event.clientX;
      startAngle = current.current.angle;
      renderer.domElement.setPointerCapture(event.pointerId);
      renderer.domElement.style.cursor = 'grabbing';
    };
    const move = (event: PointerEvent) => {
      if (dragging)
        current.current.onAngleChange?.(
          Math.max(0, Math.min(180, startAngle + (event.clientX - startX) * 0.4))
        );
    };
    const up = () => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);
    renderer.domElement.style.cursor = current.current.onAngleChange ? 'grab' : 'default';
    return () => {
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', up);
      disposeGroup(scene);
      key.shadow.map?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      state.current = null;
    };
  }, []);

  useEffect(() => {
    state.current?.place(layout);
  }, [layoutKey]);

  useEffect(() => {
    state.current?.draw();
  }, [angle, portrait, showZones, highlight]);

  // Read back pixels only once the camera settles. Scrubbing stays responsive
  // and a result can never describe a different view from the one on screen.
  useEffect(() => {
    if (!inspect || !onMeasure) return;
    const timer = window.setTimeout(() => {
      try {
        onMeasure(state.current?.sample(inspect) ?? null);
      } catch (err) {
        console.error('Ink measurement failed', err);
        onMeasure(null);
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [inspect, angle, layoutKey, onMeasure, portrait]);

  const cropWidth = (bounds.width * 81) / 256;
  return (
    <div
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#191d22',
      }}
    >
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {showCrop && !portrait && !error && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            pointerEvents: 'none',
            top: bounds.top,
            left: bounds.left + (bounds.width - cropWidth) / 2,
            width: cropWidth,
            height: bounds.height,
            borderLeft: '1px dashed rgba(255,255,255,.8)',
            borderRight: '1px dashed rgba(255,255,255,.8)',
            boxShadow: '0 0 0 100vmax rgba(4, 8, 12, .16)',
          }}
        >
          <span
            className="crop-label"
            style={{
              position: 'absolute',
              top: 12,
              left: 10,
              color: '#d7dce0',
              fontSize: 9,
              letterSpacing: 1.5,
              fontFamily: 'monospace',
              whiteSpace: 'nowrap',
            }}
          >
            9:16 CROP
          </span>
        </div>
      )}
      {error && (
        <div
          role="status"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeContent: 'center',
            color: '#c8cdd2',
            textAlign: 'center',
            padding: 24,
            fontSize: 13,
          }}
        >
          3D preview unavailable.
          <br />
          Enable WebGL to explore the car.
          <br />
          Scoring remains available.
        </div>
      )}
    </div>
  );
}

export default CarViewer;
