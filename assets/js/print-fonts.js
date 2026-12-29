// Optional static print fonts. Warm versioned files in the background; an
// immediate print uses the existing fonts and never waits for this warmup.
(function () {
  "use strict";
  var base = new URL("assets/fonts/exam-static-v1/", document.baseURI);
  var stylesheet = new URL("assets/css/print-static-fonts.css?v=1", document.baseURI);
  var files = [
    "latin-serif-400.woff2", "latin-serif-700.woff2",
    "latin-serif-400-italic.woff2", "latin-serif-700-italic.woff2",
    "japanese-serif-400.woff2", "japanese-serif-700.woff2",
    "japanese-sans-400.woff2", "japanese-sans-700.woff2",
    "japanese-sans-600.woff2", "japanese-sans-800.woff2",
    "japanese-sans-500.woff2", "latin-serif-500.woff2",
    "latin-serif-600.woff2", "latin-serif-500-italic.woff2",
    "latin-serif-600-italic.woff2"
  ];
  var done = new Set(), active = null, timer = null, sheet = null, ready = false, blockedUntil = 0;
  function allowed() {
    var c = navigator.connection;
    return document.visibilityState !== "hidden" &&
      !(c && (c.saveData || /^(slow-2g|2g|3g)$/.test(c.effectiveType || "")));
  }
  function queue(delay) {
    if (ready || timer !== null || !allowed()) return;
    timer = setTimeout(function () {
      timer = null;
      if (window.requestIdleCallback) requestIdleCallback(warm, {timeout: 2000});
      else warm();
    }, delay);
  }
  async function warm() {
    if (ready || active || !allowed()) return;
    if (Date.now() < blockedUntil) { queue(blockedUntil - Date.now()); return; }
    var controller = new AbortController();
    active = controller;
    try {
      // Limit bandwidth competition and never let a failure delay a print.
      var remaining = files.filter(function (name) { return !done.has(name); });
      for (var i = 0; i < remaining.length; i += 2) {
        if (controller.signal.aborted || !allowed()) return;
        await Promise.all(remaining.slice(i, i + 2).map(async function (name) {
          var response = await fetch(new URL(name, base), {
            cache: "force-cache", priority: "low", credentials: "same-origin",
            signal: controller.signal
          });
          if (!response.ok) throw new Error("Static print font unavailable");
          var bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length < 48 || String.fromCharCode.apply(null, bytes.slice(0, 4)) !== "wOF2") throw new Error("Invalid static font");
          done.add(name);
        }));
      }
      if (controller.signal.aborted || done.size !== files.length) return;
      var link = document.createElement("link"); sheet = link;
      link.rel = "stylesheet"; link.href = stylesheet.href;
      await new Promise(function (resolve, reject) {
        link.onload = resolve;
        link.onerror = function () { reject(new Error("Static print stylesheet unavailable")); };
        controller.signal.addEventListener("abort", function () { reject(new Error("Print started")); }, {once: true});
        document.head.appendChild(link);
      });
      if (controller.signal.aborted || active !== controller) return;
      document.documentElement.setAttribute("data-exam-static-print-fonts", "ready");
      ready = true;
    } catch (_error) {
      if (sheet && !ready) sheet.remove();
      sheet = null;
      // No repeated retries on a poor connection; leave ordinary print working.
      if (!controller.signal.aborted) queue(120000);
    } finally {
      if (active === controller) active = null;
    }
  }
  function beforePrepare() {
    if (ready) return true;
    blockedUntil = Date.now() + 30000;
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (active) active.abort();
    if (sheet) { sheet.remove(); sheet = null; }
    queue(30000);
    return false;
  }
  window.ExamStaticPrintFonts = {beforePrepare: beforePrepare, isReady: function () { return ready; }};
  window.addEventListener("beforeprint", beforePrepare);
  window.addEventListener("afterprint", function () { queue(2000); });
  document.addEventListener("visibilitychange", function () { if (allowed()) queue(2000); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { queue(2000); }, {once: true});
  else queue(2000);
})();
