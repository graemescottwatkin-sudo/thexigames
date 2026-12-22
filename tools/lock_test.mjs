/* tools/lock_test.mjs — the play screen does not scroll.
 *
 * THE RULING, 24 Sep 2026, the owner on the Play build: the game should "fit
 * on the screen in whole, much like the crossword, i.e. the screen is fixed,
 * so no scrolling needed" -- for every game, at every size ("even on larger
 * screens its not needed, just change the size of elements to scale up"), and
 * the player cards "always take up a consistent amount of the pitch".
 *
 * EIGHT KINDS OF SCREEN. A PITCH (Scrambled, Vowels): eleven cards on a
 * formation. A QUIZ (QuickFire): a clue, four options and the controls, where
 * what varies is the length of the clue. A SLIDER (Ballpark): a question, a
 * value and a track, and after each lock a result that stands in for them. A
 * DUEL (HiLo): two faces and a call, with the settled calls piling up above
 * them in a panel that scrolls in itself. A CODEWORD: a square grid fitted to
 * the height that is left, a key, a keypad and the answers in a panel. A
 * GRID: a board of up to 16x16 whose squares are sized from its own box, the
 * answer row and the keys under it. A PROFILE (Who Am I, football and
 * Friends): a portrait and its facts, the guess box, the clue buttons, and the
 * clues bought scrolling in a panel of their own. A WORD SEARCH: the names
 * as chips (or a column, wider) and a 12x14 board fitted to the width and the
 * height it is left.
 *
 * WHAT IT PROVES FOR A PITCH, in real Chromium, on every sample board, at five
 * sizes (three of them touch, with the family's keyboard up):
 *   - the page is locked (body.locked) and the document does not scroll,
 *     either way;
 *   - no tile overlaps another, none spills off the pitch, and every tile is
 *     the same size;
 *   - on touch, the answer row sits above the keys rather than behind them;
 *   - Full Time is locked too, the result in its own panel;
 *   - and the one way out works: large text that cannot fit unlocks the page
 *     rather than cutting anything off, and relocks when it goes.
 *
 * WHAT IT REFUSES: a game directory that is in none of LOCKED, PENDING or
 * ELSEWHERE. A registry that a new game is simply absent from reports a pass
 * for the game it never reached.
 *
 * AND FOR A QUIZ, at the same five sizes, on a clue longer than any in the
 * bank: locked, no document scroll, the clue whole (never cut off), every
 * option and the controls on screen; a short clue the same; Full Time locked
 * with the result scrolling inside its panel; and the same way out.
 *
 * It serves the tree itself -- static files, and functions/api/<path>.js run
 * with env {} so Scrambled and Vowels fall back to their committed sample
 * boards, and QuickFire (which refuses to run on samples, by design) gets a
 * real SQLite built from the repo's migrations and seeded with made-up
 * questions by tools/lock_fixtures.mjs. So it needs Chromium and nothing else:
 * no wrangler, and nothing from production.
 *
 *   node tools/lock_test.mjs            (from the repo root; needs playwright)
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const t = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };
const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };

let chromium;
try { ({ chromium } = await import("playwright")); } catch (e) { chromium = null; }
/* ABSENT IS NOT A PASS. */
if (!chromium) { t("playwright is available", false, "npm install -D playwright"); done(); }

/* ---- which games, and where each one's lock is proved -------------------- */
/* The ring games' sample boards are the oldest board on offer and the three
   after it. For every game that is No. 1, 18 December 2026 (family number
   FIRST_NO; shared/xi-number.js), and anything older is refused. Both rings
   turn over four samples, so four days running is all four of them -- AND ONLY
   THOSE THAT ARE OUT: the future is shut. Derived, never assumed. */
const { FIRST_NO, shownNo, dailyDayKey } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "daily.js")).href);
const FRSC_FIRST = (await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "games.js")).href))
  .firstBoard("scrambled_fr");
const FRSC_TODAY = (await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "daily.js")).href)).dailyNumber();
const FRSC_BOARDS = [0, 1, 2, 3].map((i) => FRSC_FIRST + i).filter((n) => n <= FRSC_TODAY);
const SC_BOARDS = [0, 1, 2, 3].map((i) => FIRST_NO + i).filter((n) => n <= FRSC_TODAY);
const LOCKED = {
  scrambled: { kind: "pitch", path: "/football/scrambled/", api: "/api/scrambled/daily", boards: SC_BOARDS },
  vowels: { kind: "pitch", path: "/football/vowels/", api: "/api/scrambled/daily", boards: SC_BOARDS },
  /* Scrambled and Vowels, Friends: the same screen with a list of five where
     the pitch was, so the same checks with the board's own count. */
  scrambled_fr: { kind: "pitch", path: "/friends/scrambled/", api: "/api/scrambled_fr/daily", boards: FRSC_BOARDS, tiles: 5 },
  vowels_fr: { kind: "pitch", path: "/friends/vowels/", api: "/api/scrambled_fr/daily", boards: FRSC_BOARDS, tiles: 5 },
  quickfire: { kind: "quiz", path: "/football/quickfire/" },
  /* QuickFire XI: Friends: football's page and screen, its own routes and
     tables (the fixture below seeds fr_qf_*). */
  quickfire_fr: { kind: "quiz", path: "/friends/quickfire/" },
  ballpark: { kind: "slider", path: "/football/ballpark/" },
  hilo: { kind: "duel", path: "/football/hilo/" },
  codeword: { kind: "codeword", path: "/football/codeword/" },
  grid: { kind: "grid", path: "/football/grid/" },
  whoami: { kind: "profile", path: "/football/whoami/" },
  whoami_fr: { kind: "profile", path: "/friends/whoami/" },
  /* In build, not launched: proved here anyway, because the lock is a rule for
     every play screen and not a launch checklist item. */
  lightning_fr: { kind: "lightning", path: "/friends/lightning/" },
  wordsearch: { kind: "wordsearch", path: "/football/wordsearch/" },
  /* In build, like Lightning: its list is CLUES, eleven of up to 120
     characters, so whether they fit is exactly what this proves. */
  wordsearch_fr: { kind: "wordsearch", path: "/friends/wordsearch/" },
};
/* Not locked yet, by name, so the list of what is left is a fact in the tree
   and not a memory. Moving a game from here to LOCKED is its whole test. */
const PENDING = {};
/* Locked already, and measured by their own browser suite. */
const ELSEWHERE = {
  "football/crossword": "football/crossword/render_test.mjs",
  "friends/crossword": "football/crossword/render_test.mjs",
};

console.log("The roster");
{
  const dirs = [];
  for (const theme of ["football", "friends"]) {
    for (const g of fs.readdirSync(path.join(ROOT, theme))) {
      if (fs.existsSync(path.join(ROOT, theme, g, "deploy_check.mjs"))) dirs.push(theme + "/" + g);
    }
  }
  const locked = Object.values(LOCKED).map((g) => g.path.replace(/^\/|\/$/g, ""));
  const known = new Set([...locked, ...Object.keys(PENDING), ...Object.keys(ELSEWHERE)]);
  const missing = dirs.filter((d) => !known.has(d));
  const stale = [...known].filter((d) => !dirs.includes(d));
  t("the walk found the games (a walk that finds nothing passes everything)", dirs.length >= 10, dirs.length + " games");
  t("every game is locked, pending or proved elsewhere", missing.length === 0, missing.join(", ") || "all placed");
  t("and nothing is listed that does not exist", stale.length === 0, stale.join(", ") || "none");
  const both = locked.filter((d) => PENDING[d] || ELSEWHERE[d]);
  t("and no game is in two lists at once", both.length === 0, both.join(", ") || "none");
}

/* ---- the server ----------------------------------------------------------- */
const { dailyNumber } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "daily.js")).href);
const { quickfireEnv, codewordRawBoard, whoamiStub, lightningEnv, LR_RIGHT, wordsearchFrEnv } = await import(pathToFileURL(path.join(ROOT, "tools", "lock_fixtures.mjs")).href);
const { publicBoard: cwPublic } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "cw-board.js")).href);
/* Codeword refuses to run without a database, and its round endpoints write
   to one, so the board is the fixture through the real publicBoard() and the
   round is answered here -- the shapes are the ones its own journey suite
   (football/codeword/round_test.mjs) answers with. Layout is what is under
   test, not the round. */
function codewordStub(what, body) {
  if (what === "daily") return { board: cwPublic(codewordRawBoard(21, utcDay())) };
  if (what === "play") return { playId: "lock-1", startedMs: Date.now(), rate: 3, scored: true, subsLeft: 3 };
  if (what === "mark") return body && body.check ? { wrong: [], spentMinutes: 5 } : { solved: [] };
  if (what === "reveal") return { letter: "A", subsLeft: 2, spentMinutes: 7, charged: true };
  if (what === "finish") return { score: 100, result: "W" };
  return {};
}
const { utcDay } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "daily.js")).href);
/* One reading of the day, handed to the fixture and (through the real
   functions) to the page, so the two cannot disagree across midnight. */
/* TODAY AND TOMORROW: a run that crosses UTC midnight must still find a
   board on the server's new day (the Friends word search's fixture did not,
   14 Oct 2026). */
const DAYS_SEEDED = [utcDay(), utcDay(Date.now() + 86400000)];
const QF_ENV = await quickfireEnv(DAYS_SEEDED);
const QF_FR_ENV = await quickfireEnv(DAYS_SEEDED, "fr_qf_");
/* LIGHTNING ROUND through its REAL routes over the real migration, seeded with
   a fixture pool (tools/lock_fixtures.mjs): the deal, the clock and the marking
   are the server's, so a stub would be testing a game that does not exist. */
const LR_ENV = await lightningEnv();
/* WORDSEARCH XI: FRIENDS through its real routes over migration 048, with a
   board whose eleven clues are all as long as the builder allows. */
const WSF_ENV = await wordsearchFrEnv(utcDay());
/* THE FRIENDS CROSSWORD'S BOARD, through its REAL route over a stubbed D1 --
   the same stub shape friends/crossword/daily_test.mjs uses, and the board
   built by the real layout engine (fixture.mjs), never by hand. Without it the
   harness answered that game's board with a 404, so no check here could see
   whether the page drew one: it could not, live, on 26 Sep 2026. */
const { makeBoard: frBoard } = await import(pathToFileURL(path.join(ROOT, "friends", "crossword", "fixture.mjs")).href);
const FR_PAYLOAD = JSON.stringify({ puzzle: frBoard() });
const FR_ENV = { DB: { prepare: (sql) => ({ bind: () => ({
  first: async () => (/FROM fr_puzzles/.test(sql) && /mode = 'daily'/.test(sql) ? { payload: FR_PAYLOAD } : null),
  all: async () => ({ results: [] }), run: async () => ({}),
}) }) } };
const envFor = (p) => (p.startsWith("/api/quickfire/") ? QF_ENV
  : p.startsWith("/api/quickfire_fr/") ? QF_FR_ENV
  : p.startsWith("/api/crossword/crossword_fr/") ? FR_ENV
  : p.startsWith("/api/lightning_fr/") ? LR_ENV
  : p.startsWith("/api/wordsearch_fr/") ? WSF_ENV : {});
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2" };
async function handle(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const p = decodeURIComponent(url.pathname);
  try {
    if (p.startsWith("/api/whoami/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let body = {};
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; } catch (e) {}
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(whoamiStub(p, body, url.searchParams.get("no"))));
    }
    if (p.startsWith("/api/codeword/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let body = {};
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; } catch (e) {}
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(codewordStub(p.slice("/api/codeword/".length).split("/")[0], body)));
    }
    if (p.startsWith("/api/")) {
      let file = path.join(ROOT, "functions", p.replace(/\/$/, "") + ".js");
      /* A DYNAMIC ROUTE, as Pages resolves one: /api/crossword/<game>/daily is
         functions/api/crossword/[game]/daily.js with params.game. */
      const params = {};
      const dyn = /^\/api\/crossword\/([a-z_]+)\/([a-z-]+)\/?$/.exec(p);
      if (!fs.existsSync(file) && dyn) {
        file = path.join(ROOT, "functions", "api", "crossword", "[game]", dyn[2] + ".js");
        params.game = dyn[1];
      }
      if (!fs.existsSync(file)) { res.writeHead(404, { "Content-Type": "application/json" }); return res.end("{}"); }
      const mod = await import(pathToFileURL(file).href);
      const fn = mod["onRequest" + req.method[0] + req.method.slice(1).toLowerCase()] || mod.onRequest;
      if (!fn) { res.writeHead(405); return res.end(); }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url.href, { method: req.method, headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" || !chunks.length ? undefined : Buffer.concat(chunks) });
      const out = await fn({ request, env: envFor(p), params, waitUntil() {}, next() {} });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer()));
    }
    /* A board's own address, as production's permalinkRoute serves it: the
       game's page with a <base> so its relative assets resolve. */
    const perma = /^\/(football|friends)\/([a-z]+)\/daily\/\d+\/?$/.exec(p);
    if (perma) {
      const page = path.join(ROOT, perma[1], perma[2], "index.html");
      const html = fs.readFileSync(page, "utf8").replace("<head>", `<head><base href="/${perma[1]}/${perma[2]}/">`);
      res.writeHead(200, { "Content-Type": TYPES[".html"] });
      return res.end(html);
    }
    /* THE SITE ROOT IS A FUNCTION, not a file: the theme picker, as
       functions/index.js answers it. */
    if (p === "/") {
      const { onRequest } = await import(pathToFileURL(path.join(ROOT, "functions", "index.js")).href);
      const out = await onRequest({ request: new Request(url.href), env: {}, params: {}, waitUntil() {}, next() {} });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer()));
    }
    let file = path.join(ROOT, p);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(file));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}
/* Requests from the browser that reached the socket anyway; the suite's last
   check requires none. Node's own calls carry no browser user agent. */
let browserOnSocket = 0, answeredHere = 0;
const server = http.createServer((req, res) => {
  if (/Chrome\//.test(req.headers["user-agent"] || "")) browserOnSocket++;
  return handle(req, res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = "http://127.0.0.1:" + server.address().port;

/* EVERY REQUEST THE BROWSER MAKES IS ANSWERED IN THIS PROCESS, not over a
   socket. Two copies of this suite at once used to hang on their first page
   (page.goto: Timeout 30000ms exceeded), and six at once always did. Measured
   26 Sep 2026 with the server timing each request: it answered every one in
   under 10ms, but they ARRIVED ten seconds apart — 2.1s, 12.1s, 22.2s — while
   the browser listed 27 still open. Something between Chromium and a loopback
   socket was holding them (on the owner's machine, security software filters
   local traffic; no proxy is configured). The server was never the slow part.
   So the page's requests never touch the network: `handle` above is called
   directly, with the request as the browser made it, and its answer handed
   back through the route. Anything off this machine — Google Fonts, the only
   one — still goes to the network: see answerHere(). The socket server stays
   for the few calls made from Node. */
async function serve(method, href, headers, body) {
  const u = new URL(href);
  const req = Readable.from(body && body.length ? [body] : []);
  Object.assign(req, { url: u.pathname + u.search, method, headers });
  const out = { status: 200, headers: {}, chunks: [] };
  await new Promise((done) => {
    handle(req, {
      writeHead(status, h) { out.status = status; Object.assign(out.headers, h || {}); },
      end(b) { if (b != null) out.chunks.push(Buffer.from(b)); done(); },
    });
  });
  return { status: out.status, headers: out.headers, body: Buffer.concat(out.chunks) };
}
async function answerHere(route, href) {
  const q = route.request();
  const url = href || q.url();
  /* OFF THIS MACHINE GOES TO THE NETWORK, as it always did: this suite
     MEASURES LAYOUT, and the page's typeface is Google's Barlow Condensed.
     Answered empty, the Linux runner drew the fallback — wider — and a
     290-character question that fits in Barlow wrapped until the page rightly
     unlocked (CI, 26 Sep 2026, phone-360). The hang was loopback only. */
  if (!url.startsWith(ORIGIN + "/")) return route.continue();
  const r = await serve(q.method(), url, q.headers(), q.postDataBuffer());
  answeredHere++;
  return route.fulfill({ status: r.status, headers: r.headers, body: r.body });
}
/* A rewritten body is a different length. */
const withoutLength = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => k.toLowerCase() !== "content-length"));
/* The same answer for a route that rewrites it: status, headers and the JSON. */
async function fetchHere(route, href) {
  const q = route.request();
  const r = await serve(q.method(), href || q.url(), q.headers(), q.postDataBuffer());
  return { status: r.status, headers: r.headers, json: JSON.parse(r.body.toString("utf8") || "null") };
}

/* ---- the measurement, taken in the page ----------------------------------- */
function measure() {
  const rect = (el) => el.getBoundingClientRect();
  const pitch = document.getElementById("pitch");
  const box = rect(pitch);
  const all = [...pitch.querySelectorAll(".slot")];
  /* The tile being read may grow -- it carries clubs or a career -- and is
     drawn over its row on purpose. It must stay on the pitch; it is not held
     to the one size or to the no-overlap rule. */
  const flat = all.filter((e) => !e.querySelector(".clubs, .hint")).map(rect);
  let overlaps = 0;
  flat.forEach((a, i) => flat.forEach((b, j) => {
    if (j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
  }));
  const spill = all.map(rect).filter((a) => a.left < box.left - 1 || a.right > box.right + 1 || a.top < box.top - 1 || a.bottom > box.bottom + 1).length;
  /* A card that cannot hold its name, which neither of the two above can see:
     every card is one height with its overflow hidden, so text too large for
     it is cut off inside the card rather than spilling. */
  const clipped = all.filter((e) => !e.querySelector(".clubs, .hint")).filter((e) => {
    const name = e.querySelector(".letters");
    return e.scrollHeight > e.clientHeight + 1 || (name && name.scrollWidth > name.clientWidth + 1);
  }).length;
  const w = flat.map((r) => r.width), h = flat.map((r) => r.height);
  const osk = document.getElementById("osk");
  const oskBox = osk && getComputedStyle(osk).display !== "none" ? rect(osk) : null;
  const entry = document.querySelector("#screenGame .entry");
  const results = document.getElementById("screenResults");
  return {
    locked: document.body.classList.contains("locked"),
    fulltime: document.body.classList.contains("fulltime"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    tiles: all.length, overlaps, spill, clipped,
    spread: flat.length ? [Math.max(...w) - Math.min(...w), Math.max(...h) - Math.min(...h)] : [0, 0],
    tile: flat.length ? Math.round(w[0]) + "x" + Math.round(h[0]) : "-",
    pitchH: Math.round(box.height),
    osk: oskBox ? Math.round(oskBox.top) : null,
    entryBottom: entry && getComputedStyle(entry).display !== "none" ? Math.round(rect(entry).bottom) : null,
    results: results && !results.hidden ? [Math.round(rect(results).top), Math.round(rect(results).bottom)] : null,
    vh: innerHeight,
  };
}

const VIEWPORTS = [
  ["phone-360", { width: 360, height: 640 }, true],
  ["phone-412", { width: 412, height: 860 }, true],
  ["tablet", { width: 768, height: 1024 }, true],
  ["desktop", { width: 1440, height: 900 }, false],
  ["wide", { width: 1920, height: 1080 }, false],
];

const browser = await chromium.launch();
/* EVERY PAGE COUNTS ITS FULL TIME ANNOUNCEMENTS. xi:fulltime is what the app's
   reminders offer listens for; it was said on page load until shared v63, and
   then only once the next-game slot at the foot of the results had been
   SCROLLED to, so a player who did not scroll was never offered (found in the
   app, 25 Sep 2026). Counted from before the page's own scripts run. */
{
  const make = browser.newContext.bind(browser);
  browser.newContext = async (o) => {
    const c = await make(o);
    /* Every request answered in this process (see serve()). A page's own
       route that rewrites a request falls back to this one. */
    await c.route("**/*", (route) => answerHere(route));
    await c.addInitScript(() => { window.__ft = 0; document.addEventListener("xi:fulltime", () => { window.__ft++; }); });
    /* An exception in a page is said, not swallowed: a game that throws while
       it boots shows up here as a timeout somewhere else. */
    c.on("page", (p) => p.on("pageerror", (e) => console.log(`  !!  page error on ${p.url()}: ${e.message}`)));
    c.on("page", (p) => p.on("console", (m) => { if (process.env.LOCK_CONSOLE && (m.type() === "error" || m.type() === "warning")) console.log(`  !!  console ${m.type()}: ${m.text()}`); }));
    return c;
  };
}
/* THE FAMILY'S FULL TIME (shared/xi-fulltime.js): the four blocks, in ORDER
   in the page, the result and the two buttons SHOWN -- the owner's approved
   mockup of 26 Sep 2026. Keep-it may be empty here: this server offers no
   accounts, and then there is nothing to sign in to. Screenshot with
   LOCK_SHOTS, for the owner and the app's sheet. */
/* A full result for a game whose Full Time cannot be reached here without
   solving its board: eleven boxes, a stats line and eleven answers. Data
   only -- it crosses into the page, where functions cannot go. */
const FT_SAMPLE = (game, name) => ({
  game, name, no: 9, date: "Sat 26 Sep", score: 88, max: 114,
  boxes: Array.from({ length: 11 }, (_, i) => (i === 7 ? { s: "x" } : { s: "g", m: 4 + i * 7 })),
  stats: "10 of 11 · Full time 81'",
  answers: Array.from({ length: 11 }, (_, i) => ({ s: i === 7 ? "x" : "g", m: i === 7 ? null : 4 + i * 7, text: "A name " + (i + 1), points: "" })),
});

/* WHERE EACH GAME'S FULL TIME IS DRAWN: the whole of it, which the family's
   panel (#ftPanel) sits in with whatever the game adds beside it. Asked of
   every game at its Full Time, so a game missing here fails there, by name. */
const FT_BOX = {
  scrambled: "#screenResults", vowels: "#screenResults", quickfire: "#screenResults", hilo: "#screenResults",
  quickfire_fr: "#screenResults",
  lightning_fr: "#screenResults", scrambled_fr: "#screenResults", vowels_fr: "#screenResults",
  ballpark: "#ft", codeword: "#ft", grid: "#gdFullTime",
  whoami: "#screenDone", whoami_fr: "#screenDone", wordsearch: "#result", wordsearch_fr: "#result", crossword: "#doneOverlay",
};
async function panelCheck(page, label, id) {
  const blocks = await page.evaluate(() => {
    const p = document.querySelector("#ftPanel");
    if (!p) return "no panel";
    const shown = (q) => { const e = p.querySelector(q); return !!e && e.getBoundingClientRect().height > 0; };
    return [...p.children].map((e) => e.className.split(" ")[0]).join(",") +
      (shown(".xft-card") && shown(".xft-act .xft-primary") && shown(".xft-act .xft-secondary") ? "" : " (not all shown)");
  });
  t(`${label}: Full Time is the family's panel, result, keep it, share and challenge`,
    blocks === "xft-card,xft-keep,xft-act,xft-next", blocks);
  /* NOTHING PAINTS OVER IT. Codeword's Pencil/Clear row drew on top of its
     Full Time -- the keys at z-index 20, the overlay at 10 (the app, 26 Sep
     2026). A grid of points across the panel's visible part: the top of the
     stack at each must belong to the panel or the box that holds it. */
  const covered = await page.evaluate(() => {
    const p = document.querySelector("#ftPanel");
    if (!p) return ["no panel"];
    const box = p.parentElement;
    const r = p.getBoundingClientRect();
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    const bad = [];
    for (let i = 1; i <= 6; i++) for (let j = 1; j <= 4; j++) {
      const x = r.left + (r.width * j) / 5, y = top + ((bottom - top) * i) / 7;
      const hit = document.elementFromPoint(x, y);
      if (hit && !box.contains(hit)) bad.push(Math.round(x) + "," + Math.round(y) + " " + hit.tagName + "." + String(hit.className).slice(0, 30));
    }
    return bad;
  });
  t(`${label}: and nothing paints over it`, covered.length === 0, covered.slice(0, 3).join("; "));
  /* THE SHEET, IN EVERY GAME (the owner, 30 Sep 2026: "The end pop up aren't
     uniform ... I also said I wanted a close button at the top right, maybe an
     x to close", then "Card over the board, every game" and a "Full time"
     button to bring it back). Asked of the browser, by pressing the buttons. */
  const sh = await page.evaluate(() => {
    const p = document.querySelector("#ftPanel");
    const host = p && p.closest("[data-xft-host]");
    if (!host) return { host: false };
    const r = host.getBoundingClientRect(), cs = getComputedStyle(host);
    const x = host.querySelector(".xft-card > .xft-x");
    const xr = x ? x.getBoundingClientRect() : null;
    return { host: true, sheet: host.classList.contains("xft-sheet"), fixed: cs.position === "fixed",
      mid: Math.round(Math.abs((r.left + r.right) / 2 - innerWidth / 2)), inside: r.top >= -1 && r.bottom <= innerHeight + 1,
      x: !!xr && xr.right >= r.right - 60 && xr.right <= r.right + 1 && xr.top <= r.top + 40 && xr.width >= 40 && xr.height >= 40 };
  });
  t(`${label}: Full Time is the family's sheet -- fixed in the middle of the screen, over the board, with a close at its top right`,
    sh.host && sh.sheet && sh.fixed && sh.mid <= 2 && sh.inside && sh.x, JSON.stringify(sh));
  if (sh.host) {
    await page.click("#ftPanel .xft-x");
    await wait(250);
    const shut = await page.evaluate(() => {
      const host = document.querySelector("#ftPanel").closest("[data-xft-host]");
      const pill = document.querySelector(".xft-reopen");
      const pr = pill && !pill.hidden ? pill.getBoundingClientRect() : null;
      const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return { gone: getComputedStyle(host).visibility === "hidden", pill: !!pr && pr.bottom <= innerHeight && pr.top >= 0 && /full time/i.test(pill.textContent),
        pillTop: !!pr && document.elementFromPoint(pr.left + pr.width / 2, pr.top + pr.height / 2) === pill,
        under: !!hit && !host.contains(hit) };
    });
    t(`${label}: the close puts it away -- the board is what is under a finger, and a "Full time" button is on screen, on top`,
      shut.gone && shut.pill && shut.pillTop && shut.under, JSON.stringify(shut));
    /* AND IT COVERS NOTHING OF THE GAME, where nothing scrolls. On an iPad on
       its side the button sat over the word search's bottom row and hid two
       letters nobody could scroll to (the app, 6 Oct 2026). Every visible
       piece of text the page draws, other than the sheet and the button, is
       asked whether it lies under the button. */
    const coveredByPill = await page.evaluate(() => {
      const host = document.querySelector("#ftPanel").closest("[data-xft-host]");
      const pill = document.querySelector(".xft-reopen");
      if (!pill || pill.hidden || !document.body.classList.contains("locked")) return [];
      const pr = pill.getBoundingClientRect();
      const seen = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n); if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false; } return true; };
      return [...document.body.querySelectorAll("*")].filter((e) => !e.children.length && e !== pill && !host.contains(e) &&
        (e.textContent || "").trim() && seen(e) && (() => {
          /* WHAT IS SHOWN, NOT WHERE IT IS LAID OUT: a box that clips its
             contents (overflow other than visible) hides whatever runs past
             its edge, so the element is cut to every such box above it. */
          const r = e.getBoundingClientRect();
          let l = r.left, t = r.top, rt = r.right, b = r.bottom;
          for (let n = e.parentElement; n && n !== document.documentElement; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
            const c = n.getBoundingClientRect();
            l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom);
          }
          return rt > l && b > t && l < pr.right && rt > pr.left && t < pr.bottom && b > pr.top; })())
        .map((e) => e.tagName.toLowerCase() + "." + String(e.className).split(" ")[0] + " " + JSON.stringify((e.textContent || "").trim().slice(0, 12)));
    });
    t(`${label}: and on a locked screen that button covers nothing of the game`, coveredByPill.length === 0,
      coveredByPill.slice(0, 4).join("; ") || "nothing under it");
    if (shut.pill) await page.click(".xft-reopen");
    await wait(250);
    const back = await page.evaluate(() => {
      const host = document.querySelector("#ftPanel").closest("[data-xft-host]");
      const pill = document.querySelector(".xft-reopen");
      return { shown: getComputedStyle(host).visibility === "visible", pillGone: !pill || pill.hidden };
    });
    t(`${label}: and "Full time" brings it back, the button gone again`, back.shown && back.pillGone, JSON.stringify(back));
  }
  t(`${label}: this game's Full Time box is named for the reach check below`, !!FT_BOX[id], id);
  if (FT_BOX[id]) await reachCheck(page, label, FT_BOX[id], "Full Time", "#ftPanel");
  /* AND ON A PHONE, SHARE IS ON SCREEN WITHOUT SCROLLING. Under a board that
     stayed, HiLo's, Scrambled's and Vowels' panels had their score on the
     bottom edge and Share below it (the app's live re-shoot, 26 Sep 2026). */
  if (/^phone/.test(label)) {
    const share = await page.evaluate(() => {
      const b = document.querySelector("#ftPanel .xft-act .xft-primary");
      if (!b) return { there: false };
      const r = b.getBoundingClientRect();
      return { there: true, top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
    });
    t(`${label}: and Share is on screen without scrolling`,
      share.there && share.top >= 0 && share.bottom <= share.vh + 1, JSON.stringify(share));
  }
  if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${label}-fulltime.png`) });
}

/* CAN A FINGER GET THERE. Who Am I's Full Time was overflow:hidden for a day
   (a rule meant to let it scroll was outranked by a more specific one), and
   at 360x640 the foot of the result could not be reached -- while every check
   here was green, because they asked whether the PAGE scrolled, and a script
   can set scrollTop on a hidden box as easily as on one that scrolls (29 Sep
   2026). So this asks the question a finger asks, of the computed style: from
   the thing to be reached, up through every box that holds it, each box it
   sticks out of must be one that scrolls (overflow-y auto or scroll), and
   once one does, it is that box that must be reachable in turn -- up to the
   screen, which on a locked page does not scroll. Nothing is scrolled to find
   out.
   AS DRAWN, then MADE TALLER THAN THE SCREEN: a block twice the screen's
   height added at the foot of it, measured in the same task and taken away,
   so the question is asked of a result that overflows at every size -- a
   Full Time that fits proves nothing about the day it does not. The block's
   own height is reported and asserted, so a block that never landed cannot
   pass for one that did. Data only in, data only out: it runs in the page. */
function reachable({ sel, into, grow }) {
  const host = document.querySelector(sel);
  if (!host || !host.getBoundingClientRect().height) return { there: false };
  const pocket = document.querySelector(into || sel);
  if (!pocket || !host.contains(pocket)) return { there: false };
  const name = (e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + [...e.classList].map((c) => "." + c).join(""));
  let block = null;
  if (grow) {
    block = document.createElement("div");
    block.style.cssText = `display:block;flex:none;height:${Math.round(innerHeight * grow)}px`;
    pocket.appendChild(block);
  }
  const drawn = [...host.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.width > 0; });
  const edge = (pick) => drawn.reduce((a, b) => (pick(b.getBoundingClientRect(), a.getBoundingClientRect()) ? b : a));
  const low = block || (drawn.length ? edge((b, a) => b.bottom > a.bottom) : null);
  const high = drawn.length ? edge((b, a) => b.top < a.top) : null;
  const html = document.documentElement, body = document.body;
  /* The screen's own overflow is the root's, or the body's when the root's is
     visible (it is propagated), and a locked page sets it hidden. */
  const ov = (e) => getComputedStyle(e).overflowY;
  const screenScrolls = !/^(hidden|clip)$/.test(ov(html) !== "visible" ? ov(html) : ov(body));
  const walk = (el) => {
    let cur = el;
    const via = [];
    for (let n = el, a = el.parentElement; a && a !== html; n = a, a = a.parentElement) {
      /* A fixed box is held by the screen, not by the boxes it sits in. */
      if (getComputedStyle(n).position === "fixed") break;
      if (a === body && ov(html) === "visible") continue;
      const oy = ov(a), r = a.getBoundingClientRect(), c = cur.getBoundingClientRect();
      if (/^(auto|scroll)$/.test(oy)) {
        if (a.scrollHeight > a.clientHeight + 1) via.push(name(a));
        cur = a;
      } else if (/^(hidden|clip)$/.test(oy) && (c.bottom > r.bottom + 1 || c.top < r.top - 1)) {
        return { cut: `${name(a)} is overflow-y:${oy}`, via };
      }
    }
    const c = cur.getBoundingClientRect();
    if (c.bottom > innerHeight + 1 || c.top < -1) {
      if (!screenScrolls) return { cut: "the screen, which is locked", via };
      via.push("the page");
    }
    return { cut: null, via };
  };
  const out = {
    there: true, grew: block ? Math.round(block.getBoundingClientRect().height) : null, want: grow ? Math.round(innerHeight * grow) : null,
    low: low ? walk(low) : { cut: "nothing drawn", via: [] }, high: high ? walk(high) : { cut: "nothing drawn", via: [] },
    locked: body.classList.contains("locked"), pageScroll: html.scrollHeight - innerHeight,
  };
  if (block) block.remove();
  return out;
}
const reachSay = (r) => !r.there ? "not drawn" :
  `foot ${r.low.cut ? "CUT: " + r.low.cut : "reached"}${r.low.via.length ? " via " + r.low.via.join(" > ") : ""}; ` +
  `head ${r.high.cut ? "CUT: " + r.high.cut : "reached"}${r.grew !== null ? `; block ${r.grew}px of ${r.want}` : ""}; locked ${r.locked}, page scroll ${r.pageScroll}`;
/* A panel meant to scroll in itself: whole as drawn -- EVERYTHING in the box
   named, not only the part the block goes into: Friends' sources sit beside
   #ftPanel in #screenDone, not in it -- and when made too tall,
   reached by scrolling a box that scrolls. On a locked screen that box is
   inside it and the page does not move; a page that is not locked (Lightning's
   result, a size that fell back to scrolling, the crossword with its own lock)
   may be the box, and the walk has already asked whether the screen scrolls. */
async function reachCheck(page, label, sel, what, into = sel) {
  const as = await page.evaluate(reachable, { sel, into, grow: 0 });
  t(`${label}: ${what} as drawn -- every part of it can be reached by a finger`,
    as.there && !as.low.cut && !as.high.cut, reachSay(as));
  const tall = await page.evaluate(reachable, { sel, into, grow: 2 });
  t(`${label}: ${what} made taller than the screen can be scrolled to its foot (every box it overflows is overflow-y auto or scroll), and a locked page does not move`,
    tall.there && tall.grew >= tall.want - 1 && !tall.low.cut && !tall.high.cut && tall.low.via.length > 0 &&
      (!tall.locked || (tall.pageScroll <= 1 && !tall.low.via.includes("the page"))), reachSay(tall));
}

async function announcedCheck(page, label) {
  const n = await page.evaluate(() => window.__ft);
  t(`${label}: Full Time is announced once it shows, without scrolling to the foot of it`, n >= 1, `${n} announcement(s)`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/* WAIT FOR THE PAGE, NOT FOR A NUMBER OF MILLISECONDS, wherever the page says
   when it is done: the room check that follows a kick-off or a resize turns
   body.locked on or off, a reveal marks its tile, a fit writes the clue's
   size, a permalink's request reaches the server. A fixed pause loses that
   race on a loaded machine (Grid's journey suite, 24 Sep 2026). Each signal
   is false before the thing starts, so it cannot be met by the state it is
   waiting to see change. The deadline is the guard against a wait that
   cannot end: a condition that never comes true returns false, and the
   assertion after it fails as it always would have, rather than the run
   crashing and naming no check.
   WHERE A PAUSE STAYS FIXED it is one of two things: a check that something
   does NOT happen (nothing unlocks, nothing moves), which no condition can
   wait for; or a room check that changes nothing a condition could see --
   the page stays locked either way -- so there is no "done" to wait on. */
const until = (page, fn, arg = null, ms = 10000) =>
  page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const untilHere = async (ok, ms = 10000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await wait(20);
  return ok();
};
const isLocked = () => document.body.classList.contains("locked");
const isUnlocked = () => !document.body.classList.contains("locked");
/* A fit that shrinks text writes the element's inline size, so its style
   attribute changing is the fit having run -- watched from BEFORE the resize,
   so a size left by an earlier fit cannot pass for this one. */
const watchStyle = (page, id) => page.evaluate((i) => {
  window.__lockTestStyled = false;
  new MutationObserver(() => { window.__lockTestStyled = true; })
    .observe(document.getElementById(i), { attributes: true, attributeFilter: ["style"] });
}, id);
const styleWritten = () => window.__lockTestStyled === true;

async function open(game, board, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  /* The board, pinned: the sample the day would pick depends on the date, and
     a check whose board changes with the calendar passes or fails by date. */
  await page.route("**" + game.api + "*", (route) => {
    const u = new URL(route.request().url());
    u.searchParams.set("no", String(board));
    route.fallback({ url: u.href });
  });
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#homeDaily");
  await page.waitForSelector("#pitch .slot", { timeout: 10000 });
  /* The landing is not locked; the pitch is drawn in the same task that
     queues its room check, so body.locked is that check having run. */
  await until(page, isLocked);
  return { page, context };
}

/* THE OLD-LINK BANNER, on a locked screen and off one. It is the shared
   chrome's, inserted under the bar when a page is opened at an old board, and
   every pixel of it is a pixel the board does not get: as a sentence it took
   114px of a 412x860 phone. Locked, it must be one line with the short
   wording; on a page that scrolls, the sentence. Raised here through the
   chrome's own public call, exactly as each game raises it. */
async function bannerCheck(page, gameId, label, okFn, sayFn, measureFn) {
  const b = await page.evaluate(async (g) => {
    window.XIChrome.permalink.aged(g, 4);
    dispatchEvent(new Event("resize"));
    /* Stays fixed: working, the room check this queues leaves the page locked,
       so nothing changes that a condition could wait on. */
    await new Promise((r) => setTimeout(r, 400));
    const box = document.querySelector(".xic-aged");
    const vis = (sel) => { const e = box && box.querySelector(sel); return !!e && getComputedStyle(e).display !== "none"; };
    return { there: !!box, h: box ? Math.round(box.getBoundingClientRect().height) : 0,
      short: vis(".xic-aged-short"), long: vis(".xic-aged-long"),
      text: box ? (box.querySelector(".xic-aged-short") || {}).textContent : "" };
  }, gameId);
  const m = await page.evaluate(measureFn);
  t(`${label}: an old-link banner on the locked screen is one short line, and the screen still fits`,
    b.there && b.short && !b.long && b.h <= 50 && /4 days old/.test(b.text || "") && okFn(m), JSON.stringify(b) + " | " + sayFn(m));
}
async function bannerOffLock(page, gameId, label) {
  const b = await page.evaluate(async (g) => {
    window.XIChrome.permalink.aged(g, 4);
    /* Stays fixed: part of the check is that the landing does NOT lock. */
    await new Promise((r) => setTimeout(r, 200));
    const box = document.querySelector(".xic-aged");
    const vis = (sel) => { const e = box && box.querySelector(sel); return !!e && getComputedStyle(e).display !== "none"; };
    return { locked: document.body.classList.contains("locked"), short: vis(".xic-aged-short"), long: vis(".xic-aged-long") };
  }, gameId);
  t(`${label}: and on the landing, which scrolls, it is the full sentence`, !b.locked && b.long && !b.short, JSON.stringify(b));
}

/* HOW TO PLAY, MID-GAME. The bar's link goes to #how, which a locked screen
   hides with the rest of the landing -- so it did nothing mid-game until it
   opened as a panel over the game. It must open inside the screen, leave the
   page unscrolled and locked under it, and close again from its own link. */
async function howCheck(page, label) {
  const opened = await page.evaluate(async () => {
    location.hash = "#how";
    /* Stays fixed, both ways: :target opens and closes the panel at once, and
       the pause is for whatever the hash change sets off -- the check is that
       it neither unlocks nor scrolls the page. */
    await new Promise((r) => setTimeout(r, 250));
    const h = document.getElementById("how"), r = h.getBoundingClientRect();
    return { shown: getComputedStyle(h).display !== "none", top: Math.round(r.top), bottom: Math.round(r.bottom),
      vh: innerHeight, back: !!h.querySelector(".how-back") && getComputedStyle(h.querySelector(".how-back")).display !== "none",
      locked: document.body.classList.contains("locked"), scroll: document.documentElement.scrollHeight - innerHeight };
  });
  t(`${label}: "How to play" opens over the locked game, inside the screen, with a way back`,
    opened.shown && opened.top >= 0 && opened.bottom <= opened.vh + 1 && opened.back && opened.locked && opened.scroll <= 1,
    JSON.stringify(opened));
  await reachCheck(page, label, "#how", '"How to play"');
  const closed = await page.evaluate(async () => {
    document.querySelector("#how .how-back").click();
    await new Promise((r) => setTimeout(r, 250));
    return { shown: getComputedStyle(document.getElementById("how")).display !== "none",
      locked: document.body.classList.contains("locked") };
  });
  t(`${label}: and "Back to the game" closes it`, !closed.shown && closed.locked, JSON.stringify(closed));
}

const ok = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && m.overlaps === 0 && m.spill === 0 && m.clipped === 0
  && m.spread[0] <= 1 && m.spread[1] <= 1;
const say = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, overlaps ${m.overlaps}, spill ${m.spill}, clipped ${m.clipped}, tile ${m.tile} (spread ${m.spread}), pitch ${m.pitchH}`;

/* LOCK_ONLY=<id> narrows a run to one game, for proving a sabotage fast. */
const ONLY = process.env.LOCK_ONLY || "";
for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "pitch" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    for (const board of game.boards) {
      const { page, context } = await open(game, board, vp);
      const m = await page.evaluate(measure);
      t(`${vp[0]} board ${board}: locked, no scroll, ${game.tiles || 11} tiles of one size, none overlapping or off the board`,
        ok(m) && m.tiles === (game.tiles || 11), say(m));
      if (vp[2]) {
        t(`${vp[0]} board ${board}: the keys are up and the answer row sits above them`,
          m.osk !== null && m.entryBottom !== null && m.entryBottom <= m.osk + 1, `entry ${m.entryBottom}, keys ${m.osk}`);
      }
      await context.close();
    }
  }

  console.log(`\n${id}: typing, and the bench`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { page, context } = await open(game, game.boards[0], vp);
    const bench = await page.$eval("#benchRow", (b) => ({ hidden: b.hidden, shown: getComputedStyle(b).display !== "none" }));
    t(`${vp[0]}: a hidden bench is not drawn (display:flex once beat [hidden] here)`,
      bench.hidden && !bench.shown, JSON.stringify(bench));
    /* Letters a tile can supply, typed one at a time as a player would: the
       lifted line fills on the tiles that could hold them, and the page must
       not unlock under the player's thumb. */
    const word = await page.$eval("#pitch .slot .letters", (e) => e.textContent.replace(/[^A-Z]/g, "").slice(0, 4));
    for (const ch of word) { await page.type("#answer", ch); await wait(80); }
    /* Stays fixed: the check is that typing does NOT unlock the page. */
    await wait(300);
    const m = await page.evaluate(measure);
    t(`${vp[0]}: typing "${word}" keeps the page locked and every card whole`, ok(m), say(m));
    await context.close();
  }

  /* PICKING A TILE DOES NOT MOVE THE BOARD. The owner, 25 Sep 2026: "on
     scrambled if i select a name the sizing changes" (and Vowels the same):
     the bench and the echo took rows of the screen, and the pitch lost a third
     of its height on every pick. Picked by a real tap, top row and bottom row:
     the cards keep their size, the bench is on screen over the pitch, and it
     does not cover the tile it is for. */
  console.log(`\n${id}: picking a tile`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await open(game, game.boards[0], vp);
    const size = () => page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect();
      const tiles = [...document.querySelectorAll("#pitch .slot")].map(r);
      return { h: Math.round(tiles[0].height), w: Math.round(tiles[0].width), pitch: Math.round(r(document.getElementById("pitch")).height),
        scroll: document.documentElement.scrollHeight - innerHeight, locked: document.body.classList.contains("locked") };
    });
    const before = await size();
    for (const which of ["top", "bottom"]) {
      const at = await page.evaluate((w) => {
        const tiles = [...document.querySelectorAll("#pitch .slot:not(.solved)")];
        tiles.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const el = w === "top" ? tiles[0] : tiles[tiles.length - 1];
        const q = el.getBoundingClientRect();
        return { x: q.left + q.width / 2, y: q.top + q.height / 2, slot: el.dataset.slot };
      }, which);
      if (vp[2]) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
      /* Stays fixed: the pick marks its tile at once, before the room check it
         queues, and the check is that the cards do NOT change size. */
      await wait(400);
      const after = await size();
      const bench = await page.evaluate((slot) => {
        const r = (e) => e.getBoundingClientRect();
        const b = document.getElementById("benchRow"), p = document.getElementById("pitch");
        const tile = document.querySelector(`#pitch .slot[data-slot="${slot}"]`);
        const br = r(b), pr = r(p), tr = r(tile);
        return { shown: !b.hidden && getComputedStyle(b).display !== "none",
          overPitch: br.top >= pr.top - 1 && br.bottom <= pr.bottom + 1,
          clearOfTile: br.bottom <= tr.top + 1 || br.top >= tr.bottom - 1,
          picked: tile.classList.contains("picked") };
      }, at.slot);
      t(`${vp[0]}: picking a ${which}-row tile leaves every card its size and the page locked`,
        after.locked && after.scroll <= 1 && Math.abs(after.h - before.h) <= 1 && Math.abs(after.w - before.w) <= 1 && Math.abs(after.pitch - before.pitch) <= 1,
        `before ${JSON.stringify(before)} after ${JSON.stringify(after)}`);
      t(`${vp[0]}: and its bench is over the pitch, clear of the tile it is for`,
        bench.picked && bench.shown && bench.overPitch && bench.clearOfTile, JSON.stringify(bench));
      await page.evaluate(() => document.getElementById("benchClose").click());
      /* Stays fixed: the bench goes at once, before the room check it queues,
         which keeps the page locked when it works. */
      await wait(200);
    }
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { page, context } = await open(game, game.boards[0], vp);
    await bannerCheck(page, id, vp[0], ok, say, measure);
    await context.close();
  }
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1][1], hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
    await bannerOffLock(page, id, VIEWPORTS[1][0]);
    await context.close();
  }
  {
    const { page, context } = await open(game, game.boards[0], VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await open(game, game.boards[0], VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".slot .pos,.slot .enum{font-size:40px!important}.slot .letters{font-size:60px!important;min-width:200px}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("text too large to fit unlocks the page rather than cutting it off", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await open(game, game.boards[0], vp);
    page.on("dialog", (d) => d.accept());
    for (let i = 0; i < 11; i++) {
      const open = await page.$$eval("#pitch .slot:not(.solved):not(.given)", (els) => els.map((e) => e.dataset.slot));
      if (!open.length) break;
      /* Short and caught: a click something else intercepts is the board
         being wrong, which the checks below report; left to throw it killed
         the suite and named nothing (25 Sep 2026). */
      try {
        await page.click(`#pitch .slot[data-slot="${open[0]}"]`, { timeout: 3000 });
        await page.click("#buyName", { timeout: 3000 });
      } catch (e) { break; }
      /* The reveal goes to the server; its tile is marked when it lands. */
      await until(page, (s) => {
        const e = document.querySelector(`#pitch .slot[data-slot="${s}"]`);
        return !e || e.matches(".solved, .given") || document.body.classList.contains("fulltime");
      }, open[0]);
    }
    /* UNTIL FULL TIME HAS LANDED, not a fixed pause: under a full run's load
       the last reveal was still settling at 600ms and the page was measured
       mid-change (25 Sep 2026). A ceiling of ten seconds, then the lock check
       has had its frame. */
    /* A wait that never ends is this check failing, not the suite crashing:
       a crash names no check, and the prover read it as a pass (25 Sep 2026). */
    await page.waitForFunction(() => document.body.classList.contains("fulltime") &&
      !document.getElementById("screenResults").hidden, null, { timeout: 10000 }).catch(() => {});
    /* Stays fixed: Full Time's room check keeps the page locked when it works,
       so it changes nothing to wait on; this is its frame to run in. */
    await wait(600);
    const m = await page.evaluate(measure);
    t(`${vp[0]}: Full Time is locked, the board stays and nothing scrolls`,
      m.fulltime && ok(m), say(m));
    await announcedCheck(page, vp[0]);
    t(`${vp[0]}: and the result is a panel inside the screen`,
      !!m.results && m.results[0] >= 0 && m.results[1] <= m.vh + 1, JSON.stringify(m.results));
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a quiz ---------------------------------------------------------------- */
function measureQuiz() {
  const rect = (e) => e.getBoundingClientRect();
  const game = document.getElementById("screenGame");
  const clue = document.getElementById("clue");
  const vis = (e) => e && getComputedStyle(e).display !== "none";
  const offscreen = [...document.querySelectorAll("#options .option, #passQuestion, .scoreCluster, .matchHead")]
    .filter(vis).filter((e) => { const r = rect(e); return r.top < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).length;
  const results = document.getElementById("screenResults");
  /* THE SCREEN IS FILLED. Locked is not the same as fitted: the first build
     locked the page with the clue held at its own height, and a quarter of a
     phone sat empty under the score (seen on the Play build, 24 Sep 2026). */
  /* To the last thing DRAWN: the score boxes were the foot of the screen
     until the family's top bar took the score, 25 Sep 2026, and a hidden box
     has no bottom to measure from. */
  const drawn = game.hidden ? [] : [...game.children].filter((e) => vis(e) && rect(e).height > 0);
  const lastBottom = drawn.length ? Math.max(...drawn.map((e) => rect(e).bottom)) : 0;
  const deadSpace = drawn.length ? Math.round(rect(game).bottom - (parseFloat(getComputedStyle(game).paddingBottom) || 0) - lastBottom) : 0;
  return {
    locked: document.body.classList.contains("locked"),
    fulltime: document.body.classList.contains("fulltime"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    deadSpace,
    clueCut: !game.hidden && clue.scrollHeight > clue.clientHeight + 1,
    screenCut: !game.hidden && game.scrollHeight > game.clientHeight + 1,
    clueLen: clue.textContent.length, clueSize: getComputedStyle(clue).fontSize,
    options: document.querySelectorAll("#options .option").length,
    optionSize: vis(document.querySelector(".option")) ? getComputedStyle(document.querySelector(".option")).fontSize : "-",
    optionH: vis(document.querySelector(".option")) ? Math.round(rect(document.querySelector(".option")).height) : 0,
    offscreen,
    results: results && !results.hidden ? [Math.round(rect(results).top), Math.round(rect(results).bottom), results.scrollHeight > results.clientHeight] : null,
    vh: innerHeight,
  };
}
const quizOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && !m.clueCut && !m.screenCut && m.offscreen === 0 && m.options === 4
  && m.deadSpace <= 24;
const quizSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, clue ${m.clueLen} chars at ${m.clueSize}${m.clueCut ? " CUT" : ""}, options ${m.options} at ${m.optionSize} (${m.optionH}px), off screen ${m.offscreen}, empty below ${m.deadSpace}px${m.screenCut ? ", screen overflows" : ""}`;

async function openQuiz(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#kickOff");
  await page.waitForSelector("#options .option", { timeout: 10000 });
  /* The round is shown and its first question served in one task, which
     queues the one room check that locks it. */
  await until(page, isLocked);
  return { page, context };
}
/* Answer the question on screen and wait for the next one (or Full Time). */
async function answerOne(page) {
  const before = await page.$eval("#progress", (e) => e.textContent);
  await page.click("#options .option:not([disabled])");
  await page.waitForFunction((b) => !document.getElementById("screenResults").hidden ||
    (document.getElementById("progress").textContent !== b && document.querySelector("#options .option:not([disabled])")), before, { timeout: 15000 });
  /* Stays fixed: the new clue's fit keeps the page locked, so it has no
     "done" to wait on; this is its frame to run in. */
  await wait(300);
}

for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "quiz" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openQuiz(game, vp);
    const long = await page.evaluate(measureQuiz);
    t(`${vp[0]}: the longest clue -- locked, no scroll, clue whole, four options and the controls on screen`,
      quizOk(long) && long.clueLen >= 140, quizSay(long));
    /* And nothing said about Full Time while the game is being played: the
       landing's fill and a hidden results panel announce nothing. */
    const early = await page.evaluate(() => window.__ft);
    t(`${vp[0]}: in play, Full Time has not been announced`, early === 0, `${early} announcement(s)`);
    /* The next question, shorter, on the same screen: the clue's size is set
       afresh per question, not left at whatever the long one needed. */
    await answerOne(page);
    const next = await page.evaluate(measureQuiz);
    t(`${vp[0]}: the next, shorter clue -- the same, and no smaller than the long one`,
      quizOk(next) && next.clueLen < long.clueLen && parseFloat(next.clueSize) >= parseFloat(long.clueSize), quizSay(next));
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { page, context } = await openQuiz(game, vp);
    await bannerCheck(page, id, vp[0], quizOk, quizSay, measureQuiz);
    await context.close();
  }
  {
    const { page, context } = await openQuiz(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openQuiz(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".option{font-size:44px!important;padding:40px!important}.clue{min-height:500px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("a question too large to fit unlocks the page rather than cutting it off", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    /* THE FIT, made to work. The longest clue in the fixture fits at its
       stylesheet size at every size above, so none of those checks needs the
       shrink at all. Here the clue starts far too big for its box: the page
       must bring it down until it is whole, and stay locked while it does. */
    await watchStyle(page, "clue");
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-huge-clue";
      st.textContent = "body.locked .clue{font-size:72px}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, styleWritten);
    const fitted = await page.evaluate(() => {
      const c = document.getElementById("clue");
      return { locked: document.body.classList.contains("locked"), cut: c.scrollHeight > c.clientHeight + 1,
        size: parseFloat(getComputedStyle(c).fontSize) };
    });
    t("a clue too big for its box is brought down until it is whole, and the page stays locked",
      fitted.locked && !fitted.cut && fitted.size < 72, JSON.stringify(fitted));
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openQuiz(game, vp);
    for (let i = 0; i < 11; i++) {
      if (!(await page.$eval("#screenResults", (e) => e.hidden))) break;
      await answerOne(page);
    }
    /* Stays fixed: Full Time's room check keeps the page locked when it works. */
    await wait(500);
    const m = await page.evaluate(measureQuiz);
    t(`${vp[0]}: Full Time is locked and the page does not scroll`,
      m.fulltime && m.locked && m.scrollY <= 1 && m.scrollX <= 1, `fulltime ${m.fulltime}, locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}`);
    await announcedCheck(page, vp[0]);
    t(`${vp[0]}: and the result is a panel inside the screen, scrolling in itself`,
      !!m.results && m.results[0] >= 0 && m.results[1] <= m.vh + 1, JSON.stringify(m.results));
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a sixty-second run --------------------------------------------------
   Lightning Round XI: Friends is a quiz screen -- a clue and four options --
   so it is measured with measureQuiz and held to quizOk. What differs is how
   it opens (a mode, not a kick-off), how a question ends (the next arrives
   with the verdict) and how the run ends (the clock, which a wrong pick runs
   down three seconds at a time -- so the test gets to the end by missing). */
async function openLightning(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#playDaily");
  await page.waitForSelector("#options .option", { timeout: 10000 });
  await until(page, isLocked);
  return { page, context };
}
/* Pick one on purpose and wait for the next question (or the result). */
async function lightningPick(page, right) {
  const before = await page.$eval("#clue", (e) => e.textContent);
  await page.evaluate(({ want, right }) => {
    const bs = [...document.querySelectorAll("#options .option:not([disabled])")];
    const b = bs.find((x) => (x.textContent === right) === want);
    if (b) b.click();
  }, { want: right, right: LR_RIGHT });
  await page.waitForFunction((b) => !document.getElementById("screenResults").hidden ||
    (document.getElementById("clue").textContent !== b && document.querySelector("#options .option:not([disabled])")),
    before, { timeout: 15000 });
  await wait(300);
}

for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "lightning" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openLightning(game, vp);
    const long = await page.evaluate(measureQuiz);
    t(`${vp[0]}: the longest clue -- locked, no scroll, clue whole, four options on screen`,
      quizOk(long) && long.clueLen >= 180, quizSay(long));
    await lightningPick(page, true);
    const next = await page.evaluate(measureQuiz);
    t(`${vp[0]}: the next, shorter clue -- the same, and no smaller than the long one`,
      quizOk(next) && next.clueLen < long.clueLen && parseFloat(next.clueSize) >= parseFloat(long.clueSize), quizSay(next));
    await context.close();
  }

  {
    const { page, context } = await openLightning(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openLightning(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".option{font-size:44px!important;padding:40px!important}.clue{min-height:500px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    t("a question too large to fit unlocks the page rather than cutting it off", await page.evaluate(isUnlocked));
    await page.evaluate(() => { document.getElementById("lock-test-big").remove(); dispatchEvent(new Event("resize")); });
    await until(page, isLocked);
    t("and relocks when it goes", await page.evaluate(isLocked));
    await watchStyle(page, "clue");
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-huge-clue";
      st.textContent = "body.locked .clue{font-size:72px}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, styleWritten);
    const fitted = await page.evaluate(() => {
      const c = document.getElementById("clue");
      return { locked: document.body.classList.contains("locked"), cut: c.scrollHeight > c.clientHeight + 1,
        size: parseFloat(getComputedStyle(c).fontSize) };
    });
    t("a clue too big for its box is brought down until it is whole, and the page stays locked",
      fitted.locked && !fitted.cut && fitted.size < 72, JSON.stringify(fitted));
    await context.close();
  }

  console.log(`\n${id}: the end of the run`);
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openLightning(game, vp);
    /* WHAT THE PLAY COUNT IS TOLD (v001h): elapsed was a constant 0 on every
       Lightning row until 5 Oct 2026. Read off the wire, as it is sent. */
    const playEnds = [];
    page.on("request", (rq) => {
      if (!rq.url().includes("/api/play") || rq.method() !== "POST") return;
      try { const b = JSON.parse(rq.postData() || "{}"); if (b.event === "end") playEnds.push(b); } catch (e) {}
    });
    await lightningPick(page, true);
    /* A MISS SHOWS THE ANSWER AT ONCE (the owner, 29 Sep 2026, reversing the
       28 Sep hold): the pick red, the right option green, and what it cost
       said at the clock. Read in the one-second look, before the next. */
    const miss = await page.evaluate(async (right) => {
      const b = [...document.querySelectorAll("#options .option:not([disabled])")].find((x) => x.textContent !== right);
      b.click();
      const start = Date.now();
      while (!b.classList.contains("wrong") && Date.now() - start < 5000) await new Promise((r) => setTimeout(r, 20));
      const lit = [...document.querySelectorAll("#options .option.right")];
      const tag = document.getElementById("penalty");
      return { marked: b.classList.contains("wrong"), lit: lit.length, litIsRight: lit.length === 1 && lit[0].textContent === right,
        cost: tag ? tag.textContent : "", look: document.getElementById("lookBar").classList.contains("on") };
    }, LR_RIGHT);
    t(`${vp[0]}: a miss goes red, the right answer green at once, the cost at the clock and the look filling`,
      miss.marked && miss.litIsRight && /^−[0-9]+s/.test(miss.cost) && miss.look, JSON.stringify(miss));
    /* Misses until the clock runs out: at two seconds off and a one-second look
       each, about thirty fill the ninety seconds, and never more than forty-six
       (one right, then ninety seconds in two-second penalties). */
    await wait(1200);
    for (let i = 0; i < 50; i++) {
      if (!(await page.$eval("#screenResults", (e) => e.hidden))) break;
      await lightningPick(page, false);
    }
    await page.waitForFunction(() => !document.getElementById("screenResults").hidden, null, { timeout: 15000 });
    await wait(300);
    const end = await page.evaluate(() => ({
      locked: document.body.classList.contains("locked"),
      scrollX: document.documentElement.scrollWidth - innerWidth,
      /* The family's Full Time panel: the ring says "score of tried", the
         boxes are the run, and the folded answers name what was missed. */
      score: (() => {
        const ring = document.querySelector("#ftPanel .xft-ring");
        return ring ? ring.getAttribute("aria-label").split(" of ")[0] : null;
      })(),
      marks: document.querySelectorAll("#ftPanel .xft-b").length,
      missed: document.querySelectorAll("#ftPanel .xft-a-was").length,
      named: [...document.querySelectorAll("#ftPanel .xft-a.r")].every((li) => {
        const w = li.querySelector(".xft-a-was");
        return !!w && w.textContent.replace(/^s*—s*/, "").length > 0;
      }),
    }));
    t(`${vp[0]}: the run ends on the clock, and the result is a page that reads rather than a locked screen`,
      !end.locked && end.scrollX <= 1 && end.score === "1" && end.marks >= 10 && end.marks <= 46, JSON.stringify(end));
    t(`${vp[0]}: and now, after the whistle, every miss is listed with its answer`,
      end.missed === end.marks - 1 && end.named, JSON.stringify(end));
    const told = playEnds.find((x) => x.completed);
    t(`${vp[0]}: the play count is told the seconds played, what the misses cost and how many were answered, as its total`,
      !!told && told.elapsed > 0 && told.elapsed <= 90 && told.total === end.marks && !!told.detail
        && told.detail.answered === end.marks && told.detail.lostSecs > 0
        && Math.abs(told.elapsed + told.detail.lostSecs + told.detail.leftSecs - 90) <= 2,
      JSON.stringify(told && { elapsed: told.elapsed, total: told.total, detail: told.detail, marks: end.marks }));
    await reachCheck(page, vp[0], FT_BOX[id], "the result", "#ftPanel");
    await context.close();
  }
}

/* ---- a slider ------------------------------------------------------------- */
function measureSlider() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
  const stage = document.querySelector("#screenGame .stage");
  const q = document.getElementById("q");
  const offscreen = [...document.querySelectorAll("#lock, #narrow, #track, .board, #result")]
    .filter(vis).filter((e) => { const r = rect(e); return r.top < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).length;
  /* THE STAGE IS FILLED: what is below its last visible child is dead space. */
  const kids = [...stage.children].filter(vis);
  const last = kids.length ? Math.max(...kids.map((e) => rect(e).bottom)) : rect(stage).top;
  const pad = parseFloat(getComputedStyle(stage).paddingBottom) || 0;
  const ftCard = document.querySelector("#ft .ftCard");
  /* THE CONTROL HAS A SIZE. "On screen" was all this asked, and a track of
     0px width is on screen: the slider was 0px wide at every size from the
     lock's first release until found in the app (25 Sep 2026), with this
     suite green throughout. Before the lock the track must be most of the
     stage wide; after it, the result's markers must not sit on its figures,
     and the legend's rows must carry no fill of their own. */
  const track = document.getElementById("track");
  const trackW = vis(track) ? Math.round(rect(track).width) : null;
  const stageW = Math.round(rect(stage).width);
  const facts = document.querySelector("#result .rs-facts");
  const marks = [...document.querySelectorAll("#result .rs-answer, #result .rs-guess")].filter(vis);
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const markOverFacts = vis(facts) ? marks.filter((m) => hit(rect(m), rect(facts))).length : 0;
  const legendFilled = [...document.querySelectorAll("#result .rs-key li")].filter(vis)
    .filter((li) => { const bg = getComputedStyle(li).backgroundColor; return bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent"; }).length;
  return {
    trackW, stageW, markOverFacts, legendFilled,
    locked: document.body.classList.contains("locked"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    qCut: q.scrollHeight > q.clientHeight + 1,
    stageCut: stage.scrollHeight > stage.clientHeight + 1,
    qLen: q.textContent.length, qSize: getComputedStyle(q).fontSize,
    offscreen,
    deadSpace: Math.round(rect(stage).bottom - pad - last),
    result: vis(document.getElementById("result")),
    verdict: (document.getElementById("verdict").textContent || "").length > 0,
    q1: document.getElementById("lastOf") ? document.getElementById("lastOf").textContent : "",
    ft: vis(document.getElementById("ft")) && ftCard ? [Math.round(rect(ftCard).top), Math.round(rect(ftCard).bottom)] : null,
    vh: innerHeight,
  };
}
const sliderOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && !m.qCut && !m.stageCut && m.offscreen === 0 && m.deadSpace <= 24
  && (m.trackW === null || m.trackW >= Math.min(300, m.stageW * 0.6)) && m.markOverFacts === 0 && m.legendFilled === 0;
const sliderSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, question ${m.qLen} chars at ${m.qSize}${m.qCut ? " CUT" : ""}${m.stageCut ? ", stage overflows" : ""}, off screen ${m.offscreen}, empty below ${m.deadSpace}px, track ${m.trackW === null ? "hidden" : m.trackW + "px of " + m.stageW}${m.markOverFacts ? ", markers ON the figures" : ""}${m.legendFilled ? ", legend rows filled" : ""}`;

/* THE LONGEST QUESTION, made longer. The bank's longest question plus detail
   is 274 characters (measured 24 Sep 2026); the samples stop at 215. Every
   question of the board is padded to 290, in the response the page reads, so
   the lock is proved on something harder than a player is served. */
const PAD = " And a clause more, to make the question longer than any in the bank so far.";
async function openSlider(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.route("**/api/ballpark/daily*", async (route) => {
    const res = await fetchHere(route);
    const body = res.json;
    /* EVERY QUESTION, since 27 Sep 2026: the heaviest screen is now a
       question with the LAST ANSWER under it, which is question two onwards,
       so padding only the first proved the lock on the lightest one. */
    for (const q of (body && body.board && body.board.questions) || []) {
      while ((q.question + (q.detail || "")).length < 290) q.question += PAD;
      q.question = q.question.slice(0, 290 - (q.detail || "").length);
    }
    await route.fulfill({ status: res.status, headers: withoutLength(res.headers), json: body });
  });
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#homeDaily");
  await page.waitForFunction(() => (document.getElementById("q").textContent || "").length > 20, null, { timeout: 10000 });
  /* The game screen and its first question come up in one task, which
     queues the one room check that locks it. */
  await until(page, isLocked);
  return { page, context };
}
/* A guess and the lock, as a player makes them: the slider moved, then Lock
   it in, then the verdict in Your guess. Since 27 Sep 2026 the next question
   comes up by itself (the owner's approved sections mockup) and the result
   moves down into Last answer as it does -- so `settled` waits for that too. */
async function guessAndLock(page, settled) {
  /* A question that is up: the last verdict has moved on, or there is none. */
  await page.waitForFunction(() => !(document.getElementById("verdict").textContent || "").length
    || !document.getElementById("ft").hidden, null, { timeout: 10000 });
  await page.evaluate(() => {
    const s = document.getElementById("slider");
    s.value = String(Math.round((Number(s.min) + Number(s.max)) / 2));
    s.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForFunction(() => !document.getElementById("lock").disabled, null, { timeout: 5000 });
  await page.click("#lock");
  await page.waitForFunction(() => (document.getElementById("verdict").textContent || "").length > 0 || !document.getElementById("ft").hidden, null, { timeout: 10000 });
  /* Stays fixed: the result's room check keeps the page locked when it works. */
  await wait(300);
  if (!settled) return;
  await page.waitForFunction(() => (!document.getElementById("result").hidden && !(document.getElementById("verdict").textContent || "").length)
    || !document.getElementById("ft").hidden, null, { timeout: 10000 });
  await wait(300);
}

for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "slider" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openSlider(game, vp);
    const before = await page.evaluate(measureSlider);
    t(`${vp[0]}: a question past the bank's longest -- locked, no scroll, question whole, the track and the buttons on screen`,
      sliderOk(before) && before.qLen >= 285, sliderSay(before));
    await guessAndLock(page);
    const flash = await page.evaluate(measureSlider);
    /* AND ONLY THERE: the result moves down into Last answer as the next
       question comes up, not at the lock, so on the first lock Last answer is
       still empty rather than repeating the verdict above it. */
    t(`${vp[0]}: at the lock, the verdict shows in Your guess (and not yet in Last answer) and the screen still fits`,
      sliderOk(flash) && flash.verdict && !flash.result, sliderSay(flash) + (flash.result ? " | Last answer already drawn" : ""));
    await guessAndLock(page, true);
    const after = await page.evaluate(measureSlider);
    /* THE HEAVIEST SCREEN: the next question, with the last answer under it.
       The first lock above has already moved on to question two by now, so
       this is question three with question two's result. */
    t(`${vp[0]}: the next question comes up by itself with the last answer under it, and it all fits`,
      sliderOk(after) && after.result && !after.verdict && after.q1 === "Q2", sliderSay(after) + ` | last answer ${after.q1}`);
    await context.close();
  }

  /* A MOUSE POINTS, A FINGER SLIDES -- the owner, 27 Sep 2026. Real input,
     not synthetic events: the track takes pointer capture, which only a real
     pointer can give it. A finger through Chrome's own touch events (CDP), a
     mouse through Playwright's. And the bars the owner asked to be thicker. */
  console.log(`\n${id}: setting the guess, and the bars`);
  {
    const { page, context } = await openSlider(game, VIEWPORTS[1]);
    const cdp = await context.newCDPSession(page);
    const box = await page.evaluate(() => {
      const r = document.getElementById("slider").getBoundingClientRect();
      const tr = document.getElementById("track");
      return { x: r.left, y: r.top + r.height / 2, w: r.width,
        lo: Number(document.getElementById("slider").min), hi: Number(document.getElementById("slider").max),
        strip: Math.round(tr.getBoundingClientRect().height),
        bar: Math.round(parseFloat(getComputedStyle(tr, "::before").height)) };
    });
    const val = () => page.evaluate(() => Number(document.getElementById("slider").value));
    const frac = (v) => (v - box.lo) / (box.hi - box.lo);
    const touch = async (type, x) => cdp.send("Input.dispatchTouchEvent",
      { type, touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(x), y: Math.round(box.y) }] });
    t("phone: the bar is thick (28px or more) and the strip a finger lands on taller still (64px or more)",
      box.bar >= 28 && box.strip >= 64, JSON.stringify({ bar: box.bar, strip: box.strip }));
    await touch("touchStart", box.x + box.w * 0.3);
    await touch("touchEnd");
    const first = await val();
    t("phone: the first touch on a new question places the knob under the finger", Math.abs(frac(first) - 0.3) < 0.04, `${Math.round(frac(first) * 100)}% for a touch at 30%`);
    await touch("touchStart", box.x + box.w * 0.9);
    const held = await val();
    for (const f of [0.85, 0.8, 0.75]) await touch("touchMove", box.x + box.w * f);
    await touch("touchEnd");
    const slid = await val();
    t("phone: after that a touch does not jump the knob to the finger",
      Math.abs(frac(held) - frac(first)) < 0.02, `${Math.round(frac(held) * 100)}% on touching at 90%`);
    t("phone: and sliding the finger moves it by as much as the finger moved -- 15% left, 15% down",
      Math.abs((frac(first) - frac(slid)) - 0.15) < 0.04, `${Math.round(frac(first) * 100)}% to ${Math.round(frac(slid) * 100)}%`);
    await context.close();
  }
  {
    const { page, context } = await openSlider(game, VIEWPORTS[3]);
    const box = await page.evaluate(() => {
      const r = document.getElementById("slider").getBoundingClientRect();
      return { x: r.left, y: r.top + r.height / 2, w: r.width,
        lo: Number(document.getElementById("slider").min), hi: Number(document.getElementById("slider").max) };
    });
    const val = () => page.evaluate(() => Number(document.getElementById("slider").value));
    const frac = (v) => (v - box.lo) / (box.hi - box.lo);
    await page.mouse.click(box.x + box.w * 0.25, box.y);
    const a = await val();
    await page.mouse.click(box.x + box.w * 0.8, box.y);
    const b = await val();
    t("desktop: a click puts the knob where it lands, every time",
      Math.abs(frac(a) - 0.25) < 0.04 && Math.abs(frac(b) - 0.8) < 0.04, `${Math.round(frac(a) * 100)}%, then ${Math.round(frac(b) * 100)}%`);
    await guessAndLock(page, true);
    const rs = await page.evaluate(() => { const e = document.querySelector(".rs-track"); return e ? Math.round(e.getBoundingClientRect().height) : 0; });
    /* 22px SINCE 27 SEP 2026: the result is the compact Last answer now, a
       reminder under the next question, and the thick bar is the one being set
       (28px, checked above). */
    t("desktop: the last answer's bar is a bar, not a line (20px or more)", rs >= 20, rs + "px");
    /* And what sits on it still sits on it: the guess's ring on the bar's
       centre line, the answer's line across the whole bar. */
    const on = await page.evaluate(() => {
      const bar = document.querySelector(".rs-track").getBoundingClientRect();
      const g = document.querySelector(".rs-guess i").getBoundingClientRect();
      const a = document.querySelector(".rs-answer i").getBoundingClientRect();
      const mid = bar.top + bar.height / 2;
      return { guessOff: Math.round(g.top + g.height / 2 - mid), answerCrosses: a.top <= bar.top && a.bottom >= bar.bottom,
        bar: [Math.round(bar.top), Math.round(bar.bottom)], ans: [Math.round(a.top), Math.round(a.bottom)] };
    });
    t("desktop: the guess sits on the bar's centre and the answer's line crosses the whole bar",
      Math.abs(on.guessOff) <= 3 && on.answerCrosses, JSON.stringify(on));
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-desktop-result-bar.png`) });
    await context.close();
  }

  /* THE CLOCK STARTS ON THE FIRST TOUCH, OR TWO SECONDS IN -- the owner,
     27 Sep 2026: "b but with a 2 second cap". Read off the clock the page
     draws (#secs, whole seconds rounded up, so 20 until a full second has
     gone). Untouched it holds at 20 past the first second and has moved by
     four; touched at once it has moved within about a second and a half. */
  console.log(`\n${id}: the clock starts on the first touch, or two seconds in`);
  {
    const secs = (page) => page.evaluate(() => parseInt(document.getElementById("secs").textContent, 10));
    {
      const { page, context } = await openSlider(game, VIEWPORTS[3]);
      await wait(1000);
      const idle = await secs(page);
      await wait(3000);
      const capped = await secs(page);
      t("untouched, the clock has not started a second after the question appears", idle === 20, `${idle}s`);
      t("but it does not wait for ever: by four seconds the two-second cap has started it", capped >= 16 && capped <= 19, `${capped}s`);
      await context.close();
    }
    {
      const { page, context } = await openSlider(game, VIEWPORTS[3]);
      const box = await page.evaluate(() => { const r = document.getElementById("track").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(box.x, box.y);
      await wait(1500);
      const touched = await secs(page);
      t("a touch starts it at once", touched <= 19 && touched >= 17, `${touched}s a second and a half after the touch`);
      await context.close();
    }
  }

  console.log(`\n${id}: the old-link banner`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { page, context } = await openSlider(game, vp);
    await bannerCheck(page, id, vp[0], sliderOk, sliderSay, measureSlider);
    await context.close();
  }
  {
    const { page, context } = await openSlider(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openSlider(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".q small{font-size:60px!important}.big span{font-size:120px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("a question too large to fit unlocks the page rather than cutting it off", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await watchStyle(page, "q");
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.textContent = "body.locked .q{font-size:64px}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, styleWritten);
    const fitted = await page.evaluate(() => {
      const q = document.getElementById("q");
      return { locked: document.body.classList.contains("locked"), cut: q.scrollHeight > q.clientHeight + 1,
        size: parseFloat(getComputedStyle(q).fontSize) };
    });
    t("a question too big for its space is brought down until it is whole, and the page stays locked",
      fitted.locked && !fitted.cut && fitted.size < 64, JSON.stringify(fitted));
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openSlider(game, vp);
    for (let i = 0; i < 11; i++) {
      if (await page.$eval("#ft", (e) => !e.hidden)) break;
      await guessAndLock(page, true);
    }
    /* Stays fixed: Full Time's room check keeps the page locked when it works. */
    await wait(500);
    const m = await page.evaluate(measureSlider);
    t(`${vp[0]}: Full Time is locked, the page does not scroll, and the card is inside the screen`,
      m.locked && m.scrollY <= 1 && m.scrollX <= 1 && !!m.ft && m.ft[0] >= 0 && m.ft[1] <= m.vh + 1, sliderSay(m) + " | card " + JSON.stringify(m.ft));
    await announcedCheck(page, vp[0]);
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a duel --------------------------------------------------------------- */
function measureDuel() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
  const stage = document.querySelector("#screenGame .stage");
  const rows = document.getElementById("rows");
  const live = document.getElementById("live");
  const r = rect(rows);
  const liveBox = vis(live) ? rect(live) : null;
  const offscreen = [...document.querySelectorAll("#higher, #lower, #live, .dug .card:first-child")]
    .filter(vis).filter((e) => { const b = rect(e); return b.top < -1 || b.bottom > innerHeight + 1 || b.right > innerWidth + 1; }).length;
  const kids = [...stage.children].filter(vis);
  const last = kids.length ? Math.max(...kids.map((e) => rect(e).bottom)) : rect(stage).top;
  const pad = parseFloat(getComputedStyle(stage).paddingBottom) || 0;
  const results = document.getElementById("screenResults");
  const who = document.querySelector("#live .who");
  return {
    locked: document.body.classList.contains("locked"),
    fulltime: document.body.classList.contains("fulltime"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    stageCut: stage.scrollHeight > stage.clientHeight + 1,
    /* The live pair whole inside its panel: not scrolled past, not cut. */
    liveWhole: !liveBox || (liveBox.top >= r.top - 1 && liveBox.bottom <= r.bottom + 1),
    liveH: liveBox ? Math.round(liveBox.height) : 0,
    whoSize: who ? getComputedStyle(who).fontSize : "-",
    settled: document.querySelectorAll("#rows .duel.settled").length,
    offscreen,
    deadSpace: Math.round(rect(stage).bottom - pad - last),
    results: vis(results) ? [Math.round(rect(results).top), Math.round(rect(results).bottom)] : null,
    vh: innerHeight,
    /* The owner, 25 Sep 2026: "quite a bit of white space at the top ... the
       active box is massive compared to the answered ones". The gap from the
       ladder to the first thing under it, and a settled row's height beside
       the live pair's. */
    band: (() => { const l = document.querySelector("#screenGame .ladder"), f = rows.firstElementChild;
      return l && f && vis(l) ? Math.round(rect(f).top - rect(l).bottom) : null; })(),
    settledH: (() => { const d = document.querySelector("#rows .duel.settled"); return d ? Math.round(rect(d).height) : 0; })(),
    /* And no band at the other end: packing it from the top first moved the
       spare under the game, a third of the screen (in the app, 25 Sep 2026).
       Under the live pair to the question, and under the whole game. */
    underLive: (() => { const a = document.querySelector("#screenGame .ask"); return liveBox && vis(a) ? Math.round(rect(a).top - liveBox.bottom) : null; })(),
    underGame: Math.round(innerHeight - rect(document.querySelector("#screenGame .game")).bottom),
    boxes: ["#screenGame", "#screenGame .game", "#screenGame .stage", "#rows", ".dug"].map((q) => {
      const e = document.querySelector(q); return e ? q.split(" ").pop() + ":" + Math.round(rect(e).height) + "/" + e.scrollHeight : q + ":-";
    }).join(" "),
  };
}
const duelOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && !m.stageCut && m.liveWhole && m.offscreen === 0 && m.deadSpace <= 24;
const duelSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}${m.stageCut ? ", stage overflows" : ""}, live pair ${m.liveH}px${m.liveWhole ? "" : " NOT WHOLE"}, names at ${m.whoSize}, ${m.settled} settled, off screen ${m.offscreen}, empty below ${m.deadSpace}px${m.scrollY > 1 ? " [" + m.boxes + "]" : ""}`;

/* THE LONGEST OF EVERYTHING. Measured in the bank on 24 Sep 2026: a name of 41
   characters, a context line of 77, a category of 53 and a subtitle of 101.
   The served board is padded to those, in the response the page reads. */
const longest = (t, n, fill) => { let v = String(t || ""); while (v.length < n) v += fill; return v.slice(0, n); };
/* THE SAMPLE IS DATED FROM THE FAMILY'S FIRST DAY, before the oldest board on
   offer, so its two boards are put on the first two days that are. The route
   reads this same object: it runs in this process. */
{
  const { HL_SAMPLE_SCHEDULE: S } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "hl-sample.js")).href);
  Object.keys(S).sort().forEach((d, i) => { const id = S[d]; delete S[d]; S[dailyDayKey(FIRST_NO + i)] = id; });
}
async function openDuel(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.route("**/api/hilo/daily*", async (route) => {
    /* The samples hold two boards and usually nothing for today, so the
       first is served AS today's: the page plays it as the daily it opened for. */
    const u = new URL(route.request().url());
    u.search = "?no=" + FIRST_NO;
    const res = await fetchHere(route, u.href);
    const body = res.json;
    if (body && body.board) { body.day = body.today; body.no = body.todayNo; }
    const b = body && body.board;
    if (b) {
      b.category = longest(b.category, 53, " Club");
      b.subtitle = longest(b.subtitle, 101, " and more");
      for (const row of b.rows || b.chain || []) {
        if (row.name) row.name = longest(row.name, 41, "-Longname");
        if (row.context !== undefined) row.context = longest(row.context, 77, " and so on");
      }
    }
    await route.fulfill({ status: res.status, headers: withoutLength(res.headers), json: body });
  });
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#homeDaily");
  /* Today's board starts from the hero with no cover; a board from anywhere
     else waits on the cover's Kick off. Either way, play is on when the calls
     are live. */
  await page.waitForFunction(() => !document.getElementById("higher").disabled ||
    !document.getElementById("kickCover").classList.contains("hidden"), null, { timeout: 10000 });
  if (await page.$eval("#kickCover", (e) => !e.classList.contains("hidden"))) await page.click("#kickBtn");
  await page.waitForFunction(() => !document.getElementById("higher").disabled, null, { timeout: 10000 });
  /* Stays fixed: behind the cover the page is locked BEFORE the pair is
     live, so body.locked cannot say that the pair's own room check has run. */
  await wait(500);
  return { page, context };
}
/* One call, as a player makes it, and the next pair (or Full Time). */
async function callOne(page) {
  const before = await page.$$eval("#rows .duel.settled", (e) => e.length);
  await page.click("#higher");
  await page.waitForFunction((n) => document.querySelectorAll("#rows .duel.settled").length > n, before, { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById("screenResults").hidden ||
    !document.getElementById("nextRow").classList.contains("hidden") ||
    !document.getElementById("higher").disabled, null, { timeout: 10000 });
  if (await page.$eval("#nextRow", (e) => !e.classList.contains("hidden"))) await page.click("#nextBtn");
  /* Stays fixed: the call's room check keeps the page locked when it works. */
  await wait(300);
}

for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "duel" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openDuel(game, vp);
    const first = await page.evaluate(measureDuel);
    t(`${vp[0]}: the longest names -- locked, no scroll, the live pair whole, the calls and the clock on screen`,
      duelOk(first), duelSay(first));
    t(`${vp[0]}: the first call has no empty band above the live pair`,
      first.band !== null && first.band >= 0 && first.band <= 16, `gap under the ladder ${first.band}px`);
    t(`${vp[0]}: nor one below it: the live pair takes the spare, down to the question, and the game reaches the foot`,
      first.underLive !== null && first.underLive <= 24 && first.underGame <= 24, `under the pair ${first.underLive}px, under the game ${first.underGame}px`);
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${vp[0]}-first.png`) });
    for (let i = 0; i < 4; i++) await callOne(page);
    const later = await page.evaluate(measureDuel);
    t(`${vp[0]}: four calls later -- the settled rows scroll in their panel and the live pair is still whole`,
      duelOk(later) && later.settled >= 4, duelSay(later));
    await reachCheck(page, vp[0], "#rows", "the settled calls");
    /* Asked as a share of the screen, not against a settled row: this suite's
       names are padded to the bank's longest, so its settled rows run 126 to
       168px and a ratio passed the very 320px pair it exists to refuse. The
       owner's 280px pair was a third of the play area; this holds it under 30%
       of the screen. */
    t(`${vp[0]}: and the live pair takes 30% of the screen or less, in scale with the answered ones`,
      later.liveH > 0 && later.liveH <= later.vh * 0.3, `live ${later.liveH}px of ${later.vh}, settled ${later.settledH}px`);
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${vp[0]}-later.png`) });
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { page, context } = await openDuel(game, vp);
    await bannerCheck(page, id, vp[0], duelOk, duelSay, measureDuel);
    await context.close();
  }
  {
    const { page, context } = await openDuel(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openDuel(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".ask{font-size:60px!important}.cat{font-size:70px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("a board too large to fit unlocks the page rather than cutting it off", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openDuel(game, vp);
    for (let i = 0; i < 11; i++) {
      if (await page.$eval("#screenResults", (e) => !e.hidden)) break;
      await callOne(page);
    }
    /* Stays fixed: Full Time's room check keeps the page locked when it works. */
    await wait(600);
    const m = await page.evaluate(measureDuel);
    t(`${vp[0]}: Full Time is locked, the board stays and the page does not scroll`,
      m.fulltime && m.locked && m.scrollY <= 1 && m.scrollX <= 1, duelSay(m));
    await announcedCheck(page, vp[0]);
    t(`${vp[0]}: and the result is a panel inside the screen`,
      !!m.results && m.results[0] >= 0 && m.results[1] <= m.vh + 1, JSON.stringify(m.results));
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a codeword ----------------------------------------------------------- */
function measureCodeword() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
  const grid = document.getElementById("grid");
  const g = rect(grid);
  const n = Math.round(Math.sqrt(grid.children.length)) || 13;
  const card = grid.closest(".card");
  const keys = document.getElementById("keys");
  const offscreen = [...document.querySelectorAll("#grid, #keys, #check, #reveal, #key, .cw-clockcard")]
    .filter(vis).filter((e) => { const b = rect(e); return b.top < -1 || b.bottom > innerHeight + 1 || b.left < -1 || b.right > innerWidth + 1; }).length;
  const pad = parseFloat(getComputedStyle(card).paddingBottom) || 0;
  return {
    locked: document.body.classList.contains("locked"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    square: Math.abs(g.width - g.height) <= 2,
    /* Whole in the box that clips it. A phone board drawn the screen's width
       and panned stood half a row cut off at 412x860 on production (25 Sep
       2026): the board passed every check here while reading as broken. */
    whole: (() => { const bx = rect(grid.closest(".gridbox") || grid); return g.top >= bx.top - 1 && g.bottom <= bx.bottom + 1 && g.left >= bx.left - 1 && g.right <= bx.right + 1; })(),
    cell: Math.round(g.width / n),
    cardCut: card.scrollHeight > card.clientHeight + 1,
    offscreen,
    deadSpace: vis(keys) ? Math.round(rect(card).bottom - pad - rect(keys).bottom) : 0,
    /* THE PITCH IS THE CARD'S WIDTH, the width of the keys in it, not a
       square hugging the grid. The owner, 26 Sep 2026: "the width of the
       background should be the width of the other elements". How far its two
       edges sit from the card's content edges, in px. */
    pitchOff: (() => {
      const p = document.querySelector("#grid")?.parentElement?.querySelector(".pitch-bg");
      if (!p) return 999;
      const cs = getComputedStyle(card), c = rect(card), b = rect(p);
      const left = c.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
      const right = c.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
      return Math.round(Math.max(Math.abs(b.left - left), Math.abs(b.right - right)));
    })(),
    vh: innerHeight,
  };
}
const cwOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && m.square && m.whole && m.cell >= 18 && !m.cardCut && m.offscreen === 0 && m.deadSpace <= 24 && m.pitchOff <= 2;
const cwSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, grid ${m.square ? "square" : "NOT SQUARE"}${m.whole ? "" : " and NOT WHOLE"} at ${m.cell}px a square${m.cardCut ? ", board card overflows" : ""}, off screen ${m.offscreen}, empty below ${m.deadSpace}px, pitch ${m.pitchOff}px off the card's width`;

async function openCodeword(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#cwToday");
  await page.waitForFunction(() => document.querySelectorAll("#grid .cell").length >= 169, null, { timeout: 10000 });
  /* Its only room check is the one showing the game queues, and it is what
     sets body.locked. */
  await until(page, isLocked);
  return { page, context };
}

for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "codeword" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openCodeword(game, vp);
    const m = await page.evaluate(measureCodeword);
    t(`${vp[0]}: locked, no scroll, a square grid of hittable squares, the key, the keys and the clock on screen`, cwOk(m), cwSay(m));
    await context.close();
  }

  console.log(`\n${id}: the look, and the clue in hand`);
  {
    /* The owner, 25 Sep 2026: the black squares were "not in keeping with
       other games" -- the board now sits on the crossword's pitch and the
       blocked squares show it -- and "are the clues missing": the clue for
       the answer you are in is under the grid. And the final whistle, hidden
       until it may be used, must actually be hidden (display:flex beat it). */
    const { page, context } = await openCodeword(game, VIEWPORTS[1]);
    const look = await page.evaluate(() => {
      const block = document.querySelector("#grid .cell.block");
      const bg = block ? getComputedStyle(block).backgroundColor : "none";
      return { pitch: !!document.querySelector(".cw-pitch .pitch-bg"), blockBg: bg,
        whistle: getComputedStyle(document.getElementById("whistle")).display };
    });
    t("the board is on the pitch and a blocked square shows the turf, not black",
      look.pitch && (look.blockBg === "rgba(0, 0, 0, 0)" || look.blockBg === "transparent"), JSON.stringify(look));
    t("the final whistle is hidden until it may be used", look.whistle === "none", look.whistle);
    const at = await page.$eval("#grid .cell:not(.block)", (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.touchscreen.tap(at.x, at.y);
    /* Nothing is in hand before the tap, so the line under the grid is empty. */
    await until(page, () => (document.getElementById("cwHere").textContent || "").trim() !== "");
    const clue = await page.evaluate(() => {
      const li = document.querySelector("#hints li.here");
      return { line: (document.getElementById("cwHere").textContent || "").trim(),
        here: li ? li.textContent.replace(/\s+/g, " ").trim() : null,
        shown: getComputedStyle(document.getElementById("cwHere")).display !== "none" };
    });
    t("tapping a square puts that answer's clue under the grid", clue.shown && !!clue.here && clue.line === clue.here, JSON.stringify(clue));
    await context.close();
  }

  console.log(`\n${id}: the answers, on a phone`);
  {
    const { page, context } = await openCodeword(game, VIEWPORTS[1]);
    const shut = await page.evaluate(() => getComputedStyle(document.getElementById("cwAnswers")).display);
    t("the answers are not taking the screen until asked for", shut === "none", shut);
    await page.click("#cwAnswersBtn");
    await until(page, () => getComputedStyle(document.getElementById("cwAnswers")).display !== "none");
    const open = await page.evaluate(() => {
      const a = document.getElementById("cwAnswers"), r = a.getBoundingClientRect();
      return { shown: getComputedStyle(a).display !== "none", top: Math.round(r.top), bottom: Math.round(r.bottom),
        items: a.querySelectorAll("#hints li").length, scroll: document.documentElement.scrollHeight - innerHeight, vh: innerHeight };
    });
    t("opened, they are a panel inside the screen with all eleven", open.shown && open.top >= 0 && open.bottom <= open.vh + 1 && open.items === 11 && open.scroll <= 1, JSON.stringify(open));
    await reachCheck(page, VIEWPORTS[1][0], "#cwAnswers", "the answers");
    await page.click("#hints li");
    await until(page, () => getComputedStyle(document.getElementById("cwAnswers")).display === "none");
    const closed = await page.evaluate(() => getComputedStyle(document.getElementById("cwAnswers")).display);
    t("and picking one closes the panel, to look at it on the grid", closed === "none", closed);
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  {
    const { page, context } = await openCodeword(game, VIEWPORTS[1]);
    await bannerCheck(page, id, VIEWPORTS[1][0], cwOk, cwSay, measureCodeword);
    await context.close();
  }
  /* THE ONE CASE THAT DOES NOT FIT, said rather than hidden: a 360x640 phone
     opened at an old board from a link. The grid is at its 18px floor there
     already, and the banner's 45px would take it under; so the page must fall
     back to scrolling -- whole, nothing cut -- rather than shrink the squares
     past hitting. */
  {
    const { page, context } = await openCodeword(game, VIEWPORTS[0]);
    await page.evaluate(() => {
      window.XIChrome.permalink.aged("codeword", 4);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const b = await page.evaluate(() => {
      const g = document.getElementById("grid").getBoundingClientRect();
      return { locked: document.body.classList.contains("locked"), cell: Math.round(g.width / 13) };
    });
    t("phone-360 with the old-link banner: falls back to scrolling rather than shrink the squares under 18px",
      !b.locked && b.cell >= 18, JSON.stringify(b));
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openCodeword(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = "#keys .osk-key{height:160px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("keys too large to leave the grid room unlock the page rather than shrink it past use", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openCodeword(game, vp);
    /* The card is shown as the game shows it, by its class; what is under
       test is where it sits, not how a round is won. */
    const m = await page.evaluate(async (sample) => {
      /* THE PANEL AT ITS FULLEST, drawn into this game's overlay: the
         placement is what is under test, measured with the most it holds. */
      if (window.XIFullTime) window.XIFullTime.panel(document.getElementById("ftPanel"), sample);
      document.getElementById("ft").classList.add("on");
      /* Stays fixed: the stylesheet places the card at once, and the check
         is that nothing the page does about it unlocks or scrolls. */
      await new Promise((r) => setTimeout(r, 200));
      const r = document.querySelector("#ft .ftcard").getBoundingClientRect();
      return { locked: document.body.classList.contains("locked"), scroll: document.documentElement.scrollHeight - innerHeight,
        top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
    }, FT_SAMPLE("codeword", "Codeword XI"));
    t(`${vp[0]}: the Full Time card sits inside the screen and the page does not scroll`,
      m.locked && m.scroll <= 1 && m.top >= 0 && m.bottom <= m.vh + 1, JSON.stringify(m));
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a grid ------------------------------------------------------------------ */
function measureGrid() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
  const board = document.getElementById("gdBoard"), wrap = document.querySelector(".gd-boardwrap");
  const b = rect(board), w = rect(wrap);
  const cell = document.querySelector("#gdBoard .gd-cell.on");
  const offscreen = [...document.querySelectorAll("#gdBoard, #gdSlots, #gdKbd, .gd-budget, #gdFullTime")]
    .filter(vis).filter((e) => { const r = rect(e); return r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1; }).length;
  return {
    locked: document.body.classList.contains("locked"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    boardWhole: b.top >= w.top - 1 && b.bottom <= w.bottom + 1 && b.left >= w.left - 1 && b.right <= w.right + 1,
    cell: cell ? Math.round(rect(cell).width) : 0,
    offscreen,
    ft: vis(document.getElementById("gdFullTime")),
    keys: vis(document.getElementById("gdKbd")),
    entries: vis(document.getElementById("gdEntries")),
    /* A key whose letter spills out of it (the owner's iPad, 30 Sep 2026). */
    spill: [...document.querySelectorAll("#gdKbd .osk-key")].filter((e) => vis(e) && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent).join(" "),
  };
}
const gridOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && m.boardWhole && m.cell >= 18 && m.offscreen === 0;
const gridSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, board ${m.boardWhole ? "whole" : "NOT WHOLE"} at ${m.cell}px a square, off screen ${m.offscreen}${m.ft ? ", full time up" : ""}`;
async function openGrid(game, [name, viewport, touch], storage) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  if (storage) await context.addInitScript((kv) => { for (const k in kv) localStorage.setItem(k, kv[k]); }, storage);
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.waitForSelector("#gdBoard .gd-cell.on", { timeout: 10000 });
  /* Stays fixed: the board is locked BEFORE its first draw and the room
     check after it may only take that away, so there is no "done" to see. */
  await wait(600);
  return { page, context };
}
/* Two more desks for Grid, either side of where it changes shape: a laptop,
   which keeps the two columns, and the owner's monitor, which stacks. */
const GRID_DESKS = [["laptop", { width: 1366, height: 768 }, false], ["tall-desk", { width: 1700, height: 1300 }, false]];
for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "grid" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of [...VIEWPORTS, ...GRID_DESKS]) {
    const { page, context } = await openGrid(game, vp);
    const m = await page.evaluate(measureGrid);
    if (vp[0] === "phone-360") {
      /* THE ONE SIZE A 16x16 CANNOT FIT, said rather than hidden: with the keys
         up, a 360x640 phone leaves under 18px a square. It must fall back to
         scrolling with the board whole at a hittable size, not lock and cut. */
      t(`${vp[0]}: a 16x16 board fits locked, or falls back to scrolling at 18px or more (the board then scrolls sideways in its own box, as it did before the lock)`,
        (gridOk(m) && m.keys) || (!m.locked && m.cell >= 18), gridSay(m));
    } else {
      t(`${vp[0]}: a 16x16 board -- locked, no scroll, the whole board in its box at hittable squares, the answer row and keys on screen`,
        gridOk(m) && m.keys, gridSay(m));
    }
    if (vp[1].width >= 900) t(`${vp[0]}: the entries are back on screen`, m.entries, gridSay(m));
    /* ON A DESK THE CLUES AND KEYS GO UNDER THE BOARD (the owner, 3 Oct 2026:
       "the clues and buttons to the right, it should be under the board"),
       where the screen is tall enough for the board to stay a good size --
       960px. Shorter, the two columns stay, with the board's top level with
       the title beside it rather than floating in the middle of its column. */
    if (!vp[2] && vp[1].width >= 900) {
      const lv = await page.evaluate(() => {
        const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), mid: Math.round((b.left + b.right) / 2) }; };
        return { pitch: r(".gd-pitch"), title: r("#gdIdent"), slots: r("#gdSlots"), keys: r("#gdKbd"), entries: r("#gdEntries") };
      });
      const all = lv.pitch && lv.title && lv.slots && lv.keys && lv.entries;
      if (vp[1].height >= 960) {
        t(`${vp[0]}: one column -- the title, then the board, then the answer row, the keys and the entries under it, all centred on the board`,
          all && lv.title.bottom <= lv.pitch.top + 1 && lv.pitch.bottom <= lv.slots.top + 1 && lv.pitch.bottom <= lv.keys.top + 1 && lv.pitch.bottom <= lv.entries.top + 1
            && Math.abs(lv.keys.mid - lv.pitch.mid) <= 20 && Math.abs(lv.slots.mid - lv.pitch.mid) <= 20, JSON.stringify(lv));
      } else {
        t(`${vp[0]}: two columns -- the board's top level with the title in the column beside it`,
          all && Math.abs(lv.pitch.top - lv.title.top) <= 2 && lv.keys.top < lv.pitch.bottom, JSON.stringify(lv));
      }
    }
    t(`${vp[0]}: every key holds its letter -- none spills out of its key`, m.keys && m.spill === "", m.spill || "none");
    /* THE CROSSWORD'S BOARD. The owner, 25 Sep 2026: Grid should "look more
       like the crossword I.e. background, similar layout, boxes". The pitch
       with its markings behind the board, squares joined rather than
       separate rounded tiles, and the crossword's own tint and ring for the
       answer you are in and the square you are typing in -- read from the
       shared tokens, so the check is against what the crossword draws. */
    const look = await page.evaluate(() => {
      const css = (e, p) => getComputedStyle(e).getPropertyValue(p).trim();
      const probe = (v) => { const s = document.createElement("span"); s.style.color = `var(${v})`; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; };
      const bg = document.querySelector(".gd-pitch .pitch-bg"), board = document.getElementById("gdBoard");
      const on = [...document.querySelectorAll("#gdBoard .gd-cell.on")];
      let joined = null;
      for (const a of on) {
        const r = a.getBoundingClientRect();
        const b = on.find((x) => { const q = x.getBoundingClientRect(); return Math.abs(q.top - r.top) < 1 && Math.abs(q.left - r.right) < 3; });
        if (b) { joined = Math.abs(b.getBoundingClientRect().left - r.right) < 0.6; break; }
      }
      const word = document.querySelector("#gdBoard .gd-cell.in-word:not(.active):not(.c):not(.p):not(.a):not(.conf)");
      const cur = document.querySelector("#gdBoard .gd-cell.active");
      return {
        pitch: !!bg && !!bg.querySelector("svg") && bg.getBoundingClientRect().width >= board.getBoundingClientRect().width,
        joined, radius: on[0] ? css(on[0], "border-top-left-radius") : "?",
        word: word ? css(word, "background-color") === probe("--sel-word") : null,
        ring: cur ? css(cur, "box-shadow").includes(probe("--sel-ring")) : null,
      };
    });
    t(`${vp[0]}: the board is the crossword's -- on the pitch, squares joined and square-cornered, the answer tinted and the cursor ringed as the crossword's are`,
      look.pitch && look.joined === true && look.radius === "0px" && look.word === true && look.ring === true, JSON.stringify(look));
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${vp[0]}-board.png`) });
    await context.close();
  }

  /* ON A TABLET, THE CROSSWORD'S SHAPE. The owner, 30 Sep 2026, from a
     13-inch iPad both ways up: "Grid layout is not fit for purpose". On its
     side the keys were a 380px column -- 31px keys, overlapping, ENTER cut to
     ENT -- and upright the same two columns left a small board floating in
     the middle and ran the keys off the right edge. Held here to what the
     crossword's tablet checks hold its keys to, plus the two faults seen. */
  console.log(`\n${id}: on a tablet`);
  for (const [label, viewport, upright] of [["ipad-pro-13 on its side", { width: 1366, height: 1024 }, false], ["ipad-pro-13 upright", { width: 1024, height: 1366 }, true], ["ipad-air on its side", { width: 1180, height: 820 }, false], ["ipad-air upright", { width: 820, height: 1180 }, true]]) {
    const { page, context } = await openGrid(game, [label, viewport, true]);
    const m = await page.evaluate(measureGrid);
    const k = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect();
      const rows = [...document.querySelectorAll("#gdKbd .osk-row")].map((row) => [...row.children].map(r));
      const top = rows[0] || [];
      /* SPILL, NOT BOX OVERLAP: the boxes never overlapped -- the letters did,
         pushed out of 31px keys by 32px of padding. Measured first as box
         overlap, which read false on exactly the layout the owner sent. */
      const overlap = [...document.querySelectorAll("#gdKbd .osk-key")].some((e) => e.scrollWidth > e.clientWidth + 1);
      const key = document.querySelector("#gdKbd .osk-key:not(.wide):not(.go)");
      const go = document.querySelector("#gdKbd .osk-key.go");
      const b = r(document.getElementById("gdBoard")), kb = r(document.getElementById("gdKbd"));
      return { span: top.length ? Math.round((top[top.length - 1].right - top[0].left) / innerWidth * 100) : 0,
        overlap, h: key ? Math.round(r(key).height) : 0,
        enterCut: go ? go.scrollWidth > go.clientWidth + 1 : true,
        boardAbove: b.bottom <= kb.top + 1,
        boardMid: Math.round(Math.abs((b.left + b.right) / 2 - innerWidth / 2)),
        entries: getComputedStyle(document.getElementById("gdEntries")).display !== "none" };
    });
    t(`${label}: locked, no scroll, the board whole at hittable squares, the keys on screen`, gridOk(m) && m.keys, gridSay(m));
    t(`${label}: the keys are tablet keys -- at least 48px tall, no letter spilling out of its key, ENTER not cut -- and the top row spans 85% of the width or more`,
      k.h >= 48 && !k.overlap && !k.enterCut && k.span >= 85, JSON.stringify(k));
    t(`${label}: the board sits above the keys${upright ? ", centred across the screen rather than in a column" : ""}, and the entries are on screen`,
      k.boardAbove && (!upright || k.boardMid <= 20) && k.entries, JSON.stringify(k));
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${label.replace(/ /g, "-")}.png`) });
    await context.close();
  }

  console.log(`\n${id}: a board already played`);
  {
    const no = await (async () => {
      const r = await fetch(ORIGIN + "/api/grid/daily"); const j = await r.json(); return j.no;
    })();
    const rec = JSON.stringify([{ no, score: 80, solved: 9, misses: 3, result: "W", day: utcDay() }]);
    const { page, context } = await openGrid(game, VIEWPORTS[1], { "xigd.results": rec });
    const m = await page.evaluate(measureGrid);
    t("the Full Time card stands where the keys were, the board stays, and the page does not scroll",
      m.ft && !m.keys && m.locked && m.scrollY <= 1 && m.boardWhole, gridSay(m));
    await panelCheck(page, VIEWPORTS[1][0], id);
    await page.click("#gdReplay");
    /* Stays fixed: the card goes at once, before the room check it queues,
       and that check keeps the page locked when it works. */
    await wait(400);
    const back = await page.evaluate(measureGrid);
    t("and \"Play it again\" puts the card away and the keys back", !back.ft && back.keys && gridOk(back), gridSay(back));
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  {
    const { page, context } = await openGrid(game, VIEWPORTS[1]);
    await bannerCheck(page, id, VIEWPORTS[1][0], gridOk, gridSay, measureGrid);
    await context.close();
  }
  {
    const { page, context } = await openGrid(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openGrid(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = "#gdKbd .osk-key{height:120px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("keys too large to leave the board room unlock the page rather than shrink the squares past use", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }
}

/* ---- a profile ----------------------------------------------------------------- */
function measureProfile() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
  const play = document.getElementById("screenPlay"), done = document.getElementById("screenDone");
  /* THE END FIRST: since 30 Sep 2026 the round stays on screen under Full
     Time's sheet, so both can be showing, and then it is the end that is
     being asked about. */
  const sec = vis(done) ? done : vis(play) ? play : null;
  /* Where the bought clues are: football's panel under the buttons, or the
     Friends list written into the profile (#clueStack). */
  const clues = document.getElementById("clueStack") || document.getElementById("clues");
  const offscreen = [...document.querySelectorAll("#guessInput, #guessGo, #giveUp, .profile, #ladder")]
    .filter(vis).filter((e) => { const r = rect(e); return r.top < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).length;
  return {
    locked: document.body.classList.contains("locked"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    screen: sec ? sec.id : null,
    secCut: !!sec && sec.scrollHeight > sec.clientHeight + 1,
    /* Whether a FINGER can scroll it: a hidden box that overflows is a cut. */
    secScrolls: !!sec && /^(auto|scroll)$/.test(getComputedStyle(sec).overflowY),
    offscreen,
    cluesScroll: vis(clues) ? clues.scrollHeight > clues.clientHeight + 1 : false,
    cluesH: vis(clues) ? Math.round(rect(clues).height) : 0,
  };
}
const profileOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && !m.secCut && m.offscreen === 0;
const profileSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, ${m.screen}${m.secCut ? " OVERFLOWS" : ""}, off screen ${m.offscreen}, clues ${m.cluesH}px${m.cluesScroll ? " (scrolling in itself)" : ""}`;
async function openProfile(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#waToday");
  await page.waitForSelector("#doors .door", { timeout: 10000 });
  await page.click("#doors .door");
  await page.waitForSelector("#playChoice:not([disabled])", { timeout: 5000 });
  await page.click("#playChoice");
  await page.waitForFunction(() => !document.getElementById("screenPlay").hidden, null, { timeout: 10000 });
  /* Stays fixed: the round locks as soon as it is shown, and the starting
     clue arrives on a second request after it, with no mark of its own. */
  await wait(600);
  return { page, context };
}
for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "profile" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openProfile(game, vp);
    const m = await page.evaluate(measureProfile);
    t(`${vp[0]}: locked, no scroll, the profile, the guess box, the clue buttons and Give up on screen`, profileOk(m), profileSay(m));
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${vp[0]}-fresh.png`) });
    /* NO BAND BEFORE A CLUE IS BOUGHT. The clue panel is what takes the spare
       height, and with nothing in it that was a quarter of a 412 screen blank
       between the buttons and Give up (in the app, 25 Sep 2026). Until a clue
       is bought the profile takes it instead. */
    const fresh = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect();
      const ladder = document.getElementById("ladder"), give = document.getElementById("giveUp");
      const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none";
      /* And the starting clue whole while the profile takes that height: a
         portrait sized too greedily cut the numbers off the foot of it. */
      const facts = document.getElementById("startClue"), prof = document.querySelector(".profile");
      const nums = document.getElementById("playNums");
      const cut = !!facts && !!prof && (facts.scrollHeight > facts.clientHeight + 1 ||
        (nums && nums.getBoundingClientRect().height > 0 && r(nums).bottom > r(prof).bottom + 1));
      /* HOW MUCH OF THE PORTRAIT IS SHOWN, from the box and the fit rather
         than by eye: a square picture covering a box much wider than tall
         shows a band of it, and in the app at 412x839 that band was forehead
         to chin, the crown gone (25 Sep 2026). */
      const img = document.querySelector(".pf-face img");
      let shown = null;
      if (img && img.naturalWidth) {
        const bw = img.clientWidth, bh = img.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
        const fit = getComputedStyle(img).objectFit;
        const s = fit === "cover" ? Math.max(bw / nw, bh / nh) : fit === "contain" ? Math.min(bw / nw, bh / nh) : null;
        shown = s === null ? null : { h: Math.min(1, bh / (nh * s)), w: Math.min(1, bw / (nw * s)), box: `${bw}x${bh}`, fit };
      }
      return { clues: document.querySelectorAll("#clues .clue").length, cut, shown,
        gap: vis(ladder) && vis(give) ? Math.round(r(give).top - r(ladder).bottom) : null };
    });
    /* Football only. Friends writes every clue into the profile (#clueStack)
       and its facts scroll in themselves by design, so text taller than the
       box is the panel working, not a cut; with the runner's taller fonts at
       360 this read CUT on Friends in CI (25 Sep 2026) while football's facts,
       which must never scroll, were whole everywhere. */
    if (id === "whoami") {
      t(`${vp[0]}: the starting clue is whole, nothing cut off its foot`, !fresh.cut, fresh.cut ? "CUT" : "whole");
      /* The whole height of the head, crown to chin; the sides of a profile
         silhouette can give way, which is how a narrow column shows it. */
      t(`${vp[0]}: the portrait shows the whole head, not a band of it`,
        !!fresh.shown && fresh.shown.h >= 0.9 && fresh.shown.w >= 0.5,
        fresh.shown ? `${Math.round(fresh.shown.h * 100)}% of its height, ${Math.round(fresh.shown.w * 100)}% of its width, in ${fresh.shown.box} (${fresh.shown.fit})` : "no image");
    }
    if (fresh.clues === 0 && fresh.gap !== null) {
      t(`${vp[0]}: before a clue is bought, nothing stands blank between the clue buttons and Give up`, fresh.gap <= 40, `${fresh.gap}px`);
    }
    /* Every clue there is to buy, the longest being football's fourteen-club
       career: the panel takes it and scrolls in itself, and nothing else moves
       off the screen. */
    for (let i = 0; i < 3; i++) {
      const rung = await page.$("#ladder .rung:not([disabled])");
      if (!rung) break;
      await rung.click();
      /* Stays fixed: Friends animates each clue in for half a second, and the
         measure below is of the panel once it has landed. */
      await wait(500);
    }
    const bought = await page.evaluate(measureProfile);
    t(`${vp[0]}: with every clue bought, they scroll in their own panel and the rest stays on screen`,
      profileOk(bought) && bought.cluesH > 0, profileSay(bought));
    await reachCheck(page, vp[0], id === "whoami_fr" ? "#clueStack" : "#clues", "the clues bought");
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `${id}-${vp[0]}-bought.png`) });
    /* THE VERDICT IS A CALLOUT (the owner, 30 Sep 2026: "Can we have some
       sort of notification about the answer being right or wrong, it's hard
       to see clearly right now"). It was grey capitals, and a miss grey on
       grey. Drawn here as the page draws it -- the page's own setFeedback is
       not reachable from outside, so the element is given what it sets -- and
       asked of the browser: a wrong answer is a box in the danger colour with
       a cross in a disc, a right one the ok colour with a tick, and the round
       still fits the screen with it showing. */
    {
      const v = await page.evaluate(() => {
        const fb = document.getElementById("feedback");
        const col = (name) => { const s = document.createElement("span"); s.style.color = `var(${name})`; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; };
        const read = (text, kind) => {
          fb.textContent = text; fb.className = "feedback " + kind;
          const cs = getComputedStyle(fb), mark = getComputedStyle(fb, "::before");
          return { border: cs.borderTopColor, bg: cs.backgroundColor, mark: mark.content, markBg: mark.backgroundColor, h: Math.round(fb.getBoundingClientRect().height) };
        };
        const miss = read("Not him.", "miss"), goal = read("That is him.", "goal");
        const out = { miss, goal, danger: col("--danger"), ok: col("--ok"), card: col("--card"),
          scroll: document.documentElement.scrollHeight - innerHeight };
        read("Not him.", "miss");
        return out;
      });
      t(`${vp[0]}: a wrong answer is a callout -- the danger colour, a cross in a disc, a tinted box -- and a right one the ok colour with a tick`,
        v.miss.border === v.danger && v.miss.markBg === v.danger && v.miss.mark === '"✕"' && v.miss.bg !== v.card && v.miss.bg !== "rgba(0, 0, 0, 0)" &&
          v.goal.border === v.ok && v.goal.markBg === v.ok && v.goal.mark === '"✓"' && v.miss.h >= 36,
        JSON.stringify(v));
      t(`${vp[0]}: and the round still fits the screen with it showing`,
        await page.evaluate(isLocked) && v.scroll <= 1, `scroll ${v.scroll}`);
      await page.evaluate(() => { const fb = document.getElementById("feedback"); fb.textContent = ""; fb.className = "feedback"; });
    }
    /* NO CLOCK ON A FRIENDS CARD, NOT EVEN IN THE BAR: it read 0' all round,
       football's match minute on a game without one (the owner's iPad, 30 Sep
       2026). A dash, as Scrambled XI: Friends shows. */
    if (id === "whoami_fr") {
      const clk = await page.evaluate(() => { const v = document.querySelector('#xiBar [data-k="clock"] .xmb-v'); return v ? v.textContent : null; });
      t(`${vp[0]}: the bar's clock slot is a dash, not football's minute`, clk === "–", JSON.stringify(clk));
    }
    /* THE OWNER'S THREE, 25 Sep 2026, football only (Friends has no career
       list and draws its clues in the profile): the one-line clue above the
       career that scrolls; no empty lines holding the clue panel down; and
       the button beside the box drawn as a button, not the browser's grey. */
    if (id === "whoami") {
      const o = await page.evaluate(() => {
        const r = (e) => e.getBoundingClientRect();
        const boxes = [...document.querySelectorAll("#clues .clue")];
        const career = boxes.findIndex((b) => b.querySelector(".spells"));
        const born = boxes.findIndex((b) => /Born \d{4}/.test(b.textContent));
        const go = document.getElementById("guessGo");
        const pitch = getComputedStyle(document.documentElement).getPropertyValue("--pitch").trim();
        const probe = document.createElement("span"); probe.style.color = pitch; document.body.appendChild(probe);
        const pitchRgb = getComputedStyle(probe).color; probe.remove();
        return { career, born, gap: Math.round(r(document.querySelector(".cluesHead")).top - r(document.querySelector(".guessRow")).bottom),
          goBg: getComputedStyle(go).backgroundColor, pitchRgb, goRight: Math.round(r(go).right), vw: innerWidth };
      });
      t(`${vp[0]}: nationality and year of birth sit above the career, which is last`,
        o.born >= 0 && o.career >= 0 && o.born < o.career, `born at ${o.born}, career at ${o.career}`);
      t(`${vp[0]}: no empty lines between the box and "Need another clue?"`, o.gap >= 0 && o.gap <= 24, `${o.gap}px`);
      t(`${vp[0]}: the button beside the box is drawn as a button, and whole`,
        o.goBg === o.pitchRgb && o.goRight <= o.vw, `background ${o.goBg} against the pitch's ${o.pitchRgb}, right edge ${o.goRight} of ${o.vw}`);
    }
    await context.close();
  }

  console.log(`\n${id}: the old-link banner`);
  {
    const { page, context } = await openProfile(game, VIEWPORTS[1]);
    await bannerCheck(page, id === "whoami_fr" ? "whoami_fr" : "whoami", VIEWPORTS[1][0], profileOk, profileSay, measureProfile);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openProfile(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".profile{min-height:900px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("a round too large to fit unlocks the page rather than cutting it off", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  /* 360x640 included: there the result is longer than the screen and must
     scroll inside itself -- the case that proves the page does not unlock
     merely because its result panel scrolls. */
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openProfile(game, vp);
    page.on("dialog", (d) => d.accept());
    /* ONE DOOR ENDS FOOTBALL'S DAY; FRIENDS PLAYS FIVE CARDS (the owner's
       ruling of 28 Sep 2026), each "Tell me" moving to the next -- so give up
       until Full Time comes, and each card must offer the button again. */
    for (let i = 0; i < 11; i++) {
      if (await page.$eval("#screenDone", (e) => !e.hidden)) break;
      const before = await page.$eval("#playLeft", (e) => e.textContent);
      await page.click("#giveUp");
      await page.waitForFunction((was) => !document.getElementById("screenDone").hidden ||
        (document.getElementById("playLeft").textContent !== was && !document.getElementById("giveUp").disabled),
        before, { timeout: 10000 });
    }
    await page.waitForFunction(() => !document.getElementById("screenDone").hidden, null, { timeout: 10000 });
    /* Stays fixed: Full Time's room check keeps the page locked when it works. */
    await wait(600);
    const m = await page.evaluate(measureProfile);
    t(`${vp[0]}: Full Time is locked and the page does not scroll; the result scrolls in itself`,
      m.locked && m.scrollY <= 1 && m.scrollX <= 1 && m.screen === "screenDone" && (!m.secCut || m.secScrolls),
      profileSay(m) + (m.secCut ? (m.secScrolls ? " (and scrolls)" : " (and CANNOT be scrolled)") : ""));
    await announcedCheck(page, vp[0]);
    await panelCheck(page, vp[0], id);
    /* WHERE THE CLUES CAME FROM (Friends, the owner's ruling of 29 Sep 2026):
       folded under the panel, and opening it all keeps the page locked, the
       block scrolling with the result (#screenDone scrolls in itself) rather
       than the page scrolling under it -- and its last line can be reached.
       HOW MANY is the fixture's, derived: its board's doors times what its
       /finish says of each card. */
    if (id === "whoami_fr") {
      const doors = whoamiStub("/api/whoami/whoami_fr/daily", {}, null).board.doors.length;
      const perCard = whoamiStub("/api/whoami/whoami_fr/finish", {}, null).clues
        .reduce((a, c) => a + c.sources.length, 0);
      const shut = await page.evaluate(() => { const b = document.getElementById("frSources");
        return !!b && !b.hidden && !b.open && b.getBoundingClientRect().height > 0; });
      t(`${vp[0]}: the clues' sources are there, folded under Full Time`, shut, String(shut));
      await page.click("#frSources summary");
      await wait(300);
      const o = await page.evaluate(measureProfile);
      const n = await page.evaluate(() => document.querySelectorAll("#frSources .frs-src").length);
      t(`${vp[0]}: opened, every citation is drawn and the page stays locked`,
        perCard > 0 && n === doors * perCard && o.locked && o.scrollY <= 1 && o.scrollX <= 1 && o.screen === "screenDone",
        `${n} of ${doors * perCard} citation(s); ` + profileSay(o));
      const reach = await page.evaluate(() => {
        /* SCROLLABLE BY A FINGER, not merely by script: an overflow:hidden box
           still takes a scrollTop, so moving it proves nothing on its own. */
        const box = document.getElementById("screenDone");
        const last = [...document.querySelectorAll("#frSources .frs-src")].pop();
        if (!box || !last) return { there: false };
        box.scrollTop = box.scrollHeight;
        const r = last.getBoundingClientRect();
        return { there: true, overflowY: getComputedStyle(box).overflowY, bottom: Math.round(r.bottom), vh: innerHeight, pageScroll: document.documentElement.scrollHeight - innerHeight };
      });
      t(`${vp[0]}: and the last of them can be scrolled to within the result`,
        reach.there && /^(auto|scroll)$/.test(reach.overflowY) && reach.bottom <= reach.vh + 1 && reach.pageScroll <= 1, JSON.stringify(reach));
    }
    await context.close();
  }
}

/* ---- a word search ---------------------------------------------------------- */
function measureWS() {
  const rect = (e) => e.getBoundingClientRect();
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
  const grid = document.getElementById("grid"), shell = document.getElementById("gridShell");
  const g = rect(grid), sh = rect(shell);
  const cell = document.querySelector("#grid .cell");
  const words = [...document.querySelectorAll("#wordList .word")].filter(vis);
  const offscreen = [...document.querySelectorAll(".toolbar, #gridShell, .bonusBox")].concat(words)
    .filter(vis).filter((e) => { const r = rect(e); return r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1; }).length;
  return {
    locked: document.body.classList.contains("locked"),
    scrollY: document.documentElement.scrollHeight - innerHeight,
    scrollX: document.documentElement.scrollWidth - innerWidth,
    boardWhole: g.top >= sh.top - 1 && g.bottom <= sh.bottom + 1 && g.left >= sh.left - 1 && g.right <= sh.right + 1,
    cell: cell ? Math.round(rect(cell).width) : 0,
    words: words.length,
    offscreen,
    /* THE BOARD'S CARD SPANS THE COLUMN AND THE BOARD SITS IN ITS MIDDLE. On a
       phone the board is sized by its height (fourteen rows), so it is
       narrower than the screen; in the app at 412 (25 Sep 2026) its card
       hugged it against the left edge with 90px of nothing to its right. */
    spread: (() => {
      const card = rect(document.querySelector(".boardWrap")), col = rect(document.querySelector("#gameApp>main.main"));
      const side = rect(document.querySelector(".side"));
      const beside = side.height > 0 && side.top < card.bottom && side.bottom > card.top;
      /* What the names do not take, the card takes: the column's width on a
         phone, where they sit above it, and the column less the names and a
         gap where they sit beside it. */
      const free = col.width - card.width - (beside ? side.width : 0);
      const l = g.left - sh.left, r = sh.right - g.right;
      return free <= (beside ? 40 : 2) && Math.abs(l - r) <= 4;
    })(),
  };
}
const wsOk = (m) => m.locked && m.scrollY <= 1 && m.scrollX <= 1 && m.boardWhole && m.spread && m.cell >= 22 && m.words === 11 && m.offscreen === 0;
const wsSay = (m) => `locked ${m.locked}, scroll ${m.scrollY}/${m.scrollX}, board ${m.boardWhole ? "whole" : "NOT WHOLE"}${m.spread ? "" : " and NOT CENTRED IN A FULL-WIDTH CARD"} at ${m.cell}px a square, ${m.words} names, off screen ${m.offscreen}`;
async function openWS(game, [name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + game.path, { waitUntil: "networkidle" });
  await page.click("#homeDaily");
  await page.waitForSelector("#grid .cell", { timeout: 10000 });
  if (await page.$eval("#kickCover", (e) => !e.classList.contains("hidden"))) await page.click("#kickBtn");
  /* Stays fixed: the round is locked BEFORE its room check, which may only
     take that away, and the board is fitted again by an observer after it. */
  await wait(800);
  return { page, context };
}
for (const [id, game] of Object.entries(LOCKED).filter(([k, g]) => g.kind === "wordsearch" && (!ONLY || k === ONLY))) {
  console.log(`\n${id}: in play`);
  for (const vp of VIEWPORTS) {
    const { page, context } = await openWS(game, vp);
    const m = await page.evaluate(measureWS);
    if (vp[0] === "phone-360") {
      /* The one size this board may not fit: eleven names and a 12x14 board
         on 360x640. It must either fit locked, or fall back to scrolling at
         the board's own width fit -- never lock with squares too small to
         drag across. */
      t(`${vp[0]}: fits locked, or falls back to scrolling with squares of 22px or more`,
        wsOk(m) || (!m.locked && m.cell >= 22), wsSay(m));
    } else {
      t(`${vp[0]}: locked, no scroll, the whole board in its card, all eleven names and the toolbar on screen`, wsOk(m), wsSay(m));
    }
    await context.close();
  }

  console.log(`\n${id}: the old-link banner and How to play`);
  {
    const { page, context } = await openWS(game, VIEWPORTS[1]);
    await bannerCheck(page, id, VIEWPORTS[1][0], wsOk, wsSay, measureWS);
    await context.close();
  }
  {
    const { page, context } = await openWS(game, VIEWPORTS[1]);
    await howCheck(page, VIEWPORTS[1][0]);
    await context.close();
  }

  console.log(`\n${id}: the way out, and back`);
  {
    const { page, context } = await openWS(game, VIEWPORTS[1]);
    await page.evaluate(() => {
      const st = document.createElement("style");
      st.id = "lock-test-big";
      st.textContent = ".word{font-size:40px!important;padding:20px!important}";
      document.head.appendChild(st);
      dispatchEvent(new Event("resize"));
    });
    await until(page, isUnlocked);
    const big = await page.evaluate(isLocked);
    t("names too large to leave the board room unlock the page rather than shrink the squares past use", big === false, "locked " + big);
    await page.evaluate(() => {
      document.getElementById("lock-test-big").remove();
      dispatchEvent(new Event("resize"));
    });
    await until(page, isLocked);
    const back = await page.evaluate(isLocked);
    t("and relocks when it goes", back === true, "locked " + back);
    await context.close();
  }

  console.log(`\n${id}: Full Time`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[3]]) {
    const { page, context } = await openWS(game, vp);
    /* The result card is shown as the game shows it, by its class: what is
       under test is where it sits, not how a board is finished. */
    const m = await page.evaluate(async (sample) => {
      /* THE PANEL AT ITS FULLEST, drawn into this game's overlay: a whole
         eleven and every name under "Your answers" -- the placement is what
         is under test, so it is measured with the most it will ever hold. */
      if (window.XIFullTime) window.XIFullTime.panel(document.getElementById("ftPanel"), sample);
      document.getElementById("result").classList.add("show");
      /* Stays fixed: the result fades in on a transition, and is read once
         it has run. */
      await new Promise((r) => setTimeout(r, 300));
      const r = document.querySelector("#result .modal").getBoundingClientRect();
      return { locked: document.body.classList.contains("locked"), scroll: document.documentElement.scrollHeight - innerHeight,
        top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
    }, FT_SAMPLE("wordsearch", "Wordsearch XI"));
    t(`${vp[0]}: the Full Time card sits inside the screen`, m.top >= 0 && m.bottom <= m.vh + 1, JSON.stringify(m));
    await panelCheck(page, vp[0], id);
    await context.close();
  }
}

/* ---- a board's own address, EVERY GAME ------------------------------------
   /<theme>/<game>/daily/<no> is what the archive pages and the sitemap give a
   board. It has regressed game by game: Ballpark kicked off TODAY'S board
   under "Today's eleven" and Codeword named the right board "Today's board"
   (24 Sep 2026); QuickFire had the first fault until v001n; and Grid and Who
   Am I played today's board at /daily/4 under "TODAY" until v002m / v001o
   (found in the app, 25 Sep 2026). So it is asked of every game at once.
   THE LIST IS THE TREE: every functions/<theme>/<game>/daily route must have
   a row here, so a new game's permalink is refused until somebody says how it
   asks for a board -- a registry that only loops its own rows would pass the
   game it never reached.
   Each row says how the page asks the server for the board (by number, and
   Word Search by the archive list it resolves the number from) and, where the
   fixture server has that board, which element names it. The day asked for is
   YESTERDAY, derived: a board every fixture has, and never today's. */
/* TWO NUMBERS FOR ONE BOARD (shared/xi-number.js): the server is asked with
   the family's, PERMA_N; the address and every label carry the shown one. */
const PERMA_N = dailyNumber() - 1, PERMA_SHOWN = shownNo(PERMA_N);
/* Each game's first board, for the one row that can be younger than PERMA_N. */
const { launchNumber } = await import(pathToFileURL(path.join(ROOT, "functions", "_lib", "games.js")).href);
const LAUNCHED_NO = { lightning_fr: launchNumber("lightning_fr"), scrambled_fr: launchNumber("scrambled_fr") };
const PERMA = {
  "football/ballpark":  { start: "#homeDaily", asks: `/api/ballpark/daily?no=${PERMA_N}`, label: "#startKicker" },
  "football/codeword":  { asks: `/api/codeword/daily?no=${PERMA_N}`, label: "#cwTodayKicker" },
  "football/crossword": { asks: `/api/daily?no=${PERMA_N}` },
  "football/grid":      { asks: `/api/grid/daily?no=${PERMA_N}`, label: "#gdKicker" },
  "football/hilo":      { asks: `/api/hilo/daily?no=${PERMA_N}` },
  "football/quickfire": { asks: `/api/quickfire/daily?no=${PERMA_N}` },
  "football/scrambled": { asks: `/api/scrambled/daily?no=${PERMA_N}`, label: "#startKicker" },
  "football/vowels":    { asks: `/api/scrambled/daily?no=${PERMA_N}&cy=1`, label: "#startKicker" },
  "football/whoami":    { asks: `/api/whoami/daily?no=${PERMA_N}`, label: "#waTodayKicker", title: "#waToday .hc-title" },
  "football/wordsearch": { asks: "/api/wordsearch/archive" },
  /* Friends Wordsearch resolves the number the same way: from its archive list. */
  "friends/wordsearch": { asks: "/api/wordsearch_fr/archive" },
  "friends/crossword":  { asks: `/api/crossword/crossword_fr/daily?no=${PERMA_N}` },
  "friends/whoami":     { asks: `/api/whoami/whoami_fr/daily?no=${PERMA_N}`, label: "#waTodayKicker", title: "#waToday .hc-title" },
  /* Lightning asks which day its board is before anything starts, and names it
     on the card: "Run #N · date", never today's. A board is only a number the
     server accepts from the launch on, so on LAUNCH DAY yesterday's is no board:
     the page must still ask, keep its address and not say it failed to load,
     and the label is asked of it from the day after, when #N exists. */
  "friends/lightning":  { asks: `/api/lightning_fr/daily?no=${PERMA_N}`,
    ...(PERMA_N >= LAUNCHED_NO.lightning_fr ? { label: "#startKicker" } : {}) },
  /* Scrambled and Vowels, Friends: Lightning's rule, for the same reason -- a
     board is a number the server accepts from the launch on. */
  "friends/scrambled":  { asks: `/api/scrambled_fr/daily?no=${PERMA_N}`,
    ...(PERMA_N >= LAUNCHED_NO.scrambled_fr ? { label: "#startKicker" } : {}) },
  "friends/vowels":     { asks: `/api/scrambled_fr/daily?no=${PERMA_N}&cy=1`,
    ...(PERMA_N >= LAUNCHED_NO.scrambled_fr ? { label: "#startKicker" } : {}) },
  "friends/quickfire":  { asks: `/api/quickfire_fr/daily?no=${PERMA_N}` },
};
if (!ONLY || ONLY === "perma") {
  console.log(`\na board's own address, every game (board ${PERMA_SHOWN}, family ${PERMA_N})`);
  const routes = [];
  for (const theme of fs.readdirSync(path.join(ROOT, "functions"))) {
    const dir = path.join(ROOT, "functions", theme);
    if (theme.startsWith("_") || theme === "api" || !fs.statSync(dir).isDirectory()) continue;
    for (const g of fs.readdirSync(dir)) {
      if (fs.existsSync(path.join(dir, g, "daily"))) routes.push(`${theme}/${g}`);
    }
  }
  t("the walk found the permalink routes (a walk that finds nothing passes everything)", routes.length >= 12, routes.length + " routes");
  const missing = routes.filter((r) => !PERMA[r]);
  t("every game with a /daily/<no> route has a row here", missing.length === 0, missing.join(", ") || "all placed");
  for (const r of routes.filter((x) => PERMA[x])) {
    const row = PERMA[r];
    const context = await browser.newContext({ viewport: VIEWPORTS[1][1], hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const asked = [];
    page.on("request", (q) => { const u = new URL(q.url()); if (u.pathname.startsWith("/api/")) asked.push(u.pathname + u.search); });
    await page.goto(ORIGIN + `/${r}/daily/${PERMA_SHOWN}`, { waitUntil: "load" });
    /* Until the page has asked for its board (a game that asks only when
       started is asked below) and named it: the label is written once, from
       the board, with the title in the same breath. */
    if (!row.start) await untilHere(() => asked.includes(row.asks));
    if (row.label) {
      await until(page, ([sel, n]) => {
        const e = document.querySelector(sel);
        return !!e && new RegExp("#\\s?" + n + "\\b").test(e.textContent);
      }, [row.label, PERMA_SHOWN]);
    }
    const said = row.label ? await page.$eval(row.label, (e) => e.textContent.replace(/\s+/g, " ").trim()).catch(() => "(no such element)") : null;
    const titled = row.title ? await page.$eval(row.title, (e) => e.textContent.replace(/\s+/g, " ").trim()).catch(() => "(no such element)") : null;
    if (row.start && !asked.includes(row.asks)) {
      await page.click(row.start);
      await untilHere(() => asked.includes(row.asks));
    }
    t(`${r}: /daily/${PERMA_SHOWN} asks the server for that board`, asked.includes(row.asks),
      asked.includes(row.asks) ? row.asks : "asked " + JSON.stringify(asked.filter((a) => !/season|auth|played/.test(a)).slice(0, 6)));
    /* ASKING IS NOT LOADING, and the address is part of the board. The
       Friends crossword asked for its board, threw while drawing it ("Could
       not load the puzzle") and rewrote its own address to
       /crossword_fr/daily/N, a 404 -- live on 26 Sep 2026 while the check
       above stayed green. */
    await wait(600);
    const after = await page.evaluate(() => ({
      path: location.pathname,
      failed: (document.body.innerText.match(/Could not load[^\n]*/) || [""])[0],
    }));
    t(`${r}: and the address stays the game's own`, after.path.indexOf(`/${r}/`) === 0, after.path);
    t(`${r}: and nothing on screen says the board could not load`, !after.failed, after.failed);
    if (row.label) {
      t(`${r}: and the page names board ${PERMA_SHOWN}, not today's`,
        new RegExp(`#\\s?${PERMA_SHOWN}\\b`).test(said) && !/today/i.test(said), said);
    }
    /* The line under the kicker too: Who Am I's said "Today's eleven" over
       board 4 after its kicker was fixed (found in the app, 25 Sep 2026). */
    if (row.title) {
      t(`${r}: and the card's title does not call it today's`, titled !== "(no such element)" && titled.length > 0 && !/today/i.test(titled), titled);
    }
    await context.close();
  }
}

/* ---- the game page: Daily, Other boards, Streaks -------------------------
   The owner, 27 Sep 2026, approving the mockup: "keep the form row, go
   ahead". On every game that has the family's landing: no tab row; the daily,
   then one Other boards card, then the streaks with the form as one row under
   them ("Any game streak", not "Daily streak"); no Play as; and the boards
   behind the card, which opens and closes. Opened for real in a browser. */
if (!ONLY || ONLY === "landing") {
  console.log(`\nthe game page, every game that has one`);
  const PAGES = ["football/crossword", "friends/crossword", "football/wordsearch", "football/scrambled",
    "football/vowels", "football/hilo", "football/ballpark"];
  t("the walk has every landing (a walk that finds nothing passes everything)", PAGES.length === 7);
  for (const g of PAGES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(ORIGIN + "/" + g + "/", { waitUntil: "networkidle" });
    await wait(600);
    const m = await page.evaluate(() => {
      const $ = (id) => document.getElementById(id);
      const at = (e) => (e ? e.getBoundingClientRect().top : -1);
      const labels = [...document.querySelectorAll("#homeStreaks .st-l")].map((e) => e.textContent.trim());
      return {
        tabs: !!document.querySelector(".site-nav, header.site-head"),
        playAs: !!$("homeClubSelect") || /PLAY AS/.test(document.body.innerText),
        order: at($("homeDaily")) < at($("homeOther")) && at($("homeOther")) < at($("homeStreaks")),
        form: !!document.querySelector("#homeStreaks .home-form #homeRun"),
        anyGame: labels.indexOf("Any game streak") > -1 && labels.indexOf("Daily streak") === -1,
        closed: !!$("otherBoards") && $("otherBoards").hidden,
      };
    });
    t(`${g}: no tab row, no Play as`, !m.tabs && !m.playAs, JSON.stringify({ tabs: m.tabs, playAs: m.playAs }));
    /* FRIENDS HAS STREAKS AND NO FORM (the owner, 28 Sep 2026: "W and L is
       for football, Friends should be about streaks only"). No season, so the
       streaks are counted from what the games bank (XIPlayed.themeStreaks):
       the daily, Other boards, then the streaks -- and the W/L row hidden. */
    if (g.startsWith("friends/")) {
      const f = await page.evaluate(() => ({
        order: document.getElementById("homeDaily").getBoundingClientRect().top <
          document.getElementById("homeOther").getBoundingClientRect().top &&
          document.getElementById("homeOther").getBoundingClientRect().top <
          document.getElementById("homeStreaks").getBoundingClientRect().top,
        streaks: !document.getElementById("homeStreaks").hidden,
        formHidden: !!document.querySelector("#homeStreaks .home-form") &&
          (document.querySelector("#homeStreaks .home-form").hidden ||
           getComputedStyle(document.querySelector("#homeStreaks .home-form")).display === "none") }));
      t(`${g}: the daily, then Other boards, then the streaks -- and no W/L form`,
        f.order && f.streaks && f.formHidden && m.anyGame, JSON.stringify(f));
    } else {
      t(`${g}: the daily, then Other boards, then the streaks with the form as one row ("Any game streak")`,
        m.order && m.form && m.anyGame, JSON.stringify(m));
    }
    /* MORE GAMES, the quick select under the streaks (the owner, 27 Sep
       2026: "a little break and maybe show all the other games as a quick
       select", "also include a scaled visual of the game"). Every listed game
       of THIS theme's team sheet but this one, each linking to its own page,
       each with its picture on a football page and none on a Friends one --
       and below everything else on the page. The expected list is read off
       the sheet the page itself downloaded, not written here. */
    const mg = await page.evaluate(() => {
      const box = document.getElementById("moreGames");
      const squad = (window.XIChrome && window.XIChrome.squad) || [];
      const want = squad.filter((x) => x.name && x.href && location.pathname.indexOf(x.href) !== 0).map((x) => x.href);
      const chips = box ? [...box.querySelectorAll("a.mg-chip")] : [];
      const got = chips.map((a) => a.getAttribute("href"));
      const arts = chips.map((a) => a.querySelector(".mg-art img"));
      const last = Math.max(...["homeDaily", "homeOther", "homeStreaks"].map((id) => {
        const e = document.getElementById(id); return e && !e.hidden ? e.getBoundingClientRect().bottom : 0; }));
      return {
        present: !!box, want: want.length, got: got.length,
        same: want.length > 0 && want.join() === got.join(),
        self: got.some((h) => location.pathname.indexOf(h) === 0),
        pictures: arts.filter((i) => i && i.complete && i.naturalWidth > 0).length,
        below: !!box && box.getBoundingClientRect().top >= last - 1,
      };
    });
    const football = g.startsWith("football/");
    /* WITH NO OTHER GAME TO OFFER THERE IS NO BOX, and that is the check then.
       Since 26 Nov 2026 a theme's sheet can name no other game at all -- every
       Friends game was unlisted that day -- and a "More games" heading over
       nothing would be the page offering what the site no longer advertises.
       This demanded a box with at least one chip, went red on a page that was
       right, and then crashed measuring a box that was correctly not there. */
    if (mg.want === 0) {
      t(`${g}: its theme's sheet offers no other game, so there is no More games box and no empty heading`,
        !mg.present && mg.got === 0, JSON.stringify(mg));
    } else {
    t(`${g}: More games lists every other listed game of this theme, not this one, under the rest of the page${football ? ", each with its picture" : ", with no borrowed pictures"}`,
      mg.present && mg.same && !mg.self && mg.below && (football ? mg.pictures === mg.got : mg.pictures === 0),
      JSON.stringify(mg));
    /* LONG NAMES STILL FIT THE PHONE. A 1fr column will not shrink below its
       text, so two long names side by side pushed the landing to 446px on a
       375px screen and cut every card off (found by the Friends Word Search
       session, 28 Sep 2026). The longest a name could reasonably be is put
       into every chip, and the page must stay the width of the screen. */
    const fits = await page.evaluate(() => {
      document.querySelectorAll("#moreGames .mg-name").forEach((n) => {
        n.textContent = "A Very Long Game Name Indeed XI: Friends Edition";
      });
      /* THE CHIPS, not only the page: a page whose parent clips its overflow
         stays the width of the screen while the chips run off the edge and are
         cut -- which is what the first version of this check could not see
         (proven: it passed with the old 1fr rule in place). */
      const box = document.getElementById("moreGames").getBoundingClientRect();
      const right = Math.max(...[...document.querySelectorAll("#moreGames .mg-chip")].map((c) => c.getBoundingClientRect().right));
      return { doc: document.documentElement.scrollWidth, vw: innerWidth,
               chipsRight: Math.round(right), boxRight: Math.round(box.right) };
    });
    t(`${g}: More games with long names stays inside the phone -- the page and every chip`,
      fits.doc <= fits.vw + 1 && fits.chipsRight <= fits.boxRight + 1, JSON.stringify(fits));
    }
    await page.click("#homeOther");
    await wait(200);
    const open = await page.evaluate(() => ({
      boards: !document.getElementById("otherBoards").hidden,
      daily: getComputedStyle(document.getElementById("homeDaily")).display !== "none" &&
        document.getElementById("homeDaily").getBoundingClientRect().height > 0,
      more: !!document.getElementById("moreGames") && getComputedStyle(document.getElementById("moreGames")).display !== "none",
      previous: !!document.querySelector("#otherBoards #homePrevious") &&
        /PREVIOUS DAILIES/.test(document.querySelector("#otherBoards #homePrevious").textContent.toUpperCase()),
    }));
    await page.click("#otherBack");
    await wait(200);
    const back = await page.evaluate(() => document.getElementById("otherBoards").hidden &&
      document.getElementById("homeDaily").getBoundingClientRect().height > 0);
    t(`${g}: Other boards opens its boards (Previous dailies among them) in place of the daily, and Back returns`,
      m.closed && open.boards && !open.daily && open.previous && !open.more && back && errors.length === 0,
      JSON.stringify(Object.assign({ back, errors }, open)));
    await context.close();
  }

  /* ONE COLUMN ON A TABLET, where it used to be two: the owner's iPad, 27 Sep
     2026, "make this a singular column, not 2". At the width the streaks sat
     beside the daily, they now sit under Other boards, the three share one
     left edge, and More games comes after them. */
  {
    const context = await browser.newContext({ viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(ORIGIN + "/football/crossword/", { waitUntil: "networkidle" });
    await wait(600);
    const c = await page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect();
      const d = r("homeDaily"), o = r("homeOther"), st = r("homeStreaks"), mg = r("moreGames");
      return { stacked: d.bottom <= o.top + 1 && o.bottom <= st.top + 1 && st.bottom <= mg.top + 1,
        oneEdge: Math.abs(d.left - st.left) < 2 && Math.abs(d.left - mg.left) < 2,
        widths: [Math.round(d.width), Math.round(st.width)] };
    });
    t("tablet: one column -- the daily, Other boards, the streaks, then More games, on one left edge",
      c.stacked && c.oneEdge, JSON.stringify(c));
    await context.close();
  }
}

/* ---- the crossword's clues, by size --------------------------------------
   The crossword was locked before this suite existed and render_test measures
   its board; what is proved here is the owner's clue rule of 26 Sep 2026: "I
   don't think it's right to ever show both current and all questions below.
   If all doesn't fit on the right then only show current." Two layouts only:
   every clue in a column to the RIGHT where it fits, or the current clue
   alone under the board. It replaced the 24 Sep rule ("lets try all clues
   under board") that these checks used to hold an upright iPad to. */
async function openCrossword([name, viewport, touch]) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(ORIGIN + "/football/crossword/", { waitUntil: "networkidle" });
  const via = page.locator("#dailyBtn");
  if (await via.count()) await via.evaluate((el) => el.click());
  await page.waitForSelector("#kickOffBtn:not([disabled])", { timeout: 12000 });
  await page.click("#kickOffBtn");
  await page.waitForFunction(() => !document.querySelector("#startOverlay")?.classList.contains("show"), null, { timeout: 8000 });
  /* Stays fixed: the crossword fits its board and clue panel with nothing
     here that says when it has finished. */
  await wait(800);
  return { page, context };
}
function measureClues() {
  const vis = (e) => !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0;
  const r = (e) => e.getBoundingClientRect();
  const block = document.getElementById("cluesBlock"), wrap = document.querySelector(".grid-wrap");
  const cell = [...document.querySelectorAll(".cell")].find((c) => vis(c) && !c.classList.contains("block"));
  const b = vis(block) ? r(block) : null, w = r(wrap);
  return {
    shown: vis(block),
    under: !!b && b.top >= w.bottom - 1,
    right: !!b && b.left >= w.right - 1,
    inside: !!b && b.top >= 0 && b.bottom <= innerHeight + 1,
    lists: block ? block.querySelectorAll(".clue-col").length : 0,
    items: block ? block.querySelectorAll("li").length : 0,
    cell: cell ? Math.round(r(cell).width) : 0,
    nowClue: vis(document.getElementById("nowClue")),
    scroll: document.documentElement.scrollHeight - innerHeight,
  };
}
if (!ONLY || ONLY === "crossword") {
  console.log(`\ncrossword: the clues, by size`);
  /* The owner's Fire tablet upright is 800 x 1208 (MobileApp, 27 Sep 2026):
     it is where the stacked lists were seen. */
  for (const [label, viewport] of [["fire-hd upright", { width: 800, height: 1208 }], ["ipad-air upright", { width: 820, height: 1180 }], ["ipad upright", { width: 768, height: 1024 }], ["app tablet upright", { width: 720, height: 1055 }]]) {
    const { page, context } = await openCrossword([label, viewport, true]);
    const m = await page.evaluate(measureClues);
    t(`${label}: the current clue only -- no list of clues under the board -- and the page does not scroll`,
      !m.shown && !m.under && m.nowClue && m.scroll <= 1, JSON.stringify(m));
    t(`${label}: the squares keep their reading size (32px or more) and the current clue is still by the keys`,
      m.cell >= 32 && m.nowClue, JSON.stringify({ cell: m.cell, nowClue: m.nowClue }));
    /* THE BOARD KEEPS THE HEIGHT. Found in the app at 720x1055 (25 Sep 2026):
       the masthead, a toolbar wrapped onto two rows and the clue panel left
       the board frame 175px. The masthead goes (its strap moves into the
       bar), the toolbar is one row, and the frame has at least 40% of the
       screen. */
    const room = await page.evaluate(() => {
      const vis = (e) => !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0;
      const head = document.querySelector("body > header:not(.xic-bar)");
      const tbar = document.querySelector(".tbar");
      return { masthead: vis(head), tbarH: tbar ? Math.round(tbar.getBoundingClientRect().height) : 0,
        frame: Math.round(document.querySelector(".grid-wrap").getBoundingClientRect().height), vh: innerHeight,
        /* The board's name is the family's top bar now (25 Sep 2026), not the
           site bar's strap. */
        barTitle: vis(document.getElementById("xiBar")),
        parts: [...document.querySelectorAll(".stage > *, .stage > * > *")].filter(vis)
          .map((e) => (e.id || e.className || e.tagName).toString().split(" ")[0] + ":" + Math.round(e.getBoundingClientRect().height)).join(" ") };
    });
    t(`${label}: the board frame keeps at least 35% of the screen; the board is named in the family's top bar and the toolbar is one row`,
      /* 35%, not 40: the family's top bar (approved 25 Sep 2026) takes a line
         of its own above the buttons. The floor is here to refuse the 17% the
         app found, and 35% still refuses it by double. */
      !room.masthead && room.barTitle && room.tbarH <= 64 && room.frame >= room.vh * 0.35, JSON.stringify(room));
    await context.close();
  }
  {
    const { page, context } = await openCrossword(VIEWPORTS[1]);
    const m = await page.evaluate(measureClues);
    t("phone-412: the one clue under the board, and no list", !m.shown && m.nowClue, JSON.stringify(m));
    /* FIT WORD KEEPS THE BOARD. It hid every cell outside the answer in hand,
       and the owner, 24 Sep 2026: "it looks strange if its just a single
       word ... then you can select them manually". The rest is dimmed, still
       there and still tappable, and tapping one makes it the answer in hand. */
    /* Into Fit word first, by its own button: which mode a board OPENS in
       follows the size its squares would be, and that moved when the family's
       top bar took a line (25 Sep 2026). What is proved here is Fit word. */
    if (!(await page.evaluate(() => document.body.classList.contains("focus-word")))) {
      await page.click("#fxFit");
      await until(page, () => document.body.classList.contains("focus-word"));
      await wait(400);   // the dimming is a transition; read it once it has run
    }
    const fw = await page.evaluate(async () => {
      const inWord = document.body.classList.contains("focus-word");
      const other = [...document.querySelectorAll(".cell")].find((c) =>
        !c.classList.contains("block") && !c.classList.contains("in-word") && c.getBoundingClientRect().width > 0);
      if (!other) return { inWord, other: false };
      const cs = getComputedStyle(other);
      other.setAttribute("data-lock-test", "1");
      const r = other.getBoundingClientRect();
      return { inWord, other: true, opacity: Number(cs.opacity), taps: cs.pointerEvents !== "none",
        label: (document.getElementById("fxFit") || {}).textContent,
        x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    /* A REAL TAP at the square's place on the screen, not a click dispatched
       from script: a script click reaches a cell with pointer-events:none and
       would pass the very rule this is here to refuse. */
    if (fw.other) {
      await page.touchscreen.tap(fw.x, fw.y);
      /* It was picked for being outside the answer in hand. */
      await until(page, () => { const c = document.querySelector("[data-lock-test]");
        return !!c && (c.classList.contains("in-word") || c.classList.contains("active")); });
      fw.nowInWord = await page.$eval("[data-lock-test]", (c) => c.classList.contains("in-word") || c.classList.contains("active"));
    }
    t("phone-412: in Fit word the rest of the board is dimmed, not hidden, and can be tapped",
      fw.inWord && fw.other && fw.opacity > 0.2 && fw.opacity < 1 && fw.taps, JSON.stringify(fw));
    t("phone-412: tapping a dimmed square makes its answer the one in hand", fw.nowInWord, JSON.stringify(fw));
    t("phone-412: the button names the other half of the pair, Fit board", fw.label === "Fit board", String(fw.label));
    /* A LONG PRESS ON A CONTROL SELECTS NOTHING. In the app a held Fit board
       pill selected its words and raised Android's Copy / Share bar over the
       board (25 Sep 2026). */
    const sel = await page.evaluate(() => ["#fxFit", ".fx-zoom button", ".osk button", ".nc-arrow"].map((q) => {
      const e = document.querySelector(q);
      return q + ":" + (e ? getComputedStyle(e).userSelect : "missing");
    }));
    t("phone-412: the board's controls and keys cannot be selected as text", sel.every((x) => x.endsWith(":none")), sel.join(" "));
    await context.close();
  }
  {
    const { page, context } = await openCrossword(VIEWPORTS[3]);
    const m = await page.evaluate(measureClues);
    t("desktop: every clue, to the right of the board", m.shown && m.right && m.inside && m.lists >= 2, JSON.stringify(m));
    await context.close();
  }
  /* THE OLD-LINK BANNER IS ONE LINE HERE TOO. The crossword's play screen is
     body.flex-layout, not body.locked, so the shared one-line rules missed it
     and an old link's banner stood as a two-line sentence over the board
     (found in the app on an upright tablet, 25 Sep 2026). */
  for (const vp of [VIEWPORTS[1], ["app tablet upright", { width: 720, height: 1055 }, true]]) {
    const { page, context } = await openCrossword(vp);
    const b = await page.evaluate(async () => {
      window.XIChrome.permalink.aged("crossword", 4);
      dispatchEvent(new Event("resize"));
      /* Stays fixed: the check is that the board's refit does NOT scroll. */
      await new Promise((r) => setTimeout(r, 400));
      const box = document.querySelector(".xic-aged");
      const vis = (sel) => { const e = box && box.querySelector(sel); return !!e && getComputedStyle(e).display !== "none"; };
      return { there: !!box, h: box ? Math.round(box.getBoundingClientRect().height) : 0,
        short: vis(".xic-aged-short"), long: vis(".xic-aged-long"),
        scroll: document.documentElement.scrollHeight - innerHeight };
    });
    t(`${vp[0]}: an old-link banner over the crossword is one short line and the page does not scroll`,
      b.there && b.short && !b.long && b.h <= 50 && b.scroll <= 1, JSON.stringify(b));
    await context.close();
  }
  /* THE FAMILY'S FULL TIME, on the crossword's own sheet (#doneOverlay) with
     its own stylesheet. Drawn with the sample rather than by solving a board:
     offline_test plays the real page to the whistle and reads what it drew;
     what is under test here is where it sits, at its fullest. */
  /* THE KEYS SCALE UP ON A TABLET. The owner, twice from an iPad on its side
     on 26 Sep 2026: "Keyboard is still far too small on iPad". The keys were
     92px wide and 34px tall -- a landscape cap meant for short screens caught
     the iPad too. On a tablet they take the family's tablet size
     (shared/xi-keys.css), the letters grow with them, and the page still
     does not scroll: the board takes what is left, as it always has. */
  console.log(`\ncrossword: the keys on a tablet`);
  /* The owner's own iPad is a 13-inch Pro: 1376 x 1008 on its side inside
     the safe area (MobileApp, 26 Sep 2026). */
  /* And the owner's Fire tablet in the app: 1280 x 800 CSS less Android's
     bars, about 1280 x 728 on its side (MobileApp, 27 Sep 2026). It was the
     one that turned into "Turn your phone upright" when the keys grew. */
  for (const [label, viewport] of [["fire-hd on its side", { width: 1280, height: 728 }], ["ipad-pro-13 on its side", { width: 1376, height: 980 }], ["ipad-air on its side", { width: 1180, height: 820 }], ["ipad on its side", { width: 1024, height: 768 }], ["ipad-air upright", { width: 820, height: 1180 }]]) {
    const { page, context } = await openCrossword([label, viewport, true]);
    const k = await page.evaluate(() => {
      const key = document.querySelector(".osk-key:not(.wide):not(.go)");
      const r = key.getBoundingClientRect();
      const vis = (e) => getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0;
      const cell = [...document.querySelectorAll(".cell")].find((c) => vis(c) && !c.classList.contains("block"));
      const row = [...document.querySelector(".osk-row").children].map((e) => e.getBoundingClientRect());
      const span = row.length ? (row[row.length - 1].right - row[0].left) / innerWidth : 0;
      return { w: Math.round(r.width), h: Math.round(r.height), font: parseFloat(getComputedStyle(key).fontSize),
        span: Math.round(span * 100),
        cell: cell ? Math.round(cell.getBoundingClientRect().width) : 0, scroll: document.documentElement.scrollHeight - innerHeight,
        rotate: document.body.classList.contains("rotate-needed") };
    });
    t(`${label}: the keys are tablet-sized -- at least 48px tall, letters at least 22px -- and the page does not scroll`,
      k.h >= 48 && k.font >= 22 && k.scroll <= 1, JSON.stringify(k));
    /* And across: a keyboard in the middle of a wide screen is the same
       complaint turned sideways. The top row spans most of the width. */
    t(`${label}: and the top row spans at least 85% of the screen's width`, k.span >= 85, `${k.span}%`);
    /* ACROSS / DOWN, ONE TAP APART (the owner, 6 Oct 2026). On a tablet on its
       side the list is a panel beside the board that scrolls, and the Down
       clues began below its visible part with no scrollbar to say so. A real
       tap on DOWN must bring the first Down clue into the panel's visible
       part, and fill the DOWN tab. */
    if (!/upright/.test(label)) {
      /* From ACROSS, by a tap on it -- the panel may open scrolled to the
         clue in hand, which can be a Down one. */
      const tabAt = (to) => page.evaluate((to) => {
        const tabs = document.getElementById("clueTabs");
        const b = tabs && tabs.querySelector('[data-to="' + to + '"]');
        if (!b || getComputedStyle(tabs).display === "none") return null;
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      }, to);
      const ac = await tabAt("acrossList");
      if (ac) { await page.touchscreen.tap(ac.x, ac.y); await wait(700); }
      const before = await page.evaluate(() => {
        const tabs = document.getElementById("clueTabs"), panel = document.getElementById("cluesBlock");
        if (!tabs || getComputedStyle(tabs).display === "none") return { tabs: false };
        const li = document.querySelector("#downList li"), p = panel.getBoundingClientRect(), r = li.getBoundingClientRect();
        return { tabs: true, overflows: panel.scrollHeight > panel.clientHeight + 1,
          downSeen: r.top >= p.top && r.bottom <= p.bottom + 1,
          acrossOn: tabs.querySelector('[data-to="acrossList"]').classList.contains("on"),
          downOn: tabs.querySelector('[data-to="downList"]').classList.contains("on") };
      });
      const dn = await tabAt("downList");
      if (dn) { await page.touchscreen.tap(dn.x, dn.y); await wait(700); }
      const after = await page.evaluate(() => {
        const panel = document.getElementById("cluesBlock"), tabs = document.getElementById("clueTabs");
        const li = document.querySelector("#downList li");
        if (!panel || !li) return { li: false };
        const p = panel.getBoundingClientRect(), r = li.getBoundingClientRect(), t = tabs.getBoundingClientRect();
        return { li: true, seen: r.top >= t.bottom - 1 && r.bottom <= p.bottom + 1,
          downOn: tabs.querySelector('[data-to="downList"]').classList.contains("on"),
          acrossOn: tabs.querySelector('[data-to="acrossList"]').classList.contains("on") };
      });
      t(`${label}: the clue panel has ACROSS and DOWN tabs, and a tap on DOWN shows the first Down clue, DOWN filled`,
        before.tabs && before.acrossOn && !before.downOn && (!before.overflows || !before.downSeen) &&
          after.li && after.seen && after.downOn && !after.acrossOn,
        JSON.stringify({ before, after }));
    }
    /* A tablet plays on its side; only a phone is asked to turn. */
    t(`${label}: and the board is played, not refused with "turn your phone upright"`, !k.rotate);
    /* The height comes out of the board, so the board is held to what the
       other tablet checks hold it to: its squares at reading size. */
    t(`${label}: and the squares keep their reading size (32px or more)`, k.cell >= 32, JSON.stringify({ cell: k.cell }));
    if (process.env.LOCK_SHOTS) await page.screenshot({ path: path.join(process.env.LOCK_SHOTS, `crossword-${label.replace(/ /g, "-")}-keys.png`) });
    await context.close();
  }
  /* TURNED UPRIGHT, THE KEYS FOLLOW. The owner's iPad, 27 Sep 2026: "It seems
     to sometimes open in reduced keyboard" -- after a rotation the keys and
     the stats card sat in the middle 63% until a later rotation. Measured
     here from the page's side: laid out on its side, then turned, the
     keyboard must span the upright width. */
  {
    const { page, context } = await openCrossword(["ipad-pro-13 turned", { width: 1376, height: 980 }, true]);
    await page.setViewportSize({ width: 1032, height: 1324 });
    await wait(600);
    const k = await page.evaluate(() => {
      const row = [...document.querySelector(".osk-row").children].map((e) => e.getBoundingClientRect());
      const card = document.querySelector("[class*=xmb]");
      return { span: Math.round((row[row.length - 1].right - row[0].left) / innerWidth * 100),
        card: card ? Math.round(card.getBoundingClientRect().width) : 0, vw: innerWidth };
    });
    t("ipad-pro-13 turned from its side to upright: the keys span the new width (85% or more)",
      k.span >= 85, JSON.stringify(k));
    await context.close();
  }
  /* THE POSITIVE CONTROL for the check above: a phone on its side is still
     asked to turn upright, so "no prompt" on a tablet is the rule working and
     not the prompt gone. */
  {
    /* Opened by script, not openCrossword: the prompt this proves covers
       the Kick off button that helper presses. */
    const context = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(ORIGIN + "/football/crossword/", { waitUntil: "networkidle" });
    await page.evaluate(() => { const b = document.getElementById("dailyBtn") || document.getElementById("homeDaily"); if (b) b.click(); });
    await page.waitForSelector("#kickOffBtn:not([disabled])", { timeout: 12000 });
    await page.evaluate(() => document.getElementById("kickOffBtn").click());
    await until(page, () => document.body.classList.contains("rotate-needed"));
    const turned = await page.evaluate(() => document.body.classList.contains("rotate-needed"));
    t("phone on its side (915 x 412): still asked to turn upright", turned === true, String(turned));
    await context.close();
  }
  /* AND THE RULE ITSELF, where this harness can see it. Its sample board is
     smaller than production's, so at the Fire's own 1280 x 728 it never
     trips the prompt with or without the rule; at 1280 x 610 -- still a
     tablet, above the 600px floor -- it does, so this is the case that
     fails if a tablet is ever refused again. */
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 610 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(ORIGIN + "/football/crossword/", { waitUntil: "networkidle" });
    await page.evaluate(() => { const b = document.getElementById("dailyBtn") || document.getElementById("homeDaily"); if (b) b.click(); });
    await page.waitForSelector("#kickOffBtn:not([disabled])", { timeout: 12000 });
    await page.evaluate(() => document.getElementById("kickOffBtn").click());
    await wait(1200);
    const turned = await page.evaluate(() => document.body.classList.contains("rotate-needed"));
    t("a short tablet on its side (1280 x 610) plays, and is not asked to turn", turned === false, String(turned));
    await context.close();
  }
  console.log(`\ncrossword: Full Time`);
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1], VIEWPORTS[3]]) {
    const { page, context } = await openCrossword(vp);
    await page.evaluate((sample) => {
      window.XIFullTime.panel(document.getElementById("ftPanel"),
        Object.assign({}, sample, { league: { text: "3rd · Arsenal qualified for the Champions League.", open() {} } }));
      document.getElementById("doneOverlay").classList.add("show");
    }, FT_SAMPLE("crossword", "Crossword XI"));
    await wait(400);                                  // the sheet's pop-in
    await panelCheck(page, vp[0], "crossword");
    await context.close();
  }
}

/* ---- the family's top bar --------------------------------------------------
   The owner, 25 Sep 2026: "make the top bar the same on every game" -- "you
   could not tell they are made by the same person". One bar
   (shared/xi-matchbar.js), approved with five slots in one order: Progress ·
   Clock · Score · Worth · Subs. Asked of every game, in play, the way each is
   opened above: the bar is there, its slots are those five in that order, its
   first line names the game, and it sits at the same place and size on every
   game -- measured against the others, not against a number written here. */
if (!ONLY || ONLY === "bar") {
  console.log(`\nthe family's top bar`);
  const WANT = ["Progress", "Clock", "Score", "Worth", "Subs"];
  const openers = {
    pitch: (g, vp) => open(g, g.boards[0], vp), quiz: openQuiz, slider: openSlider, duel: openDuel,
    codeword: openCodeword, grid: openGrid, profile: openProfile, wordsearch: openWS,
    lightning: openLightning,
  };
  for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
    const seen = [];
    const games = [...Object.entries(LOCKED).map(([id, g]) => [id, () => openers[g.kind](g, vp)]),
                   ["crossword", () => openCrossword(vp)]];
    for (const [id, go] of games) {
      const { page, context } = await go();
      await wait(300);
      /* A DOUBLE TAP DOES NOT ZOOM (the owner, 30 Sep 2026, on Scrambled in
         the app: "if I double click in the app it zooms in"). Two quick taps
         are ordinary play on every board; pinch zoom is left alone. */
      const touch = await page.evaluate(() => getComputedStyle(document.body).touchAction);
      t(`${vp[0]} ${id}: two quick taps are play, not a zoom (touch-action ${touch})`, touch === "manipulation");
      const b = await page.evaluate(() => {
        const bar = document.getElementById("xiBar");
        if (!bar || !bar.classList.contains("xmb")) return { missing: !bar ? "no #xiBar on the page" : "not mounted", XIBar: typeof window.XIBar };
        const r = bar.getBoundingClientRect();
        return { shown: r.height > 0 && getComputedStyle(bar).display !== "none",
          labels: [...bar.querySelectorAll(".xmb-l")].map((e) => e.textContent.trim()),
          name: bar.querySelector(".xmb-name").textContent.trim(),
          left: Math.round(r.left), width: Math.round(r.width), top: Math.round(r.top), height: Math.round(r.height),
          /* The site bar's own button, which a game's CSS must not restyle. */
          signin: (() => { const s = document.querySelector(".xic-signin");
            return s ? getComputedStyle(s).textTransform + " " + getComputedStyle(s).fontFamily.split(",")[0] : null; })(),
          /* A reading the bar stands in for, still drawn beside it. Each is
             named: the crossword's readouts, HiLo's on offer and banked,
             Ballpark's seconds-and-points line and its pips (the pips alone
             carry aria-label=Progress; Who Am I's #ladder is a control), and
             Word Search's "0 of 11" and bar. The owner, 26 Sep 2026: "Remove
             the duplicates". */
          twice: [".tb-readouts", "#callWorth", "#banked", "#tension", "#ladder[aria-label=Progress]",
            "#side .foundCount", "#side .progress"]
            .flatMap((q) => [...document.querySelectorAll(q)])
            .filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.width > 0; })
            .map((e) => e.id || e.className).join(" ") };
      });
      /* ONE BAR, NOT TWO. MobileApp's re-shoot of 26 Sep 2026 found the
         crossword's old readings -- 0' | 0/11 | 114 PTS -- still under the bar
         on a phone, where a layout rule outranked the one hiding them. */
      if (b && !b.missing) t(`${vp[0]} ${id}: nothing under the bar repeats its readings`, b.twice === "", b.twice ? "shown: " + b.twice : "");
      t(`${vp[0]} ${id}: the family's bar, its five slots in order, naming the game`,
        !!b && b.shown && b.labels.join(",") === WANT.join(",") && / XI/.test(b.name), JSON.stringify(b));
      if (b) seen.push([id, b]);
      await context.close();
    }
    /* THE SAME PLACE AND SIZE ON EVERY GAME, against the family's own median:
       a bar that is present but sits somewhere else in one game is the
       inconsistency the owner named. */
    const med = (k) => { const v = seen.map(([, b]) => b[k]).sort((a, z) => a - z); return v[Math.floor(v.length / 2)]; };
    const M = { left: med("left"), width: med("width"), top: med("top"), height: med("height") };
    const off = seen.filter(([, b]) => Math.abs(b.left - M.left) > 3 || Math.abs(b.width - M.width) > 6 ||
      Math.abs(b.top - M.top) > (vp[1].width >= 900 ? 18 : 6) || Math.abs(b.height - M.height) > 3)
      .map(([id, b]) => `${id} ${b.left},${b.top} ${b.width}x${b.height}`);
    /* THE SITE BAR LOOKS THE SAME ON EVERY GAME: Grid's page-wide button rule
       put its "Sign in" in capitals and nobody else's (26 Sep 2026). */
    const looks = [...new Set(seen.map(([, b]) => b.signin))];
    t(`${vp[0]}: the site bar's Sign in looks the same on every game`,
      seen.length >= 10 && looks.length === 1 && looks[0] !== null,
      seen.map(([id, b]) => `${id}=${b.signin}`).filter((x, i, all) => looks.length > 1 || i === 0).join("; "));
    t(`${vp[0]}: the bar sits at the same place and size on every game`, seen.length >= 10 && off.length === 0,
      off.length ? `off the family's ${M.left},${M.top} ${M.width}x${M.height}: ${off.join("; ")}` : `${seen.length} games at ${M.left},${M.top} ${M.width}x${M.height}`);
  }
}

/* ---- the family's keyboard -------------------------------------------------
   The owner, 25 Sep 2026: "make the keyboards the same on every game too but
   obviously only where a keyboard is needed". WHICH GAMES TYPE is read from
   the pages -- a game that loads shared/xi-keys.js -- not listed here, so a
   game that gains a keyboard is asked about by existing. Each is opened in
   play on a touch phone and asked: the family's three QWERTY rows, Enter at
   the left of the bottom row where the game has one and delete at the right,
   a game's own keys only in one row above the letters -- and no keyboard at
   all on a game that does not type. */
if (!ONLY || ONLY === "keys") {
  console.log(`\nthe family's keyboard`);
  const fs = await import("node:fs");
  const types = (dir) => /shared\/xi-keys\.js/.test(fs.readFileSync(dir + "/index.html", "utf8"));
  const openers = {
    pitch: (g, vp) => open(g, g.boards[0], vp), quiz: openQuiz, slider: openSlider, duel: openDuel,
    codeword: openCodeword, grid: openGrid, profile: openProfile, wordsearch: openWS,
    lightning: openLightning,
  };
  const vp = VIEWPORTS[1];
  const games = [...Object.entries(LOCKED).map(([id, g]) => [id, g.path.replace(/^\/|\/$/g, ""), () => openers[g.kind](g, vp)]),
                 ["crossword", "football/crossword", () => openCrossword(vp)]];
  const ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
  let typing = 0;
  for (const [id, dir, go] of games) {
    const wants = types(dir);
    const { page, context } = await go();
    await wait(300);
    const k = await page.evaluate(() => {
      const boards = [...document.querySelectorAll(".osk")].filter((e) => e.getBoundingClientRect().height > 0 &&
        getComputedStyle(e).display !== "none");
      if (!boards.length) return null;
      const rows = [...boards[0].querySelectorAll(".osk-row")].map((r) => ({
        extra: r.classList.contains("osk-extra"),
        keys: [...r.querySelectorAll(".osk-key")].map((b) => b.getAttribute("data-key")),
      }));
      return { count: boards.length, rows };
    });
    if (!wants) {
      t(`${id}: types nothing, so draws no keyboard`, k === null, k ? JSON.stringify(k) : "");
    } else {
      typing++;
      const letters = k ? k.rows.filter((r) => !r.extra) : [];
      const extra = k ? k.rows.filter((r) => r.extra) : [];
      const bare = letters.map((r) => r.keys.filter((x) => x.length === 1).join(""));
      const last = letters[2] ? letters[2].keys : [];
      const enterOk = !last.includes("ENTER") || last[0] === "ENTER";
      const backOk = last.includes("BACK") && last[last.length - 1] === "BACK";
      const extraOk = k && (extra.length === 0 || (extra.length === 1 && k.rows[0].extra));
      t(`${id}: the family's keyboard -- the three QWERTY rows, Enter bottom left if it has one, delete bottom right, its own keys in one row above`,
        !!k && k.count === 1 && bare.join("|") === ROWS.join("|") && letters.length === 3 && enterOk && backOk && extraOk,
        k ? JSON.stringify(k.rows) : "no keyboard on screen");
      if (id === "codeword") {
        t("codeword: Pencil and Clear are its row above, and it has no Enter (a codeword submits nothing)",
          !!extra[0] && extra[0].keys.join(",") === "Pencil,Clear" && !last.includes("ENTER"), JSON.stringify(extra));
      }
      if (id === "grid" || id === "crossword") {
        t(`${id}: has an Enter, bottom left`, last[0] === "ENTER", JSON.stringify(last));
      }
    }
    await context.close();
  }
  /* A floor derived from the pages, so a run that opened nothing cannot
     pass: every game that loads the keyboard was asked about. */
  const expected = games.filter(([, dir]) => types(dir)).length;
  t("every game that loads the keyboard was asked about", typing === expected && expected >= 5,
    `${typing} of ${expected}`);
}

/* ---- MONICA'S DOOR ON EVERY FRIENDS PAGE ---------------------------------
   The owner, 6 Oct 2026: "Anywhere with football themed colours like the
   green can be replaced with this new colour theme", and "Correct stay green".
   Asked of the browser, light and dark, on every Friends page and on a
   football one: the pitch family is purple there and green here, the frame is
   yellow there, and a right answer -- a Full Time box, drawn here as the panel
   draws it -- is football green on both. */
if (!ONLY || ONLY === "theme") {
  console.log(`\nthe Friends colours`);
  const PURPLE = "rgb(91, 60, 136)", GREEN = "rgb(30, 107, 69)", YELLOW = "rgb(232, 197, 71)";
  const FR = ["/friends/", "/friends/crossword/", "/friends/whoami/", "/friends/lightning/", "/friends/scrambled/",
    "/friends/vowels/", "/friends/wordsearch/", "/friends/quickfire/"];
  for (const [where, dark] of [...FR.map((f) => [f, false]), ["/friends/crossword/", true], ["/football/crossword/", false], ["/football/wordsearch/", false]]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 1 });
    if (dark) await context.addInitScript(() => { try { localStorage.setItem("xi.theme", "dark"); } catch (e) {} });
    const page = await context.newPage();
    await page.goto(ORIGIN + where, { waitUntil: "domcontentloaded" });
    const c = await page.evaluate(() => {
      const probe = (cls, prop) => { const e = document.createElement("div"); e.className = cls; document.body.appendChild(e);
        const v = getComputedStyle(e)[prop]; e.remove(); return v; };
      const swatch = (v) => { const e = document.createElement("div"); e.style.color = "var(" + v + ")"; document.body.appendChild(e);
        const c = getComputedStyle(e).color; e.remove(); return c; };
      return { set: document.documentElement.getAttribute("data-xi-set"), theme: document.documentElement.getAttribute("data-theme"),
        pitch: swatch("--pitch"), accent: swatch("--accent"), frame: swatch("--board-frame"), ok: swatch("--ok"),
        /* The panel's own box where the page loads the panel's stylesheet
           (a game); the token itself where it does not (the hub). */
        got: [...document.styleSheets].some((x) => /xi-fulltime\.css/.test(x.href || "")) ? probe("xft-b g", "backgroundColor") : swatch("--got") };
    });
    const friends = where.startsWith("/friends/");
    if (friends) {
      t(`${where}${dark ? " (dark)" : ""}: stamped Friends; the pitch and the accent are purple, the frame yellow`,
        c.set === "friends" && (dark ? c.theme === "dark" && c.pitch !== GREEN : c.pitch === PURPLE && c.accent === PURPLE) &&
          c.frame === YELLOW, JSON.stringify(c));
    } else {
      /* The accent is the game's own kit colour on football (the word
         search's is blue), so it is asked only not to be purple. */
      t(`${where}: football stays football -- a green pitch, no purple accent, no yellow frame`,
        c.set === "football" && c.pitch === GREEN && c.accent !== PURPLE && c.frame !== YELLOW, JSON.stringify(c));
    }
    t(`${where}${dark ? " (dark)" : ""}: and a right answer is green, a Full Time box as the panel draws it`,
      dark ? c.got !== PURPLE && /^rgb\(44, 138, 92\)$/.test(c.got) : c.got === GREEN, JSON.stringify({ got: c.got, ok: c.ok }));
    await context.close();
  }
}

/* ---- THE FRONT DOOR: EVERY GAME TAKES ITS OWN CLICK -----------------------
   The owner, 26 Nov 2026: "id like an home page that shows all + /football
   shows only football or click football on the root page". So a theme's card
   lists its games as links, and the rest of the card leads to the theme. The
   card's own link is one stretched layer over the whole card, and a link under
   that layer looks right and opens the wrong page: on the first build every
   game's name opened /football/. Nothing that reads the markup can see that --
   the hrefs were all correct -- so it is asked of the browser, by where a
   click at each link's centre actually lands. */
if (!ONLY || ONLY === "door") {
  console.log(`\nthe front door`);
  for (const [vp, size] of [["phone-360", { width: 360, height: 640 }], ["desktop", { width: 1440, height: 900 }]]) {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(ORIGIN + "/", { waitUntil: "domcontentloaded" });
    const d = await page.evaluate(() => {
      const hrefAt = (x, y) => { const e = document.elementFromPoint(x, y); const a = e && e.closest("a"); return a ? a.getAttribute("href") : null; };
      return [...document.querySelectorAll(".pk-card")].map((card) => {
        const go = card.querySelector("a.pk-go"), box = card.getBoundingClientRect(), name = card.querySelector(".pk-name").getBoundingClientRect();
        return {
          go: go.getAttribute("href"),
          title: hrefAt(name.left + 10, name.top + name.height / 2),
          button: hrefAt(go.getBoundingClientRect().left + 12, go.getBoundingClientRect().top + 12),
          games: [...card.querySelectorAll(".pk-games a")].map((a) => { const b = a.getBoundingClientRect();
            a.scrollIntoView({ block: "center" }); const c = a.getBoundingClientRect();
            return { href: a.getAttribute("href"), lands: hrefAt(c.left + c.width / 2, c.top + c.height / 2), h: Math.round(b.height) }; }),
          wide: Math.round(box.width),
        };
      }).concat([{ overflow: document.documentElement.scrollWidth - innerWidth }]);
    });
    const cards = d.filter((c) => c.games), games = cards.flatMap((c) => c.games);
    t(`${vp}: the front door drew a card with games on it`, cards.length >= 1 && games.length >= 2, `${cards.length} cards, ${games.length} games`);
    t(`${vp}: a click on each game's name lands on that game, not on its theme`,
      games.length >= 2 && games.every((g) => g.lands === g.href), games.filter((g) => g.lands !== g.href).map((g) => g.href + " -> " + g.lands).join(", "));
    t(`${vp}: and a click on the card's title or its button goes to the theme`,
      cards.every((c) => c.title === c.go && c.button === c.go), cards.map((c) => c.title + " " + c.button).join(", "));
    t(`${vp}: each game's link is a finger tall`, games.every((g) => g.h >= 44), games.map((g) => g.h).join(","));
    t(`${vp}: and nothing runs off the side`, d[d.length - 1].overflow <= 0, String(d[d.length - 1].overflow));
    await context.close();
  }
}

/* ---- the site's own bar fits ------------------------------------------------
   Between 431 and 476px wide seven games' bars were wider than the screen and
   the page slid sideways, live, until 22 Dec 2026: the sizes above are a phone
   and a desktop, and the fault sat between them. So the bar is measured at the
   narrowest phone and on both sides of each width where it changes, signed out
   and with a name in it, and the Beta tag must be whole and add no height. */
if (!ONLY || ONLY === "bar") {
  console.log("\nthe site's bar fits");
  const pages = ["/", "/football/", ...Object.values(LOCKED).map((g) => g.path), ...Object.keys(ELSEWHERE).map((d) => `/${d}/`)];
  for (const w of [320, 380, 381, 430, 431, 476, 560, 561]) {
    const context = await browser.newContext({ viewport: { width: w, height: 760 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    /* Moving on from a page that has opened a board sends its play count as a
       beacon, which goes round this suite's routing. Layout is the subject. */
    await page.addInitScript(() => { navigator.sendBeacon = () => true; });
    const bad = []; let seen = 0;
    for (const pg of pages) {
      await page.goto(ORIGIN + pg, { waitUntil: "load" });
      const m = await page.evaluate(() => {
        const bar = [...document.querySelectorAll(".xic-bar")].find((b) => b.offsetParent !== null);
        if (!bar) return null;
        const read = () => { const tag = bar.querySelector(".xic-beta"), b = tag && tag.getBoundingClientRect();
          const next = bar.querySelector(".xic-right").getBoundingClientRect();
          return { over: Math.max(bar.scrollWidth - bar.clientWidth, document.documentElement.scrollWidth - innerWidth),
            tag: !!b && b.width >= 20 && b.left >= 0 && b.right <= next.left, tagH: b ? b.height : 0, burger: bar.querySelector(".xic-burger").offsetHeight }; };
        const si = bar.querySelector(".xic-signin"), ac = bar.querySelector(".xic-account");
        si.hidden = false; ac.hidden = true; const out = read();
        si.hidden = true; ac.hidden = false; ac.textContent = "Bartholomew"; const named = read();
        return { out, named };
      });
      if (!m) { bad.push(pg + " no bar"); continue; }
      seen++;
      for (const [who, r] of Object.entries(m)) if (r.over > 0 || !r.tag || r.tagH >= r.burger) bad.push(`${pg} ${who} ${JSON.stringify(r)}`);
    }
    t(`${w}px: the bar fits on every page, with the Beta tag whole`, seen === pages.length && !bad.length, bad.slice(0, 3).join("; ") || `${seen} pages`);
    await context.close();
  }
}

/* NOTHING THE BROWSER ASKED FOR WENT OVER A SOCKET. A route that sends a
   request to the network (route.continue, route.fetch) would bring back the
   hang serve() exists to end, and it would pass every check here on a quiet
   machine. Asked only when the run opened pages, so a run that reached none
   cannot claim it. */
t("every page request was answered in this process, none over the socket",
  answeredHere > 0 && browserOnSocket === 0, `${answeredHere} answered here, ${browserOnSocket} over the socket`);

await browser.close();
server.close();
done();
