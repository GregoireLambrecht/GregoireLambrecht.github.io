/* Small solver for the LQG mean field game of the paper (any n, used with n = 2).
 *
 *   P' + P A + A^T P - P S P + Q = 0,             P_T = Q_T,     S = B R^-1 B^T
 *   Sigma' = (A - S P) Sigma + Sigma (A - S P)^T + sigma sigma^T
 *   xbar'  = (A - S P) xbar - S r
 *   -r'    = (A^T - P S) r + 1/2 Qbar xbar,       r_T = 1/2 QbarT xbar_T
 *
 * The same equations are solved in Python (generate/lqg.py) for the offline
 * part of the post; this file only powers the interactive figures.
 */
(function (global) {
  'use strict';

  // ---- tiny dense linear algebra (arrays of rows) -------------------------
  const zeros = (n, m) => Array.from({ length: n }, () => new Array(m).fill(0));
  const eye = (n) => { const a = zeros(n, n); for (let i = 0; i < n; i++) a[i][i] = 1; return a; };
  const mul = (a, b) => {
    const n = a.length, m = b[0].length, k = b.length, c = zeros(n, m);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      let s = 0; for (let l = 0; l < k; l++) s += a[i][l] * b[l][j];
      c[i][j] = s;
    }
    return c;
  };
  const add = (a, b) => a.map((r, i) => r.map((v, j) => v + b[i][j]));
  const sub = (a, b) => a.map((r, i) => r.map((v, j) => v - b[i][j]));
  const scale = (a, s) => a.map((r) => r.map((v) => v * s));
  const axpy = (a, b, s) => a.map((r, i) => r.map((v, j) => v + s * b[i][j]));
  const tr = (a) => a[0].map((_, j) => a.map((r) => r[j]));
  const mv = (a, v) => a.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
  const maxAbs = (a) => Math.max(...a.map((r) => Math.max(...r.map(Math.abs))));

  /** Solve A X = B (B is n x m) by Gaussian elimination with partial pivoting. */
  function solve(Ain, Bin) {
    const n = Ain.length, m = Bin[0].length;
    const A = Ain.map((r) => r.slice()), B = Bin.map((r) => r.slice());
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
      const d = A[c][c];
      for (let i = c + 1; i < n; i++) {
        const f = A[i][c] / d;
        if (f === 0) continue;
        for (let j = c; j < n; j++) A[i][j] -= f * A[c][j];
        for (let j = 0; j < m; j++) B[i][j] -= f * B[c][j];
      }
    }
    const X = zeros(n, m);
    for (let i = n - 1; i >= 0; i--) for (let j = 0; j < m; j++) {
      let s = B[i][j];
      for (let l = i + 1; l < n; l++) s -= A[i][l] * X[l][j];
      X[i][j] = s / A[i][i];
    }
    return X;
  }
  const inv = (a) => solve(a, eye(a.length));
  const solveVec = (a, v) => solve(a, v.map((x) => [x])).map((r) => r[0]);

  /** Lower Cholesky factor of a symmetric positive (semi)definite matrix. */
  function chol(a) {
    const n = a.length, L = zeros(n, n);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 0)) : (L[j][j] > 0 ? s / L[j][j] : 0);
    }
    return L;
  }

  // ---- seeded random numbers ----------------------------------------------
  function rng(seed) {
    let a = seed >>> 0;
    const uniform = () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
    return { uniform, normal };
  }

  // ---- forward problem ------------------------------------------------------
  // RK4 step for an autonomous matrix ODE.
  function rk4(f, y, h) {
    const k1 = f(y), k2 = f(axpy(y, k1, h / 2)), k3 = f(axpy(y, k2, h / 2)), k4 = f(axpy(y, k3, h));
    return y.map((r, i) => r.map((v, j) => v + (h / 6) * (k1[i][j] + 2 * k2[i][j] + 2 * k3[i][j] + k4[i][j])));
  }
  // RK4 step of size h for y' = f(j, y), where j indexes a grid of spacing h/2.
  function rk4grid(f, y, j, h) {
    const k1 = f(j, y), k2 = f(j + 1, axpy(y, k1, h / 2)), k3 = f(j + 1, axpy(y, k2, h / 2)), k4 = f(j + 2, axpy(y, k3, h));
    return y.map((r, i) => r.map((v, c) => v + (h / 6) * (k1[i][c] + 2 * k2[i][c] + 2 * k3[i][c] + k4[i][c])));
  }

  /**
   * Everything that does not depend on the initial distribution:
   * the Riccati solution P, the closed-loop drift and the transition matrix
   * of the (xbar, r) system.
   * p = {A, B, sigma, R, Q, QT, Qbar, QbarT, T}
   */
  function equilibrium(p, N) {
    N = N || 200;
    const n = p.A.length, h = p.T / N, hf = h / 2;
    const At = tr(p.A);
    const RinvBt = solve(p.R, tr(p.B));          // R^-1 B^T
    const S = mul(p.B, RinvBt);

    // Riccati, backward on the fine grid.
    const fP = (P) => scale(sub(add(add(mul(P, p.A), mul(At, P)), p.Q), mul(mul(P, S), P)), -1);
    const PF = new Array(2 * N + 1);
    PF[2 * N] = p.QT.map((r) => r.slice());
    for (let j = 2 * N; j > 0; j--) PF[j - 1] = rk4(fP, PF[j], -hf);

    const AclF = PF.map((P) => sub(p.A, mul(S, P)));
    const halfQbar = scale(p.Qbar, 0.5);
    // d/dt (xbar, r) = M (xbar, r)
    const MF = AclF.map((Acl) => {
      const m = zeros(2 * n, 2 * n), AclT = tr(Acl);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        m[i][j] = Acl[i][j];
        m[i][n + j] = -S[i][j];
        m[n + i][j] = -halfQbar[i][j];
        m[n + i][n + j] = -AclT[i][j];
      }
      return m;
    });
    const Phi = new Array(N + 1);
    Phi[0] = eye(2 * n);
    for (let k = 0; k < N; k++) Phi[k + 1] = rk4grid((j, Y) => mul(MF[j], Y), Phi[k], 2 * k, h);

    const P = [], Acl = [], Ptilde = [];
    for (let k = 0; k <= N; k++) {
      P.push(PF[2 * k]); Acl.push(AclF[2 * k]); Ptilde.push(mul(RinvBt, PF[2 * k]));
    }
    const t = Array.from({ length: N + 1 }, (_, k) => k * h);
    return { p, n, N, h, t, S, RinvBt, P, Ptilde, Acl, AclF, Phi, noise: mul(p.sigma, tr(p.sigma)) };
  }

  /** Mean / covariance trajectory of the equilibrium started from N(x0, Sigma0). */
  function trajectory(eq, x0, Sigma0) {
    const { n, N, h, Phi, p } = eq;
    // Shooting on r_0 so that r_T = 1/2 QbarT xbar_T.
    const F = Phi[N], K = scale(p.QbarT, 0.5);
    const blk = (r0, c0) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => F[r0 + i][c0 + j]));
    const Fxx = blk(0, 0), Fxr = blk(0, n), Frx = blk(n, 0), Frr = blk(n, n);
    const r0 = solveVec(sub(Frr, mul(K, Fxr)), mv(sub(mul(K, Fxx), Frx), x0));
    const y0 = x0.concat(r0);
    const xbar = [], r = [];
    for (let k = 0; k <= N; k++) {
      const y = mv(Phi[k], y0);
      xbar.push(y.slice(0, n)); r.push(y.slice(n));
    }
    const fS = (j, Sg) => add(add(mul(eq.AclF[j], Sg), mul(Sg, tr(eq.AclF[j]))), eq.noise);
    const Sigma = [Sigma0.map((row) => row.slice())];
    for (let k = 0; k < N; k++) Sigma.push(rk4grid(fS, Sigma[k], 2 * k, h));
    return { x0, Sigma0, xbar, r, Sigma };
  }

  /** Agents playing the equilibrium feedback (Euler-Maruyama). Returns one Float32Array per time step. */
  function simulateAgents(eq, traj, nAgents, seed) {
    const { n, N, h, S, p } = eq, g = rng(seed || 1);
    const L = chol(traj.Sigma0), sq = Math.sqrt(h);
    let X = new Float32Array(nAgents * n);
    const z = new Array(n);
    for (let a = 0; a < nAgents; a++) {
      for (let i = 0; i < n; i++) z[i] = g.normal();
      for (let i = 0; i < n; i++) {
        let s = traj.x0[i];
        for (let j = 0; j <= i; j++) s += L[i][j] * z[j];
        X[a * n + i] = s;
      }
    }
    const frames = [X];
    for (let k = 0; k < N; k++) {
      const Acl = eq.Acl[k], off = mv(S, traj.r[k]), Y = new Float32Array(nAgents * n);
      for (let a = 0; a < nAgents; a++) {
        for (let i = 0; i < n; i++) z[i] = g.normal();
        for (let i = 0; i < n; i++) {
          let d = -off[i], w = 0;
          for (let j = 0; j < n; j++) { d += Acl[i][j] * X[a * n + j]; w += p.sigma[i][j] * z[j]; }
          Y[a * n + i] = X[a * n + i] + d * h + w * sq;
        }
      }
      frames.push(Y); X = Y;
    }
    return frames;
  }

  // ---- inverse problem, step 1 ----------------------------------------------
  /**
   * Recover the feedback gain Ptilde_t = R^-1 B^T P_t from covariance
   * trajectories (Lemma 3 of the paper), by least squares on
   *     H Sigma + Sigma H^T = -Sigma' + A Sigma + Sigma A^T + sigma sigma^T,   H = B Ptilde.
   * `noise` adds relative measurement noise to the covariances before the
   * time derivative is taken by finite differences.
   */
  function recoverGain(eq, trajs, noise, seed) {
    const { n, N, h, p } = eq, g = rng(seed || 7), At = tr(p.A);
    const obs = trajs.map((tj) => tj.Sigma.map((Sg) => {
      if (!noise) return Sg;
      const size = Math.sqrt(Sg.reduce((s, r) => s + r.reduce((q, v) => q + v * v, 0), 0));
      const Z = zeros(n, n);
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) { Z[i][j] = Z[j][i] = g.normal(); }
      return axpy(Sg, Z, noise * size);
    }));
    // Fourth-order finite differences (one-sided near the two ends).
    const comb = (S, k0, w) => {
      const out = zeros(n, n);
      w.forEach((c, m) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[i][j] += c * S[k0 + m][i][j]; });
      return scale(out, 1 / (12 * h));
    };
    const d = (S, k) => {
      if (k === 0) return comb(S, 0, [-25, 48, -36, 16, -3]);
      if (k === 1) return comb(S, 0, [-3, -10, 18, -6, 1]);
      if (k === N) return comb(S, N - 4, [3, -16, 36, -48, 25]);
      if (k === N - 1) return comb(S, N - 4, [-1, 6, -18, 10, 3]);
      return comb(S, k - 2, [1, -8, 0, 8, -1]);
    };
    const Binv = inv(p.B), out = [];
    for (let k = 0; k <= N; k++) {
      const rows = [], rhs = [];
      for (const S of obs) {
        const Sg = S[k];
        const U = add(sub(add(mul(p.A, Sg), mul(Sg, At)), d(S, k)), eq.noise);
        // Column (a + b n) of the operator is vec(E_ab Sigma + Sigma E_ab^T).
        const block = zeros(n * n, n * n);
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
          const E = zeros(n, n); E[a][b] = 1;
          const img = add(mul(E, Sg), mul(Sg, tr(E)));
          for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) block[i + j * n][a + b * n] = img[i][j];
        }
        for (let i = 0; i < n * n; i++) { rows.push(block[i]); rhs.push(U[i % n][Math.floor(i / n)]); }
      }
      // Normal equations with a vanishing ridge: the least-squares solution,
      // and the minimum-norm one when the system is rank deficient.
      const KtK = mul(tr(rows), rows), Ktb = mv(tr(rows), rhs);
      let scaleK = 0; for (let i = 0; i < n * n; i++) scaleK = Math.max(scaleK, KtK[i][i]);
      for (let i = 0; i < n * n; i++) KtK[i][i] += 1e-9 * scaleK;
      const v = solveVec(KtK, Ktb), H = zeros(n, n);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) H[i][j] = v[i + j * n];
      out.push(mul(Binv, H));
    }
    return out;
  }

  global.LQG = { zeros, eye, mul, add, sub, scale, axpy, tr, mv, inv, solve, maxAbs, chol, rng,
                 equilibrium, trajectory, simulateAgents, recoverGain };
})(typeof window !== 'undefined' ? window : globalThis);
