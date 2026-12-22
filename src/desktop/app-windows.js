const {BrowserWindow, screen}=require('electron');
const path=require('node:path');
function restrictNavigation(win){
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
}
function settingsWindow(focus){
  const settingsWin = new BrowserWindow({
    width: Math.min(980,screen.getPrimaryDisplay().workAreaSize.width), height: Math.min(880,screen.getPrimaryDisplay().workAreaSize.height), minWidth: 480, title: 'Voice Invoker — настройки',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1c1917', symbolColor: '#fff3dc', height: 44 },
    backgroundColor: '#151310', autoHideMenuBar: true, show:focus, icon: path.join(__dirname,'../../icon.png'),
  });
  if(!focus)settingsWin.once('ready-to-show',()=>settingsWin?.showInactive());
  settingsWin.setMenu(null);
  restrictNavigation(settingsWin);
  return settingsWin;
}
function gameWindow(){
  const { bounds } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    ...bounds, icon:path.join(__dirname,'../../icon.png'),
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Voice Invoke',
    webPreferences: { backgroundThrottling:false, preload:path.join(__dirname,'hud-preload.js'), contextIsolation:true, sandbox:true },
  });
  // Оверлей всегда поверх окна Dota и следует за основным дисплеем.
  const updateOverlayBounds = () => { if (!win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().bounds); };
  screen.on('display-metrics-changed', updateOverlayBounds);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  const topTimer = setInterval(() => !win.isDestroyed() && win.moveTop(), 3000);
  win.on('closed', () => { clearInterval(topTimer); screen.off('display-metrics-changed', updateOverlayBounds);
  });
  restrictNavigation(win);
  return win;
}
module.exports={settingsWindow,gameWindow};
