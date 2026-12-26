"""Validate a portable local project before any baseline can enter the version library."""
import base64
import csv
import io
import json
import re
import struct
from pathlib import Path

from .assets import (check_zone, cross, decode, digest, dot, faces, glb, number,
                     png_size, require, sub, vector)

FIXTURE = Path(__file__).resolve().parents[2] / 'fixtures/intake'


def sample():
    def asset(name):
        return base64.b64encode((FIXTURE / name).read_bytes()).decode('ascii')
    manifest = json.loads((FIXTURE / 'manifest.json').read_text())
    return {'manifest': manifest, 'csv': (FIXTURE / 'agreements.csv').read_text(),
            'model': asset('formula.glb'), 'logos': {k: asset(k+'.png') for k in manifest['artwork']}}


def text(value, label):
    require(isinstance(value,str) and value.strip(), f"Enter {label}.")
    return value.strip()


def identifier(value):
    require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,79}', text(value,'a stable ID')) and value == value.strip(),
            f"Invalid ID {value!r}. Use letters, numbers, dots, underscores and hyphens.")
    return value


def agreements(source):
    fields = 'sponsor_id art_id priority eligible_zones baseline_zone locked_zone max_loss_points'.split()
    reader = csv.DictReader(io.StringIO(text(source,'sponsor CSV').lstrip('\ufeff')), strict=True)
    header = reader.fieldnames or []
    require(len(header) == len(set(header)) and set(header) in (set(fields),set(fields+['terms'])),
            'Use the sponsor CSV template. Only the terms column is optional.')
    rows, sponsors, art_ids, locks = [], set(), set(), {}
    for row in reader:
        label = f"CSV row {reader.line_num}"
        require(None not in row and None not in row.values(), f"{label}: incorrect number of fields.")
        sponsor, art = identifier(row['sponsor_id']),identifier(row['art_id'])
        require(sponsor not in sponsors and art not in art_ids, f"{label}: duplicate sponsor or art ID.")
        sponsors.add(sponsor)
        art_ids.add(art)
        eligible = [identifier(z) for z in row['eligible_zones'].split('|')]
        base, lock = row['baseline_zone'], row['locked_zone']
        require(len(set(eligible)) == len(eligible) and base in eligible and (not lock or lock in eligible),
                f"{label}: check the eligible zones, baseline and lock.")
        if lock:
            require(lock not in locks, f"{label}: conflicting locks on {lock} with {locks.get(lock)}.")
            locks[lock] = sponsor
        require(re.fullmatch('[0-9]{1,9}',row['priority']) and int(row['priority'])>0, f"{label}: priority must be a positive integer.")
        require(re.fullmatch(r'[0-9]+(?:\.[0-9]+)?',row['max_loss_points']) and 0 <= float(row['max_loss_points']) <= 100,
                f"{label}: loss limit must be 0–100 points.")
        rows.append(dict(row, row=reader.line_num, eligible=eligible, terms=row.get('terms','').strip()))
    require(1 <= len(rows) <= 100, "Supply between 1 and 100 sponsors.")
    return rows


def shots(pack):
    identifier(pack['id'])
    text(pack['permission'],'shot source permission')
    seen = set()
    require(isinstance(pack['shots'],list) and pack['shots'], "Add at least one shot.")
    for shot in pack['shots']:
        key = identifier(shot['shot_id'])
        require(key not in seen, f"Duplicate shot {key}.")
        seen.add(key)
        require(shot['source_kind'] in ('manual','fitted','hypothetical'), f"{key}: label the camera source.")
        direction = sub(vector(shot['look_at_m'],key),vector(shot['camera_m'],key))
        side = cross(direction,vector(shot['up'],key))
        require(dot(side,side)>1e-12 and 0<number(shot['vertical_fov_deg'],key)<180, f"{key}: invalid camera pose or FOV.")
        w,h = vector(shot['source_px'],key,2,True)
        ow,oh = vector(shot['output_px'],key,2,True)
        x,y,cw,ch = vector(shot['crop_xywh_px'],key,4)
        require(all(type(v) is int for v in (w,h,ow,oh,x,y,cw,ch)) and 0<=x<x+cw<=w and 0<=y<y+ch<=h,
                f"{key}: use integer pixels and a positive crop inside the source.")
        require(abs(cw*oh-ch*ow)<=max(ow,oh), f"{key}: crop and output aspect ratios differ.")
        if shot['channel']=='vertical':
            require(type(shot['time_ms']) is int and shot['time_ms']>=0 and type(shot['duration_ms']) is int and
                    shot['duration_ms']>0, f"{key}: supply nonnegative time and positive duration in milliseconds.")
        else:
            require(shot['channel']=='photo' and 'duration_ms' not in shot and 'time_ms' not in shot,
                    f"{key}: use vertical with milliseconds or photo with equal weight.")
    return digest(pack)


def inspect_project(project):
    require(set(project) == {'manifest','model','logos','csv'}, "Supply manifest, model, logos and csv.")
    m = project['manifest']
    identifier(m['project_id'])
    text(m['owner'],'project owner')
    pack_id = shots(m['pack'])
    rows = agreements(project['csv'])
    car, art, zones = m['car'], m['artwork'], m['zones']
    text(car['version'],'body version')
    text(car['permission'],'model source permission')
    require(set(art)==set(project['logos'])=={r['art_id'] for r in rows}, "Match each CSV art ID to one artwork record and PNG.")
    require(set(m['fits']) == {r['sponsor_id'] for r in rows}, "Match placement records to sponsor IDs.")
    model = decode(project['model'],'car GLB')
    meshes, measured, scale = glb(model,car)
    protected = set()
    require(isinstance(m['protected'],list), "List protected surfaces.")
    for area in m['protected']:
        text(area['reason'],'protected surface reason')
        protected.update(faces(meshes,area))
    used = {}
    for key,zone in zones.items():
        identifier(key)
        tris = faces(meshes,zone)
        require(not protected.intersection(tris), f"{key}: protected surface.")
        require(isinstance(zone['conflicts'],list) and set(zone['conflicts']) <= set(zones)-{key}, f"{key}: invalid conflicts.")
        for tri in tris:
            for other in used.get(tri, ()):
                require(other in zone['conflicts'] or key in zones[other]['conflicts'], f"{key} shares triangles with {other}. Declare a conflict.")
            used.setdefault(tri, []).append(key)
        check_zone(key,zone,tris)

    files, placements, baseline = {}, {}, {}
    for row in rows:
        sponsor, key, base = row['sponsor_id'],row['art_id'],row['baseline_zone']
        require(not row['locked_zone'] or row['locked_zone']==base, f"{sponsor}: baseline violates lock.")
        require(set(row['eligible'])<=set(zones), f"{sponsor}: unknown eligible zone.")
        for other in baseline.values():
            require(base != other and base not in zones[other]['conflicts'] and other not in zones[base]['conflicts'],
                    f"Baseline conflict between {base} and {other}.")
        baseline[sponsor] = base
        text(art[key]['version'], key+' version')
        text(art[key]['permission'], key+' source permission')
        png = decode(project['logos'][key],key+'.png')
        pw,ph = png_size(png)
        files[key] = {'sha256':digest(png),'pixels':[pw,ph]}
        mw,mh = vector(art[key]['minimum_mm'],key,2,True)
        fits = m['fits'][sponsor]
        require(set(fits)==set(row['eligible']),f"{sponsor}: supply one placement per eligible zone.")
        placements[sponsor] = {}
        for zid,fit in fits.items():
            zone = zones[zid]
            label = sponsor+' / '+zid
            width,dx,dy = vector(fit,label)
            height = width*ph/pw
            require(width>=mw and height>=mh, f"{label}: artwork below minimum size.")
            require(all(size+2*(abs(offset)+zone['clear_mm'])<=limit for size,offset,limit in
                        zip((width,height),(dx,dy),zone['size_mm'])),f"{label}: artwork or clear space outside slot.")
            pos = [c+(dx*r+dy*u)/1000 for c,r,u in zip(zone['center_m'],zone['right'],zone['up'])]
            placements[sponsor][zid] = {'center_m':pos, 'size_mm':[width,height]}
    return {'fingerprint':digest(project),'pack_hash':pack_id,'model_hash':digest(model),'scale':scale,
            'length_mm':measured,'mesh_count':len(meshes),'artwork':files,'baseline':baseline,
            'rules_hash':digest([project['csv'],zones,m['fits'],m['protected']]),'rows':rows,'placements':placements}


def validate(project):
    try:
        return inspect_project(project)
    except KeyError as exc:
        raise ValueError(f"Missing record or field: {exc.args[0]}") from None
    except (struct.error, TypeError, IndexError, AttributeError, csv.Error) as exc:
        raise ValueError(f"Invalid project structure or asset: {exc}") from None


def _layout_options(report, zones):
    """Bounded feasibility search only. Never assign synthetic scores to an imported layout."""
    baseline = report['baseline']
    rows = sorted(report['rows'], key=lambda r: (not r['locked_zone'], len(r['eligible'])))
    options = [baseline]
    visited = 0
    current = {}

    def visit(index):
        nonlocal visited
        if index == len(rows):
            if current != baseline:
                options.append(dict(current))
            return
        row = rows[index]
        for z in ([row['locked_zone']] if row['locked_zone'] else sorted(row['eligible'])):
            visited += 1
            if visited > 50000 or len(options) > 100:
                return
            if any(z == prev or z in zones[prev]['conflicts'] or prev in zones[z]['conflicts']
                   for prev in current.values()):
                continue
            current[row['sponsor_id']] = z
            visit(index + 1)
            del current[row['sponsor_id']]

    visit(0)
    return {'layouts':options[:100], 'truncated':len(options)>100 or visited>50000}


def reviewed(body):
    project, review = body.get('project'), body.get('review')
    report = validate(project)
    require(isinstance(review,dict) and review.get('fingerprint') == report['fingerprint'],
            "Project changed. Check the updated inputs before approval.")
    text(review.get('reviewer'),'reviewer name')
    require(review.get('approved') is True, "Confirm permission, agreements and all eligible fits.")
    notes = review.get('resolutions',{})
    require(isinstance(notes,dict) and all(isinstance(v,str) for v in notes.values()), "Invalid term resolutions.")
    for row in report['rows']:
        if row['terms']:
            text(notes.get(row['sponsor_id']),f"a confirmed interpretation for {row['sponsor_id']} on row {row['row']}")
    return {'project':project,'review':review,'report':report,
            'options':_layout_options(report,project['manifest']['zones'])}


def example():
    """Fixed internal test case. No caller assets or reviewer identity are accepted here."""
    project = sample()
    report = validate(project)
    return {'project':project,'report':report,
            'options':_layout_options(report,project['manifest']['zones'])}
