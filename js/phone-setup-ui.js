/**
 * "Set up with phone" (#phone-setup-view, LG webOS only): QR code of a local page served by the app's
 * webOS service (tools/webos/service). The phone fills in the own playlist; the TV saves it and reloads.
 * The page lives only while this screen is open. OK or RETURN closes it.
 *
 * open(prefill, onConfig, settings): prefill {type, name, url, user, epg, hasPass} — the current own playlist
 * (the password itself is never sent to the phone); onConfig(config) for every form the phone sends;
 * settings — SettingsUI.phoneFields() for the phone's «All settings» page.
 *
 * After the playlist arrives the QR screen goes away (hide()), but the page stays reachable: the phone
 * continues to «All settings». The page ends with its time limit (10 min after the last use), when the
 * QR screen is opened again, or with close().
 */
const PhoneSetupUI = (() => {
    const SERVICE = 'luna://com.ultimateiptvapp.player.service/';
    let container = null;
    let sub = null;
    let onConfig = () => {};

    /** LG: eigen pagina op de tv (lokaal netwerk, niets via internet). */
    const local = () => typeof window !== 'undefined' && window.ULTIMATEIPTV_PLATFORM === 'webos' &&
        !!window.UltimateIptvWebOS && typeof qrcode === 'function';
    /** Samsung, Windows, …: pagina op ultimateiptvapp.com/s/… (de tv haalt de gegevens daar op). */
    const web = () => typeof qrcode === 'function' && typeof fetch === 'function' && typeof License !== 'undefined';
    const available = () => local() || web();
    let relay = null;   // {id, secret, timer}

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
            'passKeep', 'epg', 'groups', 'save', 'saved', 'missing', 'subs', 'subLang', 'osKey', 'osUser', 'osPass', 'osHelp',
            'saved2', 'moreLink', 'backLink', 'more', 'moreIntro', 'moreSave', 'moreSaved', 'langRestart'];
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
        el('div', 'phone-setup-steps', I18n.t(local() ? 'phone.steps' : 'phone.stepsWeb'), text);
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
        urlEl.textContent = url.replace(/^https?:\/\//, '').replace(/\/s\/.*$/, '/…');
        statusEl.textContent = I18n.t('phone.waiting');
        statusEl.className = 'phone-setup-status';
    }

    function status(text, error) {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.className = 'phone-setup-status' + (error ? ' error' : ' ok');
    }

    function stopRelay(tell) {
        if (!relay) return;
        clearInterval(relay.timer);
        if (tell) fetch(License.server() + '/api/v1/setup/' + relay.id + '?k=' + relay.secret, { method: 'DELETE' }).catch(() => {});
        relay = null;
    }

    function openWeb(prefill, settings) {
        stopRelay(true);
        fetch(License.server() + '/api/v1/setup', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ labels: labels(), prefill: prefill || {}, settings: settings || [] }) })
            .then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
            .then(d => {
                const mine = { id: d.id, secret: d.secret, timer: null };
                relay = mine;
                if (isOpen()) showUrl(d.url);
                mine.timer = setInterval(() => {
                    fetch(License.server() + '/api/v1/setup/' + mine.id + '?k=' + mine.secret, { cache: 'no-store' })
                        .then(r => {
                            if (r.status === 410) { if (relay === mine) { stopRelay(false); status(I18n.t('phone.expired'), true); } return null; }
                            return r.ok ? r.json() : null;
                        })
                        .then(res => {
                            if (!res || relay !== mine) return;
                            (res.items || []).forEach(cfg => {
                                if (isOpen() && !cfg.settings) status(I18n.t('phone.received'), false);
                                onConfig(cfg);
                            });
                        })
                        .catch(() => { /* geen internet: volgende keer opnieuw */ });
                }, 3000);
            })
            .catch(e => status(I18n.t('phone.failed', { error: e.message || '?' }), true));
    }

    function open(prefill, cb, settings) {
        if (!container || !available()) return false;
        onConfig = cb || onConfig;
        render();
        container.classList.remove('hidden');
        if (!local()) { openWeb(prefill, settings); return true; }
        if (sub) sub.cancel();
        const mine = window.UltimateIptvWebOS.call(SERVICE + 'start', { subscribe: true, labels: labels(), prefill: prefill || {},
            settings: settings || [] }, r => {
            if (sub !== mine) return;
            if (r.stopped) { sub = null; status(I18n.t('phone.expired'), true); return; }
            if (r.config) {
                if (isOpen() && !r.config.settings) status(I18n.t('phone.received'), false);
                onConfig(r.config);
                return;
            }
            if (!isOpen()) return;
            if (r.returnValue === false) { status(I18n.t('phone.failed', { error: r.errorText || '?' }), true); return; }
            if (r.url) showUrl(r.url);
        }, true);
        sub = mine;
        return true;
    }

    /** QR-scherm weg, de pagina op de telefoon blijft werken (verder naar «Alle instellingen»). */
    function hide() {
        if (container) container.classList.add('hidden');
    }

    /** Pagina op de telefoon nog actief? */
    function active() { return !!sub || !!relay; }

    function close() {
        stopRelay(true);
        if (sub) { sub.cancel(); sub = null; }
        if (local()) window.UltimateIptvWebOS.call(SERVICE + 'stop', {}, null);
        if (container) container.classList.add('hidden');
    }

    function isOpen() { return !!container && !container.classList.contains('hidden'); }

    return { init, open, close, hide, isOpen, active, available };
})();

if (typeof module !== 'undefined') module.exports = { PhoneSetupUI };
