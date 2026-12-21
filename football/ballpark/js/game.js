(function () {
  "use strict";
  /* THE BUILD, PAIRED WITH THE ?v= ON THIS FILE'S OWN SCRIPT TAG. A stale
     cached script is otherwise invisible: the page loads, the game runs, and
     it is yesterday's code. aligned_test asserts the two agree, and until
     this game launched it had no BUILD at all — three of its assets were on
     three different tags, which is the same fault with nobody checking. */
  var BUILD = "v002f";
  if (window.XIPlays && document.documentElement) {
    document.documentElement.setAttribute("data-build", BUILD);
  }
})();

/* game.js — Ballpark XI in the browser.
 *
 * WHAT THIS FILE DOES NOT HAVE, and cannot get: the answers. It is handed the
 * SHAPE of each question — the text, the detail line, the slider's ends, its
 * step, its unit, the width of the ballpark and whether it is graded strictly —
 * and the number itself never leaves the server. So the page cannot grade, and
 * does not try: it locks a guess, sends it, and renders the verdict that comes
 * back. See functions/_lib/bp-board.js for the other half.
 *
 * NOR DOES IT TIME ITSELF. The countdown on screen is a rendering of the
 * server's clock, started when the page said it was showing a question and
 * measured between that moment and the moment the guess arrives. A page that
 * sent its own elapsed time would be a page that chooses its own score.
 *
 * The reference demo grades in the page, which means every answer is in the
 * page. That is right for a local file and wrong for a served game — the word
 * search shipped one board whole and had two live leaks to close before its
 * score could mean anything.
 */
(function () {
  "use strict";
  var R = window.XIBP;
  if (!R) return;

  var $ = function (id) { return document.getElementById(id); };
  var DOT = "·";

  var board = null, token = null, playId = null, no = null, day = null;
  var step = 0, locked = false, touched = false, over = false;
  var lo = 0, hi = 100, timer = null;
  /* The server's clock for THIS question: when it opened, and the offset
     between this device's clock and the server's, so a device set five minutes
     fast does not show five minutes of a twenty-second question gone. */
  var clockMs = 0, skew = 0, clockLen = R.CLOCK, narrowedSecs = 0;
  /* THE FIRST TOUCH OF THIS QUESTION, on this page's clock (now()), or 0.
     The clock starts on the first touch or R.START_CAP seconds after the
     question appears, whichever is first -- the owner's ruling of 27 Sep 2026,
     in rules.js. The server holds the same moment; this is so the countdown
     starts when the player touches rather than when the server answers. */
  var touchAt = 0;
  /* THE PAUSE BETWEEN A LOCK AND THE NEXT QUESTION, which comes up by itself
     (the owner's approved mockup of 27 Sep 2026). Long enough to read the
     verdict; the result stays in Last answer after it, and the next clock
     does not start until the player touches it or the cap runs out. */
  var ADVANCE_MS = 1500, advanceTimer = null;
  var results = [], points = [], bangOns = 0, subsUsed = 0, lockedSecs = 0,
      lockedWorth = 0;
  /* WHEN THE ROUND OPENED, for the plays row and for nothing else.
     The header above says this page does not time itself, and that stands: the
     clock that decides a SCORE is the server's, per question, and this number
     never reaches it. It is wall clock from the first question to the whistle,
     which is the only thing that answers "did they bounce in ten seconds or
     grind for five minutes" — and until 19 Sep 2026 the answer was zero,
     because no progress function was handed to XIPlays.start at all. */
  var playStartedAt = 0;
  /* WHAT THE PLAYER GUESSED AND WHAT THEY WERE TOLD, kept per question because
     neither survives anywhere else. `results` is a boolean and `bangOns` is a
     count; the guess was sent to the server and discarded here, and the grade
     was rendered and discarded here. A score of 48 cannot be turned back into a
     round by anybody, ever, so a round not written down on the day is gone.
     The GRADE is stored as AWARDED rather than recomputed later. It is derivable
     from the guess, the answer and the tolerance — and that is exactly why it
     must be kept: it is what the player WAS TOLD, which is a fact about the
     round, while a recomputation is a fact about today's tolerances. Change a
     tolerance in a year and every recomputed grade quietly changes with it. */
  var guesses = [], grades = [];
  var scoreNow = 0, resultLetter = null, answers = null;

  var slider = $("slider"), track = $("track"), big = $("big"), ghost = $("ghost");
  var ladder = $("ladder"), sheet = $("sheet");

  /* ---- talking to the server ------------------------------------------- */

  /* A FAILURE IS NOT A VERDICT, and this used to return one.
   *
   * Every failure — a dropped connection, a 400, a 500 — became {}, and lock()
   * handed that straight to settle() with no rejection path. settle() reads
   * `!!r.green` (false) and `Number(r.points) || 0` (zero), so a single dropped
   * request scored that question 0 and moved the board on. The SERVER's round
   * never advanced, so every later question was refused too and scored 0 the
   * same way, and the eleventh Next wrote a W and a near-zero score into the
   * row — first banked wins, for a round the server never finished.
   *
   * r.ok was never checked either, so a 400 that arrived as JSON was graded
   * exactly like a verdict.
   *
   * Four of this family's other games already stop and say so (HiLo, Grid,
   * QuickFire, Who Am I). This one advanced. Found 17 Sep 2026 by review.
   *
   * Now: a non-ok status or a network failure REJECTS, and each caller decides.
   * The no-database paths that legitimately answer without a round still come
   * back as 200s and are unaffected. */
  function post(path, body) {
    return fetch("/api/ballpark/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", "X-XI-Games": "1" },
      body: JSON.stringify(body),
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json().catch(function () { throw new Error("bad json"); });
    });
  }

  /* ---- the numbers on screen -------------------------------------------- */

  /* Years read as years: no thousands separator when the whole range sits in
     1000..2100, because "1,966" is not how anybody writes it. */
  function fmt(n, q) {
    q = q || board.questions[step];
    if (q && Number(q.lo) >= 1000 && Number(q.hi) <= 2100) return String(n);
    return Number(n).toLocaleString("en-GB");
  }

  function now() { return Date.now() + skew; }
  function elapsed() { return clockMs ? Math.max(0, (now() - clockMs) / 1000) + narrowedSecs : 0; }
  function secsLeft() { return Math.max(0, clockLen - elapsed()); }
  function offer() { return R.pointsAt(elapsed(), clockLen); }

  /* ---- the ladder that applies ------------------------------------------
   * DRAWN FROM THE QUESTION, not written into the page. A strict question is
   * graded on shorter, steeper terms, and the player is shown them BEFORE they
   * lock — which is the half the demo got wrong first time round, where the
   * ladder was hardcoded markup that never changed. */
  function drawGrades(q, worth, hitGrade) {
    var L = R.ladderFor(q), out = "";
    for (var i = 0; i < L.length; i++) {
      var at = L[i][0], label = L[i][2];
      var note = at === 0.25 ? " <b>quarter of a ballpark</b>"
               : at === 1 ? ""
               : at === Infinity ? ""
               : " <b>" + at + " ballparks</b>";
      out += "<li" + (hitGrade === label ? ' class="hit"' : "") + "><span>" +
             label + note + "</span><b>" + Math.round(worth * L[i][1]) + "</b></li>";
    }
    $("gradesList").innerHTML = out;
    $("gradesHead").textContent = q && q.strict
      ? "How scoring works — this one is graded strictly" : "How scoring works";
  }

  /* ---- painting ---------------------------------------------------------- */

  function pct(x) { return ((x - lo) / (hi - lo)) * 100; }
  function span(el, a, b) {
    var l = Math.max(lo, a), r = Math.min(hi, b);
    el.style.left = pct(l) + "%";
    el.style.width = (pct(r) - pct(l)) + "%";
  }

  /* ONE BALLPARK AROUND THE GUESS — the band the ghost draws before the lock.
     It is the rung at exactly 1.00, which both ladders have and both call a good
     answer; found FROM the ladder rather than by index, because the ordinary one
     has five rungs and the strict one three.
     Null when the question carries no rule, which happens only if its kind is
     missing from the serving table. No band is then drawn, and that is the right
     way to fail: the alternative was the band whose width gave the answer away. */
  function ballparkAround(q, guess) {
    var L = R.ladderFor(q);
    var zones = R.zonesAround(q, guess, hi - lo);
    if (!zones.length) return null;
    for (var i = 0; i < L.length && i < zones.length; i++) {
      if (L[i][0] === 1) return zones[i];
    }
    return null;
  }

  function paint() {
    var q = board.questions[step];
    track.className = "track" + (touched || locked ? "" : " untouched");
    if (touched || locked) {
      big.className = "big";
      $("val").textContent = fmt(slider.value);
      $("unit").textContent = q.unit || "";
    } else {
      big.className = "big empty";
      $("val").textContent = "Tap the track to place your guess";
      $("unit").textContent = "";
    }
    $("lock").disabled = !touched || locked || over;

    /* THE BALLPARK, CARRIED BY THE PLAYER'S OWN KNOB: how precise, not where.
       Still the same band, drawn a different way round, and the comment that was
       here is why it had to change. It said this was "safe to draw because
       tolerance is a WIDTH — without the answer it locates nothing", and for
       the bank's 29 percentage kinds the width IS max(floor, round(pct*answer)),
       so dividing it by the kind's percentage gave the answer. The page is no
       longer sent it: it is sent the RULE, and asks which answers its own guess
       would reach. See rules.js zonesAround() for the arithmetic and bp-board.js
       for what it cost. */
    if (touched && !locked && !over) {
      var ballpark = ballparkAround(q, slider.value);
      if (ballpark) {
        span(ghost, ballpark.lo, ballpark.hi);
        ghost.className = "ghost on";
      } else ghost.className = "ghost";
    } else ghost.className = "ghost";

    for (var i = 0; i < ladder.children.length; i++) {
      var d = ladder.children[i];
      d.className = results[i] === true ? "ok" : results[i] === false ? "bad"
        : (i === step && !over ? "cur" : "");
    }
    /* ONLY THE ANSWERED ROWS ARE SHOWN. Eleven blank rows was a page mostly
       made of nothing before a player had done anything, and the design of
       18 Sep 2026 asks for the opposite: the sheet fills as the round goes.
       The rows are all still BUILT — they carry state and are addressed by
       index — so this hides rather than rebuilds, and an index never shifts
       under the code that reads it. */
    var answeredRows = 0, ptsSoFar = 0;
    for (var j = 0; j < sheet.children.length; j++) {
      var li = sheet.children[j], r = results[j];
      var done = r !== undefined;
      li.className = (r === true ? "ok" : r === false ? "bad" : "") + (done ? "" : " unplayed");
      li.hidden = !done;
      if (done) { answeredRows++; ptsSoFar += (points[j] || 0); }
      li.querySelector("span").textContent = !done ? ""
        : board.questions[j].question.replace(/\?$/, "");
      if (done && board.questions[j].id) li.setAttribute("data-xi-item", board.questions[j].id);
      else li.removeAttribute("data-xi-item");
      li.querySelector("em").textContent = !done ? ""
        : (answersSeen[j] === undefined ? "" : fmt(answersSeen[j], board.questions[j]) + " " + DOT + " ") +
          points[j];
    }
    if ($("sheetCount")) {
      $("sheetCount").textContent = answeredRows
        ? answeredRows + " answered " + DOT + " " + ptsSoFar +
          (ptsSoFar === 1 ? " point" : " points")
        : "";
    }
    /* The footnote says where the rest will go, and stops saying it once they
       are all here — a line promising questions that have all been played is
       the same kind of untruth as eleven empty rows. */
    if ($("sheetFoot")) {
      var left = sheet.children.length - answeredRows;
      $("sheetFoot").textContent = left <= 0 ? ""
        : answeredRows === 0
          ? "Every question you answer will appear here."
          : "Question" + (left === 1 ? " " : "s ") +
            (answeredRows + 1) + (left === 1 ? "" : "–" + sheet.children.length) +
            " will appear here as you play.";
    }
    $("running").textContent = scoreNow;
    if (window.XIBar) XIBar.set({ score: scoreNow, subs: { left: Math.max(0, R.SUBS - subsUsed), of: R.SUBS } });

    var dots = $("subs").querySelectorAll("i");
    for (var k = 0; k < dots.length; k++) dots[k].classList.toggle("spent", k < subsUsed);
    $("subsSay").textContent = subsUsed >= R.SUBS ? "No substitutions left"
      : (R.SUBS - subsUsed) + (R.SUBS - subsUsed === 1 ? " substitution" : " substitutions");
    var left = Math.max(0, R.SUBS - subsUsed);
    $("subsLeft").textContent = left ? left + " left" : "none left";
    $("narrowCost").textContent = subsUsed >= R.SUBS
      ? "no subs left, " + R.NARROW_SECS + " seconds" : "1 sub, free";
  }

  /* The answers, as they are revealed one lock at a time. Never all at once,
     and never before the lock that reveals each one. */
  var answersSeen = [];

  function tick() {
    if (over || locked) return;
    var left = secsLeft(), worth = offer();
    var el = $("secs");
    el.innerHTML = Math.ceil(left) + "<small>s</small>";
    el.className = "secs" + (left <= 3 ? " warn" : "");
    $("worth").textContent = Math.round(worth);
    if (window.XIBar) XIBar.set({ clock: Math.ceil(left) + "s", worth: Math.round(worth) });
    /* The same two numbers, beside the value. Written from this tick rather
       than from a second timer, so they cannot disagree with the scoreboard. */
    $("tSecs").innerHTML = Math.ceil(left) + "<i>sec</i>";
    $("tSecs").className = left <= 3 ? "warn" : "";
    $("tPts").innerHTML = Math.round(worth) + "<i>pts</i>";
    drawGrades(board.questions[step], worth, null);
    if (left <= 0) lock(true);
  }

  /* ---- a question -------------------------------------------------------- */

  function show() {
    var q = board.questions[step];
    /* clockMs FIRST, AND IT IS THE WHOLE BUG. Reported live 17 Sep 2026: wait
       on the reveal and the next question is dead before you see it.
       show() reset locked, touched, narrowedSecs and clockLen — and left
       clockMs holding the moment the PREVIOUS question opened. post("open")
       is asynchronous, so between unlocking here and the server's answer
       arriving, the 100ms tick computes secsLeft() from the old question's
       start: elapsed = (time taken to answer it) + (time spent reading the
       reveal). The instant that crosses R.CLOCK, tick()'s `if (left <= 0)
       lock(true)` fires and auto-submits the untouched midpoint on a question
       the player has not seen.
       That is exactly the reported shape — under twenty seconds fine, over
       twenty dead — because the threshold IS clockLen. It was not a stale
       timer: there is one interval in this file and nothing else schedules
       anything.
       elapsed() reads `clockMs ? … : 0`, so clearing it here means the new
       question shows its full allowance until the server says when it opened.
       The player who reads the answer is the one this hurt, which inverts what
       the reveal is for. */
    clockMs = 0; touchAt = 0;
    locked = false; touched = false; narrowedSecs = 0; clockLen = R.CLOCK;
    $("q").innerHTML = escapeHtml(q.question) +
      (q.detail ? "<small>" + escapeHtml(q.detail) + "</small>" : "");
    /* The bank's id for the words on screen, for the owner's flags in a
       preview (shared/xi-preview.js reads the nearest data-xi-item). */
    if (q.id) $("q").setAttribute("data-xi-item", q.id); else $("q").removeAttribute("data-xi-item");
    setRange(Number(q.lo), Number(q.hi), Number(q.step) || 1);
    $("band").className = "band"; $("mark").className = "mark";
    /* THE RESULT STAYS, since 27 Sep 2026: it is the Last answer section, and
       it holds the PREVIOUS question's answer on purpose -- the owner's
       approved mockup keeps how close the last one was on screen while the
       next is played. It never holds the answer to the question on screen:
       that is not in this page until this question is locked. */
    $("qNo").innerHTML = (step + 1) +
      '<small> of ' + board.questions.length + '</small>';
    if (window.XIBar) XIBar.set({ progress: (step + 1) + "/" + board.questions.length });
    var v = $("verdict"); v.textContent = ""; v.className = "verdict";
    $("lock").disabled = true;
    $("narrow").disabled = false;
    slider.disabled = false;
    queueRoom();

    /* THE SERVER IS TOLD THE QUESTION IS SHOWN -- it will not grade a question
       it was never told was open -- and answers with when its clock starts:
       R.START_CAP seconds from now, unless the player touches it first.
       Asking twice does nothing: the clock only moves forward.
       A LATE ANSWER FOR AN EARLIER QUESTION IS IGNORED (`at`): with the next
       question coming up by itself, a slow reply to the last open could
       otherwise set this question's clock. */
    var at = step;
    post("open", { token: token, playId: playId, idx: step + 1 }).then(function (r) {
      if (at !== step || locked) return;
      if (r && r.clockMs) {
        /* The server's clock, and the difference between it and this device's,
           taken once per question. */
        skew = Number(r.now) - Date.now();
        clockMs = Number(r.clockMs);
      } else {
        skew = 0; clockMs = Date.now() + R.START_CAP * 1000;
      }
      if (touchAt && touchAt < clockMs) clockMs = touchAt;
      if (r && typeof r.subsUsed === "number") subsUsed = r.subsUsed;
      if (!timer) timer = setInterval(tick, 100);
      paint(); tick();
    }).catch(function (e) {
      /* The clock never started, so the question is not open on the server and
         a guess would be refused. Fall back to this device's clock so the
         board is playable, and let the answer's own catch handle the refusal
         if it comes — better than a page that sits with no clock at all. */
      if (at !== step || locked) return;
      skew = 0; clockMs = Date.now() + R.START_CAP * 1000;
      if (touchAt && touchAt < clockMs) clockMs = touchAt;
      if (!timer) timer = setInterval(tick, 100);
      accountNote("open", e);
      paint(); tick();
    });
    paint();
  }

  /* THE FIRST TOUCH STARTS THE CLOCK (rules.js START_CAP has the ruling).
     Here at once, so the countdown moves under the player's finger, and on the
     server, which is what the score is measured by. A touch can only bring the
     clock EARLIER, on both sides, so sending it twice or late does nothing. */
  function touchClock() {
    if (touchAt || locked || over) return;
    touchAt = now();
    if (clockMs && touchAt < clockMs) clockMs = touchAt;
    var at = step;
    post("open", { token: token, playId: playId, idx: step + 1, touch: true }).then(function (r) {
      if (at !== step || locked || !r || !r.clockMs) return;
      clockMs = Math.min(clockMs || Infinity, Number(r.clockMs));
    }).catch(function (e) { accountNote("touch", e); });
  }

  function setRange(a, b, st) {
    lo = a; hi = b;
    slider.min = a; slider.max = b; slider.step = st;
    slider.value = Math.round(((a + b) / 2) / st) * st;
    $("lo").textContent = fmt(a); $("hi").textContent = fmt(b);
  }

  /* ---- locking ----------------------------------------------------------- */

  function lock(byClock) {
    if (over || locked || (!touched && !byClock)) return;
    locked = true;
    lockedSecs = Math.ceil(secsLeft());
    /* WHAT THE CLOCK STILL OFFERED at the instant of the lock, captured for the
       same reason lockedSecs is: the result explains the score as "the clock
       left N available", and by the time settle() runs the clock has moved on
       and offer() would answer a different question. */
    lockedWorth = offer();
    slider.disabled = true;
    $("lock").disabled = true; $("narrow").disabled = true;

    /* CAPTURED HERE RATHER THAN READ BACK IN settle(), because settle() runs
       after the round has moved on in the failure cases and the slider is not
       a record of anything by then. */
    guesses[step] = Number(slider.value);

    post("answer", {
      token: token, playId: playId, idx: step + 1, guess: guesses[step],
    }).then(function (r) {
      settle(r);
    }).catch(function (e) {
      /* NOTHING IS SETTLED WITHOUT A VERDICT. The lock is handed back so the
         player can send the same guess again; the question stays open on the
         server, which is why retrying works and why advancing would not.
         The guess itself is kept — guesses[step] is already written — so a
         retry sends what they actually chose rather than the slider's current
         position. */
      locked = false;
      slider.disabled = false;
      accountNote("answer", e);
      /* paint() FIRST, then the message. paint() rewrites #val from the
         slider whenever the question is touched or locked, so setting the
         message before it is setting a string that is overwritten in the same
         tick — which is how a failure would have looked exactly like success.
         Caught by reading the order rather than by the suite. */
      paint();
      $("lock").disabled = false;
      $("narrow").disabled = over || subsUsed >= R.SUBS;
      $("val").textContent = "That did not reach the referee — lock it again";
    });
  }

  /* ---- the result, drawn from the engine ---------------------------------
   *
   * THE ZONES COME FROM rules.js, the same file the SERVER grades with, so the
   * bands a player sees and the bands they were judged against cannot drift
   * apart. See R.zonesFor for why the geometry lives there.
   */
  function zoneClass(z, count) {
    if (!z.scoring) return "z-none";
    var steps = ["z-1", "z-2", "z-3", "z-4"];
    return steps[Math.min(z.depth, steps.length - 1)];
  }

  function drawResult(q, r, guess) {
    var answer = Number(r.answer);
    if (!isFinite(answer)) { $("result").hidden = true; return; }
    var away = Math.abs(guess - answer);
    /* THE REAL BANDS, round the real value, from the tolerance the VERDICT
       carries. The question no longer holds one: before the lock the width was a
       function of the answer and sending it sent the answer. After the lock
       there is nothing left to protect, so the server returns it beside the
       answer itself and these are the bands the guess was actually judged
       against — not a reconstruction of them. (`var tol` stood here, assigned
       from q.tolerance and never read.) */
    var zones = R.zonesFor({ tolerance: r.tolerance, strict: q.strict }, hi - lo);

    /* Painted outermost first so the closer, darker bands sit on top. */
    var html = "";
    for (var i = zones.length - 1; i >= 0; i--) {
      var z = zones[i];
      var a = Math.max(lo, answer - z.outerHalf), b = Math.min(hi, answer + z.outerHalf);
      if (b <= a) continue;
      html += '<span class="rz ' + zoneClass(z, zones.length) + '" style="left:' +
        pct(a) + '%;width:' + (pct(b) - pct(a)) + '%"></span>';
    }
    $("rsZones").innerHTML = html;

    $("rsGuess").innerHTML = fmt(guess, q) + (q.unit ? '<em>' + escapeHtml(q.unit) + '</em>' : '');
    $("rsAnswer").innerHTML = fmt(answer, q) + (q.unit ? '<em>' + escapeHtml(q.unit) + '</em>' : '');
    $("rsAway").textContent = away === 0 ? "bang on"
      : fmt(away, q) + " away";
    $("rsAnswerMark").style.left = pct(answer) + "%";
    $("rsGuessMark").style.left = pct(Math.max(lo, Math.min(hi, guess))) + "%";
    $("rsAnswerAt").textContent = fmt(answer, q);
    $("rsGuessAt").textContent = fmt(guess, q);
    /* THE TWO LABELS COLLIDE WHEN THE GUESS IS CLOSE, which is exactly when a
       player most wants to read both. Measured on the sample question: 35 and
       39 on a 17-60 range sit nine percent apart and overlap at phone width.
       The guess steps down a line rather than being hidden. */
    $("rsTrack").classList.toggle("tight",
      Math.abs(pct(answer) - pct(Math.max(lo, Math.min(hi, guess)))) < 18);
    $("rsLo").textContent = fmt(lo, q);
    $("rsHi").textContent = fmt(hi, q);

    var pts = points[step];
    $("rsBanner").className = "rs-banner " + (r.green ? "ok" : pts > 0 ? "part" : "bad");
    $("rsGrade").textContent = r.grade || "";
    $("rsPts").textContent = pts > 0
      ? "+" + pts + (pts === 1 ? " point" : " points") : "No points";
    /* THE DISTANCE IN THE PLAYER'S OWN UNITS, said in words under the verdict:
       "4 caps away" is the thing they want and "1 ballpark" is the thing the
       engine thinks in. */
    /* THE LAST ANSWER SAYS IT IN WORDS on one line -- what you said, what it
       was, how far -- because the compact section draws no big figures. */
    $("rsDist").textContent = "You said " + fmt(guess, q) + ", it was " + fmt(answer, q) +
      (q.unit ? " " + q.unit : "") + " " + DOT + " " +
      (away === 0 ? "exactly right" : fmt(away, q) + " away");
    $("lastOf").textContent = "Q" + (step + 1);
    /* The same, inside the verdict line, for a phone that has no room for the
       section's heading (css/style.css). */
    $("rsQ").textContent = "Q" + (step + 1) + " " + DOT;

    /* THE KEY CARRIES THE NAMES, so the bands are not colour alone. */
    var key = "";
    for (var k = 0; k < zones.length; k++) {
      key += '<li class="' + zoneClass(zones[k], zones.length) +
        (r.grade === zones[k].label ? ' hit' : '') + '"><i></i>' +
        escapeHtml(zones[k].label) + '</li>';
    }
    $("rsKey").innerHTML = key;

    /* WRITTEN FROM THE OUTCOME, and the clock and the distance are SEPARATE
       facts. The first draft branched on points > 0 for both, which produced a
       flat contradiction on the very first live board: grade "In the ballpark"
       — a scoring band — beside "your distance landed outside the scoring
       bands", because the clock had run out and the award was nought. A guess
       can be close and score nothing; that is the game, and the sentence has to
       be able to say so.
       WHETHER THE DISTANCE SCORED IS ASKED OF THE LADDER, not of the points:
       the zone the distance falls in carries its own multiplier. And the figure
       is ROUNDED — pointsAt returns a real number and this printed
       "1.5139999999999993 points available" to a player. */
    var landed = null;
    for (var zi = 0; zi < zones.length; zi++) {
      if (away <= zones[zi].outerHalf) { landed = zones[zi]; break; }
    }
    var inBand = !!(landed && landed.scoring);
    var offered = Math.max(0, Math.round(lockedWorth));
    $("rsWhy").innerHTML = '<b>The clock left ' + offered +
      (offered === 1 ? " point" : " points") + ' available.</b> ' +
      (!inBand
        ? "Your distance landed outside the scoring bands, so none of it was banked."
        : pts > 0
          ? "Your distance landed in a scoring band, so you banked " +
            (pts === offered ? "all of it." : pts + (pts === 1 ? " point." : " points."))
          : "Your distance landed in a scoring band, but the clock had nothing "
            + "left to give.");
    $("result").hidden = false;
    $("lastSec").hidden = false;
    queueRoom();
  }

  /* ---- the locked screen --------------------------------------------------

     The owner's ruling, 24 Sep 2026: while playing, the page is the screen and
     nothing scrolls, at every size, "just change the size of elements to scale
     up". The stylesheet does the locking (body.locked); this sizes the one
     thing whose length varies -- the question and its detail line, 274
     characters at the longest in the bank (measured 24 Sep 2026) -- and is the
     one way out.

     THE QUESTION TAKES WHAT IS LEFT and shrinks until it fits there, so it is
     never cut off. After the lock the result stands in for the value and the
     track, and the question shrinks again if the result needs the room. If
     even that fails -- a very short screen, large system text, the scoring
     guide opened on a small phone -- the page goes back to scrolling, because
     a question you can scroll to is better than one you cannot read. */
  function fitQuestion() {
    var q = $("q"), stage = document.querySelector("#screenGame .stage");
    if (!q || !stage) return;
    q.style.fontSize = "";
    if (!document.body.classList.contains("locked")) return;
    var over = function () {
      return stage.scrollHeight > stage.clientHeight + 1 || q.scrollHeight > q.clientHeight + 1;
    };
    var size = parseFloat(getComputedStyle(q).fontSize) || 20;
    while (over() && size > 14) { size -= 1; q.style.fontSize = size + "px"; }
  }

  function checkRoom() {
    var body = document.body, screen = $("screenGame");
    var want = !!screen && !screen.hidden;
    body.classList.toggle("locked", want);
    fitQuestion();
    if (!want) return;
    var stage = document.querySelector("#screenGame .stage"), q = $("q");
    if (stage && (stage.scrollHeight > stage.clientHeight + 1 || q.scrollHeight > q.clientHeight + 1)) {
      body.classList.remove("locked");
      fitQuestion();
    }
  }
  var roomQueued = false;
  function queueRoom() {
    if (roomQueued) return;
    roomQueued = true;
    (window.requestAnimationFrame || setTimeout)(function () { roomQueued = false; checkRoom(); });
  }
  window.addEventListener("resize", queueRoom);
  /* Opening or closing the scoring guide changes the stage's height. */
  if ($("grades")) $("grades").addEventListener("toggle", queueRoom);

  function settle(r) {
    var q = board.questions[step];
    results[step] = !!r.green;
    points[step] = Number(r.points) || 0;
    /* The server's word, kept verbatim. bangOns counts one grade; this keeps
       all of them, and it is the only place the player's verdict is written
       down rather than rendered and forgotten. */
    grades[step] = r.grade == null ? null : String(r.grade);
    if (r.grade === "Bang on") bangOns++;
    /* THE SERVER'S COUNT WINS WHEN THERE IS ONE. Without a database there is no
       round to count, so the page keeps its own tally from the verdicts it has
       been given — otherwise the substitutions read "3 left" all the way
       through a board that has spent them, which is the page telling the player
       something untrue. It is not a second source of the score: where the
       server answers, its number replaces this one outright. */
    if (typeof r.subsUsed === "number") subsUsed = r.subsUsed;
    else if (r.spentSub) subsUsed++;
    if (typeof r.score === "number") scoreNow = r.score;
    else scoreNow = Math.min(R.MAX_SCORE,
      points.reduce(function (a, p) { return a + (p || 0); }, 0) +
      Math.min(R.BONUS_CAP, bangOns));
    if (typeof r.answer === "number") answersSeen[step] = r.answer;
    if (r.answers) answers = r.answers;

    /* THE BAND AND THE TRUE VALUE, now that the question is finished — the
       first moment EITHER may be drawn, and the band is now the second of the
       two: until the lock neither the answer nor its width was in this page.
       Both arrive together, from the verdict. */
    if (typeof r.answer === "number") {
      $("mark").style.left = pct(r.answer) + "%";
      $("mark").className = "mark on";
      /* The MARK goes up on the answer alone; the BAND needs the width too, and
         an old server that sends no tolerance leaves the true value shown with
         no band round it rather than a band of NaN. */
      if (isFinite(Number(r.tolerance))) {
        span($("band"), r.answer - Number(r.tolerance), r.answer + Number(r.tolerance));
        $("band").className = "band on";
      }
    }

    $("secs").innerHTML = lockedSecs + "<small>s</small>";
    $("secs").className = "secs";
    $("worth").textContent = points[step];
    if (window.XIBar) XIBar.set({ clock: lockedSecs + "s", worth: points[step] });
    /* Frozen where the clock stopped, rather than left running or blanked. */
    $("tSecs").innerHTML = lockedSecs + "<i>sec</i>";
    $("tSecs").className = "";
    $("tPts").innerHTML = points[step] + "<i>pts</i>";
    drawGrades(q, points[step], r.grade);

    var v = $("verdict");
    v.className = "verdict " + (r.green ? "ok" : "bad");
    v.textContent = (r.grade || "") +
      (typeof r.answer === "number"
        ? " " + DOT + " it was " + fmt(r.answer, q) + (q.unit ? " " + q.unit : "") : "") +
      " " + DOT + " " + points[step] + (points[step] === 1 ? " point" : " points") +
      (r.spentSub ? " and a substitution" : "");

    paint();
    queueRoom();

    /* ON TO THE NEXT BY ITSELF, after long enough to read the verdict -- the
       owner's approved mockup of 27 Sep 2026, which replaced the Next button.
       The eleventh goes to Full Time the same way. */
    if (advanceTimer) clearTimeout(advanceTimer);
    /* THE RESULT MOVES DOWN INTO LAST ANSWER AS THE NEXT QUESTION COMES UP,
       not at the lock: until then the verdict is in Your guess, and the same
       result in two places at once is one of them too many. Drawn before the
       step moves, while the range, the points and the step are still this
       question's. */
    var lockedStep = step;
    advanceTimer = setTimeout(function () {
      advanceTimer = null;
      if (step !== lockedStep || !locked) return;
      if (typeof r.answer === "number") drawResult(q, r, guesses[step]);
      if (r.over) { fullTime(r); return; }
      advance();
    }, ADVANCE_MS);
  }

  function advance() {
    if (over || !locked) return;
    if (step < board.questions.length - 1) { step++; show(); return; }
    /* THE ELEVENTH. With a database the answer route has already said `over`
       and full time has been shown; without one it never will, and the board
       would simply stop with the last verdict on screen and no way forward.
       The result is worked out here in that case only — the same rule, from the
       same file, over the verdicts this page was given. */
    fullTime({
      score: scoreNow,
      result: subsUsed <= R.SUBS ? "W" : "D",
    });
  }

  /* ---- narrowing ---------------------------------------------------------- */

  $("narrow").addEventListener("click", function () {
    if (over || locked) return;
    touchClock();
    $("narrow").disabled = true;
    post("narrow", { token: token, playId: playId, idx: step + 1 }).catch(function (e) {
      /* A narrow that did not land has charged nothing — the server charges as
         it answers — so the button comes back rather than the cost being
         assumed. Returning null falls into the guard below. */
      accountNote("narrow", e);
      return null;
    }).then(function (r) {
      if (!r || typeof r.lo !== "number") { $("narrow").disabled = false; return; }
      var q = board.questions[step];
      setRange(Number(r.lo), Number(r.hi), Number(q.step) || 1);
      touched = false;
      if (typeof r.subsUsed === "number") subsUsed = r.subsUsed;
      else if (r.cost && r.cost.sub) subsUsed++;
      /* WHAT IT COST. A substitution while there were any; four seconds of this
         question's clock once there were not — added to the elapsed time, the
         way the server charges it, rather than taken off the clock's length,
         which would charge for them twice. */
      if (r.cost && r.cost.seconds) narrowedSecs += Number(r.cost.seconds);
      paint(); tick();
    });
  });

  /* ---- the controls ------------------------------------------------------ */

  slider.addEventListener("input", function () {
    if (locked || over) return;
    touchClock();
    touched = true; paint();
  });

  /* A range thumb on iOS only moves if the thumb itself is dragged, and this
     one is hidden until the player commits — so the knob is driven by hand:
     tap the track anywhere to place it, then drag to adjust. The same handling
     the reference demo needed for the same reason. */
  function valueFromX(x) {
    var rect = slider.getBoundingClientRect();
    var st = Number(slider.step) || 1;
    var t = Math.min(1, Math.max(0, (x - rect.left) / rect.width));
    return Math.round((lo + t * (hi - lo)) / st) * st;
  }
  function drive(ev) {
    if (locked || over) return;
    slider.value = valueFromX(ev.clientX);
    touched = true; paint();
    ev.preventDefault();
  }
  /* A MOUSE POINTS, A FINGER SLIDES. The owner, 27 Sep 2026: "on a PC id like
     to click a point but on a phone and tablet id like to slide my finger
     left to right and vice versa". A mouse click still puts the knob where it
     lands. A finger moves the knob by as far as the finger moves, from where
     the knob already is -- so a touch never jumps it, and a small slide is a
     small change. The first touch on an untouched question places it, because
     there is nothing to slide yet. */
  var slideFrom = null;               // { x, value } while a finger is sliding
  function slide(ev) {
    if (locked || over || !slideFrom) return;
    var rect = slider.getBoundingClientRect();
    var st = Number(slider.step) || 1;
    var v = slideFrom.value + (ev.clientX - slideFrom.x) / rect.width * (hi - lo);
    v = Math.min(hi, Math.max(lo, Math.round(v / st) * st));
    slider.value = v;
    touched = true; paint();
    ev.preventDefault();
  }
  /* ON THE TRACK, NOT THE INPUT. The browser's own range control moves its
     value to wherever a finger lands, underneath any handler on it -- so a
     slide started at 90% jumped there first. The input takes no pointer (the
     stylesheet says so) and stays the thing the keyboard and a screen reader
     set; the track, which is the input's box, takes the pointer. */
  track.addEventListener("pointerdown", function (ev) {
    if (locked || over) return;
    touchClock();
    try { track.setPointerCapture(ev.pointerId); } catch (e) {}
    slider.focus();
    if (ev.pointerType === "mouse") { slideFrom = null; drive(ev); return; }
    if (!touched) drive(ev);
    slideFrom = { x: ev.clientX, value: Number(slider.value) };
    ev.preventDefault();
  });
  track.addEventListener("pointermove", function (ev) {
    if (ev.buttons === 0 && ev.pointerType === "mouse") return;
    if (!track.hasPointerCapture || !track.hasPointerCapture(ev.pointerId)) return;
    if (ev.pointerType === "mouse") drive(ev); else slide(ev);
  });
  function endSlide() { slideFrom = null; }
  track.addEventListener("pointerup", endSlide);
  track.addEventListener("pointercancel", endSlide);

  $("lock").addEventListener("click", function () { lock(false); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter") return;
    if (!locked && touched) lock(false);
    ev.preventDefault();
  });


  /* ---- the result, and the account ---------------------------------------
   *
   * THIS GAME BANKED NOTHING UNTIL 16 SEPTEMBER 2026, and that was correct
   * while it was unreleased: GAMES is "whose rows the account system may
   * write", an unreleased game must not be on it, and validGame() refused
   * ballpark upstream of everything below. Ten rounds were played in that
   * state and none were recorded. They are not recoverable and were never
   * meant to be.
   *
   * IT IS IN GAMES NOW, so every link below is load-bearing from today. The
   * chain is five links long and this estate has broken a DIFFERENT one in
   * each of four launches, every time silently, because a dropped result and
   * a successful round are indistinguishable from inside the page:
   *
   *   1. the game is in GAMES            (games.js — else migrate refuses)
   *   2. entryKey returns a key          (Scrambled, QuickFire, Grid, Codeword)
   *   3. the page records the result     (recordResult below)
   *   4. the page PUSHES it              (Codeword recorded and never pushed)
   *   5. `account` can actually be set   (three games read the wrong shape)
   *
   * Link 5 is the one with the trap. XIChrome.account() is an object and the
   * chrome's event carries {type,user,via} — three games read one or the
   * other and got undefined, so they were permanently signed out as far as
   * their own push was concerned. The server is the authority on who you are;
   * the chrome is a menu that happens to know. So this asks /api/auth/session.
   */
  var BP_KEY = "xibp.results";
  var account = null;

  /* A sync failure is never surfaced to the player: a transient session error
     is not the same as being signed out, and telling somebody their game did
     not count when it did is worse than saying nothing. */
  function accountNote(what, err) {
    if (window.console && console.debug) console.debug("[account] " + what + ":", err);
  }

  function readResults() {
    try {
      var r = JSON.parse(localStorage.getItem(BP_KEY) || "[]");
      return Array.isArray(r) ? r : [];
    } catch (e) { return []; }
  }

  /* THE DAY IS IN THE ROW, not only the number. entryKey('ballpark') keys on
     the day and playedOn reads it for the shared played_on column — results.js
     ORDERS BY that column, so a row without a day sorts as null and an entire
     game's history goes with it. That is the word search's fault of 6
     September, which Grid then reproduced. */
  function recordResult() {
    if (!day) return;                       // no day, no key, no row worth writing
    try {
      var list = readResults();
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].day === day) return;   // first banked wins
      }
      list.push({
        no: no, day: day, score: scoreNow, result: resultLetter,
        inBallpark: results.filter(function (x) { return x === true; }).length,
        bangOns: bangOns, subs: subsUsed,
        /* THE ELEVEN AS ASKED. Id, guess, grade — and NOT the question, the
           answer, the slider or the tolerance, because all four are on the
           board this id points at. Ballpark is one of only two games in the
           family whose boards name their questions by id, and this is where
           that pays: a whole round is a few hundred bytes. */
        asked: board.questions.map(function (q, i) {
          return { id: q.id, guess: guesses[i], grade: grades[i] };
        }),
      });
      localStorage.setItem(BP_KEY, JSON.stringify(list.slice(-800)));
    } catch (e) { /* private browsing: play on without a record */ }
    pushResults();
  }

  function apiAuth(path, body) {
    var opts = { method: body ? "POST" : "GET", headers: { "X-XI-Games": "1" },
                 credentials: "same-origin" };
    if (body) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }

  function pushResults() {
    if (!account) return Promise.resolve(null);
    return apiAuth("/api/account/migrate", { game: "ballpark", results: readResults() })
      .catch(function (e) { accountNote("push", e); return null; });
  }

  function syncAccount() {
    return apiAuth("/api/auth/session").then(function (r) {
      account = (r && r.user) || null;
      if (!account) return null;
      return pushResults();
    }).catch(function (e) { accountNote("session", e); return null; });
  }

  document.addEventListener("xi:account", function (ev) {
    var d = ev.detail || {};
    if (d.type === "signout") { account = null; return; }
    syncAccount();
  });
  syncAccount();
  /* ---- full time ---------------------------------------------------------- */

  function fullTime(r) {
    if (over) return;
    over = true;
    if (timer) { clearInterval(timer); timer = null; }
    scoreNow = typeof r.score === "number" ? r.score : scoreNow;
    resultLetter = r.result || "L";
    var green = results.filter(function (x) { return x === true; }).length;
    drawFullTime({ score: scoreNow, result: resultLetter, grades: grades.slice(0, R.QUESTIONS), subs: subsUsed,
                   inBallpark: green, bangOns: bangOns });
    $("ft").hidden = false;
    queueRoom();
    /* BANKED AT THE WHISTLE, after the score is settled and before anything
       else can go wrong. */
    recordResult();
    if (window.XIPlays && XIPlays.active()) XIPlays.end(true);
    paint();
  }

  /* FULL TIME, THE FAMILY'S WAY (shared/xi-fulltime.js). A box per question:
     green bang on, amber where the guess still earned something, red where it
     earned nothing, grey where the clock ran out on it. The ladder is the
     rules' own, read by name, so a strict question grades by its own terms. */
  function boxFor(grade) {
    if (grade == null) return { s: "x" };
    var share = null;
    (R.GRADES || []).concat(R.STRICT_GRADES || []).forEach(function (row) {
      if (share === null && row[2] === grade) share = row[1];
    });
    if (grade === "Bang on") return { s: "g" };
    return { s: share > 0 ? "a" : "r" };
  }
  function drawFullTime(o) {
    if (!window.XIFullTime || !XIFullTime.panel) return;
    var words = { W: "Win", D: "Draw", L: "Loss" };
    var boxes = (o.grades || []).map(boxFor);
    while (boxes.length && boxes.length < R.QUESTIONS) boxes.push({ s: "x" });
    XIFullTime.panel($("ftPanel"), {
      game: "ballpark", name: "Ballpark XI", no: XINo.shown(no), date: day ? XIFullTime.dayLabel(day) : "",
      score: o.score, max: R.MAX_SCORE, boxes: boxes.length ? boxes : null,
      /* The owner, 28 Sep 2026: "Left side: circle with points and inside x/114.
     Underneath red or green 11 boxes for right or wrong. Right side: help used
     i.e. x reveals, x checks". The
         help is the substitutions, a narrow among them. */
      help: o.subs ? [o.subs + (o.subs === 1 ? " substitution" : " substitutions")] : [],
      stats: (o.bangOns || 0) + " bang on · " + (o.inBallpark || 0) + " of " + R.QUESTIONS + " in the ballpark · " +
        (words[o.result] || ""),
      share: function () {
        return "Ballpark XI" + (XINo.shown(no) ? " · No. " + XINo.shown(no) : "") + " · " + o.score + "/" + R.MAX_SCORE +
          (boxes.length ? "\n" + XIFullTime.squares(boxes) : "");
      },
      url: function () { return location.href.split("#")[0]; },
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* ---- previous boards ---------------------------------------------------
   *
   * The days the calendar has actually reached, from the server, newest first.
   * The page does not work out which days exist and does not work out what day
   * it is: both come from /api/ballpark/archive, which stops at today.
   */
  var archiveDays = null, serverDay = null, freeArchiveDays = null, todayNo = null;

  function dayLabel(day) {
    var d = new Date(day + "T00:00:00Z");
    return d.toLocaleDateString("en-GB",
      { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }

  /* BEYOND THE FREE WINDOW NEEDS AN ACCOUNT, and the rule is the server's — the
     archive route refuses it whatever this says. Shown here so a locked row
     looks locked before it is pressed, rather than answering with a 401. */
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
    list.innerHTML = "";
    if (!archiveDays.length) {
      var empty = document.createElement("li");
      empty.className = "arch-empty";
      empty.textContent = "The first board is today — come back tomorrow.";
      list.appendChild(empty);
      $("archiveSub").textContent = "";
      return;
    }
    archiveDays.forEach(function (e) {
      var li = document.createElement("li");
      var b = document.createElement("button");
      b.type = "button";
      b.className = "arch-row" + (archiveLocked(e.day) ? " locked" : "");
      b.setAttribute("data-no", e.no);
      var day = document.createElement("span");
      day.className = "arch-day"; day.textContent = dayLabel(e.day);
      var theme = document.createElement("span");
      theme.className = "arch-theme";
      theme.textContent = e.no === todayNo ? "Today" : "Board " + XINo.shown(e.no);
      var state = document.createElement("span");
      state.className = "arch-state"; state.textContent = "To play";
      b.appendChild(day); b.appendChild(theme); b.appendChild(state);
      li.appendChild(b); list.appendChild(li);
    });
    $("archiveSub").textContent = archiveDays.length +
      (archiveDays.length === 1 ? " day so far" : " days so far");
  }

  function toggleArchive() {
    var panel = $("archivePanel");
    if (!panel.classList.contains("hidden")) {
      panel.classList.add("hidden");
      $("homePrevious").setAttribute("aria-expanded", "false");
      return;
    }
    panel.classList.remove("hidden");
    $("homePrevious").setAttribute("aria-expanded", "true");
    renderArchive();
    if (panel.scrollIntoView) panel.scrollIntoView({ block: "nearest" });
  }

  $("homePrevious").addEventListener("click", toggleArchive);
  $("archiveList").addEventListener("click", function (ev) {
    var row = ev.target.closest && ev.target.closest(".arch-row");
    if (!row) return;
    if (row.classList.contains("locked")) {
      $("archiveSub").textContent = "The last " + freeArchiveDays +
        " days are free for everyone. Sign in to play the rest.";
      return;
    }
    kickOff(Number(row.getAttribute("data-no")));
  });

  fetch("/api/ballpark/archive").then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || !d.days) return;
      archiveDays = d.days;
      todayNo = d.today;
      serverDay = d.days.length ? d.days[0].day : null;
      freeArchiveDays = d.freeArchiveDays;
      $("homePreviousCount").textContent = archiveDays.length
        ? archiveDays.length + (archiveDays.length === 1 ? " day so far" : " days so far")
        : "The first board is today";
    }).catch(function () {});

  /* ---- kick off ----------------------------------------------------------- */

  /* HOW FAR THEY GOT, read at the end of the play by xi-plays.js. Without it
     every field it sends defaults to 0, so the row said completed=1, solved=0,
     elapsed_secs=0 — the finish recorded and nothing about the finishing.
     `solved` is counted the same way the banked record counts inBallpark: one
     rule, and the two must not be able to disagree. */
  function playsProgress() {
    return {
      solved: results.filter(function (x) { return x === true; }).length,
      elapsed: playStartedAt ? Math.round((Date.now() - playStartedAt) / 1000) : 0,
      detail: {
        score: scoreNow, bangOns: bangOns, subs: subsUsed,
        answered: results.length, step: step,
      },
    };
  }

  function startRound(data) {
    board = data.board; token = board.token; no = data.no; day = data.day || null;
    /* THE FAMILY'S TOP BAR, named with the board the server sent: its number,
       its day, and whether that is today's. Ballpark said "Today" over every
       board until then. */
    if (window.XIBar) {
      XIBar.mount($("xiBar"));
      XIBar.set({ name: "Ballpark XI", no: XINo.shown(data.no), day: data.day, old: data.no !== data.today,
                  progress: null, clock: null, score: 0, worth: null, subs: { left: R.SUBS, of: R.SUBS } });
    }
    /* THE CARD, NOT ANOTHER ROUND. A daily already finished on this device
       comes back to what it came to rather than reopening as if it had never
       been played.
       CHECKED HERE, NOT ON THE LANDING BUTTON, and the first attempt was on the
       button — where it did nothing at all. `day` is set on THIS line, when the
       board arrives; on the landing it is still null, so the lookup asked
       "which of my results is for day null" and always answered none. Verified
       by playing a board through to full time on the live site and pressing
       Kick off again: a fresh Question 1 of 11. The gates and a reading of the
       code both passed it.
       Here the day is known, it is the server's, and every route into a round
       comes through this function. What is restored is the RECORD — the eleven
       sliders are not stored and are not replayed. */
    var had = bankedToday();
    if (had) { showBanked(had); return; }
    step = 0; results = []; points = []; answersSeen = []; bangOns = 0;
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
    $("result").hidden = true; $("lastSec").hidden = true;
    guesses = []; grades = [];
    subsUsed = 0; scoreNow = 0; over = false;
    playStartedAt = Date.now();

    ladder.innerHTML = ""; sheet.innerHTML = "";
    board.questions.forEach(function (q, i) {
      var d = document.createElement("i"); ladder.appendChild(d);
      var li = document.createElement("li");
      li.innerHTML = "<b>" + (i + 1) + "</b><span></span><em></em>";
      sheet.appendChild(li);
    });

    $("screenStart").hidden = true;
    $("screenGame").hidden = false;
    show();
  }

  /* A BOARD'S OWN ADDRESS OPENS THAT BOARD. /football/ballpark/daily/4 -- the
     address the archive page and the sitemap give board 4 -- was served this
     page, and the hero said "Today's eleven" and kicked off TODAY'S board: a
     shared link to one board opened another (found in the app, 24 Sep 2026,
     the same fault QuickFire had). The number is read through the family's one
     reader of the path, the hero says which board it is, and Kick off plays
     it. The server still decides whether that board counts. */
  var permaNo = (function () {
    var raw = window.XIChrome && window.XIChrome.permalink ? window.XIChrome.permalink.read() : null;
    return /^\d+$/.test(raw || "") ? Number(raw) : null;
  })();
  if (permaNo) {
    $("startKicker").textContent = "BOARD #" + XINo.shown(permaNo);
    $("startTitle").textContent = "Board #" + XINo.shown(permaNo);
  }
  $("homeDaily").addEventListener("click", function () { kickOff(permaNo); });

  /* Today's banked result, if this device has one. Keyed on the DAY, which is
     what recordResult writes and what every other game in the family keys on. */
  function bankedToday() {
    if (!day) return null;      // no day, nothing to match a record against
    var list = readResults();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].day === day) return list[i];
    }
    return null;
  }

  function showBanked(rec) {
    drawFullTime({ score: rec.score, result: rec.result, subs: rec.subs,
                   grades: (rec.asked || []).map(function (a) { return a ? a.grade : null; }),
                   inBallpark: rec.inBallpark, bangOns: rec.bangOns });
    /* THE CARD LIVES INSIDE THE GAME SCREEN, so that screen has to be up or the
       overlay is unhidden and nought pixels tall — which is exactly what
       happened the first time: no round started, and no card appeared either.
       Measured in a browser rather than reasoned about.
       The board underneath is the one just loaded and never begun; the card is
       modal and its only way out is Back to the menu, so nobody lands in a
       half-started round. */
    $("screenStart").hidden = true;
    $("screenGame").hidden = false;
    $("ft").hidden = false;
    queueRoom();
  }

  /* ONE WAY IN, whichever card was pressed. `no` is null for today and a board
     number for a previous day; the server decides whether that number may be
     opened at all, and answers 403 for a day that has not come and 401 for one
     past the free window. */
  function kickOff(no) {
    $("homeDaily").disabled = true;
    /* THE PLAY ID. A round has to be identified to be scored, and the mint
       below is the fallback for a request that cannot reach the referee: a
       board that cannot be banked is better played than refused. */
    playId = "bp-" + Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 10);
    /* THE BOARD IS FETCHED FIRST, AND THAT ORDER IS THE POINT.
       This started the play before asking which board it was, so it had
       nothing to name one with and every Ballpark row landed with board_key
       null — ten of them before anyone looked. A null key is not a smaller
       version of a key: the funnel reads per board, so those attempts could
       not be grouped, attributed or counted against the board they were of,
       and nothing about the response said so.
       The day is what addresses a Ballpark daily — `bp:` + the day, the same
       key entryKey() composes server-side — and the day is only known once
       the endpoint has answered. So the fetch comes first and the play is
       started against a board that exists. */
    fetch("/api/ballpark/daily" + (no ? "?no=" + no : ""))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.board) {
          $("startState").textContent = data && data.error
            ? data.error : "No board for that day.";
          $("homeDaily").disabled = false;
          return;
        }
        /* THROUGH XIPlays, rather than posting to the endpoint by hand. The
           helper is what tells the family a play started and ended, and this
           page was already calling XIPlays.end() at full time — guarded —
           into a helper that was never loaded. It had been ending plays
           nobody had started. */
        return (window.XIPlays
          ? XIPlays.start({
              game: "ballpark", mode: "daily",
              boardKey: "bp:" + data.day, total: 11,
            }, playsProgress)
          : Promise.resolve(null))
          .catch(function () { return null; })
          .then(function () {
            /* current(), not the resolved value: start() resolves to the play
               NUMBER, so the `p.playId` this used to read was undefined every
               time and the shared id was never adopted. Ballpark is in GAMES
               now, so the round and the play should carry the same id. */
            var cur = window.XIPlays && XIPlays.current();
            if (cur && cur.playId) playId = cur.playId;
            startRound(data);
          });
      })
      .catch(function () { $("homeDaily").disabled = false; });
  }
})();
