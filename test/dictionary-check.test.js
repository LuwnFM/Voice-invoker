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
   assert.ok(choices.every(w=>words.has(w)&&w.length>1));
 }
 assert.deepEqual(suggestWords(words,'несуществующеесловоxyz'),[]);
});
