/* friends/whoami/live_check.mjs — Who Am I XI: Friends, proved against
 * production.
 *
 *   node friends/whoami/live_check.mjs [--expect v001a]
 *
 * THE GATE READS THE TREE AND CANNOT ANSWER ANY OF THIS. Football's gate once
 * passed 38 of 38 on a tree whose daily endpoint answered 500 in production for
 * hours, because the fault was a re-export that binds at import time — and
 * nothing in the repo imports a Cloudflare Function. What a deploy actually did
 * is only knowable from outside it.
 *
 * AND THIS GAME HAS A SECOND REASON. Its tables did not exist when its server
 * was first deployed: /api/whoami/whoami_fr/daily answered
 * "no such table: fr_wa_board" in production while every suite and every gate
 * was green, because a stubbed database cannot prove a query. Migration 044,
 * the deck and the calendar are three separate things applied by hand, and
 * whether all three landed is a question only production can answer.
 *
 * WHAT THIS EXISTS TO CATCH, in order of how badly it would hurt:
 *
 *   1. a card's NAME in a payload nobody paid for. Three doors a day and one
 *      is spent per person, so the other two stay live for everybody else.
 *   2. a clue beyond the rung bought — the deck's whole tension is how few you
 *      need, and a second clue given away is the game played for you.
 *   3. an episode citation mid-round, which is a clue nobody paid for.
 *   4. a board from the future, which is the same leak with a date on it.
 *   5. the game NOT being found. It launched UNLISTED and this file held it
 *      to that; it went PUBLIC on 27 Sep 2026 by the owner's ruling ("yes go
 *      public with friends"), so a noindex, a missing sitemap entry or a team
 *      sheet without it is now the fault.
 *   6. the endpoint simply being down, which is what happened to football's.
 *
 * MIN_ASSERTIONS is the second net under the completion marker: the marker
 * catches a crash, the floor catches a block that goes quiet without crashing.
 * It is set BELOW the real count on purpose, by the number that can legitimately
 * skip — the board block skips every assertion on a day past the end of the
 * calendar. How many days that is, the calendar generator prints when it
 * deals; it is not written here, because it changed twice in two days.
 */
import { liveListing } from "../../tools/live_listing.mjs";
import { gamePath } from "../../functions/_lib/permalink.js";

const BASE = "https://www.thexigames.com";
/* THE ADDRESS IS ASKED FOR, NOT WRITTEN. The theme move rewrote a hundred
   literal paths across ninety files and every one was a place the theme could
   later be wrong; a live_check with the path baked in would keep passing
   against the OLD address after a move, which is the worst way for this
   particular file to be wrong. The game's own gate refuses a hand-written one,
   and it caught this file doing it. */
const GAME = "whoami_fr";
const PATH = gamePath(GAME);
/* MEASURED, NOT GUESSED. A complete run asserts 21; the board block is 7 of
   them and skips legitimately on a day past the end of the calendar, which
   the calendar reaches when it runs out. 21 - 7 = 14. Set to the exact count it
   would flap the first time the deck runs out; left alone for five releases it
   stops being able to refuse anything, so it is REVIEWED when assertions are
   added rather than raised by reflex. */
/* 14 UNTIL 26 NOV 2026. tools/live_listing.mjs adds FIVE assertions to every run
   (a precondition and four for whichever state the game is in), and they count
   toward the same total -- so an unmoved floor would have let five assertions
   of this file's own go quiet behind them. Raised by five, less the 1 of its own that
   run only while the game is listed. */
const MIN_ASSERTIONS = 18;

/* PAUSED BY THE OWNER, WHO SAID SO: "Pause it", 21 December 2026, of the game's
   boards ending on this day. While it lasts, no board today is right, and it is
   asserted as strictly as a board is. It excuses ONLY this ending: a calendar
   that stops on any other day still fails, and the day a board is served again
   the ordinary checks run with no edit here. */
const PAUSED_AFTER = "2026-12-23";

const expectAt = process.argv.indexOf("--expect");
const EXPECT = expectAt > -1 ? process.argv[expectAt + 1] : null;

let pass = 0, fail = 0, ran = 0;
const t = (n, ok, d) => {
  ran++; ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`);
};

const get = async (path, opts = {}) => {
  const r = await fetch(BASE + path, {
    headers: { "X-XI-Games": "1" }, cache: "no-store", ...opts,
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* a page, not an endpoint */ }
  return { status: r.status, headers: r.headers, text, json };
};

console.log("Who Am I XI: Friends — live\n");

/* ---- the page ---- */
const page = await get(PATH);
t("the page answers", page.status === 200, String(page.status));
if (EXPECT) {
  t("the build tag is what was expected",
    new RegExp(`js/game\\.js\\?v=${EXPECT}\\b`).test(page.text), EXPECT);
}
const tags = [...page.text.matchAll(/(?:href|src)="(?:css|js)\/[^"?]+\?v=([^"]+)"/g)]
  .map((m) => m[1]);
t("every one of this game's assets carries the same tag",
  tags.length > 0 && new Set(tags).size === 1, tags.join(" "));

/* PUBLIC, PROVED FROM OUTSIDE (since 27 Sep 2026). The gate can only say the
   tree advertises it; this says the SERVED site does.
   ASKED ONLY OF A PAGE THAT ANSWERED, and paired with the canonical. The
   unlisted version of this check once PASSED on a 404 because the 404 page is
   noindexed too; the public version would pass on any page with no noindex,
   so it also demands this page's own canonical. */
/* LISTED OR UNLISTED, ASKED OF PRODUCTION (tools/live_listing.mjs). What this
   file used to assert as a fact -- the hub links it, the sitemap lists it --
   is one of two states since 26 Nov 2026, and is asserted for whichever the
   game is in. The checks that follow it run only while the game is listed. */
console.log("\nListed or unlisted, as production serves it");
const LISTING = await liveListing(t, "whoami_fr");
if (page.status === 200) {
  t(LISTING.listed ? "the served page is indexable, and is this game's page"
                   : "the served page says noindex while unlisted, and is this game's page",
    /<meta[^>]+name="robots"[^>]+noindex/i.test(page.text) !== LISTING.listed
      && page.text.includes('<link rel="canonical" href="' + BASE + PATH + '">'));
} else {
  console.log("  --  indexing NOT checked: the page did not answer 200, so there " +
              "is no page of ours to check. This is not a pass.");
}

const sitemap = await get("/sitemap.xml");
t("the sitemap answers", sitemap.status === 200, String(sitemap.status));
if (LISTING.listed) t("and it advertises this game's front page and archive",
  sitemap.text.includes(BASE + PATH + "<") && sitemap.text.includes(BASE + PATH + "archive/<"));

/* THE SHIPPED CHROME, AS THE BROWSER RECEIVES IT. Not the file in the tree —
   this is the one place that can prove what is actually being downloaded by
   every page on the site, comments and all, and an href or a name in it is the
   site stating that this game exists. */
/* AT THE ADDRESS THE PAGE ASKS FOR, ?v= and all. Until 27 Sep 2026 this
   fetched /shared/xi-chrome.js with no version, and the CDN had held that URL
   for five days (Age 455707, immutable): the check was reading bytes no page
   downloads, and it passed on a chrome that had since changed. A check of the
   shipped file has to fetch the URL that ships. */
const CHROME = "/shared/xi-chrome.js?v=";
const at = page.text.indexOf(CHROME);
const chromeSrc = at > -1 ? page.text.slice(at, page.text.indexOf('"', at)) : "";
const chrome = chromeSrc ? await get(chromeSrc) : { status: 0, text: "" };
t("the shared chrome is served, at the version the page loads",
  chrome.status === 200 && chromeSrc.length > CHROME.length, chromeSrc || "the page loads no versioned chrome");
t(LISTING.listed ? "and it names this game and links to it, on the Friends team sheet"
                 : "and, unlisted, its bytes carry neither this game's name slot nor its address",
  chrome.text.length > 1000 && (chrome.text.indexOf('href: "' + PATH + '"') > -1 &&
  chrome.text.indexOf('name: "Who Am I XI: Friends"') > -1) === LISTING.listed &&
  (LISTING.listed || chrome.text.indexOf(PATH) === -1));

/* ---- the board ---- */
const daily = await get("/api/whoami/whoami_fr/daily");
const archived = daily.status === 404 ? await get("/api/whoami/whoami_fr/archive") : null;
const paused = !!(archived && archived.json && archived.json.lastDay === PAUSED_AFTER && archived.json.today > PAUSED_AFTER);
t(paused ? "the game is paused, and the daily says there is no board rather than failing"
         : "the daily answers 200 rather than a 500",
  paused ? /no board published/.test(daily.text) : daily.status === 200,
  daily.status === 200 ? "" : daily.text.slice(0, 160));
if (paused) {
  const past = (archived.json.boards || []).map((b) => b.day);
  t("and its past boards are still listed, none later than the last",
    past.length > 0 && past[0] === PAUSED_AFTER && past.every((d) => d <= PAUSED_AFTER),
    past.length + " board(s), last " + past[0]);
  const old = await get("/api/whoami/whoami_fr/daily?date=" + PAUSED_AFTER);
  t("and the last one can still be played", old.status === 200 && !!old.json && !!old.json.board &&
    old.json.board.doors.length === 5, String(old.status));
}

/* THE THREE APPLIED-BY-HAND THINGS, TOLD APART. A 500 naming a table is a
   migration that never ran; a 404 is tables with no rows in them. They need
   different fixes, so they are reported differently rather than both reading
   as "the daily is broken". */
if (daily.status === 500 && /no such table/i.test(daily.text)) {
  console.log("      ^ migration 044 has not been applied to production");
}
if (daily.status === 404 && !paused) {
  console.log("      ^ the tables exist but today has no board: the deck or the " +
              "calendar has not been imported, or the calendar has run out");
}

if (daily.json && daily.json.board) {
  const b = daily.json.board;
  const flat = JSON.stringify(b);

  /* FIVE CARDS A DAY, played in order (the owner's ruling of 28 Sep 2026). */
  t("the board deals five cards, not football's eleven",
    Array.isArray(b.doors) && b.doors.length === 5,
    b.doors ? String(b.doors.length) : "no doors");

  /* WHAT A DOOR MAY SAY: a slot, a section and a deck. Checked by walking the
     KEYS rather than looking for forbidden names, because a field added to the
     projection is the way this leaks and a blocklist cannot see a new one. */
  const keys = [...new Set((b.doors || []).flatMap((d) => Object.keys(d)))].sort();
  t("and a door carries only its slot, its section and its deck",
    JSON.stringify(keys) === JSON.stringify(["deck", "section", "slot"]),
    keys.join(", "));

  t("no card id and no round letter travels with the board",
    !/card_id|round_letter/.test(flat));

  /* NOT A CLUE, NOT AN EPISODE. The board is the choice of doors; every
     sentence costs something, and a citation is a clue nobody paid for. */
  t("and no clue text and no episode is in it",
    !/"text"/.test(flat) && !/\bS\d+E\d+\b/.test(flat));

  t("the scoring rule travels with the board, so the page draws the real prices",
    !!daily.json.scoring && Array.isArray(daily.json.scoring.ladder) &&
    daily.json.scoring.ladder.length === 3,
    "three rungs");
  /* THE DAY OUT OF 100: five cards worth 18 and the all-five bonus of 10;
     a wrong name costs 1 and three of them fill the ring. */
  const sc = daily.json.scoring || {};
  t("and it carries NO curve, because this deck has no clock: the day is out of 100",
    !sc.curve && sc.max === 100 && sc.cardMax === 18 && sc.bonus === 10 && sc.ring === 3 && sc.wrongCost === 1,
    JSON.stringify({ max: sc.max, cardMax: sc.cardMax, bonus: sc.bonus, ring: sc.ring, wrongCost: sc.wrongCost }));

  t("the day is today's and not the future",
    !daily.json.day || daily.json.day <= new Date().toISOString().slice(0, 10),
    daily.json.day);
}

/* AN UNKNOWN GAME IS REFUSED RATHER THAN DEFAULTED TO FOOTBALL'S, proved in
   production because this is the one that would be silent: every response
   would be well-formed, just about the wrong deck. */
const bogus = await get("/api/whoami/nope/daily");
t("an unknown game is refused at the namespaced address", bogus.status === 404,
  String(bogus.status));

/* AND FOOTBALL'S OWN ADDRESS STILL SERVES FOOTBALL. The whole namespacing
   move is only safe if the legacy address never moved; every live football
   client is calling it. */
const legacy = await get("/api/whoami/daily");
t("football's legacy daily still answers", legacy.status === 200, String(legacy.status));
t("and it is football's board, with eleven doors",
  !!legacy.json && !!legacy.json.board && Array.isArray(legacy.json.board.doors) &&
  legacy.json.board.doors.length === 11,
  legacy.json && legacy.json.board && legacy.json.board.doors
    ? String(legacy.json.board.doors.length) : "no doors");

/* ---- HEAD, which is production proof of functions/_middleware.js ---- */
const head = await get("/api/whoami/whoami_fr/daily", { method: "HEAD" });
t("HEAD on the daily answers the same status with no body",
  head.status === daily.status && head.text === "", String(head.status));
t("and /api/* carries X-Robots-Tag: noindex",
  /noindex/.test(daily.headers.get("x-robots-tag") || ""),
  daily.headers.get("x-robots-tag") || "absent");

/* ---- the floor and the marker ---- */
t("this run reached the end without a block going quiet", ran >= MIN_ASSERTIONS,
  `${ran} assertion(s), floor ${MIN_ASSERTIONS}`);

console.log(`\n${pass} passed, ${fail} failed  (live check complete)`);
process.exit(fail ? 1 : 0);
