const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs");
const { OK, payload, done } = require("./join.js");
test("join: asking about an item is not agreeing to news; the news form is", () => {
  assert.deepEqual(payload({ about: "Chai", email: " a@b.co ", from: "gear" }), { action: "join", website: "", email: "a@b.co", about: "Chai", news: false, from: "gear" });
  assert.equal(payload({ about: "Chai", news: true, email: "a@b.co" }).news, true);
  assert.equal(payload({ email: "a@b.co" }).news, true);
  assert.equal(payload({ about: "Coffee syrup", extra: "  salted  caramel ", email: "a@b.co" }).about, "Coffee syrup (salted caramel)");
});
test("join: email check and what the page says back", () => {
  for (const e of ["a@b.co", "Jo.Smith+x@mail.com.au"]) assert.ok(OK.test(e), e);
  for (const e of ["", "a@b", "a b@c.co", "a@b.co,c@d.co"]) assert.ok(!OK.test(e), e);
  assert.match(done({ about: "Chai", news: false }), /once it's in\.$/); assert.match(done({ about: "Chai", news: true }), /news too/);
});
test("join: the booking page offers it after a request and in the footer, and says so in the privacy page", () => {
  const h = fs.readFileSync(__dirname + "/index.html", "utf8");
  assert.equal((h.match(/ data-join /g) || []).length, 3); assert.match(h, /<script src="join\.js" defer>/);
  assert.match(fs.readFileSync(__dirname + "/privacy.html", "utf8"), /mailing list/);
});
