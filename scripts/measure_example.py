"""Populate local example evidence without creating a project or person approval."""
from pathlib import Path
from time import sleep
from services.project import analysis, intake
from services.project.store import RunStore


def main():
    db = RunStore(Path(__file__).resolve().parents[1]/'data/runs.sqlite3')
    fingerprint = intake.example()['report']['fingerprint']
    run = analysis.start(db,dict(version='formula-example',fingerprint=fingerprint,share=60))
    while run['status']=='running':
        sleep(.5)
        run = analysis.read_run(db,run['id'])
    if run['status']!='complete':
        raise SystemExit(run['error'])
    result = run['variants']['original']['ranking']
    print('Example',run['id'],'recommended layout',result['winner'],'scores',[v['score'] for v in result['options']])


if __name__=='__main__':
    main()
