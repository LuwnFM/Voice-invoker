// Keep only classified failures. Error messages, stacks and log lines can contain
// usernames, credentials, device names, game chat and recognized speech.
const stages=new Map(Object.entries({
  'model-create':'Не удалось создать модель распознавания',
  'model':'Не удалось загрузить модель',
  'microphone':'Не удалось открыть микрофон',
  'audio':'Ошибка обработки звука',
  'grammar':'Не удалось загрузить словарь команд',
  'download-v3':'Ошибка загрузки V3.1',
  'download-v2':'Ошибка загрузки V2',
  'experimental-fallback':'Не удалось применить декодер, загружена обычная модель',
  'authenticate':'Dota прислала неверный токен GSI',
  'repair':'Не удалось восстановить GSI',
  'renderer-exit':'Процесс оверлея завершился',
  'renderer-response':'Оверлей не отвечает',
  'position':'Ошибка чтения или записи позиции панели',
  'request':'Ошибка локального запроса',
  'cast':'Не удалось отправить нажатия',
  'hook-worker':'Сбой обработчика клавиатуры',
  'restart':'Не удалось перезапустить распознавание',
  'listen-rejected-focus':'При нажатии клавиши прослушивания Dota была не в фокусе',
  'listen-rejected-chat':'Открыт текстовый чат',
  'listen-rejected-modifier':'Зажат Ctrl или Alt',
  'listen-rejected-disabled':'Голосовое управление выключено',
}));
const components=new Set('settings input overlay gsi http voice vosk app bindings model support electron autorun'.split(' '));
const codes=new Set('EACCES EPERM ENOENT ECONNREFUSED ENOSPC EADDRINUSE ETIMEDOUT VOICE_WATCHDOG OVERLAY_TIMEOUT GSI_AUTH_REJECTED NotAllowedError NotFoundError NotReadableError busy focus chat disabled voice-not-ready input-not-ready input-error'.split(' '));

function createIssueHistory(){
  const records=[];
  return {
    add(component,stage,error={},context={}){
      if(context.stale)return;
      const area=components.has(component)?component:'app';
      const reason=stages.get(stage)||'Ошибка компонента';
      const code=[error?.code,error?.name,error?.win32Error,context.httpStatus].find(v=>Number.isSafeInteger(v)||codes.has(v));
      const text=area+' · '+reason+(code===undefined?'':' ('+code+')');
      const time=new Date().toISOString();
      const last=records[0];
      if(last?.text===text){last.time=time;last.count++;return;}
      records.unshift({text,time,count:1});
      if(records.length>10)records.pop();
    },
    lines(){return records.map(({time,text,count})=>time+'  '+text+(count>1?' ×'+count:''));},
  };
}
function currentIssues(d){
  const issues=[];
  if(d.running===false)issues.push('Dota 2 не запущена.');
  if(d.inputRights?.appElevated===true)issues.push('Voice Invoker запущен от администратора.');
  if(d.inputRights?.dotaElevated===true)issues.push('Dota 2 запущена от администратора.');
  if(d.gsiRejected)issues.push('Данные GSI отклонены.');
  else if(d.running && (d.gsiAgeMs==null || d.gsiAgeMs>=5000))issues.push('Нет свежих данных GSI. В меню это нормально.');
  if(d.voiceFailed)issues.push('Распознавание не запустилось.');
  if(d.hookFailed)issues.push('Не удалось подключить обработчик клавиатуры.');
  if(d.configInvalid)issues.push('Не удалось прочитать настройки.');
  if(d.lastCastStatus==='refused')issues.push('Последний каст отклонён. Проверь доступность действия и данные игры.');
  if(d.lastCastStatus==='failed')issues.push('Последний каст не выполнен.');
  return issues;
}
module.exports={createIssueHistory,currentIssues};
