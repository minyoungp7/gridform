#!/usr/bin/env python3
"""Open this workspace's built viewer from Finder, with no Node runtime needed."""

from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import webbrowser

from services.project.server import DIST, create_server
from packages.scoring.engine import PROJECT


def already_running(port):
    connection = HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        connection.request("GET", "/api/project")
        response = connection.getresponse()
        if response.status != 200:
            return False
        data = json.loads(response.read(64 * 1024))
        return isinstance(data, dict) and data.get("id") == PROJECT["id"]
    except (OSError, ValueError, HTTPException):
        return False
    finally:
        connection.close()


if __name__ == "__main__":
    if not (DIST / "index.html").is_file():
        raise SystemExit(f"Build the viewer first. See {Path(__file__).resolve().parent / 'README.md'}")
    port = 8000
    if already_running(port):
        webbrowser.open(f"http://127.0.0.1:{port}/")
    else:
        try:
            server = create_server(port)
        except OSError:
            server = create_server(0)
        with server:
            url = f"http://127.0.0.1:{server.server_port}/"
            print(f"Gridform is running at {url}\nPress Control-C to stop.", flush=True)
            webbrowser.open(url)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
