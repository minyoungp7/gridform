import base64
import json
from pathlib import Path
import tempfile
from threading import Event
import unittest
from unittest.mock import patch

from services.project import analysis, assistant, intake, mcp, render, reviews
from services.project.assets import digest
from services.project.store import RunStore


class AssistantReviewTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = RunStore(Path(tmp.name)/'workspace.db')
        self.version = 'formula-example'
        self.comparison = 'run:run:0:original'
        self.partner = dict(comparison_id=self.comparison, audience='partner', sponsor_id='Aster')
        self.approve = dict(reviewer='Fixture reviewer', note='PRIVATE MEMO', decision='approved', confirmed=True)
        self.run = self.fixture()
        self.save(self.run)

    def fixture(self):
        project = intake.example()
        images = [b'Isolated view', b'Pico logo', b'All logos']
        with self.db.connect() as conn:
            conn.executemany('INSERT INTO images VALUES (?,?)', [(digest(i),i) for i in images])
        def frame(sid, idx):
            sha = digest(images[idx])
            return dict(id=sid, visible=sha, reference=sha, preview=sha,
                        render_ok=True, borderline=False, private='/Users/team/secret', **{'pass':True})
        solo = {'Aster/L':[frame('Aster/L',0)], 'Pico/N':[frame('Pico/N',1)]}
        combined = [[frame(s,2) for s in solo]]
        score = dict(score=100,delta=0,channels=dict(photo=dict(passing=1,total=1,score=100,private='PHOTO SECRET')))
        option = dict(score=100,delta=0,reasons=[],layout=dict(Aster='L',Pico='N'),
                      sponsors=dict(Aster=dict(score,internal='HIDDEN TERMS'),Pico=dict(score,priority='PICO SECRET')))
        view = dict(shots=[dict(shot_id='private-shot', channel='photo', source_kind='manual')],
                    combined={'0':combined},frames=solo,ranking=dict(options=[option],winner=0))
        return dict(id='run', status='complete', version=self.version, example=True,
                    share=0, metric=analysis.METRIC, solver=analysis.SOLVER, renderer=render.build_id(),
                    fingerprint=project['report']['fingerprint'],shot_pack='pack', rules='rules',
                    sensitive=False,variants=dict(original=view))

    def save(self, run):
        with self.db.connect() as conn:
            conn.execute('INSERT OR REPLACE INTO analyses VALUES (?,?,?,?)',
                         (run['id'],run['version'],'today',json.dumps(run)))

    def call(self, name, **args):
        return assistant.call(self.db,self.version,name,args)

    def test_partner_document_is_allowlisted_and_reviewed(self):
        key = self.call('export_preview', **self.partner,shot_id='private-shot')['draft_id']
        draft = reviews.read(self.db,key)[0]
        self.assertIn('DRAFT',draft)
        with self.assertRaisesRegex(ValueError,'REVIEW_REQUIRED'):
            reviews.read(self.db,key,True)
        for edit in [dict(reviewer='  '),dict(confirmed=False)]:
            with self.assertRaises(ValueError):
                reviews.decide(self.db,dict(self.approve,draft_id=key,**edit))
        reviews.decide(self.db,dict(self.approve,draft_id=key))
        final = reviews.read(self.db,key,True)[0]
        self.assertIn('APPROVED',final)
        self.assertNotIn('DRAFT',final)
        for doc in (draft,final):
            self.assertIn('Aster',doc)
            self.assertIn(base64.b64encode(b'Isolated view').decode(),doc)
            for banned in ('Pico','PICO SECRET','HIDDEN TERMS','PHOTO SECRET','/Users/','PRIVATE MEMO',
                           'Fixture reviewer','private-shot','Team score',base64.b64encode(b'All logos').decode()):
                self.assertNotIn(banned,doc)
        self.assertEqual(reviews.history(self.db,'run')[0]['note'],'PRIVATE MEMO')
        with self.assertRaises(ValueError):
            reviews.decide(self.db,dict(self.approve,draft_id=key,decision='rejected'))
        self.run['variants']['original']['ranking']['options'][0]['sponsors']['Aster']['score'] = 40
        self.save(self.run)
        with self.assertRaisesRegex(ValueError,'STALE_INPUT'):
            reviews.read(self.db,key,True)

    def test_scope_and_rejection(self):
        for args in [dict(sponsor_id='unknown'),dict(audience='internal'),dict(shot_id='missing'),
                     dict(confirmed=True),dict(audience='public')]:
            with self.assertRaises(ValueError):
                self.call('export_preview',**dict(self.partner,**args))
        key = self.call('export_preview',comparison_id=self.comparison,audience='internal')['draft_id']
        draft = reviews.read(self.db,key)[0]
        self.assertIn('Pico',draft)
        self.assertNotIn('data:image/',draft)
        reviews.decide(self.db,dict(self.approve,draft_id=key,decision='rejected'))
        with self.assertRaisesRegex(ValueError,'REVIEW_REQUIRED'):
            reviews.read(self.db,key,True)

    def test_integrity_errors(self):
        self.save(dict(self.run,id='other',share=30))
        with self.assertRaisesRegex(ValueError,'SCENARIO_MISMATCH'):
            self.call('compare_layouts',base_run_id='run',candidate_run_id='other')
        with self.assertRaisesRegex(ValueError,'EVIDENCE_UNAVAILABLE'):
            self.call('inspect_frame',comparison_id='demo:demo:0:original',shot_id='x',sponsor_id='Aster')
        with patch.object(render,'build_id',return_value={}):
            with self.assertRaisesRegex(ValueError,'STALE_INPUT'):
                self.call('export_preview',**self.partner)
        with self.db.connect() as conn:
            conn.execute('DELETE FROM images')
        with self.assertRaisesRegex(ValueError,'EVIDENCE_UNAVAILABLE'):
            self.call('export_preview',**self.partner)

    def test_rules_and_version_scope(self):
        proposed = self.call('validate_rules',project_version=self.version,
                             draft_rules=[dict(sponsor_id='Aster',locked_zone='W')])
        self.assertTrue(proposed['conflicts'])
        self.assertTrue(proposed['missing_confirmations'])
        summary = self.call('project_summary',project_version=self.version)
        self.assertEqual(summary['sponsors']['Aster']['locked_zone'],'')
        self.assertNotIn('terms',json.dumps(summary))
        self.assertNotIn('reviewer',json.dumps(summary))
        scored = self.call('score_layout',scenario_id='run',layout_id=0)
        self.assertEqual(scored['team_score'],100)
        self.assertNotIn('SECRET',json.dumps(scored))
        self.assertNotIn('HIDDEN',json.dumps(scored))
        self.assertEqual(self.call('optimize_layout',scenario_id='run',baseline_id=0,time_limit_s=1)['moved'],{})
        for name,args in [('get_job',dict(job_id='run')),('export_preview',self.partner),
                          ('project_summary',dict(project_version=self.version))]:
            with self.assertRaises(ValueError):
                assistant.call(self.db,'another-version',name,args)
        for edit in [dict(priority=False),dict(terms='edit'),dict(max_loss_points=1000)]:
            with self.assertRaises(ValueError):
                self.call('validate_rules',project_version=self.version,draft_rules=[dict(edit,sponsor_id='Aster')])
        self.assertEqual(mcp.invoke(None,'approve_export',{})['error']['code'],'UNKNOWN_TOOL')
        self.assertEqual(len(assistant.ACTIONS),9)

    def test_incomplete_pack(self):
        self.run['variants']['original']['combined']['0'] = []
        self.save(self.run)
        with self.assertRaisesRegex(ValueError,'EVIDENCE_UNAVAILABLE'):
            self.call('export_preview',**self.partner)

    def test_cancellation_and_retry(self):
        ready, resume = Event(), Event()
        def slow(db,snapshot,share,notify):
            ready.set()
            resume.wait(3)
            notify(done=1)
            raise AssertionError('cancelled job should stop at a frame boundary')
        with patch.object(analysis,'analyze',side_effect=slow):
            job = self.call('optimize_layout',scenario_id=self.version,baseline_id=0,time_limit_s=30)
            self.assertTrue(ready.wait(3))
            key = job['job_id']
            self.assertEqual(self.call('get_job',job_id=key)['status'],'running')
            with self.assertRaisesRegex(ValueError,'JOB_INACTIVE'):
                self.call('cancel_job',job_id='run')
            self.assertEqual(self.call('cancel_job',job_id=key)['status'],'cancelling')
            resume.set()
            self.assertTrue(self.db.render_lock.acquire(timeout=3))
            self.db.render_lock.release()
            self.assertEqual(self.call('get_job',job_id=key)['status'],'cancelled')
            with self.assertRaisesRegex(ValueError,'EVIDENCE_UNAVAILABLE'):
                self.call('compare_layouts',base_run_id=key,candidate_run_id=key)
