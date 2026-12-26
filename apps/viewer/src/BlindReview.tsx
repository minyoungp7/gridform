import { count } from './pilotModel';
import { useEffect, useRef, useState } from 'react';
import { Eye, CheckCircle2 } from 'lucide-react';
import { api, fail, type Stimulus } from './pilotModel';

export default function BlindReview({ token }: { token: string }) {
  const [item, setItem] = useState<Stimulus>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load(body: Record<string, unknown> = {}) {
    setBusy(true);
    setError('');
    try {
      setItem(await api<Stimulus>('blind', { token, ...body }));
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [token]);
  return (
    <main className="pilot blind">
      {item?.sample ? (
        <Trial key={item.sample} item={item} busy={busy} submit={load} />
      ) : item ? (
        <section className="panel finish">
          <CheckCircle2 size={34} />
          <h1>{item.done === item.total ? 'Review complete' : 'First round complete'}</h1>
          <p>
            Reviewer {item.slot} · {item.done} of {item.total} images recorded.
          </p>
          {item.done !== item.total && (
            <>
              <p>Return to this link when the facilitator opens the next round.</p>
              <button className="button" onClick={() => void load()}>
                Check next round
              </button>
            </>
          )}
        </section>
      ) : (
        !error && <p>Loading review…</p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function Trial({
  item,
  busy,
  submit,
}: {
  item: Stimulus;
  busy: boolean;
  submit: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [ready, setReady] = useState(false),
    [message, setMessage] = useState(''),
    [view, setView] = useState<'ready' | 'showing' | 'respond'>('ready');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const image = useRef<HTMLImageElement>(null);
  const elapsed = useRef(0);
  useEffect(() => {
    if (view !== 'showing') return;
    const img = image.current!;
    let timer = 0,
      active = true;
    const stop = (bad: boolean) => {
      if (!active) return;
      active = false;
      img.style.visibility = 'hidden';
      if (bad) {
        setMessage('Viewing interrupted. Keep this window focused and try again.');
        setView('ready');
      } else setView('respond');
    };
    const interrupt = () => stop(true);
    const frame = requestAnimationFrame(() => {
      if (!active) return;
      const start = performance.now();
      img.style.visibility = 'visible';
      timer = window.setTimeout(() => {
        elapsed.current = Math.round(performance.now() - start);
        stop(
          document.hidden || elapsed.current > item.duration + 250 || elapsed.current < item.duration - 40
        );
      }, item.duration);
    });
    window.addEventListener('blur', interrupt);
    window.addEventListener('resize', interrupt);
    document.addEventListener('visibilitychange', interrupt);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('resize', interrupt);
      document.removeEventListener('visibilitychange', interrupt);
    };
  }, [view, item.duration]);
  function begin() {
    if (item.width > window.innerWidth || item.height > window.innerHeight) {
      setMessage(
        'This image requires a viewport of at least ' +
          item.width +
          ' × ' +
          item.height +
          ' CSS pixels. Use a larger display at 100% zoom.'
      );
      return;
    }
    setMessage('');
    setView('showing');
  }
  return (
    <>
      <div className={'stimulus ' + (view === 'showing' ? 'exposed' : '')} aria-hidden="true">
        <img
          ref={image}
          src={item.image}
          alt=""
          width={item.width}
          height={item.height}
          onLoad={async (e) => {
            await e.currentTarget.decode();
            setReady(true);
          }}
          onError={() => setMessage('Image unavailable. Ask the facilitator to check this study.')}
        />
      </div>
      <section className="panel">
        <div className="pilot-row">
          <strong>
            {item.example ? 'Rehearsal' : 'Recognition review'} / Reviewer {item.slot}
          </strong>
          <span>
            {item.done + 1} of {item.total}
          </span>
        </div>
        <progress value={item.done} max={item.total} />
        {view === 'respond' ? (
          <>
            <h1>Which marks did you identify?</h1>
            <p>Choose “Unsure” if you only guessed. Answer independently.</p>
            {item.sponsors.map((s) => (
              <div role="group" aria-label={s} className="blind-mark" key={s}>
                <b>{s}</b>
                <div>
                  {Object.entries({ yes: 'Identified', no: 'Didn’t identify', unsure: 'Unsure' }).map(
                    ([key, label]) => (
                      <button
                        className="button"
                        key={key}
                        disabled={busy}
                        aria-pressed={answers[s] === key}
                        onClick={() => setAnswers((prev) => ({ ...prev, [s]: key }))}
                      >
                        {label}
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
            <button
              className="button button-primary"
              disabled={busy || !item.sponsors.every((s) => Object.hasOwn(answers, s))}
              onClick={() => void submit({ sample: item.sample, elapsed: elapsed.current, answers })}
            >
              Save responses
            </button>
          </>
        ) : (
          <>
            <h1>Look for sponsor marks</h1>
            <p>
              You’ll see one image for {count(item.duration / 1000, 'second')}. Then record which marks you
              could identify. There’s no replay. Keep this tab focused and the browser at 100% zoom.
            </p>
            <button className="button button-primary" disabled={!ready || view === 'showing'} onClick={begin}>
              <Eye size={17} />
              Show image
            </button>
          </>
        )}
        {message && <p role="alert">{message}</p>}
      </section>
    </>
  );
}
