"""Scoped offline reports. Only a separate human decision can unlock a final copy."""
from base64 import b64encode
from datetime import datetime, timezone
from html import escape
import json
from uuid import uuid4

from . import comparison
from .assets import digest, require


def picture(db, sha):
    with db.connect() as conn:
        row = conn.execute('SELECT png FROM images WHERE sha=?', (sha,)).fetchone()
    require(row and digest(row[0]) == sha, 'EVIDENCE_UNAVAILABLE: preview image missing.')
    return 'data:image/png;base64,' + b64encode(row[0]).decode('ascii')


def scores(option, sponsor, partner):
    result = option['sponsors'][sponsor]
    counts = []
    for channel, unit in [('vertical','ms of video'), ('photo','photos')]:
        if channel in result['channels']:
            stat = result['channels'][channel]
            counts.append(f"{stat['passing']} / {stat['total']} {unit}")
    zone = '' if partner else ' · '+escape(option['layout'][sponsor])
    return f"<b>{result['score']:.2f} pts</b>{zone}<br>" + ' · '.join(counts)


def document(db, pair, scope, approval=None):
    # Build from individual fields. Never serialize a run, options object, or review record.
    left, right, index, crop = pair
    a, b = left['variants'][crop], right['variants'][crop]
    before, after = a['ranking']['options'][0], b['ranking']['options'][index]
    partner = scope['audience'] == 'partner'
    sid = scope.get('sponsor_id')
    shot = scope.get('shot_id')
    require((partner and sid in after['sponsors']) or (not partner and sid is None),
            'Choose exactly one sponsor for a partner report.')
    sponsors = [sid] if partner else list(after['sponsors'])
    title = escape(sid) + ' / Visibility' if partner else 'Team visibility'
    audience = 'Partner' if partner else 'Internal only'
    status = 'DRAFT · For review only' if not approval else 'APPROVED · ' + approval
    team = '' if partner else f"<p>Team score &nbsp; {before['score']:.2f} → {after['score']:.2f}</p>"
    if not partner and after['reasons']:
        team += '<p>Excluded from recommendation</p>'
    if right['example']:
        team += '<p>Fictional example · Hypothetical cameras</p>'
    rows = ''.join(f"<tr><th>{escape(s)}</th><td>{scores(before,s,partner)}</td><td>{scores(after,s,partner)}</td>"
                   f"<td>{after['sponsors'][s]['delta']:+.2f}</td></tr>" for s in sponsors)
    photos = ''
    if shot is not None:
        pos = next((i for i,v in enumerate(b['shots']) if v['shot_id']==shot), None)
        require(pos is not None, 'EVIDENCE_UNAVAILABLE: select an existing shot.')
        def image(view, option, layout, label):
            if partner:
                frame = view['frames'][sid+'/'+option['layout'][sid]][pos]
                require(frame['id'] == sid+'/'+option['layout'][sid], 'EVIDENCE_UNAVAILABLE')
            else:
                frame = view['combined'][str(layout)][pos][0]
            return f'<figure><img alt="{label}" src="{picture(db,frame["preview"])}"><figcaption>{label}</figcaption></figure>'
        label = 'Isolated sponsor view' if partner else 'Complete layout'
        photos = (f'<h2>{label} · {b["shots"][pos]["source_kind"]} camera</h2><section>'
                  + image(a,before,0,'Baseline') + image(b,after,index,'Selected') + '</section>')
    share = right['share']
    selected = 'Baseline selected' if not index else ('Alternative selected' if partner else 'Layout '+str(index))
    watermark = '' if approval else '<aside>DRAFT</aside>'
    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>Gridform · {status}</title>
<style>
*{{box-sizing:border-box}}body{{margin:auto;max-width:850px;padding:4%;color:#172133;font:14px/1.55 system-ui}}
header,section{{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}}
header{{border-bottom:2px solid #15233b;padding-bottom:14px;font-weight:700}}
strong{{color:{'#157353' if approval else '#bb3914'}}}
h1{{letter-spacing:-.04em;font-size:clamp(22px,5vw,34px);margin:20px 0 4px}}h2{{font-size:16px;margin-top:26px}}
p,footer{{color:#506078}}table{{width:100%;text-align:left;border-collapse:collapse;font-size:clamp(10px,2.8vw,14px);table-layout:fixed}}
th,td{{padding:12px 3px;overflow-wrap:anywhere;border-bottom:1px solid #ccd5db}}th:first-child{{width:21%}}th:last-child{{width:15%}}
figure{{margin:0;width:48%;text-align:center}}img{{max-height:310px;width:100%;object-fit:contain;background:#eef1f5}}
section,tr{{break-inside:avoid}}aside{{position:fixed;top:38%;left:12%;font-size:20vw;color:rgba(180,58,12,.11);transform:rotate(-24deg);pointer-events:none}}
footer{{font-size:12px;margin-top:20px}}@media print{{body{{padding:0}}}}
</style><body>{watermark}<header>Gridform / {audience}<strong>{status}</strong></header>
<h1>{title}</h1><p>{crop.capitalize()} crop · {share}% video · {100-share}% photo · {selected}</p>
{team}<table><thead><tr><th>Sponsor</th><th>Baseline</th><th>Selected</th><th>Δ pts</th></tr></thead><tbody>{rows}</tbody></table>
{photos}<footer>Projected visibility across the full shot pack. A pass requires front-facing ink, at least 80% visible and a short edge of at least 2.5% of the smaller output dimension. This simulation cannot establish audience recognition or contractual delivery.</footer></body></html>"""


def preview(db, version, args):
    pair = comparison.lookup(db, version, args['comparison_id'])
    scope = dict(args, project_version=version)
    html = document(db, pair, scope)
    key = uuid4().hex
    with db.connect() as conn:
        conn.execute('INSERT INTO drafts VALUES (?,?,?,?)',
                     (key, pair[1]['id'], json.dumps(scope), digest([scope,html])))
    return dict(draft_id=key, status='DRAFT', path='/api/reviews/'+key+'/draft',
                eligible=not pair[1]['variants'][pair[3]]['ranking']['options'][pair[2]]['reasons'])


def read(db, key, final=False):
    with db.connect() as conn:
        row = conn.execute('''SELECT scope, checksum, decision, reviewed_at FROM drafts
            LEFT JOIN decisions ON drafts.id=decisions.draft_id WHERE drafts.id=?''', (key,)).fetchone()
    require(row, 'EVIDENCE_UNAVAILABLE: unknown draft.')
    scope, checksum, decision, reviewed = row
    scope = json.loads(scope)
    pair = comparison.lookup(db, scope['project_version'], scope['comparison_id'])
    html = document(db, pair, scope)
    require(digest([scope,html]) == checksum, 'STALE_INPUT: prepare a fresh preview.')
    if final:
        require(decision == 'approved', 'REVIEW_REQUIRED: no approval exists for this draft.')
        html = document(db, pair, scope, reviewed[:10])
    return html, pair, decision


def decide(db, body):
    require(isinstance(body,dict) and set(body)=={'draft_id','reviewer','decision','confirmed','note'},
            'Review the exact draft before deciding.')
    key, name, note, decision = (body[k] for k in ('draft_id','reviewer','note','decision'))
    require(isinstance(key,str) and isinstance(name,str) and 1 <= len(name.strip()) <= 100
            and isinstance(note,str) and len(note)<=1000 and decision in ('approved','rejected'),
            'Provide a reviewer name and decision.')
    _, pair, previous = read(db, key)
    require(not previous, 'This draft already has a decision.')
    if decision == 'approved':
        require(body['confirmed'] is True, 'Confirm the scope and rights for all visible artwork.')
        require(not pair[1]['variants'][pair[3]]['ranking']['options'][pair[2]]['reasons'],
                'Excluded layouts are for review only.')
    now = datetime.now(timezone.utc).isoformat()
    with db.connect() as conn:
        saved = conn.execute('INSERT OR IGNORE INTO decisions VALUES (?,?,?,?,?)',
                             (key,name.strip(),decision,now,note.strip()))
        require(saved.rowcount == 1, 'This draft already has a decision.')
    return dict(draft_id=key, decision=decision)


def history(db, run_id):
    with db.connect() as conn:
        rows = conn.execute('''SELECT drafts.id, scope, reviewer, decision, reviewed_at, note FROM drafts
            LEFT JOIN decisions ON drafts.id=decisions.draft_id WHERE run_id=? ORDER BY drafts.rowid DESC''',(run_id,))
        return [dict(draft_id=k, scope=json.loads(s), reviewer=r, decision=d, reviewed_at=t, note=n)
                for k,s,r,d,t,n in rows]
