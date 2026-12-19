import{d as j}from"./index.astro_astro_type_script_index_0_lang.ZeJjrOnb.js";const J=`
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,Q=`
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
`,Z=270,ee=230,H=3800,te=175,c=new WeakMap,N=new Map;function X(t){const n=N.get(t);if(n)return n;const l=new Promise((r,s)=>{const d=new Image;d.decoding="async",d.onload=()=>{typeof d.decode=="function"?d.decode().then(()=>r(d),()=>r(d)):r(d)},d.onerror=f=>s(f),d.src=t});return N.set(t,l),l}function W(t,n,l,r=!1){const s=t.createShader(n);return s?(t.shaderSource(s,l),t.compileShader(s),!r&&!t.getShaderParameter(s,t.COMPILE_STATUS)?(t.deleteShader(s),null):s):null}function Y(t,n,l){const r=t.createTexture();return r?(t.activeTexture(t.TEXTURE0+n),t.bindTexture(t.TEXTURE_2D,r),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,0),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texImage2D(t.TEXTURE_2D,0,t.RGBA,t.RGBA,t.UNSIGNED_BYTE,l),r):null}function re(t){if(t.dataset.gazeSrc)return t.dataset.gazeSrc;const n=t.parentElement?.querySelector("img");return n?.currentSrc||n?.getAttribute("src")||null}function ie(t){if(c.has(t)||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;const n=t.dataset.gazeMask,l=re(t);if(!n||!l)return;const r=t.getContext("webgl",{alpha:!1,antialias:!1,depth:!1,stencil:!1,preserveDrawingBuffer:!1,powerPreference:"low-power"});if(!r)return;const s=r.getExtension("KHR_parallel_shader_compile"),d=W(r,r.VERTEX_SHADER,J,!!s),f=W(r,r.FRAGMENT_SHADER,Q,!!s);if(!d||!f)return;const a=r.createProgram();if(!a)return;if(r.attachShader(a,d),r.attachShader(a,f),r.linkProgram(a),r.deleteShader(d),r.deleteShader(f),!s&&!r.getProgramParameter(a,r.LINK_STATUS)){r.deleteProgram(a);return}const k=r.createBuffer();if(!k){r.deleteProgram(a);return}r.bindBuffer(r.ARRAY_BUFFER,k),r.bufferData(r.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),r.STATIC_DRAW);const V=Math.min(window.devicePixelRatio||1,j),O=Math.max(t.clientWidth||180,t.clientHeight||180),T=Math.min(512,Math.max(128,Math.round(O*V)));t.width=T,t.height=T,r.viewport(0,0,T,T);const e={canvas:t,gl:r,program:a,uGazeLoc:null,uBlinkLoc:null,uHoverLoc:null,uWarmthLoc:null,ready:!1,visible:!0,paused:!1,cx:0,cy:0,rectDirty:!0,lastRectAt:0,dynamicRect:t.dataset.gazeDynamic==="true",gx:0,gy:0,tx:0,ty:0,hover:0,targetHover:0,blinkStart:0,blinkVal:0,doubleBlinkPending:!1,blinkTimer:0,idleTimer:0,lastMoveAt:0,rafId:0,lastTime:0,warmth:t.dataset.gazeWarmth==="true"?1:0,tiltDegX:Number(t.dataset.gazeTiltX??"4.5"),tiltDegY:Number(t.dataset.gazeTiltY??"5.5"),setPaused:()=>{},destroy:()=>{}};let g=null,p=null;const K=i=>{if(!e.rectDirty&&(!e.dynamicRect||i-e.lastRectAt<180))return;const o=t.getBoundingClientRect();o.width===0||o.height===0||(e.cx=o.left+o.width*.5,e.cy=o.top+o.height*.5,e.rectDirty=!1,e.lastRectAt=i)},M=()=>{if(!e.ready)return;e.gl.useProgram(e.program),e.gl.uniform2f(e.uGazeLoc,e.gx,e.gy),e.gl.uniform1f(e.uBlinkLoc,e.blinkVal),e.gl.uniform1f(e.uHoverLoc,e.hover),e.gl.uniform1f(e.uWarmthLoc,e.warmth),e.gl.drawArrays(e.gl.TRIANGLES,0,3);const i=(e.gx*e.tiltDegY).toFixed(2),o=(-e.gy*e.tiltDegX).toFixed(2),h=(1.02+e.hover*.025).toFixed(3);t.style.transform=`perspective(560px) scale(${h}) rotateY(${i}deg) rotateX(${o}deg)`},m=i=>{if(e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.paused||!e.visible||document.hidden)return;const o=i??3400+Math.random()*2800;e.blinkTimer=window.setTimeout(()=>{if(e.blinkTimer=0,!t.isConnected){e.destroy();return}e.ready&&e.visible&&!e.paused&&!document.hidden?(e.blinkStart=performance.now(),e.doubleBlinkPending=i===void 0&&Math.random()<.2,u()):!e.paused&&e.visible&&m()},o)};let A=0,L=0,v=!1;const P=i=>{if(e.rafId=0,!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused||document.hidden)return;v&&(v=!1,K(i),e.tx=Math.tanh((A-e.cx)/Z),e.ty=Math.tanh((L-e.cy)/ee));const o=e.lastTime>0?Math.min(48,Math.max(4,i-e.lastTime)):16.67;e.lastTime=i;const h=1-Math.exp(-o/88),b=.16*(o/16.67);e.gx+=Math.max(-b,Math.min(b,(e.tx-e.gx)*h)),e.gy+=Math.max(-b,Math.min(b,(e.ty-e.gy)*h)),e.hover+=(e.targetHover-e.hover)*(1-Math.exp(-o/110));let F=!1;if(e.blinkStart>0){const E=(i-e.blinkStart)/te;E>=1?(e.blinkStart=0,e.blinkVal=0,e.doubleBlinkPending?(e.doubleBlinkPending=!1,m(135)):m()):(F=!0,e.blinkVal=E<.38?Math.sin(E/.38*Math.PI*.5):Math.cos((E-.38)/.62*Math.PI*.5))}const $=Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover);if(!F&&$<.0018){e.gx=e.tx,e.gy=e.ty,e.hover=e.targetHover,e.blinkVal=0,M(),S(i);return}M(),e.rafId=window.requestAnimationFrame(P)},u=()=>{!e.ready||!e.visible||e.paused||e.rafId!==0||(e.lastTime=0,e.rafId=window.requestAnimationFrame(P))},S=i=>{if(e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),e.tx===0&&e.ty===0)return;const o=Math.max(50,H-(i-e.lastMoveAt));e.idleTimer=window.setTimeout(()=>{if(e.idleTimer=0,!t.isConnected){e.destroy();return}if(performance.now()-e.lastMoveAt<H-32){S(performance.now());return}e.tx=0,e.ty=0,u()},o)},_=i=>{if(!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused)return;const o=performance.now();A=i.clientX,L=i.clientY,v=!0,e.lastMoveAt=o,e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),u(),e.rafId===0&&S(o)},y=()=>{v=!1,e.tx=0,e.ty=0,e.targetHover=0,u()},x=t.parentElement??t,C=()=>{e.targetHover=1,u()},D=()=>{e.targetHover=0,u()},w=()=>{e.rectDirty=!0},I=new IntersectionObserver(i=>{const o=i[0];o&&(e.visible=o.isIntersecting,e.visible?(e.rectDirty=!0,e.ready&&!e.paused&&!e.blinkTimer&&e.blinkStart===0&&m(2200+Math.random()*1400),Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)>.002&&u()):(e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0)))},{rootMargin:"120px"});I.observe(t);const U=()=>{document.hidden?e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0):e.ready&&e.visible&&!e.paused&&!e.blinkTimer&&e.blinkStart===0&&m(2200+Math.random()*1400)};window.addEventListener("pointermove",_,{capture:!0,passive:!0}),document.documentElement.addEventListener("mouseleave",y,{passive:!0}),window.addEventListener("blur",y,{passive:!0}),window.addEventListener("resize",w,{passive:!0}),window.addEventListener("scroll",w,{passive:!0}),document.addEventListener("visibilitychange",U),x.addEventListener("mouseenter",C,{passive:!0}),x.addEventListener("mouseleave",D,{passive:!0}),e.setPaused=i=>{e.paused!==i&&(e.paused=i,i?(v=!1,e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0)):e.ready&&e.visible&&(e.rectDirty=!0,!e.blinkTimer&&e.blinkStart===0&&m(2200+Math.random()*1400),Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover)>.002&&u()))},e.destroy=()=>{e.rafId!==0&&window.cancelAnimationFrame(e.rafId),e.idleTimer&&window.clearTimeout(e.idleTimer),e.blinkTimer&&window.clearTimeout(e.blinkTimer),I.disconnect(),window.removeEventListener("pointermove",_,!0),document.documentElement.removeEventListener("mouseleave",y),window.removeEventListener("blur",y),window.removeEventListener("resize",w),window.removeEventListener("scroll",w),document.removeEventListener("visibilitychange",U),x.removeEventListener("mouseenter",C),x.removeEventListener("mouseleave",D),g&&r.deleteTexture(g),p&&r.deleteTexture(p),r.deleteBuffer(k),r.deleteProgram(a),c.delete(t)},c.set(t,e);let R=!1,B=!1;const z=()=>{e.ready||!R||!B||(e.ready=!0,e.rectDirty=!0,M(),t.dataset.gazeReady="true",!e.paused&&e.visible&&m(2600+Math.random()*1400))},G=()=>{if(R||!c.has(t))return;if(!r.getProgramParameter(a,r.LINK_STATUS)){e.destroy();return}r.useProgram(a);const i=r.getAttribLocation(a,"aPos");r.enableVertexAttribArray(i),r.vertexAttribPointer(i,2,r.FLOAT,!1,0,0),r.uniform1i(r.getUniformLocation(a,"uTex"),0),r.uniform1i(r.getUniformLocation(a,"uMask"),1),e.uGazeLoc=r.getUniformLocation(a,"uGaze"),e.uBlinkLoc=r.getUniformLocation(a,"uBlink"),e.uHoverLoc=r.getUniformLocation(a,"uHover"),e.uWarmthLoc=r.getUniformLocation(a,"uWarmth"),R=!0,z()};if(s){const i=()=>{c.has(t)&&(r.getProgramParameter(a,s.COMPLETION_STATUS_KHR)?G():window.setTimeout(i,24))};window.setTimeout(i,0)}else G();const q=(i,o)=>{if(!(!t.isConnected||!c.has(t))){if(g=Y(r,0,i),!g){e.destroy();return}window.setTimeout(()=>{if(!(!t.isConnected||!c.has(t))){if(p=Y(r,1,o),!p){e.destroy();return}B=!0,z()}},0)}};Promise.all([X(l),X(n)]).then(([i,o])=>{window.setTimeout(()=>q(i,o),0)}).catch(()=>{e.destroy()})}function ae(t=document){const n=t.querySelectorAll("canvas[data-gaze-mask]");for(const l of n)c.has(l)||ie(l)}function ne(t,n){const l=t.querySelectorAll("canvas[data-gaze-mask]");for(const r of l)c.get(r)?.setPaused(n)}export{ae as initGazeAvatars,ne as setGazeAvatarsPaused};
