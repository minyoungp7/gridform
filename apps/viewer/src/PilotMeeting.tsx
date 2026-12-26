import { useState } from 'react';
import { Plus, ClipboardList } from 'lucide-react';
import type { Study, Save } from './pilotModel';
const blank = () => ({ suggestion: '', decision: '', reason: '' });
export default function PilotMeeting({ study, save }: { study: Study; save: Save }) {
  const [rows, setRows] = useState([blank()]);
  const [sending, setSending] = useState(false);
  return (
    <section className="panel">
      <h2>
        <ClipboardList size={18} />
        {study.example ? 'Practice design review' : 'Team design review'}
      </h2>
      <p>
        Compare a similar decision made through the usual process with a repeat comparison in Gridform.
        Keep initial setup separate.
      </p>
      {study.meetings.map((m, i) => (
        <div className="pilot-note" key={i}>
          <b>
            {m.team} · {m.lead} · {new Date(m.at).toLocaleDateString()}
          </b>
          <p>
            Setup {m.setup} min · Usual review {m.usual} min · Repeat {m.repeat} min · {m.violations}{' '}
            hard-rule violations
          </p>
          {m.suggestions.map((r, j) => (
            <p key={j}>
              {r.decision} · {r.suggestion} — {r.reason}
            </p>
          ))}
          <p>Decision · {m.decision}</p>
          <p>Follow-up · {m.followup}</p>
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = Object.fromEntries(new FormData(form));
          setSending(true);
          if (
            await save({
              action: 'meeting',
              ...values,
              setup: Number(values.setup),
              usual: Number(values.usual),
              repeat: Number(values.repeat),
              violations: Number(values.violations),
              confirmed: values.confirmed === 'on',
              suggestions: rows,
            })
          ) {
            form.reset();
            setRows([blank()]);
          }
          setSending(false);
        }}
      >
        <div className="pilot-fields">
          <label>
            Team
            <input name="team" required />
          </label>
          <label>
            Review lead
            <input name="lead" required />
          </label>
        </div>
        <div className="pilot-fields">
          {Object.entries({
            setup: 'Initial setup (min)',
            usual: 'Usual review (min)',
            repeat: 'Repeat comparison (min)',
            violations: 'Hard-rule violations',
          }).map(([key, title]) => (
            <label key={key}>
              {title}
              <input type="number" min={['repeat', 'usual'].includes(key) ? 1 : 0} name={key} required />
            </label>
          ))}
        </div>
        <h3>Suggestions</h3>
        {rows.map((r, i) => (
          <div key={i} className="pilot-fields">
            <label>
              Suggestion {i + 1}
              <input
                value={r.suggestion}
                onChange={(e) =>
                  setRows(rows.map((x, j) => (i === j ? { ...x, suggestion: e.target.value } : x)))
                }
                required
              />
            </label>
            <label>
              Outcome
              <select
                value={r.decision}
                required
                onChange={(e) =>
                  setRows(rows.map((x, j) => (i === j ? { ...x, decision: e.target.value } : x)))
                }
              >
                <option value="">Choose outcome</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            <label>
              Reason
              <input
                value={r.reason}
                onChange={(e) =>
                  setRows(rows.map((x, j) => (i === j ? { ...x, reason: e.target.value } : x)))
                }
                required
              />
            </label>
            {rows.length > 1 && (
              <button
                className="button"
                type="button"
                onClick={() => setRows(rows.filter((_, j) => i !== j))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button type="button" className="button" onClick={() => setRows([...rows, blank()])}>
          <Plus size={15} />
          Add suggestion
        </button>
        <div className="pilot-fields">
          <label>
            Final decision and trade-off
            <textarea name="decision" required />
          </label>
          <label>
            Follow-up and buying interest
            <textarea name="followup" required />
          </label>
        </div>
        {!study.example && (
          <label className="pilot-check">
            <input type="checkbox" name="confirmed" required />
            This record reflects an actual design review with the team.
          </label>
        )}
        <button className="button button-primary" disabled={sending}>
          Record review
        </button>
      </form>
    </section>
  );
}
