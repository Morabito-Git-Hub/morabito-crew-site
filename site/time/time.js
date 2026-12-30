// Morabito Crew: Time & PTO hub. One home tile opens this page, which holds the time tools
// each person can use: My Timesheet, the time clock app, Time Off, and Timecards for the
// office or Team Timesheets for crew managers. The approval banner sits on top.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var $ = function (id) { return document.getElementById(id); };
  var ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    timecard: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h3M8 16h3"/><circle cx="15.5" cy="14.5" r="2.5"/><path d="M15.5 13.5v1l.7.5"/>',
    app: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>'
  };
  function svg(n) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || ICONS.clock) + "</svg>";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  function forThisPhone(p) {
    p = (p || "").toLowerCase();
    if (p === "ios") return isIOS || !isAndroid;
    if (p === "android") return isAndroid || !isIOS;
    return true;
  }

  function tile(o) {
    var el = document.createElement(o.href ? "a" : "button");
    el.className = "tile";
    if (o.href) el.href = o.href; else { el.type = "button"; el.addEventListener("click", o.onClick); }
    if (o.id) el.id = o.id;
    el.innerHTML = '<span class="ico">' + svg(o.icon) + "</span>" +
      (o.badge ? '<span class="badge-due' + (o.late ? " late" : "") + '">' + esc(o.badge) + "</span>" : "") +
      '<span class="t">' + esc(o.title) + "</span>" + (o.sub ? '<span class="s">' + esc(o.sub) + "</span>" : "");
    return el;
  }

  // ---------- Time clock sheet (links come from portal_tiles rows named "Time Clock") ----------
  var backdrop = $("backdrop"), sheet = $("sheet");
  function closeSheet() { sheet.hidden = true; backdrop.hidden = true; document.body.style.overflow = ""; }
  backdrop.addEventListener("click", closeSheet);
  $("sheetClose").addEventListener("click", closeSheet);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });
  function openClock(rows) {
    var note = rows.filter(function (r) { return r.note; })[0];
    $("sheetTitle").textContent = "Time Clock";
    $("sheetNote").hidden = !note; $("sheetNote").textContent = note ? note.note : "";
    var list = $("sheetList"); list.innerHTML = "";
    rows.forEach(function (r) {
      if (!/^https:\/\//i.test(r.link || "") || !forThisPhone(r.platform)) return;
      var li = document.createElement("li"), a = document.createElement("a");
      a.href = r.link; a.target = "_blank"; a.rel = "noopener";
      a.innerHTML = '<span class="mini">' + svg("app") + "</span><span>" + esc(r.item || "Open") + '</span><span class="badge app">App</span>';
      li.appendChild(a); list.appendChild(li);
    });
    sheet.hidden = false; backdrop.hidden = false; document.body.style.overflow = "hidden";
  }

  function build(people, clockRows, status) {
    var grid = $("grid"); grid.innerHTML = "";
    if (people.length) {
      var mine = people.some(function (p) { return p.is_me; });
      grid.appendChild(tile({ href: "/my-time/", icon: "sheet", title: "My Timesheet",
        sub: people.length > 1 ? (mine ? "Your hours and your crew's" : "Crew hours, view only") : "Your hours, view only" }));
    }
    if (clockRows.length) {
      var sub = (clockRows.filter(function (r) { return r.subtitle; })[0] || {}).subtitle || "Punch in and out";
      grid.appendChild(tile({ icon: "clock", title: "Time Clock", sub: sub, onClick: function () { openClock(clockRows); } }));
    }
    grid.appendChild(tile({ href: "/time-off/", icon: "calendar", title: "Time Off", sub: "Request time, see your hours" }));
    if (status && (status.is_admin || status.is_manager)) {
      var t = status.my_team, need = t && t.total > 0 && t.approved < t.total && !status.processed;
      var late = need && Date.now() >= new Date(status.deadline).getTime();
      grid.appendChild(tile({ href: status.is_admin ? "/timecards/" : "/timecards/?week=" + status.week_start, icon: "timecard",
        title: status.is_admin ? "Timecards" : "Team Timesheets",
        sub: status.is_admin ? "Review, approve, ADP file" : "Review and approve your team",
        badge: need ? (late ? "Late" : "Due Tue") : "", late: late }));
    }
  }

  sb.auth.getSession().then(function (s) {
    if (!s.data || !s.data.session) { $("state").innerHTML = 'Sign in on the <a href="/">Morabito Crew home page</a> first.'; return; }
    Promise.all([
      sb.rpc("timesheet_people").then(function (r) { return (r && r.data) || []; }, function () { return []; }),
      sb.from("portal_tiles").select("tile,subtitle,note,item,link,platform,sort").ilike("tile", "time clock").order("sort")
        .then(function (r) { return (r && r.data) || []; }, function () { return []; }),
      window.CrewBanner.render(sb, $("banner"))
    ]).then(function (res) {
      $("state").hidden = true;
      build(res[0], res[1], res[2]);
    });
  });
})();
