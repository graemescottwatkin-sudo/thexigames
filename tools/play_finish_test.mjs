/* tools/play_finish_test.mjs — who finished, as a device, against the real schema.
 *
 *   node tools/play_finish_test.mjs        (from the repo root; no dependencies)
 *
 * The owner, 11 Oct 2026: "can tell if 1 person finished 13 games or 13 people
 * did". 056-play-finish.sql keeps, for each finished play, the SHA-256 of a
 * random key the device made for itself. This applies every migration to
 * node:sqlite and drives the real /api/play and the real admin report:
 *   - a finish files the hash and NEVER the key;
 *   - an abandon, a key of the wrong shape and an admin preview's scratch id
 *     file nothing, and a finish for a play the server never started neither;
 *   - the same device finishing three boards is one finisher, not three, and
 *     the admin report says so: finishes, finishers, the most by one device.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { onRequestPost as play, visitorHash } from "../functions/api/play.js";
import { onRequest as admin } from "../functions/api/admin/[[route]].js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const t = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };

const db = new DatabaseSync(":memory:");
const mig = path.join(ROOT, "data", "migrations");
for (const f of fs.readdirSync(mig).filter((f) => /^\d{3}-.*\.sql$/.test(f)).sort()) {
  const text = fs.readFileSync(path.join(mig, f), "utf8").split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join("\n");
  for (const st of text.split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean)) {
    try { db.exec(st); } catch (e) { if (!/duplicate column/i.test(e.message)) throw new Error(`${f}: ${e.message}`); }
  }
}
const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b),
  all: async () => ({ results: db.prepare(sql).all(...a) }),
  first: async () => db.prepare(sql).get(...a) || null,
  run: async () => db.prepare(sql).run(...a) });
const env = { DB: { prepare: (sql) => stmt(sql), batch: async (l) => { for (const s of l) await s.run(); return []; } } };

let ip = 0;
const post = (body) => play({ env, request: new Request("https://www.thexigames.com/api/play", {
  method: "POST", body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0." + (++ip % 250) } }) });
const KEY_A = "0123456789abcdef0123456789abcdef", KEY_B = "fedcba9876543210fedcba9876543210";
const round = async (playId, game, visitor, completed = true) => {
  await post({ event: "start", playId, game, mode: "daily", total: 11 });
  return post({ event: "end", playId, game, mode: "daily", solved: 11, completed, elapsed: 60, visitor });
};
const rowsOf = (playId) => db.prepare("SELECT * FROM play_finish WHERE play_id = ?").all(playId);

console.log("=== A finish files a hash, never the key ===");
t("the table is there (056 applied)", db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'play_finish'").get().n === 1);
await round("playA0000001", "crossword", KEY_A);
const r1 = rowsOf("playA0000001");
t("a finished play files one row", r1.length === 1, JSON.stringify(r1));
t("its who is the SHA-256 of the key, not the key", r1[0] && r1[0].who === await visitorHash(KEY_A) &&
  r1[0].who !== KEY_A && /^[0-9a-f]{64}$/.test(r1[0].who), r1[0] && r1[0].who);
t("and the key is in no column of any table", db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  .every(({ name }) => { const cs = db.prepare(`PRAGMA table_info(${name})`).all().filter((c) => /TEXT/i.test(c.type)).map((c) => c.name);
    return !cs.length || db.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE ${cs.map((c) => `${c} LIKE '%${KEY_A}%'`).join(" OR ")}`).get().n === 0; }));
t("filed under the play's own game and the server's day", r1[0] && r1[0].game === "crossword" && /^\d{4}-\d{2}-\d{2}$/.test(r1[0].day));

console.log("\n=== And nothing else does ===");
await round("playA0000002", "crossword", KEY_A, false);
t("an abandon files nothing", rowsOf("playA0000002").length === 0);
await round("playA0000003", "crossword", "not-a-key");
t("a key of the wrong shape files nothing, and the finish still stands", rowsOf("playA0000003").length === 0 &&
  db.prepare("SELECT completed FROM plays WHERE play_id = 'playA0000003'").get().completed === 1);
await post({ event: "end", playId: "never-started", game: "crossword", mode: "daily", completed: true, visitor: KEY_A });
t("a finish for a play the server never started files nothing", rowsOf("never-started").length === 0);
await round("pv-preview001", "crossword", KEY_A);
t("an admin preview's scratch id files nothing", rowsOf("pv-preview001").length === 0);
/* A real preview never posts its plays at all -- the page holds them
   (shared/xi-preview.js) -- so the row this direct call made is not one the
   site could have, and is taken out before the report is read. */
db.prepare("DELETE FROM plays WHERE play_id = 'pv-preview001'").run();
const again = await post({ event: "end", playId: "playA0000001", game: "crossword", mode: "daily", completed: true, visitor: KEY_B });
t("a play is one finish: a second end does not refile it under another device", again.status === 200 &&
  rowsOf("playA0000001").length === 1 && rowsOf("playA0000001")[0].who === r1[0].who);

console.log("\n=== One device or many, in the admin report ===");
await round("playA0000004", "wordsearch", KEY_A);
await round("playA0000005", "grid", KEY_A);
await round("playB0000001", "crossword", KEY_B);
db.prepare("INSERT INTO users (id, provider, provider_id, display_name, is_admin) VALUES ('boss', 'google', 'g-boss', 'Owner', 1)").run();
db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-boss', 'boss', '2999-01-01T00:00:00Z')").run();
const rep = await admin({ env, params: { route: ["plays"] }, request: new Request("https://www.thexigames.com/api/admin/plays",
  { headers: { Cookie: "cxi_session=s-boss" } }) });
const j = await rep.json();
t("the report counts finishes with a device behind them, and the devices", rep.status === 200 &&
  j.finishes === 4 && j.finishers === 2, JSON.stringify({ finishes: j.finishes, finishers: j.finishers }));
t("and the most by any one device: three, by the same one", j.mostByOne === 3, String(j.mostByOne));
t("the finish whose key was the wrong shape is counted apart, not guessed at", j.unknownWho === 1, String(j.unknownWho));
const cw = (j.days || []).find((x) => x.game === "crossword");
t("each board says how many devices finished it", !!cw && cw.finished === 3 && cw.finishers === 2, JSON.stringify(cw));

/* ---- A PAST DAY'S BOARD: counted, and never as a daily ------------------
   Five games send mode "archive" for one, and until 22 Dec 2026 the server
   refused it, so no such play was ever counted. Accepting it alone would have
   been worse in two places, and both are asked here: the season row says a game
   was finished TODAY (the hub's shirt, the streak, the reminder), and the admin
   report groups on the board's key, which a past board shares with its day. */
console.log("\n=== A past day's board ===");
const { gamesFinishedOn, finishedDaysFor, daysFor } = await import("../functions/_lib/season-store.js");
const { utcDay } = await import("../functions/_lib/daily.js");
db.prepare("INSERT INTO users (id, provider, provider_id, display_name, is_admin) VALUES ('reader', 'google', 'g-reader', 'Reader', 0)").run();
db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-reader', 'reader', '2999-01-01T00:00:00Z')").run();
const READER = { id: "reader" };
const signed = async (body) => (await play({ env, request: new Request("https://www.thexigames.com/api/play", {
  method: "POST", body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", Cookie: "cxi_session=s-reader", "CF-Connecting-IP": "10.0.1." + (++ip % 250) } }) }));
const PAST = [["quickfire", "qf:2026-12-10"], ["whoami", "wa:2026-12-10"], ["quickfire_fr", "frqf:2026-12-10"],
  ["whoami_fr", "frwa:2026-12-10"], ["lightning_fr", "frlr:2026-12-10"]];
const said = [];
for (const [game, boardKey] of PAST) {
  const playId = "past-" + game + "-0001";
  const s = await signed({ event: "start", playId, game, mode: "archive", boardKey, total: 11 });
  const e = await signed({ event: "end", playId, game, mode: "archive", solved: 9, completed: true, elapsed: 90, visitor: KEY_B });
  said.push({ game, start: s.status, end: e.status, bodies: [await s.json(), await e.json()] });
}
const kept = db.prepare("SELECT game, mode, board_key, completed, solved FROM plays WHERE play_id LIKE 'past-%'").all();
t("all five games' past-board plays are counted, finish and all", kept.length === 5 &&
  said.every((x) => x.start === 200 && x.end === 200) && kept.every((r) => r.completed === 1 && r.solved === 9),
  kept.length + " of 5 rows");
t("each is recorded as archive, under its own board", kept.length === 5 && PAST.every(([g, k]) =>
  kept.some((r) => r.game === g && r.board_key === k && r.mode === "archive")));
t("not one is recorded as a daily", kept.length === 5 && kept.every((r) => r.mode !== "daily"));
const TODAY = utcDay();
t("the account has not finished any of them today, so no shirt is lit", (await gamesFinishedOn(env, READER, TODAY)).length === 0,
  JSON.stringify(await gamesFinishedOn(env, READER, TODAY)));
t("and no streak or season day comes of it", (await finishedDaysFor(env, READER)).length === 0 &&
  (await daysFor(env, READER)).length === 0);
t("the answer names no day, which is what keeps it out of the device's season", said.length === 5 &&
  said.every((x) => x.bodies.every((b) => b.ok === true && !("day" in b))), JSON.stringify(said[0].bodies));
/* The other side, or every check above passes on a season that is broken. */
await signed({ event: "start", playId: "today-qf-00001", game: "quickfire", mode: "daily", boardKey: "qf:2026-12-10", total: 11 });
const endToday = await (await signed({ event: "end", playId: "today-qf-00001", game: "quickfire", mode: "daily", solved: 11,
  completed: true, elapsed: 60, visitor: KEY_B })).json();
t("a daily still counts for the day, and its answer still names it",
  (await gamesFinishedOn(env, READER, TODAY)).join() === "quickfire" && endToday.day === TODAY);
const asBoss = (route) => admin({ env, params: { route: [route] }, request: new Request("https://www.thexigames.com/api/admin/" + route,
  { headers: { Cookie: "cxi_session=s-boss" } }) });
const qf = (await (await asBoss("plays")).json()).days.filter((d) => d.game === "quickfire");
const qfDaily = qf.find((d) => d.mode === "daily"), qfPast = qf.find((d) => d.mode === "archive");
t("the admin report keeps a past play off its board's daily line, and names it", qf.length === 2 &&
  !!qfDaily && qfDaily.started === 1 && qfDaily.boardKey === "qf:2026-12-10" &&
  !!qfPast && qfPast.started === 1 && qfPast.boardKey === "qf:2026-12-10 (past board)", JSON.stringify(qf.map((d) => [d.boardKey, d.mode, d.started])));
const csv = (await (await asBoss("plays.csv")).text()).split("\n").filter((l) => l.includes('"archive"'));
t("and the export calls it a past board, not practice", csv.length === 5 &&
  csv.every((l) => l.includes('"past board"') && !l.includes('"practice"')), csv.length + " rows");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
