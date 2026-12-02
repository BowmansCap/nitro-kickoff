// Match physics. No drawing code in here, so it can also run outside a browser.
// Axes: x across the pitch, y up, z along the pitch. Team 0 attacks +z, team 1 attacks -z.

// F is the radius of the curved ramp that joins the floor to the walls.
export const A = { W: 60, L: 90, H: 20, R: 10, GW: 16, GH: 6.5, GD: 6, BR: 1.5, F: 5 };
export const CAR = {
  hx: 1.05, hy: 0.6, hz: 2.0, rad: 1.6, groundY: 0.8, airBoost: 46, capR: 1.1, capH: 1.0,
  maxSpeed: 28, boostSpeed: 42, accel: 34, brake: 70, boostAccel: 36,
  grav: 36, jumpV: 13, boostDrain: 30,
};
const BALL_GRAV = 24;
const BALL_MAX = 75;

export const PADS = [
  { x: -19, z: -33, big: true }, { x: 19, z: -33, big: true },
  { x: -19, z: 33, big: true }, { x: 19, z: 33, big: true },
  { x: -22, z: 0 }, { x: 22, z: 0 }, { x: 0, z: -20 }, { x: 0, z: 20 },
  { x: -11, z: -9 }, { x: 11, z: -9 }, { x: -11, z: 9 }, { x: 11, z: 9 },
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function mkCar(team) {
  return {
    team, x: 0, y: CAR.groundY, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0,
    onGround: true, boost: 50, boosting: false, canAirJump: false, jumpHeld: false,
    flip: 0, flipX: 0, flipY: 1, pitch: 0, slide: 0,
    fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, attached: true, noStick: 0, steerVis: 0, speedScale: 1,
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
    c.flip = 0; c.jumpHeld = false; c.pitch = 0; c.slide = 0;
    c.fx = 0; c.fy = 0; c.fz = i === 0 ? 1 : -1; c.ux = 0; c.uy = 1; c.uz = 0; c.attached = true; c.noStick = 0;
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

// ---- The inside surface of the arena: floor, curved ramps, walls ----
// Gives the distance from a point to the nearest surface and the direction pointing away from it.
// For cars the goal mouth is open floor leading into the goal box.
function surface(x, y, z, o, forCar) {
  const hw = A.W / 2, hl = A.L / 2, R = A.R, ax = Math.abs(x), az = Math.abs(z);
  const sx = x < 0 ? -1 : 1, sz = z < 0 ? -1 : 1;
  let d, nx, nz; const F = A.F;
  if (forCar && ax < A.GW / 2 - 0.2 && y < A.GH && az > hl - A.F - 1.5) {
    o.d = y; o.nx = 0; o.ny = 1; o.nz = 0; return o;     // goal mouth and goal box: plain floor (goalClamp keeps cars in)
  } else {
    const qx = ax - (hw - R), qz = az - (hl - R);
    if (qx > 0 && qz > 0) { const l = Math.hypot(qx, qz) || 1e-6; d = R - l; nx = (-qx / l) * sx; nz = (-qz / l) * sz; }
    else if (qx > qz) { d = R - qx; nx = -sx; nz = 0; }
    else { d = R - qz; nx = 0; nz = -sz; }
  }
  if (d < F && y < F) {                 // on the curve between floor and wall
    const a = F - d, b = F - y, l = Math.hypot(a, b) || 1e-6;
    o.d = F - l; o.nx = (nx * a) / l; o.ny = b / l; o.nz = (nz * a) / l;
  } else if (y < d) { o.d = y; o.nx = 0; o.ny = 1; o.nz = 0; }
  else { o.d = d; o.nx = nx; o.ny = 0; o.nz = nz; }
  return o;
}
const SF = {};

// Inside the goal box a car is simply stopped by the back and side nets.
function goalClamp(c) {
  const hl = A.L / 2, az = Math.abs(c.z), ax = Math.abs(c.x);
  if (az <= hl - 0.5 || ax >= A.GW / 2 || c.y >= A.GH) return;
  const sz = c.z < 0 ? -1 : 1, sx = c.x < 0 ? -1 : 1;
  if (az > hl + A.GD - 2.1) { c.z = sz * (hl + A.GD - 2.1); if (c.vz * sz > 0) c.vz = 0; }
  if (az > hl && ax > A.GW / 2 - 1.3) { c.x = sx * (A.GW / 2 - 1.3); if (c.vx * sx > 0) c.vx = 0; }
}

// Put the car's nose into the plane of the surface it stands on. Returns false if the nose points straight
// into (or out of) the surface, in which case a sensible direction is picked.
function flatten(c) {
  let k = c.fx * c.ux + c.fy * c.uy + c.fz * c.uz;
  let fx = c.fx - c.ux * k, fy = c.fy - c.uy * k, fz = c.fz - c.uz * k, l = Math.hypot(fx, fy, fz);
  if (l < 0.05) {
    k = c.vx * c.ux + c.vy * c.uy + c.vz * c.uz;
    fx = c.vx - c.ux * k; fy = c.vy - c.uy * k; fz = c.vz - c.uz * k; l = Math.hypot(fx, fy, fz);
    if (l < 0.5) { fx = -c.ux * c.uy; fy = 1 - c.uy * c.uy; fz = -c.uz * c.uy; l = Math.hypot(fx, fy, fz); }   // up the wall
    if (l < 0.05) { fx = 0; fy = 0; fz = 1; l = 1; }
  }
  c.fx = fx / l; c.fy = fy / l; c.fz = fz / l;
}

function stepCar(c, inp, dt, ev) {
  const steer = clamp(inp.steer || 0, -1, 1), thr = clamp(inp.throttle || 0, -1, 1), pin = clamp(inp.pitch || 0, -1, 1);
  const boosting = !!inp.boost && c.boost > 0;
  c.boosting = boosting;
  if (boosting) c.boost = Math.max(0, c.boost - CAR.boostDrain * dt);
  c.steerVis += (steer - c.steerVis) * Math.min(1, dt * 10);
  if (c.flip > 0) c.flip = Math.max(0, c.flip - dt);
  if (c.noStick > 0) c.noStick -= dt;

  // Thrown off the surface by a blast or a hard bump?
  if (c.attached && c.vx * c.ux + c.vy * c.uy + c.vz * c.uz > 4) c.attached = false;
  c.onGround = c.attached;
  const wantSlide = inp.slide && c.attached ? 1 : 0;
  c.slide += (wantSlide - c.slide) * Math.min(1, dt * (wantSlide ? 14 : 5));

  if (inp.jump && !c.jumpHeld) {
    if (c.attached) {
      // Jump straight off whatever surface the wheels are on (floor, ramp or wall).
      c.vx += c.ux * CAR.jumpV; c.vy += c.uy * CAR.jumpV; c.vz += c.uz * CAR.jumpV;
      c.attached = false; c.onGround = false; c.canAirJump = true; c.noStick = 0.15;
      ev.push({ t: 'jump', team: c.team });
    } else if (c.canAirJump) {
      c.canAirJump = false;
      const dx = inp.dodgeX || 0, dy = inp.dodgeY || 0, mag = Math.hypot(dx, dy);
      if (mag > 0.3) {
        // Dodge: a quick shove in the stick's direction, with a flip. Good for hard shots.
        const nx = dx / mag, ny = dy / mag, yaw = c.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx;
        c.vx += (fx * ny + rx * nx) * 11; c.vz += (fz * ny + rz * nx) * 11;
        c.vy = Math.max(c.vy, 0) * 0.4 + 4;
        c.flip = 0.45; c.flipX = nx; c.flipY = ny;
      } else {
        c.vx += c.ux * 5; c.vz += c.uz * 5; c.vy = Math.max(c.vy, 0) * 0.5 + 11 * Math.max(0.4, c.uy);   // second jump
      }
      ev.push({ t: 'jump', team: c.team, air: true });
    }
  }
  c.jumpHeld = !!inp.jump;

  if (c.attached) {
    surface(c.x, c.y, c.z, SF, true);
    c.ux = SF.nx; c.uy = SF.ny; c.uz = SF.nz;
    flatten(c);
    let fx = c.fx, fy = c.fy, fz = c.fz;
    const ux = c.ux, uy = c.uy, uz = c.uz;
    let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;       // right = forward x up
    let vf = c.vx * fx + c.vy * fy + c.vz * fz, vr = c.vx * rx + c.vy * ry + c.vz * rz;
    // Gravity pulls along the slope: climbing a wall costs speed, and a car across a wall drifts down.
    vf -= CAR.grav * fy * dt; vr -= CAR.grav * ry * dt * 0.6;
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
    const sl = c.slide;
    vr *= Math.exp(-lerp(9, 0.9, sl) * dt);
    const sp = Math.abs(vf), tot = Math.hypot(vf, vr);
    const turn = lerp(lerp(3.1, 1.75, clamp(sp / CAR.boostSpeed, 0, 1)) * clamp(sp / 5, 0, 1), 4.0 * clamp(tot / 5, 0, 1), sl);
    const ang = steer * turn * dt * (vf >= 0 ? 1 : -1), ca = Math.cos(ang), sa = Math.sin(ang);
    const ox = fx, oy = fy, oz = fz, orx = rx, ory = ry, orz = rz;
    fx = ox * ca + orx * sa; fy = oy * ca + ory * sa; fz = oz * ca + orz * sa;         // steer: turn about "up"
    rx = fy * uz - fz * uy; ry = fz * ux - fx * uz; rz = fx * uy - fy * ux;
    // With grip the car goes where the nose points; sliding, it keeps going the way it was.
    c.vx = lerp(fx * vf + rx * vr, ox * vf + orx * vr, sl);
    c.vy = lerp(fy * vf + ry * vr, oy * vf + ory * vr, sl);
    c.vz = lerp(fz * vf + rz * vr, oz * vf + orz * vr, sl);
    c.fx = fx; c.fy = fy; c.fz = fz;
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;

    goalClamp(c);
    surface(c.x, c.y, c.z, SF, true);
    if (SF.d > CAR.groundY + 0.7) {
      c.attached = false;                                   // drove off an edge
    } else {
      const k = CAR.groundY - SF.d;
      c.x += SF.nx * k; c.y += SF.ny * k; c.z += SF.nz * k;  // stay glued to the surface
      c.ux = SF.nx; c.uy = SF.ny; c.uz = SF.nz;
      const vn = c.vx * SF.nx + c.vy * SF.ny + c.vz * SF.nz;
      c.vx -= SF.nx * vn; c.vy -= SF.ny * vn; c.vz -= SF.nz * vn;
      // Too slow to hold on to a steep wall: peel off and fall.
      if (SF.ny < 0.35 && Math.hypot(c.vx, c.vy, c.vz) < 8) {
        c.attached = false; c.noStick = 0.35; c.canAirJump = true;
        c.vx += SF.nx * 3; c.vz += SF.nz * 3;
      }
    }
    if (c.y > A.H - 1.3) { c.y = A.H - 1.3; if (c.vy > 0) c.vy = 0; }
  } else {
    // In the air the car is a little rocket: turn and pitch it, and boost pushes where the nose points.
    c.vy -= CAR.grav * dt;
    let fx = c.fx, fy = c.fy, fz = c.fz, ux = c.ux, uy = c.uy, uz = c.uz;
    const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
    const ya = steer * 2.6 * dt, pa = c.flip <= 0 ? pin * 3.2 * dt : 0;
    fx += rx * ya + ux * pa; fy += ry * ya + uy * pa; fz += rz * ya + uz * pa;
    ux -= c.fx * pa; uy -= c.fy * pa; uz -= c.fz * pa;
    let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
    // Roll gently back to wheels-down, so leaving a wall never leaves the car on its side for long.
    let tx = -fx * fy, ty = 1 - fy * fy, tz = -fz * fy; const tl = Math.hypot(tx, ty, tz);
    if (tl > 0.25) { const k = 1 - Math.exp(-4 * dt); ux += (tx / tl - ux) * k; uy += (ty / tl - uy) * k; uz += (tz / tl - uz) * k; }
    let kk = ux * fx + uy * fy + uz * fz; ux -= fx * kk; uy -= fy * kk; uz -= fz * kk;
    l = Math.hypot(ux, uy, uz);
    if (l < 1e-3) { ux = 0; uy = 1; uz = 0; kk = fy; ux -= fx * kk; uy -= fy * kk; uz -= fz * kk; l = Math.hypot(ux, uy, uz) || 1; }
    ux /= l; uy /= l; uz /= l;
    c.fx = fx; c.fy = fy; c.fz = fz; c.ux = ux; c.uy = uy; c.uz = uz;
    if (boosting) { c.vx += fx * CAR.airBoost * dt; c.vy += fy * CAR.airBoost * dt; c.vz += fz * CAR.airBoost * dt; }
    const hs = Math.hypot(c.vx, c.vz);
    if (hs > CAR.boostSpeed) { c.vx *= CAR.boostSpeed / hs; c.vz *= CAR.boostSpeed / hs; }
    if (c.vy > 34) c.vy = 34;
    c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
    if (c.y > A.H - 1) { c.y = A.H - 1; if (c.vy > 0) c.vy = 0; }
    if (Math.abs(c.z) > A.L / 2 && c.y > A.GH - 0.9) { c.y = A.GH - 0.9; if (c.vy > 0) c.vy = 0; }   // goal roof

    goalClamp(c);
    surface(c.x, c.y, c.z, SF, true);
    if (SF.d < CAR.groundY + 0.02) {
      const k = CAR.groundY - SF.d;
      c.x += SF.nx * k; c.y += SF.ny * k; c.z += SF.nz * k;
      const vn = c.vx * SF.nx + c.vy * SF.ny + c.vz * SF.nz;
      if (vn < 0) { c.vx -= SF.nx * vn; c.vy -= SF.ny * vn; c.vz -= SF.nz * vn; }
      if (c.noStick <= 0 && vn < 1) {
        // Touch down wheels-first on whatever was hit: floor, ramp or wall.
        if (vn < -14) ev.push({ t: 'land', p: -vn, x: c.x - SF.nx * 0.6, y: c.y - SF.ny * 0.6, z: c.z - SF.nz * 0.6 });
        c.attached = true; c.ux = SF.nx; c.uy = SF.ny; c.uz = SF.nz;
        flatten(c);
      }
    }
  }
  // Heading and nose angle, for the camera and the computer driver.
  if (Math.hypot(c.fx, c.fz) > 0.1) c.yaw = Math.atan2(c.fx, c.fz);
  c.pitch = Math.asin(clamp(c.fy, -1, 1));
}

// The car's own axes in world space: right, up, forward (yaw then pitch; nose up is positive pitch).
function axes(c, o) {
  o.fx = c.fx; o.fy = c.fy; o.fz = c.fz; o.ux = c.ux; o.uy = c.uy; o.uz = c.uz;
  o.rx = c.fy * c.uz - c.fz * c.uy; o.ry = c.fz * c.ux - c.fx * c.uz; o.rz = c.fx * c.uy - c.fy * c.ux;
  return o;
}
const AX = {}, AX2 = {};

// Car against car: each car is a capsule (a fat line along its length), so nose and tail hits count.
function carCar(a, b, ev) {
  const dx0 = b.x - a.x, dy0 = b.y - a.y, dz0 = b.z - a.z;
  if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > 36) return;
  const A1 = axes(a, AX), B1 = axes(b, AX2), h = CAR.capH;
  // closest points between segment a.pos + s*fa and b.pos + t*fb, s,t in [-h, h]
  const d1x = A1.fx, d1y = A1.fy, d1z = A1.fz, d2x = B1.fx, d2y = B1.fy, d2z = B1.fz;
  const rx = -dx0, ry = -dy0, rz = -dz0;
  const bb = d1x * d2x + d1y * d2y + d1z * d2z, cc = d1x * rx + d1y * ry + d1z * rz, ff = d2x * rx + d2y * ry + d2z * rz;
  const den = 1 - bb * bb;
  let s = den > 1e-6 ? clamp((bb * ff - cc) / den, -h, h) : 0;
  let t = clamp(bb * s + ff, -h, h);
  s = clamp(bb * t - cc, -h, h);
  const px = a.x + d1x * s, py = a.y + d1y * s, pz = a.z + d1z * s;
  const qx = b.x + d2x * t, qy = b.y + d2y * t, qz = b.z + d2z * t;
  const dx = qx - px, dy = qy - py, dz = qz - pz;
  const d = Math.hypot(dx, dy, dz), min = CAR.capR * 2;
  if (d >= min || d < 1e-5) return;
  const nx = dx / d, ny = dy / d, nz = dz / d, pen = (min - d) / 2;
  a.x -= nx * pen; a.z -= nz * pen; b.x += nx * pen; b.z += nz * pen;
  if (ny > 0.3) b.y += ny * pen * 2; else if (ny < -0.3) a.y -= ny * pen * 2;
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
  if (vn < 0) {
    const j = -(1 + 0.5) * vn / 2;
    a.vx -= nx * j; a.vz -= nz * j; b.vx += nx * j; b.vz += nz * j;
    if (ny > 0.3) b.vy += ny * j; else if (ny < -0.3) a.vy -= ny * j;
    if (-vn > 10) ev.push({ t: 'bump', p: -vn, x: (px + qx) / 2, y: (py + qy) / 2, z: (pz + qz) / 2 });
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
  // Near or inside a goal the end wall has a hole with posts; everywhere else the ball meets the
  // same floor, ramps and walls as the cars, so it rolls up the curve instead of stopping dead.
  let hit = 0;
  const hl = A.L / 2, az = Math.abs(b.z);
  if (az > hl || (az > hl - A.F - r && Math.abs(b.x) < A.GW / 2 && b.y < A.GH)) hit = confine(b, r, 0.72, true);
  else {
    surface(b.x, b.y, b.z, SF, false);
    if (SF.d < r) {
      const k = r - SF.d; b.x += SF.nx * k; b.y += SF.ny * k; b.z += SF.nz * k;
      const vn = b.vx * SF.nx + b.vy * SF.ny + b.vz * SF.nz;
      if (vn < 0) {
        const e = SF.ny > 0.7 ? 0.62 : 0.72;
        const j = vn < -1.4 ? (1 + e) * vn : vn;            // soft contact: just roll along the curve
        b.vx -= j * SF.nx; b.vy -= j * SF.ny; b.vz -= j * SF.nz; if (SF.ny < 0.9) hit = -vn;
      }
    }
  }
  if (hit > 6) ev.push({ t: 'bounce', p: hit, x: b.x, y: b.y, z: b.z });
  const s = Math.hypot(b.vx, b.vy, b.vz);
  if (s > BALL_MAX) { const k = BALL_MAX / s; b.vx *= k; b.vy *= k; b.vz *= k; }
}

// Ball against car: the car is a box that turns and pitches with the car, so roofs, noses and
// undersides all hit the ball the way they look.
function ballCar(b, c, ev) {
  const dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z;
  if (dx * dx + dy * dy + dz * dz > 18) return;
  const a = axes(c, AX);
  const lx = dx * a.rx + dy * a.ry + dz * a.rz, ly = dx * a.ux + dy * a.uy + dz * a.uz, lz = dx * a.fx + dy * a.fy + dz * a.fz;
  const qx = clamp(lx, -CAR.hx, CAR.hx), qy = clamp(ly, -CAR.hy, CAR.hy), qz = clamp(lz, -CAR.hz, CAR.hz);
  let nx = lx - qx, ny = ly - qy, nz = lz - qz;
  const d = Math.hypot(nx, ny, nz);
  if (d >= A.BR) return;
  if (d < 1e-4) { nx = 0; ny = 1; nz = 0; } else { nx /= d; ny /= d; nz /= d; }
  let wx = nx * a.rx + ny * a.ux + nz * a.fx, wy = nx * a.ry + ny * a.uy + nz * a.fy, wz = nx * a.rz + ny * a.uz + nz * a.fz;
  if (wy < 0.5 && c.onGround && c.uy > 0.9) { // a touch of lift so ground hits pop the ball up a little
    wy += 0.14;
    const k = 1 / Math.hypot(wx, wy, wz); wx *= k; wy *= k; wz *= k;
  }
  const pen = A.BR - d;
  b.x += wx * pen; b.y += wy * pen; b.z += wz * pen;
  const vn = (b.vx - c.vx) * wx + (b.vy - c.vy) * wy + (b.vz - c.vz) * wz;
  if (vn < 0) {
    const j = -(1 + 0.12) * vn;
    b.vx += wx * j; b.vy += wy * j; b.vz += wz * j;
    c.vx -= wx * j * 0.07; c.vz -= wz * j * 0.07;
    if (!c.onGround) c.vy -= wy * j * 0.07;
    if (j > 3) ev.push({ t: 'hit', p: j, team: c.team, air: !c.onGround, x: b.x - wx * A.BR, y: b.y - wy * A.BR, z: b.z - wz * A.BR });
  }
}

export function step(w, dt, inputs) {
  const ev = w.events;
  stepCar(w.cars[0], inputs[0], dt, ev);
  stepCar(w.cars[1], inputs[1], dt, ev);
  if (w.tick & 1) carCar(w.cars[0], w.cars[1], ev); else carCar(w.cars[1], w.cars[0], ev);
  const b = w.ball;
  if (!b.dead) {
    stepBall(b, dt, ev);
    // Alternate who is checked first, so a hit by both cars at once favours neither side.
    w.tick = (w.tick | 0) + 1;
    const first = w.tick & 1;
    ballCar(b, w.cars[first], ev);
    ballCar(b, w.cars[1 - first], ev);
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
