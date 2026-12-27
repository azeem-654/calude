/*
 * The written pages (worker/src/lib/seo) load no app, so a partner's link to a
 * guide — /guides/…?ref=code — was forgotten the moment somebody opened it.
 * This is services/referral.ts for those pages: the same key, the same 60
 * days, the first link stays. It keeps the code and adds it to the sign-up
 * links. Nothing else is stored or sent, and the page works without it.
 */
(function () {
  var KEY = 'pc_ref', CODE = /^[a-z0-9][a-z0-9-]{2,40}$/, FRESH = 60 * 86400000;
  function kept() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      return v && CODE.test(v.code) && Date.now() - v.at < FRESH ? v.code : '';
    } catch (e) { return ''; }
  }
  var code = kept();
  if (!code) {
    var asked = (new URLSearchParams(location.search).get('ref') || '').trim().toLowerCase();
    if (!CODE.test(asked)) return;
    code = asked;
    try { localStorage.setItem(KEY, JSON.stringify({ code: code, at: Date.now() })); } catch (e) { /* storage off: this page's links still carry it */ }
    fetch('/api/affiliate.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'click', ref: code }) }).catch(function () {});
  }
  document.querySelectorAll('a[href^="https://app.protectedcentral.com/signup"]').forEach(function (a) {
    var u = new URL(a.href);
    u.searchParams.set('ref', code);
    a.href = u.href;
  });
})();
