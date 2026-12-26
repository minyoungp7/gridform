import { Brand } from './Brand';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  FileUp,
  LockKeyhole,
  ScanLine,
  ShieldCheck,
  Box,
  Camera,
  Layers3,
} from 'lucide-react';
import { request } from './project';
import { IntakeScene } from './components/IntakeScene';
import type { Bundle, Manifest, Options, Report, Snapshot, Version } from './intakeTypes';
import './intake.css';
import Evidence from './Evidence';

const pretty = (v: unknown) => JSON.stringify(v, null, 2);
const sampleVersion: Version = {
  id: 'formula-example',
  project_id: 'Formula 01',
  reviewer: '',
  created_at: '',
};
function read(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Cannot read ' + file.name));
    reader.readAsDataURL(file);
  });
}
async function fromFiles(files: File[]): Promise<Bundle> {
  if (files.reduce((sum, f) => sum + f.size, 0) > 48 * 1024 * 1024)
    throw new Error('Select up to 48 MiB of local files.');
  if (files.length === 1 && files[0].name.endsWith('.json')) {
    const data = JSON.parse(await files[0].text());
    if (!data.project?.manifest || !data.project.model)
      throw new Error('Select an exported project or the manifest together with the GLB, CSV and all PNGs.');
    return data.project;
  }
  function one(ext: string) {
    const found = files.filter((f) => f.name.toLowerCase().endsWith(ext));
    if (found.length !== 1)
      throw new Error('Select exactly one ' + ext + ' file, plus all the other project files.');
    return found[0];
  }
  const manifest = JSON.parse(await one('.json').text());
  const png = files.filter((f) => /\.png$/i.test(f.name));
  const logos = Object.fromEntries(
    await Promise.all(png.map(async (f) => [f.name.slice(0, -4), await read(f)]))
  );
  if (Object.keys(logos).length !== png.length) throw new Error('Duplicate PNG names.');
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(await one('.csv').arrayBuffer());
  return { manifest, model: await read(one('.glb')), logos, csv };
}
function download(data: unknown, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([pretty(data)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const sections = ['Assets', 'Agreements', 'Placements', 'Shots'];
function parts(m: Manifest, csv: string) {
  const { zones, fits, protected: areas, pack, ...assets } = m;
  return [pretty(assets), csv, pretty({ zones, protected: areas, fits }), pretty(pack)];
}
function unpack(inputs: string[], files: Bundle) {
  const parse = (i: number) => {
    try {
      return JSON.parse(inputs[i]);
    } catch {
      throw new Error('Check JSON syntax in ' + sections[i] + '.');
    }
  };
  return {
    model: files.model,
    logos: files.logos,
    csv: inputs[1],
    manifest: { ...parse(0), ...parse(2), pack: parse(3) },
  };
}
export default function Intake() {
  const [versions, setVersions] = useState<Version[]>([]),
    [version, setVersion] = useState<Version>();
  const [bundle, setBundle] = useState<Bundle>(),
    [report, setReport] = useState<Report>();
  const [inputs, setInputs] = useState<string[]>([]);
  const [options, setOptions] = useState<Options>();
  const [layout, setLayout] = useState(0);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [tab, setTab] = useState(0);
  const [reviewer, setReviewer] = useState(''),
    [approved, setApproved] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [shotIndex, setShot] = useState(0),
    [crop, setCrop] = useState(false),
    [pair, setPair] = useState('');
  const [loaded, setLoaded] = useState(false),
    [editing, setEditing] = useState(false);
  const [evidence, setEvidence] = useState(false);
  const started = useRef(false);
  const [dirty, setDirty] = useState(false);
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to open this project.');
    } finally {
      setBusy(false);
    }
  }
  function changed() {
    setOptions(undefined);
    setLayout(0);
    setVersion(undefined);
    setDirty(true);
    setApproved(false);
    setReport(undefined);
    setLoaded(false);
    setPair('');
    setShot(0);
    setCrop(false);
    setNotes({});
    setError('');
  }
  async function check(project: Bundle) {
    const result = await request<Report>('/api/intake/check', project);
    setBundle(project);
    setReport(result);
    setEditing(false);
  }
  async function open(item?: Version, files?: File[]) {
    if (dirty && !window.confirm('Replace the unsaved project in this window?')) return;
    const snapshot = item ? await request<Snapshot>('/api/projects/' + item.id) : undefined;
    const project =
      snapshot?.project ?? (files ? await fromFiles(files) : await request<Bundle>('/api/intake/sample'));
    const fields = parts(project.manifest, project.csv);
    changed();
    setDirty(!!files);
    setBundle(project);
    setInputs(fields);
    setTab(0);
    setReviewer('');
    setEditing(false);
    if (snapshot) {
      setOptions(snapshot.options);
      setReport(snapshot.report);
      setVersion(item);
      setReviewer(snapshot.review.reviewer);
      setApproved(true);
      setNotes(snapshot.review.resolutions);
    } else await check(project);
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void act(async () => {
      const list = await request<Version[]>('/api/projects');
      setVersions(list);
      const example = new URLSearchParams(location.search).has('example');
      await open(example ? undefined : list[0]);
      if (example) setEvidence(true);
    });
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const listener = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [dirty]);
  const m = report && bundle?.manifest,
    shot = m?.pack.shots[shotIndex];
  const review = {
    reviewer: reviewer.trim(),
    fingerprint: report?.fingerprint,
    approved,
    resolutions: notes,
  };
  const unresolved = report?.rows.filter((r) => r.terms && !notes[r.sponsor_id]?.trim()) ?? [];
  async function save() {
    const { version: saved, options: approvedOptions } = await request<{
      version: Version;
      options: Options;
    }>('/api/projects', { project: bundle, review });
    setOptions(approvedOptions);
    setVersion(saved);
    setVersions([saved, ...versions]);
    setDirty(false);
    setPair('');
  }
  if (evidence && report && m)
    return (
      <Evidence
        version={version ?? sampleVersion}
        report={report}
        manifest={m}
        close={() => {
          if (location.search) window.history.replaceState(null, '', '/intake');
          setEvidence(false);
        }}
      />
    );
  const labels = [
    'Body, artwork and permission records',
    'Sponsor CSV · use | between zone IDs',
    'Flat patches and fits · [width, horizontal offset, vertical offset] in mm',
    'Camera records · position in metres, time in ms',
  ];
  return (
    <div className="intake">
      <header>
        <div className="intake-bar">
          <a href="/" aria-label="Gridform home">
            <Brand />
          </a>
          <b>Project intake</b>
          <select
            aria-label="Saved versions"
            value={version?.id ?? (dirty ? 'draft' : 'sample')}
            disabled={busy}
            onChange={(e) => {
              const item = versions.find((v) => v.id === e.target.value);
              void act(() => open(item));
            }}
          >
            {dirty && (
              <option value="draft" disabled>
                Unsaved project
              </option>
            )}
            <option value="sample">Formula 01 · sample</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.project_id} · {new Date(v.created_at).toLocaleString()} · {v.id.slice(0, 6)}
              </option>
            ))}
          </select>
          <label className="button file-button">
            <FileUp size={15} />
            Import files
            <input
              disabled={busy}
              type="file"
              aria-label="Import files"
              multiple
              accept=".glb,.json,.csv,.png"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (files.length) void act(() => open(undefined, files));
              }}
            />
          </label>
          <button
            className="button"
            disabled={!report || busy}
            onClick={() =>
              download(
                { project: bundle, report, ...(version ? { review, version, options } : {}) },
                (m?.project_id ?? 'project') + '-' + (version?.id.slice(0, 8) ?? 'draft') + '.json'
              )
            }
          >
            <ArrowDownToLine size={15} />
            Export bundle
          </button>
        </div>
      </header>
      <main>
        <div className="page-heading">
          <div className="breadcrumbs">
            Local workspace / {version ? 'Saved version' : dirty ? 'Unsaved changes' : 'Sample project'}
          </div>
          <h1>{m?.project_id ?? 'Project intake'}</h1>
          {report && (
            <span className="verified">
              <Check size={14} />
              {version ? 'Reviewed · ' + version.id.slice(0, 8) : 'Geometry checked'}
            </span>
          )}
          {report && !dirty && (
            <button
              className="button button-primary"
              style={{ marginLeft: 'auto' }}
              onClick={() => setEvidence(true)}
            >
              <ScanLine size={16} />
              {version ? 'Frame evidence' : 'Sample evidence'}
            </button>
          )}
        </div>
        <details className="import-guide">
          <summary>How to import a project</summary>
          <p>
            Select one GLB with flat, named meshes and baked transforms, the manifest JSON, a UTF-8 sponsor
            CSV and a transparent RGBA PNG per art ID, all at once. Or select an exported bundle to start a
            new review. The example files are in fixtures/intake. Local files stay on this computer.
          </p>
          {m && (
            <button className="button" onClick={() => download(m, 'manifest.json')}>
              Download manifest
            </button>
          )}
        </details>
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        {busy && <p role="status">Checking local project…</p>}
        {bundle && (
          <div className="intake-grid">
            <div>
              <section className="panel">
                <div className="intake-row">
                  <h2>
                    <ScanLine size={18} />
                    {pair ? 'Single placement' : layout ? 'Alternative ' + layout : 'Baseline'}
                  </h2>
                  {m && (
                    <select
                      aria-label="Camera shot"
                      value={shotIndex}
                      onChange={(e) => setShot(+e.target.value)}
                    >
                      {m.pack.shots.map((s, i) => (
                        <option value={i} key={s.shot_id}>
                          {s.shot_id} · {s.source_kind}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    className={'button ' + (crop ? 'selected' : '')}
                    disabled={!report}
                    aria-pressed={crop}
                    onClick={() => setCrop(!crop)}
                  >
                    Output crop
                  </button>
                </div>
                {shot && report ? (
                  <IntakeScene
                    project={bundle}
                    report={report}
                    shot={shot}
                    crop={crop}
                    layout={options?.layouts[layout]}
                    inspection={pair ? (pair.split('/') as [string, string]) : undefined}
                    onLoaded={setLoaded}
                  />
                ) : (
                  <div className="intake-stage">
                    <p>Check the edited inputs to refresh the car preview.</p>
                  </div>
                )}
                {shot && report && (
                  <div className="intake-row">
                    <select
                      aria-label="Inspect placement"
                      value={pair}
                      onChange={(e) => setPair(e.target.value)}
                    >
                      <option value="">{layout ? 'All layout marks' : 'All baseline marks'}</option>
                      {report.rows.flatMap((r) =>
                        r.eligible.map((z) => (
                          <option key={r.sponsor_id + '/' + z} value={r.sponsor_id + '/' + z}>
                            {r.sponsor_id} · {z}
                          </option>
                        ))
                      )}
                    </select>
                    <p>
                      {shot.source_px.join(' × ')} → {shot.output_px.join(' × ')} ·{' '}
                      {shot.duration_ms ? shot.duration_ms + ' ms' : '1 photo'}
                    </p>
                  </div>
                )}
                {options && report && (
                  <div className="intake-row layouts">
                    <label>
                      Feasible layouts
                      <select
                        aria-label="Feasible layouts"
                        value={layout}
                        onChange={(e) => {
                          setPair('');
                          setLayout(Number(e.target.value));
                        }}
                      >
                        {options.layouts.map((entry, i) => (
                          <option key={i} value={i}>
                            {i ? 'Alternative ' + i : 'Baseline'} ·{' '}
                            {report.rows.map((r) => r.sponsor_id + ' → ' + entry[r.sponsor_id]).join(' / ')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {options.truncated ? 'Partial list. Search limit reached. ' : ''}Checked against fit,
                      eligibility, conflicts and locks. Open Frame evidence for visibility and loss limits.
                    </p>
                  </div>
                )}
              </section>
              <section className="panel intake-review">
                <h2>
                  <ShieldCheck size={18} />
                  Baseline review
                </h2>
                {report &&
                  report.rows.map((r) => (
                    <div key={r.sponsor_id} className="rule">
                      <div>
                        <strong>{r.sponsor_id}</strong> <span>→ {r.baseline_zone}</span>{' '}
                        {r.locked_zone && (
                          <span className="lock-pill">
                            <LockKeyhole size={12} /> Locked to {r.locked_zone}
                          </span>
                        )}
                      </div>
                      <p>
                        CSV row {r.row} · Eligible {r.eligible.join(', ')} · Priority {r.priority} · Loss ≤{' '}
                        {r.max_loss_points} pts
                      </p>
                      {r.terms && (
                        <label>
                          “{r.terms}”
                          <input
                            disabled={busy || !!version}
                            value={notes[r.sponsor_id] ?? ''}
                            placeholder="Record the agreed interpretation"
                            onChange={(e) => {
                              setApproved(false);
                              setDirty(true);
                              setNotes({ ...notes, [r.sponsor_id]: e.target.value });
                            }}
                          />
                        </label>
                      )}
                    </div>
                  ))}
                {version ? (
                  <p role="status">
                    Saved locally by {version.reviewer} · {new Date(version.created_at).toLocaleString()}.
                    Editing inputs starts a separate version.
                  </p>
                ) : (
                  <>
                    <label>
                      Reviewer
                      <input
                        disabled={busy}
                        value={reviewer}
                        onChange={(e) => {
                          setReviewer(e.target.value);
                          setApproved(false);
                        }}
                        placeholder="Your name"
                      />
                    </label>
                    <label className="signoff">
                      <input
                        type="checkbox"
                        disabled={busy || !report || !loaded || !!unresolved.length}
                        checked={approved}
                        onChange={(e) => setApproved(e.target.checked)}
                      />
                      I confirm source permissions, sponsor terms and every eligible placement for this
                      version.
                    </label>
                    {!!unresolved.length && <p>Resolve the quoted terms before signing off.</p>}
                    <button
                      className="button button-primary"
                      disabled={
                        busy || !loaded || !report || !approved || !reviewer.trim() || !!unresolved.length
                      }
                      onClick={() => void act(save)}
                    >
                      Save version
                    </button>
                  </>
                )}
                <p>
                  {version
                    ? 'Open Frame evidence to measure the saved placements and compare layouts.'
                    : 'Save a reviewed version to unlock frame measurement. Demo scores are separate.'}
                </p>
              </section>
            </div>
            <section className="panel intake-data">
              <div className="intake-tabs">
                {sections.map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={i === tab}
                    onClick={() => {
                      setTab(i);
                      setEditing(false);
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="intake-row">
                <h2>
                  {[<Box />, <Layers3 />, <ScanLine />, <Camera />][tab]}
                  {['Source assets', 'Source rows', 'Surface fits', 'Shot pack'][tab]}
                </h2>
                {report && (
                  <button className="button" onClick={() => setEditing(!editing)}>
                    {editing ? 'Close editor' : 'Edit ' + sections[tab].toLowerCase()}
                  </button>
                )}
              </div>
              {!report || editing ? (
                <div className="editor">
                  <label>
                    {labels[tab]}
                    <textarea
                      aria-label={sections[tab] + ' editor'}
                      spellCheck={false}
                      value={inputs[tab]}
                      disabled={busy}
                      onChange={(e) => {
                        changed();
                        setInputs(inputs.map((t, i) => (i === tab ? e.target.value : t)));
                      }}
                    />
                  </label>
                  <button
                    className="button button-primary"
                    disabled={busy}
                    onClick={() => void act(() => check(unpack(inputs, bundle)))}
                  >
                    Check inputs
                  </button>
                  <p>Edits clear the previous review. Recheck all sections before saving.</p>
                </div>
              ) : (
                m && (
                  <>
                    {tab === 0 && (
                      <>
                        <article>
                          <h3>
                            {m.car.version} · {report.mesh_count} meshes
                          </h3>
                          <p>
                            {m.owner} · {m.car.permission}
                          </p>
                          <div className="length">
                            <b>{report.length_mm.toLocaleString()} mm</b>
                            <span>
                              Measured along {m.car.forward} · expected {m.car.length_mm} mm
                            </span>
                          </div>
                          <p>
                            {m.car.units} · {m.car.up} up · Origin {m.car.origin.join(', ')}
                          </p>
                          <code>GLB · {report.model_hash}</code>
                        </article>
                        {Object.entries(report.artwork).map(([id, a]) => (
                          <article key={id}>
                            <div className="art-row">
                              <img src={'data:image/png;base64,' + bundle.logos[id]} alt={id} />
                              <div>
                                <h3>
                                  {id} · v{m.artwork[id].version}
                                </h3>
                                <p>
                                  {a.pixels.join(' × ')} px · Min {m.artwork[id].minimum_mm.join(' × ')} mm
                                </p>
                              </div>
                            </div>
                            <p>{m.artwork[id].permission}</p>
                            <code>{a.sha256}</code>
                          </article>
                        ))}
                      </>
                    )}
                    {tab === 1 && (
                      <article>
                        <p>Source CSV · {report.rows.length} sponsors</p>
                        <pre>{bundle.csv}</pre>
                        <code>Rules · {report.rules_hash}</code>
                      </article>
                    )}
                    {tab === 2 && (
                      <>
                        {Object.entries(m.zones).map(([z, zone]) => (
                          <article key={z}>
                            <h3>
                              {z} · {zone.mesh}
                            </h3>
                            <p>
                              {zone.size_mm.join(' × ')} mm · {zone.clear_mm} mm clear space · Faces{' '}
                              {zone.triangles.join(', ')}
                            </p>
                            <p>
                              Center {zone.center_m.join(', ')} m · Conflicts{' '}
                              {zone.conflicts.join(', ') || 'none'}
                            </p>
                            {report.rows
                              .filter((r) => r.eligible.includes(z))
                              .map((r) => (
                                <button
                                  className={'fit-row ' + (pair === r.sponsor_id + '/' + z ? 'selected' : '')}
                                  key={r.sponsor_id}
                                  onClick={() => setPair(r.sponsor_id + '/' + z)}
                                >
                                  {r.sponsor_id} ·{' '}
                                  {report.placements[r.sponsor_id][z].size_mm
                                    .map((v) => +v.toFixed(2))
                                    .join(' × ')}{' '}
                                  mm <span>Inspect →</span>
                                </button>
                              ))}
                          </article>
                        ))}
                        {m.protected.map((p, i) => (
                          <article key={i}>
                            <h3>Protected · {p.mesh}</h3>
                            <p>
                              Faces {p.triangles.join(', ')} · {p.reason}
                            </p>
                          </article>
                        ))}
                      </>
                    )}
                    {tab === 3 && (
                      <>
                        <article>
                          <h3>{m.pack.id}</h3>
                          <p>{m.pack.permission}</p>
                          <code>Pack · {report.pack_hash}</code>
                        </article>
                        {m.pack.shots.map((s, i) => (
                          <article key={s.shot_id}>
                            <button
                              className={'fit-row ' + (shotIndex === i ? 'selected' : '')}
                              onClick={() => setShot(i)}
                            >
                              {s.shot_id} · {s.source_kind}
                              <span>View →</span>
                            </button>
                            <p>
                              {s.channel} · {s.duration_ms ? s.duration_ms + ' ms' : '1 photo'} ·{' '}
                              {s.vertical_fov_deg}° vertical FOV
                            </p>
                            <p>
                              Source {s.source_px.join(' × ')} · Crop [{s.crop_xywh_px.join(', ')}] · Output{' '}
                              {s.output_px.join(' × ')}
                            </p>
                          </article>
                        ))}
                      </>
                    )}
                    <article>
                      <code>Project · {report.fingerprint}</code>
                    </article>
                  </>
                )
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
