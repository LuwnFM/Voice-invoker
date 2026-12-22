// Test adapter: exercise the application's normal quit and window lifecycle.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
require('../main');
if (app.hasSingleInstanceLock()) {
  const dir = process.env.VI_LIFECYCLE_DIR;
  fs.writeFileSync(path.join(dir, 'pid'), String(process.pid));
  let checking=false,checkingDictionary=false;
  const timer = setInterval(() => {
    const settings=BrowserWindow.getAllWindows().find(w=>w.isVisible()&&w.getTitle().includes('настройки'));
    if(settings){
      fs.writeFileSync(path.join(dir,'settings-'+process.pid),'visible');
      const marker=path.join(dir,'diagnostics-ui-'+process.pid);
      if(!checking&&!fs.existsSync(marker)){
        checking=true;
        settings.webContents.executeJavaScript(`(()=>{
          const fail=(step,extra)=>({ok:false,step,extra});
          try{
            const q=s=>document.querySelector(s),main=q('#settingsPage'),support=q('#supportPage'),nav=q('#supportNav');
            if(!main||!support||!nav||main.hidden||!support.hidden||document.querySelectorAll('#diagnostics .diag-row').length<7||!q('#diagSummary')||!q('#pickDota')||!q('#restartDota')||!q('#restartVoice')||!q('#previewAbility')||!q('#useV3Preview')||!q('#importV3Model')||!q('#v3ModelHint')||!q('#autorun')||!q('#manualHero')||!q('input[name=heroProfileMode]')||!q('input[name=experimentalModel]')||!q('.brand-header img')?.naturalWidth)return fail('initial',{main:!!main,support:!!support,nav:!!nav,mainHidden:main?.hidden,supportHidden:support?.hidden,rows:document.querySelectorAll('#diagnostics .diag-row').length,diagSummary:!!q('#diagSummary'),pick:!!q('#pickDota'),restartDota:!!q('#restartDota'),restartVoice:!!q('#restartVoice'),previewSun:!!q('#previewAbility'),useV3Preview:!!q('#useV3Preview'),importV3Model:!!q('#importV3Model'),v3ModelHint:!!q('#v3ModelHint'),autorun:!!q('#autorun'),manualHero:!!q('#manualHero'),heroProfileMode:!!q('input[name=heroProfileMode]'),experimentalModel:!!q('input[name=experimentalModel]'),img:q('.brand-header img')?.naturalWidth});
            const ids=['copyReport','exportLogs','openLogs','supportTelegram','supportIssues','resetVoiceCache','safeGraphics'];
            if(!ids.every(id=>document.querySelectorAll('#'+id).length===1&&support.contains(q('#'+id))))return fail('support-ids');
            if(!(q('#supportTelegram').compareDocumentPosition(q('#supportIssues'))&Node.DOCUMENT_POSITION_FOLLOWING))return fail('support-order');
            const allowedHidden=['refreshReport','repairGsi','pickDota','restartDota','restartVoice','previewAbility'];
            for(const b of [...document.querySelectorAll('button')]){
              if(support.contains(b)||b.closest('details')||!b.hidden)continue;
              if(!allowedHidden.includes(b.id))return fail('unexpected-hidden',b.id||b.textContent.trim().slice(0,30));
            }
            for(const section of main.querySelectorAll('details.group'))section.open=true;
            const visible=[...document.querySelectorAll('button')].filter(b=>!support.contains(b)&&!b.hidden&&!(b.closest('details')&&!b.closest('details').open)&&b.getClientRects().length>0);
            if(visible.length<10)return fail('too-few-visible',visible.length);
            const hits=[];
            for(const b of visible){
              b.scrollIntoView({block:'center'});
              const r=b.getBoundingClientRect();
              if(r.width<=0||r.height<=0)return fail('zero',{id:b.id,width:r.width,height:r.height});
              const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
              const ok=!!hit&&(hit===b||b.contains(hit));
              hits.push((b.id||b.textContent.trim().slice(0,20))+':'+ok+':'+(hit?hit.id||hit.tagName:'null'));
              if(!ok)return fail('hit',{id:b.id,hit:hit?hit.id||hit.tagName:null,hits});
            }
            const previous=q('#mic').value;
            nav.click();
            const opened=main.hidden&&!support.hidden&&q('#save').hidden&&q('#restart').hidden&&nav.getAttribute('aria-pressed')==='true';
            q('#settingsNav').click();
            const closed=!main.hidden&&support.hidden&&!q('#save').hidden&&!q('#restart').hidden&&q('#mic').value===previous&&nav.getAttribute('aria-pressed')==='false';
            return {ok:opened&&closed,hits};
          }catch(e){return fail('exception',String(e&&e.stack||e));}
        })()`).then(result=>{if(result&&result.ok)fs.writeFileSync(marker,'ready');}).catch(()=>{}).finally(()=>{checking=false;});
      }
      const request=path.join(dir,'check-hud-'+process.pid);
      if(fs.existsSync(request)){
        fs.unlinkSync(request);
        const overlay=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/overlay.html?voice=1'));
        const check=async()=>{
          if(!overlay)throw Error('Missing game overlay');
          const controls=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
          try{
            await controls.loadURL(settings.webContents.getURL());
            const count=await controls.webContents.executeJavaScript('('+require('./check-controls').toString()+')()');
            if(count<27)throw Error('Missing controls');
          }finally{controls.destroy();}
          // Never replace a developer's personal clipboard on a local run.
          if(process.env.VI_CHECK_CLIPBOARD==='1'){
            await settings.webContents.executeJavaScript(`(async()=>{
              await fetch('/gsi',{method:'POST',body:JSON.stringify({auth:{token:'PRIVATE_TEST_VALUE'}})});
              document.querySelector('#supportNav').click();
              document.querySelector('#copyReport').click();
              document.querySelector('#settingsNav').click();
            })()`);
            const limit=Date.now()+5000;
            while(true){
              const report=await require('electron').clipboard.readText();
              if(report.includes('GSI_AUTH_REJECTED') && report.includes('== Диагностика ==')){
                if(report.includes('PRIVATE_TEST_VALUE')||report.includes('Original worker error'))throw Error('Raw data in support report');
                break;
              }
              if(Date.now()>limit)throw Error('Support report missing from clipboard');
              await new Promise(resolve=>setTimeout(resolve,100));
            }
          }
          await settings.webContents.executeJavaScript("document.querySelector('#unlockHud').click()");
          for(const expected of [true,false]){
            const until=Date.now()+(expected?3500:12000);
            while(true){
              const editing=await overlay.webContents.executeJavaScript("!!document.querySelector('#mic.editing')?.getClientRects().length");
              const disabled=await settings.webContents.executeJavaScript("document.querySelector('#unlockHud').disabled");
              if(editing===expected&&disabled===expected)break;
              if(Date.now()>until)throw Error('HUD state '+JSON.stringify({editing,disabled,expected}));
              await new Promise(resolve=>setTimeout(resolve,100));
            }
          }
        };
        const finish=value=>fs.writeFileSync(request+'.result',value);
        check().then(()=>finish('ok')).catch(e=>finish(String(e)));
      }
      const dictionaryMarker=path.join(dir,'dictionary-ui-'+process.pid);
      if(!checkingDictionary&&!fs.existsSync(dictionaryMarker)){
        checkingDictionary=true;
        settings.webContents.executeJavaScript(`(async()=>{
          const spell=document.querySelector('#phrases input[placeholder="Новая фраза"]');
          const item=document.querySelector('[data-item-phrase]');
          if(!spell||!item)return false;
          const spellFeedback=spell.closest('details').querySelector('[data-dictionary]');
          const itemFeedback=item.closest('details').querySelector('[data-dictionary]');
          const add=spell.parentElement.querySelector('button');
          const original=item.value;
          const type=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
          const until=async predicate=>{for(let i=0;i<60;i++){if(predicate())return true;await new Promise(r=>setTimeout(r,100));}return false;};
          try{
            type(spell,'ураган');type(item,'буря');
            if(!await until(()=>spellFeedback.classList.contains('good')&&itemFeedback.classList.contains('good')&&!add.disabled))return false;
            type(spell,'несуществующеесловоxyz');type(item,'буря\\nнесуществующеесловоxyz');
            return await until(()=>spellFeedback.classList.contains('bad')&&itemFeedback.classList.contains('bad')&&add.disabled);
          }finally{type(spell,'');type(item,original);}
        })()`).then(ok=>{if(ok)fs.writeFileSync(dictionaryMarker,'ready');}).catch(()=>{}).finally(()=>{checkingDictionary=false;});
      }
    }
    if (fs.existsSync(path.join(dir, 'quit-'+process.pid))) {
      clearInterval(timer);
      app.quit();
    }
  }, 100);
}
