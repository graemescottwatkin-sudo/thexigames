/* functions/_lib/qf-board.js — which QuickFire boards exist, and what they are
 * called.
 *
 * ONE NUMBERING, AND IT IS THE FAMILY'S. Every address on this site is a family
 * board number counted from the family's day one, 26 August 2026:
 * /football/<game>/daily/12 is 6 September in all of them, and the number means
 * the same thing everywhere. QuickFire has no internal ordinal of its own to
 * disagree with that — its boards are keyed by DATE in qf_daily — so unlike
 * Codeword there are not two numbers here to confuse. The translation between a
 * number and a day is the shared arithmetic in daily.js and is imported rather
 * than restated, because a second copy of it is a second answer to what a
 * Tuesday was.
 *
 * Codeword's session found the cost of getting that wrong the hard way: its
 * board 1 is family number 20, both are small positive integers, and either
 * looks reasonable in a URL. The fault is silent in exactly the way that
 * matters — it serves A board, just not the one the link asked for.
 *
 * A BOARD WITH NO PUBLISHED DAY IS NOT A BOARD, and a day in the future is not
 * a board either. That is the word search's rule of 6 September 2026, where a
 * schedule holding two years of inventory was read as two years of history and
 * published 233 boards nobody had played. qf_daily holds 89 days running to
 * 11 December 2026; today is one of them and the other 88 are not all past.
 */
import { dailyDayKey, dailyNoForDay } from "./daily.js";
import { hasDB, getDaily, today } from "./qfdata.js";
import { FOOTBALL, qfTable } from "./qf-sets.js";
import { firstBoardDay } from "./games.js";

/* THE OLDEST DAY A SET STILL OFFERS (games.js): the later of its launch and
   the restart of 18 December 2026. Bound into every query below beside today,
   so a board is bounded at both ends in the one place that reads the table. */
const FROM = (set) => firstBoardDay((set || FOOTBALL).game) || "0000-01-01";

/* The family number for a day, and the day for a family number. Thin on
   purpose — they exist so that nothing else in QuickFire is tempted to do the
   arithmetic itself. */
export function boardNoOf(day) {
  return dailyNoForDay(String(day));
}

export function dayOfBoardNo(no) {
  return Number.isInteger(no) && no >= 1 ? dailyDayKey(no) : null;
}

/* A BOARD BY ITS FAMILY NUMBER, bounded by today.
 *
 * The bound is the whole point. Without it /football/quickfire/daily/200 serves
 * a board from November to anybody who types it, and the eleven questions on it
 * are the eleven questions somebody will be asked in November. */
export async function boardByFamilyNo(env, familyNo, now, set = FOOTBALL) {
  if (!hasDB(env) || !Number.isInteger(familyNo) || familyNo < 1) return null;
  const day = dayOfBoardNo(familyNo);
  if (!day) return null;
  const cutoff = now || today();
  if (day > String(cutoff) || day < FROM(set)) return null;
  return await getDaily(env, day, set);
}

/* Is this day one a player is allowed to open? Asked of the table rather than
   computed from a launch date, because "published" is a status a row carries
   and a date cannot answer. */
/* `todayKey` is the request's day (functions/_lib/preview.js clockFor): the
   real day for every player, and the day an admin is previewing for an admin
   preview. Defaulted, so a caller that never previews is unchanged. */
export async function playableDay(env, day, set = FOOTBALL, todayKey = today()) {
  if (!hasDB(env) || !day) return false;
  const row = await env.DB.prepare(
    "SELECT play_date FROM " + qfTable(set, "daily") + " WHERE play_date = ? AND status = 'published' AND play_date <= ? AND play_date >= ?"
  ).bind(String(day), String(todayKey), FROM(set)).first();
  return !!row;
}

/* THE BOARDS THAT HAVE BEEN, newest first — what the archive picker shows.
 *
 * It returns days and numbers and NOTHING ELSE. An archive index that carried
 * so much as a clue would be publishing tomorrow's board the moment the query
 * bound slipped, which is the failure this file's header is about. The
 * questions come from getDaily when a board is actually opened.
 *
 * `limit` is a courtesy, not a security boundary: the bound that matters is
 * play_date <= today. */
export async function archive(env, limit = 400, set = FOOTBALL, todayKey = today()) {
  if (!hasDB(env)) return [];
  const { results } = await env.DB.prepare(
    "SELECT play_date FROM " + qfTable(set, "daily") + " WHERE status = 'published' AND play_date <= ? AND play_date >= ? " +
    "ORDER BY play_date DESC LIMIT ?"
  ).bind(String(todayKey), FROM(set), Math.max(1, Math.min(1000, Number(limit) || 400))).all();
  return (results || []).map((r) => ({ day: r.play_date, no: boardNoOf(r.play_date) }));
}

/* The most recent published day at or before today — which is today's board
   when there is one, and the last one there was when there is not. A game that
   runs out of boards should show the last one rather than a 404. */
export async function lastPlayableDay(env, set = FOOTBALL, todayKey = today()) {
  if (!hasDB(env)) return null;
  const row = await env.DB.prepare(
    "SELECT MAX(play_date) AS d FROM " + qfTable(set, "daily") + " WHERE status = 'published' AND play_date <= ? AND play_date >= ?"
  ).bind(String(todayKey), FROM(set)).first();
  return row && row.d ? String(row.d) : null;
}
