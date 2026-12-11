import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { buildRose } from './rose.js';
import { createGlyphAtlas, createDotTexture } from './atlas.js';
import { vertexShader, fragmentShader } from './shaders.js';
import { DEFAULT_COLOR, paletteEntry } from './palette.js';
import { initUI } from './ui.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ------------------------------------------------------------------ setup */
const stage = document.getElementById('stage');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
});
renderer.setClearColor(0x000000, 1);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(
  38,
  window.innerWidth / window.innerHeight,
  0.1,
  60,
);
camera.position.set(0, 3.35, 3.7);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.18, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.rotateSpeed = 0.55;
controls.zoomSpeed = 0.8;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.6;
controls.minDistance = 3.1;
controls.maxDistance = 11.5;
controls.minPolarAngle = 0.55;
controls.maxPolarAngle = 2.2;

/* ------------------------------------------------------------- postprocess */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.8,
  0.4,
  0.34,
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------------- build */
await Promise.race([
  document.fonts.ready,
  new Promise((resolve) => setTimeout(resolve, 1100)),
]);

const atlas = createGlyphAtlas(renderer);
const rose = buildRose();

const uniforms = {
  uProgress: { value: 0 },
  uTime: { value: 0 },
  uScale: { value: 4.0 },
  uPixelRatio: { value: renderer.getPixelRatio() },
  uAtlas: { value: atlas },
  uWilt: { value: 0 },
  uTintMix: { value: 0 },
  uTintHue: { value: 0.978 },
  uTintSat: { value: 1 },
  uTintVal: { value: 1 },
  uTintBaseHue: { value: 0.978 },
  uTintSpread: { value: 1 },
};

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(rose.positions, 3));
geometry.setAttribute('aColor', new THREE.BufferAttribute(rose.colors, 3));
geometry.setAttribute('aGlyph', new THREE.BufferAttribute(rose.glyphs, 1));
geometry.setAttribute('aSize', new THREE.BufferAttribute(rose.sizes, 1));
geometry.setAttribute('aDelay', new THREE.BufferAttribute(rose.delays, 1));
geometry.setAttribute('aSeed', new THREE.BufferAttribute(rose.seeds, 1));
geometry.setAttribute('aScatter', new THREE.BufferAttribute(rose.scatters, 3));

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: true,
  depthTest: true,
  blending: THREE.AdditiveBlending,
});

const points = new THREE.Points(geometry, material);
points.frustumCulled = false;
scene.add(points);

/* -------------------------------------------------------------- dust field */
const dustCount = 380;
const dustPositions = new Float32Array(dustCount * 3);
const dustColors = new Float32Array(dustCount * 3);
const dustHueOffset = new Float32Array(dustCount);
const dustLight = new Float32Array(dustCount);
const dustSpark = new Uint8Array(dustCount);
const dustColor = new THREE.Color();

for (let i = 0; i < dustCount; i++) {
  const a = Math.random() * Math.PI * 2;
  const r = 1.1 + Math.pow(Math.random(), 0.65) * 3.9;
  dustPositions[i * 3] = Math.cos(a) * r;
  dustPositions[i * 3 + 1] = -1.4 + (Math.random() - 0.5) * 4.6;
  dustPositions[i * 3 + 2] = Math.sin(a) * r;

  const spark = Math.random() < 0.06;
  dustHueOffset[i] = Math.random() * 0.02;
  dustLight[i] = spark ? 0.75 : 0.2 + Math.random() * 0.16;
  dustSpark[i] = spark ? 1 : 0;
}

const dustGeometry = new THREE.BufferGeometry();
dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
dustGeometry.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));

/** Recolour the ambient dust so it belongs to the chosen rose. */
function applyDustColor(key) {
  const palette = paletteEntry(key);
  const isRed = palette.key === 'red';
  const saturation = isRed ? 0.9 : palette.key === 'white' ? 0.07 : Math.min(0.95, palette.sat);

  for (let i = 0; i < dustCount; i++) {
    const hue = (isRed ? 0.965 : palette.hue) + dustHueOffset[i];
    let light = dustLight[i];
    if (!isRed) {
      light *= 0.82 + palette.val * 0.22;
      if (palette.key === 'white') light += 0.16;
      if (dustSpark[i]) light += 0.05;
      light = Math.min(0.9, light);
    }
    dustColor.setHSL(((hue % 1) + 1) % 1, saturation, light);
    dustColors[i * 3] = dustColor.r;
    dustColors[i * 3 + 1] = dustColor.g;
    dustColors[i * 3 + 2] = dustColor.b;
  }
  dustGeometry.attributes.color.needsUpdate = true;
}

applyDustColor(DEFAULT_COLOR);

const dustMaterial = new THREE.PointsMaterial({
  size: 0.018,
  map: createDotTexture(),
  vertexColors: true,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  sizeAttenuation: true,
});

const dust = new THREE.Points(dustGeometry, dustMaterial);
dust.frustumCulled = false;
scene.add(dust);

/* --------------------------------------------------------------------- ui */
const btn = document.getElementById('toggle');
const btnLabel = btn.querySelector('.btn-label');
const countEl = document.getElementById('particle-count');
countEl.textContent = rose.count.toLocaleString('ru-RU');

const state = {
  progress: 0,
  target: 0,
  wilt: 0,
  wiltTarget: 0,
};

const baseBloom = bloom.strength;

function updateButton() {
  const assembled = state.target > 0.5;
  btnLabel.textContent = assembled ? 'распад' : 'сборка';
  btn.classList.toggle('is-dispersed', !assembled);
}

function toggle() {
  state.target = state.target > 0.5 ? 0 : 1;
  updateButton();
}

function setWilt(value) {
  state.wiltTarget = clamp(Number(value) || 0, 0, 1);
}

let currentColor = DEFAULT_COLOR;

/** Switch the whole scene to a palette entry without rebuilding geometry. */
function setColor(value) {
  const palette = paletteEntry(value);
  if (palette.key === currentColor) return;
  currentColor = palette.key;

  uniforms.uTintMix.value = palette.key === 'red' ? 0 : 1;
  uniforms.uTintHue.value = palette.hue;
  uniforms.uTintSat.value = palette.sat;
  uniforms.uTintVal.value = palette.val;
  applyDustColor(palette.key);
}

btn.addEventListener('click', toggle);

window.addEventListener('keydown', (event) => {
  if (event.code !== 'Space') return;
  if (document.body.classList.contains('is-panel')) return;
  const target = event.target;
  const tag = target && target.tagName;
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag))) return;
  event.preventDefault();
  toggle();
});

/* pause auto-rotation while the visitor is handling the flower */
let resumeTimer = 0;
controls.addEventListener('start', () => {
  controls.autoRotate = false;
  window.clearTimeout(resumeTimer);
  document.body.classList.add('interacted');
});
controls.addEventListener('end', () => {
  window.clearTimeout(resumeTimer);
  resumeTimer = window.setTimeout(() => {
    controls.autoRotate = true;
  }, 2600);
});

/* ----------------------------------------------------------------- resize */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / h;

  camera.aspect = aspect;
  camera.fov = aspect < 0.75 ? 56 : aspect < 1.05 ? 46 : 38;
  camera.updateProjectionMatrix();

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);

  uniforms.uPixelRatio.value = renderer.getPixelRatio();
  uniforms.uScale.value = 4.0 * clamp(h / 900, 0.85, 1.25);
}

window.addEventListener('resize', resize);
resize();

/* ------------------------------------------------------------------ intro */
const intro = document.getElementById('intro');

/* warm up the pipeline before revealing the scene */
composer.render();

requestAnimationFrame(() => {
  window.setTimeout(() => {
    intro.classList.add('is-hidden');
    document.body.classList.add('ready');
    state.target = 1;
    updateButton();
  }, 1650);
});

/* ------------------------------------------------------------------- loop */
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  const rate = state.target > state.progress ? 1.15 : 1.9;
  state.progress += (state.target - state.progress) * (1 - Math.exp(-dt * rate));
  if (Math.abs(state.target - state.progress) < 0.0004) {
    state.progress = state.target;
  }

  uniforms.uProgress.value = state.progress;
  uniforms.uTime.value = elapsed;

  state.wilt += (state.wiltTarget - state.wilt) * (1 - Math.exp(-dt * 1.1));
  uniforms.uWilt.value = state.wilt;

  controls.update();

  dust.rotation.y += dt * 0.013;
  dustMaterial.opacity = (0.38 + Math.sin(elapsed * 0.55) * 0.07) * (1 - 0.4 * state.wilt);
  bloom.strength = baseBloom * (1 - 0.46 * state.wilt);

  composer.render();
}

animate();

/* handy for tweaking the composition while developing */
window.__rose = { camera, controls, scene, state, uniforms, bloom, material, setWilt, setColor };

initUI({ setWilt, setColor });
