// APIs provided at runtime by phrase-parser.js, vosk-browser and AudioWorklet.
declare const createPhraseParser: (grammar: string[]) => (text: string) => string[];
declare const displayTranscript: (text:string,profile:unknown)=>string;
declare const recognitionGrammar: (grammar: string[]) => string[];
declare const createRecognitionGate: (parse:(text:string)=>string[]) => {read(text:string,finalized:boolean):string[];reset():void};
declare const Vosk: typeof import('vosk-browser');
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name:string, processor:typeof AudioWorkletProcessor):void;

declare function createScreamDetector(options?: {minDb?:number;holdMs?:number;rearmMs?:number;thresholds?:number[];holdByDb?:Record<string,number>}): {push(samples:Float32Array,rate:number):number|null;readonly targetMs:number;readonly heldMs:number;reset():void};

declare function createScreamScale(values:number[]):{
  levels:number[];max:number;min:number;position(db:number):string;colors:string[];
};

interface Window {
  hudBridge?: {
    pointer(data:object):void;
    meter(data:object):void;
    onEdit(handler:(data:{position:{x:number,y:number}|null,until:number,id?:number,saved?:boolean})=>void):void;
  };
}
