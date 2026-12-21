/* functions/admin/[[path]].js — the owner's preview of the days to come.
 *
 *   /admin/                          what needs approving, then every game
 *                                    against the next three weeks
 *   /admin/<theme>/<game>/<day>      that game's own page, playing that day
 *
 * The owner, 3 Oct 2026: play the next days of any game "in its proper form",
 * from an admin area at an address like /admin/football/crossword, every game
 * at once, recording nothing. The page served is the game's real page, the
 * one players get, with the preview layer (shared/xi-preview.js) loaded in
 * front of it; functions/_lib/preview.js is the server half.
 *
 * NOT AN ADMIN, NOT A PAGE. Anyone else gets the site's ordinary 404, the
 * same bytes a mistyped address gets, so the address does not even say that
 * an admin area exists. The flag is the users row, read fresh on every
 * request (isAdmin); nothing the browser sends decides it.
 */
import { isAdmin } from "../_lib/auth.js";
import { LAUNCHED, isListed } from "../_lib/games.js";
import { dailyNumber, utcDay } from "../_lib/daily.js";
import { PERMA_GAMES, THEME_OF, gamePath, ranOn, keyOfNo } from "../_lib/permalink.js";
import { askedDay, purgePreviewRounds, PREVIEW_MAX_DAYS } from "../_lib/preview.js";
import { SHARED_TAG } from "../_lib/site-page.js";
import { canPrint, boardFingerprint } from "../_lib/board-print.js";
import { BACKLOG_DAYS, WARN_BELOW_DAYS, readApprovals, standing, backlogOf, runningShort } from "../_lib/board-approval.js";

const DAY_MS = 86400000;
/* THE LIST AND THE BACKLOG LOOK THE SAME DISTANCE AHEAD, so a day counted as
   needing approval is always a day that can be opened from the grid below it.
   It was a fortnight until 1 Dec 2026; the owner's plan that day (a two-week
   buffer, topped up each Sunday) puts a game up to three weeks ahead. */
export const HUB_DAYS = BACKLOG_DAYS;

/* WHAT THE OWNER HAS SAID ABOUT EACH BOARD, from review_flags (055): whether
   it is marked good -- the latest of "approved" and "unapproved" wins -- and
   how many flags it carries. Rows oldest first. Pure, so the suite tests it. */
export function reviewState(rows) {
  const out = new Map();
  for (const r of rows || []) {
    const k = `${r.game}|${r.day}`;
    const s = out.get(k) || { approved: false, flags: 0 };
    if (r.verdict === "approved") s.approved = true;
    else if (r.verdict === "unapproved") s.approved = false;
    else s.flags++;
    out.set(k, s);
  }
  return out;
}

/* THE SITE'S OWN 404, the one a mistyped address gets: asked of the static
   handler for an address that is no page, and passed on as it came. Until 3
   Oct 2026 this was a plain-text "Not found", which a mistyped address never
   gets, so a probe could tell that /admin/ exists (seen on the live site the
   hour it shipped). The plain one stays as the fallback for a deployment
   with no static handler. */
const NO_SUCH_PAGE = "/__xi-no-such-page__";
async function notFound(env, url) {
  try {
    const miss = await env.ASSETS.fetch(new URL(NO_SUCH_PAGE, url.origin));
    return new Response(miss.body, { status: 404, headers: miss.headers });
  } catch (e) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }
}

const PRIVATE = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, private",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* The game an address names: its theme and directory, matched against where
   each launched game actually lives (gamePath), never assembled. */
export function gameAt(theme, dir) {
  const want = `/${String(theme || "").toLowerCase()}/${String(dir || "").toLowerCase()}/`;
  return Object.keys(LAUNCHED).find((g) => LAUNCHED[g] && PERMA_GAMES[g] && gamePath(g) === want) || null;
}

/* The game's page with the preview layer in front. Plain string edits, like
   permalinkHtml, so the suite runs exactly what ships. */
export function previewHtml(html, { game, day }) {
  const conf = JSON.stringify({ game, day, back: "/admin/" }).replace(/</g, "\\u003c");
  /* THE SHARED LAYER'S TAG, from where it is kept (site-page.js): the preview
     layer is a shared file, so it moves when the others do and a browser never
     runs a stale one. */
  const tag = SHARED_TAG;
  const head = `<base href="${gamePath(game)}">` +
    `<meta name="robots" content="noindex, nofollow">` +
    `<script>window.XI_PREVIEW=${conf};</script>` +
    `<script src="/shared/xi-preview.js${tag ? "?v=" + tag : ""}"></script>`;
  return html.replace(/<head(\s[^>]*)?>/i, (m) => m + head);
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  if (!(await isAdmin(request, env))) return notFound(env, url);
  const parts = [].concat(params && params.path ? params.path : []).filter(Boolean);

  if (parts.length === 0) return hub(env, url);
  if (parts.length !== 3) return notFound(env, url);

  const game = gameAt(parts[0], parts[1]);
  const day = askedDay(parts[2]);
  if (!game || !day) return notFound(env, url);

  const shell = await env.ASSETS.fetch(new URL(gamePath(game), url.origin));
  if (!shell.ok) return notFound(env, url);
  return new Response(previewHtml(await shell.text(), { game, day }), { status: 200, headers: PRIVATE });
}

/* ---- the list ------------------------------------------------------------ */

/* Listed games first: they are the ones the site advertises, so theirs is
   the backlog that matters this week. Then by theme and id, as before. Pure. */
export function hubOrder(games) {
  return [...games].sort((a, b) => (isListed(a) ? 0 : 1) - (isListed(b) ? 0 : 1) ||
    (THEME_OF[a] || "").localeCompare(THEME_OF[b] || "") || a.localeCompare(b));
}

const dayText = (d) => {
  const t = new Date(d + "T12:00:00Z");
  return `${t.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ` +
    `${t.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
};

/* ONE GAME'S LINE OF THE BACKLOG. Pure, so the suite reads it without a
   database. The row is NOT `<tr><th scope="row">`, which is how the grid's
   rows are counted, and the link is not a bare `<a href`, which is how a
   grid cell is found: the backlog names the same boards and must not be
   mistaken for them. */
export function backlogRow({ game, name, listed, backlog, days }) {
  const short = runningShort(listed, backlog);
  const through = backlog.through
    ? `${esc(dayText(backlog.through))} <small>${backlog.ahead} day${backlog.ahead === 1 ? "" : "s"}</small>`
    : `<b>nothing approved</b>`;
  const next = backlog.first
    ? `<a class="nx" href="${esc(`/admin${gamePath(game)}${backlog.first}`)}">${esc(dayText(backlog.first))}</a>`
    : `<span class="dim">\u2014</span>`;
  const cls = ["bl", short ? "short" : "", listed ? "" : "off"].filter(Boolean).join(" ");
  return `<tr class="${cls}" data-game="${esc(game)}" data-ahead="${backlog.ahead}" data-through="${esc(backlog.through || "")}"><th>${esc(name)}` +
    `<small>${listed ? (short ? `under ${WARN_BELOW_DAYS} approved days ahead` : "on the site") : "unlisted"}</small></th>` +
    `<td class="thru">${through}</td>` +
    `<td class="needs">${backlog.needs ? `<b>${backlog.needs}</b> of ${days}` : `<span class="dim">0</span>`}</td>` +
    `<td class="chgd">${backlog.changed ? `<b>${backlog.changed}</b>` : `<span class="dim">0</span>`}</td>` +
    `<td class="gone">${backlog.none ? `<b>${backlog.none}</b>` : `<span class="dim">0</span>`}</td>` +
    `<td class="next">${next}</td></tr>`;
}

async function hub(env, url) {
  /* A preview's scratch rounds live until the owner comes back here. */
  let purged = 0;
  try { purged = await purgePreviewRounds(env); } catch (e) { purged = 0; }

  const now = Date.now();
  const days = [];
  for (let k = 0; k < HUB_DAYS; k++) days.push(utcDay(now + k * DAY_MS));
  const games = hubOrder(Object.keys(LAUNCHED).filter((g) => LAUNCHED[g] && PERMA_GAMES[g]));
  let state = new Map();
  try {
    const { results } = await env.DB.prepare(
      "SELECT game, day, verdict FROM review_flags WHERE day >= ? AND day <= ? ORDER BY created_at, rowid")
      .bind(days[0], days[days.length - 1]).all();
    state = reviewState(results);
  } catch (e) { state = new Map(); }       // 055 not applied: no marks to show
  /* THE APPROVALS, with the board each was given to (057). Absent, the mark
     above is all there is and nothing can be seen to have changed. */
  const approvals = await readApprovals(env, days[0], days[days.length - 1]);

  const rows = [], lines = [];
  for (const g of games) {
    const printed = canPrint(g);
    /* One game's days together: each is its own read, and a list of every
       game over three weeks read one day after another is slow for nothing. */
    const facts = await Promise.all(days.map(async (d) => ({
      /* THE GAME'S OWN ANSWER to "is there a board that day", the one its
         archive and its permalinks ask -- a ring game always has one. */
      has: await ranOn(env, g, keyOfNo(dailyNumber(Date.parse(d + "T12:00:00Z")))),
      print: printed ? await boardFingerprint(env, g, d) : null,
    })));
    const states = [];
    const cells = days.map((d, i) => {
      const st = state.get(`${g}|${d}`) || { approved: false, flags: 0 };
      const where = standing({
        has: facts[i].has, printed, print: facts[i].print,
        table: approvals.table, row: approvals.rows.get(`${g}|${d}`), marked: st.approved,
      });
      states.push(where);
      const href = `/admin${gamePath(g)}${d}`;
      const n = st.flags ? `<small class="n">${st.flags} flag${st.flags === 1 ? "" : "s"}</small>` : "";
      return where === "none"
        ? `<td class="none" title="No board scheduled">none</td>`
        : where === "approved"
          ? `<td class="ok"><a href="${esc(href)}" title="Marked good">\u2713 Good</a>${n}</td>`
          : where === "changed"
            ? `<td class="chg"><a href="${esc(href)}" title="This board has changed since you approved it">Changed</a>${n}</td>`
            : `<td><a href="${esc(href)}">Play</a>${n}</td>`;
    });
    const name = PERMA_GAMES[g].name || g;
    lines.push(backlogRow({ game: g, name, listed: isListed(g), backlog: backlogOf(days, states), days: days.length }));
    rows.push(`<tr><th scope="row">${esc(name)}<small>${esc(gamePath(g))}</small></th>${cells.join("")}</tr>`);
  }
  const head = days.map((d) => {
    const t = new Date(d + "T12:00:00Z");
    return `<th scope="col">${t.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}<br>` +
      `${t.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</th>`;
  }).join("");

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Previews · The XI Games</title>
<style>
:root{color-scheme:light dark;--ink:#182219;--soft:#5A675D;--line:#d9dfd6;--card:#fff;--paper:#F4F5F2;--go:#1d6b35;--warn:#9a3412}
@media (prefers-color-scheme:dark){:root{--ink:#EAF0E8;--soft:#A9B5A9;--line:#2c3a2b;--card:#1B231A;--paper:#121711;--go:#7bd88f;--warn:#fdba74}}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
main{max-width:1200px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:4px 0 2px}p{color:var(--soft);margin:0 0 12px}
.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:var(--card)}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:center;white-space:nowrap}
thead th{position:sticky;top:0;background:var(--card);font-weight:600;color:var(--soft)}
tbody th{text-align:left;position:sticky;left:0;background:var(--card)}
tbody th small{display:block;color:var(--soft);font-weight:400}
td a{display:inline-block;min-width:44px;min-height:32px;line-height:32px;border-radius:8px;color:var(--go);font-weight:600;text-decoration:none;border:1px solid var(--line)}
td.none{color:var(--warn)}
td.ok a{background:var(--go);color:var(--card);border-color:var(--go)}
td.chg a{color:var(--warn);border-color:var(--warn)}
td small.n{display:block;color:var(--warn);font-size:11px}
h2{font-size:16px;margin:18px 0 2px}
.bk th,.bk td{text-align:left;padding:8px 10px}
.bk thead th{position:static}
.bk tbody th{position:static;font-weight:600}
.bk small{color:var(--soft);font-weight:400;margin-left:6px}
.bk tbody th small{display:block;margin-left:0}
.bk b{color:var(--warn)}
.bk .dim{color:var(--soft)}
.bk tr.short th small{color:var(--warn);font-weight:600}
.bk tr.off th,.bk tr.off td,.bk tr.off b{color:var(--soft)}
.bk tr.off b{font-weight:400}
.bk a.nx{display:inline-block;min-height:32px;line-height:32px;padding:0 10px;min-width:0}
</style></head><body><main>
<h1>Previews</h1>
<h2>To approve</h2>
<p>Each game's next ${HUB_DAYS} days. A board you approved and that has since changed needs approving again.
${approvals.table ? "" : `<b class="nomig">Approvals are not being recorded against the board yet (migration 057 is not applied): green is the mark alone, and a changed board cannot be seen.</b>`}</p>
<div class="wrap"><table class="bk"><thead><tr><th scope="col">Game</th><th scope="col">Approved through</th>
<th scope="col">Need approving</th><th scope="col">Changed since approved</th><th scope="col">No board</th><th scope="col">Next to approve</th></tr></thead><tbody>
${lines.join("\n")}
</tbody></table></div>
<h2>Every board</h2>
<p>The next ${HUB_DAYS} days of every game, played as players will get them. Nothing you do in a preview is saved.
Green is a board you have marked good.
${purged ? `Cleared ${purged} scratch row(s) from earlier previews.` : ""}</p>
<div class="wrap"><table><thead><tr><th scope="col">Game</th>${head}</tr></thead><tbody>
${rows.join("\n")}
</tbody></table></div>
<p>Up to ${PREVIEW_MAX_DAYS} days ahead: change the date at the end of any preview's address.</p>
</main></body></html>`;
  return new Response(html, { status: 200, headers: PRIVATE });
}
