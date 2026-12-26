import base64
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from services.project.intake import agreements, reviewed, sample, validate
from services.project.store import RunStore


class Intake(unittest.TestCase):
    def setUp(self):
        self.p = sample()
        self.m = self.p['manifest']
        self.review = {'reviewer':'Test designer', 'approved':True, 'resolutions':{}}

    def body(self):
        self.review['fingerprint'] = validate(self.p)['fingerprint']
        return dict(project=self.p, review=self.review)

    def test_version_round_trip(self):
        snapshot = reviewed(self.body())
        report = snapshot['report']
        self.assertEqual(report['baseline'],{'Aster':'L','Pico':'N','Vale':'W'})
        self.assertEqual(report['placements']['Aster']['L']['size_mm'],[540,135])
        self.assertEqual(report['artwork']['art_a']['pixels'],[512,128])
        self.assertAlmostEqual(report['length_mm'],3937.5)
        self.assertEqual(report['rows'][2]['row'],4)
        self.assertEqual(report['rows'][2]['locked_zone'],'W')
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'intake.db'
            store = RunStore(path)
            key = store.save_project(snapshot)['id']
            self.m['pack']['shots'][0]['camera_m'][0] = 8
            changed = reviewed(self.body())
            self.assertNotEqual(changed['report']['pack_hash'],report['pack_hash'])
            self.assertEqual(changed['report']['rules_hash'],report['rules_hash'])
            store.save_project(changed)
            other = RunStore(path)
            self.assertEqual(len(other.projects()),2)
            self.assertEqual(other.list(),[])
            self.assertEqual(validate(other.project(key)['project']),report)
            self.assertIsNone(other.project('missing'))

    def test_permission_and_scale(self):
        for key,val in [('units','unknown'),('forward','-X'),('length_mm',1200),('permission',' '),('version','')]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                validate(dict(self.p,manifest=dict(self.m,car=dict(self.m['car'],**{key:val}))))

    def test_missing_or_corrupt_asset(self):
        with self.assertRaises(ValueError):
            validate(dict(self.p,model=base64.b64encode(b'wrong').decode()))
        with self.assertRaises(ValueError):
            validate(dict(self.p,logos={'art_a':'xyz'}))
        self.p['logos']['art_p']=self.p['logos']['art_p'][:-12]
        with self.assertRaisesRegex(ValueError,'PNG'):
            validate(self.p)

    def test_scope_and_clearance(self):
        for field,val in [('mesh','gone'),('triangles',[0]),('triangles',[2]),('center_m',[0,0,0]),
                          ('clear_mm',100),('size_mm',[1000,168]),('up',[0,0,1])]:
            with self.subTest(field=field),self.assertRaises(ValueError):
                m=deepcopy(self.m)
                m['zones']['L'][field]=val
                validate(dict(self.p,manifest=m))
        self.m['protected'].append({'mesh':'sidepod','triangles':[1],'reason':'Number'})
        with self.assertRaisesRegex(ValueError,'protected'):
            validate(self.p)

    def test_all_eligible_fits_required_even_off_baseline(self):
        for fit in ([210,15,0],[60,0,0],[200,0,300],None):
            self.m['fits']['Aster']['N']=fit
            with self.assertRaises(ValueError):
                validate(self.p)
        del self.m['fits']['Aster']['N']
        with self.assertRaisesRegex(ValueError,'eligible zone'):
            validate(self.p)

    def test_exclusions_and_locks(self):
        csv=self.p['csv']
        with self.assertRaisesRegex(ValueError,'conflicting locks'):
            agreements(csv.replace('L,,5','L,L,5').replace('N,,5','N,L,5'))
        with self.assertRaisesRegex(ValueError,'violates lock'):
            validate(dict(self.p,csv=csv.replace('L,,5','L,N,5')))
        self.m['zones']['N']['conflicts']=['L']
        with self.assertRaisesRegex(ValueError,'Baseline conflict'):
            validate(self.p)

    def test_agreements_use_ids(self):
        for before,after in [('Pico','Vale'),('art_p','art_v'),('L|N','N'),('art_a,3','art_a,0'),('L,,5','L,,-1')]:
            with self.assertRaises(ValueError):
                agreements(self.p['csv'].replace(before,after))
        with self.assertRaises(ValueError):
            validate(dict(self.p,csv=self.p['csv'].replace('art_p','missing')))

    def test_review_is_explicit_and_bound_to_inputs(self):
        body = self.body()
        with self.assertRaisesRegex(ValueError,'Confirm'):
            reviewed(dict(body,review=dict(self.review,approved=False)))
        self.p['csv']=self.p['csv'].replace('L,,5,','L,,5,"Premium, side preferred"')
        with self.assertRaisesRegex(ValueError,'changed'):
            reviewed(body)
        with self.assertRaisesRegex(ValueError,'interpretation'):
            reviewed(self.body())
        self.review['resolutions']['Aster']='Side or nose as agreed'
        reviewed(body)
        self.m['fits']['Aster']['L'][0]=500
        with self.assertRaisesRegex(ValueError,'changed'):
            reviewed(body)

    def test_shot_validation(self):
        for field,value in [('shot_id','side'),('source_kind','observed'),('up',[0,0,0]),('vertical_fov_deg',180),
                            ('source_px',[0,20]),('crop_xywh_px',[2700,0,1215,2160]),('crop_xywh_px',[0,0,1000,2160]),
                            ('duration_ms',0),('time_ms',-1),('output_px',[1080,True]),('camera_m',[0,.48,0])]:
            m=deepcopy(self.m)
            m['pack']['shots'][1][field]=value
            with self.subTest(field=field),self.assertRaises(ValueError):
                validate(dict(self.p,manifest=m))

    def test_search_requires_review_and_observes_locks(self):
        self.assertNotIn('options',validate(self.p))
        self.assertEqual(reviewed(self.body())['options']['layouts'],[
            {'Aster':'L','Pico':'N','Vale':'W'}, {'Aster':'N','Pico':'L','Vale':'W'}])
        self.p['csv']=self.p['csv'].replace('L,,5','L,L,5')
        self.assertEqual(reviewed(self.body())['options']['layouts'],[{'Aster':'L','Pico':'N','Vale':'W'}])
