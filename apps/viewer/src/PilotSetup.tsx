import { count } from './pilotModel';
import { useState } from 'react';
import { ArrowDownToLine, Camera, FlaskConical } from 'lucide-react';
import { api, download, fail, type Source, type Shot } from './pilotModel';

type Row = { shot: string; event: string; family: string; phase: string; width: number; png?: string };
function list(source: Source) {
  return source.shots.map((s, i) => ({
    shot: s.shot_id,
    event: i ? 'event-b' : 'event-a',
    phase: i ? 'held' : 'tuning',
    family: s.channel,
    width: Math.min(s.output_px[0], s.channel === 'vertical' ? 270 : 480),
  }));
}
const header = 'shot,event,family,phase,width';
async function convert(file: File, shot: Shot, width: number) {
  if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error('Choose PNG or JPEG photographs.');
  const bitmap = await createImageBitmap(file);
  try {
    const [w, h] = shot.output_px;
    if (bitmap.width !== w || bitmap.height !== h)
      throw new Error(shot.shot_id + ' needs the matched output crop at ' + w + ' × ' + h + ' pixels.');
    const canvas = document.createElement('canvas');

    const height = Math.round((width * h) / w);
    if (!Number.isInteger(width) || width < 80 || width > w || width > 2560 || height < 1 || height > 2560)
      throw new Error('Invalid display size for ' + shot.shot_id);
    canvas.height = height;
    canvas.width = width;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  } finally {
    bitmap.close();
  }
}
export default function PilotSetup({ source }: { source: Source }) {
  const [name, setName] = useState(source.example ? 'Formula 01 rehearsal' : '');
  const [duration, setDuration] = useState('2000'),
    [permission, setPermission] = useState(''),
    [installed, setInstalled] = useState(false);
  const [files, setFiles] = useState<File[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const example = source.example;
  const original = list(source);
  const eligible = source.shots.filter((s) => s.source_kind !== 'hypothetical').length;
  async function start() {
    setBusy(true);
    setError('');
    try {
      let rows: Row[] = original;
      if (!example) {
        const sheet = files.find((f) => f.name.toLowerCase().endsWith('.csv'));
        if (!sheet) throw new Error('Include the completed shot CSV.');
        const [head, ...lines] = (await sheet.text()).trim().split(/\r?\n/);
        if (head.trim() !== header) throw new Error('Keep the template column names in order.');
        rows = [];
        const originals = new Set<string>();
        let bytes = 0;
        for (const line of lines) {
          const cells = line.split(',').map((v) => v.trim());
          if (cells.length !== 5) throw new Error('Use exactly five fields per row.');
          const [id, event, family, phase, px] = cells;
          const shot = source.shots.find((s) => s.shot_id === id);
          const match = files.filter((f) => f.name.replace(/\.(?:jpg|png|jpeg)$/i, '') === id);
          if (!event || !family || !shot || match.length !== 1)
            throw new Error('Check the event, family and exact photo filename for ' + id);
          if (shot.source_kind === 'hypothetical')
            throw new Error('Use a manual or fitted camera for ' + id + '.');
          const fingerprint = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', await match[0].arrayBuffer()))
          ).join('.');
          if (originals.has(fingerprint))
            throw new Error('Repeated source file for ' + id + '. Choose distinct photos.');
          originals.add(fingerprint);
          const width = Number(px);
          const png = await convert(match[0], shot, width);
          bytes += png.length;
          if (bytes > 127 * 1024 * 1024)
            throw new Error('Split this study into smaller event groups. The upload limit is 128 MiB.');
          rows.push({ shot: id, event, family, phase, width, png });
        }
      }
      const result = await api<{ id: string }>('new', {
        run: source.run,
        example,
        name,
        duration: Number(duration),
        permission,
        installed,
        rows,
      });
      location.assign('/pilot?study=' + result.id);
    } catch (e) {
      setError(fail(e));
      setBusy(false);
    }
  }
  return (
    <div className="pilot-grid">
      <section className="panel">
        <h2>
          {example ? <FlaskConical size={19} /> : <Camera size={19} />}
          {example ? 'Practice the protocol' : 'Installed baseline'}
        </h2>
        <p>
          {example
            ? 'Use the fictional Formula 01 renders to try the review. These responses never count as real-world validation.'
            : 'Use published crops of the same car, dimensions and artwork as baseline layout 0. Match each camera to its photograph first.'}
        </p>
        <div className="pilot-fields">
          <label>
            Study name
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Viewing time
            <select value={duration} onChange={(e) => setDuration(e.target.value)}>
              {[1000, 1500, 2000, 3000, 5000].map((n) => (
                <option key={n} value={n}>
                  {count(n / 1000, 'second')} per image
                </option>
              ))}
            </select>
          </label>
        </div>
        {example ? (
          <div className="pilot-shots">
            {original.map((r, i) => (
              <div key={r.shot}>
                <span>
                  {i + 1} / {r.shot}
                </span>
                <span>{r.width} px wide</span>
                <b>{i ? 'Held out' : 'Tuning'}</b>
              </div>
            ))}
          </div>
        ) : (
          <>
            <p>
              Download the shot list. Fill in event and family IDs, assign each entire event to tuning or
              held, and set display width in CSS pixels. Delete unused rows. Pair each row with a JPEG or PNG
              named after its shot ID at the exact measured output size.
            </p>
            <button
              className="button"
              onClick={() =>
                download(
                  'study.csv',
                  [header, ...original.map((r) => [r.shot, '', '', '', r.width].join(','))].join('\n'),
                  'text/csv'
                )
              }
            >
              <ArrowDownToLine size={15} />
              Download shot CSV
            </button>
            <details>
              <summary>Matched crop dimensions</summary>
              {source.shots.map((s) => (
                <p key={s.shot_id}>
                  {s.shot_id} · {s.output_px.join(' × ')} · {s.source_kind}
                </p>
              ))}
            </details>
            {eligible < 2 && (
              <p role="alert">
                This pack needs at least two measured shots with manual or fitted cameras. Match the cameras
                and measure a new version first.
              </p>
            )}
            <label>
              Completed CSV and photos
              <input
                type="file"
                multiple
                accept=".csv,.png,.jpg,.jpeg"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              />
            </label>
            <label>
              Photo permission and installed design reference
              <input value={permission} onChange={(e) => setPermission(e.target.value)} />
            </label>
            <label className="pilot-check">
              <input type="checkbox" checked={installed} onChange={(e) => setInstalled(e.target.checked)} />I
              have permission for this study and verified the installed artwork, measurements, matching crops
              and independent event split.
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="button button-primary"
          disabled={
            busy ||
            !name.trim() ||
            (!example && (eligible < 2 || !permission.trim() || !installed || !files.length))
          }
          onClick={() => void start()}
        >
          {busy ? 'Preparing…' : example ? 'Start rehearsal' : 'Create study'}
        </button>
      </section>
      <aside className="panel">
        <h2>How it works</h2>
        <ol>
          {[
            [
              'Three independent reviewers',
              'Use separate links on this computer. Reviewers see the image first, then identify marks without seeing predictions.',
            ],
            [
              'Lock the thresholds',
              'Use the tuning set to choose cutoffs. Record the reason before showing any held-out photos.',
            ],
            [
              'Inspect disagreements',
              'Compare majority responses with measured passes. Separate alignment errors from threshold errors.',
            ],
            [
              'Record a design review',
              'Log time, each accepted or rejected suggestion, and the final decision.',
            ],
          ].map(([title, body]) => (
            <li key={title}>
              <b>{title}</b>
              <p>{body}</p>
            </li>
          ))}
        </ol>
        {example && (
          <p>
            For a field study, open a reviewed project with matched cameras. Choose <b>Frame evidence</b>,
            then <b>Recognition pilot</b>.
          </p>
        )}
      </aside>
    </div>
  );
}
