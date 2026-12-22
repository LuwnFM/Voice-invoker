// Application shortcuts are independent of Steam's game bindings.
const DEFAULT_HOTKEYS=Object.freeze({toggle:'F7',quit:'F8',settings:'F9',normal:'F10',fast:'F11',turbo:'F12'});
const LABELS={toggle:'вкл/выкл',quit:'выход',settings:'настройки',normal:'обычный режим',fast:'ускоренный',turbo:'турбо'};
function validateHotkeys(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Некорректные горячие клавиши');
 const result={...DEFAULT_HOTKEYS};
 for(const name of Object.keys(DEFAULT_HOTKEYS)){
  if(!Object.hasOwn(value,name))continue;
  const key=value[name];
  if(typeof key!=='string'||!/^F(?:[1-9]|1[0-2])$/.test(key))throw Error('Горячая клавиша: выбери F1–F12');
  result[name]=key;
 }
 if(new Set(Object.values(result)).size!==6)throw Error('Горячие клавиши должны быть разными');
 return result;
}
function effectiveHotkeys(value){try{return validateHotkeys(value??{});}catch{return {...DEFAULT_HOTKEYS};}}
function describeHotkeys(value){return Object.entries(effectiveHotkeys(value)).map(([name,key])=>'Ctrl+Shift+'+key+' — '+LABELS[name]).join(', ');}
module.exports={DEFAULT_HOTKEYS,validateHotkeys,effectiveHotkeys,describeHotkeys};
