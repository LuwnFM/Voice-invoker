const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {selectPreview,importPreview}=require('../v3-preview-model');
test('V3 preview is opt-in and accepts only exact verified bytes',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-v3-test-'));
 try{
   const bytes=Buffer.from('test model'), source=path.join(dir,'source'), data=path.join(dir,'profile');
   const expected={filename:'preview.tar.gz',size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
   fs.writeFileSync(source,bytes);
   assert.equal(selectPreview(data,true,expected).active,false);
   const target=importPreview(source,data,expected);
   assert.equal(selectPreview(data,false,expected).active,false);
   assert.equal(selectPreview(data,true,expected).active,true);
   fs.writeFileSync(source,Buffer.alloc(bytes.length,0));
   assert.throws(()=>importPreview(source,data,expected),/SHA-256/);
   assert.deepEqual(fs.readFileSync(target),bytes);
   fs.writeFileSync(target,Buffer.alloc(bytes.length,0));
   assert.equal(selectPreview(data,true,expected).active,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
