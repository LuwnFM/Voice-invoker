function holdDuration(value){return Number.isInteger(value)&&value>=10&&value<=100?value:0;}
function expandTaps(steps,hold){
 hold=holdDuration(hold);
 if(!hold)return steps;
 return steps.flatMap(step=>step.type==='key'?[{...step,type:'tap-down'},{...step,type:'tap-up',wait:hold}]:[step]);
}
module.exports={holdDuration,expandTaps};
