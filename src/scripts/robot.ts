import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeEraser } from './eraser';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { RobotStop } from '../data/robot';

interface Part {
  meshes: THREE.Mesh[];
  materials: THREE.MeshStandardMaterial[];
  baseColors: THREE.Color[];
  finishes: [number, number][];
  weight: number;
  // What the materials were last painted with, to skip parts that have not changed.
  fade?: number;
  look?: object;
}

const ACCENT = new THREE.Color('#5b7cff');
// Highlighted parts all take this one finish, whatever their own colour is.
const HIGHLIGHT = new THREE.Color('#4b5c99');
// What differs between the site themes. The background itself is CSS, in RobotShowcase.astro.
const LOOKS = {
  dark: {
    exposure: 0.9,
    environment: 0.35,
    key: 1.5,
    rim: 3,
    rimColor: '#7d97ff',
    sky: '#dfe6ff',
    ground: '#15161a',
    hemisphere: 0.35,
    shadow: 1,
    shadowColor: '#000000',
    ring: ACCENT,
    ringOpacity: 0.5,
    // Parts out of focus fade into the background: towards black here, towards pale grey on light.
    fade: new THREE.Color('#000000'),
    fadeAmount: 0.72,
    glow: 1,
  },
  light: {
    exposure: 0.85,
    environment: 0.5,
    key: 1.6,
    rim: 1,
    rimColor: '#ffffff',
    sky: '#ffffff',
    ground: '#8a8a90',
    hemisphere: 0.5,
    shadow: 0.5,
    shadowColor: '#101c4a',
    ring: HIGHLIGHT,
    ringOpacity: 0.6,
    fade: new THREE.Color('#d4d4d8'),
    fadeAmount: 0.75,
    glow: 0.4,
  },
};
const FOV = 28;
const UP = new THREE.Vector3(0, 1, 0);
const VIEW_DIR = new THREE.Vector3(0, 0.32, 1).normalize();

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function floorTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

// A bent arm's box centre is empty space, so the leader goes to the closest point on the part itself.
function nearestVertex(meshes: THREE.Mesh[], target: THREE.Vector3) {
  const v = new THREE.Vector3();
  const best = target.clone();
  let bestDist = Infinity;
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = v.distanceToSquared(target);
      if (d < bestDist) {
        bestDist = d;
        best.copy(v);
      }
    }
  }
  return best;
}

export function mountRobot(section: HTMLElement) {
  const stops: RobotStop[] = JSON.parse(section.dataset.stops!);
  const canvas = section.querySelector('canvas')!;
  const cards = [...section.querySelectorAll<HTMLElement>('.part-card')];
  const railButtons = [...section.querySelectorAll<HTMLButtonElement>('.rail button')];
  const leader = section.querySelector<SVGSVGElement>('.leader')!;
  const [line, dot, pulse] = [leader.querySelector('line')!, ...leader.querySelectorAll('circle')];
  const halo = section.querySelector<HTMLElement>('.halo')!;
  const hint = section.querySelector<HTMLElement>('.hint')!;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sides = stops.map((_, i) => (i % 2 === 0 ? 'left' : 'right'));
  cards.forEach((card, i) => card.classList.add(sides[i]));

  const scrollable = () => section.offsetHeight - innerHeight;
  railButtons.forEach((button, i) =>
    button.addEventListener('click', () =>
      scrollTo({ top: section.offsetTop + (i / (stops.length - 1)) * scrollable(), behavior: 'smooth' }),
    ),
  );

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    section.querySelector<HTMLElement>('.fallback')!.hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const key = new THREE.DirectionalLight();
  key.position.set(2.5, 4, 3);
  const rim = new THREE.DirectionalLight();
  rim.position.set(-3, 2.5, -3);
  const hemisphere = new THREE.HemisphereLight();
  scene.add(key, rim, hemisphere);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({ map: floorTexture(), transparent: true, depthWrite: false }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.001;
  scene.add(floor);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.635, 96),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  scene.add(ring);

  let look = LOOKS.dark;
  const applyTheme = () => {
    look = LOOKS[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
    renderer.toneMappingExposure = look.exposure;
    scene.environmentIntensity = look.environment;
    key.intensity = look.key;
    rim.intensity = look.rim;
    rim.color.set(look.rimColor);
    hemisphere.color.set(look.sky);
    hemisphere.groundColor.set(look.ground);
    hemisphere.intensity = look.hemisphere;
    floor.material.opacity = look.shadow;
    floor.material.color.set(look.shadowColor);
    ring.material.color.copy(look.ring);
    ring.material.opacity = look.ringOpacity;
  };
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const turntable = new THREE.Group();
  scene.add(turntable);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50);
  const parts = new Map<string, Part>();
  const robotBox = new THREE.Box3();
  const stopCenters: THREE.Vector3[] = [];
  const leaderPoints: THREE.Vector3[] = [];
  const robotSize = new THREE.Vector3(1, 1.5, 1);
  let loaded = false;

  new GLTFLoader().load(
    section.dataset.model!,
    (gltf) => {
      const model = gltf.scene;
      const gripper = model.getObjectByName('gripper_right');
      if (gripper) {
        // Pitch the right gripper down about its wrist, as in a wiping run, and seat the eraser between the fingertips.
        const wrist = new THREE.Vector3(-0.385, 0.97, 0.41);
        const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0.85, 0, -0.52).normalize(), THREE.MathUtils.degToRad(55));
        gripper.position.copy(wrist).sub(wrist.clone().applyQuaternion(pitch));
        gripper.quaternion.copy(pitch);
        const tips = new THREE.Vector3(-0.327, 0.95, 0.525).sub(wrist).applyQuaternion(pitch).add(wrist);
        const eraser = makeEraser();
        eraser.position.set(tips.x, tips.y - 0.036, tips.z);
        eraser.rotation.y = Math.atan2(0.52, 0.85);
        model.add(eraser);
        gripper.attach(eraser);
      }
      robotBox.setFromObject(model);
      const center = robotBox.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -robotBox.min.y, -center.z);
      turntable.add(model);
      turntable.updateMatrixWorld(true);
      robotBox.setFromObject(turntable);

      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        let owner: THREE.Object3D | null = mesh;
        while (owner && owner !== model && !stops.some((s) => s.part?.split(',').includes(owner!.name))) owner = owner.parent;
        const name = owner && owner !== model ? owner.name : '_other';
        const material = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.material = material;
        const part = parts.get(name) ?? { meshes: [], materials: [], baseColors: [], finishes: [], weight: 0 };
        part.meshes.push(mesh);
        part.materials.push(material);
        part.baseColors.push(material.color.clone());
        part.finishes.push([material.metalness, material.roughness]);
        parts.set(name, part);
      });

      robotBox.getSize(robotSize);
      const robotCenter = robotBox.getCenter(new THREE.Vector3());

      for (const stop of stops) {
        const box = new THREE.Box3();
        for (const name of (stop.focus ?? stop.part)?.split(',') ?? []) {
          for (const mesh of parts.get(name)?.meshes ?? []) box.expandByObject(mesh);
        }
        stopCenters.push(box.isEmpty() ? robotCenter.clone() : box.getCenter(new THREE.Vector3()));
        const meshes = parts.get(stop.focus ?? stop.part ?? '')?.meshes ?? [];
        const first = new THREE.Box3();
        for (const mesh of meshes) first.expandByObject(mesh);
        leaderPoints.push(first.isEmpty() ? robotCenter.clone() : nearestVertex(meshes, first.getCenter(new THREE.Vector3())));
      }

      loaded = true;
      canvas.classList.add('ready');
    },
    undefined,
    () => {
      section.querySelector<HTMLElement>('.fallback')!.hidden = false;
    },
  );

  let width = 0;
  let height = 0;
  // Layout values that only change on resize, so frames do not have to read them.
  let narrow = false;
  let rem = 16;
  let cardHeight = 0;
  let scrollLength = 1;
  // Same condition as the card-below-the-robot layout in RobotShowcase.astro.
  const isNarrow = () => innerWidth <= 760 || (innerWidth <= 900 && innerHeight >= innerWidth);
  const measure = () => {
    narrow = isNarrow();
    rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    cardHeight = cards[0]?.offsetHeight ?? 0;
    scrollLength = Math.max(1, scrollable());
  };
  const resize = () => {
    measure();
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  new ResizeObserver(measure).observe(cards[0]);
  addEventListener('resize', measure);
  resize();

  const state = { yaw: 0, distance: 1, offset: 0, target: new THREE.Vector3(0, 0.8, 0), dim: 0 };
  const goal = { yaw: 0, distance: 1, offset: 0, target: new THREE.Vector3(), dim: 0, active: -1 };
  let visible = false;
  let request = 0;
  let shownCard = -1;
  let last = performance.now();

  function readScroll() {
    const p = clamp01(-section.getBoundingClientRect().top / scrollLength);
    const s = p * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(s));
    const g = smooth(clamp01((s - i - 0.3) / 0.4));
    const a = stops[i];
    const b = stops[i + 1];
    goal.yaw = lerp(a.yaw, b.yaw, g) * Math.PI * 2;
    goal.distance = lerp(a.distance, b.distance, g);
    const nearest = Math.round(s);
    goal.active = Math.abs(s - nearest) < 0.34 ? nearest : -1;
    const side = (k: number) => (sides[k] === 'left' ? 1 : -1);
    goal.offset = lerp(side(i), side(i + 1), g);
    goal.dim = goal.active >= 0 && stops[goal.active].part ? 1 : 0;
    if (stopCenters.length) goal.target.lerpVectors(stopCenters[i], stopCenters[i + 1], g);
    hint.classList.toggle('gone', p > 0.02);
  }

  function updateCards() {
    if (goal.active === shownCard) return;
    shownCard = goal.active;
    cards.forEach((card, i) => card.classList.toggle('on', i === goal.active));
    railButtons.forEach((button, i) => button.classList.toggle('on', i === goal.active));
  }

  const aim = new THREE.Vector3();
  const projected = new THREE.Vector3();
  function updateLeader() {
    const stop = stops[goal.active];
    const card = cards[goal.active];
    if (!stop?.part || !card || narrow) {
      leader.classList.remove('on');
      return;
    }
    projected.copy(leaderPoints[goal.active]).applyMatrix4(turntable.matrixWorld).project(camera);
    const x = (projected.x * 0.5 + 0.5) * width;
    const y = (-projected.y * 0.5 + 0.5) * height;
    const rect = card.getBoundingClientRect();
    const host = canvas.getBoundingClientRect();
    const fromX = (sides[goal.active] === 'left' ? rect.right : rect.left) - host.left;
    const fromY = rect.top + rect.height / 2 - host.top;
    line.setAttribute('x1', String(fromX));
    line.setAttribute('y1', String(fromY));
    line.setAttribute('x2', String(x));
    line.setAttribute('y2', String(y));
    for (const c of [dot, pulse]) {
      c.setAttribute('cx', String(x));
      c.setAttribute('cy', String(y));
    }
    leader.classList.add('on');
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (visible) request = requestAnimationFrame(frame);
    if (!loaded) return;

    readScroll();
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 7);
    state.yaw = lerp(state.yaw, goal.yaw, k);
    state.distance = lerp(state.distance, goal.distance, k);
    state.offset = lerp(state.offset, goal.offset, k);
    state.dim = lerp(state.dim, goal.dim, k);
    state.target.lerp(goal.target, k);

    const t = now / 1000;
    turntable.rotation.y = state.yaw + (reduceMotion ? 0 : Math.sin(t * 0.4) * 0.04);
    ring.scale.setScalar(1 + (reduceMotion ? 0 : Math.sin(t * 1.3) * 0.02));

    const halfTan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const fitHeight = robotSize.y / 2 / halfTan;
    const fitWidth = (Math.max(robotSize.x, robotSize.z) * 0.6) / (halfTan * camera.aspect);
    // Fit the robot between the two-row nav and whatever sits below it: the stage edge, or the card when narrow.
    const top = (narrow ? 7 : 5.75) * rem;
    const bottom = narrow ? height - 2 * rem - cardHeight - rem / 2 : height - 1.5 * rem;
    const room = Math.max(bottom - top, height * 0.3);
    const baseDistance = Math.max(fitHeight * (height / room) * 1.14, narrow ? fitWidth * 1.1 : Math.max(fitHeight, fitWidth) * 1.25);
    // How far the middle of that room is above the middle of the stage.
    const lift = height / 2 - (top + bottom) / 2;
    // The target is a point on the robot, so it turns with the robot.
    aim.copy(state.target).applyAxisAngle(UP, turntable.rotation.y);
    camera.position.copy(aim).addScaledVector(VIEW_DIR, baseDistance * state.distance);
    camera.lookAt(aim);
    camera.setViewOffset(width, height, narrow ? 0 : -width * 0.17 * state.offset, lift, width, height);
    halo.style.transform = `translateX(${narrow ? 0 : width * 0.17 * state.offset}px)`;

    const glow = 0.18 + (reduceMotion ? 0 : Math.sin(t * 3) * 0.04);
    const activeNames = stops[goal.active]?.part?.split(',') ?? [];
    for (const [name, part] of parts) {
      const on = activeNames.includes(name) ? 1 : 0;
      const weight = Math.abs(on - part.weight) < 0.001 ? on : lerp(part.weight, on, k);
      const fade = look.fadeAmount * state.dim * (1 - weight);
      // A highlighted part keeps being repainted for its pulse.
      const still = !weight && !part.weight && part.look === look && Math.abs(fade - part.fade!) < 0.001;
      part.weight = weight;
      if (still) continue;
      part.fade = fade;
      part.look = look;
      part.materials.forEach((material, j) => {
        material.color.copy(part.baseColors[j]).lerp(look.fade, fade).lerp(HIGHLIGHT, part.weight);
        material.emissive.copy(HIGHLIGHT).multiplyScalar(glow * look.glow * part.weight);
        const [metalness, roughness] = part.finishes[j];
        material.metalness = lerp(metalness, 0.1, part.weight);
        material.roughness = lerp(roughness, 0.6, part.weight);
      });
    }

    renderer.render(scene, camera);
    updateCards();
    updateLeader();
  }

  new IntersectionObserver(([entry]) => {
    const wasVisible = visible;
    visible = entry.isIntersecting;
    if (visible && !wasVisible) {
      last = performance.now();
      cancelAnimationFrame(request);
      request = requestAnimationFrame(frame);
    }
  }).observe(section);
}
