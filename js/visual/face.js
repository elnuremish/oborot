import { ATLAS_SIZE, TILE_SIZE, DURATION, atlasImages, atlasReady, frameAt, tileAt } from './atlas.js';
import { vertexShader, fragmentShader } from './shaders.js';

// Full-screen liquid surface, with a retained Canvas2D fallback. Rendering
// listens to its own monotonic clock and is not coupled to musical events.
const stage=document.getElementById('stage');
const unit=document.getElementById('unit');
const canvas=document.getElementById('faceCanvas');
const fallbackCanvas=document.getElementById('faceFallback');
const fallbackContext=fallbackCanvas.getContext('2d',{alpha:true});
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion=motionPreference.matches;
const state={renderer:'pending',active:false,frames:0,sourceRate:.6,encodedFPS:40,
 duration:DURATION,revolutionSeconds:DURATION,videoTime:0,liquidTime:0,width:0,height:0,
 pixelCount:0,measuredFPS:0,qualityAdjustments:0,reduced:reduceMotion,
 frameIndex:0,loopCount:0,contextLosses:0};
let renderer=null,width=0,height=0,domeRadius=0,domeCenterX=0,domeBottom=0;
let frameRequest=0,startTime=0,heldTime=0,lastPaint=0;
let pixelBudget=780000,measurementStart=0,measurementFrames=0;
const TAU=Math.PI*2;
function currentFrame(time) {
  return frameAt(time, reduceMotion);
}
function compileShader(gl,type,src){
 const shader=gl.createShader(type);
 gl.shaderSource(shader,src);gl.compileShader(shader);
 if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
 return shader;
}

function createWebGLRenderer(){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:false,preserveDrawingBuffer:false,premultipliedAlpha:false,powerPreference:'high-performance'});
 if(!gl)return null;
 if(gl.getParameter(gl.MAX_TEXTURE_SIZE)<ATLAS_SIZE)throw Error("Atlas texture too large");
 const program=gl.createProgram();
 gl.attachShader(program,compileShader(gl,gl.VERTEX_SHADER,vertexShader));
 gl.attachShader(program,compileShader(gl,gl.FRAGMENT_SHADER,fragmentShader));
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 // A modest fixed mesh, reused through every frame and every resize.
 const cols=112,rows=80;
 const verts=new Float32Array((cols+1)*(rows+1)*2);
 const indices=new Uint16Array(cols*rows*6);
 let vi=0,ii=0;
 for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
  verts[vi++]=x/cols*2-1;verts[vi++]=1-y/rows*2;
 }
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const a=y*(cols+1)+x,b=a+1,c=a+cols+1,d=c+1;
  indices[ii++]=a;indices[ii++]=c;indices[ii++]=b;
  indices[ii++]=b;indices[ii++]=c;indices[ii++]=d;
 }
 const vertex=gl.createBuffer(),element=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,vertex);gl.bufferData(gl.ARRAY_BUFFER,verts,gl.STATIC_DRAW);
 const a=gl.getAttribLocation(program,'aPos');
 gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,element);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
 // GPU storage is immutable throughout the session. One image upload per atlas.
 const textures=atlasImages.map((image,index)=>{
  const tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0+index);gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  return tex;
 });
 gl.uniform1i(gl.getUniformLocation(program,'uTexture'),0);
 gl.uniform1i(gl.getUniformLocation(program,'uNext'),1);
 const size=gl.getUniformLocation(program,'uSize'),dome=gl.getUniformLocation(program,'uDome'),radius=gl.getUniformLocation(program,'uRadius');
 const time=gl.getUniformLocation(program,'uTime'),phase=gl.getUniformLocation(program,'uPhase'),feather=gl.getUniformLocation(program,'uFeather');
 const tile=gl.getUniformLocation(program,'uTile'),nextTile=gl.getUniformLocation(program,'uNextTile'),mix=gl.getUniformLocation(program,'uMix');
 let lastA=-1,lastB=-1;
 return {
  name:'webgl',
  resize(){
   gl.viewport(0,0,canvas.width,canvas.height);
   gl.uniform2f(size,width,height);gl.uniform2f(dome,domeCenterX,domeBottom);gl.uniform1f(radius,domeRadius);
   gl.uniform1f(feather,Math.max(2.2,Math.min(width,height)*.0048));
  },
  draw(index,tideTime){
   if(gl.isContextLost())return false;
   // When a device misses its frame budget, nearest optical-flow frames
   // avoid a second large texture read without changing speed or geometry.
   if(state.measuredFPS>0&&state.measuredFPS<34){
    const nearest=index.mix>.5?index.b:index.a;
    index={a:nearest,b:nearest,mix:0};
   }
   const a=tileAt(index.a),b=tileAt(index.b);
   if(lastA!==a.atlas){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[a.atlas]);lastA=a.atlas;}
   if(lastB!==b.atlas){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[b.atlas]);lastB=b.atlas;}
   gl.uniform2f(tile,(a.x+.5)/ATLAS_SIZE,(a.y+.5)/ATLAS_SIZE);
   gl.uniform2f(nextTile,(b.x+.5)/ATLAS_SIZE,(b.y+.5)/ATLAS_SIZE);
   gl.uniform1f(mix,index.mix);
   gl.uniform1f(time,tideTime);gl.uniform1f(phase,reduceMotion?0:Math.sin(tideTime/DURATION*TAU));
   gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
   return true;
  }
 };
}

// A retained, real image underneath the GPU canvas. On any failed renderer,
// pause or context loss we display the correct nearest frame, not black pixels.
function resizeFallback(){
 const pr=Math.min(1,Math.sqrt(640000/Math.max(1,width*height)));
 const w=Math.max(1,Math.round(width*pr)),h=Math.max(1,Math.round(height*pr));
 if(fallbackCanvas.width!==w||fallbackCanvas.height!==h){fallbackCanvas.width=w;fallbackCanvas.height=h;}
}
function paintFallback(index){
 const ctx=fallbackContext;if(!ctx||!width||!height)return;
 const m=Math.max(7,Math.min(width,height)*.010);
 const gap=Math.max(8,Math.min(width,height)*.011);
 const round=Math.max(11,Math.min(width,height)*.025);
 const dpr=fallbackCanvas.width/width, a=tileAt(index.a),b=tileAt(index.b);
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
 ctx.save();ctx.beginPath();
 if(ctx.roundRect)ctx.roundRect(m,m,width-2*m,height-2*m,round);else ctx.rect(m,m,width-2*m,height-2*m);
 ctx.clip();
 ctx.drawImage(atlasImages[a.atlas],a.x,a.y,TILE_SIZE,TILE_SIZE,0,0,width,height);
 if(index.mix>.015){ctx.globalAlpha=index.mix;ctx.drawImage(atlasImages[b.atlas],b.x,b.y,TILE_SIZE,TILE_SIZE,0,0,width,height);ctx.globalAlpha=1;}
 ctx.globalCompositeOperation='destination-in';
 const f=ctx.createRadialGradient(domeCenterX,domeBottom,domeRadius+gap,domeCenterX,domeBottom,domeRadius+gap+Math.max(2.2,Math.min(width,height)*.0048));
 f.addColorStop(0,'rgba(0,0,0,0)');f.addColorStop(1,'#000');ctx.fillStyle=f;ctx.fillRect(0,0,width,height);
 ctx.restore();
}
function createCanvasRenderer(){return {name:'canvas2d',resize(){resizeFallback();},draw(index){paintFallback(index);return true;}};}

function resizeRenderer(){
 const b=stage.getBoundingClientRect(),unitBounds=unit.getBoundingClientRect();
 width=b.width;height=b.height;domeRadius=unitBounds.width/2;domeCenterX=unitBounds.left-b.left+domeRadius;domeBottom=unitBounds.bottom-b.top;
 const ratio=Math.min(devicePixelRatio||1,1.15,Math.sqrt(pixelBudget/Math.max(1,width*height)));
 const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 state.width=width;state.height=height;state.pixelCount=w*h;resizeFallback();renderer?.resize();
}
function render(t=Math.max(0,(performance.now()-startTime)/1000)){
 if(!state.active||document.hidden)return;
 if(reduceMotion)t=heldTime;
 const index=currentFrame(t);
 if(!renderer.draw(index,t))return;
 state.frames++;state.videoTime=t%DURATION;state.liquidTime=t;state.frameIndex=index.a;state.loopCount=Math.floor(t/DURATION);state.reduced=reduceMotion;
}
function measureCadence(now){
 if(!measurementStart)measurementStart=now;
 measurementFrames++;
 const dt=now-measurementStart;if(dt<2000)return;
 state.measuredFPS=Math.round(measurementFrames*1000/dt*10)/10;
 if(state.measuredFPS<43&&state.pixelCount>380000&&pixelBudget>365000&&renderer.name==='webgl'){
  pixelBudget=Math.max(365000,Math.floor(pixelBudget*.78));state.qualityAdjustments++;resizeRenderer();
 }
 measurementFrames=0;measurementStart=now;
}
function tick(ts){
 frameRequest=0;if(!state.active||document.hidden||reduceMotion)return;
 if(renderer.name==='webgl'||ts-lastPaint>=30){
  lastPaint=ts;render((ts-startTime)/1000);measureCadence(ts);
 }
 requestFrame();
}
function requestFrame(){
 if(!frameRequest&&state.active&&!reduceMotion&&!document.hidden)frameRequest=requestAnimationFrame(tick);
}
function cancelFrame(){
 cancelAnimationFrame(frameRequest);frameRequest=0;measurementStart=0;measurementFrames=0;
}
let preparedRenderer=null;
function prepareRenderer(){
 if(!preparedRenderer)preparedRenderer=(async()=>{
  await atlasReady;
  resizeRenderer();paintFallback(currentFrame(0));
  let readyRenderer=null;
  try{readyRenderer=createWebGLRenderer();}catch(err){console.warn('WebGL unavailable',err);}
  return readyRenderer||createCanvasRenderer();
 })();
 return preparedRenderer;
}
if(window.requestIdleCallback)window.requestIdleCallback(()=>prepareRenderer().catch(()=>{}),{timeout:1000});
else setTimeout(()=>prepareRenderer().catch(()=>{}),100);
export async function startFace(){
 if(state.active)return;
 try{
  renderer=await prepareRenderer();
  stage.classList.add('is-fallback-ready');
  resizeRenderer();state.renderer=renderer.name;state.active=true;startTime=performance.now();heldTime=0;
  render(0);
  if(renderer.name==='webgl')stage.classList.add('is-face-ready');
  requestFrame();
 }catch(error){console.warn('Не удалось запустить визуализацию',error);}
}
canvas.addEventListener('webglcontextlost',event=>{
 event.preventDefault();if(!state.active)return;
 state.contextLosses++;paintFallback(currentFrame(state.liquidTime));
 stage.classList.remove('is-face-ready');
 renderer=createCanvasRenderer();state.renderer=renderer.name;renderer.resize();requestFrame();
});
canvas.addEventListener('webglcontextrestored',()=>{
 if(!state.active)return;
 try{
  const fresh=createWebGLRenderer();if(!fresh)return;
  renderer=fresh;state.renderer=fresh.name;resizeRenderer();render();
  stage.classList.add('is-face-ready');requestFrame();
 }catch(err){console.warn('WebGL recovery unavailable',err);}
});
let resizeQueued=false;
window.addEventListener('resize',()=>{
 if(!state.active||resizeQueued)return;
 resizeQueued=true;
 requestAnimationFrame(()=>{resizeQueued=false;resizeRenderer();paintFallback(currentFrame(state.liquidTime));render();});
});
motionPreference.addEventListener?.('change',e=>{
 reduceMotion=e.matches;if(!state.active)return;
 if(reduceMotion){heldTime=state.liquidTime;cancelFrame();render(heldTime);}
 else{startTime=performance.now()-heldTime*1000;requestFrame();}
});
document.addEventListener('visibilitychange',()=>{
 if(!state.active)return;
 if(document.hidden){heldTime=state.liquidTime;paintFallback(currentFrame(heldTime));cancelFrame();}
 else{startTime=performance.now()-heldTime*1000;render(heldTime);requestFrame();}
});


// Read-only renderer diagnostics, separate from the music clock.
export function getVisualState() {
  return { ...state };
}
