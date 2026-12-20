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
function editDistance(a,b){
 if(a===b)return 0;
 if(Math.abs(a.length-b.length)>2)return 3;
 const prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  let last=prev[0];prev[0]=i;
  for(let j=1;j<=b.length;j++){
   const old=prev[j];
   prev[j]=Math.min(prev[j]+1,prev[j-1]+1,last+(a[i-1]===b[j-1]?0:1));
   last=old;
  }
 }
 return prev[b.length];
}
// Suggest exact dictionary words that look like the missing word: same prefix,
// a shared stem with another ending, or a small edit distance.
/** @param {Set<string>|null} words @param {string} word @param {number} [limit] @returns {string[]} */
function suggestWords(words,word,limit=5){
 if(!words||!word)return [];
 const q=String(word).toLowerCase().trim();
 if(!q||words.has(q))return [];
 const scored=[];
 for(const candidate of words){
  if(candidate===q)continue;
  let score=0;
  if(candidate.startsWith(q)||q.startsWith(candidate))score=100-Math.abs(candidate.length-q.length);
  else{
   const prefix=commonPrefix(q,candidate);
   if(prefix>=3)score=60+prefix*2-Math.abs(candidate.length-q.length);
   if(Math.abs(candidate.length-q.length)<=2){
    const distance=editDistance(q,candidate);
    if(distance<=2)score=Math.max(score,80-distance*10);
   }
  }
  if(score>0)scored.push({word:candidate,score});
 }
 scored.sort((a,b)=>b.score-a.score||a.word.localeCompare(b.word,'ru'));
 return scored.slice(0,Math.max(1,limit)).map(item=>item.word);
}
module.exports={wordsFromGraph,readModelWords,checkDictionary,suggestWords};
