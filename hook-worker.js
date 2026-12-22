// Отдельный поток с глобальным хуком клавиатуры Windows (WH_KEYBOARD_LL).
// Поток крутит цикл сообщений GetMessageW, а хук вызывается внутри него.
// Главный процесс присылает сюда команды каста через PostThreadMessageW,
// поток выполняет их как последовательность нажатий с паузами (таймер WM_TIMER).
const { parentPort, workerData } = require('worker_threads');
const koffi = require('koffi');
const SPELLS = [...require('./src/game/spells'), ...require('./src/game/items').ITEM_SLOTS];
const { createVoiceCast, createClickGuard } = require('./src/game/logic');
const { decodeCast } = require('./src/game/timing-profiles');
const { WM_APP_VOICE_READY, WM_APP_QUIT, WM_APP_CAST, WM_APP_TOGGLE, WM_APP_BINDINGS, WM_APP_HERO_CAST } = require('./src/game/messages');

const config = workerData.config;
const {expandTaps}=require('./src/game/input-compat');
const {processPath,sameExecutable}=require('./src/desktop/windows-process');
const {storedFolder}=require('./gsi-setup');
const path=require('node:path');
const {errorDetails}=require('./src/app/error-details');
const {readBindingUpdate}=require('./src/game/binding-sync');
const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const GetLastError = kernel32.func('uint32 __stdcall GetLastError(void)');
const SetLastError = kernel32.func('void __stdcall SetLastError(uint32 code)');

const KBDLLHOOKSTRUCT = koffi.struct('KBDLLHOOKSTRUCT', {
  vkCode: 'uint32',
  scanCode: 'uint32',
  flags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});
const MSLLHOOKSTRUCT = koffi.struct('MSLLHOOKSTRUCT', {
  x: 'int32',
  y: 'int32',
  mouseData: 'uint32',
  flags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});
const HookProc = koffi.proto('intptr_t __stdcall HookProc(int nCode, uintptr_t wParam, void *lParam)');

const SetWindowsHookExW = user32.func('void * __stdcall SetWindowsHookExW(int idHook, HookProc *lpfn, void *hmod, uint32 dwThreadId)');
const UnhookWindowsHookEx = user32.func('bool __stdcall UnhookWindowsHookEx(void *hhk)');
const CallNextHookEx = user32.func('intptr_t __stdcall CallNextHookEx(void *hhk, int nCode, uintptr_t wParam, void *lParam)');
const GetMessageW = user32.func('int __stdcall GetMessageW(void *lpMsg, void *hWnd, uint32 wMsgFilterMin, uint32 wMsgFilterMax)');
const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void *hWnd, void *lpString, int nMaxCount)');
const GetModuleHandleW = kernel32.func('void * __stdcall GetModuleHandleW(void *lpModuleName)');
const GetCurrentThreadId = kernel32.func('uint32 __stdcall GetCurrentThreadId()');
const GetWindowThreadProcessId=user32.func('uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *pid)');
const GetKeyboardLayout=user32.func('uintptr_t __stdcall GetKeyboardLayout(uint32 threadId)');
const MapVirtualKeyExW=user32.func('uint32 __stdcall MapVirtualKeyExW(uint32 code, uint32 mapType, uintptr_t layout)');
const GetWindowRect=user32.func('int __stdcall GetWindowRect(void *hWnd, void *rect)');
const OpenProcess=kernel32.func('void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)');
const CloseHandle=kernel32.func('int __stdcall CloseHandle(void *handle)');
const advapi=koffi.load('advapi32.dll');
const OpenProcessToken=advapi.func('int __stdcall OpenProcessToken(void *process, uint32 access, _Out_ void **token)');
const GetTokenInformation=advapi.func('int __stdcall GetTokenInformation(void *token, int cls, void *buffer, uint32 size, _Out_ uint32 *needed)');
function elevation(pid){try{const h=OpenProcess(0x1000,0,pid);if(!h)return null;try{const token=[null];if(!OpenProcessToken(h,8,token))return null;try{const b=Buffer.alloc(4),n=[0];return GetTokenInformation(token[0],20,b,4,n)?!!b.readUInt32LE(0):null;}finally{CloseHandle(token[0]);}}finally{CloseHandle(h);}}catch{return null;}}
const MapVirtualKeyW = user32.func('uint32 __stdcall MapVirtualKeyW(uint32 uCode, uint32 uMapType)');
const SetTimer = user32.func('uintptr_t __stdcall SetTimer(void *hWnd, uintptr_t nIDEvent, uint32 uElapse, void *lpTimerFunc)');
const KillTimer = user32.func('bool __stdcall KillTimer(void *hWnd, uintptr_t uIDEvent)');

// INPUT = type + union { MOUSEINPUT (32 байта), KEYBDINPUT (24 байта), HARDWAREINPUT }
const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16',
  wScan: 'uint16',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});
const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
  dx: 'int32',
  dy: 'int32',
  mouseData: 'uint32',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr_t',
});
const KEY_INPUT = koffi.struct('KEY_INPUT', { type: 'uint32', ki: KEYBDINPUT, _pad: koffi.array('uint8', 8) });
const MOUSE_INPUT = koffi.struct('MOUSE_INPUT', { type: 'uint32', mi: MOUSEINPUT });
const SendKeyInput = user32.func('SendInput', 'uint32', ['uint32', koffi.pointer(KEY_INPUT), 'int']);
const SendMouseInput = user32.func('SendInput', 'uint32', ['uint32', koffi.pointer(MOUSE_INPUT), 'int']);

const WH_KEYBOARD_LL = 13;
const WH_MOUSE_LL = 14;
const WM_LBUTTONDOWN = 0x201;
const WM_RBUTTONDOWN = 0x204;
const WM_MBUTTONDOWN = 0x207;
const WM_MBUTTONUP = 0x208;
const WM_XBUTTONDOWN = 0x20b;
const WM_XBUTTONUP = 0x20c;
const LLMHF_INJECTED = 0x1;
const WM_KEYDOWN = 0x100;
const WM_SYSKEYDOWN = 0x104;
const WM_TIMER = 0x113;
const LLKHF_INJECTED = 0x10;
const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x2;
const KEYEVENTF_SCANCODE = 0x8;
const MOUSEEVENTF_LEFTDOWN = 0x2;
const MOUSEEVENTF_LEFTUP = 0x4;
const MOUSEEVENTF_MIDDLEDOWN = 0x20;
const MOUSEEVENTF_MIDDLEUP = 0x40;
const MOUSEEVENTF_XDOWN = 0x80;
const MOUSEEVENTF_XUP = 0x100;
// Кнопки мыши как «клавиши» (коды из logic.js): колёсико, боковые 4 и 5
const VK_MBUTTON = 0x04;
const VK_XBUTTON1 = 0x05;
const VK_XBUTTON2 = 0x06;
const isMouseVk = (vk) => vk === VK_MBUTTON || vk === VK_XBUTTON1 || vk === VK_XBUTTON2;
// Метка наших собственных нажатий — хук их всегда пропускает
const OWN_INPUT_TAG = 0x564f4943;

// Программные нажатия (клавиши — со скан-кодом, так их видят игры)
function keyInput(vk, up) {
  return {
    type: INPUT_KEYBOARD,
    ki: { wVk: vk, wScan: MapVirtualKeyW(vk, 0), dwFlags: KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0), time: 0, dwExtraInfo: OWN_INPUT_TAG },
    _pad: [0, 0, 0, 0, 0, 0, 0, 0],
  };
}
const mouseInput = (flags, data = 0) => ({
  type: INPUT_MOUSE,
  mi: { dx: 0, dy: 0, mouseData: data, dwFlags: flags, time: 0, dwExtraInfo: OWN_INPUT_TAG },
});
// Нажатие или отпускание кнопки мыши, назначенной вместо клавиши
function mouseButtonInput(vk, up) {
  if (vk === VK_MBUTTON) return mouseInput(up ? MOUSEEVENTF_MIDDLEUP : MOUSEEVENTF_MIDDLEDOWN);
  return mouseInput(up ? MOUSEEVENTF_XUP : MOUSEEVENTF_XDOWN, vk === VK_XBUTTON1 ? 1 : 2);
}
let sendInputError = null;
function sendInput(send, inputs, size) {
  SetLastError(0);
  const accepted = send(inputs.length, inputs, size);
  sendInputError = accepted === 0 ? GetLastError() : null;
  return accepted;
}

const pressKey = (vk) =>
  isMouseVk(vk)
    ? sendInput(SendMouseInput, [mouseButtonInput(vk, false), mouseButtonInput(vk, true)], koffi.sizeof(MOUSE_INPUT))
    : sendInput(SendKeyInput, [keyInput(vk, false), keyInput(vk, true)], koffi.sizeof(KEY_INPUT));
// Только нажать или только отпустить (Alt для каста на себя)
const keyEdge = (vk, up) =>
  isMouseVk(vk)
    ? sendInput(SendMouseInput, [mouseButtonInput(vk, up)], koffi.sizeof(MOUSE_INPUT))
    : sendInput(SendKeyInput, [keyInput(vk, up)], koffi.sizeof(KEY_INPUT));
const leftClick = () =>
  sendInput(SendMouseInput, [mouseInput(MOUSEEVENTF_LEFTDOWN), mouseInput(MOUSEEVENTF_LEFTUP)], koffi.sizeof(MOUSE_INPUT));

const threadId = GetCurrentThreadId();
const titleBuf = Buffer.alloc(512);
const appElevated=elevation(process.pid);
let lastRights='';
let cachedPid=0,cachedAt=0,cachedMatch=false,cachedVerified=false,cachedElevation=null,lastFocus='',lastRect='',gameLayout=0;
function isGameActive() {
  const hwnd=GetForegroundWindow();if(!hwnd)return false;
  const owner=[0],thread=GetWindowThreadProcessId(hwnd,owner),pid=owner[0];
  const n=GetWindowTextW(hwnd,titleBuf,256),titleMatch=titleBuf.toString('utf16le',0,n*2)===config.windowTitle;
  if(pid!==cachedPid||Date.now()-cachedAt>1000){
    cachedPid=pid;cachedAt=Date.now();
    const folder=storedFolder(__dirname),expected=folder?path.join(folder,'game','bin','win64','dota2.exe'):workerData.expectedDota;
    const actual=pid?processPath(pid):null;
    cachedVerified=!!expected;
    cachedMatch=!!expected&&!!actual&&sameExecutable(actual,expected);
    cachedElevation=cachedMatch?elevation(pid):null;
  }
  const active=!!pid&&(cachedVerified?cachedMatch:titleMatch);
  gameLayout=active?GetKeyboardLayout(thread):0;
  if(active&&cachedMatch){const rights=JSON.stringify({appElevated,dotaElevated:cachedElevation});if(rights!==lastRights){lastRights=rights;parentPort.postMessage({type:'input-rights',appElevated,dotaElevated:cachedElevation});}}
  if(config.debugSteps){
    const focus=JSON.stringify({active,pid,titleMatch,verified:cachedVerified,processMatch:cachedMatch,layout:String(gameLayout),elevated:cachedElevation});
    if(focus!==lastFocus){lastFocus=focus;parentPort.postMessage({type:'log',text:'Focus: '+focus});}
  }
  if(active&&cachedMatch){
    const b=Buffer.alloc(16);
    if(GetWindowRect(hwnd,b)){
      const rect={x:b.readInt32LE(0),y:b.readInt32LE(4),width:b.readInt32LE(8)-b.readInt32LE(0),height:b.readInt32LE(12)-b.readInt32LE(4)};
      const value=JSON.stringify(rect);
      if(rect.width>0&&rect.height>0&&value!==lastRect){lastRect=value;parentPort.postMessage({type:'game-window',rect});}
    }
  }else lastRect='';
  return active;
}

const voice = createVoiceCast(config, {
  isGameActive,
  emit: (msg) => {if(msg.event==='profile'||msg.event==='toggle')isGameActive();parentPort.postMessage({ type: 'state', ...msg });},
  quit: () => parentPort.postMessage({ type: 'quit-request' }),
  openSettings: () => parentPort.postMessage({ type: 'settings' }),
});

// ---------- Выполнение последовательности нажатий ----------
let seq = null;
let seqIdx = 0;
let seqTimer = 0;
let request = null;
let altHeld = false;
const heldTaps=new Set();
const clickGuard=createClickGuard();
let clicked=false;

function finishSequence(ok, reason = '', errorCode = null, input = null) {
  if (seqTimer) { KillTimer(null, seqTimer); seqTimer = 0; }
  for(const vk of heldTaps){const released=keyEdge(vk,true);if(config.debugSteps)parentPort.postMessage({type:'log',text:'Cleanup key-up: '+vk+' '+released+'/1'});}heldTaps.clear();
  if (altHeld) { keyEdge(0xa4, true); altHeld = false; }
  const done = request;
  seq = null;
  request = null;
  if (done) parentPort.postMessage({ type: 'cast-complete', id: done.id, ok, reason, errorCode, input, profile: done.profile, clicked, selectionRisk:clickGuard.interrupted, elapsedMs: Number(process.hrtime.bigint() - done.started) / 1e6 });
}

function runSequence() {
  while (seq && seqIdx < seq.length) {
    if (!voice.state.enabled || !voice.state.voiceReady) return finishSequence(false, 'Voice casting disabled or microphone unavailable');
    if (!isGameActive()) return finishSequence(false, 'Dota lost focus');
    if (voice.state.chat) return finishSequence(false, 'Dota chat is open');
    const step = seq[seqIdx];
    if (step.wait > 0 && !step.waited) {
      step.waited = true;
      SetLastError(0);
      seqTimer = SetTimer(null, 0, step.wait, null);
      if (!seqTimer) finishSequence(false, 'SetTimer failed', 'SET_TIMER_FAILED', { step: seqIdx, waitMs: step.wait, timerId: Number(seqTimer), win32Error: GetLastError() });
      return;
    }
    if (config.debugSteps) parentPort.postMessage({ type: 'step', step: step.type === 'click' ? 'click' : step.vk, edge: step.type, elapsedMs: Number(process.hrtime.bigint() - request.started) / 1e6 });
    let count;
    if (step.type === 'click') {
      if(clickGuard.interrupted)return finishSequence(false,'Targeting superseded by manual mouse input');
      count = leftClick();clicked=count>0;
    }
    else if(step.type==='tap-down'||step.type==='tap-up'){
      const up=step.type==='tap-up';count=keyEdge(step.vk,up);
      if(count===1){if(up)heldTaps.delete(step.vk);else heldTaps.add(step.vk);}
    }
    else if (step.type === 'down' || step.type === 'up') {
      count = keyEdge(step.vk, step.type === 'up');
      if (count === 1 && step.vk === 0xa4) altHeld = step.type === 'down';
    } else count = pressKey(step.vk);
    const expected=step.type==='key'||step.type==='click'?2:1;
    if(config.debugSteps)parentPort.postMessage({type:'log',text:'SendInput '+step.type+' vk='+String(step.vk??'click')+' scan='+String(step.vk&&!isMouseVk(step.vk)?MapVirtualKeyW(step.vk,0):0)+' foregroundScan='+String(step.vk&&!isMouseVk(step.vk)&&gameLayout?MapVirtualKeyExW(step.vk,0,gameLayout):0)+' accepted='+count+'/'+expected});
    if (count !== expected) {
      const win32Error=sendInputError;
      // A partial down/up pair must not leave a key held.
      if (count === 1 && step.type === 'key') keyEdge(step.vk, true);
      if (count === 1 && step.type === 'click') SendMouseInput(1, [mouseInput(MOUSEEVENTF_LEFTUP)], koffi.sizeof(MOUSE_INPUT));
      return finishSequence(false, 'SendInput failed', 'SEND_INPUT_FAILED', {
        step: seqIdx, edge: step.type, virtualKey: step.vk, accepted: count, expected, win32Error,
      });
    }
    seqIdx++;
    if(seq[seqIdx]?.type==='click')clickGuard.arm();
  }
  finishSequence(true);
}

function startCast(spell, encoded) {
  const command = decodeCast(encoded);
  if (!spell || !voice.state.enabled || !voice.state.voiceReady || !isGameActive() || voice.state.chat || seq) {
    parentPort.postMessage({ type: 'cast-complete', id: command.id, ok: false, reason: !spell?'Unknown cast':!voice.state.enabled?'Voice casting disabled':!voice.state.voiceReady?'Microphone or model unavailable':voice.state.chat?'Dota chat is open':seq?'Previous cast still active':'Dota lost focus', profile: command.profile, elapsedMs: 0 });
    return;
  }
  request = { ...command, started: process.hrtime.bigint() };
  seq = expandTaps(voice.buildSequence(spell, command.action, command.profile),config.inputHoldMs);
  if(config.debugSteps)parentPort.postMessage({type:'log',text:'Input plan: '+spell.name+' action='+command.action+' profile='+command.profile+' click='+seq.some(step=>step.type==='click')+' steps='+seq.length});
  seqIdx = 0;
  clicked=false;clickGuard.reset();
  runSequence();
}

function proc(nCode, wParam, lParam) {
  try {
    if (nCode === 0) {
      const k = koffi.decode(lParam, KBDLLHOOKSTRUCT);
      const own = Number(k.dwExtraInfo) === OWN_INPUT_TAG;
      if (!own && (config.acceptInjected || !(k.flags & LLKHF_INJECTED))) {
        const w = Number(wParam);
        const isDown = w === WM_KEYDOWN || w === WM_SYSKEYDOWN;
        if (voice.handleKey(k.vkCode, isDown)) return 1;
      }
    }
  } catch (e) {
    parentPort.postMessage({ type: 'log', text: 'Ошибка хука: ' + e.stack });
  }
  return CallNextHookEx(null, nCode, wParam, lParam);
}

// Хук мыши: колёсико и боковые кнопки идут в ту же логику, что и клавиши
// (голосовой чат или Invoke могут стоять на кнопке мыши). Остальные события не трогаем.
function mouseProc(nCode, wParam, lParam) {
  try {
    const w = Number(wParam);
    if(nCode===0&&(w===WM_LBUTTONDOWN||w===WM_RBUTTONDOWN)){
      const m=koffi.decode(lParam,MSLLHOOKSTRUCT);
      if(Number(m.dwExtraInfo)!==OWN_INPUT_TAG){clickGuard.manualClick();if(w===WM_LBUTTONDOWN&&!(m.flags&LLMHF_INJECTED)&&voice.state.enabled&&voice.state.voiceReady&&!voice.state.chat&&isGameActive())parentPort.postMessage({type:'manual-selection-risk'});}
    }
    if (nCode === 0 && (w === WM_MBUTTONDOWN || w === WM_MBUTTONUP || w === WM_XBUTTONDOWN || w === WM_XBUTTONUP)) {
      const m = koffi.decode(lParam, MSLLHOOKSTRUCT);
      const own = Number(m.dwExtraInfo) === OWN_INPUT_TAG;
      if (!own && (config.acceptInjected || !(m.flags & LLMHF_INJECTED))) {
        const isDown = w === WM_MBUTTONDOWN || w === WM_XBUTTONDOWN;
        let vk = VK_MBUTTON;
        if (w === WM_XBUTTONDOWN || w === WM_XBUTTONUP) vk = m.mouseData >>> 16 === 1 ? VK_XBUTTON1 : VK_XBUTTON2;
        if (voice.handleKey(vk, isDown)) return 1;
      }
    }
  } catch (e) {
    parentPort.postMessage({ type: 'log', text: 'Ошибка хука мыши: ' + e.stack });
  }
  return CallNextHookEx(null, nCode, wParam, lParam);
}

// Release callbacks only after Windows has stopped using them. Never terminate
// this worker while a registered callback can still be invoked.
let callback, mouseCallback, hook, mouseHook;
try {
  callback = koffi.register(proc, koffi.pointer(HookProc));
  const moduleHandle = GetModuleHandleW(null);
  hook = SetWindowsHookExW(WH_KEYBOARD_LL, callback, moduleHandle, 0);
  if (!hook) {
    const code = GetLastError();
    const message = 'SetWindowsHookExW(WH_KEYBOARD_LL): не удалось установить хук клавиатуры';
    parentPort.postMessage({type:'input-error',stage:'install-keyboard-hook',code,message});
    throw Error(message+' (Win32 '+code+')');
  }
  mouseCallback = koffi.register(mouseProc, koffi.pointer(HookProc));
  mouseHook = SetWindowsHookExW(WH_MOUSE_LL, mouseCallback, moduleHandle, 0);
  if (!mouseHook) parentPort.postMessage({type:'input-error',stage:'install-mouse-hook',code:GetLastError(),
    message:'SetWindowsHookExW(WH_MOUSE_LL): не удалось установить хук мыши'});
  if(config.debugSteps)parentPort.postMessage({type:'log',text:'Input: hold='+String(config.inputHoldMs||0)+' ms; app elevated='+String(elevation(process.pid))+'; INPUT sizes='+koffi.sizeof(KEY_INPUT)+'/'+koffi.sizeof(MOUSE_INPUT)});
  parentPort.postMessage({ type: 'ready', threadId });
  voice.send('ready');
  const msg = Buffer.alloc(64);
  let result;
  while ((result=GetMessageW(msg, null, 0, 0)) > 0) {
    const type = msg.readUInt32LE(8);
    const wParam = Number(msg.readBigUInt64LE(16));
    const lParam = Number(msg.readBigInt64LE(24));
    if (type === WM_APP_QUIT) break;
    try {
      if (type === WM_APP_CAST) {
        startCast(SPELLS[wParam - 1], lParam);
      } else if (type === WM_APP_HERO_CAST) {
        startCast(readBindingUpdate(workerData.heroCastBuffer), lParam);
      } else if (type === WM_TIMER && wParam === seqTimer) {
        KillTimer(null, seqTimer);
        seqTimer = 0;
        runSequence();
      } else if (type === WM_APP_TOGGLE) {
        voice.toggle();
        if(!voice.state.enabled&&seq)finishSequence(false,'Voice casting disabled');
      } else if(type===WM_APP_BINDINGS){
        try{if(seq)throw Error('Cast still active');voice.updateBindings(readBindingUpdate(workerData.bindingBuffer));parentPort.postMessage({type:'bindings-applied',id:wParam,ok:true});}
        catch(e){parentPort.postMessage({type:'bindings-applied',id:wParam,ok:false,reason:e.message,error:errorDetails(e)});}
      } else if (type === WM_APP_VOICE_READY) {
        voice.setVoiceReady(wParam === 1);
        if(wParam!==1&&seq)finishSequence(false,'Voice or GSI unavailable');
      }
    } catch (e) {
      finishSequence(false, e.message);
      parentPort.postMessage({ type: 'log', text: 'Ошибка потока хука: ' + e.stack });
    }
  }
  if(result===-1){
    const code=GetLastError();
    parentPort.postMessage({type:'input-error',stage:'message-loop',code,message:'GetMessageW returned -1'});
    throw Error('GetMessageW returned -1 (Win32 '+code+')');
  }
} finally {
  try { finishSequence(false, 'Application quit'); }
  finally {
    const mouseReleased = !mouseHook || UnhookWindowsHookEx(mouseHook);
    if(!mouseReleased)parentPort.postMessage({type:'input-error',stage:'remove-mouse-hook',code:GetLastError(),message:'UnhookWindowsHookEx returned 0'});
    const keyboardReleased = !hook || UnhookWindowsHookEx(hook);
    if(!keyboardReleased)parentPort.postMessage({type:'input-error',stage:'remove-keyboard-hook',code:GetLastError(),message:'UnhookWindowsHookEx returned 0'});
    if (mouseCallback && mouseReleased) koffi.unregister(mouseCallback);
    if (callback && keyboardReleased) koffi.unregister(callback);
    parentPort.postMessage({ type: 'stopped', clean: mouseReleased && keyboardReleased });
    parentPort.close();
  }
}
