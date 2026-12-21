/* live_check.mjs — is the deployed Wordsearch XI actually behaving?
 *
 *   node wordsearch/live_check.mjs [--expect v001g]
 *
 * The crossword has had one of these since the restructure; the word search
 * shipped without one, and every post-deploy check was done by hand with curl.
 * Two of tonight's faults would have been caught by the checks below the day
 * they happened rather than the day somebody looked:
 *
 *   - hasDB() falls back to SAMPLE boards when the D1 binding is missing, so
 *     an unbound database looks like a working game with a handful of boards.
 *     The `source` field is the tell, and nothing was reading it.
 *   - migration 002 sat unapplied for months behind a comment claiming it had
 *     been run, and every results query threw into a silent catch. The schema
 *     probe below asks the live endpoints the question directly.
 *
 * Assertions only ever READ. Nothing here plays, finishes, or writes.
 */

import { liveListing } from "../../tools/live_listing.mjs";
import { execSync } from "node:child_process";

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
/* WHEN THIS GAME LAUNCHED, from the one place it is written. The ceiling on
   how many boards may be published is counted from it. */
import { LAUNCHED, firstBoardDay } from "../../functions/_lib/games.js";

const LAUNCH_DAY = LAUNCHED.wordsearch;
/* The server's own day, so this file never decides for itself what day it is. */
let todayIs = new Date().toISOString().slice(0, 10);

const BASE = "https://www.thexigames.com";
const expectArg = process.argv.indexOf("--expect");
const EXPECT = expectArg > -1 ? process.argv[expectArg + 1] : null;

let pass = 0, fail = 0, warn = 0;
/* An outcome that is neither pass nor fail: a question this run could not ask.
   Mirrors the crossword's, and is printed — never silently skipped. */
const w = (n, d) => { warn++; console.log(`  ??  ${n}${d ? "  — " + d : ""}`); };

/* ---- the completion guard ----------------------------------------------- */
/* v001r: this file crashed at assertion 17 of 38 on a ReferenceError and
   printed a short list of green ticks with no summary at all. Nothing in the
   output said "incomplete" — a truncated run and a clean run differed only by
   an exit code nobody was reading. Two nets: the marker, set only by reaching
   the last line, catches a crash anywhere above it; the floor catches a block
   that goes quiet without crashing. Proven by EXECUTION, not by parse —
   node --check called the crashing file fine.
   The uncaughtException hook is load-bearing: a rejection out of top-level
   await terminates by a path that never runs 'exit' listeners, so a guard
   hung on 'exit' alone stays as silent as the bug it is meant to catch. */
/* REVIEWED at v001s: the run counts 50. The blocks that can legitimately go
   quiet are the bytes comparison (1), a sealed id (3), a published answer (2),
   today's board (4), a category page (5) and the archive body (4) — but they
   skip one at a time, not together, so the floor is set to catch any TWO of
   the larger blocks vanishing at once (50 - 5 - 4 - 4 = 37), not all of them:
   36. A floor at 30 could not have noticed the themes and the archive, sixteen
   assertions, going missing together. */
/* FIFTY-NINE run with --expect, fifty-eight without — the tag assertion is
   the one that legitimately skips. Fifty-eight is the honest floor.
   Reviewed on 5 Sep when the leak checks were added, rather than raised by
   reflex: it sat at 36 against a run of 57, twenty-one below, which could not
   have refused a whole block going quiet — the one job the floor has. */
/* Raised from 58 with the published-count assertion added below. Reviewed:
   the run makes 60 and several sit inside branches that legitimately skip
   (no sealed board to refuse, no published board to open), so 58 still leaves
   the skip room and now counts the new one. */
/* 60 since 20 Sep 2026, REVIEWED rather than raised by reflex. Two assertions
   were added and both are unconditional -- they sit in the `d && d.puzzle`
   block, which runs for every daily -- so the real count rose by exactly two
   and the headroom this floor deliberately keeps is unchanged. The floor sits
   BELOW the run's real count on purpose, by the number of assertions that can
   legitimately skip; one set to the exact count flaps the first time one does. */
/* 60 UNTIL 26 NOV 2026. tools/live_listing.mjs adds FIVE assertions to every run
   (a precondition and four for whichever state the game is in), and they count
   toward the same total -- so an unmoved floor would have let five assertions
   of this file's own go quiet behind them. Raised by five. */
const MIN_ASSERTIONS = 65;
let reachedEnd = false, announced = false;
function incomplete() {
  if (announced) return;
  announced = true;
  console.log(`\nFAIL  the run did not complete — ${pass + fail + warn} assertion(s) ` +
    `ran, floor ${MIN_ASSERTIONS}. A crash mid-file is a failed run, not a ` +
    `short green list.`);
  process.exitCode = 1;
}
process.on("uncaughtException", (e) => {
  console.log("\n" + ((e && e.stack) || e));
  incomplete();
  process.exit(1);
});
process.on("unhandledRejection", (e) => { throw e; });
process.on("exit", () => { if (!reachedEnd) incomplete(); });
function t(name, ok, note) {
  if (ok) { pass++; console.log(`  ok  ${name}${note ? "  — " + note : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${note ? "  — " + note : ""}`); }
}
const get = (path, opts) => fetch(BASE + path, { redirect: "manual", ...opts });

/* THE CANONICAL ANSWERS URL IS LOWER CASE, and that is a fact about the site
   rather than a convenience for this file. Since the case-fold 301 shipped,
   _middleware.js redirects any path carrying an upper-case letter to its lower
   case form -- so a board id, written XIWS-0003 everywhere else in this
   codebase and in the API, addresses a page at .../answers/xiws-0003.

   The ROUTE is indifferent: it does String(parts[0]).toUpperCase() before
   matching, so both forms reach the same board. The SEAL is not. A sealed board
   must answer one identical 404 with no-store, and for an upper-case id that
   refusal is now preceded by a 301 which is permanent and carries no
   Cache-Control at all.

   So both questions are asked rather than the passing one being substituted:
   the redirect is pinned as behaviour below, and the seal is asserted on the
   canonical URL, which is where it is actually meant to hold. */
const answersUrl = (id) => ("/football/wordsearch/answers/" + id).toLowerCase();

console.log(BASE + "/wordsearch");

/* ---- the page ----------------------------------------------------------- */
const page = await get("/football/wordsearch/");
const pageText = await page.text();
t("the page is served", page.status === 200, "HTTP " + page.status);
t("index.html is not stored, so nobody is pinned to an old build",
  /no-store/.test(page.headers.get("cache-control") || ""),
  page.headers.get("cache-control"));

const tag = (pageText.match(/js\/game\.js\?v=([^"]+)"/) || [])[1];
t("the game script carries a build tag", !!tag, tag);
if (EXPECT) t("the build is " + EXPECT, tag === EXPECT, "serving " + tag);
else console.log(`      serving ${tag} — pass --expect vNNN to assert it`);

t("the canonical names this page",
  pageText.indexOf('href="https://www.thexigames.com/football/wordsearch/"') > -1);
t("the shared chrome is referenced, not copied",
  /shared\/xi-chrome\.css/.test(pageText) && /shared\/xi-chrome\.js/.test(pageText));

/* ---- the bytes behind the tag, which the gate cannot see ---------------- */
/* The gate proves the tag moved when the assets changed. It cannot prove the
   DEPLOY landed: a push that never built, or a CDN still serving the previous
   file under the same ?v=, is indistinguishable from success by tag alone —
   and the tag is all anything was checking. So compare the bytes.
   Only comparable when the live tag and this checkout agree; when they do not
   the run says so rather than skipping quietly, because a check that goes
   silent is the fault this suite exists to catch. */
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const localJs = fs.readFileSync(path.join(here, "js/game.js"), "utf8");
  const localTag = (localJs.match(/BUILD\s*=\s*"(v\d+[a-z]?)"/) || [])[1] || "";
  /* CRLF TO LF, LIKE EVERY OTHER HASH OF SHIPPED BYTES. What ships is what is
     in git; a Windows checkout writes CRLF, so hashing the working tree raw
     answers a different question on each machine. This one did not normalise
     and went red on 19 Sep 2026 against a byte-perfect v003m deploy: local
     65296b4a37643178 against live b65ca01a089f0957, which is the SAME FILE
     through 7,745 carriage returns. It had been green all day and turned red
     on nothing but a git checkout of that file restoring it with CRLF.
     A check that fails on a good deploy teaches you to ignore its colour. */
  const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
  const lf = (s) => String(s).split(CR + LF).join(LF);
  const sum = (s) => crypto.createHash("sha256").update(lf(s)).digest("hex").slice(0, 16);
  if (!tag || !localTag || tag !== localTag) {
    w("the deployed game.js is the file in this checkout",
      `not comparable — live ${tag || "?"}, this checkout ${localTag || "?"}`);
  } else {
    const r = await fetch(BASE + "/football/wordsearch/js/game.js?v=" + tag);
    const body = r.ok ? await r.text() : "";
    t("the deployed game.js is the file in this checkout",
      r.ok && sum(body) === sum(localJs),
      r.ok ? `live ${sum(body)} vs local ${sum(localJs)}` : `HTTP ${r.status}`);
  }
}

/* The standing rule, now checked where players actually land. The crossword's
   landing footer named two unreleased games and privacy.html named five, on
   live indexed pages, because this rule was only ever enforced on the hub. */
/* QuickFire XI is BUILT but not launched: its page exists in the repo, it is
   not on the squad list, not in the sitemap, and not in the server game list,
   so it must still never be NAMED in served markup. Career Path is now
   Transfer XI. */
const UNRELEASED = ["QuickFire", "Missing XI", "Transfer XI",
                    "Player Chain", "Link XI", "Odd One Out"];
/* HOW A NAME IS LOOKED FOR, and why it is not indexOf any more.

   Case-insensitively: these matched "QuickFire" exactly, so "quickfire xi"
   in a sentence would have walked straight past a check called "names no
   unreleased game". A check whose name is broader than its behaviour is the
   fault this project keeps a rule about.

   And with href and src VALUES removed first, because a game in testing is
   now reachable — the hub's number-four card and the drawer's slot both link
   to /football/quickfire/, deliberately, and a path is not the page naming the game.
   Everything a reader can actually see is still searched, including titles,
   meta descriptions and link text. */
function namesAny(markup, names) {
  const clean = markup
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\b(?:href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  return names.filter((n) => new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(clean));
}
function namesNone(label, markup) {
  const found = namesAny(markup, UNRELEASED);
  t(label + " names no unreleased game", found.length === 0, found.join(", "));
}
namesNone("the game page", pageText);
for (const p of ["/football/crossword/privacy.html", "/football/crossword/how-to-play.html"]) {
  const r = await get(p);
  namesNone(p, r.status === 200 ? await r.text() : "");
}

/* ---- the daily ---------------------------------------------------------- */
const daily = await get("/api/wordsearch/daily");
const d = daily.status === 200 ? await daily.json() : null;
t("the daily endpoint answers", daily.status === 200, "HTTP " + daily.status);
t("it is not cacheable", /no-store/.test(daily.headers.get("cache-control") || ""));
t("it returns a board", !!(d && d.puzzle), d && d.puzzle && d.puzzle.id);
/* THE BINDING PROBE. source:"sample" with a 200 is exactly what a missing D1
   binding looks like — a working game with a handful of boards. */
t("the board comes from D1, not the sample fallback",
  !!d && d.source === "d1", d && "source: " + d.source);
t("eleven answers, which is the whole premise",
  !!(d && d.puzzle && d.puzzle.answers && d.puzzle.answers.length === 11));
t("and a bonus, as a clue and a length", (() => {
  const b = d && d.puzzle && d.puzzle.bonus;
  return !!(b && b.has === true && b.clue && b.len > 0);
})(), d && d.puzzle && d.puzzle.bonus ? d.puzzle.bonus.clue : "no bonus");

/* THE LEAK, GUARDED WHERE IT WAS OPEN. This asserted the opposite until
   5 Sep 2026 — "placements are 0-based on the wire" — because the board
   travelled whole and the page judged its own drags. It does not travel now:
   the server judges a selection and hands back the placement of what it hit,
   one word at a time. The offline suite proves the shaping; this proves what
   PRODUCTION is actually serving, which is the only place the leak could
   reopen. */
t("no answer on the wire says where it is",
  !!(d && d.puzzle && d.puzzle.answers.every((a) => a.placement === undefined)),
  "the solving is knowing where; sending it is sending the answer");
t("and the secret word is not on it either", (() => {
  if (!d || !d.puzzle) return false;
  /* The grid is set aside: every word IS in the grid, which is the puzzle
     rather than a leak. What must not appear is the answer as a field. */
  const noGrid = JSON.stringify({ ...d.puzzle, grid: undefined });
  const b = d.puzzle.bonus || {};
  return b.display === undefined && b.grid === undefined &&
    !/"placement"|"start_row"|"direction"/.test(noGrid);
})(), "the clue and the length are the hunt; the word is the answer");

/* ---- the schedule guard ------------------------------------------------- */
const cat = await get("/api/wordsearch/catalog");
const c = cat.status === 200 ? await cat.json() : null;
/* v001r: the endpoint returns { boards: [...] }; this file read c.puzzles.
   One wrong key made three checks lie — the count read 0 in green on a live
   site with 239 boards, the no-leak guard never inspected a board and failed
   on its own empty-input branch, and releasedIds below came back empty, which
   left the sealed-board check picking the top of the scan every time instead
   of deriving it from the schedule. Shipped without ever being run;
   node --check proves parsing, not execution. A live catalog with zero
   released boards is a failure, not a pass, so the count is asserted. */
const releasedCount = c && c.boards ? c.boards.length : 0;
/* EMPTY IS RIGHT ON DAY ONE, AND ONLY ON DAY ONE. A board joins free play once
   its first scheduled day has PASSED, so on the day the game's calendar starts
   there is nothing behind us and the catalogue is legitimately bare. Demanding
   boards unconditionally refused a correct production on 18 September 2026 and
   blocked post_deploy for all ten games.
   The emptiness is allowed ONLY while today is the launch day. From tomorrow a
   bare catalogue is a fault again, which is what this check was written for:
   it once read 0 in green on a live site holding 239 boards. */
const catalogMayBeEmpty = todayIs <= LAUNCH_DAY;
t("the catalog answers",
  cat.status === 200 && (releasedCount > 0 || catalogMayBeEmpty),
  releasedCount + " released boards" +
    (releasedCount === 0 ? " — day one, nothing has run yet" : ""));
/* v001r: this sampled boards[0] and generalised to all 239 — a name broader
   than its behaviour, the same fault as the wrong key one line above it, only
   quieter. Every entry is scanned now, and a failure names the id and the key
   it carried, never the theme. */
const LEAK_KEYS = ["grid", "answers", "bonus", "words", "solution", "placements"];
const leaks = [];
for (const b of (c && c.boards) || []) {
  const bad = LEAK_KEYS.filter((k) => k in b);
  if (bad.length) leaks.push(b.id + ": " + bad.join("+"));
}
/* The no-leak guard keeps its positive half — it must never pass by having
   scanned nothing — except on the one day there is nothing to scan. */
t("the catalog carries no grids and no answers",
  leaks.length === 0 && (releasedCount > 0 || catalogMayBeEmpty),
  leaks.length ? leaks.slice(0, 5).join(", ")
               : releasedCount + " entries scanned");

/* ---- the unscheduled tripwire (D1; HTTP cannot see the schedule) --------- */
/* released() treats a board with no schedule row as released — "an unscheduled
   board has no date to protect", functions/_lib/wsdata.js. Deliberate, and
   harmless only while every board is scheduled. HTTP cannot check it: an
   unscheduled board and a released one are byte-identical over the wire, which
   is why this one question goes to D1. Never silently skipped — if wrangler is
   not there, the run says so rather than passing. */
let unscheduled = null;
try {
  const out = execSync(
    "npx wrangler d1 execute crosswordxi --remote --json --command " +
    "\"SELECT COUNT(*) AS n FROM ws_puzzles p WHERE NOT EXISTS " +
    "(SELECT 1 FROM ws_schedule s WHERE s.puzzle_id = p.id)\"",
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 180000 });
  const m = out.match(/"n":\s*(\d+)/);
  if (m) unscheduled = Number(m[1]);
} catch { /* wrangler absent, unauthenticated, or offline */ }
if (unscheduled === null) {
  w("every board is scheduled, so nothing rides the unscheduled path",
    "D1 unreachable — wrangler absent or not logged in");
} else {
  t("every board is scheduled, so nothing rides the unscheduled path",
    unscheduled === 0, unscheduled + " board(s) with no schedule row");
}

/* An id the schedule has not released yet. The catalog lists what IS released,
   so any XIWS id not in it and within the bank's range is a sealed board —
   asking for it must 404 with nothing said. */
const releasedIds = new Set(c && c.boards ? c.boards.map((p) => p.id) : []);
let sealedId = null;
for (let n = 374; n >= 1; n--) {
  const id = "XIWS-" + String(n).padStart(4, "0");
  if (!releasedIds.has(id)) { sealedId = id; break; }
}
if (sealedId) {
  const sealed = await get("/api/wordsearch/puzzle?id=" + sealedId);
  t("an unreleased board is refused", sealed.status === 404, sealedId + " -> " + sealed.status);
  t("and the refusal is not cacheable",
    /no-store/.test(sealed.headers.get("cache-control") || ""),
    "a cached refusal would outlive its release date");
  const sealedBody = await sealed.text();
  t("and it names nothing", sealedBody.indexOf("theme") === -1 && sealedBody.indexOf("grid") === -1);
} else {
  console.log("      every board is released — the sealed-board checks have nothing to refuse");
}

/* ---- the answers pages -------------------------------------------------- */
const ansIndex = await get("/football/wordsearch/answers/");
const ansText = ansIndex.status === 200 ? await ansIndex.text() : "";
t("the answers index is served", ansIndex.status === 200, "HTTP " + ansIndex.status);
const listed = [...new Set([...ansText.matchAll(/\/football\/wordsearch\/answers\/(XIWS-\d{4})/g)]
  .map((m) => m[1]))];
const firstAnswered = listed[0];
/* OR SAYS THERE ARE NONE YET. This required at least one published board,
   which held while the word search had months of boards behind it. Its launch
   moved to 18 September 2026 with the rest of the family and the seal is
   ANSWERS_AFTER_DAYS, so for the first week no board can be both past its
   launch and old enough to publish — and the index correctly lists nothing.
   The check failed for the seal working, which is the one rule on this page
   that must never stop working. Both states are named, and exactly one of them
   may hold, so a blank or broken index satisfies neither. */
const ansSaysNew = /No board is that old yet|no published boards|not yet/i.test(ansText);
t("it lists published boards", !!firstAnswered !== ansSaysNew,
  firstAnswered || (ansSaysNew ? "nothing past the seal yet, and the index says so"
                               : "no boards listed and no explanation given"));
/* THE COUNT IS THE CHECK, and it is derived rather than pinned. A board can
   only be published once it has RUN, so the index can never hold more boards
   than the game has had days: (today - launch + 1) is the ceiling, and it is
   generous because a repeat costs a day without adding a board. On 6 September
   2026 this index listed 233 boards against a ceiling of 11 — the whole
   two-year schedule, pre-filled from 1 January 2026, read as boards long past
   when every one of them is a daily still to come. It is the only place the
   SQL itself is exercised: the offline suite stubs D1, so a bound dropped from
   the query would pass there and fail here. */
{
  const launch = firstBoardDay("wordsearch");
  const ceiling = Math.floor(
    (Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z") -
     Date.parse(launch + "T00:00:00Z")) / 86400000) + 1;
  t("and never more of them than the game has had days",
    listed.length <= ceiling,
    `${listed.length} listed, ${ceiling} days since ${launch}`);
}
if (firstAnswered) {
  /* The canonical form, for the reason beside answersUrl. This block is skipped
     while nothing is published, so the same fault here would have surfaced on
     the day the first answers page appeared rather than today -- found only
     because the sealed block below shares it. */
  const one = await get(answersUrl(firstAnswered));
  t("a published board's answers are served", one.status === 200,
    firstAnswered + " -> " + one.status);
  t("and cacheable — a published answer never changes",
    /max-age/.test(one.headers.get("cache-control") || ""));
}
/* Today's board must be sealed: it was first scheduled at most today. */
if (d && d.puzzle) {
  /* THE REDIRECT ITSELF, ASSERTED RATHER THAN WORKED AROUND. This check went
     red when the case-fold 301 shipped, and the cheap repair would have been to
     request the lower-case URL and move on -- which is exactly how a guard
     quietly stops covering what it was written for. Pinning the redirect makes
     the site's case-insensitivity tested behaviour, so a change that drops it,
     or points it somewhere else, fails here. */
  const upper = await get("/football/wordsearch/answers/" + d.puzzle.id);
  t("an upper-case board id is redirected to the canonical lower-case one",
    upper.status === 301, d.puzzle.id + " -> " + upper.status);
  t("and the redirect names that exact board, not merely a lower-case path",
    (upper.headers.get("location") || "").endsWith(answersUrl(d.puzzle.id)),
    upper.headers.get("location") || "(no Location)");

  const todays = await get(answersUrl(d.puzzle.id));
  t("today's board's answers are refused", todays.status === 404,
    answersUrl(d.puzzle.id) + " -> " + todays.status);
  t("and the refusal is not cacheable",
    /no-store/.test(todays.headers.get("cache-control") || ""));
  const refText = await todays.text();
  t("and it carries no theme and no names",
    refText.indexOf(d.puzzle.theme) === -1 &&
    d.puzzle.answers.every((a) => refText.indexOf(a.display) === -1));
}

/* ---- free play is free ------------------------------------------------- */
/* THE MIRROR OF THE SEAL, and the offline suite cannot see it either: the
   gate asks how far back a board was the daily, ws_schedule holds two years
   of inventory from 1 January 2026, and so a catalogue board that has never
   run once read as 122 days old. On 6 September 2026, 238 of the 374 boards
   in free play answered a signed-out player with "That board is more than 7
   days old. Sign in to play the full archive." The suite stubs D1 and hands
   the gate a date directly, so it can only prove the arithmetic; this is
   where the QUERY is proved.

   ASKED OF THE REFUSAL, since 21 December 2026. It was derived from the
   answers index -- a board that ran long enough ago to be walled was always
   published there -- and that stopped being true when the index began again at
   No. 1 on 18 December: 87 boards that HAD run were refused, correctly, and
   this failed for it. The refusal says how old it thinks the board is, so it
   is held to that: older than the free window, and no older than the game. A
   board that never ran reads as older than the launch, which is the fault. */
{
  const cat = await get("/api/wordsearch/catalog");
  const body = cat.status === 200 ? await cat.json() : null;
  const ids = ((body && body.boards) || []).map((b) => b.id);
  const candidates = ids.filter((id) => !(d && d.puzzle && id === d.puzzle.id));
  t("the free-play catalogue is served",
    ids.length > 0 || catalogMayBeEmpty,
    ids.length + " boards" + (ids.length === 0 ? " — day one" : ""));
  if (candidates.length) {
    const age = Math.floor((Date.parse(todayIs + "T00:00:00Z") - Date.parse(LAUNCH_DAY + "T00:00:00Z")) / 86400000);
    let opened = 0, walled = 0;
    const wrong = [];
    for (let i = 0; i < candidates.length; i += 8) {
      await Promise.all(candidates.slice(i, i + 8).map(async (id) => {
        const r = await get("/api/wordsearch/puzzle?id=" + id);
        if (r.status === 200) { opened++; return; }
        const no = r.status === 401 ? await r.json() : {};
        if (no.needsAccount && no.daysBack > no.freeDays && no.daysBack <= age) walled++;
        else wrong.push(id + " -> " + r.status + " daysBack " + no.daysBack);
      }));
    }
    t("every catalogue board opens without an account, or ran before the free window and since the launch",
      wrong.length === 0,
      wrong.length ? wrong.slice(0, 6).join(", ") : opened + " open, " + walled + " ask for an account");
    t("and some of them do open", opened > 0, opened + " of " + candidates.length);
  } else {
    /* Nothing to open is a failure once boards exist, and simply the truth on
       the launch day, when none has run. */
    t("there is a catalogue board to try", catalogMayBeEmpty,
      ids.length
        ? "every board is published or today's"
        : "day one: no board has run, so free play is empty by design");
  }
}

/* ---- the themes pages --------------------------------------------------- */
/* The same shape as the crossword's clubs: an index, a page per category, and
   a board address that is a door into the game. Rendered from the catalog, so
   they can name nothing the catalog does not. */
const themesIndex = await get("/football/wordsearch/themes/");
const themesText = themesIndex.status === 200 ? await themesIndex.text() : "";
t("the themes index is served", themesIndex.status === 200, "HTTP " + themesIndex.status);
/* LISTED OR UNLISTED, ASKED OF PRODUCTION (tools/live_listing.mjs). What this
   file used to assert as a fact -- the hub links it, the sitemap lists it --
   is one of two states since 26 Nov 2026, and is asserted for whichever the
   game is in. The checks that follow it run only while the game is listed. */
console.log("\nListed or unlisted, as production serves it");
const LISTING = await liveListing(t, "wordsearch");
t(LISTING.listed ? "and it is indexable" : "and, the game being unlisted, it is sent noindex like every page under it",
  themesIndex.status === 200 && (LISTING.listed
    ? !/noindex/.test(themesText) && !themesIndex.headers.get("x-robots-tag")
    : /noindex/.test(themesIndex.headers.get("x-robots-tag") || "")));
const firstGroup = (themesText.match(/href="\/football\/wordsearch\/theme\/([a-z0-9-]+)\/"/) || [])[1];
/* The themes pages are rendered FROM the catalogue, so on the launch day there
   is no category to link — the same emptiness as free play, one page further
   on. The index must still be served and indexable, which is asserted above
   and is the half that would catch a broken page; only the link is excused,
   and only today. */
t("it links a category page", !!firstGroup || catalogMayBeEmpty,
  firstGroup || "day one: no board has run, so there is no category yet");
if (firstGroup) {
  const groupPage = await get("/football/wordsearch/theme/" + firstGroup + "/");
  const groupText = groupPage.status === 200 ? await groupPage.text() : "";
  t("a category page is served", groupPage.status === 200, "HTTP " + groupPage.status);
  const chips = (groupText.match(/class="no" href="\/football\/wordsearch\/theme\/[a-z0-9-]+\/\d+"/g) || []).length;
  t("every board on it is a numbered target", chips > 0, chips + " boards");
  const door = await get("/football/wordsearch/theme/" + firstGroup + "/1");
  const loc = door.headers.get("location") || "";
  t("a board address is a door into the game, with the board named",
    door.status === 302 && /^https:\/\/www\.thexigames\.com\/football\/wordsearch\/\?b=XIWS-\d{4}$/.test(loc),
    door.status + " -> " + loc);
  const doorId = (loc.match(/b=(XIWS-\d{4})/) || [])[1];
  t("and the board behind the door is a released one", !!doorId && releasedIds.has(doorId), doorId);
  const beyond = await get("/football/wordsearch/theme/" + firstGroup + "/99999");
  t("a board that is not there is refused, not cacheable, not indexed",
    beyond.status === 404 && /no-store/.test(beyond.headers.get("cache-control") || "") &&
    beyond.headers.get("x-robots-tag") === "noindex", "HTTP " + beyond.status);
}
if (d && d.puzzle) {
  t("the themes index names no answer from today's board",
    d.puzzle.answers.every((a) => themesText.indexOf(a.display) === -1) &&
    themesText.indexOf(d.puzzle.bonus.display) === -1);
}

/* ---- the archive: previous days, and nothing after them ----------------- */
const arch = await get("/api/wordsearch/archive");
const a = arch.status === 200 ? await arch.json() : null;
t("the archive endpoint answers", arch.status === 200 && !!a && Array.isArray(a.days), "HTTP " + arch.status);
t("it is not cacheable, because midnight moves it", /no-store/.test(arch.headers.get("cache-control") || ""));
if (a) {
  /* THE CLAIM IS THE BOUND, NOT THE COUNT. This demanded at least one day AND
     that every day be before today. The bound is what this exists for — the
     word search once advertised 238 boards it had never run — but the count
     stopped being available on 18 September 2026, when the game reset to day 1
     and the archive, which stops at yesterday, correctly held nothing.
     So the bound is asserted unconditionally and the emptiness is allowed only
     while the game has had no completed day. A silently empty archive on any
     later day still fails. */
  t("it stops at yesterday: every day is before the server's today",
    a.days.every((e) => e.day < a.today) &&
    (a.days.length > 0 || a.today <= LAUNCH_DAY),
    a.days.length + " days, today " + a.today +
      (a.days.length ? "" : " — nothing has run yet, which is right on day one"));
  t("newest first", a.days.every((e, i) => i === 0 || a.days[i - 1].day >= e.day));
  t("it carries identity only — no grid, no names, no bonus",
    a.days.every((e) => e.id && e.theme && !e.grid && !e.answers && !e.bonus));
  t("and every day's board is a released one", a.days.every((e) => releasedIds.has(e.id)));
}

/* ---- HEAD --------------------------------------------------------------- */
for (const p of ["/api/wordsearch/daily", "/football/wordsearch/answers/", "/football/wordsearch/themes/"]) {
  const r = await get(p, { method: "HEAD" });
  t(`HEAD ${p} answers like its GET`, r.status === 200, "HTTP " + r.status);
}

/* ---- the schema, asked through the endpoints ---------------------------- */
/* Migration 002 hid because nothing compared the migrations folder against
   the live database. live_check speaks HTTP, not wrangler, so the probe is
   indirect but sharp: an endpoint whose SELECT names a missing column throws,
   and its error status is distinguishable from its refusal status. A signed-
   out results call must be a 401 — a 500 means the query itself is broken,
   which is precisely what "no such column: pauses" looked like. */
for (const [path, wants] of [["/api/account/results?game=wordsearch", 401],
                             ["/api/account/results", 401]]) {
  const r = await get(path);
  t(`${path} refuses cleanly rather than erroring`, r.status === wants,
    `HTTP ${r.status}${r.status === 500 ? " — the query is broken, check the schema" : ""}`);
}

/* ---- the permalink: one URL, one puzzle, forever ---------------------- */
/* The whole contract a linking bot depends on, checked against production:
   /football/wordsearch/daily lands on a dated address, that address serves the game, and a
   board that does not exist yet is not a page. Here rather than only in the
   offline suite because the route is a Function, and the offline suite runs
   in node, which has no Workers runtime to run one in. */
{
  /* /daily IS today, at the address that was asked for: a player who came
     from the site's own button must not be handed a board number, which is
     the archive's way of pointing at a board. The permanent address is named
     in the Link header instead. */
  const hop = await fetch(BASE + "/football/wordsearch/daily", { redirect: "manual" });
  const link = hop.headers.get("link") || "";
  const key = (link.match(/\/football\/wordsearch\/daily\/([^>]+)>/) || [])[1] || "";
  t("/football/wordsearch/daily serves today, with no number in the address",
    hop.status === 200, String(hop.status));
  t("and names today's permanent address in a Link header", !!key, link);
  t("and never lets that answer be cached",
    (hop.headers.get("cache-control") || "").includes("no-store"));

  const page = await fetch(BASE + "/football/wordsearch/daily/" + key, { redirect: "manual" });
  const html = page.status === 200 ? await page.text() : "";
  t("the permalink serves the game itself",
    page.status === 200 && html.includes("js/game.js"), String(page.status));
  /* Every asset on the page is relative and the page is served one level
     deeper than it lives. Without this the board is a blank screen. */
  t("with a base, so its relative assets still resolve",
    html.includes('<base href="/football/wordsearch/">'));
  t("naming the board in its title and its canonical",
    /<title>[^<]+ \u00b7 /.test(html) && html.includes("/football/wordsearch/daily/" + key + '"'));
  t("and offered to a crawler with a line of its own",
    !/noindex/.test(html) && /name="description" content="[^"]*\d{4}"?/.test(html));

  const future = await fetch(BASE + "/football/wordsearch/daily/2099-01-01", { redirect: "manual" });
  t("a board that does not exist yet is not a page", future.status === 404, String(future.status));
}

/* THE FLOOR AND THE END MARKER GO LAST, and until 5 Sep 2026 they did not.
   Both sat two thirds of the way down this file, with forty more assertions
   after them — so the floor counted a partial run and could never see the
   whole thing, and `reachedEnd` was set before the last block, which left
   everything after it outside the completion guard as well. A crash in the
   permalink checks would have been reported as a clean finish.
   Both nets are meant to catch a run that stops early. Armed early, they
   catch nothing that happens late. */
/* The floor, for a block that goes quiet without crashing. */
const ran = pass + fail + warn;
/* THE FLOOR BEFORE THE GAME HAS A HISTORY.
   58 is the honest floor for a running game and stays the floor. It cannot be
   met in the first week of a fresh calendar, and not because anything is
   quiet: whole blocks here need a board that has ALREADY RUN — a published
   answers page to open, a sealed board to be refused, a released board to try
   from free play — and until one exists those branches have nothing to refuse.
   On 18 September 2026 the run made 55 against a floor of 58 and refused a
   correct production, which blocked post_deploy for all ten games.
   SO THE FLOOR MOVES WITH WHAT EXISTS, NOT WITH THE DATE. It is keyed on
   whether any board has passed the answers seal — `listed` is the published
   index this file already read — rather than on "is it launch day", which
   would go wrong on day two and every day until the seal opens. The moment
   the first board publishes, the full floor applies again by itself. The gap
   below the real count is the same either way: 58 against a run of 60, 53
   against a run of 55. */
const FLOOR = listed.length ? MIN_ASSERTIONS : MIN_ASSERTIONS - 5;
if (ran < FLOOR) {
  fail++;
  console.log(`FAIL  the run is short — ${ran} assertion(s) ran, floor is ${FLOOR}` +
    (listed.length ? "" : " (no board has published yet, so the floor is reduced)"));
}
reachedEnd = true;

console.log(`\n${pass} passed, ${fail} failed${warn ? `, ${warn} unknown` : ""}`);
process.exit(fail ? 1 : 0);
