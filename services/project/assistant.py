"""Typed, version-scoped actions. No approval, file, or project mutation tool."""
from . import analysis, comparison, intake, reviews
from .assets import require, digest

STRING = dict(type='string', minLength=1, maxLength=200)
LAYOUT = dict(type='integer', minimum=0, maximum=99)
VERSION = {'project_version': STRING}


def obj(properties, optional=()):
    return dict(type='object', additionalProperties=False, properties=properties,
                required=[k for k in properties if k not in optional])


RULE = obj(dict(sponsor_id=STRING, locked_zone=dict(type='string',maxLength=80),
                max_loss_points=dict(type='number', minimum=0, maximum=100),
                priority=dict(type='integer',minimum=1,maximum=999999999)),
           ('locked_zone','max_loss_points','priority'))

ACTIONS = {
    'project_summary': ('List approved inputs, scenario IDs and measurement jobs for this version.', obj(VERSION)),
    'validate_rules': ('Preview proposed locks, priorities or loss limits. No edits are saved.',
                       obj(dict(**VERSION,draft_rules=dict(type='array',maxItems=100,items=RULE)))),
    'score_layout': ('Score an approved scenario from project_summary. Layout 0 is the baseline.',
                     obj(dict(scenario_id=STRING,layout_id=LAYOUT))),
    'optimize_layout': ('Return the measured optimum or start a job. Baseline ID must be 0.',
                        obj(dict(scenario_id=STRING,baseline_id=dict(type='integer',enum=[0]),
                                 time_limit_s=dict(type='integer',minimum=1,maximum=3600)))),
    'compare_layouts': ('Compare the baseline to a verified layout. Defaults to the recommended layout.',
                        obj(dict(base_run_id=STRING,candidate_run_id=STRING,layout_id=LAYOUT,
                                 crop=dict(type='string',enum=list(comparison.CROPS))), ('layout_id','crop'))),
    'inspect_frame': ('Inspect matching measured frames with local-only image references.',
                      obj(dict(comparison_id=STRING,shot_id=STRING,sponsor_id=STRING))),
    'export_preview': ('Prepare a watermarked draft. Partner requires one sponsor. Omit shot_id for scores only.',
                       obj(dict(comparison_id=STRING,audience=dict(type='string',enum=['internal','partner']),
                                sponsor_id=STRING,shot_id=STRING), ('sponsor_id','shot_id'))),
    'get_job': ('Read local measurement progress.', obj(dict(job_id=STRING))),
    'cancel_job': ('Request cancellation of a running measurement at a frame boundary.',obj(dict(job_id=STRING)))
}


def validate(value, schema):
    kind = schema['type']
    types = {'integer':(int,), 'number':(int,float), 'string':(str,), 'array':(list,), 'object':(dict,)}
    require(type(value) in types[kind], 'Expected '+kind+'.')
    if 'enum' in schema:
        require(value in schema['enum'], 'Invalid choice.')
    if kind == 'object':
        require(set(schema['required']) <= set(value) <= set(schema['properties']), 'Missing or unknown argument.')
        for key, item in value.items():
            validate(item, schema['properties'][key])
    elif kind == 'string':
        require(schema.get('minLength',0) <= len(value) <= schema.get('maxLength',200), 'Invalid ID length.')
    elif kind == 'array':
        require(len(value) <= schema['maxItems'], 'Too many rules.')
        for item in value:
            validate(item, schema['items'])
    elif 'minimum' in schema:
        require(schema['minimum'] <= value <= schema['maximum'], 'Number outside allowed range.')


def rules(snapshot):
    return {r['sponsor_id']:dict(eligible=r['eligible'], locked_zone=r['locked_zone'],
                                priority=int(r['priority']), max_loss_points=float(r['max_loss_points']))
            for r in snapshot['report']['rows']}


def propose(snapshot, edits):
    preview = rules(snapshot)
    changes, conflicts, locks = [], [], {}
    seen = set()
    for edit in edits:
        sid = edit['sponsor_id']
        require(sid in preview and sid not in seen, 'Unknown or repeated sponsor.')
        seen.add(sid)
        row = preview[sid]
        for key, value in edit.items():
            if key != 'sponsor_id' and row[key] != value:
                changes.append(dict(sponsor_id=sid,field=key))
                row[key] = value
    for sid, row in preview.items():
        zone = row['locked_zone']
        if not zone:
            continue
        if zone not in row['eligible'] or snapshot['report']['baseline'][sid] != zone:
            conflicts.append(f'{sid} lock conflicts with approved placements or baseline.')
        if zone in locks:
            conflicts.append(f'{sid} and {locks[zone]} claim the same slot.')
        locks[zone] = sid
    return dict(preview=preview,conflicts=conflicts,missing_confirmations=changes,saved=False)


def progress(run):
    out = {k:run[k] for k in ('status','done','total','hits','stage','share') if k in run}
    if run['status']=='blocked':
        out['error'] = 'TIME_LIMIT' if 'TIME_LIMIT' in run.get('error','') else 'EVIDENCE_UNAVAILABLE'
    return dict(out,job_id=run['id'],run_id=run['id'])


def measure(db, version, snapshot, args):
    scenario = args['scenario_id']
    layout = args.get('layout_id',0)
    require(layout < len(snapshot['options']['layouts']), 'Unknown layout.')
    if scenario == 'formula-example' and scenario == version:
        share = 60
    else:
        source = comparison.run_for(db,version,scenario,False)
        share = source['share']
        if source['status'] in ('running','complete'):
            return source
    with db.connect() as conn:
        row = conn.execute("""SELECT id FROM analyses WHERE version=? AND json_extract(payload,'$.share')=?
                           AND json_extract(payload,'$.status') IN ('complete','running')
                           ORDER BY created_at DESC LIMIT 1""", (version, share)).fetchone()
    if row:
        cached = comparison.run_for(db,version,row[0],False)
        if cached['status'] in ('running','complete'):
            return cached
    return analysis.start(db,dict(version=version,fingerprint=snapshot['report']['fingerprint'],share=share),
                          args.get('time_limit_s'))


def call(db, version, name, args):
    require(isinstance(name,str) and name in ACTIONS, 'Unknown assistant action.')
    validate(args,ACTIONS[name][1])
    require(isinstance(version,str) and args.get('project_version',version)==version,
            'PROJECT_DENIED: use the configured project version.')
    if name == 'compare_layouts':
        pair = comparison.resolve(db,version,args['base_run_id'],args['candidate_run_id'],
                                  args.get('layout_id'),args.get('crop','original'))
        return comparison.compare(*pair)
    if name == 'inspect_frame':
        return comparison.inspect(*comparison.lookup(db,version,args['comparison_id']),
                                  args['shot_id'],args['sponsor_id'])
    if name == 'export_preview':
        return reviews.preview(db,version,args)
    if name in ('get_job','cancel_job'):
        run = comparison.run_for(db,version,args['job_id'],False)
        return progress(run) if name == 'get_job' else analysis.cancel(db,run['id'])

    snapshot = intake.example() if version=='formula-example' else db.project(version)
    require(snapshot, 'PROJECT_DENIED: unknown project version.')
    report = snapshot['report']
    if version!='formula-example':
        require(digest(snapshot['project'])==report['fingerprint'] and
                snapshot['review'].get('fingerprint')==report['fingerprint'], 'STALE_INPUT: review the current version.')
        checked = intake.reviewed(snapshot)
        require(digest(checked['report'])==digest(report),'STALE_INPUT: review the current version.')
    if name == 'project_summary':
        with db.connect() as conn:
            jobs = conn.execute("""SELECT id,json_extract(payload,'$.share') FROM analyses
                                WHERE version=? ORDER BY created_at DESC LIMIT 50""",(version,)).fetchall()
        pack = snapshot['project']['manifest']['pack']
        scenarios = [dict(scenario_id=k,share=s) for k,s in jobs]
        if version=='formula-example':
            scenarios.append(dict(scenario_id=version,share=60))
        return dict(project_version=version, sponsors=rules(snapshot), baseline=report['baseline'],
                    slots=list(snapshot['project']['manifest']['zones']), shot_pack=pack['id'],
                    shots=[s['shot_id'] for s in pack['shots']], scenarios=scenarios,
                    layouts=len(snapshot['options']['layouts']),
                    unresolved=['Search truncated'] if snapshot['options']['truncated'] else [])
    if name == 'validate_rules':
        return propose(snapshot,args['draft_rules'])
    run = measure(db,version,snapshot,args)
    status = progress(run)
    if run['status']!='complete':
        return status
    view = run['variants']['original']
    ranking = view['ranking']
    options = ranking['options']
    index = args.get('layout_id',ranking['winner'])
    option = options[index]
    summary = dict(status,layout_id=index,team_score=option['score'],verified=str(index) in view['combined'],
                   coverage=dict(shots=len(view['shots']),missing=0),sensitive=run['sensitive'])
    if name=='score_layout':
        scores = {}
        for sid,score in option['sponsors'].items():
            channels = {channel:{k:stat[k] for k in ('total','passing','score')}
                        for channel,stat in score['channels'].items() if channel in ('photo','vertical')}
            scores[sid] = dict(score=score['score'],delta=score['delta'],channels=channels)
        return dict(summary, sponsors=scores)
    moved = {s:z for s,z in option['layout'].items() if options[0]['layout'][s]!=z}
    rejected = [dict(layout_id=i,reasons=o['reasons']) for i,o in enumerate(options) if o['reasons']]
    return dict(summary,solver_status='optimal',moved=moved,rejected=rejected,
                layout=option['layout'],baseline_score=options[0]['score'],team_delta=option['delta'])
