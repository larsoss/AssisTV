# Ultimate IPTV on LG webOS

The same player, packaged for LG webOS TVs (tested target: webOS 6, Chromium 79). Nothing in the player
code is LG-specific: `js/platform/webos-shim.js` provides the Tizen APIs the player uses
(`webapis.avplay` on top of HTML5 `<video>`, `tizen.*` on top of webOS/Luna), and the build loads it first.

## Build

```
node tools/webos/build-ipk.js                      → .buildResult/io.github.larsoss.ultimateiptv_<version>_all.ipk
node tools/webos/build-ipk.js --defaults my.js     → with your own js/local-defaults.js (add-on URL, MQTT)
```

Node.js only — no ares-cli, no SDK. The build reuses the `-Legacy` pipeline (`tools/legacy`) because
webOS 6 has no `?.` and no flex `gap`, swaps `<object type="application/avplayer">` for `<video>` and
writes `appinfo.json` (version from `config.xml`).

## Install

**Rooted TV (Homebrew Channel, SSH as root)** — the app is added next to the others, no reboot, no reset:

```
scp .buildResult/io.github.larsoss.ultimateiptv_*_all.ipk root@<tv>:/tmp/ultimateiptv.ipk
scp tools/webos/install-on-tv.sh root@<tv>:/tmp/
ssh root@<tv> sh /tmp/install-on-tv.sh
```

**Developer Mode TV** — `ares-install -d <device> <file>.ipk` (webOS CLI), or the Homebrew Channel /
webOS Dev Manager "install IPK".

## Home Assistant

The TV registers with the add-on as `platform: webos`. On the add-on page pick the TV's **media_player of
the "LG webOS TV" integration** — the add-on uses it to switch the TV on (`media_player.turn_on`, so set up
the integration's turn-on / Wake-on-LAN) and to start the player (`webostv.command` →
`system.launcher/launch`). A `remote` entity is not needed for LG.

## Remote

BACK = 461, CH+/CH− = PageUp/PageDown (33/34), colour keys 403–406, media keys as on Samsung.

## Check without a TV

`python3 tools/webos/smoke-test.py <unpacked build dir>` (Playwright + Chrome) boots the build, plays a
local video through `Player` and checks the avplay states, seeking, VOD start position and the end of a file.

## Without Home Assistant

The player does not need the add-on. Settings → **Own playlist**: type M3U (link, optional XMLTV link —
otherwise the `url-tvg` of the M3U) or Xtream Codes (server, user name, password; guide via `xmltv.php`).
The TV then reads channels, guide, movies and series itself (`js/own-playlist.js`,
`js/vod-sources/m3u.js|xtream.js`). On first start the wizard offers "Without Home Assistant". With an
add-on address as well, the add-on's playlists come next to the own one and the HA features (voice, card,
MQTT, power-on) are added. `python3 tools/webos/standalone-test.py <stage>` checks this path,
`python3 tools/webos/main-menu-test.py <stage>` the main menu (Live TV · Movies · Series).

## Set up with a phone (QR)

Settings → Own playlist → **Set up with phone (QR)** (also offered by the wizard's "Without Home Assistant").
The package brings a small webOS JS service (`tools/webos/service`, Node 8+) that serves a form on the home
network **only while the QR screen is open** (ports 8823–8826, random token in the address, 10-minute limit).
The phone sends M3U or Xtream details; the TV saves them and loads the playlist. The stored password is
never sent back to the phone — an empty password field keeps it. Tests: `node tools/webos/phone-setup-test.js`
(the page) and `python3 tools/webos/phone-setup-ui-test.py <stage>` (the TV screen, fake service).
