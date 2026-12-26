"""Synthetic unit fixtures. No field study or human response is represented here."""
import base64
from copy import deepcopy
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import zlib

from services.project import pilot
from services.project.assets import digest
from services.project.store import RunStore


def fixture_png(value):
    def chunk(tag,data):
        return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    pixels = (b'\0'+bytes([value,20,40])*100)*100
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',100,100,8,2,0,0,0))
            +chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))


def fixture_frame(sid,passed):
    return dict(id=sid+'/L',full_pixels=100,visible_pixels=80 if passed else 79,front_facing=True,
                visible_width=25,visible_height=40,preview=digest(fixture_png(4)),render_ok=True,**{'pass':passed})


class PilotTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = RunStore(Path(tmp.name)/'test.db')
        view = dict(shots=[dict(shot_id=s,source_kind='fitted',channel='photo',output_px=[1000,1000])
                          for s in ['one','two','three']],
                    combined={'0':[[fixture_frame('A',True),fixture_frame('B',False)] for _ in range(3)]})
        self.run = dict(status='complete',id='test',version='V',fingerprint='fake',example=False,variants=dict(original=view))
        replacement = patch.object(pilot.analysis,'read_run',return_value=self.run)
        replacement.start()
        self.addCleanup(replacement.stop)
        rows = [dict(shot=s,event='train' if i==0 else 'race',family='side' if i<2 else 'front',
                     width=100,phase='held' if i else 'tuning',png=base64.b64encode(fixture_png(i)).decode())
                for i,s in enumerate(['one','two','three'])]
        self.body = dict(run='test',name='Unit fixture',permission='Test only',installed=True,
                         example=False,duration=1500,rows=rows)
        self.criteria = dict(reviewer='Fixture',reason='Test',coverage=80,edge_tenths=25)

    def start(self):
        self.key = pilot.create(self.db,self.body)['id']
        self.seats = self.manage('read')['seats']

    def manage(self,action,**kwargs):
        return pilot.manage(self.db,dict(id=self.key,action=action,**kwargs))

    def vote(self,i,a,b):
        token = self.seats[i]['token']
        item = pilot.blind(self.db,dict(token=token))
        self.assertEqual(set(item),{'slot','example','duration','done','total','sample','width','height','image','sponsors'})
        submission = dict(token=token,sample=item['sample'],answers={'A':a,'B':b},elapsed=1500)
        next_item = pilot.blind(self.db,submission)
        with self.assertRaises(ValueError):
            pilot.blind(self.db,submission)
        return next_item

    def test_separation_and_permissions(self):
        for edit in [dict(installed=False),dict(permission=''),dict(duration=0)]:
            with self.assertRaises(ValueError):
                pilot.create(self.db,dict(self.body,**edit))
        for edit in [dict(event='TRAIN'),dict(phase='bad'),dict(shot='one'),dict(width=140),
                     dict(png=self.body['rows'][0]['png']),dict(shot='nonexistent')]:
            bad = deepcopy(self.body)
            bad['rows'][1].update(edit)
            with self.assertRaises(ValueError):
                pilot.create(self.db,bad)
        self.run['example']=True
        with self.assertRaises(ValueError):
            self.start()
        self.run['example']=False
        self.run['variants']['original']['shots'][1]['source_kind']='hypothetical'
        with self.assertRaisesRegex(ValueError,'matched'):
            self.start()
        self.assertEqual(pilot.listing(self.db),[])

    def test_freeze_and_unresolved(self):
        self.start()
        with self.assertRaises(ValueError):
            self.manage('freeze',**self.criteria)
        for i in range(3):
            nxt = self.vote(i,['yes','no','unsure'][i],'unsure')
            self.assertNotIn('sample',nxt)
            if i<2:
                self.assertNotIn('records',self.manage('read')['sets']['tuning'])
        observed = self.manage('read')['sets']['tuning']['counts']
        self.assertEqual(observed['unresolved'],2)
        self.assertEqual(observed['split'],1)
        self.assertIsNone(observed['precision'])
        self.assertIsNone(observed['recall'])
        self.assertNotIn('records',self.manage('freeze',**self.criteria)['sets']['held'])
        for action in ('freeze','trial'):
            with self.assertRaises(ValueError):
                self.manage(action,**self.criteria)
        for i in range(3):
            for _ in range(2):
                self.vote(i,'yes' if i==0 else 'no','yes')
        held = self.manage('read')['sets']['held']
        self.assertEqual(held['counts']['false_pass'],2)
        self.assertEqual(held['counts']['false_fail'],2)
        self.assertEqual(held['counts']['precision'],0)
        self.assertEqual(held['families']['side']['split'],1)
        self.assertEqual(held['families']['front']['false_pass'],1)
        case = held['records'][0]['case']
        diagnosed = self.manage('diagnose',case=case,cause='alignment',note='Test')
        self.assertEqual(diagnosed['sets']['held']['records'][0]['diagnosis']['cause'],'alignment')

    def test_held_scores_apply_frozen_cutoffs(self):
        self.start()
        for i in range(3):
            self.vote(i,'yes','no')
        trial = self.manage('trial',coverage=81,edge_tenths=25)
        self.assertEqual(trial['sets']['tuning']['counts']['false_fail'],1)
        self.assertEqual(self.manage('read')['sets']['tuning']['counts']['false_fail'],0)
        self.manage('freeze',**dict(self.criteria,coverage=81))
        for i in range(3):
            for _ in range(2):
                self.vote(i,'yes','no')
        self.assertEqual(self.manage('read')['sets']['held']['counts']['false_fail'],2)
        self.assertTrue(self.run['variants']['original']['combined']['0'][0][0]['pass'])

    def test_timing_and_partial_response(self):
        self.start()
        token = self.seats[0]['token']
        item = pilot.blind(self.db,dict(token=token))
        for edit in [dict(elapsed=100),dict(elapsed=1800),dict(answers={'A':'yes'}),
                     dict(answers={'A':'yes','B':'guess'}),dict(sample='wrong')]:
            data = dict(token=token,sample=item['sample'],elapsed=1500,answers={'A':'yes','B':'no'})
            with self.assertRaises(ValueError):
                pilot.blind(self.db,dict(data,**edit))
        self.assertEqual(self.manage('read')['sets']['tuning']['votes'],0)

    def test_review_and_removal(self):
        self.start()
        meeting = dict(team='Test',lead='Test',usual=20,setup=12,repeat=4,violations=0,decision='Keep',
                       followup='Unknown',suggestions=[dict(suggestion='Move',decision='rejected',reason='Lock')])
        with self.assertRaises(ValueError):
            self.manage('meeting',**meeting)
        self.manage('meeting',confirmed=True,**meeting)
        self.assertEqual(self.manage('read')['meetings'][0]['setup'],12)
        self.vote(0,'yes','no')
        with self.assertRaises(ValueError):
            self.manage('delete',confirm='Wrong')
        self.manage('delete',confirm=self.body['name'])
        with self.db.connect() as conn:
            for name in ('pilots','pilot_votes','pilot_seats','pilot_photos'):
                self.assertEqual(conn.execute('SELECT count(*) FROM '+name).fetchone()[0],0)
