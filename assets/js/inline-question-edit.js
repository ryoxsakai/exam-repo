(function (global) {
  "use strict";
  function install(options) {
    const node = suffix => document.getElementById("exam-inline-" + suffix);
    const root = document.getElementById("exam-modal"), view = document.getElementById("exam-modal-body");
    const [openBtn,tabs,readBtn,editBtn,panel,qSelect,field,input,preview,show,tools,status,save,latest,latestText,reload,discard] =
      ["open","tabs","read","tab","panel","question","field","text","render","preview","tools","status","save","latest","latest-text","reload","discard"].map(node);
    const toolbar=global.ExamMarkupToolbar;
    if (!openBtn || !panel || !toolbar) return null;
    const drafts = new Map();
    let owner,current,active,fields = [], editing = false, showing = false, conflict = false, busy = false, uploading = false, scroll = 0, epoch = 0;
    function admin() {
      const user = global.Auth && Auth.getCurrentUser();
      return user && Auth.usesWebSession() && user.role === "admin" ? user.uid : null;
    }
    function layout() {
      const eligible = Boolean(owner && owner === admin() && current && current.questions.length);
      tabs.hidden = !eligible; openBtn.hidden = !eligible;
      root.classList.toggle("exam-has-inline-editor",eligible);
      root.classList.toggle("exam-inline-editing",editing);
      readBtn.setAttribute("aria-pressed",String(!editing));
      editBtn.setAttribute("aria-pressed",String(editing));
      view.hidden = editing; panel.hidden = !editing;
    }
    const key = part => current.examId+":"+qSelect.value+":"+part.id;
    const url = () => "/api/exams/"+current.examId+"/questions/"+qSelect.value+"/inline-edit";
    function note(message,err) { status.textContent = message; status.classList.toggle("inline-edit-error",Boolean(err)); }
    function buttons() {
      save.disabled = busy || uploading || !active || !drafts.has(key(active)) || conflict || Boolean(active.blocked);
      field.disabled = busy || uploading || !fields.length; qSelect.disabled = busy || uploading;
      input.disabled = busy || uploading || !active || Boolean(active.blocked);
      show.disabled = uploading || !active;
      reload.disabled = busy || uploading;
      discard.disabled = busy || uploading || !active || !drafts.has(key(active));
      tools.querySelectorAll("button").forEach(b => { b.disabled=input.disabled; });
    }
    function previewMode(on) {
      showing=on; preview.hidden=!on; input.hidden=on; tools.hidden=on;
      show.textContent=on ? "タグ入力へ戻る" : "表示を確認";
      show.setAttribute("aria-pressed",String(on));
      if (on && active) preview.innerHTML=options.render(active.label,input.value);
      else preview.replaceChildren();
    }
    function failConflict(message) { conflict=true; reload.hidden=false; note(message,true); buttons(); }
    function revealPart(part) {
      active=part || null; conflict=false; latest.hidden=true; latestText.textContent="";
      reload.hidden=true; previewMode(false);
      const d=active && drafts.get(key(active));
      input.value=active ? d?.text ?? active.text : "";
      if (!active) note("編集できる欄がありません。");
      else if (active.blocked) note("本文内と専用欄の内容が異なります。従来の編集ページで確認してください。",true);
      else if (d && d.revision!==active.revision) failConflict("この欄は先に更新されました。下書きは残っています。");
      else note(d ? "未保存の下書きがあります。" : "変更した欄だけ保存します。");
      buttons();
    }
    function remember() {
      if (!active) return;
      const k=key(active), d=drafts.get(k);
      if (input.value===active.text && !conflict) drafts.delete(k);
      else drafts.set(k,{text:input.value,revision:d?.revision ?? active.revision});
      buttons();
    }
    async function load(preferred) {
      const ticket=++epoch, target=url();
      fields=[]; field.replaceChildren(); revealPart(null); note("読み込み中…");
      try {
        const r=await fetch(target,{cache:"no-store"}), data=await r.json();
        if (ticket!==epoch || !editing || owner!==admin()) return;
        if (!r.ok) throw Error(data.error || "編集欄を取得できません。");
        const labels={}; fields=data.parts;
        fields.forEach(p=>{const n=labels[p.label]=(labels[p.label]||0)+1;field.add(new Option(p.label+(n>1?" "+n:""),p.id));});
        const selected=fields.find(p=>p.id===preferred)||fields.find(p=>drafts.has(key(p)))||fields.find(p=>p.label==="本文")||fields[0];
        if (selected) field.value=selected.id;
        revealPart(selected);
      } catch(e) {
        if (ticket===epoch && editing) { note(e.message,true); reload.hidden=false; }
      }
    }
    function open() {
      if (editing || !owner || owner!==admin() || !current?.questions.length) return;
      scroll=view.scrollTop; qSelect.replaceChildren();
      current.questions.forEach(q=>qSelect.add(new Option("大問"+q.label,q.number)));
      qSelect.parentElement.hidden=current.questions.length===1;
      editing=true; layout(); editBtn.focus({preventScroll:true}); panel.scrollTop=0; void load();
    }
    function close(focus) {
      editing=false; active=null; ++epoch; layout();
      if (focus) {readBtn.focus({preventScroll:true});view.scrollTop=scroll;}
    }
    openBtn.addEventListener("click",open); editBtn.addEventListener("click",open);
    readBtn.addEventListener("click",()=>{if (!busy && !uploading) close(true);});
    qSelect.addEventListener("change",()=>void load());
    field.addEventListener("change",()=>revealPart(fields.find(p=>p.id===field.value)));
    input.addEventListener("input",()=>{remember();if (!conflict && active) note(drafts.has(key(active))?"未保存":"変更した欄だけ保存します。");});
    show.addEventListener("click",()=>{previewMode(!showing);if (!showing) input.focus();});
    reload.addEventListener("click",async ()=>{
      await load(active?.id);
      if (active && conflict) {latestText.textContent=active.text;latest.hidden=false;latest.open=true;}
    });
    discard.addEventListener("click",()=>{
      if (active && confirm("この欄の下書きを破棄しますか？")) {drafts.delete(key(active));revealPart(active);}
    });
    function toolButton(label,title,id) {
      const button=document.createElement("button");
      button.type="button"; button.className="btn"; button.textContent=label; button.title=title;
      button.dataset.inlineTag=id; button.disabled=true;
      return button;
    }
    const common=["下線","空所","問","子問","マーク番号","選択"];
    const rank=label=>common.includes(label) ? common.indexOf(label) : common.length;
    const snippets=toolbar.definitions.map((d,i)=>({d,i})).sort((a,b)=>rank(a.d.l)-rank(b.d.l));
    tools.replaceChildren(
      ...snippets.map(({d,i})=>toolButton(d.l,d.t || (d.b.trim()+(d.a || "").trim()),String(i))),
      toolButton("画像を選ぶ","画像をアップロードして挿入","upload")
    );
    // マウスでボタンを押しても選択を維持。タッチの横スワイプや Tab/Enter は妨げない。
    tools.addEventListener("mousedown",e=>{
      if (e.target.closest("[data-inline-tag]") && document.activeElement===input) e.preventDefault();
    });
    tools.addEventListener("click",e=>{
      const button=e.target.closest("[data-inline-tag]");
      if (!button || input.disabled) return;
      const id=button.dataset.inlineTag;
      if (id!=="upload") {
        if (!toolbar.insert(input,toolbar.definitions[Number(id)])) note("文字数の上限を超えます。",true);
        return;
      }
      if (owner!==admin()) return;
      const part=active,ticket=epoch,range={start:input.selectionStart,end:input.selectionEnd};
      toolbar.pickImage(async file=>{
        if (ticket!==epoch || part!==active || showing || owner!==admin() || busy || uploading) return;
        uploading=true; buttons(); note("画像をアップロード中…");
        let snippet, error;
        try { snippet=toolbar.imageSnippet((await global.Api.uploadImage(file)).path); }
        catch(e) { error=e.message || "画像をアップロードできませんでした。"; }
        finally {uploading=false; if (editing) buttons();}
        if (!editing || ticket!==epoch || active!==part || owner!==admin()) return;
        if (error) return note(error,true);
        if (!toolbar.insert(input,snippet,range)) note("文字数の上限を超えます。",true);
      });
    });
    save.addEventListener("click",async ()=>{
      if (save.disabled || owner!==admin()) return;
      const k=key(active), draft=drafts.get(k), id=active.id, ticket=epoch, expected=current.key;
      busy=true;note("保存中…");buttons();
      try {
        const r=await fetch(url(),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,...draft})});
        const data=await r.json();
        if (r.ok && data.part) {if (drafts.get(k)===draft) drafts.delete(k);options.refresh(expected);}
        if (ticket!==epoch || !editing || owner!==admin()) return;
        if (r.status===409) return failConflict(data.error);
        if (!r.ok || !data.part) throw Error(data.error || "保存に失敗しました。");
        const keepPreview=showing;
        fields=fields.map(p=>p.id===id?data.part:p);
        revealPart(data.part); if (keepPreview) previewMode(true);
        note("保存しました。");
      } catch(e) {if (ticket===epoch && editing) {note(e.message,true);reload.hidden=false;}}
      finally {busy=false;if (editing) buttons();}
    });
    root.addEventListener("mousedown",e=>{if (e.target===root) close(false);});
    root.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>close(false)));
    global.addEventListener("beforeunload",e=>{if (drafts.size) {e.preventDefault();e.returnValue="";}});
    function setOwner() {
      const next=admin();
      if (owner!==next) {close(false);drafts.clear();input.value="";latestText.textContent="";previewMode(false);}
      owner=next;layout();
    }
    setOwner();
    return {present(state){if (current?.key!==state.key) close(false);current=state;layout();},
      reset(){close(false);current=null;layout();},setOwner};
  }
  global.ExamInlineEditor={install};
})(window);
