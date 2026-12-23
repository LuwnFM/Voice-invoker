  const DOTA = [
    ['quas', 'Quas', 'сфера льда'], ['wex', 'Wex', 'сфера молний'], ['exort', 'Exort', 'сфера огня'],
    ['invoke', 'Invoke', ''], ['slot1', 'Слот 1', 'первая собранная способность'], ['slot2', 'Слот 2', 'вторая собранная способность'],
    ['selectHero','Выбрать героя','Клавиша Dota для восстановления выбора своего героя'],
    ['voice', 'Голосовой чат', 'удерживай для распознавания'],
    ...Array.from({length:6},(_,i)=>['item'+(i+1),'Предмет '+(i+1),'Необязательно']),
    ['neutral','Нейтральный предмет','Необязательно'],['teleport','Телепорт','Необязательно'],
  ];
  // KeyboardEvent.code -> имя клавиши, как его понимает logic.js (vkOf)
  const CODE_NAMES = {
    Space: 'SPACE', Tab: 'TAB', CapsLock: 'CAPSLOCK', Backquote: '`', Minus: '-', Equal: '=',
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
    Insert: 'INSERT', Delete: 'DELETE', Home: 'HOME', End: 'END', PageUp: 'PAGEUP', PageDown: 'PAGEDOWN',
    ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
    NumpadMultiply: 'NUM*', NumpadAdd: 'NUM+', NumpadSubtract: 'NUM-', NumpadDecimal: 'NUM.', NumpadDivide: 'NUM/',
  };
  // MouseEvent.button -> имя: 1 — колёсико, 3 и 4 — боковые кнопки
  const MOUSE_NAMES = { 1: 'MOUSE3', 3: 'MOUSE4', 4: 'MOUSE5' };
  const PRETTY = { MOUSE3: 'Колёсико', MOUSE4: 'Мышь 4', MOUSE5: 'Мышь 5' };
  function keyName(code) {
    let m;
    if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
    if ((m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^Numpad(\d)$/.exec(code))) return 'NUM' + m[1];
    if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
    return CODE_NAMES[code] || '';
  }

  const state = { abilityHoldMs:{}, keys: {}, voice: '', disabledHeroPhrases: {}, customHeroPhrases: {}, screamThresholds: {} };
  let loadedBindingGeneration=null,loadedBindingSnapshot='';
  let waiting = null; // { id, btn }
  const $ = (s) => document.querySelector(s);
  const status = (text, cls = '') => { $('#status').textContent = text; $('#status').className = cls; };
  const displayKeys=['gamePanel','gameNotices','obsEnabled','obsLive'];
  const unlockButton=$('#unlockHud');
  const unlockLabel=unlockButton.textContent;
  let unlockTick;
  function showUnlock(until){
    clearInterval(unlockTick);
    const update=()=>{
      const seconds=Math.max(0,Math.ceil((until-Date.now())/1000));
      unlockButton.disabled=seconds>0;
      unlockButton.textContent=seconds?'Перетащи панель · '+seconds+' с':unlockLabel;
      if(!seconds)clearInterval(unlockTick);
    };
    unlockTick=setInterval(update,200);
    update();
  }
  unlockButton.onclick=async()=>{
    unlockButton.disabled=true;
    try{
      const response=await fetch('/unlock-hud',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if(!response.ok)throw Error('Оверлей ещё не готов. Повтори через несколько секунд.');
      showUnlock((await response.json()).until);
    }catch(error){unlockButton.disabled=false;status(error.message,'bad');}
  };
  $('#obsEnabled').onchange=()=>{$('#obsLive').disabled=!$('#obsEnabled').checked;};
  $('#obsAddress').textContent=location.origin+'/overlay.html';
  $('#showDiagnostics').onclick=()=>{
    const section=$('#diagnostics').closest('details');
    section.open=true;
    section.scrollIntoView({block:'start'});
  };
  const links=[...document.querySelectorAll('#jump a')];
  function highlightSection(){
    if($('#settingsPage').hidden)return;
    const active=links.filter(link=>$(link.getAttribute('href')).getBoundingClientRect().top<=146).at(-1)||links[0];
    for(const link of links){
      if(link===active)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
  }
  window.addEventListener('scroll',highlightSection,{passive:true});
  for(const link of links)link.addEventListener('click',e=>{
    e.preventDefault();
    const heading=$(link.getAttribute('href'));
    heading.nextElementSibling.open=true;
    heading.scrollIntoView({block:'start'});
  });
  highlightSection();
  const tabs=[
    {button:$('#settingsNav'),page:$('#settingsPage'),scroll:0},
    {button:$('#overlayNav'),page:$('#overlayPage'),scroll:0},
    {button:$('#supportNav'),page:$('#supportPage'),scroll:0},
  ];
  for(const tab of tabs)tab.button.onclick=()=>{
    if(!tab.page.hidden)return;
    const current=tabs.find(t=>!t.page.hidden);
    current.scroll=window.scrollY;
    if(waiting){waiting.btn.classList.remove('wait');waiting=null;render();}
    for(const entry of tabs){
      entry.page.hidden=entry!==tab;
      entry.button.setAttribute('aria-pressed',String(entry===tab));
    }
    $('#save').hidden=$('#restart').hidden=tab.page===$('#supportPage');
    window.scrollTo(0,tab.scroll);
    highlightSection();
  };

  const getKey = (id) => (id === 'voice' ? state.voice : state.keys[id] || '');
  function setKey(id, key) {
    if (id === 'voice') state.voice = key;
    else state.keys[id] = key;
    status('Есть несохранённые изменения');
    render();
  }

  function keyButton(id) {
    const b = document.createElement('button');
    b.className = 'key';
    b.dataset.id = id;
    b.onclick = () => {
      if (waiting) waiting.btn.classList.remove('wait');
      waiting = { id, btn: b };
      b.classList.add('wait');
      b.textContent = 'Нажми…';
    };
    return b;
  }

  const INVOKER_KEY_LABELS = {
    quas: ['Quas', 'сфера льда'], wex: ['Wex', 'сфера молний'], exort: ['Exort', 'сфера огня'],
    invoke: ['Invoke', ''], slot1: ['Слот 1', 'первая собранная способность'], slot2: ['Слот 2', 'вторая собранная способность'],
  };
  const HERO_KEY_LABELS = {
    quas: ['Способность 1', 'первая клавиша способности в Dota'],
    wex: ['Способность 2', 'вторая клавиша способности в Dota'],
    exort: ['Способность 3', 'третья клавиша способности в Dota'],
    invoke: ['Ультимативная способность', 'клавиша ультимейта в Dota'],
    slot1: ['Доп. способность 1', 'пятая клавиша способности в Dota'],
    slot2: ['Доп. способность 2', 'шестая клавиша способности в Dota'],
  };
  function updateKeyLabels(profile) {
    const invoker = !profile || profile.mode === 'invoker' || profile.hero === 'npc_dota_hero_invoker';
    const labels = invoker ? INVOKER_KEY_LABELS : HERO_KEY_LABELS;
    for (const [id, [name, sub]] of Object.entries(labels)) {
      const el = document.querySelector(`[data-key-label="${id}"]`);
      if (el) el.innerHTML = `${name}${sub ? `<div class="sub">${sub}</div>` : ''}`;
    }
    const blockLabels = {
      invoke: invoker ? 'Invoke' : 'Ультимативная способность',
      slot1: invoker ? 'Слот 1' : 'Доп. способность 1',
      slot2: invoker ? 'Слот 2' : 'Доп. способность 2',
    };
    for (const [value, text] of Object.entries(blockLabels)) {
      const input = document.querySelector(`input[name=block][value="${value}"]`);
      if (input?.parentElement?.lastChild) input.parentElement.lastChild.textContent = ' ' + text;
    }
  }
  function build() {
    const dota = $('#dota');
    for (const [id, name, sub] of DOTA) {
      const row = document.createElement('div');
      row.className = 'row';
      const label = document.createElement('div');
      label.className = 'label';
      label.dataset.keyLabel = id;
      label.innerHTML = `${name}${sub ? `<div class="sub">${sub}</div>` : ''}`;
      row.append(label, keyButton(id));
      if(id.startsWith('item')||id==='neutral'||id==='teleport'){
        const select=document.createElement('select');select.className='control';select.dataset.itemMode=id;
        for(const [v,t] of [['quickcast','Только клавиша'],['click','Клавиша + клик']])select.add(new Option(t,v));select.value=state.slotModes?.[id]||'quickcast';
        const clear=document.createElement('button');clear.className='control';clear.textContent='×';clear.title='Очистить';clear.onclick=()=>setKey(id,'');row.append(select,clear);
      }
      if(id==='selectHero'){const clear=document.createElement('button');clear.className='control';clear.textContent='×';clear.title='Очистить';clear.onclick=()=>setKey(id,'');row.append(clear);}
      dota.append(row);
    }
  }

  // Одна клавиша на два действия — конфликт
  function conflicts() {
    const uses = {};
    const add = (key, who) => key && (uses[key] = uses[key] || []).push(who);
    for (const [id] of DOTA) add(getKey(id), id);
    const bad = new Set();
    for (const list of Object.values(uses)) if (list.length > 1) list.forEach((w) => bad.add(w));
    return bad;
  }

  function render() {
    const bad = conflicts();
    for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('button.key'))) {
      if (waiting && waiting.btn === b) continue;
      const key = getKey(b.dataset.id);
      b.textContent = PRETTY[key] || key || '—';
      b.classList.toggle('empty', !key);
      b.classList.toggle('conflict', bad.has(b.dataset.id));
    }
    const ok = bad.size === 0;
    $('#save').disabled = $('#restart').disabled = !ok;
    if (!ok) status('Одна клавиша назначена на несколько действий', 'bad');
  }

  window.addEventListener('keydown', (e) => {
    if (!waiting) return;
    e.preventDefault();
    e.stopPropagation();
    const { id, btn } = waiting;
    if (e.code === 'Escape') {
      waiting = null; btn.classList.remove('wait'); return render();
    }
    // Ctrl/Alt/Shift сами по себе не назначаются: ждём основную клавишу
    if (/^(Control|Alt|Shift|Meta)/.test(e.code)) return;
    const name = keyName(e.code);
    if (!name) return status('Эту клавишу назначить нельзя', 'bad');
    waiting = null; btn.classList.remove('wait');
    setKey(id, name);
  }, true);

  // Кнопки мыши: колёсико и боковые назначаются, левый/правый клик просто отменяет ожидание
  window.addEventListener('mousedown', (e) => {
    if (!waiting) return;
    const { id, btn } = waiting;
    const name = MOUSE_NAMES[e.button];
    waiting = null; btn.classList.remove('wait');
    if (!name) return render();
    e.preventDefault();
    setKey(id, name);
  }, true);
  // Боковые кнопки в браузере — «назад/вперёд»: на странице настроек это не нужно
  window.addEventListener('mouseup', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);

  // ---------- Выбор микрофона и индикатор уровня ----------
  // Устройство храним по названию: id устройств в браузере могут меняться
  let micStream = null, micCtx = null, micSource = null, micGeneration = 0;
  window.addEventListener('pagehide',()=>{micGeneration++;micStream?.getTracks().forEach(t=>t.stop());micSource?.disconnect();micCtx?.close().catch(()=>{});});
  async function initMic(saved) {
    const sel = $('#mic');
    try {
      // Без разрешения на микрофон браузер не отдаёт названия устройств
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
    } catch (e) {}
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((d) => d.kind === 'audioinput' && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications');
    for (const d of devices) sel.add(new Option(d.label, d.label));
    if (saved && !devices.some((d) => d.label === saved)) sel.add(new Option(saved + ' (не подключён)', saved));
    sel.value = saved;
    sel.onchange = () => { status('Есть несохранённые изменения'); meter().catch(e=>status(e.message,'bad')); };
    await meter();
  }

  async function meter() {
    const generation=++micGeneration;
    if (micStream) micStream.getTracks().forEach((t) => t.stop());
    micSource?.disconnect();micSource=null;
    micStream = null;
    const label = $('#mic').value;
    const dev = label && (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audioinput' && d.label === label);
    if (label && !dev) return ($('#level').style.width = '0');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: dev ? { deviceId: { exact: dev.deviceId } } : true });
      if(generation!==micGeneration){stream.getTracks().forEach(t=>t.stop());return;}
      micStream=stream;
    } catch (e) {
      return status('Микрофон недоступен: ' + e.message, 'bad');
    }
    micCtx = micCtx || new AudioContext();
    const an = micCtx.createAnalyser();
    an.fftSize = 1024;
    micSource=micCtx.createMediaStreamSource(micStream);micSource.connect(an);
    const buf = new Float32Array(an.fftSize);
    const own = micStream;
    (function tick() {
      if (micStream !== own) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      $('#level').style.width = Math.min(100, Math.sqrt(sum / buf.length) * 400) + '%';
      requestAnimationFrame(tick);
    })();
  }

  const phrasesHint=$('#phrasesHint').textContent;
  // Debounced per-field dictionary lookup. Ignore superseded responses.
  const phraseLabels=Object.create(null);
  const phraseKey=text=>text.trim().toLowerCase().replace(/\s+/g,' ').replace(/ё/g,'е');
  function splitLabel(line){
    const parts=line.split('→').map(x=>x.trim());
    if(parts.length>2||parts.some(x=>!x))throw Error('Укажи название и фразу по обе стороны стрелки');
    return {label:parts.length===2?parts[0]:'',spoken:parts.at(-1)};
  }
  function itemLines(id,list){
    return list.map(phrase=>{
      const label=phraseLabels[id]?.[phraseKey(phrase)];
      return label?label+' → '+phrase:phrase;
    }).join('\n');
  }
  function bindDictionary(input,feedback,onValid,addLabel=null){
    let timer=null,serial=0,validValue=null;
    feedback.className='dictionary-feedback';feedback.setAttribute('role','status');
    const render=(text,kind='')=>{feedback.className='dictionary-feedback '+kind;feedback.textContent=text;};
    const check=async()=>{
      const version=++serial,value=input.value,lines=value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      let phrases;
      try{
        if(addLabel&&value.includes('→'))throw Error('Введи название без стрелки и выбери созвучную фразу ниже');
        phrases=lines.map(line=>splitLabel(line).spoken);
      }
      catch(error){render(error.message,'bad');return;}
      validValue=null;onValid(false);input.removeAttribute('aria-invalid');
      if(!phrases.length){render('Введи фразу для проверки словаря.');return;}
      if(phrases.length>100||phrases.some(p=>p.length>120||p.split(/\s+/).length>12)){
        input.setAttribute('aria-invalid','true');render('Максимум 100 фраз, 120 символов и 12 слов в каждой.','bad');return;
      }
      render('Проверяю словарь модели…','wait');
      try{
        const response=await fetch('/dictionary/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phrases})});
        if(!response.ok)throw Error('HTTP '+response.status);
        const result=await response.json();
        if(version!==serial||input.value!==value)return;
        if(!result.ready){render('Словарь модели недоступен. Проверь диагностику.','wait');return;}
        const missing=result.words.filter(w=>!w.available).map(w=>w.word);
        const present=result.words.filter(w=>w.available).map(w=>w.word);
        if(missing.length){
          input.setAttribute('aria-invalid','true');
          render('Нет в словаре: '+missing.join(', ')+(present.length?' · Есть: '+present.join(', '):''),'bad');
          // Defer long lists so pasting a page of text never floods the server.
          const guesses=new Map();
          const suggest=async word=>{
            if(version!==serial||input.value!==value)return;
            const res=await fetch('/dictionary?q='+encodeURIComponent(word));
            if(!res.ok)throw Error('HTTP '+res.status);
            const d=await res.json();
            if(version!==serial||input.value!==value)return;
            const candidates=[...new Set([...(d.similar||[]),...(d.matches||[])])].filter(w=>w!==word).slice(0,5);
            if(candidates.length){
              guesses.set(word,candidates[0]);
              const line=document.createElement('div');line.textContent='«'+word+'» — похожие: ';
              for(const candidate of candidates){
                const button=document.createElement('button');button.type='button';button.className='control';button.textContent=candidate;
                button.onclick=()=>{input.value=input.value.split('\n').map(line=>{
                  const start=line.lastIndexOf('→')+1;
                  return line.slice(0,start)+line.slice(start).replace(/\S+/g,w=>w.toLowerCase()===word?candidate:w);
                }).join('\n');input.dispatchEvent(new Event('input',{bubbles:true}));};line.append(button);
              }
              feedback.append(line);
            }else{
              const line=document.createElement('div');
              line.textContent='«'+word+'» — похожих слов не найдено';
              feedback.append(line);
            }
          };
          const queries=missing.filter(word=>word.length>=2);
          for(const word of queries.slice(0,3))await suggest(word);
          if(version!==serial||input.value!==value)return;
          const index=phrases.findIndex(phrase=>phrase.toLowerCase().split(/\s+/).some(w=>missing.includes(w)));
          if(index>=0){
            const original=splitLabel(lines[index]).label||phrases[index];
            const panel=document.createElement('div'),replacement=document.createElement('input'),use=document.createElement('button');
            panel.className='panel';
            panel.textContent='Оставить «'+original+'» на панели. Фраза для распознавания:';
            replacement.className='control';replacement.maxLength=120;
            replacement.setAttribute('aria-label','Созвучная фраза из словаря');
            replacement.value=phrases[index].toLowerCase().split(/\s+/).map(w=>guesses.get(w)||w).join(' ');
            use.type='button';use.className='control';use.textContent='Оставить название';
            const error=document.createElement('div');
            use.onclick=async()=>{
              const spoken=replacement.value.toLowerCase().trim().replace(/\s+/g,' ');
              if(!spoken||spoken.split(' ').length>12||spoken.length>120||original.length>120){
                error.textContent='Укажи фразу до 12 слов и 120 символов';return;
              }
              use.disabled=true;
              try{
                const r=await fetch('/dictionary/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phrases:[spoken]})});
                if(!r.ok)throw Error('Не удалось проверить словарь');
                const checked=await r.json();
                if(serial!==version||input.value!==value)return;
                const unknown=checked.words.filter(w=>!w.available).map(w=>w.word);
                if(!checked.ready||unknown.length)throw Error('Выбери слова из словаря. Нет в словаре: '+unknown.join(', '));
                if(addLabel){
                  addLabel(spoken,original);
                  input.value='';
                }else{
                  if(phrases.some((p,i)=>i!==index&&phraseKey(p)===phraseKey(spoken)))throw Error('Такая команда уже есть в этом списке');
                  lines[index]=original+' → '+spoken;
                  input.value=lines.join('\n');
                }
                input.dispatchEvent(new Event('input',{bubbles:true}));
                status('Есть несохранённые изменения');
              }catch(e){error.textContent=e.message;}
              finally{use.disabled=false;}
            };
            panel.append(replacement,use,error);feedback.append(panel);
          }
          for(const word of queries.slice(3)){
            const more=document.createElement('button');
            more.type='button';more.className='control';more.textContent='Подсказки для «'+word+'»';
            more.onclick=async()=>{
              more.disabled=true;
              try{await suggest(word);more.remove();}
              catch{more.disabled=false;more.textContent='Повторить для «'+word+'»';}
            };
            feedback.append(more);
          }
        }else{validValue=value;render('✓ Все слова есть в словаре: '+present.join(', '),'good');onValid(true);}
      }catch(e){if(version===serial&&input.value===value)render('Не удалось проверить словарь: '+e.message,'wait');}
    };
    const schedule=()=>{clearTimeout(timer);serial++;validValue=null;onValid(false);input.removeAttribute('aria-invalid');render(input.value.trim()?'Проверяю словарь модели…':'Введи фразу для проверки словаря.',input.value.trim()?'wait':'');timer=setTimeout(check,220);};
    input.addEventListener('input',schedule);
    schedule();
    return {valid:()=>validValue===input.value,reset:schedule};
  }
  function buildPhraseEditor(host,abilities,disabledById,customById){
    host.replaceChildren();
    const normalize=p=>p.trim().toLowerCase().replace(/\s+/g,' ');
    const sync=()=>{
      const ids=new Set([...host.querySelectorAll('input[data-hero-spell]')].map(b=>b.dataset.heroSpell));
      for(const id of ids){
        const shown=[...host.querySelectorAll('input[data-hero-spell="'+id+'"]')];
        const unavailable=(disabledById[id]||[]).filter(f=>!shown.some(b=>b.dataset.heroPhrase===normalize(f)));
        const list=[...unavailable,...shown.filter(b=>!b.checked).map(b=>b.dataset.heroPhrase)];
        if(list.length)disabledById[id]=list;else delete disabledById[id];
      }
    };
    const updates=[];
    if(abilities.length){
      const globalActions=document.createElement('div');globalActions.className='actions';
      for(const [label,on] of /** @type {[string,boolean][]} */ ([['Включить все фразы профиля',true],['Отключить все фразы профиля',false]])){
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.onclick=()=>{for(const box of host.querySelectorAll('input[data-hero-spell]'))box.checked=on;sync();for(const fn of updates)fn();status('Есть несохранённые изменения');};
        globalActions.append(button);
      }
      host.append(globalActions);
    }
    for(const ability of abilities){
      const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div'),actions=document.createElement('div');
      details.dataset.heroAbility=ability.id;
      list.className='phrase-list';actions.className='actions';
      const disabled=new Set((disabledById?.[ability.id]||[]).map(normalize));
      const boxes=[];
      const update=()=>summary.textContent=(ability.name||ability.id)+' — '+boxes.filter(x=>x.checked).length+'/'+boxes.length+(boxes.some(x=>x.checked)?'':' · отключено');
      function addPhrase(phrase,custom=false){
        const label=document.createElement('label'),box=document.createElement('input');
        box.type='checkbox';box.checked=!disabled.has(normalize(phrase));box.dataset.heroSpell=ability.id;box.dataset.heroPhrase=normalize(phrase);
        if(custom)box.dataset.heroCustom='1';
        box.addEventListener('change',()=>{sync();update();status('Есть несохранённые изменения');});
        const title=document.createElement('span'),reset=document.createElement('button');
        reset.type='button';reset.className='control';reset.textContent='↶';reset.title='Сбросить название';reset.setAttribute('aria-label','Сбросить название для «'+phrase+'»');
        const paint=()=>{
          const alias=phraseLabels[ability.id]?.[phraseKey(phrase)];
          title.textContent=alias?alias+' → '+phrase:phrase;
          reset.hidden=!alias;
        };
        reset.onclick=e=>{e.preventDefault();delete phraseLabels[ability.id][phraseKey(phrase)];paint();status('Есть несохранённые изменения');};
        box.addEventListener('rename',paint);
        paint();boxes.push(box);label.append(box,title,reset);
        if(custom){
          const remove=document.createElement('button');remove.type='button';remove.className='control';remove.textContent='×';remove.title='Удалить свою фразу';
          remove.onclick=e=>{e.preventDefault();if(phraseLabels[ability.id])delete phraseLabels[ability.id][phraseKey(phrase)];boxes.splice(boxes.indexOf(box),1);label.remove();sync();update();status('Есть несохранённые изменения');};label.append(remove);
        }
        list.append(label);
      }
      for(const phrase of ability.phrases||[])addPhrase(phrase);
      const customList=[...(customById?.[ability.id]||[]),...(ability.customPhrases||[])].map(normalize).filter(Boolean);
      for(const phrase of customList){if(!boxes.some(b=>b.dataset.heroPhrase===phrase))addPhrase(phrase,true);}
      for(const [label,on] of /** @type {[string,boolean][]} */ ([['Включить все',true],['Отключить все',false]])){
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.onclick=()=>{boxes.forEach(b=>b.checked=on);sync();update();status('Есть несохранённые изменения');};actions.append(button);
      }
      const addRow=document.createElement('div'),input=document.createElement('input'),add=document.createElement('button');
      addRow.className='actions';input.className='control';input.placeholder='Новая фраза';input.setAttribute('aria-label','Новая фраза: '+(ability.name||ability.id));input.maxLength=120;input.style.flex='1';add.textContent='Добавить фразу';add.disabled=true;
      const feedback=document.createElement('div');feedback.dataset.dictionary=host.id==='phrases'?'spell':'hero';
      const dictionary=bindDictionary(input,feedback,ok=>{add.disabled=!ok;},(spoken,original)=>{
        let box=boxes.find(b=>phraseKey(b.dataset.heroPhrase)===phraseKey(spoken));
        if(!box){addPhrase(spoken,true);box=boxes.at(-1);}
        (phraseLabels[ability.id]??=Object.create(null))[phraseKey(spoken)]=original;
        box.dispatchEvent(new Event('rename'));
        box.checked=true;sync();update();
      });
      const submit=()=>{
        const phrase=normalize(splitLabel(input.value).spoken);
        if(!phrase||!dictionary.valid())return;
        if(boxes.some(b=>b.dataset.heroPhrase===phrase)){status('Фраза уже есть в списке','bad');return;}
        addPhrase(phrase,true);boxes.at(-1).checked=true;input.value='';dictionary.reset();sync();update();status('Есть несохранённые изменения.');
      };
      add.onclick=submit;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!add.disabled)submit();}};
      addRow.append(input,add);update();updates.push(update);details.append(summary,actions,list,addRow,feedback);host.append(details);
    }
    if(!abilities.length){const note=document.createElement('p');note.className='hint';note.textContent='Для этого профиля нет встроенных фраз.';host.append(note);}
  }
  function buildHeroPhrases(c){
    const profile=c.heroProfile||{};
    const invoker=!profile.hero||profile.hero==='npc_dota_hero_invoker';
    const host=$('#heroPhrases');
    state.customHeroPhrases=collectCustomHeroPhrases();
    buildPhraseEditor(host,invoker?[]:c.heroAbilities||[],state.disabledHeroPhrases,state.customHeroPhrases);
    $('#phrases').hidden=!invoker;
    host.hidden=invoker;
    $('#phrasesHint').textContent=(invoker?'':'Профиль «'+(profile.name||profile.hero)+'». ')+phrasesHint;
  }
  function refreshZones(){
    const fields=/** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('[data-scream-threshold],[data-named-scream]'));
    const value=el=>el.value===''?NaN:Math.round(Math.max(-60,Math.min(0,Number(el.value)))*10)/10;
    const {levels,colors}=globalThis.createScreamScale([...fields].map(value));
    const host=$('#zoneLegend');
    host.replaceChildren();
    levels.forEach((db,i)=>{
      const tag=document.createElement('span');
      tag.style.color=colors[i];
      tag.textContent='№'+(i+1)+' · '+String(db).replace('.',',').replace('-','−')+' дБ';
      host.append(tag);
    });
    for(const field of fields){
      const i=levels.indexOf(value(field));
      field.style.borderColor=colors[i]||'';
      field.title=i<0?'Выключено':'Зона '+(i+1);
    }
  }
  document.addEventListener('input',event=>{
    if(event.target instanceof window.HTMLInputElement && event.target.matches('[data-scream-threshold],[data-named-scream]'))refreshZones();
  });
  function lowestAbilityThreshold(){
    const vals=[.../** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[data-scream-threshold],input[data-named-scream]'))].filter(el=>el.value!=='').map(el=>Number(el.value)).filter(Number.isFinite);
    return vals.length?Math.min(...vals):-26;
  }
  function clampScreamStart(){
    const el=$('#screamStartDb');if(!el)return;
    const lowest=lowestAbilityThreshold();
    const v=Number(el.value);
    el.value=String(Math.max(-60,Math.min(lowest,el.value===''?-26:v)));
  }
  function buildScreamThresholds(c){
    const host=$('#screamThresholds');host.replaceChildren();
    const abilities=[...(c.heroAbilities||[])];
    if(abilities.some(a=>a.id==='invoker_sun_strike')){
      abilities.splice(abilities.findIndex(a=>a.id==='invoker_sun_strike')+1,0,{id:'invoker_cataclysm',name:'Cataclysm',defaultHoldMs:500});
    }
    if(!abilities.length){const note=document.createElement('p');note.className='hint';note.textContent='Для текущего профиля нет способностей.';host.append(note);return;}
    for(const ability of abilities){
      const row=document.createElement('div');row.className='row';
      const label=document.createElement('div');label.className='label';label.textContent=ability.name||ability.id;
      if(ability.mechanics?.includes('requires-active'))label.append(' · с улучшением');
      const input=document.createElement('input');input.type='number';input.className='control';input.min='-60';input.max='0';input.step='0.5';input.placeholder='выкл';input.setAttribute('aria-label',label.textContent+' (дБ)');input.dataset.screamThreshold=ability.id;input.style.width='110px';
      const saved=state.screamThresholds?.[ability.id];
      const fallback=c.screamDefaults?.quietMaxDb ?? -17;
      input.value=Number.isFinite(saved)?String(saved):saved===null?'':String(fallback);
      input.addEventListener('change',()=>{const db=Number(input.value);if(input.value!==''&&Number.isFinite(db))state.screamThresholds[ability.id]=Math.round(db*10)/10;else state.screamThresholds[ability.id]=null;clampScreamStart();status('Есть несохранённые изменения');});
      const dbLabel=document.createElement('label'), timeLabel=document.createElement('label');
      const time=document.createElement('input');
      time.type='number';time.className='control';time.min='0.1';time.step='0.1';
      time.dataset.abilityHold=ability.id;
      time.setAttribute('aria-label',label.textContent+' — удержание в секундах');
      const standard=ability.defaultHoldMs??300;
      time.value=String((state.abilityHoldMs[ability.id]??standard)/1000);
      time.onchange=()=>{
        const ms=Math.round(Number(time.value)*1000);
        if(time.value===''||!Number.isFinite(ms))delete state.abilityHoldMs[ability.id];
        else state.abilityHoldMs[ability.id]=Math.max(100,ms);
        time.value=String((state.abilityHoldMs[ability.id]??standard)/1000);
      };
      dbLabel.append(input,'дБ');
      timeLabel.append(time,'с');
      row.append(label,dbLabel,timeLabel);host.append(row);
    }
  }
  function itemTime(id){
    const time=document.createElement('input');
    time.className='control';time.type='number';time.min='0.1';time.step='0.1';
    time.style.width='110px';time.placeholder='Общее';
    time.setAttribute('aria-label','Удержание предмета, с');
    time.dataset.itemTime=id;
    if(state.abilityHoldMs[id])time.value=String(state.abilityHoldMs[id]/1000);
    return time;
  }
  function collectHolds(){
    const out=Object.fromEntries(Object.entries(state.abilityHoldMs).filter(([id])=>!id.startsWith('item_')));
    for(const el of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('[data-item-time]'))){
      const name=/** @type {HTMLInputElement} */(el.closest('.row').querySelector('[data-scream-name]'));
      const id=name?name.value.trim().toLowerCase():el.dataset.itemTime;
      if(el.validity.badInput)throw Error('Проверь время удержания предмета');
      if(!id||el.value==='')continue;
      if(el.valueAsNumber<0.1)throw Error('Минимум для предмета — 0,1 с');
      out[id]=Math.round(el.valueAsNumber*1000);
    }
    return out;
  }
  function buildScreamItemThresholds(c){
    const host=$('#screamItemThresholds');host.replaceChildren();
    for(const slot of c.itemSlots||[]){
      const row=document.createElement('div');row.className='row';
      const label=document.createElement('div');label.className='label';label.textContent=slot.name;
      const input=document.createElement('input');input.type='number';input.className='control';input.min='-60';input.max='0';input.step='0.5';input.placeholder='выкл';input.setAttribute('aria-label',label.textContent+' (дБ)');input.dataset.screamThreshold=slot.id;input.style.width='110px';
      const saved=state.screamThresholds?.[slot.id];
      input.value=Number.isFinite(saved)?String(saved):'';
      input.addEventListener('change',()=>{const db=Number(input.value);if(input.value!==''&&Number.isFinite(db))state.screamThresholds[slot.id]=Math.round(db*10)/10;else delete state.screamThresholds[slot.id];status('Есть несохранённые изменения');});
      row.append(label,...itemFields(input,slot.id));host.append(row);
    }
  }
  function collectScreamThresholds(){
    // Keep overrides for heroes outside the currently displayed profile.
    const out=Object.fromEntries(Object.entries(state.screamThresholds).filter(([id])=>!id.startsWith('item_')));
    for(const input of document.querySelectorAll('input[data-scream-threshold]')){
      const el=/** @type {HTMLInputElement} */ (input);
      if(el.value===''){
        // Пустое поле способности — явное отключение (иначе действует порог по умолчанию).
        if(!el.dataset.screamThreshold.startsWith('item_'))out[el.dataset.screamThreshold]=null;
        continue;
      }
      const db=Number(el.value);
      if(Number.isFinite(db)&&db>=-60&&db<=0)out[el.dataset.screamThreshold]=Math.round(db*10)/10;
    }
    const seen=new Set();
    for(const block of $('#namedScreamThresholds').children){
      const name=(/** @type {HTMLInputElement} */(block.querySelector('[data-scream-name]'))).value.trim().toLowerCase();
      const el=/** @type {HTMLInputElement} */(block.querySelector('[data-named-scream]'));
      if(!name&&!el.value&&!(/** @type {HTMLInputElement} */(block.querySelector('[data-item-time]'))).value)continue;
      validateItemName(name);
      if(seen.has(name))throw Error('Повторный порог предмета: '+name);
      seen.add(name);
      if(el.value==='')continue;
      const db=Number(el.value);
      if(Number.isFinite(db)&&db>=-60&&db<=0)out[name]=Math.round(db*10)/10;
    }
    return out;
  }
  function buildPhrases(c){
    const spells=Object.entries(c.phraseCatalog||{}).map(([id,phrases])=>({id,phrases,name:c.spellNames?.[id]}));
    buildPhraseEditor($('#phrases'),spells,c.disabledPhrases||{},c.customSpellPhrases||{});
    buildHeroPhrases(c);
    buildScreamThresholds(c);
    buildScreamItemThresholds(c);
    refreshZones();
  }
  function selectedExclusions(){
    const out={};
    for(const box of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('#phrases input[data-hero-spell]:not(:checked)'))){
      (out[box.dataset.heroSpell]??=[]).push(box.dataset.heroPhrase);
    }
    return out;
  }
  function collectCustomHeroPhrases(host='#heroPhrases'){
    const out=host==='#heroPhrases'?{...state.customHeroPhrases}:{};
    for(const details of document.querySelectorAll(host+' details[data-hero-ability]')){
      const id=/** @type {HTMLElement} */ (details).dataset.heroAbility;
      const list=[...details.querySelectorAll('input[data-hero-custom="1"]')].map(b=>/** @type {HTMLInputElement} */ (b).dataset.heroPhrase);
      if(list.length)out[id]=list;else delete out[id];
    }
    return out;
  }
  let report=null, diagnosticsBusy=false, lastDiagKey='';
  let settingsConfig=null,lastPhrasesProfileKey='';
  let voiceRestartRequest=false;
  const voiceLoading=()=>['starting','grammar','model','microphone','audio'].includes(report?.voicePhase);
  function updateVoiceButtons(){
    const busy=voiceRestartRequest||voiceLoading();
    $('#restartVoice').disabled=$('#resetVoiceCache').disabled=busy;
    $('#safeGraphics').disabled=voiceRestartRequest||report?.diagnosticInput===true;
  }
  let rated=null;
  const statsKey='decoderStats-v1';
  function comparison(d,correct=null){
    const sample=d.testOnly&&d.lastTest?.transcript?d.lastTest:null;
    let scores={};
    try{scores=JSON.parse(window.localStorage.getItem(statsKey)||'{}')||{};}
    catch{status('Не удалось прочитать сравнение декодеров','bad');}
    if(sample&&correct!==null&&rated?.at!==sample.at){
      const key=d.modelVersion+' · '+sample.decoder;
      const score=scores[key]??={total:0,hits:0,ms:0,timed:0};
      score.total++;
      if(correct)score.hits++;
      if(Number.isFinite(sample.elapsed)){score.ms+=sample.elapsed;score.timed++;}
      window.localStorage.setItem(statsKey,JSON.stringify(scores));
      rated=sample;
    }
    $('#hit').disabled=$('#miss').disabled=!sample||sample.at===rated?.at;
    $('#sampleText').textContent=sample?.transcript||'Ожидание фразы в тестовом режиме';
    $('#decoderStats').replaceChildren(...Object.entries(scores).map(([name,s])=>{
      const row=document.createElement('p');
      row.textContent=name+' · '+s.hits+'/'+s.total+' ('+Math.round(100*s.hits/s.total)+'%) · '+(s.timed?Math.round(s.ms/s.timed)+' мс':'нет замера');
      return row;
    }));
  }
  $('#hit').onclick=()=>comparison(report||{},true);
  $('#miss').onclick=()=>comparison(report||{},false);
  $('#clearStats').onclick=()=>{window.localStorage.removeItem(statsKey);comparison(report||{});};
  async function refreshDiagnostics(force=false){
    if(diagnosticsBusy)return;diagnosticsBusy=true;
    try{
      const r=await fetch('/diagnostics'+(force?'?refresh=1':''),{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);report=await r.json();
      const d=report,host=$('#diagnostics');
      comparison(d);
      $('#phraseConflicts').textContent=(d.heroProfile?.conflicts||[]).join(' · ');
      $('#commandHistory').replaceChildren(...(d.commandHistory||[]).map(entry=>{
        const row=document.createElement('p');
        row.textContent=[new Date(entry.at).toLocaleTimeString(),entry.phrase,entry.name,entry.result,entry.ms===null?'':entry.ms+' мс'].filter(Boolean).join(' · ');
        return row;
      }));
      if(loadedBindingGeneration!==null&&d.bindingGeneration!==loadedBindingGeneration&&!d.bindingsChanged){
        if(bindingSnapshot()===loadedBindingSnapshot&&!waiting){const b=d.local||{};state.keys={...b.keys};state.voice=b.voiceChatKey;applyModeControls(b.slotCastModes||{});render();loadedBindingSnapshot=bindingSnapshot();loadedBindingGeneration=d.bindingGeneration;}
        else status('Клавиши изменились. Считай их заново перед сохранением.','bad');
      }
      const list=$('#knownItems');const names=[...new Set((d.items||[]).filter(n=>typeof n==='string'&&/^item_[a-z0-9_]+$/.test(n)&&n!=='item_empty'))];list.replaceChildren(...names.map(name=>{const option=document.createElement('option');option.value=name;return option;}));
      const local=d.local||{}, keys=local.keys||{};
      /** @type {{title:string,detail:string,status:string,action?:string,target?:string}[]} */
      const rows=[];
      const fresh=d.gsiAgeMs!==null&&d.gsiAgeMs<5000;
      const toggleKey='Ctrl+Shift+'+(d.effectiveSettings?.hotkeys?.toggle||'F7');
      if(d.restartingDota)rows.push({title:'Перезапуск Dota',detail:'Ожидание завершения игры и запуска через Steam. Голосовые команды временно приостановлены.',status:'wait'});
      if(d.setupFailedAtStartup&&!fresh)rows.push({title:'Настройка GSI или запуск Dota завершились ошибкой',detail:'Приложение запущено для диагностики. Проверь конфиг, разрешения Windows и папку игры. Можно восстановить GSI вручную.',status:'bad',action:'Проверить GSI',target:'#repairGsi'});
      if(d.configInvalid)rows.push({title:'config.json не прочитан',detail:'Используются настройки по умолчанию. '+(d.configBackup?'Резервная копия: config.json.broken. ':'Резервная копия недоступна. ')+'Проверь настройки перед сохранением.',status:'bad'});
      rows.push({title:!d.dotaFound?'Dota 2 не найдена':!d.gsiInstalled?'Файл GSI не установлен':!d.gsiConfigMatches?'Файл GSI не соответствует настройкам':!d.itemsConfigured?'В GSI отсутствует инвентарь':'Dota 2 найдена, файл установлен',detail:(local.gsiPath||'Укажи папку Dota 2.')+(d.repairFailed?' Последнее восстановление не удалось; открой журнал.':''),status:d.dotaFound&&d.gsiInstalled&&d.gsiConfigMatches&&d.itemsConfigured?'good':'bad',action:d.dotaFound?'Проверить GSI':'Указать папку',target:d.dotaFound?'#repairGsi':'#pickDota'});
      $('#safeGraphics').textContent=d.diagnosticInput?'Графика: диагностический режим':d.safeGraphics?'Вернуть аппаратное ускорение':'Безопасный режим графики';
      updateVoiceButtons();
      $('#diagnosticMode').textContent=d.diagnosticInput?'Выключить диагностический режим':'Включить диагностический режим';
      if(d.inputRights?.dotaElevated===true&&d.inputRights?.appElevated===false)rows.unshift({title:'Несовпадение прав запуска',detail:'Dota с повышенными правами, Voice Invoker без них. Полностью закрой Steam и Dota и запусти обычным способом. Не отключай защиту Windows.',status:'bad'});
      else if(d.inputRights?.dotaElevated===false&&d.inputRights?.appElevated===false)rows.push({title:'Права запуска',detail:'Оба процесса без повышения прав (последняя проверка активной Dota).',status:'good'});
      const modes=d.effectiveSettings?.effectiveSpellSlotModes||{},imported=local.importedCastModes||{};
      const modeLabel=v=>v==='click'?'обычный':v==='quickcast'?'быстрый':'неизвестно';
      rows.push({title:'Режимы каста слотов',detail:['slot1','slot2'].map((k,i)=>'Слот '+(i+1)+': приложение '+modeLabel(modes[k])+', Dota (файл) '+modeLabel(imported[k])).join('; ')+'. Проверь фактический режим в игре. Если требуется ручной ЛКМ, режимы должны совпадать.',status:['slot1','slot2'].some(k=>imported[k]&&modes[k]&&imported[k]!==modes[k])?'bad':['slot1','slot2'].every(k=>imported[k]&&modes[k]===imported[k])?'good':'wait'});
      rows.push({title:'Параметр запуска -gamestateintegration',detail:(fresh?'GSI уже передаёт свежие данные; перезапуск не требуется.':d.launchFlag===true?'Параметр присутствует в запущенной Dota.':d.running===false?'Запусти Dota кнопкой справа.':d.launchFlag===false?'Перезапусти Dota для применения параметра.':'Не удалось проверить параметры процесса.')+' В сохранённых параметрах Steam: '+(d.savedLaunchFlag===true?'есть':d.savedLaunchFlag===false?'нет':'не проверено')+'.',status:fresh||d.launchFlag===true?'good':d.launchFlag===false?'bad':'wait',...(!fresh&&d.launchFlag!==true?{action:d.running===false?'Запустить Dota':'Перезапустить Dota',target:'#restartDota'}:{})});
      if(d.launchOptionsConflict===true)rows.push({title:'Конфликт сохранённых параметров Steam',detail:'Закрой игры и полностью выйди из Steam через меню «Выход», затем нажми «Перезапустить Dota». Программа исправит конфликтующие параметры с резервной копией, остальные сохранит.',status:'bad',action:'Исправить и запустить',target:'#restartDota'});
      if(d.launchOptionsIssue==='unreadable')rows.push({title:'Не удалось проверить сохранённые параметры Steam',detail:'Открой свойства Dota в Steam и проверь параметры запуска. Неизвестные или повреждённые настройки не перезаписываются.',status:'wait'});
      if(d.running===true)rows.push({title:'Оконный режим Dota без рамки',detail:d.windowedLaunch===true?'Параметры -windowed и -noborder присутствуют. Фактический режим окна проверь в настройках видео Dota.':d.windowedLaunch===false?'Нет полного набора параметров или есть -fullscreen. Если оверлей не виден, выбери окно без рамки в Dota или перезапусти игру.':'Параметры процесса недоступны. Если оверлей не виден, выбери окно без рамки в настройках видео Dota.',status:d.windowedLaunch===true?'good':'wait',...(d.windowedLaunch!==true?{action:'Перезапустить Dota',target:'#restartDota'}:{})});
      const hp=d.heroProfile||{};
      $('#currentHero').textContent=hp.name||'Авто';
      if(settingsConfig){
        const profileKey=JSON.stringify([hp.hero,hp.mode,hp.manual,hp.gsiHero,hp.form,(d.heroAbilities||[]).length]);
        if(profileKey!==lastPhrasesProfileKey){lastPhrasesProfileKey=profileKey;settingsConfig.heroProfile=hp;settingsConfig.heroAbilities=d.heroAbilities||[];buildHeroPhrases(settingsConfig);buildScreamThresholds(settingsConfig);refreshZones();}
      }
      const hpMode=hp.mode==='active'?'активен':hp.mode==='preview'?'предпросмотр':hp.mode==='mismatch'?'не совпадает с GSI':hp.mode==='invoker'?'Инвокер':hp.mode==='unavailable'?'недоступен':'ожидание';
      const invokerProfile=!hp.hero||hp.mode==='invoker'||hp.hero==='npc_dota_hero_invoker';
      const profileActive=hp.mode==='active'||hp.mode==='invoker';
      const heroName=settingsConfig?.heroProfiles?.find(h=>h.id===d.hero)?.displayName||hp.name||'—';
      const keySummary=invokerProfile
        ? 'Сферы '+[keys.quas,keys.wex,keys.exort].join(' ')+', Invoke '+(keys.invoke||'—')+', способности '+[keys.slot1,keys.slot2].join(' ')
        : 'Способности '+[keys.quas,keys.wex,keys.exort].join(' ')+', ультимейт '+(keys.invoke||'—')+', доп. '+[keys.slot1,keys.slot2].join(' ');
      rows.push({title:fresh?(d.hero==='npc_dota_hero_invoker'?'Данные Dota получены — Invoker':d.hero?'Данные Dota получены — '+heroName:'Данные идут, герой не выбран'):d.running===false?'Dota не запущена':d.gsiRejected?'GSI: неверный токен':d.gsiAgeMs===null?(d.running===null?'Статус Dota неизвестен, данных нет':'Dota запущена, но данных нет'):'GSI: данные устарели',detail:fresh?(d.hero==='npc_dota_hero_invoker'?(d.alive?'Герой жив. '+(d.selected===false?'Инвокер не выделен. ':d.selected===true?'Инвокер выделен. ':'Выделение не сообщается GSI. ')+'Слоты: '+(d.slots||[]).join(', '):'Герой мёртв, каст блокируется.'):d.hero?(profileActive?'Профиль активен'+(hp.form?' · форма: '+hp.form:'')+(hp.grammar?' · фраз: '+hp.grammar.length:'')+(d.alive?'':' · герой мёртв'):'Профиль не совпадает с GSI или недоступен')+'.':'Герой появится в тренировочном режиме или матче.'):d.running===false?'Проверка продолжится после запуска игры.':d.gsiRejected?'Восстанови GSI и перезапусти Dota.':d.running===null?'Статус игры неизвестен. Проверь запуск и GSI.':'Проверь GSI, перезапусти игру после установки файла и войди в тренировочный режим. Без свежего GSI голосовые нажатия остановлены; ручное управление доступно.',status:fresh?(profileActive&&d.alive?'good':'wait'):d.running===false||d.running===null||d.gsiAgeMs!==null?'wait':'bad',action:fresh?'Обновить статус':d.running===false?'Запустить Dota':'Исправить GSI и перезапустить Dota',target:fresh?'#refreshReport':'#restartDota'});
      rows.push({title:'Профиль героя: '+(hp.name||'—'),detail:hpMode+(hp.form?' · форма: '+hp.form:'')+(hp.grammar?' · фраз: '+hp.grammar.length:'')+(hp.manual?' · ручной выбор':'')+(hp.gsiHero?' · GSI: '+hp.gsiHero.replace('npc_dota_hero_',''):''),status:hp.mode==='active'||hp.mode==='invoker'?'good':hp.mode==='mismatch'?'bad':'wait'});
      rows.push({title:d.bindingMatches===true?'Клавиши и режим каста совпадают с Dota':d.bindingMatches===false?'Клавиши Dota требуют проверки':'Клавиши и режим каста',detail:keySummary+', голос '+(local.voiceChatKey||'—')+'. '+(d.bindingsChanged?(d.bindingNotice||'Бинды изменились; проверь настройки.'):d.bindingMatches===true?'Совпадение проверено.':'Считай бинды, проверь и сохрани настройки.')+(d.bindingWatching?' Отслеживание файла активно.':' Отслеживание файла не подключено.')+(d.bindingsIssue?' Причина: '+({'steam-not-found':'Steam не найден','account-unknown':'не удалось однозначно определить аккаунт','bindings-unreadable':'файл клавиш недоступен','process-unavailable':'проверка процесса недоступна'}[d.bindingsIssue]||'проверка недоступна')+'.':'')+((local.bindingWarnings||[]).length?' '+local.bindingWarnings.join('; '):'')+' Предметы: '+['item1','item2','item3','item4','item5','item6','neutral','teleport'].map(k=>keys[k]||'—').join(' '),status:d.bindingMatches===true&&!d.bindingWarningsCount&&!d.bindingsChanged?'good':'wait',action:'Импортировать',target:'#importBinds'});
      updateKeyLabels(hp);
      rows.push({title:d.voiceReady?'Распознавание речи готово':'Распознавание речи не готово',detail:local.voiceMessage||'Ожидание модели и микрофона.',status:d.voiceReady?'good':d.voiceFailed||!d.modelAvailable?'bad':'wait',...(!d.voiceReady&&!voiceLoading()?{action:'Перезапустить распознавание',target:'#restartVoice'}:{})});
      rows.push({title:d.testOnly?'Тестовый режим без игровых нажатий':d.hookReady&&d.enabled&&d.inputReady?'Клавиши перехватываются':d.hookReady&&d.enabled?'Ручные клавиши доступны':d.hookReady?'Голосовой каст выключен':'Нативный хук не готов',detail:d.testOnly?'Игровые действия отключены.':d.hookReady?(d.enabled&&!d.inputReady?'Ожидание свежего GSI или готовности голоса; ручное управление не блокируется.':toggleKey+' — переключить активность.'):(d.hookFailed?'Поток хука завершился с ошибкой. ':'Хук ещё не готов. ')+(local.hookError?local.hookError+' ':'')+'Проверь журнал запуска и блокировку антивирусом.',status:d.hookReady?(d.enabled||d.testOnly?'good':'wait'):'bad'});
      if(d.chatOpen&&!d.testOnly)rows.push({title:'Хук считает чат открытым',detail:'Если чат уже закрыт, нажми Esc в Dota или выключи и включи голосовой каст ('+toggleKey+').',status:'wait'});
      if(d.lastCastStatus==='failed'||d.lastCastStatus==='refused')rows.push({title:'Последний голосовой каст не выполнен',detail:({'focus':'Dota потеряла фокус','chat':'Чат Dota открыт','busy':'Предыдущий ввод ещё не завершён','disabled':'Голосовой каст выключен','voice-not-ready':'Голосовой движок не готов','input-not-ready':'Голос или GSI не готовы','invoke-unconfirmed':'Invoke не подтверждён: проверь выделение героя, клавиши и перезарядку','game-state':'Отказ по состоянию игры: например, перезарядка, смерть, пустой слот','input-error':'Ошибка ввода; проверь журнал'}[d.lastCastReason]||'См. журнал')+'. Это не всегда ошибка программы.',status:'wait'});
      rows.push({title:'Модель и версия',detail:d.version+' · '+(d.modelVerified?(d.modelVersion||'v2')+': SHA-256 OK':'Расширенная модель не подтверждена')+' · '+d.activePhrases+' активных фраз · '+d.profile+' · порт '+d.port+(d.experimentalActive?' · экспериментальный режим'+(d.experimentalModel?' ('+d.experimentalModel+')':''):''),status:d.modelVerified&&d.serverReady?'good':'wait'});
      if(!d.modelDictionaryReady)rows.push({title:'Словарь пользовательских фраз недоступен',detail:'Новые фразы нельзя проверить. Проверь модель и журнал.',status:'bad'});
      if(d.testOnly)rows.unshift({title:'Тест: текст распознавания / совпавшие команды',detail:(d.lastTest?.transcript||'Произнеси фразу')+' / '+(d.lastTest?.matched?.join(' / ')||'Нет совпадений')+'. Каст в игре отключён. В разделе «Микрофон → Модель, декодер и тест распознавания» отключи тест и перезапусти приложение.',status:'wait'});
      else if(d.voiceReady&&d.enabled)rows.push({title:d.listening?'Прослушивание активно':'Ожидание голосовой команды',detail:d.effectiveSettings?.listen==='always'?'Постоянное прослушивание.':(d.lastListenIssue?({'listen-rejected-focus':'Последнее нажатие: активное окно не совпало с Dota. ','listen-rejected-disabled':'Последнее нажатие: голосовой каст выключен. ','listen-rejected-chat':'Последнее нажатие: открыт чат. ','listen-rejected-modifier':'Последнее нажатие: зажат Ctrl или Alt. '}[d.lastListenIssue]||''):'')+'Зажми '+(local.voiceChatKey||'назначенную клавишу')+' при активной Dota.',status:d.lastListenIssue&&d.effectiveSettings?.listen!=='always'?'wait':'good'});
      const seenTargets=new Set();
      for(const row of rows){
        if(!row.target)continue;
        if(seenTargets.has(row.target)||row.target==='#importBinds'){delete row.action;delete row.target;}
        else seenTargets.add(row.target);
      }
      for(const button of $('#diagnosticActions').querySelectorAll('button'))button.hidden=seenTargets.has('#'+button.id);
      const key=JSON.stringify(rows);if(key===lastDiagKey)return;lastDiagKey=key;host.replaceChildren();
      for(const row of rows){
        const el=document.createElement('div'),mark=document.createElement('span'),body=document.createElement('div'),title=document.createElement('div'),detail=document.createElement('div');
        el.className='diag-row';mark.className='diag-mark '+row.status;mark.textContent=row.status==='good'?'✓':row.status==='bad'?'×':'!';mark.setAttribute('aria-label',row.status==='good'?'Готово':row.status==='bad'?'Ошибка':'Проверить');body.className='diag-body';title.className='diag-title';title.textContent=row.title;detail.className='diag-detail';detail.textContent=row.detail;body.append(title,detail);el.append(mark,body);
        if(row.action&&row.target){const b=document.createElement('button');b.className='control';b.textContent=row.action;b.onclick=()=>$('#'+row.target.slice(1)).click();el.append(b);}host.append(el);
      }
      const bad=rows.filter(x=>x.status==='bad').length,wait=rows.filter(x=>x.status==='wait').length;
      const summary=$('#diagSummary');summary.className='diag-summary '+(bad?'bad':wait?'wait':'');summary.textContent=bad?'Нужно исправить: '+bad+(wait?' · Проверить: '+wait:''):wait?'Ожидание / требуется проверка: '+wait:'Все проверки пройдены';
    }catch(e){for(const button of $('#diagnosticActions').querySelectorAll('button'))button.hidden=false;lastDiagKey='';$('#diagnostics').textContent='Диагностика недоступна: '+e.message;$('#diagSummary').textContent='Не удалось получить состояние';$('#diagSummary').className='diag-summary bad';}finally{diagnosticsBusy=false;}
  }
  $('#refreshReport').onclick=()=>refreshDiagnostics(true);
  async function repairDiagnostic(pick=false,restart=false){
    const b=$('#repairGsi'),p=$('#pickDota'),r=$('#restartDota');if(b.disabled||p.disabled||r.disabled)return;b.disabled=p.disabled=r.disabled=true;
    if(restart)status('Ожидание подтверждения и перезапуска Dota…','ok');
    try{const response=await fetch(restart?'/restart-dota':pick?'/pick-dota':'/repair-gsi',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const d=await response.json();status(d.message||d.error,d.ok?'ok':'bad');await refreshDiagnostics(true);}catch(e){status(e.message,'bad');}finally{b.disabled=p.disabled=r.disabled=false;}
  }
  $('#repairGsi').onclick=()=>repairDiagnostic();
  $('#pickDota').onclick=()=>repairDiagnostic(true);
  $('#restartDota').onclick=()=>repairDiagnostic(false,true);
  async function restartVoiceAction(options={}){
    if(voiceRestartRequest||(!('safeGraphics' in options)&&voiceLoading()))return;
    voiceRestartRequest=true;
    updateVoiceButtons();
    try{
      const response=await fetch('/restart-voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(options)});
      if(!response.ok)throw Error('HTTP '+response.status);
      status('Распознавание перезапускается','ok');
      await refreshDiagnostics();
    }catch(e){status(e.message,'bad');}
    finally{voiceRestartRequest=false;updateVoiceButtons();}
  }
  $('#restartVoice').onclick=()=>restartVoiceAction();
  $('#importV3Model').onclick=async()=>{
    try{
      const response=await fetch('/import-v3.1-model',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const result=await response.json();
      if(result.canceled)return;
      if(!result.ok)throw Error(result.error||'Не удалось импортировать V3.1');
      $('#useV3Preview').checked=true;
      $('#v3ModelHint').textContent='Архив V3.1 проверен. Сохрани настройки и перезапусти.';
      status('V3.1 импортирована, сохрани настройки и перезапусти.');
    }catch(e){status(e.message,'bad');}
  };
  $('#resetVoiceCache').onclick=()=>restartVoiceAction({resetCache:true});
  $('#safeGraphics').onclick=()=>restartVoiceAction({safeGraphics:!report?.safeGraphics});
  $('#diagnosticMode').onclick=async()=>{if(!report)return;const b=$('#diagnosticMode');b.disabled=true;try{const r=await fetch('/restart-voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({diagnosticInput:!report.diagnosticInput})});if(!r.ok)throw Error('HTTP '+r.status);status('Перезапуск приложения…','ok');}catch(e){status(e.message,'bad');b.disabled=false;}};
  $('#exportLogs').onclick=async()=>{try{const r=await fetch('/export-logs',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(r.status===409)return;if(!r.ok)throw Error('HTTP '+r.status);status('Архив сохранён. Проверь личные данные перед отправкой.','ok');}catch(e){status(e.message,'bad');}};
  $('#supportTelegram').onclick=async()=>{try{const r=await fetch('/support-telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('HTTP '+r.status);}catch(e){status(e.message,'bad');}};
  $('#supportIssues').onclick=async()=>{try{const r=await fetch('/support-issues',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('HTTP '+r.status);}catch(e){status(e.message,'bad');}};
  $('#openLogs').onclick=async()=>{try{const r=await fetch('/open-logs',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('HTTP '+r.status);}catch(e){status(e.message,'bad');}};
  $('#copyReport').onclick=async()=>{try{const r=await fetch('/copy-report',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('HTTP '+r.status);status('Отчёт скопирован','ok');}catch(e){status(e.message,'bad');}};
  $('#previewAbility').onclick=async()=>{try{const r=await fetch('/preview-ability',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Оверлей не готов: '+r.status);status('Показана только анимация, без игровых нажатий','ok');}catch(e){status(e.message,'bad');}};
  refreshDiagnostics();setInterval(refreshDiagnostics,2000);
  function buildItemPhrases(c){
    const host=$('#itemPhrases');host.replaceChildren();
    const plural=new Intl.PluralRules('ru');
    for(const slot of c.itemSlots||[]){
      const details=document.createElement('details'),summary=document.createElement('summary'),area=document.createElement('textarea');
      area.className='control';area.style.width='100%';area.rows=4;area.dataset.itemPhrase=slot.id;area.placeholder='Одна фраза на строку';area.value=itemLines(slot.id,c.itemPhrases?.[slot.id]||[]);
      const update=()=>{
        const count=area.value.split(/\r?\n/).filter(x=>x.trim()).length;
        const word={one:'фраза',few:'фразы'}[plural.select(count)]||'фраз';
        summary.textContent=slot.name+' — '+count+' '+word;
      };
      const feedback=document.createElement('div');feedback.dataset.dictionary='item';
      bindDictionary(area,feedback,()=>{});
      area.oninput=()=>{update();status('Есть несохранённые изменения');};update();details.append(summary,area,feedback);host.append(details);
    }
    if(!c.dictionaryReady)$('#wordResults').textContent='Словарь не загружен: новые фразы нельзя проверить.';
  }
  $('#wordFind').onclick=async()=>{try{const q=$('#wordSearch').value;const d=await (await fetch('/dictionary?q='+encodeURIComponent(q))).json();$('#wordResults').textContent=d.ready?(d.exact?'Слово есть. ':'')+([...(d.similar||[]),...d.matches].filter((w,i,a)=>a.indexOf(w)===i).join(', ')||'Нет совпадений'):'Словарь недоступен';}catch(e){status(e.message,'bad');}};
  $('#copyLaunchFlag').onclick=async()=>{try{const r=await fetch('/copy-launch-flag',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('HTTP '+r.status);status('Скопировано. Steam → Dota 2 → Свойства → Параметры запуска: добавь к существующим.','ok');}catch(e){status(e.message,'bad');}};
  function applyModeControls(modes){for(const id of ['slot1','slot2'])$('#'+id+'Mode').value=modes[id]||'';for(const el of /** @type {NodeListOf<HTMLSelectElement>} */ (document.querySelectorAll('[data-item-mode]')))el.value=modes[el.dataset.itemMode]||'quickcast';}
  function bindingSnapshot(){return JSON.stringify([state.keys,state.voice,$('#slot1Mode').value,$('#slot2Mode').value,[.../** @type {NodeListOf<HTMLSelectElement>} */ (document.querySelectorAll('[data-item-mode]'))].map(e=>e.value)]);}
  $('#importBinds').onclick=async()=>{
    try{const d=await (await fetch('/import-bindings',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).json();if(!d.ok)throw Error(d.error);
      const {voice,...keys}=d.keys;Object.assign(state.keys,keys);if(voice)state.voice=voice;
      if($('#syncQuickcast').checked)applyModeControls(d.slotCastModes);
      loadedBindingGeneration=d.bindingGeneration;loadedBindingSnapshot=bindingSnapshot();
      render();status('Импортировано '+Object.keys(d.keys).length+' клавиш. Проверь и сохрани. '+d.warnings.join('; ')+(!voice?' Голосовой чат Dota не назначен; клавиша прослушивания сохранена.':''),d.warnings.length?'bad':'ok');
    }catch(e){status('Импорт: '+e.message,'bad');}
  };
  function addItemMode(name='',mode='quickcast'){
    const row=document.createElement('div'),input=document.createElement('input'),select=document.createElement('select'),remove=document.createElement('button');
    row.className='row';input.className='control';input.style.flex='1';input.style.minWidth='0';input.placeholder='item_…';input.setAttribute('list','knownItems');input.setAttribute('aria-label','Внутреннее имя предмета');input.dataset.itemName='1';input.value=name;
    select.className='control';select.dataset.itemOverride='1';select.add(new Option('Быстрый каст','quickcast'));select.add(new Option('Обычный каст','click'));select.value=mode;
    remove.className='control';remove.textContent='×';remove.title='Вернуть режим слота';remove.onclick=()=>{row.remove();status('Есть несохранённые изменения');};
    row.append(input,select,remove);$('#itemCastModes').append(row);
  }
  $('#addItemMode').onclick=()=>addItemMode();
  function addNamedItem(name='',phrases=[]){
    const block=document.createElement('div'),row=document.createElement('div'),input=document.createElement('input'),area=document.createElement('textarea'),remove=document.createElement('button'),feedback=document.createElement('div');
    block.className='panel';row.className='row';input.className='control';input.style.flex='1';input.style.minWidth='0';input.placeholder='item_rod_of_atos';input.setAttribute('list','knownItems');input.dataset.namedItem='1';input.value=name;
    remove.textContent='×';remove.title='Удалить фразы предмета';remove.onclick=()=>{block.remove();status('Есть несохранённые изменения');};
    area.className='control';area.style.width='100%';area.rows=3;area.placeholder='Одна фраза на строку';area.value=itemLines(name,phrases);area.dataset.namedPhrase='1';
    feedback.dataset.dictionary='named-item';bindDictionary(area,feedback,()=>{});
    area.addEventListener('input',()=>status('Есть несохранённые изменения'));input.addEventListener('input',()=>status('Есть несохранённые изменения'));
    row.append(input,remove);block.append(row,area,feedback);$('#namedItemPhrases').append(block);
  }
  function validateItemName(name){
    if(!/^item_[a-z0-9_]{1,100}$/.test(name)||name.startsWith('item_slot_')||name==='item_empty')throw Error('Укажи внутреннее имя предмета item_…');
  }
  function itemFields(input,id){
    const db=document.createElement('label'),seconds=document.createElement('label');
    db.append(input,'дБ');
    seconds.append(itemTime(id),'с');
    return [db,seconds];
  }
  function addNamedScream(name=''){
    const row=document.createElement('div'),item=document.createElement('input'),remove=document.createElement('button');
    row.className='row';
    item.className='control';item.placeholder='item_rod_of_atos';item.setAttribute('list','knownItems');
    item.setAttribute('aria-label','Имя предмета для крика');item.dataset.screamName='1';item.value=name;
    const input=document.createElement('input');
    input.type='number';input.className='control';input.min='-60';input.max='0';input.step='0.5';
    input.placeholder='выкл';input.dataset.namedScream='1';input.setAttribute('aria-label','Порог предмета, дБ');
    const saved=state.screamThresholds[name];
    input.value=Number.isFinite(saved)?String(saved):'';
    remove.textContent='×';remove.title='Удалить порог предмета';
    remove.onclick=()=>{row.remove();refreshZones();status('Есть несохранённые изменения');};
    row.oninput=()=>status('Есть несохранённые изменения');
    row.append(item,...itemFields(input,name),remove);
    $('#namedScreamThresholds').append(row);
  }
  $('#addNamedScream').onclick=()=>addNamedScream();
  $('#addNamedItem').onclick=()=>addNamedItem();
  function collectNamedItems(){
    const out={};
    for(const block of $('#namedItemPhrases').children){
      const name=(/** @type {HTMLInputElement} */(block.querySelector('[data-named-item]'))).value.trim().toLowerCase();
      const phrases=(/** @type {HTMLTextAreaElement} */(block.querySelector('[data-named-phrase]'))).value.split(/\r?\n/).filter(p=>p.trim());
      if(!name&&!phrases.length)continue;
      validateItemName(name);
      if(Object.hasOwn(out,name))throw Error('Предмет указан дважды: '+name);
      out[name]=phrases;
    }return out;
  }
  function collectItemModes(){
    const out={};
    for(const row of $('#itemCastModes').children){
      const name=(/** @type {HTMLInputElement} */ (row.querySelector('input'))).value.trim().toLowerCase();
      if(!/^item_[a-z0-9_]{1,100}$/.test(name))throw Error('Укажи внутреннее имя предмета item_…');
      if(Object.hasOwn(out,name))throw Error('Предмет указан дважды: '+name);
      out[name]=(/** @type {HTMLSelectElement} */ (row.querySelector('select'))).value;
    }return out;
  }
  function collectHotkeys(){
    const values=Object.fromEntries([.../** @type {NodeListOf<HTMLSelectElement>} */(document.querySelectorAll('[data-hotkey]'))].map(el=>[el.dataset.hotkey,el.value]));
    if(new Set(Object.values(values)).size!==6)throw Error('Горячие клавиши должны быть разными');
    return values;
  }
  $('#resetHotkeys').onclick=()=>{[.../** @type {NodeListOf<HTMLSelectElement>} */(document.querySelectorAll('[data-hotkey]'))].forEach((el,i)=>el.value='F'+(i+7));status('Есть несохранённые изменения');};
  function collect() {
    const labels=Object.fromEntries(Object.entries(phraseLabels).filter(([id])=>!id.startsWith('item_')));
    function commands(id,lines){
      const seen=new Set();
      return lines.map(line=>{
        const {spoken,label}=splitLabel(line),key=phraseKey(spoken);
        if(seen.has(key))throw Error('Команда повторяется: '+spoken);
        seen.add(key);
        if(label)(labels[id]??=Object.create(null))[key]=label;
        return spoken;
      });
    }
    const named=collectNamedItems();
    for(const id of Object.keys(named))named[id]=commands(id,named[id]);
    return {
      phraseLabels:labels,
      hotkeys:collectHotkeys(),
      ...($('#inputHoldMs').disabled?{}:{inputHoldMs:Number($('#inputHoldMs').value),debugSteps:$('#debugSteps').checked}),
      keys: state.keys,
      bindingGeneration:loadedBindingGeneration,autoSyncBindings:$('#autoSyncBindings').checked,syncQuickcast:$('#syncQuickcast').checked,bindingNotifications:$('#bindingNotifications').checked,
      disabledPhrases: selectedExclusions(),
      disabledHeroPhrases: state.disabledHeroPhrases,
      customHeroPhrases: collectCustomHeroPhrases(),
      ...Object.fromEntries(displayKeys.map(id=>[id,$('#'+id).checked])),
      screamEnabled: $('#screamEnabled').checked,
      screamOverlay: $('#screamOverlay').checked,
      selectHeroBeforeCast: $('#selectHeroBeforeCast').checked,
      screamThresholds: collectScreamThresholds(),
      abilityHoldMs: collectHolds(),
      hudScale:Number($('#hudScale').value),hudOpacity:Number($('#hudOpacity').value),confidence:Number($('#confidence').value),
      screamStartDb: Number($('#screamStartDb').value),
      screamHoldMs: Math.round(Number($('#screamHoldSec').value) * 1000),
      customSpellPhrases: collectCustomHeroPhrases('#phrases'),
      experimentalModel:(/** @type {HTMLInputElement} */ (document.querySelector('input[name=experimentalModel]:checked')))?.value||'',
      experimentalFrames:(/** @type {HTMLInputElement} */ (document.querySelector('input[name=experimentalModel]:checked')))?.value==='frames3',
      useV3:$('#useV3Preview').checked,
      useV3Preview:$('#useV3Preview').checked,
      heroProfileMode:(/** @type {HTMLInputElement} */ (document.querySelector('input[name=heroProfileMode]:checked')))?.value||'auto',
      manualHero:$('#manualHero').value,
      autorun:$('#autorun').checked,
      testOnly: $('#testOnly').checked,
      slotCastModes: {slot1:$('#slot1Mode').value,slot2:$('#slot2Mode').value,...Object.fromEntries([.../** @type {NodeListOf<HTMLSelectElement>} */ (document.querySelectorAll('[data-item-mode]'))].map(e=>[e.dataset.itemMode,e.value]))},
      itemCastModes: collectItemModes(),namedItemPhrases:named,
      itemPhrases: Object.fromEntries([.../** @type {NodeListOf<HTMLTextAreaElement>} */ (document.querySelectorAll('[data-item-phrase]'))].map(e=>[e.dataset.itemPhrase,commands(e.dataset.itemPhrase,e.value.split(/\r?\n/).filter(p=>p.trim()))])),
      voiceChatKey: state.voice,
      castMode: (/** @type {HTMLInputElement} */ (document.querySelector('input[name=castMode]:checked')))?.value,
      listen: (/** @type {HTMLInputElement} */ (document.querySelector('input[name=listen]:checked')))?.value,
      microphone: $('#mic').value,
      blockKeys: [.../** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name=block]:checked'))].map((i) => i.value),
    };
  }

  async function transfer(importing){
    try{
      const response=await fetch(importing?'/import-config':'/export-config',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if(response.status===204)return;
      const data=await response.json();
      if(!response.ok)throw Error(data.error);
      if(importing)location.reload();
      else status('Сохранённые настройки экспортированы','ok');
    }catch(error){status(error.message,'bad');}
  }
  $('#exportConfig').onclick=()=>transfer(false);
  $('#importConfig').onclick=()=>transfer(true);
  $('#resetHud').onclick=async()=>{
    try{
      const response=await fetch('/reset-hud',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if(!response.ok)throw Error('Позиция не сброшена');
      status('Панель возвращена под таймер','ok');
    }catch(error){status(error.message,'bad');}
  };
  async function save() {
    for(const key of ['hudScale','hudOpacity','confidence']){
      const field=$('#'+key);
      if(!field.value||!field.reportValidity())throw Error('Проверь масштаб, непрозрачность и уверенность');
    }
    clampScreamStart();
    const hold=$('#screamHoldSec');
    hold.value=String(Math.max(0.1,Math.min(60,hold.value===''?0.5:Number(hold.value))));
    for(const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('[data-scream-threshold],[data-named-scream]'))){
      if(input.value!=='')input.value=String(Math.max(-60,Math.min(0,Number(input.value))));
    }
    // Server revalidates the full proposed config, including duplicate commands.
    const res = await fetch('/config', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(collect()),
    });
    const r = await res.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.error || 'HTTP ' + res.status);
    loadedBindingSnapshot=bindingSnapshot();
    if(settingsConfig){
      settingsConfig.disabledHeroPhrases=state.disabledHeroPhrases;
      state.customHeroPhrases=collectCustomHeroPhrases();
      settingsConfig.customHeroPhrases=state.customHeroPhrases;
      state.screamThresholds=collectScreamThresholds();
      settingsConfig.screamThresholds=state.screamThresholds;
    }
  }

  $('#screamStartDb').addEventListener('change',clampScreamStart);
  $('#save').onclick = async () => {
    try { await save(); status('Сохранено. Фразы и панель обновлены. Для смены клавиш, микрофона, модели или тестового режима перезапусти приложение.', 'ok'); }
    catch (e) { status('Не сохранилось: ' + e.message, 'bad'); }
  };
  $('#restart').onclick = async () => {
    try {
      await save();
      status('Сохранено, перезапускаю…', 'ok');
      const res = await fetch('/restart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
    } catch (e) { status('Не сохранилось: ' + e.message, 'bad'); }
  };
  document.addEventListener('change', () => status('Есть несохранённые изменения'));

  fetch('/config').then((r) => r.json()).then((c) => {
    settingsConfig=c;
    Object.assign(phraseLabels,c.phraseLabels||{});
    for(const key of ['hudScale','hudOpacity','confidence'])$('#'+key).value=String(c[key]??(key==='confidence'?0:100));
    for(const id of displayKeys)$('#'+id).checked=c[id]??(id!=='obsLive');
    $('#obsLive').disabled=!$('#obsEnabled').checked;
    if(c.unlockUntil>Date.now())showUnlock(c.unlockUntil);
    $('#currentHero').textContent=c.heroProfile?.name||'Авто';
    state.keys = { ...c.keys };
    state.disabledHeroPhrases = { ...(c.disabledHeroPhrases || {}) };
    state.customHeroPhrases = { ...(c.customHeroPhrases || {}) };
    state.screamThresholds = { ...(c.screamThresholds || {}) };
    state.abilityHoldMs = { ...(c.abilityHoldMs || {}) };
    $('#screamEnabled').checked = c.screamEnabled === true;
    $('#screamOverlay').checked = c.screamOverlay !== false;
    $('#screamStartDb').value = String(c.screamStartDb ?? c.screamDefaults?.minDb ?? -26);
    $('#screamHoldSec').value = String((c.screamHoldMs ?? 500) / 1000);
    $('#selectHeroBeforeCast').checked = c.selectHeroBeforeCast === true;
    for(const el of /** @type {NodeListOf<HTMLSelectElement>} */(document.querySelectorAll('[data-hotkey]'))){if(c.hotkeys?.[el.dataset.hotkey])el.value=c.hotkeys[el.dataset.hotkey];}
    state.slotModes=c.slotCastModes||{};buildItemPhrases(c);
    const itemIds=new Set([...Object.keys(state.screamThresholds),...Object.keys(state.abilityHoldMs)]);
    for(const id of itemIds)if(id.startsWith('item_')&&!id.startsWith('item_slot_'))addNamedScream(id);
    for(const [name,phrases] of Object.entries(c.namedItemPhrases||{}))addNamedItem(name,Array.isArray(phrases)?phrases:[]);
    for(const [name,mode] of Object.entries(c.itemCastModes||{}))addItemMode(name,String(mode));
    state.voice = String(c.voiceChatKey || '').toUpperCase();
    for (const k of Object.keys(state.keys)) state.keys[k] = String(state.keys[k]).toUpperCase();
    const pick = (name, v) => { const i = /** @type {HTMLInputElement} */ (document.querySelector(`input[name=${name}][value="${v}"]`)); if (i) i.checked = true; };
    pick('castMode', c.castMode);
    pick('listen', c.listen);
    for (const n of c.blockKeys) pick('block', n);
    buildPhrases(c);
    lastPhrasesProfileKey=JSON.stringify([c.heroProfile?.hero,c.heroProfile?.mode,c.heroProfile?.manual,c.heroProfile?.gsiHero,c.heroProfile?.form,(c.heroAbilities||[]).length]);
    $('#inputHoldMs').value=String(c.inputHoldMs||0);$('#debugSteps').checked=c.debugSteps===true;
    $('#inputHoldMs').disabled=$('#debugSteps').disabled=c.diagnosticInput===true;
    pick('experimentalModel',c.experimentalModel||(c.experimentalFrames?'frames3':''));
    $('#useV3Preview').checked=c.useV3!==undefined?c.useV3===true:c.useV3Preview===true;
    if(c.v3Imported||c.v3PreviewImported)$('#v3ModelHint').textContent='Архив V3.1 проверен. Включи модель и перезапусти; проверка SHA-256 при запуске.';
    const heroSelect=$('#manualHero');
    heroSelect.replaceChildren(new Option('—',''),...(c.heroProfiles||[]).map(h=>new Option((h.displayName||h.name)+' · '+h.name,h.id)));
    heroSelect.value=c.manualHero||'';
    pick('heroProfileMode',c.heroProfileMode||'auto');
    $('#autorun').checked=c.autorun?.enabled===true;
    $('#testOnly').checked=c.testOnly;
    $('#slot1Mode').value=c.slotCastModes?.slot1||'';
    $('#slot2Mode').value=c.slotCastModes?.slot2||'';
    initMic(c.microphone || '').catch(e=>status('Микрофон: '+e.message,'bad'));
    build();
    updateKeyLabels(c.heroProfile);
    render();
    $('#autoSyncBindings').checked=c.autoSyncBindings;$('#syncQuickcast').checked=c.syncQuickcast;$('#bindingNotifications').checked=c.bindingNotifications;
    loadedBindingGeneration=c.bindingGeneration;loadedBindingSnapshot=bindingSnapshot();
    if(c.firstRun&&!c.autoSyncBindings)$('#importBinds').click();
  }).catch(() => status('Не удалось загрузить настройки. Открой Voice Invoker заново.', 'bad'));
