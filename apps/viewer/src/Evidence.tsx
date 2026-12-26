import { Brand } from './Brand';
import { useEffect, useState } from 'react';
import { ArrowLeft, ScanLine, Check, ExternalLink, Camera, ArrowRight } from 'lucide-react';
import { request, signed } from './project';
import type { Manifest, Report, Shot, Version } from './intakeTypes';
import './evidence.css';
import ReviewExport from './ReviewExport';

type Frame = {
  id: string;
  visible_width: number;
  visible_height: number;
  visible_origin: [number, number] | null;
  full_pixels: number;
  visible_pixels: number;
  inside_crop: number;
  coverage: number;
  front_facing: boolean;
  pass: boolean;
  reasons: string[];
  causes: string[];
  change?: 'gain' | 'loss' | 'kept' | 'missed';
  borderline?: boolean;
  reference: string;
  visible: string;
  preview: string;
  reference_rect: number[];
};
type Channel = { total: number; passing: number; score: number };
type Score = { score: number; delta: number; channels: { photo?: Channel; vertical?: Channel } };
type Option = {
  score: number;
  delta: number;
  layout: Record<string, string>;
  sponsors: Record<string, Score>;
  reasons: string[];
};
type Rank = { winner: number; share: number; options: Option[] };
type Variant = {
  shots: Shot[];
  frames: Record<string, Frame[]>;
  combined: Record<string, Frame[][]>;
  ranking: Rank;
  mixes: Rank[];
  changed: number;
};
type Entry = { id: string; created_at: string };
type Run = Entry & {
  example: boolean;
  version: string;
  fingerprint: string;
  share: number;
  status: 'running' | 'complete' | 'blocked' | 'cancelled';
  stage: string;
  done: number;
  total: number;
  hits: number;
  error?: string;
  sensitive: boolean;
  variants: Record<string, Variant>;
  renderer: { chromium: string; three: string; sha256: string; policy: string };
  metric: string;
};
type Media = 'preview' | 'visible' | 'reference';
type Props = { version: Version; report: Report; manifest: Manifest; close: () => void };
const outcomes = { gain: 'Gained', loss: 'Lost', kept: 'Kept', missed: 'Missed both' };
const labels = { preview: 'Color preview', visible: 'Visible mask', reference: 'Full ink' };
const layoutName = (i: number) => (i ? 'Layout ' + i : 'Baseline');
const channels = (s: Score) => {
  const { photo, vertical } = s.channels;
  return [
    vertical && vertical.passing / 1000 + ' / ' + vertical.total / 1000 + ' s',
    photo && photo.passing + ' / ' + photo.total + ' photos',
  ]
    .filter(Boolean)
    .join(' · ');
};
const reason = (frame: Frame) =>
  [...frame.causes, ...frame.reasons].map((s) => s.toLowerCase().replaceAll('_', ' ')).join(' · ');

function View({ frame, media, title, shot }: { frame: Frame; media: Media; title: string; shot: Shot }) {
  const url = '/api/images/' + frame[media];
  const [w, h] = shot.output_px;
  const [x, y] = frame.visible_origin ?? [0, 0];
  return (
    <div className="ev-view">
      <div className="ev-title">
        <strong>{title}</strong>
        <span>{frame.id.replace('/', ' · ')}</span>
        <b className={frame.pass ? 'positive' : 'negative'}>{frame.pass ? 'Pass' : 'Fail'}</b>
      </div>
      <a
        className={'ev-image ' + media}
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label={title + ' ' + labels[media]}
      >
        <div style={{ aspectRatio: w / h, width: 'min(100%, ' + (w / h) * 330 + 'px)' }}>
          <img src={url} alt={labels[media] + ' for ' + frame.id} />
          {media === 'preview' && frame.visible_origin && (
            <i
              style={{
                left: (100 * x) / w + '%',
                top: (100 * y) / h + '%',
                width: (100 * frame.visible_width) / w + '%',
                height: (100 * frame.visible_height) / h + '%',
              }}
            />
          )}
        </div>
        <ExternalLink size={16} />
      </a>
      <div className="ev-meta">
        <div>
          <b>{(frame.coverage * 100).toFixed(1)}%</b>
          <p>Visible ink</p>
        </div>
        <div>
          <b>
            {frame.visible_pixels.toLocaleString()} / {frame.full_pixels.toLocaleString()}
          </b>
          <p>Ink pixels</p>
        </div>
        <div>
          <b>
            {frame.visible_width} × {frame.visible_height}
          </b>
          <p>Bounds in px</p>
        </div>
      </div>
      <p className="ev-reason">
        {frame.front_facing ? 'Front-facing' : 'Facing away'} · {reason(frame) || 'All thresholds met'}
        {frame.borderline ? ' · Near threshold' : ''}
      </p>
      <details>
        <summary>Pixel coordinates and image hash</summary>
        <p>
          Reference tile [{frame.reference_rect.join(', ')}] · {frame.inside_crop} pixels inside crop ·
          Visible origin {frame.visible_origin?.join(', ') ?? 'none'}
        </p>
        <code>SHA-256 · {frame[media]}</code>
      </details>
    </div>
  );
}

function Comparison({ run, report }: { run: Run; report: Report }) {
  const [variant, setVariant] = useState('original'),
    [target, setTarget] = useState<number | undefined>(
      run.example &&
        run.variants.original.combined['1'] &&
        !new URLSearchParams(location.search).has('review')
        ? 1
        : undefined
    ),
    [index, setIndex] = useState(
      run.example
        ? Math.max(
            0,
            run.variants.original.shots.findIndex((s) => s.shot_id === 'approach')
          )
        : 0
    ),
    [who, setWho] = useState(0),
    [media, setMedia] = useState<Media>('preview'),
    [pair, setPair] = useState('');
  const view = run.variants[variant],
    { ranking, combined, shots } = view;
  const selected = target ?? ranking.winner;
  const before = ranking.options[0],
    after = ranking.options[selected];
  const shot = shots[index];
  const a = combined['0'][index][who],
    b = combined[String(selected)][index][who];
  const policy = run.renderer;
  const selectCrop = (key: string) => {
    setVariant(key);
    setTarget(undefined);
    setPair('');
  };
  return (
    <>
      <div className="ev-summary panel">
        <div>
          <p>Recommended at {ranking.share}% video</p>
          <h2>{ranking.winner ? layoutName(ranking.winner) : 'Keep the baseline'}</h2>
        </div>
        <div>
          <p>Team points · baseline to selected</p>
          <strong>
            {before.score.toFixed(2)} <ArrowRight size={16} /> {after.score.toFixed(2)}{' '}
            <span className={after.delta > 0 ? 'positive' : ''}>({signed(after.delta, 2)})</span>
          </strong>
        </div>
        <label>
          Compare against baseline
          <select
            aria-label="Comparison layout"
            value={selected}
            onChange={(e) => setTarget(+e.target.value)}
          >
            {Object.keys(combined).map((k) => (
              <option key={k} value={k}>
                {layoutName(+k)}
                {+k === ranking.winner
                  ? ' · recommended'
                  : ranking.options[+k].reasons.length
                    ? ' · excluded'
                    : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      {after.reasons.length > 0 && (
        <div className="ev-warning">Excluded from recommendation. {after.reasons.join(' ')}</div>
      )}
      <ReviewExport
        key={variant + selected}
        version={run.version}
        run={run.id}
        layout={selected}
        crop={variant}
        sponsors={report.rows.map((r) => r.sponsor_id)}
        shots={shots.map((s) => s.shot_id)}
      />
      <section className="panel ev-inspector">
        <div className="ev-controls">
          <h2>
            <Camera size={17} />
            Frame evidence
          </h2>
          <select aria-label="Evidence sponsor" value={who} onChange={(e) => setWho(+e.target.value)}>
            {report.rows.map((r, i) => (
              <option key={r.sponsor_id} value={i}>
                {r.sponsor_id}
              </option>
            ))}
          </select>
          <select aria-label="Evidence shot" value={index} onChange={(e) => setIndex(+e.target.value)}>
            {shots.map((s, i) => (
              <option key={s.shot_id} value={i}>
                {s.shot_id} · {s.source_kind}
              </option>
            ))}
          </select>
          <div className="ev-modes">
            {(Object.keys(labels) as Media[]).map((k) => (
              <button key={k} aria-pressed={media === k} onClick={() => setMedia(k)}>
                {labels[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="ev-duo">
          <View frame={a} title="Baseline" media={media} shot={shot} />
          <View frame={b} title={selected ? layoutName(selected) : 'Same layout'} media={media} shot={shot} />
        </div>
        <div className="ev-info">
          <p>
            {variant === 'original'
              ? 'Original crop'
              : variant === 'tighter'
                ? 'Tighter crop'
                : 'Looser crop'}{' '}
            · [{shot.crop_xywh_px.join(', ')}] → {shot.output_px.join(' × ')} ·{' '}
            {shot.duration_ms ? shot.duration_ms + ' ms' : '1 photo'}
          </p>
          <p>
            Pass requires front-facing ink, ≥80% coverage and a short edge of ≥
            {Math.ceil(Math.min(...shot.output_px) / 40)} px. Near threshold means within 2 percentage points
            of coverage or 1 px of size.
          </p>
        </div>
      </section>
      <div className="ev-columns">
        <section className="panel ev-list">
          <h2>Shot changes</h2>
          <p>Select a shot to inspect both layouts.</p>
          {report.rows.map((r, i) => (
            <div key={r.sponsor_id} className="ev-line">
              <div>
                <b>
                  {r.sponsor_id} · {before.layout[r.sponsor_id]} → {after.layout[r.sponsor_id]}
                </b>
                <b>{signed(after.sponsors[r.sponsor_id].delta, 2)} pts</b>
              </div>
              <p>
                {channels(before.sponsors[r.sponsor_id])} → {channels(after.sponsors[r.sponsor_id])}
              </p>
              <div className="ev-chips">
                {shots.map((s, j) => {
                  const f = combined[String(selected)][j][i];
                  return (
                    <button
                      key={s.shot_id}
                      className={f.change}
                      aria-pressed={i === who && index === j}
                      onClick={() => {
                        setWho(i);
                        setIndex(j);
                      }}
                    >
                      {s.shot_id} · {outcomes[f.change!]}
                      {f.borderline ? ' *' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <p>* Near a threshold. Counts measure projected visibility, not audience recognition.</p>
        </section>
        <section className="panel ev-list">
          <h2>Sensitivity</h2>
          <p>
            {run.sensitive
              ? 'The recommended layout changes in at least one test.'
              : 'The recommendation holds across the tested scenarios.'}
          </p>
          <h3>Crop size · fixed {run.share}% video</h3>
          {Object.entries(run.variants).map(([key, v]) => (
            <button
              key={key}
              className="ev-choice"
              aria-pressed={key === variant}
              onClick={() => selectCrop(key)}
            >
              <span>
                {key === 'original' ? 'Original' : key === 'tighter' ? '10% tighter' : 'Up to 10% looser'}
                {key !== 'original' ? ' · ' + v.changed + '/' + shots.length + ' changed' : ''}
              </span>
              <b>
                {layoutName(v.ranking.winner)} · {v.ranking.options[v.ranking.winner].score.toFixed(2)}
              </b>
            </button>
          ))}
          <p>Crop centers stay fixed. A full sensor edge can limit expansion.</p>
          <h3>Channel weights · original crop</h3>
          {[run.variants.original.ranking, ...run.variants.original.mixes]
            .sort((a, b) => a.share - b.share)
            .map((r) => (
              <div className="ev-choice" key={r.share}>
                <span>
                  {r.share}% video · {100 - r.share}% photos
                </span>
                <b>
                  {layoutName(r.winner)} · {r.options[r.winner].score.toFixed(2)}
                </b>
              </div>
            ))}
        </section>
      </div>
      <section className="panel ev-list">
        <details>
          <summary>All {ranking.options.length} layouts and protection checks</summary>
          {ranking.options.map((o, i) => (
            <div className="ev-line" key={i}>
              <b>
                {layoutName(i)} · {o.score.toFixed(2)} pts
              </b>
              <p>{report.rows.map((r) => r.sponsor_id + ' → ' + o.layout[r.sponsor_id]).join(' / ')}</p>
              <p>{o.reasons.join(' ') || 'Within all loss limits.'}</p>
            </div>
          ))}
        </details>
        <details>
          <summary>Isolated placement masks</summary>
          <select aria-label="Isolated placement" value={pair} onChange={(e) => setPair(e.target.value)}>
            <option value="">Choose sponsor and slot</option>
            {Object.keys(view.frames).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {pair && (
            <View
              frame={view.frames[pair][index]}
              title={shot.shot_id + ' · single mark'}
              media={media}
              shot={shot}
            />
          )}
        </details>
        <details>
          <summary>Run record · {run.id.slice(0, 8)}</summary>
          <p>
            {new Date(run.created_at).toLocaleString()} · Internal draft · Chromium {policy.chromium} ·
            Three.js {policy.three} · {run.metric}
          </p>
          <p>{policy.policy}</p>
          <code>
            Project {run.fingerprint}
            <br />
            Project version {run.version}
            <br />
            Scenario {run.id}
            <br />
            Build {policy.sha256}
          </code>
          <a href={'/api/evidence/' + run.id} download={'evidence-' + run.id + '.json'}>
            Download measurements
          </a>
        </details>
      </section>
    </>
  );
}

export default function Evidence({ version, report, manifest, close }: Props) {
  const kinds = new Set(manifest.pack.shots.map((s) => s.channel));
  const [share, setShare] = useState(kinds.size === 2 ? 60 : kinds.has('vertical') ? 100 : 0);
  const [history, setHistory] = useState<Entry[]>([]),
    [key, setKey] = useState(''),
    [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    let stopped = false;
    request<Entry[]>('/api/evidence/history/' + version.id)
      .then((list) => {
        if (!stopped) {
          setHistory(list);
          if (list.length) setKey(list[0].id);
          else setBusy(false);
        }
      })
      .catch((e) => {
        setError(e.message);
        setBusy(false);
      });
    return () => {
      stopped = true;
    };
  }, [version.id]);
  useEffect(() => {
    if (!key) return;
    let stopped = false,
      timer: number;
    const read = async () => {
      try {
        const data = await request<Run>('/api/evidence/' + key);
        if (stopped) return;
        if (
          data.status === 'complete' &&
          (data.fingerprint !== report.fingerprint || data.version !== version.id)
        )
          throw new Error('SCENARIO_MISMATCH: reopen the matching version.');
        setRun(data);
        if (data.status === 'running') timer = window.setTimeout(read, 850);
        else {
          setBusy(false);
          setError('');
          if (data.status === 'complete') setShare(data.share);
        }
      } catch (e) {
        if (!stopped) {
          setError((e as Error).message);
          setBusy(false);
        }
      }
    };
    void read();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [key, report, version]);
  async function start() {
    setError('');
    setBusy(true);
    try {
      const next = await request<Run>('/api/evidence', {
        version: version.id,
        fingerprint: report.fingerprint,
        share,
      });
      setRun(next);
      setHistory([next, ...history]);
      setKey(next.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="intake ev">
      <header>
        <div className="intake-bar">
          <a href="/" aria-label="Gridform home">
            <Brand />
          </a>
          <button onClick={close}>
            <ArrowLeft size={16} />
            Project intake
          </button>
          <b>
            {version.project_id} · {version.id === 'formula-example' ? 'Example' : version.id.slice(0, 8)}
          </b>
          {run?.status === 'complete' && (
            <a href={'/pilot?run=' + run.id}>
              Recognition pilot <ExternalLink size={14} />
            </a>
          )}
          {history.length > 0 && (
            <select
              aria-label="Measurement history"
              disabled={busy}
              value={key}
              onChange={(e) => {
                setRun(undefined);
                setBusy(true);
                setError('');
                setKey(e.target.value);
              }}
            >
              {history.map((v) => (
                <option value={v.id} key={v.id}>
                  {new Date(v.created_at).toLocaleString()} · {v.id.slice(0, 6)}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      <main>
        <div className="ev-head">
          <div>
            <p>
              {version.id === 'formula-example'
                ? 'Local example / Fictional sponsors and hypothetical cameras'
                : 'Local workspace / Reviewed by ' + version.reviewer}
            </p>
            <h1>Visibility review</h1>
          </div>
          <label>
            Video share{' '}
            <input
              type="range"
              aria-label="Video share"
              min="0"
              max="100"
              step="1"
              value={share}
              disabled={busy || kinds.size === 1}
              onChange={(e) => setShare(+e.target.value)}
            />
            {share}%
          </label>
          <button className="button button-primary" onClick={start} disabled={busy}>
            <ScanLine size={16} />
            {run?.status === 'blocked' ? 'Retry measurement' : 'Measure frames'}
          </button>
        </div>
        {error && (
          <div role="alert" className="ev-warning">
            {error}
          </div>
        )}
        {!run && !busy && (
          <section className="panel ev-list">
            <h2>
              {report.rows.reduce((n, r) => n + r.eligible.length, 0)} approved placements ·{' '}
              {manifest.pack.shots.length} shots
            </h2>
            <p>
              Measure each logo in isolation, verify complete layouts, then compare crop sizes and channel
              weights. Images and counts stay on this computer.
            </p>
          </section>
        )}
        {busy && (
          <section className="panel ev-list" role="status">
            <h2>{run?.status === 'running' ? run.stage : 'Loading evidence…'}</h2>
            {run?.status === 'running' && (
              <button
                className="button"
                onClick={() => {
                  request('/api/assistant', {
                    version: version.id,
                    name: 'cancel_job',
                    arguments: { job_id: run.id },
                  })
                    .then(() => setError('Cancellation requested. Waiting for the current frame.'))
                    .catch((e) => setError(e.message));
                }}
              >
                Cancel measurement
              </button>
            )}
            {run?.status === 'running' && run.total > 0 && (
              <>
                <progress max={run.total} value={run.done} />
                <p>
                  {run.done} of {run.total} camera renders · {run.hits} cached
                </p>
              </>
            )}
          </section>
        )}
        {run?.status === 'cancelled' && (
          <p className="ev-warning">Measurement cancelled. Completed frames are cached for the next run.</p>
        )}
        {run?.status === 'blocked' && (
          <p className="ev-warning" role="alert">
            Comparison blocked. {run.error}
          </p>
        )}
        {run?.status === 'complete' && (
          <>
            <div className="ev-confirm">
              <Check size={15} />
              Complete layouts match individual masks · {run.share}% video · {100 - run.share}% photos
              {share !== run.share ? ' · Measure again to apply the new share.' : ''}
            </div>
            <Comparison key={run.id} run={run} report={report} />
          </>
        )}
      </main>
    </div>
  );
}
