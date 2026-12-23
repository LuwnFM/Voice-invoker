const test=require('node:test'),assert=require('node:assert/strict');
const {catalog,exclusions,enabledPhrases}=require('../src/voice/phrase-preferences');
const {createPhraseParser,recognitionGrammar}=require('../src/voice/phrase-parser');
test('excluded aliases survive model switches and cannot return automatically',()=>{
 const base={invoker_emp:['эмп','мана пульс']},extra={invoker_emp:{ready:['пульс'],pending:['пульс шимарэ']}};
 const all=catalog(base,extra),disabled=exclusions({invoker_emp:['эмп','мана пульс','пульс'],unknown:['x']},all);
 assert.deepEqual(enabledPhrases(all,disabled,extra,true),{invoker_emp:['пульс шимарэ']});
 assert.deepEqual(enabledPhrases(all,disabled,extra,false),{invoker_emp:[]});
 assert.deepEqual(createPhraseParser(enabledPhrases(all,disabled,extra,true).invoker_emp)('эмп'),[]);
 assert.ok(!recognitionGrammar(enabledPhrases(all,disabled,extra,true).invoker_emp).includes('подготовь эмп'));
 assert.deepEqual(enabledPhrases(all,exclusions({invoker_emp:all.invoker_emp},all),extra,true),{invoker_emp:[]});
});
test('individual slot quickcast overrides global mode',()=>{
 const {createVoiceCast,ACTION}=require('../src/game/logic');
 const spell=require('../src/game/spells')[0],config={keys:{slot1:'D',slot2:'F'},castMode:'click',slotCastModes:{slot2:'quickcast'}};
 const v=createVoiceCast(config,{isGameActive:()=>true,emit(){},quit(){}});
 assert.equal(v.buildSequence(spell,ACTION.SLOT1).length,2);
 assert.equal(v.buildSequence(spell,ACTION.SLOT2).length,1);
});

test('tray and keyboard toggle use the same state change',()=>{
 const {createVoiceCast}=require('../src/game/logic');const v=createVoiceCast({keys:{},listen:'always'},{isGameActive:()=>true,emit(){},quit(){}});
 v.toggle();assert.equal(v.state.enabled,false);v.toggle();assert.equal(v.state.enabled,true);
});
