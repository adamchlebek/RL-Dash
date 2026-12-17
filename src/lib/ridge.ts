/**
 * Small dense ridge regression shared by the team-strength models
 * (chemistry.ts results residuals, power.ts adjusted plus-minus).
 */

/** Solve A·x = b (Gauss-Jordan, partial pivoting). */
export function solve(A: number[][], b: number[]): number[] {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
        let p = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
        [M[c], M[p]] = [M[p], M[c]];
        const d = M[c][c];
        if (Math.abs(d) < 1e-12) continue;
        for (let r = 0; r < n; r++) {
            if (r === c) continue;
            const f = M[r][c] / d;
            if (f !== 0) for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
        }
    }
    return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

/**
 * Ridge least squares: y ≈ x·β (+ intercept when `intercept`), penalty λ on β
 * (not the intercept). Rows are sparse { index: coefficient } maps.
 */
export function ridge(rows: { x: Map<number, number>; y: number }[], k: number, lambda: number, intercept: boolean): { beta: number[]; c: number } {
    const K = k + (intercept ? 1 : 0);
    const A = Array.from({ length: K }, () => new Array<number>(K).fill(0));
    const b = new Array<number>(K).fill(0);
    for (const r of rows) {
        const xs: [number, number][] = [...r.x.entries()];
        if (intercept) xs.push([k, 1]);
        for (const [i, vi] of xs) {
            b[i] += vi * r.y;
            for (const [j, vj] of xs) A[i][j] += vi * vj;
        }
    }
    for (let i = 0; i < k; i++) A[i][i] += lambda;
    if (intercept) A[k][k] += 1e-6;
    const sol = solve(A, b);
    return { beta: sol.slice(0, k), c: intercept ? sol[k] : 0 };
}
