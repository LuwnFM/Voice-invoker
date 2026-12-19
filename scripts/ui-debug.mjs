import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/');
const { chromium } = require('./.probe/node_modules/playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto('file://' + process.cwd() + '/settings.html');
await page.waitForTimeout(500);
const result = await page.evaluate(() => {
  const support = document.querySelector('#supportPage');
  const report = { mainHidden: document.querySelector('#settingsPage')?.hidden, buttons: [], core: [] };
  for (const b of [...document.querySelectorAll('button')]) {
    const r = b.getBoundingClientRect();
    report.buttons.push({ id: b.id || '', width: r.width, height: r.height, hiddenAncestor: !!b.closest('[hidden]'), closedDetails: !!(b.closest('details') && !b.closest('details').open), inSupport: support ? support.contains(b) : false });
  }
  const clickTargets = ['save', 'restart', 'supportNav', 'importV3Model', 'resetHotkeys', 'refreshReport', 'repairGsi', 'pickDota', 'restartDota', 'restartVoice', 'previewSun'];
  for (const id of clickTargets) {
    const b = document.querySelector('#' + id);
    if (!b) { report.core.push({ id, error: 'missing' }); continue; }
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    report.core.push({ id, w: r.width, h: r.height, top: r.top, hit: hit ? (hit.id || hit.tagName) : null, ok: !!hit && (hit === b || b.contains(hit)), hiddenAncestor: !!b.closest('[hidden]'), support: support ? support.contains(b) : false, closedDetails: !!(b.closest('details') && !b.closest('details').open) });
  }
  return report;
});
fs.mkdirSync('audit', { recursive: true });
fs.writeFileSync('audit/ui-debug.json', JSON.stringify(result, null, 1));
await browser.close();
