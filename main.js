// Голосовой каст Инвокера: говоришь название способности — она собирается и применяется.
// Хук клавиатуры и нажатия — в отдельном потоке (hook-worker.js), распознавание речи —
// офлайн через Vosk в окне оверлея, состояние способностей — из Dota GSI.
const { app, BrowserWindow, screen, session, Tray, Menu, dialog, shell, clipboard, nativeImage } = require('electron');
const { Worker } = require('worker_threads');
// Acquire before touching logs, model or native hooks. Same app name across releases.
if (!app.requestSingleInstanceLock()) {
  console.log('Voice Invoker уже запущен. Открываю настройки существующего экземпляра.');
  app.exit(0);
} else {
let settingsRequested = process.env.VI_REOPEN_SETTINGS === '1' || process.argv.includes('--vi-reopen-settings');
let serverReady = false;
let offerDotaRestart=process.argv.includes('--vi-offer-dota-restart');
let tray = null;
let trayStateKey='', diagnosticsAutoOpened=false, fatalShown=false;
let setupFailedAtStartup=process.env.VI_SETUP_FAILED==='1', startupDiagnosticTimer=null;
app.on('second-instance', (_event,argv) => {
  if(argv.includes('--vi-offer-dota-restart'))offerDotaRestart=true;
  if (serverReady && !shutdown) {openSettings();void offerRestartIfRequested();}
  else settingsRequested = true;
});
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {setupDota,storedFolder}=require('./gsi-setup');
const {holdDuration}=require('./input-compat');
const {effectiveHotkeys,validateHotkeys,describeHotkeys}=require('./hotkeys');
const {createRecovery}=require('./recovery');
const {voskBrowserBundle}=require('./vosk-worker-diagnostics');
const {errorDetails,reportError}=require('./error-details');
const {rotateRunLog}=require('./log-rotation');
const autorun = require('./autorun');
const koffi = require('koffi');
const SPELLS = require('./spells');
const heroProfiles = require('./hero-profiles');
const { ITEM_KEYS, ITEM_SLOTS, readInventory, planItem, validateItemCastModes, namedItemTargets } = require('./items');
const { readModelWords, checkDictionary, suggestWords } = require('./model-words');
const { resolveCommands } = require('./custom-commands');
const { importBindings,steamRoot } = require('./dota-bindings');
const { processStatus, supportReport, bindingSignature,discoverDota } = require('./diagnostics');
const {bindingUpdate,watchBindingFile,BUFFER_SIZE,writeBindingUpdate}=require('./binding-sync');
const { allowedHost, allowedOrigin, jsonContentType, readJson } = require('./local-http');
const { validateKeys } = require('./key-validation');
const { saveJsonAtomic } = require('./config-storage');
const { ACTION, vkOf, SELECT_HERO_ACTION, effectiveSlotMode } = require('./logic');
const { decodeVoiceCommand } = require('./phrase-parser');
const { normalizeProfile, getTiming, encodeCast, MAX_CAST_ID, profileLabel } = require('./timing-profiles');
const { WM_APP_VOICE_READY, WM_APP_CAST, WM_APP_QUIT, WM_APP_TOGGLE, WM_APP_BINDINGS, WM_APP_HERO_CAST } = require('./messages');

/** @type {{port:number,authToken:string,keys:Record<string,string>,voiceChatKey:string,blockKeys:string[],listen:string,castMode:string,timingProfile:string,keyDelayMs:number,castDelayMs:number,slotWaitMs:number,clickDelayMs:number,altDelayMs:number,chainGapMs:number,microphone:string,windowTitle:string,phrases:Record<string,string[]>,acceptInjected:boolean,debugSteps:boolean,inputHoldMs?:number,hotkeys?:Record<string,string>,experimentalFrames?:boolean,experimentalModel?:string,testOnly?:boolean,disabledPhrases?:Record<string,string[]>,customSpellPhrases?:Record<string,string[]>,itemPhrases?:Record<string,string[]>,expandedVocabulary?:boolean,slotCastModes?:Record<string,string>,itemCastModes?:Record<string,string>,namedItemPhrases?:Record<string,string[]>,syncedItemCastModes?:Record<string,string>,autoSyncBindings?:boolean,syncQuickcast?:boolean,heroProfileMode?:string,manualHero?:string,useV3?:boolean,abilityCastModes?:Record<string,string>,disabledHeroPhrases?:Record<string,string[]>,customHeroPhrases?:Record<string,string[]>,selectHeroBeforeCast?:boolean,screamEnabled?:boolean,screamThresholds?:Record<string,number|null>,screamOverlay?:boolean,screamStartDb?:number,abilityHoldMs?:Record<string,number>,screamHoldMs?:number}} */
const config = {
  port: 3055,
  // Должен совпадать с "token" в gamestate_integration_voice_invoke.cfg
  authToken: 'voice_invoke',
  // Клавиши Dota: сферы, Invoke и два слота собранных способностей
  keys: { quas: 'Q', wex: 'W', exort: 'E', invoke: 'R', slot1: 'D', slot2: 'F' },
  // Клавиша голосового чата Dota: плагин слушает, пока она зажата
  voiceChatKey: 'G',
  // Клавиши, которые игроку нажимать нельзя (имена из keys): способности только голосом.
  // ["invoke"] — нельзя собирать руками; добавь "slot1", "slot2", чтобы нельзя было и применять.
  blockKeys: ['invoke'],
  // "hold" — слушать, пока зажата voiceChatKey; "always" — слушать постоянно
  listen: 'hold',
  // Как применять способность с целью:
  //   "click"     — нажать клавишу и кликнуть левой кнопкой (обычный каст в Dota)
  //   "quickcast" — только клавиша (в Dota включён быстрый каст)
  castMode: 'click',
  autoSyncBindings:true,syncQuickcast:true,
  // Универсальные профили героев: auto — по GSI, manual — выбранный профиль.
  heroProfileMode: 'auto',
  manualHero: '',
  // Применение способностей громким криком: выключено по умолчанию.
  screamEnabled: false,
  screamThresholds: {},
  // Оверлей с уровнем крика и распознаваемыми словами включён по умолчанию.
  screamOverlay: true,
  // Начало крика (дБ) и минимальное удержание уровня (мс) для срабатывания.
  screamStartDb: -26,
  screamHoldMs: 500,
  // Выбирать героя перед кастом (клавиша HeroSelect перемещает камеру к герою).
  // По умолчанию выключено: способность кастуется без принудительного выбора героя.
  selectHeroBeforeCast: false,
  // Полная модель Vosk V3.1 по умолчанию; V2 остаётся резервной.
  useV3: true,
  abilityCastModes: {},
  // Экспериментальный режим декодера: '' | frames3 | fast | accurate.
  experimentalModel: '',
  // Паузы между нажатиями, мс
  timingProfile: 'normal',
  keyDelayMs: 35,
  castDelayMs: 90,   // после Invoke перед клавишей способности (только без данных от Dota)
  slotWaitMs: 1500,  // сколько ждём появления способности в слоте после Invoke
  clickDelayMs: 60,  // после клавиши способности перед кликом
  altDelayMs: 30,    // Alt зажат за столько до клавиши и отпускается через столько после (Cataclysm)
  chainGapMs: 40,    // между способностями, названными подряд в одной фразе
  // Название микрофона, как в окне настроек ("" — системный по умолчанию)
  microphone: '',
  // Работать только когда активно окно с этим заголовком ("" — всегда)
  windowTitle: 'Dota 2',
  // Фразы, по которым узнаются способности. Слушает только русская модель, поэтому фразы
  // пишутся по-русски (английские названия — как слышатся: «сан страйк»). Слова должны
  // быть в словаре модели: если слова нет, при запуске в консоли будет предупреждение —
  // подбери похожее по звучанию.
  phrases: {
    // Исторические варианты для исходной модели сохранены; точные названия добавляет V2.
    // Реплики Инвокера: имена собственные (Садрон, Корикс, Шимарэ, Торнарус, Харлек...) и редкие
    // слова тоже разбиты на похожие слова из словаря («сад рона», «торна руса», «хар лека»).
    invoker_cold_snap: ['колд с нэп', 'колд', 'холод', 'заморозка',
      'длительная дрожь сад рона', 'длительная дрожь', 'обрати хрупкость льда', 'хрупкость льда'],
    invoker_ghost_walk: ['гост волк', 'походка призрака', 'я ускользая из вида', 'я ускользает из вида',
      'дух летаргии', 'призрак мира', 'призрак мирона'],
    invoker_ice_wall: ['айс вол', 'бастион горести', 'стенка', 'ледяная стена',
      'гибельной стена кори икса', 'гибельной стена', 'белая пустошь зовёт', 'белая пустошь'],
    invoker_emp: ['эмп', 'и эм пи', 'импульс',
      'экстра мана пульс', 'мана пульс', 'пульс шима ре', 'недоброе коло вращение эндо леона', 'недоброе коло вращение'],
    invoker_tornado: ['мои враги парят', 'ветра', 'торнадо', 'когти торна руса', 'когти торнадо'],
    invoker_alacrity: ['ала кри ти', 'рвение экспорта', 'ускорение',  // «алакрити», «рвение эксорта»
      'узри истинную скорость', 'истинную скорость', 'заклятие стремительности гас тера', 'заклятие стремительности'],
    invoker_sun_strike: ['сан страйк', 'солнечный удар', 'заклятье испепелить хар лека', 'заклятье испепеляющий',
      'экспорт трио нис', 'экспорт три солар'],
    invoker_forge_spirit: ['морж спирит', 'форс спирит', 'моржи', 'духи',  // «форж спирит», «форжи»
      'элементы горя', 'элемент али горя', 'хитроумные конструкции кальвина', 'хитроумные конструкции',
      'разрушители из воли и брони', 'союзник из ниоткуда'],
    // «чаос метеор» модель слышит как «хаос метеор»; «узрите тефтель» — как «узрите теплеть»
    invoker_chaos_meteor: ['котлета', 'метеор', 'хаос метеор', 'узрите теплеть', 'узрите тефлон',
      'пиро класс бездны', 'огонь небес тара ка', 'огонь небес', 'небесное инферно',
      'карно сфера бездны галла рона', 'карно сфера бездны'],
    invoker_deafening_blast: ['де фен инг бласт', 'бласт', 'звуковой бум',  // «дефенинг бласт»
      'три сферический взрыв', 'оглушающий трио', 'звуковой обездвижить булл фонтан', 'звуковой обездвижить'],
    // Слова «катаклизм» в словаре нет — модель слышала вместо него «сан страйк»
    invoker_cataclysm: ['катаклизма', 'катаклизмы', 'катаклизмов', 'ката клизм'],
  },
  // Для отладки
  acceptInjected: false,
  debugSteps: false,
};
const EXTRA_PHRASES = require('./extra-phrases.json');
const { catalog, exclusions, mergeCatalog } = require('./phrase-preferences');
const { experimentalModel, EXPERIMENTS } = require('./experimental-model');
const {initializeUserData}=require('./user-data');
let DATA_DIR;
try {DATA_DIR=initializeUserData(__dirname);}
catch(e){
 console.error('User data initialization failed:',JSON.stringify(errorDetails(e)));
 dialog.showErrorBox('Voice Invoker — ошибка данных','Не удалось открыть папку пользовательских данных: '+e.message+'\nСтарые настройки не удалены.');
 process.exit(1);
}
const safeGraphicsFile=path.join(DATA_DIR,'safe-graphics');
const diagnosticInputFile=path.join(DATA_DIR,'input-diagnostics');
const diagnosticInput=fs.existsSync(diagnosticInputFile);
if(fs.existsSync(safeGraphicsFile)||diagnosticInput)app.disableHardwareAcceleration();
if(process.env.VI_LIFECYCLE_DIR)app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
/** User configuration is extensible JSON; accepted settings are validated before saving. @type {Record<string, any>} */
let userConfig = {};
let configInvalid=false, configBackup=false, configReadError=null;
try {
  const loaded=JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8').replace(/^\uFEFF/,''));
  if(!loaded||typeof loaded!=='object'||Array.isArray(loaded))throw Error('Invalid settings object');
  userConfig=loaded;
  Object.assign(config, userConfig, {
    keys: { ...config.keys, ...(userConfig.keys || {}) },
    phrases: mergeCatalog(config.phrases,userConfig.phrases),
  });
} catch (e) {
  if (e.code !== 'ENOENT') {
    configInvalid=true;userConfig={};
    try {fs.copyFileSync(CONFIG_FILE,CONFIG_FILE+'.broken',fs.constants.COPYFILE_EXCL);configBackup=true;}catch {configBackup=fs.existsSync(CONFIG_FILE+'.broken');}
    configReadError=e;
  }
}
config.hotkeys=effectiveHotkeys(userConfig.hotkeys);
config.inputHoldMs=holdDuration(userConfig.inputHoldMs);
config.debugSteps=userConfig.debugSteps===true||diagnosticInput;
if(diagnosticInput)config.inputHoldMs=40;
if(userConfig.useV3!==undefined)config.useV3=userConfig.useV3===true;
else if(userConfig.useV3Preview!==undefined)config.useV3=userConfig.useV3Preview===true;
else config.useV3=true;
config.heroProfileMode=userConfig.heroProfileMode==='manual'?'manual':'auto';
config.manualHero=typeof userConfig.manualHero==='string'&&Object.hasOwn(require('./hero-profiles.json'),userConfig.manualHero)?userConfig.manualHero:'';
config.abilityCastModes=userConfig.abilityCastModes&&typeof userConfig.abilityCastModes==='object'?{...userConfig.abilityCastModes}:{};
config.customHeroPhrases=heroProfiles.normalizeCustomHeroPhrases(userConfig.customHeroPhrases);
config.disabledHeroPhrases=heroProfiles.normalizeDisabledPhrases(userConfig.disabledHeroPhrases,config.customHeroPhrases);
config.screamEnabled=userConfig.screamEnabled===true;
config.screamThresholds=heroProfiles.normalizeScreamThresholds(userConfig.screamThresholds);
config.screamOverlay=userConfig.screamOverlay!==false;
config.screamStartDb=heroProfiles.normalizeScreamStartDb(userConfig.screamStartDb,config.screamThresholds);
config.screamHoldMs=heroProfiles.normalizeScreamHoldMs(userConfig.screamHoldMs);
config.abilityHoldMs=heroProfiles.normalizeAbilityHolds(userConfig.abilityHoldMs);
config.selectHeroBeforeCast=userConfig.selectHeroBeforeCast===true;
config.experimentalModel=typeof userConfig.experimentalModel==='string'&&Object.hasOwn(EXPERIMENTS,userConfig.experimentalModel)?userConfig.experimentalModel:(userConfig.experimentalFrames===true?'frames3':'');
// Клавиши ещё ни разу не настраивались — при запуске откроем окно настроек
const firstRun = !userConfig.keys;

const { prepareExpandedModel } = require('./model-selection');
const {selectModel:selectV3,importModel:importV3,downloadModel:downloadV3,manifest:v3Manifest}=require('./v31-model');
const MODEL_DIR = path.join(__dirname, 'model');
const RU_NAME = 'vosk-model-small-ru-0.22';
const RU_URL = `https://alphacephei.com/vosk/models/${RU_NAME}.zip`;
let RU_PATH = path.join(MODEL_DIR, RU_NAME + '.tar.gz');
const phraseToSpell = Object.create(null);
const skipped = [];
const allPhrases = catalog(Object.fromEntries(Object.entries(config.phrases).filter(([id])=>SPELLS.some(s=>s.id===id))), EXTRA_PHRASES);
let modelWords=null;
let modelInfo = { active: false, reason: 'initializing' }, experimental = null;
let activeModelVersion='stock', modelRoute='/model-ru.tar.gz';
let voiceInfo = {ready:false, message:''}, lastTest = null;
let lastListenIssue=null;
let inputRights={appElevated:null,dotaElevated:null},rightsWarningShown=false,rendererCrashSeen=false,safeGraphicsOffered=false;
let voiceAttempt=0;
let voicePhase='starting', voiceError=false, voiceRecovery=null, overlayWindow=null, voiceRetries=0, voiceWatchdog=null, restartingVoice=false;
function markVoiceUnavailable(message,phase='error'){
 voiceReady=false;voicePhase=phase;voiceError=phase==='error';voiceInfo={ready:false,message};
 toHook(WM_APP_VOICE_READY,0);lastHookReadiness=null;discardWaiting();
 if(last){last={state:{...last.state,voiceReady:false}};broadcast({...last,event:'voice'});}
}
const testOnly = config.testOnly === true;

// Build the command set only after the local/downloaded model has been selected.
function configurePhrases(useExpanded) {
  const commands=resolveCommands(allPhrases,EXTRA_PHRASES,config,modelWords,useExpanded,{strict:false});
  config.phrases=commands.active;
  const isRussian = (phrase) => /[а-яё]/i.test(phrase);
  if(commands.errors.length)log('Пропущенные пользовательские фразы:',commands.errors.join('; '));
  for (const s of [...SPELLS, ...ITEM_SLOTS,...namedItemTargets(commands.namedItemPhrases)]) {
    for (const p of config.phrases[s.id] || []) {
      if (isRussian(p) || 'itemSlot' in s || 'itemName' in s || commands.customSpellPhrases[s.id]?.includes(p)) phraseToSpell[p.toLowerCase()] = s.id;
      else skipped.push(p);
    }
  }
}

// Rotate only on process startup. Reloading the voice overlay appends to this log.
const LOG_FILE = path.join(DATA_DIR, 'log.txt');
try {rotateRunLog(DATA_DIR);}
catch(error){reportError('logs','rotate-run',error);}
function log(...a) {
  const line = [new Date().toISOString(), ...a].join(' ');
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (e) { reportError('logs','append',e); }
}

function logProblem(component, stage, error, context={}) {
  log('ERROR', JSON.stringify({...errorDetails(error),component,stage:error?.stage??stage,...context}));
}
// Polling can hit the same failure repeatedly. Keep its full first record and
// log any change in the error or the underlying numeric code.
const lastPollErrors=new Map();
function logPollProblem(component,stage,error,context={}){
  const key=component+':'+stage;
  const details=JSON.stringify({...errorDetails(error),...context});
  if(lastPollErrors.get(key)===details)return;
  lastPollErrors.set(key,details);
  logProblem(component,stage,error,context);
}
log('Запуск Voice Invoker',require('./package.json').releaseVersion);
if(configReadError)logProblem('settings','load',configReadError,{backup:configBackup});
if(!process.defaultApp&&!process.env.VI_LIFECYCLE_DIR){
  try{
    const status=autorun.getAutorunStatus();
    if(status.enabled){const result=autorun.cleanupAutorun({log});if(result.removed.length)log('Автозапуск: очищены старые дубликаты ('+result.removed.length+')');}
  }catch(e){logProblem('autorun','startup-cleanup',e);}
}

// ---------- Модель распознавания (скачивается один раз, ~45 МБ) ----------
async function download(url, file) {
  const res = await fetch(url,{signal:AbortSignal.timeout(120000)});
  if (!res.ok) throw Object.assign(Error(`HTTP ${res.status}`),{status:res.status});
  fs.writeFileSync(file + '.part', Buffer.from(await res.arrayBuffer()));
  fs.renameSync(file + '.part', file);
}

async function ensureModel() {
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  if (fs.existsSync(RU_PATH)) return;
  log('Скачиваю русскую модель распознавания (~45 МБ, один раз)...');
  const zip = path.join(MODEL_DIR, RU_NAME + '.zip');
  await download(RU_URL, zip);
  // tar.exe входит в Windows 10 и новее, умеет читать .zip
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-xf', zip], { cwd: MODEL_DIR });
  execFileSync(tar, ['-czf', RU_PATH, RU_NAME], { cwd: MODEL_DIR });
  fs.rmSync(path.join(MODEL_DIR, RU_NAME), { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  log('Русская модель скачана');
}

// ---------- Связь с потоком хука ----------
const user32 = koffi.load('user32.dll');
const PostThreadMessageW = user32.func('bool __stdcall PostThreadMessageW(uint32 idThread, uint32 Msg, uintptr_t wParam, intptr_t lParam)');
let hookThreadId = 0;
let hookWorker = null;
let shutdown = null;
let exiting = false;
let voiceReady = false;
const hookLastError=koffi.load('kernel32.dll').func('uint32 __stdcall GetLastError(void)');
function toHook(msg,wParam,lParam=0){
  if((shutdown&&msg!==WM_APP_QUIT)||!hookThreadId)return false;
  const sent=PostThreadMessageW(hookThreadId,msg,wParam,lParam);
  if(!sent)logPollProblem('input','post-thread-message',{
    code:hookLastError(),message:'PostThreadMessageW returned 0',
  },{threadId:hookThreadId,windowsMessage:msg});
  return sent;
}

// ---------- Состояние игры из Dota GSI ----------
let gsi = null; // { at, hero, abilities: { name: {cooldown, can_cast, level} }, slots: [name, name] }
let gsiWarned = false;
let gsiRejectedAt = null;
let lastHookReadiness=null;
let heroProfileRevision=0, heroProfileKey='', heroProfileIdentity='';
function heroProfileOptions(){return {gsi,abilityHoldMs:config.abilityHoldMs,screamHoldMs:config.screamHoldMs,mode:config.heroProfileMode,manualHero:config.manualHero,disabledHeroPhrases:config.disabledHeroPhrases||{},customHeroPhrases:config.customHeroPhrases||{},screamEnabled:config.screamEnabled===true,screamThresholds:config.screamThresholds||{}};}
function currentHeroProfile(){
 const options=heroProfileOptions();
 const p=heroProfiles.snapshot(gsi,Date.now(),modelWords,options);
 const screamTimers=p.scream?heroProfiles.screamTimers(gsi,p,options):[];
 const screamReady=p.scream && screamTimers.length>0 && ['active','invoker'].includes(p.mode)
   && gsi?.alive===true && gsi.selected!==false;
 return {...p,screamEnabled:options.screamEnabled,screamReady,screamTimers,revision:heroProfileRevision,speechReady:voiceReady,screamStartDb:config.screamStartDb,screamHoldMs:config.screamHoldMs};}
function refreshHeroProfile(){
 const p=currentHeroProfile(), key=JSON.stringify([p.screamEnabled,p.screamReady,p.screamTimers,p.hero,p.mode,p.grammar,p.scream,p.screamThresholds,p.form,p.manual,p.gsiHero,config.screamOverlay!==false,config.screamStartDb,config.screamHoldMs]);
 if(key===heroProfileKey)return;
 const identity=heroProfiles.profileIdentity(p), identityChanged=identity!==heroProfileIdentity;
 heroProfileKey=key;heroProfileIdentity=identity;heroProfileRevision++;
 if(last)broadcast({...last,event:identityChanged?'hero-profile':'hero-profile-update'});
}
function updateHookReadiness(){
 const profile=heroProfiles.snapshot(gsi,Date.now(),modelWords,heroProfileOptions());
 const activeHero=profile.mode==='invoker'||profile.mode==='active';
 const ready=!!voiceReady&&(testOnly||(!restartingDota&&gsi&&Date.now()-gsi.at<5000&&gsi.alive&&activeHero));
 if(ready===lastHookReadiness)return;
 if(toHook(WM_APP_VOICE_READY,ready?1:0))lastHookReadiness=ready;
 if(!ready)discardWaiting();
}


function handleGsi(data) {
  if(restartingDota)return;
  if (config.authToken && data?.auth?.token !== config.authToken) {
    if(gsiRejectedAt===null)logProblem('gsi','authenticate',{code:'GSI_AUTH_REJECTED',message:'Токен GSI отсутствует или не совпадает с настройками'});
    gsiRejectedAt = Date.now();
    return;
  }
  gsiRejectedAt = null;
  const abilities = {};
  const slots = [];
  // Порядок ability0..N совпадает с порядком на панели: два слота способностей идут
  // после сфер (invoker_empty1/2, пока слот пуст)
  const keys = Object.keys(data.abilities || {}).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
  for (const k of keys) {
    const a = data.abilities[k];
    if (!a || !a.name) continue;
    const slot = parseInt(k.slice(7), 10);
    abilities[a.name] = { ...a, slot };
    if ((a.name.startsWith('invoker_empty') || SPELLS.some((s) => s.id === a.name)) && slots.length<2) slots.push(a.name);
  }
  if(gsi?.hero !== (data.hero?.name || null)){discardWaiting();predicted=null;lastQueued={id:null,at:0};}
  if (!gsi || Date.now()-gsi.at>30000) {log('Данные от Dota получены (GSI работает)');void watchBindings(true);}
  gsi = {
    at: Date.now(),
    hero: data.hero?.name || null,
    alive: data.hero?.alive === true,
    selected: typeof data.hero?.selected_unit==='boolean'?data.hero.selected_unit:null,
    scepter: data.hero?.aghanims_scepter, // undefined, если игра не сообщает
    abilities,
    slots,
    items: readInventory(data.items),
  };
  refreshHeroProfile();
  checkSlot();
  // Очередь могла ждать свежих данных об Invoke
  updateHookReadiness();
  if (queue.length) pump();
}

// Пока Dota не прислала данные после нашего каста, состояние слотов считаем сами:
// собранная способность встаёт в слот 1, бывшая из слота 1 уходит во второй.
// { after, slots, used, invoked } — сбрасывается первым пакетом GSI, пришедшим позже after.
let predicted = null;
function prediction() {
  if (predicted && gsi && gsi.at > predicted.after) predicted = null;
  return predicted;
}

// Решаем, что нажимать для способности: { action }, { refuse: причина } или { wait: true }
function plan(spell, prepareOnly = false) {
  if (spell.itemSlot||spell.itemName) return planItem(spell,gsi,config,prepareOnly,Date.now());
  if (spell.keyName) return heroProfiles.planHero(gsi, spell, config, Date.now());
  const fresh = gsi && Date.now() - gsi.at < 5000 && gsi.hero;
  if (!fresh) {
    if (!gsiWarned) log('Нет свежих данных Dota (GSI) — голосовые нажатия приостановлены');
    gsiWarned = true;
    return {refuse:'Нет свежих данных GSI; проверь диагностику'};
  }
  gsiWarned = false;
  if (gsi.hero !== 'npc_dota_hero_invoker') return { refuse: 'Герой не Инвокер' };
  if (!gsi.alive) return { refuse: 'Герой мёртв' };

  if (!prepareOnly && spell.needsScepter && gsi.scepter === false) return { refuse: `${spell.name}: нужен Аганим` };

  // Cataclysm — это Sun Strike, поэтому смотрим на слот базовой способности
  const id = spell.base || spell.id;
  const pr = prediction();
  if (!prepareOnly && pr && pr.used.has(id)) return { refuse: `${spell.name} на перезарядке` };
  const slot = (pr ? pr.slots : gsi.slots).indexOf(id);
  if (slot >= 0) {
    if (prepareOnly) return gsi.slots.includes(id) ? { prepared: true } : { wait: true };
    const own = gsi.abilities[id];
    if (own && own.cooldown > 0) return { refuse: `${spell.name} на перезарядке (${Math.ceil(own.cooldown)} сек)` };
    if (own && own.can_cast === false) return { refuse: `${spell.name}: нельзя применить (мана или контроль)` };
    return { action: slot === 1 ? ACTION.SLOT2 : ACTION.SLOT1 };
  }
  // Invoke только что нажат — его перезарядку узнаем из следующего пакета Dota
  if (pr && pr.invoked) return { wait: true };
  const invoke = gsi.abilities.invoker_invoke;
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
  return gsi&&now-gsi.at<5000&&gsi.hero==='npc_dota_hero_invoker'&&gsi.alive===true?gsi.selected:null;
}
function ensureSelection(entry,profile,resume){
  if(config.selectHeroBeforeCast!==true)return {};
  const now=Date.now(),selected=selectionStatus(now);
  const freshHero=gsi&&now-gsi.at<5000&&gsi.hero;
  const wrongHero=!!freshHero&&freshHero!=='npc_dota_hero_invoker';
  clearTimeout(selectionTimer);selectionTimer=null;
  const delay=ms=>{selectionTimer=setTimeout(resume,ms);return {wait:true};};
  if(selected===true&&(lastClickAt===null||gsi.at>lastClickAt)){lastClickAt=null;}
  if(entry.selectionAt!==undefined){
    if(now<busyUntil)return delay(busyUntil-now);
    if(selected===true&&gsi.at>entry.selectionAt){lastClickAt=null;return {};}
    if(entry.confirmHero&&freshHero==='npc_dota_hero_invoker'&&gsi.alive===true&&selected!==false&&gsi.at>entry.selectionAt){lastClickAt=null;return {};}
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
function dispatchCast(spell, action, profile) {
  if (activeCast || restartingDota) return false;
  castRequestId = castRequestId % MAX_CAST_ID + 1;
  const id = castRequestId;
  // Scream resolution returns an annotated spell, not the original array object.
  const spellIndex=action===SELECT_HERO_ACTION?1:spell.itemSlot?SPELLS.length+spell.itemSlot:SPELLS.findIndex(s=>s.id===spell.id)+1;
  if (!spellIndex || !toHook(WM_APP_CAST, spellIndex, encodeCast(action, profile, id))) return false;
  activeCast = { id, spell, action, profile, timedOut: false, watchdog: null };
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
function dispatchHeroCast(spell, plan, profile) {
  if (activeCast || restartingDota) return false;
  castRequestId = castRequestId % MAX_CAST_ID + 1;
  const id = castRequestId;
  const payload = { id: spell.id, name: spell.name, keyName: plan.keyName, target: plan.target === true, altCast: plan.altCast === true };
  try { writeBindingUpdate(heroCastBuffer, payload); }
  catch (e) { logProblem('input', 'hero-cast-buffer', e); return false; }
  if (!toHook(WM_APP_HERO_CAST, id, encodeCast(ACTION.HERO, profile, id))) return false;
  activeCast = { id, spell, action: ACTION.HERO, profile, timedOut: false, watchdog: null };
  const timing = getTiming(config, profile);
  const limit = 5000 + 5 * (config.inputHoldMs||0) + 3 * timing.keyDelayMs + timing.castDelayMs + timing.clickDelayMs + 2 * timing.altDelayMs;
  activeCast.watchdog = setTimeout(() => {
    if (activeCast?.id !== id) return;
    activeCast.timedOut = true;
    discardWaiting();
    log('Поток ввода не подтвердил завершение; новые команды остановлены до ответа');
  }, limit);
  return true;
}

function handleCastComplete(m) {
  if (!activeCast || m.id !== activeCast.id) return;
  lastCastStatus=m.ok?'sent':'failed';
  lastCastReason=m.ok?null:({'Dota lost focus':'focus','Dota chat is open':'chat','Previous cast still active':'busy','Voice casting disabled':'disabled','Microphone or model unavailable':'voice-not-ready','Microphone unavailable':'input-not-ready','Voice casting disabled or microphone unavailable':'input-not-ready'}[m.reason]||'input-error');
  if(m.clicked===true||m.selectionRisk===true)lastClickAt=Date.now();
  const finished = activeCast;
  clearTimeout(finished.watchdog);
  activeCast = null;
  if (finished.timedOut) m = { ...m, ok: false, reason: 'Тайм-аут подтверждения ввода' };
  if (config.debugSteps || !m.ok) log('Каст:', finished.spell.name, m.profile, Math.round(m.elapsedMs) + ' мс', m.ok ? 'SendInput accepted (game confirmation separate)' : m.reason);
  if (!m.ok) {
    logProblem('input','cast',{code:m.errorCode??lastCastReason,message:m.reason||'Ошибка ввода'},
      {castId:m.id,spell:finished.spell.id,profile:m.profile,elapsedMs:m.elapsedMs,...m.input});
    discardWaiting();
    predicted = null;
    busyUntil = 0;
    return broadcast({ ...last, event: 'refuse', spell: finished.spell, reason: m.reason || 'Ошибка ввода' });
  }
  if(finished.action===SELECT_HERO_ACTION){
    busyUntil=Date.now()+60;
    log('Восстановление выбора Инвокера: клавиша отправлена');
    if(awaitingSlot)checkSlot();else pump();
    return;
  }
  if (finished.action === ACTION.PREPARE && awaitingSlot && last?.state.enabled) {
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
  if(restartingDota)return;
  const { phrase, prepareOnly } = decodeVoiceCommand(command);
  const id=phraseToSpell[phrase];
  const spell = SPELLS.find(s=>s.id===id) || ITEM_SLOTS.find(s=>s.id===id) || (id?.startsWith('item_')?{id,name:id,itemName:id}:null);
  if (!spell) return;
  if (!last || !last.state.enabled || !last.state.voiceReady || activeCast?.timedOut) return;
  if(queue.length>=32)return;
  // Одну и ту же фразу могут услышать обе модели — второй раз не кастуем
  const dedupId = (prepareOnly ? 'prepare:' : 'cast:') + spell.id;
  if (lastQueued.id === dedupId && Date.now() - lastQueued.at < 2500) return;
  lastQueued = { id: dedupId, at: Date.now() };
  queue.push({ spell, phrase, prepareOnly, at: Date.now() });
  pump();
}
function castHeroByPhrase(command) {
  if (restartingDota) return;
  const { phrase, prepareOnly } = decodeVoiceCommand(command);
  if (prepareOnly) { log(`"${phrase}" -> отказ: подготовка доступна только Инвокеру`); return; }
  const profile = heroProfiles.snapshot(gsi, Date.now(), modelWords, heroProfileOptions());
  if (profile.mode !== 'active') return;
  const spell = heroProfiles.resolve(gsi, phrase, Date.now(), modelWords, heroProfileOptions());
  if (!spell || !spell.dispatch) return;
  if (!last || !last.state.enabled || !last.state.voiceReady || activeCast?.timedOut) return;
  if (queue.length >= 32) return;
  const dedupId = 'hero:' + spell.id + (spell.altCast ? ':alt' : '') + (spell.intent !== 'cast' ? ':' + spell.intent : '');
  if (lastQueued.id === dedupId && Date.now() - lastQueued.at < 2500) return;
  lastQueued = { id: dedupId, at: Date.now() };
  queue.push({ spell, phrase, prepareOnly: false, at: Date.now(), hero: true });
  pump();
}


function pump() {
  clearTimeout(pumpTimer);
  pumpTimer = null;
  if (restartingDota || !last?.state.enabled || !last.state.voiceReady) { discardWaiting(); return; }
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
    const profile=normalizeProfile(last?.state.timingProfile || config.timingProfile);
    const selection=entry.hero||entry.item?{}:ensureSelection(entry,profile,pump);
    if(selection.wait)return;
    if(selection.refuse){queue.shift();cast(spell,phrase,selection,profile,prepareOnly);continue;}
    let p = plan(spell, prepareOnly);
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
    lastCastStatus='refused';lastCastReason='game-state';
    log(`"${phrase}" -> отказ: ${p.refuse}`);
    return broadcast({ ...last, event: 'refuse', spell, reason: p.refuse });
  }
  if (p.action === 'hero') {
    if (prepareOnly) return cast(spell, phrase, { refuse: 'Подготовка доступна только Инвокеру' });
    const how = `${spell.keyName}${p.altCast ? ' + Alt' : ''}${p.target ? ' + клик' : ''}`;
    log(`"${phrase}" -> ${spell.name} (${how})`);
    if (!dispatchHeroCast(spell, p, profile)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
    return broadcast({ ...last, event: 'cast', spell, aim: overlayAim() });
  }
  if (p.itemSlot) {
    const item=ITEM_SLOTS[p.itemSlot-1];
    if(!dispatchCast(item,p.action,profile))return cast(spell,phrase,{refuse:'Поток ввода недоступен'});
    log('Предмет: '+(spell.itemName||gsi?.items?.[p.itemSlot-1]?.name||item.name)+' / '+item.name+' / '+(p.action===ACTION.SLOT1?'обычный каст':'Quickcast'));
    return broadcast({...last,event:'item',spell:item});
  }
  if (prepareOnly) {
    if (p.prepared) return notifyPrepared(spell, true);
    if (p.action !== ACTION.PREPARE) return cast(spell, phrase, { refuse: 'Невозможно подготовить способность' });
    log(`"${phrase}" -> подготовка ${spell.name}`);
    const from = Date.now();
    if (!dispatchCast(spell, ACTION.PREPARE, profile)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
    awaitingSlot = { spell, phrase, from, profile, prepareOnly: true, unconfirmed: !!p.unconfirmed, timer: null };
    return;
  }
  // Есть данные от Dota: собираем и ждём, пока способность появится в слоте (см. checkSlot).
  // Вслепую остаётся только фиксированная пауза castDelayMs.
  if (p.action === ACTION.INVOKE && gsi?.hero && Date.now() - gsi.at < 5000) {
    log(`"${phrase}" -> ${spell.name}: Invoke, жду появления в слоте`);
    const from = Date.now();
    if (!dispatchCast(spell, ACTION.PREPARE, profile)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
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
  broadcast({ ...last, event: confirmed ? 'prepared' : 'prepare-unconfirmed', spell: displaySpell });
}

function checkSlot() {
  if (!awaitingSlot || activeCast || !gsi || !last?.state.enabled || !last.state.voiceReady) return;
  const { spell, phrase, from, timer, profile, prepareOnly } = awaitingSlot;
  if (gsi.at < from) return;
  // When the unit was deselected during Invoke, restore selection before
  // interpreting the slot list; an enemy packet may have no Invoker slots.
  if(!prepareOnly&&(gsi.selected===false||awaitingSlot.selectionAt!==undefined||(lastClickAt!==null&&gsi.hero!=='npc_dota_hero_invoker'))){
    const selection=ensureSelection(awaitingSlot,profile,checkSlot);
    if(selection.wait)return;
    if(selection.refuse){clearTimeout(timer);awaitingSlot=null;cast(spell,phrase,selection,profile);return pump();}
  }
  if(gsi.hero!=='npc_dota_hero_invoker'||gsi.alive!==true||(!prepareOnly&&spell.needsScepter&&gsi.scepter===false)){
    clearTimeout(timer);awaitingSlot=null;
    cast(spell,phrase,{refuse:'Состояние героя изменилось после Invoke'});return pump();
  }
  const id = spell.base || spell.id;
  const slot = gsi.slots.indexOf(id);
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
  const own = gsi.abilities[id];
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
  log('Invoke не подтверждён:',gsi?`GSI ${Date.now()-gsi.at} мс; выделение ${gsi.selected??'неизвестно'}; Invoke cooldown ${gsi.abilities?.invoker_invoke?.cooldown??'неизвестно'}`:'нет GSI');
  cast(spell, phrase, { refuse: `${spell.name} не появилась в слоте` });
  lastCastReason='invoke-unconfirmed';
  pump();
}

function press(spell, phrase, action, how, profile) {
  log(`"${phrase}" -> ${spell.name} (${how})${queue.length ? `, дальше в очереди: ${queue.length}` : ''}`);
  if (!dispatchCast(spell, action, profile)) return cast(spell, phrase, { refuse: 'Поток ввода недоступен' });
  if (gsi) {
    const pr = prediction() || { slots: [...gsi.slots], used: new Set(), invoked: false };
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
  broadcast({ ...last, event: 'cast', spell, aim: overlayAim() });
}
function overlayAim() {
  const bounds=overlayWindow&&!overlayWindow.isDestroyed()?overlayWindow.getBounds():screen.getPrimaryDisplay().bounds;
  const pt = screen.getCursorScreenPoint();
  return { x: (pt.x - bounds.x) / bounds.width, y: (pt.y - bounds.y) / bounds.height };
}

// ---------- HTTP + SSE для оверлея ----------
let last = null;
const clients = new Set();
function broadcast(msg) {
  const data = `data: ${JSON.stringify({...msg,heroProfile:currentHeroProfile(),screamOverlay:config.screamOverlay!==false})}\n\n`;
  for (const res of clients) res.write(data);
}

function sendFile(res, file, type) {
  fs.stat(file, (err, st) => {
    if (err) {
      const status = err.code==='ENOENT'?404:500;
      logProblem('http','file-stat',err,{file:path.basename(file),httpStatus:status});
      res.writeHead(status);
      return res.end();
    }
    if(file===RU_PATH){
      const attempt=voiceAttempt;
      res.once('finish',()=>log('Vosk HTTP:',JSON.stringify({attempt,status:200,bytes:st.size})));
      res.once('close',()=>{if(!res.writableFinished)logProblem('vosk','archive-response', {code:'RESPONSE_CLOSED',message:'Ответ закрыт до отправки архива'},{attempt,bytes:st.size});});
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size });
    const stream=fs.createReadStream(file);stream.on('error',e=>{logProblem('http','file-stream',e,{file:path.basename(file)});res.destroy(e);});res.on('close',()=>stream.destroy());stream.pipe(res);
  });
}

// ---------- Настройки клавиш (окно settings.html пишет в config.json) ----------
const KEY_NAMES = ['quas', 'wex', 'exort', 'invoke', 'slot1', 'slot2'];
const okKey = (k) => typeof k === 'string' && vkOf(k) > 0;

function settingsData() {
  const hp = currentHeroProfile();
  return {
    keys: {...config.keys,...userConfig.keys},
    hotkeys:effectiveHotkeys(userConfig.hotkeys),
    inputHoldMs:diagnosticInput?40:holdDuration(userConfig.inputHoldMs),debugSteps:diagnosticInput||userConfig.debugSteps===true,diagnosticInput,
    voiceChatKey: userConfig.voiceChatKey??config.voiceChatKey,
    castMode: userConfig.castMode??config.castMode,
    listen: userConfig.listen??config.listen,
    blockKeys: userConfig.blockKeys??config.blockKeys??[],
    microphone: userConfig.microphone??config.microphone??'',
    phraseCatalog: allPhrases,
    customSpellPhrases: userConfig.customSpellPhrases||{},
    disabledPhrases: exclusions(userConfig.disabledPhrases||config.disabledPhrases, mergeCatalog(allPhrases,userConfig.customSpellPhrases)),
    itemPhrases: userConfig.itemPhrases||{},namedItemPhrases:userConfig.namedItemPhrases||{},
    dictionaryReady: !!modelWords,
    itemSlots: ITEM_SLOTS.map(({id,name,key})=>({id,name,key})),
    firstRun: !userConfig.keys,
    experimentalModel: config.experimentalModel || '',
    experimentalFrames: config.experimentalModel === 'frames3',
    experimentalModels: Object.entries(EXPERIMENTS).map(([id, e]) => ({ id, label: e.label })),
    useV3: config.useV3 === true,
    useV3Preview: config.useV3 === true,
    v3Imported: fs.existsSync(path.join(DATA_DIR, v3Manifest.filename)) || fs.existsSync(path.join(MODEL_DIR, v3Manifest.filename)),
    v3PreviewImported: fs.existsSync(path.join(DATA_DIR, v3Manifest.filename)) || fs.existsSync(path.join(MODEL_DIR, v3Manifest.filename)),
    testOnly: userConfig.testOnly === true,
    heroProfileMode: config.heroProfileMode,
    manualHero: config.manualHero,
    heroProfiles: heroProfiles.heroList(),
    heroProfile: hp,
    heroAbilities: heroProfiles.profileAbilities(hp.hero, hp.form, {...heroProfileOptions(),words:modelWords}),
    disabledHeroPhrases: config.disabledHeroPhrases || {},
    customHeroPhrases: config.customHeroPhrases || {},
    screamEnabled: config.screamEnabled === true,
    screamThresholds: config.screamThresholds || {},
    screamOverlay: config.screamOverlay !== false,
    screamStartDb: config.screamStartDb,
    screamHoldMs: config.screamHoldMs,
    abilityHoldMs: config.abilityHoldMs,
    selectHeroBeforeCast: config.selectHeroBeforeCast === true,
    screamDefaults: heroProfiles.DEFAULT_SCREAM_THRESHOLDS,
    autorun: autorun.getAutorunStatus(),
    slotCastModes: userConfig.slotCastModes || {},
    abilityCastModes: config.abilityCastModes || {},
    autoSyncBindings:userConfig.autoSyncBindings!==false,syncQuickcast:userConfig.syncQuickcast!==false,bindingNotifications:userConfig.bindingNotifications!==false,bindingGeneration,
    itemCastModes: userConfig.itemCastModes || {},
  };
}

// Берём из присланного только известные поля с допустимыми значениями и дописываем их
// в config.json, не трогая остальное (свои фразы, паузы и т.д.)
function saveSettings(body) {
  if(bindingInFlight||bindingPending)throw Error('Подожди завершения синхронизации клавиш.');
  if(body.bindingGeneration!==undefined&&body.bindingGeneration!==bindingGeneration)throw Error('Клавиши изменились. Считай их заново перед сохранением.');
  const out = { ...userConfig };
  if(body.hotkeys!==undefined)out.hotkeys=validateHotkeys(body.hotkeys);
  if(!diagnosticInput&&body.inputHoldMs!==undefined)out.inputHoldMs=holdDuration(body.inputHoldMs);
  if(!diagnosticInput&&typeof body.debugSteps==='boolean')out.debugSteps=body.debugSteps;
  for(const k of ['autoSyncBindings','syncQuickcast','bindingNotifications'])if(typeof body[k]==='boolean')out[k]=body[k];
  const keys = {};
  for (const n of KEY_NAMES) if (okKey(body.keys?.[n])) keys[n] = body.keys[n].toUpperCase();
  for (const n of [...ITEM_KEYS,'selectHero']) if (body.keys?.[n]===''||okKey(body.keys?.[n])) keys[n]=body.keys[n].toUpperCase();
  out.keys = { ...config.keys, ...userConfig.keys, ...keys };
  if (okKey(body.voiceChatKey)) out.voiceChatKey = body.voiceChatKey.toUpperCase();
  validateKeys(out.keys,out.voiceChatKey||config.voiceChatKey);
  if (['click', 'quickcast'].includes(body.castMode)) out.castMode = body.castMode;
  if (['hold', 'always'].includes(body.listen)) out.listen = body.listen;
  if (typeof body.microphone === 'string') out.microphone = body.microphone.slice(0, 200);
  if (Array.isArray(body.blockKeys)) out.blockKeys = body.blockKeys.filter((n) => KEY_NAMES.includes(n));
  if (body.disabledPhrases !== undefined) out.disabledPhrases = body.disabledPhrases;
  if (body.customHeroPhrases !== undefined) out.customHeroPhrases = body.customHeroPhrases;
  if (body.disabledHeroPhrases !== undefined) out.disabledHeroPhrases = body.disabledHeroPhrases;
  if (typeof body.screamEnabled === 'boolean') out.screamEnabled = body.screamEnabled;
  delete out.theme;
  if (typeof body.screamOverlay === 'boolean') out.screamOverlay = body.screamOverlay;
  if (typeof body.selectHeroBeforeCast === 'boolean') out.selectHeroBeforeCast = body.selectHeroBeforeCast;
  if (body.screamThresholds !== undefined) out.screamThresholds = heroProfiles.normalizeScreamThresholds(body.screamThresholds);
  if (body.screamStartDb !== undefined) out.screamStartDb = heroProfiles.normalizeScreamStartDb(body.screamStartDb, out.screamThresholds ?? config.screamThresholds);
  if (body.abilityHoldMs !== undefined) out.abilityHoldMs=heroProfiles.normalizeAbilityHolds(body.abilityHoldMs);
  if (body.screamHoldMs !== undefined) out.screamHoldMs = heroProfiles.normalizeScreamHoldMs(body.screamHoldMs);
  if (body.customSpellPhrases !== undefined) out.customSpellPhrases = body.customSpellPhrases;
  if(typeof body.useV3==='boolean')out.useV3=body.useV3;
  else if(typeof body.useV3Preview==='boolean')out.useV3=body.useV3Preview;
  if (typeof body.experimentalModel === 'string' && (body.experimentalModel === '' || Object.hasOwn(EXPERIMENTS, body.experimentalModel))) out.experimentalModel = body.experimentalModel;
  else if (typeof body.experimentalFrames === 'boolean') out.experimentalModel = body.experimentalFrames ? 'frames3' : '';
  if (typeof body.testOnly === 'boolean') out.testOnly = body.testOnly;
  if(['auto','manual'].includes(body.heroProfileMode))out.heroProfileMode=body.heroProfileMode;
  if(typeof body.manualHero==='string'&&(body.manualHero===''||Object.hasOwn(require('./hero-profiles.json'),body.manualHero)))out.manualHero=body.manualHero;
  if (body.slotCastModes && typeof body.slotCastModes === 'object') out.slotCastModes = Object.fromEntries(Object.entries(body.slotCastModes).filter(([k,v])=>['slot1','slot2',...ITEM_KEYS].includes(k)&&['click','quickcast'].includes(v)));
  // Validate spell and item preferences together before writing anything.
  if(body.itemPhrases!==undefined)out.itemPhrases=body.itemPhrases;
  if(body.namedItemPhrases!==undefined)out.namedItemPhrases=body.namedItemPhrases;
  const commands=resolveCommands(allPhrases,EXTRA_PHRASES,out,modelWords,modelInfo.active);
  out.customSpellPhrases=commands.customSpellPhrases;
  out.itemPhrases=commands.itemPhrases;out.namedItemPhrases=commands.namedItemPhrases;
  out.disabledPhrases=commands.disabledPhrases;
  const customHero=heroProfiles.validateCustomHeroPhrases(out.customHeroPhrases,modelWords,{disabledHeroPhrases:out.disabledHeroPhrases,strict:true});
  out.customHeroPhrases=customHero.phrases;
  out.disabledHeroPhrases=heroProfiles.normalizeDisabledPhrases(out.disabledHeroPhrases,out.customHeroPhrases);
  if(body.itemCastModes!==undefined)out.itemCastModes=validateItemCastModes(body.itemCastModes);
  saveJsonAtomic(CONFIG_FILE, out);
  const syncOptionsChanged=out.autoSyncBindings!==userConfig.autoSyncBindings||out.syncQuickcast!==userConfig.syncQuickcast;
  userConfig = out;
  config.customHeroPhrases = out.customHeroPhrases || {};
  config.disabledHeroPhrases = out.disabledHeroPhrases || {};
  config.screamEnabled = out.screamEnabled === true;
  config.screamThresholds = out.screamThresholds || {};
  config.screamOverlay = out.screamOverlay !== false;
  config.screamStartDb = heroProfiles.normalizeScreamStartDb(out.screamStartDb, out.screamThresholds || {});
  config.screamHoldMs = heroProfiles.normalizeScreamHoldMs(out.screamHoldMs);
  config.abilityHoldMs=heroProfiles.normalizeAbilityHolds(out.abilityHoldMs);
  config.selectHeroBeforeCast = out.selectHeroBeforeCast === true;
  configInvalid=false;
  config.heroProfileMode=out.heroProfileMode==='manual'?'manual':'auto';
  config.manualHero=out.manualHero||'';
  config.useV3=out.useV3!==false;
  config.experimentalModel=out.experimentalModel||'';
  if(typeof body.autorun==='boolean'&&!process.defaultApp&&!process.env.VI_LIFECYCLE_DIR){
    try{
      const result=autorun.setAutorun(body.autorun,autorun.launcherPathFor(process.execPath),{log});
      log('Автозапуск: '+(result.enabled?'включён':'выключен')+(result.removed.length?'; удалено старых записей: '+result.removed.length:''));
    }catch(e){logProblem('autorun','save',e);throw Error('Не удалось изменить автозапуск: '+e.message);}
  }
  if(out.autoSyncBindings===false){bindingPending=null;clearTimeout(bindingRetry);}
  else if(syncOptionsChanged){lastBindingSignature=null;bindingWatcher?.refresh();}
  refreshHeroProfile();
  log('Настройки сохранены в config.json');
}

let restartingDota=false;
let repairingGsi=false, repairFailed=false, hookFailed=false, hookError='', lastCastStatus=null, lastCastReason=null;
let bindingWatcher=null, watchedBindingFile=null, lastBindingSignature=null, bindingsChanged=false, checkingBindings=false;
let bindingPending=null,bindingInFlight=null,bindingRetry=null,bindingAckTimer=null,bindingGeneration=0,bindingNotice='',latestBindings=null;
const bindingBuffer=new SharedArrayBuffer(BUFFER_SIZE);
const heroCastBuffer=new SharedArrayBuffer(BUFFER_SIZE);
async function offerRestartIfRequested(){
  if(!offerDotaRestart||shutdown||!serverReady||process.env.VI_LIFECYCLE_DIR)return;
  offerDotaRestart=false;
  const result=await repairGsi(false,true);
  if(!result.ok&&result.error!=='Отменено'){openSettings();await dialog.showMessageBox({type:'warning',message:result.error,title:'Voice Invoker — запуск Dota'});}
}
async function repairGsi(pick=false,restart=false){
  if(restart&&process.env.VI_LIFECYCLE_DIR)return {ok:false,error:'Перезапуск Dota отключён в тестах'};
  if(shutdown)return {ok:false,error:'Приложение завершает работу'};
  if(repairingGsi)return {ok:false,error:'Восстановление уже выполняется'};
  repairingGsi=true;
  const run=async folder=>setupDota(__dirname,{folder,restart,settings:config,dataDir:DATA_DIR});
  try {
    const confirm=await dialog.showMessageBox({type:'question',buttons:[restart?'Перезапустить Dota':'Восстановить','Отмена'],defaultId:1,cancelId:1,title:'Voice Invoker',message:restart?'Восстановить GSI и перезапустить Dota 2?':'Проверить и восстановить только файл GSI Voice Invoker?',detail:restart?'Если игра запущена, она будет закрыта обычным способом, затем запущена через Steam с -gamestateintegration -windowed -noborder. Текущий матч может прерваться. Voice Invoker останется открытым. При конфликте параметров Steam потребуется предварительно закрыть Steam обычным способом; прочие настройки сохраняются, создаётся резервная копия. Если Dota не закроется, принудительного завершения не будет.':'Steam и Dota не будут закрыты, личные бинды и параметры Steam не изменяются.'});
    if(confirm.response!==0)return {ok:false,error:'Отменено'};
    if(shutdown)return {ok:false,error:'Приложение завершает работу'};
    if(restart){
      if(activeCast)return {ok:false,error:'Дождись завершения текущего каста и повтори перезапуск'};
      restartingDota=true;discardWaiting();gsi=null;predicted=null;gsiRejectedAt=null;lastClickAt=null;lastSelectAt=null;busyUntil=0;lastQueued={id:null,at:0};updateHookReadiness();
    }
    const choose=async()=>{
      const choice=await dialog.showOpenDialog({title:'Выбери папку установки Dota 2 (с папкой game)',properties:['openDirectory']});
      if(choice.canceled||!choice.filePaths[0])return null;
      let folder=choice.filePaths[0];
      for(let i=0;i<5;i++){
        if(fs.existsSync(path.join(folder,'game','bin','win64','dota2.exe')))return folder;
        const parent=path.dirname(folder);if(parent===folder)break;folder=parent;
      }
      throw Error('INVALID_DOTA_FOLDER');
    };
    if(pick){const folder=await choose();if(!folder)return {ok:false,error:'Папка не выбрана'};await run(folder);}
    else try{await run();}catch(e){
      if(!e.message.includes('DOTA_NOT_FOUND'))throw e;
      logProblem('gsi','auto-discovery',e);
      const folder=await choose();if(!folder)return {ok:false,error:'Папка не выбрана'};await run(folder);
    }
    repairFailed=false;setupFailedAtStartup=false;
    if(restart){void processStatus(true,logPollProblem);log('GSI проверен, запуск Dota через Steam запрошен.');}
    return {ok:true,message:restart?'GSI проверен. Запуск Dota через Steam запрошен; дождись игры и проверь поступление новых пакетов GSI.':'GSI проверен. Если игра была открыта, нажми «Восстановить GSI и перезапустить Dota».'};
  }catch(e){repairFailed=true;logProblem('gsi','repair',e,{restart,pick});return {ok:false,error:e.message.includes('STEAM_OPTIONS_EXIT_REQUIRED')?'Конфликт параметров запуска. Полностью выйди из Steam через меню Steam → Выход (после закрытия игр), затем повтори запуск Dota из Voice Invoker. Параметры будут исправлены с резервной копией.':e.message.startsWith('STEAM_')?'Не удалось безопасно исправить параметры Steam ('+e.message+'). Проверь свойства Dota вручную; другие настройки не изменены.':e.message.includes('RESTART_CLOSE_TIMEOUT')||e.message.includes('RESTART_CLOSE_REFUSED')||e.message.includes('RESTART_GAME_STILL_RUNNING')?'Dota не закрылась. Закрой её вручную и повтори; принудительного завершения нет.':e.message.includes('RESTART_PROCESS_ACCESS_DENIED')?'Windows не предоставила доступ к процессу Dota. Закрой игру вручную; проверь, что Dota и Voice Invoker запущены с одинаковыми правами.':e.message.includes('RESTART_WRONG_PROCESS')||e.message.includes('RESTART_AMBIGUOUS_PROCESS')?'Не удалось однозначно определить процесс Dota. Закрой игру вручную и проверь её папку.':e.message.includes('RESTART_STEAM_MISSING')?'Steam не найден; игра не закрыта.':e.message.includes('INVALID_DOTA_FOLDER')?'В выбранной папке не найдена Dota 2.':e.message.includes('GSI_RECORD_INVALID')?'Повреждена запись установки GSI. Сохрани .dota-install.json для поддержки; исходные файлы не удалены.':e.message.includes('changed externally')?'GSI изменён вне приложения. Исходный файл сохранён; проверь журнал.':['EACCES','EPERM'].includes(e.code)?'Windows отказала в записи файла GSI. Проверь права папки игры; не отключай защиту Windows.':'Не удалось восстановить GSI. Код: '+(e.code||e.message.split('\n')[0]).slice(0,200)+'. Открой журнал.'};}
  finally{repairingGsi=false;restartingDota=false;updateHookReadiness();}
}
function bindingAlert(message){
  bindingNotice=message;bindingsChanged=true;updateTray();log(message);
  if(userConfig.bindingNotifications!==false&&tray&&!tray.isDestroyed())try{tray.displayBalloon({title:'Voice Invoker — клавиши Dota',content:message});}catch{}
}
function maybeApplyBindings(){
  clearTimeout(bindingRetry);bindingRetry=null;
  if(shutdown||!bindingPending||bindingInFlight)return;
  if(userConfig.autoSyncBindings===false){bindingPending=null;return;}
  if(activeCast||awaitingSlot||queue.length||!hookThreadId){bindingRetry=setTimeout(maybeApplyBindings,100);return;}
  const patch=bindingPending;bindingPending=null;
  const id=bindingGeneration+1;
  try{
    writeBindingUpdate(bindingBuffer,patch);
    bindingInFlight={id,patch};
    if(last)broadcast({...last,event:'bindings-reset'});
    if(!toHook(WM_APP_BINDINGS,id))throw Error('Поток ввода недоступен');
    bindingAckTimer=setTimeout(()=>fatalError('Синхронизация клавиш',Error('Хук не подтвердил новые клавиши')),4000);
  }catch(e){bindingInFlight=null;logProblem('bindings','synchronize',e);bindingAlert('Синхронизация не выполнена: '+e.message);}
}
function applyBindingResult(m){
  if(!bindingInFlight||m.id!==bindingInFlight.id)return;
  clearTimeout(bindingAckTimer);
  const {patch}=bindingInFlight;bindingInFlight=null;
  if(!m.ok){logProblem('bindings','apply-native',m.error||m.reason,{bindingGeneration:m.id});bindingAlert('Синхронизация не выполнена: '+m.reason);maybeApplyBindings();return;}
  Object.assign(config,patch);bindingGeneration=m.id;
  try{
    const out={...userConfig,...patch};saveJsonAtomic(CONFIG_FILE,out);userConfig=out;
    bindingsChanged=false;bindingNotice='Клавиши Dota синхронизированы без перезапуска.';log(bindingNotice);
    if(userConfig.bindingNotifications!==false&&tray&&!tray.isDestroyed())try{tray.displayBalloon({title:'Voice Invoker — клавиши Dota',content:bindingNotice});}catch{}
  }catch(e){logProblem('bindings','persist',e);bindingAlert('Клавиши применены, но не сохранены: '+e.message);}
  updateTray();maybeApplyBindings();
}
function onBindingRead(bindings){
  if(shutdown)return;
  latestBindings=bindings;
  const signature=bindingSignature(bindings);
  if(!signature||signature===lastBindingSignature)return;
  const first=lastBindingSignature===null;lastBindingSignature=signature;
  if(userConfig.autoSyncBindings===false){if(!first)bindingAlert('Бинды изменились. Автосинхронизация выключена.');return;}
  try{
    if(configInvalid)throw Error('Сначала восстанови повреждённые настройки.');
    const differs=(a,b)=>Object.keys({...a,...b}).some(k=>a?.[k]!==b?.[k]);
    if((userConfig.keys&&differs({...config.keys,...userConfig.keys},config.keys))||(userConfig.voiceChatKey&&userConfig.voiceChatKey!==config.voiceChatKey)||(userConfig.slotCastModes&&differs(userConfig.slotCastModes,config.slotCastModes||{})))throw Error('Есть сохранённые настройки, ожидающие перезапуска.');
    const patch=bindingUpdate(bindings,config,userConfig.syncQuickcast!==false);
    if(!bindingInFlight&&!differs(patch.keys,config.keys)&&patch.voiceChatKey===config.voiceChatKey&&!differs(patch.slotCastModes,config.slotCastModes||{})&&!differs(patch.syncedItemCastModes??config.syncedItemCastModes,config.syncedItemCastModes||{})&&!differs(patch.abilityCastModes??config.abilityCastModes,config.abilityCastModes||{})){bindingPending=null;bindingsChanged=false;return;}
    bindingPending=patch;queue.length=0;bindingsChanged=true;bindingNotice='Ожидается завершение текущего каста.';maybeApplyBindings();
  }catch(e){bindingPending=null;logProblem('bindings','validate-change',e);bindingAlert('Бинды не изменены: '+e.message);}
}
async function watchBindings(force=false){
  if(shutdown||checkingBindings)return;
  checkingBindings=true;
  try{
    const proc=await processStatus(force,logPollProblem);
    if(shutdown)return;
    // Lifecycle CI uses a private fixture, never a Steam account.
    const file=(process.env.VI_LIFECYCLE_DIR&&process.env.VI_BINDINGS_FILE)||proc.bindingFile||null;
    if(file===watchedBindingFile&&bindingWatcher&&!bindingWatcher.closed){if(force)bindingWatcher.refresh();return;}
    bindingWatcher?.close();bindingWatcher=null;watchedBindingFile=file;lastBindingSignature=null;latestBindings=null;bindingPending=null;
    if(!file)return;
    bindingWatcher=watchBindingFile(file,onBindingRead,e=>{logPollProblem('bindings','watch-read',e);latestBindings=null;lastBindingSignature=null;bindingPending=null;bindingAlert('Не удалось прочитать бинды Dota: '+e.message+'. При включённой синхронизации неизвестный режим использует только клавишу');});
  }catch(e){logProblem('bindings','watch',e);bindingAlert('Наблюдение за биндами недоступно: '+e.message);}
  finally{checkingBindings=false;}
}
async function diagnostics(force=false) {
  let installed = false, cfgMatches = false, itemsConfigured = false, dotaFound = false, gsiPath = '', tracked=false;
  const proc = await processStatus(force,logPollProblem);
  try {
    const record = JSON.parse(fs.readFileSync(path.join(__dirname,'.dota-install.json'),'utf8').replace(/^\uFEFF/,''));
    if(typeof record.target==='string'&&path.basename(record.target)==='gamestate_integration_voice_invoke.cfg'){
      const game=path.resolve(path.dirname(record.target),'..','..','..');
      if(fs.existsSync(path.join(game,'bin','win64','dota2.exe'))){gsiPath=record.target;dotaFound=true;tracked=true;}
    }
  } catch (e) {if(e.code!=='ENOENT')logPollProblem('gsi','read-install-record',e);}
  if(proc.dotaPath){dotaFound=true;gsiPath=path.join(proc.dotaPath,'game','dota','cfg','gamestate_integration','gamestate_integration_voice_invoke.cfg');}
  try {
    installed=!!gsiPath&&fs.existsSync(gsiPath);
    if(installed){const raw=fs.readFileSync(gsiPath,'utf8');cfgMatches=raw.includes('http://127.0.0.1:'+config.port+'/gsi')&&raw.includes('"'+config.authToken+'"');itemsConfigured=/"items"\s*"1"/.test(raw);}
  }catch(e){logPollProblem('gsi','read-config',e);}
  const binds=watchedBindingFile?latestBindings:proc.bindings;
  const required=['quas','wex','exort','invoke','slot1','slot2'];
  const bindingMatches=binds ? required.every(k=>!!binds.keys[k]) && Object.entries(binds.keys).every(([key,value])=>(key==='voice'?config.voiceChatKey:config.keys[key])===value) && Object.entries(binds.slotCastModes).every(([key,value])=>(config.slotCastModes?.[key]||(ITEM_KEYS.includes(key)?'quickcast':config.castMode))===value) && Object.entries(binds.abilityCastModes||{}).every(([key,value])=>(config.abilityCastModes?.[key]||config.castMode)===value) : null;
  const effectiveSettings={hotkeys:effectiveHotkeys(config.hotkeys),castMode:config.castMode,effectiveSpellSlotModes:{slot1:effectiveSlotMode(config,'slot1'),slot2:effectiveSlotMode(config,'slot2')},listen:config.listen,keys:Object.fromEntries([...KEY_NAMES,...ITEM_KEYS,'selectHero'].filter(k=>okKey(config.keys[k])).map(k=>[k,config.keys[k]])),voiceChatKey:okKey(config.voiceChatKey)?config.voiceChatKey:null,slotCastModes:Object.fromEntries(Object.entries(config.slotCastModes||{}).filter(([k,v])=>['slot1','slot2',...ITEM_KEYS].includes(k)&&['click','quickcast'].includes(v))),selectHeroBeforeCast:config.selectHeroBeforeCast===true,screamStartDb:config.screamStartDb,screamHoldMs:config.screamHoldMs,microphone:config.microphone?'selected':'default',itemCastModes:Object.fromEntries(Object.entries(config.itemCastModes||{}).filter(([k,v])=>/^item_[a-z0-9_]{1,100}$/.test(k)&&['click','quickcast'].includes(v)))};
  const gameName=value=>typeof value==='string'&&/^[a-z0-9_]{1,100}$/i.test(value)?value:null;
  const abilities=gsi?Object.fromEntries(Object.values(gsi.abilities).filter(a=>gameName(a.name)).map(a=>[a.name,{level:Number.isFinite(a.level)?a.level:null,cooldown:Number.isFinite(a.cooldown)?a.cooldown:null,canCast:a.can_cast===true}])):null;
  const hp=currentHeroProfile();
  return {version:require('./package.json').releaseVersion,electron:process.versions.electron,os:require('node:os').release(),dotaFound,running:proc.running,steamRunning:proc.steamRunning,windowedLaunch:proc.windowedLaunch,launchOptionsConflict:proc.launchOptionsConflict??null,savedWindowedLaunch:proc.savedWindowedLaunch??null,launchOptionsIssue:proc.launchOptionsIssue??null,launchFlag:proc.launchFlag,savedLaunchFlag:proc.savedLaunchFlag,bindingMatches,bindingGeneration,bindingNotice,bindingsChanged,bindingWatching:!!bindingWatcher&&!bindingWatcher.closed,bindingsIssue:binds?null:proc.bindingsIssue,bindingWarningsCount:binds?.warnings.length||0,gsiRejected:gsiRejectedAt!==null&&Date.now()-gsiRejectedAt<15000,local:{gsiPath,tracked,dataDir:DATA_DIR,steamFound:!!proc.steamPath,voiceMessage:voiceInfo.message,hookError,keys:config.keys,voiceChatKey:config.voiceChatKey,slotCastModes:config.slotCastModes||{},importedCastModes:binds?.slotCastModes||{},bindingWarnings:binds?.warnings||[]},itemsConfigured,gsiInstalled:installed,gsiConfigMatches:cfgMatches,gsiAgeMs:gsi?Date.now()-gsi.at:null,hero:gameName(gsi?.hero),heroProfile:hp,heroAbilities:heroProfiles.profileAbilities(hp.hero,hp.form,{...heroProfileOptions(),words:modelWords}),disabledHeroPhrases:config.disabledHeroPhrases||{},customHeroPhrases:config.customHeroPhrases||{},alive:gsi?.alive??null,selected:gsi?.selected??null,slots:gsi?.slots.map(gameName)||null,abilities,items:gsi?.items?.map(x=>gameName(x?.name))||null,modelVerified:modelInfo.active,modelVersion:activeModelVersion,modelAvailable:fs.existsSync(RU_PATH),modelDictionaryReady:!!modelWords,configInvalid,configBackup,experimentalActive:!!experimental,experimentalModel:config.experimentalModel||'',voiceReady:voiceInfo.ready,voicePhase,voiceFailed:voiceError,safeGraphics:fs.existsSync(safeGraphicsFile)||diagnosticInput,diagnosticInput,inputRights:proc.running===false?{appElevated:inputRights.appElevated,dotaElevated:null}:inputRights,hookReady:!!hookThreadId,hookFailed,enabled:!!last?.state.enabled,profile:last?.state.timingProfile||config.timingProfile,port:config.port,serverReady,testOnly,lastTest,activePhrases:Object.keys(phraseToSpell).length,repairFailed,restartingDota,setupFailedAtStartup,lastCastStatus,lastCastReason,chatOpen:!!last?.state.chat,lastListenIssue,listening:!!last?.state.listening,inputReady:!!last?.state.voiceReady,effectiveSettings};
}
function previewSpell() {
  const profile = heroProfiles.snapshot(gsi, Date.now(), modelWords, heroProfileOptions());
  if (!profile.hero || profile.hero === 'npc_dota_hero_invoker' || profile.mode === 'invoker') {
    return SPELLS.find(s => s.id === 'invoker_sun_strike');
  }
  const ability = heroProfiles.previewAbility(profile.hero, profile.form, gsi);
  return ability ? { id: ability.id, name: ability.name, base: ability.id } : SPELLS.find(s => s.id === 'invoker_sun_strike');
}
let settingsWin = null;
function openStartupDiagnostics(){
  if(diagnosticsAutoOpened||shutdown||!serverReady)return;
  diagnosticsAutoOpened=true;
  if(!settingsWin||settingsWin.isDestroyed()||!settingsWin.isVisible())openSettings(false);
}
function openSettings(focus=true) {
  void watchBindings(true);
  if (shutdown || !serverReady) return;
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    if(focus){settingsWin.show();return settingsWin.focus();}
    settingsWin.showInactive();return;
  }
  settingsWin = new BrowserWindow({
    width: Math.min(980,screen.getPrimaryDisplay().workAreaSize.width), height: Math.min(880,screen.getPrimaryDisplay().workAreaSize.height), minWidth: 480, title: 'Voice Invoker — настройки',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1c1917', symbolColor: '#fff3dc', height: 44 },
    backgroundColor: '#151310', autoHideMenuBar: true, show:focus, icon: path.join(__dirname,'icon.png'),
  });
  if(!focus)settingsWin.once('ready-to-show',()=>settingsWin?.showInactive());
  settingsWin.setMenu(null);
  settingsWin.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  settingsWin.webContents.on('will-navigate',e=>e.preventDefault());
  settingsWin.loadURL(`http://localhost:${config.port}/settings`).catch(e => logProblem('settings','load-window',e));
  settingsWin.on('closed', () => (settingsWin = null));
}

const server = http.createServer((req,res)=>{
  handleRequest(req,res).catch(e=>{
    logProblem('http','request',e,{method:req.method,route:req.url?.split('?')[0],httpStatus:e.statusCode||500});
    if(res.headersSent){res.end();return;}
    res.writeHead(e.statusCode||500,{'Content-Type':'application/json'});
    res.end(JSON.stringify({ok:false,error:e.statusCode?e.message:'Local request failed'}));
  });
});
async function handleRequest(req,res){
  if(!allowedHost(req.headers.host,config.port)||!allowedOrigin(req.headers.origin,config.port)){
    res.writeHead(403);return res.end();
  }
  const p = new URL(req.url, 'http://localhost').pathname;
  const done = () => {
    res.writeHead(204);
    res.end();
  };
  if(req.method==='POST'&&p!=='/gsi'&&!jsonContentType(req.headers['content-type'])){res.writeHead(415);return res.end();}
  if (req.method === 'POST' && p === '/gsi') {
    handleGsi(await readJson(req));
    return done();
  }
  if (p === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    if (last) res.write(`data: ${JSON.stringify({ ...last, event: null,heroProfile:currentHeroProfile(),screamOverlay:config.screamOverlay!==false })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/' || p === '/overlay.html') return sendFile(res, path.join(__dirname, 'overlay.html'), 'text/html; charset=utf-8');
  if (p === '/icon.png') return sendFile(res,path.join(__dirname,'icon.png'),'image/png');
  if (p === '/sounds/keys.wav') return sendFile(res, path.join(__dirname, 'keys.wav'), 'audio/wav');
  if (p === '/vosk.js') {
    const bundle=voskBrowserBundle();
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-cache'});
    return res.end(bundle);
  }
  if (p === '/voice-capture.js') return sendFile(res, path.join(__dirname, 'voice-capture.js'), 'text/javascript');
  if (p === '/scream-detector.js') return sendFile(res,path.join(__dirname,'scream-detector.js'),'text/javascript');
  if (p === '/phrase-parser.js') return sendFile(res, path.join(__dirname, 'phrase-parser.js'), 'text/javascript');
  if (p === '/settings') return sendFile(res, path.join(__dirname, 'settings.html'), 'text/html; charset=utf-8');
  if ((p === '/repair-gsi'||p === '/pick-dota'||p === '/restart-dota') && req.method === 'POST') {
    res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(await repairGsi(p==='/pick-dota',p==='/restart-dota')));
  }
  if(p==='/support-telegram'&&req.method==='POST'){await shell.openExternal('https://t.me/luwned');return done();}
  if(p==='/support-issues'&&req.method==='POST'){await shell.openExternal('https://github.com/LuwnFM/Voice-invoker/issues');return done();}
  if(p==='/export-logs'&&req.method==='POST'){
    const confirmation=await dialog.showMessageBox({type:'warning',buttons:['Сохранить архив','Отмена'],defaultId:1,cancelId:1,message:'Экспортировать журналы для поддержки?',detail:'Сырые журналы могут содержать личные пути, слова и названия устройств. Проверь их перед отправкой. Настройки и токены отдельными файлами не включаются. Ничего не отправляется автоматически.'});
    if(confirmation.response!==0){res.writeHead(409);return res.end();}
    const save=await dialog.showSaveDialog({defaultPath:'VoiceInvoker-support.zip',filters:[{name:'ZIP',extensions:['zip']}]});
    if(save.canceled||!save.filePath){res.writeHead(409);return res.end();}
    const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'vi-support-'));
    try{
      const names=['log.txt','log.previous.txt','log.previous2.txt','launcher.log','launcher.log.previous','launcher-startup.log','launcher-startup.log.previous','installer.log','installer.log.previous'];
      for(const name of names){const file=path.join(DATA_DIR,name);if(fs.existsSync(file)&&fs.lstatSync(file).isFile())fs.copyFileSync(file,path.join(temp,name));}
      fs.writeFileSync(path.join(temp,'report.txt'),supportReport(await diagnostics()),'utf8');
      const tar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
      execFileSync(tar,['-a','-cf',save.filePath,'-C',temp,'.'],{windowsHide:true,timeout:30000});
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
    return done();
  }
  if (p === '/open-logs' && req.method === 'POST') {
    const error=await shell.openPath(DATA_DIR);if(error){logProblem('support','open-log-folder',error);res.writeHead(500);return res.end();}return done();
  }
  if (p === '/import-bindings' && req.method === 'POST') {
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    try {return res.end(JSON.stringify({ok:true,...importBindings(),bindingGeneration}));} catch(e){logProblem('bindings','import',e);return res.end(JSON.stringify({ok:false,error:String(e.message).slice(0,180)}));}
  }
  // Visual-only overlay preview: never enters the voice parser, queue or native hook.
  if ((p === '/preview-ability' || p === '/preview-sun-strike') && req.method === 'POST') {
    if (!last || !hookThreadId || shutdown) {res.writeHead(409);return res.end();}
    const spell = previewSpell();
    if (!spell) {res.writeHead(409);return res.end();}
    broadcast({...last,event:'preview',spell,aim:{x:0.5,y:0.5}});
    return done();
  }
  if(p==='/copy-launch-flag'&&req.method==='POST'){clipboard.writeText('-gamestateintegration');return done();}
  if (p === '/copy-report' && req.method === 'POST') {
    clipboard.writeText(supportReport(await diagnostics()));return done();
  }
  if (p === '/diagnostics' && req.method === 'GET') {
    res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify(await diagnostics(new URL(req.url,'http://localhost').searchParams.get('refresh')==='1')));
  }
  if (p === '/dictionary' && req.method === 'GET') {
    const q=(new URL(req.url,'http://localhost').searchParams.get('q')||'').trim().toLowerCase().slice(0,100);
    const matches=[];if(modelWords&&q.length>=2)for(const word of modelWords){if(word.startsWith(q))matches.push(word);if(matches.length>=30)break;}
    const similar=modelWords&&q.length>=2?suggestWords(modelWords,q,8):[];
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({ready:!!modelWords,exact:!!modelWords?.has(q),matches,similar}));
  }
  if (p === '/dictionary/check' && req.method === 'POST') {
    const body=await readJson(req);
    let result;
    try{result=checkDictionary(modelWords,body.phrases);}catch(e){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:e.message}));}
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(result));
  }
  if((p==='/import-v3.1-model'||p==='/import-v3-model')&&req.method==='POST'){
    const selected=await dialog.showOpenDialog({title:'Выбрать проверенный архив Vosk V3.1',properties:['openFile'],filters:[{name:'Модель Vosk',extensions:['gz']}]});
    if(selected.canceled||!selected.filePaths[0]){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,canceled:true}));}
    try{importV3(selected.filePaths[0],DATA_DIR);log('V3.1 archive imported: SHA-256 OK');res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true}));}
    catch(e){logProblem('model','import-v3',e);res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:e.message}));}
  }
  if (p === '/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(settingsData()));
  }
  // Только application/json: чужая страница в браузере не сможет отправить такой запрос без CORS
  if (req.method === 'POST' && (p === '/config' || p === '/restart')) {
    if (p === '/restart') {
      done();
      log('Перезапуск с новыми настройками...');
      return requestShutdown(true);
    }
    const body = await readJson(req);
    try {
      saveSettings(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    } catch (e) {
      logProblem('settings','save',e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      const message = e.code==='INVALID_COMMAND_PHRASES' ? e.message.replace(/\n/g,'; ').slice(0,1200) : e.message;
      return res.end(JSON.stringify({ ok: false, error: message }));
    }
  }
  if (p === '/mic') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ microphone: config.microphone || '' }));
  }
  if (p === '/model-ru.tar.gz'||p===modelRoute) return sendFile(res, RU_PATH, 'application/gzip');
  if (p === '/hero-profile' && req.method === 'GET') {
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(currentHeroProfile()));
  }
  if(p==='/hero-preview' && req.method==='POST'){
    const body=await readJson(req);
    if(shutdown||restartingDota||!voiceReady||!last?.state.enabled||last.state.chat||body.revision!==heroProfileRevision)return done();
    const options=heroProfileOptions();
    const profile=heroProfiles.snapshot(gsi,Date.now(),modelWords,options);
    if(body.hero!==profile.hero)return done();
    const spell=Number.isFinite(body.scream)?heroProfiles.resolveScream(gsi,body.scream,Date.now(),options):typeof body.phrase==='string'&&body.phrase.length<=200?heroProfiles.resolve(gsi,body.phrase,Date.now(),modelWords,options):null;
    if(!spell)return done();
    if(spell.dispatch&&!testOnly){
      if(queue.length<32){queue.push({spell,phrase:body.phrase||spell.name,prepareOnly:false,at:Date.now(),hero:spell.kind!=='item',item:spell.kind==='item'});pump();}
    }else{
      log('Hero preview:',spell.id);
      broadcast({...last,event:'hero-preview',spell});
    }
    return done();
  }
  if (p === '/grammar') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(Object.keys(phraseToSpell)));
  }
  if (req.method === 'POST' && p === '/voice') {
    if (shutdown) return done();
    const { text, texts, revision } = await readJson(req);
    if (testOnly) {
      lastTest = {...lastTest,matched:(Array.isArray(texts)?texts:[text]).map(t=>String(t||'').slice(0,200)).slice(0,20), at:Date.now()};
      return done();
    }
    if(!voiceReady||bindingPending||bindingInFlight)return done();
    if(revision!==undefined&&revision!==heroProfileRevision)return done();
    const profile=heroProfiles.snapshot(gsi,Date.now(),modelWords,heroProfileOptions());
    if(profile.mode==='active'){
      for (const t of (Array.isArray(texts) ? texts : [text]).slice(0,32)) if(typeof t==='string'&&t.length<=200)castHeroByPhrase(t.trim().toLowerCase());
      return done();
    }
    if(gsi?.hero!=='npc_dota_hero_invoker')return done();
    for (const t of (Array.isArray(texts) ? texts : [text]).slice(0,32)) if(typeof t==='string'&&t.length<=200)castByPhrase(t.trim().toLowerCase());
    return done();
  }
  if (req.method === 'POST' && p === '/voice-test-result') {
    if(testOnly){const {transcript}=await readJson(req);lastTest={...lastTest,transcript:String(transcript||'').slice(0,400),at:Date.now()};}
    return done();
  }
  if (req.method === 'POST' && p === '/restart-voice') {
    const body=await readJson(req);
    if(!overlayWindow||overlayWindow.isDestroyed()){res.writeHead(503);return res.end();}
    const fullRestart=typeof body.diagnosticInput==='boolean'||typeof body.safeGraphics==='boolean';
    if(restartingVoice||(!fullRestart&&voiceLoading())){res.writeHead(409);return res.end();}
    restartingVoice=true;
    try{
    if(typeof body.diagnosticInput==='boolean'){if(body.diagnosticInput)fs.writeFileSync(diagnosticInputFile,'1');else fs.rmSync(diagnosticInputFile,{force:true});done();return requestShutdown(true);}
    if(typeof body.safeGraphics==='boolean'){if(body.safeGraphics)fs.writeFileSync(safeGraphicsFile,'1');else fs.rmSync(safeGraphicsFile,{force:true});done();return requestShutdown(true);}
    if(body.resetCache===true){const answer=await dialog.showMessageBox({type:'question',buttons:['Очистить кеш модели','Отмена'],defaultId:1,cancelId:1,message:'Очистить только локальный кеш Vosk и перезапустить распознавание?',detail:'Настройки, архив модели и журналы останутся.'});if(answer.response!==0){res.writeHead(409);return res.end();}}
    log('Голос: ручной перезапуск',JSON.stringify({previousAttempt:voiceAttempt,previousPhase:voicePhase,resetCache:body.resetCache===true}));
    voiceAttempt++; // Invalidate reports from the page being unloaded.
    voiceRetries=0;voiceRecovery?.close();markVoiceUnavailable('Перезапуск распознавания','starting');clearTimeout(voiceWatchdog);
    await overlayWindow.loadURL('about:blank');
    if(body.resetCache===true)await session.defaultSession.clearStorageData({origin:'http://localhost:'+config.port,storages:['indexdb']});
    voiceRecovery?.reset();loadVoiceOverlay(overlayWindow);return done();
    }catch(e){markVoiceUnavailable('Перезапуск распознавания: '+e.message);logProblem('voice','restart',e,{attempt:voiceAttempt,resetCache:body.resetCache===true});res.writeHead(500);return res.end();}finally{restartingVoice=false;}
  }
  if (req.method === 'POST' && p === '/voice-status') {
    const { ready, message, phase, attempt, stage, error } = await readJson(req);
    if(error&&typeof error==='object') logProblem('voice',error.stage||stage||'unknown',error,{attempt,phase:stage,stale:attempt!==voiceAttempt});
    if(attempt!==voiceAttempt)return done();
    voicePhase=['starting','grammar','model','microphone','audio','ready','error'].includes(phase)?phase:ready?'ready':'error';
    voiceError=voicePhase==='error';
    clearTimeout(voiceWatchdog);
    if(voicePhase!=='ready'&&!voiceError)voiceWatchdog=setTimeout(()=>{logProblem('voice',voicePhase,{code:'VOICE_WATCHDOG',message:'Истекло ожидание отчёта о готовности'},{attempt});markVoiceUnavailable('Тайм-аут этапа '+voicePhase);openStartupDiagnostics();voiceRecovery?.fail();},90000);
    if (message) log('Голос:', JSON.stringify({attempt,phase:voicePhase,message}));
    voiceReady = ready === true;
    if(!voiceReady){
      discardWaiting();
      if(last){last={state:{...last.state,voiceReady:false}};broadcast({...last,event:'voice'});}
    }
    voiceInfo = {ready:voiceReady,message:String(message||'')};
    if(voiceReady){voiceRetries=0;}
    else if(voiceError){openStartupDiagnostics();if(voiceRetries++<1)voiceRecovery?.fail();}
    lastHookReadiness=null;updateHookReadiness();
    return done();
  }
  res.writeHead(404);
  res.end();
}
setInterval(() => clients.forEach((res) => res.write(': ping\n\n')), 15000);
setInterval(()=>{if(serverReady&&!shutdown){updateHookReadiness();refreshHeroProfile();}},500);

// ---------- Хук клавиатуры ----------
function startWorker() {
  if (shutdown) return;
  let folder=storedFolder(__dirname);try{folder=folder||discoverDota(steamRoot(),null);}catch{}
  const expectedDota=folder?path.join(folder,'game','bin','win64','dota2.exe'):null;
  const worker = hookWorker = new Worker(path.join(__dirname, 'hook-worker.js'), { workerData: { config: testOnly ? {...config,blockKeys:[]} : config, bindingBuffer, heroCastBuffer, expectedDota } });
  worker.on('message', (m) => {
    if (m.type === 'quit-request') return requestShutdown(false);
    if (m.type === 'stopped') {
      if (!m.clean) log('Не удалось подтвердить освобождение всех хуков');
      return;
    }
    if (m.type === 'log') return log(m.text);
    if (m.type === 'input-error') return logProblem('input',m.stage,m);
    if(m.type==='input-rights'){
      inputRights={appElevated:m.appElevated,dotaElevated:m.dotaElevated};
      log('Права запуска: Voice Invoker='+m.appElevated+' Dota='+m.dotaElevated);
      if(m.appElevated===false&&m.dotaElevated===true){if(!rightsWarningShown){rightsWarningShown=true;log('Несовпадение прав: закрой Steam и Dota, запусти без администратора.');if(tray&&!tray.isDestroyed())try{tray.displayBalloon({title:'Voice Invoker — права запуска',content:'Dota запущена с повышенными правами. Закрой Steam и Dota, запусти обычным способом.'});}catch{}}}else rightsWarningShown=false;
      return;
    }
    if(m.type==='game-window'&&overlayWindow&&!overlayWindow.isDestroyed()){
      const r=m.rect,pt=screen.screenToDipPoint({x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}),display=screen.getDisplayNearestPoint(pt);
      const bounds=display.bounds,old=overlayWindow.getBounds();
      if(JSON.stringify(old)!==JSON.stringify(bounds))overlayWindow.setBounds(bounds);
      if(config.debugSteps)log('Overlay monitor:',display.id,JSON.stringify(bounds));
      return;
    }
    if (m.type === 'bindings-applied') return applyBindingResult(m);
    if (m.type === 'cast-complete') return handleCastComplete(m);
    if(m.type==='manual-selection-risk'){if(gsi?.hero==='npc_dota_hero_invoker'&&gsi.selected!==true)lastClickAt=Date.now();return;}
    if (m.type === 'step' && config.debugSteps) return log('Шаг:', m.edge, m.step, Math.round(m.elapsedMs) + ' мс');
    if (m.type === 'settings') return openSettings();
    if (m.type === 'ready') {
      hookThreadId = m.threadId;hookFailed=false;hookError='';
      log('Хук клавиатуры установлен');
      if (shutdown) return toHook(WM_APP_QUIT, 0);
      lastHookReadiness=null;return updateHookReadiness();
    }
    if (m.type === 'state') {
      if (shutdown) return;
      last = { state: m.state };
      updateTray();
      if (!m.state.enabled || !m.state.voiceReady) discardWaiting();
      broadcast({ ...last, event: m.event });
      if (m.event === 'listen'||m.event==='unlisten')log(m.event==='listen'?'Прослушивание: начато':'Прослушивание: завершено');
      if(m.event==='listen')lastListenIssue=null;
      if(['listen-rejected-focus','listen-rejected-disabled','listen-rejected-chat','listen-rejected-modifier'].includes(m.event)){lastListenIssue=m.event;log('Клавиша прослушивания проигнорирована:',({'listen-rejected-focus':'активное окно не совпало с Dota','listen-rejected-disabled':'голосовой каст выключен','listen-rejected-chat':'открыт чат','listen-rejected-modifier':'зажат Ctrl или Alt'}[m.event]));}
      if (m.event === 'profile') log('Режим задержек:', profileLabel(m.state.timingProfile));
      if (m.event === 'blocked') log('Клавиша заблокирована: способности только голосом');
      if (m.event === 'toggle'||m.event==='profile')lastListenIssue=null;
      if (m.event === 'toggle') log(m.state.enabled ? 'Голосовой каст ВКЛЮЧЁН' : 'Голосовой каст ВЫКЛЮЧЕН');
    }
  });
  worker.on('error', (e) => {hookFailed=true;hookError=String(e.message||e);logProblem('input','hook-worker',e);fatalError('Нативный хук завершился с ошибкой',e);});
  worker.on('exit', (code) => {
    hookWorker = null;
    hookThreadId = 0;
    if (shutdown) return finishShutdown();
    hookFailed=true;hookError='Код завершения: '+code;
    logProblem('input','hook-exit',{code,message:'Поток ввода неожиданно завершился'});
    discardWaiting();
    if(last){last={state:{...last.state,enabled:false,listening:false}};broadcast({...last,event:'toggle'});}
    if (activeCast) handleCastComplete({ id: activeCast.id, ok: false, reason: 'Поток ввода завершён', profile: activeCast.profile, elapsedMs: 0 });
    fatalError('Поток ввода неожиданно завершился',new Error('Код: '+code));
  });
}

// Shutdown is cooperative: wait for worker exit, not merely a message or timer.
function requestShutdown(restart = false, code = 0) {
  if (shutdown || exiting) return;
  shutdown = { restart, code, retry: null };
  discardWaiting();
  if (last) {
    last = { state: { ...last.state, enabled: false } };
    broadcast({ ...last, event: 'toggle' });
  }
  if (!hookWorker) return finishShutdown();
  const started = Date.now();
  const request = () => {
    if (!hookWorker) return;
    if (hookThreadId) toHook(WM_APP_QUIT, 0);
    if (Date.now() - started > 5000 && !shutdown.warned) {
      shutdown.warned = true;
      log('Ожидаю завершения потока ввода; принудительное завершение отключено.');
    }
  };
  request();
  shutdown.retry = setInterval(request, 250);
}
function finishShutdown() {
  if (!shutdown || hookWorker || exiting) return;
  exiting = true;
  clearInterval(shutdown.retry);
  bindingWatcher?.close();clearTimeout(bindingRetry);clearTimeout(bindingAckTimer);
  clearTimeout(startupDiagnosticTimer);clearTimeout(voiceWatchdog);voiceRecovery?.close();
  for (const client of clients) client.end();
  clients.clear();
  serverReady = false;
  if (tray && !tray.isDestroyed()) tray.destroy();
  // Wait for the listening socket to close before allowing another process.
  const exit = () => {
    try { experimental?.cleanup(); } catch(e) { logProblem('model','cleanup',e); }
    if (shutdown.restart && process.env.VI_SUPERVISED !== '1') {
      app.relaunch({ args: [...process.argv.slice(1).filter(a => a !== '--vi-reopen-settings'), '--vi-reopen-settings'] });
    }
    app.exit(shutdown.restart && process.env.VI_SUPERVISED === '1' ? 75 : shutdown.code);
  };
  server.close(exit);
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
}
app.on('before-quit', (event) => {
  if (!exiting) { event.preventDefault(); requestShutdown(false); }
});

function fatalError(title,error){
  if(fatalShown||shutdown)return;
  fatalShown=true;
  const message=String(error?.message||error||'Неизвестная ошибка');
  logProblem('app','fatal',error,{title});
  requestShutdown(false,1);
  dialog.showErrorBox('Voice Invoker — '+title,message+'\n\nЖурнал: '+LOG_FILE+'\nНастройки сохранены. Приложение завершает работу.');
}
function updateTray(){
  if(!tray||tray.isDestroyed()||shutdown)return;
  const enabled=!!last?.state.enabled;
  const key=String(enabled)+':'+bindingsChanged+':'+testOnly;
  if(trayStateKey===key)return;trayStateKey=key;
  tray.setToolTip('Voice Invoker — '+(testOnly?'тест без нажатий':enabled?'каст включён':'каст выключен'));
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Настройки / диагностика',click:()=>openSettings()},
    {label:testOnly?'Тестовое распознавание':'Голосовой каст',type:'checkbox',checked:enabled,click:()=>toHook(WM_APP_TOGGLE,0)},
    ...(bindingsChanged?[{label:'Клавиши Dota изменились — проверить',click:()=>openSettings()}]:[]),
    {label:'Перезапустить',click:()=>requestShutdown(true)},
    {label:'Скопировать отчёт',click:()=>{diagnostics().then(d=>clipboard.writeText(supportReport(d))).catch(e=>logProblem('support','copy-report',e));}},
    {label:'Открыть журнал',click:()=>shell.openPath(LOG_FILE).then(error=>{if(error)log(error);})},
    {label:'Папка журналов',click:()=>shell.openPath(DATA_DIR)},
    {type:'separator'},
    {label:'Выйти из Voice Invoker',click:()=>requestShutdown(false)}
  ]));
}
async function createTray() {
  try {
    let icon=nativeImage.createFromPath(path.join(__dirname,'icon.png'));
    if(icon.isEmpty())icon=await app.getFileIcon(process.execPath,{size:'small'});
    if(shutdown)return;
    tray=new Tray(icon);trayStateKey='';updateTray();
    tray.on('double-click',()=>openSettings());
  }catch(e){logProblem('electron','create-tray',e);openStartupDiagnostics();}
}

// ---------- Окно поверх игры (в нём же работает распознавание) ----------
function voiceLoading() {
  return ['starting','grammar','model','microphone','audio'].includes(voicePhase);
}

function loadVoiceOverlay(win) {
  if(shutdown||win.isDestroyed())return;
  const attempt=++voiceAttempt;
  markVoiceUnavailable('Загрузка голосового движка','starting');
  log('Голос: начало загрузки',JSON.stringify({attempt}));
  clearTimeout(voiceWatchdog);
  voiceWatchdog=setTimeout(()=>{
    logProblem('voice','starting',{code:'OVERLAY_TIMEOUT',message:'Оверлей не сообщил о готовности'},{attempt});
    markVoiceUnavailable('Оверлей не ответил');
    voiceRecovery?.fail();
  },90000);
  win.loadURL('http://localhost:'+config.port+'/overlay.html?voice=1&sound=1&attempt='+attempt+'&modelPath='+encodeURIComponent(modelRoute)).catch(e=>{
    if(shutdown||attempt!==voiceAttempt)return;
    clearTimeout(voiceWatchdog);
    logProblem('overlay','load',e,{attempt});
    markVoiceUnavailable('Ошибка загрузки оверлея');
    voiceRecovery?.fail();
  });
}

function createWindow() {
  // Разрешаем доступ к микрофону для нашей страницы
  const ownOrigin=url=>{try{return new URL(url).origin==='http://localhost:'+config.port;}catch{return false;}};
  session.defaultSession.setPermissionRequestHandler((wc,permission,cb,details)=>cb(permission==='media'&&ownOrigin(wc?.getURL())&&ownOrigin(details.requestingUrl||wc?.getURL())&&(!('mediaTypes' in details)||!details.mediaTypes||details.mediaTypes.every(t=>t==='audio'))));
  session.defaultSession.setPermissionCheckHandler((wc,permission,origin,details)=>permission==='media'&&ownOrigin(origin)&&(!details.mediaType||details.mediaType==='audio'));


  const { bounds } = screen.getPrimaryDisplay();
  const win = overlayWindow = new BrowserWindow({
    ...bounds, icon:path.join(__dirname,'icon.png'),
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Voice Invoke',
    webPreferences: { backgroundThrottling: false },
  });
  // Оверлей всегда поверх окна Dota и следует за основным дисплеем.
  const updateOverlayBounds = () => { if (!win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().bounds); };
  screen.on('display-metrics-changed', updateOverlayBounds);
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  const load=()=>loadVoiceOverlay(win);
  voiceRecovery=createRecovery(load,()=>{clearTimeout(voiceWatchdog);markVoiceUnavailable('Оверлей неоднократно завершился; перезапусти распознавание или безопасный режим');log('Оверлей: бюджет восстановления исчерпан');openStartupDiagnostics();
    if(rendererCrashSeen&&!safeGraphicsOffered&&!diagnosticInput&&!fs.existsSync(safeGraphicsFile)&&!process.env.VI_LIFECYCLE_DIR&&!shutdown){safeGraphicsOffered=true;void dialog.showMessageBox({type:'warning',title:'Voice Invoker — Electron',message:'Оверлей неоднократно завершился. Включить безопасную графику?',detail:'Программа перезапустится без аппаратного ускорения. Steam и Dota не будут закрыты; защитные настройки Windows не меняются.',buttons:['Включить и перезапустить','Позже'],defaultId:1,cancelId:1}).then(answer=>{if(answer.response===0&&!shutdown){fs.writeFileSync(safeGraphicsFile,'1');requestShutdown(true);}}).catch(e=>log('Безопасная графика:',e.message));}
  });
  win.webContents.on('render-process-gone', (_event,details) => {
    if(shutdown||win.isDestroyed()||voiceRecovery.isStopped())return;
    rendererCrashSeen=true;clearTimeout(voiceWatchdog);markVoiceUnavailable('Оверлей завершился');
    log('Electron renderer:',details.reason,'exitCode:',details.exitCode);
    logProblem('overlay','renderer-exit',{code:details.exitCode,message:details.reason},{attempt:voiceAttempt});
    voiceRecovery.fail();
  });
  win.webContents.on('unresponsive',()=>{if(!shutdown&&!voiceRecovery.isStopped()){markVoiceUnavailable('Оверлей не отвечает');logProblem('overlay','renderer-response',{code:'UNRESPONSIVE',message:'Electron renderer unresponsive'},{attempt:voiceAttempt});voiceRecovery.fail();}});
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  // Модель сообщает о словах, которых нет в её словаре, — показываем это в консоли
  const unknown = new Set();
  win.webContents.on('console-message', (...args) => {
    const details=/** @type {number|{message?:string,level?:string,sourceId?:string,lineNumber?:number}} */(args[1]);
    const text=typeof args[2]==='string'?args[2]:(typeof details==='object'?details?.message:'')||'';
    if(config.debugSteps&&text.startsWith('VI_TOAST '))log('Overlay:',text);
    const level=typeof details==='object'?details?.level:details===3?'error':details===2?'warning':'';
    if(level==='error'||(level==='warning'&&text.startsWith('Voice:'))) {
      log('Оверлей JS:',JSON.stringify({attempt:voiceAttempt,level,message:text,
        filename:typeof details==='object'?details.sourceId:args[4],line:typeof details==='object'?details.lineNumber:args[3]}));
    }
    const m = /Ignoring word missing in vocabulary: '(.+?)'/.exec(text);
    if (m && !unknown.has(m[1])) {
      unknown.add(m[1]);
      log(`Слова «${m[1]}» нет в словаре модели — фраза с ним не сработает. Замени на похожее по звучанию.`);
    }
  });
  load();
  const topTimer = setInterval(() => !win.isDestroyed() && win.moveTop(), 3000);
  win.on('closed', () => { clearInterval(topTimer); screen.off('display-metrics-changed', updateOverlayBounds); clearTimeout(voiceWatchdog);voiceRecovery?.close();overlayWindow=null; });
}

app.whenReady().then(async () => {
  try {await session.defaultSession.setProxy({mode:'direct'});}catch(e){logProblem('http','configure-proxy',e);}
  if(process.env.VI_LIFECYCLE_DIR)session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,cb)=>{const host=new URL(details.url).hostname;cb({cancel:!['localhost','127.0.0.1'].includes(host)});});
  try {
    let v3=selectV3(DATA_DIR,config.useV3===true);
    if(!v3.active){const bundled=selectV3(MODEL_DIR,config.useV3===true);if(bundled.active)v3=bundled;}
    if(config.useV3===true&&!v3.active){log('V3.1 missing or invalid; trying to download verified V3.1');v3=await downloadV3(DATA_DIR,true,{log,logError:logProblem});}
    if(config.useV3===true&&!v3.active)log('V3.1 unavailable; falling back to V2');
    const modelSelection = modelInfo = v3.active ? v3 : await prepareExpandedModel(MODEL_DIR, userConfig.expandedVocabulary, { log, logError:logProblem });
    if (modelSelection.active) RU_PATH = modelSelection.file;
    activeModelVersion=v3.active?v3Manifest.version:modelSelection.active?'v2':'stock';
    if(v3.active)modelRoute='/model-'+v3Manifest.version+'-'+v3Manifest.sha256.slice(0,16)+'.tar.gz';
    log('Vosk:', modelSelection.active ? activeModelVersion+' (SHA-256 OK)' : 'stock ru-0.22; expanded model: ' + modelSelection.reason);
    await ensureModel();
    try {modelWords=readModelWords(RU_PATH);log('Словарь модели:',modelWords.size,'слов');}catch(e){logProblem('model','read-dictionary',e);}
    configurePhrases(modelSelection.active);
    if (config.experimentalModel && modelSelection.active) {
      try {
        experimental=experimentalModel(RU_PATH,config.experimentalModel);
        RU_PATH=experimental.file;
        modelRoute=modelRoute.replace('.tar.gz','-'+experimental.suffix+'.tar.gz');
        log('Экспериментальная модель: '+experimental.label);
      } catch(e) { logProblem('model','experimental-fallback',e); }
    }
  } catch (e) {
    logProblem('model','prepare',e);
    voiceInfo={ready:false,message:'Не удалось подготовить модель: '+e.message};voiceError=true;voicePhase='error';
  }
  if (shutdown) return;
  if (skipped.length) log(`Фразы не по-русски пропущены (слушает только русская модель): ${skipped.join(', ')}`);
  server.on('error', (e) => {
    if ('code' in e && e.code === 'EADDRINUSE') {
      log(`Порт ${config.port} уже занят (плагин уже запущен или порт занят другой программой).`);
      log('Проверь владельца порта: Get-NetTCPConnection -LocalPort ' + config.port + ' -State Listen');
      logProblem('http','listen',e,{port:config.port});
      fatalError('Порт занят',new Error('Порт '+config.port+' уже используется. Проверь владельца порта. Порт автоматически не меняется.'));
    } else fatalError('Ошибка локального сервера',e);
  });
  server.listen(config.port, '127.0.0.1', () => {
    if (shutdown) return;
    serverReady = true;
    const k = config.keys;
    log(`Голосовой каст запущен. Оверлей для OBS: http://localhost:${config.port}/overlay.html`);
    log(`Клавиши способностей ${k.quas}/${k.wex}/${k.exort}/${k.invoke}/${k.slot1}/${k.slot2} (Инвокер: сферы/Invoke/слоты; другие герои: способности), каст: ${config.castMode}`);
    log(config.listen === 'always' || !config.voiceChatKey
      ? 'Слушаю микрофон постоянно'
      : `Слушаю, пока зажата клавиша голосового чата ${String(config.voiceChatKey).toUpperCase()}`);
    log(describeHotkeys(config.hotkeys));
    if(config.debugSteps)log('Input diagnostics: hold='+config.inputHoldMs+' ms; safeGraphics='+(fs.existsSync(safeGraphicsFile)||diagnosticInput)+'; diagnosticInput='+diagnosticInput);
    startWorker();
    void watchBindings();
    createWindow();
    createTray();
    void offerRestartIfRequested();
    if (firstRun || settingsRequested) { settingsRequested = false; openSettings(); }
    if(configInvalid||!modelWords||!modelInfo.active||voiceInfo.message||setupFailedAtStartup)openStartupDiagnostics();
    startupDiagnosticTimer=setTimeout(()=>{diagnostics().then(d=>{
      if(!d.dotaFound||!d.gsiInstalled||!d.gsiConfigMatches||!d.itemsConfigured||(d.running===true&&d.launchFlag===false&&!(d.gsiAgeMs!==null&&d.gsiAgeMs<5000)))openStartupDiagnostics();
    }).catch(e=>logProblem('app','startup-check',e));},10000);
  });
}).catch(e=>fatalError('Ошибка запуска',e));
process.on('uncaughtException',e=>fatalError('Критическая ошибка',e));
process.on('unhandledRejection',e=>fatalError('Необработанная ошибка',e));
app.on('window-all-closed', () => requestShutdown(false));
}
