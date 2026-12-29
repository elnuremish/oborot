import { ease } from './math.js';

// Original sixteen-bar miniature: a warm nocturnal soul/jazz instrumental.
// F minor colours, voiced ninths and thirteenths, a recurring descending answer.
// The music is constructed entirely from synthesis; there are no recordings.
export const BPM=90;
export const eighth=60/BPM/2;
export const phaseSteps=32;
export const scoreSteps=phaseSteps*4;
export const delaySeconds=eighth*1.5;
export const phases=[
 {name:'НАЧАЛО',level:.76,air:.77,notes:[63,65,67,68,70,72,75,77]},
 {name:'ПОДЪЁМ',level:.91,air:.84,notes:[65,67,68,70,72,75,77,79]},
 {name:'ВЕРШИНА',level:1,air:.95,notes:[68,70,72,74,75,77,79,80]},
 {name:'ВОЗВРАТ',level:.70,air:.70,notes:[60,63,65,67,68,70,72,75]},
];
// Bass root, rootless electric-key voicing, melodic phrase in swung eighths.
export const bars=[
 [41,[56,60,63,67],[null,72,70,null,67,68,null,72]], // Fm9
 [36,[55,58,63,68],[75,null,72,null,70,67,null,null]], // Abmaj9/C
 [37,[53,56,60,63],[68,null,67,65,null,63,null,65]], // Dbmaj9
 [36,[55,58,61,65],[67,null,65,null,63,null,61,null]], // C7sus(b9)
 [41,[56,60,63,67],[null,72,70,67,null,68,72,null]], // Fm9
 [34,[53,56,60,61],[77,null,75,72,null,70,68,null]], // Bbm9
 [39,[55,61,65,72],[70,null,72,75,null,77,75,72]], // Eb13
 [44,[55,58,60,63],[72,null,70,67,68,null,63,null]], // Abmaj9
 [37,[53,56,60,63],[77,75,72,null,75,77,80,null]], // Dbmaj9
 [36,[55,58,63,65],[79,null,77,75,72,null,75,77]], // Cm11
 [34,[53,56,60,65],[77,75,72,70,null,72,75,null]], // Bbm9
 [36,[52,58,61,68],[76,null,75,72,70,null,68,67]], // C7alt
 [41,[56,60,63,67],[null,72,70,null,67,68,null,null]],
 [39,[55,58,60,68],[75,null,72,null,70,null,67,null]],
 [34,[53,56,60,61],[68,null,67,null,65,null,63,null]],
 [41,[56,60,63,67],[65,null,null,67,68,null,null,null]],
];

export function performStep(e,pos,at,onNote=null){
 const b=Math.floor(pos/8),slot=pos%8,p=Math.floor(pos/phaseSteps),conf=phases[p];
 const local=(pos%phaseSteps)/phaseSteps;
 const swell=ease(local/.25)*ease((1-local)/.25);
 const level=conf.level*(.9+.10*swell);
 const [root,chord,melody]=bars[b];
 const t=at+(slot%2?eighth*.135:0); // between 56/44 and triplet swing
 const human=.95+Math.random()*.09;
 const kick=(p===1||p===2)?(slot===0||slot===4||(p===2&&slot===7&&b%2===0)):(slot===0&&(p===0||b<15));
 if(kick)e.drum('kick',t,level*(p===0?.68:.96)*human);
 if(p===1||p===2){
  if(slot===2||slot===6)e.drum('rim',t+.013,level*(slot===2?.71:.83)*human);
  if(slot%2||p===2&&slot%4===0)e.drum('hat',t+.007,level*(slot%4===3?.67:.46)*human);
 }else if(p===0&&b>=2&&slot===6){e.drum('rim',t+.018,.46*level);}
 else if(p===3&&b<15&&slot===2){e.drum('rim',t+.014,.42*level);}
 if(slot===0)e.air(chord,t+.012,conf.air*human,'auto',p===2?1.18:p===3?1.70:1.55);
 if((p===1||p===2)&&slot===5)e.air(chord,t+.010,conf.air*.54*human,'auto',.47);
 if(p===2&&slot===3&&b%2===1)e.air([chord[1],chord[2],chord[3]],t,.43,'auto',.38);
 if(slot===0)e.low(root,t+.012,level*.93*human,'auto',p===0?.61:p===3?.67:.43);
 if((p===1||p===2)&&slot===3)e.low(root+7,t,level*.64*human,'auto',.22);
 if((p<=2)&&slot===4)e.low(root+(p===2&&b%2===0?12:0),t+.016,level*.79*human,'auto',p===0?.47:.36);
 if((p===1||p===2)&&slot===7){
  let approach=bars[(b+1)%bars.length][0];
  if(approach-root>8)approach-=12;if(root-approach>8)approach+=12;
  e.low(approach-1,t,.56*level*human,'auto',.17);
 }
 if(p===3&&slot===4&&b!==15)e.low(root+7,t,level*.56,'auto',.37);
 const n=melody[slot];
 if(n!==null){
  const next=melody.slice(slot+1).findIndex(v=>v!==null);
  const duration=next===0?.23:next===1?.40:(p===3?.62:.47);
  const noteTime=t+.011+Math.random()*.010;
  e.bell(n,noteTime,level*human*(slot%2?.97:1), 'auto',duration);
  if(p===2&&slot===0&&b%2===0)e.bell(n-12,noteTime+.02,.25,'auto',.30);
  onNote?.({t:noteTime,n});
 }
}
