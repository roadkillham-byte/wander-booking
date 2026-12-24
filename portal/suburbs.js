/* The suburb search box, shared by the booking page and the client's page. Every NSW place is in nsw-suburbs.json, loaded on first
   use. A place in WanderRules.SUBURBS keeps its own key, so the store can still hold the date. Any other place is sent as "other"
   with its name in the address: the store then sends us a request to confirm, and never guesses a distance from a street name. */
(function (root) {
  "use strict";
  var LISTED = root.WanderRules.SUBURBS.map(function (s) { return { key: s.key, text: s.label, place: s.label }; });
  var MAX = 8, all = LISTED, loading = null, count = 0;
  var here = root.document && document.currentScript ? document.currentScript.src : "";
  function norm(t) { return String(t || "").toLowerCase().replace(/['\u2019.]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^mount /, "mt ").replace(/ nsw\b/, ""); }
  // "Bondi Beach 2026" -> what we show, and what goes in the address.
  function fromLine(line) { return { key: "other", text: line, place: line.replace(/ (\d{4})$/, " NSW $1") }; }
  function use(lines) { all = LISTED.concat(lines.map(fromLine)); all.forEach(function (p) { p.n = norm(p.text); }); return all; }
  use([]);
  function load() {
    if (!loading) loading = fetch(new URL("nsw-suburbs.json", here)).then(function (r) { if (!r.ok) throw new Error("no list"); return r.json(); })
      .then(function (d) { use(d.places); }).catch(function () { loading = null; });
    return loading;
  }
  // Names that start with the words come first, then names with a later word that does; a postcode works too.
  function search(q) {
    var n = norm(q); if (!n) return LISTED.slice(0, MAX);
    var first = [], later = [];
    all.forEach(function (p) { if (p.n.indexOf(n) === 0) first.push(p); else if ((" " + p.n).indexOf(" " + n) >= 0) later.push(p); });
    first.sort(function (a, b) { return bare(a) === n && bare(b) !== n ? -1 : bare(b) === n && bare(a) !== n ? 1 : 0; });
    return first.concat(later).slice(0, MAX);
  }
  function bare(p) { return p.n.replace(/ \d{4}$/, ""); }
  // The one place the typed words name in full, or null when there is none or more than one.
  function exact(q) {
    var n = norm(q), hits = all.filter(function (p) { return n && (p.n === n || bare(p) === n); });
    return hits.length === 1 ? hits[0] : null;
  }
  // The place a saved address ends with, for the change form.
  function fromAddress(address) {
    var key = root.WanderRules.suburbKeyFor(address || ""), tail = /([^,]+) NSW (\d{4})\s*$/i.exec(address || "");
    if (tail) return fromLine(tail[1].trim() + " " + tail[2]);
    return LISTED.filter(function (p) { return p.key === key; })[0] || null;
  }
  // The address we send: the street, with the suburb added when it is not already there.
  function placeFor(street, picked) {
    var s = String(street || "").trim(); if (!picked) return s;
    if (!s) return picked.place;
    return picked.key !== "other" || norm(s).indexOf(norm(picked.place)) >= 0 ? s : s + ", " + picked.place;
  }

  // box: the text input people type in. hidden: the input that carries the key. onPick(place or null) runs on every change.
  function attach(box, hidden, onPick, start) {
    var list = document.createElement("ul"), id = "suburb-list-" + (++count), shown = [], at = -1, picked = null;
    list.id = id; list.className = "suburb-list"; list.hidden = true; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Suburbs");
    [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-expanded", "false"], ["aria-controls", id], ["autocomplete", "off"], ["spellcheck", "false"]].forEach(function (a) { box.setAttribute(a[0], a[1]); });
    box.insertAdjacentElement("afterend", list);
    function close() { list.hidden = true; at = -1; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); }
    function set(p) { picked = p; hidden.value = p ? p.key : ""; box.setCustomValidity(p ? "" : "Pick your suburb from the list."); if (onPick) onPick(p); }
    function pick(p) { box.value = p.text; set(p); close(); }
    function mark(i) {
      at = i; [].forEach.call(list.children, function (li, n) { li.setAttribute("aria-selected", String(n === i)); if (n === i) li.scrollIntoView({ block: "nearest" }); });
      if (i >= 0) box.setAttribute("aria-activedescendant", id + "-" + i); else box.removeAttribute("aria-activedescendant");
    }
    function show() {
      var q = box.value.trim(); shown = search(q);
      if (q.length > 1 && !exact(q)) shown = shown.concat([{ key: "other", text: q, place: q, typed: true }]);
      list.textContent = "";
      shown.forEach(function (p, i) {
        var li = document.createElement("li"); li.id = id + "-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false");
        li.textContent = p.typed ? "Not listed? Use \u201c" + p.text + "\u201d" : p.text; list.appendChild(li);
      });
      at = -1; box.removeAttribute("aria-activedescendant"); list.hidden = !shown.length; box.setAttribute("aria-expanded", String(!!shown.length));
    }
    function refresh() { var p = load(); show(); if (p) p.then(function () { if (document.activeElement === box && !picked) show(); }); }
    box.addEventListener("focus", function () { if (picked) box.select(); refresh(); });
    box.addEventListener("input", function () { set(null); refresh(); });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Escape") return close();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); if (list.hidden) show();
        if (shown.length) mark((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + shown.length) % shown.length);
      } else if (e.key === "Enter" && !list.hidden) { e.preventDefault(); if (shown.length) pick(shown[at < 0 ? 0 : at]); }
    });
    // mousedown keeps the focus in the box, so a scroll of the list on a phone does not close it and a tap still picks.
    list.addEventListener("mousedown", function (e) { e.preventDefault(); });
    list.addEventListener("click", function (e) { var i = [].indexOf.call(list.children, e.target.closest("li")); if (i >= 0) pick(shown[i]); });
    box.addEventListener("blur", function () { if (!picked && box.value.trim()) { var p = exact(box.value); if (p) pick(p); } close(); });
    if (start) { box.value = start.text; picked = start; hidden.value = start.key; } else box.setCustomValidity("Pick your suburb from the list.");
    return { picked: function () { return picked; } };
  }
  var api = { attach: attach, search: search, exact: exact, fromAddress: fromAddress, placeFor: placeFor, use: use, load: load };
  if (typeof module === "object" && module.exports) module.exports = api; else root.WanderSuburbs = api;
})(typeof window === "object" ? window : globalThis);
