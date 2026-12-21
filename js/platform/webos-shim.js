/**
 * LG webOS: de Tizen-API's die Ultimate IPTV gebruikt, nagebouwd met webOS-middelen. Alleen in de webOS-build
 * (tools/webos/build-ipk.js) en als eerste script geladen, vóór alle andere — de rest van de code blijft
 * daardoor ongewijzigd en praat gewoon met `webapis.avplay` / `tizen.*`.
 *
 *   webapis.avplay          → HTML5 <video id="av-player"> (webOS speelt HLS en MPEG-TS zelf af)
 *   webapis.productinfo     → model via Luna (com.webos.service.tv.systemproperty), DUID leeg:
 *                             addon-client.js gebruikt dan zijn vaste installId
 *   webapis.network         → navigator.onLine
 *   tizen.tvinputdevice     → niets te doen: webOS stuurt alle toetsen standaard door
 *   tizen.application       → versie uit appinfo.json (door de build ingevuld), exit = window.close()
 *   tizen.tvaudiocontrol    → Luna com.webos.audio (best effort: werkt het niet, dan regelt HA het volume
 *                             via de webOS-integratie)
 *   avplay TEXT-sporen      → ondertitels in het bestand (mkv, HLS): <video>.textTracks blijft op webOS leeg,
 *                             de mediaserver kent ze wel. Zodra <video>.mediaId er is: luna com.webos.media
 *                             subscribe → sourceInfo.programInfo[0].subtitleTrackInfo; tonen met
 *                             setSubtitleEnable + selectTrack {type:'text'} (zoals Lampa, yumata/lampa-source).
 *
 * Bewust ES5 zonder ?. en ??: webOS 6 draait Chromium 79.
 */
(function () {
    'use strict';
    if (window.webapis && window.webapis.avplay) return;   // echte Tizen: niets doen

    // Windows-app (desktop/): zelfde laag, maar met hls.js/mpegts.js voor HLS en MPEG-TS (zie desktop-shim.js)
    window.ULTIMATEIPTV_PLATFORM = window.ULTIMATEIPTV_DESKTOP ? 'windows' : 'webos';
    var APP_ID = '__APP_ID__';
    var APP_VERSION = '__APP_VERSION__';

    // ───────────────────────── Luna ─────────────────────────

    var keep = [];   // abonnementen: zonder referentie ruimt de GC de bridge op en stopt de callback

    function luna(uri, params, cb, subscribe) {
        try {
            if (typeof window.PalmServiceBridge !== 'function') { if (cb) cb(null, 'no_bridge'); return; }
            var bridge = new window.PalmServiceBridge();
            bridge.onservicecallback = function (msg) {
                var r = {};
                try { r = JSON.parse(msg); } catch (e) { /* leeg */ }
                if (!cb) return;
                if (r.returnValue === false) cb(null, r.errorText || 'error'); else cb(r, null);
            };
            bridge.call(uri, JSON.stringify(params || {}));
            if (subscribe) keep.push(bridge);
        } catch (e) {
            if (cb) cb(null, String(e));
        }
    }

    /** Voor andere modules (js/phone-setup-ui.js): Luna-aanroep; subscribe → {cancel()} om op te zeggen. */
    window.UltimateIptvWebOS = {
        call: function (uri, params, cb, subscribe) {
            var bridge = null;
            try {
                if (typeof window.PalmServiceBridge !== 'function') throw new Error('no_bridge');
                bridge = new window.PalmServiceBridge();
                bridge.onservicecallback = function (msg) {
                    var r = {};
                    try { r = JSON.parse(msg); } catch (e) { /* leeg */ }
                    if (cb) cb(r);
                };
                bridge.call(uri, JSON.stringify(params || {}));
                if (subscribe) keep.push(bridge);
            } catch (e) {
                if (cb) setTimeout(function () { cb({ returnValue: false, errorText: String(e.message || e) }); }, 0);
            }
            return {
                cancel: function () {
                    if (!bridge) return;
                    try { bridge.cancel(); } catch (e) { /* al weg */ }
                    keep = keep.filter(function (b) { return b !== bridge; });
                    bridge = null;
                }
            };
        }
    };

    function store(key, value) {
        try {
            if (value === undefined) return localStorage.getItem(key);
            localStorage.setItem(key, value);
        } catch (e) { /* geen opslag */ }
        return null;
    }

    // ───────────────────────── productinfo / network ─────────────────────────

    var MODEL_KEY = 'ultimateiptv.webos.model';
    luna('luna://com.webos.service.tv.systemproperty/getSystemInfo', { keys: ['modelName'] }, function (r) {
        if (r && r.modelName) store(MODEL_KEY, String(r.modelName));
    });

    function model() { return window.ULTIMATEIPTV_DESKTOP ? 'Windows PC' : (store(MODEL_KEY) || 'LG webOS TV'); }

    var productinfo = {
        getDuid: function () { return ''; },
        getModel: model,
        getRealModel: model,
        getFirmware: function () { return ''; }
    };

    var network = {
        isConnectedToGateway: function () { return navigator.onLine !== false; }
    };

    // ───────────────────────── avplay → <video> ─────────────────────────

    var video = null;
    var state = 'NONE';         // NONE | IDLE | READY | PLAYING | PAUSED — zoals AVPlay
    var listener = {};
    var url = '';
    var prepToken = 0;
    var buffering = false;
    // ondertitels in de stream (zie kop): sporen uit sourceInfo, gekozen spoor (-1 = uit), wachtend verzoek
    var subs = { list: [], audio: [], cur: -1, want: null, mediaId: '', watch: null, sub: null };

    function fire(name, arg) {
        var f = listener && listener[name];
        if (typeof f !== 'function') return;
        try { f(arg); } catch (e) { console.error('[webOS avplay] ' + name, e); }
    }

    function el() {
        if (video) return video;
        var v = document.getElementById('av-player');
        if (!v || v.tagName !== 'VIDEO') {
            var nv = document.createElement('video');
            nv.id = 'av-player';
            if (v && v.parentNode) v.parentNode.replaceChild(nv, v);
            else document.body.insertBefore(nv, document.body.firstChild);
            v = nv;
        }
        v.autoplay = false;
        v.setAttribute('playsinline', '');
        v.style.objectFit = 'contain';
        v.style.backgroundColor = '#000';
        v.addEventListener('waiting', function () {
            if (state !== 'PLAYING' || buffering) return;
            buffering = true;
            fire('onbufferingstart');
        });
        v.addEventListener('playing', function () {
            if (!buffering) return;
            buffering = false;
            fire('onbufferingcomplete');
        });
        v.addEventListener('timeupdate', function () {
            if (state === 'PLAYING') fire('oncurrentplaytime', avplay.getCurrentTime());
        });
        v.addEventListener('ended', function () {
            if (state !== 'PLAYING') return;
            state = 'IDLE';
            fire('onstreamcompleted');
        });
        v.addEventListener('error', function () {
            if (state === 'PLAYING' || state === 'PAUSED') fire('onerror', errName());
        });
        // na het spoelen zet de mediaserver ondertitels soms weer uit — opnieuw instellen
        v.addEventListener('seeked', function () { if (subs.cur >= 0) applySub(subs.cur); });
        video = v;
        return v;
    }

    function errName() {
        var e = video && video.error;
        var code = e ? e.code : 0;
        return code === 2 ? 'PLAYER_ERROR_CONNECTION_FAILED'
            : code === 3 ? 'PLAYER_ERROR_INVALID_STREAM'
                : code === 4 ? 'PLAYER_ERROR_NOT_SUPPORTED_FILE' : 'PLAYER_ERROR_GENEREIC';
    }

    function bad(what) { var e = new Error('InvalidStateError: ' + what + ' in ' + state); e.name = 'InvalidStateError'; return e; }

    var avplay = {
        open: function (u) {
            if (!u) throw new Error('TypeMismatchError: empty url');
            el();
            url = String(u);
            state = 'IDLE';
            buffering = false;
        },
        close: function () {
            prepToken++;
            if (!video) { state = 'NONE'; return; }
            try { video.pause(); } catch (e) { /* al gestopt */ }
            resetSubs();
            if (window.UltimateIptvDetach) { try { window.UltimateIptvDetach(video); } catch (e) { /* al weg */ } }
            video.removeAttribute('src');
            try { video.load(); } catch (e) { /* niets geladen */ }
            state = 'NONE';
            url = '';
            buffering = false;
        },
        setListener: function (l) { listener = l || {}; },
        setDisplayRect: function (x, y, w, h) {
            var v = el();
            v.style.position = 'absolute';
            v.style.left = x + 'px';
            v.style.top = y + 'px';
            v.style.width = w + 'px';
            v.style.height = h + 'px';
        },
        setDisplayMethod: function (m) {
            el().style.objectFit = m === 'PLAYER_DISPLAY_MODE_FULL_SCREEN' ? 'fill' : 'contain';
        },
        prepareAsync: function (ok, fail) {
            if (state === 'NONE') throw bad('prepareAsync');
            var v = el();
            var token = ++prepToken;
            var done = false;
            var timer = null;
            function finish(success) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                v.removeEventListener('loadedmetadata', onMeta);
                v.removeEventListener('error', onError);
                if (token !== prepToken) return;   // intussen gesloten of ander kanaal
                if (success) {
                    state = 'READY';
                    if (ok) ok();
                } else {
                    state = 'IDLE';
                    if (fail) fail(errName());
                }
            }
            function onMeta() { finish(true); }
            function onError() { finish(false); }
            v.addEventListener('loadedmetadata', onMeta);
            v.addEventListener('error', onError);
            timer = setTimeout(function () { finish(false); }, 30000);
            resetSubs();
            if (window.UltimateIptvAttach) {
                try { window.UltimateIptvAttach(v, url, function () { finish(false); }); } catch (e) { finish(false); }
            } else {
                v.src = url;
                try { v.load(); } catch (e) { finish(false); }
            }
            watchMedia(token);
        },
        prepare: function () { throw bad('prepare (sync) wordt op webOS niet ondersteund'); },
        play: function () {
            if (state === 'NONE' || state === 'IDLE') throw bad('play');
            var v = el();
            state = 'PLAYING';
            var p = v.play();
            if (p && typeof p.catch === 'function') {
                p.catch(function (e) { console.warn('[webOS avplay] play()', e); });
            }
        },
        pause: function () {
            if (state !== 'PLAYING') throw bad('pause');
            el().pause();
            state = 'PAUSED';
        },
        stop: function () {
            if (state === 'NONE') throw bad('stop');
            try { el().pause(); } catch (e) { /* al gestopt */ }
            state = 'IDLE';
            buffering = false;
        },
        getState: function () { return state; },
        getCurrentTime: function () {
            var h = video && window.UltimateIptvTime ? window.UltimateIptvTime(video) : null;
            if (h !== null && h !== undefined) return h;
            return video ? Math.round((video.currentTime || 0) * 1000) : 0;
        },
        getDuration: function () {
            var hd = window.UltimateIptvDuration ? window.UltimateIptvDuration() : null;
            if (hd) return hd;
            var d = video ? video.duration : 0;
            return isFinite(d) && d > 0 ? Math.round(d * 1000) : 0;
        },
        seekTo: function (ms, ok) {
            if (state === 'NONE' || state === 'IDLE') throw bad('seekTo');
            if (window.UltimateIptvSeek && window.UltimateIptvSeek(el(), Math.max(0, ms))) { if (typeof ok === 'function') ok(); return; }
            el().currentTime = Math.max(0, ms) / 1000;
            if (typeof ok === 'function') ok();
        },
        jumpForward: function (ms) { avplay.seekTo(avplay.getCurrentTime() + ms); },
        jumpBackward: function (ms) { avplay.seekTo(avplay.getCurrentTime() - ms); },
        getTotalTrackInfo: function () { return tracks(false); },
        getCurrentStreamInfo: function () { return tracks(true); },
        setSelectTrack: function (type, index) {
            if (type === 'TEXT') {
                subs.want = index;
                if (subs.mediaId) applySub(index);
                return;
            }
            if (type !== 'AUDIO') return;
            var at = video && video.audioTracks;
            if (at && at.length) for (var i = 0; i < at.length; i++) at[i].enabled = i === index;
            if (subs.mediaId) luna('luna://com.webos.media/selectTrack', { mediaId: subs.mediaId, type: 'audio', index: index }, null);
        },
        /** Tizen: true = ondertitels verbergen. */
        setSilentSubtitle: function (silent) {
            if (silent) { subs.want = -1; subs.cur = -1; if (subs.mediaId) enableSub(false); }
            else if (subs.cur < 0 && subs.list.length) avplay.setSelectTrack('TEXT', 0);
        },
        getStreamingProperty: function () { return '[]'; },
        setStreamingProperty: function () { /* geen bitrate-sturing via <video> */ },
        suspend: function () { avplay.pause(); },
        restore: function () { avplay.play(); }
    };

    // ───────────────────────── ondertitels in de stream ─────────────────────────

    function resetSubs() {
        if (subs.watch) { clearInterval(subs.watch); subs.watch = null; }
        if (subs.sub) { subs.sub.cancel(); subs.sub = null; }
        subs.list = [];
        subs.audio = [];
        subs.cur = -1;
        subs.want = null;
        subs.mediaId = '';
    }

    /** Wacht op een geldige mediaId (eerst "<invalid mediaId>") en luister naar sourceInfo van dít laden. */
    function watchMedia(token) {
        var tries = 0;
        subs.watch = setInterval(function () {
            if (token !== prepToken || !video || ++tries > 600) { clearInterval(subs.watch); subs.watch = null; return; }
            var id = video.mediaId;
            if (!id || String(id).charAt(0) === '<') return;
            clearInterval(subs.watch);
            subs.watch = null;
            subs.mediaId = id;
            var got = false;
            subs.sub = window.UltimateIptvWebOS.call('luna://com.webos.media/subscribe', { mediaId: id, subscribe: true }, function (r) {
                if (!r || !r.sourceInfo || got || token !== prepToken) return;
                got = true;
                var p = (r.sourceInfo.programInfo || [])[0] || {};
                subs.list = (p.subtitleTrackInfo || []).map(function (t, i) {
                    var lang = t.language && t.language !== '(null)' ? String(t.language) : '';
                    return { index: i, language: lang, name: t.languageName || '', kind: t.type || 'text' };
                });
                subs.audio = (p.audioTrackInfo || []).map(function (t, i) {
                    return { index: i, language: t.language && t.language !== '(null)' ? String(t.language) : '', codec: t.codec || '', channels: t.channels || 0 };
                });
                // geforceerde ondertitels van de mediaserver uit, tenzij er al om een spoor gevraagd is
                if (subs.want != null && subs.want >= 0) applySub(subs.want); else enableSub(false);
                // abonnement niet langer nodig (stuurt anders elke seconde bufferinfo)
                setTimeout(function () { if (subs.sub) { subs.sub.cancel(); subs.sub = null; } }, 0);
                try { window.dispatchEvent(new CustomEvent('ultimateiptv-tracks')); } catch (e) { /* oude engine */ }
            }, true);
        }, 50);
    }

    function enableSub(on) {
        luna('luna://com.webos.media/setSubtitleEnable', { mediaId: subs.mediaId, enable: !!on }, null);
    }

    function applySub(index) {
        if (index == null || index < 0 || index >= subs.list.length) {
            subs.cur = -1;
            enableSub(false);
            return;
        }
        subs.cur = index;
        var id = subs.mediaId;
        enableSub(true);
        setTimeout(function () {
            if (subs.mediaId !== id || subs.cur !== index) return;
            luna('luna://com.webos.media/selectTrack', { mediaId: id, type: 'text', index: index }, null);
        }, 400);
    }

    function tracks(currentOnly) {
        var out = [];
        var v = video;
        if (!v) return out;
        if (v.videoWidth > 0) {
            out.push({ index: 0, type: 'VIDEO', extra_info: JSON.stringify({ Width: v.videoWidth, Height: v.videoHeight }) });
        }
        var at = v.audioTracks;
        if (at && at.length) {
            for (var i = 0; i < at.length; i++) {
                if (currentOnly && !at[i].enabled) continue;
                out.push({ index: i, type: 'AUDIO', extra_info: JSON.stringify({ language: at[i].language || at[i].label || '' }) });
            }
        } else if (subs.audio.length && !currentOnly) {
            // <video>.audioTracks leeg (mkv): sporen van de mediaserver
            subs.audio.forEach(function (t) { out.push({ index: t.index, type: 'AUDIO', extra_info: JSON.stringify({ language: t.language }) }); });
        }
        // Tizen-vorm: extra_info.track_lang
        subs.list.forEach(function (t) {
            if (currentOnly && t.index !== subs.cur) return;
            out.push({ index: t.index, type: 'TEXT', extra_info: JSON.stringify({ track_lang: t.language, language: t.language, name: t.name }) });
        });
        return out;
    }

    window.webapis = window.webapis || {};
    window.webapis.avplay = avplay;
    window.webapis.productinfo = window.webapis.productinfo || productinfo;
    window.webapis.network = window.webapis.network || network;

    // ───────────────────────── tizen.* ─────────────────────────

    var audio = { volume: null, muted: null, cbs: [] };

    function onAudio(r) {
        if (!r) return;
        var s = r.volumeStatus || r;
        var vol = s.volume;
        var mute = s.muteStatus != null ? s.muteStatus : (s.muted != null ? s.muted : s.mute);
        if (typeof vol === 'number') audio.volume = vol;
        if (typeof mute === 'boolean') audio.muted = mute;
        audio.cbs.forEach(function (cb) { try { cb(audio.volume); } catch (e) { /* listener */ } });
    }
    luna('luna://com.webos.audio/getVolume', { subscribe: true }, onAudio, true);

    function needAudio() { if (audio.volume == null) throw new Error('tvaudiocontrol_unavailable'); }

    var tvaudiocontrol = {
        getVolume: function () { needAudio(); return audio.volume; },
        isMute: function () { needAudio(); return !!audio.muted; },
        setVolume: function (v) {
            audio.volume = v;
            luna('luna://com.webos.audio/setVolume', { volume: v }, null);
        },
        setMute: function (m) {
            audio.muted = !!m;
            luna('luna://com.webos.audio/setMuted', { muted: !!m }, null);
        },
        setVolumeUp: function () { luna('luna://com.webos.audio/volumeUp', {}, null); },
        setVolumeDown: function () { luna('luna://com.webos.audio/volumeDown', {}, null); },
        setVolumeChangeListener: function (cb) { if (typeof cb === 'function') audio.cbs.push(cb); },
        unsetVolumeChangeListener: function () { audio.cbs = []; }
    };

    var app = {
        appInfo: { id: APP_ID, packageId: APP_ID, version: APP_VERSION },
        exit: function () { try { window.close(); } catch (e) { /* niets */ } },
        hide: function () { try { window.close(); } catch (e) { /* niets */ } }
    };

    window.tizen = window.tizen || {};
    window.tizen.tvinputdevice = window.tizen.tvinputdevice || {
        registerKey: function () {}, unregisterKey: function () {},
        registerKeyBatch: function () {}, getSupportedKeys: function () { return []; }
    };
    window.tizen.application = window.tizen.application || { getCurrentApplication: function () { return app; } };
    window.tizen.tvaudiocontrol = window.tizen.tvaudiocontrol || tvaudiocontrol;
})();
