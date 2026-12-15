// Anonymous feedback: posts with the public key only. It never sends the app's
// sign-in session, cookies or a referrer, so it can't be tied to a crew member
// even when opened from inside the signed-in app.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var form = document.getElementById("fbForm");
  var msgEl = document.getElementById("fbMsg");
  var text = document.getElementById("message");
  var chars = document.getElementById("chars");
  var btn = document.getElementById("sendBtn");

  function say(t, err) { msgEl.textContent = t || ""; msgEl.className = "msg" + (err ? " err" : ""); }
  text.addEventListener("input", function () { chars.textContent = text.value.length; });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var message = text.value.trim();
    if (!message) { say("Type a message first.", true); text.focus(); return; }
    if (document.getElementById("website").value) { done(); return; }
    var k = form.querySelector('input[name="kind"]:checked');
    btn.disabled = true; say("Sending...");
    fetch(CFG.SUPABASE_URL + "/rest/v1/rpc/submit_crew_feedback", {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: { "apikey": CFG.SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_kind: k ? k.value : null, p_message: message })
    }).then(function (r) {
      btn.disabled = false;
      if (!r.ok) throw new Error("HTTP " + r.status);
      done();
    }).catch(function () {
      btn.disabled = false;
      say("It didn't send. Check your signal and try again. Your message is still here.", true);
    });
  });

  function done() {
    form.reset(); chars.textContent = "0"; say("");
    document.getElementById("formCard").hidden = true;
    document.getElementById("doneCard").hidden = false;
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  document.getElementById("againBtn").addEventListener("click", function () {
    document.getElementById("doneCard").hidden = true;
    document.getElementById("formCard").hidden = false;
    text.focus();
  });
})();
