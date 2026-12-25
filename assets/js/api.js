/* =====================================================================
   api.js — Cloudflare Worker API クライアント
   Worker URL は Store(localStorage) から取得。
   ===================================================================== */
(function (global) {
  "use strict";

  function base() {
    var b = Store.getWorkerUrl();
    if (!b) throw new Error("Worker URL が未設定です。設定ページ →「接続設定」で Worker URL を入力・保存してください。");
    return b;
  }

  async function call(path, options) {
    var url = base() + path;
    var settings = Object.assign({ headers: { "Content-Type": "application/json" } }, options || {});
    if (window.Auth && Auth.usesWebSession && Auth.usesWebSession()) {
      var headers = new Headers(settings.headers);
      headers.delete("Authorization");
      settings.headers = headers;
    }
    var canRetry = (settings.method || "GET").toUpperCase() === "GET";
    for (var attempt = 0; ; attempt++) {
      var res;
      try { res = await fetch(url, settings); }
      catch (e) { throw new Error("通信に失敗しました（Worker URL や CORS 設定を確認してください）。"); }
      if (res.ok) return res.json();
      if (res.status === 401 && window.Auth && Auth.usesWebSession && Auth.usesWebSession()) {
        location.replace('/access/?login=expired');
        throw new Error('もう一度ログインしてください。');
      }
      var data = {};
      try { data = await res.json(); } catch (e) {}
      var message = data.message || data.error || ("APIエラー " + res.status);
      var busy = res.status === 503 || res.status === 429 ||
        (res.status === 500 && /D1 DB is overloaded|Requests queued for too long|SQLITE_BUSY|database is locked/i.test(message));
      if (!canRetry || !busy || attempt >= 2) throw new Error(message);
      await new Promise(function (resolve) { setTimeout(resolve, 1000 * Math.pow(2, attempt) + Math.random() * 250); });
    }
  }

  function qs(params) {
    var q = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== "") q.set(k, params[k]);
    });
    var s = q.toString();
    return s ? "?" + s : "";
  }

  var Api = {
    favoritePrintProfile: async function (folderId, data) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("印刷設定の保存・読込にはGoogleログインが必要です。");
      return call("/api/favorite-print-profiles/" + encodeURIComponent(folderId || 0), {
        method: data ? "PUT" : "GET",
        headers: {"Content-Type":"application/json", "Authorization":"Bearer " + token},
        ...(data ? {body:JSON.stringify(data)} : {})
      });
    },
    printSets: async function (id, data) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("印刷セットの保存・読込にはGoogleログインが必要です。");
      return call("/api/print-sets" + (id ? "/" + encodeURIComponent(id) : ""), {
        method: data ? (id && id !== "reorder" ? "PUT" : "POST") : "GET",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        ...(data ? {body: JSON.stringify(data)} : {})
      });
    },
    getConfig:        function () { return call("/api/config"); },
    updateConfig:     function (data) { return call("/api/config", { method: "PUT", body: JSON.stringify(data) }); },
    getUniversities:  function () { return call("/api/universities"); },
    getUniversityIndex: function (id) { return call("/api/university-index/" + id); },
    updateUniversity: function (id, name, reading, abbreviation) {
      var b = { name: name, reading: reading || "" };
      if (abbreviation !== undefined) b.abbreviation = abbreviation || "";
      return call("/api/universities/" + id, { method: "PUT", body: JSON.stringify(b) });
    },
    deleteUniversity: function (id) { return call("/api/universities/" + id, { method: "DELETE" }); },
    getExams:         function (p) { return call("/api/exams" + qs(p)); },
    getExam:          function (id) { return call("/api/exams/" + id); },
    getDurationEvidence: function (id) { return call("/api/print-duration-evidence" + qs({exam_id:id})); },
    exportDurationCsv: function () { return call("/api/print-duration-evidence/csv"); },
    previewDurationCsv: function (csv) { return call("/api/print-duration-evidence/preview", {method:"POST",body:JSON.stringify({csv:csv})}); },
    applyDurationCsv: function (csv, hash) { return call("/api/print-duration-evidence/apply", {method:"POST",body:JSON.stringify({csv:csv,proposal_hash:hash,confirm:true})}); },
    getPrintDuration: function (id) { return call("/api/exams/" + id + "/print-duration"); },
    getUniversityPrintDuration: function (id) { return call("/api/universities/" + id + "/print-duration"); },
    saveUniversityPrintDurationDetails: function (id, data) { return call("/api/universities/" + id + "/print-duration", {method: "PUT", body: JSON.stringify(data)}); },
    saveUniversityPrintDuration: function (id, minutes, combined) { return call("/api/universities/" + id + "/print-duration", { method: "PUT", body: JSON.stringify(Object.assign({university_minutes: minutes}, typeof combined === "boolean" ? {combined: combined} : {})) }); },
    savePrintDuration: function (id, data) { return call("/api/exams/" + id + "/print-duration", { method: "PUT", body: JSON.stringify(data) }); },
    createExam:       function (d) { return call("/api/exams", { method: "POST", body: JSON.stringify(d) }); },
    updateExam:       function (id, d) { return call("/api/exams/" + id, { method: "PUT", body: JSON.stringify(d) }); },
    deleteExam:       function (id) { return call("/api/exams/" + id, { method: "DELETE" }); },
    deleteQuestion:   function (examId, qnum) { return call("/api/questions/" + examId + "/" + qnum, { method: "DELETE" }); },
    search:           function (p) { return call("/api/search" + qs(p)); },
    getCorpus:        function () { return call("/api/corpus"); },
    // 画像を R2 へアップロード（生バイトを送信）。{ key, path } を返す。
    uploadImage:      async function (file) {
      var b = base();
      var res;
      try {
        res = await fetch(b + "/api/upload", {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file
        });
      } catch (e) { throw new Error("アップロードに失敗しました（通信エラー）。"); }
      if (!res.ok) {
        var data = {};
        try { data = await res.json(); } catch (e) {}
        throw new Error(data.error || data.message || ("アップロード失敗 " + res.status));
      }
      return res.json();
    },
    // 画像の表示用フルURL（保存された path から組み立て）
    imageUrl:         function (path) { return base().replace(/\/+$/, "") + path; },
    // PDF取り込み：SSE でフェーズを逐次受信。onEvent({phase, ...}) を都度呼ぶ。
    // 戻り値の Promise はストリーム終了時に解決（ネットワーク失敗時は reject）。
    ingestPdfStream:  function (d, apiKey, onEvent) {
      var b;
      try { b = base(); } catch (e) { return Promise.reject(e); }
      return fetch(b + "/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-anthropic-key": apiKey || "" },
        body: JSON.stringify(d)
      }).catch(function () {
        throw new Error("通信に失敗しました（Worker URL や CORS 設定を確認してください）。");
      }).then(function (res) {
        var ct = res.headers.get("Content-Type") || "";
        if (ct.indexOf("text/event-stream") < 0 || !res.body) {
          // SSE でない（バリデーション 400 等）→ JSON エラーとして処理
          return res.json().catch(function () { return {}; }).then(function (data) {
            throw new Error(data.message || data.error || ("APIエラー " + res.status));
          });
        }
        var reader = res.body.getReader();
        var dec = new TextDecoder();
        var buf = "";
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) return;
            buf += dec.decode(r.value, { stream: true });
            var parts = buf.split("\n\n");
            buf = parts.pop();
            parts.forEach(function (chunk) {
              var lines = chunk.split("\n");
              for (var i = 0; i < lines.length; i++) {
                if (lines[i].indexOf("data:") === 0) {
                  var s = lines[i].slice(5).trim();
                  if (s) { try { onEvent(JSON.parse(s)); } catch (e) {} }
                }
              }
            });
            return pump();
          });
        }
        return pump();
      });
    },
    // Anthropic API キーの疎通確認。成功で {ok:true, model}、失敗時は reject。
    testAnthropic:    function (apiKey) {
      var b;
      try { b = base(); } catch (e) { return Promise.reject(e); }
      return fetch(b + "/api/anthropic-test", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-anthropic-key": apiKey || "" }
      }).catch(function () {
        throw new Error("通信に失敗しました（Worker URL や CORS 設定を確認してください）。");
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.message || data.error || ("APIエラー " + res.status));
          return data;
        });
      });
    },
    // 登録データの一括置換。dryRun=true で件数のみ取得。
    replaceRegistered: function (rules, dryRun) {
      return call("/api/replace", { method: "POST", body: JSON.stringify({ rules: rules, dryRun: !!dryRun }) });
    },
    // 外部LLM取り込み用プロンプト（{ prompt } を返す）。
    // universityName を渡すとその大学の注意点がプロンプトに追記される。
    getIngestPrompt:  function (universityName) { return call("/api/ingest-prompt" + qs({ universityName: universityName })); },
    getWordLists:     function (type) { return call("/api/wordlists" + qs({ type: type })); },
    createWordList:   function (d) { return call("/api/wordlists", { method: "POST", body: JSON.stringify(d) }); },
    updateWordList:   function (id, d) { return call("/api/wordlists/" + id, { method: "PUT", body: JSON.stringify(d) }); },
    deleteWordList:   function (id) { return call("/api/wordlists/" + id, { method: "DELETE" }); },
    testConnection:   function () { return call("/api/universities"); },
    // お気に入り（Googleログイン必須。Auth の ID トークンを Authorization ヘッダで送る）
    getFavorites:     async function () {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorites", { headers: { "Authorization": "Bearer " + token } });
    },
    addFavorite:      async function (examId, questionNumber, folderId) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ examId: examId, questionNumber: questionNumber, folderId: folderId })
      });
    },
    removeFavorite:   async function (examId, questionNumber) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorites/" + examId + "/" + questionNumber, {
        method: "DELETE",
        headers: { "Authorization": "Bearer " + token }
      });
    },
    copyFavorite:     async function (examId, questionNumber, folderId) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-copies", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ examId: examId, questionNumber: questionNumber, folderId: folderId })
      });
    },
    removeFavoriteCopy: async function (copyId) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-copies/" + copyId, {
        method: "DELETE",
        headers: { "Authorization": "Bearer " + token }
      });
    },
    // お気に入りフォルダ／セクション（フォルダ分け・階層化・並べ替え）。
    // kind: "folder"（既定。中に要素を入れられる）/ "section"（中身を持たない見出し）。
    // 改名・削除・並べ替えはどちらも同じエンドポイントを共有する。
    createFavoriteFolder: async function (name, parentId, kind) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-folders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({
          name: name,
          parentId: parentId == null ? null : parentId,
          kind: kind === "section" ? "section" : "folder"
        })
      });
    },
    renameFavoriteFolder: async function (id, name) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-folders/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ name: name })
      });
    },
    deleteFavoriteFolder: async function (id) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-folders/" + id, {
        method: "DELETE",
        headers: { "Authorization": "Bearer " + token }
      });
    },
    // items: [{type:"folder"|"section", id} | {type:"favorite", entryId}]（並べ替え後の順序）
    reorderFavorites: async function (parentId, items) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/favorite-folders/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ parentId: parentId == null ? null : parentId, items: items })
      });
    },
    // ユーザー設定（Googleログイン必須。現状はタブ並び順のみ。端末をまたいで同期する）
    getUserSettings:  async function () {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/user-settings", { headers: { "Authorization": "Bearer " + token } });
    },
    updateUserSettings: async function (data) {
      var token = await Auth.getIdToken();
      if (!token) throw new Error("ログインが必要です。");
      return call("/api/user-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify(data)
      });
    }
  };

  global.Api = Api;
})(window);
