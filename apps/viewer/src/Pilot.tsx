import { Brand } from './Brand';
import { count } from './pilotModel';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Download, RefreshCw, Users, Flag } from 'lucide-react';
import { request } from './project';
import { api, download, fail, type Study, type Summary, type Source, type Save } from './pilotModel';
import PilotSetup from './PilotSetup';
import BlindReview from './BlindReview';
import { LockThresholds, Results } from './PilotResults';
import PilotMeeting from './PilotMeeting';
import './pilot.css';

const params = new URLSearchParams(location.search);
const id = params.get('study');
const token = new URLSearchParams(location.hash.slice(1)).get('reviewer');
export default function Pilot() {
  if (token) return <BlindReview token={token} />;
  return <Workspace />;
}
function Workspace() {
  const [source, setSource] = useState<Source>(),
    [history, setHistory] = useState<Summary[]>([]),
    [study, setStudy] = useState<Study>();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('recognition');
  const save: Save = async (data) => {
    setError('');
    setBusy(true);
    try {
      const result = await api<Study>('manage', { id, ...data });
      if (data.action === 'delete') location.assign('/pilot');
      else setStudy(result);
      return true;
    } catch (e) {
      setError(fail(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    request<Summary[]>('/api/pilots')
      .then(setHistory)
      .catch((e) => setError(fail(e)));
    if (id) void save({ action: 'read' });
    else
      api<Source>('template', { run: params.get('run') ?? undefined })
        .then(setSource)
        .catch((e) => setError(fail(e)));
  }, []);
  const example = study?.example ?? source?.example;
  function exportStudy(s: Study) {
    const { seats, ...report } = s;
    const file = {
      ...report,
      seats: seats.map(({ slot, done }) => ({ slot, done })),
      purpose: s.example ? 'Fictional rehearsal only' : 'Internal validation study',
      exported: new Date().toISOString(),
    };
    download(
      (s.example ? 'rehearsal-' : 'internal-pilot-') + s.id.slice(0, 8) + '.json',
      JSON.stringify(file, null, 2),
      'application/json'
    );
  }
  return (
    <div className="pilot">
      <header>
        <div className="pilot-row">
          <a href="/intake">
            <ArrowLeft size={16} />
            Project intake
          </a>
          <a href="/" aria-label="Gridform home">
            <Brand />
          </a>
          <select
            aria-label="Study history"
            value={id ?? ''}
            onChange={(e) => location.assign(e.target.value ? '/pilot?study=' + e.target.value : '/pilot')}
          >
            <option value="">{!id && source && !source.example ? 'New field study' : 'New rehearsal'}</option>
            {history.map((s) => (
              <option key={s.id} value={s.id}>
                {s.example ? 'Practice' : 'Study'} · {s.name} · {s.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </div>
      </header>
      <main>
        <div className="pilot-row pilot-heading">
          <div>
            <p>Local workspace / Recognition pilot</p>
            <h1>{study?.name ?? 'Blind recognition study'}</h1>
          </div>
          {example !== undefined && (
            <span className={example ? 'pill practice' : 'pill'}>
              {example ? 'Fictional rehearsal' : 'Installed design'}
            </span>
          )}
          {study && (
            <button className="button" onClick={() => exportStudy(study)}>
              <Download size={15} />
              Internal report
            </button>
          )}
        </div>
        {error && (
          <p className="pilot-alert" role="alert">
            {error}
          </p>
        )}
        {!source && !study && !error && <p>Loading measured baseline…</p>}
        {source && <PilotSetup source={source} />}
        {study && (
          <>
            <div className="pilot-row pilot-nav">
              <button aria-pressed={tab === 'recognition'} onClick={() => setTab('recognition')}>
                Recognition
              </button>
              <button aria-pressed={tab === 'team'} onClick={() => setTab('team')}>
                Design review ({study.meetings.length})
              </button>
              <button disabled={busy} onClick={() => void save({ action: 'read' })}>
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
            {tab === 'recognition' ? (
              <>
                <section className="panel">
                  <h2>
                    <Users size={18} />
                    Reviewer sessions
                  </h2>
                  <p>
                    Use a different reviewer for each link on this computer. Open the session before handing
                    over the screen. Keep this dashboard hidden. Each image appears for{' '}
                    {count(study.duration / 1000, 'second')}.
                  </p>
                  <div className="pilot-seats">
                    {study.seats.map((seat) => (
                      <a
                        key={seat.slot}
                        href={'/pilot#reviewer=' + seat.token}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <div>
                          <b>Reviewer {seat.slot}</b>
                          <p>
                            {seat.done} of {study.sets.tuning.shots + study.sets.held.shots} images
                          </p>
                        </div>
                        <ArrowUpRight size={18} />
                      </a>
                    ))}
                  </div>
                  <div className="pilot-rounds">
                    {(['tuning', 'held'] as const).map((key) => {
                      const part = study.sets[key];
                      return (
                        <div key={key}>
                          <div className="pilot-row">
                            <b>{key === 'held' ? '02 / Held out' : '01 / Tuning'}</b>
                            <span>
                              {key === 'held' && !study.freeze
                                ? 'Locked'
                                : part.votes + ' / ' + part.shots * 3 + ' responses'}
                            </span>
                          </div>
                          <progress max={part.shots * 3} value={part.votes} />
                          <p>
                            {count(part.shots, 'image')} · {count(part.events, 'event')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  <div className="pilot-note">
                    <Flag size={15} />{' '}
                    {study.sets.held.counts
                      ? 'Both sets complete. Inspect disagreements below.'
                      : study.freeze
                        ? 'Use the same reviewer links to complete the held-out round.'
                        : study.sets.tuning.counts
                          ? 'Review tuning results below and lock the thresholds.'
                          : 'Collect all three tuning reviews, then refresh this page.'}
                  </div>
                </section>
                <Results part={study.sets.held} held study={study} save={save} />
                <LockThresholds study={study} save={save} />
                <Results part={study.sets.tuning} held={false} study={study} save={save} />
              </>
            ) : (
              <PilotMeeting study={study} save={save} />
            )}
            <details className="pilot-footer">
              <summary>Study record and removal</summary>
              <p>
                Created {new Date(study.created).toLocaleString()} · Run {study.run}
              </p>
              <p>
                Removing a study permanently removes its local photos, responses, diagnoses and meeting
                records. The original measurement and any downloaded reports remain.
              </p>
              <button
                className="button"
                onClick={() => {
                  const confirm = prompt('Type the exact study name to permanently remove this study.');
                  if (confirm === study.name) void save({ action: 'delete', confirm });
                }}
              >
                Remove study
              </button>
            </details>
          </>
        )}
      </main>
    </div>
  );
}
