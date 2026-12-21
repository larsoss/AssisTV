'use strict';
/**
 * webOS JS service of the Ultimate IPTV app (LG): the phone setup page (phone-setup.js).
 *
 *   luna://io.github.larsoss.ultimateiptv.service/start  {subscribe: true, labels, prefill}
 *       → {returnValue, url}            the address for the QR code
 *       → {returnValue, config: {...}}  each time the phone sends the form
 *       → {returnValue, config: {settings: {...}}}  each time the phone saves «all settings»
 *     the page lives as long as this subscription (the app cancels it when the QR screen closes)
 *   luna://io.github.larsoss.ultimateiptv.service/stop  {}
 */
const Service = require('webos-service');
const PhoneSetup = require('./phone-setup.js');

const service = new Service('io.github.larsoss.ultimateiptv.service');
let current = null;       // {stop, url} of the running page
let subscribers = [];
let keepAlive = null;     // activity: without it webOS stops an idle service after a few seconds

function log(msg) { console.log('[ultimateiptv.service] ' + msg); }

function stopAll() {
    const c = current;
    current = null;
    if (c) c.stop();
    subscribers = [];
    if (keepAlive) {
        const a = keepAlive;
        keepAlive = null;
        try { service.activityManager.complete(a, () => {}); } catch (e) { /* gone */ }
    }
}

service.register('start', message => {
    if (!message.isSubscription) {
        message.respond({ returnValue: false, errorText: 'subscribe: true required' });
        return;
    }
    const payload = message.payload || {};
    subscribers.push(message);
    if (current) { message.respond({ returnValue: true, url: current.url }); return; }
    service.activityManager.create('ultimateiptv-phone-setup', activity => { keepAlive = activity; });
    PhoneSetup.start({
        labels: payload.labels,
        prefill: payload.prefill,
        settings: payload.settings,
        log,
        onConfig: config => subscribers.forEach(m => { try { m.respond({ returnValue: true, config }); } catch (e) { /* gone */ } }),
        // time limit reached (or stopAll): tell the app, free the activity
        onStop: () => {
            subscribers.forEach(m => { try { m.respond({ returnValue: true, stopped: true }); } catch (e) { /* gone */ } });
            if (current) { current = null; stopAll(); }
        }
    }).then(page => {
        current = page;
        subscribers.forEach(m => m.respond({ returnValue: true, url: page.url }));
    }, err => {
        log('start failed: ' + err.message);
        subscribers.forEach(m => m.respond({ returnValue: false, errorText: err.message }));
        stopAll();
    });
}, message => {
    // the app cancelled its subscription (QR screen closed, app closed): last one out stops the page
    subscribers = subscribers.filter(m => m.uniqueToken !== message.uniqueToken);
    if (!subscribers.length) stopAll();
});

service.register('stop', message => {
    stopAll();
    message.respond({ returnValue: true });
});
