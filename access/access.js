(function(){
  "use strict";
  const e=id=>document.getElementById(id);
  const status=e('message');
  const login=new URL(location.href).searchParams.get('login');
  const labels={admin:'管理者（閲覧・編集）',editor:'閲覧・編集',viewer:'閲覧'};
  const messages={denied:'このアカウントには利用許可がありません。管理者にご確認ください。',invalid:'ログイン操作が期限切れです。もう一度お試しください。',error:'Googleログインを完了できませんでした。もう一度お試しください。',expired:'ログインの有効期限が切れました。',readonly:'編集には管理者の許可が必要です。',unavailable:'Googleログインに接続できませんでした。'};
  async function call(path,body){
    const opts={cache:'no-store',signal:AbortSignal.timeout(12000)};
    if(body!==undefined)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const r=await fetch('/api/auth/'+path,opts);
    const j=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(j.error||'Examに接続できませんでした。');
    return j;
  }
  async function members(){
    const {members}=await call('members');
    e('members').replaceChildren(...members.map(row=>{
      const li=document.createElement('li'),text=document.createElement('span');
      text.textContent=row.email+'　'+labels[row.role];li.append(text);
      if(row.role!=='admin'){
        const remove=document.createElement('button');
        remove.type='button';remove.textContent='許可を解除';
        remove.addEventListener('click',async()=>{
          remove.disabled=true;
          try {await call('members',{email:row.email,role:'revoke'}); await members();status.textContent='利用許可を解除しました。';}
          catch(error){status.textContent=error.message;remove.disabled=false;}
        });
        li.append(remove);
      }
      return li;
    }));
  }
  e('member-form').addEventListener('submit',async event=>{
    event.preventDefault();const button=e('member-form').querySelector('button');button.disabled=true;
    try{
      await call('members',{email:e('email').value,role:e('role').value});
      e('member-form').reset();await members();status.textContent='利用許可を保存しました。';
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  function script(src){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=reject;document.head.append(s);});}
  e('bridge').addEventListener('click',async()=>{
    const b=e('bridge'); b.disabled=true;
    try{
      if(!window.Auth){
        await script('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
        await script('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
        await script('/assets/js/auth.js?v=20261214-google-pilot');
        Auth.init();
      }
      // Firebase restores persisted login asynchronously. The legacy
      // application's callback also fires immediately with an empty placeholder.
      const user=await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{off();reject(Error('従来版のログイン確認がタイムアウトしました。'));},8000);
        const off=firebase.auth().onAuthStateChanged(current=>{
          clearTimeout(timeout);off();resolve(current);
        },error=>{clearTimeout(timeout);off();reject(error);});
      });
      if(!user){status.textContent='このブラウザで従来版に同じGoogleアカウントでログインしてから、戻ってお試しください。';return;}
      const token=await user.getIdToken(true);
      if(!token)throw Error('従来版で再ログインしてください。');
      await call('link-legacy',{token});
      status.textContent='既存のお気に入りと印刷セットを引き継ぎました。';b.hidden=true;e('bridge-description').hidden=true;
    }catch(error){status.textContent=error.message;}
    finally{b.disabled=false;}
  });
  let clearPrintCode;
  async function devices(){
    const {devices}=await call('print-device');
    e('print-devices').replaceChildren(...devices.map(d=>{
      const li=document.createElement('li'), text=document.createElement('span'), revoke=document.createElement('button');
      text.textContent='過去問印刷 • '+new Date(d.created*1000).toLocaleDateString('ja-JP')+'に接続';
      revoke.type='button';revoke.textContent='接続を解除';
      revoke.addEventListener('click',async()=>{
        revoke.disabled=true;
        try{await call('print-device/revoke',{id:d.id});await devices();status.textContent='Macの接続を解除しました。';}
        catch(error){status.textContent=error.message;revoke.disabled=false;}
      });
      li.append(text,revoke);return li;
    }));
  }
  e('print-client').addEventListener('toggle',()=>{
    if(e('print-client').open)devices().catch(error=>{status.textContent=error.message;});
  });
  e('issue-print-code').addEventListener('click',async()=>{
    const b=e('issue-print-code');b.disabled=true;
    try{
      const {code}=await call('print-device/pair',{});
      e('print-code').value=code;e('print-code-display').hidden=false;
      clearTimeout(clearPrintCode);
      clearPrintCode=setTimeout(()=>{e('print-code').value='';e('print-code-display').hidden=true;},600000);
      status.textContent='このコードをMacの「過去問印刷」の接続画面に入力してください。';
    } catch(error){status.textContent=error.message;} finally {b.disabled=false;}
  });
  e('copy-print-code').addEventListener('click',async()=>{
    try {await navigator.clipboard.writeText(e('print-code').value);status.textContent='接続コードをコピーしました。';}
    catch {e('print-code').select();status.textContent='接続コードを選択しました。';}
  });
  e('old').addEventListener('click',()=>{try{sessionStorage.removeItem('exam-google');}catch(_){}});
  call('status').then(async info=>{
    e('old').hidden=info.mode==='required';
    if(!info.configured){status.textContent='新しいGoogleログインは準備中です。';return;}
    if(!info.user){e('login').hidden=false;status.textContent=messages[login]||'続けるには Google でログインしてください。';return;}
    const u=info.user;
    status.textContent=messages[login]||'ログイン済みです。';
    e('account').hidden=false;
    e('identity').textContent=u.email+'　'+labels[u.role];
    e('edit').hidden=u.role==='viewer';
    e('bridge').hidden=e('bridge-description').hidden=!u.uid.startsWith('google:');
    if(u.role==='admin'){e('admin').hidden=false;await members();}
  }).catch(error=>{status.textContent=error.message;});
})();
