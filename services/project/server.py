"""Loopback-only project API and production frontend server, standard library only.

Run from the repository root: python3 -m services.project.server --port 8000
During development, Vite proxies /api to this server. After `pnpm build`,
the same service serves apps/viewer/dist without Node.js.
"""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import urlsplit

from packages.scoring.engine import PROJECT, Scenario, ValidationError, optimize
from packages.scoring.measurements import classify_measurement
from .store import RunStore
from . import intake, analysis, assistant, reviews, pilot
from .assets import digest


ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps/viewer/dist"
MAX_BODY_BYTES = 16_384
MAX_PROJECT_BYTES = 48 * 1024 * 1024


class ProjectHandler(SimpleHTTPRequestHandler):
    server_version = "Gridform/0.5"

    def __init__(self, *args, store, **kwargs):
        self.store = store
        super().__init__(*args, directory=str(DIST), **kwargs)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        super().end_headers()

    def send_json(self, status, data):
        content = json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def error(self, status, code, message):
        self.send_json(status, {"error": {"code": code, "message": message}})

    def action_error(self, exc):
        codes = ("STALE_INPUT","SCENARIO_MISMATCH","EVIDENCE_UNAVAILABLE","RENDER_ERROR",
                 "MISSING_COVERAGE","PROJECT_DENIED","REVIEW_REQUIRED","JOB_INACTIVE")
        return self.error(409, next((c for c in codes if c in str(exc)), "INVALID_RUN"), str(exc))

    def local_request(self):
        host = self.headers.get("Host", "")
        try:
            parsed = urlsplit("http://" + host)
        except ValueError:
            return False
        return parsed.hostname in {"127.0.0.1", "localhost", "::1"}

    def do_GET(self):
        if not self.local_request():
            return self.error(403, "LOCAL_ONLY", "Use localhost or 127.0.0.1 to access this local project.")
        path = urlsplit(self.path).path.rstrip("/")
        if path == "/api/health":
            return self.send_json(200, {"status": "ok", "version": "0.5.0"})
        if path == "/api/pilots":
            return self.send_json(200, pilot.listing(self.store))
        if path.startswith("/api/pilots/photo/"):
            try:
                content = pilot.photo(self.store,*path.split("/")[-2:])
            except ValueError as exc:
                return self.action_error(exc)
            self.send_response(200)
            self.send_header("Content-Type","image/png")
            self.send_header("Cache-Control","private, no-store")
            self.send_header("Cross-Origin-Resource-Policy","same-origin")
            self.send_header("Content-Length",str(len(content)))
            self.end_headers()
            return self.wfile.write(content)
        if path.startswith("/api/reviews/history/"):
            return self.send_json(200, reviews.history(self.store,path.split("/")[-1]))
        if path.startswith("/api/reviews/"):
            parts = path.split("/")
            if len(parts)!=5 or parts[-1] not in ("draft","final"):
                return self.error(404, "NOT_FOUND", "Unknown report.")
            key, mode = parts[-2:]
            try:
                content = reviews.read(self.store, key, mode=="final")[0].encode()
            except ValueError as exc:
                return self.action_error(exc)
            self.send_response(200)
            self.send_header("Content-Type","text/html; charset=utf-8")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(content)))
            self.send_header("Content-Security-Policy","sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'")
            if mode=="final":
                self.send_header("Content-Disposition",'attachment; filename="gridform-approved.html"')
            self.end_headers()
            return self.wfile.write(content)
        if path.startswith("/api/images/"):
            sha = path.removeprefix("/api/images/")
            with self.store.connect() as conn:
                row = conn.execute("SELECT png FROM images WHERE sha=?", (sha,)).fetchone()
            if not row or digest(row[0]) != sha:
                return self.error(404, "EVIDENCE_UNAVAILABLE", "Missing or corrupt evidence image.")
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(row[0])))
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.end_headers()
            return self.wfile.write(row[0])
        if path.startswith("/api/evidence/history/"):
            version = path.removeprefix("/api/evidence/history/")
            with self.store.connect() as conn:
                rows = conn.execute("SELECT id, created_at FROM analyses WHERE version=? ORDER BY created_at DESC", (version,)).fetchall()
            return self.send_json(200, [dict(id=k, created_at=t) for k,t in rows])
        if path.startswith("/api/evidence/"):
            run = analysis.read_run(self.store,path.removeprefix("/api/evidence/"))
            if not run:
                return self.error(404, "EVIDENCE_UNAVAILABLE", "Measurement run not found.")
            return self.send_json(200, run)
        if path == "/api/intake/sample":
            return self.send_json(200, intake.sample())
        if path == "/api/projects":
            return self.send_json(200, self.store.projects())
        if path.startswith("/api/projects/"):
            snapshot = self.store.project(path.removeprefix("/api/projects/"))
            if snapshot is None:
                return self.error(404, "VERSION_NOT_FOUND", "Unknown project version.")
            return self.send_json(200, snapshot)
        if path == "/api/project":
            return self.send_json(200, PROJECT)
        if path == "/api/runs":
            return self.send_json(200, {"runs": self.store.list()})
        if path.startswith("/api/runs/"):
            run = self.store.get(path.removeprefix("/api/runs/"))
            if run is None:
                return self.error(404, "RUN_NOT_FOUND", "No saved run has that ID.")
            return self.send_json(200, run)
        if path.startswith("/api/frames") or path == "/api/inspect-frame":
            return self.error(409, "EVIDENCE_UNAVAILABLE", "This demo contains aggregate synthetic counts only. Individual passing frames and masks are unavailable.")
        if path.startswith("/api/") or path == "/api":
            return self.error(404, "NOT_FOUND", "Unknown API endpoint.")
        if not (DIST / "index.html").is_file():
            return self.error(503, "VIEWER_NOT_BUILT", "Build the viewer with pnpm build, or use the Vite development server.")
        # Serve only built frontend files. Never expose source or the data store.
        translated = Path(self.translate_path(self.path)).resolve()
        if not translated.is_relative_to(DIST.resolve()):
            return self.error(404, "NOT_FOUND", "File not found.")
        if translated.is_dir() and translated != DIST.resolve():
            return self.error(404, "NOT_FOUND", "File not found.")
        if not translated.is_file() and "." not in Path(path).name:
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        if not self.local_request():
            return self.error(403, "LOCAL_ONLY", "Use localhost or 127.0.0.1 to access this local project.")
        origin = self.headers.get("Origin")
        if origin:
            try:
                origin_parts = urlsplit(origin)
                approved = origin_parts.scheme == "http" and origin_parts.hostname in {"127.0.0.1", "localhost", "::1"}
            except ValueError:
                approved = False
            if not approved:
                return self.error(403, "ORIGIN_REJECTED", "Only local browser origins may create runs.")
        path = urlsplit(self.path).path
        is_project = path in {"/api/projects", "/api/intake/check"}
        is_pilot = path in {"/api/pilots/new","/api/pilots/template","/api/pilots/manage","/api/pilots/blind"}
        if not is_project and not is_pilot and path not in {"/api/optimize", "/api/measure", "/api/assistant", "/api/reviews", "/api/evidence", "/api/evidence/compare"}:
            return self.error(404, "NOT_FOUND", "Unknown API endpoint.")
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self.error(415, "JSON_REQUIRED", "Send an application/json scenario.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.error(400, "INVALID_REQUEST", "Invalid content length.")
        if is_project and not 0 < length <= MAX_PROJECT_BYTES:
            return self.error(413, "INVALID_BODY_SIZE", "Supply a project bundle up to 48 MiB.")
        if is_pilot and not 0 < length <= (128*1024*1024 if path=="/api/pilots/new" else 256*1024):
            return self.error(413,"INVALID_BODY_SIZE","Reduce the study size or intended display dimensions.")
        if not is_pilot and not is_project and not 0 < length <= MAX_BODY_BYTES:
            return self.error(413, "INVALID_BODY_SIZE", "The scenario must be a non-empty JSON body of at most 16 KiB.")
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"), parse_constant=lambda value: (_ for _ in ()).throw(ValueError("Non-finite JSON numbers are invalid.")))
            if is_pilot:
                if not isinstance(body,dict):
                    raise ValueError("Supply a pilot request.")
                if path=="/api/pilots/template":
                    return self.send_json(200,pilot.template(self.store,body.get("run")))
                handler = {"/api/pilots/new":pilot.create, "/api/pilots/manage":pilot.manage,
                           "/api/pilots/blind":pilot.blind}[path]
                return self.send_json(200,handler(self.store,body))
            if path == "/api/assistant":
                if not isinstance(body,dict) or set(body)!={"name","version","arguments"}:
                    raise ValueError("Supply version, tool and arguments.")
                return self.send_json(200, assistant.call(self.store,body["version"],body["name"],body["arguments"]))
            if path == "/api/reviews":
                if not origin:
                    return self.error(403,"ORIGIN_REJECTED","Record decisions in the local viewer.")
                return self.send_json(201, reviews.decide(self.store,body))
            if path == "/api/evidence":
                return self.send_json(202, analysis.start(self.store, body))
            if path == "/api/evidence/compare":
                return self.send_json(200, analysis.compare(self.store,body))
            if is_project:
                if not isinstance(body, dict):
                    raise ValueError("Supply a project object.")
                if path == "/api/intake/check":
                    return self.send_json(200, intake.validate(body))
                snapshot = intake.reviewed(body)
                return self.send_json(201, {"version": self.store.save_project(snapshot), "options": snapshot["options"]})
            if path == "/api/measure":
                # Preview measurements are ephemeral and cannot become a scored run.
                fields = {"full_pixels", "visible_pixels", "visible_width", "visible_height", "front_facing"}
                if not isinstance(body, dict) or set(body) != fields:
                    raise ValidationError("Supply both ink counts, visible bounds and front_facing.")
                return self.send_json(200, classify_measurement(**body, output_width=1080, output_height=1920))
            scenario = Scenario.from_dict(body)
            result = optimize(scenario)
        except (ValueError, OverflowError, RecursionError) as exc:
            if is_pilot or path.startswith("/api/evidence") or path in ("/api/assistant","/api/reviews"):
                return self.action_error(exc)
            if is_project:
                return self.error(400, "INVALID_PROJECT", str(exc))
            return self.error(400, "INVALID_MEASUREMENT" if path == "/api/measure" else "INVALID_SCENARIO", str(exc))
        return self.send_json(200, self.store.save(result))


def create_server(port=8000, database=None):
    store = RunStore(database or ROOT / "data/runs.sqlite3")
    return ThreadingHTTPServer(("127.0.0.1", port), partial(ProjectHandler, store=store))


def main():
    parser = argparse.ArgumentParser(description="Local Gridform project service")
    parser.add_argument("--port", default=8000, type=int)
    parser.add_argument("--database", type=Path, default=ROOT / "data/runs.sqlite3")
    args = parser.parse_args()
    server = create_server(args.port, args.database)
    print(f"Gridform: http://127.0.0.1:{server.server_port} (local workspace)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
