/* =====================================================================
   viewer.js — 閲覧ページ (index.html) のロジック
   ===================================================================== */
(function () {
  "use strict";
  var el = UI.el, $ = UI.$, $all = UI.$all, create = UI.create, esc = UI.escapeHtml;

  function displaySchedule(university, year, schedule) {
    return globalThis.ExamScheduleDisplay?.label(university, year, schedule) ?? schedule;
  }

  function displayExamSchedule(exam) {
    return displaySchedule(exam.university_name, exam.year, exam.schedule);
  }

  var SECTION_ICONS = { "問題": "fa-circle-question", "解答": "fa-circle-check", "解説": "fa-comment-dots" };

  // 獨協医科は分割登録した枝問を原本の見出しで表示する。
  // 保存済みラベルを優先し、選択・印刷・お気に入りのキーには内部番号を使う。
  var dokkyoSeven = ["1A", "1B", "2A", "2B", "2C", "3", "4"];
  var dokkyoSix = ["1A", "1B", "2A", "2B", "3", "4"];
  function qLabel(q, exam) {
    if (q.label != null && String(q.label).trim()) return String(q.label).trim();
    var ctx = exam || q._ctx || q;
    var number = q.question_number;
    if (ctx.university_name === "獨協医科") {
      var year = Number(ctx.year);
      if (ctx.schedule === "後期" && (year === 2025 || year === 2026)) {
        // 後期の登録は 2A・3・4。欠けた大問を詰めない。
        if (Number(number) === 2) return "2A";
      } else if (ctx.schedule === "前期" ||
                 (ctx.schedule === "1日目" && (year === 2017 || (year >= 2021 && year <= 2025)))) {
        if (year >= 2015 && year <= 2022) return dokkyoSeven[number - 1] || String(number);
        if (year >= 2023 && year <= 2026) return dokkyoSix[number - 1] || String(number);
      }
    }
    return String(number);
  }

  function normalizeQuestionLabel(value) {
    return String(value).normalize("NFKC").replace(/\s+/g, "").replace(/^大問/, "").toUpperCase();
  }

  function matchesQuestionLabel(row, input) {
    var label = normalizeQuestionLabel(qLabel(row));
    var kyorinReading = row.university_name === "杏林" && /^\d+[AB]$/.test(label);
    if (row.university_name !== "獨協医科" && !kyorinReading && /^\d+$/.test(input)) return Number(row.question_number) === Number(input);
    return label === input || (/^\d+$/.test(input) && label.replace(/[A-Z]$/, "") === input);
  }

  // problem_text を実際に表示・印刷・分析で使うセクション一覧へ（「リード文」は直後のセクションへ統合済み）。
  // 保存されている独立セクションを表示時だけ統合する。旧形式の統合済みデータも
  // そのまま表示できるよう、ここで一元的に処理する。
  function examSections(problemText) {
    var raw = Markup.parseSections(problemText || "");
    var merged = Markup.mergeLeadSections(raw);
    var bodyTexts = raw.filter(function (sec) { return sec.type === "本文"; }).map(function (sec) { return sec.text; });
    var bodyIndex = 0;
    merged.forEach(function (sec) {
      if (sec.type === "本文") sec.metricText = bodyTexts[bodyIndex++];
    });
    return merged;
  }

  function saveOpenExam(examId, qnum) { try { sessionStorage.setItem("exam_open_id", examId + ":" + qnum); } catch (e) {} }
  function clearOpenExam() { try { sessionStorage.removeItem("exam_open_id"); } catch (e) {} }
  function getOpenExam() {
    try {
      var v = sessionStorage.getItem("exam_open_id");
      if (!v) return null;
      var parts = v.split(":");
      return { examId: Number(parts[0]), qnum: parts[1] ? Number(parts[1]) : null };
    } catch (e) { return null; }
  }

  var TAB_DEFS = {
    search:    { id: "search",    label: "通常検索",   icon: "fa-table-list" },
    tree:      { id: "tree",      label: "ツリー検索", icon: "fa-sitemap" },
    favorites: { id: "favorites", label: "お気に入り", icon: "fa-star" },
    corpus:    { id: "corpus",    label: "コーパス検索", icon: "fa-language" },
    print:     { id: "print",     label: "問題印刷",   icon: "fa-print" }
  };
  // コーパス検索は一時的に非表示。保存済みのタブ順も Store.getTabOrder がここに合わせて除外する。
  var DEFAULT_ORDER = ["tree", "search", "favorites", "print"];

  // 状態
  var state = {
    filter: { word: "", universityName: "", year: "", schedule: "", qnum: "", category: "", wordsMin: "", wordsMax: "", level: "" },
    rows: [],
    sortedRows: [],
    sort: { key: "year", dir: "desc" },
    nav: { examId: null, qnum: null },
    config: null,
    corpus: null,
    // null = 制限なし。配列なら該当値のみ対象（値は文字列で保持）
    // null = 制限なし。配列なら該当値のみ対象（値は文字列で保持）。sections は対象セクション種別。
    corpusFilter: { universities: null, years: null, schedules: null, categories: null, sections: ["問題", "本文", "設問"] },
    levelStats: null,
    levelListName: "",
    covOffList: null,
    covListName: "",
    printExam: null,     // 印刷タブで構築した {year,university_name,schedule,questions[]}
    // 印刷タブで選んだ対象。kind="exam" は大学/年度/方式、kind="favFolder" はお気に入りフォルダ
    printSel: { kind: "exam", uni: "", year: "", sched: "", folderId: null },
    printQSel: {},       // 印刷タブで選んだ大問（key=question_number文字列, value=真偽。未設定は印刷対象）
    longLevel: null,     // 長文レベルのキャッシュ {src, byKey, cutoffs}（四分位の相対難易度帯用）
    printTreeLoaded: false,
    treeLoaded: false,   // ツリー検索を読み込み済みか
    uniReading: {},      // 大学名 → よみがな（五十音ソート用）
    uniAbbr: {},         // 大学名 → 略称（表示用。無ければ正式名）
    charts: {},
    favSet: null,        // ログイン中ユーザーのお気に入り Set("examId:qnum")。null=未取得
    favRows: [],         // お気に入りタブ表示用（Api.getFavorites の favorites）
    favFolders: [],        // お気に入りフォルダ（Api.getFavorites の folders）
    favSections: [],       // お気に入りのセクション見出し（Api.getFavorites の sections。中身を持たない）
    favCollapsed: Store.getFavCollapsed(),  // 折りたたみ中のフォルダ id → true（デフォルトは展開表示。この端末に保存）
    favDrag: null          // ドラッグ中のノード情報。null=非ドラッグ中
  };

  // 大学名の並び替え比較（よみがな優先 → 名前。ともに ja ロケール）
  function uniCmp(a, b) {
    var ra = state.uniReading[a] || a, rb = state.uniReading[b] || b;
    return ra.localeCompare(rb, "ja") || a.localeCompare(b, "ja");
  }

  // メインタブ（ツリー検索/通常検索/お気に入り/コーパス検索/問題印刷）を Store のタブ順から
  // 構築する。ログイン時のアカウント同期（syncTabOrderFromAccount）でも呼び直せるよう独立させている。
  function buildMainTabs(active) {
    var order = Store.getTabOrder("main", DEFAULT_ORDER);
    if (DEFAULT_ORDER.indexOf(active) < 0) active = order[0];
    UI.buildTabs({
      tabsEl: el("main-tabs"), order: order, defs: TAB_DEFS, active: active, page: "main", iconOnly: true,
      draggable: true,
      onChange: function (id) {
        Store.setLastTab("main", id);
        if (id === "corpus") refreshCorpusLists();
        if (id === "print") openPrintTab();
        if (id === "tree") loadTree();
        if (id === "favorites") loadFavorites();
      }
    });
    UI.setActiveTab(el("main-tabs"), active);
    return active;
  }

  // タブバー上でタブ自体をドラッグ（スマホはタップ長押し）して左右に並べ替える。
  // 掴み手（.grip）を置く余地が無いのでタブ全体を掴み手にし、長押し確定までは
  // タブバーの横スクロール・タップでのタブ切り替えを従来どおり行えるようにしている。
  // イベント委任なので init で1回だけ配線すればよい（buildMainTabs での再描画に追従する）。
  function wireMainTabsDrag() {
    var tabsEl = el("main-tabs");
    if (!tabsEl) return;
    UI.makeSortableList(tabsEl, {
      itemSelector: ".tab",
      idAttr: "data-tab",
      handleSelector: null,   // タブ全体を掴み手にする
      horizontal: true,       // 左右に並べ替え
      touchDragClass: "tabs-dragging-touch",
      ghostHtml: function (tab) {
        return tab.innerHTML + '<span>' + esc(tab.getAttribute("title") || "") + "</span>";
      },
      onReorder: function (order) {
        Store.setTabOrder("main", order);
        var normalized = Store.getTabOrder("main", DEFAULT_ORDER);
        var activeBtn = $(".tab.active", tabsEl);
        buildMainTabs(activeBtn ? activeBtn.getAttribute("data-tab") : Store.getLastTab("main"));
        UI.toast("タブの並び順を更新しました", "ok");
        // ログイン中はアカウントに紐づけて保存し、他端末・設定ページにも反映されるようにする
        Store.pushTabOrderToAccount("main", normalized);
      }
    });
  }

  var inlineQuestionEditor = null, examOpenEpoch = 0;
  function inlineContextKey(examId, qnum) { return String(examId) + ":" + String(qnum ?? "all"); }

  /* ---------------- 初期化 ---------------- */
  async function init() {
    if (window.Auth && Auth.prepare && !await Auth.prepare()) return;
    // サイトタイトル
    var title = Store.getSiteTitle();
    el("site-title").textContent = title;
    el("site-subtitle").textContent = Store.getSiteSubtitle();
    document.title = title;

    // ナビリンクを独自ドメイン基準に（リンク切れ防止）
    UI.applyDomainLinks();
    // 画像記法 ![](/api/image/..) の解決基準を Worker URL に
    if (Markup.setImageBase) Markup.setImageBase(Store.getWorkerUrl() || "");

    // タブ構築
    var active = buildMainTabs(Store.getLastTab("main"));
    wireMainTabsDrag();
    if (active === "corpus") refreshCorpusLists(); else ensureCorpusControls();
    if (active === "print") openPrintTab();
    if (active === "tree") loadTree();
    if (active === "favorites") loadFavorites();

    // モーダル配線
    UI.wireModal(el("search-modal"));
    UI.wireModal(el("exam-modal"));
    if (window.ExamInlineEditor) inlineQuestionEditor = window.ExamInlineEditor.install({
      render: function (label, text) {
        return renderDisplayContent(label,text,{optimizeChoices:true,optimizeAnswers:true,compactCommentary:true,answerLines:"placeholder"},text);
      },
      refresh: function (expected) {
        var id = state.nav.examId, qnum = state.nav.qnum;
        if (expected !== inlineContextKey(id,qnum)) return;
        var ticket = ++examOpenEpoch;
        Api.getExam(id).then(function (data) {
          if (ticket !== examOpenEpoch) return;
          if (isExamFavorited(id)) Store.setCachedExam(id,data);
          if (el("exam-modal").classList.contains("open")) renderExamData(data,qnum);
        }).catch(function () { UI.toast("保存しました。表示の更新には開き直してください。","ok"); });
      }
    });
    UI.wireModal(el("level-detail-modal"));
    // 試験モーダルを閉じたとき、保存済み exam ID をクリア
    var _examModal = el("exam-modal");
    _examModal.addEventListener("mousedown", function (e) { if (e.target === _examModal) clearOpenExam(); });
    $all("[data-close]", _examModal).forEach(function (b) { b.addEventListener("click", clearOpenExam); });
    el("btn-open-search").addEventListener("click", openSearch);
    el("btn-open-search-2").addEventListener("click", openSearch);
    if (el("btn-onboarding")) el("btn-onboarding").addEventListener("click", startOnboarding);
    el("sm-run").addEventListener("click", runSearch);
    if (el("sm-category")) el("sm-category").addEventListener("change", toggleWordsRow);
    el("sm-university").addEventListener("change", updateScheduleOptionLabels);
    el("sm-year").addEventListener("change", updateScheduleOptionLabels);
    el("btn-clear-filter").addEventListener("click", clearFilter);
    // 難易度の重み設定モーダル
    if (el("level-weight-modal")) {
      UI.wireModal(el("level-weight-modal"));
      if (el("sm-level-weight")) el("sm-level-weight").addEventListener("click", openLevelWeight);
      if (el("lw-range")) el("lw-range").addEventListener("input", updateLevelWeightLabels);
      if (el("lw-save")) el("lw-save").addEventListener("click", saveLevelWeight);
    }
    el("btn-run-corpus").addEventListener("click", runCorpus);
    UI.wireModal(el("corpus-filter-modal"));
    el("btn-corpus-filter").addEventListener("click", openCorpusFilter);
    el("cf-apply").addEventListener("click", applyCorpusFilterModal);
    el("cf-reset").addEventListener("click", function () {
      $all('#corpus-filter-body input[type="checkbox"]').forEach(function (b) { b.checked = true; });
    });
    el("exam-print").addEventListener("click", printExam);
    el("exam-copy").addEventListener("click", copyExam);
    el("exam-fontsize").addEventListener("click", cycleFontSize);
    applyFontSize(Store.getFontSize());
    el("exam-prev").addEventListener("click", function () {
      var idx = findNavIndex();
      if (idx > 0) { var r = state.sortedRows[idx - 1]; openExam(r.exam_id, r.question_number); }
    });
    el("exam-next").addEventListener("click", function () {
      var idx = findNavIndex();
      if (idx >= 0 && idx < state.sortedRows.length - 1) { var r = state.sortedRows[idx + 1]; openExam(r.exam_id, r.question_number); }
    });
    el("exam-show-all").addEventListener("click", function () {
      if (state.nav.examId != null) openExam(state.nav.examId, null);
    });
    // WebMCP の exam_open_question から、既存の閲覧処理をそのまま呼び出す。
    // イベント経由にすることで WebMCP 側へ画面内部の関数を公開しない。
    window.addEventListener("exam:webmcp-open-question", function (event) {
      var detail = event && event.detail ? event.detail : {};
      var examId = Number(detail.examId);
      var questionNumber = Number(detail.questionNumber);
      if (Number.isInteger(examId) && examId > 0 && Number.isInteger(questionNumber) && questionNumber > 0) {
        openExam(examId, questionNumber);
      }
    });

    // Googleログイン（Firebase Auth）
    wireAuth();
    var favBtn = el("exam-favorite");
    if (favBtn) favBtn.addEventListener("click", openFavoriteAddModal);
    var favRefresh = el("btn-favorites-refresh");
    if (favRefresh) favRefresh.addEventListener("click", function () { loadFavorites(true); });
    if (el("favorite-folder-modal")) {
      UI.wireModal(el("favorite-folder-modal"));
      var favNewFolderBtn = el("btn-favorites-new-folder");
      if (favNewFolderBtn) favNewFolderBtn.addEventListener("click", function () { openFavoriteFolderModal({ mode: "create", kind: "folder", parentId: null }); });
      var favNewSectionBtn = el("btn-favorites-new-section");
      if (favNewSectionBtn) favNewSectionBtn.addEventListener("click", function () { openFavoriteFolderModal({ mode: "create", kind: "section", parentId: null }); });
      if (el("fav-folder-save")) el("fav-folder-save").addEventListener("click", saveFavoriteFolderModal);
    }
    if (el("favorite-copy-modal")) {
      UI.wireModal(el("favorite-copy-modal"));
      if (el("fav-copy-save")) el("fav-copy-save").addEventListener("click", saveFavoriteCopyModal);
    }
    if (el("favorite-add-modal")) {
      UI.wireModal(el("favorite-add-modal"));
      if (el("fav-add-save")) el("fav-add-save").addEventListener("click", saveFavoriteAddModal);
      el("fav-add-folder").addEventListener("change", updateFavoriteAddControls);
      el("fav-add-new-folder").addEventListener("click", function () { toggleFavoriteAddCreate(el("fav-add-create").hidden); });
      el("fav-add-create-cancel").addEventListener("click", function () { toggleFavoriteAddCreate(false); });
      el("fav-add-create-save").addEventListener("click", createFavoriteAddFolder);
    }
    initFavoritesArea();

    // ツリー検索 再読み込み
    var treeRefresh = el("btn-tree-refresh");
    if (treeRefresh) treeRefresh.addEventListener("click", function () { loadTree(true); });

    // 問題印刷タブ
    el("pr-favorite-settings-save").addEventListener("click", saveFavoritePrintProfile);
    document.addEventListener("change", function (event) {
      var profile = favoritePrintProfile;
      if (!profile || profile.selection !== state.printSel || multiPrint.enabled || profile.loading || profile.busy || profile.error) return;
      if (event.target.closest("#pr-settings-modal") || event.target.hasAttribute("data-prsec")) {
        profile.message = "印刷設定に未保存の変更があります"; renderFavoritePrintProfile();
      }
    });
    if (el("pr-duration")) {
      el("pr-duration").checked = Store.getPrintDuration();
      el("pr-duration").addEventListener("change", function () {
        Store.setPrintDuration(el("pr-duration").checked);
        renderPrintPreview();
      });
      el("pr-duration-save-university").addEventListener("click", function () { savePrintDuration("university_minutes"); });
      el("pr-duration-save-exam").addEventListener("click", function () { savePrintDuration("exam_minutes"); });
      el("pr-duration-reset").addEventListener("click", function () { savePrintDuration("exam_minutes", true); });
      bindDurationCsv();
    }
    el("pr-cover").addEventListener("change", function () {
      if (el("pr-name-field")) el("pr-name-field").disabled = !el("pr-cover").checked;
      renderPrintPreview();
    });
    if (el("pr-name-field")) {
      el("pr-name-field").checked = Store.getPrintNameField();
      el("pr-name-field").disabled = !el("pr-cover").checked;
      el("pr-name-field").addEventListener("change", function () {
        Store.setPrintNameField(el("pr-name-field").checked);
        renderPrintPreview();
      });
    }
    el("pr-fontsize").value = Store.getPrintFontSize();
    el("pr-fontsize").addEventListener("change", function () {
      Store.setPrintFontSize(el("pr-fontsize").value);
      renderPrintPreview();
    });
    el("pr-lineheight").value = Store.getPrintLineHeight();
    el("pr-lineheight").addEventListener("change", function () {
      Store.setPrintLineHeight(el("pr-lineheight").value);
      renderPrintPreview();
    });
    // 「問題」「本文」「設問」のラベルを外す / 大問ごとに改ページ（この端末に保存）
    if (el("pr-hide-labels")) {
      el("pr-hide-labels").checked = Store.getPrintHideLabels();
      el("pr-hide-labels").addEventListener("change", function () {
        Store.setPrintHideLabels(el("pr-hide-labels").checked);
        renderPrintPreview();
      });
    }
    // 大問／セクションごとの改ページ・パート見出しの有無は、問題面と解答・解説面で別々に設定する
    [["pr-qbreak-q", "q", "break"], ["pr-qbreak-a", "a", "break"],
     ["pr-sbreak-q", "q", "sbreak"], ["pr-sbreak-a", "a", "sbreak"],
     ["pr-hide-head-q", "q", "head"], ["pr-hide-head-a", "a", "head"]].forEach(function (t) {
      var box = el(t[0]);
      if (!box) return;
      var side = t[1], kind = t[2];
      box.checked = kind === "break" ? Store.getPrintQPageBreak(side)
        : kind === "sbreak" ? Store.getPrintSectionPageBreak(side)
        : Store.getPrintHidePartHead(side);
      box.addEventListener("change", function () {
        if (kind === "break") Store.setPrintQPageBreak(side, box.checked);
        else if (kind === "sbreak") Store.setPrintSectionPageBreak(side, box.checked);
        else Store.setPrintHidePartHead(side, box.checked);
        renderPrintPreview();
      });
    });
    if (el("pr-qsubtitle")) {
      el("pr-qsubtitle").checked = Store.getPrintQSubtitle();
      el("pr-qsubtitle").addEventListener("change", function () {
        Store.setPrintQSubtitle(el("pr-qsubtitle").checked);
        renderPrintSectionControls();
        renderPrintPreview();
      });
    }
    if (el("pr-renumber")) {
      el("pr-renumber").checked = Store.getPrintRenumber();
      el("pr-renumber").addEventListener("change", function () {
        Store.setPrintRenumber(el("pr-renumber").checked);
        renderPrintPreview();
      });
    }
    if (el("pr-line-refs")) {
      el("pr-line-refs").checked = localStorage.getItem("print_line_refs") === "1";
      el("pr-line-refs").addEventListener("change", function () {
        localStorage.setItem("print_line_refs", el("pr-line-refs").checked ? "1" : "0");
        renderPrintPreview();
      });
    }
    if (el("pr-linenum")) {
      el("pr-linenum").checked = Store.getPrintLineNumbers();
      el("pr-linenum").addEventListener("change", function () {
        Store.setPrintLineNumbers(el("pr-linenum").checked);
        renderPrintPreview();
      });
    }
    var pageNumberStyle = el("pr-page-number-style");
    pageNumberStyle.value = Store.getPrintPageNumberStyle();
    pageNumberStyle.disabled = !el("pr-page-numbers").checked;
    pageNumberStyle.addEventListener("change", function () {
      Store.setPrintPageNumberStyle(pageNumberStyle.value); renderPrintPreview();
    });
    el("pr-page-numbers").addEventListener("change", function () {
      pageNumberStyle.disabled = !el("pr-page-numbers").checked;
    });
    [["pr-answer-left", "getPrintAnswerLeft", "setPrintAnswerLeft"],
     ["pr-page-numbers", "getPrintPageNumbers", "setPrintPageNumbers"],
     ["pr-question-exam-break", "getPrintQuestionExamPageBreak", "setPrintQuestionExamPageBreak"],
     ["pr-answer-exam-break", "getPrintAnswerExamPageBreak", "setPrintAnswerExamPageBreak"],
     ["pr-optimize-footnotes", "getPrintOptimizeFootnotes", "setPrintOptimizeFootnotes"],
     ["pr-optimize-answers", "getPrintOptimizeAnswers", "setPrintOptimizeAnswers"],
     ["pr-compact-commentary", "getPrintCompactCommentary", "setPrintCompactCommentary"]].forEach(function (setting) {
      var control = el(setting[0]);
      if (!control) return;
      control.checked = Store[setting[1]]();
      if (setting[0] === "pr-page-numbers") pageNumberStyle.disabled = !control.checked;
      control.addEventListener("change", function () {
        Store[setting[2]](control.checked); renderPrintPreview();
      });
    });
    if (el("pr-optimize-choices")) {
      el("pr-optimize-choices").checked = Store.getPrintOptimizeChoices();
      el("pr-optimize-choices").addEventListener("change", function () {
        Store.setPrintOptimizeChoices(el("pr-optimize-choices").checked);
        renderPrintPreview();
      });
    }
    if (el("pr-writing-space")) {
      el("pr-writing-space").checked = Store.getPrintWritingSpace();
      el("pr-writing-space").addEventListener("change", function () {
        Store.setPrintWritingSpace(el("pr-writing-space").checked);
        renderPrintPreview();
      });
    }
    if (el("pr-writing-lines")) {
      el("pr-writing-lines").value = String(Store.getPrintWritingLines());
      el("pr-writing-lines").addEventListener("change", function () {
        Store.setPrintWritingLines(el("pr-writing-lines").value);
        renderPrintPreview();
      });
    }
    if (el("pr-grayscale")) {
      el("pr-grayscale").checked = Store.getPrintGrayscale();
      el("pr-grayscale").addEventListener("change", function () {
        Store.setPrintGrayscale(el("pr-grayscale").checked);
        renderPrintPreview();
      });
    }
    wirePrintModals();
    wireMultiPrint();
    if (!window.Auth) { restorePrintDraft(); if (active === "print") loadPrintPreview(); }
    window.addEventListener("pagehide", savePrintDraft);
    el("btn-print-run").addEventListener("click", runPrint);
    el("btn-print-run-2").addEventListener("click", runPrint);

    // 検索モーダル内タブ
    $all("#search-modal-tabs .tab").forEach(function (t) {
      t.addEventListener("click", function () {
        var id = t.getAttribute("data-mtab");
        $all("#search-modal-tabs .tab").forEach(function (x) { x.classList.toggle("active", x === t); });
        $all("[data-mpanel]", el("search-modal")).forEach(function (p) {
          p.style.display = p.getAttribute("data-mpanel") === id ? "" : "none";
        });
      });
    });

    if (!Store.getWorkerUrl()) {
      el("results-area").innerHTML = noWorkerHtml();
      return;
    }
    var _saved = getOpenExam();
    el("results-area").innerHTML = '<div class="card"><div class="empty">検索条件を指定すると結果を表示します。<br><button class="btn primary" id="btn-start-search" type="button">検索する</button></div></div>';
    el("btn-start-search").addEventListener("click", openSearch);
    loadConfig();
    if (_saved) openExam(_saved.examId, _saved.qnum);
  }

  function noWorkerHtml() {
    return '<div class="card"><div class="empty"><i class="fa-solid fa-plug-circle-xmark ic"></i>' +
      'Worker URL が未設定です。<br><a href="setting/">設定ページ →「接続設定」</a> で Worker URL を登録してください。</div></div>';
  }

  /* ---------------- 設定読み込み（年度/大学/方式の選択肢） ---------------- */
  function loadConfig() {
    return Promise.all([
      Api.getConfig().catch(function () { return {}; }),
      Api.getUniversities().catch(function () { return { universities: [] }; })
    ]).then(function (res) {
      var cfg = res[0] || {}, unis = (res[1] && res[1].universities) || [];
      state.config = cfg;
      // 大学名 → 略称／よみがなのマップ（表示・五十音ソート用）
      state.uniAbbr = {};
      unis.forEach(function (u) {
        if (!u || !u.name) return;
        if (u.abbreviation) state.uniAbbr[u.name] = u.abbreviation;
        if (u.reading) state.uniReading[u.name] = u.reading;
      });
      // タイトルは Worker 側設定があれば優先（未保存ならローカル）
      if (cfg.site_title) {
        el("site-title").textContent = cfg.site_title;
        document.title = cfg.site_title;
      }
      if (cfg.site_subtitle) {
        Store.setSiteSubtitle(cfg.site_subtitle);
        el("site-subtitle").textContent = cfg.site_subtitle;
      }
      // 独自ドメインが Worker 側にあり、ローカル未設定なら取り込んでリンク再適用
      if (cfg.custom_domain && !Store.getCustomDomain()) {
        Store.setCustomDomain(cfg.custom_domain);
        UI.applyDomainLinks();
      }
      fillSelect(el("sm-year"), cfg.year_presets || [], "指定なし");
      fillSelect(el("sm-schedule"), cfg.schedules || [], "指定なし");
      fillSelect(el("sm-university"), unis.map(function (u) { return u.name; }).sort(uniCmp), "指定なし");
      fillSelect(el("sm-category"), cfg.question_categories || [], "指定なし");
      updateScheduleOptionLabels();
    });
  }

  function fillSelect(sel, items, placeholder) {
    sel.innerHTML = '<option value="">' + esc(placeholder) + "</option>";
    items.forEach(function (it) {
      var o = create("option"); o.value = it; o.textContent = it; sel.appendChild(o);
    });
  }

  /* ---------------- 検索モーダル ---------------- */
  // 種別=長文 のときだけ語数・難易度の絞り込み欄を表示
  function toggleWordsRow() {
    var on = el("sm-category") && el("sm-category").value === "長文";
    if (el("sm-words-row")) el("sm-words-row").style.display = on ? "" : "none";
    if (el("sm-level-row")) el("sm-level-row").style.display = on ? "" : "none";
  }

  /* ---- 難易度の重み設定（語彙 : 文長。Worker config で全端末共有） ---- */
  function updateLevelWeightLabels() {
    var v = Number(el("lw-range").value);
    el("lw-vocab-val").textContent = v;
    el("lw-sent-val").textContent = 100 - v;
  }
  function openLevelWeight() {
    el("lw-range").value = String(Math.round(difficultyWeights().vocab * 100));
    el("lw-status").textContent = "";
    updateLevelWeightLabels();
    UI.openModal(el("level-weight-modal"));
  }
  function saveLevelWeight() {
    var v = Math.max(0, Math.min(1, Number(el("lw-range").value) / 100));
    Store.setDifficultyVocabWeight(v);
    state.longLevel = null;  // 重み変更で相対帯を再計算
    UI.toast("重みを保存しました（この端末）", "ok");
    UI.closeModal(el("level-weight-modal"));
    if (state.filter.category === "長文") loadResults();  // 表示中なら反映
  }
  // 「？」ボタンから開始する使い方ガイド（Onboarding.start は onboarding.js の汎用エンジン）
  function startOnboarding() {
    var steps = [
      { target: ".brand", title: "ようこそ", text: "英語の入試問題を検索・閲覧できるデータベースです。学習や教材研究にご活用ください。" },
      { target: "#btn-open-search", title: "検索", text: "大学名・年度・方式・キーワードなどの条件で入試問題を検索できます。" },
      { target: '.tab[data-tab="search"]', title: "通常検索", text: "検索結果を表形式の一覧で確認できます。" },
      { target: '.tab[data-tab="tree"]', title: "ツリー検索", text: "大学 → 年度 → 方式 → 大問 の順にたどって問題を開けます。" },
      { target: '.tab[data-tab="favorites"]', title: "お気に入り", text: "問題閲覧画面の星アイコンで登録した大問がここに並びます。フォルダ分けやドラッグ＆ドロップでの並べ替えも可能です（Googleログインが必要）。" },
      { target: '.tab[data-tab="corpus"]', title: "コーパス検索", text: "登録済みの英文を対象に、頻度リストやKWICコンコーダンス、語彙レベルのカバー率などを分析できます。" },
      { target: '.tab[data-tab="print"]', title: "問題印刷", text: "大学・年度・方式を選んで、大問ごとに問題を印刷用に出力できます。" },
      { target: "#btn-login", title: "ログイン", text: "Googleでログインすると、お気に入り機能が使えるようになります。" }
    ];
    // 対象要素が存在していても hidden/display:none で実際には見えない場合はスキップする
    // （ログイン中は #btn-login が非表示になり、スポットライトが潰れて表示されてしまうため）
    Onboarding.start(steps.filter(function (s) {
      var t = document.querySelector(s.target);
      return t && t.getClientRects().length > 0;
    }));
  }
  function updateScheduleOptionLabels() {
    var university = el("sm-university").value, year = el("sm-year").value;
    Array.from(el("sm-schedule").options).forEach(function (option) {
      if (option.value) option.textContent = displaySchedule(university, year, option.value);
    });
  }

  function openSearch() {
    el("sm-word").value = state.filter.word;
    el("sm-university").value = state.filter.universityName;
    el("sm-year").value = state.filter.year;
    el("sm-schedule").value = state.filter.schedule;
    updateScheduleOptionLabels();
    el("sm-qnum").value = state.filter.qnum;
    el("sm-category").value = state.filter.category;
    if (el("sm-words-min")) el("sm-words-min").value = state.filter.wordsMin;
    if (el("sm-words-max")) el("sm-words-max").value = state.filter.wordsMax;
    if (el("sm-level")) el("sm-level").value = state.filter.level;
    toggleWordsRow();
    UI.openModal(el("search-modal"));
  }
  function runSearch() {
    state.filter = {
      word: el("sm-word").value.trim(),
      universityName: el("sm-university").value,
      year: el("sm-year").value,
      schedule: el("sm-schedule").value,
      qnum: normalizeQuestionLabel(el("sm-qnum").value),
      category: el("sm-category").value,
      wordsMin: el("sm-words-min") ? el("sm-words-min").value.trim() : "",
      wordsMax: el("sm-words-max") ? el("sm-words-max").value.trim() : "",
      level: el("sm-level") ? el("sm-level").value : ""
    };
    UI.closeModal(el("search-modal"));
    UI.setActiveTab(el("main-tabs"), "search");
    Store.setLastTab("main", "search");
    loadResults();
  }
  function clearFilter() {
    state.filter = { word: "", universityName: "", year: "", schedule: "", qnum: "", category: "", wordsMin: "", wordsMax: "", level: "" };
    loadResults();
  }

  // 難易度ロジックは共有モジュール Difficulty(difficulty.js) に集約。以下は薄いラッパ。
  var LEVEL_BAND_LABEL = Difficulty.BAND_LABEL;
  function bodyWordCount(q) { return Difficulty.wordCount(Difficulty.bodyText(q)); }
  function difficultyWeights() { return Difficulty.weights(); }
  // 本文セクションの生テキスト → { score, band }（帯は取得済み四分位、無ければ絶対フォールバック）
  function sectionDifficulty(rawText) {
    var d = Difficulty.detailForText(rawText);
    return { score: d.score, band: Difficulty.band(d.score, state.longLevel ? state.longLevel.cutoffs : null),
      fk: d.fk, words: d.words };
  }
  // 登録済み「長文」大問のレベル分布（四分位境界つき）を state.corpus 単位でキャッシュ。
  function ensureLongLevels() {
    var w = Difficulty.weights();
    if (state.longLevel && state.longLevel.src === state.corpus && state.longLevel.wv === w.vocab) return state.longLevel;
    var r = Difficulty.corpusLevels(state.corpus || [], w);
    state.longLevel = { src: state.corpus, wv: w.vocab, byKey: r.byKey, cutoffs: r.cutoffs };
    return state.longLevel;
  }

  /* ---------------- 結果テーブル ---------------- */
  function loadResults() {
    if (!Store.getWorkerUrl()) { el("results-area").innerHTML = noWorkerHtml(); return; }
    updateFilterSummary();
    el("results-area").innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> 読み込み中…</div></div>';
    // 種別=長文 のときは本文語数を表示・絞り込みするためコーパス全文を併用（キャッシュ）
    var needWords = state.filter.category === "長文";
    var searchP = Api.search({
      word: state.filter.word, universityName: state.filter.universityName,
      year: state.filter.year, schedule: state.filter.schedule,
      category: state.filter.category, includeTitles: 0
    });
    var corpusP = !needWords ? Promise.resolve(null)
      : (state.corpus ? Promise.resolve({ questions: state.corpus }) : Api.getCorpus());
    Promise.all([searchP, corpusP]).then(function (res) {
      var data = res[0];
      if (res[1]) state.corpus = res[1].questions || state.corpus;
      var rows = (data.results || []).map(function (r) {
        return {
          exam_id: r.exam_id, question_id: r.question_id,
          question_number: r.question_number, label: r.label || "", category: r.category || "",
          university_name: r.university_name, year: r.year,
          schedule: r.schedule, occurrences: r.total_occurrences || 0
        };
      });
      // 大問番号フィルタ（クライアント側）
      if (state.filter.qnum) {
        var qn = normalizeQuestionLabel(state.filter.qnum);
        rows = rows.filter(function (r) { return matchesQuestionLabel(r, qn); });
      }
      // 語数・語彙レベルの付与・絞り込み（種別=長文 のとき）
      if (needWords) {
        var corpusByKey = {};
        (state.corpus || []).forEach(function (q) { corpusByKey[q.exam_id + ":" + q.question_number] = q; });
        var ll = ensureLongLevels();
        rows.forEach(function (r) {
          var key = r.exam_id + ":" + r.question_number;
          var q = corpusByKey[key];
          r.words = q ? bodyWordCount(q) : 0;
          var e = ll.byKey[key];
          r.level = e ? e.score : 0;
          r.levelVocab = e ? e.vocab : 0;
          r.levelAsl = e ? e.asl : 0;
          r.fk = e ? e.fk : null;
          r.levelBand = Difficulty.band(r.level, ll.cutoffs);
        });
        var mn = state.filter.wordsMin !== "" ? Number(state.filter.wordsMin) : null;
        var mx = state.filter.wordsMax !== "" ? Number(state.filter.wordsMax) : null;
        if (mn != null && !isNaN(mn)) rows = rows.filter(function (r) { return r.words >= mn; });
        if (mx != null && !isNaN(mx)) rows = rows.filter(function (r) { return r.words <= mx; });
        if (state.filter.level) rows = rows.filter(function (r) { return r.levelBand === state.filter.level; });
      }
      state.rows = rows;
      renderTable();
    }).catch(function (e) {
      el("results-area").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div></div>";
    });
  }

  // 大問番号の表示（GROUP_CONCAT された番号を整列・重複除去して整形）
  function fmtQNums(matching, count) {
    var nums = String(matching || "").split(",").map(function (x) { return Number(x.trim()); })
      .filter(function (n) { return !isNaN(n); });
    var uniq = [];
    nums.sort(function (a, b) { return a - b; }).forEach(function (n) { if (uniq.indexOf(n) < 0) uniq.push(n); });
    return uniq.length ? uniq.join(", ") : String(count || 0);
  }

  function updateFilterSummary() {
    var f = state.filter, parts = [];
    if (f.word) parts.push('キーワード「' + f.word + '」');
    if (f.year) parts.push(f.year + "年");
    if (f.universityName) parts.push(f.universityName);
    if (f.schedule) parts.push(displaySchedule(f.universityName, f.year, f.schedule));
    if (f.qnum) parts.push("大問" + f.qnum);
    if (f.category) parts.push(f.category);
    if (f.category === "長文" && (f.wordsMin !== "" || f.wordsMax !== "")) {
      parts.push("語数 " + (f.wordsMin !== "" ? f.wordsMin : "0") + "〜" + (f.wordsMax !== "" ? f.wordsMax : "∞"));
    }
    if (f.category === "長文" && f.level) parts.push("難易度 " + (LEVEL_BAND_LABEL[f.level] || f.level));
    el("filter-summary").textContent = parts.length ? parts.join(" / ") + " で絞り込み中" : "すべての入試問題を表示中";
  }

  function renderTable() {
    var rows = state.rows.slice();
    var key = state.sort.key, dir = state.sort.dir === "asc" ? 1 : -1;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (key === "year" || key === "question_number" || key === "occurrences" || key === "words" || key === "level") { av = Number(av) || 0; bv = Number(bv) || 0; }
      else { av = String(av || "").toLowerCase(); bv = String(bv || "").toLowerCase(); }
      return av < bv ? -1 * dir : av > bv ? 1 * dir : 0;
    });

    if (!rows.length) {
      el("results-area").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>該当する入試問題がありません。</div></div>';
      return;
    }

    var showOcc = !!state.filter.word;
    var showWords = state.filter.category === "長文";
    var sameCtx = rows.length > 0 && rows.every(function (r) {
      return r.year === rows[0].year && r.university_name === rows[0].university_name && r.schedule === rows[0].schedule;
    });
    var cols = [
      { key: "year", label: "年度" },
      { key: "university_name", label: "大学" },
      { key: "schedule", label: "方式" },
      { key: "question_number", label: "大問" },
      { key: "category", label: "種別" }
    ];
    if (showWords) cols.push({ key: "words", label: "語数" });
    if (showWords) cols.push({ key: "level", label: "レベル" });
    if (showOcc) cols.push({ key: "occurrences", label: "出現回数" });

    var tableCls = "data exam-list-table" + (showWords ? " has-words" : "") + (showOcc ? " has-occ" : "") + (sameCtx ? " same-exam-context" : "");
    var html = '<div class="table-wrap exam-list-wrap"><table class="' + tableCls + '"><colgroup>' +
      '<col class="col-year"><col class="col-uni"><col class="col-schedule"><col class="col-qnum"><col class="col-category">' +
      (showWords ? '<col class="col-words"><col class="col-level">' : "") +
      (showOcc ? '<col class="col-occ">' : "") + '<col class="col-actions"></colgroup><thead><tr>';
    cols.forEach(function (c) {
      var sorted = state.sort.key === c.key;
      var ic = sorted ? (state.sort.dir === "asc" ? "fa-arrow-up-short-wide" : "fa-arrow-down-wide-short") : "fa-sort";
      html += '<th class="sortable' + (sorted ? " sorted" : "") + '" data-sort="' + c.key + '">' +
        esc(c.label) + '<i class="fa-solid ' + ic + ' sort-ic"></i></th>';
    });
    html += '<th class="col-actions" style="text-align:right">表示</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var uniFull = r.university_name || "";
      var uniAbbr = state.uniAbbr[uniFull];
      var uniCell = (uniAbbr && uniAbbr !== uniFull)
        ? '<strong class="uni-full">' + esc(uniFull) + '</strong><strong class="uni-abbr">' + esc(uniAbbr) + "</strong>"
        : "<strong>" + esc(uniFull) + "</strong>";
      html += "<tr>" +
        '<td data-label="年度"><span class="pill em">' + esc(r.year) + "</span></td>" +
        '<td data-label="大学">' + uniCell + "</td>" +
        '<td data-label="方式">' + esc(displayExamSchedule(r)) + "</td>" +
        '<td data-label="大問">' + esc(qLabel(r)) + "</td>" +
        '<td data-label="種別">' + (r.category ? esc(r.category) : '<span class="hint">—</span>') + "</td>" +
        (showWords ? '<td data-label="語数"><span class="pill">' + esc(r.words != null ? r.words : 0) + "</span></td>" : "") +
        (showWords ? '<td data-label="レベル">' + (r.level ? '<span class="pill" title="本文の相対難易度：合成 ' + esc(r.level.toFixed(2)) + '（語彙 ' + esc((r.levelVocab || 0).toFixed(2)) + ' ・ 平均文長 ' + esc(Math.round(r.levelAsl || 0)) + '語）／' + esc(LEVEL_BAND_LABEL[r.levelBand] || "") + '">' + esc(r.level.toFixed(1)) + " " + esc(r.levelBand) + "</span>" : '<span class="hint">—</span>') +
          (r.fk !== null && r.fk !== undefined ? '<small class="fk-reference" title="Flesch–Kincaid Grade：本文の読みやすさの参考値。設問の難易度は含みません">FK ' + esc(r.fk.toFixed(1)) + '</small>' : '') + "</td>" : "") +
        (showOcc ? '<td data-label="出現回数"><span class="pill">' + esc(r.occurrences) + "</span></td>" : "") +
        '<td class="row-actions"><button class="icon-btn sm" data-view="' + r.exam_id + ":" + r.question_number + '" title="表示"><i class="fa-solid fa-file-lines"></i></button></td>' +
        "</tr>";
    });
    html += "</tbody></table></div>";
    state.sortedRows = rows;
    el("results-area").innerHTML = html;

    $all("th.sortable", el("results-area")).forEach(function (th) {
      th.addEventListener("click", function () {
        var k = th.getAttribute("data-sort");
        if (state.sort.key === k) state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
        else { state.sort.key = k; state.sort.dir = (k === "year" || k === "question_number" || k === "occurrences" || k === "words" || k === "level") ? "desc" : "asc"; }
        renderTable();
      });
    });
    $all("[data-view]", el("results-area")).forEach(function (b) {
      b.addEventListener("click", function () {
        var val = b.getAttribute("data-view");
        var parts = val.split(":");
        openExam(Number(parts[0]), parts[1] ? Number(parts[1]) : null);
      });
    });
  }

  /* ---------------- 入試問題 ナビゲーション ---------------- */
  function findNavIndex() {
    var nav = state.nav, rows = state.sortedRows;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].exam_id === nav.examId && rows[i].question_number === nav.qnum) return i;
    }
    return -1;
  }
  function updateExamNav() {
    var idx = findNavIndex(), total = state.sortedRows.length;
    var prevBtn = el("exam-prev"), nextBtn = el("exam-next");
    prevBtn.disabled = (idx <= 0);
    nextBtn.disabled = (idx < 0 || idx >= total - 1);
    el("exam-nav-label").textContent = (idx >= 0 && total > 0) ? (idx + 1) + " / " + total : "";
    el("exam-show-all").style.display = (state.nav.qnum != null) ? "" : "none";
  }

  /* ---------------- Googleログイン（Firebase Auth）・お気に入り ---------------- */
  function wireAuth() {
    if (!window.Auth) return;
    Auth.init();
    el("btn-login").addEventListener("click", function () {
      Auth.signIn().catch(function (e) { UI.toast("ログインに失敗しました: " + (e && e.message || e), "err"); });
    });
    el("btn-logout").addEventListener("click", function () {
      Auth.signOut();
    });
    Auth.onChange(function (user) {
      updateAuthUI(user);
      if (inlineQuestionEditor) inlineQuestionEditor.setOwner();
      var nextUid = user ? user.uid : null;
      if (nextUid !== multiPrint.uid || !printDraftReady) {
        savePrintDraft();
        var hadPrintDraftOwner = printDraftReady;
        printDraftReady = false;
        if (printModalSession) {
          dismissPrintModal();
          history.replaceState(Object.assign({}, history.state, {examPrintModal: null}), "");
          restorePrintModalScroll();
        }
        multiPrint.uid = nextUid;
        multiPrint.accountEpoch++; multiPrint.epoch++; multiPrint.list = [];
        multiPrint.baseline = null; setOrderBusy = false; renderSetFavorites(); renderPrintSetFavorites();
        multiPrint.id = null; multiPrint.revision = null; multiPrint.archived = false; multiPrint.busy = false;
        if (hadPrintDraftOwner) {
          state.printSel = {kind: "exam", uni: "", year: "", sched: "", folderId: null};
          state.printExam = null;
          state.printTitleDrafts = {}; state.printTitleSizeDrafts = {}; state.printTitleColorDrafts = {};
          multiPrint.ids = []; multiPrint.name = ""; multiPrint.cover = {lines: ["", "印刷セット", ""], time: ""};
          state.printQSel = {}; multiPrint.questionSelection = {};
        }
        restorePrintDraft();
        if (el("pr-set-list")) el("pr-set-list").innerHTML = "";
        if (multiPrint.enabled) { loadMultiPrint(); refreshPrintSets(); }
      }
      favoritesLoadEpoch++; favoritesLoadPending = null;
      state.favSet = null;  // ログイン状態が変わったらキャッシュ破棄
      state.favRows = [];
      state.favFolders = [];
      if (el("exam-favorite") && state.nav.examId != null) updateExamFavoriteButton(state.nav.examId, state.nav.qnum);
      var favTabBtn = $('.tab[data-tab="favorites"].active', el("main-tabs"));
      if (favTabBtn) loadFavorites(true);
      if (user) syncTabOrderFromAccount();
      // 印刷タブを開いていれば、ツリー冒頭の「お気に入り」ノードを作り直す
      var printTabBtn = $('.tab[data-tab="print"].active', el("main-tabs"));
      if (printTabBtn) {
        ensureFavoritesLoaded().catch(function () {}).then(function () { loadPrintTree(true); loadPrintPreview(); });
      }
    });
  }
  // ログイン中、Worker（user_settings）に保存済みのタブ並び順を取得してこの端末にも反映する
  // （設定ページでの並べ替えをここにも同期する stale-while-revalidate 方式。未同期時は何もしない）。
  function syncTabOrderFromAccount() {
    Store.pullUserSettingsFromAccount().then(function (data) {
      if (!data) return;
      var activeBtn = $(".tab.active", el("main-tabs"));
      buildMainTabs(activeBtn ? activeBtn.getAttribute("data-tab") : Store.getLastTab("main"));
    });
  }
  function updateAuthUI(user) {
    var loginBtn = el("btn-login"), avatarBtn = el("btn-logout");
    if (user) {
      loginBtn.hidden = true;
      avatarBtn.hidden = false;
      avatarBtn.title = (user.displayName || user.email || "") + "（クリックでログアウト）";
      el("user-avatar").src = user.photoURL || "";
      el("user-avatar").alt = user.displayName || user.email || "";
    } else {
      loginBtn.hidden = false;
      avatarBtn.hidden = true;
    }
  }

  // お気に入り一覧を取得しキャッシュ（Set("examId:qnum") と生データ）。未ログイン時は空。
  var favoritesLoadEpoch = 0, favoritesLoadPending = null;
  function ensureFavoritesLoaded(force, rejectOnError) {
    if (!window.Auth || !Auth.getCurrentUser()) {
      favoritesLoadEpoch++; favoritesLoadPending = null;
      state.favSet = new Set(); state.favRows = []; state.favFolders = []; state.favSections = [];
      return Promise.resolve(state.favSet);
    }
    if (favoritesLoadPending && !force) return favoritesLoadResult(favoritesLoadPending, rejectOnError);
    if (state.favSet && !force) return Promise.resolve(state.favSet);
    var requestId = ++favoritesLoadEpoch, account = multiPrint.accountEpoch;
    var request = Api.getFavorites().then(function (data) {
      if (account !== multiPrint.accountEpoch) return state.favSet;
      if (requestId !== favoritesLoadEpoch) return favoritesLoadPending || state.favSet;
      state.favRows = data.favorites || [];
      state.favFolders = data.folders || [];
      state.favSections = data.sections || [];
      state.favSet = new Set(state.favRows.map(function (f) { return f.exam_id + ":" + f.question_number; }));
      // お気に入りから外れた試験のキャッシュは削除し、際限なく増えないようにする
      Store.pruneCachedExams(state.favRows.map(function (f) { return f.exam_id; }));
      // 削除済みフォルダの折りたたみ状態も削除し、際限なく増えないようにする
      Store.pruneFavCollapsed(state.favFolders.map(function (f) { return f.id; }));
      return state.favSet;
    }, function (e) {
      if (account !== multiPrint.accountEpoch) return state.favSet;
      if (requestId !== favoritesLoadEpoch) return favoritesLoadPending || state.favSet;
      state.favSet = null;
      throw e;
    }).finally(function () {
      if (favoritesLoadPending === request) favoritesLoadPending = null;
    });
    favoritesLoadPending = request;
    return favoritesLoadResult(request, rejectOnError);
  }

  function favoritesLoadResult(request, rejectOnError) {
    return request.catch(function (e) {
      if (rejectOnError) throw e;
      // A tolerant caller may show an empty result, but cannot validate old rows.
      return new Set();
    });
  }

  // 表示モーダルの星ボタンを更新（qnum が特定の大問を指しているときのみ表示）。
  // 同じ問題を複数フォルダへ追加できるため、保存済みでも常に「追加」の空星で表示する。
  function updateExamFavoriteButton(examId, qnum) {
    var btn = el("exam-favorite");
    if (!btn) return;
    if (qnum == null || !window.Auth || !Auth.getCurrentUser()) { btn.hidden = true; return; }
    btn.hidden = false;
    ensureFavoritesLoaded().then(function () {
      // 表示中に大問が変わっていたら反映しない（非同期の描画競合を避ける）
      if (state.nav.examId !== examId || state.nav.qnum !== qnum) return;
      btn.classList.remove("is-fav");
      btn.title = "お気に入りに追加";
      btn.innerHTML = '<i class="fa-regular fa-star"></i>';
    });
  }

  // お気に入りタブの読み込み・描画
  function loadFavorites(force) {
    if (isSetFavorites()) {
      renderSetFavorites(); refreshPrintSets();
      ensureFavoritesLoaded(force).then(renderSetFavorites).catch(function(e) { UI.toast(e.message, "err"); });
      return;
    }
    var box = el("favorites-area");
    if (!box) return;
    if (!window.Auth || !Auth.getCurrentUser()) {
      box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-right-to-bracket ic"></i>' +
        'お気に入りを見るには、右上の <i class="fa-brands fa-google"></i> からGoogleでログインしてください。</div></div>';
      return;
    }
    box.innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> 読み込み中…</div></div>';
    ensureFavoritesLoaded(force).then(function () {
      renderFavorites();
    }).catch(function (e) {
      box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message || "取得に失敗しました") + "</div></div>";
    });
  }
  // ツリー内の1件を表す一意キー。フォルダは "folder:<id>"、セクションは "section:<id>"、
  // お気に入り配置は "fav:base:<id>" / "fav:copy:<id>"。entry_id が無い旧APIだけ従来キーへ退避する。
  function favNodeKey(it) {
    if (it.kind === "printSet") return "set:" + it.printSet.id;
    if (it.kind === "folder") return "folder:" + it.folder.id;
    if (it.kind === "section") return "section:" + it.section.id;
    return "fav:" + (it.favorite.entry_id || ("legacy:" + it.favorite.exam_id + ":" + it.favorite.question_number));
  }

  // ツリー内の1件の sort_order（フォルダ・セクション・お気に入りで持ち主が違うだけ）
  function favNodeSortOrder(it) {
    var rec = it.kind === "folder" ? it.folder : it.kind === "section" ? it.section : it.kind === "printSet" ? it.printSet : it.favorite;
    return Number(rec.sort_order) || 0;
  }

  // 指定コンテナ（フォルダ id。null=ルート直下）の子要素を、
  // フォルダ・セクション・お気に入りをまとめて sort_order 順に返す
  function favChildrenOf(parentId, sets) {
    var inContainer = function (v) { return (v == null ? null : Number(v)) === parentId; };
    var folders = (state.favFolders || []).filter(function (f) {
      return inContainer(f.parent_id);
    }).map(function (f) { return { kind: "folder", folder: f }; });
    var sections = (state.favSections || []).filter(function (s) {
      return inContainer(s.parent_id);
    }).map(function (s) { return { kind: "section", section: s }; });
    var favs = (state.favRows || []).filter(function (f) {
      return inContainer(f.folder_id);
    }).map(function (f) { return { kind: "favorite", favorite: f }; });
    if (sets) favs = multiPrint.list.filter(function (s) {
      var parent = s.folder_id;
      if (parent != null && !(state.favFolders || []).some(function(f) { return Number(f.id) === Number(parent); })) parent = null;
      return !s.archived && inContainer(parent);
    }).map(function(s, i) { return {kind: "printSet", printSet: Object.assign({}, s, {sort_order: s.sort_order == null ? 100000 + multiPrint.list.indexOf(s) : s.sort_order})}; });
    var items = folders.concat(sections, favs);
    items.sort(function (a, b) { return favNodeSortOrder(a) - favNodeSortOrder(b); });
    return items;
  }

  function renderFavorites() {
    // A mutation can finish after the user has already switched to printing.
    if ($('.tab[data-tab="print"].active', el("main-tabs"))) openPrintTab();
    if (isSetFavorites()) { renderSetFavorites(); return; }
    var box = el("favorites-area");
    if (!box) return;
    var hasAny = (state.favRows && state.favRows.length) || (state.favFolders && state.favFolders.length) ||
      (state.favSections && state.favSections.length);
    if (!hasAny) {
      box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-star ic"></i>お気に入りはまだありません。問題閲覧モーダルの星アイコンから登録できます。</div></div>';
      return;
    }
    box.innerHTML = '<div class="fav-tree">' + renderFavContainer(null, 0) + "</div>";
  }

  function renderFavContainer(parentId, depth, sets) {
    var items = favChildrenOf(parentId, sets);
    var html = '<div class="fav-children" data-parent="' + (parentId == null ? "root" : parentId) + '">';
    items.forEach(function (it) { html += renderFavNode(it, depth, sets); });
    if (!items.length && depth > 0) html += '<div class="fav-drop-hint">ここにドラッグで移動</div>';
    html += "</div>";
    return html;
  }

  function renderFavNode(it, depth, sets) {
    var key = favNodeKey(it);
    if (it.kind === "folder") {
      var f = it.folder;
      var collapsed = !!state.favCollapsed[f.id];
      var childCount = favChildrenOf(Number(f.id), sets).length;
      return '<div class="fav-node fav-folder" data-node="' + key + '">' +
        '<div class="fav-row" draggable="true">' +
          '<span class="fav-drag-handle" title="ドラッグ／長押しで並べ替え"><i class="fa-solid fa-grip-vertical"></i></span>' +
          '<button class="fav-toggle" data-toggle="' + f.id + '" title="' + (collapsed ? "展開" : "折りたたみ") + '">' +
            '<i class="fa-solid ' + (collapsed ? "fa-chevron-right" : "fa-chevron-down") + '"></i></button>' +
          '<i class="fa-solid fa-folder fav-folder-ic"></i>' +
        '<span class="fav-meta">' +
            '<span class="fav-name">' + esc(f.name) + "</span>" +
            '<span class="fav-count">' + childCount + "</span>" +
          "</span>" +
          '<span class="fav-actions">' +
            '<button class="icon-btn sm" data-fav-rename="' + f.id + '" title="名前を変更"><i class="fa-solid fa-pen"></i></button>' +
            '<button class="icon-btn sm" data-fav-delete-folder="' + f.id + '" title="フォルダを削除"><i class="fa-solid fa-trash"></i></button>' +
          "</span>" +
        "</div>" +
        (collapsed ? "" : renderFavContainer(Number(f.id), depth + 1, sets)) +
        "</div>";
    }
    if (it.kind === "section") {
      // セクションは中身を持たない見出し。フォルダ・大問と同じ1要素として並べ替えできるが、
      // 展開/折りたたみは無く、印刷時に見出しとして出力される。
      var s = it.section;
      return '<div class="fav-node fav-section" data-node="' + key + '">' +
        '<div class="fav-row" draggable="true">' +
          '<span class="fav-drag-handle" title="ドラッグ／長押しで並べ替え"><i class="fa-solid fa-grip-vertical"></i></span>' +
          '<i class="fa-solid fa-bookmark fav-section-ic"></i>' +
          '<span class="fav-meta"><span class="fav-name">' + esc(s.name) + "</span></span>" +
          '<span class="fav-actions">' +
            '<button class="icon-btn sm" data-fav-rename-section="' + s.id + '" title="セクション名を変更"><i class="fa-solid fa-pen"></i></button>' +
            '<button class="icon-btn sm" data-fav-delete-section="' + s.id + '" title="セクションを削除"><i class="fa-solid fa-trash"></i></button>' +
          "</span>" +
        "</div></div>";
    }
    if (it.kind === "printSet") return '<div class="fav-node fav-item" data-node="' + key + '"><div class="fav-row" draggable="true">' +
      '<span class="fav-drag-handle" title="ドラッグ／長押しで並べ替え"><i class="fa-solid fa-grip-vertical"></i></span>' +
      '<i class="fa-solid fa-print fav-folder-ic"></i><span class="fav-meta"><span class="fav-name">' + esc(it.printSet.name) + '</span></span>' +
      '<span class="fav-actions"><button class="icon-btn sm" data-open-set="' + esc(it.printSet.id) + '" title="印刷セットを開く"' + (multiPrint.busy || setOrderBusy ? ' disabled' : '') + '><i class="fa-solid fa-file-lines"></i></button></span></div></div>';
    var r = it.favorite;
    var entryId = r.entry_id || ("legacy:" + r.exam_id + ":" + r.question_number);
    var uniFull = r.university_name || "";
    var uniAbbr = state.uniAbbr[uniFull];
    var uniHtml = (uniAbbr && uniAbbr !== uniFull)
      ? '<strong class="fav-uni uni-full">' + esc(uniFull) + '</strong><strong class="fav-uni uni-abbr">' + esc(uniAbbr) + "</strong>"
      : '<strong class="fav-uni">' + esc(uniFull) + "</strong>";
    return '<div class="fav-node fav-item" data-node="' + key + '">' +
      '<div class="fav-row" draggable="true">' +
        '<span class="fav-drag-handle" title="ドラッグ／長押しで並べ替え"><i class="fa-solid fa-grip-vertical"></i></span>' +
          '<span class="fav-meta">' +
          '<span class="pill em">' + esc(r.year) + "</span>" +
          uniHtml +
          '<span class="fav-sched">' + esc(displayExamSchedule(r)) + "</span>" +
          '<span class="fav-qnum">大問' + esc(qLabel(r)) + "</span>" +
          (r.category ? '<span class="fav-cat">' + esc(r.category) + "</span>" : "") +
          (r.is_copy ? '<span class="fav-copy-tag">コピー</span>' : "") +
        "</span>" +
        '<span class="fav-actions">' +
          '<button class="icon-btn sm" data-view="' + r.exam_id + ":" + r.question_number + '" data-view-entry="' + esc(entryId) + '" title="表示"><i class="fa-solid fa-file-lines"></i></button>' +
          '<button class="icon-btn sm" data-copy-favorite="' + esc(entryId) + '" title="別フォルダにコピー"><i class="fa-solid fa-copy"></i></button>' +
          (r.is_copy
            ? '<button class="icon-btn sm danger" data-delete-favorite-copy="' + esc(entryId) + '" title="このコピーを削除"><i class="fa-solid fa-trash"></i></button>'
            : '<button class="icon-btn sm" data-unfav="' + r.exam_id + ":" + r.question_number + '" title="お気に入りから外す（コピーもすべて削除）"><i class="fa-solid fa-star"></i></button>') +
        "</span>" +
      "</div></div>";
  }

  // お気に入りタブのクリック（表示／解除／展開折りたたみ／フォルダ改名・削除）とドラッグ&ドロップの配線。
  // #favorites-area は再描画のたびに innerHTML だけが差し替わる（要素自体は不変）ため、
  // 委譲イベントは init() から一度だけ登録する。
  function initFavoritesArea() {
    var box = el("favorites-area");
    if (!box) return;

    box.addEventListener("click", function (e) {
      var t = e.target;
      var setBtn = t.closest && t.closest("[data-open-set]");
      if (setBtn) { openPrintSet(setBtn.dataset.openSet, true); return; }
      var viewBtn = t.closest && t.closest("[data-view]");
      if (viewBtn) {
        var vp = viewBtn.getAttribute("data-view").split(":");
        var vExamId = Number(vp[0]), vQnum = Number(vp[1]);
        // 表示モーダルの前/次ボタンが、そのお気に入りが属するフォルダの並び順（ドラッグ&ドロップで
        // 並べ替えた順）で動くよう、開く前に nav リストをそのフォルダの中身に限定する
        var viewEntryId = viewBtn.getAttribute("data-view-entry");
        var favRow = (state.favRows || []).filter(function (f) {
          return viewEntryId ? String(f.entry_id || "") === viewEntryId
            : Number(f.exam_id) === vExamId && Number(f.question_number) === vQnum;
        })[0];
        if (favRow) {
          var parentId = favRow.folder_id == null ? null : Number(favRow.folder_id);
          state.sortedRows = favChildrenOf(parentId)
            .filter(function (it) { return it.kind === "favorite"; })
            .map(function (it) { return it.favorite; });
        }
        openExam(vExamId, vQnum);
        return;
      }
      var copyBtn = t.closest && t.closest("[data-copy-favorite]");
      if (copyBtn) {
        var copyEntryId = copyBtn.getAttribute("data-copy-favorite");
        var copyRow = (state.favRows || []).filter(function (f) {
          return String(f.entry_id || ("legacy:" + f.exam_id + ":" + f.question_number)) === copyEntryId;
        })[0];
        if (copyRow) openFavoriteCopyModal(copyRow);
        return;
      }
      var deleteCopyBtn = t.closest && t.closest("[data-delete-favorite-copy]");
      if (deleteCopyBtn) {
        var deleteEntryId = deleteCopyBtn.getAttribute("data-delete-favorite-copy");
        var copyMatch = String(deleteEntryId || "").match(/^copy:(\d+)$/);
        if (!copyMatch) return;
        Api.removeFavoriteCopy(Number(copyMatch[1])).then(function () {
          return ensureFavoritesLoaded(true);
        }).then(function () {
          renderFavorites();
          UI.toast("コピーを削除しました", "ok");
        }).catch(function (e2) { UI.toast(e2.message || "コピーの削除に失敗しました", "err"); });
        return;
      }
      var unfavBtn = t.closest && t.closest("[data-unfav]");
      if (unfavBtn) {
        var up = unfavBtn.getAttribute("data-unfav").split(":");
        var examId = Number(up[0]), qnum = Number(up[1]);
        Api.removeFavorite(examId, qnum).then(function () {
          return ensureFavoritesLoaded(true);
        }).then(function () {
          renderFavorites();
          if (state.nav.examId === examId && state.nav.qnum === qnum) updateExamFavoriteButton(examId, qnum);
        }).catch(function (e2) { UI.toast(e2.message || "削除に失敗しました", "err"); });
        return;
      }
      var toggleBtn = t.closest && t.closest("[data-toggle]");
      if (toggleBtn) {
        var fid = Number(toggleBtn.getAttribute("data-toggle"));
        state.favCollapsed[fid] = !state.favCollapsed[fid];
        Store.setFavCollapsed(state.favCollapsed);
        renderFavorites();
        return;
      }
      var renameBtn = t.closest && t.closest("[data-fav-rename]");
      if (renameBtn) {
        var rid = Number(renameBtn.getAttribute("data-fav-rename"));
        var folder = (state.favFolders || []).filter(function (f) { return Number(f.id) === rid; })[0];
        if (folder) openFavoriteFolderModal({ mode: "rename", kind: "folder", id: rid, name: folder.name });
        return;
      }
      var delBtn = t.closest && t.closest("[data-fav-delete-folder]");
      if (delBtn) {
        deleteFavoriteFolderConfirm(Number(delBtn.getAttribute("data-fav-delete-folder")));
        return;
      }
      var renameSecBtn = t.closest && t.closest("[data-fav-rename-section]");
      if (renameSecBtn) {
        var sid = Number(renameSecBtn.getAttribute("data-fav-rename-section"));
        var sec = (state.favSections || []).filter(function (x) { return Number(x.id) === sid; })[0];
        if (sec) openFavoriteFolderModal({ mode: "rename", kind: "section", id: sid, name: sec.name });
        return;
      }
      var delSecBtn = t.closest && t.closest("[data-fav-delete-section]");
      if (delSecBtn) {
        deleteFavoriteSectionConfirm(Number(delSecBtn.getAttribute("data-fav-delete-section")));
      }
    });

    wireFavDragMouse(box);
    wireFavDragTouch(box);
  }

  /* ---- お気に入り: ドラッグ&ドロップ（PC）／タップ長押し（スマホ）での並べ替え ---- */

  // ドロップ先の判定: ホバー中の行の上25%=直前へ挿入、下25%=直後へ挿入、
  // フォルダ行の中央50%=そのフォルダの中へ、行の外（コンテナ背景）=末尾へ追加
  function computeFavDropTarget(clientX, clientY) {
    var hit = document.elementFromPoint(clientX, clientY);
    if (!hit) return null;
    var row = hit.closest && hit.closest(".fav-row");
    if (row) {
      var node = row.closest(".fav-node");
      if (!node) return null;
      var key = node.getAttribute("data-node");
      // フォルダだけが「中へ入れる」対象。セクションは中身を持たないので大問と同じ扱い（前後のみ）。
      var isFolder = key.indexOf("folder:") === 0;
      var container = node.parentElement; // .fav-children（このノードが属するコンテナ）
      var pAttr = container && container.getAttribute("data-parent");
      var ownParentId = pAttr === "root" ? null : Number(pAttr);
      var rect = row.getBoundingClientRect();
      var relY = rect.height ? (clientY - rect.top) / rect.height : 0.5;
      if (isFolder) {
        if (relY < 0.25) return { parentId: ownParentId, before: key };
        if (relY > 0.75) return { parentId: ownParentId, after: key };
        return { parentId: Number(key.split(":")[1]) };
      }
      return relY < 0.5 ? { parentId: ownParentId, before: key } : { parentId: ownParentId, after: key };
    }
    var childrenBox = hit.closest && hit.closest(".fav-children");
    if (childrenBox) {
      var pa = childrenBox.getAttribute("data-parent");
      return { parentId: pa === "root" ? null : Number(pa) };
    }
    return null;
  }

  function clearFavRowIndicators() {
    var area = el("favorites-area");
    if (!area) return;
    $all(".fav-row.drag-over-top, .fav-row.drag-over-bottom, .fav-row.drag-over-inside", area).forEach(function (n) {
      n.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-inside");
    });
  }

  function updateFavDropIndicator(clientX, clientY) {
    clearFavRowIndicators();
    var info = computeFavDropTarget(clientX, clientY);
    if (!info) return;
    var area = el("favorites-area");
    if (info.before || info.after) {
      var node = $('.fav-node[data-node="' + (info.before || info.after) + '"]', area);
      var row = node && $(".fav-row", node);
      if (row) row.classList.add(info.before ? "drag-over-top" : "drag-over-bottom");
    } else if (info.parentId != null) {
      var fnode = $('.fav-node[data-node="folder:' + info.parentId + '"]', area);
      var frow = fnode && $(".fav-row", fnode);
      if (frow) frow.classList.add("drag-over-inside");
    }
  }

  function clearFavDragVisuals() {
    var area = el("favorites-area");
    if (area) $all(".fav-node.dragging", area).forEach(function (n) { n.classList.remove("dragging"); });
    clearFavRowIndicators();
    document.body.classList.remove("fav-dragging-touch");
    var ghost = el("fav-drag-ghost");
    if (ghost) ghost.remove();
  }

  // ドロップを確定: 移動元の除去→移動先コンテナへの挿入をローカルで組み立てて楽観的に再描画し、
  // /api/favorite-folders/reorder で確定する（失敗時はサーバー状態で再読み込み）
  function commitFavDrop(dragKey, dropInfo, dragMode) {
    if (dragMode !== undefined && dragMode !== isSetFavorites()) return;
    if (!dropInfo || !dragKey || setOrderBusy || (isSetFavorites() && multiPrint.busy)) return;
    if (dropInfo.before === dragKey || dropInfo.after === dragKey) return; // 自分自身の上へのドロップは無視
    var placementSnapshot = isSetFavorites() ? JSON.parse(JSON.stringify({sets: multiPrint.list, folders: state.favFolders, sections: state.favSections})) : null;
    var dragParts = dragKey.split(":");
    var dragKind = dragParts[0] === "folder" ? "folder" : dragParts[0] === "section" ? "section" : dragParts[0] === "set" ? "printSet" : "favorite";
    var isDragFolder = dragKind === "folder";
    var isDragSection = dragKind === "section";
    var dragFolderId = isDragFolder ? Number(dragParts[1]) : null;
    var dragSectionId = isDragSection ? Number(dragParts[1]) : null;
    var targetParentId = dropInfo.parentId != null ? Number(dropInfo.parentId) : null;

    if (isDragFolder) {
      if (targetParentId === dragFolderId) { UI.toast("フォルダを自分自身の中には移動できません", "err"); return; }
      var p = targetParentId, guard = 0;
      while (p != null && guard++ < 200) {
        if (p === dragFolderId) { UI.toast("フォルダを自分自身の中には移動できません", "err"); return; }
        var pf = (state.favFolders || []).filter(function (f) { return Number(f.id) === p; })[0];
        p = pf && pf.parent_id != null ? Number(pf.parent_id) : null;
      }
    }

    var items = favChildrenOf(targetParentId, isSetFavorites()).filter(function (it) {
      if (isDragFolder) return !(it.kind === "folder" && Number(it.folder.id) === dragFolderId);
      if (isDragSection) return !(it.kind === "section" && Number(it.section.id) === dragSectionId);
      return favNodeKey(it) !== dragKey;
    });

    var dragItem = isDragFolder
      ? { kind: "folder", folder: (state.favFolders || []).filter(function (f) { return Number(f.id) === dragFolderId; })[0] }
      : isDragSection
      ? { kind: "section", section: (state.favSections || []).filter(function (s) { return Number(s.id) === dragSectionId; })[0] }
      : dragKind === "printSet"
      ? {kind: "printSet", printSet: multiPrint.list.find(function(s) { return s.id === dragParts[1]; })}
      : { kind: "favorite", favorite: (state.favRows || []).filter(function (f) {
          return favNodeKey({ kind: "favorite", favorite: f }) === dragKey;
        })[0] };
    if (!dragItem.folder && !dragItem.section && !dragItem.favorite && !dragItem.printSet) return;

    var insertIndex = items.length;
    if (dropInfo.before || dropInfo.after) {
      var refKey = dropInfo.before || dropInfo.after;
      var refIdx = items.findIndex(function (it) { return favNodeKey(it) === refKey; });
      if (refIdx < 0) refIdx = items.length - 1;
      insertIndex = dropInfo.before ? refIdx : refIdx + 1;
    }
    items.splice(Math.max(0, insertIndex), 0, dragItem);

    items.forEach(function (it, idx) {
      if (it.kind === "folder") { it.folder.parent_id = targetParentId; it.folder.sort_order = idx; }
      else if (it.kind === "section") { it.section.parent_id = targetParentId; it.section.sort_order = idx; }
      else if (it.kind === "printSet") {
        var saved = multiPrint.list.find(function(s) { return s.id === it.printSet.id; });
        saved.folder_id = targetParentId; saved.sort_order = idx;
      } else { it.favorite.folder_id = targetParentId; it.favorite.sort_order = idx; }
    });
    renderFavorites();

    var apiItems = items.map(function (it) {
      if (it.kind === "folder") return { type: "folder", id: it.folder.id };
      if (it.kind === "section") return { type: "section", id: it.section.id };
      if (it.kind === "printSet") return {type: "printSet", setId: it.printSet.id};
      return {
        type: "favorite",
        entryId: it.favorite.entry_id,
        examId: it.favorite.exam_id,
        questionNumber: it.favorite.question_number
      };
    });
    var account = multiPrint.accountEpoch, sets = isSetFavorites();
    if (sets) { setOrderBusy = true; renderSetFavorites(); }
    Api.reorderFavorites(targetParentId, apiItems).then(function () {
      if (account !== multiPrint.accountEpoch) return;
      if (sets) return Promise.all([refreshPrintSets(), ensureFavoritesLoaded(true)]).then(function() {
        if (account !== multiPrint.accountEpoch) return;
        renderFavorites(); renderPrintSetFavorites();
      });
      if ($('.tab[data-tab="print"].active', el("main-tabs"))) openPrintTab();
    }).catch(function (e) {
      if (account !== multiPrint.accountEpoch) return;
      if (placementSnapshot) {
        multiPrint.list = placementSnapshot.sets; state.favFolders = placementSnapshot.folders; state.favSections = placementSnapshot.sections;
        renderFavorites(); renderPrintSetFavorites();
      }
      UI.toast(e.message || "並べ替えに失敗しました", "err");
      if (!sets) loadFavorites(true);
    }).finally(function() {
      if (account === multiPrint.accountEpoch && sets) { setOrderBusy = false; renderSetFavorites(); renderPrintSetFavorites(); }
    });
  }

  // PC: HTML5 Drag and Drop API
  function wireFavDragMouse(box) {
    box.addEventListener("dragstart", function (e) {
      if (e.target.closest && (e.target.closest(".icon-btn") || e.target.closest(".fav-toggle"))) { e.preventDefault(); return; }
      var row = e.target.closest && e.target.closest(".fav-row");
      var node = row && row.closest(".fav-node");
      if (!node) return;
      state.favDrag = { key: node.getAttribute("data-node"), sets: isSetFavorites() };
      node.classList.add("dragging");
      try { e.dataTransfer.setData("text/plain", state.favDrag.key); } catch (err) {}
      e.dataTransfer.effectAllowed = "move";
    });
    box.addEventListener("dragend", function () {
      clearFavDragVisuals();
      state.favDrag = null;
    });
    box.addEventListener("dragover", function (e) {
      if (!state.favDrag) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      updateFavDropIndicator(e.clientX, e.clientY);
    });
    box.addEventListener("drop", function (e) {
      if (!state.favDrag) return;
      e.preventDefault();
      var dropInfo = computeFavDropTarget(e.clientX, e.clientY);
      var dragKey = state.favDrag.key, dragMode = state.favDrag.sets;
      clearFavDragVisuals();
      state.favDrag = null;
      commitFavDrop(dragKey, dropInfo, dragMode);
    });
  }

  // スマホ: タップ長押しでドラッグ開始。長押し判定中に指が動いたらスクロールとみなして中止する。
  // 長押しでのドラッグが始まった瞬間だけ、JavaScriptでその行のテキスト選択・コールアウトを禁止する
  // （body に fav-dragging-touch クラスを付与し、CSS側は常時ではなくこのクラスが付いた時だけ選択禁止にする）。
  var favTouch = null;
  function wireFavDragTouch(box) {
    box.addEventListener("touchstart", function (e) {
      var t = e.target;
      if (t.closest && (t.closest(".icon-btn") || t.closest(".fav-toggle"))) return;
      var row = t.closest && t.closest(".fav-row");
      var node = row && row.closest(".fav-node");
      if (!node) return;
      var touch = e.touches[0];
      if (favTouch && favTouch.timer) clearTimeout(favTouch.timer);
      favTouch = {
        node: node,
        key: node.getAttribute("data-node"),
        sets: isSetFavorites(),
        startX: touch.clientX,
        startY: touch.clientY,
        dragging: false,
        timer: setTimeout(function () { beginFavTouchDrag(touch.clientX, touch.clientY); }, 450)
      };
    }, { passive: true });

    box.addEventListener("touchmove", function (e) {
      if (!favTouch) return;
      var touch = e.touches[0];
      if (!favTouch.dragging) {
        var dx = touch.clientX - favTouch.startX, dy = touch.clientY - favTouch.startY;
        if (Math.sqrt(dx * dx + dy * dy) > 10) {
          clearTimeout(favTouch.timer);
          favTouch = null;
        }
        return;
      }
      e.preventDefault();
      moveFavGhost(touch.clientX, touch.clientY);
      updateFavDropIndicator(touch.clientX, touch.clientY);
    }, { passive: false });

    box.addEventListener("touchend", function (e) {
      if (!favTouch) return;
      clearTimeout(favTouch.timer);
      if (favTouch.dragging) {
        e.preventDefault();
        var touch = (e.changedTouches && e.changedTouches[0]) || favTouch;
        var info = computeFavDropTarget(touch.clientX, touch.clientY);
        var dragKey = favTouch.key, dragMode = favTouch.sets;
        endFavTouchDrag();
        commitFavDrop(dragKey, info, dragMode);
      }
      favTouch = null;
    });

    box.addEventListener("touchcancel", function () {
      if (favTouch) {
        clearTimeout(favTouch.timer);
        if (favTouch.dragging) endFavTouchDrag();
        favTouch = null;
      }
    });

    // 長押し中に発火するコンテキストメニュー（コピー等）を抑止
    box.addEventListener("contextmenu", function (e) {
      if (favTouch && favTouch.dragging) e.preventDefault();
    });
  }

  function beginFavTouchDrag(clientX, clientY) {
    if (!favTouch) return;
    favTouch.dragging = true;
    state.favDrag = { key: favTouch.key };
    favTouch.node.classList.add("dragging");
    document.body.classList.add("fav-dragging-touch");
    var srcRow = favTouch.node.querySelector(".fav-row");
    var ghost = create("div", { id: "fav-drag-ghost", class: "fav-drag-ghost" }, srcRow ? srcRow.innerHTML : "");
    document.body.appendChild(ghost);
    moveFavGhost(clientX, clientY);
  }

  function moveFavGhost(clientX, clientY) {
    var ghost = el("fav-drag-ghost");
    if (!ghost) return;
    ghost.style.left = clientX + "px";
    ghost.style.top = clientY + "px";
  }

  function endFavTouchDrag() {
    clearFavDragVisuals();
    state.favDrag = null;
  }

  /* ---- お気に入り: 同じ大問を別フォルダへコピー ---- */
  var favCopyModalRow = null;

  // フォルダの表示順・階層を保ったままコピー先候補を作る。同じ大問が既に置かれている
  // フォルダは二重配置を避けるため候補から外す（サーバー側でも同じ検証を行う）。
  function favoriteCopyTargets(row) {
    var occupied = new Set();
    (state.favRows || []).forEach(function (f) {
      if (Number(f.exam_id) === Number(row.exam_id) && Number(f.question_number) === Number(row.question_number) && f.folder_id != null) {
        occupied.add(Number(f.folder_id));
      }
    });
    var targets = [];
    (function walk(parentId, depth) {
      favChildrenOf(parentId).forEach(function (it) {
        if (it.kind !== "folder") return;
        var folder = it.folder;
        if (!occupied.has(Number(folder.id))) targets.push({ folder: folder, depth: depth });
        walk(Number(folder.id), depth + 1);
      });
    })(null, 0);
    return targets;
  }

  // 初回追加は選択フォルダへ直接保存し、すでに登録済みならそのフォルダへ配置を追加する。
  // コピー用モーダルと同じフォルダ候補・階層表示を用いる。
  var favAddSession = null;
  // A dialog owns its asynchronous work; closing/reopening cannot update the next dialog.
  function favoriteAddActive(session) {
    return favAddSession === session && el("favorite-add-modal").classList.contains("open");
  }
  function selectedFavoriteAddFolders() {
    return $all('input:checked', el("fav-add-folder")).map(function (input) { return Number(input.value); });
  }
  function updateFavoriteAddControls() {
    var session = favAddSession;
    if (!session) return;
    var busy = session.loading || session.creating || session.saving;
    el("fav-add-save").disabled = busy || !selectedFavoriteAddFolders().length;
    el("fav-add-new-folder").disabled = busy;
    el("fav-add-create-save").disabled = busy;
    el("fav-add-create-cancel").disabled = !!session.creating;
    el("fav-add-name").disabled = busy;
    el("fav-add-parent").disabled = busy;
    $all('input', el("fav-add-folder")).forEach(function (input) { input.disabled = busy; });
  }
  function renderFavoriteAddFolders(session, selected) {
    var occupied = new Set((state.favRows || []).filter(function (f) {
      return Number(f.exam_id) === session.examId && Number(f.question_number) === session.qnum && f.folder_id != null;
    }).map(function (f) { return Number(f.folder_id); }));
    (session.completed || []).forEach(function (id) { occupied.add(id); });
    var list = el("fav-add-folder");
    list.innerHTML = "";
    favoriteFolderParentTargets().forEach(function (target) {
      if (occupied.has(target.id)) return;
      var label = document.createElement("label"), input = document.createElement("input"), text = document.createElement("span");
      input.type = "checkbox"; input.value = String(target.id); input.checked = selected.has(target.id);
      text.textContent = target.label;
      label.appendChild(input); label.appendChild(text); list.appendChild(label);
    });
    var parent = el("fav-add-parent"), previous = parent.value;
    parent.innerHTML = '<option value="">最上位</option>';
    favoriteFolderParentTargets().forEach(function (target) {
      var option = document.createElement("option"); option.value = String(target.id); option.textContent = target.label; parent.appendChild(option);
    });
    parent.value = previous;
    if (!parent.value) parent.value = "";
    updateFavoriteAddControls();
  }
  function openFavoriteAddModal() {
    var examId = Number(state.nav.examId), qnum = Number(state.nav.qnum);
    if (!examId || !qnum) return;
    if (!window.Auth || !Auth.getCurrentUser()) { UI.toast("ログインが必要です", "err"); return; }
    var session = {examId: examId, qnum: qnum, loading: true, completed: []};
    favAddSession = session;
    el("fav-add-folder").innerHTML = "";
    el("fav-add-parent").innerHTML = '<option value="">最上位</option>';
    el("fav-add-name").value = "";
    el("fav-add-create").hidden = true;
    el("fav-add-new-folder").setAttribute("aria-expanded", "false");
    el("fav-add-summary").textContent = "大問" + (state.nav.label || qnum);
    el("fav-add-status").textContent = "フォルダを読み込み中…";
    UI.openModal(el("favorite-add-modal"));
    updateFavoriteAddControls();
    ensureFavoritesLoaded(true, true).then(function () {
      if (!favoriteAddActive(session)) return;
      session.loading = false;
      renderFavoriteAddFolders(session, new Set());
      el("fav-add-status").textContent = "追加先を選んでください。新しいフォルダも作成できます。";
    }).catch(function (e) {
      if (!favoriteAddActive(session)) return;
      el("fav-add-status").textContent = "フォルダの取得に失敗しました。閉じてから再度お試しください。";
      UI.toast(e.message || "フォルダの取得に失敗しました", "err");
    });
  }
  function toggleFavoriteAddCreate(show) {
    var session = favAddSession;
    if (!session || !favoriteAddActive(session) || session.loading || session.creating || session.saving) return;
    el("fav-add-create").hidden = !show;
    el("fav-add-new-folder").setAttribute("aria-expanded", String(show));
    if (show) el("fav-add-name").focus();
    else { el("fav-add-name").value = ""; el("fav-add-parent").value = ""; }
  }
  function createFavoriteAddFolder() {
    var session = favAddSession;
    if (!session || !favoriteAddActive(session) || session.loading || session.creating || session.saving || el("fav-add-create").hidden) return;
    var name = el("fav-add-name").value.trim(), value = el("fav-add-parent").value, parentId = value === "" ? null : Number(value);
    if (!name) { UI.toast("フォルダ名を入力してください", "err"); return; }
    if (parentId !== null && !favoriteFolderParentTargets().some(function (t) { return t.id === parentId; })) {
      UI.toast("親フォルダが見つかりません。作成先を選び直してください", "err"); return;
    }
    session.creating = true;
    updateFavoriteAddControls();
    el("fav-add-status").textContent = "フォルダを作成中…";
    Api.createFavoriteFolder(name, parentId, "folder").then(function (data) {
      if (!favoriteAddActive(session)) { state.favSet = null; return; }
      var folder = data && data.folder;
      if (!folder || !Number.isInteger(Number(folder.id)) || Number(folder.id) <= 0) {
        // Never retry an already acknowledged creation automatically.
        session.loading = true;
        throw new Error("フォルダを作成しましたが、結果を取得できませんでした。閉じてから再度お試しください。");
      }
      var selected = new Set(selectedFavoriteAddFolders());
      selected.add(Number(folder.id));
      state.favFolders.push(folder);
      renderFavoriteAddFolders(session, selected);
      el("fav-add-create").hidden = true;
      el("fav-add-new-folder").setAttribute("aria-expanded", "false");
      el("fav-add-name").value = "";
      el("fav-add-parent").value = "";
      el("fav-add-status").textContent = "フォルダを作成し選択しました。「追加」で問題を登録します。";
      state.favSet = null;
    }).catch(function (e) {
      if (!favoriteAddActive(session)) return;
      el("fav-add-status").textContent = e.message || "フォルダの作成に失敗しました。再度お試しください。";
      UI.toast(e.message || "フォルダの作成に失敗しました", "err");
    }).finally(function () {
      session.creating = false;
      if (favoriteAddActive(session)) updateFavoriteAddControls();
    });
  }
  async function saveFavoriteAddModal() {
    var session = favAddSession;
    if (!session || !favoriteAddActive(session) || session.loading || session.creating || session.saving) return;
    var ids = selectedFavoriteAddFolders();
    if (!ids.length) return;
    session.saving = true;
    updateFavoriteAddControls();
    var existing = session.completed.length > 0 || (state.favRows || []).some(function (f) { return Number(f.exam_id) === session.examId && Number(f.question_number) === session.qnum; });
    try {
      // Remove completed destinations from selection so partial failure can be retried safely.
      for (var i = 0; i < ids.length; i++) {
        await (existing ? Api.copyFavorite(session.examId, session.qnum, ids[i]) : Api.addFavorite(session.examId, session.qnum, ids[i]));
        existing = true;
        session.completed.push(ids[i]);
        state.favSet = null;
        if (favoriteAddActive(session)) renderFavoriteAddFolders(session, new Set(ids.slice(i + 1)));
      }
      await ensureFavoritesLoaded(true, true);
      if (favoriteAddActive(session)) UI.closeModal(el("favorite-add-modal"));
      renderFavorites();
      updateExamFavoriteButton(session.examId, session.qnum);
      UI.toast("お気に入りに追加しました", "ok");
    } catch (e) {
      if (favoriteAddActive(session)) el("fav-add-status").textContent = e.message || "追加に失敗しました。残りの追加先へ再試行してください。";
      UI.toast(e.message || "追加に失敗しました", "err");
    } finally {
      session.saving = false;
      if (favoriteAddActive(session)) updateFavoriteAddControls();
    }
  }

  function openFavoriteCopyModal(row) {
    var modal = el("favorite-copy-modal"), select = el("fav-copy-folder"), save = el("fav-copy-save");
    if (!modal || !select || !save) return;
    favCopyModalRow = row;
    el("fav-copy-summary").textContent = [row.year, row.university_name, displayExamSchedule(row), "大問" + qLabel(row)].filter(Boolean).join(" ");
    select.innerHTML = "";
    var targets = favoriteCopyTargets(row);
    targets.forEach(function (target) {
      var option = document.createElement("option");
      option.value = String(target.folder.id);
      option.textContent = new Array(target.depth + 1).join("　") + target.folder.name;
      select.appendChild(option);
    });
    save.disabled = !targets.length;
    el("fav-copy-status").textContent = targets.length
      ? "コピー元はそのまま残り、選んだフォルダにも同じ問題が追加されます。"
      : "コピーできる別フォルダがありません。先に新しいフォルダを作成してください。";
    UI.openModal(modal);
  }

  function saveFavoriteCopyModal() {
    var row = favCopyModalRow, select = el("fav-copy-folder"), save = el("fav-copy-save");
    if (!row || !select || !select.value || !save) return;
    save.disabled = true;
    Api.copyFavorite(Number(row.exam_id), Number(row.question_number), Number(select.value)).then(function () {
      return ensureFavoritesLoaded(true);
    }).then(function () {
      UI.closeModal(el("favorite-copy-modal"));
      renderFavorites();
      UI.toast("別フォルダにコピーしました", "ok");
    }).catch(function (e) {
      save.disabled = false;
      UI.toast(e.message || "コピーに失敗しました", "err");
    });
  }

  /* ---- お気に入りフォルダ／セクションの作成・改名・削除モーダル ----
     フォルダとセクションは「コンテナ内の名前つき1要素」という点で同じなので、
     作成・改名のモーダルもAPIも共通にし、opts.kind（"folder"/"section"）で文言だけ切り替える。 */
  var favFolderModalState = null;
  // IDで選択し、同名フォルダも階層全体で区別できるようにする。
  function favoriteFolderParentTargets() {
    var targets = [], visited = new Set();
    (function walk(parentId, names) {
      favChildrenOf(parentId).forEach(function (it) {
        if (it.kind !== "folder" || visited.has(Number(it.folder.id))) return;
        visited.add(Number(it.folder.id));
        var path = names.concat([it.folder.name]);
        targets.push({ id: Number(it.folder.id), label: path.join(" / ") });
        walk(Number(it.folder.id), path);
      });
    })(null, []);
    var counts = Object.create(null);
    targets.forEach(function (t) { counts[t.label] = (counts[t.label] || 0) + 1; });
    targets.forEach(function (t) {
      if (counts[t.label] > 1 || t.label === "最上位") t.label += "（ID: " + t.id + "）";
    });
    return targets;
  }
  function openFavoriteFolderModal(opts) {
    if (!el("favorite-folder-modal")) return;
    if (!window.Auth || !Auth.getCurrentUser()) { UI.toast("ログインが必要です", "err"); return; }
    favFolderModalState = opts;
    var isSection = opts.kind === "section";
    var noun = isSection ? "セクション" : "フォルダ";
    el("favorite-folder-modal-title").textContent = opts.mode === "rename" ? noun + "名を変更" : "新規" + noun;
    var icon = el("favorite-folder-modal-icon");
    if (icon) icon.className = "fa-solid " + (isSection ? "fa-bookmark" : "fa-folder-plus") + " ic";
    var label = el("fav-folder-name-label");
    if (label) label.textContent = noun + "名";
    var input = el("fav-folder-name");
    input.placeholder = isSection ? "例: 第1章 医療・健康" : "例: 頻出テーマ";
    input.value = opts.mode === "rename" ? (opts.name || "") : "";
    var parentField = el("fav-folder-parent-field"), select = el("fav-folder-parent");
    var chooseParent = opts.mode === "create" && !isSection;
    parentField.hidden = !chooseParent;
    select.innerHTML = '<option value="">最上位</option>';
    el("fav-folder-save").disabled = chooseParent;
    opts.loading = chooseParent;
    select.disabled = chooseParent;
    el("fav-folder-parent-status").textContent = chooseParent ? "フォルダを読み込み中…" : "";
    UI.openModal(el("favorite-folder-modal"));
    if (chooseParent) ensureFavoritesLoaded(true, true).then(function () {
      if (favFolderModalState !== opts || !el("favorite-folder-modal").classList.contains("open")) return;
      favoriteFolderParentTargets().forEach(function (target) {
        var option = document.createElement("option");
        option.value = String(target.id);
        option.textContent = target.label;
        select.appendChild(option);
      });
      select.value = opts.parentId == null ? "" : String(opts.parentId);
      opts.loading = false;
      select.disabled = false;
      el("fav-folder-parent-status").textContent = "選んだフォルダの直下に作成します。";
      el("fav-folder-save").disabled = false;
    }).catch(function (e) {
      if (favFolderModalState !== opts || !el("favorite-folder-modal").classList.contains("open")) return;
      el("fav-folder-parent-status").textContent = "フォルダの取得に失敗しました。閉じてから再度お試しください。";
      UI.toast(e.message || "フォルダの取得に失敗しました", "err");
    });
    setTimeout(function () {
      if (favFolderModalState === opts && el("favorite-folder-modal").classList.contains("open")) input.focus();
    }, 0);
  }
  function saveFavoriteFolderModal() {
    if (!favFolderModalState || !el("favorite-folder-modal").classList.contains("open")) return;
    var opts = favFolderModalState;
    if (opts.saving || opts.loading) return;
    var noun = opts.kind === "section" ? "セクション" : "フォルダ";
    var name = (el("fav-folder-name").value || "").trim();
    if (!name) { UI.toast(noun + "名を入力してください", "err"); return; }
    var parentId = opts.parentId;
    if (opts.mode === "create" && opts.kind !== "section") {
      var value = el("fav-folder-parent").value;
      parentId = value === "" ? null : Number(value);
      if (parentId !== null && !favoriteFolderParentTargets().some(function (t) { return t.id === parentId; })) {
        UI.toast("親フォルダが見つかりません。作成先を選び直してください", "err"); return;
      }
    }
    opts.saving = true;
    el("fav-folder-save").disabled = true;
    var p = opts.mode === "rename"
      ? Api.renameFavoriteFolder(opts.id, name)
      : Api.createFavoriteFolder(name, parentId, opts.kind);
    p.then(function () {
      if (favFolderModalState === opts) UI.closeModal(el("favorite-folder-modal"));
      if (opts.mode === "create" && opts.kind !== "section" && parentId != null) {
        // 作成した子が見えるよう親と祖先を展開する。
        var folderId = parentId, seen = new Set();
        while (folderId != null && !seen.has(folderId)) {
          seen.add(folderId);
          state.favCollapsed[folderId] = false;
          var folder = (state.favFolders || []).find(function (f) { return Number(f.id) === folderId; });
          folderId = folder && folder.parent_id != null ? Number(folder.parent_id) : null;
        }
        Store.setFavCollapsed(state.favCollapsed);
      }
      return ensureFavoritesLoaded(true);
    }).then(function () {
      renderFavorites();
      UI.toast(noun + (opts.mode === "rename" ? "名を変更しました" : "を作成しました"), "ok");
    }).catch(function (e) {
      UI.toast(e.message || "保存に失敗しました", "err");
    }).finally(function () {
      opts.saving = false;
      if (favFolderModalState === opts) el("fav-folder-save").disabled = false;
    });
  }
  function deleteFavoriteFolderConfirm(id) {
    var folder = (state.favFolders || []).filter(function (f) { return Number(f.id) === id; })[0];
    if (!confirm("フォルダ「" + (folder ? folder.name : "") + "」を削除しますか？（中のお気に入り・印刷セット・サブフォルダは親フォルダへ移動されます）")) return;
    Api.deleteFavoriteFolder(id).then(function () {
      return ensureFavoritesLoaded(true);
    }).then(function () {
      refreshPrintSets(); renderFavorites();
      UI.toast("フォルダを削除しました", "ok");
    }).catch(function (e) { UI.toast(e.message || "削除に失敗しました", "err"); });
  }
  // セクションは中身を持たないので、削除しても大問・フォルダには影響しない
  function deleteFavoriteSectionConfirm(id) {
    var sec = (state.favSections || []).filter(function (s) { return Number(s.id) === id; })[0];
    if (!confirm("セクション「" + (sec ? sec.name : "") + "」を削除しますか？（大問は削除されません）")) return;
    Api.deleteFavoriteFolder(id).then(function () {
      return ensureFavoritesLoaded(true);
    }).then(function () {
      renderFavorites();
      UI.toast("セクションを削除しました", "ok");
    }).catch(function (e) { UI.toast(e.message || "削除に失敗しました", "err"); });
  }

  /* ---------------- ツリー検索（大学→年度→方式→大問） ---------------- */
  function loadTree(force) {
    var box = el("tree-area");
    if (!box) return;
    if (!Store.getWorkerUrl()) { box.innerHTML = noWorkerHtml(); return; }
    if (state.treeLoaded && !force) return;
    box.innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> 読み込み中…</div></div>';
    Api.getUniversities().then(function (data) {
      var universities = data.universities || [];
      if (!universities.length) {
        box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>登録された入試問題がありません。</div></div>';
        return;
      }
      universities.forEach(function (u) { if (u.reading) state.uniReading[u.name] = u.reading; });
      universities.sort(function (a, b) { return uniCmp(a.name, b.name); });
      box.innerHTML = '<div class="tree card">' + universities.map(function (u) {
        return '<div class="tree-node">' + treeRow("uni", "fa-building-columns", esc(u.name), { uid: u.id }) +
          '<div class="tree-children" hidden data-loaded="0"></div></div>';
      }).join("") + '</div>';
      wireUniversityTree(box);
      state.treeLoaded = true;
    }).catch(function (e) {
      box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div></div>";
    });
  }

  function renderUniversityIndex(index) {
    var years = {};
    (index.exams || []).forEach(function (exam) {
      var year = String(exam.year), schedule = exam.schedule || "（方式なし）";
      if (!years[year]) years[year] = {};
      if (!years[year][schedule]) years[year][schedule] = [];
      years[year][schedule].push(exam);
    });
    var html = "";
    Object.keys(years).sort(function (a, b) { return Number(b) - Number(a); }).forEach(function (year) {
      html += '<div class="tree-node">' + treeRow("year", "fa-calendar-days", esc(year) + "年度") + '<div class="tree-children" hidden>';
      Object.keys(years[year]).sort(schedCompare).forEach(function (schedule) {
        html += '<div class="tree-node">' + treeRow("sched", "fa-layer-group", esc(displaySchedule(index.university && index.university.name, year, schedule))) + '<div class="tree-children" hidden>';
        years[year][schedule].forEach(function (exam) {
          (exam.questions || []).forEach(function (question) {
            var category = question.category || "";
            if (category === "長文" && question.zenyaku_title) category += "：" + question.zenyaku_title;
            var label = qLabel(question, {university_name: index.university && index.university.name, year: exam.year, schedule: exam.schedule});
            html += '<button type="button" class="tree-row tree-row-q" data-eid="' + esc(exam.id) +
              '" data-q="' + esc(question.question_number) + '"><i class="fa-solid fa-file-lines tree-ic"></i>' +
              '<span class="tree-label">大問' + esc(label) +
              (category ? ' <span class="tree-cat">' + esc(category) + '</span>' : "") + '</span></button>';
          });
        });
        html += '</div></div>';
      });
      html += '</div></div>';
    });
    return html || '<div class="tree-msg">入試問題が登録されていません。</div>';
  }

  function wireUniversityTree(root) {
    $all(".tree-row", root).forEach(function (row) {
      row.addEventListener("click", function () {
        if (row.classList.contains("tree-row-q")) {
          var siblings = $all(".tree-row-q", row.parentElement);
          state.sortedRows = siblings.map(function (item) {
            return { exam_id: Number(item.getAttribute("data-eid")), question_number: Number(item.getAttribute("data-q")) };
          });
          openExam(Number(row.getAttribute("data-eid")), Number(row.getAttribute("data-q")));
          return;
        }
        var children = row.nextElementSibling;
        if (!children || !children.classList.contains("tree-children")) return;
        var willOpen = children.hidden;
        children.hidden = !willOpen;
        row.classList.toggle("open", willOpen);
        if (willOpen && row.classList.contains("tree-row-uni") && children.getAttribute("data-loaded") === "0") {
          children.setAttribute("data-loaded", "1");
          children.innerHTML = '<div class="tree-msg"><span class="spinner"></span> 読み込み中…</div>';
          Api.getUniversityIndex(Number(row.getAttribute("data-uid"))).then(function (index) {
            children.innerHTML = renderUniversityIndex(index);
            wireUniversityTree(children);
          }).catch(function (error) {
            children.setAttribute("data-loaded", "0");
            children.innerHTML = '<div class="tree-msg">' + esc(error.message) + '</div>';
          });
        }
      });
    });
  }

  function schedOrder(s) {
    var cfg = (state.config && state.config.schedules) || [];
    var i = cfg.indexOf(s);
    return i < 0 ? 999 : i;
  }
  // 方式名から自然な並び順を判定（前期<中期<後期、N日目はN昇順）。認識できなければ null。
  // 設定の並び順（schedOrder）に関わらず、同じ種類同士は常にこの順で表示する。
  function schedNaturalRank(s) {
    var str = String(s || "");
    var m = str.match(/(\d+)\s*日目/);
    if (m) return { group: "day", rank: Number(m[1]) };
    if (/前期/.test(str)) return { group: "term", rank: 0 };
    if (/中期/.test(str)) return { group: "term", rank: 1 };
    if (/後期/.test(str)) return { group: "term", rank: 2 };
    return null;
  }
  function schedCompare(a, b) {
    var ra = schedNaturalRank(a), rb = schedNaturalRank(b);
    if (ra && rb && ra.group === rb.group) return ra.rank - rb.rank;
    return (schedOrder(a) - schedOrder(b)) || String(a).localeCompare(String(b), "ja");
  }

  function treeRow(lvl, icon, label, data) {
    var attrs = "";
    if (data) Object.keys(data).forEach(function (k) { attrs += " data-" + k + '="' + esc(String(data[k])) + '"'; });
    return '<button type="button" class="tree-row tree-row-' + lvl + '"' + attrs + '>' +
      '<i class="fa-solid fa-chevron-right tree-chev"></i>' +
      '<i class="fa-solid ' + icon + ' tree-ic"></i>' +
      '<span class="tree-label">' + label + "</span></button>";
  }

  /* ---------------- 入試問題 表示モーダル ---------------- */
  // 現在ログイン中のユーザーが、指定した試験（examId）内のいずれかの大問をお気に入り登録しているか
  function isExamFavorited(examId) {
    if (!state.favSet) return false;
    var prefix = examId + ":";
    var hit = false;
    state.favSet.forEach(function (key) { if (key.indexOf(prefix) === 0) hit = true; });
    return hit;
  }

  function openExam(examId, qnum) {
    var ticket = ++examOpenEpoch;
    if (inlineQuestionEditor) inlineQuestionEditor.reset();
    state.nav = { examId: examId, qnum: qnum };
    updateExamNav();
    updateExamFavoriteButton(examId, qnum);
    saveOpenExam(examId, qnum);
    UI.openModal(el("exam-modal"));
    if (el("exam-shortcuts")) { el("exam-shortcuts").hidden = true; el("exam-shortcuts").innerHTML = ""; }

    // お気に入り登録済みの大問を含む試験は、この端末に前回表示した内容をキャッシュしてあれば
    // まず即座に表示する（体感速度向上）。裏で最新データを取得して差し替える
    // stale-while-revalidate 方式のため、編集内容もその取得完了時点で反映される。
    var cached = Store.getCachedExam(examId);
    if (cached) {
      renderExamData(cached, qnum);
    } else {
      el("exam-modal-body").innerHTML = '<div class="loading-row"><span class="spinner"></span> 読み込み中…</div>';
    }

    Api.getExam(examId).then(function (data) {
      if (ticket !== examOpenEpoch) return;
      if (isExamFavorited(examId)) Store.setCachedExam(examId, data);
      renderExamData(data, qnum);
    }).catch(function (e) {
      // キャッシュから表示できている場合は、通信エラーでもその内容を表示したままにする
      if (!cached && ticket === examOpenEpoch) {
        el("exam-modal-body").innerHTML = '<div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div>";
      }
    });
  }

  // Api.getExam の結果（またはそのキャッシュ）からタイトル・本文を描画
  function renderExamData(data, qnum) {
    var ex = data.exam;
    var title = ex.year + "年 " + ex.university_name + " " + displayExamSchedule(ex);
    if (qnum != null) {
      var titleQ = (ex.questions || []).filter(function (q) { return q.question_number === qnum; })[0];
      var displayLabel = qLabel(titleQ || { question_number: qnum }, ex);
      if (Number(state.nav.examId) === Number(ex.id) && state.nav.qnum === qnum) state.nav.label = displayLabel;
      title += " 大問" + displayLabel;
    }
    el("exam-modal-title").textContent = title;

    // 指定された大問番号のみ表示（未指定の場合はすべて）
    var questions = ex.questions || [];
    if (qnum != null) {
      questions = questions.filter(function (q) { return q.question_number === qnum; });
    }

    if (inlineQuestionEditor) inlineQuestionEditor.present({
      key:inlineContextKey(ex.id,qnum), examId:ex.id,
      questions:questions.map(function (q) { return {number:q.question_number,label:qLabel(q,ex)}; })
    });

    // 閲覧時には全コーパスを取得せず、既に読み込み済みの場合だけ相対難易度を使用する。
    var hasBody = questions.some(function (q) {
      return examSections(q.problem_text).some(function (s) { return s.type === "本文"; });
    });
    var finish = function () {
      if (hasBody && state.corpus) { ensureLongLevels(); }
      renderExamBody(questions, qnum == null && questions.length > 1, ex);
    };
    finish();
  }

  // 表示モーダルの本文 HTML を組み立てて反映（＋下部ショートカット）
  function renderExamBody(questions, showQHead, ex) {
    var body = "";
    questions.forEach(function (q) {
      var fields = [];
      var sections = questionSections(q);
      sections.forEach(function (sec) {
        if (sec.text.trim()) fields.push(renderField(sec.type, SECTION_ICONS[sec.type] || "fa-circle-question", sec.text, sec.metricText, q.problem_text));
      });
      var head = showQHead ? '<div class="modal-qhead">大問' + esc(qLabel(q, ex)) + "</div>" : "";
      body += head + '<div class="exam-section">' + fields.join('<hr class="exam-hr exam-field-sep">') + "</div>";
    });
    el("exam-modal-body").innerHTML = body || '<div class="empty">大問が登録されていません。</div>';
    layoutExamModal();
    watchExamModalLayout();
    wirePrintChecks();
    buildExamShortcuts();
  }

  var examLayoutObserver = null, examLayoutFrame = 0;
  function layoutExamModal() {
    var root = el("exam-modal-body");
    optimizePrintChoices(root);
    layoutPrintAnswerGroups(root);
  }
  function scheduleExamModalLayout() {
    if (examLayoutFrame) cancelAnimationFrame(examLayoutFrame);
    examLayoutFrame = requestAnimationFrame(function () {
      examLayoutFrame = 0;
      layoutExamModal();
    });
  }
  function watchExamModalLayout() {
    if (!examLayoutObserver && typeof ResizeObserver !== "undefined") {
      examLayoutObserver = new ResizeObserver(scheduleExamModalLayout);
      examLayoutObserver.observe(el("exam-modal-body"));
      el("exam-modal-body").addEventListener("load", scheduleExamModalLayout, true);
    }
    if (document.fonts) document.fonts.ready.then(scheduleExamModalLayout);
  }

  // モーダル下部に「大問N / セクション」への横スクロール式ショートカットを生成
  function buildExamShortcuts() {
    var bar = el("exam-shortcuts");
    if (!bar) return;
    var body = el("exam-modal-body");
    var items = $all(".modal-qhead, .exam-field", body);
    if (items.length < 2) { bar.hidden = true; bar.innerHTML = ""; return; }
    var html = "";
    items.forEach(function (node, i) {
      node.setAttribute("data-anchor", "a" + i);
      var isQ = node.classList.contains("modal-qhead");
      var label = isQ ? node.textContent.trim() : (node.getAttribute("data-sectype") || "");
      if (!label) return;
      html += '<button type="button" class="sc-btn' + (isQ ? " sc-q" : "") + '" data-scroll="a' + i + '">' + esc(label) + "</button>";
    });
    bar.innerHTML = html;
    bar.hidden = false;
    $all("[data-scroll]", bar).forEach(function (b) {
      b.addEventListener("click", function () {
        var t = body.querySelector('[data-anchor="' + b.getAttribute("data-scroll") + '"]');
        if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  // 文字サイズ切替（小→中→大の循環。localStorage に保存し印刷にも反映）
  var FS_ORDER = ["xs", "sm", "md", "lg", "xl"];
  var FS_LABEL = { xs: "極小", sm: "小", md: "中", lg: "大", xl: "極大" };
  function applyFontSize(size) {
    var body = el("exam-modal-body");
    FS_ORDER.forEach(function (s) { body.classList.remove("fs-" + s); });
    body.classList.add("fs-" + size);
    scheduleExamModalLayout();
    el("exam-fontsize").title = "文字サイズ変更（現在: " + FS_LABEL[size] + "）";
  }
  function cycleFontSize() {
    var cur = Store.getFontSize();
    var next = FS_ORDER[(FS_ORDER.indexOf(cur) + 1) % FS_ORDER.length];
    Store.setFontSize(next);
    applyFontSize(next);
    UI.toast("文字サイズ: " + FS_LABEL[next], "ok");
  }

  // セクションタイトル横の「印刷」チェックを配線（種別ごとに localStorage 共有）
  function wirePrintChecks() {
    $all("[data-printsec]", el("exam-modal-body")).forEach(function (cb) {
      cb.addEventListener("change", function () {
        var type = cb.getAttribute("data-printsec");
        Store.setPrintSection(type, cb.checked);
        // 同じ種別のチェックを同期（複数大問で同種セクションがある場合）
        $all("[data-printsec]", el("exam-modal-body")).forEach(function (o) {
          if (o.getAttribute("data-printsec") === type) o.checked = cb.checked;
        });
      });
    });
  }

  // 印刷: モーダルUIは出さず、本文のみを #print-area 経由で印刷
  // チェックを外したセクションは印刷から除外する
  function printExam() {
    var area = el("print-area");
    if (!area) {
      area = create("div", { id: "print-area" });
      document.body.appendChild(area);
    }
    area.className = "viewer-optimized fs-" + Store.getFontSize();
    var clone = el("exam-modal-body").cloneNode(true);
    $all(".print-check", clone).forEach(function (n) { n.parentNode.removeChild(n); });
    $all(".exam-section", clone).forEach(function (sec) {
      $all(".exam-field-sep", sec).forEach(function (h) { h.parentNode.removeChild(h); });
      var kept = [];
      $all(".exam-field", sec).forEach(function (f) {
        if (Store.isPrintSection(f.getAttribute("data-sectype"))) kept.push(f);
        else f.parentNode.removeChild(f);
      });
      // 残ったセクション間に区切り線を入れ直す
      kept.forEach(function (f, i) {
        if (i > 0) {
          var hr = document.createElement("hr");
          hr.className = "exam-hr exam-field-sep";
          f.parentNode.insertBefore(hr, f);
        }
      });
      if (!kept.length) sec.parentNode.removeChild(sec);
    });
    $all("[data-print-answer-lines]", clone).forEach(function (node) {
      node.outerHTML = Markup.answerLinesHtml(Number(node.getAttribute("data-print-answer-lines")), true,
        node.hasAttribute("data-count-words"));
    });
    area.innerHTML = '<h1 class="print-title">' + esc(el("exam-modal-title").textContent) + "</h1>" +
      clone.innerHTML;
    optimizePrintChoices(area, true);
    layoutPrintAnswerGroups(area, true);
    window.print();
  }

  // コピー: 表示中の本文テキストをクリップボードへ
  function copyExam() {
    var text = el("exam-modal-title").textContent + "\n\n" + el("exam-modal-body").innerText;
    var done = function () { UI.toast("コピーしました", "ok"); };
    var fail = function () { UI.toast("コピーに失敗しました", "err"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text) ? done() : fail(); });
    } else {
      legacyCopy(text) ? done() : fail();
    }
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  // 本文・和訳・全訳セクション（段落番号 [1] と字下げを有効にする）
  function isBodySection(label) { return label === "本文" || /全訳|和訳|訳/.test(label); }
  // 英単語数は共有モジュール Difficulty を使用
  function wordCount(text) { return Difficulty.wordCount(text); }
  function markupOpts(label, dialogueSource) {
    var body = isBodySection(label);
    return { section: label, alignLeadingMarks: /^(?:本文|問題|設問)$/.test(label), bodyTitles: label === "本文" || label === "全訳", paraNum: body, zenyaku: /全訳|和訳/.test(label), commentary: label === "解説", dialogueSource: dialogueSource };
  }
  function renderField(label, icon, text, metricText, dialogueSource) {
    var body = isBodySection(label);
    var rendered = renderDisplayContent(label, text, {
      optimizeChoices: true, optimizeAnswers: true, compactCommentary: true, answerLines: "placeholder"
    }, dialogueSource);
    var checked = Store.isPrintSection(label) ? " checked" : "";
    var wc = "";
    if (label === "本文") {
      var d = sectionDifficulty(metricText === undefined ? text : metricText);
      wc = '<div class="word-count">(' + d.words + " words)" +
        (d.score ? ' <span class="level-inline" title="本文の難易度（合成スコア' + (state.longLevel ? '・登録済み長文との比較' : '・固定基準') + '）">' + esc(d.score.toFixed(1)) + " " + esc(d.band) + "</span>" : "") +
        (d.fk !== null ? ' <span class="fk-inline" title="Flesch–Kincaid Grade：本文の読みやすさの参考値。設問の難易度は含みません">FK ' + esc(d.fk.toFixed(1)) + '</span>' : '') +
        "</div>";
    }
    return '<div class="exam-field" data-sectype="' + esc(label) + '" style="margin-bottom:14px">' +
      '<div class="exam-section-title">' + esc(label) +
      '<label class="print-check" title="チェックした項目のみ印刷されます">' +
      '<input type="checkbox" data-printsec="' + esc(label) + '"' + checked + '><span>印刷</span></label>' +
      "</div>" +
      '<div class="exam-doc' + (body ? "" : " no-indent") + '">' + rendered + wc + "</div></div>";
  }

  /* ---------------- 問題印刷タブ ---------------- */
  // 解答面に回すセクション種別（それ以外は問題面）
  function isAnswerSide(type) { return /解答|解説|和訳|訳|答|講評/.test(type); }

  // 1大問のセクション一覧（problem_text の {{セクション}} ＋ 旧カラム互換）
  function questionSections(q, renumber) {
    var sections = renumber ? Markup.parseSections(q.problem_text || "") : examSections(q.problem_text);
    var storedSectionCount = sections.length;
    var hasAns = sections.some(function (s) { return s.type === "解答"; });
    var hasCom = sections.some(function (s) { return s.type === "解説"; });
    if (q.answer_text && q.answer_text.trim() && !hasAns) sections.push({ type: "解答", text: q.answer_text });
    if (q.commentary_text && q.commentary_text.trim() && !hasCom) sections.push({ type: "解説", text: q.commentary_text });
    if (renumber) {
      // リード文と参照を区別できる生セクションで採番した後、表示用に結合する。
      // 末尾のリード文は旧カラムの解答へ移さず、元の問題面に残す。
      sections = renumberPrintSections(sections);
      sections = Markup.mergeLeadSections(sections.slice(0, storedSectionCount)).concat(sections.slice(storedSectionCount));
    }
    // 専用欄の補完と振り直しが済んでから、閲覧と両印刷に共通の順を適用する。
    return Markup.orderAnswerSections(sections);
  }

  // 「ラベルを外す」対象のセクション種別。問題面の主要3種のみで、解答・解説・全訳などは
  // どのセクションか分からなくなると困るため常にラベルを出す。
  var LABEL_HIDABLE = ["問題", "本文", "設問"];

  // A parent can be followed by several compact boxed child answers on one line.
  // Give each compact label/answer pair its own nonbreaking item, just as it was
  // intended to appear, without changing the stored spacing or arbitrary prose.
  function renderAnswerWithInlineBoxedChildren(text, options, optimize) {
    var ordinary = function (value) {
      return optimize ? renderOptimizedAnswers(value, options) : Markup.render(value, options).html;
    };
    // A parent and its first child may intentionally share one line; later
    // children and each paragraph of a long child must hang under that first
    // child rather than under the parent. Only explicit, consecutive child
    // labels qualify; embedded prose references retain their original renderer.
    function narrativeChildren(value) {
      if (/##|:::|\|.*\||\[dialogue\]|\[chat\]|\[boxed(?:[ \t]|\])/.test(value)) return null;
      var rows = String(value).split("\n"), output = [], pending = [], changed = false;
      var parent = /^\s*\{\{((?:問[ \t　]*)?[0-9０-９]{1,3})\}\}[ \t　]+(?=\{\{\{(?!\{))(.+)$/;
      var child = /^\s*\{\{\{([^{}\[\]<>\r\n]{1,12})\}\}\}[ \t　]+(.+)$/;
      function ordinal(label) {
        var v = label.normalize("NFKC").trim().replace(/^\((.+)\)$/, "$1").toLowerCase();
        if (/^[a-z]$/.test(v)) return ["alpha",v.charCodeAt(0)-96];
        if (/^[0-9]{1,3}$/.test(v)) return ["number",Number(v)];
        if (/^[ア-ン]$/.test(v)) return ["kana",v.charCodeAt(0)];
        return null;
      }
      function flush() {
        if (pending.some(function (v) { return v.trim(); })) output.push(renderOptimizedAnswers(pending.join("\n"),options));
        pending = [];
      }
      for (var i=0;i<rows.length;i++) {
        var p=rows[i].match(parent), first=p&&p[2].match(child);
        if (!first) { pending.push(rows[i]); continue; }
        var items=[{label:first[1],body:[first[2]]}], current=items[0], end=i+1, valid=true;
        while (end<rows.length && !/^\s*\{\{(?!\{)/.test(rows[end])) {
          var next=rows[end].match(child);
          if (next) {
            var prev=ordinal(current.label), now=ordinal(next[1]);
            if (!prev||!now||prev[0]!==now[0]||now[1]!==prev[1]+1) {valid=false;break;}
            current={label:next[1],body:[next[2]]};items.push(current);
          } else if (/^\s*(?:\{\{|\[question-|\[\[)/.test(rows[end])) {valid=false;break;}
          else current.body.push(rows[end]);
          end++;
        }
        if (!valid||items.length<2||items.some(function(item){return /\{\{/.test(item.body.join("\n"));})) {pending.push(rows[i]);continue;}
        flush();changed=true;
        output.push('<div class="exam-answer-narrative-parent">'+Markup.questionBadge({label:p[1],level:1})+
          '<div class="exam-answer-narrative-children">'+items.map(function(item){
            return '<div class="exam-answer-narrative-child">'+Markup.questionBadge({label:item.label,level:2})+
              '<div class="exam-answer-narrative-text">'+Markup.render(item.body.join("\n").trim(),options).html+'</div></div>';
          }).join("")+'</div></div>');
        i=end-1;
      }
      if (!changed) return null;
      flush();return '<div class="exam-answer-narrative-layout">'+output.join("")+"</div>";
    }
    var narrative=narrativeChildren(text);
    if (narrative!==null) return narrative;
    if (!/(?:\[question-(?:inverse|mark)\]|\{\{\{[(（])/.test(text) || /##|:::/.test(text)) return ordinary(text);

    // A compact answer can have both a parenthesized child number and a real mark.
    // Treat all three pieces as one cell; never infer groups from prose alone.
    function parenthesizedMarkAnswers(line) {
      if (!/^\s*\{\{\{[(（]/.test(line)) return null;
      var parts = line.trim().split(/[ \t]*　+[ \t]*(?=\{\{\{[(（])/);
      if (parts.length < 2) return null;
      var cells = parts.map(function (part) {
        return part.match(/^\{\{\{((?:\([0-9０-９]{1,3}\)|（[0-9０-９]{1,3}）))\}\}\}[ \t]+\[\[([\uE170\uE180][0-9０-９]{1,3})\]\][ \t]+(\(\([^()\s]{1,16}\)\)|\[circled\][^\[\]\s]{1,16}\[\/circled\])$/);
      });
      if (cells.some(function (cell, i) {
        return !cell || (i > 0 && +cell[1].normalize("NFKC").slice(1, -1) !==
          +cells[i - 1][1].normalize("NFKC").slice(1, -1) + 1);
      })) return null;
      return '<div class="question-subgroup question-subgroup-level-2"><div class="exam-inline-child-answers">' +
        cells.map(function (cell) {
          var answer = cell[3].replace(/^\(\(([^()\s]+)\)\)$/, "[circled]$1[/circled]");
          return '<span class="exam-inline-child-answer">' + Markup.questionBadge({ label: cell[1], level: 2 }) +
            Markup.blankHtml(cell[2]) + '<span>' + Markup.render(answer, options).html + '</span></span>';
        }).join("") + '</div></div>';
    }
    // A run of mark-style child answers is a responsive row-major grid.
    // Each marked number and its single choice are kept together; mixed or
    // multi-choice/long answers continue through their existing layout.
    function alignedMarkAnswers(line) {
      if (!/^\s*\[question-mark\]/.test(line)) return null;
      var parts = line.trim().split(/[ \t]*　+[ \t]*(?=\[question-mark\])/);
      if (parts.length < 2) return null;
      var pairs = parts.map(function (part) {
        return part.match(/^\[question-mark\]\{\{\{([0-9０-９]{1,3})\}\}\}\[\/question-mark\][ \t]*(?:\(\(([0-9０-９A-Za-z]{1,2})\)\)|\[circled\]([0-9０-９A-Za-z]{1,2})\[\/circled\])$/);
      });
      if (pairs.some(function (p, i) {
        return !p || (i && Number(p[1].normalize("NFKC")) !== Number(pairs[i - 1][1].normalize("NFKC")) + 1);
      })) return null;
      return '<div class="question-subgroup question-subgroup-level-2"><div class="exam-mark-answer-grid">' +
        pairs.map(function (p) {
          return '<span class="exam-inline-child-answer">' + Markup.questionBadge({label:p[1],level:2,markLook:true}) +
            '<span>' + Markup.render('[circled]' + (p[2] || p[3]) + '[/circled]', options).html + '</span></span>';
        }).join("") + '</div></div>';
    }
    var pending = [], output = [], changed = false;
    var lines = String(text).split("\n");
    var parentOnly = /^\s*(?:\{\{(?:問[ \t　]*)?[0-9０-９]{1,3}\}\}|\[question-outline\]\{\{(?:問[ \t　]*)?[0-9０-９]{1,3}\}\}\[\/question-outline\])\s*$/;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], joined = false, candidate = line;
      var parenthesized = alignedMarkAnswers(line) || parenthesizedMarkAnswers(line);
      if (parenthesized) {
        if (pending.some(function (row) { return row.trim(); })) output.push(ordinary(pending.join("\n")));
        pending = [];
        changed = true;
        output.push(parenthesized);
        continue;
      }
      // Mark-style children can occupy the line immediately after their parent.
      if (parentOnly.test(line) && /^\s*\[question-mark\]/.test(lines[i + 1] || "")) {
        candidate = line.trim() + " " + lines[i + 1].trim();
        joined = true;
      }
      var match = candidate.match(/^\s*(\{\{(?:問[ \t　]*)?[0-9０-９]{1,3}\}\}|\[question-outline\]\{\{(?:問[ \t　]*)?[0-9０-９]{1,3}\}\}\[\/question-outline\])[ \t　]+(\[question-(?:inverse|mark)\].*)$/);
      if (!match) { pending.push(line); continue; }
      var markLook = match[2].indexOf("[question-mark]") === 0;
      var cells = match[2].trim().split(/[ \t]*　+[ \t]*(?=\[question-(?:inverse|mark)\])/);
      var pairs = cells.map(function (cell) {
        if (markLook) {
          return cell.match(/^\[question-mark\]\{\{\{([0-9０-９]{1,3})\}\}\}\[\/question-mark\][ \t]+(\(\([^()\s]+\)\)|\[circled\][^\[\]\s]+\[\/circled\])$/);
        }
        return cell.match(/^\[question-inverse\]([0-9]{1,2})\[\/question-inverse\][ \t]+(\(\([^()\s]+\)\)|\[circled\][^\[\]\s]+\[\/circled\]|[A-Za-z0-9’'-]+(?: [A-Za-z0-9’'-]+){0,2})$/);
      });
      if (pairs.length < 2 || pairs.some(function (pair, i) {
        if (!pair || pair[2].length > 32) return true;
        var number = Number(pair[1].normalize("NFKC"));
        if (!markLook) return number !== i + 1;
        return i > 0 && number !== Number(pairs[i - 1][1].normalize("NFKC")) + 1;
      })) { pending.push(line); continue; }
      if (joined) i++;
      if (pending.some(function (row) { return row.trim(); })) output.push(ordinary(pending.join("\n")));
      pending = [];
      changed = true;
      output.push('<div class="exam-inline-child-row">' +
        Markup.render(match[1], options).html +
        '<div class="exam-inline-child-answers">' + pairs.map(function (pair) {
          return '<span class="exam-inline-child-answer">' +
            Markup.questionBadge({ label: pair[1], level: 2, inverse: !markLook, markLook: markLook }) +
            '<span>' + Markup.render(markLook ? pair[2].replace(/^\(\(([^()\s]+)\)\)$/, "[circled]$1[/circled]") : pair[2], options).html + '</span></span>';
        }).join("") + '</div></div>');
    }
    if (!changed) return ordinary(text);
    if (pending.some(function (row) { return row.trim(); })) output.push(ordinary(pending.join("\n")));
    return output.join("");
  }

  function renderOptimizedAnswers(text, options) {
    // Named notes share one render scope, and free notes may contain literal
    // question-looking lines. Splitting either into answer cards changes meaning.
    if (/##[A-Za-z0-9_-]{1,64}@[^:#]+::|^[ \t]*##->|^[ \t]*:::注釈[ \t]*\r?$/m.test(String(text || ""))) {
      return Markup.render(text, options).html;
    }
    if (Markup.normalizeTags && /\[(?:question|blank|mark)(?:[ \t]|\])/.test(text)) text = Markup.normalizeTags(text);
    var lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");

    // All explicitly tagged answer rows share the same compact layout, regardless
    // of label glyph or badge style. Old inline lists and mixed mark/blank blocks
    // still use the compatibility paths below.
    function renderTaggedRows() {
      if (/##|:::|\[dialogue\]|\[chat\]|\[boxed(?:[ \t]|\])|\[word-bank\]|\[table\b/.test(text)) return null;
      function parseRow(line) {
        var s = line.trim();
        // Semantic blank-answer and mark labels are compact answer rows too.
        // Their depth is inferred only from an empty, explicit parent heading.
        var m = s.match(/^\[\[([\uE174\uE170\uE180][^\]\r\n]+)\]\][ \t　]+(.+?)\s*$/);
        if (m) return {label:m[1],kind:m[1].charAt(0)==="\uE174"?"blank":"mark",body:m[2]};
        m = s.match(/^\[question-inverse\]([0-9]{1,2})\[\/question-inverse\][ \t　]*(.*)$/);
        if (m) return {label:m[1],level:2,inverse:true,body:m[2]};
        m = s.match(/^\[question-mark\]\{\{\{([0-9０-９]{1,3})\}\}\}\[\/question-mark\][ \t　]*(.*)$/);
        if (m) return {label:m[1],level:2,markLook:true,body:m[2]};
        m = s.match(/^\[question-outline\](\{{2,4})([^{}\[\]<>\r\n]{1,24})(\}{2,4})\[\/question-outline\][ \t　]*(.*)$/);
        if (m && m[1].length === m[3].length) return {label:m[2],level:m[1].length-1,outline:true,body:m[4]};
        m = s.match(/^(\{{2,4})([^{}\n]+)(\}{2,4})(?!})[ \t　]*(.*)$/);
        if (m && m[1].length === m[3].length && !/^(?:補足|見出し|注釈|注記|備考|参考|別解|解説)$/.test(m[2])) return {label:m[2],level:m[1].length-1,body:m[4]};
        return null;
      }
      var roots = [], stack = [], baseLevel = 0, count = 0, current = null;
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var row = parseRow(line);
        if (!row) {
          if (!line.trim()) { if (current) current.lines.push(""); continue; }
          // Bare marks/blank answers (or malformed question tags) must retain
          // their existing semantic grouping, not become a parent's prose.
          if (!current || /^\s*(?:\[\[|\{\{|\[question-)/.test(line)) return null;
          current.lines.push(line);
          continue;
        }
        // Inline labelled lists have independent parsing rules. Never treat
        // those embedded labels as an ordinary single answer.
        if (/\{\{|\[question-(?:mark|inverse|outline)\]/.test(row.body)) return null;
        if (row.kind) {
          if (/\[\[[\uE174\uE170\uE180]/.test(row.body)) return null;
          if (!current) row.level = 1;
          else if (current.kind === row.kind) row.level = current.level;
          else if (!current.kind && !current.lines.join("\n").trim()) row.level = current.level + 1;
          else return null;
        }
        if (!baseLevel) baseLevel = row.level;
        if (row.level < baseLevel) return null;
        while (stack.length && stack[stack.length - 1].level >= row.level) stack.pop();
        if (row.level > baseLevel && (!stack.length || stack[stack.length - 1].level !== row.level - 1)) return null;
        // Do not blend question children and unrelated empty/mark slots in a
        // hierarchy; let the compatibility renderer handle ambiguous groups.
        var siblings = stack.length ? stack[stack.length - 1].children : roots;
        if (siblings.some(function (sibling) {return (!!sibling.kind !== !!row.kind || sibling.kind !== row.kind);})) return null;
        row.lines = [row.body]; row.children = [];
        siblings.push(row);
        stack.push(row); current = row; count++;
      }
      if (count < 2) return null;
      function widthUnits(value) {
        return value.replace(/[\u2E80-\uA4CF\uAC00-\uD7FF\uF900-\uFAFF\uFF01-\uFF60\uFFE0-\uFFE6]/g, "xx").length;
      }
      function valid(row) {
        var body = row.lines.join("\n").trim();
        if (!row.children.length && !body) return false;
        // The normal renderer handles quoted exchanges and paragraph-rich
        // parent bodies. Compact sibling runs must never break these layouts.
        if (row.children.length && body) return false;
        if (row.level > baseLevel && body.split("\n").filter(function (l) { return l.trim(); }).length > 1) return false;
        return row.children.every(valid);
      }
      if (!roots.every(valid)) return null;
      function renderLevel(rows, level) {
        var html = "", open = false;
        function endGroup() { if (open) { html += "</div>"; open = false; } }
        rows.forEach(function (row) {
          var body = row.lines.join("\n").trim();
          var badge = row.kind ? Markup.blankHtml(row.label) : Markup.questionBadge(row), answerHtml = Markup.render(body, options).html;
          var visible = answerHtml.replace(/<[^>]*>/g, "").replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, "x");
          if (row.children.length) {
            endGroup();
            html += '<div class="question-block-header' + (level > 1 ? " question-level-" + level : "") + '">' + badge +
              (body ? '<span class="qtext">' + answerHtml + '</span>' : "") + '</div>';
            html += renderLevel(row.children, level + 1);
            return;
          }
          var long = widthUnits(visible) > 40 || widthUnits(row.label) > 24 || body.length > 80 ||
            /^(?:解答例|別解|模範解答|例文)$/.test(row.label.trim()) ||
            body.split("\n").filter(function (l) { return l.trim(); }).length > 1 || /\|.*\||!\[/.test(body) ||
            /<(?:img|table)\b/i.test(answerHtml);
          if (long) endGroup();
          if (!open) { html += '<div class="print-answer-group">'; open = true; }
          html += '<div class="print-answer-item' + (long ? ' print-answer-long' : '') + '">' + badge +
            '<div class="print-answer-text">' + answerHtml + '</div></div>';
          if (long) endGroup();
        });
        endGroup();
        return level > 1 ? '<div class="question-subgroup question-subgroup-level-' + level + '">' + html + '</div>' : html;
      }
      return renderLevel(roots, baseLevel);
    }
    var taggedRows = renderTaggedRows();
    if (taggedRows !== null) return taggedRows;
    var entries = [], preamble = [], current = null;
    var labelBody = "(?:問)?[0-9０-９]+(?:[-－.．][0-9０-９]+|[A-Za-z])?|[A-Za-z]|[IVXivx]+";
    var bracketedLineMarker = /^\s*\{\{([\[［][0-9０-９]+[\]］])\}\}[ \t　]*(.*)$/;
    var labelPattern = "(" + labelBody + ")";
    var marker = new RegExp("^\\s*\\{\\{" + labelPattern + "\\}\\}[ \\t　]*(.*)$");
    var inlineBoundary = new RegExp("[ \\t　]+(?=\\{\\{" + labelPattern + "\\}\\})", "g");
    var outlined = new RegExp("^\\s*\\[question-outline\\]\\{\\{" + labelPattern + "\\}\\}\\[\\/question-outline\\][ \\t　]*(.*)$");
    function matchAnswerMarker(line) {
      var boxed = line.match(outlined);
      if (!boxed) return line.match(marker) || (!blankAnswers && line.match(bracketedLineMarker));
      boxed.outline = true;
      return boxed;
    }
    // Parenthesized or dotted numeric headings also delimit short answer groups.
    // Do not broaden the inline splitter: "(1)" may be part of a prose answer.
    function groupMarker(line) {
      return matchAnswerMarker(line) ||
        line.match(/^\s*\{\{([（(][0-9０-９]+[）)]|[0-9０-９]+[.．])\}\}[ \t　]*(.*)$/);
    }
    // A bare parent followed by one short answer per child can share a row.
    // Keep the hierarchy, order and label styling. Larger or ambiguous blocks
    // (continuations, grandchildren, tables, notes) stay in the normal renderer.
    if (!/##|:::|\|/.test(text) && lines.some(function (line) {
      return /^\s*(?:\{\{\{(?!\{)|\[question-mark\]|\[\[[\uE174\uE170\uE180])/.test(line);
    })) {
      var chunks = [], start = 0;
      for (var i = 0; i < lines.length; i++) {
        var parent = groupMarker(lines[i]);
        if (!parent || parent[2].trim()) continue;
        var end = i + 1;
        while (end < lines.length && !groupMarker(lines[end])) end++;
        var rows = lines.slice(i + 1, end).filter(function (row) { return row.trim(); });
        var kind = "", items = [];
        var valid = rows.length >= 2 && rows.every(function (row) {
          var child = row.match(/^\s*\{\{\{([^{}\[\]<>\r\n]{1,24})\}\}\}[ \t　]+(.+?)\s*$/);
          var styledChild = !child && row.match(/^\s*\[question-mark\]\{\{\{([0-9０-９]{1,3})\}\}\}\[\/question-mark\][ \t　]+(.+?)\s*$/);
          child = child || styledChild;
          var mark = row.match(/^\s*\[\[([\uE170\uE180][0-9０-９]{1,3})\]\][ \t　]+(.+?)\s*$/);
          var part = child || mark || row.match(/^\s*\[\[(\uE174[^\]\r\n]+)\]\][ \t　]+(.+?)\s*$/);
          var type = child ? "question" : mark ? "mark" : "blank";
          if (!part || (kind && kind !== type) || part[2].length > 32 ||
              !/^(?:\[circled\][^\[\]\s]+\[\/circled\]|[（(]{2}[^()（）\s]+[）)]{2}|[○〇×]|[A-Za-z0-9’'-]+(?:[ ]+[A-Za-z0-9’'-]+){0,2})$/.test(part[2])) return false;
          kind = type;
          var badge = child ? Markup.questionBadge({ label: part[1], level: 2, markLook: !!styledChild }) : Markup.blankHtml(part[1]);
          items.push('<div class="print-answer-item">' + badge +
            '<div class="print-answer-text">' + Markup.render(part[2], options).html + '</div></div>');
          return true;
        });
        if (!valid) continue;
        chunks.push(Markup.render(lines.slice(start, i + 1).join("\n"), options).html);
        chunks.push('<div class="question-subgroup question-subgroup-level-2"><div class="print-answer-group">' +
          items.join("") + '</div></div>');
        start = end;
        i = end - 1;
      }
      if (chunks.length) {
        if (start < lines.length) chunks.push(Markup.render(lines.slice(start).join("\n"), options).html);
        return chunks.join("");
      }
    }
    // Standalone blank-number answers use the same layout. Keep blanks inside
    // {{question}} answers in their existing body rather than splitting them.
    var blankAnswers = !lines.some(function (line) { return groupMarker(line); }) &&
      lines.some(function (line) { return /^\s*\[\[/.test(line); });
    if (blankAnswers) {
      labelPattern = "(\\uE174[^\\]\\r\\n]+|[\\uE170\\uE180]?(?:" + labelBody + "))";
      marker = new RegExp("^\\s*\\[\\[" + labelPattern + "\\]\\][ \\t　]*(.*)$");
      inlineBoundary = new RegExp("(\\S)[ \\t　]*(?=\\[\\[" + labelPattern + "\\]\\])", "g");
    }
    lines = lines.reduce(function (result, line) {
      if (!matchAnswerMarker(line)) return result.concat(line);
      var parts = line.replace(inlineBoundary, blankAnswers ? "$1\n" : "\n").split("\n");
      // Compact answer lists may share a line. Sentence references to other questions stay inline.
      var compactList = parts.length > 1 && parts.every(function (part) {
        var match = matchAnswerMarker(part), body = match && match[2].trim();
        // Without an explicit full-width separator, only compact answer tokens
        // are unambiguous. Prose may refer to another question without punctuation.
        return body && body.length <= 80 && (/^(?:[A-Za-z]|[0-9０-９]+)$/.test(body) ||
          /^(?:[（(]{2}[^()（）]+[）)]{2}|\[\[[^\]]+\]\]|[・,\/＋+−―–—=<>_-])+$/.test(body));
      });
            // Full-width spaces are the stored separator for answer entries. Keep
      // ordinary sentence references (separated by an ASCII space) inline.
      var mixedList = parts.length > 1 && (blankAnswers ? /　+\[\[/.test(line) : /　+\{\{/.test(line)) && parts.every(function (part, i) {
        var match = matchAnswerMarker(part);
        if (!match || !match[2].trim()) return false;
        if (!i) return true;
        var previous = matchAnswerMarker(parts[i - 1]);
        var number = Number(match[1].replace(/^[問\uE170\uE180]/, ""));
        var prevNumber = Number(previous[1].replace(/^[問\uE170\uE180]/, ""));
        return number === prevNumber + 1;
      });
      return result.concat(compactList || mixedList ? parts : line);
    }, []);
    lines.forEach(function (line) {
      var match = matchAnswerMarker(line);
      if (match) {
        current = { label: match[1], outline: match.outline, lines: [match[2]] }; entries.push(current);
      } else if (current) current.lines.push(line);
      else preamble.push(line);
    });
    // Ambiguous headings or incomplete entries retain the original rendering.
    if (!entries.length || entries.some(function (entry) {
      return !entry.lines.join("\n").trim() || entry.lines.some(function (line, index) {
        // A model-answer label can start the body of a bracketed writing task.
        if (index === 0 && /^[\[［]/.test(entry.label) && /^\s*\{\{解答例\}\}/.test(line)) return false;
        // An outlined parent may intentionally carry explicit level-2/3 children.
        return (entry.outline ? /^\s*\{\{(?!\{)/ : /^\s*\{\{/).test(line);
      });
    })) return Markup.render(text, options).html;
    var prefix = preamble.join("\n").trim();
    var html = prefix ? Markup.render(prefix, options).html : "";
    var groupOpen = false;
    entries.forEach(function (entry) {
      var body = entry.lines.join("\n").trim();
      var answerHtml = Markup.render(body, options).html;
      // Reserve a full row before measuring the compact group. Otherwise one
      // wide Japanese answer can force every preceding short answer into one column.
      var visible = answerHtml.replace(/<[^>]*>/g, "").replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, "x");
      var widthUnits = visible.replace(/[\u2E80-\uA4CF\uAC00-\uD7FF\uF900-\uFAFF\uFF01-\uFF60\uFFE0-\uFFE6]/g, "xx").length;
      var long = widthUnits > 40 || body.length > 80 ||
        body.split("\n").filter(function (line) { return line.trim(); }).length > 1 ||
        /\|.*\||!\[/.test(body) || /<(?:img|table)\b/i.test(answerHtml);
      if (long && groupOpen) { html += "</div>"; groupOpen = false; }
      if (!groupOpen) { html += '<div class="print-answer-group">'; groupOpen = true; }
      html += '<div class="print-answer-item' + (long ? ' print-answer-long' : '') + '">' +
        (blankAnswers ? Markup.blankHtml(entry.label) : Markup.questionBadge({label: entry.label, level: 1, outline: entry.outline})) +
        '<div class="print-answer-text">' + answerHtml + '</div></div>';
      if (long) { html += '</div>'; groupOpen = false; }
    });
    return html + (groupOpen ? "</div>" : "");
  }

  // Literal source notes must not be rewritten by display-only conveniences.
  function mapOutsideFreeNotes(text, transform) {
    var source = String(text || ""), result = "", last = 0, match;
    var notes = /^[ \t]*:::注釈[ \t]*\r?\n[\s\S]*?^[ \t]*:::[ \t]*(?=\r?$)/gm;
    while ((match = notes.exec(source))) {
      result += transform(source.slice(last, match.index)) + match[0];
      last = notes.lastIndex;
    }
    return result + transform(source.slice(last));
  }

  // Shared display-only transformations for the viewer and optional print settings.
  function renderDisplayContent(label, text, opts, dialogueSource) {
    if (Markup.normalizeTags) text = Markup.normalizeTags(text);
    if (opts && opts.optimizeChoices && ["問題", "設問"].indexOf(label) >= 0) {
      text = mapOutsideFreeNotes(text, function (part) {
        return part.split("\n").map(function (line) {
          if (!/^\s*[（(]{2}[^()（）]+[）)]{2}\s+\S/.test(line)) return line;
          return line.replace(/([^\s])([ \t　]+)(?=[（(]{2}[^()（）]+[）)]{2}\s+\S)/g, "$1\n");
        }).join("\n");
      });
    }
    var renderOptions = markupOpts(label, dialogueSource);
    if (opts && !isAnswerSide(label)) renderOptions.answerLines = opts.answerLines;
    var rendered = label === "解答"
      ? renderAnswerWithInlineBoxedChildren(text, renderOptions, opts && opts.optimizeAnswers)
      : Markup.render(text, renderOptions).html;
    if (opts && opts.compactCommentary && label === "解説") {
      // Remove only blank-line spacers. Keep real line breaks, paragraphs, headings and tables.
      rendered = rendered.replace(/<div style="height:\.6em"><\/div>/g, "");
    }
    return rendered;
  }

  function printField(label, text, opts, dialogueSource) {
    var body = isBodySection(label);
    var hideLabel = opts && opts.hideLabels && LABEL_HIDABLE.indexOf(label) >= 0;
    // 本文セクションのみ、5行ごとの行番号の対象にする（renderPrintPreview/runPrint 側で
    // .linenum-target を目印に実際の行番号を後付けする。CSSだけでは折り返し後の
    // 「見た目の行」境界を判定できないため JS 側で計測する。addLineNumbers 参照）。
    var lineNum = opts && opts.lineNumbers && label === "本文";
    var refs = [];
    if (opts && opts.lineReferences && label === "設問") {
      text = mapOutsideFreeNotes(text, function (part) {
        return part.replace(/(["“”‘’])([^"“”‘’\n]+)(["“”‘’])(\s+(?:in|on)\s+)(lines?)(\s+)(\d+(?:\s*(?:[\/–—-]|to|and)\s*\d+)?)/gi, function (_, quote, phrase, closeQuote, prep, line, space, number) {
          var token = "EXAMLINEREF" + refs.length + "TOKEN";
          refs.push({ token: token, phrase: phrase, original: line + space + number });
          return quote + phrase + closeQuote + prep + token;
        });
      });
    }
    var rendered = renderDisplayContent(label, text, Object.assign({}, opts, { answerLines: "print" }), dialogueSource);
    refs.forEach(function (ref) {
      rendered = rendered.replace(ref.token, '<span class="print-line-ref" data-phrase="' + esc(ref.phrase) + '" data-original="' + esc(ref.original) + '">' + esc(ref.original) + "</span>");
    });
    return '<div class="print-field"' + (opts && opts.headless ? ' data-headless-section="' + esc(label) + '"' : '') + '>' +
      (hideLabel ? "" : '<div class="print-field-label">' + esc(label) + "</div>") +
      '<div class="exam-doc' + (body ? "" : " no-indent") + (lineNum ? " linenum-target" : "") + '">' +
      rendered + "</div></div>";
  }

  // 印刷ドキュメントの HTML を構築（表紙 → 問題面 → 解答面）
  // 大問を一意に識別するキー。お気に入りフォルダの印刷では複数の試験の大問が混ざり
  // question_number が衝突するため、常に (exam_id, question_number) で識別する。
  function printQKey(q) {
    return (q.exam_id != null ? q.exam_id : 0) + ":" + q.question_number;
  }
  // 大問が印刷対象か（未設定＝デフォルトで対象。明示的に false のときのみ除外）
  function isPrintQ(q) {
    return state.printQSel[printQKey(q)] !== false;
  }

  // 印刷の見出し・選択一覧で共用する試験名（空の日程は省略）。
  function printExamLabel(exam) {
    return [exam.year, exam.university_name, displayExamSchedule(exam)].map(function (part) {
      return part == null ? "" : String(part).trim().replace(/\s+/g, " ");
    }).filter(Boolean).join(" ");
  }
  // 大問見出しの文字列。subtitle 指定時は「1. 2018 関西医科 前期 大問3」のように
  // 通し番号と試験情報を添える（お気に入りフォルダの印刷では大問が複数の試験にまたがるため）。
  function printQHeading(q, seq, opts) {
    var base = "大問" + qLabel(q);
    if (!opts || !opts.qSubtitle) return base;
    var c = q._ctx || {};
    return [seq + ".", printExamLabel(c), base].filter(Boolean).join(" ");
  }

  // 印刷対象の大問を、印刷順（お気に入りフォルダはユーザーが並べた順、
  // 試験単位は大問番号順）で返す。
  function printQuestions(ex) {
    var qs = (ex.questions || []).slice();
    if (ex.kind !== "favFolder" && ex.kind !== "printSet") {
      qs.sort(function (a, b) {
        return (Number(a.question_number) || 0) - (Number(b.question_number) || 0);
      });
    }
    return qs.filter(isPrintQ);
  }

  // 印刷順の要素列（セクション見出し + 大問）。お気に入りフォルダの印刷では
  // ユーザーがツリーに挿入したセクションが同じ順序で挟まる。
  // セクションを持たない試験単位の印刷では大問だけの列になる。
  function printItems(ex) {
    var qs = printQuestions(ex);
    if (!ex.items) return qs.map(function (q) { return { kind: "question", q: q }; });
    // 「印刷する大問」で外した大問はここで除く（セクション見出しは常に残し、
    // その面に中身が1つも出ないセクションは描画時に落とす。part() 参照）
    var keep = {};
    qs.forEach(function (q) { keep[printQKey(q)] = true; });
    return ex.items.filter(function (it) {
      return it.kind === "section" || keep[printQKey(it.q)];
    });
  }

  // 印刷用のコピーだけを変換する。問題面で定義された番号を両面で共有し、
  // 段落番号 [N]・選択肢 ((N))・URL・語注・出典の数字は触らない。
  function renumberPrintSections(sections) {
    if (Markup.normalizeTags) sections = sections.map(function (s) { return Object.assign({}, s, { text: Markup.normalizeTags(s.text) }); });
    var namedQuestions = {}, questions = {}, blanks = {}, plainLabels = {};
    var namedCount = 0, questionCount = 0, blankCount = 0;
    function protectedText(text, transform) {
      var saved = [];
      var safe = String(text || "").replace(/^[ \t]*:::注釈[ \t]*\r?\n[\s\S]*?^[ \t]*:::[ \t]*(?=\r?$)|(?<!\{)(?:\{\{\{\{[^{}\n]+\}\}\}\}|\{\{\{[^{}\n]+\}\}\})(?!})|!\[[^\]]*\]\([^\n]*?\)|https?:\/\/[^\s<>]+|##[\s\S]*?##|!!!![\s\S]*?!!!!|`[^`\n]*`/gm, function (m) {
        saved.push(m); return "\u0001" + (saved.length - 1) + "\u0002";
      });
      // A line-initial underline marker is a reference, not a new question.
      // Match the normalized single, double and wavy forms used by Markup.
      safe = safe.replace(/[（(]\d+[）)](?=[ \t]*(?:__[^_\r\n]+__|==[^=\r\n]+==(?!:\w)|~~(?!~)[^~\r\n]+~~))|(?:下線|傍線|波線)(?:部|箇所)?[ \t]*[（(]\d+[）)](?:[ \t]*(?:[〜～~–—-]|から|to)[ \t]*[（(]\d+[）)])+/g, function (marker) {
        saved.push(marker); return "\u0001" + (saved.length - 1) + "\u0002";
      });
      return transform(safe).replace(/\u0001(\d+)\u0002/g, function (_, i) { return saved[Number(i)]; });
    }
    function add(map, n, blank) {
      n = String(Number(n));
      if (!Object.prototype.hasOwnProperty.call(map, n)) {
        map[n] = blank ? ++blankCount : map === namedQuestions ? ++namedCount : ++questionCount;
      }
    }
    var rangeJoin = "\\s*(?:[〜～~–—-]|から|to)\\s*";
    var blankLabel = "\\[\\[\\s*(?:(?:--\\s*)?\\d+\\s*(?:--)?|=\\s*\\d+\\s*=)\\s*\\]\\]";
    var questionLabel = "\\{\\{\\s*(?:問\\s*)?\\d+\\s*\\}\\}";
    var referenceRanges = new RegExp(blankLabel + "(?:" + rangeJoin + blankLabel + ")+|" +
      questionLabel + "(?:" + rangeJoin + questionLabel + ")+|問\\s*\\d+(?:" + rangeJoin + "(?:問\\s*)?\\d+)+", "g");
    // 通常の丸括弧範囲も参照。二重括弧の選択肢 ((N)) は対象外。
    var parenLabel = "[（(]\\s*\\d+\\s*[）)]";
    var parenRanges = new RegExp("(^|[^（(])(" + parenLabel + "(?:" + rangeJoin + parenLabel + ")+)(?![）)])", "g");
    function referenceSuffix(text) {
      // 明示的な参照表現だけを除外する。「がん」「におい」等で始まる設問を
      // 助詞の1文字だけで参照と誤判定しない。
      return /^(?:\*\*)?[ \t]*(?:の(?:解答|答え|説明|解説|結果|内容)|(?:を|も|に)?(?:参照|参考)|を(?:見|確認)|について|まで|[〜～~–—-])/.test(text);
    }
    var definitions = [], blankDefinitions = [];
    sections.forEach(function (sec) {
      if (isAnswerSide(sec.type) || sec.type === "リード文" || sec.type === "編集注") return;
      protectedText(sec.text, function (text) {
        // 範囲説明は番号の定義ではない。旧形式の統合済みリード文でも、
        // [[49]]〜[[71]] の終点が2番を消費しないよう、採番時だけ退避する。
        text = text.replace(/\[\/?question-outline\]/g, "").replace(referenceRanges, "\u0005").replace(parenRanges, "$1\u0005");
        text.split("\n").forEach(function (line) {
          // Explicit {{(3)}} headings keep their parentheses and number. A plain
          // answer label (3) must follow that heading, not a coincident [[3]].
          var fixed = line.match(/^\s*(?:@@)?(?:\*\*)?\{\{\s*[（(](\d+)[）)]\s*\}\}/);
          if (fixed) plainLabels[String(Number(fixed[1]))] = true;
          // 行中の {{問7}} 等も参照。実際の小問見出しの出現順だけで採番する。
          var m = line.match(/^\s*(?:@@)?(?:\*\*)?(?:\{\{\s*(?:問\s*)?(\d+)\s*\}\}|問\s*(\d+)(?![\dA-Za-z])|[（(](\d+)[）)]|(\d+)[.．、：:](?=\s|[^\d]))/);
          if (m && !referenceSuffix(line.slice(m[0].length))) {
            definitions.push({n: m[1] || m[2] || m[3] || m[4], type: sec.type,
              named: /^\s*(?:@@)?(?:\*\*)?(?:\{\{\s*問|問)/.test(line), marked: !!m[1]});
          }
        });
        text.replace(new RegExp(blankLabel, "g"), function (token) {
          var n = token.match(/\d+/)[0];
          blankDefinitions.push({n: n, type: sec.type}); return token;
        });
        return text;
      });
    });
    // 本文が設問の空所の一部だけを参照する場合は、設問の順で対応付ける。
    // 本文に独立した空所群がある場合や設問欄のない旧形式は従来順を保つ。
    var questionBlanks = blankDefinitions.filter(function (d) { return d.type === "設問"; });
    var passageBlanks = blankDefinitions.filter(function (d) { return d.type === "本文" || d.type === "問題"; });
    var questionBlankIds = {};
    questionBlanks.forEach(function (d) { questionBlankIds[String(Number(d.n))] = true; });
    var preferQuestionBlanks = passageBlanks.length && passageBlanks.every(function (d) { return questionBlankIds[String(Number(d.n))]; });
    (preferQuestionBlanks ? questionBlanks.concat(blankDefinitions.filter(function (d) { return d.type !== "設問"; })) : blankDefinitions)
      .forEach(function (d) { add(blanks, d.n, true); });
    // 問Nと(4)/{{4}}は別の番号体系。下位番号や本文の参照で小問を採番しない。
    // 明示的な問題/設問欄があれば、その見出しの表示順を基準にする。
    var namedDefinitions = definitions.filter(function (d) { return d.named; });
    var questionDefinitions = namedDefinitions.filter(function (d) { return d.type === "設問" || d.type === "問題"; });
    (questionDefinitions.length ? questionDefinitions : namedDefinitions).forEach(function (d) { add(namedQuestions, d.n, false); });
    definitions.forEach(function (d) {
      if (d.named) return;
      if (namedCount && !d.marked) plainLabels[String(Number(d.n))] = true;
      else add(questions, d.n, false);
    });
    // 解答やリード文の {{66}} は、問題側では [[66]] として定義されることもある。
    // 定義をすべて集めた後で参照も変換し、参照だけの番号は新規採番しない。
    function number(map, n, fallback, last) {
      var key = String(Number(n)), v = map[key];
      if (v == null && fallback) v = fallback[key];
      if (v == null && last) v = last[key];
      return v == null ? n : String(v);
    }
    function questionNumber(n) { return number(namedQuestions, n, questions, blanks); }
    function itemNumber(n) { return number(questions, n, blanks, namedQuestions); }
    function blankNumber(n) { return number(blanks, n, questions, namedQuestions); }
    function plainNumber(n) {
      var key = String(Number(n));
      return plainLabels[key] ? n : itemNumber(n);
    }
    return sections.map(function (sec) {
      var copy = Object.assign({}, sec);
      // 編集注の小問参照は監査時の原本番号なので、印刷で振り直さない。
      if (sec.type === "編集注") return copy;
      copy.text = protectedText(sec.text, function (text) {
        // バッジを先に置換して退避し、生成した「問1」を後段でもう一度変換しない。
        var labels = [];
        function label(value) { labels.push(value); return "\u0003" + (labels.length - 1) + "\u0004"; }
        // Answer labels follow only an actual renumbered blank, never a coincident question number.
        text = text.replace(/\[\[([\uE174\uE175])(\d+)\]\]/g, function (_, kind, n) {
          return label("[[" + kind + number(blanks, n) + "]]");
        });
        // Equal-delimited paragraph blanks share the normal blank number map,
        // but must retain both delimiters (malformed tokens are not rewritten).
        text = text.replace(/(\[\[\s*=\s*)(\d+)((?:\s*(?:[〜～~–—-]|から|to)\s*\d+)*)(\s*=\s*\]\])/g, function (_, a, n, rest, b) {
          return label(a + blankNumber(n) + rest.replace(/\d+/g, blankNumber) + b);
        });
        // {{56-61}} 等の範囲見出しも、実際の空所・小問の対応表を共有する。
        text = text.replace(/(\{\{\s*(?:問\s*)?)(\d+)((?:\s*(?:[〜～~–—-]|から|to)\s*(?:問\s*)?\d+)+)(\s*\}\})/g, function (_, a, n, rest, b) {
          var resolve = /問/.test(a) ? questionNumber : itemNumber;
          return label(a + resolve(n) + rest.replace(/\d+/g, resolve) + b);
        });
        text = text.replace(/(\[\[\s*(?:--\s*)?)(\d+)((?:\s*(?:[〜～~–—-]|から|to)\s*\d+)+)(\s*(?:--)?\s*\]\])/g, function (_, a, n, rest, b) {
          return label(a + blankNumber(n) + rest.replace(/\d+/g, blankNumber) + b);
        });
        text = text.replace(/(\{\{\s*(?:問\s*)?)(\d+)(\s*\}\})/g, function (_, a, n, b) {
          return label(a + (/問/.test(a) ? questionNumber(n) : itemNumber(n)) + b);
        });
        text = text.replace(/(\[\[\s*(?:--\s*)?)(\d+)(\s*(?:--)?\s*\]\])/g, function (_, a, n, b) {
          return label(a + blankNumber(n) + b);
        });
        text = text.replace(/(^|[^大質疑])(問\s*)(\d+)((?:\s*(?:[〜～~–—-]|から|to)\s*(?:問\s*)?\d+)+)(?![\dA-Za-z])/g, function (_, before, a, n, rest) {
          return before + label(a + questionNumber(n) + rest.replace(/\d+/g, questionNumber));
        });
        text = text.replace(/(^|[^大質疑])問(\s*)(\d+)(?![\dA-Za-z])/g, function (_, a, space, n) {
          return a + "問" + space + questionNumber(n);
        });
        // リード文の (35)〜(42) も、本文の空所・小問の定義から変換する。
        // 全端点が既知の範囲のみ扱い、未知の数値範囲はそのまま退避する。
        text = text.replace(parenRanges, function (_, before, range) {
          var known = (range.match(/\d+/g) || []).every(function (n) {
            var key = String(Number(n));
            return questions[key] != null || blanks[key] != null || namedQuestions[key] != null || plainLabels[key];
          });
          return before + label(known ? range.replace(/\d+/g, function (n) {
            return plainNumber(n);
          }) : range);
        });
        // 括弧と区切り付きの行頭番号。選択肢マークアップの二重括弧は一致しない。
        text = text.replace(/^(\s*(?:@@)?(?:\*\*)?)(?:([（(])(\d+)([）)])|(\d+)([.．、：:])(?=\s|[^\d]))/gm, function (_, prefix, a, n, b, bare, sep) {
          return prefix + (a ? a + plainNumber(n) + b : plainNumber(bare) + sep);
        });
        return text.replace(/\u0003(\d+)\u0004/g, function (_, i) { return labels[Number(i)]; });
      });
      return copy;
    });
  }

  function buildPrintHtml(ex, opts, useDraftTitles) {
    if (ex.kind === "printSet") return buildMultiPrintHtml(ex, opts, useDraftTitles);
    if (ex.kind === "exam") ex = Object.assign({}, ex, {folderId: "exam-" + ex.id});
    var html = "";
    if (opts.cover) {
      var coverClass = "print-cover" + (opts.nameField ? " has-name-field" : "");
      var nameField = opts.nameField
        ? '<div class="pc-name-field" aria-label="氏名記入欄"><span>氏名:</span><span class="pc-name-line" aria-hidden="true"></span></div>'
        : "";
      if (ex.kind === "favFolder" || ex.kind === "exam") {
        // お気に入りフォルダ: 既定3行に加え、必要なら任意の行を追加できる。
        // 編集中の下書きはプレビューだけに使い、印刷には保存済みの文言だけを使う。
        var lines = favFolderTitleLines(ex.folderId, ex);
        var sizes = favFolderTitleSizes(ex.folderId);
        var colors = favFolderTitleColors(ex.folderId);
        var draft = state.printTitleDrafts && state.printTitleDrafts[String(ex.folderId)];
        if (useDraftTitles && Array.isArray(draft)) lines = draft.slice();
        var sizeDraft = state.printTitleSizeDrafts && state.printTitleSizeDrafts[String(ex.folderId)];
        if (useDraftTitles && Array.isArray(sizeDraft)) sizes = sizeDraft.slice();
        var colorDraft = state.printTitleColorDrafts && state.printTitleColorDrafts[String(ex.folderId)];
        if (useDraftTitles && Array.isArray(colorDraft)) colors = colorDraft.slice();
        var sizeMenuOpen = useDraftTitles && state.printTitleSizeOpen;
        while (lines.length < 3) lines.push("");
        var line = function (cls, index, text) {
          if (!useDraftTitles) return '<div class="' + cls + (ex.kind !== "exam" || sizes[index] || colors[index] ? ' pc-title-edit' : '') + (sizes[index] ? ' pc-title-size-' + sizes[index] : '') + (colors[index] ? ' pc-title-color-' + colors[index] : '') + '">' + esc(text) + '</div>';
          var isSizeMenuOpen = sizeMenuOpen && String(sizeMenuOpen.folderId) === String(ex.folderId) && Number(sizeMenuOpen.line) === index;
          return '<div class="pc-title-row">' +
            '<div class="' + cls + ' pc-title-edit' + (sizes[index] ? ' pc-title-size-' + sizes[index] : '') + (colors[index] ? ' pc-title-color-' + colors[index] : '') + '" data-print-title="' + esc(String(ex.folderId)) +
              '"' + (ex.folderId === "print-set" ? ' data-set-cover="' + index + '"' : '') + ' data-line="' + index + '" tabindex="0" role="textbox" aria-label="表紙タイトル' + (index + 1) + '行目" title="空欄はクリック、文字のある行はダブルクリックで編集">' + esc(text) + "</div>" +
            '<button type="button" class="pc-title-settings-toggle" data-print-title-size-toggle="' + esc(String(ex.folderId)) + '" data-line="' + index + '" aria-label="この行の文字設定" aria-expanded="' + (isSizeMenuOpen ? 'true' : 'false') + '"><i class="fa-solid fa-gear"></i></button>' +
            '<div class="pc-title-size-menu" data-print-title-size-menu="' + esc(String(ex.folderId)) + '" data-line="' + index + '"' + (isSizeMenuOpen ? '' : ' hidden') + '>' +
              '<div class="pc-title-setting-line"><span>文字サイズ</span>' + [1,2,3,4,5].map(function (n) { return '<button type="button" data-print-title-size="' + esc(String(ex.folderId)) + '" data-line="' + index + '" data-size="' + n + '"' + (sizes[index] === n ? ' class="selected"' : '') + '>' + n + '</button>'; }).join("") + '</div>' +
              '<div class="pc-title-setting-line"><span>文字色</span>' + [1,2,3,4,5].map(function (n) { return '<button type="button" class="pc-title-color-choice pc-title-color-choice-' + n + (colors[index] === n ? ' selected' : '') + '" data-print-title-color="' + esc(String(ex.folderId)) + '" data-line="' + index + '" data-color="' + n + '" aria-label="文字色' + n + '"><i class="fa-solid fa-circle"></i></button>'; }).join("") + '</div>' +
            '</div>' +
          "</div>";
        };
        html += '<div class="' + coverClass + '">' +
          lines.map(function (text, index) {
            var cls = index === 0 ? "pc-year" : index === 1 ? "pc-uni" : index === 2 ? "pc-sched" : "pc-extra";
            if (ex.folderId === "print-set" && (lines.join("").length + multiPrint.cover.time.length > 120 || text.length > 30)) cls += " pc-cover-small";
            return line(cls, index, text);
          }).join("") +
          (useDraftTitles ? '<div class="pc-title-actions" data-print-title-actions="' + esc(String(ex.folderId)) + '">' +
            '<button type="button" class="btn ghost sm" data-print-title-add="' + esc(String(ex.folderId)) + '"><i class="fa-solid fa-plus"></i> 行を追加</button>' +
            (lines.length > 3 ? '<button type="button" class="btn ghost sm" data-print-title-remove="' + esc(String(ex.folderId)) + '"><i class="fa-solid fa-trash"></i> 追加行を削除</button>' : '') +
            '<button type="button" class="btn primary sm" data-print-title-save="' + esc(String(ex.folderId)) + '"' + (ex.folderId === "print-set" || (useDraftTitles && (draft || sizeDraft || colorDraft)) ? '' : ' hidden') + '><i class="fa-solid fa-floppy-disk"></i> 保存</button>' +
          "</div>" : "") + (ex.kind === "exam" && opts.duration && ex.duration && ex.duration.effective_minutes != null ? '<div class="pc-duration">' + esc(printDurationText(ex.duration)) + '</div>' : "") + nameField +
          "</div>";
      } else {
        html += '<div class="' + coverClass + '">' +
          '<div class="pc-year">' + esc(ex.year) + "年度</div>" +
          '<div class="pc-uni">' + esc(ex.university_name) + "</div>" +
          '<div class="pc-sched">' + esc(displayExamSchedule(ex)) + "</div>" +
          (opts.duration && ex.kind === "exam" && ex.duration && ex.duration.effective_minutes != null
            ? '<div class="pc-duration">' + esc(printDurationText(ex.duration)) + '</div>' : "") + nameField + "</div>";
      }
    }
    var qs = printQuestions(ex);
    var items = printItems(ex);
    var sectionsOf = {};
    qs.forEach(function (q) {
      sectionsOf[printQKey(q)] = questionSections(q, opts.renumber);
    });
    // 通し番号は qs 内の位置に固定し、問題面と解答面で同じ大問が同じ番号になるようにする
    // （セクション見出しは番号を消費しない）
    var seqOf = {};
    qs.forEach(function (q, i) { seqOf[printQKey(q)] = i + 1; });
    // answerSide=false が問題面（print-part-q）、true が解答・解説面（print-part-a）。
    // 面ごとに「大問ごとの改ページ」「パート見出しを出すか」を切り替えられるよう、
    // 面を表すクラスを付けておく（改ページの指定は CSS 側で面別に効かせる）。
    function part(title, answerSide) {
      var inner = "";
      // セクション見出しは、その面に実際に中身が出る大問が来るまで保留する。
      // こうすると「この面には中身が無いセクション」（例: 解答が未登録の大問だけの
      // セクション、大問を全部チェックから外したセクション）の見出しだけが
      // ぽつんと印刷されるのを防げる。
      var pendingSection = null;
      items.forEach(function (it) {
        if (it.kind === "section") { pendingSection = it; return; }
        var q = it.q;
        var secs = sectionsOf[printQKey(q)].filter(function (s) {
          return s.text && s.text.trim() && (isAnswerSide(s.type) === answerSide) && Store.isPrintSection(s.type);
        });
        if (!secs.length) return;
        if (pendingSection) {
          inner += '<div class="print-section-head">' + esc(pendingSection.name) + "</div>";
          pendingSection = null;
        }
        var badgeScope = ex.kind === "exam" ? ' data-print-badge-scope="' + esc("university:" + (ex.university_id || ex.university_name || ex.id)) + '"' : "";
        inner += '<div class="print-q"' + badgeScope + '><div class="print-q-head">' + esc(printQHeading(q, seqOf[printQKey(q)], opts)) + "</div>";
        var hasTaggedAnswerSpace = false;
        secs.forEach(function (s) {
          var field = printField(s.type, s.text, opts, q.problem_text);
          if (field.indexOf('class="print-writing-space print-writing-space-tagged"') >= 0 ||
              field.includes('data-print-answer-grid="print" data-type="sentence"')) hasTaggedAnswerSpace = true;
          inner += field;
        });
        if (!answerSide && !hasTaggedAnswerSpace && opts.writingSpace && q.category === "英作文") {
          var lines = [5, 10, 15, 20, 25].indexOf(Number(opts.writingLines)) >= 0 ? Number(opts.writingLines) : 10;
          inner += Markup.answerLinesHtml(lines, false);
        }
        inner += "</div>";
      });
      if (!inner) return "";
      var hideHead = answerSide ? opts.hideHeadA : opts.hideHeadQ;
      return '<div class="print-part ' + (answerSide ? "print-part-a" : "print-part-q") + '">' +
        (hideHead ? "" : '<div class="print-part-head">' + esc(title) + "</div>") +
        inner + "</div>";
    }
    if (opts.side !== "answer") html += part("問題", false);
    if (opts.side !== "question") html += part(opts.headlessAnswerTitle || "解答・解説", true);
    return html;
  }

  function printOptions() {
    return {
      answerLeft: el("pr-answer-left").checked,
      pageNumbers: el("pr-page-numbers").checked,
      pageNumberStyle: Store.getPrintPageNumberStyle(),
      cover: el("pr-cover").checked,
      duration: el("pr-duration") ? el("pr-duration").checked : false,
      nameField: el("pr-name-field") ? el("pr-name-field").checked : false,
      hideLabels: el("pr-hide-labels") ? el("pr-hide-labels").checked : false,
      qBreakQ: el("pr-qbreak-q") ? el("pr-qbreak-q").checked : false,
      qBreakA: el("pr-qbreak-a") ? el("pr-qbreak-a").checked : false,
      sBreakQ: el("pr-sbreak-q") ? el("pr-sbreak-q").checked : false,
      sBreakA: el("pr-sbreak-a") ? el("pr-sbreak-a").checked : false,
      hideHeadQ: el("pr-hide-head-q") ? el("pr-hide-head-q").checked : false,
      hideHeadA: el("pr-hide-head-a") ? el("pr-hide-head-a").checked : false,
      renumber: el("pr-renumber") ? el("pr-renumber").checked : false,
      qSubtitle: el("pr-qsubtitle") ? el("pr-qsubtitle").checked : false,
      lineNumbers: (el("pr-linenum") && el("pr-linenum").checked) || (el("pr-line-refs") && el("pr-line-refs").checked),
      lineReferences: el("pr-line-refs") && el("pr-line-refs").checked,
      questionExamBreak: el("pr-question-exam-break") ? el("pr-question-exam-break").checked : false,
      answerExamBreak: el("pr-answer-exam-break") ? el("pr-answer-exam-break").checked : false,
      optimizeFootnotes: el("pr-optimize-footnotes") ? el("pr-optimize-footnotes").checked : false,
      optimizeAnswers: el("pr-optimize-answers") ? el("pr-optimize-answers").checked : false,
      compactCommentary: el("pr-compact-commentary") ? el("pr-compact-commentary").checked : false,
      optimizeChoices: el("pr-optimize-choices") ? el("pr-optimize-choices").checked : false,
      writingLines: Store.getPrintWritingLines(),
      writingSpace: el("pr-writing-space") ? el("pr-writing-space").checked : false,
      grayscale: el("pr-grayscale") ? el("pr-grayscale").checked : false
    };
  }

  // 本文幅は行番号ON/OFF共通。ラベルは幅・高さ0のベースラインアンカーから
  // 左の既存余白へ描くので、本文の幅・字下げ・折り返し・行間は変えない。
  var PRINT_BODY_WIDTH = "174mm";
  var PRINT_FS_PT = { xs: 9, sm: 10.5, md: 12, lg: 14, xl: 16 };
  var PRINT_LH = { "1": 1.3, "2": 1.6, "3": 1.9, "4": 2.3, "5": 2.8 };

  // 本文以外と、ベースラインが上げ下げされた小さいインライン要素は数えない。
  var LINENUM_SKIP = ".footnote-section, .word-count, .cite, .print-linenum, .exam-figure, .mark-number, .blank-commentary, .blank-answer, .blank-badge, .para-badge, .question-badge, .choice-inline, sup, sub, .underline-marker";

  // リード文（「以下の英文を読み、問いに答えよ。」等の指示文）は英文本体の行では
  // ないため、行番号の対象から外す。Markup.mergeLeadSections がセクション種別
  // 「リード文」を `@@**文**` の形で直後のセクション先頭へ統合するため、
  // 描画後は「先頭から連続する、中身が全て太字の段落」として現れる。
  // 途中に出てくる太字は本文の一部なので、通常の本文が1つ現れた時点で打ち切る。
  function leadBlocks(examDoc) {
    var leads = [];
    var blks = $all(".blk", examDoc);
    for (var i = 0; i < blks.length; i++) {
      var b = blks[i];
      var txt = (b.textContent || "").trim();
      if (!txt) continue;
      var strongText = "";
      $all("strong", b).forEach(function (s) { strongText += s.textContent; });
      if (strongText.trim() !== txt) break;  // 通常の本文が来たら終了
      leads.push(b);
    }
    return leads;
  }

  // 数える対象のテキストノードを文書順に集める（語注一覧・語数表示・リード文は除く）。
  // 計測用のクローンと実際のDOMは同じ innerHTML から作るので、この並びは 1:1 で対応する。
  function countableTextNodes(examDoc) {
    var leads = leadBlocks(examDoc);
    var out = [];
    var walker = document.createTreeWalker(examDoc, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentElement;
        if (!p || !p.closest) return NodeFilter.FILTER_ACCEPT;
        if (p.closest(LINENUM_SKIP)) return NodeFilter.FILTER_REJECT;
        var blk = p.closest(".blk");
        if (blk && leads.indexOf(blk) >= 0) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var node;
    while ((node = walker.nextNode())) out.push(node);
    return out;
  }

  // テキストノード内で、指定の top の行が始まる最小の文字位置を二分探索する
  function offsetAtTop(node, top, tol) {
    var len = node.nodeValue.length;
    var r = document.createRange();
    function topOf(i) {
      r.setStart(node, i);
      r.setEnd(node, Math.min(i + 1, len));
      var rc = r.getBoundingClientRect();
      return (rc.width || rc.height) ? rc.top : null;
    }
    var lo = 0, hi = len;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      var t = topOf(mid);
      if (t === null || t < top - tol) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // 各視覚行の行頭を {nodeIndex, offset} で文書順に返す。
  // Range.getClientRects() は「インライン要素そのものの矩形」と「その中のテキスト
  // ノードの矩形」を別々に返すため、範囲を .blk などの要素単位で取ると <strong> や
  // <u>、空所バッジのある行が1行なのに複数カウントされて行番号がずれる（実機で確認
  // した不具合）。必ずテキストノード単位で取り、top が近いものは同じ視覚行とみなす。
  function lineStartPositions(examDoc) {
    var lh = parseFloat(getComputedStyle(examDoc).lineHeight);
    if (!lh) lh = parseFloat(getComputedStyle(examDoc).fontSize) * 1.9 || 24;
    var tol = lh * 0.5;
    var nodes = countableTextNodes(examDoc);
    var starts = [], curTop = null;
    nodes.forEach(function (node, ni) {
      var r = document.createRange();
      r.selectNodeContents(node);
      var list = r.getClientRects();
      var tops = [];
      for (var i = 0; i < list.length; i++) {
        var rc = list[i];
        if (!rc.width && !rc.height) continue;
        if (!tops.length || rc.top - tops[tops.length - 1] > tol) tops.push(rc.top);
      }
      tops.forEach(function (t, fi) {
        if (curTop !== null && t - curTop <= tol) return;  // 前のノードから続く同じ行
        starts.push({ nodeIndex: ni, offset: fi === 0 ? 0 : offsetAtTop(node, t, tol) });
        curTop = t;
      });
    });
    return { starts: starts };
  }

  // 印刷と同じフォント・本文幅で計測する。print-docを付けることで、
  // 印刷専用のArial空所バッジも再現する（以前はここだけUI用フォントだった）。
  var lineMeasureOuter = null, lineMeasureBox = null;
  function lineStartsSimulated(examDoc) {
    if (!lineMeasureOuter) {
      lineMeasureOuter = create("div");
      lineMeasureOuter.style.cssText = "position:fixed; left:-99999px; top:0; visibility:hidden; padding:0; border:0; box-shadow:none;";
      lineMeasureBox = create("div");
      lineMeasureOuter.appendChild(lineMeasureBox);
      document.body.appendChild(lineMeasureOuter);
    }
    lineMeasureOuter.className = "print-doc print-line-measure " + printDocClasses();
    lineMeasureOuter.style.width = PRINT_BODY_WIDTH;
    lineMeasureBox.className = examDoc.className;
    lineMeasureBox.style.fontSize = (PRINT_FS_PT[Store.getPrintFontSize()] || 12) + "pt";
    lineMeasureBox.style.lineHeight = String(PRINT_LH[Store.getPrintLineHeight()] || 1.9);
    lineMeasureBox.innerHTML = examDoc.innerHTML;
    return lineStartPositions(lineMeasureBox);
  }

  // 行頭の最初の単語の末尾へ挿入する。文字の途中へ幅0のinline-blockを挿すと
  // 単語内に新しい折り返し位置ができるため、既存の単語境界を使う。
  function lineAnchorOffset(node, offset) {
    var text = node.nodeValue, at = offset;
    while (at < text.length && /\s/.test(text.charAt(at))) at++;
    while (at < text.length && !/\s/.test(text.charAt(at))) at++;
    return at;
  }

  function insertLineNumbers(examDoc, measured) {
    var nodes = countableTextNodes(examDoc), items = [];
    measured.starts.forEach(function (start, i) {
      if ((i + 1) % 5 === 0) items.push({ lineNo: i + 1, nodeIndex: start.nodeIndex, offset: start.offset });
    });
    items.reverse().forEach(function (it) {
      var node = nodes[it.nodeIndex];
      if (!node || !node.parentNode) return;
      // Keep line-number anchors outside horizontally fitted text, so the
      // label transform cannot compress or misposition the margin line number.
      var fittedMarker = node.parentElement && node.parentElement.closest(".marker-parentheses-fit");
      var parent = fittedMarker ? fittedMarker.parentNode : node.parentNode;
      var at = fittedMarker ? 0 : lineAnchorOffset(node, it.offset);
      var rest = fittedMarker ? fittedMarker.nextSibling : (at < node.nodeValue.length ? node.splitText(at) : node.nextSibling);
      var anchor = create("span", { class: "print-linenum", "aria-hidden": "true" });
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      var text = document.createElementNS("http://www.w3.org/2000/svg", "text");
      // SVGのy=0は文字のベースライン。最初の段落による縦補正は不要で、
      // バッジや段落間隔・改ページがあってもアンカーの行について移動する。
      text.setAttribute("x", "0");
      text.setAttribute("y", "0");
      text.setAttribute("text-anchor", "end");
      text.textContent = String(it.lineNo);
      svg.appendChild(text);
      anchor.appendChild(svg);
      parent.insertBefore(anchor, rest);
    });
    return $all(".print-linenum", examDoc);
  }

  function positionLineNumbers(examDoc, anchors) {
    var left = examDoc.getBoundingClientRect().left;
    var gap = (parseFloat(getComputedStyle(examDoc).fontSize) || 16) * 0.45;
    anchors.forEach(function (anchor) {
      // 親段落の字下げやtext-align:justifyに依存せず、本文の左端から同じ間隔。
      anchor.firstChild.style.fontSize = getComputedStyle(examDoc).fontSize;
      anchor.firstChild.style.left = (left - anchor.getBoundingClientRect().left - gap) + "px";
    });
  }

  // Normalize quotes/case/spacing while retaining character-to-node positions.
  function referenceTextMap(doc) {
    var nodes = countableTextNodes(doc), text = "", positions = [];
    nodes.forEach(function (node, ni) {
      if (ni && node.parentElement.closest(".blk") !== nodes[ni - 1].parentElement.closest(".blk") && text.slice(-1) !== " ") {
        text += " "; positions.push({nodeIndex: ni, offset: 0});
      }
      for (var i = 0; i < node.nodeValue.length; i++) {
        var c = node.nodeValue.charAt(i).toLowerCase().replace(/[’‘]/g, "'");
        if (/\s/.test(c)) c = " ";
        if (c === " " && text.slice(-1) === " ") continue;
        text += c; positions.push({ nodeIndex: ni, offset: i });
      }
    });
    return { text: text, positions: positions };
  }

  function referenceLines(map, phrase, starts) {
    phrase = phrase.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
    var hits = [], at = -1;
    while ((at = map.text.indexOf(phrase, at + 1)) >= 0) {
      if (/[a-z0-9]/.test(map.text.charAt(at - 1)) || /[a-z0-9]/.test(map.text.charAt(at + phrase.length))) continue;
      hits.push(at);
    }
    if (!hits.length) return null; // 複数一致する場合は本文で最初の箇所を使う。
    function lineAt(pos) {
      var n = 0;
      starts.forEach(function (start, i) {
        if (start.nodeIndex < pos.nodeIndex || (start.nodeIndex === pos.nodeIndex && start.offset <= pos.offset)) n = i + 1;
      });
      return n;
    }
    var first = lineAt(map.positions[hits[0]]), last = lineAt(map.positions[hits[0] + phrase.length - 1]);
    return first && last ? (first === last ? "line " + first : "lines " + first + "–" + last) : null;
  }

  function updatePrintLineReferences(root, forPrint) {
    $all(".print-q", root).forEach(function (q) {
      $all(".print-line-ref-warning", q).forEach(function (n) { n.remove(); });
      var refs = $all(".print-line-ref", q), bodies = $all(".linenum-target", q);
      if (!refs.length) return;
      var measured, map;
      if (bodies.length === 1) {
        var body = bodies[0];
        $all(".print-linenum", body).forEach(function (n) { n.remove(); });
        body.normalize();
        measured = forPrint ? lineStartsSimulated(body) : lineStartPositions(body);
        map = referenceTextMap(forPrint ? lineMeasureBox : body);
      }
      var unresolved = 0;
      refs.forEach(function (ref) {
        var value = map && referenceLines(map, ref.getAttribute("data-phrase"), measured.starts);
        ref.textContent = value || ref.getAttribute("data-original");
        if (!value) unresolved++;
      });
      if (unresolved) {
        var warning = create("div", {class: "print-line-ref-warning"});
        warning.textContent = "行番号参照：" + unresolved + "件は本文の引用箇所が見つかりません。元の行番号を残しています。印刷前に確認してください。";
        q.appendChild(warning);
      }
    });
  }

  function applyPrintLineNumbers(root, forPrint) {
    updatePrintLineReferences(root, forPrint);
    $all(".exam-doc.linenum-target", root).forEach(function (examDoc) {
      $all(".print-linenum", examDoc).forEach(function (n) { n.remove(); });
      examDoc.normalize();
      if (forPrint) {
        var measured = lineStartsSimulated(examDoc);
        // 印刷先はdisplay:none。位置は同じDOMの計測用クローンで決め、印刷先へコピーする。
        var probes = insertLineNumbers(lineMeasureBox, measured);
        positionLineNumbers(lineMeasureBox, probes);
        var anchors = insertLineNumbers(examDoc, measured);
        anchors.forEach(function (anchor, i) {
          anchor.firstChild.style.left = probes[i].firstChild.style.left;
          anchor.firstChild.style.fontSize = probes[i].firstChild.style.fontSize;
        });
      } else {
        positionLineNumbers(examDoc, insertLineNumbers(examDoc, lineStartPositions(examDoc)));
      }
    });
  }

  var lineNumberFrame = 0, lineNumberObserver = null;
  function schedulePreviewLineNumbers() {
    if (lineNumberFrame) cancelAnimationFrame(lineNumberFrame);
    lineNumberFrame = requestAnimationFrame(function () {
      lineNumberFrame = 0;
      var preview = el("print-preview");
      if (preview) alignPrintQuestionBadges(preview);
      if (preview && preview.querySelector(".print-choice-group")) optimizePrintChoices(preview);
      if (preview && preview.querySelector(".print-answer-group")) layoutPrintAnswerGroups(preview);
      if (preview && preview.querySelector(".linenum-target")) applyPrintLineNumbers(preview);
    });
  }

  function watchPreviewLineNumbers() {
    if (!lineNumberObserver && typeof ResizeObserver !== "undefined") {
      lineNumberObserver = new ResizeObserver(schedulePreviewLineNumbers);
      lineNumberObserver.observe(el("print-preview"));
    }
    if (document.fonts) document.fonts.ready.then(schedulePreviewLineNumbers);
  }

  // Only consecutive standalone choices belong to a group; prose and blank badges are boundaries.
  function optimizePrintChoices(root, forPrint) {
    var containers = [".print-part-q", '.exam-field[data-sectype="問題"]', '.exam-field[data-sectype="設問"]'];
    $all(containers.map(function (scope) {
      return scope + " .exam-doc, " + scope + " .question-subgroup, " + scope + " .exam-boxed-choices";
    }).join(", "), root).forEach(function (doc) {
      var node = doc.firstElementChild;
      while (node) {
        if (!node.classList.contains("answer-choice")) { node = node.nextElementSibling; continue; }
        var choices = [node], spacers = [], cursor = node.nextElementSibling;
        var labels = [node.querySelector(".answer-choice-label").textContent];
        while (cursor) {
          var gaps = [];
          while (cursor && cursor.tagName === "DIV" && !cursor.className && !cursor.textContent.trim() && cursor.style.height === "0.6em") {
            gaps.push(cursor); cursor = cursor.nextElementSibling;
          }
          if (!cursor || !cursor.classList.contains("answer-choice")) break;
          var label = cursor.querySelector(".answer-choice-label").textContent;
          if (labels.indexOf(label) >= 0) break;
          labels.push(label); spacers = spacers.concat(gaps); choices.push(cursor); cursor = cursor.nextElementSibling;
        }
        if (choices.length > 1) {
          var group = document.createElement("div"); group.className = "print-choice-group";
          doc.insertBefore(group, node);
          choices.forEach(function (choice) { group.appendChild(choice); });
          spacers.forEach(function (spacer) { spacer.remove(); });
        }
        node = cursor;
      }
    });
    layoutPrintGroups(root, forPrint, ".print-choice-group", ".answer-choice-text", false);
  }

  function alignPrintQuestionBadges(root) {
    // Legacy previews may have fixed widths. Plain bold labels use their natural width.
    $all(".question-badge", root).forEach(function (badge) { badge.style.width = ""; });
  }

  function layoutPrintAnswerGroups(root, forPrint) {
    layoutPrintGroups(root, forPrint, ".print-answer-group", ".print-answer-text", true);
  }

  function layoutPrintGroups(root, forPrint, selector, textSelector, answers) {
    var probe = document.createElement("div");
    probe.className = "print-doc";
    probe.style.cssText = "position:absolute;left:-100000px;top:0;visibility:hidden;padding:0;border:0;width:174mm;";
    document.body.appendChild(probe);
    var answerScopes = new Map();
    function setColumns(group, columns) {
      group.style.setProperty("--choice-columns", columns);
      group.dataset.columns = String(columns);
    }
    $all(selector, root).forEach(function (group) {
      var style = getComputedStyle(group);
      var printSize = root.classList.contains("viewer-optimized") ? Store.getFontSize() : Store.getPrintFontSize();
      var fontSize = forPrint ? (PRINT_FS_PT[printSize] || 12) * 4 / 3 : parseFloat(style.fontSize);
      probe.style.fontSize = fontSize + "px"; probe.style.fontFamily = style.fontFamily;
      var width = forPrint ? probe.getBoundingClientRect().width : group.getBoundingClientRect().width;
      var depth = group.closest(".question-subgroup-level-3") ? 2 : group.closest(".question-subgroup") ? 1 : 0;
      // Answer grids have a common outer column track; only their label is indented.
      // Choices keep their existing smaller width inside a nested question.
      if (forPrint && depth && !answers) width -= depth * fontSize;
      if (forPrint && group.closest(".exam-boxed-choices")) {
        // The offscreen print probe has no frame, unlike the printed box.
        width -= 1.2 * fontSize + 2;
      }
      var children = Array.prototype.slice.call(group.children), maxWidth = 0, maxLabel = 0, maxBody = 0;
      children.forEach(function (choice) {
        var copy = choice.cloneNode(true);
        copy.style.cssText = "display:inline-flex;width:max-content;max-width:none;margin:0;padding:0;";
        var body = copy.querySelector(textSelector);
        body.style.cssText = "flex:none;white-space:nowrap;";
        probe.appendChild(copy);
        maxWidth = Math.max(maxWidth, copy.getBoundingClientRect().width);
        if (answers) {
          maxLabel = Math.max(maxLabel, copy.firstElementChild.getBoundingClientRect().width + depth * fontSize);
          maxBody = Math.max(maxBody, body.getBoundingClientRect().width);
        }
        copy.remove();
      });
      var count = children.length;
      // Seven choices use three fixed columns: 1/4/7, 2/5, 3/6 align.
      var columns = count <= 4 ? count : count === 7 ? 3 : Math.ceil(count / 2);
      var choiceBox = !answers && group.closest(".exam-boxed-choices[data-choice-columns]");
      if (choiceBox) columns = Math.min(count, Number(choiceBox.dataset.choiceColumns));
      if (answers) columns = Math.min(columns, 4);
      var gap = fontSize;
      var long = maxWidth > fontSize * 22 || children.some(function (c) { return !!c.querySelector("img, table") || c.classList.contains("print-answer-long"); });
      if (answers) {
        var scope = group.closest(".exam-doc") || group.parentElement;
        if (!answerScopes.has(scope)) answerScopes.set(scope, []);
        answerScopes.get(scope).push({group:group,width:width,font:fontSize,depth:depth,label:maxLabel,body:maxBody,desired:Math.max(1,columns),long:long});
        return;
      }
      if (long) columns = 1;
      while (columns > 1 && maxWidth + fontSize * .5 > (width - gap * (columns - 1)) / columns) {
        // Four choices should never wrap as 3 + 1. Preserve the common
        // 4/2/1 arrangement; other list sizes retain their existing layout.
        columns = count === 4 && columns === 4 ? 2 : columns - 1;
      }
      setColumns(group, columns);
    });
    // All short answer runs of one major/answer field share a column count and
    // label slot, even when the labels are parent, child, mark, kana, or Roman.
    // Long free answers get their own full-width row without reducing the short
    // runs to one column. Labels retain their badge shape and hierarchy.
    answerScopes.forEach(function (entries) {
      var compact = entries.filter(function (e) { return !e.long; });
      var source = compact.length ? compact : entries;
      var labelSlot = source.reduce(function (max,e) { return Math.max(max,e.label/e.font); }, 0);
      var columns = compact.reduce(function (max,e) { return Math.max(max,e.desired); }, 1);
      while (columns > 1 && compact.some(function (e) {
        return labelSlot * e.font + e.body + 1.5 * e.font > (e.width - e.font * (columns - 1)) / columns;
      })) columns--;
      entries.forEach(function (e) {
        setColumns(e.group, e.long ? 1 : columns);
        e.group.dataset.answerAligned = "true";
        e.group.style.setProperty("--answer-label-slot", Math.ceil(100 * Math.max(labelSlot,e.label/e.font)) / 100 + "em");
        e.group.style.setProperty("--answer-indent", e.depth + "em");
      });
    });
    probe.remove();
  }

  // 印刷ドキュメントのルートに付けるクラス（文字サイズ・行間・大問／セクションごとの改ページ）。
  // プレビュー(.print-doc)と実際の印刷(#print-area.print-out)で同じ指定を使う。
  function printDocClasses(opts) {
    return "fs-" + Store.getPrintFontSize() + " lh-" + Store.getPrintLineHeight() +
      (opts && opts.questionExamBreak ? " question-exam-break" : "") +
      (opts && opts.answerExamBreak ? " answer-exam-break" : "") +
      (opts && opts.answerLeft ? " answer-left" : "") +
      (opts && opts.pageNumbers ? " print-page-numbers" : "") +
      (opts && opts.qBreakQ ? " qbreak-q" : "") +
      (opts && opts.qBreakA ? " qbreak-a" : "") +
      (opts && opts.sBreakQ ? " sbreak-q" : "") +
      (opts && opts.sBreakA ? " sbreak-a" : "") +
      (opts && opts.optimizeFootnotes ? " print-optimize-footnotes" : "") +
      (opts && opts.grayscale ? " print-grayscale" : "");
  }

  // 選択中の試験から登場するセクション種別を問題面／解答面に分けてチェックUI化。
  // チェック状態はモーダル印刷と共通の Store.isPrintSection を用いる。
  function renderPrintSectionControls() {
    var box = el("pr-sections");
    renderPrintQuestionSummary();
    if (!state.printExam) { box.innerHTML = '<p class="hint">ツリーから印刷対象を選択してください。</p>'; return; }
    var problem = [], answer = [];
    (state.printExam.questions || []).forEach(function (q) {
      questionSections(q).forEach(function (s) {
        if (!s.text || !s.text.trim()) return;
        var arr = isAnswerSide(s.type) ? answer : problem;
        if (arr.indexOf(s.type) < 0) arr.push(s.type);
      });
    });
    function group(title, types) {
      if (!types.length) return "";
      var h = '<div class="pr-secgroup"><div class="pr-secgroup-head">' + esc(title) + "</div>" +
        '<div class="pr-secgroup-opts">';
      types.forEach(function (t) {
        var ck = Store.isPrintSection(t) ? " checked" : "";
        h += '<label class="check-inline"><input type="checkbox" data-prsec="' + esc(t) + '"' + ck + "> <span>" + esc(t) + "</span></label>";
      });
      return h + "</div></div>";
    }
    // 大学複数モードは年度・方式を含む試験単位、それ以外は大問単位で選択。
    function qgroup() {
      var ex = state.printExam;
      if (multiPrint.enabled && ex.kind === "printSet") {
        return '<div class="pr-secgroup"><div class="pr-secgroup-head">印刷する大学</div><div class="pr-secgroup-opts">' +
          ex.exams.map(function (exam) {
            var selected = exam.questions.every(isPrintQ);
            return '<label class="check-inline"><input type="checkbox" data-prexam="' + esc(exam.id) + '"' + (selected ? ' checked' : '') +
              '> <span>' + esc(printExamLabel(exam)) + '</span></label>';
          }).join("") + '</div></div>';
      }
      var qs = (ex.questions || []).slice();
      if (ex.kind !== "favFolder" && ex.kind !== "printSet") {
        qs.sort(function (a, b) {
          return (Number(a.question_number) || 0) - (Number(b.question_number) || 0);
        });
      }
      if (!qs.length) return "";
      var h = '<div class="pr-secgroup"><div class="pr-secgroup-head">印刷する大問</div>' +
        '<div class="pr-secgroup-opts">';
      qs.forEach(function (q) {
        var ck = isPrintQ(q) ? " checked" : "";
        // お気に入りフォルダの印刷ではどの試験の大問か分かるよう試験情報も添える
        var c = q._ctx || {};
        var label = ((ex.kind === "favFolder" || ex.kind === "printSet") && c.university_name)
          ? printExamLabel(c) + " 大問" + qLabel(q)
          : "大問" + qLabel(q);
        h += '<label class="check-inline"><input type="checkbox" data-prq="' + esc(printQKey(q)) + '"' + ck +
          "> <span>" + esc(label) + "</span></label>";
      });
      return h + "</div></div>";
    }
    var html = qgroup() + group("問題面に印刷するセクション", problem) + group("解答面に印刷するセクション", answer);
    box.innerHTML = html ? '<div class="card pr-seccard">' + html + "</div>" : "";
    $all("[data-prexam]", box).forEach(function (cb) {
      var exam = state.printExam.exams.find(function (ex) { return String(ex.id) === cb.dataset.prexam; });
      // 旧セットの大問単位の選択も保持し、一部のみ選択なら混在状態を示す。
      cb.indeterminate = exam.questions.some(isPrintQ) && !exam.questions.every(isPrintQ);
      cb.addEventListener("change", function () {
        exam.questions.forEach(function (q) { state.printQSel[printQKey(q)] = cb.checked; });
        cb.indeterminate = false;
        multiPrint.questionSelection = Object.assign({}, state.printQSel);
        renderPrintPreview();
      });
    });
    $all("[data-prq]", box).forEach(function (cb) {
      cb.addEventListener("change", function () {
        state.printQSel[cb.getAttribute("data-prq")] = cb.checked;
        if (multiPrint.enabled) multiPrint.questionSelection = Object.assign({}, state.printQSel);
        renderPrintPreview();
      });
    });
    $all("[data-prsec]", box).forEach(function (cb) {
      cb.addEventListener("change", function () {
        Store.setPrintSection(cb.getAttribute("data-prsec"), cb.checked);
        renderPrintPreview();
      });
    });
  }

  // 印刷タブを開いたとき：ツリー（大学→年度→方式）とプレビューを用意
  function openPrintTab() {
    // Refresh source lists while keeping loaded single exams and unsaved set drafts.
    var account = multiPrint.accountEpoch, wasMulti = multiPrint.enabled;
    var favoriteSelection = !wasMulti && state.printSel.kind === "favFolder";
    if (favoriteSelection) {
      // Invalidate both the old preview and any pending body load before the GET.
      var previousSelection = state.printSel;
      state.printSel = Object.assign({}, state.printSel);
      if (favoritePrintProfile && favoritePrintProfile.selection === previousSelection && !favoritePrintProfile.loading) favoritePrintProfile.selection = state.printSel;
      else favoritePrintProfile = null;
      state.printExam = null;
      printRenderRevision++;
      renderPrintDurationSettings();
      renderPrintSectionControls();
      el("print-preview").innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> お気に入りを更新中…</div></div>';
    }
    var selection = state.printSel;
    // Independent endpoints: a favorites outage must not block saved-set updates.
    if (window.Auth && Auth.getCurrentUser()) refreshPrintSets();
    // A tree selection during this refresh must also fetch, not reuse old rows.
    state.favSet = null;
    ensureFavoritesLoaded(true, true).then(function () {
      if (account !== multiPrint.accountEpoch || state.printSel !== selection || multiPrint.enabled !== wasMulti) return;
      loadPrintTree(true); renderPrintSetFavorites();
      if (favoriteSelection) {
        if (!favoritePrintProfile || favoritePrintProfile.selection !== selection) openFavoritePrintProfile(selection);
        else loadPrintFavFolder(Number(selection.folderId), true);
      } else if (!state.printExam && !multiPrint.loading && !multiPrint.busy) {
        loadPrintPreview();
      }
    }).catch(function (e) {
      if (account !== multiPrint.accountEpoch || state.printSel !== selection || multiPrint.enabled !== wasMulti) return;
      UI.toast(e.message || "お気に入りの更新に失敗しました", "err");
      if (favoriteSelection) renderPrintFavoriteRefreshError(e);
      // Favorite service failures must not prevent ordinary exam printing.
      loadPrintTree(true);
      if (!state.printExam && !favoriteSelection && !multiPrint.loading && !multiPrint.busy) loadPrintPreview();
    });
  }

  function renderPrintFavoriteRefreshError(e) {
    el("print-preview").innerHTML = '<div class="card"><p class="hint" role="status">' + esc(e.message || "お気に入りの更新に失敗しました") + '</p><button type="button" class="btn ghost" id="pr-favorites-retry">再読み込み</button></div>';
    el("pr-favorites-retry").addEventListener("click", openPrintTab);
  }

  /* --- 印刷タブ: お気に入りフォルダを一括印刷する --- */

  // フォルダ配下を、ユーザーが並べた表示順のまま再帰的に平坦化する
  // （サブフォルダの中身もそのフォルダの位置に展開して含める）。
  // セクション見出しも順序を保ったまま含めるので、そのまま印刷の並びとして使える。
  function favEntriesInFolder(folderId) {
    var out = [];
    (function walk(pid) {
      favChildrenOf(pid).forEach(function (it) {
        if (it.kind === "favorite" || it.kind === "section") out.push(it);
        else walk(Number(it.folder.id));
      });
    })(folderId);
    return out;
  }

  // フォルダ配下のお気に入り（大問）だけを表示順で集める
  function favoritesInFolder(folderId) {
    return favEntriesInFolder(folderId)
      .filter(function (e) { return e.kind === "favorite"; })
      .map(function (e) { return e.favorite; });
  }

  // フォルダ表紙の先頭3行（上・中央・下）を、既存の利用箇所向けに返す。
  function favFolderTitleParts(folderId) {
    var lines = favFolderTitleLines(folderId);
    return {
      top: lines[0] || "",
      mid: lines[1] || "",
      bottom: lines[2] || ""
    };
  }
  // 表紙タイトルの可変行。未保存時だけ従来と同じ「空・フォルダ名・空」の3行を既定にする。
  function favFolderTitleLines(folderId, defaults) {
    if (folderId === "print-set") return multiPrint.cover.lines.slice();
    if (String(folderId).indexOf("exam-") === 0) {
      var saved = Store.getPrintFolderTitles()[String(folderId)];
      if (saved && Array.isArray(saved.lines)) return saved.lines.slice();
      var ex = defaults || (state.printExam && state.printExam.kind === "exam" && "exam-" + state.printExam.id === folderId ? state.printExam : multiPrint.catalog[Number(String(folderId).slice(5))]);
      return ex ? [String(ex.year) + "年度", ex.university_name, displayExamSchedule(ex)] : ["", "", ""];
    }
    var f = (state.favFolders || []).filter(function (x) { return Number(x.id) === Number(folderId); })[0];
    var savedMap = Store.getPrintFolderTitles();
    var hasSaved = Object.prototype.hasOwnProperty.call(savedMap, String(folderId));
    var lines = Store.getPrintFolderTitleLines(folderId);
    if (!hasSaved) lines = ["", f ? f.name : "お気に入り", ""];
    while (lines.length < 3) lines.push("");
    return lines;
  }
  function favFolderTitleSizes(folderId) { return folderId === "print-set" ? (multiPrint.cover.sizes || []).slice() : Store.getPrintFolderTitleSizes(folderId); }
  function favFolderTitleColors(folderId) { return folderId === "print-set" ? (multiPrint.cover.colors || []).slice() : Store.getPrintFolderTitleColors(folderId); }
  // 表紙中央の行（一覧・プレビューのタイトル表示用）
  function favFolderTitle(folderId) {
    return favFolderTitleParts(folderId).mid;
  }

  // 印刷ツリー冒頭の「お気に入り」ノード。フォルダは階層をインデントで示しつつ
  // すべて選択可能にする（選択と開閉が競合しないよう、フォルダ側は常に展開表示）。
  function printFavTreeHtml() {
    var loggedIn = !!(window.Auth && Auth.getCurrentUser());
    var inner;
    if (!loggedIn) {
      inner = '<div class="tree-msg">Googleログインするとお気に入りフォルダを一括印刷できます。</div>';
    } else if (!(state.favFolders || []).length) {
      inner = '<div class="tree-msg">お気に入りフォルダがありません。お気に入りタブで作成してください。</div>';
    } else {
      inner = (function build(parentId, depth) {
        var h = "";
        favChildrenOf(parentId).forEach(function (it) {
          if (it.kind !== "folder") return;
          var f = it.folder;
          var count = favoritesInFolder(Number(f.id)).length;
          var picked = state.printSel.kind === "favFolder" && Number(state.printSel.folderId) === Number(f.id);
          h += '<button type="button" class="tree-row tree-row-favfolder tree-row-pick' + (picked ? " selected" : "") + '"' +
            ' data-favfolder="' + esc(String(f.id)) + '" style="padding-left:' + (14 + depth * 16) + 'px">' +
            '<i class="fa-solid fa-folder tree-ic"></i><span class="tree-label">' + esc(f.name) + "</span>" +
            '<span class="tree-count">' + count + "問</span></button>";
          h += build(Number(f.id), depth + 1);
        });
        return h;
      })(null, 0);
    }
    return '<div class="tree-node">' + treeRow("fav", "fa-star", "お気に入り") +
      '<div class="tree-children" hidden>' + inner + "</div></div>";
  }

  var favoritePrintProfile = null;
  function renderFavoritePrintProfile() {
    var button = el("pr-favorite-settings-save");
    if (!button) return;
    var active = !multiPrint.enabled && state.printSel.kind === "favFolder";
    button.hidden = !active;
    button.style.display = active ? "" : "none";
    button.disabled = !favoritePrintProfile || favoritePrintProfile.selection !== state.printSel || favoritePrintProfile.loading || favoritePrintProfile.busy || !!favoritePrintProfile.error || !state.printExam;
    el("pr-favorite-settings-status").textContent = active && favoritePrintProfile && favoritePrintProfile.selection === state.printSel ? favoritePrintProfile.message || "" : "";
  }
  async function openFavoritePrintProfile(selection) {
    var profile = {selection:selection, account:multiPrint.accountEpoch, revision:0, loading:true, message:"印刷設定を読み込み中…"};
    favoritePrintProfile = profile;
    var initialSettings = JSON.stringify(PrintSettings.capture(document, Store));
    state.printExam = null;
    renderFavoritePrintProfile();
    try {
      var result = await Api.favoritePrintProfile(selection.folderId);
      if (favoritePrintProfile !== profile || profile.account !== multiPrint.accountEpoch || state.printSel !== selection || multiPrint.enabled) return;
      if (result.settings && !PrintSettings.valid(result.settings)) throw new Error("保存済み印刷設定を読み込めません。");
      if (initialSettings !== JSON.stringify(PrintSettings.capture(document, Store))) throw new Error("読込中に印刷設定が変更されました。変更を保持しています。");
      profile.pendingSettings = result.settings;
      profile.settingsSnapshot = initialSettings;
      profile.revision = result.revision;
      profile.message = result.settings ? "印刷対象の読込後に設定を復元します" : "未保存：現在の印刷設定を使用";
    } catch (e) {
      profile.error = true; profile.message = e.message + " フォルダを選び直して再試行してください。";
    } finally {
      profile.loading = false;
      if (favoritePrintProfile === profile && profile.account === multiPrint.accountEpoch && state.printSel === selection && !multiPrint.enabled) {
        renderFavoritePrintProfile(); await loadPrintPreview();
      }
    }
  }
  async function saveFavoritePrintProfile() {
    var profile = favoritePrintProfile;
    if (!profile || profile.loading || profile.busy || profile.error || profile.selection !== state.printSel || multiPrint.enabled || profile.account !== multiPrint.accountEpoch) return;
    var settings = PrintSettings.capture(document, Store);
    profile.busy = true; profile.message = "保存中…"; renderFavoritePrintProfile();
    try {
      var result = await Api.favoritePrintProfile(profile.selection.folderId, {settings:settings,revision:profile.revision});
      var checked = await Api.favoritePrintProfile(profile.selection.folderId);
      if (checked.revision !== result.revision || JSON.stringify(checked.settings) !== JSON.stringify(settings)) throw new Error("保存後に設定が変更されました。フォルダを開き直してください。");
      profile.revision = checked.revision; profile.message = "印刷設定を保存しました";
    } catch(e) { profile.error = true; profile.message = e.message; }
    finally { profile.busy = false; renderFavoritePrintProfile(); }
  }

  // 選択したお気に入りフォルダの大問を集めてプレビュー用データを作る
  function loadPrintFavFolder(folderId, preserveSelection) {
    var selection = state.printSel;
    state.printExam = null;
    renderPrintDurationSettings();
    var box = el("print-preview");
    box.innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> 読み込み中…</div></div>';
    return ensureFavoritesLoaded(false, true).then(function () {
      if (multiPrint.enabled || state.printSel !== selection) return;
      var entries = favEntriesInFolder(folderId);
      var favs = entries.filter(function (e) { return e.kind === "favorite"; }).map(function (e) { return e.favorite; });
      if (!favs.length) {
        state.printExam = null;
        renderPrintSectionControls();
        box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-star ic"></i>このフォルダにお気に入りの大問がありません。</div></div>';
        return;
      }
      var examIds = [];
      favs.forEach(function (f) { if (examIds.indexOf(f.exam_id) < 0) examIds.push(f.exam_id); });
      return Promise.all(examIds.map(function (id) {
        return Api.getExam(id).catch(function () { return null; });
      })).then(function (results) {
        if (multiPrint.enabled || state.printSel !== selection) return;
        var byExam = {};
        results.forEach(function (r) { if (r && r.exam) byExam[r.exam.id] = r.exam; });
        // お気に入りの並び順のまま、対応する大問データを引き当てる（試験情報を _ctx に添える）。
        // items はセクション見出しを含めた印刷順の要素列（questions は大問だけの一覧）。
        var questions = [], items = [];
        entries.forEach(function (e) {
          if (e.kind === "section") {
            items.push({ kind: "section", id: e.section.id, name: e.section.name });
            return;
          }
          var f = e.favorite;
          var exam = byExam[f.exam_id];
          if (!exam) return;
          var q = (exam.questions || []).filter(function (x) {
            return Number(x.question_number) === Number(f.question_number);
          })[0];
          if (!q) return;
          var copy = {};
          Object.keys(q).forEach(function (k) { copy[k] = q[k]; });
          copy.exam_id = exam.id;
          copy._ctx = { year: exam.year, university_name: exam.university_name, schedule: exam.schedule };
          questions.push(copy);
          items.push({ kind: "question", q: copy });
        });
        if (!questions.length) {
          state.printExam = null;
          renderPrintSectionControls();
          box.innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>お気に入りの大問データが取得できませんでした。</div></div>';
          return;
        }
        state.printExam = {
          kind: "favFolder", folderId: folderId,
          title: favFolderTitle(folderId), titleParts: favFolderTitleParts(folderId),
          questions: questions, items: items
        };
        var previous = preserveSelection ? state.printQSel : {};
        state.printQSel = {};
        questions.forEach(function (q) {
          var key = printQKey(q);
          state.printQSel[key] = previous[key] !== false;
        });
        var profile = favoritePrintProfile;
        if (profile && profile.selection === selection && profile.account === multiPrint.accountEpoch && profile.pendingSettings) {
          if (profile.settingsSnapshot === JSON.stringify(PrintSettings.capture(document, Store))) {
            PrintSettings.apply(profile.pendingSettings, document, Store);
            profile.message = "保存した印刷設定を復元しました";
          } else {
            profile.error = true; profile.message = "読込中に設定が変更されました。現在の変更を保持しています。フォルダを選び直してください。";
          }
          profile.pendingSettings = null;
        }
        renderPrintSectionControls();
        renderPrintPreview();
      });
    }).catch(function (e) {
      if (multiPrint.enabled || state.printSel !== selection) return;
      renderPrintFavoriteRefreshError(e);
    });
  }

  // 印刷タブのツリー（大学→年度→方式まで。方式クリックで全大問プレビュー）
  function loadPrintTree(force) {
    var box = el("pr-tree");
    if (!box) return;
    if (!Store.getWorkerUrl()) { box.innerHTML = ""; return; }
    if (state.printTreeLoaded && !force) return;
    box.innerHTML = '<div class="tree-msg"><span class="spinner"></span> 読み込み中…</div>';
    Api.getExams({}).then(function (data) {
      var exams = data.exams || [];
      exams.forEach(function (e) { multiPrint.catalog[e.id] = e; });
      if (!exams.length) { box.innerHTML = '<div class="tree-msg">登録された入試問題がありません。</div>'; return; }
      var unis = {};
      exams.forEach(function (e) {
        var u = e.university_name || "（大学名なし）", y = String(e.year), s = e.schedule || "（方式なし）";
        if (e.university_reading) state.uniReading[u] = e.university_reading;
        if (!unis[u]) unis[u] = {};
        if (!unis[u][y]) unis[u][y] = {};
        unis[u][y][s] = e;
      });
      var html = '<div class="tree">' + '<div class="print-single-only">' + printFavTreeHtml() + '</div><div class="print-multi-only tree-node" style="flex-direction:column">' + treeRow("fav", "fa-star", "お気に入り") + '<div class="tree-children" id="pr-set-favorites" hidden></div></div>';
      Object.keys(unis).sort(uniCmp).forEach(function (u) {
        html += '<div class="tree-node">' + treeRow("uni", "fa-building-columns", esc(u)) + '<div class="tree-children" hidden>';
        Object.keys(unis[u]).sort(function (a, b) { return Number(b) - Number(a); }).forEach(function (y) {
          var yearIds = Object.keys(unis[u][y]).sort(schedCompare).map(function (s) { return unis[u][y][s].id; });
          html += '<div class="tree-node"><div class="print-year-row"><input type="checkbox" class="print-multi-only print-year-check" data-multi-year="' + esc(JSON.stringify(yearIds)) + '" aria-label="' + esc(y) + '年度を全選択 / 解除">' + treeRow("year", "fa-calendar-days", esc(y) + "年度") + '</div><div class="tree-children" hidden>';
          Object.keys(unis[u][y]).sort(schedCompare).forEach(function (s) {
            var picked = (state.printSel.uni === u && state.printSel.year === y && state.printSel.sched === s);
            html += '<button type="button" class="tree-row tree-row-sched tree-row-pick print-single-only' + (picked ? " selected" : "") + '"' +
              ' data-uni="' + esc(u) + '" data-year="' + esc(y) + '" data-sched="' + esc(s) + '">' +
              '<i class="fa-solid fa-layer-group tree-ic"></i><span class="tree-label">' + esc(displaySchedule(u, y, s)) + "</span></button>";
            html += '<label class="tree-row print-multi-only print-exam-check"><input type="checkbox" data-multi-exam="' + unis[u][y][s].id + '"> <i class="fa-solid fa-layer-group tree-ic"></i><span class="tree-label">' + esc(displaySchedule(u, y, s)) + '</span></label>';
          });
          html += "</div></div>";
        });
        html += "</div></div>";
      });
      html += "</div>";
      box.innerHTML = html;
      state.printTreeLoaded = true;
      wirePrintTree();
      wireMultiTree();
      renderPrintSetFavorites();
    }).catch(function (e) {
      box.innerHTML = '<div class="tree-msg">' + esc(e.message) + "</div>";
    });
  }

  function wirePrintTree() {
    var box = el("pr-tree");
    $all(".tree-row", box).forEach(function (row) {
      row.addEventListener("click", function () {
        if (row.classList.contains("tree-row-pick")) {
          $all(".tree-row-pick", box).forEach(function (x) { x.classList.remove("selected"); });
          row.classList.add("selected");
          var previousSelection = state.printSel;
          var favId = row.getAttribute("data-favfolder");
          if (favId != null) {
            state.printSel = { kind: "favFolder", folderId: Number(favId), uni: "", year: "", sched: "" };
          } else {
            state.printSel = {
              kind: "exam", folderId: null,
              uni: row.getAttribute("data-uni"), year: row.getAttribute("data-year"), sched: row.getAttribute("data-sched")
            };
          }
          if (["kind", "folderId", "uni", "year", "sched"].some(function (key) { return previousSelection[key] !== state.printSel[key]; })) state.printQSel = {};
          if (favId != null) openFavoritePrintProfile(state.printSel);
          else { favoritePrintProfile = null; renderFavoritePrintProfile(); loadPrintPreview(); }
          return;
        }
        var children = (row.closest(".print-year-row") || row).nextElementSibling;
        if (!children || !children.classList.contains("tree-children")) return;
        var willOpen = children.hidden;
        children.hidden = !willOpen;
        row.classList.toggle("open", willOpen);
      });
    });
  }

  // A print set is a draft of stable exam IDs, independent of favorite questions.
  var multiPrint = {enabled: false, ids: [], cover: {lines: ["", "印刷セット", ""], time: ""}, name: "", id: null, revision: null, archived: false, questionSelection: {}, catalog: {}, list: [], epoch: 0, accountEpoch: 0, listEpoch: 0, loading: false, busy: false, error: ""};
  var printRenderRevision = 0, printPreparing = false;

  // Save only choices and drafts; question bodies and durations are fetched anew.
  var printDraftReady = false;
  function printDraftKey() {
    return "exam_print_draft_v1:" + encodeURIComponent(Store.getWorkerUrl() || "") + ":" + (multiPrint.uid || "anonymous");
  }
  function savePrintDraft() {
    if (!printDraftReady) return;
    try {
      localStorage.setItem(printDraftKey(), JSON.stringify({version: 1,
        selection: state.printSel, questions: state.printQSel, coverEnabled: el("pr-cover").checked,
        titles: state.printTitleDrafts || {}, sizes: state.printTitleSizeDrafts || {}, colors: state.printTitleColorDrafts || {},
        multi: {enabled: multiPrint.enabled, ids: multiPrint.ids, cover: multiPrint.cover, name: multiPrint.name,
          id: multiPrint.id, revision: multiPrint.revision, archived: multiPrint.archived,
          questionSelection: multiPrint.questionSelection, baseline: multiPrint.baseline || null}
      }));
    } catch (e) { /* Storage may be disabled or full; printing remains available. */ }
  }
  function restorePrintDraft() {
    printDraftReady = true;
    try {
      var draft = JSON.parse(localStorage.getItem(printDraftKey()));
      if (!draft || draft.version !== 1 || !draft.selection || !draft.multi) return;
      var sel = draft.selection, m = draft.multi;
      if (["exam", "favFolder"].indexOf(sel.kind) < 0 || !Array.isArray(m.ids) || !m.cover || !Array.isArray(m.cover.lines)) return;
      state.printSel = {kind: sel.kind, uni: String(sel.uni || ""), year: String(sel.year || ""), sched: String(sel.sched || ""), folderId: Number(sel.folderId) || null};
      function choices(value) {
        var out = {};
        if (value && typeof value === "object" && !Array.isArray(value)) Object.keys(value).forEach(function (key) {
          if (/^\d+(?::\d+)?$/.test(key) && typeof value[key] === "boolean") out[key] = value[key];
        });
        return out;
      }
      state.printQSel = choices(draft.questions);
      if (typeof draft.coverEnabled === "boolean") el("pr-cover").checked = draft.coverEnabled;
      if (el("pr-name-field")) el("pr-name-field").disabled = !el("pr-cover").checked;
      ["titles", "sizes", "colors"].forEach(function (key, i) {
        var value = draft[key], out = {};
        if (value && typeof value === "object") Object.keys(value).forEach(function (id) {
          if (/^(?:exam-)?\d+$/.test(id) && Array.isArray(value[id])) out[id] = value[id].slice(0, 20);
        });
        state[["printTitleDrafts", "printTitleSizeDrafts", "printTitleColorDrafts"][i]] = out;
      });
      multiPrint.enabled = m.enabled === true;
      multiPrint.ids = m.ids.filter(function (id, i, ids) { return Number.isSafeInteger(id) && id > 0 && ids.indexOf(id) === i; }).slice(0, 100);
      multiPrint.cover = {lines: m.cover.lines.slice(0, 20).map(function (line) { return String(line).slice(0, 120); }), time: String(m.cover.time || "").slice(0, 120)};
      ["sizes", "colors"].forEach(function (key) { if (Array.isArray(m.cover[key])) multiPrint.cover[key] = m.cover[key].slice(0, 20); });
      multiPrint.name = String(m.name || "");
      multiPrint.id = typeof m.id === "string" ? m.id : null;
      multiPrint.revision = Number.isSafeInteger(m.revision) && m.revision > 0 ? m.revision : null;
      multiPrint.archived = m.archived === true;
      multiPrint.questionSelection = choices(m.questionSelection);
      multiPrint.baseline = typeof m.baseline === "string" ? m.baseline : null;
      if (multiPrint.enabled) state.printQSel = Object.assign({}, multiPrint.questionSelection);
      el("pr-multi").checked = multiPrint.enabled;
    } catch (e) { /* Ignore damaged or incompatible drafts. */ }
  }

  function multiPayload() {
    var questions = {};
    Object.keys(multiPrint.questionSelection || {}).forEach(function (key) { if (multiPrint.ids.indexOf(Number(key.split(":")[0])) >= 0) questions[key] = multiPrint.questionSelection[key]; });
    return {print_settings: PrintSettings.capture(document, Store), name: multiPrint.name, exam_ids: multiPrint.ids.slice(), question_selection: questions, cover: Object.assign({}, multiPrint.cover, {lines: multiPrint.cover.lines.slice(), time: multiPrint.cover.time}), archived: multiPrint.archived};
  }
  function multiChanged() {
    printRenderRevision++;
    multiPrint.error = "";
    if (state.printExam && state.printExam.kind === "printSet") state.printExam.cover = multiPayload().cover;
    renderMultiControls();
    renderPrintPreview();
  }
  var setOrderBusy = false;
  function isSetFavorites() { return !!(el("favorites-sets-toggle") && el("favorites-sets-toggle").checked); }
  function renderSetFavorites() {
    el("favorites-area").hidden = false;
    ["btn-favorites-new-folder", "btn-favorites-new-section"].forEach(function (id) { el(id).hidden = false; });
    el("btn-favorites-new-section").title = isSetFavorites() ? "セクションを挿入" : "セクションを挿入（印刷時の見出しになります）";
    if (!isSetFavorites()) return;
    el("favorites-area").innerHTML = '<div class="fav-tree">' + renderFavContainer(null, 0, true) + '</div>';
  }
  function renderPrintSetFavorites() {
    var node = el("pr-set-favorites"); if (!node) return;
    function container(pid, seen) {
      if (seen.has(pid)) return '';
      var next = new Set(seen); next.add(pid);
      return favChildrenOf(pid, true).map(function(it) {
        if (it.kind === "printSet") return '<button type="button" class="tree-row tree-row-pick" data-open-set="' + esc(it.printSet.id) + '"><i class="fa-solid fa-print tree-ic"></i><span class="tree-label">' + esc(it.printSet.name) + '</span></button>';
        if (it.kind === "section") return '<div class="tree-row"><i class="fa-solid fa-bookmark tree-ic"></i><span class="tree-label">' + esc(it.section.name) + '</span></div>';
        return '<div class="tree-node"><button type="button" class="tree-row" data-set-folder="' + it.folder.id + '"><i class="fa-solid fa-folder tree-ic"></i><span class="tree-label">' + esc(it.folder.name) + '</span></button><div class="tree-children"' + (state.favCollapsed[it.folder.id] ? ' hidden' : '') + '>' + container(Number(it.folder.id), next) + '</div></div>';
      }).join('');
    }
    node.innerHTML = container(null, new Set()) || '<div class="tree-msg">保存済み印刷セットがありません。</div>';
    $all('[data-set-folder]', node).forEach(function(b) { b.onclick = function() { b.nextElementSibling.hidden = !b.nextElementSibling.hidden; }; });
    $all('[data-open-set]', node).forEach(function(b) { b.disabled = multiPrint.busy; b.onclick = function() { openPrintSet(b.dataset.openSet); }; });
  }
  function wireMultiPrint() {
    el("favorites-sets-toggle").addEventListener("change", function() { renderSetFavorites(); loadFavorites(); });
    el("pr-multi").addEventListener("change", function () {
      if (multiPrint.busy) { this.checked = multiPrint.enabled; return; }
      multiPrint.enabled = this.checked;
      if (!multiPrint.enabled) closePrintSetModal();
      state.printQSel = multiPrint.enabled ? Object.assign({}, multiPrint.questionSelection) : {};
      multiPrint.epoch++;
      state.printSel = Object.assign({}, state.printSel);
      state.printExam = null;
      renderMultiControls();
      loadPrintPreview();
      if (multiPrint.enabled) refreshPrintSets();
    });
    el("pr-set-list").addEventListener("change", renderPrintSetLoadButton);
    el("pr-multi-clear").addEventListener("click", function () { multiPrint.ids = []; loadMultiPrint(); });
    el("pr-set-new").addEventListener("click", function () {
      multiPrint.id = null; multiPrint.revision = null; multiPrint.archived = false; multiChanged();
    });
    el("pr-set-reset").addEventListener("click", function () {
      if (multiPrint.busy) return;
      multiPrint.ids = []; multiPrint.name = "";
      multiPrint.cover = {lines: ["", "印刷セット", ""], time: ""};
      multiPrint.id = null; multiPrint.revision = null; multiPrint.archived = false; multiPrint.baseline = null;
      multiPrint.questionSelection = {}; state.printQSel = {};
      el("pr-set-list").value = "";
      loadMultiPrint();
    });
    el("pr-set-save").addEventListener("click", function () { savePrintSet(); });
    el("pr-set-refresh").addEventListener("click", refreshPrintSets);
    el("pr-set-open").addEventListener("click", function () { openPrintSet(el("pr-set-list").value); });
    el("pr-set-archive").addEventListener("click", function () { savePrintSet(!multiPrint.archived); });
    el("pr-set-name").addEventListener("input", function () { multiPrint.name = this.value; multiChanged(); });
  }
  // All three print dialogs share a lifecycle; their controls remain in the DOM.
  var printModalSession = null, printModalNavigating = false, printModalReturnScroll = null, printModalDefaultRestoration = null;
  var printModalPage = Math.random().toString(36).slice(2);
  function printModalMarker(id) {
    return Object.assign({}, history.state, {examPrintModal: {page: printModalPage, id: id, account: multiPrint.accountEpoch, scroll: printModalSession.scroll, restoration: printModalSession.restoration}});
  }
  function updatePrintModalViewport() {
    if (!printModalSession) return;
    var viewport = window.visualViewport, modal = el(printModalSession.id);
    modal.style.setProperty("--print-viewport-height", (viewport ? viewport.height : window.innerHeight) + "px");
    modal.style.setProperty("--print-viewport-top", (viewport ? viewport.offsetTop : 0) + "px");
  }
  function openPrintModal(id, fromHistory) {
    if (printModalSession || printModalNavigating || multiPrint.busy) return;
    if (id === "pr-set-modal" && !multiPrint.enabled) return;
    var overlay = el(id), trigger = el(id === "pr-set-modal" ? "pr-set-manage" : id === "pr-settings-modal" ? "pr-settings-open" : "pr-questions-open");
    if (printModalDefaultRestoration === null) printModalDefaultRestoration = history.scrollRestoration;
    var marker = fromHistory && history.state && history.state.examPrintModal;
    var restoration = marker ? marker.restoration : printModalReturnScroll ? printModalReturnScroll.restoration : history.scrollRestoration;
    printModalReturnScroll = null;
    printModalSession = {id: id, trigger: trigger, scroll: marker ? marker.scroll : window.scrollY, restoration: restoration, top: document.body.style.top, overflow: document.body.style.overflow, inert: []};
    $all("body > *").forEach(function (node) { if (node === overlay) return; printModalSession.inert.push({node: node, value: node.inert}); node.inert = true; });
    history.scrollRestoration = "manual";
    UI.openModal(overlay);
    document.body.style.top = -printModalSession.scroll + "px";
    document.body.classList.add("print-modal-open");
    updatePrintModalViewport();
    if (!fromHistory) history.pushState(printModalMarker(id), "");
    overlay.querySelector('[role="dialog"]').focus({preventScroll: true});
    if (id === "pr-set-modal") { renderMultiControls(); refreshPrintSets(); }
  }
  function dismissPrintModal() {
    var session = printModalSession;
    if (!session) return;
    printModalSession = null;
    printModalReturnScroll = {scroll: session.scroll, restoration: session.restoration};
    UI.closeModal(el(session.id));
    document.body.classList.remove("print-modal-open");
    document.body.style.top = session.top;
    document.body.style.overflow = session.overflow;
    session.inert.forEach(function (item) { item.node.inert = item.value; });
    window.scrollTo(0, session.scroll);
    if (session.id === "pr-set-modal") multiPrint.listEpoch++;
    if (session.trigger && !session.trigger.hidden) session.trigger.focus({preventScroll: true});
  }
  function restorePrintModalScroll() {
    var restore = printModalReturnScroll;
    if (!restore) return;
    printModalNavigating = true;
    // Keep restoration manual through popstate; the browser otherwise replaces
    // the restored position with the zero scroll of the fixed modal body.
    setTimeout(function () {
      if (printModalSession || printModalReturnScroll !== restore) return;
      printModalReturnScroll = null;
      window.scrollTo(0, restore.scroll);
      history.scrollRestoration = restore.restoration;
      printModalNavigating = false;
    }, 0);
  }
  function closePrintModal() {
    if (!printModalSession || multiPrint.busy) return;
    var id = printModalSession.id, marker = history.state && history.state.examPrintModal;
    dismissPrintModal();
    if (marker && marker.page === printModalPage && marker.id === id) {
      printModalNavigating = true; history.back();
    } else restorePrintModalScroll();
  }
  function wirePrintModals() {
    [["pr-settings-open", "pr-settings-modal"], ["pr-questions-open", "pr-questions-modal"], ["pr-set-manage", "pr-set-modal"]].forEach(function (pair) {
      el(pair[0]).addEventListener("click", function () { openPrintModal(pair[1]); });
      var overlay = el(pair[1]);
      $all("[data-print-close], [data-set-close]", overlay).forEach(function (button) { button.addEventListener("click", closePrintModal); });
      overlay.addEventListener("click", function (event) { if (event.target === overlay) closePrintModal(); });
      overlay.addEventListener("keydown", function (event) {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePrintModal(); }
        if (event.key === "Tab") {
          var nodes = $all('button,input,select,textarea,[tabindex="0"]', overlay).filter(function (node) { return !node.disabled && node.getClientRects().length; });
          if (!nodes.length) { event.preventDefault(); return; }
          var first = nodes[0], last = nodes[nodes.length - 1];
          if (event.shiftKey && (document.activeElement === first || nodes.indexOf(document.activeElement) < 0)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || nodes.indexOf(document.activeElement) < 0)) { event.preventDefault(); first.focus(); }
        }
      });
    });
    window.addEventListener("popstate", function () {
      var marker = history.state && history.state.examPrintModal;
      var ownMarker = marker && marker.page === printModalPage;
      if (!printModalSession && !printModalReturnScroll && !ownMarker && (printModalDefaultRestoration === null || history.scrollRestoration !== "manual")) return;
      printModalNavigating = false;
      if (printModalSession && multiPrint.busy) { history.pushState(printModalMarker(printModalSession.id), ""); return; }
      dismissPrintModal();
      if (marker && marker.page === printModalPage && marker.account === multiPrint.accountEpoch) openPrintModal(marker.id, true);
      if (!printModalSession) {
        if (!printModalReturnScroll) printModalReturnScroll = {
          scroll: marker && marker.page === printModalPage ? marker.scroll : window.scrollY,
          restoration: marker && marker.page === printModalPage ? marker.restoration : printModalDefaultRestoration || history.scrollRestoration
        };
        if (marker && marker.page === printModalPage) history.replaceState(Object.assign({}, history.state, {examPrintModal: null}), "");
        restorePrintModalScroll();
      }
    });
    window.addEventListener("resize", updatePrintModalViewport);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updatePrintModalViewport);
      window.visualViewport.addEventListener("scroll", updatePrintModalViewport);
    }
  }
  function closePrintSetModal() {
    if (printModalSession && printModalSession.id === "pr-set-modal") closePrintModal();
  }
  function renderPrintSetLoadButton() {
    el("pr-set-open").disabled = multiPrint.busy || !el("pr-set-list").value;
  }
  function renderPrintQuestionSummary() {
    var node = el("pr-question-summary");
    if (!node) return;
    var label = multiPrint.enabled ? "印刷する大学" : "印刷する大問";
    el("pr-question-label").textContent = label;
    el("pr-questions-heading").textContent = label;
    el("pr-questions-help").textContent = (multiPrint.enabled ? "大学" : "大問") + "と印刷するセクションを選べます。変更はすぐにプレビューへ反映されます。";
    if (multiPrint.enabled) {
      var exams = state.printExam && state.printExam.kind === "printSet" ? state.printExam.exams : [];
      node.textContent = exams.length ? exams.filter(function (exam) { return exam.questions.some(isPrintQ); }).length + " / " + exams.length + "校" : "未選択";
      return;
    }
    var questions = state.printExam ? state.printExam.questions || [] : [];
    node.textContent = questions.length ? questions.filter(isPrintQ).length + " / " + questions.length + "問" : "未選択";
  }
  function renderMultiControls() {
    savePrintDraft();
    var panel = el("pr-set-modal");
    if (!panel) return;
    renderPrintSetFavorites();
    el("pr-set-manage").hidden = !multiPrint.enabled;
    el("pr-set-manage").disabled = multiPrint.busy;
    el("pr-set-manage").title = "印刷セット（" + multiPrint.ids.length + "試験）";
    el("pr-tree").classList.toggle("multi-print", multiPrint.enabled);
    el("pr-multi").disabled = multiPrint.busy;
    el("pr-multi-count").textContent = multiPrint.ids.length + "試験を選択";
    if (el("pr-set-name").value !== multiPrint.name) el("pr-set-name").value = multiPrint.name;
    el("pr-set-mode").textContent = multiPrint.archived ? "アーカイブ" : multiPrint.revision ? "更新" : "新規";
    el("pr-set-save-label").textContent = multiPrint.busy ? "確認中…" : multiPrint.revision ? "変更を保存" : "新規保存";
    el("pr-set-empty").hidden = !!multiPrint.ids.length;
    el("pr-set-new").hidden = !multiPrint.id;
    panel.setAttribute("aria-busy", String(multiPrint.busy));
    el("pr-set-status").classList.toggle("has-error", !!multiPrint.error);
    el("pr-set-archive").hidden = !multiPrint.revision;
    el("pr-set-archive").textContent = multiPrint.archived ? "復元して保存" : "アーカイブ";
    el("pr-set-status").textContent = multiPrint.busy ? "保存・確認中です…" : multiPrint.error || (multiPrint.archived ? "アーカイブ済みです。復元すると印刷できます。" : multiPrint.revision ? "版" + multiPrint.revision + "を読込済み。変更した内容は「変更を保存」で更新します。" : (window.Auth && Auth.getCurrentUser() ? "新しい印刷セット。保存するまで下書きとして保持します。" : "保存・読込にはGoogleログインが必要です。"));
    // Focus before disabling the active control; some browsers blur it later.
    if (multiPrint.busy && panel.classList.contains("open")) panel.querySelector('[role="dialog"]').focus({preventScroll: true});
    $all("input,button,select", panel).forEach(function (node) { node.disabled = multiPrint.busy; });
    el("pr-set-save").disabled = multiPrint.busy || multiPrint.loading || multiPrint.archived || !multiPrint.ids.length;
    renderPrintSetLoadButton();
    $all("[data-multi-exam]", el("pr-tree")).forEach(function (cb) { cb.checked = multiPrint.ids.indexOf(Number(cb.dataset.multiExam)) >= 0; cb.disabled = multiPrint.busy; cb.closest("label").classList.toggle("selected", cb.checked); });
    $all("[data-multi-year]", el("pr-tree")).forEach(function (cb) {
      var ids = JSON.parse(cb.dataset.multiYear), n = ids.filter(function (id) { return multiPrint.ids.indexOf(id) >= 0; }).length;
      cb.checked = n === ids.length; cb.indeterminate = n > 0 && n < ids.length; cb.disabled = multiPrint.busy;
    });
    $all(".tree-row-uni,.tree-row-year", el("pr-tree")).forEach(function (row) {
      var selected = $all("[data-multi-exam]", row.closest(".tree-node")).some(function (cb) { return cb.checked; });
      row.classList.toggle("selected", multiPrint.enabled && selected);
    });
    $all('[data-print-title="print-set"]', el("print-preview")).forEach(function (node) {
      node.setAttribute("aria-disabled", String(multiPrint.busy));
      if (multiPrint.busy) node.setAttribute("contenteditable", "false");
    });
    el("pr-multi-selection").innerHTML = multiPrint.ids.map(function (id, i) {
      var e = multiPrint.catalog[id], title = e ? printExamLabel(e) : "試験ID " + id + "（選択一覧に見つかりません）";
      return '<li><span>' + esc(title) + '</span><div class="toolbar"><button type="button" class="btn ghost sm" data-set-move="' + i + '" data-step="-1" aria-label="' + esc(title) + 'を上へ"' + (i === 0 || multiPrint.busy ? ' disabled' : '') + '>↑</button><button type="button" class="btn ghost sm" data-set-move="' + i + '" data-step="1" aria-label="' + esc(title) + 'を下へ"' + (i === multiPrint.ids.length - 1 || multiPrint.busy ? ' disabled' : '') + '>↓</button><button type="button" class="btn ghost sm" data-set-remove="' + id + '"' + (multiPrint.busy ? ' disabled' : '') + '>解除</button></div></li>';
    }).join("");
    $all("[data-set-move]", panel).forEach(function (b) { b.addEventListener("click", function () {
      if (multiPrint.busy) return;
      var i = Number(b.dataset.setMove), j = i + Number(b.dataset.step), ids = multiPrint.ids;
      if (j < 0 || j >= ids.length) return;
      var x = ids[i]; ids[i] = ids[j]; ids[j] = x; loadMultiPrint();
    }); });
    $all("[data-set-remove]", panel).forEach(function (b) { b.addEventListener("click", function () { chooseMultiExam(Number(b.dataset.setRemove), false); }); });
    updatePrintDurationAvailability();
  }
  function chooseMultiExam(id, checked) {
    if (multiPrint.busy) return;
    var ids = multiPrint.ids.filter(function (x) { return x !== id; });
    if (checked) ids.push(id);
    if (ids.length > 100) { UI.toast("選択できるのは100試験までです", "err"); renderMultiControls(); return; }
    multiPrint.ids = ids; loadMultiPrint();
  }
  function wireMultiTree() {
    $all("[data-multi-exam]", el("pr-tree")).forEach(function (cb) { cb.addEventListener("change", function () { chooseMultiExam(Number(cb.dataset.multiExam), cb.checked); }); });
    $all("[data-multi-year]", el("pr-tree")).forEach(function (cb) { cb.addEventListener("change", function () {
      if (multiPrint.busy) return;
      var ids = JSON.parse(cb.dataset.multiYear), next = multiPrint.ids.filter(function (id) { return ids.indexOf(id) < 0; });
      if (cb.checked) next = next.concat(ids);
      if (next.length > 100) { UI.toast("選択できるのは100試験までです", "err"); renderMultiControls(); return; }
      multiPrint.ids = next; loadMultiPrint();
    }); });
    renderMultiControls();
  }
  // Keep print fetches bounded; superseded selections stop scheduling more reads.
  async function loadPrintExams(ids, load, isCurrent) {
    var next = 0, results = new Array(ids.length), failed = false;
    async function run() {
      while (!failed && isCurrent() && next < ids.length) {
        var index = next++;
        try { results[index] = await load(ids[index]); }
        catch (e) { failed = true; throw e; }
      }
    }
    await Promise.all([run(), run()]);
    return results;
  }
  function loadMultiPrint(savedSettings) {
    savePrintDraft();
    var token = ++multiPrint.epoch, ids = multiPrint.ids.slice();
    state.printExam = null;
    multiPrint.error = "";
    multiPrint.loading = !!ids.length;
    printRenderRevision++;
    renderMultiControls(); renderPrintDurationSettings(); renderPrintSectionControls();
    el("print-preview").innerHTML = '<div class="card">' + (ids.length ? "選択試験を読み込み中…" : "ツリーから試験を選択してください。") + '</div>';
    if (!ids.length) return Promise.resolve();
    return loadPrintExams(ids, function (id) {
      return Promise.all([Api.getExam(id), Api.getPrintDuration(id)]).then(function (results) {
        var r = results[0], duration = results[1];
        if (Number(duration.exam_id) !== id) throw new Error("試験時間の対象が一致しません");
        if (!r.exam || Number(r.exam.id) !== id || !Array.isArray(r.exam.questions) || !r.exam.questions.length) throw new Error("試験データがありません");
        var seen = {};
        r.exam.questions.forEach(function (q) {
          if (!Number.isInteger(q.question_number) || q.question_number < 1 || seen[q.question_number]) throw new Error("大問番号が不正です");
          seen[q.question_number] = true;
        });
        return Object.assign({}, r.exam, {duration: duration});
      }).catch(function (e) { throw new Error("試験ID " + id + "：" + e.message + "。印刷を停止しました。選択を見直すか再読込してください。"); });
    }, function () { return token === multiPrint.epoch && multiPrint.enabled; }).then(function (exams) {
      if (token !== multiPrint.epoch || !multiPrint.enabled) return;
      var questions = [];
      exams.forEach(function (ex) {
        multiPrint.catalog[ex.id] = ex;
        ex.questions = ex.questions.slice().sort(function (a,b) { return a.question_number - b.question_number; }).map(function (q) {
          var copy = Object.assign({}, q, {exam_id: ex.id, _ctx: {university_name: ex.university_name, year: ex.year, schedule: ex.schedule}});
          questions.push(copy); return copy;
        });
      });
      multiPrint.loading = false;
      state.printExam = {kind: "printSet", exams: exams, questions: questions, cover: multiPayload().cover};
      // Only a complete, current set may change the active print layout.
      PrintSettings.apply(savedSettings, document, Store);
      renderMultiControls(); renderPrintSectionControls(); renderPrintPreview();
      if (PrintSettings.valid(savedSettings)) multiPrint.baseline = JSON.stringify(multiPayload());
    }).catch(function (e) {
      if (token !== multiPrint.epoch || !multiPrint.enabled) return;
      multiPrint.loading = false; multiPrint.error = e.message; state.printExam = null;
      renderMultiControls(); renderPrintSectionControls();
      el("print-preview").innerHTML = '<div class="card">' + esc(e.message) + '<button type="button" class="btn ghost" id="pr-multi-retry">再読込</button></div>';
      el("pr-multi-retry").addEventListener("click", function () { loadMultiPrint(savedSettings); });
    });
  }
  async function refreshPrintSets() {
    var account = multiPrint.accountEpoch, requestId = ++multiPrint.listEpoch;
    try {
      var result = await Api.printSets();
      if (account !== multiPrint.accountEpoch || requestId !== multiPrint.listEpoch) return;
      multiPrint.list = result.print_sets || [];
      multiPrint.orderRevision = result.order_revision;
      renderSetFavorites(); renderPrintSetFavorites();
      var selected = el("pr-set-list").value;
      el("pr-set-list").innerHTML = '<option value="">印刷セットを選択</option>' + multiPrint.list.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + (s.archived ? "（アーカイブ）" : "") + '</option>'; }).join("");
      el("pr-set-list").value = selected;
      renderPrintSetLoadButton();
    } catch (e) { if (account === multiPrint.accountEpoch && requestId === multiPrint.listEpoch) UI.toast(e.message, "err"); }
  }
  async function openPrintSet(id, fromFavorites) {
    if (!id || multiPrint.busy || setOrderBusy) return;
    if ((multiPrint.baseline ? JSON.stringify(multiPayload()) !== multiPrint.baseline : multiPrint.ids.length || multiPrint.name.trim() || JSON.stringify(multiPrint.cover) !== JSON.stringify({lines: ["", "印刷セット", ""], time: ""})) &&
        !window.confirm("未保存の変更があります。選択・表紙・印刷設定を保存済みセットに置き換えますか？（キャンセルで変更を保持）")) return;
    var account = multiPrint.accountEpoch;
    multiPrint.busy = true; renderMultiControls();
    try {
      var result = await Api.printSets(id);
      if (account !== multiPrint.accountEpoch) return;
      var s = result.print_set;
      if (fromFavorites) {
        multiPrint.enabled = true; el("pr-multi").checked = true;
        var tab = $('.tab[data-tab="print"]', el("main-tabs")); if (tab) tab.click();
      }
      multiPrint.id = s.id; multiPrint.revision = s.revision; multiPrint.name = s.name;
      multiPrint.ids = s.exam_ids.slice(); multiPrint.cover = s.cover; multiPrint.archived = s.archived;
      multiPrint.questionSelection = Object.assign({}, s.question_selection || {});
      state.printQSel = Object.assign({}, multiPrint.questionSelection);
      await loadMultiPrint(s.print_settings);
      if (account === multiPrint.accountEpoch && state.printExam && state.printExam.kind === "printSet" && !multiPrint.error) multiPrint.baseline = JSON.stringify(multiPayload());
    } catch (e) { if (account === multiPrint.accountEpoch) multiPrint.error = e.message; }
    finally { if (account === multiPrint.accountEpoch) { multiPrint.busy = false; renderMultiControls(); } }
  }
  async function savePrintSet(archived) {
    if (multiPrint.busy) return;
    if (archived === undefined && (multiPrint.loading || !state.printExam || state.printExam.kind !== "printSet" || multiPrint.archived)) return;
    if (!multiPrint.name.trim()) { UI.toast("印刷セット名を入力してください", "err"); return; }
    var account = multiPrint.accountEpoch, body = multiPayload();
    if (archived !== undefined) { body.archived = archived; delete body.print_settings; }
    multiPrint.id = multiPrint.id || crypto.randomUUID();
    body.id = multiPrint.id;
    if (multiPrint.revision) body.revision = multiPrint.revision;
    multiPrint.busy = true; multiPrint.error = ""; printRenderRevision++; renderMultiControls();
    try {
      var result = await Api.printSets(multiPrint.revision ? multiPrint.id : null, body);
      // Verify the committed version. Never claim a save from a stale local draft.
      var checked = await Api.printSets(multiPrint.id);
      if (account !== multiPrint.accountEpoch) return;
      if (checked.print_set.revision !== result.print_set.revision) throw new Error("保存後に別端末で更新されました。保存一覧から読み直してください。");
      multiPrint.revision = checked.print_set.revision; multiPrint.archived = checked.print_set.archived;
      multiPrint.baseline = JSON.stringify(multiPayload());
      UI.toast("印刷セットを保存しました", "ok");
      await refreshPrintSets();
      if (account !== multiPrint.accountEpoch) return;
      multiPrint.busy = false; renderMultiControls(); closePrintSetModal();
    } catch (e) { if (account === multiPrint.accountEpoch) { multiPrint.error = e.message; UI.toast(e.message, "err"); } }
    finally { if (account === multiPrint.accountEpoch) { multiPrint.busy = false; renderMultiControls(); } }
  }
  function buildMultiPrintHtml(ex, opts, editable) {
    var html = '', c = ex.cover || {lines: [], time: ''};
    if (!Array.isArray(c.lines) || c.lines.length < 3 || c.lines.length > 20 || c.lines.some(function (s) { return typeof s !== 'string' || s.length > 120; }) || typeof c.time !== 'string' || c.time.length > 120) return '';
    var compact = c.lines.join('').length + c.time.length > 120;
    function line(text, i, cls) {
      var small = compact || text.length > 30 ? ' pc-cover-small' : '';
      return '<div class="' + cls + small + (editable ? ' pc-title-edit' : '') + '"' + (editable ? ' data-print-title="print-set" data-set-cover="' + i + '" data-line="' + i + '" tabindex="0" role="textbox" aria-label="' + (i === 'time' ? '共通表紙の時間（任意）' : '表紙タイトル' + (i+1) + '行目') + '" title="空欄はクリック、文字のある行はダブルクリックで編集"' : '') + '>' + esc(text) + '</div>';
    }
    if (opts.cover) {
      html += buildPrintHtml({kind: "favFolder", folderId: "print-set", questions: []}, Object.assign({}, opts, {nameField: false}), editable);
      var time = (c.time || editable ? '<div class="pc-duration">' + (c.time ? '時間：' : '') + line(c.time, 'time', 'pc-set-time') + '</div>' : '');
      var name = opts.nameField ? '<div class="pc-name-field"><span>氏名:</span><span class="pc-name-line"></span></div>' : '';
      html = html.replace('<div class="print-cover', '<div class="print-cover print-set-cover' + (opts.nameField ? ' has-name-field' : ''));
      html = html.slice(0, -6) + time + name + '</div>';
    }
    [false,true].forEach(function (answerSide) {
      ex.exams.forEach(function (exam) {
        var body = buildPrintHtml(Object.assign({}, exam, {kind:'exam'}), Object.assign({},opts,{cover:false,side:answerSide ? 'answer' : 'question'}));
        var minutes = exam.duration && exam.duration.effective_minutes;
        var time = opts.duration && Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
          ? '<span class="print-exam-time">' + esc(printDurationText(exam.duration)) + '</span>' : '';
        if (body) html += '<section class="print-exam-block print-exam-' + (answerSide ? 'a' : 'q') + '"><h2 class="print-exam-head"><span class="print-exam-label">' + esc(printExamLabel(exam)) + '</span>' + time + '</h2>' + body + '</section>';
      });
    });
    return html;
  }

  var printDurationWrite = null;
  var printDurationRevision = 0;

  function updatePrintDurationAvailability() {
    var blocked = !state.printExam || printTitleSaving || printPreparing || !!printDurationWrite || !!(state.printExam && state.printExam.durationUnverified) || (multiPrint.enabled && (multiPrint.loading || multiPrint.busy || multiPrint.archived || !!multiPrint.error || !multiPrint.ids.length));
    ["btn-print-run", "btn-print-run-2"].forEach(function (id) {
      if (el(id)) el(id).disabled = blocked;
    });
  }

  function printDurationText(d) {
    if (!d) return "";
    return typeof d.display_text === "string" ? d.display_text :
      (d.effective_minutes == null ? "" : (d.combined ? "英数合計　" : "時間：") + d.effective_minutes + "分");
  }
  var durationCsvDraft = null;
  var durationCsvBusy = false;
  function durationCsvState(message) {
    if (message !== undefined) el("pr-duration-diff").textContent = message;
    el("pr-duration-export").disabled = durationCsvBusy;
    el("pr-duration-preview").disabled = durationCsvBusy;
    el("pr-duration-csv").disabled = durationCsvBusy;
    el("pr-duration-apply").disabled = durationCsvBusy || !durationCsvDraft;
  }
  function bindDurationCsv() {
    if (!el("pr-duration-export")) return;
    el("pr-duration-csv").addEventListener("change", function () { durationCsvDraft = null; durationCsvState(""); });
    el("pr-duration-export").addEventListener("click", async function () {
      if (durationCsvBusy) return;
      durationCsvBusy = true; durationCsvState("CSVを取得中…");
      try {
        const data=await Api.exportDurationCsv();
        const url=URL.createObjectURL(new Blob([data.csv],{type:"text/csv;charset=utf-8"}));
        const a=document.createElement("a"); a.href=url; a.download="Exam試験時間.csv"; a.click();
        setTimeout(function(){URL.revokeObjectURL(url)},1000); durationCsvState("CSVを取得しました。");
      } catch(e) { durationCsvState(e.message); } finally { durationCsvBusy=false;durationCsvState(); }
    });
    el("pr-duration-preview").addEventListener("click", async function(){
      if(durationCsvBusy)return;durationCsvDraft=null;
      const file=el("pr-duration-csv").files[0];
      if(!file||file.size>500000){durationCsvState("500KB以内のCSVを選択してください。");return;}
      durationCsvBusy=true;durationCsvState("差分を確認中…");
      try{
        const csv=await file.text(), p=await Api.previewDurationCsv(csv);
        durationCsvDraft=p.changed_count?{csv:csv,hash:p.proposal_hash}:null;
        const show=function(e){return e?(e.label?e.label+" ":"")+e.minutes+"分 ["+e.source_id+" rev"+e.source_revision+" p."+e.source_page+"] "+e.note:"未登録";};
        const details=p.diffs.map(function(x){return x.university_name+" "+x.year+" "+x.schedule+"\n英語 "+show(x.before.english)+" → "+show(x.after.english)+"\n合計 "+show(x.before.combined)+" → "+show(x.after.combined);});
        durationCsvState(p.changed_count+"試験の変更\n"+details.join("\n\n"));
      }catch(e){durationCsvState(e.message);}finally{durationCsvBusy=false;durationCsvState();}
    });
    el("pr-duration-apply").addEventListener("click", async function(){
      if(durationCsvBusy||!durationCsvDraft||printDurationWrite)return;
      const draft=durationCsvDraft;durationCsvDraft=null;durationCsvBusy=true;durationCsvState("反映・再取得中…");
      const current=state.printExam;
      if(current&&current.kind==="exam"){printDurationRevision+=1;current.durationUnverified=true;}
      printDurationWrite=(async function(){try{
        const result=await Api.applyDurationCsv(draft.csv,draft.hash);
        if(current&&current.kind==="exam"&&state.printExam===current){
          current.duration=await Api.getPrintDuration(current.id);current.durationUnverified=false;renderPrintDurationSettings();renderPrintPreview();
        }
        durationCsvState(result.changed_count+"試験の登録を確認しました。");
      }catch(e){
        durationCsvState(e.message+"。再取得してから差分を確認してください。");
        if(current&&state.printExam===current&&current.kind==="exam")try{current.duration=await Api.getPrintDuration(current.id);current.durationUnverified=false;renderPrintDurationSettings();renderPrintPreview();}catch(_){}
      }finally{printDurationWrite=null;durationCsvBusy=false;durationCsvState();if(state.printExam===current)renderPrintDurationSettings();updatePrintDurationAvailability();}})();
      renderPrintDurationSettings(true);
      updatePrintDurationAvailability();
      await printDurationWrite;
    });
  }
  function renderPrintDurationSettings(preserveInputs) {
    var box = el("pr-duration-settings"), ex = state.printExam;
    updatePrintDurationAvailability();
    if (!box) return;
    box.hidden = !ex || ex.kind !== "exam" || !ex.duration;
    if (el("pr-duration")) el("pr-duration").disabled = !ex || (ex.kind !== "printSet" && (!el("pr-cover").checked || ex.kind !== "exam"));
    if (box.hidden) return;
    var d = ex.duration;
    var durationAdmin=el("pr-duration-evidence-admin"), user=window.Auth&&Auth.getCurrentUser&&Auth.getCurrentUser();
    if(durationAdmin) durationAdmin.hidden=!(user&&user.role==="admin");
    el("pr-duration-context").textContent = ex.university_name + " / " + ex.year + "年度 / " + displayExamSchedule(ex);
    if (!preserveInputs) {
      el("pr-duration-university").value = d.university_minutes == null ? "" : d.university_minutes;
      el("pr-duration-exam").value = d.exam_minutes == null ? "" : d.exam_minutes;
    }
    el("pr-duration-source").textContent = printDurationWrite ? "試験時間を保存・再取得中です（印刷は停止中です）。" : ex.durationUnverified ? "時間の保存・再取得を確認できません。年度・方式を選び直してください（印刷は停止中です）。" : d.source === "unset" ? "使用時間：未登録（表紙には表示しません）" :
      printDurationText(d) + "（" + (d.source === "verified" ? "原本確認済み" : d.source === "exam" ? "この年度・方式の例外・参考値" : d.source === "schedule" ? "方式の設定・参考値" : "大学の初期値・参考値") + "）";
    ["pr-duration-save-university", "pr-duration-save-exam", "pr-duration-reset", "pr-duration-university", "pr-duration-exam"].forEach(function (id) { el(id).disabled = !!printDurationWrite; });
  }

  function savePrintDuration(key, reset) {
    var ex = state.printExam;
    if (!ex || ex.kind !== "exam" || !ex.duration || printDurationWrite) return;
    var input = el(key === "university_minutes" ? "pr-duration-university" : "pr-duration-exam");
    var raw = reset ? "" : input.value.trim();
    var value = raw === "" ? null : Number(raw);
    if ((!reset && input.validity && input.validity.badInput) || (value !== null && (!Number.isInteger(value) || value < 1 || value > 1440))) {
      UI.toast("時間は1〜1440の整数（分）で入力してください", "err"); return;
    }
    var body = {}; body[key] = value;
    printDurationRevision += 1;
    ex.durationUnverified = true;
    printDurationWrite = Api.savePrintDuration(ex.id, body).then(function () { return Api.getPrintDuration(ex.id); }).then(function (data) {
      ex.duration = data;
      ex.durationUnverified = false;
      if (state.printExam === ex) {
        input.value = value == null ? "" : value;
        renderPrintDurationSettings(true);
        renderPrintPreview();
      }
      UI.toast("試験時間を保存しました", "ok");
    }).catch(function (e) { UI.toast(e.message, "err"); }).finally(function () {
      printDurationWrite = null;
      if (state.printExam === ex) renderPrintDurationSettings(true);
      updatePrintDurationAvailability();
    });
    renderPrintDurationSettings(true);
    return printDurationWrite;
  }

  function loadPrintPreview() {
    savePrintDraft();
    if (multiPrint.enabled) { if (printDurationWrite) { printDurationWrite.then(function(){if(multiPrint.enabled)loadMultiPrint();}); } else loadMultiPrint(); return; }
    if (!Store.getWorkerUrl()) { el("print-preview").innerHTML = noWorkerHtml(); return; }
    var sel = state.printSel || {};
    state.printExam = null;
    renderPrintDurationSettings();
    if (sel.kind === "favFolder" && sel.folderId != null) {
      if (!favoritePrintProfile || favoritePrintProfile.selection !== sel || favoritePrintProfile.account !== multiPrint.accountEpoch) { openFavoritePrintProfile(sel); return; }
      if (favoritePrintProfile.loading) return;
      return loadPrintFavFolder(Number(sel.folderId), true);
    }
    var year = sel.year, uni = sel.uni, sched = sel.sched;
    if (!year || !uni || !sched) {
      state.printExam = null;
      renderPrintSectionControls();
      el("print-preview").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-print ic"></i>上のツリーから 大学 → 年度 → 方式、または「お気に入り」からフォルダを選んでください。</div></div>';
      return;
    }
    el("print-preview").innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> 読み込み中…</div></div>';
    Api.getExams({ universityName: uni, year: year, schedule: sched }).then(function (data) {
      if (state.printSel !== sel) return;
      var exams = (data.exams || []).filter(function (e) { return e.university_name === uni && String(e.year) === String(year) && e.schedule === sched; });
      if (!exams.length) {
        state.printExam = null;
        renderPrintSectionControls();
        el("print-preview").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>該当する入試問題がありません。</div></div>';
        return;
      }
      return Promise.all([Api.getExam(exams[0].id), (printDurationWrite || Promise.resolve()).then(function () { return Api.getPrintDuration(exams[0].id); })]).then(function (results) {
        if (state.printSel !== sel) return;
        var questions = [];
        results.slice(0, 1).forEach(function (r) {
          var ex = r.exam;
          (ex.questions || []).forEach(function (q) {
            // 「大問見出しに通し番号・試験情報を入れる」で使う試験情報を添える
            // （お気に入りフォルダの印刷と同じ形式で扱えるようにする）
            q._ctx = { year: ex.year, university_name: ex.university_name, schedule: ex.schedule };
            questions.push(q);
          });
        });
        state.printExam = { kind: "exam", id: exams[0].id, duration: results[1], year: year, university_name: uni, schedule: sched, questions: questions };
        renderPrintDurationSettings();
        // Restore existing choices for this target; new questions default to selected.
        var previous = state.printQSel;
        state.printQSel = {};
        questions.forEach(function (q) { var key = printQKey(q); state.printQSel[key] = previous[key] !== false; });
        renderPrintSectionControls();
        renderPrintPreview();
      });
    }).catch(function (e) {
      if (state.printSel !== sel) return;
      el("print-preview").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div></div>";
    });
  }

  function renderPrintPreview() {
    renderFavoritePrintProfile();
    savePrintDraft();
    printRenderRevision++;
    updatePrintDurationAvailability();
    renderPrintQuestionSummary();
    if (!state.printExam) return;
    var opts = printOptions();
    var html = buildPrintHtml(state.printExam, opts, true);
    if (!html) { el("print-preview").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>印刷対象がありません。チェックや登録内容を確認してください。</div></div>'; return; }
    el("print-preview").innerHTML = '<div class="print-doc ' + printDocClasses(opts) + '">' + html + "</div>";
    alignPrintQuestionBadges(el("print-preview"));
    if (opts.optimizeChoices) optimizePrintChoices(el("print-preview"));
    if (opts.optimizeAnswers || el("print-preview").querySelector(".exam-answer-narrative-layout")) layoutPrintAnswerGroups(el("print-preview"));
    watchPreviewLineNumbers();
    wirePrintTitleEdit();
    if (el("pr-duration")) el("pr-duration").disabled = state.printExam.kind !== "printSet" && (!opts.cover || state.printExam.kind !== "exam");
    if (opts.lineNumbers) {
      applyPrintLineNumbers(el("print-preview"));
      watchPreviewLineNumbers();
    }
  }

  // 表紙の各行をダブルタップ（ダブルクリック）で編集できるようにする。
  // 保存ボタンを押すまで下書きのまま保持し、印刷には反映しない。
  // 空の行もタップできるよう、CSS の .pc-title-edit で最小の高さと薄いグレーの領域を与えている。
  var printTitleSaving = false;
  function wirePrintTitleEdit() {
    $all("[data-print-title]", el("print-preview")).forEach(function (node) {
      var folderId = node.getAttribute("data-print-title");
      var isSet = folderId === "print-set", original, editingExam;

      function getDraft() {
        if (isSet) return multiPrint.cover.lines;
        state.printTitleDrafts = state.printTitleDrafts || {};
        var key = String(folderId);
        if (!Array.isArray(state.printTitleDrafts[key])) state.printTitleDrafts[key] = favFolderTitleLines(folderId).slice();
        return state.printTitleDrafts[key];
      }
      function syncDraft() {
        if (isSet) {
          if (multiPrint.busy || !multiPrint.enabled || state.printExam !== editingExam) return;
          var text = node.textContent || "", index = node.getAttribute("data-line");
          if (text.length > 120) {
            text = text.slice(0,120).replace(/[\uD800-\uDBFF]$/, ""); node.textContent = text;
            var range = document.createRange(); range.selectNodeContents(node); range.collapse(false);
            var selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
            UI.toast("表紙は各行120文字までです", "err");
          }
          if (index === "time") multiPrint.cover.time = text;
          else multiPrint.cover.lines[Number(index)] = text;
          state.printExam.cover = multiPayload().cover;
          savePrintDraft();
          multiPrint.error = ""; printRenderRevision++; renderMultiControls();
          return;
        }
        var lines = [];
        $all('[data-print-title="' + folderId + '"]', el("print-preview")).forEach(function (item) {
          lines[Number(item.getAttribute("data-line"))] = (item.textContent || "").trim();
        });
        state.printTitleDrafts[String(folderId)] = lines;
        savePrintDraft();
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
      }

      function beginEdit() {
        if (isSet && (multiPrint.busy || !multiPrint.enabled)) return;
        if (node.getAttribute("contenteditable") === "true") return;
        getDraft();
        if (isSet) { original = node.textContent || ""; editingExam = state.printExam; }
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
        node.setAttribute("contenteditable", "true");
        node.classList.add("editing");
        node.focus();
        // 中身があるときは全選択して置き換えやすくする（空のときはそのままカーソルを置く）
        var r = document.createRange();
        r.selectNodeContents(node);
        if (!(node.textContent || "").length) r.collapse(true);
        var s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }
      node.addEventListener("click", function () {
        if (!(node.textContent || "").trim()) beginEdit();
      });
      node.addEventListener("dblclick", beginEdit);
      // スマホ: 一部ブラウザで dblclick が出ないことがあるため、タップ2回を自前でも判定する
      var lastTap = 0;
      node.addEventListener("touchend", function () {
        var now = Date.now();
        if (now - lastTap < 350) { beginEdit(); lastTap = 0; return; }
        lastTap = now;
      });
      node.addEventListener("input", function (e) { if (isSet && e.isComposing) printRenderRevision++; else syncDraft(); });
      if (isSet) node.addEventListener("compositionend", syncDraft);
      node.addEventListener("blur", function () { node.classList.remove("editing"); if (isSet && editingExam && state.printExam === editingExam && node.isConnected && !multiPrint.busy) { syncDraft(); node.setAttribute("contenteditable", "false"); renderPrintPreview(); } });
      node.addEventListener("keydown", function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (node.getAttribute("contenteditable") !== "true" && (e.key === "Enter" || e.key === "F2")) {
          e.preventDefault();
          beginEdit();
          return;
        }
        if (e.key === "Enter") { e.preventDefault(); node.blur(); }
        if (e.key === "Escape") {
          e.preventDefault();
          if (isSet) {
            if (node.getAttribute("contenteditable") !== "true") return;
            node.textContent = original; syncDraft(); editingExam = null; renderPrintPreview(); return;
          }
          delete state.printTitleDrafts[String(folderId)];
          if (state.printTitleSizeDrafts) delete state.printTitleSizeDrafts[String(folderId)];
          if (state.printTitleColorDrafts) delete state.printTitleColorDrafts[String(folderId)];
          renderPrintPreview();
          node.setAttribute("contenteditable", "false");
          node.classList.remove("editing");
        }
      });
    });
    $all("[data-print-title-add]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", function () {
        var folderId = button.getAttribute("data-print-title-add");
        state.printTitleDrafts = state.printTitleDrafts || {};
        var lines = folderId === "print-set" ? multiPrint.cover.lines : state.printTitleDrafts[String(folderId)] || favFolderTitleLines(folderId).slice();
        if (folderId === "print-set" && (multiPrint.busy || lines.length >= 20)) return;
        lines.push("");
        if (folderId === "print-set") { multiPrint.cover.lines = lines; if (multiPrint.cover.sizes) multiPrint.cover.sizes.length = Math.min(multiPrint.cover.sizes.length, lines.length); if (multiPrint.cover.colors) multiPrint.cover.colors.length = Math.min(multiPrint.cover.colors.length, lines.length); multiChanged(); return; }
        state.printTitleDrafts[String(folderId)] = lines;
        renderPrintPreview();
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
      });
    });
    // 任意に追加した行だけを、末尾から1行ずつ取り除く。基本の3行は常に残す。
    $all("[data-print-title-remove]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", function () {
        var folderId = button.getAttribute("data-print-title-remove");
        state.printTitleDrafts = state.printTitleDrafts || {};
        var lines = folderId === "print-set" ? multiPrint.cover.lines : state.printTitleDrafts[String(folderId)] || favFolderTitleLines(folderId).slice();
        if (lines.length <= 3 || (folderId === "print-set" && multiPrint.busy)) return;
        lines.pop();
        if (state.printTitleSizeDrafts && Array.isArray(state.printTitleSizeDrafts[String(folderId)])) state.printTitleSizeDrafts[String(folderId)].pop();
        if (state.printTitleColorDrafts && Array.isArray(state.printTitleColorDrafts[String(folderId)])) state.printTitleColorDrafts[String(folderId)].pop();
        if (folderId === "print-set") { multiPrint.cover.lines = lines; if (multiPrint.cover.sizes) multiPrint.cover.sizes.length = Math.min(multiPrint.cover.sizes.length, lines.length); if (multiPrint.cover.colors) multiPrint.cover.colors.length = Math.min(multiPrint.cover.colors.length, lines.length); multiChanged(); return; }
        state.printTitleDrafts[String(folderId)] = lines;
        renderPrintPreview();
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
      });
    });
    $all("[data-print-title-size-toggle]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", function () {
        var folderId = button.getAttribute("data-print-title-size-toggle");
        var line = button.getAttribute("data-line");
        var menu = el("print-preview").querySelector('[data-print-title-size-menu="' + folderId + '"][data-line="' + line + '"]');
        if (!menu) return;
        var willOpen = menu.hidden;
        $all("[data-print-title-size-menu]", el("print-preview")).forEach(function (other) { other.hidden = true; });
        $all("[data-print-title-size-toggle]", el("print-preview")).forEach(function (other) { other.setAttribute("aria-expanded", "false"); });
        menu.hidden = !willOpen;
        button.setAttribute("aria-expanded", willOpen ? "true" : "false");
        state.printTitleSizeOpen = willOpen ? { folderId: String(folderId), line: Number(line) } : null;
      });
    });
    $all("[data-print-title-size]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", function () {
        var folderId = button.getAttribute("data-print-title-size");
        var line = Number(button.getAttribute("data-line"));
        state.printTitleSizeDrafts = state.printTitleSizeDrafts || {};
        if (folderId === "print-set" && multiPrint.busy) return;
        var sizes = folderId === "print-set" ? (multiPrint.cover.sizes || []) : state.printTitleSizeDrafts[String(folderId)] || favFolderTitleSizes(folderId).slice();
        while (sizes.length <= line) sizes.push(null);
        sizes[line] = Number(button.getAttribute("data-size"));
        if (folderId === "print-set") { multiPrint.cover.sizes = sizes; multiChanged(); return; }
        state.printTitleSizeDrafts[String(folderId)] = sizes;
        state.printTitleSizeOpen = { folderId: String(folderId), line: line };
        renderPrintPreview();
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
      });
    });
    $all("[data-print-title-color]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", function () {
        var folderId = button.getAttribute("data-print-title-color");
        var line = Number(button.getAttribute("data-line"));
        state.printTitleColorDrafts = state.printTitleColorDrafts || {};
        if (folderId === "print-set" && multiPrint.busy) return;
        var colors = folderId === "print-set" ? (multiPrint.cover.colors || []) : state.printTitleColorDrafts[String(folderId)] || favFolderTitleColors(folderId).slice();
        while (colors.length <= line) colors.push(null);
        colors[line] = Number(button.getAttribute("data-color"));
        if (folderId === "print-set") { multiPrint.cover.colors = colors; multiChanged(); return; }
        state.printTitleColorDrafts[String(folderId)] = colors;
        state.printTitleSizeOpen = { folderId: String(folderId), line: line };
        renderPrintPreview();
        var save = el("print-preview").querySelector('[data-print-title-save="' + folderId + '"]');
        if (save) save.hidden = false;
      });
    });
    $all("[data-print-title-save]", el("print-preview")).forEach(function (button) {
      button.addEventListener("click", async function () {
        var folderId = button.getAttribute("data-print-title-save");
        if (folderId === "print-set") { openPrintModal("pr-set-modal"); return; }
        if (printTitleSaving) return;
        var account = multiPrint.accountEpoch;
        var lines = ((state.printTitleDrafts && state.printTitleDrafts[folderId]) || favFolderTitleLines(folderId)).slice();
        var sizes = ((state.printTitleSizeDrafts && state.printTitleSizeDrafts[folderId]) || favFolderTitleSizes(folderId)).slice();
        var colors = ((state.printTitleColorDrafts && state.printTitleColorDrafts[folderId]) || favFolderTitleColors(folderId)).slice();
        var draftBefore = JSON.stringify([state.printTitleDrafts && state.printTitleDrafts[folderId], state.printTitleSizeDrafts && state.printTitleSizeDrafts[folderId], state.printTitleColorDrafts && state.printTitleColorDrafts[folderId]]);
        var value = {lines: lines.map(function(line) { return String(line || "").trim(); })};
        while (value.lines.length < 3) value.lines.push("");
        if (sizes.some(Boolean)) value.sizes = value.lines.map(function(_,i) { return sizes[i] || null; });
        if (colors.some(Boolean)) value.colors = value.lines.map(function(_,i) { return colors[i] || null; });
        printTitleSaving = true; button.disabled = true; updatePrintDurationAvailability();
        try {
          if (window.Auth && Auth.getCurrentUser()) {
            var current = await Api.getUserSettings();
            if (account !== multiPrint.accountEpoch) return;
            var map = Object.assign({}, current.print_titles || {}); map[folderId] = value;
            await Api.updateUserSettings({print_titles: map});
            var verified = await Api.getUserSettings();
            if (account !== multiPrint.accountEpoch) return;
            if (JSON.stringify((verified.print_titles || {})[folderId]) !== JSON.stringify(value)) throw new Error("表紙の保存結果が一致しません。変更を保持しています。再試行してください。");
          }
          if (account !== multiPrint.accountEpoch) return;
          Store.setPrintFolderTitleLines(folderId, lines, sizes, colors, true);
          var draftNow = JSON.stringify([state.printTitleDrafts && state.printTitleDrafts[folderId], state.printTitleSizeDrafts && state.printTitleSizeDrafts[folderId], state.printTitleColorDrafts && state.printTitleColorDrafts[folderId]]);
          if (draftBefore === draftNow) {
            if (state.printTitleDrafts) delete state.printTitleDrafts[folderId];
            if (state.printTitleSizeDrafts) delete state.printTitleSizeDrafts[folderId];
            if (state.printTitleColorDrafts) delete state.printTitleColorDrafts[folderId];
          }
          state.printTitleSizeOpen = null;
          renderPrintPreview(); UI.toast("表紙の文字を保存しました", "ok");
        } catch(e) { if (account === multiPrint.accountEpoch) UI.toast("保存できませんでした。変更を保持しています。" + e.message, "err"); }
        finally { printTitleSaving = false; updatePrintDurationAvailability(); if (button.isConnected) button.disabled = false; }
      });
    });
  }

  function runPrint() {
    if (printTitleSaving || printPreparing || (multiPrint.enabled && (multiPrint.busy || multiPrint.loading || multiPrint.error || multiPrint.archived || !multiPrint.ids.length))) return;
    if (printDurationWrite || (state.printExam && state.printExam.durationUnverified)) {
      UI.toast("試験時間の保存・再取得が完了してから印刷してください。確認できない場合は年度・方式を選び直してください。", "err"); return;
    }
    var selected = state.printExam, durationRevision = printDurationRevision, renderRevision = printRenderRevision;
    if (!state.printExam) { UI.toast("印刷対象がありません", "err"); return; }
    var opts = printOptions();
    var html = buildPrintHtml(state.printExam, opts, false);
    if (!html) { UI.toast("印刷対象がありません", "err"); return; }
    var area = el("print-area");
    if (!area) { area = create("div", { id: "print-area" }); document.body.appendChild(area); }
    if (window.ExamStaticPrintFonts) window.ExamStaticPrintFonts.beforePrepare();
    area.className = "print-out " + printDocClasses(opts);
    area.innerHTML = html;
    // Webフォントや画像の読み込み後に確定した折り返しを計測する。
    printPreparing = true; updatePrintDurationAvailability();
    var ready = document.fonts ? document.fonts.ready : Promise.resolve();
    ready.then(function () {
      return Promise.all($all("img", area).map(function (img) {
        return img.decode ? img.decode().catch(function () {}) : Promise.resolve();
      }));
    }).then(function () {
      if (printTitleSaving || printDurationWrite || durationRevision !== printDurationRevision || state.printExam !== selected || selected.durationUnverified || renderRevision !== printRenderRevision || (multiPrint.enabled && (multiPrint.busy || multiPrint.loading || multiPrint.archived))) {
        UI.toast("印刷準備中に設定が変わりました。保存・再取得完了後に印刷し直してください。", "err"); return;
      }
      alignPrintQuestionBadges(area);
      if (opts.optimizeChoices) optimizePrintChoices(area, true);
      if (opts.optimizeAnswers || area.querySelector(".exam-answer-narrative-layout")) layoutPrintAnswerGroups(area, true);
      if (opts.lineNumbers) applyPrintLineNumbers(area, true);
      if (opts.answerLeft || opts.pageNumbers) {
        return PrintBooklet.prepare(area, opts).then(function (frame) {
          if (printTitleSaving || printDurationWrite || durationRevision !== printDurationRevision || selected.durationUnverified || renderRevision !== printRenderRevision || state.printExam !== selected || (multiPrint.enabled && (multiPrint.busy || multiPrint.loading || multiPrint.archived))) {
            frame.remove(); UI.toast("印刷準備中に設定が変わりました。印刷し直してください。", "err"); return;
          }
          frame.contentWindow.focus(); frame.contentWindow.print();
        });
      }
      window.print();
    }).catch(function (error) {
      UI.toast("印刷を準備できませんでした：" + error.message, "err");
    }).finally(function () { printPreparing = false; updatePrintDurationAvailability(); });
  }

  /* ---------------- コーパス対象絞り込み ---------------- */
  var CF_GROUPS = [
    { key: "universities", label: "大学", field: "university_name" },
    { key: "years",        label: "年度", field: "year" },
    { key: "schedules",    label: "方式", field: "schedule" },
    { key: "categories",   label: "種別", field: "category" },
    { key: "sections",     label: "セクション", field: "__section__" }
  ];

  // 全問題に含まれるセクション種別を収集（問題・本文・設問・解答・解説・全訳 を優先順に）
  function corpusSectionTypes(qs) {
    var set = [];
    qs.forEach(function (q) {
      var types = examSections(q.problem_text).map(function (s) { return s.type; });
      if (q.answer_text && q.answer_text.trim() && types.indexOf("解答") < 0) types.push("解答");
      if (q.commentary_text && q.commentary_text.trim() && types.indexOf("解説") < 0) types.push("解説");
      types.forEach(function (t) { if (t !== "編集注" && set.indexOf(t) < 0) set.push(t); });
    });
    var order = ["問題", "本文", "設問", "解答", "解説", "全訳"];
    set.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia < 0) ia = 999; if (ib < 0) ib = 999;
      return ia - ib || a.localeCompare(b, "ja");
    });
    return set;
  }

  // 1問題の選択セクションだけを連結して記法除去（secSet=null は全セクション）
  function questionSectionText(q, secSet) {
    var sections = examSections(q.problem_text);
    var hasAns = sections.some(function (s) { return s.type === "解答"; });
    var hasCom = sections.some(function (s) { return s.type === "解説"; });
    if (q.answer_text && q.answer_text.trim() && !hasAns) sections.push({ type: "解答", text: q.answer_text });
    if (q.commentary_text && q.commentary_text.trim() && !hasCom) sections.push({ type: "解説", text: q.commentary_text });
    var parts = [];
    sections.forEach(function (s) { if (s.type !== "編集注" && (!secSet || secSet.indexOf(s.type) >= 0)) parts.push(s.text); });
    return Markup.strip(parts.join("\n"));
  }

  function applyCorpusFilter(qs) {
    var f = state.corpusFilter;
    return qs.filter(function (q) {
      if (f.universities && f.universities.indexOf(String(q.university_name)) < 0) return false;
      if (f.years && f.years.indexOf(String(q.year)) < 0) return false;
      if (f.schedules && f.schedules.indexOf(String(q.schedule)) < 0) return false;
      if (f.categories && f.categories.indexOf(String(q.category || "")) < 0) return false;
      return true;
    });
  }

  function cfLabel(field, v) {
    if (field === "year") return v + "年";
    return v;
  }

  function openCorpusFilter() {
    if (!Store.getWorkerUrl()) { UI.toast("Worker URL が未設定です", "err"); return; }
    UI.openModal(el("corpus-filter-modal"));
    el("corpus-filter-body").innerHTML = '<div class="loading-row"><span class="spinner"></span> 読み込み中…</div>';
    var p = state.corpus ? Promise.resolve({ questions: state.corpus }) : Api.getCorpus();
    p.then(function (data) {
      state.corpus = data.questions || [];
      renderCorpusFilterBody();
    }).catch(function (e) {
      el("corpus-filter-body").innerHTML = '<div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div>";
    });
  }

  function renderCorpusFilterBody() {
    var qs = state.corpus || [];
    if (!qs.length) {
      el("corpus-filter-body").innerHTML = '<div class="empty"><i class="fa-solid fa-inbox ic"></i>入試問題が登録されていません。</div>';
      return;
    }
    var html = "";
    CF_GROUPS.forEach(function (g) {
      var vals = [];
      if (g.field === "__section__") {
        vals = corpusSectionTypes(qs);
      } else {
        qs.forEach(function (q) {
          var v = (q[g.field] != null && q[g.field] !== "") ? String(q[g.field]) : null;
          if (v !== null && vals.indexOf(v) < 0) vals.push(v);
        });
        if (g.field === "year") vals.sort(function (a, b) { return Number(b) - Number(a); });
        else vals.sort();
      }
      var sel = state.corpusFilter[g.key];
      html += '<div class="cf-group"><div class="cf-group-head">' +
        '<span class="field-label">' + esc(g.label) + "</span>" +
        '<button class="btn ghost sm" data-cftoggle="' + g.key + '">全選択/解除</button>' +
        "</div>" + '<div class="cf-options">';
      vals.forEach(function (v) {
        var checked = (sel == null || sel.indexOf(v) >= 0) ? " checked" : "";
        html += '<label><input type="checkbox" data-cfgroup="' + esc(g.key) + '" value="' + esc(v) + '"' + checked + ">" +
          esc(cfLabel(g.field, v)) + "</label>";
      });
      html += "</div></div>";
    });
    el("corpus-filter-body").innerHTML = html;
    $all("[data-cftoggle]", el("corpus-filter-body")).forEach(function (b) {
      b.addEventListener("click", function () {
        var key = b.getAttribute("data-cftoggle");
        var boxes = $all('[data-cfgroup="' + key + '"]', el("corpus-filter-body"));
        var allChecked = boxes.every(function (x) { return x.checked; });
        boxes.forEach(function (x) { x.checked = !allChecked; });
      });
    });
  }

  function applyCorpusFilterModal() {
    var f = {}, missing = null;
    CF_GROUPS.forEach(function (g) {
      var boxes = $all('[data-cfgroup="' + g.key + '"]', el("corpus-filter-body"));
      if (!boxes.length) { f[g.key] = null; return; }
      var checked = [];
      boxes.forEach(function (b) { if (b.checked) checked.push(b.value); });
      if (!checked.length) missing = g.label;
      // 全選択は「制限なし」として保持（新規登録分も自動で対象に含める）
      f[g.key] = (checked.length === boxes.length) ? null : checked;
    });
    if (missing) { UI.toast(missing + " を1つ以上選択してください", "err"); return; }
    state.corpusFilter = f;
    UI.closeModal(el("corpus-filter-modal"));
    updateCorpusFilterSummary();
    if (state.corpus) analyzeCorpus();
  }

  function updateCorpusFilterSummary() {
    var f = state.corpusFilter, parts = [];
    CF_GROUPS.forEach(function (g) {
      var sel = f[g.key];
      if (sel == null) return;
      var labels = sel.map(function (v) { return cfLabel(g.field, v); });
      parts.push(g.label + ": " + (labels.length <= 4 ? labels.join("・") : labels.slice(0, 4).join("・") + " ほか" + (labels.length - 4) + "件"));
    });
    el("corpus-filter-summary").innerHTML = '<i class="fa-solid fa-filter"></i> 対象: ' +
      (parts.length ? esc(parts.join(" / ")) : "すべての入試問題");
  }

  /* ---------------- コーパス分析 ---------------- */
  function ensureCorpusControls() {
    // ストップワード（Worker 内蔵＋共有リスト）
    var sw = el("corpus-stopword");
    var swSel = sw.value;
    sw.innerHTML = '<option value="">なし（除外しない）</option>';
    Store.getStopLists().forEach(function (l, i) {
      var o = create("option"); o.value = String(i); o.textContent = l.name + "（" + l.words.length + "語）"; sw.appendChild(o);
    });
    if (sw.querySelector('option[value="0"]') && swSel === "") sw.value = "0"; else sw.value = swSel;

    // 語彙リスト（カバー率。内蔵 Target1900＋localStorage。既定は内蔵）
    var vc = el("corpus-vocab");
    var vcSel = vc.value;
    vc.innerHTML = '<option value="">なし</option>';
    Store.getVocabLists().forEach(function (l, i) {
      var o = create("option"); o.value = String(i); o.textContent = l.name + "（" + l.words.length + "語）"; vc.appendChild(o);
    });
    if (vc.querySelector('option[value="0"]') && vcSel === "") vc.value = "0"; else vc.value = vcSel;

    // レベル別語彙リスト（CEFR分析。Worker 内蔵＋共有リスト。既定は内蔵）
    var lv = el("corpus-level");
    var lvSel = lv.value;
    lv.innerHTML = '<option value="">なし</option>';
    Store.getLevelLists().forEach(function (l, i) {
      var n = Object.keys(l.levels || {}).length;
      var o = create("option"); o.value = String(i); o.textContent = l.name + "（" + n + "語）"; lv.appendChild(o);
    });
    if (lv.querySelector('option[value="0"]') && lvSel === "") lv.value = "0"; else lv.value = lvSel;
  }

  // コーパスタブ表示時に Worker から共有リストを取り込んでから選択肢を再構築
  function refreshCorpusLists() {
    return Store.hydrateWordLists().then(ensureCorpusControls, ensureCorpusControls);
  }

  function runCorpus() {
    if (!Store.getWorkerUrl()) { el("corpus-results").innerHTML = noWorkerHtml(); return; }
    el("corpus-results").innerHTML = '<div class="card"><div class="loading-row"><span class="spinner"></span> コーパスを取得・分析中…</div></div>';
    var p = state.corpus ? Promise.resolve({ questions: state.corpus }) : Api.getCorpus();
    p.then(function (data) {
      state.corpus = data.questions || [];
      analyzeCorpus();
    }).catch(function (e) {
      el("corpus-results").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-triangle-exclamation ic"></i>' + esc(e.message) + "</div></div>";
    });
  }

  function analyzeCorpus() {
    var qs = applyCorpusFilter(state.corpus || []);
    if (!qs.length) {
      el("corpus-results").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-filter ic"></i>絞り込み条件に該当する入試問題がありません。「対象を絞り込み」から条件を見直してください。</div></div>';
      return;
    }
    // ドキュメント（KWIC用ラベル付き）と全文。選択セクションのみ対象。
    var secSet = state.corpusFilter.sections;  // 配列 or null（全セクション）
    var docs = qs.map(function (q) {
      return { text: questionSectionText(q, secSet), label: q.year + " " + q.university_name + " 大問" + qLabel(q) };
    }).filter(function (d) { return d.text.trim(); });
    var fullText = docs.map(function (d) { return d.text; }).join("\n");
    var tokens = Corpus.tokenize(fullText);

    if (!docs.length || !tokens.length) {
      el("corpus-results").innerHTML = '<div class="card"><div class="empty"><i class="fa-solid fa-inbox ic"></i>選択したセクションに英文テキストが見つかりませんでした。「対象を絞り込み」のセクション選択を見直してください。</div></div>';
      return;
    }

    var swIdx = el("corpus-stopword").value;
    var stopSet = swIdx !== "" ? Corpus.toSet(Store.getStopLists()[Number(swIdx)].words) : null;
    var vcIdx = el("corpus-vocab").value;
    var vocab = vcIdx !== "" ? Store.getVocabLists()[Number(vcIdx)] : null;
    var lvIdx = el("corpus-level").value;
    var levelList = lvIdx !== "" ? Store.getLevelLists()[Number(lvIdx)] : null;
    var word = el("corpus-word").value.trim();

    var st = Corpus.stats(fullText, tokens);
    var freq = Corpus.frequency(tokens, stopSet);
    var bigrams = Corpus.ngrams(tokens, 2, stopSet);
    var trigrams = Corpus.ngrams(tokens, 3, stopSet);

    var html = "";

    // --- 統計 ---
    html += '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-chart-simple ic"></i> 語数・難易度統計</h3>' +
      '<span class="spacer"></span><span class="hint">対象 ' + docs.length + ' 大問</span></div>' +
      '<div class="stat-grid">' +
      stat(st.tokens, "総語数 (tokens)") +
      stat(st.types, "異なり語数 (types)") +
      stat(st.ttr.toFixed(3), "TTR (type/token)") +
      stat(st.sentences, "文数") +
      stat(st.avgSentenceLen.toFixed(1), "平均文長 (語)") +
      stat(st.avgWordLen.toFixed(2), "平均語長 (文字)") +
      "</div></div>";

    // --- 頻度リスト + チャート ---
    html += '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-ranking-star ic"></i> 頻度リスト' +
      (stopSet ? "（ストップワード除外）" : "") + "</h3></div>" +
      '<canvas id="freq-chart" height="120"></canvas>' +
      '<div class="table-wrap" style="margin-top:14px"><table class="data freq-table"><thead><tr>' +
      "<th>#</th><th>語</th><th>頻度</th><th>分布</th></tr></thead><tbody>";
    var top = freq.slice(0, 40);
    var maxc = top.length ? top[0].count : 1;
    top.forEach(function (f, i) {
      html += "<tr><td class='num'>" + (i + 1) + "</td><td><strong>" + esc(f.word) + "</strong></td>" +
        "<td class='num'>" + f.count + "</td>" +
        '<td><div class="bar-track"><div class="bar" style="width:' + Math.max(4, (f.count / maxc * 100)) + '%"></div></div></td></tr>';
    });
    html += "</tbody></table></div></div>";

    // --- KWIC ---
    if (word) {
      var lines = Corpus.kwic(docs, word, 7);
      html += '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-align-center ic"></i> KWIC コンコーダンス: 「' + esc(word) + '」</h3>' +
        '<span class="spacer"></span><span class="pill em">' + lines.length + ' 件</span></div>';
      if (!lines.length) html += '<div class="empty">「' + esc(word) + '」は見つかりませんでした。</div>';
      else {
        html += "<div>";
        lines.slice(0, 200).forEach(function (l) {
          html += '<div class="kwic-line"><span class="kwic-left">' + esc(l.left) + '</span>' +
            '<span class="kwic-key">' + esc(l.key) + '</span>' +
            '<span class="kwic-right">' + esc(l.right) + '</span>' +
            '<span class="kwic-src">' + esc(l.label) + '</span></div>';
        });
        html += "</div>";
      }
      html += "</div>";
    }

    // --- n-gram ---
    html += '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-link ic"></i> n-gram（連語）</h3></div><div class="grid-2">';
    html += ngramTable("2-gram（バイグラム）", bigrams);
    html += ngramTable("3-gram（トライグラム）", trigrams);
    html += "</div></div>";

    // --- 語彙カバー率 ---
    if (vocab) {
      var covTokens = stopSet ? tokens.filter(function (w) { return !stopSet[w]; }) : tokens;
      var cov = Corpus.coverage(covTokens, Corpus.toSet(vocab.words));
      state.covOffList = cov.offList;
      state.covListName = vocab.name;
      html += '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-list-check ic"></i> 語彙カバー率: ' + esc(vocab.name) +
        (stopSet ? "（ストップワード除外）" : "") + '</h3><span class="spacer"></span><span class="hint">タップでその他の語一覧</span></div>' +
        '<div class="grid-2"><div><canvas id="cov-chart" height="160"></canvas></div>' +
        '<div class="stat-grid">' +
        stat((cov.tokenCoverage * 100).toFixed(1) + "%", "延べ語カバー率") +
        stat((cov.typeCoverage * 100).toFixed(1) + "%", "異なり語カバー率") +
        stat(cov.tokenHead, "見出し語 (延べ)") +
        stat(cov.tokenDerived, "派生語 (延べ)") +
        stat(cov.tokenInList, "リスト内 (延べ)") +
        stat(cov.offList.length, "その他 異なり語") +
        "</div></div>";
      html += '<div class="table-wrap" style="margin-top:14px"><table class="data freq-table"><tbody>' +
        '<tr class="level-row" data-covoff="1" style="cursor:pointer">' +
        '<td><span class="level-badge" style="background:#cbd5e1;color:#334155">その他（リスト外）</span></td>' +
        "<td class='num'>" + cov.offList.length + " 異なり語</td>" +
        '<td class="hint"><i class="fa-solid fa-arrow-up-right-from-square"></i> タップで全一覧</td>' +
        "</tr></tbody></table></div></div>";
    }

    // --- 語彙レベル分析（CEFR） ---
    var lvStats = null;
    if (levelList) {
      lvStats = Corpus.levelStats(tokens, levelList.levels || {});
      state.levelStats = lvStats;
      state.levelListName = levelList.name;
      html += renderLevelSection(lvStats, levelList.name);
    }

    el("corpus-results").innerHTML = html;

    // チャート描画
    destroyCharts();
    drawFreqChart(top);
    if (vocab) drawCovChart(Corpus.coverage(covTokens, Corpus.toSet(vocab.words)));
    if (lvStats) drawLevelChart(lvStats);

    // レベル詳細モーダルを開く（行タップ）
    $all("[data-level]", el("corpus-results")).forEach(function (b) {
      b.addEventListener("click", function () { openLevelDetail(b.getAttribute("data-level")); });
    });
    // 語彙カバー率「その他（リスト外）」一覧をモーダルで開く
    $all("[data-covoff]", el("corpus-results")).forEach(function (b) {
      b.addEventListener("click", openCovOffDetail);
    });
  }

  function openCovOffDetail() {
    var words = state.covOffList || [];
    el("level-detail-title").innerHTML = '<span class="level-badge" style="background:#cbd5e1;color:#334155">その他（リスト外）</span> ' +
      words.length + " 語（" + esc(state.covListName || "") + "）";
    var body = '<div class="table-wrap"><table class="data freq-table"><thead><tr><th>#</th><th>語</th><th>頻度</th></tr></thead><tbody>';
    if (!words.length) body += '<tr><td colspan="3" class="hint">該当する語はありません。</td></tr>';
    words.forEach(function (w, i) {
      body += "<tr><td class='num'>" + (i + 1) + "</td><td><strong>" + esc(w.word) + "</strong></td><td class='num'>" + w.count + "</td></tr>";
    });
    body += "</tbody></table></div>";
    el("level-detail-body").innerHTML = body;
    UI.openModal(el("level-detail-modal"));
  }

  // CEFR レベルごとの色（A1=易→C2=難）
  var LEVEL_COLORS = {
    A1: "#34d399", A2: "#10b981", B1: "#3b82f6", B2: "#6366f1",
    C1: "#a855f7", C2: "#ec4899", off: "#cbd5e1"
  };
  function renderLevelSection(s, listName) {
    var inTok = s.tokenInLevel || 0;
    var h = '<div class="card"><div class="card-head"><h3><i class="fa-solid fa-layer-group ic"></i> 語彙レベル分析: ' +
      esc(listName) + "</h3><span class=\"spacer\"></span><span class=\"hint\">タップで各レベルの語一覧</span></div>" +
      '<div class="grid-2"><div><canvas id="level-chart" height="200"></canvas></div>' +
      '<div class="stat-grid">' +
      stat((s.tokenTotal ? (inTok / s.tokenTotal * 100) : 0).toFixed(1) + "%", "リスト収録率（延べ）") +
      stat(inTok, "リスト内 (延べ)") +
      stat(s.tokenOff, "リスト外 (延べ)") +
      stat(s.offTypes, "リスト外 異なり語") +
      "</div></div>";
    // レベル別テーブル（延べ語比率つき・行タップで詳細）
    h += '<div class="table-wrap" style="margin-top:14px"><table class="data freq-table"><thead><tr>' +
      "<th>レベル</th><th>延べ語</th><th>異なり語</th><th>延べ比率</th><th>分布</th></tr></thead><tbody>";
    s.perLevel.forEach(function (lv) {
      var pct = s.tokenTotal ? (lv.tokens / s.tokenTotal * 100) : 0;
      h += '<tr class="level-row" data-level="' + esc(lv.level) + '" style="cursor:pointer">' +
        '<td><span class="level-badge" style="background:' + LEVEL_COLORS[lv.level] + '">' + esc(lv.level) + "</span></td>" +
        "<td class='num'>" + lv.tokens + "</td><td class='num'>" + lv.types + "</td>" +
        "<td class='num'>" + pct.toFixed(1) + "%</td>" +
        '<td><div class="bar-track"><div class="bar" style="width:' + Math.max(2, pct) + "%;background:" + LEVEL_COLORS[lv.level] + '"></div></div></td></tr>';
    });
    var offPct = s.tokenTotal ? (s.tokenOff / s.tokenTotal * 100) : 0;
    h += '<tr class="level-row" data-level="off" style="cursor:pointer">' +
      '<td><span class="level-badge" style="background:' + LEVEL_COLORS.off + ';color:#334155">リスト外</span></td>' +
      "<td class='num'>" + s.tokenOff + "</td><td class='num'>" + s.offTypes + "</td>" +
      "<td class='num'>" + offPct.toFixed(1) + "%</td>" +
      '<td><div class="bar-track"><div class="bar" style="width:' + Math.max(2, offPct) + "%;background:" + LEVEL_COLORS.off + '"></div></div></td></tr>';
    h += "</tbody></table></div></div>";
    return h;
  }

  function openLevelDetail(level) {
    var s = state.levelStats; if (!s) return;
    var words, title;
    if (level === "off") {
      words = s.off;
      title = "リスト外の語（" + esc(state.levelListName || "") + "）";
    } else {
      var lv = null;
      s.perLevel.forEach(function (p) { if (p.level === level) lv = p; });
      words = lv ? lv.words : [];
      title = level + " の語（" + esc(state.levelListName || "") + "）";
    }
    el("level-detail-title").innerHTML = '<span class="level-badge" style="background:' +
      (LEVEL_COLORS[level] || LEVEL_COLORS.off) + (level === "off" ? ";color:#334155" : "") + '">' +
      (level === "off" ? "リスト外" : esc(level)) + "</span> " + (words.length) + " 語";
    var body = '<div class="table-wrap"><table class="data freq-table"><thead><tr><th>#</th><th>語</th><th>頻度</th></tr></thead><tbody>';
    if (!words.length) body += '<tr><td colspan="3" class="hint">該当する語はありません。</td></tr>';
    words.forEach(function (w, i) {
      body += "<tr><td class='num'>" + (i + 1) + "</td><td><strong>" + esc(w.word) + "</strong></td><td class='num'>" + w.count + "</td></tr>";
    });
    body += "</tbody></table></div>";
    el("level-detail-body").innerHTML = body;
    UI.openModal(el("level-detail-modal"));
  }

  function drawLevelChart(s) {
    var ctx = el("level-chart"); if (!ctx || !global.Chart) return;
    var labels = [], data = [], colors = [];
    s.perLevel.forEach(function (lv) {
      if (lv.tokens > 0) { labels.push(lv.level); data.push(lv.tokens); colors.push(LEVEL_COLORS[lv.level]); }
    });
    if (s.tokenOff > 0) { labels.push("リスト外"); data.push(s.tokenOff); colors.push(LEVEL_COLORS.off); }
    state.charts.level = new Chart(ctx, {
      type: "doughnut",
      data: { labels: labels, datasets: [{ data: data, backgroundColor: colors }] },
      options: { plugins: { legend: { position: "bottom" } } }
    });
  }

  function stat(n, k) { return '<div class="stat"><div class="n">' + esc(n) + '</div><div class="k">' + esc(k) + "</div></div>"; }
  function ngramTable(title, list) {
    var h = '<div><div class="exam-section-title" style="font-family:var(--sans)">' + esc(title) + "</div>" +
      '<div class="table-wrap"><table class="data freq-table" style="min-width:auto"><tbody>';
    if (!list.length) h += '<tr><td class="hint">繰り返し出現する連語はありません。</td></tr>';
    list.slice(0, 15).forEach(function (g) {
      h += "<tr><td>" + esc(g.gram) + "</td><td class='num'>" + g.count + "</td></tr>";
    });
    h += "</tbody></table></div></div>";
    return h;
  }

  function destroyCharts() {
    Object.keys(state.charts).forEach(function (k) { if (state.charts[k]) state.charts[k].destroy(); });
    state.charts = {};
  }
  function drawFreqChart(top) {
    var ctx = el("freq-chart"); if (!ctx || !global.Chart) return;
    var d = top.slice(0, 15);
    state.charts.freq = new Chart(ctx, {
      type: "bar",
      data: { labels: d.map(function (x) { return x.word; }),
        datasets: [{ label: "頻度", data: d.map(function (x) { return x.count; }),
          backgroundColor: "rgba(5,150,105,.75)", borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });
  }
  function drawCovChart(cov) {
    var ctx = el("cov-chart"); if (!ctx || !global.Chart) return;
    state.charts.cov = new Chart(ctx, {
      type: "doughnut",
      data: { labels: ["見出し語", "派生語", "その他"],
        datasets: [{ data: [cov.tokenHead, cov.tokenDerived, cov.tokenTotal - cov.tokenInList],
          backgroundColor: ["rgba(5,150,105,.85)", "rgba(16,185,129,.45)", "rgba(37,99,235,.2)"] }] },
      options: { plugins: { legend: { position: "bottom" } } }
    });
  }

  // Cloud PDF harness uses the same rendering code as ordinary print, only
  // inside a fresh isolated document carrying the explicit headless marker.
  // No browser print dialog, account settings, or device routing is touched.
  if (document.documentElement?.hasAttribute?.("data-exam-headless")) {
    window.ExamHeadlessPrint = {
      prepare: async function(bundle, profile) {
        if (!bundle || !bundle.exam || !Array.isArray(bundle.exam.questions) ||
            ["booklet", "instructor"].indexOf(bundle.mode) < 0 ||
            !window.PrintSettings || !PrintSettings.valid(profile)) throw Error("Invalid print bundle/profile");
        var exam = Object.assign({}, bundle.exam, {kind: "exam", duration: bundle.print.duration});
        var c = profile.controls;
        Store.setPrintFontSize(c.fontsize || "md");
        Store.setPrintLineHeight(c.lineheight || "3");
        if (bundle.content_font === "kosugi") document.documentElement.setAttribute("data-exam-font", "kosugi");
        // The mode is mandatory. Explicit profile flags cannot accidentally
        // expose translation in a student booklet or questions in the guide.
        var opts = {
          headless: true, headlessAnswerTitle: bundle.mode === "booklet" ? "解答" : "解答・解説", side: bundle.mode === "instructor" ? "answer" : undefined,
          cover: c.cover === undefined ? bundle.mode === "booklet" : c.cover,
          duration: c.duration !== false, nameField: !!c["name-field"],
          pageNumbers: c["page-numbers"] !== false, pageNumberStyle: c["page-number-style"] || "plain",
          answerLeft: bundle.mode === "booklet" && c["answer-left"] !== false,
          hideLabels: !!c["hide-labels"], qBreakQ: !!c["qbreak-q"], qBreakA: !!c["qbreak-a"],
          sBreakQ: !!c["sbreak-q"], sBreakA: !!c["sbreak-a"],
          hideHeadQ: !!c["hide-head-q"], hideHeadA: !!c["hide-head-a"],
          qSubtitle: !!c.qsubtitle, renumber: !!c.renumber,
          lineNumbers: !!(c.linenum || c["line-refs"]), lineReferences: !!c["line-refs"],
          questionExamBreak: !!c["question-exam-break"], answerExamBreak: !!c["answer-exam-break"],
          optimizeFootnotes: !!c["optimize-footnotes"], optimizeAnswers: !!c["optimize-answers"],
          compactCommentary: !!c["compact-commentary"], optimizeChoices: !!c["optimize-choices"],
          writingLines: Number(c["writing-lines"] || 10), writingSpace: !!c["writing-space"], grayscale: !!c.grayscale
        };
        state.printQSel = {};
        var expected = [], warnings = [];
        exam.questions = exam.questions.map(function(q) {
          return Object.assign({}, q, {exam_id: exam.id, _ctx: {year: exam.year, university_name: exam.university_name, schedule: exam.schedule}});
        });
        var sections = {};
        exam.questions.forEach(function(q, i) {
          var present = [];
          questionSections(q, opts.renumber).forEach(function(s) {
            var answer = isAnswerSide(s.type), isAnswer = /^(?:解答|答|解答例|正答|答案)$/.test(s.type);
            var include = bundle.mode === "booklet" ? (!answer || isAnswer) : answer;
            // Mode contract takes precedence over remembered section switches.
            sections[s.type] = include;
            if (include && s.text && s.text.trim()) {
              present.push(s.type);
              var result = Markup.render(s.text, markupOpts(s.type, q.problem_text));
              if (result.warnings.length) warnings.push({question_number:q.question_number,field:s.type,count:result.warnings.length});
            }
          });
          if (!present.some(function(s){ return /^(?:解答|答|解答例|正答|答案)$/.test(s); })) warnings.push({question_number:q.question_number,missing:"解答"});
          if (bundle.mode === "instructor") {
            if (present.indexOf("解説") < 0) warnings.push({question_number:q.question_number,missing:"解説"});
            if (/長文/.test(q.category || "") && !present.some(function(s){return /全訳|和訳/.test(s);})) warnings.push({question_number:q.question_number,missing:"全訳"});
          }
          if (bundle.mode==="booklet" && !present.some(function(s){return !isAnswerSide(s);})) warnings.push({question_number:q.question_number,missing:"問題"});
          expected.push({number:q.question_number,label:printQHeading(q,i+1,opts),sections:present});
        });
        Object.keys(sections).forEach(function(s){Store.setPrintSection(s,sections[s]);});
        var area=el("print-area") || create("div",{id:"print-area"});
        if (!area.isConnected) document.body.appendChild(area);
        area.className="print-out "+printDocClasses(opts);
        area.innerHTML=buildPrintHtml(exam,opts,false);
        if (bundle.mode==="instructor" && !opts.cover) {
          var title=document.createElement("h2");
          title.className="print-exam-head";
          title.style.cssText="margin:0 0 9pt;font-size:12pt;color:#000;border-bottom:0;padding:0";
          title.textContent=printExamLabel(exam)+"　指導用";
          area.querySelector(".print-part-a")?.prepend(title);
        }
        if (!area.querySelector(".print-q")) throw Error("No printable major");
        await document.fonts.ready;
        await Promise.all($all("img",area).map(function(img){return img.decode ? img.decode().catch(function(){}) : Promise.resolve();}));
        var failedImages=$all("img",area).filter(function(img){return !img.complete || img.naturalWidth===0;}).length;
        alignPrintQuestionBadges(area);
        if(opts.optimizeChoices) optimizePrintChoices(area,true);
        if(opts.optimizeAnswers || area.querySelector(".exam-answer-narrative-layout")) layoutPrintAnswerGroups(area,true);
        if(opts.lineNumbers) applyPrintLineNumbers(area,true);
        // Use the shared Paged.js path even for an unnumbered PDF: only the
        // final paginated document can be checked for split/isolated headings.
        var sourceFields=$all(".print-field",area).map(function(f,i){f.setAttribute("data-headless-field-id",String(i));return String(i);});
        var sourceMajors=$all(".print-q-head",area).map(function(f){return f.textContent;});
        var sourceText=area.textContent.replace(/\s+/g,"");
        var frame=await PrintBooklet.prepare(area,opts);
        var doc=frame.contentDocument;
        await doc.fonts.ready;
        var pages=Array.from(doc.querySelectorAll(".pagedjs_page"));
        var reportPages=pages.map(function(p,index){
          var content=p.querySelector(".pagedjs_page_content"), bounds=content.getBoundingClientRect();
          var overflows=0;
          content.querySelectorAll(".exam-doc .blk,.exam-doc table,.exam-doc img,.print-answer-item,.exam-dialogue-speech,.exam-chat-bubble,.exam-chat-meta").forEach(function(n){
            if (!n.getClientRects().length) return;
            var r=n.getBoundingClientRect();
            if(r.right>bounds.right+2 || r.left<bounds.left-2 || r.bottom>bounds.bottom+2) overflows++;
          });
          var orphaned=Array.from(content.querySelectorAll(".print-q-head,[data-booklet-heading]")).filter(function(h){
            // Paged.js may leave an empty, zero-height fragment of a heading
            // on the previous page. Its visible continuation is not orphaned.
            if (!h.textContent.trim() || h.getBoundingClientRect().height < 1) return false;
            var range=doc.createRange(); range.selectNodeContents(content);range.setStartAfter(h);
            var clone=range.cloneContents();
            clone.querySelectorAll(".print-q-head,.print-field-label,[data-booklet-heading],.print-linenum").forEach(function(n){n.remove();});
            return !clone.textContent.trim()&&!clone.querySelector("img,table,.print-answer-box,.print-writing-space,.mark-number");
          }).length;
          var fields=Array.from(content.querySelectorAll("[data-headless-section]")).map(function(n){return n.getAttribute("data-headless-section");});
          var fieldIds=Array.from(content.querySelectorAll("[data-headless-field-id]")).map(function(n){return n.getAttribute("data-headless-field-id");});
          return {page:index+1,blank:p.classList.contains("pagedjs_blank_page"),majors:Array.from(content.querySelectorAll(".print-q-head")).map(function(n){return n.textContent;}),
            fields:fields,field_ids:fieldIds,overflow_count:overflows,isolated_heading_count:orphaned,
            raw_tag_count:(content.textContent.match(/\[\/?(?:chat|message|dialogue|continue|question|label|ref|ipa|blank|order-slot|answer-box|paragraph)\b[^\]]*\]|\{\{(?:本文|設問|全訳|解答|解説)\}\}/g)||[]).length,
            has_answer_start:!!content.querySelector("[data-booklet-answer-start]")};
        });
        var actualText=pages.map(function(p){return p.querySelector(".pagedjs_page_content").textContent;}).join("").replace(/\s+/g,"");
        var pagedMajors=reportPages.flatMap(function(p){return p.majors;});
        var pagedFields=reportPages.flatMap(function(p){return p.field_ids;});
        var absentMajors=sourceMajors.filter(function(m){return !pagedMajors.includes(m);});
        var absentFields=sourceFields.filter(function(f){return !pagedFields.includes(f);});
        function countTextLabels(arr){return arr.reduce(function(out,m){out[m]=(out[m]||0)+1;return out;},{});}
        var expectedCounts=countTextLabels(sourceMajors), actualCounts=countTextLabels(pagedMajors);
        var droppedMajorCount=Object.keys(expectedCounts).reduce(function(n,k){return n+Math.max(0,expectedCounts[k]-(actualCounts[k]||0));},0);
        var hasRef=area.querySelector("[data-page-ref]")!==null;
        var clone=doc.documentElement.cloneNode(true);
        clone.querySelectorAll("script").forEach(function(s){s.remove();});
        return {html:"<!doctype html>"+clone.outerHTML,report:{mode:bundle.mode,expected:expected,pages:reportPages,failed_images:failedImages,warnings:warnings,
          absent_majors:absentMajors,absent_fields:absentFields,dropped_major_count:droppedMajorCount,
          source_text_length:sourceText.length,paged_text_length:actualText.length,normalized_text_equal:sourceText===actualText,has_page_references:hasRef,
          line_reference_warning_count:area.querySelectorAll(".print-line-ref-warning").length}};
      }
    };
  }

  var global = window;
  document.addEventListener("DOMContentLoaded", init);
})();
