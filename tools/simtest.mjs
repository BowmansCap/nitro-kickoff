// Headless check: two computer drivers play for a while; fails on bad numbers or escapes.
import { createWorld, step, kickoff, A } from '../js/sim.js';
import { makeAI, aiThink } from '../js/ai.js';

for (const [l0, l1] of [['hard', 'hard'], ['hard', 'easy'], ['medium', 'medium']]) {
  const w = createWorld();
  const ais = [makeAI(l0), makeAI(l1)];
  const score = [0, 0]; let hits = 0, maxBall = 0;
  const dt = 1 / 120;
  for (let i = 0; i < 120 * 600; i++) {
    const inp = [aiThink(ais[0], w.cars[0], w.ball, dt), aiThink(ais[1], w.cars[1], w.ball, dt)];
    step(w, dt, inp);
    for (const e of w.events) {
      if (e.t === 'goal') { score[e.team]++; kickoff(w); }
      if (e.t === 'hit') hits++;
    }
    w.events.length = 0;
    const b = w.ball;
    for (const o of [b, ...w.cars]) {
      if (![o.x, o.y, o.z, o.vx, o.vy, o.vz].every(Number.isFinite)) throw new Error('bad number at step ' + i);
      if (Math.abs(o.x) > A.W / 2 + 0.1 || Math.abs(o.z) > A.L / 2 + A.GD + 0.1 || o.y < 0 || o.y > A.H) throw new Error('escaped arena at step ' + i + ' ' + JSON.stringify(o));
    }
    maxBall = Math.max(maxBall, Math.hypot(b.vx, b.vy, b.vz));
  }
  console.log(`${l0} v ${l1}: 10 min score ${score.join('-')}, hits ${hits}, top ball speed ${maxBall.toFixed(1)}`);
}
