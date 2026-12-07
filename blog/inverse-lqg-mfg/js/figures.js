/* Interactive figures of the post. Plain canvas, no dependencies besides lqg.js. */
(function () {
  'use strict';
  const L = window.LQG, SC = window.LQG_SCENARIOS;
  // Template palette: deep violet, medium violet 1/2, teal, and yellow.
  const C = { ink: '#330662', blue: '#702b9d', orange: '#009b8a', violet: '#7b5aa6', yellow: '#f4ec51', gray: '#9a9a9a', grid: '#e5e5e5', muted: '#666' };
  const FONT = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  const COST_KEYS = ['R', 'Q', 'QT', 'Qbar', 'QbarT'];
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- helpers --------------------------------------------------------------
  function fitCanvas(canvas, aspect) {
    const w = Math.max(280, Math.round(canvas.parentElement.clientWidth));
    const h = Math.round(w / aspect);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function makeView(b, w, h) {
    const s = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    return { s, X: (x) => w / 2 + (x - cx) * s, Y: (y) => h / 2 - (y - cy) * s,
             invX: (px) => cx + (px - w / 2) / s, invY: (py) => cy - (py - h / 2) / s };
  }

  /** Bounding box of trajectories (means and 2-sigma ellipses), padded to the canvas aspect. */
  function boundsOf(trajs, aspect, pad) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const tj of trajs) tj.xbar.forEach((m, k) => {
      const ex = 2 * Math.sqrt(tj.Sigma[k][0][0]), ey = 2 * Math.sqrt(tj.Sigma[k][1][1]);
      x0 = Math.min(x0, m[0] - ex); x1 = Math.max(x1, m[0] + ex);
      y0 = Math.min(y0, m[1] - ey); y1 = Math.max(y1, m[1] + ey);
    });
    x0 = Math.min(x0, 0); x1 = Math.max(x1, 0); y0 = Math.min(y0, 0); y1 = Math.max(y1, 0);
    const p = pad || 0.06, dx = (x1 - x0) * p, dy = (y1 - y0) * p;
    x0 -= dx; x1 += dx; y0 -= dy; y1 += dy;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    let wd = x1 - x0, ht = y1 - y0;
    if (wd / ht < aspect) wd = ht * aspect; else ht = wd / aspect;
    return { x0: cx - wd / 2, x1: cx + wd / 2, y0: cy - ht / 2, y1: cy + ht / 2 };
  }

  function ellipsePath(ctx, v, mean, S, k) {
    const a = S[0][0], b = S[0][1], d = S[1][1];
    const half = (a + d) / 2, disc = Math.sqrt(Math.max(half * half - (a * d - b * b), 0));
    const l1 = half + disc, l2 = Math.max(half - disc, 0), th = 0.5 * Math.atan2(2 * b, a - d);
    ctx.beginPath();
    ctx.ellipse(v.X(mean[0]), v.Y(mean[1]), k * Math.sqrt(l1) * v.s, k * Math.sqrt(l2) * v.s, -th, 0, 2 * Math.PI);
  }

  function drawPath(ctx, v, pts, upTo) {
    const n = upTo === undefined ? pts.length : upTo + 1;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = v.X(pts[k][0]), y = v.Y(pts[k][1]);
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function drawDot(ctx, v, pt, color, r) {
    ctx.beginPath(); ctx.arc(v.X(pt[0]), v.Y(pt[1]), (r || 4.5) + 2, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.beginPath(); ctx.arc(v.X(pt[0]), v.Y(pt[1]), r || 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = color; ctx.fill();
  }

  function drawTarget(ctx, v) {
    const x = v.X(0), y = v.Y(0);
    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 4 : 9;
      const px = x + r * Math.cos(angle), py = y + r * Math.sin(angle);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fillStyle = C.ink; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  function label(ctx, text, x, y, align, color) {
    ctx.save();
    ctx.font = FONT; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color || C.ink; ctx.fillText(text, x, y);
    ctx.restore();
  }

  const fmt = (x, d) => { const s = x.toFixed(d === undefined ? 2 : d); return /^-0\.0*$/.test(s) ? s.slice(1) : s; };
  const matHTML = (M) => '<span class="mat">' + M.map((r) => r.map((x) => '<span>' + fmt(x) + '</span>').join('')).join('') + '</span>';
  const sym = (M) => L.scale(L.add(M, L.tr(M)), 0.5);
  const gameParams = (sc, costs) => Object.assign({ A: sc.A, B: sc.B, sigma: sc.sigma, T: sc.T }, costs);

  /** Wire the range inputs of a figure. Sliders flagged data-log hold a power of two. */
  function bindSliders(root, onChange) {
    const inputs = Array.from(root.querySelectorAll('input[type="range"][data-key]'));
    const defaults = inputs.map((i) => i.value);
    const read = () => {
      const out = {};
      for (const i of inputs) {
        const raw = parseFloat(i.value), v = i.hasAttribute('data-log') ? Math.pow(2, raw) : raw;
        out[i.dataset.key] = v;
        const span = i.parentElement.querySelector('.val');
        if (span) span.textContent = (i.dataset.prefix || '') + fmt(v, i.dataset.digits === undefined ? 2 : +i.dataset.digits) + (i.dataset.suffix || '');
      }
      return out;
    };
    inputs.forEach((i) => i.addEventListener('input', () => onChange(read())));
    const reset = () => { inputs.forEach((i, k) => { i.value = defaults[k]; }); onChange(read()); };
    return { read, reset };
  }

  function onResize(el, fn) {
    if (window.ResizeObserver) new ResizeObserver(() => fn()).observe(el);
    else window.addEventListener('resize', fn);
  }

  function fillCostTable(tbody, rows) {
    tbody.innerHTML = rows.map((r) =>
      '<tr><th scope="row">' + r.name + (r.note ? '<small>' + r.note + '</small>' : '') + '</th>' +
      COST_KEYS.map((k) => '<td>' + matHTML(r.costs[k]) + '</td>').join('') + '</tr>').join('');
  }

  // ---- Figure: the forward problem (playground) ---------------------------------
  function figForward(root) {
    const canvas = root.querySelector('canvas'), ASPECT = 680 / 430, N = 160, AGENTS = 500;
    const sc = SC.swirl, x0 = sc.inits[0].x0, S0 = sc.inits[0].Sigma0;
    const bounds = { x0: -2.9, x1: 4.3, y0: -2.05, y1: 2.5 };
    const playBtn = root.querySelector('[data-action="play"]'), scrub = root.querySelector('[data-role="time"]');
    let eq, tj, agents, star = 0, frame = 0, playing = !reducedMotion, visible = false, last = 0, hold = 0;
    const COL = { total: C.ink, fb: C.orange, off: C.violet };

    /** The agent shown in detail: the one that stays, on average, at about 1.7
     *  standard deviations from the center of the crowd. */
    function pickAgent() {
      let best = 0, bestGap = Infinity;
      const Sinv = tj.Sigma.map((S) => L.inv(S));
      for (let a = 0; a < AGENTS; a++) {
        let m = 0;
        for (let k = 0; k <= N; k += 4) {
          const dx = agents[k][2 * a] - tj.xbar[k][0], dy = agents[k][2 * a + 1] - tj.xbar[k][1], M = Sinv[k];
          m += Math.sqrt(Math.max(0, dx * (M[0][0] * dx + M[0][1] * dy) + dy * (M[1][0] * dx + M[1][1] * dy)));
        }
        const gap = Math.abs(m / (N / 4 + 1) - 1.7);
        if (gap < bestGap) { bestGap = gap; best = a; }
      }
      return best;
    }

    // `scale` converts a velocity into pixels.
    function arrow(ctx, v, from, vec, color, width, scale) {
      const x0 = v.X(from[0]), y0 = v.Y(from[1]);
      const x1 = x0 + scale * vec[0], y1 = y0 - scale * vec[1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 2) return;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len, hd = Math.min(9, 0.45 * len);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = width + 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - ux * hd * 0.6, y1 - uy * hd * 0.6); ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - ux * hd * 0.6, y1 - uy * hd * 0.6); ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - ux * hd - uy * hd * 0.5, y1 - uy * hd + ux * hd * 0.5);
      ctx.lineTo(x1 - ux * hd + uy * hd * 0.5, y1 - uy * hd - ux * hd * 0.5);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    function compute(s) {
      const p = {
        A: [[0.2, -s.swirl], [s.swirl, 0.2]], B: sc.B, sigma: [[s.noise, 0], [0, s.noise]], T: sc.T,
        R: L.scale(sc.true.R, s.effort), Q: L.scale(sc.true.Q, s.pull), QT: L.scale(sc.true.QT, s.pullT),
        Qbar: L.scale(sc.true.Qbar, s.crowd), QbarT: L.scale(sc.true.QbarT, s.crowd),
      };
      eq = L.equilibrium(p, N); tj = L.trajectory(eq, x0, S0); agents = L.simulateAgents(eq, tj, AGENTS, 3);
      star = pickAgent();
      draw();
    }

    function draw() {
      const { ctx, w, h } = fitCanvas(canvas, ASPECT), v = makeView(bounds, w, h), k = frame;
      drawTarget(ctx, v);
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(51,6,98,0.18)'; ctx.lineJoin = ctx.lineCap = 'round';
      drawPath(ctx, v, tj.xbar);
      ellipsePath(ctx, v, tj.xbar[k], tj.Sigma[k], 2);
      ctx.fillStyle = 'rgba(112,43,157,0.10)'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = C.blue; ctx.stroke();
      ctx.fillStyle = 'rgba(112,43,157,0.55)';
      const X = agents[k], r = w < 480 ? 1.3 : 1.7;
      for (let a = 0; a < AGENTS; a++) {
        ctx.beginPath(); ctx.arc(v.X(X[2 * a]), v.Y(X[2 * a + 1]), r, 0, 2 * Math.PI); ctx.fill();
      }
      ctx.lineWidth = 2; ctx.strokeStyle = C.ink; drawPath(ctx, v, tj.xbar, k);
      drawDot(ctx, v, tj.xbar[k], C.ink, 4);
      drawDot(ctx, v, tj.xbar[0], C.ink, 6);
      drawTarget(ctx, v);

      // The highlighted agent, its recent path and its control, split in two parts:
      //   B alpha = -S P_t x  (feedback)  - S r_t  (offset),   S = B R^-1 B^T.
      const pos = (j) => [agents[j][2 * star], agents[j][2 * star + 1]];
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(123,90,166,0.45)';
      ctx.beginPath();
      for (let j = Math.max(0, k - 25); j <= k; j++) { const q = pos(j); if (j === Math.max(0, k - 25)) ctx.moveTo(v.X(q[0]), v.Y(q[1])); else ctx.lineTo(v.X(q[0]), v.Y(q[1])); }
      ctx.stroke();
      const xs = pos(k);
      const fb = L.mv(L.mul(eq.S, eq.P[k]), xs).map((c) => -c), off = L.mv(eq.S, tj.r[k]).map((c) => -c);
      const tot = [fb[0] + off[0], fb[1] + off[1]];
      // Rescaled at each instant: the longest arrow is about 75 px, the
      // proportions between the three arrows are exact.
      const px = 75 / Math.max(Math.hypot(...tot), 1e-9);
      arrow(ctx, v, xs, tot, COL.total, 2.5, px);
      ctx.beginPath(); ctx.arc(v.X(xs[0]), v.Y(xs[1]), 7, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(v.X(xs[0]), v.Y(xs[1]), 5, 0, 2 * Math.PI);
      ctx.fillStyle = C.yellow; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();

      label(ctx, 't = ' + fmt(eq.t[k]), 12, 16, 'left', C.muted);
      scrub.value = k;
    }

    function tick(now) {
      if (!playing || !visible) { last = 0; return; }
      if (!last) last = now;
      const dt = now - last; last = now;
      if (hold > 0) { hold -= dt; if (hold <= 0) frame = 0; }
      else {
        frame = Math.min(N, frame + Math.max(1, Math.round(dt / 40)));
        if (frame >= N) hold = 1400;
      }
      draw();
      requestAnimationFrame(tick);
    }
    function setPlaying(on) {
      playing = on; playBtn.textContent = on ? 'Pause' : 'Play';
      if (on) { if (frame >= N) { frame = 0; hold = 0; } requestAnimationFrame(tick); }
    }

    const sliders = bindSliders(root, compute);
    playBtn.addEventListener('click', () => setPlaying(!playing));
    root.querySelector('[data-action="reset"]').addEventListener('click', () => sliders.reset());
    scrub.max = N;
    scrub.addEventListener('input', () => { setPlaying(false); frame = +scrub.value; hold = 0; draw(); });
    new IntersectionObserver((es) => {
      visible = es[0].isIntersecting;
      if (visible && playing) requestAnimationFrame(tick);
    }, { threshold: 0.15 }).observe(canvas);
    playBtn.textContent = playing ? 'Pause' : 'Play';
    compute(sliders.read());
    onResize(canvas.parentElement, draw);
  }

  // ---- Figure: what the observer records ------------------------------------------
  function figObserved(root) {
    const canvas = root.querySelector('canvas'), ASPECT = 680 / 400, N = 160, sc = SC.swirl;
    const eq = L.equilibrium(gameParams(sc, sc.true), N);
    const trajs = sc.inits.map((i) => L.trajectory(eq, i.x0, i.Sigma0));
    const bounds = boundsOf(trajs, ASPECT, 0.05), colors = [C.blue, C.orange], fills = ['rgba(112,43,157,0.09)', 'rgba(0,155,138,0.09)'];
    function draw() {
      const { ctx, w, h } = fitCanvas(canvas, ASPECT), v = makeView(bounds, w, h);
      trajs.forEach((tj, i) => {
        for (let j = 0; j <= 4; j++) {
          const k = Math.round((j * N) / 4);
          ellipsePath(ctx, v, tj.xbar[k], tj.Sigma[k], 2);
          ctx.fillStyle = fills[i]; ctx.fill();
          ctx.lineWidth = 1; ctx.strokeStyle = colors[i]; ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
        }
        ctx.lineWidth = 2; ctx.strokeStyle = colors[i]; ctx.lineJoin = ctx.lineCap = 'round';
        drawPath(ctx, v, tj.xbar);
        drawDot(ctx, v, tj.xbar[0], colors[i], 6);
      });
      drawTarget(ctx, v);
    }
    draw(); onResize(canvas.parentElement, draw);
  }

  // ---- Figure: same behavior, different costs ---------------------------------------
  function figNonId(root) {
    const canvas = root.querySelector('canvas'), ASPECT = 680 / 380, N = 160, sc = SC.symmetric;
    const th = (sc.axesAngleDeg * Math.PI) / 180, U = [[Math.cos(th), -Math.sin(th)], [Math.sin(th), Math.cos(th)]];
    const x0 = sc.inits[0].x0, S0 = sc.inits[0].Sigma0;
    const ref = L.trajectory(L.equilibrium(gameParams(sc, sc.true), N), x0, S0);
    const bounds = boundsOf([ref], ASPECT, 0.22);
    const status = root.querySelector('.status'), tbody = root.querySelector('tbody');
    let cur = ref;

    function compute(s) {
      const M = L.mul(L.mul(U, [[s.all, 0], [0, s.all * s.axis]]), L.tr(U));
      const costs = {};
      for (const k of COST_KEYS) costs[k] = sym(L.mul(M, sc.true[k]));
      costs.R = L.scale(costs.R, s.effort);
      cur = L.trajectory(L.equilibrium(gameParams(sc, costs), N), x0, S0);
      let dev = 0;
      for (let k = 0; k <= N; k++) {
        dev = Math.max(dev, Math.abs(cur.xbar[k][0] - ref.xbar[k][0]), Math.abs(cur.xbar[k][1] - ref.xbar[k][1]),
                       L.maxAbs(L.sub(cur.Sigma[k], ref.Sigma[k])));
      }
      status.innerHTML = dev < 1e-6
        ? '<span class="badge same">&#10003; same mean-covariance trajectory</span>The mean-covariance trajectory is unchanged.'
        : '<span class="badge diff">&#10007; different mean-covariance trajectory</span>The mean-covariance trajectory deviates from the original by up to ' + fmt(dev) + '.';
      fillCostTable(tbody, [{ name: 'Original', costs: sc.true }, { name: 'Current', costs }]);
      draw();
    }

    function draw() {
      const { ctx, w, h } = fitCanvas(canvas, ASPECT), v = makeView(bounds, w, h);
      ctx.lineJoin = ctx.lineCap = 'round';
      for (let j = 0; j <= 6; j++) {
        const k = Math.round((j * N) / 6);
        ellipsePath(ctx, v, ref.xbar[k], ref.Sigma[k], 2);
        ctx.fillStyle = 'rgba(51,6,98,0.07)'; ctx.fill();
      }
      ctx.lineWidth = 3; ctx.strokeStyle = C.ink; drawPath(ctx, v, ref.xbar);
      ctx.setLineDash([6, 5]);
      for (let j = 0; j <= 6; j++) {
        const k = Math.round((j * N) / 6);
        ellipsePath(ctx, v, cur.xbar[k], cur.Sigma[k], 2);
        ctx.lineWidth = 1.5; ctx.strokeStyle = C.blue; ctx.stroke();
      }
      ctx.lineWidth = 2; ctx.strokeStyle = C.blue; drawPath(ctx, v, cur.xbar);
      ctx.setLineDash([]);
      drawDot(ctx, v, ref.xbar[0], C.ink, 6);
      drawTarget(ctx, v);
    }

    const sliders = bindSliders(root, compute);
    root.querySelector('[data-action="reset"]').addEventListener('click', () => sliders.reset());
    compute(sliders.read());
    onResize(canvas.parentElement, draw);
  }

  // ---- Figure: recovering the feedback gain from covariances ---------------------------
  function figGain(root) {
    const canvas = root.querySelector('canvas'), ASPECT = 680 / 400, N = 200, sc = SC.swirl;
    const eq = L.equilibrium(gameParams(sc, sc.true), N);
    const trajs = sc.inits.map((i) => L.trajectory(eq, i.x0, i.Sigma0));
    const readout = root.querySelector('.readout'), status = root.querySelector('.status');
    const entries = [[0, 0], [0, 1], [1, 0], [1, 1]];
    let use = 'both', est = null, hoverK = null, panels = [];

    function compute() {
      const sel = use === 'both' ? trajs : [trajs[use === '1' ? 0 : 1]];
      est = L.recoverGain(eq, sel, 0, 11);
      let err = 0;
      for (let k = 0; k <= N; k++) err = Math.max(err, L.maxAbs(L.sub(est[k], eq.Ptilde[k])));
      status.innerHTML = err < 5e-3
        ? '<span class="badge same">&#10003; recovered</span>The gain is recovered at every time (largest error ' + err.toExponential(1) + ').'
        : '<span class="badge diff">&#10007; not recovered</span>Largest error on an entry of the gain: ' + fmt(err) + '.';
      draw();
    }

    function niceTicks(lo, hi) {
      const span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / 2)));
      const st = [1, 2, 5, 10].map((m) => m * step).find((s) => span / s <= 5) || 10 * step;
      const out = [];
      for (let x = Math.ceil(lo / st) * st; x <= hi + 1e-9; x += st) out.push(Math.abs(x) < 1e-12 ? 0 : x);
      return { ticks: out, digits: st < 1 ? Math.min(3, Math.ceil(-Math.log10(st))) : 0 };
    }

    function draw() {
      const { ctx, w, h } = fitCanvas(canvas, ASPECT);
      const mL = 40, mR = 10, mT = 26, mB = 22, gapX = 44, gapY = 32;
      const pw = (w - mL - mR - gapX) / 2, ph = (h - mT - mB - gapY) / 2;
      panels = [];
      ctx.font = FONT;
      entries.forEach(([i, j], idx) => {
        const px = mL + (idx % 2) * (pw + gapX), py = mT + Math.floor(idx / 2) * (ph + gapY);
        const truth = eq.Ptilde.map((P) => P[i][j]);
        let lo = Math.min(...truth), hi = Math.max(...truth);
        const padY = Math.max(0.45 * (hi - lo), 0.25); lo -= padY; hi += padY;
        const X = (k) => px + (k / N) * pw, Y = (y) => py + ph - ((y - lo) / (hi - lo)) * ph;
        panels.push({ px, pw });
        // grid + ticks
        const { ticks, digits } = niceTicks(lo, hi);
        ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.muted;
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        for (const tk of ticks) {
          ctx.beginPath(); ctx.moveTo(px, Math.round(Y(tk)) + 0.5); ctx.lineTo(px + pw, Math.round(Y(tk)) + 0.5); ctx.stroke();
          ctx.fillText(fmt(tk, digits), px - 6, Y(tk));
        }
        ctx.strokeStyle = '#c9c9c9';
        ctx.beginPath(); ctx.moveTo(px, py + ph + 0.5); ctx.lineTo(px + pw, py + ph + 0.5); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        if (idx >= 2) { ctx.fillText('0', px, py + ph + 6); ctx.fillText('time', px + pw / 2, py + ph + 6); ctx.fillText(String(sc.T), px + pw, py + ph + 6); }
        ctx.fillStyle = C.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.save();
        ctx.font = 'italic 14px Georgia, serif';
        ctx.fillText('P\u0303', px, py - 6);
        const symbolWidth = ctx.measureText('P\u0303').width;
        ctx.font = 'italic 10px Georgia, serif';
        ctx.fillText('t', px + symbolWidth, py - 3);
        ctx.font = '10px Georgia, serif';
        ctx.fillText(String(i + 1) + String(j + 1), px + symbolWidth, py - 14);
        ctx.restore();
        // curves, clipped to the panel
        ctx.save();
        ctx.beginPath(); ctx.rect(px, py - 4, pw, ph + 8); ctx.clip();
        ctx.lineJoin = ctx.lineCap = 'round';
        const curve = (ys) => { ctx.beginPath(); ys.forEach((y, k) => { if (k === 0) ctx.moveTo(X(k), Y(y)); else ctx.lineTo(X(k), Y(y)); }); ctx.stroke(); };
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(51,6,98,0.28)'; curve(truth);
        ctx.lineWidth = 2; ctx.strokeStyle = C.blue; curve(est.map((P) => P[i][j]));
        if (hoverK !== null) {
          ctx.lineWidth = 1; ctx.strokeStyle = C.muted;
          ctx.beginPath(); ctx.moveTo(Math.round(X(hoverK)) + 0.5, py); ctx.lineTo(Math.round(X(hoverK)) + 0.5, py + ph); ctx.stroke();
          ctx.beginPath(); ctx.arc(X(hoverK), Y(est[hoverK][i][j]), 6, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill();
          ctx.beginPath(); ctx.arc(X(hoverK), Y(est[hoverK][i][j]), 4, 0, 2 * Math.PI); ctx.fillStyle = C.blue; ctx.fill();
        }
        ctx.restore();
      });
      if (hoverK === null) readout.textContent = 'Hover the chart to read the values.';
      else {
        readout.textContent = 't = ' + fmt(eq.t[hoverK]) + '   ·   ' + entries.map(([i, j]) =>
          '(' + (i + 1) + ',' + (j + 1) + '): true ' + fmt(eq.Ptilde[hoverK][i][j]) + ', recovered ' + fmt(est[hoverK][i][j])).join('   ·   ');
      }
    }

    root.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      use = b.dataset.use;
      root.querySelectorAll('.seg button').forEach((o) => o.setAttribute('aria-pressed', o === b ? 'true' : 'false'));
      compute();
    }));
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left;
      const p = panels.find((q) => x >= q.px - 8 && x <= q.px + q.pw + 8);
      hoverK = p ? Math.max(0, Math.min(N, Math.round(((x - p.px) / p.pw) * N))) : null;
      draw();
    });
    canvas.addEventListener('pointerleave', () => { hoverK = null; draw(); });
    compute();
    onResize(canvas.parentElement, draw);
  }

  // ---- Figure: predicting a crowd that was never observed --------------------------------
  function figPredict(root) {
    const canvas = root.querySelector('canvas'), ASPECT = 680 / 440, N = 160;
    const bounds = { x0: -3.4, x1: 3.4, y0: -2.2, y1: 2.2 };
    const baseS0 = [[0.30, 0.08], [0.08, 0.20]];
    const tbody = root.querySelector('tbody');
    const cache = {};
    let game = 'swirl', x0 = [-1.6, -1.1], spread = 1, dragging = false, touched = false, view = null, T3 = null;

    function eqs() {
      if (!cache[game]) {
        const sc = SC[game];
        cache[game] = {
          truth: L.equilibrium(gameParams(sc, sc.true), N),
          rec: L.equilibrium(gameParams(sc, sc.recovered), N),
        };
        cache[game].observed = sc.inits.map((i) => L.trajectory(cache[game].truth, i.x0, i.Sigma0));
      }
      return cache[game];
    }
    function compute() {
      const e = eqs(), S0 = L.scale(baseS0, spread);
      T3 = { truth: L.trajectory(e.truth, x0, S0), rec: L.trajectory(e.rec, x0, S0) };
      draw();
    }
    function table() {
      const sc = SC[game];
      fillCostTable(tbody, [{ name: 'True costs', note: 'hidden from the method', costs: sc.true },
                            { name: 'Recovered costs', note: 'output of the method', costs: sc.recovered }]);
    }

    function draw() {
      const { ctx, w, h } = fitCanvas(canvas, ASPECT), v = makeView(bounds, w, h), e = eqs();
      view = v;
      ctx.lineJoin = ctx.lineCap = 'round';
      // where the data came from
      e.observed.forEach((tj, i) => {
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#c4c4c4'; drawPath(ctx, v, tj.xbar);
        drawDot(ctx, v, tj.xbar[0], '#b0b0b0', 6);
      });
      const steps = [0, 1, 2, 3, 4, 5].map((j) => Math.round((j * N) / 5));
      for (const k of steps) { ellipsePath(ctx, v, T3.truth.xbar[k], T3.truth.Sigma[k], 2); ctx.fillStyle = 'rgba(51,6,98,0.07)'; ctx.fill(); }
      ctx.lineWidth = 3; ctx.strokeStyle = C.ink; drawPath(ctx, v, T3.truth.xbar);
      ctx.setLineDash([6, 5]);
      for (const k of steps) { ellipsePath(ctx, v, T3.rec.xbar[k], T3.rec.Sigma[k], 2); ctx.lineWidth = 1.5; ctx.strokeStyle = C.blue; ctx.stroke(); }
      ctx.lineWidth = 2; ctx.strokeStyle = C.blue; drawPath(ctx, v, T3.rec.xbar);
      ctx.setLineDash([]);
      drawTarget(ctx, v);
      // handle
      const hx = v.X(x0[0]), hy = v.Y(x0[1]);
      ctx.beginPath(); ctx.arc(hx, hy, 11, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = C.ink; ctx.stroke();
      ctx.beginPath(); ctx.arc(hx, hy, 6, 0, 2 * Math.PI); ctx.fillStyle = C.ink; ctx.fill();
      if (!touched) label(ctx, 'Drag me', Math.max(40, Math.min(w - 40, hx)), hy - 24, 'center');
    }

    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const onHandle = (px, py) => view && Math.hypot(px - view.X(x0[0]), py - view.Y(x0[1])) < 26;
    canvas.addEventListener('pointerdown', (e) => {
      const [px, py] = pos(e);
      if (!onHandle(px, py)) return;
      dragging = true; touched = true; canvas.setPointerCapture(e.pointerId); e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
      const [px, py] = pos(e);
      canvas.style.cursor = dragging ? 'grabbing' : (onHandle(px, py) ? 'grab' : 'default');
      if (!dragging) return;
      x0 = [Math.max(bounds.x0 + 0.3, Math.min(bounds.x1 - 0.3, view.invX(px))),
            Math.max(bounds.y0 + 0.3, Math.min(bounds.y1 - 0.3, view.invY(py)))];
      compute();
    });
    const stop = () => { dragging = false; };
    canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop);
    // Keep the page from scrolling when a touch starts on the handle.
    canvas.addEventListener('touchstart', (e) => {
      const r = canvas.getBoundingClientRect(), t = e.touches[0];
      if (onHandle(t.clientX - r.left, t.clientY - r.top)) e.preventDefault();
    }, { passive: false });

    root.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      game = b.dataset.game;
      root.querySelectorAll('.seg button').forEach((o) => o.setAttribute('aria-pressed', o === b ? 'true' : 'false'));
      table(); compute();
    }));
    bindSliders(root, (s) => { spread = s.spread; compute(); }).read();
    table(); compute();
    onResize(canvas.parentElement, draw);
  }

  // ---- boot -----------------------------------------------------------------------------
  const figures = { forward: figForward, observed: figObserved, nonid: figNonId, gain: figGain, predict: figPredict };
  function boot() {
    document.querySelectorAll('[data-figure]').forEach((el) => {
      if (el.dataset.figure !== 'gain') {
        el.querySelector('.legend').insertAdjacentHTML('beforeend',
          '<span class="key"><span class="start-marker" aria-hidden="true"></span>Start</span>' +
          '<span class="key"><span class="target-marker" aria-hidden="true">★</span>Target</span>');
      }
      try { figures[el.dataset.figure](el); }
      catch (err) { console.error('figure ' + el.dataset.figure, err); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
