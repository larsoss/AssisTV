/**
 * Ondertitels vanuit Home Assistant: een MQTT-select "Ondertitels" bij het IPTV-apparaat van deze tv
 * (select.iptv_<tv_id>_subtitles). De opties zijn wat de spelerbalk ook toont (js/subtitles.js): Uit, de sporen
 * in de stream, online gevonden ondertitels en "Zoek online". Ze veranderen per film; dan wordt de discovery
 * opnieuw gepubliceerd.
 *
 * Eigen, kleine MQTT-verbinding naast js/mqtt-bridge.js (zelfde broker en gegevens, eigen clientId). Zo kon dit
 * ook in een draaiende app worden geladen zonder hem te herstarten. Volgt zelf de hoofdverbinding: is MqttBridge
 * verbonden met CONFIG.mqtt / CONFIG.tv, dan verbindt deze module ook; anders niet.
 *
 *   iptv/<tv_id>/subtitles/set     <- tekst van een optie (select.select_option)
 *   iptv/<tv_id>/subtitles/state   -> huidige optie (retained)
 */
const SubtitlesMqtt = (() => {
    let client = null;
    let sig = '';
    let tvId = '';
    let lastOptions = '';
    let lastState = '';
    let current = [];   // [{label, action}]

    function cfgNow() {
        try {
            /* global CONFIG */
            const c = typeof CONFIG !== 'undefined' ? CONFIG : null;
            if (!c || !c.tv || !c.tv.tv_id || !c.mqtt || !c.mqtt.host) return null;
            if (typeof MqttBridge === 'undefined' || !MqttBridge.isConnected()) return null;
            return { mqtt: c.mqtt, tv: c.tv };
        } catch (e) { return null; }
    }

    function stop() {
        if (client) { try { client.end(true); } catch (e) { /* weg */ } }
        client = null;
        sig = '';
        lastOptions = '';
        lastState = '';
    }

    function connect(c) {
        stop();
        const m = c.mqtt;
        tvId = c.tv.tv_id;
        sig = JSON.stringify([m.host, m.port, m.path, m.username, m.password, tvId]);
        const cl = mqtt.connect('ws://' + m.host + ':' + (m.port || 1884) + (m.path || ''), {
            username: m.username, password: m.password,
            clientId: 'tizen-iptv-' + tvId + '-subs-' + Math.random().toString(16).slice(2, 6),
            reconnectPeriod: 5000, keepalive: 30
        });
        client = cl;
        cl.on('connect', () => {
            if (cl !== client) return;
            cl.subscribe('iptv/' + tvId + '/subtitles/set');
            lastOptions = '';
            lastState = '';
            refresh();
        });
        cl.on('message', (topic, payload) => {
            if (cl !== client) return;
            const want = payload.toString().trim();
            const hit = current.find(o => o.label === want);
            if (hit) {
                try {
                    const r = hit.action();
                    if (r && typeof r.then === 'function') r.then(refresh, refresh);
                } catch (e) { console.warn('[SubtitlesMqtt]', e); }
            }
            setTimeout(refresh, 300);
        });
    }

    /** Opties zoals in het menu van de spelerbalk, zonder eerder/later en meldingen. */
    function options() {
        const offLabel = I18n.t('subs.offItem');
        if (typeof Subtitles === 'undefined') return { list: [{ label: offLabel, action: () => {} }], state: offLabel };
        const noKey = I18n.t('subs.noKey');
        const searching = I18n.t('subs.searching');
        let lang = 'nl';
        try { lang = (SettingsUI.getStored().subLang || 'nl').toLowerCase(); } catch (e) { /* standaard */ }
        const searchLabel = I18n.t('subs.search', { lang: lang.toUpperCase() });
        let state = offLabel;
        const list = [];
        Subtitles.menuItems().forEach(it => {
            if (it.info || it.label === noKey || it.label === searching) return;
            if (it.keepOpen && it.label !== searchLabel) return;   // eerder/later
            let label = it.label;
            while (list.some(o => o.label === label)) label += ' ';   // HA wil unieke opties
            list.push({ label, action: it.action });
            if (it.selected) state = label;
        });
        if (!list.length) list.push({ label: offLabel, action: () => {} });
        return { list, state };
    }

    function publish(topic, body, retain) {
        if (client && client.connected) client.publish(topic, body, { retain: !!retain });
    }

    function refresh() {
        if (!client || !client.connected) return;
        const o = options();
        current = o.list;
        const labels = JSON.stringify(o.list.map(x => x.label));
        if (labels !== lastOptions) {
            lastOptions = labels;
            const deviceId = 'tizen_iptv_' + tvId;
            publish('homeassistant/select/' + deviceId + '/subtitles/config', JSON.stringify({
                unique_id: deviceId + '_subtitles',
                object_id: 'iptv_' + tvId + '_subtitles',
                default_entity_id: 'select.iptv_' + tvId + '_subtitles',
                name: I18n.t('settings.sectionSubs'),
                command_topic: 'iptv/' + tvId + '/subtitles/set',
                state_topic: 'iptv/' + tvId + '/subtitles/state',
                options: o.list.map(x => x.label),
                availability_topic: 'iptv/' + tvId + '/availability',
                device: { identifiers: [deviceId] },
                icon: 'mdi:subtitles-outline'
            }), true);
            lastState = '';
        }
        if (o.state !== lastState) {
            lastState = o.state;
            // na de discovery even wachten, anders kent HA de nieuwe optie nog niet
            setTimeout(() => publish('iptv/' + tvId + '/subtitles/state', o.state, true), 400);
        }
    }

    function tick() {
        const c = cfgNow();
        if (!c) { if (client) stop(); return; }
        const s = JSON.stringify([c.mqtt.host, c.mqtt.port, c.mqtt.path, c.mqtt.username, c.mqtt.password, c.tv.tv_id]);
        if (s !== sig) connect(c);
        else refresh();
    }

    if (window.__subtitlesMqttTimer) clearInterval(window.__subtitlesMqttTimer);
    window.__subtitlesMqttTimer = setInterval(tick, 2000);
    setTimeout(tick, 500);

    return { refresh, stop };
})();
