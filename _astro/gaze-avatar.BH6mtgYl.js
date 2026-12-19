import{d as te}from"./index.astro_astro_type_script_index_0_lang.D8yRLogq.js";const re=`
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,ie=`
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform sampler2D uMask;
uniform vec2 uGaze;
uniform float uBlink;
uniform float uHover;
uniform float uWarmth;

void main() {
  vec2 uv = (vUv - 0.5) * 0.962 + 0.5;

  float d0 = texture2D(uMask, uv).b;
  vec2 roughShift = -uGaze * (d0 - 0.35) * vec2(0.020, 0.016);
  float d1 = texture2D(uMask, clamp(uv + roughShift, 0.002, 0.998)).b;
  float depth = mix(d0, d1, 0.55);

  vec2 headShift = -uGaze * (depth - 0.35) * vec2(0.024, 0.019);
  vec2 wuv = clamp(uv + headShift, 0.002, 0.998);

  vec3 col = texture2D(uTex, wuv).rgb;
  vec3 m = texture2D(uMask, wuv).rgb;
  float aperture = m.r;

  if (aperture > 0.008) {
    vec2 eyeC = wuv.x < 0.5 ? vec2(0.3164, 0.5000) : vec2(0.6895, 0.4355);
    vec2 eyeR = wuv.x < 0.5 ? vec2(0.0898, 0.0820) : vec2(0.0938, 0.0840);
    vec2 dEye = wuv - eyeC;
    const float CS = 0.9820;
    const float SN = 0.1889;
    float lx = (dEye.x * CS - dEye.y * SN) / eyeR.x;
    float ly = (dEye.x * SN + dEye.y * CS) / eyeR.y;

    vec2 irisShift = uGaze * vec2(0.0195, 0.0145);
    vec2 irisUv = clamp(wuv - irisShift, 0.002, 0.998);
    float irisMask = smoothstep(0.08, 0.72, texture2D(uMask, irisUv).g);
    vec3 irisCol = texture2D(uTex, irisUv).rgb;

    float lidAo = smoothstep(-0.82, 0.18, ly);
    vec3 scleraCol = mix(vec3(0.73, 0.76, 0.87), vec3(0.948, 0.928, 0.952), lidAo);
    scleraCol *= 1.0 - 0.055 * min(1.2, lx * lx);

    vec3 eyeCol = mix(scleraCol, irisCol, irisMask);

    vec2 glintPos = vec2(-0.20, -0.28) + uGaze * vec2(0.30, 0.22);
    vec2 dg = (vec2(lx, ly) - glintPos) * 5.0;
    float glint = exp(-dot(dg, dg));
    eyeCol += vec3(0.96, 0.98, 1.0) * glint * (0.24 + 0.20 * uHover) * irisMask;

    if (uBlink > 0.002) {
      float arch = -0.20 * (1.0 - min(1.0, lx * lx));
      float lidEdge = mix(-1.12, 0.78, uBlink) + arch * (1.0 - 0.55 * uBlink);
      float lowerEdge = mix(1.08, 0.75, uBlink);

      float upperClosed = 1.0 - smoothstep(lidEdge - 0.065, lidEdge + 0.065, ly);
      float lowerClosed = smoothstep(lowerEdge - 0.055, lowerEdge + 0.055, ly);
      float closed = clamp(upperClosed + lowerClosed, 0.0, 1.0);

      vec3 lidSkin = mix(vec3(0.80, 0.72, 0.79), vec3(0.875, 0.775, 0.815), smoothstep(-0.9, 0.7, ly));
      float lashDist = (ly - lidEdge) / 0.08;
      float lash = exp(-lashDist * lashDist) * smoothstep(0.02, 0.18, uBlink) * (1.0 - smoothstep(0.72, 1.04, abs(lx)));
      vec3 closedCol = mix(lidSkin, vec3(0.14, 0.17, 0.30), lash * 0.92);

      eyeCol = mix(eyeCol, closedCol, closed);
    }

    col = mix(col, eyeCol, smoothstep(0.05, 0.86, aperture));
  }

  vec2 lit = (vUv - 0.5) * 2.0;
  float rim = dot(lit, uGaze) * 0.028 * depth;
  col = clamp(col + vec3(rim), 0.0, 1.0);

  if (uWarmth > 0.001) {
    vec3 c = (col - 0.5) * 1.03 + 0.5;
    vec3 sep = vec3(
      dot(c, vec3(0.393, 0.769, 0.189)),
      dot(c, vec3(0.349, 0.686, 0.168)),
      dot(c, vec3(0.272, 0.534, 0.131))
    );
    col = mix(col, clamp(mix(c, sep, 0.08), 0.0, 1.0), uWarmth);
  }

  gl_FragColor = vec4(col, 1.0);
}
`,oe=270,ne=230,O=3800,ae=175,c=new WeakMap,L=new Map;function K(t){const a=L.get(t);if(a)return a;const l=new Promise((r,s)=>{const d=new Image;d.decoding="async",d.onload=()=>{typeof d.decode=="function"?d.decode().then(()=>r(d),()=>r(d)):r(d)},d.onerror=v=>{L.delete(t),s(v)},d.src=t});return L.set(t,l),l}function q(t,a,l,r=!1){const s=t.createShader(a);return s?(t.shaderSource(s,l),t.compileShader(s),!r&&!t.getShaderParameter(s,t.COMPILE_STATUS)?(t.deleteShader(s),null):s):null}function $(t,a,l){const r=t.createTexture();return r?(t.activeTexture(t.TEXTURE0+a),t.bindTexture(t.TEXTURE_2D,r),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,0),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texImage2D(t.TEXTURE_2D,0,t.RGBA,t.RGBA,t.UNSIGNED_BYTE,l),r):null}function le(t){if(t.dataset.gazeSrc)return t.dataset.gazeSrc;const a=t.parentElement?.querySelector("img");return a?.currentSrc||a?.getAttribute("src")||null}function se(t){if(c.has(t)||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;const a=t.dataset.gazeMask,l=le(t);if(!a||!l)return;const r=t.getContext("webgl",{alpha:!1,antialias:!1,depth:!1,stencil:!1,preserveDrawingBuffer:!1,powerPreference:"low-power"});if(!r)return;const s=r.getExtension("KHR_parallel_shader_compile"),d=q(r,r.VERTEX_SHADER,re,!!s),v=q(r,r.FRAGMENT_SHADER,ie,!!s);if(!d||!v)return;const n=r.createProgram();if(!n)return;if(r.attachShader(n,d),r.attachShader(n,v),r.linkProgram(n),r.deleteShader(d),r.deleteShader(v),!s&&!r.getProgramParameter(n,r.LINK_STATUS)){r.deleteProgram(n);return}const M=r.createBuffer();if(!M){r.deleteProgram(n);return}r.bindBuffer(r.ARRAY_BUFFER,M),r.bufferData(r.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),r.STATIC_DRAW);const j=Math.min(window.devicePixelRatio||1,te),J=Math.max(t.clientWidth||180,t.clientHeight||180),p=Math.min(512,Math.max(128,Math.round(J*j)));t.width=p,t.height=p,r.viewport(0,0,p,p);const e={uGazeLoc:null,uBlinkLoc:null,uHoverLoc:null,ready:!1,visible:!0,paused:!1,cx:0,cy:0,rectDirty:!0,lastRectAt:0,dynamicRect:t.dataset.gazeDynamic==="true",gx:0,gy:0,tx:0,ty:0,hover:0,targetHover:0,blinkStart:0,blinkVal:0,doubleBlinkPending:!1,blinkTimer:0,idleTimer:0,lastMoveAt:0,rafId:0,lastTime:0,tiltDegX:Number(t.dataset.gazeTiltX??"4.5"),tiltDegY:Number(t.dataset.gazeTiltY??"5.5"),setPaused:()=>{},destroy:()=>{}};let g=null,x=null;const Q=i=>{if(!e.rectDirty&&(!e.dynamicRect||i-e.lastRectAt<180))return;const o=t.getBoundingClientRect();o.width===0||o.height===0||(e.cx=o.left+o.width*.5,e.cy=o.top+o.height*.5,e.rectDirty=!1,e.lastRectAt=i)};let C=Number.NaN,_=Number.NaN,I=Number.NaN,D=Number.NaN;const R=()=>{if(!e.ready)return;const i=C!==e.gx||_!==e.gy,o=D!==e.hover;if(i&&(r.uniform2f(e.uGazeLoc,e.gx,e.gy),C=e.gx,_=e.gy),I!==e.blinkVal&&(r.uniform1f(e.uBlinkLoc,e.blinkVal),I=e.blinkVal),o&&(r.uniform1f(e.uHoverLoc,e.hover),D=e.hover),r.drawArrays(r.TRIANGLES,0,3),!i&&!o)return;const T=(e.gx*e.tiltDegY).toFixed(2),f=(-e.gy*e.tiltDegX).toFixed(2),k=(1.02+e.hover*.025).toFixed(3);t.style.transform=`perspective(560px) scale(${k}) rotateY(${T}deg) rotateX(${f}deg)`},h=i=>{if(e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.paused||!e.visible||document.hidden)return;const o=i??3400+Math.random()*2800;e.blinkTimer=window.setTimeout(()=>{if(e.blinkTimer=0,!t.isConnected){e.destroy();return}e.ready&&e.visible&&!e.paused&&!document.hidden?(e.blinkStart=performance.now(),e.doubleBlinkPending=i===void 0&&Math.random()<.2,u()):!e.paused&&e.visible&&h()},o)};let U=0,B=0,m=!1;const N=i=>{if(e.rafId=0,!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused||document.hidden)return;m&&(m=!1,Q(i),e.tx=Math.tanh((U-e.cx)/oe),e.ty=Math.tanh((B-e.cy)/ne));const o=e.lastTime>0?Math.min(48,Math.max(4,i-e.lastTime)):16.67;e.lastTime=i;const T=1-Math.exp(-o/88),f=.16*(o/16.67);e.gx+=Math.max(-f,Math.min(f,(e.tx-e.gx)*T)),e.gy+=Math.max(-f,Math.min(f,(e.ty-e.gy)*T)),e.hover+=(e.targetHover-e.hover)*(1-Math.exp(-o/110));let k=!1;if(e.blinkStart>0){const S=(i-e.blinkStart)/ae;S>=1?(e.blinkStart=0,e.blinkVal=0,e.doubleBlinkPending?(e.doubleBlinkPending=!1,h(135)):h()):(k=!0,e.blinkVal=S<.38?Math.sin(S/.38*Math.PI*.5):Math.cos((S-.38)/.62*Math.PI*.5))}const ee=Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover);if(!k&&ee<.0018){e.gx=e.tx,e.gy=e.ty,e.hover=e.targetHover,e.blinkVal=0,R(),y(i);return}R(),e.rafId=window.requestAnimationFrame(N)},u=()=>{!e.ready||!e.visible||e.paused||e.rafId!==0||(e.lastTime=0,e.rafId=window.requestAnimationFrame(N))},y=i=>{if(e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),e.tx===0&&e.ty===0)return;const o=Math.max(50,O-(i-e.lastMoveAt));e.idleTimer=window.setTimeout(()=>{if(e.idleTimer=0,!t.isConnected){e.destroy();return}if(performance.now()-e.lastMoveAt<O-32){y(performance.now());return}e.tx=0,e.ty=0,u()},o)},z=i=>{if(!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused)return;const o=performance.now();U=i.clientX,B=i.clientY,m=!0,e.lastMoveAt=o,e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),u(),e.rafId===0&&y(o)},w=()=>{m=!1,e.tx=0,e.ty=0,e.targetHover=0,u()},b=t.parentElement??t,G=()=>{e.targetHover=1,u()},H=()=>{e.targetHover=0,u()},E=()=>{e.rectDirty=!0},A=()=>{if(e.rectDirty=!0,!e.ready||!e.visible||e.paused||document.hidden)return;!e.blinkTimer&&!e.blinkStart&&h(2200+Math.random()*1400);const i=Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover);e.blinkStart||m||i>.002?u():e.idleTimer||y(performance.now())},F=new IntersectionObserver(i=>{const o=i[0];o&&(e.visible=o.isIntersecting,e.visible?A():(e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0)))},{rootMargin:"120px"});F.observe(t);const X=()=>{document.hidden?e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0):A()};window.addEventListener("pointermove",z,{capture:!0,passive:!0}),document.documentElement.addEventListener("mouseleave",w,{passive:!0}),window.addEventListener("blur",w,{passive:!0}),window.addEventListener("resize",E,{passive:!0}),window.addEventListener("scroll",E,{passive:!0}),document.addEventListener("visibilitychange",X),b.addEventListener("mouseenter",G,{passive:!0}),b.addEventListener("mouseleave",H,{passive:!0}),e.setPaused=i=>{e.paused!==i&&(e.paused=i,i?(m=!1,e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0)):A())},e.destroy=()=>{e.rafId!==0&&window.cancelAnimationFrame(e.rafId),e.idleTimer&&window.clearTimeout(e.idleTimer),e.blinkTimer&&window.clearTimeout(e.blinkTimer),F.disconnect(),window.removeEventListener("pointermove",z,!0),document.documentElement.removeEventListener("mouseleave",w),window.removeEventListener("blur",w),window.removeEventListener("resize",E),window.removeEventListener("scroll",E),document.removeEventListener("visibilitychange",X),b.removeEventListener("mouseenter",G),b.removeEventListener("mouseleave",H),g&&r.deleteTexture(g),x&&r.deleteTexture(x),r.deleteBuffer(M),r.deleteProgram(n),c.delete(t)},c.set(t,e);let P=!1,Y=!1;const V=()=>{e.ready||!P||!Y||(e.ready=!0,e.rectDirty=!0,R(),t.dataset.gazeReady="true",!e.paused&&e.visible&&h(2600+Math.random()*1400))},W=()=>{if(P||!c.has(t))return;if(!r.getProgramParameter(n,r.LINK_STATUS)){e.destroy();return}r.useProgram(n);const i=r.getAttribLocation(n,"aPos");r.enableVertexAttribArray(i),r.vertexAttribPointer(i,2,r.FLOAT,!1,0,0),r.uniform1i(r.getUniformLocation(n,"uTex"),0),r.uniform1i(r.getUniformLocation(n,"uMask"),1),e.uGazeLoc=r.getUniformLocation(n,"uGaze"),e.uBlinkLoc=r.getUniformLocation(n,"uBlink"),e.uHoverLoc=r.getUniformLocation(n,"uHover"),r.uniform1f(r.getUniformLocation(n,"uWarmth"),t.dataset.gazeWarmth==="true"?1:0),P=!0,V()};if(s){const i=()=>{c.has(t)&&(r.getProgramParameter(n,s.COMPLETION_STATUS_KHR)?W():window.setTimeout(i,24))};window.setTimeout(i,0)}else W();const Z=(i,o)=>{if(!(!t.isConnected||!c.has(t))){if(g=$(r,0,i),!g){e.destroy();return}window.setTimeout(()=>{if(!(!t.isConnected||!c.has(t))){if(x=$(r,1,o),!x){e.destroy();return}Y=!0,V()}},0)}};Promise.all([K(l),K(a)]).then(([i,o])=>{window.setTimeout(()=>Z(i,o),0)}).catch(()=>{e.destroy()})}function ce(t=document){const a=t.querySelectorAll("canvas[data-gaze-mask]");for(const l of a)c.has(l)||se(l)}function ue(t,a){const l=t.querySelectorAll("canvas[data-gaze-mask]");for(const r of l)c.get(r)?.setPaused(a)}export{ce as initGazeAvatars,ue as setGazeAvatarsPaused};
