/* chrome_test.mjs — the furniture every game wears.
 *
 * The chrome exists because two games grew two chromes: a green bar with game
 * navigation and no way home, and a paper bar with family navigation and no
 * game navigation. Worse, the crossword's in-game view used a THIRD header
 * with no navigation at all, so opening a board stranded you on it.
 *
 * What this suite is for: the properties that make it one chrome rather than
 * two that currently look alike. Every one of them is a thing that drifted
 * apart before — the palette, the game's name, the build tag, the list of
 * games in a footer.
 *
 *   node crossword/chrome_test.mjs        (from the repo root)
 */
import { gameDir, themeHubFile, themeHubPath } from "../../functions/_lib/permalink.js";
import { GAMES, BUILT, LABELS } from "../../functions/_lib/games.js";
import fs from "node:fs";
import { JSDOM } from "jsdom";

let pass = 0, fail = 0;
function t(name, ok, note) {
  if (ok) { pass++; console.log(`  ok  ${name}${note ? "  — " + note : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${note ? "  — " + note : ""}`); }
}

const chromeJs = fs.readFileSync("shared/xi-chrome.js", "utf8");
const themeJs = fs.readFileSync("shared/xi-theme.js", "utf8");
const numberJs = fs.readFileSync("shared/xi-number.js", "utf8");
const chromeCss = fs.readFileSync("shared/xi-chrome.css", "utf8");
const tokens = fs.readFileSync("shared/xi-tokens.css", "utf8");

/* Render a page the way a browser does: the shared script, then look at what
   it built. Reading the HTML alone would only prove a placeholder exists. */
function render(path, url, userAgent, chromeSrc = chromeJs) {
  const dom = new JSDOM(fs.readFileSync(path, "utf8"),
    { runScripts: "outside-only", url });
  /* WHICH APP, when a check is about one: the user agent the app sends. */
  if (userAgent) Object.defineProperty(dom.window.navigator, "userAgent", { value: userAgent, configurable: true });
  dom.window.eval(themeJs);
  dom.window.eval(numberJs);
  dom.window.eval(chromeSrc);
  dom.window.XIChrome.init();
  const doc = dom.window.document;
  /* The DECLARED squad, carried on the document alongside the markup it just
     built — so a check can ask the list itself rather than re-deriving it from
     its own output, which would only prove the renderer is self-consistent. */
  doc.chrome = dom.window.XIChrome;
  return doc;
}

const cw = render("football/crossword/index.html", "https://www.thexigames.com/football/crossword/");
const ws = render("football/wordsearch/index.html", "https://www.thexigames.com/football/wordsearch/");
/* THE WHOLE SITE WEARS IT, not the games alone. The hub had its own
   masthead and footer and the two static pages their own, so the front door
   and a policy page read as different sites from the games they belong to. */
const sc = render("football/scrambled/index.html", "https://www.thexigames.com/football/scrambled/");
/* The football hub at its own address: since 29 Sep 2026 the site root is the
   theme picker, and the hub is /football/. */
const hub = render(themeHubFile("football"), "https://www.thexigames.com/football/");
const priv = render("football/crossword/privacy.html", "https://www.thexigames.com/football/crossword/privacy.html");
const htp = render("football/crossword/how-to-play.html", "https://www.thexigames.com/football/crossword/how-to-play.html");
const frc = render("friends/crossword/index.html", "https://www.thexigames.com/friends/crossword/");
const frh = render("friends/index.html", "https://www.thexigames.com/friends/");

console.log("Every page wears the same bar");
for (const [name, doc, home] of [["crossword", cw, "/football/"], ["wordsearch", ws, "/football/"], ["scrambled", sc, "/football/"],
                           ["the hub", hub, "/football/"], ["privacy", priv, "/football/"], ["how to play", htp, "/football/"],
                           ["the Friends crossword", frc, "/friends/"], ["the Friends hub", frh, "/friends/"]]) {
  t(`${name}: the bar has a burger`, !!doc.querySelector(".xic-bar .xic-burger"));
  /* The wordmark goes home from EVERY view, including mid-board. This is the
     actual fix for being stranded on a puzzle. "THE XI GAMES - FOOTBALL", BOTH
     CLICKABLE (the owner, 29 Sep 2026): the wordmark goes to the site root,
     which is the theme picker, and the theme beside it to that theme's hub. */
  const homes = [...doc.querySelectorAll(".xic-bar .xic-home, .xic-drawer .xic-home")].map((a) => a.getAttribute("href"));
  t(`${name}: the wordmark goes to the site root, in the bar and the drawer`,
    homes.length >= 2 && homes.every((h) => h === "/"), homes.join(" "));
  const th = doc.querySelector(".xic-bar .xic-theme");
  const want = home === "/friends/" ? "Friends" : "Football";
  t(`${name}: and beside it "${want}", going to ${home}`,
    !!th && th.textContent === want && th.getAttribute("href") === home &&
      th.previousElementSibling && th.previousElementSibling.classList.contains("xic-sep") &&
      th.previousElementSibling.previousElementSibling.previousElementSibling === doc.querySelector(".xic-bar .xic-home") &&
      [...doc.querySelectorAll(".xic-bar")].every((b) => b.querySelectorAll(".xic-theme").length === 1),
    th ? th.textContent + " -> " + th.getAttribute("href") : "no theme link");
  /* IN BETA, AND SAYING SO (the owner, 22 Dec 2026): one tag in every bar,
     straight after the site's own name. */
  const bars = [...doc.querySelectorAll(".xic-bar")];
  t(`${name}: every bar says Beta, once, beside the site's name`, bars.length > 0 && bars.every((b) => {
    const tags = b.querySelectorAll(".xic-beta");
    return tags.length === 1 && tags[0].textContent === "Beta" && tags[0].previousElementSibling === b.querySelector(".xic-home");
  }), bars.length + " bar(s)");
  t(`${name}: the drawer is built`, !!doc.querySelector(".xic-drawer"));
  t(`${name}: the footer is built`, !!doc.querySelector(".xic-foot .xic-foot-in"));
}
/* The crossword has two views — a landing page and a board — and the board's
   header used to have no navigation whatsoever. Both must carry a bar. */
t("the crossword carries a bar in BOTH its views, so a board is never a dead end",
  fs.readFileSync("football/crossword/index.html", "utf8").split('class="xic-bar"').length - 1 === 2);

/* THE PICKER'S OWN WORDMARK STAYS ON THE PICKER: the root's first segment is
   empty, which themeHere() reads as football, so without its own rule the
   wordmark on the theme picker sent a reader into football. */
{
  const at = render(themeHubFile("football"), "https://www.thexigames.com/");
  const hs = [...at.querySelectorAll(".xic-bar .xic-home, .xic-drawer .xic-home")].map((a) => a.getAttribute("href"));
  t("on the site root, the theme picker, the wordmark goes to the root", hs.length >= 2 && hs.every((h) => h === "/"), hs.join(" "));
  t("and names no theme beside it, since the picker is in none",
    !at.querySelector(".xic-bar .xic-theme") && !at.querySelector(".xic-bar .xic-sep"));
}
/* THE PICKER'S FOOTER LISTS EVERY THEME'S GAMES (the owner, 29 Sep 2026:
   "Yes, both games for now"): a column per theme, headed with its name, and
   every other page still lists its own theme's alone. */
{
  /* A COLUMN FOR EACH THEME THAT OFFERS A GAME, AND NONE FOR ONE THAT DOES NOT.
     This pinned "a Football column and a Friends column" until 26 Nov 2026,
     when every Friends game was unlisted (the owner: "0 friends for now") and
     a Friends heading over no games would have been the footer announcing a
     theme the site no longer advertises. So the squad is asked, and BOTH
     states are made rather than whichever the tree holds: the shipped script
     with one Friends slot named, and with none. */
  const friendsBlock = (src) => {
    const from = src.indexOf("friends: [", src.indexOf("var SQUADS"));
    let to = from, depth = 0;
    for (let i = src.indexOf("[", from); i < src.length; i++) {
      if (src[i] === "[") depth++;
      if (src[i] === "]" && --depth === 0) { to = i; break; }
    }
    return [from, to];
  };
  const withFriends = (named) => {
    const [from, to] = friendsBlock(chromeJs);
    let block = chromeJs.slice(from, to).replace(/\{\s*n:\s*(\d+)\s*,[^}]*\}/g, '{ n: $1, status: "Back soon" }');
    if (named) block = block.replace('{ n: 1, status: "Back soon" }', '{ n: 1, name: "Crossword XI: Friends", href: "/friends/crossword/" }');
    return chromeJs.slice(0, from) + block + chromeJs.slice(to);
  };
  const footer = (src) => {
    const d = render(themeHubFile("football"), "https://www.thexigames.com/", undefined, src);
    const heads = [...d.querySelectorAll(".xic-foot-in h2")].map((h) => h.textContent);
    const col = (name) => [...d.querySelectorAll(".xic-foot-in > div")].find((x) => x.querySelector("h2") && x.querySelector("h2").textContent === name);
    return { d, heads, col };
  };
  const offered = (d, theme) => (d.chrome.squads[theme] || []).filter((g) => g.name && g.href);
  const one = footer(withFriends(true)), none = footer(withFriends(false));
  t("PRECONDITION: the two made squads differ only in a named Friends game",
    offered(one.d, "friends").length === 1 && offered(none.d, "friends").length === 0 &&
      offered(one.d, "football").length === offered(none.d, "football").length && offered(one.d, "football").length >= 1);
  t("on the picker, with a Friends game offered, the footer has a Football and a Friends column, each with its games",
    one.heads.includes("Football") && one.heads.includes("Friends") && !one.heads.includes("The XI Games") &&
      !!one.col("Friends") && one.col("Friends").querySelectorAll("a[href='/friends/crossword/']").length === 1 &&
      offered(one.d, "football").every((g) => one.col("Football").querySelector(`a[href='${g.href}']`)), one.heads.join(", "));
  t("and with no Friends game offered there is no Friends column, and no Friends address in the footer",
    none.heads.includes("Football") && !none.heads.includes("Friends") &&
      ![...none.d.querySelectorAll(".xic-foot a")].some((a) => (a.getAttribute("href") || "").startsWith("/friends/")), none.heads.join(", "));
  const at = footer(chromeJs);
  t("as shipped, each theme has a column exactly when its squad offers a game",
    ["football", "friends"].every((th) => at.heads.includes(th === "football" ? "Football" : "Friends") === (offered(at.d, th).length > 0)),
    at.heads.join(", "));
  const game = render("football/crossword/index.html", "https://www.thexigames.com/football/crossword/");
  const gh = [...game.querySelectorAll(".xic-foot-in h2")].map((h) => h.textContent);
  t("and a game page's footer still lists its own theme's games alone",
    gh.includes("The XI Games") && !gh.includes("Friends") &&
      ![...game.querySelectorAll(".xic-foot-in a")].some((a) => (a.getAttribute("href") || "").startsWith("/friends/")), gh.join(", "));
}

/* THE TWO APPS (the owner, 28 Sep 2026: "football app links to
   thexigames.com/football / universal links to Thexigames.com"). In the
   all-in-one Quizzes app the wordmark goes to the site root; in the football
   app to the football hub; and the Football app's "Get XI Quizzes" is not drawn
   until its store addresses exist. */
console.log("\nThe apps");
{
  const homes = (d) => [...d.querySelectorAll(".xic-bar .xic-home, .xic-drawer .xic-home")].map((a) => a.getAttribute("href"));
  const qz = render("friends/crossword/index.html", "https://www.thexigames.com/friends/crossword/",
    "Mozilla/5.0 (iPhone) XIGamesApp/0.2.0 XIApp/quizzes");
  t("in the Quizzes app the wordmark goes to the site root, even on a Friends page",
    homes(qz).length >= 2 && homes(qz).every((h) => h === "/"), homes(qz).join(" "));
  t("with Friends beside it, going to the Friends hub",
    !!qz.querySelector(".xic-bar .xic-theme") && qz.querySelector(".xic-bar .xic-theme").getAttribute("href") === "/friends/");
  const fb = render("football/crossword/index.html", "https://www.thexigames.com/football/crossword/",
    "Mozilla/5.0 (iPhone) XIGamesApp/0.2.0 XIApp/football");
  t("in the Football app it goes to the football hub", homes(fb).length >= 2 && homes(fb).every((h) => h === "/football/"), homes(fb).join(" "));
  /* Football's alone: the root would show it Friends, so there is no picker to
     go back to and no theme to name. */
  t("and names no theme beside it: that app is football's alone", !fb.querySelector(".xic-bar .xic-theme"));
  t("and the Get XI Quizzes button is not drawn while its store pages do not exist",
    !fb.querySelector(".xic-quizzes"));
  const old = render("football/crossword/index.html", "https://www.thexigames.com/football/crossword/",
    "Mozilla/5.0 (iPhone) XIGamesApp/0.1.9");
  t("an app build from before the XIApp token is the football app",
    old.chrome.app() === "football" && fb.chrome.app() === "football" && qz.chrome.app() === "quizzes", old.chrome.app());
  t("and the football app is offered no store page until one exists", fb.chrome.quizzesOffer() === null);
  const web = render("football/crossword/index.html", "https://www.thexigames.com/football/crossword/");
  /* NO BETA IN AN APP: Apple refuses one that calls itself a beta (App Review
     Guideline 2.2), and the apps show these pages. The word in the bar and the
     front page's line both, asked of the bar and of the root as served. */
  t("no app says Beta in its bar", [qz, fb, old].every((d) => d.querySelectorAll(".xic-bar .xic-home").length > 0 && !d.querySelector(".xic-beta")));
  const { onRequest: frontDoor } = await import("../../functions/index.js");
  const front = async (ua) => (await frontDoor({ env: {}, request: new Request("https://www.thexigames.com/",
    { headers: { "User-Agent": ua } }) }));
  const onWeb = await front("Mozilla/5.0 (iPhone)"), webHtml = await onWeb.text();
  const line = new JSDOM(webHtml).window.document.querySelector(".pk-hero .pk-beta");
  t("the front page says it is in beta and that the games work", !!line && /in beta/.test(line.textContent) && /games work/.test(line.textContent),
    line ? line.textContent.replace(/\s+/g, " ").trim() : "no line");
  const tell = line && line.querySelector("a");
  const community = [...hub.querySelectorAll(".xic-foot a")].find((a) => /reddit/.test(a.href));
  t("and its problem link is the community the footer carries, opened beside the page", !!tell && !!community &&
    tell.getAttribute("href") === community.getAttribute("href") && tell.target === "_blank" && tell.rel === "noopener",
    tell ? tell.getAttribute("href") : "no link");
  for (const [what, ua] of [["Quizzes app", "Mozilla/5.0 XIGamesApp/0.2.0 XIApp/quizzes"], ["older app", "Mozilla/5.0 XIGamesApp/0.1.9"]]) {
    const html = await (await front(ua)).text();
    t(`the ${what}'s front page is the same page without the line`, /class="pk-hero"/.test(html) && !/beta/i.test(html.replace(/<style>[\s\S]*?<\/style>/g, "")));
  }
  t("and a cache is told the two differ", /user-agent/i.test(onWeb.headers.get("Vary") || ""), onWeb.headers.get("Vary"));
  t("and on the web: no app, no button, the site root, and the theme beside it",
    web.chrome.app() === null && !web.querySelector(".xic-quizzes") && homes(web).every((h) => h === "/") &&
      !!web.querySelector(".xic-bar .xic-theme") && web.querySelector(".xic-bar .xic-theme").getAttribute("href") === "/football/");
}

console.log("\nThe squad is declared once");
t("neither game's HTML lists the games itself", (() => {
  const raw = fs.readFileSync("football/crossword/index.html", "utf8") +
              fs.readFileSync("football/wordsearch/index.html", "utf8");
  /* A hand-written list of the family in markup is the thing this replaces:
     the crossword's old footer had one, and it linked to a subdomain that had
     been migrated away from and named two unreleased games. */
  return !/Wordsearch XI<\/(span|a)>/.test(raw);
})());
t("both games get the same eleven slots from it",
  cw.querySelectorAll(".xic-squad .xic-slot").length === 11 &&
  ws.querySelectorAll(".xic-squad .xic-slot").length === 11);
t("and the same released games, in the same order", (() => {
  const named = (d) => [...d.querySelectorAll("a.xic-slot span:last-child")]
    .map((e) => e.textContent).join("|");
  /* THE SQUAD'S OWN NAMED GAMES, in its order. This looked for the first two
     by name, and the second left the line-up on 26 Nov 2026. */
  const declared = cw.chrome.squads.football.filter((g) => g.name && g.href).map((g) => g.name).join("|");
  /* The same selector also reaches the footer's page links, which follow the
     squad: so the squad is what the list must BEGIN with, whole. */
  return declared.length > 0 && named(cw) === named(ws) && (named(cw) + "|").indexOf(declared + "|") === 0;
})());

console.log("\nAn unreleased game is never named");
/* The standing rule, and live_check enforces it on the hub only — which is how
   the crossword's landing footer named QuickFire XI and Scrambled XI, and
   privacy.html named five, on live indexed pages. */
/* THIS LIST WENT STALE THE DAY IT WAS WRITTEN, and it took until 6 September
   2026 to notice: Grid XI got a page, a bank and two endpoints without ever
   being added, so the guard that stops an unreleased game being named was not
   watching the newest one. A hardcoded roster of things to refuse is the same
   fault as a hardcoded roster of things to run, which the suite walk already
   had to be rescued from.

   So the BUILT games are derived — functions/_lib/games.js knows which games
   exist and functions/_lib/games.js knows which have launched, and everything
   in the first list and not the second is a game that must not be named. The
   drawing-board names stay written down because there is nowhere to derive
   them from: they are not code, they are ideas. */
const BUILT_NOT_RELEASED = BUILT.filter((g) => GAMES.indexOf(g) === -1)
  .map((g) => LABELS[g] || g);
const UNRELEASED = [...BUILT_NOT_RELEASED,
                    "Missing XI", "Transfer XI",
                    "Player Chain", "Link XI", "Odd One Out"];
for (const [label, file] of [
  ["the crossword page", "football/crossword/index.html"],
  /* THE SECOND THEME, from 21 September 2026. This list was football-only, so
     nothing here could see /friends/ at all: the rule that an unreleased game is
     named nowhere in served markup was simply not enforced on that page. A list
     of paths cannot notice a directory nobody added to it — the same shape as
     the roster walk that silently narrowed to tools/ after the theme move. */
  ["the Friends crossword page", "friends/crossword/index.html"],
  ["the word search page", "football/wordsearch/index.html"],
  ["how-to-play", "football/crossword/how-to-play.html"],
  ["privacy", "football/crossword/privacy.html"],
  ["the football hub", themeHubFile("football")],
]) {
  if (!fs.existsSync(file)) continue;
  /* Comments are not markup: an explanation of why a name was removed must be
     allowed to mention it, or the record of the fix cannot be kept next to it. */
  /* Case-insensitively, and with href and src values removed: "quickfire xi"
     in lower case used to walk past a check called "names none", and the
     route in to a game in testing is a path, not a name. */
  const markup = fs.readFileSync(file, "utf8")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\b(?:href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  const found = UNRELEASED.filter((n) => new RegExp(n, "i").test(markup));
  t(`${label} names none`, found.length === 0, found.join(", "));
}
/* The count is derived from the squad rather than written down: hard-coding 9
   means this assertion has to be edited every time a game ships, and an
   assertion nobody remembers to edit is the next frozen constant. */
/* Scoped to the squad list. Unscoped, this also counts the drawer footer’s
   How to play / Answers / Privacy links, which are .xic-slot too.

   RELEASED IS NAMED, not merely linked. A game in testing is a link as well
   now, so counting [href] counted it as released and left the arithmetic one
   short — which is this check doing its job on the day the third state
   arrived. Released slots are the ones that are not .soon. */
const releasedSlots = cw.querySelectorAll(".xic-squad .xic-slot[href]:not(.soon)").length;
t("the drawer shows unbuilt slots as a number and a status, never a name",
  [...cw.querySelectorAll(".xic-slot.soon")].every((e) =>
    e.querySelector(".xic-shirt") && e.querySelector(".xic-status")) &&
  cw.querySelectorAll(".xic-slot.soon").length === 11 - releasedSlots,
  `${releasedSlots} released, ${cw.querySelectorAll(".xic-slot.soon").length} unbuilt`);

console.log("\nA game in testing is reachable, and still not named");
/* The third state. Built and playable but not launched: the owner asked for
   those to be reachable from the front door, under "the rest of the XI". What
   they get is a way in — the drawer slot opens, and the hub's dashed card
   opens — while the name stays off every served page, which is the standing
   rule and the checks above still hold it. */
const testingSlots = [...cw.querySelectorAll(".xic-squad .xic-slot.soon[href]")];
/* HOW MANY THERE ARE IS NOT WRITTEN DOWN. This asked for exactly one, because
   for a while there was exactly one — and it went red the day a second game
   went into testing, for a change it was never about. The squad list is the one
   place that says which games are in testing, so it is asked. */
const testingInSquad = cw.chrome.squad.filter((g) => g.href && !g.name);
/* AND ZERO IS A LEGITIMATE ANSWER, which it was not until 16 September 2026.
   These three assertions each required the population to be NON-EMPTY —
   `testingSlots.length > 0`, and a `!cards.length` below — which was true for as
   long as some game happened to be in testing. Ballpark XI was the last one, and
   the day it launched all three went red for a change they were never about:
   the second time this block has done that, and its own comment above records
   the first.
   The property they are actually for is the CORRESPONDENCE — the squad is the
   one place that says which games are in testing, and every one of those must
   have a way in that is unnamed and nofollow. With none in testing that is
   vacuously satisfied and correctly so. Nothing is weakened: if the squad says
   one and the page shows none, the correspondence fails on its own without a
   minimum to help it. */
t("every game the squad has in testing has a slot that opens",
  testingSlots.length === testingInSquad.length,
  `${testingSlots.length} slots, ${testingInSquad.length} in the squad`);
t("and each says only its number and its status, never a name", testingSlots.every((e) => {
  const status = e.querySelector(".xic-status");
  return !!e.querySelector(".xic-shirt") && !!status && /testing/i.test(status.textContent) &&
    /* The whole of its text is the shirt and the status: nothing else has
       crept in, which is the property "never a name" actually needs.
       THE NUMBER IS READ, NOT WRITTEN DOWN. This compared against a literal
       `5` and went red the day Vowels XI launched and took the fifth shirt,
       pushing the game in testing to six — a check that failed for a change
       it was never about. The shirt number lives in the squad list and
       nowhere else, and that includes here. */
    e.textContent.replace(/\s+/g, " ").trim() ===
      `${e.querySelector(".xic-shirt").textContent.trim()}${status.textContent}`;
}));
t("every route in is marked nofollow, so none is an announcement",
  testingSlots.every((e) => e.getAttribute("rel") === "nofollow"));
/* The footer lists games by NAME. A slot with a href and no name put an
   empty link into the footer of every page on the site. */
t("the footer names released games only, with no empty link", (() => {
  const links = [...cw.querySelectorAll(".xic-foot-in a")];
  const testingHrefs = new Set(testingInSquad.map((g) => g.href));
  return links.length > 0 && links.every((a) => a.textContent.trim().length > 0) &&
    !links.some((a) => testingHrefs.has(a.getAttribute("href")));
})());
/* THE NUMBER IS DERIVED, BECAUSE AN UNLAUNCHED GAME DOES NOT HOLD ONE.
   A shirt is taken when a game LAUNCHES, first come first served; a game in
   testing is in the queue and moves down the moment something ships past it.
   So this asked for "Number five" and was writing the opposite of the rule
   down: it read as the game in testing owning shirt five, and it would have
   gone red the day a fifth game launched — for a reason that has nothing to
   do with what it guards.

   What it is actually for is that the game in testing is reachable from the
   hub, under the rest of the XI rather than Out now, unnamed and nofollow.
   The number it happens to sit on is the first shirt no launched game wears,
   which the squad already states — so it is read from there. */
t("the hub carries every one of those routes in, under the rest of the XI", (() => {
  const cards = [...hub.querySelectorAll(".soon-grid a.soon-card")];
  const strip = hub.querySelector(".xi-strip");
  /* NO EARLY RETURN ON AN EMPTY LIST. The first version of this said
     `if (!cards.length) return true;` — which is the right verdict about the
     cards and skipped the live-shirt count below it, a check that has nothing
     to do with games in testing. cards.every() is already vacuously true on an
     empty array, so the honest shape is to let it be and keep going. */
  if (cards.length !== testingInSquad.length) return false;
  /* THE NUMBER ON THE CARD IS THE NUMBER IN THE SQUAD, whatever that is. It
     used to be "the first shirt no launched game wears", which was a fair
     derivation while one game was in testing and stopped being one the moment
     the owner ordered two of them — the seven and the eleven. The squad list is
     the one place a shirt number lives, so both the hub and this read it from
     there and cannot disagree. */
  const bySquad = new Map(testingInSquad.map((g) => [g.href, String(g.n)]));
  return cards.every((card) => {
    const shirt = card.querySelector(".sq");
    const href = card.getAttribute("href");
    return bySquad.has(href) &&
      card.getAttribute("rel") === "nofollow" &&
      /in testing/i.test(card.textContent) &&
      !!shirt && shirt.textContent.trim() === bySquad.get(href) &&
      /* Not in Out now, and not promoted to a live shirt in the roll-call. */
      !card.closest("section").textContent.includes("Out now");
  }) &&
    /* The count of live shirts is the count of launched games, derived rather
       than written down. */
    !!strip && strip.querySelectorAll("a.shirt.live").length === releasedSlots;
})());

console.log("\nOne palette, and the chrome defines none of it");
t("xi-chrome.css sets no colour of its own",
  !/#[0-9a-fA-F]{3,8}\b/.test(chromeCss.replace(/\/\*[\s\S]*?\*\//g, "")),
  "every value comes from the tokens");
t("and every variable it uses is defined in xi-tokens.css", (() => {
  const defined = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const used = [...new Set([...chromeCss.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))];
  const missing = used.filter((v) => !defined.has(v));
  return missing.length === 0;
})());
/* This one is not theoretical: the crossword carried a private copy of the
   palette missing --tint, --tap and --xi-ink, so width:var(--tap) was invalid
   and render_test measured the burger at 20px. Both games must load the shared
   tokens, and load them BEFORE the chrome that depends on them. */
for (const [name, file] of [["crossword", "football/crossword/index.html"],
                            ["wordsearch", "football/wordsearch/index.html"]]) {
  const html = fs.readFileSync(file, "utf8");
  const iTok = html.indexOf("xi-tokens.css");
  const iChrome = html.indexOf("xi-chrome.css");
  t(`${name} loads the shared tokens before the chrome`,
    iTok > -1 && iChrome > -1 && iTok < iChrome);
}

console.log("\nThe green means a correct answer, not furniture");
/* --pitch on a masthead is why a correct answer had to shout. The bar is
   paper; the only furniture still allowed green is the marker for the tab you
   are on, which is a fact about state rather than decoration. */
t("the shared bar is paper, not pitch",
  /\.xic-bar\s*\{[^}]*background:\s*var\(--paper\)/.test(chromeCss));
t("and the crossword's masthead strip no longer paints itself green",
  !/\.site-head\s*\{\s*background:\s*var\(--pitch\)\s*\}/.test(
    fs.readFileSync("football/crossword/css/style.css", "utf8")));

console.log("\nThe controls are the size of their targets");
/* render_test measures the element's own box, and it is right to: a hit area
   faked with a pseudo-element is invisible to assistive tech. Reported as
   "xic-burger:34" on every viewport, then "xic-burger:20" when --tap did not
   resolve. Both are fixed; this keeps them fixed. */
t("the burger and the close button are var(--tap), not a pseudo-element",
  /\.xic-burger\s*\{[^}]*width:\s*var\(--tap\)/.test(chromeCss) &&
  /\.xic-close\s*\{[^}]*width:\s*var\(--tap\)/.test(chromeCss) &&
  !/\.xic-burger::after/.test(chromeCss));
t("--tap is a token, so no page can disagree about the floor",
  /--tap\s*:\s*44px/.test(tokens));

console.log("\nThe drawer can be left");
t("escape closes it", (() => {
  /* Executed, not read: this matched the source for one phrase and went red
     when the handler grew to close the sheet and the menu as well. */
  const doc = render("football/scrambled/index.html", "https://www.thexigames.com/football/scrambled/");
  const win = doc.defaultView;
  doc.querySelector(".xic-burger").click();
  const opened = doc.querySelector(".xic-drawer").classList.contains("open");
  doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" }));
  return opened && !doc.querySelector(".xic-drawer").classList.contains("open");
})());
t("the scrim closes it", /scrim\.addEventListener\("click", close\)/.test(chromeJs));
t("focus moves into it on open and back to the opener on close",
  /first\.focus\(\)/.test(chromeJs) && /opener\.focus\(\)/.test(chromeJs));
t("and it respects a player who asked for no animation",
  /prefers-reduced-motion/.test(chromeCss));


console.log("\nThe account and the settings are universal");
/* They were the crossword's: a Sign in / Account / Settings trio in its bar,
   an account sheet of its own and a settings menu built from its footer.
   Every other game had a sign-in row in the drawer and no settings. The
   owner's rule is that they are universal, so the chrome draws them into
   every bar and no page writes them. */
const hilo = render("football/hilo/index.html", "https://www.thexigames.com/football/hilo/");
for (const [name, doc] of [["crossword", cw], ["wordsearch", ws], ["scrambled", sc], ["hilo", hilo],
                           ["the hub", hub], ["privacy", priv], ["how to play", htp]]) {
  const bars = [...doc.querySelectorAll(".xic-bar")];
  t(`${name}: every bar carries Sign in, Account and Settings`,
    bars.length > 0 && bars.every((b) => b.querySelector(".xic-right .xic-signin") &&
      b.querySelector(".xic-right .xic-account") && b.querySelector(".xic-right .xic-settings")));
}
t("the crossword's two bars both carry them, and the page itself writes none",
  cw.querySelectorAll(".xic-bar .xic-signin").length === 2 &&
  !/id="homeSignIn"|id="homeAccount"|id="homeSettings"/.test(fs.readFileSync("football/crossword/index.html", "utf8")));
t("a bar filled twice has one burger, not two", (() => {
  const doc = render("football/wordsearch/index.html", "https://www.thexigames.com/football/wordsearch/");
  doc.defaultView.XIChrome.init();
  return doc.querySelectorAll(".xic-bar .xic-burger").length === 1 &&
    doc.querySelectorAll(".xic-bar .xic-settings").length === 1;
})());
t("the sign-in controls stay hidden until the session is known",
  hilo.querySelector(".xic-signin").hidden && hilo.querySelector(".xic-account").hidden);
t("no page carries an account sheet of its own", (() => {
  const raw = ["football/crossword/index.html", "football/wordsearch/index.html", "football/scrambled/index.html", "football/hilo/index.html", themeHubFile("football")]
    .map((f) => fs.readFileSync(f, "utf8").replace(/<!--[\s\S]*?-->/g, "")).join("");
  return !/id="accountSheet"|id="googleBtn"|accounts\.google\.com\/gsi/.test(raw);
})());

{
  const doc = hilo, win = doc.defaultView, X = win.XIChrome;
  t("the account sheet is built on the first ask, once", (() => {
    if (doc.querySelector(".xic-sheet")) return false;
    X.account.open(); X.account.close(); X.account.open();
    return doc.querySelectorAll(".xic-sheet").length === 1 && !doc.querySelector(".xic-sheet").hidden;
  })());
  const sheet = doc.querySelector(".xic-sheet");
  t("it offers Google, a device code both ways, a name, and sign out",
    !!sheet.querySelector(".xic-gsi") && !!sheet.querySelector(".xic-code-mine") &&
    !!sheet.querySelector(".xic-code-in") && !!sheet.querySelector(".xic-name") &&
    !!doc.getElementById("xicAcctSignOut") && !!doc.getElementById("xicAcctClose"));
  t("the device code is twelve characters from the family key",
    /^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/.test(sheet.querySelector(".xic-code-mine").textContent) &&
    win.localStorage.getItem("xi.deviceCode").length === 12);
  t("and it says what signing in shares, beside the button",
    /name and email/.test(sheet.querySelector(".xic-out").textContent) && !!sheet.querySelector('.xic-out a[href*="privacy"]'));
  t("no password field exists in it", sheet.querySelectorAll("input[type=password]").length === 0);
  t("Escape closes it", (() => {
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" }));
    return sheet.hidden;
  })());

  /* The menu: the family's theme row, then whatever the game adds. */
  let pressed = 0, shown = true;
  X.addSetting({ label: "Letter bank", state: () => (pressed % 2 ? "off" : "on"), press: () => { pressed++; }, shown: () => shown });
  const btn = doc.querySelector(".xic-bar .xic-settings");
  X.settings.open(btn);
  const pop = doc.querySelector(".xic-pop");
  const rows = () => [...pop.querySelectorAll(".xic-row")].map((r) => r.textContent);
  t("the settings menu opens under the bar's button with the theme row first",
    !!pop && !pop.hidden && /^Theme/.test(rows()[0]) && btn.getAttribute("aria-expanded") === "true");
  t("a row a game adds appears with its state", rows().some((r) => r === "Letter bankon"));
  t("pressing it presses the game's control and the menu stays open, restated", (() => {
    [...pop.querySelectorAll(".xic-row")].find((r) => /Letter bank/.test(r.textContent)).click();
    return pressed === 1 && !pop.hidden && rows().some((r) => r === "Letter bankoff");
  })());
  t("the theme row cycles the family theme and announces it", (() => {
    let heard = null;
    doc.addEventListener("xi:theme", (ev) => { heard = ev.detail.choice; });
    pop.querySelector('[data-row="theme"]').click();
    return heard !== null && win.XITheme.get() === heard &&
      doc.documentElement.getAttribute("data-theme") === (heard === "dark" ? "dark" : "light");
  })());
  t("a row whose control is hidden is left out", (() => {
    shown = false; X.settings.close(); X.settings.open(btn);
    return !rows().some((r) => /Letter bank/.test(r));
  })());
  t("the menu ends with Privacy", /Privacy/.test(rows()[rows().length - 1]));
  t("and Escape closes it too", (() => {
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" }));
    return pop.hidden && btn.getAttribute("aria-expanded") === "false";
  })());
}

console.log("\nClearing a record clears the family's, not one game's");
/* "Clear everything" swept fcw. only, so the word search, Scrambled and HiLo
   survived a reset the server had already carried out in full — the two sides
   disagreeing about what everything meant. It lives in the chrome because the
   project's rule is that a game never writes another game's prefix. */
{
  const doc = render("football/hilo/index.html", "https://www.thexigames.com/football/hilo/");
  const win = doc.defaultView, store = win.localStorage;
  const records = ["fcw.results.v1", "fcw.v04.daily.3", "xiws.results",
                   "xiws.daily.2026-09-02", "xisc.results", "xihl.results", "qfx.results"];
  const kept = ["xi.theme", "xi.club", "xi.deviceCode", "fcw.clubPref",
                "fcw.deviceCode", "fcw.pitch", "fcw.bank"];
  records.concat(kept).forEach((k) => store.setItem(k, "x"));
  const removed = win.XIChrome.records.clear();
  t("every game's record goes, not just the one you are on",
    records.every((k) => store.getItem(k) === null), `${removed} removed`);
  /* A reset clears what you have DONE, never how you like the thing to look
     and never who you are — wiping the device code would cut somebody off
     from results already synced to their account. */
  t("and no preference or identity goes with them",
    kept.every((k) => store.getItem(k) === "x"),
    kept.filter((k) => store.getItem(k) !== "x").join(", ") || "all kept");
  t("the game that asks does not reach into another game's prefix itself", (() => {
    const js = fs.readFileSync("football/crossword/js/game.js", "utf8");
    return /XIChrome\.records\.clear\(\)/.test(js) &&
      !/localStorage[^\n]*xiws\.|localStorage[^\n]*xisc\.|localStorage[^\n]*xihl\./.test(js);
  })());
}

console.log("\nArriving at an old board from a link says so");
/* Somebody who picked a board out of the archive knows how old it is. A
   person following a link from a thread posted last Tuesday does not, and the
   board plays exactly like today's. */
{
  const doc = render("football/hilo/index.html", "https://www.thexigames.com/football/hilo/daily/2026-08-30");
  const win = doc.defaultView;
  win.XIChrome.permalink.aged("hilo", 4);
  const box = doc.querySelector(".xic-aged");
  t("a board four days old says four days", !!box && /4 days ago/.test(box.textContent),
    box ? box.textContent.trim().slice(0, 60) : "no banner");
  t("and offers today's, by name and by link", (() => {
    const go = box && box.querySelector(".xic-aged-go");
    return !!go && go.getAttribute("href") === "/football/hilo/daily";
  })());
  t("it says the board does not count towards a run", /does not count/.test(box.textContent));
  t("and it can be dismissed", (() => {
    box.querySelector(".xic-aged-x").click();
    return !doc.querySelector(".xic-aged");
  })());
  win.XIChrome.permalink.aged("hilo", 1);
  t("yesterday's is said as yesterday, not as 1 days",
    /yesterday/i.test(doc.querySelector(".xic-aged").textContent) &&
    !/1 days/.test(doc.querySelector(".xic-aged").textContent));
  win.XIChrome.permalink.aged("hilo", 3);
  t("and it is said once, however many times it is asked for",
    doc.querySelectorAll(".xic-aged").length === 1);
  /* Today is not old, and nothing should appear for it. */
  const fresh = render("football/hilo/index.html", "https://www.thexigames.com/football/hilo/daily/2026-09-03");
  fresh.defaultView.XIChrome.permalink.aged("hilo", 0);
  t("today's board says nothing at all", !fresh.querySelector(".xic-aged"));
}

console.log("\nAn unlisted game's address is its own page's, not its id");
/* The Friends crossword is UNLISTED, so its squad slot carries no href, and
   its id is not its directory: "crossword_fr" lives at /friends/crossword/.
   The permalink fell back to "/" + id + "/" and rewrote the address bar to
   /crossword_fr/daily/3, a 404 to anyone who reloaded or shared it (found
   live 26 Sep 2026). RUN on the real page, at the address a player opens. */
{
  const doc = render("friends/crossword/index.html", "https://www.thexigames.com/friends/crossword/daily/3");
  const win = doc.defaultView;
  /* The page hands over the family's number; the address carries the one a
     player sees (shared/xi-number.js). */
  win.XIChrome.permalink.show("crossword_fr", String(win.XINo.internal(5)));
  t("a Friends board's number is written under /friends/crossword/",
    win.location.pathname === "/friends/crossword/daily/5", win.location.pathname);
  win.XIChrome.permalink.aged("crossword_fr", 2);
  const go = doc.querySelector(".xic-aged .xic-aged-go");
  t("and its way to today's board stays in the game",
    !!go && go.getAttribute("href") === "/friends/crossword/daily", go && go.getAttribute("href"));
  win.XIChrome.permalink.clear("crossword_fr");
  t("and today's board takes it back to the game's own page",
    win.location.pathname === "/friends/crossword/", win.location.pathname);
  t("the id never appears as a path",
    !/crossword_fr/.test(win.location.href) && !(go && /crossword_fr/.test(go.getAttribute("href"))));
}

console.log("\nOne settings menu, and it is the family's");
/* The word search had a cog of its own with a Theme row in it, duplicating
   the row in the bar's Settings — two controls for one setting on one page. */
t("no game carries a settings menu of its own", (() => {
  return ["crossword", "wordsearch", "scrambled", "hilo"].every((g) => {
    const html = fs.readFileSync(`${gameDir(g)}/index.html`, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    return !/id="setMenu"/.test(html);
  });
})());
t("and no game decides the theme for itself", (() => {
  return ["wordsearch", "scrambled", "hilo"].every((g) => {
    const js = fs.readFileSync(`${gameDir(g)}/js/game.js`, "utf8");
    return !/function themeCycle|function themeApply/.test(js);
  });
})());

console.log("\nThe hub's assets resolve from BOTH of the addresses it is served at");
/* THE HUB IS ONE FILE WITH TWO ADDRESSES: functions/index.js serves it at the
   root while football is the only listed theme, and it is served as a static
   file at /football/. Everything above renders it at the root -- and at the
   root a relative "shared/xi-chrome.js" resolves to /shared/, which exists.
   At /football/ the same string resolves to /football/shared/, which does not,
   so from 21 to 23 Sep 2026 the football hub at its own address loaded with no
   stylesheet, no fonts and no chrome while every check here was green. Found by
   the phone app, whose first screen that page is.
   So the page is resolved at each address it is served from, and every asset
   it names must land on a file in the tree. Two sources: the tags a browser
   fetches on load, and the paths its own script injects later (the season
   ladder loads two more on demand), which no tag shows. */
{
  const html = fs.readFileSync(themeHubFile("football"), "utf8").replace(/<!--[\s\S]*?-->/g, " ");
  const origin = "https://www.thexigames.com";
  const fileFor = (u) => {
    const p = decodeURIComponent(u.pathname).replace(/^\//, "");
    return p === "" || p.endsWith("/") ? p + "index.html" : p;
  };
  for (const at of ["/", themeHubPath("football")]) {
    const doc = new JSDOM(html, { url: origin + at }).window.document;
    const isLocal = (n) => new URL(n, origin + at).origin === origin;
    const scripts = [...doc.querySelectorAll("script[src]")].map((s) => s.getAttribute("src"));
    const sheets = [...doc.querySelectorAll('link[rel~="stylesheet"][href]')].map((l) => l.getAttribute("href"));
    const named = [
      ...scripts, ...sheets,
      ...[...doc.querySelectorAll("link[href]")]
        .filter((l) => /icon|preload|manifest/i.test(l.rel) && !/^data:/.test(l.getAttribute("href")))
        .map((l) => l.getAttribute("href")),
      ...[...doc.querySelectorAll("img[src], source[src]")].map((s) => s.getAttribute("src")),
      /* Paths the page's script builds at run time: string literals naming a
         .js or .css file. */
      ...[...doc.querySelectorAll("script:not([src])")].flatMap((s) =>
        [...s.textContent.replace(/\/\*[\s\S]*?\*\//g, " ")
          .matchAll(/["']([^"'\s]*\.(?:js|css)(?:\?[^"'\s]*)?)["']/g)].map((m) => m[1])),
    ];
    const local = named.map((n) => new URL(n, origin + at)).filter((u) => u.origin === origin);
    const missing = local.filter((u) => !fs.existsSync(fileFor(u))).map((u) => u.pathname);
    /* A pass over nothing is not a pass. NOT a total count: the hub also shows
       ten game-card images, and a first draft floored the total at eight, so
       with every stylesheet and script stripped the images alone cleared it.
       What the bug took away was the page's own stylesheet and scripts, so the
       scan must have reached at least one of each. */
    const localSheets = sheets.filter(isLocal).length, localScripts = scripts.filter(isLocal).length;
    t(`at ${at}: the scan reached the hub's own stylesheets and scripts`,
      localSheets >= 1 && localScripts >= 1,
      `${localSheets} stylesheets, ${localScripts} scripts, ${local.length} assets in all`);
    t(`at ${at}: every one of them is a file in the tree`, missing.length === 0,
      missing.length ? "missing: " + [...new Set(missing)].join(", ") : `${local.length} resolve`);
  }
}

/* THE FRIENDS HUB IS WRITTEN BY HAND, so it is checked against the squad.
   Found 3 Oct 2026: Wordsearch XI: Friends had been live and indexed for three
   days with no card on the hub, which said "Five games" over six cards
   numbered 1-5 and 7. Each Friends game's own gate asks for its own card, and
   the word search's gate never did -- a per-game check is one a new game can
   simply not carry. This asks from the squad's side: every named Friends slot
   has a card wearing its number, there is no other card, they run in shirt
   order, and the intro's count is the number of cards. */
{
  const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
  const squad = (frh.chrome.squads.friends || []).filter((g) => g.name && g.href);
  const cards = [...frh.querySelectorAll(".fr-games a.fr-card")].map((a) => ({
    href: a.getAttribute("href"), k: (a.querySelector(".k") || {}).textContent || "" }));
  /* WHILE THE SQUAD OFFERS NO FRIENDS GAME THE HUB IS NOT SERVED AT ALL, and
     that is the check then (26 Nov 2026: "0 friends for now"). The file keeps
     its cards for the day a game returns; functions/friends/index.js is what
     stops it announcing them, so the route is RUN here. The moment a Friends
     slot is named again this falls through to the card checks below, which
     will refuse a hub still carrying cards for games that have not come back. */
  if (!squad.length) {
    const { onRequest } = await import("../../functions/friends/index.js");
    let served = false;
    const r = await onRequest({ env: { ASSETS: { fetch: () => { served = true; return new Response(fs.readFileSync("friends/index.html", "utf8")); } } },
      request: new Request("https://www.thexigames.com/friends/") });
    t("the squad offers no Friends game, so the Friends hub is not served: its address goes to the front door",
      r.status === 302 && r.headers.get("Location") === "/" && !served && (await r.text()) === "",
      `${r.status} ${r.headers.get("Location")}`);
    t("and the file it is not serving does hold cards, so this was a real page to withhold", cards.length >= 1, cards.length + " cards");
  } else {
  const missing = squad.filter((g) => !cards.some((c) => c.href === g.href && c.k.startsWith(g.n + " \u00b7")));
  t("every named Friends game has a card on the Friends hub, wearing its shirt number",
    missing.length === 0, missing.map((g) => g.n + " " + g.href).join(", ") || squad.length + " cards");
  t("and no card for anything else, in shirt order",
    cards.length === squad.length && cards.every((c, i) => c.href === squad[i].href),
    cards.map((c) => c.k.split(" ")[0] + " " + c.href).join(", "));
  const intro = (frh.querySelector(".hub-intro") || {}).textContent || "";
  const word = intro.trim().split(/\s+/)[0].toLowerCase();
  t("and the intro counts them", word === NUM[cards.length], `"${intro.trim().slice(0, 30)}" over ${cards.length} cards`);
  }
}

/* DELETING THE ACCOUNT, DRIVEN THROUGH THE SHEET (the owner's go, 6 Oct
   2026). The server's half is tools/account_delete_test.mjs; this is the
   page's: two steps, the word DELETE, one request, the device cleared only
   when asked, and an Apple account sent to the app rather than deleted
   without Apple. */
async function deleteRun({ provider = "google", clear = true, plugin = null, typed = "DELETE" } = {}) {
  const dom = new JSDOM(fs.readFileSync("football/crossword/index.html", "utf8"),
    { runScripts: "outside-only", url: "https://www.thexigames.com/football/crossword/" });
  const w = dom.window, asked = [];
  w.fetch = async (url, opts) => {
    asked.push([String(url), opts && opts.body ? JSON.parse(opts.body) : null]);
    const body = /auth\/session/.test(url) ? { user: { id: "u1", provider, displayName: "Rachel" }, googleClientId: "g" }
      : /account\/delete/.test(url) ? { deleted: true } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  if (plugin) w.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (n) => n === "XiAppleSignIn", Plugins: { XiAppleSignIn: plugin } };
  ["fcw.results", "xiws.played", "xi.deviceCode", "xi.season.v1", "xifq.round", "other.site"].forEach((k) => w.localStorage.setItem(k, "1"));
  w.eval(themeJs); w.eval(chromeJs); w.XIChrome.init();
  const tick = () => new Promise((r) => setTimeout(r, 20));
  await tick();
  w.XIChrome.account.open();
  const d = w.document, q = (sel) => d.querySelector(sel);
  const before = { boxHidden: q(".xic-del-box").hidden, open: !!q(".xic-del-open") && !q(".xic-del-open").hidden };
  q(".xic-del-open").click();
  const step1 = { boxShown: !q(".xic-del-box").hidden, says: /permanent/i.test(q(".xic-del-what").textContent),
    goDisabled: q(".xic-del-go").disabled };
  const input = q(".xic-del-in");
  input.value = typed; input.dispatchEvent(new w.Event("input"));
  q(".xic-del-clear").checked = clear;
  const enabled = !q(".xic-del-go").disabled;
  q(".xic-del-go").click();
  await tick(); await tick();
  const keys = Object.keys(w.localStorage);
  return { before, step1, enabled, asked: asked.filter((a) => /account\/delete/.test(a[0])), keys,
    signedOut: w.XIChrome.account.user() === null, msg: q(".xic-del-msg").textContent, said: (q(".xic-msg") || {}).textContent };
}
{
  const r = await deleteRun();
  t("delete account: hidden until asked, then says what goes, with the button off", r.before.boxHidden && r.before.open &&
    r.step1.boxShown && r.step1.says && r.step1.goDisabled, JSON.stringify(r.step1));
  t("typing DELETE turns the button on, and one request is sent with the confirmation", r.enabled &&
    r.asked.length === 1 && r.asked[0][1].confirm === "DELETE", JSON.stringify(r.asked));
  t("afterwards the page is signed out and says the account has gone", r.signedOut && /deleted/i.test(r.said || ""), r.said);
  t("and \"Also clear this device\" took every family key, identity included, and nothing else",
    JSON.stringify(r.keys) === JSON.stringify(["other.site"]), r.keys.join(","));
  const kept = await deleteRun({ clear: false });
  t("unticked, the device keeps its keys", kept.keys.length === 6 && kept.asked.length === 1, kept.keys.join(","));
  const half = await deleteRun({ typed: "delete" });
  t("anything but DELETE sends nothing", !half.enabled && half.asked.length === 0);
  const web = await deleteRun({ provider: "apple" });
  t("an Apple account on the web is sent to the app, and nothing is sent", web.asked.length === 0 &&
    /in the app/i.test(web.msg), web.msg);
  const old = await deleteRun({ provider: "apple", plugin: { signIn: async () => ({ identityToken: "t", rawNonce: "n" }) } });
  t("an older app with no code from Apple sends nothing and says to update", old.asked.length === 0 && /update the app/i.test(old.msg), old.msg);
  const app = await deleteRun({ provider: "apple", plugin: { signIn: async () => ({ identityToken: "t", rawNonce: "n", authorizationCode: "c" }) } });
  t("in the app, Apple's fresh code goes with the request", app.asked.length === 1 &&
    app.asked[0][1].authorizationCode === "c" && app.asked[0][1].identityToken === "t" && app.asked[0][1].rawNonce === "n",
    JSON.stringify(app.asked));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
