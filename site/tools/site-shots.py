# Schermafbeeldingen voor de website, met verzonnen titels en zenders en kleurverloop-posters
# (geen echte films, merken of zenderlogo's). Gebruik:
#   node tools/webos/build-ipk.js --out /tmp/u.ipk --keep-stage /tmp/stage && python3 site/tools/site-shots.py /tmp/stage site/public/img
import sys, os, subprocess, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
STAGE, OUT = sys.argv[1], sys.argv[2]; PORT = 8779
STORE = sys.argv[3] if len(sys.argv) > 3 else None
if STORE: os.makedirs(STORE, exist_ok=True)
os.makedirs(os.path.join(STAGE, "site", "p"), exist_ok=True); os.makedirs(OUT, exist_ok=True)
cols = ["0x6b2d16:0xe8772e", "0x1d2b4a:0x4f7bd8", "0x3a1f3d:0xb24f8f", "0x1f3b33:0x3fae8c", "0x40301a:0xd9a441",
        "0x18283a:0x2b9bd1", "0x2a1a12:0xc2563a", "0x16302c:0x7fc9b0"]
for i, c in enumerate(cols):
    out = os.path.join(STAGE, "site", "p", f"{i}.png")
    a, b = c.split(":")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    f"gradients=s=400x600:c0={a}:c1={b}:x0=0:y0=600:x1=400:y1=0:d=1", "-frames:v", "1", out], check=True)
clip = os.path.join(STAGE, "stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x576:rate=25", "-t", "20",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4", clip], check=True)
films = ["Harbour Lights (2026)", "The Long Field (2025)", "Copper Sky (2026)", "Night Ferry (2024)", "Paper Moons (2026)",
         "Seven Winters (2023)", "Blue Hour (2026)", "Last Orchard (2025)"]
m3u = "#EXTM3U\n"
for n in ["Channel One", "City News", "Sport 24", "Kids Club", "Docu", "Music Live", "Movies HD", "Travel"]:
    m3u += f'#EXTINF:-1 group-title="Favourites",{n}\n/stream1\n'
for i, f in enumerate(films):
    m3u += f'#EXTINF:-1 tvg-logo="/site/p/{i % 8}.png" group-title="Movies",{f}\n/movie/u/p/{60 + i}.mp4\n'
for sn, n in ((1, 8), (2, 6)):
    for e in range(1, n + 1):
        m3u += f'#EXTINF:-1 tvg-logo="/site/p/7.png" group-title="Series",Northern Lights S0{sn}E0{e} Episode {e}\n/series/u/p/{800 + sn * 10 + e}.mp4\n'
open(os.path.join(STAGE, "site", "list.m3u"), "w").write(m3u)

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p): return super().translate_path(p.split('?')[0])
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Q, directory=STAGE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{PORT}"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    def key(k, w=450): pg.keyboard.press(k); pg.wait_for_timeout(w)
    def shot(name):
        png = os.path.join(STAGE, name + ".png"); pg.screenshot(path=png)
        if not name.startswith("store-"):
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", png, "-vf", "scale=1280:720", "-q:v", "3",
                            os.path.join(OUT, name + ".jpg")], check=True)
        if STORE:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", png, "-q:v", "2",
                            os.path.join(STORE, name.replace("store-", "").replace("screen-", "") + ".jpg")], check=True)
    pg.goto(base + "/index.html"); pg.wait_for_timeout(1200)
    pg.evaluate("""() => { localStorage.clear(); localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'My IPTV',
        ownUrl:'%s/site/list.m3u'})) }""" % base)
    pg.reload(); pg.wait_for_timeout(3500)
    pg.evaluate("() => { const c = document.querySelector('.clock, #clock'); }")
    shot("screen-home"); shot("store-1-home")
    key("Enter", 2500)
    for _ in range(4):
        if pg.evaluate("!!document.querySelector('#vod-view .vod-tile.focused')"): break
        key("ArrowDown")
    key("ArrowRight"); key("ArrowRight")
    shot("screen-movies"); shot("store-2-movies")
    key("Enter", 1500); shot("store-3-details")
    pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
        Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }"""); pg.wait_for_timeout(600)
    key("ArrowLeft"); key("ArrowLeft"); key("ArrowLeft"); key("ArrowLeft"); key("ArrowDown"); key("Enter", 2500)
    key("ArrowDown", 300); key("Enter", 1500)
    for _ in range(3): key("ArrowDown", 250)
    key("ArrowRight", 250); key("ArrowRight", 250)
    shot("screen-episodes"); shot("store-4-episodes")
    pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
        Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }"""); pg.wait_for_timeout(600)
    pg.evaluate("NavRail.focus()"); pg.wait_for_timeout(200)
    key("ArrowDown"); key("Enter", 1500); key("ArrowUp", 300)
    shot("store-5-live")
    b.close()
print("ok")
