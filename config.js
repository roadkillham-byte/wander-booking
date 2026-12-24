// The Google form behind the booking link (the menu QR still points to it). Its address is on the links allowlist below.
window.WANDER_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdrma63Aq_JTXOnePtgFSu_u2SXfhdm8LaNa8-0U4PZUPU0-A/viewform";
// The booking intake (the Client Confirmation Google script's web app). The page posts each request here; it emails the
// quote and alerts Wander. Public address: nothing secret in it.
window.WANDER_INTAKE_URL = "https://script.google.com/macros/s/AKfycbxdeorHui4vgW2oQXYC8bS4rmYHU_JXL_ARH6XizzqD8b3HzobVtB6ctgR-SFLpJfLeYw/exec";
// The store the customer portal uses (portal/config.js): the booking page asks it for free start times and for a first-time client's hold.
// A public address; nothing secret in it. If it does not answer, the page falls back to the intake alone and we confirm by phone.
window.WANDER_STORE_URL = "https://script.google.com/macros/s/AKfycbxCGCNlXLi89gROVM7TJhMAJNvZVCgVGUzmfCFUUIPpMDByO10IcHHxbQW_appYTI0/exec";

// The private feedback form (Google Form "Tell Us How We Did", the wandermcco copy made 20 Dec 2026: the original stays shut). Every rating tap is offered it. No reward is attached
// (the 10% code ended 15 Dec 2026). It is NOT a Google review.
window.WANDER_FEEDBACK_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdvz47z1KnQwkx7DQgQzeyt6FMi6gPNQFWoDRoAicwwmeStew/viewform";
// The Google review link, shown the same way to every client whatever their rating (never only to happy ones). Empty means no review ask is shown.
window.WANDER_REVIEW_URL = "https://g.page/r/Ca1rWy93-RU7EAE/review";
// Passive page tracking (see privacy.html and the data layer plan). The events go to the same Google script as the
// intake, whose SITE_KEY script property is the word below (not a secret). Without that match the endpoint accepts nothing.
window.WANDER_EVENTS_URL = window.WANDER_INTAKE_URL;
window.WANDER_SITE_KEY = "wander-site";
// Honour Do Not Track and Global Privacy Control. Set to false only on Sam's say-so.
window.WANDER_RESPECT_DNT = true;
// Experiments: name -> variants. A visitor gets one variant each, kept, and it is reported with their first view.
window.WANDER_EXPERIMENTS = {};

// Where tracked links (go.html?to=key) may go. Nothing outside this list is ever reachable.
(function () {
  var base = "https://roadkillham-byte.github.io/wander-booking/";
  window.WANDER_LINKS = { page: base, compare: base + "#pack", form: window.WANDER_FORM_URL, call: "tel:0492801058" };
})();

// Real words from real clients, shown in the "Good to know" box once there are some: [{ quote: "...", who: "Name, business" }]. Leave empty until then.
window.WANDER_PROOF = [];

// One real client story for the "Good to know" box: [{ who: "Name, business", problem: "...", solution: "...", result: "...", price: "..." }]. Leave empty until there is one.
window.WANDER_CASES = [];

// Real packages to compare with, shown under the price as one line each (totals for this visitor's group). Sources and dates matter:
// recheck before relying on them. Competitors are not named on the page.
//   tiers: [{ guests, hours, price }]  the seller prices by package; the smallest tier covering the group is used.
//   perPerson: a flat dollars-a-head price.
//   wontInclude: what they usually leave out, only if true.
// Wander is shown only where it is cheaper.
// Checked against the seller's public coffee-service and catering pages on 15 Nov 2026 (source details are in the commit message, not on the page).
// Their four coffee packages are priced by coffees included (50, 100, 200, 300), not by guests, and travel is $30 on top, so the
// line says "coffee" and "plus $30 travel". $45 a head is their premium high tea; their basic high tea is $35 and lunch from $15.
window.WANDER_ANCHORS = [
  { label: "A coffee cart", unit: "coffee", note: "plus $30 travel", tiers: [{ guests: 50, hours: 2, price: 300 }, { guests: 100, hours: 3, price: 550 }, { guests: 200, hours: 4, price: 1000 }, { guests: 300, hours: 24, price: 1500 }] },
  { label: "A premium high tea", perPerson: 45 },
];
// The optional photographer add-on on the booking form: whole dollars an hour, GST included, for the whole morning. 0 or missing hides it.
// Keep it the same as WANDER_PHOTO_RATE in the Wander website's assets/config.js.
window.WANDER_PHOTO_RATE = 80;
// Your logo on every cup, printed on the cup labels: whole dollars a morning, GST included. Leave 0 and the box does not exist.
// DRAFT $40 (18 Dec 2026): about 20 minutes to set up a client's logo plus labels; waiting on Sam's yes.
window.WANDER_LOGO_RATE = 40;
