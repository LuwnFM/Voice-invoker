const path = require('node:path');
const { prepareExpandedModel } = require('../src/voice/model-selection');
const { downloadModel } = require('../src/voice/v31-model');
(async () => {
  const dir = path.resolve(process.argv[2] || 'model');
  const v2 = await prepareExpandedModel(dir, true, { log: console.log });
  if (!v2.active) throw new Error('V2: ' + v2.reason);
  console.log('Verified V2:', v2.file);
  const v3 = await downloadModel(dir, true, { log: console.log });
  if (!v3.active) throw new Error('V3.1: ' + v3.reason);
  console.log('Verified V3.1:', v3.file);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
