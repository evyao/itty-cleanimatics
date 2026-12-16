type P = { x: number; y: number };
type Stroke = P[]; // table coordinates: u right, v from the far edge (0) to the near edge (1)
type Pad = P & { wipe: boolean };

export const TABLE = { left: 0.08, right: 0.92, top: 0.06, bottom: 0.7 };
const TABLE_WIDTH_M = 1.2;
const BASE_Y = 0.85;

const presets: Record<string, Stroke[]> = {
  vu: [
    [
      { x: 0.1, y: 0.3 },
      { x: 0.24, y: 0.78 },
      { x: 0.38, y: 0.3 },
    ],
    arc(0.7, 0.52, 0.15, 0.26, Math.PI, 0, 28, [{ x: 0.55, y: 0.3 }], [{ x: 0.85, y: 0.3 }]),
  ],
  loop: [arc(0.5, 0.52, 0.3, 0.26, 0, Math.PI * 2, 64)],
  zigzag: [
    [0.1, 0.12, 0.25, 0.38, 0.4, 0.62, 0.55, 0.8, 0.7, 0.45, 0.85, 0.7, 0.9, 0.3].reduce<P[]>(
      (pts, value, i, all) => (i % 2 ? pts : [...pts, { x: value, y: all[i + 1] }]),
      [],
    ),
  ],
};

function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number, head: P[] = [], tail: P[] = []) {
  const pts: P[] = [...head];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push({ x: cx + rx * Math.cos(a), y: cy - ry * Math.sin(a) * (a1 > a0 ? 1 : -1) });
  }
  return [...pts, ...tail];
}

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

function resample(points: P[], step: number) {
  const out = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = dist(a, b);
    let s = step - carry;
    while (s <= d) {
      out.push({ x: a.x + ((b.x - a.x) * s) / d, y: a.y + ((b.y - a.y) * s) / d });
      s += step;
    }
    carry = d - (s - step);
  }
  const last = points.at(-1)!;
  if (dist(out.at(-1)!, last) > step * 0.3) out.push(last);
  return out;
}

function extend(points: P[], by: number) {
  if (points.length < 2) return points;
  const ahead = (a: P, b: P) => {
    const d = dist(a, b) || 1;
    return { x: b.x + ((b.x - a.x) / d) * by, y: b.y + ((b.y - a.y) / d) * by };
  };
  return [ahead(points[1], points[0]), ...points, ahead(points.at(-2)!, points.at(-1)!)];
}

export function mountWipeBoard(root: HTMLElement) {
  const ink = root.querySelector<HTMLCanvasElement>('canvas.ink')!;
  const overlay = root.querySelector<HTMLCanvasElement>('canvas.overlay')!;
  const inkCtx = ink.getContext('2d', { willReadFrequently: true })!;
  const ctx = overlay.getContext('2d')!;
  const prompt = root.querySelector<HTMLElement>('.prompt')!;
  const wipeButton = root.querySelector<HTMLButtonElement>('[data-action="wipe"]')!;
  const steps = [...root.querySelectorAll<HTMLElement>('.steps li')];
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let strokes: Stroke[] = [];
  let stage: 'draw' | 'detect' | 'plan' | 'wipe' = 'draw';
  let stageStart = 0;
  let pads: Pad[] = [];
  let centerline: P[][] = [];
  let padIndex = 0;
  let padCursor = 0;
  let initialInk = 0;
  let base = { x: 0.5 };
  let outOfReach = false;
  let running = false;

  const css = (name: string) => getComputedStyle(root).getPropertyValue(name).trim();
  const tableRect = () => ({
    x: TABLE.left * w,
    y: TABLE.top * h,
    w: (TABLE.right - TABLE.left) * w,
    h: (TABLE.bottom - TABLE.top) * h,
  });
  const toPx = (p: P): P => {
    const t = tableRect();
    return { x: t.x + p.x * t.w, y: t.y + p.y * t.h };
  };
  const toTable = (p: P): P => {
    const t = tableRect();
    return { x: (p.x - t.x) / t.w, y: (p.y - t.y) / t.h };
  };
  const eraserRadius = () => tableRect().w * 0.045;
  const shoulder = () => ({ x: base.x * w, y: BASE_Y * h - h * 0.05 });
  const reach = () => BASE_Y * h - h * 0.05 - TABLE.bottom * h + tableRect().h * 0.74;

  function setStage(next: typeof stage) {
    stage = next;
    stageStart = performance.now();
    const order = ['draw', 'detect', 'plan', 'wipe'];
    steps.forEach((li, i) => {
      li.classList.toggle('on', li.dataset.step === next);
      li.classList.toggle('done', i < order.indexOf(next));
    });
    wipeButton.disabled = next !== 'draw' || strokes.length === 0;
    ink.style.cursor = next === 'draw' ? 'crosshair' : 'progress';
    kick();
  }

  function markerColor() {
    return document.documentElement.dataset.theme === 'dark' ? '#e6e8f2' : '#1a1c2c';
  }

  function drawStroke(stroke: Stroke, upTo = stroke.length) {
    if (stroke.length < 1) return;
    inkCtx.save();
    inkCtx.strokeStyle = markerColor();
    inkCtx.lineWidth = Math.max(4, tableRect().w * 0.012);
    inkCtx.lineCap = inkCtx.lineJoin = 'round';
    inkCtx.beginPath();
    const first = toPx(stroke[0]);
    inkCtx.moveTo(first.x, first.y);
    for (let i = 1; i < Math.min(upTo, stroke.length); i++) {
      const p = toPx(stroke[i]);
      inkCtx.lineTo(p.x, p.y);
    }
    if (stroke.length === 1) inkCtx.lineTo(first.x + 0.1, first.y);
    inkCtx.stroke();
    inkCtx.restore();
  }

  function redrawInk() {
    inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    inkCtx.clearRect(0, 0, w, h);
    strokes.forEach((s) => drawStroke(s));
  }

  function inkAmount() {
    const { data } = inkCtx.getImageData(0, 0, ink.width, ink.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4 * 3) if (data[i] > 40) n++;
    return n;
  }

  function resize() {
    dpr = Math.min(devicePixelRatio, 2);
    w = ink.clientWidth;
    h = ink.clientHeight;
    for (const c of [ink, overlay]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    if (stage !== 'draw') setStage('draw');
    redrawInk();
    kick();
  }

  function plan() {
    const t = tableRect();
    const r = eraserRadius();
    let ordered: P[][] = [];
    let remaining = strokes.map((s) => s.map(toPx));
    let cursor: P = { x: t.x, y: t.y + t.h };
    while (remaining.length) {
      let best = 0;
      let flip = false;
      let bestD = Infinity;
      remaining.forEach((s, i) => {
        const d0 = dist(cursor, s[0]);
        const d1 = dist(cursor, s.at(-1)!);
        if (d0 < bestD) [bestD, best, flip] = [d0, i, false];
        if (d1 < bestD) [bestD, best, flip] = [d1, i, true];
      });
      const s = remaining.splice(best, 1)[0];
      const oriented = flip ? [...s].reverse() : s;
      ordered.push(resample(extend(oriented, r * 0.6), 2));
      cursor = oriented.at(-1)!;
    }
    centerline = ordered;

    pads = [];
    const radius = r * 0.55;
    const pitch = r * 0.85;
    let s = 0;
    let previous: P | null = null;
    for (const line of ordered) {
      if (previous) for (const p of resample([previous, line[0]], 6)) pads.push({ ...p, wipe: false });
      for (let i = 0; i < line.length; i++) {
        if (i) s += dist(line[i - 1], line[i]);
        const phase = (s / pitch) * Math.PI * 2;
        pads.push({ x: line[i].x + radius * Math.cos(phase), y: line[i].y + radius * Math.sin(phase), wipe: true });
      }
      previous = line.at(-1)!;
    }
    const length = ordered.reduce((sum, line) => sum + line.reduce((a, p, i) => (i ? a + dist(line[i - 1], p) : 0), 0), 0);
    out('length').textContent = `${((length / t.w) * TABLE_WIDTH_M).toFixed(2)} m`;
  }

  function startWipe() {
    if (!strokes.length || stage !== 'draw') return;
    redrawInk();
    initialInk = inkAmount();
    out('coverage').textContent = '0%';
    plan();
    padIndex = 0;
    padCursor = 0;
    outOfReach = false;
    base.x = pads.length ? pads[0].x / w : 0.5;
    setStage('detect');
  }

  function erase(from: P, to: P) {
    inkCtx.save();
    inkCtx.globalCompositeOperation = 'destination-out';
    inkCtx.lineWidth = eraserRadius() * 2;
    inkCtx.lineCap = 'round';
    inkCtx.beginPath();
    inkCtx.moveTo(from.x, from.y);
    inkCtx.lineTo(to.x, to.y);
    inkCtx.stroke();
    inkCtx.restore();
  }

  function drawTags(now: number) {
    const t = tableRect();
    const size = Math.max(14, t.w * 0.035);
    const flash = stage === 'detect' ? 0.5 + 0.5 * Math.sin((now - stageStart) / 60) : 0;
    const corners = [
      [t.x + 4, t.y + 4],
      [t.x + t.w - size - 4, t.y + 4],
      [t.x + 4, t.y + t.h - size - 4],
      [t.x + t.w - size - 4, t.y + t.h - size - 4],
    ];
    corners.forEach(([x, y], k) => {
      ctx.fillStyle = '#111';
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = '#fff';
      const cell = size / 8;
      for (let i = 2; i < 6; i++)
        for (let j = 2; j < 6; j++) if (((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) & 4) ctx.fillRect(x + i * cell, y + j * cell, cell + 0.5, cell + 0.5);
      if (flash) {
        ctx.strokeStyle = `rgba(${css('--accent-rgb')}, ${flash})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 4, y - 4, size + 8, size + 8);
      }
    });
    if (stage === 'detect') {
      ctx.strokeStyle = `rgba(${css('--accent-rgb')}, 0.6)`;
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(t.x + 4 + size / 2, t.y + 4 + size / 2, t.w - 8 - size, t.h - 8 - size);
      ctx.setLineDash([]);
    }
  }

  function drawBase(target: Pad | null) {
    const sh = shoulder();
    const size = h * 0.12;
    const accent = css('--accent');
    const ink = css('--ink');

    ctx.save();
    ctx.strokeStyle = css('--line');
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.arc(sh.x, sh.y, reach(), Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = css('--surface');
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(base.x * w - size / 2, BASE_Y * h - size / 2, size, size, size * 0.18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      ctx.fillRect(base.x * w + dx * size * 0.36 - 3, BASE_Y * h + dy * size * 0.36 - 5, 6, 10);

    if (!target) return;
    const R = reach();
    const d = dist(sh, target);
    const reachable = d <= R;
    const tip = reachable ? target : { x: sh.x + ((target.x - sh.x) / d) * R, y: sh.y + ((target.y - sh.y) / d) * R };
    const L = R / 2;
    const dd = Math.min(dist(sh, tip), R - 0.01);
    const a = Math.atan2(tip.y - sh.y, tip.x - sh.x);
    const bend = Math.acos(Math.min(1, dd / (2 * L)));
    const elbow = { x: sh.x + L * Math.cos(a + bend), y: sh.y + L * Math.sin(a + bend) };
    ctx.strokeStyle = reachable ? accent : css('--warn');
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sh.x, sh.y);
    ctx.lineTo(elbow.x, elbow.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.fillStyle = ink;
    for (const p of [sh, elbow]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (target.wipe) outOfReach ||= !reachable;
  }

  function drawPlan(progress: number) {
    ctx.save();
    ctx.strokeStyle = `rgba(${css('--accent-rgb')}, 0.9)`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    const total = centerline.reduce((n, l) => n + l.length, 0);
    let budget = total * progress;
    for (const line of centerline) {
      ctx.beginPath();
      line.slice(0, Math.max(0, budget)).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      budget -= line.length;
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(${css('--accent-rgb')}, 0.22)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    pads.slice(0, Math.floor(pads.length * progress)).forEach((p, i) => (i && p.wipe ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.restore();
  }

  function frame(now: number) {
    running = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawTags(now);
    const elapsed = now - stageStart;
    let pad: Pad | null = null;

    if (stage === 'detect') {
      if (elapsed > 900) setStage('plan');
    } else if (stage === 'plan') {
      drawPlan(Math.min(1, elapsed / 1100));
      if (elapsed > 1300) setStage('wipe');
    } else if (stage === 'wipe') {
      drawPlan(1);
      const speed = Math.max(1, pads.length / 540);
      padCursor = Math.min(pads.length - 1, padCursor + speed);
      const next = Math.floor(padCursor);
      const advanced = next !== padIndex;
      for (let i = padIndex + 1; i <= next; i++) {
        const p = pads[i];
        if (p.wipe && pads[i - 1].wipe && dist(shoulder(), p) <= reach()) erase(pads[i - 1], p);
      }
      padIndex = next;
      pad = pads[padIndex];
      if (advanced && padIndex % 24 < speed) out('coverage').textContent = `${Math.round((1 - inkAmount() / Math.max(1, initialInk)) * 100)}%`;
      if (padIndex >= pads.length - 1) {
        out('coverage').textContent = `${Math.round((1 - inkAmount() / Math.max(1, initialInk)) * 100)}%${outOfReach ? ' · some out of reach' : ''}`;
        strokes = [];
        setStage('draw');
        steps.forEach((li) => li.classList.add('done'));
        prompt.classList.remove('gone');
      }
    }

    if (pad) {
      const goal = Math.min(TABLE.right + 0.02, Math.max(TABLE.left - 0.02, pad.x / w));
      base.x += (goal - base.x) * 0.06;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = css('--surface');
      ctx.strokeStyle = css('--accent');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, eraserRadius(), 0, Math.PI * 2);
      ctx.globalAlpha = pad.wipe ? 0.9 : 0.5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    drawBase(pad);

    if (stage !== 'draw') kick();
  }

  function kick() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }

  let drawing: Stroke | null = null;
  ink.addEventListener('pointerdown', (event) => {
    if (stage !== 'draw') return;
    const rect = ink.getBoundingClientRect();
    const p = toTable({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
    if (steps.every((li) => li.classList.contains('done'))) setStage('draw');
    ink.setPointerCapture(event.pointerId);
    drawing = [p];
    strokes.push(drawing);
    prompt.classList.add('gone');
    drawStroke(drawing);
  });
  ink.addEventListener('pointermove', (event) => {
    if (!drawing) return;
    const rect = ink.getBoundingClientRect();
    const p = toTable({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    const clamped = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
    if (dist(toPx(clamped), toPx(drawing.at(-1)!)) < 2) return;
    drawing.push(clamped);
    drawStroke(drawing.slice(-2));
  });
  const endStroke = () => {
    drawing = null;
    wipeButton.disabled = stage !== 'draw' || strokes.length === 0;
  };
  ink.addEventListener('pointerup', endStroke);
  ink.addEventListener('pointercancel', endStroke);

  wipeButton.addEventListener('click', startWipe);
  root.querySelector('[data-action="clear"]')!.addEventListener('click', () => {
    strokes = [];
    setStage('draw');
    redrawInk();
    prompt.classList.remove('gone');
    out('coverage').textContent = '–';
    out('length').textContent = '–';
  });
  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) =>
    button.addEventListener('click', () => {
      if (stage !== 'draw') return;
      strokes = presets[button.dataset.preset!].map((s) => resample(s, 0.01));
      setStage('draw');
      redrawInk();
      prompt.classList.add('gone');
      wipeButton.disabled = false;
      setTimeout(startWipe, 350);
    }),
  );

  new ResizeObserver(resize).observe(ink);
  new MutationObserver(() => {
    if (stage === 'draw') redrawInk();
    kick();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  setStage('draw');
}
