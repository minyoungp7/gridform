"""Separate append-only tables for demo runs and local project snapshots."""

from contextlib import closing, contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
import threading
from uuid import uuid4


class RunStore:
    def __init__(self, path):
        self.render_lock = threading.Lock()
        self.job_lock = threading.Lock()
        self.cancel_requested = False
        self.active_run = None
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.executescript("""
                CREATE TABLE IF NOT EXISTS pilots (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS pilot_photos (
                    study TEXT, sha TEXT, png BLOB NOT NULL, PRIMARY KEY(study,sha));
                CREATE TABLE IF NOT EXISTS pilot_seats (
                    token TEXT PRIMARY KEY, study TEXT, slot INTEGER, sequence TEXT, UNIQUE(study,slot));
                CREATE TABLE IF NOT EXISTS pilot_votes (
                    token TEXT, sample TEXT, answers TEXT, elapsed INTEGER, submitted TEXT,
                    PRIMARY KEY(token,sample));
                CREATE TABLE IF NOT EXISTS drafts (
                    id TEXT PRIMARY KEY, run_id TEXT NOT NULL, scope TEXT NOT NULL, checksum TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS decisions (
                    draft_id TEXT PRIMARY KEY REFERENCES drafts(id), reviewer TEXT NOT NULL,
                    decision TEXT NOT NULL, reviewed_at TEXT NOT NULL, note TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS draft_history ON drafts (run_id);
                CREATE TABLE IF NOT EXISTS measurements (key TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS images (sha TEXT PRIMARY KEY, png BLOB NOT NULL);
                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY, version TEXT NOT NULL, created_at TEXT NOT NULL,
                    payload TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS analysis_history ON analyses (version,created_at);
            """)
            connection.execute("CREATE TABLE IF NOT EXISTS runs (run_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)")
            connection.execute("""CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY, project_id TEXT NOT NULL, created_at TEXT NOT NULL,
                reviewer TEXT NOT NULL, payload TEXT NOT NULL)""")

    def save_project(self, snapshot):
        meta = dict(id=uuid4().hex, project_id=snapshot['project']['manifest']['project_id'],
                    created_at=datetime.now(timezone.utc).isoformat(), reviewer=snapshot['review']['reviewer'])
        with self.connect() as connection:
            connection.execute("INSERT INTO projects VALUES (:id,:project_id,:created_at,:reviewer,:payload)",
                               dict(meta, payload=json.dumps(snapshot, allow_nan=False)))
        return meta

    def projects(self):
        with self.connect() as connection:
            connection.row_factory = sqlite3.Row
            return [dict(row) for row in connection.execute(
                "SELECT id, project_id, created_at, reviewer FROM projects ORDER BY created_at DESC")]

    def project(self, key):
        with self.connect() as connection:
            row = connection.execute("SELECT payload FROM projects WHERE id=?", (key,)).fetchone()
        return json.loads(row[0]) if row else None

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path, timeout=10)) as connection, connection:
            yield connection

    def save(self, result):
        run = {**result, "run_id": "run-" + uuid4().hex[:12],
               "created_at": datetime.now(timezone.utc).isoformat()}
        payload = json.dumps(run, ensure_ascii=False, allow_nan=False)
        with self.connect() as connection:
            connection.execute("INSERT INTO runs VALUES (?, ?, ?)", (run["run_id"], run["created_at"], payload))
        return run

    def get(self, run_id):
        with self.connect() as connection:
            row = connection.execute("SELECT payload FROM runs WHERE run_id = ?", (run_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def list(self, limit=50):
        with self.connect() as connection:
            rows = connection.execute("SELECT payload FROM runs ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
        return [json.loads(row[0]) for row in rows]
