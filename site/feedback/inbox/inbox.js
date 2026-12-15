// Office inbox for anonymous crew feedback. Uses the crew app's sign-in; only
// emails on the feedback_readers list (and the crew list) can see anything.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var stateEl = document.getElementById("state");
  var list = document.getElementById("list");
  var filter = "open";
  var rows = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function day(d) {
    var p = String(d).split("-");
    var dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function show(t) { stateEl.textContent = t; stateEl.hidden = !t; }

  function draw() {
    var view = rows.filter(function (r) {
      return filter === "all" ? true : filter === "done" ? r.status === "done" : r.status !== "done";
    });
    list.innerHTML = "";
    show(view.length ? "" : filter === "open" ? "Nothing open. New feedback shows up here." : "Nothing here yet.");
    view.forEach(function (r) {
      var li = document.createElement("li");
      li.className = "fb-item" + (r.status === "new" ? " is-new" : "");
      li.innerHTML =
        '<div class="fb-meta">' +
          (r.kind ? '<span class="kind k-' + esc(r.kind.toLowerCase()) + '">' + esc(r.kind) + "</span>" : "") +
          (r.status === "new" ? '<span class="kind k-new">New</span>' : "") +
          '<span class="when">' + esc(day(r.sent_on)) + "</span>" +
        "</div>" +
        '<p class="fb-text"></p>' +
        '<div class="fb-actions"></div>';
      li.querySelector(".fb-text").textContent = r.message;
      var actions = li.querySelector(".fb-actions");
      if (r.status === "new") actions.appendChild(btn("Mark read", r, "read"));
      if (r.status !== "done") actions.appendChild(btn("Mark done", r, "done"));
      else actions.appendChild(btn("Reopen", r, "read"));
      list.appendChild(li);
    });
  }
  function btn(label, r, status) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = label;
    b.addEventListener("click", function () {
      b.disabled = true;
      sb.from("crew_feedback").update({ status: status }).eq("id", r.id).then(function (res) {
        if (res.error) { b.disabled = false; alertMsg(); return; }
        r.status = status; draw();
      });
    });
    return b;
  }
  function alertMsg() { show("That didn't save. Check your signal and try again."); }

  document.querySelectorAll(".filters .chip").forEach(function (c) {
    c.addEventListener("click", function () {
      document.querySelectorAll(".filters .chip").forEach(function (x) { x.classList.remove("on"); });
      c.classList.add("on"); filter = c.getAttribute("data-f"); draw();
    });
  });

  sb.auth.getSession().then(function (s) {
    if (!s.data || !s.data.session) {
      show(""); list.innerHTML = '<li class="muted">Sign in on <a href="/">Morabito Crew</a> first, then come back here.</li>';
      return;
    }
    sb.rpc("am_i_feedback_reader").then(function (r) {
      if (!r.data) { show("Only the office can see crew feedback."); return; }
      sb.from("crew_feedback").select("id,kind,message,sent_on,status")
        .order("sent_on", { ascending: false }).order("id", { ascending: false })
        .then(function (res) {
          if (res.error) { show("Couldn't load feedback. Check your signal and try again."); return; }
          rows = res.data || []; draw();
        });
    });
  });
})();
