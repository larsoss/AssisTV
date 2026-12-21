// bunq koppelen aan de website: bunq stuurt bij elke binnenkomende betaling een melding naar
// https://ultimateiptvapp.com/pay/bunq/callback?k=<geheim>; de website activeert dan de tv.
//
//   cd site && node tools/bunq-setup.js
//
// - De API-sleutel wordt verborgen gevraagd, alleen gebruikt om de melding in te stellen en NIET bewaard.
// - Het callback-geheim gaat als Cloudflare-secret (BUNQ_CALLBACK_SECRET) naar de Worker (via wrangler).
// - Daarna verschijnt de iDEAL-knop op de activatiepagina (bunq.me/<BUNQME_USER> uit wrangler.toml).
'use strict';
const crypto = require('crypto');
const https = require('https');
const readline = require('readline');
const { spawnSync } = require('child_process');

const API = 'api.bunq.com';
const CALLBACK = 'https://ultimateiptvapp.com/pay/bunq/callback?k=';

function ask(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, (a) => { rl.close(); resolve(a.trim()); });
  });
}

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = function (s) { if (s.indexOf(q) === 0) rl.output.write(s); else rl.output.write(s.replace(/[^\r\n]/g, '*')); };
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a.trim()); });
  });
}

function request(method, path, body, headers, key) {
  const data = body ? JSON.stringify(body) : '';
  const h = Object.assign({
    'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'User-Agent': 'UltimateIPTV-setup/1.0',
    'X-Bunq-Language': 'en_US', 'X-Bunq-Region': 'nl_NL', 'X-Bunq-Geolocation': '0 0 0 0 000',
    'X-Bunq-Client-Request-Id': crypto.randomUUID()
  }, headers || {});
  if (key && data) h['X-Bunq-Client-Signature'] = crypto.sign('sha256', Buffer.from(data), key).toString('base64');
  return new Promise((resolve, reject) => {
    const req = https.request({ host: API, path: '/v1' + path, method, headers: h }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(b); } catch (e) { /* leeg */ }
        if (res.statusCode >= 300) reject(new Error(method + ' ' + path + ' → ' + res.statusCode + ' ' + JSON.stringify(j.Error || j).slice(0, 300)));
        else resolve(j.Response || []);
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const pick = (arr, type) => (arr.find((x) => x[type]) || {})[type];

(async () => {
  const apiKey = process.env.BUNQ_API_KEY || await askHidden('bunq API-sleutel (wordt niet getoond en niet bewaard): ');
  if (!/^[a-z0-9]{30,}$/i.test(apiKey)) { console.error('Dat lijkt geen bunq API-sleutel.'); process.exit(1); }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pub = publicKey.export({ type: 'spki', format: 'pem' });

  console.log('1/5 installatie…');
  const inst = await request('POST', '/installation', { client_public_key: pub });
  const instToken = pick(inst, 'Token').token;

  console.log('2/5 apparaat registreren…');
  await request('POST', '/device-server', { description: 'Ultimate IPTV website', secret: apiKey, permitted_ips: ['*'] },
    { 'X-Bunq-Client-Authentication': instToken }, privateKey);

  console.log('3/5 sessie…');
  const sess = await request('POST', '/session-server', { secret: apiKey }, { 'X-Bunq-Client-Authentication': instToken }, privateKey);
  const token = pick(sess, 'Token').token;
  const user = pick(sess, 'UserPerson') || pick(sess, 'UserCompany') || pick(sess, 'UserApiKey');
  const userId = user.id;
  const auth = { 'X-Bunq-Client-Authentication': token };

  console.log('4/5 rekeningen…');
  const accs = await request('GET', `/user/${userId}/monetary-account`, null, auth);
  const active = accs.map((a) => a[Object.keys(a)[0]]).filter((a) => a.status === 'ACTIVE');
  const iban = (a) => ((a.alias || []).find((x) => x.type === 'IBAN') || {}).value || '';
  active.forEach((a, i) => console.log('   ' + (i + 1) + '. ' + (a.description || 'rekening') + '  ' + iban(a)));
  // alleen meldingen van de IPTV-rekening, niet van je privérekeningen
  let acc = active.filter((a) => /iptv/i.test(a.description || ''));
  if (acc.length !== 1) {
    if (!process.stdin.isTTY) { console.error('Meerdere/geen IPTV-rekeningen gevonden; draai het script interactief.'); process.exit(1); }
    const n = parseInt(await ask('Op welke rekening komen de betalingen binnen? Nummer: '), 10);
    acc = active[n - 1] ? [active[n - 1]] : [];
  }
  if (!acc.length) { console.error('Geen rekening gekozen.'); process.exit(1); }
  console.log('   → ' + acc[0].description + '  ' + iban(acc[0]));

  console.log('5/5 betaalmeldingen van die rekening naar de website…');
  const secret = crypto.randomBytes(24).toString('hex');
  await request('POST', `/user/${userId}/monetary-account/${acc[0].id}/notification-filter-url`,
    { notification_filters: [{ category: 'MUTATION', notification_target: CALLBACK + secret }] }, auth, privateKey);

  console.log('Geheim naar Cloudflare (BUNQ_CALLBACK_SECRET)…');
  const r = spawnSync('npx', ['wrangler', 'secret', 'put', 'BUNQ_CALLBACK_SECRET'], { input: secret, stdio: ['pipe', 'inherit', 'inherit'], shell: process.platform === 'win32' });
  if (r.status) { console.error('wrangler secret put mislukt'); process.exit(1); }
  console.log('\nKlaar. bunq meldt nu elke betaling aan de website; de iDEAL-knop staat op de activatiepagina.');
  console.log('Let op: zolang MODE = "test" in wrangler.toml staat, staat de knop "Testbetaling" er ook nog.');
})().catch((e) => { console.error('\nMislukt: ' + e.message); process.exit(1); });
