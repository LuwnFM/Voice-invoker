const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {createHudController,positionOf}=require('../src/desktop/hud-controller');
const {createOverlayEvents}=require('../src/app/overlay-events');
const {overlaySettings,displayOptions}=require('../src/app/overlay-settings');
const {readGameState}=require('../src/game/game-state');

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-hud-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'hud-position.json');
  const mouse={x:-900,y:110}, ignored=[], updates=[], errors=[];
  const win={isDestroyed:()=>false,getContentBounds:()=>({x:-1000,y:100,width:1000,height:600}),
    setIgnoreMouseEvents:value=>ignored.push(value)};
  const clock={time:1,tick:null,expire:null};
  const timers=Object.assign(Object.create(globalThis),{
    setTimeout(fn,ms){assert.equal(ms,10000);clock.expire=fn;},
    setInterval(fn){clock.tick=fn;},
    clearTimeout(){clock.expire=null;},clearInterval(){clock.tick=null;},
  });
  const create=()=>createHudController({file,cursor:()=>mouse,now:()=>clock.time,timers,
    notify:data=>updates.push(data),fault:e=>errors.push(e)});
  const rect={x:90,y:0,width:400,height:100};
  return {create,hud:create(),file,mouse,ignored,updates,errors,win,clock,rect};
}

test('HUD captures only inside its bounds, saves after ten seconds even mid-drag, ignores old events',t=>{
  const {create,hud,mouse,ignored,win,clock,rect}=fixture(t);
  assert.equal(hud.unlock(win),10001);
  hud.pointer({id:1,kind:'bounds',rect});
  mouse.x=-999;clock.tick();
  assert.deepEqual(ignored,[false,true]);
  mouse.x=-900;
  hud.pointer({id:1,kind:'start',rect});
  mouse.x=-690;mouse.y=360;clock.time=9900;clock.tick();
  assert.deepEqual(hud.position,{x:0.5,y:0.5});
  assert.equal(hud.unlock(win),10001);
  clock.time=10001;clock.expire();
  assert.equal(ignored.at(-1),true);
  assert.equal(clock.tick,null);
  assert.deepEqual(create().position,hud.position);
  hud.unlock(win);
  mouse.x=-900;hud.pointer({id:1,kind:'start',rect});
  mouse.x=0;clock.tick();
  assert.deepEqual(hud.position,{x:0.5,y:0.5});
  hud.lock();
});

test('HUD stays on screen, releases on window close and reports failed persistence',t=>{
  const {hud,mouse,ignored,win,clock,rect,file,updates,errors}=fixture(t);
  assert.equal(positionOf({x:NaN,y:1}),null);
  hud.unlock(win);
  hud.pointer({id:1,kind:'start',rect});
  mouse.x=20;mouse.y=-50;
  hud.pointer({id:1,kind:'end',rect});
  assert.deepEqual(hud.position,{x:1,y:0});
  assert.equal(ignored.at(-1),true);
  fs.mkdirSync(file);
  win.isDestroyed=()=>true;
  clock.tick();hud.lock();
  assert.equal(errors.length,1);
  assert.equal(updates.at(-1).saved,false);
  assert.equal(hud.until,0);
});

test('OBS needs both switches for live words, omits grammar and audio, drops blocked frames',()=>{
  const stream=createOverlayEvents();
  function client(obs){
    const frames=[];
    const res=Object.assign(new EventEmitter(),{write:s=>frames.push(s),frames,writableNeedDrain:false});
    stream.add(res,obs,null);
    return res;
  }
  const obs=client(true),game=client(false);
  const msg={display:displayOptions(overlaySettings({})),heroProfile:{grammar:['private'],mode:'active'}};
  stream.publish(msg);
  assert.doesNotMatch(obs.frames[0],/private/);
  const frame={db:-16,text:'торнадо',elapsed:120,target:300,audio:'raw'};
  stream.meter(frame,msg.display);
  msg.display.obsLive=true;msg.display.obsEnabled=false;
  stream.meter(frame,msg.display);
  assert.equal(obs.frames.length,1);
  stream.publish(msg);assert.match(obs.frames[1],/hidden/);
  msg.display.obsEnabled=true;
  stream.meter(frame,msg.display);
  assert.match(obs.frames[2],/торнадо/);
  assert.doesNotMatch(obs.frames[2],/raw/);
  obs.writableNeedDrain=true;stream.meter(frame,msg.display);
  obs.emit('close');obs.writableNeedDrain=false;stream.meter(frame,msg.display);
  assert.equal(obs.frames.length,3);assert.equal(game.frames.length,2);
});

test('display preferences preserve scream activation, thresholds, timers and hero selection',()=>{
  const initial=overlaySettings({screamEnabled:true,screamStartDb:-10,screamThresholds:{invoker_sun_strike:-17},abilityHoldMs:{invoker_sun_strike:700}});
  assert.equal(initial.screamStartDb,-17);
  assert.equal(initial.abilityHoldMs.invoker_sun_strike,700);
  assert.equal(initial.selectHeroBeforeCast,false);
  const patch={gamePanel:false,gameNotices:false,obsLive:true,screamOverlay:false};
  assert.deepEqual(overlaySettings(patch,initial),{...initial,...patch});
});

test('GSI preserves unknown selection and numeric slot order regardless of property order',()=>{
  const data=readGameState({hero:{alive:true},abilities:{ability10:{name:'invoker_tornado'},ability3:{name:'invoker_sun_strike'}}},123);
  assert.deepEqual(data.slots,['invoker_sun_strike','invoker_tornado']);
  assert.equal(data.at,123);assert.equal(data.selected,null);assert.equal(data.abilities.invoker_tornado.slot,10);
});

test('display limits and item overrides survive settings patches',()=>{
  const base=overlaySettings({hudScale:190,hudOpacity:0,confidence:140,abilityHoldMs:{item_blink:350,item_slot_teleport:50}});
  assert.equal(base.hudScale,160);
  assert.equal(base.hudOpacity,20);
  assert.equal(base.confidence,100);
  assert.equal(overlaySettings({}).confidence,0);
  assert.deepEqual(overlaySettings({gamePanel:false},base).abilityHoldMs,{item_blink:350,item_slot_teleport:100});
});

test('fresh install keeps inventory opt-in and inherits the item timer when assigned',()=>{
  const hp=require('../src/game/hero-profiles');
  const defaults=overlaySettings(require('../config.json'));
  assert.equal(defaults.screamEnabled,false);
  assert.equal(defaults.screamOverlay,true);
  assert.equal(defaults.screamStartDb,-26);
  assert.equal(defaults.screamHoldMs,500);
  assert.deepEqual(hp.screamItemThresholdsFor(defaults),{});
  const gsi={at:100,alive:true,selected:true,hero:'npc_dota_hero_invoker',abilities:{}};
  const profile=hp.snapshot(gsi,100,undefined,defaults);
  for(const id of ['invoker_sun_strike','invoker_cataclysm'])assert.equal(profile.screamThresholds[id],-17);
  assert.equal(hp.defaultHoldMs('invoker_sun_strike'),300);
  assert.equal(hp.defaultHoldMs('invoker_cataclysm'),500);
  for(const id of [...require('../src/game/items').ITEM_SLOTS.map(slot=>slot.id),'item_blink']){
    const options=overlaySettings({screamEnabled:true,screamThresholds:{[id]:-10}},defaults);
    const active=hp.snapshot(gsi,100,undefined,options);
    assert.equal(hp.screamTimers(gsi,active,options).find(t=>t.id===id)?.ms,500);
  }
});
