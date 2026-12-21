/* GET /football/crossword/answers/
 *
 * Every published board, newest first. This page is how the individual
 * answer pages get discovered — it is in the sitemap; they are found from
 * here. Before any board has aged past the window it says so plainly,
 * because an empty page that looks broken is worse than one that explains
 * itself.
 *
 * Poured into the family shell like every other served page: this carried
 * its own copy of the shell's CSS, which is how the answers looked like a
 * different site from the game they belong to.
 */
import { ANSWERS_AFTER_DAYS } from "../../../_lib/daily.js";
import { sitePage, htmlResponse } from "../../../_lib/site-page.js";
import { publishedNumbers } from "../../../_lib/answers-page.js";
import { permalinkPath, keyOfNo } from "../../../_lib/permalink.js";

export async function onRequestGet() {
  const links = [];
  /* The published list is the family's one (answers-page.js); the number in a
     link and on the page is the one a player sees. */
  for (const no of publishedNumbers("crossword").map(keyOfNo)) {
    /* AND THE BOARD ITSELF, not only what was in it. The permalinks had
       one route in from this whole site — a detail page linking the board it
       was about — so a reader who wanted to PLAY a past board had to open
       its answers first. */
    links.push(`<li><a href="/football/crossword/answers/${no}">Board #${no} — clues and answers</a>` +
      ` <a class="meta" href="${permalinkPath("crossword", no)}">Play this board</a></li>`);
  }
  const body = links.length
    ? `<h1>Crossword XI — answers</h1>
<p class="sub">Clues and answers for every board more than ${ANSWERS_AFTER_DAYS} days old.
Newer boards stay sealed so the archive is worth playing.</p>
<ol>${links.join("")}</ol>
<a class="cta" href="/football/crossword/">Play today's board</a>
<a class="cta ghost" href="/football/crossword/archive/">Every board</a>`
    : `<h1>Crossword XI — answers</h1>
<p class="sub">Answers appear here once a board is more than ${ANSWERS_AFTER_DAYS} days old.
No board is that old yet — the first will arrive shortly.</p>
<a class="cta" href="/football/crossword/">Play today's board</a>
<a class="cta ghost" href="/football/crossword/archive/">Every board</a>`;

  /* An hour: long enough to be cheap, short enough that a board crossing
     the seven-day line appears the same morning. */
  return htmlResponse(sitePage({
    title: "Crossword XI answers — every published board",
    description: `Clues and answers for past Crossword XI boards, the daily football crossword. Boards are published ${ANSWERS_AFTER_DAYS} days after they run.`,
    canonical: "https://www.thexigames.com/football/crossword/answers/",
    current: "/football/crossword/answers/",
    body,
  }), { maxAge: 3600 });
}
