const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const manifest=require('./model-manifest-v3-preview.json');
/** @param {string} file @param {{filename:string,size:number,sha256:string}} [expected] */
function verifyPreview(file,expected=manifest){
  try{
    const stat=fs.statSync(file);
    if(!stat.isFile()||stat.size!==expected.size)return false;
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')===expected.sha256;
  }catch{return false;}
}
/** @param {string} dir @param {boolean} enabled @param {{filename:string,size:number,sha256:string}} [expected] */
function selectPreview(dir,enabled,expected=manifest){
  const file=path.join(dir,expected.filename);
  return {file,active:enabled===true&&verifyPreview(file,expected),reason:enabled===true?'V3 preview verification':'V3 preview disabled'};
}
/** @param {string} source @param {string} dir @param {{filename:string,size:number,sha256:string}} [expected] */
function importPreview(source,dir,expected=manifest){
  // Read once, validate exactly the bytes to be stored, then use an atomic rename.
  const stat=fs.statSync(source);
  if(!stat.isFile()||stat.size!==expected.size)throw Error('Размер архива не соответствует V3 preview');
  const bytes=fs.readFileSync(source);
  if(bytes.length!==expected.size||crypto.createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw Error('SHA-256 архива не соответствует V3 preview');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,expected.filename);
  if(verifyPreview(file,expected))return file;
  const temp=file+'.'+crypto.randomUUID()+'.part';
  try{fs.writeFileSync(temp,bytes,{flag:'wx'});fs.renameSync(temp,file);}
  finally{fs.rmSync(temp,{force:true});}
  return file;
}
module.exports={selectPreview,importPreview,verifyPreview,manifest};
