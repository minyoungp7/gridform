"""Local blind identification studies against measured, installed baselines."""
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from random import SystemRandom
import struct
from uuid import uuid4

from . import analysis, intake
from .assets import decode, digest, require

DEFAULT = {'coverage':80, 'edge_tenths':25}
PHASES = ('tuning','held')
LABELS = ('yes','no','unsure')


def now():
    return datetime.now(timezone.utc).isoformat()


def text(value, limit=150):
    require(isinstance(value,str) and 0<len(value.strip())<=limit, 'Complete each required text field.')
    return value.strip()


def number(value, lo, hi):
    require(type(value) is int and lo <= value <= hi, f'Enter a whole number from {lo} to {hi}.')
    return value


def checked(db, run_id):
    run = analysis.read_run(db,text(run_id))
    require(run and run['status']=='complete', (run or {}).get('error','EVIDENCE_UNAVAILABLE: measure a baseline first.'))
    return run


def template(db, run_id=None):
    if not run_id:
        with db.connect() as conn:
            row = conn.execute("""SELECT id FROM analyses WHERE version='formula-example'
                AND json_extract(payload,'$.status')='complete' ORDER BY created_at DESC LIMIT 1""").fetchone()
        require(row, 'Measure the example in Frame evidence first.')
        run_id = row[0]
    run = checked(db,run_id)
    shots = run['variants']['original']['shots']
    return dict(run=run_id, version=run['version'], example=run['example'],
                shots=[{k:s[k] for k in ('shot_id','source_kind','channel','output_px')} for s in shots])


def create(db, body):
    run = checked(db,body.get('run'))
    view = run['variants']['original']
    example = body.get('example')
    require(type(example) is bool, 'Choose a rehearsal or installed design.')
    if not example:
        require(not run['example'] and body.get('installed') is True,
                'Confirm the real installed baseline, dimensions and rights to the photos.')
    name = text(body.get('name'),80)
    permission = 'Fictional rehearsal' if example else text(body.get('permission'),500)
    duration = number(body.get('duration'),500,10000)
    rows = body.get('rows')
    require(isinstance(rows,list) and 2<=len(rows)<=300,'Include 2–300 shots across both sets.')
    source = {s['shot_id']:(s,frames) for s,frames in zip(view['shots'],view['combined']['0'])}
    ids, events, photos, samples, blobs = set(), {}, set(), [], {}
    for row in rows:
        require(isinstance(row,dict),'Invalid sample.')
        sid = text(row.get('shot'))
        require(sid in source and sid not in ids,'Use each measured shot at most once.')
        ids.add(sid)
        shot, frames = source[sid]
        event = intake.identifier(row.get('event'))
        family = intake.identifier(row.get('family'))
        phase = row.get('phase')
        require(phase in PHASES,'Use tuning or held for each sample.')
        require(events.setdefault(event.casefold(),phase)==phase,'Keep each event in one set.')
        w,h = shot['output_px']
        width = number(row.get('width'),80,2560)
        height = (2*width*h+w)//(2*w)
        require(0<height<=2560 and width<=w,'Check the intended display dimensions.')
        if example:
            sha = frames[0]['preview']
            with db.connect() as conn:
                raw = conn.execute('SELECT png FROM images WHERE sha=?',(sha,)).fetchone()[0]
        else:
            require(shot['source_kind']!='hypothetical','Real photos need matched fitted or manual cameras.')
            raw = decode(row.get('png'),'a matched photograph')
            require(32<len(raw)<=8*1024*1024 and raw.startswith(b'\x89PNG\r\n\x1a\n')
                    and raw.endswith(b'IEND\xaeB\x60\x82') and struct.unpack('>II',raw[16:24])==(width,height),
                    'Expected a PNG at the intended display size.')
            sha = digest(raw)
            require(sha not in {f['preview'] for _,group in source.values() for f in group},
                    'Use a photograph of the installed baseline instead of a rendered preview.')
        require(sha not in photos,'Duplicate image. Use distinct samples.')
        photos.add(sha)
        blobs[sha] = raw
        metrics = {}
        for f in frames:
            require(f.get('render_ok'),'EVIDENCE_UNAVAILABLE')
            metrics[f['id'].split('/')[0]] = {k:f[k] for k in ('full_pixels','visible_pixels','visible_width',
                                                              'visible_height','front_facing','pass')}
        samples.append(dict(id=uuid4().hex,shot=sid,event=event,family=family,phase=phase,width=width,
                            height=height,sha=sha,render=frames[0]['preview'],short=min(w,h),metrics=metrics))
    require(set(events.values())==set(PHASES),'Include both tuning and held-out events.')
    key = uuid4().hex
    study = dict(id=key,created=now(),name=name,permission=permission,example=example,run=run['id'],
                 version=run['version'],fingerprint=run['fingerprint'],duration=duration,samples=samples,
                 freeze=None,diagnoses={},meetings=[])
    with db.connect() as conn:
        conn.execute('INSERT INTO pilots VALUES (?,?)',(key,json.dumps(study)))
        conn.executemany('INSERT INTO pilot_photos VALUES (?,?,?)',[(key,k,v) for k,v in blobs.items()])
        for slot in range(1,4):
            order = [s['id'] for s in samples]
            SystemRandom().shuffle(order)
            conn.execute('INSERT INTO pilot_seats VALUES (?,?,?,?)',(uuid4().hex,key,slot,json.dumps(order)))
    return dict(id=key)


def load(conn,key):
    row = conn.execute('SELECT payload FROM pilots WHERE id=?',(text(key),)).fetchone()
    require(row,'Unknown study.')
    return json.loads(row[0])


def listing(db):
    with db.connect() as conn:
        return [dict(id=k,name=n,example=bool(ex)) for k,n,ex in conn.execute(
            "SELECT id,json_extract(payload,'$.name'),json_extract(payload,'$.example') FROM pilots ORDER BY rowid DESC")]


def photo(db,key,sha):
    with db.connect() as conn:
        row = conn.execute('SELECT png FROM pilot_photos WHERE study=? AND sha=?',(key,sha)).fetchone()
    require(row and digest(row[0])==sha,'EVIDENCE_UNAVAILABLE: missing study photo.')
    return row[0]


def next_sample(study,order,answers):
    samples = {s['id']:s for s in study['samples']}
    for phase in PHASES:
        if phase=='held' and not study['freeze']:
            return None
        for sid in order:
            if sid not in answers and samples[sid]['phase']==phase:
                return samples[sid]
    return None


def blind(db, body):
    """Return just one coded stimulus. Never send predictions, filenames, events or other votes."""
    token = text(body.get('token'))
    with db.connect() as conn:
        conn.execute('BEGIN IMMEDIATE')
        seat = conn.execute('SELECT study,slot,sequence FROM pilot_seats WHERE token=?',(token,)).fetchone()
        require(seat,'Unknown reviewer link.')
        key, slot, order = seat
        study = load(conn,key)
        done = {r[0] for r in conn.execute('SELECT sample FROM pilot_votes WHERE token=?',(token,))}
        sample = next_sample(study,json.loads(order),done)
        if 'answers' in body:
            require(sample and sample['id']==body.get('sample'),'This sample has already been answered or is unavailable.')
            answers = body['answers']
            require(isinstance(answers,dict) and set(answers)==set(sample['metrics']) and
                    all(v in LABELS for v in answers.values()),'Choose one response per mark.')
            elapsed = number(body.get('elapsed'),study['duration']-40,study['duration']+250)
            conn.execute('INSERT INTO pilot_votes VALUES (?,?,?,?,?)',
                         (token,sample['id'],json.dumps(answers),elapsed,now()))
            done.add(sample['id'])
            sample = next_sample(study,json.loads(order),done)
        output = dict(slot=slot,example=study['example'],duration=study['duration'],done=len(done),
                      total=len(study['samples']))
        if sample:
            output.update(sample=sample['id'],width=sample['width'],height=sample['height'],
                          image='/api/pilots/photo/'+key+'/'+sample['sha'],sponsors=sorted(sample['metrics']))
        return output


def predict(frame, short, thresholds):
    return bool(frame['front_facing'] and frame['full_pixels'] and
                frame['visible_pixels']*100>=thresholds['coverage']*frame['full_pixels'] and
                min(frame['visible_width'],frame['visible_height'])*1000>=thresholds['edge_tenths']*short)


def tally(records):
    counts = Counter(r['outcome'] for r in records)
    tp,fp,fn = (counts[k] for k in ('true_pass','false_pass','false_fail'))
    return dict(total=len(records),true_pass=tp,true_fail=counts['true_fail'],false_pass=fp,false_fail=fn,
                unresolved=counts['unresolved'],split=sum(r['split'] for r in records),
                precision=tp/(tp+fp) if tp+fp else None,recall=tp/(tp+fn) if tp+fn else None)


def report(study,samples,votes,thresholds,times):
    records, families = [], defaultdict(list)
    for sample in samples:
        for sponsor,frame in sample['metrics'].items():
            answers = Counter(v[sponsor] for v in votes[sample['id']])
            label = 'yes' if answers['yes']>=2 else 'no' if answers['no']>=2 else 'unsure'
            passed = predict(frame,sample['short'],thresholds)
            outcome = ('unresolved' if label=='unsure' else
                       ('true_' if passed==(label=='yes') else 'false_')+('pass' if passed else 'fail'))
            case = sample['id']+'/'+sponsor
            result = dict(case=case,shot=sample['shot'],event=sample['event'],family=sample['family'],
                          sponsor=sponsor,pass_predicted=passed,label=label,answers=dict(answers),
                          display_px=[sample['width'],sample['height']],elapsed_ms=times[sample['id']],
                          measurement=frame,output_short_px=sample['short'],
                          split=len(answers)>1,outcome=outcome,diagnosis=study['diagnoses'].get(case),
                          image='/api/pilots/photo/'+study['id']+'/'+sample['sha'],
                          render='/api/images/'+sample['render'])
            records.append(result)
            families[sample['family']].append(result)
    return dict(counts=tally(records),families={k:tally(v) for k,v in families.items()},records=records)


def state(conn,study,trial=None):
    seats, votes, times = [], defaultdict(list), defaultdict(list)
    for token,slot in conn.execute('SELECT token,slot FROM pilot_seats WHERE study=? ORDER BY slot',(study['id'],)):
        rows = conn.execute('SELECT sample,answers,elapsed FROM pilot_votes WHERE token=?',(token,)).fetchall()
        seats.append(dict(slot=slot,token=token,done=len(rows)))
        for sid,answers,elapsed in rows:
            times[sid].append(elapsed)
            votes[sid].append(json.loads(answers))
    output = {k:v for k,v in study.items() if k!='samples'}
    output.update(seats=seats,sets={})
    for phase in PHASES:
        samples = [s for s in study['samples'] if s['phase']==phase]
        count = sum(len(votes[s['id']]) for s in samples)
        part = dict(shots=len(samples),events=len({s['event'] for s in samples}),votes=count)
        if count==3*len(samples) and (phase=='tuning' or study['freeze']):
            thresholds = study['freeze']['thresholds'] if study['freeze'] else trial or DEFAULT
            part.update(report(study,samples,votes,thresholds,times),thresholds=thresholds)
        output['sets'][phase] = part
    return output


def thresholds(body):
    return dict(coverage=number(body.get('coverage'),1,100),edge_tenths=number(body.get('edge_tenths'),1,1000))


def manage(db,body):
    key = text(body.get('id'))
    action = body.get('action')
    with db.connect() as conn:
        conn.execute('BEGIN IMMEDIATE')
        study = load(conn,key)
        if action=='delete':
            require(body.get('confirm')==study['name'],'Type the study name to confirm removal.')
            conn.execute('DELETE FROM pilot_votes WHERE token IN (SELECT token FROM pilot_seats WHERE study=?)',(key,))
            conn.execute('DELETE FROM pilot_seats WHERE study=?',(key,))
            conn.execute('DELETE FROM pilot_photos WHERE study=?',(key,))
            conn.execute('DELETE FROM pilots WHERE id=?',(key,))
            return dict(deleted=True)
        current = state(conn,study)
        if action=='meeting':
            study['meetings'].append(meeting(body,study['example']))
        elif action in ('trial','freeze'):
            require(not study['freeze'] and 'counts' in current['sets']['tuning'],
                    'Finish all tuning responses before locking thresholds once.')
            choice = thresholds(body)
            if action=='trial':
                return state(conn,study,choice)
            study['freeze'] = dict(thresholds=choice,reviewer=text(body.get('reviewer')),
                                   reason=text(body.get('reason'),1000),at=now())
        elif action=='diagnose':
            case = text(body.get('case'))
            require(any(case==r['case'] for part in current['sets'].values() for r in part.get('records',[])),
                    'Unknown or incomplete case.')
            cause = body.get('cause')
            require(cause in ('alignment','threshold','artwork','other','uncertain'),'Select a cause.')
            study['diagnoses'][case] = dict(cause=cause,note=text(body.get('note'),500),at=now())
        elif action=='read':
            return current
        else:
            raise ValueError('Unknown pilot action.')
        conn.execute('UPDATE pilots SET payload=? WHERE id=?',(json.dumps(study),key))
        return state(conn,study)


def meeting(body,example):
    suggestions = body.get('suggestions')
    require(isinstance(suggestions,list) and 1<=len(suggestions)<=100,'Log the reviewed suggestions.')
    rows = []
    for row in suggestions:
        require(isinstance(row,dict) and row.get('decision') in ('accepted','rejected'),'Decide each suggestion.')
        rows.append(dict(suggestion=text(row.get('suggestion'),500),decision=row['decision'],
                         reason=text(row.get('reason'),500)))
    require(example or body.get('confirmed') is True,'Confirm this was an actual team review.')
    return dict(team=text(body.get('team')),lead=text(body.get('lead')),at=now(),
                setup=number(body.get('setup'),0,100000),usual=number(body.get('usual'),1,100000),
                repeat=number(body.get('repeat'),1,100000),violations=number(body.get('violations'),0,10000),
                suggestions=rows,decision=text(body.get('decision'),1000),followup=text(body.get('followup'),500),
                rehearsal=example)
