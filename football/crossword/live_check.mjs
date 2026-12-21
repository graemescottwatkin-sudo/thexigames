/* What the live site is actually doing.
 *
 * The gap this fills: every suite in this repo runs against the working tree.
 * They tell you the code is right; they cannot tell you the deploy landed, the
 * migration took, or that the build being served is the one you pushed. Three
 * things this week were only findable on production — v148 shipping while v126
 * was still live, migration 017 being unapplied, and the browser storing its
 * own clock beside the server's score.
 *
 * Reads only. It never posts a score, never starts a play, never signs in.
 * Safe to run against production at any time.
 *
 *   node live_check.mjs
 *   node live_check.mjs --expect v150
 *
 * Anything it cannot see from outside is listed at the end rather than passed
 * over in silence — a check that quietly skips is worse than no check.
 */
import { shownNo } from "../../functions/_lib/daily.js";
import { liveListing } from "../../tools/live_listing.mjs";
import fs from "node:fs";
import path from "node:path";
import { gamePath, themeOf, themeHubPath } from "../../functions/_lib/permalink.js";
import { LAUNCHED, GAMES, isListed } from "../../functions/_lib/games.js";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HUB = "https://www.thexigames.com";
/* The game, from the one place that says where a game lives. It was the
   literal "/crossword" and it kept passing: that path 301s to the new one
   and fetch follows redirects, so a stale address checked the right file
   through a hop and said nothing about being stale. */
const SITE = HUB + gamePath("crossword").replace(/\/$/, "");
const OLD = "https://crossword.thexigames.com";
const want = (() => {
  const i = process.argv.indexOf("--expect");
  return i > -1 ? process.argv[i + 1] : null;
})();

let pass = 0, fail = 0, warn = 0;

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
/* FORTY-EIGHT run with --expect, forty-seven without — the tag assertion is
   the one that legitimately skips, so forty-seven is the honest floor.
   Reviewed on 5 Sep, when the floor was moved to the end of the file and could
   see the whole run for the first time: it sat at 37 against a run of 48, and
   before the move it was measuring a partial run anyway. */
/* Raised from 47 on 6 Sep 2026, with five assertions added for the archive
   page. Reviewed rather than bumped by reflex: the run makes 53 and three of
   them are inside the "is today's board sealed" branch, which legitimately
   skips when /api/daily cannot be read — so 49 leaves the skip room and one
   spare, and no more. */
/* 53 UNTIL 26 NOV 2026. tools/live_listing.mjs adds FIVE assertions to every run
   (a precondition and four for whichever state the game is in), and they count
   toward the same total -- so an unmoved floor would have let five assertions
   of this file's own go quiet behind them. Raised by five. */
const MIN_ASSERTIONS = 58;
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
const t = (n, ok, d) => { ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };
const w = (n, d) => { warn++; console.log(`  ??  ${n}${d ? "  — " + d : ""}`); };

/* Source fetched for assertions is comment-stripped first.
   Three checks in this codebase have now matched the comment explaining why
   something was removed and reported the explanation as the thing. Comments
   here are long and quote the code they replaced, so any check reading shipped
   source has to read code. Trailing // is left alone: stripping it truncates
   any line holding a URL, which is the worse failure. */
const codeOnly = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");

/* SITE is the game; the API is at the repository root, because functions/ is.
   Asking SITE + "/api/daily" gave /football/crossword/api/daily and a 404 — the check
   was wrong, not the site. Anything starting /api/ goes to the root. */
const get = async (path) => {
  const base = path.startsWith("/api/") ? HUB : SITE;
  const res = await fetch(base + path, { headers: { "accept": "*/*" } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html */ }
  return { res, text, json };
};

console.log(`\n${SITE}\n`);

/* ---- the old address still reaches the game ----
   Checked first, because it is the one thing here that can be silently wrong.
   The original test for this asked a person to confirm the query string was
   still in the address bar after the redirect — which is true when the
   redirect works AND true when nothing happens at all, so it could not tell
   success from total failure. It reported a pass while crossword.thexigames.com
   was serving the hub and every shared link was dead.

   This follows the redirect and reads where it actually landed. A shared
   result is /?token= and a challenge invite is /?c=, so the query surviving is
   the whole point rather than a detail. */
{
  const url = OLD + "/?token=practice:2";
  const res = await fetch(url, { redirect: "follow" });
  const landed = res.url;
  /* WHERE IT LANDS, not which hop it takes. The zone's Redirect Rule still
     points the old subdomain at /crossword, which now 301s on to the theme
     path — two hops, and correct at the end of them. Asserting the
     intermediate address would fail a chain that works, and asserting the
     first hop would pass a chain that stopped working halfway. */
  t("the old subdomain still reaches the game",
    landed.startsWith("https://www.thexigames.com" + gamePath("crossword")),
    landed);
  t("and a shared link keeps its token across the move",
    landed.includes("token=practice:2"),
    landed.includes("?") ? landed.slice(landed.indexOf("?")) : "query dropped");
}

/* ---- the apex redirects to www ---- */
{
  /* Verified live during the v153 review: thexigames.com answered 200 and
     served the whole site — two hostnames, identical content, the day
     indexing switched on. The _redirects apex rule died of the same
     paths-only limitation as the subdomain one. This asserts the zone
     Redirect Rule that replaces it. */
  const res = await fetch("https://thexigames.com/football/crossword/", { redirect: "manual" });
  const loc = res.headers.get("location") || "";
  t("the apex redirects to www rather than serving a second copy",
    res.status >= 301 && res.status <= 308 && loc.startsWith("https://www.thexigames.com"),
    res.status === 200 ? "HTTP 200 — apex is serving content directly" : `${res.status} -> ${loc}`);
}

/* ---- the hub ---- */
{
  /* THE FOOTBALL HUB AT ITS OWN ADDRESS: since 29 Sep 2026 the site root is the theme picker (the owner: "make the theme selector now"). */
  const hub = await fetch(HUB + themeHubPath("football"));
  const html = await hub.text();
  t("the hub is served", hub.ok, `HTTP ${hub.status}`);
  /* ONE SHIRT PER LISTED FOOTBALL GAME, and none for a game that is not out.
     This said "eleven shirts" and counted the dashed unlaunched one too; the hub
     redesign of 24 Sep 2026 removed that shirt by the owner's decision, and the
     number is now derived from games.js rather than written here, because a
     count in a check is a measurement that goes stale at the next launch. */
  const listed = GAMES.filter((g) => isListed(g) && themeOf(g) === "football").length;
  const shirts = (html.match(/class="shirt /g) || []).length;
  t("and it shows one shirt per listed football game",
    shirts === listed && listed >= 1, `${shirts} shirts, ${listed} listed`);
  t("and no shirt for a game that is not out", !/class="shirt soon/.test(html));
  /* The roster must not name unreleased games — two of them are built under
     names live competitors already hold. */
  /* Word Search left this list when shirt 2 went live — a released game's
     name on the hub is the point, not a leak. */
  /* QuickFire XI is BUILT but not launched — it stays on this list until it
     has a bank and a squad-list slot. Career Path is now Transfer XI, and
     Player Chain was missing here while the word search listed it: one set,
     both games. */
  /* Case-insensitively, and not counting the href of the route in. The old
     test was html.includes(n): exact case, and it would have counted the
     "/football/quickfire/" in the number-four card's link as the hub naming the game
     while missing "quickfire xi" written out in lower case. What a reader
     sees is still searched; where a link points is not. */
  /* COMMENTS ARE EXEMPT BY THE FAMILY'S OWN RULE — "an unreleased game is
     named NOWHERE in served markup (HTML comments exempt)" — and chrome_test
     has always stripped them. This did not, so the first comment written to
     explain WHY QuickFire sits where it does turned this red, on a hub that
     names it nowhere a reader or a crawler can see. Stripped first, then the
     hrefs: what a reader sees is searched, where a link points is not. */
  const hubClean = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\b(?:href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  /* THE LIST IS NO LONGER A LIST OF WHAT IS UNRELEASED. It was, and on
     15 September 2026 it called QuickFire a leak on a hub that was naming a
     game which had launched the day before — the pinned-literal fault exactly:
     a test asserting a hardcoded value enforces the drift instead of catching
     it, and this one would have gone on demanding a launched game be hidden
     until somebody edited it by hand.

     What it holds now is every name that has ever been kept off the hub, and
     LAUNCHED — the one place that records when a game went live — decides
     which of them still must be. A name drops off this check the day its game
     launches and not before, because that is the day LAUNCHED gains a date.

     Names with no game id (Missing XI, Transfer XI, Player Chain, Link XI,
     Odd One Out) are on the drawing board and have no entry to read, so they
     stay refused until they get one. */
  const NEVER_NAMED = ["QuickFire", "Missing XI", "Transfer XI",
                       "Player Chain", "Link XI", "Odd One Out"];
  const idOf = (n) => n.toLowerCase().replace(/[^a-z]/g, "");
  const stillHidden = NEVER_NAMED.filter((n) => !LAUNCHED[idOf(n)]);
  const leaked = stillHidden.filter((n) => new RegExp(n, "i").test(hubClean));
  t("and names no unreleased game", leaked.length === 0,
    leaked.length ? "leaked: " + leaked.join(", ")
                  : `${stillHidden.length} still to come, none named`);
  /* Every link the hub's own markup carries must resolve. The first hub
     shipped with /account, /how-to-play and /privacy in its chrome — all
     404 — and nothing noticed, because this script checked those pages under
     the game path and never clicked the front door's own links. */
  const hrefs = [...new Set([...html.matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1]))];
  let dead = [];
  for (const h of hrefs) {
    const r = await fetch(HUB + h, { redirect: "follow" });
    if (!r.ok) dead.push(`${h} -> ${r.status}`);
  }
  t("every link on the hub resolves", dead.length === 0,
    dead.length ? dead.join(", ") : `${hrefs.length} checked`);
}

/* ---- the answers pages hold the line ----
   The security property, checked against production: today's board must be
   refused with nothing cached, and the index must serve. The first released
   page appears on day nine; until then the index's empty state is the
   correct answer, not a fault. */
{
  const idx = await fetch(HUB + "/football/crossword/answers/");
  t("the answers index is served", idx.ok, `HTTP ${idx.status}`);
  const dailyRes = await fetch(HUB + "/api/daily", { headers: { accept: "application/json" } });
  const day = dailyRes.ok ? await dailyRes.json() : null;
  if (day && day.dailyNo) {
    const sealed = await fetch(HUB + "/football/crossword/answers/" + shownNo(day.dailyNo));
    t("today's answers are refused", sealed.status === 404, `HTTP ${sealed.status}`);
    t("and the refusal is not cacheable",
      /no-store/.test(sealed.headers.get("cache-control") || ""),
      "a cached refusal would outlive its release date");
    const sealedBody = await sealed.text();
    t("and the refusal names no clue", !/class="ans"/.test(sealedBody));
  }
}

/* ---- which build is being served ---- */
const home = await get("/");
const tag = (home.text.match(/id="buildTag">([^<]+)</) || [])[1];
t("the site responds", home.res.ok, `HTTP ${home.res.status}`);
t("a build tag is in the footer", !!tag, tag || "none found");
if (want) t(`the build is ${want}`, tag === want, `serving ${tag}`);
else console.log(`      serving ${tag} — pass --expect vNNN to assert it`);

/* Every asset must carry the same tag, or a browser holding a cached CSS or JS
   from the previous build will pair it with the new HTML. */
/* v001e: /v\d+/ stopped at the digits, so ?v=v001d captured "v001" and the
   comparison with the footer's "v001d" failed on every lettered build. The
   tag scheme grew a letter; this regex did not. Both sides now read the same
   shape. */
/* Two lifecycles on one page, deliberately. The GAME's assets carry the game's
   build tag and must match the footer; SHARED assets (../shared/xi-*) carry
   their own plain vN, because bumping every game's tag to redeploy a shared
   file would burn tags for nothing. The first draft of this check asserted
   every tag matched the footer, which failed the moment the shared chrome
   shipped — the same wrong assumption the gate's tag check had, fixed there
   and missed here. One assumption, two checks, found separately. */
const tagged = [...home.text.matchAll(/(?:src|href)="([^"]+)\?v=(v[0-9a-z]+)"/g)]
  .map((m) => ({ path: m[1], tag: m[2] }));
const own = tagged.filter((a) => !/shared\//.test(a.path));
const shared = tagged.filter((a) => /shared\//.test(a.path));
t("every asset URL carries a build tag", tagged.length > 0,
  `${tagged.length} tagged`);
t("the game's own assets all match the footer",
  own.length > 0 && own.every((a) => a.tag === tag),
  [...new Set(own.map((a) => a.tag))].join(", "));
t("shared assets carry their own plain vN lifecycle",
  shared.every((a) => /^v\d+$/.test(a.tag)),
  [...new Set(shared.map((a) => a.tag))].join(", ") || "none on this page");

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
    const r = await fetch(SITE + "/js/game.js?v=" + tag);
    const body = r.ok ? await r.text() : "";
    t("the deployed game.js is the file in this checkout",
      r.ok && sum(body) === sum(localJs),
      r.ok ? `live ${sum(body)} vs local ${sum(localJs)}` : `HTTP ${r.status}`);
  }
}

/* ---- HEAD, which every Function route 404d until v001q ---------------- */
/* Pages routes by method BEFORE middleware, so handlers exporting only
   onRequestGet never saw HEAD; it fell to the static handler and 404d — on
   every API route and every answers page, including the sitemap-listed index.
   The fix is a middleware self-fetch, and the self-fetch has one caveat that
   only production can prove: a same-zone subrequest. These assertions ARE that
   proof, run after every deploy. */
/* v001r: this block referenced a BASE that this file never defined, so it
   threw ReferenceError on the first HEAD and took the whole tail of the run
   with it — the middleware proof and 18 assertions after it. It was shipped
   without ever being run; node --check proves parsing, not execution. The
   base is HUB: both paths are hub-relative and SITE already ends /crossword. */
for (const p of ["/api/daily", "/football/crossword/answers/"]) {
  const r = await fetch(HUB + p, { method: "HEAD", redirect: "manual" });
  t(`HEAD ${p} answers like its GET`, r.status === 200, "HTTP " + r.status);
  const body = await r.text();
  t(`and carries no body`, body.length === 0, body.length + " bytes");
}
{
  const r = await fetch(HUB + "/api/daily", { method: "HEAD", redirect: "manual" });
  t("HEAD /api/daily carries the API noindex",
    (r.headers.get("x-robots-tag") || "").indexOf("noindex") > -1,
    "the _headers rule never reached a Function response before the middleware");
}

/* ---- CASE IS NOT PART OF THE ADDRESS ------------------------------------
   Paths are case-sensitive in the spec and Pages honours it, so
   /Football/Crossword/ 404d until 20 Sep 2026 while the lowercase form
   served. The middleware folds the PATH of a GET or HEAD and redirects.
   Proved on production rather than locally: this is middleware, and the
   HEAD block above exists because middleware behaved differently deployed
   than it did in a dev server. */
{
  const r = await fetch(HUB + "/Football/Crossword/", { redirect: "manual" });
  const to = r.headers.get("location") || "";
  t("a capitalised path redirects rather than 404ing",
    r.status === 301, "HTTP " + r.status);
  t("and it points at the lowercase form",
    to.endsWith("/football/crossword/"), to || "(no location)");
}
{
  /* THE QUERY IS NOT FOLDED WITH IT. The word search's board ids are
     upper case — XIWS-0001 — and they travel in the query string. Folding
     the whole URL would have turned every shared word search link into a
     board that does not exist. */
  const r = await fetch(HUB + "/Football/Wordsearch/?b=XIWS-0001",
    { redirect: "manual" });
  const to = r.headers.get("location") || "";
  t("the query survives the fold with its capitals",
    r.status === 301 && to.indexOf("b=XIWS-0001") > -1, to || "(no location)");
}
{
  /* AND A PATH THAT IS ALREADY LOWERCASE IS LEFT ALONE, which is what stops
     this being a redirect loop. */
  const r = await fetch(HUB + "/football/crossword/", { redirect: "manual" });
  t("an already-lowercase path is served, not redirected",
    r.status === 200, "HTTP " + r.status);
}

/* ---- caching ---- */
const cc = home.res.headers.get("cache-control") || "";
t("index.html is not stored, so nobody is pinned to an old build",
  /no-store|no-cache|max-age=0/.test(cc), cc || "no cache-control");

/* ---- the daily ---- */
const daily = await get("/api/daily");
t("the daily endpoint answers", daily.res.ok, `HTTP ${daily.res.status}`);
if (daily.json) {
  const p = daily.json;
  /* entries live on p.puzzle, not on p. Written against the wrong shape first
     time and caught by running it — which is the argument for this file. */
  const entries = (p.puzzle && p.puzzle.entries) || [];
  t("it returns a board", p.dailyNo != null, "daily #" + p.dailyNo);
  t("with a token, so the board can be checked and revealed", !!p.token);
  t("with clues", entries.length > 0, `${entries.length} entries`);
  t("eleven of them, which is the whole premise", entries.length === 11);
  /* The one thing that must never be true. Checked against the whole payload
     rather than a field, because the fault would be a field nobody expected. */
  const raw = JSON.stringify(p).toLowerCase();
  t("and no answer anywhere in the payload",
    !/"answer"|"solution"|"grid"\s*:\s*\[/.test(raw));
  t("the daily is not cacheable",
    /no-store|no-cache|max-age=0/.test(daily.res.headers.get("cache-control") || ""),
    daily.res.headers.get("cache-control") || "none");
}

/* ---- the archive boundary ---- */
/* A future ask is CLAMPED to today, not refused — the 403 dead-ended UK
   players nightly between local midnight and the UTC one. The guard that
   matters is asserted directly: whatever is asked, the board that comes
   back is today's or earlier, so nothing unreleased ever leaves. */
const future = await get("/api/daily?no=99999");
{
  const served = future.json && future.json.dailyNo;
  const todayNo = daily.json && daily.json.dailyNo;
  t("a future ask is answered with today's board, not a dead end",
    future.res.status === 200 && served === todayNo,
    `asked #99999, served #${served} (today is #${todayNo})`);
}

/* ---- what the browser is told about the clock ---- */
/* Cannot be exercised without finishing a board, which would post a score.
   Checked statically instead: does the shipped game.js read the field? */
const js = await get(`/js/game.js?v=${tag}`);
t("the deployed game.js is reachable", js.res.ok, `HTTP ${js.res.status}`);
if (js.res.ok) {
  const jsCode = codeOnly(js.text);
  t("the shipped build takes the server's clock, not its own",
    /verifiedElapsed = r\.elapsedSeconds/.test(jsCode),
    "v150 and later; before that the record stored the browser's figure");
  t("and one function decides what goes in the record",
    /function recordedElapsed\(\)/.test(jsCode));
  t("the season tile reads FCW.outcome, not its own score bands",
    /FCW\.outcomePoints\(FCW\.outcome\(r\)\)/.test(jsCode) &&
    !/score >= 76 \? 3 :/.test(jsCode),
    "v149 and later");
  t("the stored record carries mode and complete",
    /mode: "daily",/.test(jsCode) && /complete: true,/.test(jsCode),
    "v149 and later");
}

/* ---- pages that must exist, because the footer links to them ---- */
for (const p of ["/how-to-play.html", "/privacy.html"]) {
  const r = await get(p);
  t(`${p} is served`, r.res.ok, `HTTP ${r.res.status}`);
}

/* ---- what the phase model says today ---- */
const eng = await get(`/js/engine.js?v=${tag}`);
if (eng.res.ok) {
  const pre = (eng.text.match(/PRESEASON_DAYS = (\d+)/) || [])[1];
  const ep = eng.text.match(/DAILY_EPOCH = \{ y: (\d+), m: (\d+), d: (\d+) \}/);
  if (pre && ep) {
    const first = new Date(Date.UTC(+ep[1], +ep[2], +ep[3] + 1));
    /* The SERVER's day, counted in UTC as the server counts it: the instant
       from the Date header of the response just read, and its UTC date. This
       took the local date of this machine's clock, so from local midnight to
       UTC midnight — an hour every British summer night, a whole evening west
       of UTC — it named a board the server was not serving. */
    const said = Date.parse(eng.res.headers.get("date") || "");
    const today = new Date(Number.isFinite(said) ? said : Date.now());
    const no = Math.max(1, Math.floor((Date.UTC(today.getUTCFullYear(),
      today.getUTCMonth(), today.getUTCDate()) - first.getTime()) / 86400000) + 1);
    const boundary = new Date(first.getTime() + (+pre) * 86400000);
    console.log(`\n      today is daily #${no}; ` +
      (no <= +pre
        ? `pre-season, ${+pre - no + 1} day(s) left — the phase changes on ` +
          boundary.toISOString().slice(0, 10)
        : "past the pre-season boundary"));
  }
}

/* ---- what this cannot see ---- */
console.log(`
      Not checked from outside, and still needs a person:
        finishing a board            /api/finish, and whether the note reads
                                     verified — it sits BELOW the league table
        reveal letter and answer     +3' and +14' on the clock, subs dropping
        the Season tile counting     needs a season-phase result to exist
        cross-device sign-in         needs two devices
        srv_elapsed_secs populating  wrangler d1, not HTTP`);

/* ---- the permalink: one URL, one puzzle, forever ---------------------- */
/* The whole contract a linking bot depends on, checked against production:
   /football/crossword/daily lands on a dated address, that address serves the game, and a
   board that does not exist yet is not a page. Here rather than only in the
   offline suite because the route is a Function, and the offline suite runs
   in node, which has no Workers runtime to run one in. */
{
  /* /daily IS today, at the address that was asked for: a player who came
     from the site's own button must not be handed a board number, which is
     the archive's way of pointing at a board. The permanent address is named
     in the Link header instead. */
  const hop = await fetch(HUB + "/football/crossword/daily", { redirect: "manual" });
  const link = hop.headers.get("link") || "";
  const key = (link.match(/\/football\/crossword\/daily\/([^>]+)>/) || [])[1] || "";
  t("/football/crossword/daily serves today, with no number in the address",
    hop.status === 200, String(hop.status));
  t("and names today's permanent address in a Link header", !!key, link);
  t("and never lets that answer be cached",
    (hop.headers.get("cache-control") || "").includes("no-store"));

  const page = await fetch(HUB + "/football/crossword/daily/" + key, { redirect: "manual" });
  const html = page.status === 200 ? await page.text() : "";
  t("the permalink serves the game itself",
    page.status === 200 && html.includes("js/game.js"), String(page.status));
  /* Every asset on the page is relative and the page is served one level
     deeper than it lives. Without this the board is a blank screen. */
  t("with a base, so its relative assets still resolve",
    html.includes('<base href="/football/crossword/">'));
  t("naming the board in its title and its canonical",
    /<title>[^<]+ \u00b7 /.test(html) && html.includes("/football/crossword/daily/" + key + '"'));
  t("and offered to a crawler with a line of its own",
    !/noindex/.test(html) && /name="description" content="[^"]*\d{4}"?/.test(html));

  /* WHAT LINKS A PERMALINK, checked on production because that is the only
     place it counts. It used to be one thing: a published answers page linked
     the board it was about, and nothing else on the site pointed at a board at
     all — five links for hundreds of addresses, and only ever the ones whose
     answers had aged past the seal. */
  /* WHICH BOARD IS PUBLISHED IS ASKED, NOT ASSUMED. This fetched /answers/1
     and required a 200 that linked board 1. Board 1 is published only once it
     is more than ANSWERS_AFTER_DAYS old; after the family reset to day 1 on
     18 September 2026 it is TODAY, correctly sealed, and answers 404 — so the
     check failed for the seal working, which is the one thing on this page
     that must never stop working.
     The index names the boards that are actually past the seal, so it is read
     first and the newest of them is followed. When there is none — the game's
     first week — the sealed board is asserted to be sealed instead, which is
     the claim that matters on that day and is NOT a skip. */
  const ansIdxEarly = await fetch(HUB + "/football/crossword/answers/");
  const ansIdxEarlyHtml = ansIdxEarly.status === 200 ? await ansIdxEarly.text() : "";
  const published = [...ansIdxEarlyHtml.matchAll(/href="\/football\/crossword\/answers\/(\d+)"/g)]
    .map((m) => Number(m[1])).sort((x, y) => y - x);
  if (published.length) {
    const no = published[0];
    const ans = await fetch(HUB + "/football/crossword/answers/" + no);
    const ansHtml = ans.status === 200 ? await ans.text() : "";
    t("a published answers page links the board it is about",
      ansHtml.includes('href="/football/crossword/daily/' + no + '"'),
      `board ${no}, HTTP ${ans.status}`);
  } else {
    const sealed = await fetch(HUB + "/football/crossword/answers/" + (key || 1));
    t("a published answers page links the board it is about",
      sealed.status === 404,
      `nothing past the seal yet; today's board #${key} is sealed (HTTP ${sealed.status})`);
  }

  /* AND THE ARCHIVE, which is the page that links ALL of them. Asked of the
     live site rather than the tree: the suite proves the page is built right,
     this proves it is being served and that its links are real. */
  const arc = await fetch(HUB + "/football/crossword/archive/");
  const arcHtml = arc.status === 200 ? await arc.text() : "";
  const arcLinks = [...arcHtml.matchAll(/href="(\/football\/crossword\/daily\/\d+)"/g)]
    .map((m) => m[1]);
  t("the archive index is served", arc.status === 200, `HTTP ${arc.status}`);
  /* EVERY BOARD, and the count comes from the Link header read above rather
     than from a second call: the crossword's ring has a board for every number
     from one to today, so today's number IS how many boards there are. */
  t("and links every board the game has had",
    arcLinks.length === Number(key || 0) && arcLinks.length > 0,
    `${arcLinks.length} links, today is #${key}`);
  /* THE STATUS IS PART OF THE CLAIM. Written without it, this read an empty
     body from a 404 and passed — "no noindex in nothing" is true of every
     page that does not exist, which is the vacuous check this project has
     found six times and looks exactly like this one did. */
  t("and is offered to a crawler rather than hidden from one",
    arc.status === 200 && !/noindex/.test(arcHtml) &&
    !/noindex/.test(arc.headers.get("x-robots-tag") || ""),
    "an archive nobody may index is an archive nobody will find");
  /* THE LINK IS REAL, not merely present: the first one is followed. */
  const firstBoard = arcLinks.length ? await fetch(HUB + arcLinks[0], { redirect: "manual" }) : null;
  t("and the board at the top of it opens",
    !!firstBoard && firstBoard.status === 200,
    firstBoard ? `${arcLinks[0]} -> ${firstBoard.status}` : "no links to follow");

  /* THE INDEX LINKS BOARDS TOO. The backlog's own verification for this:
     `curl .../answers/ | grep -c 'daily/'` was zero on production. */
  const ansIdx = await fetch(HUB + "/football/crossword/answers/");
  const ansIdxHtml = ansIdx.status === 200 ? await ansIdx.text() : "";
  /* IT MUST ALWAYS CARRY THE WAY BACK TO PLAY, and it links boards once there
     are any. Requiring a /daily/N link unconditionally was right while boards
     had aged past the seal; in the game's first week the index has none to
     link and says "No board is that old yet" instead, so this failed for the page being
     honest. The archive link is demanded in BOTH states — that is the half
     that keeps the page from being a dead end — and the empty state must say
     so rather than simply being blank. */
  const ansIdxLinks = /href="\/football\/crossword\/daily\/\d+"/.test(ansIdxHtml);
  const ansIdxNew = /No board is that old yet/.test(ansIdxHtml);
  t("the answers index links boards and the archive",
    ansIdx.status === 200 && ansIdxLinks !== ansIdxNew &&
    ansIdxHtml.includes('href="/football/crossword/archive/"'),
    ansIdxLinks ? "links boards and the archive"
                : "nothing past the seal yet, and says so — archive still linked");

  const future = await fetch(HUB + "/football/crossword/daily/99999", { redirect: "manual" });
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
/* LISTED OR UNLISTED, ASKED OF PRODUCTION (tools/live_listing.mjs). What this
   file used to assert as a fact -- the hub links it, the sitemap lists it --
   is one of two states since 26 Nov 2026, and is asserted for whichever the
   game is in. The checks that follow it run only while the game is listed. */
console.log("\nListed or unlisted, as production serves it");
const LISTING = await liveListing(t, "crossword");
/* Counted AFTER the listing checks, so they are inside the floor. */
const ran = pass + fail + warn;
if (ran < MIN_ASSERTIONS) {
  fail++;
  console.log(`FAIL  the run is short — ${ran} assertion(s) ran, floor is ${MIN_ASSERTIONS}`);
}
reachedEnd = true;

console.log(`\n${pass} passed, ${fail} failed${warn ? `, ${warn} unknown` : ""}`);
process.exit(fail ? 1 : 0);
