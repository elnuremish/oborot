import { byId as $, TAU, clamp } from '../audio/math.js';
import { delaySeconds, phaseSteps } from '../audio/score.js';

// The dial renders individual voice signals, eight playable note points,
// the score position and the echo light. It owns no playback state.
export function createDial() {
  const ns='http://www.w3.org/2000/svg';
  function svg(tag, attrs, parent) {
      const el=document.createElementNS(ns,tag);
      for(const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
      parent.append(el);return el;
  }
  const points=[];
  for(let i=0;i<32;i++){
      const a=TAU*i/32-Math.PI/2;
      const inner=i%4===0?119:122;
      svg('line',{x1:Math.cos(a)*inner,y1:Math.sin(a)*inner,x2:Math.cos(a)*126,y2:Math.sin(a)*126},$('ticks'));
  }
  for(let i=0;i<8;i++){
      const a=TAU*i/8-Math.PI/2;
      const g=svg('g',{transform:'translate('+(Math.cos(a)*99).toFixed(2)+' '+(Math.sin(a)*99).toFixed(2)+')'},$('notePoints'));
      const aura=svg('circle',{r:9,fill:'#e2fd70',opacity:0},g);
      const dot=svg('circle',{r:4.7,fill:'#e2fd70',opacity:.68},g);
      points.push({dot,aura});
  }
  const traces=[
      {voice:'air',id:$('waveAir'),radius:77,scale:20},
      {voice:'low',id:$('waveLow'),radius:58,scale:17},
      {voice:'bell',id:$('waveBell'),radius:36,scale:19},
  ].map(t=>({...t,a:new Float32Array(256),b:new Float32Array(256)}));
  const mix=new Float32Array(512);
  function trace(t, animate, engine){
      let energy=0, peak=0, d='';
      if(engine) engine.analyse(t.voice,t.a,t.b);
      for(let i=0;i<256;i++){
          const sample=t.a[i]+t.b[i];energy+=sample*sample;peak=Math.max(peak,Math.abs(sample));
      }
      const rms=Math.sqrt(energy/256);
      // Reveal the tiny real oscillations in each voice, but fade motion into the
      // undisturbed circular trace as the signal falls beneath hearing.
      const strength=clamp(rms*24,0,1);
      const gain=peak>.0001?t.scale*strength/peak:0;
      for(let i=0;i<120;i++){
          const sample=t.a[i*2]+t.b[i*2];
          const a=i/120*TAU-Math.PI/2;
          const r=t.radius+(animate?clamp(sample*gain,-t.scale,t.scale):0);
          const x=(Math.cos(a)*r).toFixed(1),y=(Math.sin(a)*r).toFixed(1);
          d+=(i?'L':'M')+x+' '+y;
      }
      t.id.setAttribute('d',d+'Z');
      t.id.setAttribute('opacity',(0.38+.62*strength).toFixed(3));
      t.id.setAttribute('stroke-width',String(1.05+1.6*strength));
  }

  function render({ engine, now, pos, playing, phase, lastNote, lastAttack, noteTimes, echoOn, reducedMotion }) {
      for(const [i,{dot,aura}] of points.entries()){
          const strength=Math.exp(-Math.max(0,now-noteTimes[i])*6);
          dot.setAttribute('r',(4.7+strength*2.7).toFixed(2));
          dot.setAttribute('fill',strength>.17?'#ffffff':'#e2fd70');
          dot.setAttribute('opacity',(.52+strength*.48).toFixed(3));
          aura.setAttribute('r',(8+strength*5).toFixed(2));
          aura.setAttribute('opacity',(strength*.22).toFixed(3));
      }
      for(const t of traces)trace(t,!reducedMotion,engine);
      let energy=0;
      if(engine){engine.mono.getFloatTimeDomainData(mix);for(const n of mix)energy+=n*n;}
      energy=Math.min(1,Math.sqrt(energy/mix.length)*9);
      const elapsed=now-lastAttack;
      const pulse=elapsed<0?0:Math.exp(-elapsed*5);
      $('glassPulse').setAttribute('r',String(105+12*(1-pulse)));
      $('glassPulse').setAttribute('opacity',String(reducedMotion?energy*.05:Math.min(.24,pulse*.18+energy*.10)));
      $('centerLight').setAttribute('r',String(4.5+energy*4));
      $('centerLight').setAttribute('opacity',String(.43+energy*.5));
      const orbitAngle=playing?(pos%phaseSteps)/phaseSteps*360:lastNote*45;
      $('orbitLine').setAttribute('transform','rotate('+(orbitAngle-90)+')');
      $('orbitLine').setAttribute('stroke-dasharray',(22+energy*28)+' 723');
      $('orbitLine').setAttribute('stroke-opacity',playing?'.92':String(.30+pulse*.57));
      $('unit').style.setProperty('--energy',energy.toFixed(3));
      $('unit').style.setProperty('--turn',(!reducedMotion?(phase*90+orbitAngle*.25):0)+'deg');
      if(echoOn){
          const d=elapsed-delaySeconds;
          const e=d>=0&&d<.54?Math.exp(-d*5):0;
          $('echoWave').setAttribute('rx',String(48+12*(1-e)));
          $('echoWave').setAttribute('ry',String(48+12*(1-e)));
          $('echoWave').setAttribute('opacity',String(e*.86));
      }

    return energy;
  }

  function readRms(engine) {
    if (!engine) return 0;
    engine.mono.getFloatTimeDomainData(mix);
    return Math.sqrt(mix.reduce((sum, value) => sum + value * value, 0) / mix.length);
  }

  return { render, readRms };
}
