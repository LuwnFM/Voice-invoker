const fs = require('node:fs');
const {saveJsonAtomic} = require('../app/config-storage');

const EDIT_MS = 10000;
const unit = n => Math.max(0, Math.min(1, n));
function positionOf(value) {
  return Number.isFinite(value?.x) && Number.isFinite(value?.y)
    ? {x:unit(value.x), y:unit(value.y)} : null;
}

// Position is a fraction of the available travel, independent of resolution.
function createHudController({file, cursor, now=Date.now, timers=globalThis, notify, fault}) {
  let position = null, edit = null, sequence = 0;
  try { position = positionOf(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch (error) {if(error.code!=='ENOENT')fault(error);}
  function localPoint(win) {
    const mouse=cursor(), bounds=win.getContentBounds();
    return {x:mouse.x-bounds.x, y:mouse.y-bounds.y, width:bounds.width, height:bounds.height};
  }
  function hit(rect, point) {
    return rect && point.x>=rect.x && point.x<rect.x+rect.width &&
      point.y>=rect.y && point.y<rect.y+rect.height;
  }
  function lock() {
    if(!edit)return;
    const {win,timeout,poll,changed}=edit;
    edit=null;
    timers.clearTimeout(timeout);
    timers.clearInterval(poll);
    if(!win.isDestroyed())win.setIgnoreMouseEvents(true);
    let saved=true;
    if(changed){
      try {saveJsonAtomic(file,position);}
      catch(error){saved=false;fault(error);}
    }
    notify({position,until:0,saved});
  }
  function active(){
    if(edit && (edit.win.isDestroyed() || now()>=edit.until))lock();
    return edit;
  }
  function tick(){
    const e=active();
    if(!e)return;
    const point=localPoint(e.win);
    const capture=!!e.drag || !!hit(e.rect,point);
    if(capture!==e.capture){
      e.win.setIgnoreMouseEvents(!capture);
      e.capture=capture;
    }
    if(!e.drag)return;
    const x=unit((point.x-e.drag.x)/Math.max(1,point.width-e.rect.width));
    const y=unit((point.y-e.drag.y)/Math.max(1,point.height-e.rect.height));
    if(position?.x===x && position?.y===y)return;
    position={x,y};
    e.changed=true;
    notify({position,until:e.until,id:e.id});
  }
  function unlock(win){
    if(active())return edit.until;
    const until=now()+EDIT_MS;
    edit={win,until,id:++sequence,drag:null,rect:null,capture:false,changed:false,
      timeout:timers.setTimeout(lock,EDIT_MS),poll:timers.setInterval(tick,16)};
    notify({position,until,id:sequence});
    return until;
  }
  function pointer({id,kind,rect}){
    const e=active();
    if(!e || e.id!==id)return;
    if(kind==='end'){tick();e.drag=null;tick();return;}
    if(!rect || ![rect.x,rect.y,rect.width,rect.height].every(Number.isFinite)
      || rect.width<=0 || rect.height<=0 || rect.width>600)return;
    e.rect=rect;
    if(kind==='start'){
      const point=localPoint(e.win);
      if(hit(rect,point)) e.drag={x:point.x-rect.x,y:point.y-rect.y};
    }
    tick();
  }
  function reset(){
    lock();
    saveJsonAtomic(file,null);
    position=null;
    notify({position,until:0,saved:true});
  }
  return {reset,unlock,lock,pointer,get position(){return position;},get until(){return edit?.until||0;}};
}

module.exports={createHudController,positionOf,EDIT_MS};
