const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs");
const { prints, footColour, STEP } = require("./play.js");

test("feet: evenly spaced, alternating sides, toes in the direction of travel", () => {
  const go = (x, y) => prints({ x: 0, y: 0 }, { x, y }, 1, STEP);
  assert.equal(go(STEP - 1, 0).length, 0);
  const right = go(STEP * 3, 0);
  assert.deepEqual(right.map((p) => p.side), [-1, 1, -1]);
  assert.deepEqual(right.map((p) => p.ax), [STEP, STEP * 2, STEP * 3]);
  // The art's toes point up, so 0 is up, 90 right, 180 down, 270 left.
  assert.equal(right[0].turn, 90); assert.equal(go(0, -STEP)[0].turn, 0); assert.equal(go(0, STEP)[0].turn, 180); assert.equal(go(-STEP, 0)[0].turn, 270);
});
test("feet: a big jump leaves a short trail that ends at the cursor", () => {
  const p = prints({ x: 0, y: 0 }, { x: STEP * 40, y: 0 }, 1, STEP);
  assert.equal(p.length, 8); assert.equal(p[7].ax, STEP * 40);
});
test("feet: cream on the greens, orange on the paper", () => {
  for (const c of ["rgb(23, 70, 56)", "rgb(115, 133, 97)"]) assert.equal(footColour(c), "#f2ebe2");
  for (const c of ["rgb(255, 250, 243)", "rgb(242, 235, 226)", "rgb(255, 255, 255)"]) assert.equal(footColour(c), "#f57b00");
});
test("every customer page loads the shared play script", () => {
  for (const f of ["index.html", "tap.html", "privacy.html", "portal/index.html"]) assert.match(fs.readFileSync(__dirname + "/" + f, "utf8"), /<script src="(\.\.\/)?play\.js" defer>/, f);
});

test("feet fade almost at once, so they never sit over words", () => {
  assert.ok(require("./play.js").LIFE <= 350);
});
