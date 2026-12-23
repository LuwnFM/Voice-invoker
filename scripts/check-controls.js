// Runs in a disposable settings renderer. No system actions leave this page.
async function checkControls(){
  const get=id=>document.getElementById(id);
  const seen=new Set(), calls=[];
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const delay=()=>new Promise(resolve=>setTimeout(resolve,25));
  for(let i=0;i<200 && (!get('diagnostics').children.length||!document.querySelector('[data-hotkey]'));i++)await delay();
  window.fetch=async (input,init=/** @type {RequestInit} */({}))=>{
    const route=String(input).split('?')[0];
    const data=JSON.parse(String(init.body||'{}'));
    calls.push({route,data,method:init.method||'GET'});
    if(route==='/import-config')return new Response(null,{status:204});
    if(route==='/diagnostics')return Response.json({testOnly:true,modelVersion:'fixture',
      lastTest:{transcript:'торнадо',decoder:'test',elapsed:120,at:Date.now()}});
    return Response.json({ok:true,until:Date.now()+10000,ready:true,matches:['торнадо'],
      keys:{voice:'G'},warnings:[],slotCastModes:{},voiceReady:true,voicePhase:'ready'});
  };
  async function press(id,route='',expected={}){
    const button=get(id);
    check(button&&!button.matches(':disabled'),id+' unavailable');
    calls.length=0;
    button.click();seen.add(id);
    await delay();
    if(!route)return;
    const call=calls.find(c=>c.route===route);
    check(call,id+' route '+JSON.stringify(calls.map(c=>c.route))+' '+get('status').textContent);
    check(call.method===(['/dictionary','/diagnostics'].includes(route)?'GET':'POST'),id+' method');
    for(const [key,value] of Object.entries(expected))check(call.data[key]===value,id+' '+key);
  }
  await press('showDiagnostics');
  check(get('diagnostics').closest('details').open,'diagnostic group');
  await press('refreshReport','/diagnostics');
  await press('supportNav');
  check(!get('supportPage').hidden,'support tab');
  for(const [id,path] of Object.entries({supportTelegram:'support-telegram',supportIssues:'support-issues',
    openLogs:'open-logs',copyReport:'copy-report',exportLogs:'export-logs'}))await press(id,'/'+path);
  await press('diagnosticMode','/restart-voice',{diagnosticInput:true});
  await press('resetVoiceCache','/restart-voice',{resetCache:true});
  await press('safeGraphics','/restart-voice',{safeGraphics:true});
  await press('settingsNav');
  check(!get('settingsPage').hidden,'settings tab');
  await press('refreshReport','/diagnostics');
  await press('hit');
  await press('refreshReport','/diagnostics');
  await press('miss');
  await press('clearStats');
  await press('exportConfig','/export-config');
  await press('importConfig','/import-config');
  await press('addNamedScream');
  const row=get('namedScreamThresholds').lastElementChild;
  const field=key=>/** @type {HTMLInputElement} */(row.querySelector('[data-'+key+']'));
  field('scream-name').value='item_rod_of_atos';
  field('named-scream').value='-16';
  field('item-time').value='0.7';
  await press('overlayNav');
  check(!get('overlayPage').hidden&&get('settingsPage').hidden,'overlay tab');
  for(const id of ['gamePanel','screamOverlay','gameNotices','obsEnabled','obsLive','obsAddress','hudScale','hudOpacity']){
    check(get('overlayPage').contains(get(id)),id+' on overlay tab');
  }
  check(!get('save').hidden,'save overlay');
  const scale=/** @type {HTMLInputElement} */(get('hudScale'));
  scale.value='115';
  await press('save','/config',{hudScale:115});
  const saved=calls.find(c=>c.route==='/config').data;
  check(saved.screamThresholds.item_rod_of_atos===-16&&saved.abilityHoldMs.item_rod_of_atos===700,'item scream without voice phrase');
  row.querySelector('button').click();
  await press('resetHud','/reset-hud');
  await press('unlockHud','/unlock-hud');
  check(get('unlockHud').matches(':disabled'),'HUD countdown');
  await press('settingsNav');
  check(get('overlayPage').hidden&&get('settingsPage').contains(get('screamEnabled')),'scream in settings');
  for(const [id,path] of Object.entries({repairGsi:'repair-gsi',pickDota:'pick-dota',restartDota:'restart-dota',
    restartVoice:'restart-voice',previewAbility:'preview-ability',copyLaunchFlag:'copy-launch-flag',
    importV3Model:'import-v3.1-model',wordFind:'dictionary',importBinds:'import-bindings'}))await press(id,'/'+path);
  for(const [id,selector] of [['addNamedScream','[data-scream-name]'],['addNamedItem','[data-named-item]'],['addItemMode','[data-item-override]']]){
    const count=()=>document.querySelectorAll(selector).length;
    const before=count();
    await press(id);
    check(count()===before+1,id);
    document.querySelectorAll(selector)[before].closest('.row').querySelector('button').click();
    check(count()===before,id+' remove');
  }
  await press('resetHotkeys');
  check([...document.querySelectorAll('select[data-hotkey]')].every((el,i)=>/** @type {HTMLSelectElement} */(el).value==='F'+(7+i)),'hotkeys');
  for(const mode of ['fast','accurate','frames3','']){
    /** @type {HTMLInputElement} */(document.querySelector('input[name=experimentalModel][value="'+mode+'"]')).click();
    await press('save','/config',{experimentalModel:mode,experimentalFrames:mode==='frames3'});
  }
  await press('restart','/restart');
  check(calls[0].route==='/config','save before restart');
  for(const b of document.querySelectorAll('button[id]'))check(seen.has(b.id),'untested '+b.id);
  return seen.size;
}
module.exports=checkControls;
