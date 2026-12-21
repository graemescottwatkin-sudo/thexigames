/* xi-number.js — the number a player SEES on a board.
 *
 * THE OWNER'S RULING, 18 December 2026, in their words: "I'd like to start the
 * game counter from scratch", "Today Friday is start day", "I want to start at
 * #1", and of what came before, "People keep streaks and usage but lose old
 * boards".
 *
 * THERE ARE TWO NUMBERS NOW AND ONLY ONE OF THEM MOVED.
 *
 *   the family's number   counted from EPOCH in functions/_lib/daily.js, as it
 *                         always was. It is what a result is filed under
 *                         (daily:92, sc:92), what a save is keyed by on a
 *                         device, what picks the crossword's row and the ring's
 *                         board, and what every API sends and accepts. It did
 *                         NOT restart, because every stored play is attached to
 *                         it: restarting it would file a new result under an
 *                         old key and tell a player they had already played.
 *
 *   the shown number      what is printed for a person and what is in an
 *                         address: "No. 1", "#1", /daily/1, #b=1. The family's
 *                         number less everything before the restart.
 *
 * THE RULE: code and storage speak the family's number; shown() at the glass,
 * internal() at the address bar, and nowhere else. A board from before the
 * restart has no shown number (null): it is not offered, listed or linked.
 *
 * WHY THIS FILE IS IN shared/. The pages need it and so does the server, and
 * two copies of FIRST would be two answers about which board is No. 1 -- the
 * fault xi-season.js is in shared/ to avoid. functions/_lib/daily.js imports
 * this file rather than restating it.
 */
(function (root) {
  "use strict";

  /* The family's number of the board shown as No. 1: 18 December 2026. */
  var FIRST = 92;

  function whole(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    var n = Number(v);
    return isFinite(n) && Math.floor(n) === n ? n : null;
  }

  /* The family's number -> the number to print. Null for a board from before
     the restart and for anything that is not a whole number. */
  function shown(no) {
    var n = whole(no);
    return n !== null && n >= FIRST ? n - FIRST + 1 : null;
  }

  /* A number read from an address -> the family's number. Null below 1. */
  function internal(no) {
    var n = whole(no);
    return n !== null && n >= 1 ? n + FIRST - 1 : null;
  }

  var api = { FIRST: FIRST, shown: shown, internal: internal };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.XINo = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
