const test = require('node:test');
const assert = require('node:assert/strict');
const {createCastQueue}=require('../src/game/cast-queue');
const {ITEM_SLOTS}=require('../src/game/items');
const SPELLS = require('../src/game/spells');
const { ACTION, createVoiceCast, vkOf, SELECT_HERO_ACTION } = require('../src/game/logic');
const { NORMAL, decodeCast } = require('../src/game/timing-profiles');

function harness(withGsi = false, realPlan = false) {
  let now=1000;
  const requests=[], timers=new Map(), events=[];
  let timerId=0;
  /** @type {Record<string, any>} */
  const ctx={
    config:{...NORMAL,slotWaitMs:1500,timingProfile:'normal'},
    last:{state:{enabled:true,voiceReady:true,timingProfile:'normal'}},
    gsi:withGsi?{at:now,hero:'npc_dota_hero_invoker',alive:true,slots:[],abilities:{}}:null,
    heroProfileOptions:()=>({itemCommands:ctx.itemCommands}),
    gsiWarned:false, restartingDota:false,

    phraseToSpell:{a:SPELLS[0].id,b:SPELLS[1].id,c:ITEM_SLOTS[0].id},
    plan:realPlan ? undefined : ()=>({action:ACTION.INVOKE}),
    toHook:(message,spell,encoded)=>{requests.push({spell,...decodeCast(encoded)});return true;},
    log(){}, logProblem(){}, broadcast:m=>events.push(m),
    overlayWindow:null,
    screen:{getPrimaryDisplay:()=>({bounds:{width:100,height:100}}),getCursorScreenPoint:()=>({x:0,y:0})},
    clock:{Date:{now:()=>now},
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},
    clearTimeout:id=>timers.delete(id)
  }};
  const api=createCastQueue(ctx);
  return {ctx,requests,events,timers,api,advance:ms=>{now+=ms;},ack:(request,ok=true)=>api.handleCastComplete({...request,ok,elapsedMs:1})};
}
test('queue waits for actual acknowledgement, ignores wrong IDs and observes chain gap',()=>{
  const h=harness();
  h.api.castByPhrase('a'); h.api.castByPhrase('b');
  assert.equal(h.requests.length,1);
  h.advance(1000);h.api.pump();
  assert.equal(h.requests.length,1);
  h.api.handleCastComplete({id:999,ok:true});assert.equal(h.requests.length,1);
  h.ctx.last.state.timingProfile='fast';
  h.ack(h.requests[0]);
  assert.equal(h.requests.length,1);
  h.advance(40);h.api.pump();
  assert.equal(h.requests.length,2);assert.equal(h.requests[1].profile,'fast');
});
test('split Invoke preserves original profile despite hotkey switch and waits for worker',()=>{
  const h=harness(true);
  h.api.castByPhrase('a');
  const req=h.requests[0];assert.equal(req.action,ACTION.PREPARE);
  h.ctx.last.state.timingProfile='fast';
  h.advance(50);
  h.ctx.gsi={at:1050,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{}};
  h.api.checkSlot();assert.equal(h.requests.length,1);
  h.ack(req);assert.equal(h.requests.length,2);
  assert.equal(h.requests[1].action,ACTION.SLOT1);
  assert.equal(h.requests[1].profile,'normal');
});
test('failed sequence or disabled mode drops queued actions',()=>{
  const h=harness();h.api.castByPhrase('a');h.api.castByPhrase('b');h.ack(h.requests[0],false);
  h.advance(1000);h.api.pump();assert.equal(h.requests.length,1);
  const g=harness(true);g.api.castByPhrase('a');g.ctx.last.state.enabled=false;g.api.discardWaiting();g.ack(g.requests[0]);
  g.ctx.gsi={at:1100,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{}};g.api.checkSlot();assert.equal(g.requests.length,1);
});
test('lost completion fails closed until original request responds',()=>{
  const h=harness();h.api.castByPhrase('a');
  const watchdog=[...h.timers.values()][0];watchdog.fn();
  h.api.castByPhrase('b');assert.equal(h.requests.length,1);
  h.ack(h.requests[0]);assert.equal(h.api.getActive(),null);
});

test('turbo snapshot persists across GSI, then next command uses newly selected profile',()=>{
  const h=harness(true);
  h.ctx.last.state.timingProfile='turbo';
  h.api.castByPhrase('a');h.api.castByPhrase('b');
  const req=h.requests[0];assert.equal(req.profile,'turbo');
  h.ctx.last.state.timingProfile='normal';
  h.advance(50);h.ctx.gsi={at:1050,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{}};
  h.ack(req);assert.equal(h.requests[1].profile,'turbo');
  h.ack(h.requests[1]);h.advance(9);h.api.pump();assert.equal(h.requests.length,2);
  h.advance(1);h.api.pump();assert.equal(h.requests.length,3);assert.equal(h.requests[2].profile,'normal');
});

test('prepare prefix sends only PREPARE, waits for GSI and never presses slot',()=>{
  const h=harness(true,true);h.api.castByPhrase('подготовить a');
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].action,ACTION.PREPARE);
  h.ack(h.requests[0]);h.advance(50);
  h.ctx.gsi={at:1050,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{[SPELLS[0].id]:{cooldown:5}}};
  h.api.checkSlot();assert.equal(h.requests.length,1);assert.equal(h.events.at(-1).event,'prepared');
  h.api.castByPhrase('a');h.advance(40);h.api.pump();assert.equal(h.requests.length,1);assert.equal(h.events.at(-1).event,'refuse');
});
test('existing slot is not reinvoked and no-GSI preparation is refused',()=>{
  const h=harness(true,true);h.ctx.gsi.slots=[SPELLS[0].id];h.ctx.gsi.abilities[SPELLS[0].id]={cooldown:8,can_cast:false};h.api.castByPhrase('подготовь a');
  assert.equal(h.requests.length,0);assert.equal(h.events.at(-1).event,'prepared');
  const g=harness(false,true);g.api.castByPhrase('запиши в фолиант b');assert.equal(g.requests.length,0);assert.equal(g.events.at(-1).event,'refuse');
});

test('voice preparation is integrated into every existing timing profile',()=>{
  for(const profile of ['normal','fast','turbo']){
    const h=harness(true,true);h.ctx.last.state.timingProfile=profile;
    h.api.castByPhrase('готовь a');
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].action,ACTION.PREPARE);assert.equal(h.requests[0].profile,profile);
    h.ack(h.requests[0]);h.advance(50);
    h.ctx.gsi={at:1050,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{}};
    h.api.checkSlot();assert.equal(h.requests.length,1);assert.equal(h.events.at(-1).event,'prepared');
  }
});

test('after Invoke, changed hero state or disabled ability prevents slot input',()=>{
 for(const changed of [{alive:false},{hero:'npc_dota_hero_axe'},{abilities:{[SPELLS[0].id]:{cooldown:0,can_cast:false}}}]){
  const h=harness(true,true);h.api.castByPhrase('a');h.ack(h.requests[0]);h.advance(50);
  h.ctx.gsi={at:1050,hero:'npc_dota_hero_invoker',alive:true,slots:[SPELLS[0].id],abilities:{},...changed};
  h.api.checkSlot();assert.equal(h.requests.length,1);assert.equal(h.events.at(-1).event,'refuse');
 }
});

test('microphone loss drops queued casts',()=>{const h=harness();h.api.castByPhrase('a');h.api.castByPhrase('b');h.ctx.last.state.voiceReady=false;h.ack(h.requests[0]);h.advance(1000);h.api.pump();assert.equal(h.requests.length,1);h.api.castByPhrase('b');assert.equal(h.requests.length,1);});

// Real PTT state changes wired into the queue harness: unlisten must not cancel.
test('hold-to-talk release and re-press preserve a queued combo in every profile',()=>{
 for(const profile of ['normal','fast','turbo']){
  const h=harness();
  const voice=createVoiceCast({keys:{quas:'Q',wex:'W',exort:'E',invoke:'R',slot1:'D',slot2:'F'},voiceChatKey:'G',listen:'hold',timingProfile:profile},{isGameActive:()=>true,emit:message=>{h.ctx.last=message;if(!message.state.enabled||!message.state.voiceReady)h.api.discardWaiting();},quit(){}});
  voice.setVoiceReady(true);
  voice.handleKey(vkOf('G'),true);h.api.castByPhrase('a');assert.equal(h.requests.length,1);
  voice.handleKey(vkOf('G'),false);assert.equal(voice.state.listening,false);assert.equal(voice.state.enabled,true);
  voice.handleKey(vkOf('G'),true);h.api.castByPhrase('b');voice.handleKey(vkOf('G'),false);
  assert.equal(h.requests.length,1);h.ack(h.requests[0]);h.advance(100);h.api.pump();
  assert.equal(h.requests.length,2);assert.equal(h.requests[1].profile,profile);assert.equal(voice.state.listening,false);
 }
});

test('default mode casts without selecting hero and without camera movement',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};
 h.ctx.gsi.selected=false;h.ctx.gsi.slots=[SPELLS[0].id];
 h.api.castByPhrase('a');
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].action,ACTION.SLOT1);
});
test('explicit lost selection restores hero once and waits for fresh confirmation',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;
 h.ctx.gsi.selected=false;h.ctx.gsi.slots=[SPELLS[0].id];
 h.api.castByPhrase('a');assert.equal(h.requests.length,1);assert.equal(h.requests[0].action,SELECT_HERO_ACTION);
 h.ack(h.requests[0]);h.advance(100);h.api.pump();assert.equal(h.requests.length,1);
 h.ctx.gsi={...h.ctx.gsi,at:1100,selected:true};h.api.pump();
 assert.equal(h.requests.length,2);assert.equal(h.requests[1].action,ACTION.SLOT1);
});
test('failed selection confirmation refuses instead of casting on another unit',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;h.ctx.gsi.selected=false;
 h.api.castByPhrase('a');h.ack(h.requests[0]);h.advance(1100);h.api.pump();
 assert.equal(h.requests.length,1);assert.equal(h.events.at(-1).event,'refuse');
 const g=harness(true,true);g.ctx.config.selectHeroBeforeCast=true;g.ctx.gsi.selected=false;g.api.castByPhrase('a');assert.equal(g.requests.length,0);assert.equal(g.events.at(-1).event,'refuse');
});
test('after an actual click, missing selection field triggers one recovery before next cast',()=>{
 const h=harness(false);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;
 h.api.castByPhrase('a');h.api.castByPhrase('b');
 h.api.handleCastComplete({...h.requests[0],ok:true,clicked:true,elapsedMs:1});
 h.advance(40);h.api.pump();assert.equal(h.requests[1].action,SELECT_HERO_ACTION);
 h.ack(h.requests[1]);h.advance(60);h.api.pump();assert.equal(h.requests.length,3);assert.equal(h.requests[2].action,ACTION.INVOKE);
});
test('confirmed selected hero after a click does not generate extra selection',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;h.ctx.gsi.slots=[SPELLS[0].id,SPELLS[1].id];
 h.api.castByPhrase('a');h.api.castByPhrase('b');h.api.handleCastComplete({...h.requests[0],ok:true,clicked:true,elapsedMs:1});
 h.advance(40);h.ctx.gsi={...h.ctx.gsi,at:1040,selected:true};h.api.pump();
 assert.equal(h.requests.length,2);assert.equal(h.requests[1].action,ACTION.SLOT2);
});

test('Rod of Atos followed by a spell restores selection without replaying the item',()=>{
 const h=harness(true,true);h.ctx.config.keys={item1:'X',selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;
 h.ctx.config.slotCastModes={item1:'click'};
 h.ctx.gsi.items=[{name:'item_rod_of_atos',cooldown:0,can_cast:true}];
 h.ctx.gsi.slots=[SPELLS[0].id];
 h.api.castByPhrase('c');h.api.castByPhrase('a');
 assert.equal(h.requests[0].spell,SPELLS.length+1);assert.equal(h.requests[0].action,ACTION.SLOT1);
 h.api.handleCastComplete({...h.requests[0],ok:true,clicked:true,elapsedMs:1});
 h.advance(40);h.ctx.gsi={...h.ctx.gsi,at:1040,selected:false};h.api.pump();
 assert.equal(h.requests[1].action,SELECT_HERO_ACTION);
 h.ack(h.requests[1]);h.advance(100);h.ctx.gsi={...h.ctx.gsi,at:1140,selected:true};h.api.pump();
 assert.equal(h.requests.length,3);assert.equal(h.requests[2].spell,1);assert.equal(h.requests[2].action,ACTION.SLOT1);
});
test('selection loss between Invoke and slot waits for recovery and preserves profile',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;
 h.ctx.last.state.timingProfile='turbo';h.api.castByPhrase('a');h.ack(h.requests[0]);
 h.advance(50);h.ctx.gsi={...h.ctx.gsi,at:1050,selected:false,slots:[SPELLS[0].id]};
 h.api.checkSlot();assert.equal(h.requests[1].action,SELECT_HERO_ACTION);
 h.ctx.last.state.timingProfile='normal';h.ack(h.requests[1]);h.advance(100);
 h.ctx.gsi={...h.ctx.gsi,at:1150,selected:true};h.api.checkSlot();
 assert.equal(h.requests.length,3);assert.equal(h.requests[2].action,ACTION.SLOT1);assert.equal(h.requests[2].profile,'turbo');
});
test('after a click, a different GSI hero waits for the original Invoker packet',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;h.ctx.gsi.slots=[SPELLS[0].id,SPELLS[1].id];
 h.api.castByPhrase('a');h.api.castByPhrase('b');
 h.api.handleCastComplete({...h.requests[0],ok:true,clicked:true,elapsedMs:1});
 h.advance(40);h.ctx.gsi={...h.ctx.gsi,at:1040,hero:'npc_dota_hero_axe'};h.api.pump();
 assert.equal(h.requests[1].action,SELECT_HERO_ACTION);h.ack(h.requests[1]);h.advance(100);h.api.pump();assert.equal(h.requests.length,2);
 h.ctx.gsi={...h.ctx.gsi,at:1140,hero:'npc_dota_hero_invoker'};h.api.pump();assert.equal(h.requests[2].action,ACTION.SLOT2);
});

test('deselection during Invoke with empty slot data recovers before reading slots',()=>{
 const h=harness(true,true);h.ctx.config.keys={selectHero:'F1'};h.ctx.config.selectHeroBeforeCast=true;
 h.api.castByPhrase('a');h.ack(h.requests[0]);h.advance(50);
 h.ctx.gsi={...h.ctx.gsi,at:1050,selected:false,slots:[]};h.api.checkSlot();
 assert.equal(h.requests[1].action,SELECT_HERO_ACTION);h.ack(h.requests[1]);
 h.advance(100);h.ctx.gsi={...h.ctx.gsi,at:1150,selected:true,slots:[SPELLS[0].id]};
 h.api.checkSlot();assert.equal(h.requests[2].action,ACTION.SLOT1);
});

test('named item resolves its current slot at execution, including a moved Atos',()=>{
 const h=harness(true,true);h.ctx.phraseToSpell.c='item_rod_of_atos';h.ctx.config.keys={item1:'X',item2:'Y'};
 h.ctx.gsi.items=[{name:'item_rod_of_atos',cooldown:0,can_cast:true},null];
 h.api.castByPhrase('c');assert.equal(h.requests[0].spell,SPELLS.length+1);h.ack(h.requests[0]);
 h.advance(2600);h.ctx.gsi.at=3600;h.ctx.gsi.items=[null,{name:'item_rod_of_atos',cooldown:0,can_cast:true}];h.api.castByPhrase('c');
 assert.equal(h.requests[1].spell,SPELLS.length+2);assert.equal(h.requests[1].action,ACTION.SLOT2);
});

test('Dota restart discards pending casts and blocks new commands until finished',()=>{
  const h=harness();h.api.castByPhrase('a');h.api.castByPhrase('b');
  h.ack(h.requests[0]);h.ctx.restartingDota=true;h.api.discardWaiting();
  h.advance(3000);h.api.castByPhrase('c');h.api.pump();assert.equal(h.requests.length,1);
  h.ctx.restartingDota=false;h.api.pump();assert.equal(h.requests.length,1);
  h.api.castByPhrase('a');assert.equal(h.requests.length,2);
});

test('cast overlay coordinates follow the active overlay display',()=>{
 const h=harness();h.ctx.overlayWindow={isDestroyed:()=>false,getBounds:()=>({x:100,y:100,width:200,height:200})};
 h.ctx.screen.getCursorScreenPoint=()=>({x:150,y:200});
 h.api.castByPhrase('a');const aim=h.events.find(e=>e.event==='cast').aim;
 assert.equal(aim.x,0.25);assert.equal(aim.y,0.5);
});

test('scream variants dispatch distinct native IDs for Sun Strike and Cataclysm',()=>{
  for(const id of ['invoker_sun_strike','invoker_cataclysm']){
    const h=harness();
    const index=SPELLS.findIndex(s=>s.id===id);
    assert.ok(index>=0);
    assert.equal(h.api.dispatchCast({...SPELLS[index],dispatch:true},ACTION.SLOT1,'normal'),true);
    assert.equal(h.requests[0].spell,index+1);
  }
});

test('the same phrase is suppressed for 2499 ms and accepted at 2500 ms',()=>{
  const h=harness();
  h.api.castByPhrase('a');
  h.ack(h.requests[0]);
  h.advance(2499);
  h.api.castByPhrase('a');
  assert.equal(h.requests.length,1);
  h.advance(1);
  h.api.castByPhrase('a');
  assert.equal(h.requests.length,2);
});
test('rejected input discards pending casts without retrying',()=>{
  const h=harness();
  h.api.castByPhrase('a');h.api.castByPhrase('b');
  h.ack(h.requests[0],false);
  h.advance(3000);h.api.pump();
  assert.equal(h.requests.length,1);
  assert.equal(h.events.at(-1).event,'refuse');
});
test('all speed profiles keep the same spell and slot for a prepared Sun Strike',()=>{
  for(const speed of ['normal','fast','turbo']){
    const h=harness(true,true);
    h.ctx.last.state.timingProfile=speed;
    h.ctx.gsi.slots=['invoker_empty1','invoker_sun_strike'];
    h.ctx.phraseToSpell.a='invoker_sun_strike';
    h.api.castByPhrase('a');
    assert.equal(h.requests[0].action,ACTION.SLOT2);
    assert.equal(h.requests[0].profile,speed);
    assert.equal(h.requests.length,1);
  }
});

test('active hero voice and scream route six items, neutral, TP and named item to the same worker slot',()=>{
 const {resolveScream,snapshot}=require('../src/game/hero-profiles');
 for(const slot of ITEM_SLOTS){
  for(const named of [false,true]){
   const h=harness(true,true);
   const name=slot.key==='teleport'?'item_tpscroll':'item_rod_of_atos';
   const id=named?name:slot.id;
   const items=Array(8).fill(null);
   items[slot.itemSlot-1]={name,cooldown:0,can_cast:true};
   Object.assign(h.ctx.gsi,{hero:'npc_dota_hero_pudge',items,selected:true});
   h.ctx.config.keys={[slot.key]:'X'};
   h.ctx.config.selectHeroBeforeCast=true;
   h.ctx.itemCommands=new Map([['предмет',id]]);
   const options={...h.ctx.heroProfileOptions(),screamEnabled:true,screamThresholds:{[id]:-8}};
   assert.ok(snapshot(h.ctx.gsi,1000,undefined,options).grammar.includes('предмет'));
   h.api.castHeroByPhrase('предмет');
   assert.equal(h.requests.length,1,slot.key);
   assert.equal(h.requests[0].spell,SPELLS.length+slot.itemSlot);
   h.ack(h.requests[0]);h.advance(100);
   const action=resolveScream(h.ctx.gsi,-7,1100,options);
   assert.equal(action.id,id);
   h.api.enqueueResolved(action,'крик');
   assert.equal(h.requests.length,2);
   assert.equal(h.requests[1].spell,h.requests[0].spell);
  }
 }
});

test('item phrases respect active abilities, model vocabulary, selected unit and freshness',()=>{
 const {resolve,snapshot}=require('../src/game/hero-profiles');
 const gsi={hero:'npc_dota_hero_pudge',at:1000,alive:true,selected:true,abilities:{pudge_rot:{}}};
 const options={itemCommands:new Map([['вонючки','item_slot_neutral'],['телепорт','item_slot_teleport']])};
 assert.equal(resolve(gsi,'вонючки',1000,undefined,options).id,'pudge_rot');
 assert.equal(snapshot(gsi,1000,new Set(['вонючки']),options).grammar.includes('телепорт'),false);
 assert.equal(resolve({...gsi,selected:false},'телепорт',1000,undefined,options),null);
 assert.equal(resolve(gsi,'телепорт',6000,undefined,options),null);
 assert.equal(resolve(gsi,'телепорт',1000,undefined,{}),null);
});
