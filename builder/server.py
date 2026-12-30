"""Private LAN worker. Put TLS and access control in front on a VPS."""
import os
import secrets
import shutil
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from .core import CACHE, ROOT, SCHEMA, build, init_keys, job

lock = threading.Lock()
active = None
failures = {}


def request_path(path):
    empty, version, arch, protocols, packing, name = path.split("/")
    key = job(arch, protocols, packing)
    if empty or version != SCHEMA or name not in ("manifest", "manifest.sig", "concord") or path != f"/{SCHEMA}/{key}/{name}":
        raise ValueError("invalid path")
    return key, name


def worker(key):
    global active
    try:
        build(key)
    except Exception:
        traceback.print_exc()
        with lock:
            failures[key] = time.monotonic() + 60
    finally:
        with lock:
            active = None


def status(key, name):
    global active
    with lock:
        if active == key:
            return 202
        if failures.get(key, 0) > time.monotonic():
            return 503
        if (CACHE / key / "manifest.sig").is_file() and (CACHE / key / "concord").is_file():
            return 200
        if name != "manifest" or os.getenv("CACHE_ONLY") == "1":
            return 404
        if active is not None:
            return 429
        if shutil.disk_usage(ROOT).free < 4 * 1024**3:
            return 507
        active = key
        threading.Thread(target=worker, args=(key,)).start()
        return 202


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # The URL contains a private pairing token.

    def do_GET(self):
        try:
            _, token, route = self.path.split("/", 2)
            if not secrets.compare_digest(token.encode(), self.server.token.encode()):
                return self.send_error(403)
            key, name = request_path("/" + route)
        except ValueError:
            return self.send_error(400)
        code = status(key, name)
        self.send_response(code)
        self.send_header("Cache-Control", "no-store")
        if code != 200:
            self.end_headers()
            return
        with (CACHE / key / name).open("rb") as stream:
            self.send_header("Content-Length", str(os.fstat(stream.fileno()).st_size))
            self.end_headers()
            shutil.copyfileobj(stream, self.wfile)


if __name__ == "__main__":
    os.umask(0o077)
    init_keys()
    token = ROOT / "token"
    if not token.exists():
        token.write_text(secrets.token_hex(20))
    server = ThreadingHTTPServer((os.getenv("BIND", "127.0.0.1"), int(os.getenv("PORT","8787"))), Handler)
    server.token = token.read_text().strip()
    url = os.getenv("PUBLIC_URL", "http://127.0.0.1:8787").rstrip("/")
    pub = (ROOT / "public").read_text().splitlines()[-1]
    print(f"LuCI: {url}/{server.token}#{pub}", flush=True)
    server.serve_forever()
