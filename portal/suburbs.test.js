const test = require("node:test"), assert = require("node:assert");
globalThis.WanderRules = require("./rules.js");
globalThis.document = undefined;
const S = require("./suburbs.js"), R = globalThis.WanderRules, data = require("./nsw-suburbs.json");
S.use(data.places);
test("every NSW suburb can be found, by name, part of it or postcode", () => {
  assert.ok(data.places.length > 5000);
  for (const [q, want] of [["bondi beach", "Bondi Beach 2026"], ["Shoal", "Shoal Bay 2315"], ["2880", "Broken Hill 2880"], ["Mount Druitt", "Mount Druitt 2770"], ["mt druitt", "Mount Druitt 2770"], ["medow", "Medowie"], ["O'Connell", "O'Connell 2795"]]) {
    assert.ok(S.search(q).some((p) => p.text === want), q + ": " + S.search(q).map((p) => p.text));
  }
  assert.equal(S.search("newcastle")[0].text, "Newcastle 2300");
});
test("a listed suburb keeps its key; any other goes as other, so a street name never gives it a near distance", () => {
  assert.equal(S.exact("medowie").key, "medowie");
  const bondi = S.exact("Bondi Beach");
  const address = S.placeFor("12 Karuah Street", bondi);
  assert.equal(address, "12 Karuah Street, Bondi Beach NSW 2026");
  assert.equal(R.travelKmFor(bondi.key, address), null);
  assert.equal(S.placeFor("", bondi), "Bondi Beach NSW 2026");
  assert.equal(S.placeFor(address, S.fromAddress(address)), address, "a change does not add the suburb twice");
  assert.equal(S.fromAddress("1 Main Street, Tea Gardens").key, "tea-gardens");
});
