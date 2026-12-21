/**
 * Licentie: 7 dagen proef per tv, daarna eenmalig activeren via de website (ultimateiptvapp.com).
 *
 * - Toestel-ID: op webOS de LG-toestel-ID (LGUDID); anders een willekeurige ID die in localStorage blijft.
 *   De server bewaart alleen een hash. Opnieuw installeren → dezelfde LGUDID → zelfde code en licentie.
 * - POST /api/v1/register → { code, status: trial|active|expired, trialEnds, activateUrl, serverTime }.
 *   Het antwoord wordt bewaard, zodat de app ook zonder internet weet hoe het zit.
 * - Zonder internet: geactiveerd blijft geactiveerd; de proef loopt af op de bewaarde einddatum
 *   (met de klokafwijking van de server meegerekend). Nog nooit contact gehad → app werkt, opnieuw proberen.
 * - Verlopen: LicenseUI toont het betaalscherm met QR-code en controleert elke paar seconden of er betaald is.
 */
const License = (() => {
    const KEY = 'ultimateiptv.licence.v1';
    const ID_KEY = 'ultimateiptv.deviceid';
    const SERVER_KEY = 'ultimateiptv.licence.server';   // alleen voor tests
    const DEFAULT_SERVER = 'https://ultimateiptvapp.com';
    const DAY = 86400000;
    const RECHECK = 6 * 3600000;

    let info = load();
    let listeners = [];
    let timer = null;
    let busy = null;

    function load() {
        try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; }
    }
    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(info)); } catch (e) { /* geen opslag */ }
    }
    function server() {
        try { return localStorage.getItem(SERVER_KEY) || window.ULTIMATEIPTV_LICENSE_URL || DEFAULT_SERVER; } catch (e) { return DEFAULT_SERVER; }
    }
    function platform() {
        if (window.ULTIMATEIPTV_PLATFORM) return window.ULTIMATEIPTV_PLATFORM;      // webos | windows
        try { if (window.tizen && window.webapis && webapis.productinfo) return 'tizen'; } catch (e) { /* geen Tizen */ }
        return 'web';
    }

    function randomId() {
        const a = new Uint8Array(16);
        (window.crypto || window.msCrypto).getRandomValues(a);
        return Array.prototype.map.call(a, (b) => ('0' + b.toString(16)).slice(-2)).join('');
    }
    function localId() {
        let id = null;
        try { id = localStorage.getItem(ID_KEY); } catch (e) { /* leeg */ }
        if (!id) { id = 'app-' + randomId(); try { localStorage.setItem(ID_KEY, id); } catch (e) { /* leeg */ } }
        return id;
    }

    /** Toestel-ID: LG → LGUDID (Luna), Samsung → DUID, Windows → MachineGuid (Electron); anders een eigen ID. */
    function deviceId() {
        return new Promise((resolve) => {
            const p = platform();
            try {
                if (p === 'tizen') { const d = webapis.productinfo.getDuid(); if (d) { resolve('duid-' + d); return; } }
                if (p === 'windows' && window.UltimateIptvDesktop && window.UltimateIptvDesktop.machineId) {
                    Promise.resolve(window.UltimateIptvDesktop.machineId()).then((id) => resolve(id ? 'win-' + id : localId()), () => resolve(localId()));
                    return;
                }
            } catch (e) { /* valt terug op eigen ID */ }
            const api = window.UltimateIptvWebOS;
            if (!api || p !== 'webos') { resolve(localId()); return; }
            let done = false;
            const finish = (v) => { if (!done) { done = true; resolve(v); } };
            setTimeout(() => finish(localId()), 3000);
            api.call('luna://com.webos.service.sm/deviceid/getIDs', { idType: ['LGUDID'] }, (r) => {
                const id = r && r.returnValue !== false && r.idList && r.idList[0] && r.idList[0].idValue;
                finish(id ? 'lgudid-' + id : localId());
            });
        });
    }

    function model() {
        try { return (window.webapis && webapis.productinfo && webapis.productinfo.getRealModel()) || ''; } catch (e) { return ''; }
    }
    function version() {
        try { return tizen.application.getCurrentApplication().appInfo.version || ''; } catch (e) { return ''; }
    }

    function now() { return Date.now() + ((info && info.offset) || 0); }

    const PRICES = { '6m': '3.99', '1y': '5.99', life: '19.99' };

    /** Huidige stand: { status: 'trial'|'active'|'expired'|'unknown', ended: 'trial'|'plan'|null, plan, paidUntil, daysLeft, code, url, prices }. */
    function state() {
        const prices = (info && info.prices) || PRICES;
        if (!info || !info.code) return { status: 'unknown', ended: null, plan: null, daysLeft: 0, code: '', url: server() + '/activate', prices };
        let status = info.status, ended = info.ended || null;
        if (status === 'trial' && now() >= info.trialEnds) { status = 'expired'; ended = 'trial'; }
        if (status === 'active' && info.paidUntil && now() >= info.paidUntil) { status = 'expired'; ended = 'plan'; }
        const daysLeft = status === 'trial' ? Math.max(1, Math.ceil((info.trialEnds - now()) / DAY))
            : status === 'active' && info.paidUntil ? Math.max(1, Math.ceil((info.paidUntil - now()) / DAY)) : 0;
        return { status, ended, plan: info.plan || null, paidUntil: info.paidUntil || null, daysLeft, code: info.code,
            url: info.activateUrl || server() + '/activate?code=' + info.code, prices, checkedAt: info.checkedAt || 0 };
    }

    function emit() {
        const s = state();
        listeners.forEach((fn) => { try { fn(s); } catch (e) { /* listener */ } });
    }

    async function request(path, body) {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const t = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
        try {
            const r = await fetch(server() + path, body ? {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
                signal: ctrl ? ctrl.signal : undefined
            } : { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' });
            if (!r.ok) throw new Error('http_' + r.status);
            return await r.json();
        } finally { if (t) clearTimeout(t); }
    }

    function take(d) {
        if (!d || !d.code) return;
        const before = JSON.stringify(state());
        info = {
            code: d.code, status: d.status, ended: d.ended || null, trialEnds: d.trialEnds,
            plan: d.plan || null, paidUntil: d.paidUntil || null,
            activateUrl: d.activateUrl || (info && info.code === d.code ? info.activateUrl : null),
            prices: d.prices || (info && info.prices) || null,
            offset: d.serverTime ? d.serverTime - Date.now() : (info && info.offset) || 0,
            checkedAt: Date.now()
        };
        save();
        if (JSON.stringify(state()) !== before) emit();
    }

    /** Aanmelden bij de server (of status opvragen). Fouten → bewaarde stand blijft gelden. */
    function refresh() {
        if (busy) return busy;
        busy = (async () => {
            try {
                if (info && info.code && info.status === 'active' && !info.paidUntil) {
                    take(await request('/api/v1/status?code=' + encodeURIComponent(info.code)));
                } else {
                    const id = await deviceId();
                    take(await request('/api/v1/register', { deviceId: id, platform: platform(), model: model(), appVersion: version() }));
                }
                return true;
            } catch (e) {
                return false;
            } finally { busy = null; }
        })();
        return busy;
    }

    /** Alleen de status van de bekende code (snel, voor het betaalscherm). */
    async function poll() {
        if (!info || !info.code) return refresh();
        try { take(await request('/api/v1/status?code=' + encodeURIComponent(info.code))); return true; } catch (e) { return false; }
    }

    function init() {
        refresh().then((ok) => { emit(); if (!ok) setTimeout(refresh, 60000); });
        if (timer) clearInterval(timer);
        // elke minuut: verloopt de proef terwijl de app open is? elke 6 uur: opnieuw bij de server melden
        timer = setInterval(() => {
            const s = state();
            if ((s.status === 'trial' && now() >= info.trialEnds) || (s.status === 'active' && info.paidUntil && now() >= info.paidUntil)) emit();
            if (!info || Date.now() - (info.checkedAt || 0) > RECHECK || s.status === 'unknown') refresh();
        }, 60000);
        emit();
    }

    function onChange(fn) { listeners.push(fn); }

    /** Bedrag in de taal van de app: «€3,99» of «€3.99». */
    function money(v) {
        const n = Number(v || 0);
        const lang = (typeof I18n !== 'undefined' && I18n.language && I18n.language()) || 'en';
        return '€' + (lang === 'en' ? n.toFixed(2) : n.toFixed(2).replace('.', ','));
    }

    return { init, state, refresh, poll, onChange, deviceId, money, server, _reset: () => { info = null; save(); } };
})();

/**
 * Betaalscherm (#license-view): verschijnt als de proef voorbij is en blokkeert de app.
 * QR-code → betaalpagina op de telefoon, met de code van deze tv al ingevuld. Elke 5 s: betaald?
 * RETURN → app sluiten. Na betaling: scherm weg, melding «Bedankt».
 */
const LicenseUI = (() => {
    let container = null, pollTimer = null, statusEl = null, onUnlock = () => {}, onLock = () => {};

    function init(el, opts = {}) {
        container = el;
        onUnlock = opts.onUnlock || onUnlock;
        onLock = opts.onLock || onLock;
        License.onChange(sync);
        // vangt alle toetsen af zolang het scherm open is (vóór de afstandsbediening-afhandeling)
        document.addEventListener('keydown', (e) => {
            if (!isOpen()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            const k = e.keyCode;
            if (k === 461 || k === 10009 || k === 27 || k === 8) {
                try { tizen.application.getCurrentApplication().exit(); } catch (x) { try { window.close(); } catch (y) { /* niets */ } }
            } else if (k === 13) {
                check();
            }
        }, true);
    }

    function render(s) {
        container.innerHTML = '';
        const box = document.createElement('div');
        box.className = 'license-box';
        const left = document.createElement('div');
        left.className = 'license-main';
        const add = (tag, cls, text, parent) => {
            const e = document.createElement(tag);
            e.className = cls;
            if (text !== undefined) e.textContent = text;
            (parent || left).appendChild(e);
            return e;
        };
        const head = add('div', 'license-head');
        head.innerHTML = '<img class="license-logo" src="icon.png" alt=""><span class="menu-brand">Ultimate <b>IPTV</b></span>';
        const p = s.prices || {};
        add('div', 'license-title', I18n.t(s.ended === 'plan' ? 'licence.planEndedTitle' : 'licence.expiredTitle'));
        add('div', 'license-text', I18n.t('licence.expiredText', { p6: License.money(p['6m']), p1y: License.money(p['1y']), plife: License.money(p.life) }));
        const steps = add('ol', 'license-steps');
        ['licence.step1', 'licence.step2', 'licence.step3'].forEach((k) => add('li', '', I18n.t(k), steps));
        const codeRow = add('div', 'license-code-row');
        add('span', 'license-code-label', I18n.t('licence.code'), codeRow);
        add('span', 'license-code', s.code || '—', codeRow);
        add('div', 'license-url', (s.url || '').replace(/^https?:\/\//, '').replace(/\?.*$/, ''));
        statusEl = add('div', 'license-status', I18n.t('licence.waiting'));
        add('div', 'license-keys', I18n.t('licence.keys'));
        box.appendChild(left);

        const qrBox = document.createElement('div');
        qrBox.className = 'license-qr';
        if (typeof qrcode === 'function' && s.url) {
            const qr = qrcode(0, 'M');
            qr.addData(s.url);
            qr.make();
            qrBox.innerHTML = qr.createSvgTag({ cellSize: 10, margin: 2, scalable: true });
        }
        const cap = document.createElement('div');
        cap.className = 'license-qr-cap';
        cap.textContent = I18n.t('licence.scan');
        qrBox.appendChild(cap);
        box.appendChild(qrBox);
        container.appendChild(box);
    }

    async function check() {
        if (statusEl) { statusEl.textContent = I18n.t('licence.checking'); statusEl.className = 'license-status'; }
        const ok = await License.poll();
        if (!isOpen() || !statusEl) return;
        statusEl.textContent = I18n.t(ok ? 'licence.waiting' : 'licence.offline');
        statusEl.className = 'license-status' + (ok ? '' : ' error');
    }

    function open(s) {
        render(s);
        container.classList.remove('hidden');
        document.body.classList.add('license-open');
        clearInterval(pollTimer);
        pollTimer = setInterval(() => { License.poll(); }, 5000);
    }

    function close() {
        clearInterval(pollTimer);
        pollTimer = null;
        container.classList.add('hidden');
        document.body.classList.remove('license-open');
    }

    function sync(s) {
        if (!container) return;
        if (s.status === 'expired') { if (!isOpen()) { onLock(s); open(s); } }
        else if (isOpen()) { close(); if (s.status === 'active') onUnlock(s); }
    }

    function isOpen() { return !!container && !container.classList.contains('hidden'); }

    return { init, isOpen, open, close, sync };
})();

if (typeof module !== 'undefined') module.exports = { License, LicenseUI };
