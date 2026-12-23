const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

// Write beside the destination, then replace it atomically. A failed write must
// never truncate the last valid configuration or leave an incomplete JSON file.
function saveTextAtomic(file, text) {
  const temp = file + '.' + randomUUID() + '.tmp';
  let created = false;
  try {
    const fd = fs.openSync(temp, 'wx');
    created = true;
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } finally {
    if (created) fs.rmSync(temp, { force: true });
  }
}
function saveJsonAtomic(file, value) {
  saveTextAtomic(file, JSON.stringify(value, null, 2) + '\n');
}
// Portable preferences exclude machine paths, credentials, autorun and diagnostic flags.
const portableKeys = new Set((
  'keys hotkeys voiceChatKey castMode listen blockKeys customSpellPhrases disabledPhrases '+
  'phraseLabels customHeroPhrases disabledHeroPhrases itemPhrases namedItemPhrases slotCastModes itemCastModes '+
  'heroProfileMode manualHero selectHeroBeforeCast screamEnabled screamThresholds screamStartDb '+
  'abilityHoldMs screamHoldMs screamOverlay gamePanel gameNotices obsEnabled obsLive hudScale hudOpacity confidence'
).split(' '));
function portableSettings(settings){
  return Object.fromEntries(Object.entries(settings).filter(([key])=>portableKeys.has(key)));
}
function readPreferences(file){
  if(fs.statSync(file).size>2*1024*1024)throw Error('Слишком большой файл настроек');
  const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(data?.format!=='VoiceInvoker/1'||!data.settings||Array.isArray(data.settings)||typeof data.settings!=='object')
    throw Error('Выбери файл, созданный кнопкой «Экспорт»');
  const settings=portableSettings(data.settings);
  if(!Object.keys(settings).length)throw Error('Файл настроек пуст');
  return settings;
}
module.exports = { saveJsonAtomic, saveTextAtomic, portableSettings, readPreferences };
