"""Run trusted local code against immutable inputs. The renderer has no HTTP dependencies."""
import base64
import json
import platform
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import threading

from packages.scoring.measurements import classify_measurement
from .assets import digest, require

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ('workers/render/worker.mjs', 'workers/render/frames.ts', 'apps/viewer/src/projectScene.ts',
           'packages/scoring/measurements.py', 'services/project/render.py', 'pnpm-lock.yaml')


def build_id():
    return {'chromium': '159.0.8154.6', 'three': '0.183.2', 'driver': 'SwiftShader',
            'platform': platform.system() + '-' + platform.machine(),
            'policy': 'alpha>=128/255; nearest; no MSAA, blending or color transform; 0.25 mm offset',
            'sha256': digest({p:digest((ROOT/p).read_bytes()) for p in SOURCES})}


def worker(snapshot, tasks):
    node = shutil.which('node') or shutil.which('node', path='/opt/homebrew/bin:/usr/local/bin')
    require(node, 'Install Node 22.12 or newer to measure frames.')
    data = json.dumps(dict(project=snapshot['project'], report=snapshot['report'], tasks=tasks),
                      allow_nan=False).encode()
    with tempfile.TemporaryFile() as source:
        source.write(data)
        source.seek(0)
        yield from _process(node, source, len(tasks))


def _process(node, source, count):
    with tempfile.TemporaryFile() as errors, subprocess.Popen(
        [node, 'workers/render/worker.mjs'], cwd=ROOT, stdin=source, stdout=subprocess.PIPE,
        stderr=errors) as proc:
        timer = threading.Timer(120+count*15, proc.kill)
        timer.daemon = True
        timer.start()
        try:
            for line in proc.stdout:
                yield json.loads(line)
            if proc.wait():
                errors.seek(0)
                msg = errors.read(8192).decode(errors='replace')
                if 'Executable doesn' in msg:
                    raise ValueError('Install the pinned browser with pnpm renderer:install.')
                raise ValueError('Chromium worker stopped. Check Node, pnpm dependencies and browser installation.')
        finally:
            timer.cancel()
            if proc.poll() is None:
                proc.kill()


def image(encoded, dimensions):
    data = base64.b64decode(encoded, validate=True)
    require(data.startswith(b'\x89PNG\r\n\x1a\n') and data.endswith(b'IEND\xaeB\x60\x82')
            and struct.unpack('>II',data[16:24]) == tuple(dimensions), 'Missing or mis-sized render image.')
    return data


def save_frame(db, task, result, key):
    output = task['shot']['output_px']
    frames = result['frames']
    require([f['id'] for f in frames] == task['pairs'], 'Incomplete renderer result.')
    files = {}
    def record(encoded, size):
        raw = image(encoded, size)
        sha = digest(raw)
        files[sha] = raw
        return sha
    preview = record(result['preview'], output)
    for frame in frames:
        frame['reference'] = record(frame['reference'],frame['reference_rect'][2:])
        frame['visible'] = record(frame['visible'],output)
        frame['preview'] = preview
        require(frame['visible_pixels'] <= frame['inside_crop'] <= frame['full_pixels'], 'Inconsistent crop counts.')
        fields = ('full_pixels','visible_pixels','visible_width','visible_height','front_facing')
        verdict = classify_measurement(**{k:frame[k] for k in fields},output_width=output[0],output_height=output[1])
        causes = []
        if frame['behind']:
            causes.append('BEHIND_CAMERA')
        if frame['inside_crop'] < frame['full_pixels']:
            causes.append('CROPPED')
        if frame['front_facing'] and frame['visible_pixels'] < frame['inside_crop']:
            causes.append('OCCLUDED')
        frame.update(verdict, causes=causes, render_ok=True, cache_key=key)
    with db.connect() as conn:
        conn.executemany('INSERT OR REPLACE INTO images VALUES (?,?)',files.items())
        conn.execute('INSERT OR REPLACE INTO measurements VALUES (?,?)',(key,json.dumps(frames)))
    return frames


def verified_images(db, hashes):
    with db.connect() as conn:
        for sha in hashes:
            row = conn.execute('SELECT png FROM images WHERE sha=?',(sha,)).fetchone()
            if not row or digest(row[0]) != sha:
                return False
    return True


def image_ids(frames):
    return {f[k] for f in frames for k in ('preview','reference','visible')}


def cache_key(snapshot, build, task):
    report = snapshot['report']
    # All images are tied to exact project bytes and poses, including art, shot metadata and crop.
    return digest([build,report['fingerprint'],report['placements'],task])


def batch(db,snapshot,build,tasks,progress):
    """Cache each shot separately. Finish valid frames even if another frame needs a retry."""
    pending = {cache_key(snapshot,build,t):t for t in tasks}
    completed = {}
    total = len(pending)
    for key in list(pending):
        with db.connect() as conn:
            row = conn.execute('SELECT payload FROM measurements WHERE key=?',(key,)).fetchone()
        if row:
            frames = json.loads(row[0])
            if verified_images(db,image_ids(frames)):
                completed[key] = frames
                del pending[key]
    hits = len(completed)
    progress(hits,total,hits)
    error = 'Incomplete worker response'
    for attempt in range(2):
        if not pending:
            break
        todo = list(pending.items())
        try:
            for index,result in enumerate(worker(snapshot,[task for _,task in todo])):
                key,task = todo[index]
                if 'error' in result:
                    error = result['error']
                    continue
                completed[key] = save_frame(db,task,result,key)
                del pending[key]
                progress(len(completed),total,hits)
        except (ValueError, OSError, KeyError, TypeError, struct.error) as exc:
            error = str(exc)
    if pending:
        first = next(iter(pending.values()))
        raise ValueError(f"RENDER_ERROR: {first['shot']['shot_id']} · {', '.join(first['pairs'])}: {error}")
    return [completed[cache_key(snapshot,build,t)] for t in tasks]
