import sys, os, json, threading, http.server, functools, socketserver, subprocess
from playwright.sync_api import sync_playwright
# Instellen met de telefoon via de website (Samsung/Windows): app → /api/v1/setup, «telefoon» vult /s/<id> in, app haalt het op.
#   site: npx wrangler dev --local --port 8787 ;  python3 tools/webos/phone-web-test.py /tmp/stage
STAGE = sys.argv[1]; PORT = 8784; LIC = "http://localhost:8787"
os.makedirs(os.path.join(STAGE, "prov"), exist_ok=True)
open(os.path.join(STAGE, "prov", "web.m3u"), "w").write("#EXTM3U\n" + "".join(f'#EXTINF:-1 group-title="Web",Webkanaal {i}\n/stream1\n' for i in range(1, 6)))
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
    tv = b.new_page(viewport={"width": 1920, "height": 1080}); errs = []
    tv.on("pageerror", lambda e: errs.append(str(e)))
    tv.goto(base + "/index.html"); tv.wait_for_timeout(800)
    tv.evaluate("() => { localStorage.clear(); localStorage.setItem('ultimateiptv.licence.server', '%s'); }" % LIC)
    tv.reload(); tv.wait_for_timeout(1500)
    tv.evaluate("window.ULTIMATEIPTV_PLATFORM = 'test'")   # zoals Samsung/Windows: geen eigen pagina op de tv
    check(tv.evaluate("PhoneSetupUI.available()"), "not webOS: phone setup available via the website")
    tv.evaluate("""(() => { const orig = window.fetch; window.fetch = function (u, o) { const m = String(u).match(/\\/api\\/v1\\/setup\\/([0-9a-f]+)/); if (m && !window.__sid) window.__sid = m[1]; return orig.apply(this, arguments); }; })()""")
    tv.evaluate("openPhoneSetup()"); tv.wait_for_timeout(5000)
    url = tv.evaluate("(document.querySelector('.phone-setup-url') || {}).innerText")
    steps = tv.evaluate("document.querySelector('.phone-setup-steps').innerText")
    check(tv.evaluate("!!document.querySelector('.phone-setup-qr svg')") and "/…" in url, "QR code shown, address " + repr(url))
    check("any network" in steps or "elk netwerk" in steps, "steps say any network works")
    sess = tv.evaluate("(() => { const q = document.querySelector('.phone-setup-qr svg'); return true; })()")
    # adres uit de server: laatste sessie
    phone_url = tv.evaluate("""fetch('%s/api/v1/setup', {method:'POST', headers:{'content-type':'application/json'}, body: '{}'}).then(r => r.json()).then(d => d.url)""" % LIC)
    check("/s/" in phone_url, "server gives a phone link " + phone_url)
    # de echte sessie van de tv: onderschep via de poll-URL
    real = tv.evaluate("window.__sid || null")
    check(bool(real), "TV polls its session")
    ph = b.new_page(viewport={"width": 390, "height": 844})
    ph.goto(f"{LIC}/s/{real}"); ph.wait_for_timeout(500)
    check(ph.is_visible("form") and ph.locator("input[name=url]").count() == 1, "phone page opens")
    ph.fill("input[name=name]", "Mijn web-lijst"); ph.fill("input[name=url]", base + "/prov/web.m3u")
    ph.click("button[type=submit]"); ph.wait_for_timeout(800)
    check("Sent" in ph.inner_text("body") or "verstuurd" in ph.inner_text("body").lower() or "Saved" in ph.inner_text("body"), "phone: sent")
    tv.wait_for_timeout(8000)
    st = tv.evaluate("JSON.parse(localStorage.getItem('tizeniptv.settings.v1') || '{}')")
    check(st.get("ownUrl") == base + "/prov/web.m3u" and st.get("ownName") == "Mijn web-lijst", "TV received and saved the playlist")
    tv.wait_for_timeout(3000)
    try: n = tv.evaluate("channels.length")
    except Exception: n = -1
    check(n == 5, f"playlist loaded on the TV ({n} channels)")
    # tweede keer ophalen: leeg (gewist na ophalen)
    again = tv.evaluate("fetch('%s/api/v1/setup/' + window.__sid + '?k=x').then(r => r.status)" % LIC) if tv.evaluate("!!window.__sid") else 403
    check(again in (403, 410), "session not readable without the secret (" + str(again) + ")")
    ph.goto(f"{LIC}/s/000000000000000000"); check("no longer active" in ph.inner_text("body"), "unknown session → expired page")
    check(not errs, "no JS errors " + json.dumps(errs[:2]))
    b.close()
print("ALL OK" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
