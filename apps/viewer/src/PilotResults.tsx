import { count } from './pilotModel';
import { useState } from 'react';
import { LockKeyhole, ScanEye } from 'lucide-react';
import { type Partition, type Save, type Case, type Study, type Counts } from './pilotModel';

const rate = (v: number | null) => (v == null ? '—' : (v * 100).toFixed(1) + '%');
const label = (s: string) => s.replaceAll('_', ' ');
function Stats({ counts: c }: { counts: Counts }) {
  return (
    <div className="pilot-stats">
      <div>
        <span>Precision</span>
        <strong>{rate(c.precision)}</strong>
        <span>
          {c.true_pass} / {c.true_pass + c.false_pass} passes identified
        </span>
      </div>
      <div>
        <span>Recall</span>
        <strong>{rate(c.recall)}</strong>
        <span>
          {c.true_pass} / {c.true_pass + c.false_fail} identified marks passed
        </span>
      </div>
      <div>
        <span>False passes</span>
        <strong>{c.false_pass}</strong>
        <span>{c.true_pass} true passes</span>
      </div>
      <div>
        <span>False failures</span>
        <strong>{c.false_fail}</strong>
        <span>{c.true_fail} true failures</span>
      </div>
    </div>
  );
}
function Diagnose({ record: r, save }: { record: Case; save: Save }) {
  const [cause, setCause] = useState(r.diagnosis?.cause ?? 'uncertain'),
    [note, setNote] = useState(r.diagnosis?.note ?? '');
  return (
    <div className="pilot-case">
      <p>
        {r.event} / {r.family} · {r.sponsor} · Predicted {r.pass_predicted ? 'pass' : 'fail'} ·{' '}
        {r.answers.yes ?? 0} identified · {r.answers.no ?? 0} didn’t identify · {r.answers.unsure ?? 0} unsure
      </p>
      <div className="pilot-pair">
        <div>
          <img alt="Study image" src={r.image} />
          Study image
        </div>
        <div>
          <img alt="Measured baseline" src={r.render} />
          Measured baseline
        </div>
      </div>
      <div className="pilot-fields">
        <label>
          Likely cause
          <select value={cause} onChange={(e) => setCause(e.target.value)}>
            {Object.entries({
              uncertain: 'Uncertain',
              alignment: 'Camera alignment',
              threshold: 'Threshold',
              artwork: 'Artwork or surface',
              other: 'Other',
            }).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Diagnostic note
          <input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button
          className="button"
          disabled={!note.trim()}
          onClick={() => void save({ action: 'diagnose', case: r.case, cause, note })}
        >
          Save diagnosis
        </button>
      </div>
      {r.diagnosis && (
        <p>
          Recorded · {r.diagnosis.cause} · {r.diagnosis.note}
        </p>
      )}
    </div>
  );
}
export function Results({
  part,
  held,
  study,
  save,
}: {
  part: Partition;
  held: boolean;
  study: Study;
  save: Save;
}) {
  const [selected, setSelected] = useState(''),
    [filter, setFilter] = useState('issues');
  const c = part.counts;
  if (!c || !part.records || !part.thresholds) return null;
  const issues = part.records.filter(
    (r) => r.outcome.startsWith('false') || r.split || r.outcome === 'unresolved'
  );
  const records = filter === 'issues' ? issues : part.records;
  const record = records.find((r) => r.case === selected) ?? records[0];
  const trial = part.thresholds;
  return (
    <section className="panel">
      <h2>
        <ScanEye size={18} />
        {held ? 'Held-out results' : 'Tuning results'}
      </h2>
      <p>
        {count(part.events, 'event')} · {count(part.shots, 'image')} · {c.total} mark observations ·{' '}
        {trial.coverage}% ink · {trial.edge_tenths / 10}% short edge
      </p>
      <Stats counts={c} />
      <p>
        {c.split} non-unanimous responses · {c.unresolved} without a yes or no majority excluded from
        precision and recall. A dash means there is no denominator.
      </p>
      {held && (
        <div className="pilot-note">
          {study.example
            ? 'Rehearsal only. These results cannot establish field performance.'
            : part.shots < 60
              ? 'Fewer than 60 held-out images. Treat this as an exploratory comparison.'
              : 'Review sample diversity, disagreements and unresolved labels before drawing conclusions.'}{' '}
          Proposed targets are 80% precision and 70% recall. This study cannot change production
          recommendations.
        </div>
      )}
      <div className="pilot-scroll">
        <table>
          <thead>
            <tr>
              {[
                'Shot family',
                'Marks',
                'True pass',
                'False pass',
                'True fail',
                'False fail',
                'Split',
                'Unresolved',
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(part.families ?? {}).map(([key, v]) => (
              <tr key={key}>
                <th>{key}</th>
                {[v.total, v.true_pass, v.false_pass, v.true_fail, v.false_fail, v.split, v.unresolved].map(
                  (n, i) => (
                    <td key={i}>{n}</td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pilot-fields">
        <label>
          Inspect
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setSelected('');
            }}
          >
            <option value="issues">Disagreements ({issues.length})</option>
            <option value="all">All cases ({c.total})</option>
          </select>
        </label>
        {record && (
          <label>
            Shot and mark
            <select value={record.case} onChange={(e) => setSelected(e.target.value)}>
              {records.map((r) => (
                <option key={r.case} value={r.case}>
                  {r.shot} / {r.sponsor} · {label(r.outcome)}
                  {r.diagnosis ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {record && <Diagnose key={record.case} record={record} save={save} />}
    </section>
  );
}

export function LockThresholds({ study, save }: { study: Study; save: Save }) {
  const [coverage, setCoverage] = useState('80'),
    [edge, setEdge] = useState('2.5');
  const [reviewer, setReviewer] = useState(''),
    [reason, setReason] = useState('');
  const criteria = { coverage: Number(coverage), edge_tenths: Number(edge) * 10 };
  const applied = study.sets.tuning.thresholds;
  if (study.freeze)
    return (
      <section className="panel">
        <h2>
          <LockKeyhole size={16} />
          Thresholds locked
        </h2>
        <p>
          {study.freeze.thresholds.coverage}% ink · {study.freeze.thresholds.edge_tenths / 10}% short edge ·{' '}
          {study.freeze.reviewer}
        </p>
        <p>{study.freeze.reason}</p>
      </section>
    );
  if (!applied) return null;
  const valid =
    Number.isInteger(criteria.coverage) &&
    criteria.coverage > 0 &&
    criteria.coverage <= 100 &&
    Number.isInteger(criteria.edge_tenths) &&
    criteria.edge_tenths > 0 &&
    criteria.edge_tenths <= 1000;
  return (
    <section className="panel">
      <h2>
        <LockKeyhole size={16} />
        Choose study thresholds
      </h2>
      <p>
        Test a cutoff on the tuning set only. Locking it opens the next round for all three reviewers and
        cannot be undone.
      </p>
      <div className="pilot-fields">
        <label>
          Visible ink (%)
          <input
            type="number"
            min="1"
            max="100"
            value={coverage}
            onChange={(e) => setCoverage(e.target.value)}
          />
        </label>
        <label>
          Short edge (%)
          <input
            type="number"
            min="0.1"
            step="0.1"
            max="100"
            value={edge}
            onChange={(e) => setEdge(e.target.value)}
          />
        </label>
        <button
          className="button"
          disabled={!valid}
          onClick={() => void save({ action: 'trial', ...criteria })}
        >
          Test on tuning set
        </button>
      </div>
      <div className="pilot-fields">
        <label>
          Decision owner
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
        </label>
        <label>
          Threshold rationale
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button
          className="button button-primary"
          disabled={
            !valid ||
            !reviewer.trim() ||
            !reason.trim() ||
            applied.coverage !== criteria.coverage ||
            applied.edge_tenths !== criteria.edge_tenths
          }
          onClick={() => void save({ action: 'freeze', ...criteria, reviewer, reason })}
        >
          Lock thresholds
        </button>
      </div>
    </section>
  );
}
