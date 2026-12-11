/* WOD 365 · «Броня дня»: сон, пульс покоя, ВСР, стресс и тренировки с часов Zepp.
   Данные идут так: часы → Zepp → intervals.icu (официальная связка) → этот сайт.
   Ключ intervals.icu вводит сам владелец; хранится в его записи state/zepp (в аккаунте — только у него). */
(function(){
'use strict';
var API='https://intervals.icu/api/v1';
var LK='wod-zepp-local';
function lsGet(k){try{var v=localStorage.getItem(k);return v?JSON.parse(v):null}catch(e){return null}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function ymd(d){var z=function(n){return (n<10?'0':'')+n};return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())}
function addDays(d,n){var x=new Date(d);x.setDate(x.getDate()+n);return x}
function hms(sec){sec=Math.round(sec||0);var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return (h?h+':':'')+(h&&m<10?'0':'')+m+':'+(s<10?'0':'')+s}
function hm(sec){sec=Math.round(sec||0);var h=Math.floor(sec/3600),m=Math.round(sec%3600/60);return h+' ч '+(m<10?'0':'')+m+' м'}
function avg(a){a=a.filter(function(x){return typeof x==='number'&&isFinite(x)});return a.length?a.reduce(function(s,x){return s+x},0)/a.length:null}

/* ---------- хранилище: облако (если включена синхронизация) или устройство ---------- */
var dbP=null;function db(){if(!dbP)dbP=(window.claude&&window.claude.use?window.claude.use('db'):Promise.resolve(null)).catch(function(){return null});return dbP}
var ST={key:'',days:{},acts:{},manual:{},last:0,err:''};
function load(){var l=lsGet(LK);if(l)Object.assign(ST,l);
  return db().then(function(d){if(!d)return;return d.doc('state/zepp').get().then(function(s){if(s.exists){var v=s.data()||{};ST.key=v.key||ST.key;ST.manual=Object.assign({},ST.manual,v.manual||{})}})
    .then(function(){return d.collection('health').get()}).then(function(sn){sn.docs.forEach(function(x){var v=x.data();if(v&&v.date)ST.days[v.date]=v})})
    .then(function(){return d.collection('zepp_acts').get()}).then(function(sn){sn.docs.forEach(function(x){var v=x.data();if(v&&v.id)ST.acts[v.id]=v})})}).catch(function(){})}
function saveLocal(){lsSet(LK,{key:ST.key,days:ST.days,acts:ST.acts,manual:ST.manual,last:ST.last})}
function saveCloud(kind,id,val){return db().then(function(d){if(!d)return;return d.doc(kind+'/'+id).set(val)}).catch(function(){})}
function saveMeta(){saveLocal();return saveCloud('state','zepp',{key:ST.key,manual:ST.manual})}

/* ---------- загрузка из intervals.icu ---------- */
function req(path){return fetch(API+path,{cache:'no-store',headers:{Authorization:'Basic '+btoa('API_KEY:'+ST.key)}}).then(function(r){
  if(r.status===401||r.status===403)throw new Error('Ключ не подошёл — проверь API key в intervals.icu');if(!r.ok)throw new Error('intervals.icu ответил '+r.status);return r.json()})}
var busy=false;
function pull(force){if(!ST.key||busy)return Promise.resolve();
  var now=Date.now();if(!force&&now-ST.last<3*3600*1000)return Promise.resolve();
  if(!navigator.onLine)return Promise.resolve();busy=true;paint();
  var to=ymd(addDays(new Date(),1)),from=ymd(addDays(new Date(),-30));
  return Promise.all([req('/athlete/0/wellness?oldest='+from+'&newest='+to),req('/athlete/0/activities?oldest='+from+'&newest='+to),req('/athlete/0').catch(function(){return null})]).then(function(r){
    if(r[2])ST.who={id:r[2].id,name:r[2].name,zepp:r[2].zepp_user_id||''};
    ST.cnt={w:(r[0]||[]).filter(function(x){return x&&(x.sleepSecs||x.restingHR||x.hrv||x.steps)}).length,a:(r[1]||[]).length};
    (r[0]||[]).forEach(function(w){var d=w.id||w.date;if(!d)return;var v={date:d,sleepSecs:w.sleepSecs||null,sleepScore:w.sleepScore||null,sleepQuality:w.sleepQuality||null,
      restingHR:w.restingHR||null,hrv:w.hrv||w.hrvSDNN||null,avgSleepingHR:w.avgSleepingHR||null,steps:w.steps||null,spO2:w.spO2||null,stressZ:w.stress||null,readinessZ:w.readiness||null};
      if(JSON.stringify(ST.days[d])!==JSON.stringify(v)){ST.days[d]=v;saveCloud('health',d,v)}});
    (r[1]||[]).forEach(function(a){if(!a||!a.id)return;var v={id:String(a.id),date:String(a.start_date_local||'').slice(0,10),start:a.start_date_local||'',type:a.type||'',name:a.name||'Тренировка',
      moving:a.moving_time||0,elapsed:a.elapsed_time||0,avgHr:a.average_heartrate||null,maxHr:a.max_heartrate||null,kcal:a.calories||null,load:a.icu_training_load||null,dist:a.distance||null,zones:a.icu_hr_zone_times||null};
      if(!ST.acts[v.id]||JSON.stringify(ST.acts[v.id])!==JSON.stringify(Object.assign({},ST.acts[v.id],v))){ST.acts[v.id]=Object.assign({},ST.acts[v.id]||{},v);saveCloud('zepp_acts',v.id,ST.acts[v.id])}});
    ST.last=Date.now();ST.err='';saveLocal()}).catch(function(e){ST.err=e.message||String(e)}).then(function(){busy=false;paint()})}
function stream(id){return req('/activity/'+encodeURIComponent(id)+'/streams?types=heartrate,time').then(function(r){var hr=null,t=null;(r||[]).forEach(function(s){if(s.type==='heartrate')hr=s.data;if(s.type==='time')t=s.data});return {hr:hr||[],t:t||[]}})}

/* ---------- «Броня»: своя оценка готовности, каждая часть видна ---------- */
function baseline(field,date,n){var a=[];for(var i=1;i<=n;i++){var d=ST.days[ymd(addDays(new Date(date),-i))];if(d&&d[field])a.push(d[field])}return avg(a)}
function armor(date){var d=ST.days[date]||{},m=ST.manual[date]||{},parts=[];
  if(d.sleepSecs){var h=d.sleepSecs/3600;parts.push({k:'Сон',w:35,v:Math.max(0,Math.min(100,(h-4)/(8-4)*100)),why:hm(d.sleepSecs)+' из 8 ч'})}
  var rb=baseline('restingHR',date,14);if(d.restingHR&&rb){var diff=d.restingHR-rb;parts.push({k:'Пульс покоя',w:25,v:Math.max(0,Math.min(100,70-diff*8)),why:d.restingHR+' уд/мин, обычно '+Math.round(rb)})}
  var hb=baseline('hrv',date,14);if(d.hrv&&hb){var r=d.hrv/hb;parts.push({k:'ВСР',w:25,v:Math.max(0,Math.min(100,(r-0.7)/(1.15-0.7)*100)),why:Math.round(d.hrv)+' мс, обычно '+Math.round(hb)})}
  var st=(m.stress!=null?m.stress:null),an=(m.anx!=null?m.anx:null);
  if(st!=null||an!=null){var s=avg([st,an].filter(function(x){return x!=null}));parts.push({k:'Голова',w:15,v:Math.max(0,100-s*10),why:(st!=null?'стресс '+st+'/10':'')+(st!=null&&an!=null?' · ':'')+(an!=null?'тревога '+an+'/10':'')})}
  if(!parts.length)return null;var W=parts.reduce(function(s,p){return s+p.w},0),score=Math.round(parts.reduce(function(s,p){return s+p.v*p.w},0)/W);
  var verdict=score>=75?'Можно рвать: тяжёлая сила и длинный комплекс':score>=50?'Рабочий день: обычный план, без отказов':'День брони: техника, мобильность, лёгкое кардио';
  return {score:score,parts:parts,verdict:verdict}}

/* ---------- отрисовка карточки на «Сегодня» ---------- */
var CSS='.zp{position:relative;margin:0 0 16px;padding:20px;background:#0E0E10;border:1px solid #29292D;clip-path:polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,0 100%);color:#F4F4F1;font-family:var(--f-body)}'+
'.zp-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.zp-ey{font:700 12px/1 var(--f-display);letter-spacing:.18em;text-transform:uppercase;color:#E41E31}'+
'.zp h2.zp-h{margin:6px 0 0;font:800 30px/1 var(--f-display)!important;text-transform:uppercase;background:none!important;padding:0!important}'+
'.zp-main{display:grid;grid-template-columns:150px 1fr;gap:20px;align-items:center;margin-top:16px}@media(max-width:560px){.zp-main{grid-template-columns:1fr}}'+
'.zp-plate{position:relative;width:150px;height:176px;margin:0 auto}.zp-plate svg{width:100%;height:100%;display:block}.zp-score{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-top:6px}'+
'.zp-score b{font:800 58px/0.9 var(--f-display);font-variant-numeric:tabular-nums}.zp-score span{font:700 11px/1 var(--f-display);letter-spacing:.2em;color:#8F8F95;margin-top:4px}'+
'.zp-verd{font:700 19px/1.15 var(--f-display);text-transform:uppercase;letter-spacing:.02em;margin:0 0 10px}'+
'.zp-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px}.zp-t{background:#16161A;border-left:3px solid #3A3A40;padding:9px 11px}.zp-t.hot{border-left-color:#E41E31}.zp-t.ok{border-left-color:#35D07F}'+
'.zp-t small{display:block;font:700 10.5px/1 var(--f-display);letter-spacing:.16em;text-transform:uppercase;color:#8F8F95}.zp-t b{display:block;font:800 24px/1.1 var(--f-display);margin-top:5px;font-variant-numeric:tabular-nums}.zp-t i{display:block;font-style:normal;font-size:12px;color:#8F8F95;margin-top:2px}'+
'.zp-sec{margin-top:18px}.zp-sec>p:first-child{font:700 12px/1 var(--f-display);letter-spacing:.18em;text-transform:uppercase;color:#8F8F95;margin:0 0 8px}'+
'.zp-act{border-top:1px solid #222226;padding:10px 0;cursor:pointer}.zp-act:first-of-type{border-top:0}.zp-ar{display:flex;justify-content:space-between;gap:10px;align-items:baseline}.zp-ar b{font:700 17px/1.2 var(--f-display);text-transform:uppercase}'+
'.zp-ar span{font:600 13px var(--f-mono);color:#8F8F95;white-space:nowrap}.zp-am{display:flex;gap:14px;flex-wrap:wrap;margin-top:4px;font-size:13.5px;color:#C8C8CC}.zp-am em{font-style:normal;color:#E41E31;font-weight:700}'+
'.zp-zn{display:flex;height:6px;margin-top:8px;gap:2px}.zp-zn i{display:block;height:100%}.zp-hr{margin-top:10px}.zp-hr svg{width:100%;height:90px;display:block}'+
'.zp-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.zp-b{min-height:40px;padding:0 14px;border:1px solid #3A3A40;background:transparent;color:#F4F4F1;font:700 13px var(--f-display);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;border-radius:2px}'+
'.zp-b.hot{background:#E41E31;border-color:#E41E31;color:#fff}.zp-b:hover{border-color:#F4F4F1}.zp-in{width:100%;min-height:44px;padding:0 12px;background:#16161A;border:1px solid #29292D;color:#F4F4F1;font:15px var(--f-mono);border-radius:2px;box-sizing:border-box}'+
'.zp-note{font-size:13px;color:#8F8F95;margin:8px 0 0;line-height:1.45}.zp-err{color:#FF6B7A}.zp-sl{display:grid;grid-template-columns:110px 1fr 34px;gap:10px;align-items:center;margin-top:10px}.zp-sl label{font:700 13px var(--f-display);text-transform:uppercase;letter-spacing:.08em}'+
'.zp-sl input{accent-color:#E41E31;width:100%}.zp-sl output{font:800 18px var(--f-display);text-align:right}.zp-src{font-size:11.5px;color:#6E6E74;margin-top:12px}';
function addCss(){if(document.getElementById('zpCss'))return;var s=document.createElement('style');s.id='zpCss';s.textContent=CSS;document.head.appendChild(s)}
function plateSvg(score){var h=150,fill=score==null?0:Math.round(h*score/100),y=12+(h-fill),col=score==null?'#3A3A40':score>=75?'#35D07F':score>=50?'#F2C14E':'#E41E31';
  return '<svg viewBox="0 0 150 176" aria-hidden="true"><defs><clipPath id="zpc"><path d="M10 6h104l26 26v92c0 22-30 40-65 48C40 164 10 146 10 124z"/></clipPath></defs>'+
    '<path d="M10 6h104l26 26v92c0 22-30 40-65 48C40 164 10 146 10 124z" fill="#131315" stroke="#2E2E33" stroke-width="2"/>'+
    '<g clip-path="url(#zpc)"><rect x="0" y="'+y+'" width="150" height="'+(fill+20)+'" fill="'+col+'" opacity=".22"/><rect x="0" y="'+y+'" width="150" height="3" fill="'+col+'"/></g></svg>'}
var ZCOL=['#4C8DFF','#35D07F','#F2C14E','#FF8A3D','#E41E31','#B0122A','#7A0A1C'];
function zonesBar(z){if(!z||!z.length)return '';var t=z.reduce(function(s,x){return s+(x||0)},0);if(!t)return '';
  return '<div class="zp-zn" title="Время в пульсовых зонах">'+z.map(function(x,i){return x?'<i style="flex:'+x+';background:'+ZCOL[Math.min(i,6)]+'"></i>':''}).join('')+'</div>'}
function hrSvg(st){var hr=st.hr,t=st.t;if(!hr.length)return '<p class="zp-note">Пульс по секундам для этой тренировки не пришёл.</p>';
  var n=hr.length,step=Math.max(1,Math.floor(n/300)),pts=[],mn=Infinity,mx=-Infinity;for(var i=0;i<n;i+=step){var v=hr[i];if(v==null)continue;mn=Math.min(mn,v);mx=Math.max(mx,v)}
  mn=Math.floor(mn/10)*10;mx=Math.ceil(mx/10)*10;var W=600,H=90,T=t.length?t[t.length-1]:n;
  for(i=0;i<n;i+=step){v=hr[i];if(v==null)continue;var x=((t.length?t[i]:i)/T)*W,y=H-((v-mn)/((mx-mn)||1))*(H-8)-4;pts.push(x.toFixed(1)+','+y.toFixed(1))}
  return '<svg viewBox="0 0 600 90" preserveAspectRatio="none" role="img" aria-label="Пульс по ходу тренировки, от '+mn+' до '+mx+' уд/мин"><polyline points="'+pts.join(' ')+'" fill="none" stroke="#E41E31" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>'+
    '<p class="zp-note">Пульс '+mn+'–'+mx+' уд/мин · '+hms(T)+'</p>'}
var open={},streams={};
function html(){var today=ymd(new Date());
  if(!ST.key)return '<div class="zp" id="zpCard"><p class="zp-ey">Часы · Zepp</p><h2 class="zp-h">Броня дня</h2>'+
    '<p class="zp-note">Сон, пульс покоя, ВСР и тренировки с пульсом будут подтягиваться сюда каждое утро. Данные идут: часы → Zepp → intervals.icu → сюда.</p>'+
    '<div class="zp-row" style="align-items:center"><input class="zp-in" type="password" autocomplete="off" placeholder="API key из intervals.icu → Settings → Developer" data-zpkey style="flex:1;min-width:220px"><button class="zp-b hot" data-zpsave>Подключить</button></div>'+
    '<p class="zp-note">Ключ сохраняется только у тебя'+(window.WODSB&&WODSB.session&&WODSB.session()?' — в твоём аккаунте, синхронизируется между устройствами.':' — на этом устройстве.')+'</p></div>';
  var has=function(x){return x&&(x.sleepSecs||x.restingHR||x.hrv||x.steps)};var dd=today,lag=0;
  if(!has(ST.days[today])){for(var b=1;b<=3;b++){var k=ymd(addDays(new Date(),-b));if(has(ST.days[k])){dd=k;lag=b;break}}}
  var a=armor(dd),d=ST.days[dd]||{},m=ST.manual[today]||{};
  var y=ST.days[ymd(addDays(new Date(dd),-1))]||{};
  var tiles=[
    {k:'Сон',v:d.sleepSecs?hm(d.sleepSecs):'—',i:d.sleepScore?'оценка '+d.sleepScore:(d.avgSleepingHR?'пульс во сне '+d.avgSleepingHR:''),c:d.sleepSecs?(d.sleepSecs>=7*3600?'ok':d.sleepSecs<6*3600?'hot':''):''},
    {k:'Пульс покоя',v:d.restingHR||'—',i:d.restingHR&&y.restingHR?(d.restingHR-y.restingHR>0?'+':'')+(d.restingHR-y.restingHR)+' к вчера':'уд/мин',c:''},
    {k:'ВСР',v:d.hrv?Math.round(d.hrv):'—',i:'мс',c:''},
    {k:'Стресс',v:m.stress!=null?m.stress+'/10':'—',i:m.anx!=null?'тревога '+m.anx+'/10':'вносишь сам',c:m.stress>=7?'hot':''},
    {k:'Шаги',v:d.steps?d.steps.toLocaleString('ru-RU'):'—',i:'',c:''}];
  var acts=Object.keys(ST.acts).map(function(k){return ST.acts[k]}).sort(function(p,q){return (q.start||'').localeCompare(p.start||'')}).slice(0,5);
  return '<div class="zp" id="zpCard"><div class="zp-top"><div><p class="zp-ey">Часы · Zepp · '+new Date(dd).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})+(lag?' · сегодняшние ещё не пришли':'')+'</p><h2 class="zp-h">Броня дня</h2></div>'+
    '<button class="zp-b" data-zppull>'+(busy?'Загружаю…':'Обновить')+'</button></div>'+
    '<div class="zp-main"><div class="zp-plate">'+plateSvg(a&&a.score)+'<div class="zp-score"><b>'+(a?a.score:'—')+'</b><span>ИЗ 100</span></div></div>'+
    '<div><p class="zp-verd">'+(a?esc(a.verdict):'Ждём данные с часов')+'</p><div class="zp-tiles">'+tiles.map(function(t){return '<div class="zp-t '+t.c+'"><small>'+t.k+'</small><b>'+esc(t.v)+'</b>'+(t.i?'<i>'+esc(t.i)+'</i>':'')+'</div>'}).join('')+'</div>'+
    (a?'<p class="zp-note">Из чего броня: '+a.parts.map(function(p){return esc(p.k)+' '+Math.round(p.v)+' ('+esc(p.why)+')'}).join(' · ')+'</p>':'')+'</div></div>'+
    '<div class="zp-sec"><p>Голова сегодня</p><div class="zp-sl"><label for="zpS">Стресс</label><input id="zpS" type="range" min="0" max="10" step="1" value="'+(m.stress!=null?m.stress:0)+'" data-zpm="stress"><output>'+(m.stress!=null?m.stress:'—')+'</output></div>'+
    '<div class="zp-sl"><label for="zpA">Тревога</label><input id="zpA" type="range" min="0" max="10" step="1" value="'+(m.anx!=null?m.anx:0)+'" data-zpm="anx"><output>'+(m.anx!=null?m.anx:'—')+'</output></div>'+
    '<p class="zp-note">Zepp не отдаёт стресс наружу — передвинь сам, это займёт 2 секунды. 0 — спокоен, 10 — на пределе.</p></div>'+
    '<div class="zp-sec"><p>Тренировки с часов</p>'+(acts.length?acts.map(function(t){var o=open[t.id];return '<div class="zp-act" data-zpact="'+esc(t.id)+'"><div class="zp-ar"><b>'+esc(t.name)+'</b><span>'+esc((t.start||'').slice(5,16).replace('T',' '))+'</span></div>'+
      '<div class="zp-am"><span>⏱ <em>'+hms(t.moving||t.elapsed)+'</em></span>'+(t.avgHr?'<span>♥ ср <em>'+Math.round(t.avgHr)+'</em></span>':'')+(t.maxHr?'<span>макс <em>'+Math.round(t.maxHr)+'</em></span>':'')+(t.kcal?'<span>'+Math.round(t.kcal)+' ккал</span>':'')+(t.load?'<span>нагрузка '+Math.round(t.load)+'</span>':'')+'</div>'+
      zonesBar(t.zones)+(o?'<div class="zp-hr">'+(streams[t.id]?hrSvg(streams[t.id]):'<p class="zp-note">Загружаю пульс…</p>')+'</div>':'')+'</div>'}).join(''):'<p class="zp-note">Пока пусто. Синхронизируй часы в Zepp — через несколько минут тренировка появится в intervals.icu и здесь.</p>')+'</div>'+
    (ST.err?'<p class="zp-note zp-err">'+esc(ST.err)+'</p>':'')+
    (ST.cnt&&!ST.err?'<p class="zp-note">Проверка связи: intervals.icu отдал за 30 дней <b>'+ST.cnt.a+'</b> тренировок и <b>'+ST.cnt.w+'</b> дней со сном/пульсом.'+(ST.who?' Ключ от аккаунта <b>'+esc(ST.who.id)+'</b>'+(ST.who.zepp?', Zepp ID '+esc(ST.who.zepp):'')+'.':'')+(ST.cnt.a+ST.cnt.w===0?' Значит, от Zepp туда пока ничего не пришло — открой календарь intervals.icu и нажми там «Download Old Data» в настройках Amazfit.':'')+'</p>':'')+
    '<p class="zp-src">Источник: Zepp через intervals.icu'+(ST.last?' · обновлено '+new Date(ST.last).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'')+' · <a href="#" data-zpoff style="color:#6E6E74">отключить</a></p></div>'}
function mount(){var day=document.getElementById('v-day');if(!day||day.hidden)return;var c=document.getElementById('zpCard');
  if(!c){addCss();var w=document.createElement('div');w.innerHTML=html();var first=day.querySelector('.lv-c,.box');if(first&&first.parentNode===day)day.insertBefore(w.firstChild,first.nextSibling);else day.prepend(w.firstChild)}}
function paint(){var c=document.getElementById('zpCard');if(!c)return mount();var a=document.activeElement;if(a&&c.contains(a)&&a.matches('input'))return;var w=document.createElement('div');w.innerHTML=html();c.replaceWith(w.firstChild)}
document.addEventListener('click',function(e){var t=e.target;if(!t.closest)return;
  if(t.closest('[data-zpsave]')){var i=document.querySelector('[data-zpkey]'),k=(i&&i.value||'').trim();if(k.length<10){i&&i.focus();return}ST.key=k;saveMeta();ST.last=0;paint();pull(true);return}
  if(t.closest('[data-zppull]')){pull(true);return}
  if(t.closest('[data-zpoff]')){e.preventDefault();ST.key='';saveMeta();paint();return}
  var ac=t.closest('[data-zpact]');if(ac){var id=ac.getAttribute('data-zpact');open[id]=!open[id];paint();if(open[id]&&!streams[id])stream(id).then(function(s){streams[id]=s;paint()}).catch(function(){streams[id]={hr:[],t:[]};paint()})}});
var mT=null;document.addEventListener('input',function(e){var t=e.target;if(!t.matches||!t.matches('[data-zpm]'))return;var k=t.getAttribute('data-zpm'),v=+t.value,d=ymd(new Date());
  ST.manual[d]=Object.assign({},ST.manual[d]||{});ST.manual[d][k]=v;var o=t.parentNode.querySelector('output');if(o)o.textContent=v;clearTimeout(mT);mT=setTimeout(function(){saveMeta();t.blur();paint()},700)});
window.WODZEPP={state:function(){return ST},pull:pull,armor:armor};
function boot(){load().then(function(){mount();paint();pull(false)});
  new MutationObserver(function(){if(!document.getElementById('zpCard'))mount()}).observe(document.body,{childList:true,subtree:true});
  setInterval(function(){if(document.visibilityState==='visible')pull(false)},20*60*1000);
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')pull(false)})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){setTimeout(boot,300)});else setTimeout(boot,300);
})();
