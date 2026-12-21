/**
 * Windows-app (desktop/, Electron): laadt vóór webos-shim.js. De app zelf is dezelfde als op de tv;
 * hier alleen wat een pc anders doet dan een tv:
 *   - HLS (.m3u8) via hls.js en MPEG-TS (live .ts) via mpegts.js — Chromium speelt die niet zelf af;
 *     mp4/mkv/webm gaan direct naar <video>.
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

    window.UltimateIptvAttach = function (video, url, onFail) {
        detach(video);
        var k = kind(url);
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
            ts.attachMediaElement(video);
            ts.load();
            return;
        }
        video.src = url;
        video.load();
    };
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
