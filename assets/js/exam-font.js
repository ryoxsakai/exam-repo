/* This-device preference for exam text; does not change the UI font. */
(function () {
  "use strict";
  var key = "exam_content_font";
  var root = document.documentElement;
  var select;
  function set(font) {
    var value = font === "kosugi" ? "kosugi" : "serif";
    if (value === "kosugi") root.setAttribute("data-exam-font", value);
    else root.removeAttribute("data-exam-font");
    if (select) select.value = value;
  }
  function restore() {
    try { set(window.localStorage.getItem(key)); } catch (_) { /* storage is optional */ }
  }
  restore();
  document.addEventListener("DOMContentLoaded", function () {
    select = document.getElementById("cfg-exam-font");
    if (!select) return;
    select.value = root.getAttribute("data-exam-font") || "serif";
    select.addEventListener("change", function () {
      set(select.value);
      try { window.localStorage.setItem(key, select.value); } catch (_) { /* current page still updates */ }
    });
  });
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) restore();
  });
  window.addEventListener("storage", function (event) {
    if (event.key === key || event.key === null) restore();
  });
})();
