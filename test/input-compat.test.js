const test=require('node:test'),assert=require('node:assert/strict');
const {expandTaps,holdDuration}=require('../src/game/input-compat');
test('optional held taps preserve key order and waits; default unchanged',()=>{
 const steps=[{type:'key',vk:69,wait:0},{type:'key',vk:82,wait:35},{type:'click',wait:60}];
 assert.equal(expandTaps(steps,0),steps);
 assert.deepEqual(expandTaps(steps,40),[{type:'tap-down',vk:69,wait:0},{type:'tap-up',vk:69,wait:40},{type:'tap-down',vk:82,wait:35},{type:'tap-up',vk:82,wait:40},{type:'click',wait:60}]);
 for(const x of [-1,101,NaN,'40',undefined])assert.equal(holdDuration(x),0);
});
