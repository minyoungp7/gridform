import { Brand } from './Brand';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Box,
  Camera,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Columns2,
  Focus,
  Layers3,
  LockKeyhole,
  RefreshCcw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Video,
  X,
} from 'lucide-react';
import { Results } from './components/Results';
import { Replay } from './components/Replay';
import { INITIAL, ZONES, COLORS, signed, same, request, hosted } from './project';
import type { Project, Run, Scenario } from './types';

export default function App() {
  const [tab, setTab] = useState('replay');
  const [project, setProject] = useState<Project | null>(null);
  const [scenario, setScenario] = useState<Scenario>(INITIAL);
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [lossText, setLossText] = useState(String(INITIAL.max_loss_points));
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [proposed, setProposed] = useState(false);
  const [modal, setModal] = useState<'help' | 'export' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const initialized = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const validLoss =
    lossText.trim() !== '' && Number.isFinite(+lossText) && +lossText >= 0 && +lossText <= 100;
  const dirty = !validLoss || (!!run && !same(run.scenario, scenario));
  function restoreScenario(next: Scenario) {
    setScenario(next);
    setLossText(String(next.max_loss_points));
  }

  async function loadProject() {
    setBusy(true);
    setError('');
    try {
      const [model, saved] = await Promise.all([
        request<Project>('/api/project'),
        request<{ runs: Run[] }>('/api/runs'),
      ]);
      setProject(model);
      const latest = saved.runs[0];
      if (latest) {
        setRun(latest);
        restoreScenario(latest.scenario);
        setBusy(false);
      } else await optimize(model.default_scenario, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cannot open the local project.');
      setBusy(false);
    }
  }

  async function optimize(next: Scenario, initial = false) {
    setBusy(true);
    setError('');
    try {
      const result = await request<Run>('/api/optimize', next);
      setRun(result);
      if (!initial) {
        setProposed(!!result.candidate && result.candidate.code !== result.baseline.code);
        setTab('replay');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cannot reach the local project service.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void loadProject();
  }, []);
  useEffect(() => {
    if (tab === 'history')
      request<{ runs: Run[] }>('/api/runs')
        .then((result) => setHistory(result.runs))
        .catch((e) => setError(e.message));
  }, [tab, run?.run_id]);
  useEffect(() => {
    if (!modal) return;
    const prior = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModal(null);
      if (event.key === 'Tab') {
        const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button, a, input, select, [tabindex="0"]'
        );
        if (!controls?.length) return;
        const first = controls[0],
          last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', listener);
    return () => {
      document.removeEventListener('keydown', listener);
      prior?.focus();
    };
  }, [modal]);
  const update = (values: Partial<Scenario>) => setScenario((s) => ({ ...s, ...values }));
  const download = () => {
    if (!run) return;
    const blob = new Blob([JSON.stringify({ title: 'Gridform — Internal draft review', ...run }, null, 2)], {
      type: 'application/json',
    });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `gridform-${run.run_id}-internal-draft.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    setModal(null);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={() => setTab('replay')} aria-label="Gridform home">
            <Brand />
          </button>
          <nav aria-label="Workspace navigation">
            <button className={tab === 'replay' ? 'active' : ''} onClick={() => setTab('replay')}>
              <ScanLine size={17} />
              Camera replay
            </button>
            <button className={tab === 'deals' ? 'active' : ''} onClick={() => setTab('deals')}>
              <Layers3 size={17} />
              Deal sheet
            </button>
            <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
              <Clock3 size={17} />
              Run history
            </button>
          </nav>
          <div className="topbar-actions">
            <button
              className="icon-button"
              title="How replay works"
              aria-label="How replay works"
              onClick={() => setModal('help')}
            >
              <CircleHelp size={19} />
            </button>
            <button
              className="button button-white"
              onClick={() => setModal('export')}
              disabled={!run || busy || dirty}
              title={dirty ? 'Run the edited brief before exporting' : 'Download an internal review draft'}
            >
              <ArrowDownToLine size={15} />
              Export review
            </button>
          </div>
        </div>
      </header>
      <div className="main-shell">
        <main>
          <div className="page-heading">
            <div className="breadcrumbs">
              Demo garage <ChevronRight size={13} />
              <span>Formula 01</span>
            </div>
            <h1>{tab === 'replay' ? 'Camera replay' : tab === 'deals' ? 'Deal sheet' : 'Run history'}</h1>
            <span className="demo-tag">Demo project</span>
            {!hosted && (
              <a href="/intake" className="intake-link">
                <Box size={15} />
                Project intake
                <ArrowUpRight size={14} />
              </a>
            )}{' '}
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>
                {error} {hosted ? 'Please retry.' : 'Start the project service and retry.'}
              </span>
              <button onClick={() => void (project ? optimize(scenario) : loadProject())}>Retry</button>
            </div>
          )}
          {tab === 'replay' && (
            <>
              <div className={`studio-grid ${expanded ? 'expanded' : ''}`}>
                <Replay
                  run={run}
                  proposed={proposed}
                  onProposed={setProposed}
                  expanded={expanded}
                  onExpand={setExpanded}
                />
                <aside className="brief-panel panel">
                  <div className="brief-heading">
                    <h2>
                      <SlidersHorizontal size={18} />
                      Scenario
                    </h2>
                    <button
                      className="icon-button"
                      title="Reset brief to defaults"
                      aria-label="Reset brief to defaults"
                      onClick={() => restoreScenario(INITIAL)}
                    >
                      <RefreshCcw size={15} />
                    </button>
                  </div>
                  <div className="brief-content">
                    <div className="control-label">
                      <label htmlFor="mix">Content mix</label>
                      <span>Channel weights</span>
                    </div>
                    <div className="mix-values">
                      <div>
                        <Video size={16} />
                        <b>
                          {scenario.vertical_share}
                          <small>%</small>
                        </b>
                        <span>Vertical video</span>
                      </div>
                      <div>
                        <Camera size={16} />
                        <b>
                          {100 - scenario.vertical_share}
                          <small>%</small>
                        </b>
                        <span>Photos</span>
                      </div>
                    </div>
                    <input
                      id="mix"
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={scenario.vertical_share}
                      onChange={(e) => update({ vertical_share: +e.target.value })}
                      style={{ '--range-fill': `${scenario.vertical_share}%` } as React.CSSProperties}
                    />
                    <div className="sample-caption">20 video seconds · 10 photos</div>
                    <div className="rule-divider" />
                    <div className="control-label">
                      <span>Sponsor protections</span>
                      <ShieldCheck size={14} />
                    </div>
                    <label className="form-field" htmlFor="loss">
                      Allowed score loss{' '}
                      <div className="number-input">
                        <input
                          id="loss"
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={lossText}
                          aria-invalid={!validLoss}
                          onChange={(e) => {
                            setLossText(e.target.value);
                            update({ max_loss_points: +e.target.value });
                          }}
                        />
                        <span>pts / sponsor</span>
                      </div>
                    </label>
                    <label className="form-field" htmlFor="photo-min">
                      Aster photo minimum
                      <select
                        id="photo-min"
                        value={scenario.photo_min}
                        onChange={(e) => update({ photo_min: +e.target.value })}
                      >
                        {![0, 50, 70, 80, 90].includes(scenario.photo_min) && (
                          <option value={scenario.photo_min}>{scenario.photo_min}%</option>
                        )}
                        <option value="0">No minimum</option>
                        <option value="50">50% · 5 of 10 photos</option>
                        <option value="70">70% · 7 of 10 photos</option>
                        <option value="80">80% · 8 of 10 photos</option>
                        <option value="90">90% · 9 of 10 photos</option>
                      </select>
                    </label>
                    <div className="locked-rule">
                      <LockKeyhole size={13} />
                      <b>Vale</b> stays on the rear wing
                      <Check size={13} />
                    </div>
                    <label className="freeze-rule">
                      <input
                        type="checkbox"
                        checked={scenario.locked}
                        onChange={(e) => update({ locked: e.target.checked })}
                      />{' '}
                      Freeze baseline placements
                    </label>
                  </div>
                  <div className="brief-footer">
                    <button
                      className="button button-primary"
                      onClick={() => void optimize(scenario)}
                      disabled={busy || !validLoss}
                    >
                      {busy ? 'Comparing…' : 'Optimize layout'}
                      <ArrowRight size={16} />
                    </button>
                    <span role="status">
                      {!validLoss
                        ? 'Enter a loss limit from 0 to 100.'
                        : busy
                          ? 'Checking eligible layouts…'
                          : dirty
                            ? 'Run again to apply changes'
                            : run
                              ? 'All eligible placements checked'
                              : 'No comparison available'}
                    </span>
                  </div>
                </aside>
              </div>
              <div className="evidence-note">
                <span className="synthetic-pill">Synthetic scores</span>
                <span>
                  Scores below use fictional sample counts. The live crop check measures only the frame above.
                </span>
                <button onClick={() => setModal('help')}>
                  How it works <ArrowUpRight size={13} />
                </button>
              </div>
              {run && (
                <Results
                  key={run.run_id}
                  run={run}
                  busy={busy}
                  dirty={dirty}
                  onMix={(share) => {
                    const next = { ...scenario, vertical_share: share };
                    setScenario(next);
                    void optimize(next);
                  }}
                />
              )}
              {!run && !error && <div className="loading-state">Starting the local scoring engine…</div>}
            </>
          )}

          {tab === 'deals' && (
            <section className="panel deals-panel">
              <div className="section-title">
                <div>
                  <h2>Placement commitments</h2>
                  <p>Each sponsor occupies one of its eligible positions.</p>
                </div>
                <span className="synthetic-pill">DEMO RULESET v1</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Sponsor</th>
                      <th>Priority</th>
                      <th>Eligible zones</th>
                      <th>Baseline</th>
                      <th>Commitment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(project?.sponsors || []).map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div className="sponsor-cell">
                            <span className="sponsor-logo" style={{ background: COLORS[s.id] }}>
                              {s.id[0]}
                            </span>
                            <b>{s.id}</b>
                          </div>
                        </td>
                        <td>{s.priority}</td>
                        <td>
                          <div className="zone-pills">
                            {s.eligible_zones.map((z) => (
                              <span key={z}>{ZONES[z]}</span>
                            ))}
                          </div>
                        </td>
                        <td>{ZONES[s.baseline_zone]}</td>
                        <td>
                          {s.locked_zone ? (
                            <span className="lock-pill">
                              <LockKeyhole size={12} />
                              Locked to {ZONES[s.locked_zone]}
                            </span>
                          ) : (
                            <span>Movable within eligible zones</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="deal-explanation">
                <ShieldCheck size={20} />
                <div>
                  <h3>Deal terms come first.</h3>
                  <p>
                    One sponsor per slot. Vale stays on the wing. Priority sets each sponsor’s weight in the
                    team score. The current brief allows up to {scenario.max_loss_points} blended points of
                    loss per sponsor. The photo minimum applies separately.
                  </p>
                </div>
              </div>
              <div className="deal-explanation">
                <Box size={20} />
                <div>
                  <h3>Demo artwork</h3>
                  <p>
                    This prototype uses an original procedural car and fictional marks. These example
                    positions have no verified dimensions or production approval.
                  </p>
                </div>
              </div>
              <button className="button button-primary back-button" onClick={() => setTab('replay')}>
                Explore the placements
                <ArrowRight size={15} />
              </button>
            </section>
          )}

          {tab === 'history' && (
            <section className="panel">
              <div className="section-title">
                <div>
                  <h2>
                    Saved comparisons <span>{history.length} RUNS</span>
                  </h2>
                  <p>Reopen one of the 50 most recent local drafts.</p>
                </div>
                <Clock3 size={18} />
              </div>
              {history.length === 0 ? (
                <div className="empty-state">
                  No comparisons saved yet. Run a comparison in Camera replay.
                </div>
              ) : (
                <div className="history-list">
                  {history.map((h) => (
                    <button
                      className="history-row"
                      key={h.run_id}
                      onClick={() => {
                        setRun(h);
                        restoreScenario(h.scenario);
                        setTab('replay');
                        setProposed(!!h.candidate && h.candidate.code !== h.baseline.code);
                      }}
                    >
                      <div className="history-symbol">
                        <Columns2 size={18} />
                      </div>
                      <div>
                        <b>
                          {h.scenario.vertical_share}% video / {100 - h.scenario.vertical_share}% photos
                        </b>
                        <small>
                          {h.run_id} · {new Date(h.created_at).toLocaleString()}
                        </small>
                        <small>
                          Photo min {h.scenario.photo_min}% · Loss limit {h.scenario.max_loss_points} pts
                          {h.scenario.locked ? ' · Frozen' : ''}
                        </small>
                      </div>
                      <span>
                        {h.status === 'infeasible'
                          ? 'Infeasible'
                          : `${h.baseline.code} → ${h.candidate?.code}`}
                      </span>
                      <span className="history-delta">
                        {h.team_delta !== null ? `${signed(h.team_delta, 2)} pts` : '—'}
                      </span>
                      <span className="draft-tag">DRAFT</span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
          <footer className="page-footer">
            <span>GRIDFORM</span>
            <span>Visibility estimates exclude audience reach and brand recall.</span>
            <span>{hosted ? 'INTERACTIVE DEMO' : 'LOCAL PROTOTYPE'} · v0.1</span>
          </footer>
        </main>
      </div>
      {modal && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div
            ref={dialogRef}
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close icon-button"
              aria-label="Close dialog"
              onClick={() => setModal(null)}
            >
              <X size={20} />
            </button>
            <div className="modal-icon">
              {modal === 'help' ? <Focus size={24} /> : <ArrowDownToLine size={24} />}
            </div>
            <div className="eyebrow">{modal === 'help' ? 'CAMERA REPLAY' : 'LOCAL FILE · INTERNAL USE'}</div>
            <h2 id="modal-title">
              {modal === 'help' ? 'Two ways to check visibility' : 'Export a review draft.'}
            </h2>
            {modal === 'help' ? (
              <>
                <p>
                  The camera panels show the same original 3D model and camera, with a centered 9:16 crop.
                  Drag the car, use a preset, or play the orbit to explore framing.
                </p>
                <p>
                  The bookmark saves the current angle in this browser. The live check compares the projected
                  ink with the pixels that remain after cropping and occlusion. It runs on this demo car. The
                  optimizer uses a separate fictional sample of 20 video seconds and 10 photos.
                </p>
                <div className="modal-callout">
                  <b>What the optimizer checks</b>
                  <ul>
                    <li>Eligible, exclusive placements and Vale’s wing lock</li>
                    <li>A per-sponsor loss limit against the current baseline</li>
                    <li>Aster’s separate minimum photo score</li>
                    <li>Exact ties favor fewer placement changes</li>
                  </ul>
                </div>
                <p>
                  No per-frame records exist for the fictional sample. These results are for design
                  exploration only.
                </p>
                <button className="button button-primary" onClick={() => setModal(null)}>
                  Back to the replay
                  <ArrowRight size={15} />
                </button>
              </>
            ) : (
              <>
                <p>
                  Download this comparison as JSON, including the scenario, baseline, proposed layout, sponsor
                  deltas, rejected alternatives, and run ID.
                </p>
                <div className="modal-callout">
                  <b>INTERNAL DRAFT · SYNTHETIC COUNTS</b>
                  <p>
                    This is an unapproved workflow demonstration. It contains all fictional sponsors’ results.
                    Partner previews and production sign-off are not available in this prototype.
                  </p>
                </div>
                <div className="export-summary">
                  <span>Run</span>
                  <code>{run?.run_id}</code>
                  <span>Status</span>
                  <b>{run?.status === 'infeasible' ? 'No feasible layout' : 'Pending human review'}</b>
                </div>
                <button className="button button-primary" onClick={download}>
                  <ArrowDownToLine size={16} />
                  Download internal draft
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
