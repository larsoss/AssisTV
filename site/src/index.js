// Ultimate IPTV — website + licentieserver in één Cloudflare Worker.
import en from './i18n/en.json';
import nl from './i18n/nl.json';
import de from './i18n/de.json';
import fr from './i18n/fr.json';
import es from './i18n/es.json';
import { legal } from './legal.js';
import { ADMIN_HTML } from './admin-page.js';
import phonePage from '../../tools/webos/service/phone-setup-page.js';

const HAND = { en, nl, de, fr, es };
const HAND_LANGS = Object.keys(HAND);
// Talen die automatisch vertaald worden (Workers AI m2m100 ondersteunt deze).
const AUTO_LANGS = {
  it: 'Italiano', pt: 'Português', pl: 'Polski', tr: 'Türkçe', ru: 'Русский', uk: 'Українська',
  ro: 'Română', cs: 'Čeština', sk: 'Slovenčina', hu: 'Magyar', sv: 'Svenska', da: 'Dansk',
  no: 'Norsk', fi: 'Suomi', el: 'Ελληνικά', bg: 'Български', hr: 'Hrvatski', sr: 'Srpski',
  sl: 'Slovenščina', lt: 'Lietuvių', lv: 'Latviešu', et: 'Eesti', ar: 'العربية', he: 'עברית',
  fa: 'فارسی', hi: 'हिन्दी', ur: 'اردو', bn: 'বাংলা', id: 'Bahasa Indonesia', ms: 'Bahasa Melayu',
  vi: 'Tiếng Việt', th: 'ไทย', zh: '中文', ja: '日本語', ko: '한국어', sq: 'Shqip', mk: 'Македонски',
  bs: 'Bosanski', ca: 'Català', af: 'Afrikaans', sw: 'Kiswahili', tl: 'Filipino',
};
const RTL = new Set(['ar', 'he', 'fa', 'ur']);
const ALL_LANGS = [...HAND_LANGS, ...Object.keys(AUTO_LANGS)];
const DAY = 86400000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // geen 0/O/1/I

// ---------- hulpjes ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...extra },
  });
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newCode() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  const c = [...r].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return c.slice(0, 4) + '-' + c.slice(4);
}
const normCode = (c) => {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 ? s.slice(0, 4) + '-' + s.slice(4) : null;
};
function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- licentie ----------
// Abonnementen per tv. Levenslang = activated_at gezet en paid_until NULL.
export const PLANS = {
  '6m': { price: '3.99', days: 182 },
  '1y': { price: '5.99', days: 365 },
  life: { price: '19.99', days: null },
};
const PLAN_IDS = Object.keys(PLANS);
const prices = () => Object.fromEntries(PLAN_IDS.map((p) => [p, PLANS[p].price]));
function money(lang, p) {
  const n = Number(p);
  try { return new Intl.NumberFormat(lang === 'en' ? 'en-IE' : lang, { style: 'currency', currency: 'EUR' }).format(n); }
  catch { return '€' + n.toFixed(2); }
}

function licenceView(row, now = Date.now()) {
  if (!row) return null;
  let status = 'trial';
  let ended = null;   // 'trial' | 'plan': wat er afgelopen is
  if (row.activated_at && (row.paid_until == null || now < row.paid_until)) status = 'active';
  else if (row.activated_at) { status = 'expired'; ended = 'plan'; }
  else if (now >= row.trial_ends) { status = 'expired'; ended = 'trial'; }
  const daysLeft = status === 'trial' ? Math.max(1, Math.ceil((row.trial_ends - now) / DAY))
    : status === 'active' && row.paid_until ? Math.max(1, Math.ceil((row.paid_until - now) / DAY)) : 0;
  return { code: row.code, status, ended, trialEnds: row.trial_ends, daysLeft, activatedAt: row.activated_at || null,
    plan: row.activated_at ? row.plan || 'life' : null, paidUntil: row.paid_until || null, platform: row.platform, model: row.model };
}
async function getByCode(env, code) {
  return env.DB.prepare('SELECT * FROM devices WHERE code = ?').bind(code).first();
}
/** Abonnement toekennen. Verlengen telt op bij een lopend abonnement; levenslang blijft levenslang. */
async function activate(env, code, by, paymentId, plan) {
  const now = Date.now();
  const row = await getByCode(env, code);
  if (!row || !PLANS[plan]) return;
  const lifetime = row.activated_at && row.paid_until == null;
  let until = null;
  if (plan !== 'life' && !lifetime) {
    const base = row.activated_at && row.paid_until && row.paid_until > now ? row.paid_until : now;
    until = base + PLANS[plan].days * DAY;
  }
  const newPlan = lifetime ? 'life' : plan;
  await env.DB.prepare('UPDATE devices SET activated_at = ?, activated_by = ?, plan = ?, paid_until = ? WHERE code = ?')
    .bind(now, by, newPlan, until, code).run();
  if (paymentId) {
    await env.DB.prepare('UPDATE payments SET status = ?, updated_at = ? WHERE id = ?').bind('paid', now, paymentId).run();
  }
}
async function addPayment(env, { id, code, provider, status, detail, plan }) {
  const now = Date.now();
  await env.DB.prepare('INSERT OR REPLACE INTO payments (id, code, provider, amount, currency, status, created_at, updated_at, detail, plan) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, code, provider, PLANS[plan].price, 'EUR', status, now, now, detail ? JSON.stringify(detail) : null, plan).run();
}

async function apiRegister(req, env) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const deviceId = String(body.deviceId || '').trim();
  if (deviceId.length < 8 || deviceId.length > 200) return json({ error: 'bad_device' }, 400);
  const platform = String(body.platform || 'webos').slice(0, 20);
  const model = String(body.model || '').slice(0, 60);
  const appVersion = String(body.appVersion || '').slice(0, 20);
  const pepper = env.ID_PEPPER || 'dev-pepper';
  const idHash = await sha256(pepper + '|' + platform + '|' + deviceId);
  const now = Date.now();
  let row = await env.DB.prepare('SELECT * FROM devices WHERE id_hash = ?').bind(idHash).first();
  if (!row) {
    const trialEnds = now + Number(env.TRIAL_DAYS || 7) * DAY;
    for (let i = 0; i < 5 && !row; i++) {
      const code = newCode();
      try {
        await env.DB.prepare('INSERT INTO devices (id_hash, code, platform, model, app_version, created_at, trial_ends, last_seen) VALUES (?,?,?,?,?,?,?,?)')
          .bind(idHash, code, platform, model, appVersion, now, trialEnds, now).run();
        row = await env.DB.prepare('SELECT * FROM devices WHERE id_hash = ?').bind(idHash).first();
      } catch (e) {
        if (!String(e).includes('UNIQUE')) throw e;
      }
    }
    if (!row) return json({ error: 'busy' }, 503);
  } else {
    await env.DB.prepare('UPDATE devices SET last_seen = ?, app_version = COALESCE(NULLIF(?, \'\'), app_version), model = COALESCE(NULLIF(?, \'\'), model) WHERE id_hash = ?')
      .bind(now, appVersion, model, idHash).run();
  }
  return json({ ...licenceView(row, now), prices: prices(), activateUrl: `${env.SITE_URL}/activate?code=${row.code}`, serverTime: now });
}

async function apiStatus(url, env) {
  const code = normCode(url.searchParams.get('code'));
  if (!code) return json({ error: 'bad_code' }, 400);
  const row = await getByCode(env, code);
  if (!row) return json({ error: 'not_found' }, 404);
  return json({ ...licenceView(row), prices: prices(), serverTime: Date.now() });
}

// ---------- betalen ----------
async function paypalToken(env) {
  const base = env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const r = await fetch(base + '/v1/oauth2/token', {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_SECRET), 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error('paypal_auth');
  return { base, token: (await r.json()).access_token };
}
const paypalReady = (env) => !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_SECRET);
// iDEAL pas tonen als bunq ons ook laat weten dat er betaald is (callback), anders blijft de tv op slot na betalen
const idealReady = (env) => !!(env.BUNQME_USER && env.BUNQ_CALLBACK_SECRET);

async function payStart(req, env, url) {
  const form = await req.formData();
  const code = normCode(form.get('code'));
  const method = String(form.get('method') || '');
  const lang = HAND[form.get('lang')] ? form.get('lang') : 'en';
  const plan = String(form.get('plan') || '');
  if (!code) return Response.redirect(`${url.origin}/${lang}/activate`, 303);
  const row = await getByCode(env, code);
  const back = `${url.origin}/${lang}/activate?code=${code}`;
  if (!row || !PLANS[plan]) return Response.redirect(back, 303);
  if (licenceView(row).plan === 'life') return Response.redirect(back, 303);

  if (method === 'test' && env.MODE === 'test') {
    const id = 'test_' + crypto.randomUUID();
    await addPayment(env, { id, code, provider: 'test', status: 'created', plan });
    await activate(env, code, 'test', id, plan);
    return Response.redirect(back + '&paid=1', 303);
  }
  if (method === 'paypal' && paypalReady(env)) {
    const { base, token } = await paypalToken(env);
    const r = await fetch(base + '/v2/checkout/orders', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [{ custom_id: `${code}|${plan}`, description: `Ultimate IPTV ${plan} ${code}`, amount: { currency_code: 'EUR', value: PLANS[plan].price } }],
        application_context: { brand_name: 'Ultimate IPTV', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
          return_url: `${url.origin}/pay/paypal/return?lang=${lang}`, cancel_url: back + '&failed=1' },
      }),
    });
    if (!r.ok) return Response.redirect(back + '&failed=1', 303);
    const order = await r.json();
    await addPayment(env, { id: order.id, code, provider: 'paypal', status: 'created', plan });
    const approve = (order.links || []).find((l) => l.rel === 'approve');
    return Response.redirect(approve ? approve.href : back + '&failed=1', 303);
  }
  if (method === 'ideal' && idealReady(env)) {
    // bunq.me: bedrag + omschrijving met de code. Bevestiging komt via de bunq-callback (/pay/bunq/callback).
    const id = 'bunq_' + crypto.randomUUID();
    await addPayment(env, { id, code, provider: 'bunq', status: 'pending', plan });
    const desc = encodeURIComponent(`Ultimate IPTV ${code} ${plan.toUpperCase()}`);
    return Response.redirect(`https://bunq.me/${encodeURIComponent(env.BUNQME_USER)}/${PLANS[plan].price}/${desc}`, 303);
  }
  return Response.redirect(back + '&failed=1', 303);
}

async function paypalReturn(url, env) {
  const lang = HAND[url.searchParams.get('lang')] ? url.searchParams.get('lang') : 'en';
  const orderId = url.searchParams.get('token');
  const pay = orderId ? await env.DB.prepare('SELECT * FROM payments WHERE id = ? AND provider = ?').bind(orderId, 'paypal').first() : null;
  if (!pay || !paypalReady(env)) return Response.redirect(`${url.origin}/${lang}/activate`, 303);
  const back = `${url.origin}/${lang}/activate?code=${pay.code}`;
  const { base, token } = await paypalToken(env);
  const r = await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
  });
  const res = await r.json().catch(() => ({}));
  const cap = res?.purchase_units?.[0]?.payments?.captures?.[0];
  const plan = PLANS[pay.plan] ? pay.plan : 'life';
  const ok = res.status === 'COMPLETED' && cap?.amount?.value === PLANS[plan].price && cap?.amount?.currency_code === 'EUR';
  if (ok) {
    await activate(env, pay.code, 'paypal', orderId, plan);
    return Response.redirect(back + '&paid=1', 303);
  }
  await env.DB.prepare('UPDATE payments SET status = ?, updated_at = ?, detail = ? WHERE id = ?')
    .bind('failed', Date.now(), JSON.stringify({ status: res.status || r.status }), orderId).run();
  return Response.redirect(back + '&failed=1', 303);
}

// bunq-callback: bunq stuurt een melding bij elke binnenkomende betaling. Beveiligd met een geheim pad-token;
// we zoeken de activatiecode in de omschrijving en controleren het bedrag.
async function bunqCallback(req, env, url) {
  if (!env.BUNQ_CALLBACK_SECRET || !safeEqual(url.searchParams.get('k') || '', env.BUNQ_CALLBACK_SECRET)) return new Response('no', { status: 403 });
  const body = await req.json().catch(() => null);
  const p = body?.NotificationUrl?.object?.Payment;
  if (!p) return new Response('ok');
  const amount = Number(p.amount?.value);
  const desc = String(p.description || '').toUpperCase();
  // alle kandidaten (XXXX-XXXX of XXXXXXXX als los woord) proberen; «ULTIMATE» is geen code
  let code = null, row = null;
  for (const mm of desc.matchAll(/\b([A-Z2-9]{4})-?([A-Z2-9]{4})\b/g)) {
    const c = `${mm[1]}-${mm[2]}`;
    row = await getByCode(env, c);
    if (row) { code = c; break; }
  }
  // plan uit de omschrijving; anders het duurste plan dat het bedrag dekt
  let plan = (desc.match(/\b(6M|1Y|LIFE)\b/) || [])[1];
  plan = plan ? plan.toLowerCase() : null;
  if (!plan || amount < Number(PLANS[plan].price)) {
    plan = PLAN_IDS.filter((x) => amount >= Number(PLANS[x].price)).sort((x, y) => Number(PLANS[y].price) - Number(PLANS[x].price))[0] || null;
  }
  if (code && plan && p.amount?.currency === 'EUR') {
    {
      const id = 'bunq_' + p.id;
      await addPayment(env, { id, code, provider: 'bunq', status: 'paid', detail: { bunqId: p.id, amount }, plan });
      await activate(env, code, 'bunq', id, plan);
    }
  }
  return new Response('ok');
}

// ---------- instellen met de telefoon (relay) ----------
const SETUP_TTL = 10 * 60 * 1000;
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const PHONE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'" };

async function setupCreate(req, env) {
  const raw = await req.text();
  if (raw.length > 64 * 1024) return json({ error: 'too_big' }, 413);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: 'bad_json' }, 400); }
  const now = Date.now();
  await env.DB.prepare('DELETE FROM setup_sessions WHERE expires < ?').bind(now).run();
  const id = randHex(9), secret = randHex(16);
  const state = { labels: b.labels || {}, prefill: b.prefill || {}, fields: Array.isArray(b.settings) ? b.settings : [] };
  // nooit wachtwoorden of sleutels in de pagina-staat
  delete state.prefill.pass; delete state.prefill.osKey; delete state.prefill.osPass;
  await env.DB.prepare('INSERT INTO setup_sessions (id, secret_hash, state, inbox, expires) VALUES (?,?,?,?,?)')
    .bind(id, await sha256(secret), JSON.stringify(state), '[]', now + SETUP_TTL).run();
  return json({ id, secret, url: `${env.SITE_URL}/s/${id}`, ttl: SETUP_TTL });
}

async function setupSession(env, id) {
  if (!/^[0-9a-f]{18}$/.test(id)) return null;
  const row = await env.DB.prepare('SELECT * FROM setup_sessions WHERE id = ?').bind(id).first();
  if (!row || row.expires < Date.now()) return null;
  return row;
}

async function setupPoll(req, env, id, url) {
  const row = await setupSession(env, id);
  if (!row) return json({ error: 'expired' }, 410);
  if (!safeEqual(await sha256(url.searchParams.get('k') || ''), row.secret_hash)) return json({ error: 'forbidden' }, 403);
  if (req.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM setup_sessions WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  const items = JSON.parse(row.inbox || '[]');
  if (items.length) await env.DB.prepare("UPDATE setup_sessions SET inbox = '[]' WHERE id = ?").bind(id).run();
  return json({ items, expires: row.expires });
}

async function setupPage(req, env, id, isMore) {
  const row = await setupSession(env, id);
  const L = phonePage.DEFAULT_LABELS;
  if (!row) {
    return new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body style="font-family:system-ui;background:#0b0908;color:#f6f1ec;padding:24px"><p>${phonePage.esc(L.expired)}</p></body></html>`, { status: 410, headers: PHONE_HEADERS });
  }
  const state = JSON.parse(row.state);
  const base = `/s/${id}`, more = base + '/more';
  const moreUrl = state.fields.length ? more : '';
  const expires = Date.now() + SETUP_TTL;
  if (req.method === 'GET') {
    await env.DB.prepare('UPDATE setup_sessions SET expires = ? WHERE id = ?').bind(expires, id).run();
    const html = isMore ? phonePage.morePage(state.labels, state.fields, null, false, base) : phonePage.page(state.labels, state.prefill, null, false, moreUrl);
    return new Response(html, { headers: PHONE_HEADERS });
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await req.text();
  if (body.length > 16 * 1024) return new Response('Too big', { status: 413 });
  const r = phonePage.handleForm(state, isMore, phonePage.parseForm(body), { base, more });
  const inbox = JSON.parse(row.inbox || '[]');
  if (r.config) inbox.push(r.config);
  await env.DB.prepare('UPDATE setup_sessions SET state = ?, inbox = ?, expires = ? WHERE id = ?')
    .bind(JSON.stringify(r.state), JSON.stringify(inbox.slice(-10)), expires, id).run();
  return new Response(r.html, { headers: PHONE_HEADERS });
}

// ---------- taal ----------
function pickLang(req, url) {
  const first = url.pathname.split('/')[1];
  if (ALL_LANGS.includes(first)) return { lang: first, explicit: true };
  const cookie = (req.headers.get('cookie') || '').match(/(?:^|;\s*)lang=([a-z]{2})/);
  if (cookie && ALL_LANGS.includes(cookie[1])) return { lang: cookie[1], explicit: false };
  const al = (req.headers.get('accept-language') || '').toLowerCase().split(',')
    .map((p) => { const [t, q] = p.trim().split(';q='); return { t: t.split('-')[0], q: q ? Number(q) : 1 }; })
    .sort((a, b) => b.q - a.q);
  for (const { t } of al) if (ALL_LANGS.includes(t)) return { lang: t, explicit: false };
  return { lang: 'en', explicit: false };
}

const pending = new Set();
async function srcStrings() {
  const src = { ...en };
  delete src['lang.name'];
  return { src, srcHash: (await sha256(JSON.stringify(src))).slice(0, 16) };
}

// Eerste bezoeker in een nieuwe taal krijgt meteen Engels; de vertaling wordt op de achtergrond gemaakt
// en bewaard, zodat de volgende keer de vertaalde pagina komt.
async function strings(env, lang, ctx) {
  if (HAND[lang]) return { t: HAND[lang], machine: false };
  const { srcHash } = await srcStrings();
  try {
    const hit = await env.DB.prepare('SELECT json FROM translations WHERE lang = ? AND src_hash = ?').bind(lang, srcHash).first();
    if (hit) return { t: { ...en, ...JSON.parse(hit.json), 'lang.name': AUTO_LANGS[lang] }, machine: true };
  } catch {}
  if (env.AI && ctx && !pending.has(lang)) {
    pending.add(lang);
    ctx.waitUntil(translateAndStore(env, lang).catch((e) => console.error('translate', lang, String(e))).finally(() => pending.delete(lang)));
  }
  return { t: en, machine: false, fallback: true };
}

// Workers (gratis plan) mogen max. 50 subverzoeken per bezoek doen. Daarom vertalen we per bezoek
// hooguit 40 teksten en bewaren we tussenstanden; na een paar bezoeken is de taal compleet.
const CHUNK = 40;
async function translateAndStore(env, lang) {
  const { src, srcHash } = await srcStrings();
  const keys = Object.keys(src);
  const partKey = srcHash + ':part';
  const prev = await env.DB.prepare('SELECT json FROM translations WHERE lang = ? AND src_hash = ?').bind(lang, partKey).first();
  const out = prev ? JSON.parse(prev.json) : {};
  const todo = keys.filter((k) => !(k in out)).slice(0, CHUNK);
  let firstErr = null;
  const batch = 10;
  for (let i = 0; i < todo.length; i += batch) {
    const part = todo.slice(i, i + batch);
    await Promise.all(part.map((k) => {
      const text = src[k].replace(/\{(\w+)\}/g, '[[$1]]');
      return env.AI.run('@cf/meta/m2m100-1.2b', { text, source_lang: 'en', target_lang: lang })
        .then((r) => {
          if (!r || !r.translated_text) return;
          let v = String(r.translated_text).replace(/\[\[\s*(\w+)\s*\]\]/g, '{$1}');
          for (const ph of src[k].match(/\{\w+\}/g) || []) if (!v.includes(ph)) v = src[k];
          out[k] = v;
        })
        .catch((e) => { firstErr = firstErr || String(e); });
    }));
  }
  const left = keys.filter((k) => !(k in out)).length;
  console.log('translate', lang, keys.length - left, '/', keys.length, firstErr || '');
  if (left === 0) {
    await env.DB.batch([
      env.DB.prepare('INSERT OR REPLACE INTO translations (lang, src_hash, json, created_at) VALUES (?,?,?,?)').bind(lang, srcHash, JSON.stringify(out), Date.now()),
      env.DB.prepare('DELETE FROM translations WHERE lang = ? AND src_hash = ?').bind(lang, partKey),
    ]);
  } else {
    await env.DB.prepare('INSERT OR REPLACE INTO translations (lang, src_hash, json, created_at) VALUES (?,?,?,?)')
      .bind(lang, partKey, JSON.stringify(out), Date.now()).run();
  }
}

function fmt(s, vars) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

// ---------- pagina's ----------
const ICONS = {
  live: '<path d="M4 7h16v10H4z"/><path d="M9 3l3 4 3-4"/>',
  vod: '<rect x="4" y="4" width="7" height="10" rx="1.5"/><rect x="13" y="4" width="7" height="10" rx="1.5"/><path d="M4 18h16"/>',
  subs: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 13h4M13 13h4M7 16h7"/>',
  trakt: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  lang: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

function layout({ t, lang, machine, env, path, title, body, url }) {
  const L = (p) => `/${lang}${p}`;
  const v = { email: env.SUPPORT_EMAIL };
  const langOpts = [...HAND_LANGS.map((l) => [l, HAND[l]['lang.name']]), ...Object.entries(AUTO_LANGS)]
    .map(([l, n]) => `<option value="${l}"${l === lang ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const alternates = HAND_LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${env.SITE_URL}/${l}${path}">`).join('');
  const nav = [['/', 'nav.home'], ['/download', 'nav.download'], ['/activate', 'nav.activate'], ['/support', 'nav.support']]
    .map(([p, k]) => `<a href="${L(p === '/' ? '/' : p)}"${path === p ? ' aria-current="page"' : ''}>${esc(t[k])}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${RTL.has(lang) ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title || t['meta.title'])}</title>
<meta name="description" content="${esc(t['meta.description'])}">
<meta name="theme-color" content="#0d0b0a">
<link rel="icon" href="/img/icon.png">
<link rel="canonical" href="${env.SITE_URL}/${lang}${path}">
${alternates}
<link rel="stylesheet" href="/site.css">
</head>
<body>
<header class="top">
  <a class="brand" href="${L('/')}"><img src="/img/icon.png" alt="" width="36" height="36"><span>Ultimate <b>IPTV</b></span></a>
  <nav>${nav}</nav>
  <form class="langpick" action="/lang" method="get">
    <label class="sr" for="lp">${esc(t['nav.language'])}</label>
    <select id="lp" name="l" onchange="this.form.submit()">${langOpts}</select>
    <input type="hidden" name="p" value="${esc(path)}">
    <noscript><button>OK</button></noscript>
  </form>
</header>
<main>${body}</main>
<footer>
  <div class="foot-links"><a href="${L('/privacy')}">${esc(t['footer.privacy'])}</a><a href="${L('/terms')}">${esc(t['footer.terms'])}</a><a href="${L('/support')}">${esc(t['footer.support'])}</a><a href="${L('/source')}">${esc(t['footer.source'])}</a></div>
  <p>${esc(t['footer.note'])}</p>
  ${machine ? `<p class="machine">${esc(t['footer.machine'])} ${esc(t['footer.official'])} <a href="/en${path}">English</a> · <a href="/nl${path}">Nederlands</a></p>` : ''}
  <p class="copy">© ${new Date().getFullYear()} ${esc(env.OWNER_NAME)} · ${esc(v.email)}</p>
</footer>
</body>
</html>`;
}

function priceVars(lang) {
  const m = (p) => money(lang, PLANS[p].price);
  return { from: m('6m'), life: m('life'), p6: m('6m'), p1y: m('1y'), plife: m('life') };
}

function planCards(t, lang, { selectable = false, selected = '1y' } = {}) {
  return `<div class="plans">${PLAN_IDS.map((p) => {
    const price = money(lang, PLANS[p].price);
    const monthly = PLANS[p].days ? money(lang, (Number(PLANS[p].price) / (PLANS[p].days / 30.44)).toFixed(2)) : null;
    const tag = p === '1y' ? `<span class="pop">${esc(t['plan.popular'])}</span>` : '';
    const sub = monthly ? `<span class="pill">${esc(fmt(t['plan.month'], { x: monthly }))}</span>` : `<span class="pill ok">✓ ${esc(t['plan.once'])}</span>`;
    const inner = `${tag}<span class="pname">${esc(t[`plan.${p}`])}</span><span class="pprice">${esc(price)} <small>${esc(t[`plan.${p}.per`])}</small></span>${sub}`;
    return selectable
      ? `<label class="plan${p === '1y' ? ' hot' : ''}"><input type="radio" name="plan" value="${p}"${p === selected ? ' checked' : ''}>${inner}</label>`
      : `<div class="plan${p === '1y' ? ' hot' : ''}">${inner}<a class="btn${p === '1y' ? ' primary' : ''}" href="/${lang}/activate">${esc(fmt(t['plan.cta'], { plan: t[`plan.${p}`] }))}</a></div>`;
  }).join('')}</div>`;
}

function faqList(t, lang, nums) {
  const v = { ...priceVars(lang) };
  return `<div class="faq">${nums.map((n) => `<details><summary>${esc(t[`faq.q${n}`])}</summary><p>${esc(fmt(t[`faq.a${n}`], v))}</p></details>`).join('')}</div>`;
}

function homePage(t, lang, env) {
  const v = priceVars(lang);
  const L = (p) => `/${lang}${p}`;
  const feats = ['live', 'vod', 'subs', 'trakt', 'phone', 'lang']
    .map((k) => `<article class="feat"><div class="fi">${icon(k)}</div><h3>${esc(t[`f.${k}.title`])}</h3><p>${esc(t[`f.${k}.text`])}</p></article>`).join('');
  const steps = [1, 2, 3].map((n) => `<li><span class="num">${n}</span><h3>${esc(t[`step${n}.title`])}</h3><p>${esc(fmt(t[`step${n}.text`], v))}</p></li>`).join('');
  return `
<section class="hero">
  <div class="hero-txt">
    <p class="kicker">${esc(t['hero.kicker'])}</p>
    <h1>${esc(t['hero.title'])}</h1>
    <p class="lead">${esc(t['hero.text'])}</p>
    <div class="cta"><a class="btn primary" href="${L('/download')}">${esc(t['nav.download'])}</a><a class="btn" href="${L('/activate')}">${esc(t['hero.cta2'])}</a></div>
    <p class="small">${esc(fmt(t['hero.price'], v))}</p>
  </div>
  <div class="hero-shot"><div class="tv"><img src="/img/screen-home.jpg" alt="" loading="eager" width="1280" height="720"></div></div>
</section>
<section class="block disc"><div class="card"><h3>${esc(t['disc.title'])}</h3><p>${esc(t['disc.text'])}</p></div></section>
<section class="block"><h2>${esc(t['features.title'])}</h2><div class="feats">${feats}</div></section>
<section class="block shots">
  <div class="tv"><img src="/img/screen-movies.jpg" alt="" loading="lazy" width="1280" height="720"></div>
  <div class="tv"><img src="/img/screen-episodes.jpg" alt="" loading="lazy" width="1280" height="720"></div>
</section>
<section class="block own"><h2>${esc(t['own.title'])}</h2><p>${esc(t['own.text'])}</p></section>
<section class="block"><h2>${esc(t['steps.title'])}</h2><ol class="steps">${steps}</ol></section>
<section class="block price" id="price">
  <h2>${esc(t['price.title'])}</h2>
  <p class="center small">${esc(t['price.sub'])}</p>
  ${planCards(t, lang)}
  <ul class="checks">${[1, 2, 3, 4].map((n) => `<li>${esc(t[`price.l${n}`])}</li>`).join('')}</ul>
</section>
<section class="block narrow"><h2>${esc(t['home.faq'])}</h2>${faqList(t, lang, [5, 1, 6, 3])}
  <p class="center"><a href="${L('/support')}">${esc(t['faq.more'])} →</a></p></section>`;
}

// Windows-installer: te groot voor één websitebestand (max. 25 MB), daarom in stukken in public/dl/win/
// (manifest.json + part-0, part-1, …); de Worker plakt ze bij het downloaden weer aan elkaar.
async function winManifest(env, url) {
  try {
    const r = await env.ASSETS.fetch(new Request(new URL('/dl/win/manifest.json', url)));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function downloadPage(t, lang, env, url) {
  const m = await winManifest(env, url);
  const win = m
    ? `<a class="btn primary" href="/download/windows">${esc(t['dl.win.btn'])}</a>
       <p class="small">${esc(fmt(t['dl.win.size'], { v: m.version, mb: Math.round(m.size / 1048576) }))}</p>
       <p class="note">${esc(t['dl.win.note'])}</p><p class="small">${esc(t['dl.win.keys'])}</p>`
    : `<p class="note">${esc(t['dl.win.soon'])}</p>`;
  return `<section class="block narrow">
  <h1>${esc(t['dl.title'])}</h1><p class="lead">${esc(t['dl.text'])}</p>
  <div class="card"><h2>${esc(t['dl.win.title'])}</h2><p>${esc(t['dl.win.text'])}</p>${win}</div>
  <div class="card"><h2>${esc(t['dl.lg.title'])}</h2><p>${esc(t['dl.lg.text'])}</p>
    <ol class="list">${[1, 2, 3, 4].map((n) => `<li>${esc(t[`install.lg.s${n}`])}</li>`).join('')}</ol></div>
  <div class="card"><h2>${esc(t['dl.samsung.title'])}</h2><p>${esc(t['dl.samsung.text'])}</p></div>
  <p class="small center">${esc(t['dl.trial'])}</p>
</section>`;
}

async function downloadWindows(env, url, ctx) {
  const m = await winManifest(env, url);
  if (!m) return new Response('Not available yet', { status: 404 });
  const { readable, writable } = new TransformStream();
  const pump = (async () => {
    for (let i = 0; i < m.parts; i++) {
      const r = await env.ASSETS.fetch(new Request(new URL(`/dl/win/part-${i}`, url)));
      if (!r.ok || !r.body) { await writable.abort(new Error('part ' + i)); return; }
      await r.body.pipeTo(writable, { preventClose: true });
    }
    await writable.close();
  })();
  ctx.waitUntil(pump.catch(() => {}));
  return new Response(readable, { headers: { 'content-type': 'application/vnd.microsoft.portable-executable',
    'content-disposition': `attachment; filename="${m.file}"`, 'content-length': String(m.size), 'cache-control': 'no-store' } });
}

const SOURCE_ZIP = '/source/ultimate-iptv-1.8.0-source.zip';
function sourcePage(t) {
  return `<section class="block narrow"><h1>${esc(t['src.title'])}</h1><p class="lead">${esc(t['src.text'])}</p>
    <p><a class="btn primary" href="${SOURCE_ZIP}" download>${esc(t['src.btn'])}</a></p><p class="small">${esc(t['src.note'])}</p></section>`;
}

function installPage(t) {
  return `
<section class="block narrow">
  <h1>${esc(t['install.title'])}</h1>
  <div class="card"><h2>${esc(t['install.lg.title'])}</h2>
    <ol class="list">${[1, 2, 3, 4].map((n) => `<li>${esc(t[`install.lg.s${n}`])}</li>`).join('')}</ol>
    <p class="note">${esc(t['install.lg.note'])}</p>
  </div>
  <div class="card muted"><h2>${esc(t['install.samsung.title'])}</h2><p>${esc(t['install.samsung.text'])}</p></div>
</section>`;
}

async function activatePage(t, lang, env, url) {
  const termsLink = `<a href="/${lang}/terms">${esc(t['footer.terms'].toLowerCase())}</a>`;
  const raw = url.searchParams.get('code');
  const code = normCode(raw);
  const row = code ? await getByCode(env, code) : null;
  const msg = url.searchParams.has('paid') ? `<p class="ok">${esc(t['act.paid'])}</p>`
    : url.searchParams.has('failed') ? `<p class="err">${esc(t['act.failed'])}</p>` : '';
  const form = `
  <form class="codeform" method="get" action="/${lang}/activate">
    <label for="code">${esc(t['act.code'])}</label>
    <div class="row"><input id="code" name="code" value="${esc(code || raw || '')}" placeholder="${esc(t['act.code.ph'])}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" required>
    <button class="btn primary">${esc(t['act.check'])}</button></div>
  </form>`;
  let result = '';
  if (raw && !row) result = `<p class="err">${esc(t['act.notfound'])}</p>`;
  if (!row) result += `<h2 class="mt">${esc(t['price.title'])}</h2><p class="small">${esc(t['price.sub'])}</p>${planCards(t, lang)}`;
  if (row) {
    const lv = licenceView(row);
    const date = lv.paidUntil ? new Date(lv.paidUntil).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const st = lv.status === 'active' ? (lv.plan === 'life' ? t['act.status.active'] : fmt(t['act.status.until'], { date }))
      : lv.status === 'expired' ? (lv.ended === 'plan' ? t['act.status.ended'] : t['act.status.expired'])
      : lv.daysLeft <= 1 ? t['act.status.trial1'] : fmt(t['act.status.trial'], { days: lv.daysLeft });
    const info = `<dl class="lic"><div><dt>${esc(t['act.code'])}</dt><dd class="mono">${esc(row.code)}</dd></div>
      <div><dt>${esc(t['act.device'])}</dt><dd>${esc(row.model || row.platform || 'TV')}</dd></div>
      <div><dt>${esc(t['act.status'])}</dt><dd class="st-${lv.status}">${esc(st)}</dd></div></dl>`;
    if (lv.status === 'active' && lv.plan === 'life') {
      result = `<div class="card">${info}<p class="ok">${esc(t['act.active.text'])}</p></div>`;
    } else {
      const btns = [];
      const hidden = `<input type="hidden" name="code" value="${esc(row.code)}"><input type="hidden" name="lang" value="${lang}">`;
      if (idealReady(env)) btns.push(`<button class="btn primary" name="method" value="ideal">${esc(t['act.pay.ideal'])}</button>`);
      if (paypalReady(env)) btns.push(`<button class="btn" name="method" value="paypal">${esc(t['act.pay.paypal'])}</button>`);
      if (env.MODE === 'test') btns.push(`<button class="btn test" name="method" value="test">${esc(t['act.pay.test'])}</button>`);
      const active = lv.status === 'active';
      const pay = btns.length
        ? `<form method="post" action="/pay/start">${hidden}
             <fieldset class="planpick"><legend class="sr">${esc(t['act.pay.choose'])}</legend>${planCards(t, lang, { selectable: true, selected: active ? 'life' : '1y' })}</fieldset>
             <div class="paybtns">${btns.join('')}</div></form>
           ${env.MODE === 'test' ? `<p class="note">${esc(t['act.pay.testnote'])}</p>` : ''}
           ${idealReady(env) ? `<p class="note">${esc(t['act.ideal.text'])}</p>` : ''}
           <p class="small">${esc(t['act.terms']).replace('{terms}', termsLink)}</p>`
        : `<p class="note">${esc(t['act.pay.unavailable'])}</p>`;
      result = `<div class="card">${info}${active ? `<p class="ok">${esc(t['act.active.text'])}</p>` : ''}
        <h2>${esc(active ? t['act.pay.extend'] : t['act.pay.title'])}</h2><p>${esc(t['act.pay.text'])}</p>${pay}</div>`;
    }
  }
  return `<section class="block narrow"><h1>${esc(t['act.title'])}</h1><p class="lead">${esc(t['act.text'])}</p>${msg}${form}${result}</section>`;
}

function supportPage(t, env, lang) {
  const email = `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>`;
  return `<section class="block narrow"><h1>${esc(t['support.title'])}</h1>
    <p class="lead">${esc(t['support.text']).replace('{email}', email)}</p>
    <h2>${esc(t['support.faq'])}</h2>${faqList(t, lang, [8, 7, 6, 5, 1, 2, 3, 4])}
    <div class="card"><h3>${esc(t['disc.title'])}</h3><p>${esc(t['disc.text'])}</p></div></section>`;
}

function legalPage(kind, lang, env) {
  const l = lang === 'nl' ? 'nl' : 'en';
  const doc = legal[kind][l](env);
  return `<section class="block narrow legal">${doc}</section>`;
}

// ---------- beheer ----------
// Alles onder /admin/api/ vraagt de ADMIN_TOKEN (Authorization: Bearer …). De pagina /admin zelf is leeg zonder token.
async function admin(req, env, url) {
  const auth = req.headers.get('authorization') || '';
  const tok = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_TOKEN || !safeEqual(tok, env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const code = normCode(body.code);
  const path = url.pathname;

  if (path === '/admin/api/devices') {
    const q = String(url.searchParams.get('q') || '').trim();
    const like = '%' + q.replace(/[%_]/g, '') + '%';
    const r = await env.DB.prepare(`SELECT d.code, d.platform, d.model, d.app_version, d.created_at, d.trial_ends, d.activated_at, d.activated_by, d.plan, d.paid_until,
        d.last_seen, d.note,
        (SELECT provider || ':' || status FROM payments p WHERE p.code = d.code ORDER BY p.updated_at DESC LIMIT 1) AS last_payment
      FROM devices d
      WHERE ? = '' OR d.code LIKE ? OR IFNULL(d.model,'') LIKE ? OR IFNULL(d.note,'') LIKE ?
      ORDER BY d.created_at DESC LIMIT 1000`).bind(q, like, like, like).all();
    const now = Date.now();
    const rows = r.results.map((d) => { const lv = licenceView(d, now); return { ...d, status: lv.status, ended: lv.ended, plan: lv.plan }; });
    const stats = await env.DB.prepare(`SELECT COUNT(*) AS total,
        SUM(CASE WHEN activated_at IS NOT NULL AND (paid_until IS NULL OR paid_until > ?1) THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN activated_at IS NULL AND trial_ends > ?1 THEN 1 ELSE 0 END) AS trial,
        SUM(CASE WHEN (activated_at IS NULL AND trial_ends <= ?1) OR (activated_at IS NOT NULL AND paid_until <= ?1) THEN 1 ELSE 0 END) AS expired,
        (SELECT COUNT(*) FROM payments WHERE status = 'paid' AND provider IN ('paypal','bunq')) AS paid_real
      FROM devices`).bind(now).first();
    return json({ rows, stats, mode: env.MODE, plans: PLANS });
  }
  if (!code) return json({ error: 'bad_code' }, 400);
  const row = await getByCode(env, code);
  if (!row) return json({ error: 'not_found' }, 404);

  if (path === '/admin/api/update' && req.method === 'POST') {
    const stmts = [];
    if (body.plan === 'none' || body.paid === false) {
      stmts.push(env.DB.prepare('UPDATE devices SET activated_at = NULL, activated_by = NULL, plan = NULL, paid_until = NULL WHERE code = ?').bind(code));
    } else if (PLANS[body.plan] || body.paid === true) {
      const plan = PLANS[body.plan] ? body.plan : 'life';
      // admin kiest een nieuw abonnement vanaf vandaag (niet optellen bij een lopend)
      const until = plan === 'life' ? null : Date.now() + PLANS[plan].days * DAY;
      stmts.push(env.DB.prepare('UPDATE devices SET activated_at = ?, activated_by = ?, plan = ?, paid_until = ? WHERE code = ?')
        .bind(Date.now(), 'admin', plan, until, code));
    }
    if (typeof body.note === 'string') stmts.push(env.DB.prepare('UPDATE devices SET note = ? WHERE code = ?').bind(body.note.slice(0, 200) || null, code));
    if (Number.isFinite(body.extendDays) && body.extendDays !== 0) {
      const days = Math.max(-365, Math.min(365, Math.round(body.extendDays)));
      stmts.push(env.DB.prepare('UPDATE devices SET trial_ends = MAX(trial_ends, ?) + ? WHERE code = ?').bind(days > 0 ? Date.now() : 0, days * DAY, code));
    }
    if (!stmts.length) return json({ error: 'nothing' }, 400);
    await env.DB.batch(stmts);
    return json({ ok: true, device: licenceView(await getByCode(env, code)) });
  }
  if (path === '/admin/api/delete' && req.method === 'POST') {
    await env.DB.prepare('DELETE FROM devices WHERE code = ?').bind(code).run();
    return json({ ok: true });
  }
  return json({ error: 'not_found' }, 404);
}

// ---------- router ----------
const SEC_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'unsafe-inline'; form-action 'self' https://bunq.me https://www.paypal.com https://www.sandbox.paypal.com; frame-ancestors 'none'",
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (url.hostname.startsWith('www.')) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
    try {
      if (req.method === 'OPTIONS' && p.startsWith('/api/')) {
        return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,DELETE', 'access-control-allow-headers': 'content-type' } });
      }
      if (p === '/api/v1/register' && req.method === 'POST') return apiRegister(req, env);
      if (p === '/api/v1/status') return apiStatus(url, env);
      if (p === '/api/v1/health') return json({ ok: true, mode: env.MODE });
      if (p === '/download/windows') return downloadWindows(env, url, ctx);
      if (p === '/api/v1/setup' && req.method === 'POST') return setupCreate(req, env);
      let sm = p.match(/^\/api\/v1\/setup\/([0-9a-f]+)$/);
      if (sm) return setupPoll(req, env, sm[1], url);
      sm = p.match(/^\/s\/([0-9a-f]+)(\/more)?\/?$/);
      if (sm) return setupPage(req, env, sm[1], !!sm[2]);
      if (p === '/pay/start' && req.method === 'POST') return payStart(req, env, url);
      if (p === '/pay/paypal/return') return paypalReturn(url, env);
      if (p === '/pay/bunq/callback' && req.method === 'POST') return bunqCallback(req, env, url);
      if (p.startsWith('/admin/api/')) return admin(req, env, url);
      if (p === '/admin' || p === '/admin/') {
        return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
          'x-robots-tag': 'noindex, nofollow', ...SEC_HEADERS } });
      }

      if (p === '/lang') {
        const l = url.searchParams.get('l');
        const to = (url.searchParams.get('p') || '/').replace(/[^a-z/]/g, '') || '/';
        if (!ALL_LANGS.includes(l)) return Response.redirect(url.origin + '/', 302);
        return new Response(null, { status: 302, headers: { location: `/${l}${to === '/' ? '/' : to}`, 'set-cookie': `lang=${l}; Path=/; Max-Age=31536000; SameSite=Lax; Secure` } });
      }
      // Korte link vanaf de tv: /activate?code=… → in de juiste taal.
      const { lang, explicit } = pickLang(req, url);
      const rest = explicit ? '/' + p.split('/').slice(2).join('/') : p;
      const route = rest.replace(/\/+$/, '') || '/';
      const pages = ['/', '/download', '/install', '/activate', '/support', '/privacy', '/terms', '/source'];
      if (!pages.includes(route)) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
      if (!explicit) return Response.redirect(`${url.origin}/${lang}${route === '/' ? '/' : route}${url.search}`, 302);

      const { t, machine } = await strings(env, lang, ctx);
      let body;
      if (route === '/') body = homePage(t, lang, env);
      else if (route === '/install') body = installPage(t);
      else if (route === '/download') body = await downloadPage(t, lang, env, url);
      else if (route === '/source') body = sourcePage(t);
      else if (route === '/activate') body = await activatePage(t, lang, env, url);
      else if (route === '/support') body = supportPage(t, env, lang);
      else body = legalPage(route.slice(1), lang, env);
      const title = route === '/' ? null : `${route === '/privacy' ? t['footer.privacy'] : route === '/terms' ? t['footer.terms'] : route === '/source' ? t['src.title'] : t[`nav.${route.slice(1)}`] || t['install.title']} — Ultimate IPTV`;
      const html = layout({ t, lang, machine, env, path: route, title, body, url });
      return new Response(html, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': route === '/activate' || !HAND[lang] && !machine ? 'no-store' : 'public, max-age=300', 'content-language': lang, vary: 'accept-language, cookie', ...SEC_HEADERS },
      });
    } catch (e) {
      console.error(e && e.stack || e);
      return p.startsWith('/api/') ? json({ error: 'server' }, 500) : new Response('Er ging iets mis / Something went wrong', { status: 500 });
    }
  },
};

export const _test = { normCode, newCode, licenceView, pickLang, fmt };
