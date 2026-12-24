# Wander booking page

Static page for Wander Coffee Van, hosted on GitHub Pages: https://roadkillham-byte.github.io/wander-booking/

- `index.html`: price calculator and the Prepaid 4-Pack comparison. Requests go to Wander's Google Form (`config.js`).
- `quote.js`: the rate card formula and the 4-Pack price. **Prices must match** `Catering Rate Card` in the vault,
  `src/cateringQuote.ts` in Coffee Van, and the Google script. Pack: four singles at the chosen length, no bonus time
  (Sam, 16 Nov 2026), used any time in 12 months.
- `track.js`, `boot.js`: passive first-party tracking, inert until `WANDER_EVENTS_URL` and `WANDER_SITE_KEY` are set in
  `config.js`. Honours Do Not Track and Global Privacy Control. Contract in the data layer plan.
- `go.html`, `tap.html`, `links.js`: tracked email links and one-tap answers. Redirects only reach the allowlist in `config.js`.
- `privacy.html`: the privacy notice. Linked from every page. **Have it reviewed (a lawyer or the OAIC guidance) before Wander starts trading.**

Tests: `node --test` in this folder (no install needed).

Turning tracking on: deploy the Google script with a `SITE_KEY`, set both values in `config.js`, push.

## One site (14 Nov 2026)

The customer portal now lives in `portal/` (it used to be the `wander-customer-portal` repo, history kept). One link serves everyone:
`https://roadkillham-byte.github.io/wander-booking/` is the booking page; a client who opens it with their private key
(`#k=...`) is sent straight to `portal/`. The store's Apps Script source is `portal/store/`; its tests, mock and browser
journey are in `portal/` (`cd portal && node --test`). The old portal address keeps working through a redirect page.

Suburb names and postcodes in `portal/nsw-suburbs.json` come from [GeoNames](https://www.geonames.org), CC BY 4.0.

## Play (25 Dec 2026)

`play.js` is the cursor play for every customer page: Wander's duck feet from the van menu, tilting buttons and cards, the leaning cup,
and questions that open on hover. The website (`wander-home`) carries an identical copy at `assets/vendor/play.js`. Change it here,
then copy it across, so both sites feel the same. Mouse only; off for reduced motion.

`join.js` is the email list form (footer, after a request, and on the website). It is shared the same way: change it here, then copy it to
`wander-home/assets/vendor/join.js`. Sign-ups land on the "Mailing list" tab of the bookings sheet through the intake script.
