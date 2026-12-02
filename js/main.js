// Game flow: menu, kickoff countdown, play, goals, overtime, result.
import { Gfx, TEAM } from './gfx.js';
import { createWorld, step, kickoff, A } from './sim.js';
import { makeAI, aiThink } from './ai.js';
import { Input } from './input.js';
import { Sfx } from './sfx.js';
import { Net } from './net.js';

const $ = (id) => document.getElementById(id);
const showErr = (m) => { const e = $('err'); e.textContent = String(m); e.classList.remove('hidden'); };
addEventListener('error', (e) => showErr(e.message));
addEventListener('unhandledrejection', (e) => showErr(e.reason));

const STEP = 1 / 120, MATCH = 180;
const gfx = new Gfx($('c'));
const input = new Input();
const sfx = new Sfx();
const world = createWorld();
const net = new Net();
// ME: which car this player drives. Online, the room maker is car 0 (teal) and runs the match;
// the joiner is car 1 (pink), sends its controls and is shown what the room maker's game says.
let ME = 0;
const NET = { on: false, guest: false, remote: { steer: 0, throttle: 0 }, buf: [], off: null, hst: null, lastTx: 0, lastRx: 0, snapAt: 0, ot: false };

const S = {
  state: 'menu', score: [0, 0], time: MATCH, overtime: false, cd: 0, goalT: 0, acc: 0,
  level: localStorage.getItem('rs_level') || 'medium',
  cam: localStorage.getItem('rs_cam') || 'car',
  quality: localStorage.getItem('rs_gfx') || 'auto',
  paused: false, lastBeep: 0, bannerT: 0, fw: 0, fwT: 0, goalTeam: 0, goalZ: 1,
};

// ---------- replay recorder: the last few seconds of play, 60 pictures a second ----------
const REC_MAX = 60 * 7, rec = [];
let recTick = 0, post = 0;
const snapCar = (c) => ({ fx: c.fx, fy: c.fy, fz: c.fz, ux: c.ux, uy: c.uy, uz: c.uz, x: c.x, y: c.y, z: c.z, vx: c.vx, vy: c.vy, vz: c.vz, yaw: c.yaw, pitch: c.pitch, flip: c.flip,
  flipX: c.flipX, flipY: c.flipY, slide: c.slide, boosting: c.boosting, steerVis: c.steerVis, onGround: c.onGround, team: c.team });
function record() {
  if (++recTick % 2) return;
  const b = world.ball;
  rec.push({ b: { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, dead: b.dead }, c: [snapCar(world.cars[0]), snapCar(world.cars[1])] });
  if (rec.length > REC_MAX) rec.shift();
  if (S.state === 'goal') post++;
}
const view = { ball: {}, cars: [{}, {}], pads: world.pads };
const RP = { clip: null, i: 0, goalAt: 0, fired: false };
const mix = (a, b, t) => a + (b - a) * t;
function mixAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }
function setView(i) {
  const n = RP.clip.length - 1, i0 = Math.min(n, Math.floor(i)), i1 = Math.min(n, i0 + 1), t = i - i0;
  const A0 = RP.clip[i0], A1 = RP.clip[i1];
  Object.assign(view.ball, A0.b);
  if (!A0.b.dead && !A1.b.dead) { view.ball.x = mix(A0.b.x, A1.b.x, t); view.ball.y = mix(A0.b.y, A1.b.y, t); view.ball.z = mix(A0.b.z, A1.b.z, t); }
  for (let k = 0; k < 2; k++) {
    const a = A0.c[k], b = A1.c[k], v = view.cars[k];
    Object.assign(v, a);
    v.x = mix(a.x, b.x, t); v.y = mix(a.y, b.y, t); v.z = mix(a.z, b.z, t);
    v.yaw = mixAngle(a.yaw, b.yaw, t); v.pitch = mix(a.pitch, b.pitch, t);
    v.fx = mix(a.fx, b.fx, t); v.fy = mix(a.fy, b.fy, t); v.fz = mix(a.fz, b.fz, t);
    v.ux = mix(a.ux, b.ux, t); v.uy = mix(a.uy, b.uy, t); v.uz = mix(a.uz, b.uz, t);
    if (a.flip > 0 && b.flip > 0) v.flip = mix(a.flip, b.flip, t);
  }
}
function startReplay() {
  const want = 60 * 5 + post;
  RP.clip = rec.slice(-want); RP.goalAt = RP.clip.length - post; RP.i = 0; RP.fired = false;
  if (RP.clip.length < 90) return endReplay();
  S.state = 'replay';
  gfx.setReplayCam(S.goalZ, world.cars[S.goalTeam].x >= 0 ? -1 : 1);
  show('replayTag', true); show('hud', false); $('banner').classList.remove('show');
}
function endReplay() {
  show('replayTag', false); show('hud', true);
  if (NET.guest) { S.state = 'wait'; return; }
  if (S.overtime || S.time <= 0) finish(); else beginKickoff();
}
let ai = makeAI(S.level);
let demo = [makeAI('hard'), makeAI('hard')];
gfx.setQuality(S.quality);

// ---------- UI ----------
const banner = (html, color, secs) => {
  const b = $('banner'); b.innerHTML = html; b.style.color = color || '#fff'; b.classList.add('show');
  S.bannerT = secs || 1.2;
};
const show = (id, on) => $(id).classList.toggle('hidden', !on);
function refreshMenu() {
  document.querySelectorAll('#levels .opt').forEach((o) => o.classList.toggle('sel', o.dataset.l === S.level));
  $('btnMute').textContent = sfx.muted ? 'SOUND OFF' : 'SOUND ON';
  $('btnGfx').textContent = S.quality === 'ultra' ? 'GRAPHICS: ULTRA (FULL RES)' : 'GRAPHICS: SMOOTH 60';
  $('btnCam').textContent = S.cam === 'ball' ? 'BALL CAM' : 'CAR CAM';
}
function hud() {
  $('s0').textContent = S.score[0]; $('s1').textContent = S.score[1];
  const t = Math.max(0, Math.ceil(S.time)), m = (t / 60) | 0, s = t % 60;
  $('timer').textContent = (S.overtime ? '+' : '') + m + ':' + String(s).padStart(2, '0');
  $('timer').classList.toggle('ot', S.overtime);
}
const tap = (id, fn) => $(id).addEventListener('click', (e) => { sfx.start(); fn(e); });

document.querySelectorAll('#levels .opt').forEach((o) => o.addEventListener('click', () => {
  S.level = o.dataset.l; localStorage.setItem('rs_level', S.level); refreshMenu();
}));
tap('btnPlay', () => {
  const el = document.documentElement;
  if (matchMedia('(pointer: coarse)').matches && el.requestFullscreen) {
    el.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
  }
  startMatch();
});
tap('btnMute', () => { sfx.setMuted(!sfx.muted); refreshMenu(); });
tap('btnGfx', () => {
  S.quality = S.quality === 'ultra' ? 'auto' : 'ultra'; localStorage.setItem('rs_gfx', S.quality);
  gfx.setQuality(S.quality); refreshMenu();
});
tap('btnCam', () => { S.cam = S.cam === 'ball' ? 'car' : 'ball'; localStorage.setItem('rs_cam', S.cam); refreshMenu(); });
tap('btnPause', () => { if (S.state !== 'over') { S.paused = !NET.on; $('pauseTitle').textContent = NET.on ? 'MENU' : 'PAUSED'; show('pause', true); } });
tap('btnResume', () => { S.paused = false; show('pause', false); });
tap('btnQuit', toMenu);
tap('btnAgain', startMatch);
tap('btnMenu', toMenu);
addEventListener('pointerdown', () => { if (S.state === 'replay' && !S.paused && RP.i > 20) { if (NET.on) net.send({ t: 'skip' }, true); endReplay(); } });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !NET.on && (S.state === 'play' || S.state === 'countdown' || S.state === 'goal')) { S.paused = true; show('pause', true); }
});
addEventListener('resize', () => gfx.resize());

// ---------- flow ----------
function startMatch() {
  if (NET.guest) { net.send({ t: 'again' }, true); return; }
  S.score = [0, 0]; S.time = MATCH; S.overtime = false; S.paused = false;
  ai = makeAI(S.level);
  world.cars[0].speedScale = 1;
  show('menu', false); show('result', false); show('pause', false); show('hud', true);
  beginKickoff();
  hud();
}
function beginKickoff() {
  kickoff(world); world.events.length = 0;
  gfx.snapCamera(world.cars[ME]);
  S.state = 'countdown'; S.cd = 3; S.lastBeep = 4; S.acc = 0; rec.length = 0; post = 0;
}
function toMenu() {
  if (NET.on) { NET.on = NET.guest = false; ME = 0; net.leave(); }
  show('online', false);
  S.state = 'menu'; S.paused = false; demo = [makeAI('hard'), makeAI('hard')];
  kickoff(world); world.events.length = 0;
  show('menu', true); show('result', false); show('pause', false); show('hud', false); show('replayTag', false);
  $('banner').classList.remove('show');
}
function finish() {
  S.state = 'over';
  const win = S.score[ME] > S.score[1 - ME];
  $('resTitle').textContent = win ? 'YOU WIN!' : 'DEFEAT';
  $('resTitle').style.color = win ? 'var(--t0)' : 'var(--t1)';
  $('resScore').textContent = S.score[ME] + ' - ' + S.score[1 - ME];
  show('result', true); show('hud', false);
  $('banner').classList.remove('show');
  sfx.goal(win);
}

const css = (n) => '#' + TEAM[n].toString(16).padStart(6, '0');
function events(inMatch, list = world.events, viewOnly = false) {
  if (NET.on && !NET.guest && list.length) net.send({ t: 'e', e: list }, true);
  for (const e of list) {
    if (e.t === 'hit') {
      sfx.hit(e.p);
      if (e.p > 12) gfx.burst(e.x, e.y, e.z, TEAM[e.team], Math.min(26, e.p | 0), e.p * 0.35, 0.5, 0.6);
      if (e.p > 25 && e.team === ME) gfx.shake = Math.max(gfx.shake, 0.25);
    } else if (e.t === 'bounce') {
      sfx.bounce(e.p);
      if (e.y > 0.5) gfx.wallHit(e.x, e.y, e.z);
    } else if (e.t === 'wall' || e.t === 'bump') {
      sfx.bounce(e.p * 1.5); gfx.burst(e.x, e.y, e.z, 0xffffff, 10, 8, 0.4, 0.5); gfx.wallHit(e.x, e.y, e.z);
    } else if (e.t === 'land') {
      gfx.burst(e.x, e.y, e.z, 0xbfe8ff, 8, 6, 0.35, 0.5); sfx.bounce(e.p * 0.6);
    } else if (e.t === 'jump') { if (e.team === ME && inMatch) sfx.jump(); }
    else if (e.t === 'pad') { if (e.team === ME && inMatch) sfx.pad(); }
    else if (e.t === 'goal') {
      gfx.burst(e.x, e.y, e.z, TEAM[e.team], 220, 34, 1.6, 1.4);
      gfx.burst(e.x, e.y, e.z, 0xffffff, 80, 20, 1.0, 1.0);
      gfx.shake = 1; gfx.wallHit(e.x, e.y, e.z);
      gfx.shockwave(e.x, 0.3, e.z, TEAM[e.team]);
      // The blast throws both cars back from the goal mouth.
      if (!viewOnly) for (const c of world.cars) {
        const dx = c.x - e.x, dz = c.z - e.z, d = Math.hypot(dx, dz) || 1, k = Math.max(0, 1 - d / 38);
        if (k > 0) { c.vx += (dx / d) * 30 * k; c.vz += (dz / d) * 30 * k; c.vy = 8 + 12 * k; c.canAirJump = false; }
      }
      S.goalTeam = e.team; S.goalZ = e.z > 0 ? 1 : -1; S.fw = 7; S.fwT = 0.15;
      if (inMatch) {
        post = 0;
        if (!viewOnly) { S.score[e.team]++; S.state = 'goal'; S.goalT = 2.2; }
        banner(e.team === ME ? 'GOAL!' : 'THEY SCORE', css(e.team), 2.4);
        sfx.goal(e.team === ME); hud();
      } else { S.demoReset = 1.5; }
    }
  }
  if (list === world.events) world.events.length = 0;
}

function simulate(dt, inputs) {
  S.acc += dt;
  let n = 0;
  while (S.acc >= STEP && n++ < 12) {
    if (typeof inputs === 'function') step(world, STEP, inputs()); else step(world, STEP, inputs);
    S.acc -= STEP;
    record();
  }
}
const demoInputs = () => [aiThink(demo[0], world.cars[0], world.ball, STEP), aiThink(demo[1], world.cars[1], world.ball, STEP)];
const matchInputs = () => [input.get(), NET.on ? NET.remote : aiThink(ai, world.cars[1], world.ball, STEP)];

// ---------- online ----------
const r3 = (v) => Math.round((v || 0) * 1000) / 1000;
const CF = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'yaw', 'pitch', 'flip', 'flipX', 'flipY', 'slide', 'steerVis', 'boost'];
const packCar = (c) => CF.map((k) => r3(c[k])).concat([c.boosting ? 1 : 0, c.onGround ? 1 : 0]);
function snapshot(now) {
  const b = world.ball;
  return { t: 's', h: Math.round(now), st: S.state, sc: S.score, tm: r3(S.time), ot: S.overtime ? 1 : 0, cd: r3(S.cd),
    b: [r3(b.x), r3(b.y), r3(b.z), r3(b.vx), r3(b.vy), r3(b.vz), b.dead ? 1 : 0],
    c: [packCar(world.cars[0]), packCar(world.cars[1])], p: world.pads.map((p) => (p.t <= 0 ? 1 : 0)).join('') };
}
// Joiner: draw the room maker's game a moment behind, sliding smoothly between the pictures received.
function applySnaps(now) {
  const buf = NET.buf; if (!buf.length) return null;
  const delay = net.mode === 'direct' ? 55 : 160;
  const rt = now - NET.off - delay;
  while (buf.length > 2 && buf[1].h <= rt) buf.shift();
  const a = buf[0], b = buf[1] || a;
  let t = b.h > a.h ? (rt - a.h) / (b.h - a.h) : 0; t = Math.max(0, Math.min(1.25, t));
  const jump = Math.hypot(a.b[0] - b.b[0], a.b[2] - b.b[2]) > 8 || a.b[6] !== b.b[6];
  const wb = world.ball, src = jump && t >= 0.5 ? b : a;
  wb.dead = !!src.b[6];
  if (jump) { wb.x = src.b[0]; wb.y = src.b[1]; wb.z = src.b[2]; }
  else { wb.x = mix(a.b[0], b.b[0], t); wb.y = mix(a.b[1], b.b[1], t); wb.z = mix(a.b[2], b.b[2], t); }
  wb.vx = src.b[3]; wb.vy = src.b[4]; wb.vz = src.b[5];
  for (let k = 0; k < 2; k++) {
    const ca = a.c[k], cb = b.c[k], c = world.cars[k];
    const far = Math.hypot(ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]) > 8, s = far && t >= 0.5 ? cb : ca;
    CF.forEach((f, i) => { c[f] = i < 12 && !far ? mix(ca[i], cb[i], t) : s[i]; });
    c.yaw = far ? s[12] : mixAngle(ca[12], cb[12], t);
    c.boosting = !!s[20]; c.onGround = !!s[21];
  }
  const last = buf[buf.length - 1];
  world.pads.forEach((p, i) => { p.t = last.p[i] === '1' ? 0 : 1; });
  return last;
}
function guestStep(dt, now) {
  const s = applySnaps(now); if (!s) return;
  S.score = s.sc; S.time = s.tm; S.cd = s.cd;
  if (s.ot && !S.overtime) banner('OVERTIME<small>NEXT GOAL WINS</small>', '#ffc23d', 2.2);
  S.overtime = !!s.ot;
  if (s.st !== NET.hst) {
    const prev = NET.hst; NET.hst = s.st;
    if (s.st === 'countdown') {
      show('replayTag', false); show('result', false); show('hud', true);
      rec.length = 0; post = 0; S.lastBeep = 4; S.state = 'countdown'; NET.snapAt = now + 250;
    } else if (s.st === 'play') { if (prev === 'countdown') { banner('GO!', '#ffc23d', 0.7); sfx.beep(true); } S.state = 'play'; }
    else if (s.st === 'goal') S.state = 'goal';
    else if (s.st === 'replay') { if (prev) startReplay(); else S.state = 'wait'; }
    else if (s.st === 'over') finish();
  }
  if (NET.snapAt && now > NET.snapAt) { NET.snapAt = 0; gfx.snapCamera(world.cars[ME]); }
  if (S.state === 'countdown') {
    const n = Math.ceil(S.cd);
    if (n !== S.lastBeep && n > 0) { S.lastBeep = n; banner(String(n), '#fff', 0.8); sfx.beep(false); }
  }
  if (S.state === 'play' || S.state === 'goal') { S.acc += dt; let n = 0; while (S.acc >= STEP && n++ < 12) { S.acc -= STEP; record(); } }
  hud();
}
function netTick(now) {
  if (!NET.on) return;
  if (now - NET.lastRx > 7000) return netLost('Connection lost.');
  if (now - NET.lastTx < 1000 / net.rate - 2) return;
  NET.lastTx = now;
  if (NET.guest) { const i = input.get(); net.send({ t: 'i', steer: r3(i.steer), throttle: i.throttle, boost: i.boost, jump: i.jump, pitch: r3(i.pitch), dodgeX: r3(i.dodgeX), dodgeY: r3(i.dodgeY), slide: i.slide }); }
  else net.send(snapshot(now));
}
function netLost(msg) { toMenu(); banner(msg, '#ffc23d', 3); }
net.onClose = netLost;
net.onMsg = (d) => {
  if (!NET.on) return;
  NET.lastRx = performance.now();
  if (d.t === 's' && NET.guest) {
    const off = NET.lastRx - d.h;
    NET.off = NET.off === null ? off : Math.min(off, NET.off + 0.05);
    const buf = NET.buf;
    if (!buf.length || d.h > buf[buf.length - 1].h) buf.push(d);
    if (buf.length > 40) buf.shift();
  } else if (d.t === 'i' && !NET.guest) NET.remote = d;
  else if (d.t === 'e' && NET.guest) events(true, d.e, true);
  else if (d.t === 'skip') { if (S.state === 'replay' && RP.i > 20) endReplay(); }
  else if (d.t === 'again' && !NET.guest) { if (S.state === 'over') startMatch(); }
};
net.onReady = (role) => {
  show('online', false); show('menu', false);
  NET.on = true; NET.guest = role === 'guest'; ME = NET.guest ? 1 : 0;
  NET.remote = { steer: 0, throttle: 0 }; NET.buf = []; NET.off = null; NET.hst = null; NET.lastRx = performance.now(); NET.lastTx = 0;
  if (NET.guest) { show('result', false); show('pause', false); show('hud', true); S.paused = false; S.overtime = false; S.state = 'wait'; }
  else startMatch();
};
const onStatus = (msg, failed) => {
  $('onStatus').textContent = msg;
  if (failed) { show('onWait', false); show('onChoose', true); }
};
net.onStatus = onStatus;
const fullscreen = () => {
  const el = document.documentElement;
  if (matchMedia('(pointer: coarse)').matches && el.requestFullscreen) {
    el.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
  }
};
const roomLink = () => location.origin + location.pathname + '?room=' + net.code;
tap('btnOnline', () => {
  show('menu', false); show('online', true); show('onWait', false); show('onChoose', true);
  onStatus('The room maker drives the teal car, the joiner the pink one.');
});
tap('btnOnBack', () => { net.leave(); show('online', false); show('menu', true); });
tap('btnHost', async () => {
  fullscreen(); show('onChoose', false); onStatus('Making a room…');
  try {
    const code = await net.host();
    $('roomCode').textContent = code; show('onWait', true);
    onStatus('Give this code to the other player. The match starts when they join.');
  } catch (e) { if (e.message !== 'cancelled') onStatus(e.message, true); }
});
tap('btnJoin', async () => {
  const code = $('roomIn').value.toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) return onStatus('Type the 4-letter room code first.');
  $('roomIn').blur(); fullscreen(); show('onChoose', false); onStatus('Looking for room ' + code + '…');
  try { await net.join(code); } catch (e) { if (e.message !== 'cancelled') onStatus(e.message, true); }
});
tap('btnShare', async () => {
  const url = roomLink();
  try {
    if (navigator.share) await navigator.share({ title: 'Nitro Kickoff', text: 'Join my room ' + net.code, url });
    else { await navigator.clipboard.writeText(url); onStatus('Link copied. Send it to the other player.'); }
  } catch (_) {}
});
{
  const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (room.length === 4) {
    show('menu', false); show('online', true); show('onWait', false); show('onChoose', true);
    $('roomIn').value = room; onStatus('Tap JOIN to enter room ' + room + '.');
  }
}
const idle = [{ steer: 0, throttle: 0 }, { steer: 0, throttle: 0 }];

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(0.05, raw);
  const me = world.cars[ME];
  let camMode = S.cam;
  netTick(now);
  if (NET.guest) guestStep(dt, now);

  if (S.paused) { gfx.camera(me, world.ball, S.state === 'replay' ? 'replay' : camMode, 0); gfx.render(); sfx.drive(0, false, false); return; }

  // Fireworks over the goal that was scored in.
  if (S.fw > 0 && (S.fwT -= dt) <= 0) {
    S.fw--; S.fwT = 0.22;
    const x = (Math.random() - 0.5) * 34, y = 9 + Math.random() * 8, z = S.goalZ * (A.L / 2 - 4 - Math.random() * 10);
    gfx.burst(x, y, z, Math.random() < 0.7 ? TEAM[S.goalTeam] : 0xffc23d, 60, 16, 1.3, 1.1);
    sfx.burst(0.25, 0.12, 1800);
  }

  if (S.state === 'replay') {
    // Play the saved clip back; slow motion around the moment the ball goes in.
    const near = RP.i > RP.goalAt - 55 && RP.i < RP.goalAt + 14;
    const rate = near ? 0.3 : 1;
    RP.i += dt * 60 * rate;
    if (!RP.fired && RP.i >= RP.goalAt) {
      RP.fired = true; const b = RP.clip[Math.max(0, RP.goalAt - 1)].b;
      gfx.burst(b.x, b.y, b.z, TEAM[S.goalTeam], 200, 32, 1.5, 1.4); gfx.shockwave(b.x, 0.3, b.z, TEAM[S.goalTeam]);
      gfx.shake = 0.8; sfx.goal(S.goalTeam === ME);
    }
    if (RP.i >= RP.clip.length - 1) { endReplay(); }
    else {
      setView(RP.i);
      gfx.speedFx = 0; gfx.sync(view, dt * rate); gfx.camera(view.cars[ME], view.ball, 'replay', dt); gfx.render(); gfx.perf(raw);
      sfx.drive(0, false, false);
      return;
    }
  }

  if (NET.guest) { /* shown from the room maker's game */ }
  else if (S.state === 'menu') {
    simulate(dt, demoInputs); events(false);
    if (S.demoReset > 0) { S.demoReset -= dt; if (S.demoReset <= 0) { kickoff(world); S.demoReset = 0; } }
    camMode = 'orbit';
  } else if (S.state === 'countdown') {
    S.cd -= dt;
    const n = Math.ceil(S.cd);
    if (n !== S.lastBeep && n > 0) { S.lastBeep = n; banner(String(n), '#fff', 0.8); sfx.beep(false); }
    if (S.cd <= 0) { S.state = 'play'; banner('GO!', '#ffc23d', 0.7); sfx.beep(true); }
  } else if (S.state === 'play') {
    simulate(dt, matchInputs);
    if (!S.overtime) {
      S.time -= dt;
      if (S.time <= 0) {
        if (S.score[0] === S.score[1]) { S.overtime = true; S.time = 0; banner('OVERTIME<small>NEXT GOAL WINS</small>', '#ffc23d', 2.2); }
        else { finish(); }
      }
    } else S.time += dt;
    hud();
    events(true);
  } else if (S.state === 'goal') {
    simulate(dt * 0.4, matchInputs); events(true);
    S.goalT -= dt;
    if (S.goalT <= 0) startReplay();
  } else if (S.state === 'over') {
    simulate(dt * 0.3, idle); world.events.length = 0;
    camMode = 'orbit';
  }

  if (S.bannerT > 0) { S.bannerT -= dt; if (S.bannerT <= 0) $('banner').classList.remove('show'); }

  const speed = Math.hypot(me.vx, me.vz);
  const inMatch = S.state === 'play' || S.state === 'goal' || S.state === 'countdown' || S.state === 'wait';
  gfx.speedFx = inMatch ? Math.max(0, Math.min(1, (speed - 27) / 14)) : 0;
  gfx.sync(world, dt);
  gfx.camera(me, world.ball, camMode, dt);
  gfx.render();
  gfx.perf(raw);
  const skid = me.onGround && me.slide > 0.3 ? Math.abs(me.vx * -Math.cos(me.yaw) + me.vz * Math.sin(me.yaw)) : 0;
  sfx.drive(speed, me.boosting, inMatch, skid);

  if (inMatch) {
    const bb = $('btnBoost'); bb.style.setProperty('--b', me.boost.toFixed(0)); bb.classList.toggle('empty', me.boost <= 0);
    arrow();
  }
  if ((S.statT = (S.statT || 0) + raw) > 0.5) { S.statT = 0; $('stats').textContent = gfx.stats() + (NET.on ? (net.mode === 'direct' ? '  ONLINE: DIRECT' : '  ONLINE: RELAY') : ''); }
}

// Arrow at the screen edge pointing to the ball when it is out of view.
function arrow() {
  const el = $('ballArrow'), b = world.ball;
  if (b.dead) { el.style.display = 'none'; return; }
  const p = gfx.project(b.x, b.y, b.z);
  let x = p.x, y = p.y;
  if (p.behind) { x = -x; y = -y; }
  if (!p.behind && Math.abs(x) < 0.95 && Math.abs(y) < 0.95) { el.style.display = 'none'; return; }
  if (p.behind && Math.abs(x) < 0.2) x = x < 0 ? -1 : 1; // straight behind: point to a side
  const k = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-3);
  const ex = x * k * 0.88, ey = y * k * 0.8;
  const w = innerWidth, h = innerHeight;
  el.style.display = 'block';
  el.style.transform = `translate(${(ex * 0.5 + 0.5) * w}px,${(-ey * 0.5 + 0.5) * h}px) rotate(${Math.atan2(ex * w, ey * h)}rad)`;
}

refreshMenu();
window.__game = { S, world, gfx, input, startMatch, toMenu, net, NET };
requestAnimationFrame(frame);

// iPhone Safari can leave the page slid down or up (after the keyboard closes, a rotate, or its toolbar
// moving), which shows a blank band and cuts the other edge off. Put it back whenever that happens.
function fixView() {
  const a = document.activeElement;
  if (a && a.tagName === 'INPUT') return;                 // leave it alone while typing a room code
  const vv = window.visualViewport;
  if (scrollX || scrollY || (vv && (vv.offsetTop || vv.offsetLeft))) { scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; }
  gfx.resize();
}
const fixSoon = () => { setTimeout(fixView, 60); setTimeout(fixView, 400); };
for (const t of ['orientationchange', 'focusout', 'pageshow']) addEventListener(t, fixSoon);
if (window.visualViewport) { visualViewport.addEventListener('resize', fixSoon); visualViewport.addEventListener('scroll', fixSoon); }
setInterval(() => { const vv = window.visualViewport; if (scrollY || scrollX || (vv && vv.offsetTop)) fixView(); }, 500);
