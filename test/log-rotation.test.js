const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const test=require('node:test');
const {rotateRunLog}=require('../src/app/log-rotation');

test('rolls four previous runs into a single readable history and migrates legacy logs',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-run-logs-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const current=path.join(dir,'log.txt');
 const previous=path.join(dir,'log.previous.txt');
 const legacy=path.join(dir,'log.previous2.txt');
 fs.writeFileSync(legacy,'RUN 1\r\nПервая ошибка без обрезки');
 fs.writeFileSync(previous,'RUN 2\n');
 fs.writeFileSync(current,'RUN 3\n');
 const history=()=>fs.readFileSync(previous,'utf8');
 const order=()=>[...history().matchAll(/^RUN (\d+)/gm)].map(match=>Number(match[1]));
 rotateRunLog(dir);
 assert.deepEqual(order(),[3,2,1]);
 assert.ok(history().includes('RUN 1\r\nПервая ошибка без обрезки'));
 assert.equal(fs.existsSync(legacy),false);
 assert.equal(fs.readFileSync(current,'utf8'),'');
 rotateRunLog(dir);
 assert.deepEqual(order(),[3,2,1]);
 for(const run of [4,5,6]){
  fs.writeFileSync(current,`RUN ${run}\n`);
  rotateRunLog(dir);
 }
 assert.deepEqual(order(),[6,5,4,3]);
 assert.equal(fs.readFileSync(current,'utf8'),'');
});

test('a failed archive update leaves the current log intact',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vi-run-logs-error-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const current=path.join(dir,'log.txt');
 fs.writeFileSync(current,'Current error\n');
 fs.mkdirSync(path.join(dir,'log.previous.txt'));
 assert.throws(()=>rotateRunLog(dir));
 assert.equal(fs.readFileSync(current,'utf8'),'Current error\n');
});
