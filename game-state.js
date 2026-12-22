const {readInventory} = require('./items');
const spells = new Set(require('./spells').map(spell => spell.id));

function readGameState(data, now = Date.now()) {
  const abilities = {};
  const slots = [];
  // Порядок ability0..N совпадает с порядком на панели: два слота способностей идут
  // после сфер (invoker_empty1/2, пока слот пуст)
  const keys = Object.keys(data.abilities || {}).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
  for (const k of keys) {
    const a = data.abilities[k];
    if (!a || !a.name) continue;
    const slot = parseInt(k.slice(7), 10);
    abilities[a.name] = { ...a, slot };
    if ((a.name.startsWith('invoker_empty') || spells.has(a.name)) && slots.length<2) slots.push(a.name);
  }
  return {
    at: now,
    hero: data.hero?.name || null,
    alive: data.hero?.alive === true,
    selected: typeof data.hero?.selected_unit==='boolean'?data.hero.selected_unit:null,
    scepter: data.hero?.aghanims_scepter, // undefined, если игра не сообщает
    abilities,
    slots,
    items: readInventory(data.items),
  };
}
module.exports = {readGameState};
