// Shared geometry and texture sampling for the liquid portrait.
export const vertexShader = `
  precision highp float;
  attribute vec2 aPos;
  uniform vec2 uSize,uDome;
  uniform float uRadius,uTime,uPhase;
  varying vec2 vUV;
  varying float vContour;
  void main(){
   vec2 screenUV=vec2((aPos.x+1.)*.5,(1.-aPos.y)*.5);
   vec2 p=screenUV*uSize;
   float s=min(uSize.x,uSize.y);
   float margin=max(7.,s*.010);
   float gap=max(8.,s*.011);
   float r=max(11.,s*.025);
   vec2 q=abs(p-uSize*.5)-(uSize*.5-vec2(margin))+vec2(r);
   float wall=r-length(max(q,0.))-min(max(q.x,q.y),0.);
   wall+=max(1.6,s*.0034)*(.65*sin(screenUV.x*13.+screenUV.y*4.+uTime*.93)+.35*sin(screenUV.y*14.-screenUV.x*4.-uTime*.71));
   vec2 rel=p-uDome;
   float d=max(length(rel),1.);
   vec2 normal=rel/d;
   float arc=d-uRadius-gap;
   arc-=max(1.5,s*.0035)*(.72*sin(normal.x*6.4-normal.y*3.+uTime*.83)+.28*sin(normal.y*7.+uTime*.69));
   float blendR=max(10.,s*.024);
   float k=max(blendR-abs(wall-arc),0.)/blendR;
   vContour=min(wall,arc)-k*k*blendR*.25;

   float x=(d-uRadius-gap)/(uRadius*.52+s*.045);
   float x2=x*x;
   float pressure=min(uRadius*.15,s*.058)/(1.+2.*x2+x2*x2);
   vec2 uv=(p-normal*pressure)/uSize;
   vec2 bias=min(vec2(.15),max(vec2(0.),uSize/uSize.yx-1.)*.22);
   vec2 c=uv-.5;
   uv+=bias*c*(1.-4.*c*c);
   float nearEdge=1.-smoothstep(0.,s*.11,max(0.,min(wall,arc)));
   vec2 edgeWave=vec2(sin(screenUV.y*15.+uTime*.89),sin(screenUV.x*13.-uTime*.81));
   uv+=s*.0055*edgeWave*nearEdge/uSize;
   vec2 room=clamp(uv,0.,1.);
   float envelope=16.*room.x*(1.-room.x)*room.y*(1.-room.y);
   uv=clamp(uv+envelope*uPhase*.008*vec2(2.*room.y-1.,2.*room.x-1.),0.,1.);
   vUV=uv*vec2(.972,.984)+vec2(.014,.008);
   gl_Position=vec4(aPos,0.,1.);
  }`;

export const fragmentShader = `
  precision highp float;
  varying vec2 vUV;
  varying float vContour;
  uniform sampler2D uTexture,uNext;
  uniform vec2 uTile,uNextTile;
  uniform float uMix,uFeather;
  const vec3 BLUE=vec3(37.,56.,218.)/255.;
  void main(){
   if(vContour<=0.){gl_FragColor=vec4(BLUE,1.);return;}
   // The mesh handles all nonlinear geometry once per vertex. Every display
   // pixel now needs only a texture sample and two short smooth transitions.
   vec2 offset=vUV*(383.0/3104.0);
   vec3 color=texture2D(uTexture,uTile+offset).rgb;
   if(uMix>.015)color=mix(color,texture2D(uNext,uNextTile+offset).rgb,uMix);
   float m=smoothstep(.018,.075,length(color-BLUE));
   gl_FragColor=vec4(mix(BLUE,color,m*smoothstep(0.,uFeather,vContour)),1.);
  }`;
