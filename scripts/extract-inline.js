const fs=require('node:fs');const path=require('node:path');
const dir=path.join(__dirname,'..','.quality-html');fs.mkdirSync(dir,{recursive:true});
for(const f of ['settings.html','overlay.html']){
 const content=fs.readFileSync(path.join(__dirname,'..','ui',f),'utf8');
 for(const match of content.matchAll(/(?:src|href)="\/([a-z-]+(?:-ui\.js|\.css))"/g)){
   if(!fs.existsSync(path.join(dir,'..','ui',match[1])))throw Error('Missing UI file '+match[1]);
 }
 const scripts=[...content.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(x=>x.trim());
 fs.writeFileSync(path.join(dir,f+'.js'),scripts.join('\n'));
}
