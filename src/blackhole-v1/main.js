import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import vertexShader from './shaders/blackhole.vert?raw';
import fragmentShader from './shaders/blackhole.frag?raw';

// ──────────────────────────────────────────────
// Scene / Camera / Renderer
// ──────────────────────────────────────────────
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
camera.position.set(0, 5, 20);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

// ──────────────────────────────────────────────
// Controls
// ──────────────────────────────────────────────
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 8;
controls.maxDistance = 60;
controls.target.set(0, 0, 0);

// ──────────────────────────────────────────────
// Full-screen quad for ray-marched black hole
// ──────────────────────────────────────────────
const uniforms = {
  uTime:          { value: 0.0 },
  uResolution:    { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
  uCameraPos:     { value: camera.position.clone() },
  uBlackHoleMass: { value: 2.5 },
};

const blackHoleMaterial = new THREE.ShaderMaterial({
  vertexShader,
  fragmentShader,
  uniforms,
  depthWrite: false,
  depthTest: false,
});

const fullscreenQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  blackHoleMaterial
);
fullscreenQuad.frustumCulled = false;

// Render quad in a separate ortho scene so it fills the screen
const quadScene = new THREE.Scene();
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
quadScene.add(fullscreenQuad);

// ──────────────────────────────────────────────
// Particle-based accretion disk overlay (3D)
// ──────────────────────────────────────────────
function createAccretionParticles() {
  const count = 30000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const angles = new Float32Array(count);   // store initial angle for animation

  const rs = 2.5;
  const innerR = rs * 1.8;
  const outerR = rs * 6.0;

  for (let i = 0; i < count; i++) {
    const r = innerR + Math.pow(Math.random(), 0.7) * (outerR - innerR);
    const theta = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.5) * 0.3 * (r / outerR);

    positions[i * 3 + 0] = Math.cos(theta) * r;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(theta) * r;

    angles[i] = theta;

    // Color: hot (inner) → cool (outer)
    const t = (r - innerR) / (outerR - innerR);
    const col = new THREE.Color();
    if (t < 0.3) {
      col.setRGB(1, 0.95, 0.85);
    } else if (t < 0.6) {
      col.setRGB(1, 0.55 + Math.random() * 0.15, 0.15);
    } else {
      col.setRGB(0.7 + Math.random() * 0.2, 0.12, 0.04);
    }
    colors[i * 3 + 0] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;

    sizes[i] = 0.03 + Math.random() * 0.06;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('angle', new THREE.BufferAttribute(angles, 1));

  const mat = new THREE.PointsMaterial({
    size: 0.08,
    vertexColors: true,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  return { points, geo, innerR, outerR };
}

const accretion = createAccretionParticles();
scene.add(accretion.points);

// ──────────────────────────────────────────────
// Event horizon sphere (pure black)
// ──────────────────────────────────────────────
const eventHorizon = new THREE.Mesh(
  new THREE.SphereGeometry(2.5, 64, 64),
  new THREE.MeshBasicMaterial({ color: 0x000000 })
);
scene.add(eventHorizon);

// Photon sphere glow
const photonGlow = new THREE.Mesh(
  new THREE.SphereGeometry(3.0, 64, 64),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = 1.0 - max(dot(vNormal, vViewDir), 0.0);
        rim = pow(rim, 4.0);
        vec3 col = mix(vec3(1.0, 0.6, 0.1), vec3(1.0, 0.9, 0.7), rim);
        float flicker = 0.85 + 0.15 * sin(uTime * 5.0 + rim * 10.0);
        gl_FragColor = vec4(col * rim * flicker * 1.5, rim * 0.6);
      }
    `,
  })
);
scene.add(photonGlow);

// ──────────────────────────────────────────────
// Relativistic Jets
// ──────────────────────────────────────────────
function createJet(direction) {
  const count = 5000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const t = Math.random();
    const height = t * 25.0;
    const spread = t * 1.2;
    const angle = Math.random() * Math.PI * 2;

    positions[i * 3 + 0] = Math.cos(angle) * spread * Math.random();
    positions[i * 3 + 1] = height * direction;
    positions[i * 3 + 2] = Math.sin(angle) * spread * Math.random();

    const brightness = (1.0 - t) * 0.8;
    colors[i * 3 + 0] = 0.4 * brightness;
    colors[i * 3 + 1] = 0.5 * brightness;
    colors[i * 3 + 2] = 1.0 * brightness;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.06,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  return { points: new THREE.Points(geo, mat), geo };
}

const jetUp = createJet(1);
const jetDown = createJet(-1);
scene.add(jetUp.points);
scene.add(jetDown.points);

// ──────────────────────────────────────────────
// Star background (3D particles)
// ──────────────────────────────────────────────
function createStarfield() {
  const count = 8000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    // Random direction on sphere
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 80 + Math.random() * 40;

    positions[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);

    // Slight colour variation
    const temp = Math.random();
    if (temp < 0.1) {
      // blue star
      colors[i * 3 + 0] = 0.7;
      colors[i * 3 + 1] = 0.8;
      colors[i * 3 + 2] = 1.0;
    } else if (temp < 0.2) {
      // red star
      colors[i * 3 + 0] = 1.0;
      colors[i * 3 + 1] = 0.6;
      colors[i * 3 + 2] = 0.4;
    } else {
      // white
      colors[i * 3 + 0] = 1.0;
      colors[i * 3 + 1] = 1.0;
      colors[i * 3 + 2] = 0.95;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.15,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  return new THREE.Points(geo, mat);
}

scene.add(createStarfield());

// ──────────────────────────────────────────────
// Gravitational Lensing Ring (distortion halo)
// ──────────────────────────────────────────────
const lensRing = new THREE.Mesh(
  new THREE.TorusGeometry(4.0, 0.08, 16, 128),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float pulse = 0.6 + 0.4 * sin(vUv.x * 40.0 - uTime * 2.0);
        vec3 col = mix(vec3(1.0, 0.7, 0.2), vec3(1.0, 1.0, 0.9), pulse);
        float alpha = 0.3 * pulse;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
);
lensRing.rotation.x = Math.PI / 2;
scene.add(lensRing);

// ──────────────────────────────────────────────
// Animation loop
// ──────────────────────────────────────────────
const clock = new THREE.Clock();

function animateAccretion(elapsed) {
  const posAttr = accretion.geo.getAttribute('position');
  const angleAttr = accretion.geo.getAttribute('angle');
  const positions = posAttr.array;
  const angles = angleAttr.array;

  for (let i = 0; i < positions.length / 3; i++) {
    const x = positions[i * 3 + 0];
    const z = positions[i * 3 + 2];
    const r = Math.sqrt(x * x + z * z);

    // Keplerian-ish rotation: inner orbits faster
    const angularVel = 0.8 / Math.pow(r, 1.5);
    angles[i] += angularVel * 0.016;

    positions[i * 3 + 0] = Math.cos(angles[i]) * r;
    positions[i * 3 + 2] = Math.sin(angles[i]) * r;
  }

  posAttr.needsUpdate = true;
}

function animateJets(geo, direction, elapsed) {
  const positions = geo.getAttribute('position').array;
  const count = positions.length / 3;

  for (let i = 0; i < count; i++) {
    positions[i * 3 + 1] += direction * 0.15;
    const maxH = 25.0;
    if (Math.abs(positions[i * 3 + 1]) > maxH) {
      positions[i * 3 + 1] = direction * Math.random() * 2.0;
      const angle = Math.random() * Math.PI * 2;
      const spread = 0.15 * Math.random();
      positions[i * 3 + 0] = Math.cos(angle) * spread;
      positions[i * 3 + 2] = Math.sin(angle) * spread;
    }
  }

  geo.getAttribute('position').needsUpdate = true;
}

function animate() {
  requestAnimationFrame(animate);

  const elapsed = clock.getElapsedTime();

  controls.update();

  // Update uniforms for full-screen shader
  uniforms.uTime.value = elapsed;
  uniforms.uCameraPos.value.copy(camera.position);

  // Update shared time uniforms
  photonGlow.material.uniforms.uTime.value = elapsed;
  lensRing.material.uniforms.uTime.value = elapsed;

  // Animate accretion disk particles
  animateAccretion(elapsed);

  // Animate jets
  animateJets(jetUp.geo, 1, elapsed);
  animateJets(jetDown.geo, -1, elapsed);

  // Render 3D scene
  renderer.render(scene, camera);
}

animate();

// ──────────────────────────────────────────────
// Resize handler
// ──────────────────────────────────────────────
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  uniforms.uResolution.value.set(w, h);
});
