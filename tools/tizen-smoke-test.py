import sys, os, json, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
# Samsung-build (uitgepakte .wgt) in Chrome met een nagebootste Tizen-omgeving (tizen.*, webapis.avplay/productinfo):
# start de app, eigen afspeellijst, hoofdmenu, licentie met DUID, instellen met telefoon via de website.
#   node tools/build-wgt.js --out /tmp/s.wgt && unzip -q -o /tmp/s.wgt -d /tmp/tz && python3 tools/tizen-smoke-test.py /tmp/tz
STAGE = sys.argv[1]; PORT = 8786; LIC = os.environ.get("LIC", "http://localhost:8787")
os.makedirs(os.path.join(STAGE, "prov"), exist_ok=True)
open(os.path.join(STAGE, "prov", "tz.m3u"), "w").write("#EXTM3U\n" + "".join(f'#EXTINF:-1 group-title="TZ",Kanaal {i}\nhttp://example.invalid/{i}.ts\n' for i in range(1, 4)) +
    '#EXTINF:-1 group-title="Films",Testfilm (2026)\nhttp://example.invalid/movie/u/p/1.mp4\n')
STUB = """
window.__keys = [];
window.tizen = { application: { getCurrentApplication: function () { return { appInfo: { id: 'UltIptv001.UltimateIPTV', version: '1.8.0' }, exit: function () { window.__exited = true; }, hide: function () {} }; } },
  tvinputdevice: { registerKey: function (k) { window.__keys.push(k); }, registerKeyBatch: function (ks) { window.__keys = window.__keys.concat(ks); }, unregisterKey: function () {}, getSupportedKeys: function () { return []; } } };
var st = 'NONE', lis = {};
window.webapis = {
  productinfo: { getDuid: function () { return 'TESTDUID0001SAMSUNG'; }, getModel: function () { return 'QE55Q80'; }, getRealModel: function () { return 'QE55Q80'; }, getFirmware: function () { return 'T-test'; } },
  network: { isConnectedToGateway: function () { return true; } },
  avplay: { open: function () { st = 'IDLE'; }, close: function () { st = 'NONE'; }, prepareAsync: function (ok) { st = 'READY'; setTimeout(ok, 50); }, prepare: function () { st = 'READY'; },
    play: function () { st = 'PLAYING'; }, pause: function () { st = 'PAUSED'; }, stop: function () { st = 'IDLE'; }, getState: function () { return st; },
    setListener: function (l) { lis = l; }, setDisplayRect: function () {}, setDisplayMethod: function () {}, getCurrentTime: function () { return 0; }, getDuration: function () { return 0; },
    seekTo: function () {}, jumpForward: function () {}, jumpBackward: function () {}, getTotalTrackInfo: function () { return []; }, setSelectTrack: function () {},
    setStreamingProperty: function () {}, setTimeoutForBuffering: function () {}, setBufferingParam: function () {}, getCurrentStreamInfo: function () { return []; },
    setSilentSubtitle: function () {}, setSpeed: function () {} },
  tvinfo: {}, appcommon: { setScreenSaver: function () {}, AppCommonScreenSaverState: {} }
};
"""
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p): return super().translate_path(p.split('?')[0])
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), functools.partial(Q, directory=STAGE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{PORT}"
ok = True
def check(c, m):
    global ok; print(("OK   " if c else "FAIL ") + m); ok = ok and c
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.add_init_script(STUB)
    pg.goto(base + "/index.html"); pg.wait_for_timeout(1500)
    check(pg.evaluate("!document.getElementById('wizard-view').classList.contains('hidden')"), "first start: welcome screen")
    check(not pg.evaluate("!!window.ULTIMATEIPTV_PLATFORM"), "no LG layer in the Samsung build")
    pg.evaluate("""() => { localStorage.setItem('ultimateiptv.licence.server', '%s');
        localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'TZ', ownUrl:'%s/prov/tz.m3u', language:'nl'})); }""" % (LIC, base))
    pg.reload(); pg.wait_for_timeout(4000)
    check(pg.evaluate("MainMenuUI.isOpen()") and pg.evaluate("channels.length") == 3, "main menu with own playlist (3 channels)")
    lic = pg.evaluate("License.state()")
    check(lic["status"] == "trial" and lic["daysLeft"] == 7, "licence: trial 7 days " + json.dumps({k: lic[k] for k in ("status", "code")}))
    check(pg.evaluate("License.deviceId()") == "duid-TESTDUID0001SAMSUNG", "licence uses the Samsung DUID")
    check("nog 7 dagen" in pg.evaluate("document.querySelector('.menu-trial').innerText"), "trial line in the main menu")
    check(pg.evaluate("PhoneSetupUI.available()"), "phone setup available (via the website)")
    pg.evaluate("openPhoneSetup()"); pg.wait_for_timeout(3000)
    check(pg.evaluate("!!document.querySelector('.phone-setup-qr svg')") and "elk netwerk" in pg.evaluate("document.querySelector('.phone-setup-steps').innerText"), "phone setup: QR via the website")
    pg.evaluate("PhoneSetupUI.close()")
    pg.evaluate("MainMenuUI.close(); playFromOverlay(channels[0])"); pg.wait_for_timeout(1500)
    check(pg.evaluate("webapis.avplay.getState()") == "PLAYING", "live channel starts on AVPlay")
    pg.screenshot(path="/tmp/tz-shot.png")
    check(not errs, "no JS errors " + json.dumps(errs[:3]))
    b.close()
print("ALL OK" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
