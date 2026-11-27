#!/usr/bin/env python3
"""Render a 3D landing page in headless Chrome and screenshot every chapter.

Usage:
    python3 qa_render.py <page.html> <out_dir> [--points 0,0.17,0.33,0.5,0.67,0.83,1]
                         [--settle 3] [--query world=reef] [--no-mobile]

The page must contain the QA hook (see references/templates.md):
    /* QA-HOOK:START */ window.__qa = { go(p) {...} }; /* QA-HOOK:END */
Build it with build_page.py WITHOUT --ship so the hook is still there.

What it does: serves the page's folder over HTTP, starts headless Chrome (software
WebGL), loads the page, waits until window.__qa exists, then for each scroll point
calls __qa.go(p), lets the scene settle and saves desktop_<p>.png (1280x800). Then the
same at 375x812 as mobile_<p>.png for 0, 0.5 and 1, and one reduced-motion frame.

Prints JSON: {"shots": [...], "console_errors": [...], "page_errors": [...],
"webgl": bool, "ok": bool}. ok is false on any page error, console error, missing
hook or no WebGL. Look at every screenshot before calling the page done: the script
proves it renders, not that it looks right.

Chrome is found at $CHROME, in ~/.cache/puppeteer (chrome-headless-shell), or as
google-chrome / chromium / Google Chrome.app. Stdlib only.
"""

import base64
import contextlib
import functools
import glob
import http.server
import json
import os
import random
import shutil
import socket
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

IGNORED = ("GL Driver Message", "GPU stall", "favicon.ico", "Automatic fallback to software WebGL",
           "WebGL-", "swiftshader")


def find_chrome():
    cands = [os.environ.get("CHROME", "")]
    cands += sorted(glob.glob(os.path.expanduser(
        "~/.cache/puppeteer/chrome-headless-shell/*/chrome-headless-shell-*/chrome-headless-shell")), reverse=True)
    cands += [shutil.which(n) or "" for n in ("chrome-headless-shell", "google-chrome", "google-chrome-stable",
                                              "chromium", "chromium-browser")]
    cands += ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    return next((c for c in cands if c and os.path.exists(c)), None)


class WS:
    """Minimal WebSocket client (RFC 6455), enough for the DevTools protocol."""

    def __init__(self, url):
        rest = url.split("://", 1)[1]
        hostport, path = rest.split("/", 1)
        host, port = hostport.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=60)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n"
                           f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
                           "Sec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.sock.recv(4096)
        if b" 101 " not in buf.split(b"\r\n", 1)[0]:
            raise RuntimeError("websocket handshake failed")
        self.pending = buf.split(b"\r\n\r\n", 1)[1]

    def _read(self, n):
        while len(self.pending) < n:
            chunk = self.sock.recv(1 << 20)
            if not chunk:
                raise ConnectionError("devtools socket closed")
            self.pending += chunk
        out, self.pending = self.pending[:n], self.pending[n:]
        return out

    def send(self, text):
        data = text.encode()
        head = bytearray([0x81])
        n = len(data)
        if n < 126:
            head.append(0x80 | n)
        elif n < 65536:
            head += bytes([0x80 | 126]) + struct.pack(">H", n)
        else:
            head += bytes([0x80 | 127]) + struct.pack(">Q", n)
        mask = os.urandom(4)
        self.sock.sendall(bytes(head) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        message = b""
        while True:
            b1, b2 = self._read(2)
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            if (b1 & 0x0F) == 0x8:
                raise ConnectionError("devtools closed the socket")
            if (b1 & 0x0F) in (0x9, 0xA):
                continue
            message += payload
            if b1 & 0x80:
                return message.decode("utf-8", "replace")


class CDP:
    def __init__(self, ws):
        self.ws, self.next_id, self.events = ws, 0, []

    def call(self, method, **params):
        self.next_id += 1
        mid = self.next_id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error'].get('message')}")
                return msg.get("result", {})
            self.events.append(msg)

    def eval(self, expr, await_promise=False):
        r = self.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=await_promise)
        return r.get("result", {}).get("value")

    def pump(self, seconds):
        """Wait in real time while collecting events (frames keep rendering)."""
        end = time.time() + seconds
        while time.time() < end:
            self.eval("1")
            time.sleep(0.25)


def serve(folder):
    handler = functools.partial(type("Quiet", (http.server.SimpleHTTPRequestHandler,),
                                     {"log_message": lambda *a: None}), directory=folder)
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def launch(chrome, profile):
    args = [chrome, "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={profile}",
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
            "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
            "--window-size=1280,800", "about:blank"]
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        args.insert(1, "--no-sandbox")
    proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    port_file = os.path.join(profile, "DevToolsActivePort")
    for _ in range(150):
        if os.path.exists(port_file) and open(port_file).read().strip():
            port = open(port_file).read().split()[0]
            break
        time.sleep(0.1)
    else:
        proc.kill()
        raise RuntimeError("Chrome did not start (no DevToolsActivePort)")
    for _ in range(50):
        try:
            targets = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list"))
            page = next(t for t in targets if t.get("type") == "page")
            return proc, page["webSocketDebuggerUrl"]
        except Exception:  # noqa: BLE001 — Chrome still starting
            time.sleep(0.1)
    proc.kill()
    raise RuntimeError("no page target in Chrome")


def collect(cdp, console_errors, page_errors):
    for ev in cdp.events:
        m, p = ev.get("method"), ev.get("params", {})
        if m == "Runtime.consoleAPICalled" and p.get("type") in ("error", "assert", "warning"):
            text = " ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))
            if not any(s in text for s in IGNORED):
                console_errors.append(f"{p['type']}: {text[:300]}")
        elif m == "Runtime.exceptionThrown":
            d = p.get("exceptionDetails", {})
            page_errors.append((d.get("exception", {}).get("description") or d.get("text", ""))[:400])
        elif m == "Log.entryAdded" and p.get("entry", {}).get("level") == "error":
            text = p["entry"].get("text", "") + " " + p["entry"].get("url", "")
            if not any(s in text for s in IGNORED):
                console_errors.append(f"log: {text[:400]}")
    cdp.events.clear()


def load(cdp, url, timeout=45):
    cdp.call("Page.navigate", url=url)
    end = time.time() + timeout
    while time.time() < end:
        if cdp.eval("!!(window.__qa && typeof window.__qa.go === 'function')"):
            return True
        time.sleep(0.3)
    return False


def shoot(cdp, path):
    data = cdp.call("Page.captureScreenshot", format="png")["data"]
    with open(path, "wb") as fh:
        fh.write(base64.b64decode(data))
    return path


def run(page, out_dir, points, settle, query, mobile):
    page = os.path.abspath(page)
    os.makedirs(out_dir, exist_ok=True)
    chrome = find_chrome()
    if not chrome:
        return {"ok": False, "error": "no Chrome found; set CHROME to a Chrome or chrome-headless-shell binary"}
    httpd = serve(os.path.dirname(page))
    base = f"http://127.0.0.1:{httpd.server_address[1]}/{os.path.basename(page)}?qa=1&v={random.randint(1, 10**6)}"
    if query:
        base += "&" + query
    profile = tempfile.mkdtemp(prefix="qa-chrome-")
    proc, ws_url = launch(chrome, profile)
    shots, console_errors, page_errors = [], [], []
    result = {"chrome": chrome, "url": base}
    try:
        cdp = CDP(WS(ws_url))
        for dom in ("Page", "Runtime", "Log"):
            cdp.call(f"{dom}.enable")
        passes = [("desktop", 1280, 800, False, points, None)]
        if mobile:
            passes.append(("mobile", 375, 812, True, [p for p in (0, 0.5, 1) if True], None))
            passes.append(("reduced", 1280, 800, False, [0.5], "reduce"))
        webgl = False
        for label, w, h, is_mobile, pts, motion in passes:
            cdp.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1,
                     mobile=is_mobile)
            cdp.call("Emulation.setEmulatedMedia",
                     features=[{"name": "prefers-reduced-motion", "value": motion or "no-preference"}])
            if not load(cdp, base):
                result["error"] = ("window.__qa never appeared: add the QA hook and build without --ship"
                                   if not page_errors else "page failed before the QA hook ran")
                collect(cdp, console_errors, page_errors)
                break
            webgl = webgl or bool(cdp.eval(
                "(() => { const c = document.querySelector('canvas'); if (!c) return false;"
                " const g = c.getContext('webgl2') || c.getContext('webgl'); return !!g; })()"))
            cdp.pump(settle)
            for p in pts:
                cdp.eval(f"window.__qa.go({float(p)})")
                cdp.pump(settle)
                shots.append(shoot(cdp, os.path.join(out_dir, f"{label}_{p:g}.png")))
            collect(cdp, console_errors, page_errors)
        result.update(webgl=webgl)
    finally:
        with contextlib.suppress(Exception):
            proc.kill()
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    result.update(shots=shots, console_errors=sorted(set(console_errors)), page_errors=sorted(set(page_errors)))
    result["ok"] = (not result.get("error") and result.get("webgl", False)
                    and not result["console_errors"] and not result["page_errors"])
    return result


def main(argv):
    pos = [a for a in argv if not a.startswith("--")]
    opts = {}
    for i, a in enumerate(argv):
        if a.startswith("--") and i + 1 < len(argv) and not argv[i + 1].startswith("--"):
            opts[a] = argv[i + 1]
            pos = [x for x in pos if x != argv[i + 1]]
    if len(pos) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    points = [float(x) for x in opts.get("--points", "0,0.17,0.33,0.5,0.67,0.83,1").split(",")]
    result = run(pos[0], pos[1], points, float(opts.get("--settle", 3)), opts.get("--query", ""),
                 "--no-mobile" not in argv)
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
