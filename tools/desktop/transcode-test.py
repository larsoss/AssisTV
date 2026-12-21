import sys, json, subprocess, time
from playwright.sync_api import sync_playwright
# Dolby/AC3 en MP2 in de Windows-app (zonder Electron): AAC-zender blijft direct, AC3/MP2-zender schakelt over naar de
# omzetter en krijgt geluid, AC3-film start meteen via de omzetter, spoelen werkt.
#   node tools/desktop/stage.js && python3 tools/desktop/transcode-test.py desktop/app /tmp/media
APP, MEDIA = sys.argv[1], sys.argv[2]; PORT = 8790; base = f"http://127.0.0.1:{PORT}"; LIC = "http://localhost:8787"
h = subprocess.Popen(["node", "tools/desktop/transcode-harness.js", APP, MEDIA, str(PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
time.sleep(1.5)
ok = True
def check(c, m):
    global ok; print(("OK   " if c else "FAIL ") + m, flush=True); ok = ok and c
open(MEDIA + "/tc.m3u", "w").write("#EXTM3U\n"
    f'#EXTINF:-1 group-title="T",AAC live\n{base}/media/live.ts\n'
    f'#EXTINF:-1 group-title="T",AC3 live\n{base}/media/live-ac3.ts\n'
    f'#EXTINF:-1 group-title="T",MP2 live\n{base}/media/live-mp2.ts\n'
    f'#EXTINF:-1 group-title="Films",Dolby film (2026)\n{base}/media/film-ac3.mkv\n')
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        pg = b.new_page(viewport={"width": 1920, "height": 1080}); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.add_init_script("""window.UltimateIptvDesktop = { platform: 'windows', machineId: function () { return Promise.resolve('tc-test-0001'); },
            transcoder: function () { return fetch('/tcbase').then(function (r) { return r.text(); }); },
            probe: function (u) { return fetch('/probe?u=' + encodeURIComponent(u)).then(function (r) { return r.json(); }); } };""")
        pg.goto(base + "/index.html"); pg.wait_for_timeout(800)
        pg.evaluate("""() => { localStorage.clear(); localStorage.setItem('ultimateiptv.licence.server', '%s');
            localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'TC', ownUrl:'%s/media/tc.m3u', language:'nl'})); }""" % (LIC, base))
        pg.reload(); pg.wait_for_timeout(3500)
        check(pg.evaluate("channels.length") == 3, "3 live channels")
        def live(i, label, expect_tc):
            pg.evaluate(f"MainMenuUI.close(); playFromOverlay(channels[{i}])"); pg.wait_for_timeout(11000)
            st = pg.evaluate("(() => { const v = document.getElementById('av-player'); return { s: Player.getState(), t: Math.round(v.currentTime), w: v.videoWidth, audio: v.webkitAudioDecodedByteCount, tc: UltimateIptvIsTranscoding() }; })()")
            check(st["s"] == "PLAYING" and st["w"] == 1280 and st["audio"] > 0 and st["tc"] == expect_tc, f"{label}: {json.dumps(st)}")
        live(0, "AAC live plays directly, with sound", False)
        live(1, "AC3 live → converter, with sound", True)
        live(2, "MP2 live → converter, with sound", True)
        pg.evaluate("Player.stop()")
        pg.evaluate("openMainMenu('movies')"); pg.wait_for_timeout(400); pg.evaluate("pickFromMainMenu('movies')"); pg.wait_for_timeout(2500)
        for _ in range(4):
            if pg.evaluate("!!document.querySelector('#vod-view .vod-tile.focused')"): break
            pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(300)
        pg.keyboard.press("Enter"); pg.wait_for_timeout(1200); pg.keyboard.press("Enter"); pg.wait_for_timeout(8000)
        st = pg.evaluate("(() => { const v = document.getElementById('av-player'); return { s: Player.getState(), pos: Player.getPosition(), dur: Player.getDuration(), audio: v.webkitAudioDecodedByteCount, tc: UltimateIptvIsTranscoding() }; })()")
        check(st["s"] == "PLAYING" and st["tc"] and st["audio"] > 0 and 59000 <= st["dur"] <= 61000 and st["pos"] > 1000, "AC3 film via converter, duration 60 s: " + json.dumps(st))
        pg.evaluate("Player.seekTo ? Player.seekTo(30000) : webapis.avplay.seekTo(30000)"); pg.wait_for_timeout(6000)
        st = pg.evaluate("(() => { const v = document.getElementById('av-player'); return { s: Player.getState(), pos: Player.getPosition(), audio: v.webkitAudioDecodedByteCount }; })()")
        check(st["s"] == "PLAYING" and 31000 <= st["pos"] <= 40000 and st["audio"] > 0, "seek to 0:30 in the AC3 film: " + json.dumps(st))
        check(not errs, "no JS errors " + json.dumps(errs[:3]))
        b.close()
finally:
    h.terminate()
print("ALL OK" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
