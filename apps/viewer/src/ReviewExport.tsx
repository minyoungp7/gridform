import { useEffect, useState } from 'react';
import { ArrowDownToLine, ChevronDown, FileCheck2 } from 'lucide-react';
import { request, signed } from './project';
import './reviewExport.css';

type Props = {
  version: string;
  run: string;
  layout: number;
  crop: string;
  sponsors: string[];
  shots: string[];
};
type Result = { comparison_id: string; team_delta: number; excluded: boolean };
type RecordEntry = {
  draft_id: string;
  scope: { comparison_id: string; audience: string; sponsor_id?: string; shot_id?: string };
  reviewer: string;
  decision: 'approved' | 'rejected' | null;
  reviewed_at: string;
  note: string;
};
const reportPath = (id: string) => '/api/reviews/' + id;
const download = (id: string) => (
  <a className="review-download" href={reportPath(id) + '/final'} download>
    <ArrowDownToLine size={15} />
    Download approved report
  </a>
);

export default function ReviewExport({ version, run, layout, crop, sponsors, shots }: Props) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).has('review'));
  const [result, setResult] = useState<Result>();
  const [audience, setAudience] = useState('internal');
  const [sponsor, setSponsor] = useState(sponsors[0]);
  const [shot, setShot] = useState('');
  const [draft, setDraft] = useState<{ id: string; html: string }>();
  const [history, setHistory] = useState<RecordEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const partner = audience === 'partner';
  const historyPath = '/api/reviews/history/' + run;
  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      request<Result>('/api/assistant', {
        version,
        name: 'compare_layouts',
        arguments: { base_run_id: run, candidate_run_id: run, layout_id: layout, crop },
      }),
      request<RecordEntry[]>(historyPath),
    ])
      .then(([data, entries]) => {
        if (active) {
          setResult(data);
          setHistory(entries);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [open, version, run, layout, crop, historyPath]);
  function clear() {
    setDraft(undefined);
    setConfirmed(false);
    setError('');
    setNote('');
    setName('');
  }
  async function preview(entry?: RecordEntry) {
    if (!result) return;
    clear();
    setBusy(true);
    try {
      if (entry) {
        setAudience(entry.scope.audience);
        setSponsor(entry.scope.sponsor_id ?? sponsors[0]);
        setShot(entry.scope.shot_id ?? '');
      }
      const { draft_id } =
        entry ??
        (await request<{ draft_id: string }>('/api/assistant', {
          version,
          name: 'export_preview',
          arguments: {
            comparison_id: result.comparison_id,
            audience,
            sponsor_id: partner ? sponsor : undefined,
            shot_id: shot || undefined,
          },
        }));
      const response = await fetch(reportPath(draft_id) + '/draft');
      if (!response.ok) throw new Error((await response.json()).error.message);
      setDraft({ id: draft_id, html: await response.text() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decide(decision: string) {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/reviews', { draft_id: draft.id, reviewer: name, confirmed, decision, note });
      clear();
      setHistory(await request<RecordEntry[]>(historyPath));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // The base can come from a different compatible run. The candidate, layout and crop identify this review list.
  const entries = history.filter((e) =>
    e.scope.comparison_id.endsWith(':' + run + ':' + layout + ':' + crop)
  );
  return (
    <section className="panel export-review">
      <button className="review-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <FileCheck2 size={18} />
        Review export
        <span>
          {layout ? 'Layout ' + layout : 'Baseline'} · {crop} crop
        </span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="review-body">
          {result && (
            <>
              <p>
                Team change {signed(result.team_delta, 2)} pts ·{' '}
                {result.excluded
                  ? 'Excluded layout. A reviewer can reject this draft or inspect it locally.'
                  : 'A named reviewer must approve each report before final download.'}
              </p>
              <fieldset disabled={busy} className="review-fields">
                <label>
                  Audience
                  <select
                    value={audience}
                    onChange={(e) => {
                      clear();
                      setAudience(e.target.value);
                    }}
                  >
                    <option value="internal">Internal team</option>
                    <option value="partner">One partner</option>
                  </select>
                </label>
                {partner && (
                  <label>
                    Report sponsor
                    <select
                      value={sponsor}
                      onChange={(e) => {
                        clear();
                        setSponsor(e.target.value);
                      }}
                    >
                      {sponsors.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Include a view
                  <select
                    value={shot}
                    onChange={(e) => {
                      clear();
                      setShot(e.target.value);
                    }}
                  >
                    <option value="">Scores only</option>
                    {shots.map((s) => (
                      <option key={s} value={s}>
                        {s} · {partner ? 'isolated mark' : 'full layout'}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="button button-primary" onClick={() => void preview()}>
                  Preview draft
                </button>
              </fieldset>
              <p>
                {partner
                  ? 'Only the selected sponsor’s results appear. Optional images isolate that mark.'
                  : 'Includes all sponsor scores and the team score. Optional images show all marks.'}{' '}
                Nothing is sent automatically.
              </p>
              {draft && (
                <div className="review-pair">
                  <div>
                    <iframe
                      className={shot ? 'with-views' : ''}
                      sandbox=""
                      title="Export draft"
                      srcDoc={draft.html}
                    />
                    <a
                      className="review-download"
                      href={reportPath(draft.id) + '/draft'}
                      download="gridform-draft.html"
                    >
                      <ArrowDownToLine size={15} />
                      Download draft
                    </a>
                  </div>
                  <fieldset disabled={busy} className="review-sign">
                    <h3>Review this draft</h3>
                    <label>
                      Reviewer name
                      <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                    <label>
                      Private review note
                      <textarea
                        rows={3}
                        maxLength={1000}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                    {!result.excluded && (
                      <label className="review-check">
                        <input
                          type="checkbox"
                          checked={confirmed}
                          onChange={(e) => setConfirmed(e.target.checked)}
                        />
                        I checked the audience, results and permission to share all visible artwork, including
                        third-party logos.
                      </label>
                    )}
                    <div>
                      {!result.excluded && (
                        <button
                          className="button button-primary"
                          disabled={!name.trim() || !confirmed}
                          onClick={() => void decide('approved')}
                        >
                          Approve export
                        </button>
                      )}
                      <button
                        className="button"
                        disabled={!name.trim()}
                        onClick={() => void decide('rejected')}
                      >
                        Reject draft
                      </button>
                    </div>
                    <p>Your name and note stay in the local review history.</p>
                  </fieldset>
                </div>
              )}
              {entries.length > 0 && (
                <div className="review-log">
                  <h3>Local review history</h3>
                  {entries.map((e) => (
                    <div key={e.draft_id}>
                      <div>
                        <b>
                          {e.scope.sponsor_id ?? 'Internal team'} · {e.scope.shot_id ?? 'Scores only'}
                        </b>
                        <p>
                          {e.decision
                            ? e.decision +
                              ' by ' +
                              e.reviewer +
                              ' · ' +
                              new Date(e.reviewed_at).toLocaleString()
                            : 'Awaiting review'}
                        </p>
                        {e.note && <p>{e.note}</p>}
                      </div>
                      {e.decision === 'approved'
                        ? download(e.draft_id)
                        : !e.decision && (
                            <button disabled={busy} className="button" onClick={() => void preview(e)}>
                              Open draft
                            </button>
                          )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {!result && !error && <p role="status">Checking evidence…</p>}
          {error && (
            <p role="alert" className="ev-warning">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
