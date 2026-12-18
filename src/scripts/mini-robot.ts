import * as THREE from 'three';
import { holdEraser } from './eraser';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// The robot's own colours, mapped onto whites and blues by how light each one is.
function repaint(color: THREE.Color) {
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  color.set(hsl.s > 0.4 ? '#3f66f0' : hsl.l > 0.8 ? '#dfe4f5' : hsl.l > 0.45 ? '#7486c4' : '#1f2c63');
}

export function mountMiniRobot(card: HTMLElement) {
  const canvas = card.querySelector('canvas')!;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    card.hidden = true;
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  const key = new THREE.DirectionalLight('#ffffff', 1.6);
  key.position.set(2.5, 4, 3);
  const rim = new THREE.DirectionalLight('#7d97ff', 2);
  rim.position.set(-3, 2.5, -3);
  scene.add(key, rim);

  const turntable = new THREE.Group();
  scene.add(turntable);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 50);
  const size = new THREE.Vector3();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const HOME = -0.55;
  // How long after letting go before the robot returns to its idle turn.
  const RETURN_MS = 2500;
  let yaw = HOME;
  let swayStart = performance.now();
  let returning = false;
  let timer = 0;
  let dragging: number | null = null;
  // The robot sways on its own until someone takes hold of it.
  let touched = false;
  let visible = true;
  let loaded = false;
  let request = 0;

  const render = () => {
    request = 0;
    if (!loaded || !visible) return;
    if (returning) {
      // The short way round, easing in.
      const left = Math.atan2(Math.sin(HOME - yaw), Math.cos(HOME - yaw));
      yaw += left * 0.06;
      if (Math.abs(left) < 0.005) {
        returning = touched = false;
        yaw = HOME;
        swayStart = performance.now();
      }
    }
    const sway = touched || reduceMotion ? 0 : Math.sin((performance.now() - swayStart) / 1600) * 0.45;
    turntable.rotation.y = yaw + sway;
    renderer.render(scene, camera);
    if ((!touched || returning) && !reduceMotion) request = requestAnimationFrame(render);
  };
  const redraw = () => {
    if (!request) request = requestAnimationFrame(render);
  };

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height || !loaded) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(size.y / 2 / halfTan, Math.max(size.x, size.z) / 2 / (halfTan * camera.aspect)) * 1.22;
    camera.position.set(0, size.y / 2 + distance * 0.2, distance);
    camera.lookAt(0, size.y * 0.46, 0);
    redraw();
  };

  new GLTFLoader().load(
    card.dataset.model!,
    ({ scene: model }) => {
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = (mesh.material as THREE.MeshStandardMaterial).clone();
        repaint(material.color);
        material.metalness = 0.15;
        material.roughness = 0.45;
        mesh.material = material;
      });
      holdEraser(model);
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -box.min.y, -center.z);
      box.getSize(size);
      turntable.add(model);
      loaded = true;
      canvas.classList.add('ready');
      resize();
    },
    undefined,
    () => (card.hidden = true),
  );

  const turn = (by: number) => {
    // Take over from wherever the sway had got to.
    if (!touched) yaw = turntable.rotation.y;
    touched = true;
    returning = false;
    clearTimeout(timer);
    if (by) card.classList.add('turned');
    yaw += by;
    redraw();
  };
  const release = () => {
    dragging = null;
    clearTimeout(timer);
    if (reduceMotion) return;
    timer = window.setTimeout(() => {
      returning = true;
      redraw();
    }, RETURN_MS);
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = e.clientX;
    canvas.setPointerCapture(e.pointerId);
    turn(0);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging === null) return;
    turn((e.clientX - dragging) * 0.012);
    dragging = e.clientX;
  });
  for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, release);
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    turn(e.key === 'ArrowLeft' ? -0.3 : 0.3);
    release();
  });

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) redraw();
  }).observe(card);
}
