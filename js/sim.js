// Match physics. No drawing code in here, so it can also run outside a browser.
// Axes: x across the pitch, y up, z along the pitch. Team 0 attacks +z, team 1 attacks -z.

export const A = { W: 60, L: 90, H: 20, R: 10, GW: 16, GH: 6.5, GD: 6, BR: 1.5 };
export const CAR = {
  hx: 1.0, hy: 0.55, hz: 1.9, rad: 1.6, groundY: 0.8,
  maxSpeed: 28, boostSpeed: 42, accel: 34, brake: 70, boostAccel: 36,
  grav: 36, jumpV: 13, boostDrain: 30,
};
const BALL_GRAV = 24;
const BALL_MAX = 75;

export const PADS = [
  { x: -19, z: -33, big: true }, { x: 19, z: -33, big: true },
  { x: -19, z: 33, big: true }, { x: 19, z: 33, big: true },
  { x: -25, z: 0 }, { x: 25, z: 0 }, { x: 0, z: -20 }, { x: 0, z: 20 },
  { x: -11, z: -9 }, { x: 11, z: -9 }, { x: -11, z: 9 }, { x: 11, z: 9 },
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function mkCar(team) {
  return {
    team, x: 0, y: CAR.groundY, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0,
    onGround: true, boost: 50, boosting: false, canAirJump: false, jumpHeld: false,
    flip: 0, steerVis: 0, speedScale: 1,
  };
}

export function createWorld() {
  const w = {
    cars: [mkCar(0), mkCar(1)],
    ball: { x: 0, y: A.BR, z: 0, vx: 0, vy: 0, vz: 0, dead: false },
    pads: PADS.map((p) => ({ x: p.x, z: p.z, big: !!p.big, t: 0 })),
    events: [],
  };
  kickoff(w);
  return w;
}

export function kickoff(w) {
  const b = w.ball;
  b.x = 0; b.y = A.BR; b.z = 0; b.vx = b.vy = b.vz = 0; b.dead = false;
  w.cars.forEach((c, i) => {
    c.x = 0; c.y = CAR.groundY; c.z = i === 0 ? -26 : 26;
    c.vx = c.vy = c.vz = 0; c.yaw = i === 0 ? 0 : Math.PI;
    c.onGround = true; c.boost = 50; c.boosting = false; c.canAirJump = false;
    c.flip = 0; c.jumpHeld = false;
  });
  for (const p of w.pads) p.t = 0;
}

// Keep something inside the rounded-rectangle side walls. Returns the impact speed (0 if none).
function confine(o, r, e, ball) {
  const hw = A.W / 2, hl = A.L / 2, cx = hw - A.R, cz = hl - A.R;
  const ax = Math.abs(o.x), az = Math.abs(o.z);
  const sx = o.x < 0 ? -1 : 1, sz = o.z < 0 ? -1 : 1;
  let hit = 0;
  if (ax > cx && az > cz) {
    const dx = ax - cx, dz = az - cz, d = Math.hypot(dx, dz), lim = A.R - r;
    if (d > lim) {
      const nx = (-dx / d) * sx, nz = (-dz / d) * sz;
      o.x = sx * (cx + (dx / d) * lim); o.z = sz * (cz + (dz / d) * lim);
      const vn = o.vx * nx + o.vz * nz;
      if (vn < 0) { o.vx -= (1 + e) * vn * nx; o.vz -= (1 + e) * vn * nz; hit = -vn; }
    }
    return hit;
  }
  if (ax > hw - r) {
    o.x = sx * (hw - r);
    if (o.vx * sx > 0) { hit = Math.abs(o.vx); o.vx *= -e; }
  }
  if (az > hl - r) {
    if (!ball) {
      o.z = sz * (hl - r);
      if (o.vz * sz > 0) { hit = Math.max(hit, Math.abs(o.vz)); o.vz *= -e; }
    } else if (az <= hl) {
      // End wall with a goal-shaped hole in it.
      const inOpening = ax < A.GW / 2 && o.y < A.GH;
      if (!inOpening) {
        o.z = sz * (hl - r);
        if (o.vz * sz > 0) { hit = Math.abs(o.vz); o.vz *= -e; }
      } else {
        // Nearest edge of the opening: a post or the crossbar.
        const ex = A.GW / 2 - ax, ey = A.GH - o.y;
        let px, py;
        if (ex < ey) { px = sx * A.GW / 2; py = o.y; } else { px = o.x; py = A.GH; }
        const dx = o.x - px, dy = o.y - py, dz = o.z - sz * hl;
        const d = Math.hypot(dx, dy, dz);
        if (d < r && d > 1e-5) {
          const nx = dx / d, ny = dy / d, nz = dz / d, pen = r - d;
          o.x += nx * pen; o.y += ny * pen; o.z += nz * pen;
          const vn = o.vx * nx + o.vy * ny + o.vz * nz;
          if (vn < 0) {
            o.vx -= (1 + e) * vn * nx; o.vy -= (1 + e) * vn * ny; o.vz -= (1 + e) * vn * nz;
            hit = -vn;
          }
        }
      }
    } else {
      // Inside the goal box.
      const lx = A.GW / 2 - r;
      if (ax > lx) { o.x = sx * lx; if (o.vx * sx > 0) o.vx *= -0.4; }
      if (o.y > A.GH - r) { o.y = A.GH - r; if (o.vy > 0) o.vy *= -0.4; }
      if (az > hl + A.GD - r) { o.z = sz * (hl + A.GD - r); if (o.vz * sz > 0) o.vz *= -0.3; }
    }
  }
  return hit;
}

function stepCar(c, inp, dt, ev) {
  const steer = clamp(inp.steer || 0, -1, 1), thr = clamp(inp.throttle || 0, -1, 1);
  const boosting = !!inp.boost && c.boost > 0;
  c.boosting = boosting;
  if (boosting) c.boost = Math.max(0, c.boost - CAR.boostDrain * dt);
  c.steerVis += (steer - c.steerVis) * Math.min(1, dt * 10);
  if (c.flip > 0) c.flip = Math.max(0, c.flip - dt);

  let fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  c.onGround = c.y <= CAR.groundY + 1e-3 && c.vy <= 0.01;

  if (inp.jump && !c.jumpHeld) {
    if (c.onGround) {
      c.vy = CAR.jumpV; c.onGround = false; c.canAirJump = true;
      ev.push({ t: 'jump', team: c.team });
    } else if (c.canAirJump) {
      c.canAirJump = false;
      c.vy = Math.max(c.vy, 0) * 0.5 + 9;
      c.vx += fx * 9; c.vz += fz * 9;
      c.flip = 0.45;
      ev.push({ t: 'jump', team: c.team, air: true });
    }
  }
  c.jumpHeld = !!inp.jump;

  if (c.onGround) {
    const rx = -fz, rz = fx;
    let vf = c.vx * fx + c.vz * fz, vr = c.vx * rx + c.vz * rz;
    const max = CAR.maxSpeed * c.speedScale;
    if (thr !== 0) {
      const opposing = (thr > 0) !== (vf > 0) && Math.abs(vf) > 0.5;
      if (opposing) vf += Math.sign(thr) * CAR.brake * dt;
      else if (thr > 0 && vf < max * thr) vf = Math.min(max * thr, vf + CAR.accel * dt);
      else if (thr < 0 && vf > max * 0.55 * thr) vf = Math.max(max * 0.55 * thr, vf - CAR.accel * dt);
    } else {
      vf *= Math.exp(-1.2 * dt);
    }
    if (boosting) vf = Math.min(CAR.boostSpeed, Math.max(vf, 0) + CAR.boostAccel * dt);
    const cap = boosting ? CAR.boostSpeed : Math.max(max * Math.max(thr, 0), 0);
    if (!boosting && vf > cap + 0.5) vf = Math.max(cap, vf - 22 * dt);
    vr *= Math.exp(-9 * dt);
    const sp = Math.abs(vf);
    const turn = lerp(3.1, 1.75, clamp(sp / CAR.boostSpeed, 0, 1)) * clamp(sp / 5, 0, 1);
    c.yaw -= steer * turn * dt * (vf >= 0 ? 1 : -1);
    fx = Math.sin(c.yaw); fz = Math.cos(c.yaw);
    c.vx = fx * vf + -fz * vr; c.vz = fz * vf + fx * vr;
    c.vy = 0; c.y = CAR.groundY;
  } else {
    c.vy -= CAR.grav * dt;
    c.yaw -= steer * 2.3 * dt;
    if (boosting) {
      c.vx += fx * CAR.boostAccel * 0.7 * dt; c.vz += fz * CAR.boostAccel * 0.7 * dt;
      c.vy += 17 * dt;
    }
    const hs = Math.hypot(c.vx, c.vz);
    if (hs > CAR.boostSpeed) { c.vx *= CAR.boostSpeed / hs; c.vz *= CAR.boostSpeed / hs; }
  }

  c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
  if (c.y <= CAR.groundY) {
    c.y = CAR.groundY;
    if (c.vy < 0) c.vy = 0;
  }
  if (c.y > A.H - 1) { c.y = A.H - 1; if (c.vy > 0) c.vy = 0; }
  const hit = confine(c, CAR.rad, 0.15, false);
  if (hit > 12) ev.push({ t: 'wall', p: hit, x: c.x, y: c.y, z: c.z });
}

function carCar(a, b, ev) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const d = Math.hypot(dx, dy, dz), min = 3.0;
  if (d >= min || d < 1e-5) return;
  const nx = dx / d, ny = dy / d, nz = dz / d, pen = (min - d) / 2;
  a.x -= nx * pen; a.z -= nz * pen; b.x += nx * pen; b.z += nz * pen;
  if (ny > 0.3) b.y += ny * pen * 2; else if (ny < -0.3) a.y -= ny * pen * 2;
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
  if (vn < 0) {
    const j = -(1 + 0.5) * vn / 2;
    a.vx -= nx * j; a.vz -= nz * j; b.vx += nx * j; b.vz += nz * j;
    if (-vn > 10) ev.push({ t: 'bump', p: -vn, x: (a.x + b.x) / 2, y: a.y, z: (a.z + b.z) / 2 });
  }
}

function stepBall(b, dt, ev) {
  b.vy -= BALL_GRAV * dt;
  const drag = Math.exp(-0.2 * dt);
  b.vx *= drag; b.vz *= drag;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  const r = A.BR;
  if (b.y < r) {
    b.y = r;
    if (b.vy < 0) {
      if (b.vy < -5) ev.push({ t: 'bounce', p: -b.vy, x: b.x, y: 0, z: b.z });
      b.vy = -b.vy * 0.62;
      if (b.vy < 1.4) b.vy = 0;
    }
    const roll = Math.exp(-0.55 * dt);
    b.vx *= roll; b.vz *= roll;
  }
  if (b.y > A.H - r) { b.y = A.H - r; if (b.vy > 0) b.vy *= -0.6; }
  const hit = confine(b, r, 0.72, true);
  if (hit > 6) ev.push({ t: 'bounce', p: hit, x: b.x, y: b.y, z: b.z });
  const s = Math.hypot(b.vx, b.vy, b.vz);
  if (s > BALL_MAX) { const k = BALL_MAX / s; b.vx *= k; b.vy *= k; b.vz *= k; }
}

function ballCar(b, c, ev) {
  const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
  const dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z;
  if (dx * dx + dy * dy + dz * dz > 16) return;
  const lx = dx * -cy + dz * sy, lz = dx * sy + dz * cy, ly = dy;
  const qx = clamp(lx, -CAR.hx, CAR.hx), qy = clamp(ly, -CAR.hy, CAR.hy), qz = clamp(lz, -CAR.hz, CAR.hz);
  let nx = lx - qx, ny = ly - qy, nz = lz - qz;
  const d = Math.hypot(nx, ny, nz);
  if (d >= A.BR) return;
  if (d < 1e-4) { nx = 0; ny = 1; nz = 0; } else { nx /= d; ny /= d; nz /= d; }
  if (ny < 0.5) { // a little lift so hits pop the ball off the ground
    ny += 0.13;
    const k = 1 / Math.hypot(nx, ny, nz); nx *= k; ny *= k; nz *= k;
  }
  const wx = nx * -cy + nz * sy, wz = nx * sy + nz * cy, wy = ny;
  const pen = A.BR - d;
  b.x += wx * pen; b.y += wy * pen; b.z += wz * pen;
  const vn = (b.vx - c.vx) * wx + (b.vy - c.vy) * wy + (b.vz - c.vz) * wz;
  if (vn < 0) {
    const j = -(1 + 0.12) * vn;
    b.vx += wx * j; b.vy += wy * j; b.vz += wz * j;
    c.vx -= wx * j * 0.07; c.vz -= wz * j * 0.07;
    if (j > 3) ev.push({ t: 'hit', p: j, team: c.team, x: b.x - wx * A.BR, y: b.y - wy * A.BR, z: b.z - wz * A.BR });
  }
}

export function step(w, dt, inputs) {
  const ev = w.events;
  stepCar(w.cars[0], inputs[0], dt, ev);
  stepCar(w.cars[1], inputs[1], dt, ev);
  carCar(w.cars[0], w.cars[1], ev);
  const b = w.ball;
  if (!b.dead) {
    stepBall(b, dt, ev);
    ballCar(b, w.cars[0], ev);
    ballCar(b, w.cars[1], ev);
    if (Math.abs(b.z) > A.L / 2 + A.BR * 0.7) {
      b.dead = true;
      ev.push({ t: 'goal', team: b.z > 0 ? 0 : 1, x: b.x, y: b.y, z: b.z });
    }
  }
  for (let i = 0; i < w.pads.length; i++) {
    const p = w.pads[i];
    if (p.t > 0) { p.t -= dt; continue; }
    for (const c of w.cars) {
      if (c.boost >= 100 || c.y > 3) continue;
      const rr = p.big ? 3.2 : 2.4;
      const dx = c.x - p.x, dz = c.z - p.z;
      if (dx * dx + dz * dz < rr * rr) {
        c.boost = p.big ? 100 : Math.min(100, c.boost + 25);
        p.t = p.big ? 8 : 4;
        ev.push({ t: 'pad', team: c.team, i });
        break;
      }
    }
  }
}
