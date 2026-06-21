import * as THREE from 'three';
import quadVert from './shaders/quad.vert?raw';
import blackholeFrag from './shaders/blackhole.frag?raw';
import brightFrag from './shaders/bright.frag?raw';
import blurFrag from './shaders/blur.frag?raw';
import compositeFrag from './shaders/composite.frag?raw';

// ──────────────────────────────────────────────────────────
//  Black Hole V3
//  Full-screen ray-traced black hole rendered into an HDR
//  buffer, then composited through a multi-stage bloom pipeline.
// ──────────────────────────────────────────────────────────

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
// This shader is fragment-heavy (volumetric disk + RK4 geodesics), so cap the
// device-pixel-ratio a little lower than v2; bloom hides the slight softening.
const DPR = Math.min(window.devicePixelRatio, 1.25);
renderer.setPixelRatio(DPR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.autoClear = false;
document.body.appendChild(renderer.domElement);

// Ortho scene with a single quad whose material we swap per pass.
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadGeo = new THREE.PlaneGeometry(2, 2);
const quad = new THREE.Mesh(quadGeo, null);
scene.add(quad);

function renderPass(material, target) {
  quad.material = material;
  renderer.setRenderTarget(target || null);
  renderer.clear();
  renderer.render(scene, camera);
}

// ── Render targets ────────────────────────────────────────
const rtOpts = {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: false,
  stencilBuffer: false,
};

let bufW = 0, bufH = 0;
let rtScene;
const bloom = []; // 3 mip levels, each { a, b, w, h }

function allocTargets(w, h) {
  bufW = w; bufH = h;
  if (rtScene) rtScene.dispose();
  rtScene = new THREE.WebGLRenderTarget(w, h, rtOpts);

  for (const lv of bloom) { lv.a.dispose(); lv.b.dispose(); }
  bloom.length = 0;
  let lw = Math.max(1, Math.floor(w / 2));
  let lh = Math.max(1, Math.floor(h / 2));
  for (let i = 0; i < 3; i++) {
    bloom.push({
      a: new THREE.WebGLRenderTarget(lw, lh, rtOpts),
      b: new THREE.WebGLRenderTarget(lw, lh, rtOpts),
      w: lw, h: lh,
    });
    lw = Math.max(1, Math.floor(lw / 2));
    lh = Math.max(1, Math.floor(lh / 2));
  }
}

// ── Materials ─────────────────────────────────────────────
const mainUniforms = {
  uTime:         { value: 0 },
  uResolution:   { value: new THREE.Vector2() },
  uCameraPos:    { value: new THREE.Vector3(0, 5, 22) },
  uCameraTarget: { value: new THREE.Vector3(0, 0, 0) },
  uFOV:          { value: 50 },
  uDiskTemp:     { value: 1.15 },
  uSpin:         { value: 0.0 },
  uSteps:        { value: 300 },
};
const mainMat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: blackholeFrag,
  uniforms: mainUniforms, depthTest: false, depthWrite: false,
});

const brightUniforms = {
  uScene:     { value: null },
  uThreshold: { value: 1.0 },
  uSoftKnee:  { value: 0.6 },
};
const brightMat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: brightFrag,
  uniforms: brightUniforms, depthTest: false, depthWrite: false,
});

const blurUniforms = {
  uTex:       { value: null },
  uDirection: { value: new THREE.Vector2() },
};
const blurMat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: blurFrag,
  uniforms: blurUniforms, depthTest: false, depthWrite: false,
});

const compUniforms = {
  uScene:         { value: null },
  uBloom1:        { value: null },
  uBloom2:        { value: null },
  uBloom3:        { value: null },
  uBloomStrength: { value: 0.9 },
  uExposure:      { value: 1.0 },
  uResolution:    { value: new THREE.Vector2() },
};
const compMat = new THREE.ShaderMaterial({
  vertexShader: quadVert, fragmentShader: compositeFrag,
  uniforms: compUniforms, depthTest: false, depthWrite: false,
});

// ── Bloom helpers ─────────────────────────────────────────
function blurLevel(lv) {
  // horizontal a → b
  blurMat.uniforms.uTex.value = lv.a.texture;
  blurMat.uniforms.uDirection.value.set(1 / lv.w, 0);
  renderPass(blurMat, lv.b);
  // vertical b → a
  blurMat.uniforms.uTex.value = lv.b.texture;
  blurMat.uniforms.uDirection.value.set(0, 1 / lv.h);
  renderPass(blurMat, lv.a);
}

function buildBloom() {
  // bright pass: scene → bloom[0].a
  brightUniforms.uScene.value = rtScene.texture;
  renderPass(brightMat, bloom[0].a);
  blurLevel(bloom[0]);
  // downsample + blur the chain
  for (let i = 1; i < bloom.length; i++) {
    blurMat.uniforms.uTex.value = bloom[i - 1].a.texture;
    blurMat.uniforms.uDirection.value.set(1 / bloom[i - 1].w, 0);
    renderPass(blurMat, bloom[i].a); // minified downsample
    blurLevel(bloom[i]);
  }
}

// ── Camera orbit (manual) ─────────────────────────────────
let orbitTheta = 0.4;
let orbitPhi = 80 * Math.PI / 180;
let orbitRadius = 22;
let targetTheta = orbitTheta;
let targetPhi = orbitPhi;
let targetRadius = orbitRadius;
let isDragging = false;
let autoRotate = true;
let lastMouse = { x: 0, y: 0 };

function updateCamera() {
  if (autoRotate && !isDragging) targetTheta += 0.0007;
  orbitTheta  += (targetTheta  - orbitTheta)  * 0.08;
  orbitPhi    += (targetPhi    - orbitPhi)    * 0.08;
  orbitRadius += (targetRadius - orbitRadius) * 0.08;
  const x = orbitRadius * Math.sin(orbitPhi) * Math.sin(orbitTheta);
  const y = orbitRadius * Math.cos(orbitPhi);
  const z = orbitRadius * Math.sin(orbitPhi) * Math.cos(orbitTheta);
  mainUniforms.uCameraPos.value.set(x, y, z);
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  isDragging = true; autoRotate = false;
  lastMouse.x = e.clientX; lastMouse.y = e.clientY;
});
window.addEventListener('pointerup', () => { isDragging = false; });
window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouse.x;
  const dy = e.clientY - lastMouse.y;
  lastMouse.x = e.clientX; lastMouse.y = e.clientY;
  targetTheta -= dx * 0.005;
  targetPhi = Math.max(0.08, Math.min(Math.PI - 0.08, targetPhi + dy * 0.005));
});
renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  targetRadius = Math.max(5, Math.min(70, targetRadius + e.deltaY * 0.02));
}, { passive: false });

// ── UI ────────────────────────────────────────────────────
function bindSlider(id, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', () => fn(parseFloat(el.value)));
  return el;
}
// Track when the user is actively dragging the inclination slider so the
// render loop doesn't fight it by writing orbitPhi back into the slider.
let inclinationActive = false;
const inclinationSlider = bindSlider('inclination', (v) => { targetPhi = v * Math.PI / 180; });
if (inclinationSlider) {
  inclinationSlider.addEventListener('pointerdown', () => { inclinationActive = true; });
  window.addEventListener('pointerup', () => { inclinationActive = false; });
}
bindSlider('diskTemp',  (v) => { mainUniforms.uDiskTemp.value = v; });
bindSlider('spin',      (v) => { mainUniforms.uSpin.value = v; });
bindSlider('exposure',  (v) => { compUniforms.uExposure.value = v; });
bindSlider('bloom',     (v) => { compUniforms.uBloomStrength.value = v; });

const qualitySelect = document.getElementById('quality');
if (qualitySelect) {
  qualitySelect.addEventListener('change', () => {
    mainUniforms.uSteps.value = parseInt(qualitySelect.value, 10);
  });
  mainUniforms.uSteps.value = parseInt(qualitySelect.value, 10);
}
const autoBtn = document.getElementById('autoRotate');
if (autoBtn) autoBtn.addEventListener('click', () => {
  autoRotate = !autoRotate;
  autoBtn.classList.toggle('active', autoRotate);
});

// ── Resize ────────────────────────────────────────────────
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  const pw = Math.floor(w * DPR), ph = Math.floor(h * DPR);
  allocTargets(pw, ph);
  mainUniforms.uResolution.value.set(pw, ph);
  compUniforms.uResolution.value.set(pw, ph);
}
window.addEventListener('resize', resize);
resize();

// ── Render loop ───────────────────────────────────────────
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  mainUniforms.uTime.value = t;
  updateCamera();

  // reflect camera-drag inclination into the slider, but never while the
  // user is dragging the slider itself (that would fight their input)
  if (inclinationSlider && isDragging && !inclinationActive) {
    inclinationSlider.value = (orbitPhi * 180 / Math.PI).toFixed(0);
  }

  // 1) ray-traced HDR scene
  renderPass(mainMat, rtScene);
  // 2) bloom chain
  buildBloom();
  // 3) composite to screen
  compUniforms.uScene.value  = rtScene.texture;
  compUniforms.uBloom1.value = bloom[0].a.texture;
  compUniforms.uBloom2.value = bloom[1].a.texture;
  compUniforms.uBloom3.value = bloom[2].a.texture;
  renderPass(compMat, null);
}
animate();
