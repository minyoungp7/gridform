import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { populate, positionCamera } from '../projectScene';
import type { Bundle, Report, Shot } from '../intakeTypes';

type Props = {
  project: Bundle;
  report: Report;
  shot: Shot;
  crop: boolean;
  layout?: Record<string, string>;
  inspection?: [string, string];
  onLoaded: (ok: boolean) => void;
};
type Stage = {
  scene: T.Scene;
  renderer: T.WebGLRenderer;
  camera: T.PerspectiveCamera;
  marks: Map<string, T.Mesh>;
};

function draw(stage: Stage, props: Props) {
  const { scene, renderer, camera, marks } = stage;
  const { shot, crop, report, inspection } = props;
  positionCamera(camera, shot, crop);
  for (const [pair, mesh] of marks) {
    const [s, z] = pair.split('/');
    mesh.visible = inspection
      ? inspection[0] === s && inspection[1] === z
      : (props.layout ?? report.baseline)[s] === z;
  }
  const canvas = renderer.domElement;
  if (canvas.clientWidth && canvas.clientHeight)
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.render(scene, camera);
}
export function IntakeScene(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const latest = useRef(props);
  const [error, setError] = useState('');
  const { project, report, shot, crop, onLoaded } = props;
  useEffect(() => {
    latest.current = props;
    if (stage.current) draw(stage.current, props);
  }, [props]);
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    let renderer: T.WebGLRenderer | undefined;
    const scene = new T.Scene();
    const dispose = () =>
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          for (const mat of [o.material].flat()) {
            mat.map?.dispose();
            mat.dispose();
          }
        }
      });
    async function load() {
      const { marks } = await populate(scene, project, report);
      if (cancelled) {
        dispose();
        return;
      }
      renderer = new T.WebGLRenderer({ canvas: canvas.current!, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      stage.current = { scene, camera: new T.PerspectiveCamera(30, 1, 0.005, 10000), renderer, marks };
      draw(stage.current, latest.current);
      observer = new ResizeObserver(() => {
        if (stage.current) draw(stage.current, latest.current);
      });
      observer.observe(canvas.current!);
      onLoaded(true);
    }
    setError('');
    onLoaded(false);
    load().catch((e) => {
      if (!cancelled) setError(e.message || 'Cannot preview these assets.');
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      stage.current = null;
      dispose();
      renderer?.dispose();
    };
  }, [project, report, onLoaded]);
  const [sw, sh] = shot.source_px,
    [x, y, w, h] = shot.crop_xywh_px;
  const aspect = crop ? shot.output_px[0] / shot.output_px[1] : sw / sh;
  return (
    <div className="intake-stage">
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <div
          style={{ aspectRatio: aspect, width: 'min(100%, ' + aspect * 390 + 'px)', position: 'relative' }}
        >
          <canvas ref={canvas} aria-label="Imported car preview" />
          {!crop && (w !== sw || h !== sh) && (
            <div
              className="crop-boundary"
              style={{
                left: (x / sw) * 100 + '%',
                top: (y / sh) * 100 + '%',
                width: (w / sw) * 100 + '%',
                height: (h / sh) * 100 + '%',
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
