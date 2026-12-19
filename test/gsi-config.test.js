const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {installIntegration,uninstallIntegration,targetFor}=require('../gsi-setup');
const root=path.join(__dirname,'..');

test('GSI config declares host, auth token, heartbeat and required data blocks',()=>{
  const cfg=fs.readFileSync(path.join(root,'gamestate_integration_voice_invoke.cfg'),'utf8');
  assert.match(cfg,/"uri"\s+"http:\/\/127\.0\.0\.1:3055\/gsi"/);
  assert.match(cfg,/"timeout"\s+"5\.0"/);
  assert.match(cfg,/"heartbeat"\s+"2\.0"/);
  for(const field of ['map','hero','player','abilities','items'])assert.match(cfg,new RegExp('"'+field+'"\\s+"1"'));
  assert.match(cfg,/"auth"\s*\{[\s\S]*"token"\s+"voice_invoke"/);
});

test('installed GSI config keeps data blocks for custom port/token and restores original',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vi-gsi-cfg-'));
  try{
    const appRoot=path.join(tmp,'app'),dataDir=path.join(tmp,'data'),dota=path.join(tmp,'Dota');
    fs.mkdirSync(appRoot,{recursive:true});
    fs.copyFileSync(path.join(root,'gamestate_integration_voice_invoke.cfg'),path.join(appRoot,'gamestate_integration_voice_invoke.cfg'));
    fs.mkdirSync(path.join(dota,'game','bin','win64'),{recursive:true});
    fs.writeFileSync(path.join(dota,'game','bin','win64','dota2.exe'),'fixture');
    const target=targetFor(dota);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,'original');
    const result=installIntegration(appRoot,dota,{port:3060,authToken:'custom_token'},dataDir);
    assert.equal(result.changed,true);
    const installed=fs.readFileSync(target,'utf8');
    assert.match(installed,/"uri"\s+"http:\/\/127\.0\.0\.1:3060\/gsi"/);
    assert.match(installed,/"token"\s+"custom_token"/);
    for(const field of ['map','hero','player','abilities','items'])assert.match(installed,new RegExp('"'+field+'"\\s+"1"'));
    uninstallIntegration(appRoot);
    assert.equal(fs.readFileSync(target,'utf8'),'original');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
