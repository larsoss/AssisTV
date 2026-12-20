/**
 * "Set up with phone" (#phone-setup-view, LG webOS only): QR code of a local page served by the app's
 * webOS service (tools/webos/service). The phone fills in the own playlist; the TV saves it and reloads.
 * The page lives only while this screen is open. OK or RETURN closes it.
 *
 * open(prefill, onConfig): prefill {type, name, url, user, epg, hasPass} — the current own playlist
 * (the password itself is never sent to the phone); onConfig(config) for every form the phone sends.
 */
const PhoneSetupUI = (() => {
    const SERVICE = 'luna://io.github.larsoss.ultimateiptv.service/';
    let container = null;
    let sub = null;
    let onConfig = () => {};

    /** Only in the webOS build, which brings the service along. */
    const available = () => typeof window !== 'undefined' && window.ULTIMATEIPTV_PLATFORM === 'webos' &&
        !!window.UltimateIptvWebOS && typeof qrcode === 'function';

    function init(el) { container = el; }

    function el(tag, cls, text, parent) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        if (parent) parent.appendChild(e);
        return e;
    }

    function labels() {
        const keys = ['title', 'intro', 'type', 'm3u', 'xtream', 'name', 'url', 'server', 'user', 'pass',
            'passKeep', 'epg', 'groups', 'save', 'saved', 'missing', 'subs', 'subLang', 'osKey', 'osUser', 'osPass', 'osHelp'];
        const out = {};
        keys.forEach(k => { out[k] = I18n.t('phone.page.' + k); });
        return out;
    }

    let statusEl = null;
    let qrEl = null;
    let urlEl = null;

    function render() {
        container.innerHTML = '';
        const box = el('div', 'phone-setup-box', undefined, container);
        const text = el('div', 'phone-setup-text', undefined, box);
        el('div', 'phone-setup-title', I18n.t('phone.title'), text);
        el('div', 'phone-setup-steps', I18n.t('phone.steps'), text);
        urlEl = el('div', 'phone-setup-url', '', text);
        statusEl = el('div', 'phone-setup-status', I18n.t('phone.starting'), text);
        el('div', 'phone-setup-keys', I18n.t('phone.keys'), text);
        qrEl = el('div', 'phone-setup-qr', undefined, box);
    }

    function showUrl(url) {
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        qrEl.innerHTML = qr.createSvgTag({ cellSize: 10, margin: 2, scalable: true });
        urlEl.textContent = url.replace(/\/s\/.*$/, '/…');
        statusEl.textContent = I18n.t('phone.waiting');
        statusEl.className = 'phone-setup-status';
    }

    function status(text, error) {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.className = 'phone-setup-status' + (error ? ' error' : ' ok');
    }

    function open(prefill, cb) {
        if (!container || !available()) return false;
        onConfig = cb || onConfig;
        render();
        container.classList.remove('hidden');
        if (sub) sub.cancel();
        sub = window.UltimateIptvWebOS.call(SERVICE + 'start', { subscribe: true, labels: labels(), prefill: prefill || {} }, r => {
            if (!isOpen()) return;
            if (r.returnValue === false) { status(I18n.t('phone.failed', { error: r.errorText || '?' }), true); return; }
            if (r.url) showUrl(r.url);
            if (r.config) { status(I18n.t('phone.received'), false); onConfig(r.config); }
            if (r.stopped) status(I18n.t('phone.expired'), true);
        }, true);
        return true;
    }

    function close() {
        if (sub) { sub.cancel(); sub = null; }
        if (window.UltimateIptvWebOS) window.UltimateIptvWebOS.call(SERVICE + 'stop', {}, null);
        if (container) container.classList.add('hidden');
    }

    function isOpen() { return !!container && !container.classList.contains('hidden'); }

    return { init, open, close, isOpen, available };
})();

if (typeof module !== 'undefined') module.exports = { PhoneSetupUI };
