import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────
const CUBIE_SIZE = 0.92;
const GAP = 1.0; // center-to-center distance
const ANIM_DURATION = 200; // ms per move
const SHUFFLE_ANIM_DURATION = 60;
const DRAG_THRESHOLD_PX = 18;
const DRAG_THRESHOLD_3D = 0.25;

const FACE_COLORS = {
  right: 0xb71234, // Red    (+x)
  left:  0xff5800, // Orange (-x)
  up:    0xffffff, // White  (+y)
  down:  0xffd500, // Yellow (-y)
  front: 0x009b48, // Green  (+z)
  back:  0x0046ad, // Blue   (-z)
  inner: 0x111111, // Dark inner faces
};

// Standard Rubik's notation → (axis, layer, direction)
const MOVES = {
  'U':  { axis: 'y', layer:  1, dir: -1 },
  "U'": { axis: 'y', layer:  1, dir:  1 },
  'D':  { axis: 'y', layer: -1, dir:  1 },
  "D'": { axis: 'y', layer: -1, dir: -1 },
  'R':  { axis: 'x', layer:  1, dir: -1 },
  "R'": { axis: 'x', layer:  1, dir:  1 },
  'L':  { axis: 'x', layer: -1, dir:  1 },
  "L'": { axis: 'x', layer: -1, dir: -1 },
  'F':  { axis: 'z', layer:  1, dir: -1 },
  "F'": { axis: 'z', layer:  1, dir:  1 },
  'B':  { axis: 'z', layer: -1, dir:  1 },
  "B'": { axis: 'z', layer: -1, dir: -1 },
};

// ──────────────────────────────────────────────
// Scene / Camera / Renderer
// ──────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);

const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.set(4.5, 3.5, 5.5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

// ──────────────────────────────────────────────
// Lighting
// ──────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffffff, 0.75));

const dir1 = new THREE.DirectionalLight(0xffffff, 0.7);
dir1.position.set(5, 10, 7);
scene.add(dir1);

const dir2 = new THREE.DirectionalLight(0xffffff, 0.25);
dir2.position.set(-5, -3, -5);
scene.add(dir2);

// ──────────────────────────────────────────────
// Cube Group & Cubies
// ──────────────────────────────────────────────
const cubeGroup = new THREE.Group();
scene.add(cubeGroup);
const allCubies = [];
let isAnimating = false;
let moveCount = 0;
let shuffled = false;

function createCubieMaterials(x, y, z) {
  return [
    new THREE.MeshStandardMaterial({ color: x ===  1 ? FACE_COLORS.right : FACE_COLORS.inner }),
    new THREE.MeshStandardMaterial({ color: x === -1 ? FACE_COLORS.left  : FACE_COLORS.inner }),
    new THREE.MeshStandardMaterial({ color: y ===  1 ? FACE_COLORS.up    : FACE_COLORS.inner }),
    new THREE.MeshStandardMaterial({ color: y === -1 ? FACE_COLORS.down  : FACE_COLORS.inner }),
    new THREE.MeshStandardMaterial({ color: z ===  1 ? FACE_COLORS.front : FACE_COLORS.inner }),
    new THREE.MeshStandardMaterial({ color: z === -1 ? FACE_COLORS.back  : FACE_COLORS.inner }),
  ];
}

function buildCube() {
  const geom = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
  const edgeGeom = new THREE.EdgesGeometry(geom);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000 });

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const mats = createCubieMaterials(x, y, z);
        const mesh = new THREE.Mesh(geom, mats);
        mesh.position.set(x * GAP, y * GAP, z * GAP);

        // Visible edge lines
        const edges = new THREE.LineSegments(edgeGeom, edgeMat);
        mesh.add(edges);

        cubeGroup.add(mesh);
        allCubies.push(mesh);
      }
    }
  }
}
buildCube();

// ──────────────────────────────────────────────
// Helper: axis utilities
// ──────────────────────────────────────────────
function snapToAxis(v) {
  const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
  if (ax >= ay && ax >= az) v.set(Math.sign(v.x) || 1, 0, 0);
  else if (ay >= ax && ay >= az) v.set(0, Math.sign(v.y) || 1, 0);
  else v.set(0, 0, Math.sign(v.z) || 1);
}

function dominantAxisName(v) {
  const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return 'x';
  if (ay >= ax && ay >= az) return 'y';
  return 'z';
}

function getCubiesOnLayer(axis, layer) {
  return allCubies.filter(c => Math.round(c.position[axis]) === layer);
}

// ──────────────────────────────────────────────
// Snap cubie transform after rotation
// ──────────────────────────────────────────────
function roundCubie(cubie) {
  cubie.updateMatrix();
  const el = cubie.matrix.elements.slice();
  for (let i = 0; i < 16; i++) el[i] = Math.round(el[i]);
  const m = new THREE.Matrix4();
  m.fromArray(el);
  m.decompose(cubie.position, cubie.quaternion, cubie.scale);
  cubie.position.set(
    Math.round(cubie.position.x),
    Math.round(cubie.position.y),
    Math.round(cubie.position.z)
  );
}

// ──────────────────────────────────────────────
// Face Rotation (animated)
// ──────────────────────────────────────────────
function rotateFace(axis, layer, direction, duration = ANIM_DURATION) {
  if (isAnimating) return Promise.resolve();
  isAnimating = true;

  const cubies = getCubiesOnLayer(axis, layer);
  if (cubies.length === 0) {
    isAnimating = false;
    return Promise.resolve();
  }

  const pivot = new THREE.Group();
  scene.add(pivot);
  cubies.forEach(c => pivot.attach(c));

  const targetAngle = direction * Math.PI / 2;
  const axisVec = new THREE.Vector3();
  axisVec[axis] = 1;

  return new Promise(resolve => {
    const t0 = performance.now();
    let curAngle = 0;

    function tick(now) {
      const t = Math.min((now - t0) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const angle = targetAngle * eased;
      pivot.rotateOnAxis(axisVec, angle - curAngle);
      curAngle = angle;

      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        cubies.forEach(c => { cubeGroup.attach(c); roundCubie(c); });
        scene.remove(pivot);
        isAnimating = false;
        moveCount++;
        updateUI();
        checkSolved();
        resolve();
      }
    }
    requestAnimationFrame(tick);
  });
}

function executeMove(name, duration) {
  const m = MOVES[name];
  return m ? rotateFace(m.axis, m.layer, m.dir, duration) : Promise.resolve();
}

// ──────────────────────────────────────────────
// Solved detection
// ──────────────────────────────────────────────
function getVisibleMaterialIndex(cubie, axis, layerSign) {
  const worldDir = new THREE.Vector3();
  worldDir[axis] = layerSign;
  const localDir = worldDir.clone().applyQuaternion(cubie.quaternion.clone().invert());

  const ax = Math.abs(localDir.x), ay = Math.abs(localDir.y), az = Math.abs(localDir.z);
  if (ax >= ay && ax >= az) return localDir.x > 0 ? 0 : 1;
  if (ay >= ax && ay >= az) return localDir.y > 0 ? 2 : 3;
  return localDir.z > 0 ? 4 : 5;
}

function isSolved() {
  const faces = [
    { axis: 'x', layer:  1, color: FACE_COLORS.right },
    { axis: 'x', layer: -1, color: FACE_COLORS.left  },
    { axis: 'y', layer:  1, color: FACE_COLORS.up     },
    { axis: 'y', layer: -1, color: FACE_COLORS.down   },
    { axis: 'z', layer:  1, color: FACE_COLORS.front  },
    { axis: 'z', layer: -1, color: FACE_COLORS.back   },
  ];

  for (const face of faces) {
    const cubies = getCubiesOnLayer(face.axis, face.layer);
    for (const cubie of cubies) {
      const idx = getVisibleMaterialIndex(cubie, face.axis, Math.sign(face.layer));
      if (cubie.material[idx].color.getHex() !== face.color) return false;
    }
  }
  return true;
}

function checkSolved() {
  if (!shuffled) return;
  if (isSolved()) {
    document.getElementById('solvedMsg').classList.add('show');
    setTimeout(() => {
      document.getElementById('solvedMsg').classList.remove('show');
    }, 3000);
  }
}

// ──────────────────────────────────────────────
// Shuffle & Reset
// ──────────────────────────────────────────────
async function shuffleCube() {
  if (isAnimating) return;
  const names = Object.keys(MOVES);
  let prev = '';
  for (let i = 0; i < 20; i++) {
    let name;
    do {
      name = names[Math.floor(Math.random() * names.length)];
    } while (name.replace("'", '') === prev.replace("'", ''));
    prev = name;
    await executeMove(name, SHUFFLE_ANIM_DURATION);
  }
  shuffled = true;
  moveCount = 0;
  updateUI();
}

function resetCube() {
  if (isAnimating) return;
  while (cubeGroup.children.length) {
    const child = cubeGroup.children[0];
    cubeGroup.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
  }
  allCubies.length = 0;
  buildCube();
  moveCount = 0;
  shuffled = false;
  updateUI();
  document.getElementById('solvedMsg').classList.remove('show');
}

// ──────────────────────────────────────────────
// UI Updates
// ──────────────────────────────────────────────
function updateUI() {
  document.getElementById('moves').textContent = moveCount;
}

// ──────────────────────────────────────────────
// Interaction: drag on cube face to rotate
// ──────────────────────────────────────────────
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let dragging = false;
let dragCubie = null;
let dragFaceNormal = null;
let dragStartPoint = null;
let dragStartScreen = { x: 0, y: 0 };

function setMouse(e) {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

// Register BEFORE OrbitControls so we can intercept
const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || isAnimating) return;

  setMouse(e);
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(allCubies, false);

  if (hits.length > 0) {
    e.stopImmediatePropagation(); // prevent OrbitControls
    dragging = true;
    dragCubie = hits[0].object;
    dragFaceNormal = hits[0].face.normal.clone()
      .transformDirection(dragCubie.matrixWorld)
      .normalize();
    snapToAxis(dragFaceNormal);
    dragStartPoint = hits[0].point.clone();
    dragStartScreen = { x: e.clientX, y: e.clientY };
  }
});

window.addEventListener('pointermove', (e) => {
  if (!dragging || isAnimating) return;

  // Minimum pixel distance before triggering
  const dx = e.clientX - dragStartScreen.x;
  const dy = e.clientY - dragStartScreen.y;
  if (Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD_PX) return;

  setMouse(e);
  raycaster.setFromCamera(mouse, camera);

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    dragFaceNormal, dragStartPoint
  );
  const pt = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, pt)) return;

  const drag3D = pt.clone().sub(dragStartPoint);
  // Project onto face plane
  drag3D.sub(dragFaceNormal.clone().multiplyScalar(drag3D.dot(dragFaceNormal)));

  if (drag3D.length() < DRAG_THRESHOLD_3D) return;
  drag3D.normalize();

  // Rotation axis = drag × faceNormal
  const rotAxis = new THREE.Vector3().crossVectors(drag3D, dragFaceNormal);
  snapToAxis(rotAxis);

  const axisName = dominantAxisName(rotAxis);
  const dir = rotAxis[axisName] > 0 ? 1 : -1;
  const layer = Math.round(dragCubie.position[axisName]);

  dragging = false;
  rotateFace(axisName, layer, dir);
});

window.addEventListener('pointerup', () => { dragging = false; });

// ──────────────────────────────────────────────
// OrbitControls  (added AFTER our handler)
// ──────────────────────────────────────────────
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minDistance = 4;
controls.maxDistance = 15;

// ──────────────────────────────────────────────
// Button handlers
// ──────────────────────────────────────────────
document.querySelectorAll('[data-move]').forEach(btn => {
  btn.addEventListener('click', () => executeMove(btn.dataset.move));
});
document.getElementById('shuffleBtn').addEventListener('click', shuffleCube);
document.getElementById('resetBtn').addEventListener('click', resetCube);

// ──────────────────────────────────────────────
// Keyboard shortcuts
// ──────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (isAnimating) return;
  const key = e.key.toUpperCase();
  const map = { U: 1, D: 1, R: 1, L: 1, F: 1, B: 1 };
  if (map[key]) {
    const name = e.shiftKey ? key + "'" : key;
    executeMove(name);
  }
});

// ──────────────────────────────────────────────
// Render loop & resize
// ──────────────────────────────────────────────
function render() {
  requestAnimationFrame(render);
  controls.update();
  renderer.render(scene, camera);
}
render();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
