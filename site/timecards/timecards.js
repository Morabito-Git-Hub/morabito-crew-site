// Morabito Crew: Timecards. The office reviews each Monday to Sunday pay week, fixes punches,
// clears flags, approves the week and downloads the ADP RUN import file. Crew managers (anyone who
// is someone's approver in pto_accounts) get the same screen for their own team only ("team mode"):
// they edit and review their people, then approve their team's week (approve_team_week) by
// Wednesday 11:59 PM (as early as Saturday if no one works the weekend); once they approve, their edits lock until they undo it. The database scopes
// every call to the caller's team.
// Data comes from timecard_week, save_timecard_edit, get_adp_csv, approve_pay_week and
// reopen_pay_week (they check the office role too), plus timecard_day_sources for the
// raw NGTeco punches and Jobber clock-ins shown side by side in the day panel.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var $ = function (id) { return document.getElementById(id); };
  var LUNCH_AFTER = 6; // matches payroll_settings.lunch_after_hours; only used to prefill the lunch choice
  // People whose hours never need review (Brittani, Dec 9): flags are hidden and don't block approval.
  var NO_REVIEW = { "f73d9d25-19d2-4abf-b319-8ec97cdaa2ae": "Abby Larsen" };
  var DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var COLLAPSE_KEY = "tc-collapsed-v1";
  var INACTIVE_KEY = "tc-show-inactive-v1";
  var week = null, data = null, people = [], sources = null, editing = null, seq = 0;
  var mode = "office", appr = {}; // appr: member_id -> { manager_id, manager_name, approved_by_name, approved_at }
  var selecting = {}; // member_id -> { date: true }
  var collapsed = {};
  try { collapsed = JSON.parse(localStorage.getItem(COLLAPSE_KEY)) || {}; } catch (e) { collapsed = {}; }
  // People no longer on the crew (crew_members.active = false) keep their history but are hidden
  // unless "Show inactive" is ticked. Their unreviewed flags still count toward approval.
  var showInactive = false;
  try { showInactive = localStorage.getItem(INACTIVE_KEY) === "1"; } catch (e) {}

  // ---------- Helpers ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function d(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function iso(x) { return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); }
  function addDays(s, n) { var x = d(s); x.setDate(x.getDate() + n); return iso(x); }
  function lastWeek() {
    var n = new Date(), back = (n.getDay() + 6) % 7; // days since this Monday
    return iso(new Date(n.getFullYear(), n.getMonth(), n.getDate() - back - 7));
  }
  function num(v) { return Number(v) || 0; }
  function h2(v) { return num(v).toFixed(2); }
  function md(s) { return d(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  function rangeText(w) { var e = addDays(w, 6); return md(w) + " - " + md(e) + ", " + d(e).getFullYear(); }
  function hm(t) { return t ? String(t).slice(0, 5) : ""; }
  function clock(t) {
    if (!t) return "?";
    var p = String(t).split(":"), h = +p[0], m = p[1];
    var ap = h < 12 ? "a" : "p"; h = h % 12 || 12;
    return h + ":" + m + ap;
  }
  function pair(a, b) { return a || b ? clock(a) + "-" + clock(b) : ""; }
  function punches(r) { return [pair(r.in1, r.out1), pair(r.in2, r.out2)].filter(Boolean).join(", "); }
  function exempt(id) { return !!NO_REVIEW[id]; }
  function flagged(r) { return !exempt(r.member_id) && (r.flags || []).length > 0; }
  function toReview(r) { return flagged(r) && !r.reviewed; }
  function isOpen() { return data && data.status !== "approved"; }
  // Managers may approve from Saturday (approve_open), or once the week has ended.
  function canApprove() { return !!(data && (data.approve_open || data.week_ended)); }
  function first(n) { return String(n || "").split(" ")[0]; }
  function when(ts) {
    return new Date(ts).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function isApproved(id) { return !!(appr[id] && appr[id].approved_at); }
  // A manager can't change a person's week after approving it (the office still can).
  function teamLocked(id) { return mode === "team" && isApproved(id); }
  // Teams in the approvals list: the office sees every team; a manager sees their own team and any
  // team they back up (team_backups), never their own timecard.
  function teamGroups() {
    var map = {}, order = [];
    (data.approvals || []).forEach(function (a) {
      if (!map[a.manager_id]) { map[a.manager_id] = { id: a.manager_id, name: a.manager_name, backup: !!a.as_backup, members: [], ok: 0, last: null }; order.push(a.manager_id); }
      var g = map[a.manager_id]; g.members.push(a.member_id);
      if (a.approved_at) { g.ok++; if (!g.last || a.approved_at > g.last) g.last = a.approved_at; }
    });
    return order.map(function (k) { return map[k]; }).sort(function (a, b) {
      if (a.backup !== b.backup) return a.backup ? 1 : -1;
      return a.name < b.name ? -1 : 1;
    });
  }
  function groupReview(g) { return people.filter(function (p) { return g.members.indexOf(p.id) >= 0; }).reduce(function (s, p) { return s + p.review; }, 0); }
  function groupLabel(g) { return mode === "team" && !g.backup ? "your team" : first(g.name) + "'s team"; }
  function totalToReview() { return people.reduce(function (s, p) { return s + p.review; }, 0); }
  function state(t, html) { var el = $("state"); if (html) el.innerHTML = t; else el.textContent = t || ""; el.hidden = !t; }
  function cleanErr(e) {
    var m = (e && e.message) || "";
    return /approved|reopen|office|monday|sunday|manager|team|processed/i.test(m) ? m : "That didn't go through. Check your signal and try again.";
  }
  function act(t, err) { $("actMsg").textContent = t || ""; $("actMsg").className = "msg" + (err ? " err" : ""); }
  function saveCollapsed() { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapsed)); } catch (e) {} }
  // Jobber times come as full timestamps; show them in Morabito's time zone.
  function tsClock(ts, day) {
    if (!ts) return "still running";
    var x = new Date(ts);
    var t = x.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })
      .replace(" AM", "a").replace(" PM", "p");
    var dd = x.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    return dd !== day ? t + " (" + md(dd) + ")" : t;
  }

  // ---------- Download ----------
  function download(csv) {
    var name = "ADP Timesheet Import " + week + ".csv";
    var blob = new Blob([csv], { type: "text/csv" }); // text kept exactly as the database returns it
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  // ---------- Load ----------
  function load() {
    var my = ++seq;
    $("wkTitle").textContent = rangeText(week);
    act("");
    return Promise.all([
      sb.rpc("timecard_week", { p_week: week }),
      sb.rpc("timecard_day_sources", { p_week: week }).then(function (r) { return r; }, function () { return { error: true }; })
    ]).then(function (res) {
      if (my !== seq) return;
      if (res[0].error) { state(cleanErr(res[0].error)); $("app").hidden = true; return; }
      data = res[0].data || { days: [] };
      mode = data.mode === "team" ? "team" : "office";
      appr = {};
      (data.approvals || []).forEach(function (a) { appr[a.member_id] = a; });
      sources = res[1] && !res[1].error && res[1].data ? res[1].data : null;
      selecting = {};
      group(); draw();
      state(""); $("app").hidden = false;
    });
  }

  function group() {
    var map = {};
    people = [];
    (data.days || []).forEach(function (r) {
      if (!map[r.member_id]) { map[r.member_id] = { id: r.member_id, name: r.name, inactive: r.active === false, days: [] }; people.push(map[r.member_id]); }
      map[r.member_id].days.push(r);
    });
    people.forEach(function (p) {
      p.days.sort(function (a, b) { return a.work_date < b.work_date ? -1 : 1; });
      var t = 0, pto = 0, hol = 0;
      p.days.forEach(function (r) { t += num(r.worked_hours); pto += num(r.vacation_hours) + num(r.sick_hours); hol += num(r.holiday_hours); });
      t = Math.round(t * 100) / 100;
      p.total = t; p.reg = Math.min(t, 40); p.ovt = Math.max(0, Math.round((t - 40) * 100) / 100);
      p.pto = pto; p.hol = hol;
      p.exempt = exempt(p.id);
      p.review = p.days.filter(toReview).length;
      p.anyFlag = p.days.some(flagged);
    });
    people.sort(function (a, b) {
      if (a.inactive !== b.inactive) return a.inactive ? 1 : -1;
      return a.name < b.name ? -1 : 1;
    });
  }

  // ---------- Draw ----------
  function tags(r) {
    var out = "";
    if (num(r.vacation_hours)) out += '<span class="tc-tag">VAC ' + h2(r.vacation_hours) + "</span>";
    if (num(r.sick_hours)) out += '<span class="tc-tag">SICK ' + h2(r.sick_hours) + "</span>";
    if (num(r.holiday_hours)) out += '<span class="tc-tag">HOL ' + h2(r.holiday_hours) + "</span>";
    return out;
  }
  function dayCell(p, r, i, only) {
    if (only && !flagged(r)) return "";
    var sel = selecting[p.id], picking = !!sel, can = toReview(r), on = picking && sel[r.work_date];
    var cls = "tc-day" + (toReview(r) ? " is-flag" : flagged(r) ? " is-rev" : "") +
      (picking ? (can ? " pickable" : " unpickable") : "") + (on ? " picked" : "");
    var p2 = punches(r), has = p2 || num(r.worked_hours);
    return '<button type="button" class="' + cls + '" data-m="' + esc(p.id) + '" data-d="' + esc(r.work_date) + '"' +
      (picking ? ' aria-pressed="' + (on ? "true" : "false") + '"' : "") + ">" +
      (picking && can ? '<span class="tc-box" aria-hidden="true">' + (on ? "&#10003;" : "") + "</span>" : "") +
      '<span class="tc-dl">' + DOW[i] + " " + (d(r.work_date).getMonth() + 1) + "/" + d(r.work_date).getDate() + "</span>" +
      '<span class="tc-h">' + (has ? h2(r.worked_hours) : "-") + "</span>" +
      '<span class="tc-mk">' + (r.edited ? '<b title="Edited">&#9998;</b>' : "") + (r.lunch_deducted ? '<b title="Lunch taken off">L</b>' : "") + "</span>" +
      (p2 ? '<span class="tc-p">' + esc(p2) + "</span>" : "") +
      tags(r) +
      (flagged(r) ? '<span class="tc-fl">' + esc(r.flags.join(", ")) + "</span>" : "") +
      "</button>";
  }

  function draw() {
    var only = $("onlyFlagged").checked;
    var approved = data.status === "approved";
    var n = totalToReview();

    $("wkFlags").textContent = n ? n + " to review" : "Nothing to review";
    if (mode === "office") {
      $("wkStatus").textContent = approved ? "Approved" : "Open";
      $("wkStatus").className = "kind " + (approved ? "k-approved" : "k-pending");
      $("approveBtn").hidden = approved;
      $("reopenBtn").hidden = !approved;
      $("approveBtn").disabled = !approved && n > 0;
      $("approveHint").hidden = approved || n === 0;
      $("approveHint").textContent = n ? "Mark all " + n + " flagged " + (n === 1 ? "day" : "days") + " reviewed to approve this week." : "";
      drawTeamStrip();
    } else {
      drawTeamHead(n, approved);
    }

    var inactive = people.filter(function (p) { return p.inactive; });
    $("inactiveWrap").hidden = !inactive.length;
    $("showInactive").checked = showInactive;
    var hiddenReview = showInactive ? 0 : inactive.reduce(function (s, p) { return s + p.review; }, 0);
    $("inactiveNote").hidden = !hiddenReview;
    $("inactiveNote").textContent = hiddenReview
      ? hiddenReview + (hiddenReview === 1 ? " flagged day belongs" : " flagged days belong") + " to someone inactive. Tick Show inactive to see them."
      : "";
    var list = people.filter(function (p) { return showInactive || !p.inactive; });
    if (only) list = list.filter(function (p) { return p.anyFlag; });
    var h = "";
    list.forEach(function (p) {
      var isCol = !!collapsed[p.id], sel = selecting[p.id];
      var picked = sel ? Object.keys(sel).filter(function (k) { return sel[k]; }).length : 0;
      var allOk = !p.exempt && p.review === 0;
      h += '<section class="tc-card' + (isCol ? " collapsed" : "") + (p.review ? " has-flags" : "") + '" data-card="' + esc(p.id) + '">' +
        '<div class="tc-card-h">' +
          '<button type="button" class="tc-col" data-col="' + esc(p.id) + '" aria-expanded="' + (!isCol) + '">' +
            '<span class="tc-chev" aria-hidden="true">&#9662;</span>' +
            '<span class="who">' + esc(p.name) + "</span>" +
            (p.inactive ? '<span class="kind">Inactive</span>' : "") +
            (allOk ? '<span class="tc-ok" title="All flags reviewed" aria-label="All flags reviewed">&#10003;</span>' : "") +
            (p.exempt ? '<span class="kind">No review needed</span>' : "") +
            (isApproved(p.id) ? '<span class="kind k-approved">' + (mode === "team" ? "Approved" : "Approved by " + esc(first(appr[p.id].approved_by_name))) + "</span>" : "") +
            (p.review ? '<span class="tc-left">' + p.review + " to review</span>" : "") +
          "</button>" +
          '<div class="tc-sums">' +
            '<span><b>' + h2(p.total) + "</b> Week</span>" +
            '<span><b>' + h2(p.reg) + "</b> REG</span>" +
            '<span class="' + (p.ovt ? "tc-ot" : "") + '"><b>' + h2(p.ovt) + "</b> OVT</span>" +
            '<span><b>' + h2(p.pto) + "</b> PTO</span>" +
            '<span><b>' + h2(p.hol) + "</b> HOL</span>" +
          "</div>" +
        "</div>";
      if (!isCol) {
        if (isOpen() && !teamLocked(p.id) && p.review && !sel) {
          h += '<div class="tc-card-a"><button type="button" class="chip" data-pick="' + esc(p.id) + '">Select days to mark reviewed</button></div>';
        }
        if (sel) {
          h += '<div class="tc-card-a tc-picking">' +
            '<span class="tc-pick-n">' + picked + " selected</span>" +
            '<button type="button" class="linkbtn" data-pickall="' + esc(p.id) + '">Select all flagged</button>' +
            '<button type="button" class="linkbtn" data-pickcancel="' + esc(p.id) + '">Cancel</button>' +
            '<button type="button" class="chip tc-approve" data-pickdone="' + esc(p.id) + '"' + (picked ? "" : " disabled") + ">Mark " + picked + " reviewed</button>" +
            "</div>";
        }
        h += '<div class="tc-days">' + p.days.map(function (r, i) { return dayCell(p, r, i, only); }).join("") + "</div>";
      }
      h += "</section>";
    });
    if (!list.length) h = '<p class="empty">' + (only ? "No flagged days this week." : people.length ? "Only inactive people have timecards this week." : "No timecards for this week yet.") + "</p>";
    $("cards").innerHTML = h;
  }

  // One row per team: whether it's approved, and Approve / Undo for whoever may act on it.
  // Office mode: every team (the office can approve any team). Team mode: own team, then teams backed up.
  function teamRows(processed) {
    var late = data.deadline && Date.now() >= new Date(data.deadline).getTime();
    return teamGroups().map(function (g) {
      var total = g.members.length, done = g.ok >= total, wasLate = done && g.last && g.last >= data.deadline, n = groupReview(g);
      var txt = done ? "Approved " + when(g.last) + (wasLate ? " (late)" : "")
        : !canApprove() ? "Week not over yet"
        : (late ? "LATE, " : "Waiting, ") + g.ok + " of " + total + " approved";
      var btn = "";
      if (!processed && canApprove()) {
        if (!done) btn = '<button type="button" class="chip tc-approve" data-tapprove="' + esc(g.id) + '"' + (n ? ' disabled title="Mark flagged days reviewed first"' : "") + ">Approve</button>";
        if (g.ok) btn += '<button type="button" class="linkbtn" data-tundo="' + esc(g.id) + '">Undo</button>';
      }
      var label = groupLabel(g);
      return '<div class="tc-team ' + (done ? "ok" : late ? "late" : "wait") + '">' +
        '<span><b>' + esc(label.charAt(0).toUpperCase() + label.slice(1)) + "</b>" + (mode === "team" && g.backup ? " (you're the backup)" : "") + " " + esc(txt) +
        (n && !done && canApprove() ? ", " + n + " flagged " + (n === 1 ? "day" : "days") + " to review first" : "") + "</span>" + btn + "</div>";
    }).join("");
  }

  function drawTeamStrip() {
    var h = teamRows(data.status === "approved");
    $("teamStrip").innerHTML = h ? '<span class="tc-team-l">Manager approvals</span>' + h : "";
    $("teamStrip").hidden = !h;
  }

  // Team mode: status chip and the team rows.
  function drawTeamHead(n, processed) {
    var groups = teamGroups(), own = groups.filter(function (g) { return !g.backup; })[0];
    var main = own || groups[0], late = data.deadline && Date.now() >= new Date(data.deadline).getTime();
    var done = main && main.ok >= main.members.length;
    $("wkStatus").textContent = processed ? "Processed by the office" : !main ? "No team timecards" : done ? (own ? "Team approved" : "Approved") : !data.week_ended ? "Week in progress" : late ? "Late" : "Waiting for you";
    $("wkStatus").className = "kind " + (processed || done ? "k-approved" : late ? "k-denied" : "k-pending");
    var h = teamRows(processed);
    $("teamStrip").innerHTML = h; $("teamStrip").hidden = !h;
    var hint = "";
    if (processed) hint = "The office processed this week, so it can't change here.";
    else if (!groups.length) hint = "No one on your team has a timecard this week.";
    else if (!canApprove()) hint = "You can approve starting Saturday morning if your team isn't working the weekend, or after the week ends on Sunday.";
    else if (main && !done && !data.week_ended) hint = "You can approve now if no one on the team is working this weekend. If someone might come in, like to plow, wait until Monday. Due by Wednesday 11:59 PM.";
    else if (main && !done) hint = late ? "This was due Wednesday 11:59 PM. Approve it as soon as you can." : "Due by Wednesday 11:59 PM. Mark flagged days reviewed, then approve.";
    else hint = "Approved weeks lock your edits. Undo if you need to change something.";
    $("approveHint").textContent = hint; $("approveHint").hidden = !hint;
  }

  function personById(id) { return people.filter(function (x) { return x.id === id; })[0]; }

  $("cards").addEventListener("click", function (e) {
    var b;
    if ((b = e.target.closest("[data-col]"))) {
      var id = b.getAttribute("data-col");
      if (collapsed[id]) delete collapsed[id]; else collapsed[id] = true;
      saveCollapsed(); draw(); return;
    }
    if ((b = e.target.closest("[data-pick]"))) { selecting[b.getAttribute("data-pick")] = {}; draw(); return; }
    if ((b = e.target.closest("[data-pickcancel]"))) { delete selecting[b.getAttribute("data-pickcancel")]; draw(); return; }
    if ((b = e.target.closest("[data-pickall]"))) {
      var pa = personById(b.getAttribute("data-pickall")), s = selecting[pa.id] = {};
      pa.days.filter(toReview).forEach(function (r) { s[r.work_date] = true; });
      draw(); return;
    }
    if ((b = e.target.closest("[data-pickdone]"))) { markReviewed(personById(b.getAttribute("data-pickdone")), b); return; }
    if ((b = e.target.closest("[data-m]"))) {
      var p = personById(b.getAttribute("data-m"));
      var r = p && p.days.filter(function (x) { return x.work_date === b.getAttribute("data-d"); })[0];
      if (!r) return;
      var sel = selecting[p.id];
      if (sel) {
        if (toReview(r)) { sel[r.work_date] = !sel[r.work_date]; draw(); }
        return;
      }
      openEdit(r);
    }
  });
  $("showInactive").addEventListener("change", function () {
    showInactive = this.checked;
    try { localStorage.setItem(INACTIVE_KEY, showInactive ? "1" : "0"); } catch (e) {}
    draw();
  });
  $("collapseAll").addEventListener("click", function () { people.forEach(function (p) { collapsed[p.id] = true; }); saveCollapsed(); draw(); });
  $("expandAll").addEventListener("click", function () { collapsed = {}; saveCollapsed(); draw(); });

  // ---------- Saving (one day) ----------
  var FIELDS = ["in1", "out1", "in2", "out2"];
  function lunchStart(r) {
    if (!r.edited) return "auto";
    var auto = num(r.clock_hours) > LUNCH_AFTER;
    if (!!r.lunch_deducted === auto) return "auto";
    return r.lunch_deducted ? "yes" : "no";
  }
  function clearStart(r) {
    return !!r.edited && !r.in1 && !r.out1 && !r.in2 && !r.out2 && num(r.ngteco_hours) > 0;
  }
  // Arguments that keep a day exactly as it is: a day the office never edited keeps
  // following NGTeco (nulls); an edited day keeps its current values, seconds included.
  function keepArgs(r) {
    var lunch = lunchStart(r);
    return {
      p_member: r.member_id, p_date: r.work_date,
      p_in1: r.edited ? (r.in1 || null) : null, p_out1: r.edited ? (r.out1 || null) : null,
      p_in2: r.edited ? (r.in2 || null) : null, p_out2: r.edited ? (r.out2 || null) : null,
      p_clear: clearStart(r), p_lunch: lunch === "auto" ? null : lunch === "yes",
      p_reviewed: !!r.reviewed, p_note: r.note || null
    };
  }

  // ---------- Mark several days reviewed ----------
  function markReviewed(p, btn) {
    var sel = selecting[p.id] || {};
    var days = p.days.filter(function (r) { return sel[r.work_date] && toReview(r); });
    if (!days.length) return;
    btn.disabled = true; act("Marking " + days.length + " reviewed...");
    var i = 0, failed = null;
    (function next() {
      if (i >= days.length || failed) {
        delete selecting[p.id];
        load().then(function () { act(failed ? cleanErr(failed) : "Marked " + days.length + (days.length === 1 ? " day" : " days") + " reviewed for " + p.name + ".", !!failed); });
        return;
      }
      var args = keepArgs(days[i++]); args.p_reviewed = true;
      sb.rpc("save_timecard_edit", args).then(function (res) { if (res.error) failed = res.error; next(); });
    })();
  }

  // ---------- Edit panel ----------
  var backdrop = $("backdrop"), sheet = $("editSheet");

  function fact(label, value) { return '<div><span class="lbl">' + label + "</span><span>" + value + "</span></div>"; }

  function compare(r) {
    var ng = sources && (sources.ngteco || []).filter(function (x) { return x.member_id === r.member_id && x.work_date === r.work_date; })[0];
    var jb = sources ? (sources.jobber || []).filter(function (x) { return x.member_id === r.member_id && x.work_date === r.work_date; }) : null;
    // Left: NGTeco as it came in
    var raw = ng || (!r.edited ? r : null);
    var canUse = isOpen();
    var left = '<div class="tc-side"><div class="tc-side-h"><h3>NGTeco</h3>' +
      (canUse ? '<label class="tc-use"><input type="checkbox" id="useNg"> Use these hours</label>' : "") + "</div>";
    if (raw && (raw.in1 || raw.out1 || raw.in2 || raw.out2)) {
      left += '<ul class="tc-punches">' +
        [["in1", "out1", "1"], ["in2", "out2", "2"]].map(function (k) {
          return raw[k[0]] || raw[k[1]] ? "<li><span>In " + k[2] + ": " + clock(raw[k[0]]) + "</span><span>Out " + k[2] + ": " + clock(raw[k[1]]) + "</span></li>" : "";
        }).join("") + "</ul>";
    } else {
      left += '<p class="tc-none">No punches</p>';
    }
    var ngh = ng ? ng.hours : r.ngteco_hours;
    left += '<p class="tc-tot">' + (ngh == null ? "No NGTeco total" : h2(ngh) + " hrs") + "</p>";
    if ((ng && ng.abnormal) || r.abnormal) left += '<p class="tc-note">' + esc((ng && ng.abnormal) || r.abnormal) + "</p>";
    if (r.edited) left += '<p class="tc-note">Now, with your changes: ' + esc(punches(r) || "no punches") + "</p>";
    left += "</div>";
    // Right: Jobber clock-ins
    var right = '<div class="tc-side"><div class="tc-side-h"><h3>Jobber</h3>' +
      (canUse && jb && jb.length ? '<label class="tc-use"><input type="checkbox" id="useJb"> Use these hours</label>' : "") + "</div>";
    var span = jb && jb.length ? jobberSpan(jb) : null;
    if (span) {
      right += '<ul class="tc-punches"><li><span>In ' + esc(tsClock(span.start, r.work_date)) + "</span><span>Out " +
        esc(span.end ? tsClock(span.end, r.work_date) : "still running") + "</span></li></ul>";
    } else if (jb) {
      right += '<p class="tc-none">No clock-ins</p>';
    } else {
      right += '<p class="tc-none">Clock-in times aren\'t available yet.</p>';
    }
    right += '<p class="tc-tot">' + (r.jobber_hours == null ? "No Jobber total" : h2(r.jobber_hours) + " hrs") + "</p></div>";
    return left + right;
  }

  // NGTeco's own punches for a day: from the lookup, or the day itself when the office never edited it.
  function rawNgteco(r) {
    var ng = sources && (sources.ngteco || []).filter(function (x) { return x.member_id === r.member_id && x.work_date === r.work_date; })[0];
    if (ng) return ng;
    if (!r.edited) return r;
    return sources ? {} : null; // null: not known
  }
  function jobberFor(r) {
    return sources ? (sources.jobber || []).filter(function (x) { return x.member_id === r.member_id && x.work_date === r.work_date; }) : [];
  }
  function nyTime(ts) {
    return new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/New_York" });
  }
  // Jobber's time clock for the day: when they first clocked in and when they last clocked out.
  // (Switching between jobs in Jobber makes several entries; only the start and end matter.)
  function jobberSpan(list) {
    var starts = list.filter(function (e) { return e.start_at; }).map(function (e) { return e.start_at; }).sort();
    if (!starts.length) return null;
    var running = list.some(function (e) { return e.start_at && !e.end_at; });
    var ends = list.filter(function (e) { return e.end_at; }).map(function (e) { return e.end_at; }).sort();
    return { start: starts[0], end: running || !ends.length ? null : ends[ends.length - 1] };
  }
  function setUse(which) {
    if ($("useNg")) $("useNg").checked = which === "ng";
    if ($("useJb")) $("useJb").checked = which === "jb";
  }
  function useNgteco() {
    setUse("ng");
    FIELDS.forEach(function (k) { $(k).value = hm(editing.ng && editing.ng[k]); editing.reset[k] = true; });
    $("clear").checked = false;
  }
  function useJobber() {
    setUse("jb");
    var sp = jobberSpan(editing.jb);
    if (!sp) return;
    var o1 = sp.end ? nyTime(sp.end) : "";
    // One in/out pair from Jobber. A blank second pair would fall back to NGTeco's second
    // punches, so when NGTeco has any, the second pair is set to zero length at the clock out.
    var ng2 = editing.ng && (editing.ng.in2 || editing.ng.out2);
    var v = { in1: nyTime(sp.start), out1: o1, in2: ng2 ? o1 : "", out2: ng2 ? o1 : "" };
    FIELDS.forEach(function (k) { $(k).value = v[k]; delete editing.reset[k]; });
    $("clear").checked = false;
    if (!$("edNote").value.trim()) $("edNote").value = "Used Jobber hours";
  }

  function openEdit(r) {
    var locked = data.status === "approved" || teamLocked(r.member_id);
    $("edLocked").textContent = data.status === "approved"
      ? (mode === "team" ? "The office processed this week, so it can't change here." : "This week is approved. Reopen it to make changes.")
      : "You approved this week for your team. Undo your team approval to make changes.";
    editing = { r: r, lunch: lunchStart(r), clear: clearStart(r), reset: {}, ng: rawNgteco(r), jb: jobberFor(r) };
    $("edTitle").textContent = r.name + ", " + d(r.work_date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    $("edLocked").hidden = !locked;
    $("edCompare").innerHTML = compare(r);
    if ($("useNg")) $("useNg").addEventListener("change", function () { if (this.checked) useNgteco(); });
    if ($("useJb")) $("useJb").addEventListener("change", function () { if (this.checked) useJobber(); });

    drawFacts(r);
    loadPto(r);

    FIELDS.forEach(function (k) { $(k).value = hm(r[k]); });
    document.querySelectorAll('input[name="lunch"]').forEach(function (x) { x.checked = x.value === editing.lunch; });
    $("clear").checked = editing.clear;
    $("reviewed").checked = !!r.reviewed;
    $("reviewed").closest("label").hidden = exempt(r.member_id);
    $("edNote").value = r.note || "";
    $("edMsg").textContent = ""; $("edMsg").className = "msg";

    $("edForm").querySelectorAll("input, textarea, button").forEach(function (x) { x.disabled = locked; });
    $("saveBtn").hidden = locked;

    sheet.hidden = false; backdrop.hidden = false; document.body.style.overflow = "hidden";
  }
  function closeEdit() { sheet.hidden = true; backdrop.hidden = true; document.body.style.overflow = ""; editing = null; pto = null; }

  function drawFacts(r) {
    var f = "";
    f += fact("On the clock", h2(r.clock_hours) + " hrs" + (r.lunch_deducted ? ", 30 min lunch taken off" : ""));
    f += fact("Paid", h2(r.worked_hours) + " hrs");
    if (!exempt(r.member_id)) f += fact("Flags", (r.flags || []).length ? esc(r.flags.join(", ")) + (r.reviewed ? " (reviewed)" : "") : "None");
    if (num(r.vacation_hours) || num(r.sick_hours) || num(r.holiday_hours)) {
      f += fact("Time off", [num(r.vacation_hours) ? "Vacation " + h2(r.vacation_hours) : "", num(r.sick_hours) ? "Sick " + h2(r.sick_hours) : "", num(r.holiday_hours) ? "Holiday " + h2(r.holiday_hours) : ""].filter(Boolean).join(", "));
    }
    $("edFacts").innerHTML = f;
  }

  // ---------- PTO on the day panel ----------
  // Adds an approved one-day vacation or sick/personal request (add_timecard_pto), so it counts in
  // the week's totals, the ADP file and the balance exactly like approved Time Off requests do.
  var KIND = { vacation: "Vacation", sick: "Sick / personal", unpaid: "Unpaid", off: "Time off" };
  var PTO_DAY = 8; // matches payroll_settings.pto_day_hours; only used to prefill the hours
  var pto = null;  // { r, info, open, kind, over, editId }
  function dRange(a, b) { return a === b ? md(a) : md(a) + " - " + md(b); }
  function ptoLeft(kind) {
    var i = pto && pto.info; if (!i) return 0;
    return kind === "sick" ? num(i.sick_available) - num(i.sick_pending) : num(i.vacation_available) - num(i.vacation_pending);
  }
  function ptoTracked() {
    var i = pto && pto.info;
    return !!(i && i.balance_as_of && pto.r.work_date >= i.balance_as_of);
  }
  function loadPto(r, flash) {
    pto = { r: r, info: null, open: false, kind: "vacation", over: false, flash: flash || "", editId: null };
    $("edPto").innerHTML = '<p class="tc-none">Loading time off...</p>';
    var mine = pto;
    sb.rpc("timecard_pto_info", { p_member: r.member_id, p_date: r.work_date }).then(function (res) {
      if (pto !== mine) return;
      if (res.error) { $("edPto").innerHTML = '<p class="tc-none">Time off didn\'t load. Close and open the day again.</p>'; return; }
      mine.info = res.data || {};
      drawPto();
    });
  }
  function balBox(label, avail, pending, cls) {
    return '<div class="tc-bal ' + cls + '"><span class="bal-l">' + label + '</span><span class="tc-bal-n">' + h2(avail) + '</span>' +
      '<span class="bal-s">hours left</span>' +
      (num(pending) ? '<span class="bal-p">' + h2(pending) + " waiting for approval</span>" : "") + "</div>";
  }
  function drawPto() {
    var i = pto.info, r = pto.r, h = '<div class="tc-pto-h"><h3>Time off</h3></div>';
    if (pto.flash) h += '<p class="msg tc-pto-ok">' + esc(pto.flash) + "</p>";
    var locked = data.status === "approved" || i.week_open === false || !!i.team_locked;
    // Time off already on this day
    (i.on_day || []).forEach(function (x) {
      h += '<div class="tc-pto-day"><span><b>' + esc(KIND[x.kind] || x.kind) + " " + h2(x.hours) + " hrs</b>" +
        (x.start_date !== x.end_date ? ", part of " + esc(dRange(x.start_date, x.end_date)) : "") +
        (x.status === "pending" ? " (waiting for approval)" : "") + (x.note ? '<em>' + esc(x.note) + "</em>" : "") +
        (x.edit_summary ? '<em>Changed: ' + esc(x.edit_summary) + "</em>" : "") + "</span>" +
        '<span class="tc-pto-acts">' +
        (x.editable && !locked && pto.editId !== x.id ? '<button type="button" class="linkbtn" data-ptoed="' + x.id + '">Edit</button>' : "") +
        (x.removable && !locked ? '<button type="button" class="linkbtn" data-ptorm="' + x.id + '">Remove</button>' : "") + "</span></div>";
      if (pto.editId === x.id && !locked) h += ptoEditForm(x);
    });
    if (!i.set_up) {
      $("edPto").innerHTML = h + '<p class="tc-none">Time off isn\'t set up for ' + esc(r.name) + " yet.</p>"; return;
    }
    if (i.self_managed) {
      $("edPto").innerHTML = h + '<p class="tc-none">' + esc(r.name) + " logs their own time off and has no PTO bank.</p>"; return;
    }
    // Balances (already net of approved time off, including what's scheduled ahead)
    if (i.balance_as_of) {
      h += '<div class="tc-bals">' + balBox("Vacation", i.vacation_available, i.vacation_pending, "v") +
        balBox("Sick / personal", i.sick_available, i.sick_pending, "s") + "</div>";
      h += '<p class="tc-pto-n">Hours left after all approved time off, scheduled days included. Balances start ' + esc(md(i.balance_as_of)) + ".</p>";
    } else {
      h += '<p class="tc-none">No starting balance is set for ' + esc(r.name) + ", so there's nothing to check hours against.</p>";
    }
    // Future scheduled time off
    var up = i.upcoming || [];
    h += '<p class="tc-pto-sub">Scheduled from today</p>';
    if (up.length) {
      h += '<ul class="tc-up">' + up.map(function (x) {
        return "<li><span>" + esc(dRange(x.start_date, x.end_date)) + "</span><span>" + esc(KIND[x.kind] || x.kind) + "</span><span>" + h2(x.hours) + " hrs</span>" +
          '<span class="kind ' + (x.status === "pending" ? "k-pending" : "k-approved") + '">' + (x.status === "pending" ? "Waiting" : "Approved") + "</span></li>";
      }).join("") + "</ul>";
    } else {
      h += '<p class="tc-none">Nothing scheduled.</p>';
    }
    // Add form
    if (locked) {
      h += '<p class="tc-pto-n">' + (i.team_locked ? "You approved this week for your team. Undo your team approval to add time off." :
        mode === "team" ? "The office processed this week, so time off can't be added here." : "This week is approved. Reopen it to add time off.") + "</p>";
    } else if (!pto.open) {
      h += '<button type="button" class="chip tc-pto-open" id="ptoOpen">Add PTO for this day</button>';
    } else {
      var pre = Math.max(0, Math.round((PTO_DAY - num(r.worked_hours)) * 4) / 4);
      h += '<div class="tc-pto-form">' +
        '<fieldset class="kinds"><legend>Type</legend>' +
          '<label><input type="radio" name="ptoKind" value="vacation"' + (pto.kind === "vacation" ? " checked" : "") + '><span>Vacation</span></label>' +
          '<label><input type="radio" name="ptoKind" value="sick"' + (pto.kind === "sick" ? " checked" : "") + '><span>Sick / personal</span></label>' +
        "</fieldset>" +
        '<div class="row2"><div><label class="lbl" for="ptoHours">Hours</label><input class="inp" type="number" id="ptoHours" min="0.25" max="24" step="0.25" inputmode="decimal" value="' + (pre || "") + '"></div>' +
        '<div><label class="lbl" for="ptoNote">Note <span class="opt">(optional)</span></label><input class="inp" type="text" id="ptoNote" maxlength="500"></div></div>' +
        '<p class="tc-warn" id="ptoWarn" hidden></p>' +
        '<div class="tc-pto-btns"><button type="button" class="primary" id="ptoAdd">Add PTO</button>' +
        '<button type="button" class="linkbtn" id="ptoCancel">Cancel</button></div>' +
        '<p class="msg" id="ptoMsg" role="status" aria-live="polite"></p></div>';
    }
    $("edPto").innerHTML = h;
    if ($("ptoHours")) ptoCheck();
  }
  // Warn (never silently allow) when the hours are more than the person has left.
  function ptoCheck() {
    var hrs = num($("ptoHours").value), left = ptoLeft(pto.kind), warn = $("ptoWarn");
    pto.over = ptoTracked() && hrs > 0 && Math.round(hrs * 100) > Math.round(left * 100);
    if (pto.over) {
      warn.textContent = "That's more than " + pto.r.name + " has left: " + h2(Math.max(left, 0)) + " " +
        (pto.kind === "sick" ? "sick/personal" : "vacation") + " hours, counting scheduled time off and requests still waiting. " +
        "Adding it puts the balance at " + h2(left - hrs) + ".";
      warn.hidden = false;
      $("ptoAdd").textContent = "Add anyway"; $("ptoAdd").classList.add("tc-over");
    } else {
      warn.hidden = true;
      $("ptoAdd").textContent = "Add PTO"; $("ptoAdd").classList.remove("tc-over");
    }
    if (pto.info.balance_as_of && !ptoTracked()) {
      warn.textContent = "This day is before balances start (" + md(pto.info.balance_as_of) + "), so it won't come out of the balance.";
      warn.hidden = false;
    }
  }
  // After adding or removing, refresh the week and this day's facts without closing the panel,
  // so unsaved punch changes stay put.
  function afterPto(msg) {
    var key = pto.r.member_id, day = pto.r.work_date;
    return load().then(function () {
      if (!editing) return;
      var p = personById(key), fresh = p && p.days.filter(function (x) { return x.work_date === day; })[0];
      if (fresh) { editing.r = fresh; drawFacts(fresh); loadPto(fresh, msg); }
    });
  }
  function addPto() {
    var hrs = num($("ptoHours").value);
    var msg = $("ptoMsg");
    if (!(hrs > 0) || hrs > 24) { msg.textContent = "Enter between 0.25 and 24 hours."; msg.className = "msg err"; $("ptoHours").focus(); return; }
    var btn = $("ptoAdd"), over = pto.over, kind = pto.kind, r = pto.r;
    btn.disabled = true; msg.textContent = "Adding..."; msg.className = "msg";
    sb.rpc("add_timecard_pto", {
      p_member: r.member_id, p_date: r.work_date, p_kind: kind, p_hours: hrs,
      p_note: $("ptoNote").value.trim() || null, p_over: over
    }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        var m = res.error.message || "", hit = m.match(/OVER_BALANCE\|([-\d.]+)/);
        if (hit) { // balance changed since the panel opened
          if (kind === "sick") pto.info.sick_available = num(hit[1]) + num(pto.info.sick_pending);
          else pto.info.vacation_available = num(hit[1]) + num(pto.info.vacation_pending);
          ptoCheck(); msg.textContent = "The balance changed. Check the hours and press Add anyway if it's right."; msg.className = "msg err"; return;
        }
        msg.textContent = /approved|set up|own time off|hours|pick/i.test(m) ? m : "That didn't go through. Check your signal and try again.";
        msg.className = "msg err"; return;
      }
      afterPto("Added " + h2(hrs) + " " + (kind === "sick" ? "sick/personal" : "vacation") + " hours for " + r.name + " on " + md(r.work_date) + ".");
    });
  }
  // Change time off already on the day (edit_time_off). Approved stays approved; if it was ticked
  // "Recorded in ADP", saving clears that so it shows again on the Time Off Payroll list.
  function ptoEditForm(x) {
    var kinds = x.kind === "off" ? "" : '<fieldset class="kinds"><legend>Type</legend>' +
      ["vacation", "sick", "unpaid"].map(function (k) {
        return '<label><input type="radio" name="ptoEdKind" value="' + k + '"' + (x.kind === k ? " checked" : "") + "><span>" + KIND[k] + "</span></label>";
      }).join("") + "</fieldset>";
    return '<div class="tc-pto-form tc-pto-edit"><p class="tc-pto-sub">Change this time off</p>' + kinds +
      '<div class="row2"><div><label class="lbl" for="ptoEdS">First day</label><input class="inp" type="date" id="ptoEdS" value="' + esc(x.start_date) + '"></div>' +
      '<div><label class="lbl" for="ptoEdE">Last day</label><input class="inp" type="date" id="ptoEdE" value="' + esc(x.end_date) + '"></div></div>' +
      '<div class="row2"><div><label class="lbl" for="ptoEdH">Hours</label><input class="inp" type="number" id="ptoEdH" min="0.25" max="400" step="0.25" inputmode="decimal" value="' + esc(num(x.hours)) + '"></div>' +
      '<div><label class="lbl" for="ptoEdN">Note <span class="opt">(optional)</span></label><input class="inp" type="text" id="ptoEdN" maxlength="1000" value="' + esc(x.note || "") + '"></div></div>' +
      (x.in_payroll ? '<p class="tc-warn">This is already ticked "Recorded in ADP". Saving moves it back to the Payroll list so you can update ADP.</p>' : "") +
      '<label class="tc-pto-em"><input type="checkbox" id="ptoEdEm" checked> Email ' + esc(String(pto.r.name).split(" ")[0]) + " about the change</label>" +
      '<div class="tc-pto-btns"><button type="button" class="primary" id="ptoEdSave" data-id="' + x.id + '">Save changes</button>' +
      '<button type="button" class="linkbtn" id="ptoEdCancel">Cancel</button></div>' +
      '<p class="msg" id="ptoEdMsg" role="status" aria-live="polite"></p></div>';
  }
  function saveEditPto(id) {
    var x = (pto.info.on_day || []).filter(function (o) { return o.id === id; })[0]; if (!x) return;
    var k = (document.querySelector('input[name="ptoEdKind"]:checked') || {}).value || x.kind;
    var s = $("ptoEdS").value, e = $("ptoEdE").value || s, hrs = num($("ptoEdH").value), msg = $("ptoEdMsg");
    if (!s || e < s) { msg.textContent = "Check the dates."; msg.className = "msg err"; return; }
    if (!(hrs > 0)) { msg.textContent = "Enter how many hours."; msg.className = "msg err"; return; }
    var btn = $("ptoEdSave"), email = $("ptoEdEm").checked, name = pto.r.name;
    btn.disabled = true; msg.textContent = "Saving..."; msg.className = "msg";
    sb.rpc("edit_time_off", { p_id: id, p_kind: k, p_start: s, p_end: e, p_hours: hrs, p_note: $("ptoEdN").value }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        var m = res.error.message || "";
        msg.textContent = /time|hours|dates|week|payroll|crew|changed|pick|note/i.test(m) ? m : "That didn't go through. Check your signal and try again.";
        msg.className = "msg err"; return;
      }
      var out = res.data || {};
      if (email && out.can_email) sb.functions.invoke("time-off-notify", { body: { id: id, event: "edited" } }).catch(function () {});
      pto.editId = null;
      afterPto("Changed " + name + "'s time off: " + (out.summary || "saved") + "." +
        (out.was_in_payroll ? " It's back on the Time Off Payroll list to update in ADP." : "") +
        (email && out.can_email ? " " + String(name).split(" ")[0] + " gets an email." : ""));
    });
  }
  function removePto(id, btn) {
    if (!btn.classList.contains("armed")) { btn.classList.add("armed"); btn.textContent = "Tap again to remove"; return; }
    btn.disabled = true;
    sb.rpc("remove_timecard_pto", { p_id: id }).then(function (res) {
      if (res.error) { btn.disabled = false; act(cleanErr(res.error), true); return; }
      afterPto("Removed that time off for " + pto.r.name + ".");
    });
  }
  $("edPto").addEventListener("click", function (e) {
    var b;
    if (!pto) return;
    if (e.target.closest("#ptoOpen")) { pto.open = true; pto.flash = ""; drawPto(); if ($("ptoHours")) $("ptoHours").focus(); return; }
    if (e.target.closest("#ptoCancel")) { pto.open = false; drawPto(); return; }
    if (e.target.closest("#ptoAdd")) { addPto(); return; }
    if ((b = e.target.closest("[data-ptoed]"))) { pto.editId = +b.getAttribute("data-ptoed"); pto.flash = ""; drawPto(); return; }
    if (e.target.closest("#ptoEdCancel")) { pto.editId = null; drawPto(); return; }
    if ((b = e.target.closest("#ptoEdSave"))) { saveEditPto(+b.getAttribute("data-id")); return; }
    if ((b = e.target.closest("[data-ptorm]"))) { removePto(+b.getAttribute("data-ptorm"), b); }
  });
  $("edPto").addEventListener("change", function (e) {
    if (e.target.name === "ptoKind") { pto.kind = e.target.value; ptoCheck(); }
  });
  $("edPto").addEventListener("input", function (e) { if (e.target.id === "ptoHours") ptoCheck(); });

  function lunchVal() { var x = document.querySelector('input[name="lunch"]:checked'); return x ? x.value : "auto"; }

  function save(e) {
    e.preventDefault();
    if (!editing) return;
    var r = editing.r, changed = false, base = keepArgs(r), vals = {};
    FIELDS.forEach(function (k) {
      var v = $(k).value;
      if (v !== hm(r[k])) changed = true;
      if (editing.reset[k]) vals[k] = null;            // follow NGTeco's own punch
      else if (v === hm(r[k])) vals[k] = base["p_" + k];
      else vals[k] = v || null;
    });
    var lunch = lunchVal(), clear = $("clear").checked;
    if (lunch !== editing.lunch || clear !== editing.clear) changed = true;
    var note = $("edNote").value.trim();
    if (changed && !note) { $("edMsg").textContent = "Add a note saying why the punches or lunch changed."; $("edMsg").className = "msg err"; $("edNote").focus(); return; }

    var btn = $("saveBtn"); btn.disabled = true; $("edMsg").textContent = "Saving..."; $("edMsg").className = "msg";
    sb.rpc("save_timecard_edit", {
      p_member: r.member_id, p_date: r.work_date,
      p_in1: vals.in1, p_out1: vals.out1, p_in2: vals.in2, p_out2: vals.out2,
      p_clear: clear, p_lunch: lunch === "auto" ? null : lunch === "yes",
      p_reviewed: $("reviewed").checked, p_note: note || null
    }).then(function (res) {
      btn.disabled = false;
      if (res.error) { $("edMsg").textContent = cleanErr(res.error); $("edMsg").className = "msg err"; return; }
      closeEdit(); load();
    });
  }

  FIELDS.forEach(function (k) {
    document.querySelector('[data-reset="' + k + '"]').addEventListener("click", function () {
      if (!editing) return;
      $(k).value = hm(editing.ng && editing.ng[k]); editing.reset[k] = true; setUse(null);
    });
    $(k).addEventListener("input", function () { if (editing) { delete editing.reset[k]; setUse(null); } });
  });
  $("edForm").addEventListener("submit", save);
  $("edClose").addEventListener("click", closeEdit);
  backdrop.addEventListener("click", closeEdit);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !sheet.hidden) closeEdit(); });

  // ---------- Week actions ----------
  $("prevWk").addEventListener("click", function () { week = addDays(week, -7); load(); });
  $("nextWk").addEventListener("click", function () { week = addDays(week, 7); load(); });
  $("onlyFlagged").addEventListener("change", draw);

  $("dlBtn").addEventListener("click", function () {
    var b = this; b.disabled = true; act("Getting the ADP file...");
    sb.rpc("get_adp_csv", { p_week: week }).then(function (res) {
      b.disabled = false;
      if (res.error) { act(cleanErr(res.error), true); return; }
      download(res.data || ""); act(data.status === "approved" ? "Downloaded the approved file." : "Downloaded a preview. The week isn't approved yet.");
    });
  });

  $("approveBtn").addEventListener("click", function () {
    var n = totalToReview();
    if (n) { act("Mark all " + n + " flagged " + (n === 1 ? "day" : "days") + " reviewed before approving.", true); return; }
    var ask = "Approve " + rangeText(week) + "?\n\nThis locks the week, saves the ADP file and marks this week's approved time off as recorded in ADP.";
    if (!window.confirm(ask)) return;
    var b = this; b.disabled = true; act("Approving...");
    sb.rpc("approve_pay_week", { p_week: week }).then(function (res) {
      b.disabled = false;
      if (res.error) { act(cleanErr(res.error), true); return; }
      download(res.data || "");
      load().then(function () { act("Approved. The ADP file downloaded."); });
    });
  });

  // Approve / Undo one team (approve_team / undo_team: manager, backup or the office).
  function teamAct(e) {
    var b = e.target.closest("[data-tapprove],[data-tundo]"); if (!b) return;
    var approve = b.hasAttribute("data-tapprove"), id = b.getAttribute(approve ? "data-tapprove" : "data-tundo");
    var g = teamGroups().filter(function (x) { return x.id === id; })[0]; if (!g) return;
    var label = groupLabel(g);
    if (approve) {
      var n = groupReview(g);
      if (n) { act("Mark all " + n + " flagged " + (n === 1 ? "day" : "days") + " reviewed before approving " + label + ".", true); return; }
      var names = people.filter(function (p) { return g.members.indexOf(p.id) >= 0; }).map(function (p) { return p.name; }).join(", ");
      if (!window.confirm("Approve " + label + "'s timesheets for " + rangeText(week) + "?\n\n" + names +
        "\n\nThe office uses these for payroll. You can undo it until the office processes the week.")) return;
    } else if (!window.confirm("Undo the approval of " + label + " for " + rangeText(week) + " so changes can be made? Approve again when it's done.")) return;
    b.disabled = true; act(approve ? "Approving..." : "Undoing...");
    sb.rpc(approve ? "approve_team" : "undo_team", { p_week: week, p_manager: id }).then(function (res) {
      b.disabled = false;
      if (res.error) { act(cleanErr(res.error), true); return; }
      load().then(function () { act(approve ? "Approved " + label + ". Thanks!" : "Approval undone. Changes can be made again."); });
    });
  }
  $("teamStrip").addEventListener("click", teamAct);

  $("reopenBtn").addEventListener("click", function () {
    if (!window.confirm("Reopen " + rangeText(week) + " so you can make changes? You'll need to approve it again afterwards.")) return;
    var b = this; b.disabled = true; act("Reopening...");
    sb.rpc("reopen_pay_week", { p_week: week }).then(function (res) {
      b.disabled = false;
      if (res.error) { act(cleanErr(res.error), true); return; }
      load().then(function () { act("Reopened. Edits are allowed again."); });
    });
  });

  // ---------- Start (office only; the database checks this too) ----------
  sb.auth.getSession().then(function (s) {
    if (!s.data || !s.data.session) { state('Sign in on the <a href="/">Morabito Crew home page</a> first.', true); return; }
    sb.rpc("timesheet_status").then(function (res) {
      var st = res.data;
      if (!st || !(st.is_admin || st.is_manager)) { state("Timecards are for the office and crew managers."); return; }
      if (!st.is_admin) {
        mode = "team";
        document.title = "Team Timesheets - Morabito Crew";
        $("modeLabel").textContent = "Team Timesheets"; $("modeLabel").hidden = false;
        $("footRole").textContent = "Your team only";
        ["dlBtn", "approveBtn", "reopenBtn"].forEach(function (id) { $(id).hidden = true; });
      }
      var q = (location.search.match(/[?&]week=(\d{4}-\d{2}-\d{2})/) || [])[1];
      week = q && d(q).getDay() === 1 ? q : lastWeek();
      load();
    });
  });
})();
