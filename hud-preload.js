// Expose only the two display operations to the local game renderer.
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('hudBridge',{
  pointer: data=>ipcRenderer.send('hud-pointer',data),
  meter: data=>ipcRenderer.send('hud-meter',data),
  onEdit: handler=>{ipcRenderer.on('hud-edit',(_event,data)=>handler(data));},
});
