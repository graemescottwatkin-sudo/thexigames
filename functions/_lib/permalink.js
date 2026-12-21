/* permalink.js — one URL, one puzzle, forever.
 *
 * WHY THIS EXISTS. The archive could browse the past but could not ADDRESS it:
 * every board in every game answered to the same URL, so a link posted on the
 * 3rd pointed at a different puzzle by the 10th. A Reddit thread, its comments
 * and its scores all came unstuck from the board they were about. The owner's
 * requirement is the whole of the design: one URL, one puzzle, forever.
 *
 * THE SHAPE, for every game in the family:
 *
 *   /<game>/daily          302 to today's permalink
 *   /<game>/daily/<key>    that puzzle, permanently
 *
 * The key is whatever the game ALREADY calls a board, never a new name for it:
 *
 *   crossword   matchday number   /football/crossword/daily/12
 *   scrambled   board number      /football/scrambled/daily/12
 *   wordsearch  the day it ran    /football/wordsearch/daily/2026-09-03
 *   hilo        the day it ran    /football/hilo/daily/2026-09-03
 *
 * Two games count matchdays and two schedule by date; that is what their data
 * is, and inventing a common key would have meant a second identity for every
 * board and a mapping to keep in step. `/answers/<no>` already addresses a
 * crossword board by its number, and this agrees with it.
 *
 * WHETHER A BOARD EXISTS, and why that changed on 4 Sep 2026.
 *
 * This said the route deliberately did not check — that it needed the bank,
 * and a database read on every page load to answer a question the game answers
 * a moment later anyway, so a well-formed past key with no board behind it
 * opened the game, which said so. That reasoning holds for a PLAYER. It does
 * not hold for a crawler, and the two use the same URLs.
 *
 * A numbered game is bounded: keys run 1 to today. A game keyed by DATE is
 * not, and /football/wordsearch/daily/2020-01-01 answered 200 with a self-referencing
 * canonical, as did /football/hilo/daily/1999-12-31 — an unbounded set of
 * near-identical pages each claiming to be the permanent address of a board
 * that never ran. Crawl budget is finite and those pages would spend it, which
 * makes this worse for search than having no board links at all.
 *
 * So the date games now ask their own schedule, and a day with no board gets
 * the same identical 404 a future key gets. That IS a database read per page
 * load, for two of the five games — one indexed lookup on a schedule table,
 * paid to keep an unbounded URL space off the index. The numbered games ask
 * nothing, because for them there was never a question.
 */
import { dailyNumber, dailyDayKey, dailyNoForDay, shownNo, internalNo } from "./daily.js";
/* WHEN EACH GAME LAUNCHED lives in games.js, with the family list. A URL file
   should not be the place that knows it, and boardKeys is the one thing here
   that has to ask. */
import { firstBoard, GAMES, isListed } from "./games.js";

/* A KEY IS THE NUMBER A PLAYER SEES, since 18 December 2026, and that is not
   the family's number any more: the owner restarted the count, so /daily/1 is
   18 December. Everything in this file that is called a KEY is what goes in an
   address; everything called a NUMBER is the family's, which is what the rest
   of the server and every table speaks. These two are the only crossing, and
   both answer null for something that is not a board since the restart. */
export const keyOfNo = (no) => { const n = shownNo(no); return n === null ? null : String(n); };
export const noOfKey = (key) => internalNo(key);

/* THE GAMES. Every one of them is addressed by a BOARD NUMBER counted from the
   family's day one, 26 August 2026 — /football/<game>/daily/12 is 6 September
   2026 in all five, and the number means the same thing everywhere.

   It did not, until 6 September 2026. Two games count a ring and two schedule
   by date, so the permalinks took each game's own key: numbers for three,
   YYYY-MM-DD for the word search and HiLo. That was defensible and it was
   still wrong — the owner had never been asked, one address shape is worth
   more than a key that mirrors a storage decision, and a bot rotating through
   the games had to know each one's shape to build a link.

   `schedule` is what remains of the difference, and it is now about STORAGE
   rather than address: a "ring" game generates a board for any number, so
   every number up to today resolves; a "day" game has a schedule table and
   must be asked whether it ran on the day that number stands for. */
export const PERMA_GAMES = {
  crossword: { name: "Crossword XI", schedule: "ring" },
  /* The Friends crossword, launched 21 September 2026. A RING: every number
     from its launch to today resolves by arithmetic, with fr-board.js turning
     the public number into the bank row. The bank is finite at 120 boards, so
     the ring does not run for ever and does not wrap — the day after the last
     one has no board and says so. */
  crossword_fr: { name: "Crossword XI: Friends", schedule: "ring" },
  /* Who Am I XI: Friends, launched 22 September 2026. SCHEDULED by day, like
     football's: fr_wa_board names the days that exist and there is no ring
     behind it, so a number the calendar does not hold is not a board. The deck
     is finite -- dailies deal VERIFIED clues only (owner, 23 Sep 2026), and
     tools/build_friendswhoami_calendar.js prints how many days that makes
     -- and the day after the last one has no board and says so. */
  whoami_fr: { name: "Who Am I XI: Friends", schedule: "day" },
  /* Lightning Round XI: Friends, launched 28 September 2026. A RING: a day's
     run is dealt from its date by the same seed for everyone, so every number
     from launch to today resolves -- there is no calendar to ask. The first
     time a day is asked for, its run is stored (fr_lr_daily) and kept. */
  lightning_fr: { name: "Lightning Round XI: Friends", schedule: "ring" },
  /* Scrambled XI: Friends and Vowels XI: Friends. A RING, like football's:
     the Friends boards counted from the game's launch day (sc-board.js), so
     every number from launch to today resolves by arithmetic, and it wraps. */
  scrambled_fr: { name: "Scrambled XI: Friends", schedule: "ring" },
  vowels_fr: { name: "Vowels XI: Friends", schedule: "ring" },
  /* Wordsearch XI: Friends, launched 30 September 2026. SCHEDULED by day,
     like football's word search: fr_ws_schedule names one board per day and
     there is no ring behind it. */
  wordsearch_fr: { name: "Wordsearch XI: Friends", schedule: "day" },
  /* QuickFire XI: Friends. By DAY, like football's: its boards are rows keyed
     on play_date in its own table (fr_qf_daily). */
  quickfire_fr: { name: "QuickFire XI: Friends", schedule: "day" },
  wordsearch: { name: "Wordsearch XI", schedule: "day" },
  scrambled: { name: "Scrambled XI", schedule: "ring" },
  hilo: { name: "HiLo XI", schedule: "day" },
  /* The same ring as Scrambled read half a turn round, so the same board
     number and a different board behind it. */
  vowels: { name: "Vowels XI", schedule: "ring" },
  /* Grid XI launched 7 September 2026. It is a SCHEDULED game: gd_schedule
     names one board per day and there is no ring behind it, so a number the
     calendar does not hold is not a board — the same question the word search
     and HiLo are asked. */
  grid: { name: "Grid XI", schedule: "day" },
  /* QuickFire XI launched 15 September 2026. SCHEDULED by day, and its table is
     the board table rather than a schedule beside one — see SCHEDULE_SHAPE. */
  quickfire: { name: "QuickFire XI", schedule: "day" },
  /* Who Am I XI, launched 15 September 2026. SCHEDULED by day, and like
     QuickFire its table is the BOARD table rather than a schedule beside one —
     see SCHEDULE_SHAPE. Absent from this map the routes exist and 404: the
     launch shipped with /football/whoami/archive/ dead while the hub linked to
     it, because the gate checked the route FILE existed and not that it
     resolved. */
  whoami: { name: "Who Am I XI", schedule: "day" },
  /* Ballpark XI. Scheduled and finite like the four above: bp_schedule names one
     board per day and the calendar ends, so /football/ballpark/daily/<n> is an
     address a board keeps forever and the archive is the days that have run.
     ABSENT FROM THIS MAP THE ROUTE FILES EXIST AND 404, which is how Who Am I
     launched with a dead archive the hub was already linking to. */
  ballpark: { name: "Ballpark XI", schedule: "day" },
  /* Codeword XI. SCHEDULED AND FINITE, which is the distinction that matters
     here rather than the one between ring and day: cw_schedule names one board
     per day out of a queue that ENDS, so unlike the three ring games it can run
     out. Past its last day the page clamps to the highest board it holds and
     serves that to everyone, every day, with every health check green — silent
     by construction. The schedule being a TABLE rather than a formula is what
     puts it in the runway check, which asks sqlite_master for every table whose
     name ends _schedule and so needs no list to be added to. */
  codeword: { name: "Codeword XI", schedule: "day" },
};

/* WHAT A BOARD IS CALLED OUT LOUD: the day it ran, in every game.
   Not the number, even where the number is the key. "Matchday 5" was the
   first draft and it was wrong twice over — the crossword reserves that word
   for boards inside a season and calls the rest "Today's puzzle", so a share
   preview would have named a thing the page itself never says. The date is
   what the board's own strap shows, it is true of all four games, and it is
   what somebody following a link from a thread posted last Tuesday actually
   wants to read. */
export function keyLabel(game, key) {
  const g = PERMA_GAMES[game];
  if (!g) return String(key);
  return dayLabel(dailyDayKey(noOfKey(key)));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
                "August", "September", "October", "November", "December"];

/* "3 September 2026". Built from the string's own parts rather than a Date,
   because a Date built from an ISO day is UTC midnight and any formatter that
   applies a timezone can move it to the day before. */
function dayLabel(key) {
  const [y, m, d] = String(key).split("-");
  const month = MONTHS[Number(m) - 1];
  return month ? `${Number(d)} ${month} ${y}` : key;
}

/* Today's key for a game, from the SERVER's clock. One rule for all five now:
   the family's board number. */
export function todayKeyFor(game, now = Date.now()) {
  return PERMA_GAMES[game] ? keyOfNo(dailyNumber(now)) : null;
}

/* Is this a key this game could ever have had, and is it not in the future?
   Returns the canonical form of the key, or null. Canonical matters: "007"
   and "7" would otherwise be two URLs for one board, which is the whole
   thing this file exists to prevent. */
export function validKey(game, raw, now = Date.now()) {
  if (!PERMA_GAMES[game] || raw == null) return null;
  const s = String(raw).trim();
  /* Leading zeros are accepted and then corrected by the 301 in the route:
     a bot that pads its numbers gets one board at one address rather than
     "07" and "7" both serving board seven. */
  if (!/^0*[1-9][0-9]{0,5}$/.test(s)) return null;
  const n = Number(s);
  return noOfKey(n) <= dailyNumber(now) ? String(n) : null;
}

/* A DATE IS NOT A KEY ANY MORE, AND IT USED TO BE. The word search and HiLo
   were addressed as /daily/2026-09-06 until 6 September 2026, and those links
   are somebody's — the same rule the theme move kept when a hundred paths
   moved under /football/. Returns the number that date is now called, or null
   if it is not a day this family has had.

   A day from before the restart of 18 December 2026 has no address any more,
   so it answers null like a day the family never had.

   Only ever a redirect, never a second way in: two addresses for one board is
   what this file exists to prevent, so the date form resolves and then moves
   on rather than serving anything itself. */
export function keyForOldDate(raw, now = Date.now()) {
  const n = dailyNoForDay(String(raw || "").trim());
  return n !== null && n <= dailyNumber(now) ? keyOfNo(n) : null;
}

/* ---- AND DID THE GAME ACTUALLY RUN THAT DAY? ----
 *
 * validKey above answers "could this key ever have been a board, and is it not
 * in the future". For a RING game that is the whole question: the ring wraps,
 * so every number from 1 to today resolves to a board. For a game with a
 * SCHEDULE TABLE it is not, and the gap was an unbounded set of crawlable
 * pages — /football/wordsearch/daily/2020-01-01 and /football/hilo/daily/
 * 1999-12-31 both answered 200 with a self-referencing canonical, for any past
 * date anybody typed. Hundreds of thousands of near-identical pages, each
 * claiming to be the permanent address of a board that never existed.
 *
 * Moving to numbers bounded that space by itself — 1 to today is a few dozen
 * addresses, not every date in history — but the question is still real and is
 * still worth asking. HiLo's schedule starts on 3 September 2026, which is
 * board 9; boards 1 to 8 are days it had not launched, and a page saying "3
 * September 2026 · HiLo XI" for board 1 would be a page about nothing.
 *
 * THE NUMBER IS TRANSLATED BACK TO THE DAY THE SCHEDULE IS KEYED ON. The
 * address changed; the storage did not, and it should not have to — a board's
 * identity in its own table is that table's business. dailyDayKey is the same
 * arithmetic the number was built from, so the two cannot disagree.
 *
 * Asked of each game's own schedule, because the schedule is where the answer
 * lives. Without a database there is nothing to ask, and the honest answer is
 * yes — the same rule the rest of the family keeps, and the sample banks the
 * offline suites run against would otherwise all 404. */
/* Where a scheduled game keeps the days it ran. Named here rather than inside
   the two functions that read it, because two copies of a table name is two
   things to change the day a game's storage moves. Never interpolated from
   anything a request can reach: the key is a game name already matched
   against PERMA_GAMES. */
const SCHEDULE_TABLE = {
  wordsearch: "ws_schedule", hilo: "hl_schedule", grid: "gd_schedule",
  codeword: "cw_schedule", quickfire: "qf_daily", whoami: "wa_board",
  ballpark: "bp_schedule",
  /* THE FRIENDS DECK'S OWN BOARD TABLE. Absent from this map a game's routes
     exist and answer nothing: boardKeys has no table to ask, the catch below
     reads the miss as "no boards", and the archive renders an empty page
     rather than an error. That is exactly what happened here -- the game
     launched with /friends/whoami/archive/ listing zero of its boards, found
     by the archive suite and not by anything else. */
  whoami_fr: "fr_wa_board",
  /* Football's word search's shape (a `day` column, every row a scheduled
     board), over the Friends tables. */
  wordsearch_fr: "fr_ws_schedule",
  quickfire_fr: "fr_qf_daily",
};

/* WHICH COLUMN HOLDS THE DAY, and which rows count as real.
 *
 * Four of these tables are schedules with a `day` column and every row in them
 * is a scheduled board. QuickFire's is not a schedule at all — qf_daily IS the
 * board table, keyed on `play_date`, and it carries a `status` that decides
 * whether a row is ever served. Two differences, and both of them silent: a
 * query for `day` against qf_daily throws and is swallowed by the catch below
 * as "no boards", which advertises nothing and looks like a game with an empty
 * archive rather than a bug; and a query that ignored `status` would advertise
 * boards the game has decided not to publish.
 *
 * So the shape is named per game rather than assumed. The default is the one
 * four games already use, so nothing moves for them. */
const SCHEDULE_SHAPE = {
  quickfire: { day: "play_date", where: "status = 'published'" },
  whoami: { day: "play_date", where: "status = 'published'" },
  /* The same shape as football's, because it is the same kind of table: a
     board table keyed on play_date with a status that decides whether a row is
     ever served -- not a schedule beside one. */
  whoami_fr: { day: "play_date", where: "status = 'published'" },
  /* Football QuickFire's shape, for its own table. */
  quickfire_fr: { day: "play_date", where: "status = 'published'" },
};
const shapeOf = (game) => SCHEDULE_SHAPE[game] || { day: "day", where: null };

export async function ranOn(env, game, key) {
  const g = PERMA_GAMES[game];
  if (!g) return false;
  if (g.schedule === "ring") return true;
  if (!env || !env.DB) return true;
  const day = dailyDayKey(noOfKey(key));
  if (!day) return false;
  const table = SCHEDULE_TABLE[game];
  if (!table) return true;
  try {
    /* The table name is not interpolated from anything a request can reach:
       it comes from the map above, keyed by a game name this route has already
       matched against PERMA_GAMES. The DAY is bound. */
    const shape = shapeOf(game);
    const extra = shape.where ? ` AND ${shape.where}` : "";
    const row = await env.DB.prepare(
      `SELECT 1 AS n FROM ${table} WHERE ${shape.day} = ?${extra}`).bind(day).first();
    return !!row;
  } catch (e) {
    /* The table is absent or unreadable. Refusing every board on a database
       error would take an entire game's archive off the site for a fault that
       has nothing to do with the board asked for. */
    return true;
  }
}

/* ---- EVERY BOARD A GAME HAS, AS A LIST ----
 *
 * ranOn answers "this one board, yes or no". Two pages need the whole set:
 * the sitemap, which offers every board to a crawler, and each game's archive
 * index, which offers the same set to a reader. They were one function apart
 * from becoming two answers — the sitemap held its own copy of this and its
 * own schedule query, and the archive page would have made a third.
 *
 * A RING game contributes every number from 1 to today, because the ring
 * generates a board for any of them. A SCHEDULED game contributes only the
 * numbers whose day it actually ran: HiLo's schedule begins on 3 September
 * 2026, which is board 9, so boards 1 to 8 are days it had not launched and
 * the route refuses them. Listing those would put eight 404s in front of a
 * crawler, and a list that names what does not exist is worse than no list.
 *
 * The schedule is read ONCE per game rather than asking ranOn per board: one
 * query instead of one for every day of the game's life, and the number of
 * those grows by one every morning.
 *
 * WITH NO DATABASE, A SCHEDULED GAME CONTRIBUTES NOTHING, and that is the
 * opposite of what ranOn does with no database — deliberately, because they
 * are opposite questions. ranOn is asked whether to REFUSE a player who has
 * followed a link, and the safe direction there is to serve. This is asked
 * what to ADVERTISE, and the safe direction is to promise nothing it cannot
 * keep. Ascending, oldest first; a caller that wants newest reverses it.
 */
export async function boardKeys(env, game, now = Date.now()) {
  const g = PERMA_GAMES[game];
  if (!g) return [];
  /* Counted in the family's number throughout, and turned into keys on the way
     out: the schedule is asked in days, and a day is the family's number's. */
  const today = dailyNumber(now);
  /* NOT FROM ONE. From the day the game LAUNCHED, which is games.js's fact.
     A ring generates a board for any number, so this listed 1..today for all
     three ring games — and Vowels launched on 4 September, board ten, so ten
     of the twelve it offered were days the game did not exist. The route will
     still serve them, and that is a different question: this is what the site
     ADVERTISES. A game with no launch day is a game that has not launched,
     and it advertises nothing.
     AND NOT FROM BEFORE THE RESTART: firstBoard is the later of the two. */
  const from = firstBoard(game);
  if (!from || from > today) return [];
  if (g.schedule === "ring") {
    return Array.from({ length: today - from + 1 }, (_, i) => keyOfNo(from + i));
  }
  const table = SCHEDULE_TABLE[game];
  if (!table || !env || !env.DB) return [];
  let days = [];
  try {
    const shape = shapeOf(game);
    const extra = shape.where ? ` AND ${shape.where}` : "";
    const { results } = await env.DB
      .prepare(`SELECT ${shape.day} AS day FROM ${table} ` +
               `WHERE ${shape.day} <= ?${extra} ORDER BY ${shape.day} DESC`)
      .bind(dailyDayKey(today)).all();
    days = (results || []).map((r) => String(r.day)).filter(Boolean);
  } catch (e) {
    /* No schedule table, or unreadable. An empty list means this game
       contributes no boards, which is a smaller wrong than a list of
       addresses that answer 404. */
    return [];
  }
  const ran = new Set(days);
  const out = [];
  for (let i = from; i <= today; i++) if (ran.has(dailyDayKey(i))) out.push(keyOfNo(i));
  return out;
}

/* ---- WHERE A GAME LIVES ----
 *
 * The theme is the first segment of every game's URL, added on 4 Sep 2026 when
 * the owner said other kinds of quiz are coming — Friends, Game of Thrones —
 * and that they will not use football's scoring. XI is three meanings and none
 * of them is football: eleven clues, eleven games, eleven players to a team.
 *
 * ONE PLACE, and this is it. The move rewrote a hundred literal paths across
 * ninety files, and every one of those was a place the theme could later be
 * wrong. Anything that BUILDS a path asks here instead, so the day a second
 * theme lands there is one function to change rather than a search to repeat.
 *
 * A lookup rather than a constant for the same reason: the second theme is
 * coming, and its games will not be football's. */
export const THEME_OF = {
  crossword: "football", wordsearch: "football", scrambled: "football",
  hilo: "football", vowels: "football", quickfire: "football", grid: "football",
  codeword: "football", whoami: "football", ballpark: "football",
  /* THE FIRST GAME OF THE SECOND THEME. Its id is not `crossword` because that
     one is football's and an id maps to exactly one theme; its SLUG is, so the
     address reads /friends/crossword/. Nothing is served from it until the
     game is built and launched — an entry here builds a path, it does not
     make a game. */
  crossword_fr: "friends",
  /* THE SECOND FRIENDS GAME, AND IT IS NOT LAUNCHED. Its server is live and
     proved — /api/whoami/whoami_fr/* answers, refuses an unknown game, and
     reaches fr_wa_* and never wa_* — but migration 044 is not applied, the deck
     is not imported and there is no page. This entry is here for the same
     reason crossword_fr's was before its launch and on the same terms: it
     builds a path, it does not make a game. Nothing reads it until the id is in
     GAMES. */
  whoami_fr: "friends",
  /* THE THIRD, launched 28 September 2026. */
  lightning_fr: "friends",
  scrambled_fr: "friends",
  vowels_fr: "friends",
  wordsearch_fr: "friends",
  quickfire_fr: "friends",
};
export const themeOf = (game) => THEME_OF[game] || "football";

/* ---- WHERE A THEME'S HUB LIVES, which is ONE fact and now has ONE place ----
 *
 * Every theme has a front page listing its games. Football's was the site root
 * for as long as football was the only theme, and `/football/` 302'd to it.
 * On 21 September 2026 the file moved to its real address and the redirect was
 * deleted.
 *
 * ASKED, NEVER ASSEMBLED, for exactly the reason gamePath() exists: the theme
 * move rewrote a hundred literal paths across ninety files and every one was a
 * place the theme could later be wrong. A hub is the same fact one level up,
 * and roughly a dozen suites read the football hub by the literal "index.html".
 * They ask here now, so the next theme's hub is an entry and not a sweep. */
export const themeHubPath = (theme) => "/" + theme + "/";
/* THE THEME THE SITE ROOT SERVES, by ruling rather than by count. The owner,
   27 Sep 2026, publishing the Friends games: "go public but TheXIGames.com
   still shows Football only, only /Friends shows frineds games". Read by the
   root (functions/index.js), the sitemap and the crossword's gate, so the
   three cannot disagree about which hub is the front door. */
/* NONE, SINCE 29 SEP 2026: THE ROOT IS THE THEME PICKER. The owner, 29 Sep 2026: "make the theme selector now / Only Friends and
   Football so far / make it look good" -- after the ruling of 28 Sep that the
   all-in-one app "links to Thexigames.com which will be the theme selector".
   It replaces the ruling of 27 Sep ("TheXIGames.com still shows Football
   only").
   Null is read by the root (functions/index.js serves the picker), the sitemap
   (every theme's hub is listed) and the crossword gate (the football hub is
   canonical at its own address). */
export const ROOT_THEME = null;
export const themeHubFile = (theme) => theme + "/index.html";

/* EVERY THEME THAT HAS A GAME, derived from THEME_OF rather than listed again.
   Order is first-seen, which is launch order, so football stays first. */
export const THEMES = [...new Set(Object.values(THEME_OF))];

/* MAY THE SITE ADVERTISE THIS ADDRESS? One answer, asked by every surface that
 * could hand an address to a crawler or a stranger: the sitemap's page list,
 * the noindex header in functions/_middleware.js, a theme hub's own route and
 * the theme archive.
 *
 * An address under a GAME belongs to that game, and is advertised only while
 * the game is listed -- its front page, its answers, its archive and every
 * board alike. An address under a THEME (its hub, its archive index) is
 * advertised only while the theme has a listed game: a theme whose every game
 * is unlisted is not a theme the site has, as far as anybody who has not been
 * told about it is concerned. Anything else is the site's own and is.
 *
 * Since 26 Nov 2026 this matters to fourteen games and one whole theme (the
 * owner: "scale back the games and bring them back one at a time when ready",
 * "0 friends for now"). It says NOTHING about whether an address is SERVED:
 * an unlisted game still plays for anyone holding its link. */
export function advertisedPath(pathname) {
  const p = String(pathname || "");
  const owner = GAMES.find((g) => p.startsWith(gamePath(g)));
  if (owner) return isListed(owner);
  const theme = THEMES.find((t) => p.startsWith(themeHubPath(t)));
  if (theme) return GAMES.some((g) => themeOf(g) === theme && isListed(g));
  return true;
}

/* A THEME'S HUB, SERVED ONLY WHILE THE THEME HAS A LISTED GAME. The hub is a
   static page that names and links every game of its theme, so while none is
   listed it is the one page that would announce all of them at once. Until
   one comes back the address answers a TEMPORARY redirect to the front door:
   302, because the target changes the day a game returns. */
export function themeHubRoute(ctx) {
  const url = new URL(ctx.request.url);
  if (!advertisedPath(url.pathname)) {
    return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  return ctx.env.ASSETS.fetch(ctx.request);
}

/* THE ID AND THE ADDRESS ARE TWO FACTS, and they were one until 20 Sep 2026.
 *
 * A game id has to be unique across the family: it keys results and plays
 * rows, the storage prefix, THEME_OF, the GAMES list. The URL segment wants
 * the opposite — /friends/crossword/ should read like /football/crossword/,
 * because to a player they are both "the crossword" and the theme in front of
 * it is what distinguishes them.
 *
 * Those two wants collide the moment a second theme has a crossword: one id
 * cannot be `crossword` twice, and an id of `frcrossword` would put
 * /friends/frcrossword/ on the page, saying friends in the address twice.
 *
 * So the id stays unique and the SLUG is what goes in the path. A game with no
 * entry here is its own slug, which is every football game — so this is a
 * no-op for the ten that were live when it was written, and the proof of that
 * is permalink_test asserting their paths byte for byte.
 *
 * NOT A SECOND SOURCE OF TRUTH ABOUT WHERE A GAME LIVES. themeOf still answers
 * the theme, this answers the segment, and gamePath is still the only thing
 * that puts them together. */
export const SLUG_OF = {
  crossword_fr: "crossword",
  /* /friends/whoami/, not /friends/whoami_fr/. The id has to differ from
     football's `whoami` because an id keys results rows and maps to exactly one
     theme; the player sees "the Who Am I", and the theme in front of it is what
     tells the two apart. The same collision crossword_fr had, answered the same
     way. */
  whoami_fr: "whoami",
  /* /friends/lightning/: the id carries _fr for the same uniqueness reason,
     and the address does not need it. */
  lightning_fr: "lightning",
  /* /friends/scrambled/ and /friends/vowels/: football's words, the theme in
     front of them telling the two apart. */
  scrambled_fr: "scrambled",
  vowels_fr: "vowels",
  /* /friends/wordsearch/: football's word, the theme in front telling them apart. */
  wordsearch_fr: "wordsearch",
  quickfire_fr: "quickfire",
};
export const slugOf = (game) => SLUG_OF[game] || game;

export const gamePath = (game) => `/${themeOf(game)}/${slugOf(game)}/`;
/* The same fact as a FILE path, for the gates and suites that read a game's
   own files off the repository. They built those paths dynamically —
   `${game}/index.html` — which no search-and-replace can see, so the move left
   a dozen of them reading a directory that no longer existed. Asked for here
   so the next move is one function again. */
export const gameDir = (game) => `${themeOf(game)}/${slugOf(game)}`;
export const permalinkPath = (game, key) => `${gamePath(game)}daily/${key}`;

/* The page a permalink serves is the GAME'S OWN PAGE, fetched from the static
   assets and altered in four ways. Not a copy of it: a second copy of a game's
   shell would be a second thing to keep in step with the game, and this
   project has paid for that shape more than once.
 *
 * base      the page lives at /<game>/ and every asset and link in it is
 *           relative, so without this they would resolve against
 *           /<game>/daily/ and 404. One tag, and the page runs unmoved.
 * title     what a share preview says. A bot posting eleven threads a week
 *           wants them to read "Matchday 12", not eleven identical lines.
 * canonical itself, so the permalink is the address of the puzzle.
 * description the day again, in a sentence. These pages ARE indexed — the
 *           owner's call, made knowing that the board arrives by script so
 *           the HTML a crawler is handed is the same shell every time. The
 *           title and this line are what differ, and they are the least a
 *           page should have of its own before it is offered to a crawler.
 *           The board's content-rich page is still its answers page, which
 *           has always been indexable and is where the search traffic for a
 *           board actually goes. */
export function permalinkHtml(html, { game, key, origin }) {
  const g = PERMA_GAMES[game];
  const title = `${keyLabel(game, key)} · ${g.name}`;
  const url = origin + permalinkPath(game, key);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  /* Plain string edits rather than HTMLRewriter, which exists only in the
     Workers runtime — the suite would have had to test a stand-in for it, and
     a check that exercises a stand-in proves nothing about what ships. These
     run the same in both places, against a head this repo writes and this
     repo's own test reads. A rewrite that stops matching is not silent: the
     suite asserts every one of them landed, on the real page. */
  const head = `<base href="${gamePath(game)}">`;
  const desc = `The ${g.name} board from ${keyLabel(game, key)}, playable in full. ` +
    `One address, one puzzle — this link opens this board and no other.`;
  return html
    .replace(/<head(\s[^>]*)?>/i, (m) => m + head)
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`)
    .replace(/(<link[^>]+rel="canonical"[^>]*href=")[^"]*(")/i, (m, a, b) => a + esc(url) + b)
    .replace(/(<meta[^>]+property="og:url"[^>]*content=")[^"]*(")/i, (m, a, b) => a + esc(url) + b)
    .replace(/(<meta[^>]+property="og:title"[^>]*content=")[^"]*(")/i, (m, a, b) => a + esc(title) + b)
    .replace(/(<meta[^>]+name="twitter:title"[^>]*content=")[^"]*(")/i, (m, a, b) => a + esc(title) + b)
    .replace(/(<meta[^>]+name="description"[^>]*content=")[^"]*(")/i, (m, a, b) => a + esc(desc) + b)
    .replace(/(<meta[^>]+property="og:description"[^>]*content=")[^"]*(")/i, (m, a, b) => a + esc(desc) + b);
}

/* The whole route, for every game. A game's file under functions/<game>/daily/
   is three lines and this is the behaviour, so four games cannot drift into
   four URL schemes. */
export async function permalinkRoute({ request, env, params }, game) {
  const url = new URL(request.url);
  const parts = [].concat(params && params.path ? params.path : []).filter(Boolean);

  /* NO KEY MEANS TODAY, AND TODAY DOES NOT WEAR A NUMBER.
     This bounced to /daily/9 with a 302, which put a board number in front of
     somebody who had asked for "today" — the number belongs to the archive,
     where it is the thing being pointed at. So today's board is served here,
     at the address that was asked for, and the numbered address is named in
     the canonical instead: crawlers consolidate on the permanent one, and a
     bot can read today's number from the canonical or the Link header
     without following anything. */
  const asked = parts.length === 0 ? todayKeyFor(game) : parts[0];
  if (parts.length > 1) return notFound();

  /* THE OLD DATE FORM, KEPT WORKING. Two games were addressed by day until 6
     September 2026 and those links do not stop being links. Sent on with a 301
     to the number that day is now called, so there is still one address per
     board and the old one names it — the same thing the theme move did to a
     hundred paths rather than the thing it refused to do.

     Before validKey, because validKey no longer knows what a date is: to it a
     date is simply a malformed key, and a 404 here would break every link
     posted while the date form was live. A date the family never had — the
     word search's schedule reaches back to 1 January 2026, months before day
     one — resolves to nothing and gets the same refusal everything else does,
     rather than being bent to board 1. */
  if (parts.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(String(parts[0]))) {
    const moved = keyForOldDate(parts[0]);
    if (!moved) return notFound();
    return new Response(null, {
      status: 301,
      headers: { Location: permalinkPath(game, moved), "Cache-Control": "no-store" },
    });
  }

  const key = validKey(game, asked);
  if (!key) return notFound();
  /* One board, one address. A key that is not in its canonical form redirects
     to the one that is, rather than serving the same board twice. Not for
     /daily itself, which is a name for today rather than a key. */
  if (parts.length === 1 && key !== parts[0]) {
    return new Response(null, {
      status: 301,
      headers: { Location: permalinkPath(game, key), "Cache-Control": "no-store" },
    });
  }

  /* A DAY THE GAME DID NOT RUN IS NOT A BOARD, and gets the same identical
     refusal a future key gets — a probe must not be able to tell which of the
     two it hit, which is the rule the answers pages already keep. */
  if (!(await ranOn(env, game, key))) return notFound();

  const shell = await env.ASSETS.fetch(new URL(gamePath(game), url.origin));
  if (!shell.ok) return notFound();
  const html = permalinkHtml(await shell.text(), { game, key, origin: url.origin });
  /* The same no-store the game's own page carries in _headers: the shell
     names its assets with a ?v= build tag, and a stale shell pins a player to
     an old build permanently. */
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      /* The permanent address of what this page is showing, readable from a
         HEAD request. /daily is today and changes at midnight; this says
         which board today turned out to be, so a bot can record the URL that
         will still mean this board next week without parsing any HTML. */
      Link: `<${url.origin}${permalinkPath(game, key)}>; rel="canonical"`,
    },
  });
}

function notFound() {
  /* One identical refusal for a key that is malformed, in the future, or
     simply not a board — the same rule the answers pages keep, so a probe
     cannot tell which of those it hit. */
  return new Response("Not found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
