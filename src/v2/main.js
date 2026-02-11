import * as THREE from 'three';
import vertexShader from './shaders/blackhole.vert?raw';
import fragmentShader from './shaders/blackhole.frag?raw';

// ──────────────────────────────────────────────
//  V2 — Fully ray-traced black hole on a full-screen quad
//  All rendering happens in the fragment shader.
//  Camera is controlled via orbit parameters → uniforms.
// ──────────────────────────────────────────────

// ---- Renderer ----
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
document.body.appendChild(renderer.domElement);

// ---- Ortho scene for full-screen quad ----
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---- Uniforms ----
const uniforms = {
  uTime:         { value: 0.0 },
  uResolution:   { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
  uCameraPos:    { value: new THREE.Vector3(0, 5, 20) },
  uCameraTarget: { value: new THREE.Vector3(0, 0, 0) },
  uFOV:          { value: 50.0 },
  uDiskTemp:     { value: 1.15 },
  uSpin:         { value: 0.0 },
};

const material = new THREE.ShaderMaterial({
  vertexShader,
  fragmentShader,
  uniforms,
  depthWrite: false,
  depthTest: false,
});

const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
scene.add(quad);

// ──────────────────────────────────────────────
//  Camera orbit controls (manual — no OrbitControls dependency)
// ──────────────────────────────────────────────
let orbitTheta = 0.0;           // horizontal angle (radians)
let orbitPhi = 85.0 * Math.PI / 180.0; // vertical angle from y-axis
let orbitRadius = 25.0;
let targetTheta = orbitTheta;
let targetPhi = orbitPhi;
let targetRadius = orbitRadius;

let isDragging = false;
let lastMouse = { x: 0, y: 0 };

function updateCameraFromOrbit() {
  // smooth damp
  orbitTheta  += (targetTheta  - orbitTheta)  * 0.08;
  orbitPhi    += (targetPhi    - orbitPhi)    * 0.08;
  orbitRadius += (targetRadius - orbitRadius) * 0.08;

  const x = orbitRadius * Math.sin(orbitPhi) * Math.sin(orbitTheta);
  const y = orbitRadius * Math.cos(orbitPhi);
  const z = orbitRadius * Math.sin(orbitPhi) * Math.cos(orbitTheta);

  uniforms.uCameraPos.value.set(x, y, z);
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  isDragging = true;
  lastMouse.x = e.clientX;
  lastMouse.y = e.clientY;
});

window.addEventListener('pointerup', () => { isDragging = false; });

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouse.x;
  const dy = e.clientY - lastMouse.y;
  lastMouse.x = e.clientX;
  lastMouse.y = e.clientY;

  targetTheta -= dx * 0.005;
  targetPhi = Math.max(0.08, Math.min(Math.PI - 0.08, targetPhi + dy * 0.005));
});

renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  targetRadius = Math.max(6, Math.min(60, targetRadius + e.deltaY * 0.02));
}, { passive: false });

// ──────────────────────────────────────────────
//  UI controls
// ──────────────────────────────────────────────
const inclinationSlider = document.getElementById('inclination');
const diskTempSlider = document.getElementById('diskTemp');
const spinSlider = document.getElementById('spin');

if (inclinationSlider) {
  inclinationSlider.addEventListener('input', () => {
    targetPhi = parseFloat(inclinationSlider.value) * Math.PI / 180.0;
  });
}

if (diskTempSlider) {
  diskTempSlider.addEventListener('input', () => {
    uniforms.uDiskTemp.value = parseFloat(diskTempSlider.value);
  });
}

if (spinSlider) {
  spinSlider.addEventListener('input', () => {
    uniforms.uSpin.value = parseFloat(spinSlider.value);
  });
}

// ──────────────────────────────────────────────
//  Render loop
// ──────────────────────────────────────────────
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  uniforms.uTime.value = clock.getElapsedTime();
  updateCameraFromOrbit();

  // sync inclination slider with orbit phi
  if (inclinationSlider && !isDragging) {
    inclinationSlider.value = (orbitPhi * 180.0 / Math.PI).toFixed(0);
  }

  renderer.render(scene, camera);
}

animate();

// ──────────────────────────────────────────────
//  Resize
// ──────────────────────────────────────────────
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  uniforms.uResolution.value.set(w, h);
});
