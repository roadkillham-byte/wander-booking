// The booking page in a headless browser at phone width, with the store and the intake answered by this script (nothing real is called):
// the copy that was removed stays removed, a request that goes through replaces the form with a plain confirmation (no stuck grey
// button), a request the store could not hold says "Request sent" and not "held", a failure keeps the form and the button usable,
// and the details typed are never asked for again on this page. Run: node test/booking-flow.mjs
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOME + "/render-engine/node_modules/playwright-core");
const root = join(fileURLToPath(new URL("..", import.meta.url)));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const rel = u.pathname.endsWith("/") ? u.pathname + "index.html" : u.pathname;
  try { const d = await readFile(join(root, rel)); res.writeHead(200, { "Content-Type": types[extname(rel)] || "application/octet-stream" }); res.end(d); }
  catch { res.writeHead(404); res.end("nf"); }
});
await new Promise((r) => server.listen(4189, "127.0.0.1", r));
const base = "http://127.0.0.1:4189/index.html";
const browser = await chromium.launch({ headless: true });
const failures = [];
const check = async (label, fn) => {
  try { await fn(); console.log("ok   " + label); } catch (e) { failures.push(label + ": " + e.message); console.log("FAIL " + label + " - " + e.message.split("\n")[0]); }
};

// What the page sent, and what the pretend store and intake say back.
async function open(outcome, intakeOk = true, query = "") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const sent = { newhold: [], intake: [] };
  await page.route("https://script.google.com/**", async (route) => {
    const url = route.request().url();
    const body = route.request().postData() || "{}";
    let reply = { ok: true };
    if (url.includes("action=newhold")) { sent.newhold.push(JSON.parse(body)); reply = { ok: true, outcome, key: "KEY0123456789abcdef", replyWithinHours: 24 }; }
    else if (url.includes("action=opentimes")) reply = { ok: false };
    else { const b = JSON.parse(body); if (b.action === "booking") { sent.intake.push(b); reply = intakeOk ? { ok: true } : { ok: false }; } }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(reply) });
  });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(base + "?people=45&hours=4" + query);
  return { page, ctx, sent };
}
async function fillAndSend(page, { payer = 0, address = "1 Test Street" } = {}) {
  const sat = new Date(Date.now() + 14 * 86400000); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7));
  const date = sat.toISOString().slice(0, 10);
  await page.fill("#name", "Test Person");
  await page.fill("#phone", "0400 000 111");
  await page.fill("#email", "test.person@example.com");
  await page.fill("#date", date);
  await page.locator("#start-chips .chip").first().click();
  await page.fill("#suburb-search", "Hawks N"); await page.click("#suburb-search + ul li");
  await page.locator('.payers label').nth(payer).click();
  if (address) { if (!(await page.isVisible("#address"))) await page.click("#about > summary"); await page.fill("#address", address); }
  await page.click("#go");
  return date;
}

await check("the removed copy is gone and the numbers from the Wander site arrive filled in", async () => {
  const { page, ctx } = await open("held");
  const text = await page.evaluate(() => document.body.innerText + " " + document.querySelector('meta[name="description"]').content);
  for (const gone of ["weekend morning", "sure thing", "a head, everything included", "Any bowl · Unlimited drinks", "Late, no-show or not right", "Our guarantees", "What you get"]) {
    if (text.toLowerCase().includes(gone.toLowerCase())) throw new Error("still shows: " + gone);
  }
  if (!/A morning your people\s+talk about/i.test(text)) throw new Error("headline not changed: " + text.slice(0, 80));
  if ((await page.inputValue("#people")) !== "45") throw new Error("people not carried in");
  if ((await page.inputValue('input[name="hours"]:checked')) !== "4") throw new Error("hours not carried in");
  await ctx.close();
});

await check("a dated link opens with that day picked and its start times; a past, impossible or mangled date is ignored", async () => {
  const day = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const { page, ctx } = await open("held", true, "&date=" + day);
  if ((await page.inputValue("#date")) !== day) throw new Error("the date was not picked");
  await page.locator("#start-chips .chip").first().waitFor();
  if (/Pick a date first/.test(await page.innerText("#start-chips"))) throw new Error("start times still ask for a date");
  await ctx.close();
  for (const bad of ["2020-01-04", "2030-02-31", "%3Cscript%3E"]) {
    const other = await open("held", true, "&date=" + bad);
    if ((await other.page.inputValue("#date")) !== "") throw new Error("accepted " + bad);
    if (!/Pick a date first/.test(await other.page.innerText("#start-chips"))) throw new Error("start times changed for " + bad);
    await other.ctx.close();
  }
});

await check("a visitor can just ask for a call: two boxes, no plan, no price", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage(), got = [];
  page.setDefaultTimeout(6000);
  let ok = false;
  await page.route("https://script.google.com/**", (r) => { const b = JSON.parse(r.request().postData() || "{}"); if (b.action) got.push(b); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: b.action === "callback" ? ok : true }) }); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(base);
  if (!(await page.isVisible("#call-form")) || (await page.isVisible("#form"))) throw new Error("the call is not the first thing offered");
  await page.click("#call-go");
  if (!/call you/.test(await page.innerText("#call-msg"))) throw new Error("a blank name is not asked for");
  await page.fill("#call-name", "Jo Test"); await page.fill("#call-phone", "0400 000 111");
  await page.selectOption("#call-about", "guests"); await page.click('.when label:has-text("Afternoon")');
  await page.click("#call-go"); await page.waitForSelector('#call-msg:has-text("could not send")');
  if (await page.isVisible("#call-sent")) throw new Error("it says sent after a failure");
  ok = true; await page.click("#call-go"); await page.waitForSelector("#call-sent:not([hidden])");
  const b = got[got.length - 1];
  if (b.action !== "callback" || b.about !== "guests" || b.when !== "afternoon") throw new Error("wrong request: " + JSON.stringify(b));
  if (!/Jo\. I'll ring you on 0400 000 111 in the afternoon/.test(await page.innerText("#call-sent"))) throw new Error("no clear confirmation");
  await page.reload(); await page.click("#door-plan");
  if (!(await page.isVisible("#form")) || (await page.isVisible("#call-form"))) throw new Error("the plan does not open");
  const q = page.locator(".why details").first(); await q.hover(); await page.waitForTimeout(400);
  if (!(await q.evaluate((d) => d.open))) throw new Error("a question does not open on hover");
  await ctx.close();
});

await check("no price anywhere before we have talked, and the pouring line sits right under the hours", async () => {
  const { page, ctx } = await open("held");
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
  const text = await page.evaluate(() => document.body.innerText);
  if (/\$\s?\d/.test(text)) throw new Error("a price shows: " + text.match(/.{0,40}\$\s?\d.{0,20}/)[0]);
  await page.reload();
  const aligned = await page.evaluate(() => {
    const contacts = [...document.querySelectorAll("footer .contact span")];
    return contacts.length === 5 && new Set(contacts.map(el => el.getBoundingClientRect().left)).size === 1
      && getComputedStyle(document.querySelector('label[for="people"]')).textTransform === "none";
  });
  if (!aligned || /Already booked|Find us on/.test(await page.innerText("footer"))) throw new Error("mobile footer or label regression");
  const box = await page.locator("#pour-note").boundingBox();
  const first = await page.locator("#people").boundingBox(), hours = await page.locator(".hours").first().boundingBox();
  if (!first || first.y + first.height > 800) throw new Error("the first question is below the fold");
  if (!box || box.y < hours.y || box.y > hours.y + hours.height + 40) throw new Error("the pouring line is not beside the hours");
  await ctx.close();
});

await check("the order is people, hours, who's buying, date, time, details; everything optional is folded after them", async () => {
  const { page, ctx } = await open("held");
  const order = await page.evaluate(() => ["people", "pour-note", "tab-label", "date", "start-chips", "name", "pkg-wrap", "about"].map((id) => document.getElementById(id).getBoundingClientRect().top));
  for (let i = 1; i < order.length; i++) if (!(order[i] > order[i - 1])) throw new Error("out of order: " + order.map(Math.round).join(", "));
  await ctx.close();
});

await check("each way of paying reaches both back ends, and a suburb alone is enough for the place", async () => {
  for (const [i, key, words] of [[0, "host", "shouting everyone"], [1, "one-each", "chipping in"], [2, "guests", "Everyone buys their own"]]) {
    const { page, ctx, sent } = await open("held");
    await fillAndSend(page, { payer: i, address: "" });
    await page.waitForSelector("#sent:not([hidden])");
    if (sent.intake[0].tab !== key || sent.newhold[0].tab !== key) throw new Error("sent " + sent.intake[0].tab + " for " + key);
    if (!sent.intake[0].address) throw new Error("no place sent");
    const text = await page.innerText("#sent");
    if (!text.includes(words) || /\$\s?\d/.test(text)) throw new Error("confirmation: " + text.slice(0, 300));
    await ctx.close();
  }
});

await check("no payer chosen, or a town outside the list left blank, is asked for plainly", async () => {
  const one = await open("held");
  // Any NSW place can be searched, by name or postcode, with the keyboard; it is sent as "other" with its name in the address.
  const box = one.page.locator("#suburb-search");
  await box.fill("bondi b");
  await one.page.waitForSelector(".suburb-list li:has-text('Bondi Beach 2026')");
  await box.press("ArrowDown"); await box.press("Enter");
  if ((await box.inputValue()) !== "Bondi Beach 2026" || (await one.page.inputValue("#suburb")) !== "other") throw new Error("Bondi Beach was not picked");
  await box.fill("2880");
  await one.page.waitForSelector(".suburb-list li:has-text('Broken Hill 2880')");
  await box.fill("Zzyzx"); await one.page.click(".suburb-list li:has-text('Not listed')");
  if ((await one.page.inputValue("#suburb")) !== "other") throw new Error("a place we do not list cannot be sent");
  await one.ctx.close();
  const two = await open("held");
  await fillAndSend(two.page);
  await two.page.waitForSelector("#sent:not([hidden])");
  await two.page.click("#sent-again");
  await two.page.evaluate(() => { document.querySelectorAll('input[name="tab"]').forEach((el) => { el.checked = false; }); });
  await two.page.click("#go");
  if (!/who's buying/.test(await two.page.innerText("#msg"))) throw new Error("no plain ask: " + (await two.page.innerText("#msg")));
  await two.ctx.close();
});

await check("a held request replaces the form with a plain confirmation and a working link to the client's own page", async () => {
  const { page, ctx, sent } = await open("held");
  const date = await fillAndSend(page);
  await page.waitForSelector("#sent:not([hidden])");
  if (await page.isVisible("#form")) throw new Error("the form is still showing");
  const text = await page.innerText("#sent");
  for (const need of ["Your date is held!", "is yours: coffee for 45 people", "nobody else can book that time", "I work out your price", "wandermcco@gmail.com", "spam or junk", "0400 000 111", "1 Test Street", "45", "4"]) if (!text.includes(need)) throw new Error("missing: " + need);
  const href = await page.getAttribute("#sent-page", "href");
  if (href !== "portal/#k=KEY0123456789abcdef") throw new Error("link is " + href);
  if (sent.newhold.length !== 1 || sent.intake.length !== 1) throw new Error("expected one hold and one intake, got " + sent.newhold.length + "/" + sent.intake.length);
  if (sent.intake[0].date !== date || sent.intake[0].people !== 45 || sent.intake[0].hours !== 4) throw new Error("intake did not get the details");
  const visibleDisabled = await page.evaluate(() => [...document.querySelectorAll("button[disabled]")].filter((b) => b.offsetParent !== null).length);
  if (visibleDisabled) throw new Error("a greyed-out button is still showing");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) throw new Error("overflows by " + overflow);
  await ctx.close();
});

await check("ticking the photographer sends the hours", async () => {
  const { page, ctx, sent } = await open("held");
  if (await page.isVisible("#photographer")) throw new Error("the photographer belongs inside the optional extras");
  await page.click("#extras > summary");
  await page.check("#photographer");
  await fillAndSend(page);
  await page.waitForSelector("#sent:not([hidden])");
  if (sent.intake[0].photographer !== 4) throw new Error("sent " + sent.intake[0].photographer + " hours");
  await ctx.close();
});

await check("a request the store could not hold says it was sent, not held", async () => {
  const { page, ctx } = await open("requested");
  await fillAndSend(page);
  await page.waitForSelector("#sent:not([hidden])");
  const text = await page.innerText("#sent");
  if (!text.includes("Got it!") || text.includes("is held")) throw new Error("wrong headline: " + text.slice(0, 60));
  if (!text.includes("I sort out the date when I ring")) throw new Error("no confirm-on-the-call line");
  await ctx.close();
});

await check("from the confirmation, the form comes back with the details still in it and a live button", async () => {
  const { page, ctx } = await open("held");
  await fillAndSend(page);
  await page.waitForSelector("#sent:not([hidden])");
  await page.click("#sent-again");
  if (!(await page.isVisible("#form"))) throw new Error("form not back");
  if ((await page.inputValue("#name")) !== "Test Person") throw new Error("details lost");
  if (await page.isDisabled("#go")) throw new Error("button still disabled");
  if (!/Send it through/.test(await page.innerText("#go"))) throw new Error("button label not restored: " + (await page.innerText("#go")));
  await ctx.close();
});

await check("when the intake fails, the form stays, the button works again and the problem is said plainly", async () => {
  const { page, ctx } = await open("held", false);
  await fillAndSend(page);
  await page.waitForSelector("#msg:not([hidden])");
  if (!(await page.isVisible("#form"))) throw new Error("form hidden after a failure");
  if (await page.isDisabled("#go")) throw new Error("button stuck disabled");
  if (!(await page.innerText("#msg")).includes("0492 801 058")) throw new Error("no phone number in the failure");
  if (await page.isVisible("#sent")) throw new Error("confirmation showed after a failure");
  await ctx.close();
});

await browser.close();
server.close();
if (failures.length) { console.log("\n" + failures.length + " failed"); process.exit(1); }
console.log("\nall passed");
