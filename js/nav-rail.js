/**
 * Navigatiebalk links (#nav-rail): logo bovenaan en dan Films · Series · Live TV · Zoeken, onderaan
 * Instellingen. Zelfde balk op elk scherm (films, series, zenderoverzicht), zodat de app er op elke tv
 * hetzelfde uitziet en je altijd weet waar je bent.
 *
 * Zichtbaar zolang films/series (body.vod-open) of het zenderoverzicht (body.home-open) open is; de app
 * hoeft dat niet bij te houden. Het actieve onderdeel zet app.js met setActive().
 *
 * Bediening: vanaf de linkerrand van een scherm brengt ◄ de focus naar de balk (focus()). Daar:
 * ▲▼ — onderdeel, OK — openen (opts.onPick(id)), ► of RETURN — terug naar het scherm.
 */
const NavRail = (() => {
    const ITEMS = [
        { id: 'movies', label: 'menu.movies' },
        { id: 'series', label: 'menu.series' },
        { id: 'live', label: 'menu.live' },
        { id: 'search', label: 'vod.search' },
        { id: 'settings', label: 'home.settings', bottom: true }
    ];
    // lijn-iconen (stroke), dezelfde als in het ontwerp — geen afbeeldingen nodig
    const ICONS = {
        movies: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 8l15-4 1 3"/><path d="M10 11.5v5l4-2.5z" fill="currentColor"/>',
        series: '<rect x="6" y="3" width="15" height="11" rx="2" opacity=".5"/><rect x="3" y="7" width="15" height="11" rx="2"/><path d="M9 10v5l4-2.5z" fill="currentColor"/>',
        live: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 3l4 4 4-4"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
        settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'
    };

    let container = null;
    let itemEls = {};
    let onPick = () => {};
    let getActive = null;
    let active = null;
    let focused = false;
    let focusIdx = 0;

    function svg(id) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
            ICONS[id] + '</svg>';
    }

    function init(el, opts = {}) {
        container = el;
        onPick = opts.onPick || onPick;
        getActive = opts.getActive || null;
        container.innerHTML = '';
        const logo = document.createElement('img');
        logo.className = 'rail-logo';
        logo.src = 'icon.png';
        logo.alt = '';
        container.appendChild(logo);
        itemEls = {};
        ITEMS.forEach((it, i) => {
            if (it.bottom) {
                const spacer = document.createElement('div');
                spacer.className = 'rail-spacer';
                container.appendChild(spacer);
            }
            const b = document.createElement('div');
            b.className = 'rail-item rail-' + it.id;
            b.innerHTML = svg(it.id) + '<span></span>';
            b.addEventListener('click', () => { focusIdx = i; onPick(it.id); });
            container.appendChild(b);
            itemEls[it.id] = b;
        });
        relabel();
        // zichtbaar met films/series en het zenderoverzicht — volgt de body-klassen die die schermen zetten
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
        sync();
    }

    function relabel() {
        ITEMS.forEach(it => { itemEls[it.id].querySelector('span').textContent = I18n.t(it.label); });
    }

    function isVisible() {
        const c = document.body.classList;
        return c.contains('vod-open') || c.contains('home-open');
    }

    function sync() {
        if (!container) return;
        const show = isVisible();
        container.classList.toggle('hidden', !show);
        document.body.classList.toggle('rail-open', show);
        if (!show && focused) blur();
        if (show) refresh();
    }

    /** Actieve onderdeel opnieuw bepalen (na wisselen tussen films en series). */
    function refresh() {
        if (getActive) active = getActive();
        if (container) render();
    }

    function setActive(id) {
        active = id;
        render();
    }

    function render() {
        ITEMS.forEach((it, i) => {
            const el = itemEls[it.id];
            el.classList.toggle('active', it.id === active);
            el.classList.toggle('focused', focused && i === focusIdx);
        });
        container.classList.toggle('has-focus', focused);
        document.body.classList.toggle('rail-focus', focused);
    }

    /** Focus naar de balk — op het actieve onderdeel. */
    function focus() {
        if (!isVisible()) return false;
        focused = true;
        const i = ITEMS.findIndex(it => it.id === active);
        focusIdx = i >= 0 ? i : 0;
        render();
        return true;
    }

    function blur() {
        focused = false;
        render();
    }

    function isFocused() { return focused && isVisible(); }

    /** key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' */
    function handleKey(key) {
        if (key === 'up') focusIdx = Math.max(0, focusIdx - 1);
        else if (key === 'down') focusIdx = Math.min(ITEMS.length - 1, focusIdx + 1);
        else if (key === 'right' || key === 'back') { blur(); return; }
        else if (key === 'enter') {
            const id = ITEMS[focusIdx].id;
            blur();
            onPick(id);
            return;
        }
        render();
    }

    return { init, setActive, refresh, focus, blur, isFocused, isVisible, handleKey, relabel, items: () => ITEMS.map(i => i.id) };
})();

if (typeof module !== 'undefined') module.exports = { NavRail };
