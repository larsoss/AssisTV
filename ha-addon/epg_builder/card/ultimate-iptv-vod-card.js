/**
 * custom:ultimate-iptv-vod-card — films en series als een streamingdienst: uitgelichte titel, rijen per categorie,
 * zoeken, details met afleveringen per seizoen en "Afspelen op tv".
 *
 *   type: custom:ultimate-iptv-vod-card
 *   tv_id: 65up77006l_cv9i      # op welke tv afspelen (Ultimate IPTV-pagina) — nodig om af te spelen
 *   title: Films & series       # optioneel
 *   src: xtream                 # optioneel: bron (type), standaard de eerste
 *   max_rows: 30                # optioneel: hoeveel categorierijen
 *   hero: true                  # optioneel: grote uitgelichte titel bovenaan
 *
 * Praat met de add-on zoals custom:tizen-iptv-card (zelfde bundel): vragen via notify.iptv_karta (iedere
 * HA-gebruiker), antwoorden via sensor.iptv_karta_otvet (subscribe_entities):
 *   iptv/vod/browse {src?}            → {rows: [{title, request}]}
 *   iptv/vod/browse {src?, request}   → {items, next}
 *   iptv/vod/search {query, src?}     → {results}
 *   iptv/vod/details {id}             → {item: {…, episodes}}
 *   iptv/request {action: vod_play, tv, id, episode_fid?} — de add-on zet de tv zo nodig aan en start de app.
 * Eén antwoordsensor: hooguit twee vragen tegelijk onderweg.
 */
(() => {
    const ANSWER_ENTITY = 'sensor.iptv_karta_otvet';
    const ASK_ENTITY = 'notify.iptv_karta';
    const TEXTS = {
        nl: {
            title: 'Films & series', search: 'Zoek een film of serie…', play: 'Afspelen op tv', info: 'Meer info',
            audio: 'Audio', subs: 'Ondertitels', origDesc: 'Originele beschrijving',
            fromStart: 'Vanaf het begin', episodes: 'Afleveringen', season: 'Seizoen {n}', loading: 'Laden…',
            noTv: 'Kies in de kaartinstellingen een tv (tv_id) om af te spelen.', sending: 'Naar de tv…',
            starting: 'Tv wordt aangezet…', playing: 'Speelt nu op de tv: {title}', failed: 'Mislukt: {error}',
            noResults: 'Niets gevonden voor “{q}”.', empty: 'Geen films of series gevonden.', series: 'Serie',
            movie: 'Film', noAddon: 'De Ultimate IPTV-add-on antwoordt niet ({error}).', more: 'Meer', close: 'Sluiten',
            min: '{n} min', hours: '{h} u {m} min', results: 'Zoekresultaten', retry: 'Opnieuw',
            now: 'Nu op tv', subs: 'Ondertitels', myList: 'Mijn lijst', favAdd: 'Mijn lijst', favOn: 'In mijn lijst',
            favAdded: '{title} staat in je lijst', favRemoved: '{title} is uit je lijst gehaald',
            tvOff: 'De tv staat uit — wordt aangezet…', tvNoPower: 'De tv staat uit en gaat niet aan. Zet hem aan en probeer het opnieuw.',
            tvNoPlayer: 'De tv is aan, maar Ultimate IPTV start niet. Open de app op de tv en probeer het opnieuw.'
        },
        de: {
            title: 'Filme & Serien', search: 'Film oder Serie suchen…', play: 'Auf dem TV abspielen', info: 'Mehr Infos',
            audio: 'Audio', subs: 'Untertitel', origDesc: 'Originalbeschreibung',
            fromStart: 'Von Anfang an', episodes: 'Folgen', season: 'Staffel {n}', loading: 'Wird geladen…',
            noTv: 'Wähle in den Karteneinstellungen einen Fernseher (tv_id) zum Abspielen.', sending: 'Wird an den TV gesendet…',
            starting: 'Fernseher wird eingeschaltet…', playing: 'Läuft jetzt auf dem TV: {title}', failed: 'Fehlgeschlagen: {error}',
            noResults: 'Nichts gefunden für „{q}“.', empty: 'Keine Filme oder Serien gefunden.', series: 'Serie',
            movie: 'Film', noAddon: 'Das Ultimate-IPTV-Add-on antwortet nicht ({error}).', more: 'Mehr', close: 'Schließen',
            min: '{n} Min.', hours: '{h} Std. {m} Min.', results: 'Suchergebnisse', retry: 'Erneut versuchen',
            now: 'Jetzt im TV', myList: 'Meine Liste', favAdd: 'Meine Liste', favOn: 'In meiner Liste',
            favAdded: '{title} ist in deiner Liste', favRemoved: '{title} wurde aus deiner Liste entfernt',
            tvOff: 'Der Fernseher ist aus — wird eingeschaltet…', tvNoPower: 'Der Fernseher ist aus und geht nicht an. Schalte ihn ein und versuche es erneut.',
            tvNoPlayer: 'Der Fernseher ist an, aber Ultimate IPTV startet nicht. Öffne die App auf dem TV und versuche es erneut.'
        },
        fr: {
            title: 'Films & séries', search: 'Chercher un film ou une série…', play: 'Lire sur la TV', info: 'Plus d’infos',
            audio: 'Audio', subs: 'Sous-titres', origDesc: 'Description originale',
            fromStart: 'Depuis le début', episodes: 'Épisodes', season: 'Saison {n}', loading: 'Chargement…',
            noTv: 'Choisissez un téléviseur (tv_id) dans les réglages de la carte pour lire.', sending: 'Envoi au téléviseur…',
            starting: 'Allumage du téléviseur…', playing: 'En cours sur la TV : {title}', failed: 'Échec : {error}',
            noResults: 'Rien trouvé pour « {q} ».', empty: 'Aucun film ni série trouvé.', series: 'Série',
            movie: 'Film', noAddon: 'Le module Ultimate IPTV ne répond pas ({error}).', more: 'Plus', close: 'Fermer',
            min: '{n} min', hours: '{h} h {m} min', results: 'Résultats de recherche', retry: 'Réessayer',
            now: 'En cours sur la TV', myList: 'Ma liste', favAdd: 'Ma liste', favOn: 'Dans ma liste',
            favAdded: '{title} est dans votre liste', favRemoved: '{title} a été retiré de votre liste',
            tvOff: 'Le téléviseur est éteint — allumage…', tvNoPower: 'Le téléviseur est éteint et ne s’allume pas. Allumez-le et réessayez.',
            tvNoPlayer: 'Le téléviseur est allumé, mais Ultimate IPTV ne démarre pas. Ouvrez l’application sur la TV et réessayez.'
        },
        es: {
            title: 'Películas y series', search: 'Busca una película o serie…', play: 'Reproducir en la TV', info: 'Más información',
            audio: 'Audio', subs: 'Subtítulos', origDesc: 'Descripción original',
            fromStart: 'Desde el principio', episodes: 'Episodios', season: 'Temporada {n}', loading: 'Cargando…',
            noTv: 'Elige un televisor (tv_id) en los ajustes de la tarjeta para reproducir.', sending: 'Enviando al televisor…',
            starting: 'Encendiendo el televisor…', playing: 'Ahora en la TV: {title}', failed: 'Error: {error}',
            noResults: 'No se encontró nada para «{q}».', empty: 'No se encontraron películas ni series.', series: 'Serie',
            movie: 'Película', noAddon: 'El complemento Ultimate IPTV no responde ({error}).', more: 'Más', close: 'Cerrar',
            min: '{n} min', hours: '{h} h {m} min', results: 'Resultados de búsqueda', retry: 'Reintentar',
            now: 'Ahora en la TV', myList: 'Mi lista', favAdd: 'Mi lista', favOn: 'En mi lista',
            favAdded: '{title} está en tu lista', favRemoved: '{title} se quitó de tu lista',
            tvOff: 'El televisor está apagado — encendiéndolo…', tvNoPower: 'El televisor está apagado y no se enciende. Enciéndelo y vuelve a intentarlo.',
            tvNoPlayer: 'El televisor está encendido, pero Ultimate IPTV no arranca. Abre la app en la TV y vuelve a intentarlo.'
        },
        en: {
            title: 'Movies & series', search: 'Search a movie or series…', play: 'Play on TV', info: 'More info',
            audio: 'Audio', subs: 'Subtitles', origDesc: 'Original description',
            fromStart: 'From the start', episodes: 'Episodes', season: 'Season {n}', loading: 'Loading…',
            noTv: 'Pick a TV (tv_id) in the card settings to play.', sending: 'Sending to the TV…',
            starting: 'Turning the TV on…', playing: 'Now playing on the TV: {title}', failed: 'Failed: {error}',
            noResults: 'Nothing found for “{q}”.', empty: 'No movies or series found.', series: 'Series',
            movie: 'Movie', noAddon: 'The Ultimate IPTV add-on does not answer ({error}).', more: 'More', close: 'Close',
            min: '{n} min', hours: '{h} h {m} min', results: 'Search results', retry: 'Retry',
            now: 'Now on TV', subs: 'Subtitles', myList: 'My list', favAdd: 'My list', favOn: 'In my list',
            favAdded: '{title} is in your list', favRemoved: '{title} was removed from your list',
            tvOff: 'The TV is off — turning it on…', tvNoPower: 'The TV is off and does not turn on. Turn it on and try again.',
            tvNoPlayer: 'The TV is on, but Ultimate IPTV does not start. Open the app on the TV and try again.'
        }
    };
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    // "NL | NETFLIX" → "Netflix"-achtig: landcode ervoor weg, hoofdletters netjes
    const rowTitle = t => {
        const s = String(t || '').replace(/^\s*\|?[A-Z]{2,4}\|?\s*[|:–-]\s*/, '').trim() || String(t || '');
        // HOOFDLETTERS → Gewone Woorden; korte afkortingen (HBO, NPO, F1, PPV) blijven
        return s === s.toUpperCase() && /[A-Z]{4}/.test(s)
            ? s.replace(/[\p{L}\p{N}+]+/gu, w => (w.replace('+', '').length <= 3 ? w : w.charAt(0) + w.slice(1).toLowerCase())) : s;
    };

    class UltimateIptvVodCard extends HTMLElement {
        static getStubConfig() { return { tv_id: '', title: '' }; }

        setConfig(config) {
            this._config = Object.assign({ max_rows: 40, hero: true }, config || {});
            this._lang = 'en';
            if (this._root) this._renderShell();
        }

        set hass(hass) {
            const first = !this._hass;
            this._hass = hass;
            if (first) {
                const hl = String(hass.language || 'en').slice(0, 2);
                this._lang = TEXTS[hl] ? hl : 'en';
                this._hassLang = String(hass.language || 'en');
                this._root = this.attachShadow({ mode: 'open' });
                this._armPosterRetry();
                this._renderShell();
                this._loadRows();
            }
            this._renderNow();
        }

        getCardSize() { return 14; }

        disconnectedCallback() {
            (this._unsubs || []).forEach(u => { try { u(); } catch (e) { /* weg */ } });
            if (this._modalHost) { this._modalHost.remove(); this._modalHost = null; }
            if (this._esc) document.removeEventListener('keydown', this._esc);
            this._unsubs = null;
            this._ready = null;
            if (this._io) this._io.disconnect();
            if (this._park) this._park.disconnect();
        }

        _t(key, p) {
            let s = (TEXTS[this._lang] || TEXTS.en)[key] || TEXTS.en[key] || key;
            Object.keys(p || {}).forEach(k => { s = s.split('{' + k + '}').join(p[k]); });
            return s;
        }

        $(id) { return this._root.getElementById(id); }

        /** Poster still downloading in the add-on (posterPending): retry a few times instead of a broken image. */
        _armPosterRetry() {
            if (this._retryArmed || !this._root) return;
            this._retryArmed = true;
            this._root.addEventListener('error', ev => {
                const img = ev.target;
                if (!img || img.tagName !== 'IMG') return;
                const left = Number(img.dataset.retry || 0);
                if (left <= 0) return;
                img.dataset.retry = String(left - 1);
                const base = img.src.split('?')[0];
                setTimeout(() => { img.src = base + '?r=' + Date.now(); }, 2500);
            }, true);
        }

        // ───────── praten met de add-on ─────────

        _ensure() {
            if (this._ready) return this._ready;
            if (!this._hass.states[ANSWER_ENTITY]) return Promise.reject(new Error(ANSWER_ENTITY + '?'));
            this._pending = new Map();
            let attrs = {};
            const onMsg = m => {
                if (m.a && m.a[ANSWER_ENTITY]) attrs = Object.assign({}, m.a[ANSWER_ENTITY].a || {});
                const d = m.c && m.c[ANSWER_ENTITY];
                if (d) {
                    if (d['+'] && d['+'].a) Object.assign(attrs, d['+'].a);
                    if (d['-'] && d['-'].a) d['-'].a.forEach(k => { delete attrs[k]; });
                }
                if (!(m.a && m.a[ANSWER_ENTITY]) && !d) return;
                const w = this._pending.get(attrs.request_id);
                if (!w) return;
                this._pending.delete(attrs.request_id);
                clearTimeout(w.timer);
                w.resolve(Object.assign({}, attrs));
            };
            this._ready = this._hass.connection.subscribeMessage(onMsg, { type: 'subscribe_entities', entity_ids: [ANSWER_ENTITY] })
                .then(u => { this._unsubs = [u]; })
                .catch(e => { this._ready = null; throw e; });
            return this._ready;
        }

        _publish(topic, payload) {
            if (this._hass.states[ASK_ENTITY]) {
                return this._hass.callService('notify', 'send_message', { entity_id: ASK_ENTITY, message: JSON.stringify({ topic, payload }) });
            }
            return this._hass.callService('mqtt', 'publish', { topic, payload });
        }

        // hooguit twee tegelijk: er is één antwoordsensor
        _rpc(topic, body, timeout) {
            this._queue = this._queue || [];
            this._active = this._active || 0;
            return new Promise((resolve, reject) => {
                this._queue.push({ topic, body, timeout: timeout || 30000, resolve, reject });
                this._pump();
            });
        }

        _pump() {
            while (this._active < 2 && this._queue.length) {
                const job = this._queue.shift();
                this._active++;
                const done = () => { this._active--; this._pump(); };
                this._ensure().then(() => new Promise((resolve, reject) => {
                    const id = 'vodcard-' + Math.random().toString(36).slice(2, 10);
                    const w = { resolve };
                    w.timer = setTimeout(() => { this._pending.delete(id); reject(new Error('timeout')); }, job.timeout);
                    this._pending.set(id, w);
                    this._publish(job.topic, JSON.stringify(Object.assign({ request_id: id, card: 1 }, job.body)))
                        .catch(e => { this._pending.delete(id); clearTimeout(w.timer); reject(e); });
                })).then(r => { done(); job.resolve(r); }, e => { done(); job.reject(e); });
            }
        }

        // ───────── nu op tv + ondertitels (select.iptv_<tv_id>_subtitles, js/subtitles-mqtt.js op de tv) ─────────

        _renderNow() {
            const box = this._root && this.$('now');
            const tv = this._config.tv_id;
            if (!box || !tv) return;
            const pb = this._hass.states['sensor.iptv_' + tv + '_playback'];
            const sel = this._hass.states['select.iptv_' + tv + '_subtitles'];
            const a = (pb && pb.attributes) || {};
            const title = a.vod_title || '';
            const opts = sel && sel.state !== 'unavailable' ? (sel.attributes.options || []) : [];
            const sig = JSON.stringify([title, pb && pb.state, opts, sel && sel.state]);
            if (sig === this._nowSig) return;
            this._nowSig = sig;
            if (!title || !pb || pb.state === 'stopped' || pb.state === 'unavailable') { box.hidden = true; box.innerHTML = ''; return; }
            box.hidden = false;
            box.innerHTML = `<ha-icon icon="mdi:${pb.state === 'paused' ? 'pause' : 'play'}-circle"></ha-icon>
              <span class="now-t"><b>${esc(this._t('now'))}:</b> ${esc(title)}</span>
              ${opts.length > 1 ? `<label class="subs"><ha-icon icon="mdi:subtitles-outline"></ha-icon>
                <select id="subsel" aria-label="${esc(this._t('subs'))}">${opts.map(o =>
                    `<option value="${esc(o)}"${o === sel.state ? ' selected' : ''}>${esc(o.trim())}</option>`).join('')}</select></label>` : ''}`;
            const s = this.$('subsel');
            if (s) s.addEventListener('change', () => this._hass.callService('select', 'select_option',
                { entity_id: 'select.iptv_' + tv + '_subtitles', option: s.value }));
        }

        // ───────── opbouw ─────────

        _renderShell() {
            const c = this._config;
            this._root.innerHTML = `<style>${CSS}</style>
              <ha-card class="wrap">
                <div class="top">
                  <div class="brand">${esc(c.title || this._t('title'))}</div>
                  <label class="search"><ha-icon icon="mdi:magnify"></ha-icon>
                    <input id="q" type="search" placeholder="${esc(this._t('search'))}" autocomplete="off" enterkeyhint="search"></label>
                </div>
                <div id="now" class="now" hidden></div>
                <div id="hero" class="hero" hidden></div>
                <div id="results" class="results" hidden></div>
                <div id="rows" class="rows"><div class="msg">${esc(this._t('loading'))}</div></div>
                <div id="toast" class="toast" hidden></div>
              </ha-card>`;
            let timer = null;
            const q = this.$('q');
            q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this._search(q.value), 600); });
            q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); this._search(q.value); } });
            this._root.addEventListener('click', e => this._click(e));
        }

        /** Detailvenster: eigen element op document.body — binnen de kaart vangt backdrop-filter position: fixed. */
        _modal() {
            if (this._modalHost && this._modalHost.isConnected) return this._modalRoot.getElementById('modal');
            const host = document.createElement('ultimateiptv-vod-dialog');
            host.style.cssText = 'position:fixed;inset:0;z-index:1000;display:none';
            const root = host.attachShadow({ mode: 'open' });
            root.innerHTML = `<style>${CSS}</style><div id="modal" class="modal"></div><div id="toast2" class="toast" hidden></div>`;
            root.addEventListener('click', e => this._click(e));
            document.addEventListener('keydown', this._esc = e => { if (e.key === 'Escape') this._closeModal(); });
            document.body.appendChild(host);
            this._modalHost = host;
            this._modalRoot = root;
            return root.getElementById('modal');
        }

        async _loadRows() {
            const box = this.$('rows');
            try {
                const r = await this._rpc('iptv/vod/browse', { src: this._config.src || undefined }, 40000);
                if (!r.ok) throw new Error(r.error || '?');
                this._src = r.src;
                const rows = (r.rows || []).slice(0, Number(this._config.max_rows) || 30);
                if (!rows.length) { box.innerHTML = `<div class="msg">${esc(this._t('empty'))}</div>`; return; }
                this._rows = rows.map((row, i) => ({ i, title: row.title, request: row.request, next: row.request, items: [], loading: false }));
                box.innerHTML = `<section class="row fav" id="favrow" hidden><h3>${esc(this._t('myList'))}</h3>
                    <div class="scroller" id="scfav"></div></section>` + this._rows.map(row => `
                  <section class="row" data-row="${row.i}">
                    <h3>${esc(rowTitle(row.title))}</h3>
                    <div class="scroller" id="sc${row.i}">${'<div class="tile ghost"></div>'.repeat(8)}</div>
                  </section>`).join('');
                this._io = new IntersectionObserver(entries => entries.forEach(en => {
                    if (!en.isIntersecting) return;
                    const el = en.target;
                    if (el.dataset.row != null) { this._io.unobserve(el); this._loadRow(+el.dataset.row); }
                    if (el.dataset.more != null) { this._io.unobserve(el); this._loadRow(+el.dataset.more); }
                }), { rootMargin: '300px' });
                box.querySelectorAll('.row').forEach(el => this._io.observe(el));
                // iPhone/iPad: honderden gedecodeerde posters laten WebKit de pagina herladen — ver weg = loslaten
                this._park = new IntersectionObserver(entries => entries.forEach(en => {
                    en.target.querySelectorAll('img[data-src], img[src]').forEach(img => {
                        if (en.isIntersecting) {
                            if (img.dataset.src) { img.src = img.dataset.src; delete img.dataset.src; }
                        } else if (img.getAttribute('src')) {
                            img.dataset.src = img.getAttribute('src');
                            img.removeAttribute('src');
                        }
                    });
                }), { rootMargin: '1500px 0px' });
                box.querySelectorAll('.row').forEach(el => this._park.observe(el));
                this._loadFavs();
            } catch (e) {
                box.innerHTML = `<div class="msg">${esc(this._t('noAddon', { error: e.message }))}
                  <button class="pill small" data-retry="1">${esc(this._t('retry'))}</button></div>`;
            }
        }

        async _loadRow(i) {
            const row = this._rows && this._rows[i];
            if (!row || row.loading || !row.next) return;
            row.loading = true;
            const sc = this.$('sc' + i);
            try {
                const r = await this._rpc('iptv/vod/browse', { src: this._src, request: row.next, limit: 30 }, 45000);
                if (!r.ok) throw new Error(r.error || '?');
                row.items = row.items.concat(r.items || []);
                row.next = r.next || null;
                if (!row.items.length) { sc.closest('.row').remove(); return; }
                sc.innerHTML = row.items.map(x => this._tile(x)).join('') + (row.next ? `<div class="tile more" data-more="${i}"><span>${esc(this._t('more'))}…</span></div>` : '');
                const more = sc.querySelector('[data-more]');
                if (more) this._io.observe(more);
                if (this._config.hero !== false && !this._heroShown) this._showHero(row.items);
            } catch (e) {
                sc.innerHTML = `<div class="msg small">${esc(this._t('failed', { error: e.message }))}</div>`;
            } finally {
                row.loading = false;
            }
        }

        // ───────── favorieten (favorites.js van de add-on; dezelfde lijst als "Favorieten" op de tv) ─────────

        async _loadFavs() {
            try {
                const r = await this._rpc('iptv/request', { action: 'favorites' }, 20000);
                if (r && r.ok) this._setFavs(r.items || []);
            } catch (e) { /* lijst is optioneel */ }
        }

        _favOf(x) {
            return { id: x.id || ((x.src || 'portal') + ':' + x.fid), title: x.title, year: x.year || null, kind: x.kind || 'movie',
                poster: x.posterLocal || x.poster || null };
        }

        _setFavs(items) {
            this._favs = items.map(x => this._favOf(x));
            this._favIds = new Set(this._favs.map(x => String(x.id)));
            this._remember(this._favs);
            const row = this.$('favrow');
            if (!row) return;
            row.hidden = !this._favs.length;
            this.$('scfav').innerHTML = this._favs.map(x => this._tile(x)).join('');
        }

        async _toggleFav(id, btn) {
            const known = (this._known && this._known.get(String(id))) || this._openItem || { id };
            const on = !(this._favIds && this._favIds.has(String(id)));
            if (btn) btn.disabled = true;
            try {
                const r = await this._rpc('iptv/request', {
                    action: 'favorite', add: on, id, title: known.title || '', year: known.year || undefined,
                    kind: known.kind || undefined, poster: known.poster || undefined
                }, 20000);
                if (!r.ok) throw new Error(r.error || '?');
                this._setFavs(r.items || []);
                this._toast(this._t(on ? 'favAdded' : 'favRemoved', { title: known.title || '' }), 3000);
            } catch (e) {
                this._toast(this._t('failed', { error: e.message }), 5000);
            } finally {
                if (btn) { btn.disabled = false; this._paintFav(btn, id); }
            }
        }

        _paintFav(btn, id) {
            const on = !!(this._favIds && this._favIds.has(String(id)));
            btn.classList.toggle('on', on);
            btn.innerHTML = `<ha-icon icon="mdi:${on ? 'heart' : 'heart-outline'}"></ha-icon>${esc(this._t(on ? 'favOn' : 'favAdd'))}`;
        }

        _tile(x) {
            const badge = x.kind === 'series' ? `<span class="badge">${esc(this._t('series'))}</span>` : '';
            return `<button class="tile" data-id="${esc(x.id)}" title="${esc(x.title)}">
                ${x.poster ? `<img loading="lazy" src="${esc(x.poster)}" alt=""${x.posterPending ? ' data-retry="3"' : ''}>` : `<div class="noimg">${esc(x.title)}</div>`}
                ${badge}<span class="cap">${esc(x.title)}${x.year ? ` <i>${x.year}</i>` : ''}</span></button>`;
        }

        _showHero(items) {
            const x = items.find(i => i.poster);
            if (!x) return;
            this._heroShown = true;
            this._remember([x]);
            const h = this.$('hero');
            h.hidden = false;
            h.innerHTML = `<div class="hero-bg" style="background-image:url('${esc(x.poster)}')"></div>
              <img class="hero-poster" src="${esc(x.poster)}" alt="">
              <div class="hero-body">
                <div class="hero-kind">${esc(this._t(x.kind === 'series' ? 'series' : 'movie'))}${x.year ? ' · ' + x.year : ''}</div>
                <div class="hero-title">${esc(x.title)}</div>
                <div class="btns">
                  <button class="pill" data-play="${esc(x.id)}"><ha-icon icon="mdi:play"></ha-icon>${esc(this._t('play'))}</button>
                  <button class="pill ghost" data-id="${esc(x.id)}"><ha-icon icon="mdi:information-outline"></ha-icon>${esc(this._t('info'))}</button>
                </div>
              </div>`;
        }

        _remember(items) {
            this._known = this._known || new Map();
            items.forEach(x => this._known.set(String(x.id), x));
        }

        async _search(text) {
            const q = String(text || '').trim();
            const res = this.$('results');
            const show = !!q;
            res.hidden = !show;
            this.$('rows').hidden = show;
            this.$('hero').hidden = show || !this._heroShown;
            if (!show) return;
            if (q.length < 2) return;
            this._lastQ = q;
            res.innerHTML = `<h3>${esc(this._t('results'))}</h3><div class="msg">${esc(this._t('loading'))}</div>`;
            try {
                const r = await this._rpc('iptv/vod/search', { query: q, limit: 30, src: this._src || this._config.src || undefined }, 40000);
                if (this._lastQ !== q) return;
                if (!r.ok) throw new Error(r.error || '?');
                const list = r.results || [];
                this._remember(list);
                res.innerHTML = `<h3>${esc(this._t('results'))}</h3>` + (list.length
                    ? `<div class="grid">${list.map(x => this._tile(x)).join('')}</div>`
                    : `<div class="msg">${esc(this._t('noResults', { q }))}</div>`);
            } catch (e) {
                if (this._lastQ === q) res.innerHTML = `<div class="msg">${esc(this._t('failed', { error: e.message }))}</div>`;
            }
        }

        // ───────── details ─────────

        _click(e) {
            const t = e.target.closest('[data-play],[data-ep],[data-id],[data-close],[data-season],[data-retry],[data-fav]');
            if (!t) { if (e.target.classList && e.target.classList.contains('modal')) this._closeModal(); return; }
            if (t.dataset.retry) { this.$('rows').innerHTML = `<div class="msg">${esc(this._t('loading'))}</div>`; this._loadRows(); return; }
            if (t.dataset.close) return this._closeModal();
            if (t.dataset.fav) return this._toggleFav(t.dataset.fav, t);
            if (t.dataset.season) return this._showSeason(t.dataset.season);
            if (t.dataset.ep) return this._play(t.dataset.series, t.dataset.ep, false, t);
            if (t.dataset.play) return this._play(t.dataset.play, null, !!t.dataset.start, t);
            if (t.dataset.id) return this._open(t.dataset.id);
        }

        async _open(id) {
            const m = this._modal();
            this._modalHost.style.display = 'block';
            const brief = this._rows ? [].concat(...this._rows.map(r => r.items)).find(x => String(x.id) === String(id)) : null;
            const known = brief || (this._known && this._known.get(String(id))) || { id, title: '' };
            this._openId = id;
            m.innerHTML = this._detailHtml(known, null);
            try {
                const r = await this._rpc('iptv/vod/details', { id }, 40000);
                if (this._openId !== id) return;
                if (!r.ok) throw new Error(r.error || '?');
                const item = Object.assign({}, known, r.item || {});
                if (!item.poster) item.poster = known.poster;
                this._openItem = Object.assign({}, item, { id, poster: known.poster || item.poster });
                m.innerHTML = this._detailHtml(item, item.episodes || []);
                this._episodes = item.episodes || [];
                this._seriesId = id;
                const seasons = this._seasons();
                if (seasons.length) this._showSeason(String(seasons[0]));
            } catch (e) {
                if (this._openId === id) { const d = m.querySelector('.d-desc'); if (d) d.textContent = this._t('failed', { error: e.message }); }
            }
        }

        _seasons() {
            const set = new Set();
            (this._episodes || []).forEach(ep => set.add(this._seasonOf(ep)));
            return Array.from(set).sort((a, b) => a - b);
        }

        _seasonOf(ep) {
            const m = /^\s*S(\d{1,2})\s*E\d+/i.exec(ep.title || '');
            return m ? +m[1] : 0;
        }

        _showSeason(n) {
            const box = this._modalRoot && this._modalRoot.getElementById('eps');
            if (!box) return;
            this._modalRoot.querySelectorAll('[data-season]').forEach(b => b.classList.toggle('on', b.dataset.season === String(n)));
            const list = (this._episodes || []).filter(ep => String(this._seasonOf(ep)) === String(n));
            box.innerHTML = list.map(ep => {
                const m = /^\s*S\d{1,2}\s*E(\d+)\s*(?:·\s*)?(.*)$/i.exec(ep.title || '');
                const num = m ? +m[1] : '';
                const name = m ? (m[2] || '') : ep.title;
                return `<button class="ep" data-ep="${esc(ep.id || ep.fid)}" data-series="${esc(this._seriesId)}">
                  <span class="ep-n">${num}</span><span class="ep-t">${esc(name || ep.title)}</span><ha-icon icon="mdi:play-circle-outline"></ha-icon></button>`;
            }).join('');
        }

        /** «eng» / «en» / «dut» → «Engels» in de taal van Home Assistant (Intl.DisplayNames; anders de code). */
        _langName(code) {
            const iso3 = { eng: 'en', dut: 'nl', nld: 'nl', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr', spa: 'es', ita: 'it',
                por: 'pt', rus: 'ru', ukr: 'uk', tur: 'tr', ara: 'ar', pol: 'pl', swe: 'sv', nor: 'no', dan: 'da', fin: 'fi',
                jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', hin: 'hi', und: '' };
            let c = String(code || '').toLowerCase().trim();
            if (iso3[c] !== undefined) c = iso3[c];
            if (!c) return '';
            try {
                const dn = new Intl.DisplayNames([this._hassLang || this._lang || 'en'], { type: 'language' });
                const n = dn.of(c);
                return n ? n.charAt(0).toUpperCase() + n.slice(1) : c;
            } catch (e) { return c; }
        }

        /** Regel met audiospoor en ondertitels, zoals de bron ze kent; leeg als de bron niets weet. */
        _tracksHtml(item) {
            const ch = n => (n === 6 ? '5.1' : n === 8 ? '7.1' : n === 2 ? 'stereo' : n === 1 ? 'mono' : n ? n + ' ch' : '');
            const audio = (item.audio || []).map(a => [this._langName(a.lang), a.codec, ch(a.channels)].filter(Boolean).join(' · '))
                .filter(Boolean);
            const subs = (item.subtitles || []).map(l => this._langName(l)).filter(Boolean)
                .filter((n, i, a) => a.indexOf(n) === i);
            const parts = [];
            if (audio.length) parts.push(`<span><ha-icon icon="mdi:volume-high"></ha-icon>${esc(this._t('audio'))}: ${esc(audio.join(', '))}</span>`);
            if (subs.length) parts.push(`<span><ha-icon icon="mdi:subtitles-outline"></ha-icon>${esc(this._t('subs'))}: ${esc(subs.join(', '))}</span>`);
            return parts.length ? `<div class="d-tracks">${parts.join('')}</div>` : '';
        }

        _detailHtml(item, episodes) {
            const loading = !episodes;
            const series = item.kind === 'series' || (episodes && episodes.length > 0);
            const dur = item.duration && !series ? (item.duration >= 60
                ? this._t('hours', { h: Math.floor(item.duration / 60), m: item.duration % 60 }) : this._t('min', { n: item.duration })) : '';
            const rating = item.kpRating || item.rating;
            const meta = [item.year, series ? this._t('series') : dur, (item.genres || []).slice(0, 3).join(', '), item.quality]
                .filter(Boolean).map(esc).join(' · ');
            const seasons = series && episodes && episodes.length ? (() => {
                const set = new Set(); episodes.forEach(ep => set.add(this._seasonOf(ep)));
                return Array.from(set).sort((a, b) => a - b);
            })() : [];
            const id = esc(item.id);
            const favOn = !!(this._favIds && this._favIds.has(String(item.id)));
            const fav = `<button class="pill ghost fav${favOn ? ' on' : ''}" data-fav="${id}"><ha-icon icon="mdi:${favOn ? 'heart' : 'heart-outline'}"></ha-icon>${esc(this._t(favOn ? 'favOn' : 'favAdd'))}</button>`;
            const play = loading ? '' : !series
                ? `<div class="btns"><button class="pill" data-play="${id}"><ha-icon icon="mdi:play"></ha-icon>${esc(this._t('play'))}</button>
                   <button class="pill ghost" data-play="${id}" data-start="1"><ha-icon icon="mdi:restart"></ha-icon>${esc(this._t('fromStart'))}</button>${fav}</div>`
                : `<div class="btns">${fav}</div>`;
            const eps = seasons.length ? `
                <div class="seasons">${seasons.length > 1 || seasons[0] ? seasons.map(n => `<button class="chip" data-season="${n}">${esc(n ? this._t('season', { n }) : this._t('episodes'))}</button>`).join('') : `<span class="label">${esc(this._t('episodes'))}</span>`}</div>
                <div class="eps" id="eps"></div>` : '';
            return `<div class="sheet" role="dialog">
                <div class="d-bg"${item.poster ? ` style="background-image:url('${esc(item.poster)}')"` : ''}></div>
                <button class="x" data-close="1" title="${esc(this._t('close'))}"><ha-icon icon="mdi:close"></ha-icon></button>
                <div class="d-head">
                  ${item.poster ? `<img class="d-poster" src="${esc(item.poster)}" alt="">` : ''}
                  <div class="d-body">
                    <div class="d-title">${esc(item.title || this._t('loading'))}</div>
                    <div class="d-meta">${rating ? `<span class="star">★ ${Number(rating).toFixed(1)}</span>` : ''}${meta}</div>
                    ${loading ? '' : this._tracksHtml(item)}
                    <div class="d-desc">${loading ? esc(this._t('loading')) : esc(item.description || '')}</div>
                    ${!loading && item.descriptionOriginal ? `<details class="d-orig"><summary>${esc(this._t('origDesc'))}</summary>${esc(item.descriptionOriginal)}</details>` : ''}
                    ${play}
                  </div>
                </div>${eps}
              </div>`;
        }

        _closeModal() {
            this._openId = null;
            if (!this._modalHost) return;
            this._modalHost.style.display = 'none';
            this._modalRoot.getElementById('modal').innerHTML = '';
        }

        // ───────── afspelen ─────────

        async _play(id, episodeId, fromStart, btn) {
            const tv = this._config.tv_id;
            if (!tv) return this._toast(this._t('noTv'), 5000);
            if (btn) { if (btn.disabled) return; btn.disabled = true; btn.classList.add('busy'); }
            const pb = this._hass.states['sensor.iptv_' + tv + '_playback'];
            const tvOff = !pb || pb.state === 'unavailable';
            this._toast(this._t(tvOff ? 'tvOff' : 'sending'), 150000);
            const known = this._known && this._known.get(String(id));
            try {
                const r = await this._rpc('iptv/request', {
                    action: 'vod_play', tv, id, query: (known && known.title) || undefined,
                    episode_fid: episodeId || undefined, from_start: !!fromStart
                }, 150000);
                const err = String(r.error || '');
                this._toast(r.ok ? this._t('playing', { title: r.title || (known && known.title) || '' })
                    : /^tv_power_/.test(err) ? this._t('tvNoPower')
                        : /launch_failed|player_not_online/.test(err) ? this._t('tvNoPlayer')
                            : (r.message || this._t('failed', { error: err })), r.ok ? 5000 : 9000);
            } catch (e) {
                this._toast(this._t('failed', { error: e.message }), 5000);
            } finally {
                if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
            }
        }

        _toast(text, ms) {
            const inDialog = this._modalHost && this._modalHost.style.display !== 'none';
            const t = inDialog ? this._modalRoot.getElementById('toast2') : this.$('toast');
            t.textContent = text;
            t.hidden = false;
            clearTimeout(this._toastTimer);
            this._toastTimer = setTimeout(() => { t.hidden = true; }, ms || 4000);
            if (inDialog) { const o = this.$('toast'); if (o) o.hidden = true; }
        }
    }

    const CSS = `
      :host { display: block; }
      .wrap { position: relative; overflow: hidden; padding: 16px 0 20px; border-radius: 22px;
        background: linear-gradient(160deg, rgb(28,28,34), rgb(12,12,16)); color: #f4f4f6;
        border: 1px solid rgba(255,255,255,.08); box-shadow: 0 10px 40px rgba(0,0,0,.35); }
      .row { content-visibility: auto; contain-intrinsic-size: auto 260px; }
      .top { display: flex; align-items: center; gap: 12px; padding: 0 18px 12px; flex-wrap: wrap; }
      .brand { font-size: 22px; font-weight: 800; letter-spacing: .3px; flex: 1; min-width: 140px; }
      .now { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 18px 12px; padding: 8px 14px;
        border-radius: 14px; background: rgba(255,255,255,.07); font-size: 14px; }
      .now[hidden] { display: none; }
      .now ha-icon { --mdc-icon-size: 22px; color: #e50914; }
      .now-t { flex: 1; min-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .subs { display: flex; align-items: center; gap: 6px; }
      .subs ha-icon { color: inherit; opacity: .8; }
      .subs select { background: rgba(0,0,0,.35); color: #fff; border: 1px solid rgba(255,255,255,.18); border-radius: 10px;
        padding: 6px 10px; font-size: 14px; max-width: 320px; }
      .search { display: flex; align-items: center; gap: 8px; flex: 2; min-width: 200px; max-width: 420px; padding: 8px 14px;
        border-radius: 999px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.1); }
      .search ha-icon { --mdc-icon-size: 20px; opacity: .7; }
      .search input { flex: 1; background: none; border: 0; outline: 0; color: inherit; font: inherit; font-size: 15px; }
      .hero { position: relative; margin: 0 18px 18px; border-radius: 18px; overflow: hidden; display: flex; gap: 18px;
        align-items: flex-end; padding: 18px; min-height: 220px; }
      .hero-bg { position: absolute; inset: -30px; background-size: cover; background-position: center; filter: blur(28px) brightness(.55); transform: scale(1.1); }
      .hero::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(0,0,0,.65), rgba(0,0,0,.1)); }
      .hero-poster { position: relative; z-index: 1; width: 130px; aspect-ratio: 2/3; object-fit: cover; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.5); }
      .hero-body { position: relative; z-index: 1; }
      .hero-kind { font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px; opacity: .75; }
      .hero-title { font-size: 30px; font-weight: 800; line-height: 1.1; margin: 6px 0 14px; text-shadow: 0 2px 12px rgba(0,0,0,.5); }
      .btns { display: flex; gap: 10px; flex-wrap: wrap; }
      .pill { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 999px; padding: 10px 18px; font: inherit;
        font-weight: 700; font-size: 15px; cursor: pointer; background: #fff; color: #111; }
      .pill.ghost { background: rgba(255,255,255,.16); color: #fff; backdrop-filter: blur(8px); }
      .pill.fav.on ha-icon { color: #e50914; }
      .row[hidden] { display: none; }
      .pill.small { padding: 6px 12px; font-size: 13px; margin-left: 8px; }
      .pill ha-icon { --mdc-icon-size: 20px; }
      .pill.busy, .ep.busy { opacity: .5; pointer-events: none; }
      .rows { display: flex; flex-direction: column; gap: 14px; }
      .row h3, .results h3 { margin: 0 18px 8px; font-size: 17px; font-weight: 700; }
      .scroller { display: flex; gap: 10px; overflow-x: auto; padding: 4px 18px 10px; scroll-snap-type: x proximity; scrollbar-width: thin; }
      .scroller::-webkit-scrollbar { height: 6px; } .scroller::-webkit-scrollbar-thumb { background: rgba(255,255,255,.15); border-radius: 3px; }
      .tile { position: relative; flex: 0 0 auto; width: 128px; aspect-ratio: 2/3; border-radius: 12px; overflow: hidden; border: 0; padding: 0;
        background: rgba(255,255,255,.06); cursor: pointer; scroll-snap-align: start; color: inherit; transition: transform .18s, box-shadow .18s; }
      .tile:hover, .tile:focus-visible { transform: scale(1.06); box-shadow: 0 8px 24px rgba(0,0,0,.5); z-index: 2; outline: none; }
      .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .tile .noimg { padding: 10px; font-size: 13px; font-weight: 600; text-align: left; height: 100%; box-sizing: border-box;
        background: linear-gradient(160deg, #2b2f3a, #15171d); }
      .tile .cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 22px 8px 7px; font-size: 12px; font-weight: 600; text-align: left;
        background: linear-gradient(transparent, rgba(0,0,0,.85)); opacity: 0; transition: opacity .18s; }
      .tile:hover .cap, .tile:focus-visible .cap { opacity: 1; }
      .tile .cap i { font-style: normal; opacity: .7; }
      .tile .badge { position: absolute; top: 6px; left: 6px; font-size: 10px; font-weight: 800; letter-spacing: .5px; text-transform: uppercase;
        padding: 2px 6px; border-radius: 6px; background: rgba(229,9,20,.9); }
      .tile.ghost { background: linear-gradient(100deg, rgba(255,255,255,.05) 30%, rgba(255,255,255,.12) 50%, rgba(255,255,255,.05) 70%);
        background-size: 300% 100%; animation: shimmer 1.4s infinite; cursor: default; }
      .tile.more { display: flex; align-items: center; justify-content: center; font-size: 13px; opacity: .7; }
      @keyframes shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
      .results .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 12px; padding: 4px 18px; }
      .results .grid .tile { width: auto; }
      .msg { padding: 12px 18px; opacity: .75; font-size: 14px; } .msg.small { padding: 8px 0; }
      .modal { position: absolute; inset: 0; background: rgba(0,0,0,.6); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; box-sizing: border-box;
        /* iPhone: niet onder de statusbalk/notch en de home-balk (HA-app tekent tot in de rand) */
        padding: max(16px, calc(env(safe-area-inset-top, 0px) + 8px)) max(16px, env(safe-area-inset-right, 0px)) max(16px, calc(env(safe-area-inset-bottom, 0px) + 8px)) max(16px, env(safe-area-inset-left, 0px)); font-family: var(--paper-font-body1_-_font-family, system-ui, sans-serif); }
      #toast2 { position: fixed; }
      .hero[hidden], .results[hidden], .rows[hidden], .toast[hidden] { display: none; }
      .sheet { position: relative; width: min(760px, 100%); max-height: calc(100vh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)); max-height: calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)); overflow-y: auto; border-radius: 20px;
        background: rgba(18,18,22,.92); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 20px 60px rgba(0,0,0,.6); color: #f4f4f6; }
      .d-bg { position: absolute; inset: 0 0 auto 0; height: 260px; background-size: cover; background-position: center 25%;
        filter: blur(24px) brightness(.45); transform: scale(1.15); }
      /* blijft rechtsboven in beeld, ook als je naar de afleveringen scrolt */
      .x { position: sticky; top: 10px; margin: 10px 10px -46px auto; z-index: 3; border: 0; background: rgba(0,0,0,.45); color: #fff; width: 36px; height: 36px;
        border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center; }
      .d-head { position: relative; display: flex; gap: 18px; padding: 22px; flex-wrap: wrap; }
      .d-poster { width: 150px; aspect-ratio: 2/3; object-fit: cover; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.6); }
      .d-body { flex: 1; min-width: 220px; }
      .d-title { font-size: 26px; font-weight: 800; line-height: 1.15; margin-bottom: 8px; }
      .d-meta { font-size: 14px; opacity: .8; margin-bottom: 12px; }
      .star { color: #f5c518; font-weight: 700; margin-right: 8px; }
      .d-desc { font-size: 14.5px; line-height: 1.5; opacity: .9; margin-bottom: 16px; }
      .d-tracks { display: flex; flex-wrap: wrap; font-size: 13.5px; opacity: .85; margin: -4px 0 12px; }
      .d-tracks span { display: inline-flex; align-items: center; margin: 0 14px 4px 0; }
      .d-tracks ha-icon { --mdc-icon-size: 16px; margin-right: 5px; }
      .d-orig { font-size: 13px; opacity: .7; margin: -8px 0 16px; }
      .d-orig summary { cursor: pointer; margin-bottom: 4px; }
      .seasons { display: flex; gap: 8px; flex-wrap: wrap; padding: 0 22px 10px; }
      .chip { border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06); color: inherit; border-radius: 999px;
        padding: 6px 14px; font: inherit; font-size: 13px; cursor: pointer; }
      .chip.on { background: #fff; color: #111; border-color: #fff; font-weight: 700; }
      .label { font-weight: 700; }
      .eps { display: flex; flex-direction: column; gap: 6px; padding: 0 22px 22px; }
      .ep { display: flex; align-items: center; gap: 12px; text-align: left; border: 0; border-radius: 12px; padding: 10px 12px;
        background: rgba(255,255,255,.06); color: inherit; font: inherit; cursor: pointer; }
      .ep:hover { background: rgba(255,255,255,.12); }
      .ep-n { font-size: 18px; font-weight: 800; opacity: .6; min-width: 26px; text-align: center; }
      .ep-t { flex: 1; font-size: 14px; }
      .toast { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 10; max-width: 90%;
        background: rgba(255,255,255,.95); color: #111; padding: 10px 16px; border-radius: 12px; font-size: 14px; font-weight: 600;
        box-shadow: 0 8px 24px rgba(0,0,0,.4); }
    `;

    if (!customElements.get('ultimate-iptv-vod-card')) {
        customElements.define('ultimate-iptv-vod-card', UltimateIptvVodCard);
        window.customCards = window.customCards || [];
        window.customCards.push({
            type: 'ultimate-iptv-vod-card', name: 'Ultimate IPTV — Films & series',
            description: 'Films and series like a streaming service: rows per category, search, play on the TV.',
            preview: false, documentationURL: 'https://github.com/larsoss/ultimate-iptv'
        });
    }
    // name before the rename: dashboards made with it keep working
    if (!customElements.get('assistv-vod-card')) customElements.define('assistv-vod-card', class extends UltimateIptvVodCard {});
})();
