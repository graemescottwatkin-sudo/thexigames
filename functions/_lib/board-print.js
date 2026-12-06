/* functions/_lib/board-print.js — what a day's board IS, as a fingerprint.
 *
 * The owner, 1 Dec 2026: "So I think we need an approve boards, only ones I
 * have approved go on it". An approval has to be of SOMETHING. Until now it was
 * of a game and a day (an "approved" row in review_flags), so it stayed green
 * when a re-import put different questions on that day. The fingerprint is the
 * something: a hash of the board as it is stored, answers included, kept with
 * the approval (board_approval, migration 057) and compared with the board as
 * it stands. Equal is still approved; different goes back to the backlog.
 *
 * ONE PLACE, because two answers to "is this the board he approved" is a gate
 * and a backlog that can disagree. functions/_lib/board-approval.js is the only
 * caller: it writes the print when a board is approved and reads it for the
 * list at /admin/.
 *
 * THE STORED BOARD, NOT THE SERVED ONE, and the difference is deliberate:
 *   - what a browser is handed has no answer in it (QuickFire's shape(),
 *     Ballpark's publicBoard()), and a board whose RIGHT ANSWER changed is the
 *     change an approval most needs to notice;
 *   - what is served can move with the calendar and not with the bank:
 *     Ballpark cuts a year slider's top to the current year (pastYearsOnly), so
 *     a print of the served board would turn every such approval stale at
 *     midnight on 1 January with nothing having been edited.
 * So each reader below reads the rows the game's own reader reads, with the
 * same conditions for "there is a board that day", and keeps the secret half.
 * Nothing this module returns leaves the server but the hash.
 *
 * A GAME WITH NO READER HAS NO FINGERPRINT (canPrint is false), and its
 * approval is the mark alone, as it was before. A game WITH a reader and no
 * board that day prints null, which the backlog reads as "no board": stricter
 * than ranOn, which only asks whether the schedule has a row, and the same
 * answer the game's own daily endpoint would give.
 */
import { hasDB, getDailyPuzzle } from "./db.js";
import { dailyNoForDay } from "./daily.js";
import { QF_SETS, qfTable } from "./qf-sets.js";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ---- the hash ------------------------------------------------------------ */

/* The same value always serialises to the same text: keys sorted at every
   depth, so a payload re-exported with its keys in another order is the same
   board, and CRLF folded to LF in every string, by this project's rule for
   every hash of content (a bank edited on Windows is not a different board). */
export function canonical(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return JSON.stringify(value.replace(/\r\n/g, "\n"));
  if (typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return "null";
}

export async function printOf(value) {
  const bytes = new TextEncoder().encode(canonical(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---- each game's stored board for a day ----------------------------------- */

/* The crossword's board is stored whole, answers and all, and the game's own
   reader hands back exactly that. */
async function crosswordBoard(env, day) {
  const no = dailyNoForDay(day);
  return no ? await getDailyPuzzle(env, no) : null;
}

/* QUICKFIRE, BOTH SETS. getDaily (qfdata.js) cannot be asked: it returns what
   a browser gets, and the answer left that on 15 Sep 2026. So this is its join
   with its conditions (a published day, verified questions, eleven starters or
   it is not a board: "fail closed: never serve a short board"), keeping the
   answer. The suite holds the two to the same verdict on whether a day has a
   board at all.
   WHAT IS IN THE PRINT is what a player meets and what decides right from
   wrong: the question's id, its clue, the four options in their order, the
   answer, the difficulty, and where it sits (starter or bench, which slot).
   WHAT IS NOT: aliases (they matched a typed answer, and nothing has been
   typed since the game became four options) and answer_type (sent to the
   browser and read by nothing). A bank rebuild restates both without a single
   question changing for a player, and an approval that lapsed for that would
   teach the owner to approve without looking. */
async function quickfireBoard(env, day, set) {
  const { results } = await env.DB.prepare(`
    SELECT s.role AS role, s.slot AS slot, q.id AS id, q.clue AS clue, q.answer AS answer,
           q.difficulty AS difficulty,
           q.option_1 AS option_1, q.option_2 AS option_2, q.option_3 AS option_3, q.option_4 AS option_4
    FROM ${qfTable(set, "daily")} d
    JOIN ${qfTable(set, "daily_slot")} s ON s.play_date = d.play_date
    JOIN ${qfTable(set, "question")}   q ON q.id = s.question_id
    WHERE d.play_date = ?1
      AND d.status = 'published'
      AND q.status  = 'verified'
    ORDER BY s.role DESC, s.slot
  `).bind(day).all();
  const rows = results || [];
  if (rows.filter((r) => r.role !== "bench").length !== 11) return null;
  return rows.map((r) => ({
    role: r.role, slot: r.slot, id: String(r.id), clue: r.clue, answer: r.answer,
    difficulty: r.difficulty || "medium",
    options: [r.option_1, r.option_2, r.option_3, r.option_4],
  }));
}

/* BALLPARK: the scheduled board's stored payload, parsed. Not through
   loadBank, which applies pastYearsOnly as it reads (see the header) and
   falls back to a sample when the tables are empty; a sample is not a board
   anybody scheduled. A payload that does not parse is not a board, which is
   rowToBoard's rule too. */
async function ballparkBoard(env, day) {
  const row = await env.DB.prepare(
    "SELECT b.id AS id, b.payload AS payload FROM bp_schedule s JOIN bp_board b ON b.id = s.board_id WHERE s.day = ?")
    .bind(day).first();
  if (!row) return null;
  try { return { id: String(row.id), payload: JSON.parse(row.payload) }; } catch (e) { return null; }
}

const READERS = {
  crossword: crosswordBoard,
  quickfire: (env, day) => quickfireBoard(env, day, QF_SETS.quickfire),
  quickfire_fr: (env, day) => quickfireBoard(env, day, QF_SETS.quickfire_fr),
  ballpark: ballparkBoard,
};

/* Whether this game's boards can be fingerprinted at all. The list is the
   readers above and nothing else holds it. */
export const canPrint = (game) => Object.prototype.hasOwnProperty.call(READERS, game);
export const PRINTED_GAMES = Object.keys(READERS);

/* The board a game holds for a day, or null: no reader, no database, not a
   day, no board that day, or a board that could not be read. A board that
   cannot be read is not a board anyone approved, so an error is null here and
   never a fingerprint; the backlog shows such a day as having no board, which
   is the direction that asks to be looked at. */
export async function storedBoard(env, game, day) {
  if (!canPrint(game) || !hasDB(env) || !DAY_RE.test(String(day || ""))) return null;
  try {
    const board = await READERS[game](env, String(day));
    return board === undefined ? null : board;
  } catch (e) {
    return null;
  }
}

export async function boardFingerprint(env, game, day) {
  const board = await storedBoard(env, game, day);
  return board === null ? null : printOf(board);
}
