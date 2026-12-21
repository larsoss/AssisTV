/**
 * Hoofdmenu (#main-menu): drie grote tegels — Films, Series, Live TV — en daaronder knoppen
 * «Afspeellijsten» (alleen als er iets te kiezen is) en «Instellingen». Het is het beginscherm van de app
 * (instelling «Bij opstarten») en het scherm waar RETURN op de groepenbalk van de zenders en op de
 * hoofdpagina van films/series naartoe gaat. Afspelen staat stil zolang het open is (dat doet app.js).
 *
 * Navigatie: ◄► — tegel/knop ernaast, ▼ — van de tegels naar de knoppen, ▲ — terug, OK — openen.
 * RETURN — dialoog «App sluiten?» (app.js).
 *
 * state (setState): { live: {sub, enabled}, movies: {sub, enabled}, series: {sub, enabled}, playlists: bool }.
 * Uitgeschakelde tegels (geen bron met films/series) blijven zichtbaar maar grijs en worden overgeslagen.
 */
const MainMenuUI = (() => {
    const TILES = ['movies', 'series', 'live'];
    const LIVE = TILES.indexOf('live');   // altijd bruikbaar: terugval als films/series er niet zijn

    // Eenvoudige lijn-iconen (wit), 96×96 — geen afbeeldingen nodig in het pakket
    const ICONS = {
        live: '<svg viewBox="0 0 96 96" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="10" y="26" width="76" height="50" rx="8"/><path d="M34 86h28M38 10l10 14 10-14"/>' +
            '<circle cx="72" cy="38" r="4" fill="#fff" stroke="none"/></svg>',
        movies: '<svg viewBox="0 0 96 96" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="12" y="38" width="72" height="46" rx="6"/><path d="M12 38l66-18 4 14M30 34l8-14M52 28l8-14"/>' +
            '<path d="M42 52v20l16-10z" fill="#fff"/></svg>',
        series: '<svg viewBox="0 0 96 96" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="22" y="12" width="62" height="42" rx="6" opacity="0.55"/><rect x="12" y="30" width="62" height="46" rx="6"/>' +
            '<path d="M36 44v18l14-9z" fill="#fff"/><path d="M24 86h38"/></svg>'
    };

    let container = null;
    let tileEls = {};
    let buttonsEl = null;
    let playlistsBtn = null;
    let settingsBtn = null;
    let trialEl = null;
    let onPick = () => {};
    let state = { live: { enabled: true }, movies: { enabled: false }, series: { enabled: false }, playlists: false };
    let zone = 'tiles';      // 'tiles' | 'buttons'
    let tileIdx = 0;
    let btnIdx = 0;

    function init(el, opts = {}) {
        container = el;
        onPick = opts.onPick || onPick;
        container.innerHTML = '';

        const inner = document.createElement('div');
        inner.className = 'menu-inner';

        // logo en woordmerk in de stijl van het app-icoon (icon.png zit in het pakket)
        const head = document.createElement('div');
        head.className = 'menu-head';
        head.innerHTML = '<img class="menu-logo" src="icon.png" alt=""><span class="menu-brand">Ultimate <b>IPTV</b></span>';
        trialEl = document.createElement('div');
        trialEl.className = 'menu-trial hidden';
        head.appendChild(trialEl);
        inner.appendChild(head);

        const row = document.createElement('div');
        row.className = 'menu-tiles';
        TILES.forEach((id, i) => {
            const tile = document.createElement('div');
            tile.className = 'menu-tile menu-' + id;
            tile.innerHTML = '<div class="menu-icon">' + ICONS[id] + '</div>' +
                '<div class="menu-label"></div><div class="menu-sub"></div>';
            tile.querySelector('.menu-label').textContent = I18n.t('menu.' + id);
            tile.addEventListener('click', () => { zone = 'tiles'; tileIdx = i; activate(); });
            row.appendChild(tile);
            tileEls[id] = tile;
        });
        inner.appendChild(row);

        buttonsEl = document.createElement('div');
        buttonsEl.className = 'menu-buttons';
        playlistsBtn = document.createElement('div');
        playlistsBtn.className = 'menu-button';
        playlistsBtn.textContent = '☰  ' + I18n.t('playlists.title');
        playlistsBtn.addEventListener('click', () => onPick('playlists'));
        settingsBtn = document.createElement('div');
        settingsBtn.className = 'menu-button';
        settingsBtn.textContent = '⚙  ' + I18n.t('home.settings');
        settingsBtn.addEventListener('click', () => onPick('settings'));
        buttonsEl.appendChild(playlistsBtn);
        buttonsEl.appendChild(settingsBtn);
        inner.appendChild(buttonsEl);

        const hint = document.createElement('div');
        hint.className = 'menu-hint';
        hint.textContent = I18n.t('menu.hint');
        inner.appendChild(hint);

        container.appendChild(inner);
    }

    function buttons() {
        return (state.playlists ? ['playlists'] : []).concat(['settings']);
    }

    function enabled(id) { return !!(state[id] && state[id].enabled); }

    /** Eerste bruikbare tegel vanaf idx in richting dir (Live TV is altijd bruikbaar); -1 als er in die richting geen is. */
    function nextEnabled(idx, dir) {
        for (let i = idx; i >= 0 && i < TILES.length; i += dir) if (enabled(TILES[i])) return i;
        return -1;
    }

    /** Bruikbare tegel het dichtst bij idx: eerst naar rechts, dan naar links, anders Live TV. */
    function firstEnabled(idx) {
        const r = nextEnabled(idx, 1);
        if (r >= 0) return r;
        const l = nextEnabled(idx, -1);
        return l >= 0 ? l : LIVE;
    }

    function render() {
        if (!container) return;
        TILES.forEach((id, i) => {
            const el = tileEls[id];
            const s = state[id] || {};
            el.classList.toggle('disabled', !s.enabled);
            el.classList.toggle('focused', zone === 'tiles' && i === tileIdx);
            el.querySelector('.menu-sub').textContent = s.sub || '';
        });
        const list = buttons();
        if (btnIdx >= list.length) btnIdx = list.length - 1;
        playlistsBtn.classList.toggle('hidden', !state.playlists);
        playlistsBtn.classList.toggle('focused', zone === 'buttons' && list[btnIdx] === 'playlists');
        settingsBtn.classList.toggle('focused', zone === 'buttons' && list[btnIdx] === 'settings');
    }

    /** Licentie (js/license.js): tijdens de proef een duidelijke regel bovenaan, anders niets. */
    function setLicence(l) {
        if (!trialEl) return;
        const ending = l && l.status === 'active' && l.paidUntil && l.daysLeft <= 14;
        const show = l && (l.status === 'trial' || ending);
        trialEl.classList.toggle('hidden', !show);
        if (!show) return;
        trialEl.innerHTML = '';
        const a = document.createElement('span');
        a.className = 'menu-trial-days';
        a.textContent = ending ? I18n.t('licence.planEnding', { n: l.daysLeft })
            : l.daysLeft <= 1 ? I18n.t('licence.trialLast') : I18n.t('licence.trialDays', { n: l.daysLeft });
        const b = document.createElement('span');
        b.className = 'menu-trial-how';
        b.textContent = I18n.t('licence.trialHow', { from: License.money((l.prices || {})['6m'] || '3.99'), code: l.code });
        trialEl.appendChild(a);
        trialEl.appendChild(b);
    }

    function setState(s) {
        state = Object.assign({}, state, s);
        if (!enabled(TILES[tileIdx])) tileIdx = firstEnabled(tileIdx);
        render();
    }

    /** focus: 'live' | 'movies' | 'series' — op welke tegel het menu opent (waar je vandaan kwam). */
    function open(focus) {
        if (!container) return;
        container.classList.remove('hidden');
        document.body.classList.add('menu-open');
        zone = 'tiles';
        const i = TILES.indexOf(focus);
        if (i >= 0 && enabled(TILES[i])) tileIdx = i;
        else if (!enabled(TILES[tileIdx])) tileIdx = firstEnabled(0);
        render();
    }

    function close() {
        if (!container) return;
        container.classList.add('hidden');
        document.body.classList.remove('menu-open');
    }

    function isOpen() { return !!container && !container.classList.contains('hidden'); }

    function moveHorizontal(delta) {
        if (zone === 'tiles') {
            const i = nextEnabled(tileIdx + delta, delta);
            if (i >= 0) tileIdx = i;
        } else {
            btnIdx = Math.max(0, Math.min(btnIdx + delta, buttons().length - 1));
        }
        render();
    }

    function moveVertical(delta) {
        if (delta > 0 && zone === 'tiles') {
            zone = 'buttons';
            // knop onder de tegel: links → afspeellijsten, rechts → instellingen
            btnIdx = tileIdx === TILES.length - 1 ? buttons().length - 1 : 0;
        } else if (delta < 0 && zone === 'buttons') {
            zone = 'tiles';
        }
        render();
    }

    function activate() {
        if (zone === 'tiles') { if (enabled(TILES[tileIdx])) onPick(TILES[tileIdx]); }
        else onPick(buttons()[btnIdx]);
    }

    function getFocus() { return zone === 'tiles' ? TILES[tileIdx] : buttons()[btnIdx]; }

    return { init, setLicence, setState, open, close, isOpen, moveHorizontal, moveVertical, activate, getFocus };
})();

if (typeof module !== 'undefined') module.exports = { MainMenuUI };
