import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Columns2,
  Expand,
  Focus,
  Link2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  Smartphone,
  X,
  Bookmark,
  BookmarkCheck,
} from 'lucide-react';
import { CarViewer } from './CarViewer';
import type { InkSample } from './ink';
import type { Layout, Run } from '../types';
import { request, ZONES } from '../project';

const defaultLayout = { Aster: 'L', Pico: 'N', Vale: 'W' };
const presets = [
  { label: 'Head-on', angle: 0 },
  { label: 'Front ¾', angle: 52 },
  { label: 'Side profile', angle: 90 },
  { label: 'Rear ¾', angle: 135 },
];
const viewStore = 'livery-replay:formula-01:views:v1';
function loadViews(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(viewStore) ?? '[]');
    if (Array.isArray(saved)) return saved.filter((a) => Number.isFinite(a) && a >= 0 && a <= 180);
  } catch {
    /* Storage may be unavailable in a private browser session. */
  }
  return [];
}
type Reading = InkSample & { pass: boolean; coverage: number; reasons: string[] };
type FrameResult = { key: string; reading: Reading | null };
function reason(data: Reading) {
  if (!data.front_facing) return 'Facing away';
  if (!data.full_pixels) return 'Edge-on';
  if (!data.inside_crop) return 'Outside crop';
  if (data.reasons.includes('LOW_COVERAGE'))
    return data.inside_crop < data.full_pixels * 0.8 ? 'Cropped' : 'Obstructed';
  if (data.reasons.includes('TOO_SMALL')) return 'Too small';
  return 'Pass';
}

function useReading(key: string) {
  const [sample, setSample] = useState<{ key: string; value: InkSample | null }>();
  const [result, setResult] = useState<FrameResult>();
  const read = useCallback((value: InkSample | null) => setSample({ key, value }), [key]);
  useEffect(() => {
    if (!sample || sample.key !== key) return;
    const value = sample.value;
    if (!value) {
      setResult({ key, reading: null });
      return;
    }
    const { inside_crop, ...pixels } = value;
    let alive = true;
    request<Pick<Reading, 'pass' | 'coverage' | 'reasons'>>('/api/measure', pixels)
      .then((verdict) => {
        if (alive) setResult({ key, reading: { ...value, ...verdict } });
      })
      .catch(() => {
        if (alive) setResult({ key, reading: null });
      });
    return () => {
      alive = false;
    };
  }, [sample, key]);
  return { read, data: result?.key === key ? result.reading : undefined };
}

function InkResult({
  data,
  slot,
  detail,
  playing,
  label,
}: {
  data: Reading | null | undefined;
  slot: string;
  detail: boolean;
  playing: boolean;
  label?: string;
}) {
  return (
    <div className="ink-result">
      <div className="ink-summary">
        <span className="ink-label">
          {label && <b>{label}</b>}
          {ZONES[slot]}
        </span>
        {data ? (
          <>
            <span>
              <strong>{+(data.coverage * 100).toFixed(1)}%</strong> ink visible
            </span>
            <span className={'verdict ' + (data.pass ? 'pass' : 'fail')}>
              {data.pass ? <Check size={13} /> : <X size={13} />} {reason(data)}
            </span>
          </>
        ) : (
          <span>
            {data === null ? 'Measurement unavailable' : playing ? 'Pause to measure' : 'Measuring…'}
          </span>
        )}
      </div>
      {detail && data && (
        <div className="reading-detail">
          <span>
            <b>
              {data.visible_pixels.toLocaleString()} / {data.full_pixels.toLocaleString()}
            </b>{' '}
            pixels of ink visible
          </span>
          <span>
            <b>
              {data.visible_width} × {data.visible_height} px
            </b>{' '}
            visible bounds
          </span>
          <span>
            <b>{data.front_facing ? 'Front-facing' : 'Facing away'}</b>
          </span>
        </div>
      )}
    </div>
  );
}

type Props = {
  run: Run | null;
  proposed: boolean;
  onProposed: (value: boolean) => void;
  expanded: boolean;
  onExpand: (value: boolean) => void;
};
export function Replay({ run, proposed, onProposed, expanded, onExpand }: Props) {
  const [angle, setAngle] = useState(52);
  const [playing, setPlaying] = useState(false);
  const [compare, setCompare] = useState(false);
  const [zones, setZones] = useState(false);
  const [crop, setCrop] = useState(true);
  const [detail, setDetail] = useState(false);
  const [sponsor, setSponsor] = useState('Aster');
  const [saved, setSaved] = useState(loadViews);
  const [temporary, setTemporary] = useState(false);
  const isSaved = saved.includes(angle);
  function saveViews(next: number[]) {
    setSaved(next);
    try {
      localStorage.setItem(viewStore, JSON.stringify(next));
    } catch {
      setTemporary(true);
    }
  }
  const direction = useRef(-1);
  const base = run?.baseline.layout ?? defaultLayout;
  const candidate = run?.candidate?.layout;
  const paired = compare && !!candidate;
  const layout = proposed && candidate ? candidate : base;
  const left: Layout = paired ? base : layout;
  const right: Layout = paired ? candidate : layout;
  const a = useReading([sponsor, left[sponsor], angle, 'left'].join('/'));
  const b = useReading([sponsor, right[sponsor], angle, paired].join('/'));
  const chooseAngle = (value: number) => {
    setPlaying(false);
    setAngle(value);
  };
  useEffect(() => {
    if (!candidate) setCompare(false);
  }, [candidate]);
  useEffect(() => {
    if (!playing) return;
    let frame: number;
    let previous = 0;
    const animate = (now: number) => {
      if (previous) {
        const amount = Math.min(80, now - previous) * 0.016;
        setAngle((value) => Math.max(0, Math.min(180, value + amount * direction.current)));
      }
      previous = now;
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  useEffect(() => {
    if (angle === 0) direction.current = 1;
    if (angle === 180) direction.current = -1;
  }, [angle]);
  const common = {
    angle,
    showZones: zones,
    onAngleChange: chooseAngle,
    highlight: detail ? sponsor : undefined,
  };
  return (
    <section className="replay-panel panel" aria-label="Camera replay viewer">
      <div className="panel-toolbar">
        <div className="view-tabs">
          <button
            aria-pressed={!paired && !proposed}
            className={!paired && !proposed ? 'selected' : ''}
            onClick={() => {
              setCompare(false);
              onProposed(false);
            }}
          >
            Baseline
          </button>
          <button
            aria-pressed={!paired && proposed}
            className={!paired && proposed ? 'selected' : ''}
            onClick={() => {
              setCompare(false);
              onProposed(true);
            }}
            disabled={!candidate}
          >
            Proposed
          </button>
          <button
            aria-pressed={paired}
            className={paired ? 'selected' : ''}
            onClick={() => setCompare(true)}
            disabled={!candidate}
          >
            <Columns2 size={15} />
            Compare
          </button>
        </div>
        <div className="toolbar-icons">
          <span className="linked">
            <Link2 size={14} /> Synced
          </span>
          <button
            title={isSaved ? 'Remove saved view' : 'Save camera view'}
            aria-label={isSaved ? 'Remove saved view' : 'Save camera view'}
            aria-pressed={isSaved}
            onClick={() => {
              setPlaying(false);
              saveViews(isSaved ? saved.filter((a) => a !== angle) : [...saved, angle]);
            }}
          >
            {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>
          <button
            title="Show placement zones"
            aria-label="Show placement zones"
            aria-pressed={zones}
            onClick={() => {
              setZones(!zones);
              setDetail(false);
            }}
          >
            <Box size={17} />
          </button>
          <button
            title="Show crop guide"
            aria-label="Show crop guide"
            aria-pressed={crop}
            onClick={() => setCrop(!crop)}
          >
            <Focus size={17} />
          </button>
          <button
            title={expanded ? 'Restore workspace' : 'Expand viewer'}
            aria-label={expanded ? 'Restore workspace' : 'Expand viewer'}
            aria-pressed={expanded}
            onClick={() => onExpand(!expanded)}
          >
            {expanded ? <Minimize2 size={17} /> : <Expand size={17} />}
          </button>
        </div>
      </div>
      <div className={'viewport-pair ' + (paired ? 'comparison-mode' : '')}>
        <div className="viewport landscape">
          <CarViewer
            {...common}
            layout={left}
            showCrop={crop}
            inspect={zones || playing ? undefined : sponsor}
            onMeasure={a.read}
          />
          <div className="viewport-heading">
            <Camera size={14} />
            {paired ? 'Baseline' : 'Full frame'}
            <span>16:9</span>
          </div>
          <div className="viewport-caption">
            <span className="live-dot" />
            {angle < 20
              ? 'Head-on'
              : angle < 75
                ? 'Front three-quarter'
                : angle < 110
                  ? 'Left profile'
                  : angle > 160
                    ? 'Rear'
                    : 'Rear three-quarter'}
          </div>
        </div>
        <div className={'viewport ' + (paired ? 'landscape' : 'portrait')}>
          <CarViewer
            {...common}
            layout={right}
            portrait={!paired}
            showCrop={paired && crop}
            inspect={!paired || zones || playing ? undefined : sponsor}
            onMeasure={b.read}
          />
          <div className="viewport-heading">
            {paired ? <Camera size={14} /> : <Smartphone size={14} />}
            {paired ? 'Proposed' : 'Portrait'}
            <span>{paired ? '16:9' : '9:16'}</span>
          </div>
          <div className="viewport-caption">{paired ? run?.candidate?.code : '1080 × 1920'}</div>
        </div>
      </div>
      <div className="playback">
        <button
          className="play-button"
          aria-label={playing ? 'Pause camera replay' : 'Play camera replay'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button
          className="icon-button"
          aria-label="Reset camera"
          title="Reset camera"
          onClick={() => {
            direction.current = -1;
            chooseAngle(52);
          }}
        >
          <RotateCcw size={16} />
        </button>
        <div className="scrubber">
          <input
            type="range"
            aria-label="Camera angle"
            min="0"
            max="180"
            step="0.1"
            value={angle}
            onChange={(e) => chooseAngle(+e.target.value)}
            style={{ '--range-fill': (angle / 180) * 100 + '%' } as React.CSSProperties}
          />
        </div>
        <span className="angle-readout">{Math.round(angle).toString().padStart(3, '0')}°</span>
        <div className="shot-presets">
          {presets.map((s) => (
            <button
              key={s.angle}
              aria-pressed={Math.abs(s.angle - angle) < 1}
              onClick={() => chooseAngle(s.angle)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {saved.length > 0 && (
        <div className="saved-views">
          <span>{temporary ? 'This session' : 'Saved views'}</span>
          {saved.map((a, i) => (
            <div key={a}>
              <button aria-pressed={angle === a} onClick={() => chooseAngle(a)}>
                View {i + 1} · {+a.toFixed(1)}°
              </button>
              <button
                aria-label={'Remove view ' + (i + 1)}
                onClick={() => saveViews(saved.filter((v) => v !== a))}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {zones ? (
        <div className="zone-key">
          <Box size={16} />
          {Object.entries(ZONES).map(([id, name]) => (
            <span key={id}>
              <b>{id}</b> {name}
            </span>
          ))}
          <button onClick={() => setZones(false)}>Show logos</button>
        </div>
      ) : (
        <div className="ink-box">
          <div className="ink-bar">
            <div className="ink-select">
              <ScanLine size={17} />
              <select
                aria-label="Sponsor for live portrait check"
                value={sponsor}
                onChange={(e) => setSponsor(e.target.value)}
              >
                {Object.keys(base).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </div>
            <div className="ink-results" aria-label="Live portrait check">
              <InkResult
                data={playing ? undefined : a.data}
                slot={left[sponsor]}
                detail={detail}
                playing={playing}
                label={paired ? 'Baseline' : undefined}
              />
              {paired && (
                <InkResult
                  data={playing ? undefined : b.data}
                  slot={right[sponsor]}
                  detail={detail}
                  playing={playing}
                  label="Proposed"
                />
              )}
            </div>
            <button
              className="ink-toggle"
              aria-label="Portrait measurement details"
              aria-expanded={detail}
              onClick={() => setDetail(!detail)}
            >
              <span>Live crop check</span>
              {detail ? <ChevronUp size={15} /> : <CircleHelp size={15} />}
            </button>
          </div>
          {detail && (
            <p className="ink-details">
              The highlighted mark passes when it faces the camera, at least 80% of its ink survives the crop
              and obstructions, and its short edge spans at least 27 px. This browser measurement applies only
              to the current 3D preview.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
