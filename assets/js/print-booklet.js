/* Optional paginated output for physical booklet parity and cover-excluded folios.
   Paged.js is loaded locally inside an isolated frame only when either option is on. */
(function () {
  "use strict";
  var activeFrame;
  // Index final pages only after blank-page insertion. IDs are local to a
  // question and side, so reused IDs in another paper cannot resolve here.
  function resolvePageReferences(pages, hasCover, showFolios) {
    if (!showFolios) return;
    var targets = new Map();
    function key(node, attr) {
      var scope = node.closest("[data-page-ref-scope]");
      return scope ? JSON.stringify([scope.getAttribute("data-page-ref-scope"), node.getAttribute(attr)]) : null;
    }
    pages.forEach(function (page, index) {
      if ((hasCover && index === 0) || page.classList.contains("pagedjs_blank_page")) return;
      page.querySelectorAll("[data-page-target]").forEach(function (node) {
        var id = key(node, "data-page-target");
        if (!id || !node.querySelector("img")) return;
        var number = index + 1 - (hasCover ? 1 : 0);
        targets.set(id, targets.has(id) && targets.get(id) !== number ? null : number);
      });
    });
    pages.forEach(function (page) {
      page.querySelectorAll("[data-page-ref]").forEach(function (node) {
        var number = targets.get(key(node, "data-page-ref"));
        if (number != null) node.textContent = node.getAttribute("data-page-format").replace("{n}", number);
      });
    });
  }
  async function prepare(area, opts) {
    if (window.ExamStaticPrintFonts) window.ExamStaticPrintFonts.beforePrepare();
    if (activeFrame) activeFrame.remove();
    var frame = document.createElement("iframe");
    frame.title = "冊子印刷用ドキュメント";
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0";
    document.body.appendChild(frame);
    activeFrame = frame;
    try {
      var doc = frame.contentDocument;
      doc.open(); doc.write('<!doctype html><html lang="ja"><head><meta charset="utf-8"></head><body><div id="booklet-pages"></div></body></html>'); doc.close();
      if (document.documentElement.getAttribute("data-exam-font") === "kosugi") {
        doc.documentElement.setAttribute("data-exam-font", "kosugi");
      }
      if (document.documentElement.getAttribute("data-exam-static-print-fonts") === "ready") {
        doc.documentElement.setAttribute("data-exam-static-print-fonts", "ready");
      }
      var base = doc.createElement("base"); base.href = document.baseURI; doc.head.appendChild(base);
      var styles = await Promise.all(Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(async function (link) {
        var url = new URL(link.href);
        if (url.origin !== location.origin) {
          return new Promise(function (resolve) {
            var fontLink = link.cloneNode(true);
            fontLink.onload = fontLink.onerror = function () { resolve(""); };
            doc.head.appendChild(fontLink);
          });
        }
        var response = await fetch(url.href);
        if (!response.ok) throw new Error("印刷用スタイルを読み込めませんでした");
        // Resolve relative font/image URLs against each stylesheet, not the frame.
        return (await response.text()).replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/g, function (_, quote, value) {
          return 'url("' + new URL(value, url.href).href + '")';
        });
      }));
      var css = styles.join("\n")
        .replace(/@media\s+print\b/g, "@media all")
        .replace(/body\s*>\s*\*:not\(#print-area\)\s*\{[^}]*\}/g, "")
        .replace(/#print-area\s*\{\s*display:\s*none;?\s*\}/g, "")
        .replace(/#print-area/g, ".booklet-source");
      // Paged.js needs print rules at the top level to discover forced breaks.
      var sheet = new frame.contentWindow.CSSStyleSheet();
      sheet.replaceSync(css);
      function flatten(rules) {
        return Array.from(rules).map(function (rule) {
          if (rule.type === 4) return frame.contentWindow.matchMedia(rule.conditionText).matches ? flatten(rule.cssRules) : "";
          return rule.cssText;
        }).join("\n");
      }
      css = flatten(sheet.cssRules);
      css += "\n@page{size:A4;margin:15mm 0;} .booklet-source.print-out{page:auto;}\nhtml,body{margin:0;padding:0;min-height:0;background:white;}" +
        ".booklet-source.print-out .print-cover{height:267mm;box-sizing:border-box;}";
      await new Promise(function (resolve, reject) {
        var script = doc.createElement("script");
        script.src = new URL("assets/vendor/pagedjs/paged.min.js", document.baseURI).href;
        script.onload = resolve; script.onerror = function () { reject(new Error("冊子のページ割り処理を読み込めませんでした")); };
        doc.head.appendChild(script);
      });
      var source = area.cloneNode(true);
      source.removeAttribute("id");
      source.classList.remove("print-page-numbers");
      source.classList.add("booklet-source");
      // A fragmented CSS table recalculates its speaker column on the next page.
      // Measure the common gutter once, then print each turn as flowing blocks.
      var dialogueCSS = "\n.booklet-source .exam-dialogue{display:block;}" +
        ".booklet-source .exam-dialogue-turn{display:block;position:relative;padding-inline-start:calc(var(--booklet-dialogue-section-gutter, 0px) + var(--booklet-speaker-gutter));break-inside:avoid;page-break-inside:avoid;}" +
        ".booklet-source .exam-dialogue-number{display:block;position:absolute;inset-inline-start:0;width:var(--booklet-dialogue-section-gutter);box-sizing:border-box;}" +
        ".booklet-source .exam-dialogue-name{display:block;position:absolute;inset-inline-start:var(--booklet-dialogue-section-gutter, 0px);width:var(--booklet-speaker-gutter);box-sizing:border-box;}" +
        ".booklet-source .exam-dialogue-speech{display:block;min-width:0;}";
      var sourceStyle = doc.createElement("style"); sourceStyle.textContent = css; doc.head.appendChild(sourceStyle);
      doc.body.appendChild(source);
      await doc.fonts.ready;
      if (window.Markup && window.Markup.fitMarkerLabels) window.Markup.fitMarkerLabels(doc);
      await Promise.all(Array.from(source.querySelectorAll("img")).map(function (img) { return img.decode ? img.decode().catch(function () {}) : Promise.resolve(); }));
      source.querySelectorAll(".exam-dialogue").forEach(function (dialogue) {
        function setGutter(cellSelector, property) {
          var gutter = 0;
          dialogue.querySelectorAll(cellSelector).forEach(function (cell) {
            var label = cell.firstElementChild;
            if (!label) return;
            var pad = parseFloat(frame.contentWindow.getComputedStyle(cell).paddingInlineEnd) || 0;
            gutter = Math.max(gutter, label.getBoundingClientRect().width + pad);
          });
          if (gutter) dialogue.style.setProperty(property, Math.ceil(gutter) + "px");
        }
        setGutter(".exam-dialogue-number", "--booklet-dialogue-section-gutter");
        setGutter(".exam-dialogue-name", "--booklet-speaker-gutter");
      });
      css += dialogueCSS;
      sourceStyle.textContent = css;
      // Paged.js 0.4 marks any inline-styled node without explicit display as hidden.
      [source].concat(Array.from(source.querySelectorAll("[style]"))).forEach(function (node) {
        if (!node.style.display) node.style.display = frame.contentWindow.getComputedStyle(node).display;
      });
      source.querySelectorAll(".print-q").forEach(function (question, index) {
        if (question.querySelector("[data-page-ref], [data-page-target]"))
          question.setAttribute("data-page-ref-scope", index);
      });
      if (opts.pageNumbers) {
        source.querySelectorAll("[data-page-ref]").forEach(function (node) {
          // Reserve room before paginating so substituting the folio cannot reflow pages.
          var fallback = node.textContent;
          node.style.display = "inline-block";
          node.style.whiteSpace = "nowrap";
          var width = node.getBoundingClientRect().width;
          node.textContent = node.getAttribute("data-page-format").replace("{n}", "8888");
          width = Math.max(width, node.getBoundingClientRect().width);
          node.textContent = fallback;
          if (width > 0) node.style.width = Math.ceil(width) + "px";
        });
      }
      source.remove(); sourceStyle.remove();
      // Splitting a short run of empty ruled rows at a page edge can make
      // Paged.js resume at the start of its enclosing question, replaying it.
      // Only keep short ruled fields intact in the booklet clone. Long fields
      // and character grids must retain their normal pagination.
      Array.from(source.querySelectorAll(".print-writing-space-tagged")).forEach(function (field) {
        var ruled = field.querySelectorAll(".print-writing-line").length;
        if (ruled && ruled <= 8) {
          field.classList.add("booklet-short-lines");
        }
      });
      // Paged.js can leave a question number alone on the previous page.
      // Group only a short, directly adjacent heading and its first field.
      Array.from(source.querySelectorAll(".print-writing-space-tagged")).forEach(function (field) {
        var heading = field.previousElementSibling;
        if (!heading || !heading.classList.contains("question-block-header") ||
            (field.querySelectorAll(".print-writing-line").length || field.children.length) > 8 ||
            heading.textContent.length > 240) return;
        var item = doc.createElement("div");
        item.className = "booklet-writing-item";
        heading.before(item);
        item.append(heading, field);
      });
      css += "\n.booklet-source .booklet-short-lines,.booklet-source .booklet-writing-item{break-inside:avoid;page-break-inside:avoid;}";
      // Keep a trailing run of empty headings with the following material.
      // Paged.js may ignore break-after:avoid across nested block boundaries.
      // Identify label-only rows on the complete clone. A partially paginated
      // sentence can otherwise look like an empty label at a page boundary.
      var labelSelectors = [
        ".exam-doc .body-title",
        ".question-block-header:has(> .question-badge:only-child)",
        ".exam-doc .blk:has(> .blank-badge:only-child)",
        ".exam-doc .blk:has(> .mark-number:only-child)",
        ".exam-commentary-entry:has(> .exam-commentary-body:empty)"
      ].join(", ");
      source.querySelectorAll(labelSelectors).forEach(function (row) {
        if (row.matches(".blk:not(.body-title)") && row.firstElementChild.textContent.trim() !== row.textContent.trim()) return;
        if (row.textContent.trim() && row.textContent.length <= 180) row.setAttribute("data-booklet-heading", "true");
      });
      // Lead instructions are merged into the first body/question field as
      // lead-line blocks. They do not count as substantive material after
      // the major heading, but a lead-only record must still print normally.
      source.querySelectorAll(".print-q").forEach(function (question) {
        var field = question.querySelector(":scope > .print-field");
        var body = field && field.querySelector(":scope > .exam-doc");
        if (!body) return;
        var leads = [];
        for (var node = body.firstElementChild; node; node = node.nextElementSibling) {
          if (node.classList.contains("lead-line")) leads.push(node);
          else if (node.textContent.trim() || node.matches("img,svg,table,hr") || node.querySelector("img,svg,table,hr")) break;
        }
        if (leads.length && (node || field.nextElementSibling)) {
          leads.forEach(function (lead) { lead.setAttribute("data-booklet-heading", "true"); });
        }
      });
      var Paged = frame.contentWindow.PagedModule;
      Paged.registerHandlers(class BookletHeadings extends Paged.Handler {
        // Paged.js can carry a nested label's break-after:avoid over to
        // the next question or field. Moving a split previous sibling then
        // restarts that entire question. Keep real heading and forced breaks.
        afterParsed(root) {
          root.querySelectorAll('.print-q + .print-q, .print-field + .print-field').forEach(function (next) {
            var prev = next.previousElementSibling;
            if (next.dataset.previousBreakAfter === "avoid" && prev.dataset.breakAfter !== "avoid") {
              next.removeAttribute("data-previous-break-after");
            }
          });
        }
        // Paged.js 0.4 resolves an overflowing text node by substring. In
        // sequences of circled choices, identical separators share a parent.
        // Use the preceding inline's source reference to disambiguate them.
        onBreakToken(token, range) {
          if (!token || !token.node || !range || token.node.nodeType !== 3) return;
          var part = range.startContainer, offset = range.startOffset;
          if (part.nodeType === 1) { part = part.childNodes[offset]; offset = 0; }
          if (!part || part.nodeType !== 3 || !part.data.trim()) return;
          var prev = part.previousSibling, parent = token.node.parentElement;
          if (!prev || !prev.dataset || !prev.dataset.ref || !parent ||
              !parent.dataset.ref || part.parentElement.dataset.ref !== parent.dataset.ref) return;
          var ref = prev.dataset.ref;
          if (token.node.previousSibling && token.node.previousSibling.dataset &&
              token.node.previousSibling.dataset.ref === ref) return;
          var anchor = Array.from(parent.children).find(function (el) { return el.dataset.ref === ref; });
          var original = anchor && anchor.nextSibling;
          if (!original || original.nodeType !== 3 || !original.data.endsWith(part.data)) return;
          token.node = original;
          token.offset = original.data.length - part.data.length + offset;
        }
        onOverflow(range, page) {
          if (!range) return;
          var heads = page.querySelectorAll(".print-section-head, .print-q-head, .print-field-label, [data-booklet-heading]");
          var keep = null;
          function hasContent(r) {
            return !!r.toString().trim() || !!r.cloneContents().querySelector(
              "img,svg,table,.print-writing-space,.print-answer-box,.print-answer-grid,.mark-number,.blank,hr"
            );
          }
          for (var i = heads.length - 1; i >= 0; --i) {
            var head = heads[i];
            if (!head.textContent.trim() || range.comparePoint(head, head.childNodes.length) >= 0) continue;
            var tail = doc.createRange();
            tail.setStartAfter(head);
            if (keep) tail.setEndBefore(keep);
            else tail.setEnd(range.startContainer, range.startOffset);
            if (hasContent(tail)) break;
            var parent = head.parentElement;
            keep = parent && parent.firstElementChild === head && parent.matches(".print-q, .print-field")
              ? parent : head;
          }
          if (keep) {
            var before = doc.createRange();
            before.selectNodeContents(page);
            before.setEndBefore(keep);
            if (hasContent(before)) range.setStartBefore(keep);
          }
        }
      });
      var answerStart = source.querySelector(".print-exam-a, .print-part-a");
      if (answerStart) answerStart.setAttribute("data-booklet-answer-start", "true");
      var previewer = new frame.contentWindow.PagedModule.Previewer();
      await previewer.preview(source.outerHTML, [{"booklet.css": css}], doc.getElementById("booklet-pages"));
      await doc.fonts.ready;
      if (window.Markup && window.Markup.fitMarkerLabels) window.Markup.fitMarkerLabels(doc);
      // Split answer groups can clip the 5x transformed pseudo-frame. Draw
      // only their final markers in actual-size foreground SVG at 0.9pt.
      // SVG remains printable with Background graphics turned off.
      doc.querySelectorAll(".print-answer-group:is([data-split-to],[data-split-from]) :is(.mark-number:not(.mark-number-bracket),.question-badge-mark)").forEach(function (mark) {
        var bounds = mark.getBoundingClientRect(), stroke = 1.2;
        if (bounds.width <= stroke || bounds.height <= stroke) return;
        var ns = "http://www.w3.org/2000/svg";
        var svg = doc.createElementNS(ns, "svg"), rect = doc.createElementNS(ns, "rect");
        svg.setAttribute("class", "booklet-mark-frame");
        svg.setAttribute("viewBox", "0 0 " + bounds.width + " " + bounds.height);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");
        rect.setAttribute("x", stroke / 2); rect.setAttribute("y", stroke / 2);
        rect.setAttribute("width", bounds.width - stroke); rect.setAttribute("height", bounds.height - stroke);
        rect.setAttribute("fill", "none"); rect.setAttribute("stroke", "currentColor");
        rect.setAttribute("stroke-width", stroke); rect.setAttribute("vector-effect", "non-scaling-stroke");
        svg.appendChild(rect); mark.appendChild(svg);
        mark.setAttribute("data-booklet-split-frame", "true");
      });
      var pages = Array.from(doc.querySelectorAll(".pagedjs_page"));
      // A forced left break at the very start is ignored by pagination engines.
      var answerIndex = pages.findIndex(function (page) { return !!page.querySelector("[data-booklet-answer-start]"); });
      if (opts.answerLeft && answerIndex >= 0 && answerIndex % 2 === 0) {
        var blank = pages[answerIndex].cloneNode(true);
        blank.removeAttribute("id");
        blank.classList.add("pagedjs_blank_page");
        Array.from(blank.querySelectorAll(".pagedjs_page_content, .pagedjs_margin-content, .pagedjs_footnote_inner_content")).forEach(function (node) { node.innerHTML = ""; });
        pages[answerIndex].before(blank);
        pages = Array.from(doc.querySelectorAll(".pagedjs_page"));
      }
      var hasCover = !!source.querySelector(".print-cover");
      resolvePageReferences(pages, hasCover, opts.pageNumbers);
      pages.forEach(function (page, index) {
        if (!opts.pageNumbers || (hasCover && index === 0) || page.classList.contains("pagedjs_blank_page")) return;
        var folio = doc.createElement("div");
        folio.className = "booklet-folio";
        var number = String(index + 1 - (hasCover ? 1 : 0));
        if (opts.pageNumberStyle === "hyphen") number = "- " + number + " -";
        else if (opts.pageNumberStyle === "wide-hyphen") number = "－ " + number + " －";
        else if (opts.pageNumberStyle === "total") number += " / " + (pages.length - (hasCover ? 1 : 0));
        folio.textContent = number;
        page.appendChild(folio);
      });
      var outputStyle = doc.createElement("style");
      outputStyle.textContent = "@page{size:A4;margin:0;}html,body{margin:0;padding:0;}" +
        ".pagedjs_page{margin:0!important;box-shadow:none!important;position:relative;break-after:page;}" +
        ".pagedjs_page:last-child{break-after:auto;}" +
        ".booklet-folio{position:absolute;bottom:6mm;left:0;right:0;text-align:center;font:10pt Arial,sans-serif;color:#000;}";
      doc.head.appendChild(outputStyle);
      return frame;
    } catch (error) { frame.remove(); throw error; }
  }
  window.PrintBooklet = {prepare: prepare, resolvePageReferences: resolvePageReferences};
})();
