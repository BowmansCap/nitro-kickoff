// Touch stick + buttons, with keyboard as a fallback for testing on a computer.
export class Input {
  constructor() {
    this.sx = 0; this.sy = 0; this.boost = false; this.jump = false; this.slide = false;
    this.keys = {};
    const zone = document.getElementById('stickZone'), base = document.getElementById('stick'), knob = document.getElementById('knob');
    const R = 52; let id = null, ox = 0, oy = 0;
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null; this.sx = this.sy = 0; base.classList.remove('on'); knob.style.transform = '';
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; ox = e.clientX; oy = e.clientY;
      try { zone.setPointerCapture(id); } catch (_) {}
      base.style.left = ox + 'px'; base.style.top = oy + 'px'; base.classList.add('on');
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.sx = dx / R; this.sy = -dy / R;
      knob.style.transform = `translate(${dx}px,${dy}px)`;
    });
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);

    const hold = (el, key) => {
      const down = (e) => { this[key] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); };
      const up = () => { this[key] = false; el.classList.remove('down'); };
      el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    };
    hold(document.getElementById('btnBoost'), 'boost');
    hold(document.getElementById('btnJump'), 'jump');
    hold(document.getElementById('btnSlide'), 'slide');

    addEventListener('keydown', (e) => { this.keys[e.code] = true; if (e.code === 'Space') e.preventDefault(); });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; this.boost = this.jump = this.slide = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    this.out = { steer: 0, throttle: 0, boost: false, jump: false, pitch: 0, dodgeX: 0, dodgeY: 0 };
  }

  get() {
    const k = this.keys, o = this.out;
    let steer = 0, thr = 0, pitch = 0, dX = 0, dY = 0;
    const mag = Math.hypot(this.sx, this.sy);
    if (mag > 0.18) {
      dX = this.sx; dY = this.sy;
      // In the air: pull the stick back to lift the nose, push forward to dip it (like a plane).
      if (Math.abs(this.sy) > 0.25) pitch = -this.sy;
      // Push anywhere to drive; pull straight back to reverse.
      thr = this.sy < -0.55 && Math.abs(this.sx) < 0.6 ? -1 : 1;
      const s = Math.abs(this.sx) < 0.12 ? 0 : this.sx;
      steer = Math.sign(s) * Math.pow(Math.abs(s), 1.3);
    }
    if (k.ArrowLeft || k.KeyA) steer -= 1;
    if (k.ArrowRight || k.KeyD) steer += 1;
    if (k.ArrowUp || k.KeyW) thr = 1;
    if (k.ArrowDown || k.KeyS) thr = -1;
    if (k.ArrowUp || k.KeyW) { pitch = -1; dY = 1; }
    if (k.ArrowDown || k.KeyS) { pitch = 1; dY = -1; }
    if (k.ArrowLeft || k.KeyA) dX = -1;
    if (k.ArrowRight || k.KeyD) dX = 1;
    o.pitch = pitch; o.dodgeX = dX; o.dodgeY = dY;
    o.steer = Math.max(-1, Math.min(1, steer)); o.throttle = thr;
    o.boost = this.boost || !!k.ShiftLeft || !!k.ShiftRight;
    o.jump = this.jump || !!k.Space;
    o.slide = this.slide || !!k.KeyE || !!k.ControlLeft;
    return o;
  }
}

// iPhone Safari ignores the page's "no zoom" setting: a quick double tap or a pinch zooms the whole page.
// Stop those gestures here; taps on the game's own buttons still work because they listen for pointer events.
{
  const stop = (e) => e.preventDefault();
  for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(t, stop, { passive: false });
  document.addEventListener("touchmove", (e) => { if (!(e.target && e.target.tagName === "INPUT")) e.preventDefault(); }, { passive: false });   // no pinch, no page dragging
  let lastEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now(), typing = e.target && e.target.tagName === 'INPUT';
    if (now - lastEnd < 350 && !typing) e.preventDefault();      // second tap of a double tap
    lastEnd = now;
  }, { passive: false });
}
