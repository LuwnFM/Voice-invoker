import fs from 'node:fs';
const log = [];
function patch(file, pairs) {
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of pairs) {
    if (!text.includes(from)) { log.push('MISSING ' + file + ': ' + from.slice(0, 70)); continue; }
    const count = text.split(from).length - 1;
    text = text.replace(from, to);
    log.push((count === 1 ? 'OK ' : 'MULTI ' + count + ' ') + file + ': ' + from.slice(0, 70));
  }
  fs.writeFileSync(file, text);
}
patch('settings.html', [
  ['<button id="resetHotkeys" type="button">', '<button id="resetHotkeys" type="button" class="control">'],
  ['<button id="importV3Model" type="button">', '<button id="importV3Model" type="button" class="control">'],
  [
    '  @media(max-width:520px){.diag-row button{max-width:calc(100% - 35px)}}\n',
    '  @media(max-width:520px){.diag-row button{max-width:calc(100% - 35px)}}\n' +
    '  .opts label:hover{box-shadow:0 0 0 1px var(--accent)}\n' +
    '  .opts button.control{padding:7px 12px;background:#05070a;border:1px solid #000;box-shadow:0 0 0 1px var(--edge)}\n' +
    '  .opts button.control:hover{box-shadow:0 0 0 1px var(--accent)}\n' +
    '  #hotkeyFields>button.control{margin-top:8px;padding:8px 12px}\n',
  ],
]);
patch('overlay.html', [
  ['    background: transparent; color: var(--text); user-select: none;', '    background: transparent; color: var(--text); user-select: none; pointer-events: none;'],
  ['    display: none; align-items: center; gap: 12px; min-width: 300px;', '    display: none; align-items: center; gap: 12px; min-width: 300px; pointer-events: none;'],
  ['    position: absolute; top: 12px; left: 12px; display: none;', '    position: absolute; top: 12px; left: 12px; display: none; pointer-events: none;'],
  ['    opacity: 0; white-space: nowrap;', '    opacity: 0; white-space: nowrap; pointer-events: none;'],
]);
patch('scripts/lifecycle-entry.js', [
  ["||!q('#previewSun')||!q('.brand-header img')?.naturalWidth", "||!q('#previewSun')||!q('#useV3Preview')||!q('#importV3Model')||!q('#v3ModelHint')||!q('.brand-header img')?.naturalWidth"],
  [
    "          const previous=q('#mic').value;",
    "          const clickable=[...document.querySelectorAll('button')].filter(b=>!support.contains(b)&&!(b.closest('details')&&!b.closest('details').open));\n" +
    "          for(const b of clickable){\n" +
    "            b.scrollIntoView({block:'center'});\n" +
    "            const r=b.getBoundingClientRect();\n" +
    "            if(r.width<=0||r.height<=0)return false;\n" +
    "            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);\n" +
    "            if(!hit||!(hit===b||b.contains(hit)))return false;\n" +
    "          }\n" +
    "          const previous=q('#mic').value;",
  ],
]);
fs.mkdirSync('audit', { recursive: true });
fs.writeFileSync('audit/patch.log', log.join('\n') + '\n');
console.log(log.join('\n'));
