import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest

from packages.scoring.engine import optimize
from services.project.server import create_server
from services.project.store import RunStore


class StoreTests(unittest.TestCase):
    def test_runs_survive_reopen_and_are_immutable_snapshots(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "runs.sqlite3"
            store = RunStore(path)
            first = store.save(optimize())
            first["candidate"]["code"] = "changed outside store"
            second = store.save(optimize({"photo_min": 70}))
            reopened = RunStore(path)
            self.assertEqual(reopened.get(first["run_id"])["candidate"]["code"], "NCW")
            self.assertNotEqual(first["run_id"], second["run_id"])
            self.assertEqual(len(reopened.list()), 2)
            self.assertIsNone(reopened.get("unknown"))


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.server = create_server(0, Path(cls.folder.name) / "runs.sqlite3")
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.folder.cleanup()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        connection.request(method, path, body, headers or {})
        response = connection.getresponse()
        status = response.status
        result = json.loads(response.read())
        connection.close()
        return status, result

    def post(self, body):
        return self.request("POST", "/api/optimize", json.dumps(body), {"Content-Type": "application/json"})

    def test_project_and_optimize_roundtrip(self):
        status, project = self.request("GET", "/api/project")
        self.assertEqual(status, 200)
        self.assertEqual(project["evidence_type"], "synthetic_counts")
        status, result = self.post({"vertical_share": 60})
        self.assertEqual(status, 200)
        self.assertEqual(result["candidate"]["code"], "NCW")
        self.assertFalse(result["frame_evidence_available"])
        _, saved = self.request("GET", "/api/runs/" + result["run_id"])
        self.assertEqual(saved, result)
        _, runs = self.request("GET", "/api/runs")
        self.assertIn(result["run_id"], [run["run_id"] for run in runs["runs"]])

    def test_invalid_and_infeasible_are_distinct(self):
        status, result = self.post({"vertical_share": 101})
        self.assertEqual(status, 400)
        self.assertEqual(result["error"]["code"], "INVALID_SCENARIO")
        status, result = self.post({"photo_min": 90})
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "infeasible")

    def test_nonfinite_json_rejected(self):
        status, _ = self.request("POST", "/api/optimize", '{"vertical_share":NaN}', {"Content-Type": "application/json"})
        self.assertEqual(status, 400)

    def test_frame_evidence_never_fabricated(self):
        status, result = self.request("GET", "/api/frames/approach_007")
        self.assertEqual(status, 409)
        self.assertEqual(result["error"]["code"], "EVIDENCE_UNAVAILABLE")

    def test_live_preview_thresholds_are_independent_of_saved_runs(self):
        _, before = self.request("GET", "/api/runs")
        sample = dict(full_pixels=1000, visible_pixels=800, visible_width=40,
                      visible_height=27, front_facing=True)
        def verdict(fields):
            return self.request("POST", "/api/measure", json.dumps(fields),
                                {"Content-Type": "application/json"})
        self.assertTrue(verdict(sample)[1]["pass"])
        self.assertEqual(verdict(sample | {"visible_height": 26})[1]["reasons"], ["TOO_SMALL"])
        self.assertEqual(verdict(sample | {"visible_pixels": 1001})[0], 400)
        self.assertEqual(verdict({"pass": True})[0], 400)
        self.assertEqual(self.request("GET", "/api/runs")[1], before)

    def test_remote_origin_cannot_create_run(self):
        status, _ = self.request("POST", "/api/optimize", "{}", {"Content-Type": "application/json", "Origin": "https://example.com"})
        self.assertEqual(status, 403)

    def test_host_restriction(self):
        status, _ = self.request("GET", "/api/project", headers={"Host": "untrusted.example"})
        self.assertEqual(status, 403)


if __name__ == "__main__":
    unittest.main()
