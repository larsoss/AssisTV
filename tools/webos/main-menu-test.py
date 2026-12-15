import json, sys, threading, http.server, functools, socketserver, os, subprocess, shutil
from playwright.sync_api import sync_playwright
# Main menu (Live TV · Movies · Series) with an own M3U playlist, no Home Assistant. Needs Playwright + Chrome
# and ffmpeg for a test clip. Usage:
#   node tools/webos/build-ipk.js --keep-stage /tmp/stage && python3 tools/webos/main-menu-test.py /tmp/stage
STAGE = sys.argv[1]; PORT = 8773
clip = os.path.join(STAGE, "stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x576:rate=25", "-t", "20",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4", clip], check=True)
shutil.copy(clip, os.path.join(STAGE, "stream2"))
os.makedirs(os.path.join(STAGE, "prov"), exist_ok=True)
open(os.path.join(STAGE, "prov", "menu.m3u"), "w").write("""#EXTM3U
#EXTINF:-1 group-title="NL",NPO 1
/stream1
#EXTINF:-1 group-title="NL",RTL 4
/stream2
#EXTINF:-1 group-title="Films",NL - Testfilm (2024)
/movie/u/p/55.mp4
#EXTINF:-1 group-title="Series",Testserie S01E01 Begin
/series/u/p/701.mp4
""")

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p): return super().translate_path(p.split('?')[0])

socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Q, directory=STAGE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{PORT}"
ok = True; errors = []
def check(c, m):
    global ok; print(("OK   " if c else "FAIL ") + m); ok = ok and c

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    def key(name, wait=400):
        pg.keyboard.press(name); pg.wait_for_timeout(wait)
    def back(wait=500):
        pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
            Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }""")
        pg.wait_for_timeout(wait)
    vis = lambda el: pg.evaluate(f"!document.getElementById('{el}').classList.contains('hidden')")
    focus = lambda: pg.evaluate("MainMenuUI.getFocus()")

    pg.goto(base + "/index.html"); pg.wait_for_timeout(800)
    pg.evaluate("""() => localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Mijn IPTV', ownUrl:'%s/prov/menu.m3u'}))""" % base)
    pg.reload(); pg.wait_for_timeout(3500)
    check(not errors, "no page errors " + json.dumps(errors[:3]))
    check(vis("main-menu"), "app starts in the main menu")
    check(pg.evaluate("Player.getState()") != "PLAYING", "nothing plays behind the main menu")
    txt = pg.evaluate("document.getElementById('main-menu').innerText")
    check("Live TV" in txt and "Movies" in txt and "Series" in txt and "2 channels" in txt, "tiles with labels %s" % json.dumps(txt))
    pg.screenshot(path="/tmp/menu.png")

    key("ArrowRight"); check(focus() == "movies", "► → Movies")
    key("Enter", 2000)
    check(vis("vod-view") and not vis("main-menu"), "OK opens the movies screen")
    vt = pg.evaluate("document.getElementById('vod-view').innerText")
    check("Testfilm" in vt and "Testserie" not in vt, "movies only %s" % json.dumps(vt[:200]))
    pg.screenshot(path="/tmp/menu-movies.png")
    back()
    check(vis("main-menu") and focus() == "movies", "RETURN on the movies screen → main menu on Movies")

    key("ArrowRight"); key("Enter", 2000)
    vt = pg.evaluate("document.getElementById('vod-view').innerText")
    check(vis("vod-view") and "Testserie" in vt and "Testfilm" not in vt, "series only %s" % json.dumps(vt[:200]))
    s = pg.evaluate("""async () => { const r = await new Promise(res => setTimeout(res, 10)); return VodUI.getKind(); }""")
    check(s == "series", "VOD screen in series mode")
    back()
    check(focus() == "series", "back on Series")

    key("ArrowLeft"); key("ArrowLeft"); check(focus() == "live", "◄◄ → Live TV")
    key("Enter", 800)
    check(vis("home-view") and not vis("main-menu"), "OK on Live TV opens the channel grid")
    key("Enter", 1500)   # opens with focus on the groups bar → OK goes to the tiles
    key("Enter", 2500)   # OK on a tile → plays the channel
    check(pg.evaluate("Player.getState()") == "PLAYING", "a channel plays from the grid")
    back(); check(vis("home-view"), "RETURN while watching → channel grid")
    back(); check(vis("main-menu") and focus() == "live", "RETURN on the groups bar → main menu")
    check(pg.evaluate("Player.getState()") != "PLAYING", "playback stopped in the menu")

    key("ArrowDown"); check(focus() == "settings", "▼ → buttons row (only Settings: one TV and one VOD playlist)")
    key("Enter", 600); check(vis("settings-view"), "Settings opens over the menu")
    back(); check(vis("main-menu") and not vis("settings-view"), "RETURN closes Settings, menu stays")
    key("ArrowUp"); check(focus() == "live", "▲ → back to the tiles")
    back(); check(vis("exit-dialog"), "RETURN in the main menu → exit dialog")
    back(); check(not vis("exit-dialog") and vis("main-menu"), "RETURN closes the exit dialog")

    # old behaviour: start on the last channel
    pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('tizeniptv.settings.v1')); s.startScreen = 'last';
        localStorage.setItem('tizeniptv.settings.v1', JSON.stringify(s)); }""")
    pg.reload(); pg.wait_for_timeout(3500)
    check(not vis("main-menu") and pg.evaluate("Player.getState()") == "PLAYING", "setting 'Last channel' starts playing directly")
    check(not errors, "no page errors at the end " + json.dumps(errors[:3]))
    b.close()
srv.shutdown()
sys.exit(0 if ok else 1)
