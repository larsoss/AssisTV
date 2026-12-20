import json, sys, threading, http.server, functools, socketserver, os, subprocess, shutil, re
from playwright.sync_api import sync_playwright
# Trakt in the TV app (js/trakt.js, js/trakt-ui.js) against a fake Trakt: sign-in with a code (PKCE), the
# check mark on a watched movie, «Continue watching (Trakt)» with only titles from the own list, and scrobbling
# while a movie from the own M3U plays. No Home Assistant. Needs Playwright + Chrome and ffmpeg. Usage:
#   node tools/webos/build-ipk.js --keep-stage /tmp/stage && python3 tools/webos/trakt-test.py /tmp/stage
STAGE = sys.argv[1]; PORT = 8774
clip = os.path.join(STAGE, "stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x576:rate=25", "-t", "60",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4", clip], check=True)
os.makedirs(os.path.join(STAGE, "movie/u/p"), exist_ok=True)
shutil.copy(clip, os.path.join(STAGE, "movie/u/p/55.mp4"))
shutil.copy(clip, os.path.join(STAGE, "movie/u/p/57.mp4"))
os.makedirs(os.path.join(STAGE, "prov"), exist_ok=True)
open(os.path.join(STAGE, "prov", "trakt.m3u"), "w").write("""#EXTM3U
#EXTINF:-1 group-title="NL",NPO 1
/stream1
#EXTINF:-1 group-title="Films",Testfilm (2024)
/movie/u/p/55.mp4
#EXTINF:-1 group-title="Films",Andere Film (2023)
/movie/u/p/56.mp4
#EXTINF:-1 group-title="Films",Lokaal Gezien (2022)
/movie/u/p/57.mp4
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

# ── fake Trakt ──
calls = []; token_polls = {"n": 0}
def trakt(route):
    req = route.request
    url = req.url; body = {}
    try: body = json.loads(req.post_data or "{}")
    except Exception: pass
    calls.append((req.method, re.sub(r"^https://(api|auth)\.trakt\.tv", "", url), body, req.headers.get("trakt-api-key"), req.headers.get("authorization")))
    def reply(status, data):
        route.fulfill(status=status, content_type="application/json", body=json.dumps(data),
                      headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
    if req.method == "OPTIONS": return reply(204, {})
    if url.endswith("/oauth/device/code"):
        return reply(200, {"device_code": "dev123", "user_code": "ABCD1234", "verification_url": "https://trakt.tv/activate",
                           "expires_in": 600, "interval": 1})
    if url.endswith("/oauth/device/token"):
        token_polls["n"] += 1
        if token_polls["n"] < 2: return reply(400, {})
        return reply(200, {"access_token": "tok", "refresh_token": "ref", "expires_in": 7776000, "created_at": 1797800000})
    if url.endswith("/users/settings"): return reply(200, {"user": {"username": "tester"}})
    if url.endswith("/sync/watched/movies"): return reply(200, [{"movie": {"title": "Andere Film", "year": 2023, "ids": {"tmdb": 99}}}])
    if url.endswith("/sync/watched/shows"): return reply(200, [{"show": {"title": "Testserie", "ids": {}}, "seasons": [{"number": 1, "episodes": [{"number": 1}]}]}])
    if "/sync/playback" in url:
        return reply(200, [{"type": "movie", "progress": 40, "paused_at": "2026-12-20T10:00:00Z", "movie": {"title": "Testfilm", "year": 2024, "ids": {"tmdb": 5}}},
                           {"type": "movie", "progress": 50, "paused_at": "2026-12-20T09:00:00Z", "movie": {"title": "Niet In De Lijst", "year": 2020, "ids": {"tmdb": 6}}}])
    if "/scrobble/" in url: return reply(201, {"id": 1})
    if url.endswith("/sync/history"): return reply(201, {"added": {"movies": len(body.get("movies", [])), "episodes": 0}, "not_found": {"movies": []}})
    if url.endswith("/oauth/revoke"): return reply(200, {})
    return reply(404, {})

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.route(re.compile(r"https://(api|auth)\.trakt\.tv/.*"), trakt)
    def key(name, wait=400):
        pg.keyboard.press(name); pg.wait_for_timeout(wait)
    def back(wait=500):
        pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
            Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }""")
        pg.wait_for_timeout(wait)
    vis = lambda el: pg.evaluate(f"!document.getElementById('{el}').classList.contains('hidden')")

    pg.goto(base + "/index.html"); pg.wait_for_timeout(800)
    pg.evaluate("""() => localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Mijn IPTV',
        ownUrl:'%s/prov/trakt.m3u', traktClientId:'testid'}))""" % base)
    pg.reload(); pg.wait_for_timeout(3500)
    check(not errors, "no page errors at startup " + json.dumps(errors[:3]))
    check(pg.evaluate("TraktSync.enabled() && !TraktSync.linked()"), "Trakt available (client id), not linked yet")

    # Settings shows the Trakt line
    pg.evaluate("SettingsUI.open(SettingsUI.getStored())"); pg.wait_for_timeout(600)
    st = pg.evaluate("document.getElementById('settings-view').innerText")
    check("Trakt: not linked" in st, "Settings: Trakt line 'not linked'")
    back()

    # without Trakt: watch a movie from the own list to the end → check mark from the local log
    key("Enter", 3000)   # main menu starts on Movies
    pg.evaluate("""() => { const t = [...document.querySelectorAll('#vod-view .vod-tile')].find(x => x.innerText.includes('Lokaal Gezien')); t.click(); }""")
    pg.wait_for_timeout(1500)
    key("Enter", 5000)
    check(pg.evaluate("Player.isVod() && Player.getState() === 'PLAYING'"), "'Lokaal Gezien' plays (Trakt not linked)")
    pg.evaluate("Player.seekTo(Player.getDuration() - 1500)"); pg.wait_for_timeout(5000)
    check(pg.evaluate("WatchLog.unsynced().map(e => e.title)") == ["Lokaal Gezien"], "watched to the end → in the local log, not synced yet %s" % json.dumps(pg.evaluate("WatchLog.unsynced()")))
    back(); back(); pg.wait_for_timeout(800)
    pg.evaluate("VodUI.refreshMarks()"); pg.wait_for_timeout(400)
    lm = pg.evaluate("""[...document.querySelectorAll('#vod-view .vod-tile')].filter(t => t.querySelector('.vod-watched')).map(t => t.querySelector('.vod-tile-title').innerText + ' ' + t.querySelector('.vod-watched').innerText)""")
    if not lm:
        key("ArrowDown"); key("ArrowDown"); pg.wait_for_timeout(500)
        lm = pg.evaluate("""[...document.querySelectorAll('#vod-view .vod-tile')].filter(t => t.querySelector('.vod-watched')).map(t => t.querySelector('.vod-tile-title').innerText + ' ' + t.querySelector('.vod-watched').innerText)""")
    check("Lokaal Gezien ✓" in lm, "check mark without Trakt %s" % json.dumps(lm))
    pg.screenshot(path="/tmp/local-mark.png")
    # an older episode in the log too (as if watched months ago)
    pg.evaluate("""() => WatchLog.record({id:'m3u:ep99', series:{fid:'s1'}, subs:{title:'Testserie', season:1, episode:3}})""")
    pg.evaluate("openMainMenu()"); pg.wait_for_timeout(600)

    # sign-in: code + QR, then linked
    pg.evaluate("TraktUI.open()"); pg.wait_for_timeout(800)
    tv = pg.evaluate("document.getElementById('trakt-view').innerText")
    check(vis("trakt-view") and "ABCD1234" in tv and "trakt.tv/activate" in tv, "code and address on screen %s" % json.dumps(tv[:160]))
    check(pg.evaluate("!!document.querySelector('#trakt-view .trakt-qr svg')"), "QR code drawn")
    dc = [c for c in calls if c[1] == "/oauth/device/code"]
    check(dc and dc[0][2].get("code_challenge_method") == "S256" and len(dc[0][2].get("code_challenge", "")) == 43 and "client_secret" not in dc[0][2],
          "device code with PKCE, no secret %s" % json.dumps(dc[0][2] if dc else None))
    pg.wait_for_timeout(3500)
    tv = pg.evaluate("document.getElementById('trakt-view').innerText")
    check(pg.evaluate("TraktSync.linked()") and "tester" in tv, "linked as tester %s" % json.dumps(tv[-160:]))
    tk = [c for c in calls if c[1] == "/oauth/device/token"]
    check(tk and len(tk[-1][2].get("code_verifier", "")) >= 43 and "client_secret" not in tk[-1][2], "token request with code_verifier")
    import hashlib, base64
    if dc and tk:
        ch = base64.urlsafe_b64encode(hashlib.sha256(tk[-1][2]["code_verifier"].encode()).digest()).decode().rstrip("=")
        check(ch == dc[0][2]["code_challenge"], "challenge = SHA-256(verifier)")
    back(); check(not vis("trakt-view"), "RETURN closes the Trakt screen")
    pg.wait_for_timeout(1500)
    hs = [c for c in calls if c[1] == "/sync/history"]
    mv = hs[0][2].get("movies", []) if hs else []
    sh = hs[0][2].get("shows", []) if hs else []
    check(any(m.get("title") == "Lokaal Gezien" and m.get("year") == 2022 and m.get("watched_at") for m in mv),
          "after linking: earlier watched movie sent to Trakt history %s" % json.dumps(mv))
    check(sh and sh[0]["title"] == "Testserie" and sh[0]["seasons"][0]["episodes"][0]["number"] == 3, "and the episode (season/number) %s" % json.dumps(sh))
    check(pg.evaluate("WatchLog.unsynced().length") == 0, "local log fully synced")
    pg.evaluate("TraktSync.syncHistory()"); pg.wait_for_timeout(600)
    check(len([c for c in calls if c[1] == "/sync/history"]) == 1, "nothing sent twice")

    # movies: check mark on the watched one, continue row with only what is in the own list
    pg.wait_for_timeout(1500)
    pg.evaluate("TraktSync.refreshWatched(true)"); pg.wait_for_timeout(800)
    check(pg.evaluate("TraktSync.isMovieWatched({title:'Andere Film', year:2023})") and not pg.evaluate("TraktSync.isMovieWatched({title:'Testfilm', year:2024})"),
          "watched list: 'Andere Film' yes, 'Testfilm' no")
    check(pg.evaluate("TraktSync.isEpisodeWatched({title:'Testserie'}, 1, 1)") and not pg.evaluate("TraktSync.isEpisodeWatched({title:'Testserie'}, 1, 2)"),
          "episode S01E01 watched, S01E02 not")
    pg.evaluate("openMainMenu('movies')"); pg.wait_for_timeout(500)
    key("Enter", 3000)
    check(vis("vod-view"), "movies screen open")
    vt = pg.evaluate("document.getElementById('vod-view').innerText")
    check("Continue watching (Trakt)" in vt, "row 'Continue watching (Trakt)' %s" % json.dumps(vt[:300]))
    rows = pg.evaluate("""[...document.querySelectorAll('#vod-view .vod-row')].map(r => ({t: r.querySelector('.vod-row-title').innerText,
        items: [...r.querySelectorAll('.vod-tile-title')].map(x => x.innerText), marks: [...r.querySelectorAll('.vod-tile')].filter(t => t.querySelector('.vod-watched')).map(t => t.querySelector('.vod-tile-title').innerText)}))""")
    trow = next((r for r in rows if r["t"].startswith("Continue watching")), None)
    check(trow and "Testfilm" in trow["items"] and "Niet In De Lijst" not in trow["items"], "continue row: only titles from the own list %s" % json.dumps(trow))
    check(pg.evaluate("[...document.querySelectorAll('#vod-view .vod-row')][0].querySelector('.vod-progress:not(.hidden) div')?.style.width") == "40%",
          "Trakt progress (40 %) on the continue tile")
    pg.screenshot(path="/tmp/trakt-movies.png")
    key("ArrowDown"); key("ArrowDown"); pg.wait_for_timeout(600)   # the movie category row is below the fold
    rows += pg.evaluate("""[...document.querySelectorAll('#vod-view .vod-row')].map(r => ({t: r.querySelector('.vod-row-title').innerText,
        items: [...r.querySelectorAll('.vod-tile-title')].map(x => x.innerText), marks: [...r.querySelectorAll('.vod-tile')].filter(t => t.querySelector('.vod-watched')).map(t => t.querySelector('.vod-tile-title').innerText)}))""")
    marked = sorted(set(m for r in rows for m in r["marks"]))
    check("Andere Film" in marked and "Testfilm" not in marked, "check mark only on the watched movie %s" % json.dumps(marked))
    pg.screenshot(path="/tmp/trakt-marks.png")
    key("ArrowUp"); key("ArrowUp")

    # play Testfilm from the own list → scrobble start, then pause, then stop
    pg.evaluate("""() => { const t = [...document.querySelectorAll('#vod-view .vod-tile')].find(x => x.innerText.includes('Testfilm')); t.click(); }""")
    pg.wait_for_timeout(1500)
    key("Enter", 7000)
    check(pg.evaluate("Player.isVod() && Player.getState() === 'PLAYING'"), "Testfilm plays from the own list")
    sc = [c for c in calls if c[1].startswith("/scrobble/")]
    check(sc and sc[0][1] == "/scrobble/start" and sc[0][2].get("movie", {}).get("title") == "Testfilm" and sc[0][2]["movie"].get("year") == 2024
          and sc[0][4] == "Bearer tok" and sc[0][3] == "testid", "scrobble start for Testfilm %s" % json.dumps(sc[:1]))
    pg.evaluate("Player.pause && Player.pause()"); pg.wait_for_timeout(6500)
    sc = [c for c in calls if c[1].startswith("/scrobble/")]
    check(any(c[1] == "/scrobble/pause" for c in sc), "scrobble pause after pausing")
    # synthetic end at 90 %: stop with the last progress → Trakt counts it as watched
    pg.evaluate("""() => { TraktSync.onPlayer({key:'x1', media:{subs:{title:'Los', year:2020}}, state:'playing', position:90, duration:100}); }""")
    pg.wait_for_timeout(800)
    pg.evaluate("""() => { TraktSync.onPlayer({key:'x1', media:{subs:{title:'Los', year:2020}}, state:'playing', position:91, duration:100}); TraktSync.onPlayer(null); }""")
    pg.wait_for_timeout(800)
    stops = [c for c in calls if c[1] == "/scrobble/stop" and c[2].get("movie", {}).get("title") == "Los"]
    check(stops and stops[-1][2]["progress"] >= 80, "stop at 91 %% → watched on Trakt %s" % json.dumps(stops[-1][2] if stops else None))
    check(pg.evaluate("TraktSync.isMovieWatched({title:'Los', year:2020})"), "and marked watched in the app at once")
    ep = pg.evaluate("TraktSync.bodyOf({series:{}, subs:{title:'Testserie', tmdb:'77', season:1, episode:2}})")
    check(ep == {"show": {"title": "Testserie", "ids": {"tmdb": 77}}, "episode": {"season": 1, "number": 2}}, "episode body: show + season/number %s" % json.dumps(ep))
    check(pg.evaluate("TraktSync.bodyOf({series:{}, subs:{title:'Testserie'}})") is None, "episode without number → nothing sent")

    # unlink
    pg.evaluate("Player.stop()"); pg.evaluate("TraktUI.open()"); pg.wait_for_timeout(500)
    key("Enter", 800)
    check(not pg.evaluate("TraktSync.linked()") and not vis("trakt-view"), "OK on the Trakt screen unlinks")
    check(pg.evaluate("localStorage.getItem('ultimateiptv.trakt.v1')") in ("{}", None), "token removed from storage")
    check(not errors, "no page errors at the end " + json.dumps(errors[:3]))
    b.close()
srv.shutdown()
print("RESULT", "OK" if ok else "FAIL")
sys.exit(0 if ok else 1)
