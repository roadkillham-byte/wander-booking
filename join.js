/* The email list, shared by the website and the booking page. Any element with data-join becomes a small form that posts to Wander's own
   script (action "join"). With data-about it asks to be told when that thing is in, and news is a separate, unticked box; without it,
   sending the form is the request for news. /news/#stop=<code>, the link in a news email, gets a button that ends the emails.
   Home: wander-booking/join.js. The website carries an identical copy at assets/vendor/join.js: change it here, then copy it across. */
(function (win, doc) {
  "use strict";
  var OK = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z0-9-]{2,}$/i;
  function payload(d) {
    var about = (d.about || "") + (d.about && d.extra ? " (" + d.extra.replace(/\s+/g, " ").trim().slice(0, 30) + ")" : "");
    return { action: "join", website: d.website || "", email: String(d.email || "").trim(), about: about, news: d.about ? !!d.news : true, from: d.from || "" };
  }
  function done(p) {
    if (!p.about) return "You're on the list! Look out for wandermcco@gmail.com.";
    return "Got it! I'll email you once it's in" + (p.news ? ", and you'll get my news too." : ".");
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = { OK: OK, payload: payload, done: done }; return; }

  function post(body) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 25000);
    return fetch(win.WANDER_INTAKE_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), signal: ctrl.signal })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false }; }).then(function (r) { clearTimeout(timer); return r || { ok: false }; });
  }
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function field(label, input, hide) { var l = el("label", hide ? "join-quiet" : ""), s = el("span", "", label); l.append(s, input); return l; }
  var LATER = "I couldn't add you just now. Try again, or text me on 0492 801 058.";

  function mount(box) {
    var d = box.dataset, f = el("form", "join"), mail = el("input"), trap = el("input"), say = el("p", "join-say"), go = el("button", d.cls || "btn", d.button || "Keep me posted"), extra, tick;
    f.noValidate = true; mail.type = "email"; mail.name = "email"; mail.autocomplete = "email"; mail.placeholder = "you@example.com"; mail.maxLength = 120; mail.required = true;
    trap.name = "website"; trap.tabIndex = -1; trap.autocomplete = "off"; go.type = "submit"; say.setAttribute("role", "status");
    if (d.ask) { extra = el("input"); extra.maxLength = 30; f.append(field(d.ask, extra)); }
    var row = el("div", "join-row"); row.append(field("Your email", mail), go); f.append(row);
    if (d.about) { tick = el("input"); tick.type = "checkbox"; var t = el("label", "join-tick"); t.append(tick, el("span", "", "Send me Wander news too. I can stop any time.")); f.append(t); }
    var hp = field("Leave this empty", trap); hp.className = "join-hp"; hp.setAttribute("aria-hidden", "true"); f.append(hp, say);
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var p = payload({ about: d.about, extra: extra && extra.value, news: tick && tick.checked, email: mail.value, website: trap.value, from: d.from });
      if (!OK.test(p.email)) { say.textContent = "Please check your email address."; mail.setAttribute("aria-invalid", "true"); mail.focus(); return; }
      mail.removeAttribute("aria-invalid"); go.disabled = true; say.textContent = "Adding you…";
      post(p).then(function (r) {
        go.disabled = false;
        if (!r.ok) { say.textContent = r.error === "email" ? "Please check your email address." : LATER; return; }
        var yes = el("p", "join-done", done(p)); yes.setAttribute("role", "status"); yes.tabIndex = -1; f.replaceWith(yes); yes.focus({ preventScroll: true });
      });
    });
    box.replaceChildren(f);
  }

  // A button, never an automatic stop, so a mail scanner opening the link changes nothing.
  function stop(box) {
    var code = (/^#stop=([a-z0-9]{32})$/.exec(win.location.hash) || [])[1]; if (!code) return;
    var h = el("h2", "", "Stop my emails to you?"), b = el("button", "btn", "Stop the emails"), say = el("p"); b.type = "button"; say.setAttribute("role", "status");
    b.addEventListener("click", function () {
      b.disabled = true; say.textContent = "Stopping them…";
      post({ action: "leave", code: code }).then(function (r) {
        b.disabled = false; if (r.ok) b.remove();
        say.textContent = r.ok ? "Done. You won't get any more emails from this list." : "I couldn't stop them from here. Text me on 0492 801 058 and I'll sort it.";
      });
    });
    box.replaceChildren(h, b, say); box.hidden = false;
  }

  function init() {
    if (!win.WANDER_INTAKE_URL || !win.fetch) return;   // whatever the page already says stays
    var css = el("style");
    css.textContent = ".join{max-width:460px;margin:12px auto;text-align:left}.join-row{display:flex;gap:10px;align-items:flex-end}.join label{display:block;margin:0 0 10px;font-size:17px}.join-row label{flex:1;min-width:0;margin:0}" +
      ".join input:not([type=checkbox]){display:block;box-sizing:border-box;width:100%;min-height:50px;margin-top:4px;padding:10px 14px;font:inherit;font-size:18px;color:#4d3b31;background:#fff;border:2px solid #174638;border-radius:14px}" +
      ".join input[aria-invalid]{border-color:#f57b00}.join-row button{flex:none;width:auto;margin:0;min-height:50px;padding:10px 20px;font-size:19px;cursor:pointer}.join label.join-tick{display:flex;gap:10px;align-items:center;min-height:44px;margin:6px 0 0}.join-tick input{flex:none;width:22px;height:22px;margin:0;accent-color:#f57b00}" +
      ".join-hp{position:absolute!important;left:-9999px;width:1px;height:1px;overflow:hidden}.join-say{min-height:1.4em;margin:6px 0 0}.join-done{outline:0;font-size:20px}@media(max-width:420px){.join-row{flex-direction:column;align-items:stretch}.join-row label{flex:none}}";
    doc.head.appendChild(css);
    [].forEach.call(doc.querySelectorAll("[data-join]"), mount);
    var s = doc.getElementById("stop-news"); if (s) stop(s);
  }
  init();
})(typeof window !== "undefined" ? window : null, typeof document !== "undefined" ? document : null);
