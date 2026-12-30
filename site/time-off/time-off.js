// Morabito Crew: time off. Everyone sees their balances, sends requests and sees their
// requests. Approvers get an Approvals tab, the management group (Nick, Abby, Allison,
// Brittani) gets a Calendar of everyone's pending and approved time off and a Balances tab
// (Allison: lawn, Abby: tree, Nick and Brittani: everyone; scoped by pto_balances()), and the payroll
// role (Brittani only) gets the Payroll tab with the "Recorded in ADP" boxes.
// Managers can change their crew's time off, waiting or approved (edit_time_off, 010_edit_time_off.sql):
// approvers their own crew, Nick and Brittani everyone; once it's recorded in ADP only the payroll role.
// All data goes through the database functions in 003_time_off.sql and later migrations.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var $ = function (id) { return document.getElementById(id); };
  var KIND = { vacation: "Vacation", sick: "Sick / personal", unpaid: "Unpaid", off: "Time off" };
  var STATUS = { pending: "Waiting", approved: "Approved", denied: "Not approved", cancelled: "Cancelled" };
  var me = null, rows = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function d(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function day(s) { return d(s).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); }
  function range(r) { return r.start_date === r.end_date ? day(r.start_date) : day(r.start_date) + " to " + day(r.end_date); }
  function hrs(n) { n = Number(n); return (Math.round(n * 10) / 10).toString(); }
  function state(t) { $("state").textContent = t || ""; }
  function today() { var n = new Date(); return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0"); }
  function notify(id, event) { sb.functions.invoke("time-off-notify", { body: { id: id, event: event } }).catch(function () {}); }
  function cleanErr(e) {
    var m = (e && e.message) || "";
    return /time|hours|dates|crew|office|request|waiting|unpaid|weeks|payroll|cancel|changed|note|pick|week/i.test(m) ? m : "That didn't go through. Check your signal and try again.";
  }

  // ---------- Edit time off (managers; edit_time_off decides who may change what) ----------
  // r needs id, employee, kind, start_date, end_date, hours, note, status; entered_in_payroll if known.
  function editLink(r) {
    var wrap = document.createElement("div"); wrap.className = "edit-wrap";
    var b = document.createElement("button"); b.type = "button"; b.className = "linkbtn";
    b.textContent = r.status === "pending" ? "Edit request" : "Edit time off";
    b.addEventListener("click", function () {
      b.hidden = true;
      wrap.appendChild(editForm(r, function () { b.hidden = false; }));
    });
    wrap.appendChild(b);
    return wrap;
  }
  function editForm(r, onClose) {
    var f = document.createElement("form"); f.className = "edit-form"; f.noValidate = true;
    var nm = "ek" + r.id + Math.random().toString(36).slice(2, 7);
    var who = String(r.employee || "").split(" ")[0] || "them";
    var own = r.mine != null ? r.mine : (me && r.employee === me.name);
    var kinds = r.kind === "off" ? "" :
      '<fieldset class="kinds"><legend>Type</legend>' + ["vacation", "sick", "unpaid"].map(function (k) {
        return '<label><input type="radio" name="' + nm + '" value="' + k + '"' + (r.kind === k ? " checked" : "") + "><span>" + esc(KIND[k]) + "</span></label>";
      }).join("") + "</fieldset>";
    f.innerHTML =
      '<p class="edit-h">Change ' + esc(own ? "your" : who + "'s") + " " + (r.status === "approved" ? "approved time off" : "request") + "</p>" + kinds +
      '<div class="row2"><div><label class="lbl">First day</label><input class="inp" type="date" data-f="s" value="' + esc(r.start_date) + '"></div>' +
      '<div><label class="lbl">Last day</label><input class="inp" type="date" data-f="e" value="' + esc(r.end_date) + '"></div></div>' +
      '<label class="lbl">Total hours</label><input class="inp" type="number" data-f="h" min="0.25" max="400" step="0.25" inputmode="decimal" value="' + esc(Number(r.hours)) + '">' +
      '<label class="lbl">Note <span class="opt">(optional)</span></label><textarea class="inp" data-f="n" rows="2" maxlength="1000"></textarea>' +
      (r.entered_in_payroll ? '<p class="req-sub edit-warn">This is already recorded in ADP. Saving moves it back to "To record in ADP" so you can update ADP.</p>' : "") +
      (r.status === "approved" ? '<p class="req-sub">It stays approved, with you as the approver.</p>' : "") +
      (own ? "" : '<label class="paycheck"><input type="checkbox" data-f="em" checked> Email ' + esc(who) + " about the change</label>") +
      '<div class="btns"><button type="submit" class="btn-ok">Save changes</button><button type="button" class="btn-no">Cancel</button></div>' +
      '<p class="msg" role="status" aria-live="polite"></p>';
    var q = function (k) { return f.querySelector('[data-f="' + k + '"]'); };
    var msg = f.querySelector(".msg");
    q("n").value = r.note || "";
    q("s").addEventListener("change", function () { if (!q("e").value || q("e").value < q("s").value) q("e").value = q("s").value; });
    f.querySelector(".btn-no").addEventListener("click", function () { f.remove(); onClose(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var k = (f.querySelector('input[name="' + nm + '"]:checked') || {}).value || r.kind;
      var s = q("s").value, en = q("e").value || s, h = parseFloat(q("h").value);
      if (!s || en < s) { msg.className = "msg err"; msg.textContent = "Check the dates."; return; }
      if (!(h > 0)) { msg.className = "msg err"; msg.textContent = "Enter how many hours."; return; }
      var btns = f.querySelectorAll("button"); btns.forEach(function (b) { b.disabled = true; });
      msg.className = "msg"; msg.textContent = "Saving...";
      var email = q("em") ? q("em").checked : false;
      sb.rpc("edit_time_off", { p_id: r.id, p_kind: k, p_start: s, p_end: en, p_hours: h, p_note: q("n").value }).then(function (res) {
        if (res.error) {
          btns.forEach(function (b) { b.disabled = false; });
          msg.className = "msg err"; msg.textContent = cleanErr(res.error); return;
        }
        var out = res.data || {};
        if (email && out.can_email) notify(r.id, "edited");
        var done = "Changed " + (own ? "your" : r.employee + "'s") + " time off: " + (out.summary || "saved") + "." +
          (out.was_in_payroll ? " It's back on the Payroll list to update in ADP." : "") +
          (email && out.can_email ? " " + who + " gets an email." : "");
        load().then(function () { state(done); window.scrollTo({ top: 0, behavior: "smooth" }); });
      });
    });
    return f;
  }
  function changedLine(r) {
    if (!r.edit_summary) return null;
    var p = document.createElement("p"); p.className = "req-sub";
    p.textContent = "Changed" + (r.edited_by ? " by " + r.edited_by : "") + ": " + r.edit_summary;
    return p;
  }

  // Weekdays between two dates x 8 hours, as a starting guess for the hours box.
  function guessHours() {
    var s = $("start").value, e = $("end").value || s;
    if (!s || e < s) return;
    var n = 0, x = d(s), end = d(e);
    while (x <= end) { var w = x.getDay(); if (w !== 0 && w !== 6) n++; x.setDate(x.getDate() + 1); }
    $("hours").value = n * 8 || 8;
  }

  // ---------- Balances ----------
  function drawMe() {
    var set = me.balance_as_of != null;
    $("vacN").textContent = set ? hrs(me.vacation_available) : "--";
    $("sickN").textContent = set ? hrs(me.sick_available) : "--";
    $("vacP").textContent = Number(me.vacation_pending) ? hrs(me.vacation_pending) + " waiting for approval" : "";
    $("sickP").textContent = Number(me.sick_pending) ? hrs(me.sick_pending) + " waiting for approval" : "";
    $("asOf").textContent = set
      ? "Balances from payroll as of " + day(me.balance_as_of) + ", minus time approved since. Questions? Ask the office."
      : "Your balances aren't set up in the app yet. Ask the office for your hours.";
    $("goesTo").textContent = me.approver ? "Your request goes to " + me.approver.split(" ")[0] + " to approve." : "";
    if (!me.can_request) $("formCard").hidden = true;
    if (me.self_managed) {
      // Nick: no PTO bank and no approval. His days go straight onto the management calendar.
      document.querySelector(".balances").hidden = true; $("asOf").hidden = true;
      document.querySelector(".kinds").hidden = true;
      $("formCard").querySelector("h1").textContent = "Log time off";
      $("goesTo").textContent = "No approval needed. Your days go straight onto the management calendar.";
      $("sendBtn").textContent = "Add to calendar";
      $("hoursHint").textContent = "A full day is 8 hours. Change it for half days.";
      $("start").removeAttribute("min");
    }
    if (me.is_approver || me.is_admin || me.is_manager) $("tabs").hidden = false;
    if (me.is_manager) $("calTab").hidden = false;
    if (me.is_manager || me.sees_all_balances) { $("tabs").hidden = false; $("balTab").hidden = false; }
    if (me.is_admin) { $("officeTab").hidden = false; $("adpDue").textContent = adpDueText(); }
  }

  // ---------- Lists ----------
  function item(r, opts) {
    var li = document.createElement("li");
    li.className = "fb-item" + (r.mine_to_decide ? " waiting" : "");
    li.innerHTML =
      '<div class="req-top">' +
        (opts.who ? '<span class="who">' + esc(r.employee) + "</span>" : "") +
        '<span class="kind">' + esc(KIND[r.kind]) + "</span>" +
        '<span class="kind k-' + esc(r.status) + '">' + esc(r.self_managed && r.status === "approved" ? "Logged" : STATUS[r.status]) + "</span>" +
        '<span class="when">' + hrs(r.hours) + " hrs</span>" +
      "</div>" +
      '<div class="req-dates">' + esc(range(r)) + "</div>" +
      (opts.who && r.mine_to_decide && r.kind !== "unpaid" && r.vacation_left != null
        ? '<p class="req-sub">' + esc(r.employee.split(" ")[0]) + " has " +
          hrs(r.kind === "sick" ? r.sick_left : r.vacation_left) + " " + (r.kind === "sick" ? "sick/personal" : "vacation") +
          " hours left, counting requests still waiting.</p>" : "") +
      (r.status !== "pending" && r.decided_by && !r.self_managed ? '<p class="req-sub">' + esc(STATUS[r.status]) + " by " + esc(r.decided_by) + "</p>" : "") +
      (r.status === "pending" && !opts.who ? '<p class="req-sub">Waiting on ' + esc(r.approver) + "</p>" : "");
    if (r.note) { var p = document.createElement("p"); p.className = "req-note"; p.textContent = r.note; li.appendChild(p); }
    if (r.decision_note) { var q = document.createElement("p"); q.className = "req-sub"; q.textContent = "Note: " + r.decision_note; li.appendChild(q); }
    var ch = changedLine(r); if (ch) li.appendChild(ch);
    if (opts.payroll && r.payroll_changed && !r.entered_in_payroll) {
      var pc = document.createElement("p"); pc.className = "req-sub edit-warn";
      pc.textContent = "Changed after it was recorded in ADP. Update it in ADP, then tick the box again.";
      li.appendChild(pc);
    }

    var selfLogged = r.self_managed && r.status === "approved";
    // The database decides (can_cancel): waiting requests, and approved time off whose first day is
    // still in the future and that the office hasn't ticked "Recorded in ADP". After that only the office can change it.
    var canCancel = r.can_cancel != null ? r.can_cancel : (r.status === "pending" || selfLogged);
    var approvedCancel = r.status === "approved" && !selfLogged;
    if (r.mine && !opts.who && r.status === "approved" && !selfLogged && !canCancel && r.end_date >= today()) {
      var locked = document.createElement("p"); locked.className = "req-sub";
      locked.textContent = r.start_date > today()
        ? "Already recorded in payroll. To change it, ask the office."
        : "This time off has started. To change it, ask the office.";
      li.appendChild(locked);
    }
    if (r.mine && canCancel && !opts.who) {
      var c = document.createElement("button"); c.type = "button"; c.className = "linkbtn";
      c.textContent = selfLogged ? "Remove" : approvedCancel ? "Cancel this time off" : "Cancel request";
      var armed = false;
      c.addEventListener("click", function () {
        if (approvedCancel && !armed) {
          // Approved time off: ask once more on the button itself, so a stray tap doesn't undo it.
          armed = true; c.classList.add("armed");
          c.textContent = "Tap again to cancel. You'll be working " + (r.start_date === r.end_date ? "that day" : "those days") + ".";
          setTimeout(function () { if (armed && !c.disabled) { armed = false; c.classList.remove("armed"); c.textContent = "Cancel this time off"; } }, 6000);
          return;
        }
        c.disabled = true;
        sb.rpc("cancel_time_off", { p_id: r.id }).then(function (res) {
          if (res.error) { c.disabled = false; state(cleanErr(res.error)); return; }
          if (!selfLogged) notify(r.id, "cancelled"); load();
        });
      });
      li.appendChild(c);
    }
    if (opts.decide && r.mine_to_decide) {
      var box = document.createElement("div"); box.className = "decide";
      box.innerHTML = '<input type="text" maxlength="1000" placeholder="Note back (optional)">' +
        '<div class="btns"><button type="button" class="btn-ok">Approve</button><button type="button" class="btn-no">Don\'t approve</button></div>';
      var note = box.querySelector("input");
      box.querySelectorAll("button").forEach(function (b) {
        b.addEventListener("click", function () {
          var ok = b.classList.contains("btn-ok");
          box.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
          sb.rpc("decide_time_off", { p_id: r.id, p_approve: ok, p_note: note.value }).then(function (res) {
            if (res.error) { box.querySelectorAll("button").forEach(function (x) { x.disabled = false; }); state(cleanErr(res.error)); return; }
            notify(r.id, "decided"); load();
          });
        });
      });
      li.appendChild(box);
    }
    if (opts.who && r.can_edit && !r.mine_to_decide) li.appendChild(editLink(r));
    if (opts.payroll && r.status === "approved") {
      var lab = document.createElement("label"); lab.className = "paycheck";
      lab.innerHTML = '<input type="checkbox"' + (r.entered_in_payroll ? " checked" : "") + "> Recorded in ADP";
      var cb = lab.querySelector("input");
      cb.addEventListener("change", function () {
        cb.disabled = true;
        sb.rpc("mark_time_off_in_payroll", { p_id: r.id, p_done: cb.checked }).then(function (res) {
          cb.disabled = false;
          if (res.error) { cb.checked = !cb.checked; state(cleanErr(res.error)); return; }
          r.entered_in_payroll = cb.checked; setTimeout(drawLists, 600);
        });
      });
      li.appendChild(lab);
    }
    return li;
  }
  function fill(ul, list, opts, empty) {
    ul.innerHTML = "";
    if (!list.length) { ul.innerHTML = '<li class="empty">' + esc(empty) + "</li>"; return; }
    list.forEach(function (r) { ul.appendChild(item(r, opts)); });
  }
  function drawLists() {
    fill($("mineList"), rows.filter(function (r) { return r.mine; }), {}, "No requests yet.");
    var waiting = rows.filter(function (r) { return r.mine_to_decide; });
    fill($("approveList"), waiting, { who: true, decide: true }, "Nothing waiting on you.");
    fill($("decidedList"), rows.filter(function (r) { return !r.mine && !r.mine_to_decide && r.status !== "pending" && r.decided_by && me && r.decided_by === me.name; }).slice(0, 20), { who: true }, "Nothing yet.");
    $("approveCount").textContent = waiting.length; $("approveCount").hidden = !waiting.length;
    if (me && me.is_admin) {
      var byStart = function (a, b) { return a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0; };
      // Self-managed time off (Nick) has no PTO bank, so it never needs recording in ADP.
      var todo = rows.filter(function (r) { return r.status === "approved" && !r.entered_in_payroll && !r.self_managed; }).sort(byStart);
      fill($("officeList"), todo, { who: true, payroll: true }, "Nothing to record. You're caught up.");
      fill($("officePending"), rows.filter(function (r) { return r.status === "pending"; }).sort(byStart), { who: true }, "Nothing waiting.");
      fill($("officeDone"), rows.filter(function (r) { return r.status === "approved" && r.entered_in_payroll && !r.self_managed; }).slice(0, 20), { who: true, payroll: true }, "Nothing recorded yet.");
      $("adpCount").textContent = todo.length; $("adpCount").hidden = !todo.length;
    }
  }

  function load() {
    state("");
    return Promise.all([sb.rpc("my_time_off"), sb.rpc("time_off_list")]).then(function (res) {
      if (res[0].error || !res[0].data || !res[0].data.length) { state("You're not set up for time off yet. Ask the office."); return; }
      me = res[0].data[0]; rows = res[1].data || [];
      $("app").hidden = false; drawMe(); drawLists(); cal.refresh(); bals.refresh();
    });
  }

  // ---------- Payroll timing ----------
  // Brittani enters payroll in ADP Monday to Wednesday 5 PM for a Thursday payday.
  function adpDueText() {
    var n = new Date(), w = n.getDay(), add = (3 - w + 7) % 7;
    if (w === 3 && n.getHours() >= 17) add = 7;
    var due = new Date(n.getFullYear(), n.getMonth(), n.getDate() + add);
    return "Approved time off to enter in ADP. Next payroll entry is due " +
      due.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) +
      " by 5 PM. Tick each one once it's recorded.";
  }

  // ---------- Calendar (management only; the database checks this too) ----------
  var cal = (function () {
    var month = null, data = [], roster = [], picked = null, loaded = false, seq = 0;
    function iso(x) { return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); }
    function gridStart() { var f = new Date(month.getFullYear(), month.getMonth(), 1); f.setDate(f.getDate() - f.getDay()); return f; }
    function first(n) { return String(n || "").split(" ")[0]; }
    function filtered() {
      var e = $("fEmp").value, c = $("fCrew").value, st = $("fStatus").value;
      return data.filter(function (r) {
        return (!e || r.employee === e) && (!c || r.crew === c) && (!st || r.status === st);
      });
    }
    function fillRoster() {
      var sel = $("fEmp"), keep = sel.value, c = $("fCrew").value;
      sel.innerHTML = '<option value="">Everyone</option>';
      roster.filter(function (p) { return !c || p.crew === c; }).forEach(function (p) {
        var o = document.createElement("option"); o.value = p.employee; o.textContent = p.employee; sel.appendChild(o);
      });
      sel.value = keep; if (sel.value !== keep) sel.value = "";
    }
    function draw() {
      var list = filtered(), grid = $("calGrid"), start = gridStart(), t = today();
      $("calTitle").textContent = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      grid.innerHTML = "";
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(function (w) {
        var h = document.createElement("div"); h.className = "cal-dow"; h.textContent = w; grid.appendChild(h);
      });
      for (var i = 0; i < 42; i++) {
        var x = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), ds = iso(x);
        var on = list.filter(function (r) { return r.start_date <= ds && r.end_date >= ds; });
        var cell = document.createElement("button");
        cell.type = "button";
        cell.className = "cal-day" + (x.getMonth() !== month.getMonth() ? " out" : "") + (ds === t ? " today" : "") +
          (x.getDay() === 0 || x.getDay() === 6 ? " wknd" : "") + (picked === ds ? " picked" : "") + (on.length ? " has" : "");
        cell.setAttribute("aria-label", x.toDateString() + ", " + on.length + " off");
        var html = '<span class="cal-n">' + x.getDate() + "</span>";
        on.slice(0, 3).forEach(function (r) { html += '<span class="cal-tag s-' + esc(r.status) + '">' + esc(first(r.employee)) + "</span>"; });
        if (on.length > 3) html += '<span class="cal-more">+' + (on.length - 3) + "</span>";
        cell.innerHTML = html;
        (function (d) { cell.addEventListener("click", function () { picked = picked === d ? null : d; draw(); }); })(ds);
        grid.appendChild(cell);
      }
      var mStart = iso(new Date(month.getFullYear(), month.getMonth(), 1));
      var mEnd = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));
      var shown = picked
        ? list.filter(function (r) { return r.start_date <= picked && r.end_date >= picked; })
        : list.filter(function (r) { return r.start_date <= mEnd && r.end_date >= mStart; });
      $("calListTitle").textContent = picked ? "Off on " + day(picked) : "Off in " + month.toLocaleDateString(undefined, { month: "long" });
      var ul = $("calList"); ul.innerHTML = "";
      if (!shown.length) { ul.innerHTML = '<li class="empty">No time off ' + (picked ? "that day." : "this month.") + "</li>"; return; }
      shown.forEach(function (r) {
        var li = document.createElement("li"); li.className = "fb-item";
        li.innerHTML =
          '<div class="req-top"><span class="who">' + esc(r.employee) + "</span>" +
          (r.crew ? '<span class="kind">' + esc(r.crew.charAt(0).toUpperCase() + r.crew.slice(1)) + "</span>" : "") +
          '<span class="kind">' + esc(KIND[r.kind]) + "</span>" +
          '<span class="kind k-' + esc(r.status) + '">' + esc(STATUS[r.status]) + "</span>" +
          '<span class="when">' + hrs(r.hours) + " hrs</span></div>" +
          '<div class="req-dates">' + esc(range(r)) + "</div>" +
          (r.status === "pending" ? '<p class="req-sub">Waiting on ' + esc(r.approver) + "</p>" : "");
        var ch = changedLine(r); if (ch) li.appendChild(ch);
        if (r.can_edit) li.appendChild(editLink(r));
        ul.appendChild(li);
      });
    }
    function fetchMonth() {
      var s = gridStart(), e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 41), my = ++seq;
      $("calList").innerHTML = '<li class="empty">Loading...</li>';
      return sb.rpc("time_off_calendar", { p_from: iso(s), p_to: iso(e) }).then(function (res) {
        if (my !== seq) return;
        if (res.error) { data = []; state(cleanErr(res.error)); } else { data = res.data || []; }
        draw();
      });
    }
    function move(n) { month = new Date(month.getFullYear(), month.getMonth() + n, 1); picked = null; fetchMonth(); }
    function open() {
      if (!loaded) {
        loaded = true;
        var n = new Date(); month = new Date(n.getFullYear(), n.getMonth(), 1);
        $("calPrev").addEventListener("click", function () { move(-1); });
        $("calNext").addEventListener("click", function () { move(1); });
        $("calToday").addEventListener("click", function () { var n = new Date(); month = new Date(n.getFullYear(), n.getMonth(), 1); picked = today(); fetchMonth(); });
        $("fCrew").addEventListener("change", function () { fillRoster(); draw(); });
        $("fEmp").addEventListener("change", draw);
        $("fStatus").addEventListener("change", draw);
        sb.rpc("time_off_roster").then(function (res) { roster = res.data || []; fillRoster(); });
      }
      fetchMonth();
    }
    return { open: open, refresh: function () { if (loaded) fetchMonth(); } };
  })();

  // ---------- Balances (managers; the database decides who sees whom) ----------
  var bals = (function () {
    var list = [], loaded = false, openNames = {}, openDates = {};
    var CREW = { lawn: "Lawn", tree: "Tree", office: "Office" };
    function cap(c) { return CREW[c] || "No crew"; }
    function num(n) { return n == null ? "--" : hrs(n); }
    function histItem(h, asOf, t, who) {
      var li = document.createElement("li");
      var future = h.start_date > t;
      li.className = "hist-row";
      li.innerHTML =
        '<span class="hist-d">' + esc(range(h)) + "</span>" +
        '<span class="kind">' + esc(KIND[h.kind] || h.kind) + "</span>" +
        (h.status === "pending" ? '<span class="kind k-pending">Waiting</span>' : future ? '<span class="kind k-upcoming">Upcoming</span>' : "") +
        '<span class="hist-h">' + hrs(h.hours) + " hrs</span>";
      if (h.edit_summary) { var c = document.createElement("span"); c.className = "hist-ch"; c.textContent = "Changed: " + h.edit_summary; li.appendChild(c); }
      if (h.can_edit && h.id) li.appendChild(editLink(Object.assign({ employee: who }, h)));
      return li;
    }
    function card(p) {
      var t = today();
      var det = document.createElement("details");
      det.className = "pcard c-" + (p.crew || "none");
      if (openNames[p.employee]) det.open = true;
      det.addEventListener("toggle", function () { openNames[p.employee] = det.open; });
      var set = p.balance_as_of != null;
      var summary = document.createElement("summary");
      summary.innerHTML =
        '<span class="p-name">' + esc(p.employee) + '<span class="p-crew">' + esc(cap(p.crew)) + (p.active === false ? " - Inactive" : "") + "</span></span>" +
        (p.self_managed ? '<span class="p-nums"><span class="p-none">No PTO bank</span></span>'
          : !p.set_up || !set ? '<span class="p-nums"><span class="p-none">Not set up</span></span>'
          : '<span class="p-nums"><span class="p-num v"><b>' + num(p.vacation_available) + '</b>vac</span>' +
            '<span class="p-num s"><b>' + num(p.sick_available) + "</b>sick</span></span>") +
        '<span class="p-chev" aria-hidden="true"></span>';
      det.appendChild(summary);

      var body = document.createElement("div"); body.className = "p-body";
      if (p.self_managed) {
        body.innerHTML = '<p class="req-sub">Logs his own days off. No vacation or sick bank to track.</p>';
      } else if (!p.set_up || !set) {
        body.innerHTML = '<p class="req-sub">No time off balances in the app yet.</p>';
      } else {
        body.innerHTML =
          '<div class="balances mini">' +
            '<div class="bal"><span class="bal-l">Vacation</span><span class="bal-n">' + num(p.vacation_available) + '</span><span class="bal-s">hours left</span>' +
              '<span class="bal-p">' + (Number(p.vacation_pending) ? hrs(p.vacation_pending) + " waiting for approval" : "") + "</span></div>" +
            '<div class="bal"><span class="bal-l">Sick / personal</span><span class="bal-n">' + num(p.sick_available) + '</span><span class="bal-s">hours left</span>' +
              '<span class="bal-p">' + (Number(p.sick_pending) ? hrs(p.sick_pending) + " waiting for approval" : "") + "</span></div>" +
          "</div>" +
          (p.approver ? '<p class="req-sub">Approver: ' + esc(p.approver) + "</p>" : "");
      }
      var hist = p.history || [];
      var btn = document.createElement("button");
      btn.type = "button"; btn.className = "linkbtn p-dates";
      var lab = function () { return (openDates[p.employee] ? "Hide dates off" : "Show dates off") + " (" + hist.length + ")"; };
      btn.textContent = lab();
      var wrap = document.createElement("div"); wrap.className = "p-hist"; wrap.hidden = !openDates[p.employee];
      if (!hist.length) {
        wrap.innerHTML = '<p class="empty">No time off on record.</p>';
      } else {
        var asOf = p.balance_as_of;
        var since = hist.filter(function (h) { return !asOf || h.start_date >= asOf; });
        var before = hist.filter(function (h) { return asOf && h.start_date < asOf; });
        if (since.length) {
          var h1 = document.createElement("h3"); h1.className = "hist-h3";
          h1.textContent = asOf ? "Since " + day(asOf) : "Time off";
          var u1 = document.createElement("ul"); u1.className = "hist";
          since.forEach(function (h) { u1.appendChild(histItem(h, asOf, t, p.employee)); });
          wrap.appendChild(h1); wrap.appendChild(u1);
        }
        if (before.length) {
          var h2 = document.createElement("h3"); h2.className = "hist-h3";
          h2.textContent = "Before " + day(asOf);
          var n2 = document.createElement("p"); n2.className = "req-sub";
          n2.textContent = "Already counted in the " + day(asOf) + " balance. These came from payroll records, so a date may be the pay week rather than the exact day.";
          var u2 = document.createElement("ul"); u2.className = "hist";
          before.forEach(function (h) { u2.appendChild(histItem(h, asOf, t, p.employee)); });
          wrap.appendChild(h2); wrap.appendChild(n2); wrap.appendChild(u2);
        }
      }
      btn.addEventListener("click", function () {
        openDates[p.employee] = !openDates[p.employee];
        wrap.hidden = !openDates[p.employee]; btn.textContent = lab();
      });
      body.appendChild(btn); body.appendChild(wrap);
      det.appendChild(body);
      return det;
    }
    function draw() {
      var box = $("balList"), c = $("bCrew").value, f = $("bFind").value.trim().toLowerCase();
      var inc = $("bInactive").checked;
      $("bInactiveWrap").hidden = !list.some(function (p) { return p.active === false; });
      var shown = list.filter(function (p) {
        return (inc || p.active !== false) && (!c || p.crew === c) && (!f || p.employee.toLowerCase().indexOf(f) >= 0);
      });
      box.innerHTML = "";
      if (!shown.length) { box.innerHTML = '<p class="empty">' + (list.length ? "No one matches." : "No one on your crew yet.") + "</p>"; return; }
      var lastCrew = null, all = me && me.sees_all_balances;
      shown.forEach(function (p) {
        if (all && p.crew !== lastCrew) {
          var h = document.createElement("h2"); h.className = "sub"; h.textContent = cap(p.crew); box.appendChild(h);
          lastCrew = p.crew;
        }
        box.appendChild(card(p));
      });
      var asOf = list.filter(function (p) { return p.balance_as_of; }).map(function (p) { return p.balance_as_of; }).sort().pop();
      $("balAsOf").textContent = asOf
        ? "Balances from payroll as of " + day(asOf) + ", minus time approved since. Hours waiting for approval aren't taken off yet."
        : "";
    }
    function fetch() {
      $("balList").innerHTML = '<p class="empty">Loading...</p>';
      return sb.rpc("pto_balances").then(function (res) {
        if (res.error) { list = []; $("balList").innerHTML = '<p class="empty">' + esc(cleanErr(res.error)) + "</p>"; return; }
        list = res.data || []; draw();
      });
    }
    function open() {
      if (!loaded) {
        loaded = true;
        if (me && me.sees_all_balances) {
          $("balTools").hidden = false;
          $("balIntro").textContent = "Hours left for everyone. Tap a name for details.";
        }
        $("bCrew").addEventListener("change", draw);
        $("bFind").addEventListener("input", draw);
        $("bInactive").addEventListener("change", draw);
      }
      fetch();
    }
    return { open: open, refresh: function () { if (loaded) fetch(); } };
  })();

  // ---------- Tabs ----------
  document.querySelectorAll(".tabs .chip").forEach(function (c) {
    c.addEventListener("click", function () {
      document.querySelectorAll(".tabs .chip").forEach(function (x) { x.classList.remove("on"); });
      c.classList.add("on");
      ["mine", "approve", "cal", "bal", "office"].forEach(function (t) { $("tab-" + t).hidden = t !== c.getAttribute("data-tab"); });
      if (c.getAttribute("data-tab") === "cal") cal.open();
      if (c.getAttribute("data-tab") === "bal") bals.open();
    });
  });
  if (location.hash === "#calendar") setTimeout(function () { var b = $("calTab"); if (b && !b.hidden) b.click(); }, 300);
  if (location.hash === "#balances") setTimeout(function () { var b = $("balTab"); if (b && !b.hidden) b.click(); }, 300);
  if (location.hash === "#approvals") setTimeout(function () { var b = document.querySelector('[data-tab="approve"]'); if (b) b.click(); }, 300);

  // ---------- Form ----------
  $("start").min = today();
  $("start").addEventListener("change", function () { if (!$("end").value || $("end").value < $("start").value) $("end").value = $("start").value; $("end").min = $("start").value; guessHours(); });
  $("end").addEventListener("change", guessHours);
  $("reqForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var kind = (document.querySelector('input[name="kind"]:checked') || {}).value;
    var s = $("start").value, en = $("end").value || s, h = parseFloat($("hours").value);
    var msg = $("formMsg");
    if (!s) { msg.className = "msg err"; msg.textContent = "Pick your first day off."; return; }
    if (!(h > 0)) { msg.className = "msg err"; msg.textContent = "Enter how many hours."; return; }
    var btn = $("sendBtn"); btn.disabled = true; msg.className = "msg"; msg.textContent = "Sending...";
    sb.rpc("submit_time_off", { p_kind: kind, p_start: s, p_end: en, p_hours: h, p_note: $("note").value }).then(function (res) {
      btn.disabled = false;
      if (res.error) { msg.className = "msg err"; msg.textContent = cleanErr(res.error); return; }
      if (me.self_managed) { msg.textContent = "Added to the management calendar."; }
      else {
        notify(res.data, "submitted");
        msg.textContent = "Sent to " + (me.approver || "your manager").split(" ")[0] + ". You'll get an email when it's decided.";
      }
      $("reqForm").reset(); load();
    });
  });

  sb.auth.getSession().then(function (s) {
    if (!s.data || !s.data.session) {
      state(""); $("state").innerHTML = 'Sign in on <a href="/">Morabito Crew</a> first, then come back here.'; return;
    }
    load();
  });
})();
