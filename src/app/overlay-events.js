// OBS gets display data only. No raw samples, command input or speech model.
function createOverlayEvents(){
  const clients=new Map();
  function send(res,data){
    if(!res.destroyed&&!res.writableEnded)res.write('data: '+JSON.stringify(data)+'\n\n');
  }
  function sendState(res,obs,msg){
    if(!obs)return send(res,msg);
    if(!msg.display.obsEnabled)return send(res,{event:'hidden',state:{},display:msg.display});
    const p=msg.heroProfile;
    const profile=p && {revision:p.revision,mode:p.mode,speechReady:p.speechReady,scream:p.scream,screamReady:p.screamReady,
      screamEnabled:p.screamEnabled,screamStartDb:p.screamStartDb,screamTimers:p.screamTimers,
      screamThresholds:p.screamThresholds};
    send(res,{...msg,heroProfile:profile});
  }
  return {
    add(res,obs,msg){
      clients.set(res,obs);
      res.once('close',()=>clients.delete(res));
      if(msg)sendState(res,obs,msg);
    },
    publish(msg){for(const [res,obs] of clients)sendState(res,obs,msg);},
    meter(data,config){
      if(!config.obsEnabled || !config.obsLive || !Number.isFinite(data?.db))return;
      const frame={db:Math.min(0,Math.max(-120,data.db)),text:String(data.text||'').slice(-400),
        elapsed:Math.max(0,Number(data.elapsed)||0),target:Math.max(100,Number(data.target)||500)};
      for(const [res,obs] of clients){
        if(obs&&!res.writableNeedDrain&&!res.destroyed)res.write('event: meter\ndata: '+JSON.stringify(frame)+'\n\n');
      }
    },
    ping(){for(const res of clients.keys())if(!res.writableNeedDrain)res.write(': ping\n\n');},
    close(){for(const res of clients.keys())res.end();clients.clear();},
  };
}
module.exports={createOverlayEvents};
