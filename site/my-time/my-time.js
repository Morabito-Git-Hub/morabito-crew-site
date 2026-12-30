// Morabito Crew: My Timesheet (view only). Each person sees their own weeks; managers also see
// the people whose time off they approve; Nick, Abby and Brittani see everyone. The database
// functions timesheet_people() and my_timesheet() decide who can see what. Nothing here edits.
(function () {
  "use strict";
  var CFG = window.CREW_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var STATUS = { current: "This week", in_review: "Waiting on review", final: "Final" };
  var DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var people = [], everyone = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function d(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function md(s) { var x = d(s); return MON[x.getMonth()] + " " + x.getDate(); }
  function hrs(n) {
    var v = Math.round((+n || 0) * 100) / 100;
    return v.toFixed(2).replace(/\.?0+$/, "") || "0";
  }
  function clock(t) {
    if (!t) return "";
    var p = String(t).split(":"), h = +p[0], m = p[1] || "00";
    return (h % 12 || 12) + ":" + m + (h < 12 ? " AM" : " PM");
  }
  function pair(i, o) {
    if (!i && !o) return "";
    return (clock(i) || "?") + " - " + (clock(o) || "?");
  }
  function state(t, isHtml) {
    var el = $("state");
    if (isHtml) el.innerHTML = t; else el.textContent = t || "";
    el.hidden = !t;
  }

  function dayRow(x) {
    var punches = [pair(x.in1, x.out1), pair(x.in2, x.out2)].filter(Boolean);
    var extra = [];
    if (+x.vacation) extra.push("Vacation " + hrs(x.vacation));
    if (+x.sick) extra.push("Sick/personal " + hrs(x.sick));
    if (+x.holiday) extra.push("Holiday " + hrs(x.holiday));
    var total = (+x.worked || 0) + (+x.vacation || 0) + (+x.sick || 0) + (+x.holiday || 0);
    var marks = (x.lunch_deducted ? '<b class="mk" title="Lunch taken off">L</b>' : "") +
                (x.adjusted ? '<b class="mk" title="Adjusted by the office">&#9998;</b>' : "");
    var dt = d(x.date);
    return '<div class="mt-day' + (x.future ? " future" : "") + '">' +
      '<div class="mt-dname">' + DOW[dt.getDay()] + "<span>" + md(x.date) + "</span></div>" +
      '<div class="mt-punch">' +
        (punches.length ? punches.map(esc).join("<br>") : '<span class="none">' + (x.future ? "" : "No punches") + "</span>") +
        (extra.length ? '<span class="mt-extra">' + esc(extra.join(", ")) + "</span>" : "") +
      "</div>" +
      '<div class="mt-hrs">' + (x.future && !total ? "" : hrs(total)) + marks + "</div>" +
    "</div>";
  }

  function weekCard(w) {
    var sums = [["Worked", w.worked], ["Regular", w.regular], ["Overtime", w.overtime],
                ["Vacation", w.vacation], ["Sick/personal", w.sick], ["Holiday", w.holiday]]
      .filter(function (s, i) { return i < 2 || +s[1]; })
      .map(function (s) { return s[0] + " <b>" + hrs(s[1]) + "</b>"; }).join("<span>&middot;</span>");
    return '<details class="mt-week st-' + esc(w.status) + '"' + (w.status === "current" ? " open" : "") + ">" +
      "<summary>" +
        '<div class="mt-wk"><div class="mt-dates">' + md(w.week_start) + " - " + md(w.week_end) + "</div>" +
        '<span class="mt-badge">' + esc(STATUS[w.status] || w.status) + "</span></div>" +
        '<div class="mt-tot">' + hrs(w.total) + "<small>hours</small></div>" +
      "</summary>" +
      '<div class="mt-body"><div class="mt-sums">' + sums + "</div>" +
        (w.days || []).map(dayRow).join("") +
      "</div></details>";
  }

  function load(memberId) {
    $("weeks").innerHTML = "";
    state("Loading...");
    sb.rpc("my_timesheet", memberId ? { p_member: memberId } : {}).then(function (res) {
      if (res.error) {
        state(/only see your own/i.test(res.error.message || "")
          ? "You can only see your own timesheet."
          : "Couldn't load the timesheet. Check your signal and try again.");
        return;
      }
      var t = res.data || {};
      if (!t.has_timesheet) {
        state(people.length ? "Pick a person above to see their timesheet."
                            : "There's no timesheet for you here. Call the office if that's wrong.");
        return;
      }
      $("title").textContent = t.is_me ? "My Timesheet" : t.name + "'s Timesheet";
      var weeks = t.weeks || [];
      state("");
      $("weeks").innerHTML = weeks.length ? weeks.map(weekCard).join("")
                                          : '<p class="mt-empty">No hours on file yet.</p>';
      $("key").hidden = false;
    }, function () { state("Couldn't load the timesheet. Check your signal and try again."); });
  }

  var office = CFG.OFFICE_PHONE || "";
  var digits = office.replace(/[^\d+]/g, "");
  $("officeTel").textContent = office;
  $("officeTel").href = digits.length >= 7 ? "tel:" + digits : "#";
  $("person").addEventListener("change", function () { load(this.value); });
  // People no longer on the crew keep their history; they're listed only when Show inactive is ticked.
  function fillPeople(first) {
    var keep = $("person").value;
    people = everyone.filter(function (p) { return $("showInactive").checked || p.active !== false; });
    var me = people.filter(function (p) { return p.is_me; })[0];
    if (people.length > 1 || (people.length === 1 && !me)) {
      var crewName = { lawn: "Lawn", tree: "Tree", office: "Office" };
      $("person").innerHTML = people.map(function (p) {
        var label = p.is_me ? p.name + " (me)" : p.name + (p.crew ? " - " + (crewName[p.crew] || p.crew) : "") +
          (p.active === false ? " (inactive)" : "");
        return '<option value="' + esc(p.member_id) + '">' + esc(label) + "</option>";
      }).join("");
      $("pickWrap").hidden = false;
      var still = people.some(function (p) { return p.member_id === keep; });
      if (still) { $("person").value = keep; if (first) load(keep); }
      else load(people[0].member_id);
    } else if (first) {
      load(null);
    }
  }
  $("showInactive").addEventListener("change", function () { fillPeople(false); });

  sb.auth.getSession().then(function (r) {
    if (!(r && r.data && r.data.session)) {
      state('Sign in on the <a href="/">Morabito Crew home screen</a> first.', true);
      return;
    }
    sb.rpc("timesheet_people").then(function (res) {
      everyone = (res && res.data) || [];
      var hasInactive = everyone.some(function (p) { return p.active === false; });
      $("inactiveWrap").hidden = !hasInactive;
      fillPeople(true);
    }, function () { load(null); });
  });
})();
