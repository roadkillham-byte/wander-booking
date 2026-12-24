/* The booking page's play, matched to the Wander home page: buttons and doors tilt towards the cursor, the cup in the header leans
   after it, and a question opens when you rest on it. Mouse only; nothing moves for people who ask for less motion. */
(function (win, doc) {
  "use strict";
  var fine = win.matchMedia && win.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var still = win.matchMedia && win.matchMedia("(prefers-reduced-motion:reduce)").matches;
  // Resting on a question opens it, and it stays open: closing on the way out would pull the next one from under the cursor.
  if (fine) [].forEach.call(doc.querySelectorAll(".good details,.why details"), function (d) {
    var timer = 0, byHover = 0;
    d.addEventListener("pointerenter", function () { timer = setTimeout(function () { if (!d.open) { d.open = true; byHover = Date.now(); } }, 140); });
    d.addEventListener("pointerleave", function () { clearTimeout(timer); });
    // A click that lands just as the hover opened it means "open", not "close".
    d.querySelector("summary").addEventListener("click", function (e) { clearTimeout(timer); if (Date.now() - byHover < 600) e.preventDefault(); });
  });
  if (!fine || still) return;
  var SEL = ".go,.door,.payers span", VARS = ["--rx", "--ry", "--mx", "--my"], cur = null, last = null, queued = false;
  var hero = doc.querySelector("header"), cup = doc.getElementById("hero-cup");
  function clear(el) { if (el) { VARS.forEach(function (v) { el.style.removeProperty(v); }); el.classList.remove("tilting"); } }
  function clamp(n) { return Math.max(-1, Math.min(1, n)); }
  function paint() {
    queued = false; if (!last) return;
    if (cur) {
      var r = cur.getBoundingClientRect(), x = clamp((last.clientX - r.left) / r.width * 2 - 1), y = clamp((last.clientY - r.top) / r.height * 2 - 1);
      var k = r.height > 90 ? 3 : 6;
      cur.style.setProperty("--rx", (-y * k).toFixed(1) + "deg"); cur.style.setProperty("--ry", (x * k).toFixed(1) + "deg");
      cur.style.setProperty("--mx", ((x + 1) * 50).toFixed(0) + "%"); cur.style.setProperty("--my", ((y + 1) * 50).toFixed(0) + "%");
      cur.classList.add("tilting");
    }
    if (hero && last.clientY < hero.getBoundingClientRect().bottom) {
      var h = hero.getBoundingClientRect();
      hero.style.setProperty("--gx", (last.clientX - h.left).toFixed(0) + "px"); hero.style.setProperty("--gy", (last.clientY - h.top).toFixed(0) + "px");
      if (cup) { var c = cup.getBoundingClientRect(); cup.style.setProperty("--lean", (clamp((last.clientX - c.left - c.width / 2) / 500) * 12).toFixed(1) + "deg"); }
    }
  }
  doc.addEventListener("pointermove", function (e) {
    if (e.pointerType && e.pointerType !== "mouse") return;
    var el = e.target.closest ? e.target.closest(SEL) : null;
    if (cur !== el) clear(cur);
    cur = el; last = e;
    if (!queued) { queued = true; win.requestAnimationFrame(paint); }
  }, { passive: true });
  win.addEventListener("blur", function () { clear(cur); cur = null; });
})(window, document);
