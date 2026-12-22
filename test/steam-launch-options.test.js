const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {planLaunchOptions,planVdf,reconcileLaunchOptions}=require('../src/game/steam-launch-options');
const vdf=value=>'"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "570" { "LaunchOptions" '+JSON.stringify(value)+' } "730" { "LaunchOptions" "-fullscreen -novid" } } } } } }';
test('conflicting display flags and duplicates replaced; other options preserved',()=>{
 const p=planLaunchOptions('-novid -fullscreen -SW -windowed -border -language "russian" +fps_max 120');
 assert.equal(p.conflict,true);assert.equal(p.normalized,'-novid -language "russian" +fps_max 120 -gamestateintegration -windowed -noborder');
 assert.equal(planLaunchOptions(p.normalized).conflict,false);assert.equal(planLaunchOptions(p.normalized).complete,true);
 assert.equal(planLaunchOptions('-novid').conflict,false);
 assert.throws(()=>planLaunchOptions('wrapper %command% -fullscreen'),/CUSTOM_COMMAND/);
 assert.throws(()=>planLaunchOptions('-language "russian'),/UNCLOSED_QUOTE/);
});
test('VDF patch changes only Dota scalar, preserves encoding, rejects duplicate target',()=>{
 const original=vdf('-fullscreen -language "russian"');
 const patched=planVdf(Buffer.from(original));
 assert.equal(patched.bytes.toString(),vdf('-language "russian" -gamestateintegration -windowed -noborder'));
 const wide=Buffer.concat([Buffer.from([255,254]),Buffer.from(original,'utf16le')]);
 const result=planVdf(wide);assert.deepEqual(result.bytes.subarray(0,2),wide.subarray(0,2));
 assert.equal(result.bytes.subarray(2).toString('utf16le'),patched.bytes.toString());
 assert.throws(()=>planVdf(Buffer.from(original.replace('"570" {','"570" {} "570" {'))),/AMBIGUOUS/);
 assert.throws(()=>planVdf(Buffer.from(original.replace('"LaunchOptions"','"LaunchOptions" "-novid" "LaunchOptions"'))),/AMBIGUOUS/);
});
test('offline update creates verified backup, running Steam refuses conflicting write',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vi-steam-options-'));
 try{
  const steam=path.join(root,'steam'),data=path.join(root,'data'),file=path.join(steam,'userdata','12','config','localconfig.vdf');
  fs.mkdirSync(path.dirname(file),{recursive:true});const original=Buffer.from(vdf('-fullscreen -novid'));fs.writeFileSync(file,original);
  const opts={active:'12',choose:()=> '12',running:()=>true};
  assert.throws(()=>reconcileLaunchOptions(steam,data,opts),/EXIT_REQUIRED/);assert.deepEqual(fs.readFileSync(file),original);
  assert.equal(fs.existsSync(data),false);
  assert.equal(reconcileLaunchOptions(steam,data,{...opts,running:()=>false}),'updated');
  const backupDir=path.join(data,'steam-launch-backups');assert.deepEqual(fs.readFileSync(path.join(backupDir,fs.readdirSync(backupDir)[0])),original);
  assert.equal(reconcileLaunchOptions(steam,data,opts),'unchanged');
  assert.equal(reconcileLaunchOptions(steam,data,{...opts,choose:()=>null}),'account-unknown');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('missing launch scalar can be inserted without altering other games; unchanged options stay unchanged',()=>{
 const original=vdf('-novid').replace('"LaunchOptions" "-novid"','"LastPlayed" "12"');
 const patched=planVdf(Buffer.from(original));
 assert.ok(patched.bytes.toString().includes('"LastPlayed" "12"'));
 assert.ok(patched.bytes.toString().includes('"730" { "LaunchOptions" "-fullscreen -novid" }'));
 assert.ok(planVdf(patched.bytes).bytes.equals(patched.bytes));
 const wide=Buffer.concat([Buffer.from([254,255]),Buffer.from(vdf('-fullscreen'),'utf16le').swap16()]);
 const fixed=planVdf(wide);
 assert.deepEqual(fixed.bytes.subarray(0,2),wide.subarray(0,2));
 assert.equal(Buffer.from(fixed.bytes.subarray(2)).swap16().toString('utf16le'),vdf('-gamestateintegration -windowed -noborder'));
});
