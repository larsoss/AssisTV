import json, sys, threading, http.server, functools, socketserver, os, re
from playwright.sync_api import sync_playwright
STAGE=sys.argv[1]; PORT=8772
# Own playlist WITHOUT Home Assistant: fixture provider (M3U with url-tvg, XMLTV, movie + episode) in the stage dir.
# Needs Playwright + Chrome, and ffmpeg for a test clip. Usage:
#   node tools/webos/build-ipk.js --keep-stage /tmp/stage && python3 tools/webos/standalone-test.py /tmp/stage
import subprocess, shutil, datetime
clip=os.path.join(STAGE,"stream1")
if not os.path.exists(clip):
    subprocess.run(["ffmpeg","-loglevel","error","-y","-f","lavfi","-i","testsrc=size=720x576:rate=25","-t","20",
        "-c:v","libx264","-pix_fmt","yuv420p","-f","mp4",clip],check=True)
shutil.copy(clip,os.path.join(STAGE,"stream2"))
os.makedirs(os.path.join(STAGE,"prov"),exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc)
ts=lambda h:(now+datetime.timedelta(hours=h)).strftime('%Y%m%d%H%M%S +0000')
open(os.path.join(STAGE,"prov","list.m3u"),"w").write("""#EXTM3U url-tvg="/prov/epg.xml"
#EXTINF:-1 tvg-id="npo1.nl" group-title="NL",NPO 1
/stream1
#EXTINF:-1 tvg-id="rtl4.nl" group-title="NL",RTL 4
/stream2
#EXTINF:-1 group-title="Films",NL - Testfilm (2024)
/movie/u/p/55.mp4
#EXTINF:-1 group-title="Series",Testserie S01E01 Begin
/series/u/p/701.mp4
""")
open(os.path.join(STAGE,"prov","epg.xml"),"w").write(f"""<?xml version="1.0"?><tv>
<channel id="npo1.nl"><display-name>NPO 1</display-name></channel>
<channel id="other"><display-name>Other</display-name></channel>
<programme start="{ts(-1)}" stop="{ts(1)}" channel="npo1.nl"><title>Het Journaal</title></programme>
<programme start="{ts(-1)}" stop="{ts(1)}" channel="other"><title>Nope</title></programme>
</tv>""")
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def translate_path(self, p):
        return super().translate_path(p.split('?')[0])
    def do_GET(self):
        # fake Xtream provider: /xt/get.php must NOT be read (huge in real life), /xt/player_api.php answers JSON
        if self.path.startswith("/xt/get.php"):
            XT_HITS.append("get.php"); self.send_response(500); self.end_headers(); return
        if self.path.startswith("/xt/player_api.php"):
            from urllib.parse import urlparse, parse_qs
            q = parse_qs(urlparse(self.path).query); a = (q.get("action") or [""])[0]; XT_HITS.append(a)
            data = {"get_live_categories": [{"category_id": "1", "category_name": "NL | Algemeen"}, {"category_id": "2", "category_name": "UK | General"}],
                    "get_live_streams": [{"num": 2, "name": "RTL 4", "stream_id": 12, "epg_channel_id": "rtl4.nl", "stream_icon": "", "category_id": "1"},
                                         {"num": 1, "name": "NPO 1", "stream_id": 11, "epg_channel_id": "npo1.nl", "stream_icon": "", "category_id": "1"},
                                         {"num": 3, "name": "BBC One", "stream_id": 13, "epg_channel_id": "bbc1", "stream_icon": "", "category_id": "2"}],
                    "get_vod_categories": [{"category_id": "5", "category_name": "Films NL"}], "get_series_categories": [],
                    "get_vod_streams": [{"stream_id": 55, "name": "NL - Dune (2021)", "category_id": "5", "container_extension": "mkv", "added": "1"}],
                    "get_series": []}.get(a, {"user_info": {"auth": 1}})
            body = json.dumps(data).encode(); self.send_response(200); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        rng=self.headers.get("Range"); path=self.translate_path(self.path)
        if not rng or not os.path.isfile(path): return super().do_GET()
        size=os.path.getsize(path); m=re.match(r"bytes=(\d*)-(\d*)",rng)
        a=int(m.group(1) or 0); b=min(int(m.group(2)) if m.group(2) else size-1,size-1)
        self.send_response(206); self.send_header("Content-Type",self.guess_type(path)); self.send_header("Accept-Ranges","bytes")
        self.send_header("Content-Range",f"bytes {a}-{b}/{size}"); self.send_header("Content-Length",str(b-a+1)); self.end_headers()
        with open(path,"rb") as f: f.seek(a); self.wfile.write(f.read(b-a+1))
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv=socketserver.ThreadingTCPServer(("127.0.0.1",PORT),functools.partial(Q,directory=STAGE))
threading.Thread(target=srv.serve_forever,daemon=True).start()
ok=True; errors=[]; XT_HITS=[]
def check(c,m):
    global ok; print(("OK   " if c else "FAIL ")+m); ok=ok and c
base=f"http://127.0.0.1:{PORT}"
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--autoplay-policy=no-user-gesture-required"])
    pg=b.new_page(viewport={"width":1920,"height":1080})
    pg.on("pageerror",lambda e: errors.append(str(e)))
    pg.goto(base+"/index.html"); pg.wait_for_timeout(1500)
    check(pg.evaluate("!document.getElementById('wizard-view').classList.contains('hidden')"), "first start without anything: wizard")
    pg.evaluate("""() => localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Mijn IPTV', ownUrl:'%s/prov/list.m3u', startScreen:'last'}))""" % base)
    pg.reload(); pg.wait_for_timeout(4000)
    check(not errors, "no page errors "+json.dumps(errors[:3]))
    pls=pg.evaluate("CONFIG.playlists.map(p => p.name + ':' + p.kind)")
    check(pls==["Mijn IPTV:tv","Mijn IPTV · VOD:vod"], "playlists without add-on %s"%pls)
    check(pg.evaluate("channels.map(c=>c.name).join(',')")=="NPO 1,RTL 4", "channels from own M3U (movies filtered out)")
    check(pg.evaluate("Player.getState()")=="PLAYING", "a channel plays without HA")
    cur=pg.evaluate("(ChannelStore.getCurrentProgrammeFor(channels[0])||{}).title")
    check(cur=="Het Journaal", "TV guide from url-tvg: %s"%cur)
    check(pg.evaluate("CONFIG.tv")==None, "not registered with an add-on")
    vod=pg.evaluate("""async () => { const pl = CONFIG.playlists.find(p => p.kind==='vod'); const c = VodClient.create(pl);
        const r = await c.root(); const pgm = await c.page(r.categories[0].request); const d = await c.details(pgm.items[0]);
        const s = await c.page(await c.searchRequest(r, 'testserie')); const sd = await c.details(s.items[0]);
        return {rows: r.categories.map(x=>x.title), first: pgm.items[0].title, url: d.streams[0].url, eps: sd.episodes.map(e=>e.title)}; }""")
    check(vod["rows"][:2]==["Movies","Series"] and vod["first"]=="Testfilm" and vod["url"].endswith("/movie/u/p/55.mp4") and vod["eps"]==["S01E01 · Begin"], "movies & series on the TV itself %s"%json.dumps(vod))
    # open the VOD screen through the UI
    pg.evaluate("VodUI.open(CONFIG.playlists[1])"); pg.wait_for_timeout(2500)
    check(pg.evaluate("VodUI.isOpen()"), "VOD screen opens")
    txt=pg.evaluate("document.getElementById('vod-view') ? document.getElementById('vod-view').innerText : document.body.innerText")
    check("Testfilm" in txt, "VOD screen shows the movie")
    # Xtream link pasted as "M3U" + group filter: channels via player_api (get.php never read), only NL
    pg.evaluate("""() => { localStorage.setItem('tizeniptv.settings.v1', JSON.stringify({ownType:'m3u', ownName:'Prov',
        ownUrl:'%s/xt/get.php?username=u&password=p&type=m3u_plus&output=ts', ownEpg:'%s/xt/get.php?username=u&password=p&type=m3u_plus&output=ts', ownGroups:'nl'})); }""" % (base, base))
    pg.reload(); pg.wait_for_timeout(4000)
    check(pg.evaluate("channels.map(c=>c.name).join(',')")=="NPO 1,RTL 4", "xtream link: live channels via API, group filter, sorted %s" % pg.evaluate("channels.map(c=>c.name).join(',')"))
    check(pg.evaluate("channels[0].url").endswith("/xt/live/u/p/11.m3u8"), "xtream live url (HLS)")
    check("get.php" not in XT_HITS, "the huge get.php list is never downloaded %s" % XT_HITS)
    check(pg.evaluate("CONFIG.playlists[0].epg").endswith("/xt/xmltv.php?username=u&password=p"), "guide: xmltv.php instead of the M3U link")
    xv=pg.evaluate("""async () => { const c = VodClient.create(CONFIG.playlists[1]); const r = await c.root();
        const p = await c.page(r.categories[2].request); return {src: CONFIG.playlists[1].url.split('::')[0], first: p.items[0] && p.items[0].title}; }""")
    check(xv["src"]=="xtream" and xv["first"]=="Dune", "VOD through the xtream source %s" % json.dumps(xv))
    check(not errors, "no page errors at the end "+json.dumps(errors[:3]))
    b.close()
srv.shutdown()
sys.exit(0 if ok else 1)
