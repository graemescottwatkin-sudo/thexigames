/* HiLo XI — game.js
 *
 * The browser holds names and context. It holds ONE value — the first — and
 * every call goes up to be judged; the value it was called against comes
 * back with the verdict and the row's source. A board with its values in the
 * page would be a board with its answer key in the page.
 *
 * THE RULES ARE THE OWNER'S, in js/scoring.js: eleven clocks, one per call,
 * a right call worth up to ten, three substitutions, runs of five worth two
 * more, 114 the ceiling. This file is the page: the landing the family
 * shares, the ladder of two rows, the clock, the answers list, the share.
 */
var BUILD = "v002y";

(function () {
  "use strict";

  window.HILOXI_BUILD = BUILD;
  try { console.log("HiLo XI build " + BUILD); } catch (e) {}

  var S = window.HL_SCORING;
  var $ = function (id) { return document.getElementById(id); };
  var PREFIX = "xihl.";
  var RESULTS_KEY = PREFIX + "results";
  var DOT = "·";

  /* ---- state ---------------------------------------------------------- */
  var serverDay = null, todayBoard = null, catalog = null, archiveDays = null;
  /* HAS THE DAILY FETCH ANSWERED AT ALL? `!todayBoard` is true both when there
     is no board today and while the request is still in flight, and the button
     could not tell those apart — so a slow load was told "No board today",
     which is a wrong answer given at the exact moment a new player is deciding
     whether the game works. */
  var dailySettled = false;
  /* TODAY'S BOARD NUMBER, from the server. Every game counts the same number
     from the same day one since 6 September 2026, and it is the number in the
     board's address — so the hero says it, as the crossword's always has. Kept
     beside serverDay rather than worked out from it: the server decides what
     day it is and therefore what number today wears. */
  var todayNo = null;
  var g = null;      /* the round in play */

  /* ---- the live league table -------------------------------------------
     THE ONE GAME THAT CLIMBS. Every other board opens on 114 and loses points
     to the clock; this one banks up from nothing, so the ladder rises under
     the player rather than sinking — bottom of the table at kick-off and up
     it as the calls go in. Eleven right at full value plus the run bonus is
     114, which is why it belongs on the same ladder as the rest.

     This is also the accessor HiLo never had: the score was computed inline
     wherever it was needed and existed nowhere by name. */
  function liveScore(g) {
    if (!g) return 0;
    return S.score(g.results, g.worths);
  }


  function freshRound(board, mode, meta) {
    return {
      token: board.token, board: board, mode: mode, day: meta.day || null,
      kicker: meta.kicker || "", step: 0,
      results: [], worths: [], values: [board.rows[0].value], sources: [],
      subsUsed: 0, over: false, awaitingNext: false, inflight: false,
      clockStart: null, ticker: null, startedAt: Date.now(), elapsed: 0,
    };
  }

  /* ---- formatting ----------------------------------------------------- */
  function fmt(v, unit) {
    if (v === undefined || v === null) return "?";
    if (unit === "pounds") return "£" + Number(v).toLocaleString("en-GB");
    if (unit === "count") return Number(v).toLocaleString("en-GB");
    /* HEIGHT, AND THE UNIT IS PART OF THE VALUE. A bare 175 on a Taller/Shorter
       board reads as a count of something; the board's own subtitle says what
       the number is, but the ladder shows the numbers alone. */
    if (unit === "cm") return Number(v).toLocaleString("en-GB") + " cm";
    /* "year" lands here and is right: a year is its own rendering. "date" also
       lands here and is NOT — its values are a whole count of days, so this
       would print 8036 where a date belongs. No board has ever used it; see
       units_test, which refuses the day one does. */
    return String(v);
  }
  /* A live age, on a board of people: the reveal reads "born 4 January
     1986, age 40", worked out from today each time. */
  function bornText(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T00:00:00Z"); if (isNaN(d.getTime())) return "";
    var now = new Date(), age = now.getUTCFullYear() - d.getUTCFullYear();
    var m = now.getUTCMonth() - d.getUTCMonth();
    if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
    var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return "born " + d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear() + ", age " + age;
  }
  function faces(board) {
    var d = board.direction || {};
    return { hi: d.higher || "Higher", lo: d.lower || "Lower" };
  }

  /* ---- the durable record and the account ------------------------------ */
  function readResults() {
    try { var r = JSON.parse(localStorage.getItem(RESULTS_KEY) || "[]"); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }
  function recordResult(rec) {
    try {
      /* FIRST RESULT BANKED WINS, the family's merge rule. */
      var all = readResults();
      if (all.some(function (r) { return r && r.day === rec.day; })) return;
      all.push(rec);
      localStorage.setItem(RESULTS_KEY, JSON.stringify(all.slice(-800)));
    } catch (e) {}
    pushResults();
  }
  var account = null;
  function accountNote(what, err) {
    try { console.warn("[account] " + what + " failed:", err && err.message ? err.message : err); } catch (e) {}
  }
  function apiAuth(path, body) {
    var opts = { method: body ? "POST" : "GET", headers: { "X-XI-Games": "1" }, credentials: "same-origin" };
    if (body) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  }
  function pushResults() {
    if (!account) return Promise.resolve(null);
    return apiAuth("/api/account/migrate", { game: "hilo", results: readResults() })
      .catch(function (e) { accountNote("push", e); return null; });
  }
  function pullResults() {
    if (!account) return Promise.resolve(null);
    return apiAuth("/api/account/results?game=hilo").then(function (r) {
      var remote = (r && r.results) || [];
      if (!remote.length) return null;
      /* The account's row wins outright; an unpushed local row survives. */
      var byDay = {};
      readResults().forEach(function (x) { if (x && x.day) byDay[x.day] = x; });
      remote.forEach(function (x) { if (x && x.day) byDay[x.day] = x; });
      var merged = Object.keys(byDay).sort().map(function (k) { return byDay[k]; });
      try { localStorage.setItem(RESULTS_KEY, JSON.stringify(merged.slice(-800))); } catch (e) {}
      renderForm();
      return merged.length;
    }).catch(function (e) { accountNote("pull", e); return null; });
  }
  /* THE CHROME OWNS THE IDENTITY. Its account sheet announces a sign-in, a
     sign-out or a rename on document as xi:account; this game answers by
     syncing its own results, which is the one part that is still its own. */
  document.addEventListener("xi:account", function (ev) {
    var d = ev.detail || {};
    if (d.type === "signout") { account = null; return; }
    syncAccount();
  });
  function syncAccount() {
    return apiAuth("/api/auth/session").then(function (r) {
      account = (r && r.user) || null;
      if (!account) return null;
      return pushResults().then(pullResults);
    }).catch(function (e) { accountNote("session", e); return null; });
  }

  /* The permalink is read from the path by the shared chrome, which states
     its shape once for the family — see shared/xi-chrome.js, and
     functions/_lib/permalink.js for the server's half. */
  function permalinkKey() {
    return window.XIChrome && window.XIChrome.permalink ? window.XIChrome.permalink.read() : null;
  }

  /* ---- the landing ----------------------------------------------------- */
  function api(path) {
    return fetch("/api/hilo/" + path, { headers: { Accept: "application/json" } })
      .then(function (r) {
        return r.json().then(function (j) {
          if (r.ok) return j;
          /* The status rides with the message: the page branches on the code
             and shows the sentence, rather than matching on wording that will
             change the first time somebody edits it. */
          var e = new Error(j.error || String(r.status));
          e.status = r.status;
          throw e;
        });
      });
  }
  function renderForm() {
    var el = $("homeRun"), title = $("homeRunTitle") || {};   // the form is one row now, with no title (the owner, 27 Sep 2026)
    if (!el || !window.XIChrome) return;
    var done = readResults().filter(function (r) { return r && r.day; })
      .sort(function (x, y) { return x.day < y.day ? -1 : 1; });
    if (!done.length) {
      title.textContent = "No run yet";
      el.innerHTML = window.XIChrome.formChips([]) + '<span class="run-none">Play today to start one.</span>';
      return;
    }
    var days = done.map(function (r) { return r.day; });
    var last = days[days.length - 1];
    var yest = serverDay ? new Date(Date.parse(serverDay + "T00:00:00Z") - 86400000).toISOString().slice(0, 10) : null;
    var run = 0;
    if (last === serverDay || last === yest) {
      run = 1;
      for (var i = days.length - 1; i > 0; i--) {
        var prev = new Date(Date.parse(days[i] + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
        if (days[i - 1] === prev) run++; else break;
      }
    }
    var best = 1, walk = 1;
    for (var k = 1; k < days.length; k++) {
      var back = new Date(Date.parse(days[k] + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
      walk = days[k - 1] === back ? walk + 1 : 1;
      if (walk > best) best = walk;
    }
    title.textContent = run + " day run";
    el.innerHTML = window.XIChrome.formChips(done.map(function (r) { return r.score; })) +
      '<span class="run-best">best ' + best + "</span>";
  }
  function fillClubs() {
    var sel = $("homeClubSelect");
    if (!sel || !window.XI_CLUBS) return;
    var chosen = "";
    try { chosen = localStorage.getItem("xi.club") || ""; } catch (e) {}
    sel.innerHTML = '<option value="">Random club</option>';
    window.XI_CLUBS.forEach(function (c) { var o = document.createElement("option"); o.value = c; o.textContent = c; sel.appendChild(o); });
    sel.value = chosen;
    sel.onchange = function () { try { localStorage.setItem("xi.club", sel.value); } catch (e) {} };
  }
  function todayResult() {
    return readResults().find(function (r) { return r && r.day === serverDay; }) || null;
  }
  function renderHero() {
    if (!todayBoard) {
      $("startTitle").textContent = "No board today";
      $("startSub").textContent = "The calendar has a gap. The clubs are open.";
      $("startState").textContent = "";
      return;
    }
    if ($("startKicker")) {
      $("startKicker").textContent = todayNo ? "TODAY · #" + XINo.shown(todayNo) : "TODAY";
    }
    $("startTitle").textContent = todayBoard.category;
    /* The hero says what the number means, then the rule that settles the
       awkward cases, quietly, under it.

       The rule used to be left to the cover, which every board gets EXCEPT
       this one: the daily hero calls startRound directly, so the cover never
       appears and the second sentence was shown nowhere at all. It decides
       real boards — "Retired players only, so nothing moves" is the answer to
       the first question anyone asks — and a rule only the author knows is
       not a rule. Said here, before the clock, which is what the cover is
       for on every other path. */
    var sp = subtitleParts(todayBoard.subtitle);
    $("startSub").textContent = sp.lead;
    if ($("startFine")) $("startFine").textContent = sp.note;
    var had = todayResult();
    $("startState").textContent = had
      ? "Played " + DOT + " " + had.score + " pts " + DOT + " " + ({ W: "Win", D: "Draw", L: "Loss" }[had.result] || "")
      : "Eleven calls " + DOT + " a clock on each";
  }
  /* THE BOARD OF THE WEEK: one club board, picked by the ISO week so everyone
     gets the same one and it turns over on Monday with nothing stored. */
  var featured = null;
  function weekIndex() {
    var d = new Date();
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 604800000);
  }
  function renderFeatured() {
    var all = [];
    (catalog || []).forEach(function (c) { c.boards.forEach(function (b) { all.push({ club: c.name, slug: c.slug, id: b.id, subtitle: b.subtitle }); }); });
    all.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    featured = all.length ? all[weekIndex() % all.length] : null;
    $("homeFeaturedName").textContent = featured ? featured.club : "—";
    $("homeFeaturedState").textContent = featured ? "Managers, earlier or later" : "";
    /* No count of club boards on the card (the owner, 27 Sep 2026). */
  }
  function renderLanding() {
    renderHero(); renderFeatured(); renderForm(); fillClubs();
    $("homePreviousCount").textContent = archiveDays
      ? (archiveDays.length ? archiveDays.length + (archiveDays.length === 1 ? " day so far" : " days so far") : "The first day is today")
      : "Every day so far";
  }

  /* ---- previous puzzles ------------------------------------------------ */
  function hideArchive() {
    $("archivePanel").classList.add("hidden");
    $("homePrevious").setAttribute("aria-expanded", "false");
  }
  function toggleArchive() {
    var panel = $("archivePanel");
    if (!panel.classList.contains("hidden")) { hideArchive(); return; }
    panel.classList.remove("hidden");
    $("homePrevious").setAttribute("aria-expanded", "true");
    renderArchive();
    if (panel.scrollIntoView) panel.scrollIntoView({ block: "nearest" });
  }
  /* WHAT THE BOARD IS, AND THE SMALL PRINT UNDER IT.

     A subtitle is written as two sentences: what the number means, then the
     rule that settles the awkward cases. "The year he first took charge,
     caretaker spells included. A man with more than one spell is dated by his
     first." — 111 characters, set as one block, and the first half is the
     only part most people need before they press Kick off.

     Split rather than shortened. The second sentence decides real boards and
     throwing it away would leave a rule that only the author knows; it is
     said quietly, under the line that answers the question. The data is not
     touched: the bank still holds one subtitle, and this is a decision about
     how to show it. */
  function subtitleParts(sub) {
    var s = String(sub || "").trim();
    var cut = s.search(/\.\s+\S/);
    if (cut === -1) return { lead: s, note: "" };
    return { lead: s.slice(0, cut + 1), note: s.slice(cut + 1).trim() };
  }

  function dayLabel(day) {
    var d = new Date(day + "T00:00:00Z");
    if (isNaN(d.getTime())) return day;
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  /* HOW FAR BACK THE ARCHIVE IS OPEN WITHOUT AN ACCOUNT. Carried down with
     the board — the server owns the rule, the page only draws it — and no
     locks at all until a payload has said so: drawing padlocks over a rule
     the page has not heard of would be inventing one. */
  var freeArchiveDays = null;
  function archiveLocked(day) {
    if (freeArchiveDays == null || !serverDay) return false;
    var chrome = window.XIChrome && window.XIChrome.account;
    if (!chrome) return false;
    if (chrome.user()) return false;
    if (chrome.available && !chrome.available()) return false;
    var back = Math.round(
      (Date.parse(serverDay + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / 86400000);
    return back > freeArchiveDays;
  }

  function renderArchive() {
    var list = $("archiveList");
    if (!list || !archiveDays) return;
    var played = {};
    readResults().forEach(function (r) { if (r && r.day) played[r.day] = r; });
    list.innerHTML = "";
    if (!archiveDays.length) {
      var empty = document.createElement("li"); empty.className = "arch-empty";
      empty.textContent = "The first day is today — come back tomorrow.";
      list.appendChild(empty); $("archiveSub").textContent = ""; return;
    }
    var left = 0;
    archiveDays.forEach(function (e) {
      var rec = played[e.day]; if (!rec) left++;
      var li = document.createElement("li");
      var b = document.createElement("button"); b.type = "button";
      b.className = "arch-row" + (rec ? " done" : "") + (archiveLocked(e.day) ? " locked" : "");
      b.setAttribute("data-day", e.day);
      var day = document.createElement("span"); day.className = "arch-day"; day.textContent = dayLabel(e.day);
      var theme = document.createElement("span"); theme.className = "arch-theme"; theme.textContent = e.category;
      var state = document.createElement("span"); state.className = "arch-state";
      state.textContent = rec ? (rec.score != null ? rec.score + " pts" : "Played") : "To play";
      b.appendChild(day); b.appendChild(theme); b.appendChild(state); li.appendChild(b); list.appendChild(li);
    });
    $("archiveSub").textContent = left === 0 ? "You have played every day so far." : left + (left === 1 ? " day" : " days") + " to play";
  }

  /* ---- opening a board ------------------------------------------------- */
  var pending = null;   /* a board opened and not yet kicked off */
  function show(id) {
    /* AT FULL TIME THE BOARD STAYS. These screens were exclusive, so the
       eleventh call hid the ladder, the settled rows and the answers sheet —
       every value, every source quote, the whole record of what was just
       played — and left a score card. The crossword never did it: its result
       opens beside the grid and the grid stays. Scrambled was brought to that
       behaviour first; this is the same change in this game's shape.

       What is kept is what can be READ: the ladder, the calls as they settled
       and the eleven with their sources. What goes is what belongs to a round
       in progress — the live pair, the two call buttons, Next, the question
       and the rule that explains a substitution. */
    var full = id === "screenResults";
    ["screenStart", "screenGame", "screenResults"].forEach(function (s) {
      $(s).hidden = full ? !(s === "screenResults" || s === "screenGame") : s !== id;
    });
    $("screenGame").classList.toggle("finished", full);
    /* The round and Full Time are locked to the screen; the landing is a page
       and scrolls. See checkRoom(). */
    document.body.classList.toggle("playing", id === "screenGame");
    document.body.classList.toggle("fulltime", full);
    window.scrollTo(0, 0);
    queueRoom();
  }

  /* ---- the locked screen --------------------------------------------------

     The owner's ruling, 24 Sep 2026: while playing, the page is the screen and
     nothing scrolls, at every size, with the elements scaling up. The
     stylesheet does the locking (body.locked); this is the one way out of it.

     The calls that have settled pile up above the live pair and scroll inside
     their own panel -- a list that grows is allowed to scroll in itself, the
     page is not -- and the panel is held at its newest so the live pair is
     always the thing in view. If the live pair cannot be seen whole, or the
     stage cannot hold the question and the calls (large system text, a very
     short screen), the page goes back to scrolling rather than hide either. */
  function checkRoom() {
    var body = document.body, screen = $("screenGame");
    var want = !!screen && !screen.hidden;
    body.classList.toggle("locked", want);
    if (!want) return;
    var stage = document.querySelector("#screenGame .stage"), rows = $("rows"), live = $("live");
    var liveShown = live && getComputedStyle(live).display !== "none";
    if (rows) rows.scrollTop = rows.scrollHeight;
    if ((stage && stage.scrollHeight > stage.clientHeight + 1) ||
        (liveShown && rows.clientHeight + 1 < live.offsetHeight)) {
      body.classList.remove("locked");
    }
    if (rows) rows.scrollTop = rows.scrollHeight;
  }
  var roomQueued = false;
  function queueRoom() {
    if (roomQueued) return;
    roomQueued = true;
    (window.requestAnimationFrame || setTimeout)(function () { roomQueued = false; checkRoom(); });
  }
  window.addEventListener("resize", queueRoom);
  /* A board on its card, covered, the first clock waiting for Kick off. */
  function coverBoard(board, mode, meta) {
    pending = { board: board, mode: mode, meta: meta };
    hideArchive();
    drawBoard(freshRound(board, mode, meta));
    $("kickKicker").textContent = meta.kicker || "BOARD";
    $("kickTitle").textContent = board.category;
    /* The cover is where the whole of it belongs: it is the last thing read
       before the clock starts, and the small print is small. */
    var sp = subtitleParts(board.subtitle);
    $("kickNote").textContent = sp.lead + (mode === "free" ? " " + DOT + " Free play, no run at stake." : "");
    var fine = $("kickFine");
    if (fine) fine.textContent = sp.note;
    $("kickCover").classList.remove("hidden");
    $("screenGame").classList.add("covered");
    show("screenGame");
  }
  /* `which` is a day for the archive list, which is keyed by day, or
     { no: n } for a permalink, which is a board number. The server resolves
     either — see functions/api/hilo/daily.js — and answers with BOTH, so this
     never converts one into the other. */
  function openDay(which, kicker) {
    var q = which && which.no !== undefined
      ? "daily?no=" + encodeURIComponent(which.no)
      : "daily?day=" + encodeURIComponent(which);
    api(q).then(function (r) {
      var day = r.day;
      if (typeof r.freeArchiveDays === "number") freeArchiveDays = r.freeArchiveDays;
      if (!r.board) { toast("No board that day"); return; }
      coverBoard(r.board, day === serverDay ? "daily" : "free", { day: day === serverDay ? day : null, kicker: kicker, no: r.no, boardDay: day });
      /* The address follows the board, and today's keeps the plain one. It is
         the board NUMBER since 6 September 2026 — one address shape for the
         family — and the number comes from the server's answer rather than
         from any arithmetic here. */
      if (window.XIChrome && window.XIChrome.permalink) {
        if (day === serverDay) window.XIChrome.permalink.clear("hilo");
        else window.XIChrome.permalink.show("hilo", String(r.no));
      }
    }, function (err) {
      /* A BOARD THAT NEEDS AN ACCOUNT IS NOT A FAILURE. Reached by following
         a link to an old day, since the archive marks the locked ones and
         does not send you here. The sheet carries the reason and is a thing
         to act on, where a toast is a thing to miss. */
      if (err && err.status === 401 && window.XIChrome && window.XIChrome.archive) {
        window.XIChrome.archive.askToRegister(err.message);
        if (window.XIChrome.permalink) window.XIChrome.permalink.clear("hilo");
        return;
      }
      toast("Board unavailable");
    });
  }
  function openBoard(id, kicker) {
    api("board?id=" + encodeURIComponent(id)).then(function (r) {
      coverBoard(r.board, "free", { kicker: kicker });
    }, function () { toast("That board is not available"); });
  }
  function kickOff() {
    if (!pending) return;
    var p = pending; pending = null;
    $("kickCover").classList.add("hidden");
    $("screenGame").classList.remove("covered");
    startRound(p.board, p.mode, p.meta);
  }

  /* ---- the round ------------------------------------------------------- */
  function startRound(board, mode, meta) {
    /* THE FAMILY'S TOP BAR, named with this board as the round starts -- every
       round comes through here, today's and every other: a numbered daily says its
       number and day, and an old one says so; a club or theme board is named
       by the category under the bar and has no number. */
    if (window.XIBar) {
      XIBar.mount($("xiBar"));
      XIBar.set({ name: "HiLo XI", no: XINo.shown(meta.no), day: meta.boardDay || null,
                  old: mode === "free" && meta.no != null,
                  progress: null, clock: null, score: 0, worth: null, subs: null });
    }
    g = freshRound(board, mode, meta);
    g.meta = meta || {};
    drawBoard(g);
    show("screenGame");
    playsStart();
    /* After playsStart, which is what mints the play id this names. */
    startServerClock();
    showCall();
  }
  function drawBoard(round) {
    var b = round.board;
    $("modeLabel").textContent = round.mode === "daily" ? "Today" : (round.kicker || "Free play");
    $("cat").innerHTML = "";
    var catText = document.createTextNode(b.category); $("cat").appendChild(catText);
    /* On the board itself, only the lead: the clock is running and the rule
       has already been read on the cover. */
    var small = document.createElement("small");
    small.textContent = subtitleParts(b.subtitle).lead;
    $("cat").appendChild(small);
    $("srcLine").textContent = b.sourceLine || (b.trueAsOf ? "True as of " + b.trueAsOf + "." : "");
    var ladder = $("ladder"), sheet = $("sheet");
    ladder.innerHTML = ""; sheet.innerHTML = "";
    for (var i = 0; i < S.CALLS; i++) {
      var d = document.createElement("i"); d.textContent = i + 1; ladder.appendChild(d);
      var li = document.createElement("li");
      var n = document.createElement("b"); n.textContent = i + 1;
      var who = document.createElement("span"); var val = document.createElement("em");
      li.appendChild(n); li.appendChild(who); li.appendChild(val); sheet.appendChild(li);
    }
    /* Any earlier settled rows go; the live row stays. */
    Array.prototype.slice.call($("rows").querySelectorAll(".duel.settled")).forEach(function (r) { r.remove(); });
    g = g && g.board === round.board ? g : round;
    showPair(round, true);
    paint(round);
  }
  function rowContext(round, i) {
    if (i === 0) return round.board.rows[0].context || "";
    return (round.contexts && round.contexts[i]) || "";
  }
  function rowBorn(round, i) {
    if (i === 0) return round.board.rows[0].birthDate || "";
    return (round.born && round.born[i]) || "";
  }
  function showPair(round, quiet) {
    var b = round.board, L = b.rows[round.step], R = b.rows[round.step + 1];
    var left = $("left"), right = $("right");
    left.className = "player known"; right.className = "player";
    /* The known side shows what the server has released for it: the first
       row's context comes with the board, every later row's comes with its
       verdict. The hidden side shows its name and nothing else — a context
       is prose about the item and can carry the very date being asked for,
       which is how "In charge until 2026" stood beside a question mark on
       the live page. */
    var Lc = rowContext(round, round.step), Lb = rowBorn(round, round.step);
    left.querySelector(".who").textContent = L.name;
    left.querySelector(".sub").textContent = Lc + (Lb ? (Lc ? " " + DOT + " " : "") + bornText(Lb) : "");
    left.querySelector(".val").textContent = fmt(round.values[round.step], b.unit);
    left.querySelector(".val").className = "val";
    right.querySelector(".who").textContent = R.name;
    right.querySelector(".sub").textContent = "";
    right.querySelector(".val").textContent = "?";
    right.querySelector(".val").className = "val q";
    setVs($("live").querySelector(".vs"), round, round.step);
    var f = faces(b), ref = fmt(round.values[round.step], b.unit);
    /* Name the subject and the reference, every call: the subject is the
       hidden item on the right, the reference the value on the left. */
    $("ask").innerHTML = "";
    var bb = document.createElement("b"); bb.textContent = R.name; $("ask").appendChild(bb);
    $("ask").appendChild(document.createTextNode(" — " + f.lo.toLowerCase() + " or " + f.hi.toLowerCase() + " than " + ref + "?"));
    /* On a narrow unlocked screen the V column, and the gap in it, is hidden;
       the gap is part of how the call is made, so it rides here there. */
    var askGap = gapText(round, round.step);
    if (askGap) {
      var ag = document.createElement("span");
      ag.className = "askGap";
      ag.textContent = " \u00b7 " + askGap;
      $("ask").appendChild(ag);
    }
    $("higher").innerHTML = ""; $("lower").innerHTML = "";
    var hb = document.createElement("b"); hb.textContent = "▲ " + f.hi; var hs = document.createElement("small"); hs.textContent = "than " + ref;
    var lb = document.createElement("b"); lb.textContent = "▼ " + f.lo; var ls = document.createElement("small"); ls.textContent = "than " + ref;
    $("higher").appendChild(hb); $("higher").appendChild(hs); $("lower").appendChild(lb); $("lower").appendChild(ls);
    var canCall = !round.over && !round.awaitingNext && !quiet;
    $("higher").disabled = !canCall; $("lower").disabled = !canCall;
  }
  function showCall() {
    /* Painted here, after the step has moved, and not only when a call
       settles: painted then, the ladder's current mark stayed on the call
       just made, one behind the pair on screen, for the whole of the next
       call. */
    paint(g);
    showPair(g, false);
    startClock();
  }
  /* THE CALL'S LEVEL, Easy / Medium / Hard (the owner, 30 Sep 2026), as a
     chip under the V: how close the two values are, never which is higher.
     `call` is the call's index, 0 for the first. A board without levels
     (club boards, and the dailies served before 1 Oct 2026) shows none. */
  function tierChip(round, call) {
    var t = round.board && round.board.tiers ? round.board.tiers[call] : null;
    if (!t) return null;
    var c = document.createElement("span");
    c.className = "tier tier-" + t;
    c.textContent = t.charAt(0).toUpperCase() + t.slice(1);
    return c;
  }
  /* THE SIZE OF THE DIFFERENCE, "± 15 yellow cards" (the owner, 2 Oct 2026):
     sent only for boards of counts and heights, never which way. */
  function gapText(round, call) {
    var b = round.board || {};
    var g = b.gaps ? b.gaps[call] : null;
    if (g === null || g === undefined || !b.gapUnit) return "";
    /* "± 1 year", not "± 1 years": the bank's singular where it gives one. */
    var unit = g === 1 && b.gapUnitOne ? b.gapUnitOne : b.gapUnit;
    return "\u00b1 " + Number(g).toLocaleString("en-GB") + " " + unit;
  }
  function setVs(el, round, call) {
    el.textContent = "V";
    var chip = tierChip(round, call);
    if (chip) el.appendChild(chip);
    var gt = gapText(round, call);
    if (gt) {
      var gs = document.createElement("span");
      gs.className = "gap";
      gs.textContent = gt;
      el.appendChild(gs);
    }
  }
  function paint(round) {
    Array.prototype.forEach.call($("ladder").children, function (d, i) {
      d.className = round.results[i] === true ? "ok" : round.results[i] === false ? "bad" : (i === round.step && !round.over ? "cur" : "");
    });
    Array.prototype.forEach.call($("sheet").children, function (li, i) {
      var r = round.results[i]; li.className = r === true ? "ok" : r === false ? "bad" : "";
      li.querySelector("span").textContent = r === undefined ? "" : round.board.rows[i + 1].name;
      li.querySelector("em").textContent = r === undefined ? "" : fmt(round.values[i + 1], round.board.unit);
      var old = li.querySelector(".src"); if (old) old.remove();
      var src = round.sources[i + 1];
      if (r !== undefined && src && (src.quote || src.url)) {
        var s = document.createElement("span"); s.className = "src";
        if (src.quote) s.appendChild(document.createTextNode("“" + src.quote + "” "));
        if (src.url) {
          var a = document.createElement("a");
          a.href = src.url; a.target = "_blank"; a.rel = "noopener";
          /* A LINK INTO A RANKED FEED SAYS SO. Rows taken from the league's own
             feed carry a page note, and their URL opens a hundred-row page of
             JSON rather than a tidy table — so the link is labelled for what it
             is, "Premier League official statistics", instead of the bare
             publisher. Derived from the publisher rather than written out, so a
             second feed gets the same treatment without a second rule. */
          a.textContent = src.page && src.publisher
            ? src.publisher + " official statistics"
            : (src.publisher || "source");
          s.appendChild(a);
        }
        /* And WHICH page of it. Without this the link is honest and still
           unhelpful: the owner followed one for Emerson Thome, landed on page
           one of Sheffield Wednesday's list, and found ten rows without him. */
        if (src.page) {
          var pg = document.createElement("small");
          pg.className = "srcPage";
          pg.textContent = " — " + src.page;
          s.appendChild(pg);
        }
        li.appendChild(s);
      }
    });
    var right = 0; for (var i = 0; i < S.CALLS; i++) if (round.results[i] === true) right++;
    $("rightCount").textContent = right;
    var banked = liveScore(round);
    $("banked").textContent = banked;
    Array.prototype.forEach.call($("subs").querySelectorAll("i"), function (dot, i) { dot.classList.toggle("spent", i < round.subsUsed); });
    var leftSubs = S.SUBS - round.subsUsed;
    if (window.XIBar) XIBar.set({ progress: Math.min(round.step + 1, S.CALLS) + "/" + S.CALLS, score: banked,
                                  subs: { left: Math.max(0, leftSubs), of: S.SUBS } });
    $("subs").querySelector("span").textContent = leftSubs <= 0 ? "No substitutions left" : leftSubs + (leftSubs === 1 ? " substitution" : " substitutions");
  }

  /* ---- the clock, one per call ----------------------------------------- */
  function startClock() {
    stopClock();
    g.clockStart = Date.now();
    tick();
    g.ticker = setInterval(tick, 100);
  }
  function stopClock() { if (g && g.ticker) { clearInterval(g.ticker); g.ticker = null; } }
  function tick() {
    if (!g || g.over || g.awaitingNext) return;
    var elapsed = Date.now() - g.clockStart;
    var worth = S.worthAt(elapsed);
    $("callWorth").textContent = worth;
    if (window.XIBar) XIBar.set({ clock: Math.max(0, Math.ceil((S.CLOCK_MS - elapsed) / 1000)) + "s", worth: worth });
    var frac = Math.max(0, 1 - Math.max(0, elapsed - S.GRACE_MS) / (S.CLOCK_MS - S.GRACE_MS));
    $("clockBar").querySelector("i").style.width = (frac * 100) + "%";
    $("clockBar").classList.toggle("low", worth <= 3);
    if (elapsed >= S.CLOCK_MS) timeOut();
  }

  /* ---- a call ---------------------------------------------------------- */
  function call(which) {
    if (!g || g.over || g.awaitingNext || g.inflight) return;
    var elapsed = Date.now() - g.clockStart;
    stopClock();
    g.inflight = true;
    $("higher").disabled = true; $("lower").disabled = true;
    judge(which, function (v) {
      g.inflight = false;
      if (!v) { toast("Could not reach the server"); startClock(); showPair(g, false); return; }
      settle(v, v.right ? S.worthAt(elapsed) : 0, false);
    });
  }
  function timeOut() {
    if (!g || g.over || g.awaitingNext || g.inflight) return;
    stopClock();
    g.awaitingNext = true; g.inflight = true;
    $("higher").disabled = true; $("lower").disabled = true;
    judge("none", function (v) {
      g.inflight = false;
      if (!v) { toast("Could not reach the server"); g.awaitingNext = false; startClock(); showPair(g, false); return; }
      settle(v, 0, true);
    });
  }
  function judge(which, then) {
    var i = g.step + 1, token = g.token;
    fetch("/api/hilo/call", {
      method: "POST", headers: { "Content-Type": "application/json", "X-XI-Games": "1" },
      credentials: "same-origin",
      /* The attempt rides with the call so the server can time it against
         the clock it started. Absent on a round it never saw, which it
         handles by not scoring rather than by refusing to judge. */
      body: JSON.stringify({ token: token, index: i, call: which, playId: playIdOf() }),
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) { then(v && v.index === i ? v : null); })
      .catch(function () { then(null); });
  }
  function settle(v, worth, timedOut) {
    var b = g.board, L = b.rows[g.step], R = b.rows[g.step + 1];
    g.values[g.step + 1] = v.value;
    g.sources[g.step + 1] = v.source || null;
    g.contexts = g.contexts || {}; g.born = g.born || {};
    g.contexts[g.step + 1] = v.context || "";
    g.born[g.step + 1] = v.birthDate || "";
    g.results[g.step] = !!v.right;
    g.worths[g.step] = v.right ? worth : 0;
    if (!v.right) g.subsUsed++;
    /* The settled row: both values, a stamp, and what it cost. */
    var row = document.createElement("div");
    row.className = "duel settled " + (v.right ? "ok" : "bad");
    var l = document.createElement("div"); l.className = "player known";
    var lw = document.createElement("div"); lw.className = "who"; lw.textContent = L.name;
    var lv = document.createElement("div"); lv.className = "val"; lv.textContent = fmt(g.values[g.step], b.unit);
    l.appendChild(lw); l.appendChild(lv);
    var vs = document.createElement("div"); vs.className = "vs"; setVs(vs, g, g.step);
    var r = document.createElement("div"); r.className = "player " + (v.right ? "ok" : "bad");
    var rw = document.createElement("div"); rw.className = "who"; rw.textContent = R.name;
    var rv = document.createElement("div"); rv.className = "val"; rv.textContent = fmt(v.value, b.unit);
    r.appendChild(rw); r.appendChild(rv);
    var st = document.createElement("div"); st.className = "stamp";
    var sb = document.createElement("b"); sb.textContent = v.right ? "Correct" : "Wrong";
    var ss = document.createElement("span");
    var born = v.birthDate ? bornText(v.birthDate) : "";
    ss.textContent = v.right
      ? ("+" + worth + (born ? " " + DOT + " " + born : ""))
      : ((timedOut ? "out of time " + DOT + " " : "") +
         (g.subsUsed > S.SUBS ? "over your substitutions, a draw at best" : "a substitution") +
         (born ? " " + DOT + " " + born : ""));
    st.appendChild(sb); st.appendChild(ss);
    row.appendChild(l); row.appendChild(vs); row.appendChild(r); row.appendChild(st);
    var rows = $("rows");
    rows.insertBefore(row, $("live"));
    rows.scrollTop = rows.scrollHeight;
    queueRoom();
    paint(g);
    g.elapsed = Math.round((Date.now() - g.startedAt) / 1000);
    if (g.step >= S.CALLS - 1) { fullTime(); return; }
    if (timedOut) {
      /* Only a timed-out call waits for a tap: someone who stepped away must
         not burn the calls that follow. */
      $("nextRow").classList.remove("hidden");
      $("callWorth").textContent = "0";
      return;
    }
    g.step++;
    showCall();
  }
  function nextCall() {
    if (!g || !g.awaitingNext || g.over) return;
    g.awaitingNext = false;
    $("nextRow").classList.add("hidden");
    g.step++;
    /* The wait for this tap was not thinking time, so the clock starts now.
       Before showCall, so the call and its clock begin together. */
    startServerClock();
    showCall();
  }

  /* ---- THE SERVER'S CLOCK ------------------------------------------------

     A challenge table is only worth looking at if the scores in it were
     computed by the server, and this game's score is per-call speed. The
     server has always judged WHICH calls were right; what it could not know
     was when each call was shown. So it keeps the clock now, and these are
     the two moments the page has to tell it about.

     AFTER A RIGHT CALL, NOTHING IS SENT: the next call appears at once, so
     its clock starts when the server answered the last one and it can time
     that itself. The two moments below are the ones it cannot see — kick off,
     and the tap of Next after a wrong call, where the wait is not thinking
     time. Both can only move a clock LATER, which costs points, so there is
     nothing here worth lying about.

     Every one of these is best-effort. A round that cannot be verified is
     played and scored exactly as it always was, on the device's own number,
     which the Full Time card has always called unverified. */
  function playIdOf() {
    var cur = window.XIPlays && window.XIPlays.current ? window.XIPlays.current() : null;
    return (cur && cur.playId) || null;
  }
  function startServerClock() {
    var id = playIdOf();
    if (!id || !g) return;
    fetch("/api/hilo/clock", {
      method: "POST", headers: { "Content-Type": "application/json", "X-XI-Games": "1" },
      credentials: "same-origin",
      body: JSON.stringify({ playId: id, token: g.token }),
    }).catch(function () { /* unverified, and the round plays on */ });
  }

  /* THE RESULT CARD, REBUILT FROM WHAT WAS BANKED. Deliberately not fullTime():
     that one needs a live round — g.results, g.worths, the board in play — and
     none of it survives a reload. What can honestly be shown is the record. */
  function showBanked(rec) {
    if (!rec) return;
    /* The calls in order where the record kept them (since 26 Sep 2026);
       before that only the counts were banked, so the boxes are the right
       ones first and the wrong ones after -- the same result, told honestly
       without an order nobody kept. */
    var calls = typeof rec.calls === "string" && rec.calls.length === S.CALLS
      ? rec.calls.split("").map(function (c) { return c === "Y" ? true : c === "N" ? false : null; })
      : null;
    if (!calls) {
      calls = [];
      for (var i = 0; i < S.CALLS; i++) calls.push(i < rec.right ? true : i < rec.right + rec.wrong ? false : null);
    }
    drawFullTime({ score: rec.score, right: rec.right, wrong: rec.wrong, bonus: rec.bonus,
                   res: rec.result, calls: calls, daily: true, no: rec.no != null ? rec.no : null, day: rec.day });
    show("screenResults");
  }

  /* FULL TIME, THE FAMILY'S WAY (shared/xi-fulltime.js): this game hands over
     its result and the panel draws the four blocks every game shows. A box
     per call: green right, red wrong, grey not made. */
  var ftShown = null;
  function drawFullTime(o) {
    ftShown = o;
    if (!window.XIFullTime || !XIFullTime.panel) return;
    var words = { W: "Win", D: "Draw", L: "Loss" };
    var boxes = o.calls.map(function (c) { return { s: c === true ? "g" : c === false ? "r" : "x" }; });
    /* The owner, 28 Sep 2026: "Left side: circle with points and inside x/114.
     Underneath red or green 11 boxes for right or wrong. Right side: help used
     i.e. x reveals, x checks". HiLo is a
       right-or-wrong game with no help, so beside the ring is the count
       (tally) and the rest of the line goes under the boxes. */
    var stats = [o.bonus ? "Runs +" + o.bonus : "", words[o.res] || "",
      o.daily ? "" : "Free play, not counted in your run",
      o.verified ? "Verified by the server" : ""].filter(Boolean).join(" · ");
    XIFullTime.panel($("ftPanel"), {
      game: "hilo", name: "HiLo XI", no: XINo.shown(o.no), date: o.day ? XIFullTime.dayLabel(o.day) : "",
      score: o.score, max: 114, boxes: boxes, stats: stats, tally: true,
      share: function () {
        return "HiLo XI" + (XINo.shown(o.no) ? " · No. " + XINo.shown(o.no) : "") + " · " + o.score + "/114\n" + XIFullTime.squares(boxes);
      },
      url: function () { return location.href.split("#")[0]; },
      /* A REAL CHALLENGE where the server will make one: a club board this
         device played and the server verified. It refuses a daily, and then
         the board and the score to beat go instead. */
      challenge: function (sendBoard) {
        var id = playIdOf();
        if (!o.verified || o.daily || !id || !window.XIChallenge || !XIChallenge.create) { sendBoard(); return; }
        XIChallenge.create(id).then(sendBoard, function () { sendBoard(); });
      },
    });
  }

  /* ---- full time ------------------------------------------------------- */
  function fullTime() {
    if (!g || g.over) return;
    g.over = true; stopClock();
    $("higher").disabled = true; $("lower").disabled = true;
    $("nextRow").classList.add("hidden");
    var score = S.score(g.results, g.worths), res = S.result(g.results);
    var right = 0, wrong = 0;
    for (var i = 0; i < S.CALLS; i++) { if (g.results[i] === true) right++; else if (g.results[i] === false) wrong++; }
    var bonus = S.runBonus(g.results);
    var calls = g.results.slice(0, S.CALLS);
    while (calls.length < S.CALLS) calls.push(null);
    drawFullTime({ score: score, right: right, wrong: wrong, bonus: bonus, res: res, calls: calls,
                   daily: g.mode === "daily", no: g.meta && g.meta.no != null ? g.meta.no : null,
                   day: (g.meta && g.meta.boardDay) || g.day || null });
    if (g.mode === "daily" && g.day) {
      recordResult({ game: "hilo", day: g.day, boardId: g.board.id, score: score, right: right, wrong: wrong,
        bonus: bonus, result: res, elapsedSeconds: g.elapsed, at: Date.now(),
        /* The calls in order, so a result reopened later draws its own boxes. */
        calls: calls.map(function (c) { return c === true ? "Y" : c === false ? "N" : "-"; }).join("") });
    }
    playsEnd(true);
    show("screenResults");
    verifyScore(score);
  }

  /* THE SERVER'S OWN NUMBER, ASKED FOR AFTER THE CARD IS UP. Every input is
     one the browser cannot influence: the server judged each call and timed
     each one from a clock it started. It writes plays.srv_score, which is the
     column every challenge endpoint reads and the only reason a table of
     other people's scores is worth looking at.

     Asked for AFTER the card is shown, never before it. The card is the
     player's own arithmetic and has always been honest about being that; a
     round that cannot be verified — no database, an older page, a round the
     server never saw the start of — keeps it and says so, rather than waiting
     on a request that may never answer.

     WHEN THE TWO DISAGREE, THE SERVER WINS AND THE PAGE SAYS WHY. They should
     not: it is the same rule from the same file, hilo/js/scoring.js, which
     this page loads as a script and the Worker imports as a module. A gap is
     the network — a call timed from when the server answered rather than from
     when the page painted — and it can only ever go one way, against the
     player. Saying so is better than showing two numbers and explaining
     neither. */
  function verifyScore(local) {
    var id = playIdOf();
    if (!id) return;
    /* AND THE CHALLENGE, on the same answer. Asking the server twice would
       post two finishes for one round and time the second from a clock that
       had already stopped, so the challenge waits on this one — an entry
       posted before the play row is scored is refused, silently, which would
       read as a button that does nothing. Club boards only: the server will
       not make a challenge from a daily. */
    fetch("/api/hilo/finish", {
      method: "POST", headers: { "Content-Type": "application/json", "X-XI-Games": "1" },
      credentials: "same-origin",
      body: JSON.stringify({ playId: id }),
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.verified || !ftShown) return;
        /* Somebody who came from a challenge joins its table now. */
        if (window.XIChallenge && XIChallenge.joining && XIChallenge.joining()) XIChallenge.finished(id, null);
        /* THE SERVER'S NUMBER WINS, and the panel says it was checked. They
           should agree -- one rule, one file -- and a gap is the network,
           which can only go against the player. */
        var o = {};
        for (var k in ftShown) o[k] = ftShown[k];
        o.score = v.score; o.verified = true;
        drawFullTime(o);
      })
      .catch(function () { /* the card stands as the player's own arithmetic */ });
  }

  function goToMenu() {
    if (g && !g.over) playsEnd(false);
    stopClock(); g = null; pending = null;
    $("kickCover").classList.add("hidden");
    $("screenGame").classList.remove("covered");
    renderLanding();
    show("screenStart");
    location.hash = "";
  }

  /* ---- how far people get, through the family's helper ----------------- */
  function playsProgress() {
    var right = 0; if (g) for (var i = 0; i < S.CALLS; i++) if (g.results[i] === true) right++;
    return { solved: right, elapsed: g ? Math.round((Date.now() - g.startedAt) / 1000) : 0,
             detail: g ? { wrong: g.subsUsed, made: S.madeCount(g.results) } : {} };
  }
  function playsStart() {
    if (!window.XIPlays || !g) return;
    window.XIPlays.start({ game: "hilo", mode: g.mode === "daily" ? "daily" : "free",
      boardKey: g.mode === "daily" && g.day ? "hl:" + g.day : "hlb:" + g.board.id, total: S.CALLS }, playsProgress);
  }
  function playsEnd(completed) {
    if (window.XIPlays && window.XIPlays.active()) window.XIPlays.end(!!completed);
  }

  /* ---- odds and ends --------------------------------------------------- */
  var toastT;
  function toast(s) {
    var t = $("toast"); t.textContent = s; t.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("on"); }, 1800);
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Result copied"); }, function () { toast("Copy failed"); });
    } else toast("Copy failed");
  }

  /* ---- boot ------------------------------------------------------------ */
  /* ---- CHALLENGES, FROM THE SHARED LAYER ---------------------------------
     shared/xi-challenge.js carries the whole flow — the invitation, the name
     before the board opens, the entry at Full Time, the standings — so this
     game supplies only what is its own. A CLUB board is what can be
     challenged: it is never the daily, it is playable whenever, and it is the
     one somebody would send a friend. Its token is hlb:<id>, which is the
     board key the play was banked under, so the server hands back exactly
     what openBoard already takes. */
  function configureChallenge() {
    if (!window.XIChallenge) return;
    window.XIChallenge.configure({
      game: "hilo",
      openByToken: function (token) {
        var m = /^hlb:([A-Za-z0-9_-]{1,40})$/.exec(String(token || ""));
        if (m) openBoard(m[1], "CHALLENGE");
      },
      boardLabel: function () { return "A club board"; },
      /* NO THIRD COLUMN, DELIBERATELY. The crossword's is checks and reveals
         and Scrambled's is the bench; HiLo has neither — a call is right or it
         is not, and that is already the score. A column of blanks under a
         heading reads as data that failed to load. */
    });
  }

  function boot() {
    $("buildTag").textContent = BUILD;
    configureChallenge();
    if (window.XIChallenge) window.XIChallenge.arrive();
    syncAccount();
    /* ONE START PER PRESS, AND THE GUARD IS HERE BECAUSE THE PROMISE IS SLOW.
       playedToday() is a single cached promise fired at chrome init, and this
       handler returned while it was still pending WITHOUT disabling the
       button. So a second press — an impatient player, or the hub's
       auto-start retry for ?play=1 — attached another .then, and when the
       promise resolved EVERY callback ran: startToday() -> startRound() ->
       playsStart(), each minting a fresh play id and an INSERT INTO plays, and
       each POSTing /api/hilo/clock. Duplicate rounds from one board.

       Traced by a review of the hub's ?play=1 mechanism on 18 Sep 2026, not
       by anything failing. Ballpark's kickOff already did the right thing —
       disable on accept — and this is that, done here. */
    var starting = false;
    $("homeDaily").onclick = function () {
      if (starting) return;
      /* THE TOAST WAITS FOR AN ANSWER. `!todayBoard` is also true while the
         daily fetch is in flight, so this said "No board today" during every
         slow load — a wrong message shown at the one moment a player is
         deciding whether the game works. It speaks only once the fetch has
         settled and the answer is really "none". */
      if (!todayBoard) {
        if (dailySettled) toast("No board today — try the clubs");
        return;
      }
      var had = todayResult();
      /* THE CARD, NOT A TOAST. Finishing a daily and pressing Play today again
         used to get a line of text that vanished in two seconds: the score was
         all you were shown, and the board you had played was gone. A finished
         board should still be there to look at.
         What comes back is the RECORD, not the round — the calls themselves are
         not stored and this does not invent them. The card carries the score,
         the result and the split, which is what was banked. */
      if (had) { showBanked(had); return; }
      starting = true;
      /* AND WHAT THE ACCOUNT SAYS, not only this device. todayResult() reads
         localStorage, which a device that has never synced does not have — so
         a player signed in on a phone and a laptop could start today's board
         twice, bank a score the account then refused, and go on seeing a
         number nobody else could see. The pull that would have corrected it
         runs on boot and does not finish before this button is clickable, so
         checking harder here rather than racing it.

         The answer is cached for the page, so this costs one fetch. Null means
         no account or no answer, and then the device's own record is all there
         is and stands — refusing on a question nobody answered would lock a
         signed-out player out of their own board. */
      if (window.XIChrome && window.XIChrome.playedToday) {
        window.XIChrome.playedToday().then(function (a) {
          if (a && a.games.indexOf("hilo") !== -1) {
            toast("Today's board is played", "You finished it on another device.");
            syncAccount();
            starting = false;       // nothing began; let them press again
            return;
          }
          startToday();
        }, function () { starting = false; });   // a refused lookup is not a start
        return;
      }
      startToday();
    };
    function startToday() {
      startRound(todayBoard, "daily",
        { day: serverDay, kicker: todayNo ? "TODAY · #" + XINo.shown(todayNo) : "TODAY", no: todayNo, boardDay: serverDay });
    }
    $("homeFeatured").onclick = function () {
      if (!featured) { toast("No board this week"); return; }
      openBoard(featured.id, "BOARD OF THE WEEK " + DOT + " " + featured.club.toUpperCase());
    };
    $("homePrevious").onclick = toggleArchive;
    $("archiveList").onclick = function (ev) {
      var row = ev.target.closest ? ev.target.closest(".arch-row") : null;
      if (!row) return;
      var day = row.getAttribute("data-day");
      if (row.classList.contains("locked")) {
        if (window.XIChrome && window.XIChrome.archive) {
          window.XIChrome.archive.askToRegister(
            "The last " + freeArchiveDays + " days are free for everyone. " +
            "Sign in to play the whole archive.");
        }
        return;
      }
      openDay(day, "PREVIOUS PUZZLE " + DOT + " " + dayLabel(day).toUpperCase());
    };
    $("kickBtn").onclick = kickOff;
    $("higher").onclick = function () { call("higher"); };
    $("lower").onclick = function () { call("lower"); };
    $("nextBtn").onclick = nextCall;
    document.addEventListener("keydown", function (ev) {
      if ($("screenGame").hidden || pending) return;
      if (ev.key === "ArrowUp" || ev.key === "h" || ev.key === "H") { call("higher"); ev.preventDefault(); }
      else if (ev.key === "ArrowDown" || ev.key === "l" || ev.key === "L") { call("lower"); ev.preventDefault(); }
      else if (ev.key === "Enter" && g && g.awaitingNext) { nextCall(); ev.preventDefault(); }
    });
    $("resultMenuBtn").onclick = goToMenu;

    api("daily").then(function (r) {
      serverDay = r.day; todayNo = r.todayNo; todayBoard = r.board;
      dailySettled = true;
      renderLanding();
      /* ?b= is the door from a club page: the board on its card, the first
         clock waiting for Kick off. Only a released board answers. */
      var q = (location.search.match(/[?&]b=([A-Za-z0-9_-]{1,40})/) || [])[1];
      if (q) openBoard(q, "FROM THE CLUBS");
      /* THE PERMALINK NAMES A BOARD NUMBER. It named a day until 6 September
         2026, when the family settled on one address shape; the old date form
         still lands, because the server 301s it to the number before this page
         is ever served. Opened as a previous puzzle, which is what it is
         unless it is today's; what counts towards a run is decided where it
         always was.
         Nothing here turns the number into a day: openDay asks the server
         with ?no= and the server answers with the day, which is the same rule
         the rest of this file keeps about what day it is. */
      var perma = permalinkKey();
      if (perma && /^[0-9]{1,6}$/.test(perma)) {
        var pn = Number(perma);
        openDay({ no: pn }, pn === r.todayNo
          ? "TODAY" : "PREVIOUS PUZZLE " + DOT + " BOARD #" + XINo.shown(pn));
        if (window.XIChrome && window.XIChrome.permalink) {
          window.XIChrome.permalink.aged("hilo", (r.todayNo || 0) - pn);
        }
      }
    }, function () {
      /* DELIBERATELY NOT `dailySettled = true`. A failed fetch does not tell us
         there is no board today — it tells us we do not know — so the button
         stays quiet rather than asserting an answer nobody has. The line below
         is what the player reads instead, and it says the true thing. */
      $("startState").textContent = "Could not reach the server — check your connection.";
    });
    api("catalog").then(function (r) { catalog = r.clubs || []; renderFeatured(); }, function () {});
    api("archive").then(function (r) { archiveDays = r.days || []; renderLanding(); }, function () {});
  }

  /* A test hook. The journey suite drives the page through its buttons; the
     one thing it cannot do is wait twelve real seconds per call, so the
     time-out is reachable by name. Nothing here is a second way to play. */
  window.__hilo = { timeOut: timeOut, round: function () { return g; },
                    subtitleParts: subtitleParts };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
