import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from packages.scoring.evidence import classify_delta, rank, shares
from services.project import analysis, render, intake
from services.project.store import RunStore


def frame(passed):
    return {'pass':passed, 'render_ok':True}


class MeasuredScores(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(sponsor_id='S',priority='2',max_loss_points='5'),
                     dict(sponsor_id='T',priority='1',max_loss_points='5')]
        self.layouts = [dict(S='L',T='N'),dict(S='N',T='L')]
        self.shots = [dict(channel='vertical',duration_ms=1000),dict(channel='photo')]
        self.frames = {p:list(map(frame, outcomes)) for p,outcomes in
                       {'S/L':[False,True],'T/N':[True,False],'S/N':[True,False],'T/L':[False,True]}.items()}

    def result(self,share=60):
        return rank(self.rows,self.layouts,self.shots,self.frames,share)

    def test_guardrail_and_tie(self):
        self.assertEqual(self.result()['winner'],0)
        self.assertIn('loses 20',self.result()['options'][1]['reasons'][0])
        self.rows[1]['max_loss_points']='20'
        self.assertEqual(self.result()['winner'],1)
        self.assertEqual(self.result(50)['winner'],0)
        self.assertEqual(self.result()['options'][0]['delta'],0)

    def test_duration_split_and_hidden_denominator(self):
        before = self.result()
        self.shots[0]['duration_ms']=500
        self.shots.insert(0,self.shots[0])
        for items in self.frames.values():
            items.insert(0,items[0])
        self.assertEqual(self.result(),before)
        self.frames['S/L'][0]=frame(True)
        score = self.result()['options'][0]['sponsors']['S']
        self.assertEqual(score['channels']['vertical'],dict(passing=500,total=1000,score=50))
        self.frames['S/L'][1]['render_ok']=False
        with self.assertRaisesRegex(ValueError,'RENDER_ERROR'):
            self.result()

    def test_missing_channel_and_invalid_share(self):
        self.assertEqual(shares([self.shots[1]],0),[0])
        for percent in (True,1,101,-1):
            with self.assertRaises(ValueError):
                shares([self.shots[1]],percent)

    def test_deltas(self):
        for old,new,expected in [(True,True,'kept'),(False,False,'missed'),(True,False,'loss'),(False,True,'gain')]:
            self.assertEqual(classify_delta(frame(old),frame(new)),expected)
        with self.assertRaisesRegex(ValueError,'RENDER_ERROR'):
            classify_delta(dict(render_ok=False),frame(True))

    def test_crop_clamps_to_sensor(self):
        shots=intake.sample()['manifest']['pack']['shots']
        larger=analysis.crops(shots,1.1)
        self.assertEqual(larger[0],shots[0])
        self.assertNotEqual(larger[1],shots[1])
        for shot in larger:
            x,y,w,h=shot['crop_xywh_px']
            sw,sh=shot['source_px']
            self.assertTrue(0<=x<x+w<=sw and 0<=y<y+h<=sh)


class EvidenceSafety(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db=RunStore(Path(tmp.name)/'reviews.sqlite')
        project=intake.sample()
        self.report=intake.validate(project)
        self.snapshot=dict(project=project,report=self.report,review=dict(reviewer='Test only',approved=True,
                           fingerprint=self.report['fingerprint'],resolutions={}))
        self.version=self.db.save_project(self.snapshot)['id']

    def test_stale_and_unreviewed_versions(self):
        for version in (self.version,'missing'):
            with self.assertRaises(ValueError):
                analysis.start(self.db,dict(share=60,version=version,fingerprint='old'))
        self.snapshot['review']['approved']=False
        other=self.db.save_project(self.snapshot)['id']
        with self.assertRaisesRegex(ValueError,'Confirm'):
            analysis.start(self.db,dict(share=60,version=other,fingerprint=self.report['fingerprint']))

    def test_retry_and_block(self):
        task=dict(shot=self.snapshot['project']['manifest']['pack']['shots'][0],pairs=['S/L'])
        with patch.object(render,'worker',return_value=[dict(error='No context')]) as mocked:
            with self.assertRaisesRegex(ValueError,'RENDER_ERROR'):
                render.batch(self.db,self.snapshot,render.build_id(),[task],lambda *args:None)
            self.assertEqual(mocked.call_count,2)
        with self.db.connect() as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM measurements').fetchone()[0],0)

    def test_mismatch_blocks_combined(self):
        f=dict(id='S/L',visible='abc',reference='def',visible_origin=[0,0],visible_width=3,
               visible_height=4,full_pixels=12,visible_pixels=12,front_facing=True,inside_crop=12,**frame(True))
        analysis.check_masks(f,f)
        with self.assertRaisesRegex(ValueError,'MASK_MISMATCH'):
            analysis.check_masks(f,dict(f,visible='changed'))

    def test_incompatible_runs(self):
        variant=dict(ranking=dict(winner=0,options=[dict(score=7.25)]),combined={'0':[[frame(True)]]})
        left=dict(id='a',version='a',status='complete',share=60,metric='x',solver='x',shot_pack='y',
                  rules='z',renderer='r',fingerprint='f',variants={'original':variant})
        with patch.object(analysis,'read_run',return_value=left):
            result=analysis.compare(self.db,dict(left='a',right='a'))
            self.assertEqual(result['team_delta'],0)
            self.assertEqual(result['changes'],[['kept']])
        for field in ('version','shot_pack','rules','share','renderer','solver','fingerprint'):
            with patch.object(analysis,'read_run',side_effect=[left,dict(left,**{field:'other'})]):
                with self.assertRaisesRegex(ValueError,'SCENARIO_MISMATCH'):
                    analysis.compare(self.db,dict(left='a',right='b'))

    def test_corrupt_image_and_stale_build(self):
        data=dict(status='complete',id='e',version=self.version,renderer=render.build_id(),
                  fingerprint=self.report['fingerprint'],solver=analysis.SOLVER,metric=analysis.METRIC,
                  variants={'original':dict(frames={'S/L':[dict(preview='img',visible='img',reference='img')]},combined={})})
        with self.db.connect() as conn:
            conn.execute("INSERT INTO analyses VALUES('e',?,'date',?)",(self.version,json.dumps(data)))
            conn.execute("INSERT INTO images VALUES('img',?)",(b'wrong',))
        self.assertIn('RENDER_ERROR',analysis.read_run(self.db,'e')['error'])
        with patch.object(render,'build_id',return_value={}):
            self.assertIn('STALE_INPUT',analysis.read_run(self.db,'e')['error'])
