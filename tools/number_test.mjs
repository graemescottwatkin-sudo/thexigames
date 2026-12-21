/* number_test.mjs — boards count from #1 again, and nobody loses a result.
 *
 *   node tools/number_test.mjs        (from the repo root, jsdom installed)
 *
 * The owner, 18 December 2026: "I'd like to start the game counter from
 * scratch", "Today Friday is start day", "I want to start at #1", and "People
 * keep streaks and usage but lose old boards". shared/xi-number.js holds the
 * rule. Three things have to stay true together, and each is a block below:
 *
 *   - the number a player sees restarted, and the family's number did not. A
 *     result is filed under the family's number, so moving THAT would file a
 *     new result under an old key and tell a player they had already played;
 *   - no game offers a board from before the restart, by any door;
 *   - every page has the rule, before the first script that needs it.
 *
 * The queries are RUN, against the repo's own migrations in SQLite: a stub
 * cannot show that a bound has been dropped from real SQL.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const t = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };
const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };

let JSDOM = null;
try { ({ JSDOM } = await import("jsdom")); } catch (e) { /* said below */ }
let sqliteOk = true;
try { await import("node:sqlite"); } catch (e) { sqliteOk = false; }
/* ABSENT IS NOT A PASS. */
if (!JSDOM || !sqliteOk) { t("jsdom and node:sqlite are available", false, `jsdom ${!!JSDOM}, sqlite ${sqliteOk}`); done(); }

const { dailyNumber, dailyDayKey, dailyKey, FIRST_NO, shownNo, internalNo } = await import("../functions/_lib/daily.js");
const { GAMES, firstBoard, firstBoardDay, launchNumber } = await import("../functions/_lib/games.js");
const { PERMA_GAMES, boardKeys, todayKeyFor, validKey, keyForOldDate, permalinkPath, gamePath } = await import("../functions/_lib/permalink.js");
const { publishedNumbers } = await import("../functions/_lib/answers-page.js");

/* ONE READING OF THE CLOCK, handed to every side: noon on the ninth day of the
   new count, which is far enough in to have a past and an answers page open. */
const TODAY = FIRST_NO + 8;
const NOW = Date.parse(dailyDayKey(TODAY) + "T12:00:00Z");
Date.now = () => NOW;
const BEFORE = FIRST_NO - 1;

console.log("The two numbers");
/* The date is written out here and nowhere else in this file: it is the
   owner's, and a check that asked the code for it would agree with any date. */
t("No. 1 is Friday 18 December 2026", dailyDayKey(internalNo(1)) === "2026-12-18", dailyDayKey(internalNo(1)));
t("the family's own count did not move: 18 September 2026 is still its 1",
  dailyDayKey(1) === "2026-09-18" && dailyNumber(Date.parse("2026-12-18T12:00:00Z")) === 92);
t("and a result for that board is still filed under it, not under #1", dailyKey(internalNo(1)) === "daily:92", dailyKey(internalNo(1)));
t("one number turns into the other and back, for a thousand boards",
  Array.from({ length: 1000 }, (_, i) => i + 1).every((n) => shownNo(internalNo(n)) === n));
t("a board from before the restart has no number to show", shownNo(BEFORE) === null && shownNo(1) === null);
t("and nothing that is not a whole board number has one",
  [0, -1, 1.5, "x", "", null, undefined, true, NaN].every((v) => internalNo(v) === null) &&
  [1.5, "x", "", null, undefined, true, NaN].every((v) => shownNo(v) === null));

console.log("\nNo game offers a board from before the restart");
t("PRECONDITION: every game launched before it, so the bound is doing the work",
  GAMES.every((g) => launchNumber(g) === null || launchNumber(g) < FIRST_NO));
t("every game's oldest board is No. 1", GAMES.every((g) => firstBoard(g) === FIRST_NO && firstBoardDay(g) === "2026-12-18"),
  GAMES.filter((g) => firstBoard(g) !== FIRST_NO).join(", ") || GAMES.length + " games");
for (const g of Object.keys(PERMA_GAMES)) {
  t(`${g}: today is #9 in its address`, todayKeyFor(g, NOW) === "9" && permalinkPath(g, "9") === `${gamePath(g)}daily/9`, todayKeyFor(g, NOW));
}
t("a date from before it leads nowhere, and one after it leads to its number",
  keyForOldDate(dailyDayKey(BEFORE), NOW) === null && keyForOldDate("2026-12-20", NOW) === "3");
t("and the family's number is not an address", validKey("crossword", String(TODAY), NOW) === null);

/* A DATABASE HOLDING BOTH SIDES OF THE LINE, for every game kept in a table.
   Each table gets the day before the restart, the restart, and yesterday; the
   columns the query does not read are filled from the schema. */
const { quickfireEnv } = await import("./lock_fixtures.mjs");
const DAYS = [dailyDayKey(BEFORE), dailyDayKey(FIRST_NO), dailyDayKey(TODAY - 1)];
const env = await quickfireEnv(DAYS);
await env.DB.prepare("PRAGMA foreign_keys = OFF").run();
async function row(table, vals) {
  const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all();
  if (!results.length) throw new Error("no table " + table);
  const cols = results.filter((c) => c.name in vals || (c.notnull && c.dflt_value === null) || c.pk);
  await env.DB.prepare(`INSERT OR REPLACE INTO ${table} (${cols.map((c) => c.name).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
    .bind(...cols.map((c) => (c.name in vals ? vals[c.name] : /INT|REAL/i.test(c.type) ? 1 : "x"))).run();
}
await row("fr_puzzles", { mode: "daily", daily_no: BEFORE - launchNumber("crossword_fr") + 1, payload: "{}" });
let k = 0;
for (const day of DAYS) {
  k++;
  await row("ws_puzzles", { id: "XIWS-000" + k, status: "ready", payload: "{}" });
  await row("ws_schedule", { day, puzzle_id: "XIWS-000" + k });
  await row("fr_ws_puzzles", { id: "FRWS-000" + k, payload: "{}" });
  await row("fr_ws_schedule", { day, puzzle_id: "FRWS-000" + k });
  await row("fr_qf_daily", { play_date: day, status: "published" });
  await row("wa_board", { play_date: day, status: "published" });
  await row("fr_wa_board", { play_date: day, status: "published" });
  await row("gd_schedule", { day });
  await row("hl_schedule", { day });
  await row("bp_schedule", { day });
  await row("cw_schedule", { day });
}
for (const g of Object.keys(PERMA_GAMES)) {
  const keys = await boardKeys(env, g, NOW);
  t(`${g}: the list of its boards starts at #1`, keys.length >= 2 && Math.min(...keys.map(Number)) === 1 &&
    keys.every((x) => Number(x) >= 1 && Number(x) <= 9), keys.join(", "));
}
const LISTS = {
  wordsearch: async () => (await import("../functions/_lib/wsdata.js")).archive(env, NOW),
  wordsearch_fr: async () => (await import("../functions/_lib/frws-data.js")).archive(env, NOW),
  quickfire: async () => (await import("../functions/_lib/qf-board.js")).archive(env),
  whoami: async () => (await import("../functions/_lib/wa-board.js")).archive(env, 400, "whoami"),
  whoami_fr: async () => (await import("../functions/_lib/wa-board.js")).archive(env, 400, "whoami_fr"),
};
for (const [g, list] of Object.entries(LISTS)) {
  const days = (await list()).map((r) => r.day);
  t(`${g}: its own previous-boards list stops there too, by its real query`,
    days.includes(DAYS[1]) && days.includes(DAYS[2]) && !days.includes(DAYS[0]), days.join(", "));
}

console.log("\nAnd none is served to somebody who asks for one");
{
  const ask = async (file, qs, e = {}) => {
    const { onRequestGet } = await import(`../functions/api/${file}.js`);
    const r = await onRequestGet({ request: new Request("https://x.test/api/" + file + qs), env: e, params: {} });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  for (const file of ["scrambled/daily", "scrambled_fr/daily", "crossword_fr/daily", "grid/daily", "ballpark/daily"]) {
    /* The Friends crossword reads a table and has no sample, so it is given one
       holding that day's board: the refusal is the rule, not an empty bank. */
    const r = await ask(file, "?no=" + BEFORE, file.startsWith("crossword_fr") ? env : {});
    t(`${file}: the board before No. 1 is refused`, r.status === 404 && !(r.body && (r.body.slots || r.body.board || r.body.puzzle)), String(r.status));
  }
  const ring = await ask("scrambled/daily", "?no=" + FIRST_NO);
  t("and the ring still serves No. 1 itself, so the refusal is not of everything", ring.status === 200 && !!ring.body.slots, String(ring.status));
  t("naming it by the family's number, with the oldest board on offer beside it", ring.body.no === FIRST_NO && ring.body.first === FIRST_NO,
    JSON.stringify({ no: ring.body.no, first: ring.body.first }));
  const hl = await ask("hilo/daily", "?day=" + DAYS[0]);
  t("hilo/daily: the day before is refused", hl.status === 404, String(hl.status));
  const { boardFor } = await import("../functions/_lib/lr-play.js");
  t("lightning: the run before is no board, and No. 1 is", boardFor(BEFORE, NOW) === null && !!boardFor(FIRST_NO, NOW));
  const qf = await import("../functions/_lib/qf-board.js");
  t("quickfire: the same, by its real query", !(await qf.playableDay(env, DAYS[0], undefined, dailyDayKey(TODAY))) &&
    !!(await qf.playableDay(env, DAYS[1], undefined, dailyDayKey(TODAY))));
  const wa = await import("../functions/_lib/wa-board.js");
  for (const g of ["whoami", "whoami_fr"]) {
    t(`${g}: the same, by its real query`, !(await wa.playableDay(env, DAYS[0], g, dailyDayKey(TODAY))) &&
      !!(await wa.playableDay(env, DAYS[1], g, dailyDayKey(TODAY))));
  }
}
{
  const open = publishedNumbers("crossword", NOW + 30 * 86400000);
  t("answers pages open from No. 1 and not before", open.length > 0 && Math.min(...open) === FIRST_NO, "oldest " + Math.min(...open));
}

console.log("\nEvery page has the rule before it is needed");
{
  const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    /^(node_modules|\.|mobileApp|scrambled-tester)/.test(e.name) ? [] :
    e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".html") ? [path.join(d, e.name)] : []);
  const pages = walk(ROOT).map((f) => [path.relative(ROOT, f).replace(/\\/g, "/"), fs.readFileSync(f, "utf8")])
    .filter(([, h]) => /<script src="\/shared\/xi-chrome\.js/.test(h));
  pages.push(["functions/_lib/site-page.js", fs.readFileSync(path.join(ROOT, "functions/_lib/site-page.js"), "utf8")]);
  const bad = pages.filter(([, h]) => {
    const no = h.search(/<script src="\/shared\/xi-number\.js/), ch = h.search(/<script src="\/shared\/xi-chrome\.js/);
    return no < 0 || ch < 0 || no > ch;
  });
  t("every page that loads the bar loads xi-number.js first", pages.length >= 18 && !bad.length,
    bad.map((b) => b[0]).join(", ") || pages.length + " pages");
}
{
  /* RUN, not read: the family's bar is what turns an address into a number and
     a number into an address, for every game at once. */
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>",
    { url: "https://www.thexigames.com/football/hilo/daily/3", runScripts: "outside-only" });
  for (const f of ["xi-number", "xi-chrome"]) dom.window.eval(fs.readFileSync(`shared/${f}.js`, "utf8"));
  const p = dom.window.XIChrome.permalink;
  t("the address /daily/3 is read as the family's number", String(p.read()) === String(internalNo(3)), String(p.read()));
  p.show("hilo", String(internalNo(2)));
  t("and the family's number is written back as /daily/2", dom.window.location.pathname === "/football/hilo/daily/2", dom.window.location.pathname);
  p.show("hilo", String(BEFORE));
  t("a board from before the restart never reaches the address bar", dom.window.location.pathname === "/football/hilo/daily/2", dom.window.location.pathname);
}
{
  /* A NUMBER PRINTED OR LINKED WITHOUT BEING CONVERTED. Each game prints its
     board's number in a handful of places, all written "No. " or "#" or
     "daily/" beside a variable that holds the family's number. The variables
     are the ones the games use for a daily; a themed or club board has its own
     number and other names. */
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/[^\n]*/g, "$1");
  const RAW = /(No\. ?|#|daily\/|answers\/|#b=)(<[^>]*>)?["'] *\+ *(encodeURIComponent\()?(board|BOARD|d|st|state|round|DATA|served)\.(no|today|dailyNo|todayNo)\b/g;
  /* And as a COUNT: Who Am I's landing said "All 95 boards so far" on the
     fourth day, found by looking at the page (21 Dec 2026). */
  const COUNT = /["']\s*\+\s*(board|BOARD|d|state|round|DATA)\.(no|today)\s*\+\s*["'] (boards?|days?|dailies)\b/g;
  t("PRECONDITION: and one used as a count", ("x = 'All ' + BOARD.no + ' boards so far';".match(COUNT) || []).length === 1);
  t("PRECONDITION: the search finds a number that was not converted",
    (`x = "No. " + board.no; y = '#' + d.today;`.match(RAW) || []).length === 2);
  const files = fs.readdirSync("football").concat(fs.readdirSync("friends"))
    .flatMap((g) => [`football/${g}/js/game.js`, `friends/${g}/js/game.js`]).filter((f, i, a) => a.indexOf(f) === i && fs.existsSync(f));
  const hits = files.flatMap((f) => [RAW, COUNT].flatMap((rx) => strip(fs.readFileSync(f, "utf8")).match(rx) || []).map((m) => f + ": " + m));
  t("no game prints or links a daily's family number", files.length >= 17 && !hits.length, hits.slice(0, 4).join(" | ") || files.length + " games");
  t("and every one of them does ask the rule", files.every((f) => /XINo\.(shown|internal|FIRST)/.test(fs.readFileSync(f, "utf8"))),
    files.filter((f) => !/XINo\./.test(fs.readFileSync(f, "utf8"))).join(", "));
}
done();
