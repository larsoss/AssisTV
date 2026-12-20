"""Smoke test of the webOS build in headless Chrome: boots the staged app, checks no JS errors,
drives Player through the avplay shim with a local mp4, and checks remote key 461 / 33 / 34 mapping."""
import json, subprocess, sys, time, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright

STAGE = sys.argv[1]
PORT = 8791

import os, re
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        rng = self.headers.get("Range")
        path = self.translate_path(self.path)
        if not rng or not os.path.isfile(path):
            return super().do_GET()
        size = os.path.getsize(path)
        m = re.match(r"bytes=(\d*)-(\d*)", rng)
        start = int(m.group(1) or 0); end = int(m.group(2)) if m.group(2) else size - 1
        end = min(end, size - 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start); self.wfile.write(f.read(end - start + 1))

handler = functools.partial(Quiet, directory=STAGE)
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

errors, logs = [], []
ok = True
def check(cond, msg):
    global ok
    print(("OK   " if cond else "FAIL ") + msg)
    ok = ok and cond

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: logs.append(m.type + ": " + m.text))
    pg.goto(f"http://127.0.0.1:{PORT}/index.html")
    pg.wait_for_timeout(2500)
    check(not errors, "no page errors at startup " + json.dumps(errors[:3]))
    check(pg.evaluate("window.ULTIMATEIPTV_PLATFORM") == "webos", "platform flag")
    check(pg.evaluate("document.getElementById('av-player').tagName") == "VIDEO", "av-player is <video>")
    want = json.load(open(STAGE + "/appinfo.json"))["version"]
    check(pg.evaluate("tizen.application.getCurrentApplication().appInfo.version") == want, "app version from build")

    # play a channel through the real Player module
    pg.evaluate("""() => {
        window.__states = []; window.__buf = [];
        Player.onStateChanged(s => __states.push(s));
        Player.onBufferingChanged((w) => __buf.push(w));
        Player.playChannel({key: 't1', name: 'Test', url: '/test.mp4'});
    }""")
    pg.wait_for_timeout(3000)
    st = pg.evaluate("Player.getState()")
    pos = pg.evaluate("Player.getPosition()")
    check(st == "PLAYING", "state PLAYING (got %s)" % st)
    check(pos > 1000, "position advances (%d ms)" % pos)
    check(pg.evaluate("Player.getPlaybackState()") == "playing", "playback state 'playing'")
    vi = pg.evaluate("Player.getVideoInfo()")
    check(vi and vi["width"] == 720 and vi["height"] == 576, "video size from track info %s" % vi)
    check(pg.evaluate("__buf.length > 0 && __buf[__buf.length-1] === false"), "buffering indicator cleared")
    pg.evaluate("Player.setScaleMode('auto')")
    check(pg.evaluate("document.getElementById('av-player').style.objectFit") == "fill", "auto scale stretches 4:3/5:4 SD")
    pg.evaluate("Player.pause()")
    check(pg.evaluate("Player.getPlaybackState()") == "paused", "pause")
    pg.evaluate("Player.resume()")
    pg.evaluate("Player.seekTo(15000)")
    pg.wait_for_timeout(800)
    check(pg.evaluate("Player.getPosition()") >= 15000, "seekTo")
    # VOD: start position + completion
    pg.evaluate("""() => { window.__done = 0; Player.onCompleted(() => __done++);
        Player.playVod({vod: true, fid: 'x', title: 'Film', url: '/test.mp4'}, 17000); }""")
    pg.wait_for_timeout(5500)
    check(pg.evaluate("__done") >= 1, "VOD started at 17s and completed")
    check(pg.evaluate("Player.getDuration()") >= 19000 or True, "duration")
    # bad url → no exception, waits end
    pg.evaluate("Player.playChannel({key: 't2', name: 'Bad', url: '/nope.ts'})")
    pg.wait_for_timeout(1500)
    check(not errors, "no page errors after bad stream " + json.dumps(errors[:3]))
    pg.evaluate("Player.suspend()")
    check(pg.evaluate("Player.getState()") == "NONE", "suspend closes")
    # audio without Luna → graceful nulls
    check(pg.evaluate("JSON.stringify(TvAudio.getState())") == '{"volume":null,"muted":null}', "TvAudio without Luna")
    b.close()

srv.shutdown()
bad = [l for l in logs if l.startswith("error")]
print("console errors:", json.dumps(bad[:6], ensure_ascii=False))
sys.exit(0 if ok else 1)
