import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronRight,
  Gauge,
  LockKeyhole,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Run } from '../types';
import { COLORS, ZONES, signed } from '../project';

function ScoreDetail({ run, sponsor }: { run: Run; sponsor: string }) {
  const original = run.baseline.sponsors.find((row) => row.id === sponsor)!;
  const choice = run.candidate?.sponsors.find((row) => row.id === sponsor);
  const v = run.scenario.vertical_share;
  return (
    <>
      {[original, choice].map(
        (row, i) =>
          row && (
            <span key={i} className="calculation">
              <b>{ZONES[row.zone]}</b> · Video {row.vertical_score}% × {v}% + photos {row.photo_score}% ×{' '}
              {100 - v}% = <b>{row.blended_score} points</b>
            </span>
          )
      )}
      These fictional counts have no individual frames. The limit is {run.scenario.max_loss_points} blended
      points below baseline.
    </>
  );
}

function describe(run: Run) {
  if (!run.candidate)
    return {
      title: 'No placement meets the photo minimum.',
      explanation: `Aster passes at most ${run.baseline.sponsors[0].photo_passes} of ${run.baseline.sponsors[0].photo_total} photos. Reduce its photo minimum to ${run.baseline.sponsors[0].photo_score}% or below.`,
    };
  const moved = run.sponsor_deltas.filter((d) => d.to_zone !== d.from_zone);
  if (!moved.length)
    return {
      title: 'Keep the baseline layout.',
      explanation: run.scenario.locked
        ? 'All placements are frozen. The comparison preserves the current artwork.'
        : 'No other eligible layout improves the team score while respecting this brief.',
    };
  const format = new Intl.ListFormat('en', { type: 'conjunction' });
  const changes = moved.map((d) => d.id + ' to the ' + ZONES[d.to_zone].toLowerCase());
  const count = (value: number, singular: string, plural: string) =>
    (value > 0 ? 'gains ' : 'loses ') + Math.abs(value) + ' ' + (Math.abs(value) === 1 ? singular : plural);
  const explanation = moved
    .map((d) => {
      const details = [];
      if (d.vertical_seconds)
        details.push(count(d.vertical_seconds, 'passing video second', 'passing video seconds'));
      if (d.photo_count) details.push(count(d.photo_count, 'photo pass', 'photo passes'));
      return d.id + ' ' + (details.length ? format.format(details) : 'keeps its pass counts') + '.';
    })
    .join(' ');
  return { title: 'Move ' + format.format(changes) + '.', explanation };
}

type ResultProps = { run: Run; busy: boolean; dirty: boolean; onMix: (mix: number) => void };
export function Results({ run, busy, dirty, onMix }: ResultProps) {
  const [selectedSponsor, setSelectedSponsor] = useState<string | null>(null);
  const [lossesOnly, setLossesOnly] = useState(false);
  const moved = run.candidate && run.candidate.code !== run.baseline.code;
  const { title, explanation } = describe(run);
  return (
    <>
      <section
        className={`result-banner ${run.status === 'infeasible' ? 'infeasible' : ''}`}
        aria-live="polite"
      >
        <div className="result-icon">
          {run.status === 'infeasible' ? (
            <ShieldCheck size={22} />
          ) : moved ? (
            <Sparkles size={22} />
          ) : (
            <CheckCheck size={22} />
          )}
        </div>
        <div className="result-copy">
          <div className="eyebrow">
            {dirty
              ? 'PREVIOUS BRIEF · RECOMPUTE TO UPDATE'
              : run.status === 'infeasible'
                ? 'NO FEASIBLE LAYOUT'
                : moved
                  ? 'RECOMMENDED LAYOUT'
                  : 'KEEP THE CURRENT LAYOUT'}
          </div>

          <h2>{title}</h2>
          <p>{explanation}</p>
        </div>
        <div className="team-result">
          <span>WEIGHTED TEAM SCORE</span>
          <div>
            {run.baseline.team_score.toFixed(2)}
            <ArrowRight size={16} />
            <b>{run.candidate?.team_score.toFixed(2) || '—'}</b>
          </div>
          {run.team_delta !== null && <small>{signed(run.team_delta, 2)} points</small>}
        </div>
      </section>
      <section className="results-panel panel">
        <div className="section-title">
          <div>
            <h2>
              Sponsor impact <span>{run.baseline.sponsors.length} SPONSORS</span>
            </h2>
            <p>
              {run.candidate
                ? 'Baseline and proposed placements for each sponsor.'
                : 'Only the baseline is available under this brief.'}
            </p>
          </div>
          <button
            className={`button button-quiet ${lossesOnly ? 'toggled' : ''}`}
            disabled={!run.candidate}
            onClick={() => {
              setLossesOnly(!lossesOnly);
              setSelectedSponsor(null);
            }}
          >
            <ArrowDown size={14} />
            {lossesOnly ? 'Show all sponsors' : 'Show losses'}
          </button>
        </div>
        <div className="table-scroll">
          <table className="impact-table">
            <thead>
              <tr>
                <th>Sponsor / priority</th>
                <th>Placement</th>
                <th>
                  Vertical video <span>/ 20 sec</span>
                </th>
                <th>
                  Photos <span>/ 10 views</span>
                </th>
                <th>Blended score</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {run.baseline.sponsors
                .filter(
                  (s) =>
                    !lossesOnly ||
                    run.sponsor_deltas.some(
                      (d) => d.id === s.id && (d.vertical_points < 0 || d.photo_points < 0)
                    )
                )
                .map((s) => {
                  const c = run.candidate?.sponsors.find((x) => x.id === s.id);
                  const d = run.sponsor_deltas.find((x) => x.id === s.id);
                  return (
                    <tr key={s.id} className={selectedSponsor === s.id ? 'row-selected' : ''}>
                      <td>
                        <div className="sponsor-cell">
                          <span className="sponsor-logo" style={{ background: COLORS[s.id] }}>
                            {s.id === 'Aster' ? '✳' : s.id === 'Pico' ? 'p' : 'v'}
                          </span>
                          <div>
                            <b>{s.id}</b>
                            <small>
                              Priority {s.priority}
                              {s.id === 'Vale' && <LockKeyhole size={10} />}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="placement-cell">
                          {ZONES[s.zone]}
                          {c && c.zone !== s.zone ? (
                            <>
                              <ArrowRight size={12} />
                              <b>{ZONES[c.zone]}</b>
                            </>
                          ) : (
                            <span className="unchanged">{c ? 'Unchanged' : 'Baseline only'}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Metric
                          before={s.vertical_passes}
                          after={c?.vertical_passes}
                          total={s.vertical_total}
                        />
                      </td>
                      <td>
                        <Metric before={s.photo_passes} after={c?.photo_passes} total={s.photo_total} />
                      </td>
                      <td>
                        <div className="blended-cell">
                          <span>{+s.blended_score.toFixed(2)}</span>
                          <ArrowRight size={12} />
                          <b>{c ? +c.blended_score.toFixed(2) : '—'}</b>
                          {d && (
                            <span
                              className={`delta ${d.blended_points > 0 ? 'positive' : d.blended_points < 0 ? 'negative' : 'neutral'}`}
                            >
                              {signed(d.blended_points, d.blended_points % 1 ? 2 : 0)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Inspect ${s.id} evidence`}
                          aria-expanded={selectedSponsor === s.id}
                          onClick={() => setSelectedSponsor(selectedSponsor === s.id ? null : s.id)}
                        >
                          <ChevronRight size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {lossesOnly && !run.sponsor_deltas.some((d) => d.vertical_points < 0 || d.photo_points < 0) && (
            <div className="empty-state">No channel losses in this comparison.</div>
          )}
        </div>
        {selectedSponsor && (
          <div className="evidence-detail">
            <div>
              <b>{selectedSponsor} · Evidence record</b>
              <p>
                <ScoreDetail run={run} sponsor={selectedSponsor} />
              </p>
            </div>

            <button
              className="icon-button"
              aria-label="Close evidence record"
              onClick={() => setSelectedSponsor(null)}
            >
              <X size={14} />
            </button>
          </div>
        )}
        <div className="table-footer">
          <span>
            <ShieldCheck size={13} />{' '}
            {run.status === 'infeasible'
              ? 'No recommendation issued'
              : 'Eligibility, locks & sponsor protections checked'}
          </span>
          <span>Draft · {run.run_id.slice(0, 20)}</span>
        </div>
      </section>
      <div className="bottom-grid">
        <section className="panel sensitivity">
          <div className="section-title">
            <div>
              <h2>Content mix sensitivity</h2>
              <p>Select a mix to run it with the same sponsor protections.</p>
            </div>
            <Gauge size={18} />
          </div>
          <div className="sensitivity-options">
            {run.sensitivity.map((s) => (
              <button key={s.vertical_share} onClick={() => onMix(s.vertical_share)} disabled={busy || dirty}>
                <span>{s.vertical_share}% VIDEO</span>
                <b>
                  {s.code === run.baseline.code
                    ? 'Keep baseline'
                    : s.code
                      ? 'Move to nose'
                      : 'No feasible layout'}
                </b>
                <small>
                  {s.delta !== null ? `${signed(s.delta, 2)} team points` : 'Review constraints'}{' '}
                  <ArrowUpRight size={12} />
                </small>
              </button>
            ))}
          </div>
          <div className="sensitivity-note">
            <i />
            {run.status === 'infeasible'
              ? 'All three mixes fail the photo minimum.'
              : run.sensitive
                ? 'Changing the channel mix can change the winning layout.'
                : 'The same layout wins across these three mixes.'}
          </div>
        </section>
        <section className="panel alternatives">
          <div className="section-title">
            <div>
              <h2>Layout search</h2>
              <p>Aster, Pico, Vale · L sidepod, N nose, C cowl, W wing</p>
            </div>
            <Settings2 size={17} />
          </div>
          {run.alternatives.map((a) => (
            <div className="alternative" key={a.code}>
              <span className="layout-code">{a.code}</span>
              <span title={a.reasons.join(' ')}>
                {a.selected ? 'Selected layout' : a.feasible ? 'Feasible alternative' : a.reasons.join(' ')}
              </span>
              <b>{a.team_score.toFixed(2)}</b>
              {a.selected ? (
                <Check size={14} className="orange" />
              ) : !a.feasible ? (
                <X size={14} />
              ) : (
                <span className="tiny-dot" />
              )}
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
function Metric({ before, after, total }: { before: number; after?: number; total: number }) {
  const delta = after === undefined ? 0 : after - before;
  return (
    <div className="metric">
      <div className="metric-numbers">
        <span>{before}</span>
        <ArrowRight size={11} />
        <b>{after ?? '—'}</b>
        {delta !== 0 && (
          <span className={`delta ${delta > 0 ? 'positive' : 'negative'}`}>{signed(delta)}</span>
        )}
      </div>
      <div className="mini-bars">
        <i style={{ width: `${(before / total) * 100}%` }} />
        {after !== undefined && (
          <i className={delta < 0 ? 'loss' : ''} style={{ width: `${(after / total) * 100}%` }} />
        )}
      </div>
    </div>
  );
}
