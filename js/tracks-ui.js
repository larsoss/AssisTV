/**
 * Geluid en ondertitels (ontwerp «B — twee kolommen onderin»): links de geluidssporen van de stream, rechts
 * de ondertitels (js/subtitles.js: uit, sporen in de stream, online gevonden, online zoeken, eerder/later).
 *
 * Openen pauzeert de film/aflevering; sluiten laat hem verder spelen — ook als je iets kiest dat even duurt
 * (online ondertitels zoeken), blijft hij op pauze tot je sluit. Stond hij al op pauze, dan blijft dat zo.
 *
 * Bediening: ▲▼ — in de kolom, ◄► — andere kolom, OK — kiezen, RETURN — sluiten.
 */
const TracksUI = (() => {
    // taalcodes van sporen (ISO 639-1/-2) → naam in de eigen taal; onbekend → de code in hoofdletters
    const LANGS = {
        nl: 'Nederlands', nld: 'Nederlands', dut: 'Nederlands', en: 'English', eng: 'English', de: 'Deutsch', deu: 'Deutsch', ger: 'Deutsch',
        fr: 'Français', fra: 'Français', fre: 'Français', es: 'Español', spa: 'Español', it: 'Italiano', ita: 'Italiano',
        pt: 'Português', por: 'Português', tr: 'Türkçe', tur: 'Türkçe', ru: 'Русский', rus: 'Русский', uk: 'Українська', ukr: 'Українська',
        pl: 'Polski', pol: 'Polski', ar: 'العربية', ara: 'العربية', hi: 'हिन्दी', hin: 'हिन्दी', ja: '日本語', jpn: '日本語', ko: '한국어', kor: '한국어',
        zh: '中文', zho: '中文', chi: '中文', sv: 'Svenska', swe: 'Svenska', da: 'Dansk', dan: 'Dansk', no: 'Norsk', nor: 'Norsk', fi: 'Suomi', fin: 'Suomi'
    };
    const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/></svg>';

    let container = null;
    let open_ = false;
    let col = 1;                 // 0 — geluid, 1 — ondertitels
    let idx = [0, 0];
    let pausedByUs = false;
    let onClose = () => {};

    /** Taalcode («nl», «eng», «pt-BR») → naam; geen taalcode (gewone tekst) → ongewijzigd terug. */
    function langName(code) {
        const raw = String(code || '').trim();
        const c = raw.toLowerCase();
        if (!/^[a-z]{2,3}([-_][a-z0-9]{2,4})?$/.test(c)) return raw;
        return LANGS[c] || LANGS[c.split(/[-_]/)[0]] || raw.toUpperCase();
    }

    function init(el) { container = el; }

    function audioItems() {
        const tracks = Player.getAudioTracks();
        const cur = Player.getCurrentAudioIndex();
        return tracks.map((t, i) => ({
            label: langName(t.language) || I18n.t('tracks.audioN', { n: i + 1 }),
            sub: tracks.length > 1 ? I18n.t('tracks.trackN', { n: i + 1, total: tracks.length }) : '',
            selected: t.index === cur || (cur == null && i === 0),
            action: () => Player.setAudioTrack(t.index)
        }));
    }

    function subItems() {
        return Subtitles.menuItems().map(it => {
            // «Spoor 1: NL» / «Online: NL — naam»: taal groot, de rest klein eronder
            const m = /^(.*?):\s*(.+)$/.exec(it.label);
            let label = it.label, sub = '';
            if (m && m[2].length < 60) {
                const parts = m[2].split(' — ');
                const name = langName(parts[0]);
                if (name !== parts[0].trim() || /^[A-Z]{2,3}$/.test(parts[0].trim())) {
                    label = name;
                    sub = m[1] + (parts[1] ? ' · ' + parts[1] : '');
                }
            }
            return { label, sub, selected: !!it.selected, keepOpen: !!it.keepOpen, action: it.action };
        });
    }

    function columns() { return [audioItems(), subItems()]; }

    function isOpen() { return open_; }

    /** Openen tijdens het kijken: pauzeert. cb — na sluiten (bv. de spelerbalk weer tonen). */
    function open(cb) {
        if (!container) return;
        onClose = cb || (() => {});
        const cols = columns();
        // focus: op het gekozen spoor; de kolom met keuze (ondertitels als er geen geluidskeuze is)
        idx = cols.map(list => Math.max(0, list.findIndex(x => x.selected)));
        col = 1;   // meestal wil je de ondertitels
        pausedByUs = false;
        const st = String(Player.getState());
        if (/PLAYING/i.test(st)) { Player.pause(); pausedByUs = true; }
        open_ = true;
        container.classList.remove('hidden');
        document.body.classList.add('tracks-open');
        render();
    }

    /** Weg zonder verder te spelen (afspelen gestopt, andere aflevering). */
    function dismiss() {
        pausedByUs = false;
        onClose = () => {};
        close();
    }

    function close() {
        if (!open_) return;
        open_ = false;
        container.classList.add('hidden');
        document.body.classList.remove('tracks-open');
        if (pausedByUs) { Player.resume(); pausedByUs = false; }
        const cb = onClose; onClose = () => {};
        cb();
    }

    function item(it, focused) {
        const el = document.createElement('div');
        el.className = 'tracks-item' + (it.selected ? ' selected' : '') + (focused ? ' focused' : '');
        const mark = document.createElement('span');
        mark.className = 'tracks-check';
        if (it.selected) mark.innerHTML = CHECK;
        el.appendChild(mark);
        const txt = document.createElement('div');
        txt.className = 'tracks-text';
        const l = document.createElement('div');
        l.className = 'tracks-label';
        l.textContent = it.label;
        txt.appendChild(l);
        if (it.sub) {
            const s = document.createElement('div');
            s.className = 'tracks-sub';
            s.textContent = it.sub;
            txt.appendChild(s);
        }
        el.appendChild(txt);
        return el;
    }

    function render() {
        if (!container) return;
        const cols = columns();
        container.innerHTML = '';
        const badge = document.createElement('div');
        badge.className = 'tracks-paused';
        badge.innerHTML = PAUSE_ICON + '<span></span>';
        badge.querySelector('span').textContent = I18n.t('tracks.paused');
        if (!pausedByUs && !/PAUSED/i.test(String(Player.getState()))) badge.classList.add('hidden');
        container.appendChild(badge);
        const panel = document.createElement('div');
        panel.className = 'tracks-panel';
        [['tracks.audio', 0], ['tracks.subtitles', 1]].forEach(([title, c]) => {
            const box = document.createElement('div');
            box.className = 'tracks-col' + (col === c ? ' active' : '');
            const h = document.createElement('div');
            h.className = 'tracks-head';
            h.textContent = I18n.t(title);
            box.appendChild(h);
            const list = cols[c];
            if (!list.length) {
                const e = document.createElement('div');
                e.className = 'tracks-empty';
                e.textContent = I18n.t(c === 0 ? 'tracks.noAudio' : 'tracks.noSubs');
                box.appendChild(e);
            }
            // lange lijsten: venster van 6 rond de focus
            const max = 6;
            const from = Math.max(0, Math.min(idx[c] - 2, list.length - max));
            list.slice(from, from + max).forEach((it, k) => {
                const i = from + k;
                const el = item(it, col === c && i === idx[c]);
                el.addEventListener('click', () => { col = c; idx[c] = i; activate(); });
                box.appendChild(el);
            });
            if (list.length > max) {
                const more = document.createElement('div');
                more.className = 'tracks-more';
                more.textContent = (from + 1) + '–' + Math.min(list.length, from + max) + ' / ' + list.length;
                box.appendChild(more);
            }
            panel.appendChild(box);
        });
        container.appendChild(panel);
        const hint = document.createElement('div');
        hint.className = 'tracks-hint';
        hint.textContent = I18n.t('tracks.hint');
        container.appendChild(hint);
    }

    function activate() {
        const list = columns()[col];
        const it = list[idx[col]];
        if (!it) return;
        const r = it.action();
        render();
        if (r && typeof r.then === 'function') r.then(render, render);
    }

    /** key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' */
    function handleKey(key) {
        const cols = columns();
        if (key === 'back') { close(); return; }
        if (key === 'up') idx[col] = Math.max(0, idx[col] - 1);
        else if (key === 'down') idx[col] = Math.min(Math.max(0, cols[col].length - 1), idx[col] + 1);
        else if (key === 'left' || key === 'right') {
            const to = key === 'left' ? 0 : 1;
            if (cols[to].length) col = to;
        } else if (key === 'enter') { activate(); return; }
        render();
    }

    return { init, open, close, dismiss, isOpen, handleKey, render, langName };
})();

if (typeof module !== 'undefined') module.exports = { TracksUI };
