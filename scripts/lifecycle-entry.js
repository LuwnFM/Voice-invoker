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
          const q=s=>document.querySelector(s),main=q('#settingsPage'),support=q('#supportPage'),nav=q('#supportNav');
          if(!main||!support||!nav||main.hidden||!support.hidden||document.querySelectorAll('#diagnostics .diag-row').length<7||!q('#diagSummary')||!q('#pickDota')||!q('#restartDota')||!q('#restartVoice')||!q('#previewSun')||!q('#useV3Preview')||!q('#importV3Model')||!q('#v3ModelHint')||!q('.brand-header img')?.naturalWidth)return false;
          const ids=['copyReport','exportLogs','openLogs','supportTelegram','supportIssues','resetVoiceCache','safeGraphics'];
          if(!ids.every(id=>document.querySelectorAll('#'+id).length===1&&support.contains(q('#'+id))))return false;
          if(!(q('#supportTelegram').compareDocumentPosition(q('#supportIssues'))&Node.DOCUMENT_POSITION_FOLLOWING))return false;
          const clickTargets=['save','restart','supportNav','importV3Model','resetHotkeys','refreshReport','repairGsi','pickDota','restartDota','restartVoice','previewSun'];
          for(const id of clickTargets){
            const b=q('#'+id);
            if(!b)return false;
            b.scrollIntoView({block:'center'});
            const r=b.getBoundingClientRect();
            if(r.width<=0||r.height<=0)return false;
            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            if(!hit||!(hit===b||b.contains(hit)))return false;
          }
          const previous=q('#mic').value;
          nav.click();
          const opened=main.hidden&&!support.hidden&&q('#save').hidden&&q('#restart').hidden&&nav.getAttribute('aria-expanded')==='true';
          nav.click();
          return opened&&!main.hidden&&support.hidden&&!q('#save').hidden&&!q('#restart').hidden&&q('#mic').value===previous&&nav.getAttribute('aria-expanded')==='false';
        })()`).then(ok=>{if(ok)fs.writeFileSync(marker,'ready');}).catch(()=>{}).finally(()=>{checking=false;});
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
