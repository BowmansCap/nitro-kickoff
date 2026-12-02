# Nitro Kickoff

1 v 1 rocket car football for phones. Plain HTML/CSS/JavaScript, no build step. 3D drawing uses three.js loaded from a CDN (pinned to 0.160.0).

- Play locally: `node tools/serve.js` then open http://localhost:8392 (it must be served, not opened as a file).
- Physics check without a browser: `node tools/simtest.mjs`.
- `js/sim.js` physics, `js/ai.js` computer driver, `js/gfx.js` 3D scene and shaders, `js/input.js` touch/keyboard, `js/sfx.js` sounds, `js/main.js` game flow.
- Keyboard for testing: WASD/arrows, Shift = boost, Space = jump.
