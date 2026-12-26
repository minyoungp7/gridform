"""Explicit local browser integration. Run with python3 -m tests.render_integration."""
import tempfile
from pathlib import Path
from unittest.mock import patch

from services.project import intake, render, analysis
from services.project.store import RunStore


def exercise(db):
    project = intake.sample()
    report = intake.validate(project)
    snapshot = intake.reviewed(dict(project=project, review=dict(
        fingerprint=report['fingerprint'],reviewer='Test fixture',approved=True,resolutions={})))
    tasks = [dict(shot=shot,pairs=[r['sponsor_id']+'/'+z]) for r in report['rows']
             for z in r['eligible'] for shot in project['manifest']['pack']['shots']]
    build = render.build_id()
    def progress(*values):
        print('Frame progress',*values,flush=True)
    frames = render.batch(db,snapshot,build,tasks,progress)
    assert len(frames)==15
    for task,(f,) in zip(tasks,frames):
        print(f['id'],task['shot']['shot_id'],f['full_pixels'],f['visible_pixels'],f['pass'],f['reasons'])
        assert f['render_ok'] and render.verified_images(db,render.image_ids([f]))
    with patch.object(render,'worker',side_effect=AssertionError('unexpected rerender')):
        assert render.batch(db,snapshot,build,tasks,progress)==frames
    assert frames[0][0]['pass'] and frames[0][0]['full_pixels']>0
    print('Verified 15 masks and previews, all image hashes and warm cache.')
    # Relax the sample agreement in a separate test revision so the swap can win.
    project['csv']=project['csv'].replace(',5,',',100,')
    snapshot=intake.reviewed(dict(project=project,review=dict(
        fingerprint=intake.validate(project)['fingerprint'],reviewer='Test fixture',approved=True,resolutions={})))
    result = analysis.analyze(db,snapshot,60,lambda **kw:print(kw,flush=True) if kw['done']==kw['total'] else None)
    view = result['variants']['original']
    print('Measured decisions',view['ranking'],flush=True)
    assert view['ranking']['winner']==1
    assert view['combined']['1'][1][0]['change']=='gain'
    assert view['combined']['1'][1][1]['change']=='loss'
    assert all(frame['change'] in ('kept','missed') for shot in view['combined']['0'] for frame in shot)
    assert result['variants']['looser']['changed']>0
    assert result['variants']['tighter']['changed']>0
    with patch.object(render,'worker',side_effect=AssertionError('cache missed')):
        assert analysis.analyze(db,snapshot,60,lambda **kw:None)==result
    print('Verified combined masks, gains, losses, crop checks and stable reruns.')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        exercise(RunStore(Path(tmp)/'renders.db'))
