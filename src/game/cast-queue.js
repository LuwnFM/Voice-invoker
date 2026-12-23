const SPELLS = require('./spells');
const { ITEM_SLOTS, planItem } = require('./items');
const heroProfiles = require('./hero-profiles');
const { writeBindingUpdate } = require('./binding-sync');
const { ACTION, vkOf, SELECT_HERO_ACTION } = require('./logic');
const { decodeVoiceCommand } = require('../voice/phrase-parser');
const { normalizeProfile, getTiming, encodeCast, MAX_CAST_ID } = require('./timing-profiles');
const { WM_APP_CAST, WM_APP_HERO_CAST } = require('./messages');

// Keep mutable queue state private. Read live game and worker state on each step.
function createCastQueue(env) {
  const { config, phraseToSpell, screen, log, logProblem, toHook, broadcast, heroProfileOptions } = env;
  const { Date, setTimeout, clearTimeout } = env.clock || globalThis;
  let lastCastStatus = null, lastCastReason = null, gsiWarned = false;
  // Пока Dota не прислала данные после нашего каста, состояние слотов считаем сами:
  // собранная способность встаёт в слот 1, бывшая из слота 1 уходит во второй.
  // { after, slots, used, invoked } — сбрасывается первым пакетом GSI, пришедшим позже after.
  let predicted = null;
  function prediction() {
    if (predicted && env.gsi && env.gsi.at > predicted.after) predicted = null;
    return predicted;
  }

  // Решаем, что нажимать для способности: { action }, { refuse: причина } или { wait: true }
  function plan(spell, prepareOnly = false) {
    if (spell.itemSlot||spell.itemName) return planItem(spell,env.gsi,config,prepareOnly,Date.now());
    if (spell.keyName) return heroProfiles.planHero(env.gsi, spell, config, Date.now());
    const fresh = env.gsi && Date.now() - env.gsi.at < 5000 && env.gsi.hero;
    if (!fresh) {
      if (!gsiWarned) log('Нет свежих данных Dota (GSI) — голосовые нажатия приостановлены');
      gsiWarned = true;
      return {refuse:'Нет свежих данных GSI; проверь диагностику'};
    }
    gsiWarned = false;
    if (env.gsi.hero !== 'npc_dota_hero_invoker') return { refuse: 'Герой не Инвокер' };
    if (!env.gsi.alive) return { refuse: 'Герой мёртв' };

    if (!prepareOnly && spell.needsScepter && env.gsi.scepter === false) return { refuse: `${spell.name}: нужен Аганим` };

    // Cataclysm — это Sun Strike, поэтому смотрим на слот базовой способности
    const id = spell.base || spell.id;
    const pr = prediction();
    if (!prepareOnly && pr && pr.used.has(id)) return { refuse: `${spell.name} на перезарядке` };
    const slot = (pr ? pr.slots : env.gsi.slots).indexOf(id);
    if (slot >= 0) {
      if (prepareOnly) return env.gsi.slots.includes(id) ? { prepared: true } : { wait: true };
      const own = env.gsi.abilities[id];
      if (own && own.cooldown > 0) return { refuse: `${spell.name} на перезарядке (${Math.ceil(own.cooldown)} сек)` };
      if (own && own.can_cast === false) return { refuse: `${spell.name}: нельзя применить (мана или контроль)` };
      return { action: slot === 1 ? ACTION.SLOT2 : ACTION.SLOT1 };
    }
    // Invoke только что нажат — его перезарядку узнаем из следующего пакета Dota
    if (pr && pr.invoked) return { wait: true };
    const invoke = env.gsi.abilities.invoker_invoke;
    if (invoke && invoke.cooldown > 0) return { refuse: `Invoke на перезарядке (${Math.ceil(invoke.cooldown)} сек)` };
    if (invoke && invoke.can_cast === false) return { refuse: 'Invoke: нельзя применить (мана или контроль)' };
    return { action: prepareOnly ? ACTION.PREPARE : ACTION.INVOKE };
  }

  // ---------- Очередь кастов ----------
  // Способности, названные подряд, применяются одна за другой: следующая начинается, как только
  // поток хука закончит нажатия предыдущей.
  const queue = [];          // { spell, phrase, at }
  let lastClickAt=null,lastSelectAt=null,selectionTimer=null;
  // Selection packets are optional in GSI. Only use explicit booleans; never infer
  // selection from the hero name or treat missing data as a different hero.
  function selectionStatus(now){
    return env.gsi&&now-env.gsi.at<5000&&env.gsi.hero==='npc_dota_hero_invoker'&&env.gsi.alive===true?env.gsi.selected:null;
  }
  function ensureSelection(entry,profile,resume){
    if(config.selectHeroBeforeCast!==true)return {};
    const now=Date.now(),selected=selectionStatus(now);
    const freshHero=env.gsi&&now-env.gsi.at<5000&&env.gsi.hero;
    const wrongHero=!!freshHero&&freshHero!=='npc_dota_hero_invoker';
    clearTimeout(selectionTimer);selectionTimer=null;
    const delay=ms=>{selectionTimer=setTimeout(resume,ms);return {wait:true};};
    if(selected===true&&(lastClickAt===null||env.gsi.at>lastClickAt)){lastClickAt=null;}
    if(entry.selectionAt!==undefined){
      if(now<busyUntil)return delay(busyUntil-now);
      if(selected===true&&env.gsi.at>entry.selectionAt){lastClickAt=null;return {};}
      if(entry.confirmHero&&freshHero==='npc_dota_hero_invoker'&&env.gsi.alive===true&&selected!==false&&env.gsi.at>entry.selectionAt){lastClickAt=null;return {};}
      if(selected===false||entry.confirmSelection||entry.confirmHero||wrongHero){
        if(now<entry.selectionAt+1000)return delay(50);
        return {refuse:'Инвокер не выбран после восстановления; выбери героя вручную'};
      }
      // Older clients omit selected_unit. One confirmed key dispatch, no retry loop.
      lastClickAt=null;return {};
    }
    if(selected!==false&&lastClickAt===null)return {};
    if(!vkOf(config.keys?.selectHero)){
      if(selected===false)return {refuse:'Инвокер не выбран; назначь клавишу «Выбрать героя» в настройках'};
      return {}; // legacy config without a verified selection key
    }
    // Avoid double-tapping the selection key (which can center the camera).
    if(lastSelectAt!==null&&now-lastSelectAt<450)return delay(450-(now-lastSelectAt));
    entry.selectionAt=now;entry.confirmSelection=selected===false;entry.confirmHero=!!wrongHero;
    if(!dispatchCast(entry.spell,SELECT_HERO_ACTION,profile))return {refuse:'Не удалось восстановить выбор Инвокера'};
    lastSelectAt=now;
    return {wait:true};
  }
  let busyUntil = 0;         // пауза после подтверждённой серии
  let activeCast = null;
  let castRequestId = 0;
  let pumpTimer = null;
  let gsiWaitUntil = 0;
  let lastQueued = { id: null, at: 0 };
  const GSI_WAIT_MS = 400;   // сколько ждём данных Dota об Invoke перед следующей сборкой
  const QUEUE_TTL_MS = 3000; // слишком долго ждавшие команды выбрасываем
  // Only one request can be in flight; no estimated completion from nominal waits.
  function dispatchCast(spell, action, profile, phrase='') {
    if (activeCast || env.restartingDota) return false;
    castRequestId = castRequestId % MAX_CAST_ID + 1;
    const id = castRequestId;
    // Scream resolution returns an annotated spell, not the original array object.
    const spellIndex=action===SELECT_HERO_ACTION?1:spell.itemSlot?SPELLS.length+spell.itemSlot:SPELLS.findIndex(s=>s.id===spell.id)+1;
    if (!spellIndex || !toHook(WM_APP_CAST, spellIndex, encodeCast(action, profile, id))) return false;
    return watchCast(id, spell, action, profile, phrase);
  }
  function watchCast(id, spell, action, profile, phrase) {
    activeCast = { id, spell, action, profile, phrase, timedOut: false, watchdog: null };
    const timing = getTiming(config, profile);
    // Fail closed if the worker stops responding; do not send another series until it replies.
    const limit = 5000 + 5 * (config.inputHoldMs||0) + 3 * timing.keyDelayMs + timing.castDelayMs + timing.clickDelayMs + 2 * timing.altDelayMs;
    activeCast.watchdog = setTimeout(() => {
      if (activeCast?.id !== id) return;
      activeCast.timedOut = true;
      discardWaiting();
      log('Поток ввода не подтвердил завершение; новые команды остановлены до ответа');
    }, limit);
    return true;
  }
  function dispatchHeroCast(spell, plan, profile, phrase) {
    if (activeCast || env.restartingDota) return false;
    castRequestId = castRequestId % MAX_CAST_ID + 1;
    const id = castRequestId;
    const payload = { id: spell.id, name: spell.name, keyName: plan.keyName, target: plan.target === true, altCast: plan.altCast === true };
    try { writeBindingUpdate(env.heroCastBuffer, payload); }
    catch (e) { logProblem('input', 'hero-cast-buffer', e); return false; }
    if (!toHook(WM_APP_HERO_CAST, id, encodeCast(ACTION.HERO, profile, id))) return false;
    return watchCast(id, spell, ACTION.HERO, profile, phrase);
  }

  function handleCastComplete(m) {
    if (!activeCast || m.id !== activeCast.id) return;
    if (activeCast.timedOut) m = { ...m, ok: false, reason: 'Тайм-аут подтверждения ввода' };
    lastCastStatus=m.ok?'sent':'failed';
    lastCastReason=m.ok?null:({'Dota lost focus':'focus','Dota chat is open':'chat','Previous cast still active':'busy','Voice casting disabled':'disabled','Microphone or model unavailable':'voice-not-ready','Microphone unavailable':'input-not-ready','Voice casting disabled or microphone unavailable':'input-not-ready'}[m.reason]||'input-error');
    if(m.clicked===true||m.selectionRisk===true)lastClickAt=Date.now();
    const finished = activeCast;
    if(finished.action!==SELECT_HERO_ACTION)env.recordCommand?.(finished.phrase,finished.spell,
      m.ok?(finished.action===ACTION.PREPARE?'Ввод для подготовки отправлен':'Ввод отправлен'):m.reason||'Ошибка ввода',m.elapsedMs);
    clearTimeout(finished.watchdog);
    activeCast = null;

    if (config.debugSteps || !m.ok) log('Каст:', finished.spell.name, m.profile, Math.round(m.elapsedMs) + ' мс', m.ok ? 'SendInput accepted (game confirmation separate)' : m.reason);
    if (!m.ok) {
      logProblem('input','cast',{code:m.errorCode??lastCastReason,message:m.reason||'Ошибка ввода'},
        {castId:m.id,spell:finished.spell.id,profile:m.profile,elapsedMs:m.elapsedMs,...m.input});
      discardWaiting();
      predicted = null;
      busyUntil = 0;
      return broadcast({ ...env.last, event: 'refuse', spell: finished.spell, reason: m.reason || 'Ошибка ввода' });
    }
    if(finished.action===SELECT_HERO_ACTION){
      busyUntil=Date.now()+60;
      log('Восстановление выбора Инвокера: клавиша отправлена');
      if(awaitingSlot)checkSlot();else pump();
      return;
    }
    if (finished.action === ACTION.PREPARE && awaitingSlot && env.last?.state.enabled) {
      if (awaitingSlot.prepareOnly && awaitingSlot.unconfirmed) {
        const waiting = awaitingSlot;
        awaitingSlot = null;
        busyUntil = Date.now() + getTiming(config, waiting.profile).chainGapMs;
        notifyPrepared(waiting.spell, false);
      } else {
        awaitingSlot.timer = setTimeout(slotTimeout, config.slotWaitMs);
        checkSlot();
      }
    } else {
      busyUntil = Date.now() + getTiming(config, finished.profile).chainGapMs;
      if (predicted) predicted.after = busyUntil;
    }
    pump();
  }

  function discardWaiting() {
    queue.length = 0;
    clearTimeout(selectionTimer);selectionTimer=null;
    if (awaitingSlot) clearTimeout(awaitingSlot.timer);
    awaitingSlot = null;
    clearTimeout(pumpTimer);
    pumpTimer = null;
    gsiWaitUntil = 0;
  }

  function castByPhrase(command) {
    if(env.restartingDota)return;
    const { phrase, prepareOnly } = decodeVoiceCommand(command);
    const id=phraseToSpell[phrase];
    const spell = SPELLS.find(s=>s.id===id) || ITEM_SLOTS.find(s=>s.id===id) || (id?.startsWith('item_')?{id,name:id,itemName:id}:null);
    if (!spell) return;
    if (!env.last || !env.last.state.enabled || !env.last.state.voiceReady || activeCast?.timedOut) return;
    if(queue.length>=32)return;
    // Одну и ту же фразу могут услышать обе модели — второй раз не кастуем
    const dedupId = (prepareOnly ? 'prepare:' : 'cast:') + spell.id;
    if (lastQueued.id === dedupId && Date.now() - lastQueued.at < 2500) return;
    lastQueued = { id: dedupId, at: Date.now() };
    queue.push({ spell, phrase, prepareOnly, at: Date.now() });
    pump();
  }
  function castHeroByPhrase(command) {
    if (env.restartingDota) return;
    const { phrase, prepareOnly } = decodeVoiceCommand(command);
    if (prepareOnly) { log(`"${phrase}" -> отказ: подготовка доступна только Инвокеру`); return; }
    const profile = heroProfiles.snapshot(env.gsi, Date.now(), env.modelWords, heroProfileOptions());
    if (profile.mode !== 'active') return;
    const spell = heroProfiles.resolve(env.gsi, phrase, Date.now(), env.modelWords, heroProfileOptions());
    if (!spell || !spell.dispatch) return;
    if (!env.last || !env.last.state.enabled || !env.last.state.voiceReady || activeCast?.timedOut) return;
    if (queue.length >= 32) return;
    const dedupId = 'hero:' + spell.id + (spell.altCast ? ':alt' : '') + (spell.intent !== 'cast' ? ':' + spell.intent : '');
    if (lastQueued.id === dedupId && Date.now() - lastQueued.at < 2500) return;
    lastQueued = { id: dedupId, at: Date.now() };
    const item=spell.kind==='item';
    queue.push({ spell, phrase, prepareOnly: false, at: Date.now(), hero: !item, item, voiceItem:item });
    pump();
  }


  function pump() {
    clearTimeout(pumpTimer);
    pumpTimer = null;
    if (env.restartingDota || !env.last?.state.enabled || !env.last.state.voiceReady) { discardWaiting(); return; }
    while (queue.length && !awaitingSlot && !activeCast) {
      const now = Date.now();
      if (now < busyUntil) {
        pumpTimer = setTimeout(pump, busyUntil - now);
        return;
      }
      const entry=queue[0];
      const { spell, phrase, at, prepareOnly } = entry;
      if (now - at > QUEUE_TTL_MS) {
        queue.shift();
        log(`"${phrase}" -> пропущено: слишком долго ждало в очереди`);
        continue;
      }
      const profile=normalizeProfile(env.last?.state.timingProfile || config.timingProfile);
      if(entry.voiceItem && (env.gsi?.hero!==spell.hero || env.gsi.selected===false)){
        queue.shift();
        continue;
      }
      const selection=entry.hero||entry.item?{}:ensureSelection(entry,profile,pump);
      if(selection.wait)return;
      if(selection.refuse){queue.shift();cast(spell,phrase,selection,profile,prepareOnly);continue;}
      let p = (env.plan || plan)(spell, prepareOnly);
      if (p.wait) {
        if (!gsiWaitUntil) gsiWaitUntil = now + GSI_WAIT_MS;
        if (now < gsiWaitUntil) {
          pumpTimer = setTimeout(pump, 25); // а скорее раньше — с приходом пакета GSI
          return;
        }
        p = { refuse: 'Invoke на перезарядке' };
      }
      gsiWaitUntil = 0;
      queue.shift();
      cast(spell, phrase, p, profile, prepareOnly);
    }
  }

  function cast(spell, phrase, p, profile = normalizeProfile(config.timingProfile), prepareOnly = false) {
    if (p.refuse) {
      env.recordCommand?.(phrase,spell,p.refuse,null);
      lastCastStatus='refused';lastCastReason='game-state';
      log(`"${phrase}" -> отказ: ${p.refuse}`);
      return broadcast({ ...env.last, event: 'refuse', spell, reason: p.refuse });
    }
    if (p.action === 'hero') {
      if (prepareOnly) return cast(spell, phrase, { refuse: 'Подготовка доступна только Инвокеру' });
      const how = `${spell.keyName}${p.altCast ? ' + Alt' : ''}${p.target ? ' + клик' : ''}`;
      log(`"${phrase}" -> ${spell.name} (${how})`);
      if (!dispatchHeroCast(spell, p, profile, phrase)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
      return broadcast({ ...env.last, event: 'cast', spell, aim: overlayAim() });
    }
    if (p.itemSlot) {
      const item=ITEM_SLOTS[p.itemSlot-1];
      if(!dispatchCast(item,p.action,profile, phrase))return cast(spell,phrase,{refuse:'Поток ввода недоступен'});
      log('Предмет: '+(spell.itemName||env.gsi?.items?.[p.itemSlot-1]?.name||item.name)+' / '+item.name+' / '+(p.action===ACTION.SLOT1?'обычный каст':'Quickcast'));
      return broadcast({...env.last,event:'item',spell:item});
    }
    if (prepareOnly) {
      if (p.prepared) return notifyPrepared(spell, true);
      if (p.action !== ACTION.PREPARE) return cast(spell, phrase, { refuse: 'Невозможно подготовить способность' });
      log(`"${phrase}" -> подготовка ${spell.name}`);
      const from = Date.now();
      if (!dispatchCast(spell, ACTION.PREPARE, profile, phrase)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
      awaitingSlot = { spell, phrase, from, profile, prepareOnly: true, unconfirmed: !!p.unconfirmed, timer: null };
      return;
    }
    // Есть данные от Dota: собираем и ждём, пока способность появится в слоте (см. checkSlot).
    // Вслепую остаётся только фиксированная пауза castDelayMs.
    if (p.action === ACTION.INVOKE && env.gsi?.hero && Date.now() - env.gsi.at < 5000) {
      log(`"${phrase}" -> ${spell.name}: Invoke, жду появления в слоте`);
      const from = Date.now();
      if (!dispatchCast(spell, ACTION.PREPARE, profile, phrase)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
      awaitingSlot = { spell, phrase, from, profile, timer: null };
      return;
    }
    const how = { [ACTION.SLOT1]: 'уже в слоте 1', [ACTION.SLOT2]: 'уже в слоте 2', [ACTION.INVOKE]: 'Invoke + слот 1' }[p.action];
    press(spell, phrase, p.action, how, profile);
  }

  // ---------- Ожидание способности в слоте после Invoke ----------
  // Из-за пинга способность появляется в слоте не сразу. Клавишу слота нажимаем, только когда
  // пакет GSI показал её там, — а не через фиксированную паузу.
  let awaitingSlot = null; // { spell, phrase, from, timer }

  function notifyPrepared(spell, confirmed) {
    const displaySpell = SPELLS.find(s => s.id === (spell.base || spell.id)) || spell;
    log(confirmed ? 'Подготовлено:' : 'Invoke отправлен без подтверждения GSI:', displaySpell.name);
    broadcast({ ...env.last, event: confirmed ? 'prepared' : 'prepare-unconfirmed', spell: displaySpell });
  }

  function checkSlot() {
    if (!awaitingSlot || activeCast || !env.gsi || !env.last?.state.enabled || !env.last.state.voiceReady) return;
    const { spell, phrase, from, timer, profile, prepareOnly } = awaitingSlot;
    if (env.gsi.at < from) return;
    // When the unit was deselected during Invoke, restore selection before
    // interpreting the slot list; an enemy packet may have no Invoker slots.
    if(!prepareOnly&&(env.gsi.selected===false||awaitingSlot.selectionAt!==undefined||(lastClickAt!==null&&env.gsi.hero!=='npc_dota_hero_invoker'))){
      const selection=ensureSelection(awaitingSlot,profile,checkSlot);
      if(selection.wait)return;
      if(selection.refuse){clearTimeout(timer);awaitingSlot=null;cast(spell,phrase,selection,profile);return pump();}
    }
    if(env.gsi.hero!=='npc_dota_hero_invoker'||env.gsi.alive!==true||(!prepareOnly&&spell.needsScepter&&env.gsi.scepter===false)){
      clearTimeout(timer);awaitingSlot=null;
      cast(spell,phrase,{refuse:'Состояние героя изменилось после Invoke'});return pump();
    }
    const id = spell.base || spell.id;
    const slot = env.gsi.slots.indexOf(id);
    if (slot < 0) return;
    if(!prepareOnly&&awaitingSlot.selectionAt===undefined){
      const selection=ensureSelection(awaitingSlot,profile,checkSlot);
      if(selection.wait)return;
      if(selection.refuse){clearTimeout(timer);awaitingSlot=null;cast(spell,phrase,selection,profile);return pump();}
    }
    clearTimeout(timer);
    awaitingSlot = null;
    if (prepareOnly) {
      predicted = null;
      busyUntil = Date.now() + getTiming(config, profile).chainGapMs;
      notifyPrepared(spell, true);
      return pump();
    }
    const own = env.gsi.abilities[id];
    if (own && own.cooldown > 0) {
      cast(spell, phrase, { refuse: `${spell.name} на перезарядке (${Math.ceil(own.cooldown)} сек)` });
      return pump();
    }
    if(own?.can_cast===false){cast(spell,phrase,{refuse:spell.name+': нельзя применить'});return pump();}
    press(spell, phrase, slot === 1 ? ACTION.SLOT2 : ACTION.SLOT1, `в слоте ${slot + 1} через ${Date.now() - from} мс`, profile);
  }

  function slotTimeout() {
    if(!awaitingSlot)return;
    const { spell, phrase } = awaitingSlot;
    awaitingSlot = null;clearTimeout(selectionTimer);selectionTimer=null;predicted=null;
    if(selectionStatus(Date.now())!==true)lastClickAt=Date.now();
    lastCastStatus='refused';lastCastReason='invoke-unconfirmed';
    log('Invoke не подтверждён:',env.gsi?`GSI ${Date.now()-env.gsi.at} мс; выделение ${env.gsi.selected??'неизвестно'}; Invoke cooldown ${env.gsi.abilities?.invoker_invoke?.cooldown??'неизвестно'}`:'нет GSI');
    cast(spell, phrase, { refuse: `${spell.name} не появилась в слоте` });
    lastCastReason='invoke-unconfirmed';
    pump();
  }

  function press(spell, phrase, action, how, profile) {
    log(`"${phrase}" -> ${spell.name} (${how})${queue.length ? `, дальше в очереди: ${queue.length}` : ''}`);
    if (!dispatchCast(spell, action, profile, phrase)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
    if (env.gsi) {
      const pr = prediction() || { slots: [...env.gsi.slots], used: new Set(), invoked: false };
      const id = spell.base || spell.id;
      if (action === ACTION.INVOKE) {
        pr.slots = [id, ...pr.slots.filter((x) => x !== id)].slice(0, 2);
        pr.invoked = true;
      }
      pr.used.add(id);
      pr.after = Infinity;
      predicted = pr;
    }
    // Положение курсора для плашки способности (подходит и для OBS)
    broadcast({ ...env.last, event: 'cast', spell, aim: overlayAim() });
  }
  function overlayAim() {
    const bounds=env.overlayWindow&&!env.overlayWindow.isDestroyed()?env.overlayWindow.getBounds():screen.getPrimaryDisplay().bounds;
    const pt = screen.getCursorScreenPoint();
    return { x: (pt.x - bounds.x) / bounds.width, y: (pt.y - bounds.y) / bounds.height };
  }

  function resetHero() {
    discardWaiting();
    predicted = null;
    lastQueued = {id:null, at:0};
  }
  function enqueueResolved(spell, phrase) {
    if(queue.length >= 32) return;
    queue.push({spell, phrase:phrase || 'Крик', prepareOnly:false, at:Date.now(),
      hero:spell.kind!=='item', item:spell.kind==='item'});
    pump();
  }
  return {
    dispatchCast, castByPhrase, castHeroByPhrase, enqueueResolved, handleCastComplete,
    checkSlot, pump, discardWaiting, resetHero,
    resetGame(){resetHero(); lastClickAt=null; lastSelectAt=null; busyUntil=0;},
    noteSelectionRisk(){lastClickAt=Date.now();},
    clearPending(){queue.length=0;},
    resume(){if(queue.length) pump();},
    get busy(){return !!(activeCast || awaitingSlot || queue.length);},
    getActive:()=>activeCast,
    get status(){return {lastCastStatus,lastCastReason};},
  };
}
module.exports = { createCastQueue };
