// Morabito Crew: Emergency Contacts. Every active crew member can see each person's
// date of birth and emergency contact. Data comes from the database function
// crew_emergency_contacts(), which only answers signed-in crew members.
// The last list loaded is kept on this phone so it still opens with no signal;
// signing out of the app removes it.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var KEY = "crew-emergency-v1";
  var $ = function (id) { return document.getElementById(id); };
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var people = [];
  var PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></svg>';

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function tel(p) {
    var d = String(p || "").replace(/[^\d+]/g, "");
    return d.length >= 7 ? "tel:" + d : "";
  }
  function dob(s) {
    if (!s) return "";
    var p = String(s).split("-");
    var x = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(x) ? "" : x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }
  function state(t) { var el = $("state"); el.textContent = t || ""; el.hidden = !t; }

  function draw() {
    var q = $("search").value.trim().toLowerCase();
    var rows = people.filter(function (p) { return !q || String(p.name || "").toLowerCase().indexOf(q) >= 0; });
    if (!rows.length) { $("list").innerHTML = '<p class="ec-empty">No one by that name.</p>'; return; }
    $("list").innerHTML = rows.map(function (p) {
      var link = tel(p.contact_phone);
      var contact = p.contact_name
        ? '<div class="ec-row"><div class="ec-who">' + esc(p.contact_name) +
            (p.relationship ? ' <span class="ec-rel">(' + esc(p.relationship) + ")</span>" : "") + "</div>" +
            (link ? '<a class="ec-call" href="' + esc(link) + '">' + PHONE + esc(p.contact_phone) + "</a>"
                  : (p.contact_phone ? '<span class="ec-none">' + esc(p.contact_phone) + "</span>" : "")) +
          "</div>"
        : '<p class="ec-none">No emergency contact on file. Call the office.</p>';
      var b = dob(p.dob);
      return '<div class="ec-card"><div class="ec-name">' + esc(p.name) + "</div>" +
        (b ? '<div class="ec-dob">DOB ' + esc(b) + "</div>" : '<div class="ec-dob">DOB not on file</div>') +
        contact + "</div>";
    }).join("");
  }

  function show(list, savedAt) {
    people = list || [];
    if (savedAt) {
      $("saved").textContent = "No signal. Showing the list saved on this phone " +
        new Date(savedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ".";
      $("saved").hidden = false;
    } else { $("saved").hidden = true; }
    state(""); $("app").hidden = false; draw();
  }
  function fromPhone() {
    try { var c = JSON.parse(localStorage.getItem(KEY)); return c && c.rows ? c : null; } catch (e) { return null; }
  }

  var office = CFG.OFFICE_PHONE || "";
  $("officeTel").textContent = office;
  $("officeTel").href = tel(office) || "#";
  $("search").addEventListener("input", draw);

  sb.auth.getSession().then(function (r) {
    var session = r && r.data && r.data.session;
    if (!session) {
      var cached = !navigator.onLine && fromPhone();
      if (cached) { show(cached.rows, cached.at); return; }
      $("state").innerHTML = 'Sign in on the <a href="/">Morabito Crew home screen</a> first.';
      $("state").hidden = false;
      return;
    }
    sb.rpc("crew_emergency_contacts").then(function (res) {
      if (res.error) {
        var notCrew = /crew only/i.test(res.error.message || "");
        if (notCrew) { try { localStorage.removeItem(KEY); } catch (e) {} }
        var saved = !notCrew && fromPhone();
        if (saved) { show(saved.rows, saved.at); return; }
        state(/crew only/i.test(res.error.message || "")
          ? "This list is for the Morabito crew. Call the office if you should have access."
          : "Couldn't load the list. Check your signal and try again.");
        return;
      }
      var rows = res.data || [];
      try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), rows: rows })); } catch (e) {}
      show(rows);
    }, function () {
      var saved = fromPhone();
      if (saved) show(saved.rows, saved.at); else state("Couldn't load the list. Check your signal and try again.");
    });
  });
})();
