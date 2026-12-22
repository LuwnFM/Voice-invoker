// Логика голосового каста без привязки к WinAPI.
// Хук следит за клавишей голосового чата и блокирует клавиши из blockKeys. Кнопки мыши
// (MOUSE3..5) приходят сюда же как обычные клавиши — их передаёт хук мыши. По распознанной способности строится последовательность нажатий.
const { getTiming, normalizeProfile } = require('./timing-profiles');
const VK_ESC = 0x1b;
const VK_RETURN = 0x0d;
const {effectiveHotkeys}=require('./hotkeys');
const VK_CTRL = [0x11, 0xa2, 0xa3];
const VK_SHIFT = [0x10, 0xa0, 0xa1];
const VK_ALT = [0x12, 0xa4, 0xa5];

// Что делать с распознанной способностью
// PREPARE — только собрать (сферы + Invoke); клавишу способности нажмём отдельно,
// когда Dota подтвердит, что способность появилась в слоте
const ACTION = { SLOT1: 1, SLOT2: 2, INVOKE: 3, PREPARE: 4, HERO: 6 };
// Separate request: select our hero, without casting or moving the cursor.
const SELECT_HERO_ACTION = 5;

const NAMED_KEYS = {
  TAB: 0x09, SPACE: 0x20, CAPSLOCK: 0x14, BACKSPACE: 0x08,
  INSERT: 0x2d, DELETE: 0x2e, HOME: 0x24, END: 0x23, PAGEUP: 0x21, PAGEDOWN: 0x22,
  UP: 0x26, DOWN: 0x28, LEFT: 0x25, RIGHT: 0x27,
  '`': 0xc0, '-': 0xbd, '=': 0xbb, '[': 0xdb, ']': 0xdd, '\\': 0xdc,
  ';': 0xba, "'": 0xde, ',': 0xbc, '.': 0xbe, '/': 0xbf,
  // Кнопки мыши: колёсико и две боковые
  MOUSE3: 0x04, MOUSE4: 0x05, MOUSE5: 0x06,
  'NUM*': 0x6a, 'NUM+': 0x6b, 'NUM-': 0x6d, 'NUM.': 0x6e, 'NUM/': 0x6f,
};
// Буква, цифра, F1..F24, NUM0..NUM9, MOUSE3..MOUSE5 или имя из NAMED_KEYS -> код клавиши Windows (0 — не задана)
function vkOf(key) {
  const k = String(key || '').toUpperCase().trim();
  if (!k) return 0;
  const f = /^F(\d{1,2})$/.exec(k);
  if (f && Number(f[1]) >= 1 && Number(f[1]) <= 24) return 0x70 + Number(f[1]) - 1;
  const n = /^NUM(\d)$/.exec(k);
  if (n) return 0x60 + Number(n[1]);
  if (/^[A-Z0-9]$/.test(k)) return k.charCodeAt(0);
  return NAMED_KEYS[k] || 0;
}

// Unknown mode under automatic Quickcast sync: do not guess an extra click.
function effectiveSlotMode(config,key){return config.slotCastModes?.[key]||(config.autoSyncBindings!==false&&config.syncQuickcast===true?'quickcast':config.castMode);}
// Generic hero abilities use the same six Dota keys as Invoker, but their
// click/quickcast mode comes from the imported Ability* bindings.
function effectiveAbilityMode(config,keyName){
  const explicit=config.abilityCastModes?.[keyName]||config.slotCastModes?.[keyName];
  if(explicit==='click'||explicit==='quickcast')return explicit;
  if(config.autoSyncBindings!==false&&config.syncQuickcast===true)return 'quickcast';
  return config.castMode==='click'?'click':'quickcast';
}

function createVoiceCast(config, { isGameActive, emit, quit, openSettings = () => {} }) {
  const shortcuts=new Map(Object.entries(effectiveHotkeys(config.hotkeys)).map(([name,key])=>[vkOf(key),name]));
  const orbKey = { Q: config.keys.quas, W: config.keys.wex, E: config.keys.exort };
  let talkVk = vkOf(config.voiceChatKey);
  let always = config.listen === 'always' || !talkVk;
  // config.blockKeys — имена из config.keys, например ["invoke"] или ["invoke", "slot1", "slot2"]
  const blockedVk = new Set((config.blockKeys || []).map((name) => vkOf(config.keys[name])).filter(Boolean));

  const s = {
    enabled: true,
    timingProfile: normalizeProfile(config.timingProfile),
    testOnly: config.testOnly === true,
    voiceReady: false,  // модель и микрофон готовы
    listening: always,  // сейчас слушаем микрофон
    chat: false,        // открыт чат Dota (Enter переключает)
    talkKey: always ? '' : String(config.voiceChatKey).toUpperCase(),
  };
  const down = new Set();
  const swallowed = new Set();

  const send = (event) => emit({ state: { ...s }, event: event || null });
  const swallow = (vk) => (swallowed.add(vk), true);
  const held = (list) => list.some((vk) => down.has(vk));

  function setListening(on) {
    if (always || s.listening === on) return;
    s.listening = on;
    send(on ? 'listen' : 'unlisten');
  }

  function toggle() {
    s.enabled = !s.enabled;
    s.chat = false;
    if (!always) s.listening = false;
    send('toggle');
  }
  function setVoiceReady(ready) {
    s.voiceReady = ready;
    send('voice');
  }

  // Возвращает true, если клавишу нужно заблокировать (не пускать в Dota)
  function handleKey(vk, isDown) {
    if (!isDown) {
      down.delete(vk);
      if (vk === talkVk) setListening(false);
      return swallowed.delete(vk);
    }
    const repeat = down.has(vk);
    down.add(vk);

    const shortcut=shortcuts.get(vk);
    if (held(VK_CTRL) && held(VK_SHIFT) && !held(VK_ALT) && shortcut) {
      if (repeat) return swallow(vk);
      if (shortcut === 'quit') {
        quit();
        return swallow(vk);
      }
      if (shortcut === 'settings') {
        openSettings();
        return swallow(vk);
      }
      if (shortcut === 'normal' || shortcut === 'fast' || shortcut === 'turbo') {
        s.timingProfile = shortcut;
        s.enabled = true;
        send('profile');
        return swallow(vk);
      }
      toggle();
      return swallow(vk);
    }
    // Автоповтор уже заблокированной клавиши тоже не пропускаем
    if (repeat && swallowed.has(vk)) return true;
    if(repeat)return false;
    if(!s.enabled){if(vk===talkVk)send('listen-rejected-disabled');return false;}
    if(!isGameActive()){if(vk===talkVk)send('listen-rejected-focus');return false;}

    // Чат: пока он открыт, буквы — это текст, а не голосовой чат
    if (vk === VK_RETURN) s.chat = !s.chat;
    else if (vk === VK_ESC) s.chat = false;
    // Ctrl+клавиша в Dota — прокачка способности, её не трогаем
    if (s.chat || held(VK_CTRL) || held(VK_ALT)) {if(vk===talkVk)send(s.chat?'listen-rejected-chat':'listen-rejected-modifier');return false;}

    if (vk === talkVk) setListening(true);
    // Клавиши, которые игроку нажимать нельзя: способности применяются только голосом.
    // Нажатия самого плагина сюда не попадают (хук пропускает их по метке).
    if (s.voiceReady && blockedVk.has(vk)) {
      send('blocked');
      return swallow(vk);
    }
    return false;
  }

  // Последовательность шагов для каста. Шаг: { type: 'key' | 'click', vk, wait },
  // wait — пауза в мс перед шагом.
  function buildSequence(spell, action, profile = s.timingProfile) {
    const timing = getTiming(config, profile);
    const steps = [];
    if(action===SELECT_HERO_ACTION){
      const vk=vkOf(config.keys?.selectHero);if(!vk)throw Error('Select Hero key missing');
      return [{type:'key',vk,wait:0}];
    }
    if(spell.itemSlot){
      const vk=vkOf(config.keys?.[spell.key]);
      if(!vk||![ACTION.SLOT1,ACTION.SLOT2].includes(action))throw Error('Invalid item slot');
      steps.push({type:'key',vk,wait:0});
      if(action===ACTION.SLOT1)steps.push({type:'click',wait:timing.clickDelayMs});
      return steps;
    }
    if(spell.keyName){
      const vk=vkOf(config.keys?.[spell.keyName]);
      if(!vk)throw Error('Unassigned hero ability key');
      if(spell.altCast){
        steps.push({type:'down',vk:VK_ALT[1],wait:0});
        steps.push({type:'key',vk,wait:timing.altDelayMs});
        steps.push({type:'up',vk:VK_ALT[1],wait:timing.altDelayMs});
      }else steps.push({type:'key',vk,wait:0});
      if(spell.target&&effectiveAbilityMode(config,spell.keyName)==='click')steps.push({type:'click',wait:timing.clickDelayMs});
      return steps;
    }
    const key = (k, wait) => {const vk=vkOf(k);if(!vk)throw Error('Unassigned cast key');steps.push({ type: 'key', vk, wait });};
    const gap = timing.keyDelayMs;

    let slot = config.keys.slot1; // новая способность всегда встаёт в первый слот
    let wait = 0;
    if (action === ACTION.INVOKE || action === ACTION.PREPARE) {
      [...spell.combo].forEach((c, i) => key(orbKey[c], i ? gap : 0));
      key(config.keys.invoke, gap);
      if (action === ACTION.PREPARE) return steps;
      wait = timing.castDelayMs;
    } else if (action === ACTION.SLOT2) {
      slot = config.keys.slot2;
    }
    if (spell.selfCast) {
      // Каст на себя (Cataclysm): Alt зажимается отдельным шагом, чтобы Dota успела его
      // увидеть до клавиши способности
      steps.push({ type: 'down', vk: VK_ALT[1], wait });
      key(slot, timing.altDelayMs);
      steps.push({ type: 'up', vk: VK_ALT[1], wait: timing.altDelayMs });
    } else key(slot, wait);
    const slotMode = effectiveSlotMode(config,action === ACTION.SLOT2 ? 'slot2' : 'slot1');
    if (slotMode === 'click' && spell.target) steps.push({ type: 'click', wait: timing.clickDelayMs });

    return steps;
  }

  function updateBindings(patch){
    // Retain held/swallowed keys, chat, enabled state and selected timing profile.
    Object.assign(config,patch);
    Object.assign(orbKey,{Q:config.keys.quas,W:config.keys.wex,E:config.keys.exort});
    talkVk=vkOf(config.voiceChatKey);always=config.listen==='always'||!talkVk;
    blockedVk.clear();for(const name of config.blockKeys||[]){const vk=vkOf(config.keys[name]);if(vk)blockedVk.add(vk);}
    s.talkKey=always?'':String(config.voiceChatKey).toUpperCase();
    s.listening=always;
    send('bindings');
  }
  return { handleKey, setVoiceReady, buildSequence, state: s, send, toggle, updateBindings };
}

// A manual click between the targeting key and our confirmation supersedes it.
function createClickGuard(){
  let armed=false,interrupted=false;
  return {
    reset(){armed=false;interrupted=false;},
    arm(){armed=true;interrupted=false;},
    manualClick(){if(armed)interrupted=true;},
    get interrupted(){return interrupted;},
  };
}
module.exports = { createVoiceCast, vkOf, ACTION, SELECT_HERO_ACTION, createClickGuard, effectiveSlotMode, effectiveAbilityMode };
