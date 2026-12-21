/**
 * Windows-app (desktop/, Electron): laadt vóór webos-shim.js. De app zelf is dezelfde als op de tv;
 * hier alleen wat een pc anders doet dan een tv:
 *   - HLS (.m3u8) via hls.js en MPEG-TS (live .ts) via mpegts.js — Chromium speelt die niet zelf af;
 *     mp4/mkv/webm gaan direct naar <video>.
 *   - Dolby/AC3, E-AC3, DTS, MP2-geluid: kan Chromium niet. Dan via ffmpeg op deze pc (desktop/transcode.js):
 *     beeld ongewijzigd, geluid → AAC. Films: vooraf bekeken (probe); live: als er na 3 s geen geluid binnenkomt.
 *   - Toetsenbord: Esc en Backspace = terug (RETURN), F11 = volledig scherm (in main.js),
 *     PageUp/PageDown = zender, spatie = pauze.
 * webos-shim.js leest window.ULTIMATEIPTV_DESKTOP en zet het platform op 'windows'.
 */
(function () {
    'use strict';
    window.ULTIMATEIPTV_DESKTOP = true;
    var hls = null;
    var ts = null;

    function detach(video) {
        if (hls) { try { hls.destroy(); } catch (e) { /* al weg */ } hls = null; }
        if (ts) { try { ts.pause(); ts.unload(); ts.detachMediaElement(); ts.destroy(); } catch (e) { /* al weg */ } ts = null; }
    }

    function kind(url) {
        var u = String(url).split('?')[0].toLowerCase();
        if (/\.m3u8$/.test(u) || /\/hls\//.test(u)) return 'hls';
        if (/\.(mp4|m4v|mkv|webm|mov|mp3|aac)$/.test(u)) return 'file';
        if (/\.ts$/.test(u) || /\/live\//.test(u)) return 'ts';
        // Xtream-livelinks zonder extensie (…/user/pass/123): meestal MPEG-TS
        if (/\/\d+$/.test(u)) return 'ts';
        return 'file';
    }

    // ── geluid dat Chromium niet kan (AC3/Dolby, E-AC3, DTS, MP2): via ffmpeg op deze pc naar AAC ──
    var desk = window.UltimateIptvDesktop || null;
    var tcBase = null;          // http://127.0.0.1:<poort> van de omzetter, of null (geen ffmpeg)
    var tc = null;              // {url, offset (ms), duration (ms), live}
    var attachSeq = 0;
    var watchTimers = [];
    if (desk && desk.transcoder) desk.transcoder().then(function (b) { tcBase = b || null; }, function () { tcBase = null; });

    function clearWatch() { watchTimers.forEach(clearTimeout); watchTimers = []; }

    /** Lukt het niet direct (codec, fout), dan via de omzetter; lukt dat ook niet, dan de gewone foutmelding. */
    function fallbackOr(video, url, seq, onFail) {
        return function () {
            if (seq !== attachSeq) return;
            if (tcBase && !tc) {
                var playing = !video.paused;
                attachTranscoded(video, url, 0, 0, true, onFail);
                if (playing) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
                return;
            }
            onFail();
        };
    }

    function attachNormal(video, url, k, onFail) {
        if (k === 'hls' && window.Hls && window.Hls.isSupported()) {
            hls = new window.Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
            hls.on(window.Hls.Events.ERROR, function (ev, data) {
                if (data && data.fatal) {
                    if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && hls) { try { hls.startLoad(); return; } catch (e) { /* door naar fout */ } }
                    onFail();
                }
            });
            hls.loadSource(url);
            hls.attachMedia(video);
            return;
        }
        if (k === 'ts' && window.mpegts && window.mpegts.getFeatureList().mseLivePlayback) {
            ts = window.mpegts.createPlayer({ type: 'mpegts', isLive: true, url: url },
                { enableWorker: true, liveBufferLatencyChasing: true, lazyLoad: false, autoCleanupSourceBuffer: true });
            ts.on(window.mpegts.Events.ERROR, function () { onFail(); });
            ts.on(window.mpegts.Events.MEDIA_INFO, function (mi) {
                var ac = mi && mi.audioCodec ? String(mi.audioCodec) : '';
                if (ac && !/^(mp4a\.40|opus|flac)/i.test(ac)) onFail();   // AC3/E-AC3/MP2/… → via de omzetter
            });
            ts.attachMediaElement(video);
            ts.load();
            return;
        }
        video.src = url;
        video.load();
    }

    /** Afspelen via de omzetter vanaf ss seconden. live: geen spoelen; anders bijhouden waar we zitten. */
    function attachTranscoded(video, url, ss, durationMs, live, onFail, videoFlag) {
        detach(video);
        video.removeAttribute('src');
        tc = { url: url, offset: Math.round(ss * 1000), duration: durationMs || 0, live: !!live, v: videoFlag };
        ts = window.mpegts.createPlayer({ type: 'mpegts', isLive: !!live, url: tcBase + '/tc?u=' + encodeURIComponent(url) + '&ss=' + ss.toFixed(2) + (videoFlag === undefined ? '' : '&v=' + (videoFlag ? 1 : 0)) },
            { enableWorker: true, liveBufferLatencyChasing: !!live, lazyLoad: false, autoCleanupSourceBuffer: true });
        ts.on(window.mpegts.Events.ERROR, function () { if (onFail) onFail(); });
        ts.attachMediaElement(video);
        ts.load();
    }

    /** Live: komt er na een paar seconden geen (groeiend) geluid binnen of staat het beeld stil, dan overschakelen. */
    function watchAudio(video, url, seq, onFail) {
        var last = -1;
        var swap = fallbackOr(video, url, seq, onFail);
        [4000, 8000].forEach(function (ms, i) {
            watchTimers.push(setTimeout(function () {
                if (seq !== attachSeq || tc || !tcBase || video.paused) return;
                var bytes = video.webkitAudioDecodedByteCount || 0;
                var stalled = video.currentTime < 0.5;
                var silent = bytes === 0 || (i === 1 && bytes <= last);
                last = bytes;
                if (i === 0 && !stalled && !silent) return;      // alles goed: tweede controle bekijkt of het geluid groeit
                if (stalled || silent) swap();
            }, ms));
        });
    }

    window.UltimateIptvAttach = function (video, url, onFail) {
        detach(video);
        clearWatch();
        tc = null;
        var seq = ++attachSeq;
        var k = kind(url);
        // films/series (bestanden): eerst kijken welk geluid erin zit (±1 s), dan meteen goed starten
        if (k === 'file' && tcBase && desk && desk.probe) {
            desk.probe(url).then(function (info) {
                if (seq !== attachSeq) return;
                if (info && info.needsTranscode) attachTranscoded(video, url, 0, Math.round((info.duration || 0) * 1000), !info.duration, onFail, !!info.badVideo);
                else attachNormal(video, url, k, onFail);
            }, function () { if (seq === attachSeq) attachNormal(video, url, k, onFail); });
            return;
        }
        attachNormal(video, url, k, k === 'file' ? onFail : fallbackOr(video, url, seq, onFail));
        if (k !== 'file') watchAudio(video, url, seq, onFail);
    };

    // tijd, duur en spoelen als de omzetter loopt (die begint bij ss: currentTime telt vanaf 0)
    window.UltimateIptvTime = function (video) { return tc && !tc.live ? tc.offset + Math.round((video.currentTime || 0) * 1000) : null; };
    window.UltimateIptvDuration = function () { return tc && tc.duration ? tc.duration : null; };
    window.UltimateIptvSeek = function (video, ms) {
        if (!tc || tc.live) return false;
        var playing = !video.paused;
        var target = Math.max(0, Math.min(ms, tc.duration ? tc.duration - 2000 : ms));
        attachTranscoded(video, tc.url, target / 1000, tc.duration, false, null, tc.v);
        if (playing) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
        return true;
    };
    window.UltimateIptvIsTranscoding = function () { return !!tc; };
    window.UltimateIptvDetach = detach;

    // toetsenbord → afstandsbediening
    function fake(code) {
        var e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'keyCode', { get: function () { return code; } });
        document.dispatchEvent(e);
    }
    document.addEventListener('keydown', function (e) {
        if (e.__fake) return;
        var t = e.target;
        var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        var map = null;
        if (e.key === 'Escape') map = 461;
        else if (e.key === 'Backspace' && !typing) map = 461;
        else if (e.key === ' ' && !typing) map = 10252;
        else if (e.key === 'MediaPlayPause') map = 10252;
        if (map === null) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        fake(map);
    }, true);
})();
