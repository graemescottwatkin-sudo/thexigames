/* hilo/journey_test.mjs — one round, played from the landing to full time,
 * through the real page, the real engine and the real endpoint handlers.
 *
 *   npm install -D jsdom --no-save
 *   node hilo/journey_test.mjs        (from the repo root)
 *
 * No stub engine, no reimplemented judging. The page's own markup, its own
 * scripts, and the handlers Cloudflare would invoke; only the network hop is
 * routed straight into them. The suite plays every call RIGHT by reading the
 * truth from the sample bank the handlers also read — the page never sees a
 * value it has not called for, and this proves it as it goes.
 */
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { onRequestGet as dailyGet } from "../../functions/api/hilo/daily.js";
import { onRequestGet as boardGet } from "../../functions/api/hilo/board.js";
import { onRequestPost as callPost } from "../../functions/api/hilo/call.js";
import { onRequestGet as catalogGet } from "../../functions/api/hilo/catalog.js";
import { onRequestGet as archiveGet } from "../../functions/api/hilo/archive.js";
import { dailyDayKey, FIRST_NO } from "../../functions/_lib/daily.js";
import { HL_SAMPLE_BOARDS, HL_SAMPLE_SCHEDULE } from "../../functions/_lib/hl-sample.js";
import { todayKey, readableQuote } from "../../functions/_lib/hl-board.js";

let pass = 0, fail = 0;
const t = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? "  ok  " : "FAIL  "}${n}${d ? "  — " + d : ""}`); };
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/* Today's board, by the same calendar the handler reads. The sample carries
   two days; if today is neither, the suite pins the first by playing it as a
   past day — the handler's own rule — rather than failing on the date. */
const today = todayKey();
/* THE SAMPLE IS DATED FROM THE FAMILY'S FIRST DAY, and boards from before the
   restart of 18 December 2026 are not offered. The handler reads this same
   object, so its two boards are put on the first two days that are. */
{
  const from = Object.keys(HL_SAMPLE_SCHEDULE).sort();
  from.forEach((d, i) => {
    const to = dailyDayKey(FIRST_NO + i), id = HL_SAMPLE_SCHEDULE[d];
    delete HL_SAMPLE_SCHEDULE[d];
    HL_SAMPLE_SCHEDULE[to] = id;
  });
}
const days = Object.keys(HL_SAMPLE_SCHEDULE).sort();
const playDay = HL_SAMPLE_SCHEDULE[today] ? today : days[0];
const board = HL_SAMPLE_BOARDS.find((b) => String(b.id) === HL_SAMPLE_SCHEDULE[playDay]);
if (!board) throw new Error("no sample board for " + playDay);
const truth = (i) => (board.chain[i].value > board.chain[i - 1].value ? "higher" : "lower");
/* THE CALL'S LEVEL. The sample's boards were served before levels existed,
   so this one is given eleven, as every daily from 1 Oct 2026 carries them;
   the handlers read this same object, so the page is served them. */
const LEVELS = ["easy", "medium", "hard", "easy", "medium", "hard", "easy", "medium", "hard", "easy", "medium"];
/* And the size of each call's difference, as a board of counts carries it. */
const GAPS = [15, 3, 0, 22, 7, 1, 40, 9, 12, 5, 2];
board.difficulty = { calls: LEVELS, gaps: GAPS, gapUnit: "yellow cards", gapUnitOne: "yellow card", showGap: true };

const ORIGIN = "http://localhost";
const plays = [];
const ROUTES = {
  "/api/hilo/daily": (req) => dailyGet({ request: req, env: {} }),
  "/api/hilo/board": (req) => boardGet({ request: req, env: {} }),
  "/api/hilo/call": (req) => callPost({ request: req, env: {} }),
  "/api/hilo/catalog": () => catalogGet({ env: {} }),
  "/api/hilo/archive": () => archiveGet({ env: {} }),
  "/api/auth/session": () => new Response(JSON.stringify({ user: null }), { headers: { "Content-Type": "application/json" } }),
  "/api/play": async (req) => {
    let body = null; try { body = await req.json(); } catch (e) { body = { bad: true }; }
    plays.push(body);
    return new Response(JSON.stringify({ ok: true, playNo: plays.length }), { headers: { "Content-Type": "application/json" } });
  },
};
const calls = [];
async function routedFetch(input, init) {
  const url = new URL(String(input), ORIGIN);
  const handler = ROUTES[url.pathname];
  calls.push(url.pathname);
  if (!handler) throw new Error("no route for " + url.pathname);
  return handler(new Request(url.href, init));
}

const dom = new JSDOM(fs.readFileSync("football/hilo/index.html", "utf8"), {
  url: ORIGIN + "/football/hilo/", runScripts: "outside-only", pretendToBeVisual: true,
});
const { window } = dom;
const doc = window.document;
window.fetch = routedFetch;
window.Request = Request; window.Response = Response;
window.scrollTo = () => {};
/* THE FAMILY'S FULL TIME, the real file, and a share sheet that records
   what it was handed: the panel is part of what this page owes a player at
   the whistle, so it is loaded rather than stubbed. */
const sharedTexts = [];
Object.defineProperty(window.navigator, "share", { configurable: true,
  value: (o) => { sharedTexts.push(o && o.text); return Promise.resolve(); } });
for (const f of ["shared/xi-number.js", "shared/xi-plays.js", "shared/xi-fulltime.js", "football/hilo/js/scoring.js", "football/hilo/js/game.js"]) window.eval(fs.readFileSync(f, "utf8"));
const $ = (id) => doc.getElementById(id);
const shown = (id) => !$(id).hidden;

await settle(20);

console.log("=== The landing ===");
t("the page asked the server for today, the clubs and the archive",
  calls.includes("/api/hilo/daily") && calls.includes("/api/hilo/catalog") && calls.includes("/api/hilo/archive"));
t("the build tag is on the page", $("buildTag").textContent === window.HILOXI_BUILD);
t("one H1, and it is the game's name", doc.querySelectorAll("h1").length === 1 && /HiLo XI/.test(doc.querySelector("h1").textContent));
t("clubs and themes is a link to its pages", $("homeThemed").tagName === "A" && $("homeThemed").getAttribute("href") === "/football/hilo/clubs/");
t("the board of the week is a club board", /\S/.test($("homeFeaturedName").textContent) && $("homeFeaturedName").textContent !== "—");

/* Kick off. If today is on the sample calendar the hero is today's board;
   otherwise the same board is opened as a past day through the archive door
   the page already has, which is the free-play path. */
if (playDay === today) {
  $("homeDaily").dispatchEvent(new window.Event("click"));
} else {
  window.__hilo_openDay = true;
  $("homePrevious").dispatchEvent(new window.Event("click"));
  await settle();
  const row = doc.querySelector(`.arch-row[data-day="${playDay}"]`);
  if (!row) throw new Error("the archive did not list " + playDay);
  row.dispatchEvent(new window.Event("click", { bubbles: true }));
  await settle(10);
  $("kickBtn").dispatchEvent(new window.Event("click"));
}
await settle(10);

console.log("\n=== Kick off ===");
t("the ladder is up", shown("screenGame") && !shown("screenStart"));
/* THE BOARD CARRIES THE CATEGORY AND THE LEAD SENTENCE, NOT THE WHOLE
   SUBTITLE. A subtitle is written as two sentences — what the number means,
   then the rule that settles the awkward cases — and the rule is read on the
   cover before the clock starts, not over the top of a running board.

   This check asked for the whole subtitle here, and passed for a week because
   every board it met had a one-sentence subtitle. The first two-sentence board
   to come round turned it red, on a day nothing had changed. A check that only
   holds for some of the data is a check that will go off at a time of the
   data's choosing. */
/* AND THE SAME FAULT AGAIN, FROM THE OTHER SIDE. Splitting on ". " leaves
   the trailing full stop on a subtitle that is ONE sentence — "…under
   whatever name it started with." — and appending another made "with..",
   which appears nowhere on the page. It passed for as long as every board it
   met had two sentences, and went red at 00:06 UTC when the day rolled and a
   one-sentence board came round. Nothing had changed but the date, which is
   precisely what the note above warns about. */
const lead = board.subtitle.split(/\.\s+(?=\S)/)[0].replace(/\.$/, "") + ".";
t("the board names the category and the lead sentence",
  $("cat").textContent.includes(board.category) && $("cat").textContent.includes(lead),
  JSON.stringify($("cat").textContent));
/* AND THE RULE WAS READABLE BEFORE THE CLOCK STARTED, on whichever cover this
   path uses: the kick cover for a board opened from the archive or the clubs,
   and the hero itself for the daily, which calls startRound directly and never
   raises a cover at all. That last case is why this check exists — the rule
   was written to the cover only, so on the board most people play it appeared
   nowhere, and the two comments explaining where it lived contradicted each
   other. Whichever door was used, it must be somewhere and it must not be over
   the top of a running board. */
{
  const rule = board.subtitle === lead ? "" : board.subtitle.slice(lead.length).trim();
  const shownAs = [$("kickFine").textContent, $("startFine") ? $("startFine").textContent : ""];
  t("and the rule that settles the awkward cases was readable before kick off",
    rule === "" ? shownAs.every((s) => s === "") : shownAs.includes(rule),
    JSON.stringify(rule) + " shown as " + JSON.stringify(shownAs));
  t("and it is not written over a board with the clock running",
    rule === "" || !$("cat").textContent.includes(rule));
}
t("the first pair shows the known value on the left and a question mark on the right",
  $("left").querySelector(".val").textContent === String(board.chain[0].value) && $("right").querySelector(".val").textContent === "?");
t("the question names the subject and the reference",
  $("ask").textContent.includes(board.chain[1].name) && $("ask").textContent.includes(String(board.chain[0].value)));
t("the button faces carry the reference", $("higher").textContent.includes("than " + board.chain[0].value));
t("a play was started under this game's name", plays.length === 1 && plays[0].event === "start" && plays[0].game === "hilo" && plays[0].total === 11,
  JSON.stringify(plays[0] || null));
/* WHOLE NUMBERS AS THEY ARE WRITTEN, NOT A SUBSTRING SCAN OF THE PAGE.
   This read doc.body.textContent and asked whether each value appeared in it
   anywhere. textContent runs every element's text together, so the ladder —
   eleven rungs numbered 1 to 11 — reads as "1234567891011", and a board whose
   second value was 78 was reported as leaking it. Nothing had leaked; rung 7
   sat next to rung 8.

   Read node by node it is still the whole page, so a value rendered anywhere
   is still caught; what it no longer does is invent a number out of two that
   happen to be adjacent. The ladder is left out because its text IS the
   numbers 1 to 11 and nothing else — a board whose value is 7 would otherwise
   be reported by the rung.

   THE ANSWER SHEET IS LEFT OUT FOR THE SAME REASON, found 19 Sep 2026 while
   chasing a different false positive on this line. Before a single call it is
   a skeleton of eleven rows reading "1" to "11" and nothing else, exactly like
   the ladder, and it was being scanned - so any board with a value of 2 to 11
   would have been reported as leaking it. Caps and goals do not reach down
   there, which is the only reason this had never fired; a category counting
   titles or trophies would have. Nothing is lost by excluding it, because the
   check below asserts the sheet is that skeleton and nothing more, which is a
   stronger statement than scanning it for digits. */
const numbersOnPage = () => {
  const found = new Set();
  const ladder = $("ladder");
  const sheet = $("sheet");
  const walk = doc.createTreeWalker(doc.body, window.NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (ladder && ladder.contains(n)) continue;
    if (sheet && sheet.contains(n)) continue;
    (String(n.nodeValue).match(/\d+/g) || []).forEach((d) => found.add(d));
  }
  return found;
};
/* A NUMBER CANNOT BE ATTRIBUTED TO A PLAYER, AND A CHAIN MAY REPEAT ONE.
   Board 1016 opens on Tony Adams with 66 caps and reaches Paul Scholes, who
   also has 66. The reference IS meant to be on the page — it is printed on the
   left, in the question and on both buttons — so scanning for the digits and
   blaming the later rung reported a leak on a board that had leaked nothing.
   It went red on 19 Sep 2026 and had been green the day before on board 1015,
   which happens to have no repeat: a suite that passes or fails on which
   board the calendar hands it is not measuring the code.

   So a value equal to the reference is exempt, and that is a REAL loss of
   cover, stated rather than hidden: if Scholes's 66 genuinely leaked, this
   could not see it, because 66 is already on the page legitimately and the two
   are the same two characters.

   A name-beside-a-number scan does not rescue it and was not written. The
   question reads "Paul Scholes — lower or higher than 66?", so the subject's
   name and the leaked digits sit in the same element on a repeat board by
   design — it would fail on 1016 for the same reason this did.

   What covers the exempted case is attribution BY SLOT rather than by digits,
   which a repeat cannot confuse: the right-hand value is a question mark, and
   nothing has settled yet, asserted below. A value can only be read off this
   page from a slot that belongs to a rung, and those slots are empty. */
{
  const onPage = numbersOnPage();
  const reference = String(board.chain[0].value);
  const leaked = board.chain.slice(1)
    .filter((r) => String(r.value) !== reference)
    .filter((r) => onPage.has(String(r.value)));
  t("no value beyond the first is anywhere on the page",
    leaked.length === 0,
    leaked.map((r) => r.name + "=" + r.value).join(", ") || "none of the ten");
  /* The companion the exemption leans on. Digits can be repeated; a slot
     cannot — nothing has been called, so no rung owns a value on screen. */
  const rows = Array.from(doc.querySelectorAll("#sheet li"));
  const bare = rows.length === 11 &&
    rows.every((li, i) => li.textContent.trim() === String(i + 1));
  t("and no rung owns a value on screen yet",
    doc.querySelectorAll(".duel.settled").length === 0 &&
    bare && $("right").querySelector(".val").textContent === "?",
    doc.querySelectorAll(".duel.settled").length + " settled, sheet " +
    JSON.stringify(rows.map((li) => li.textContent.trim()).join("|")) +
    ", right=" + JSON.stringify($("right").querySelector(".val").textContent));
}

console.log("\n=== The call's level ===");
{
  const chip = () => $("live").querySelector(".vs .tier");
  t("the first call's level is on the live pair, under the V", !!chip() && chip().textContent === "Easy" && chip().classList.contains("tier-easy"),
    chip() ? chip().outerHTML : "no label");
  const gap = $("live").querySelector(".vs .gap");
  t("and the size of its difference beside it, never which way", !!gap && gap.textContent === "\u00b1 15 yellow cards",
    gap ? JSON.stringify(gap.textContent) : "no gap");
  const askGap = $("ask").querySelector(".askGap");
  t("and in the question line too, for the narrow screen where the V column is hidden",
    !!askGap && askGap.textContent.includes("\u00b1 15 yellow cards"), askGap ? JSON.stringify(askGap.textContent) : "none");
}

console.log("\n=== The calls ===");
/* Ten right calls, then one timed out: the engine's clock cannot be waited on
   in a suite, so the time-out is reached by its hook. */
for (let i = 1; i <= 10; i++) {
  $(truth(i)).dispatchEvent(new window.Event("click"));
  await settle(10);
}
{
  const settledChips = [...doc.querySelectorAll(".duel.settled .vs .tier")].map((c) => c.textContent);
  t("each settled row keeps its own call's level", settledChips.length === 10 &&
    settledChips.every((c, i) => c.toLowerCase() === LEVELS[i]), settledChips.join(","));
  const settledGaps = [...doc.querySelectorAll(".duel.settled .vs .gap")].map((g) => g.textContent);
  t("each settled row keeps its own call's gap", settledGaps.length === 10 &&
    settledGaps.every((g, i) => g === "\u00b1 " + GAPS[i] + (GAPS[i] === 1 ? " yellow card" : " yellow cards")), settledGaps.slice(0, 3).join(" | "));
  t("  a gap of one in the singular, \u00b1 1 yellow card", settledGaps[5] === "\u00b1 1 yellow card", JSON.stringify(settledGaps[5]));
  t("and the live pair shows the eleventh call's", ($("live").querySelector(".vs .tier") || {}).textContent === "Medium",
    ($("live").querySelector(".vs .tier") || {}).textContent);
}
t("ten right calls have settled into ten stamped rows",
  doc.querySelectorAll(".duel.settled.ok").length === 10 && doc.querySelectorAll(".duel.settled.bad").length === 0);
t("each settled row shows both values", (() => {
  const rows = doc.querySelectorAll(".duel.settled");
  return rows[0].querySelectorAll(".val")[1].textContent === String(board.chain[1].value) &&
    rows[9].querySelectorAll(".val")[1].textContent === String(board.chain[10].value);
})());
/* THE QUOTE IS SHOWN WHEN THERE IS ONE TO SHOW. This asserted the settled row
   carried a slice of board.chain[1].source.quote, which held only because the
   sample board it picked happened to cite prose. HiLo was re-imported for the
   reset of 18 September 2026 and the new board cites the league's JSON feed;
   readableQuote strips a slice of JSON on purpose, the server never sends it,
   and the row correctly shows the labelled link instead — so the check failed
   for the suppression rule working. A fixture's incidental content was again
   standing in for a rule.
   What the row owes is a source line, carrying the quote when the board's own
   quote survives readableQuote and the publisher's link when it does not.
   Both branches are asserted rather than the check being loosened to "a .src
   exists", which an empty span would satisfy. */
const srcEl = doc.querySelector("#sheet li.ok .src");
const readable = readableQuote(board.chain[1].source && board.chain[1].source.quote);
t("the answers list fills as calls settle, with the source quote",
  doc.querySelectorAll("#sheet li.ok").length === 10 && !!srcEl &&
  (readable
    ? srcEl.textContent.includes(readable.slice(0, 12))
    : srcEl.textContent.includes(board.chain[1].source.publisher)),
  readable ? "quote shown" : "quote suppressed as JSON; publisher link shown");
t("the live pair has moved on to the eleventh call", $("right").querySelector(".who").textContent === board.chain[11].name);
t("the ladder shows ten filled and the eleventh current",
  doc.querySelectorAll("#ladder i.ok").length === 10 && doc.querySelectorAll("#ladder i.cur").length === 1);
t("no substitution spent", doc.querySelectorAll("#subs i.spent").length === 0);
t("ten right have banked ten each, plus the runs",
  Number($("banked").textContent) === 100 + window.HL_SCORING.runBonus(Array(10).fill(true)));

window.__hilo.timeOut();
await settle(10);
t("a timed-out call is a wrong call: a stamp, a substitution, the value revealed, and it waits for Next",
  doc.querySelectorAll(".duel.settled.bad").length === 1 && doc.querySelectorAll("#subs i.spent").length === 1 &&
  doc.querySelector(".duel.settled.bad").textContent.includes(String(board.chain[11].value)) &&
  doc.querySelector(".duel.settled.bad .stamp").textContent.includes("out of time"));
/* The eleventh was the last call, so full time follows without a Next. */

console.log("\n=== Full time ===");
t("the round ends on the eleventh call", shown("screenResults"));
/* AND THE BOARD IS STILL THERE. These screens were exclusive, so the eleventh
   call hid the ladder, the settled rows and the eleven with their source
   quotes — the whole record of what was just played — and left a score card.
   The crossword never did it, and Scrambled was brought off it first. */
t("and the ladder and the answers are still on screen, not replaced",
  shown("screenGame") && doc.querySelectorAll("#ladder i").length === 11 &&
  doc.querySelectorAll("#sheet li").length === 11,
  doc.querySelectorAll("#sheet li").length + " on the sheet");
t("marked finished, so the call buttons and the live pair go",
  $("screenGame").classList.contains("finished"), $("screenGame").className);
/* The settled calls stay readable: eleven of them, each with its verdict. */
t("and every settled call is still shown",
  doc.querySelectorAll("#rows .duel.settled").length === 11,
  doc.querySelectorAll("#rows .duel.settled").length + " settled rows");
const S = window.HL_SCORING;
const expected = S.score([...Array(10).fill(true), false], [...Array(10).fill(10), 0]);
/* THE FAMILY'S FULL TIME (shared/xi-fulltime.js): the four blocks in the
   approved order, the score out of 114, a box per call. */
const ftp = $("ftPanel");
t("Full Time is the family's panel, its blocks in order",
  !!ftp && [...ftp.children].map((e) => e.className.split(" ")[0]).join(",") === "xft-card,xft-keep,xft-act,xft-next",
  ftp ? [...ftp.children].map((e) => e.className).join(" | ") : "no #ftPanel");
const scoreShown = ftp && ftp.querySelector(".xft-score b");
t("the score is ten right at full value plus the run bonus, out of 114",
  !!scoreShown && Number(scoreShown.textContent) === expected && expected === 100 + 4 &&
  /\/ 114/.test(ftp.querySelector(".xft-score").textContent), scoreShown ? scoreShown.textContent : "no score");
t("a box per call: ten green, one red",
  ftp.querySelectorAll(".xft-boxes .xft-b.g").length === 10 && ftp.querySelectorAll(".xft-boxes .xft-b.r").length === 1);
t("one wrong is still a win", /\bWin\b/.test((ftp.querySelector(".xft-stats") || {}).textContent || ""),
  (ftp.querySelector(".xft-stats") || {}).textContent);
ftp.querySelector(".xft-act .xft-primary").click();
const share = sharedTexts[0] || "";
t("the share is the score and eleven outcome squares — ten green, one red — and the board's address",
  (share.match(/🟩/g) || []).length === 10 && (share.match(/🟥/g) || []).length === 1 &&
  share.includes(expected + "/114") && /https?:\/\//.test(share), JSON.stringify(share));
t("the share names no value from the board", board.chain.every((r) => !share.includes(String(r.value))));
t("the play ended as finished, with ten right and the wrong count in detail",
  plays.some((p) => p.event === "end" && p.completed === true && p.solved === 10 && p.detail && p.detail.wrong === 1));
if (playDay === today) {
  const rec = JSON.parse(window.localStorage.getItem("xihl.results") || "[]");
  t("a durable result row is written under this game's prefix — day, board, score, result",
    rec.length === 1 && rec[0].day === today && rec[0].boardId === String(board.id) && rec[0].score === expected && rec[0].result === "W" && rec[0].game === "hilo");
} else {
  t("a past day played as free play banks no row", (window.localStorage.getItem("xihl.results") || "[]") === "[]");
}
/* ---- a subtitle leads with the answer, not the small print ------------- */
/* "The year he first took charge, caretaker spells included. A man with more
   than one spell is dated by his first." is 111 characters and the first half
   is the only part most people need before pressing Kick off. The rule that
   settles the awkward cases still decides real boards, so it is kept and said
   quietly rather than shortened away. */
{
  const parts = window.__hilo.subtitleParts;
  const two = parts("The year he first took charge, caretaker spells included. A man with more than one spell is dated by his first.");
  t("a two-sentence subtitle leads with what the number means",
    two.lead === "The year he first took charge, caretaker spells included.", two.lead);
  t("and keeps the rule that settles the awkward cases",
    two.note === "A man with more than one spell is dated by his first.", two.note);
  const one = parts("The year the club was founded, under whatever name it started with.");
  t("a one-sentence subtitle is left whole, with nothing under it",
    one.lead === "The year the club was founded, under whatever name it started with." && one.note === "");
  /* A question mark is not a full stop: "Older or younger? The value is the
     year he was born" is one thought and splitting it would strand the half
     that answers the question. */
  const q = parts("Older or younger? The value is the year he was born, and the reveal shows his age today.");
  t("a question inside a subtitle does not split it", q.note === "", q.note);
}

t("no other game's keys were written", Object.keys(window.localStorage).every((k) => k.indexOf("xihl.") === 0 || k.indexOf("xi.") === 0));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
