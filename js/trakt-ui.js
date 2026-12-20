/**
 * «Koppelen met Trakt» (#trakt-view), opened from Settings: big code + QR of trakt.tv/activate.
 * Linked already: shows the account; OK unlinks. RETURN closes. The work is done by js/trakt.js (TraktSync).
 */
const TraktUI = (() => {
    let container = null;
    let statusEl = null;
    let codeEl = null;
    let qrEl = null;
    let stepsEl = null;
    let keysEl = null;
    let mode = 'idle';      // 'login' | 'linked'

    function el(tag, cls, text, parent) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        if (parent) parent.appendChild(e);
        return e;
    }

    function init(node) {
        container = node;
        TraktSync.onChange(st => { if (isOpen()) update(st); });
    }

    function render() {
        container.innerHTML = '';
        const box = el('div', 'trakt-box', undefined, container);
        const text = el('div', 'trakt-text', undefined, box);
        el('div', 'trakt-title', I18n.t('trakt.title'), text);
        el('div', 'trakt-about', I18n.t('trakt.about'), text);
        stepsEl = el('div', 'trakt-steps', '', text);
        codeEl = el('div', 'trakt-code', '', text);
        statusEl = el('div', 'trakt-status', '', text);
        keysEl = el('div', 'trakt-keys', I18n.t('trakt.keys'), text);
        qrEl = el('div', 'trakt-qr', undefined, box);
    }

    function setStatus(text, kind) {
        statusEl.textContent = text;
        statusEl.className = 'trakt-status' + (kind ? ' ' + kind : '');
    }

    function showLinked(st) {
        mode = 'linked';
        stepsEl.textContent = '';
        codeEl.textContent = '';
        qrEl.innerHTML = '';
        setStatus(I18n.t('trakt.linked', { user: st.user || 'Trakt' }), 'ok');
        keysEl.textContent = I18n.t('trakt.keysLinked');
    }

    function update(st) {
        if (st.linked) return showLinked(st);
        if (mode !== 'login') return;
        if (st.error === 'expired') setStatus(I18n.t('trakt.expired'), 'error');
        else if (st.error === 'denied') setStatus(I18n.t('trakt.denied'), 'error');
        else if (st.error) setStatus(I18n.t('trakt.failed', { error: st.error }), 'error');
    }

    async function open() {
        if (!container) return;
        render();
        container.classList.remove('hidden');
        const st = TraktSync.status();
        if (st.linked) return showLinked(st);
        if (!st.enabled) { setStatus(I18n.t('trakt.noClient'), 'error'); return; }
        mode = 'login';
        setStatus(I18n.t('trakt.starting'));
        try {
            const r = await TraktSync.startLogin();
            if (!isOpen()) { TraktSync.cancelLogin(); return; }
            const url = r.verification_url || 'https://trakt.tv/activate';
            stepsEl.textContent = I18n.t('trakt.steps', { url: url.replace(/^https?:\/\//, '') });
            codeEl.textContent = r.user_code;
            if (typeof qrcode === 'function') {
                const qr = qrcode(0, 'M');
                qr.addData(url);
                qr.make();
                qrEl.innerHTML = qr.createSvgTag({ cellSize: 10, margin: 2, scalable: true });
            }
            setStatus(I18n.t('trakt.waiting'));
        } catch (e) {
            setStatus(I18n.t('trakt.failed', { error: e.message || String(e) }), 'error');
        }
    }

    function close() {
        if (mode === 'login' && !TraktSync.linked()) TraktSync.cancelLogin();
        mode = 'idle';
        if (container) container.classList.add('hidden');
    }

    function isOpen() { return !!container && !container.classList.contains('hidden'); }

    /** OK: unlink when linked (then the screen shows "not linked" and closes); RETURN: close. */
    function handleKey(name) {
        if (name === 'onBack') return close();
        if (name === 'onEnter' && mode === 'linked') {
            TraktSync.unlink();
            close();
            return 'unlinked';
        }
    }

    return { init, open, close, isOpen, handleKey };
})();

if (typeof module !== 'undefined') module.exports = { TraktUI };
