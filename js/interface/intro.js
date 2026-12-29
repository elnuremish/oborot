import { startFace } from '../visual/face.js';
import { primeInstrumentAudio } from './controller.js?v=mobile-audio-1';

export function initializeIntro() {
 const stage=document.getElementById('stage');

 const panel=document.getElementById('intro'),copy=panel.querySelector('p');
 const lines=Array.from(copy.querySelectorAll('.help-line'));
 function fitIntroCopy(){
  if(panel.classList.contains('is-dismissed'))return;
  panel.style.removeProperty('font-size');
  const style=getComputedStyle(copy),base=parseFloat(getComputedStyle(panel).fontSize);
  const room=copy.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0)-Math.max(3,copy.clientWidth*.018);
  const widest=Math.max(...lines.map(line=>line.getBoundingClientRect().width));
  if(widest>room&&room>0&&base>0)panel.style.fontSize=(base*room/widest*.993)+'px';
 }
 requestAnimationFrame(fitIntroCopy);
 document.fonts?.ready.then(fitIntroCopy);
 window.addEventListener('resize',()=>requestAnimationFrame(fitIntroCopy),{passive:true});

  document.getElementById('okay').addEventListener('click',()=>{
   // Keep the first audio unlock in this explicit user gesture, before rendering.
   try{primeInstrumentAudio();}catch{};
   document.getElementById('intro').classList.add('is-dismissed');
   document.getElementById('intro').setAttribute('aria-hidden','true');
   document.getElementById('okay').disabled=true;
   stage.classList.add('is-ready');
   for(const el of document.querySelectorAll('#unit>.control'))el.disabled=false;
   startFace();
   document.getElementById('wheel').focus({preventScroll:true});
  });
}
