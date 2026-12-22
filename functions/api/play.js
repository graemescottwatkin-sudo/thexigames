/* POST /api/play — how far people get.
 *
 * Two events per attempt: one when a puzzle starts, one when it ends. The end
 * event carries how many clues were solved, which is the number that matters —
 * a daily that 142 people start and 12 finish is a different problem from one
 * that 40 start and 38 finish, and no page-view tool can tell them apart.
 *
 * WHAT IT DOES NOT COLLECT
 *
 * No cookie, no account, no address, nothing derived from the person. The play
 * id is random, made when the puzzle starts and forgotten when it ends: it
 * pairs a start with its finish and identifies nobody. Two attempts by the same
 * player are indistinguishable from two players, which is the price of not
 * following anyone around, and worth paying.
 */
import { json, bad } from "../_lib/puzzle.js";
import { hasDB } from "../_lib/db.js";
import { newId, isAdmin, isBot } from "../_lib/auth.js";
import { limited } from "../_lib/limit.js";
import { validPlayGame, validMode, DEFAULT_GAME, PAST_MODE } from "../_lib/games.js";
import { dailyKey, utcDay } from "../_lib/daily.js";
import { noteStart, noteFinish, seasonUser } from "../_lib/season-store.js";
import { PREVIEW_PREFIX } from "../_lib/preview.js";

const int = (v, max = 100000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), max) : 0;
};

/* THE BOARD A PLAY IS OF, in the game's own address: daily:12 or a theme slug
   for the crossword, ws:2026-09-01 or XIWS-0025 for the word search, sc:12
   for Scrambled. One column, game beside it — the same shape results and the
   reports use — so the funnel can be read per board in every game without a
   column per game. Validated to a shape, refused rather than repaired: a key
   that had to be cleaned is a key that will not group with the others. */
const BOARD_KEY = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,60}$/;
function boardKeyOf(body, mode, themeKey) {
  const given = String(body.boardKey || "");
  if (given && BOARD_KEY.test(given)) return given;
  /* The crossword's client predates the column; derive its key from what it
     already sends, so nothing it recorded loses its board. */
  if (mode === "theme") return themeKey;
  if (mode === "practice") return "practice";
  return body.dailyNo ? dailyKey(int(body.dailyNo, 100000)) : null;
}

/* What one game alone cares about — a bonus found, help bought, an assisted
   flag — kept as JSON the server never reads, and capped so a row cannot be
   used as a store. Objects only; anything else is nothing. */
function detailOf(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const s = JSON.stringify(v);
  return s.length <= 2000 ? s : null;
}

/* The device key's shape (shared/xi-plays.js visitorKey: 32 hex), and its
   hash, prefixed so it cannot be confused with a hash of anything else. */
const VISITOR = /^[0-9a-f]{32}$/;
export async function visitorHash(key) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("xi.visitor:" + key));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost({ request, env }) {
  if (await limited(env, request, "play", 120, 3600))
    return json({ error: "Too many requests. Give it a minute." }, 429);
  /* Deliberately no CSRF header requirement: this is fired from a page-hide
     handler via sendBeacon, which cannot set headers. It writes nothing that
     belongs to anybody and reads nothing back, so there is nothing to protect
     against being triggered. */

  /* THE SERVER'S DAY, ANSWERED ON EVERY EVENT. Not for the server's benefit —
     it already knows — but for the device's. A player with no account keeps
     their own season in their own browser, and it has to be filed under the
     same day the account branch would use, or the two branches would disagree
     about what a Tuesday was for anybody who signed in later. The device must
     never decide this: a phone an hour behind, a traveller, a wound-back
     tablet all produce a different season on the same play.

     Answered even when there is no database, because the device's season does
     not need one. */
  const day = utcDay();

  if (!hasDB(env)) return json({ ok: false, day });

  let body;
  try { body = await request.json(); } catch (e) { return bad("Expected a JSON body."); }

  const playId = String(body.playId || "").slice(0, 60);
  if (!playId || playId.length < 8) return bad("No play id.");
  /* THE MODE, from the family's list rather than a chain ending in a default.
     The chain this replaces coerced everything it did not recognise into
     "daily": first that filed themed boards under practice, and after that
     was fixed it quietly filed the word search's free boards as dailies too.
     A mode the server does not know is now refused, on the same reasoning as
     an unknown game — a wrong label is indistinguishable from a right one
     once it is written, and a refusal is not. */
  const mode = validMode(body.mode === undefined ? "daily" : body.mode);
  if (!mode) return bad("Unknown mode.");
  /* A PAST DAY'S BOARD IS COUNTED AND IS NOT TODAY'S. The season files a play
     under the day it is played, and "finished QuickFire today" is what lights
     the hub's shirt, runs the streak and quiets the reminder -- so last week's
     board would have said today's was done. No season row for the account, and
     no `day` in the answer, which is how the device's own season is told the
     same (shared/xi-plays.js, noteSeason). */
  const past = mode === PAST_MODE;
  const answer = (o) => json(past ? o : { ...o, day });
  /* WHICH GAME. Absent means the crossword, which is every row from before
     the column existed; anything else must be a game the server lists, and a
     name it does not know is refused rather than filed under a default.
     BUILT, not released: counting a game before it launches is the point.
     See validPlayGame. */
  const game = validPlayGame(body.game === undefined ? DEFAULT_GAME : body.game);
  if (!game) return bad("Unknown game.");
  /* "man-united-3": the same slug the share link carries, so a row here joins
     to the link somebody actually sent. */
  const themeKey = mode === "theme"
    ? (/^[a-z0-9][a-z0-9-]{0,48}$/.test(String(body.themeKey || "")) ? body.themeKey : null)
    : null;
  const boardKey = boardKeyOf(body, mode, themeKey);

  /* Was this the owner testing? Read from the session, never from the browser
     — a flag the client could set is a flag anyone could set about anyone.
     It records that one bit and nothing else: no email, no user id, and
     nothing at all about any other player. THAT IS STILL TRUE OF THIS TABLE.
     The season below writes to its own, for a signed-in player only, holding
     a day and a game and whether it was finished — see _lib/season-store.js.
     Attaching identity to this row instead would have given a season the
     referrer, the campaign and the help count as well, none of which a season
     is made of. */
  let byOwner = 0;
  try { byOwner = (await isAdmin(request, env)) ? 1 : 0; } catch (e) { byOwner = 0; }
  /* And whether it was the play bot, which is neither the owner nor a
     visitor. play_bot.mjs runs nightly against production and its rows were
     landing in the visitor column — ten a night, and on the day the table was
     reset for launch, most of the data in it. Read from the account for the
     same reason by_owner is, and failing closed to 0: a bot wrongly counted
     as a visitor overstates the figures, which is the safer direction to be
     wrong in than silently deleting a real player from them. */
  let byBot = 0;
  try { byBot = (await isBot(request, env)) ? 1 : 0; } catch (e) { byBot = 0; }
  /* And whether this device is one the owner has marked as his own. Unlike
     the two above this DOES come from the browser, and that is sound only
     because of what it can do: it excludes the sender and nobody else. A
     stranger setting it drops their own rows from the visitor count, which
     gains them nothing and makes the figures more conservative. Coerced to
     0/1 rather than trusted as sent — the column is a flag, not a store. */
  const byDev = body.dev === true || body.dev === 1 ? 1 : 0;

  /* THE SEASON'S OWN RECORD. Null for everyone who is not signed in, and for
     them nothing is written at all: their season is their device's. */
  const seasonPlayer = past ? null : await seasonUser(request, env);

  if (body.event === "start") {
    /* One row per play id. A retry, a double-fire on a flaky connection, or a
       refresh mid-puzzle must not become three plays. */
    const seen = await env.DB.prepare("SELECT id FROM plays WHERE play_id = ?")
      .bind(playId).first();
    /* Already numbered: hand the same number back rather than issuing another.
       This is what makes a refresh keep its reference. */
    if (seen) {
      const had = await env.DB.prepare("SELECT play_no FROM plays WHERE play_id = ?")
        .bind(playId).first();
      return answer({ ok: true, already: true, playNo: (had && had.play_no) || null });
    }
    /* The next number for this board. Counted rather than kept in a counter
       table: one query, no second thing to keep in step, and at this scale a
       simultaneous pair getting the same number is both unlikely and harmless —
       the reference is for reading, not for joining on. */
    /* Scoped by the game and the board: the reference is "the 41st attempt
       at this board in this game", whichever game it is. */
    const scope = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM plays WHERE game = ? AND board_key IS ?")
      .bind(game, boardKey).first();
    const playNo = ((scope && scope.n) || 0) + 1;

    /* Where this visit came from. Validated to the same slug shape the client
       normalises to, and rejected rather than repaired if it does not match:
       a value that had to be cleaned up is a value that will not group with
       the others, which is the whole failure this is trying to avoid. */
    const attr = body.attribution && typeof body.attribution === "object"
      ? body.attribution : {};
    const slug = (v) => {
      const x = String(v == null ? "" : v).slice(0, 40);
      return /^[a-z0-9][a-z0-9-]*$/.test(x) ? x : null;
    };

    await env.DB.prepare(
      `INSERT INTO plays (id, play_id, game, board_key, mode, daily_no, phase, total, theme_key,
                          by_owner, by_bot, by_dev, play_no,
                          utm_source, utm_medium, utm_campaign, utm_content,
                          utm_term, referrer, attribution_scope)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(newId(), playId, game, boardKey, mode,
            body.dailyNo ? int(body.dailyNo, 100000) : null,
            body.phase === "season" ? "season" : "preseason",
            int(body.total, 50), themeKey, byOwner, byBot, byDev, playNo,
            slug(attr.utm_source), slug(attr.utm_medium), slug(attr.utm_campaign),
            slug(attr.utm_content), slug(attr.utm_term), slug(attr.referrer),
            "session").run();
    /* The season's own row, for a signed-in player. Best effort and after the
       play is banked: a season that failed to record must never cost somebody
       the attempt they just started. */
    await noteStart(env, seasonPlayer, game);
    return answer({ ok: true, playNo });
  }

  if (body.event === "end") {
    /* An update, not an insert: an attempt that ends twice — finished, then the
       tab closed, or abandoned and then come back to and finished — is still
       one attempt, and the last word wins. */
    /* COMPLETION IS MONOTONIC ONCE THE SERVER HAS VERIFIED IT. /api/finish
       marks the whole grid itself and writes solved, total and completed = 1
       from what it judged. This beacon fires when the tab closes, which can be
       minutes later and can carry the browser's own idea of an unfinished
       board — an independent review pointed out on 7 September 2026 that it
       would then overwrite a confirmed completion with completed = 0, leaving
       a row with a verified score on it and "abandoned" beside it.
       So the two fields the finish is authoritative about are kept where it
       has spoken. Everything else the beacon knows better: the clock it ran,
       the help it counted, its own detail. */
    await env.DB.prepare(
      `UPDATE plays
          SET solved = CASE WHEN srv_score IS NULL THEN ? ELSE solved END,
              completed = CASE WHEN srv_score IS NULL THEN ? ELSE completed END,
              elapsed_secs = ?,
              /* THE DENOMINATOR, IF THE GAME CORRECTED IT. Most know their
                 total before the board opens and say nothing here, so COALESCE
                 keeps what the start wrote. A game that deals from a pool only
                 learns its real total at the end: Lightning opened with 40,
                 which is the queue it draws from rather than a target, and
                 every average computed over it was measured against a buffer.
                 NULL means "no better answer", not "zero" — hence COALESCE
                 rather than an assignment, so this is inert for every game
                 that does not opt in. */
              total = COALESCE(?, total),
              checks = ?, reveals = ?, detail = ?, ended_at = datetime('now')
        WHERE play_id = ?`)
      .bind(int(body.solved, 50), body.completed ? 1 : 0,
            int(body.elapsed, 86400),
            /* Validated like every other number here rather than trusted: a
               total is a small positive count, and anything else is no answer
               at all, which COALESCE then reads as "leave it alone". */
            typeof body.total === "number" && body.total > 0
              ? int(body.total, 1000) : null,
            int(body.checks, 500),
            int(body.reveals, 500), detailOf(body.detail), playId).run();
    /* AND FINISHED, only if it was. An attempt that ends unfinished leaves
       finished_at null, which IS the loss condition — the season reads the
       absence, so there is nothing to write for it. */
    if (body.completed) await noteFinish(env, seasonPlayer, game);
    /* WHO FINISHED, AS A DEVICE (056-play-finish.sql, the owner, 11 Oct 2026:
       "can tell if 1 person finished 13 games or 13 people did"). The page
       sends the device's own random key; what is kept is its SHA-256, never
       the key. Copied from the play's own row, so a finish can only be filed
       against a play the server already holds, and an admin preview's scratch
       id is never filed at all. A key that is not the shape the page makes is
       ignored rather than refused: the finish itself is already recorded. */
    if (body.completed && VISITOR.test(String(body.visitor || "")) && !playId.startsWith(PREVIEW_PREFIX)) {
      try {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO play_finish (play_id, who, game, board_key, mode, day)
           SELECT play_id, ?, game, board_key, mode, ? FROM plays WHERE play_id = ?`)
          .bind(await visitorHash(body.visitor), day, playId).run();
      } catch (e) { /* the table not yet applied: the finish stands without it */ }
    }
    return answer({ ok: true });
  }

  return bad("Unknown event.");
}
