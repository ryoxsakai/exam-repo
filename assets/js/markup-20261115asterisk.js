/* =====================================================================
   markup.js — 入試問題記法 → HTML
   既存 parser.tsx と同じ記法を踏襲:
     {{問N}}        … 大問見出しバッジ
     [[N]] [[A]]    … 空所バッジ
     [[-- --]] [[--A--]] … 3倍幅の空欄（ダッシュで囲む。中身はラベル表示・空白保持）
     [[=A=]]       … 単独行なら本文幅いっぱいの段落空所。行中は通常幅の参照
     ##語::訳##     … 脚注（語注）。語中の ^ は注のみ直前文字を小文字化（M^isdiagnosis → 本文Misdiagnosis/注misdiagnosis）
     ==語==         … 二重下線
     ::語:: :色     … ハイライト（色: yellow/blue/red/purple/pink/green/aqua）。旧 ==語==:色 も互換表示
     __語__         … 下線
     ~~語~~         … 波線（直前の (1) / ((1)) は下付き）
     **語**         … 太字
     ^^x^^          … 上付き
     ((A)) 本文      … 選択肢（行頭）
     !!!!出典!!!!    … 出典表記（右寄せ・グレー・小）
     ||||斜字||||    … 斜字（イタリック）
     ----           … 区切り線
     [1] [2]（行頭） … 段落先頭に置く段落番号バッジ（全セクションで有効。字下げは opts.paraNum=true のみ）
   ===================================================================== */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Scan whichever literal construct starts first. A free note is atomic, so
  // unmatched code/HTML inside its body cannot hide its closing delimiter.
  var FREE_NOTE = /^[ \t]*:::注釈[ \t]*\r?\n[\s\S]*?^[ \t]*:::[ \t]*(?=\r?$)/gm;
  var LITERAL_SOURCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))|<!--(?:[\s\S]*?-->|[\s\S]*$)|<(?:code|pre)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/(?:code|pre)>|<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\2(?!`)|\\--/gmi;
  function literalPattern(withNotes) {
    return new RegExp((withNotes ? FREE_NOTE.source + "|" : "") + LITERAL_SOURCE.source, "gmi");
  }
  function isFreeNote(source) { return /^[ \t]*:::注釈[ \t]*\r?\n/.test(source); }
  function maskedNotation(source) {
    // Preserve source offsets and line endings without making an adjacent label
    // or note call standalone when its literal prefix/suffix is hidden.
    return source.replace(literalPattern(true), function (literal) { return literal.replace(/[^\r\n]/g, "\uFFFC"); });
  }
  // Compile only complete, allow-listed tags. Never rewrite stored question data.
  // The editor, reader, print pipeline and Worker share this grammar.
  var tagRules = {
    label: "value", ref: "type mode", underlined: "label style label-shape label-font", gothic: "", bold: "", italic: "", superscript: "", subscript: "",
    highlight: "color", question: "level style badge", choice: "label", circled: "label", paragraph: "type label indent mode inline",
    blank: "size mode label label-position label-shape underline", mark: "label mode", "insert-slot": "label mode circled", note: "id headword meaning", notes: "ref", source: "",
    "no-indent": "", "plain-line": "", "aligned-choices": "", break: "", divider: "", image: "src alt size align caption width id", "page-ref": "target format fallback",
    "answer-grid": "type labels count columns rows style position",
    "answer-lines": "rows count", "answer-box": "min max type align width", boxed: "layout columns", heading: "align marker", dialogue: "", chat: "", message: "speaker time side", continue: "", annotation: "",
    "order-slots": "mode size columns label-shape",
    "word-bank": "columns boxed separator layout frame", pronunciation: "", syllable: "label", ipa: "delimiters",
    table: "borders width widths choice-columns padding", columns: "count widths", column: ""
  };
  // Only compact banks infer a delimiter. One complete line per entry remains
  // literal in existing blocks, including spaces and punctuation inside phrases.
  function expandCompactBank(body) {
    var text = body.trim();
    var splitOn = /[,，]/.test(text) ? /[,，]/ :
      /[/／]/.test(text) ? /[/／]/ :
      text.includes("　") ? /　+/ : /[ \t]+/;
    var words = text.split(splitOn).map(function (s) { return s.trim(); }).filter(Boolean);
    return words.length ? "\n" + words.join("\n") + "\n" : "";
  }

  function validIpa(body) {
    // Some IPA letterforms (such as θ) are classified as Greek by Unicode.
    return body === body.trim() && /[\p{Script=Latin}βθχφ]/u.test(body) &&
      /^[\p{Script=Latin}βθχφ\p{M}\u0250-\u02FF .‿\-]+$/u.test(body);
  }

  // This is display typography only; the stored IPA keeps standard stress marks.
  var IPA_VOWEL = /^[iyɨʉɯuɪʏʊeøɘɵɤoəɛœɜɞʌɔæɐaɶɑɒɚɝɩɷᵻᵿɿʅ]/u;
  function ipaDisplayStress(body) {
    return body.replace(/([ˈˌ]+)([^ˈˌ.\s‿-]*)/gu, function (original, stress, syllable) {
      if (stress.length !== 1) return original;
      var letters = /(\P{M})(\p{M}*)/gu, letter;
      while ((letter = letters.exec(syllable))) {
        var normalized = letter[0].normalize("NFD");
        if (!IPA_VOWEL.test(normalized)) {
          // A syllabic consonant may already be the nucleus of this syllable.
          if (/[\u030D\u0329]/u.test(normalized)) return original;
          continue;
        }
        if (/[\u0311\u032F]/u.test(normalized)) continue; // Non-syllabic vowel/glide.
        if (/[\u0300\u0301]/u.test(normalized)) return original; // Don't stack stress.
        var accent = stress === "ˈ" ? "\u0301" : "\u0300";
        var accented = letter[0].replace(/(?=[\u035C\u0361]|$)/u, accent);
        return syllable.slice(0, letter.index) + accented + syllable.slice(letters.lastIndex);
      }
      return original;
    });
  }

  function ipaHtml(body, delimiters) {
    var brackets = delimiters === "brackets";
    return '<span class="exam-ipa-token">' + (brackets ? "[" : "/") +
      '<span class="exam-ipa">' + esc(ipaDisplayStress(body)) + '</span>' + (brackets ? "]" : "/") + '</span>';
  }

  function pronunciationParts(body) {
    var syllables = [], rest = body.trim(), match;
    while (rest && (match = /^\[syllable label="([1-9]|[1-4]\d|50)"\]([\p{L}\p{M}]+)\[\/syllable\]/u.exec(rest))) {
      syllables.push({ label: match[1], text: match[2] });
      rest = rest.slice(match[0].length).trimStart();
    }
    return !rest && syllables.length ? syllables : null;
  }

  // Layout tags are standalone and only accept complete blocks.
  function layoutColumns(body, count) {
    var columns = [], current = null, valid = body.split(/\r?\n/).every(function (line) {
      var marker = line.trim();
      if (marker === "[column]" && current === null) { current = []; return true; }
      if (marker === "[/column]" && current && current.some(function (row) { return row.trim(); })) {
        columns.push(current.join("\n").trim()); current = null; return true;
      }
      if (/^\[\/?columns?\b/.test(marker) || /^\{\{[^0-9A-Za-z{}\n]+\}\}$/.test(marker)) return false;
      if (current) { current.push(line); return true; }
      return marker === "";
    });
    return valid && current === null && columns.length === count ? columns : null;
  }

  function choiceRowHtml(match, footnotes) {
    return '<div class="answer-choice">' + choiceLabelHtml(match[1], "answer-choice-label") +
      '<span class="answer-choice-text">' +
      (match[2] ? inline(match[2], footnotes) : "") + "</span></div>";
  }

  function layoutTableLines(body, borders) {
    var rows = body.trim().split(/\r?\n/);
    if (rows.length < 2 || !isTableSep(rows[1]) || !rows.every(hasTableSeparator)) return null;
    var count = splitRow(rows[0]).length;
    // A legacy choice list can have each leading pipe on its own line.
    // Read it as the row prefix only for a complete numbered sequence.
    // Leave the stored body, actual empty cells and ruled tables alone.
    if (borders === "none" && rows.length >= 6 && rows.length % 2 === 0 &&
        splitRow(rows[0])[0] === "" && rows.slice(2).every(function (row, i) {
          if (i % 2 === 0) return row.trim() === "|";
          return splitRow(row)[0] === "((" + ((i + 1) / 2) + "))" &&
                 row.trim().charAt(0) !== "|";
        })) {
      rows = rows.slice(0, 2).concat(rows.slice(3).filter(function (_, i) { return i % 2 === 0; }));
    }
    return count > 1 && rows.every(function (row) { return splitRow(row).length === count; }) ? rows : null;
  }

  var gridSequences = [
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz",
    "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン",
    "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん",
    "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿"
  ];
  function answerGridSpec(a) {
    if (!/^(symbol|word|phrase|sentence)$/.test(a.type) ||
        ("labels" in a) === ("count" in a) ||
        ("count" in a && !/^([1-9]\d?|100)$/.test(a.count)) ||
        ("columns" in a && !/^([1-9]|10)$/.test(a.columns)) ||
        ("rows" in a && !/^([1-9]|10)$/.test(a.rows)) ||
        ("position" in a && !/^(top|left)$/.test(a.position)) ||
        ("style" in a && !/^(line|box)$/.test(a.style))) return null;
    var labels = [];
    if (a.count) labels = Array(+a.count).fill("");
    else {
      for (var part of a.labels.split(/[,，]/)) {
        var ends = part.split(/[-－]/).map(function (v) { return v.trim(); });
        var first = ends[0], last = ends[1];
        if (ends.length > 2 || !first || last === "") return null;
        if (!last) {
          if (!/^[\p{L}\p{N}]{1,4}$/u.test(first)) return null;
          labels.push(first);
        } else if (/^\d{1,4}$/.test(first) && /^\d{1,4}$/.test(last)) {
          if (+first > +last || +last - +first >= 100) return null;
          for (var n = +first; n <= +last; n++) labels.push(String(n).padStart(/^0/.test(first) ? first.length : 1, "0"));
        } else {
          if (first.length !== 1 || last.length !== 1) return null;
          var seq = gridSequences.find(function (s) { return s.includes(first) && s.indexOf(last) >= s.indexOf(first); });
          if (!seq) return null;
          labels.push(...seq.slice(seq.indexOf(first), seq.indexOf(last) + 1));
        }
        if (labels.length > 100) return null;
      }
    }
    var columns = { symbol: 10, word: 3, phrase: 2, sentence: 1 };
    return { type: a.type, labels: labels, columns: Math.min(labels.length, +a.columns || columns[a.type]),
      rows: +a.rows || 1, style: a.style || "box", position: a.position || (a.type === "symbol" ? "top" : "left") };
  }

  function answerGridHtml(grid, mode) {
    var h = '<div class="print-answer-grid" data-print-answer-grid="' + mode + '" data-type="' + grid.type +
      '" data-position="' + grid.position + '" data-style="' + grid.style + '" style="--grid-columns:' + grid.columns + '">';
    grid.labels.forEach(function (label, i) {
      if (i % grid.columns === 0) h += '<div class="answer-grid-row">';
      var edges = [];
      if (grid.style === "box") {
        if (i < grid.columns) edges.push("top");
        if (i + grid.columns >= grid.labels.length) edges.push("bottom");
      }
      h += '<div class="answer-grid-cell"' + (edges.length ? ' data-grid-edge="' + edges.join(" ") + '"' : '') + '>';
      if (label) h += '<span class="answer-grid-label">' + esc(label) + '</span>';
      h += '<div class="answer-grid-space">' + '<div class="answer-grid-rule"></div>'.repeat(grid.rows) + '</div></div>';
      if ((i + 1) % grid.columns === 0 || i + 1 === grid.labels.length) h += '</div>';
    });
    return h + '</div>';
  }

  // Display-only slot run. Numbered blanks use the same [[N]] representation
  // that the print renumbering pass already follows; marks remain independent.
  var ORDER_MODES = { boxed: "b", underline: "u", bracket: "s", parenthesis: "p", angle: "a" };
  var ORDER_BODY_SLOT = /\\([\[\]])|(?<!\[)\[(?:(#[0-9]{1,3}(?::bracket)?)|([\p{L}\p{N}＊*]{1,3})?(?::(boxed|underline|bracket|parenthesis|angle))?|([0-9]{0,3})=([A-Za-z]+(?:[-’' ][A-Za-z]+)*))\](?!\])/gu;
  function compileOrderSlots(a, body, plain) {
    var mode = a.mode === undefined ? "boxed" : a.mode, columns = a.columns || "";
    if (!Object.prototype.hasOwnProperty.call(ORDER_MODES, mode) ||
        (a.columns !== undefined && !/^[2-8]$/.test(a.columns)) ||
        (a.size !== undefined && !/^(normal|wide|extra-wide|mark)$/.test(a.size)) ||
        (a.size === "mark" && (ORDER_MODES[mode] !== "b" || columns)) ||
        (a["label-shape"] !== undefined && a["label-shape"] !== "circle") ||
        /[\uE176-\uE17C\r\n]/.test(body)) return null;
    var scan = maskedNotation(body), count = 0, last = 0, rendered = "", m;
    var tokens = new RegExp(ORDER_BODY_SLOT.source, "gu");
    while ((m = tokens.exec(scan))) {
      var gap = body.slice(last, m.index);
      if (columns && (gap.trim() || m[1])) return null;
      if (m[6] && m[6].length > 24) return null;
      if (a["label-shape"] === "circle" && !m[1] && !m[2] && (m[3] || m[5]) && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(m[3] || m[5])) return null;
      rendered += gap;
      last = tokens.lastIndex;
      if (m[1]) {
        rendered += m[1] === "[" ? "\uE178" : "\uE179";
      } else {
        count++;
        var value = m[2] ? (m[2].endsWith(":bracket") ? "\uE180" + m[2].slice(1, -8) : "\uE170" + m[2].slice(1)) : (m[3] || m[5] || "　");
        var override = m[4] ? "\uE17B" + ORDER_MODES[m[4]] + "\uE17C" : "";
        // Grid ordinals identify positions, not renumberable answer blanks.
        rendered += plain ? (m[6] ? " " + m[6] + " " : " ") :
          override + "[[" + (columns && !m[2] ? "~" : "") + value + (m[6] ? "=" + m[6] : "") + "]]";
      }
    }
    var tail = body.slice(last);
    if (!count || (columns && tail.trim())) return null;
    rendered += tail;
    return plain ? rendered : "\uE176" + ORDER_MODES[mode] + (a.size === "extra-wide" ? "x" : a.size === "wide" ? "w" : a.size === "mark" ? "m" : "n") + columns + (a["label-shape"] === "circle" ? "c" : "") + "\uE17A" + rendered + "\uE177";
  }

  function dialogueTurns(body) {
    var lines = body.trim().split(/\r?\n/);
    var turns = [], gap = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) { gap++; continue; }
      var continuation = line.match(/^\[continue\s*\/\][ \t\u3000]+(\S.*)$/u);
      if (continuation) {
        if (!turns.length || /\[continue\s*\/\]/.test(continuation[1])) return null;
        turns.push({ section: "", name: "", colon: "", speech: continuation[1], gap: gap, continuation: true });
        gap = 0;
        continue;
      }
      if (/\[continue\s*\/\]/.test(line)) return null;
      var section = line.match(SEC_PARAGRAPH_PREFIX) ||
        line.match(/^\[paragraph type="sec" label="([1-9]\d{0,2})" indent="(?:true|false)"\][ \t\u3000]+(?=\S)/);
      if (section) line = line.slice(section[0].length);
      line = line.replace(/^@@[ \t　]*/, "");
      if (/^\d{1,2}[:：]\d{2}(?!\d)|^\*\*/u.test(line)) return null;
      var turn = line.match(/^([^@:：\[\]<>]{1,80}?)[ \t　]*([:：])[ \t　]*(\S.*)$/u);
      if (!turn || !turn[1].trim()) return null;
      turns.push({ section: section ? section[1] : "", name: turn[1], colon: turn[2], speech: turn[3], gap: gap });
      gap = 0;
    }
    return turns.length ? turns : null;
  }

  // A chat is a sequence of explicitly sided messages, independent of
  // conversational [dialogue] turn layout. Metadata remains text, never HTML.
  function chatAttribute(value, max) {
    return typeof value === "string" && value.length <= max &&
      value === value.trim() && /^[^\[\]<>\x00-\x1f\uE000-\uE001"]+$/u.test(value);
  }
  function chatAttributeEscape(value) {
    return value.replace(/&/g, "&amp;");
  }
  function chatMessages(body) {
    var source = body.trim(), messages = [];
    var pattern = /^\[message speaker="([^"\r\n]+)"(?: time="([^"\r\n]+)")? side="(left|right)"\]([\s\S]*?)\[\/message\](?=\s*$|\r?\n)/;
    while (source) {
      var m = pattern.exec(source);
      if (!m || !m[4].trim() || /\[\/?(?:chat|message|dialogue|boxed|word-bank|table|column|columns|annotation)\b|^\s*\{\{[^{}]+\}\}\s*$/m.test(m[4])) return null;
      var speaker = m[1].replace(/&amp;/g, "&");
      var time = m[2] && m[2].replace(/&amp;/g, "&");
      if (!chatAttribute(speaker, 80) || (time !== undefined && !chatAttribute(time, 80))) return null;
      messages.push({speaker: speaker, time: time, side: m[3], speech: m[4].trim()});
      source = source.slice(m[0].length).trim();
    }
    return messages.length ? messages : null;
  }

  function boxedChoiceOption(line, labels) {
    var option = line.trim().match(/^\(\(([^()（）]+)\)\)[ \t\u3000]+(.+)$/);
    if (!option || /[（(]{2}[^()（）]+[）)]{2}/.test(option[2]) || labels.indexOf(option[1]) >= 0) return null;
    labels.push(option[1]);
    return option;
  }

  function compileTag(name, a, body, single, parent, plain, rendering) {
    var id = /^[A-Za-z0-9_-]{1,64}$/;
    var alone = /^(notes|no-indent|plain-line|aligned-choices|break|divider|image|answer-grid|answer-lines|answer-box|mark|insert-slot|label|page-ref|continue)$/.test(name) ||
      (/^(paragraph|choice|circled)$/.test(name) && "label" in a) ||
      (name === "paragraph" && (single || "indent" in a));
    if (name !== "blank" && single !== alone) return null;
    if (!single && !body && name !== "blank") return null;
    if (!/^(boxed|dialogue|chat|message|word-bank|pronunciation|table|columns|column)$/.test(name) && /[\r\n]/.test(body)) return null;
    if (name === "boxed" && (!body.trim() || /^\s*\{\{[^0-9A-Za-z{}\n]+\}\}\s*$/m.test(body))) return null;
    var pair = function (s) { return s + body + s; };
    switch (name) {
      case "bold": return pair("**");
      case "gothic": return !body.trim() || /\[\/?gothic(?:[ \t]|\])/.test(body) ? null : plain ? body : "[gothic]" + body + "[/gothic]";
      case "label": {
        if (!/^(?:[A-Za-zＡ-Ｚａ-ｚ]{1,4}|[0-9０-９]{1,3})$/u.test(a.value || "")) return null;
        var labelValue = a.value.normalize("NFKC");
        return plain ? labelValue : '[label value="' + labelValue + '"/]';
      }
      case "ref":
        if (a.type === "blank") {
          if (!/^(parenthesis|bracket|boxed)$/.test(a.mode || "") || !/^[\p{L}\p{N}]{1,3}$/u.test(body)) return null;
          return plain ? (a.mode === "parenthesis" ? "(" + body + ")" : a.mode === "bracket" ? "[" + body + "]" : body) : '[ref type="blank" mode="' + a.mode + '"]' + body + '[/ref]';
        }
        if ("type" in a || "mode" in a) {
          if (a.type !== "paragraph" || !/^(boxed|bracket|pcolon|colon|sec)$/.test(a.mode || "")) return null;
          if (!(a.mode === "pcolon" || a.mode === "sec" ? /^[1-9]\d{0,2}$/ : /^(?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ])$/).test(body)) return null;
          if (plain) return a.mode === "bracket" ? "[" + body + "]" :
            a.mode === "pcolon" ? "P" + body + ":" : a.mode === "colon" ? body + ":" : a.mode === "sec" ? "sec " + body : body;
          return '[ref type="paragraph" mode="' + a.mode + '"]' + body + '[/ref]';
        }
        if (body !== body.trim() || !/^[\p{L}\p{N}\p{M}［］\[\]（）() .・:：　]{1,24}$/u.test(body) ||
            !/[\p{L}\p{N}]/u.test(body)) return null;
        return plain ? body : "[ref]" + body + "[/ref]";
      case "italic": return pair("||||");
      case "superscript": return pair("^^");
      case "subscript": return plain ? body : "[subscript]" + body + "[/subscript]";
      case "source": return pair("!!!!");
      case "insert-slot":
        if (!/^[A-Za-z0-9Ⅰ-ⅿ]$/.test(a.label || "") &&
            !(/^(?:bracket|parenthesis)$/.test(a.mode || "") && /^[ぁ-ゖァ-ヺ]$/.test(a.label || ""))) return null;
        if ("mode" in a && !/^(parenthesis|bracket|angle)$/.test(a.mode)) return null;
        if ("circled" in a && (a.mode !== "parenthesis" || a.circled !== "true" || !/^[1-9]$/.test(a.label))) return null;
        return plain ? " " : '[insert-slot label="' + a.label + '"' +
          (a.mode ? ' mode="' + a.mode + '"' : '') + (a.circled ? ' circled="true"' : '') + '/]';
      case "underlined":
        if (a.style && !/^(single|double|wavy)$/.test(a.style)) return null;
        if (a.label && !/^[^\[\]<>"]{1,32}$/.test(a.label)) return null;
        var label = a.label || "";
        if ("label-shape" in a) {
          if (a["label-shape"] !== "circle" || !label) return null;
          var circleInput = label.replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (ch) {
            return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
          });
          // Do not interpret a multi-character word as a single kana label.
          label = /^[0-9]{1,2}$/.test(circleInput) || circleInput.length === 1 ?
            (circleInput === "0" ? "⓪" : circledChoiceLabel(circleInput)) : "";
          if (!label) return null;
        }
        if ("label-font" in a && (a["label-font"] !== "gothic" || !label.trim())) return null;
        if (!plain && !rendering) {
          // Lead sections can be normalized before saving; keep author-facing tags there.
          return "[underlined" + Object.keys(a).map(function (key) { return " " + key + '="' + a[key] + '"'; }).join("") + "]" + body + "[/underlined]";
        }
        if (label && a["label-font"] === "gothic" && !plain) {
          label = "[underlined-gothic-label]" + label + "[/underlined-gothic-label]";
        } else if (label && (!plain || !isImplicitUnderlinedLabel(label))) {
          // Preserve explicit arbitrary labels without relying on prose heuristics.
          label = plain ? (/^[（(][^()（）]+[）)]$/.test(label) ? label : "") :
            "[underlined-label]" + label + "[/underlined-label]";
        }
        // An explicit unlabeled underline cannot borrow a label from the preceding text.
        return (label || (!plain ? "\uE17D" : "")) + pair(a.style === "double" ? "==" : a.style === "wavy" ? "~~" : "__");
      case "highlight":
        if (a.color && !/^(yellow|blue|red|purple|pink|green|aqua)$/.test(a.color)) return null;
        return pair("::") + (a.color ? ":" + a.color : "");
      case "question":
        if (!/^[123]$/.test(a.level || "1") || /[{}]/.test(body)) return null;
        if ("badge" in a && (!/^(outline|plain|mark)$/.test(a.badge) || "style" in a)) return null;
        if ("style" in a) {
          if (a.level !== "2" || a.style !== "inverse" || !/^[0-9]{1,2}$/.test(body)) return null;
          return plain ? "{{{" + body + "}}}" : "[question-inverse]" + body + "[/question-inverse]";
        }
        var n = Number(a.level || 1) + 1;
        var heading = "{".repeat(n) + body + "}".repeat(n);
        if (a.badge === "mark") {
          if (a.level !== "2" || !/^[0-9０-９]{1,3}$/.test(body)) return null;
          return plain ? heading : "[question-mark]" + heading + "[/question-mark]";
        }
        if (a.badge !== "outline") return heading;
        if (!/^[^\[\]<>{}\r\n]{1,24}$/.test(body) || body.trim() !== body) return null;
        return plain ? heading : "[question-outline]" + heading + "[/question-outline]";
      case "choice": case "circled":
        if (single) {
          if (!a.label || !/^[^\r\n()[\]（）<>"&]{1,24}$/u.test(a.label) || a.label.trim() !== a.label) return null;
          body = a.label;
        }
        if (/[()（）\[\]]/.test(body)) return null;
        return name === "choice" || parent === "blank" || plain ? "((" + body + "))" : "[circled]" + body + "[/circled]";
      case "paragraph":
        if ("inline" in a) {
          return single && a.inline === "true" && a.mode === "bracket" && !("type" in a) &&
            !("indent" in a) && /^(?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ])$/.test(a.label || "")
            ? (plain ? "[" + a.label + "]" : '[paragraph label="' + a.label + '" mode="bracket" inline="true"/]') : null;
        }
        if ("mode" in a && (!/^(boxed|bracket|pcolon|colon)$/.test(a.mode) || !single || !("label" in a) || "type" in a)) return null;
        var paragraphMode = a.mode === "bracket" || a.mode === "pcolon" || a.mode === "colon" ? ' mode="' + a.mode + '"' : "";
        if ("indent" in a && !/^(true|false)$/.test(a.indent)) return null;
        var indentAttr = "indent" in a ? ' indent="' + a.indent + '"' : "";
        if ("label" in a) {
          if ("type" in a) {
            return a.type === "sec" && /^[1-9]\d{0,2}$/.test(a.label)
              ? (plain ? "sec " + a.label : (indentAttr
                ? '[paragraph type="sec" label="' + a.label + '"' + indentAttr + ']'
                : "[paragraph type=“sec”]" + a.label + "[/paragraph]")) : null;
          }
          return (a.mode === "pcolon" ? /^[1-9]\d{0,2}$/ : /^(?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ])$/).test(a.label)
            ? (plain ? " " : '[paragraph label="' + a.label + '"' + paragraphMode + indentAttr + ']') : null;
        }
        if (single) return !a.type && !body ? (plain ? " " : '[paragraph' + (indentAttr || ' indent="false"') + ']') : null;
        if (a.type) {
          return a.type === "sec" && /^[1-9]\d{0,2}$/.test(body)
            ? (plain ? "sec " + body : "[paragraph type=“sec”]" + body + "[/paragraph]") : null;
        }
        return /^[^\[\]]{1,2}$/.test(body) ? "[" + body + "]" : null;
      case "mark":
        if (!/^[0-9０-９]{1,3}$/.test(a.label || "") ||
            (a.mode !== undefined && !/^(boxed|parenthesis|parentheses|bracket)$/.test(a.mode))) return null;
        var markBadge = "[[" + (a.mode === "bracket" ? "\uE180" : "\uE170") + a.label + "]]";
        // A parenthesized mark is still a mark, not a numbered blank. Reuse
        // the existing indivisible parentheses wrapper for legacy references.
        return plain ? " " : /^(parenthesis|parentheses)$/.test(a.mode || "") ? "(" + markBadge + ")" : markBadge;
      case "blank":
        if ("label" in a) {
          if (!single || !/^[\p{L}\p{N}()（）.．\-－]{1,24}$/u.test(a.label) || /^[=-]|-$/.test(a.label)) return null;
          body = a.label;
        }
        var mode = a.mode === "parentheses" ? "parenthesis" : a.mode || "boxed";
        if (!/^(boxed|bracket|parenthesis|underline|answer|commentary)$/.test(mode)) return null;
        if (/[[\]]/.test(body) || (a.size && !/^(full|wide|normal)$/.test(a.size))) return null;
        if ("underline" in a && (a.underline !== "true" || mode !== "bracket" || a.size === "full")) return null;
        if (mode === "answer" && (!body.trim() || (a.size && a.size !== "normal"))) return null;
        if (mode === "commentary" && (!/^[\p{L}\p{N}]{1,3}$/u.test(body) || (a.size && a.size !== "normal"))) return null;
        // A subscript before a numbered underline is independent of its writing line.
        var prefixedUnderline = a["label-position"] === "before-subscript";
        var prefixShape = a["label-shape"] || "";
        if ("label-shape" in a) {
          if (prefixedUnderline) {
            if (!/^(parenthesis|boxed)$/.test(prefixShape)) return null;
          } else if (prefixShape === "circle") {
            // Shape the label independently of the surrounding blank. Only a
            // supported single circled label is allowed; never infer a mark.
            var circleInput = body.replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (ch) {
              return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
            });
            body = /^[0-9]{1,2}$/.test(circleInput) || circleInput.length === 1
              ? (circleInput === "0" ? "⓪" : circledChoiceLabel(circleInput)) : "";
            if (!body) return null;
          } else if (prefixShape === "parenthesis" && mode === "boxed") {
            // e.g. an insertion box whose label itself is (B).
            var parenInput = body.normalize("NFKC");
            if (!/^[\p{L}\p{N}]{1,3}$/u.test(parenInput)) return null;
            body = "(" + singleLabelFullwidth(parenInput) + ")";
          } else return null;
        }
        if ("label-position" in a) {
          if (!prefixedUnderline || mode !== "underline" || a.size === "full") return null;
          var prefixValue = body.normalize("NFKC"), literalParen = /^\(([\p{L}\p{N}]{1,3})\)$/u.exec(prefixValue);
          if (literalParen) {
            if (prefixShape && prefixShape !== "parenthesis") return null;
            prefixShape = "parenthesis"; prefixValue = literalParen[1];
          }
          if (!/^[\p{L}\p{N}]{1,3}$/u.test(prefixValue)) return null;
          body = prefixShape === "parenthesis" ? "(" + prefixValue + ")" : prefixValue;
        }
        var edge = a.size === "wide" ? "--" : a.size === "full" ? "=" : "";
        // Internal prefixes keep the existing wide/full and literal handling intact.
        var prefix = { boxed: "", bracket: "\uE171", parenthesis: "\uE172", underline: "\uE173", answer: "\uE174", commentary: "\uE175" }[mode];
        return "[[" + edge + (prefixedUnderline ? (prefixShape === "boxed" ? "\uE17F" : "\uE17E") : a.underline ? "\uE189" : prefix) + (body || (edge ? " " : "　")) + edge + "]]";
      case "note":
        if (!a.meaning || /#/.test(a.meaning) || /[:#|^]/.test(body + (a.headword || "")) || (a.id && !id.test(a.id))) return null;
        return "##" + (a.id ? a.id + "@" : "") + body + (a.headword ? "|" + a.headword : "") + "::" + a.meaning + "##";
      case "notes":
        if (!a.ref || !a.ref.split(",").every(function (s) { return id.test(s.trim()); })) return null;
        return "##->" + a.ref + "##";
      case "no-indent": return "@@";
      case "aligned-choices": return plain ? "" : "[aligned-choices /]";
      case "plain-line": return plain ? "" : "[plain-line /]";
      case "break": return "<br>";
      case "divider": return "----";
      case "answer-grid": return parent ? null : answerGridSpec(a);
      case "answer-lines":
        if (!/^(?:[1-9]\d?|100)$/.test(a.rows) || ("count" in a && a.count !== "words")) return null;
        return "[answer-lines::" + a.rows + (a.count ? ":words" : "") + "]";
      case "answer-box":
        if (a.type === "word") {
          if ("min" in a || "max" in a ||
              ("align" in a && !/^(left|center|right)$/.test(a.align)) ||
              ("width" in a && !/^(?:[1-9]\d?|100)%$/.test(a.width))) return null;
          return plain ? "" : "[answer-box::word:" + (a.align || "right") + ":" + (a.width || "33%") + "]";
        }
        if ("type" in a || "align" in a || "width" in a) return null;
        var valid = function (v) { return /^[1-9]\d{0,2}$/.test(v) && +v <= 400; };
        if (!valid(a.max) || (a.min && (!valid(a.min) || +a.min > +a.max))) return null;
        return "[answer-box::" + (a.min ? a.min + "-" : "") + a.max + "]";
      case "page-ref":
        if (!single || !validPageTarget(a.target) || !a.format || !a.fallback ||
            a.format.length > 100 || a.fallback.length > 100 ||
            /[<>\[\]\u0000-\u001f\uD800-\uDFFF]/u.test(a.format + a.fallback) ||
            a.format.split("{n}").length !== 2) return null;
        return plain ? a.fallback : "[page-ref-data " +
          encodeURIComponent(JSON.stringify([a.target, a.format, a.fallback])) + "]";
      case "image":
        if ("id" in a && (!single || !validPageTarget(a.id))) return null;
        if (!a.src || /[\s()<>"]/.test(a.src) || /^(?!https?:)[a-z][\w+.-]*:/i.test(a.src) || /[\[\]]/.test(a.alt || "")) return null;
        if (a.size && !/^(large|medium|small|full)$/.test(a.size)) return null;
        if (a.align && !/^(left|right|center)$/.test(a.align)) return null;
        if (a.width && !/^(?:[1-9]\d?|100)%$/.test(a.width)) return null;
        var options = ["size", "align", "width", "caption", "id"].filter(function (k) { return a[k]; })
          .map(function (k) { return k + "=" + (k === "caption" ? JSON.stringify(a[k]) : a[k]); });
        return "![" + (a.alt || "") + "](" + a.src + ")" + (options.length ? "{" + options.join(" ") + "}" : "");
      case "order-slots": return compileOrderSlots(a, body, plain);
      case "word-bank": {
        if (!/[\r\n]/.test(body)) body = expandCompactBank(body);
        if ((parent && parent !== "column") || !body.trim() || /^\s*(?:\{\{|\[\/?(?:word-bank|boxed|annotation)\b|:::)/m.test(body)) return null;
        if (a.columns !== undefined && !/^[1-9]\d*$/.test(a.columns)) return null;
        if (a.boxed !== undefined && !/^(true|false)$/.test(a.boxed)) return null;
        if (a.separator !== undefined && !/^(slash|comma|dot|space)$/.test(a.separator)) return null;
        if (a.layout !== undefined && !/^(inline|grid)$/.test(a.layout)) return null;
        if (a.frame !== undefined && !/^(none|box|brackets|parentheses)$/.test(a.frame)) return null;
        var punctFrame = /^(brackets|parentheses)$/.test(a.frame || "");
        var inlineBank = a.layout === "inline" || punctFrame;
        if ((inlineBank && a.columns) || (punctFrame && a.layout === "grid") ||
            (a.frame !== undefined && a.boxed !== undefined)) return null;
        if (plain) return body;
        // Canonical order lets the line parser accept only validated attributes.
        return "[word-bank" + (a.columns ? ' columns="' + a.columns + '"' : "") +
          (a.boxed === "true" ? ' boxed="true"' : "") +
          (a.separator ? ' separator="' + a.separator + '"' : "") +
          (inlineBank ? ' layout="inline"' : "") +
          (a.frame ? ' frame="' + a.frame + '"' : "") + "]" + body + "[/word-bank]";
      }
      case "ipa":
        if ((a.delimiters !== undefined && !/^(slash|brackets)$/.test(a.delimiters)) || !validIpa(body)) return null;
        return plain ? body : "[ipa" + (a.delimiters === "brackets" ? ' delimiters="brackets"' : "") + "]" + body + "[/ipa]";
      case "syllable":
        return parent === "pronunciation" && /^(?:[1-9]|[1-4]\d|50)$/.test(a.label || "") &&
          /^[\p{L}\p{M}]+$/u.test(body) ? '[syllable label="' + a.label + '"]' + body + '[/syllable]' : null;
      case "pronunciation": {
        var syllables = pronunciationParts(body);
        if ((parent && parent !== "column") || !syllables) return null;
        // This is a second, split showing of the word, not separate vocabulary.
        return plain ? " " : "[pronunciation]" + syllables.map(function (s) {
          return '[syllable label="' + s.label + '"]' + s.text + '[/syllable]';
        }).join("") + "[/pronunciation]";
      }
      case "table": {
        var borders = a.borders === undefined ? "all" : a.borders;
        var width = a.width, widths = a.widths, cap = a["choice-columns"], padding = a.padding;
        if ((parent && parent !== "column") || !/^(all|rows|none)$/.test(borders) ||
            (width !== undefined && !/^(?:[1-9][0-9]?|100)%$/.test(width)) ||
            (widths !== undefined && !/^[1-9][0-9]?(?::[1-9][0-9]?){1,23}$/.test(widths)) ||
            (cap !== undefined && !/^[12]$/.test(cap)) || (padding !== undefined && padding !== "compact")) return null;
        var rows = layoutTableLines(body, borders);
        if (!rows || (widths && widths.split(":").length !== splitRow(rows[0]).length)) return null;
        return plain ? body : '[table borders="' + borders + '"' +
          (width ? ' width="' + width + '"' : "") + (widths ? ' widths="' + widths + '"' : "") +
          (cap ? ' choice-columns="' + cap + '"' : "") + (padding ? ' padding="compact"' : "") + "]" + body + "[/table]";
      }
      case "column":
        if (parent !== "columns" || !body.trim()) return null;
        // The parent validates the number and order of all column delimiters.
        return "[column]" + body + "[/column]";
      case "columns":
        var count = Number(a.count || 2), widths = a.widths;
        if (parent || (a.count !== undefined && !/^[23]$/.test(a.count)) ||
            (widths !== undefined && !new RegExp("^[1-4](?::[1-4]){" + (count - 1) + "}$").test(widths))) return null;
        var columns = layoutColumns(body, count);
        if (!columns) return null;
        return plain ? "\n" + columns.join("\n\n") + "\n" :
          '[columns count="' + count + '"' + (widths ? ' widths="' + widths + '"' : "") + "]" + body + "[/columns]";
      case "continue": return parent === "dialogue" ? "[continue /]" : null;
      case "dialogue":
        return (!parent || parent === "column") && dialogueTurns(body)
          ? (plain ? body.replace(/^([ \t　]*)@@[ \t　]*/gm, "$1").replace(/^[ \t　]*\[continue\s*\/\][ \t　]+/gm, "") : "[dialogue]" + body + "[/dialogue]") : null;
      case "message":
        if (parent !== "chat" || !chatAttribute(a.speaker, 80) ||
            (a.time !== undefined && !chatAttribute(a.time, 80)) ||
            !/^(left|right)$/.test(a.side || "") || !body.trim() ||
            /\[\/?(?:chat|message|dialogue|boxed|word-bank|table|column|columns|annotation)\b|^\s*\{\{[^{}]+\}\}\s*$/m.test(body)) return null;
        return '[message speaker="' + chatAttributeEscape(a.speaker) + '"' +
          (a.time !== undefined ? ' time="' + chatAttributeEscape(a.time) + '"' : "") +
          ' side="' + a.side + '"]' + body + '[/message]';
      case "chat":
        var messages = (!parent || parent === "column") && chatMessages(body);
        if (!messages) return null;
        return plain ? "\n" + messages.map(function (m) {
          return m.speaker + (m.time ? " [" + m.time + "]" : "") + ": " + m.speech;
        }).join("\n") + "\n" : "[chat]" + body + "[/chat]";
      case "heading":
        if (!body.trim() || (a.align !== undefined && a.align !== "center") ||
            (a.marker !== undefined && !/^(arrow|triangle)$/.test(a.marker)) ||
            (parent !== "boxed" && ("align" in a || "marker" in a))) return null;
        return plain ? body : "[heading" + (a.align ? ' align="center"' : "") +
          (a.marker ? ' marker="' + a.marker + '"' : "") + "]" + body + "[/heading]";
      case "boxed":
        if (a.layout !== undefined && a.layout !== "document") return null;
        if (a.columns !== undefined) {
          if (a.layout !== undefined || !/^[1-8]$/.test(a.columns)) return null;
          var boxedLabels = [], boxedRows = body.trim().split(/\r?\n/);
          if (boxedRows.length < 2 || !boxedRows.every(function (line) { return boxedChoiceOption(line, boxedLabels); })) return null;
        }
        return plain && (a.layout || a.columns) ? body : "[boxed" +
          (a.layout ? ' layout="document"' : "") + (a.columns ? ' columns="' + a.columns + '"' : "") + "]" + body + "[/boxed]";
      default: return null;
    }
  }

  function normalizeTags(input, warnings, plain, grids) {
    var source = String(input == null ? "" : input);
    if (!/\[\/?[a-z]{3}/.test(source)) return source;
    var scan = maskedNotation(source);
    var token = /\[(\/?)([a-z][a-z-]*)((?:[ \t]+(?:(?:[a-z]+|label-shape|label-font|label-position|choice-columns)="[^"\r\n]*"|type=“sec”|(?:label|size|mode|indent|label-shape|label-font|label-position|value)=“[^”\r\n]*”))*)[ \t]*(\/?)\]/g;
    var stack = [], out = "", last = 0, match;
    function warn(name, at) {
      if (warnings) warnings.push({ code: "invalid_tag", tag: name, offset: at });
    }
    while ((match = token.exec(scan))) {
      var name = match[2], start = match.index, end = token.lastIndex;
      if (!Object.prototype.hasOwnProperty.call(tagRules, name)) continue;
      var raw = source.slice(start, end);
      if (source[start - 1] === "[" && source[end] === "]") continue;
      if ((source[start - 1] === "!" && source[end] === "(") || source[end] === "(" && !match[1] && !match[4] && !match[3] && !source.includes("[/" + name + "]", end)) continue;
      if (name === "annotation" && raw === "[annotation]" && /^[ \t]*$/.test(scan.slice(scan.lastIndexOf("\n", start) + 1, start))) {
        var close = /^[ \t]*\[\/annotation\][ \t]*(?=\r?$)/gm;
        close.lastIndex = end;
        var found = close.exec(source);
        if (!found || !/^[ \t]*\r?\n/.test(source.slice(end))) { warn(name, start); continue; }
        out += source.slice(last, start) + ":::注釈" + source.slice(end, found.index) + ":::";
        last = token.lastIndex = close.lastIndex;
        continue;
      }
      var block = /^(word-bank|boxed|dialogue|chat|divider|notes|answer-grid|answer-lines|answer-box|table|columns|column)$/.test(name);
      var lineEnd = block ? scan.indexOf("\n", end) : -1;
      if (block) {
        var before = scan.slice(scan.lastIndexOf("\n", start) + 1, start);
        var after = scan.slice(end, lineEnd < 0 ? scan.length : lineEnd);
        var alone = /^[ \t]*$/.test(before) && /^[ \t\r]*$/.test(after);
        // The compact form still occupies a whole line. Never consume prose
        // beside a bank, or attach a partial line to the following block.
        var compact = name === "word-bank" && (match[1]
          ? /^[ \t]*\[word-bank(?:[ \t]|\])/.test(before) && /^[ \t\r]*$/.test(after)
          : /^[ \t]*$/.test(before) && /\[\/word-bank\][ \t\r]*$/.test(after));
        if (!alone && !compact) { warn(name, start); continue; }
      }
      var body = "", attrs = Object.create(null), bad = false, single = !!match[4];
      if (match[1]) {
        var top = stack[stack.length - 1];
        if (!top || top.name !== name || raw !== "[/" + name + "]") { warn(name, start); continue; }
        stack.pop();
        body = out.slice(top.pos) + source.slice(last, start);
        out = out.slice(0, top.pos);
        start = top.start; attrs = top.attrs; bad = top.bad;
      } else {
        var rest = raw.slice(name.length + 1, match[4] ? -2 : -1).trim();
        while (rest) {
          var attr = rest.match(/^([a-z]+|label-shape|label-font|label-position|choice-columns)="([^"\r\n]*)"(?=\s|$)/);
          if (!attr && name === "underlined") attr = rest.match(/^(label|label-shape|label-font)=“([^”\r\n]*)”(?=\s|$)/);
          if (!attr && (name === "blank" || name === "mark" || name === "order-slots" || name === "label")) attr = rest.match(/^([a-z]+|label-position|label-shape)=“([^”\r\n]*)”(?=\s|$)/);
          if (!attr && name === "paragraph") {
            var curvedType = rest.match(/^type=“sec”(?=\s|$)/);
            if (curvedType) attr = [curvedType[0], "type", "sec"];
            else {
              var curvedParagraphOption = rest.match(/^(indent|mode)=“([^”\r\n]*)”(?=\s|$)/);
              if (curvedParagraphOption) attr = curvedParagraphOption;
            }
          }
          if (!attr && /^(insert-slot|paragraph|choice|circled|syllable)$/.test(name)) {
            var curvedLabel = rest.match(/^label=“([^”\r\n]*)”(?=\s|$)/);
            if (curvedLabel) attr = [curvedLabel[0], "label", curvedLabel[1]];
          }
          if (!attr || !tagRules[name].split(" ").includes(attr[1]) || attr[1] in attrs) { bad = true; break; }
          attrs[attr[1]] = attr[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&");
          rest = rest.slice(attr[0].length).trim();
        }
        out += source.slice(last, start);
        last = end;
        if (name === "paragraph" && !("inline" in attrs) && (single || "label" in attrs || "indent" in attrs)) {
          // An explicit paragraph prefix is complete without a closing tag.
          single = true;
          if (!/^[ \t]*$/.test(scan.slice(scan.lastIndexOf("\n", start) + 1, start)) ||
              !/^[ \t\u3000]+[^ \t\u3000\r\n]/.test(source.slice(end))) bad = true;
        }
        if (!single) {
          stack.push({ name: name, attrs: attrs, start: start, pos: out.length, bad: bad });
          continue;
        }
      }
      var parent = stack.length && stack[stack.length - 1].name;
      if (parent === "blank" && name !== "circled") bad = true;
      if (name === "continue" && (!/^[ \t]*$/.test(scan.slice(scan.lastIndexOf("\n", start) + 1, start)) || !/^[ \t\u3000]+[^ \t\u3000\r\n]/.test(source.slice(end)))) bad = true;
      var value = bad || parent === name ? null : compileTag(name, attrs, body, single, parent, plain, !!grids);
      // Keep the original tag through repeated normalization. Render only validated standalone grids.
      if (name === "answer-grid" && value) {
        if (grids) grids.set(raw, value);
        value = plain ? " " : raw;
      }
      if (value == null) { warn(name, start); value = source.slice(start, end); }
      out += value;
      last = end;
    }
    if (stack.length) {
      stack.forEach(function (t) { warn(t.name, t.start); });
      return out.slice(0, stack[0].pos) + source.slice(stack[0].start);
    }
    return out + source.slice(last);
  }

  function withoutAnnotationText(source) {
    var ranges = [], pattern = literalPattern(true), match;
    while ((match = pattern.exec(source))) {
      if (isFreeNote(match[0])) ranges.push({ start: match.index, end: pattern.lastIndex });
    }
    var scan = maskedNotation(source);
    var call = /^[ \t]*##->[A-Za-z0-9_-]{1,64}(?:[ \t]*,[ \t]*[A-Za-z0-9_-]{1,64})*##[ \t]*(?=\r?$)/gm;
    while ((match = call.exec(scan))) ranges.push({ start: match.index, end: call.lastIndex });
    ranges.sort(function (a, b) { return b.start - a.start; }).forEach(function (range) {
      source = source.slice(0, range.start) + source.slice(range.start, range.end).replace(/[^\r\n]/g, " ") + source.slice(range.end);
    });
    return source;
  }

  // Braces encode hierarchy, not the numbering convention inside the label.
  // Match a complete balanced token before the legacy double-brace form.
  function questionTag(text) {
    var inverse = String(text).match(/^\[question-inverse\]([0-9]{1,2})\[\/question-inverse\]/);
    if (inverse) return { raw: inverse[0], label: inverse[1], level: 2, inverse: true };
    var markLook = String(text).match(/^\[question-mark\]\{\{\{([0-9０-９]{1,3})\}\}\}\[\/question-mark\]/);
    if (markLook) return { raw: markLook[0], label: markLook[1], level: 2, markLook: true };
    var outline = String(text).match(/^\[question-outline\](\{{2,4})([^{}\[\]<>\r\n]{1,24})(\}{2,4})\[\/question-outline\]/);
    if (outline && outline[1].length === outline[3].length) {
      return { raw: outline[0], label: outline[2], level: outline[1].length - 1, outline: true };
    }
    var match = String(text).match(/^(\{{2,4})([^{}\n]+)(\}{2,4})(?!})/);
    if (!match || match[1].length !== match[3].length) return null;
    return { raw: match[0], label: match[2], level: match[1].length - 1 };
  }
  function questionLevelClass(level) { return level > 1 ? " question-level-" + level : ""; }
  // Typographic rendering only. Unicode has dedicated forms for I through XII.
  var ROMAN_FORMS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
  function romanGlyph(value, explicitLabel) {
    var lowercase = /^[ivx]+$/.test(value);
    if (!lowercase && !(explicitLabel && /^[IVX]+$/.test(value))) return "";
    var index = ROMAN_FORMS.indexOf(value.toLowerCase());
    return index < 0 ? "" : String.fromCharCode((lowercase ? 0x2170 : 0x2160) + index);
  }
  function bracketedRoman(value, explicitLabel) {
    var match = /^([（(［\[])([ \t　]*)([A-Za-z]+|[Ⅰ-Ⅻⅰ-ⅻ])([ \t　]*)([）)］\]])$/.exec(value);
    if (!match || {"(":")", "（":"）", "[":"]", "［":"］"}[match[1]] !== match[5]) return null;
    var glyph = romanGlyph(match[3], explicitLabel) || (/^[Ⅰ-Ⅻⅰ-ⅻ]$/.test(match[3]) ? match[3] : "");
    return glyph ? [match[1] + match[2], glyph, match[4] + match[5]] : null;
  }

  // Display only: retain source labels and numbering identities. Decimal/grouped
  // numbers are ambiguous labels, so leave those complete sequences untouched.
  function questionLabel(label) {
    var source = String(label);
    var roman = bracketedRoman(source, true);
    if (roman) return roman.join("");
    var halfWidth = source.replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) - 0xFEE0);
    }).replace(/\u3000/g, " ");
    // Phrase headings should read as ordinary English, not widened markers.
    var englishWords = halfWidth.split(/[ \t]+/).filter(function (word) {
      return /[A-Za-z]/.test(word);
    });
    if (englishWords.length > 1) return halfWidth;
    return source.replace(/[A-Za-z]/g, function (letter) {
      return String.fromCharCode(letter.charCodeAt(0) + 0xFEE0);
    }).replace(/[0-9０-９]+(?:[.．,，][0-9０-９]+)+|[0-9０-９]+/g, function (run) {
      if (/[.．,，]/.test(run)) return run;
      var digits = run.replace(/[０-９]/g, function (digit) {
        return String.fromCharCode(digit.charCodeAt(0) - 0xFEE0);
      });
      return digits.length === 1 ? String.fromCharCode(digits.charCodeAt(0) + 0xFEE0) : digits;
    });
  }
  function questionBadge(tag) {
    if (tag.markLook) {
      return '<span class="question-badge question-level-2 question-badge-mark">' + blankLabelHtml(tag.label) + '</span>';
    }
    if (tag.inverse) {
      var label = esc(tag.label);
      if (/^[0-9]{2}$/.test(tag.label)) label = '<span class="question-badge-two-digits">' + label + '</span>';
      return '<span class="question-badge question-level-2 question-badge-inverse">' + label + '</span>';
    }
    if (tag.outline) {
      var compact = /^[A-Za-z0-9]{1}$|^[0-9]{2}$/.test(tag.label);
      var label = esc(compact ? tag.label : questionLabel(tag.label));
      if (/^[0-9]{2}$/.test(tag.label)) label = '<span class="question-badge-two-digits">' + label + '</span>';
      return '<span class="question-badge' + questionLevelClass(tag.level) +
        ' question-badge-outline' + (compact ? '' : ' question-badge-outline-wide') + '">' + label + '</span>';
    }
    return '<span class="question-badge' + questionLevelClass(tag.level) + '\">' + esc(questionLabel(tag.label)) + '</span>';
  }

  function isImplicitUnderlinedLabel(marker) {
    var p = /^([（(])[ 	　]*([^()（）]+?)[ 	　]*([）)])$/.exec(marker);
    if (!p) return false; // Existing labels may mix half- and full-width brackets.
    var label = p[2];
    return /^[0-9０-９]{1,3}$|^[A-Za-zＡ-Ｚａ-ｚぁ-ゖァ-ヺ①-⑳Ⅰ-ⅿ]$/.test(label) ||
      /^(?=[ivxl])x{0,3}(?:ix|iv|v?i{0,3})$/i.test(label) || /^xl(?:ix|iv|v?i{0,3})?$/i.test(label);
  }

  function singleLabelFullwidth(label) {
    return /^[A-Za-z0-9]$/.test(label)
      ? String.fromCharCode(label.charCodeAt(0) + 0xFEE0) : label;
  }

  function underlineMarkerHtml(label, circled) {
    var body = circled ? choiceLabelHtml(label, "choice-inline") : markerLabelHtml(label, true);
    return '<sub class="underline-marker"><span class="gothic-text">' + body + '</span></sub>';
  }

  // Shared by underline markers, question numbers and references in every section.
  function markerLabelHtml(marker, underline) {
    var width = underline ? singleLabelFullwidth : function (label) { return label; };
    var angle = String(marker || "").match(underline
      ? /^(<<|<|〈|《)([A-Za-z0-9Ａ-Ｚａ-ｚ０-９]{1,2})(>>|>|〉|》)$/
      : /^(<<|<|〈|《)([0-9]{1,2})(>>|>|〉|》)$/);
    if (angle && ({'<<': '>>', '<': '>', '〈': '〉', '《': '》'})[angle[1]] === angle[3]) {
      return '<span class="marker-angle"><span class="marker-angle-glyph">' + esc(angle[1]) +
        '</span><span class="marker-label">' + esc(width(angle[2])) +
        '</span><span class="marker-angle-glyph">' + esc(angle[3]) + '</span></span>';
    }
    var raw = String(marker || "");
    var roman = bracketedRoman(raw, !!underline);
    if (roman) return '<span class="marker-parentheses">' + esc(roman[0]) +
      '<span class="marker-label">' + esc(roman[1]) + "</span>" + esc(roman[2]) + "</span>";
    var m = raw.match(underline
      ? /^([（(])([A-Za-z0-9Ａ-Ｚａ-ｚ０-９ぁ-ゖァ-ヺ]{1,2})([）)])$/
      : /^([（(])([A-Za-z0-9ぁ-ゖァ-ヺ]{1,2})([）)])$/);
    if (!m) {
      if (underline) raw = width(raw).replace(/^([\[(［（][ \t　]*)([A-Za-z0-9])([ \t　]*[\])］）])$/,
        function (_, open, label, close) { return open + width(label) + close; });
      return esc(raw);
    }
    if (m[2].length === 1) {
      // Keep real HTML text for selection, accessibility and PDF extraction.
      // The component fits its intrinsic text width after the actual fonts load.
      return '<exam-marker-fit class="marker-parentheses marker-parentheses-fit"><span class="marker-fit-inner"><span class="marker-fit-open">' + esc(m[1]) +
        '</span><span class="marker-label">' + esc(width(m[2])) + '</span><span class="marker-fit-close">' + esc(m[3]) + '</span></span></exam-marker-fit>';
    }
    return '<span class="marker-parentheses">' + esc(m[1]) +
      '<span class="marker-label">' + esc(width(m[2])) + '</span>' + esc(m[3]) + '</span>';
  }

  // A reference is not a question, answer-sheet mark, or an insertion position.
  function referenceLabelWidth(label) {
    // Only numeric labels (not prose) normalize multi-digit full-width input.
    return singleLabelFullwidth(/^[0-9０-９]+$/.test(label) ? label.normalize("NFKC") : label);
  }

  function promptReferenceHtml(value) {
    var roman = bracketedRoman(value, true);
    var label = roman ? roman.join("") : referenceLabelWidth(value);
    if (!roman) {
      label = label.replace(/^([（(［\[])([ \t　]*)([A-Za-zＡ-Ｚａ-ｚ]|[0-9０-９]{1,3})([ \t　]*)([）)］\]])$/, function (raw, open, before, number, after, close) {
        return ({"(":")", "（":"）", "[":"]", "［":"］"})[open] === close ? open + before + referenceLabelWidth(number) + after + close : raw;
      });
      // Frequently used semantic Japanese labels are not prose.
      if (/^(?:(?:大問|小問|問|第)[0-9０-９]{1,3}(?:段(?:落)?|問|文|節)?)+$/.test(label)) {
        label = label.replace(/[0-9０-９]+/g, referenceLabelWidth);
      }
    }
    return '<span class="gothic-text"><strong>' +
      markerLabelHtml(label, true) + "</strong></span>";
  }

  function isPromptSection(section) { return /^(?:設問|問題|リード文)$/.test(section); }
  var PROMPT_PAREN = /^([（(])[ \t　]*([A-Za-zＡ-Ｚａ-ｚぁ-ゖァ-ヺⅠ-Ⅻⅰ-ⅻ]|[0-9０-９]{1,3}|[ivx]{2,4}|[IVX]{2,4})[ \t　]*([）)])/;
  function promptParen(text) {
    var label = PROMPT_PAREN.exec(text);
    return label && (label[1] === "(" ? label[3] === ")" : label[3] === "）") &&
      !/^[)）]/.test(text.slice(label[0].length)) ? label : null;
  }
  function promptReferencesAt(rem, prefix) {
    var first = promptParen(rem);
    if (!first) return null;
    var reference = /(?:下線部|二重下線部|波線部|傍線部|設問|小問|段落|第)[ \t　]*$/.test(prefix) ||
      /\b(?:marked|underlines?|underlined (?:part|word|phrase|expression|sentence)|question|paragraph)[ \t]*$/i.test(prefix);
    var choose = /(?:選択肢|選択項目)[ \t　]*(?:の[ \t　]*)?$/.test(prefix) ||
      /\b(?:options?|choices?)[ \t]*$/i.test(prefix);
    var parts = [{ label: first, gap: "" }], consumed = first[0].length;
    while (parts.length < 24) {
      var gap = /^[ \t　]*(?:[〜～–—−-]|から|と|、|,[ \t]*(?:and\b)?|(?:and|or|to)\b)[ \t　]*/i.exec(rem.slice(consumed));
      if (!gap) break;
      var next = promptParen(rem.slice(consumed + gap[0].length));
      if (!next) break;
      parts.push({ label: next, gap: gap[0] });
      consumed += gap[0].length + next[0].length;
    }
    // Parenthesized prose on its own is ambiguous. A range of letter/kana
    // choices followed directly by a choose instruction is not a paragraph label.
    if (!reference && !choose && parts.length >= 2 &&
        parts.every(function (item) { return /^[a-zA-ZＡ-Ｚａ-ｚぁ-ゖァ-ヺ]$/.test(item.label[2]); }) &&
        /^[ \t　]*(?:から|のうち)[^。！？\n]{0,24}(?:選[べびぶ]|選択)/.test(rem.slice(consumed))) choose = true;
    if (!reference && !choose) return null;
    return {length: consumed, html: parts.map(function (item) {
      var label = item.label[2].normalize("NFKC");
      return esc(item.gap) + (reference ? promptReferenceHtml(item.label[0]) :
        circledChoiceLabel(label) ? choiceLabelHtml(label, "choice-inline") : esc(item.label[0]));
    }).join("")};
  }

  var VALID_COLORS = ["yellow", "blue", "red", "purple", "pink", "green", "aqua"];

  // 選択肢ラベルの表示用丸囲み文字。データは常に ((1)) / ((a)) / ((ア)) の
  // 記法を保持し、対応するUnicode文字がある場合だけ表示時に置き換える。
  // 全角数字はラベル内だけ半角相当に解釈し、本文や通常の (1) は変換しない。
  // ひらがな・51以上・拗音などはUnicodeにないため、従来のCSS丸枠へフォールバックする。
  var CIRCLED_KATAKANA = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヰヱヲ";
  function circledChoiceLabel(label) {
    var s = String(label).replace(/[０-９]/g, function (digit) {
      return String.fromCharCode(digit.charCodeAt(0) - 0xFEE0);
    });
    if (/^(?:[1-9]|[1-4]\d|50)$/.test(s)) {
      var n = Number(s);
      if (n <= 20) return String.fromCodePoint(0x2460 + n - 1); // ①〜⑳
      if (n <= 35) return String.fromCodePoint(0x3251 + n - 21); // ㉑〜㉟
      return String.fromCodePoint(0x32B1 + n - 36); // ㊱〜㊿
    }
    if (/^[a-z]$/.test(s)) return String.fromCodePoint(0x24D0 + s.charCodeAt(0) - 97); // ⓐ〜ⓩ
    if (/^[A-Z]$/.test(s)) return String.fromCodePoint(0x24B6 + s.charCodeAt(0) - 65); // Ⓐ〜Ⓩ
    var kanaIndex = CIRCLED_KATAKANA.indexOf(s);
    return kanaIndex >= 0 ? String.fromCodePoint(0x32D0 + kanaIndex) : ""; // ㋐〜㋾
  }
  function choiceLabelHtml(label, baseClass) {
    var unicode = circledChoiceLabel(label);
    var classes = baseClass + (unicode ? " choice-label-unicode" : "") +
      (!unicode && String(label).length >= 2 ? " choice-label-compact" : "");
    return '<span class="' + classes + '"><span class="choice-label-text">' +
      esc(unicode || label) + "</span></span>";
  }

  // Only an entire explicit ((choice)) label is interpreted inside a blank.
  // Ordinary (e), prose and other markup stay literal; no recursive rendering.
  function blankLabelHtml(label, fullwidthLetters) {
    if (/^[0-9０-９]{1,2}$/.test(label)) {
      var digits = label.normalize("NFKC");
      return singleLabelFullwidth(digits);
    }
    var choice = String(label).match(/^[（(]{2}([^()（）]+)[）)]{2}$/);
    if (choice) return choiceLabelHtml(choice[1], "choice-inline");
    return esc(fullwidthLetters ? singleLabelFullwidth(label).replace(/[A-Za-z]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) + 0xFEE0);
    }) : label);
  }

  function blankHtml(label, suffix) {
    if (/^\uE180[0-9０-９]{1,3}$/.test(label)) {
      return '<span class="mark-number mark-number-bracket"><span class="blank-edge">[</span><span class="blank-value">' +
        blankLabelHtml(label.slice(1)) + '</span><span class="blank-edge">]</span></span>';
    }
    if (/^\uE170[0-9０-９]{1,3}$/.test(label)) {
      return '<span class="mark-number">' + blankLabelHtml(label.slice(1)) + '</span>';
    }
    if (label[0] === "\uE175") {
      return '<span class="blank-commentary">' + blankLabelHtml(label.slice(1), /^[A-Za-z]$/.test(label.slice(1))) + '</span>';
    }
    if (label[0] === "\uE174") {
      return '<span class="blank-answer"><span class="blank-answer-label">' +
        blankLabelHtml(label.slice(1), /^[A-Za-z]$/.test(label.slice(1))) + '</span><span class="blank-answer-separator">―</span></span>';
    }
    if (label[0] === "\uE17E" || label[0] === "\uE17F") {
      var prefixLabel = label.slice(1).normalize("NFKC");
      var prefixParen = /^\(([\p{L}\p{N}]{1,3})\)$/u.exec(prefixLabel);
      if (prefixParen) prefixLabel = prefixParen[1];
      var prefixContent = blankLabelHtml(prefixLabel, /^[A-Za-z]$/.test(prefixLabel));
      return '<span class="blank-prefix-wrap"><sub class="blank-prefix-label' +
        (label[0] === "\uE17F" ? ' blank-prefix-label-boxed' : '') + '">' +
        (prefixParen ? '(' + prefixContent + ')' : prefixContent) + '</sub>' +
        blankHtml("\uE173　", suffix) + '</span>';
    }
    var underlinedBracket = label[0] === "\uE189";
    var mode = { "\uE171": "bracket", "\uE172": "parenthesis", "\uE173": "underline", "\uE189": "bracket", "\uE18A": "angle" }[label[0]];
    var cls = "blank-badge" + (suffix || "");
    if (!mode) {
      // All blank sizes use the single-character label policy. Literal phrases stay literal.
      var fullwidthBoxLetter = /^[A-Za-z]$/.test(label);
      return '<span class="' + cls + '">' + blankLabelHtml(label, fullwidthBoxLetter) + '</span>';
    }
    var pair = mode === "bracket" ? "[]" : mode === "parenthesis" ? "()" : mode === "angle" ? "<>" : "";
    var value = label.slice(1);
    var roman = pair && romanGlyph(value, true);
    return '<span class="' + cls + ' blank-' + mode + (underlinedBracket ? ' blank-bracket-underlined' : '') + '">' +
      (pair ? '<span class="blank-edge">' + esc(pair[0]) + '</span>' : '') +
      '<span class="blank-value">' + (roman || blankLabelHtml(value, mode === "bracket" || /^[A-Za-z]$/.test(value))) + '</span>' +
      (pair ? '<span class="blank-edge">' + esc(pair[1]) + '</span>' : '') + '</span>';
  }

  // A closing delimiter or punctuation immediately after a blank belongs to
  // the same line as the box, even in an English paragraph or a print column.
  function blankTail(rem) {
    return rem.match(/^([ \t\u3000]*)([)）\]］】」』〉》”’.,;:!?。、，．；：！？]+)(?!\d)/);
  }
  function withBlankTail(html, tail) {
    if (!tail) return html;
    var punctuation = tail[2].replace(/[)）]+/g, function (closers) {
      return '<span class="blank-close">' + closers + '</span>';
    });
    return '<span class="blank-with-tail">' + html + esc(tail[1]) + punctuation + '</span>';
  }

  // 画像URLの基準（Worker のベースURL）。![alt](/api/image/KEY) のような相対参照を解決する。
  var imageBase = "";
  function resolveImg(u) {
    u = String(u || "").trim();
    if (/^(https?:|data:)/i.test(u)) return u;           // 絶対URL・データURLはそのまま
    var b = imageBase.replace(/\/+$/, "");
    return b + (u.charAt(0) === "/" ? u : "/" + u);       // 相対は imageBase を前置
  }


  // Optional image attributes are stored verbatim with the image in the DB.
  var IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)\s]+)\)(?:\{((?:width=(?:[1-9]\d?|100)%|size=(?:large|medium|small|full)|align=(?:left|right|center)|id=[A-Za-z][A-Za-z0-9_-]{0,63}|caption="(?:\\.|[^"\\\r\n])*")(?:\s+(?:width=(?:[1-9]\d?|100)%|size=(?:large|medium|small|full)|align=(?:left|right|center)|id=[A-Za-z][A-Za-z0-9_-]{0,63}|caption="(?:\\.|[^"\\\r\n])*"))*)\})?/;
  var IMAGE_START_PATTERN = new RegExp("^" + IMAGE_PATTERN.source);
  function validPageTarget(value) { return /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value || ""); }
  function imageAttributes(raw) {
    var attrs = {}, token;
    var re = /(size|align|width|id)=([\w-]+%?)|caption="((?:\\.|[^"\\\r\n])*)"/g;
    while ((token = re.exec(raw || ""))) {
      if (token[1]) attrs[token[1]] = token[2];
      else attrs.caption = token[3].replace(/\\(["\\])/g, "$1");
    }
    return attrs;
  }

  // 「. 」の後を広げない略語（+ 単独の大文字イニシャル: J. K. Rowling など）
  var ABBREV = /^(?:Mr|Mrs|Ms|Dr|Prof|St|Mt|Jr|Sr|vs|etc|No|Vol|Fig|cf|ca|pp|[A-Z])$/;

  // out が「文末の . ? ! (+閉じ引用符等) + 半角スペース1つ」で終わっていて、続く文字が
  // "(" や "[" （新しい区切りを示す開き括弧。(1) [1] など）なら、その末尾スペースを
  // &nbsp;&nbsp; に広げる。"(" "[" は inline() 内で常にプレーンテキストの塊を区切る
  // 文字のため、通常の1チャンク内正規表現では次のチャンクの先頭を先読みできない
  // （例: "As follows. " と "(1) First point." が別チャンクに分かれる）。そのため
  // チャンクをまたいで判定できるよう、次のチャンクへ進む直前にここで補う。
  function maybeWidenTrailingSpace(out, nextCh) {
    if (nextCh !== "(" && nextCh !== "[") return out;
    var m = out.match(/([A-Za-z]*)([.?!])([”’"')\]）】」』]*) $/);
    if (!m) return out;
    if (m[2] === "." && !m[3] && ABBREV.test(m[1])) return out;
    return out.slice(0, -1) + "&nbsp;&nbsp;";
  }

  // Sentence punctuation can be inside a formatting element (e.g. __Question?__).
  // Preserve the element and widen the following space outside it.
  function widenSpaceAfterFormattedSentence(out, rem) {
    var end = out.match(/([A-Za-z]*)([.?!])([”’"')\]）】」』]*)(?:<\/(?:u|strong|em|span|mark)>)+([”’"')\]）】」』]*)$/);
    var next = rem.match(/^[ \t]+(?=[A-Z“‘"'(\[])/);
    if (!end || !next) return null;
    if (end[2] === "." && !end[3] && !end[4] && ABBREV.test(end[1])) return null;
    return next[0].length;
  }

  var GAP_SPACES = /(?:&nbsp;|[ \t\u00A0\u3000])+$/;
  // A dedicated insertion position may stand between two complete sentences.
  // Use fixed, matching sentence spaces outside the position, never inside it.
  function sentenceAfterInsertion(out, rest, leadLine) {
    if (leadLine) return null;
    var next = rest.replace(/^[ \t\u00A0\u3000]+/, "");
    // Formatting around the opening word does not affect the sentence test.
    if (!/^(?:(?:\*\*|__|==|~~|\|\|\|\||\[gothic\]|[“‘"'(（])+)?\p{Lu}/u.test(next)) return null;
    var prefix = out.replace(/<[^>]*>/g, "").replace(GAP_SPACES, "");
    var end = prefix.match(/([A-Za-z]*)([.?!])([”’"')\]）】」』]*)$/);
    return end && !(end[2] === "." && !end[3] && ABBREV.test(end[1])) ? next : null;
  }

  // ストレートクォート → スマートクォート変換
  function smartQuotes(s) {
    s = s.replace(/(^|[\s(\[{—])"/g, "$1“");  // opening "
    s = s.replace(/"/g, "”");                       // closing "
    s = s.replace(/(^|[\s(\[{—])'/g, "$1‘");  // opening '
    s = s.replace(/'/g, "’");                       // closing ' / apostrophe
    return s;
  }

  // Typography only: recognize common printed/OCR dash variants across style boundaries.
  var DASH_GLYPHS = "\u002d\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u2e3a\u2e3b\ufe58\ufe63\uff0d";
  var DASH_RUN = new RegExp("[ \t\u00a0\u2000-\u200a\u202f\u3000]*[" + DASH_GLYPHS + "]+(?:[ \t\u00a0\u2000-\u200a\u202f\u3000]+[" + DASH_GLYPHS + "]+)*[ \t\u00a0\u2000-\u200a\u202f\u3000]*", "g");
  function dashContext(s) {
    return s.replace(/(?:__|\*\*|~~|==|::|\^\^|!!!!)/g, "");
  }
  function dashPlainHtml(raw, before, after) {
    var html = "", last = 0;
    // Each recursive inline render has its own matcher; never share lastIndex.
    var pattern = new RegExp(DASH_RUN.source, "g"), match;
    while ((match = pattern.exec(raw))) {
      var full = match[0], glyphs = full.replace(/[^\-‐‑‒–—―−⸺⸻﹘﹣－]/g, "");
      var leftText = dashContext(before + raw.slice(0, match.index));
      var rightText = dashContext(raw.slice(match.index + full.length) + after);
      var left = leftText.match(/([\p{L}\p{N}_]+(?:[.’'][\p{L}\p{N}_]+)*)[.,;:!?。！？”’"')\]）】」』]*$/u);
      var right = rightText.match(/^[“‘"'(\[（【「『]*([\p{L}\p{N}_]+(?:[.’'][\p{L}\p{N}_]+)*)/u);
      var l = left ? left[1] : "", r = right ? right[1] : "";
      var repeated = glyphs.length > 1;
      var certain = /[—―⸺⸻﹘]/.test(glyphs);
      var leftNumber = /\p{N}/u.test(l), rightNumber = /\p{N}/u.test(r);
      var math = (leftNumber && rightNumber) || (!certain && (leftNumber || rightNumber)) || (!certain && !repeated && (
        (/^[A-Za-zα-ωΑ-Ω]$/.test(l) && /^[A-Za-zα-ωΑ-Ω]$/.test(r)) ||
        (/^[A-Za-zα-ωΑ-Ω]$/.test(l) && !/^[aAI]$/.test(l)) ||
        (/^[A-Za-zα-ωΑ-Ω]$/.test(r) && !/^[aAI]$/.test(r)) ||
        (/^[IVXLCDM]+$/.test(l) && /^[IVXLCDM]+$/.test(r))));
      var strong = /[‒–—―−⸺⸻﹘﹣－]/.test(glyphs);
      var spaced = /\s/.test(full);
      // A lone hyphen is a compound joiner; spaces plus prose identify OCR punctuation.
      var prose = !!l && !!r && !math;
      // A suspended compound keeps its first hyphen: high- and low-context.
      // Require attachment on the left, a conjunction, and a second compound;
      // a spaced or genuine dash before "and" is still punctuation.
      var suspended = /^[-‐‑][ \t\u00a0\u2000-\u200a\u202f\u3000]+$/.test(full) &&
        /\p{L}$/u.test(leftText) &&
        /^(?:and|or)\s+[\p{L}\p{N}]+[-‐‑][\p{L}\p{N}]/iu.test(rightText);
      var convert = !math && !suspended && (strong || repeated || (spaced && prose));
      // Keep standalone Markdown/decorative rules, negative signs and formulas.
      if (!strong && !leftText.trim() && !rightText.trim() && glyphs.length >= 3) convert = false;
      if (!strong && !repeated && (!l || !r)) convert = false;
      html += esc(smartQuotes(raw.slice(last, match.index)));
      html += convert ? ' <span class="em-dash">——</span> ' : esc(smartQuotes(full));
      last = match.index + full.length;
    }
    return html + esc(smartQuotes(raw.slice(last)));
  }

  // A single asterisk can mark emphasis only at a safe boundary.  In exam
  // texts, word* and *1/*term are also ordinary source-note markers; do not
  // pair those markers across words or paragraphs.
  var SINGLE_STAR_START = /^\*(?=\S)((?:\*\*[^*\r\n]+\*\*|\\[^\r\n]|[^*\\\r\n])+)\*(?![A-Za-z0-9_*])/;
  var SINGLE_STAR_GLOBAL = /\*(?=\S)((?:\*\*[^*\r\n]+\*\*|\\[^\r\n]|[^*\\\r\n])+)\*(?![A-Za-z0-9_*])/g;
  function singleStarAt(text, previous) {
    if (previous && /[A-Za-z0-9_*\\]/.test(previous)) return null;
    var m = text.match(SINGLE_STAR_START);
    return m && !/\s$/.test(m[1]) ? m : null;
  }

  // インライン記法をHTMLへ。footnotes は配列で受け取り副作用で追加。
  // Keep a real inline box around the label and the first printable unit.
  // A word joiner alone cannot reliably join an atomic parenthesis marker.
  function appendUnderline(out, opening, body, closing, unlabeled) {
    if (unlabeled) return out + opening + body + closing;
    var sub = out.lastIndexOf("<sub");
    if (sub < 0 || !out.endsWith("</sub>") ||
        !out.startsWith('<sub class="underline-marker">', sub)) return out + opening + body + closing;
    var token = /<[^>]+>|&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);|[\s\S]/giu;
    var openTags = [], first = "", found = false, match, split = body.length;
    function canSplit() {
      return openTags.every(function (tag) { return /^(em|strong|b|i|mark)$/.test(tag.name) || tag.html === '<span class="gothic-text">'; });
    }
    while ((match = token.exec(body))) {
      var part = match[0];
      var tag = /^<(\/?)([a-z][a-z0-9-]*)\b/i.exec(part);
      if (tag) {
        var name = tag[2].toLowerCase();
        if (found && (name === "wbr" || name === "br") && canSplit()) { split = match.index; break; }
        if (/^(wbr|br|img|hr|input)$/.test(name)) continue;
        if (tag[1]) openTags.pop();
        else openTags.push({name:name, html:part});
        continue;
      }
      if (found && canSplit() && (/^[ \t\u3000]$/.test(part) ||
          (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(first) &&
           !/^[、。，．,.!！?？）)］\]」』】]/u.test(part)))) {
        split = match.index;
        break;
      }
      if (!found && !/^\s$/.test(part)) { first = part; found = true; }
    }
    var leading = body.slice(0, split), rest = body.slice(split);
    if (rest) {
      leading += openTags.slice().reverse().map(function (tag) { return "</" + tag.name + ">"; }).join("");
      rest = openTags.map(function (tag) { return tag.html; }).join("") + rest;
    }
    return out.slice(0, sub) + '<span class="underline-start">' + out.slice(sub) +
      opening + leading + closing + '</span>' + (rest ? opening + rest + closing : "");
  }

  function orderSlotsHtml(mode, size, columns, circle, body, after, footnotes, leadLine) {
    var tokens = /(?:\uE17B([buspa])\uE17C)?\[\[~?([\uE170\uE180][0-9]{1,3}|[\p{L}\p{N}＊*]{1,3}|　)(?:=([A-Za-z]+(?:[-’' ][A-Za-z]+)*))?\]\]/gu;
    var prefixes = { b: "", u: "\uE173", s: "\uE171", p: "\uE172", a: "\uE18A" };
    var out = "", last = 0, m, consumed = 0, previous = false;
    while ((m = tokens.exec(body))) {
      var gap = body.slice(last, m.index), rest = body.slice(tokens.lastIndex);
      // A literal enclosing bracket is typography from the source, not an
      // extra slot. Keep both sides with that cell when the line wraps.
      var pairs = { "(": ")", "（": "）", "［": "］", "【": "】" };
      var opening = gap.match(/[（(［【][ \t\u3000]*$/);
      var open = opening && pairs[opening[0][0]] === rest.replace(/^[ \t\u3000]*/, "")[0] ? opening[0] : "";
      if (open) gap = gap.slice(0, -open.length);
      // Adjacent slots (even when separated by ordinary spaces) use a fixed
      // inter-cell gap; the surrounding paragraph remains normal inline text.
      if (!columns) {
        if (previous && /^[ \t\u3000]*$/.test(gap)) out += "<wbr>";
        else out += inline(gap, footnotes, leadLine);
      }
      var mark = /^[\uE170\uE180]/.test(m[2]);
      // In parenthesis mode, draw an explicitly wrapped mark using the same
      // delimiter spans as an empty slot. The mark badge itself is unchanged.
      var shell = "";
      if (mark && mode === "p" && /^[（(]/.test(open)) {
        var closing = rest.match(/^[ \t\u3000]*[)）]/)[0];
        shell = blankHtml(prefixes.p + "　")
          .replace('class="blank-badge blank-parenthesis"', 'class="blank-badge blank-parenthesis" aria-hidden="true"')
          .replace('>(</span>', '>' + esc(open[0]) + '</span>')
          .replace('>)</span>', '>' + esc(pairs[open[0]]) + '</span>');
        open = "";
        rest = rest.slice(closing.length);
        tokens.lastIndex += closing.length;
      }
      var labelValue = circle && !mark && /^[0-9]+$/.test(m[2]) ? "((" + m[2] + "))" : m[2];
      var valueHtml = blankHtml(mark ? m[2] : prefixes[m[1] || mode] + labelValue);
      if (m[3]) {
        var labelHtml = blankLabelHtml(labelValue);
        valueHtml = valueHtml.replace(">" + labelHtml + "</span>",
          '>' + (m[2].trim() ? '<span class="order-slot-number">' + labelHtml + '</span> ' : '') + '<span class="order-slot-word">' + esc(m[3]) + "</span></span>");
      }
      var cell = esc(open) + '<span class="order-slot' + (size === "x" ? ' order-slot-extra-wide' : size === "w" ? ' order-slot-wide' : '') +
        (mark ? ' order-slot-mark' : '') + (size === "m" && (mark || !m[1] || m[1] === "b") ? ' order-slot-mark-sized' : '') + (m[3] ? ' order-slot-fixed' : '') + '">' + shell + valueHtml + '</span>';
      last = tokens.lastIndex;
      var tail = columns ? null : blankTail(rest || after);
      if (tail) {
        cell = withBlankTail(cell, tail);
        if (rest) last = tokens.lastIndex += tail[0].length;
        else consumed = tail[0].length;
      }
      out += cell;
      previous = true;
    }
    if (!columns) out += inline(body.slice(last), footnotes, leadLine);
    return { html: (columns ? '<span class="order-slots order-slots-grid" style="--order-columns:' + columns + '">' : '<span class="order-slots">') + out.replace(/\uE178/g, "[").replace(/\uE179/g, "]") + '</span>', consumed: consumed };
  }

  function inline(text, footnotes, leadLine) {
    var out = "";
    var rem = text;
    while (rem.length > 0) {
      var m;
      var gap = widenSpaceAfterFormattedSentence(out, rem);
      if (gap) {
        out += "&nbsp;&nbsp;";
        rem = rem.slice(gap);
      }
      out = maybeWidenTrailingSpace(out, rem[0]);

      if ((m = rem.match(/^\[paragraph label="((?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ]))" mode="bracket" inline="true"\/\]/))) {
        out += bracketParagraphLabelHtml(m[1], true);
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[page-ref-data ([^\s\]]{1,3000})\]/))) {
        var ref;
        try { ref = JSON.parse(decodeURIComponent(m[1])); } catch (_) { ref = null; }
        if (Array.isArray(ref) && validPageTarget(ref[0]) && typeof ref[1] === "string" && typeof ref[2] === "string") {
          out += '<span class="exam-page-ref" data-page-ref="' + esc(ref[0]) +
            '" data-page-format="' + esc(ref[1]) + '">' + esc(ref[2]) + "</span>";
          rem = rem.slice(m[0].length); continue;
        }
      }
      if ((m = rem.match(/^\uE176([buspa])([wnxm])([2-8]?)(c?)\uE17A([^\r\n\uE177]*)\uE177/))) {
        var ordered = orderSlotsHtml(m[1], m[2], m[3], m[4], m[5], rem.slice(m[0].length), footnotes, leadLine);
        out += ordered.html;
        rem = rem.slice(m[0].length + ordered.consumed); continue;
      }
      // Opaque source fragments never enter typography or the exam notation parser.
      if (footnotes.literalPrefix && rem.indexOf(footnotes.literalPrefix) === 0) {
        var literalEnd = rem.indexOf("\uE001", footnotes.literalPrefix.length);
        var literalIndex = Number(rem.slice(footnotes.literalPrefix.length, literalEnd));
        out += footnotes.lineBreaks[literalIndex] ? "<br>" : esc(footnotes.literals[literalIndex]);
        rem = rem.slice(literalEnd + 1); continue;
      }
      if ((m = rem.match(/^(?:https?:\/\/|ftp:\/\/|mailto:|www\.)[^\s<>"`]+/i))) {
        out += esc(m[0]); rem = rem.slice(m[0].length); continue;
      }

      if (footnotes.ipaCommentary && rem.startsWith("[ipa") &&
          (m = rem.match(/^\[ipa(?: delimiters="(brackets)")?\]([^\r\n\[\]]+)\[\/ipa\]/)) && validIpa(m[2])) {
        out += ipaHtml(m[2], m[1]);
        rem = rem.slice(m[0].length); continue;
      }
      // In commentary only, doubled delimiters request IPA typography.
      if (footnotes.ipaCommentary && rem.startsWith("//") &&
          !/[:/\p{Script=Latin}βθχφ\p{N}]/u.test(text.charAt(text.length - rem.length - 1)) &&
          (m = rem.match(/^\/\/([^/\r\n]+)\/\/(?![\/\p{Script=Latin}βθχφ\p{N}])/u)) &&
          validIpa(m[1])) {
        out += ipaHtml(m[1], "slash");
        rem = rem.slice(m[0].length); continue;
      }

      if (rem.indexOf("[pronunciation]") === 0 &&
          (m = rem.match(/^\[pronunciation\]([^\r\n]*?)\[\/pronunciation\]/))) {
        var sound = pronunciationParts(m[1]);
        if (sound) {
          out += '<span class="exam-pronunciation">' + sound.map(function (part, i) {
            return (i ? '<span class="exam-pronunciation-dash">-</span>' : '') +
              '<span class="exam-pronunciation-unit"><span>' + esc(part.text) + '</span>' +
              choiceLabelHtml(part.label, "choice-inline") + '</span>';
          }).join("") + '</span>';
          rem = rem.slice(m[0].length); continue;
        }
      }
      if (rem.indexOf("[question-inverse]") === 0 || rem.indexOf("[question-outline]") === 0 || rem.indexOf("[question-mark]") === 0) {
        var styledQuestion = questionTag(rem);
        if (styledQuestion) {
          out += questionBadge(styledQuestion);
          rem = rem.slice(styledQuestion.raw.length); continue;
        }
      }
      if ((m = rem.match(/^\[label value="([A-Za-z]{1,4}|[0-9]{1,3})"\/\]/))) {
        var displayLabel = /^[A-Za-z]+$|^[0-9]$/.test(m[1]) ? m[1].replace(/./g, function (ch) {
          return String.fromCharCode(ch.charCodeAt(0) + 0xFEE0);
        }) : m[1];
        out += '<span class="gothic-text exam-inline-label">' + esc(displayLabel) + '</span>';
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[ref type="blank" mode="(parenthesis|bracket|boxed)"\]([\p{L}\p{N}]{1,3})\[\/ref\]/u))) {
        var refPrefix = m[1] === "parenthesis" ? "\uE172" : m[1] === "bracket" ? "\uE171" : "";
        out += blankHtml(refPrefix + m[2], " blank-reference");
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[ref type="paragraph" mode="(boxed|bracket|pcolon|colon|sec)"\]((?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ]))\[\/ref\]/))) {
        out += paragraphLabelContentHtml(m[2], m[1], true);
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[ref\]([^<>\r\n]{1,24}?)\[\/ref\]/))) {
        out += promptReferenceHtml(m[1]);
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[gothic\]((?:(?!\[\/?gothic(?:[ \t]|\]))[^\r\n])+)\[\/gothic\]/)) && m[1].trim()) {
        out += '<span class="gothic-text">' + inline(m[1], footnotes, leadLine) + '</span>';
        rem = rem.slice(m[0].length); continue;
      }
      if ((m = rem.match(/^\[(subscript|circled|underlined-label|underlined-gothic-label)\]([^\[\]\r\n]+)\[\/\1\]/))) {
        out += m[1] === "circled" ? choiceLabelHtml(m[2], "choice-inline") :
          m[1] === "subscript" ? "<sub>" + esc(m[2]) + "</sub>" :
          underlineMarkerHtml(m[2], false);
        rem = rem.slice(m[0].length); continue;
      }
      // Keep position labels independent of blank renumbering, but use the
      // same unsplittable parenthesis layout for passages and references.
      if ((m = rem.match(/^\[insert-slot label="([A-Za-z0-9Ⅰ-ⅿぁ-ゖァ-ヺ])"(?: mode="(parenthesis|bracket|angle)"( circled="true")?)?\/\]/))) {
        var slotHtml = m[2]
          ? blankHtml((m[2] === "bracket" ? "\uE171" : m[2] === "angle" ? "\uE18A" : "\uE172") + (m[3] ? "((" + m[1] + "))" : m[1]), " insert-slot-" + m[2] + (m[2] === "parenthesis" && /^[ぁ-ゖァ-ヺ]$/.test(m[1]) ? " insert-slot-kana" : ""))
          : '<span class="insert-slot' + (/^[Ⅰ-ⅿ]$/.test(m[1]) ? ' insert-slot-roman' : '') + '">' + esc(m[1]) + "</span>";
        var afterSlot = rem.slice(m[0].length);
        var nextSentence = sentenceAfterInsertion(out, afterSlot, leadLine);
        out = nextSentence === null ? out + slotHtml : out.replace(GAP_SPACES, "") + "&nbsp;&nbsp;" + slotHtml + "&nbsp;&nbsp;";
        rem = nextSentence === null ? afterSlot : nextSentence;
        continue;
      }
      // 括弧付き空所は1つのまとまりにし、前後の空白を均等なCSS余白へ置き換える。
      // 行の両端揃えでも、空所と括弧の間だけが広がらないようにする。
      if ((m = rem.match(/^([（(])[ \t\u3000]*(\[\[[^\]\r\n]*\]\])[ \t\u3000]*([）)])/))) {
        var afterParen = rem.slice(m[0].length);
        var parenTail = blankTail(afterParen);
        var parenHtml = withBlankTail('<span class="blank-parentheses">' + esc(m[1]) +
               inline(m[2], footnotes, true) + esc(m[3]) + "</span>", parenTail);
        var nextAfterParen = parenTail ? null : sentenceAfterInsertion(out, afterParen, leadLine);
        out = nextAfterParen === null ? out + parenHtml : out.replace(GAP_SPACES, "") + "&nbsp;&nbsp;" + parenHtml + "&nbsp;&nbsp;";
        rem = nextAfterParen === null ? afterParen.slice(parenTail ? parenTail[0].length : 0) : nextAfterParen;
        continue;
      }

      // [[N]] 空所
      // 左右の間隔はどちらもスペース文字で確保（行頭・行末ではブラウザが
      // スペースを消すため CSS マージンより自然に揃う）
      if ((m = rem.match(/^\[\[([^\]]*)\]\]/))) {
        if (m[1][0] === "\uE174") {
          out += blankHtml(m[1]) + "&#8288;";
          rem = rem.slice(m[0].length).replace(/^[ \t　]+/, "");
          continue;
        }
        // A sentence-insertion blank gets the same two-space gap on both sides.
        var beforeBlank = out.replace(/<[^>]*>/g, "").replace(/(?:&nbsp;|[ \t\u3000])+$/, "");
        var sentenceEnd = beforeBlank.match(/([A-Za-z]*)([.?!])([”’"')\]）】」』]*)$/);
        var afterBlank = rem.slice(m[0].length).replace(/^[ \t\u3000]+/, "");
        var sentenceBlank = !leadLine && sentenceEnd &&
          !(sentenceEnd[2] === "." && !sentenceEnd[3] && ABBREV.test(sentenceEnd[1])) &&
          afterBlank && !/^[\]）)」』】]/.test(afterBlank);
        if (sentenceBlank) out = out.replace(/(?:&nbsp;|[ \t\u3000])+$/, "") + "&nbsp;&nbsp;";
        else if (!leadLine && out && !/(?:[\s(\[{「『（【]|&nbsp;)$/.test(out)) out += " ";
        var badge;
        var pairMatch = /^[\uE170\uE180][0-9０-９]+$/.test(m[1]) && rem.slice(m[0].length).match(/^[ \t　]*\[\[([^\]]*)\]\]/);
        if (pairMatch && !/^[\uE170\uE180=-]/.test(pairMatch[1])) {
          badge = '<span class="mark-blank-pair">' + blankHtml(m[1]) + blankHtml(pairMatch[1]) + '</span>';
          rem = rem.slice(pairMatch[0].length);
        } else {
          // 先頭が -- のもの（[[--]] [[----]] [[-- --]] [[--A--]] 等）は3倍幅の空欄。
          // 前後のダッシュのみ除いた中身をラベルとして表示する（空白は保持。
          // [[-- --]]=半角スペース / [[--　--]]=全角スペース が中に入る）。
          var paragraphLabel = m[1].match(/^=([^=\[\]\r\n]*)=$/);
          if (paragraphLabel) {
            // Inline references keep a compact badge; only a standalone source
            // line becomes a full-width paragraph blank in render().
            badge = blankHtml(paragraphLabel[1]);
          } else if (/^--/.test(m[1])) {
            var label = m[1].replace(/^-+/, "").replace(/-+$/, "");
            badge = blankHtml(label, " blank-badge-wide");
          } else {
            badge = blankHtml(m[1]);
          }
        }
        rem = rem.slice(m[0].length);
        var tail = blankTail(rem);
        out += withBlankTail(badge, tail);
        if (tail) {
          rem = rem.slice(tail[0].length);
        } else if (sentenceBlank) {
          out += "&nbsp;&nbsp;";
          rem = rem.replace(/^[ \t\u3000]+/, "");
        } else if (!leadLine && rem.length && !/^[\s.,;:!?\]）」』】。、！？]/.test(rem)) out += " ";
        continue;
      }
      // Roman references retain their original delimiters. This is not a
      // rewrite of links, choice syntax, literal blocks, or unbracketed words.
      var romanRef = rem.match(/^(?:\([ \t　]*(?:[ivx]+|[Ⅰ-Ⅻⅰ-ⅻ])[ \t　]*\)|（[ \t　]*(?:[ivx]+|[Ⅰ-Ⅻⅰ-ⅻ])[ \t　]*）|\[[ \t　]*(?:[ivx]+|[Ⅰ-Ⅻⅰ-ⅻ])[ \t　]*\]|［[ \t　]*(?:[ivx]+|[Ⅰ-Ⅻⅰ-ⅻ])[ \t　]*］)/);
      // Underline-adjacent parentheses must reach the existing subscript path.
      if (romanRef && /^[\[［]/.test(romanRef[0]) && bracketedRoman(romanRef[0], false)) {
        out += markerLabelHtml(romanRef[0]);
        rem = rem.slice(romanRef[0].length); continue;
      }
      // [N] 段落番号バッジ（行中。空所 [[ ]] とは別の単角括弧。[[ は上で処理済み）
      // 中身が3文字以上のときはバッジ化せずリテラル [..] として出力
      if ((m = rem.match(/^\[([^\[\]]+)\]/))) {
        // [ ] は選択肢群を示す通常の角括弧として使うため、段落番号バッジにはしない。
        // 選択肢群などの単一角括弧は記号そのものを残す。ただし中に ((a)) 等の
        // インライン記法が含まれる場合は、角括弧内でも通常どおり表示変換する。
        if (/^\s*$/.test(m[1]) || m[1].length >= 3) {
          out += "[" + inline(m[1], footnotes, leadLine) + "]";
          rem = rem.slice(m[0].length); continue;
        }
        out += '<span class="para-badge para-badge-inline">' + esc(referenceLabelWidth(m[1])) + "</span>";
        rem = rem.slice(m[0].length); continue;
      }
      // ##本文|見出し語::訳## または従来の ##語::訳## 脚注
      // 語中の ^ は「本文では除去（大小はそのまま）、注では ^ の直前の文字を小文字化」する
      // マーカー。例: ##M^isdiagnosis::誤診## → 本文「Misdiagnosis」/ 注「misdiagnosis」
      if ((m = rem.match(/^##([^:#]+)::([^#]+)##/))) {
        var named = m[1].match(/^([A-Za-z0-9_-]{1,64})@(.+)$/);
        var name = named ? named[1] : "";
        var parts = (named ? named[2] : m[1]).split("|");
        var dispWord = parts[0].replace(/\^/g, "");
        var footWord = (parts.length === 2 && parts[1] ? parts[1] : parts[0]).replace(/(.)\^/g, function (_, ch) { return ch.toLowerCase(); }).replace(/\^/g, "");
        var previous = name && footnotes.namedNotes[name];
        function originalLiteral(value) {
          footnotes.literals.forEach(function (literal, index) {
            value = value.split(footnotes.literalPrefix + index + "\uE001").join(literal);
          });
          return value;
        }
        if (previous && (originalLiteral(previous.word) !== originalLiteral(footWord) || originalLiteral(previous.translation) !== originalLiteral(m[2]))) {
          footnotes.warnings.push({ code: "duplicate_note_id", id: name });
          out += esc(m[0]); rem = rem.slice(m[0].length); continue;
        }
        var idx = previous ? previous.index : footnotes.length + 1;
        if (!previous) {
          var note = { index: idx, word: footWord, translation: m[2] };
          footnotes.push(note);
          if (name) footnotes.namedNotes[name] = note;
        }
        out += '<span title="' + esc(footWord + ": " + m[2]) + '">' + esc(dispWord) +
               '<sup class="footnote-number">*' + idx + "</sup></span>";
        rem = rem.slice(m[0].length); continue;
      }
      // ![説明](URL){size=medium align=right caption="図1"}
      if ((m = rem.match(IMAGE_START_PATTERN))) {
        var attrs = imageAttributes(m[3]);
        var img = '<img class="exam-img"' + (attrs.width ? ' style="width:' + attrs.width + '"' : '') + ' src="' + esc(resolveImg(m[2])) + '" alt="' + esc(m[1]) +
                  '"' + (m[1] ? ' title="' + esc(m[1]) + '"' : "") + ">";
        if (m[3]) {
          var size = attrs.size || (attrs.align === 'left' || attrs.align === 'right' ? 'medium' : 'auto');
          out += '<span role="figure"' + (validPageTarget(attrs.id) ? ' data-page-target="' + esc(attrs.id) + '"' : '') +
                 ' class="exam-figure exam-figure-' + size + ' exam-figure-' +
                 (attrs.align || 'center') + '">' + img +
                 (attrs.caption ? '<span class="exam-caption">' + esc(attrs.caption) + '</span>' : '') + '</span>';
        } else out += img;
        rem = rem.slice(m[0].length); continue;
      }
      // !!!!出典!!!!（右寄せ・グレー・小）
      if ((m = rem.match(/^!!!!([\s\S]+?)!!!!/))) {
        out += '<span class="cite">' + inline(m[1], footnotes, leadLine) + "</span>";
        rem = rem.slice(m[0].length); continue;
      }
      // ||||斜字||||
      if ((m = rem.match(/^\|\|\|\|([\s\S]+?)\|\|\|\|/))) {
        out += "<em>" + inline(m[1], footnotes, leadLine) + "</em>";
        rem = rem.slice(m[0].length); continue;
      }
      // ==語==:色
      if ((m = rem.match(/^==([^=]+)==:(\w+)/))) {
        var c = VALID_COLORS.indexOf(m[2]) >= 0 ? m[2] : "yellow";
        out += '<mark class="hl hl-' + c + '">' + inline(m[1], footnotes, leadLine) + "</mark>";
        rem = rem.slice(m[0].length); continue;
      }
      // ::内容::[:色]。語注の区切り :: を閉じタグと取り違えない。
      if (rem.slice(0, 2) === "::") {
        var close = 2;
        while (close < rem.length) {
          if (rem.slice(close, close + 2) === "##") {
            var note = rem.slice(close).match(/^##([^:#]+)::([^#]+)##/);
            if (note) { close += note[0].length; continue; }
          }
          if (rem.slice(close, close + 2) === "::") break;
          close++;
        }
        if (close > 2 && close < rem.length) {
          var suffix = rem.slice(close + 2).match(/^:(\w+)/);
          var color = suffix && VALID_COLORS.indexOf(suffix[1]) >= 0 ? suffix[1] : "yellow";
          out += '<mark class="hl hl-' + color + '">' + inline(rem.slice(2, close), footnotes, leadLine) + "</mark>";
          rem = rem.slice(close + 2 + (suffix ? suffix[0].length : 0)); continue;
        }
      }
      var unlabeledUnderline = rem[0] === "\uE17D";
      if (unlabeledUnderline) rem = rem.slice(1);
      // 色指定付きの旧ハイライトは上で処理し、二重下線へ変更しない。
      if ((m = rem.match(/^==([^=]+)==(?!:\w)/))) {
        out = appendUnderline(out, '<span class="double-underline">', inline(m[1], footnotes, leadLine), "</span>", unlabeledUnderline);
        rem = rem.slice(m[0].length); continue;
      }
      // __下線__
      if ((m = rem.match(/^__([^_]+)__/))) {
        // Slash-separated rearrangement words may wrap at token boundaries
        // without changing the stored text or introducing printable spaces.
        var arrangement = /^[(（][A-Za-z]+(?:\/[A-Za-z]+){2,}[)）]$/.test(m[1]);
        out = appendUnderline(out, "<u>", arrangement ? m[1].split("/").map(esc).join("/<wbr>") :
          inline(m[1], footnotes, leadLine), "</u>", unlabeledUnderline);
        rem = rem.slice(m[0].length); continue;
      }
      // Angle-bracket labels stay distinct from (1); only underline-adjacent labels are subscript.
      if ((m = rem.match(/^(?:<<[0-9]{1,2}>>|<[0-9]{1,2}>|〈[0-9]{1,2}〉|《[0-9]{1,2}》)/))) {
        var angleRest = rem.slice(m[0].length);
        var angleUnderline = /^[ \t]*(?===[^=]+==(?!:\w)|__[^_]+__|~~(?!~)[^~]+~~)/.test(angleRest);
        out += angleUnderline ? underlineMarkerHtml(m[0], false) : markerLabelHtml(m[0]);
        rem = angleUnderline ? angleRest.replace(/^[ \t]+/, '') : angleRest; continue;
      }
      // 旧形式の ~~1~~__word__ は数字を波線にせず下線部の番号とする。
      if ((m = rem.match(/^~~([0-9]{1,3})~~[ \t]*(?=__[^_]+__|==[^=]+==(?!:\w)|~~(?!~)[^~]+~~)/))) {
        out += underlineMarkerHtml(m[1], false);
        rem = rem.slice(m[0].length); continue;
      }
      // 下線・波線に隣接する番号・単独記号は下付き。旧 ~~(1)~~ 記法も解釈する。
      // 語内下線 c__o__st の c や ((5)) __th__ough の選択肢は番号にしない。
      if ((m = rem.match(/^(?:~~([（(][^~()（）]*[）)])~~|([（(][^()（）]*[）)])|[（(]{2}([^()（）]+)[）)]{2}|([0-9]{1,2}|[A-Za-zぁ-ゖァ-ヺ])(?=__|~~|==))[ \t]*(?===[^=]+==(?!:\w)|__[^_]+__|~~(?!~)[^~]+~~)/)) &&
          (!m[2] || isImplicitUnderlinedLabel(m[2])) &&
          // "the underlined part (2) __into Japanese__": (2) refers to the passage.
          !(m[2] && /[ \t]$/.test(m[0]) && /\bunderlined\s+part\s+$/i.test(out) &&
            /^__in(?:to)? (?:Japanese|English)__/i.test(rem.slice(m[0].length))) &&
          (!(m[3] || m[4]) || !/^(?:==[^=]+==|__[^_]+__|~~(?!~)[^~]+~~)[A-Za-z]/.test(rem.slice(m[0].length))) &&
          !(footnotes.phoneticWords && (m[3] || (m[4] && /^[a-z]$/.test(m[4]))) && /^__[A-Za-z]+__/.test(rem.slice(m[0].length)))) {
        var marker = m[1] || m[2];
        out += underlineMarkerHtml(m[3] || marker || m[4], !!m[3]);
        rem = rem.slice(m[0].length); continue;
      }
      // ~~~ の旧波線も既存データの表示用に保持する。
      if ((m = rem.match(/^~~~([^~]+)~~~/))) {
        out = appendUnderline(out, '<span class="wavy-underline">', inline(m[1], footnotes, leadLine), "</span>", unlabeledUnderline);
        rem = rem.slice(m[0].length); continue;
      }
      // ~~波線~~
      if ((m = rem.match(/^~~([^~]+)~~/))) {
        out = appendUnderline(out, '<span class="wavy-underline">', inline(m[1], footnotes, leadLine), "</span>", unlabeledUnderline);
        rem = rem.slice(m[0].length); continue;
      }
      // ^^上付き^^
      if ((m = rem.match(/^\^\^([^^]+)\^\^/))) {
        out += "<sup>" + esc(m[1]) + "</sup>";
        rem = rem.slice(m[0].length); continue;
      }
      // **太字**
      if ((m = rem.match(/^\*\*([^*]+)\*\*/))) {
        out += "<strong>" + inline(m[1], footnotes, leadLine) + "</strong>";
        rem = rem.slice(m[0].length); continue;
      }
      // Markdown single-star italics, without consuming standalone note markers.
      m = singleStarAt(rem, text.charAt(text.length - rem.length - 1));
      if (m) {
        out += "<em>" + inline(m[1], footnotes, leadLine) + "</em>";
        rem = rem.slice(m[0].length); continue;
      }
      // Parent/child/grandchild references also keep their level inline.
      var question = questionTag(rem);
      if (question) {
        out += questionBadge(question);
        rem = rem.slice(question.raw.length); continue;
      }
      // Do not reinterpret a suffix of malformed/unsupported brace runs.
      if ((m = rem.match(/^\{{2,}/))) {
        out += esc(m[0]); rem = rem.slice(m[0].length); continue;
      }
      // ((A)) / （（１）） 選択肢ラベル（半角・全角括弧の混在も許可）
      if ((m = rem.match(/^[（(]{2}([^()（）]+)[）)]{2}/))) {
        out += choiceLabelHtml(m[1], "choice-inline");
        rem = rem.slice(m[0].length); continue;
      }

      if ((footnotes.promptRefs || leadLine && footnotes.mergedPromptRefs) && /^[（(]/.test(rem)) {
        var promptRef = promptReferencesAt(rem, text.slice(Math.max(0, text.length - rem.length - 120), text.length - rem.length));
        if (promptRef) {
          out += promptRef.html;
          rem = rem.slice(promptRef.length); continue;
        }
      }

      // Short parenthesized labels use the same inner width outside underlines.
      // Keep prose, empty answer spaces and special ((choice)) notation intact.
      if ((m = romanRef && /^[（(]/.test(romanRef[0]) && bracketedRoman(romanRef[0], false) ? romanRef :
        rem.match(/^(?:\([A-Za-z0-9ぁ-ゖァ-ヺ]{1,2}\)|（[A-Za-z0-9ぁ-ゖァ-ヺ]{1,2}）)/))) {
        var followingParenthesis = rem.slice(m[0].length);
        var proseBeforeUnderline = !isImplicitUnderlinedLabel(m[0]) &&
          /^[ \t]*(?===[^=]+==(?!:\w)|__[^_]+__|~~(?!~)[^~]+~~)/.test(followingParenthesis);
        out += proseBeforeUnderline ? esc(m[0]) : markerLabelHtml(m[0]);
        rem = followingParenthesis; continue;
      }

      // プレーンテキスト（次の記法開始まで）
      var end = 1;
      while (end < rem.length) {
        var ch = rem[end];
        if ((footnotes.literalPrefix && rem.indexOf(footnotes.literalPrefix, end) === end) ||
            /^(?:https?:\/\/|ftp:\/\/|mailto:|www\.)/i.test(rem.slice(end))) break;
        if (footnotes.ipaCommentary && ch === "/" && rem[end + 1] === "/" &&
            !/[:/\p{Script=Latin}βθχφ\p{N}]/u.test(rem[end - 1])) break;
        // 文中の A__語__ / 1__語__ / 12__語__ も番号の直前で区切る。
        if (/[0-9]/.test(ch) && /[\s“‘"'(（【「『]/.test(rem[end - 1]) &&
            /^[0-9]{2}(?=__|~~|==)/.test(rem.slice(end))) break;
        if (/[A-Za-z0-9ぁ-ゖァ-ヺ]/.test(ch) && /[\s“‘"'(（【「『]/.test(rem[end - 1]) &&
            (rem.slice(end + 1, end + 3) === "==" || rem.slice(end + 1, end + 3) === "__" || rem.slice(end + 1, end + 3) === "~~")) break;
        if (ch === "\uE17D" || ch === "\uE176" || ch === "[" || ch === "［" || ch === "#" || ch === "=" || ch === "_" ||
            ch === ":" || ch === "~" || ch === "^" || ch === "{" || ch === "(" || ch === "（" || ch === "*" ||
            ch === "!" || ch === "|" || ch === "<" || ch === "〈" || ch === "《") break;
        end++;
      }
      var plain = dashPlainHtml(rem.slice(0, end), text.slice(0, text.length - rem.length), rem.slice(end));
      // 文末の . ? ! の後（閉じ引用符・閉じ括弧 ”’"')]）】」』 が続く場合も含む）に
      // 大文字、または開き引用符（“‘"' 等。次の文が引用符から始まる場合）が来る場合、
      // スペースを &nbsp;&nbsp; に広げる（例: ?” He / .) The / . “Quote”）
      // （. のときのみ、かつ閉じ記号が無いときのみ Dr. / Mr. / Mt. などの略語・イニシャルを除外）
      // "(" "[" で始まる場合（. (1) 等）はチャンクが分かれるためここでは扱えず、
      // 次のチャンクへ進む直前の maybeWidenTrailingSpace で別途処理する。
      plain = plain.replace(/([A-Za-z]*)([.?!])([”’"')\]）】」』]*)\s+(?=[A-Z“‘"'])/g, function (full, w, p, q) {
        if (p === "." && !q && ABBREV.test(w)) return full;
        return w + p + q + "&nbsp;&nbsp;";
      });
      out += plain;
      rem = rem.slice(end);
    }
    return out;
  }

  // ---- Markdown 風テーブル ----
  // 語注内とエスケープ済みのパイプは、splitRow と同様にセル区切りとみなさない。
  function hasTableSeparator(line) {
    return line.replace(/##([^:#]+)::([^#]+)##|\\\|/g, "").indexOf("|") >= 0;
  }
  // 区切り行か（パイプを含む `|---|:--:|` 等。本文の `----` と混同しないため
  // 必ずパイプを1つ以上含むことを条件にする）
  function isTableSep(line) {
    var t = line.trim();
    if (t.indexOf("|") < 0) return false;
    t = t.replace(/^\|/, "").replace(/\|$/, "");
    var cells = t.split("|");
    if (!cells.length) return false;
    return cells.every(function (c) { return /^\s*:?-+:?\s*$/.test(c); });
  }
  // 行をセル配列へ分割（`\|` はセル内のリテラルパイプとして扱う）
  function splitRow(line) {
    var t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    var cells = [], buf = "";
    for (var i = 0; i < t.length; i++) {
      if (t.slice(i, i + 2) === "##") {
        var note = t.slice(i).match(/^##([^:#]+)::([^#]+)##/);
        if (note) { buf += note[0]; i += note[0].length - 1; continue; }
      }
      if (t[i] === "\\" && t[i + 1] === "|") { buf += "|"; i++; continue; }
      if (t[i] === "|") { cells.push(buf.trim()); buf = ""; continue; }
      buf += t[i];
    }
    cells.push(buf.trim());
    return cells;
  }
  // Detect complete, compact four-option rows from their structure, not the
  // particular university or numbering convention. The first choice must
  // directly follow a label (not a sentence or an ordinary in-text reference).
  function fourChoicePrefix(prefix) {
    var heading = questionTag(prefix);
    var rest = heading ? prefix.slice(heading.raw.length).trim() : prefix;
    var explicit = /\[aligned-choices \/\]$/.test(rest);
    if (explicit) rest = rest.replace(/\s*\[aligned-choices \/\]$/, "").trim();
    var padded = rest.replace(/^@@\s*/, "");
    var boxed = /^(?:空[欄所]\s*)?(?:\[\[(?:[\uE170-\uE173\uE180\uE189])?[\p{L}\p{N}]{1,3}\]\]|[（(]\s*\[\[[\uE170\uE180][0-9０-９]{1,3}\]\]\s*[）)])$/u;
    var marked = boxed.test(padded);
    // Explicit semantic question tags can carry arbitrary labels. Reject only
    // malformed bracket pairs, and avoid interpreting a question stem as a label.
    if (heading) {
      var h = heading.label.trim(), openBrackets = "（(［[【〔〈《", closeBrackets = "）)］]】〕〉》", stack = [];
      for (var ch of h) {
        var opening = openBrackets.indexOf(ch), closing = closeBrackets.indexOf(ch);
        if (opening >= 0) stack.push(opening);
        if (closing >= 0 && stack.pop() !== closing) return null;
      }
      if (stack.length) return null;
      if (padded && !marked) return null;
      return { ref: padded, heading: heading, level: heading.level, explicit: explicit, legacy: false };
    }
    if (marked) return { ref: padded, heading: null, level: 1, explicit: explicit,
      legacy: /^空[欄所]/.test(padded) };
    // Other explicitly tagged labels and compact untagged numbering forms.
    // Preserve their original typography; they do not acquire a new badge.
    var tagLabel = /^(?:[（(]{2}[^()（）\[\]\r\n]{1,3}[）)]{2}|[①-⑳Ⓐ-Ⓩⓐ-ⓩ㋐-㋾]|\[label [^\]\r\n]+\/\]|\[ref(?: [^\]\r\n]+)?\][^\[\]\r\n]{1,24}\[\/ref\]|\[circled\][^\[\]\r\n]{1,3}\[\/circled\])$/u;
    var numberPrefix = /^(?:設問|小問|問|空欄|空所|番号|Question|Part|Section|Item|Q\.?|No\.)\s*/i;
    var plain = padded.normalize("NFKC").trim().replace(numberPrefix, "");
    var delimiters = plain.match(/^([([{【〔〈《])(.+)([)\]}】〕〉》])(?:[:.])?$/u);
    if (delimiters && "([{【〔〈《".indexOf(delimiters[1]) === ")]}】〕〉》".indexOf(delimiters[3])) plain = delimiters[2].replace(numberPrefix, "");
    else plain = plain.replace(/[.):：．]$/, "");
    var label = /^(?:(?:[0-9]+|[A-Za-z]|[IVXLCDMivxlcdm]{1,6}|[ぁ-ゖァ-ヺ一二三四五六七八九十])(?:[-.][0-9A-Za-z]+|[A-Za-z][0-9]+|[0-9]+[A-Za-z])?|[A-Za-z][0-9]{1,3}|[0-9]{1,3}[A-Za-z]|[①-⑳㉑-㉟㊱-㊿Ⓐ-Ⓩⓐ-ⓩ㋐-㋾])$/u;
    if (!tagLabel.test(padded) && !(padded.length <= 24 && label.test(plain)) && !(explicit && padded && padded.length <= 24)) return null;
    return {ref: padded, heading: null, level: 1, explicit: explicit, legacy: false };
  }
  function blankChoiceRow(line) {
    var text = line.trim(), marker = /(^|(?<=[ \t\u3000\]})）]))(?:[（(]{2}([^()（）\[\]\r\n]{1,8})[）)]{2}|([①②③④ⒶⒷⒸⒹⓐⓑⓒⓓ㋐㋑㋒㋓]))[ \t\u3000]+/gu;
    var matches = [], m;
    while ((m = marker.exec(text))) matches.push({index: m.index, end: marker.lastIndex, label: m[2] || m[3].normalize("NFKC")});
    if (matches.length !== 4 && matches.length !== 5) return null;
    var labels = [], choices = [], prev = null, prefix = null;
    if (matches[0].index === 0 && matches.length === 5) {
      // A circled number can itself be the row label. The following complete
      // sequence makes this unambiguous without changing the numbered marker.
      prefix = fourChoicePrefix(text.slice(0, matches[0].end).trim());
      matches.shift();
    } else {
      prefix = fourChoicePrefix(text.slice(0, matches[0].index).trim());
    }
    if (!prefix || matches.length !== 4) return null;
    matches.forEach(function(match) {
      if (prev !== null) choices.push(text.slice(prev, match.index).trim());
      labels.push(match.label);
      prev = match.end;
    });
    if (!prefix || labels.length !== 4) return null;
    var sequence = labels.map(function (v) { return v.normalize("NFKC").toUpperCase(); }).join("");
    var romanSequence = labels.map(function(v){return v.normalize("NFKC").toUpperCase();}).join(",") === "I,II,III,IV";
    if (!/^(1234|ABCD|アイウエ|あいうえ)$/.test(sequence) && !romanSequence) return null;
    choices.push(text.slice(prev).trim());
    // Error-identification prose has four inline labels attached to underlined
    // spans, not four separate options. A heading followed by the first label
    // can otherwise look exactly like a compact four-choice row. Keep its
    // sentence flow; explicit aligned-choices still permits intentional lists.
    if (!prefix.explicit && choices.every(function (choice) {
      return /^(?:\uE17D)?(?:__[^_]+__|==[^=]+==|~~[^~]+~~|\[underlined(?:\s|\]))/.test(choice);
    })) return null;
    if (choices.some(function (choice) { return !choice ||
      /\(\([^()]+\)\)|[①②③④ⒶⒷⒸⒹⓐⓑⓒⓓ㋐㋑㋒㋓]/u.test(choice); })) return null;
    prefix.labels = labels;
    prefix.choices = choices;
    return prefix;
  }
  // A complete four-choice row may be stored with hard line breaks between
  // choices. Join only consecutive explicit choice lines, never prose or a
  // fifth option. No source text is rewritten or re-numbered.
  function blankChoiceRowAt(lines, start) {
    var text = lines[start].trim(), row = blankChoiceRow(text), end = start + 1;
    var leading = /^(?:[（(]{2}[^()（）\[\]\r\n]{1,8}[）)]{2}|[①-⑳Ⓐ-Ⓩⓐ-ⓩ㋐-㋾])[ \t\u3000]+/u;
    function nextNonempty(i) {
      while (i < lines.length && !lines[i].trim()) i++;
      return i;
    }
    function continuation(i) {
      if (i >= lines.length) return false;
      var line = lines[i].trim(), first = leading.exec(line);
      return !!first && !leading.test(line.slice(first[0].length)) && !blankChoiceRow(line);
    }
    if (row) return continuation(nextNonempty(end)) ? null : {row:row,end:end};
    var first = /(^|(?<=[ \t\u3000\]})）]))(?:[（(]{2}[^()（）\[\]\r\n]{1,8}[）)]{2}|[①-⑳Ⓐ-Ⓩⓐ-ⓩ㋐-㋾])[ \t\u3000]+/u.exec(text);
    // The first line must be the row's semantic label, optionally followed by
    // one or more options. Ordinary question stems and wrapped prose stay put.
    var candidate = first ? text.slice(0,first.index).trim() : text;
    if (first && first.index === 0 && leading.test(text.slice(first[0].length))) candidate = first[0].trim();
    if (!fourChoicePrefix(candidate)) return null;
    for (var count=0; count<4; count++) {
      var next = nextNonempty(end);
      if (!continuation(next)) return null;
      text += " " + lines[next].trim();
      end = next + 1;
      row = blankChoiceRow(text);
      if (row) {
        if (continuation(nextNonempty(end))) return null;
        row.multiline = true;
        return {row:row,end:end};
      }
    }
    return null;
  }
  // A question stem and its four options may be separate paragraphs/lines.
  // Only a complete sequence in a semantic question context qualifies. Keep
  // the original stem, hierarchy and ordinary choice-label rendering unchanged.
  function standaloneFourChoiceAt(lines, start) {
    var leading = /^(?:[（(]{2}[^()（）\[\]\r\n]{1,8}[）)]{2}|[①-⑳Ⓐ-Ⓩⓐ-ⓩ㋐-㋾])[ \t\u3000]+/u;
    if (!leading.test(lines[start].trim())) return null;
    var stemFound = false, preceding = 0;
    for (var at = start - 1; at >= 0 && preceding < 12; at--) {
      var previous = lines[at].trim();
      if (!previous) continue;
      if (questionTag(previous)) { stemFound = true; break; }
      // Do not attach a later list to a question across another choice run,
      // a layout/section boundary, a rule, a table or a named note.
      if (leading.test(previous) || /^\{\{|^\[\/?(?:boxed|dialogue|chat|message|table|columns?|word-bank|heading|break|divider|notes)\b|^\|+|^----|^##->/.test(previous)) break;
      preceding++;
    }
    if (!stemFound) return null;
    var text = "", end = start;
    while (end < lines.length) {
      var next = end;
      while (next < lines.length && !lines[next].trim()) next++;
      if (next >= lines.length || !leading.test(lines[next].trim())) break;
      text += (text ? " " : "") + lines[next].trim();
      end = next + 1;
      var parsed = blankChoiceRow("{{問1}} " + text);
      if (!parsed) {
        if (end - start > 24) return null;
        continue;
      }
      // A fifth choice (even on its own later paragraph) is not a four-choice
      // item. Nor is an unmarked continuation of choice four.
      var following = end;
      while (following < lines.length && !lines[following].trim()) following++;
      if (following < lines.length && leading.test(lines[following].trim())) return null;
      if (following === end && following < lines.length &&
          !questionTag(lines[following].trim()) &&
          !/^\{\{|^\[\/?(?:boxed|dialogue|chat|message|table|columns?|word-bank|heading|break|divider|notes)\b|^----|^##->/.test(lines[following].trim())) return null;
      return { row: parsed, end: end };
    }
    return null;
  }
  function choiceLabelWidth(row) {
    if (row.legacy) return 5.4;
    var ref = row.ref, heading = row.heading;
    var width = heading ? Array.from(questionLabel(heading.label)).reduce(function(total, c){
      return total + (/\s/.test(c) ? .35 : /[\x21-\x7e]/.test(c) ? .58 : 1);
    }, heading.outline ? .6 : 0) : 0;
    if (heading && heading.markLook) width = 3.1;
    if (ref) {
      var badge = /^\[\[[\uE170\uE180]/.test(ref) || /^[（(]\s*\[\[[\uE170\uE180]/.test(ref);
      var refWidth = badge ? (/^[（(]/.test(ref) ? 4.2 : 3.1) :
        /^\[\[/.test(ref) ? 3.4 : Array.from(questionLabel(ref.replace(/\[label value="([^"]+)"\/\]/g, "$1").replace(/\[[^\]]+\]/g, "") || "AAA")).reduce(function(total,c){
          return total + (/\s/.test(c) ? .35 : /[\x21-\x7e]/.test(c) ? .58 : 1);
        },.5);
      width += refWidth + (heading ? .4 : 0);
    }
    return Math.max(3, Math.ceil((width + .15)*10)/10);
  }

  // セル全体が ((1)) から順に続く選択肢一覧のときだけ、個別に組版する。
  function tableChoices(txt) {
    var re = /(^|[ \t\u3000]+)\(\(([1-9])\)\)[ \t\u3000]+/g;
    var parts = [], m, last = null;
    while ((m = re.exec(txt)) !== null) {
      if ((!last && m.index !== 0) || Number(m[2]) !== parts.length + (last ? 2 : 1)) return null;
      if (last) parts.push({ number: last.number, text: txt.slice(last.end, m.index).trim() });
      last = { number: m[2], end: re.lastIndex };
    }
    if (!last) return null;
    parts.push({ number: last.number, text: txt.slice(last.end).trim() });
    return parts.length >= 2 && parts.every(function (choice) {
      return choice.text && !/\(\([0-9]+\)\)/.test(choice.text);
    }) ? parts : null;
  }

  // lines[start] をヘッダ、lines[start+1] を区切り行とする表を描画。
  // 返り値 next は表の次に処理すべき行インデックス。
  function renderTable(lines, start, footnotes, borders, width, widths, choiceColumns, padding) {
    var headers = splitRow(lines[start]);
    var aligns = splitRow(lines[start + 1]).map(function (c) {
      var l = c.charAt(0) === ":", r = c.charAt(c.length - 1) === ":";
      return l && r ? "center" : r ? "right" : l ? "left" : "";
    });
    var bodies = [], idx = start + 2;
    for (; idx < lines.length; idx++) {
      var lt = lines[idx].trim();
      if (lt === "" || !hasTableSeparator(lt)) break;
      bodies.push(splitRow(lines[idx]));
    }
    var optionColumns = headers.map(function (_, ci) {
      var rows = bodies.map(function (row) { return tableChoices(row[ci] || ""); });
      if (!rows.length || !rows.every(function (choices) {
        return choices && choices.length === rows[0].length;
      })) return null;
      var compact = rows.every(function (choices) {
        return choices.every(function (choice) { return /^[A-Za-z0-9 -]{1,12}$/.test(choice.text); });
      });
      return { rows: rows, compact: compact };
    });
    var singleChoiceColumn = optionColumns.filter(Boolean).length === 1;
    function cell(tag, txt, al, column, ri) {
      var format = al ? "text-align:" + al : "";
      if (width || widths) format += (format ? ";" : "") + "overflow-wrap:anywhere";
      if (padding === "compact") format += (format ? ";" : "") + "padding:.24em .4em";
      var attrs = format ? ' style="' + format + '"' : "";
      if (!column || tag !== "td") return "<" + tag + attrs + ">" +
             inline(txt || "", footnotes) + "</" + tag + ">";
      var choices = column.rows[ri].map(function (choice) {
        return '<span class="exam-table-choice">' + inline("((" + choice.number + "))", footnotes) +
               '<span class="exam-table-choice-text">' + inline(choice.text, footnotes) + "</span></span>";
      }).join("");
      return '<td class="exam-table-choice-cell"' + attrs + '><div class="exam-table-choice-width">' +
             '<div class="exam-table-choice-grid' + (column.compact && !choiceColumns ? " is-compact" : "") +
             '"' + (choiceColumns === "1" ? ' style="grid-template-columns:minmax(0,1fr)"' : '') +
             '>' + choices + "</div></div></td>";
    }
    var h = '<div class="exam-table-wrap"><table class="exam-table' +
            (borders ? " exam-table-tagged exam-table-borders-" + borders : "") +
            (singleChoiceColumn ? ' exam-table-has-choice-column' : '') + '"';
    if (width || widths) {
      h += ' style="width:' + (width || "100%") + ';min-width:0' + (widths ? ';table-layout:fixed' : ';table-layout:auto') + '"';
    }
    h += '>';
    if (widths) {
      var weights = widths.split(":").map(Number);
      var total = weights.reduce(function (sum, weight) { return sum + weight; }, 0);
      h += "<colgroup>" + weights.map(function (weight) {
        return '<col style="width:' + (100 * weight / total).toFixed(6) + '%">';
      }).join("") + "</colgroup>";
    }
    h += '<thead><tr>';
    headers.forEach(function (c, ci) { h += cell("th", c, aligns[ci]); });
    h += "</tr></thead><tbody>";
    bodies.forEach(function (row, ri) {
      h += "<tr>";
      for (var ci = 0; ci < headers.length; ci++) {
        h += cell("td", row[ci] != null ? row[ci] : "", aligns[ci], singleChoiceColumn && optionColumns[ci], ri);
      }
      h += "</tr>";
    });
    h += "</tbody></table></div>";
    return { html: h, next: idx };
  }

  // 発話行の先頭にある話者ラベル。一般的な設問見出しは除外する。
  // 名前のイニシャルと、Q (Full Name) の初出表記を受け付ける。
  // 複数大文字の略称や Question/Answer は、明示されたインタビューの
  // 複数の Q: 発話と、氏名から作られる略称（または A:）がある時だけ扱う。
  var SPEAKER = /^(?!(?:Question|Answer|Note|Example|Source|Instructions|Directions|Explanation)[ \t]*[:：])((?:TV Anchor|[A-Z]|(?:Mr|Mrs|Ms|Dr|Prof)\.(?:\s+[A-Z][a-z]+)?|(?:[A-Z]\.\s+){1,3}[A-Z][a-z]+|[A-Z][a-z]+(?:\s+(?:[A-Z][a-z]+|[A-Z]|\d+)){0,3})(?:\s+\((?:[A-Z]\.\s+|[A-Z][a-z]+\s+){0,3}[A-Z][a-z]+\))?)([ \t]*[:：])/;

  function interviewSpeakers(lines) {
    var text = lines.join("\n");
    var aliases = {};
    if (!/(?:次の|以下の)(?:インタビュー|会話文)|\b(?:In this|the following) interview\b/i.test(text) ||
        lines.filter(function (line) { return /^Q[ \t]*[:：]\s/.test(line.trim()); }).length < 2) return aliases;
    lines.forEach(function (line) {
      var name = line.trim().match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})[ \t]*[:：]\s/);
      if (name) {
        var alias = name[1].split(/\s+/).map(function (part) { return part[0]; }).join("");
        if (lines.filter(function (candidate) { return new RegExp("^" + alias + "[ \t]*[:：]\\s").test(candidate.trim()); }).length >= 2) aliases[alias] = true;
      }
    });
    if (aliases && (Object.keys(aliases).length || lines.filter(function (line) { return /^A[ \t]*[:：]\s/.test(line.trim()); }).length >= 2)) {
      aliases.Question = true;
      aliases.Answer = true;
    }
    return aliases;
  }

  // 全訳だけを単独で推測せず、同じ大問の本文・問題の話者を根拠にする。
  function sourceDialogueLabels(source) {
    var labels = Object.create(null);
    mergeLeadSections(parseSections(source || "")).forEach(function (sec) {
      if (sec.type !== "本文" && sec.type !== "問題" && !/^[ア-ン]$/.test(sec.type)) return;
      var lines = sec.text.split("\n"), aliases = interviewSpeakers(lines);
      lines.forEach(function (line) {
        var trimmed = line.trim().replace(/^@@\s*/, "");
        var bold = trimmed.match(/^\*\*([^*]+[:：])\*\*/);
        if (bold) trimmed = bold[1];
        var m = trimmed.match(SPEAKER);
        if (m) labels[m[1]] = true;
        else {
          m = trimmed.match(/^([A-Z]{2,4}|Question|Answer)([ \t]*[:：])/);
          if (m && (aliases[m[1]] || bold)) labels[m[1]] = true;
        }
      });
    });
    return Object.keys(labels).length >= 2 ? labels : {};
  }

  function translatedSpeaker(line, labels) {
    if (Object.keys(labels).length < 2) return null;
    var prefix = line.match(/^[（(][ア-ン][）)]\s*/);
    var m = (prefix ? line.slice(prefix[0].length) : line).match(/^([^:：]{1,60})([:：])/);
    if (m && prefix) { m[0] = prefix[0] + m[0]; m.prefix = prefix[0]; }
    if (!m) return null;
    var name = m[1].trim();
    if (labels[name]) return m;
    if (/^(?:注|注記|例|出典|問題|設問|解答|解説|ポイント|テーマ|タイトル|ヒント|まとめ)$/.test(name)) return null;
    // カタカナ氏名（イニシャル・中点・姓の区切りも保持）。普通の文章は一致させない。
    var roleSources = {
      "女性": ["Woman", "Female"], "男性": ["Man", "Male"],
      "医師": ["Doctor", "Dr."], "患者": ["Patient"], "先生": ["Teacher"],
      "女性レポーター": ["Female Reporter"], "男性レポーター": ["Male Reporter"],
      "テレビキャスター": ["TV Anchor", "Television Anchor", "Anchor", "Newscaster"]
    };
    if (Array.isArray(roleSources[name]) && roleSources[name].some(function (source) { return labels[source]; })) return m;
    var named = name.match(/^((?:[A-Z]\.\s*){0,3}[ァ-ヶー]{2,}(?:[・＝=\s][ァ-ヶー]{2,})*)(教授|医師|博士|氏|先生)?(?:[（(]以下[A-Z]{1,4}[）)])?$/);
    if (named) {
      var titleSources = { "教授": /^(?:Prof\.|Professor)(?:\s|$)/, "医師": /^(?:Dr\.|Doctor)(?:\s|$)/,
        "博士": /^(?:Dr\.|Doctor)(?:\s|$)/, "氏": /^(?:Mr\.|Mrs\.|Ms\.)(?:\s|$)/, "先生": /^(?:Prof\.|Professor|Teacher|Dr\.)(?:\s|$)/ };
      if (!named[2] || Object.keys(labels).some(function (label) { return titleSources[named[2]].test(label); })) return m;
    }
    if (name === "教授" && (labels.Professor || labels["Prof."])) return m;
    if (/^(?:学生|生徒)$/.test(name) && labels.Student) return m;
    if (name === "司会者" && (labels.Host || labels.Moderator || labels.Interviewer)) return m;
    if (/^(?:問|質問)$/.test(name) && (labels.Q || labels.Question)) return m;
    if (/^(?:答|回答)$/.test(name) && (labels.A || labels.Answer)) return m;
    return null;
  }

  // テキスト全体 → { html, footnotes }
  // 段落先頭の [1] [2] は全セクションで段落番号バッジに変換する。
  // opts.paraNum=true（本文・和訳セクション）のときは、さらにバッジの無い段落先頭に字下げを付ける。
  // opts.zenyaku=true（全訳セクション）のとき、段落番号・《…》見出しの無い段落を字下げする。
  function answerLinesHtml(rows, tagged, countWords) {
    if (!Number.isInteger(rows) || rows < 1 || rows > 100) return "";
    var counted = tagged && countWords === true;
    var line = '<div class="print-writing-line"></div>';
    // Avoid leaving an isolated line with the total box on a new sheet.
    var tail = counted ? Math.min(rows, 3) : 0;
    var end = counted ? '<div class="print-writing-end">' + line.repeat(tail) +
      '<div class="print-answer-word-count"></div></div>' : "";
    return '<div class="print-writing-space' + (tagged ? ' print-writing-space-tagged' : '') +
      '"' + (counted ? ' data-count-words' : '') +
      ' role="img" aria-label="' + (tagged ? '' : '英作文の') + '解答欄（' + rows + '行）' +
      (counted ? '・総語数欄' : '') + '">' + line.repeat(rows - tail) + end + '</div>';
  }

  function answerBoxHtml(minimum, maximum, mode, adjacentRef) {
    var description = minimum === maximum ? maximum + "字" : minimum + "〜" + maximum + "字";
    var h = '<div class="print-writing-space print-writing-space-tagged' + (adjacentRef ? ' print-writing-space-after-ref' : '') + '" data-print-answer-box="' + mode +
      '" role="img" aria-label="解答欄（' + description + '）">';
    var lastLen = maximum % 20;
    var lastStart = maximum - (lastLen || 20);
    for (var n = 1; n <= maximum; n++) {
      if ((n - 1) % 20 === 0) {
        h += '<div class="print-answer-box-row"' +
          (n === 1 ? ' data-answer-box-start' : '') +
          (n > lastStart ? ' data-answer-box-end' : '') + '>';
      }
      // Exposed bottom edges on the full row before a shorter final row.
      var step = lastLen && n > lastStart - 20 + lastLen && n <= lastStart;
      h += '<div class="print-answer-box-cell"' + (step ? ' data-answer-box-step' : '') + '>';
      if (n === minimum || n === maximum) h += '<span class="print-answer-box-count">' + n + '</span>';
      h += '</div>';
      if (n % 20 === 0 || n === maximum) h += '</div>';
    }
    return h + '</div>';
  }

  // The typographic quotes are canonical; accept ASCII input from keyboards.
  var SEC_PARAGRAPH_PREFIX = /^\[paragraph[ \t]+type[ \t]*=[ \t]*(?:“sec”|"sec")\]([1-9]\d{0,2})\[\/paragraph\][ \t\u3000]+(?=\S)/;

  // Check logical lines before wrapping. Keep explicit markup and fragments intact.
  function isBodyTitle(text, translation) {
    // An explicit translation heading may itself be a question.
    if (translation) {
      if (/^《[^《》]+》$/.test(text) && /\p{L}/u.test(text)) return true;
      // A reported quotation may end without a full stop. Normalization
      // represents an underline enclosing the quoted words with __.
      if (/[、，]\s*(?:\uE17D?__)?(?:「.+」|『.+』)(?:__)?$/.test(text)) return false;
      if (/^《|^[「『]|^（[0-9０-９A-Za-z]+）|^.{1,15}[:：]/u.test(text)) return false;
    }
    return /\p{L}/u.test(text) && !/[.。．!?！？…\[\]{}|\uE000]|##|\(\(|（（/.test(text)
      && !/[,，、;；]$|^(?:\([A-Za-z0-9]+\)|[A-Za-z0-9]+\))\s/.test(text);
  }

  // Only an explicit whole-line heading may turn a sec paragraph into a title.
  function secParagraphHtml(label, body, modifier, footnotes) {
    var heading = /^\[heading\]([^\[\]]+)\[\/heading\]$/.exec(body.trim());
    var title = heading && heading[1].trim();
    return {
      html: '<span class="blk sec-paragraph' + modifier + (title
        ? ' body-title" role="heading" aria-level="4">'
        : '">') + '<strong class="sec-paragraph-label">sec ' + esc(referenceLabelWidth(label)) + '</strong>' +
        (title ? '<b>' + inline(title, footnotes) + '</b>' : inline(body, footnotes)) + '</span>',
      heading: !!title
    };
  }

  // A document is one flowing frame. Only each heading and its next text
  // row stay together; the full document must be able to span pages.
  function boxedDocumentHtml(lines, footnotes) {
    var html = "", headingRun = "", gap = false;
    function flush(next) {
      if (headingRun) {
        html += '<div class="exam-boxed-document-lead">' + headingRun + next + "</div>";
        headingRun = "";
      } else html += next;
    }
    lines.forEach(function (line) {
      var row = line.trim();
      if (!row) { gap = true; return; }
      var heading = /^\[heading( align="center")?(?: marker="(arrow|triangle)")?\]([\s\S]+)\[\/heading\]$/.exec(row);
      var spaced = gap ? " exam-boxed-document-gap" : "";
      gap = false;
      if (heading) {
        var marker = heading[2] ? '<span aria-hidden="true" class="exam-boxed-document-marker">' +
          (heading[2] === "arrow" ? "➢" : "▶") + "</span>" : "";
        headingRun += '<div class="exam-boxed-document-heading' + spaced +
          (heading[1] ? ' exam-boxed-document-title' : '') +
          (marker ? ' exam-boxed-document-marked' : '') +
          '" role="heading" aria-level="' + (heading[1] ? "4" : "5") + '">' +
          marker + '<span>' + inline(heading[3], footnotes) + "</span></div>";
      } else {
        flush('<p class="exam-boxed-document-text' + spaced + '">' + inline(row, footnotes) + "</p>");
      }
    });
    flush("");
    return '<div class="exam-boxed-passage exam-boxed-document">' + html + "</div>";
  }

  function bracketParagraphLabelHtml(label, inlineLabel) {
    var value = romanGlyph(label, true) || referenceLabelWidth(label);
    return '<span class="para-label-bracket' + (inlineLabel ? ' para-label-bracket-inline' : '') + '">[' + esc(value) + ']</span>';
  }

  function colonParagraphLabelHtml(label, mode, inlineLabel) {
    return '<strong class="para-label-colon' + (inlineLabel ? ' para-ref-inline' : '') + '">' + (mode === "pcolon" ? "P" : "") + esc(referenceLabelWidth(label)) + ':</strong>';
  }

  function labelledParagraphHtml(label, mode, hanging, body) {
    // Keep the original inline space and flush-left wrap for a plain P1: lead.
    if ((mode === "pcolon" || mode === "colon") && !hanging) {
      return '<span class="blk">' + colonParagraphLabelHtml(label, mode) + ' ' + body + '</span>';
    }
    return '<span class="blk labelled-paragraph' + (hanging ? '' : ' paragraph-no-hang') + '">' +
      paragraphLabelHtml(label, mode) + body + '</span>';
  }

  function paragraphLabelContentHtml(label, mode, inlineLabel) {
    if (mode === "sec") return '<strong class="sec-paragraph-label' + (inlineLabel ? ' para-ref-inline' : '') + '">sec ' + esc(referenceLabelWidth(label)) + '</strong>';
    return mode === "pcolon" || mode === "colon"
      ? colonParagraphLabelHtml(label, mode, inlineLabel)
      : mode === "bracket"
      ? bracketParagraphLabelHtml(label, inlineLabel)
      : '<span class="para-badge' + (inlineLabel ? ' para-ref-inline' : '') + '">' + esc(referenceLabelWidth(label)) + '</span>';
  }

  function paragraphLabelHtml(label, mode) {
    return '<span class="paragraph-label-column">' + paragraphLabelContentHtml(label, mode, false) + '</span>';
  }

  function render(text, opts) {
    var paraNum = opts && opts.paraNum;
    var footnotes = [];
    footnotes.namedNotes = Object.create(null);
    footnotes.warnings = [];
    var grids = new Map();
    var source = normalizeTags(text, footnotes.warnings, false, grids);
    // 発音問題の単語は t__oe__ のように語末まで下線が続く。
    // 通常の裸小文字ラベルと区別するため、明示オプションか原本の指示文で判定する。
    footnotes.ipaCommentary = !!(opts && opts.commentary);
    footnotes.promptRefs = !!(opts && isPromptSection(opts.section));
    footnotes.mergedPromptRefs = !!(opts && opts.section === "本文");
    footnotes.phoneticWords = !!(opts && opts.phoneticWords) || /下線部の発音/.test(source);
    footnotes.literalPrefix = "\uE000";
    while (source.indexOf(footnotes.literalPrefix) >= 0) footnotes.literalPrefix += "\uE000";
    footnotes.literals = [];
    footnotes.lineBreaks = {};
    footnotes.freeNotes = {};
    function protectLiteral(literal) {
      footnotes.literals.forEach(function (previous, index) {
        literal = literal.split(footnotes.literalPrefix + index + "\uE001").join(previous);
      });
      return footnotes.literalPrefix + (footnotes.literals.push(literal) - 1) + "\uE001";
    }
    // Link destinations can contain balanced/escaped parentheses. Mask complete
    // links before tokenizing HTML/code so nested literals cannot leak tokens.
    function protectLinks(input) {
    var linkStart = /(?<!!)\[[^\]\n]*\]\(/g, link, lastLink = 0, linked = "";
    while ((link = linkStart.exec(input))) {
      // A validated self-closing label before ordinary parentheses is not a Markdown link.
      if (link[0] === "[ref](" && /^[^\[\]\r\n]{1,22}\)\[\/ref\]/.test(input.slice(linkStart.lastIndex))) continue;
      if (link[0] === "[/ref](" && /\[ref(?: type="(?:paragraph|blank)" mode="(?:boxed|bracket|parenthesis|pcolon|colon|sec)")?\][^\[\]\r\n]{1,24}$/.test(input.slice(0, link.index))) continue;
      if (/^\[label value="(?:[A-Za-z]{1,4}|[0-9]{1,3})"\/\]\($/.test(link[0])) continue;
      if (/^\[\/question-(?:outline|inverse)\]\($/.test(link[0])) continue;
      if (/^\[underlined-(?:gothic-)?label\]\($/.test(link[0]) &&
          /^[^\[\]\r\n]*\[\/underlined-(?:gothic-)?label\]/.test(input.slice(linkStart.lastIndex))) continue;
      if (/^\[\/underlined-(?:gothic-)?label\]\($/.test(link[0]) &&
          /\[underlined-(?:gothic-)?label\][^\[\]\r\n]+$/.test(input.slice(0, link.index))) continue;
      if (link[0] === "[gothic](" && /^[^\r\n]*\[\/gothic\]/.test(input.slice(linkStart.lastIndex))) continue;
      // A paired gothic close followed by a parenthetical is not a Markdown link.
      if (link[0] === "[/gothic](") {
        var gothicOpen = input.lastIndexOf("[gothic]", link.index);
        var gothicBody = gothicOpen < 0 ? "" : input.slice(gothicOpen + "[gothic]".length, link.index);
        if (gothicBody.trim() && !/[\r\n]|\[\/?gothic(?:[ \t]|\])/.test(gothicBody)) continue;
      }
      // A complete subscript such as [subscript](12)[/subscript] looks
      // like a Markdown link. Keep the paired tag intact for inline().
      if (link[0] === "[subscript](" &&
          /^[^\[\]\r\n]*\[\/subscript\]/.test(input.slice(linkStart.lastIndex))) continue;
      if (link[0] === "[/subscript](" &&
          /\[subscript\][^\[\]\r\n]+$/.test(input.slice(0, link.index))) continue;
      var depth = 1, pos = link.index + link[0].length, quote = "", angle = false;
      for (; pos < input.length && input[pos] !== "\n"; pos++) {
        if (input[pos] === "\\") { pos++; continue; }
        if (quote) { if (input[pos] === quote) quote = ""; continue; }
        if (angle) { if (input[pos] === ">") angle = false; continue; }
        if ((input[pos] === '"' || input[pos] === "'") && /\s/.test(input[pos - 1])) {
          quote = input[pos]; continue;
        }
        if (input[pos] === "<" && (pos === link.index + link[0].length || /\s/.test(input[pos - 1]))) {
          angle = true; continue;
        }
        if (input[pos] === "(") depth++;
        if (input[pos] === ")" && --depth === 0) break;
      }
      if (depth !== 0) continue;
      linked += input.slice(lastLink, link.index) + protectLiteral(input.slice(link.index, pos + 1));
      lastLink = pos + 1;
      linkStart.lastIndex = lastLink;
    }
    return linked + input.slice(lastLink);
    }
    source = protectLinks(source);
    // Preserve comments, HTML, fenced/inline code and escaped hyphens verbatim.
    // Quoted attributes may contain > without terminating an HTML tag.
    // Tokens are local to this render; saved source and strip() remain unchanged.
    function protectSourceLiteral(literal) {
      if (/^<br[ \t]*\/?>$/i.test(literal)) footnotes.lineBreaks[footnotes.literals.length] = true;
      return protectLiteral(literal);
    }
    source = source.replace(literalPattern(true), function (literal) {
      if (isFreeNote(literal)) footnotes.freeNotes[footnotes.literals.length] = true;
      return protectSourceLiteral(literal);
    });
    var lines = source.split("\n");
    var interviewAliases = interviewSpeakers(lines);
    var translationLabels = opts && opts.zenyaku ? sourceDialogueLabels(opts.dialogueSource) : {};
    var html = "", questionGroups = [];
    function closeQuestionGroups(level) {
      while (questionGroups.length && questionGroups[questionGroups.length - 1] >= level) {
        html += "</div>"; questionGroups.pop();
      }
    }
    // Commentary uses one source/render scope (including named notes) while
    // keeping all lines of an explanation inside its numbered entry.
    var commentaryOpen = false, commentaryWidths = {}, commentaryEntries = [];
    function closeCommentaryEntry() {
      if (commentaryOpen) { html += "</div></div>"; commentaryOpen = false; }
    }
    function startCommentaryEntry(badge, level, rest, allowPair, question) {
      closeCommentaryEntry();
      closeQuestionGroups(1);
      // Keep a question and its single mark in the label gutter. Only a
      // complete pair on its own line qualifies, never inline references.
      var pair = allowPair && rest.match(/^\[\[([\uE170\uE180][0-9０-９]{1,3})\]\]$/);
      if (pair) {
        badge += blankHtml(pair[1]);
        rest = "";
      }
      // Keep the normal gutter compact, but reserve room for unusually wide
      // numbered badges without changing block flow or child indentation.
      var width = question && !question.inverse ? Array.from(questionLabel(question.label)).reduce(function (sum, char) {
        return sum + (/\s/.test(char) ? (char === "\u3000" ? 1.1 : .35) : /[\x21-\x7e]/.test(char) ? .65 : 1.1);
      }, question.outline ? .42 : 0) : 0;
      var gutter = pair ? " exam-commentary-pair" : width > 5.1 ? " exam-commentary-widest" :
        width > 4 ? " exam-commentary-wider" : width > 2.95 ? " exam-commentary-wide" : "";
      // Reserve one full-width character beyond the widest label at this depth.
      // Use the Kosugi half/full-width metrics and retain block flow for print.
      var markFrames = question && question.markLook || !question && /class="mark-number"/.test(badge) ? 1 : 0;
      var labelWidth = markFrames ? 2.52 : question && (question.inverse || question.outline && /^(?:[A-Za-z0-9]|[0-9]{2})$/.test(question.label))
        ? 1.1 : question ? Array.from(questionLabel(question.label)).reduce(function (sum, char) {
          return sum + (/[\x20-\x7e]/.test(char) ? .5 : 1);
        }, question.outline ? .5 : 0) : 1.8;
      if (pair) { labelWidth += 2.52 + .35; markFrames++; }
      var widths = commentaryWidths[level] || (commentaryWidths[level] = {});
      widths[markFrames] = Math.max(widths[markFrames] || 0, labelWidth);
      commentaryEntries.push({ offset: html.length, level: level });
      html += '<div class="exam-commentary-entry exam-commentary-level-' + level + gutter + '">' +
        '<div class="exam-commentary-label">' + badge + '</div><div class="exam-commentary-body">';
      commentaryOpen = true;
      if (rest) html += '<span class="blk">' + inline(rest, footnotes) + '</span>';
      else while (i + 1 < lines.length && !lines[i + 1].trim()) i++;
      paraStart = !rest;
    }
    var placements = [];
    function noteList(notes) {
      if (!notes.length) return "";
      var result = '<div class="footnote-section"><ol>';
      notes.forEach(function (fn) {
        result += '<li><span class="footnote-number">*' + fn.index + "</span><span><strong>" +
                  esc(fn.word) + "</strong>: " + esc(fn.translation) + "</span></li>";
      });
      return result + "</ol></div>";
    }
    function freeNote(body) {
      body = protectLinks(body).replace(literalPattern(false), protectSourceLiteral);
      // This block is deliberately literal: original asterisks, labels and
      // note text must not become bold, questions, glossary or section markup.
      var result = "", last = 0;
      var tokens = new RegExp(footnotes.literalPrefix + "(\\d+)\\uE001", "g"), token;
      function plain(s) { return esc(s).replace(/\r?\n/g, "<br>"); }
      while ((token = tokens.exec(body))) {
        result += plain(body.slice(last, token.index));
        result += footnotes.lineBreaks[+token[1]] ? "<br>" : plain(footnotes.literals[+token[1]]);
        last = token.index + token[0].length;
      }
      return '<div class="footnote-section free-note" role="note">' + result + plain(body.slice(last)) + "</div>";
    }
    var paraStart = true; // 段落先頭か（空行・見出し・選択肢・区切りの直後）

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var trimmed = line.trim();
      // Keep address/signature lines out of title and speaker autodetection.
      var plainLine = /^\[plain-line \/\][ \t]*/.exec(trimmed);
      if (plainLine) {
        html += '<span class="blk">' + inline(trimmed.slice(plainLine[0].length), footnotes) + "</span>";
        paraStart = false;
        continue;
      }
      // mergeLeadSections が生成するリード文（旧保存形式も同じ）を表示用に識別する。
      var leadLine = /^@@\*\*[\s\S]+\*\*$/.test(trimmed);

      if (trimmed === "") { html += '<div style="height:.6em"></div>'; paraStart = true; continue; }
      if (trimmed === "[chat]") {
        var chatEnd = i + 1;
        while (chatEnd < lines.length && !/^\[\/?chat\]$/.test(lines[chatEnd].trim())) chatEnd++;
        var messages = chatEnd < lines.length && lines[chatEnd].trim() === "[/chat]" &&
          chatMessages(lines.slice(i + 1, chatEnd).join("\n"));
        if (messages) {
          html += '<div class="exam-chat" role="group">' + messages.map(function (m) {
            var speech = m.speech.split(/\r?\n/).map(function (row) { return inline(row, footnotes); }).join("<br>");
            return '<div class="exam-chat-message exam-chat-message--' + m.side + '">' +
              '<div class="exam-chat-bubble">' + speech + '</div>' +
              '<div class="exam-chat-meta">' + esc(m.speaker) +
              (m.time ? ' <span class="exam-chat-time">[' + esc(m.time) + ']</span>' : '') +
              '</div></div>';
          }).join("") + '</div>';
          i = chatEnd;
          paraStart = true;
          continue;
        }
      }
      if (trimmed === "[dialogue]") {
        var dialogueEnd = i + 1;
        while (dialogueEnd < lines.length && !/^\[\/?dialogue\]$/.test(lines[dialogueEnd].trim())) dialogueEnd++;
        var turns = dialogueEnd < lines.length && lines[dialogueEnd].trim() === "[/dialogue]" &&
          dialogueTurns(lines.slice(i + 1, dialogueEnd).join("\n"));
        if (turns) {
          var hasSections = turns.some(function (turn) { return !!turn.section; });
          html += '<div class="exam-dialogue' + (hasSections ? ' exam-dialogue-numbered' : '') +
            (opts && opts.commentary ? ' exam-commentary-dialogue' : '') + '">' + turns.map(function (turn) {
            var gapStyle = turn.gap ? ' style="--dialogue-gap:' + (turn.gap * 6 / 10) + 'em"' : '';
            var sectionCell = hasSections ? '<span class="exam-dialogue-number"' + (turn.section ? '><strong class="sec-paragraph-label">sec ' +
              esc(referenceLabelWidth(turn.section)) + '</strong>' : ' aria-hidden="true">') + '</span>' : '';
            return '<div class="exam-dialogue-turn' + (turn.continuation ? ' exam-dialogue-continuation' : '') + '"' + gapStyle + '>' + sectionCell +
              (turn.continuation ? '<span class="exam-dialogue-name" aria-hidden="true"></span>' : '<strong class="exam-dialogue-name"><span>' + esc(turn.name + turn.colon) + '</span></strong>') +
              '<span class="exam-dialogue-speech">' + inline(turn.speech, footnotes) + '</span></div>';
          }).join("") + '</div>';
          i = dialogueEnd;
          paraStart = true;
          continue;
        }
      }
      var tableLayout = trimmed.match(/^\[table borders="(all|rows|none)"(?: width="((?:[1-9][0-9]?|100)%)")?(?: widths="([1-9][0-9]?(?::[1-9][0-9]?){1,23})")?(?: choice-columns="([12])")?(?: padding="(compact)")?\]$/);
      var columnsLayout = trimmed.match(/^\[columns count="([23])"(?: widths="([1-4](?::[1-4]){1,2})")?\]$/);
      if (tableLayout || columnsLayout) {
        var closing = tableLayout ? "[/table]" : "[/columns]", layoutEnd = i + 1;
        var anotherStart = tableLayout ? /^\[table\b/ : /^\[columns\b/;
        while (layoutEnd < lines.length && lines[layoutEnd].trim() !== closing &&
               !anotherStart.test(lines[layoutEnd].trim())) layoutEnd++;
        if (layoutEnd < lines.length && lines[layoutEnd].trim() === closing) {
          var layoutBody = lines.slice(i + 1, layoutEnd).join("\n");
          var tableRows = tableLayout && layoutTableLines(layoutBody, tableLayout[1]);
          var columnCount = columnsLayout && Number(columnsLayout[1]);
          var ratios = columnsLayout && (columnsLayout[2] || (columnCount === 2 ? "1:1" : "1:1:1")).split(":");
          var columns = ratios && ratios.length === columnCount && layoutColumns(layoutBody, columnCount);
          if (tableRows || columns) {
            if (tableRows) html += renderTable(tableRows, 0, footnotes, tableLayout[1], tableLayout[2], tableLayout[3], tableLayout[4], tableLayout[5]).html;
            else {
              var largest = Math.max.apply(null, ratios.map(Number));
              var smallest = Math.min.apply(null, ratios.map(Number));
              var ratioClass = largest >= 3 * smallest ? " exam-columns-wide-ratio" :
                largest >= 2 * smallest ? " exam-columns-mixed-ratio" : "";
              html += '<div class="exam-columns exam-columns-' + columnCount + ratioClass + '">' +
                columns.map(function (body, n) {
                  // Keep each column a complete rendering scope, restoring literals
                  // first so code/annotation cannot become active markup.
                  body = body.replace(new RegExp(footnotes.literalPrefix + "(\\d+)\\uE001", "g"),
                    function (_, token) { return footnotes.literals[Number(token)]; });
                  return '<div class="exam-column exam-column-weight-' + ratios[n] + '">' +
                    render(body, Object.assign({}, opts, { phoneticWords: footnotes.phoneticWords })).html + "</div>";
                }).join("") + "</div>";
            }
            i = layoutEnd;
            paraStart = true;
            continue;
          }
        }
      }
      var bank = trimmed.match(/^\[word-bank(?: columns="([1-9]\d*)")?( boxed="true")?(?: separator="(slash|comma|dot|space)")?( layout="inline")?(?: frame="(none|box|brackets|parentheses)")?\]$/);
      if (bank) {
        var stop = i + 1;
        while (stop < lines.length && !/^\s*(?:\[\/?(?:word-bank|boxed|annotation)\b|\{\{|:::)/.test(lines[stop])) stop++;
        var entries = lines.slice(i + 1, stop).map(function (s) { return s.trim(); }).filter(Boolean);
        if (entries.length && stop < lines.length && lines[stop].trim() === "[/word-bank]") {
          var flow = Boolean(bank[4]), frame = bank[5], tag = flow ? "div" : "exam-word-bank";
          var open = frame === "brackets" ? "[" : frame === "parentheses" ? "(" : "";
          var close = frame === "brackets" ? "]" : frame === "parentheses" ? ")" : "";
          var nbsp = flow ? "&nbsp;" : " ";
          var punctuation = bank[3] === "slash" ? nbsp + "/" : bank[3] === "comma" ? "," :
            bank[3] === "dot" ? nbsp + "・" : "";
          html += '<' + tag + ' role="list" aria-label="語群" class="word-bank' +
            (flow ? ' word-bank-flow' : '') +
            (bank[2] || frame === "box" ? ' word-bank-boxed' : '') + '"' +
            (bank[1] ? ' data-columns="' + bank[1] + '"' : '') + '>' +
            entries.map(function (entry, n) {
              return '<span role="listitem">' + (n === 0 ? open : "") + inline(entry, footnotes) +
                (n + 1 < entries.length ? punctuation : close) + '</span>';
            }).join(" ") + '</' + tag + '>';
          i = stop;
          paraStart = true;
          continue;
        }
      }
      // A run of numbered options may be enclosed by a single printed frame.
      // Restrict this to complete, distinct, single-option lines. A lone
      // insertion, mixed prose, and inline circled labels keep the old layout.
      var caption = trimmed.match(/^@@\s*([^{}\[\]<>]{1,48})$/);
      var startBox = caption ? i + 1 : i;
      var boxedChoiceStart = lines[startBox] && lines[startBox].trim().match(/^\[boxed(?: columns="([1-8])")?\]$/);
      if (boxedChoiceStart) {
        var lastBox = startBox + 1, options = [], labels = [];
        for (; lastBox < lines.length; lastBox++) {
          var option = boxedChoiceOption(lines[lastBox], labels);
          if (!option) break;
          options.push(option);
        }
        if (options.length > 1 && lastBox < lines.length && lines[lastBox].trim() === "[/boxed]") {
          if (caption) html += '<div class="exam-boxed-choice-set"><span class="blk">' +
            inline(caption[1].trim(), footnotes) + '</span>';
          html += '<div class="exam-boxed-passage exam-boxed-choices"' +
            (boxedChoiceStart[1] ? ' data-choice-columns="' + boxedChoiceStart[1] + '"' : '') + '>' +
            options.map(function (option) { return choiceRowHtml(option, footnotes); }).join("") + '</div>';
          if (caption) html += '</div>';
          i = lastBox;
          paraStart = true;
          continue;
        }
      }
      // A boxed insertion unit is inline-marked prose, not another section.
      // Leave an unmatched, empty or nested start visible rather than swallowing text.
      if (trimmed === "[boxed]" || trimmed === '[boxed layout="document"]') {
        var boxEnd = i + 1;
        while (boxEnd < lines.length && !/^\[\/?boxed(?: layout="document"| columns="[1-8]")?\]$/.test(lines[boxEnd].trim())) boxEnd++;
        if (boxEnd < lines.length && lines[boxEnd].trim() === "[/boxed]") {
          var boxLines = lines.slice(i + 1, boxEnd);
          if (boxLines.some(function (row) { return row.trim(); })) {
            html += trimmed === '[boxed layout="document"]' ? boxedDocumentHtml(boxLines, footnotes) :
              '<div class="exam-boxed-passage">' +
              boxLines.map(function (row) {
                var text = row.trim(), badge = text.match(/^\[([A-Z])\]$/);
                return badge ? '<span class="para-badge">' + esc(referenceLabelWidth(badge[1])) + "</span>" : inline(text, footnotes);
              }).join("<br>") +
              "</div>";
            i = boxEnd;
            paraStart = true;
            continue;
          }
        }
      }
      // Numbered paragraphs wrap to the left edge unless indent=true.
      // Keep them in ordinary flow so a paragraph can span print pages.
      var explicitParagraph = trimmed.match(/^\[paragraph(?: type="(sec)")?(?: label="((?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ]))")?(?: mode="(bracket|pcolon|colon)")? indent="(true|false)"\][ \t\u3000]+(?=\S)/);
      if (explicitParagraph) {
        var label = explicitParagraph[2], hanging = explicitParagraph[4] === "true";
        var paragraphSource = trimmed.slice(explicitParagraph[0].length);
        var modifier = hanging ? "" : " paragraph-no-hang";
        if (explicitParagraph[1]) {
          var renderedSec = secParagraphHtml(label, paragraphSource, modifier, footnotes);
          html += renderedSec.html;
          paraStart = renderedSec.heading;
          continue;
        }
        var paragraphBody = inline(paragraphSource, footnotes);
        if (label) {
          html += labelledParagraphHtml(label, explicitParagraph[3], hanging, paragraphBody);
        } else {
          html += '<span class="blk' + (hanging ? " paragraph-first-indent" : "") + '">' + paragraphBody + '</span>';
        }
        paraStart = false;
        continue;
      }
      var secParagraph = trimmed.match(SEC_PARAGRAPH_PREFIX);
      if (secParagraph) {
        var legacySec = secParagraphHtml(secParagraph[1], trimmed.slice(secParagraph[0].length), " paragraph-no-hang", footnotes);
        html += legacySec.html;
        paraStart = legacySec.heading;
        continue;
      }
      var ordinaryParagraph = trimmed.match(/^\[paragraph label="((?:[A-Za-z0-9]{1,3}|[Ⅰ-Ⅿⅰ-ⅿ]))"(?: mode="(bracket|pcolon|colon)")?\][ \t\u3000]+(?=\S)/);
      if (ordinaryParagraph) {
        html += labelledParagraphHtml(ordinaryParagraph[1], ordinaryParagraph[2], false,
          inline(trimmed.slice(ordinaryParagraph[0].length), footnotes));
        paraStart = false;
        continue;
      }
      // Standalone print metadata. Literal/annotation blocks are already protected.
      if (grids.has(trimmed)) {
        if (opts && (opts.answerLines === "print" || opts.answerLines === "placeholder")) {
          html += answerGridHtml(grids.get(trimmed), opts.answerLines);
        }
        continue;
      }
      var requestedLines = trimmed.match(/^\[answer-lines::([1-9][0-9]?|100)(:words)?\]$/);
      if (requestedLines) {
        var countWords = !!requestedLines[2];
        if (opts && opts.answerLines === "print") html += answerLinesHtml(Number(requestedLines[1]), true, countWords);
        else if (opts && opts.answerLines === "placeholder") {
          html += '<span hidden data-print-answer-lines="' + requestedLines[1] + '"' +
            (countWords ? ' data-count-words' : '') + '></span>';
        }
        continue;
      }
      var wordAnswerBox = trimmed.match(/^\[answer-box::word:(left|center|right):((?:[1-9]\d?|100)%)\]$/);
      if (wordAnswerBox) {
        if (opts && (opts.answerLines === "print" || opts.answerLines === "placeholder")) {
          html += '<div class="print-writing-space print-writing-space-tagged" data-print-answer-word="' +
            opts.answerLines + '" data-align="' + wordAnswerBox[1] + '" style="--answer-word-width:' +
            wordAnswerBox[2] + '" role="img" aria-label="解答欄（1語）"></div>';
        }
        continue;
      }
      var answerBox = trimmed.match(/^\[answer-box::([1-9][0-9]{0,2})(?:-([1-9][0-9]{0,2}))?\]$/);
      if (answerBox) {
        var minimum = Number(answerBox[1]), maximum = Number(answerBox[2] || answerBox[1]);
        if (minimum <= maximum && maximum <= 400) {
          if (opts && (opts.answerLines === "print" || opts.answerLines === "placeholder")) {
            var adjacentRef = i > 0 && /^\[ref type="blank" mode="(?:parenthesis|bracket|boxed)"\][\p{L}\p{N}]{1,3}\[\/ref\]$/u.test(lines[i - 1].trim());
            html += answerBoxHtml(minimum, maximum, opts.answerLines, adjacentRef);
          }
          continue;
        }
      }
      if (trimmed === "----") { closeCommentaryEntry(); closeQuestionGroups(1); html += '<hr class="exam-hr">'; paraStart = true; continue; }

      if (opts && opts.commentary) {
        // A heading stays in the current entry. A divider starts a full-width section.
        var subheading = trimmed.match(/^\[heading\]([^\[\]]+)\[\/heading\]$/);
        if (subheading && subheading[1].trim()) {
          html += '<div class="exam-commentary-heading" role="heading" aria-level="4">' +
            inline(subheading[1].trim(), footnotes) + '</div>';
          paraStart = true;
          continue;
        }
        // A mark immediately followed by a passage blank is a paired reference.
        var ref = trimmed.match(/^\[\[([\uE170\uE180][0-9０-９]{1,3}|\uE175(?:[\p{L}\p{N}]{1,3}|[Ⓐ-Ⓩⓐ-ⓩ㋐-㋾]))\]\](?:\s+(.*))?$/u);
        if (ref && !(/^[\uE170\uE180]/.test(ref[1]) && /^\[\[/.test(ref[2] || ""))) {
          startCommentaryEntry(blankHtml(ref[1]), 1, ref[2] || "");
          continue;
        }
      }
      // A paragraph omission occupies one complete line of its current column,
      // including nested questions. Keep the stored token and following paragraph
      // intact; inline mentions are handled as ordinary-sized references above.
      var paragraphBlank = trimmed.match(/^(?:@@\s*)?(?:\[([^\[\]\r\n]{1,2})\][ \t\u3000]*)?(?:@@\s*)?\[\[=([^=\[\]\r\n]*)=\]\]$/);
      if (paragraphBlank && (!paragraphBlank[1] || paragraphBlank[1].trim())) {
        html += '<span class="blk blank-line">' +
          (paragraphBlank[1] ? '<span class="para-badge">' + esc(referenceLabelWidth(paragraphBlank[1])) + '</span>' : '') +
          blankHtml(paragraphBlank[2], " blank-badge-line") + '</span>';
        paraStart = true;
        continue;
      }

      var placement = trimmed.match(/^##->([A-Za-z0-9_-]{1,64}(?:[ \t]*,[ \t]*[A-Za-z0-9_-]{1,64})*)##$/);
      if (placement) {
        var placementToken = footnotes.literalPrefix + "note:" + placements.length + "\uE001";
        placements.push({ token: placementToken, ids: placement[1].split(/[ \t]*,[ \t]*/), source: line });
        html += placementToken;
        paraStart = true;
        continue;
      }
      var freeToken = trimmed.match(new RegExp("^" + footnotes.literalPrefix + "(\\d+)\\uE001$"));
      if (freeToken && footnotes.freeNotes[+freeToken[1]]) {
        var noteBody = footnotes.literals[+freeToken[1]].replace(/^[ \t]*:::注釈[ \t]*\r?\n/, "").replace(/(?:\r?\n)?[ \t]*:::[ \t]*$/, "");
        if (noteBody.trim()) html += freeNote(noteBody);
        paraStart = true;
        continue;
      }

      // Convert prose list markers only; keep negative numbers and algebra intact.
      var bulletLine = false;
      var bullet = trimmed.match(/^-[ \t\u3000]+(.+)$/);
      if (bullet) {
        var bulletText = bullet[1].replace(/^(?:(?:\*\*|__|~~|::)|[“‘"'(\[])+/, "");
        if (/^(?:[A-Za-z]{2,}(?![A-Za-z0-9_])|[aAI][ \t]+[A-Za-z]|[\u3040-\u30ff\u3400-\u9fff])/.test(bulletText)) {
          line = "・ " + bullet[1]; trimmed = line; bulletLine = true;
        }
      }

      var allowAutoChoices = !opts || (!opts.commentary && !opts.zenyaku &&
        (!opts.section || !/解答|正答|答案|解説|講評|全訳|和訳|訳文|注釈|語注|出典/.test(opts.section)));
      var firstChoiceRow = allowAutoChoices ? blankChoiceRowAt(lines,i) : null;
      if (firstChoiceRow) {
        var blankRow = firstChoiceRow.row;
        var blankRows = [blankRow], blankRowNext = firstChoiceRow.end;
        // Adjacent complete rows remain one grid even with ordinary empty lines.
        // A text/section boundary or a new hierarchy level always ends the group.
        while (blankRowNext < lines.length) {
          var rowAt = blankRowNext;
          while (rowAt < lines.length && !lines[rowAt].trim()) rowAt++;
          var nextResult = rowAt < lines.length && blankChoiceRowAt(lines,rowAt);
          var nextBlankRow = nextResult && nextResult.row;
          if (!nextBlankRow || nextBlankRow.level !== blankRow.level ||
              (questionGroups.length && !!nextBlankRow.heading !== !!blankRow.heading) || nextBlankRow.legacy !== blankRow.legacy) break;
          blankRows.push(nextBlankRow);
          blankRowNext = nextResult.end;
        }
        if (blankRows.length >= 2 || blankRow.heading || !blankRow.legacy || blankRow.explicit) {
          if (blankRows.some(function(row){return !!row.heading;})) closeQuestionGroups(blankRow.level);
          var wide = blankRows.some(function(row){
            return row.choices.some(function(choice) {
              return choice.split(/\s+/).some(function(word){return word.length > 10;});
            });
          });
          var longChoices = blankRows.some(function(row){
            return row.choices.some(function(choice){return choice.length > 55 || choice.split(/\s+/).length > 7 || (row.multiline && choice.length > 20);});
          });
          var gutter = Math.max.apply(null, blankRows.map(choiceLabelWidth));
          var hierarchy = blankRow.heading && blankRow.level > 1 ? ' question-subgroup question-subgroup-level-' + blankRow.level : '';
          html += '<div class="exam-blank-choice-block' + (blankRow.legacy ? '' : ' exam-numbered-choice-block exam-auto-choice-block') +
            (wide && !blankRow.legacy ? ' exam-choice-wide' : '') +
            (longChoices && !blankRow.legacy ? ' exam-choice-long' : '') +
            (gutter > 8.5 && !blankRow.legacy ? ' exam-choice-stacked-label' : '') + hierarchy +
            '" style="--choice-label-width:' + gutter + 'em" role="list">' + blankRows.map(function (row) {
            var badge = (row.heading ? questionBadge(row.heading) : "") + (row.ref ? inline(row.ref, footnotes) : "");
            return '<div class="exam-blank-choice-row" role="listitem"><span class="exam-blank-choice-ref">' +
              badge + '</span><div class="exam-blank-choice-options">' +
              row.choices.map(function (choice, n) {
                return '<span class="exam-blank-choice-option">' + inline("((" + row.labels[n] + "))", footnotes) +
                  '<span class="exam-blank-choice-text">' + inline(choice, footnotes) + '</span></span>';
              }).join("") + '</div></div>';
          }).join("") + '</div>';
          i = blankRowNext - 1;
          paraStart = true;
          continue;
        }
      }

      // Standalone four-option sequences under a stem share the responsive
      // four/two/one grid, including when optimization is disabled.
      var standalone = allowAutoChoices && standaloneFourChoiceAt(lines, i);
      if (standalone) {
        var standaloneRow = standalone.row;
        var standaloneWide = standaloneRow.choices.some(function (choice) {
          return choice.length > 14 || choice.split(/\s+/).some(function (word) { return word.length > 10; });
        });
        var standaloneLong = standaloneRow.choices.some(function (choice) {
          return choice.length > 55 || choice.split(/\s+/).length > 7;
        });
        html += '<div class="exam-standalone-choice-block' +
          (standaloneWide ? ' exam-choice-wide' : '') + (standaloneLong ? ' exam-choice-long' : '') +
          '"><div class="exam-blank-choice-options">' +
          standaloneRow.choices.map(function (choice, n) {
            return choiceRowHtml([null, standaloneRow.labels[n], choice], footnotes);
          }).join("") + '</div></div>';
        i = standalone.end - 1;
        paraStart = true;
        continue;
      }

      // Markdown 風テーブル（ヘッダ行 + 区切り行 |---|---| が続く場合）
      if (hasTableSeparator(trimmed) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        var tbl = renderTable(lines, i, footnotes);
        html += tbl.html;
        i = tbl.next - 1; // for ループの ++ で次行へ
        paraStart = true;
        continue;
      }

      // Explicit hierarchy applies to the heading and its following content.
      var qm = questionTag(trimmed);
      if (qm) {
        closeCommentaryEntry();
        var rest = trimmed.slice(qm.raw.length).trim().replace(/^\[aligned-choices \/\][ \t\u3000]*/, "");
        // A short number/letter is a label. A phrase heading like "Writing
        // Question" is not a number and keeps the ordinary full-width layout.
        if (opts && opts.commentary && (bracketedRoman(qm.label.trim(), true) || /^(?:(?:問[ \t　]*)?[0-9０-９]{1,3}(?:[-－.．][0-9０-９]{1,2}|[A-Za-z])?|[A-Za-zＡ-Ｚａ-ｚア-ン①-⑳Ⅰ-Ⅻⅰ-ⅻ]|[IVXivx]{2,4})$/.test(qm.label.trim().replace(/^[（(]([^()（）]+)[）)]$/, "$1")))) {
          startCommentaryEntry(questionBadge(qm), qm.level, rest,
            /^(?:問?[0-9０-９]{1,2}|[（(][0-9０-９][）)]|[Ⅰ-Ⅻⅰ-ⅻ])$/.test(qm.label.trim()), qm);
          continue;
        }
        closeQuestionGroups(qm.level);
        if (qm.level > 1) {
          html += '<div class="question-subgroup question-subgroup-level-' + qm.level + '">';
          questionGroups.push(qm.level);
        }
        var levelClass = questionLevelClass(qm.level);
        // Paired sentences share the badge's text column, like quoted exchanges.
        // Require an (a)/(b) sequence so ordinary parenthesized prose stays intact.
        var pairPattern = /^(@@)?(\([a-zA-Z]\)|[a-zA-Z]\))[ \t]*(.+)$/;
        var pairStart = i, pairRest = rest;
        if (!pairRest) {
          pairStart++;
          while (pairStart < lines.length && !lines[pairStart].trim()) pairStart++;
          pairRest = (lines[pairStart] || "").trim();
        }
        var firstPair = pairRest.match(pairPattern);
        if (firstPair && firstPair[2].replace(/[()]/g, "").toLowerCase() === "a") {
          var pairRows = [{match: firstPair, index: pairStart}], pairNext = pairStart + 1;
          while (pairNext < lines.length) {
            while (pairNext < lines.length && !lines[pairNext].trim()) pairNext++;
            var pairMatch = (lines[pairNext] || "").trim().match(pairPattern);
            if (!pairMatch || pairMatch[2].replace(/[()]/g, "").toLowerCase() !== String.fromCharCode(97 + pairRows.length)) break;
            pairRows.push({match: pairMatch, index: pairNext});
            pairNext++;
          }
          if (pairRows.length >= 2) {
            var pairedHtml = "";
            pairRows.forEach(function (row, rowIndex) {
              if (rowIndex) pairedHtml += '<div style="height:.6em"></div>';
              pairedHtml += '<span class="blk sentence-pair-line"><span class="sentence-pair-label">' +
                inline(row.match[2], footnotes) + '</span>' + inline(row.match[3], footnotes) + '</span>';
            });
            html += '<div class="question-block-header sentence-pair' + levelClass + '">' +
              questionBadge(qm) + '<div class="qtext">' + pairedHtml + '</div></div>';
            i = pairRows[pairRows.length - 1].index;
            paraStart = true;
            continue;
          }
        }
        // Keep a quoted exchange in one badge/body layout, including soft wraps.
        if (/^[“‘"']/.test(rest)) {
          var quotedLines = '<span class="blk">' + inline(rest, footnotes) + '</span>';
          var nextLine = i + 1;
          while (nextLine < lines.length) {
            var quoteLine = nextLine;
            while (quoteLine < lines.length && !lines[quoteLine].trim()) quoteLine++;
            if (quoteLine >= lines.length || !/^[“‘"']/.test(lines[quoteLine].trim())) break;
            for (var gap = nextLine; gap < quoteLine; gap++) quotedLines += '<div style="height:.6em"></div>';
            quotedLines += '<span class="blk">' + inline(lines[quoteLine], footnotes) + '</span>';
            i = quoteLine;
            nextLine = quoteLine + 1;
          }
          html += '<div class="question-block-header quoted-dialogue' + levelClass + '">' +
            questionBadge(qm) + '<div class="qtext">' + quotedLines + '</div></div>';
          paraStart = true;
          continue;
        }
        html += '<div class="question-block-header' + levelClass + '">' +
                questionBadge(qm) +
                (rest ? '<span class="qtext">' + inline(rest, footnotes) + "</span>" : "") +
                "</div>";
        paraStart = true;
        continue;
      }

      // ((A)) 本文 → 選択肢（行頭）。ただし 1行に (()) が複数ある場合は
      // ブロック化せず通常行として描画し、先頭も含めて全てインライン丸ラベルにする。
      var cm = line.match(/^\s*[（(]{2}([^()（）]+)[）)]{2}\s*([\s\S]*)/);
      // A circled label inside a blank is not another answer choice in this row.
      var choiceCount = (line.replace(/\[\[[^\]\r\n]*\]\]/g, "").match(/[（(]{2}[^()（）]+[）)]{2}/g) || []).length;
      if (cm && choiceCount === 1 && !/^[（(]{2}[^()（）]+[）)]{2}(?:==[^=]+==(?!:\w)|__[^_]+__|~~(?!~)[^~]+~~)/.test(trimmed)) {
        html += choiceRowHtml(cm, footnotes);
        paraStart = true;
        continue;
      }

      // Mark-number-led prose in a question uses a fixed hanging label column.
      // Whitespace from the source must not stretch with justified English.
      var leadingMark = opts && opts.alignLeadingMarks &&
        /^(?:@@\s*)?\[\[([\uE170\uE180][0-9０-９]{1,3})\]\][ \t\u3000]*(\S.*)$/.exec(trimmed);
      if (leadingMark && !/^(?:\[\[|\[circled\]|[（(]{2})/.test(leadingMark[2])) {
        html += '<span class="blk mark-led-paragraph"><span class="mark-led-column">' +
          blankHtml(leadingMark[1]) + ' </span>' + inline(leadingMark[2], footnotes) + '</span>';
        paraStart = false;
        continue;
      }

      // 段落先頭の [1] [2]（単角括弧。空所 [[ ]] とは別）を段落番号バッジに（全セクションで有効）
      // 中身が3文字以上のときはバッジ化しない（[図] [グラフ] などをそのまま表示）
      var badgeNum = "";
      if (paraStart) {
        var pm = trimmed.match(/^\[([^\[\]]+)\]\s?/);
        if (pm && pm[1].length < 3 && !/^\s*$/.test(pm[1]) && !bracketedRoman(pm[0].trim(), false)) {
          badgeNum = pm[1];
          line = line.replace(/^\s*\[[^\[\]]+\]\s?/, "");
          trimmed = line.trim();
        }
      }
      // @@ 行頭タグ → 強制字下げなし（indent 抑制）
      var noIndent = bulletLine;
      if (/^\s*@@/.test(line)) {
        noIndent = true;
        line = line.replace(/^\s*@@\s?/, "");
        trimmed = line.trim();
      }
      // Numbered paragraph labels (P1:, P2:, ...) share the flush-left label layout.
      var speaker = trimmed.match(/^(P[1-9]\d*)([ \t]*[:：])/) || trimmed.match(SPEAKER);
      if (!speaker) {
        var alias = trimmed.match(/^([A-Z]{2,4}|Question|Answer)([ \t]*[:：])(?=\s)/);
        if (alias && interviewAliases[alias[1]]) speaker = alias;
      }
      if (!speaker && opts && opts.zenyaku) speaker = translatedSpeaker(trimmed, translationLabels);
      if (speaker) noIndent = true;
      var bodyTitle = opts && opts.bodyTitles && !noIndent && !badgeNum && !choiceCount && isBodyTitle(trimmed, opts.zenyaku);
      // The lead wrapper can contain a literal note marker (*) or nested bold.
      // Render its contents separately so those characters cannot break the wrapper.
      var content = leadLine
        ? '<strong>' + inline(line.trim().slice(2, -2), footnotes, true) + '</strong>'
        : bulletLine
        ? '<span class="bullet-marker">・ </span><span class="bullet-text">' + inline(bullet[1], footnotes, leadLine) + '</span>'
        : speaker
        ? esc(speaker.prefix || "") + '<strong class="dialogue-speaker">' + esc(speaker[1] + speaker[2]) + '</strong>' +
          inline(trimmed.slice(speaker[0].length), footnotes)
        : inline(bodyTitle ? trimmed : line, footnotes, leadLine);
      // A subscript label attached to the first underlined word is not the
      // beginning of the prose. Use the text after that marker for indentation.
      var leadingUnderline = /^\s*<span class="underline-start"><sub class="underline-marker">.*?<\/sub>/.exec(content);
      var proseStart = leadingUnderline
        ? content.slice(leadingUnderline[0].length).replace(/^(?:<[^>]+>|[ \t\u3000])+/, "")
        : trimmed;
      if (bodyTitle && !leadingUnderline) {
        html += '<span class="blk body-title"><b>' + content + '</b></span>';
        paraStart = true;
        continue;
      }
      // 字下げ：本文・和訳ではバッジの無い「英字始まり」の段落先頭のみ字下げ
      // （日本語の指示文などは左寄せにする）。それ以外のセクションは英語大文字始まりのみ。
      // 引用符（" ' " '）で始まる段落も、直後が英字なら英文段落とみなし字下げする。
      // 全訳は段落番号付きの行と《…》見出しを除き、従来どおり字下げする。
      var indent = !noIndent && ((opts && opts.zenyaku)
        ? !badgeNum && !/^\[[^\[\]]{1,2}\]/.test(trimmed) && !/^《/.test(trimmed)
        : (paraStart && (paraNum ? (!badgeNum && /^["'“‘]?[A-Za-z]/.test(proseStart)) : /^["'“‘]?[A-Z]/.test(proseStart))));
      var prefix = badgeNum ? '<span class="para-badge">' + esc(referenceLabelWidth(badgeNum)) + "</span>" : "";
      html += '<span class="blk' + (bulletLine ? " bullet-line" : "") + (indent ? " indent" : "") + (speaker ? " dialogue-line" : "") + (leadLine ? " lead-line" : "") + '">' + prefix + content + "</span>";
      paraStart = false;
    }

    closeCommentaryEntry();
    closeQuestionGroups(1);
    for (var ce = commentaryEntries.length - 1; ce >= 0; ce--) {
      var item = commentaryEntries[ce];
      var offset = html.indexOf('">', item.offset) + 1; // after the entry class attribute
      var group = commentaryWidths[item.level];
      var gutters = Object.keys(group).map(function (marks) {
        var em = (group[marks] + 1).toFixed(2) + "em";
        return +marks ? "calc(" + em + " + " + (1.8 * marks).toFixed(1) + "pt)" : em;
      });
      html = html.slice(0, offset) + ' style="--commentary-gutter:' +
        (gutters.length > 1 ? "max(" + gutters.join(", ") + ")" : gutters[0]) + '"' + html.slice(offset);
    }
    // Resolve after parsing so a same-section reference may precede its
    // definition. A failed group stays visible and does not consume any notes.
    var calledNotes = {};
    placements.forEach(function (placement) {
      var missing = placement.ids.filter(function (id) { return !footnotes.namedNotes[id]; });
      var replacement;
      if (missing.length) {
        missing.forEach(function (id) { footnotes.warnings.push({ code: "undefined_note_id", id: id }); });
        replacement = '<span class="blk">' + esc(placement.source) + '</span>';
      } else {
        var seen = Object.create(null);
        var notes = placement.ids.filter(function (id) {
          if (seen[id]) return false;
          seen[id] = true;
          return true;
        }).map(function (id) {
          var note = footnotes.namedNotes[id];
          calledNotes[note.index] = true;
          return note;
        });
        replacement = noteList(notes);
      }
      html = html.split(placement.token).join(replacement);
    });
    html += noteList(footnotes.filter(function (note) { return !calledNotes[note.index]; }));
    // Some notation payloads (image captions, badge labels, note attributes) are
    // escaped directly rather than passed through inline(). Restore those too.
    footnotes.literals.forEach(function (literal, index) {
      var token = footnotes.literalPrefix + index + "\uE001";
      html = html.split(token).join(esc(literal));
      footnotes.forEach(function (note) {
        note.word = note.word.split(token).join(literal);
        note.translation = note.translation.split(token).join(literal);
      });
    });
    delete footnotes.literalPrefix;
    delete footnotes.literals;
    delete footnotes.lineBreaks;
    delete footnotes.freeNotes;
    var warnings = footnotes.warnings;
    delete footnotes.warnings;
    delete footnotes.namedNotes;
    return { html: html, footnotes: footnotes, warnings: warnings };
  }

  // 英文抽出用: 記法を取り除いてプレーン英文テキストにする（コーパス分析の前処理）
  function strip(text) {
    var t = withoutAnnotationText(normalizeTags(text, null, true)).replace(/\uE176[buspa][wnxm][2-8]?c?\uE17A|\uE177|\uE17B[buspa]\uE17C/g, "");
    t = t.replace(/^([ \t]*(?:sec [1-9]\d{0,2}[ \t\u3000]+)?)\[heading\]([^\[\]\r\n]+)\[\/heading\][ \t]*$/gm, "$1$2");
    // mergeLeadSections may already have normalized these display-only wrappers.
    t = t.replace(/\[question-inverse\][0-9]{1,2}\[\/question-inverse\]/g, " ");
    t = t.replace(/\[question-mark\]\{\{\{[0-9０-９]{1,3}\}\}\}\[\/question-mark\]/g, " ");
    t = t.replace(/\[question-outline\](\{{2,4})([^{}\[\]<>\r\n]{1,24})(\}{2,4})\[\/question-outline\]/g,
      function (raw, open, label, close) { return open.length === close.length ? " " : raw; });
    t = t.replace(/\[underlined-(?:gothic-)?label\][^\[\]]+\[\/underlined-(?:gothic-)?label\]/g, " ");
    t = t.replace(/(?<!\{)(?:\{\{\{\{[^{}\n]*\}\}\}\}|\{\{\{[^{}\n]*\}\}\}|\{\{[^{}\n]*\}\})(?!})/g, " ");           // 問見出し
    t = t.replace(/\[\[[^\]]*\]\]/g, " ");          // 空所
    t = t.replace(/^\s*\[[^\[\]]+\]\s?/gm, "");     // 段落番号 [1]（行頭・単角括弧）
    t = t.replace(/##([^:#]+)::[^#]+##/g, function (_, w) { return w.replace(/^[A-Za-z0-9_-]{1,64}@(?=.)/, "").split("|")[0].replace(/\^/g, ""); }); // 本文の語のみ残す
    t = t.replace(/!\[[^\]]*\]\([^)\s]+\)(?:\{[^}\n]*\})?/g, " "); // 画像と表示オプション → 除去
    t = t.replace(/!!!!([\s\S]+?)!!!!/g, " ");      // 出典 → 除去
    t = t.replace(/\|\|\|\|([\s\S]+?)\|\|\|\|/g, "$1"); // 斜字 → テキスト残す
    t = t.replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, " "); // 表の区切り行
    t = t.replace(/\|/g, " ");                          // 表のセル区切り → 空白
    t = t.replace(/==([^=]+)==:\w+/g, "$1");        // 色ハイライト
    t = t.replace(/::([\s\S]+?)::(?::\w+)?/g, "$1"); // ハイライト（語注は処理済み）
    t = t.replace(/==([^=]+)==/g, "$1");            // ハイライト
    t = t.replace(/__([^_]+)__/g, "$1");            // 下線
    t = t.replace(SINGLE_STAR_GLOBAL, function (match, inner, offset, full) {
      var parsed = singleStarAt(match, full.charAt(offset - 1));
      return parsed ? inner : match;
    }); // アスタリスクによる斜字
    t = t.replace(/\*\*([^*]+)\*\*/g, "$1");       // 太字
    t = t.replace(/~~~([^~]+)~~~/g, "$1");       // 旧波線
    t = t.replace(/~~([^~]+)~~/g, "$1");            // 波線
    t = t.replace(/\^\^([^^]+)\^\^/g, "$1");        // 上付き
    t = t.replace(/[（(]{2}([^()（）]+)[）)]{2}/g, " ");         // 選択肢ラベル
    t = t.replace(/<<[0-9]{1,2}>>|<[0-9]{1,2}>|〈[0-9]{1,2}〉|《[0-9]{1,2}》/g, " "); // 番号付き山括弧
    t = t.replace(/<[^>]*>/g, " ");                 // HTML タグ
    t = t.replace(/^@@\s?/gm, "");                  // @@ 字下げ抑制タグ
    t = t.replace(/----/g, " ");
    return t.replace(/\uE178/g, "[").replace(/\uE179/g, "]");
  }

  // problem_text を section 境界で分割。collectReg が追加した {{セクション名}} 行を検出。
  // ASCII 英数字を含むバッジ（{{問1}} など）は問題番号として無視する。
  // Exact source ranges for editing one section without reserializing neighbors.
  // Use the same literal masking and section marker grammar as the viewer.
  function sectionRanges(value) {
    var text = String(value || "");
    var structural = maskedNotation(text).replace(/^[ \t]*\[annotation\][ \t]*\r?\n[\s\S]*?^[ \t]*\[\/annotation\][ \t]*(?=\r?$)/gm, function (s) { return s.replace(/[^\r\n]/g, " "); });
    var lines = structural.split("\n"), ranges = [], pos = 0, start = 0, type = "問題";
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].trim().match(/^\{\{([^0-9A-Za-z{}]+)\}\}$/);
      if (m) {
        if (start || text.slice(start, pos).trim()) ranges.push({ type: type, start: start, end: pos });
        start = pos + lines[i].length + (i < lines.length - 1 ? 1 : 0);
        type = m[1];
      }
      pos += lines[i].length + 1;
    }
    ranges.push({ type: type, start: start, end: text.length });
    return ranges;
  }

  function parseSections(text) {
    var sections = [];
    var lines = (text || "").split("\n");
    var structural = maskedNotation(text || "").replace(/^[ \t]*\[annotation\][ \t]*\r?\n[\s\S]*?^[ \t]*\[\/annotation\][ \t]*(?=\r?$)/gm, function (s) { return s.replace(/[^\r\n]/g, " "); }).split("\n");
    var curType = "問題", curLines = [];
    for (var i = 0; i < lines.length; i++) {
      var m = structural[i].trim().match(/^\{\{([^0-9A-Za-z{}]+)\}\}$/);
      if (m) {
        var t = curLines.join("\n").trim();
        if (t) sections.push({ type: curType, text: t });
        curType = m[1]; curLines = [];
      } else {
        curLines.push(lines[i]);
      }
    }
    var last = curLines.join("\n").trim();
    if (last || !sections.length) sections.push({ type: curType, text: last });
    return sections;
  }

  // 並べ替えるのは各1回の解答・解説・全訳だけ。問題や編集注は元の位置に
  // 残す。複数組のある旧データや直前のリード文との対応は壊さない。
  function orderAnswerSections(sections) {
    var types = ["解答", "解説", "全訳"], items = sections || [], found = [];
    for (var i = 0; i < items.length; i++) {
      var rank = types.indexOf(items[i].type);
      if (rank < 0) continue;
      if (found[rank] || (i && items[i - 1].type === "リード文")) return items.slice();
      found[rank] = items[i];
    }
    var ordered = found.filter(Boolean), next = 0;
    return items.map(function (sec) {
      return types.indexOf(sec.type) < 0 ? sec : ordered[next++];
    });
  }

  // 「リード文」セクションは独立したセクションにせず、直後のセクションへ統合する
  // （太字・字下げなし @@** ** で先頭に付け、空行を1つ挟んで元のセクション内容を続ける）。
  // 連続する「リード文」はまとめて統合。直後にセクションが無いまま終わる場合はデータを失わないよう
  // 「リード文」のまま残す。登録・取り込み保存時（settings.js）と表示・印刷・コーパス分析時
  // （viewer.js）の両方で使う共通ロジック。
  function mergeLeadSections(sections) {
    var out = [], pendingLead = [];
    (sections || []).forEach(function (sec) {
      if (sec.type === "リード文") {
        var t = normalizeTags(sec.text).trim();
        if (t) pendingLead.push(t);
        return;
      }
      if (pendingLead.length) {
        var leadBlock = pendingLead.map(function (block) {
          var blockLines = block.split("\n"), freeUntil = -1;
          return blockLines.map(function (line, index) {
            var l = line.trim();
            if (l === ":::注釈") {
              for (var end = index + 1; end < blockLines.length; end++) {
                if (blockLines[end].trim() === ":::") { freeUntil = end; break; }
              }
            }
            if (index <= freeUntil || /^##->[A-Za-z0-9_-]{1,64}(?:[ \t]*,[ \t]*[A-Za-z0-9_-]{1,64})*##$/.test(l)) return line;
            return l ? "@@**" + l + "**" : "";
          }).join("\n");
        }).join("\n\n");
        var body = sec.text || "";
        out.push({ type: sec.type, text: body ? (leadBlock + "\n\n" + body) : leadBlock });
        pendingLead = [];
      } else {
        out.push(sec);
      }
    });
    if (pendingLead.length) out.push({ type: "リード文", text: pendingLead.join("\n\n") });
    return out;
  }

  // 「全訳」セクション冒頭の《タイトル》を抽出（問題種別「長文」の一覧表示用。無ければ空文字）
  function extractZenyakuTitle(text) {
    var zenyaku = parseSections(text).filter(function (s) { return s.type === "全訳"; })[0];
    if (!zenyaku) return "";
    var lines = (zenyaku.text || "").split("\n");
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      var m = l.match(/^(?:@@\s*)?《([^》]+)》/);
      return m ? m[1] : "";
    }
    return "";
  }

  function setImageBase(b) { imageBase = String(b || ""); }
  var markerMeasureContexts = new WeakMap();
  function fitMarker(label) {
    var inner = label.firstElementChild;
    if (!inner) return;
    var view = label.ownerDocument.defaultView;
    // Fullwidth parentheses have large outside sidebearings. Remove only that
    // invisible space before fitting, so it cannot squeeze the central label.
    // Keep the real characters in the DOM for selection and PDF extraction.
    ["open", "close"].forEach(function (side) {
      var bracket = inner.querySelector(".marker-fit-" + side);
      if (!bracket) return;
      var trim = 0;
      if (/[（）]/.test(bracket.textContent)) {
        var style = view.getComputedStyle(bracket);
        var context = markerMeasureContexts.get(label.ownerDocument);
        if (!context) {
          context = label.ownerDocument.createElement("canvas").getContext("2d");
          if (context) markerMeasureContexts.set(label.ownerDocument, context);
        }
        if (context) {
          context.font = style.fontStyle + " " + style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
          var metrics = context.measureText(bracket.textContent);
          if (metrics.actualBoundingBoxRight > 0 && metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight > 0) {
            trim = side === "open" ? -metrics.actualBoundingBoxLeft : metrics.width - metrics.actualBoundingBoxRight;
            trim = Math.max(0, Math.min(trim, metrics.width * .75));
          }
        }
      }
      bracket.style.setProperty("--marker-outside-trim", trim + "px");
    });
    var width = parseFloat(view.getComputedStyle(label).width);
    var natural = parseFloat(view.getComputedStyle(inner).width);
    if (width > 0 && natural > 0) inner.style.setProperty("--marker-fit-scale", String(width / natural));
  }
  // Measure natural item widths in the owning document, including booklet frames.
  // Use each column's widest entry so a long phrase doesn't widen unrelated columns.
  function fitWordBank(bank) {
    var view = bank.ownerDocument.defaultView;
    if (!view || !bank.clientWidth || !bank.children.length) return;
    var style = view.getComputedStyle(bank);
    var usable = bank.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    var gap = parseFloat(style.columnGap) || parseFloat(style.fontSize);
    var widths = Array.from(bank.children, function (item) { return item.offsetWidth; });
    var count = widths.length, requested = Number(bank.dataset.columns);
    var limit = Math.min(count, requested || count, Math.max(1, Math.floor(usable / gap) + 1));
    var best = 1;
    for (var n = limit; n > 1; n--) {
      var maxima = Array(n).fill(0);
      widths.forEach(function (w, i) { maxima[i % n] = Math.max(w, maxima[i % n]); });
      var required = maxima.reduce(function (sum, w) { return sum + w; }, (n - 1) * gap);
      if (required > usable) continue;
      if (best === 1) best = n;
      if (requested || count % n !== 1) { best = n; break; }
    }
    var cols = String(best);
    if (bank.style.getPropertyValue("--bank-cols") !== cols) bank.style.setProperty("--bank-cols", cols);
  }
  if (global.customElements && global.HTMLElement && !global.customElements.get("exam-word-bank")) {
    class ExamWordBank extends global.HTMLElement {
      connectedCallback() {
        var self = this;
        function connect() {
          if (!self.isConnected || !self.children.length) return;
          if (!self.observer && global.ResizeObserver) {
            self.observer = new global.ResizeObserver(function () { fitWordBank(self); });
            self.observer.observe(self);
            Array.from(self.children).forEach(function (item) { self.observer.observe(item); });
          }
          fitWordBank(self);
        }
        connect();
        global.requestAnimationFrame(connect);
      }
      disconnectedCallback() {
        if (this.observer) this.observer.disconnect();
        this.observer = null;
      }
    }
    global.customElements.define("exam-word-bank", ExamWordBank);
  }
  // Explicitly fit isolated booklet documents, which have a separate registry.
  function fitMarkerLabels(root) {
    if (root && root.querySelectorAll) {
      root.querySelectorAll(".marker-parentheses-fit").forEach(fitMarker);
      root.querySelectorAll("exam-word-bank").forEach(fitWordBank);
    }
  }

  // Autonomous custom elements connect for every renderer, including cloned
  // print/measurement documents. Observing intrinsic text width also catches
  // delayed font loads and fallback changes without altering stored text.
  if (global.customElements && global.HTMLElement && !global.customElements.get("exam-marker-fit")) {
    class ExamMarkerFit extends global.HTMLElement {
      connectedCallback() {
        var self = this;
        function connect() {
          if (!self.isConnected || !self.firstElementChild) return;
          if (!self.fitObserver && global.ResizeObserver) {
            self.fitObserver = new global.ResizeObserver(function () { self.fit(); });
            self.fitObserver.observe(self);
            self.fitObserver.observe(self.firstElementChild);
          }
          self.fit();
        }
        connect();
        global.requestAnimationFrame(connect);
      }
      disconnectedCallback() {
        if (this.fitObserver) this.fitObserver.disconnect();
        this.fitObserver = null;
      }
      fit() { fitMarker(this); }
    }
    global.customElements.define("exam-marker-fit", ExamMarkerFit);
    global.addEventListener("beforeprint", function () {
      fitMarkerLabels(global.document);
    });
    // Ink bounds can change even when a newly loaded font has the same advance.
    if (global.document.fonts) {
      global.document.fonts.ready.then(function () { fitMarkerLabels(global.document); });
      global.document.fonts.addEventListener("loadingdone", function () { fitMarkerLabels(global.document); });
    }
  }
  global.Markup = {
    blankHtml: blankHtml, normalizeTags: normalizeTags, render: render, answerLinesHtml: answerLinesHtml, strip: strip, escape: esc, parseSections: parseSections, sectionRanges: sectionRanges,
    questionBadge: questionBadge,
    mergeLeadSections: mergeLeadSections, orderAnswerSections: orderAnswerSections, extractZenyakuTitle: extractZenyakuTitle,
    setImageBase: setImageBase, fitMarkerLabels: fitMarkerLabels
  };
  if (typeof module !== "undefined" && module.exports) module.exports = global.Markup;
})(typeof window === "undefined" ? {} : window);
