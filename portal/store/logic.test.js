const test = require("node:test");
const assert = require("node:assert/strict");
const WanderRules = require("../rules.js");
globalThis.WanderRules = WanderRules;
globalThis.WanderPackRules = require("../packrules.js");
const S = require("./logic.js");

const APP = "APP-TOKEN-0123456789abcdef";
const NOW = "2026-12-01T07:00:00+11:00"; // 1 Dec, 7 am Sydney
const FRESH = "2026-12-01T06:00:00+11:00";

// In-memory db with the same semantics as the Sheet adapter: reads return copies; writes replace; append adds a row.
function makeDb(env) {
  const tables = {};
  Object.keys(S.TABLES).forEach((t) => (tables[t] = []));
  const settings = Object.assign({ APP_TOKEN: APP }, env || {});
  let locked = 0;
  let keyCount = 0;
  return {
    tables,
    read: (t) => JSON.parse(JSON.stringify(tables[t])),
    write: (t, rows) => { tables[t] = JSON.parse(JSON.stringify(rows)); },
    append: (t, row) => { tables[t].push(JSON.parse(JSON.stringify(row))); },
    lock: (fn) => { locked += 1; try { return fn(); } finally { locked -= 1; } },
    env: (name) => settings[name],
    newKey: () => "NEWKEY" + String(++keyCount).padStart(3, "0") + "abcdefghijklmnopqrstuvwxyz0123456789",
  };
}

function publish(db, over = {}) {
  const snapshot = Object.assign({
    asOf: FRESH,
    clients: [
      { token: "TOKEN-ALEX-0000000000000001", firstName: "Alex", referralCode: "K7M2-QXTP" },
      { token: "TOKEN-SAM-00000000000000002", firstName: "Sam", referralCode: "H4BC-7WDR" },
    ],
    bookings: [
      { id: "bk-101", clientToken: "TOKEN-ALEX-0000000000000001", status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00",
        people: 20, hours: 3, address: "1 Main Street, Tea Gardens", total: 619, outOfHoursFee: 0, requestId: "" },
    ],
    busy: [{ date: "2026-12-05", startTime: "09:00", endTime: "12:00" }],
    credits: [{ clientToken: "TOKEN-ALEX-0000000000000001", kind: "referral", label: "10% off your next booking", expiresAt: "2027-11-13" }],
  }, over);
  return S.publish(db, APP, snapshot, NOW);
}

const hold = (token, requestId, date, startTime) => ({
  k: token, kind: "hold", requestId, date, startTime, people: 20, hours: 3, address: "3 Lake Road, Tea Gardens",
});

test("publish needs the app token, and a short or wrong token is refused", () => {
  const db = makeDb();
  assert.deepEqual(S.publish(db, "wrong", { asOf: FRESH }, NOW), { ok: false, error: "not-allowed" });
  const short = makeDb({ APP_TOKEN: "short" });
  assert.deepEqual(S.publish(short, "short", { asOf: FRESH }, NOW), { ok: false, error: "not-allowed" });
});

test("a publish replaces clients, bookings, busy times and credits, and is safe to send again", () => {
  const db = makeDb();
  assert.equal(publish(db).ok, true);
  assert.equal(publish(db).ok, true);
  assert.equal(db.tables.clients.length, 2);
  assert.equal(db.tables.bookings.length, 1);
  assert.equal(db.tables.busy.length, 1);
});

test("two clients cannot hold the same slot: the second is asked of Sam, not given it", () => {
  const db = makeDb();
  publish(db);
  const first = S.request(db, hold("TOKEN-SAM-00000000000000002", "req-sam-1", "2026-12-12", "09:00"), NOW);
  assert.equal(first.outcome, "held");
  const second = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-alex-1", "2026-12-12", "10:00"), NOW);
  assert.equal(second.outcome, "requested");
  assert.equal(db.tables.holds.length, 1);
});

test("a hold that overlaps a published booking is requested, and a free one is held with a bookingId", () => {
  const db = makeDb();
  publish(db);
  assert.equal(S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-a", "2026-12-05", "10:00"), NOW).outcome, "requested");
  const ok = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-b", "2026-12-19", "09:00"), NOW);
  assert.equal(ok.outcome, "held");
  assert.equal(ok.bookingId, "hold-req-b");
  assert.equal(ok.replyWithinHours, 24);
});

test("stale or missing availability turns a hold into a request, never an automatic yes", () => {
  const db = makeDb();
  publish(db);
  db.write("meta", []); // no as-of time at all
  const none = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-x", "2026-12-19", "09:00"), NOW);
  assert.equal(none.outcome, "requested");
  publish(db, { asOf: "2026-12-01T00:00:00+11:00" }); // seven hours before NOW
  const stale = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-y", "2026-12-19", "09:00"), NOW);
  assert.equal(stale.outcome, "requested");
  assert.equal(S.session(db, "TOKEN-ALEX-0000000000000001", NOW).stale, true);
});

test("Sydney time decides the notice: 7:30 am on the day is under 24 hours, a day ahead is not", () => {
  const db = makeDb();
  publish(db, { asOf: "2026-12-04T20:00:00Z" });
  const sameMorning = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-z1", "2026-12-05", "15:00"), "2026-12-04T20:30:00Z");
  assert.equal(sameMorning.outcome, "requested");
  const dayAhead = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-z2", "2026-12-20", "09:00"), "2026-12-04T20:30:00Z");
  assert.equal(dayAhead.outcome, "held");
});

test("a session returns only that client's data, never another client's name, token or referral code", () => {
  const db = makeDb();
  publish(db);
  S.request(db, hold("TOKEN-SAM-00000000000000002", "req-sam-2", "2026-12-19", "09:00"), NOW);
  const view = S.session(db, "TOKEN-ALEX-0000000000000001", NOW);
  assert.equal(view.ok, true);
  assert.equal(view.client.firstName, "Alex");
  assert.deepEqual(view.bookings.map((b) => b.id), ["bk-101"]);
  assert.equal(view.credits.length, 1);
  const text = JSON.stringify(view);
  assert.equal(text.includes("Sam"), false);
  assert.equal(text.includes("TOKEN-SAM"), false);
  assert.equal(text.includes("H4BC-7WDR"), false);
  assert.deepEqual(S.session(db, "unknown-token", NOW), { ok: false, error: "not-found" });
});

test("a resent request with the same requestId returns the same answer and writes nothing twice", () => {
  const db = makeDb();
  publish(db);
  const body = hold("TOKEN-ALEX-0000000000000001", "req-dup", "2026-12-19", "09:00");
  const first = S.request(db, body, NOW);
  const again = S.request(db, body, "2026-12-01T07:05:00+11:00");
  assert.deepEqual(again, first);
  assert.equal(db.tables.queue.length, 1);
  assert.equal(db.tables.holds.length, 1);
});

test("a change is applied when the slot is free, and only the owner can change a booking", () => {
  const db = makeDb();
  publish(db);
  const change = { k: "TOKEN-ALEX-0000000000000001", kind: "change", requestId: "req-c1", bookingId: "bk-101",
    date: "2026-12-05", startTime: "10:00", people: 20, hours: 3, address: "1 Main Street, Tea Gardens" };
  // Notice is more than 24 hours (1 Dec to 5 Dec), and the slot only overlaps the booking itself.
  const done = S.request(db, change, NOW);
  assert.equal(done.outcome, "applied");
  assert.equal(done.message, "Done. Your morning now starts at 10:00.");
  const notOwner = S.request(db, Object.assign({}, change, { k: "TOKEN-SAM-00000000000000002", requestId: "req-c2" }), NOW);
  assert.deepEqual(notOwner, { ok: false, error: "not-found" });
});

test("a change into a taken slot, or inside 24 hours, is requested rather than refused", () => {
  const db = makeDb();
  publish(db, { busy: [{ date: "2026-12-05", startTime: "09:00", endTime: "12:00" }, { date: "2026-12-05", startTime: "14:00", endTime: "17:00" }] });
  const taken = S.request(db, { k: "TOKEN-ALEX-0000000000000001", kind: "change", requestId: "req-c3", bookingId: "bk-101",
    date: "2026-12-05", startTime: "14:00", people: 20, hours: 3, address: "1 Main Street, Tea Gardens" }, NOW);
  assert.equal(taken.outcome, "requested");
  assert.equal(taken.message, "Requested: we will text you within 24 hours to confirm this.");
});

test("a cancellation is always asked of Sam, so the credit is confirmed before it is promised", () => {
  const db = makeDb();
  publish(db);
  const cancel = S.request(db, { k: "TOKEN-ALEX-0000000000000001", kind: "cancel", requestId: "req-k1", bookingId: "bk-101" }, NOW);
  assert.equal(cancel.outcome, "requested");
  assert.match(cancel.message, /We will confirm your credit within 24 hours/);
});

test("requests are checked before they are stored: a bad people count, hours or date writes nothing", () => {
  const db = makeDb();
  publish(db);
  const k = "TOKEN-ALEX-0000000000000001";
  assert.deepEqual(S.request(db, Object.assign(hold(k, "r1", "2026-12-19", "09:00"), { people: 0 }), NOW), { ok: false, error: "bad-people" });
  assert.deepEqual(S.request(db, Object.assign(hold(k, "r2", "2026-12-19", "09:00"), { hours: 7 }), NOW), { ok: false, error: "bad-hours" });
  assert.deepEqual(S.request(db, Object.assign(hold(k, "r3", "19/12/2026", "09:00"), {}), NOW), { ok: false, error: "bad-date-or-time" });
  assert.deepEqual(S.request(db, { k, kind: "bogus", requestId: "r4" }, NOW), { ok: false, error: "unknown-kind" });
  assert.equal(db.tables.queue.length, 0);
});

test("pending returns unacknowledged requests for Coffee Van; ack removes them; the hold stays until a publish lists it", () => {
  const db = makeDb();
  publish(db);
  S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-p1", "2026-12-19", "09:00"), NOW);
  assert.equal(S.pending(db, "wrong").error, "not-allowed");
  const got = S.pending(db, APP);
  assert.equal(got.items.length, 1);
  assert.equal(got.items[0].kind, "hold");
  assert.equal(got.items[0].date, "2026-12-19");
  assert.equal(got.items[0].clientToken, "TOKEN-ALEX-0000000000000001");

  assert.deepEqual(S.ack(db, APP, ["req-p1"]), { ok: true, acked: 1 });
  assert.equal(S.pending(db, APP).items.length, 0);
  assert.equal(db.tables.holds.length, 1, "the hold still blocks the van after the ack");

  publish(db, { bookings: [{ id: "bk-102", clientToken: "TOKEN-ALEX-0000000000000001", status: "held", date: "2026-12-19", startTime: "09:00",
    endTime: "12:00", people: 20, hours: 3, address: "3 Lake Road", total: 619, outOfHoursFee: 0, requestId: "req-p1" }] });
  assert.equal(db.tables.holds.length, 0, "a publish that lists the request removes its hold");
});

test("prices are refused until Coffee Van has published them, then served with the as-of time", () => {
  const db = makeDb();
  assert.deepEqual(S.prices(db), { ok: false, error: "not-published" });
  publish(db, { prices: { quotes: { 20: { 3: 619 } }, packs: {}, fees: { "06:00": { 3: 35 } } } });
  const p = S.prices(db);
  assert.equal(p.ok, true);
  assert.equal(p.quotes["20"]["3"], 619);
  assert.equal(p.asOf, FRESH);
});

// Sam, 16 Nov 2026: the 4-Pack has no bonus hours. Snapshots published before then still carry them; the store never serves them on.
test("a price table published with 4-Pack bonus fields (an old snapshot) is served without them, prices unchanged", () => {
  const db = makeDb();
  publish(db, { prices: { quotes: { 20: { 2: 458, 3: 619 } }, fees: {},
    packs: { 20: { 2: { price: 1832, bonusHours: 1.5, bonusValue: 241 }, 3: { price: 2476, bonusHours: 2, bonusValue: 322 } } } } });
  const p = S.prices(db);
  assert.equal(p.ok, true);
  assert.deepEqual(p.packs, { 20: { 2: { price: 1832 }, 3: { price: 2476 } } });
  assert.deepEqual(p.quotes, { 20: { 2: 458, 3: 619 } });
});

test("a price table published without bonus fields serves the same pack prices", () => {
  const db = makeDb();
  publish(db, { prices: { quotes: { 20: { 3: 619 } }, fees: {}, packs: { 20: { 3: { price: 2476 } } } } });
  assert.deepEqual(S.prices(db).packs, { 20: { 3: { price: 2476 } } });
});

test("a session never carries 4-Pack bonus hours, whatever the snapshot held", () => {
  const db = makeDb();
  publish(db, { prices: { quotes: { 20: { 3: 619 } }, fees: {}, packs: { 20: { 3: { price: 2476, bonusHours: 2, bonusValue: 322 } } } } });
  const s = S.session(db, ALEX, NOW);
  assert.equal(s.ok, true);
  assert.equal(s.pack === null || s.pack.bonusHours === undefined, true);
});

test("health reports the contract version, the as-of time and the stale threshold", () => {
  const db = makeDb();
  publish(db);
  const h = S.health(db, NOW);
  assert.equal(h.ok, true);
  assert.equal(h.contractVersion, 1);
  assert.equal(h.staleAfterHours, 6);
  assert.equal(h.asOf, FRESH);
});

test("the session carries the quote Coffee Van published for the client, and nothing for a client without one", () => {
  const db = makeDb();
  publish(db, { clients: [
    { token: "TOKEN-ALEX-0000000000000001", firstName: "Alex", referralCode: "K7M2-QXTP",
      quote: { date: "2026-12-12", startTime: "09:00", people: 20, hours: 3, address: "3 Lake Road", total: 619, fee: 0 } },
    { token: "TOKEN-SAM-00000000000000002", firstName: "Sam", referralCode: "H4BC-7WDR" },
  ] });
  assert.equal(S.session(db, "TOKEN-ALEX-0000000000000001", NOW).quote.total, 619);
  assert.equal(S.session(db, "TOKEN-SAM-00000000000000002", NOW).quote, null);
});

test("funnel events are stored for a known client, only for listed types, and refused otherwise", () => {
  const db = makeDb();
  publish(db);
  assert.deepEqual(S.event(db, { k: "TOKEN-ALEX-0000000000000001", type: "upgrade-shown", data: { price: 1832 } }, NOW), { ok: true });
  assert.equal(S.event(db, { k: "TOKEN-ALEX-0000000000000001", type: "made-up" }, NOW).error, "unknown-event");
  assert.equal(S.event(db, { k: "nobody", type: "view" }, NOW).error, "not-found");
  assert.equal(db.tables.events.length, 1);
  assert.equal(db.tables.events[0].type, "upgrade-shown");
});

test("the session carries only that client's referrals, by first name", () => {
  const db = makeDb();
  publish(db, { clients: [
    { token: "TOKEN-ALEX-0000000000000001", firstName: "Alex", referralCode: "K7M2-QXTP", referrals: [{ firstName: "Jo", status: "booked" }] },
    { token: "TOKEN-SAM-00000000000000002", firstName: "Sam", referralCode: "H4BC-7WDR", referrals: [{ firstName: "Pat", status: "completed" }] },
  ] });
  const alex = S.session(db, "TOKEN-ALEX-0000000000000001", NOW);
  assert.deepEqual(alex.referrals, [{ firstName: "Jo", status: "booked" }]);
  assert.equal(JSON.stringify(alex).includes("Pat"), false);
});

test("referrals keep a first name and a status and nothing else; any other status is dropped", () => {
  const db = makeDb();
  publish(db, { clients: [{ token: "TOKEN-ALEX-0000000000000001", firstName: "Alex", referralCode: "K7M2-QXTP", referrals: [
    { firstName: "Jo", status: "completed", email: "jo@example.com", surname: "Lee" },
    { firstName: "Ghost", status: "weird" },
    { firstName: "x".repeat(60), status: "booked" },
  ] }] });
  const view = S.session(db, "TOKEN-ALEX-0000000000000001", NOW);
  assert.deepEqual(view.referrals[0], { firstName: "Jo", status: "completed" });
  assert.equal(view.referrals.length, 2);
  assert.equal(view.referrals[1].firstName.length, 40);
  assert.equal(JSON.stringify(view).includes("jo@example.com"), false);
});

test("a client with no referrals gets an empty list", () => {
  const db = makeDb();
  publish(db);
  assert.deepEqual(S.session(db, "TOKEN-ALEX-0000000000000001", NOW).referrals, []);
});

test("a held date shows in the session at once as the client's own held booking, with the price they were shown", () => {
  const db = makeDb();
  publish(db);
  const held = S.request(db, Object.assign(hold("TOKEN-ALEX-0000000000000001", "req-v1", "2026-12-19", "09:00"), { shownTotal: 654, shownFee: 35 }), NOW);
  assert.equal(held.outcome, "held");
  const mine = S.session(db, "TOKEN-ALEX-0000000000000001", NOW).bookings.filter((b) => b.id === "hold-req-v1");
  assert.equal(mine.length, 1);
  assert.deepEqual({ status: mine[0].status, date: mine[0].date, startTime: mine[0].startTime, total: mine[0].total, fee: mine[0].outOfHoursFee },
    { status: "held", date: "2026-12-19", startTime: "09:00", total: 619, fee: 35 });
});

test("another client's hold never appears in this client's session", () => {
  const db = makeDb();
  publish(db);
  S.request(db, hold("TOKEN-SAM-00000000000000002", "req-v2", "2026-12-19", "09:00"), NOW);
  assert.equal(S.session(db, "TOKEN-ALEX-0000000000000001", NOW).bookings.some((b) => b.id === "hold-req-v2"), false);
});

test("a hold that is only asked of Sam is shown as pending, not as a booking", () => {
  const db = makeDb();
  publish(db);
  const asked = S.request(db, hold("TOKEN-ALEX-0000000000000001", "req-v3", "2026-12-05", "10:00"), NOW); // overlaps the published booking
  assert.equal(asked.outcome, "requested");
  const view = S.session(db, "TOKEN-ALEX-0000000000000001", NOW);
  assert.equal(view.bookings.some((b) => b.id === "hold-req-v3"), false);
  assert.equal(view.pending.some((p) => p.id === "req-v3"), true);
});

test("an applied change shows its new time on the booking until Coffee Van publishes it", () => {
  const db = makeDb();
  publish(db);
  const change = { k: "TOKEN-ALEX-0000000000000001", kind: "change", requestId: "req-v4", bookingId: "bk-101",
    date: "2026-12-05", startTime: "10:00", people: 20, hours: 3, address: "1 Main Street, Tea Gardens" };
  assert.equal(S.request(db, change, NOW).outcome, "applied");
  const booking = S.session(db, "TOKEN-ALEX-0000000000000001", NOW).bookings.filter((b) => b.id === "bk-101");
  assert.equal(booking.length, 1);
  assert.equal(booking[0].startTime, "10:00");
  assert.equal(booking[0].endTime, "13:00");
});


// ---- Free times, hold clean-up and store errors (client feedback, 14 Nov 2026) ----
const ALEX = "TOKEN-ALEX-0000000000000001";
const SAM = "TOKEN-SAM-00000000000000002";
const TIMES = [];
for (let m = 6 * 60; m <= 18 * 60; m += 30) TIMES.push(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"));

test("availability lists the start times a hold would be given, and the notice rule starts tomorrow morning", () => {
  const db = makeDb();
  publish(db);
  const res = S.availability(db, { k: ALEX, hours: 3 }, NOW);
  assert.equal(res.ok, true);
  assert.equal(res.stale, false);
  assert.deepEqual(res.window, { from: "2026-12-01", through: "2027-01-29" });
  // Booked 09:00 to 12:00 on 5 Dec, with an hour either side for the van, and trading closes at 16:00: one start remains.
  assert.deepEqual(res.days["2026-12-05"], ["13:00"]);
  // A free day offers every start whose 3 hours end by 16:00: 07:00 to 13:00.
  assert.equal(res.days["2026-12-06"].length, 13);
  assert.equal(res.days["2026-12-06"][0], "07:00");
  assert.equal(res.days["2026-12-06"][12], "13:00");
  // 7 am on 1 Dec is "now": a start tomorrow at 06:00 is 23 hours away, so the first free start is 07:00.
  assert.equal(res.days["2026-12-02"][0], "07:00");
  assert.equal(res.days["2026-12-01"], undefined, "today is inside 24 hours");
});

test("a time the store lists as free is held when the client asks for it, and a time it leaves out is not", () => {
  for (const hours of [2, 6]) {
    for (const date of ["2026-12-02", "2026-12-05", "2026-12-06"]) {
      const listed = S.availability((() => { const d = makeDb(); publish(d); return d; })(), { k: ALEX, hours }, NOW).days[date] || [];
      for (const time of TIMES) {
        const db = makeDb();
        publish(db);
        const outcome = S.request(db, Object.assign(hold(SAM, "probe", date, time), { hours }), NOW).outcome;
        assert.equal(outcome === "held", listed.indexOf(time) >= 0, `${date} ${time} for ${hours}h: listed=${listed.indexOf(time) >= 0}, outcome=${outcome}`);
      }
    }
  }
});

test("availability claims nothing is free when the published availability is stale", () => {
  const db = makeDb();
  publish(db);
  const res = S.availability(db, { k: ALEX, hours: 3 }, "2026-12-02T09:00:00+11:00"); // 27 hours after it was published
  assert.equal(res.ok, true);
  assert.equal(res.stale, true);
  assert.deepEqual(res.days, {});
});

test("availability counts holds still waiting for Coffee Van, so a slot another client just took is not offered", () => {
  const db = makeDb();
  publish(db);
  assert.equal(S.availability(db, { k: ALEX, hours: 3 }, NOW).days["2026-12-19"].indexOf("09:00") >= 0, true);
  S.request(db, hold(SAM, "req-taken", "2026-12-19", "09:00"), NOW);
  const after = S.availability(db, { k: ALEX, hours: 3 }, NOW).days["2026-12-19"];
  assert.equal(after.indexOf("09:00"), -1);
  assert.equal(after.indexOf("10:00"), -1);
  assert.equal(after.indexOf("13:00") >= 0, true);
});

test("availability for a change leaves the client's own booking out, and nobody else's", () => {
  const db = makeDb();
  publish(db);
  const own = S.availability(db, { k: ALEX, hours: 3, bookingId: "bk-101" }, NOW).days["2026-12-05"];
  assert.equal(own.length, 13, "with her own booking out of the way the whole trading day is free");
  const other = S.availability(db, { k: SAM, hours: 3, bookingId: "bk-101" }, NOW).days["2026-12-05"];
  assert.equal(other.length, 1, "another client's booking id changes nothing for them");
});

test("availability needs a client token and sensible hours", () => {
  const db = makeDb();
  publish(db);
  assert.deepEqual(S.availability(db, { k: "nope", hours: 3 }, NOW), { ok: false, error: "not-found" });
  assert.deepEqual(S.availability(db, { k: ALEX, hours: 7 }, NOW), { ok: false, error: "bad-hours" });
  assert.deepEqual(S.availability(db, { k: ALEX }, NOW), { ok: false, error: "bad-hours" });
});

test("availability is quick enough for a phone to wait on: 60 days answers well inside a second", () => {
  const db = makeDb();
  publish(db);
  const started = Date.now();
  S.availability(db, { k: ALEX, hours: 6 }, NOW);
  assert.ok(Date.now() - started < 1000, "took " + (Date.now() - started) + " ms");
});

test("an acknowledged hold is dropped by the next publish even when Coffee Van did not book it, so the slot is free again", () => {
  const db = makeDb();
  publish(db);
  assert.equal(S.request(db, hold(ALEX, "req-h1", "2026-12-19", "09:00"), NOW).outcome, "held");
  assert.equal(S.request(db, hold(SAM, "req-h2", "2026-12-19", "09:00"), NOW).outcome, "requested", "blocked while the hold waits");
  S.ack(db, APP, ["req-h1"]);
  assert.equal(db.tables.holds.length, 1, "the ack alone opens no gap");
  publish(db); // Coffee Van's next publish: it did not make a booking of req-h1
  assert.equal(db.tables.holds.length, 0);
  assert.equal(S.request(db, hold(SAM, "req-h3", "2026-12-19", "09:00"), NOW).outcome, "held", "the slot is free");
});

test("a hold nobody has acknowledged survives a publish that does not list it", () => {
  const db = makeDb();
  publish(db);
  S.request(db, hold(ALEX, "req-h4", "2026-12-19", "09:00"), NOW);
  publish(db);
  assert.equal(db.tables.holds.length, 1);
});

test("a change the store applied and Coffee Van refused goes back to the original time, and the new slot is free", () => {
  const db = makeDb();
  publish(db);
  const change = { k: ALEX, kind: "change", requestId: "req-c1", bookingId: "bk-101", date: "2026-12-19", startTime: "09:00", people: 20, hours: 3, address: "1 Main Street, Tea Gardens" };
  assert.equal(S.request(db, change, NOW).outcome, "applied");
  assert.equal(S.session(db, ALEX, NOW).bookings.filter((b) => b.id === "bk-101")[0].date, "2026-12-19");
  S.ack(db, APP, ["req-c1"]);
  publish(db); // the booking is still on 5 Dec in Coffee Van's data
  const view = S.session(db, ALEX, NOW).bookings.filter((b) => b.id === "bk-101")[0];
  assert.equal(view.date, "2026-12-05");
  assert.equal(S.request(db, hold(SAM, "req-c2", "2026-12-19", "09:00"), NOW).outcome, "held");
});

test("a publish drops holds whose date has passed", () => {
  const db = makeDb();
  publish(db);
  db.tables.holds.push({ requestId: "old", id: "hold-old", clientToken: ALEX, date: "2026-11-20", startTime: "09:00", endTime: "12:00", people: 20, hours: 3, address: "", total: 0, outOfHoursFee: 0, createdAt: "2026-11-10T00:00:00Z" });
  publish(db);
  assert.equal(db.tables.holds.length, 0);
});

test("a store error is mailed to its owner at most once an hour, and the mail carries no client data", () => {
  const first = S.failureAlert("", "request", "Exception: Lock timeout", NOW);
  assert.equal(first.send, true);
  assert.match(first.subject, /Wander Customer Portal/);
  assert.match(first.body, /request/);
  assert.match(first.body, /Lock timeout/);
  assert.equal(first.lastAlertAt, NOW);
  const soon = S.failureAlert(first.lastAlertAt, "session", "Exception: again", "2026-12-01T07:30:00+11:00");
  assert.equal(soon.send, false);
  assert.equal(soon.lastAlertAt, first.lastAlertAt);
  const later = S.failureAlert(first.lastAlertAt, "session", "Exception: again", "2026-12-01T08:01:00+11:00");
  assert.equal(later.send, true);
  const long = S.failureAlert("", "request", "x".repeat(2000), NOW);
  assert.ok(long.body.length < 1000);
});

test("a time the store lists free for a change is applied when the client asks, and a time it leaves out is requested", () => {
  for (const date of ["2026-12-02", "2026-12-05", "2026-12-06"]) {
    const base = makeDb();
    publish(base);
    const listed = S.availability(base, { k: ALEX, hours: 3, bookingId: "bk-101" }, NOW).days[date] || [];
    for (const time of TIMES) {
      const db = makeDb();
      publish(db);
      const change = { k: ALEX, kind: "change", requestId: "probe", bookingId: "bk-101", date, startTime: time, people: 20, hours: 3, address: "1 Main Street, Tea Gardens" };
      const outcome = S.request(db, change, NOW).outcome;
      assert.equal(outcome === "applied", listed.indexOf(time) >= 0, `${date} ${time}: listed=${listed.indexOf(time) >= 0}, outcome=${outcome}`);
    }
  }
});

test("a hold outside the trading hours is asked of Sam and says why, and nothing outside the hours is ever listed free", () => {
  const db = makeDb();
  publish(db);
  const late = S.request(db, hold(ALEX, "req-late", "2026-12-12", "14:00"), NOW); // 14:00 to 17:00
  assert.equal(late.outcome, "requested");
  const queued = db.tables.queue.filter((q) => q.id === "req-late")[0];
  assert.deepEqual(JSON.parse(queued.payload).request.reasons, ["outside our usual hours (7 am to 4 pm)"]);
  const days = S.availability(db, { k: ALEX, hours: 3 }, NOW).days;
  Object.keys(days).forEach((d) => days[d].forEach((t) => {
    assert.ok(t >= "07:00" && t <= "13:00", d + " " + t + " is outside the trading hours for a 3 hour morning");
  }));
});

test("the credits Coffee Van applied to a booking, the amount due and the referral offer reach the client's session", () => {
  const db = makeDb();
  const reward = { referrerPercent: 10, friendPercent: 10, captainEvery: 3, captainFreeHours: 2 };
  publish(db, {
    reward,
    bookings: [{ id: "bk-101", clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
      address: "1 Main Street, Tea Gardens", total: 619, outOfHoursFee: 0, requestId: "", discount: 62, amountDue: 557, bonusHours: 2,
      creditsApplied: ["10% off your first morning", "2 free hours (Team Captain)"] }],
  });
  const view = S.session(db, ALEX, NOW);
  assert.deepEqual(view.reward, reward);
  const b = view.bookings[0];
  assert.deepEqual({ discount: b.discount, amountDue: b.amountDue, bonusHours: b.bonusHours, creditsApplied: b.creditsApplied },
    { discount: 62, amountDue: 557, bonusHours: 2, creditsApplied: ["10% off your first morning", "2 free hours (Team Captain)"] });
});

test("a booking with no credits owes its price, and the offer is null before the first publish that carries it", () => {
  const db = makeDb();
  publish(db);
  const view = S.session(db, ALEX, NOW);
  assert.equal(view.reward, null);
  const b = view.bookings[0];
  assert.deepEqual({ discount: b.discount, amountDue: b.amountDue, bonusHours: b.bonusHours, creditsApplied: b.creditsApplied },
    { discount: 0, amountDue: 619, bonusHours: 0, creditsApplied: [] });
});

test("a held date shows at once with its price as the amount due and no credit yet", () => {
  const db = makeDb();
  publish(db);
  S.request(db, Object.assign(hold(ALEX, "req-due", "2026-12-19", "09:00"), { shownTotal: 654, shownFee: 35 }), NOW);
  const b = S.session(db, ALEX, NOW).bookings.filter((x) => x.id === "hold-req-due")[0];
  assert.deepEqual({ discount: b.discount, amountDue: b.amountDue, creditsApplied: b.creditsApplied }, { discount: 0, amountDue: 654, creditsApplied: [] });
});

test("a published credit keeps its kind, so a friend's gift and a captain reward reach the page", () => {
  const db = makeDb();
  publish(db, { credits: [
    { clientToken: ALEX, kind: "friend", label: "10% off your first morning", expiresAt: "2027-11-13" },
    { clientToken: ALEX, kind: "captain", label: "2 free hours on your next booking", expiresAt: "2027-11-13" },
    { clientToken: ALEX, kind: "bogus", label: "x", expiresAt: "2027-11-13" },
  ] });
  const kinds = S.session(db, ALEX, NOW).credits.map((c) => c.kind);
  assert.deepEqual(kinds, ["friend", "captain"]);
});

// ---- The funnel Sam looks at ----
test("the funnel counts what clients did on the page in the last days, by type and by screen, and identifies nobody", () => {
  const db = makeDb();
  publish(db);
  const at = (day) => `2026-11-${day}T01:00:00.000Z`;
  const add = (time, type, data) => db.tables.events.push({ time, type, data: JSON.stringify(data || {}) });
  add(at("20"), "view", { v: "held" }); add(at("20"), "view", { v: "held" }); add(at("21"), "view", { v: "pick" });
  add(at("20"), "cta", { v: "held" }); add(at("21"), "cta", { v: "hold" });
  add(at("20"), "booked", { outcome: "held" }); add(at("20"), "upgrade-shown", {}); add(at("20"), "upgrade-declined", {});
  add("2026-09-01T01:00:00.000Z", "view", { v: "held" }); // far too old
  const res = S.funnel(db, APP, "2026-12-01T07:00:00+11:00", 30);
  assert.equal(res.ok, true);
  assert.equal(res.days, 30);
  assert.equal(res.since, "2026-11-02"); // 30 days including today
  assert.equal(res.events, 8);
  assert.deepEqual(res.totals, { view: 3, cta: 2, "upgrade-shown": 1, "upgrade-accepted": 0, "upgrade-declined": 1, booked: 1, calendar: 0, "referral-shared": 0 });
  assert.deepEqual(res.views, { held: 2, pick: 1 });
  assert.deepEqual(res.ctas, { held: 1, hold: 1 });
  assert.equal(JSON.stringify(res).includes("TOKEN"), false);
});

test("the funnel is for the app token only, takes 1 to 90 days, and an empty store answers zeros", () => {
  const db = makeDb();
  publish(db);
  assert.deepEqual(S.funnel(db, "wrong", NOW, 30), { ok: false, error: "not-allowed" });
  assert.deepEqual(S.funnel(db, ALEX, NOW, 30), { ok: false, error: "not-allowed" }, "a client's token is not the app token");
  assert.equal(S.funnel(db, APP, NOW, 0).days, 30, "a bad length falls back to the default");
  assert.equal(S.funnel(db, APP, NOW, 500).days, 90);
  const empty = S.funnel(db, APP, NOW, 7);
  assert.equal(empty.events, 0);
  assert.equal(empty.totals.view, 0);
  assert.deepEqual(empty.views, {});
});

// ---- The Office Club card ----
test("a member's Office Club card reaches their session, and nobody else's", () => {
  const db = makeDb();
  publish(db, { clients: [
    { token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", club: { month: "2026-12", used: 2, perMonth: 4 } },
    { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR" },
  ] });
  assert.deepEqual(S.session(db, ALEX, NOW).club, { month: "2026-12", used: 2, perMonth: 4 });
  assert.equal(S.session(db, SAM, NOW).club, null);
});

test("the card keeps only numbers and a month, and a malformed one is dropped", () => {
  const db = makeDb();
  publish(db, { clients: [
    { token: ALEX, firstName: "Alex", referralCode: "A", club: { month: "2026-12", used: "3", perMonth: 4, extra: "x@y.z" } },
    { token: SAM, firstName: "Sam", referralCode: "B", club: { month: "December", used: 1, perMonth: 4 } },
  ] });
  assert.deepEqual(S.session(db, ALEX, NOW).club, { month: "2026-12", used: 3, perMonth: 4 });
  assert.equal(S.session(db, SAM, NOW).club, null);
});

test("a credit or an amount with cents survives the store exactly", () => {
  const db = makeDb();
  publish(db, { bookings: [{ id: "bk-101", clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
    address: "x", total: 619, outOfHoursFee: 0, requestId: "", discount: 61.9, amountDue: 557.1, bonusHours: 0, creditsApplied: ["10% off"] }] });
  const b = S.session(db, ALEX, NOW).bookings[0];
  assert.deepEqual([b.discount, b.amountDue], [61.9, 557.1]);
});

// ---- The price table is bigger than one spreadsheet cell (50,000 characters) ----
test("a price table bigger than one spreadsheet cell is stored in pieces, and comes back whole", () => {
  const db = makeDb();
  const prices = { asOf: FRESH, quotes: {}, packs: {}, fees: {} };
  for (let p = 1; p <= 200; p++) {
    prices.quotes[p] = {}; prices.packs[p] = {};
    for (const h of [2, 3, 4, 5, 6]) {
      prices.quotes[p][h] = p * 10 + h;
      prices.packs[p][h] = { price: 4 * (p * 10 + h) };
    }
  }
  for (let m = 0; m < 24 * 60; m += 30) {
    const key = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    prices.fees[key] = { 2: 35, 3: 35, 4: 35, 5: 35, 6: 35 };
  }
  prices.pad = "x".repeat(20000); // the 4-Pack bonus fields no longer fatten the table, so pad it past one cell
  assert.ok(JSON.stringify(prices).length > 50000, "the table is over one cell's limit");
  assert.equal(S.publish(db, APP, { asOf: FRESH, clients: [], bookings: [], busy: [], credits: [], prices }, NOW).ok, true);
  const pieces = db.tables.meta.filter((r) => r.key.startsWith("prices"));
  assert.ok(pieces.length >= 2, "split into more than one row");
  for (const piece of pieces) assert.ok(String(piece.value).length <= 45000, "every piece fits in a cell");
  const back = S.prices(db);
  assert.equal(back.ok, true);
  assert.deepEqual(back.quotes, prices.quotes);
  assert.deepEqual(back.packs, prices.packs);
  assert.deepEqual(back.fees, prices.fees);
});

test("a later publish replaces the old price pieces, and a smaller table leaves no stale pieces behind", () => {
  const db = makeDb();
  const big = { asOf: FRESH, quotes: { 1: { 2: "x".repeat(60000) } }, packs: {}, fees: {} };
  publish(db, { prices: big });
  publish(db, { prices: { asOf: FRESH, quotes: { 1: { 2: 10 } }, packs: {}, fees: {} } });
  assert.deepEqual(S.prices(db).quotes, { 1: { 2: 10 } });
  assert.ok(db.tables.meta.filter((r) => r.key.startsWith("prices")).every((r) => String(r.value).length <= 45000));
});

test("the store works out the distance itself: a far suburb is requested, and a client-sent distance of 0 changes nothing", () => {
  const db = makeDb();
  publish(db);
  const far = { ...hold("TOKEN-ALEX-0000000000000001", "req-far", "2026-12-19", "09:00"), address: "5 Beach Road, Forster", travelKm: 0 };
  assert.equal(S.request(db, far, NOW).outcome, "requested");
  const near = { ...hold("TOKEN-ALEX-0000000000000001", "req-near", "2026-12-19", "09:00"), address: "5 Beach Road", suburb: "tea-gardens", travelKm: 500 };
  assert.equal(S.request(db, near, NOW).outcome, "held", "the picked suburb decides; a number the page sends is ignored");
});

test("a hold with no suburb and no known place in the address is requested, not held", () => {
  const db = makeDb();
  publish(db);
  assert.equal(S.request(db, { ...hold("TOKEN-ALEX-0000000000000001", "req-x", "2026-12-19", "09:00"), address: "" }, NOW).outcome, "requested");
  assert.equal(S.request(db, { ...hold("TOKEN-ALEX-0000000000000001", "req-y", "2026-12-20", "09:00"), address: "1 Road, Wyong", suburb: "other" }, NOW).outcome, "requested");
});

const newhold = (over = {}) => ({
  requestId: "nh-1", name: "Jo Park", phone: "0400 111 222", email: "Jo@Example.com", date: "2026-12-19", startTime: "09:00",
  people: 20, hours: 3, suburb: "tea-gardens", address: "5 Beach Road", shownTotal: 619, shownFee: 0, source: "instagram", ...over,
});

test("a new client's request that fits the rules is held, and they get their own private key", () => {
  const db = makeDb();
  publish(db);
  const r = S.newHold(db, newhold(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.outcome, "held");
  assert.ok(r.key.length >= 32);
  assert.equal(db.tables.holds.length, 1);
  assert.equal(db.tables.holds[0].clientToken, r.key);
  const q = db.tables.queue.filter((x) => x.kind === "newhold");
  assert.equal(q.length, 1);
  assert.equal(JSON.parse(q[0].payload).request.email, "jo@example.com");
  const sess = S.session(db, r.key, NOW);
  assert.equal(sess.ok, true);
  assert.equal(sess.client.firstName, "Jo");
  assert.equal(sess.bookings[0].status, "held");
});

test("a far suburb, a taken slot and an unknown place are requested, never held, and still get a key and reach Sam", () => {
  const db = makeDb();
  publish(db);
  assert.equal(S.newHold(db, newhold({ requestId: "a", suburb: "forster" }), NOW).outcome, "requested");
  assert.equal(S.newHold(db, newhold({ requestId: "b", suburb: "other", email: "b@example.com" }), NOW).outcome, "requested");
  assert.equal(S.newHold(db, newhold({ requestId: "c", email: "c@example.com" }), NOW).outcome, "held");
  const taken = S.newHold(db, newhold({ requestId: "d", email: "d@example.com", startTime: "10:00" }), NOW);
  assert.equal(taken.outcome, "requested");
  assert.equal(db.tables.holds.length, 1);
  assert.equal(db.tables.queue.filter((x) => x.kind === "newhold").length, 4);
  assert.ok(taken.key && S.session(db, taken.key, NOW).ok);
});

test("a prepaid contract enquiry is requested, never held, so it does not block the van; the package reaches Sam", () => {
  const db = makeDb();
  publish(db);
  const r = S.newHold(db, newhold({ requestId: "ct-1", email: "ct@example.com", package: "Prepaid contract 6 months" }), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.outcome, "requested");
  assert.equal(db.tables.holds.length, 0);
  const q = db.tables.queue.filter((x) => x.kind === "newhold");
  assert.equal(JSON.parse(q[0].payload).request.package, "Prepaid contract 6 months");
  assert.ok(r.key && S.session(db, r.key, NOW).ok);
  // an ordinary single morning at the same time is still held
  assert.equal(S.newHold(db, newhold({ requestId: "ct-2", email: "ct2@example.com", package: "Single morning" }), NOW).outcome, "held");
});

test("a bad request writes nothing: no name, a short phone, a bad email, bad people, a bad date", () => {
  const db = makeDb();
  publish(db);
  for (const bad of [{ name: "" }, { phone: "123" }, { email: "nope" }, { people: 0 }, { date: "5/12/2026" }, { requestId: "" }]) {
    assert.equal(S.newHold(db, newhold(bad), NOW).ok, false);
  }
  assert.equal(db.tables.queue.length, 0);
  assert.equal(db.tables.newclients.length, 0);
});

test("a bot that fills the hidden box stores nothing", () => {
  const db = makeDb();
  publish(db);
  const r = S.newHold(db, newhold({ website: "http://spam.example" }), NOW);
  assert.deepEqual([r.ok, r.outcome, r.key], [true, "requested", undefined]);
  assert.equal(db.tables.queue.length, 0);
});

test("a resend of the same request id returns the same answer and key, and writes once", () => {
  const db = makeDb();
  publish(db);
  const first = S.newHold(db, newhold(), NOW);
  const again = S.newHold(db, newhold(), NOW);
  assert.deepEqual(again, first);
  assert.equal(db.tables.holds.length, 1);
  assert.equal(db.tables.queue.length, 1);
});

test("one email can make three new requests a day, not a fourth", () => {
  const db = makeDb();
  publish(db);
  for (const id of ["r1", "r2", "r3"]) assert.equal(S.newHold(db, newhold({ requestId: id, date: "2026-12-2" + id.slice(1) }), NOW).ok, true);
  assert.deepEqual(S.newHold(db, newhold({ requestId: "r4", date: "2026-12-24" }), NOW), { ok: false, error: "too-many" });
});

test("the new client's key keeps working across publishes until Coffee Van lists that client, then the provisional row goes", () => {
  const db = makeDb();
  publish(db);
  const r = S.newHold(db, newhold(), NOW);
  publish(db); // the app has not imported the request yet: its snapshot lacks this client
  assert.equal(S.session(db, r.key, NOW).ok, true);
  assert.equal(db.tables.newclients.length, 1);
  publish(db, { clients: [{ token: r.key, firstName: "Jo", referralCode: "J1" }] });
  assert.equal(db.tables.newclients.length, 0);
  assert.equal(S.session(db, r.key, NOW).ok, true);
});

test("the app is handed the new client's details with the request, and the key", () => {
  const db = makeDb();
  publish(db);
  const r = S.newHold(db, newhold(), NOW);
  const items = S.pending(db, APP).items.filter((i) => i.kind === "newhold");
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].clientToken, items[0].name, items[0].email, items[0].suburb, items[0].decision], [r.key, "Jo Park", "jo@example.com", "tea-gardens", "held"]);
});

test("open times need no token and list what a hold would be given, the same as a signed-in client's list", () => {
  const db = makeDb();
  publish(db);
  const open = S.openTimes(db, { hours: 3 }, NOW);
  const signedIn = S.availability(db, { k: "TOKEN-ALEX-0000000000000001", hours: 3 }, NOW);
  assert.equal(open.ok, true);
  assert.deepEqual(open.days, signedIn.days);
  assert.equal(S.openTimes(db, { hours: 9 }, NOW).error, "bad-hours");
});

test("a Square pay link and the paid flag reach the client's session, and a link that is not a Square address does not", () => {
  const db = makeDb();
  const base = { clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
    address: "1 Main Street, Tea Gardens", total: 619, outOfHoursFee: 0, requestId: "", discount: 0, amountDue: 619, bonusHours: 0, creditsApplied: [] };
  publish(db, { bookings: [
    Object.assign({ id: "bk-1", payLink: "https://square.link/u/abc123" }, base),
    Object.assign({ id: "bk-2", payLink: "https://evil.example/pay", paid: true }, base),
    Object.assign({ id: "bk-3" }, base),
  ] });
  const view = S.session(db, ALEX, NOW);
  const by = (id) => view.bookings.find((b) => b.id === id);
  assert.deepEqual([by("bk-1").payLink, by("bk-1").paid], ["https://square.link/u/abc123", false]);
  assert.deepEqual([by("bk-2").payLink, by("bk-2").paid], ["", true]);
  assert.deepEqual([by("bk-3").payLink, by("bk-3").paid], ["", false]);
});

// ---- extras: the logo on the foam, added and removed on the page ------------------------------------------------------------

const MENU = [{ key: "logo-foam", label: "Logo on the foam", blurb: "Your logo in cocoa on every flat white and latte.", price: 89 }];
// A confirmed $619 morning that the app has published with the extras menu on, and one with a 10% credit already taken.
function publishWithMenu(db, over = {}) {
  return publish(db, Object.assign({
    bookings: [
      { id: "bk-101", clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
        address: "1 Main Street, Tea Gardens", total: 619, outOfHoursFee: 0, requestId: "", amountDue: 619, extras: [], extrasMenu: MENU,
        payLink: "https://square.link/u/abc123" },
      { id: "bk-102", clientToken: ALEX, status: "held", date: "2026-12-12", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
        address: "2 Lake Road", total: 619, outOfHoursFee: 0, requestId: "", discount: 61.9, amountDue: 557.1, creditsApplied: ["10% off"], extrasMenu: MENU },
      { id: "bk-103", clientToken: ALEX, status: "cancelled", date: "2026-12-20", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
        address: "3 Road", total: 619, outOfHoursFee: 0, requestId: "", amountDue: 619, extrasMenu: MENU },
      { id: "bk-104", clientToken: ALEX, status: "confirmed", date: "2026-12-22", startTime: "09:00", endTime: "12:00", people: 50, hours: 3,
        address: "4 Road", total: 1000, outOfHoursFee: 0, requestId: "", amountDue: 1000 },
      { id: "bk-201", clientToken: SAM, status: "confirmed", date: "2026-12-06", startTime: "09:00", endTime: "12:00", people: 20, hours: 3,
        address: "5 Road", total: 619, outOfHoursFee: 0, requestId: "", amountDue: 619, extrasMenu: MENU },
    ],
  }, over));
}
const extraBody = (over = {}) => Object.assign({ k: ALEX, bookingId: "bk-101", key: "logo-foam", op: "add" }, over);
const bookingOf = (db, id, token = ALEX) => S.session(db, token, NOW).bookings.find((b) => b.id === id);

test("extras: the bookings table has columns for the menu and the chosen extras, after the old ones so a sheet keeps its header refresh", () => {
  const cols = S.TABLES.bookings;
  assert.deepEqual(cols.slice(-3), ["extrasMenu", "extras", "preorderKey"]); // the pre-order key was added after them
  assert.equal(cols[cols.length - 4], "paid");
});

test("extras: a published menu and the chosen extras reach the session; a booking without a menu has none", () => {
  const db = makeDb();
  assert.equal(publishWithMenu(db).ok, true);
  const b = bookingOf(db, "bk-101");
  assert.deepEqual(b.extrasMenu, MENU);
  assert.deepEqual(b.extras, []);
  assert.equal(b.amountDue, 619);
  assert.equal(bookingOf(db, "bk-104").extrasMenu, undefined);
  assert.deepEqual(bookingOf(db, "bk-104").extras, []);
});

test("extras: a menu is cleaned on publish (plain text, a real price, at most a few rows)", () => {
  const db = makeDb();
  publishWithMenu(db, { bookings: [{ id: "bk-101", clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", people: 20, hours: 3, total: 619,
    extrasMenu: [{ key: "logo-foam", label: "Logo\non the foam", blurb: "x".repeat(500), price: 89 }, { key: "", label: "no key", price: 5 }, { key: "bad", label: "bad price", price: "free" }, null],
    extras: [{ key: "logo-foam", label: "Logo on the foam", price: 89 }, { key: "junk", price: -4 }] }] });
  const b = bookingOf(db, "bk-101");
  assert.equal(b.extrasMenu.length, 1);
  assert.equal(b.extrasMenu[0].label, "Logo on the foam");
  assert.equal(b.extrasMenu[0].blurb.length, 200);
  assert.deepEqual(b.extras, [{ key: "logo-foam", label: "Logo on the foam", price: 89 }]);
});

test("extras: Add shows at once: the extra line, the new amount to pay ($708), and no stale card link", () => {
  const db = makeDb();
  publishWithMenu(db);
  assert.equal(bookingOf(db, "bk-101").payLink, "https://square.link/u/abc123");
  const r = S.extra(db, extraBody(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.bookingId, "bk-101");
  const b = bookingOf(db, "bk-101");
  assert.deepEqual(b.extras, [{ key: "logo-foam", label: "Logo on the foam", price: 89 }]);
  assert.equal(b.amountDue, 708);
  assert.equal(b.total, 619);
  assert.equal(b.payLink, "", "a link made for $619 must not be offered for $708");
  assert.deepEqual(b.extrasMenu, MENU, "the menu stays so the page can offer Remove");
});

test("extras: with a credit already taken, adding the stencil adds exactly its price ($557.10 becomes $646.10)", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody({ bookingId: "bk-102" }), NOW);
  assert.equal(bookingOf(db, "bk-102").amountDue, 646.1);
});

test("extras: Remove restores the amount", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody({ bookingId: "bk-102" }), NOW);
  const r = S.extra(db, extraBody({ bookingId: "bk-102", op: "remove" }), NOW);
  assert.equal(r.ok, true);
  const b = bookingOf(db, "bk-102");
  assert.deepEqual(b.extras, []);
  assert.equal(b.amountDue, 557.1);
});

test("extras: each change is queued for the app as {kind:'extra', bookingId, key, op}", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody(), NOW);
  S.extra(db, extraBody({ op: "remove" }), NOW);
  const items = S.pending(db, APP).items;
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((i) => [i.kind, i.clientToken, i.bookingId, i.key, i.op]), [
    ["extra", ALEX, "bk-101", "logo-foam", "add"],
    ["extra", ALEX, "bk-101", "logo-foam", "remove"],
  ]);
  assert.notEqual(items[0].id, items[1].id);
  assert.equal(S.ack(db, APP, [items[0].id]).acked, 1);
  assert.equal(S.pending(db, APP).items.length, 1);
});

test("extras: tapping Add twice changes nothing the second time and queues nothing more", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody(), NOW);
  const again = S.extra(db, extraBody(), NOW);
  assert.equal(again.ok, true);
  assert.equal(S.pending(db, APP).items.length, 1);
  assert.equal(bookingOf(db, "bk-101").amountDue, 708);
  const removeNothing = S.extra(db, extraBody({ bookingId: "bk-102", op: "remove" }), NOW);
  assert.equal(removeNothing.ok, true);
  assert.equal(S.pending(db, APP).items.length, 1);
});

test("extras: refuses what the menu does not offer, someone else's booking, a cancelled booking, and bad input", () => {
  const db = makeDb();
  publishWithMenu(db);
  assert.equal(S.extra(db, extraBody({ key: "gold-cups" }), NOW).error, "not-offered");
  assert.equal(S.extra(db, extraBody({ bookingId: "bk-104" }), NOW).error, "not-offered");
  assert.equal(S.extra(db, extraBody({ bookingId: "bk-201" }), NOW).error, "not-found");
  assert.equal(S.extra(db, extraBody({ bookingId: "nope" }), NOW).error, "not-found");
  assert.equal(S.extra(db, extraBody({ bookingId: "bk-103" }), NOW).error, "not-open");
  assert.equal(S.extra(db, extraBody({ k: "WRONG" }), NOW).error, "not-found");
  assert.equal(S.extra(db, extraBody({ op: "swap" }), NOW).error, "bad-op");
  assert.equal(S.extra(db, extraBody({ key: "" }), NOW).error, "bad-request");
  assert.equal(S.extra(db, null, NOW).error, "not-found");
  assert.equal(S.pending(db, APP).items.length, 0);
  assert.equal(bookingOf(db, "bk-101").amountDue, 619);
});

test("extras: a key the client already has can be removed even when the menu no longer lists it", () => {
  const db = makeDb();
  publishWithMenu(db, { bookings: [{ id: "bk-101", clientToken: ALEX, status: "confirmed", date: "2026-12-05", startTime: "09:00", people: 20, hours: 3, total: 619,
    amountDue: 708, extras: [{ key: "logo-foam", label: "Logo on the foam", price: 89 }] }] });
  assert.equal(S.extra(db, extraBody({ op: "remove" }), NOW).ok, true);
  assert.equal(bookingOf(db, "bk-101").amountDue, 619);
});

test("extras: a client can only ask a limited number of times a day", () => {
  const db = makeDb();
  publishWithMenu(db);
  let refused = 0;
  for (let i = 0; i < 40; i++) {
    const r = S.extra(db, extraBody({ op: i % 2 === 0 ? "add" : "remove" }), NOW);
    if (r.error === "too-many") refused += 1;
  }
  assert.ok(refused > 0, "no limit");
  assert.ok(S.pending(db, APP).items.length <= 30);
  // another client is not held up, and a day later the count starts again
  assert.equal(S.extra(db, extraBody({ k: SAM, bookingId: "bk-201" }), NOW).ok, true);
  assert.equal(S.extra(db, extraBody({ op: "add" }), "2026-12-02T07:30:00+11:00").error, undefined);
});

test("extras: the app's next publish replaces the booking row as truth", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody(), NOW);
  S.ack(db, APP, S.pending(db, APP).items.map((i) => i.id));
  publishWithMenu(db); // the app refused the extra (say, after the cutoff): its row has none
  const b = bookingOf(db, "bk-101");
  assert.deepEqual(b.extras, []);
  assert.equal(b.amountDue, 619);
});

test("extras: a publish made before the app has read the request does not make the client's choice vanish", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody(), NOW);
  publishWithMenu(db); // an older state of the app, request not imported yet and not acknowledged
  const b = bookingOf(db, "bk-101");
  assert.deepEqual(b.extras, [{ key: "logo-foam", label: "Logo on the foam", price: 89 }]);
  assert.equal(b.amountDue, 708);
  assert.equal(b.payLink, "");
});

test("extras: a request waiting for the app is not shown as 'we will text you': it is applied already", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.extra(db, extraBody(), NOW);
  assert.deepEqual(S.session(db, ALEX, NOW).pending, []);
});

test("extras: a booking the page holds but the app has not published yet gets no extras", () => {
  const db = makeDb();
  publishWithMenu(db);
  S.request(db, hold(ALEX, "req-h1", "2026-12-15", "09:00"), NOW);
  const held = S.session(db, ALEX, NOW).bookings.find((b) => b.id === "hold-req-h1");
  assert.ok(held);
  assert.equal(held.extrasMenu, undefined);
  assert.deepEqual(held.extras, []);
  assert.equal(S.extra(db, extraBody({ bookingId: "hold-req-h1" }), NOW).error, "not-found");
});

// ---- prepaid contracts (Sam, 16 Nov 2026): published per client, shown on the client's page, asked about by enquiry ----

const contractFor = (over = {}) => ({
  termMonths: 6, status: "active", mornings: 24, used: 3, freeHours: 2, freeHoursUsed: 0, freeHoursUnlocked: false,
  startDate: "2026-12-01", endDate: "2027-05-31", pausedWeeks: 0, nextInstalment: { dueDate: "2027-01-01", amount: 1832 },
  ...over,
});

test("a published contract reaches only its own client's session, as counts and dates", () => {
  const db = makeDb();
  const alex = "TOKEN-ALEX-0000000000000001", sam = "TOKEN-SAM-00000000000000002";
  const withContract = (contract) => publish(db, { clients: [{ token: alex, firstName: "Alex", referralCode: "K7M2-QXTP", contract }, { token: sam, firstName: "Sam", referralCode: "H4BC-7WDR" }] });
  assert.equal(withContract({ ...contractFor(), bank: "123-456", method: "bank" }).ok, true);
  const mine = S.session(db, alex, NOW);
  assert.equal(mine.contract.left, 21);
  assert.equal(mine.contract.termMonths, 6);
  assert.deepEqual(mine.contract.nextInstalment, { dueDate: "2027-01-01", amount: 1832 });
  assert.equal(JSON.stringify(mine.contract).includes("bank"), false);
  assert.equal(S.session(db, sam, NOW).contract, null);
});

test("a malformed or impossible contract is dropped, not shown", () => {
  const db = makeDb();
  const alex = "TOKEN-ALEX-0000000000000001";
  for (const bad of [contractFor({ termMonths: 5 }), contractFor({ used: 99 }), contractFor({ status: "weird" }), contractFor({ startDate: "soon" }), "x"]) {
    publish(db, { clients: [{ token: alex, firstName: "Alex", referralCode: "K7M2-QXTP", contract: bad }] });
    assert.equal(S.session(db, alex, NOW).contract, null);
  }
});

test("an enquiry (paying ahead, a photographer) is a request for Sam to ring, queued once, with no charge", () => {
  const db = makeDb();
  publish(db);
  const k = "TOKEN-ALEX-0000000000000001";
  const r = S.request(db, { k, kind: "enquiry", requestId: "enq-1", enquiry: "contract-6", note: "Twenty staff, Fridays" }, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.outcome, "requested");
  assert.match(r.message, /We'll ring you within 24 hours\. Nothing is charged/);
  const again = S.request(db, { k, kind: "enquiry", requestId: "enq-1", enquiry: "contract-6" }, NOW);
  assert.deepEqual(again, r);
  const q = db.tables.queue.filter((x) => x.kind === "enquiry");
  assert.equal(q.length, 1);
  assert.equal(JSON.parse(q[0].payload).request.enquiry, "contract-6");
  assert.equal(S.request(db, { k, kind: "enquiry", requestId: "enq-2", enquiry: "free-money" }, NOW).error, "bad-enquiry");
  assert.equal(S.request(db, { k, kind: "enquiry", requestId: "enq-3", enquiry: "photographer" }, NOW).outcome, "requested");
});

// ---- 4-Pack v2 (Sam, 16 Nov 2026): a pack holder books with 12 hours' notice, two such mornings a week ----

const packFor = (over = {}) => ({
  mornings: 4, delivered: 1, booked: 0, validUntil: "2027-11-20", pausedDays: 0, invoiceNo: "4P-20261101-1",
  standing: { weekday: 2, startTime: "09:00", hours: 2, address: "1 Main Street, Tea Gardens" },
  standingMonths: [{ month: "2026-12", date: "2026-12-15", state: "proposed" }, { month: "2027-01", date: "2027-01-19", state: "released" }],
  setup: { address: "1 Main Street, Tea Gardens", people: 20, hours: 2, startTime: "09:00", askFor: "Dana", access: "Back gate", orderNotes: "Two oat flat whites" },
  ...over,
});
const withPack = (db, pack) => publish(db, { clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack }, { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR" }], busy: [], bookings: [], credits: [] });
const NOW_NIGHT = "2026-12-01T20:00:00+11:00"; // 8 pm: a 9 am start tomorrow is 13 hours away
const nearHold = (token, requestId, date, startTime = "09:00", extra = {}) => ({ k: token, kind: "hold", requestId, date, startTime, people: 20, hours: 2, address: "3 Lake Road, Tea Gardens", suburb: "tea-gardens", shownTotal: 458, shownFee: 0, ...extra });

test("a published pack reaches its own client's page with counts, dates, the standing morning and the set-up", () => {
  const db = makeDb();
  withPack(db, packFor());
  const p = S.session(db, ALEX, NOW).pack;
  assert.equal(p.mornings, 4);
  assert.equal(p.left, 3);
  assert.equal(p.expiresAt, "2027-11-20");
  assert.equal(p.standing.weekday, 2);
  assert.deepEqual(p.standingMonths.map((m) => m.state), ["proposed", "released"]);
  assert.equal(p.setup.askFor, "Dana");
  assert.equal(S.session(db, SAM, NOW).pack, null);
});

test("a malformed pack is dropped, not shown", () => {
  const db = makeDb();
  for (const bad of [packFor({ mornings: 0 }), packFor({ validUntil: "next year" }), packFor({ delivered: -1 }), "x"]) {
    withPack(db, bad);
    assert.equal(S.session(db, ALEX, NOW).pack, null);
  }
});

test("a pack holder is held 13 hours ahead; a single client at the same time is requested", () => {
  const db = makeDb();
  withPack(db, packFor());
  const asOf = { asOf: "2026-12-01T19:30:00+11:00" };
  publish(db, { ...asOf, clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack: packFor() }, { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR" }], busy: [], bookings: [], credits: [] });
  const mine = S.request(db, nearHold(ALEX, "p-1", "2026-12-02"), NOW_NIGHT);
  assert.equal(mine.outcome, "held");
  const q = db.tables.queue.filter((x) => x.id === "p-1")[0];
  assert.equal(JSON.parse(q.payload).request.shortNotice, true);
  const single = S.request(db, nearHold(SAM, "s-1", "2026-12-02", "13:00"), NOW_NIGHT);
  assert.equal(single.outcome, "requested");
});

test("only two short-notice mornings a week across all packs, then it is a request", () => {
  const db = makeDb();
  publish(db, { asOf: "2026-12-01T19:30:00+11:00", clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack: packFor() }, { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR", pack: packFor() }], busy: [], bookings: [], credits: [] });
  assert.equal(S.request(db, nearHold(ALEX, "w-1", "2026-12-02", "09:00"), NOW_NIGHT).outcome, "held");
  assert.equal(S.request(db, nearHold(SAM, "w-2", "2026-12-03", "07:30"), "2026-12-01T20:30:00+11:00").outcome, "held");
  const third = S.request(db, nearHold(ALEX, "w-3", "2026-12-04", "07:00"), "2026-12-02T18:00:00+11:00");
  assert.equal(third.outcome, "requested");
});

test("an expired pack, a pack with nothing left, or 11 hours' notice is still a request", () => {
  for (const [label, pack, start] of [["expired", packFor({ validUntil: "2026-11-30" }), "09:00"], ["used up", packFor({ delivered: 4 }), "09:00"], ["11 hours", packFor(), "07:00"]]) {
    const db = makeDb();
    publish(db, { asOf: "2026-12-01T19:30:00+11:00", clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack }], busy: [], bookings: [], credits: [] });
    assert.equal(S.request(db, nearHold(ALEX, "x-" + label, "2026-12-02", start), NOW_NIGHT).outcome, "requested", label);
  }
});

// ---- first pick: the public sees 60 days; a pack holder sees 3 more, 2-hour mornings only ----

test("a pack holder sees three more days of 2-hour mornings; the public and other lengths stop at 60", () => {
  const db = makeDb();
  publish(db, { clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack: packFor() }, { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR" }], busy: [], bookings: [], credits: [] });
  const last = (r) => Object.keys(r.days).sort().pop();
  const mine2 = S.availability(db, { k: ALEX, hours: 2 }, NOW);
  const mine3 = S.availability(db, { k: ALEX, hours: 3 }, NOW);
  const single2 = S.availability(db, { k: SAM, hours: 2 }, NOW);
  assert.equal(mine2.window.through, "2027-02-01");
  assert.equal(last(mine2), "2027-02-01");
  assert.equal(mine3.window.through, "2027-01-29");
  assert.equal(single2.window.through, "2027-01-29");
  assert.equal(last(single2), "2027-01-29");
  assert.equal(S.openTimes(db, { hours: 2 }, NOW).window.through, "2027-01-29");
});

test("a date in the first-pick days is held for a pack holder's 2-hour morning and only requested for anyone else", () => {
  const db = makeDb();
  publish(db, { clients: [{ token: ALEX, firstName: "Alex", referralCode: "K7M2-QXTP", pack: packFor() }, { token: SAM, firstName: "Sam", referralCode: "H4BC-7WDR" }], busy: [], bookings: [], credits: [] });
  const ask = (token, id, date, hours) => S.request(db, { k: token, kind: "hold", requestId: id, date, startTime: "09:00", people: 20, hours, address: "3 Lake Road, Tea Gardens", suburb: "tea-gardens", shownTotal: 458, shownFee: 0 }, NOW);
  assert.equal(ask(ALEX, "fp-1", "2027-02-01", 2).outcome, "held");
  assert.equal(ask(ALEX, "fp-2", "2027-02-01", 3).outcome, "requested");
  assert.equal(ask(SAM, "fp-3", "2027-02-01", 2).outcome, "requested");
  assert.equal(ask(SAM, "fp-4", "2027-01-29", 2).outcome, "held"); // inside the public 60 days: unchanged
});

// ---- a pack holder keeps a standing morning or pauses (4-Pack v2) ----

test("keeping a held standing morning is queued once for Coffee Van; a released, unknown or someone else's month is refused", () => {
  const db = makeDb();
  withPack(db, packFor());
  const r = S.request(db, { k: ALEX, kind: "standing", requestId: "st-1", op: "confirm", month: "2026-12" }, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.outcome, "requested");
  assert.match(r.message, /^We appreciate you!/);
  assert.deepEqual(S.request(db, { k: ALEX, kind: "standing", requestId: "st-1", op: "confirm", month: "2026-12" }, NOW), r);
  const q = db.tables.queue.filter((x) => x.kind === "standing");
  assert.equal(q.length, 1);
  assert.deepEqual(JSON.parse(q[0].payload).request, { op: "confirm", month: "2026-12", decision: "requested" });
  assert.equal(S.request(db, { k: ALEX, kind: "standing", requestId: "st-2", op: "confirm", month: "2027-01" }, NOW).error, "not-offered"); // released
  assert.equal(S.request(db, { k: ALEX, kind: "standing", requestId: "st-3", op: "confirm", month: "2030-01" }, NOW).error, "not-offered");
  assert.equal(S.request(db, { k: SAM, kind: "standing", requestId: "st-4", op: "confirm", month: "2026-12" }, NOW).error, "not-found"); // no pack
});

test("a pause the rules allow is queued; more than 42 days in all, or under a week's notice, is declined and not queued", () => {
  const db = makeDb();
  withPack(db, packFor({ pausedDays: 28 }));
  const ok = S.request(db, { k: ALEX, kind: "pause", requestId: "pa-1", from: "2026-12-20", days: 14 }, NOW);
  assert.equal(ok.outcome, "requested");
  assert.match(ok.message, /pause is noted/);
  assert.deepEqual(JSON.parse(db.tables.queue.filter((x) => x.kind === "pause")[0].payload).request, { from: "2026-12-20", days: 14, decision: "requested" });
  const tooLong = S.request(db, { k: ALEX, kind: "pause", requestId: "pa-2", from: "2026-12-20", days: 21 }, NOW);
  assert.equal(tooLong.ok, true);
  assert.equal(tooLong.outcome, "declined");
  assert.match(tooLong.message, /ring/);
  const short = S.request(db, { k: ALEX, kind: "pause", requestId: "pa-3", from: "2026-12-04", days: 7 }, NOW);
  assert.equal(short.outcome, "declined");
  assert.equal(db.tables.queue.filter((x) => x.kind === "pause").length, 1);
});

// ---- Pre-orders: each person on a confirmed morning picks a drink, milk and bowl before 6 pm the day before. ----
const PK = "PREORDER-KEY-0123456789abcdefghijklmn";
const PMENU = { drinks: ["Flat White", "Latte", "Long Black", "Hot Chocolate"], milks: ["Full cream", "Oat", "Soy", "Lactose free", "No milk"], bowls: ["Granola Bowl", "Oat and About", "No bowl"] };
const pbooking = (over = {}) => Object.assign({ id: "bk-101", clientToken: "TOKEN-ALEX-0000000000000001", status: "confirmed", date: "2026-12-05", startTime: "09:00", endTime: "12:00",
  people: 20, hours: 3, address: "1 Main Street, Tea Gardens", total: 619, outOfHoursFee: 0, requestId: "", preorderKey: PK }, over);
const publishP = (db, over = {}) => publish(db, Object.assign({ bookings: [pbooking()], preorderMenu: PMENU }, over));
const pick = (over = {}) => Object.assign({ pk: PK, firstName: "Jo", drink: "Flat White", milk: "Oat", bowl: "Granola Bowl", note: "" }, over);

test("a publish keeps each booking's pre-order key and the menu, and the key opens a session with only what the team needs", () => {
  const db = makeDb();
  assert.equal(publishP(db).ok, true);
  assert.equal(db.tables.bookings[0].preorderKey, PK);
  const r = S.preorderSession(db, PK, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.open, true);
  assert.deepEqual(r.booking, { date: "2026-12-05", startTime: "09:00", endTime: "12:00", people: 20 });
  assert.deepEqual(r.menu, PMENU);
  const text = JSON.stringify(r);
  for (const secret of ["TOKEN-ALEX", "Main Street", "619", "clientToken", "address", "total"]) assert.equal(text.includes(secret), false, secret);
});

test("an unknown, empty or short key finds nothing, and only a confirmed morning can be pre-ordered", () => {
  const db = makeDb();
  publishP(db, { bookings: [pbooking(), pbooking({ id: "bk-102", preorderKey: "TENTATIVE-KEY-0123456789abcdefghijklm", status: "tentative" }), pbooking({ id: "bk-103", preorderKey: "CANCELLED-KEY-0123456789abcdefghijklm", status: "cancelled" })] });
  assert.deepEqual(S.preorderSession(db, "nope", NOW), { ok: false, error: "not-found" });
  assert.deepEqual(S.preorderSession(db, "", NOW), { ok: false, error: "not-found" });
  assert.deepEqual(S.preorderSession(db, "TENTATIVE-KEY-0123456789abcdefghijklm", NOW), { ok: false, error: "not-found" });
  assert.deepEqual(S.preorderSession(db, "CANCELLED-KEY-0123456789abcdefghijklm", NOW), { ok: false, error: "not-found" });
});

test("a pick is stored with an id the browser keeps, and the same id edits it instead of adding another", () => {
  const db = makeDb();
  publishP(db);
  const first = S.preorderPick(db, pick(), NOW);
  assert.equal(first.ok, true);
  assert.ok(first.pickId.length >= 16);
  assert.equal(db.tables.preorders.length, 1);
  assert.deepEqual(db.tables.preorders[0], { id: first.pickId, bookingId: "bk-101", createdAt: NOW, firstName: "Jo", drink: "Flat White", milk: "Oat", bowl: "Granola Bowl", note: "" });
  const again = S.preorderPick(db, pick({ pickId: first.pickId, drink: "Latte", milk: "Soy" }), NOW);
  assert.equal(again.pickId, first.pickId);
  assert.equal(db.tables.preorders.length, 1);
  assert.equal(db.tables.preorders[0].drink, "Latte");
  assert.equal(db.tables.preorders[0].milk, "Soy");
  assert.equal(db.tables.preorders[0].createdAt, NOW);
  const other = S.preorderPick(db, pick({ firstName: "Pat" }), NOW);
  assert.notEqual(other.pickId, first.pickId);
  assert.equal(db.tables.preorders.length, 2);
});

test("a person's own pick comes back to them by id, and nobody else's does", () => {
  const db = makeDb();
  publishP(db);
  const a = S.preorderPick(db, pick({ firstName: "Jo" }), NOW);
  S.preorderPick(db, pick({ firstName: "Pat", drink: "Latte" }), NOW);
  const mine = S.preorderSession(db, PK, NOW, a.pickId);
  assert.equal(mine.mine.firstName, "Jo");
  assert.equal(mine.mine.id, a.pickId);
  assert.equal(JSON.stringify(mine).includes("Pat"), false);
  assert.equal(S.preorderSession(db, PK, NOW, "someone-elses-id").mine, null);
});

test("a pick needs a drink, milk and bowl from the menu; the name and the note are optional and kept short", () => {
  const db = makeDb();
  publishP(db);
  for (const bad of [{ drink: "Mocha" }, { milk: "Almond" }, { bowl: "Pie" }, { drink: "" }, { milk: "" }, { bowl: "" }]) {
    assert.equal(S.preorderPick(db, pick(bad), NOW).ok, false, JSON.stringify(bad));
  }
  assert.equal(db.tables.preorders.length, 0);
  const ok = S.preorderPick(db, pick({ firstName: "  " + "J".repeat(80), note: "x".repeat(300) + "\nnut allergy" }), NOW);
  assert.equal(ok.ok, true);
  assert.equal(db.tables.preorders[0].firstName.length, 30);
  assert.equal(db.tables.preorders[0].note.length, 120);
  assert.equal(S.preorderPick(db, pick({ firstName: "", note: undefined }), NOW).ok, true);
});

test("picks close at 6 pm Sydney the day before the morning", () => {
  const db = makeDb();
  publishP(db);
  const before = "2026-12-04T17:59:00+11:00";
  const at = "2026-12-04T18:00:00+11:00";
  const first = S.preorderPick(db, pick(), before);
  assert.equal(first.ok, true);
  assert.equal(S.preorderSession(db, PK, before).open, true);
  assert.equal(S.preorderSession(db, PK, at).open, false);
  assert.deepEqual(S.preorderPick(db, pick(), at), { ok: false, error: "closed" });
  assert.deepEqual(S.preorderPick(db, pick({ pickId: first.pickId, drink: "Latte" }), at), { ok: false, error: "closed" });
  assert.equal(db.tables.preorders[0].drink, "Flat White");
});

test("a key opens only its own morning, and a pick id from another morning edits nothing", () => {
  const db = makeDb();
  const PK2 = "SECOND-KEY-0123456789abcdefghijklmnopq";
  publishP(db, { bookings: [pbooking(), pbooking({ id: "bk-102", date: "2026-12-12", preorderKey: PK2 })] });
  const a = S.preorderPick(db, pick(), NOW);
  const r = S.preorderPick(db, pick({ pk: PK2, pickId: a.pickId, drink: "Latte" }), NOW);
  assert.equal(r.ok, true);
  assert.notEqual(r.pickId, a.pickId);
  assert.equal(db.tables.preorders.find((p) => p.id === a.pickId).drink, "Flat White");
});

test("picks are capped at the number of people plus ten, so a leaked link cannot fill the sheet", () => {
  const db = makeDb();
  publishP(db, { bookings: [pbooking({ people: 2 })] });
  for (let i = 0; i < 12; i++) assert.equal(S.preorderPick(db, pick({ firstName: "P" + i }), NOW).ok, true);
  assert.deepEqual(S.preorderPick(db, pick({ firstName: "Extra" }), NOW), { ok: false, error: "full" });
});

test("Coffee Van reads every pick with the app token, and nobody else can", () => {
  const db = makeDb();
  publishP(db);
  S.preorderPick(db, pick({ note: "nut allergy" }), NOW);
  assert.deepEqual(S.preorders(db, "wrong"), { ok: false, error: "not-allowed" });
  const r = S.preorders(db, APP);
  assert.equal(r.ok, true);
  assert.equal(r.picks.length, 1);
  assert.equal(r.picks[0].bookingId, "bk-101");
  assert.equal(r.picks[0].note, "nut allergy");
});

test("a publish deletes the picks of a morning more than a week past, or no longer listed (allergy notes are not kept)", () => {
  const db = makeDb();
  publishP(db, { bookings: [pbooking(), pbooking({ id: "bk-102", date: "2026-12-12", preorderKey: "SECOND-KEY-0123456789abcdefghijklmnopq" })] });
  S.preorderPick(db, pick(), NOW);
  S.preorderPick(db, pick({ pk: "SECOND-KEY-0123456789abcdefghijklmnopq" }), NOW);
  assert.equal(db.tables.preorders.length, 2);
  // 11 Dec: the 5th is six days past (kept), nothing deleted yet.
  S.publish(db, APP, { asOf: "2026-12-11T06:00:00+11:00", bookings: [pbooking(), pbooking({ id: "bk-102", date: "2026-12-12", preorderKey: "SECOND-KEY-0123456789abcdefghijklmnopq" })], preorderMenu: PMENU }, "2026-12-11T07:00:00+11:00");
  assert.equal(db.tables.preorders.length, 2);
  // 13 Dec: the 5th is eight days past, so its picks go; the 12th is a day past and stays.
  S.publish(db, APP, { asOf: "2026-12-13T06:00:00+11:00", bookings: [pbooking(), pbooking({ id: "bk-102", date: "2026-12-12", preorderKey: "SECOND-KEY-0123456789abcdefghijklmnopq" })], preorderMenu: PMENU }, "2026-12-13T07:00:00+11:00");
  assert.deepEqual(db.tables.preorders.map((p) => p.bookingId), ["bk-102"]);
  // A booking the app no longer lists loses its picks too.
  S.publish(db, APP, { asOf: "2026-12-13T08:00:00+11:00", bookings: [], preorderMenu: PMENU }, "2026-12-13T08:30:00+11:00");
  assert.equal(db.tables.preorders.length, 0);
});

test("with no menu published the session offers a plain default, so a first pre-order never meets an empty list", () => {
  const db = makeDb();
  publish(db, { bookings: [pbooking()] });
  const r = S.preorderSession(db, PK, NOW);
  assert.equal(r.ok, true);
  assert.ok(r.menu.drinks.length >= 4 && r.menu.milks.length >= 3);
  assert.deepEqual(r.menu.bowls, ["No bowl"], "no bowls since 9 Dec 2026");
});
