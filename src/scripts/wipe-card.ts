// The hero's cat card: loops the drawing and wipe, and lets a mouse draw its own line to be wiped.
const card = document.querySelector<HTMLElement>('.wipe-card')!;
const board = card.querySelector<SVGSVGElement>('.board')!;
const eraser = board.querySelector<SVGGElement>('.eraser')!;
const pad = card.querySelector<HTMLElement>('.pad')!;
const inkCanvas = card.querySelector<HTMLCanvasElement>('.user-ink')!;
const routeCanvas = card.querySelector<HTMLCanvasElement>('.user-route')!;
const ink = inkCanvas.getContext('2d')!;
const route = routeCanvas.getContext('2d')!;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The line is drawn, then wiped.
const chain = (selector: string) => {
  let total = 0;
  const parts = [...board.querySelectorAll<SVGPathElement>(selector)].map((path) => {
    const length = path.getTotalLength();
    const part = { path, length, from: total };
    total += length;
    path.setAttribute('stroke-dasharray', `${length} ${length}`);
    return part;
  });
  // Returns the point reached, `progress` of the way through all the strokes.
  return (progress: number, hidden: boolean) => {
    let head = { x: 0, y: 0 };
    for (const { path, length, from } of parts) {
      const done = Math.min(length, Math.max(0, total * progress - from));
      // `hidden` strokes reveal as progress grows; the others cover up.
      path.setAttribute('stroke-dashoffset', String(length - done));
      // A round cap would otherwise leave a dot at the start of an untouched stroke.
      path.style.visibility = hidden && done === 0 ? 'hidden' : '';
      if (total * progress >= from) head = path.getPointAtLength(done);
    }
    return head;
  };
};
const draw = chain('.ink');
const erase = chain('.wipe-mask');

const DRAW = 1800;
const PLAN = 700;
const WIPE = 17300;
const REST = 1400;
const CYCLE = DRAW + PLAN + WIPE + REST;
const ease = (t: number) => 1 - Math.pow(1 - t, 3);


// The view box, in drawing units.
const VIEW = { x: 216, y: 7, w: 569, h: 320 };
// The same circles as the cat ears.
const RADIUS = 17;
const PITCH = 26;
// How far the eraser trails the pen, and how long a quiet pen lasts before the cat returns.
const DELAY = 1500;
// The eraser circles a drawn line exactly as fast as it circles the cat.
const SPEED = [...board.querySelectorAll<SVGPathElement>('.wipe-mask')].reduce((sum, path) => sum + path.getTotalLength(), 0) / (WIPE / 1000);
const IDLE = 3500;
// How long a piece of the route takes to fade after the eraser passes, and how many steps make a piece.
const FADE = 700;
const PIECE = 12;
// The board takes two strokes at a time; no more until they are wiped. A pause or leaving ends a stroke.
const MAX_STROKES = 2;
const PAUSE = 300;
// Past this share of the board marked, a fleet of erasers clears it. Measured on a grid of CELL squares.
const COVERAGE = 0.2;
const CELL = 20;
const CELLS = Math.ceil(VIEW.w / CELL) * Math.ceil(VIEW.h / CELL);
// Ten erasers tilted 37 degrees, tip to tail, flying up and to the right one after another.
const FLEET = { count: 10, angle: (37 * Math.PI) / 180, flight: 1100, stagger: 90 };
const pieces = [...board.querySelectorAll<SVGPathElement>('.trace')].map((path) => ({ path, end: Number(path.dataset.end) }));

interface Step {
  x: number;
  y: number;
  time: number;
  // A new stroke: the eraser travels here without wiping.
  jump: boolean;
  along: number;
  wiped?: number;
}

// The route that follows the drawn line. Steps before `faded` have left the screen.
let steps: Step[] = [];
let head = 0;
let faded = 0;
let moving = false;
let strokes = 0;
const marked = new Set<string>();
// Set when a third stroke is tried, until that movement ends.
let refused = false;
let lastMove = 0;
let fleet: { start: number; craft: SVGGElement[]; at: number[] } | null = null;
let drawing = false;
// Whether moving over the card starts a drawing. Cleared when the cat takes over under a resting mouse.
let armed = true;
let inside = false;
// The last pointer position, and where the drawn curve has got to (halfway towards it).
let pen: { x: number; y: number } | null = null;
let tip = { x: 0, y: 0 };
let fresh = true;
let budget = 0;
let travelled = 0;
let lastInk = 0;
let start = performance.now();
let last = start;
let visible = true;
let request = 0;

const toBoard = (e: PointerEvent) => ({
  x: VIEW.x + (e.offsetX / pad.clientWidth) * VIEW.w,
  y: VIEW.y + (e.offsetY / pad.clientHeight) * VIEW.h,
});

function clearCanvases() {
  for (const canvas of [inkCanvas, routeCanvas]) {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = card.clientWidth * ratio;
    canvas.height = card.clientHeight * ratio;
    const g = canvas.getContext('2d')!;
    const scale = canvas.width / VIEW.w;
    g.setTransform(scale, 0, 0, scale, -VIEW.x * scale, -VIEW.y * scale);
    g.lineCap = g.lineJoin = 'round';
  }
}

function beginDrawing() {
  drawing = true;
  steps = [];
  head = faded = 0;
  moving = false;
  endFleet();
  clearBoard();
  travelled = 0;
  budget = 0;
  pen = null;
  lastInk = performance.now();
  clearCanvases();
  card.classList.add('drawing');
  card.classList.remove('planning', 'wiping');
  play();
}

function resumeCat() {
  drawing = false;
  armed = !inside;
  card.classList.remove('drawing', 'wiping');
  start = performance.now();
}

function clearBoard() {
  strokes = 0;
  refused = false;
  marked.clear();
  card.classList.remove('full');
}

// Draws one curve of the line, and plans the route that circles along it.
function curve(to: { x: number; y: number }, control: { x: number; y: number }) {
  const from = tip;
  const length = Math.hypot(control.x - from.x, control.y - from.y) + Math.hypot(to.x - control.x, to.y - control.y);
  if (length < 0.5) return;
  ink.strokeStyle = getComputedStyle(card).getPropertyValue('--ink');
  ink.lineWidth = 9;
  ink.beginPath();
  ink.moveTo(from.x, from.y);
  ink.quadraticCurveTo(control.x, control.y, to.x, to.y);
  ink.stroke();

  const count = Math.ceil(length / 1.5);
  const now = performance.now();
  let previous = from;
  for (let k = 1; k <= count; k++) {
    const t = k / count;
    const x = (1 - t) ** 2 * from.x + 2 * t * (1 - t) * control.x + t * t * to.x;
    const y = (1 - t) ** 2 * from.y + 2 * t * (1 - t) * control.y + t * t * to.y;
    travelled += Math.hypot(x - previous.x, y - previous.y);
    previous = { x, y };
    const phase = (travelled / PITCH) * Math.PI * 2;
    steps.push({ x: x + RADIUS * Math.cos(phase), y: y + RADIUS * Math.sin(phase), time: now, jump: fresh, along: travelled });
    marked.add(`${Math.floor((x - VIEW.x) / CELL)},${Math.floor((y - VIEW.y) / CELL)}`);
    fresh = false;
  }
  tip = to;
}

// Each curve runs between the midpoints of successive pointer positions, so corners come out round.
function extend(e: PointerEvent) {
  // Nothing to draw on while the fleet is clearing the board.
  if (fleet) return;
  const at = toBoard(e);
  const now = performance.now();
  if (now - lastMove > PAUSE) {
    finishStroke();
    pen = null;
    refused = false;
  }
  if (pen && Math.hypot(at.x - pen.x, at.y - pen.y) < 2) return;
  lastMove = now;
  if (!pen) {
    // Once everything drawn has been wiped, the count starts again.
    if (head === steps.length) clearBoard();
    if (refused || strokes === MAX_STROKES) {
      refused = true;
      card.classList.add('full');
      return;
    }
    strokes++;
    pen = tip = at;
    fresh = true;
    lastInk = now;
    return;
  }
  // A little easing takes the jitter out of a slow hand.
  const to = { x: pen.x + (at.x - pen.x) * 0.75, y: pen.y + (at.y - pen.y) * 0.75 };
  curve({ x: (pen.x + to.x) / 2, y: (pen.y + to.y) / 2 }, pen);
  pen = to;
  lastInk = now;
}

// Brings the line right up to the pointer once it pauses or leaves.
function finishStroke() {
  if (pen) curve(pen, pen);
}

function drawRoute(now: number) {
  route.save();
  route.setTransform(1, 0, 0, 1, 0, 0);
  route.clearRect(0, 0, routeCanvas.width, routeCanvas.height);
  route.restore();
  route.strokeStyle = '#5b7cff';
  route.lineWidth = 1.4;
  route.setLineDash([3, 5]);
  for (let i = faded; i < steps.length - 1; i += PIECE) {
    const end = Math.min(steps.length - 1, i + PIECE);
    const wiped = steps[end].wiped;
    const alpha = wiped === undefined ? 1 : 1 - (now - wiped) / FADE;
    if (alpha <= 0) {
      if (i === faded && end - i === PIECE) faded = end;
      continue;
    }
    route.globalAlpha = 0.55 * alpha;
    route.lineDashOffset = steps[i].along;
    route.beginPath();
    for (let k = i; k <= end; k++) {
      if (k === i || steps[k].jump) route.moveTo(steps[k].x, steps[k].y);
      else route.lineTo(steps[k].x, steps[k].y);
    }
    route.stroke();
  }
  route.globalAlpha = 1;
}

// Moves the eraser along the route at one speed. It sets off once the pen is DELAY ahead,
// and after catching up it waits for the same lead again.
function follow(now: number, dt: number) {
  if (!moving) {
    if (head === steps.length || now - steps[head].time < DELAY) return;
    moving = true;
    budget = 0;
  }
  budget += SPEED * dt;
  ink.save();
  ink.globalCompositeOperation = 'destination-out';
  ink.lineWidth = 34;
  while (head < steps.length && budget > 0) {
    const step = steps[head];
    const from = head && !step.jump ? steps[head - 1] : step;
    budget -= Math.hypot(step.x - from.x, step.y - from.y);
    ink.beginPath();
    ink.moveTo(from.x, from.y);
    ink.lineTo(step.x, step.y);
    ink.stroke();
    step.wiped = now;
    head++;
  }
  ink.restore();
  if (head === steps.length) moving = false;
  eraser.setAttribute('transform', `translate(${steps[head - 1].x} ${steps[head - 1].y})`);
}

// The fleet's geometry, in drawing units: \`along\` is the flight direction, \`across\` the line the erasers form.
const along = { x: Math.cos(FLEET.angle), y: -Math.sin(FLEET.angle) };
const across = { x: -Math.sin(FLEET.angle), y: -Math.cos(FLEET.angle) };
const reach = (axis: { x: number; y: number }) => Math.abs(axis.x) * VIEW.w + Math.abs(axis.y) * VIEW.h;
const LANE = reach(across) / FLEET.count;
const RUN = reach(along) / 2 + LANE;

// Where eraser \`i\` is, \`t\` of the way through its flight. Eraser 0 takes the top-left lane.
function flight(i: number, t: number) {
  const offset = reach(across) / 2 - (i + 0.5) * LANE;
  const gone = RUN * (2 * t - 1);
  return {
    x: VIEW.x + VIEW.w / 2 + across.x * offset + along.x * gone,
    y: VIEW.y + VIEW.h / 2 + across.y * offset + along.y * gone,
  };
}

function launchFleet(now: number) {
  // The line follower gives up: its route fades out and the board is cleared whole.
  for (const step of steps.slice(head)) step.wiped = now;
  head = steps.length;
  moving = false;
  pen = null;
  const craft = Array.from({ length: FLEET.count }, () => {
    const copy = eraser.cloneNode(true) as SVGGElement;
    copy.classList.add('flying');
    board.append(copy);
    return copy;
  });
  fleet = { start: now, craft, at: craft.map(() => 0) };
}

function endFleet() {
  fleet?.craft.forEach((copy) => copy.remove());
  fleet = null;
}

function flyFleet(now: number) {
  const { start, craft, at } = fleet!;
  ink.save();
  ink.globalCompositeOperation = 'destination-out';
  ink.lineWidth = LANE + 4;
  craft.forEach((copy, i) => {
    const t = Math.min(1, Math.max(0, (now - start - i * FLEET.stagger) / FLEET.flight));
    const from = flight(i, at[i]);
    const to = flight(i, t);
    if (t > at[i]) {
      ink.beginPath();
      ink.moveTo(from.x, from.y);
      ink.lineTo(to.x, to.y);
      ink.stroke();
      at[i] = t;
    }
    copy.setAttribute('transform', `translate(${to.x} ${to.y}) rotate(${(-FLEET.angle * 180) / Math.PI}) scale(${LANE / 87})`);
  });
  ink.restore();
  if (at[FLEET.count - 1] < 1) return;
  ink.clearRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  endFleet();
  steps = [];
  head = faded = 0;
  clearBoard();
  lastInk = now;
}

function drawFrame(now: number, dt: number) {
  if (now - lastInk > 200) finishStroke();
  if (!fleet && marked.size > COVERAGE * CELLS) launchFleet(now);
  if (fleet) flyFleet(now);
  else follow(now, dt);
  drawRoute(now);

  const done = !fleet && head === steps.length;
  if (done) card.classList.remove('full');
  card.classList.toggle('wiping', !fleet && head > 0 && !done);
  if (done && now - lastInk > (inside ? IDLE : DELAY)) resumeCat();
}

function loopFrame(now: number) {
  if (reduceMotion) {
    draw(1, true);
    erase(0, true);
    return;
  }
  const t = (now - start) % CYCLE;
  draw(ease(Math.min(1, t / DRAW)), true);
  const wipe = Math.min(1, Math.max(0, (t - DRAW - PLAN) / WIPE));
  const p = erase(wipe, true);
  card.classList.toggle('planning', t > DRAW && t < DRAW + PLAN + WIPE);
  card.classList.toggle('wiping', wipe > 0 && wipe < 1);
  eraser.setAttribute('transform', `translate(${p.x} ${p.y})`);
  for (const piece of pieces) piece.path.classList.toggle('passed', wipe >= piece.end);
}

function frame(now: number) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (drawing) drawFrame(now, dt);
  else loopFrame(now);
  if (visible && (drawing || !reduceMotion)) request = requestAnimationFrame(frame);
}

function play() {
  cancelAnimationFrame(request);
  last = performance.now();
  request = requestAnimationFrame(frame);
}

// Touch keeps scrolling the page; drawing is for a mouse or pen.
pad.addEventListener('pointerenter', (e) => {
  if (e.pointerType === 'touch') return;
  inside = true;
  if (armed && !drawing) beginDrawing();
  pen = null;
});
pad.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch' && drawing) extend(e);
});
pad.addEventListener('pointerleave', () => {
  inside = false;
  armed = true;
  if (drawing) finishStroke();
  pen = null;
  refused = false;
});
pad.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || drawing) return;
  inside = true;
  beginDrawing();
  extend(e);
});

new IntersectionObserver(([entry]) => {
  const was = visible;
  visible = entry.isIntersecting;
  if (visible && !was) play();
}).observe(card);
play();
