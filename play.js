/* Wander's play, shared by the website and the booking page so every page feels the same: Wander's own duck feet (from the van menu)
   follow the cursor, cards and buttons tilt towards it, the cup leans after it, and a question opens when you rest on it.
   Home: wander-booking/play.js. The website carries an identical copy at assets/vendor/play.js: change it here, then copy it across.
   Mouse only, and nothing moves for people who ask for less motion. No network, no tracking, nothing stored. */
(function (win, doc) {
  "use strict";
  var FEET = ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADwAAAA9CAMAAADGfvrlAAAASFBMVEX////y6uL58ujx6+Lx6uH///7y6+Lx6+H//vTx6uL//PLy6+H38Ofy6uHx6+D+9+7/+/H89Ov///r79Or48efw6uHx6uD/+O7MOi9IAAAAAXRSTlMAQObYZgAAActJREFUSMe1l9m2gyAMRSuGgGJFscP//+nVCl5UhkhX8+hiAyHT8Xb7nVWsLmaBo/iCRVkKS0SEwns3M4stll2aLTBTRXDbLXCZ03dcrcu8SxX42AsL63SwOIeAx4OFx7TTBuWJhhadpZ2uAYfj9g3bYNanYJyfdRL3Y245myAZ0M8a7tPoWxKuzGeNgS2ZqocPm0A0kLktR+ucFmtYxNDtjj5lqECNg6XvkwsLtJVSoPco6uOxON/MwcpfySY82mMXC7v308WKY9JY46ftupi/3AeVhtFsRd2r9XW9YgOToaVNFHjarNVe/KoMbFsZwhioliyMb9G/5BZ+8BOnl3maMYwUC16yYZ+xgl+Bj/3BPQXFuAiWFsl0c25GdPpco/CmHhwaA+RzQ81BGRocHl5VR2ENJnpZxtg91v0J8Ds2cmudv3R8XE85dky04eyDs9TUy2S4xvzwiNkD8homnltNRg+kMtxQ1USohWYFXbyljARFhkOMJqigOtKG/+fLda+lokvOUz1QVSSe66MTcFX8eV2ern1P4ZLkc5eLtzu2vcIu/xbxyZQ/+gt20aOFd94JV9kUaHW1BpuXsLPuNcgGVvZ7srSkJ9x+Z39UNiiuC1hlfQAAAABJRU5ErkJggg==",
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADoAAAA9CAMAAADLYIqiAAAAS1BMVEX////y6uHy6uL89Ovy6+L99u3x6uHx6+H38Of///rw6+H78+ry6+Hz6+P//PP48ef////79Ovx6+L/+/L//fT/+O/x6uLw6uHy6eDycDptAAAAAXRSTlMAQObYZgAAAeZJREFUSMe1l9mWgyAMhgcMUYpjka3z/k86LrWKgixnJlft4XwkkJD8fn39j5FakDZAK1EGgHVk2wFURsxh8vqocioAKiOenU5oX05+DwsqoByF54JChVe5kjCqUlLpNxq+qN7INoZ2zw21AZZK6GIpp1u8s11WcVpt3JzAwGnQ7KQ9s3TOm569ttZdqpyMB6/a+dsuGeczowbA88YHpwDM2xmHbonlswvxogYPBX2oZLRLgbI1Epx+dg1Rn80dgm92zwobl0WzxjldxAzrjrTvrZoT22wHIoKtS5K+d9oOxQ1QYjicvSq7ZpECU34cbr/PZzNCwFD3UzETePsEu9USQtJwZM4xsf01n1fhRBqGhu2/5V4fCopMHArYdUWoPj4JLEKN18TKIvYbSslR/RaLogA9PRaXj176hq5He5NJBvprm+nX3bTtRLgYnzMJewV76IOnq6qLTCE3JNnexURAqjLG6Oj7SWWIRWeN1/dDNXinaYi5O+5wOzPRYn7ln6yJX5Vu71G0UZSnhJSKseyVlAPIwqjMECV98LgiS84En4zM0m4YeH+58gsuISuZq1PhPBBYvq4+15QsEfDeHfESoen64x2VKeP2EDMvFZmFKQ1NE1nxDbBMMcYrBPUUs+G8/fPPtl/ISiCgrw+6OgAAAABJRU5ErkJggg=="];
  var STEP = 46, SIDE = 9, POOL = 18, LIFE = 300; // gone almost at once, so the feet never sit over words (Sam, 25 Dec 2026)
  var TILT = ".go,.door,.payers span,.gear-island", VARS = ["--rx", "--ry", "--mx", "--my"];
  var ORANGE = "#f57b00", CREAM = "#f2ebe2";

  // Where the next prints fall between the last one and the cursor: evenly spaced, toes in the direction of travel, left then right.
  function prints(from, to, side, step) {
    var dx = to.x - from.x, dy = to.y - from.y, dist = Math.sqrt(dx * dx + dy * dy), n = Math.floor(dist / step), out = [];
    if (!n) return out;
    var ux = dx / dist, uy = dy / dist, turn = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    for (var i = Math.max(1, n - 7); i <= n; i++) {
      side = -side;
      out.push({ x: from.x + ux * step * i - uy * SIDE * side, y: from.y + uy * step * i + ux * SIDE * side, ax: from.x + ux * step * i, ay: from.y + uy * step * i, turn: turn, side: side });
    }
    return out;
  }
  // Cream feet on the dark greens, orange feet on the pale paper.
  function footColour(rgb) {
    var m = String(rgb).match(/[\d.]+/g) || [255, 255, 255];
    return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] < 150 ? CREAM : ORANGE;
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = { prints: prints, footColour: footColour, STEP: STEP, LIFE: LIFE }; return; }
  if (!win || !win.matchMedia || !win.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
  var still = win.matchMedia("(prefers-reduced-motion:reduce)").matches;

  // Resting on a question opens it, and it stays open: closing on the way out would pull the next one from under the cursor.
  // Only a real move counts, so scrolling past does not open anything.
  var resting = null, timer = 0, opened = null, openedAt = 0;
  function rest(d) {
    if (d === resting) return;
    clearTimeout(timer); resting = d;
    if (d && !d.open) timer = setTimeout(function () { if (!d.open && d.isConnected) { d.setAttribute("data-hover-open", ""); opened = d; openedAt = Date.now(); d.open = true; } }, 160);
  }
  doc.addEventListener("click", function (e) {
    var s = e.target.closest && e.target.closest("summary"); if (!s) return;
    clearTimeout(timer);
    // A click that lands just as the hover opened it means "open", not "close".
    if (s.parentNode === opened && Date.now() - openedAt < 600) e.preventDefault();
  });

  var css = doc.createElement("style");
  css.textContent = ".wander-feet{position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;z-index:2147483000;pointer-events:none}" +
    ".wander-feet i{position:absolute;left:-13px;top:-13px;width:26px;height:26px;opacity:0;pointer-events:none;-webkit-mask:var(--foot) center/contain no-repeat;mask:var(--foot) center/contain no-repeat}" +
    ".tilting{position:relative;transform:perspective(700px) translateY(-3px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))!important;transition:transform .16s ease,box-shadow .16s ease}" +
    ".tilting::after{content:\"\";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.3),transparent 55%)}" +
    "@media print{.wander-feet{display:none}}";
  if (!still) doc.head.appendChild(css);

  var layer = null, feet = [], next = 0, at = null, side = 1;
  function follow() { if (layer) layer.style.transform = "translate(" + -win.scrollX + "px," + -win.scrollY + "px)"; }
  function ground(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var c = win.getComputedStyle(el).backgroundColor, m = c.match(/[\d.]+/g);
      if (m && (m.length < 4 || +m[3] > 0.5)) return c;
    }
    return "rgb(255,255,255)";
  }
  function walk(e) {
    var here = { x: e.clientX + win.scrollX, y: e.clientY + win.scrollY };
    if (!at) { at = here; return; }
    var list = prints(at, here, side, STEP); if (!list.length) return;
    var last = list[list.length - 1]; side = last.side; at = { x: last.ax, y: last.ay };
    if (e.target.closest("input,textarea,select,iframe")) return;   // never over what someone is typing
    if (!layer) {
      layer = doc.createElement("div"); layer.className = "wander-feet"; layer.setAttribute("aria-hidden", "true");
      for (var i = 0; i < POOL; i++) { var f = doc.createElement("i"); f.style.setProperty("--foot", "url(" + FEET[i % 2] + ")"); layer.appendChild(f); feet.push(f); }
    }
    // An open sheet sits above the whole page, so the feet walk inside it.
    var home = e.target.closest("dialog[open]") || doc.body;
    if (layer.parentNode !== home) home.appendChild(layer);
    follow();
    var colour = footColour(ground(e.target));
    list.forEach(function (p, i) {
      if (next % 2 !== (p.side > 0 ? 1 : 0)) next = (next + 1) % POOL;
      var f = feet[next]; next = (next + 1) % POOL;
      f.style.background = colour; f.style.transform = "translate(" + p.x.toFixed(1) + "px," + p.y.toFixed(1) + "px) rotate(" + (p.turn + p.side * 8).toFixed(0) + "deg)";
      if (f.animate) f.animate([{ opacity: .6 }, { opacity: 0 }], { duration: LIFE, delay: i * 8, easing: "linear" });
    });
  }

  var cur = null, last = null, queued = false;
  function clear(el) { if (el) { VARS.forEach(function (v) { el.style.removeProperty(v); }); el.classList.remove("tilting"); } }
  function clamp(n) { return Math.max(-1, Math.min(1, n)); }
  function paint() {
    queued = false; if (!last) return;
    walk(last);
    if (cur) {
      var r = cur.getBoundingClientRect(), x = clamp((last.clientX - r.left) / r.width * 2 - 1), y = clamp((last.clientY - r.top) / r.height * 2 - 1), k = r.height > 90 ? 3 : 6;
      cur.style.setProperty("--rx", (-y * k).toFixed(1) + "deg"); cur.style.setProperty("--ry", (x * k).toFixed(1) + "deg");
      cur.style.setProperty("--mx", ((x + 1) * 50).toFixed(0) + "%"); cur.style.setProperty("--my", ((y + 1) * 50).toFixed(0) + "%");
      cur.classList.add("tilting");
    }
    var cup = doc.getElementById("hero-cup");
    if (cup) { var c = cup.getBoundingClientRect(); if (c.width && last.clientY < c.bottom + 60) cup.style.setProperty("--lean", (clamp((last.clientX - c.left - c.width / 2) / 500) * 12).toFixed(1) + "deg"); }
  }
  doc.addEventListener("pointermove", function (e) {
    if (e.pointerType && e.pointerType !== "mouse") return;
    var t = e.target && e.target.closest ? e.target : null; if (!t) return;
    if (last && last.clientX === e.clientX && last.clientY === e.clientY) return;
    last = e; rest(t.closest("details"));
    if (still) return;
    var el = t.closest(TILT); if (el && el.disabled) el = null;
    if (cur !== el) clear(cur);
    cur = el;
    if (!queued) { queued = true; win.requestAnimationFrame(paint); }
  }, { passive: true });
  function gone() { clear(cur); cur = null; at = null; rest(null); }
  win.addEventListener("scroll", follow, { passive: true });
  win.addEventListener("blur", gone); doc.documentElement.addEventListener("pointerleave", gone);
})(typeof window !== "undefined" ? window : null, typeof document !== "undefined" ? document : null);
