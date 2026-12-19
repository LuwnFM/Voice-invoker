/* Independent two-level acoustic candidate detector. Preview only. */
(function(root) {
  'use strict';
  function createScreamDetector({ minDb=-26, quietMaxDb=-17, loudMinDb=-9, quietHoldMs=250, loudHoldMs=450, rearmMs=300 } = {}) {
    if(![minDb,quietMaxDb,loudMinDb,quietHoldMs,loudHoldMs,rearmMs].every(Number.isFinite)||minDb>=quietMaxDb||quietMaxDb>=loudMinDb||loudMinDb>0||Math.min(quietHoldMs,loudHoldMs,rearmMs)<=0)throw Error('Invalid scream thresholds');
    let zone=null, held=0, silence=0, latched=false, floor=0, ceiling=0;
    function reset(){zone=null;held=0;silence=0;latched=false;floor=0;ceiling=0;}
    function push(samples,rate){
      if(!samples.length||!Number.isFinite(rate)||rate<8000)return null;
      let sum=0,crosses=0;
      for(let i=0;i<samples.length;i++){
        const x=samples[i];if(!Number.isFinite(x)){reset();return null;}
        sum+=x*x;
        if(i&&(x>=0)!==(samples[i-1]>=0))crosses++;
      }
      const ms=samples.length*1000/rate,db=10*Math.log10(Math.max(sum/samples.length,1e-12));
      const freq=crosses*rate/(2*samples.length);
      // Verify an approximate repeating waveform near the measured fundamental.
      let voiced=false;
      if(db>=minDb&&freq>=90&&freq<=1500){
        const period=rate/freq;
        for(const proportion of [0.9,0.95,1,1.05,1.1]){
          const lag=Math.round(period*proportion);let cross=0,a2=0,b2=0;
          if(lag<2||lag>=samples.length/2)continue;
          for(let i=lag;i<samples.length;i+=3){const a=samples[i],b=samples[i-lag];cross+=a*b;a2+=a*a;b2+=b*b;}
          if(cross>0.72*Math.sqrt(a2*b2)){voiced=true;break;}
        }
      }
      if(!voiced){
        zone=null;held=0;
        if(db<minDb){silence+=ms;if(silence>=rearmMs)latched=false;}else silence=0;
        return null;
      }
      silence=0;
      if(latched)return null;
      const next=db>=loudMinDb?'loud':db<=quietMaxDb?'quiet':null;
      if(!next){zone=null;held=0;return null;}
      if(next!==zone){zone=next;held=0;floor=ceiling=db;}
      floor=Math.min(floor,db);ceiling=Math.max(ceiling,db);
      if(next==='quiet'&&ceiling-floor>2.5){held=0;floor=ceiling=db;}
      held+=ms;
      if(held<(next==='loud'?loudHoldMs:quietHoldMs))return null;
      latched=true;return next;
    }
    return {push,reset};
  }
  if(typeof module!=='undefined')module.exports={createScreamDetector};
  else Object.assign(root,{createScreamDetector});
})(globalThis);
