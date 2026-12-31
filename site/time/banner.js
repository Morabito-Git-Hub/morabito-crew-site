// Morabito Crew: timesheet approval banners (due Wednesday 11:59 PM; payroll ready Thursday 7 AM) (home page and Time & PTO page).
// Data: timesheet_status(). Managers see a banner until their whole team's week is approved;
// the payroll office sees one when approved timesheets are ready to process (all teams in, or
// from Wednesday 7 AM), until the week is approved in Timecards.
(function () {
  "use strict";
  function d(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function md(s) { return d(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function item(href, title, sub, tone) {
    return '<a class="tbanner tb-' + tone + '" href="' + esc(href) + '">' +
      '<span class="tb-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      (tone === "ready" ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>') + "</svg></span>" +
      '<span class="tb-txt"><b>' + esc(title) + "</b><span>" + esc(sub) + "</span></span>" +
      '<span class="tb-go" aria-hidden="true">&rsaquo;</span></a>';
  }
  // Draws the banners for a timesheet_status() result.
  function draw(el, s) {
      el.innerHTML = ""; el.hidden = true;
      if (!s) return;
      var range = md(s.week_start) + " - " + md(s.week_end);
      var href = "/timecards/?week=" + s.week_start;
      var now = Date.now(), late = now >= new Date(s.deadline).getTime();
      var html = "";
      var t = s.my_team;
      if (t && t.total > 0 && t.approved < t.total && !s.processed) {
        var title = late ? "Your team's timesheets are late"
          : s.ny_dow === 3 ? "Approve your team's timesheets by tonight, 11:59 PM"
          : "Approve your team's timesheets by Wednesday 11:59 PM";
        var sub = range + ": " + (t.approved ? t.approved + " of " + t.total + " approved" : t.total + (t.total === 1 ? " person" : " people") + " to approve") +
          (late ? ". They were due Wednesday 11:59 PM." : ". Tap to review.");
        html += item(href, title, sub, late ? "late" : "due");
      }
      // Backup approver (team_backups): from Wednesday noon, for a team that still isn't approved.
      if (!s.processed && now >= new Date(s.backup_after || s.deadline).getTime()) {
        (s.backup_teams || []).forEach(function (bt) {
          if (bt.total > 0 && bt.approved < bt.total) {
            var who = String(bt.manager_name || "").split(" ")[0];
            html += item(href, who + "'s team still needs approval. You're the backup.",
              range + ": " + bt.approved + " of " + bt.total + " approved. " + (late ? "It was due Wednesday 11:59 PM." : "Due tonight, 11:59 PM."), late ? "late" : "due");
          }
        });
      }
      var teams = s.teams || [];
      if (s.is_admin && !s.processed && teams.length) {
        var ready = teams.filter(function (x) { return x.approved >= x.total; }).length;
        var open = teams.length - ready;
        if (ready === teams.length || now >= new Date(s.ready_after).getTime()) {
          var sub2 = range + ": " + ready + " ready" + (open ? ", " + open + (late ? " late" : " waiting") : "") + ". Tap to open Timecards.";
          html += item(href, ready ? "Approved timesheets are ready to process" : "No team has approved timesheets yet", sub2, open && late ? "late" : "ready");
        }
      }
      if (html) { el.innerHTML = html; el.hidden = false; }
  }
  // Loads timesheet_status(), draws the banners and resolves with the status (or null).
  function render(sb, el) {
    if (!sb || !el) return Promise.resolve(null);
    return sb.rpc("timesheet_status").then(function (r) {
      var s = (r && !r.error && r.data) || null;
      draw(el, s);
      return s;
    }, function () { el.hidden = true; return null; });
  }
  window.CrewBanner = { render: render, draw: draw };
})();
