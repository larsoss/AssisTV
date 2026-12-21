import sys, os, json, threading, http.server, functools, socketserver, subprocess, urllib.request
from playwright.sync_api import sync_playwright
# Proef en activatie (js/license.js) tegen de licentieserver uit site/ (lokaal: `npx wrangler dev --local --port 8787`).
#   node tools/webos/build-ipk.js --out /tmp/u.ipk --keep-stage /tmp/stage && python3 tools/webos/license-test.py /tmp/stage
STAGE = sys.argv[1]; PORT = 8778; LIC = "http://localhost:8787"
SITE = os.path.join(os.path.dirname(__file__), "..", "..", "site")
os.makedirs(os.path.join(STAGE, "prov"), exist_ok=True)
clip = os.path.join(STAGE, "stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x576:rate=25", "-t", "20",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4", clip], check=True)
m3u = "#EXTM3U\n" + "".join(f'#EXTINF:-1 group-title="Test",Kanaal {i}\n/stream1\n' for i in range(1, 4))
open(os.path.join(STAGE, "prov", "lic.m3u"), "w").write(m3u)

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
def d1(sql):
    subprocess.run(["npx", "wrangler", "d1", "execute", "ultimateiptv", "--local", "--command", sql],
                   cwd=SITE, check=True, capture_output=True)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    shots = os.path.join(STAGE, "shots"); os.makedirs(shots, exist_ok=True)
    def key(k, w=400): pg.keyboard.press(k); pg.wait_for_timeout(w)
    vis = lambda el: pg.evaluate(f"!document.getElementById('{el}').classList.contains('hidden')")

    pg.goto(base + "/index.html"); pg.wait_for_timeout(800)
    pg.evaluate("""() => { localStorage.clear();
        localStorage.setItem('ultimateiptv.licence.server', '%s');
        localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Test', ownUrl:'%s/prov/lic.m3u', language:'nl'})); }""" % (LIC, base))
    pg.reload(); pg.wait_for_timeout(3500)

    st = pg.evaluate("License.state()")
    check(st["status"] == "trial" and st["daysLeft"] == 7 and len(st["code"]) == 9, "first start: registered, trial 7 days " + json.dumps(st))
    check(vis("main-menu") and not vis("license-view"), "trial: app usable, main menu open")
    trial = pg.evaluate("document.querySelector('.menu-trial').innerText")
    check("nog 7 dagen" in trial and st["code"] in trial and "€3,99" in trial, "main menu shows the trial clearly: " + repr(trial))
    pg.screenshot(path=os.path.join(shots, "lic-1-proef.png"))
    devid = pg.evaluate("localStorage.getItem('ultimateiptv.deviceid')")

    # zelfde toestel opnieuw (app opnieuw geïnstalleerd: licentie-cache weg, toestel-ID blijft) → zelfde code
    pg.evaluate("() => localStorage.removeItem('ultimateiptv.licence.v1')")
    pg.reload(); pg.wait_for_timeout(3000)
    check(pg.evaluate("License.state().code") == st["code"], "same device after reinstall → same code")

    # instellingen: licentie en code
    info = pg.evaluate("settingsInfo()")
    check(any(r[0] == "Licentie" and "nog 7 dagen" in r[1] for r in info) and any(r[0] == "Activatiecode" and st["code"] in r[1] for r in info),
          "settings: licence + code " + json.dumps(info[:3], ensure_ascii=False))

    # proef verlopen (op de server)
    d1(f"UPDATE devices SET trial_ends = 1000 WHERE code = '{st['code']}'")
    pg.reload(); pg.wait_for_timeout(3500)
    check(pg.evaluate("License.state().status") == "expired" and vis("license-view"), "trial over → payment screen")
    check(pg.evaluate("!!document.querySelector('#license-view .license-qr svg')"), "payment screen: QR code")
    qr_url = pg.evaluate("License.state().url")
    check(qr_url.endswith("/activate?code=" + st["code"]), "QR goes to the payment page with the code filled in: " + qr_url)
    check(pg.evaluate("document.querySelector('.license-code').innerText") == st["code"], "payment screen: code shown")
    txt = pg.evaluate("document.querySelector('.license-text').innerText")
    check("€3,99" in txt and "€5,99" in txt and "€19,99" in txt, "payment screen lists the three plans: " + repr(txt))
    pg.screenshot(path=os.path.join(shots, "lic-2-betalen.png"))
    before = pg.evaluate("MainMenuUI.isOpen() ? 'menu' : 'x'")
    key("ArrowRight"); key("Enter", 800)
    check(vis("license-view") and not pg.evaluate("VodUI.isOpen() || HomeUI.isOpen()"), "keys are blocked behind the payment screen")
    check(pg.evaluate("Player.getState()") in ("NONE", "IDLE"), "nothing plays while locked: " + pg.evaluate("Player.getState()"))

    # offline: de server is weg → blijft op slot (bewaarde einddatum)
    pg.evaluate("() => localStorage.setItem('ultimateiptv.licence.server', 'http://127.0.0.1:9')")
    pg.reload(); pg.wait_for_timeout(2500)
    check(vis("license-view"), "offline after expiry → stays locked")
    pg.evaluate("() => localStorage.setItem('ultimateiptv.licence.server', '%s')" % LIC)
    pg.reload(); pg.wait_for_timeout(3000)

    # betalen op de telefoon (testbetaling) → scherm verdwijnt vanzelf
    req = urllib.request.Request(LIC + "/pay/start", data=f"code={st['code']}&method=test&lang=nl&plan=1y".encode(), method="POST",
                                 headers={"content-type": "application/x-www-form-urlencoded"})
    class NoRedir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k): return None
    try: urllib.request.build_opener(NoRedir).open(req)
    except urllib.error.HTTPError as e: check(e.code == 303, "test payment accepted")
    pg.wait_for_timeout(7000)
    check(not vis("license-view") and pg.evaluate("License.state().status") == "active", "after payment the screen disappears by itself")
    toast = pg.evaluate("(document.querySelector('.toast, #toast') || {}).innerText || ''")
    check("Bedankt" in toast, "thank-you message: " + repr(toast))
    check(pg.evaluate("document.querySelector('.menu-trial').classList.contains('hidden')"), "activated: no trial line in the main menu")
    pg.screenshot(path=os.path.join(shots, "lic-3-geactiveerd.png"))
    lic = pg.evaluate("License.state()")
    check(lic["plan"] == "1y" and lic["paidUntil"] and 364 <= lic["daysLeft"] <= 366, "plan 1 year, ~365 days " + json.dumps({k: lic[k] for k in ("plan", "daysLeft")}))
    info = pg.evaluate("settingsInfo()")
    check(any(r[0] == "Licentie" and r[1].startswith("Actief tot") for r in info), "settings: 'Actief tot …' " + json.dumps(info[1], ensure_ascii=False))

    # abonnement afgelopen → weer op slot met de juiste titel; levenslang kopen → weer open
    d1(f"UPDATE devices SET paid_until = 1000 WHERE code = '{st['code']}'")
    pg.evaluate("License.refresh()"); pg.wait_for_timeout(2500)
    check(vis("license-view") and pg.evaluate("document.querySelector('.license-title').innerText") == "Je abonnement is afgelopen", "plan ended → locked, 'Je abonnement is afgelopen'")
    req2 = urllib.request.Request(LIC + "/pay/start", data=f"code={st['code']}&method=test&lang=nl&plan=life".encode(), method="POST",
                                  headers={"content-type": "application/x-www-form-urlencoded"})
    try: urllib.request.build_opener(NoRedir).open(req2)
    except urllib.error.HTTPError: pass
    pg.wait_for_timeout(7000)
    check(not vis("license-view") and pg.evaluate("License.state().plan") == "life" and not pg.evaluate("License.state().paidUntil"), "lifetime bought → unlocked, no end date")

    # geactiveerd + offline → blijft geactiveerd
    pg.evaluate("() => localStorage.setItem('ultimateiptv.licence.server', 'http://127.0.0.1:9')")
    pg.reload(); pg.wait_for_timeout(2500)
    check(pg.evaluate("License.state().status") == "active" and not vis("license-view"), "activated + offline → stays activated")

    # nooit contact gehad (eerste start zonder internet) → app werkt
    pg.evaluate("() => { localStorage.removeItem('ultimateiptv.licence.v1'); localStorage.setItem('ultimateiptv.deviceid', 'app-offline-test'); }")
    pg.reload(); pg.wait_for_timeout(3000)
    check(pg.evaluate("License.state().status") == "unknown" and not vis("license-view") and vis("main-menu"), "first start offline → app usable, retries later")
    check(not errors, "no JS errors " + json.dumps(errors[:3]))
    b.close()
print("ALL OK" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
