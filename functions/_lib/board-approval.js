/* functions/_lib/board-approval.js — which boards the owner has approved.
 *
 * The owner, 1 Dec 2026: "So I think we need an approve boards, only ones I
 * have approved go on it / Then also a backlog where these need approving".
 *
 * This file is the RECORD and the QUESTION, and deliberately not the gate:
 *   - recordApproval writes or removes a board's row in board_approval (057)
 *     when the owner marks it good, or takes the mark back, from its preview;
 *   - readApprovals reads a window of them for the list at /admin/;
 *   - standing() says where ONE board stands, and backlogOf() what that makes
 *     of a game's coming days.
 * NOTHING HERE DECIDES WHAT A PLAYER IS SERVED. That change waits on the
 * owner's answer about what an unapproved day shows, and when it is made it
 * asks standing() rather than deciding again: a gate and a backlog that each
 * had their own idea of "approved" would be the list showing green over a
 * board the site refuses, or the other way round.
 *
 * AN APPROVAL IS OF A BOARD, NOT OF A DAY. The row holds the board's
 * fingerprint (board-print.js) as it was when approved. A board that has
 * changed since stands as "changed" and needs approving again.
 *
 * UNTIL 057 IS APPLIED the table is not there. Every read and write here
 * tolerates that the way the list tolerates 055 being absent: the write
 * reports "unrecorded" and the review_flags row is kept as it always was; the
 * read says the table is absent and standing() falls back to the mark alone,
 * the latest of approved and unapproved in review_flags, with no "changed".
 */
import { canPrint, boardFingerprint } from "./board-print.js";

/* How far ahead the list looks, and how few approved days ahead is too few
   for a game the site advertises. Three weeks and one: the owner's plan the
   same day is a two-week buffer topped up each Sunday, so a listed game should
   sit between two and three weeks ahead, and under one means a missed Sunday. */
export const BACKLOG_DAYS = 21;
export const WARN_BELOW_DAYS = 7;

/* ---- writing ------------------------------------------------------------- */

/* What became of the mark, in a word the response carries:
 *   "bound"      the row holds the board's fingerprint
 *   "marked"     the game has no fingerprint; the row is the mark alone
 *   "none"       the game can be fingerprinted and holds no board that day, so
 *                there is nothing to approve and no row was written
 *   "removed"    the mark was taken back and the row is gone
 *   "unrecorded" the table could not be written (057 not applied)
 */
export async function recordApproval(env, { game, day, on, by }) {
  try {
    if (!on) {
      await env.DB.prepare("DELETE FROM board_approval WHERE game = ? AND day = ?").bind(game, day).run();
      return "removed";
    }
    let print = null;
    if (canPrint(game)) {
      print = await boardFingerprint(env, game, day);
      if (!print) return "none";
    }
    await env.DB.prepare(
      "INSERT INTO board_approval (game, day, fingerprint, approved_by, approved_at) VALUES (?, ?, ?, ?, datetime('now')) " +
      "ON CONFLICT (game, day) DO UPDATE SET fingerprint = excluded.fingerprint, " +
      "approved_by = excluded.approved_by, approved_at = excluded.approved_at")
      .bind(game, day, print, by || null).run();
    return print ? "bound" : "marked";
  } catch (e) {
    return "unrecorded";
  }
}

/* ---- reading ------------------------------------------------------------- */

/* The approvals for a run of days, keyed "game|day", and whether the table
   exists at all. { table: false } is 057 not applied, which is a different
   fact from "nothing approved" and must not be read as it. */
export async function readApprovals(env, from, to) {
  try {
    const { results } = await env.DB.prepare(
      "SELECT game, day, fingerprint FROM board_approval WHERE day >= ? AND day <= ?").bind(from, to).all();
    const rows = new Map();
    for (const r of results || []) rows.set(`${r.game}|${r.day}`, { fingerprint: r.fingerprint || null });
    return { table: true, rows };
  } catch (e) {
    return { table: false, rows: new Map() };
  }
}

/* ---- the question -------------------------------------------------------- */

/* WHERE ONE BOARD STANDS. Pure: everything it needs is handed to it.
 *   has      the game says it has a board that day (ranOn)
 *   printed  the game can be fingerprinted (canPrint)
 *   print    the board's fingerprint now, or null
 *   table    board_approval exists (057 applied)
 *   row      the approval row, { fingerprint }, or nothing
 *   marked   the latest review_flags mark is "approved"
 *
 *   "none"     no board that day
 *   "approved" approved, and still the board that was approved
 *   "changed"  approved, and the board is no longer the one that was
 *   "waiting"  not approved
 *
 * ONCE THE TABLE EXISTS IT IS THE WHOLE RECORD. A mark made before 057 has no
 * fingerprint and no row, and it does not count: nobody can say what the board
 * was when it was made, which is the fault the table exists to end. So the
 * days marked good before the migration go back to waiting when it is applied.
 * The same for a row without a fingerprint on a game that now has one.
 */
export function standing({ has, printed, print, table, row, marked }) {
  if (!has || (printed && !print)) return "none";
  if (!table) return marked ? "approved" : "waiting";
  if (!row) return "waiting";
  if (!printed) return "approved";
  if (!row.fingerprint) return "waiting";
  return row.fingerprint === print ? "approved" : "changed";
}

export const needsApproval = (state) => state === "waiting" || state === "changed";

/* WHAT A GAME'S COMING DAYS ADD UP TO. `days` oldest first from today, and
 * `states` the standing of each.
 *   ahead    how many days from today are approved without a break
 *   through  the last of those days, or null when today is not approved
 *   needs    how many days hold a board that needs approving (changed included)
 *   changed  how many of those were approved and have changed since
 *   none     how many days hold no board at all
 *   first    the first day that needs approving, or null
 * A day with no board breaks the run as an unapproved one does: "approved
 * through the 14th" must never be said across a day the game cannot serve.
 */
export function backlogOf(days, states) {
  let ahead = 0;
  while (ahead < states.length && states[ahead] === "approved") ahead++;
  const firstAt = states.findIndex(needsApproval);
  return {
    ahead,
    through: ahead ? days[ahead - 1] : null,
    needs: states.filter(needsApproval).length,
    changed: states.filter((s) => s === "changed").length,
    none: states.filter((s) => s === "none").length,
    first: firstAt < 0 ? null : days[firstAt],
  };
}

/* Too few approved days ahead, for a game the site advertises. An unlisted
   game is live for anyone holding its link and nothing advertises it, so its
   backlog is shown and never raised as a warning. */
export const runningShort = (listed, backlog) => !!listed && backlog.ahead < WARN_BELOW_DAYS;
