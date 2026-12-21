/**
 * «О программе» (#about-view): версия, лицензия, где код, и на чём основано (GPL-3.0: имя и автор оригинала).
 * Открывается кнопкой в Настройках; OK или RETURN — закрыть (назад в Настройки).
 */
const AboutUI = (() => {
    // broncode (GPL-3.0) staat op de eigen website, niet op GitHub
    const PROJECT_URL = 'ultimateiptvapp.com/source';
    // GPL-3.0: het oorspronkelijke project en de maker blijven hier genoemd (zonder link)
    let container = null;

    function init(el) {
        container = el;
    }

    function open(version) {
        if (!container) return;
        container.innerHTML = '';
        const box = document.createElement('div');
        box.className = 'about-box';
        const add = (tag, cls, text, parent) => {
            const e = document.createElement(tag);
            e.className = cls;
            if (text !== undefined) e.textContent = text;
            (parent || box).appendChild(e);
            return e;
        };

        const left = add('div', 'about-main');
        const logo = add('img', 'about-logo', undefined, left);
        logo.src = 'icon.png';
        add('div', 'about-title', 'Ultimate IPTV', left);
        add('div', 'about-version', I18n.t('about.version', { version: version || '—' }), left);
        add('div', 'about-text', I18n.t('about.text'), left);
        add('div', 'about-label', I18n.t('about.source'), left);
        add('div', 'about-link', PROJECT_URL, left);

        const right = add('div', 'about-support');
        add('div', 'about-support-title', I18n.t('about.support'), right);
        add('div', 'about-support-text', I18n.t('about.supportText'), right);
        add('div', 'about-link', PROJECT_URL, right);

        add('div', 'about-keys', I18n.t('about.keys'));
        container.appendChild(box);
        container.classList.remove('hidden');
    }

    function close() {
        if (container) container.classList.add('hidden');
    }

    function isOpen() {
        return !!container && !container.classList.contains('hidden');
    }

    return { init, open, close, isOpen };
})();

if (typeof module !== 'undefined') module.exports = { AboutUI };
