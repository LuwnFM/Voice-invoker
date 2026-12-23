  const params = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--scale', params.get('scale') || '1');
  const soundOn = params.get('sound') === '1';
  // Распознавание работает только в окне поверх игры (?voice=1), не в OBS
  const VOICE = params.get('voice') === '1';
  const ICON = (id) => `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/abilities/${id}.png`;
  const $ = (id) => document.getElementById(id);

  const panel=$('mic');
  let display={}, position=null, editing=null, countdown;
  function placePanel(){
    if(!position){panel.style.left='';panel.style.top='';return;}
    if(!panel.offsetWidth)return;
    const rect=panel.getBoundingClientRect();
    const x=Math.max(0,window.innerWidth-rect.width)*position.x;
    const y=Math.max(0,window.innerHeight-rect.height)*position.y;
    panel.style.left=(x+rect.width/2)+'px';
    panel.style.top=y+'px';
  }
  function pointer(kind){
    if(!editing)return;
    const {x,y,width,height}=panel.getBoundingClientRect();
    window.hudBridge.pointer({kind,id:editing.id,rect:{x,y,width,height}});
  }
  function layoutHud(){
    placePanel();
    if(editing)pointer('bounds');
  }
  new window.ResizeObserver(layoutHud).observe(panel);
  window.addEventListener('resize',layoutHud);
  if(VOICE && window.hudBridge){
    panel.addEventListener('pointerdown',e=>{
      if(!editing||e.button!==0)return;
      panel.setPointerCapture(e.pointerId);
      pointer('start');
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])panel.addEventListener(type,()=>pointer('end'));
    window.hudBridge.onEdit(data=>{
      position=data.position;
      if(!data.until){
        editing=null;
        clearInterval(countdown);
        panel.classList.remove('editing');
        placePanel();
        if(data.saved===false)toast('Не удалось сохранить положение панели','#ff9876');
        return;
      }
      if(!editing || editing.id!==data.id){
        editing=data;
        panel.classList.add('editing');
        const update=()=>{panel.dataset.edit='Перетащи · '+Math.max(0,Math.ceil((data.until-Date.now())/1000))+' с';};
        update();
        clearInterval(countdown);
        countdown=setInterval(update,200);
      }
      layoutHud();
    });
  }

  // ---------- Звук ----------
  // sounds/keys.wav — 12 щелчков клавиш подряд по 80 мс, играет случайный щелчок
  const SLOT = 0.08, CLIPS = 12;
  let sfxCtx, keysBuf, lastClip = -1;
  if (soundOn) {
    sfxCtx = new AudioContext();
    fetch('/sounds/keys.wav').then((r) => checkedResponse(r).arrayBuffer()).then((b) => sfxCtx.decodeAudioData(b))
      .then((buf) => { keysBuf = buf; }).catch(e => logOverlayProblem('sound-load',e));
  }
  function keyClick({ vol = 0.22, tone = 1, delay = 0 } = {}) {
    if (!soundOn || !keysBuf) return;
    try {
      let i;
      do i = Math.floor(Math.random() * CLIPS); while (i === lastClip); // без повтора подряд
      lastClip = i;
      const src = sfxCtx.createBufferSource(), g = sfxCtx.createGain();
      src.buffer = keysBuf;
      src.playbackRate.value = tone * (0.96 + Math.random() * 0.08);
      g.gain.value = vol;
      src.connect(g).connect(sfxCtx.destination);
      src.start(sfxCtx.currentTime + delay, i * SLOT, SLOT);
    } catch (e) {logOverlayProblem('sound-play',e);}
  }

  let toastTimer;
  function toast(text, color, ms = 1800) {
    const el = $('toast');
    el.textContent = text;
    el.style.color = color;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function setStatus(text, bad) {
    const el = $('status');
    el.textContent = text || '';
    el.classList.toggle('on', !!text);
    el.classList.toggle('bad', !!bad);
  }

  // ---------- Распознавание речи (Vosk, офлайн) ----------
  // Слушает одна русская модель; английские названия записаны так, как она их слышит
  const requestedModel = params.get('modelPath');
  const MODEL = requestedModel && /^\/model-(?:ru|v3\.1-[a-f0-9]{16})(?:-(?:f3|fast|accurate))?\.tar\.gz$/.test(requestedModel) ? requestedModel : '/model-ru.tar.gz';
  // Сколько миллисекунд решение должно продержаться без изменений, чтобы его засчитать.
  // 0 — кастуем сразу, как только услышанное совпало с фразой из таблицы, не дожидаясь конца
  // записи. По ходу слова модель перебирает гипотезы («cut» → «cataclysm»): если из-за этого
  // кастуется не та способность, подними значение (раньше было 450).
  const STABLE_MS = 0;
  // Тишина такой длины заканчивает высказывание (нужно при постоянном прослушивании)
  const IDLE_MS = 1200;
  // После отпускания клавиши ждём итог модели не дольше этого (обычно он приходит раньше)
  const FLUSH_MS = 400;
  // Одна и та же фраза повторно в пределах этого времени не отправляется
  const SAME_PHRASE_MS = 2500;

  let model;
  let legacyGrammar = [], currentProfile = null;
  let screamDetector = createScreamDetector();
  let screamDetectorKey = '';
  let screamOverlayOn = true;
  let volumeScale=globalThis.createScreamScale([]);
  const dbPosition=db=>volumeScale.position(db);
  const dbLabel = (db) => Number.isFinite(db) ? (Math.round(db * 10) / 10).toFixed(1).replace('.', ',').replace('-', '−') : '—';
  const dbThresholdLabel = (db) => {
    const rounded = Math.round(db * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
    return text.replace('-', '−') + ' дБ';
  };
  function renderScreamThresholds(startDb){
    const marks=$('screamMarks'), labels=$('screamThresholds');
    marks.replaceChildren();
    labels.replaceChildren();
    const {levels,colors,max}=volumeScale;
    const points=[...new Set([startDb,...levels,max])].sort((a,b)=>a-b);
    for(const db of points){
      const start=db===startDb, index=levels.indexOf(db);
      const mark=document.createElement('div');
      mark.className='scream-mark'+(start?' scream-start':'');
      mark.style.left=dbPosition(db);
      marks.append(mark);
      const label=document.createElement('span');
      label.className='scream-threshold'+(start?' scream-start':'');
      label.dataset.db=String(db);
      if(index>=0){
        label.dataset.zone=String(index+1);
        label.style.color=colors[index];
      }
      label.textContent=(start?'Старт ':'')+(index>=0?'№'+(index+1)+' · ':'')+dbThresholdLabel(db).replace(' дБ','');
      labels.append(label);
    }
    layoutThresholds();
  }

  function layoutThresholds(){
    const labels=$('screamThresholds'), width=labels.clientWidth;
    if(!width)return;
    const ends=[];
    for(const label of labels.querySelectorAll('span')){
      const x=width*parseFloat(dbPosition(Number(label.dataset.db)))/100;
      const w=label.offsetWidth;
      const anchor=label.classList.contains('scream-start')?0.8:0.5;
      const left=Math.max(0,Math.min(width-w,x-w*anchor));
      let row=0;
      while(ends[row]>left)row++;
      label.style.left=left+'px';
      label.style.top=row*16+'px';
      ends[row]=left+w+6;
    }
    // A dense cluster is easier to scan as an ordered legend.
    if(ends.length>2){
      let x=0, row=0;
      for(const label of labels.querySelectorAll('span')){
        if(x+label.offsetWidth>width){x=0;row++;}
        label.style.left=x+'px';
        label.style.top=row*16+'px';
        x+=label.offsetWidth+12;
      }
      labels.style.height=(row+1)*16+'px';
    }else labels.style.height=ends.length*16+'px';
  }

  // Fit actual glyph widths in unscaled CSS pixels. Keep complete recent words.
  let transcript='';
  function setPartialText(shown){
    transcript=(shown||'').replace(/\[unk\]/g,'…').trim();
    const host=$('partial'), track=$('partialTrack');
    const words=transcript?transcript.split(/\s+/).slice(-6):['Назови способность…'];
    host.classList.toggle('heard',!!transcript);
    track.textContent=words.join(' ');
    track.style.transform='none';
    const width=host.clientWidth-4;
    if(width<=0)return;
    let size=18;
    track.style.fontSize=size+'px';
    while(track.offsetWidth>width && size>14)track.style.fontSize=(--size)+'px';
    while(track.offsetWidth>width && words.length>1){
      words.shift();
      track.textContent=words.join(' ');
    }
    if(track.offsetWidth>width)track.style.transform='scaleX('+(width/track.offsetWidth)+')';
  }
  new window.ResizeObserver(()=>{
    layoutThresholds();
    setPartialText(transcript);
  }).observe($('partial'));

  let pulseLevels=[];
  function meterPulse(db){
    // Use configured action marks only, excluding the scale endpoint and start marker.
    const [high,near]=pulseLevels;
    if(high===undefined)return '';
    const margin=near===undefined?2:Math.min(2,(high-near)/2);
    if(db>=high-margin)return 'high';
    return near!==undefined && db>=near-2?'near':'';
  }
  let smoothDb=null, peakDb=-60, peakUntil=0;
  new window.ResizeObserver(()=>{
    const height=$('mic').getBoundingClientRect().height;
    if(height)document.documentElement.style.setProperty('--hud-height',Math.ceil(height)+'px');
  }).observe($('mic'));
  function holdStatus(profile,testing){
    if(!(profile?.screamEnabled??profile?.scream))return 'off';
    if(testing)return 'Тест без нажатий';
    if(profile.mode==='mismatch')return 'Профиль не совпадает с героем';
    if(profile.mode==='preview')return 'Предпросмотр без нажатий';
    if(['default','unavailable'].includes(profile.mode))return 'Ожидание данных Dota';
    if(!Object.values(profile.screamThresholds||{}).some(Number.isFinite))return 'Задай порог для действия';
    return (profile.screamReady??profile.scream)?'ready':'Каст пока недоступен';
  }
  let holdState='off',holdEnabled=false;
  const seconds=ms=>(ms/1000).toFixed(2).replace(/(\d)0$/,'$1').replace('.',',');
  function drawHold(frame=null){
    const holdTarget=frame?.target??screamDetector.targetMs;
    const elapsed=holdEnabled?(frame?.elapsed??screamDetector.heldMs):0;
    $('holdFill').style.transform='scaleX('+elapsed/holdTarget+')';
    $('holdLabel').textContent=!holdEnabled?(holdState==='off'?'':holdState):elapsed>=holdTarget?'Пауза 0,3 с':'Удержание';
    $('holdTime').textContent=holdEnabled?seconds(elapsed)+' / '+seconds(holdTarget)+' с':'';
  }
  function resetScreamLevel(){
    smoothDb=null;
    drawHold();
    const meter = $('screamMeter');
    if(!meter) return;
    peakDb=-60;peakUntil=0;
    meter.style.removeProperty('--peak-db');
    meter.style.removeProperty('--voice-db');
    meter.dataset.zone = '';
    $('zoneName').textContent='';
    $('screamDb').style.color='';
    $('screamThresholds').querySelector('.active')?.classList.remove('active');
    meter.dataset.pulse='';
    $('screamDb').textContent = '— дБ';
  }
  function drawScreamLevel(db){
    const meter = $('screamMeter');
    if(!meter || meter.hidden) return;
    const audible = db > -100;
    const sample=Math.max(volumeScale.min,Math.min(volumeScale.max,db));
    const now=performance.now();
    if(sample>=peakDb || now>=peakUntil){
      peakDb=sample;
      peakUntil=now+1100;
      meter.style.setProperty('--peak-db',dbPosition(peakDb));
    }
    if(smoothDb===null||sample===volumeScale.max)smoothDb=sample;
    else smoothDb+=(sample-smoothDb)*(sample>smoothDb?0.65:0.32);
    meter.style.setProperty('--voice-db',dbPosition(smoothDb));
    drawHold();
    meter.dataset.pulse=audible&&holdEnabled?meterPulse(db):'';
    const index=volumeScale.levels.filter(level=>db>=level).length;
    const zone=index?String(index):'';
    if(meter.dataset.zone!==zone){
      meter.dataset.zone=zone;
      $('zoneName').textContent=zone?'Зона '+zone:'';
      $('zoneName').style.color=$('screamDb').style.color=volumeScale.colors[index-1]||'';
      $('screamThresholds').querySelector('.active')?.classList.remove('active');
      if(zone)$('screamThresholds').querySelector('[data-zone="'+zone+'"]')?.classList.add('active');
    }
    $('screamDb').textContent = (audible ? dbLabel(db) : '—') + ' дБ';
  }
  function configureScreamDetector(profile){
    const thresholds=profile?.screamThresholds||{};
    const values=Object.values(thresholds).filter(Number.isFinite);
    const startDb=Math.min(profile?.screamStartDb ?? -26,...values);
    const holdMs=Number.isFinite(profile?.screamHoldMs)?profile.screamHoldMs:500;
    holdState=holdStatus(profile,testMode);
    holdEnabled=holdState==='ready';
    $('holdRow').hidden=holdState==='off';
    $('holdRow').classList.toggle('unavailable',!holdEnabled);
    const timers=profile?.screamTimers;
    const holdByDb=Object.fromEntries((timers||[]).map(t=>[t.db,t.ms]));
    const targets=timers?timers.map(t=>t.db):values;
    volumeScale=globalThis.createScreamScale(values);
    pulseLevels=volumeScale.levels.slice(-2).reverse();
    const key=holdEnabled?JSON.stringify([startDb,holdMs,values,timers]):'';
    if(key!==screamDetectorKey){
      screamDetectorKey=key;
      screamDetector=createScreamDetector({minDb:startDb,holdMs,thresholds:targets,holdByDb});
    }
    const meter=$('screamMeter');
    if(!meter)return;
    if(!screamOverlayOn){
      meter.hidden=true;
      resetScreamLevel();
      return;
    }
    const stops=volumeScale.levels.map((db,i)=>volumeScale.colors[i]+' '+dbPosition(db));
    if(stops.length===1)stops.unshift('#ffd06b 80%');
    if(!stops.length)stops.push('#98e4ec 100%');
    meter.style.setProperty('--spectrum','linear-gradient(90deg,#4896c7 0%,'+stops.join(',')+')');
    meter.hidden=false;
    renderScreamThresholds(startDb);
    resetScreamLevel();
  }
  function sendHeroPreview(phrase, scream=null, finalFlush=false){
    if(testMode||!currentProfile||(!wantListening&&!finalFlush))return;
    if(scream!==null){if(!['preview','active','invoker'].includes(currentProfile.mode))return;}
    else if(currentProfile.mode!=='preview')return;
    fetch('/hero-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hero:currentProfile.hero,revision:currentProfile.revision,phrase,scream})}).then(checkedResponse).catch(e=>logOverlayProblem('hero-preview',e));
  }
  let grammar = [];                     // фразы
  /** @type {(text:string)=>string[]} */
  let parse = () => [];
  let recognitionGate = createRecognitionGate(text => parse(text));
  let lastMeterAt = 0;
  let prerollSamples = 0;
  let audioCtx;
  let captureReady=false, captureStream=null, captureSource=null, captureNode=null;
  let rec = null;                       // активный распознаватель
  let flushing = [];                    // распознаватели, от которых ждём итог после отпускания клавиши
  let flushTimer = null;
  let listening = false;
  // Текст текущего высказывания: завершённые куски + то, что звучит сейчас
  let done = '';
  let part = '';
  let sentCount = {};                   // фраза -> сколько раз отправлена в этом высказывании
  let lastKey = null, stableSince = 0;
  let lastTextAt = 0;
  const sentAt = {};
  const preroll = [];                   // ~0.25 сек звука до начала прослушивания

  const voiceAttempt = Number(new URLSearchParams(location.search).get('attempt'));
  let voiceStage = 'starting';
  function errorDetails(error) {
    return {
      message: String(error?.message || error),
      name: error?.name, code: error?.code, stack: error?.stack,
      stage: error?.stage, rawValue: error?.rawValue,
      filename: error?.filename, line: error?.line, column: error?.column,
    };
  }
  function logOverlayProblem(stage,error) {
    console.error('Voice renderer:',JSON.stringify({...errorDetails(error),stage,attempt:voiceAttempt}));
  }
  function checkedResponse(response) {
    if(!response.ok)throw Object.assign(Error('HTTP '+response.status+' '+response.statusText),{code:response.status});
    return response;
  }
  async function voiceStatus(ready, message, phase=ready?'ready':'error', error=null) {
    const report = { ready, message, phase, attempt: voiceAttempt, stage: voiceStage, error: error && errorDetails(error) };
    try {
      const response = await fetch('/voice-status', { method: 'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(report) });
      if (!response.ok) throw Error('HTTP '+response.status);
    } catch (e) {
      console.error('Voice status delivery:', JSON.stringify(report), e);
    }
  }

  function deadline(promise,ms,label,onLate=(_value)=>{}){
    return new Promise((resolve,reject)=>{
      let expired=false;
      const timer=setTimeout(()=>{expired=true;reject(Object.assign(Error(label+': тайм-аут'),{code:'TIMEOUT'}));},ms);
      Promise.resolve(promise).then(value=>{if(expired){onLate(value);return;}clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);if(!expired)reject(error);});
    });
  }
  async function stage(phase,message){
    voiceStage=phase;
    setStatus('🎤 '+message);
    await voiceStatus(false,message,phase);
  }
  function loadVosk(url){
    return new Promise((resolve,reject)=>{
      const instance=new Vosk.Model(url);
      // The pinned browser bundle does not forward native Worker error events.
      const worker=/** @type {Worker} */(Reflect.get(instance,'worker'));
      const timeout=setTimeout(()=>fail(Object.assign(Error('Vosk: тайм-аут загрузки WASM или модели'),{code:'TIMEOUT'})),60000);
      let finished=false;
      function fail(error){
        if(finished){if(instance.ready)stopCapture(error.message,error,'worker');return;}
        finished=true;
        clearTimeout(timeout);
        reject(error);
        worker.terminate();
      }
      worker.addEventListener('error',event=>fail(Object.assign(Error(event.message || 'Ошибка Web Worker'),{
        code:'VOSK_WORKER_ERROR', filename:event.filename, line:event.lineno, column:event.colno,
        stack:event.error?.stack,
      })));
      worker.addEventListener('messageerror',()=>fail(Object.assign(Error('Не удалось прочитать сообщение Web Worker'),{code:'VOSK_MESSAGE_ERROR'})));
      instance.on('error',message=>{
        if(!('error' in message))return;
        const details=Reflect.get(message,'diagnostics');
        fail(Object.assign(Error('Vosk: '+(message.error||'ошибка worker')),details,
          {code:details?.code??'VOSK_WORKER_ERROR'}));
      });
      instance.on('load',message=>{if(finished)return;if(!('result' in message)||!message.result)return fail(Object.assign(Error('Vosk не загрузил модель'),{code:'VOSK_LOAD_FAILED'}));finished=true;clearTimeout(timeout);resolve(instance);});
    });
  }
  let audioWatch=null,lastAudioAt=0;
  // Микрофон из настроек (по названию устройства), иначе — системный по умолчанию
  async function openMic() {
    const audio = { echoCancellation: true, noiseSuppression: true, channelCount: 1 };
    let wanted = '';
    try {
      wanted = (await (await fetch('/mic')).json()).microphone || '';
    } catch (e) { console.warn('Voice: microphone settings:',JSON.stringify(errorDetails(e))); }
    if (wanted) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const dev = devices.find((d) => d.kind === 'audioinput' && d.label === wanted);
      if (dev) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: dev.deviceId } } });
          return { stream, micNote: `Микрофон: ${wanted}` };
        } catch (e) { console.warn('Voice: configured microphone fallback:',JSON.stringify(errorDetails(e))); }
      }
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    const label = stream.getAudioTracks()[0]?.label || 'системный';
    const note = wanted ? `Микрофон «${wanted}» не найден, использую стандартный: ${label}` : `Микрофон (стандартный): ${label}`;
    return { stream, micNote: note };
  }

  // A lost input is not a normal push-to-talk release: never flush pending
  // recognition results into the cast queue when the device has disappeared.
  function abortRecognition(){
    listening=false;
    screamDetector.reset();
    const old=rec;rec=null;flushing=[];
    clearTimeout(flushTimer);flushTimer=null;
    preroll.length=0;prerollSamples=0;resetUtterance();
    try{old?.remove();}catch{}
  }
  function stopCapture(message,error=null,failedStage=voiceStage){
    if(message){
      voiceStage=failedStage;
      setStatus('🎤 '+message,true);
      void voiceStatus(false,message,'error',error || Error(message));
    }
    captureReady=false;clearInterval(audioWatch);audioWatch=null;abortRecognition();
    captureStream?.getTracks().forEach(t=>t.stop());
    try{captureSource?.disconnect();captureNode?.disconnect();}catch(e){logOverlayProblem('disconnect-audio',e);}
    captureStream=captureSource=captureNode=null;
    if(audioCtx&&audioCtx.state!=='closed')audioCtx.close().catch(e=>logOverlayProblem('close-audio',e));
    $('level').style.width='0';
  }
  window.addEventListener('pagehide',()=>{stopCapture('');try{model?.terminate();}catch{}});
  window.addEventListener('error',e=>{if(VOICE)console.error('Voice renderer:',JSON.stringify({...errorDetails(e.error || e.message),filename:e.filename,line:e.lineno,column:e.colno}));});
  window.addEventListener('unhandledrejection',e=>{if(VOICE)console.error('Voice promise:',JSON.stringify(errorDetails(e.reason)));});
  async function initVoice() {
    try {
      await stage('grammar','Чтение локального словаря…');
      const response = await fetch('/grammar',{signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Object.assign(Error('HTTP '+response.status),{code:response.status});
      legacyGrammar = await response.json();
      grammar = currentProfile?.grammar??legacyGrammar;
      // Длинные фразы первыми, чтобы «и эм пи» не разбиралась по частям
      grammar.sort((a, b) => b.split(' ').length - a.split(' ').length);
      parse = createPhraseParser(grammar);
      await stage('model','Vosk: загрузка локальной модели и WASM…');
      model = await loadVosk(location.origin + MODEL);
      await stage('microphone','Подключение микрофона…');
      const { stream, micNote } = await deadline(openMic(),15000,'Микрофон',value=>value.stream.getTracks().forEach(t=>t.stop()));
      captureStream=stream;
      for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>stopCapture('Микрофон отключён. Проверь устройство и перезапусти приложение.',{code:'MIC_TRACK_ENDED',message:'MediaStreamTrack ended'},'microphone'),{once:true});
      await stage('audio','Ожидание аудиоданных…');
      audioCtx = new AudioContext();
      const src = captureSource=audioCtx.createMediaStreamSource(stream);
      let firstAudio=null;
      const audioStarted=new Promise(resolve=>{firstAudio=resolve;});
      const capture = (data) => {
        if(!captureReady)return;
        lastAudioAt=performance.now();
        if(firstAudio){firstAudio(undefined);firstAudio=null;}
        if (wantListening && holdEnabled) {
          const kind=screamDetector.push(data,audioCtx.sampleRate);
          if(kind!==null)sendHeroPreview('',kind);
        }
        const now = performance.now();
        if (now - lastMeterAt >= 60) {
          lastMeterAt = now;
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const rms = Math.sqrt(sum / data.length);
          $('level').style.width = Math.min(100, rms * 400) + '%';
          const db=20*Math.log10(rms||1e-5);
          if(screamOverlayOn)drawScreamLevel(db);
          if(wantListening && display.obsEnabled && display.obsLive && window.hudBridge){
            window.hudBridge.meter({db,text:transcript,elapsed:holdEnabled?screamDetector.heldMs:0,target:screamDetector.targetMs});
          }
        }
        if (listening) feed(data);
        else {
          preroll.push(data);
          prerollSamples += data.length;
          const limit = audioCtx.sampleRate * 0.25;
          while (preroll.length > 1 && prerollSamples - preroll[0].length >= limit) {
            prerollSamples -= preroll.shift().length;
          }
        }
      };
      let proc;
      let captureMode = 'AudioWorklet / 1024';
      try {
        await deadline(audioCtx.audioWorklet.addModule('/voice-capture.js'),10000,'AudioWorklet');
        proc = new AudioWorkletNode(audioCtx, 'voice-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
        proc.port.onmessage = (e) => capture(e.data);
      } catch (err) {
        captureMode = 'ScriptProcessor / 2048 (fallback)';
        console.warn('Voice: AudioWorklet fallback:',JSON.stringify(errorDetails(err)));
        proc = audioCtx.createScriptProcessor(2048, 1, 1);
        proc.onaudioprocess = (e) => capture(new Float32Array(e.inputBuffer.getChannelData(0)));
      }
      if(!captureStream||!stream.getAudioTracks().some(t=>t.readyState==='live'))throw Error('Микрофон недоступен');
      captureNode=proc;src.connect(proc);
      proc.connect(audioCtx.destination);
      captureReady=true;
      await deadline(audioCtx.resume(),10000,'AudioContext');
      await deadline(audioStarted,10000,'Нет аудиосэмплов');
      audioWatch=setInterval(()=>{if(captureReady&&performance.now()-lastAudioAt>10000)stopCapture('Микрофон перестал передавать звук. Перезапусти распознавание.',{code:'AUDIO_STALLED',message:'Нет аудиоданных более 10 секунд'},'audio');},2000);
      setStatus('🎤 Голосовой каст готов');
      setTimeout(() => setStatus(''), 3000);
      voiceStatus(true, 'модель и микрофон готовы. ' + micNote + '; ' + captureMode + '; ' + audioCtx.sampleRate + ' Hz');
      if (wantListening) startListening();
    } catch (e) {
      stopCapture('Голос не работает: '+(e.message||e),e);
    }
  }

  // Буфер передаётся в поток модели, поэтому отдаём копию
  function feed(data) {
    if (rec) rec.acceptWaveformFloat(data.slice(), audioCtx.sampleRate);
  }

  const fullText = () => (done + ' ' + part).trim();

  // Отправляем фразы, которых в этом высказывании ещё не было. Считаем по количеству, а не
  // по месту в списке: модель по ходу речи пересматривает текст, и фразы могут сдвигаться.
  // Новые уходят одним запросом, чтобы сервер получил их строго по порядку.
  function submit(list) {
    if(!captureReady||(currentProfile?.mode==='preview'&&!testMode))return;
    const batch = [], seen = {};
    for (const p of list) {
      seen[p] = (seen[p] || 0) + 1;
      if (seen[p] <= (sentCount[p] || 0)) continue;
      sentCount[p] = seen[p];
      if (Date.now() - (sentAt[p] || 0) < SAME_PHRASE_MS) continue;
      sentAt[p] = Date.now();
      batch.push(p);
    }
    if (batch.length) fetch('/voice', { method: 'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ texts: batch,revision:currentProfile?.revision }) }).then(checkedResponse).catch(e=>logOverlayProblem('send-command',e));
  }

  function resetUtterance() {
    done = '';
    part = '';
    sentCount = {};
    recognitionGate.reset();
    lastKey = null;
    stableSince = 0;
  }

  // Высказывание закончилось: отправляем всё, что ещё не отправлено, и начинаем заново
  function endUtterance() {
    clearTimeout(flushTimer);
    flushTimer = null;
    flushing = [];
    // Never commit a tentative preparation from the flush timeout.
    recognitionGate.read(fullText(), false);
    submit(recognitionGate.read(done, true));
    // Preserve ordinary partial fallback only when no preparation cue was heard.
    if(!currentProfile?.confidence)submit(recognitionGate.read(fullText(), false));
    resetUtterance();
  }

  // Вызывается на каждое событие распознавания (около 20 раз в секунду, пока идёт звук)
  function onRecognition(textChanged, finalized = false) {
    const now = Date.now();
    if (textChanged) lastTextAt = now;
    const list = recognitionGate.read(fullText(), finalized);
    const key = list.join('|') || null;
    if (key !== lastKey) {
      lastKey = key;
      stableSince = now;
    }
    if (key && now - stableSince >= STABLE_MS) submit(list);
    // Модель молчит достаточно долго — высказывание закончено
    if (listening && done && !part && now - lastTextAt >= IDLE_MS) endUtterance();
  }

  function attach(r) {
    let firstPartial=0;
    const minimum=(currentProfile?.confidence||0)/100;
    if(minimum)r.setWords(true);
    r.on('partialresult', (m) => {
      if (rec !== r) return;
      const text = m.result.partial || '';
      if(text&&!firstPartial)firstPartial=performance.now();
      const changed = text !== part;
      part = text;
      const shown = fullText().replace(/\[unk\]/g, '…').trim();
      setPartialText(displayTranscript(shown,currentProfile));
      if(minimum)recognitionGate.read(fullText(),false);
      else onRecognition(changed);
    });
    r.on('result', (m) => {
      if (rec !== r && !flushing.includes(r)) return;
      const words=m.result.result||[];
      const elapsed=firstPartial?Math.round(performance.now()-firstPartial):null;
      firstPartial=0;
      const text=minimum&&(!words.length||words.some(w=>!(w.conf>=minimum)))?'':m.result.text||'';
      if(currentProfile?.mode==='preview'&&!testMode){sendHeroPreview(text.toLowerCase().replace(/ё/g,'е').trim(),null,flushing.includes(r));}
      done = (done + ' ' + text).trim();
      if(testMode&&text)fetch('/voice-test-result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({transcript:text,elapsed})}).then(checkedResponse).catch(e=>logOverlayProblem('send-test-result',e));
      part = '';
      if(rec===r)setPartialText(displayTranscript(done,currentProfile));
      if(minimum){
        submit(recognitionGate.read(fullText(),true));
        resetUtterance();
      }else onRecognition(!!text, true);
      // Итог после отпускания клавиши пришёл — не ждём таймер
      if (flushing.includes(r) && flushTimer) endUtterance();
    });
  }

  function startListening() {
    if (!model || !audioCtx || !captureReady || listening || !grammar.length) return;
    // Быстрое повторное нажатие: предыдущее высказывание закрываем сразу
    if (flushTimer) endUtterance();
    resetUtterance();
    try{rec = new model.KaldiRecognizer(audioCtx.sampleRate, JSON.stringify([...recognitionGrammar(grammar), '[unk]']));attach(rec);rec.addEventListener('error',event=>{
      const message=Reflect.get(event,'detail')?.error || 'ошибка создания или работы распознавателя';
      stopCapture('Vosk: '+message,{code:'VOSK_RECOGNIZER_ERROR',message},'recognizer');
    });}catch(e){stopCapture('Vosk: '+e.message,e,'recognizer');return;}
    for (const buf of preroll) feed(buf);
    preroll.length = 0;
    prerollSamples = 0;
    lastTextAt = Date.now();
    listening = true;
  }

  // Клавишу отпустили — сразу забираем итог, не дожидаясь паузы в речи
  function stopListening() {
    screamDetector.reset();
    if (!listening) return;
    listening = false;
    const old = rec;
    rec = null;
    flushing = [old];
    old.retrieveFinalResult();
    flushTimer = setTimeout(endUtterance, FLUSH_MS);
    setTimeout(() => old.remove(), FLUSH_MS + 500);
  }


  // ---------- Отрисовка состояния ----------
  let wantListening = false, testMode = false;
  function render({ state: s, event, spell, reason, aim, heroProfile, screamOverlay, display:options={}, position:anchor=null }) {
    display=options;
    if(VOICE){
      panel.style.setProperty('--scale',String((display.hudScale??100)/100));
      panel.style.opacity=String(editing?1:(display.hudOpacity??100)/100);
      requestAnimationFrame(layoutHud);
    }
    const visible=VOICE || display.obsEnabled!==false;
    document.body.hidden=!visible;
    document.body.classList.toggle('quiet',VOICE && display.gameNotices===false);
    if(!editing)position=anchor;
    if(!visible){panel.classList.remove('on');return;}
    testMode = !!s.testOnly;
    const overlayOn = VOICE ? screamOverlay !== false : display.obsLive===true;
    const overlayChanged = overlayOn !== screamOverlayOn || holdState!==holdStatus(heroProfile||currentProfile,testMode);
    screamOverlayOn = overlayOn;
    if(heroProfile && currentProfile?.revision!==heroProfile.revision){
      abortRecognition();
      currentProfile=heroProfile;
      configureScreamDetector(currentProfile);
      grammar=VOICE?(heroProfile?.grammar??legacyGrammar):[];
      parse=createPhraseParser(grammar);
      if(VOICE&&event==='hero-profile'&&heroProfile.mode==='preview')toast('Профиль: '+heroProfile.name+' (тест)', '#6fbf45');
      else if(VOICE&&event==='hero-profile'&&heroProfile.mode==='active')toast('Профиль: '+heroProfile.name, '#6fbf45');
      else if(VOICE&&event==='hero-profile'&&heroProfile.mode==='mismatch')toast('Профиль не совпадает с GSI', '#ff9a2e');
    }else if(heroProfile){currentProfile=heroProfile;if(overlayChanged)configureScreamDetector(currentProfile);}
    else if(overlayChanged){configureScreamDetector(currentProfile);}
    const preview=currentProfile?.mode==='preview'&&!testMode;
    wantListening = s.enabled && !s.chat && (preview?currentProfile.speechReady:s.voiceReady) && (s.listening || s.testOnly);
    if (VOICE) {
      if(event==='bindings-reset'||event==='bindings')abortRecognition();
      if (!s.enabled||!(preview?currentProfile.speechReady:s.voiceReady))abortRecognition();
      else if (wantListening) startListening();
      else stopListening();
    }
    // Индикатор показываем при удержании клавиши или когда активен профиль с криком,
    // чтобы одновременно видеть уровень крика и распознаваемые слова.
    const micShown = wantListening && (VOICE
      ? display.gamePanel!==false && (!!s.talkKey || screamOverlayOn)
      : display.obsLive===true);
    $('mic').classList.toggle('on', micShown);
    if(micShown)placePanel();
    else {smoothDb=null;peakUntil=0;if(!VOICE)setPartialText('');}
    if (event === 'listen') {
      setPartialText('');
      resetScreamLevel();
      if (micShown) keyClick({ vol: 0.12, tone: 1.2 }); // тихий высокий щелчок — микрофон открыт
    }

    if ((event === 'cast' || event === 'preview') && spell) {
      /** @type {HTMLImageElement} */ ($('castIcon')).src = ICON(spell.base || spell.id);
      /** @type {HTMLImageElement} */ ($('castIcon')).onerror=()=>{const image=/** @type {HTMLImageElement} */($('castIcon'));image.onerror=null;image.src='/icon.png';};
      $('castName').textContent = spell.name;
      const el = $('cast');
      // Над прицелом; у краёв экрана плашка не уезжает за него
      el.style.width='max-content';
      const scale=Number(params.get('scale'))||1;
      const margin=el.offsetWidth*scale/2+8;
      el.style.left=`clamp(${margin}px, ${(aim?.x??0.5)*100}%, calc(100% - ${margin}px))`;
      el.style.top=`max(calc(${(aim?.y??0.5)*100}% - 40px), ${el.offsetHeight*scale+26}px)`;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
    }
    if(event==='hero-preview'&&spell)toast('Распознано: '+spell.name+' (без каста)', '#6fbf45',1800);
    if (event === 'item') toast(spell.name, '#6fbf45', 1800);
    if (event === 'prepared') toast('Подготовлено: ' + spell.name, '#6fbf45', 1800);
    if (event === 'prepare-unconfirmed') toast('Invoke отправлен: ' + spell.name + ' (нет GSI)', '#ff9a2e', 1800);
    if (event === 'refuse') {
      toast(reason, '#ff9a2e', 2500);
      keyClick({ vol: 0.2, tone: 0.6 }); // глухой низкий щелчок
    }
    if (event === 'blocked') {
      toast('Только голосом!', '#e0463a', 1200);
      keyClick({ vol: 0.18, tone: 0.6 });
    }
    if (event === 'profile') {
      console.info('VI_TOAST profile '+s.timingProfile+' visibility='+document.visibilityState);
      const label = { normal: 'Обычный режим', fast: 'Ускоренный режим', turbo: 'Турбо-режим' }[s.timingProfile] || 'Обычный режим';
      toast(label, s.timingProfile === 'turbo' ? '#e0463a' : s.timingProfile === 'fast' ? '#ff9a2e' : '#6fbf45', 1800);
    }
    if (event === 'toggle') {
      console.info('VI_TOAST toggle '+s.enabled+' visibility='+document.visibilityState);
      toast(s.enabled ? 'Голосовой каст ВКЛ' : 'Голосовой каст ВЫКЛ', s.enabled ? '#6fbf45' : '#7d8a94');
      keyClick({ vol: 0.22, tone: s.enabled ? 1.1 : 0.8 });
    }
  }

  const es = new EventSource(VOICE?'/events':'/events?obs=1');
  if(!VOICE){
    es.addEventListener('meter',e=>{
      if(!display.obsLive || !panel.classList.contains('on'))return;
      const frame=JSON.parse(e.data);
      if(frame.text!==transcript)setPartialText(frame.text);
      $('level').style.width=Math.min(100,400*Math.pow(10,frame.db/20))+'%';
      drawScreamLevel(frame.db);
      drawHold(frame);
    });
    es.onerror=()=>{panel.classList.remove('on');setPartialText('');};
  }
  es.onmessage = (e) => render(JSON.parse(e.data));
  if (VOICE) initVoice();
