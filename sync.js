/* WOD 365 · аккаунт и синхронизация (Supabase).
   Данные лежат в таблице docs, каждая строка привязана к user_id; правила базы (RLS) отдают строки только их владельцу.
   Пока не вошёл — сайт работает как раньше, всё хранится на устройстве. */
(function(){
'use strict';
var SB_URL='https://cvlxijdnbfqiwifvybay.supabase.co';
var SB_KEY='sb_publishable_zPV_34KnWu4f7o49GTFmTA_iVN0ayBi';
var CONFIGURED=SB_KEY.indexOf('__')!==0;
function lsGet(k){try{var v=localStorage.getItem(k);return v?JSON.parse(v):null}catch(e){return null}}
function lsSet(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
function clone(o){return o==null?o:JSON.parse(JSON.stringify(o))}
var SKEY='wodsb-session';
var ses=lsGet(SKEY);

function api(path,opt){opt=opt||{};var h={apikey:SB_KEY,'Content-Type':'application/json'};
  if(opt.token)h.Authorization='Bearer '+opt.token;if(opt.prefer)h.Prefer=opt.prefer;
  return fetch(SB_URL+path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined}).then(function(r){
    return r.text().then(function(t){var j=null;try{j=t?JSON.parse(t):null}catch(e){}
      if(!r.ok){var err=new Error((j&&(j.error_description||j.msg||j.message||j.error))||('HTTP '+r.status));err.status=r.status;throw err}return j})})}
function saveSes(j){ses={at:j.access_token,rt:j.refresh_token,exp:Date.now()+((j.expires_in||3600)*1000),uid:j.user&&j.user.id,email:j.user&&j.user.email};lsSet(SKEY,ses);return ses}
var refreshing=null;
function token(){if(!ses)return Promise.reject(new Error('no session'));
  if(Date.now()<ses.exp-60000)return Promise.resolve(ses.at);
  if(!refreshing)refreshing=api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:ses.rt}})
    .then(function(j){var u=ses.uid,e=ses.email;saveSes(j);if(!ses.uid){ses.uid=u;ses.email=e;lsSet(SKEY,ses)}refreshing=null;return ses.at})
    .catch(function(e){refreshing=null;if(e.status===400||e.status===401){var k=lsGet(KEYK);if(k)return AUTH.signInKey(k).then(function(){return ses.at});needLogin=true;paintAcc()}throw e});
  return refreshing}
var needLogin=false;

var KEYK='wodsb-key';
function rnd(n){var a='abcdefghijkmnpqrstuvwxyz23456789',b=new Uint32Array(n),o='';crypto.getRandomValues(b);for(var i=0;i<n;i++)o+=a[b[i]%a.length];return o}
function credOf(key){var p=String(key||'').split('.');return p.length===2&&p[0].length>=8&&p[1].length>=16?{email:'u-'+p[0]+'@wod365ua.netlify.app',password:p[1]}:null}
var AUTH={
  configured:CONFIGURED,
  session:function(){return ses},
  key:function(){return lsGet(KEYK)},
  link:function(){var k=lsGet(KEYK);return k?location.origin+location.pathname+'#sync='+k:''},
  signInKey:function(key){var c=credOf(key);if(!c)return Promise.reject(new Error('bad key'));
    return api('/auth/v1/token?grant_type=password',{method:'POST',body:c}).then(function(j){saveSes(j);lsSet(KEYK,key);return true})},
  create:function(){var key=rnd(12)+'.'+rnd(24),c=credOf(key);
    return api('/auth/v1/signup',{method:'POST',body:c}).then(function(j){if(!j||!j.access_token)throw new Error('Сервер требует подтверждение почты');saveSes(j);lsSet(KEYK,key);return key})},
  logout:function(){var t=ses&&ses.at;if(t)api('/auth/v1/logout',{method:'POST',token:t}).catch(function(){});lsSet(SKEY,null);lsSet(KEYK,null);ses=null}
};
/* личная ссылка: #sync=<id>.<secret> — входим молча и убираем ключ из адресной строки */
(function(){var m=/^#sync=([a-z0-9]+\.[a-z0-9]+)$/.exec(location.hash||'');if(!m||!CONFIGURED)return;
  try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}
  if(lsGet(KEYK)===m[1]&&ses)return;
  AUTH.signInKey(m[1]).then(function(){location.reload()}).catch(function(e){window.__sbLinkErr=String(e&&e.message||e)})})();
window.WODSB=AUTH;

/* ---------- хранилище документов: кэш на устройстве + очередь отправки ---------- */
if(CONFIGURED&&ses&&ses.uid){
  var uid=ses.uid,CK='wodsb-c-'+uid,QK='wodsb-q-'+uid,TK='wodsb-t-'+uid;
  var cache=lsGet(CK)||{},queue=lsGet(QK)||[],since=lsGet(TK)||'1970-01-01T00:00:00Z';
  var pulled=false,pullWait=[],listeners=[],syncErr=null,lastSync=lsGet('wodsb-last-'+uid);
  function persist(){lsSet(CK,cache);lsSet(QK,queue)}
  var nT=null;function notify(){if(nT)return;nT=setTimeout(function(){nT=null;listeners.slice().forEach(function(l){try{l.fire()}catch(e){console.error(e)}})},0)}
  function inCol(p,name){return p.indexOf(name+'/')===0&&p.slice(name.length+1).indexOf('/')<0}
  function docSnap(p){var ex=Object.prototype.hasOwnProperty.call(cache,p);return {id:p.split('/').pop(),ref:{path:p},exists:ex,data:function(){return ex?clone(cache[p]):undefined}}}
  function colSnap(name,ord,dir,lim){var ps=Object.keys(cache).filter(function(p){return inCol(p,name)});
    if(ord)ps.sort(function(a,b){var x=cache[a]&&cache[a][ord],y=cache[b]&&cache[b][ord];if(x===y)return 0;if(x==null)return 1;if(y==null)return -1;return (x<y?-1:1)*(dir==='desc'?-1:1)});
    if(lim)ps=ps.slice(0,lim);var docs=ps.map(docSnap);
    return {docs:docs,size:docs.length,empty:!docs.length,metadata:{fromCache:!pulled,hasPendingWrites:queue.length>0},forEach:function(f){docs.forEach(f)},docChanges:function(){return []}}}
  function ready(){return pulled?Promise.resolve():new Promise(function(res){pullWait.push(res);setTimeout(res,8000)})}
  function enqueue(op,p,data){queue=queue.filter(function(q){return q.p!==p});queue.push({op:op,p:p,d:op==='set'?clone(data):null});persist();notify();schedulePush()}
  var pushT=null,pushing=false;
  function schedulePush(){clearTimeout(pushT);pushT=setTimeout(push,400)}
  function push(){if(pushing||!queue.length||!navigator.onLine)return;pushing=true;var batch=queue.slice();
    var rows=batch.map(function(q){return {user_id:uid,path:q.p,data:q.op==='set'?q.d:{},deleted:q.op!=='set'}});
    token().then(function(t){return api('/rest/v1/wod_docs?on_conflict=user_id,path',{method:'POST',token:t,prefer:'resolution=merge-duplicates,return=minimal',body:rows})})
      .then(function(){queue=queue.filter(function(q){return batch.indexOf(q)<0});persist();syncErr=null;lastSync=Date.now();lsSet('wodsb-last-'+uid,lastSync);pushing=false;paintAcc();if(queue.length)schedulePush()})
      .catch(function(e){pushing=false;syncErr=e.message;paintAcc();setTimeout(schedulePush,15000)})}
  function pull(){if(!navigator.onLine){return Promise.resolve()}
    return token().then(function(t){return api('/rest/v1/wod_docs?select=path,data,deleted,updated_at&updated_at=gte.'+encodeURIComponent(since)+'&order=updated_at.asc&limit=1000',{token:t})})
      .then(function(rows){var pend={};queue.forEach(function(q){pend[q.p]=1});var ch=false;
        (rows||[]).forEach(function(r){if(r.updated_at>since)since=r.updated_at;if(pend[r.path])return;
          if(r.deleted){if(r.path in cache){delete cache[r.path];ch=true}}else if(JSON.stringify(cache[r.path])!==JSON.stringify(r.data)){cache[r.path]=r.data;ch=true}});
        lsSet(TK,since);persist();var first=!pulled;pulled=true;syncErr=null;lastSync=Date.now();lsSet('wodsb-last-'+uid,lastSync);
        pullWait.splice(0).forEach(function(f){f()});if(ch||first)notify();paintAcc();
        if(rows&&rows.length>=1000)return pull()})
      .catch(function(e){syncErr=e.message;paintAcc()})}
  function query(name,ord,dir,lim){var q={
    orderBy:function(f,d){return query(name,f,d||'asc',lim)},limit:function(n){return query(name,ord,dir,n)},where:function(){return q},
    get:function(){return ready().then(function(){return colSnap(name,ord,dir,lim)})},
    onSnapshot:function(cb){var l={fire:function(){cb(colSnap(name,ord,dir,lim))}};listeners.push(l);setTimeout(l.fire,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}};return q}
  function ref(p){return {id:p.split('/').pop(),path:p,
    get:function(){return ready().then(function(){return docSnap(p)})},
    set:function(d,o){var v=clone(d);if(o&&o.merge)v=Object.assign({},cache[p]||{},v);cache[p]=v;enqueue('set',p,v);return Promise.resolve()},
    update:function(d){var v=Object.assign({},cache[p]||{},clone(d));cache[p]=v;enqueue('set',p,v);return Promise.resolve()},
    delete:function(){delete cache[p];enqueue('del',p);return Promise.resolve()},
    onSnapshot:function(cb){var l={fire:function(){cb(docSnap(p))}};listeners.push(l);setTimeout(l.fire,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}}}
  function rid(){var s='',a='abcdefghijklmnopqrstuvwxyz0123456789';for(var i=0;i<20;i++)s+=a[Math.floor(Math.random()*a.length)];return s}
  var DB={collection:function(name){var q=query(name);q.doc=function(id){return ref(name+'/'+id)};q.add=function(d){var id=rid();return ref(name+'/'+id).set(d).then(function(){return {id:id,path:name+'/'+id}})};return q},
    doc:function(p){return ref(p)}};
  var USER={isOwner:function(){return Promise.resolve(true)},canEdit:function(){return Promise.resolve(true)},can:function(){return true},
    id:function(){return Promise.resolve(uid)},me:function(){return Promise.resolve({id:uid,name:ses.email||'',email:ses.email||''})},
    profiles:function(ids){var o={};(ids||[]).forEach(function(i){o[i]={id:i,name:i===uid?(ses.email||''):''}});return Promise.resolve(o)},search:function(){return Promise.resolve([])}};
  try{var aiDoc=cache['state/ai'];if(aiDoc&&aiDoc.key&&window.WODAI)WODAI.setCloudKey(aiDoc.key)}catch(e){}
  window.claude={use:function(n){if(n==='sample')return Promise.resolve(window.WODAI&&WODAI.key()?WODAI.sample:null);return Promise.resolve(n==='db'?DB:n==='user'?USER:null)}};
  AUTH.state=function(){return {pending:queue.length,err:syncErr,last:lastSync,pulled:pulled}};
  AUTH.syncNow=function(){push();return pull()};
  /* первый вход: перенести то, что было записано на этом устройстве без аккаунта */
  AUTH.migrateLocal=function(){var h=lsGet('wod-hist-local')||[];var have={};Object.keys(cache).forEach(function(p){if(inCol(p,'history')){var e=cache[p];have[(e.ts||'')+'|'+(e.title||e.text||'')]=1}});
    var n=0;h.forEach(function(e){if(!e||!e.date)return;var k=(e.ts||'')+'|'+(e.title||e.text||'');if(have[k])return;var x=clone(e);delete x.id;var id=rid();cache['history/'+id]=x;enqueue('set','history/'+id,x);n++});return n};
  pull().then(function(){if(!lsGet('wodsb-mig-'+uid)){lsSet('wodsb-mig-'+uid,1);try{AUTH.migrateLocal()}catch(e){}}});
  setInterval(function(){if(document.visibilityState==='visible'){push();pull()}},30000);
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){push();pull()}});
  addEventListener('online',function(){push();pull()});
  if(queue.length)schedulePush();
}

/* без синхронизации: только ИИ-тренер, если пользователь вставил свой ключ */
if(!window.claude&&window.WODAI&&WODAI.key())window.claude={noDb:true,use:function(n){return Promise.resolve(n==='sample'?WODAI.sample:null)}};
/* ---------- окно аккаунта ---------- */
var CSS='.sb-ov{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}'+
'.sb-box{width:100%;max-width:380px;background:var(--panel,#1B1F23);color:var(--ink,#E6E8EA);border:1px solid var(--line,#2C3238);border-radius:18px;padding:22px;font:15px/1.45 var(--f-body,system-ui)}'+
'.sb-box h3{margin:0 0 6px;font-size:20px}.sb-box p{margin:0 0 14px;color:var(--muted,#98A1A9);font-size:14px}'+
'.sb-box input{width:100%;box-sizing:border-box;margin:0 0 10px;padding:12px 14px;border-radius:12px;border:1px solid var(--line,#2C3238);background:var(--bg,#14171A);color:inherit;font:inherit}'+
'.sb-row{display:flex;gap:8px;flex-wrap:wrap}.sb-row button{flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line,#2C3238);background:var(--soft,#22272C);color:inherit;font:inherit;font-weight:600;cursor:pointer}'+
'.sb-row button.hot{background:var(--accent,#8DB8A4);color:#10201A;border-color:transparent}.sb-msg{min-height:20px;font-size:13.5px;margin:6px 0 0}.sb-msg.err{color:#E39A9A}.sb-msg.ok{color:#7FBF95}'+
'.sb-x{float:right;background:none;border:0;color:inherit;font-size:22px;cursor:pointer;line-height:1}html #kzSync{cursor:pointer;pointer-events:auto!important;position:relative}#kzSync::after{content:"";position:absolute;inset:-16px}';
function el(h){var d=document.createElement('div');d.innerHTML=h;return d.firstChild}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
var ov=null;
function ago(t){if(!t)return 'ещё не было';var s=Math.round((Date.now()-t)/1000);if(s<60)return 'только что';if(s<3600)return Math.round(s/60)+' мин назад';return new Date(t).toLocaleString('ru-RU')}
function body(){
  if(!CONFIGURED)return '<h3>Синхронизация</h3><p>Скоро появится.</p>';
  if(ses&&!needLogin){var st=AUTH.state?AUTH.state():{};
    return '<button class="sb-x" data-sbx aria-label="Закрыть">×</button><h3>Синхронизация устройств</h3><p>Включена. Тренировки сохраняются в базе и видны только на твоих устройствах.</p>'+
      (AUTH.key()?'<p style="margin-bottom:8px"><b>Чтобы открыть на другом устройстве</b> — наведи камеру телефона на код или открой эту ссылку там. Никому её не пересылай: это ключ к твоему журналу.</p><div data-sbqr style="background:#fff;padding:10px;border-radius:12px;width:max-content;margin:0 auto 10px"></div>':'')+
      '<p>Последняя синхронизация: '+(st.err?'<span style="color:#E39A9A">ошибка — '+esc(st.err)+'</span>':ago(st.last))+(st.pending?' · ждут отправки: '+st.pending:'')+'</p>'+
      '<div class="sb-row">'+(AUTH.key()?'<button class="hot" data-sbcopy>Скопировать ссылку</button>':'')+'<button data-sbsync>Обновить</button></div><div class="sb-row" style="margin-top:8px"><button data-sbout>Отключить на этом устройстве</button></div><div class="sb-msg" data-sbm></div>'}
  return '<button class="sb-x" data-sbx aria-label="Закрыть">×</button><h3>Синхронизация устройств</h3><p>Сейчас тренировки хранятся только в этом браузере. Включи синхронизацию — получишь личный QR-код: откроешь его на телефоне и ноутбуке, и журнал будет общий. Без почты и паролей.</p>'+
    (window.__sbLinkErr?'<p style="color:#E39A9A">Ссылка не сработала: '+esc(window.__sbLinkErr)+'</p>':'')+
    '<p style="margin:4px 0 8px"><b>Уже включал на другом устройстве?</b> Вставь сюда свою личную ссылку (или ключ после #sync=):</p>'+'<input type="text" data-sblink autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://wod365ua.netlify.app/#sync=…">'+'<div class="sb-row"><button class="hot" data-sbjoin>Подключить по ссылке</button></div>'+'<p style="margin:16px 0 8px">Первый раз? Создай новую синхронизацию:</p><div class="sb-row"><button data-sbnew>Включить синхронизацию</button></div><div class="sb-msg" data-sbm></div>'}
function drawQr(){var box=ov&&ov.querySelector('[data-sbqr]');if(!box)return;var link=AUTH.link();
  function go(){try{box.innerHTML='';new window.QRCode(box,{text:link,width:180,height:180,correctLevel:window.QRCode.CorrectLevel.M})}catch(e){box.remove()}}
  if(window.QRCode)return go();var sc=document.createElement('script');sc.src='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';sc.onload=go;sc.onerror=function(){box.remove()};document.head.appendChild(sc)}
function addCss(){if(!document.getElementById('sbCss')){var s=document.createElement('style');s.id='sbCss';s.textContent=CSS;(document.head||document.documentElement).appendChild(s)}}
function openAcc(){addCss();
  closeAcc();ov=el('<div class="sb-ov" role="dialog" aria-modal="true" aria-label="Синхронизация"><div class="sb-box">'+body()+'</div></div>');document.body.appendChild(ov);drawQr()}
function closeAcc(){if(ov){ov.remove();ov=null}}
function paintAcc(){if(ov&&ses&&!needLogin&&ov.querySelector('[data-sbsync]')){var q=ov.querySelector('[data-sbqr]');var keep=q&&q.innerHTML;ov.querySelector('.sb-box').innerHTML=body();var q2=ov.querySelector('[data-sbqr]');if(q2&&keep)q2.innerHTML=keep;else drawQr()}}
AUTH.open=openAcc;
function msg(t,c){var m=ov&&ov.querySelector('[data-sbm]');if(m){m.textContent=t;m.className='sb-msg '+(c||'')}}
function ruErr(e){var m=String(e&&e.message||e);if(/Invalid login/i.test(m))return 'Неверная почта или пароль.';if(/already registered|already exists/i.test(m))return 'Такой аккаунт уже есть — нажми «Войти».';
  if(/Password should be/i.test(m))return 'Пароль слишком короткий: нужно от 6 символов.';if(/not confirmed/i.test(m))return 'Почта не подтверждена: открой письмо от Supabase и нажми ссылку.';if(/Failed to fetch|NetworkError/i.test(m))return 'Нет связи с сервером. Проверь интернет.';return m}
document.addEventListener('click',function(e){var t=e.target;
  if(t.closest&&t.closest('#kzSync')){openAcc();return}
  if(!ov||!ov.contains(t)){return}
  if(t===ov||t.closest('[data-sbx]')){closeAcc();return}
  if(t.closest('[data-sbjoin]')){var li=ov.querySelector('[data-sblink]'),raw=(li&&li.value||'').trim(),mm=/([a-z0-9]{8,})\.([a-z0-9]{16,})/.exec(raw);if(!mm){msg('Вставь свою личную ссылку целиком.','err');return}
    msg('Подключаю…');AUTH.signInKey(mm[1]+'.'+mm[2]).then(function(){msg('Готово ✓ Загружаю твои данные…','ok');setTimeout(function(){location.reload()},500)}).catch(function(err){msg(ruErr(err),'err')});return}
  if(t.closest('[data-sbnew]')){msg('Включаю…');AUTH.create().then(function(){msg('Готово ✓','ok');setTimeout(function(){location.reload()},400)}).catch(function(err){msg(ruErr(err),'err')});return}
  if(t.closest('[data-sbcopy]')){var L=AUTH.link();(navigator.clipboard?navigator.clipboard.writeText(L):Promise.reject()).then(function(){msg('Ссылка скопирована','ok')},function(){msg(L,'')});return}
  if(t.closest('[data-sbout]')){AUTH.logout();msg('Отключено на этом устройстве.','ok');setTimeout(function(){location.reload()},300);return}
  if(t.closest('[data-sbsync]')){msg('Синхронизирую…');AUTH.syncNow().then(function(){paintAcc();msg('Готово ✓','ok')});return}
});
document.addEventListener('keydown',function(e){if(e.key==='Escape')closeAcc()});
/* кнопка в боковом меню */
function sideBtn(){if(!CONFIGURED)return;var more=document.querySelector('.kz-side .kz-more');if(!more||more.querySelector('.sb-acc'))return;
  if(ses)document.documentElement.classList.add('sb-on');
  var b=el('<button type="button" class="kz-a sb-acc2" data-sbopen><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/></svg>Синхронизация устройств</button>');b.classList.add('sb-acc');more.appendChild(b);
  var ai=el('<button type="button" class="kz-a" data-aiopen><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.2 5.3L20 10l-5.8 1.7L12 17l-2.2-5.3L4 10l5.8-1.7z"/></svg>ИИ-тренер'+(window.WODAI&&WODAI.key()?' ✓':' · подключить')+'</button>');more.insertBefore(ai,more.children[1]||null);
  if(!ses&&!side().querySelector('.sb-join')){var j=el('<button type="button" class="kz-copy sb-join" data-sbopen>↻ Подключить мои данные</button>');var cp=side().querySelector('.kz-copy');if(cp&&cp.parentNode)cp.parentNode.insertBefore(j,cp.nextSibling);else side().prepend(j)}}
function side(){return document.querySelector('.kz-side')}
document.addEventListener('DOMContentLoaded',function(){addCss();setTimeout(sideBtn,0);setTimeout(sideBtn,1500)});
document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-sbopen]'))openAcc()});
})();
/* копирование общей ссылки на сайт из бокового меню */
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-kzcopy]');if(!b)return;var L='https://wod365ua.netlify.app';
  function ok(){var t=b.textContent;b.textContent='✓ Скопировано';setTimeout(function(){b.textContent=t},1600)}
  if(navigator.clipboard)navigator.clipboard.writeText(L).then(ok,function(){prompt&&0;b.textContent=L});else b.textContent=L});
