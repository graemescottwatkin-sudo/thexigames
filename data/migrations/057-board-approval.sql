-- 057-board-approval.sql — which boards the owner has approved, and what they
-- were when he did.
--
-- The owner, 1 Dec 2026: "So I think we need an approve boards, only ones I
-- have approved go on it / Then also a backlog where these need approving".
--
-- Since 3 Oct 2026 a board could be marked good from its preview ("mark a
-- board as good so it turns green on the selector view"): an "approved" row in
-- review_flags (055), the latest of approved and unapproved winning. That mark
-- names a GAME AND A DAY and nothing else, so it stays green when the board
-- under it changes: a bank re-import puts different questions on the 14th and
-- the 14th still reads as approved. An approval that survives the thing it
-- approved being replaced is not an approval.
--
-- One row per game and day, holding the board's FINGERPRINT at the moment of
-- approval (functions/_lib/board-print.js: a hash of the stored board, answers
-- included). The backlog at /admin/ compares it with the board as it stands:
-- equal is approved, different is "changed since you approved it" and needs
-- approving again. Taking the mark back deletes the row. A game that cannot be
-- fingerprinted yet stores NULL, and its approval is the mark alone, as before.
--
-- review_flags keeps its approved/unapproved rows as the history of what was
-- said; this table is the state. Written only through /api/admin/review-flag
-- (admin-checked on every request). NOTHING READS IT TO DECIDE WHAT A PLAYER IS
-- SERVED: that is a separate change, waiting on the owner's answer about what
-- an unapproved day shows.
--
-- approved_by is the owner's account. An admin account cannot be deleted
-- (mayDelete, functions/_lib/account-delete.js), so the deletion statements do
-- not name this table; SET NULL is for the day that rule changes.
--
-- One CREATE TABLE IF NOT EXISTS and nothing else: safe to run twice.
CREATE TABLE IF NOT EXISTS board_approval (
  game        TEXT NOT NULL,               -- the game's id: quickfire, crossword, ...
  day         TEXT NOT NULL,               -- the day the board is served, YYYY-MM-DD, UTC
  fingerprint TEXT,                        -- the board's hash when approved; NULL where a game has none
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (game, day)
);
