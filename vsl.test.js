const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const { percent } = require("./vsl.js");
const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
test("percent watched stays between 0 and 100", () => {
  assert.equal(percent(0, 80), 0); assert.equal(percent(40, 80), 50); assert.equal(percent(81, 80), 100); assert.equal(percent(5, NaN), 0);
});
test("the booking page carries its three videos where Sam planned them", () => {
  const at = (s) => { const i = html.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('data-vsl="book"') < at('id="doors"'), "Book the van at the top");
  assert.ok(at('data-vsl="club"') > at('id="pkg-wrap"') && at('data-vsl="club"') < at('id="extras"'), "Office Club beside its choice");
  assert.equal(html.split('data-vsl="ring"').length, 3, "Before I ring you after both kinds of request");
  for (const m of html.matchAll(/<a class="vsl[^>]*>/g)) assert.ok(/href="https:\/\/wandercoffee\.com\.au\/assets\/video\/[a-z-]+\.mp4"/.test(m[0]), m[0]);
  assert.ok(html.includes('href="vsl.css"') && html.includes('src="vsl.js"'));
});
