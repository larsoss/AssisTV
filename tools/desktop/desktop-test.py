import sys, os, json, threading, http.server, functools, socketserver, shutil
from playwright.sync_api import sync_playwright
# Windows-app (desktop/app) in Chrome: platform 'windows', licentie met MachineGuid, HLS via hls.js,
# MPEG-TS via mpegts.js, mp4 direct, Esc = terug. Testmedia: /tmp/media (hls/, live.ts, film.mp4).
#   node tools/desktop/stage.js && python3 tools/desktop/desktop-test.py desktop/app /tmp/media
APP, MEDIA = sys.argv[1], sys.argv[2]; PORT = 8788; LIC = "http://localhost:8787"
root = "/tmp/desk-serve"; shutil.rmtree(root, ignore_errors=True); os.makedirs(root)
shutil.copytree(APP, root + "/app"); shutil.copytree(MEDIA, root + "/media")
base = f"http://127.0.0.1:{PORT}"
open(root + "/media/list.m3u", "w").write("#EXTM3U\n"
    f'#EXTINF:-1 group-title="Test",HLS kanaal\n{base}/media/hls/index.m3u8\n'
    f'#EXTINF:-1 group-title="Test",TS kanaal\n{base}/media/live.ts\n'
    f'#EXTINF:-1 group-title="Films",Testfilm (2026)\n{base}/media/film.mp4\n')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p): return super().translate_path(p.split('?')[0])
    def guess_type(self, p):
        return "video/mp2t" if p.endswith(".ts") else "application/vnd.apple.mpegurl" if p.endswith(".m3u8") else super().guess_type(p)
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Q, directory=root))
threading.Thread(target=srv.serve_forever, daemon=True).start()
ok = True
def check(c, m):
    global ok; print(("OK   " if c else "FAIL ") + m); ok = ok and c
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1920, "height": 1080}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script("window.UltimateIptvDesktop = { machineId: function () { return Promise.resolve('1234abcd-0000-1111-2222-333344445555'); }, platform: 'windows' };")
    pg.goto(base + "/app/index.html"); pg.wait_for_timeout(800)
    pg.evaluate("""() => { localStorage.clear(); localStorage.setItem('ultimateiptv.licence.server', '%s');
        localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Desk', ownUrl:'%s/media/list.m3u', language:'nl'})); }""" % (LIC, base))
    pg.reload(); pg.wait_for_timeout(3500)
    check(pg.evaluate("window.ULTIMATEIPTV_PLATFORM") == "windows", "platform: windows")
    check(pg.evaluate("License.deviceId()") == "win-1234abcd-0000-1111-2222-333344445555", "licence uses the Windows MachineGuid")
    check(pg.evaluate("License.state().status") == "trial", "licence: trial")
    check(pg.evaluate("MainMenuUI.isOpen()") and pg.evaluate("channels.length") == 2, "main menu, 2 live channels")
    check(pg.evaluate("PhoneSetupUI.available()") and not pg.evaluate("window.ULTIMATEIPTV_PLATFORM === 'webos'"), "phone setup via the website")
    def play(i, label):
        pg.evaluate(f"MainMenuUI.close(); playFromOverlay(channels[{i}])"); pg.wait_for_timeout(6000)
        st = pg.evaluate("({s: Player.getState(), t: document.getElementById('av-player').currentTime, w: document.getElementById('av-player').videoWidth})")
        # een statisch .ts-bestand als «live»: mpegts.js springt naar het einde (live-achterstand inhalen) → klaar
        good = st["t"] > 1 and st["w"] == 1280 and (st["s"] == "PLAYING" or (label.startswith("MPEG") and st["t"] >= 29))
        check(good, f"{label} plays ({json.dumps(st)})")
    play(0, "HLS via hls.js")
    check(pg.evaluate("!!document.getElementById('av-player').src && document.getElementById('av-player').src.indexOf('blob:') === 0"), "HLS goes through MediaSource (hls.js)")
    play(1, "MPEG-TS via mpegts.js")
    pg.screenshot(path="/tmp/desk-ts.png")
    # film
    pg.evaluate("Player.stop()")
    pg.evaluate("openMainMenu('movies')"); pg.wait_for_timeout(400); pg.evaluate("pickFromMainMenu('movies')"); pg.wait_for_timeout(2500)
    for _ in range(4):
        if pg.evaluate("!!document.querySelector('#vod-view .vod-tile.focused')"): break
        pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(300)
    pg.keyboard.press("Enter"); pg.wait_for_timeout(1200); pg.keyboard.press("Enter"); pg.wait_for_timeout(6000)
    st = pg.evaluate("({s: Player.getState(), t: document.getElementById('av-player').currentTime, vod: Player.isVod()})")
    check(st["s"] == "PLAYING" and st["t"] > 1 and st["vod"], "mp4 film plays " + json.dumps(st))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(1500)
    check(pg.evaluate("VodUI.isOpen()") and not pg.evaluate("Player.isVod() && !VodUI.isOpen()"), "Esc = back (to the films)")
    check(not errs, "no JS errors " + json.dumps(errs[:3]))
    b.close()
print("ALL OK" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
