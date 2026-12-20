/**
 * Kijklogboek: wat er op deze tv is uitgekeken, met genoeg om het later naar Trakt te sturen.
 *
 * Werkt altijd, ook zonder Trakt: de vinkjes in de lijsten komen hieruit (en uit Trakt, als die gekoppeld is).
 * Elke regel onthoudt of hij al naar Trakt is gestuurd (synced); wordt Trakt pas maanden later gekoppeld,
 * dan stuurt js/trakt.js alles wat nog niet gestuurd is alsnog, met de echte kijkdatum.
 *
 * Een regel: {id, kind: 'movie'|'episode', seriesId?, title, year?, tmdb?, imdb?, season?, episode?, at, synced}
 * (title/year/tmdb: van de film, of bij een aflevering van de serie). Sleutel: het samengestelde media-id.
 */
const WatchLog = (() => {
    const KEY = 'ultimateiptv.watchlog.v1';
    const MAX = 5000;
    let data = load();

    function load() {
        try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.items) return d; } catch (e) { /* leeg of kapot */ }
        return { items: {} };
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('[WatchLog] save failed', e); } }

    /** media: Player.getCurrentMedia() (vod-ui mediaFrom) — aangeroepen als het afspelen "gezien" bereikt. */
    function record(media, opts = {}) {
        if (!media || media.id == null) return false;
        const id = String(media.id);
        const s = media.subs || {};
        const isEp = !!media.series;
        if (data.items[id]) return false;
        const e = { id, kind: isEp ? 'episode' : 'movie', title: s.title || media.title || '', at: Date.now(), synced: opts.synced ? 1 : 0 };
        if (s.year) e.year = Number(s.year) || undefined;
        if (s.tmdb) e.tmdb = String(s.tmdb);
        if (s.imdb) e.imdb = String(s.imdb);
        if (isEp) {
            const src = VodSources.splitId(id).type;
            e.seriesId = VodSources.makeId(src, media.series.fid);
            if (s.season != null) e.season = Number(s.season);
            if (s.episode != null) e.episode = Number(s.episode);
        }
        data.items[id] = e;
        const ids = Object.keys(data.items);
        if (ids.length > MAX) {
            // oudste die al naar Trakt zijn eerst weg; wat nog niet gestuurd is, blijft zo lang mogelijk
            ids.sort((a, b) => (data.items[b].synced - data.items[a].synced) || (data.items[a].at - data.items[b].at));
            ids.slice(0, ids.length - MAX).forEach(k => delete data.items[k]);
        }
        save();
        return true;
    }

    const has = id => id != null && !!data.items[String(id)];

    /** Hoeveel afleveringen van deze serie hier zijn uitgekeken. */
    function seriesCount(seriesId) {
        if (seriesId == null) return 0;
        const sid = String(seriesId);
        let n = 0;
        for (const k in data.items) if (data.items[k].seriesId === sid) n++;
        return n;
    }

    /** Nog niet naar Trakt gestuurd, oudste eerst. */
    function unsynced() {
        return Object.keys(data.items).map(k => data.items[k]).filter(e => !e.synced && e.title).sort((a, b) => a.at - b.at);
    }

    function markSynced(ids) {
        ids.forEach(id => { if (data.items[id]) data.items[id].synced = 1; });
        save();
    }

    /** Na ontkoppelen van Trakt: bij een nieuwe koppeling (misschien een ander account) gaat alles opnieuw. */
    function resetSynced() {
        Object.keys(data.items).forEach(k => { data.items[k].synced = 0; });
        save();
    }

    function count() { return Object.keys(data.items).length; }

    return { record, has, seriesCount, unsynced, markSynced, resetSynced, count };
})();

if (typeof module !== 'undefined') module.exports = { WatchLog };
