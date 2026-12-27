#!/usr/bin/env python3
"""Local preview of Jerrekt's Garage. Standard library only, no bot, no database.

Serves public/ at /, data/diagnostics/*.json at /data/diagnostics/, and fakes the
bot's API from data/logs/*.json + data/cars.json so the page can be run and
screenshotted on any machine.

    python3 tools/preview_server.py                # signed out, http://127.0.0.1:8765/
    python3 tools/preview_server.py --signed-in    # as the owner, with one pending friend car
    python3 tools/preview_server.py --port 0       # any free port (printed on the first line)

The `due` rows are FAKE: fixed sample rows so all four states show. Visits and
odometer come from the log files. The logs' `notes` and `source` never leave here.
"""
import argparse
import json
import mimetypes
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
PUBLIC, DATA = ROOT / "public", ROOT / "data"
OWNER = "Jerrekt"
CAR_KEYS = ("id", "name", "chassis", "year")  # the only fields copied from a log's "car"

# Preview-only sample rows, same shape as the bot's due_list(). Not real intervals.
FAKE_DUE = [
    {"job": "Oil change", "status": "overdue", "label": "Overdue", "text": "1,200 mi over (preview sample)", "safety": False},
    {"job": "Brake fluid", "status": "soon", "label": "Due soon", "text": "by Feb 2027 (preview sample)", "safety": True},
    {"job": "Spark plugs", "status": "unknown", "label": "No record", "text": "Never logged", "safety": False},
    {"job": "Coolant", "status": "ok", "label": "OK", "text": "18,000 mi left (preview sample)", "safety": False},
]


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def cars():
    """Every data/logs/*.json as a car in the bot's API shape (see bot/app.py car_full)."""
    meta = read_json(DATA / "cars.json", {}).get("cars", {})
    out = []
    for f in sorted((DATA / "logs").glob("*.json")):
        log = read_json(f, None)
        if not isinstance(log, dict) or not isinstance(log.get("car"), dict):
            continue
        c = {k: log["car"].get(k) for k in CAR_KEYS}
        c["id"] = c["id"] or f.stem
        m = meta.get(c.get("chassis") or "", {})
        c["year"] = c["year"] or m.get("year")
        for k in ("model", "tag"):
            if m.get(k):
                c[k] = m[k]
        visits = []
        for i, v in enumerate(log.get("visits") or [], 1):
            visits.append({"id": i, "date": v.get("date"), "miles": v.get("miles"), "raw": v.get("raw"),
                           "jobs": [{"name": j.get("name"), "system": j.get("system"),
                                     "work_type": j.get("type"), "parts": j.get("parts")}
                                    for j in v.get("jobs") or []]})
        visits.sort(key=lambda v: (v["miles"] if v["miles"] is not None else -1, v["date"] or "", v["id"]), reverse=True)
        top = next((v for v in visits if v["miles"] is not None), None)
        c.update(status="active", public=True,
                 odometer={"miles": top["miles"] if top else None, "date": top["date"] if top else None},
                 visits=visits, due=[dict(d) for d in FAKE_DUE], pace=None)
        out.append(c)
    return out


def me(signed_in):
    if not signed_in:
        return {"signed_in": False, "login": True}
    mine = [dict(c, owner=OWNER) for c in cars()]
    friend = {"id": "friend-civic", "name": "Friend's Civic (preview)", "chassis": "civic", "year": 2008,
              "owner": "Friend", "status": "pending", "public": False,
              "odometer": {"miles": None, "date": None}, "visits": [], "due": [], "pace": None}
    return {"signed_in": True, "known": True, "admin": True, "admin_name": OWNER, "user": {"name": OWNER},
            "cars": mine + [friend], "kits": read_json(DATA / "kits.json", {}).get("jobs", [])}


class Handler(BaseHTTPRequestHandler):
    server_version = "GaragePreview"
    protocol_version = "HTTP/1.1"  # keep-alive; every reply carries Content-Length
    signed_in = False
    quiet = False

    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, obj, code=200):
        self.send(code, json.dumps(obj).encode(), "application/json")

    def send_file(self, path):
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith(("javascript", "json")):
            ctype += "; charset=utf-8"
        self.send(200, path.read_bytes(), ctype)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/public":
            return self.send_json({"cars": [{k: v for k, v in c.items() if k != "owner"} for c in cars()],
                                   "generated": time.time()})
        if path == "/api/me":
            return self.send_json(me(self.signed_in))
        if path.startswith(("/api/", "/auth/")):
            return self.send_json({"detail": "Not in the preview."}, 404)
        if path.startswith("/data/"):
            # Only data/diagnostics/<name>.json. Logs, kits and cars.json are never served raw.
            m = re.fullmatch(r"/data/diagnostics/([A-Za-z0-9_-]+\.json)", path)
            f = DATA / "diagnostics" / m.group(1) if m else None
            return self.send_file(f) if f and f.is_file() else self.send_json({"detail": "Not found"}, 404)
        f = (PUBLIC / path.lstrip("/")).resolve()
        if f.is_dir():
            f = f / "index.html"
        if PUBLIC.resolve() not in f.parents or not f.is_file():
            return self.send(404, b"Not found\n", "text/plain; charset=utf-8")
        self.send_file(f)

    do_HEAD = do_GET

    def do_POST(self):
        self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 1 << 20))
        path = urlsplit(self.path).path
        if path in ("/api/act", "/auth/logout"):
            return self.send_json({"ok": True})  # accepted, nothing changes
        self.send_json({"detail": "Not in the preview."}, 404)


def main():
    ap = argparse.ArgumentParser(description="Local preview server for Jerrekt's Garage (fake bot).")
    ap.add_argument("--port", type=int, default=8765, help="port on 127.0.0.1 (0 = any free port)")
    ap.add_argument("--signed-in", action="store_true", help="answer /api/me as the signed-in owner")
    ap.add_argument("--quiet", action="store_true", help="no request log")
    a = ap.parse_args()
    Handler.signed_in, Handler.quiet = a.signed_in, a.quiet
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    print(f"http://127.0.0.1:{srv.server_address[1]}/  ({'signed in as ' + OWNER if a.signed_in else 'signed out'})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
