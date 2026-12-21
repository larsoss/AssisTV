import json, sys, threading, http.server, functools, socketserver, os, subprocess, re
from playwright.sync_api import sync_playwright
# Nieuwe look (css/theme.css) en de navigatiebalk links (js/nav-rail.js), zonder Home Assistant:
# welkomstscherm met «Eigen afspeellijst» als eerste keuze, films met het uitgelichte deel bovenaan,
# ◄ aan de rand → balk, wisselen Films ↔ Series ↔ Live TV ↔ Zoeken via de balk, detailpagina.
# Schermafbeeldingen gaan naar <stage>/shots (alleen om te bekijken). Gebruik:
#   node tools/webos/build-ipk.js --keep-stage /tmp/stage && python3 tools/webos/design-test.py /tmp/stage
STAGE = sys.argv[1]; PORT = 8776
SHOTS = os.path.join(STAGE, "shots"); os.makedirs(SHOTS, exist_ok=True)
os.makedirs(os.path.join(STAGE, "prov", "p"), exist_ok=True)
clip = os.path.join(STAGE, "stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=720x576:rate=25", "-t", "20",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mp4", clip], check=True)
# posters: kleurverlopen (geen echte filmposters)
cols = ["0x6b2d16:0xe8772e", "0x1d2b4a:0x4f7bd8", "0x3a1f3d:0xb24f8f", "0x1f3b33:0x3fae8c", "0x40301a:0xd9a441", "0x18283a:0x2b9bd1"]
for i, c in enumerate(cols):
    out = os.path.join(STAGE, "prov", "p", f"{i}.png")
    if not os.path.exists(out):
        a, b = c.split(":")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                        f"gradients=s=400x600:c0={a}:c1={b}:x0=0:y0=600:x1=400:y1=0:d=1", "-frames:v", "1", out], check=True)
films = ["Spades (2026)", "After the Silence (2026)", "No me sigas (2025)", "Coyote vs Acme (2026)", "I Play Rocky (2026)", "Dune (2021)", "Heat (1995)"]
m3u = "#EXTM3U\n"
for n in ["NPO 1", "NPO 2", "RTL 4", "SBS 6"]:
    m3u += f'#EXTINF:-1 group-title="Nederland",{n}\n/stream1\n'
for i, f in enumerate(films):
    m3u += f'#EXTINF:-1 tvg-logo="/prov/p/{i % 6}.png" group-title="Films",{f}\n/movie/u/p/{60 + i}.mp4\n'
for sn, n in ((1, 6), (2, 3)):
    for e in range(1, n + 1):
        m3u += f'#EXTINF:-1 tvg-logo="/prov/p/3.png" group-title="Series",Noorderlicht S0{sn}E0{e} Aflevering {e}\n/series/u/p/{800 + sn * 10 + e}.mp4\n'
open(os.path.join(STAGE, "prov", "design.m3u"), "w").write(m3u)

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
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    def key(name, wait=450):
        pg.keyboard.press(name); pg.wait_for_timeout(wait)
    def shot(name): pg.screenshot(path=os.path.join(SHOTS, name + ".png"))
    vis = lambda el: pg.evaluate(f"!document.getElementById('{el}').classList.contains('hidden')")
    rail = lambda: pg.evaluate("""(() => { const a = document.querySelector('#nav-rail .rail-item.active');
        const f = document.querySelector('#nav-rail .rail-item.focused');
        return {active: a ? a.className.split(' ')[1] : null, focused: f ? f.className.split(' ')[1] : null}; })()""")

    # eerste start: welkom, eigen afspeellijst eerst
    pg.goto(base + "/index.html"); pg.wait_for_timeout(1500)
    check(vis("wizard-view"), "first start: welcome screen")
    btns = pg.evaluate("[...document.querySelectorAll('#wizard-view .wizard-button')].map(b => b.textContent)")
    check(len(btns) == 2 and "own playlist" in btns[0] and "Home Assistant" in btns[1], "welcome: own playlist first, Home Assistant second " + json.dumps(btns))
    check(pg.evaluate("document.querySelector('#wizard-view .wizard-button.focused').textContent").find("own playlist") >= 0, "focus on 'Add your own playlist'")
    check("Home Assistant is optional" in pg.evaluate("document.getElementById('wizard-view').innerText"), "welcome text: standalone first")
    check(pg.evaluate("document.fonts.check('700 30px Inter')"), "Inter font loaded from the package")
    shot("1-welkom")

    pg.evaluate("""() => localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Mijn IPTV',
        ownUrl:'%s/prov/design.m3u'}))""" % base)
    pg.reload(); pg.wait_for_timeout(3500)
    check(vis("main-menu") and not vis("nav-rail"), "main menu without the rail")

    key("Enter", 2500)   # Films
    check(vis("vod-view") and vis("nav-rail"), "Films open with the rail")
    check(rail()["active"] == "rail-movies", "rail: Films active")
    hdr = pg.evaluate("[...document.querySelectorAll('.vod-header-btn')].map(b => b.textContent)")
    check(any(h.startswith("Movie groups: ") for h in hdr) and pg.evaluate("I18n.t('vod.src.movieGroups', null, 'nl')") == "Filmgroepen", "source labels translated " + json.dumps(hdr))
    check(pg.evaluate("!!document.querySelector('.vod-hero-title')") and pg.evaluate("document.querySelector('.vod-hero-title').innerText") != "Movies",
          "hero shows a movie even while the focus is on an empty row")
    for _ in range(4):   # naar de eerste rij met films
        if pg.evaluate("!!document.querySelector('#vod-view .vod-tile.focused')"): break
        key("ArrowDown")
    hero = pg.evaluate("(document.querySelector('.vod-hero-title') || {}).innerText")
    tile = pg.evaluate("(document.querySelector('#vod-view .vod-tile.focused .vod-tile-title') || {}).innerText")
    check(bool(hero) and hero == tile, f"hero shows the focused title ({hero!r} / {tile!r})")
    key("ArrowRight"); hero2 = pg.evaluate("document.querySelector('.vod-hero-title').innerText")
    check(hero2 != hero, "hero follows the focus")
    shot("2-films")
    key("ArrowLeft")
    key("ArrowLeft")
    check(rail()["focused"] == "rail-movies", "◄ at the left edge → rail, on Films")
    shot("3-balk")
    key("ArrowRight")
    check(rail()["focused"] is None, "► leaves the rail")

    # details
    key("Enter", 1500)
    check(pg.evaluate("!document.querySelector('.vod-details').classList.contains('hidden')"), "details open")
    check(pg.evaluate("!!document.querySelector('.vod-details-bg')"), "details: poster backdrop")
    shot("4-details")
    pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
        Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }"""); pg.wait_for_timeout(500)

    # via de balk naar Series
    key("ArrowLeft"); key("ArrowLeft"); key("ArrowDown"); key("Enter", 2500)
    check(pg.evaluate("VodUI.getKind()") == "series" and rail()["active"] == "rail-series", "rail → Series")
    key("ArrowDown", 300); key("Enter", 1500)
    check(pg.evaluate("document.querySelector('.vod-details').classList.contains('series-cards')"), "series: wide layout without the big poster")
    cards = pg.evaluate("[...document.querySelectorAll('.vod-episodes.cards .vod-episode')].map(e => [e.querySelector('.vod-ep-code').innerText, e.querySelector('.vod-ep-title').innerText, !!e.querySelector('.vod-ep-thumb img')])")
    check(len(cards) == 6 and cards[0][0] == "S1 · A1" and cards[0][1] == "Aflevering 1" and all(c[2] for c in cards), "episodes: 5 picture cards (+1 peeking) with number and title " + json.dumps(cards[:2]))
    check(pg.evaluate("[...document.querySelectorAll('.vod-season')].map(e => e.innerText)") == ["Season 1", "Season 2"], "season chips")
    check(pg.evaluate("document.querySelector('.vod-ep-sub').innerText") == "Not watched", "episode status line")
    for _ in range(3): key("ArrowDown", 250)
    check(pg.evaluate("!!document.querySelector('.vod-episode.focused')"), "▼ from the buttons → episode cards")
    for _ in range(5): key("ArrowRight", 250)
    check(pg.evaluate("document.querySelector('.vod-episode.focused .vod-ep-code').innerText") == "S1 · A6", "► scrolls the strip to episode 6")
    check(len(pg.evaluate("[...document.querySelectorAll('.vod-episodes.cards .vod-episode:not(.peek)')]")) == 5, "strip still shows 5 cards at the end")
    key("ArrowUp", 300)
    check(pg.evaluate("!!document.querySelector('.vod-details-btn.focused')"), "▲ from the cards → buttons")
    key("ArrowDown", 300)
    key("ArrowDown", 300)
    check(pg.evaluate("document.querySelector('.vod-episode.focused .vod-ep-code').innerText") == "S2 · A1", "▼ on the cards → first episode of the next season")
    check(pg.evaluate("document.querySelector('.vod-season.current').innerText") == "Season 2", "season chip follows the focus")
    key("ArrowLeft", 300); key("ArrowLeft", 300)
    shot("5-serie")
    pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
        Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }"""); pg.wait_for_timeout(500)

    # via de balk naar Live TV
    pg.evaluate("NavRail.focus()"); pg.wait_for_timeout(200)
    key("ArrowDown"); key("Enter", 1500)
    check(vis("home-view") and not vis("vod-view") and rail()["active"] == "rail-live", "rail → Live TV (channel overview)")
    key("ArrowUp", 300)   # van de groepen naar de tegels
    shot("6-live")
    key("ArrowLeft")
    check(rail()["focused"] == "rail-live", "◄ from the first tile → rail")
    key("ArrowUp"); key("ArrowUp"); key("Enter", 2500)
    check(vis("vod-view") and not vis("home-view") and pg.evaluate("VodUI.getKind()") == "movie", "rail → Films from Live TV")

    # zoeken
    pg.evaluate("NavRail.focus()"); pg.wait_for_timeout(200)
    key("ArrowDown"); key("ArrowDown"); key("ArrowDown"); key("Enter", 800)
    check(pg.evaluate("VodUI.isEditing()"), "rail → Search: search field open")
    shot("7-zoeken")
    key("Escape")

    # instellingen
    pg.evaluate("VodUI.stopEditing(false)")
    pg.evaluate("NavRail.focus()"); pg.wait_for_timeout(200)
    for _ in range(4): key("ArrowDown", 200)
    key("Enter", 800)
    check(vis("settings-view"), "rail → Settings")
    shot("8-instellingen")

    # geluid en ondertitels (js/tracks-ui.js): pauze bij openen, kolommen, kiezen, verder bij sluiten
    pg.evaluate("""() => { SettingsUI.close && SettingsUI.isOpen() && SettingsUI.close();
        window.__calls = []; window.__st = 'PLAYING'; window.__aud = 1;
        Player.getState = () => window.__st;
        Player.pause = () => { __calls.push('pause'); __st = 'PAUSED'; };
        Player.resume = () => { __calls.push('resume'); __st = 'PLAYING'; };
        Player.getAudioTracks = () => [{index: 1, language: 'dut'}, {index: 2, language: 'eng'}, {index: 3, language: 'tur'}];
        Player.getCurrentAudioIndex = () => __aud;
        Player.setAudioTrack = i => { __calls.push('audio' + i); __aud = i; };
        TracksUI.open(); }""")
    pg.wait_for_timeout(300)
    check(pg.evaluate("TracksUI.isOpen() && __calls.join() === 'pause'"), "audio/subtitles: opening pauses the film")
    cols = pg.evaluate("[...document.querySelectorAll('.tracks-col')].map(c => [c.querySelector('.tracks-head').innerText, [...c.querySelectorAll('.tracks-label')].map(e => e.innerText)])")
    check(cols[0][1] == ["Nederlands", "English", "Türkçe"] and len(cols[1][1]) >= 1 and cols[1][0].lower().startswith("subtitles"), "two columns: audio languages and subtitles " + json.dumps(cols))
    check(pg.evaluate("!!document.querySelector('.tracks-col.active .tracks-item.focused')") and pg.evaluate("document.querySelector('.tracks-col.active .tracks-head').innerText").lower().startswith("subtitles"), "focus starts in the subtitles column")
    check(pg.evaluate("!document.querySelector('.tracks-paused').classList.contains('hidden')"), "'Paused' badge shown")
    shot("9-geluid-ondertitels")
    key("ArrowLeft", 200); key("ArrowDown", 200); key("Enter", 300)
    check(pg.evaluate("__calls.join()") == "pause,audio2" and pg.evaluate("document.querySelector('.tracks-item.selected .tracks-label').innerText") == "English", "◄ to audio, ▼ OK → English chosen, still paused")
    pg.evaluate("""() => { const e = new KeyboardEvent('keydown', {bubbles: true});
        Object.defineProperty(e, 'keyCode', {get: () => 461}); document.dispatchEvent(e); }"""); pg.wait_for_timeout(300)
    check(not pg.evaluate("TracksUI.isOpen()") and pg.evaluate("__calls.join()") == "pause,audio2,resume", "RETURN closes and playback continues")
    pg.evaluate("__st = 'PAUSED'; __calls = []; TracksUI.open()"); pg.wait_for_timeout(200)
    pg.evaluate("TracksUI.close()")
    check(pg.evaluate("__calls.length") == 0, "already paused: stays paused after closing")
    names = pg.evaluate("[TracksUI.langName('nl'), TracksUI.langName('eng'), TracksUI.langName('pt-BR'), TracksUI.langName('xx'), TracksUI.langName('Add an OpenSubtitles API key in Settings')]")
    check(names == ["Nederlands", "English", "Português", "XX", "Add an OpenSubtitles API key in Settings"], "language names only for codes, plain text unchanged " + json.dumps(names, ensure_ascii=False))
    pg.evaluate("Subtitles.menuItems = () => [{label: 'Off', selected: true, action(){}}, {label: 'Stream 1: NL', action(){}}, {label: 'Online: EN — Movie.2026.srt', action(){}}, {label: 'Online subtitles: add an OpenSubtitles API key in Settings', action(){}}]; __st = 'PLAYING'; TracksUI.open()")
    subs = pg.evaluate("[...document.querySelectorAll('.tracks-col')[1].querySelectorAll('.tracks-item')].map(e => [e.querySelector('.tracks-label').innerText, (e.querySelector('.tracks-sub') || {}).innerText || ''])")
    check(subs[1] == ["Nederlands", "Stream 1"] and subs[2] == ["English", "Online · Movie.2026.srt"] and subs[3][0].startswith("Online subtitles: add"), "subtitle rows: language big, source small; messages as written " + json.dumps(subs))
    pg.evaluate("TracksUI.dismiss()")

    check(not errors, "no page errors " + json.dumps(errors[:3]))
    b.close()
srv.shutdown()
print("ALL OK" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
