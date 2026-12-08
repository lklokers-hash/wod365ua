/* WOD 365 · ИИ-помощник на бесплатном Gemini.
   Каждый пользователь вставляет СВОЙ бесплатный ключ из aistudio.google.com — он хранится только у него
   (на устройстве, а при включённой синхронизации — в его личной записи). Сайт ничего не платит и чужие ключи не видит.
   Снаружи выглядит как claude.use('sample'): sample(input, opts) → {text}, sample.json(), sample.limits(). */
(function(){
'use strict';
var LK='wod-ai-key';
var BASE='https://generativelanguage.googleapis.com/v1beta/models/';
var MODELS={quick:['gemini-flash-lite-latest','gemini-flash-latest','gemini-2.5-flash-lite'],def:['gemini-flash-latest','gemini-2.5-flash','gemini-flash-lite-latest','gemini-2.5-flash-lite']};
function lsGet(k){try{return localStorage.getItem(k)||''}catch(e){return ''}}
function lsSet(k,v){try{if(v)localStorage.setItem(k,v);else localStorage.removeItem(k)}catch(e){}}
var cloudKey='';
function key(){return lsGet(LK)||cloudKey||''}
function err(code,msg){var e=new Error(msg||code);e.code=code;return e}
function b64(blob){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(String(r.result).split(',')[1]||'')};r.onerror=rej;r.readAsDataURL(blob)})}
/* схема инструмента → подмножество, которое понимает Gemini */
var OK={type:1,format:1,description:1,nullable:1,enum:1,maxItems:1,minItems:1,properties:1,required:1,items:1,anyOf:1,minimum:1,maximum:1};
function clean(s){if(!s||typeof s!=='object')return s;if(Array.isArray(s))return s.map(clean);var o={};
  Object.keys(s).forEach(function(k){if(!OK[k])return;var v=s[k];if(k==='properties'){o.properties={};Object.keys(v||{}).forEach(function(p){o.properties[p]=clean(v[p])})}else if(k==='items'||k==='anyOf')o[k]=clean(v);else if(k==='enum'){o.enum=(v||[]).map(String);if(!s.type||s.type!=='string')o.type='string'}else if(k==='type'&&Array.isArray(v))o.type=v.filter(function(t){return t!=='null'})[0]||'string';else o[k]=v});
  if(o.type==='object'&&!o.properties)o.properties={};if(o.required&&o.properties)o.required=o.required.filter(function(r){return r in o.properties});return o}
function toContents(input){if(typeof input==='string')return [{role:'user',parts:[{text:input}]}];
  var out=[];(input||[]).forEach(function(m){var role=m.role==='assistant'?'model':'user';var t=typeof m.content==='string'?m.content:JSON.stringify(m.content);
    var last=out[out.length-1];if(last&&last.role===role)last.parts.push({text:t});else out.push({role:role,parts:[{text:t}]})});
  if(!out.length||out[0].role!=='user')out.unshift({role:'user',parts:[{text:'.'}]});return out}
function call(model,body,signal){var k=key();if(!k)return Promise.reject(err('not_granted','Нет ключа Gemini'));
  return fetch(BASE+model+':generateContent',{method:'POST',signal:signal,headers:{'Content-Type':'application/json','x-goog-api-key':k},body:JSON.stringify(body)})
    .catch(function(e){if(e&&e.name==='AbortError')throw e;throw err('network','Нет связи с Gemini')})
    .then(function(r){return r.text().then(function(t){var j=null;try{j=JSON.parse(t)}catch(e){}
      if(!r.ok){window.__aiLastErr=model+' '+r.status+': '+((j&&j.error&&j.error.message)||t).slice(0,300)}
      if(r.status===404)throw err('model_missing');if(r.status>=500)throw err('model_busy','Gemini перегружен ('+r.status+')');if(r.status===429)throw err('rate_limited','Лимит бесплатного Gemini на минуту исчерпан — подожди немного');
      if(r.status===400||r.status===403){var m=j&&j.error&&j.error.message||'';if(/API key|PERMISSION|permission/i.test(m)&&!/schema|function|tool|parameter/i.test(m))throw err('not_granted','Ключ Gemini не подошёл: '+m.slice(0,120));throw err('invalid_request',m)}
      if(!r.ok)throw err('error','Gemini ответил '+r.status);return j})})}
function callAny(tier,body,signal){var list=(tier==='quick'?MODELS.quick:MODELS.def).slice();
  var lastE=null;function next(){var m=list.shift();if(!m)return Promise.reject(lastE||err('model_busy','Нет доступной модели Gemini'));return call(m,body,signal).catch(function(e){lastE=e;if(e.code==='model_missing'||e.code==='model_busy'||e.code==='rate_limited')return new Promise(function(r){setTimeout(r,e.code==='model_missing'?0:1200)}).then(next);throw e})}return next()}
function partsText(c){return ((c&&c.content&&c.content.parts)||[]).filter(function(p){return p.text&&!p.thought}).map(function(p){return p.text}).join('')}
function sample(input,opts){opts=opts||{};var contents=toContents(input);var tier=opts.modelTier==='quick'?'quick':'def';
  var prep=Promise.resolve();
  if(opts.images&&opts.images.length){prep=Promise.all(opts.images.map(function(b){return b64(b).then(function(d){return {inline_data:{mime_type:b.type||'image/jpeg',data:d}}})})).then(function(ps){var u=contents[contents.length-1];if(u.role!=='user'){u={role:'user',parts:[]};contents.push(u)}u.parts=ps.concat(u.parts)})}
  var tools=opts.tools||[],byName={};tools.forEach(function(t){byName[t.name]=t});
  var body={contents:contents,generationConfig:{maxOutputTokens:4096}};
  if(opts.json)body.generationConfig.responseMimeType='application/json';
  if(tools.length)body.tools=[{functionDeclarations:tools.map(function(t){var d={name:t.name,description:String(t.description||'').slice(0,900)};if(t.inputSchema)d.parameters=clean(t.inputSchema);return d})}];
  var rounds=0;
  function step(){return callAny(tier,body,opts.signal).then(function(j){var c=j&&j.candidates&&j.candidates[0];
      if(!c){window.__aiLastErr='нет ответа: '+JSON.stringify(j&&j.promptFeedback||j).slice(0,300);throw err('empty_completion','Gemini не ответил')}
      if(c.finishReason&&/MALFORMED_FUNCTION_CALL|UNEXPECTED_TOOL_CALL/.test(c.finishReason)){window.__aiLastErr=c.finishReason;throw err('tools_unavailable','Gemini сбился на инструменте')}
      var calls=((c.content&&c.content.parts)||[]).filter(function(p){return p.functionCall});
      if(calls.length&&rounds<10){rounds++;body.contents.push(c.content);
        return Promise.all(calls.map(function(p){var f=p.functionCall,t=byName[f.name];var run=t?Promise.resolve().then(function(){return t.execute(f.args||{})}):Promise.resolve({error:'нет такого инструмента'});
          return run.then(function(r){return r},function(e){return {error:String(e&&e.message||e)}}).then(function(r){return {functionResponse:{name:f.name,response:{result:r==null?'ok':r}}}})}))
          .then(function(parts){body.contents.push({role:'user',parts:parts});return step()})}
      var text=partsText(c);if(!text&&!calls.length){window.__aiLastErr='пустой текст, '+(c.finishReason||'');throw err('empty_completion','Пустой ответ')}if(opts.onText)try{opts.onText({text:text,delta:text})}catch(e){}return {text:text,truncated:c.finishReason==='MAX_TOKENS'}})}
  return prep.then(step)}
sample.json=function(input,opts){opts=Object.assign({},opts||{},{json:true});return sample(input,opts).then(function(r){var t=r.text||'',m=t.match(/[\[{][\s\S]*[\]}]/);try{return JSON.parse(m?m[0]:t)}catch(e){throw err('invalid_json','ИИ ответил не JSON')}})};
sample.limits=function(){return Promise.resolve({tools:{maxCount:14},images:true,modelTiers:['quick','default','complex']})};

/* ---------- окно подключения ---------- */
var ov=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function open(){close();var has=!!key();
  ov=document.createElement('div');ov.className='sb-ov';ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');
  ov.innerHTML='<div class="sb-box"><button class="sb-x" data-aix aria-label="Закрыть">×</button><h3>ИИ-тренер</h3>'+
   (has?(window.__aiLastErr?'<p style="color:#FF6B7A;font-size:12.5px">Последняя ошибка: '+esc(window.__aiLastErr)+'</p>':'')+'<p>Подключён ✓ Работает на твоём бесплатном ключе Gemini. Пиши или говори тренеру что угодно: «запиши тренировку», «сделай план полегче», «прочитай комплекс с фото».</p><div class="sb-row"><button data-aioff>Отключить ключ</button></div>':
   '<p>Тренер понимает обычную речь, записывает тренировки, меняет план и читает комплексы со скриншотов. Работает бесплатно на твоём ключе Google Gemini — 2 минуты:</p>'+
   '<ol style="margin:0 0 12px;padding-left:20px;line-height:1.5"><li>Открой <b>aistudio.google.com/apikey</b> (адрес можно скопировать кнопкой ниже).</li><li>Войди через Google и нажми <b>Create API key</b>.</li><li>Скопируй ключ и вставь сюда.</li></ol>'+
   '<div class="sb-row" style="margin-bottom:10px"><button data-aicopy>Скопировать адрес</button></div>'+
   '<input type="password" data-aikey autocomplete="off" placeholder="Ключ Gemini (начинается с AIza…)"><div class="sb-row"><button class="hot" data-aisave>Подключить</button></div>')+
   '<p style="margin-top:12px;font-size:12.5px">Ключ хранится только у тебя'+(window.WODSB&&WODSB.session&&WODSB.session()?' — в твоём аккаунте, на всех твоих устройствах':' — на этом устройстве')+'. Чужие ключи сайт не видит.</p><div class="sb-msg" data-aim></div></div>';
  document.body.appendChild(ov)}
function close(){if(ov){ov.remove();ov=null}}
function msg(t,c){var m=ov&&ov.querySelector('[data-aim]');if(m){m.textContent=t;m.className='sb-msg '+(c||'')}}
function saveCloud(k){try{if(window.claude&&!window.claude.noDb)return window.claude.use('db').then(function(d){if(d)return d.doc('state/ai').set({key:k||''})})}catch(e){}return Promise.resolve()}
document.addEventListener('click',function(e){var t=e.target;if(!t.closest)return;
  if(t.closest('[data-aiopen]')){e.preventDefault();open();return}
  if(!ov||!ov.contains(t))return;
  if(t===ov||t.closest('[data-aix]')){close();return}
  if(t.closest('[data-aicopy]')){var L='https://aistudio.google.com/apikey';(navigator.clipboard?navigator.clipboard.writeText(L):Promise.reject()).then(function(){msg('Адрес скопирован — вставь его в браузере','ok')},function(){msg(L)});return}
  if(t.closest('[data-aioff]')){lsSet(LK,'');cloudKey='';saveCloud('').then(function(){location.reload()});return}
  if(t.closest('[data-aisave]')){var i=ov.querySelector('[data-aikey]'),k=(i&&i.value||'').trim();if(k.length<20){msg('Вставь ключ целиком.','err');return}
    msg('Проверяю ключ…');lsSet(LK,k);
    call('gemini-flash-lite-latest',{contents:[{role:'user',parts:[{text:'Ответь одним словом: готов'}]}]}).catch(function(e){if(e.code==='model_missing')return call('gemini-flash-latest',{contents:[{role:'user',parts:[{text:'Ответь одним словом: готов'}]}]});throw e})
      .then(function(){return saveCloud(k)}).then(function(){msg('Готово ✓ Тренер подключён','ok');setTimeout(function(){location.reload()},700)})
      .catch(function(e){lsSet(LK,'');msg(e.code==='rate_limited'?e.message:'Ключ не подошёл: '+(e.message||e.code),'err')});return}
});
document.addEventListener('keydown',function(e){if(e.key==='Escape')close()});
window.WODAI={key:key,sample:sample,open:open,setCloudKey:function(k){cloudKey=k||''}};
})();
