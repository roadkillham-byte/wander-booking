/* Sam's short videos, shared by the website and the booking page. A card (<a class="vsl" href="the video">) opens the video over the page, with sound,
   and offers the button Sam talks about under it. Nothing downloads until the card is tapped. Without JavaScript the link plays the file itself.
   data-vsl: the video's short name. data-then: a selector for the page's own button to press after the video; data-say: its label.
   Pages can listen for "wander:video" ({ name, act: "play" or "end", pct }) to count plays.
   Home: wander-booking/vsl.js. The website carries an identical copy at assets/vendor/vsl.js: change it here, then copy it across. */
(function (win, doc) {
  "use strict";
  // How much of the video was reached, 0 to 100.
  function percent(at, length) { return length > 0 && at > 0 ? Math.min(100, Math.round(at / length * 100)) : 0; }
  if (typeof module === "object" && module.exports) { module.exports = { percent: percent }; return; }
  function tell(name, act, pct) { try { doc.dispatchEvent(new CustomEvent("wander:video", { detail: { name: name, act: act, pct: pct } })); } catch (e) {} }
  function open(card) {
    var name = card.dataset.vsl, target = card.dataset.then && doc.querySelector(card.dataset.then), furthest = 0, over = false;
    var box = doc.createElement("dialog"), inner = doc.createElement("div"), shut = doc.createElement("button"), video = doc.createElement("video");
    box.className = "vsl-box"; box.setAttribute("aria-label", card.querySelector("b").textContent); inner.className = "vsl-in";
    shut.type = "button"; shut.className = "vsl-x"; shut.textContent = "Close"; shut.onclick = function () { box.close(); };
    video.controls = true; video.playsInline = true; video.setAttribute("playsinline", ""); video.preload = "auto"; video.src = card.href;
    var pic = card.querySelector("img"); if (pic) video.poster = pic.src;
    video.addEventListener("timeupdate", function () { furthest = Math.max(furthest, percent(video.currentTime, video.duration)); });
    inner.append(shut, video);
    if (target) {
      var next = doc.createElement("button"); next.type = "button"; next.textContent = card.dataset.say || target.textContent;
      next.onclick = function () {
        box.close(); target.click();
        if (target.tagName !== "A") { var to = card.dataset.focus && doc.querySelector(card.dataset.focus) || target; to.scrollIntoView({ block: "center" }); to.focus({ preventScroll: true }); }
      };
      inner.append(next);
    }
    box.append(inner); doc.body.append(box);
    function done() { if (!over) { over = true; tell(name, "end", furthest); } }
    box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
    box.addEventListener("close", function () { win.removeEventListener("pagehide", done); done(); video.pause(); video.removeAttribute("src"); video.load(); box.remove(); });
    win.addEventListener("pagehide", done);
    box.showModal(); tell(name, "play", 0);
    var p = video.play(); if (p && p.catch) p.catch(function () {});   // a browser that will not start it shows the play button
  }
  doc.addEventListener("click", function (e) {
    var card = e.target.closest && e.target.closest("a.vsl");
    if (!card || e.ctrlKey || e.metaKey || e.shiftKey || e.button || !win.HTMLDialogElement) return;
    e.preventDefault(); open(card);
  });
})(typeof window === "undefined" ? {} : window, typeof document === "undefined" ? null : document);
