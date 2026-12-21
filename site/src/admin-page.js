// Beheerpagina (/admin): alle tv's, zoeken, betaald aan/uit, notitie, proef verlengen, verwijderen.
// De pagina zelf bevat geen gegevens; alles komt via /admin/api/ met de beheersleutel (alleen in deze browser bewaard).
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Beheer — Ultimate IPTV</title>
<link rel="icon" href="/img/icon.png">
<link rel="stylesheet" href="/site.css">
<style>
  main { max-width: 1100px; }
  .adm-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin: 28px 0 18px; }
  .adm-top h1 { font-size: 34px; margin: 0; }
  .mode { font-size: 13px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(232,119,46,.2); color: var(--orange); margin-left: 10px; vertical-align: middle; }
  .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 18px; }
  .stat { background: var(--glass); border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; }
  .stat b { display: block; font-size: 26px; }
  .stat span { font-size: 13px; color: var(--muted); }
  .tools { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .tools input { flex: 1; min-width: 220px; }
  input.txt { padding: 11px 16px; border-radius: 999px; border: 1px solid var(--line); background: rgba(0,0,0,.35); color: var(--text); font: inherit; }
  input.txt:focus { outline: 2px solid var(--orange); outline-offset: 1px; }
  .filters { display: flex; gap: 6px; flex-wrap: wrap; }
  .chip { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--glass); color: var(--muted); font: 600 14px Inter, sans-serif; cursor: pointer; }
  .chip.on { background: rgba(232,119,46,.25); color: var(--text); border-color: rgba(255,154,77,.5); }
  .dev { display: grid; grid-template-columns: 150px 1fr auto; gap: 8px 18px; align-items: center; background: var(--glass); border: 1px solid var(--line);
         border-radius: 16px; padding: 14px 18px; margin-bottom: 10px; }
  .dev .code { font: 800 19px ui-monospace, Menlo, Consolas, monospace; letter-spacing: .06em; }
  .dev .meta { font-size: 14px; color: var(--muted); line-height: 1.5; }
  .dev .meta b { color: var(--text); font-weight: 600; }
  .badge { display: inline-block; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 999px; margin-top: 4px; }
  .b-active { background: rgba(111,211,160,.18); color: var(--ok); }
  .b-trial { background: rgba(232,119,46,.2); color: var(--orange); }
  .b-expired { background: rgba(255,138,122,.18); color: var(--err); }
  .acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
  .paid { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; cursor: pointer; user-select: none; padding: 8px 12px; border-radius: 999px; border: 1px solid var(--line); }
  .paid select { background: var(--bg2); color: var(--text); border: 1px solid var(--line); border-radius: 999px; padding: 6px 10px; font: inherit; font-size: 14px; }
  .sm { padding: 8px 13px; font-size: 14px; }
  .danger { color: var(--err); }
  .note { grid-column: 2 / 4; }
  .note input { width: 100%; padding: 8px 14px; font-size: 14px; }
  .empty { color: var(--muted); padding: 30px; text-align: center; }
  .msg { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: #2a2420; border: 1px solid var(--line); padding: 10px 18px; border-radius: 999px; font-weight: 600; opacity: 0; transition: opacity .2s; }
  .msg.show { opacity: 1; }
  .login { max-width: 460px; margin: 80px auto; }
  .confirm { display: none; }
  .confirm.show { display: inline-flex; gap: 6px; align-items: center; }
  @media (max-width: 760px) {
    .stats { grid-template-columns: repeat(2, 1fr); }
    .dev { grid-template-columns: 1fr; }
    .note { grid-column: 1; }
    .acts { justify-content: flex-start; }
  }
</style>
</head>
<body>
<header class="top">
  <a class="brand" href="/"><img src="/img/icon.png" alt="" width="36" height="36"><span>Ultimate <b>IPTV</b></span></a>
  <nav><a aria-current="page" href="/admin">Beheer</a></nav>
  <button class="btn sm" id="logout" hidden>Uitloggen</button>
</header>
<main>
  <section class="login card" id="login" hidden>
    <h2>Beheer</h2>
    <p class="small">Vul je beheersleutel in (ADMIN_TOKEN uit het bestand GEHEIM-admin-token.txt op je pc). Hij blijft alleen in deze browser bewaard.</p>
    <form id="loginForm" class="tools"><input class="txt" id="token" type="password" autocomplete="current-password" placeholder="Beheersleutel" required><button class="btn primary">Inloggen</button></form>
    <p class="err" id="loginErr" hidden>Deze sleutel klopt niet.</p>
  </section>

  <section id="app" hidden>
    <div class="adm-top"><h1>Tv's <span class="mode" id="mode"></span></h1></div>
    <div class="stats" id="stats"></div>
    <div class="tools">
      <input class="txt" id="q" placeholder="Zoek op code, tv-model of notitie" autocomplete="off">
      <div class="filters" id="filters">
        <button class="chip on" data-f="all">Alle</button><button class="chip" data-f="trial">Proef</button>
        <button class="chip" data-f="expired">Verlopen</button><button class="chip" data-f="active">Betaald</button>
      </div>
    </div>
    <p class="small">Een tv verschijnt hier vanzelf zodra de app er voor het eerst start. De code staat op de tv in het hoofdmenu en bij Instellingen.</p>
    <div id="list"></div>
  </section>
</main>
<div class="msg" id="msg"></div>
<script>
(function () {
  var KEY = 'uiptv.admin.token', token = null, rows = [], filter = 'all', timer = null;
  try { token = localStorage.getItem(KEY); } catch (e) {}
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function d(ms) { if (!ms) return '—'; var x = new Date(ms); return x.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + x.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }); }
  function say(t) { var m = $('msg'); m.textContent = t; m.classList.add('show'); clearTimeout(m._t); m._t = setTimeout(function () { m.classList.remove('show'); }, 2200); }
  function api(path, body) {
    return fetch('/admin/api/' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { logout(); throw new Error('auth'); } return r.json(); });
  }
  function logout() { token = null; try { localStorage.removeItem(KEY); } catch (e) {} show(); }
  function show() { $('login').hidden = !!token; $('app').hidden = !token; $('logout').hidden = !token; if (token) load(); }
  function load() {
    return api('devices?q=' + encodeURIComponent($('q').value)).then(function (r) {
      rows = r.rows;
      $('mode').textContent = r.mode === 'test' ? 'testmodus' : 'live';
      var s = r.stats || {};
      $('stats').innerHTML = [['Totaal', s.total], ['In proef', s.trial], ['Verlopen', s.expired], ['Betaald', s.active], ['Echte betalingen', s.paid_real]]
        .map(function (x) { return '<div class="stat"><b>' + (x[1] || 0) + '</b><span>' + x[0] + '</span></div>'; }).join('');
      render();
    });
  }
  function render() {
    var list = rows.filter(function (r) { return filter === 'all' || r.status === filter; });
    if (!list.length) { $('list').innerHTML = '<div class="empty">Geen tv\\'s gevonden.</div>'; return; }
    var now = Date.now();
    $('list').innerHTML = list.map(function (r) {
      var left = Math.max(0, Math.ceil((r.trial_ends - now) / 86400000));
      var pn = { '6m': '6 mnd', '1y': '1 jaar', life: 'levenslang' };
      var badge = r.status === 'active' ? '<span class="badge b-active">Betaald · ' + (pn[r.plan] || 'levenslang') + (r.activated_by ? ' · ' + esc(r.activated_by) : '') + '</span>'
        : r.status === 'expired' ? '<span class="badge b-expired">' + (r.ended === 'plan' ? 'Abonnement verlopen' : 'Proef verlopen') + '</span>'
        : '<span class="badge b-trial">Proef · nog ' + left + ' d</span>';
      return '<div class="dev" data-code="' + esc(r.code) + '">' +
        '<div><div class="code">' + esc(r.code) + '</div>' + badge + '</div>' +
        '<div class="meta"><b>' + esc(r.model || r.platform || 'tv') + '</b> · ' + esc(r.platform || '') + (r.app_version ? ' · app ' + esc(r.app_version) : '') +
          '<br>Eerste start ' + d(r.created_at) + ' · laatst gezien ' + d(r.last_seen) +
          (r.activated_at ? '<br>Betaald op ' + d(r.activated_at) + (r.paid_until ? ' · geldig tot ' + d(r.paid_until) : ' · levenslang') : '<br>Proef tot ' + d(r.trial_ends)) +
          (r.last_payment ? ' · laatste betaling: ' + esc(r.last_payment) : '') + '</div>' +
        '<div class="acts">' +
          '<label class="paid">Abonnement <select data-act="plan">' +
            [['none', 'Niet betaald'], ['6m', '6 maanden'], ['1y', '1 jaar'], ['life', 'Levenslang']].map(function (o) {
              return '<option value="' + o[0] + '"' + ((r.activated_at ? r.plan : 'none') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
          '</select></label>' +
          (r.activated_at ? '' : '<button class="btn sm" data-act="ext">+7 dagen proef</button>') +
          '<button class="btn sm danger" data-act="del">Verwijderen</button>' +
          '<span class="confirm"><span class="small">Zeker?</span><button class="btn sm danger" data-act="delyes">Ja, verwijder</button><button class="btn sm" data-act="delno">Nee</button></span>' +
        '</div>' +
        '<div class="note"><input class="txt" data-act="note" maxlength="200" placeholder="Notitie (bijv. eigen tv, woonkamer, vriend)" value="' + esc(r.note || '') + '"></div>' +
      '</div>';
    }).join('');
  }
  $('list').addEventListener('change', function (e) {
    var el = e.target, card = el.closest('.dev'); if (!card) return;
    var code = card.getAttribute('data-code');
    if (el.getAttribute('data-act') === 'plan') api('update', { code: code, plan: el.value }).then(function () { say(code + ': ' + el.options[el.selectedIndex].text.toLowerCase()); load(); });
    if (el.getAttribute('data-act') === 'note') api('update', { code: code, note: el.value }).then(function () { say('Notitie bewaard'); });
  });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var card = b.closest('.dev'), code = card.getAttribute('data-code'), act = b.getAttribute('data-act');
    if (act === 'ext') api('update', { code: code, extendDays: 7 }).then(function () { say('Proef met 7 dagen verlengd'); load(); });
    if (act === 'del') { card.querySelector('.confirm').classList.add('show'); b.hidden = true; }
    if (act === 'delno') { card.querySelector('.confirm').classList.remove('show'); card.querySelector('[data-act=del]').hidden = false; }
    if (act === 'delyes') api('delete', { code: code }).then(function () { say(code + ' verwijderd'); load(); });
  });
  $('q').addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(load, 250); });
  $('filters').addEventListener('click', function (e) {
    var c = e.target.closest('.chip'); if (!c) return;
    filter = c.getAttribute('data-f');
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); });
    render();
  });
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    token = $('token').value.trim();
    api('devices').then(function () { try { localStorage.setItem(KEY, token); } catch (x) {} $('loginErr').hidden = true; show(); })
      .catch(function () { $('loginErr').hidden = false; token = null; });
  });
  $('logout').addEventListener('click', logout);
  show();
})();
</script>
</body>
</html>`;
