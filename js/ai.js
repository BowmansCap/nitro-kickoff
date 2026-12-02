// Computer driver. Works for either team, so two of them can play each other on the menu screen.
import { A } from './sim.js';

export const LEVELS = {
  easy: { speed: 0.82, react: 0.3, noise: 8, boost: false, jump: true },
  medium: { speed: 0.92, react: 0.16, noise: 3, boost: true, jump: true },
  hard: { speed: 1.0, react: 0.07, noise: 0.8, boost: true, jump: true, aerial: true },
};

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function makeAI(level) {
  return { lvl: LEVELS[level] || LEVELS.medium, t: 0, tx: 0, tz: 0, nx: 0, stuck: 0, rev: 0, drive: false,
    out: { steer: 0, throttle: 0, boost: false, jump: false, pitch: 0 } };
}

export function aiThink(ai, me, ball, dt) {
  const lvl = ai.lvl, out = ai.out;
  const dir = me.team === 0 ? 1 : -1;
  me.speedScale = lvl.speed;
  const dxb = ball.x - me.x, dzb = ball.z - me.z, dist = Math.hypot(dxb, dzb);

  ai.t -= dt;
  if (ai.t <= 0) {
    ai.t = lvl.react;
    ai.nx = (Math.random() * 2 - 1) * lvl.noise;
    const sp = Math.max(14, Math.hypot(me.vx, me.vz));
    const tt = Math.min(1.2, dist / sp);
    const px = clamp(ball.x + ball.vx * tt, -A.W / 2 + 2, A.W / 2 - 2);
    const pz = clamp(ball.z + ball.vz * tt, -A.L / 2 + 2, A.L / 2 - 2);
    let ax = ai.nx - px, az = dir * A.L / 2 - pz;
    const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const rel = (me.x - px) * ax + (me.z - pz) * az;       // > 0: we are on the wrong side of the ball
    const lat = (me.x - px) * -az + (me.z - pz) * ax;
    ai.drive = false;
    const goalSide = (ball.z - me.z) * dir > 1.5;            // we are between the ball and our own goal
    const incoming = ball.vz * dir < -4;
    if (rel > -1 && goalSide && incoming) {
      const ti = clamp((me.z - ball.z) / ball.vz, 0, 1.5) * 0.8;   // where the ball will cross our path
      ai.tx = ball.x + ball.vx * ti; ai.tz = ball.z + ball.vz * ti; ai.drive = true;
    } else if (rel > -1) {
      const side = lat >= 0 ? 1 : -1;
      ai.tx = px - ax * 7 + -az * side * 6; ai.tz = pz - az * 7 + ax * side * 6;
    } else if (Math.abs(lat) > 0.7 * -rel + 2) {
      const back = clamp(-rel * 0.7, 3, 7);
      ai.tx = px - ax * back; ai.tz = pz - az * back;
    } else {
      ai.tx = px - ax * 0.8; ai.tz = pz - az * 0.8; ai.drive = true;
    }
    ai.tx = clamp(ai.tx, -A.W / 2 + 3, A.W / 2 - 3);
    ai.tz = clamp(ai.tz, -A.L / 2 + 3, A.L / 2 - 3);
  }

  const tdx = ai.tx - me.x, tdz = ai.tz - me.z, td = Math.hypot(tdx, tdz);
  // Angle between the nose and the target, measured in the plane of whatever surface the car is on
  // (so it also steers sensibly on a ramp or a wall).
  let dx3 = tdx, dy3 = -me.y + 0.8, dz3 = tdz;
  const kn = dx3 * me.ux + dy3 * me.uy + dz3 * me.uz;
  dx3 -= me.ux * kn; dy3 -= me.uy * kn; dz3 -= me.uz * kn;
  const cxr = me.fy * dz3 - me.fz * dy3, cyr = me.fz * dx3 - me.fx * dz3, czr = me.fx * dy3 - me.fy * dx3;
  const err = Math.atan2(cxr * me.ux + cyr * me.uy + czr * me.uz, me.fx * dx3 + me.fy * dy3 + me.fz * dz3);
  out.steer = clamp(-err * 3, -1, 1);
  const ae = Math.abs(err);
  out.throttle = ae > 0.5 && td < 16 ? (ae > 1.1 ? 0.28 : 0.45) : ae > 1.3 ? 0.6 : 1;
  out.boost = lvl.boost && ae < 0.2 && td > 10 && me.boost > 5;
  out.jump = lvl.jump && me.onGround && dist < 6 && ball.y > 3 && ball.y < 7.5 && ae < 0.5;

  out.slide = !!lvl.aerial && me.onGround && ae > 1.25 && Math.hypot(me.vx, me.vz) > 15;   // whip round with a slide
  // In the air: point the nose at a high ball and boost to it; otherwise level out for landing.
  out.pitch = 0;
  if (!me.onGround) {
    const chase = lvl.aerial && ball.y > me.y + 1.5 && dist < 24 && ae < 0.6;
    const want = chase ? Math.atan2(ball.y - me.y, Math.max(dist, 1)) + 0.25 : 0;
    out.pitch = clamp((want - me.pitch) * 4, -1, 1);
    if (chase) out.boost = me.boost > 0;
  } else if (lvl.aerial && ball.y > 6.5 && ball.vy > -8 && dist < 20 && dist > 6 && ae < 0.25 && me.boost > 30) {
    out.jump = true;
  }

  const speed = Math.hypot(me.vx, me.vz);
  if (ai.rev > 0) {
    ai.rev -= dt; out.throttle = -1; out.steer = -out.steer; out.boost = false;
  } else if (speed < 1.5 && td > 3) {
    ai.stuck += dt;
    if (ai.stuck > 0.8) { ai.stuck = 0; ai.rev = 0.7; }
  } else ai.stuck = 0;
  return out;
}
