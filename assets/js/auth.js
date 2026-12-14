/* Exam web OAuth session and the temporary Firebase migration bridge. */
(function (global) {
  "use strict";

  var firebaseConfig = {
    apiKey: "AIzaSyDr4ujQOf-CFboo5S1vOhARXxV291X0Ojc",
    authDomain: "todo-tracker-25501.firebaseapp.com",
    projectId: "todo-tracker-25501",
    storageBucket: "todo-tracker-25501.firebasestorage.app",
    messagingSenderId: "1065503949697",
    appId: "1:1065503949697:web:f90cb340d4df3b4c5cde80"
  };

  var google = false;
  var inited = false;
  var pilotParameter = 'exam-google';
  function onExamOrigin() { return location.origin === 'https://exam.lrnr.jp'; }
  function activePilot() {
    var explicit = new URL(location.href).searchParams.get(pilotParameter) === '1';
    try { return explicit || sessionStorage.getItem(pilotParameter) === '1'; } catch (_) { return explicit; }
  }
  async function prepare() {
    if (!onExamOrigin()) return true;
    var pilot = activePilot();
    var status;
    try {
      var r = await fetch('/api/auth/status', {cache:'no-store',signal:AbortSignal.timeout(4500)});
      if (!r.ok) throw new Error();
      status = await r.json();
    } catch (_) {
      if (pilot) location.replace('/access/?login=unavailable');
      return !pilot;
    }
    if (status.mode !== 'required' && !pilot) return true;
    if (!status.user) { location.replace('/access/'); return false; }
    if (location.pathname.indexOf('/setting') === 0 && status.user.role === 'viewer') {
      location.replace('/access/?login=readonly'); return false;
    }
    google = true;
    inited = true;
    currentUser = status.user;
    try { sessionStorage.setItem(pilotParameter, '1'); } catch (_) {}
    return true;
  }
  var currentUser = null;
  var listeners = [];

  function available() { return typeof firebase !== "undefined"; }

  function init() {
    if (inited || !available()) return;
    inited = true;
    firebase.initializeApp(firebaseConfig);
    firebase.auth().onAuthStateChanged(function (user) {
      currentUser = user;
      listeners.forEach(function (cb) { try { cb(user); } catch (e) {} });
    });
  }

  // サインイン状態の変化を購読する。登録時点で現在の状態を1回コールバックする。
  function onChange(cb) {
    listeners.push(cb);
    if (inited) { try { cb(currentUser); } catch (e) {} }
  }

  function signIn() {
    if (google) { location.assign("/api/auth/login"); return Promise.resolve(); }
    if (!available()) return Promise.reject(new Error("Firebase SDK の読み込みに失敗しました。"));
    var provider = new firebase.auth.GoogleAuthProvider();
    return firebase.auth().signInWithPopup(provider);
  }

  async function signOut() {
    if (google) {
      const result=await fetch('/api/auth/logout',{method:'POST'});
      if(!result.ok) throw new Error('ログアウトを確認できませんでした。');
      location.replace('/access/');
      return;
    }
    if (!available()) return Promise.resolve();
    return firebase.auth().signOut();
  }

  function getCurrentUser() { return currentUser; }

  // Worker への API 呼び出しに使う ID トークン（自動更新。未ログイン時は null）
  function getIdToken(forceRefresh) {
    if (!currentUser) return Promise.resolve(null);
    if (google) return Promise.resolve("exam-cookie-session");
    return currentUser.getIdToken(!!forceRefresh).catch(function () { return null; });
  }

  global.Auth = {
    prepare: prepare,
    usesWebSession: function () { return google; },
    init: init,
    onChange: onChange,
    signIn: signIn,
    signOut: signOut,
    getCurrentUser: getCurrentUser,
    getIdToken: getIdToken
  };
})(window);
