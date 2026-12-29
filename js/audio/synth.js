import { hz } from './math.js';
import { delaySeconds } from './score.js';

// Four synthesized voices, independent dry/effect routes, stereo output.
export class Instrument {
 constructor(context){
  this.ctx=context;
  this.sources={auto:new Set(),hand:new Set()};
  this.master=this.gain(1.05);
  this.lowShelf=this.filter('lowshelf',118,.7);this.lowShelf.gain.value=1.35;
  this.highShelf=this.filter('highshelf',4800,.7);this.highShelf.gain.value=-1.1;
  this.compressor=context.createDynamicsCompressor();
  this.compressor.threshold.value=-12;this.compressor.knee.value=12;
  this.compressor.ratio.value=4.5;this.compressor.attack.value=.005;this.compressor.release.value=.15;
  this.output=this.gain(.96);
  this.master.connect(this.lowShelf).connect(this.highShelf).connect(this.compressor).connect(this.output).connect(context.destination);
  this.mono=context.createAnalyser();this.mono.fftSize=512;this.output.connect(this.mono);
  this.routes={};
  this.seed=13579;
  this.noise=context.createBuffer(1,Math.round(context.sampleRate*.65),context.sampleRate);
  const noise=this.noise.getChannelData(0);let last=0;
  for(let i=0;i<noise.length;i++){last=.2*last+.8*this.random();noise[i]=last;}
  const space=this.impulse();
  for(const kind of ['auto','hand']){
   const route={master:this.gain(1),voices:{}};
   route.master.connect(this.master);
   for(const [voice,level] of [['bell',.95],['low',1],['air',.96],['drum',.84]]){
    const node=this.gain(level),analyser=context.createAnalyser();
    analyser.fftSize=256;analyser.smoothingTimeConstant=.65;
    node.connect(analyser).connect(route.master);
    route.voices[voice]={node,analyser};
   }
   // Dry monophonic sub channel. The steep low-cut removes near-infrasonic
   // energy; the soft low-pass leaves a little audible second harmonic.
   const sub=this.gain(.91),subHighpass=this.filter('highpass',27,.707),
         subLowpass=this.filter('lowpass',146,.65),subDuck=this.gain(1);
   sub.connect(subHighpass).connect(subLowpass).connect(subDuck).connect(route.voices.low.node);
   route.sub=sub;route.subDuck=subDuck;
   const room=context.createConvolver();room.buffer=space;
   const dark=this.filter('lowpass',2780,.6),clean=this.filter('highpass',210,.55);
   room.connect(clean).connect(dark).connect(this.gain(.18)).connect(route.master);
   // An audible, timed stereo echo with alternating filtered replies.
   const delay=context.createDelay(1.2),alternate=context.createDelay(1.2);
   delay.delayTime.value=delaySeconds;alternate.delayTime.value=delaySeconds;
   const echo1=this.filter('lowpass',3250,.62),cut1=this.filter('highpass',205,.55);
   const echo2=this.filter('lowpass',2520,.62),cut2=this.filter('highpass',235,.55);
   const forward=this.gain(.46),feedback=this.gain(.39),wet=this.gain(0);
   delay.connect(echo1).connect(cut1);alternate.connect(echo2).connect(cut2);
   cut1.connect(forward).connect(alternate);cut2.connect(feedback).connect(delay);
   if(context.createStereoPanner){
    const l=context.createStereoPanner(),r=context.createStereoPanner();
    l.pan.value=-.58;r.pan.value=.58;cut1.connect(l).connect(wet);cut2.connect(r).connect(wet);
   }else{cut1.connect(wet);cut2.connect(wet);}
   wet.connect(route.master);
   route.room=room;route.delay=delay;route.alternate=alternate;route.wet=wet;this.routes[kind]=route;
  }
 }
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)|0;return ((this.seed>>>0)/4294967296)*2-1;}
 gain(value){const g=this.ctx.createGain();g.gain.value=value;return g;}
 filter(type,frequency,q=.65){const f=this.ctx.createBiquadFilter();f.type=type;f.frequency.value=frequency;f.Q.value=q;return f;}
 impulse(){
  const frames=Math.round(this.ctx.sampleRate*1.25),b=this.ctx.createBuffer(2,frames,this.ctx.sampleRate);
  for(let c=0;c<2;c++){const a=b.getChannelData(c);for(let i=0;i<frames;i++){const t=i/this.ctx.sampleRate;a[i]=this.random()*Math.exp(-t*5.7)*Math.min(1,t/.020);}}
  return b;
 }
 osc(type,f,t){
  const o=this.ctx.createOscillator();o.type=type;o.frequency.setValueAtTime(f,t);return o;
 }
 envelope(amp,t,level,attack,decay,sustain,duration,release){
  const p=amp.gain,end=t+duration+release;
  p.setValueAtTime(.00008,t);
  p.exponentialRampToValueAtTime(Math.max(.00016,level),t+attack);
  const d=Math.min(t+duration-.003,t+attack+decay);
  p.exponentialRampToValueAtTime(Math.max(.00012,level*sustain),Math.max(t+attack+.003,d));
  p.setValueAtTime(Math.max(.00012,level*sustain),t+duration);
  p.exponentialRampToValueAtTime(.00008,end);
  return end;
 }
 route(amp,kind,voice,pan,room,echo){
  const r=this.routes[kind],nodes=[];
  let dry=amp;
  if(this.ctx.createStereoPanner&&pan!==0){
   const p=this.ctx.createStereoPanner();p.pan.value=pan;amp.connect(p);dry=p;nodes.push(p);
  }
  dry.connect(r.voices[voice].node);
  if(room){const g=this.gain(room);dry.connect(g).connect(r.room);nodes.push(g);}
  if(echo){const g=this.gain(echo);dry.connect(g).connect(r.delay);nodes.push(g);}
  return nodes;
 }
 start(kind,sources,nodes,t,end){
  let pending=sources.length;
  for(const source of sources){
   this.sources[kind].add(source);
   source.onended=()=>{
    this.sources[kind].delete(source);
    try{source.disconnect();}catch{}
    if(--pending===0)for(const n of nodes){try{n.disconnect();}catch{}}
   };
   source.start(t);source.stop(end+.018);
  }
 }
 // Electric-piano tines: FM attack softens into a warm fundamental.
 key(n,t,velocity,kind,duration,pan){
  const f=hz(n),carrier=this.osc('sine',f,t),tine=this.osc('sine',f*2.002,t);
  const md=this.gain(0),amp=this.gain(.00008);
  const body=this.osc('sine',f*1.0008,t),smooth=this.gain(.18);
  md.gain.setValueAtTime(f*.78,t);
  md.gain.exponentialRampToValueAtTime(f*.15,t+.115);
  md.gain.exponentialRampToValueAtTime(f*.035,t+.45);
  tine.connect(md).connect(carrier.frequency);
  carrier.connect(amp);body.connect(smooth).connect(amp);
  const d=Math.max(.15,duration),end=this.envelope(amp,t,velocity*.050,.010,.20,.43,d,.35);
  const nodes=[md,amp,smooth,...this.route(amp,kind,'air',pan,.32,.21)];
  this.start(kind,[carrier,tine,body],nodes,t,end);
 }
 air(chord,t,velocity,kind,duration=1.55){
  chord.forEach((n,i)=>this.key(n,t+i*.009,velocity*(1-.055*i),kind,duration,(i-(chord.length-1)/2)*.105));
 }
 // Supple monophonic soul lead. Delayed vibrato and a singing FM overtone;
 // not a sampled instrument and not a quotation from any existing song.
 bell(n,t,velocity,kind,duration=.38){
  const f=hz(n),carrier=this.osc('sine',f,t),mod=this.osc('sine',f*2,t);
  const modGain=this.gain(f*.23),vib=this.osc('sine',5.15,t),vibDepth=this.gain(0);
  const amp=this.gain(.00008),warm=this.osc('triangle',f*1.0007,t),body=this.gain(.19);
  carrier.detune.setValueAtTime(-9,t);carrier.detune.linearRampToValueAtTime(0,t+.075);
  modGain.gain.setValueAtTime(f*.30,t);modGain.gain.exponentialRampToValueAtTime(f*.07,t+.28);
  mod.connect(modGain).connect(carrier.frequency);
  vibDepth.gain.setValueAtTime(0,t);vibDepth.gain.linearRampToValueAtTime(10.5,t+.24);
  vib.connect(vibDepth).connect(carrier.detune);vibDepth.connect(warm.detune);
  carrier.connect(amp);warm.connect(body).connect(amp);
  const d=Math.max(.19,Math.min(1.0,duration)),end=this.envelope(amp,t,velocity*.109,.024,.15,.68,d,.24);
  const nodes=[amp,modGain,vibDepth,body,...this.route(amp,kind,'bell',.075,.46,.86)];
  this.start(kind,[carrier,mod,vib,warm],nodes,t,end);
 }
 // Independent bass oscillator, round and present even on laptop speakers.
 low(n,t,velocity,kind,duration=.32){
  const f=hz(n),triangle=this.osc('triangle',f,t),bottom=this.osc('sine',f,t);
  const harmonic=this.osc('sine',f*2,t),harmGain=this.gain(.16);
  const thick=this.gain(.34),lp=this.filter('lowpass',390,.82),amp=this.gain(.00008);
  triangle.connect(lp).connect(amp);bottom.connect(thick).connect(amp);harmonic.connect(harmGain).connect(amp);
  const d=Math.max(.13,duration),end=this.envelope(amp,t,.105*velocity,.012,.095,.64,d,.075);

  // The actual musical pitch is octave-folded into the tactile low register,
  // never below the usable audio band. Stable sine fundamental and a light
  // second harmonic make the bass present rather than merely loud.
  let subFrequency=f;
  while(subFrequency>78)subFrequency/=2;
  while(subFrequency<37)subFrequency*=2;
  const sub=this.osc('sine',subFrequency*1.013,t),upper=this.osc('sine',subFrequency*2,t);
  const upperGain=this.gain(.16),subAmp=this.gain(.00008);
  sub.frequency.exponentialRampToValueAtTime(subFrequency,t+.042);
  sub.connect(subAmp);upper.connect(upperGain).connect(subAmp);
  subAmp.connect(this.routes[kind].sub);
  const subEnd=this.envelope(subAmp,t,.128*velocity,.018,.105,.76,d,.09);
  this.start(kind,[triangle,bottom,harmonic,sub,upper],
    [amp,lp,harmGain,thick,upperGain,subAmp,...this.route(amp,kind,'low',0,.02,0)],t,Math.max(end,subEnd));
 }
 drum(type,t,velocity,kind='auto'){
  const ctx=this.ctx,amp=this.gain(.00008),nodes=[amp],sources=[];
  let end=t+.16,room=.08;
  if(type==='kick'){
   // Gentle sidechain space for the transient, then the sub returns. This
   // avoids stacked peaks and preserves the rounded bass sustain.
   for(const route of Object.values(this.routes)){
    const duck=route.subDuck.gain;
    duck.cancelScheduledValues(t);
    duck.setValueAtTime(1,t);
    duck.linearRampToValueAtTime(.66,t+.008);
    duck.exponentialRampToValueAtTime(1,t+.14);
   }
   const o=this.osc('sine',122,t);
   o.frequency.exponentialRampToValueAtTime(49,t+.105);o.connect(amp);sources.push(o);
   end=t+.20;amp.gain.setValueAtTime(.0001,t);amp.gain.exponentialRampToValueAtTime(.167*velocity,t+.006);amp.gain.exponentialRampToValueAtTime(.0001,end);room=0;
  }else{
   const n=ctx.createBufferSource();n.buffer=this.noise;sources.push(n);
   const f=this.filter(type==='hat'?'highpass':'bandpass',type==='hat'?6550:1460,type==='hat'?.65:.88);
   n.connect(f).connect(amp);nodes.push(f);
   end=t+(type==='hat'?.075:.148);
   amp.gain.setValueAtTime(.0001,t);
   amp.gain.exponentialRampToValueAtTime((type==='hat'?.037:.112)*velocity,t+.004);
   amp.gain.exponentialRampToValueAtTime(.0001,end);
   if(type==='rim'){
    const o=this.osc('sine',231,t),g=this.gain(.16);
    o.frequency.exponentialRampToValueAtTime(175,t+.08);o.connect(g).connect(amp);sources.push(o);nodes.push(g);
   }
   room=type==='hat'?.055:.24;
  }
  nodes.push(...this.route(amp,kind,'drum',type==='hat'?.17:type==='rim'?-.09:0,room,0));
  this.start(kind,sources,nodes,t,end);
 }
 syncEcho(on){
  const now=this.ctx.currentTime;
  for(const r of Object.values(this.routes))r.wet.gain.setTargetAtTime(on?.82:0,now,.025);
 }
 setAuto(on){
  const now=this.ctx.currentTime,g=this.routes.auto.master.gain;
  g.cancelScheduledValues(now);g.setTargetAtTime(on?1:0,now,.025);
  if(!on)for(const o of this.sources.auto){try{o.stop(now+.12);}catch{}}
 }
 analyse(voice,a,b){
  this.routes.auto.voices[voice].analyser.getFloatTimeDomainData(a);
  this.routes.hand.voices[voice].analyser.getFloatTimeDomainData(b);
 }
}
