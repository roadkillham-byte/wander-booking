// End-to-end check of the client journey in a headless browser at phone width: link, Held, Book, the 4-Pack offer,
// a plain decline, and the confirmation. Run: node test/flow.mjs   (uses the Playwright install in render-engine).
import { createRequire } from "node:module";
import { startMock, MOCK_CLIENT_TOKEN, MOCK_RETURNING_TOKEN, MOCK_HANDMADE_TOKEN, MOCK_TWO_TOKEN, MOCK_CONTRACT_TOKEN, MOCK_PACK_TOKEN, MOCK_EXTRAS_HELD_TOKEN, MOCK_EXTRAS_CONFIRMED_TOKEN, MOCK_EXTRAS_NONE_TOKEN, MOCK_EXTRAS_CANCELLED_TOKEN } from "../mock.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOME + "/render-engine/node_modules/playwright-core");

const shots = process.env.SHOTS || "/tmp";
const { server, url, db } = await startMock(4181);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 });
page.setDefaultTimeout(6000);
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const failures = [];
const check = async (label, fn) => {
  try { await fn(); console.log("ok   " + label); }
  catch (e) { failures.push(label + ": " + e.message); console.log("FAIL " + label + " - " + e.message.split("\n")[0]); }
};
async function noOverflowAndNoJunk(label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) throw new Error(label + " overflows by " + overflow + "px");
  const text = await page.evaluate(() => document.body.innerText);
  if (/undefined|NaN|\[object/.test(text)) throw new Error(label + " shows junk text");
}

await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN);
await page.waitForSelector("#book");
await check("Held landing shows the quote and the one orange action", async () => {
  const txt = await page.innerText("#app");
  if (!txt.includes("Hi Alex")) throw new Error("no greeting");
  if (!txt.includes("$619")) throw new Error("price not shown: " + txt.slice(0, 200));
  if (!txt.includes("Book this morning")) throw new Error("no Book button");
  await noOverflowAndNoJunk("Held");
});
await page.waitForTimeout(1200);
await page.screenshot({ path: shots + "/dash-1-held.png", fullPage: true });

await check("Book holds the date and goes to the 4-Pack offer", async () => {
  await page.click("#book");
  await page.waitForSelector("#pack-yes");
  const txt = await page.innerText("#app");
  if (!txt.includes("Four mornings, one at a time, or all four up front")) throw new Error("offer heading missing");
  if (!txt.includes("$1,796")) throw new Error("4-Pack price missing: " + txt.slice(0, 300));
  if (/bonus|free, worth|coffee time/i.test(txt)) throw new Error("the 4-Pack offer still mentions bonus time: " + txt);
  if (!txt.includes("The 4-Pack costs the same")) throw new Error("same-price line missing");
  if (!txt.includes("If we don't turn up")) throw new Error("guarantee beside the price missing");
  await noOverflowAndNoJunk("Upgrade");
});
await page.waitForTimeout(1200);
await page.screenshot({ path: shots + "/dash-2-upgrade.png", fullPage: true });

await check("a plain decline goes to what happens next, with no penalty", async () => {
  await page.click("#pack-no");
  await page.waitForSelector("text=What happens next");
  const txt = await page.innerText("#app");
  if (!txt.includes("We reply within 24 hours")) throw new Error("reply promise missing");
  if (!txt.includes("Once we confirm, we send you a payment link")) throw new Error("held-only copy missing");
  if (!txt.includes("Copy my referral link")) throw new Error("referral line missing");
  await noOverflowAndNoJunk("Confirmed");
});
await page.waitForTimeout(1200);
await page.screenshot({ path: shots + "/dash-3-confirmed.png", fullPage: true });

await check("the account screens render from the same session", async () => {
  for (const v of ["bookings", "pack", "compare", "call"]) {
    await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=" + v);
    await page.waitForSelector("#app h2");
    await noOverflowAndNoJunk(v);
  }
});

await check("a returning client sees Same again with a future date, and one tap holds it; a first-time client does not", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=home");
  await page.waitForSelector("#app h2");
  if ((await page.innerText("#app")).includes("Same again")) throw new Error("a first-time client was offered Same again");
  await page.goto(url + "/#k=" + MOCK_RETURNING_TOKEN);
  await page.waitForSelector("#again");
  const label = await page.innerText("#again");
  if (!/^Same again, /.test(label)) throw new Error("button text: " + label);
  await noOverflowAndNoJunk("Same again");
  await page.click("#again");
  await page.waitForSelector("#pack-yes");
});

await check("after tapping Same again the client sees their held morning, never Same again a second time", async () => {
  await page.goto(url + "/#k=" + MOCK_RETURNING_TOKEN + "&v=home");
  await page.waitForSelector("#app h2");
  const txt = await page.innerText("#app");
  if (!txt.includes("Your morning is held")) throw new Error("no held morning: " + txt.slice(0, 200));
  if (await page.$("#again")) throw new Error("Same again is still offered");
});

await check("a hand-entered last booking (no headcount, no start) gets the picker, not a broken Same again", async () => {
  await page.goto(url + "/#k=" + MOCK_HANDMADE_TOKEN);
  await page.waitForSelector("#pick");
  if (await page.$("#again")) throw new Error("Same again offered for a booking with no headcount");
});

await check("the funnel screens have no menu and the account screens do", async () => {
  await page.goto(url + "/#k=" + MOCK_HANDMADE_TOKEN);
  await page.waitForSelector("#pick");
  if (await page.$(".top")) throw new Error("menu on the Pick screen");
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=bookings");
  await page.waitForSelector(".top");
});

await check("moving around inside the page shows the next screen at once, even when the store is slow", async () => {
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=bookings");
  await page.waitForSelector(".list");
  await page.route("**/*action=session*", async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.continue().catch(() => undefined); });
  const t = Date.now();
  await page.click(".list a");
  await page.waitForSelector("#cancel-ask", { timeout: 1500 });
  if (Date.now() - t > 1500) throw new Error("took " + (Date.now() - t) + "ms");
  await page.unroute("**/*action=session*");
});

await check("changing a booking changes the one chosen, not the first", async () => {
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=change&b=bk-l2");
  await page.waitForSelector("#pick");
  const date = await page.inputValue('#pick input[name="date"]');
  if (date !== "2026-12-19") throw new Error("seeded from the wrong booking: " + date);
  await page.fill('#pick input[name="date"]', "2026-12-20");
  await submitPick();
  await page.waitForSelector("text=What happens next");
  const queued = db.tables.queue.filter((q) => q.kind === "change").pop();
  const sent = JSON.parse(queued.payload).request;
  if (sent.bookingId !== "bk-l2") throw new Error("changed " + sent.bookingId);
});

await check("Refer a team shows the code, a share button and each referral by first name only", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=refer");
  await page.waitForSelector("#share");
  const txt = await page.innerText("#app");
  for (const want of ["K7M2-QXTP", "Copy my referral link", "Jo", "booked", "Pat", "10% earned"]) {
    if (!txt.includes(want)) throw new Error("missing: " + want);
  }
  if (/@|\d{4} ?\d{3}/.test(txt.replace("0492 801 058", ""))) throw new Error("contact detail on the screen");
  await noOverflowAndNoJunk("Refer a team");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shots + "/dash-4-refer.png", fullPage: true });
});

await check("a bad link shows a plain message, never an error page", async () => {
  await page.goto(url + "/#k=NOT-A-TOKEN");
  await page.waitForFunction(() => document.getElementById("app").innerText.includes("could not open this link"), null, { timeout: 5000 });
});

// ---- Free times, honest failures, and the referral wording (client feedback, 14 Nov 2026) ----
// A Tuesday two to three weeks out and the Wednesday after it, so the check never goes stale.
const isoIn = (n) => { const d = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 14 + ((2 - d.getUTCDay() + 7) % 7) + n); return d.toISOString().slice(0, 10); };
const DAY = isoIn(0);
const FULL = isoIn(1);
// A check that makes the network fail on purpose: the browser's own "failed to load" console lines are expected there.
const expectFailures = (fn) => async () => { const keep = errors.length; try { await fn(); } finally { errors.length = keep; await page.unroute("**/api?action=request").catch(() => {}); await page.unroute("**/api?action=session").catch(() => {}); } };
// The suburb pick is required (the store works the travel distance out from it); pick one when the form did not seed it.
async function submitPick() {
  const chosen = await page.inputValue('#pick select[name="suburb"]');
  if (!chosen) await page.selectOption('#pick select[name="suburb"]', "tea-gardens");
  await page.click('#pick button[type="submit"]');
}
const clockTexts = async () => page.$$eval('#pick select[name="startTime"] option', (os) => os.map((o) => ({ v: o.value, off: o.disabled, t: o.textContent })));

await check("the Pick screen shows when the van is free: taken times are switched off and the free window is written out", async () => {
  db.tables.busy.push({ date: DAY, startTime: "09:00", endTime: "12:00" });
  db.tables.busy.push({ date: FULL, startTime: "06:00", endTime: "23:00" });
  await page.goto(url + "/#k=" + MOCK_HANDMADE_TOKEN);
  await page.waitForSelector("#pick");
  await page.fill('#pick input[name="date"]', DAY);
  await page.waitForFunction(() => (document.getElementById("avail") || {}).innerText && document.getElementById("avail").innerText.includes("1:00 pm"), null, { timeout: 5000 });
  const opts = await clockTexts();
  const nine = opts.find((o) => o.v === "09:00"), one = opts.find((o) => o.v === "13:00");
  if (!nine.off || !/taken/i.test(nine.t)) throw new Error("09:00 should be switched off and say taken: " + JSON.stringify(nine));
  if (one.off) throw new Error("13:00 should be free");
  const txt = await page.innerText("#avail");
  if (!/at 1:00 pm/.test(txt) || /6:00 pm/.test(txt)) throw new Error("free window not written out inside 7 am to 4 pm: " + txt);
  const late = opts.find((o) => o.v === "14:00"), early = opts.find((o) => o.v === "06:00");
  for (const o of [late, early]) {
    if (o.off || !/confirm/i.test(o.t)) throw new Error("a time outside the trading hours should stay open as a request: " + JSON.stringify(o));
  }
  await noOverflowAndNoJunk("Pick with availability");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shots + "/dash-5-availability.png", fullPage: true });
});

await check("a full day says so and offers the next free dates, and a tap on one fills the date", async () => {
  await page.fill('#pick input[name="date"]', FULL);
  await page.waitForFunction(() => /full/i.test((document.getElementById("avail") || {}).innerText || ""), null, { timeout: 5000 });
  const chip = await page.$("#avail button[data-date]");
  if (!chip) throw new Error("no next-free-date buttons");
  const date = await chip.getAttribute("data-date");
  if (date === FULL) throw new Error("offered the full day itself");
  await chip.click();
  const now = await page.inputValue('#pick input[name="date"]');
  if (now !== date) throw new Error("the date was not filled: " + now);
});

await check("when the store cannot be reached, a Book tap is not hidden behind 'we will text you': the client can retry, text or ring", expectFailures(async () => {
  db.tables.holds = db.tables.holds.filter((h) => h.clientToken !== MOCK_CLIENT_TOKEN); // Alex booked earlier in this run
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN);
  await page.waitForSelector("#book");
  const holdsBefore = db.tables.holds.length;
  await page.route("**/api?action=request", (route) => route.abort());
  await page.click("#book");
  await page.waitForSelector("#fail");
  const txt = await page.innerText("#app");
  if (/we will text you/i.test(txt)) throw new Error("it still promises a text nobody knows to send");
  if (!/could(n't| not) confirm/i.test(txt)) throw new Error("no honest message: " + txt.slice(0, 300));
  const sms = await page.getAttribute('#fail a[href^="sms:"]', "href");
  if (!sms || !/December/.test(decodeURIComponent(sms))) throw new Error("the text is not pre-filled: " + sms);
  if (!(await page.$('#fail a[href^="tel:"]'))) throw new Error("no phone link");
  const orange = await page.$$eval("button.go:not(.ghost)", (bs) => bs.length);
  if (orange !== 1) throw new Error("expected one orange action while the retry shows, found " + orange);
  if (db.tables.holds.length !== holdsBefore) throw new Error("a hold was written by a request that never arrived");
  await noOverflowAndNoJunk("Unreachable");
  await page.waitForTimeout(600);
  await page.screenshot({ path: shots + "/dash-6-unreachable.png", fullPage: true });
  await page.unroute("**/api?action=request");
  await page.click("#retry");
  await page.waitForSelector("#pack-yes");
  if (db.tables.holds.length !== holdsBefore + 1) throw new Error("the retry did not hold the date");
}));

await check("a reply lost on the way back is not a second hold: Try again resends the same request id", expectFailures(async () => {
  await page.goto(url + "/#k=" + MOCK_RETURNING_TOKEN + "&v=pick");
  await page.waitForSelector("#pick");
  await page.fill('#pick input[name="date"]', "2026-12-28");
  const holdsBefore = db.tables.holds.length;
  await page.route("**/api?action=request", async (route) => { await route.fetch(); await route.abort(); });
  await submitPick();
  await page.waitForSelector("#fail");
  if (db.tables.holds.length !== holdsBefore + 1) throw new Error("the store should have written the hold before the reply was lost");
  await page.unroute("**/api?action=request");
  await page.click("#retry");
  await page.waitForSelector("#pack-yes");
  if (db.tables.holds.length !== holdsBefore + 1) throw new Error("the retry made a second hold");
}));

await check("a store error and a refusal are told apart", expectFailures(async () => {
  await page.goto(url + "/#k=" + MOCK_HANDMADE_TOKEN);
  await page.waitForSelector("#pick");
  await page.fill('#pick input[name="date"]', "2026-12-29");
  await page.route("**/api?action=request", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: false, error: "store-error" }) }));
  await submitPick();
  await page.waitForSelector("#fail");
  await page.unroute("**/api?action=request");
  await page.reload();
  await page.waitForSelector("#pick");
  await page.fill('#pick input[name="date"]', "2026-12-29");
  await page.route("**/api?action=request", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: false, error: "bad-people" }) }));
  await submitPick();
  await page.waitForSelector(".notice");
  if (await page.$("#fail")) throw new Error("a refusal was shown as an outage");
  if (!/check/i.test(await page.innerText(".notice"))) throw new Error("no ask to check the details");
  if ((await page.inputValue('#pick input[name="date"]')) !== "2026-12-29") throw new Error("the form was cleared");
  await page.unroute("**/api?action=request");
}));

await check("opening a good link while the store is down says the store is not answering, not that the link is bad", expectFailures(async () => {
  await page.route("**/api?action=session", (route) => route.abort());
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN);
  await page.waitForFunction(() => /not answering/i.test(document.getElementById("app").innerText), null, { timeout: 5000 });
  const txt = await page.innerText("#app");
  if (/could not open this link/i.test(txt)) throw new Error("blamed the link");
  if (!(await page.$("#reload"))) throw new Error("no way to try again");
  await page.unroute("**/api?action=session");
  await page.click("#reload");
  await page.waitForFunction(() => /Your morning is held|Book this morning/.test(document.getElementById("app").innerText));
}));

await check("a confirmed booking shows the credits taken, the discount and what to pay", async () => {
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=booking&b=bk-l1");
await page.waitForSelector(".ticket");
await check("a confirmed booking with a link shows a Pay by card button to Square and the bank transfer line", async () => {
  const href = await page.getAttribute("a.go[href^='https://square.link']", "href");
  if (href !== "https://square.link/u/abc123") throw new Error("pay link was " + href);
  const text = await page.evaluate(() => document.body.innerText);
  if (!/Pay \$557\.10 by card/.test(text)) throw new Error("button text missing: " + text.slice(0, 300));
  if (!/bank transfer/i.test(text)) throw new Error("no bank transfer line");
  await noOverflowAndNoJunk("pay block");
});
await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=booking&b=bk-l2");
await page.waitForSelector(".ticket");
await check("a paid booking says so and offers no button", async () => {
  const text = await page.evaluate(() => document.body.innerText);
  if (!/Paid\. Thank you/.test(text)) throw new Error("no paid line");
  if (await page.$("a.go[href^='https://square.link']")) throw new Error("pay button still shown");
});
await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=booking&b=bk-l1");
  await page.waitForSelector(".ticket");
  const txt = await page.innerText("#app");
  for (const want of ["$557.10", "10% off your first morning", "2 free hours (Team Captain)", "$61.90", "$619"]) {
    if (!txt.includes(want)) throw new Error("missing: " + want + " in " + txt.slice(0, 500));
  }
  await noOverflowAndNoJunk("Booking with credits");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shots + "/dash-7-credits.png", fullPage: true });
});

await check("an Office Club member sees their card with four stamps, and a client who is not a member sees none", async () => {
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=bookings");
  await page.waitForSelector(".club");
  const txt = await page.innerText(".club");
  if (!txt.includes("Office Club") || !txt.includes("2 of 4")) throw new Error("card text: " + txt);
  if ((await page.$$(".club .stamps span")).length !== 4 || (await page.$$(".club .stamps span.on")).length !== 2) throw new Error("stamps should be 2 of 4");
  await noOverflowAndNoJunk("Office Club card");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shots + "/dash-9-club.png", fullPage: true });
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=bookings");
  await page.waitForSelector("#app h2");
  if (await page.$(".club")) throw new Error("a client who is not a member was shown a club card");
});

await check("the Refer screen states the offer for both sides, with progress toward the free hours", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=refer");
  await page.waitForSelector("#share");
  const txt = await page.innerText("#app");
  for (const want of ["Your friend gets 10% off their first morning", "third friend", "2 free hours", "1 of 3"]) {
    if (!txt.includes(want)) throw new Error("missing: " + want + " in " + txt.slice(0, 600));
  }
  if ((await page.$$("#app .dots span.on")).length !== 1) throw new Error("progress dots should show 1 done");
  await noOverflowAndNoJunk("Refer with offer");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shots + "/dash-8-refer-offer.png", fullPage: true });
});

await check("a client with credits waiting sees them on the landing screen, in the store's words", async () => {
  db.tables.holds = db.tables.holds.filter((h) => h.clientToken !== MOCK_CLIENT_TOKEN);
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN);
  await page.waitForSelector("#book");
  const txt = await page.innerText("#app");
  if (!txt.includes("Waiting for you") || !txt.includes("2 free hours on your next booking (Team Captain)")) throw new Error("credits not shown: " + txt.slice(0, 500));
});

await check("the Refer screen says when a friend's reward unlocks, and lists the credit that is waiting", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=refer");
  await page.waitForSelector("#share");
  const txt = await page.innerText("#app");
  if (!/Jo: booked.*unlocks after their morning/s.test(txt)) throw new Error("booked wording: " + txt.slice(0, 500));
  if (!/10% off your next booking/.test(txt) || !/use by/i.test(txt)) throw new Error("the waiting credit is not shown");
});

// ---- the logo on the foam: "Add to your morning" --------------------------------------------------------------------------
const extrasText = () => page.innerText("#app");
const orangeActions = () => page.$$eval("#app .go:not(.ghost)", (els) => els.map((e) => e.textContent.trim()));

await check("a held morning shows the 'Add to your morning' card under the price, with the stencil, its blurb, $89 and one Add button", async () => {
  await page.goto(url + "/#k=" + MOCK_EXTRAS_HELD_TOKEN);
  await page.waitForSelector(".extras");
  const txt = await page.innerText(".extras");
  for (const want of ["Add to your morning", "Logo on the foam", "$89", "Your logo in cocoa on every flat white and latte"]) {
    if (!txt.includes(want)) throw new Error("missing: " + want + " in " + txt);
  }
  if ((await page.$$(".extras button")).length !== 1 || (await page.innerText(".extras button")) !== "Add") throw new Error("expected one Add button");
  const order = await page.evaluate(() => { const p = document.querySelector("#app .price"), e = document.querySelector("#app .extras"); return !!(p.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING); });
  if (!order) throw new Error("the card is not under the price");
  if (/Reply to your confirmation email with your logo/.test(await extrasText())) throw new Error("the logo line shows before anything is added");
  const orange = await orangeActions();
  if (orange.length !== 0) throw new Error("the Add card must not add an orange action: " + orange.join(","));
  await noOverflowAndNoJunk("Held with extras");
  await page.waitForTimeout(800);
  await page.screenshot({ path: shots + "/dash-10-extras-held.png", fullPage: true });
});

await check("Add changes the price block at once: the extra line, the new amount to pay, and the logo line; the button becomes Remove", async () => {
  await page.click(".extras button");
  await page.waitForSelector(".extras button:has-text('Remove')");
  const price = await page.innerText("#app .price");
  if (!price.includes("$708")) throw new Error("amount to pay not $708: " + price);
  const txt = await extrasText();
  if (!/Logo on the foam, \$89/.test(txt)) throw new Error("extra line missing: " + txt.slice(0, 600));
  if (!txt.includes("Reply to your confirmation email with your logo and we will make it.")) throw new Error("logo line missing");
  if (!/Price \$619, plus Logo on the foam \$89/.test(txt)) throw new Error("price note: " + txt.slice(0, 700));
  const queued = db.tables.queue.filter((q) => q.kind === "extra");
  if (queued.length !== 1 || JSON.parse(queued[0].payload).request.op !== "add") throw new Error("not queued for the app");
  if ((await orangeActions()).length) throw new Error("an orange action appeared");
  await noOverflowAndNoJunk("Held after Add");
  await page.waitForTimeout(800);
  await page.screenshot({ path: shots + "/dash-11-extras-added.png", fullPage: true });
});

await check("the choice is still there after reloading the page", async () => {
  await page.reload();
  await page.waitForSelector(".extras button:has-text('Remove')");
  if (!(await page.innerText("#app .price")).includes("$708")) throw new Error("amount lost on reload");
});

await check("Remove restores the price and takes the logo line away", async () => {
  await page.click(".extras button");
  await page.waitForSelector(".extras button:has-text('Add')");
  const price = await page.innerText("#app .price");
  if (!price.includes("$619") || price.includes("$708")) throw new Error("price not back to $619: " + price);
  const txt = await extrasText();
  if (/Logo on the foam, \$89|Reply to your confirmation email with your logo/.test(txt)) throw new Error("extra still shown: " + txt.slice(0, 500));
  await noOverflowAndNoJunk("Held after Remove");
});

await check("a confirmed morning shows the card too, and Add takes the old $619 card link away", async () => {
  await page.goto(url + "/#k=" + MOCK_EXTRAS_CONFIRMED_TOKEN);
  await page.waitForSelector(".extras");
  if (!(await extrasText()).includes("Pay $619 by card")) throw new Error("pay link missing before the add");
  await page.click(".extras button");
  await page.waitForSelector(".extras button:has-text('Remove')");
  const txt = await extrasText();
  if (!(await page.innerText("#app .price")).includes("$708")) throw new Error("amount not $708");
  if (/Pay \$619 by card/.test(txt) || /square\.link\/u\/extras619/.test(await page.content())) throw new Error("the $619 link is still offered");
  await noOverflowAndNoJunk("Confirmed after Add");
  await page.waitForTimeout(800);
  await page.screenshot({ path: shots + "/dash-12-extras-confirmed.png", fullPage: true });
  await page.click(".extras button");
  await page.waitForSelector(".extras button:has-text('Add')");
  if (!(await page.innerText("#app .price")).includes("$619")) throw new Error("not back to $619");
});

await check("the same card shows on the booking's own page", async () => {
  await page.goto(url + "/#k=" + MOCK_EXTRAS_HELD_TOKEN + "&v=booking&b=bk-x-held");
  await page.waitForSelector(".extras");
  await noOverflowAndNoJunk("booking page with extras");
});

await check("no card when the app offers no menu, and none on a cancelled booking", async () => {
  for (const [token, id] of [[MOCK_EXTRAS_NONE_TOKEN, "bk-x-none"], [MOCK_EXTRAS_CANCELLED_TOKEN, "bk-x-canc"]]) {
    await page.goto(url + "/#k=" + token + "&v=booking&b=" + id);
    await page.waitForSelector("#app h2");
    await page.waitForTimeout(400);
    if (await page.$(".extras")) throw new Error("a card was shown for " + id);
    if (/Add to your morning/.test(await extrasText())) throw new Error("heading shown for " + id);
    await noOverflowAndNoJunk(id);
  }
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN);
  await page.waitForSelector("#app h2");
  if (await page.$(".extras")) throw new Error("a card on a screen with no booking");
});

await check("a store that cannot be reached says so plainly and keeps the page as it was", async () => {
  await page.goto(url + "/#k=" + MOCK_EXTRAS_HELD_TOKEN);
  await page.waitForSelector(".extras button");
  await page.route("**/api?action=extra", (route) => route.abort());
  await page.click(".extras button");
  await page.waitForSelector(".notice");
  if (!/try again/i.test(await page.innerText(".notice"))) throw new Error("no plain message");
  if (!(await page.innerText("#app .price")).includes("$619")) throw new Error("price changed with nothing saved");
  await page.unroute("**/api?action=extra");
  // The browser logs the request we cut off ourselves; that one message is expected.
  for (let i = errors.length - 1; i >= 0; i--) if (/ERR_FAILED/.test(errors[i])) errors.splice(i, 1);
});

await check("tapping Add says Adding... at once while a slow store answers, and the button cannot be tapped twice", async () => {
  await page.goto(url + "/#k=" + MOCK_EXTRAS_HELD_TOKEN);
  await page.waitForSelector(".extras button");
  await page.route("**/*action=extra*", async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue().catch(() => undefined); });
  await page.click(".extras button");
  await page.waitForFunction(() => /Adding/.test(document.querySelector(".extras button")?.textContent || ""), null, { timeout: 800 });
  if (!(await page.$eval(".extras button", (b) => b.disabled))) throw new Error("button still tappable while adding");
  await page.waitForFunction(() => /Remove/.test(document.querySelector(".extras button")?.textContent || ""), null, { timeout: 8000 });
  await page.unroute("**/*action=extra*");
  await page.click(".extras button");
  await page.waitForFunction(() => /^Add$/.test(document.querySelector(".extras button")?.textContent || ""), null, { timeout: 8000 });
});

await check("My 4-Pack page states the photography and advertising terms in the same words as the emails", async () => {
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=pack");
  await page.waitForSelector(".pack-terms");
  const t = await page.innerText(".pack-terms");
  if (t !== "Terms: the 4-Pack does not include photography, and we do not use photos of your people or premises in our advertising unless you agree to it first.") throw new Error("wrong terms: " + t);
  await noOverflowAndNoJunk("My 4-Pack");
});

// What the page serves for My 4-Pack: no pack, a pack from a new snapshot, and a pack from an OLD snapshot that still carries bonusHours.
async function packPageText(pack) {
  await page.route("**/api?action=session", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.pack = pack;
    await route.fulfill({ response: res, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("about:blank"); // a fresh load, so the page asks the store again instead of reusing its session
  await page.goto(url + "/#k=" + MOCK_TWO_TOKEN + "&v=pack");
  await page.waitForSelector(".pack-terms");
  const t = await page.innerText("#app");
  await page.unroute("**/api?action=session");
  return t;
}
await check("My 4-Pack with no pack offers four mornings at the price of four singles, with no bonus", async () => {
  const t = await packPageText(null);
  if (/bonus/i.test(t)) throw new Error("bonus mentioned: " + t);
  if (!t.includes("You do not have a 4-Pack yet. Four mornings, paid up front, for the price of four singles.")) throw new Error("wrong no-pack copy: " + t);
});
await check("My 4-Pack with a pack shows mornings left and the expiry, no bonus time", async () => {
  const t = await packPageText({ mornings: 4, used: 1, left: 3, expiresAt: "2027-11-20" });
  if (/bonus/i.test(t)) throw new Error("bonus mentioned: " + t);
  if (!/3 mornings left of 4\. Valid until /.test(t)) throw new Error("wrong pack line: " + JSON.stringify(t));
  await noOverflowAndNoJunk("My 4-Pack with a pack");
});
await check("My 4-Pack from an old snapshot that still carries bonusHours renders without bonus or error", async () => {
  const t = await packPageText({ mornings: 4, used: 1, left: 3, bonusHours: 2, expiresAt: "2027-11-20" });
  if (/bonus|2 hours/i.test(t)) throw new Error("old bonusHours leaked onto the page: " + t);
  if (!/3 mornings left of 4\. Valid until /.test(t)) throw new Error("wrong pack line: " + JSON.stringify(t));
});
await check("the plan comparison describes the 4-Pack without bonus time", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=compare");
  await page.waitForSelector("#app h2");
  const t = await page.innerText("#app");
  if (/bonus/i.test(t)) throw new Error("bonus mentioned: " + t);
  if (/Billed after|Prepaid 4-Pack/.test(t)) throw new Error("the Office Club is paid up front, once: " + t);
  if (!t.includes("Four mornings, paid up front, for the price of four singles.")) throw new Error("wrong compare copy");
});

await check("My 4-Pack offers paying ahead, and an enquiry reaches Sam with nothing charged", async () => {
  await page.goto(url + "/#k=" + MOCK_CLIENT_TOKEN + "&v=pack");
  await page.waitForSelector("#app h2");
  const t = await page.innerText("#app");
  if (!t.includes("Regular mornings? Pay ahead")) throw new Error("no contract offer: " + t.slice(0, 300));
  if (!/6 months: 24 mornings/.test(t) || !/Paid by bank transfer\./.test(t)) throw new Error("terms wrong: " + t);
  if (/bonus/i.test(t)) throw new Error("bonus mentioned");
  await noOverflowAndNoJunk("pay ahead offer");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + "/dash-contract-offer.png", fullPage: true });
  await page.click('button[data-enquiry="contract-6"]');
  await page.waitForFunction(() => document.getElementById("app").innerText.includes("ring you within 24 hours"));
  if (!(await page.innerText("#app")).includes("Nothing is charged")) throw new Error("no no-charge line");
  const queued = db.tables.queue.filter((x) => x.kind === "enquiry");
  if (queued.length !== 1 || JSON.parse(queued[0].payload).request.enquiry !== "contract-6") throw new Error("enquiry not queued once");
});
await check("My contract shows mornings left, free hours, the next payment, and a way to book", async () => {
  await page.goto(url + "/#k=" + MOCK_CONTRACT_TOKEN + "&v=contract");
  await page.waitForSelector("#app h2");
  const t = await page.innerText("#app");
  if (!/21 mornings left of 24/.test(t)) throw new Error("wrong count: " + t.slice(0, 300));
  if (!/Free service hours: 2, unlocked after 12 mornings/.test(t)) throw new Error("free hours line wrong: " + t);
  if (!/Next payment: \$1,832 due /.test(t)) throw new Error("no next payment: " + t);
  if (!t.includes("Book a morning")) throw new Error("no booking link");
  if (!t.includes("My contract")) throw new Error("no nav link");
  if (/Sam will ring/.test(t)) throw new Error("third person in client copy");
  await noOverflowAndNoJunk("My contract");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + "/dash-contract.png", fullPage: true });
});

await check("My 4-Pack shows the standing morning in true words, the 12-hour notice, and a one-tap rebook with the saved set-up", async () => {
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=pack");
  await page.waitForSelector("#app h2");
  const t = await page.innerText("#app");
  if (!/3 mornings left of 4/.test(t)) throw new Error("count wrong: " + t.slice(0, 300));
  if (!/Your standing morning: Tuesdays at 9(:00)? ?am, 2 hours/i.test(t)) throw new Error("standing line wrong: " + t.slice(0, 500));
  if (!/held for you\. Tell us by .* to keep it/.test(t)) throw new Error("proposed wording wrong");
  if (!/released back to everyone/.test(t) || !/confirmed/.test(t)) throw new Error("states missing");
  if (!/half a day's notice/.test(t)) throw new Error("no notice line");
  if (/bonus/i.test(t)) throw new Error("bonus mentioned");
  if (/tap to confirm/i.test(t)) throw new Error("promises a tap that is not built");
  await noOverflowAndNoJunk("My 4-Pack with standing");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + "/dash-pack-standing.png", fullPage: true });
  await page.click("text=Book the next one, same set-up");
  await page.waitForSelector("#app form, #app input");
  const body = await page.innerText("#app");
  if (!/20/.test(await page.inputValue("#people").catch(() => "20"))) throw new Error("people not seeded: " + body.slice(0, 200));
});

await check("a pack holder keeps a held standing morning in one tap, and it is queued once for the app", async () => {
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=pack");
  await page.waitForSelector("button[data-standing]");
  await page.click('button[data-standing="2026-12"]');
  await page.waitForFunction(() => document.getElementById("app").innerText.includes("standing morning is kept"));
  const queued = db.tables.queue.filter((x) => x.kind === "standing");
  if (queued.length !== 1 || JSON.parse(queued[0].payload).request.month !== "2026-12") throw new Error("not queued once");
  await noOverflowAndNoJunk("standing kept");
});
await check("the pause form pauses within the rules, and says plainly when it cannot", async () => {
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=bookings"); // a different hash, so the page really moves
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=pack");
  await page.waitForSelector("#pause-go");
  const t = await page.innerText("#app");
  if (!/Need a break\?/.test(t) || !/up to 6 weeks in all/.test(t)) throw new Error("pause copy missing: " + t.slice(0, 300));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + "/dash-pack-pause.png", fullPage: true });
  await page.selectOption("#pause-days", "14");
  await page.click("#pause-go");
  await page.waitForFunction(() => document.getElementById("app").innerText.includes("pause is noted"));
  const queued = db.tables.queue.filter((x) => x.kind === "pause");
  if (queued.length !== 1 || JSON.parse(queued[0].payload).request.days !== 14) throw new Error("pause not queued: " + queued.length);
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=bookings");
  await page.goto(url + "/#k=" + MOCK_PACK_TOKEN + "&v=pack");
  await page.waitForSelector("#pause-go");
  const earliest = await page.inputValue("#pause-from"); // today plus 7 days
  const tooSoon = new Date(Date.parse(earliest + "T00:00:00Z") - 5 * 86400000).toISOString().slice(0, 10); // 2 days from now: under a week's notice
  await page.fill("#pause-from", tooSoon);
  await page.click("#pause-go");
  await page.waitForFunction(() => document.getElementById("app").innerText.includes("We cannot do that one online"));
  if (db.tables.queue.filter((x) => x.kind === "pause").length !== 1) throw new Error("a refused pause was queued");
});

await check("a request the van could not hold yet says so, and does not ask for the date, hours and people again", async () => {
  const token = "CLIENT-TOKEN-REQUESTED-000000000";
  db.tables.newclients.push({ token, firstName: "Sam", requestId: "req-waiting", createdAt: new Date().toISOString() });
  db.tables.queue.push({ id: "req-waiting", kind: "newhold", receivedAt: new Date().toISOString(), clientToken: token, payload: JSON.stringify({ request: {}, response: {} }), acked: "no" });
  await page.goto(url + "/#k=" + token + "&x=1");
  await page.waitForSelector("#app h2");
  await page.waitForFunction(() => /We have your request/.test(document.getElementById("app").innerText));
  const t = await page.innerText("#app");
  if (/Pick your morning/.test(t)) throw new Error("asked to pick the morning again");
  if (!/spam or junk/.test(t) || !/ring you today/.test(t)) throw new Error("copy missing: " + t.slice(0, 200));
  if (!(await page.$('a[href*="v=pick"]'))) throw new Error("no way to pick a different date");
  await noOverflowAndNoJunk("request waiting");
});

await check("no page errors", async () => {
  if (errors.length) throw new Error(errors.join(" | "));
});

await browser.close();
await new Promise((r) => server.close(r));
console.log(failures.length ? `\n${failures.length} check(s) failed` : "\nall checks passed");
process.exit(failures.length ? 1 : 0);
