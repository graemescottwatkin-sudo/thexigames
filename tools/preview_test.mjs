/* tools/preview_test.mjs — the owner's preview of the days to come.
 *
 *   node tools/preview_test.mjs      (from the repo root)
 *
 * The owner, 3 Oct 2026: play the next days of any game "in its proper form"
 * from /admin/, every game, recording nothing. The preview lifts the one
 * bound that keeps a future board private, so this suite is mostly about who
 * it is NOT lifted for: no header, a header without an admin session, a day
 * out of range -- each must be served exactly as the real day, and the admin
 * pages must answer a stranger with the site's ordinary 404.
 *
 * Executed, not read: the real handlers over SQLite built from every
 * migration, the real middleware, the real admin route, and the page layer in
 * jsdom. Games are added to the QuickFire block's shape as they are wired.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let pass = 0, fail = 0;
const t = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };
const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };

let sqlite = null, JSDOM = null;
try { sqlite = await import("node:sqlite"); } catch (e) { sqlite = null; }
try { ({ JSDOM } = await import("jsdom")); } catch (e) { JSDOM = null; }
if (!sqlite) { console.log("node:sqlite is required: this suite executes real SQL. Not a pass."); process.exit(1); }

const P = await imp("functions/_lib/preview.js");
const { utcDay } = await imp("functions/_lib/daily.js");
const DAY = 86400000;
const NOW = Date.now();
const TODAY = utcDay(NOW);
const AHEAD = utcDay(NOW + 5 * DAY);

/* ---- the database, as production has it -------------------------------- */
const db = new sqlite.DatabaseSync(":memory:");
const MIG = path.join(ROOT, "data", "migrations");
for (const f of fs.readdirSync(MIG).filter((f) => /^\d{3}-.*\.sql$/.test(f)).sort()) {
  const text = fs.readFileSync(path.join(MIG, f), "utf8").split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join("\n");
  for (const st of text.split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean)) {
    try { db.exec(st); } catch (e) { if (!/duplicate column/i.test(e.message)) throw new Error(`${f}: ${e.message}`); }
  }
}
const env = {
  DB: { prepare(sql) {
    const make = (args) => ({
      bind: (...a) => make(a),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    return make([]);
  } },
  ASSETS: { fetch: async (u) => {
    const p = new URL(String(u)).pathname;
    const file = path.join(ROOT, p, p.endsWith("/") ? "index.html" : "");
    return fs.existsSync(file) ? new Response(fs.readFileSync(file, "utf8"), { status: 200 }) : new Response("no", { status: 404 });
  } },
};
db.prepare("INSERT INTO users (id, provider, provider_id, display_name, is_admin) VALUES ('owner', 'email', 'o', 'Owner', 1)").run();
db.prepare("INSERT INTO users (id, provider, provider_id, display_name, is_admin) VALUES ('player', 'email', 'p', 'Player', 0)").run();
db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-owner', 'owner', '2999-01-01')").run();
db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-player', 'player', '2999-01-01')").run();

/* THE CROSSWORD'S BOARDS, for every day of the list but its last two. Since 1
   Dec 2026 the list asks a game that can be fingerprinted for its stored board
   (functions/_lib/board-print.js), so a crossword day with no row is "none"
   and not a board to play: with nothing seeded the list had no crossword link
   at all. The payloads are the server's own sample (what getDailyPuzzle hands
   back with no database), so the shape is the producer's. The last two days
   are left empty on purpose: they are the days the bank does not reach. */
const { dailyNoForDay } = await imp("functions/_lib/daily.js");
const { SAMPLE_PUZZLES } = await imp("functions/_lib/sample-puzzles.js");
const { HUB_DAYS } = await imp("functions/admin/[[path]].js");
const CW_EMPTY = 2;
for (let k = 0; k < HUB_DAYS - CW_EMPTY; k++) {
  db.prepare("INSERT INTO puzzles (mode, daily_no, payload) VALUES ('daily', ?, ?)")
    .run(dailyNoForDay(utcDay(NOW + k * DAY)), JSON.stringify(SAMPLE_PUZZLES.daily[k % SAMPLE_PUZZLES.daily.length]));
}

const req = (url, { who = null, preview = null, method = "GET", body = null } = {}) => {
  const h = new Headers({ "Content-Type": "application/json", "X-XI-Games": "1" });
  if (who) h.set("Cookie", `cxi_session=s-${who}`);
  if (preview) h.set(P.PREVIEW_HEADER, preview);
  return new Request("https://www.thexigames.com" + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
};
const ctx = (request, extra = {}) => ({ request, env, data: {}, params: {}, ...extra });

/* NOTHING BUT SCRATCH. Every table's row count outside the purge's list, so
   a preview that wrote a play, a result, a season day or anything else shows
   up as a table whose count moved. rate_limits is a counter of requests, not
   of play, and is the only table excused. */
const scratch = new Set([...P.PREVIEW_ROUND_TABLES.map(([n]) => n), "rate_limits"]);
function counts() {
  const out = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (!scratch.has(name)) out[name] = db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get().n;
  }
  return out;
}
const moved = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).map((k) => `${k} ${a[k]}->${b[k]}`);

/* ---- 1. which days a preview may ask for --------------------------------- */
console.log("=== The days a preview may name ===");
t("today and a day ahead are days", P.askedDay(TODAY, NOW) === TODAY && P.askedDay(AHEAD, NOW) === AHEAD);
t("the last day in range is allowed, the one after is not",
  P.askedDay(utcDay(NOW + P.PREVIEW_MAX_DAYS * DAY), NOW) !== null && P.askedDay(utcDay(NOW + (P.PREVIEW_MAX_DAYS + 1) * DAY), NOW) === null);
t("a day already gone is not a preview", P.askedDay(utcDay(NOW - DAY), NOW) === null);
t("and nor is a date that does not exist, or anything else",
  P.askedDay("2026-02-30", NOW) === null && P.askedDay("tomorrow", NOW) === null && P.askedDay("", NOW) === null && P.askedDay(null, NOW) === null);

/* ---- 2. whose clock moves ------------------------------------------------- */
console.log("\n=== Whose clock moves ===");
const c0 = await P.clockFor(ctx(req("/x")));
t("no header: the real day", !c0.preview && c0.day === TODAY);
const c1 = await P.clockFor(ctx(req("/x", { preview: AHEAD })));
t("a header and no session: the real day, as if the header were absent", !c1.preview && c1.day === TODAY);
const c2 = await P.clockFor(ctx(req("/x", { who: "player", preview: AHEAD })));
t("a header from a player who is not the owner: the real day", !c2.preview && c2.day === TODAY);
const c3 = await P.clockFor(ctx(req("/x", { who: "owner", preview: AHEAD })));
t("the owner's header: that day, at the same time of day", c3.preview && c3.day === AHEAD &&
  Math.abs((c3.now - Date.now()) - 5 * DAY) < 60000, `${c3.day}`);
const c4 = await P.clockFor(ctx(req("/x", { who: "owner", preview: utcDay(NOW + 90 * DAY) })));
t("the owner's header for a day out of range: the real day", !c4.preview && c4.day === TODAY);
{
  const data = {};
  await P.clockFor({ request: req("/x", { who: "owner", preview: AHEAD }), env, data });
  db.prepare("UPDATE users SET is_admin = 0 WHERE id = 'owner'").run();
  const again = await P.clockFor({ request: req("/x", { who: "owner", preview: AHEAD }), env, data });
  const fresh = await P.clockFor(ctx(req("/x", { who: "owner", preview: AHEAD })));
  db.prepare("UPDATE users SET is_admin = 1 WHERE id = 'owner'").run();
  t("decided once per request, and read fresh for the next one", again.preview && !fresh.preview);
}

/* ---- 3. the middleware's Date header --------------------------------------- */
console.log("\n=== The middleware ===");
const { onRequest: middleware } = await imp("functions/_middleware.js");
/* A Date the handler could never have written, so an overwrite shows. */
const realDate = "Thu, 01 Jan 2026 00:00:00 GMT";
const through = async (request) => middleware({ ...ctx(request), next: async () => new Response("ok", { headers: { Date: realDate } }) });
const m1 = await through(req("/api/x", { who: "owner", preview: AHEAD }));
t("an owner's preview answer carries that day in its Date header",
  utcDay(Date.parse(m1.headers.get("Date"))) === AHEAD && /no-store/.test(m1.headers.get("Cache-Control") || ""), m1.headers.get("Date"));
const m2 = await through(req("/api/x", { who: "player", preview: AHEAD }));
{
  /* THE SERVER'S HALF OF "scratch rounds only": an owner's preview POST that
     names a round id not starting pv- is refused before any handler runs. */
  let reached = 0;
  const post = (who, preview, body) => middleware({ ...ctx(req("/api/hilo/clock", { who, preview, method: "POST", body })),
    next: async () => { reached++; return new Response("{}", { headers: { Date: realDate } }); } });
  const r1 = await post("owner", AHEAD, { playId: "a-real-looking-id", token: "hl:x" });
  const r2 = await post("owner", AHEAD, { runId: "abc" });
  const n1 = reached;
  const r3 = await post("owner", AHEAD, { playId: "pv-123", token: "hl:x" });
  const r4 = await post("owner", AHEAD, { token: "no id at all" });
  const r5 = await post("player", AHEAD, { playId: "a-real-looking-id" });
  t("an owner's preview that names a round id not starting pv- is refused before any handler",
    r1.status === 400 && r2.status === 400 && n1 === 0, `${r1.status} ${r2.status}, ${n1} handler call(s)`);
  t("  a pv- id, or no id, goes through; and a player's request is not touched",
    r3.status === 200 && r4.status === 200 && r5.status === 200 && reached === 3, `${r3.status} ${r4.status} ${r5.status}`);
}
t("a player's does not, and is not marked private", m2.headers.get("Date") === realDate && !/private/.test(m2.headers.get("Cache-Control") || ""),
  m2.headers.get("Date"));

/* ---- 4. the admin pages ------------------------------------------------------ */
console.log("\n=== The admin pages ===");
const admin = await imp("functions/admin/[[path]].js");
const page = (who, parts) => admin.onRequestGet(ctx(req("/admin/" + parts.join("/"), { who }), { params: { path: parts } }));
const missing = await page(null, ["football", "quickfire", AHEAD]);
const stranger = await page("player", []);
const bodyOf = async (r) => (r ? await r.text() : "");
const missingBody = await bodyOf(missing), strangerBody = await bodyOf(stranger);
/* THE SITE'S OWN 404: what the static handler gives an address that is no
   page, byte for byte, so /admin/ cannot be told from a mistyped address. */
const ordinary = await env.ASSETS.fetch(new URL("https://www.thexigames.com/some-mistyped-address"));
const ordinaryBody = await ordinary.text();
t("a stranger gets exactly what a mistyped address gets, for the list and for a preview",
  missing.status === 404 && stranger.status === 404 && ordinary.status === 404 &&
  missingBody === ordinaryBody && strangerBody === ordinaryBody, JSON.stringify(strangerBody.slice(0, 40)));
const hub = await page("owner", []);
const hubHtml = await bodyOf(hub);
t("the owner gets the list: every game against the days ahead",
  hub.status === 200 && (hubHtml.match(/<tr><th scope="row">/g) || []).length >= 17 && hubHtml.includes(`/admin/football/crossword/${TODAY}`),
  `${(hubHtml.match(/<tr><th scope="row">/g) || []).length} games`);
t("  never indexed and never cached", /noindex/.test(hub.headers.get("X-Robots-Tag") || "") && /no-store/.test(hub.headers.get("Cache-Control") || ""));
const prev = await page("owner", ["football", "quickfire", AHEAD]);
const prevHtml = await bodyOf(prev);
const headStart = prevHtml.slice(prevHtml.search(/<head[\s>]/i), prevHtml.search(/<head[\s>]/i) + 400);
t("a preview is the game's own page, the preview layer first in its head",
  prev.status === 200 && /<base href="\/football\/quickfire\/">/.test(headStart) &&
  headStart.indexOf("XI_PREVIEW") > 0 && headStart.indexOf("/shared/xi-preview.js") > headStart.indexOf("XI_PREVIEW") &&
  prevHtml.includes(`"day":"${AHEAD}"`) && /QuickFire/.test(prevHtml));
const { SHARED_TAG } = await imp("functions/_lib/site-page.js");
t("  the layer carries the shared tag, so a browser never runs a stale one",
  prevHtml.includes(`/shared/xi-preview.js?v=${SHARED_TAG}"`), SHARED_TAG);
t("  and every other script comes after it",
  prevHtml.indexOf("/shared/xi-preview.js") < prevHtml.indexOf("js/game.js"));
t("an address that names no game, or a day out of range, is the same 404",
  (await page("owner", ["football", "nonsense", AHEAD])).status === 404 &&
  (await page("owner", ["football", "quickfire", utcDay(NOW + 90 * DAY)])).status === 404 &&
  (await page("owner", ["football", "quickfire"])).status === 404);
t("the address is found by where the game lives, never assembled",
  admin.gameAt("friends", "quickfire") === "quickfire_fr" && admin.gameAt("football", "crossword") === "crossword" && admin.gameAt("x", "y") === null);

/* ---- 5. every scratch table is one the purge knows ---------------------------- */
console.log("\n=== The purge ===");
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
const withId = tables.filter((n) => db.prepare("SELECT name FROM pragma_table_info(?)").all(n).some((c) => /^(play_id|run_id)$/.test(c.name)));
const known = new Set([...P.PREVIEW_ROUND_TABLES.map(([n]) => n), ...P.PREVIEW_NEVER_WRITES]);
const unknown = withId.filter((n) => !known.has(n));
t("every table holding a play or run id is purged or named as never written",
  withId.length >= 30 && unknown.length === 0, unknown.length ? "unknown: " + unknown.join(", ") : `${withId.length} tables`);
t("and every table the purge names exists", P.PREVIEW_ROUND_TABLES.every(([n, c]) => tables.includes(n) &&
  db.prepare("SELECT name FROM pragma_table_info(?)").all(n).some((x) => x.name === c)));

/* ---- 6. QuickFire, both sets ------------------------------------------------- */
const sets = [
  { name: "QuickFire XI", api: "functions/api/quickfire", pre: "qf_" },
  { name: "QuickFire XI: Friends", api: "functions/api/quickfire_fr", pre: "fr_qf_" },
];
for (const s of sets) {
  console.log(`\n=== ${s.name}: a day ahead ===`);
  const ins = db.prepare(`INSERT OR REPLACE INTO ${s.pre}question (id, answer, answer_norm, answer_type, clue, status, option_1, option_2, option_3, option_4)
    VALUES (?, ?, ?, 'person', ?, 'verified', ?, ?, ?, ?)`);
  const slot = db.prepare(`INSERT OR REPLACE INTO ${s.pre}daily_slot (play_date, slot, question_id, role) VALUES (?, ?, ?, ?)`);
  for (let i = 1; i <= 14; i++) {
    const id = s.pre.toUpperCase() + "Q" + i;
    ins.run(id, `Answer ${i}`, `answer ${i}`, `Question ${i}`, `Answer ${i}`, `Wrong ${i}a`, `Wrong ${i}b`, `Wrong ${i}c`);
    slot.run(AHEAD, i <= 11 ? i : i - 11, id, i <= 11 ? "xi" : "bench");
  }
  db.prepare(`INSERT OR REPLACE INTO ${s.pre}daily (play_date, status) VALUES (?, 'published')`).run(AHEAD);

  const snap = counts();
  const daily = (await imp(`${s.api}/daily.js`)).onRequestGet;
  const play = (await imp(`${s.api}/play.js`)).onRequestPost;
  const next = (await imp(`${s.api}/next.js`)).onRequestPost;
  const answer = (await imp(`${s.api}/answer.js`)).onRequestPost;
  const call = async (fn, r) => { const res = await fn(ctx(r)); let j = null; try { j = await res.json(); } catch (e) {} return { status: res.status, j }; };

  const asPlayer = await call(daily, req("/api/d", { who: "player", preview: AHEAD }));
  const byDate = await call(daily, req(`/api/d?date=${AHEAD}`, { who: "player" }));
  const noHeader = await call(daily, req(`/api/d?date=${AHEAD}`, { who: "owner" }));
  t("a player asking for it, with or without the header, gets today (and there is no board today)",
    asPlayer.status === 404 && byDate.status === 404 && !JSON.stringify(asPlayer.j).includes("Question 1"));
  t("so does the owner without a preview", noHeader.status === 404);
  const shown = await call(daily, req("/api/d", { who: "owner", preview: AHEAD }));
  t("the owner's preview is served that day's board, as today's",
    shown.status === 200 && shown.j.day === AHEAD && shown.j.isToday === true && /Question \d/.test(JSON.stringify(shown.j.daily)),
    shown.status + " " + (shown.j && shown.j.day));
  t("  without its answers, exactly as a player's would be", !JSON.stringify(shown.j).includes('"answer"'));

  const refused = await call(play, req("/api/p", { who: "player", method: "POST", body: { date: AHEAD } }));
  t("a player cannot open a round on that day", refused.status === 400 && !(refused.j && refused.j.playId));
  const round = await call(play, req("/api/p", { who: "owner", preview: AHEAD, method: "POST", body: { date: AHEAD } }));
  t("the owner's preview opens a scratch round, its id marked for deletion",
    round.status === 200 && P.isPreviewId(round.j.playId), round.j && round.j.playId);
  const served = await call(next, req("/api/n", { method: "POST", body: { playId: round.j.playId, idx: 1 } }));
  const picked = await call(answer, req("/api/a", { method: "POST", body: { playId: round.j.playId, idx: 1, pick: "Answer 1" } }));
  t("  and it is judged by the same code a player's is", served.status === 200 && picked.status === 200 && picked.j.correct === true,
    JSON.stringify(picked.j).slice(0, 80));
  const change = moved(snap, counts());
  t("  and nothing outside the scratch tables was written", change.length === 0, change.join(", ") || "every other table unchanged");
  db.prepare(`INSERT INTO ${s.pre}round (play_id, play_date, started_ms, subs_used, question_idx, question_ms, penalty_minutes) VALUES ('real-round', ?, 0, 0, 0, 0, 0)`).run(TODAY);
}
const before = db.prepare("SELECT COUNT(*) AS n FROM qf_round WHERE play_id LIKE 'pv-%'").get().n +
  db.prepare("SELECT COUNT(*) AS n FROM fr_qf_round WHERE play_id LIKE 'pv-%'").get().n;
const removed = await P.purgePreviewRounds(env);
const left = db.prepare("SELECT COUNT(*) AS n FROM qf_round WHERE play_id LIKE 'pv-%'").get().n +
  db.prepare("SELECT COUNT(*) AS n FROM fr_qf_answer WHERE play_id LIKE 'pv-%'").get().n;
const real = db.prepare("SELECT COUNT(*) AS n FROM qf_round WHERE play_id = 'real-round'").get().n +
  db.prepare("SELECT COUNT(*) AS n FROM fr_qf_round WHERE play_id = 'real-round'").get().n;
t("\nopening /admin/ deletes every scratch row and nothing else", before === 2 && removed >= 4 && left === 0 && real === 2,
  `${before} scratch rounds, ${removed} rows removed, ${real} real rounds kept`);

/* ---- 6b. the owner's verdicts ------------------------------------------------------ */
console.log("\n=== The owner's verdicts ===");
{
  const route = (await imp("functions/api/admin/[[route]].js")).onRequest;
  const flag = async (who, body) => {
    const res = await route(ctx(req("/api/admin/review-flag", { who, method: "POST", body }), { params: { route: ["review-flag"] } }));
    let j = null; try { j = await res.json(); } catch (e) {}
    return { status: res.status, j };
  };
  const ok = await flag("owner", { game: "quickfire", day: AHEAD, verdict: "dislike", item: "  Liverpool   striker\n who won 73 caps ", note: "Three Englishmen",
    questionId: "V30500", clue: "Liverpool striker who won 73 caps for Wales,\n last appearing in 1996" });
  const row = db.prepare("SELECT game, day, verdict, question_id, clue, item, note, created_by FROM review_flags WHERE id = ?").get(ok.j && ok.j.id);
  t("the owner's flag is kept: game, day, verdict, the words tidied, the note",
    ok.status === 200 && row && row.game === "quickfire" && row.day === AHEAD && row.verdict === "dislike" &&
    row.item === "Liverpool striker who won 73 caps" && row.note === "Three Englishmen" && row.created_by === "owner" &&
    row.question_id === "V30500" && row.clue === "Liverpool striker who won 73 caps for Wales, last appearing in 1996", JSON.stringify(row));
  const stranger = await flag("player", { game: "quickfire", day: AHEAD, verdict: "like", item: "x" });
  const nobody = await flag(null, { game: "quickfire", day: AHEAD, verdict: "like", item: "x" });
  t("nobody else can flag", stranger.status === 404 && nobody.status === 401);
  t("a flag must name its game, rather than becoming the crossword's",
    (await flag("owner", { day: AHEAD, verdict: "like", item: "x" })).status === 400);
  t("and must say something: words or a note",
    (await flag("owner", { game: "quickfire", day: AHEAD, verdict: "like", item: "  ", note: "" })).status === 400 &&
    (await flag("owner", { game: "quickfire", day: AHEAD, verdict: "meh", item: "x" })).status === 400);
  t("  only one flag was kept", db.prepare("SELECT COUNT(*) AS n FROM review_flags").get().n === 1);

  /* A WHOLE BOARD MARKED GOOD (the owner, 3 Oct 2026: "mark a board as good
     so it turns green on the selector view"): no words needed, the latest of
     approved and unapproved wins, and the list shows it. */
  const cell = async () => {
    const html = await (await page("owner", [])).text();
    const m = html.match(new RegExp(`<td[^>]*>[^<]*<a href="/admin/football/crossword/${TODAY}"[\\s\\S]*?</td>`));
    return m ? m[0] : "";
  };
  t("a board not yet marked is a plain Play", /^<td><a [^>]*>Play<\/a><\/td>$/.test(await cell()), await cell());
  const good = await flag("owner", { game: "crossword", day: TODAY, verdict: "approved" });
  t("marking a board good needs no words", good.status === 200, JSON.stringify(good.j));
  t("  and its day turns green on the list", /^<td class="ok"><a [^>]*>\u2713 Good<\/a>/.test(await cell()), await cell());
  await flag("owner", { game: "crossword", day: TODAY, verdict: "dislike", item: "a clue" });
  t("  with a count of the flags it carries", /<small class="n">1 flag<\/small><\/td>$/.test(await cell()), await cell());
  await flag("owner", { game: "crossword", day: TODAY, verdict: "unapproved" });
  t("and taking the mark back makes it a plain Play again, flags still counted",
    /^<td><a [^>]*>Play<\/a><small class="n">1 flag<\/small><\/td>$/.test(await cell()), await cell());
  t("a player still cannot mark a board", (await flag("player", { game: "crossword", day: TODAY, verdict: "approved" })).status === 404);
  const st = admin.reviewState([
    { game: "g", day: "d", verdict: "approved" }, { game: "g", day: "d", verdict: "like" },
    { game: "g", day: "d", verdict: "unapproved" }, { game: "g", day: "d", verdict: "approved" },
    { game: "h", day: "d", verdict: "note" },
  ]);
  t("the latest mark wins, and every other verdict is a flag",
    st.get("g|d").approved === true && st.get("g|d").flags === 1 && st.get("h|d").approved === false && st.get("h|d").flags === 1);
}

/* ---- 6c. an approval is of a board, and the backlog says what needs one ------------- */
/* The owner, 1 Dec 2026: "So I think we need an approve boards, only ones I
   have approved go on it / Then also a backlog where these need approving".
   Real SQL throughout: the fingerprint readers, the approval's upsert and the
   list's reads all run against SQLite built from the migrations, 057 included.
   What that cannot prove is said in the last check's detail. */
console.log("\n=== A board's fingerprint ===");
{
  const BP = await imp("functions/_lib/board-print.js");
  const BA = await imp("functions/_lib/board-approval.js");
  const { GAMES, LAUNCHED, isListed } = await imp("functions/_lib/games.js");
  const { PERMA_GAMES, gamePath } = await imp("functions/_lib/permalink.js");
  const { getDaily } = await imp("functions/_lib/qfdata.js");
  const { QF_SETS } = await imp("functions/_lib/qf-sets.js");
  const { BP_SAMPLE_BOARDS } = await imp("functions/_lib/bp-sample.js");
  const { loadBank, boardForDay } = await imp("functions/_lib/bp-board.js");
  const route = (await imp("functions/api/admin/[[route]].js")).onRequest;
  const flag = async (who, body) => {
    const res = await route(ctx(req("/api/admin/review-flag", { who, method: "POST", body }), { params: { route: ["review-flag"] } }));
    let j = null; try { j = await res.json(); } catch (e) {}
    return { status: res.status, j };
  };
  const dayAt = (k) => utcDay(NOW + k * DAY);
  const days = Array.from({ length: HUB_DAYS }, (_, k) => dayAt(k));
  const LAST = days[days.length - 1];
  const print = (g, d) => BP.boardFingerprint(env, g, d);
  const HEX = /^[0-9a-f]{64}$/;
  /* Make a change, read the print, put it back, read it again. */
  const across = async (game, day, change, undo) => {
    const a = await print(game, day); change();
    const b = await print(game, day); undo();
    const c = await print(game, day);
    return { moved: !!a && !!b && a !== b, same: !!a && a === b, gone: !!a && b === null, back: !!a && a === c };
  };

  t("one board is one print, whatever order its keys come in and whatever its line endings",
    BP.canonical({ b: [1, { d: "x\r\ny", c: null }], a: true }) === BP.canonical({ a: true, b: [1, { c: null, d: "x\ny" }] }) &&
    BP.canonical({ a: 1 }) !== BP.canonical({ a: 2 }) && BP.canonical([1, 2]) !== BP.canonical([2, 1]) &&
    HEX.test(await BP.printOf({ a: 1 })) && (await BP.printOf({ a: 1, b: 2 })) === (await BP.printOf({ b: 2, a: 1 })));

  const listed = GAMES.filter(isListed);
  t("every game the site advertises can be fingerprinted", listed.length >= 1 && listed.every(BP.canPrint),
    listed.filter((g) => !BP.canPrint(g)).join(", ") || `${listed.length} listed`);
  const unprinted = GAMES.find((g) => LAUNCHED[g] && PERMA_GAMES[g] && PERMA_GAMES[g].schedule === "ring" && !BP.canPrint(g));
  t("a game with no reader has no fingerprint", !!unprinted && (await print(unprinted, TODAY)) === null, unprinted);
  t("with no database there is none either: the sample is not a board anyone scheduled",
    (await BP.boardFingerprint({}, "crossword", TODAY)) === null && HEX.test((await print("crossword", TODAY)) || ""));

  /* The crossword: its board is stored whole. */
  const cwNo = (d) => dailyNoForDay(d);
  const cwPayload = (d) => db.prepare("SELECT payload FROM puzzles WHERE mode = 'daily' AND daily_no = ?").get(cwNo(d)).payload;
  const cwSet = db.prepare("UPDATE puzzles SET payload = ? WHERE mode = 'daily' AND daily_no = ?");
  const cw0 = await print("crossword", TODAY);
  t("the crossword's print is of its stored board, answers and all",
    HEX.test(cw0 || "") && cw0 === await BP.printOf(JSON.parse(cwPayload(TODAY))));
  {
    const was = cwPayload(dayAt(1));
    const edited = JSON.parse(was); edited.salt = "edited-after-approval";
    const r = await across("crossword", dayAt(1), () => cwSet.run(JSON.stringify(edited), cwNo(dayAt(1))), () => cwSet.run(was, cwNo(dayAt(1))));
    t("  it moves when the board is edited, and comes back when the edit is undone", r.moved && r.back);
  }
  t("  and a day the bank does not reach has no print", (await print("crossword", LAST)) === null);

  /* QuickFire, on the board section 6 seeded for AHEAD in both sets. */
  const QF = "QF_Q", FR = "FR_QF_Q";
  const qf = (sql, ...a) => db.prepare(sql).run(...a);
  const qf0 = await print("quickfire", AHEAD);
  t("QuickFire's board has a print", HEX.test(qf0 || "") && qf0 === await print("quickfire", AHEAD));
  {
    const answer = await across("quickfire", AHEAD,
      () => qf("UPDATE qf_question SET answer = 'Wrong 1a' WHERE id = ?", QF + 1),
      () => qf("UPDATE qf_question SET answer = 'Answer 1' WHERE id = ?", QF + 1));
    const before = JSON.stringify(await getDaily(env, AHEAD));
    qf("UPDATE qf_question SET answer = 'Wrong 1a' WHERE id = ?", QF + 1);
    const served = JSON.stringify(await getDaily(env, AHEAD));
    qf("UPDATE qf_question SET answer = 'Answer 1' WHERE id = ?", QF + 1);
    t("  it moves when the RIGHT ANSWER changes, which the board a browser is handed does not show",
      answer.moved && answer.back && served === before);
    const order = await across("quickfire", AHEAD,
      () => qf("UPDATE qf_question SET option_1 = 'Wrong 2a', option_2 = 'Answer 2' WHERE id = ?", QF + 2),
      () => qf("UPDATE qf_question SET option_1 = 'Answer 2', option_2 = 'Wrong 2a' WHERE id = ?", QF + 2));
    const clue = await across("quickfire", AHEAD,
      () => qf("UPDATE qf_question SET clue = 'Question 3, reworded' WHERE id = ?", QF + 3),
      () => qf("UPDATE qf_question SET clue = 'Question 3' WHERE id = ?", QF + 3));
    const swap = await across("quickfire", AHEAD,
      () => { qf("UPDATE qf_daily_slot SET question_id = ? WHERE play_date = ? AND role = 'xi' AND slot = 4", QF + 12, AHEAD);
              qf("UPDATE qf_daily_slot SET question_id = ? WHERE play_date = ? AND role = 'bench' AND slot = 1", QF + 4, AHEAD); },
      () => { qf("UPDATE qf_daily_slot SET question_id = ? WHERE play_date = ? AND role = 'xi' AND slot = 4", QF + 4, AHEAD);
              qf("UPDATE qf_daily_slot SET question_id = ? WHERE play_date = ? AND role = 'bench' AND slot = 1", QF + 12, AHEAD); });
    t("  and when the options are reordered, a clue is reworded, or a starter swaps with the bench",
      order.moved && order.back && clue.moved && clue.back && swap.moved && swap.back,
      `order ${order.moved} clue ${clue.moved} swap ${swap.moved}`);
    const quiet = await across("quickfire", AHEAD,
      () => qf("UPDATE qf_question SET answer_type = 'manager', aliases = 'A1|An 1' WHERE id = ?", QF + 5),
      () => qf("UPDATE qf_question SET answer_type = 'person', aliases = NULL WHERE id = ?", QF + 5));
    t("  but not when only the answer's type or its typed aliases are restated: no player meets either", quiet.same && quiet.back);
    /* THE SAME VERDICT AS THE GAME'S OWN READER on whether the day has a board. */
    const both = async () => [(await getDaily(env, AHEAD)) !== null, (await print("quickfire", AHEAD)) !== null];
    const whole = await both();
    qf("UPDATE qf_daily SET status = 'draft' WHERE play_date = ?", AHEAD);
    const draft = await both();
    qf("UPDATE qf_daily SET status = 'published' WHERE play_date = ?", AHEAD);
    qf("UPDATE qf_question SET status = 'retired' WHERE id = ?", QF + 6);
    const short = await both();
    qf("UPDATE qf_question SET status = 'verified' WHERE id = ?", QF + 6);
    const again = await both();
    t("  a day unpublished, or a board one starter short, has no print: the game's own reader agrees each time",
      whole.join() === "true,true" && draft.join() === "false,false" && short.join() === "false,false" && again.join() === "true,true",
      [whole, draft, short, again].map((x) => x.join("/")).join(" "));
    const fr0 = await print("quickfire_fr", AHEAD);
    const other = await across("quickfire_fr", AHEAD,
      () => qf("UPDATE qf_question SET clue = 'Football only' WHERE id = ?", QF + 7),
      () => qf("UPDATE qf_question SET clue = 'Question 7' WHERE id = ?", QF + 7));
    const own = await across("quickfire_fr", AHEAD,
      () => qf("UPDATE fr_qf_question SET clue = 'Friends only' WHERE id = ?", FR + 7),
      () => qf("UPDATE fr_qf_question SET clue = 'Question 7' WHERE id = ?", FR + 7));
    t("  and each QuickFire reads its own tables", HEX.test(fr0 || "") && fr0 !== qf0 && other.same && own.moved && own.back &&
      Object.keys(QF_SETS).every(BP.canPrint));
  }

  /* Ballpark: a real sample board, one year slider pushed past this year so
     the cut the server makes on the way out (pastYearsOnly) has something to cut. */
  const bpDay = dayAt(3);
  const YEAR = new Date().getUTCFullYear();
  const sample = BP_SAMPLE_BOARDS[0];
  const yearsAt = sample.questions.findIndex((q) => q.family === "years" && Number(q.lo) >= 1850 && Number(q.lo) < YEAR);
  const stored = { questions: sample.questions.map((q, i) => (i === yearsAt ? { ...q, hi: YEAR + 10 } : q)) };
  db.prepare("INSERT INTO bp_board (id, ordinal, payload, updated_at) VALUES (?, 1, ?, 'x')").run(sample.id, JSON.stringify(stored));
  db.prepare("INSERT INTO bp_schedule (day, board_id) VALUES (?, ?)").run(bpDay, sample.id);
  const bpSet = db.prepare("UPDATE bp_board SET payload = ? WHERE id = ?");
  const bp0 = await print("ballpark", bpDay);
  const servedBoard = boardForDay(await loadBank(env), bpDay);
  t("Ballpark's print is of the STORED board: the year the server cuts a slider to is not in it",
    yearsAt >= 0 && HEX.test(bp0 || "") && bp0 === await BP.printOf({ id: sample.id, payload: stored }) &&
    !!servedBoard && servedBoard.questions[yearsAt].hi === YEAR && stored.questions[yearsAt].hi === YEAR + 10,
    servedBoard ? `stored top ${stored.questions[yearsAt].hi}, served top ${servedBoard.questions[yearsAt].hi}` : "no served board");
  {
    const reversed = (v) => Array.isArray(v) ? v.map(reversed)
      : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reversed(v[k])])) : v;
    const rewritten = await across("ballpark", bpDay,
      () => bpSet.run(JSON.stringify(reversed(stored), null, 2), sample.id), () => bpSet.run(JSON.stringify(stored), sample.id));
    const edited = { questions: stored.questions.map((q, i) => (i === 0 ? { ...q, answer: Number(q.answer) + 1 } : q)) };
    const answer = await across("ballpark", bpDay,
      () => bpSet.run(JSON.stringify(edited), sample.id), () => bpSet.run(JSON.stringify(stored), sample.id));
    const broken = await across("ballpark", bpDay, () => bpSet.run("{not json", sample.id), () => bpSet.run(JSON.stringify(stored), sample.id));
    t("  the same board written out differently is the same print; an answer changed is not; a payload that will not parse is no board",
      rewritten.same && rewritten.back && answer.moved && answer.back && broken.gone && broken.back &&
      Object.prototype.hasOwnProperty.call(stored.questions[0], "answer"),
      `rewritten ${rewritten.same} answer ${answer.moved} broken ${broken.gone}`);
    t("  and a day with nothing scheduled has no print", (await print("ballpark", dayAt(4))) === null);
  }

  /* ---- the mark, written against the board ---- */
  console.log("\n=== Approving a board ===");
  const rowOf = (g, d) => db.prepare("SELECT fingerprint, approved_by, approved_at FROM board_approval WHERE game = ? AND day = ?").get(g, d) || null;
  const nRows = () => db.prepare("SELECT COUNT(*) AS n FROM board_approval").get().n;
  db.prepare("DELETE FROM board_approval").run();
  const a1 = await flag("owner", { game: "crossword", day: TODAY, verdict: "approved" });
  const r1 = rowOf("crossword", TODAY);
  t("approving a board keeps its fingerprint and who approved it",
    a1.status === 200 && a1.j.approval === "bound" && !!r1 && r1.fingerprint === cw0 && r1.approved_by === "owner" && !!r1.approved_at,
    JSON.stringify(a1.j) + " " + JSON.stringify(r1));
  const a1b = await flag("owner", { game: "crossword", day: TODAY, verdict: "approved" });
  t("  approving it twice is recorded both times and is still one approval", a1b.j.approval === "bound" && nRows() === 1, JSON.stringify(a1b.j));
  const a2 = await flag("owner", { game: "crossword", day: TODAY, verdict: "unapproved" });
  t("  taking the mark back removes it", a2.j.approval === "removed" && rowOf("crossword", TODAY) === null && nRows() === 0);
  const a3 = await flag("owner", { game: "crossword", day: LAST, verdict: "approved" });
  t("a day with no board cannot be approved: nothing is kept", a3.status === 200 && a3.j.approval === "none" && nRows() === 0, JSON.stringify(a3.j));
  const a4 = await flag("owner", { game: unprinted, day: TODAY, verdict: "approved" });
  const r4 = rowOf(unprinted, TODAY);
  t("a game with no fingerprint is approved by the mark alone", a4.j.approval === "marked" && !!r4 && r4.fingerprint === null, `${unprinted} ${JSON.stringify(a4.j)}`);
  const a5 = await flag("owner", { game: "crossword", day: dayAt(1), verdict: "like", item: "a clue" });
  const a6 = await flag("player", { game: "crossword", day: dayAt(1), verdict: "approved" });
  t("a like is not an approval, and a player's approval is refused and writes nothing",
    a5.status === 200 && !("approval" in a5.j) && a6.status === 404 && rowOf("crossword", dayAt(1)) === null && nRows() === 1);
  db.prepare("DELETE FROM board_approval").run();

  /* ---- where one board stands, and what a run of them adds up to ---- */
  console.log("\n=== The backlog ===");
  const S = BA.standing;
  const P1 = "a".repeat(64), P2 = "b".repeat(64);
  t("a board stands approved only while it is the board that was approved",
    S({ has: true, printed: true, print: P1, table: true, row: { fingerprint: P1 }, marked: true }) === "approved" &&
    S({ has: true, printed: true, print: P2, table: true, row: { fingerprint: P1 }, marked: true }) === "changed" &&
    S({ has: true, printed: true, print: P1, table: true, row: undefined, marked: false }) === "waiting");
  t("  no board is no board, whatever was approved",
    S({ has: false, printed: false, print: null, table: true, row: { fingerprint: null }, marked: true }) === "none" &&
    S({ has: true, printed: true, print: null, table: true, row: { fingerprint: P1 }, marked: true }) === "none");
  t("  a mark with no row is not an approval once the table exists, nor is a row with no print on a game that has one",
    S({ has: true, printed: true, print: P1, table: true, row: undefined, marked: true }) === "waiting" &&
    S({ has: true, printed: true, print: P1, table: true, row: { fingerprint: null }, marked: true }) === "waiting");
  t("  a game with no fingerprint stands on its row alone",
    S({ has: true, printed: false, print: null, table: true, row: { fingerprint: null }, marked: false }) === "approved" &&
    S({ has: true, printed: false, print: null, table: true, row: undefined, marked: true }) === "waiting");
  t("  and with no table at all (057 not applied) it is the mark alone, and nothing can be seen to have changed",
    S({ has: true, printed: true, print: P2, table: false, row: undefined, marked: true }) === "approved" &&
    S({ has: true, printed: true, print: P1, table: false, row: undefined, marked: false }) === "waiting" &&
    S({ has: false, printed: true, print: null, table: false, row: undefined, marked: true }) === "none");
  const five = ["d1", "d2", "d3", "d4", "d5", "d6"];
  const b1 = BA.backlogOf(five, ["approved", "approved", "changed", "approved", "waiting", "none"]);
  const b2 = BA.backlogOf(five, ["waiting", "approved", "approved", "approved", "approved", "approved"]);
  const b3 = BA.backlogOf(five, ["approved", "none", "approved", "approved", "approved", "approved"]);
  const b4 = BA.backlogOf(five, five.map(() => "approved"));
  t("approved through is the unbroken run from today: a changed board, an unapproved one and a day with no board each end it",
    b1.ahead === 2 && b1.through === "d2" && b2.ahead === 0 && b2.through === null && b3.ahead === 1 && b3.through === "d1" &&
    b4.ahead === five.length && b4.through === "d6", JSON.stringify([b1, b2, b3].map((b) => [b.ahead, b.through])));
  t("  a changed board is counted as needing approval, and the first to approve is the earliest of them",
    b1.needs === 2 && b1.changed === 1 && b1.none === 1 && b1.first === "d3" && b2.first === "d1" && b3.needs === 0 && b3.first === null && b3.none === 1 &&
    b4.needs === 0 && b4.first === null, JSON.stringify(b1));
  t("  a listed game with too few approved days ahead is running short; an unlisted one never is",
    BA.runningShort(true, { ahead: BA.WARN_BELOW_DAYS - 1 }) === true && BA.runningShort(true, { ahead: BA.WARN_BELOW_DAYS }) === false &&
    BA.runningShort(false, { ahead: 0 }) === false);
  /* THE OWNER'S PLAN, not a copy of the constants: a two-week buffer topped up
     by a week each Sunday is three weeks at its fullest, and a warning has to
     come while there is still more than nothing and less than the buffer. */
  t("the list looks as far as the plan reaches (two weeks and the week a Sunday adds), and warns inside the buffer",
    HUB_DAYS === BA.BACKLOG_DAYS && BA.BACKLOG_DAYS >= 14 + 7 && BA.WARN_BELOW_DAYS >= 7 && BA.WARN_BELOW_DAYS < 14,
    `${BA.BACKLOG_DAYS} days, warning under ${BA.WARN_BELOW_DAYS}`);

  /* ---- the list itself, from real rows ---- */
  const html = async () => (await page("owner", [])).text();
  const lineOf = (h, g) => { const m = h.match(new RegExp(`<tr class="([^"]*)" data-game="${g}" data-ahead="(\\d+)" data-through="([^"]*)">([\\s\\S]*?)</tr>`)); return m ? { cls: m[1].split(" "), ahead: Number(m[2]), through: m[3], body: m[4] } : null; };
  const gridOf = (h) => h.slice(h.indexOf("<h2>Every board</h2>"));
  const cellOf = (h, g, d) => { const m = gridOf(h).match(new RegExp(`<td[^>]*>[^<]*<a href="/admin${gamePath(g)}${d}"[\\s\\S]*?</td>`)); return m ? m[0] : ""; };
  const SEEDED = HUB_DAYS - CW_EMPTY;
  for (const k of [0, 1, 2]) await flag("owner", { game: "crossword", day: dayAt(k), verdict: "approved" });
  let h = await html();
  let cw = lineOf(h, "crossword");
  t("the backlog says how far a game is approved, how many days need approving, and how many hold no board",
    !!cw && cw.ahead === 3 && cw.through === dayAt(2) &&
    cw.body.includes(`<td class="needs"><b>${SEEDED - 3}</b> of ${HUB_DAYS}</td>`) && cw.body.includes(`<td class="gone"><b>${CW_EMPTY}</b></td>`) &&
    cw.body.includes(`<td class="chgd"><span class="dim">0</span></td>`), cw ? cw.body : "no line for the crossword");
  t("  with the next board to approve one click away", !!cw && cw.body.includes(`<a class="nx" href="/admin${gamePath("crossword")}${dayAt(3)}">`));
  t("  and a listed game under the warning line is marked as running short",
    !!cw && isListed("crossword") && 3 < BA.WARN_BELOW_DAYS && cw.cls.includes("short") && !cw.cls.includes("off"), cw ? cw.cls.join(" ") : "");
  const order = [...h.matchAll(/<tr class="[^"]*" data-game="([^"]+)"/g)].map((m) => m[1]);
  const firstUnlisted = order.findIndex((g) => !isListed(g));
  t("every launched game has a line, the listed ones first",
    order.length === (gridOf(h).match(/<tr><th scope="row">/g) || []).length && order.length >= listed.length &&
    listed.every((g) => order.includes(g)) && firstUnlisted === listed.length && order.slice(firstUnlisted).every((g) => !isListed(g)),
    order.join(" "));
  const off = lineOf(h, order[firstUnlisted]);
  t("  an unlisted game's is shown as unlisted and is never a warning", !!off && off.cls.includes("off") && !off.cls.includes("short") && off.ahead === 0);
  t("the grid below runs the same number of days, the last of them openable",
    (gridOf(h).match(/<th scope="col">/g) || []).length === HUB_DAYS + 1 && gridOf(h).includes(`href="/admin${gamePath(unprinted)}${LAST}"`));

  /* The board under an approval changes. */
  const was = cwPayload(dayAt(1));
  const edited = JSON.parse(was); edited.salt = "re-imported";
  cwSet.run(JSON.stringify(edited), cwNo(dayAt(1)));
  h = await html(); cw = lineOf(h, "crossword");
  t("a board that changes after it was approved shows as Changed, not Good",
    /^<td class="chg"><a [^>]*>Changed<\/a>/.test(cellOf(h, "crossword", dayAt(1))) && /^<td class="ok">/.test(cellOf(h, "crossword", TODAY)),
    cellOf(h, "crossword", dayAt(1)));
  t("  it ends the approved run, is counted, and is the next to approve",
    !!cw && cw.ahead === 1 && cw.through === TODAY && cw.body.includes(`<td class="chgd"><b>1</b></td>`) &&
    cw.body.includes(`<td class="needs"><b>${SEEDED - 2}</b> of ${HUB_DAYS}</td>`) &&
    cw.body.includes(`<a class="nx" href="/admin${gamePath("crossword")}${dayAt(1)}">`), cw ? cw.body : "");
  await flag("owner", { game: "crossword", day: dayAt(1), verdict: "approved" });
  h = await html(); cw = lineOf(h, "crossword");
  t("  approving it again, as it now is, makes it Good", /^<td class="ok">/.test(cellOf(h, "crossword", dayAt(1))) && cw.ahead === 3);
  cwSet.run(was, cwNo(dayAt(1)));
  t("  and putting the old board back is a change too: he approved the new one",
    /^<td class="chg">/.test(cellOf(await html(), "crossword", dayAt(1))));
  await flag("owner", { game: "crossword", day: dayAt(1), verdict: "approved" });

  for (let k = 3; k < BA.WARN_BELOW_DAYS; k++) await flag("owner", { game: "crossword", day: dayAt(k), verdict: "approved" });
  cw = lineOf(await html(), "crossword");
  t("with enough approved days ahead the game is no longer running short", !!cw && cw.ahead === BA.WARN_BELOW_DAYS && !cw.cls.includes("short"),
    cw ? `${cw.ahead} ahead, ${cw.cls.join(" ")}` : "");

  /* A mark made before the table existed: a review_flags row and nothing else. */
  const legacyDay = dayAt(BA.WARN_BELOW_DAYS + 1);
  db.prepare("INSERT INTO review_flags (id, game, day, verdict, created_by) VALUES ('legacy-mark', 'crossword', ?, 'approved', 'owner')").run(legacyDay);
  t("a mark with no approval behind it is a board still to approve",
    /^<td><a [^>]*>Play<\/a><\/td>$/.test(cellOf(await html(), "crossword", legacyDay)), cellOf(await html(), "crossword", legacyDay));

  /* ---- before 057 is applied ---- */
  console.log("\n=== Before the migration is applied ===");
  db.exec("DROP TABLE board_approval");
  const flagsBefore = db.prepare("SELECT COUNT(*) AS n FROM review_flags").get().n;
  const lateDay = dayAt(BA.WARN_BELOW_DAYS + 2);
  const a7 = await flag("owner", { game: "crossword", day: lateDay, verdict: "approved" });
  t("with no table the mark is still kept, and the answer says the approval was not recorded",
    a7.status === 200 && a7.j.ok === true && a7.j.approval === "unrecorded" && db.prepare("SELECT COUNT(*) AS n FROM review_flags").get().n === flagsBefore + 1,
    JSON.stringify(a7.j));
  const lateWas = cwPayload(lateDay);
  const lateEdit = JSON.parse(lateWas); lateEdit.salt = "changed-unseen";
  cwSet.run(JSON.stringify(lateEdit), cwNo(lateDay));
  h = await html();
  t("  the list falls back to the mark alone, says so, and can show nothing as changed",
    /^<td class="ok">/.test(cellOf(h, "crossword", lateDay)) && /^<td class="ok">/.test(cellOf(h, "crossword", legacyDay)) &&
    /^<td><a [^>]*>Play<\/a><\/td>$/.test(cellOf(h, "crossword", dayAt(BA.WARN_BELOW_DAYS + 3))) &&
    /migration 057 is not applied/.test(h) && !/class="chg"/.test(gridOf(h)), cellOf(h, "crossword", lateDay));
  cwSet.run(lateWas, cwNo(lateDay));
  const mig057 = fs.readFileSync(path.join(MIG, fs.readdirSync(MIG).find((f) => /^057-/.test(f))), "utf8")
    .split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join("\n");
  const statements057 = mig057.split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean);
  let twice = "";
  try { db.exec(mig057); db.exec(mig057); } catch (e) { twice = e.message; }
  h = await html();
  t("the migration is only CREATE ... IF NOT EXISTS, and runs twice",
    twice === "" && statements057.length >= 1 && statements057.every((st) => /^CREATE (TABLE|INDEX) IF NOT EXISTS /i.test(st)) &&
    statements057.some((st) => /^CREATE TABLE IF NOT EXISTS board_approval\b/i.test(st)) && nRows() === 0, twice || statements057.map((st) => st.slice(0, 40)).join(" ; "));
  t("  and once it is there the notice goes and the table is the whole record: marks made before it are boards to approve",
    !/migration 057 is not applied/.test(h) && /^<td><a [^>]*>Play<\/a><\/td>$/.test(cellOf(h, "crossword", lateDay)) &&
    lineOf(h, "crossword").ahead === 0);
  /* NOTHING A PLAYER IS SERVED ASKS ANY OF THIS YET. The gate waits on the
     owner's answer about what an unapproved day shows; until then the only
     readers are his own two pages. Found by walking every function for an
     import of either module, so a gate added quietly turns this red and has
     to be meant. */
  const importers = [];
  (function walk(d) {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = d + "/" + e.name;
      if (e.isDirectory()) { walk(rel); continue; }
      if (!/\.js$/.test(e.name) || /^functions\/_lib\/board-(approval|print)\.js$/.test(rel)) continue;
      if (/from\s+["'][^"']*board-(approval|print)\.js["']/.test(fs.readFileSync(path.join(ROOT, rel), "utf8"))) importers.push(rel);
    }
  })("functions");
  t("an approval gates nothing yet: only the owner's list and the owner's route read it",
    importers.sort().join(" | ") === ["functions/admin/[[path]].js", "functions/api/admin/[[route]].js"].join(" | "), importers.join(" | "));
  console.log("        (not proved here: that D1 answers these queries as SQLite does. That is a live check's to prove.)");
}

/* ---- 7. the page layer ----------------------------------------------------------- */
if (!JSDOM) { console.log("\njsdom is not installed: the page layer was NOT checked. Not a pass."); fail++; done(); }
console.log("\n=== The page layer ===");
const shim = read("shared/xi-preview.js");
const plays = read("shared/xi-plays.js");
function open(conf) {
  const dom = new JSDOM("<!doctype html><html><head></head><body><p>game</p></body></html>",
    { url: "https://www.thexigames.com/admin/football/quickfire/" + AHEAD, runScripts: "outside-only" });
  const w = dom.window;
  w.Response = Response; w.Headers = Headers; w.Request = Request;
  const sent = [];
  w.fetch = async (u, o) => { sent.push({ url: String(u), method: (o && o.method) || "GET", headers: new Headers((o && o.headers) || {}), body: o && o.body }); return new Response("{}", { status: 200 }); };
  w.localStorage.setItem("qfx.results.v1", "[1]");
  const realStore = w.localStorage;          // the device's, held before the layer swaps it
  if (conf) w.eval(`window.XI_PREVIEW = ${JSON.stringify(conf)};`);
  w.eval(shim);
  w.eval(plays);
  return { w, sent, realStore };
}
{
  const { w, sent, realStore } = open({ game: "quickfire", day: AHEAD });
  t("the page's clock is that day, at the same time of day",
    w.eval("new Date().toISOString().slice(0, 10)") === AHEAD && Math.abs(w.eval("Date.now()") - (Date.now() + 5 * DAY)) < 60000);
  t("  and a date it is given is still that date", w.eval("new Date(2020, 0, 1).getFullYear()") === 2020);
  t("storage is held in the tab: the page reads the device's history",
    w.eval("localStorage.getItem('qfx.results.v1')") === "[1]" && w.XIPreview.storageHeld === true);
  w.eval("localStorage.setItem('qfx.results.v1', '[1,2]'); localStorage.setItem('qfx.daily.v1:x', 'saved');");
  const realValue = realStore.getItem("qfx.results.v1");
  t("  and what it writes never reaches the device", realValue === "[1]" && realStore.getItem("qfx.daily.v1:x") === null &&
    realStore !== w.eval("localStorage"), String(realValue));
  await w.eval("fetch('/api/quickfire/daily')");
  await w.eval("fetch('/api/report-clue', { method: 'POST', body: '{}' })");
  await w.eval("fetch('/api/account/results?game=quickfire')");
  await w.eval("fetch('/api/play', { method: 'POST', body: '{}' })");
  await w.eval("fetch('/api/account/migrate', { method: 'POST', body: '{}' })");
  await w.eval("fetch('/api/challenge', { method: 'POST', body: '{}' })");
  await w.eval("fetch('https://example.com/x')");
  const urls = sent.map((x) => x.method + " " + new URL(x.url, "https://www.thexigames.com").pathname);
  t("the game's own requests go, carrying the preview's day",
    sent.some((x) => /quickfire\/daily/.test(x.url) && x.headers.get(P.PREVIEW_HEADER) === AHEAD));
  t("  a report still goes: saying a question is wrong is the point", urls.includes("POST /api/report-clue"));
  t("  reading the account still goes", urls.includes("GET /api/account/results"));
  t("  the play counter, account sync and challenges never leave the tab",
    !urls.includes("POST /api/play") && !urls.includes("POST /api/account/migrate") && !urls.includes("POST /api/challenge"), urls.join(", "));
  t("  and another site is not sent the owner's preview header",
    sent.some((x) => /example\.com/.test(x.url) && !x.headers.has(P.PREVIEW_HEADER)));
  const before2 = sent.length;
  await w.eval("XIPlays.start({ game: 'quickfire', mode: 'daily', boardKey: 'qf:x' })");
  w.eval("XIPlays.end(true)");
  t("XIPlays sends nothing at all, and the id it lends a game is a scratch one",
    sent.length === before2 && /^pv-/.test(w.eval("XIPlays.current().playId")), w.eval("XIPlays.current().playId"));
  /* FLAGGING FROM THE BANNER: select the words, tap dislike, write why. */
  {
    const d = w.document;
    const card = d.createElement("div"); card.setAttribute("data-xi-item", "V30500");
    card.innerHTML = "<p>Liverpool striker who won 73 caps for Wales, <b>last appearing in 1996</b></p>";
    d.body.appendChild(card);
    const p = card.querySelector("p").firstChild;          // the words, not the whole card
    const range = d.createRange(); range.setStart(p, 0); range.setEnd(p, "Liverpool striker who won 73 caps for Wales".length);
    w.getSelection().removeAllRanges(); w.getSelection().addRange(range);
    d.dispatchEvent(new w.Event("selectionchange"));
    w.getSelection().removeAllRanges();          // a phone clears it as the button is tapped
    const btn = d.querySelector('#xiPreviewBar button[data-verdict="dislike"]');
    btn.dispatchEvent(new w.Event("click", { bubbles: true }));
    const box = d.getElementById("xiPreviewFlagBox");
    t("dislike opens a box holding the words selected before the tap",
      !!box && box.querySelector('textarea[name="item"]').value === "Liverpool striker who won 73 caps for Wales");
    box.querySelector('textarea[name="note"]').value = "Three Englishmen";
    const n0 = sent.length;
    box.dispatchEvent(new w.Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    const post = sent.slice(n0).find((x) => /\/api\/admin\/review-flag$/.test(x.url));
    t("  and Save sends game, day, verdict, words and note to the admin route",
      !!post && post.method === "POST" && post.headers.get("X-XI-Games") === "1" &&
      (() => { const b = JSON.parse(post.body); return b.game === "quickfire" && b.day === AHEAD && b.verdict === "dislike" &&
        b.item === "Liverpool striker who won 73 caps for Wales" && b.note === "Three Englishmen" &&
        b.questionId === "V30500" && b.clue === "Liverpool striker who won 73 caps for Wales, last appearing in 1996"; })(), post ? post.body : "nothing sent");
  }
  /* THE DROPDOWN (the owner, 3 Oct 2026: "just give me a dropdown if I click
     up or down or default to the current selection"): where the page marks
     its questions, like and dislike open at once with every one listed. */
  const d = w.document;
  const tap = (el) => { for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new w.Event(type, { bubbles: true, cancelable: true })); };
  const press = (sel) => d.querySelector(sel).dispatchEvent(new w.Event("click", { bubbles: true }));
  const cancelBox = () => [...d.getElementById("xiPreviewFlagBox").querySelectorAll("button")].find((x) => x.textContent === "Cancel").dispatchEvent(new w.Event("click", { bubbles: true }));
  d.querySelectorAll("[data-xi-item]").forEach((n) => n.remove());
  {
    const q = d.createElement("div");
    q.innerHTML = '<p data-xi-item="Q1">Which club plays at Molineux?</p><ol><li data-xi-item="Q2">Nickname of Everton</li></ol>';
    d.body.appendChild(q);
    press('#xiPreviewBar button[data-verdict="dislike"]');
    const box = d.getElementById("xiPreviewFlagBox");
    const sel = box && box.querySelector('select[name="which"]');
    t("with questions marked, dislike opens at once with every one in a dropdown",
      !!sel && !d.getElementById("xiPreviewHint") && sel.options.length === 2 && /Molineux/.test(sel.options[0].textContent));
    t("  set to the first, its words in the box and its id shown",
      sel.value === "0" && box.querySelector('textarea[name="item"]').value === "Which club plays at Molineux?" && /Question Q1/.test(box.textContent));
    sel.value = "1"; sel.dispatchEvent(new w.Event("change", { bubbles: true }));
    t("  choosing another takes its words and its id",
      box.querySelector('textarea[name="item"]').value === "Nickname of Everton" && /Question Q2/.test(box.textContent));
    cancelBox();
    q.remove();
  }

  /* A SELECTION IN THE PREVIEW'S OWN UI IS NOT A CLUE: the first real flag
     took the box's own words as its clue. On a page that marks nothing --
     where no dropdown overrides the words -- select inside an open box, then
     press dislike: it must ask for a tap, not reuse the box's words. */
  {
    press('#xiPreviewBar button[data-verdict="note"]');
    const title = d.getElementById("xiPreviewFlagBox").querySelector("strong");
    const r = d.createRange(); r.selectNodeContents(title);
    d.getSelection().removeAllRanges(); d.getSelection().addRange(r);
    d.dispatchEvent(new w.Event("selectionchange"));
    d.getSelection().removeAllRanges();
    press('#xiPreviewBar button[data-verdict="dislike"]');
    const box = d.getElementById("xiPreviewFlagBox");
    t("words selected inside the flag box are never taken for a clue",
      !!d.getElementById("xiPreviewHint") && !(box && /Note/.test(box.querySelector('textarea[name="item"]').value)),
      box ? box.querySelector('textarea[name="item"]').value : "asked for a tap");
    const h = d.getElementById("xiPreviewHint");
    if (h) [...h.querySelectorAll("button")].find((x) => x.textContent === "Cancel").dispatchEvent(new w.Event("click", { bubbles: true }));
    if (d.getElementById("xiPreviewFlagBox")) cancelBox();
  }

  /* TAP TO PICK, where nothing is marked (the owner, on a phone: "it says to
     select the clue on the page. How to do that"): the next tap is the
     flag's, not the game's; Cancel gives taps back to the game. */
  {
    const card = d.createElement("div");
    card.innerHTML = '<p>Find the eleven</p><button type="button" class="opt">GERRARD</button>';
    d.body.appendChild(card);
    const opt = card.querySelector(".opt");
    let played = 0;
    opt.addEventListener("click", () => { played++; });
    opt.addEventListener("pointerdown", () => { played++; });
    press('#xiPreviewBar button[data-verdict="like"]');
    t("with nothing marked or selected, like asks for a tap",
      !!d.getElementById("xiPreviewHint") && /Tap the clue or answer/.test(d.getElementById("xiPreviewHint").textContent));
    tap(opt);
    const box = d.getElementById("xiPreviewFlagBox");
    t("  the tap is the flag's: the game never sees it", played === 0, played + " game event(s)");
    t("  and the box holds the words tapped", !!box && box.querySelector('textarea[name="item"]').value === "GERRARD" && !d.getElementById("xiPreviewHint"));
    cancelBox();
    press('#xiPreviewBar button[data-verdict="dislike"]');
    [...d.getElementById("xiPreviewHint").querySelectorAll("button")].find((x) => x.textContent === "Cancel").dispatchEvent(new w.Event("click", { bubbles: true }));
    tap(opt);
    t("Cancel gives taps back to the game", played === 2 && !d.getElementById("xiPreviewFlagBox") && !d.getElementById("xiPreviewHint"), played + " game event(s)");
    card.remove();
  }
  /* ✓ GOOD IN THE BANNER: off until the board is marked, a tap marks it. */
  {
    const btn = w.document.getElementById("xiPreviewGood");
    t("the banner offers to mark the board good, unmarked to begin with", !!btn && btn.getAttribute("aria-pressed") === "false");
    const n0 = sent.length;
    btn.dispatchEvent(new w.Event("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    const post = sent.slice(n0).find((x) => /\/api\/admin\/review-flag$/.test(x.url));
    t("  a tap marks it, and says so",
      !!post && JSON.parse(post.body).verdict === "approved" && JSON.parse(post.body).day === AHEAD && btn.getAttribute("aria-pressed") === "true",
      post ? post.body : "nothing sent");
  }
  t("the banner says it is a preview and that nothing is saved",
    /PREVIEW/.test(w.document.getElementById("xiPreviewBar").textContent) && /nothing is saved/.test(w.document.getElementById("xiPreviewBar").textContent));
}
{
  /* XIPLAYS' OWN GUARD, without the layer's held list behind it: the play
     count must not rest on one file's list of paths. */
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://www.thexigames.com/", runScripts: "outside-only" });
  const w = dom.window, sent = [];
  w.fetch = async (u) => { sent.push(String(u)); return new Response("{}"); };
  w.eval("window.XIPreview = { active: true };");
  w.eval(plays);
  await w.eval("XIPlays.start({ game: 'quickfire', mode: 'daily' })");
  w.eval("XIPlays.end(true)");
  t("XIPlays alone, told it is a preview, sends nothing", sent.length === 0, sent.join(", "));
}
{
  const { w, sent } = open(null);
  await w.eval("fetch('/api/quickfire/daily')");
  await w.eval("fetch('/api/play', { method: 'POST', body: '{}' })");
  t("\nwithout a preview nothing changes: today, no header, plays counted",
    w.XIPreview.active === false && w.eval("new Date().toISOString().slice(0, 10)") === TODAY &&
    !sent.some((x) => x.headers.has(P.PREVIEW_HEADER)) && sent.some((x) => /\/api\/play$/.test(x.url)) &&
    !w.document.getElementById("xiPreviewBar"));
}
{
  const { w } = open({ game: "quickfire", day: "not-a-day" });
  t("and a malformed preview is no preview", w.XIPreview.active === false && w.eval("new Date().toISOString().slice(0, 10)") === TODAY);
}

done();
