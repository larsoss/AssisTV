import json, sys, threading, http.server, functools, socketserver
from playwright.sync_api import sync_playwright
STAGE=sys.argv[1]; PORT=8781
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
srv=socketserver.ThreadingTCPServer(("127.0.0.1",PORT),functools.partial(Q,directory=STAGE))
threading.Thread(target=srv.serve_forever,daemon=True).start()
ok=True; errors=[]
def check(c,m):
    global ok; print(("OK   " if c else "FAIL ")+m); ok=ok and c
base=f"http://127.0.0.1:{PORT}"
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome")
    pg=b.new_page(viewport={"width":1920,"height":1080})
    pg.on("pageerror",lambda e: errors.append(str(e)))
    # fake Luna service before the app loads
    pg.add_init_script("""
      window.__calls = [];
      window.PalmServiceBridge = function () { var self = this;
        this.call = function (uri, params) { var p = JSON.parse(params); window.__calls.push(uri);
          if (uri.indexOf('ultimateiptv.service/start') > 0) { window.__svc = self; window.__prefill = p.prefill; window.__labels = p.labels; window.__settings = p.settings;
            setTimeout(function(){ self.onservicecallback(JSON.stringify({returnValue:true, url:'http://192.168.4.44:8823/s/abcdef123456'})); }, 50); }
        };
        this.cancel = function () { window.__cancelled = (window.__cancelled||0) + 1; };
      };""")
    pg.goto(base+"/index.html"); pg.wait_for_timeout(1500)
    check(pg.evaluate("PhoneSetupUI.available()"), "available in webOS build")
    # wizard → without HA → settings focused on phone button
    pg.evaluate("WizardUI.open('address')"); pg.wait_for_timeout(300)
    btn=pg.evaluate("Array.from(document.querySelectorAll('#wizard-view .wizard-button')).map(b=>b.textContent)")
    check(any("Without Home Assistant" in t for t in btn), "wizard offers 'Without Home Assistant' %s"%btn)
    pg.evaluate("Array.from(document.querySelectorAll('#wizard-view .wizard-button')).find(b=>b.textContent.indexOf('Without')>=0).click()")
    pg.wait_for_timeout(300)
    # the wizard uses its own key routing; simulate via handler
    pg.evaluate("WizardUI.close(); SettingsUI.open(CONFIG_DEFAULTS, {focus: 'ownPhone'})"); pg.wait_for_timeout(200)
    check(pg.evaluate("document.querySelector('#settings-view .focused').textContent")=="Set up with phone (QR)", "settings: phone button focused")
    pg.evaluate("SettingsUI.activateFocused()"); pg.wait_for_timeout(400)
    check(pg.evaluate("PhoneSetupUI.isOpen()"), "QR screen opens")
    check(pg.evaluate("!!document.querySelector('#phone-setup-view svg')"), "QR code drawn")
    check(pg.evaluate("document.querySelector('.phone-setup-status').textContent")=="Waiting for your phone…", "waiting status")
    check(pg.evaluate("__labels.save")=="Send to TV", "page labels in TV language")
    pg.screenshot(path="/tmp/phone-setup.png")
    # phone sends the form
    pg.evaluate("""__svc.onservicecallback(JSON.stringify({returnValue:true, config:{type:'m3u', name:'Mijn IPTV', url:'%s/prov/list.m3u', user:'', pass:'', epg:''}}))""" % base)
    check(pg.evaluate("document.querySelector('.phone-setup-status').textContent").startswith("Received"), "received status")
    pg.wait_for_timeout(5000)
    check(not pg.evaluate("PhoneSetupUI.isOpen()") and not pg.evaluate("SettingsUI.isOpen()"), "screens closed after receiving")
    check(pg.evaluate("SettingsUI.getStored().ownUrl").endswith("/prov/list.m3u"), "saved in settings")
    check(pg.evaluate("channels.map(c=>c.name).join(',')")=="NPO 1,RTL 4", "playlist loaded from phone input")
    check(pg.evaluate("PhoneSetupUI.active()") and not pg.evaluate("window.__cancelled||0"), "phone page stays active for «All settings»")
    fields=pg.evaluate("__settings")
    keys=[f["key"] for f in fields]
    check("clockPosition" in keys and "language" in keys and "ownUrl" not in keys and "osPass" not in keys, "all-settings fields sent to the service %s"%keys)
    mp=[f for f in fields if f["key"]=="mqttPassword"]
    check(mp and mp[0]["type"]=="password" and "value" not in mp[0], "MQTT password not sent")
    # telefoon slaat «alle instellingen» op
    pg.evaluate("__svc.onservicecallback(JSON.stringify({returnValue:true, config:{settings:{clockPosition:'off', startScreen:'last'}}}))")
    pg.wait_for_timeout(600)
    check(pg.evaluate("SettingsUI.getStored().clockPosition")=="off" and pg.evaluate("SettingsUI.getStored().startScreen")=="last", "settings from the phone saved")
    check(pg.evaluate("document.getElementById('clock').classList.contains('hidden') || getComputedStyle(document.getElementById('clock')).display=='none'"), "clock setting applied straight away")
    check(pg.evaluate("SettingsUI.getStored().ownUrl").endswith("/prov/list.m3u"), "playlist untouched by settings")
    pg.evaluate("PhoneSetupUI.close()")
    check(pg.evaluate("window.__cancelled||0")>=1 and not pg.evaluate("PhoneSetupUI.active()"), "close() ends the phone page")
    # reopen: prefill has no password, keeps url
    pg.evaluate("SettingsUI.saveValues({ownType:'xtream', ownUrl:'http://srv:8080', ownUser:'lars', ownPass:'geheim'}); applySettings(); openPhoneSetup()"); pg.wait_for_timeout(200)
    pf=pg.evaluate("__prefill")
    check(pf["type"]=="xtream" and pf["hasPass"] and "pass" not in pf, "prefill without password %s"%json.dumps(pf))
    pg.evaluate("""__svc.onservicecallback(JSON.stringify({returnValue:true, config:{type:'xtream', name:'P', url:'http://srv:8080', user:'lars', pass:'', keepPass:true, epg:''}}))""")
    pg.wait_for_timeout(2000)
    check(pg.evaluate("SettingsUI.getStored().ownPass")=="geheim", "empty password keeps the stored one")
    check(not errors, "no page errors "+json.dumps(errors[:3]))
    b.close()
srv.shutdown()
sys.exit(0 if ok else 1)
