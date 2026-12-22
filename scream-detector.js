/* Independent acoustic scream detector. Emits the sustained level (dB) of a sustained voiced scream. */
(function(root) {
  'use strict';
  /** @param {number[]} values */
  function createScreamScale(values){
    const levels=[...new Set(values.filter(Number.isFinite))].sort((a,b)=>a-b);
    const max=levels.at(-1)??0;
    // Keep room for quiet input even when the only action is set to -60 dB.
    const min=Math.min(-60,(levels[0]??0)-6);
    const position=db=>Math.max(0,Math.min(1,(db-min)/(max-min)))*100+'%';
    const colors=levels.map((_,i)=>{
      const t=levels.length===1?1:i/(levels.length-1);
      const hue=t<0.5?195-300*t:45-84*(t-0.5);
      return 'hsl('+hue+' 92% 70%)';
    });
    return {levels,max,min,position,colors};
  }

  function createScreamDetector({ minDb=-26, holdMs=500, rearmMs=300, thresholds=[], holdByDb={} } = {}) {
    if(![minDb,holdMs,rearmMs].every(Number.isFinite)||minDb<-60||minDb>0||holdMs<=0||rearmMs<=0)throw Error('Invalid scream thresholds');
    const levels = [...new Set(thresholds)].filter(Number.isFinite).sort((a,b)=>b-a);
    const durations = levels.map(()=>0);
    const targets=levels.map(db=>Number.isFinite(holdByDb[db])?Math.max(100,holdByDb[db]):holdMs);
    let active=-1;
    const target=()=>targets[active]??targets.at(-1)??holdMs;
    let held=0, silence=0, latched=false, floor=Infinity;
    function reset(){active=-1;held=0;silence=0;latched=false;floor=Infinity;durations.fill(0);}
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
        if(!latched)active=-1;
        held=0;floor=Infinity;durations.fill(0);
        if(db<minDb){silence+=ms;if(silence>=rearmMs){latched=false;active=-1;}}else silence=0;
        return null;
      }
      silence=0;
      if(latched)return null;
      // Each threshold needs a continuous hold. A peak cannot upgrade a quieter cast.
      if(levels.length){
        // The loudest current zone owns the timer, even if a lower one is faster.
        active=levels.findIndex(level=>db>=level);
        for(let i=0;i<levels.length;i++)durations[i]=db>=levels[i]?durations[i]+ms:0;
        if(active>=0 && durations[active]>=target()){
          latched=true;
          return levels[active];
        }
        return null;
      }
      held+=ms;
      floor=Math.min(floor,db);
      if(held<holdMs)return null;
      latched=true;
      return Math.round(floor*10)/10;
    }
    return {push,reset,get targetMs(){return target();},get heldMs(){
      return latched ? target() : (durations[active] ?? held);
    }};
  }
  if(typeof module!=='undefined')module.exports={createScreamDetector,createScreamScale};
  else Object.assign(root,{createScreamDetector,createScreamScale});
})(globalThis);
