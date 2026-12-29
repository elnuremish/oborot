import { byId as $, TAU } from '../audio/math.js';
import { eighth, phaseSteps, scoreSteps, phases, bars, performStep } from '../audio/score.js';
import { Instrument } from '../audio/synth.js';
import { unlockAudio, getAudioContext, resumeExistingAudio, waitForAudio } from '../audio/session.js';
import { createDial } from './dial.js';

// Live transport and pointer/keyboard control. Audio never starts before
// a user action; the autoplay clock and the visual clock remain independent.
let engine=null, playing=false, starting=false, echoOn=false;
let observedContext=null, interruptedPlayback=false, pendingTouchNote=-1;
let phase=0, step=0, epoch=0, transportStartStep=0, resumeStep=0, frameId=0, scheduler=0;
let lastLow=-9, lastAir=-9, activePointer=null, touchedSector=-1;
let lastAttack=-99, lastNote=0, manualTime=-100;
const noteTimes=Array(8).fill(-100);
const scheduledVisuals=[];
const status = s => $('status').textContent=s;
let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',e=>{reducedMotion=e.matches;wake();});

// Called synchronously by the first real tap on «хорошо», and again on
// later touchend/click gestures when Safari has interrupted the context.
export function primeInstrumentAudio() {
    const ctx=unlockAudio();
    if(playing&&ctx.state!=='running')interruptedPlayback=true;
    if(observedContext!==ctx){
        observedContext=ctx;
        ctx.addEventListener('statechange',()=>{
            if(ctx!==getAudioContext())return;
            if(ctx.state==='running'){
                if(playing){schedule();wake();}
            }else if(playing){
                interruptedPlayback=true;
                if(!document.hidden)status('Звук приостановлен. Коснитесь инструмента для продолжения.');
            }
        });
    }
    return ctx;
}

async function ready() {
    const ctx=primeInstrumentAudio();
    if(ctx.state!=='running')await waitForAudio(ctx);
    if(!engine||engine.ctx!==ctx){
        engine=new Instrument(ctx);
        engine.syncEcho(echoOn);
        engine.setAuto(false);
        if(playing){
            step=phase*phaseSteps;
            transportStartStep=step;
            epoch=ctx.currentTime+.06-step*eighth;
            engine.setAuto(true);
        }
    }
    return engine;
}

function gestureUnlock(event){
    const target=event.target;
    if(!(target instanceof Element)||!target.closest('#okay,#play,#echo,#wheel,#phaseControl'))return;
    if(event.type==='pointerup'&&event.pointerType!=='touch')return;
    try{primeInstrumentAudio();}catch{ /* actual control reports unsupported audio */ }
}
// touchend is important on iOS; click covers mouse, keyboard and VoiceOver.
document.addEventListener('touchend',gestureUnlock,{capture:true,passive:true});
document.addEventListener('pointerup',gestureUnlock,{capture:true,passive:true});
document.addEventListener('click',gestureUnlock,true);

function setPhase(value, announce = true) {
    phase=((value%4)+4)%4;
    $('phaseName').textContent=phases[phase].name;
    $('phaseCount').textContent=(phase+1)+' из 4';
    $('phaseControl').setAttribute('aria-label','Фаза '+(phase+1)+' из 4: '+phases[phase].name+'. Следующая фаза');
    [...$('phaseSegments').children].forEach((el,i)=>{
        el.classList.toggle('is-current',i===phase);
        el.classList.toggle('is-done',i<phase);
    });
    if(announce) status('Фаза '+(phase+1)+' из 4: '+phases[phase].name);
}

function visualNote(note, t) {
    const notes=phases[phase].notes;
    const i=notes.reduce((best,n,index)=>Math.abs(n-note)<Math.abs(notes[best]-note)?index:best,0);
    noteTimes[i]=t;
    lastNote=i; lastAttack=t;
}

function schedule(){
    if(!playing||!engine||engine.ctx.state!=='running')return;
    const now=engine.ctx.currentTime;
    if(epoch+step*eighth<now-.15)step=Math.max(step,Math.ceil((now-epoch)/eighth));
    while(epoch+step*eighth<now+.22){
        const pos=((step%scoreSteps)+scoreSteps)%scoreSteps;
        performStep(engine,pos,Math.max(now+.004,epoch+step*eighth),note=>scheduledVisuals.push(note));
        step++;
    }
}

function updateMode() {
    $('phaseMode').textContent=playing?'АВТОРЕЖИМ':'РУЧНОЙ РЕЖИМ';
    $('play').setAttribute('aria-pressed',String(playing));
    $('play').setAttribute('aria-label',playing?'Остановить автоматическое исполнение':'Запустить автоматическое исполнение');
    $('playIcon').setAttribute('opacity',playing?'0':'1');
    $('pauseIcon').setAttribute('opacity',playing?'1':'0');
}

async function toggle() {
    if(starting) return;
    starting=true;
    const recovering=playing&&(interruptedPlayback||getAudioContext()?.state!=='running');
    try{
        const e=await ready();
        if(recovering&&playing){
            interruptedPlayback=false;
            e.setAuto(true);
            schedule();wake();
            status('Автоматическое исполнение продолжено.');
            return;
        }
        if(playing){
            const position=Math.max(transportStartStep,(e.ctx.currentTime-epoch)/eighth);
            resumeStep=Math.floor(position)%scoreSteps;
            playing=false;
            interruptedPlayback=false;
            clearInterval(scheduler);
            e.setAuto(false);
            scheduledVisuals.length=0;
            status('Авто остановлено. Круг остаётся доступен для исполнения.');
        }else{
            step=Math.floor(resumeStep/phaseSteps)===phase?resumeStep:phase*phaseSteps;
            transportStartStep=step;
            epoch=e.ctx.currentTime+.06-step*eighth;
            playing=true;
            interruptedPlayback=false;
            e.setAuto(true);
            schedule();
            scheduler=setInterval(schedule,35);
            status('Автоматическое исполнение. Круг позволяет добавить собственную мелодию.');
        }
        updateMode(); wake();
    }catch(error){status('Звук не разблокирован. Нажмите авто ещё раз.');console.warn(error);}
    finally{starting=false;}
}

async function changePhase(){
    const next=(phase+1)%4;
    try{
        const e=await ready();
        const now=e.ctx.currentTime;
        setPhase(next);
        resumeStep=next*phaseSteps;
        if(playing){
            clearInterval(scheduler);
            e.setAuto(false);
            scheduledVisuals.length=0;
            step=next*phaseSteps;
            transportStartStep=step;
            epoch=now+.16-step*eighth;
            e.routes.auto.master.gain.setTargetAtTime(1,now+.14,.035);
            schedule(); scheduler=setInterval(schedule,35);
        }else{
            const [root,chord]=bars[next*4];
            e.low(root,now+.008,.65,'hand',.52);
            e.air(chord,now+.012,Math.max(.45,phases[next].air),'hand',1.45);
            lastAir=lastLow=now;
            manualTime=now;lastAttack=now;
        }
        wake();
    }catch(error){status('Фаза изменена. Нажмите круг для звука.');setPhase(next);wake();}
}

async function setEcho() {
    echoOn=!echoOn;
    $('echo').setAttribute('aria-pressed',String(echoOn));
    $('echo').title=echoOn?'Выключить эхо (E)':'Включить эхо (E)';
    $('echoLamp').setAttribute('opacity',echoOn?'1':'0');
    engine?.syncEcho(echoOn);
    status('Эхо '+(echoOn?'включено':'выключено'));
    // Preview one note when enabled in silence; a first click on the effect
    // itself can initialize audio, just like the other instrument controls.
    if(echoOn&&!playing){
        try{
            const e=await ready();
            if(echoOn&&!playing){
                e.syncEcho(true);
                const t=e.ctx.currentTime+.008;
                e.bell(phases[phase].notes[2],t,.46,'hand',.20);
                noteTimes[2]=t;lastNote=2;lastAttack=t;
            }
        }catch(error){console.warn('Эхо: не удалось запустить звук',error);}
    }
    wake();
}

async function playSector(index) {
    try{
        const e=await ready(), t=e.ctx.currentTime+.005;
        const conf=phases[phase], n=conf.notes[index];
        // Gesture velocity follows note position and phase. A short debounce avoids
        // repeated transients when a pointer sits on the seam of two sectors.
        if(t-manualTime<.050) return;
        manualTime=t;
        e.bell(n,t,playing?.70:.90,'hand',phase===2?.38:.50);
        if(!playing&&navigator.vibrate)try{navigator.vibrate(10);}catch{}
        // Hand playing independently drives the low and air voices; automatic
        // accompaniment is optional, not needed to perform.
        const bar=playing?Math.floor(((step%scoreSteps)+scoreSteps)%scoreSteps/8):phase*4;
        const [root,chord]=bars[bar];
        if(!playing && (t-lastLow>.78 || (index===0 && t-lastLow>.30))){
            e.low(root+(index>=5?7:0),t,.62,'hand',.58);
            lastLow=t;
        }
        if(!playing && (t-lastAir>1.8 || (index===4 && t-lastAir>.72))){
            e.air(chord,t,Math.max(.44,conf.air),'hand',1.52);
            lastAir=t;
        }
        noteTimes[index]=t;lastNote=index;lastAttack=t;
        wake();
    }catch(error){status('Не удалось воспроизвести ноту.');console.warn(error);}
}

const wheel=$('wheel');
function pointerSector(event){
    const r=wheel.getBoundingClientRect();
    const x=(event.clientX-(r.left+r.width/2))/(r.width/2);
    const y=(event.clientY-(r.top+r.height/2))/(r.height/2);
    if(Math.hypot(x,y)>.99 || Math.hypot(x,y)<.20) return -1;
    return Math.round((Math.atan2(y,x)+Math.PI/2)*8/TAU+8)%8;
}
wheel.addEventListener('pointerdown',e=>{
    if(activePointer!==null||e.button!==0) return;
    e.preventDefault();
    wheel.focus({preventScroll:true});
    activePointer=e.pointerId;
    wheel.setPointerCapture?.(e.pointerId);
    touchedSector=pointerSector(e);
    if(touchedSector===-1) touchedSector=0;
    // A touch pointerdown is not a trusted audio activation on every iOS
    // version. If interrupted, retain this note until pointerup/touchend.
    if(e.pointerType==='touch'&&getAudioContext()?.state!=='running'){
        pendingTouchNote=touchedSector;
    }else{
        pendingTouchNote=-1;
        playSector(touchedSector);
    }
});
wheel.addEventListener('pointermove',e=>{
    if(activePointer!==e.pointerId) return;
    const n=pointerSector(e);
    if(n>=0 && n!==touchedSector){
        touchedSector=n;
        if(e.pointerType==='touch'&&getAudioContext()?.state!=='running'){
            pendingTouchNote=n;
        }else{
            pendingTouchNote=-1;playSector(n);
        }
    }
});
function endPointer(e){
    if(e.pointerId!==activePointer)return;
    const pending=pendingTouchNote;
    pendingTouchNote=-1;activePointer=null;touchedSector=-1;
    if(e.type==='pointerup'&&pending>=0)playSector(pending);
}
wheel.addEventListener('pointerup',endPointer);
wheel.addEventListener('pointercancel',endPointer);
wheel.addEventListener('lostpointercapture',endPointer);
wheel.addEventListener('touchend',()=>{
    if(pendingTouchNote>=0){
        const note=pendingTouchNote;pendingTouchNote=-1;playSector(note);
    }
},{passive:true});
wheel.addEventListener('click',e=>{if(e.detail===0)playSector((lastNote+1)%8);});
$('play').addEventListener('click',toggle);
$('echo').addEventListener('click',setEcho);
$('phaseControl').addEventListener('click',changePhase);
const keys=['KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK'];
window.addEventListener('keydown',e=>{
    if(!document.getElementById('stage').classList.contains('is-ready')||e.ctrlKey||e.altKey||e.metaKey||e.repeat) return;
    const index=keys.indexOf(e.code);
    if(index>=0){e.preventDefault();playSector(index);}
    else if(e.code==='KeyE'){e.preventDefault();setEcho();}
    else if(e.code==='KeyN'){e.preventDefault();changePhase();}
    else if(e.code==='Space' && (e.target.tagName!=='BUTTON'||e.target===wheel)){e.preventDefault();toggle();}
});

// Render the independently synthesized voices in the physical dial.
const dial=createDial();
let lastDialFrame=-100;
function draw(ts){
    frameId=0;
    if(playing&&ts-lastDialFrame<31){wake();return;}
    lastDialFrame=ts;
    const now=engine?.ctx.currentTime||0;
    let pos=phase*phaseSteps;
    if(playing){
        pos=((Math.max(transportStartStep,(now-epoch)/eighth)%scoreSteps)+scoreSteps)%scoreSteps;
        const p=Math.floor(pos/phaseSteps);
        if(p!==phase)setPhase(p);
        while(scheduledVisuals.length&&scheduledVisuals[0].t<=now){
            const {n,t}=scheduledVisuals.shift();visualNote(n,t);
        }
    }
    const energy=dial.render({engine,now,pos,playing,phase,lastNote,lastAttack,noteTimes,echoOn,reducedMotion});
    const elapsed=now-lastAttack;
    if(playing||activePointer!==null||elapsed<3.6||energy>.005)wake();
}
function wake(){if(!frameId)frameId=requestAnimationFrame(draw);}
setPhase(0,false);updateMode();wake();

document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){
        if(playing){
            if(getAudioContext()?.state!=='running')resumeExistingAudio();
            schedule();
        }
        wake();
    }
});



// Small read-only snapshot for testing and performance diagnostics.
export function getInstrumentState() {
  const sources = engine?.sources;
  return {
    playing, phase, step, epoch, transportStartStep, echoOn,
    audioState: getAudioContext()?.state ?? 'idle',
    autoSources: sources?.auto.size ?? 0,
    manualSources: sources?.hand.size ?? 0,
    voices: engine ? Object.keys(engine.routes.auto.voices) : [],
    wet: engine?.routes.auto.wet.gain.value ?? 0,
    rms: dial.readRms(engine)
  };
}
