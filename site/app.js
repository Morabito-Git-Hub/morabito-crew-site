(function () {
  "use strict";

  var CFG = window.CREW_CONFIG || {};
  var CACHE_KEY = "crew-tiles-v2";

  var ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    dollar: '<path d="M12 3v18"/><path d="M16.5 7.5c0-1.9-2-3-4.5-3s-4.5 1.1-4.5 3 2 2.7 4.5 3.2 4.5 1.4 4.5 3.3-2 3-4.5 3-4.5-1.1-4.5-3"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M8 7h7"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".6"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
    form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
    snow: '<path d="M12 2v20M4.9 6.5l14.2 11M19.1 6.5 4.9 17.5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    app: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
    sos: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    timecard: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h3M8 16h3"/><circle cx="15.5" cy="14.5" r="2.5"/><path d="M15.5 13.5v1l.7.5"/>'
  };
  var TYPE_ICON = { pdf: "file", form: "form", doc: "book", app: "app", phone: "phone", link: "link" };
  var TYPE_LABEL = { pdf: "PDF", form: "Form", doc: "Doc", app: "App", phone: "Call", link: "Open" };

  function svg(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.folder) + "</svg>";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) {
    u = String(u || "").trim();
    return /^(https:\/\/|tel:|mailto:)/i.test(u) ? u : "";
  }
  // Links to this app's own pages open in place (and on whichever address the app is on).
  var OWN_HOSTS = ["crew.morabitolawnandtreecare.com", "morabito-crew.netlify.app", location.host];
  function ownPath(u) {
    try { var x = new URL(u); return OWN_HOSTS.indexOf(x.host) >= 0 ? x.pathname + x.search + x.hash : ""; }
    catch (e) { return ""; }
  }
  function setLink(a, u) {
    var url = safeUrl(u), own = ownPath(url);
    if (own) {
      a.href = own;
      // Files like the handbook PDF open in their own tab, so the installed app keeps a way back.
      if (/\.pdf$/i.test(own.split(/[?#]/)[0])) { a.target = "_blank"; a.rel = "noopener"; }
      return;
    }
    a.href = url;
    if (!/^tel:/i.test(url)) { a.target = "_blank"; a.rel = "noopener"; }
  }

  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  function visibleItems(items) {
    return (items || []).filter(function (it) {
      if (!safeUrl(it.url)) return false;
      var p = (it.platform || "").toLowerCase();
      if (p === "ios") return isIOS || (!isIOS && !isAndroid);
      if (p === "android") return isAndroid || (!isIOS && !isAndroid);
      return true;
    });
  }

  // ---------- Data (Supabase) ----------
  // Table portal_tiles: rows with the same tile name are grouped into one tile.
  function groupRows(rows) {
    var map = {}, order = [];
    rows.forEach(function (r) {
      var name = (r.tile || "").trim();
      if (!name) return;
      var key = name.toLowerCase();
      if (!map[key]) { map[key] = { title: name, subtitle: "", icon: "", note: "", items: [] }; order.push(key); }
      var t = map[key];
      if (!t.subtitle && r.subtitle) t.subtitle = r.subtitle;
      if (!t.icon && r.icon) t.icon = String(r.icon).toLowerCase();
      if (!t.note && r.note) t.note = r.note;
      if (r.link) t.items.push({ label: r.item || name, type: (r.type || "link").toLowerCase(), url: r.link, platform: r.platform || "" });
    });
    return order.map(function (k) { return map[k]; });
  }

  var sb = null;
  if (window.supabase && CFG.SUPABASE_URL && CFG.SUPABASE_KEY) {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }

  function loadTiles() {
    return sb.from("portal_tiles")
      .select("sort,tile,subtitle,icon,note,item,type,link,platform")
      .order("sort", { ascending: true })
      .then(function (res) {
        if (res.error) throw res.error;
        var tiles = groupRows(res.data || []);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(tiles)); } catch (e) {}
        return tiles;
      })
      .catch(function () {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch (e) { return []; }
      });
  }

  // ---------- Render ----------
  var grid = document.getElementById("grid");
  // The time tools live together on the Time & PTO page (/time/): their own tiles stay off home.
  var TIME_TILES = ["time clock", "time off", "my timesheet", "timecards"];
  function timeTile() {
    var a = document.createElement("a");
    a.className = "tile"; a.id = "timeTile"; a.href = "/time/";
    a.innerHTML = '<span class="ico">' + svg("clock") + "</span>" +
      '<span class="t">Time &amp; PTO</span><span class="s">Timesheets, time clock, time off</span>';
    return a;
  }
  function render(tiles) {
    grid.innerHTML = "";
    var timeAdded = false;
    tiles.forEach(function (t) {
      if (TIME_TILES.indexOf(String(t.title || "").toLowerCase()) >= 0) {
        if (!timeAdded) { grid.appendChild(timeTile()); timeAdded = true; }
        return;
      }
      var items = visibleItems(t.items);
      if (!items.length) return;
      var single = items.length === 1 && !t.note;
      var el = document.createElement(single ? "a" : "button");
      el.className = "tile";
      if (single) {
        setLink(el, items[0].url);
      } else {
        el.type = "button";
        el.addEventListener("click", function () { openGroup(t, items); });
      }
      el.innerHTML =
        '<span class="ico">' + svg(t.icon) + "</span>" +
        (items.length > 1 ? '<span class="count">' + items.length + "</span>" : "") +
        '<span class="t">' + esc(t.title) + "</span>" +
        (t.subtitle ? '<span class="s">' + esc(t.subtitle) + "</span>" : "");
      grid.appendChild(el);
    });
    if (!timeAdded && tiles.length) grid.insertBefore(timeTile(), grid.firstChild);
    if (lastStatus) markTimeTile(lastStatus);
  }

  // ---------- Timesheet approval banner ----------
  var bannerEl = document.getElementById("banner");
  var lastStatus = null;
  function markTimeTile(s) {
    var a = document.getElementById("timeTile");
    if (!a || a.querySelector(".badge-due")) return;
    var t = s.my_team, now = Date.now(), late = now >= new Date(s.deadline).getTime(), label = "";
    if (t && t.total > 0 && t.approved < t.total && !s.processed) label = late ? "Late" : "Due Tue";
    else if (s.is_admin && !s.processed && (s.teams || []).length &&
             (now >= new Date(s.ready_after).getTime() || s.teams.every(function (x) { return x.approved >= x.total; }))) label = "Ready";
    if (!label) return;
    var b = document.createElement("span");
    b.className = "badge-due" + (label === "Late" ? " late" : ""); b.textContent = label;
    a.appendChild(b);
  }
  function loadBanner() {
    if (!window.CrewBanner || !bannerEl) return;
    window.CrewBanner.render(sb, bannerEl).then(function (s) { lastStatus = s; if (s) markTimeTile(s); });
  }

  // ---------- Sheets ----------
  var backdrop = document.getElementById("backdrop");
  var openSheetEl = null;
  function showSheet(el) {
    openSheetEl = el; el.hidden = false; backdrop.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeSheet() {
    if (openSheetEl) openSheetEl.hidden = true;
    openSheetEl = null; backdrop.hidden = true; document.body.style.overflow = "";
  }
  backdrop.addEventListener("click", closeSheet);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", closeSheet); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });

  function openGroup(t, items) {
    var sheet = document.getElementById("sheet");
    document.getElementById("sheetTitle").textContent = t.title;
    var note = document.getElementById("sheetNote");
    note.hidden = !t.note; note.textContent = t.note || "";
    var list = document.getElementById("sheetList");
    list.innerHTML = "";
    items.forEach(function (it) {
      var type = (it.type || "link").toLowerCase();
      var li = document.createElement("li");
      var a = document.createElement("a");
      setLink(a, it.url);
      a.innerHTML = '<span class="mini">' + svg(TYPE_ICON[type] || "link") + "</span>" +
        "<span>" + esc(it.label) + "</span>" +
        '<span class="badge ' + esc(type) + '">' + esc(TYPE_LABEL[type] || "Open") + "</span>";
      li.appendChild(a); list.appendChild(li);
    });
    showSheet(sheet);
  }

  // ---------- Install ----------
  var installBtn = document.getElementById("installBtn");
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); deferred = e; installBtn.hidden = false;
  });
  if (!isStandalone && isIOS) installBtn.hidden = false;
  installBtn.addEventListener("click", function () {
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.finally(function () { deferred = null; installBtn.hidden = true; });
      return;
    }
    var steps = document.getElementById("installSteps");
    steps.innerHTML = isIOS
      ? "<li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Scroll and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>"
      : "<li>Open this page in <b>Chrome</b>.</li><li>Tap the <b>&#8942;</b> menu at the top right.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li>";
    showSheet(document.getElementById("installHelp"));
  });
  window.addEventListener("appinstalled", function () { installBtn.hidden = true; });

  // ---------- Offline ----------
  var off = document.getElementById("offline");
  function net() { off.hidden = navigator.onLine; }
  window.addEventListener("online", net); window.addEventListener("offline", net); net();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
  }

  // ---------- Sign in ----------
  var signin = document.getElementById("signin");
  var greeting = document.getElementById("greeting");
  var emailForm = document.getElementById("emailForm");
  var codeForm = document.getElementById("codeForm");
  var emailIn = document.getElementById("email");
  var codeIn = document.getElementById("code");
  var msg = document.getElementById("signinMsg");
  var signOutBtn = document.getElementById("signOutBtn");
  var pendingEmail = "";

  function say(text, isErr) { msg.textContent = text || ""; msg.className = "msg" + (isErr ? " err" : ""); }

  function showSignin() {
    grid.innerHTML = ""; greeting.hidden = true; lastStatus = null;
    if (bannerEl) { bannerEl.innerHTML = ""; bannerEl.hidden = true; } signin.hidden = false; signOutBtn.hidden = true;
    codeForm.hidden = true; emailForm.hidden = false; codeIn.value = ""; say("");
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
  }

  function showPortal(user) {
    signin.hidden = true; signOutBtn.hidden = false;
    var h = new Date().getHours();
    var part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    greeting.textContent = part + ", crew"; greeting.hidden = false;
    try { render(JSON.parse(localStorage.getItem(CACHE_KEY)) || []); } catch (e) {}
    sb.from("crew_members").select("name").limit(1).then(function (r) {
      var first = r && r.data && r.data[0] && String(r.data[0].name || "").split(" ")[0];
      if (first) greeting.textContent = part + ", " + first;
    });
    loadTiles().then(function (tiles) {
      if (!tiles.length) {
        grid.innerHTML = '<p class="muted">You\'re signed in, but this email isn\'t on the crew list. Call the office at ' + esc(CFG.OFFICE_PHONE || "") + '.</p>';
        return;
      }
      render(tiles);
      addEmergencyTile();
      addInboxTile();
      loadBanner();
    });
  }

  // Office only: a tile for the anonymous feedback inbox, with a count of new ones.
  function addInboxTile() {
    sb.rpc("am_i_feedback_reader").then(function (r) {
      if (!r || r.data !== true) return;
      sb.from("crew_feedback").select("id", { count: "exact", head: true }).eq("status", "new").then(function (c) {
        if (document.getElementById("inboxTile")) return;
        var n = (c && c.count) || 0;
        var a = document.createElement("a");
        a.className = "tile"; a.id = "inboxTile"; a.href = "/feedback/inbox/";
        a.innerHTML = '<span class="ico">' + svg("inbox") + "</span>" +
          (n ? '<span class="badge-new">' + n + " new</span>" : "") +
          '<span class="t">Feedback Inbox</span><span class="s">Office only</span>';
        grid.appendChild(a);
      });
    });
  }

  // Every crew member: each person's DOB and emergency contact (crew_emergency_contacts()).
  function addEmergencyTile() {
    if (document.getElementById("emergencyTile")) return;
    var a = document.createElement("a");
    a.className = "tile"; a.id = "emergencyTile"; a.href = "/emergency/";
    a.innerHTML = '<span class="ico">' + svg("sos") + "</span>" +
      '<span class="t">Emergency Contacts</span><span class="s">Crew DOB and who to call</span>';
    grid.appendChild(a);
  }

  function friendly(err) {
    var m = (err && (err.message || err.msg)) || "";
    if (/crew list|not allowed|signups? not allowed|403/i.test(m)) return "That email isn't on the Morabito crew list. Ask the office to add you.";
    if (/rate|too many|seconds/i.test(m)) return "Please wait a minute before asking for another code.";
    if (/expired|invalid/i.test(m)) return "That code didn't work or has expired. Check it or send a new one.";
    return "Something went wrong. Check your signal and try again.";
  }

  emailForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var email = emailIn.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say("Enter a valid email address.", true); return; }
    var btn = document.getElementById("sendBtn"); btn.disabled = true; say("Sending your code...");
    sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + "/" } })
      .then(function (r) {
        btn.disabled = false;
        if (r.error) { say(friendly(r.error), true); return; }
        pendingEmail = email;
        emailForm.hidden = true; codeForm.hidden = false; codeIn.value = ""; codeIn.focus();
        say("Check " + email + " for your code. It can take a minute, and check spam too.");
      });
  });

  codeForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var token = codeIn.value.replace(/\D/g, "");
    if (token.length < 6) { say("Enter the code from the email.", true); return; }
    var btn = document.getElementById("verifyBtn"); btn.disabled = true; say("Signing in...");
    sb.auth.verifyOtp({ email: pendingEmail, token: token, type: "email" }).then(function (r) {
      btn.disabled = false;
      if (r.error) { say(friendly(r.error), true); return; }
      say("");
    });
  });

  document.getElementById("backBtn").addEventListener("click", function () {
    codeForm.hidden = true; emailForm.hidden = false; say(""); emailIn.focus();
  });

  signOutBtn.addEventListener("click", function () {
    try { localStorage.removeItem("crew-emergency-v1"); } catch (e) {}
    sb.auth.signOut();
  });

  if (!sb) {
    signin.hidden = false; emailForm.hidden = true;
    say("Morabito Crew isn't connected yet. Check back soon.", true);
  } else {
    // Draw the portal once per signed-in person. A token refresh (TOKEN_REFRESHED) or a repeat
    // SIGNED_IN for the same person changes nothing on screen, so it must not rerun showPortal:
    // its queries can kick off another refresh, and with a wrong device clock that loops until
    // Supabase answers 429 and the person is signed out (Dec 22). Work is deferred out of the
    // callback, as Supabase advises, so no query runs while the auth lock is held.
    var shownUserId = null;
    sb.auth.onAuthStateChange(function (event, session) {
      if (event === "TOKEN_REFRESHED") return;
      var user = session && session.user;
      setTimeout(function () {
        if (user) {
          if (user.id === shownUserId) return;
          shownUserId = user.id;
          showPortal(user);
        } else {
          shownUserId = null;
          try { localStorage.removeItem("crew-emergency-v1"); } catch (e) {}
          showSignin();
        }
      }, 0);
    });
  }
})();
