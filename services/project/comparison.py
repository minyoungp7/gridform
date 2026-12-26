"""One comparison contract shared by the viewer, local tools and reviewed documents."""
from . import analysis
from .assets import require
from packages.scoring.evidence import classify_delta

CROPS = ('original', 'tighter', 'looser')


def run_for(db, version, key, complete=True):
    with db.connect() as conn:
        row = conn.execute('SELECT version FROM analyses WHERE id=?', (key,)).fetchone()
    require(row and row[0] == version, 'EVIDENCE_UNAVAILABLE: unknown run for this project.')
    run = analysis.read_run(db, key)
    if run['status'] == 'blocked' and 'STALE_INPUT' in run.get('error', ''):
        raise ValueError('STALE_INPUT: review inputs and measure again.')
    if complete:
        require(run['status'] == 'complete', 'EVIDENCE_UNAVAILABLE: verified frames required.')
    return run


def resolve(db, version, base, candidate, layout=None, crop='original'):
    left = run_for(db, version, base)
    right = left if base == candidate else run_for(db, version, candidate)
    analysis.compatible(left, right)
    require(crop in CROPS, 'Unknown crop.')
    a, b = left['variants'][crop], right['variants'][crop]
    if layout is None:
        layout = b['ranking']['winner']
    require(type(layout) is int and str(layout) in b['combined'] and '0' in a['combined'],
            'EVIDENCE_UNAVAILABLE: select a fully verified layout.')
    for view, idx in ((a,0),(b,layout)):
        expected = view['ranking']['options'][idx]['layout']
        frames = view['combined'][str(idx)]
        require(len(frames)==len(view['shots'])>0 and all(
            len(group)==len(expected) and {f['id'] for f in group}=={s+'/'+z for s,z in expected.items()}
            and all(f.get('render_ok') for f in group) for group in frames),
            'EVIDENCE_UNAVAILABLE: incomplete layout evidence.')
        for s,z in expected.items():
            single = view['frames'].get(s+'/'+z,[])
            require(len(single)==len(frames) and all(f.get('render_ok') and f['id']==s+'/'+z for f in single),
                    'EVIDENCE_UNAVAILABLE: incomplete isolated evidence.')
    require(a['shots']==b['shots'], 'SCENARIO_MISMATCH: unmatched shots.')
    return left, right, layout, crop


def lookup(db, version, comparison_id):
    parts = comparison_id.split(':')
    require(len(parts) == 4 and parts[2].isascii() and parts[2].isdigit(),
            'EVIDENCE_UNAVAILABLE: use the ID returned by compare_layouts.')
    return resolve(db, version, parts[0], parts[1], int(parts[2]), parts[3])


def compare(left, right, layout, crop):
    a, b = left['variants'][crop], right['variants'][crop]
    before, after = a['ranking']['options'][0], b['ranking']['options'][layout]
    changes = {}
    for shot, old, new in zip(b['shots'], a['combined']['0'], b['combined'][str(layout)]):
        by_sponsor = {f['id'].split('/')[0]:f for f in new}
        for x in old:
            sponsor = x['id'].split('/')[0]
            y = by_sponsor[sponsor]
            stats = changes.setdefault(sponsor, {}).setdefault(shot['channel'], {
                'gain': [], 'loss': [], 'kept': [], 'missed': [], 'borderline': []})
            stats[classify_delta(x, y)].append(shot['shot_id'])
            if y['borderline']:
                stats['borderline'].append(shot['shot_id'])
    return dict(comparison_id=f"{left['id']}:{right['id']}:{layout}:{crop}",
                team_before=before['score'], team_after=after['score'], team_delta=after['delta'],
                crop=crop, layout_id=layout, share=right['share'], changes=changes,
                excluded=bool(after['reasons']), sensitive=right['sensitive'])


def inspect(left, right, layout, crop, shot_id, sponsor_id):
    def frame(run, index):
        view = run['variants'][crop]
        for shot, frames in zip(view['shots'], view['combined'][str(index)]):
            if shot['shot_id'] == shot_id:
                for f in frames:
                    if f['id'].split('/')[0] == sponsor_id:
                        fields = ('id','visible_width','visible_height','visible_pixels','full_pixels',
                                  'coverage','pass','front_facing','causes','reasons','borderline')
                        return dict({k:f[k] for k in fields}, preview='/api/images/'+f['preview'])
        raise ValueError('EVIDENCE_UNAVAILABLE: unknown sponsor or shot.')
    old, new = frame(left, 0), frame(right, layout)
    return dict(shot_id=shot_id, baseline=old, candidate=new,
                change=classify_delta(dict(old,render_ok=True),dict(new,render_ok=True)))
