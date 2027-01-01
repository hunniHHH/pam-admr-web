/* New Year fireworks on the left side: rockets rise from the bottom, then burst as 3D shells.
   Shown on 1 and 2 January 2027 (local date). Add ?fireworks=1 to the address to preview on any day. */
(function () {
  'use strict';
  var d = new Date(), on = d.getFullYear() === 2027 && d.getMonth() === 0 && (d.getDate() === 1 || d.getDate() === 2);
  if (!on && !/[?&]fireworks=1/.test(location.search)) return;
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // ---- big 3D "2027" floating in the background (stays after the fireworks end) ----
  var st = document.createElement('style');
  st.textContent = '#y27{position:fixed;left:0;right:0;top:27%;height:0;z-index:-1;pointer-events:none;perspective:750px;display:flex;justify-content:center;opacity:0;animation:y27in 2.5s ease-out .3s forwards}' +
    '#y27 .rig{position:relative;transform-style:preserve-3d;animation:y27spin 10s ease-in-out infinite alternate' + (still ? ';animation:none;transform:rotateY(-14deg) rotateX(6deg)' : '') + '}' +
    '#y27 b{position:absolute;left:50%;top:0;white-space:nowrap;transform-origin:50% 50%;font:900 min(40vw,200px)/1 "Inter","Segoe UI",system-ui,sans-serif;letter-spacing:.02em;font-variant-numeric:tabular-nums}' +
    '#y27 .fr{transform:translateX(-50%) translateZ(0);background:linear-gradient(180deg,#fff7d6 0%,#ffd86b 38%,#f3a92e 62%,#fff0b0 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 18px rgba(255,205,90,.55)) drop-shadow(0 0 40px rgba(80,230,90,.25))}' +
    'body.ny .card{background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.02)),rgba(4,26,24,.34)!important;backdrop-filter:blur(2px)!important;-webkit-backdrop-filter:blur(2px)!important}' +
    '@keyframes y27in{to{opacity:.62}}' +
    '@keyframes y27spin{0%{transform:translateY(-8px) rotateY(-30deg) rotateX(9deg)}50%{transform:translateY(8px) rotateY(0deg) rotateX(-3deg)}100%{transform:translateY(-4px) rotateY(30deg) rotateX(7deg)}}';
  document.head.appendChild(st);
  var yr = document.createElement('div'); yr.id = 'y27'; yr.setAttribute('aria-hidden', 'true');
  var rig = '<div class="rig">', L;
  for (L = 16; L >= 1; L--) {          // stacked copies = real depth (extrusion), darker toward the back
    var sh = Math.round(120 - L * 5);
    rig += '<b style="transform:translateX(-50%) translateZ(-' + (L * 3) + 'px);color:rgb(' + (sh + 60) + ',' + (sh * .66 | 0) + ',' + (sh * .15 | 0) + ')">2027</b>';
  }
  rig += '<b class="fr">2027</b></div>';
  yr.innerHTML = rig; document.body.appendChild(yr); document.body.classList.add('ny');
  if (still) return;

  function mk(z, blur) {
    var c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:' + z + ';pointer-events:none;mix-blend-mode:screen' + (blur ? ';filter:blur(' + blur + 'px)' : '');
    document.body.appendChild(c); return c;
  }
  var cvB = mk(-1, 0.8), cvF = mk(50, 0);           // back layer (behind the cards) and front layer
  var ctxB = cvB.getContext('2d'), ctxF = cvF.getContext('2d'), ctx = ctxB, W = 0, H = 0, DPR = Math.min(2, window.devicePixelRatio || 1);
  function size() { W = innerWidth; H = innerHeight; [[cvB, ctxB], [cvF, ctxF]].forEach(function (a) { a[0].width = W * DPR; a[0].height = H * DPR; a[1].setTransform(DPR, 0, 0, DPR, 0, 0); }); }
  size(); addEventListener('resize', size);
  var PAL = [[255, 214, 120], [255, 96, 80], [90, 230, 255], [120, 255, 140], [255, 150, 230], [255, 255, 255], [170, 140, 255], [255, 170, 60]];
  var rockets = [], sparks = [], flashes = [], last = performance.now(), next = 0, fired = 0, TOTAL = 10, shake = 0, FOC = 520;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function launch(front) {
    if (front) rockets.push({ f: 1, sc: 1.5, x: rnd(W * .12, W * .5), y: H + 10, vx: rnd(-10, 10), vy: -rnd(H * .95, H * 1.2), tgt: rnd(H * .3, H * .5), col: PAL[(Math.random() * PAL.length) | 0], life: 0 });
    else rockets.push({ f: 0, sc: rnd(.4, .62), x: rnd(W * .03, W * .97), y: H + 10, vx: rnd(-14, 14), vy: -rnd(H * .7, H * 1.0), tgt: rnd(H * .06, H * .42), col: PAL[(Math.random() * PAL.length) | 0], life: 0 });
  }
  function burst(x, y, col, f, sc) {
    var n = ((W < 500 ? 90 : 130) * (f ? 1.3 : .8)) | 0, kind = Math.random(), sp = rnd(150, 260) * sc, two = Math.random() < .35, c2 = PAL[(Math.random() * PAL.length) | 0];
    flashes.push({ f: f, x: x, y: y, r: 0, a: f ? 1 : .5, col: col, sc: sc });
    for (var i = 0; i < n; i++) {
      var u = Math.random() * 2 - 1, t = Math.random() * 6.2832, s = Math.sqrt(1 - u * u);
      var rr = kind < .3 ? 1 : rnd(.35, 1);
      var c = two && i % 2 ? c2 : col;
      // front bursts are thrown toward the viewer (z < 0) so they grow and break out of the background
      var vz = s * Math.sin(t) * sp * rr; if (f) vz = -Math.abs(vz) * 1.25 - 30;
      sparks.push({ f: f, sc: sc, x: x, y: y, z: 0, vx: s * Math.cos(t) * sp * rr, vy: u * sp * rr * .92, vz: vz, life: 0, max: rnd(1.5, 2.6) * (f ? 1.15 : .9), col: c, tw: Math.random() * 6, trail: 1 });
    }
    if (Math.random() < .5) for (var k = 0; k < 26; k++) sparks.push({ f: f, sc: sc, x: x, y: y, z: 0, vx: rnd(-70, 70) * sc, vy: rnd(-70, 40) * sc, vz: rnd(-70, 70) * (f ? -1 : 1) * sc, life: 0, max: rnd(.8, 1.5), col: [255, 255, 255], tw: Math.random() * 6, trail: 0, crackle: 1 });
  }
  function frame(now) {
    var dt = Math.min(.05, (now - last) / 1000); last = now;
    if (document.hidden) { requestAnimationFrame(frame); return; }
    [ctxB, ctxF].forEach(function (c) { c.globalCompositeOperation = 'destination-out'; c.fillStyle = 'rgba(0,0,0,' + (1 - Math.pow(.012, dt)) + ')'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'lighter'; });   // fading trails
    next -= dt;
    if (next <= 0 && fired < TOTAL) { launch(fired === 2 || fired === 6 ? 1 : 0); fired++; next = rnd(.35, .65); }
    if (fired >= TOTAL && !rockets.length && !sparks.length && !flashes.length) { cvB.remove(); cvF.remove(); return; }   // done: 10 fireworks, then stop
    var i, r, p, g;
    for (i = rockets.length - 1; i >= 0; i--) {
      r = rockets[i]; ctx = r.f ? ctxF : ctxB; r.life += dt; r.vy *= Math.pow(.55, dt); r.x += r.vx * dt; r.y += r.vy * dt;
      sparks.push({ f: r.f, sc: r.sc, x: r.x + rnd(-1, 1), y: r.y, z: 0, vx: rnd(-14, 14), vy: rnd(20, 60), vz: rnd(-10, 10), life: 0, max: rnd(.35, .7), col: [255, 200, 120], tw: 0, trail: 0, ember: 1 });
      g = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, 9 * r.sc); g.addColorStop(0, 'rgba(255,245,220,' + (r.f ? .95 : .6) + ')'); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(r.x, r.y, 9 * r.sc, 0, 6.2832); ctx.fill();
      if (r.y <= r.tgt || r.vy > -40) { burst(r.x, r.y, r.col, r.f, r.sc); rockets.splice(i, 1); }
    }
    for (i = flashes.length - 1; i >= 0; i--) {
      p = flashes[i]; ctx = p.f ? ctxF : ctxB; p.r += 520 * p.sc * dt; p.a -= 2.4 * dt; if (p.a <= 0) { flashes.splice(i, 1); continue; }
      g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r); g.addColorStop(0, 'rgba(' + p.col.join(',') + ',' + (p.a * (p.f ? .22 : .2)) + ')'); g.addColorStop(1, 'rgba(' + p.col.join(',') + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    var drag = Math.pow(.22, dt);
    for (i = sparks.length - 1; i >= 0; i--) {
      p = sparks[i]; ctx = p.f ? ctxF : ctxB; p.life += dt; if (p.life >= p.max) { sparks.splice(i, 1); continue; }
      if (!p.ember) { p.vx *= drag; p.vy *= drag; p.vz *= drag; p.vy += 95 * p.sc * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      var k = p.life / p.max, persp = FOC / Math.max(FOC * .3, FOC + p.z), a = Math.pow(1 - k, 1.4) * (p.crackle ? (Math.sin(p.life * 60 + p.tw) > 0 ? 1 : .15) : (.75 + .25 * Math.sin(p.life * 22 + p.tw)));
      var sx = p.x, sy = p.y, rad = (p.ember ? 2 : 2.8) * persp * (1 - k * .5) * (p.f ? 1.1 : .8) * (p.sc < 1 ? 1 : 1);
      // the glow and bright core shrink/fade with depth, far sparks look smaller and dimmer
      a *= Math.min(1.1, .55 + persp * .5) * (p.f ? 1 : .7);
      g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad * 4);
      g.addColorStop(0, 'rgba(' + p.col.join(',') + ',' + (a * .75) + ')'); g.addColorStop(.35, 'rgba(' + p.col.join(',') + ',' + (a * .35) + ')'); g.addColorStop(1, 'rgba(' + p.col.join(',') + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, rad * 4, 0, 6.2832); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,' + (a * .9) + ')'; ctx.beginPath(); ctx.arc(sx, sy, rad * .45, 0, 6.2832); ctx.fill();
      if (p.trail && sparks.length < 900 && Math.random() < .18) sparks.push({ f: p.f, sc: p.sc, x: p.x, y: p.y, z: p.z, vx: p.vx * .05, vy: p.vy * .05, vz: 0, life: 0, max: .45, col: p.col, tw: 0, trail: 0, ember: 1 });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
