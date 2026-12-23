const test=require('node:test'),assert=require('node:assert/strict');
const {checkDictionary,suggestWords}=require('../src/voice/model-words');
test('dictionary check normalizes case and spacing, validates every unique word',()=>{
 const words=new Set(['буря','ураган','щит']);
 assert.deepEqual(checkDictionary(words,['  БУРЯ ураган ','буря щит неизвестно']),{ready:true,words:[{word:'буря',available:true},{word:'ураган',available:true},{word:'щит',available:true},{word:'неизвестно',available:false}]});
 assert.deepEqual(checkDictionary(null,['буря']),{ready:false,words:[{word:'буря',available:null}]});
 assert.deepEqual(checkDictionary(words,[]),{ready:true,words:[]});
 assert.throws(()=>checkDictionary(words,['x'.repeat(121)]));
 assert.throws(()=>checkDictionary(words,Array(101).fill('щит')));
 assert.throws(()=>checkDictionary(words,[null]));
});
test('dictionary suggestions include prefix, stem and edit-distance matches',()=>{
 const words=new Set(['крюк','ураган','буря']);
 assert.deepEqual(suggestWords(words,'крюк'),[]);
 assert.ok(suggestWords(words,'крюки').includes('крюк'));
 assert.ok(suggestWords(words,'крик').includes('крюк'));
 assert.ok(suggestWords(words,'ураганн').includes('ураган'));
 assert.deepEqual(suggestWords(null,'крюк'),[]);
});

test('sound and endings outrank fragments and always come from the selected dictionary',()=>{
 const words=new Set(['т','та','тар','тарн','тарна','торнадо','хук','блинк','телепорт','катаклизм','катаклизма','буря']);
 for(const [input,target] of [['тарнадо','торнадо'],['хуг','хук'],['блинг','блинк'],['телипорт','телепорт'],['блинкануть','блинк'],['кэтаклизм','катаклизм']]){
   const choices=suggestWords(words,input);
   assert.equal(choices[0],target,input);
   assert.ok(choices.every(w=>w.split(' ').every(token=>words.has(token)&&token.length>1)));
 }
 assert.deepEqual(suggestWords(words,'несуществующеесловоxyz'),[]);
});

test('a compound can use two words in the model without adding vocabulary',()=>{
 const words=new Set(['торна','душка','мега','хук']);
 assert.equal(suggestWords(words,'торнадушка')[0],'торна душка');
 assert.equal(suggestWords(words,'мегахук')[0],'мега хук');
 assert.ok(!words.has('мегахук'));
});
test('labels follow the active action, never steer a cast or rewrite a longer command',()=>{
 const hp=require('../src/game/hero-profiles');
 const {displayTranscript,createPhraseParser}=require('../src/voice/phrase-parser');
 const prefs={itemPhrases:{item_slot_teleport:['порт домой']},customHeroPhrases:{pudge_meat_hook:['мега хук']}};
 const labels=hp.validateLabels({pudge_meat_hook:{'мега хук':'Мегахук','лишнее':'Удалено'},item_slot_teleport:{'порт домой':'Домой'}},prefs,{});
 assert.equal(labels.pudge_meat_hook['лишнее'],undefined);
 const options={...prefs,phraseLabels:labels,itemCommands:new Map([['порт домой','item_slot_teleport']])};
 const gsi={at:1,alive:true,hero:'npc_dota_hero_pudge',abilities:{pudge_meat_hook:{}}};
 const profile=hp.snapshot(gsi,1,undefined,options);
 assert.equal(displayTranscript('мега хук порт домой',profile),'Мегахук Домой');
 assert.equal(hp.resolve(gsi,'мега хук',1,undefined,options).id,'pudge_meat_hook');
 assert.equal(hp.resolve(gsi,'порт домой',1,undefined,options).id,'item_slot_teleport');
 assert.equal(hp.resolve(gsi,'мегахук',1,undefined,options),null);
 assert.deepEqual(createPhraseParser(profile.grammar)('мега хук порт домой'),['мега хук','порт домой']);
 assert.equal(displayTranscript('мега хук сюда',{...profile,grammar:[...profile.grammar,'мега хук сюда']}),'мега хук сюда');
 assert.equal(displayTranscript('мега хук',{grammar:['мега хук'],labels:hp.activeLabels(['мега хук'],labels,()=> 'other')}),'мега хук');
});
