import{d as J}from"./index.astro_astro_type_script_index_0_lang.OnZYw5U_.js";const Q=`
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,Z=`
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uGaze;
uniform float uBlink;
uniform float uHover;
uniform float uWarmth;

void main() {
  // Portrait coordinates are relative to the uncropped square, before CSS framing.
  vec2 pos = (vUv - vec2(0.5, 0.505)) / vec2(0.32, 0.345);
  float depth = 1.0 - smoothstep(0.12, 1.0, length(pos));
  vec2 uv = vUv - uGaze * depth * vec2(0.011, 0.008);
  vec2 center = uv.x < 0.49 ? vec2(0.380, 0.485) : vec2(0.579, 0.482);
  vec2 d = uv - center;
  float eye = 1.0 - smoothstep(0.35, 1.0, length(d / vec2(0.048, 0.036)));
  uv -= uGaze * vec2(0.006, 0.004) * eye;

  // Compress the painted pupils within the lenses, keeping the frames still.
  float lid = (1.0 - smoothstep(0.024, 0.046, abs(d.x)))
            * (1.0 - smoothstep(0.022, 0.036, abs(d.y)));
  float closedY = center.y + 0.030 * clamp((uv.y - center.y) * 180.0, -1.0, 1.0);
  uv.y = mix(uv.y, closedY, uBlink * lid);
  vec3 col = texture2D(uTex, uv).rgb;
  vec2 glint = (d - vec2(-0.009, -0.008) - uGaze * 0.009) * 150.0;
  col += vec3(0.18, 0.21, 0.25) * exp(-dot(glint, glint)) * uHover * (1.0 - uBlink);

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
`,ee=270,te=230,V=3800,re=175,c=new WeakMap,P=new Map;function ie(t){const s=P.get(t);if(s)return s;const r=new Promise((a,d)=>{const l=new Image;l.decoding="async",l.onload=()=>{typeof l.decode=="function"?l.decode().then(()=>a(l),()=>a(l)):a(l)},l.onerror=o=>{P.delete(t),d(o)},l.src=t});return P.set(t,r),r}function W(t,s,r,a=!1){const d=t.createShader(s);return d?(t.shaderSource(d,r),t.compileShader(d),!a&&!t.getShaderParameter(d,t.COMPILE_STATUS)?(t.deleteShader(d),null):d):null}function ne(t,s,r){const a=t.createTexture();return a?(t.activeTexture(t.TEXTURE0+s),t.bindTexture(t.TEXTURE_2D,a),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,0),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texImage2D(t.TEXTURE_2D,0,t.RGBA,t.RGBA,t.UNSIGNED_BYTE,r),a):null}function oe(t){if(t.dataset.gazeSrc)return t.dataset.gazeSrc;const s=t.parentElement?.querySelector("img");return s?.currentSrc||s?.getAttribute("src")||null}function ae(t){if(c.has(t)||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;const s=oe(t);if(!s)return;const r=t.getContext("webgl",{alpha:!1,antialias:!1,depth:!1,stencil:!1,preserveDrawingBuffer:!1,powerPreference:"low-power"});if(!r)return;const a=r.getExtension("KHR_parallel_shader_compile"),d=W(r,r.VERTEX_SHADER,Q,!!a),l=W(r,r.FRAGMENT_SHADER,Z,!!a);if(!d||!l)return;const o=r.createProgram();if(!o)return;if(r.attachShader(o,d),r.attachShader(o,l),r.linkProgram(o),r.deleteShader(d),r.deleteShader(l),!a&&!r.getProgramParameter(o,r.LINK_STATUS)){r.deleteProgram(o);return}const R=r.createBuffer();if(!R){r.deleteProgram(o);return}r.bindBuffer(r.ARRAY_BUFFER,R),r.bufferData(r.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),r.STATIC_DRAW);const O=Math.min(window.devicePixelRatio||1,J),q=Math.max(t.clientWidth||180,t.clientHeight||180),K=parseFloat(getComputedStyle(t).scale)||1,T=Math.min(512,Math.max(128,Math.round(q*O*K)));t.width=T,t.height=T,r.viewport(0,0,T,T);const e={uGazeLoc:null,uBlinkLoc:null,uHoverLoc:null,ready:!1,visible:!0,paused:!1,cx:0,cy:0,rectDirty:!0,lastRectAt:0,dynamicRect:t.dataset.gazeDynamic==="true",gx:0,gy:0,tx:0,ty:0,hover:0,targetHover:0,blinkStart:0,blinkVal:0,doubleBlinkPending:!1,blinkTimer:0,idleTimer:0,lastMoveAt:0,rafId:0,lastTime:0,tiltDegX:Number(t.dataset.gazeTiltX??"4.5"),tiltDegY:Number(t.dataset.gazeTiltY??"5.5"),setPaused:()=>{},destroy:()=>{}};let p=null;const $=i=>{if(!e.rectDirty&&(!e.dynamicRect||i-e.lastRectAt<180))return;const n=t.getBoundingClientRect();n.width===0||n.height===0||(e.cx=n.left+n.width*.5,e.cy=n.top+n.height*.5,e.rectDirty=!1,e.lastRectAt=i)};let S=Number.NaN,M=Number.NaN,_=Number.NaN,I=Number.NaN;const k=()=>{if(!e.ready)return;const i=S!==e.gx||M!==e.gy,n=I!==e.hover;if(i&&(r.uniform2f(e.uGazeLoc,e.gx,e.gy),S=e.gx,M=e.gy),_!==e.blinkVal&&(r.uniform1f(e.uBlinkLoc,e.blinkVal),_=e.blinkVal),n&&(r.uniform1f(e.uHoverLoc,e.hover),I=e.hover),r.drawArrays(r.TRIANGLES,0,3),!i&&!n)return;const h=(e.gx*e.tiltDegY).toFixed(2),f=(-e.gy*e.tiltDegX).toFixed(2),x=(1.02+e.hover*.025).toFixed(3);t.style.transform=`perspective(560px) scale(${x}) rotateY(${h}deg) rotateX(${f}deg)`},v=i=>{if(e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.paused||!e.visible||document.hidden)return;const n=i??3400+Math.random()*2800;e.blinkTimer=window.setTimeout(()=>{if(e.blinkTimer=0,!t.isConnected){e.destroy();return}e.ready&&e.visible&&!e.paused&&!document.hidden?(e.blinkStart=performance.now(),e.doubleBlinkPending=i===void 0&&Math.random()<.2,u()):!e.paused&&e.visible&&v()},n)};let U=0,D=0,m=!1;const B=i=>{if(e.rafId=0,!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused||document.hidden)return;m&&(m=!1,$(i),e.tx=Math.tanh((U-e.cx)/ee),e.ty=Math.tanh((D-e.cy)/te));const n=e.lastTime>0?Math.min(48,Math.max(4,i-e.lastTime)):16.67;e.lastTime=i;const h=1-Math.exp(-n/88),f=.16*(n/16.67);e.gx+=Math.max(-f,Math.min(f,(e.tx-e.gx)*h)),e.gy+=Math.max(-f,Math.min(f,(e.ty-e.gy)*h)),e.hover+=(e.targetHover-e.hover)*(1-Math.exp(-n/110));let x=!1;if(e.blinkStart>0){const E=(i-e.blinkStart)/re;E>=1?(e.blinkStart=0,e.blinkVal=0,e.doubleBlinkPending?(e.doubleBlinkPending=!1,v(135)):v()):(x=!0,e.blinkVal=E<.38?Math.sin(E/.38*Math.PI*.5):Math.cos((E-.38)/.62*Math.PI*.5))}const j=Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover);if(!x&&j<.0018){e.gx=e.tx,e.gy=e.ty,e.hover=e.targetHover,e.blinkVal=0,k(),g(i);return}k(),e.rafId=window.requestAnimationFrame(B)},u=()=>{!e.ready||!e.visible||e.paused||e.rafId!==0||(e.lastTime=0,e.rafId=window.requestAnimationFrame(B))},g=i=>{if(e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),e.tx===0&&e.ty===0)return;const n=Math.max(50,V-(i-e.lastMoveAt));e.idleTimer=window.setTimeout(()=>{if(e.idleTimer=0,!t.isConnected){e.destroy();return}if(performance.now()-e.lastMoveAt<V-32){g(performance.now());return}e.tx=0,e.ty=0,u()},n)},N=i=>{if(!t.isConnected){e.destroy();return}if(!e.ready||!e.visible||e.paused)return;const n=performance.now();U=i.clientX,D=i.clientY,m=!0,e.lastMoveAt=n,e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0),u(),e.rafId===0&&g(n)},b=()=>{m=!1,e.tx=0,e.ty=0,e.targetHover=0,u()},w=t.parentElement??t,C=()=>{e.targetHover=1,u()},z=()=>{e.targetHover=0,u()},y=()=>{e.rectDirty=!0},A=()=>{if(e.rectDirty=!0,!e.ready||!e.visible||e.paused||document.hidden)return;!e.blinkTimer&&!e.blinkStart&&v(2200+Math.random()*1400);const i=Math.abs(e.tx-e.gx)+Math.abs(e.ty-e.gy)+Math.abs(e.targetHover-e.hover);e.blinkStart||m||i>.002?u():e.idleTimer||g(performance.now())},F=new IntersectionObserver(i=>{const n=i[0];n&&(e.visible=n.isIntersecting,e.visible?A():(e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0)))},{rootMargin:"120px"});F.observe(t);const G=()=>{document.hidden?e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0):A()};window.addEventListener("pointermove",N,{capture:!0,passive:!0}),document.documentElement.addEventListener("mouseleave",b,{passive:!0}),window.addEventListener("blur",b,{passive:!0}),window.addEventListener("resize",y,{passive:!0}),window.addEventListener("scroll",y,{passive:!0}),document.addEventListener("visibilitychange",G),w.addEventListener("mouseenter",C,{passive:!0}),w.addEventListener("mouseleave",z,{passive:!0}),e.setPaused=i=>{e.paused!==i&&(e.paused=i,i?(m=!1,e.rafId!==0&&(window.cancelAnimationFrame(e.rafId),e.rafId=0),e.blinkTimer&&(window.clearTimeout(e.blinkTimer),e.blinkTimer=0),e.idleTimer&&(window.clearTimeout(e.idleTimer),e.idleTimer=0)):A())},e.destroy=()=>{e.rafId!==0&&window.cancelAnimationFrame(e.rafId),e.idleTimer&&window.clearTimeout(e.idleTimer),e.blinkTimer&&window.clearTimeout(e.blinkTimer),F.disconnect(),window.removeEventListener("pointermove",N,!0),document.documentElement.removeEventListener("mouseleave",b),window.removeEventListener("blur",b),window.removeEventListener("resize",y),window.removeEventListener("scroll",y),document.removeEventListener("visibilitychange",G),w.removeEventListener("mouseenter",C),w.removeEventListener("mouseleave",z),p&&r.deleteTexture(p),r.deleteBuffer(R),r.deleteProgram(o),c.delete(t)},c.set(t,e);let L=!1,H=!1;const X=()=>{e.ready||!L||!H||(e.ready=!0,e.rectDirty=!0,k(),t.dataset.gazeReady="true",!e.paused&&e.visible&&v(2600+Math.random()*1400))},Y=()=>{if(L||!c.has(t))return;if(!r.getProgramParameter(o,r.LINK_STATUS)){e.destroy();return}r.useProgram(o);const i=r.getAttribLocation(o,"aPos");r.enableVertexAttribArray(i),r.vertexAttribPointer(i,2,r.FLOAT,!1,0,0),r.uniform1i(r.getUniformLocation(o,"uTex"),0),e.uGazeLoc=r.getUniformLocation(o,"uGaze"),e.uBlinkLoc=r.getUniformLocation(o,"uBlink"),e.uHoverLoc=r.getUniformLocation(o,"uHover"),r.uniform1f(r.getUniformLocation(o,"uWarmth"),t.dataset.gazeWarmth==="true"?1:0),L=!0,X()};if(a){const i=()=>{c.has(t)&&(r.getProgramParameter(o,a.COMPLETION_STATUS_KHR)?Y():window.setTimeout(i,24))};window.setTimeout(i,0)}else Y();ie(s).then(i=>{window.setTimeout(()=>{if(c.get(t)===e){if(t.isConnected&&(p=ne(r,0,i)),!p){e.destroy();return}H=!0,X()}},0)}).catch(()=>e.destroy())}function le(t=document){const s=t.querySelectorAll("canvas[data-gaze-portrait]");for(const r of s)c.has(r)||ae(r)}function de(t,s){const r=t.querySelectorAll("canvas[data-gaze-portrait]");for(const a of r)c.get(a)?.setPaused(s)}export{le as initGazeAvatars,de as setGazeAvatarsPaused};
