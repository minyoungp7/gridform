"""Local asynchronous evidence pipeline for one immutable project revision at a time."""
from datetime import datetime, timezone
import json
from threading import Thread
from time import monotonic
from uuid import uuid4

from packages.scoring.evidence import rank, shares, classify_delta
from . import intake, render
from .assets import digest, require

METRIC = 'ink-80-short-2.5-v1'
SOLVER = 'verified-enumeration-v1'


def crops(shots, factor):
    adjusted = []
    for shot in shots:
        x,y,w,h = shot['crop_xywh_px']
        sw,sh = shot['source_px']
        # Hold the optical center fixed, never invent source pixels beyond the recorded sensor.
        scale = min(factor,1+2*min(x,sw-x-w)/w,1+2*min(y,sh-y-h)/h)
        cw,ch = max(1,round(w*scale)),max(1,round(h*scale))
        rect = [round(x+(w-cw)/2),round(y+(h-ch)/2),cw,ch]
        adjusted.append(dict(shot,crop_xywh_px=rect))
    return adjusted


def check_masks(solo,combined):
    fields = ('id','reference','visible','visible_origin','visible_width','visible_height',
              'visible_pixels','full_pixels','front_facing','inside_crop','pass')
    require(all(solo[k]==combined[k] for k in fields),
            f"MASK_MISMATCH: {solo['id']} changed in the assembled layout. Check intersecting decals and conflicts.")


def analyze(db,snapshot,share,notify):
    require(not snapshot['options']['truncated'], 'Search was truncated. Narrow the approved options before measuring.')
    report = snapshot['report']
    rows, layouts = report['rows'],snapshot['options']['layouts']
    shots = snapshot['project']['manifest']['pack']['shots']
    mixes = shares(shots,share)
    build = render.build_id()
    pairs = [r['sponsor_id']+'/'+zone for r in rows for zone in r['eligible']]
    packs = {'original':shots,'tighter':crops(shots,.9),'looser':crops(shots,1.1)}
    require(len(shots)*len(pairs)<=2000,'Reduce the shot pack to 2,000 sponsor-slot-shot checks.')
    tasks = [dict(shot=shot,pairs=[pair],mode='pair') for pack in packs.values() for pair in pairs for shot in pack]
    def notify_stage(name):
        return lambda done,total,hits:notify(stage=name,done=done,total=total,hits=hits)
    output = iter(render.batch(db,snapshot,build,tasks,notify_stage('Measuring placements')))
    results, full_tasks, verify = {}, [], []
    for variant,pack in packs.items():
        frames = {pair:[next(output)[0] for shot in pack] for pair in pairs}
        rankings = [rank(rows,layouts,pack,frames,s) for s in (mixes if variant=='original' else [share])]
        selected = next(r for r in rankings if r['share']==share)
        results[variant] = dict(shots=pack,frames=frames,ranking=selected,combined={},
                                mixes=[r for r in rankings if r is not selected],
                                changed=sum(a!=b for a,b in zip(shots,pack)))
        # Also verify the second option on two-layout projects so reviewers can inspect rejected moves.
        targets = {0,*(r['winner'] for r in rankings)}
        if len(layouts)==2:
            targets.add(1)
        for index in sorted(targets):
            layout = layouts[index]
            full_pairs = [r['sponsor_id']+'/'+layout[r['sponsor_id']] for r in rows]
            for i,shot in enumerate(pack):
                full_tasks.append(dict(shot=shot,pairs=full_pairs,mode='layout'))
                verify.append((variant,index,i))
    rendered = render.batch(db,snapshot,build,full_tasks,notify_stage('Verifying complete layouts'))
    for (variant,index,i),frames in zip(verify,rendered):
        view = results[variant]
        for f in frames:
            check_masks(view['frames'][f['id']][i],f)
        view['combined'].setdefault(str(index),[]).append(frames)
    for view in results.values():
        for frames in view['combined'].values():
            for pos,(baseline,alternative) in enumerate(zip(view["combined"]["0"],frames)):
                for old,new in zip(baseline,alternative):
                    new['change'] = classify_delta(old,new)
                    new['borderline'] = any(
                        f['front_facing'] and f['visible_pixels'] and
                        (abs(f['coverage']-.8)<=.02 or
                         abs(min(f['visible_width'],f['visible_height'])-.025*min(view['shots'][pos]['output_px']))<=1)
                        for f in (old,new))
    winners = {v['ranking']['winner'] for v in results.values()}
    winners.update(r['winner'] for r in results['original']['mixes'])
    require(render.build_id()==build,'STALE_INPUT: worker changed during this run.')
    return dict(renderer=build,metric=METRIC,solver=SOLVER,variants=results,sensitive=len(winners)>1,
                fingerprint=report['fingerprint'],shot_pack=report['pack_hash'],rules=report['rules_hash'],
                thresholds={'coverage':.8,'short_side':.025},approval='internal draft')


def read_run(db,key):
    with db.connect() as conn:
        row = conn.execute('SELECT payload FROM analyses WHERE id=?',(key,)).fetchone()
    if not row:
        return None
    run = json.loads(row[0])
    if run['status']=='running' and db.active_run != key:
        return dict(run,status='blocked',error='Interrupted worker. Run again to finish missing frames.')
    if run['status']=='complete':
        fixture = run['version']=='formula-example'
        snapshot = intake.example() if fixture else db.project(run['version'])
        if (run['renderer']!=render.build_id() or run['metric']!=METRIC or run.get('solver')!=SOLVER
                or not snapshot or digest(snapshot['project']) != run['fingerprint']
                or (not fixture and (snapshot['review'].get('approved') is not True
                or snapshot['review'].get('fingerprint') != run['fingerprint']))):
            return dict(id=run['id'],status='blocked',error='STALE_INPUT: inputs or build have changed.')
        hashes = set()
        for view in run['variants'].values():
            for frames in view['frames'].values():
                hashes.update(render.image_ids(frames))
            for layout in view['combined'].values():
                for frames in layout:
                    hashes.update(render.image_ids(frames))
        if not render.verified_images(db,hashes):
            return dict(id=run['id'],status='blocked',error='RENDER_ERROR: missing or corrupt images. Run again to repair.')
    return run


def compatible(left, right):
    fields = ('version','fingerprint','renderer','metric','solver','shot_pack','rules','share')
    require(all(left[k]==right[k] for k in fields),'SCENARIO_MISMATCH: compare only identical inputs and weights.')


def compare(db, body):
    """Compare the selected layouts of compatible runs, including exact self-comparisons."""
    require(isinstance(body,dict) and set(body)=={'left','right'} and all(isinstance(v,str) for v in body.values()),
            'Specify two measurement run IDs.')
    left, right = (read_run(db,body[k]) for k in ('left','right'))
    for run in (left,right):
        require(run and run['status']=='complete', (run or {}).get('error','EVIDENCE_UNAVAILABLE'))
    compatible(left, right)
    def selected(run):
        view = run['variants']['original']
        index = view['ranking']['winner']
        return view['ranking']['options'][index], view['combined'][str(index)]
    a, before = selected(left)
    b, after = selected(right)
    return dict(left=left['id'],right=right['id'],team_delta=round(b['score']-a['score'],2),
                changes=[[classify_delta(old,new) for old,new in zip(first,second)]
                         for first,second in zip(before,after)])


class BudgetExceeded(Exception):
    pass


class Cancelled(Exception):
    pass


def cancel(db,key):
    with db.job_lock:
        require(isinstance(key,str) and db.active_run == key, 'JOB_INACTIVE: job is no longer running.')
        db.cancel_requested = True
    return dict(job_id=key,status='cancelling')


def start(db,body,time_limit_s=None):
    require(isinstance(body,dict) and set(body)=={'version','fingerprint','share'},'Specify version, fingerprint and video share.')
    version = body['version']
    require(isinstance(version,str),'Invalid version.')
    if version=='formula-example':
        saved = snapshot = intake.example()
    else:
        saved = db.project(version)
        require(saved,'Save a reviewed project version before rendering.')
        snapshot = intake.reviewed(saved)
    require(body['fingerprint']==snapshot['report']['fingerprint'] and
            digest(snapshot['report'])==digest(saved['report']), 'STALE_INPUT: reopen and review the current project.')
    shares(snapshot['project']['manifest']['pack']['shots'],body['share'])
    require(db.render_lock.acquire(blocking=False),'Another evidence run is active. Wait for it to finish.')
    run = dict(id=uuid4().hex,version=version,example=version=='formula-example',created_at=datetime.now(timezone.utc).isoformat(),
               share=body['share'],status='running',stage='Preparing renderer',done=0,total=0,hits=0)

    deadline = monotonic()+time_limit_s if time_limit_s else None

    def persist(**values):
        run.update(values)
        with db.connect() as conn:
            conn.execute('INSERT OR REPLACE INTO analyses VALUES (?,?,?,?)',
                         (run['id'],version,run['created_at'],json.dumps(run,allow_nan=False)))

    def check():
        if db.cancel_requested:
            raise Cancelled()
        if deadline and monotonic() >= deadline:
            raise BudgetExceeded('TIME_LIMIT: run exceeded the requested time budget.')

    def progress(**values):
        check()
        persist(**values)

    def process():
        try:
            try:
                check()
                data = analyze(db,snapshot,body['share'],progress)
                result = dict(status='complete',**data)
            except Exception as exc:
                result = dict(status='blocked',error=str(exc)[:500] or 'RENDER_ERROR: incomplete render.')
            with db.job_lock:
                try:
                    check()
                except Cancelled:
                    result = dict(status='cancelled')
                except BudgetExceeded as exc:
                    result = dict(status='blocked',error=str(exc))
                try:
                    persist(**result)
                finally:
                    db.active_run = None
        finally:
            db.render_lock.release()

    try:
        with db.job_lock:
            db.cancel_requested = False
            db.active_run = run['id']
            persist()
        response = run.copy()
        Thread(target=process,daemon=True).start()
        return response
    except Exception:
        db.active_run = None
        db.render_lock.release()
        raise
