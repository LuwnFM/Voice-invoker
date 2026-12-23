// Read the word symbol table embedded in the actual selected Vosk graph.
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const MAGIC=Buffer.from([0x74,0xfb,0xb2,0x7e]);
function wordsFromGraph(graph){
 const start=graph.indexOf(MAGIC);if(start<0||start+8>graph.length)throw Error('Missing FST word symbols');
 let p=start+4;const length=graph.readInt32LE(p);p+=4;
 if(length<1||length>4096||p+length+16>graph.length)throw Error('Invalid symbol header');
 const name=graph.toString('utf8',p,p+length);p+=length;
 if(!name.endsWith('words.txt'))throw Error('Unexpected symbol table '+name);
 p+=8;const count=Number(graph.readBigInt64LE(p));p+=8;
 if(!Number.isSafeInteger(count)||count<1||count>1000000)throw Error('Invalid symbol count');
 const words=new Set();
 for(let i=0;i<count;i++){
   if(p+4>graph.length)throw Error('Truncated symbols');
   const n=graph.readInt32LE(p);p+=4;
   if(n<1||n>4096||p+n+8>graph.length)throw Error('Invalid word symbol');
   const word=graph.toString('utf8',p,p+n);p+=n+8;
   if(/^[а-яёa-z0-9-]+$/iu.test(word))words.add(word.toLowerCase());
 }
 return words;
}
function readModelWords(archive){
 const tar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
 const graph=execFileSync(tar,['-xOf',archive,'vosk-model-small-ru-0.22/graph/Gr.fst'],{windowsHide:true,maxBuffer:64*1024*1024,timeout:60000});
 return wordsFromGraph(graph);
}
// Validate the exact tokens that the command validator will see. No model mutation.
/** @param {Set<string>|null} words @param {string[]} phrases */
function checkDictionary(words,phrases){
 if(!Array.isArray(phrases)||phrases.length>100||phrases.some(p=>typeof p!=='string'||p.length>120))throw Error('Максимум 100 фраз по 120 символов');
 const tokens=[...new Set(phrases.flatMap(p=>p.trim().toLowerCase().split(/\s+/).filter(Boolean)))];
 if(tokens.length>1200)throw Error('Слишком много слов');
 return {ready:!!words,words:tokens.map(word=>({word,available:words?words.has(word):null}))};
}
function commonPrefix(a,b){
 let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;return i;
}
// A spelling approximation for Russian vowels, doubled letters and final devoicing.
const finalSound={б:'п',в:'ф',г:'к',д:'т',ж:'ш',з:'с'};
function soundKey(text){
 return text.replace(/[ьъ]/g,'').replace(/ё/g,'е').replace(/о/g,'а').replace(/[эи]/g,'е')
   .replace(/(.)\1+/gu,'$1').replace(/[бвгджз]$/,c=>finalSound[c]);
}
function nearEnding(text){
 return text.replace(/(иями|ами|ями|ого|ему|ому|ыми|ими|ах|ях|ов|ев|ей|ом|ем|ой|ам|ям|ая|яя|ые|ий|ый|ое|ую|ть|[аяуюыеио])$/u,'');
}
// Reuse one row per request. Stop as soon as the edit budget is exhausted.
function distance(a,b,row){
 for(let j=0;j<=b.length;j++)row[j]=j;
 for(let i=1;i<=a.length;i++){
  let last=row[0],best=i;
  row[0]=i;
  for(let j=1;j<=b.length;j++){
   const old=row[j];
   row[j]=Math.min(old+1,row[j-1]+1,last+(a[i-1]===b[j-1]?0:1));
   best=Math.min(best,row[j]);
   last=old;
  }
  if(best>2)return 3;
 }
 return row[b.length];
}
/** @param {Set<string>|null} words @param {string} word @param {number} [limit] @returns {string[]} */
function suggestWords(words,word,limit=5){
 if(!words||!word)return [];
 const q=word.toLowerCase().trim();
 if(q.length<2||q.length>120||words.has(q))return [];
 const sound=soundKey(q),stem=nearEnding(q),row=new Uint16Array(q.length+3);
 const scored=[];
 // A compound nickname may be representable by two exact dictionary tokens.
 for(let i=3;i<=q.length-3;i++){
  const left=q.slice(0,i),right=q.slice(i);
  if(words.has(left)&&words.has(right))scored.push({word:left+' '+right,score:105+Math.min(i,q.length-i)});
 }
 for(const candidate of words){
  const gap=Math.abs(q.length-candidate.length);
  if(candidate.length<2)continue;
  if(gap>4){
   if(candidate.length>=4&&q.startsWith(candidate)&&gap<=6)scored.push({word:candidate,score:20-gap});
   continue;
  }
  const prefix=commonPrefix(q,candidate);
  if(prefix<2&&gap>1)continue;
  if(!prefix&&q.at(-1)!==candidate.at(-1))continue;
  if(!prefix&&q.length>2&&q.at(-2)!==candidate.at(-2))continue;
  const edits=gap<=2?distance(q,candidate,row):3;
  const related=prefix>=3&&stem.length>=3&&nearEnding(candidate)===stem;
  const similar=(edits<=2||prefix>=3)&&soundKey(candidate)===sound;
  if(!similar&&!related&&edits!==1&&!(edits===2&&q.length>=4&&prefix>=1)&&
     !(prefix>=3&&prefix===Math.min(q.length,candidate.length)))continue;
  const score=(similar?140:0)+(related?40:0)+100-24*edits-gap*4+prefix;
  scored.push({word:candidate,score});
 }
 scored.sort((a,b)=>b.score-a.score||a.word.localeCompare(b.word,'ru'));
 return scored.slice(0,Math.max(1,limit)).map(item=>item.word);
}
module.exports={wordsFromGraph,readModelWords,checkDictionary,suggestWords};
