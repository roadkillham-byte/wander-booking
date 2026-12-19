// Wander's Catering Rate Card, in one place. Prices are GST-inclusive, to the dollar.
// people x ($3.00 + $0.50 x hours) + (hours + 1) x $55
// Lower base, profit from the extras (Sam, 19 Dec 2026, after a stress test): most guests have one coffee, maybe a second, however long
// the morning, so the hourly part per guest is small. Drinks stay unlimited. Barista and van by the hour with the set-up hour.
// No dollar minimum; the 2-hour minimum length stays. Was $3.50 + $1.75 an hour and a $68.41 van hour (9 Dec 2026).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.WanderQuote = api;
})(typeof self !== "undefined" ? self : this, function () {
  const PER_GUEST = 3, PER_GUEST_HOUR = 0.5, VAN_HOUR = 55;
  const quote = (people, h) => Math.round(people * (PER_GUEST + PER_GUEST_HOUR * h) + (h + 1) * VAN_HOUR);
  // The 4-Pack is four singles at the chosen length, nothing off and no bonus time (Sam, 16 Nov 2026).
  const packPrice = (people, h) => 4 * quote(people, h);
  // Prepaid contracts (Sam, 16 Nov 2026): three terms of four mornings a month at the single-morning price. Bonus hours are sized so the
  // margin stays at 43% or more on the GST-inclusive AND the ex-GST basis, with cost at 65% of the list price since the 19 Dec 2026
  // lower base (was half), so a paid-ahead term carries no free hours until the base is raised again. Mirrors the Coffee Van app
  // (src/cateringQuote.ts contractBonusHours); quote.test.js pins the same numbers. The page shows them, it never decides them.
  const COST_SHARE = 0.65;
  const TERMS = [
    { months: 3, mornings: 12, methods: ["bank", "card"] },
    { months: 6, mornings: 24, methods: ["bank"] },
    { months: 12, mornings: 48, methods: ["bank"] },
  ];
  const contractBonusHours = (mornings, people, h) => {
    const morning = quote(people, h);
    const price = mornings * morning;
    const cost = mornings * COST_SHARE * morning;
    const hourCost = COST_SHARE * (people * PER_GUEST_HOUR + VAN_HOUR);
    const room = Math.min((price * 0.57 - cost) / hourCost, ((price / 1.1) * 0.57 - cost) / hourCost);
    return Math.max(0, Math.floor(room + 1e-9));
  };
  const contractTerms = (people, h) =>
    TERMS.map((t) => {
      const total = t.mornings * quote(people, h);
      return { months: t.months, mornings: t.mornings, total, freeHours: contractBonusHours(t.mornings, people, h), monthly: Math.round((total / t.months) * 100) / 100, methods: t.methods.slice() };
    });
  // Travel (Sam, Catering Rate Card): free within 50 km one way, then $0.50 a km of round trip, so an 80 km venue adds 60 km: $30.
  // Same as Coffee Van src/cateringQuote.ts. Null km (a suburb we have no distance for) is null: we confirm it on the call.
  const TRAVEL_FREE_KM_ONE_WAY = 50, TRAVEL_PER_KM_ROUND_TRIP = 0.5;
  const travelFee = (km) => (km === null || km === undefined || !(Number(km) >= 0) ? null : Math.round(Math.max(0, 2 * Number(km) - 2 * TRAVEL_FREE_KM_ONE_WAY) * TRAVEL_PER_KM_ROUND_TRIP));
  // Out of hours (Sam, 13 Nov 2026): $35 for each started hour of service outside 7 am to 4 pm. Same as src/cateringQuote.ts outOfHoursFee.
  const OUT_OF_HOURS_PER_HOUR = 35;
  const outOfHoursFee = (startTime, h) => {
    const m = /^(\d{2}):(\d{2})$/.exec(String(startTime || ""));
    if (!m || !(h > 0)) return 0;
    const from = Number(m[1]) * 60 + Number(m[2]), to = from + Math.round(h * 60);
    let outside = 0;
    for (let t = from; t < to; t++) if (t < 7 * 60 || t >= 16 * 60) outside++;
    return Math.ceil(outside / 60) * OUT_OF_HOURS_PER_HOUR;
  };
  // Pastries for the table: the Raspberry Danish and Cinnamon Scroll at the van price, $4.50 each (Sam, 10 Dec 2026). The client says how
  // many; we never pad the count (order to run out, Sam 6 Dec 2026).
  const PASTRY_EACH = 4.5;
  const pastriesFee = (count) => (Number.isInteger(count) && count > 0 ? Math.round(count * PASTRY_EACH) : 0);
  return { quote, packPrice, contractTerms, travelFee, outOfHoursFee, pastriesFee };
});
