type P = { x: number; y: number };

// Side view in metres, from the sim model with the lift at 0.422 m. Floor at y = 0, table on the right.
const VIEW = { x: 0.9, w: 1.9, h: 1.55 };
const TABLE = { x: 1.95, top: 0.75 };
const BASE = { w: 0.61, h: 0.19, clearance: 0.05 };
const COLUMN_TOP = 1.37;
const SHOULDER = { dx: 0.07, h: 1.3 };
const L1 = 0.3;
const L2 = 0.26;
// Wrist to fingertip, with the eraser pitched 50 degrees down toward the table.
const HAND = { x: 0.25 * Math.cos((50 * Math.PI) / 180), y: -0.25 * Math.sin((50 * Math.PI) / 180) };
const REACH = L1 + L2;
const COMFORT = 0.9 * REACH;
const BASE_SPEED = 0.5;
// The chassis may slide under the top as far as the table's support, 8 cm in from the edge.
const LEG_X = TABLE.x + 0.08;
const BASE_MAX_X = LEG_X - BASE.w / 2;
const HOME_X = 1.45; // where the locked base stands: it reaches the front of the table only

// The planned run: small back-and-forth strokes that start at the front of the table and work toward the back.
const LOOP_S = 16;
const RESUME_MS = 5000;

function planTarget(t: number): P {
  const phase = t % LOOP_S;
  const smooth = (u: number) => u * u * (3 - 2 * u);
  const along = phase < 11 ? phase / 11 : phase < 13 ? 1 : smooth(1 - (phase - 13) / 3);
  return { x: 2.02 + 0.33 * along + 0.04 * Math.sin(phase * 5), y: TABLE.top + 0.015 };
}

export function mountReachDemo(root: HTMLElement) {
  const who = root.querySelector<HTMLElement>('[data-who]')!;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const panes = [...root.querySelectorAll<HTMLElement>('figure[data-mode]')].map((figure) => {
    const canvas = figure.querySelector('canvas')!;
    return {
      canvas,
      ctx: canvas.getContext('2d')!,
      status: figure.querySelector<HTMLElement>('[data-status]')!,
      locked: figure.dataset.mode === 'locked',
      baseX: HOME_X,
    };
  });
  type Pane = (typeof panes)[number];

  // One target, drawn in both panes.
  let target: P = planTarget(0);
  let dragging = false;
  let lastInteraction = -Infinity;
  let planStart = performance.now();
  let visible = false;
  let last = performance.now();
  let ctx = panes[0].ctx;
  let scale = 1;
  const dpr = Math.min(devicePixelRatio, 2);

  // Fetched once: the object stays live across theme changes.
  const styles = getComputedStyle(root);
  const css = (name: string) => styles.getPropertyValue(name).trim();
  // Rewriting unchanged text every frame would repaint it and re-announce the live region.
  const setText = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const toPx = (p: P): P => ({ x: (p.x - VIEW.x) * scale, y: (VIEW.h - p.y) * scale });
  const shoulder = (pane: Pane): P => ({ x: pane.baseX + SHOULDER.dx, y: SHOULDER.h });

  function resize() {
    for (const { canvas } of panes) {
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
    }
  }

  function baseGoal(pane: Pane) {
    if (pane.locked) return HOME_X;
    const s = shoulder(pane);
    const dy = target.y - HAND.y - s.y;
    const far = Math.sqrt(Math.max(0, COMFORT * COMFORT - dy * dy));
    const near = 0.2;
    const dx = target.x - HAND.x - s.x;
    let goal = pane.baseX;
    if (dx > far) goal += dx - far;
    else if (dx < near) goal -= near - dx;
    return Math.min(BASE_MAX_X, Math.max(VIEW.x + BASE.w / 2, goal));
  }

  // Elbow down, as on the robot: the upper arm hangs beside the column and the forearm reaches out.
  function solveArm(s: P, t: P) {
    const w = { x: t.x - HAND.x, y: t.y - HAND.y };
    const d = Math.hypot(w.x - s.x, w.y - s.y);
    const reachable = d <= REACH - 1e-3;
    const dd = Math.min(d, REACH - 1e-3);
    const a = Math.atan2(w.y - s.y, w.x - s.x);
    const cosB = (L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd);
    const b = Math.acos(Math.max(-1, Math.min(1, cosB)));
    const elbow = { x: s.x + L1 * Math.cos(a - b), y: s.y + L1 * Math.sin(a - b) };
    const wrist = { x: s.x + dd * Math.cos(a), y: s.y + dd * Math.sin(a) };
    const tip = { x: wrist.x + HAND.x, y: wrist.y + HAND.y };
    return { elbow, wrist, tip, reachable };
  }

  function line(points: P[], color: string, width: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    points.map(toPx).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }

  function draw(pane: Pane, now: number) {
    const canvas = pane.canvas;
    ctx = pane.ctx;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    scale = W / VIEW.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const ink = css('--ink');
    const muted = css('--muted');
    const lineColor = css('--line');
    const accent = css('--accent');
    const warn = css('--warn');

    const floor = toPx({ x: 0, y: 0 });
    line([{ x: VIEW.x, y: 0 }, { x: VIEW.x + VIEW.w, y: 0 }], lineColor, 1.5);
    ctx.fillStyle = muted;
    ctx.font = `500 ${Math.max(10, scale * 0.045)}px ${css('--font-mono')}`;

    const tableTop = toPx({ x: TABLE.x, y: TABLE.top });
    ctx.fillStyle = css('--bg-deep');
    ctx.fillRect(tableTop.x, tableTop.y, W - tableTop.x, scale * 0.05);
    ctx.fillRect(toPx({ x: LEG_X, y: 0 }).x, tableTop.y, scale * 0.05, floor.y - tableTop.y);
    ctx.strokeStyle = lineColor;
    ctx.strokeRect(tableTop.x, tableTop.y, W - tableTop.x + 2, scale * 0.05);
    ctx.fillStyle = muted;
    ctx.fillText('table', tableTop.x + scale * 0.6, tableTop.y - scale * 0.03);

    const s = shoulder(pane);
    const reachCenter = toPx({ x: s.x + HAND.x, y: s.y + HAND.y });
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = lineColor;
    ctx.beginPath();
    ctx.arc(reachCenter.x, reachCenter.y, COMFORT * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const b0 = toPx({ x: pane.baseX - BASE.w / 2, y: BASE.h + BASE.clearance });
    ctx.fillStyle = css('--surface');
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(b0.x, b0.y, BASE.w * scale, BASE.h * scale, 6);
    ctx.fill();
    ctx.stroke();
    for (const dx of [-0.2, 0.2]) {
      const c = toPx({ x: pane.baseX + dx, y: 0.05 });
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.05 * scale, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    }
    line([{ x: pane.baseX, y: BASE.h + BASE.clearance }, { x: pane.baseX, y: COLUMN_TOP }], ink, Math.max(3, scale * 0.032));
    line([{ x: pane.baseX, y: s.y }, s], ink, Math.max(3, scale * 0.032));
    const head = toPx({ x: pane.baseX - 0.06, y: COLUMN_TOP + 0.1 });
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(head.x, head.y, 0.17 * scale, 0.06 * scale, 3);
    ctx.fill();

    const arm = solveArm(s, target);
    const armColor = arm.reachable ? accent : warn;
    line([s, arm.elbow, arm.wrist], armColor, Math.max(4, scale * 0.028));
    line([arm.wrist, arm.tip], armColor, Math.max(3, scale * 0.018));
    line([{ x: arm.tip.x - 0.05, y: arm.tip.y }, { x: arm.tip.x + 0.05, y: arm.tip.y }], ink, Math.max(3, scale * 0.02));
    for (const p of [s, arm.elbow, arm.wrist]) {
      const q = toPx(p);
      ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(3, scale * 0.018), 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    }

    const tp = toPx(target);
    const pulse = reduceMotion ? 0 : (Math.sin(now / 300) + 1) / 2;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, 9 + pulse * 5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${css('--accent-rgb')}, ${0.15 + pulse * 0.1})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    return arm.reachable;
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const yours = dragging || now - lastInteraction < RESUME_MS;
    setText(who, yours ? 'Under your control' : reduceMotion ? 'Click or drag to move the target' : 'Running pre-planned trajectory');
    who.classList.toggle('you', yours);
    if (yours) planStart = now;
    else if (!reduceMotion) {
      // Ease from wherever the visitor left the target back to the start of the plan.
      const goal = planTarget((now - planStart) / 1000);
      const k = 1 - Math.exp(-dt * 8);
      target = { x: target.x + (goal.x - target.x) * k, y: target.y + (goal.y - target.y) * k };
    }
    for (const pane of panes) {
      const step = Math.max(-BASE_SPEED * dt, Math.min(BASE_SPEED * dt, baseGoal(pane) - pane.baseX));
      pane.baseX += step;
      const reachable = draw(pane, now);
      const moving = Math.abs(step) > 1e-4;
      setText(pane.status, !reachable ? 'Out of reach' : moving ? 'Base moving' : 'Base parked');
      pane.status.className = `status${!reachable ? ' warn' : moving ? ' moving' : ''}`;
    }
    if (visible) requestAnimationFrame(frame);
  }

  for (const { canvas } of panes) {
    const pointer = (event: PointerEvent): P => {
      const rect = canvas.getBoundingClientRect();
      const perPx = VIEW.w / rect.width;
      const x = VIEW.x + (event.clientX - rect.left) * perPx;
      const y = VIEW.h - (event.clientY - rect.top) * perPx;
      return {
        x: Math.max(VIEW.x + 0.05, Math.min(VIEW.x + VIEW.w - 0.05, x)),
        y: Math.max(TABLE.top + 0.015, Math.min(VIEW.h - 0.05, y)),
      };
    };
    const move = (event: PointerEvent) => {
      lastInteraction = performance.now();
      target = pointer(event);
    };
    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      canvas.classList.add('dragging');
      canvas.setPointerCapture(event.pointerId);
      move(event);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (dragging) move(event);
    });
    const release = () => {
      dragging = false;
      lastInteraction = performance.now();
      canvas.classList.remove('dragging');
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  const resizer = new ResizeObserver(resize);
  panes.forEach((pane) => resizer.observe(pane.canvas));
  resize();
  new IntersectionObserver(([entry]) => {
    const was = visible;
    visible = entry.isIntersecting;
    if (visible && !was) {
      last = performance.now();
      requestAnimationFrame(frame);
    }
  }).observe(root);
}
