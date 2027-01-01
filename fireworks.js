/* New Year fireworks on the left side: rockets rise from the bottom, then burst as 3D shells.
   Shown on 1 and 2 January 2027 (local date). Add ?fireworks=1 to the address to preview on any day. */
(function () {
  'use strict';
  var d = new Date(), on = d.getFullYear() === 2027 && d.getMonth() === 0 && (d.getDate() === 1 || d.getDate() === 2);
  if (!on && !/[?&]fireworks=1/.test(location.search)) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:50;pointer-events:none;mix-blend-mode:screen';
  document.body.appendChild(cv);
  var ctx = cv.getContext('2d'), W = 0, H = 0, DPR = Math.min(2, window.devicePixelRatio || 1);
  function size() { W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
  size(); addEventListener('resize', size);
  var PAL = [[255, 214, 120], [255, 96, 80], [90, 230, 255], [120, 255, 140], [255, 150, 230], [255, 255, 255], [170, 140, 255], [255, 170, 60]];
  var rockets = [], sparks = [], flashes = [], last = performance.now(), next = 0, FOC = 520;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function launch() {
    var zone = W * 0.42;                                   // left half of the screen
    rockets.push({ x: rnd(W * 0.04, zone), y: H + 10, vx: rnd(-18, 18), vy: -rnd(H * 0.85, H * 1.15), tgt: rnd(H * 0.12, H * 0.5), col: PAL[(Math.random() * PAL.length) | 0], life: 0 });
  }
  function burst(x, y, col) {
    var n = (W < 500 ? 90 : 130) | 0, kind = Math.random(), sp = rnd(150, 260), two = Math.random() < .35, c2 = PAL[(Math.random() * PAL.length) | 0];
    flashes.push({ x: x, y: y, r: 0, a: .9, col: col });
    for (var i = 0; i < n; i++) {
      // random direction on a sphere -> depth (z) gives a real 3D look
      var u = Math.random() * 2 - 1, t = Math.random() * 6.2832, s = Math.sqrt(1 - u * u);
      var rr = kind < .3 ? 1 : rnd(.35, 1);                // ring-ish shell or full ball
      var c = two && i % 2 ? c2 : col;
      sparks.push({ x: x, y: y, z: 0, vx: s * Math.cos(t) * sp * rr, vy: u * sp * rr * .92, vz: s * Math.sin(t) * sp * rr, life: 0, max: rnd(1.5, 2.6), col: c, tw: Math.random() * 6, trail: 1 });
    }
    if (Math.random() < .5) for (var k = 0; k < 26; k++) sparks.push({ x: x, y: y, z: 0, vx: rnd(-70, 70), vy: rnd(-70, 40), vz: rnd(-70, 70), life: 0, max: rnd(.8, 1.5), col: [255, 255, 255], tw: Math.random() * 6, trail: 0, crackle: 1 });
  }
  function frame(now) {
    var dt = Math.min(.05, (now - last) / 1000); last = now;
    if (document.hidden) { requestAnimationFrame(frame); return; }
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,' + (1 - Math.pow(.012, dt)) + ')'; ctx.fillRect(0, 0, W, H);   // fading trails
    ctx.globalCompositeOperation = 'lighter';
    next -= dt; if (next <= 0) { launch(); if (Math.random() < .3) launch(); next = rnd(.7, 1.6); }
    var i, r, p, g;
    for (i = rockets.length - 1; i >= 0; i--) {
      r = rockets[i]; r.life += dt; r.vy *= Math.pow(.55, dt); r.x += r.vx * dt; r.y += r.vy * dt;
      sparks.push({ x: r.x + rnd(-1, 1), y: r.y, z: 0, vx: rnd(-14, 14), vy: rnd(20, 60), vz: rnd(-10, 10), life: 0, max: rnd(.35, .7), col: [255, 200, 120], tw: 0, trail: 0, ember: 1 });
      g = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, 9); g.addColorStop(0, 'rgba(255,245,220,.95)'); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(r.x, r.y, 9, 0, 6.2832); ctx.fill();
      if (r.y <= r.tgt || r.vy > -40) { burst(r.x, r.y, r.col); rockets.splice(i, 1); }
    }
    for (i = flashes.length - 1; i >= 0; i--) {
      p = flashes[i]; p.r += 520 * dt; p.a -= 2.4 * dt; if (p.a <= 0) { flashes.splice(i, 1); continue; }
      g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r); g.addColorStop(0, 'rgba(' + p.col.join(',') + ',' + (p.a * .3) + ')'); g.addColorStop(1, 'rgba(' + p.col.join(',') + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    var drag = Math.pow(.22, dt);
    for (i = sparks.length - 1; i >= 0; i--) {
      p = sparks[i]; p.life += dt; if (p.life >= p.max) { sparks.splice(i, 1); continue; }
      if (!p.ember) { p.vx *= drag; p.vy *= drag; p.vz *= drag; p.vy += 95 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      var k = p.life / p.max, persp = FOC / (FOC + p.z), a = Math.pow(1 - k, 1.4) * (p.crackle ? (Math.sin(p.life * 60 + p.tw) > 0 ? 1 : .15) : (.75 + .25 * Math.sin(p.life * 22 + p.tw)));
      var sx = p.x, sy = p.y, rad = (p.ember ? 2 : 2.8) * persp * (1 - k * .5);
      // the glow and bright core shrink/fade with depth, far sparks look smaller and dimmer
      a *= Math.min(1.1, .55 + persp * .5);
      g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad * 4);
      g.addColorStop(0, 'rgba(' + p.col.join(',') + ',' + (a * .75) + ')'); g.addColorStop(.35, 'rgba(' + p.col.join(',') + ',' + (a * .35) + ')'); g.addColorStop(1, 'rgba(' + p.col.join(',') + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, rad * 4, 0, 6.2832); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,' + (a * .9) + ')'; ctx.beginPath(); ctx.arc(sx, sy, rad * .45, 0, 6.2832); ctx.fill();
      if (p.trail && sparks.length < 900 && Math.random() < .18) sparks.push({ x: p.x, y: p.y, z: p.z, vx: p.vx * .05, vy: p.vy * .05, vz: 0, life: 0, max: .45, col: p.col, tw: 0, trail: 0, ember: 1 });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
